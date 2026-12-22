#!/usr/bin/env python3
"""
Raidscape — Home-grown AAA 3D Follower Models (Pets & Mercenaries)
Builds 8 sunlit OSRS fantasy .glb models in headless Blender 5.2.2 LTS:
  Pets:
    - assets/models/followers/pet_wolf.glb       (Timber Wolf)
    - assets/models/followers/pet_imp.glb        (Ember Imp)
    - assets/models/followers/pet_golem.glb      (Runic Golem)
    - assets/models/followers/pet_spirit.glb     (Mist Spirit)
  Mercenaries:
    - assets/models/followers/merc_sellsword.glb (Varrock Sellsword)
    - assets/models/followers/merc_ranger.glb    (Morytania Ranger)
    - assets/models/followers/merc_mage.glb      (Lumbridge Battlemage)
    - assets/models/followers/merc_berserker.glb (Barrows Berserker)

Conventions:
  - Blender +X is forward, +Z is up -> glTF Y-up (+X forward, +Y up)
  - Grounded strictly at z = 0.0, centered in X/Y
  - Mobile-friendly budget: ~1,500 - 3,500 triangles each
  - Sunlit OSRS PBR materials (matte metalness=0, baked warm-sun vertex colors,
    subtle emissive accents for runes/flames/arcane crystals)
"""

import json
import math
import os
import sys
import time

import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_DIR = os.path.join(ROOT, 'assets', 'models', 'followers')
os.makedirs(OUT_DIR, exist_ok=True)


# =====================================================================
#  Scene & Material Utilities
# =====================================================================
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgba(h, alpha=1.0):
    h = h.lstrip('#')
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def make_mat(name, color_hex, roughness=0.84, emissive_hex=None, emissive_strength=0.0):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    rgba = hex_to_rgba(color_hex)
    bsdf.inputs['Base Color'].default_value = rgba
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = roughness
    if 'Specular IOR Level' in bsdf.inputs:
        bsdf.inputs['Specular IOR Level'].default_value = 0.25
    if emissive_hex and emissive_strength > 0.0:
        if 'Emission Color' in bsdf.inputs:
            bsdf.inputs['Emission Color'].default_value = hex_to_rgba(emissive_hex)
        if 'Emission Strength' in bsdf.inputs:
            bsdf.inputs['Emission Strength'].default_value = emissive_strength
    return mat


# =====================================================================
#  Organic Sculpting & Lofting Helpers (bmesh)
# =====================================================================
def new_mesh_obj(name, bm, mat, smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def loft_tube(points, segs=14, shape='circle', cap_start=True, cap_end=True, noise_amp=0.0, seed=0):
    """
    points: list of (Vector(x,y,z), rx, ry) or (Vector, rx, ry, roll)
    Builds an organic lofted tube following the 3D spine with smooth Frenet-like frames.
    shape: 'circle', 'diamond', 'shield', 'rock', 'blade', 'cloak', 'horn'
    """
    bm = bmesh.new()
    n = len(points)
    rings = []

    for i, pt in enumerate(points):
        pos = Vector(pt[0])
        rx = float(pt[1])
        ry = float(pt[2])
        roll = float(pt[3]) if len(pt) > 3 else 0.0

        if i == 0:
            tangent = (Vector(points[1][0]) - pos)
        elif i == n - 1:
            tangent = (pos - Vector(points[i - 1][0]))
        else:
            tangent = (Vector(points[i + 1][0]) - Vector(points[i - 1][0]))
        if tangent.length < 1e-6:
            tangent = Vector((0, 0, 1))
        else:
            tangent.normalize()

        # Stable reference up
        ref = Vector((0, 0, 1)) if abs(tangent.z) < 0.92 else Vector((1, 0, 0))
        side = tangent.cross(ref).normalized()
        up = side.cross(tangent).normalized()

        if abs(roll) > 1e-5:
            c, s = math.cos(roll), math.sin(roll)
            side, up = side * c + up * s, -side * s + up * c

        ring = []
        for j in range(segs):
            ang = (j / segs) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            if shape == 'diamond':
                # Sharp faceted diamond (good for blades, crystals, horns)
                w = abs(ca) + abs(sa)
                u = (ca / max(w, 1e-4)) * rx * 1.15
                v = (sa / max(w, 1e-4)) * ry * 1.15
            elif shape == 'blade':
                # Sharp front/back edge, fuller ridge in middle
                u = ca * rx
                v = (sa * (0.35 + 0.65 * abs(sa))) * ry
            elif shape == 'rock':
                # Craggy stone silhouette
                k = 1.0 + 0.14 * math.sin(ang * 3.0 + i * 1.3 + seed) + 0.08 * math.cos(ang * 5.0 - i * 0.9)
                u = ca * rx * k
                v = sa * ry * k
            elif shape == 'cloak':
                # Gently rippled cloth hem
                k = 1.0 + 0.08 * math.sin(ang * 5.0 + seed) * (i / max(1, n - 1))
                u = ca * rx * k
                v = sa * ry * k
            elif shape == 'shield':
                # Flattened convex front, curved back
                u = ca * rx
                v = sa * ry * (1.15 if sa > 0 else 0.72)
            else:
                u = ca * rx
                v = sa * ry

            if noise_amp > 0.0:
                nv = math.sin(pos.x * 0.43 + ang * 2.0 + seed) * math.cos(pos.z * 0.37 - ang * 3.0)
                u += ca * nv * noise_amp
                v += sa * nv * noise_amp

            p = pos + side * u + up * v
            ring.append(bm.verts.new(p))
        rings.append(ring)

    for i in range(n - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for j in range(segs):
            jn = (j + 1) % segs
            try:
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            except ValueError:
                pass

    if cap_start and len(rings[0]) >= 3:
        c0 = sum((v.co for v in rings[0]), Vector()) / len(rings[0])
        vc = bm.verts.new(c0)
        for j in range(segs):
            jn = (j + 1) % segs
            try:
                bm.faces.new((vc, rings[0][jn], rings[0][j]))
            except ValueError:
                pass
    if cap_end and len(rings[-1]) >= 3:
        c1 = sum((v.co for v in rings[-1]), Vector()) / len(rings[-1])
        vc = bm.verts.new(c1)
        for j in range(segs):
            jn = (j + 1) % segs
            try:
                bm.faces.new((vc, rings[-1][j], rings[-1][jn]))
            except ValueError:
                pass
    return bm


def make_sculpted_sphere(center, radii, segs=16, rings=10, rock_amp=0.0, seed=0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    rx, ry, rz = radii
    cx, cy, cz = center
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        k = 1.0
        if rock_amp > 0.0:
            k += rock_amp * (
                math.sin(x * 3.7 + y * 2.3 + seed) * 0.6
                + math.cos(z * 4.1 - x * 2.9 + seed * 1.7) * 0.4
            )
        v.co = Vector((cx + x * rx * k, cy + y * ry * k, cz + z * rz * k))
    return bm


def make_sculpted_box(center, size, rot=(0, 0, 0), bevel=0.18, segs=1, rock_amp=0.0, seed=0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(size) * bevel, segments=segs, affect='EDGES')
    if rock_amp > 0.0:
        for v in bm.verts:
            k = 1.0 + rock_amp * math.sin(v.co.x * 0.31 + v.co.y * 0.47 + v.co.z * 0.29 + seed)
            v.co *= k
    mat_rot = Euler(rot, 'XYZ').to_matrix().to_4x4()
    mat_tr = Matrix.Translation(center)
    bmesh.ops.transform(bm, matrix=mat_tr @ mat_rot, verts=bm.verts)
    return bm


def mirror_bm_y(bm):
    """Return a Y-mirrored copy of a bmesh."""
    out = bm.copy()
    for v in out.verts:
        v.co.y = -v.co.y
    bmesh.ops.reverse_faces(out, faces=out.faces)
    return out


def add_part(parts, name, bm, mat, smooth=True, mirror_y=False):
    if mirror_y:
        bm_r = mirror_bm_y(bm)
        parts.append(new_mesh_obj(name + '_L', bm, mat, smooth=smooth))
        parts.append(new_mesh_obj(name + '_R', bm_r, mat, smooth=smooth))
    else:
        parts.append(new_mesh_obj(name, bm, mat, smooth=smooth))


def bake_sunlit_vcol(obj, z_min, z_max, warm_top=1.08, cool_bot=0.76):
    """Bake soft sunlit vertical & normal-aware shading into vertex colors."""
    mesh = obj.data
    col_attr = mesh.color_attributes.get('Col')
    if col_attr is None:
        col_attr = mesh.color_attributes.new(name='Col', type='BYTE_COLOR', domain='CORNER')
    span = max(1e-3, z_max - z_min)
    sun = Vector((0.35, -0.25, 0.90)).normalized()
    verts = mesh.vertices
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            v = verts[mesh.loops[li].vertex_index]
            t = max(0.0, min(1.0, (v.co.z - z_min) / span))
            ndot = max(0.0, v.normal.dot(sun))
            shade = cool_bot + (warm_top - cool_bot) * (0.55 * t + 0.45 * ndot)
            # Subtle warm highlight on sunlit upper faces, cooler shadow underneath
            r = min(1.0, shade * (1.0 + 0.04 * t))
            g = min(1.0, shade * (1.0 + 0.01 * t))
            b = min(1.0, shade * (1.04 - 0.04 * t))
            col_attr.data[li].color = (r, g, b, 1.0)


def finalize_and_export(model_id, parts, target_height, center_xy=True, max_tris=3400):
    """Join parts? No, keep multi-material single mesh, ground to z=0, bake sunlit vcol, verify tri count, export GLB."""
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = model_id

    # Compute bounds
    bpy.context.view_layer.update()
    verts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    xs = [v.x for v in verts]
    ys = [v.y for v in verts]
    zs = [v.z for v in verts]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    min_z, max_z = min(zs), max(zs)
    cur_h = max(1e-4, max_z - min_z)

    scale = target_height / cur_h
    cx = (min_x + max_x) * 0.5 if center_xy else 0.0
    cy = (min_y + max_y) * 0.5 if center_xy else 0.0

    # Bake translation + uniform scale directly into mesh vertices so object transform is identity
    for v in obj.data.vertices:
        v.co.x = (v.co.x - cx) * scale
        v.co.y = (v.co.y - cy) * scale
        v.co.z = (v.co.z - min_z) * scale
    obj.data.update()

    # Check triangle count and decimate gently if above budget
    def count_tris(o):
        return sum(max(1, len(p.vertices) - 2) for p in o.data.polygons)

    tris = count_tris(obj)
    if tris > max_tris:
        ratio = max(0.35, (max_tris * 0.94) / tris)
        mod = obj.modifiers.new(name='Decimate', type='DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=mod.name)
        tris = count_tris(obj)

    # Re-ground precisely after any decimation
    zs2 = [v.co.z for v in obj.data.vertices]
    mz = min(zs2)
    if abs(mz) > 1e-5:
        for v in obj.data.vertices:
            v.co.z -= mz
    obj.data.update()

    zs3 = [v.co.z for v in obj.data.vertices]
    xs3 = [v.co.x for v in obj.data.vertices]
    ys3 = [v.co.y for v in obj.data.vertices]
    bake_sunlit_vcol(obj, min(zs3), max(zs3))

    out_path = os.path.join(OUT_DIR, model_id + '.glb')
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_materials='EXPORT',
        export_vertex_color='ACTIVE',
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )

    size_bytes = os.path.getsize(out_path)
    bounds = {
        'min': [round(min(xs3), 2), round(min(ys3), 2), round(min(zs3), 2)],
        'max': [round(max(xs3), 2), round(max(ys3), 2), round(max(zs3), 2)],
        'size': [
            round(max(xs3) - min(xs3), 2),
            round(max(ys3) - min(ys3), 2),
            round(max(zs3) - min(zs3), 2),
        ],
    }
    print(f"[follower] {model_id}.glb -> {tris} tris, {size_bytes} bytes, size={bounds['size']}, minZ={bounds['min'][2]}")
    return {
        'name': f'followers/{model_id}',
        'dst': f'assets/models/followers/{model_id}.glb',
        'bytes': size_bytes,
        'rigged': False,
        'tris_after': tris,
        'bounds_after': bounds,
    }


# =====================================================================
#  1. PET: TIMBER WOLF (pet_wolf.glb)
# =====================================================================
def build_pet_wolf():
    reset_scene()
    parts = []
    m_pelt   = make_mat('WolfPelt',   '#8f9aa4', 0.88)
    m_dark   = make_mat('WolfDark',   '#58626d', 0.88)
    m_cream  = make_mat('WolfCream',  '#e5d8bc', 0.86)
    m_nose   = make_mat('WolfNose',   '#252220', 0.78)
    m_eye    = make_mat('WolfEye',    '#f5b83d', 0.50, '#ffae2b', 1.2)
    m_collar = make_mat('WolfCollar', '#8c3b28', 0.82)
    m_gold   = make_mat('WolfGold',   '#dfb24c', 0.78)

    # Muscular quadruped torso (chest deep, waist tucked, haunches strong)
    torso_pts = [
        ((-14.0, 0, 13.5), 3.6, 4.2),
        ((-9.5,  0, 14.5), 5.6, 6.2),
        ((-3.5,  0, 14.2), 5.2, 5.6),
        ((3.5,   0, 14.8), 6.4, 7.2),
        ((9.5,   0, 16.0), 6.6, 7.6),
        ((13.0,  0, 18.0), 5.2, 5.8),
        ((15.5,  0, 20.5), 4.2, 4.6),
    ]
    add_part(parts, 'WolfTorso', loft_tube(torso_pts, segs=16, noise_amp=0.22, seed=1), m_pelt)

    # Cream ruff / chest mane
    ruff_pts = [
        ((7.0,  0, 11.2), 5.8, 4.5),
        ((11.5, 0, 13.5), 7.4, 6.0),
        ((14.5, 0, 17.2), 6.2, 5.2),
        ((15.8, 0, 19.6), 4.2, 3.8),
    ]
    add_part(parts, 'WolfRuff', loft_tube(ruff_pts, segs=14, shape='rock', noise_amp=0.35, seed=2), m_cream)

    # Dark dorsal stripe / saddle fur
    saddle_pts = [
        ((-11.0, 0, 17.2), 4.2, 2.2),
        ((-4.0,  0, 18.8), 4.8, 2.4),
        ((4.5,   0, 20.4), 5.6, 2.6),
        ((10.5,  0, 21.8), 4.8, 2.4),
    ]
    add_part(parts, 'WolfSaddle', loft_tube(saddle_pts, segs=11, shape='rock', seed=3), m_dark)

    # Leather scout collar + brass tag
    collar_pts = [
        ((12.4, 0, 17.4), 5.7, 6.2),
        ((13.8, 0, 18.6), 5.4, 5.8),
    ]
    add_part(parts, 'WolfCollar', loft_tube(collar_pts, segs=16), m_collar)
    add_part(parts, 'WolfTag', make_sculpted_sphere((16.2, 0, 13.8), (1.0, 1.3, 1.5), segs=11, rings=9), m_gold)

    # Sculpted wolf head & tapered muzzle
    head_pts = [
        ((13.5, 0, 20.8), 4.5, 4.4),
        ((17.0, 0, 22.0), 5.4, 5.0),
        ((20.8, 0, 21.4), 4.4, 3.8),
        ((24.8, 0, 20.2), 2.7, 2.4),
        ((27.8, 0, 19.6), 1.6, 1.5),
    ]
    add_part(parts, 'WolfHead', loft_tube(head_pts, segs=14, noise_amp=0.12, seed=4), m_pelt)

    # Cream lower jaw / cheek tufts
    jaw_pts = [
        ((18.0, 0, 19.2), 3.6, 2.0),
        ((22.5, 0, 18.5), 2.4, 1.4),
        ((26.2, 0, 18.3), 1.4, 1.0),
    ]
    add_part(parts, 'WolfJaw', loft_tube(jaw_pts, segs=11), m_cream)

    # Nose & glowing amber eyes
    add_part(parts, 'WolfNose', make_sculpted_sphere((28.2, 0, 19.8), (1.2, 1.3, 1.0), segs=11, rings=9), m_nose)
    add_part(parts, 'WolfEye', make_sculpted_sphere((21.2, 2.6, 23.0), (0.95, 0.8, 0.85), segs=11, rings=9), m_eye, mirror_y=True)

    # Pointed alert ears
    ear_pts = [
        ((16.2, 3.2, 24.8), 1.8, 1.3),
        ((16.6, 3.8, 27.5), 1.3, 0.9),
        ((17.0, 4.2, 30.2), 0.35, 0.25),
    ]
    add_part(parts, 'WolfEar', loft_tube(ear_pts, segs=9, shape='diamond'), m_dark, mirror_y=True)

    # Bushy swept tail
    tail_pts = [
        ((-13.5, 0, 14.5), 2.2, 2.4),
        ((-17.5, 0, 16.0), 3.6, 3.8),
        ((-22.0, 0, 17.5), 4.2, 4.4),
        ((-26.0, 0, 16.5), 3.0, 3.2),
        ((-29.2, 0, 14.8), 1.0, 1.1),
    ]
    add_part(parts, 'WolfTail', loft_tube(tail_pts, segs=11, shape='rock', noise_amp=0.25, seed=5), m_cream)

    # Front legs (angled shoulder, elbow, paw)
    fleg_pts = [
        ((8.5,  4.8, 13.5), 2.8, 3.0),
        ((9.2,  5.0,  8.5), 2.0, 2.2),
        ((10.5, 4.8,  3.2), 1.6, 1.7),
        ((11.8, 4.8,  1.2), 2.1, 1.8),
    ]
    add_part(parts, 'WolfFrontLeg', loft_tube(fleg_pts, segs=11), m_dark, mirror_y=True)
    add_part(parts, 'WolfFrontPaw', make_sculpted_sphere((12.4, 4.8, 1.3), (2.4, 1.9, 1.3), segs=11, rings=9), m_cream, mirror_y=True)

    # Hind legs (muscular haunch, hock bend, paw)
    hleg_pts = [
        ((-9.2,  4.8, 13.5), 3.4, 3.6),
        ((-11.5, 5.0,  8.2), 2.3, 2.4),
        ((-10.0, 4.8,  3.0), 1.6, 1.7),
        ((-8.6,  4.8,  1.2), 2.1, 1.8),
    ]
    add_part(parts, 'WolfHindLeg', loft_tube(hleg_pts, segs=11), m_dark, mirror_y=True)
    add_part(parts, 'WolfHindPaw', make_sculpted_sphere((-8.0, 4.8, 1.3), (2.4, 1.9, 1.3), segs=11, rings=9), m_cream, mirror_y=True)

    return finalize_and_export('pet_wolf', parts, target_height=34.0)


# =====================================================================
#  2. PET: EMBER IMP (pet_imp.glb)
# =====================================================================
def build_pet_imp():
    reset_scene()
    parts = []
    m_skin  = make_mat('ImpSkin',   '#d94828', 0.80)
    m_dark  = make_mat('ImpDark',   '#7a2216', 0.84)
    m_horn  = make_mat('ImpHorn',   '#3d2923', 0.82)
    m_wing  = make_mat('ImpWing',   '#b8381e', 0.82)
    m_ember = make_mat('ImpEmber',  '#ffb842', 0.45, '#ff8e26', 1.8)
    m_cloth = make_mat('ImpCloth',  '#3a2a24', 0.88)

    # Hunched mischievous imp torso
    torso_pts = [
        ((-1.0, 0,  9.0), 4.0, 4.4),
        ((0.0,  0, 14.0), 5.6, 5.8),
        ((1.5,  0, 19.5), 5.2, 5.4),
        ((2.2,  0, 23.0), 3.4, 3.6),
    ]
    add_part(parts, 'ImpTorso', loft_tube(torso_pts, segs=14, noise_amp=0.15, seed=11), m_skin)

    # Glowing ember core on chest
    add_part(parts, 'ImpCore', make_sculpted_sphere((5.4, 0, 17.5), (1.8, 2.6, 2.8), segs=11, rings=9), m_ember)

    # Tattered loincloth / belt
    belt_pts = [
        ((-0.5, 0,  9.5), 5.2, 5.5),
        ((-0.8, 0,  7.0), 5.8, 6.0),
        ((-1.0, 0,  4.8), 4.6, 4.8),
    ]
    add_part(parts, 'ImpBelt', loft_tube(belt_pts, segs=11, shape='cloak', seed=12), m_cloth)

    # Expressive imp head with pointed chin & brow
    add_part(parts, 'ImpHead', make_sculpted_sphere((2.8, 0, 27.0), (5.2, 5.0, 5.2), segs=16, rings=8, rock_amp=0.04, seed=13), m_skin)
    add_part(parts, 'ImpJaw', make_sculpted_sphere((5.6, 0, 24.4), (2.8, 2.6, 2.0), segs=11, rings=9), m_dark)

    # Glowing yellow-orange eyes
    add_part(parts, 'ImpEye', make_sculpted_sphere((7.0, 2.2, 27.6), (1.1, 1.3, 1.1), segs=11, rings=9), m_ember, mirror_y=True)

    # Swept curved ram/demon horns
    horn_pts = [
        ((3.2,  3.2, 30.8), 1.8, 1.8),
        ((1.8,  5.6, 34.4), 1.4, 1.4),
        ((-1.2, 7.6, 37.2), 0.9, 0.9),
        ((-3.8, 8.2, 38.6), 0.3, 0.3),
    ]
    add_part(parts, 'ImpHorn', loft_tube(horn_pts, segs=10, shape='diamond'), m_horn, mirror_y=True)

    # Pointed goblin-like ears
    ear_pts = [
        ((2.2,  4.8, 27.0), 1.2, 1.6),
        ((0.2,  8.4, 28.4), 0.8, 1.1),
        ((-1.6, 11.0, 29.5), 0.25, 0.3),
    ]
    add_part(parts, 'ImpEar', loft_tube(ear_pts, segs=9), m_skin, mirror_y=True)

    # Sculpted bat wings (bone spars + ribbed membrane)
    wing_spar = [
        ((-2.5,  3.2, 19.5), 1.1, 1.1),
        ((-6.5,  8.5, 25.0), 0.9, 0.9),
        ((-10.0, 14.5, 27.5), 0.6, 0.6),
        ((-12.5, 17.5, 23.0), 0.3, 0.3),
    ]
    add_part(parts, 'ImpWingSpar', loft_tube(wing_spar, segs=9), m_horn, mirror_y=True)

    wing_mem = [
        ((-2.8,  3.5, 18.0), 0.7, 4.2),
        ((-6.5,  8.8, 20.5), 0.6, 6.2),
        ((-9.8, 13.8, 21.8), 0.5, 5.4),
        ((-12.2, 17.0, 20.0), 0.3, 2.2),
    ]
    add_part(parts, 'ImpWingMem', loft_tube(wing_mem, segs=9, shape='blade'), m_wing, mirror_y=True)

    # Clawed arms holding fireballs
    arm_pts = [
        ((1.8,  5.2, 19.8), 1.9, 1.9),
        ((4.2,  7.4, 15.8), 1.5, 1.5),
        ((7.8,  7.2, 14.5), 1.4, 1.4),
        ((9.6,  6.8, 15.0), 1.6, 1.6),
    ]
    add_part(parts, 'ImpArm', loft_tube(arm_pts, segs=11), m_skin, mirror_y=True)
    # Floating ember orb in right hand
    add_part(parts, 'ImpFireball', make_sculpted_sphere((12.0, -7.0, 16.5), (2.4, 2.4, 2.6), segs=11, rings=6, rock_amp=0.14, seed=14), m_ember)

    # Digitigrade legs grounded at z=0
    leg_pts = [
        ((-0.5, 3.0, 9.2), 2.1, 2.2),
        ((-2.2, 3.6, 5.2), 1.5, 1.6),
        ((0.4,  3.6, 1.8), 1.3, 1.4),
        ((2.2,  3.6, 0.8), 1.8, 1.4),
    ]
    add_part(parts, 'ImpLeg', loft_tube(leg_pts, segs=11), m_dark, mirror_y=True)

    # Whip-like spade tail
    tail_pts = [
        ((-3.8, 0,  9.5), 1.3, 1.3),
        ((-9.0, 0,  7.5), 1.0, 1.0),
        ((-14.0, 0, 10.0), 0.8, 0.8),
        ((-16.8, 0, 13.8), 0.6, 0.6),
        ((-18.2, 0, 16.0), 2.0, 1.2),
        ((-19.4, 0, 18.2), 0.25, 0.25),
    ]
    add_part(parts, 'ImpTail', loft_tube(tail_pts, segs=9, shape='diamond'), m_dark)

    return finalize_and_export('pet_imp', parts, target_height=38.0)


# =====================================================================
#  3. PET: RUNIC GOLEM (pet_golem.glb)
# =====================================================================
def build_pet_golem():
    reset_scene()
    parts = []
    m_stone  = make_mat('GolemStone',  '#767f8a', 0.90)
    m_slate  = make_mat('GolemSlate',  '#4e555e', 0.92)
    m_moss   = make_mat('GolemMoss',   '#4a7542', 0.90)
    m_rune   = make_mat('GolemRune',   '#5be8f0', 0.40, '#44e5f0', 2.0)

    # Massive tapered stone torso (wide bouldered shoulders, narrower waist)
    torso_pts = [
        ((0.0, 0, 18.0), 8.0,  9.0),
        ((0.5, 0, 26.0), 11.5, 13.5),
        ((1.0, 0, 36.0), 14.0, 16.8),
        ((0.5, 0, 44.0), 11.5, 14.0),
        ((0.0, 0, 47.0), 7.0,  8.5),
    ]
    add_part(parts, 'GolemTorso', loft_tube(torso_pts, segs=14, shape='rock', noise_amp=0.6, seed=21), m_stone, smooth=False)

    # Recessed glowing cyan rune core & chest glyph bands
    add_part(parts, 'GolemCore', make_sculpted_sphere((13.0, 0, 33.5), (3.2, 4.4, 5.2), segs=11, rings=6, rock_amp=0.08, seed=22), m_rune, smooth=False)
    add_part(parts, 'GolemRuneBand', make_sculpted_box((11.8, 0, 33.5), (3.5, 13.5, 2.2), bevel=0.2), m_rune, smooth=False)

    # Craggy shoulder boulders with moss caps
    add_part(parts, 'GolemPauldron', make_sculpted_sphere((0.5, 17.5, 40.5), (9.5, 8.2, 8.5), segs=14, rings=10, rock_amp=0.14, seed=23), m_slate, smooth=False, mirror_y=True)
    add_part(parts, 'GolemMossCap', make_sculpted_sphere((0.0, 17.8, 46.5), (6.5, 5.8, 2.6), segs=11, rings=8, rock_amp=0.18, seed=24), m_moss, smooth=False, mirror_y=True)

    # Heavy monolith head embedded between shoulders + glowing visor rune
    head_pts = [
        ((1.0, 0, 45.0), 6.2, 6.8),
        ((1.8, 0, 50.5), 7.2, 7.6),
        ((1.5, 0, 56.0), 5.6, 6.0),
    ]
    add_part(parts, 'GolemHead', loft_tube(head_pts, segs=11, shape='rock', seed=25), m_stone, smooth=False)
    add_part(parts, 'GolemVisor', make_sculpted_box((8.4, 0, 51.2), (1.8, 7.2, 1.8), bevel=0.15), m_rune, smooth=False)

    # Floating back rune crystal spire
    spire_pts = [
        ((-11.5, 0, 35.0), 2.8, 2.8),
        ((-14.5, 0, 45.0), 3.6, 3.6),
        ((-16.2, 0, 54.0), 0.6, 0.6),
    ]
    add_part(parts, 'GolemSpire', loft_tube(spire_pts, segs=9, shape='diamond'), m_rune, smooth=False)

    # Massive stone arms & crushing boulder fists
    arm_pts = [
        ((1.0, 18.0, 37.0), 5.2, 5.4),
        ((3.5, 20.5, 26.5), 5.8, 6.0),
        ((7.2, 19.5, 16.5), 6.8, 7.0),
        ((8.5, 18.8, 12.0), 5.6, 5.8),
    ]
    add_part(parts, 'GolemArm', loft_tube(arm_pts, segs=11, shape='rock', noise_amp=0.4, seed=26), m_stone, smooth=False, mirror_y=True)
    # Glowing knuckle runes
    add_part(parts, 'GolemFistRune', make_sculpted_box((13.6, 19.0, 16.0), (2.2, 4.4, 4.4), bevel=0.2), m_rune, smooth=False, mirror_y=True)

    # Thick pillar legs grounded firmly at z=0
    leg_pts = [
        ((0.0, 7.8, 19.5), 5.6, 5.8),
        ((0.5, 8.4, 10.0), 6.0, 6.2),
        ((1.2, 8.6,  2.8), 6.8, 6.6),
        ((1.5, 8.6,  0.0), 7.2, 6.8),
    ]
    add_part(parts, 'GolemLeg', loft_tube(leg_pts, segs=11, shape='rock', noise_amp=0.35, seed=27), m_slate, smooth=False, mirror_y=True)

    return finalize_and_export('pet_golem', parts, target_height=58.0)


# =====================================================================
#  4. PET: MIST SPIRIT (pet_spirit.glb)
# =====================================================================
def build_pet_spirit():
    reset_scene()
    parts = []
    m_veil   = make_mat('SpiritVeil',  '#64beff', 0.58, '#46a8f0', 0.65)
    m_deep   = make_mat('SpiritDeep',  '#3a82c4', 0.65, '#2b68a8', 0.45)
    m_core   = make_mat('SpiritCore',  '#d6f7ff', 0.35, '#a8ecff', 2.2)
    m_gold   = make_mat('SpiritGold',  '#d8c882', 0.65, '#c8b060', 0.5)

    # Swirling tapered spectral wisp tail -> flowing upper cloak (grounded tip at z=0)
    body_pts = [
        ((-4.5, 0,  0.0), 0.7, 0.7),
        ((-3.5, 0,  5.5), 2.2, 2.2),
        ((-1.2, 0, 12.5), 4.6, 4.8),
        ((0.0,  0, 20.5), 7.2, 7.6),
        ((0.8,  0, 28.0), 7.6, 8.2),
        ((1.2,  0, 34.0), 5.6, 6.0),
        ((0.5,  0, 38.0), 2.4, 2.6),
    ]
    add_part(parts, 'SpiritBody', loft_tube(body_pts, segs=16, shape='cloak', noise_amp=0.25, seed=31), m_veil)

    # Flowing outer spectral mantle / hooded cowl
    hood_pts = [
        ((-1.5, 0, 26.0), 8.2, 9.2),
        ((0.0,  0, 32.0), 7.8, 8.4),
        ((1.5,  0, 38.0), 6.2, 6.4),
        ((-1.0, 0, 42.0), 3.0, 3.2),
        ((-4.5, 0, 43.2), 0.6, 0.6),
    ]
    add_part(parts, 'SpiritHood', loft_tube(hood_pts, segs=14, shape='cloak', seed=32), m_deep)

    # Bright luminous soul core & twin spirit eyes
    add_part(parts, 'SpiritCore', make_sculpted_sphere((3.6, 0, 25.0), (3.4, 3.4, 4.2), segs=14, rings=11), m_core)
    add_part(parts, 'SpiritEye', make_sculpted_sphere((6.0, 2.0, 33.8), (1.0, 1.1, 0.8), segs=11, rings=9), m_core, mirror_y=True)

    # Wispy outstretched spectral arms
    arm_pts = [
        ((0.5,  6.5, 28.0), 2.0, 2.0),
        ((3.5, 10.5, 25.5), 1.8, 1.6),
        ((7.8, 11.8, 24.0), 1.3, 1.1),
        ((10.5, 11.0, 23.5), 0.4, 0.4),
    ]
    add_part(parts, 'SpiritArm', loft_tube(arm_pts, segs=10), m_veil, mirror_y=True)

    # Orbiting tilted arcane halo ring
    ring_segs = 28
    ring_pts = []
    rad = 13.5
    for i in range(ring_segs + 1):
        a = (i / ring_segs) * math.tau
        x = math.cos(a) * rad
        y = math.sin(a) * rad
        z = 24.0 + math.sin(a) * 3.6 + math.cos(a) * 1.8
        ring_pts.append(((x, y, z), 0.85, 0.85))
    add_part(parts, 'SpiritHalo', loft_tube(ring_pts, segs=9, cap_start=False, cap_end=False), m_gold)

    # 3 orbiting floating soul motes (faceted diamonds)
    for k, (mx, my, mz) in enumerate([(13.8, 0, 25.8), (-7.0, 12.2, 27.5), (-7.0, -12.2, 20.5)]):
        mote_pts = [
            ((mx, my, mz - 2.2), 0.2, 0.2),
            ((mx, my, mz),       1.4, 1.4),
            ((mx, my, mz + 2.2), 0.2, 0.2),
        ]
        add_part(parts, f'SpiritMote_{k}', loft_tube(mote_pts, segs=5, shape='diamond'), m_core, smooth=False)

    return finalize_and_export('pet_spirit', parts, target_height=44.0)


# =====================================================================
#  SHARED HUMANOID MERCENARY BASE BUILDER
# =====================================================================
def add_humanoid_legs_and_torso(parts, mats, broad=1.0, robe=False):
    """
    Adds sculpted boots, legs/robe, torso, head, and neck for mercenaries.
    mats dict: skin, armor, trim, cloth, leather, dark
    """
    if robe:
        # Layered flowing arcane robe skirt grounded at z=0
        robe_pts = [
            ((-0.5, 0,  0.0), 11.5 * broad, 11.8 * broad),
            ((-0.2, 0,  8.5), 10.2 * broad, 10.6 * broad),
            ((0.0,  0, 18.0),  8.2 * broad,  8.8 * broad),
            ((0.2,  0, 26.5),  6.6 * broad,  7.4 * broad),
        ]
        add_part(parts, 'MercRobeSkirt', loft_tube(robe_pts, segs=16, shape='cloak', seed=41), mats['armor'])
        # Gold hem trim
        hem_pts = [
            ((-0.5, 0, 0.2), 11.8 * broad, 12.1 * broad),
            ((-0.4, 0, 2.2), 11.4 * broad, 11.7 * broad),
        ]
        add_part(parts, 'MercRobeHem', loft_tube(hem_pts, segs=16, shape='cloak', seed=41), mats['trim'])
    else:
        # Sculpted armored/leather legs & grounded boots
        leg_pts = [
            ((0.0, 4.4 * broad, 26.0), 3.6 * broad, 3.8 * broad),
            ((0.4, 4.8 * broad, 16.0), 3.1 * broad, 3.3 * broad),
            ((0.0, 4.8 * broad,  7.0), 2.8 * broad, 3.0 * broad),
            ((0.8, 4.8 * broad,  2.2), 3.0 * broad, 3.1 * broad),
        ]
        add_part(parts, 'MercLeg', loft_tube(leg_pts, segs=11), mats['dark'], mirror_y=True)
        # Boot toe & cuff
        add_part(parts, 'MercBoot', make_sculpted_sphere((2.6, 4.8 * broad, 1.8), (4.4, 2.9 * broad, 1.9), segs=11, rings=9), mats['leather'], mirror_y=True)
        # Knee guard
        add_part(parts, 'MercKnee', make_sculpted_sphere((3.2, 4.8 * broad, 15.2), (1.8, 2.4 * broad, 2.2), segs=9, rings=8), mats['trim'], mirror_y=True)

    # Sculpted chest / cuirass / tunic
    torso_pts = [
        ((0.0, 0, 25.5), 6.2 * broad, 7.6 * broad),
        ((0.5, 0, 32.0), 6.8 * broad, 8.6 * broad),
        ((0.8, 0, 40.5), 7.8 * broad, 10.6 * broad),
        ((0.5, 0, 45.5), 6.6 * broad, 9.2 * broad),
        ((0.2, 0, 48.0), 3.6 * broad, 4.0 * broad),
    ]
    add_part(parts, 'MercTorso', loft_tube(torso_pts, segs=14), mats['armor'])

    # Belt + buckle
    belt_pts = [
        ((0.2, 0, 25.2), 7.0 * broad, 8.4 * broad),
        ((0.3, 0, 28.0), 7.0 * broad, 8.4 * broad),
    ]
    add_part(parts, 'MercBelt', loft_tube(belt_pts, segs=14), mats['leather'])
    add_part(parts, 'MercBuckle', make_sculpted_box((7.3 * broad, 0, 26.6), (1.2, 3.0, 2.6), bevel=0.18), mats['trim'])

    # Sculpted head + jawline + nose
    add_part(parts, 'MercHead', make_sculpted_sphere((0.6, 0, 52.8), (5.2, 4.8, 5.6), segs=14, rings=11), mats['skin'])
    add_part(parts, 'MercNose', make_sculpted_sphere((5.8, 0, 52.5), (1.1, 0.9, 1.3), segs=9, rings=8), mats['skin'])


# =====================================================================
#  5. MERCENARY: VARROCK SELLSWORD (merc_sellsword.glb)
# =====================================================================
def build_merc_sellsword():
    reset_scene()
    parts = []
    mats = {
        'skin':    make_mat('SellSkin',    '#e5bfa0', 0.82),
        'armor':   make_mat('SellSteel',   '#9ca8b6', 0.78),
        'trim':    make_mat('SellGold',    '#dfb044', 0.78),
        'cloth':   make_mat('SellCrimson', '#b5312a', 0.86),
        'leather': make_mat('SellLeather', '#5b3c28', 0.88),
        'dark':    make_mat('SellChain',   '#5d6672', 0.84),
        'blade':   make_mat('SellBlade',   '#c8d4e0', 0.76),
    }

    add_humanoid_legs_and_torso(parts, mats, broad=1.05, robe=False)

    # Crimson Varrock tabard front & back drape
    tabard_f = [
        ((7.2, 0, 41.0), 1.0, 5.6),
        ((7.6, 0, 31.0), 1.0, 5.2),
        ((7.2, 0, 17.5), 0.9, 4.6),
    ]
    add_part(parts, 'SellTabardF', loft_tube(tabard_f, segs=9, shape='shield'), mats['cloth'])

    # Flowing crimson cape behind shoulders
    cape_pts = [
        ((-6.8, 0, 44.0), 1.2, 9.2),
        ((-9.2, 0, 31.0), 1.2, 10.6),
        ((-11.8, 0, 16.0), 1.1, 12.2),
        ((-13.4, 0,  6.5), 0.9, 12.8),
    ]
    add_part(parts, 'SellCape', loft_tube(cape_pts, segs=11, shape='cloak', seed=51), mats['cloth'])

    # Layered steel pauldrons with gold rim
    add_part(parts, 'SellPauldron', make_sculpted_sphere((0.5, 11.8, 43.2), (5.2, 4.6, 4.4), segs=11, rings=9), mats['armor'], mirror_y=True)
    add_part(parts, 'SellPauldronTrim', make_sculpted_sphere((0.5, 12.6, 41.6), (5.0, 4.0, 1.4), segs=11, rings=8), mats['trim'], mirror_y=True)

    # Knight sallet/kettle helm with crimson crest plume
    helm_pts = [
        ((0.4, 0, 52.8), 6.0, 5.8),
        ((0.6, 0, 56.8), 6.2, 5.8),
        ((0.4, 0, 60.5), 4.6, 4.4),
        ((0.2, 0, 62.5), 2.2, 2.2),
    ]
    add_part(parts, 'SellHelm', loft_tube(helm_pts, segs=14), mats['armor'])
    # Visor brim
    add_part(parts, 'SellBrim', make_sculpted_box((4.8, 0, 55.2), (4.4, 9.8, 1.4), rot=(0, 0.2, 0), bevel=0.2), mats['trim'])
    # Plume crest
    plume_pts = [
        ((1.5,  0, 62.2), 1.2, 1.8),
        ((-2.0, 0, 64.5), 1.4, 2.4),
        ((-6.8, 0, 62.8), 1.3, 2.2),
        ((-10.5, 0, 58.0), 0.7, 1.2),
    ]
    add_part(parts, 'SellPlume', loft_tube(plume_pts, segs=10), mats['cloth'])

    # Right arm (-Y) holding broadsword forward-up
    rarm_pts = [
        ((0.8, -11.5, 41.5), 2.8, 2.8),
        ((3.5, -12.6, 33.5), 2.5, 2.5),
        ((9.5, -11.6, 30.8), 2.4, 2.4),
    ]
    add_part(parts, 'SellArmR', loft_tube(rarm_pts, segs=11), mats['armor'])

    # Broadsword (pommel, grip, crossguard, diamond fuller blade)
    grip_pts = [
        ((8.2, -11.6, 26.0), 1.0, 1.0),
        ((10.6, -11.6, 33.2), 1.0, 1.0),
    ]
    add_part(parts, 'SellSwordGrip', loft_tube(grip_pts, segs=9), mats['leather'])
    add_part(parts, 'SellCrossguard', make_sculpted_box((10.8, -11.6, 34.0), (2.0, 8.2, 1.6), rot=(0, 0.3, 0), bevel=0.18), mats['trim'])
    blade_pts = [
        ((11.2, -11.6, 34.8), 2.2, 0.9),
        ((16.5, -11.6, 48.0), 1.9, 0.8),
        ((20.5, -11.6, 58.0), 1.4, 0.6),
        ((22.4, -11.6, 62.5), 0.15, 0.15),
    ]
    add_part(parts, 'SellBlade', loft_tube(blade_pts, segs=9, shape='diamond'), mats['blade'], smooth=False)

    # Left arm (+Y) bracing heraldic kite shield
    larm_pts = [
        ((0.8, 11.5, 41.5), 2.8, 2.8),
        ((3.5, 12.6, 34.0), 2.5, 2.5),
        ((8.0, 11.6, 32.5), 2.4, 2.4),
    ]
    add_part(parts, 'SellArmL', loft_tube(larm_pts, segs=11), mats['armor'])

    # Kite shield (tapered heraldic silhouette + gold rim & boss)
    shield_pts = [
        ((10.8, 12.2, 19.0), 1.4, 0.8),
        ((11.2, 12.2, 26.5), 1.8, 5.2),
        ((11.4, 12.2, 35.5), 2.0, 7.8),
        ((11.2, 12.2, 42.5), 1.8, 7.6),
        ((10.8, 12.2, 44.5), 1.4, 5.2),
    ]
    add_part(parts, 'SellShield', loft_tube(shield_pts, segs=11, shape='shield'), mats['cloth'])
    add_part(parts, 'SellShieldBoss', make_sculpted_sphere((13.0, 12.2, 34.5), (1.4, 2.8, 3.2), segs=11, rings=9), mats['trim'])

    return finalize_and_export('merc_sellsword', parts, target_height=64.0)


# =====================================================================
#  6. MERCENARY: MORYTANIA RANGER (merc_ranger.glb)
# =====================================================================
def build_merc_ranger():
    reset_scene()
    parts = []
    mats = {
        'skin':    make_mat('RngSkin',    '#e5bfa0', 0.82),
        'armor':   make_mat('RngGreen',   '#3b6e44', 0.86),
        'trim':    make_mat('RngGold',    '#c89d46', 0.80),
        'cloth':   make_mat('RngCloak',   '#284d31', 0.88),
        'leather': make_mat('RngLeather', '#6b4428', 0.86),
        'dark':    make_mat('RngPants',   '#3e352c', 0.88),
        'wood':    make_mat('RngBow',     '#8a562c', 0.84),
        'fletch':  make_mat('RngFletch',  '#e8dec8', 0.84),
    }

    add_humanoid_legs_and_torso(parts, mats, broad=0.96, robe=False)

    # Leather brigandine chest vest & bandolier strap
    vest_pts = [
        ((0.4, 0, 28.0), 7.2, 8.2),
        ((0.8, 0, 38.5), 8.2, 9.8),
        ((0.5, 0, 44.0), 6.8, 8.4),
    ]
    add_part(parts, 'RngVest', loft_tube(vest_pts, segs=14), mats['leather'])

    # Forest cloak + pointed ranger hood
    cloak_pts = [
        ((-5.8, 0, 45.0), 1.4, 9.4),
        ((-8.5, 0, 32.0), 1.4, 10.8),
        ((-11.0, 0, 17.5), 1.2, 11.8),
        ((-12.5, 0,  9.5), 1.0, 12.0),
    ]
    add_part(parts, 'RngCloak', loft_tube(cloak_pts, segs=11, shape='cloak', seed=61), mats['cloth'])

    hood_pts = [
        ((0.2,  0, 50.0), 6.6, 6.4),
        ((0.5,  0, 55.8), 6.8, 6.5),
        ((-2.2, 0, 60.2), 5.0, 4.8),
        ((-7.0, 0, 61.5), 2.4, 2.2),
        ((-11.0, 0, 59.5), 0.5, 0.5),
    ]
    add_part(parts, 'RngHood', loft_tube(hood_pts, segs=14, shape='cloak', seed=62), mats['armor'])

    # Back quiver with fletched arrows
    quiv_pts = [
        ((-8.2, -3.5, 29.0), 2.0, 2.2),
        ((-9.2, -4.5, 45.5), 2.6, 2.8),
    ]
    add_part(parts, 'RngQuiver', loft_tube(quiv_pts, segs=11), mats['leather'])
    for k, (oy, oz) in enumerate([(-3.5, 49.5), (-5.0, 50.5), (-4.2, 51.2)]):
        add_part(parts, f'RngFletch_{k}', make_sculpted_sphere((-9.8, oy, oz), (0.9, 0.9, 2.4), segs=9, rings=8), mats['fletch'])

    # Left arm (+Y) extended forward holding curved yew longbow
    larm_pts = [
        ((0.6, 10.2, 41.5), 2.5, 2.5),
        ((6.0, 10.8, 38.5), 2.2, 2.2),
        ((13.0, 9.2, 37.5), 2.0, 2.0),
    ]
    add_part(parts, 'RngArmL', loft_tube(larm_pts, segs=11), mats['armor'])

    # Right arm (-Y) drawing bowstring back toward cheek
    rarm_pts = [
        ((0.6, -10.2, 41.5), 2.5, 2.5),
        ((2.5, -12.0, 38.5), 2.2, 2.2),
        ((7.0,  -6.5, 38.0), 2.0, 2.0),
    ]
    add_part(parts, 'RngArmR', loft_tube(rarm_pts, segs=11), mats['armor'])

    # Sculpted recurve yew longbow (vertical arc in front of left hand)
    bow_pts = []
    for i in range(11):
        t = (i / 10.0) * 2.0 - 1.0  # -1 to +1
        bx = 14.5 - (t * t) * 7.8 + (0.9 if abs(t) > 0.78 else 0.0)
        bz = 37.5 + t * 22.0
        r = 1.25 - abs(t) * 0.65
        bow_pts.append(((bx, 8.2, bz), r, r * 0.85))
    add_part(parts, 'RngLongbow', loft_tube(bow_pts, segs=10), mats['wood'])

    # Drawn arrow nocked on bow
    arrow_pts = [
        ((6.8,  8.2, 37.6), 0.35, 0.35),
        ((18.5, 8.2, 37.6), 0.35, 0.35),
        ((21.5, 8.2, 37.6), 1.1, 0.5),
        ((23.8, 8.2, 37.6), 0.1, 0.1),
    ]
    add_part(parts, 'RngArrow', loft_tube(arrow_pts, segs=5, shape='diamond'), mats['trim'])

    return finalize_and_export('merc_ranger', parts, target_height=64.0)


# =====================================================================
#  7. MERCENARY: LUMBRIDGE BATTLEMAGE (merc_mage.glb)
# =====================================================================
def build_merc_mage():
    reset_scene()
    parts = []
    mats = {
        'skin':    make_mat('MageSkin',   '#e5bfa0', 0.82),
        'armor':   make_mat('MageBlue',   '#2e5aa8', 0.84),
        'trim':    make_mat('MageGold',   '#e2b548', 0.76),
        'cloth':   make_mat('MageMantle', '#1f3e78', 0.86),
        'leather': make_mat('MageBelt',   '#5c3b24', 0.86),
        'dark':    make_mat('MageWood',   '#5e3e26', 0.88),
        'orb':     make_mat('MageOrb',    '#7ee8ff', 0.35, '#5ad6ff', 2.2),
        'beard':   make_mat('MageBeard',  '#dce2e8', 0.86),
    }

    add_humanoid_legs_and_torso(parts, mats, broad=0.98, robe=True)

    # Arcane shoulder mantle with gold stole
    mantle_pts = [
        ((0.2, 0, 38.0), 8.6, 11.8),
        ((0.4, 0, 44.0), 8.0, 11.2),
        ((0.2, 0, 47.5), 5.0,  6.2),
    ]
    add_part(parts, 'MageMantle', loft_tube(mantle_pts, segs=14, shape='cloak', seed=71), mats['cloth'])

    # Wizard beard
    beard_pts = [
        ((4.5, 0, 50.0), 2.4, 3.2),
        ((5.8, 0, 45.2), 2.2, 2.8),
        ((5.2, 0, 40.5), 1.0, 1.4),
    ]
    add_part(parts, 'MageBeard', loft_tube(beard_pts, segs=10), mats['beard'])

    # Iconic pointed OSRS wizard hat with wide brim, gold band, and crooked tip
    brim_pts = [
        ((0.4, 0, 55.6), 11.2, 11.2),
        ((0.4, 0, 56.8), 10.6, 10.6),
        ((0.4, 0, 57.6),  6.0,  6.0),
    ]
    add_part(parts, 'MageHatBrim', loft_tube(brim_pts, segs=14), mats['armor'])
    band_pts = [
        ((0.4, 0, 57.2), 6.2, 6.2),
        ((0.3, 0, 59.0), 5.7, 5.7),
    ]
    add_part(parts, 'MageHatBand', loft_tube(band_pts, segs=16), mats['trim'])
    cone_pts = [
        ((0.3,  0, 58.8), 5.5, 5.5),
        ((-0.8, 0, 64.5), 3.6, 3.6),
        ((-3.5, 0, 69.8), 1.8, 1.8),
        ((-6.8, 0, 72.2), 0.35, 0.35),
    ]
    add_part(parts, 'MageHatCone', loft_tube(cone_pts, segs=14), mats['armor'])

    # Flared wizard sleeves (right holding staff, left casting)
    rarm_pts = [
        ((0.5, -10.5, 42.5), 2.8, 2.8),
        ((4.5, -12.0, 35.5), 3.4, 3.6),
        ((9.8, -11.4, 34.0), 4.0, 4.4),
    ]
    add_part(parts, 'MageArmR', loft_tube(rarm_pts, segs=11), mats['armor'])
    larm_pts = [
        ((0.5, 10.5, 42.5), 2.8, 2.8),
        ((4.8, 12.2, 37.0), 3.4, 3.6),
        ((10.5, 10.8, 39.0), 3.8, 4.2),
    ]
    add_part(parts, 'MageArmL', loft_tube(larm_pts, segs=11), mats['armor'])
    # Arcane casting spark in left hand
    add_part(parts, 'MageCastSpark', make_sculpted_sphere((13.5, 10.2, 40.5), (2.2, 2.2, 2.2), segs=11, rings=6, rock_amp=0.12, seed=72), mats['orb'])

    # Gnarled arcane battlestaff + golden cradle + glowing frost-azure orb
    staff_pts = [
        ((10.5, -11.6,  2.0), 1.0, 1.0),
        ((10.8, -11.8, 22.0), 1.1, 1.1),
        ((11.2, -11.6, 40.0), 1.2, 1.2),
        ((12.4, -11.4, 54.0), 1.4, 1.4),
        ((11.8, -11.6, 59.0), 1.0, 1.0),
    ]
    add_part(parts, 'MageStaff', loft_tube(staff_pts, segs=10, noise_amp=0.15, seed=73), mats['dark'])
    # Cradle prongs
    for side in (-1, 1):
        prong_pts = [
            ((11.8, -11.6 + side * 0.8, 57.5), 0.7, 0.7),
            ((12.2, -11.6 + side * 3.8, 61.5), 0.6, 0.6),
            ((12.0, -11.6 + side * 2.8, 65.5), 0.35, 0.35),
        ]
        add_part(parts, f'MageProng_{side}', loft_tube(prong_pts, segs=5), mats['trim'])
    add_part(parts, 'MageStaffOrb', make_sculpted_sphere((12.0, -11.6, 62.2), (3.4, 3.4, 3.6), segs=14, rings=11), mats['orb'])

    # Spellbook strapped to hip
    add_part(parts, 'MageBook', make_sculpted_box((1.5, 9.6, 23.0), (5.5, 2.2, 7.0), rot=(0.15, 0.1, 0.2), bevel=0.15), mats['leather'])

    return finalize_and_export('merc_mage', parts, target_height=66.0)


# =====================================================================
#  8. MERCENARY: BARROWS BERSERKER (merc_berserker.glb)
# =====================================================================
def build_merc_berserker():
    reset_scene()
    parts = []
    mats = {
        'skin':    make_mat('BzkSkin',    '#dfa984', 0.82),
        'armor':   make_mat('BzkIron',    '#59606b', 0.80),
        'trim':    make_mat('BzkBronze',  '#c68e42', 0.78),
        'cloth':   make_mat('BzkFur',     '#785942', 0.90),
        'leather': make_mat('BzkLeather', '#4d3120', 0.88),
        'dark':    make_mat('BzkGreaves', '#424750', 0.84),
        'blade':   make_mat('BzkSteel',   '#b8c2cc', 0.76),
        'horn':    make_mat('BzkHorn',    '#e2d5b8', 0.82),
    }

    # Broad, muscular barbarian frame
    add_humanoid_legs_and_torso(parts, mats, broad=1.18, robe=False)

    # Heavy fur mantle across broad shoulders
    fur_pts = [
        ((-1.0, 0, 41.5), 9.6, 15.6),
        ((-0.5, 0, 45.8), 8.6, 14.4),
        ((-0.8, 0, 48.5), 5.8,  9.2),
    ]
    add_part(parts, 'BzkFurMantle', loft_tube(fur_pts, segs=14, shape='rock', noise_amp=0.5, seed=81), mats['cloth'])

    # Pelt cape hanging down back
    pelt_pts = [
        ((-7.6, 0, 43.0), 1.6, 11.0),
        ((-10.2, 0, 29.0), 1.6, 12.2),
        ((-12.4, 0, 14.0), 1.3, 13.0),
    ]
    add_part(parts, 'BzkPeltCape', loft_tube(pelt_pts, segs=11, shape='cloak', noise_amp=0.35, seed=82), mats['cloth'])

    # Spiked iron shoulder plates
    add_part(parts, 'BzkPauldron', make_sculpted_sphere((0.8, 14.2, 43.5), (5.8, 5.2, 4.8), segs=11, rings=6, rock_amp=0.06, seed=83), mats['armor'], mirror_y=True)

    # Horned Barrows warhelm
    helm_pts = [
        ((0.6, 0, 53.0), 6.2, 6.0),
        ((0.6, 0, 57.5), 6.3, 6.0),
        ((0.4, 0, 61.5), 4.4, 4.2),
    ]
    add_part(parts, 'BzkHelm', loft_tube(helm_pts, segs=14), mats['armor'])
    # Nasal guard
    add_part(parts, 'BzkNasal', make_sculpted_box((6.5, 0, 53.5), (1.4, 1.8, 5.5), bevel=0.15), mats['trim'])
    # Sweeping curved bull horns
    horn_pts = [
        ((0.8,  5.6, 57.2), 1.8, 1.8),
        ((1.8,  9.8, 59.5), 1.4, 1.4),
        ((3.6, 13.0, 63.5), 0.9, 0.9),
        ((4.6, 13.8, 67.2), 0.25, 0.25),
    ]
    add_part(parts, 'BzkHorn', loft_tube(horn_pts, segs=10), mats['horn'], mirror_y=True)

    # Muscular arms gripping massive two-handed battleaxe
    rarm_pts = [
        ((0.8, -13.2, 41.5), 3.4, 3.4),
        ((4.5, -14.8, 34.0), 3.1, 3.1),
        ((10.5, -11.5, 31.5), 2.8, 2.8),
    ]
    add_part(parts, 'BzkArmR', loft_tube(rarm_pts, segs=11), mats['skin'])
    larm_pts = [
        ((0.8, 13.2, 41.5), 3.4, 3.4),
        ((5.5, 14.2, 34.5), 3.1, 3.1),
        ((11.5, 5.5, 33.5), 2.8, 2.8),
    ]
    add_part(parts, 'BzkArmL', loft_tube(larm_pts, segs=11), mats['skin'])

    # Massive double-bladed Barrows battleaxe
    haft_pts = [
        ((9.5, -14.5, 16.0), 1.2, 1.2),
        ((11.0, -6.0, 32.5), 1.25, 1.25),
        ((13.5,  3.0, 50.0), 1.35, 1.35),
        ((14.8,  7.0, 58.0), 1.5, 1.5),
    ]
    add_part(parts, 'BzkAxeHaft', loft_tube(haft_pts, segs=10), mats['leather'])
    # Double crescent axe blades
    for side in (-1, 1):
        axe_blade = [
            ((13.8, 4.5, 52.0), 1.6, 1.2),
            ((13.8 + side * 6.5, 4.5 + side * 2.2, 53.5), 1.2, 4.6),
            ((13.8 + side * 11.2, 4.5 + side * 3.8, 54.5), 0.35, 7.6),
        ]
        add_part(parts, f'BzkAxeBlade_{side}', loft_tube(axe_blade, segs=9, shape='blade'), mats['blade'], smooth=False)
    # Bronze axe collar & top spike
    add_part(parts, 'BzkAxeSpike', loft_tube([
        ((14.6, 6.6, 57.5), 1.6, 1.6),
        ((15.8, 9.2, 63.5), 0.25, 0.25),
    ], segs=5, shape='diamond'), mats['trim'], smooth=False)

    return finalize_and_export('merc_berserker', parts, target_height=68.0)


# =====================================================================
#  Main
# =====================================================================
BUILDERS = [
    ('pet_wolf',       build_pet_wolf),
    ('pet_imp',        build_pet_imp),
    ('pet_golem',      build_pet_golem),
    ('pet_spirit',     build_pet_spirit),
    ('merc_sellsword', build_merc_sellsword),
    ('merc_ranger',    build_merc_ranger),
    ('merc_mage',      build_merc_mage),
    ('merc_berserker', build_merc_berserker),
]


def main():
    t0 = time.time()
    entries = []
    for mid, fn in BUILDERS:
        entries.append(fn())

    # Write followers/manifest.json
    sub_manifest = {
        'generator': 'tools/blender/rs_follower_models.py',
        'blender': bpy.app.version_string,
        'count': len(entries),
        'models': entries,
    }
    sub_path = os.path.join(OUT_DIR, 'manifest.json')
    with open(sub_path, 'w') as f:
        json.dump(sub_manifest, f, indent=2)
    print(f"[manifest] wrote {sub_path}")

    # Register all 8 followers in root assets/models/manifest.json
    root_mpath = os.path.join(ROOT, 'assets', 'models', 'manifest.json')
    if os.path.exists(root_mpath):
        with open(root_mpath, 'r') as f:
            root_m = json.load(f)
        existing = root_m.get('models', [])
        new_names = {e['name'] for e in entries}
        existing = [e for e in existing if e.get('name') not in new_names]
        existing.extend(entries)
        root_m['models'] = existing
        root_m['ok'] = len(existing)
        with open(root_mpath, 'w') as f:
            json.dump(root_m, f, indent=2)
        print(f"[manifest] updated {root_mpath} ({len(existing)} total models)")

    print(f"[done] built {len(entries)} follower models in {time.time() - t0:.2f}s")


if __name__ == '__main__':
    main()


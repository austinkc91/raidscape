#!/usr/bin/env python3
"""
Raidscape — headless Blender GLB asset pipeline.

Run with Blender 5.x in background mode:

    blender --background --python tools/blender/rs_asset_pipeline.py -- <command> ...

Commands
--------
  inspect <file.glb> [--json out.json]
      Print a summary (nodes, meshes, materials, textures, animations, bounds,
      triangle count, rigged/skinned flags) for a GLB.

  preview <file.glb> <out.png> [--size 512]
      Render a bright, sunlit 3/4 preview of the model with EEVEE.

  process <in.glb> <out.glb> [options]
      Normalise a model for Raidscape: recolour flat materials, remap / tint /
      desaturate / resize textures, trim animation clips, decimate, join static
      meshes, rescale to a target size and re-origin the base at (0, 0, 0).
      Rigged models keep their armature/skin/clips (scale is applied by wrapping
      the exported scene in a root node so skinning stays correct).

  batch <config.json> [--catalog DIR] [--out-root DIR] [--report file.json]
        [--preview-dir DIR] [--only a,b] [--strict]
      Process a list of models from the CC0 catalog (default
      ~/raidscape-loop/assets-cc0) into assets/models/ (or --out-root), optionally
      rendering previews and writing a JSON report.

Options for `process`
---------------------
  --height N         Uniformly scale so vertical (Blender Z / glTF Y) size is N.
  --max-dim N        Uniformly scale so the largest dimension is N.
  --scale F          Uniform scale factor (overrides --height / --max-dim).
  --keep-origin      Do not re-origin (base stays where the source puts it).
  --recolor "mat=#hex,mat2=#hex"   (repeatable) Recolour flat-colour materials.
  --texture-palette "src=#hex,dst=#hex"   (repeatable) Remap palette colours.
  --texture-palette-tol 0.04   Channel tolerance for palette remapping (0..1).
  --texture-desat 0.0           0..1 desaturation (applied after palette remap).
  --texture-tint "#hex"         Multiply texture sRGB by this tint colour.
  --texture-brighten 1.0        Multiply texture sRGB by this factor.
  --texture-size N              Downscale every texture so max(w, h) <= N.
  --keep-anims "Idle,Walk"      Keep only animation clips matching a substring
                                (case-insensitive, comma-separated). "re:..."
                                entries are treated as regular expressions.
  --decimate R                  Decimate static geometry by ratio R (0..1).
  --join                         Join static mesh nodes into one mesh.
  --export-anims / --no-export-anims   (default: export animations).
  --preview <out.png>           Render a preview of the processed model.
  --preview-size N              Preview size (default 512).
  --report <file.json>          Write per-model metrics.

Notes
-----
* `--recolor` targets material names (exact or shell glob, e.g. "leafs*").
  Untextured materials get a new base colour; textured materials are left
  untouched — use the texture operations for those.
* Blender colour sockets are linear; hex colours in configs are sRGB and are
  converted to linear so exported glTF baseColorFactor reproduces the intended
  sRGB colour.
* Textures are packed after editing so the exporter picks up the modified
  pixels (this also shrinks textures via --texture-size).
* Blender's glTF importer puts bone-display helper objects in the
  "glTF_not_exported" collection; those are excluded from bounds and export.
"""

import bpy
import bmesh
import fnmatch
import json
import math
import os
import re
import struct
import sys
import time

import numpy as np
from mathutils import Matrix, Vector

HELPER_COLLECTION = 'glTF_not_exported'
GLB_MAGIC = b'glTF'
CHUNK_JSON = 0x4E4F534A  # 'JSON'
CHUNK_BIN = 0x004E4942   # 'BIN\0'


def log(*args):
    print('[rs-pipeline]', *args)


def _script_args():
    if '--' in sys.argv:
        return sys.argv[sys.argv.index('--') + 1:]
    return sys.argv[1:]


# ------------------------------------------------------------------ colours
def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def linear_to_srgb(c):
    if c <= 0.0031308:
        return c * 12.92
    return 1.055 * (c ** (1.0 / 2.4)) - 0.055


def hex_to_srgb(hex_str):
    s = hex_str.strip().lstrip('#')
    if len(s) == 3:
        s = s[0] * 2 + s[1] * 2 + s[2] * 2
    if len(s) != 6:
        raise ValueError('bad hex colour: %r' % hex_str)
    return tuple(int(s[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def hex_to_linear(hex_str):
    r, g, b = hex_to_srgb(hex_str)
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b))


def _srgb_np_to_linear(np_srgb):
    # vectorised sRGB -> linear (matches srgb_to_linear)
    lo = np_srgb <= 0.04045
    out = np.empty_like(np_srgb, dtype=np.float32)
    out[lo] = np_srgb[lo] / 12.92
    hi = ~lo
    out[hi] = ((np_srgb[hi] + 0.055) / 1.055) ** 2.4
    return out


def _linear_np_to_srgb(np_lin):
    lo = np_lin <= 0.0031308
    out = np.empty_like(np_lin, dtype=np.float32)
    out[lo] = np_lin[lo] * 12.92
    hi = ~lo
    out[hi] = 1.055 * (np_lin[hi] ** (1.0 / 2.4)) - 0.055
    return out


# -------------------------------------------------------------------- scene
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    except Exception:
        pass


def import_glb(path):
    if not os.path.exists(path):
        raise FileNotFoundError(path)
    bpy.ops.import_scene.gltf(filepath=path)


def is_helper(ob):
    try:
        for c in ob.users_collection:
            if c.name == HELPER_COLLECTION:
                return True
    except Exception:
        pass
    return False


def scene_mesh_objects():
    return [ob for ob in bpy.context.scene.objects
            if ob.type == 'MESH' and not is_helper(ob)]


def has_armature():
    for ob in bpy.context.scene.objects:
        if ob.type == 'ARMATURE' and not is_helper(ob):
            return True
    return False


def is_skinned(ob):
    if ob.parent_type == 'BONE':
        return True
    for m in ob.modifiers:
        if m.type == 'ARMATURE':
            return True
    return False


def compute_bounds(meshes=None, evaluated=True):
    """World-space bounds of the model meshes (helpers excluded).

    For skinned meshes we read the evaluated (armature-deformed) vertices so
    the bounds match what the rig actually looks like in its rest pose.
    Returns (min Vector, max Vector, tri_count).
    """
    if meshes is None:
        meshes = scene_mesh_objects()
    mn = Vector((1e18, 1e18, 1e18))
    mx = Vector((-1e18, -1e18, -1e18))
    tris = 0
    dg = bpy.context.evaluated_depsgraph_get() if evaluated else None
    for ob in meshes:
        try:
            eob = ob.evaluated_get(dg) if evaluated else ob
            me = eob.to_mesh() if evaluated else ob.data
        except Exception:
            me = ob.data
            eob = ob
        for v in me.vertices:
            w = eob.matrix_world @ v.co
            if w.x < mn.x: mn.x = w.x
            if w.y < mn.y: mn.y = w.y
            if w.z < mn.z: mn.z = w.z
            if w.x > mx.x: mx.x = w.x
            if w.y > mx.y: mx.y = w.y
            if w.z > mx.z: mx.z = w.z
        try:
            me.calc_loop_triangles()
            tris += len(me.loop_triangles)
        except Exception:
            pass
        if evaluated:
            eob.to_mesh_clear()
    return mn, mx, tris


# ------------------------------------------------------------ glb inspection
def read_glb_meta(path):
    """Read GLB JSON + image hashes (md5-ish) from the binary container."""
    import hashlib
    data = open(path, 'rb').read()
    if data[:4] != GLB_MAGIC:
        raise ValueError('not a GLB file: %s' % path)
    version, total = struct.unpack('<II', data[4:12])
    off = 12
    json_chunk = None
    bin_chunk = None
    while off < len(data):
        clen, ctype = struct.unpack('<II', data[off:off + 8])
        cdata = data[off + 8:off + 8 + clen]
        if ctype == CHUNK_JSON and json_chunk is None:
            json_chunk = cdata
        elif ctype == CHUNK_BIN and bin_chunk is None:
            bin_chunk = cdata
        off += 8 + clen
    if json_chunk is None:
        raise ValueError('no JSON chunk in %s' % path)
    j = json.loads(json_chunk.decode('utf-8'))
    image_hashes = []
    for im in j.get('images', []):
        bv = im.get('bufferView')
        if bv is not None and bin_chunk is not None:
            v = j['bufferViews'][bv]
            start = v.get('byteOffset', 0)
            b = bin_chunk[start:start + v['byteLength']]
            image_hashes.append(hashlib.md5(b).hexdigest()[:12])
        else:
            image_hashes.append(None)
    return {
        'version': version,
        'bytes': len(data),
        'json': j,
        'image_hashes': image_hashes,
    }


def inspect_model(path):
    reset_scene()
    import_glb(path)
    meshes = scene_mesh_objects()
    mn, mx, tris = compute_bounds(meshes)
    mats = []
    for mat in bpy.data.materials:
        mats.append(mat.name)
    imgs = []
    for img in bpy.data.images:
        try:
            imgs.append({'name': img.name, 'size': [int(img.size[0]), int(img.size[1])],
                         'colorspace': img.colorspace_settings.name})
        except Exception:
            pass
    anims = [a.name for a in bpy.data.actions]
    nodes = []
    for ob in bpy.context.scene.objects:
        if is_helper(ob):
            continue
        nodes.append({'name': ob.name, 'type': ob.type,
                      'parent': ob.parent.name if ob.parent else None,
                      'parent_bone': ob.parent_bone if ob.parent_type == 'BONE' else None})
    meta = read_glb_meta(path)
    return {
        'file': path,
        'bytes': meta['bytes'],
        'gltf_json': {
            'nodes': len(meta['json'].get('nodes', [])),
            'meshes': len(meta['json'].get('meshes', [])),
            'materials': len(meta['json'].get('materials', [])),
            'images': len(meta['json'].get('images', [])),
            'animations': len(meta['json'].get('animations', [])),
            'skins': len(meta['json'].get('skins', [])),
        },
        'bounds': {
            'min': [round(v, 4) for v in mn],
            'max': [round(v, 4) for v in mx],
            'size': [round(mx[i] - mn[i], 4) for i in range(3)],
        },
        'tris': tris,
        'materials': mats,
        'images': imgs,
        'animations': anims,
        'rigged': has_armature(),
        'skinned_meshes': [ob.name for ob in meshes if is_skinned(ob)],
        'nodes': nodes,
    }


# --------------------------------------------------------------- material
def _principled(mat):
    try:
        return mat.node_tree.nodes.get('Principled BSDF') or next(
            n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    except StopIteration:
        return None


def recolor_materials(mapping):
    """Recolour flat-colour materials. Mapping is {pattern: '#hex'}.

    Patterns are exact names or fnmatch shell globs. Only materials whose
    Base Color is not driven by an image texture are recoloured.
    """
    if not mapping:
        return 0
    changed = 0
    for mat in bpy.data.materials:
        if mat.use_nodes is False:
            continue
        bsdf = _principled(mat)
        if bsdf is None:
            continue
        base_in = bsdf.inputs.get('Base Color')
        if base_in is None:
            continue
        linked_tex = base_in.is_linked
        target = None
        for pattern, hexcol in mapping.items():
            if pattern == mat.name or fnmatch.fnmatchcase(mat.name, pattern):
                target = hexcol
                break
        if target is None:
            continue
        if linked_tex:
            log('recolor: skipping textured material %s (use texture ops)' % mat.name)
            continue
        r, g, b = hex_to_linear(target)
        base_in.default_value = (r, g, b, 1.0)
        # Keep the viewport/diffuse colour in sync so previews match.
        mat.diffuse_color = (r, g, b, 1.0)
        changed += 1
    return changed


def _iter_texture_images():
    for img in bpy.data.images:
        if img.type != 'IMAGE':
            continue
        try:
            if img.colorspace_settings.name == 'Non-Color':
                continue
        except Exception:
            pass
        yield img


def _get_pixels(img):
    w, h = img.size
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    return arr.reshape(h, w, 4)


def _set_pixels(img, arr):
    w, h = img.size
    flat = np.ascontiguousarray(arr, dtype=np.float32).reshape(w * h * 4)
    img.pixels.foreach_set(flat)
    img.update()
    img.pack()


def apply_texture_ops(opts):
    """Palette remap, resize and global tint/desat/brighten.

    Palette remapping runs on the source-resolution image so solid palette
    blocks match cleanly; resizing runs after remap and before the global
    desat/tint so edge pixels blur only after mapping.
    """
    palette = opts.get('texturePalette') or {}
    tol = float(opts.get('texturePaletteTol', 0.04))
    max_size = opts.get('textureSize')
    desat = float(opts.get('textureDesat') or 0.0)
    tint = opts.get('textureTint')
    brighten = float(opts.get('textureBrighten') or 1.0)
    if not palette and not max_size and desat == 0.0 and not tint and brighten == 1.0:
        return
    tint_rgb = np.array(hex_to_srgb(tint), dtype=np.float32) if tint else None
    for img in _iter_texture_images():
        try:
            w, h = img.size
            if w <= 0 or h <= 0:
                continue
            changed = False
            # 1. palette remap on full-res sRGB pixels
            if palette:
                arr = _get_pixels(img)
                srgb = _linear_np_to_srgb(arr[:, :, :3])
                for src_hex, dst_hex in palette.items():
                    src = np.array(hex_to_srgb(src_hex), dtype=np.float32)
                    dst = np.array(hex_to_srgb(dst_hex), dtype=np.float32)
                    d = np.max(np.abs(srgb - src[None, None, :]), axis=2)
                    mask = d <= tol
                    if mask.any():
                        srgb[mask] = dst
                        changed = True
                if changed:
                    arr[:, :, :3] = _srgb_np_to_linear(srgb)
                    _set_pixels(img, arr)
            # 2. downscale
            if max_size and max(w, h) > max_size:
                sc = float(max_size) / float(max(w, h))
                nw = max(1, int(round(w * sc)))
                nh = max(1, int(round(h * sc)))
                img.scale(nw, nh)
                img.update()
                img.pack()
                w, h = img.size
                changed = True
            # 3. global adjustments
            if desat > 0.0 or tint_rgb is not None or brighten != 1.0:
                arr = _get_pixels(img)
                srgb = _linear_np_to_srgb(arr[:, :, :3])
                if desat > 0.0:
                    lum = (0.2126 * srgb[:, :, 0] + 0.7152 * srgb[:, :, 1] + 0.0722 * srgb[:, :, 2])
                    lum = lum[:, :, None]
                    srgb = srgb * (1.0 - desat) + lum * desat
                if tint_rgb is not None:
                    srgb = srgb * tint_rgb[None, None, :]
                if brighten != 1.0:
                    srgb = srgb * brighten
                srgb = np.clip(srgb, 0.0, 1.0)
                arr[:, :, :3] = _srgb_np_to_linear(srgb)
                _set_pixels(img, arr)
                changed = True
            if changed:
                log('texture %s: %dx%d -> %dx%d' % (img.name, w, h, img.size[0], img.size[1]))
        except Exception as exc:
            log('texture op failed for %s: %s' % (getattr(img, 'name', '?'), exc))


def filter_animations(patterns):
    """Trim animation actions. `patterns` is a comma-separated list of
    case-insensitive substrings; entries prefixed with 're:' are regexes.
    Empty/None keeps every clip."""
    if not patterns:
        return 0
    tokens = [p.strip() for p in patterns.split(',') if p.strip()]
    if not tokens:
        return 0
    regexes = [re.compile(p[3:], re.IGNORECASE) for p in tokens if p.lower().startswith('re:')]
    subs = [p.lower() for p in tokens if not p.lower().startswith('re:')]
    removed = 0
    for act in list(bpy.data.actions):
        name = act.name.lower()
        keep = any(s in name for s in subs)
        if not keep:
            for rx in regexes:
                if rx.search(act.name):
                    keep = True
                    break
        if not keep:
            bpy.data.actions.remove(act)
            removed += 1
    return removed


def decimate_meshes(ratio):
    """Decimate static meshes (and, best-effort, skinned meshes)."""
    if not ratio or ratio >= 1.0:
        return 0
    done = 0
    for ob in scene_mesh_objects():
        try:
            mod = ob.modifiers.new(name='RS_Decimate', type='DECIMATE')
            mod.decimate_type = 'COLLAPSE'
            mod.ratio = max(0.05, min(1.0, float(ratio)))
            if hasattr(mod, 'use_collapse_triangulate'):
                mod.use_collapse_triangulate = False
            bpy.context.view_layer.objects.active = ob
            bpy.ops.object.modifier_apply(modifier=mod.name)
            done += 1
        except Exception as exc:
            log('decimate failed on %s: %s' % (ob.name, exc))
            try:
                ob.modifiers.remove(mod)
            except Exception:
                pass
    return done


def join_static_meshes():
    """Join all static (non-skinned, non-bone-parented) meshes into one mesh."""
    meshes = [ob for ob in scene_mesh_objects() if not is_skinned(ob)]
    if len(meshes) <= 1:
        return 0
    bpy.ops.object.select_all(action='DESELECT')
    for ob in meshes:
        ob.select_set(True)
    active = meshes[0]
    bpy.context.view_layer.objects.active = active
    try:
        bpy.ops.object.join()
    except Exception as exc:
        log('join failed: %s' % exc)
        return 0
    # Preserve the active object's world placement and drop leftover empties.
    mw = active.matrix_world.copy()
    active.parent = None
    active.matrix_world = mw
    bpy.context.view_layer.update()
    for ob in list(bpy.context.scene.objects):
        if ob is active or is_helper(ob):
            continue
        if ob.type in ('EMPTY', 'CAMERA', 'LIGHT'):
            try:
                bpy.data.objects.remove(ob, do_unlink=True)
            except Exception:
                pass
    return len(meshes) - 1


# ------------------------------------------------------------ scale / origin
def compute_scale_factor(mn, mx, height=None, max_dim=None, scale=None):
    size = mx - mn
    if scale is not None:
        return float(scale)
    if height is not None:
        if size.z <= 1e-9:
            raise ValueError('model has zero height; use --max-dim or --scale')
        return float(height) / size.z
    if max_dim is not None:
        biggest = max(size.x, size.y, size.z)
        if biggest <= 1e-9:
            raise ValueError('model has zero size')
        return float(max_dim) / biggest
    return 1.0


def _top_level_objects(exclude=None):
    out = []
    for ob in bpy.context.scene.objects:
        if ob.parent is not None:
            continue
        if is_helper(ob):
            continue
        if exclude is not None and ob in exclude:
            continue
        out.append(ob)
    return out


def setup_static_root(scale, center_xy, min_z, reorigin):
    """Parent static objects under RS_Root and apply scale + origin offset."""
    root = bpy.data.objects.new('RS_Root', None)
    bpy.context.scene.collection.objects.link(root)
    for ob in _top_level_objects(exclude={root}):
        ob.parent = root
        ob.matrix_parent_inverse = Matrix.Identity(4)
    root.scale = (scale, scale, scale)
    if reorigin:
        root.location = (-center_xy[0] * scale, -center_xy[1] * scale, -min_z * scale)
    bpy.context.view_layer.update()
    return root


def wrap_glb_root(src_glb, dst_glb, scale, translation, root_name='RS_Root'):
    """Wrap the exported GLB scene in a root node with scale + translation.

    Used for rigged models: Blender's exporter mishandles scaling an armature
    parent (it bakes the scale into skinned mesh data and inverse bind matrices
    inconsistently), so we export at native scale and add a root node in glTF
    space afterwards. Three.js skinning cancels the bind-matrix scale and the
    result is the correctly scaled rig.
    """
    data = open(src_glb, 'rb').read()
    if data[:4] != GLB_MAGIC:
        raise ValueError('not a GLB file: %s' % src_glb)
    version, total = struct.unpack('<II', data[4:12])
    off = 12
    chunks = []
    while off < len(data):
        clen, ctype = struct.unpack('<II', data[off:off + 8])
        chunks.append((ctype, data[off + 8:off + 8 + clen]))
        off += 8 + clen
    j = json.loads(chunks[0][1].decode('utf-8'))
    root_idx = len(j['nodes'])
    scene_nodes = list(j['scenes'][0].get('nodes', []))
    root = {
        'name': root_name,
        'children': scene_nodes,
        'scale': [scale, scale, scale],
        'translation': [translation[0], translation[1], translation[2]],
    }
    j['nodes'].append(root)
    j['scenes'][0]['nodes'] = [root_idx]
    jb = json.dumps(j, separators=(',', ':')).encode('utf-8')
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    out_chunks = [(CHUNK_JSON, jb)] + chunks[1:]
    total_len = 12 + sum(8 + len(c[1]) for c in out_chunks)
    buf = bytearray(GLB_MAGIC)
    buf += struct.pack('<II', 2, total_len)
    for ctype, cdata in out_chunks:
        buf += struct.pack('<II', len(cdata), ctype) + cdata
    with open(dst_glb, 'wb') as f:
        f.write(bytes(buf))
    return len(buf)


def export_glb(path, animations=True):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        export_image_format='AUTO',
        export_animations=bool(animations),
        export_skins=True,
        export_yup=True,
        export_apply=False,
        export_cameras=False,
        export_lights=False,
    )


# ------------------------------------------------------------------ process
def process_model(src, dst, opts):
    reset_scene()
    import_glb(src)
    rigged = has_armature()

    # 1. trim animation clips
    removed_anims = filter_animations(opts.get('keepAnims'))
    # 2. slim geometry (optional)
    decimated = decimate_meshes(opts.get('decimate')) if opts.get('decimate') else 0
    # 3. material recolours (flat colours)
    recoloured = recolor_materials(opts.get('recolor') or {})
    # 4. texture ops (palette remap, resize, tint/desat/brighten)
    apply_texture_ops(opts)
    # 5. join static meshes (optional)
    joined = 0
    if opts.get('join') and not rigged:
        joined = join_static_meshes()

    meshes = scene_mesh_objects()
    if not meshes:
        raise ValueError('no meshes in %s' % src)
    mn, mx, tris = compute_bounds(meshes)
    size = mx - mn

    height = opts.get('height')
    max_dim = opts.get('maxDim')
    scale_opt = opts.get('scale')
    factor = compute_scale_factor(mn, mx, height, max_dim, scale_opt)
    reorigin = not opts.get('keepOrigin')
    cx = (mn.x + mx.x) * 0.5
    cy = (mn.y + mx.y) * 0.5
    min_z = mn.z

    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    export_anims = opts.get('exportAnims', True)
    tmp_path = dst
    wrapped = None

    if rigged:
        # Export at native scale; wrap the scene root with the scale/offset.
        tmp_path = dst + '.native.glb'
        export_glb(tmp_path, export_anims)
        if factor != 1.0 or reorigin:
            # Blender (x, y, z) -> glTF (x, z, -y).
            # New glTF = f * old + T. Re-origin: X/Z centers to 0, Y base to 0.
            tx = -cx * factor
            ty = -min_z * factor
            tz = factor * cy
            if not reorigin:
                tx = ty = tz = 0.0
            wrapped = wrap_glb_root(tmp_path, dst, factor, (tx, ty, tz), 'RS_Root')
            try:
                os.remove(tmp_path)
            except Exception:
                pass
            tmp_path = dst
        else:
            # No transform needed: rename the native export to dst.
            try:
                os.replace(tmp_path, dst)
            except Exception:
                pass
            tmp_path = dst
    else:
        setup_static_root(factor, (cx, cy), min_z, reorigin)
        export_glb(dst, export_anims)

    # Optional preview render of the processed output.
    preview_png = opts.get('preview')
    if preview_png:
        try:
            render_preview(dst, preview_png, int(opts.get('previewSize') or 512))
        except Exception as exc:
            log('preview failed for %s: %s' % (dst, exc))

    out_bytes = os.path.getsize(dst) if os.path.exists(dst) else 0
    # Re-open the processed model for final bounds/animation metrics.
    reset_scene()
    import_glb(dst)
    mn2, mx2, tris2 = compute_bounds(scene_mesh_objects())
    anims2 = [a.name for a in bpy.data.actions]
    return {
        'src': src,
        'dst': dst,
        'bytes': out_bytes,
        'rigged': rigged,
        'factor': round(factor, 4),
        'reorigin': reorigin,
        'bounds_before': {
            'min': [round(v, 4) for v in mn],
            'max': [round(v, 4) for v in mx],
            'size': [round(v, 4) for v in size],
        },
        'bounds_after': {
            'min': [round(v, 4) for v in mn2],
            'max': [round(v, 4) for v in mx2],
            'size': [round(v, 4) for v in (mx2 - mn2)],
        },
        'tris_before': tris,
        'tris_after': tris2,
        'animations': anims2,
        'removed_anims': removed_anims,
        'decimated': decimated,
        'recoloured_materials': recoloured,
        'joined_meshes': joined,
        'wrapped': wrapped,
    }


# ------------------------------------------------------------------ preview
def render_preview(path, out_png, size=512, transparent=False):
    reset_scene()
    import_glb(path)
    scene = bpy.context.scene
    mn, mx, _ = compute_bounds(scene_mesh_objects())
    center = (mn + mx) * 0.5
    extent = max(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z)
    radius = max(extent * 0.5, 0.05)
    cam_data = bpy.data.cameras.new('rs_preview_cam')
    cam_data.lens = 48
    cam = bpy.data.objects.new('rs_preview_cam', cam_data)
    scene.collection.objects.link(cam)
    dist = radius * 3.2 + 0.4
    cam.location = center + Vector((dist * 0.72, -dist * 0.86, dist * 0.62))
    dirv = (center - cam.location).normalized()
    cam.rotation_euler = dirv.to_track_quat('-Z', 'Y').to_euler()
    cam_data.clip_start = max(0.01, dist * 0.02)
    cam_data.clip_end = dist * 10 + radius
    scene.camera = cam

    sun_data = bpy.data.lights.new('rs_preview_sun', 'SUN')
    sun_data.energy = 4.0
    sun_data.angle = 0.3
    sun = bpy.data.objects.new('rs_preview_sun', sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (0.8, 0.3, -0.5)

    fill_data = bpy.data.lights.new('rs_preview_fill', 'SUN')
    fill_data.energy = 1.2
    fill_data.use_shadow = False
    fill = bpy.data.objects.new('rs_preview_fill', fill_data)
    scene.collection.objects.link(fill)
    fill.rotation_euler = (-0.7, 0.6, 2.2)

    world = bpy.data.worlds.new('rs_preview_world')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    bg.inputs[0].default_value = (0.72, 0.86, 0.98, 1.0)
    bg.inputs[1].default_value = 1.15

    scene.render.engine = 'BLENDER_EEVEE'
    try:
        scene.render.engine = 'BLENDER_EEVEE_NEXT'
    except Exception:
        pass
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = bool(transparent)
    scene.render.image_settings.file_format = 'PNG'
    os.makedirs(os.path.dirname(os.path.abspath(out_png)), exist_ok=True)
    scene.render.filepath = out_png
    try:
        bpy.ops.render.render(write_still=True)
    except Exception as exc:
        log('EEVEE render failed (%s); falling back to workbench' % exc)
        scene.render.engine = 'BLENDER_WORKBENCH'
        scene.display.shading.light = 'STUDIO'
        scene.display.shading.color_type = 'MATERIAL'
        scene.display.shading.show_shadows = True
        bpy.ops.render.render(write_still=True)


# ------------------------------------------------------------------- CLI
def _parse_recolor(items):
    out = {}
    for item in items or []:
        for pair in item.split(','):
            pair = pair.strip()
            if not pair:
                continue
            if '=' not in pair:
                raise ValueError('recolor entry must be mat=#hex: %r' % pair)
            mat, col = pair.split('=', 1)
            out[mat.strip()] = col.strip()
    return out


def _parse_palette(items):
    out = {}
    for item in items or []:
        for pair in item.split(','):
            pair = pair.strip()
            if not pair:
                continue
            if '=' not in pair:
                raise ValueError('palette entry must be src=#hex: %r' % pair)
            src, dst = pair.split('=', 1)
            out[src.strip()] = dst.strip()
    return out


def cmd_inspect(args):
    info = inspect_model(args.file)
    text = json.dumps(info, indent=2)
    if args.json:
        os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
        open(args.json, 'w').write(text)
        log('wrote', args.json)
    print(text)


def cmd_preview(args):
    render_preview(args.file, args.out, args.size)
    log('preview rendered:', args.out)


def cmd_process(args):
    opts = {
        'height': args.height,
        'maxDim': args.max_dim,
        'scale': args.scale,
        'keepOrigin': args.keep_origin,
        'recolor': _parse_recolor(args.recolor),
        'texturePalette': _parse_palette(args.texture_palette),
        'texturePaletteTol': args.texture_palette_tol,
        'textureDesat': args.texture_desat,
        'textureTint': args.texture_tint,
        'textureBrighten': args.texture_brighten,
        'textureSize': args.texture_size,
        'keepAnims': args.keep_anims,
        'decimate': args.decimate,
        'join': args.join,
        'exportAnims': not args.no_export_anims,
        'preview': args.preview,
        'previewSize': args.preview_size,
    }
    report = process_model(args.src, args.dst, opts)
    text = json.dumps(report, indent=2)
    if args.report:
        os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
        open(args.report, 'w').write(text)
    print(text)


def cmd_batch(args):
    cfg_path = args.config
    cfg = json.load(open(cfg_path))
    catalog = args.catalog or os.path.expanduser('~/raidscape-loop/assets-cc0')
    catalog_label = args.catalog or cfg.get('catalog') or '~/raidscape-loop/assets-cc0'
    if cfg.get('catalog'):
        catalog = cfg['catalog'].replace('~', os.path.expanduser('~'))
    if args.catalog:
        catalog = args.catalog
    out_root = args.out_root or cfg.get('outRoot') or 'assets/models'
    only = [s.strip().lower() for s in (args.only or '').split(',') if s.strip()]
    preview_dir = args.preview_dir or cfg.get('previewDir')
    strict = args.strict
    entries = cfg.get('models') or []
    reports = []
    failures = []
    started = time.time()
    log('batch: %d entries, catalog=%s, out=%s' % (len(entries), catalog, out_root))
    for entry in entries:
        name = entry.get('name') or os.path.splitext(os.path.basename(entry.get('dst', 'model')))[0]
        if only and not any(o in name.lower() or o in entry.get('dst', '').lower() for o in only):
            continue
        src_rel = entry.get('src')
        dst_rel = entry.get('dst')
        if not src_rel or not dst_rel:
            failures.append({'name': name, 'error': 'missing src/dst'})
            continue
        src = os.path.join(catalog, src_rel)
        dst = os.path.join(out_root, dst_rel)
        opts = {
            'height': entry.get('height'),
            'maxDim': entry.get('maxDim'),
            'scale': entry.get('scale'),
            'keepOrigin': bool(entry.get('keepOrigin', False)),
            'recolor': entry.get('recolor') or {},
            'texturePalette': entry.get('texturePalette') or {},
            'texturePaletteTol': entry.get('texturePaletteTol', 0.04),
            'textureDesat': entry.get('textureDesat', 0.0),
            'textureTint': entry.get('textureTint'),
            'textureBrighten': entry.get('textureBrighten', 1.0),
            'textureSize': entry.get('textureSize'),
            'keepAnims': entry.get('keepAnims'),
            'decimate': entry.get('decimate'),
            'join': bool(entry.get('join', False)),
            'exportAnims': entry.get('exportAnims', True),
            'preview': None,
            'previewSize': entry.get('previewSize') or 512,
        }
        do_preview = entry.get('preview') or (preview_dir and entry.get('preview') is not False)
        if do_preview:
            pdir = preview_dir or os.path.dirname(dst)
            safe = name.replace('/', '__')
            opts['preview'] = os.path.join(pdir, safe + '.png')
            opts['previewSize'] = entry.get('previewSize') or 512
        t0 = time.time()
        try:
            rep = process_model(src, dst, opts)
            rep['name'] = name
            rep['src'] = src_rel
            rep['time_s'] = round(time.time() - t0, 2)
            reports.append(rep)
            log('OK  %-38s -> %-38s %7d bytes  %4d tris  f=%s' % (
                name, dst_rel, rep['bytes'], rep['tris_after'], rep['factor']))
        except Exception as exc:
            failures.append({'name': name, 'src': src_rel, 'error': str(exc)})
            log('FAIL %-38s %s' % (name, exc))
            if strict:
                break
    elapsed = round(time.time() - started, 1)
    report = {
        'catalog': catalog_label,
        'outRoot': out_root,
        'elapsed_s': elapsed,
        'ok': len(reports),
        'failed': len(failures),
        'models': reports,
        'failures': failures,
    }
    if args.report:
        os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
        open(args.report, 'w').write(json.dumps(report, indent=2))
    log('batch finished: %d ok, %d failed, %.1fs' % (len(reports), len(failures), elapsed))
    print(json.dumps({'ok': len(reports), 'failed': len(failures), 'failures': failures}, indent=2))
    if failures:
        sys.exit(1)


def build_parser():
    import argparse
    p = argparse.ArgumentParser(prog='rs_asset_pipeline.py', description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='command', required=True)

    pi = sub.add_parser('inspect', help='inspect a GLB model')
    pi.add_argument('file')
    pi.add_argument('--json')
    pi.set_defaults(func=cmd_inspect)

    pp = sub.add_parser('preview', help='render a preview image of a GLB')
    pp.add_argument('file')
    pp.add_argument('out')
    pp.add_argument('--size', type=int, default=512)
    pp.set_defaults(func=cmd_preview)

    pr = sub.add_parser('process', help='normalise a GLB for the game')
    pr.add_argument('src')
    pr.add_argument('dst')
    pr.add_argument('--height', type=float)
    pr.add_argument('--max-dim', type=float)
    pr.add_argument('--scale', type=float)
    pr.add_argument('--keep-origin', action='store_true')
    pr.add_argument('--recolor', action='append', default=[])
    pr.add_argument('--texture-palette', action='append', default=[])
    pr.add_argument('--texture-palette-tol', type=float, default=0.04)
    pr.add_argument('--texture-desat', type=float, default=0.0)
    pr.add_argument('--texture-tint')
    pr.add_argument('--texture-brighten', type=float, default=1.0)
    pr.add_argument('--texture-size', type=int)
    pr.add_argument('--keep-anims')
    pr.add_argument('--decimate', type=float)
    pr.add_argument('--join', action='store_true')
    pr.add_argument('--no-export-anims', action='store_true')
    pr.add_argument('--preview')
    pr.add_argument('--preview-size', type=int, default=512)
    pr.add_argument('--report')
    pr.set_defaults(func=cmd_process)

    pb = sub.add_parser('batch', help='process a list of models from the CC0 catalog')
    pb.add_argument('config')
    pb.add_argument('--catalog')
    pb.add_argument('--out-root')
    pb.add_argument('--report')
    pb.add_argument('--preview-dir')
    pb.add_argument('--only')
    pb.add_argument('--strict', action='store_true')
    pb.set_defaults(func=cmd_batch)
    return p


def main():
    raw = _script_args()
    parser = build_parser()
    args = parser.parse_args(raw)
    args.func(args)


if __name__ == '__main__':
    main()

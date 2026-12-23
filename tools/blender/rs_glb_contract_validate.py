#!/usr/bin/env python3
"""rs_glb_contract_validate.py — standalone, read-only GLB replacement contract
validator for Raidscape (stdlib only, no Blender, no third-party packages).

Compares an original .glb against an upgraded replacement (or a mirrored
directory pair) and validates the integration contract used by
tools/blender/rs_asset_pipeline.py / assets.json and js/scene3d.js:

  * GLB chunk structure, index ranges, accessor/bufferView sanity,
    declared vs decoded POSITION min/max (truncation / corruption).
  * External texture URIs: safe (no traversal/absolute) and resolvable on
    disk (relative to --texture-root, default: assets/models root).
  * Node hierarchies (cycles, broken parent/child refs), pivot (world bbox
    center/min), world-space min/max extents, transform units (axis swap /
    scale-factor detection).
  * Mesh/material/triangle counts, per-material names when required.
  * Skinned rigs: ordered joint names, joint rest transforms and joint-child
    hierarchy, decoded inverseBindMatrices values (bind pose), animation clip
    names, durations and per-track structure (target path/node, sampler
    accessor shapes).
  * Skin weights: WEIGHTS_0 must decode (no sparse/silent skips), be finite,
    in [0,1] and approximately normalized per vertex (normalized integer
    component types handled); JOINTS_0 indices in range and non-negative.
  * Broken / missing UVs: textured material on a primitive without
    TEXCOORD_0.
  * Embedded/external images: actual bytes validated (strict base64 data
    URIs, bufferView payloads, external files) with bounded read-only
    structural checks of PNG (chunk lengths/CRC/IHDR/IDAT/IEND), JPEG
    (segment bounds/SOF dims/SOS scan/EOI) and WebP (RIFF size/chunk
    padding/VP8 payloads); declared mimeType must match real bytes.

Policy:
  auto      animated rules when the original is skinned/animated, else static.
  static    mesh topology (tri/vert counts) and material count may change only
            with --allow-topology-change.
  animated  rig joint names, node names, joint rest/hierarchy, skin bind
            matrices, material names and animation clips/tracks must be
            preserved exactly (material names are a hard animated requirement
            by default); topology must not change unless the explicit
            authorized-redesign opt-in --allow-animated-topology-change is
            given, and that opt-in never relaxes the rig/bind/material-name
            or animation contract.
  textures  the external-uri set must not change unless the explicit opt-in
            --allow-embedded-textures authorizes a valid external->embedded
            conversion (every new image embedded and non-empty; unsafe or
            missing textures are never allowed).
  pivot     root node transforms are compared exactly; world bbox center/min
            shifts are errors unless the explicit --allow-bounds-shift
            tolerance (approved geometry redesign) downgrades them to warnings.

Exit codes: 0 = pass, 1 = contract violation(s), 2 = usage/IO error.
JSON report goes to stdout (machine-readable); human summary to stderr.

Examples:
  rs_glb_contract_validate.py --old assets/models/props/chest.glb \
      --new /tmp/upgraded/chest.glb
  rs_glb_contract_validate.py --old-dir old/ --new-dir new/ --policy static
"""

import argparse
import base64
import binascii
import json
import math
import os
import struct
import sys
import zlib
from pathlib import Path

EXIT_OK = 0
EXIT_CONTRACT = 1
EXIT_USAGE = 2

COMP_TYPE_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
COMP_TYPE_NAME = {5120: 'BYTE', 5121: 'UBYTE', 5122: 'SHORT', 5123: 'USHORT',
                  5125: 'UINT', 5126: 'FLOAT'}
TYPE_COUNT = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4,
              'MAT2': 4, 'MAT3': 9, 'MAT4': 16}
ANIM_PATHS = {'translation', 'rotation', 'scale', 'weights'}
UNIT_FACTORS = (0.001, 0.01, 0.1, 10.0, 100.0, 1000.0)
# normalized integer component scales for skin weights validation
NORM_INT_DIVISOR = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}
WEIGHT_SUM_TOL = 0.05


# --------------------------------------------------------------------------
# small math helpers (pure python, column-major glTF matrices)
# --------------------------------------------------------------------------

def mat_identity():
    return [1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0]


def _normalize_weights(acc, vals):
    """Normalize decoded WEIGHTS_0 values to [0,1] floats, or None if the
    accessor shape cannot be validated (never a silent pass)."""
    if acc.get('type') != 'VEC4':
        return None
    ct = acc.get('componentType')
    if ct == 5126:
        return vals
    if acc.get('normalized') and ct in NORM_INT_DIVISOR:
        div = NORM_INT_DIVISOR[ct]
        return [v / div for v in vals]
    return None


def _trs_equal(a, b, tol=1e-5):
    """Exact-ish comparison of a node TRS ([t, r, s], entries may be None)
    or matrix ([m16]); small explicit float tolerance only."""
    if not isinstance(a, list) or not isinstance(b, list) or len(a) != len(b):
        return False
    for x, y in zip(a, b):
        if isinstance(x, list):
            if not isinstance(y, list) or len(x) != len(y):
                return False
            if any(abs(p - q) > tol * max(1.0, abs(p), abs(q))
                   for p, q in zip(x, y)):
                return False
        elif x != y:
            return False
    return True


def mat_mul(a, b):
    """Return a*b (both column-major flat lists)."""
    out = [0.0] * 16
    for c in range(4):
        for r in range(4):
            out[c * 4 + r] = (a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1]
                              + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3])
    return out


def mat_trs(t, r, s):
    x, y, z, w = (r if r else [0.0, 0.0, 0.0, 1.0])
    n = (x * x + y * y + z * z + w * w) ** 0.5 or 1.0
    x, y, z, w = x / n, y / n, z / n, w / n
    sx, sy, sz = s if s else (1.0, 1.0, 1.0)
    m = mat_identity()
    m[0] = (1 - 2 * (y * y + z * z)) * sx
    m[1] = (2 * (x * y + z * w)) * sx
    m[2] = (2 * (x * z - y * w)) * sx
    m[4] = (2 * (x * y - z * w)) * sy
    m[5] = (1 - 2 * (x * x + z * z)) * sy
    m[6] = (2 * (y * z + x * w)) * sy
    m[8] = (2 * (x * z + y * w)) * sz
    m[9] = (2 * (y * z - x * w)) * sz
    m[10] = (1 - 2 * (x * x + y * y)) * sz
    m[12], m[13], m[14] = t if t else (0.0, 0.0, 0.0)
    return m


def mat_point(m, p):
    x, y, z = p
    return (m[0] * x + m[4] * y + m[8] * z + m[12],
            m[1] * x + m[5] * y + m[9] * z + m[13],
            m[2] * x + m[6] * y + m[10] * z + m[14])


# --------------------------------------------------------------------------
# GLB container parsing
# --------------------------------------------------------------------------

class GlbError(Exception):
    pass


def parse_glb(path):
    """Parse a .glb file. Returns (gltf_dict, bin_bytes, structural_errors)."""
    errors = []
    try:
        data = Path(path).read_bytes()
    except OSError as exc:
        raise GlbError('cannot read %s: %s' % (path, exc))
    if len(data) < 12:
        raise GlbError('file truncated: %d bytes (GLB header needs 12)' % len(data))
    magic, version, total = struct.unpack_from('<4sII', data, 0)
    if magic != b'glTF':
        errors.append('bad GLB magic %r (expected b"glTF")' % magic)
    if version != 2:
        errors.append('unsupported glTF binary version %d (expected 2)' % version)
    if total != len(data):
        errors.append('declared GLB length %d != file size %d (truncated or extra bytes)'
                      % (total, len(data)))
    off = 12
    js = None
    bin_len = None
    seen_json = False
    while off + 8 <= len(data):
        clen, ctype = struct.unpack_from('<I4s', data, off)
        if off + 8 + clen > len(data):
            errors.append('chunk 0x%s extends past EOF (truncated, %d bytes over)'
                          % (ctype.hex(), off + 8 + clen - len(data)))
            break
        if ctype == b'JSON':
            if seen_json:
                errors.append('duplicate JSON chunk')
            seen_json = True
            try:
                js = json.loads(data[off + 8:off + 8 + clen].decode('utf-8'))
            except (UnicodeDecodeError, ValueError) as exc:
                errors.append('JSON chunk is not valid UTF-8 JSON: %s' % exc)
                js = {}
        elif ctype == b'BIN\x00':
            if bin_len is not None:
                errors.append('duplicate BIN chunk')
            bin_len = clen
        else:
            errors.append('unknown/invalid chunk type 0x%s at offset %d' % (ctype.hex(), off))
        off += 8 + clen
    if js is None:
        errors.append('no JSON chunk found')
        js = {}
    if off != len(data):
        errors.append('chunk walk ended at %d, expected %d (length/padding mismatch)'
                      % (off, len(data)))
    bin_bytes = data[off - bin_len:off] if bin_len else b''
    if bin_len is not None and len(bin_bytes) != bin_len:
        errors.append('BIN chunk truncated')
    return js, bin_bytes, errors


# --------------------------------------------------------------------------
# glTF semantic validation + extraction
# --------------------------------------------------------------------------

def _idx(errs, arr, i, what):
    if not isinstance(i, int) or isinstance(i, bool) or i < 0 or i >= len(arr):
        errs.append('%s index %r out of range (len %d)' % (what, i, len(arr)))
        return False
    return True


def _sniff_image(data):
    """Detect a supported image format from leading magic bytes only.

    Magic alone is NOT acceptance: _validate_image_structure must still
    confirm the container is structurally complete (chunks/segments/dims).
    """
    if len(data) >= 8 and data[:8] == b'\x89PNG\r\n\x1a\n':
        return 'png'
    if len(data) >= 2 and data[:2] == b'\xff\xd8':
        return 'jpeg'
    if len(data) >= 12 and data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return 'webp'
    return None


def _validate_png(errs, what, data):
    """Bounded read-only PNG container walk (no pixel decode).

    Requires: legal first IHDR (13 bytes, width/height within 1..2^31-1,
    legal bit depth/color type pairing, compression/filter method 0,
    interlace 0/1), IDAT chunks (individual zero-length IDAT chunks are
    legal but the total IDAT data must be non-empty and IDAT chunks must be
    contiguous: once a non-IDAT chunk intervenes, no later IDAT is allowed),
    legal post-IDAT ancillary chunks (e.g. tEXt after the final IDAT, per
    W3C PNG chunk ordering; gAMA must still precede the first IDAT), every
    chunk length and CRC32 consistent, no chunk overflowing the container,
    no duplicate IHDR, and a zero-length IEND as the final chunk.
    """
    n = len(data)
    off = 8
    ihdr = idat = iend = False
    idat_run_ended = False
    idat_bytes = 0
    while off + 8 <= n:
        clen = int.from_bytes(data[off:off + 4], 'big')
        ctype = data[off + 4:off + 8]
        if off + 12 + clen > n:
            errs.append('%s: PNG chunk %r overflows container '
                        '(needs %d bytes at %d, %d available)'
                        % (what, ctype, 12 + clen, off, n - off))
            return False
        body = data[off + 8:off + 8 + clen]
        crc = int.from_bytes(data[off + 8 + clen:off + 12 + clen], 'big')
        if zlib.crc32(ctype + body) & 0xFFFFFFFF != crc:
            errs.append('%s: PNG chunk %r invalid CRC (stored %08x)'
                        % (what, ctype, crc))
            return False
        if not ihdr and off == 8:
            if ctype != b'IHDR':
                errs.append('%s: PNG first chunk is %r, IHDR required first'
                            % (what, ctype))
                return False
            if clen != 13:
                errs.append('%s: PNG IHDR length %d != 13' % (what, clen))
                return False
            w = int.from_bytes(body[0:4], 'big')
            h = int.from_bytes(body[4:8], 'big')
            depth, color = body[8], body[9]
            comp, filt, interlace = body[10], body[11], body[12]
            if w == 0 or h == 0:
                errs.append('%s: PNG IHDR width/height must be nonzero '
                            '(got %dx%d)' % (what, w, h))
                return False
            if w > 0x7FFFFFFF or h > 0x7FFFFFFF:
                errs.append('%s: PNG IHDR width/height %dx%d exceeds PNG '
                            'maximum 2^31-1' % (what, w, h))
                return False
            if comp != 0:
                errs.append('%s: PNG IHDR compression method must be 0 '
                            '(got %d)' % (what, comp))
                return False
            if filt != 0:
                errs.append('%s: PNG IHDR filter method must be 0 '
                            '(got %d)' % (what, filt))
                return False
            if interlace not in (0, 1):
                errs.append('%s: PNG IHDR interlace method must be 0/1 '
                            '(got %d)' % (what, interlace))
                return False
            legal_depths = {0: (1, 2, 4, 8, 16), 2: (8, 16), 3: (1, 2, 4, 8),
                            4: (8, 16), 6: (8, 16)}
            if color not in legal_depths or depth not in legal_depths[color]:
                errs.append('%s: PNG IHDR illegal bit depth %d / color type %d'
                            % (what, depth, color))
                return False
            ihdr = True
        elif ctype == b'IHDR':
            errs.append('%s: PNG duplicate IHDR chunk (only the first chunk '
                        'may be IHDR)' % what)
            return False
        elif ctype == b'IDAT':
            if idat_run_ended:
                errs.append('%s: IDAT chunk after an intervening non-IDAT '
                            'chunk (IDAT chunks must be contiguous)'
                            % what)
                return False
            # Zero-length IDAT chunks are legal (some encoders emit them);
            # acceptance requires non-empty TOTAL IDAT data (checked below).
            idat = True
            idat_bytes += clen
        elif ctype == b'IEND':
            if clen != 0:
                errs.append('%s: PNG IEND length %d != 0' % (what, clen))
                return False
            iend = True
            off += 12 + clen
            break
        elif idat:
            # Ancillary chunks after the IDAT run are legal (W3C PNG chunk
            # ordering permits e.g. tEXt after the final IDAT); only a LATER
            # IDAT after the intervening chunk violates IDAT contiguity.
            # gAMA describes the image colour space and must precede the
            # first IDAT, so it is still rejected here.
            if ctype == b'gAMA':
                errs.append('%s: gAMA chunk after IDAT data (gAMA must '
                            'precede the first IDAT)' % what)
                return False
            idat_run_ended = True
        off += 12 + clen
    if not iend:
        errs.append('%s: PNG missing terminating IEND chunk (truncated)'
                    % what)
        return False
    if off != n:
        errs.append('%s: PNG has %d trailing bytes after IEND' % (what, n - off))
        return False
    if not idat:
        errs.append('%s: PNG missing required IDAT chunk(s)' % what)
        return False
    if idat_bytes == 0:
        errs.append('%s: PNG IDAT chunks carry no compressed data (total '
                    'IDAT empty)' % what)
        return False
    return True


def _validate_jpeg(errs, what, data):
    """Bounded read-only JPEG segment walk (no entropy decode).

    Requires: SOI, every length-prefixed segment within bounds (length >= 2),
    a single SOF with nonzero width/height and component descriptors whose
    count exactly matches the declared segment length (baseline/progressive/
    etc.), a SOS whose component descriptors likewise match its declared
    length and reference SOF-declared components, unique component ids per
    T.81 table B.2 (Ci is 0-255, zero included, must be unique), scan data
    terminated by a real marker or EOI, and a final EOI. Standalone markers
    (TEM/RSTn) and 0xFF fill bytes are legal. No entropy data is decoded.
    """
    n = len(data)
    i = 2  # after SOI
    sof = sos = eoi = False
    while i + 1 < n:
        if data[i] != 0xFF:
            errs.append('%s: JPEG marker byte expected at %d (found 0x%02x)'
                        % (what, i, data[i]))
            return False
        marker = data[i + 1]
        if marker == 0xFF:
            i += 1  # legal 0xFF fill before a marker
            continue
        if marker == 0x01 or 0xD0 <= marker <= 0xD7:
            i += 2  # TEM / restart markers carry no length
            continue
        if marker == 0xD8:
            errs.append('%s: unexpected SOI inside JPEG stream' % what)
            return False
        if marker == 0xD9:
            eoi = True
            i += 2
            continue
        if i + 4 > n:
            errs.append('%s: JPEG truncated segment header (marker 0x%02x)'
                        % (what, marker))
            return False
        slen = int.from_bytes(data[i + 2:i + 4], 'big')
        if slen < 2 or i + 2 + slen > n:
            errs.append('%s: JPEG segment 0x%02x invalid/truncated length %d '
                        'at %d (%d bytes available)'
                        % (what, marker, slen, i, n - i))
            return False
        body = data[i + 4:i + 2 + slen]
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
            if sof:
                errs.append('%s: duplicate JPEG SOF marker 0x%02x' % (what, marker))
                return False
            if len(body) < 6:
                errs.append('%s: JPEG SOF 0x%02x segment too short (%d bytes)'
                            % (what, marker, len(body)))
                return False
            h = int.from_bytes(body[1:3], 'big')
            w = int.from_bytes(body[3:5], 'big')
            if w == 0 or h == 0:
                errs.append('%s: JPEG SOF zero dimensions (%dx%d)' % (what, w, h))
                return False
            ncomp = body[5]
            if ncomp < 1 or ncomp > 4:
                errs.append('%s: JPEG SOF 0x%02x implausible component count %d '
                            '(expected 1-4)' % (what, marker, ncomp))
                return False
            if len(body) != 6 + 3 * ncomp:
                errs.append('%s: JPEG SOF 0x%02x declared length %d does not '
                            'match %d component descriptor(s) (expected body '
                            'length %d)'
                            % (what, marker, slen, ncomp, 6 + 3 * ncomp))
                return False
            sof_ids = [body[6 + 3 * c] for c in range(ncomp)]
            if len(set(sof_ids)) != len(sof_ids):
                errs.append('%s: JPEG SOF 0x%02x duplicate component id(s) %r '
                            '(T.81 Ci must be unique)' % (what, marker, sof_ids))
                return False
            sof = True
        elif marker == 0xDA:
            if len(body) < 4:
                errs.append('%s: JPEG SOS segment too short (%d)' % (what, slen))
                return False
            ns = body[0]
            if ns < 1 or ns > 4:
                errs.append('%s: JPEG SOS implausible component count %d '
                            '(expected 1-4)' % (what, ns))
                return False
            if len(body) != 4 + 2 * ns:
                errs.append('%s: JPEG SOS declared length %d does not match %d '
                            'component descriptor(s) (expected body length %d)'
                            % (what, slen, ns, 4 + 2 * ns))
                return False
            sos_ids = [body[1 + 2 * c] for c in range(ns)]
            if len(set(sos_ids)) != len(sos_ids):
                errs.append('%s: JPEG SOS duplicate component selector(s) %r'
                            % (what, sos_ids))
                return False
            if sof and any(cid not in sof_ids for cid in sos_ids):
                errs.append('%s: JPEG SOS component id(s) %r not declared in '
                            'SOF' % (what, sos_ids))
                return False
            k = i + 2 + slen
            scan = 0
            while k + 1 < n:
                b = data[k]
                if b == 0xFF:
                    nb = data[k + 1]
                    if nb != 0x00 and not (0xD0 <= nb <= 0xD7):
                        break  # real terminating marker
                    k += 2
                else:
                    k += 1
                scan += 1
            if k + 1 >= n:
                errs.append('%s: JPEG scan data truncated (no terminating '
                            'marker/EOI)' % what)
                return False
            if scan == 0:
                errs.append('%s: JPEG SOS with empty scan data' % what)
                return False
            sos = True
            i = k
            continue
        i += 2 + slen
    if not (sof and sos and eoi):
        errs.append('%s: JPEG incomplete or structurally impossible '
                    '(SOF=%s SOS=%s EOI=%s)' % (what, sof, sos, eoi))
        return False
    return True


def _validate_webp(errs, what, data):
    """Bounded read-only WebP RIFF walk (no bitstream decode).

    Requires: RIFF size exactly matching the container, well-formed padded
    chunks within bounds, a real VP8/VP8L frame payload with a valid frame
    header and nonzero dimensions, and VP8X (when present) with a 10-byte
    canvas header. Header-only / truncated / size-inconsistent files fail.
    """
    n = len(data)
    riff = int.from_bytes(data[4:8], 'little')
    if riff + 8 != n:
        errs.append('%s: WebP RIFF size %d inconsistent with container '
                    '(actual payload %d)' % (what, riff, n - 8))
        return False
    off = 12
    frame = None
    vp8x = False
    while off + 8 <= n:
        fourcc = data[off:off + 4]
        clen = int.from_bytes(data[off + 4:off + 8], 'little')
        if off + 8 + clen > n:
            errs.append('%s: WebP chunk %r overflows container (needs %d at '
                        '%d, %d available)' % (what, fourcc, clen, off,
                                               n - off - 8))
            return False
        body = data[off + 8:off + 8 + clen]
        if fourcc == b'VP8X':
            if clen < 10:
                errs.append('%s: WebP VP8X chunk too short (%d)' % (what, clen))
                return False
            vp8x = True
        elif fourcc == b'VP8 ':
            if frame is not None:
                errs.append('%s: duplicate WebP frame chunk %r' % (what, fourcc))
                return False
            # VP8 keyframe payload: 3-byte frame tag, then the 9D 01 2A
            # start code, then 2-byte LE width/height (low 14 bits each).
            if len(body) < 13 or body[3:6] != b'\x9d\x01\x2a':
                errs.append('%s: WebP VP8 frame header invalid/truncated'
                            % what)
                return False
            w = int.from_bytes(body[6:8], 'little') & 0x3FFF
            h = int.from_bytes(body[8:10], 'little') & 0x3FFF
            if w == 0 or h == 0:
                errs.append('%s: WebP VP8 zero dimensions' % what)
                return False
            frame = fourcc
        elif fourcc == b'VP8L':
            if frame is not None:
                errs.append('%s: duplicate WebP frame chunk %r' % (what, fourcc))
                return False
            if len(body) < 6 or body[0] != 0x2F:
                errs.append('%s: WebP VP8L signature/payload invalid/truncated'
                            % what)
                return False
            bits = int.from_bytes(body[1:5], 'big')
            w = ((bits >> 18) & 0x3FFF) + 1
            h = ((bits >> 4) & 0x3FFF) + 1
            if w == 0 or h == 0:
                errs.append('%s: WebP VP8L zero dimensions' % what)
                return False
            frame = fourcc
        off += 8 + clen + (clen & 1)  # chunk data padded to even size
    if frame is None:
        errs.append('%s: WebP missing VP8/VP8L frame payload (header-only)'
                    % what)
        return False
    return True


def _validate_image_structure(errs, what, fmt, data):
    """Dispatch bounded structural validation per detected format."""
    if fmt == 'png':
        return _validate_png(errs, what, data)
    if fmt == 'jpeg':
        return _validate_jpeg(errs, what, data)
    if fmt == 'webp':
        return _validate_webp(errs, what, data)
    errs.append('%s: unsupported image format %r' % (what, fmt))
    return False


def _check_image_bytes(errs, what, mime, data):
    """Reject malformed/empty images instead of trusting declared lengths."""
    if not data:
        errs.append('%s: image payload empty or undecodable' % what)
        return False
    fmt = _sniff_image(data)
    if fmt is None:
        errs.append('%s: image bytes are not a supported non-empty PNG/JPEG/WebP '
                    '(first bytes %r)' % (what, bytes(data[:8])))
        return False
    if not _validate_image_structure(errs, what, fmt, data):
        return False
    if mime:
        declared = str(mime).split(';')[0].strip().lower()
        if declared != 'image/' + fmt:
            errs.append('%s: mimeType %r inconsistent with actual %s image bytes'
                        % (what, mime, fmt))
            return False
    return True


def _decode_data_uri(errs, what, uri):
    """Strictly decode a data: uri. Returns (mime_hint, bytes) or (None, None)."""
    head, comma, payload = uri.partition(',')
    if not comma:
        errs.append('%s: data uri missing comma separator' % what)
        return None, None
    meta = head[5:]
    if meta.endswith(';base64'):
        mime = meta[:-len(';base64')] or None
        try:
            data = base64.b64decode(payload, validate=True)
        except (ValueError, binascii.Error):
            errs.append('%s: data uri payload is not strict base64' % what)
            return None, None
        if not data:
            errs.append('%s: embedded image payload decodes to zero bytes' % what)
            return None, None
        return mime, data
    errs.append('%s: data uri must be base64-encoded (urlencoded/other encodings '
                'are not supported)' % what)
    return None, None


def validate_gltf(obj, bin_bytes, glb_dir, texture_root, errs, warns):
    """Validate semantic index ranges/ranges and annotate images with _bytes."""
    if not isinstance(obj, dict):
        errs.append('glTF JSON is not an object')
        return
    for key in ('asset', 'scenes', 'nodes', 'meshes', 'materials', 'accessors',
                'bufferViews', 'buffers'):
        if key not in obj:
            errs.append('missing required glTF key "%s"' % key)
    if errs:
        return
    for key in ('scenes', 'nodes', 'meshes', 'materials', 'accessors',
                'bufferViews', 'buffers', 'images', 'textures', 'skins',
                'animations', 'samplers'):
        if key in obj and not isinstance(obj[key], list):
            errs.append('glTF key "%s" must be an array' % key)
    if errs:
        return

    buffers = obj['buffers']
    buffer_lengths = []
    for bi, buf in enumerate(buffers):
        blen = buf.get('byteLength')
        if not isinstance(blen, int) or isinstance(blen, bool) or blen < 0:
            errs.append('buffers[%d]: invalid byteLength %r' % (bi, blen))
            buffer_lengths.append(0)
            continue
        uri = buf.get('uri')
        if uri is None:
            if blen > len(bin_bytes):
                errs.append('buffers[%d]: embedded byteLength %d > BIN chunk %d'
                            % (bi, blen, len(bin_bytes)))
        elif not uri.startswith('data:'):
            p = (Path(glb_dir) / uri).resolve()
            if not p.is_file():
                errs.append('buffers[%d]: external buffer %r missing' % (bi, uri))
                blen = 0
            elif p.stat().st_size < blen:
                errs.append('buffers[%d]: buffer file %s smaller than byteLength' % (bi, uri))
        buffer_lengths.append(blen)

    views = obj['bufferViews']
    for vi, v in enumerate(views):
        b = v.get('buffer', 0)
        if not _idx(errs, buffers, b, 'bufferViews[%d].buffer' % vi):
            continue
        off = v.get('byteOffset', 0)
        blen = v.get('byteLength', 0)
        if off < 0 or blen <= 0 or off + blen > buffer_lengths[b]:
            errs.append('bufferViews[%d]: range [%d,%d) outside buffer %d (len %d)'
                        % (vi, off, off + blen, b, buffer_lengths[b]))
        stride = v.get('byteStride')
        if stride is not None and (stride % 4 != 0 or stride < 4):
            errs.append('bufferViews[%d]: byteStride %r not a multiple of 4' % (vi, stride))

    accessors = obj['accessors']
    for ai, acc in enumerate(accessors):
        what = 'accessors[%d]' % ai
        ct = acc.get('componentType')
        if ct not in COMP_TYPE_SIZE:
            errs.append('%s: invalid componentType %r' % (what, ct))
            continue
        atype = acc.get('type')
        if atype not in TYPE_COUNT:
            errs.append('%s: invalid type %r' % (what, atype))
            continue
        count = acc.get('count', 0)
        if not isinstance(count, int) or isinstance(count, bool) or count < 0:
            errs.append('%s: invalid count %r' % (what, count))
            continue
        esize = COMP_TYPE_SIZE[ct] * TYPE_COUNT[atype]
        if 'bufferView' in acc:
            bvi = acc['bufferView']
            if not _idx(errs, views, bvi, '%s.bufferView' % what):
                continue
            v = views[bvi]
            stride = v.get('byteStride', esize)
            aoff = acc.get('byteOffset', 0)
            if not isinstance(aoff, int) or isinstance(aoff, bool) or aoff < 0:
                errs.append('%s: invalid byteOffset %r' % (what, aoff))
                aoff = 0
            need = aoff + ((count - 1) * stride + esize if count else 0)
            vlen = v.get('byteLength', 0)
            if need > vlen:
                errs.append('%s: data range [byteOffset %d + %d] exceeds bufferView %d'
                            ' (need %d > %d)' % (what, aoff, need - aoff, bvi, need, vlen))
        elif 'sparse' not in acc:
            errs.append('%s: no bufferView and no sparse data' % what)
        for label in ('min', 'max'):
            arr = acc.get(label)
            if arr is not None and (not isinstance(arr, list) or len(arr) != TYPE_COUNT[atype]):
                errs.append('%s: %s length %d != type %s' % (what, label, len(arr), atype))

    dec_cache = {}
    for mi, mesh in enumerate(obj['meshes']):
        for pi, prim in enumerate(mesh.get('primitives', [])):
            attrs = prim.get('attributes', {})
            pa = attrs.get('POSITION')
            pcount = accessors[pa].get('count') if (
                isinstance(pa, int) and not isinstance(pa, bool)
                and 0 <= pa < len(accessors)) else None
            for aname, aidx in attrs.items():
                if not _idx(errs, accessors, aidx,
                            'meshes[%d].primitives[%d].%s' % (mi, pi, aname)):
                    continue
                acount = accessors[aidx].get('count')
                if pcount is not None and isinstance(acount, int) and acount != pcount:
                    errs.append('meshes[%d].primitives[%d]: attribute %s count %d != '
                                'POSITION count %d' % (mi, pi, aname, acount, pcount))
            if 'material' in prim:
                _idx(errs, obj['materials'], prim['material'],
                     'meshes[%d].primitives[%d].material' % (mi, pi))
            if 'indices' in prim:
                if not _idx(errs, accessors, prim['indices'],
                            'meshes[%d].primitives[%d].indices' % (mi, pi)):
                    continue
                iacc = accessors[prim['indices']]
                if iacc.get('componentType') not in (5121, 5123, 5125):
                    errs.append('meshes[%d].primitives[%d]: index componentType %r invalid'
                                % (mi, pi, iacc.get('componentType')))
                if pcount is not None:
                    ival = decode_accessor(obj, bin_bytes, prim['indices'], dec_cache)
                    if ival:
                        imax = max(ival)
                        if imax >= pcount:
                            errs.append('meshes[%d].primitives[%d]: decoded index value %d '
                                        'out of range (POSITION count %d)'
                                        % (mi, pi, imax, pcount))

    for mi, mat in enumerate(obj['materials']):
        pbr = mat.get('pbrMetallicRoughness', {})
        for label, tinfo in (
                ('pbrMetallicRoughness.baseColorTexture', pbr.get('baseColorTexture')),
                ('pbrMetallicRoughness.metallicRoughnessTexture',
                 pbr.get('metallicRoughnessTexture')),
                ('normalTexture', mat.get('normalTexture')),
                ('emissiveTexture', mat.get('emissiveTexture')),
                ('occlusionTexture', mat.get('occlusionTexture'))):
            if isinstance(tinfo, dict) and 'index' in tinfo:
                _idx(errs, obj.get('textures', []), tinfo['index'],
                     'materials[%d].%s.index' % (mi, label))

    for ti, tex in enumerate(obj.get('textures', [])):
        if 'source' in tex:
            _idx(errs, obj.get('images', []), tex['source'], 'textures[%d].source' % ti)

    for ii, img in enumerate(obj.get('images', [])):
        what = 'images[%d]' % ii
        mime_explicit = img.get('mimeType')
        if mime_explicit is not None and (not isinstance(mime_explicit, str)
                                          or not mime_explicit.startswith('image/')):
            errs.append('%s: invalid mimeType %r' % (what, mime_explicit))
            img['_bytes'] = None
            continue
        uri = img.get('uri')
        if uri is None:
            if 'bufferView' in img and _idx(errs, views, img['bufferView'],
                                            what + '.bufferView'):
                v = views[img['bufferView']]
                voff = v.get('byteOffset', 0)
                vlen = v.get('byteLength', 0)
                if 0 <= voff and voff + vlen <= len(bin_bytes):
                    data = bin_bytes[voff:voff + vlen]
                else:
                    data = b''
                _check_image_bytes(errs, what, mime_explicit, data)
                img['_bytes'] = len(data)
            else:
                errs.append('%s: no uri and no bufferView' % what)
                img['_bytes'] = None
            continue
        if uri.startswith('data:'):
            mime, data = _decode_data_uri(errs, what, uri)
            if data is not None:
                _check_image_bytes(errs, what, mime_explicit or mime, data)
                img['_bytes'] = len(data)
            else:
                img['_bytes'] = None
            continue
        norm = uri.replace('\\', '/')
        if os.path.isabs(norm) or '..' in norm.split('/'):
            errs.append('%s: unsafe external texture path %r' % (what, uri))
            img['_bytes'] = None
            continue
        p = (Path(texture_root) / norm).resolve()
        img['_resolved'] = str(p)
        if p.is_file():
            try:
                data = p.read_bytes()
            except OSError as exc:
                errs.append('%s: texture %s unreadable: %s' % (what, p, exc))
                img['_bytes'] = None
                continue
            _check_image_bytes(errs, what, mime_explicit, data)
            img['_bytes'] = len(data)
        else:
            errs.append('%s: texture %r not found (resolved against %s)'
                        % (what, uri, texture_root))
            img['_bytes'] = None

    for si, sk in enumerate(obj.get('skins', [])):
        for j in sk.get('joints', []):
            _idx(errs, obj['nodes'], j, 'skins[%d].joints' % si)
        if 'skeleton' in sk:
            _idx(errs, obj['nodes'], sk['skeleton'], 'skins[%d].skeleton' % si)
        # inverseBindMatrices is required for a valid skin; a missing, sparse
        # or undecodable bind accessor is an error, never a silent pass
        bmi = sk.get('inverseBindMatrices')
        if bmi is None:
            errs.append('skins[%d]: missing inverseBindMatrices accessor' % si)
        elif not _idx(errs, accessors, bmi, 'skins[%d].inverseBindMatrices' % si):
            pass
        else:
            bacc = accessors[bmi]
            if bacc.get('type') != 'MAT4':
                errs.append('skins[%d]: inverseBindMatrices accessor must be MAT4 '
                            '(got %r)' % (si, bacc.get('type')))
            if 'sparse' in bacc:
                errs.append('skins[%d]: sparse inverseBindMatrices is not '
                            'decodable/supported' % si)
            elif decode_accessor(obj, bin_bytes, bmi, {}) is None:
                errs.append('skins[%d]: inverseBindMatrices accessor %d is not '
                            'decodable (sparse/odd type/truncated)' % (si, bmi))

    # decoded skin attribute sanity: joint indices within the bound skin's
    # joint list, valid finite normalized weights (per-primitive, via the
    # node that binds it). Sparse/undecodable skin payloads are rejected
    # explicitly instead of being skipped.
    node_skin = {}
    for ni, node in enumerate(obj['nodes']):
        if 'skin' in node and _idx(errs, obj.get('skins', []), node['skin'],
                                   'nodes[%d].skin' % ni):
            node_skin[ni] = node['skin']
    for ni, node in enumerate(obj['nodes']):
        if 'mesh' not in node or ni not in node_skin:
            continue
        mesh = obj['meshes'][node['mesh']]
        njoints = len(obj['skins'][node_skin[ni]].get('joints', []))
        for pi, prim in enumerate(mesh.get('primitives', [])):
            attrs = prim.get('attributes', {})
            ji = attrs.get('JOINTS_0')
            if ji is not None and _idx(errs, accessors, ji,
                                       'nodes[%d].mesh.primitives[%d].JOINTS_0' % (ni, pi)):
                jvals = decode_accessor(obj, bin_bytes, ji, dec_cache)
                if jvals is None:
                    errs.append('nodes[%d] (%s) mesh %d primitive %d: JOINTS_0 '
                                'accessor %d sparse/undecodable (not silently '
                                'accepted)' % (ni, node.get('name', '?'),
                                               node['mesh'], pi, ji))
                else:
                    jmax = max(jvals)
                    if jmax >= njoints:
                        errs.append('nodes[%d] (%s) mesh %d primitive %d: JOINTS_0 value %d '
                                    'out of range (skin has %d joints)'
                                    % (ni, node.get('name', '?'), node['mesh'], pi,
                                       jmax, njoints))
                    if min(jvals) < 0:
                        errs.append('nodes[%d] (%s) mesh %d primitive %d: JOINTS_0 '
                                    'contains negative joint index %d'
                                    % (ni, node.get('name', '?'), node['mesh'], pi,
                                       min(jvals)))
            wi = attrs.get('WEIGHTS_0')
            if wi is not None and _idx(errs, accessors, wi,
                                       'nodes[%d].mesh.primitives[%d].WEIGHTS_0' % (ni, pi)):
                wacc = accessors[wi]
                wvals = decode_accessor(obj, bin_bytes, wi, dec_cache)
                if wvals is None:
                    errs.append('nodes[%d] (%s) mesh %d primitive %d: WEIGHTS_0 '
                                'accessor %d sparse/undecodable (not silently '
                                'accepted)' % (ni, node.get('name', '?'),
                                               node['mesh'], pi, wi))
                    continue
                wnorm = _normalize_weights(wacc, wvals)
                if wnorm is None:
                    errs.append('nodes[%d] mesh %d primitive %d: WEIGHTS_0 '
                                'componentType %r type %r normalized=%r cannot '
                                'be validated (expected FLOAT VEC4 or normalized '
                                'integer VEC4)'
                                % (ni, node['mesh'], pi, wacc.get('componentType'),
                                   wacc.get('type'), wacc.get('normalized')))
                    continue
                bad = next((v for v in wnorm
                            if not math.isfinite(v) or v < 0.0 or v > 1.0), None)
                if bad is not None:
                    errs.append('nodes[%d] (%s) mesh %d primitive %d: WEIGHTS_0 '
                                'contains negative/out-of-range/non-finite weight '
                                '%r' % (ni, node.get('name', '?'), node['mesh'],
                                        pi, bad))
                    continue
                ncomp = TYPE_COUNT.get(wacc.get('type'), 0)
                if ncomp:
                    for vi2 in range(0, len(wnorm) - ncomp + 1, ncomp):
                        wsum = sum(wnorm[vi2:vi2 + ncomp])
                        if abs(wsum - 1.0) > WEIGHT_SUM_TOL:
                            errs.append('nodes[%d] (%s) mesh %d primitive %d: '
                                        'WEIGHTS_0 vertex %d weights sum %.4f, '
                                        'not ~1.0 (approx normalized)'
                                        % (ni, node.get('name', '?'), node['mesh'],
                                           pi, vi2 // ncomp, wsum))
                            break

    for ni, node in enumerate(obj['nodes']):
        for c in node.get('children', []):
            _idx(errs, obj['nodes'], c, 'nodes[%d].children' % ni)
        if 'mesh' in node:
            _idx(errs, obj['meshes'], node['mesh'], 'nodes[%d].mesh' % ni)
        if 'skin' in node:
            _idx(errs, obj.get('skins', []), node['skin'], 'nodes[%d].skin' % ni)
        if 'matrix' in node and (not isinstance(node['matrix'], list)
                                 or len(node['matrix']) != 16):
            errs.append('nodes[%d]: matrix must have 16 elements' % ni)

    for sc in obj['scenes']:
        for n in sc.get('nodes', []):
            _idx(errs, obj['nodes'], n, 'scenes.nodes' )

    if 'scene' in obj:
        si = obj['scene']
        if not isinstance(si, int) or isinstance(si, bool) \
                or not 0 <= si < len(obj['scenes']):
            errs.append('scene index %r is not a valid index into %d scene(s)'
                        % (si, len(obj['scenes'])))

    for ai2, anim in enumerate(obj.get('animations', [])):
        asamplers = anim.get('samplers', [])
        for si2, smp in enumerate(asamplers):
            what = 'animations[%d].samplers[%d]' % (ai2, si2)
            if not _idx(errs, accessors, smp.get('input'), what + '.input'):
                continue
            _idx(errs, accessors, smp.get('output'), what + '.output')
            ia = accessors[smp['input']]
            if ia.get('componentType') != 5126 or ia.get('type') != 'SCALAR':
                errs.append('%s: input accessor must be FLOAT SCALAR' % what)
        for ci, ch in enumerate(anim.get('channels', [])):
            what = 'animations[%d].channels[%d]' % (ai2, ci)
            if not _idx(errs, asamplers, ch.get('sampler'), what + '.sampler'):
                continue
            tgt = ch.get('target', {})
            if tgt.get('path') not in ANIM_PATHS:
                errs.append('%s: invalid target path %r' % (what, tgt.get('path')))
            if 'node' in tgt:
                _idx(errs, obj['nodes'], tgt['node'], what + '.target.node')


# --------------------------------------------------------------------------
# accessor decoding, hierarchy, world bounds, stats
# --------------------------------------------------------------------------

def decode_accessor(obj, bin_bytes, ai, cache):
    """Decode a dense (non-sparse) accessor to a flat list of numbers."""
    if ai in cache:
        return cache[ai]
    acc = obj['accessors'][ai]
    ct = acc.get('componentType')
    atype = acc.get('type')
    if ct not in COMP_TYPE_SIZE or atype not in TYPE_COUNT or 'sparse' in acc \
            or 'bufferView' not in acc:
        cache[ai] = None
        return None
    v = obj['bufferViews'][acc['bufferView']]
    fmt = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}[ct]
    esize = COMP_TYPE_SIZE[ct] * TYPE_COUNT[atype]
    stride = v.get('byteStride', esize)
    off = v.get('byteOffset', 0) + acc.get('byteOffset', 0)
    count = acc['count']
    vals = []
    base = off
    try:
        for i in range(count):
            chunk = struct.unpack_from('<' + fmt * TYPE_COUNT[atype], bin_bytes, base)
            vals.extend(chunk)
            base += stride
    except struct.error:
        cache[ai] = None
        return None
    cache[ai] = vals
    return vals


def _scene_root_ids(obj, nodes):
    """Root node ids of the validated default scene index.

    Uses `scene` only when it is a real in-range integer scene index; an
    omitted scene key falls back to orphan (root) nodes, never a KeyError.
    """
    scenes = obj.get('scenes', [])
    si = obj.get('scene', 0)
    if scenes and isinstance(si, int) and not isinstance(si, bool) \
            and 0 <= si < len(scenes):
        return [r for r in scenes[si].get('nodes', [])
                if isinstance(r, int) and 0 <= r < len(nodes)]
    return [i for i in range(len(nodes))
            if not any(i in n.get('children', []) for n in nodes)]


def node_world_matrices(obj, errs):
    """World matrices for every node reachable from the default scene."""
    nodes = obj['nodes']
    world = {}
    roots = _scene_root_ids(obj, nodes)

    def walk(ni, parent_mat, path):
        if ni in path:
            errs.append('node hierarchy cycle at node %d (%s)'
                        % (ni, nodes[ni].get('name', '?')))
            return
        node = nodes[ni]
        if 'matrix' in node and len(node.get('matrix', [])) == 16:
            local = list(node['matrix'])
        else:
            local = mat_trs(node.get('translation'), node.get('rotation'),
                            node.get('scale'))
        wmat = mat_mul(parent_mat, local)
        world[ni] = wmat
        for c in node.get('children', []):
            if isinstance(c, int) and 0 <= c < len(nodes):
                walk(c, wmat, path | {ni})

    for r in roots:
        if isinstance(r, int) and 0 <= r < len(nodes):
            walk(r, mat_identity(), frozenset())
    return world


def extract_model(obj, bin_bytes, errs, warns):
    """Full per-file extraction: stats, bounds, pivot, rig, animations."""
    out = {'errors': list(errs), 'warnings': list(warns)}
    nodes = obj.get('nodes', [])
    world = node_world_matrices(obj, errs) if not errs else {}
    pos_cache = {}
    bmin = [float('inf')] * 3
    bmax = [float('-inf')] * 3
    tris = 0
    verts = 0
    uv_missing = []
    # map material index -> has texture
    mat_tex = {}
    for mi, mat in enumerate(obj.get('materials', [])):
        pbr = mat.get('pbrMetallicRoughness', {})
        has_tex = ('baseColorTexture' in pbr or 'metallicRoughnessTexture' in pbr
                   or 'normalTexture' in mat or 'emissiveTexture' in mat
                   or 'occlusionTexture' in mat)
        mat_tex[mi] = has_tex

    for ni, node in enumerate(nodes):
        if 'mesh' not in node or ni not in world:
            continue
        mesh = obj['meshes'][node['mesh']]
        wmat = world[ni]
        for pi, prim in enumerate(mesh.get('primitives', [])):
            attrs = prim.get('attributes', {})
            pa = attrs.get('POSITION')
            if pa is None:
                warns.append('mesh %d primitive %d has no POSITION' % (node['mesh'], pi))
                continue
            acc = obj['accessors'][pa]
            pos = decode_accessor(obj, bin_bytes, pa, pos_cache)
            if pos is None:
                warns.append('POSITION accessor %d not decodable (sparse/odd type)' % pa)
                continue
            n = acc['count']
            verts += n
            if 'indices' in prim:
                ia = obj['accessors'][prim['indices']]
                tris += ia['count'] // 3
            else:
                tris += n // 3
            if mat_tex.get(prim.get('material')) and 'TEXCOORD_0' not in attrs:
                uv_missing.append('node %d (%s) mesh %d primitive %d'
                                  % (ni, node.get('name', '?'), node['mesh'], pi))
            for i in range(0, n * 3, 3):
                p = mat_point(wmat, (pos[i], pos[i + 1], pos[i + 2]))
                for a in range(3):
                    if p[a] < bmin[a]:
                        bmin[a] = p[a]
                    if p[a] > bmax[a]:
                        bmax[a] = p[a]

    if uv_missing:
        for m in uv_missing[:8]:
            warns.append('textured primitive without TEXCOORD_0 UVs: %s' % m)

    finite = bmin[0] != float('inf')
    bounds = None
    if finite:
        bounds = {'min': [round(v, 4) for v in bmin],
                  'max': [round(v, 4) for v in bmax],
                  'size': [round(bmax[a] - bmin[a], 4) for a in range(3)],
                  'center': [round((bmin[a] + bmax[a]) / 2, 4) for a in range(3)]}

    # declared vs decoded POSITION min/max consistency (corruption check)
    for ai, acc in enumerate(obj.get('accessors', [])):
        if acc.get('type') == 'VEC3' and acc.get('componentType') == 5126 \
                and 'min' in acc and 'max' in acc:
            vals = decode_accessor(obj, bin_bytes, ai, pos_cache)
            if vals is None:
                continue
            for a in range(3):
                col = vals[a::3]
                if min(col) < acc['min'][a] - 1e-3 or max(col) > acc['max'][a] + 1e-3:
                    errs.append('accessor %d: declared min/max do not match decoded data'
                                % ai)
                    break

    joints = []
    for sk in obj.get('skins', []):
        for j in sk.get('joints', []):
            joints.append(nodes[j].get('name', '?') if isinstance(j, int) and 0 <= j < len(nodes) else '?')

    # per-skin bind pose: decoded inverseBindMatrices values (order kept),
    # joint rest transforms and joint-child name hierarchy, so changed bind
    # matrices / reparented joints are detectable regardless of opt-ins
    binds = []
    for sk in obj.get('skins', []):
        jidx = [j for j in sk.get('joints', [])
                if isinstance(j, int) and 0 <= j < len(nodes)]
        rest, hier = [], []
        for j in jidx:
            node = nodes[j]
            if 'matrix' in node and len(node.get('matrix', [])) == 16:
                rest.append(list(node['matrix']))
            else:
                rest.append([node.get('translation'), node.get('rotation'),
                             node.get('scale')])
            hier.append(sorted(nodes[c].get('name', '?')
                               for c in node.get('children', [])
                               if isinstance(c, int) and 0 <= c < len(nodes)))
        bvals = None
        bmi = sk.get('inverseBindMatrices')
        if isinstance(bmi, int) and not isinstance(bmi, bool) \
                and 0 <= bmi < len(obj.get('accessors', [])):
            bvals = decode_accessor(obj, bin_bytes, bmi, pos_cache)
        binds.append({'joints': [nodes[j].get('name', '?') for j in jidx],
                      'rest': rest, 'children': hier, 'bind': bvals})

    # true root-node transforms (scene roots), independent of bbox geometry:
    # added geometry may move the bbox center, but the root pivot/transform
    # of an approved replacement must be preserved exactly.
    root_ids = _scene_root_ids(obj, nodes)
    root_transforms = []
    for r in root_ids:
        node = nodes[r]
        if 'matrix' in node and len(node.get('matrix', [])) == 16:
            root_transforms.append({'matrix': list(node['matrix'])})
        else:
            root_transforms.append({'translation': node.get('translation'),
                                    'rotation': node.get('rotation'),
                                    'scale': node.get('scale')})
    anims = []
    for anim in obj.get('animations', []):
        asamplers = anim.get('samplers', [])
        tracks = []
        for ch in anim.get('channels', []):
            smp = asamplers[ch['sampler']] if isinstance(ch.get('sampler'), int) \
                and 0 <= ch['sampler'] < len(asamplers) else {}
            ia = obj['accessors'][smp['input']] if isinstance(smp.get('input'), int) else {}
            oa = obj['accessors'][smp['output']] if isinstance(smp.get('output'), int) else {}
            tgt = ch.get('target', {})
            tnode = nodes[tgt['node']].get('name', '?') if isinstance(tgt.get('node'), int) \
                and 0 <= tgt['node'] < len(nodes) else '?'
            tracks.append('%s:%s in(%s/%s x%d) out(%s/%s x%d)' % (
                tgt.get('path'), tnode,
                ia.get('componentType'), ia.get('type'), ia.get('count', -1),
                oa.get('componentType'), oa.get('type'), oa.get('count', -1)))
        dur = 0.0
        for smp in asamplers:
            ia = obj['accessors'][smp.get('input')] if isinstance(smp.get('input'), int) else None
            if not ia:
                continue
            if 'max' in ia and ia['max']:
                dur = max(dur, float(ia['max'][0]))
            else:
                vals = decode_accessor(obj, bin_bytes, smp['input'], pos_cache)
                if vals:
                    dur = max(dur, max(vals))
        anims.append({'name': anim.get('name', '?'), 'duration': round(dur, 4),
                      'tracks': tracks})

    images = [{'uri': im.get('uri'), 'bytes': im.get('_bytes'),
               'resolved': im.get('_resolved')} for im in obj.get('images', [])]
    out.update({
        'nodes': len(nodes),
        'meshes': len(obj.get('meshes', [])),
        'materials': len(obj.get('materials', [])),
        'materialNames': [m.get('name') for m in obj.get('materials', [])],
        'textures': len(obj.get('textures', [])),
        'images': images,
        'animations': len(obj.get('animations', [])),
        'skins': len(obj.get('skins', [])),
        'binds': binds,
        'joints': joints,
        'nodeNames': [n.get('name') for n in nodes],
        'clips': anims,
        'triangles': tris,
        'vertices': verts,
        'bounds': bounds,
        'uvMissing': len(uv_missing) > 0,
        'rootTransforms': root_transforms,
    })
    # errors/warnings appended during extraction (hierarchy cycles, declared
    # min/max mismatches, missing POSITION, …) must never be silently dropped
    out['errors'] = list(errs)
    out['warnings'] = list(warns)
    return out


# --------------------------------------------------------------------------
# contract comparison
# --------------------------------------------------------------------------

def _near(a, b, tol):
    return abs(a - b) <= tol * max(1.0, abs(a), abs(b))


def check_units(old_b, new_b, errs, warns):
    if not old_b or not new_b:
        return
    so, sn = old_b['size'], new_b['size']
    ratios = [sn[i] / so[i] if so[i] > 1e-9 else float('inf') for i in range(3)]
    if all(r != float('inf') for r in ratios):
        finite = [r for r in ratios if r > 0]
        if finite and all(_near(r, finite[0], 0.02) for r in finite):
            k = finite[0]
            if not _near(k, 1.0, 0.02):
                if any(_near(k, f, 0.02) for f in UNIT_FACTORS):
                    errs.append('transform units changed: new extents are x%.4g of old '
                                '(unit/scale mismatch)' % k)
                    return
                warns.append('uniform scale change x%.4g between old and new bounds' % k)
    if sorted(so) and all(_near(a, b, 0.02) for a, b in zip(sorted(so), sorted(sn))) \
            and any(abs(so[i] - sn[i]) > 1e-6 for i in range(3)):
        errs.append('wrong axis: new extents are an axis permutation of the old '
                    '(old %s vs new %s)' % (so, sn))


def check_pair(old_path, new_path, old_m, new_m, policy, opts, contract):
    errs, warns = [], []
    tol = opts.tolerance
    errs += ['old: ' + e for e in old_m['errors']]
    errs += ['new: ' + e for e in new_m['errors']]
    warns += ['old: ' + w for w in old_m['warnings']]
    warns += ['new: ' + w for w in new_m['warnings']]
    if old_m['errors'] or new_m['errors']:
        return errs, warns, None

    skinned = bool(old_m['skins'] or old_m['animations'])
    if policy == 'auto':
        policy = 'animated' if skinned else 'static'

    # --- structural / content invariants -----------------------------------
    if old_m['meshes'] != new_m['meshes']:
        errs.append('mesh count changed %d -> %d' % (old_m['meshes'], new_m['meshes']))
    if old_m['materials'] != new_m['materials']:
        msg = 'material count changed %d -> %d' % (old_m['materials'], new_m['materials'])
        if policy == 'static' and (opts.allow_topology_change or
                                   contract.get('allowTopologyChange')):
            warns.append(msg + ' (allowed by flag)')
        else:
            errs.append(msg)
    if old_m['nodes'] != new_m['nodes']:
        errs.append('node count changed %d -> %d' % (old_m['nodes'], new_m['nodes']))

    req_names = contract.get('requireMaterialNames')
    if isinstance(req_names, list):
        want = req_names
    elif req_names or opts.require_material_names:
        want = old_m['materialNames']
    elif policy == 'animated':
        # animated replacements must keep material names exactly by default;
        # no opt-in flag may relax this (topology opt-in stays rig/topology only)
        want = old_m['materialNames']
    else:
        want = None
    if want is not None:
        if new_m['materialNames'] != want:
            errs.append('material names differ from required: %r vs %r'
                        % (new_m['materialNames'], want))
    elif old_m['materialNames'] != new_m['materialNames']:
        warns.append('material names reordered/renamed: %r -> %r'
                     % (old_m['materialNames'], new_m['materialNames']))

    if old_m['textures'] != new_m['textures']:
        warns.append('texture count changed %d -> %d' % (old_m['textures'], new_m['textures']))
    old_uris = [i['uri'] for i in old_m['images'] if i['uri']]
    new_uris = [i['uri'] for i in new_m['images'] if i['uri']]
    if old_uris != new_uris:
        all_embedded = all(
            (i['uri'] is None or str(i['uri']).startswith('data:'))
            and (i['bytes'] or 0) > 0 for i in new_m['images'])
        if (opts.allow_embedded_textures or contract.get('allowEmbeddedTextures')) \
                and all_embedded and len(new_m['images']) >= len(old_m['images']):
            warns.append('texture uri set changed to fully embedded, non-empty images '
                         '(authorized external->embedded conversion)')
        else:
            errs.append('external texture uri set changed: %r -> %r' % (old_uris, new_uris))
    if new_m['uvMissing']:
        errs.append('new model has textured primitives without TEXCOORD_0 UVs')

    # --- topology ----------------------------------------------------------
    tri_delta = new_m['triangles'] - old_m['triangles']
    vert_delta = new_m['vertices'] - old_m['vertices']
    if policy == 'animated':
        if tri_delta or vert_delta:
            msg = 'animated replacement changed topology: tris %+d, verts %+d' \
                % (tri_delta, vert_delta)
            if opts.allow_animated_topology_change or \
                    contract.get('allowAnimatedTopologyChange'):
                warns.append(msg + ' (authorized animated redesign opt-in; rig/node/'
                               'material-name and animation contract still enforced)')
            else:
                errs.append(msg)
    elif tri_delta or vert_delta:
        msg = 'static replacement changed topology: tris %+d, verts %+d' % (tri_delta, vert_delta)
        if opts.allow_topology_change or contract.get('allowTopologyChange'):
            warns.append(msg + ' (allowed by flag)')
        else:
            errs.append(msg)

    # --- rig / animation ----------------------------------------------------
    if skinned or policy == 'animated':
        if old_m['skins'] != new_m['skins']:
            errs.append('skin count changed %d -> %d'
                        % (old_m['skins'], new_m['skins']))
        ob_s, nb_s = old_m.get('binds', []), new_m.get('binds', [])
        if len(ob_s) == len(nb_s):
            for si, (osk, nsk) in enumerate(zip(ob_s, nb_s)):
                if osk['joints'] != nsk['joints']:
                    errs.append('skin %d joint names/order differ: %r vs %r'
                                % (si, osk['joints'], nsk['joints']))
                if not all(_trs_equal(a, b) for a, b in
                           zip(osk['rest'], nsk['rest'])) or \
                        len(osk['rest']) != len(nsk['rest']):
                    errs.append('skin %d joint rest transforms changed (bind pose '
                                'differs)' % si)
                if osk['children'] != nsk['children']:
                    errs.append('skin %d joint hierarchy changed (reparented '
                                'joints)' % si)
                bt, bn = osk['bind'], nsk['bind']
                if bt is None or bn is None:
                    errs.append('skin %d: inverseBindMatrices missing or '
                                'undecodable in %s'
                                % (si, 'old' if bt is None else 'new'))
                elif len(bt) != len(bn):
                    errs.append('skin %d: inverseBindMatrices count changed %d -> %d'
                                % (si, len(bt), len(bn)))
                else:
                    diff = next((i for i, (p, q) in enumerate(zip(bt, bn))
                                 if not _near(p, q, 1e-5)), None)
                    if diff is not None:
                        errs.append('skin %d: inverseBindMatrices changed at element '
                                    '%d (%r -> %r): bind pose differs; animated '
                                    'replacements must preserve skin bind matrices '
                                    'exactly (no opt-in relaxes this)'
                                    % (si, diff, bt[diff], bn[diff]))
        if old_m['joints'] != new_m['joints']:
            errs.append('rig joint names/order differ: %r vs %r'
                        % (old_m['joints'], new_m['joints']))
        if old_m['nodeNames'] != new_m['nodeNames']:
            errs.append('rig/node names differ (wrong rig or renamed bones)')
        if [c['name'] for c in old_m['clips']] != [c['name'] for c in new_m['clips']]:
            errs.append('animation clip names/order differ: %r vs %r'
                        % ([c['name'] for c in old_m['clips']],
                           [c['name'] for c in new_m['clips']]))
        else:
            for oc, nc in zip(old_m['clips'], new_m['clips']):
                if not _near(oc['duration'], nc['duration'], max(tol, 1e-3)):
                    errs.append('clip %r duration changed %.4f -> %.4f'
                                % (oc['name'], oc['duration'], nc['duration']))
                if oc['tracks'] != nc['tracks']:
                    errs.append('clip %r track structure changed (%d vs %d tracks)'
                                % (oc['name'], len(oc['tracks']), len(nc['tracks'])))

    # true root pivot/transform is always checked exactly, independently of
    # any bbox tolerance (added geometry may move the bbox center, not the root)
    if old_m.get('rootTransforms') != new_m.get('rootTransforms'):
        errs.append('root node transform/pivot changed: %r -> %r'
                    % (old_m.get('rootTransforms'), new_m.get('rootTransforms')))

    # --- bounds / pivot / units --------------------------------------------
    ob, nb = old_m['bounds'], new_m['bounds']
    if ob and nb:
        check_units(ob, nb, errs, warns)
        bounds_shift_ok = opts.allow_bounds_shift or contract.get('allowBoundsShift')
        for a in range(3):
            if not _near(ob['center'][a], nb['center'][a], tol):
                msg = 'pivot shifted: world bbox center %s -> %s (tol %g)' \
                    % (ob['center'], nb['center'], tol)
                if bounds_shift_ok:
                    warns.append(msg + ' (allowed by --allow-bounds-shift; root '
                                   'transform preserved)')
                else:
                    errs.append(msg)
                break
        for a in range(3):
            if not _near(ob['min'][a], nb['min'][a], tol):
                warns.append('world bbox min corner moved: %s -> %s'
                             % (ob['min'], nb['min']))
                break

    deltas = {
        'file_bytes': opts.new_size - opts.old_size,
        'triangles': tri_delta,
        'vertices': vert_delta,
        'materials': new_m['materials'] - old_m['materials'],
        'meshes': new_m['meshes'] - old_m['meshes'],
        'nodes': new_m['nodes'] - old_m['nodes'],
        'images': len(new_m['images']) - len(old_m['images']),
        'texture_bytes': sum(i['bytes'] or 0 for i in new_m['images'])
                         - sum(i['bytes'] or 0 for i in old_m['images']),
    }
    report = {'old': str(old_path), 'new': str(new_path), 'policy': policy,
              'errors': errs, 'warnings': warns, 'deltas': deltas,
              'old_stats': {k: old_m[k] for k in
                            ('nodes', 'meshes', 'materials', 'triangles', 'vertices',
                             'textures', 'animations', 'skins', 'bounds', 'joints',
                             'materialNames')},
              'new_stats': {k: new_m[k] for k in
                            ('nodes', 'meshes', 'materials', 'triangles', 'vertices',
                             'textures', 'animations', 'skins', 'bounds', 'joints',
                             'materialNames')},
              'old_file_bytes': opts.old_size, 'new_file_bytes': opts.new_size}
    return errs, warns, report


def load_model(path, texture_root):
    obj, bin_bytes, errs = parse_glb(path)
    warns = []
    if not errs:
        validate_gltf(obj, bin_bytes, str(Path(path).parent), texture_root, errs, warns)
    if errs:
        return {'errors': errs, 'warnings': warns,
                'nodes': 0, 'meshes': 0, 'materials': 0, 'materialNames': [],
                'textures': 0, 'images': [], 'animations': 0, 'skins': 0,
                'binds': [], 'joints': [], 'nodeNames': [], 'clips': [],
                'triangles': 0, 'vertices': 0, 'bounds': None, 'uvMissing': False}
    return extract_model(obj, bin_bytes, errs, warns)


def default_texture_root(path):
    p = Path(path).resolve()
    parts = p.parts
    if 'assets' in parts and 'models' in parts:
        i = len(parts) - 1 - parts[::-1].index('models')
        return str(Path(*parts[:i + 1]))
    return str(p.parent)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--old', help='original .glb')
    ap.add_argument('--new', help='replacement .glb')
    ap.add_argument('--old-dir', help='directory of originals (mirrored pair mode)')
    ap.add_argument('--new-dir', help='directory of replacements')
    ap.add_argument('--policy', choices=('auto', 'static', 'animated'), default='auto')
    ap.add_argument('--allow-topology-change', action='store_true',
                    help='static policy: permit mesh topology/material count changes')
    ap.add_argument('--allow-animated-topology-change', action='store_true',
                    help='animated policy: explicit opt-in for authorized rig redesign '
                    'topology changes (rig/node/material names and animation '
                    'contract remain mandatory)')
    ap.add_argument('--allow-embedded-textures', action='store_true',
                    help='permit external->embedded texture conversion when every '
                    'new image is embedded and non-empty')
    ap.add_argument('--allow-bounds-shift', action='store_true',
                    help='approved geometry redesign: allow world bbox center/min '
                    'shift as warning (root node transform still checked exactly)')
    ap.add_argument('--require-material-names', action='store_true',
                    help='require exact ordered material name match vs original')
    ap.add_argument('--contract', help='optional JSON contract file (see module docstring)')
    ap.add_argument('--texture-root', help='base dir for external texture uris '
                    '(default: assets/models root when detectable)')
    ap.add_argument('--tolerance', type=float, default=0.01,
                    help='world-unit tolerance for bounds/pivot/duration (default 0.01)')
    ap.add_argument('--quiet', action='store_true')
    args = ap.parse_args(argv)

    contract = {}
    if args.contract:
        try:
            contract = json.loads(Path(args.contract).read_text())
        except (OSError, ValueError) as exc:
            print('contract file error: %s' % exc, file=sys.stderr)
            return EXIT_USAGE

    pairs = []
    if bool(args.old) != bool(args.new):
        print('error: --old and --new must be given together', file=sys.stderr)
        return EXIT_USAGE
    if bool(args.old_dir) != bool(args.new_dir):
        print('error: --old-dir and --new-dir must be given together', file=sys.stderr)
        return EXIT_USAGE
    if args.old:
        pairs.append((args.old, args.new))
    elif args.old_dir:
        od, nd = Path(args.old_dir), Path(args.new_dir)
        if not od.is_dir() or not nd.is_dir():
            print('error: --old-dir/--new-dir must be directories', file=sys.stderr)
            return EXIT_USAGE
        old_rels = sorted(str(p.relative_to(od)) for p in od.rglob('*.glb'))
        new_rels = sorted(str(p.relative_to(nd)) for p in nd.rglob('*.glb'))
        missing = [r for r in old_rels if r not in new_rels]
        extra = [r for r in new_rels if r not in old_rels]
        if missing or extra:
            for r in missing:
                print('error: %s missing in new dir' % r, file=sys.stderr)
            for r in extra:
                print('error: %s unexpected in new dir' % r, file=sys.stderr)
            return EXIT_USAGE
        pairs = [(str(od / r), str(nd / r)) for r in old_rels]
    else:
        ap.print_help()
        return EXIT_USAGE

    report = {'ok': True, 'tool': 'rs_glb_contract_validate', 'version': 1,
              'policy': args.policy, 'models': [], 'errors': [], 'warnings': []}
    for old_path, new_path in pairs:
        ckey = Path(old_path).name
        cspec = contract.get('models', {}).get(ckey, {})
        policy = cspec.get('policy', args.policy)
        tr = args.texture_root or default_texture_root(old_path)
        try:
            old_m = load_model(old_path, tr)
        except GlbError as exc:
            report['ok'] = False
            report['errors'].append('%s: %s' % (old_path, exc))
            continue
        try:
            new_m = load_model(new_path, args.texture_root or default_texture_root(new_path))
        except GlbError as exc:
            report['ok'] = False
            report['errors'].append('%s: %s' % (new_path, exc))
            continue

        class _O:
            pass
        o = _O()
        o.tolerance = cspec.get('tolerance', args.tolerance)
        o.allow_topology_change = args.allow_topology_change
        o.allow_animated_topology_change = args.allow_animated_topology_change
        o.allow_embedded_textures = args.allow_embedded_textures
        o.allow_bounds_shift = args.allow_bounds_shift
        o.require_material_names = args.require_material_names
        o.old_size = Path(old_path).stat().st_size
        o.new_size = Path(new_path).stat().st_size
        errs, warns, rep = check_pair(old_path, new_path, old_m, new_m,
                                      policy, o, cspec)
        if rep is None:
            rep = {'old': old_path, 'new': new_path, 'policy': policy,
                   'errors': errs, 'warnings': warns, 'deltas': None}
        if errs:
            report['ok'] = False
        report['models'].append(rep)
        report['warnings'].extend('%s: %s' % (ckey, w) for w in warns)
        report['errors'].extend('%s: %s' % (ckey, e) for e in errs)

    print(json.dumps(report, indent=1))
    if not args.quiet:
        n_err = sum(len(m['errors']) for m in report['models']) + len(report['errors'])
        n_warn = sum(len(m['warnings']) for m in report['models']) + len(report['warnings'])
        print('contract %s: %d model pair(s), %d error(s), %d warning(s)'
              % ('PASS' if report['ok'] else 'FAIL', len(pairs), n_err, n_warn),
              file=sys.stderr)
    return EXIT_OK if report['ok'] else EXIT_CONTRACT


if __name__ == '__main__':
    sys.exit(main())

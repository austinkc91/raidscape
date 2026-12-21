#!/usr/bin/env python3
"""Home-grown 2D icon painter engine for Raidscape (pure numpy + stdlib, no PIL).

Paints icons as alpha-composited, antialiased vector shapes in a 24x24 design
space (matching the original inline-SVG icon viewBox) and downsamples them
into RGBA cells for the hand-painted icon atlas. Every stroke, gradient,
glow, highlight, shadow and facet is authored from scratch here.
"""
import math
import struct
import zlib
import numpy as np

INK = '#241509'
INK2 = '#3a2110'


def hexrgb(h):
    h = h.lstrip('#')
    if len(h) == 3:
        h = ''.join(c * 2 for c in h)
    return np.array([int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)], np.float32) / 255.0


def write_png_rgba(path, arr):
    """Write an (H, W, 4) uint8 RGBA array as a PNG file (no dependencies)."""
    arr = np.clip(arr, 0, 255).astype(np.uint8)
    h, w = arr.shape[0], arr.shape[1]
    raw = b''.join(b'\x00' + arr[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)

    ihdr = struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)
    png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(raw, 9))
           + chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(png)


class Canvas:
    """Premultiplied RGBA canvas addressed in 24x24 design units."""

    def __init__(self, size=256, world=24.0):
        self.W = size
        self.world = world
        self.scale = size / world
        g = (np.arange(size, dtype=np.float32) + 0.5) * (world / size)
        self.XX, self.YY = np.meshgrid(g, g)
        self.rgb = np.zeros((size, size, 3), np.float32)
        self.a = np.zeros((size, size), np.float32)

    # ------------------------------------------------------------ compositing
    def over(self, mask, color, alpha=1.0):
        if isinstance(color, str):
            col = hexrgb(color)
        else:
            col = np.asarray(color, np.float32)
        a = np.clip(mask * alpha, 0.0, 1.0)
        if col.ndim == 1:
            self.rgb = col[None, None, :] * a[:, :, None] + self.rgb * (1.0 - a[:, :, None])
        else:
            self.rgb = col * a[:, :, None] + self.rgb * (1.0 - a[:, :, None])
        self.a = np.clip(a + self.a * (1.0 - a), 0.0, 1.0)

    def add(self, mask, color, strength=1.0):
        """Screen-blend additive light (glows, embers, rune bloom)."""
        if isinstance(color, str):
            col = hexrgb(color)
        else:
            col = np.asarray(color, np.float32)
        a = np.clip(mask * strength, 0.0, 1.0)
        self.rgb = self.rgb + col[None, None, :] * a[:, :, None] * (1.0 - self.rgb)
        self.a = np.clip(self.a + a * (1.0 - self.a), 0.0, 1.0)

    # ------------------------------------------------------------ shape masks
    def disc(self, cx, cy, r):
        d = np.sqrt((self.XX - cx) ** 2 + (self.YY - cy) ** 2) - r
        return np.clip(0.5 - d * self.scale, 0.0, 1.0)

    def ring(self, cx, cy, r, w):
        d = np.abs(np.sqrt((self.XX - cx) ** 2 + (self.YY - cy) ** 2) - r) - w * 0.5
        return np.clip(0.5 - d * self.scale, 0.0, 1.0)

    def ellipse(self, cx, cy, rx, ry):
        dx = self.XX - cx
        dy = self.YY - cy
        u = dx / rx
        v = dy / ry
        q = np.sqrt(u * u + v * v)
        gx = dx / (rx * rx)
        gy = dy / (ry * ry)
        gm = np.sqrt(gx * gx + gy * gy) / np.maximum(q, 1e-4)
        d = (q - 1.0) / np.maximum(gm, 1e-4)
        return np.clip(0.5 - d * self.scale, 0.0, 1.0)

    def rrect(self, cx, cy, w, h, r, ang=0.0):
        c, s = math.cos(ang), math.sin(ang)
        dx = self.XX - cx
        dy = self.YY - cy
        lx = dx * c + dy * s
        ly = -dx * s + dy * c
        qx = np.abs(lx) - (w * 0.5 - r)
        qy = np.abs(ly) - (h * 0.5 - r)
        outside = np.sqrt(np.maximum(qx, 0.0) ** 2 + np.maximum(qy, 0.0) ** 2)
        inside = np.minimum(np.maximum(qx, qy), 0.0)
        d = outside + inside - r
        return np.clip(0.5 - d * self.scale, 0.0, 1.0)

    def capsule(self, x0, y0, x1, y1, r0, r1=None):
        if r1 is None:
            r1 = r0
        ax = x1 - x0
        ay = y1 - y0
        L2 = ax * ax + ay * ay
        if L2 < 1e-9:
            d = np.sqrt((self.XX - x0) ** 2 + (self.YY - y0) ** 2) - r0
        else:
            t = np.clip(((self.XX - x0) * ax + (self.YY - y0) * ay) / L2, 0.0, 1.0)
            px = x0 + t * ax
            py = y0 + t * ay
            d = np.sqrt((self.XX - px) ** 2 + (self.YY - py) ** 2) - (r0 + (r1 - r0) * t)
        return np.clip(0.5 - d * self.scale, 0.0, 1.0)

    def poly(self, pts, holes=None):
        """Even-odd filled polygon (0/1 mask; AA comes from supersampling)."""
        rings = [np.asarray(pts, np.float32)]
        if holes:
            for hpts in holes:
                rings.append(np.asarray(hpts, np.float32))
        inside = np.zeros((self.W, self.W), bool)
        for pts in rings:
            n = len(pts)
            for i in range(n):
                j = (i + 1) % n
                xi, yi = pts[i][0], pts[i][1]
                xj, yj = pts[j][0], pts[j][1]
                if yi == yj:
                    continue
                cond = (yi < self.YY) != (yj < self.YY)
                t = (self.YY - yi) / (yj - yi)
                xc = xi + t * (xj - xi)
                inside ^= cond & (self.XX < xc)
        return inside.astype(np.float32)

    def soft(self, cx, cy, r, power=1.0):
        d = np.sqrt((self.XX - cx) ** 2 + (self.YY - cy) ** 2) / r
        return np.clip(1.0 - d, 0.0, 1.0) ** power

    def soft_ellipse(self, cx, cy, rx, ry, power=1.0):
        q = np.sqrt(((self.XX - cx) / rx) ** 2 + ((self.YY - cy) / ry) ** 2)
        return np.clip(1.0 - q, 0.0, 1.0) ** power

    # ------------------------------------------------------------ fills
    def grad(self, stops, p0, p1):
        dx = p1[0] - p0[0]
        dy = p1[1] - p0[1]
        L2 = dx * dx + dy * dy
        t = np.clip(((self.XX - p0[0]) * dx + (self.YY - p0[1]) * dy) / max(L2, 1e-6), 0.0, 1.0)
        ts = [float(s[0]) for s in stops]
        cols = [hexrgb(s[1]) if isinstance(s[1], str) else np.asarray(s[1], np.float32) for s in stops]
        out = np.zeros((self.W, self.W, 3), np.float32)
        for k in range(len(stops) - 1):
            t0, t1 = ts[k], ts[k + 1]
            f = np.clip((t - t0) / max(t1 - t0, 1e-6), 0.0, 1.0)
            sel = (t >= t0)
            out[sel] = cols[k][None, :] * (1.0 - f[sel][:, None]) + cols[k + 1][None, :] * f[sel][:, None]
        out[t < ts[0]] = cols[0][None, :]
        if len(stops) >= 1:
            out[t >= ts[-1]] = cols[-1][None, :]
        return out

    def rgrad(self, cx, cy, r, stops, fx=None, fy=None):
        """Radial gradient; focal point offset from the centre gives sphere shading."""
        if fx is None:
            fx = cx - r * 0.30
        if fy is None:
            fy = cy - r * 0.34
        d = np.sqrt((self.XX - fx) ** 2 + (self.YY - fy) ** 2) / r
        t = np.clip(d, 0.0, 1.0)
        ts = [float(s[0]) for s in stops]
        cols = [hexrgb(s[1]) if isinstance(s[1], str) else np.asarray(s[1], np.float32) for s in stops]
        out = np.zeros((self.W, self.W, 3), np.float32)
        for k in range(len(stops) - 1):
            t0, t1 = ts[k], ts[k + 1]
            f = np.clip((t - t0) / max(t1 - t0, 1e-6), 0.0, 1.0)
            sel = (t >= t0) & (t <= t1)
            out[sel] = cols[k][None, :] * (1.0 - f[sel][:, None]) + cols[k + 1][None, :] * f[sel][:, None]
        if len(stops) >= 1:
            out[t > ts[-1]] = cols[-1][None, :]
        return out

    def grad_n(self, stops, nx, ny, cx, cy, r):
        """Linear gradient along arbitrary normal (nx, ny) over a radius r."""
        n = math.hypot(nx, ny) or 1.0
        dx, dy = nx / n, ny / n
        t = np.clip(((self.XX - cx) * dx + (self.YY - cy) * dy) / (2.0 * r) + 0.5, 0.0, 1.0)
        ts = [float(s[0]) for s in stops]
        cols = [hexrgb(s[1]) if isinstance(s[1], str) else np.asarray(s[1], np.float32) for s in stops]
        out = np.zeros((self.W, self.W, 3), np.float32)
        for k in range(len(stops) - 1):
            t0, t1 = ts[k], ts[k + 1]
            f = np.clip((t - t0) / max(t1 - t0, 1e-6), 0.0, 1.0)
            sel = (t >= t0) & (t <= t1)
            out[sel] = cols[k][None, :] * (1.0 - f[sel][:, None]) + cols[k + 1][None, :] * f[sel][:, None]
        if len(stops) >= 1:
            out[t > ts[-1]] = cols[-1][None, :]
        return out

    # ------------------------------------------------------------ detail ops
    def hl(self, mask, cx, cy, r, color='#ffffff', alpha=0.6, power=1.5, ry=None):
        sy = ry if ry is not None else r
        self.over(mask * self.soft_ellipse(cx, cy, r, sy, power), color, alpha)

    def sh(self, mask, cx, cy, r, color='#080502', alpha=0.35, power=1.4, ry=None):
        sy = ry if ry is not None else r
        self.over(mask * self.soft_ellipse(cx, cy, r, sy, power), color, alpha)

    def glow(self, cx, cy, r, color, alpha=0.4, power=1.8, mask=None):
        m = self.soft(cx, cy, r, power)
        if mask is not None:
            m = m * mask
        self.add(m, color, alpha)

    def stroke(self, pts, w, color, alpha=1.0, closed=False):
        mask = None
        n = len(pts)
        r = w * 0.5
        steps = range(n) if closed else range(n - 1)
        for i in steps:
            a = pts[i]
            b = pts[(i + 1) % n]
            m = self.capsule(a[0], a[1], b[0], b[1], r, r)
            mask = m if mask is None else np.maximum(mask, m)
        self.over(mask, color, alpha)

    def ink_poly(self, pts, w=0.46, color=INK, alpha=0.92, closed=True):
        self.stroke(pts, w, color, alpha, closed)

    def ink_disc(self, cx, cy, r, w=0.46, color=INK, alpha=0.92):
        self.over(self.disc(cx, cy, r + w * 0.5), color, alpha)

    def ink_ring(self, cx, cy, r, w, ow=0.36, color=INK, alpha=0.92):
        self.over(self.ring(cx, cy, r, w + ow * 2), color, alpha)

    def ink_ellipse(self, cx, cy, rx, ry, w=0.46, color=INK, alpha=0.92):
        self.over(self.ellipse(cx, cy, rx + w * 0.5, ry + w * 0.5), color, alpha)

    def ink_rrect(self, cx, cy, w, h, r, ang=0.0, ow=0.44, color=INK, alpha=0.92):
        self.over(self.rrect(cx, cy, w + ow, h + ow, r + ow * 0.5, ang), color, alpha)

    def ink_capsule(self, x0, y0, x1, y1, r, w=0.46, color=INK, alpha=0.92):
        self.over(self.capsule(x0, y0, x1, y1, r + w * 0.5, r + w * 0.5), color, alpha)

    # ------------------------------------------------------------ output
    def finish(self, out_size, ss=2):
        W = self.W
        rgb = self.rgb.reshape(out_size, ss, out_size, ss, 3).mean(axis=(1, 3))
        a = self.a.reshape(out_size, ss, out_size, ss).mean(axis=(1, 3))
        sa = np.maximum(a, 1e-5)
        straight = rgb / sa[:, :, None]
        out = np.zeros((out_size, out_size, 4), np.float32)
        out[:, :, :3] = np.clip(straight, 0.0, 1.0) * 255.0
        out[:, :, 3] = np.clip(a, 0.0, 1.0) * 255.0
        return out.astype(np.uint8)


def rotpt(cx, cy, ang, u, v):
    c, s = math.cos(ang), math.sin(ang)
    return (cx + u * c - v * s, cy + u * s + v * c)


def rotpts(cx, cy, ang, pts):
    return [rotpt(cx, cy, ang, u, v) for (u, v) in pts]


def catmull(pts, n=6):
    """Smooth Catmull-Rom curve through control points (returns sampled polyline)."""
    pts = list(pts)
    if len(pts) < 3:
        return pts
    out = []
    P = [pts[0]] + pts + [pts[-1]]
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for k in range(n):
            t = k / n
            t2 = t * t
            t3 = t2 * t
            x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3)
            y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
            out.append((x, y))
    out.append(pts[-1])
    return out

// Raidscape — real 3D Three.js scene with a 3/4 camera and low-poly biome terrain.
// The WebGL canvas (#scene3d) sits beneath the transparent 2D overlay canvas
// (#game), which draws screen-space HUD/overlay feedback (hitsplats, floating
// text, health plates, loot labels, sticks, damage flash) projected from the
// 3D camera. All game logic (world coordinates, collision, combat, loot, UI)
// stays untouched: this module renders it in 3D using simple stand-ins.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U || {};
  const THREE = window.THREE;
  const PI = Math.PI;
  const TAU = Math.PI * 2;

  // Camera rig: angled 3/4 overhead perspective. BASE_DIST is tuned to the
  // rebalanced world scale (hero 70 px tall, town walls ~230 px): the visible
  // ground band at the look-at target is ~840 world px, so the adventurer reads
  // about 1/12 of the viewport height like an OSRS character on landscape
  // phones. Zooming changes the rig distance (world px).
  const PITCH = 54 * Math.PI / 180;
  const FOV = 40;
  const BASE_DIST = 640;
  const PLAYER_H = 70;    // head top of the GLB hero (world px, rebalanced)
  // Home-grown hero GLB is authored 168 px tall; uniform root scale brings it
  // (and the hand-built fallback rig) down to PLAYER_H so it fits doorways and
  // stands naturally inside the town/world props.
  const HERO_AUTHORED_H = 168;
  const HERO_SCALE = PLAYER_H / HERO_AUTHORED_H;
  // Enemy GLB/fallback rigs are authored at the old human scale; uniform
  // ENEMY_SCALE brings humanoids down to ~56-76 px and bosses to 74-171 px so
  // they stay imposing while matching the adventurer.
  const ENEMY_SCALE = 0.6;
  const WATER_Y = -14;
  const CELL = 120;
  const ROAD_CELL = 240;
  const CHUNK = 3000;

  // ---------------------------------------------------------------- fallback
  // If WebGL / THREE is unavailable the module exposes a no-op stub and the
  // game falls back to the legacy 2D renderer.
  function stub() {
    const out = { x: 0, y: 0, ok: false, feetY: 0, headY: 0, topY: 0, radius: 0, w: 44 };
    const api = {
      ready: false,
      _w: 1280, _h: 800,
      init: function () {},
      resize: function () {},
      setWorld: function () {},
      syncCamera: function () {},
      render: function () {},
      zoomBy: function () { return 1; },
      screenToWorld: function () { return null; },
      spawnFx: function () {},
      flashLight: function () {},
      _updateFxParticles: function () {},
      screenAt: function () { out.ok = false; out.x = 0; out.y = 0; return out; },
      project: function () { out.ok = false; out.x = 0; out.y = 0; return out; },
      playerScreen: function () { return out; },
      enemyScreen: function () { return out; },
      containerScreen: function () { return out; },
      zoneScreen: function () { return out; },
      pixelScale: function () { return 1; },
      terrainY: function () { return 0; },
      heightLoose: function () { return 0; }
    };
    return api;
  }
  if (!THREE) {
    RS.Scene3D = stub();
    RS.ModelLibrary = {
      available: false,
      assets: {},
      propModels: {},
      register: function () {},
      load: function (id, cb) {
        const rec = { id: id, status: 'error', error: 'THREE unavailable', callbacks: [] };
        if (cb) cb(rec);
        return rec;
      },
      get: function () { return null; },
      isReady: function () { return false; },
      preload: function (ids, cb) { if (cb) cb([]); },
      createRig: function () { return null; },
      materialsFor: function () { return null; },
      swayMaterials: function () { return null; },
      fadeMaterials: function () { return null; },
      ensureFlex: function () {}
    };
    return;
  }

  // Physically-correct linear colour workflow. Authored sRGB palette hexes are
  // converted to linear on ingest, lit in linear space, and encoded back to
  // sRGB by the renderer (outputEncoding = sRGBEncoding). With the legacy
  // pipeline the authored hex values were treated as linear and then gamma-
  // encoded on output, which is what produced the pale, chalky, washed-out
  // look. Linear workflow keeps the OSRS palette rich, saturated and sunlit.
  if (THREE.ColorManagement) THREE.ColorManagement.legacyMode = false;

  // ================================================================ helpers
  const _white = new THREE.Color(1, 1, 1);
  const _col = new THREE.Color();
  const _tmpCol = new THREE.Color();
  const _mat4 = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _scl = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _quat2 = new THREE.Quaternion();
  const _fxQ = new THREE.Quaternion();
  const _fxQZ = new THREE.Quaternion();
  const _eul = new THREE.Euler();
  const _Y = new THREE.Vector3(0, 1, 0);
  const _X = new THREE.Vector3(1, 0, 0);
  const _Z = new THREE.Vector3(0, 0, 1);
  const _DOWN = new THREE.Vector3(0, -1, 0);
  // Scratch vectors/quaternions for the articulated player rig animation.
  const _pv1 = new THREE.Vector3();
  const _pv2 = new THREE.Vector3();
  const _pv3 = new THREE.Vector3();
  const _pv4 = new THREE.Vector3();
  const _pv5 = new THREE.Vector3();
  const _pv6 = new THREE.Vector3();
  const _pq1 = new THREE.Quaternion();
  const _pq2 = new THREE.Quaternion();
  const _pq3 = new THREE.Quaternion();
  const _pq4 = new THREE.Quaternion();
  const _pq5 = new THREE.Quaternion();
  const _pe1 = new THREE.Euler();
  const _pe2 = new THREE.Euler();
  const _pe3 = new THREE.Euler();
  const _cullFrustum = new THREE.Frustum();
  const _cullBox = new THREE.Box3();

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smoothstep(t) { return t * t * (3 - 2 * t); }
  function hash(x, y, seed) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  // Smooth bilinear value noise on an integer lattice.
  function noise(x, y, scale, seed) {
    const fx = x / scale, fy = y / scale;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed);
    const c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed);
    const top = a + (b - a) * sx;
    const bot = c + (d - c) * sx;
    return top + (bot - top) * sy;
  }

  function hexToColor(hex, target) {
    if (hex && hex.charAt(0) === '#') target.setStyle(hex);
    else target.setRGB(1, 1, 1);
    return target;
  }

  // ---- hand-painted texture atlas + tile classification -------------------
  // 16 procedural tiles packed in a 4x4 atlas. Every merged geometry carries
  // a per-vertex UV (world-pixel units, one repeat per UV_TILE px) and an
  // `aTile` index selecting its atlas cell. A single shared MeshStandardMaterial
  // samples albedo, bump and roughness through the atlas, giving surfaces a
  // hand-painted, sunlit OSRS texture while vertex colours keep the biome
  // palette vivid.
  const TILE = {
    grass: 0, dirt: 1, cobble: 2, bark: 3, timber: 4, plaster: 5, thatch: 6, slate: 7,
    stone: 8, metal: 9, moss: 10, foliage: 11, mud: 12, cloth: 13, paint: 14, sand: 15
  };
  const TILE_NAMES = ['grass', 'dirt', 'cobble', 'bark', 'timber', 'plaster', 'thatch', 'slate',
    'stone', 'metal', 'moss', 'foliage', 'mud', 'cloth', 'paint', 'sand'];
  const UV_TILE = 128;
  let _tileDefault = TILE.stone;

  function tileIndex(v) {
    if (v === undefined || v === null) return -1;
    if (typeof v === 'number') { const n = v | 0; return (n >= 0 && n < 16) ? n : -1; }
    if (typeof v === 'string') {
      const byName = TILE_NAMES.indexOf(v);
      if (byName >= 0) return byName;
      const n = parseInt(v, 10);
      if (!isNaN(n) && n >= 0 && n < 16) return n;
    }
    return -1;
  }

  function withTileDefault(tile, fn) {
    const idx = tileIndex(tile);
    const prev = _tileDefault;
    if (idx >= 0) _tileDefault = idx;
    try { return fn(); } finally { _tileDefault = prev; }
  }

  function hexRgb01(hex) {
    if (typeof hex !== 'string' || hex.charAt(0) !== '#') return null;
    let s = hex.slice(1);
    if (s.length === 3) s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
    if (s.length !== 6) return null;
    const n = parseInt(s, 16);
    if (isNaN(n)) return null;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function rgbToHsl(r, g, b) {
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) * 0.5;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
    return [h, s, l];
  }

  // Heuristic tile picker for a vertex colour in a builder context (`fb` is the
  // builder's default tile). Explicit tile tags always win.
  function classifyTile(hex, fb) {
    const rgb = hexRgb01(hex);
    if (!rgb) return fb;
    const r = rgb[0], g = rgb[1], b = rgb[2];
    const hsl = rgbToHsl(r, g, b);
    const h = hsl[0], s = hsl[1], l = hsl[2];
    if (l < 0.18) return TILE.paint;
    if (r > 0.86 && g > 0.86 && b > 0.86) {
      return (fb === TILE.metal || fb === TILE.stone || fb === TILE.timber) ? TILE.metal : TILE.paint;
    }
    if (fb === TILE.slate) return TILE.slate;

    if (fb === TILE.stone) {
      if (s > 0.20 && h >= 70 && h < 180) return TILE.moss;
      if (s > 0.18 && h >= 175 && h < 275) {
        if (l > 0.62 && s > 0.45) return TILE.paint;
        if (h < 235 && s > 0.30 && l < 0.72) return TILE.slate;
        if (l < 0.38) return TILE.metal;
        return TILE.stone;
      }
      if (s > 0.30 && h >= 275) return TILE.paint;
      if (s > 0.72 && h >= 32 && h < 70 && l > 0.40) return TILE.metal;
      if (s > 0.40 && h >= 36 && h < 70 && l <= 0.72) return TILE.metal;
      if (h < 20 || h >= 340) {
        if (l > 0.75) return TILE.paint;
        if (s > 0.4) return TILE.cloth;
        return TILE.stone;
      }
      if (s > 0.55 && h >= 18 && h < 36 && l > 0.45) return TILE.paint;
      if (s > 0.40 && h >= 8 && h < 46 && l <= 0.68) return TILE.timber;
      if (s > 0.30 && h >= 46 && h < 80 && l <= 0.72) return TILE.paint;
      if (s <= 0.20) return l < 0.28 ? TILE.metal : TILE.stone;
      return TILE.stone;
    }

    if (fb === TILE.plaster) {
      if (s > 0.20 && h >= 70 && h < 180) return TILE.moss;
      if (h >= 175 && h < 275 && s > 0.15) return TILE.paint;
      if (s > 0.72 && h >= 32 && h < 70 && l > 0.40) return TILE.metal;
      if (h < 20 || h >= 340) {
        if (l > 0.75) return TILE.paint;
        if (s > 0.45) return TILE.cloth;
        return l > 0.5 ? TILE.plaster : TILE.stone;
      }
      if (s > 0.55 && h >= 18 && h < 36 && l > 0.45) return TILE.paint;
      if (s > 0.30 && h >= 8 && h < 52 && l <= 0.68) return TILE.timber;
      if (s <= 0.22) return l < 0.32 ? TILE.metal : TILE.stone;
      return TILE.plaster;
    }

    if (fb === TILE.timber) {
      if (s > 0.18 && h >= 70 && h < 180) return TILE.moss;
      if (s > 0.18 && h >= 175 && h < 275) return (l > 0.62 && s > 0.45) ? TILE.paint : (l < 0.38 ? TILE.slate : TILE.paint);
      if (s > 0.72 && h >= 32 && h < 70 && l > 0.40) return TILE.metal;
      if (h < 20 || h >= 340) return l > 0.75 ? TILE.paint : TILE.cloth;
      if (s > 0.55 && h >= 18 && h < 36 && l > 0.45) return TILE.paint;
      if (s > 0.30 && h >= 8 && h < 55 && l <= 0.72) return TILE.timber;
      if (s <= 0.22) return l < 0.30 ? TILE.metal : (l > 0.32 ? TILE.stone : TILE.timber);
      if (h >= 30 && h < 80 && l > 0.72) return TILE.paint;
      return TILE.timber;
    }

    if (fb === TILE.thatch) {
      if (s > 0.55 && h >= 18 && h < 36 && l > 0.45) return TILE.paint;
      if (s > 0.30 && h >= 8 && h < 46 && l <= 0.52) return TILE.timber;
      if (s <= 0.22) return l < 0.30 ? TILE.metal : TILE.stone;
      return TILE.thatch;
    }

    if (fb === TILE.foliage) {
      if (s > 0.16 && h >= 55 && h < 180) return TILE.foliage;
      if (l >= 0.72) return TILE.paint;
      if (h >= 8 && h < 62 && l <= 0.72 && l >= 0.18 && s > 0.08) return TILE.bark;
      if (s > 0.30) return TILE.paint;
      if (s <= 0.16) return l > 0.35 ? TILE.stone : TILE.paint;
      return TILE.paint;
    }

    if (fb === TILE.bark) {
      if (s > 0.16 && h >= 60 && h < 180) return TILE.foliage;
      if (h >= 8 && h < 62 && s > 0.08 && l <= 0.74) return TILE.bark;
      if (l >= 0.72) return TILE.paint;
      return s > 0.25 ? TILE.paint : TILE.bark;
    }

    if (fb === TILE.cloth) {
      if (h >= 16 && h < 50 && l >= 0.60 && s >= 0.28 && s <= 0.72) return TILE.paint;
      if (s > 0.65 && l > 0.55 && h >= 16 && h < 70) return TILE.paint;
      if (s > 0.25 && h >= 70 && h < 180) return l > 0.35 ? TILE.paint : TILE.cloth;
      if (s > 0.20 && h >= 175 && h < 275) return (l > 0.60 && s > 0.55) ? TILE.paint : TILE.cloth;
      if (s > 0.20 && h >= 275) return l > 0.80 ? TILE.paint : TILE.cloth;
      if (h < 18 || h >= 340) return l > 0.75 ? TILE.paint : TILE.cloth;
      if (h >= 18 && h < 36 && s > 0.55 && l > 0.5) return TILE.paint;
      if (s > 0.72 && h >= 32 && h < 70 && l > 0.40) return TILE.metal;
      if (h >= 8 && h < 55 && l <= 0.68) return TILE.cloth;
      if (s <= 0.13 && l < 0.68) return TILE.metal;
      return TILE.cloth;
    }

    if (fb === TILE.metal) {
      if (s > 0.30 && h >= 8 && h < 55 && l <= 0.68) return TILE.timber;
      if (s <= 0.30) return TILE.metal;
      if (s > 0.60 && h >= 30 && h < 60 && l > 0.35 && l < 0.90) return TILE.metal;
      if (h >= 15 && h < 30) return TILE.paint;
      return TILE.paint;
    }

    return fb;
  }

  function resolveTile(hex, explicit, fb) {
    const idx = tileIndex(explicit);
    if (idx >= 0) return idx;
    const fbIdx = tileIndex(fb) >= 0 ? tileIndex(fb) : _tileDefault;
    return classifyTile(hex, fbIdx);
  }

  // ---- part / merge helpers (r149 UMD has no BufferGeometryUtils) ---------
  // Build a textured vertex-coloured geometry by merging transformed primitives.
  // `part(geo, color, x, y, z, rx, ry, rz, sx, sy, sz, tile)`; the optional 12th
  // argument pins an atlas tile name/number instead of using the heuristic.
  function part(geo, color, x, y, z, rx, ry, rz, sx, sy, sz, tile) {
    return {
      geo: geo, color: color,
      x: x || 0, y: y || 0, z: z || 0,
      rx: rx || 0, ry: ry || 0, rz: rz || 0,
      sx: sx === undefined ? 1 : sx,
      sy: sy === undefined ? 1 : sy,
      sz: sz === undefined ? 1 : sz,
      tile: tile === undefined ? null : tile
    };
  }

  function tilePart(geo, color, tile, x, y, z, rx, ry, rz, sx, sy, sz) {
    return part(geo, color, x || 0, y || 0, z || 0, rx || 0, ry || 0, rz || 0, sx, sy, sz, tile);
  }

  // Pin the atlas tile for every part whose colour appears in `colors` and
  // has no explicit tile yet. Used to override the heuristic for roof tiles,
  // glass, cloth awnings, iron fittings and similar accents.
  function tileColors(parts, colors, tile) {
    const idx = tileIndex(tile);
    if (idx < 0) return parts;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.tile === null && colors.indexOf(p.color) >= 0) p.tile = idx;
    }
    return parts;
  }

  function partExtents(posAttr) {
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const cnt = posAttr.count;
    for (let i = 0; i < cnt; i++) {
      const x = posAttr.getX(i), y = posAttr.getY(i), z = posAttr.getZ(i);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    return { minX: minX, minY: minY, minZ: minZ, maxX: maxX, maxY: maxY, maxZ: maxZ, w: maxX - minX, h: maxY - minY, d: maxZ - minZ };
  }

  // Per-vertex UVs for a merged part: UVs are in world-pixel units, one
  // texture repeat per UV_TILE px. Box / polyhedron faces pick a dominant-axis
  // projection with grain (v) aligned to the longer in-plane extent.
  function fillUVs(g, srcType, p, offU, offV) {
    const posAttr = g.attributes.position;
    const nrmAttr = g.attributes.normal;
    const cnt = posAttr.count;
    const uvArr = new Float32Array(cnt * 2);
    const ext = partExtents(posAttr);
    const ax = Math.abs(p.sx), ay = Math.abs(p.sy), az = Math.abs(p.sz);
    const bw = ext.w * ax, bh = ext.h * ay, bd = ext.d * az;
    const srcUv = g.attributes.uv;
    let mode = 'project';
    if (srcType === 'BoxGeometry') mode = 'box';
    else if (srcType === 'CylinderGeometry' || srcType === 'ConeGeometry') mode = 'cyl';
    else if (srcType === 'SphereGeometry') mode = 'sphere';
    else if (srcType === 'TorusGeometry') mode = 'torus';
    else if (srcType === 'PlaneGeometry' || srcType === 'CircleGeometry' || srcType === 'RingGeometry') mode = 'plane';
    else if (srcType === 'ExtrudeGeometry' || srcType === 'ExtrudeBufferGeometry') mode = 'extrude';
    else if (srcType === 'IcosahedronGeometry' || srcType === 'OctahedronGeometry' || srcType === 'DodecahedronGeometry' ||
             srcType === 'PolyhedronGeometry' || srcType === 'TetrahedronGeometry') mode = 'poly';
    else if (srcUv) mode = 'uv';

    if (mode === 'box' && nrmAttr) {
      for (let i = 0; i < cnt; i++) {
        const nx = nrmAttr.getX(i), ny = nrmAttr.getY(i), nz = nrmAttr.getZ(i);
        const x = posAttr.getX(i) * ax, y = posAttr.getY(i) * ay, z = posAttr.getZ(i) * az;
        const anx = Math.abs(nx), any = Math.abs(ny), anz = Math.abs(nz);
        let u, v;
        if (anz >= any && anz >= anx) {
          if (bh >= bw) { u = x / UV_TILE + offU; v = y / UV_TILE + offV; }
          else { u = y / UV_TILE + offU; v = x / UV_TILE + offV; }
        } else if (any >= anx) {
          if (bd >= bw) { u = x / UV_TILE + offU; v = z / UV_TILE + offV; }
          else { u = z / UV_TILE + offU; v = x / UV_TILE + offV; }
        } else {
          if (bd >= bh) { u = z / UV_TILE + offU; v = y / UV_TILE + offV; }
          else { u = y / UV_TILE + offU; v = z / UV_TILE + offV; }
        }
        uvArr[i * 2] = u; uvArr[i * 2 + 1] = v;
      }
    } else if (mode === 'poly') {
      const nTri = Math.floor(cnt / 3);
      for (let tr = 0; tr < nTri; tr++) {
        const i = tr * 3;
        const x0 = posAttr.getX(i) * ax, y0 = posAttr.getY(i) * ay, z0 = posAttr.getZ(i) * az;
        const x1 = posAttr.getX(i + 1) * ax, y1 = posAttr.getY(i + 1) * ay, z1 = posAttr.getZ(i + 1) * az;
        const x2 = posAttr.getX(i + 2) * ax, y2 = posAttr.getY(i + 2) * ay, z2 = posAttr.getZ(i + 2) * az;
        const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
        const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
        let fnx = e1y * e2z - e1z * e2y, fny = e1z * e2x - e1x * e2z, fnz = e1x * e2y - e1y * e2x;
        if (fnx === 0 && fny === 0 && fnz === 0) { fnx = 0; fny = 1; fnz = 0; }
        const anx = Math.abs(fnx), any = Math.abs(fny), anz = Math.abs(fnz);
        for (let k = 0; k < 3; k++) {
          const x = posAttr.getX(i + k) * ax, y = posAttr.getY(i + k) * ay, z = posAttr.getZ(i + k) * az;
          let u, v;
          if (anz >= any && anz >= anx) {
            if (bh >= bw) { u = x / UV_TILE + offU; v = y / UV_TILE + offV; }
            else { u = y / UV_TILE + offU; v = x / UV_TILE + offV; }
          } else if (any >= anx) {
            if (bd >= bw) { u = x / UV_TILE + offU; v = z / UV_TILE + offV; }
            else { u = z / UV_TILE + offU; v = x / UV_TILE + offV; }
          } else {
            if (bd >= bh) { u = z / UV_TILE + offU; v = y / UV_TILE + offV; }
            else { u = y / UV_TILE + offU; v = z / UV_TILE + offV; }
          }
          uvArr[(i + k) * 2] = u; uvArr[(i + k) * 2 + 1] = v;
        }
      }
      for (let i = nTri * 3; i < cnt; i++) {
        uvArr[i * 2] = posAttr.getX(i) * ax / UV_TILE + offU;
        uvArr[i * 2 + 1] = posAttr.getZ(i) * az / UV_TILE + offV;
      }
    } else if (mode === 'cyl') {
      const repsU = Math.max(1, Math.round(Math.PI * Math.max(bw, bd) / UV_TILE));
      const vScale = bh / UV_TILE;
      for (let i = 0; i < cnt; i++) {
        const tu = srcUv ? srcUv.getX(i) : 0;
        const tv = srcUv ? srcUv.getY(i) : 0;
        uvArr[i * 2] = tu * repsU + offU;
        uvArr[i * 2 + 1] = tv * vScale + offV;
      }
    } else if (mode === 'sphere') {
      const repsU = Math.max(1, Math.round(Math.PI * Math.max(bw, bd) / UV_TILE));
      const vScale = (Math.PI * bh * 0.5) / UV_TILE;
      for (let i = 0; i < cnt; i++) {
        const tu = srcUv ? srcUv.getX(i) : 0;
        const tv = srcUv ? srcUv.getY(i) : 0;
        uvArr[i * 2] = tu * repsU + offU;
        uvArr[i * 2 + 1] = tv * vScale + offV;
      }
    } else if (mode === 'torus') {
      const repsU = Math.max(1, Math.round(Math.PI * bw / UV_TILE));
      const repsV = Math.max(1, Math.round(Math.PI * bd / UV_TILE));
      for (let i = 0; i < cnt; i++) {
        const tu = srcUv ? srcUv.getX(i) : 0;
        const tv = srcUv ? srcUv.getY(i) : 0;
        uvArr[i * 2] = tu * repsU + offU;
        uvArr[i * 2 + 1] = tv * repsV + offV;
      }
    } else if (mode === 'plane') {
      for (let i = 0; i < cnt; i++) {
        const tu = srcUv ? srcUv.getX(i) : 0;
        const tv = srcUv ? srcUv.getY(i) : 0;
        uvArr[i * 2] = tu * bw / UV_TILE + offU;
        uvArr[i * 2 + 1] = tv * bh / UV_TILE + offV;
      }
    } else if (mode === 'extrude') {
      for (let i = 0; i < cnt; i++) {
        const tu = srcUv ? srcUv.getX(i) : 0;
        const tv = srcUv ? srcUv.getY(i) : 0;
        uvArr[i * 2] = tu * ax / UV_TILE + offU;
        uvArr[i * 2 + 1] = tv * ay / UV_TILE + offV;
      }
    } else if (mode === 'uv') {
      for (let i = 0; i < cnt; i++) {
        uvArr[i * 2] = srcUv.getX(i) * bw / UV_TILE + offU;
        uvArr[i * 2 + 1] = srcUv.getY(i) * bh / UV_TILE + offV;
      }
    } else {
      for (let i = 0; i < cnt; i++) {
        const x = posAttr.getX(i) * ax, y = posAttr.getY(i) * ay, z = posAttr.getZ(i) * az;
        if (bw >= bh && bw >= bd) { uvArr[i * 2] = z / UV_TILE + offU; uvArr[i * 2 + 1] = x / UV_TILE + offV; }
        else if (bh >= bd) { uvArr[i * 2] = z / UV_TILE + offU; uvArr[i * 2 + 1] = y / UV_TILE + offV; }
        else { uvArr[i * 2] = x / UV_TILE + offU; uvArr[i * 2 + 1] = y / UV_TILE + offV; }
      }
    }
    return uvArr;
  }

  function mergeParts(parts, defaultTile) {
    const fb = tileIndex(defaultTile) >= 0 ? tileIndex(defaultTile) : _tileDefault;
    let total = 0;
    const converted = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const srcType = (p.geo.type || '');
      const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
      const offU = hash(i, 3, 211) * 16.0;
      const offV = hash(i, 5, 223) * 16.0;
      // Raw organic geometry (hand-built meshes) carries its own world-pixel
      // UVs and per-vertex linear colours; standard primitives use the UV
      // projection heuristics and a single part colour.
      const uvArr = (p.rawUV && g.attributes.uv) ? g.attributes.uv.array : fillUVs(g, srcType, p, offU, offV);
      _eul.set(p.rx, p.ry, p.rz, 'YXZ');
      _quat.setFromEuler(_eul);
      _pos.set(p.x, p.y, p.z);
      _scl.set(p.sx, p.sy, p.sz);
      _mat4.compose(_pos, _quat, _scl);
      g.applyMatrix4(_mat4);
      if (!g.attributes.normal) g.computeVertexNormals();
      const tileIdx = resolveTile(p.color, p.tile, fb);
      const cnt = g.attributes.position.count;
      const colAttr = g.attributes.color;
      const vcol = (colAttr && colAttr.count === cnt) ? colAttr.array : null;
      converted.push({ geo: g, col: new THREE.Color(p.color), vcol: vcol, uv: uvArr, tile: tileIdx });
      total += cnt;
    }
    const posArr = new Float32Array(total * 3);
    const normArr = new Float32Array(total * 3);
    const colArr = new Float32Array(total * 3);
    const uvOut = new Float32Array(total * 2);
    const tileOut = new Float32Array(total);
    let off = 0;
    for (let i = 0; i < converted.length; i++) {
      const c = converted[i];
      const g = c.geo;
      const cnt = g.attributes.position.count;
      posArr.set(g.attributes.position.array, off * 3);
      normArr.set(g.attributes.normal.array, off * 3);
      uvOut.set(c.uv, off * 2);
      tileOut.fill(c.tile, off, off + cnt);
      if (c.vcol) {
        colArr.set(c.vcol, off * 3);
      } else {
        const col = c.col;
        for (let k = 0; k < cnt; k++) {
          colArr[(off + k) * 3] = col.r;
          colArr[(off + k) * 3 + 1] = col.g;
          colArr[(off + k) * 3 + 2] = col.b;
        }
      }
      off += cnt;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    out.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
    out.setAttribute('aTile', new THREE.BufferAttribute(tileOut, 1));
    out.computeBoundingSphere();
    return out;
  }

  // Shared time and environment uniforms for wind-swayed vegetation and animated water.
  const SWAY_TIME = { value: 0 };
  const WATER_TIME = { value: 0 };
  const WATER_SUN_DIR = { value: new THREE.Vector3(0.42, 0.83, -0.23).normalize() };
  const WATER_SUN_COL = { value: new THREE.Color(0xfff2cc) };
  const WATER_SKY_COL = { value: new THREE.Color(0x5799e0) };
  const WATER_NIGHT = { value: 0 };

  // Add a per-vertex "flex" weight (local units, amplitude-scaled) so the
  // sway vertex shader can bend upper tree canopies and grass blades while
  // keeping trunks and roots anchored. Vertices below `startY` stay still.
  function setFlex(geo, startY, endY, amp) {
    const pos = geo.attributes.position;
    const arr = new Float32Array(pos.count);
    const range = Math.max(1, endY - startY);
    for (let i = 0; i < pos.count; i++) {
      let t = (pos.getY(i) - startY) / range;
      t = t < 0 ? 0 : (t > 1 ? 1 : t);
      arr[i] = t * amp;
    }
    geo.setAttribute('aFlex', new THREE.BufferAttribute(arr, 1));
    return geo;
  }

  // Tapered cylinder rooted at its base so limbs can pivot from their anchor.
  function taperCyl(rTop, rBottom, len, sides, color, x, y, z, rx, ry, rz) {
    const g = new THREE.CylinderGeometry(rTop, rBottom, len, sides, 1);
    g.translate(0, len / 2, 0);
    return part(g, color, x || 0, y || 0, z || 0, rx || 0, ry || 0, rz || 0);
  }

  // ---- hand-painted procedural texture atlas -------------------------------
  // 16 tiles: grass, dirt, cobble, bark, timber, plaster, thatch, slate,
  // stone, metal, moss, foliage, mud, cloth, paint, sand. Each cell is a
  // hand-painted albedo (near-neutral bright tint so vertex colours keep the
  // vivid OSRS biome palette) plus matching bump and roughness maps. Cells are
  // padded with wrap-around content so the fragment shader's fract() lookup
  // wraps seamlessly and mipmaps never bleed between tiles.
  let _ATLAS = null;

  const _vo = { d1: 0, d2: 0, id: 0, edge: 0 };

  function ss(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function wrapNoise(x, y, cells, seed) {
    const fx = x * cells, fy = y * cells;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const ix0 = ((ix % cells) + cells) % cells, ix1 = (ix0 + 1) % cells;
    const iy0 = ((iy % cells) + cells) % cells, iy1 = (iy0 + 1) % cells;
    const a = hash(ix0, iy0, seed), b = hash(ix1, iy0, seed);
    const c = hash(ix0, iy1, seed), d = hash(ix1, iy1, seed);
    const top = a + (b - a) * sx;
    const bot = c + (d - c) * sx;
    return top + (bot - top) * sy;
  }

  function tileFbm(u, v, cells, seed, oct) {
    let sum = 0, amp = 0.55, norm = 0, c = cells, s = seed;
    for (let o = 0; o < oct; o++) {
      sum += wrapNoise(u, v, c, s) * amp;
      norm += amp;
      amp *= 0.55;
      c *= 2;
      s += 41;
    }
    return sum / norm;
  }

  function tileVoronoi(u, v, cells, seed, out) {
    const fx = u * cells, fy = v * cells;
    const cx = Math.floor(fx), cy = Math.floor(fy);
    let d1 = 1e9, d2 = 1e9, id = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const ix = cx + ox, iy = cy + oy;
        const wx = ((ix % cells) + cells) % cells;
        const wy = ((iy % cells) + cells) % cells;
        const jx = ix + 0.2 + hash(wx, wy, seed + 3) * 0.6;
        const jy = iy + 0.2 + hash(wx, wy, seed + 7) * 0.6;
        const dx = jx - fx, dy = jy - fy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) { d2 = d1; d1 = d; id = hash(wx, wy, seed + 11); }
        else if (d < d2) { d2 = d; }
      }
    }
    out.d1 = d1; out.d2 = d2; out.id = id; out.edge = d2 - d1;
  }

  // out = [r, g, b, bump(0..1), roughness(0..1)]
  function genTilePixel(t, u, v, out) {
    let lum = 0.9, tintR = 245, tintG = 245, tintB = 235, bump = 0.5, rough = 0.8;
    if (t === TILE.grass) {
      // Lush sunlit turf: soft broad patches (sun-warmed yellow-green vs
      // deeper emerald shade), fine blade streaks and gentle tufts — no flat
      // uniform wash and no cracks. The tint is a vivid green multiplier so
      // the biome vertex colours keep their hue while the texture adds life.
      const f = tileFbm(u, v, 4, 11, 2);
      const blades = wrapNoise(u * 8, v * 2, 8, 23);
      const tuft = wrapNoise(u * 3, v * 3, 5, 31);
      const patch = wrapNoise(u, v, 3, 37);
      const broad = wrapNoise(u, v, 2, 43);
      const bladeHi = ss(0.62, 0.92, blades);
      const bladeLo = ss(0.34, 0.10, blades);
      lum = 0.90 + 0.10 * f + 0.11 * bladeHi - 0.07 * bladeLo + 0.07 * ss(0.54, 0.88, tuft)
        + 0.06 * ss(0.50, 0.86, broad) - 0.07 * ss(0.68, 0.94, patch);
      lum = clamp(lum, 0.74, 1.05);
      rough = 0.84 + 0.06 * f - 0.04 * bladeHi;
      bump = 0.26 + 0.44 * bladeHi + 0.26 * f + 0.16 * tuft - 0.10 * bladeLo;
      const warm = ss(0.52, 0.88, broad);
      const deep = ss(0.48, 0.84, patch);
      tintR = 214 + 13 * warm - 8 * deep;
      tintG = 241 + 2 * warm - 3 * deep;
      tintB = 164 - 8 * warm + 10 * ss(0.60, 0.90, tuft);
    } else if (t === TILE.dirt) {
      // Packed worn earth: soft mottled soil, fine grain, trampled drift and
      // scattered pebbles. No Voronoi cracks (those read as dry cracked mud).
      const f = tileFbm(u, v, 4, 43, 2);
      const grain = wrapNoise(u * 12, v * 12, 10, 47);
      const pebN = wrapNoise(u, v, 6, 51);
      const pebble = ss(0.74, 0.92, wrapNoise(u, v, 5, 67));
      const drift = wrapNoise(u, v, 3, 71);
      const rut = ss(0.42, 0.78, wrapNoise(u * 2, v * 1, 4, 73));
      lum = 0.84 + 0.12 * f + 0.05 * grain + 0.10 * ss(0.35, 0.75, pebN) - 0.08 * pebble
        + 0.06 * ss(0.55, 0.85, drift) - 0.05 * rut;
      lum = clamp(lum, 0.68, 1.04);
      rough = 0.86 + 0.05 * f - 0.04 * pebble;
      bump = 0.30 + 0.28 * f + 0.22 * pebble + 0.10 * grain + 0.12 * ss(0.45, 0.8, pebN);
      tintR = 252; tintG = 236; tintB = 204;
    } else if (t === TILE.cobble) {
      tileVoronoi(u, v, 5, 101, _vo);
      const mortar = 1 - ss(0.02, 0.13, _vo.edge);
      const dome = clamp(1 - _vo.d1 * 1.05, 0, 1);
      const f = tileFbm(u, v, 5, 107, 2);
      const grain = wrapNoise(u * 12, v * 12, 10, 111);
      lum = (0.74 + 0.24 * dome * (0.78 + 0.30 * _vo.id) + 0.08 * f + 0.03 * grain) * (1 - mortar * 0.55);
      lum = clamp(lum, 0.30, 1.08);
      rough = 0.70 + 0.10 * f + 0.15 * mortar + 0.06 * (1 - dome);
      bump = 0.14 + 0.72 * dome * (1 - mortar * 0.8) + 0.14 * f + 0.05 * grain;
      tintR = 248 + (_vo.id - 0.5) * 10; tintG = 245 + (_vo.id - 0.5) * 6; tintB = 236;
    } else if (t === TILE.bark) {
      const f = tileFbm(u, v, 3, 131, 2);
      const r1 = wrapNoise(u * 4, v * 1, 6, 137);
      const r2 = wrapNoise(u * 7, v * 2, 7, 139);
      const ridge = ss(0.48, 0.78, r1 + 0.25 * r2);
      const groove = ss(0.42, 0.12, r1 + 0.15 * r2);
      lum = 0.76 + 0.16 * f + 0.20 * ridge - 0.20 * groove;
      lum = clamp(lum, 0.42, 1.06);
      rough = 0.84 + 0.05 * f;
      bump = 0.28 + 0.44 * ridge + 0.20 * f - 0.22 * groove + 0.05 * r2;
      tintR = 247; tintG = 226; tintB = 199;
    } else if (t === TILE.timber) {
      const f = tileFbm(u, v, 4, 151, 2);
      const g1 = wrapNoise(u * 10, v * 1, 8, 157);
      const g2 = wrapNoise(u * 4, v * 2, 5, 161);
      const knot = wrapNoise(u * 2, v * 3, 4, 163);
      lum = 0.83 + 0.10 * f + 0.10 * g1 - 0.06 * g2 + 0.05 * ss(0.72, 0.92, knot);
      lum = clamp(lum, 0.55, 1.06);
      rough = 0.80 + 0.06 * f + 0.04 * g1;
      bump = 0.30 + 0.40 * g1 + 0.22 * f + 0.10 * g2;
      tintR = 252; tintG = 234; tintB = 203;
    } else if (t === TILE.plaster) {
      const f = tileFbm(u, v, 3, 171, 2);
      const s1 = wrapNoise(u * 3, v * 2, 6, 177);
      const s2 = wrapNoise(u * 7, v * 5, 8, 181);
      const stain = ss(0.72, 0.92, wrapNoise(u, v, 3, 187)) * 0.12;
      // Soft brushed streaks and stains instead of a Voronoi crack grid.
      const streak = ss(0.80, 0.95, wrapNoise(u * 4, v * 9, 6, 189)) * 0.6;
      lum = 0.90 + 0.07 * f + 0.05 * s1 - 0.04 * s2 - stain - 0.08 * streak;
      lum = clamp(lum, 0.62, 1.06);
      rough = 0.74 + 0.07 * f + 0.05 * s1;
      bump = 0.28 + 0.26 * s1 + 0.22 * s2 - 0.14 * streak + 0.10 * f;
      tintR = 252; tintG = 247; tintB = 234;
    } else if (t === TILE.thatch) {
      const f = tileFbm(u, v, 4, 201, 2);
      const strand = wrapNoise(u * 1, v * 14, 9, 207);
      const strand2 = wrapNoise(u * 2, v * 9, 7, 209);
      const band = (u * 4) - Math.floor(u * 4);
      const dB = Math.min(band, 1 - band);
      const seam = 1 - ss(0.0, 0.12, dB);
      const lip = ss(0.12, 0.35, dB);
      lum = 0.80 + 0.12 * f + 0.16 * strand + 0.06 * strand2 - 0.20 * seam + 0.04 * lip;
      lum = clamp(lum, 0.45, 1.07);
      rough = 0.90 + 0.04 * f;
      bump = 0.28 + 0.40 * strand + 0.18 * f + 0.10 * strand2 - 0.28 * seam + 0.12 * lip;
      tintR = 250; tintG = 238; tintB = 185;
    } else if (t === TILE.slate) {
      const rowIdx = Math.floor(v * 4);
      const lv = v * 4 - rowIdx;
      const uS = u * 3 + ((rowIdx & 1) ? 0.5 : 0.0);
      const ci = Math.floor(uS);
      const lu = uS - ci;
      const cidx = ((ci % 3) + 3) % 3;
      const gapU = ss(0.01, 0.09, lu);
      const gapV = ss(0.01, 0.11, lv);
      const lip = gapU * gapV;
      const shade = ss(0.78, 1.0, lv) * 0.32 + ss(0.88, 1.0, lu) * 0.10;
      const id = hash(cidx, rowIdx & 3, 211);
      const f = tileFbm(u, v, 5, 217, 2);
      const grain = wrapNoise(u * 10, v * 10, 10, 219);
      lum = (0.84 + 0.10 * id + 0.08 * f + 0.03 * grain) * (0.40 + 0.60 * lip);
      lum -= shade * lip * 0.8;
      lum = clamp(lum, 0.25, 1.06);
      rough = 0.60 + 0.10 * f + 0.22 * (1 - lip);
      bump = 0.12 + 0.62 * lip + 0.08 * f - 0.22 * shade * lip;
      tintR = 234; tintG = 240; tintB = 250;
    } else if (t === TILE.stone) {
      const f = tileFbm(u, v, 5, 241, 3);
      const lichen = ss(0.70, 0.90, wrapNoise(u, v, 4, 243));
      const speck = wrapNoise(u * 12, v * 12, 12, 247);
      // Weathered stone mottling and soft lichen streaks — organic rather
      // than a polygon crack grid.
      const weather = wrapNoise(u, v, 3, 251);
      const streak = ss(0.74, 0.92, wrapNoise(u * 5, v * 3, 7, 253));
      lum = 0.84 + 0.12 * f + 0.04 * speck + 0.09 * lichen + 0.05 * ss(0.4, 0.8, weather) - 0.09 * streak;
      lum = clamp(lum, 0.62, 1.06);
      rough = 0.84 + 0.05 * f - 0.05 * lichen + 0.03 * streak;
      bump = 0.28 + 0.30 * f + 0.18 * speck + 0.16 * lichen + 0.12 * ss(0.45, 0.8, weather) - 0.12 * streak;
      tintR = 249 - 28 * lichen; tintG = 245 + 8 * lichen; tintB = 235 - 24 * lichen;
    } else if (t === TILE.metal) {
      const f = tileFbm(u, v, 4, 271, 2);
      const br1 = wrapNoise(u * 9, v * 1, 9, 277);
      const br2 = wrapNoise(u * 3, v * 2, 4, 281);
      const scratch = ss(0.78, 0.94, wrapNoise(u * 2, v * 5, 6, 283));
      lum = 0.84 + 0.10 * f + 0.12 * br1 - 0.06 * br2 - 0.10 * scratch;
      lum = clamp(lum, 0.50, 1.06);
      rough = 0.42 + 0.10 * br1 + 0.06 * f + 0.06 * br2 + 0.10 * scratch;
      bump = 0.32 + 0.28 * br1 + 0.08 * f + 0.20 * scratch;
      tintR = 240; tintG = 244; tintB = 250;
    } else if (t === TILE.moss) {
      const f = tileFbm(u, v, 4, 301, 2);
      const clump = ss(0.55, 0.85, wrapNoise(u * 4, v * 4, 6, 307));
      const cl2 = wrapNoise(u * 8, v * 8, 8, 311);
      lum = 0.74 + 0.14 * f + 0.18 * clump + 0.06 * cl2;
      lum = clamp(lum, 0.48, 1.06);
      rough = 0.93 + 0.04 * f;
      bump = 0.32 + 0.40 * clump + 0.25 * f + 0.15 * cl2;
      tintR = 224; tintG = 252; tintB = 194;
    } else if (t === TILE.foliage) {
      const f = tileFbm(u, v, 4, 321, 2);
      const leaf = wrapNoise(u * 6, v * 6, 7, 327);
      const leaf2 = wrapNoise(u * 3, v * 3, 4, 331);
      const hi = ss(0.62, 0.90, leaf);
      const lo = ss(0.40, 0.12, leaf);
      lum = 0.78 + 0.12 * f + 0.20 * hi - 0.18 * lo + 0.05 * leaf2;
      lum = clamp(lum, 0.42, 1.07);
      rough = 0.80 + 0.05 * f;
      bump = 0.30 + 0.38 * hi + 0.22 * f + 0.20 * leaf2;
      tintR = 230; tintG = 252; tintB = 190;
    } else if (t === TILE.mud) {
      const f = tileFbm(u, v, 3, 341, 2);
      const wet = ss(0.55, 0.85, wrapNoise(u, v, 3, 347));
      const lump = ss(0.55, 0.85, wrapNoise(u * 4, v * 4, 6, 351));
      // Wet bog mud: soft lumps, damp sheen and slow flow streaks — no dry
      // cracked-polygon pattern.
      const flow = wrapNoise(u * 2, v * 1, 4, 357);
      lum = 0.80 + 0.12 * f + 0.16 * lump - 0.10 * wet + 0.05 * ss(0.45, 0.8, flow);
      lum = clamp(lum, 0.62, 1.04);
      rough = 0.92 - 0.40 * wet - 0.08 * lump + 0.05 * f;
      bump = 0.32 + 0.36 * lump + 0.18 * f + 0.08 * flow + 0.08 * wet;
      tintR = 246; tintG = 226; tintB = 188;
    } else if (t === TILE.cloth) {
      const f = tileFbm(u, v, 4, 361, 2);
      const weave = Math.sin(u * TAU * 16) * Math.sin(v * TAU * 16);
      const weave2 = Math.sin(u * TAU * 8 + 0.5) * Math.sin(v * TAU * 8 + 0.5);
      const fold = wrapNoise(u * 2, v * 4, 4, 367);
      lum = 0.86 + 0.06 * f + 0.05 * weave + 0.04 * weave2 - 0.08 * ss(0.55, 0.90, fold);
      lum = clamp(lum, 0.60, 1.07);
      rough = 0.82 + 0.04 * f + 0.03 * weave2;
      bump = 0.35 + 0.20 * weave + 0.25 * weave2 + 0.15 * f;
      tintR = 247; tintG = 243; tintB = 236;
    } else if (t === TILE.paint) {
      const f = tileFbm(u, v, 4, 371, 2);
      const brush = wrapNoise(u * 3, v * 6, 6, 377);
      const brush2 = wrapNoise(u * 8, v * 3, 7, 381);
      lum = 0.90 + 0.07 * f + 0.05 * brush - 0.04 * brush2;
      lum = clamp(lum, 0.70, 1.06);
      rough = 0.62 + 0.08 * f + 0.05 * brush;
      bump = 0.34 + 0.20 * brush + 0.16 * brush2 + 0.10 * f;
      tintR = 252; tintG = 250; tintB = 245;
    } else if (t === TILE.sand) {
      const f = tileFbm(u, v, 4, 401, 2);
      const grain = wrapNoise(u * 14, v * 14, 10, 407);
      const rip = ss(0.55, 0.85, wrapNoise(u * 2, v * 6, 5, 411));
      const speck = wrapNoise(u, v, 8, 415);
      lum = 0.84 + 0.12 * f + 0.07 * grain + 0.08 * rip - 0.06 * ss(0.75, 0.95, speck);
      lum = clamp(lum, 0.55, 1.07);
      rough = 0.88 + 0.04 * f;
      bump = 0.32 + 0.32 * rip + 0.20 * f + 0.12 * grain;
      tintR = 253; tintG = 242; tintB = 208;
    }
    out[0] = clamp(lum * tintR, 0, 255);
    out[1] = clamp(lum * tintG, 0, 255);
    out[2] = clamp(lum * tintB, 0, 255);
    out[3] = clamp(bump, 0, 1);
    out[4] = clamp(rough, 0.2, 1);
  }

  function initAtlas(s3d) {
    if (_ATLAS) return _ATLAS;
    const coarse = !!s3d._coarse;
    // Power-of-two atlas (512 on touch, 1024 desktop) keeps mipmaps valid on
    // WebGL1 and lets Three upload the canvas without an NPOT resize warning.
    const atlasPx = coarse ? 512 : 1024;
    const cellPx = atlasPx / 4;
    const tilePx = Math.floor(cellPx * 0.8); // 102 / 204 content px per tile
    const border = (cellPx - tilePx) >> 1;   // 13 / 26 px wrap-around padding
    const doc = document;
    function makeCanvas() {
      const c = doc.createElement('canvas');
      c.width = atlasPx; c.height = atlasPx;
      return c;
    }
    const albedoCanvas = makeCanvas(), bumpCanvas = makeCanvas(), roughCanvas = makeCanvas();
    const actx = albedoCanvas.getContext('2d'), bctx = bumpCanvas.getContext('2d'), rctx = roughCanvas.getContext('2d');
    const albedoImg = actx.createImageData(atlasPx, atlasPx);
    const bumpImg = bctx.createImageData(atlasPx, atlasPx);
    const roughImg = rctx.createImageData(atlasPx, atlasPx);
    const aD = albedoImg.data, bD = bumpImg.data, rD = roughImg.data;
    const out = [0, 0, 0, 0, 0];
    for (let t = 0; t < 16; t++) {
      const col = t % 4, row = Math.floor(t / 4);
      const cellX = col * cellPx, cellY = row * cellPx;
      for (let dy = 0; dy < cellPx; dy++) {
        const ly = ((dy - border) % tilePx + tilePx) % tilePx;
        const v = (ly + 0.5) / tilePx;
        for (let dx = 0; dx < cellPx; dx++) {
          const lx = ((dx - border) % tilePx + tilePx) % tilePx;
          const u = (lx + 0.5) / tilePx;
          genTilePixel(t, u, v, out);
          const o = ((cellY + dy) * atlasPx + cellX + dx) * 4;
          aD[o] = out[0]; aD[o + 1] = out[1]; aD[o + 2] = out[2]; aD[o + 3] = 255;
          const bv = out[3] * 255 | 0;
          bD[o] = bv; bD[o + 1] = bv; bD[o + 2] = bv; bD[o + 3] = 255;
          const rv = out[4] * 255 | 0;
          rD[o] = rv; rD[o + 1] = rv; rD[o + 2] = rv; rD[o + 3] = 255;
        }
      }
    }
    actx.putImageData(albedoImg, 0, 0);
    bctx.putImageData(bumpImg, 0, 0);
    rctx.putImageData(roughImg, 0, 0);

    // Fallback tangent-space normal map derived from the painted bump heights
    // (periodic central differences wrapped inside each tile cell) so the
    // canvas fallback lights the same way as the hand-painted PNG atlas.
    const normalCanvas = makeCanvas();
    const nctx = normalCanvas.getContext('2d');
    const normalImg = nctx.createImageData(atlasPx, atlasPx);
    const nD = normalImg.data;
    const nStrength = 5.4;
    const bumpAt = function (cellX, cellY, lx, ly) {
      const o = ((cellY + border + ly) * atlasPx + cellX + border + lx) * 4;
      return bD[o] / 255;
    };
    for (let t = 0; t < 16; t++) {
      const col = t % 4, row = Math.floor(t / 4);
      const cellX = col * cellPx, cellY = row * cellPx;
      for (let dy = 0; dy < cellPx; dy++) {
        const ly = ((dy - border) % tilePx + tilePx) % tilePx;
        const lyUp = (ly - 1 + tilePx) % tilePx, lyDn = (ly + 1) % tilePx;
        for (let dx = 0; dx < cellPx; dx++) {
          const lx = ((dx - border) % tilePx + tilePx) % tilePx;
          const lxL = (lx - 1 + tilePx) % tilePx, lxR = (lx + 1) % tilePx;
          const nx = -(bumpAt(cellX, cellY, lxR, ly) - bumpAt(cellX, cellY, lxL, ly)) * nStrength;
          const ny = (bumpAt(cellX, cellY, lx, lyDn) - bumpAt(cellX, cellY, lx, lyUp)) * nStrength;
          const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
          const o = ((cellY + dy) * atlasPx + cellX + dx) * 4;
          nD[o] = Math.round((0.5 + 0.5 * nx * inv) * 255);
          nD[o + 1] = Math.round((0.5 + 0.5 * ny * inv) * 255);
          nD[o + 2] = Math.round((0.5 + 0.5 * inv) * 255);
          nD[o + 3] = 255;
        }
      }
    }
    nctx.putImageData(normalImg, 0, 0);

    const maxAniso = (s3d.renderer && s3d.renderer.capabilities && s3d.renderer.capabilities.getMaxAnisotropy)
      ? s3d.renderer.capabilities.getMaxAnisotropy() : 1;
    function texFrom(canvas, isData) {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = Math.min(4, maxAniso || 1);
      tex.encoding = THREE.LinearEncoding;
      tex.needsUpdate = true;
      return tex;
    }
    _ATLAS = {
      tilePx: tilePx,
      atlasPx: atlasPx,
      map: texFrom(albedoCanvas),
      normalMap: texFrom(normalCanvas),
      roughnessMap: texFrom(roughCanvas),
      inset: 0.5 / tilePx,
      insetLit: (0.5 / tilePx).toFixed(6),
      insetHiLit: (1 - 0.5 / tilePx).toFixed(6),
      mats: {},
      png: false
    };
    _ATLAS.mats.mesh = makeAtlasMat('mesh');
    _ATLAS.mats['mesh-blend'] = makeAtlasMat('mesh-blend');
    _ATLAS.mats.sway = makeAtlasMat('sway');
    _ATLAS.mats['sway-fade'] = makeAtlasMat('sway-fade');
    // Dungeon interior floor material (dungeons/dungeon_atlas.png + normal +
    // roughness PNGs painted by tools/blender/rs_dungeon_models.py). Starts on
    // the ground canvas fallback maps and swaps to the dungeon PNGs once they
    // settle; the fallback maps are shared with _ATLAS so they are never
    // disposed when the dungeon PNGs arrive.
    _DUNGEON = { mat: makeDungeonMat(), png: false };

    // Swap in the hand-painted 4x4 ground atlas generated by the home-grown
    // Blender pipeline (tools/blender/rs_ground_assets.py): albedo, tangent-
    // space normal and roughness PNGs. The canvas atlas above stays as the
    // fallback if the PNGs fail to load.
    const atlas = _ATLAS;
    if (THREE.TextureLoader && typeof document !== 'undefined') {
      const loader = new THREE.TextureLoader();
      const base = 'assets/models/ground/';
      const pending = { atlas: null, normal: null, rough: null };
      let failed = false, settled = 0;
      function tunePng(tex) {
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.anisotropy = Math.min(4, maxAniso || 1);
        tex.encoding = THREE.LinearEncoding;
        tex.needsUpdate = true;
        return tex;
      }
      function onLoaded(key) {
        return function (tex) {
          pending[key] = tunePng(tex);
          settled++;
          if (settled >= 3 && !failed) {
            const oldMap = atlas.map, oldNrm = atlas.normalMap, oldRough = atlas.roughnessMap;
            atlas.map = pending.atlas;
            atlas.normalMap = pending.normal;
            atlas.roughnessMap = pending.rough;
            for (const k in atlas.mats) {
              const m = atlas.mats[k];
              m.map = atlas.map;
              m.normalMap = atlas.normalMap;
              m.roughnessMap = atlas.roughnessMap;
              m.needsUpdate = true;
            }
            atlas.png = true;
            if (oldMap && oldMap.dispose) oldMap.dispose();
            if (oldNrm && oldNrm.dispose) oldNrm.dispose();
            if (oldRough && oldRough.dispose) oldRough.dispose();
          }
        };
      }
      function onFailed() { failed = true; settled++; }
      loader.load(base + 'ground_atlas.png', onLoaded('atlas'), undefined, onFailed);
      loader.load(base + 'ground_normal.png', onLoaded('normal'), undefined, onFailed);
      loader.load(base + 'ground_rough.png', onLoaded('rough'), undefined, onFailed);

      // Hand-painted dungeon interior atlas (flagstone, marble, stone, moss,
      // wood, iron, gold, crystal, ember...). flipY=false matches the GLB
      // UV convention (v=0 is the top row of the atlas) so the floor shader
      // and the RS_Dungeon GLB materials sample the same cells.
      const dungeon = _DUNGEON;
      if (dungeon) {
        const dBase = 'assets/models/dungeons/';
        const dPending = { atlas: null, normal: null, rough: null };
        let dFailed = false, dSettled = 0;
        function tuneDungeonPng(tex, srgb) {
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = true;
          tex.anisotropy = Math.min(4, maxAniso || 1);
          tex.flipY = false;
          tex.encoding = srgb ? THREE.sRGBEncoding : THREE.LinearEncoding;
          tex.needsUpdate = true;
          return tex;
        }
        function onDungeonLoaded(key, srgb) {
          return function (tex) {
            dPending[key] = tuneDungeonPng(tex, srgb);
            dSettled++;
            if (dSettled >= 3 && !dFailed) {
              dungeon.mat.map = dPending.atlas;
              dungeon.mat.normalMap = dPending.normal;
              dungeon.mat.roughnessMap = dPending.rough;
              dungeon.mat.needsUpdate = true;
              dungeon.png = true;
            }
          };
        }
        function onDungeonFailed() { dFailed = true; dSettled++; }
        loader.load(dBase + 'dungeon_atlas.png', onDungeonLoaded('atlas', true), undefined, onDungeonFailed);
        loader.load(dBase + 'dungeon_normal.png', onDungeonLoaded('normal', false), undefined, onDungeonFailed);
        loader.load(dBase + 'dungeon_rough.png', onDungeonLoaded('rough', false), undefined, onDungeonFailed);
      }
    }
    return _ATLAS;
  }

  function atlasUvHelpers() {
    const inset = _ATLAS.insetLit, insetHi = _ATLAS.insetHiLit;
    return [
      'vec2 rsAtlasUv( vec2 raw, float t ) {',
      '  float cx = mod( t, 4.0 );',
      '  float cy = floor( t / 4.0 );',
      '  vec2 origin = vec2( cx * 0.25, 0.75 - cy * 0.25 );',
      '  vec2 f = fract( raw );',
      '  f = clamp( f, vec2( ' + inset + ' ), vec2( ' + insetHi + ' ) );',
      '  return origin + vec2( 0.025, 0.025 ) + f * 0.2;',
      '}',
      // Per-tile repeat density: ground tiles repeat at a larger world scale
      // so the painted grass/soil/cobble detail reads as organic turf and
      // paving rather than tiny tiled noise.
      'float rsTileScale( float t ) {',
      '  float id = floor( t + 0.5 );',
      '  if ( id == 0.0 ) return 0.62;',
      '  if ( id == 1.0 ) return 0.66;',
      '  if ( id == 2.0 ) return 0.72;',
      '  if ( id == 8.0 ) return 0.68;',
      '  if ( id == 10.0 ) return 0.70;',
      '  if ( id == 12.0 ) return 0.64;',
      '  if ( id == 15.0 ) return 0.66;',
      '  if ( id == 11.0 ) return 0.80;',
      '  if ( id == 5.0 ) return 0.60;',
      '  return 1.0;',
      '}',
      'vec2 rsTileUv( vec2 uv, float t ) {',
      '  float ti = floor( t + 0.5 );',
      '  return rsAtlasUv( uv * rsTileScale( ti ), ti );',
      '}',
      'float rsGroundMask( float t ) {',
      '  float id = floor( t + 0.5 );',
      '  return ( id == 0.0 || id == 1.0 || id == 2.0 || id == 5.0 || id == 8.0 || id == 10.0 || id == 12.0 || id == 15.0 ) ? 1.0 : 0.0;',
      '}',
      // Broad sunlit / shaded colour drift across the world so the ground
      // never reads as a uniform wash.
      'vec3 rsMacroTint( vec2 w ) {',
      '  float mv = clamp( sin( w.x * 0.0113 + w.y * 0.0041 + 1.7 ) * 0.52 + sin( w.x * 0.0041 - w.y * 0.0147 + 4.3 ) * 0.42 + sin( w.x * 0.0021 + w.y * 0.0027 + 2.2 ) * 0.30, -1.0, 1.0 );',
      '  float br = 0.5 + 0.5 * ( sin( w.x * 0.0067 - w.y * 0.0053 + 0.9 ) * 0.5 + 0.5 );',
      '  return vec3( 1.0 + mv * 0.065 + ( br - 0.5 ) * 0.05, 1.0 + mv * 0.055, 1.0 - mv * 0.06 );',
      '}'
    ].join('\n');
  }

  // Patch the standard atlas shader chunks. `blend` adds a second tile layer
  // (`aTile2`, `aBlend`) so ground surfaces smoothly mix grass, dirt, rock,
  // mud and sand at pixel level instead of switching tiles per triangle.
  // Albedo, roughness and tangent-space normal maps all share the same per-
  // tile scaled UVs and are sampled from the hand-painted 4x4 atlas.
  function atlasFragmentPatch(frag, blend) {
    const helpers = atlasUvHelpers();
    let atlasFn;
    let mapChunk, roughChunk, normalChunk;
    if (!blend) {
      atlasFn = 'varying float vRsTile;\n' + helpers;
      mapChunk = [
        '#ifdef USE_MAP',
        '  vec4 sampledDiffuseColor = texture2D( map, rsTileUv( vUv, vRsTile ) );',
        '  diffuseColor *= sampledDiffuseColor;',
        '#endif',
        '{',
        '  vec2 rsW = vUv * 128.0;',
        '  float rsG = rsGroundMask( vRsTile );',
        '  diffuseColor.rgb *= mix( vec3( 1.0 ), rsMacroTint( rsW ), rsG );',
        '}'
      ].join('\n');
      roughChunk = [
        'float roughnessFactor = roughness;',
        '#ifdef USE_ROUGHNESSMAP',
        '  vec4 texelRoughness = texture2D( roughnessMap, rsTileUv( vUv, vRsTile ) );',
        '  roughnessFactor *= texelRoughness.g;',
        '#endif'
      ].join('\n');
      normalChunk = [
        '#ifdef USE_NORMALMAP',
        '  vec3 rsMapN = texture2D( normalMap, rsTileUv( vUv, vRsTile ) ).xyz * 2.0 - 1.0;',
        '  rsMapN.xy *= normalScale;',
        '  normal = perturbNormal2Arb( - vViewPosition, normal, rsMapN, faceDirection );',
        '#endif'
      ].join('\n');
    } else {
      atlasFn = 'varying float vRsTile;\nvarying float vRsTile2;\nvarying float vRsBlend;\n' + helpers;
      mapChunk = [
        '#ifdef USE_MAP',
        '  vec4 rsTexM1 = texture2D( map, rsTileUv( vUv, floor( vRsTile + 0.5 ) ) );',
        '  vec4 rsTexM2 = texture2D( map, rsTileUv( vUv, floor( vRsTile2 + 0.5 ) ) );',
        '  float rsMixM = clamp( vRsBlend, 0.0, 1.0 );',
        '  vec4 sampledDiffuseColor = mix( rsTexM1, rsTexM2, rsMixM );',
        '  diffuseColor *= sampledDiffuseColor;',
        '#endif',
        '{',
        '  vec2 rsW = vUv * 128.0;',
        '  float rsMix = clamp( vRsBlend, 0.0, 1.0 );',
        '  float rsG = rsGroundMask( floor( vRsTile + 0.5 ) ) * ( 1.0 - rsMix ) + rsGroundMask( floor( vRsTile2 + 0.5 ) ) * rsMix;',
        '  diffuseColor.rgb *= mix( vec3( 1.0 ), rsMacroTint( rsW ), rsG );',
        '}'
      ].join('\n');
      roughChunk = [
        'float roughnessFactor = roughness;',
        '#ifdef USE_ROUGHNESSMAP',
        '  float rsR1 = texture2D( roughnessMap, rsTileUv( vUv, floor( vRsTile + 0.5 ) ) ).g;',
        '  float rsR2 = texture2D( roughnessMap, rsTileUv( vUv, floor( vRsTile2 + 0.5 ) ) ).g;',
        '  roughnessFactor *= mix( rsR1, rsR2, clamp( vRsBlend, 0.0, 1.0 ) );',
        '#endif'
      ].join('\n');
      normalChunk = [
        '#ifdef USE_NORMALMAP',
        '  vec3 rsMapN1 = texture2D( normalMap, rsTileUv( vUv, floor( vRsTile + 0.5 ) ) ).xyz * 2.0 - 1.0;',
        '  vec3 rsMapN2 = texture2D( normalMap, rsTileUv( vUv, floor( vRsTile2 + 0.5 ) ) ).xyz * 2.0 - 1.0;',
        '  vec3 rsMapN = mix( rsMapN1, rsMapN2, clamp( vRsBlend, 0.0, 1.0 ) );',
        '  rsMapN.xy *= normalScale;',
        '  normal = perturbNormal2Arb( - vViewPosition, normal, rsMapN, faceDirection );',
        '#endif'
      ].join('\n');
    }
    return frag
      .replace('#include <common>', '#include <common>\n' + atlasFn)
      .replace('#include <map_fragment>', mapChunk)
      .replace('#include <roughnessmap_fragment>', roughChunk)
      .replace('#include <normal_fragment_maps>', normalChunk);
  }

  function makeAtlasMat(variant) {
    const sway = variant === 'sway' || variant === 'sway-fade';
    const blend = variant === 'mesh-blend';
    const transparent = variant === 'sway-fade';
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: _ATLAS.map,
      normalMap: _ATLAS.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: _ATLAS.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      transparent: transparent,
      opacity: transparent ? 0.24 : 1,
      depthWrite: !transparent
    });
    mat.onBeforeCompile = function (shader) {
      let vHead = '#include <common>\nattribute float aTile;\nvarying float vRsTile;';
      if (blend) {
        vHead += '\nattribute float aTile2;\nattribute float aBlend;\nvarying float vRsTile2;\nvarying float vRsBlend;';
      }
      if (sway) {
        shader.uniforms.uSwayTime = SWAY_TIME;
        vHead += '\nuniform float uSwayTime;\nattribute float aFlex;';
      }
      let uvSet = 'vRsTile = aTile;';
      if (blend) uvSet += '\nvRsTile2 = aTile2;\nvRsBlend = aBlend;';
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', vHead)
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n' + uvSet);
      if (sway) {
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', [
          '#include <begin_vertex>',
          'float swayPh = 0.0;',
          '#ifdef USE_INSTANCING',
          'swayPh = instanceMatrix[3].x * 0.011 + instanceMatrix[3].z * 0.017;',
          '#endif',
          'float swayAmp = sin(uSwayTime * 1.12 + swayPh) * 0.62 + sin(uSwayTime * 0.43 + swayPh * 1.73) * 0.38;',
          'transformed.x += swayAmp * aFlex * 0.85;',
          'transformed.z += swayAmp * aFlex * 0.5;'
        ].join('\n'));
      }
      shader.fragmentShader = atlasFragmentPatch(shader.fragmentShader, blend);
    };
    mat.customProgramCacheKey = function () { return 'rs-atlas-' + variant; };
    return mat;
  }

  // Wind-swayed vegetation material (atlas textures + gentle sway driven by
  // `aFlex`). `transparent` builds the ghosted canopy copy used when a tree
  // occludes the player.
  function makeSwayMat(transparent) {
    if (_ATLAS && _ATLAS.mats) return _ATLAS.mats[transparent ? 'sway-fade' : 'sway'];
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: !!transparent,
      opacity: transparent ? 0.24 : 1,
      depthWrite: !transparent
    });
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uSwayTime = SWAY_TIME;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uSwayTime;\nattribute float aFlex;')
        .replace('#include <begin_vertex>', [
          '#include <begin_vertex>',
          'float swayPh = 0.0;',
          '#ifdef USE_INSTANCING',
          'swayPh = instanceMatrix[3].x * 0.011 + instanceMatrix[3].z * 0.017;',
          '#endif',
          'float swayAmp = sin(uSwayTime * 1.12 + swayPh) * 0.62 + sin(uSwayTime * 0.43 + swayPh * 1.73) * 0.38;',
          'transformed.x += swayAmp * aFlex * 0.85;',
          'transformed.z += swayAmp * aFlex * 0.5;'
        ].join('\n'));
    };
    mat.customProgramCacheKey = function () { return transparent ? 'rs-sway-fade' : 'rs-sway'; };
    return mat;
  }

  // ---- home-grown dungeon interior atlas ----------------------------------
  // The dungeon interior floor, walls, doorways, pillars, braziers and
  // dressing share the 1024x1024 4x4 atlas painted by tools/blender/
  // rs_dungeon_models.py (`assets/models/dungeons/dungeon_atlas.png`,
  // `dungeon_normal.png`, `dungeon_rough.png`): 16 cells of 256 px holding a
  // 240 px periodic tile padded by 8 px of wrap-around content, so the floor
  // shader can `fract()` freely without seams. Cell order (row-major, v=0
  // top): flagstone, marble, stone, stone_pale, stone_dark, moss, foliage,
  // wood, wood_dark, iron, gold, cloth, paint, water, crystal, ember. The GLB
  // props sample the atlas directly through their own RS_Dungeon material;
  // this material only paints the dungeon floor mesh (`aTile` selects the
  // cell, UVs are world/240 so one tile covers 240 world px).
  let _DUNGEON = null;

  function dungeonFragmentPatch(frag) {
    const helpers = atlasUvHelpers();
    const dungeonFns = [
      'vec2 rsDungeonUv( vec2 raw, float t ) {',
      '  float ti = floor( t + 0.5 );',
      '  float cx = mod( ti, 4.0 );',
      '  float cy = floor( ti / 4.0 );',
      '  vec2 origin = vec2( cx * 0.25, cy * 0.25 ) + vec2( 0.0078125, 0.0078125 );',
      '  return origin + fract( raw ) * 0.234375;',
      '}'
    ].join('\n');
    const atlasFn = 'varying float vRsTile;\n' + dungeonFns + '\n' + helpers;
    const mapChunk = [
      '#ifdef USE_MAP',
      '  vec4 sampledDiffuseColor = texture2D( map, rsDungeonUv( vUv, vRsTile ) );',
      '  diffuseColor *= sampledDiffuseColor;',
      '#endif',
      '{',
      '  vec2 rsW = vUv * 240.0;',
      '  diffuseColor.rgb *= mix( vec3( 1.0 ), rsMacroTint( rsW ), 0.72 );',
      '}'
    ].join('\n');
    const roughChunk = [
      'float roughnessFactor = roughness;',
      '#ifdef USE_ROUGHNESSMAP',
      '  vec4 texelRoughness = texture2D( roughnessMap, rsDungeonUv( vUv, vRsTile ) );',
      '  roughnessFactor *= clamp( texelRoughness.g, 0.36, 1.0 );',
      '#endif'
    ].join('\n');
    const normalChunk = [
      '#ifdef USE_NORMALMAP',
      '  vec3 rsMapN = texture2D( normalMap, rsDungeonUv( vUv, vRsTile ) ).xyz * 2.0 - 1.0;',
      '  rsMapN.xy *= normalScale;',
      '  normal = perturbNormal2Arb( - vViewPosition, normal, rsMapN, faceDirection );',
      '#endif'
    ].join('\n');
    return frag
      .replace('#include <common>', '#include <common>\n' + atlasFn)
      .replace('#include <map_fragment>', mapChunk)
      .replace('#include <roughnessmap_fragment>', roughChunk)
      .replace('#include <normal_fragment_maps>', normalChunk);
  }

  function makeDungeonMat() {
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: _ATLAS.map,
      normalMap: _ATLAS.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: _ATLAS.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    });
    mat.onBeforeCompile = function (shader) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aTile;\nvarying float vRsTile;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvRsTile = aTile;');
      shader.fragmentShader = dungeonFragmentPatch(shader.fragmentShader);
    };
    mat.customProgramCacheKey = function () { return 'rs-dungeon'; };
    return mat;
  }

  // Living water material: translucent rippling water with pixel-level
  // shimmering sun glints, a soft fresnel sky tint and shoreline foam.
  // Vertex attributes: `aWave` (ripple amplitude multiplier) and `aFoam`
  // (shoreline foam proximity, 1 at the bank edge).
  // 1x1 fallback height texture (terrain below all water) used only if the
  // world height map is unavailable; the water then fills its ribbon.
  let _WATER_DUMMY_TEX = null;
  function waterDummyTex() {
    if (!_WATER_DUMMY_TEX) {
      const data = new Uint8Array([0, 0, 0, 255]);
      const t = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      _WATER_DUMMY_TEX = t;
    }
    return _WATER_DUMMY_TEX;
  }

  // Living water material: translucent rippling water clipped against the
  // terrain height map so shorelines are smooth, organic curves. A 16-bit
  // height is packed into RG and sampled bilinearly in world XZ: fragments
  // above the waterline are discarded, the depth drives the shallow→deep
  // colour, lapping shoreline foam and soft shore fade, while multi-sine
  // ripple normals add fresnel sky tint, sun glints and shimmer.
  // Vertex attributes: `aWave` (ripple amplitude multiplier), `aFoam` (shore
  // damping hint, 1 at the ribbon edge) and `aSurf` (base water surface Y).
  function makeWaterMat(world, scene3d) {
    const heightTex = (scene3d && scene3d._waterHeightTex) ? scene3d._waterHeightTex : waterDummyTex();
    const worldW = world ? world.w : 24000;
    const worldH = world ? world.h : 16000;
    const mat = new THREE.MeshPhongMaterial({
      vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false,
      specular: new THREE.Color(0x000000), shininess: 1, side: THREE.FrontSide
    });
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uWaterTime = WATER_TIME;
      shader.uniforms.uSunDir = WATER_SUN_DIR;
      shader.uniforms.uSunCol = WATER_SUN_COL;
      shader.uniforms.uSkyCol = WATER_SKY_COL;
      shader.uniforms.uNight = WATER_NIGHT;
      shader.uniforms.tHeightMap = { value: heightTex };
      shader.uniforms.uWorldSize = { value: new THREE.Vector2(worldW, worldH) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWaterTime;\nattribute float aWave;\nattribute float aFoam;\nattribute float aSurf;\nvarying vec2 vWaterXZ;\nvarying vec3 vWorldPos;\nvarying float vFoam;\nvarying float vSurf;')
        .replace('#include <begin_vertex>', [
          '#include <begin_vertex>',
          'vWaterXZ = position.xz;',
          'vSurf = aSurf;',
          'vFoam = aFoam;',
          'float wt = uWaterTime;',
          'float wa = aWave;',
          'float w1 = sin(position.x * 0.0105 + position.z * 0.0072 + wt * 1.55);',
          'float w2 = sin(position.x * 0.022 - position.z * 0.019 - wt * 1.05);',
          'float w3 = sin(position.x * 0.0042 - position.z * 0.0054 + wt * 0.68);',
          'transformed.y += (w1 * 1.35 + w2 * 0.72 + w3 * 0.90) * wa * (1.0 - 0.85 * aFoam);',
          'vWorldPos = transformed;'
        ].join('\n'));
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uWaterTime;\nuniform vec3 uSunDir;\nuniform vec3 uSunCol;\nuniform vec3 uSkyCol;\nuniform float uNight;\nuniform sampler2D tHeightMap;\nuniform vec2 uWorldSize;\nvarying vec2 vWaterXZ;\nvarying vec3 vWorldPos;\nvarying float vFoam;\nvarying float vSurf;')
        .replace('#include <color_fragment>', [
          'vec4 rsWaterFinal;',
          '{',
          '  vec2 wuv = vWaterXZ / uWorldSize;',
          '  vec2 hb = texture2D( tHeightMap, wuv ).rg;',
          '  float terrainH = ( hb.r * 65280.0 + hb.g * 255.0 ) / 65535.0 * 256.0 - 128.0;',
          '  float depth = vSurf - terrainH;',
          '  if ( depth <= 0.0 ) discard;',
          '  float wt = uWaterTime;',
          '  vec2 wxz = vWaterXZ;',
          '  vec2 flow = wxz + vec2( wt * 7.5, -wt * 4.2 );',
          '  float c1 = cos( wxz.x * 0.0105 + wxz.y * 0.0072 + wt * 1.55 );',
          '  float c2 = cos( wxz.x * 0.022 - wxz.y * 0.019 - wt * 1.05 );',
          '  float c3 = cos( wxz.x * 0.0042 - wxz.y * 0.0054 + wt * 0.68 );',
          '  float c4 = cos( flow.x * 0.062 + flow.y * 0.044 + wt * 2.3 );',
          '  float c5 = cos( flow.x * 0.034 - flow.y * 0.052 - wt * 1.85 + 2.1 );',
          '  float c6 = cos( wxz.x * 0.095 - wxz.y * 0.082 + wt * 3.1 );',
          '  vec2 slope = vec2( c1 * 0.014 + c2 * 0.015 + c3 * 0.003 + c4 * 0.018 + c5 * 0.015 + c6 * 0.009,',
          '                     c1 * 0.010 - c2 * 0.013 - c3 * 0.004 + c4 * 0.013 - c5 * 0.012 - c6 * 0.008 );',
          '  vec3 nrm = normalize( vec3( -slope.x * 3.5, 1.0, -slope.y * 3.5 ) );',
          '  vec3 viewDir = normalize( cameraPosition - vWorldPos );',
          '  vec3 sunDir = normalize( uSunDir );',
          '  float nightFade = mix( 1.0, 0.44, uNight );',
          '  vec3 bankCol = vec3( 0.14, 0.56, 0.64 ) * nightFade;',
          '  vec3 shallowCol = vec3( 0.08, 0.46, 0.62 ) * nightFade;',
          '  vec3 midCol = vec3( 0.028, 0.28, 0.53 ) * nightFade;',
          '  vec3 deepCol = vec3( 0.012, 0.14, 0.39 ) * nightFade;',
          '  vec3 foamCol = mix( vec3( 0.92, 0.98, 0.95 ), uSkyCol * 1.15 + vec3( 0.18 ), uNight * 0.58 );',
          '  float tD = depth / 4.0;',
          '  vec3 col = mix( bankCol, shallowCol, smoothstep( 0.0, 0.20, tD ) );',
          '  col = mix( col, midCol, smoothstep( 0.18, 0.55, tD ) );',
          '  col = mix( col, deepCol, smoothstep( 0.65, 2.7, tD ) );',
          '  float rip1 = 0.5 + 0.5 * sin( flow.x * 0.038 + flow.y * 0.023 + wt * 2.0 );',
          '  float rip2 = 0.5 + 0.5 * sin( flow.x * 0.019 - flow.y * 0.033 - wt * 1.45 + 1.7 );',
          '  float caustic = 0.5 + 0.5 * sin( wxz.x * 0.055 + wxz.y * 0.048 - wt * 2.4 );',
          '  float shimmer = rip1 * rip2;',
          '  col *= 0.93 + 0.15 * shimmer;',
          '  col += shallowCol * ( 0.14 * smoothstep( 0.52, 0.95, shimmer ) + 0.08 * caustic * ( 1.0 - smoothstep( 0.0, 1.4, tD ) ) );',
          '  float fres = pow( 1.0 - clamp( dot( nrm, viewDir ), 0.0, 1.0 ), 2.8 );',
          '  col = mix( col, uSkyCol, fres * ( 0.24 + 0.12 * uNight ) );',
          // Dual-lobe specular: broad warm sheen + crisp animated sun/moon sparkle glints.
          '  vec3 glintNrm = normalize( vec3( -slope.x * 5.6, 1.0, -slope.y * 5.6 ) );',
          '  vec3 refl = reflect( -viewDir, glintNrm );',
          '  float ndr = max( dot( refl, sunDir ), 0.0 );',
          '  float sheen = pow( ndr, 22.0 ) * 0.16;',
          '  float glint = pow( ndr, 86.0 ) * 0.76;',
          '  col += uSunCol * ( sheen + glint ) * mix( 1.0, 0.65, uNight );',
          '  float lap = 0.5 + 0.5 * sin( wxz.x * 0.034 + wxz.y * 0.027 + wt * 1.35 + 2.0 * sin( wxz.x * 0.009 - wxz.y * 0.012 + 0.4 ) );',
          '  float foamEdge = 0.88 + 0.78 * lap;',
          '  float foam = 1.0 - smoothstep( 0.0, foamEdge, depth );',
          '  float froth = 0.5 + 0.5 * sin( wxz.x * 0.115 - wxz.y * 0.092 - wt * 2.7 + 0.5 * sin( wxz.x * 0.032 + wxz.y * 0.041 ) );',
          '  foam = smoothstep( 0.0, 1.0, foam * ( 0.74 + 0.32 * froth ) );',
          '  col = mix( col, foamCol, foam * 0.86 );',
          '  float surfLine = 1.0 - smoothstep( 0.0, 0.28, abs( depth - ( foamEdge + 0.44 + 0.22 * froth ) ) );',
          '  col = mix( col, foamCol, surfLine * 0.28 * smoothstep( 0.42, 1.0, froth ) );',
          '  float alpha = mix( 0.52, 0.94, smoothstep( 0.0, 3.1, depth ) );',
          '  alpha += foam * 0.12;',
          '  alpha *= smoothstep( 0.0, 0.36, depth );',
          '  rsWaterFinal = vec4( col, clamp( alpha, 0.0, 0.98 ) );',
          '}'
        ].join('\n'))
        .replace('#include <output_fragment>', 'gl_FragColor = vec4( rsWaterFinal.rgb, rsWaterFinal.a );');
    };
    mat.customProgramCacheKey = function () { return 'rs-water-v3'; };
    return mat;
  }

  // ======================================================== biome terrain
  // Biome ground palettes: deep, saturated, sunlit OSRS tones. Open ground is
  // lush grass everywhere except the sandy shore; dirt lanes, flagstone pads,
  // mud pools, mossy patches and rock outcrops read as their own surfaces
  // blended over the grass rather than replacing it.
  //   pines     lush emerald grass with warm golden-brown dirt lanes
  //   highlands fresh yellow-green grass plateaus + crisp grey rock outcrops
  //   mirebog   rich mossy olive-teal swamp with soft wet mud pools
  //   ruins     sunlit mossy green turf with weathered moss and stone flecks
  //   shore     warm golden sand with grassy sea-green accents
  const BIOME_LOOK = {
    pines:     { off: 6,   amp: 19, micro: 7,  dirt: '#8e6234', colors: ['#2b7f2c', '#369436', '#226d26', '#4aa33f'] },
    highlands: { off: 12,  amp: 48, micro: 10, dirt: '#989a9c', colors: ['#6b8d69', '#7d9e7c', '#5a7a62', '#a4b8b0'] },
    mirebog:   { off: -22, amp: 6,  micro: 3,  dirt: '#5e5636', colors: ['#3e6e40', '#4b7b46', '#335d38', '#5c844c'] },
    ruins:     { off: 2,   amp: 13, micro: 5,  dirt: '#b89458', colors: ['#6aa840', '#84bb4c', '#5c9a38', '#9ec756'] },
    shore:     { off: -5,  amp: 6,  micro: 3,  dirt: '#c29d60', colors: ['#c8a666', '#d6b674', '#e0c282', '#b6a868'] }
  };
  const BIOME_BLEND = 520;
  const BIOME_IDS = ['pines', 'highlands', 'mirebog', 'ruins', 'shore'];
  const BIOME_PARAMS = BIOME_IDS.map(function (id) { return BIOME_LOOK[id]; });

  // Working-space linear copies of palette hexes, cached once (authored sRGB
  // colours are converted to linear at load so the terrain mesh can blend
  // them without re-parsing CSS strings on every node).
  const _linCache = {};
  function linHex(hex) {
    let c = _linCache[hex];
    if (!c) {
      const col = new THREE.Color();
      col.setStyle(hex);
      c = _linCache[hex] = [col.r, col.g, col.b];
    }
    return c;
  }
  // Overlay tile ids / tint colours: dirt, mud, stone (rock), sand, moss, grass.
  const OVERLAY_TILE = [TILE.dirt, TILE.mud, TILE.stone, TILE.sand, TILE.moss, TILE.grass];
  const OVERLAY_TINT = [
    linHex('#96683a'), linHex('#6d5b38'), linHex('#9ca1a0'),
    linHex('#ccaa62'), linHex('#6b9745'), linHex('#5a9a3e')
  ];
  const TINT_DIRT = linHex('#a97844');
  const TINT_RIVER_SAND = linHex('#ccaa62');
  const TINT_LAKE_SAND = linHex('#ccaa62');
  const TINT_CREEK_BANK = linHex('#a8955a');
  const TINT_MOSS = linHex('#6b9745');
  const TINT_WET = linHex('#8a7444');
  const TINT_ROAD = linHex('#a37d4e');
  // Mountain rock / snow washes: humps read as weathered stone and snow ranges
  // pick up pale snow-dusted caps (plaster atlas cell used as the snow tile).
  const MOUNT_ROCK_TINT = linHex('#9a9ea4');
  const MOUNT_SNOW_TINT = linHex('#e8f2fb');
  const SNOW_TILE = TILE.plaster;
  // Damp shoreline colour blended over sand/soil just above the waterline.
  const WET_SHORE = linHex('#8f7442');

  function biomeGroundTile(id) {
    if (id === 'shore') return TILE.sand;
    return TILE.grass;
  }

  // Polygons + per-polygon edge arrays for signed-distance blending.
  let BIOME_POLYS = null;
  function initBiomePolys() {
    if (BIOME_POLYS) return;
    BIOME_POLYS = [];
    const list = RS.Biomes && RS.Biomes.list ? RS.Biomes.list : [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b.poly || b.poly.length < 3) continue;
      const edges = [];
      for (let k = 0; k < b.poly.length; k++) {
        const a = b.poly[k], c = b.poly[(k + 1) % b.poly.length];
        edges.push({
          ax: a[0], ay: a[1], bx: c[0], by: c[1],
          dx: c[0] - a[0], dy: c[1] - a[1],
          l2: (c[0] - a[0]) * (c[0] - a[0]) + (c[1] - a[1]) * (c[1] - a[1])
        });
      }
      const look = BIOME_LOOK[b.id] || BIOME_LOOK.pines;
      BIOME_POLYS.push({
        id: b.id, edges: edges, look: look,
        pal: look.colors.map(linHex),
        dirtLin: linHex(look.dirt),
        groundTile: biomeGroundTile(b.id)
      });
    }
  }

  // Signed distance to a polygon (positive inside, negative outside).
  function signedDistPoly(px, py, poly) {
    let inside = false;
    let minD2 = Infinity;
    const edges = poly.edges;
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      // distance to edge
      const t = e.l2 > 0 ? clamp(((px - e.ax) * e.dx + (py - e.ay) * e.dy) / e.l2, 0, 1) : 0;
      const ex = e.ax + e.dx * t - px, ey = e.ay + e.dy * t - py;
      const d2 = ex * ex + ey * ey;
      if (d2 < minD2) minD2 = d2;
      // ray crossing
      if ((e.ay > py) !== (e.by > py)) {
        const ix = e.ax + (py - e.ay) * (e.bx - e.ax) / (e.by - e.ay);
        if (px < ix) inside = !inside;
      }
    }
    const d = Math.sqrt(minD2);
    return inside ? d : -d;
  }

  // Biome blend weights + noise field parameters. Module-level scratch.
  const _weights = [];
  let _off = 0, _amp = 17, _micro = 7, _macro = 0, _microN = 0;
  let _curDirt = '#b99a66';

  function computeBase(x, y) {
    const polys = BIOME_POLYS;
    if (!polys || !polys.length) {
      _off = 6; _amp = 17; _micro = 7; _curDirt = '#b17a3f';
      _macro = ((noise(x, y, 3600, 101) - 0.5) * 1.35 + (noise(x, y, 1500, 131) - 0.5) * 0.65);
      _microN = noise(x, y, 680, 202);
      return _off + _amp * _macro + _micro * (_microN - 0.5) * 2;
    }
    let sum = 0;
    let best = -Infinity, bestI = 0;
    for (let i = 0; i < polys.length; i++) {
      const sd = signedDistPoly(x, y, polys[i]);
      let w;
      if (sd >= 0) w = BIOME_BLEND;
      else w = BIOME_BLEND + sd;
      if (w < 0) w = 0;
      _weights[i] = w;
      sum += w;
      if (sd > best) { best = sd; bestI = i; }
    }
    let off = 0, amp = 0, micro = 0;
    if (sum <= 0) {
      const look = polys[bestI].look;
      off = look.off; amp = look.amp; micro = look.micro;
    } else {
      for (let i = 0; i < polys.length; i++) {
        const w = _weights[i] / sum;
        if (w <= 0) continue;
        const look = polys[i].look;
        off += look.off * w;
        amp += look.amp * w;
        micro += look.micro * w;
      }
    }
    _curDirt = polys[bestI].look.dirt;
    _off = off; _amp = amp; _micro = micro;
    _macro = ((noise(x, y, 3600, 101) - 0.5) * 1.35 + (noise(x, y, 1500, 131) - 0.5) * 0.65);
    _microN = noise(x, y, 680, 202);
    return off + amp * _macro + micro * (_microN - 0.5) * 2;
  }

  // ---- river / lake geometry helpers (module level) -----------------------
  let RIVER_SEGS = null;
  function initRiver() {
    if (RIVER_SEGS) return;
    RIVER_SEGS = [];
    const river = RS.RIVER;
    if (!river || !river.points || river.points.length < 2) return;
    for (let i = 0; i < river.points.length - 1; i++) {
      const a = river.points[i], b = river.points[i + 1];
      RIVER_SEGS.push({
        ax: a[0], ay: a[1], bx: b[0], by: b[1],
        dx: b[0] - a[0], dy: b[1] - a[1],
        l2: (b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1])
      });
    }
  }
  // Distance from (x,y) to the river centreline.
  function riverDist(x, y) {
    if (!RIVER_SEGS || !RIVER_SEGS.length) return Infinity;
    let minD2 = Infinity;
    for (let i = 0; i < RIVER_SEGS.length; i++) {
      const s = RIVER_SEGS[i];
      const t = clamp(((x - s.ax) * s.dx + (y - s.ay) * s.dy) / (s.l2 || 1), 0, 1);
      const ex = s.ax + s.dx * t - x, ey = s.ay + s.dy * t - y;
      const d2 = ex * ex + ey * ey;
      if (d2 < minD2) minD2 = d2;
    }
    return Math.sqrt(minD2);
  }

  // Signed distance to the Silverwater lake ellipse edge (negative inside).
  function lakeDist(x, y) {
    const lake = RS.LAKE;
    if (!lake) return Infinity;
    const nx = (x - lake.x) / lake.rx, ny = (y - lake.y) / lake.ry;
    const n = Math.sqrt(nx * nx + ny * ny);
    const minR = Math.min(lake.rx, lake.ry);
    if (n <= 1) return -(1 - n) * minR;
    return (n - 1) * minR;
  }

  // Bridge deck test / signed distance outside the rotated deck rectangle.
  const BRIDGE = RS.BRIDGE || null;
  const BRIDGE_COS = BRIDGE ? Math.cos(BRIDGE.angle) : 1;
  const BRIDGE_SIN = BRIDGE ? Math.sin(BRIDGE.angle) : 0;
  function bridgeDist(x, y) {
    if (!BRIDGE) return Infinity;
    const dx = x - BRIDGE.x, dy = y - BRIDGE.y;
    const lx = dx * BRIDGE_COS + dy * BRIDGE_SIN;
    const ly = -dx * BRIDGE_SIN + dy * BRIDGE_COS;
    const ox = Math.abs(lx) - BRIDGE.length / 2;
    const oy = Math.abs(ly) - BRIDGE.width / 2;
    if (ox <= 0 && oy <= 0) return Math.min(0, Math.max(ox, oy));
    const ex = Math.max(ox, 0), ey = Math.max(oy, 0);
    return Math.sqrt(ex * ex + ey * ey);
  }
  function onBridgeDeck(x, y, margin) {
    if (!BRIDGE) return false;
    const dx = x - BRIDGE.x, dy = y - BRIDGE.y;
    const lx = dx * BRIDGE_COS + dy * BRIDGE_SIN;
    const ly = -dx * BRIDGE_SIN + dy * BRIDGE_COS;
    return Math.abs(lx) <= BRIDGE.length / 2 + (margin || 0) && Math.abs(ly) <= BRIDGE.width / 2 + (margin || 0);
  }

  // ---- tributary creek geometry (from RS.CREEKS) --------------------------
  // Creeks are shallow winding streams that dip the terrain, tint their muddy
  // banks and are crossed by wooden footbridges where a lane or trail meets
  // the water. Segment boxes let height/tint sampling skip distant creeks.
  const CREEKS = RS.CREEKS || [];
  let CREEK_SEGS = null;
  let CREEK_BRIDGES = null;
  function initCreeks() {
    if (CREEK_SEGS) return;
    CREEK_SEGS = [];
    CREEK_BRIDGES = [];
    for (let ci = 0; ci < CREEKS.length; ci++) {
      const cr = CREEKS[ci];
      const pts = cr.points || [];
      const hw = cr.halfWidth || 52;
      const shore = cr.shore || 26;
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        CREEK_SEGS.push({
          ax: a[0], ay: a[1], bx: b[0], by: b[1], dx: dx, dy: dy,
          l2: dx * dx + dy * dy, hw: hw, shore: shore,
          minx: Math.min(a[0], b[0]), maxx: Math.max(a[0], b[0]),
          miny: Math.min(a[1], b[1]), maxy: Math.max(a[1], b[1]),
          creek: cr
        });
      }
      const bridges = cr.bridges || [];
      for (let k = 0; k < bridges.length; k++) {
        const br = bridges[k];
        const ang = br.angle || 0;
        const len = br.length || 150, wid = br.width || 120;
        CREEK_BRIDGES.push({
          creek: cr, x: br.x, y: br.y, angle: ang,
          cs: Math.cos(ang), sn: Math.sin(ang),
          length: len, width: wid, halfL: len / 2, halfW: wid / 2
        });
      }
    }
  }
  // Nearest creek info for (x,y): distance to its centreline plus channel
  // half-width and bank shore width; null when far from every creek.
  function creekNearInfo(x, y) {
    if (!CREEK_SEGS || !CREEK_SEGS.length) return null;
    let best = null, bestD2 = Infinity;
    for (let i = 0; i < CREEK_SEGS.length; i++) {
      const s = CREEK_SEGS[i];
      const m = s.hw + s.shore + 40;
      if (x < s.minx - m || x > s.maxx + m || y < s.miny - m || y > s.maxy + m) continue;
      const t = clamp(((x - s.ax) * s.dx + (y - s.ay) * s.dy) / (s.l2 || 1), 0, 1);
      const ex = s.ax + s.dx * t - x, ey = s.ay + s.dy * t - y;
      const d2 = ex * ex + ey * ey;
      if (d2 < bestD2) { bestD2 = d2; best = s; }
    }
    if (!best) return null;
    return { d: Math.sqrt(bestD2), hw: best.hw, shore: best.shore };
  }
  // True when (x,y) lies on a creek footbridge deck, expanded by `margin`.
  function onFootbridgeDeck(x, y, margin) {
    if (!CREEK_BRIDGES || !CREEK_BRIDGES.length) return false;
    const m = margin || 0;
    for (let i = 0; i < CREEK_BRIDGES.length; i++) {
      const br = CREEK_BRIDGES[i];
      const dx = x - br.x, dy = y - br.y;
      const lx = dx * br.cs + dy * br.sn;
      const ly = -dx * br.sn + dy * br.cs;
      if (Math.abs(lx) <= br.halfL + m && Math.abs(ly) <= br.halfW + m) return true;
    }
    return false;
  }

  // ---- sculpted ponds (visual water basins in the mirebog) -----------------
  // Ponds are placed deterministically inside the mirebog biome: sunken
  // elliptical basins carved into the terrain with a raised rim, a flat water
  // disc and reeds/rocks along the bank.
  let PONDS = null;
  function pondDistance(p, x, y) {
    const dx = x - p.x, dy = y - p.y;
    const lx = dx * p.cs + dy * p.sn;
    const ly = -dx * p.sn + dy * p.cs;
    const nx = lx / p.rx, ny = ly / p.ry;
    const n = Math.sqrt(nx * nx + ny * ny);
    return (n - 1) * Math.min(p.rx, p.ry);
  }
  function pondNorm(p, x, y) {
    const dx = x - p.x, dy = y - p.y;
    const lx = dx * p.cs + dy * p.sn;
    const ly = -dx * p.sn + dy * p.cs;
    const nx = lx / p.rx, ny = ly / p.ry;
    return Math.sqrt(nx * nx + ny * ny);
  }
  function pondNearInfo(x, y) {
    if (!PONDS || !PONDS.length) return null;
    let best = null, bestD = Infinity;
    for (let i = 0; i < PONDS.length; i++) {
      const p = PONDS[i];
      const m = Math.max(p.rx, p.ry) * 1.6 + 40;
      if (x < p.x - m || x > p.x + m || y < p.y - m || y > p.y + m) continue;
      const d = pondDistance(p, x, y);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (!best || bestD > Math.max(best.rx, best.ry) * 1.4) return null;
    return { p: best, d: bestD, n: pondNorm(best, x, y) };
  }
  function pondDist(x, y) {
    if (!PONDS || !PONDS.length) return Infinity;
    let minD = Infinity;
    for (let i = 0; i < PONDS.length; i++) {
      const p = PONDS[i];
      const m = Math.max(p.rx, p.ry) * 1.6 + 40;
      if (x < p.x - m || x > p.x + m || y < p.y - m || y > p.y + m) continue;
      const d = pondDistance(p, x, y);
      if (d < minD) minD = d;
    }
    return minD;
  }
  function pondNormAt(x, y) {
    if (!PONDS || !PONDS.length) return 0;
    let best = 0;
    for (let i = 0; i < PONDS.length; i++) {
      const p = PONDS[i];
      const m = Math.max(p.rx, p.ry) * 1.6 + 40;
      if (x < p.x - m || x > p.x + m || y < p.y - m || y > p.y + m) continue;
      const n = pondNorm(p, x, y);
      if (n < 1.6 && n > best) best = n;
    }
    return best;
  }
  function pondTintAt(x, y, out) {
    if (!PONDS || !PONDS.length) return false;
    const pi = pondNearInfo(x, y);
    if (!pi || pi.n > 1.55) return false;
    out[0] = pi.p;
    return true;
  }

  function initPonds(world) {
    PONDS = [];
    if (!world || world.isDungeon) return;
    if (!RS.Biomes || !RS.Biomes.get || !RS.Biomes.inPoly) return;
    const biome = RS.Biomes.get('mirebog');
    if (!biome || !biome.poly) return;
    const inPoly = RS.Biomes.inPoly;
    const lake = RS.LAKE;
    const seed = world.seed || 1;
    const cand = [
      [1550, 11150, 235, 150, 0.32],
      [3450, 9900, 200, 132, -0.38],
      [2700, 14350, 250, 160, 0.18],
      [900, 14400, 170, 118, -0.55],
      [4450, 14250, 185, 128, 0.72],
      [1400, 12700, 150, 110, 0.12],
      [5200, 13300, 190, 124, -0.22],
      [3650, 12000, 160, 112, 0.44],
      [600, 10100, 190, 125, -0.3],
      [2200, 9200, 210, 135, 0.4],
      [4900, 9600, 200, 128, -0.15],
      [7300, 9500, 190, 125, 0.5],
      [1750, 14600, 200, 130, 0.25],
      [3300, 15200, 210, 135, -0.35]
    ];
    const props = world.props || [];
    const pois = world.pois || [];
    for (let i = 0; i < cand.length; i++) {
      const c = cand[i];
      const x = c[0] + (hash(i, 1, seed) - 0.5) * 160;
      const y = c[1] + (hash(i, 2, seed) - 0.5) * 160;
      const rx = c[2], ry = c[3], rot = c[4];
      // Must sit fully inside the mirebog biome.
      if (!inPoly(biome.poly, x, y)) continue;
      if (!inPoly(biome.poly, x + rx * 1.35, y) || !inPoly(biome.poly, x - rx * 1.35, y) ||
          !inPoly(biome.poly, x, y + ry * 1.35) || !inPoly(biome.poly, x, y - ry * 1.35)) continue;
      // roadDist() clamps at ROAD_RANGE, so scan the sampled road points
      // directly for a wide clearance test around the pond.
      {
        const clear = rx + 300;
        const clear2 = clear * clear;
        let roadClash = false;
        for (let ci = 0; ci < ROAD_GRID.length; ci++) {
          const cell = ROAD_GRID[ci];
          if (!cell) continue;
          for (let k = 0; k < cell.length; k += 2) {
            const dx = cell[k] - x, dy = cell[k + 1] - y;
            if (dx * dx + dy * dy < clear2) { roadClash = true; break; }
          }
          if (roadClash) break;
        }
        if (roadClash) continue;
      }
      if (RS.RIVER && RIVER_SEGS && RIVER_SEGS.length && riverDist(x, y) < rx + 300) continue;
      if (lake && lakeDist(x, y) < rx + 320) continue;
      if (CREEK_SEGS && CREEK_SEGS.length) {
        const ci = creekNearInfo(x, y);
        if (ci && ci.d < rx + ci.hw + ci.shore + 60) continue;
      }
      if (world.nearLandmark && world.nearLandmark(x, y, 140)) continue;
      const cs = Math.cos(rot), sn = Math.sin(rot);
      const p = { x: x, y: y, rx: rx, ry: ry, rot: rot, cs: cs, sn: sn };
      let clash = false;
      for (let k = 0; k < pois.length; k++) {
        const q = pois[k];
        if (Math.hypot(q.x - x, q.y - y) < rx + 220) { clash = true; break; }
      }
      if (clash) continue;
      for (let k = 0; k < PONDS.length; k++) {
        const q = PONDS[k];
        if (Math.hypot(q.x - x, q.y - y) < (rx + q.rx) + 420) { clash = true; break; }
      }
      if (clash) continue;
      // Keep ponds clear of flagstone pads / outcrops so the flat pad mesh
      // never cuts a hole through the carved basin.
      const patches = world.floorPatches || [];
      for (let k = 0; k < patches.length; k++) {
        const e = patches[k];
        if (!e || e.kind === 'bridge' || e.town) continue;
        const pr = Math.max(e.rx || 0, e.ry || 0);
        const dx = e.x - x, dy = e.y - y;
        const lx = dx * cs + dy * sn;
        const ly = -dx * sn + dy * cs;
        if (Math.abs(lx) < rx + pr + 24 && Math.abs(ly) < ry + pr + 24) { clash = true; break; }
      }
      if (clash) continue;
      const mudPools = world.mudPools || [];
      for (let k = 0; k < mudPools.length; k++) {
        const m = mudPools[k];
        if (Math.hypot(m.x - x, m.y - y) < rx + 130) { clash = true; break; }
      }
      if (clash) continue;
      for (let k = 0; k < props.length; k++) {
        const pr = props[k];
        if (!pr || pr.fireOnly) continue;
        if (pondNorm(p, pr.x, pr.y) < 1.16) { clash = true; break; }
      }
      if (clash) continue;
      p.level = computeBase(x, y) - 5.0;
      PONDS.push(p);
    }
  }

  // Coarse indexes for the terrain-height pass: mud pools (240px cells) and
  // flagstone pads (480px cells) so each grid corner tests only nearby shapes.
  const MUD_CELL = 240;
  let MUD_COLS = 0, MUD_ROWS = 0, MUD_GRID = null;
  const PAD_CELL = 480;
  let PAD_COLS = 0, PAD_ROWS = 0, PAD_GRID = null;
  function buildTerrainIndexes(world) {
    const w = world.w, h = world.h;
    MUD_COLS = Math.ceil(w / MUD_CELL); MUD_ROWS = Math.ceil(h / MUD_CELL);
    MUD_GRID = new Array(MUD_COLS * MUD_ROWS);
    const pools = world.mudPools || [];
    for (let i = 0; i < pools.length; i++) {
      const p = pools[i];
      const r = Math.max(p.rx, p.ry);
      const x0 = clamp(Math.floor((p.x - r) / MUD_CELL), 0, MUD_COLS - 1);
      const x1 = clamp(Math.floor((p.x + r) / MUD_CELL), 0, MUD_COLS - 1);
      const y0 = clamp(Math.floor((p.y - r) / MUD_CELL), 0, MUD_ROWS - 1);
      const y1 = clamp(Math.floor((p.y + r) / MUD_CELL), 0, MUD_ROWS - 1);
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const idx = gy * MUD_COLS + gx;
          let cell = MUD_GRID[idx];
          if (!cell) { cell = []; MUD_GRID[idx] = cell; }
          cell.push(p);
        }
      }
    }
    PAD_COLS = Math.ceil(w / PAD_CELL); PAD_ROWS = Math.ceil(h / PAD_CELL);
    PAD_GRID = new Array(PAD_COLS * PAD_ROWS);
    const patches = world.floorPatches || [];
    for (let i = 0; i < patches.length; i++) {
      const e = patches[i];
      if (!e || e.kind === 'bridge') continue;
      const r = Math.max(e.rx || 0, e.ry || 0) * 1.25 + 1;
      if (r <= 1) continue;
      const x0 = clamp(Math.floor((e.x - r) / PAD_CELL), 0, PAD_COLS - 1);
      const x1 = clamp(Math.floor((e.x + r) / PAD_CELL), 0, PAD_COLS - 1);
      const y0 = clamp(Math.floor((e.y - r) / PAD_CELL), 0, PAD_ROWS - 1);
      const y1 = clamp(Math.floor((e.y + r) / PAD_CELL), 0, PAD_ROWS - 1);
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const idx = gy * PAD_COLS + gx;
          let cell = PAD_GRID[idx];
          if (!cell) { cell = []; PAD_GRID[idx] = cell; }
          cell.push(e);
        }
      }
    }
  }

  // Road index: sampled road points in a coarse grid for fast proximity tests.
  const ROAD_TOL = 120;
  const ROAD_BLEND = 110;
  const ROAD_RANGE = ROAD_TOL + ROAD_BLEND;   // 230 < CELL so 1-cell neighbours suffice
  let ROAD_COLS = 100, ROAD_ROWS = 67, ROAD_GRID = null;
  function buildRoadIndex(world) {
    ROAD_COLS = Math.ceil(world.w / ROAD_CELL);
    ROAD_ROWS = Math.ceil(world.h / ROAD_CELL);
    ROAD_GRID = new Array(ROAD_COLS * ROAD_ROWS);
    const paths = world.paths || [];
    for (let pi = 0; pi < paths.length; pi++) {
      const pts = paths[pi];
      if (!pts || pts.length < 2) continue;
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const n = Math.max(1, Math.ceil(len / 80));
        for (let j = 0; j <= n; j++) {
          const t = j / n;
          const px = a[0] + dx * t, py = a[1] + dy * t;
          const cx = clamp(Math.floor(px / ROAD_CELL), 0, ROAD_COLS - 1);
          const cy = clamp(Math.floor(py / ROAD_CELL), 0, ROAD_ROWS - 1);
          const idx = cy * ROAD_COLS + cx;
          let cell = ROAD_GRID[idx];
          if (!cell) { cell = []; ROAD_GRID[idx] = cell; }
          cell.push(px, py);
        }
      }
    }
    initPonds(world);
    buildTerrainIndexes(world);
  }
  function roadDist(x, y) {
    if (!ROAD_GRID) return Infinity;
    const cx = clamp(Math.floor(x / ROAD_CELL), 0, ROAD_COLS - 1);
    const cy = clamp(Math.floor(y / ROAD_CELL), 0, ROAD_ROWS - 1);
    const d2Lim = ROAD_RANGE * ROAD_RANGE;
    let minD2 = d2Lim;
    for (let gy = Math.max(0, cy - 1); gy <= Math.min(ROAD_ROWS - 1, cy + 1); gy++) {
      for (let gx = Math.max(0, cx - 1); gx <= Math.min(ROAD_COLS - 1, cx + 1); gx++) {
        const cell = ROAD_GRID[gy * ROAD_COLS + gx];
        if (!cell) continue;
        for (let i = 0; i < cell.length; i += 2) {
          const dx = cell[i] - x, dy = cell[i + 1] - y;
          const d2 = dx * dx + dy * dy;
          if (d2 < minD2) minD2 = d2;
        }
      }
    }
    return Math.sqrt(minD2);
  }
  function roadWeight(x, y) {
    const d = roadDist(x, y);
    if (d <= ROAD_TOL) return 1;
    if (d >= ROAD_RANGE) return 0;
    return 1 - smoothstep((d - ROAD_TOL) / ROAD_BLEND);
  }
  // Distance to the nearest road sample capped at ROAD_CUT + ROAD_CUT_FADE
  // (scans a 7x7 block of ROAD_GRID cells). Only called where a mountain
  // hump actually exists, to cut the hump away from road ribbons.
  function roadFarDist(x, y) {
    if (!ROAD_GRID) return 10000;
    const lim = RS.Mountains.ROAD_CUT + RS.Mountains.ROAD_CUT_FADE;
    const cx = clamp(Math.floor(x / ROAD_CELL), 0, ROAD_COLS - 1);
    const cy = clamp(Math.floor(y / ROAD_CELL), 0, ROAD_ROWS - 1);
    let minD2 = lim * lim;
    for (let gy = Math.max(0, cy - 3); gy <= Math.min(ROAD_ROWS - 1, cy + 3); gy++) {
      for (let gx = Math.max(0, cx - 3); gx <= Math.min(ROAD_COLS - 1, cx + 3); gx++) {
        const cell = ROAD_GRID[gy * ROAD_COLS + gx];
        if (!cell) continue;
        for (let i = 0; i < cell.length; i += 2) {
          const dx = cell[i] - x, dy = cell[i + 1] - y;
          const d2 = dx * dx + dy * dy;
          if (d2 < minD2) minD2 = d2;
        }
      }
    }
    return Math.sqrt(minD2);
  }
  function roadHumpDamp(x, y) {
    if (!RS.Mountains) return 1;
    const cut = RS.Mountains.ROAD_CUT;
    const range = cut + RS.Mountains.ROAD_CUT_FADE;
    const d = roadFarDist(x, y);
    if (d >= range) return 1;
    if (d <= cut) return 0;
    return smoothstep((d - cut) / RS.Mountains.ROAD_CUT_FADE);
  }

  // Pads: ellipse patches built from floorPatches. Pad heights precomputed.
  function padHeightFor(x, y) { return computeBase(x, y) + 0.4; }

  // Height field for the terrain grid corners. Order: biome base → road
  // flattening → creek channels → sculpted river/lake banks → pond basins →
  // bridge deck → flagstone pads → mud sag.
  let _bridgeH = null;
  function computeHeight(x, y, world) {
    if (world && world.isDungeon) return 0;
    let h = computeBase(x, y);
    const smoothH = _off + _amp * _macro * 0.55 + 1.2;

    // Road flattening.
    const rw = roadWeight(x, y);
    if (rw > 0) h = h * (1 - rw) + smoothH * rw;

    // Mountain humps: terraced ranges, peaks and their shoulders rise above
    // the surrounding ground. Pads attenuate the hump to zero; a road cut
    // (ROAD_CUT wide, fading over ROAD_CUT_FADE) keeps lanes and the pass
    // road flat where they skirt the foot of a range.
    if (RS.Mountains) {
      const mi = RS.Mountains.at(x, y);
      if (mi.raw > 0.01) {
        const md = roadHumpDamp(x, y);
        if (md > 0) h += mi.h * md;
      }
    }

    // Tributary creek channels: a shallow winding stream sunk into the ground
    // with soft shoulders; dampened under road ribbons so crossings stay flat.
    if (CREEK_SEGS && CREEK_SEGS.length) {
      const ci = creekNearInfo(x, y);
      if (ci) {
        const inner = ci.hw * 0.58;
        let dip = 0;
        if (ci.d <= inner) dip = 6.4;
        else if (ci.d <= ci.hw) dip = 6.4 - 0.6 * smoothstep((ci.d - inner) / (ci.hw - inner));
        else if (ci.d < ci.hw + ci.shore) dip = 5.8 * (1 - smoothstep((ci.d - ci.hw) / ci.shore));
        if (dip > 0) h -= dip * (1 - rw * 0.9);
      }
    }

    // River channel: carved bed shelf, a quick-rising bank rim at least 1.8px
    // above the waterline (so the water never floats over low bog ground) and
    // a soft organic blend back into the surrounding terrain.
    const river = RS.RIVER;
    if (river && RIVER_SEGS && RIVER_SEGS.length) {
      const d = riverDist(x, y);
      const hw = river.halfWidth || 150;
      const shore = river.shoreWidth || 90;
      const bedInner = hw - 36;
      const rimW = 70;
      const platW = 120;   // crest bench wide enough that the 120px mesh grid always samples it
      const bedY = WATER_Y - 13.2;
      const shelfY = WATER_Y - 1.4;
      const crest = Math.max(h, WATER_Y + 2.2);
      if (d <= bedInner) {
        h = bedY;
      } else if (d <= hw) {
        const t = smoothstep((d - bedInner) / 36);
        h = bedY + (shelfY - bedY) * t;
      } else if (d <= hw + rimW) {
        const u = clamp((d - hw) / rimW, 0, 1);
        const t = 1 - (1 - u) * (1 - u);
        h = shelfY + (crest - shelfY) * t;
      } else if (d <= hw + rimW + platW) {
        h = crest;
      } else if (d < hw + rimW + platW + shore) {
        const t = smoothstep((d - hw - rimW - platW) / shore);
        h = crest + (h - crest) * t;
      }
    }

    // Silverwater lake basin and sculpted shore rim.
    const lake = RS.LAKE;
    if (lake) {
      const d = lakeDist(x, y);
      const shore = lake.shore || 130;
      const rimW = 48;
      const bedY = WATER_Y - 13.2;
      const shelfY = WATER_Y - 1.4;
      const crest = Math.max(h, WATER_Y + 2.2);
      if (d <= -90) {
        h = bedY;
      } else if (d <= 0) {
        const t = smoothstep((d + 90) / 90);
        h = bedY + (shelfY - bedY) * t;
      } else if (d <= rimW) {
        const u = clamp(d / rimW, 0, 1);
        const t = 1 - (1 - u) * (1 - u);
        h = shelfY + (crest - shelfY) * t;
      } else if (d <= rimW + 18) {
        h = crest;
      } else if (d < rimW + 18 + shore) {
        const t = smoothstep((d - rimW - 18) / shore);
        h = crest + (h - crest) * t;
      }
    }

    // Pond basins (mirebog pools): shallow carved basin with a quick-rising
    // rim that meets the surrounding terrain.
    if (PONDS && PONDS.length) {
      const pi = pondNearInfo(x, y);
      if (pi) {
        const n = pi.n;
        if (n <= 1) {
          const q = 1 - n;
          h = pi.p.level - 2.2 * q * q;
        } else if (n < 1.6) {
          const u = clamp((n - 1) / 0.6, 0, 1);
          const t = u * (2 - u);
          h = pi.p.level + (h - pi.p.level) * t;
        }
      }
    }

    // Bridge deck.
    if (BRIDGE) {
      if (_bridgeH === null) _bridgeH = computeBase(BRIDGE.x, BRIDGE.y) + 6;
      const bd = bridgeDist(x, y);
      if (bd <= 0) h = _bridgeH;
      else if (bd < 80) {
        const t = smoothstep(bd / 80);
        h = _bridgeH + (h - _bridgeH) * t;
      }
    }

    // Flagstone pads (grid-accelerated: only nearby pads are tested).
    const patches = world && world.floorPatches ? world.floorPatches : null;
    if (patches) {
      let padList = patches;
      if (PAD_GRID) {
        const cxP = clamp(Math.floor(x / PAD_CELL), 0, PAD_COLS - 1);
        const cyP = clamp(Math.floor(y / PAD_CELL), 0, PAD_ROWS - 1);
        padList = PAD_GRID[cyP * PAD_COLS + cxP] || null;
      }
      if (padList) for (let i = 0; i < padList.length; i++) {
        const e = padList[i];
        if (e.kind === 'bridge') continue;
        const dx = x - e.x, dy = y - e.y;
        const lx = dx * e.cs + dy * e.sn;
        const ly = -dx * e.sn + dy * e.cs;
        const nx = lx / e.rx, ny = ly / e.ry;
        const n2 = nx * nx + ny * ny;
        if (n2 > 1.25) continue;
        const n = Math.sqrt(n2);
        let w;
        if (n <= 1) w = 1;
        else w = 1 - smoothstep((n - 1) / 0.25);
        if (w <= 0) continue;
        const ph = e.h !== undefined ? e.h : padHeightFor(e.x, e.y);
        h = h + (ph - h) * w;
      }
    }

    // Mirebog mud pools sag slightly (never inside a pond's carved rim, which
    // would dip the bank below the pond waterline and expose the disc edge).
    if (world && world.mudAt) {
      let muddy = false;
      if (MUD_GRID) {
        const cxM = clamp(Math.floor(x / MUD_CELL), 0, MUD_COLS - 1);
        const cyM = clamp(Math.floor(y / MUD_CELL), 0, MUD_ROWS - 1);
        const mudList = MUD_GRID[cyM * MUD_COLS + cxM];
        if (mudList) {
          for (let i = 0; i < mudList.length; i++) {
            const p = mudList[i];
            const dx = x - p.x, dy = y - p.y;
            const lx = dx * p.cs + dy * p.sn;
            const ly = -dx * p.sn + dy * p.cs;
            if ((lx * lx) / (p.rx * p.rx) + (ly * ly) / (p.ry * p.ry) <= 1) { muddy = true; break; }
          }
        }
      } else {
        muddy = !!world.mudAt(x, y);
      }
      if (muddy) {
        const piM = pondNearInfo(x, y);
        if (!(piM && piM.n < 1.55)) h -= 3.5;
      }
    }
    return h;
  }

  // ---- build terrain / roads / water / pads --------------------------------

  // Smooth ground normal from the terrain height grid (finite differences of
  // meshHeightRaw). Used by draped meshes (roads, pads, mud, fields) so they
  // share the terrain's lighting instead of flat shading.
  function terrainNormalAt(scene3d, x, y, out) {
    const e = 90;
    const hx0 = scene3d.meshHeightRaw(x - e, y), hx1 = scene3d.meshHeightRaw(x + e, y);
    const hy0 = scene3d.meshHeightRaw(x, y - e), hy1 = scene3d.meshHeightRaw(x, y + e);
    const nx = -(hx1 - hx0) / (2 * e), nz = -(hy1 - hy0) / (2 * e);
    const inv = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
    out[0] = nx * inv; out[1] = inv; out[2] = nz * inv;
    return out;
  }

  // ---- terrain node evaluation --------------------------------------------
  // Evaluates one ground point: blended biome colour, its biome ground tile, a
  // secondary tile (neighbour biome ground tile or feature overlay) and the
  // blend weight between the two tiles. Results land in the scratch object
  // `_tn` (no per-node allocation).
  const _tn = { r: 0, g: 0, b: 0, tile: TILE.grass, tile2: TILE.grass, altW: 0 };
  function terrainNode(x, y, world) {
    const polys = BIOME_POLYS;
    let w1 = -1, i1 = 0, w2 = -1, i2 = 0, sum = 0;
    if (polys && polys.length) {
      for (let i = 0; i < polys.length; i++) {
        const sd = signedDistPoly(x, y, polys[i]);
        const w = sd >= 0 ? BIOME_BLEND : Math.max(0, BIOME_BLEND + sd);
        _weights[i] = w;
        sum += w;
        if (w > w1) { w2 = w1; i2 = i1; w1 = w; i1 = i; }
        else if (w > w2) { w2 = w; i2 = i; }
      }
    }
    const dom = polys && polys.length ? polys[i1] : null;
    const tone = noise(x, y, 850, 777) * 3.999;
    const idx = clamp(Math.floor(tone), 0, 3);
    const cn = noise(x, y, 380, 555);
    // Broad soft light/shade patches plus a finer turf mottling so grass
    // reads as natural sunlit turf rather than a flat uniform wash.
    const micro = noise(x, y, 150, 717);
    const v = 0.87 + 0.19 * cn + 0.06 * micro;
    let r = 0, g = 0, b = 0;
    if (sum > 0) {
      for (let i = 0; i < polys.length; i++) {
        const w = _weights[i];
        if (w <= 0) continue;
        const wn = w / sum;
        const pc = polys[i].pal[idx];
        r += pc[0] * wn; g += pc[1] * wn; b += pc[2] * wn;
      }
    } else if (dom) {
      const pc = dom.pal[idx];
      r = pc[0]; g = pc[1]; b = pc[2];
    }
    r *= v; g *= v; b *= v;

    // Primary ground tile (dominant biome) and optional border cross-fade tile.
    const tile = dom ? dom.groundTile : TILE.grass;
    let tile2 = tile, altW = 0;
    if (polys && polys.length && sum > 0 && i2 !== i1 && polys[i2].groundTile !== tile) {
      tile2 = polys[i2].groundTile;
      altW = clamp((_weights[i2] / sum) * 1.6, 0, 0.88);
    }

    // Biome presence weights (for biome-flavoured organic patches).
    let wPines = 0, wHigh = 0, wMire = 0, wRuins = 0, wShore = 0;
    if (sum > 0) {
      for (let i = 0; i < polys.length; i++) {
        const wn = _weights[i] / sum;
        if (wn <= 0) continue;
        const id = polys[i].id;
        if (id === 'pines') wPines += wn;
        else if (id === 'highlands') wHigh += wn;
        else if (id === 'mirebog') wMire += wn;
        else if (id === 'ruins') wRuins += wn;
        else if (id === 'shore') wShore += wn;
      }
    }

    // ---- overlays: worn dirt shoulders/banks, sand shores, rock, mud, moss --
    // The dirt texture under the lane fades out just past the ribbon edge so
    // the road's grassy shoulders sit on grass, not on a dirt-textured verge.
    const rd = roadDist(x, y);
    let ovDirt = rd >= 90 ? 0 : (rd <= 40 ? 0.9 : 0.9 * (1 - smoothstep(clamp((rd - 40) / 50, 0, 1))));
    let ovMud = 0, ovRock = 0, ovSand = 0, ovMoss = 0, ovGrass = 0;
    // Damp band hugging every waterline (0 → dry ground, 1 → wet shoreline).
    let wet = 0;

    // Sandy shore bands around the river and the Silverwater lake.
    const river = RS.RIVER;
    if (river && RIVER_SEGS && RIVER_SEGS.length) {
      const d = riverDist(x, y);
      const hw = river.halfWidth || 150;
      const shore = river.shoreWidth || 90;
      const rimW = 70;
      const platW = 120;
      const end = hw + rimW + platW + shore + 46;
      if (d > hw - 8 && d < end) {
        const t = clamp((d - hw - rimW) / (platW + shore + 46), 0, 1);
        const nz = noise(x, y, 260, 61);
        ovSand = Math.max(ovSand, (1 - smoothstep(t)) * (0.62 + 0.44 * nz));
      }
      if (d > hw && d < hw + rimW) wet = clamp(1 - (d - hw - 8) / 38, 0, 1);
    }
    const lake = RS.LAKE;
    if (lake) {
      const d = lakeDist(x, y);
      const shore = lake.shore || 130;
      const rimW = 48;
      const end = rimW + 18 + shore + 46;
      if (d > -8 && d < end) {
        const t = clamp((d - rimW - 18) / (shore + 46), 0, 1);
        const nz = noise(x, y, 260, 61);
        ovSand = Math.max(ovSand, (1 - smoothstep(t)) * (0.68 + 0.44 * nz));
      }
      if (d > 6 && d < rimW + 16) wet = Math.max(wet, clamp(1 - (d - 8) / 40, 0, 1));
    }

    // Creek muddy banks.
    if (CREEK_SEGS && CREEK_SEGS.length) {
      const ci = creekNearInfo(x, y);
      if (ci && ci.d > ci.hw - 20 && ci.d < ci.hw + ci.shore + 44) {
        const t = clamp((ci.d - ci.hw + 4) / (ci.shore + 38), 0, 1);
        ovDirt = Math.max(ovDirt, 0.58 * (1 - smoothstep(t)));
        wet = Math.max(wet, clamp(1 - (ci.d - ci.hw - ci.shore * 0.5) / (ci.shore * 1.2), 0, 1));
      }
    }

    // Pond basins and muddy rims: muddy bed under the water, then a soft
    // earth bank fading back into the bog turf past the rim.
    if (PONDS && PONDS.length) {
      const pi = pondNearInfo(x, y);
      if (pi && pi.n < 1.64) {
        const t = clamp((pi.n - 1.0) / 0.56, 0, 1);
        const rim = 0.78 * (1 - smoothstep(t));
        const mw = (pi.n <= 1.0 ? 0.92 : rim) * (0.72 + 0.4 * noise(x, y, 300, 91));
        ovMud = Math.max(ovMud, Math.min(0.95, mw));
        wet = Math.max(wet, clamp(1 - (pi.n - 1.0) / 0.45, 0, 1));
      }
    }

    // Biome-flavoured organic patches driven by smooth noise fields.
    const n1 = noise(x, y, 520, 404);
    const n2 = noise(x, y, 420, 901);
    const n3 = noise(x, y, 380, 505);
    ovMud = Math.max(ovMud, wMire * smoothstep(clamp((n1 - 0.56) / 0.32, 0, 1)) * 0.62);
    ovRock = Math.max(ovRock, wHigh * smoothstep(clamp((n2 - 0.60) / 0.34, 0, 1)) * 0.68);
    ovMoss = Math.max(ovMoss, wRuins * smoothstep(clamp((n3 - 0.52) / 0.36, 0, 1)) * 0.64);
    // Ruined Haven: small weathered stone flecks woven into the mossy turf.
    ovRock = Math.max(ovRock, wRuins * smoothstep(clamp((n2 - 0.68) / 0.28, 0, 1)) * 0.34);
    ovDirt = Math.max(ovDirt, wPines * smoothstep(clamp((n2 - 0.70) / 0.28, 0, 1)) * 0.30);
    ovGrass = Math.max(ovGrass, wShore * smoothstep(clamp((n3 - 0.54) / 0.36, 0, 1)) * 0.62);

    // Mountain rock / snow: humps read as weathered stone on the shoulders and
    // snow-dusted caps on the snow ranges (Frostpeak North Wall, Frostpeak
    // Summit, Frostpeak Ridge, Sunward East Wall).
    let ovSnow = 0;
    if (RS.Mountains) {
      const mi = RS.Mountains.at(x, y);
      if (mi.raw > 0.01) {
        const md = roadHumpDamp(x, y);
        if (md > 0) {
          const mh = mi.h * md;
          const rel = clamp(mh / mi.H, 0, 1);
          const rk = 0.42 + 0.52 * smoothstep(clamp((rel - 0.24) / 0.30, 0, 1));
          ovRock = Math.max(ovRock, rk);
          if (mi.snow) ovSnow = smoothstep(clamp((rel - 0.50) / 0.34, 0, 1)) * 0.95;
        }
      }
    }

    // Tint the blended biome colour with each overlay's earth tone.
    let t = ovDirt * 0.88;
    if (t > 0) { r = r * (1 - t) + OVERLAY_TINT[0][0] * t; g = g * (1 - t) + OVERLAY_TINT[0][1] * t; b = b * (1 - t) + OVERLAY_TINT[0][2] * t; }
    t = ovMud * 0.8;
    if (t > 0) { r = r * (1 - t) + OVERLAY_TINT[1][0] * t; g = g * (1 - t) + OVERLAY_TINT[1][1] * t; b = b * (1 - t) + OVERLAY_TINT[1][2] * t; }
    t = ovRock * 0.7;
    if (t > 0) { r = r * (1 - t) + OVERLAY_TINT[2][0] * t; g = g * (1 - t) + OVERLAY_TINT[2][1] * t; b = b * (1 - t) + OVERLAY_TINT[2][2] * t; }
    t = ovSand * 0.82;
    if (t > 0) { r = r * (1 - t) + OVERLAY_TINT[3][0] * t; g = g * (1 - t) + OVERLAY_TINT[3][1] * t; b = b * (1 - t) + OVERLAY_TINT[3][2] * t; }
    t = ovMoss * 0.72;
    if (t > 0) { r = r * (1 - t) + OVERLAY_TINT[4][0] * t; g = g * (1 - t) + OVERLAY_TINT[4][1] * t; b = b * (1 - t) + OVERLAY_TINT[4][2] * t; }
    t = ovGrass * 0.6;
    if (t > 0) { r = r * (1 - t) + OVERLAY_TINT[5][0] * t; g = g * (1 - t) + OVERLAY_TINT[5][1] * t; b = b * (1 - t) + OVERLAY_TINT[5][2] * t; }
    t = ovSnow * 0.86;
    if (t > 0) { r = r * (1 - t) + MOUNT_SNOW_TINT[0] * t; g = g * (1 - t) + MOUNT_SNOW_TINT[1] * t; b = b * (1 - t) + MOUNT_SNOW_TINT[2] * t; }
    // Damp shoreline band: darker wet sand/soil just above the waterline.
    if (wet > 0) {
      const w = wet * 0.74;
      r = r * (1 - w) + WET_SHORE[0] * w; g = g * (1 - w) + WET_SHORE[1] * w; b = b * (1 - w) + WET_SHORE[2] * w;
    }

    // Pick the strongest overlay: it becomes the secondary tile when it beats
    // the biome border cross-fade.
    let ovW = ovDirt, ovT = OVERLAY_TILE[0];
    if (ovMud > ovW) { ovW = ovMud; ovT = OVERLAY_TILE[1]; }
    if (ovRock > ovW) { ovW = ovRock; ovT = OVERLAY_TILE[2]; }
    if (ovSand > ovW) { ovW = ovSand; ovT = OVERLAY_TILE[3]; }
    if (ovMoss > ovW) { ovW = ovMoss; ovT = OVERLAY_TILE[4]; }
    if (ovGrass > ovW) { ovW = ovGrass; ovT = OVERLAY_TILE[5]; }
    if (ovSnow > ovW) { ovW = ovSnow; ovT = SNOW_TILE; }
    if (ovW > altW) { tile2 = ovT; altW = clamp(ovW, 0, 0.92); }

    _tn.r = r; _tn.g = g; _tn.b = b;
    _tn.tile = tile; _tn.tile2 = tile2; _tn.altW = altW;
    return _tn;
  }

  function buildTerrainMesh(world, scene3d) {
    const cols = Math.ceil(world.w / CELL);
    const rows = Math.ceil(world.h / CELL);
    scene3d._gridCols = cols;
    scene3d._gridRows = rows;

    // Precompute pad + bridge deck heights once (cheap) so corner height
    // evaluation doesn't recompute biome noise per pad.
    const patches = world.floorPatches || [];
    for (let i = 0; i < patches.length; i++) {
      const e = patches[i];
      if (e.kind === 'bridge') continue;
      e.h = padHeightFor(e.x, e.y);
    }
    _bridgeH = BRIDGE ? computeBase(BRIDGE.x, BRIDGE.y) + 6 : null;

    const stride = cols + 1;
    const nodeCount = stride * (rows + 1);
    const hgrid = new Float32Array(nodeCount);
    const colGrid = new Float32Array(nodeCount * 3);
    const altWGrid = new Float32Array(nodeCount);
    const altTileGrid = new Uint8Array(nodeCount);
    const domTileGrid = new Uint8Array(nodeCount);
    for (let gy = 0; gy <= rows; gy++) {
      for (let gx = 0; gx <= cols; gx++) {
        const x = Math.min(world.w, gx * CELL);
        const y = Math.min(world.h, gy * CELL);
        const ni = gy * stride + gx;
        hgrid[ni] = computeHeight(x, y, world);
        const tn = terrainNode(x, y, world);
        colGrid[ni * 3] = tn.r; colGrid[ni * 3 + 1] = tn.g; colGrid[ni * 3 + 2] = tn.b;
        altWGrid[ni] = tn.altW;
        altTileGrid[ni] = tn.tile2;
        domTileGrid[ni] = tn.tile;
      }
    }
    scene3d._hgrid = hgrid;

    // Smooth per-node normals from the height grid.
    const gridNrm = new Float32Array(nodeCount * 3);
    for (let gy = 0; gy <= rows; gy++) {
      for (let gx = 0; gx <= cols; gx++) {
        const xm = gx > 0 ? gx - 1 : gx, xp = gx < cols ? gx + 1 : gx;
        const ym = gy > 0 ? gy - 1 : gy, yp = gy < rows ? gy + 1 : gy;
        const spanX = (xp - xm) * CELL || CELL, spanY = (yp - ym) * CELL || CELL;
        const hL = hgrid[gy * stride + xm], hR = hgrid[gy * stride + xp];
        const hU = hgrid[ym * stride + gx], hD = hgrid[yp * stride + gx];
        const nx = -(hR - hL) / spanX, nz = -(hD - hU) / spanY;
        const inv = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
        const gi = (gy * stride + gx) * 3;
        gridNrm[gi] = nx * inv; gridNrm[gi + 1] = inv; gridNrm[gi + 2] = nz * inv;
      }
    }

    const triCount = cols * rows * 2;
    const vertCount = triCount * 3;
    const pos = new Float32Array(vertCount * 3);
    const col = new Float32Array(vertCount * 3);
    const nrm = new Float32Array(vertCount * 3);
    const uv = new Float32Array(vertCount * 2);
    const tileA = new Float32Array(vertCount);
    const tileB = new Float32Array(vertCount);
    const blendA = new Float32Array(vertCount);
    let pi = 0, ci = 0, ni = 0, ui = 0, vi = 0;

    function emitVert(n, tile1, tile2, blend) {
      const gx = n % stride, gy = (n - gx) / stride;
      const x = Math.min(world.w, gx * CELL), y = Math.min(world.h, gy * CELL);
      pos[pi++] = x; pos[pi++] = hgrid[n]; pos[pi++] = y;
      const c3 = n * 3;
      col[ci++] = colGrid[c3]; col[ci++] = colGrid[c3 + 1]; col[ci++] = colGrid[c3 + 2];
      nrm[ni++] = gridNrm[c3]; nrm[ni++] = gridNrm[c3 + 1]; nrm[ni++] = gridNrm[c3 + 2];
      uv[ui++] = x / UV_TILE; uv[ui++] = y / UV_TILE;
      tileA[vi] = tile1; tileB[vi] = tile2; blendA[vi] = blend; vi++;
    }

    function emitCellTri(iA, iB, iC) {
      // Primary tile: majority biome ground tile among the three corners.
      const dA = domTileGrid[iA], dB = domTileGrid[iB], dC = domTileGrid[iC];
      const t1 = (dA === dB || dA === dC) ? dA : dB;
      // Effective secondary tile per corner: the corner's own dominant biome
      // tile when it differs from the triangle's primary, otherwise its
      // overlay/border tile. Corners whose secondary equals the primary do not
      // vote, so a sparse overlay on one corner still wins over bare corners.
      const aA = altTileGrid[iA], aB = altTileGrid[iB], aC = altTileGrid[iC];
      const wA = altWGrid[iA], wB = altWGrid[iB], wC = altWGrid[iC];
      let sA = aA, w1 = wA, sB = aB, w2 = wB, sC = aC, w3 = wC;
      if (dA !== t1) { sA = dA; w1 = (aA === dA) ? 1 : (1 - wA); }
      if (dB !== t1) { sB = dB; w2 = (aB === dB) ? 1 : (1 - wB); }
      if (dC !== t1) { sC = dC; w3 = (aC === dC) ? 1 : (1 - wC); }
      if (sA === t1) w1 = 0;
      if (sB === t1) w2 = 0;
      if (sC === t1) w3 = 0;
      // Pick the secondary tile with the greatest summed corner weight.
      let t2 = t1, bw = 0;
      if (sA !== t1 && w1 > 0) {
        const s = w1 + (sB === sA ? w2 : 0) + (sC === sA ? w3 : 0);
        if (s > bw) { bw = s; t2 = sA; }
      }
      if (sB !== t1 && w2 > 0 && sB !== t2) {
        const s = w2 + (sA === sB ? w1 : 0) + (sC === sB ? w3 : 0);
        if (s > bw) { bw = s; t2 = sB; }
      }
      if (sC !== t1 && w3 > 0 && sC !== t2) {
        const s = w3 + (sA === sC ? w1 : 0) + (sB === sC ? w2 : 0);
        if (s > bw) { bw = s; t2 = sC; }
      }
      const mixing = bw >= 0.10 && t2 !== t1;
      if (!mixing) { t2 = t1; }
      emitVert(iA, t1, t2, mixing ? clamp(sA === t2 ? w1 : 0, 0, 1) : 0);
      emitVert(iB, t1, t2, mixing ? clamp(sB === t2 ? w2 : 0, 0, 1) : 0);
      emitVert(iC, t1, t2, mixing ? clamp(sC === t2 ? w3 : 0, 0, 1) : 0);
    }

    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const i0 = gy * stride + gx;
        const i1 = i0 + 1;
        const i2 = i0 + stride;
        const i3 = i2 + 1;
        // Triangle 1 (lower-left): (x0,y0), (x0,y1), (x1,y0)
        emitCellTri(i0, i2, i1);
        // Triangle 2 (lower-right): (x1,y0), (x0,y1), (x1,y1)
        emitCellTri(i1, i2, i3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('aTile', new THREE.BufferAttribute(tileA, 1));
    geo.setAttribute('aTile2', new THREE.BufferAttribute(tileB, 1));
    geo.setAttribute('aBlend', new THREE.BufferAttribute(blendA, 1));
    geo.computeBoundingSphere();
    const mat = scene3d._terrainMat || scene3d._atlasMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);

    return hgrid;
  }

  // ---- cobble weight ------------------------------------------------------
  // 1 inside a village square / crossroads roundel, fading to 0 outside over a
  // short band so dirt lanes cross-fade into cobbles as they reach a village
  // gate or a junction.
  function cobbleWeightAt(x, y) {
    let w = 0;
    const towns = RS.VILLAGES || [];
    // Town curtain walls sit at RS.TOWN.wallHalf (611): cobble covers the
    // paving and gate lanes out to just inside the wall, fading over the
    // approach outside so dirt lanes cross-fade into cobbles at the gate.
    const halfTown = (RS.TOWN && RS.TOWN.wallHalf) || 611;
    for (let i = 0; i < towns.length; i++) {
      const v = towns[i];
      const hx = v.wallHalfX || v.wallHalf || halfTown;
      const hy = v.wallHalfY || v.wallHalf || halfTown;
      const dx = Math.abs(x - v.x) - (hx - 25);
      const dy = Math.abs(y - v.y) - (hy - 25);
      const over = Math.max(dx, dy);
      if (over < 0) return 1;
      if (over < 105) {
        const t = clamp(1 - over / 105, 0, 1);
        if (t > w) w = t;
      }
    }
    const crosses = RS.CROSSROADS || [];
    for (let i = 0; i < crosses.length; i++) {
      const c = crosses[i];
      const d = Math.hypot(x - c.x, y - c.y);
      if (d < 90) return 1;
      if (d < 170) {
        const t = clamp(1 - (d - 90) / 80, 0, 1);
        if (t > w) w = t;
      }
    }
    return w;
  }

  // ---- roads (ribbon mesh) ------------------------------------------------
  // Worn dirt lanes and cobbled village/crossroads stretches. Each ribbon has
  // ragged grassy shoulders, an irregular stone curb band along each edge,
  // crown-lit worn dirt in the middle and wheel-rut shading; cobble stretches
  // cross-fade from dirt along the road, and cobbled crossroads get a
  // stone-rimmed cobble roundel. Instanced curb setts (one merged mesh) sit
  // along the lane edges in irregular clusters.
  function buildRoadMesh(world, scene3d) {
    const paths = world.paths || [];
    const positions = [], colors = [], normals = [], uvs = [];
    const tiles = [], tiles2 = [], blends = [];
    const _tn = [0, 0, 0];
    const halfW = 76;
    const fracs = [-1, -0.9, -0.8, -0.66, -0.46, -0.22, 0.22, 0.46, 0.66, 0.8, 0.9, 1];
    const dirtCols = ['#7a5b3e', '#8f6c48', '#886544', '#9c7652', '#a47e58', '#b08a62', '#a47e58', '#9c7652', '#886544', '#8f6c48', '#7a5b3e'];
    const cobbleCols = ['#a99a82', '#b2a48a', '#a8997f', '#b7a98c', '#aca085', '#c4b79a', '#aca085', '#b7a98c', '#a8997f', '#b2a48a', '#a99a82'];
    const stoneCols = ['#b3a481', '#9e9070', '#c0b190', '#948668', '#b9aa88', '#cdbf9c'];
    const grassTint = linHex('#6fb356');
    const _dc = new THREE.Color(), _cc = new THREE.Color(), _sc = new THREE.Color();
    const stoneParts = [];
    const curbGeo = new THREE.SphereGeometry(1, 8, 6);

    // Ragged grassy shoulder edge; stays outside the curb line (frac 0.9) so
    // the shoulder fringe never folds over the stone edging.
    function edgeAt(s) {
      return halfW * (1.0 + 0.035 * Math.sin(s.x * 0.017 + s.y * 0.023) + 0.015 * Math.sin(s.x * 0.071 - s.y * 0.043) + 0.008 * Math.sin(s.x * 0.19 + s.y * 0.13));
    }
    function liftAt(f) {
      const af = Math.abs(f);
      let lift = 1.32 + 0.9 * (1 - af);
      if (af > 0.9) lift -= 0.28 * smoothstep(clamp((af - 0.9) / 0.1, 0, 1));
      return lift;
    }

    function emitRoadVertex(px, py, h, r, g, b, tile1, tile2, blend) {
      positions.push(px, h, py);
      colors.push(r, g, b);
      terrainNormalAt(scene3d, px, py, _tn);
      normals.push(_tn[0], _tn[1], _tn[2]);
      uvs.push(px / UV_TILE, py / UV_TILE);
      tiles.push(tile1); tiles2.push(tile2); blends.push(blend);
    }

    // Colour + blend for one ribbon corner.
    function cornerStyle(px, py, band, cob, worn, jitter, isOuter, tile1, tile2) {
      const isShoulder = (band === 0 || band === 10);
      const isCurb = (band === 1 || band === 9);
      const k = clamp(cob, 0, 1);
      let r, g, b, blend = 0;
      if (isCurb) {
        _sc.setStyle(stoneCols[Math.floor(hash(Math.floor(px), Math.floor(py), 17) * stoneCols.length) % stoneCols.length]);
        r = _sc.r * (0.9 + 0.16 * jitter); g = _sc.g * (0.9 + 0.16 * jitter); b = _sc.b * (0.9 + 0.16 * jitter);
        if (hash(Math.floor(px), Math.floor(py), 29) > 0.82) {
          r = r * 0.66 + OVERLAY_TINT[4][0] * 0.46;
          g = g * 0.66 + OVERLAY_TINT[4][1] * 0.46;
          b = b * 0.66 + OVERLAY_TINT[4][2] * 0.46;
        }
        blend = 0.2 + 0.34 * jitter;
        // Blend the stone rim toward the road colour a touch.
        _dc.setStyle(isShoulder ? dirtCols[5] : dirtCols[band]);
        const t = blend * 0.35;
        r = r * (1 - t) + _dc.r * t; g = g * (1 - t) + _dc.g * t; b = b * (1 - t) + _dc.b * t;
      } else {
        _dc.setStyle(dirtCols[band]);
        _cc.setStyle(cobbleCols[band]);
        r = _dc.r * (1 - k) + _cc.r * k;
        g = _dc.g * (1 - k) + _cc.g * k;
        b = _dc.b * (1 - k) + _cc.b * k;
        const wj = 0.9 + 0.2 * worn;
        r *= wj; g *= wj; b *= wj;
        if (isShoulder) {
          blend = isOuter ? 0.74 + 0.18 * jitter : 0.18 + 0.10 * jitter;
          const t = blend * 0.82;
          r = r * (1 - t) + grassTint[0] * t;
          g = g * (1 - t) + grassTint[1] * t;
          b = b * (1 - t) + grassTint[2] * t;
        } else if (tile2 === TILE.dirt && tile1 === TILE.cobble) {
          blend = clamp((1 - k) * 0.96, 0, 1);
        } else {
          blend = 0;
        }
      }
      _rc.r = r; _rc.g = g; _rc.b = b; _rc.blend = blend;
      return _rc;
    }
    const _rc = { r: 0, g: 0, b: 0, blend: 0 };

    for (let pi = 0; pi < paths.length; pi++) {
      const pts = paths[pi];
      if (!pts || pts.length < 2) continue;
      // Sample the polyline along its length.
      const samples = [];
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const n = Math.max(1, Math.ceil(len / 80));
        const tx = dx / len, ty = dy / len;
        for (let j = 0; j < n; j++) {
          const t = j / n;
          const sx = a[0] + dx * t, sy = a[1] + dy * t;
          samples.push({
            x: sx, y: sy, nx: -ty, ny: tx, tx: tx, ty: ty,
            cob: cobbleWeightAt(sx, sy),
            worn: noise(sx, sy, 360, 333)
          });
        }
      }
      const lastSeg = pts[pts.length - 1], prev = pts[pts.length - 2];
      const ldx = lastSeg[0] - prev[0], ldy = lastSeg[1] - prev[1];
      const llen = Math.hypot(ldx, ldy) || 1;
      const lsx = lastSeg[0], lsy = lastSeg[1];
      samples.push({
        x: lsx, y: lsy, nx: -ldy / llen, ny: ldx / llen,
        tx: ldx / llen, ty: ldy / llen,
        cob: cobbleWeightAt(lsx, lsy),
        worn: noise(lsx, lsy, 360, 333)
      });

      for (let s = 0; s < samples.length - 1; s++) {
        const a = samples[s], b = samples[s + 1];
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        // The wooden bridge deck covers this stretch; skip ribbon quads whose
        // midpoint falls on the bridge (the sloped bridge ramps meet the road).
        if (onBridgeDeck(mx, my, 0)) continue;
        // Creek footbridges carry their own deck and ramps across the water.
        if (onFootbridgeDeck(mx, my, 24)) continue;
        const cobbled = a.cob > 0.02 || b.cob > 0.02;
        const jA = hash(Math.floor(a.x), Math.floor(a.y), 311);
        const jB = hash(Math.floor(b.x), Math.floor(b.y), 311);
        const isCobNear = cobbled;
        for (let band = 0; band < fracs.length - 1; band++) {
          const f0 = fracs[band], f1 = fracs[band + 1];
          let a0 = f0, a1 = f1, b0 = f0, b1 = f1;
          if (band === 0) { a0 = -edgeAt(a) / halfW; b0 = -edgeAt(b) / halfW; }
          else if (band === 10) { a1 = edgeAt(a) / halfW; b1 = edgeAt(b) / halfW; }
          const oa0 = a0 * halfW, oa1 = a1 * halfW, ob0 = b0 * halfW, ob1 = b1 * halfW;
          const ax0 = a.x + a.nx * oa0, ay0 = a.y + a.ny * oa0;
          const ax1 = a.x + a.nx * oa1, ay1 = a.y + a.ny * oa1;
          const bx0 = b.x + b.nx * ob0, by0 = b.y + b.ny * ob0;
          const bx1 = b.x + b.nx * ob1, by1 = b.y + b.ny * ob1;
          const hA0 = scene3d.meshHeightRaw(ax0, ay0) + liftAt(a0);
          const hA1 = scene3d.meshHeightRaw(ax1, ay1) + liftAt(a1);
          const hB0 = scene3d.meshHeightRaw(bx0, by0) + liftAt(b0);
          const hB1 = scene3d.meshHeightRaw(bx1, by1) + liftAt(b1);
          let tile1, tile2;
          if (band === 0 || band === 10) {
            tile1 = cobbled ? TILE.cobble : TILE.dirt;
            tile2 = TILE.grass;
          } else if (band === 1 || band === 9) {
            tile1 = TILE.stone;
            tile2 = cobbled ? TILE.cobble : TILE.dirt;
          } else {
            tile1 = cobbled ? TILE.cobble : TILE.dirt;
            tile2 = cobbled ? TILE.dirt : tile1;
          }
          const cA0 = cornerStyle(ax0, ay0, band, a.cob, a.worn, jA, band === 0, tile1, tile2);
          const rA0 = cA0.r, gA0 = cA0.g, bA0 = cA0.b, blA0 = cA0.blend;
          const cA1 = cornerStyle(ax1, ay1, band, a.cob, a.worn, jA, band === 10, tile1, tile2);
          const rA1 = cA1.r, gA1 = cA1.g, bA1 = cA1.b, blA1 = cA1.blend;
          const cB0 = cornerStyle(bx0, by0, band, b.cob, b.worn, jB, band === 0, tile1, tile2);
          const rB0 = cB0.r, gB0 = cB0.g, bB0 = cB0.b, blB0 = cB0.blend;
          const cB1 = cornerStyle(bx1, by1, band, b.cob, b.worn, jB, band === 10, tile1, tile2);
          const rB1 = cB1.r, gB1 = cB1.g, bB1 = cB1.b, blB1 = cB1.blend;
          // Triangle A: a0, a1, b0 ; Triangle B: b0, a1, b1 (up-facing winding)
          emitRoadVertex(ax0, ay0, hA0, rA0, gA0, bA0, tile1, tile2, blA0);
          emitRoadVertex(ax1, ay1, hA1, rA1, gA1, bA1, tile1, tile2, blA1);
          emitRoadVertex(bx0, by0, hB0, rB0, gB0, bB0, tile1, tile2, blB0);
          emitRoadVertex(bx0, by0, hB0, rB0, gB0, bB0, tile1, tile2, blB0);
          emitRoadVertex(ax1, ay1, hA1, rA1, gA1, bA1, tile1, tile2, blA1);
          emitRoadVertex(bx1, by1, hB1, rB1, gB1, bB1, tile1, tile2, blB1);

          // Irregular curb setts hugging the ragged edge (skipped on cobbled
          // stretches and where paving covers the lane).
          if ((band === 0 || band === 10) && !cobbled) {
            const eg = fracs[9] * halfW;
            const east = hash(Math.floor(a.x / 37), Math.floor(a.y / 37), 71);
            if (east < 0.72) {
              const side = band === 0 ? -1 : 1;
              const off = eg + (hash(Math.floor(a.x), Math.floor(a.y), 83) - 0.5) * 7;
              const px = a.x + a.nx * off * side, py = a.y + a.ny * off * side;
              if (!(RS.VILLAGES || []).some(function (v) {
                const phx = v.paving ? v.paving.halfX + 40 : 378;
                const phy = v.paving ? v.paving.halfY + 40 : 300;
                return Math.abs(px - v.x) < phx && Math.abs(py - v.y) < phy;
              }) && !(RS.CROSSROADS || []).some(function (c) { return Math.hypot(px - c.x, py - c.y) < 112; })) {
                const sw = 11 + hash(Math.floor(a.x), Math.floor(a.y), 91) * 10;
                const sh = 4.5 + hash(Math.floor(a.x), Math.floor(a.y), 97) * 3.2;
                const ang = Math.atan2(a.ty, a.tx);
                const gh = scene3d.meshHeightRaw(px, py);
                // Rounded river-worn curb stones (smooth ellipsoids) rather
                // than boxy setts, half-sunk into the shoulder so they read as
                // mossy ball stones lining the lane.
                stoneParts.push(part(curbGeo,
                  stoneCols[Math.floor(hash(Math.floor(a.x), Math.floor(a.y), 103) * stoneCols.length)],
                  px, gh + 1.4 + sh * 0.34, py,
                  (hash(Math.floor(a.x), Math.floor(a.y), 105) - 0.5) * 0.3,
                  -ang + (hash(Math.floor(a.x), Math.floor(a.y), 107) - 0.5) * 0.5,
                  (hash(Math.floor(a.x), Math.floor(a.y), 111) - 0.5) * 0.3,
                  sw * 0.44, sh * 0.74, (9 + hash(Math.floor(a.x), Math.floor(a.y), 101) * 5) * 0.48));
                if (hash(Math.floor(a.x), Math.floor(a.y), 109) < 0.34) {
                  stoneParts.push(part(curbGeo,
                    hash(Math.floor(a.x), Math.floor(a.y), 113) > 0.6 ? '#7ea066' : stoneCols[Math.floor(hash(Math.floor(a.x), Math.floor(a.y), 117) * stoneCols.length)],
                    px + a.nx * 10 * side + (hash(Math.floor(a.x), Math.floor(a.y), 121) - 0.5) * 12,
                    scene3d.meshHeightRaw(px, py) + 1.35 + sh * 0.3,
                    py + a.ny * 10 * side + (hash(Math.floor(a.x), Math.floor(a.y), 123) - 0.5) * 12,
                    (hash(Math.floor(a.x), Math.floor(a.y), 129) - 0.5) * 0.3,
                    -ang + (hash(Math.floor(a.x), Math.floor(a.y), 127) - 0.5) * 0.6,
                    (hash(Math.floor(a.x), Math.floor(a.y), 131) - 0.5) * 0.3,
                    sw * 0.32, sh * 0.66, 7 * 0.5));
                }
              }
            }
          }
        }
      }
    }

    // Cobbled crossroads roundels: an elliptical cobble disc with worn dirt
    // toward the rim and a ring of mossy stone setts around the edge.
    const crosses = RS.CROSSROADS || [];
    for (let ci = 0; ci < crosses.length; ci++) {
      const c = crosses[ci];
      const segs = 20;
      const rings = [0, 0.3, 0.55, 0.72, 0.86, 0.96, 1.05];
      const ringBlend = [0, 0.06, 0.2, 0.44, 0.86, 1.0, 1.0]; // dirt blend for cobble rings
      for (let r = 0; r < rings.length - 1; r++) {
        const r0 = rings[r], r1 = rings[r + 1];
        const isRim = r === 4 || r === 5;
        const tile1 = isRim ? TILE.stone : TILE.cobble;
        const tile2 = isRim ? (r === 5 ? TILE.grass : TILE.cobble) : TILE.dirt;
        const bl0 = isRim ? (r === 4 ? 0.42 : 0.72) : ringBlend[r];
        const bl1 = isRim ? (r === 4 ? 0.7 : 0.9) : ringBlend[r + 1];
        for (let s2 = 0; s2 < segs; s2++) {
          const a0 = (s2 / segs) * TAU + (hash(ci, s2, 211) - 0.5) * 0.22;
          const a1 = ((s2 + 1) / segs) * TAU + (hash(ci, s2 + 1, 211) - 0.5) * 0.22;
          const rad0 = 96 * r0, rad1 = 96 * r1;
          const x0 = c.x + Math.cos(a0) * rad0, y0 = c.y + Math.sin(a0) * rad0 * 0.86;
          const x1 = c.x + Math.cos(a0) * rad1, y1 = c.y + Math.sin(a0) * rad1 * 0.86;
          const x2 = c.x + Math.cos(a1) * rad0, y2 = c.y + Math.sin(a1) * rad0 * 0.86;
          const x3 = c.x + Math.cos(a1) * rad1, y3 = c.y + Math.sin(a1) * rad1 * 0.86;
          const lift0 = 2.62 - 1.12 * r0, lift1 = 2.62 - 1.12 * r1;
          // Heights follow the terrain near each ring vertex.
          const hz00 = scene3d.meshHeightRaw(x0, y0) + lift0;
          const hz01 = scene3d.meshHeightRaw(x1, y1) + lift1;
          const hz10 = scene3d.meshHeightRaw(x2, y2) + lift0;
          const hz11 = scene3d.meshHeightRaw(x3, y3) + lift1;
          function roundelCol(px, py, rfrac, isRimRing, bval) {
            _cc.setStyle(cobbleCols[2 + (rfrac > 0.5 ? 1 : 0)]);
            let r2 = _cc.r, g2 = _cc.g, b2 = _cc.b;
            if (isRimRing) {
              _sc.setStyle(stoneCols[Math.floor(hash(Math.floor(px), Math.floor(py), 233) * stoneCols.length) % stoneCols.length]);
              r2 = _sc.r; g2 = _sc.g; b2 = _sc.b;
              if (hash(Math.floor(px), Math.floor(py), 239) > 0.8) { r2 = r2 * 0.7 + OVERLAY_TINT[4][0] * 0.4; g2 = g2 * 0.7 + OVERLAY_TINT[4][1] * 0.4; b2 = b2 * 0.7 + OVERLAY_TINT[4][2] * 0.4; }
              if (bval > 0.6) {
                const t2 = bval * 0.55;
                r2 = r2 * (1 - t2) + grassTint[0] * t2; g2 = g2 * (1 - t2) + grassTint[1] * t2; b2 = b2 * (1 - t2) + grassTint[2] * t2;
              }
            } else {
              const wv = 0.92 + 0.14 * hash(Math.floor(px), Math.floor(py), 241);
              r2 *= wv; g2 *= wv; b2 *= wv;
            }
            _rc.r = r2; _rc.g = g2; _rc.b = b2; _rc.blend = bval;
            return _rc;
          }
          // roundelCol reuses the `_rc` scratch object, so sample and emit
          // each vertex before the next call overwrites it.
          // two triangles: (x0,y0)(x2,y2)(x1,y1) and (x1,y1)(x2,y2)(x3,y3)
          const c00 = roundelCol(x0, y0, r0, isRim, bl0);
          emitRoadVertex(x0, y0, hz00, c00.r, c00.g, c00.b, tile1, tile2, bl0);
          const c10 = roundelCol(x2, y2, r0, isRim, bl0);
          emitRoadVertex(x2, y2, hz10, c10.r, c10.g, c10.b, tile1, tile2, bl0);
          const c01 = roundelCol(x1, y1, r1, isRim, bl1);
          emitRoadVertex(x1, y1, hz01, c01.r, c01.g, c01.b, tile1, tile2, bl1);
          emitRoadVertex(x1, y1, hz01, c01.r, c01.g, c01.b, tile1, tile2, bl1);
          const c10b = roundelCol(x2, y2, r0, isRim, bl0);
          emitRoadVertex(x2, y2, hz10, c10b.r, c10b.g, c10b.b, tile1, tile2, bl0);
          const c11 = roundelCol(x3, y3, r1, isRim, bl1);
          emitRoadVertex(x3, y3, hz11, c11.r, c11.g, c11.b, tile1, tile2, bl1);
        }
      }
    }

    if (positions.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
      geo.setAttribute('aTile', new THREE.BufferAttribute(new Float32Array(tiles), 1));
      geo.setAttribute('aTile2', new THREE.BufferAttribute(new Float32Array(tiles2), 1));
      geo.setAttribute('aBlend', new THREE.BufferAttribute(new Float32Array(blends), 1));
      geo.computeBoundingSphere();
      const mat = scene3d._terrainMat || scene3d._atlasMat;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.position.y = 0;
      scene3d.worldGroup.add(mesh);
      scene3d._worldMeshes.push(mesh);
    }

    // Irregular stone curb setts along the lane edges.
    if (stoneParts.length) {
      const sg = mergeParts(stoneParts, 'stone');
      const sm = new THREE.Mesh(sg, scene3d._atlasMat);
      sm.receiveShadow = true;
      sm.castShadow = true;
      sm.matrixAutoUpdate = false;
      scene3d.worldGroup.add(sm);
      scene3d._worldMeshes.push(sm);
    }
  }

  // World terrain-height map for the water shader. Height is packed 16-bit
  // into RG (R = high byte, G = low byte, biased by 128 px over a 256 px
  // range) so bilinear sampling gives smooth depth contours; the water shader
  // discards fragments above the waterline, producing natural shorelines
  // instead of the coarse triangle-grid edges.
  function buildWaterHeightMap(world, scene3d) {
    if (scene3d._waterHeightTex) {
      if (scene3d._waterHeightTex.dispose) scene3d._waterHeightTex.dispose();
      scene3d._waterHeightTex = null;
    }
    const size = scene3d._coarse ? 512 : 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const w = world.w || 24000, h = world.h || 16000;
    for (let y = 0; y < size; y++) {
      const wy = (y + 0.5) * h / size;
      for (let x = 0; x < size; x++) {
        const wx = (x + 0.5) * w / size;
        const th = scene3d.meshHeightRaw(wx, wy);
        let v = (th + 128) / 256;
        if (v < 0) v = 0; else if (v > 1) v = 1;
        const v16 = Math.round(v * 65535);
        const o = (y * size + x) * 4;
        data[o] = v16 >> 8;
        data[o + 1] = v16 & 255;
        data[o + 2] = 0;
        data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.flipY = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.encoding = THREE.LinearEncoding;
    tex.needsUpdate = true;
    scene3d._waterHeightTex = tex;
    return tex;
  }

  // ---- river ribbon, lake basin, creek ribbons and ponds ------------------
  // Living water mesh: translucent rippling water carrying `aWave` (ripple
  // amplitude), `aFoam` (shore damping hint, 1 at the ribbon edge) and `aSurf`
  // (base water surface Y) per vertex. Every ribbon covers the full carved
  // channel and its banks; the water shader clips it against the terrain
  // height map so the visible shoreline follows smooth depth contours. Creek
  // ribbons lie flat across each cross-section at a local surface level and
  // ponds are flat discs in sculpted basins.
  function buildWaterMesh(world, scene3d) {
    buildWaterHeightMap(world, scene3d);
    const positions = [];
    const colors = [];
    const waves = [];
    const foams = [];
    const surfs = [];
    function pushW(x, y, z, col, wave, foam, surf) {
      positions.push(x, y, z);
      colors.push(col[0], col[1], col[2]);
      waves.push(wave);
      foams.push(foam);
      surfs.push(surf);
    }
    const river = RS.RIVER;
    if (river && river.points && river.points.length >= 2 && RIVER_SEGS) {
      const hw = river.halfWidth || 150;
      // The ribbon reaches out across the carved rim so terrain interpolation
      // never leaves a dry bed gap along the bank; the raised bank hides the
      // excess and the height-map clip cuts the water at the true shoreline.
      const ribbonHalf = hw + 88;
      const fracs = [-1, -0.92, -0.8, -0.64, -0.44, -0.22, 0.22, 0.44, 0.64, 0.8, 0.92, 1];
      const cols = ['#7fd5e4', '#6ccfe4', '#55c3df', '#3eb4d4', '#2fa4ca', '#2393bd', '#2fa4ca', '#3eb4d4', '#55c3df', '#6ccfe4', '#7fd5e4'].map(linHex);
      function shoreFoam(off) {
        const u = clamp((Math.abs(off) - hw * 0.30) / (hw * 0.70 + 24), 0, 1);
        return smoothstep(u);
      }
      const samples = [];
      for (let k = 0; k < river.points.length - 1; k++) {
        const a = river.points[k], b = river.points[k + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const n = Math.max(1, Math.ceil(len / 60));
        const tx = dx / len, ty = dy / len;
        for (let j = 0; j < n; j++) {
          const t = j / n;
          samples.push({ x: a[0] + dx * t, y: a[1] + dy * t, nx: -ty, ny: tx });
        }
      }
      const lp = river.points[river.points.length - 1], pp = river.points[river.points.length - 2];
      const ldx = lp[0] - pp[0], ldy = lp[1] - pp[1];
      const llen = Math.hypot(ldx, ldy) || 1;
      samples.push({ x: lp[0], y: lp[1], nx: -ldy / llen, ny: ldx / llen });

      for (let s = 0; s < samples.length - 1; s++) {
        const a = samples[s], b = samples[s + 1];
        for (let band = 0; band < fracs.length - 1; band++) {
          const o0 = fracs[band] * ribbonHalf, o1 = fracs[band + 1] * ribbonHalf;
          const ax0 = a.x + a.nx * o0, ay0 = a.y + a.ny * o0;
          const ax1 = a.x + a.nx * o1, ay1 = a.y + a.ny * o1;
          const bx0 = b.x + b.nx * o0, by0 = b.y + b.ny * o0;
          const bx1 = b.x + b.nx * o1, by1 = b.y + b.ny * o1;
          const col = cols[band];
          const f0 = shoreFoam(o0), f1 = shoreFoam(o1);
          // up-facing winding: a0, a1, b0 / b0, a1, b1
          pushW(ax0, WATER_Y, ay0, col, 1.0, f0, WATER_Y);
          pushW(ax1, WATER_Y, ay1, col, 1.0, f1, WATER_Y);
          pushW(bx0, WATER_Y, by0, col, 1.0, f0, WATER_Y);
          pushW(bx0, WATER_Y, by0, col, 1.0, f0, WATER_Y);
          pushW(ax1, WATER_Y, ay1, col, 1.0, f1, WATER_Y);
          pushW(bx1, WATER_Y, by1, col, 1.0, f1, WATER_Y);
        }
      }
    }
    // Silverwater lake ellipse disc: concentric colour bands shimmer under the
    // animated ripple shader; foam ramps up at the shore ring.
    const lake = RS.LAKE;
    if (lake) {
      const segs = 60;
      const rings = [0, 0.12, 0.28, 0.46, 0.64, 0.8, 0.92, 0.99, 1.04, 1.08, 1.1];
      const foamW = [0, 0, 0.01, 0.05, 0.18, 0.42, 0.62, 0.78, 0.92, 1.0, 0.85];
      const ringCols = ['#1c86bb', '#2495c8', '#31a6d3', '#44b6dc', '#5ec6e6', '#80d6ef', '#a3e2f5', '#bfeef8', '#cff3f9', '#daf7fb'].map(linHex);
      for (let r = 0; r < rings.length - 1; r++) {
        const r0 = rings[r], r1 = rings[r + 1];
        const col = ringCols[r];
        const f0 = foamW[r], f1 = foamW[r + 1];
        for (let s2 = 0; s2 < segs; s2++) {
          const a0 = (s2 / segs) * TAU, a1 = ((s2 + 1) / segs) * TAU;
          const x0 = lake.x + Math.cos(a0) * lake.rx * r0, y0 = lake.y + Math.sin(a0) * lake.ry * r0;
          const x1 = lake.x + Math.cos(a0) * lake.rx * r1, y1 = lake.y + Math.sin(a0) * lake.ry * r1;
          const x2 = lake.x + Math.cos(a1) * lake.rx * r0, y2 = lake.y + Math.sin(a1) * lake.ry * r0;
          const x3 = lake.x + Math.cos(a1) * lake.rx * r1, y3 = lake.y + Math.sin(a1) * lake.ry * r1;
          pushW(x0, WATER_Y, y0, col, 1.0, f0, WATER_Y);
          pushW(x2, WATER_Y, y2, col, 1.0, f0, WATER_Y);
          pushW(x1, WATER_Y, y1, col, 1.0, f1, WATER_Y);
          pushW(x1, WATER_Y, y1, col, 1.0, f1, WATER_Y);
          pushW(x2, WATER_Y, y2, col, 1.0, f0, WATER_Y);
          pushW(x3, WATER_Y, y3, col, 1.0, f1, WATER_Y);
        }
      }
    }
    // Tributary creeks: shallow ribbons lying flat across each cross-section
    // at a local water level (undisturbed ground height minus 1.8 px) so the
    // carved creek channel fills up to its banks; the height-map clip hides
    // the ribbon beyond the shoreline. Stretches under road ribbons and
    // footbridge decks are skipped.
    if (CREEKS.length && CREEK_SEGS) {
      const fracs = [-1, -0.82, -0.55, -0.3, 0.3, 0.55, 0.82, 1];
      const cols = ['#a5e3ea', '#7ad3e2', '#5cc5dc', '#42b6d0', '#5cc5dc', '#7ad3e2', '#a5e3ea'].map(linHex);
      const foamW = [1.0, 0.72, 0.34, 0.06, 0.06, 0.34, 0.72, 1.0];
      const creekLift = 1.8;
      function stationSurf(px, py) {
        return computeBase(px, py) - creekLift;
      }
      for (let ci = 0; ci < CREEKS.length; ci++) {
        const cr = CREEKS[ci];
        const pts = cr.points || [];
        if (pts.length < 2) continue;
        const hw = cr.halfWidth || 52;
        const shore = cr.shore || 26;
        const ribbonHalf = hw + shore + 8;
        const samples = [];
        for (let k = 0; k < pts.length - 1; k++) {
          const a = pts[k], b = pts[k + 1];
          const dx = b[0] - a[0], dy = b[1] - a[1];
          const len = Math.hypot(dx, dy);
          if (len < 1) continue;
          const n = Math.max(1, Math.ceil(len / 46));
          const tx = dx / len, ty = dy / len;
          for (let j = 0; j < n; j++) {
            const t = j / n;
            const sx = a[0] + dx * t, sy = a[1] + dy * t;
            samples.push({ x: sx, y: sy, nx: -ty, ny: tx, surf: stationSurf(sx, sy) });
          }
        }
        const lp = pts[pts.length - 1], pp = pts[pts.length - 2];
        const ldx = lp[0] - pp[0], ldy = lp[1] - pp[1];
        const llen = Math.hypot(ldx, ldy) || 1;
        samples.push({ x: lp[0], y: lp[1], nx: -ldy / llen, ny: ldx / llen, surf: stationSurf(lp[0], lp[1]) });

        for (let s = 0; s < samples.length - 1; s++) {
          const a = samples[s], b = samples[s + 1];
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          if (onFootbridgeDeck(mx, my, 26)) continue;
          if (onBridgeDeck(mx, my, 12)) continue;
          if (roadWeight(mx, my) > 0.72) continue;
          for (let band = 0; band < fracs.length - 1; band++) {
            const o0 = fracs[band] * ribbonHalf, o1 = fracs[band + 1] * ribbonHalf;
            const ax0 = a.x + a.nx * o0, ay0 = a.y + a.ny * o0;
            const ax1 = a.x + a.nx * o1, ay1 = a.y + a.ny * o1;
            const bx0 = b.x + b.nx * o0, by0 = b.y + b.ny * o0;
            const bx1 = b.x + b.nx * o1, by1 = b.y + b.ny * o1;
            const col = cols[band];
            const f0 = foamW[band], f1 = foamW[band + 1];
            pushW(ax0, a.surf, ay0, col, 0.8, f0, a.surf);
            pushW(ax1, a.surf, ay1, col, 0.8, f1, a.surf);
            pushW(bx0, b.surf, by0, col, 0.8, f0, b.surf);
            pushW(bx0, b.surf, by0, col, 0.8, f0, b.surf);
            pushW(ax1, a.surf, ay1, col, 0.8, f1, a.surf);
            pushW(bx1, b.surf, by1, col, 0.8, f1, b.surf);
          }
        }
      }
    }
    // Ponds: flat discs set in the sculpted basins of the mirebog, with foam
    // ramping at the rim where terrain rises above the waterline.
    if (PONDS && PONDS.length) {
      const segs = 22;
      const rings = [0, 0.24, 0.48, 0.7, 0.85, 0.94, 1.0, 1.06, 1.14];
      const foamW = [0, 0, 0.02, 0.1, 0.3, 0.6, 0.9, 0.95, 0.9];
      const ringCols = ['#187aa0', '#218cae', '#2c9dbf', '#3aadcb', '#4fbcd8', '#6ccce4', '#8ddaec', '#b2e7f2'].map(linHex);
      for (let pi = 0; pi < PONDS.length; pi++) {
        const p = PONDS[pi];
        for (let r = 0; r < rings.length - 1; r++) {
          const r0 = rings[r], r1 = rings[r + 1];
          const col = ringCols[r];
          const f0 = foamW[r], f1 = foamW[r + 1];
          for (let s2 = 0; s2 < segs; s2++) {
            const a0 = (s2 / segs) * TAU, a1 = ((s2 + 1) / segs) * TAU;
            const lx0 = Math.cos(a0) * p.rx * r0, ly0 = Math.sin(a0) * p.ry * r0;
            const lx1 = Math.cos(a0) * p.rx * r1, ly1 = Math.sin(a0) * p.ry * r1;
            const lx2 = Math.cos(a1) * p.rx * r0, ly2 = Math.sin(a1) * p.ry * r0;
            const lx3 = Math.cos(a1) * p.rx * r1, ly3 = Math.sin(a1) * p.ry * r1;
            const x0 = p.x + lx0 * p.cs - ly0 * p.sn, y0 = p.y + lx0 * p.sn + ly0 * p.cs;
            const x1 = p.x + lx1 * p.cs - ly1 * p.sn, y1 = p.y + lx1 * p.sn + ly1 * p.cs;
            const x2 = p.x + lx2 * p.cs - ly2 * p.sn, y2 = p.y + lx2 * p.sn + ly2 * p.cs;
            const x3 = p.x + lx3 * p.cs - ly3 * p.sn, y3 = p.y + lx3 * p.sn + ly3 * p.cs;
            pushW(x0, p.level, y0, col, 0.35, f0, p.level);
            pushW(x2, p.level, y2, col, 0.35, f0, p.level);
            pushW(x1, p.level, y1, col, 0.35, f1, p.level);
            pushW(x1, p.level, y1, col, 0.35, f1, p.level);
            pushW(x2, p.level, y2, col, 0.35, f0, p.level);
            pushW(x3, p.level, y3, col, 0.35, f1, p.level);
          }
        }
      }
    }
    if (!positions.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.setAttribute('aWave', new THREE.BufferAttribute(new Float32Array(waves), 1));
    geo.setAttribute('aFoam', new THREE.BufferAttribute(new Float32Array(foams), 1));
    geo.setAttribute('aSurf', new THREE.BufferAttribute(new Float32Array(surfs), 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = makeWaterMat(world, scene3d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    mesh.renderOrder = 3;
    mesh.matrixAutoUpdate = false;
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);
  }

  // ---- flagstone pads -----------------------------------------------------
  function buildPadMesh(world, scene3d) {
    const patches = world.floorPatches || [];
    const positions = [];
    const colors = [];
    const normals = [];
    const uvs = [];
    const tiles = [];
    const tiles2 = [];
    const blends = [];
    const _tn = [0, 0, 0];
    const segs = 20;
    const rings = [0, 0.62, 0.88, 1.0];
    const ringCols = ['#c6bfa8', '#b3ac94', '#9a937d'];
    // Cobble core fading into grass texture and turf tint at the outer rim so
    // pads settle into the ground instead of ending on a hard polygon edge.
    const ringBlend = [0, 0, 0.14, 0.82];
    const rimTint = linHex('#6fb356');

    function addFan(cx, cy, rx, rz, rot, lighten) {
      const cs = Math.cos(rot || 0), sn = Math.sin(rot || 0);
      for (let r = 0; r < rings.length - 1; r++) {
        const r0 = rings[r], r1 = rings[r + 1];
        _tmpCol.setStyle(ringCols[r]);
        const cr = _tmpCol.r * lighten, cg = _tmpCol.g * lighten, cb = _tmpCol.b * lighten;
        const b0 = ringBlend[r], b1 = ringBlend[r + 1];
        const w0 = b0 * 0.5, w1 = b1 * 0.5;
        const c0r = cr * (1 - w0) + rimTint[0] * w0, c0g = cg * (1 - w0) + rimTint[1] * w0, c0b = cb * (1 - w0) + rimTint[2] * w0;
        const c1r = cr * (1 - w1) + rimTint[0] * w1, c1g = cg * (1 - w1) + rimTint[1] * w1, c1b = cb * (1 - w1) + rimTint[2] * w1;
        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * TAU, a1 = ((s + 1) / segs) * TAU;
          // local ellipse coords rotated by rot
          let lx0 = Math.cos(a0) * rx * r0, ly0 = Math.sin(a0) * rz * r0;
          let lx1 = Math.cos(a0) * rx * r1, ly1 = Math.sin(a0) * rz * r1;
          let lx2 = Math.cos(a1) * rx * r0, ly2 = Math.sin(a1) * rz * r0;
          let lx3 = Math.cos(a1) * rx * r1, ly3 = Math.sin(a1) * rz * r1;
          let x0 = cx + lx0 * cs - ly0 * sn, y0 = cy + lx0 * sn + ly0 * cs;
          let x1 = cx + lx1 * cs - ly1 * sn, y1 = cy + lx1 * sn + ly1 * cs;
          let x2 = cx + lx2 * cs - ly2 * sn, y2 = cy + lx2 * sn + ly2 * cs;
          let x3 = cx + lx3 * cs - ly3 * sn, y3 = cy + lx3 * sn + ly3 * cs;
          // Drape the pad 1.2 above the rendered terrain mesh so it never
          // clips into the coarse triangles on sloping ground.
          const z0 = scene3d.meshHeightRaw(x0, y0) + 1.2;
          const z1 = scene3d.meshHeightRaw(x1, y1) + 1.2;
          const z2 = scene3d.meshHeightRaw(x2, y2) + 1.2;
          const z3 = scene3d.meshHeightRaw(x3, y3) + 1.2;
          const quad = [
            x0, z0, y0, x2, z2, y2, x1, z1, y1,
            x1, z1, y1, x2, z2, y2, x3, z3, y3
          ];
          const cpts = [
            [x0, y0], [x2, y2], [x1, y1],
            [x1, y1], [x2, y2], [x3, y3]
          ];
          for (let v = 0; v < 6; v++) {
            positions.push(quad[v * 3], quad[v * 3 + 1], quad[v * 3 + 2]);
            // quad verts 2, 3 and 5 sit on the outer ring (r1).
            const outer = v === 2 || v === 3 || v === 5;
            if (outer) colors.push(c1r, c1g, c1b); else colors.push(c0r, c0g, c0b);
            terrainNormalAt(scene3d, cpts[v][0], cpts[v][1], _tn);
            normals.push(_tn[0], _tn[1], _tn[2]);
            uvs.push(cpts[v][0] / UV_TILE, cpts[v][1] / UV_TILE);
            tiles.push(TILE.cobble);
            tiles2.push(TILE.grass);
            blends.push(outer ? b1 : b0);
          }
        }
      }
    }

    for (let i = 0; i < patches.length; i++) {
      const e = patches[i];
      if (e.kind === 'bridge' || e.town) continue;
      const lighten = 0.94 + 0.1 * hash(Math.floor(e.x), Math.floor(e.y), 91);
      addFan(e.x, e.y, e.rx, e.ry, e.rot || 0, lighten);
    }
    if (!positions.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    geo.setAttribute('aTile', new THREE.BufferAttribute(new Float32Array(tiles), 1));
    geo.setAttribute('aTile2', new THREE.BufferAttribute(new Float32Array(tiles2), 1));
    geo.setAttribute('aBlend', new THREE.BufferAttribute(new Float32Array(blends), 1));
    geo.computeBoundingSphere();
    const mat = scene3d._terrainMat || scene3d._atlasMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);
  }

  // ---- mud pools ----------------------------------------------------------
  function buildMudMesh(world, scene3d) {
    const pools = world.mudPools || [];
    if (!pools.length) return;
    const positions = [];
    const colors = [];
    const normals = [];
    const uvs = [];
    const tiles = [];
    const tiles2 = [];
    const blends = [];
    const _tn = [0, 0, 0];
    const segs = 18;
    const rings = [0, 0.55, 0.8, 1.0];
    const ringCols = ['#7a6238', '#6b5530', '#8a7448'];
    // Wet mud core fading through damp earth into mossy grass at the rim so
    // pools seep softly into the surrounding bog turf.
    const ringBlend = [0, 0, 0.16, 0.82];
    const rimTint = OVERLAY_TINT[4];
    for (let i = 0; i < pools.length; i++) {
      const p = pools[i];
      const cs = Math.cos(p.rot || 0), sn = Math.sin(p.rot || 0);
      for (let r = 0; r < rings.length - 1; r++) {
        const r0 = rings[r], r1 = rings[r + 1];
        _tmpCol.setStyle(ringCols[r]);
        const cr = _tmpCol.r, cg = _tmpCol.g, cb = _tmpCol.b;
        const b0 = ringBlend[r], b1 = ringBlend[r + 1];
        const w0 = b0 * 0.45, w1 = b1 * 0.45;
        const c0r = cr * (1 - w0) + rimTint[0] * w0, c0g = cg * (1 - w0) + rimTint[1] * w0, c0b = cb * (1 - w0) + rimTint[2] * w0;
        const c1r = cr * (1 - w1) + rimTint[0] * w1, c1g = cg * (1 - w1) + rimTint[1] * w1, c1b = cb * (1 - w1) + rimTint[2] * w1;
        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * TAU, a1 = ((s + 1) / segs) * TAU;
          const lx0 = Math.cos(a0) * p.rx * r0, ly0 = Math.sin(a0) * p.ry * r0;
          const lx1 = Math.cos(a0) * p.rx * r1, ly1 = Math.sin(a0) * p.ry * r1;
          const lx2 = Math.cos(a1) * p.rx * r0, ly2 = Math.sin(a1) * p.ry * r0;
          const lx3 = Math.cos(a1) * p.rx * r1, ly3 = Math.sin(a1) * p.ry * r1;
          const x0 = p.x + lx0 * cs - ly0 * sn, y0 = p.y + lx0 * sn + ly0 * cs;
          const x1 = p.x + lx1 * cs - ly1 * sn, y1 = p.y + lx1 * sn + ly1 * cs;
          const x2 = p.x + lx2 * cs - ly2 * sn, y2 = p.y + lx2 * sn + ly2 * cs;
          const x3 = p.x + lx3 * cs - ly3 * sn, y3 = p.y + lx3 * sn + ly3 * cs;
          const z0 = scene3d.meshHeightRaw(x0, y0) + 0.7;
          const z1 = scene3d.meshHeightRaw(x1, y1) + 0.7;
          const z2 = scene3d.meshHeightRaw(x2, y2) + 0.7;
          const z3 = scene3d.meshHeightRaw(x3, y3) + 0.7;
          const quad = [
            x0, z0, y0, x2, z2, y2, x1, z1, y1,
            x1, z1, y1, x2, z2, y2, x3, z3, y3
          ];
          const cpts = [
            [x0, y0], [x2, y2], [x1, y1],
            [x1, y1], [x2, y2], [x3, y3]
          ];
          for (let v = 0; v < 6; v++) {
            positions.push(quad[v * 3], quad[v * 3 + 1], quad[v * 3 + 2]);
            // quad verts 2, 3 and 5 sit on the outer ring (r1).
            const outer = v === 2 || v === 3 || v === 5;
            if (outer) colors.push(c1r, c1g, c1b); else colors.push(c0r, c0g, c0b);
            terrainNormalAt(scene3d, cpts[v][0], cpts[v][1], _tn);
            normals.push(_tn[0], _tn[1], _tn[2]);
            uvs.push(cpts[v][0] / UV_TILE, cpts[v][1] / UV_TILE);
            tiles.push(TILE.mud);
            tiles2.push(TILE.grass);
            blends.push(outer ? b1 : b0);
          }
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    geo.setAttribute('aTile', new THREE.BufferAttribute(new Float32Array(tiles), 1));
    geo.setAttribute('aTile2', new THREE.BufferAttribute(new Float32Array(tiles2), 1));
    geo.setAttribute('aBlend', new THREE.BufferAttribute(new Float32Array(blends), 1));
    geo.computeBoundingSphere();
    const mat = scene3d._terrainMat || scene3d._atlasMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);
  }

  // ---- bridge deck --------------------------------------------------------
  // A charming wooden bridge spanning the creek: plank deck on longitudinal
  // beams, stone end abutments, curb beams, post-and-rail railings along both
  // sides and sloped plank ramps meeting the dirt road at each end.
  function buildBridgeMesh(scene3d) {
    if (!BRIDGE) return;
    const h = _bridgeH !== null ? _bridgeH : (computeBase(BRIDGE.x, BRIDGE.y) + 6);
    // Home-grown GLB river bridge: authored in the same local frame as the
    // hand-built GEO (the arch springs below the waterline, hence base_depth).
    const rec = structModel(scene3d, 'buildings/bridge_river');
    if (rec) {
      const mesh = new THREE.Mesh(rec.geo, rec.mat);
      mesh.position.set(BRIDGE.x, h - rec.depth, BRIDGE.y);
      mesh.rotation.y = -BRIDGE.angle;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      addStructMesh(scene3d, mesh, false);
      return;
    }
    const k = new ArchKit('stone', 71);
    const seed = 71;
    const halfL = BRIDGE.length / 2;   // 330
    const halfW = BRIDGE.width / 2;    // 56
    const deckHalf = 54;
    const mStone = k.bucket('stone');
    const offU = k.uvOffU, offV = k.uvOffV;
    const waterLocal = WATER_Y - h;
    const deckBottom = -0.6;

    // Shallow segmental stone arch spanning the river channel; the springing
    // sits below the waterline so the piers grip the riverbed.
    const archHalf = 155, rise = 21;
    const springY = Math.min(deckBottom - 2 - rise, waterLocal - 4);
    const crownY = springY + rise;
    const R = (archHalf * archHalf + rise * rise) / (2 * rise);
    const cyA = crownY - R;
    const theta = Math.acos((R - rise) / R);
    const ringT = 10;

    // --- rounded stone abutments / bridge-end pedestals --------------------
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        kBlock(k, 'stone', sx * 334, 6, sz * 68, 50, 44, 28, '#a49c87', { chamfer: 6, jitter: 0.3, seed: seed + 1 + sx + sz });
        kBlock(k, 'stone', sx * 334, 30, sz * 68, 54, 8, 32, '#e4d8b8', { chamfer: 4, jitter: 0.22, seed: seed + 3 + sx, topHex: '#efe3c4' });
        kBlock(k, 'stone', sx * 334, 5, sz * 68, 44, 9, 25, '#8f8672', { chamfer: 3, jitter: 0.22, seed: seed + 5 + sz });
        kMoss(k, sx * 334, 35, sz * 68, 18, 4, 13, seed + 7 + sx + sz);
        kRock(k, 'stone', sx * 350, 9, sz * 82, 8, 6, 7, '#b8ad96', seed + 9 + sx, { rotX: 0.3, rotY: 0.7, rotZ: 0.2 });
      }
    }

    // --- arch ring + keystone ----------------------------------------------
    kArch(k, 'stone', 0, cyA, 0, R - ringT, R, deckHalf * 2, STONE_PALETTE, {
      a0: -theta, a1: Math.PI + theta, count: 13, segs: 1
    });
    // Keystone boss protruding at the crown.
    kBlock(k, 'stone', 0, crownY - 4, 0, 26, 10, 114, STONE_TOP, { chamfer: 4, jitter: 0.2, seed: seed + 15, topHex: '#f2e8cb' });
    // Piers below the springing, into the riverbed.
    for (let sx = -1; sx <= 1; sx += 2) {
      kBlock(k, 'stone', sx * archHalf, springY - 12, 0, 26, 24, deckHalf * 2, '#b9ab8a', { chamfer: 5, jitter: 0.3, seed: seed + 17 + sx, topHex: '#c9bb9a' });
      kRock(k, 'stone', sx * archHalf, springY - 23, 0, 14, 9, 30, '#8f8672', seed + 19 + sx);
    }

    // --- spandrel faces above the arch + abutment wings --------------------
    const spCols = ['#c7b998', '#bcae8f', '#cfc1a1', '#b4a687'];
    for (let sign = -1; sign <= 1; sign += 2) {
      const zSp = sign * (deckHalf + 0.2);
      const hint = [0, 0, sign];
      const count = 13, a0 = -theta, a1 = Math.PI + theta;
      for (let w = 0; w < count; w++) {
        const wa0 = a0 + (a1 - a0) * w / count;
        const wa1 = a0 + (a1 - a0) * (w + 1) / count;
        const x0 = R * Math.cos(wa0), y0 = cyA + R * Math.sin(wa0);
        const x1 = R * Math.cos(wa1), y1 = cyA + R * Math.sin(wa1);
        const col = colScale(linHex(spCols[(w + (sign > 0 ? 1 : 0)) % spCols.length]), 0.94 + 0.1 * hash(w + seed, sign > 0 ? 3 : 5, 37));
        kQuad(mStone, [x0, y0, zSp], [x1, y1, zSp], [x1, deckBottom, zSp], [x0, deckBottom, zSp], col, col, colScale(col, 0.94), colScale(col, 0.94), hint, offU, offV);
      }
      // Wing walls beyond the arch springing (beveled stone slabs under the deck).
      const wingTop = deckBottom, wingBot = springY - 6;
      const wingH = wingTop - wingBot;
      const wingMid = (wingTop + wingBot) / 2;
      for (let sx = -1; sx <= 1; sx += 2) {
        const wx0 = sx * archHalf, wx1 = sx * halfL;
        const wlen = Math.abs(wx1 - wx0);
        // Front face block for the wing, flush with z = sign * deckHalf.
        kBlock(k, 'stone', (wx0 + wx1) / 2, wingMid, sign * (deckHalf - 7), wlen - 2, wingH, 14,
          spCols[(sx > 0 ? 1 : 2) + (sign > 0 ? 1 : 0)], { chamfer: 5, jitter: 0.25, seed: seed + 21 + sx + sign, sideHex: colScaleHex(spCols[0], 1.04) });
        // End face at the deck end (closes the wing against the ramp).
        kBlock(k, 'stone', sx * (halfL - 3), wingMid, 0, 6, wingH, deckHalf * 2, '#a89a80', { chamfer: 3, jitter: 0.22, seed: seed + 25 + sx });
      }
    }

    // --- cambered stone deck top (pavers, seams, crown) --------------------
    const slabN = 6;
    const slabW = (halfL * 2) / slabN;
    const crownYTop = 4.9, edgeYTop = 3.8;
    for (let i = 0; i < slabN; i++) {
      const xa = -halfL + i * slabW, xb = xa + slabW;
      const cCrown = linHex(STONE_PALETTE[(i + 2) % STONE_PALETTE.length]);
      const cLeft = linHex(STONE_PALETTE[(i + 4) % STONE_PALETTE.length]);
      const cRight = linHex(STONE_PALETTE[(i + 1) % STONE_PALETTE.length]);
      const f = 0.94 + 0.1 * hash(i + seed, 7, 41);
      const a = colScale(cCrown, f), b = colScale(cCrown, f * 0.97);
      // Crown band (flat 68px wide).
      kQuad(mStone, [xa, crownYTop, -34], [xb, crownYTop, -34], [xb, crownYTop, 34], [xa, crownYTop, 34], a, a, b, b, [0, 1, 0], offU, offV);
      // Sloped edge bands cambering down to the deck edges.
      const cl = colScale(cLeft, f * 0.95), cl2 = colScale(cLeft, f * 0.88);
      kQuad(mStone, [xa, crownYTop, -34], [xb, crownYTop, -34], [xb, edgeYTop, -deckHalf], [xa, edgeYTop, -deckHalf], cl, cl, cl2, cl2, [0, 1, 0], offU, offV);
      const cr = colScale(cRight, f * 0.95), cr2 = colScale(cRight, f * 0.88);
      kQuad(mStone, [xa, crownYTop, 34], [xb, crownYTop, 34], [xb, edgeYTop, deckHalf], [xa, edgeYTop, deckHalf], cr, cr, cr2, cr2, [0, 1, 0], offU, offV);
    }
    // Transverse seams between pavers.
    const seamC = linHex('#8f846d');
    for (let s = 1; s < slabN; s++) {
      const sx0 = -halfL + s * slabW;
      kQuad(mStone, [sx0 - 0.7, crownYTop + 0.06, -34], [sx0 + 0.7, crownYTop + 0.06, -34], [sx0 + 0.7, crownYTop + 0.06, 34], [sx0 - 0.7, crownYTop + 0.06, 34], seamC, seamC, seamC, seamC, [0, 1, 0], offU, offV);
      kQuad(mStone, [sx0 - 0.7, crownYTop + 0.06, -34], [sx0 + 0.7, crownYTop + 0.06, -34], [sx0 + 0.7, edgeYTop + 0.06, -deckHalf], [sx0 - 0.7, edgeYTop + 0.06, -deckHalf], seamC, seamC, seamC, seamC, [0, 1, 0], offU, offV);
      kQuad(mStone, [sx0 - 0.7, crownYTop + 0.06, 34], [sx0 + 0.7, crownYTop + 0.06, 34], [sx0 + 0.7, edgeYTop + 0.06, deckHalf], [sx0 - 0.7, edgeYTop + 0.06, deckHalf], seamC, seamC, seamC, seamC, [0, 1, 0], offU, offV);
    }
    // Deck edge faces (below the parapet, visible at the ends) and end faces.
    const edgeC = linHex('#bcae8f');
    for (let sign = -1; sign <= 1; sign += 2) {
      const zE = sign * (deckHalf - 0.2);
      kQuad(mStone, [-halfL, edgeYTop, zE], [halfL, edgeYTop, zE], [halfL, deckBottom, zE], [-halfL, deckBottom, zE], edgeC, colScale(edgeC, 0.9), colScale(edgeC, 0.8), colScale(edgeC, 0.86), [0, 0, sign], offU, offV);
    }
    for (let sx = -1; sx <= 1; sx += 2) {
      const xE = sx * (halfL - 0.2);
      kQuad(mStone, [xE, crownYTop, -deckHalf], [xE, crownYTop, deckHalf], [xE, deckBottom, deckHalf], [xE, deckBottom, -deckHalf], colScale(edgeC, 0.86), colScale(edgeC, 0.86), colScale(edgeC, 0.74), colScale(edgeC, 0.74), [sx, 0, 0], offU, offV);
    }
    // Stone end cap slabs.
    for (let sx = -1; sx <= 1; sx += 2) {
      kBlock(k, 'stone', sx * 324, 2.2, 0, 12, 6, 108, '#cfc4a8', { chamfer: 2.4, jitter: 0.22, seed: seed + 31 + sx, topHex: '#e2d8bc' });
    }

    // --- parapets: rounded stone walls with newel posts and moss -----------
    for (let sign = -1; sign <= 1; sign += 2) {
      const pz = sign * 59.6;
      kBlock(k, 'stone', 0, 17.5, pz, 636, 27, 11, '#cbbd9d', { chamfer: 4, jitter: 0.26, seed: seed + 35 + sign, topHex: '#ded3b5', sideHex: '#c2b493' });
      const postXs = [-280, -168, -56, 56, 168, 280];
      for (let pi = 0; pi < postXs.length; pi++) {
        const px = postXs[pi];
        kPost(k, 'stone', px, 4, pz, px, 38, pz, 7.2, 6.2, '#c9bb9a', { sides: 6, ridges: 2, ridgeAmp: 0.04, seed: seed + 41 + pi + sign });
        kBlock(k, 'stone', px, 41, pz, 20, 10, 20, '#ded3b5', { chamfer: 4, jitter: 0.24, seed: seed + 43 + pi + sign, topHex: '#efe3c4' });
        if (pi % 2 === 0) {
          kMoss(k, px, 14, pz, 10, 4, 9, seed + 47 + pi + sign);
        }
      }
      kMoss(k, -120, 30, pz, 20, 4, 7, seed + 51 + sign);
      kMoss(k, 80, 30, pz, 16, 4, 7, seed + 53 + sign);
      kTuft(k, 104, 30, pz, 1.4, 16, seed + 55 + sign);
      kTuft(k, -224, 30, pz, 2.1, 14, seed + 57 + sign);
    }

    // --- sloped stone ramps descending to the dirt road at each end --------
    const rampA = Math.atan2(8.7, 90);
    const rampSlices = [
      { x: 345, y: 3.25, col: '#c9bb9a' },
      { x: 375, y: 0.35, col: '#b9ab8a' },
      { x: 405, y: -2.55, col: '#aa9a7c' }
    ];
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let r = 0; r < rampSlices.length; r++) {
        const sl = rampSlices[r];
        kBlock(k, 'stone', sx * sl.x, sl.y, 0, 34, 4.5, 108, sl.col, { chamfer: 2.2, jitter: 0.24, rz: -sx * rampA, seed: seed + 61 + r + sx, topHex: '#d6c9ab' });
      }
      // Side curb runners on the ramp.
      kBlock(k, 'stone', sx * 376, 1.0, -52, 84, 6, 8, '#b6ab90', { chamfer: 2, jitter: 0.22, rz: -sx * rampA, seed: seed + 65 + sx });
      kBlock(k, 'stone', sx * 376, 1.0, 52, 84, 6, 8, '#b6ab90', { chamfer: 2, jitter: 0.22, rz: -sx * rampA, seed: seed + 67 + sx });
      kTuft(k, sx * 402, -0.5, -44, sx > 0 ? 2.2 : 1.0, 16, seed + 69 + sx);
      kTuft(k, sx * 356, 4.0, 50, sx > 0 ? 0.8 : 2.4, 14, seed + 71 + sx);
    }

    const geo = k.build();
    const mat = scene3d._atlasMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(BRIDGE.x, h, BRIDGE.y);
    mesh.rotation.y = -BRIDGE.angle;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    addStructMesh(scene3d, mesh, true);
  }

  // ---- creek footbridges ---------------------------------------------------
  // Small wooden bridges crossing the tributary creeks where lanes and trails
  // meet them: plank deck on longitudinal beams, post-and-rail railings with
  // a hanging lantern, stone abutments on the banks and sloped plank ramps
  // meeting the dirt road at each end.
  function buildFootbridgeMeshes(world, scene3d) {
    if (!CREEK_BRIDGES || !CREEK_BRIDGES.length) return;
    // Home-grown GLB creek footbridge (authored for the 150x120 deck with
    // ramps reaching the lane at ±155). Lift each instance so the ramp ends
    // land on the lifted dirt road ribbon, matching the GEO fallback.
    const rec = structModel(scene3d, 'buildings/footbridge');
    if (rec) {
      for (let bi = 0; bi < CREEK_BRIDGES.length; bi++) {
        const br = CREEK_BRIDGES[bi];
        const baseH = scene3d.meshHeightRaw(br.x, br.y);
        const sx = 155 * br.cs, sz = 155 * br.sn;
        const endA = scene3d.meshHeightRaw(br.x + sx, br.y + sz) + 2.25 - baseH;
        const endB = scene3d.meshHeightRaw(br.x - sx, br.y - sz) + 2.25 - baseH;
        const lift = Math.max(0, (endA + endB) * 0.5);
        const mesh = new THREE.Mesh(rec.geo, rec.mat);
        // Lift is measured in authored space (authored y=0 at the ramp ends);
        // the merged geometry rests its base at 0, so back out rec.depth.
        mesh.position.set(br.x, baseH + lift - rec.depth, br.y);
        mesh.rotation.y = -br.angle;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        addStructMesh(scene3d, mesh, false);
      }
      return;
    }
    const plankCols = ['#c99a5f', '#b98a52', '#d4a76c', '#ad7c46', '#c2935a', '#d1a266'];
    for (let bi = 0; bi < CREEK_BRIDGES.length; bi++) {
      const br = CREEK_BRIDGES[bi];
      const halfL = br.halfL, halfW = br.halfW;
      const deckHalf = halfL;              // 75 — meets the ramp slices at x = ±75
      const deckW = halfW - 8;             // 52 (half width of planking)
      const k = new ArchKit('timber', 81 + bi * 11);
      const seed = 81 + bi * 7;
      const deckLen = deckHalf * 2;
      const baseH = scene3d.meshHeightRaw(br.x, br.y);

      // Rounded stone abutment blocks flanking each bridge mouth on the banks.
      for (let sx = -1; sx <= 1; sx += 2) {
        for (let sz = -1; sz <= 1; sz += 2) {
          const ax = sx * (halfL + 4);
          const az = sz * (halfW + 4);
          kBlock(k, 'stone', ax, 11, az, 24, 30, 22, '#a49c87', { chamfer: 5, jitter: 0.3, seed: seed + 1 + sx + sz });
          kBlock(k, 'stone', ax, 28, az, 28, 7, 26, '#e4d8b8', { chamfer: 3.5, jitter: 0.24, seed: seed + 3 + sx, topHex: '#efe3c4' });
          kMoss(k, ax, 32, az, 10, 3.6, 9, seed + 5 + sx + sz);
          kBlock(k, 'stone', ax, 4, az, 23, 8, 21, '#8f8672', { chamfer: 3, jitter: 0.24, seed: seed + 7 + sz });
          kRock(k, 'stone', ax + sx * 12, 6, az + sz * 8, 7, 5, 6, '#b8ad96', seed + 9 + sx + sz, { rotX: 0.3, rotY: 0.7, rotZ: 0.2 });
        }
      }

      // Longitudinal log beams carrying the deck, with cross joists beneath.
      kPost(k, 'timber', -deckHalf - 6, -1, -36, deckHalf + 6, -1, -36, 6, 6, '#6b4423', { sides: 6, ridges: 1, ridgeAmp: 0.06, seed: seed + 11 });
      kPost(k, 'timber', -deckHalf - 6, -1, 0, deckHalf + 6, -1, 0, 6, 6, '#7a4e28', { sides: 6, ridges: 1, ridgeAmp: 0.06, seed: seed + 12 });
      kPost(k, 'timber', -deckHalf - 6, -1, 36, deckHalf + 6, -1, 36, 6, 6, '#6b4423', { sides: 6, ridges: 1, ridgeAmp: 0.06, seed: seed + 13 });
      for (let j = -2; j <= 2; j++) {
        kBlock(k, 'timber', j * 27, -2, 0, 10, 6, 102, '#8a5a30', { chamfer: 1.8, jitter: 0.2, seed: seed + 15 + j });
      }

      // Beveled plank deck rows laid across the bridge width.
      const nRows = 12;
      const rowW = deckLen / nRows;
      for (let i = 0; i < nRows; i++) {
        const cx = -deckHalf + i * rowW + rowW / 2;
        const col = plankCols[(i * 3 + 2) % plankCols.length];
        kBlock(k, 'timber', cx, 2.7, 0, rowW - 1.1, 5, deckW * 2, col, { chamfer: 1.4, jitter: 0.18, seed: seed + 21 + i, topHex: colScaleHex(col, 1.05) });
        if (i % 3 === 1) {
          kBlock(k, 'timber', cx - 1, 5.2, (i % 2 ? 22 : -22), rowW - 6, 1.4, 7, '#8f6a3d', { chamfer: 0.6, jitter: 0.1, seed: seed + 25 + i });
        }
      }

      // Curb logs along both deck edges.
      for (let sz = -1; sz <= 1; sz += 2) {
        const cz = sz * deckW;
        kPost(k, 'timber', -deckHalf - 1, 4.4, cz, deckHalf + 1, 4.4, cz, 4.4, 4.4, '#966238', { sides: 5, ridges: 1, ridgeAmp: 0.05, seed: seed + 31 + sz });
        kPost(k, 'timber', -deckHalf - 1, 9.0, cz, deckHalf + 1, 9.0, cz, 2.4, 2.4, '#b8854c', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: seed + 33 + sz });
      }

      // Railings: stout rounded posts every ~38px with two log rails.
      const postXs = [-58, -20, 20, 58];
      for (let pi = 0; pi < postXs.length; pi++) {
        const px = postXs[pi];
        for (let sz = -1; sz <= 1; sz += 2) {
          const pz = sz * (halfW - 5);
          kPost(k, 'timber', px, 6, pz, px, 72, pz, 5.6, 4.6, '#a4763f', { sides: 5, ridges: 1, ridgeAmp: 0.05, seed: seed + 41 + pi + sz });
          kBlock(k, 'timber', px, 76, pz, 15, 6, 15, '#c89658', { chamfer: 2.4, jitter: 0.2, seed: seed + 43 + pi + sz, topHex: '#d9b378' });
          kKnob(k, 'timber', px, 81, pz, 4, '#d9b378', { seed: seed + 45 + pi + sz });
          if (pi % 2 === 0) kMoss(k, px, 12, pz, 8, 3.4, 7, seed + 47 + pi + sz);
        }
      }
      for (let sz = -1; sz <= 1; sz += 2) {
        const pz = sz * (halfW - 5);
        kPost(k, 'timber', -66, 40, pz, 66, 40, pz, 3.4, 3.4, '#c09054', { sides: 5, ridges: 1, ridgeAmp: 0.05, seed: seed + 51 + sz });
        kPost(k, 'timber', -66, 58, pz, 66, 58, pz, 3.4, 3.4, '#b27f44', { sides: 5, ridges: 1, ridgeAmp: 0.05, seed: seed + 53 + sz });
      }

      // Hanging lantern on the far rail post: timber bracket and warm amber lamp.
      kLantern(k, 77, 64, halfW - 5 - 5.8, 0.72, seed + 61);

      // Sloped plank ramps descending from the deck (local y 5.2 at |x| = 75)
      // to meet the dirt road ribbon at its lifted surface (terrain + 2.25).
      // End heights come from the actual terrain so ramps never float at the
      // road join even where the ground dips around a creek.
      const rampCols = ['#c99a5f', '#b98a52', '#a9793f', '#996d3a'];
      const rampDs = [85, 105, 125, 145];
      const rampEndD = 155;
      for (let sx = -1; sx <= 1; sx += 2) {
        const ex = br.x + sx * rampEndD * br.cs;
        const ey = br.y + sx * rampEndD * br.sn;
        const endTop = (scene3d.meshHeightRaw(ex, ey) + 2.25) - baseH;
        const slope = (5.2 - endTop) / 80;
        const rampAng = Math.atan2(slope, 1);
        for (let r = 0; r < rampDs.length; r++) {
          const d = rampDs[r];
          const top = 5.2 - (d - 75) * slope;
          kBlock(k, 'timber', sx * d, top - 2, 0, 22, 4.5, 100, rampCols[r], { chamfer: 1.6, jitter: 0.18, rz: -sx * rampAng, seed: seed + 71 + r + sx });
        }
        // Rounded log runners along the ramp shoulders.
        for (let sz = -1; sz <= 1; sz += 2) {
          kPost(k, 'timber', sx * 76, 5.2 - 1 * slope - 2.2, sz * 48, sx * 154, 5.2 - 79 * slope - 2.2, sz * 48, 4, 3.4, '#966238', { sides: 5, ridges: 1, ridgeAmp: 0.05, seed: seed + 75 + sz + sx });
        }
        kTuft(k, sx * 150, 5.2 - 75 * slope, 44, sx > 0 ? 1.2 : 2.2, 16, seed + 79 + sx);
      }

      const geo = k.build();
      const mat = scene3d._atlasMat;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(br.x, baseH, br.y);
      mesh.rotation.y = -br.angle;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      addStructMesh(scene3d, mesh, true);
    }
  }

  // ---- hedged farm field crop plots ----------------------------------------
  // Striped crop rows draped over the terrain inside each hedged field: tilled
  // furrows alternating with wheat, barley or green crop bands.
  function buildFieldMesh(world, scene3d) {
    const fields = world.fields || [];
    if (!fields.length) return;
    const positions = [];
    const colors = [];
    const normals = [];
    const uvs = [];
    const tiles = [];
    const _tn = [0, 0, 0];
    const palettes = {
      lumber_wheat: { crop: ['#dcb94c', '#c9a43a'], furrow: ['#9c7a3e', '#8a6a35'] },
      stilt_barley: { crop: ['#b9c96a', '#a6b85a'], furrow: ['#93894a', '#83793f'] },
      wayfarer: { crop: ['#8fb85a', '#7da94c'], furrow: ['#8f7f46', '#7d6f3c'] }
    };
    const lift = 1.35;
    for (let fi = 0; fi < fields.length; fi++) {
      const f = fields[fi];
      const rx = f.rx, ry = f.ry, rot = f.rot || 0;
      const cs = Math.cos(rot), sn = Math.sin(rot);
      const toW = function (lx, ly) {
        return { x: f.x + lx * cs - ly * sn, y: f.y + lx * sn + ly * cs };
      };
      const pal = palettes[f.id] || palettes.lumber_wheat;
      const insetX = 34, insetY = 34;
      const ix = Math.max(40, rx - insetX);
      const iz = Math.max(30, ry - insetY);
      const cols = Math.max(4, Math.round((ix * 2) / 42));
      const rows = Math.max(3, Math.round((iz * 2) / 34));
      const cellW = (ix * 2) / cols;
      const cellH = (iz * 2) / rows;
      for (let r = 0; r < rows; r++) {
        const rowIsFurrow = (r % 2) === 1;
        const band = rowIsFurrow ? pal.furrow : pal.crop;
        for (let c = 0; c < cols; c++) {
          const lx0 = -ix + c * cellW, lx1 = lx0 + cellW;
          const ly0 = -iz + r * cellH, ly1 = ly0 + cellH;
          const A = toW(lx0, ly0), B = toW(lx0, ly1);
          const C = toW(lx1, ly0), D = toW(lx1, ly1);
          _tmpCol.setStyle(band[(r + c) % band.length]);
          const jit = 0.94 + 0.12 * hash(Math.floor(A.x), Math.floor(A.y), 413);
          const cr = _tmpCol.r * jit, cg = _tmpCol.g * jit, cb = _tmpCol.b * jit;
          const hA = scene3d.meshHeightRaw(A.x, A.y) + lift;
          const hB = scene3d.meshHeightRaw(B.x, B.y) + lift;
          const hC = scene3d.meshHeightRaw(C.x, C.y) + lift;
          const hD = scene3d.meshHeightRaw(D.x, D.y) + lift;
          const quad = [
            A.x, hA, A.y, B.x, hB, B.y, C.x, hC, C.y,
            C.x, hC, C.y, B.x, hB, B.y, D.x, hD, D.y
          ];
          const cpts = [A, B, C, C, B, D];
          for (let v = 0; v < 6; v++) {
            positions.push(quad[v * 3], quad[v * 3 + 1], quad[v * 3 + 2]);
            colors.push(cr, cg, cb);
            terrainNormalAt(scene3d, cpts[v].x, cpts[v].y, _tn);
            normals.push(_tn[0], _tn[1], _tn[2]);
            uvs.push(cpts[v].x / UV_TILE, cpts[v].y / UV_TILE);
            tiles.push(TILE.thatch);
          }
        }
      }
    }
    if (!positions.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    geo.setAttribute('aTile', new THREE.BufferAttribute(new Float32Array(tiles), 1));
    geo.computeBoundingSphere();
    const mat = scene3d._atlasMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);
  }

  // ---- OSRS-style town walls, towers, gate piers and cobbled paving --------
  // Curtain walls, round corner towers and open road gates are baked into one
  // merged flat-shaded mesh per world; the cobbled town squares and lanes are
  // a custom draped buffer geometry so they sit cleanly above the dirt roads.
  const TOWN_WALL_BLOCK = ['#c9bd9e', '#bfb294', '#d2c6a7', '#b7ab90', '#ccc0a2', '#c1b598', '#d8cdb0'];
  const TOWN_ROOF_SLATE = '#7d9fc9';

  function buildTownWalls(world, scene3d) {
    const towns = world.townLayouts || [];
    if (!towns.length) return;
    // Home-grown GLB curtain walls, towers and gates. Every model shares the
    // authored footprint frame of the GEO fallback: wall bays are 76 long and
    // tiled along each run (sx = spacing / 76); towers sit at h - baseDepth;
    // gate piers/thresholds sit at cobble height; gate leaves hinge at the
    // pier inner edge and swing inward along the gate heading.
    const wallRec = structModel(scene3d, 'buildings/town_wall');
    const towerRedRec = structModel(scene3d, 'buildings/town_tower_red');
    const towerTealRec = structModel(scene3d, 'buildings/town_tower_teal');
    const pierRec = structModel(scene3d, 'buildings/gate_pier');
    const leafRec = structModel(scene3d, 'buildings/gate_leaf');
    const thresholdRec = structModel(scene3d, 'buildings/gate_threshold');
    if (wallRec && towerRedRec && towerTealRec && pierRec && leafRec && thresholdRec) {
      // World-scale factors for the home-grown town structures. The GLBs are
      // authored at the old small-town scale (76-px wall bays, 108-px towers,
      // 52-px piers); scaling them ~2.15 / 1.5 / 1.65 makes the curtain wall
      // ~232 px tall with ~163 px bays, towers ~310 px tall (162 px wide), and
      // gate piers ~243 px tall (86×104) so a 70-px adventurer fits cleanly
      // through the gate and stands well below the battlements and eaves.
      const WALL_SCALE = 2.15;
      const TOWER_SCALE = 1.5;
      const PIER_SCALE = 1.65;
      const LEAF_SCALE = 1.5;
      const THRESH_SCALE = 1.5;
      const WALL_BAY = 76 * WALL_SCALE;
      const lists = { wall: [], towerRed: [], towerTeal: [], pier: [], leaf: [], threshold: [] };
      for (let ti = 0; ti < towns.length; ti++) {
        const layout = towns[ti];
        const v = layout.v;
        const h = scene3d.meshHeightRaw(v.x, v.y);
        const theme = v.theme || {};
        const roofHex = theme.roof || TOWN_ROOF_SLATE;
        _tmpCol.setStyle(roofHex);
        const towerList = _tmpCol.r >= _tmpCol.b ? lists.towerRed : lists.towerTeal;
        const towerDepth = _tmpCol.r >= _tmpCol.b ? towerRedRec.depth : towerTealRec.depth;

        // Wall runs split into ~163-px bays (stretched slightly to tile evenly).
        for (let i = 0; i < layout.wallRuns.length; i++) {
          const r = layout.wallRuns[i];
          const alongX = r.side === 'S' || r.side === 'N';
          const ax = alongX ? v.x + r.x0 : r.x;
          const az = alongX ? r.y : v.y + r.y0;
          const bx = alongX ? v.x + r.x1 : r.x;
          const bz = alongX ? r.y : v.y + r.y1;
          const len = alongX ? Math.abs(bx - ax) : Math.abs(bz - az);
          if (len < 8) continue;
          const bays = Math.max(1, Math.round(len / WALL_BAY));
          const bayLen = len / bays;
          const cx = (ax + bx) / 2, cz = (az + bz) / 2;
          const ry = alongX ? 0 : Math.PI / 2;
          for (let b = 0; b < bays; b++) {
            const off = -len / 2 + (b + 0.5) * bayLen;
            lists.wall.push({
              x: alongX ? cx + off : cx, y: h, z: alongX ? cz : cz + off,
              ry: ry, sx: bayLen / 76, sy: WALL_SCALE, sz: WALL_SCALE
            });
          }
        }

        // Corner towers (red roof for warm towns, teal for cool roofs).
        for (let i = 0; i < layout.towers.length; i++) {
          const tw = layout.towers[i];
          towerList.push({
            x: tw.x, y: h - towerDepth * TOWER_SCALE, z: tw.y,
            ry: hash(ti * 17 + i, 5, 23) * TAU,
            sx: TOWER_SCALE, sy: TOWER_SCALE, sz: TOWER_SCALE
          });
        }

        // Gates: threshold slab, pier pair, and the swung-open timber leaves.
        for (let i = 0; i < layout.gates.length; i++) {
          const gate = layout.gates[i];
          const PW = gate.pierW, PD = gate.pierD;
          const dirS = gate.dir === 'north' ? 1 : -1;
          const half = gate.half;
          const gHY = layout.HY || layout.H;
          const gateY = gate.piers.length ? gate.piers[0].y : (gate.dir === 'north' ? v.y - gHY : v.y + gHY);
          lists.threshold.push({
            x: v.x + gate.cx, y: h - thresholdRec.depth * THRESH_SCALE, z: gateY,
            ry: 0, sx: (half * 2) / 100, sy: THRESH_SCALE, sz: PD / 48
          });
          if (gate.gatehouse) continue;
          for (let pi = 0; pi < gate.piers.length; pi++) {
            const pier = gate.piers[pi];
            const px = pier.x, py = pier.y;
            lists.pier.push({
              x: px, y: h, z: py, ry: 0,
              sx: PIER_SCALE, sy: PIER_SCALE, sz: PIER_SCALE
            });
            const mirror = pier.mirror || 1;
            const dirX = -mirror * 0.5, dirZ = dirS * 0.866;
            const leafLen = 54 * LEAF_SCALE;
            const hx = px - mirror * (PW / 2 - 5), hz = py + dirS * (PD / 2 - 2);
            const lcx = hx + dirX * leafLen / 2, lcz = hz + dirZ * leafLen / 2;
            const ry = Math.atan2(-dirZ, dirX);
            lists.leaf.push({
              x: lcx, y: h - leafRec.depth * LEAF_SCALE, z: lcz, ry: ry,
              sx: LEAF_SCALE, sy: LEAF_SCALE, sz: LEAF_SCALE
            });
          }
        }
      }

      function addInstances(list, rec) {
        if (!list.length) return;
        const mesh = new THREE.InstancedMesh(rec.geo, rec.mat, list.length);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          instMat(mesh, i, e.x, e.y, e.z, 0, e.ry, 0, e.sx, e.sy, e.sz);
        }
        mesh.instanceMatrix.needsUpdate = true;
        addStructMesh(scene3d, mesh, false);
      }
      addInstances(lists.wall, wallRec);
      addInstances(lists.towerRed, towerRedRec);
      addInstances(lists.towerTeal, towerTealRec);
      addInstances(lists.pier, pierRec);
      addInstances(lists.leaf, leafRec);
      addInstances(lists.threshold, thresholdRec);
      return;
    }

    const k = new ArchKit('stone', 91);
    let any = false;

    function addWallRun(ax, az, bx, bz, th, h, seed) {
      const alongX = Math.abs(bx - ax) >= Math.abs(bz - az);
      const len = alongX ? Math.abs(bx - ax) : Math.abs(bz - az);
      if (len < 8) return;
      any = true;
      const cx = (ax + bx) / 2, cz = (az + bz) / 2;
      // GEO fallback matches the GLB town wall scale (~232 px tall, ~163 px
      // bays, 104 px thick walls) so the fallback reads the same as the GLBs.
      const F = 2.15;
      // Wide rounded stone plinth.
      kBlock(k, 'stone', cx, h + 6 * F, cz, alongX ? len + 6 * F : th + 10, 12 * F, alongX ? th + 10 : len + 6 * F, '#8a8170',
        { chamfer: 4 * F, jitter: 0.26, seed: seed + 1, topHex: '#a99b80' });
      // Three staggered courses of rounded stone blocks.
      const rows = 3, rowH = 22 * F, blockL = 58 * F;
      const minA = alongX ? Math.min(ax, bx) : Math.min(az, bz);
      const maxA = alongX ? Math.max(ax, bx) : Math.max(az, bz);
      for (let r = 0; r < rows; r++) {
        const y = h + (12 + r * 22 + 11) * F;
        let a0 = minA - ((r % 2) ? 29 * F : 0);
        let bi = 0;
        while (a0 < maxA) {
          const a = Math.max(minA, a0);
          const b = Math.min(maxA, a0 + blockL);
          if (b - a > 8) {
            const ci = Math.floor(hash(a + seed * 7, r * 13 + bi, 5) * TOWN_WALL_BLOCK.length) % TOWN_WALL_BLOCK.length;
            const m = (a + b) / 2;
            const hex = TOWN_WALL_BLOCK[ci];
            if (alongX) {
              kBlock(k, 'stone', m, y, cz, b - a - 2.4 * F, rowH - 2 * F, th + 4, hex, { chamfer: 4 * F, jitter: 0.32, seed: seed + r * 5 + bi * 3, topHex: colScaleHex(hex, 1.07) });
            } else {
              kBlock(k, 'stone', cx, y, m, th + 4, rowH - 2 * F, b - a - 2.4 * F, hex, { chamfer: 4 * F, jitter: 0.32, seed: seed + r * 5 + bi * 3, topHex: colScaleHex(hex, 1.07) });
            }
          }
          a0 += blockL; bi++;
        }
      }
      const top = h + 78 * F;
      // Coping slab and lighter rounded cap.
      if (alongX) {
        kBlock(k, 'stone', cx, top + 4 * F, cz, len + 4 * F, 8 * F, th + 8, '#ded3b5', { chamfer: 3.4 * F, jitter: 0.22, seed: seed + 21, topHex: '#efe5cc' });
        kBlock(k, 'stone', cx, top + 10 * F, cz, len + 4 * F, 4 * F, th + 9.4, '#efe5cc', { chamfer: 2 * F, jitter: 0.16, seed: seed + 22, topHex: '#f5ecd8' });
      } else {
        kBlock(k, 'stone', cx, top + 4 * F, cz, th + 8, 8 * F, len + 4 * F, '#ded3b5', { chamfer: 3.4 * F, jitter: 0.22, seed: seed + 21, topHex: '#efe5cc' });
        kBlock(k, 'stone', cx, top + 10 * F, cz, th + 9.4, 4 * F, len + 4 * F, '#efe5cc', { chamfer: 2 * F, jitter: 0.16, seed: seed + 22, topHex: '#f5ecd8' });
      }
      // Battlement merlons spaced evenly along the run.
      const merlonSp = 76 * F;
      const nMer = Math.max(1, Math.floor(len / merlonSp));
      const span = (nMer - 1) * merlonSp;
      const first = minA + (len - span) / 2;
      for (let m = 0; m < nMer; m++) {
        const c = first + m * merlonSp;
        if (alongX) {
          kBlock(k, 'stone', c, top + 16 * F, cz, 26 * F, 12 * F, th + 6, '#d2c6a7', { chamfer: 3.2 * F, jitter: 0.24, seed: seed + 31 + m, topHex: '#efe5cc' });
          kBlock(k, 'stone', c, top + 22.6 * F, cz, 26 * F, 3.6 * F, th + 8.2, '#efe5cc', { chamfer: 1.4 * F, jitter: 0.16, seed: seed + 33 + m, topHex: '#f5ecd8' });
        } else {
          kBlock(k, 'stone', cx, top + 16 * F, c, th + 6, 12 * F, 26 * F, '#d2c6a7', { chamfer: 3.2 * F, jitter: 0.24, seed: seed + 31 + m, topHex: '#efe5cc' });
          kBlock(k, 'stone', cx, top + 22.6 * F, c, th + 8.2, 3.6 * F, 26 * F, '#efe5cc', { chamfer: 1.4 * F, jitter: 0.16, seed: seed + 33 + m, topHex: '#f5ecd8' });
        }
      }
      // Moss draped over the plinth and a lower course, plus grass tufts.
      const m1 = minA + 30 * F + (hash(seed, 1, 3) * 70 * F);
      const m2 = minA + len * 0.62 + (hash(seed, 2, 4) * 50 * F);
      if (alongX) {
        kMoss(k, m1, h + 13.2 * F, cz, 22 * F, 4.6 * F, th * 0.5 + 6, seed + 41);
        kMoss(k, m2, h + 35.2 * F, cz, 17 * F, 4 * F, th * 0.5 + 5, seed + 42);
        kTuft(k, m1 + 8 * F, h + 15 * F, cz + th * 0.5 + 6, 1.3 * F, 16, seed + 43);
        kTuft(k, m2 - 6 * F, h + 37 * F, cz - th * 0.5 - 5, 2.2 * F, 14, seed + 44);
      } else {
        kMoss(k, cx, h + 13.2 * F, m1, th * 0.5 + 6, 4.6 * F, 22 * F, seed + 41);
        kMoss(k, cx, h + 35.2 * F, m2, th * 0.5 + 5, 4 * F, 17 * F, seed + 42);
        kTuft(k, cx + th * 0.5 + 6, h + 15 * F, m1 + 8 * F, 1.3 * F, 16, seed + 43);
        kTuft(k, cx - th * 0.5 - 5, h + 37 * F, m2 - 6 * F, 2.2 * F, 14, seed + 44);
      }
    }

    function addTower(tx, ty, h, r, roofHex, accentHex) {
      any = true;
      // GEO fallback matches the GLB tower scale (VT 1.5 on heights): drum
      // radius r (81) and ~310 px to the finial orb, so towers dwarf the hero.
      const VT = 1.5;
      // Rounded stone plinth, drum, carved bands and parapet drum.
      kPost(k, 'stone', tx, h - 4 * VT, ty, tx, h + 20 * VT, ty, r + 10, r + 7, '#8f8672', { sides: 10, ridges: 2, ridgeAmp: 0.03, seed: 101 + Math.round(tx) });
      kPost(k, 'stone', tx, h + 18 * VT, ty, tx, h + 106 * VT, ty, r + 4, r - 1, '#c4b897', { sides: 10, ridges: 2, ridgeAmp: 0.025, seed: 103 + Math.round(tx) });
      kPost(k, 'stone', tx, h + 39.5 * VT, ty, tx, h + 48.5 * VT, ty, r + 3.4, r + 1.6, '#ded3b5', { sides: 10, ridges: 1, ridgeAmp: 0.02, seed: 105 + Math.round(ty) });
      kPost(k, 'stone', tx, h + 81.5 * VT, ty, tx, h + 90.5 * VT, ty, r + 1.4, r - 0.4, '#ded3b5', { sides: 10, ridges: 1, ridgeAmp: 0.02, seed: 107 + Math.round(ty) });
      kPost(k, 'stone', tx, h + 106 * VT, ty, tx, h + 116 * VT, ty, r + 3, r + 3, '#e2d8bc', { sides: 10, ridges: 1, ridgeAmp: 0.02, seed: 109 });
      // Crenellation blocks around the parapet drum.
      for (let c = 0; c < 8; c++) {
        const a = c * TAU / 8 + TAU / 16;
        const px = tx + Math.cos(a) * (r + 2.1), pz = ty + Math.sin(a) * (r + 2.1);
        kBlock(k, 'stone', px, h + 122 * VT, pz, 14 * VT, 13 * VT, 14 * VT, '#d2c6a7', { chamfer: 3.2 * VT, jitter: 0.22, ry: -a, seed: 111 + c, topHex: '#efe5cc' });
      }
      // Slate cone roof with an overhanging rim.
      kConeRoof(k, 'slate', tx, h + 125 * VT, ty, r + 5.1, 42 * VT,
        colScaleHex(roofHex, 1.12), roofHex, colScaleHex(roofHex, 0.7), '#5f7dab',
        { sides: 8, courses: 3, capR: 9 });
      // Finial pole, golden orb and pennant.
      kPost(k, 'timber', tx, h + 165 * VT, ty, tx, h + 193 * VT, ty, 3.4 * VT, 2.4 * VT, '#8a6a42', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 115 });
      kKnob(k, 'metal', tx, h + 194 * VT, ty, 6.4 * VT, '#ffd166', { seed: 116 });
      kPennant(k, tx + 1, h + 195 * VT, ty, accentHex, 117);
      // Moss on the plinth rim and drum, grass tufts.
      kMoss(k, tx + r * 0.7, h + 20.5 * VT, ty + 33, 12 * VT, 3.6 * VT, 10 * VT, 121);
      kMoss(k, tx - r * 0.55, h + 64 * VT, ty + r * 0.6, 8 * VT, 3 * VT, 6 * VT, 123);
      kTuft(k, tx + r * 0.8, h + 19 * VT, ty - 15, 1.4 * VT, 16, 125);
    }

    function addGate(gate, vx, vy, h, layout, v, ti) {
      any = true;
      const PW = gate.pierW, PD = gate.pierD;
      const dirS = gate.dir === 'north' ? 1 : -1; // world z direction toward the town
      const accent = (v.theme && v.theme.accent) || '#e9a23b';
      const half = gate.half;
      // GEO fallback matches the GLB gate scale: piers 1.65x (PW x PD, ~243 px
      // tall) and leaves 1.5x (81 long, 102 tall), so the hero fits the gate.
      const VS = 1.65;
      const LS = 1.5;
      // Stone threshold slab spanning the opening at cobble height.
      const gateY = gate.piers.length ? gate.piers[0].y : (gate.dir === 'north' ? vy - layout.H : vy + layout.H);
      kBlock(k, 'stone', vx + gate.cx, h + 3.4 * LS, gateY, half * 2, 3 * LS, PD + 4, '#e2d8bc', { chamfer: 1.4 * LS, jitter: 0.16, seed: 131 + ti, topHex: '#efe3c4' });
      for (let pi = 0; pi < gate.piers.length; pi++) {
        const pier = gate.piers[pi];
        const px = pier.x, py = pier.y;
        kBlock(k, 'stone', px, h + 6 * VS, py, PW + 8 * VS, 12 * VS, PD + 8 * VS, '#8a8170', { chamfer: 4 * VS, jitter: 0.26, seed: 141 + ti + pi, topHex: '#a99b80' });
        const ch = 24 * VS;
        for (let c = 0; c < 4; c++) {
          const col = TOWN_WALL_BLOCK[(c + pi + ti + 2) % TOWN_WALL_BLOCK.length];
          kBlock(k, 'stone', px, h + (12 + c * 24 + 12) * VS, py, PW + 4, ch - 2 * VS, PD + 4, col, { chamfer: 5 * VS, jitter: 0.32, seed: 151 + ti * 3 + pi * 5 + c, topHex: colScaleHex(col, 1.06) });
        }
        const capY = h + 108 * VS; // h + 178.2
        kBlock(k, 'stone', px, capY + 4.5 * VS, py, PW + 8 * VS, 9 * VS, PD + 8 * VS, '#ded3b5', { chamfer: 4 * VS, jitter: 0.22, seed: 161 + pi, topHex: '#efe5cc' });
        kBlock(k, 'stone', px, capY + 11.5 * VS, py, PW - 4 * VS, 5 * VS, PD - 4 * VS, '#efe5cc', { chamfer: 2 * VS, jitter: 0.16, seed: 163 + pi, topHex: '#f5ecd8' });
        // Crown lantern on the pier top (warm amber panes on four faces).
        kCrownLantern(k, px, capY + 14.5 * VS, py, VS, 171 + pi + ti);
        // Carved shield plaques on the outer and town-facing faces.
        kShieldPlaque(k, px, h + 62 * VS, py + dirS * (PD / 2 + 2 * VS), dirS, accent, 22 * VS, 30 * VS, 181 + pi);
        kShieldPlaque(k, px, h + 62 * VS, py - dirS * (PD / 2 + 2 * VS), -dirS, accent, 22 * VS, 30 * VS, 183 + pi);
        // Timber gate leaf swung open inward on the town side of the pier.
        const mirror = pier.mirror || 1;
        const dirX = -mirror * 0.5, dirZ = dirS * 0.866;
        const leafLen = 54 * LS;
        const hx = px - mirror * (PW / 2 - 5), hz = py + dirS * (PD / 2 - 2);
        const lcx = hx + dirX * leafLen / 2, lcz = hz + dirZ * leafLen / 2;
        const ry = Math.atan2(-dirZ, dirX);
        kBlock(k, 'timber', lcx, h + 38 * LS, lcz, leafLen, 68 * LS, 5.4 * LS, '#a9793a', { chamfer: 2.4 * LS, jitter: 0.18, ry: ry, seed: 191 + pi, topHex: '#c08c4a' });
        // Iron straps across the leaf.
        kBlock(k, 'metal', lcx, h + 52 * LS, lcz, leafLen - 8 * LS, 5 * LS, 7.2 * LS, '#52493c', { chamfer: 1.2 * LS, jitter: 0.1, ry: ry, seed: 193 + pi });
        kBlock(k, 'metal', lcx, h + 22 * LS, lcz, leafLen - 8 * LS, 5 * LS, 7.2 * LS, '#52493c', { chamfer: 1.2 * LS, jitter: 0.1, ry: ry, seed: 195 + pi });
        // Top rail, hinge plate and golden ring handle.
        kBlock(k, 'timber', lcx, h + 70 * LS, lcz, leafLen - 12 * LS, 4.4 * LS, 7.2 * LS, '#8a6a42', { chamfer: 1 * LS, jitter: 0.1, ry: ry, seed: 197 + pi });
        kBlock(k, 'metal', hx + dirX * 4.5, h + 38 * LS, hz + dirZ * 4.5, 12 * LS, 9 * LS, 9 * LS, '#52493c', { chamfer: 1.4 * LS, jitter: 0.1, ry: ry, seed: 199 + pi });
        const endX = hx + dirX * leafLen, endZ = hz + dirZ * leafLen;
        kKnob(k, 'metal', endX - dirX * 9 * LS, h + 44 * LS, endZ - dirZ * 9 * LS, 3.8 * LS, '#ffd166', { seed: 201 + pi });
      }
    }

    for (let ti = 0; ti < towns.length; ti++) {
      const layout = towns[ti];
      const v = layout.v;
      if (v.noCobbles) continue;
      const h = scene3d.meshHeightRaw(v.x, v.y);
      const theme = v.theme || {};
      const roofHex = theme.roof || TOWN_ROOF_SLATE;
      _tmpCol.setStyle(roofHex).multiplyScalar(0.74);
      const roofDark = '#' + _tmpCol.getHexString();
      const accent = theme.accent || '#e9a23b';
      for (let i = 0; i < layout.wallRuns.length; i++) {
        const r = layout.wallRuns[i];
        if (r.side === 'S' || r.side === 'N') {
          addWallRun(v.x + r.x0, r.y, v.x + r.x1, r.y, layout.wallTh, h, ti * 31 + i * 17 + 3);
        } else {
          addWallRun(r.x, v.y + r.y0, r.x, v.y + r.y1, layout.wallTh, h, ti * 37 + i * 19 + 7);
        }
      }
      for (let i = 0; i < layout.towers.length; i++) {
        const tw = layout.towers[i];
        addTower(tw.x, tw.y, h, layout.towerR, roofDark, accent);
      }
      for (let i = 0; i < layout.gates.length; i++) {
        addGate(layout.gates[i], v.x, v.y, h, layout, v, ti);
      }
    }

    if (!any) return;
    const geo = k.build();
    const mat = scene3d._atlasMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    addStructMesh(scene3d, mesh, true);
  }

  function buildTownGround(world, scene3d) {
    const towns = world.townLayouts || [];
    if (!towns.length) return;
    const positions = [];
    const normals = [];
    const colors = [];
    const uvs = [];
    const tiles = [];
    const _tc = new THREE.Color();

    function tri(ax, az, bx, bz, cx, cz, yy, colHex) {
      // Auto-orient so the face points up (+Y normal) whatever the corner order.
      const cross = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (cross < 0) {
        const tx = bx, tz = bz;
        bx = cx; bz = cz; cx = tx; cz = tz;
      }
      _tc.setStyle(colHex);
      const r = _tc.r, g = _tc.g, b = _tc.b;
      positions.push(ax, yy, az, bx, yy, bz, cx, yy, cz);
      normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      colors.push(r, g, b, r, g, b, r, g, b);
      uvs.push(ax / UV_TILE, az / UV_TILE, bx / UV_TILE, bz / UV_TILE, cx / UV_TILE, cz / UV_TILE);
      tiles.push(TILE.cobble, TILE.cobble, TILE.cobble);
    }
    function quad(ax, az, bx, bz, cx, cz, dx, dz, yy, colHex) {
      tri(ax, az, bx, bz, cx, cz, yy, colHex);
      tri(ax, az, cx, cz, dx, dz, yy, colHex);
    }
    function rect(x0, z0, x1, z1, yy, colHex) {
      quad(x0, z0, x1, z0, x1, z1, x0, z1, yy, colHex);
    }

    function insideRound(x, z, halfX, halfY, r) {
      const ax = Math.abs(x), az = Math.abs(z);
      if (ax > halfX || az > halfY) return false;
      if (ax <= halfX - r || az <= halfY - r) return true;
      const cx = ax - (halfX - r), cz = az - (halfY - r);
      return cx * cx + cz * cz <= r * r;
    }

    const cobblePal = ['#c9bfa8', '#bdb298', '#d2c8af', '#b0a68e', '#c4b99f', '#a89f88'];
    const mortar = '#877e6b';
    const curbLight = '#d6cbb0';
    const curbDark = '#a89e83';

    for (let ti = 0; ti < towns.length; ti++) {
      const layout = towns[ti];
      const v = layout.v;
      const vx = v.x, vy = v.y;
      const H = layout.H;
      const padH = scene3d.meshHeightRaw(vx, vy);
      const baseY = padH + 2.5;
      const cobY = padH + 2.7;
      const curbY = padH + 2.9;
      const pav = layout.paving || { halfX: 338, halfY: 260, cornerR: 100, cell: 38 };
      const halfX = pav.halfX, halfY = pav.halfY, cornerR = pav.cornerR;
      const cols = Math.max(4, Math.round((halfX * 2) / pav.cell));
      const rows = Math.max(4, Math.round((halfY * 2) / pav.cell));
      const cellW = (halfX * 2) / cols, cellH = (halfY * 2) / rows;

      // Cobbled square (rounded-rect paving): mortar underlay + inset stones.
      for (let ry = 0; ry < rows; ry++) {
        const z0 = -halfY + ry * cellH, z1 = z0 + cellH;
        for (let rx = 0; rx < cols; rx++) {
          const x0 = -halfX + rx * cellW, x1 = x0 + cellW;
          const cIn = [insideRound(x0, z0, halfX, halfY, cornerR), insideRound(x1, z0, halfX, halfY, cornerR),
            insideRound(x1, z1, halfX, halfY, cornerR), insideRound(x0, z1, halfX, halfY, cornerR)];
          const anyIn = cIn[0] || cIn[1] || cIn[2] || cIn[3];
          if (!anyIn) continue;
          rect(vx + x0, vy + z0, vx + x1, vy + z1, baseY, mortar);
          if (!(cIn[0] && cIn[1] && cIn[2] && cIn[3])) continue;
          const ins = 3.2;
          const hs = hash(vx + rx, vy + ry, 11 + ti * 3);
          let col = cobblePal[Math.floor(hs * cobblePal.length) % cobblePal.length];
          if (hs > 0.955) col = '#9aa47c'; // occasional mossy stone
          rect(vx + x0 + ins, vy + z0 + ins, vx + x1 - ins, vy + z1 - ins, cobY, col);
          // Lighter worn cap on some stones for a cobble highlight.
          if (hs > 0.7) {
            rect(vx + x0 + ins + 4, vy + z0 + ins + 4, vx + x1 - ins - 4, vy + z1 - ins - 4, cobY + 0.06,
              cobblePal[(Math.floor(hs * 97) + 2) % cobblePal.length]);
          }
        }
      }

      // Curb ring framing the paving (light inner band, darker outer rim).
      const rimW = 18, lightW = 12;
      const sLane = layout.lanes[0] || { cx: 0, half: 74 };
      const sCx = sLane.cx, sHalf = sLane.half;
      const nLane = layout.lanes[1] && layout.lanes[1].open ? layout.lanes[1] : null;
      const nCx = nLane ? nLane.cx : 0, nHalf = nLane ? nLane.half : 0;
      const gapS = rimW, gapN = rimW;
      // Bottom edge (south, z from halfY to halfY+rimW).
      const edgeL = -(halfX - cornerR), edgeR = halfX - cornerR;
      rect(vx + edgeL, vy + halfY, vx + sCx - sHalf - gapS, vy + halfY + lightW, curbY, curbLight);
      rect(vx + sCx + sHalf + gapS, vy + halfY, vx + edgeR, vy + halfY + lightW, curbY, curbLight);
      rect(vx + edgeL, vy + halfY + lightW, vx + sCx - sHalf - gapS, vy + halfY + rimW, curbY, curbDark);
      rect(vx + sCx + sHalf + gapS, vy + halfY + lightW, vx + edgeR, vy + halfY + rimW, curbY, curbDark);
      // Top edge (north, z from -halfY-rimW to -halfY).
      if (nLane) {
        rect(vx + edgeL, vy - halfY - lightW, vx + nCx - nHalf - gapN, vy - halfY, curbY, curbLight);
        rect(vx + nCx + nHalf + gapN, vy - halfY - lightW, vx + edgeR, vy - halfY, curbY, curbLight);
        rect(vx + edgeL, vy - halfY - rimW, vx + nCx - nHalf - gapN, vy - halfY - lightW, curbY, curbDark);
        rect(vx + nCx + nHalf + gapN, vy - halfY - rimW, vx + edgeR, vy - halfY - lightW, curbY, curbDark);
      } else {
        rect(vx + edgeL, vy - halfY - lightW, vx + edgeR, vy - halfY, curbY, curbLight);
        rect(vx + edgeL, vy - halfY - rimW, vx + edgeR, vy - halfY - lightW, curbY, curbDark);
      }
      // Left and right edges.
      rect(vx - halfX - lightW, vy - (halfY - cornerR), vx - halfX, vy + (halfY - cornerR), curbY, curbLight);
      rect(vx - halfX - rimW, vy - (halfY - cornerR), vx - halfX - lightW, vy + (halfY - cornerR), curbY, curbDark);
      rect(vx + halfX, vy - (halfY - cornerR), vx + halfX + lightW, vy + (halfY - cornerR), curbY, curbLight);
      rect(vx + halfX + lightW, vy - (halfY - cornerR), vx + halfX + rimW, vy + (halfY - cornerR), curbY, curbDark);

      // Corner curb arcs.
      const cornerDefs = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
      for (let c = 0; c < cornerDefs.length; c++) {
        const sx = cornerDefs[c][0], sz = cornerDefs[c][1];
        const ccx = sx * (halfX - cornerR), ccz = sz * (halfY - cornerR);
        // Arc angle range for the quadrant (sweeps a quarter circle).
        const a0 = sx > 0 ? (sz > 0 ? 0 : -Math.PI / 2) : (sz > 0 ? Math.PI / 2 : Math.PI);
        const a1 = a0 + Math.PI / 2;
        const segs = 8;
        for (let s = 0; s < segs; s++) {
          const t0 = a0 + (a1 - a0) * (s / segs), t1 = a0 + (a1 - a0) * ((s + 1) / segs);
          const cos0 = Math.cos(t0), sin0 = Math.sin(t0), cos1 = Math.cos(t1), sin1 = Math.sin(t1);
          // Inner light band (r..r+lightW) and outer dark rim (r+lightW..r+rimW).
          quad(vx + ccx + cornerR * cos0, vy + ccz + cornerR * sin0,
            vx + ccx + (cornerR + lightW) * cos0, vy + ccz + (cornerR + lightW) * sin0,
            vx + ccx + (cornerR + lightW) * cos1, vy + ccz + (cornerR + lightW) * sin1,
            vx + ccx + cornerR * cos1, vy + ccz + cornerR * sin1, curbY, curbLight);
          quad(vx + ccx + (cornerR + lightW) * cos0, vy + ccz + (cornerR + lightW) * sin0,
            vx + ccx + (cornerR + rimW) * cos0, vy + ccz + (cornerR + rimW) * sin0,
            vx + ccx + (cornerR + rimW) * cos1, vy + ccz + (cornerR + rimW) * sin1,
            vx + ccx + (cornerR + lightW) * cos1, vy + ccz + (cornerR + lightW) * sin1, curbY, curbDark);
        }
      }

      // Cobbled lanes running from the paving out through the road gates.
      function addLane(cx, half, zFrom, zTo) {
        const laneW = half * 2;
        const lx0 = cx - half, lx1 = cx + half;
        const len = zTo - zFrom;
        if (len <= 0) return;
        rect(vx + lx0, vy + zFrom, vx + lx1, vy + zTo, baseY, mortar);
        const lCols = 4;
        const lRows = Math.max(2, Math.round(len / 30));
        const lcw = laneW / lCols, lch = len / lRows;
        for (let ry = 0; ry < lRows; ry++) {
          const z0 = zFrom + ry * lch, z1 = z0 + lch;
          for (let rx = 0; rx < lCols; rx++) {
            const x0 = lx0 + rx * lcw, x1 = x0 + lcw;
            const ins = 2.6;
            const hs = hash(vx + x0, vy + z0, 23 + ti * 5);
            let col = cobblePal[Math.floor(hs * cobblePal.length) % cobblePal.length];
            if (hs > 0.95) col = '#9aa47c';
            rect(vx + x0 + ins, vy + z0 + ins, vx + x1 - ins, vy + z1 - ins, cobY, col);
            if (hs > 0.7) {
              rect(vx + x0 + ins + 3.5, vy + z0 + ins + 3.5, vx + x1 - ins - 3.5, vy + z1 - ins - 3.5,
                cobY + 0.06, cobblePal[(Math.floor(hs * 89) + 3) % cobblePal.length]);
            }
          }
        }
        // Stone curbs flanking the lane.
        rect(vx + lx0 - rimW, vy + zFrom, vx + lx0 - lightW, vy + zTo, curbY, curbDark);
        rect(vx + lx0 - lightW, vy + zFrom, vx + lx0, vy + zTo, curbY, curbLight);
        rect(vx + lx1 + lightW, vy + zFrom, vx + lx1 + rimW, vy + zTo, curbY, curbDark);
        rect(vx + lx1, vy + zFrom, vx + lx1 + lightW, vy + zTo, curbY, curbLight);
      }
      const HY = layout.HY || H;
      if (sLane.open !== false) addLane(sCx, sHalf, halfY, HY + 12);
      if (nLane) addLane(nCx, nHalf, -(HY + 12), -halfY);
    }

    if (!positions.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    geo.setAttribute('aTile', new THREE.BufferAttribute(new Float32Array(tiles), 1));
    geo.computeBoundingSphere();
    const mat = scene3d._atlasMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);
  }

  // ---- dungeon floor ------------------------------------------------------
  // Home-grown dungeon interior floor painted by the dungeon atlas shader
  // (`_dungeonMat`, built from assets/models/dungeons/dungeon_atlas.png +
  // dungeon_normal.png + dungeon_rough.png, generated by
  // tools/blender/rs_dungeon_models.py). A 240 px slab grid lays big
  // flagstone / marble / stone slabs with raised bevels, grout seams and worn
  // chips over a stepped stone rim apron; the mine kind lays a timber rail bed
  // under its rails, and the doorway + exit thresholds are pale step slabs.
  // Kind dressing (rails/carts, rune rings, moss, puddles, crystals, tombs and
  // pebbles) is placed as home-grown GLB props by js/dungeons.js.
  function buildDungeonGround(world, scene3d) {
    const F = world.floor || { x0: 190, y0: 360, x1: 2210, y1: 1710 };
    const FLOOR_X0 = F.x0, FLOOR_Y0 = F.y0, FLOOR_X1 = F.x1, FLOOR_Y1 = F.y1;
    const kind = world.kind || 'cave';
    // Dungeon atlas cell ids (row-major, v=0 top), see atlas.json.
    const DT_FLAG = 0, DT_MARBLE = 1, DT_STONE = 2, DT_STONE_PALE = 3, DT_STONE_DARK = 4,
          DT_MOSS = 5, DT_WOOD_DARK = 8;
    // Linear colour washes over the painted atlas cells: mine amber-brown,
    // crypt pale lilac, cave mossy green — bright and readable, never muddy.
    const tint = kind === 'mine' ? [1.04, 0.95, 0.82]
      : (kind === 'crypt' ? [0.95, 0.93, 1.05] : [0.94, 1.01, 0.94]);
    const TILE_LEN = 240;      // world px covered by one atlas tile repeat

    const positions = [];
    const normals = [];
    const colors = [];
    const uvs = [];
    const tiles = [];

    function pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, tile) {
      positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      colors.push(r, g, b, r, g, b, r, g, b);
      uvs.push(ax / TILE_LEN, az / TILE_LEN, bx / TILE_LEN, bz / TILE_LEN, cx / TILE_LEN, cz / TILE_LEN);
      tiles.push(tile, tile, tile);
    }

    function pushQuad(x0, z0, x1, z1, yy, r, g, b, tile) {
      pushTri(x0, yy, z0, x0, yy, z1, x1, yy, z0, r, g, b, tile);
      pushTri(x1, yy, z0, x0, yy, z1, x1, yy, z1, r, g, b, tile);
    }

    // Void surround and a stepped carved-stone rim apron hugging the chambers.
    pushQuad(0, 0, world.w, world.h, -9, 0.72, 0.60, 0.44, DT_STONE_DARK);
    pushQuad(FLOOR_X0 - 110, FLOOR_Y0 - 110, FLOOR_X1 + 110, FLOOR_Y1 + 110, -2.4, tint[0] * 0.80, tint[1] * 0.76, tint[2] * 0.70, DT_STONE_DARK);
    pushQuad(FLOOR_X0 - 70, FLOOR_Y0 - 70, FLOOR_X1 + 70, FLOOR_Y1 + 70, -1.6, tint[0] * 0.92, tint[1] * 0.88, tint[2] * 0.80, DT_STONE);
    pushQuad(FLOOR_X0 - 44, FLOOR_Y0 - 44, FLOOR_X1 + 44, FLOOR_Y1 + 44, -1.0, tint[0] * 1.04, tint[1] * 1.00, tint[2] * 0.94, DT_STONE_PALE);
    pushQuad(FLOOR_X0 - 22, FLOOR_Y0 - 22, FLOOR_X1 + 22, FLOOR_Y1 + 22, -0.45, tint[0] * 0.92, tint[1] * 0.86, tint[2] * 0.76, DT_STONE);

    // Grout base under the slabs.
    pushQuad(FLOOR_X0, FLOOR_Y0, FLOOR_X1, FLOOR_Y1, 0, tint[0] * 0.36, tint[1] * 0.31, tint[2] * 0.24, DT_STONE_DARK);

    // ---- slab grid: 240 px tiles, inset 5 px for grout seams, raised bevels.
    const slab = TILE_LEN;
    const inset = 5;
    for (let ty = FLOOR_Y0; ty < FLOOR_Y1; ty += slab) {
      for (let tx = FLOOR_X0; tx < FLOOR_X1; tx += slab) {
        const sx1 = Math.min(FLOOR_X1, tx + slab);
        const sz1 = Math.min(FLOOR_Y1, ty + slab);
        const gx0 = tx + inset, gx1 = sx1 - inset;
        const gz0 = ty + inset, gz1 = sz1 - inset;
        if (gx1 - gx0 < 12 || gz1 - gz0 < 12) continue;
        const h1 = hash(tx, ty, 9);
        let tile;
        if (kind === 'crypt') tile = h1 < 0.14 ? DT_STONE_PALE : (h1 < 0.22 ? DT_FLAG : DT_MARBLE);
        else if (kind === 'mine') tile = h1 < 0.10 ? DT_FLAG : (h1 < 0.17 ? DT_STONE_DARK : DT_STONE);
        else tile = h1 < 0.10 ? DT_MOSS : (h1 < 0.18 ? DT_STONE : DT_FLAG);
        const m = 0.95 + hash(tx, ty, 23) * 0.10;
        const cr = tint[0] * m, cg = tint[1] * m, cb = tint[2] * m;
        pushQuad(gx0, gz0, gx1, gz1, 0.30, cr, cg, cb, tile);
        // north (far) highlight lip + south (near) shadow lip read the slab relief
        pushQuad(gx0, gz0, gx1, gz0 + 5, 0.44, cr * 1.14, cg * 1.14, cb * 1.14, tile);
        pushQuad(gx0, gz1 - 5, gx1, gz1, 0.42, cr * 0.80, cg * 0.80, cb * 0.80, tile);
        // worn chips / crack lines on some slabs
        if (h1 > 0.86) {
          const cxm = gx0 + 14 + hash(tx, ty, 31) * (gx1 - gx0 - 52);
          const czm = gz0 + 16 + hash(tx, ty, 37) * (gz1 - gz0 - 52);
          pushQuad(cxm, czm, cxm + 18, czm + 3, 0.43, tint[0] * 0.42, tint[1] * 0.38, tint[2] * 0.32, DT_STONE_DARK);
          pushQuad(cxm + 8, czm + 4, cxm + 26, czm + 7, 0.43, tint[0] * 0.38, tint[1] * 0.34, tint[2] * 0.29, DT_STONE_DARK);
        }
      }
    }

    // ---- pale threshold step slabs at both dividing doorways and the exit gate.
    const tr = tint[0] * 1.06, tg = tint[1] * 1.06, tb = tint[2] * 1.06;
    function threshold(x0, z0, x1, z1) {
      pushQuad(x0, z0, x1, z1, 0.50, tr, tg, tb, DT_STONE_PALE);
      pushQuad(x0, z0, x1, z0 + 4, 0.62, tr * 1.14, tg * 1.14, tb * 1.14, DT_STONE_PALE);
      pushQuad(x0, z1 - 4, x1, z1, 0.64, tr * 0.82, tg * 0.82, tb * 0.82, DT_STONE_PALE);
    }
    threshold(1100, 1136, 1300, 1184);   // hall <-> gallery doorway
    threshold(1100, 796, 1300, 844);     // gallery <-> sanctum doorway
    threshold(1088, 1610, 1312, 1668);   // exit gate at the south wall

    if (kind === 'mine') {
      // Timber rail bed under the twin iron rails (dressed by the dungeons/
      // mine_rail GLB props in js/dungeons.js), running the full mine corridor.
      pushQuad(1152, 372, 1248, 1570, 0.46, tint[0] * 0.98, tint[1] * 0.90, tint[2] * 0.78, DT_WOOD_DARK);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    geo.setAttribute('aTile', new THREE.BufferAttribute(new Float32Array(tiles), 1));
    geo.computeBoundingSphere();
    const mat = scene3d._dungeonMat || scene3d._atlasMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);
  }

  // Indoor lighting/atmosphere for dungeons: warm, bright and readable per
  // entrance kind (sunlit amber mine, pale lilac crypt, mossy cave hall) —
  // never dark or demonic. Restores the bright sunlit overworld environment
  // when returning outside.
  function applyWorldEnvironment(scene3d, world) {
    const indoor = !!(world && world.isDungeon);
    if (indoor) {
      const kind = world.kind || 'cave';
      // [background, fog, hemi sky, hemi ground, dir light, hemi intensity, dir intensity]
      const env = kind === 'mine'
        ? [0x3d2d1a, 0x957449, '#fff0c6', '#8b6a3c', '#fff2cf', 0.97, 1.22]
        : (kind === 'crypt'
          ? [0x333048, 0x8d84ac, '#f0ebff', '#8e82a4', '#f8f0ff', 0.98, 1.18]
          : [0x3a3020, 0x877656, '#ffe8bf', '#86734e', '#fff0cc', 0.96, 1.20]);
      scene3d.scene.background = new THREE.Color(env[0]);
      scene3d.renderer.setClearColor(env[0], 1);
      scene3d.scene.fog = new THREE.Fog(env[1], 1850, 4100);
      if (scene3d.hemi) {
        scene3d.hemi.color.setStyle(env[2]);
        scene3d.hemi.groundColor.setStyle(env[3]);
        scene3d.hemi.intensity = env[5];
      }
      if (scene3d.dirLight) {
        scene3d.dirLight.color.setStyle(env[4]);
        scene3d.dirLight.intensity = env[6];
      }
    } else {
      scene3d.scene.background = new THREE.Color(0x8ad2f7);
      scene3d.renderer.setClearColor(0x8ad2f7, 1);
      scene3d.scene.fog = new THREE.Fog(0xd5efff, 2400, 5600);
      if (scene3d.hemi) {
        scene3d.hemi.color.setStyle('#cfefff');
        scene3d.hemi.groundColor.setStyle('#d2b985');
        scene3d.hemi.intensity = 0.86;
      }
      if (scene3d.dirLight) {
        scene3d.dirLight.color.setStyle('#ffe9b8');
        scene3d.dirLight.intensity = 1.28;
      }
    }
  }

  // =============================================== prop geometry builders
  const GEO = {};

  // ---- organic geometry toolkit ------------------------------------------
  // Hand-built triangle meshes carrying per-vertex linear colours and
  // world-pixel UVs (one atlas tile repeat per UV_TILE px). Parts made from
  // these skip the primitive UV heuristics (`rawUV`) and supply their own
  // colour attribute, so lumpy leaf masses, ridged trunks, curved grass
  // ribbons and weathered rocks merge through the same atlas material.
  function rawPart(geo, tile, x, y, z, rx, ry, rz, sx, sy, sz) {
    const p = part(geo, '#ffffff', x || 0, y || 0, z || 0, rx || 0, ry || 0, rz || 0, sx, sy, sz, tile);
    p.rawUV = true;
    return p;
  }
  function colLin(hex) { return linHex(hex); }
  function colScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function colMix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  // Euler rotation in Three's 'YXZ' order (Z first, then X, then Y).
  function rotYXZ(x, y, z, rx, ry, rz) {
    let c = Math.cos(rz), s = Math.sin(rz);
    const x1 = x * c - y * s, y1 = x * s + y * c;
    c = Math.cos(rx); s = Math.sin(rx);
    const y2 = y1 * c - z * s, z2 = y1 * s + z * c;
    c = Math.cos(ry); s = Math.sin(ry);
    return [x1 * c + z2 * s, y2, -x1 * s + z2 * c];
  }

  function RawMesh() {
    this.pos = []; this.nrm = []; this.col = []; this.uv = [];
  }
  RawMesh.prototype.vert = function (x, y, z, nx, ny, nz, c, u, v) {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.col.push(c[0], c[1], c[2]);
    this.uv.push(u, v);
  };
  RawMesh.prototype.triFlat = function (a, b, c, ca, cb, cc, ua, ub, uc) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l > 1e-9) { nx /= l; ny /= l; nz /= l; } else { nx = 0; ny = 1; nz = 0; }
    this.vert(a[0], a[1], a[2], nx, ny, nz, ca, ua[0], ua[1]);
    this.vert(b[0], b[1], b[2], nx, ny, nz, cb, ub[0], ub[1]);
    this.vert(c[0], c[1], c[2], nx, ny, nz, cc, uc[0], uc[1]);
  };
  RawMesh.prototype.geometry = function () {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nrm), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.computeBoundingSphere();
    return g;
  };

  // Shared unit-sphere grids for lumpy organic blobs.
  const _blobTpl = {};
  function blobTpl(w, h) {
    const key = w + 'x' + h;
    let t = _blobTpl[key];
    if (!t) {
      const g = new THREE.SphereGeometry(1, w, h);
      const pa = g.attributes.position.array;
      const ua = g.attributes.uv.array;
      const ia = g.index ? g.index.array : null;
      t = _blobTpl[key] = { pos: pa, uv: ua, idx: ia, n: pa.length / 3 };
      g.dispose();
    }
    return t;
  }

  // Add a lumpy, noise-displaced ellipsoid: the organic building block for
  // leaf clusters, moss caps, blossoms, mushroom caps and weathered rocks.
  // o: {x,y,z, rx,ry,rz, rotX,rotY,rotZ, lump, seed, color, top, bottom,
  //     segW, segH, smooth (default true)}
  function addBlob(mesh, o) {
    const segW = o.segW || 5;
    const segH = o.segH || 3;
    const tpl = blobTpl(segW, segH);
    const pos = tpl.pos, uv = tpl.uv, idx = tpl.idx, n = tpl.n;
    const rx = o.rx, ry = o.ry === undefined ? rx : o.ry, rz = o.rz === undefined ? rx : o.rz;
    const cx = o.x || 0, cy = o.y || 0, cz = o.z || 0;
    const rotX = o.rotX || 0, rotY = o.rotY || 0, rotZ = o.rotZ || 0;
    const amp = o.lump === undefined ? 0.16 : o.lump;
    const seed = o.seed || 1;
    const smooth = o.smooth !== false;
    const base = colLin(o.color || '#ffffff');
    const topC = o.top ? (Array.isArray(o.top) ? o.top : colLin(o.top)) : colScale(base, 1.28);
    const botC = o.bottom ? (Array.isArray(o.bottom) ? o.bottom : colLin(o.bottom)) : colScale(base, 0.60);
    const ph1 = seed * 0.71 + 1.3, ph2 = seed * 1.29 + 2.7, ph3 = seed * 2.13 + 0.9;
    const repsU = Math.max(1, Math.round(TAU * (rx + rz) * 0.5 / UV_TILE));
    const repsV = Math.max(1, Math.round(Math.PI * ry / UV_TILE));
    const uOff = hash(seed | 0, 7, 91) * 8.0;
    const vOff = hash(seed | 0, 11, 97) * 8.0;
    const tp = new Float32Array(n * 3);
    const tc = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const dx = pos[i * 3], dy = pos[i * 3 + 1], dz = pos[i * 3 + 2];
      const lump = 0.6 * Math.sin(dx * 3.1 + ph1) * Math.sin(dy * 2.7 + ph2)
        + 0.42 * Math.sin(dz * 2.4 + ph3 + dx * 2.2)
        + 0.26 * Math.sin((dx + dz) * 3.6 + ph2 * 0.5) * Math.cos(dy * 3.1 + ph1);
      const lf = 1 + amp * lump;
      const rv = rotYXZ(dx * rx * lf, dy * ry * lf, dz * rz * lf, rotX, rotY, rotZ);
      tp[i * 3] = cx + rv[0];
      tp[i * 3 + 1] = cy + rv[1];
      tp[i * 3 + 2] = cz + rv[2];
      // soft sunlit top-to-bottom gradient
      const tt = clamp((dy + 1) * 0.5, 0, 1);
      const c = colMix(botC, topC, tt);
      const jit = 0.93 + 0.14 * hash(Math.floor(dx * 47 + seed * 3.7), Math.floor(dz * 41 + seed * 1.9), 43);
      tc[i * 3] = c[0] * jit; tc[i * 3 + 1] = c[1] * jit; tc[i * 3 + 2] = c[2] * jit;
    }
    const faceCount = idx ? idx.length / 3 : n / 3;
    const faceN = new Float32Array(faceCount * 3);
    let sn = null;
    if (smooth) sn = new Float32Array(n * 3);
    for (let f = 0; f < faceCount; f++) {
      const i0 = idx ? idx[f * 3] : f * 3;
      const i1 = idx ? idx[f * 3 + 1] : f * 3 + 1;
      const i2 = idx ? idx[f * 3 + 2] : f * 3 + 2;
      const ax = tp[i0 * 3], ay = tp[i0 * 3 + 1], az = tp[i0 * 3 + 2];
      const e1x = tp[i1 * 3] - ax, e1y = tp[i1 * 3 + 1] - ay, e1z = tp[i1 * 3 + 2] - az;
      const e2x = tp[i2 * 3] - ax, e2y = tp[i2 * 3 + 1] - ay, e2z = tp[i2 * 3 + 2] - az;
      let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l > 1e-9) { nx /= l; ny /= l; nz /= l; } else { nx = 0; ny = 1; nz = 0; }
      faceN[f * 3] = nx; faceN[f * 3 + 1] = ny; faceN[f * 3 + 2] = nz;
      if (sn) {
        sn[i0 * 3] += nx; sn[i0 * 3 + 1] += ny; sn[i0 * 3 + 2] += nz;
        sn[i1 * 3] += nx; sn[i1 * 3 + 1] += ny; sn[i1 * 3 + 2] += nz;
        sn[i2 * 3] += nx; sn[i2 * 3 + 1] += ny; sn[i2 * 3 + 2] += nz;
      }
    }
    if (sn) {
      for (let i = 0; i < n; i++) {
        const x = sn[i * 3], y = sn[i * 3 + 1], z = sn[i * 3 + 2];
        const l = Math.sqrt(x * x + y * y + z * z) || 1;
        sn[i * 3] = x / l; sn[i * 3 + 1] = y / l; sn[i * 3 + 2] = z / l;
      }
    }
    for (let f = 0; f < faceCount; f++) {
      const i0 = idx ? idx[f * 3] : f * 3;
      const i1 = idx ? idx[f * 3 + 1] : f * 3 + 1;
      const i2 = idx ? idx[f * 3 + 2] : f * 3 + 2;
      const nx = sn ? sn[i0 * 3] : faceN[f * 3];
      const ny = sn ? sn[i0 * 3 + 1] : faceN[f * 3 + 1];
      const nz = sn ? sn[i0 * 3 + 2] : faceN[f * 3 + 2];
      const write = function (i, bx, by, bz) {
        mesh.pos.push(tp[i * 3], tp[i * 3 + 1], tp[i * 3 + 2]);
        mesh.nrm.push(bx, by, bz);
        mesh.col.push(tc[i * 3], tc[i * 3 + 1], tc[i * 3 + 2]);
        mesh.uv.push(uv[i * 2] * repsU + uOff, uv[i * 2 + 1] * repsV + vOff);
      };
      if (sn) {
        write(i0, sn[i0 * 3], sn[i0 * 3 + 1], sn[i0 * 3 + 2]);
        write(i1, sn[i1 * 3], sn[i1 * 3 + 1], sn[i1 * 3 + 2]);
        write(i2, sn[i2 * 3], sn[i2 * 3 + 1], sn[i2 * 3 + 2]);
      } else {
        const fx = faceN[f * 3], fy = faceN[f * 3 + 1], fz = faceN[f * 3 + 2];
        write(i0, fx, fy, fz);
        write(i1, fx, fy, fz);
        write(i2, fx, fy, fz);
      }
    }
  }

  // Add a tapered, ridged, bent trunk or limb along a list of rings
  // ({x,y,z,r, twist?}). Bark UVs run vertically along the limb's arc length.
  function addTrunk(mesh, o) {
    const rings = o.rings;
    const sides = o.sides || 7;
    const ridges = o.ridges || 5;
    const ridgeAmp = o.ridgeAmp === undefined ? 0.16 : o.ridgeAmp;
    const ridgePhase = o.phase || 0;
    const seed = o.seed || 1;
    const base = colLin(o.color || '#7c5532');
    const hi = o.hi ? colLin(o.hi) : colScale(base, 1.26);
    const lo = o.lo ? colLin(o.lo) : colScale(base, 0.58);
    const ringN = rings.length;
    if (ringN < 2) return;
    const arcs = [0];
    for (let k = 1; k < ringN; k++) {
      const a = rings[k - 1], b = rings[k];
      arcs[k] = arcs[k - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }
    let rSum = 0;
    for (let k = 0; k < ringN; k++) rSum += rings[k].r;
    const rAvg = rSum / ringN;
    const repsU = Math.max(1, Math.round(TAU * rAvg / UV_TILE));
    const uOff = hash(seed, 17, 71) * 6.0;
    const vOff = hash(seed, 19, 73) * 6.0;
    const grid = [];
    for (let k = 0; k < ringN; k++) {
      const ring = rings[k];
      let tx, ty, tz;
      if (k === 0) {
        tx = rings[1].x - ring.x; ty = rings[1].y - ring.y; tz = rings[1].z - ring.z;
      } else if (k === ringN - 1) {
        tx = ring.x - rings[k - 1].x; ty = ring.y - rings[k - 1].y; tz = ring.z - rings[k - 1].z;
      } else {
        tx = rings[k + 1].x - rings[k - 1].x; ty = rings[k + 1].y - rings[k - 1].y; tz = rings[k + 1].z - rings[k - 1].z;
      }
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      // Perpendicular basis with u × v = tangent so the quad winding stays outward.
      const refZ = Math.abs(ty) > 0.75 ? 0 : 1;
      const refX = Math.abs(ty) > 0.75 ? 1 : 0;
      const d0 = refX * tx + refZ * tz;
      let ux = refX - tx * d0, uy = -ty * d0, uz = refZ - tz * d0;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
      const twist = ring.twist || 0;
      const hT = ringN > 1 ? k / (ringN - 1) : 0;
      const row = [];
      for (let j = 0; j <= sides; j++) {
        const ang = (j / sides) * TAU + twist;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const ridge = Math.cos(ridges * ang + ridgePhase + k * 0.55 + seed * 0.3);
        const wobble = 1 + 0.04 * Math.sin(ang * 5.1 + k * 1.7 + seed);
        const r = ring.r * (1 + ridgeAmp * ridge * wobble);
        const px = ring.x + (ux * ca + vx * sa) * r;
        const py = ring.y + (uy * ca + vy * sa) * r;
        const pz = ring.z + (uz * ca + vz * sa) * r;
        const ridgeT = ridge * 0.5 + 0.5;
        const c0 = colMix(lo, hi, clamp(0.20 + 0.62 * ridgeT + 0.16 * hT, 0, 1));
        const jitter = 0.90 + 0.20 * hash(j + k * 13 + seed, k, 37);
        row.push({
          p: [px, py, pz],
          c: [c0[0] * jitter, c0[1] * jitter, c0[2] * jitter],
          u: [((j / sides) * repsU) + uOff, (arcs[k] / UV_TILE) + vOff]
        });
      }
      grid.push(row);
    }
    for (let k = 0; k < ringN - 1; k++) {
      const rA = grid[k], rB = grid[k + 1];
      for (let j = 0; j < sides; j++) {
        const A = rA[j], B = rA[j + 1], C = rB[j], D = rB[j + 1];
        mesh.triFlat(A.p, B.p, C.p, A.c, B.c, C.c, A.u, B.u, C.u);
        mesh.triFlat(B.p, D.p, C.p, B.c, D.c, C.c, B.u, D.u, C.u);
      }
    }
  }

  // Sample the centreline of a limb definition array
  // [x0,y0,z0, dx,dy,dz, len, r0, r1, steps, sagX,sagY,sagZ] at parameter t.
  function limbPoint(L, t) {
    const dl = Math.hypot(L[3], L[4], L[5]) || 1;
    const bend = Math.sin(t * Math.PI);
    return [
      L[0] + (L[3] / dl) * L[6] * t + L[10] * bend,
      L[1] + (L[4] / dl) * L[6] * t + L[11] * bend,
      L[2] + (L[5] / dl) * L[6] * t + L[12] * bend
    ];
  }

  // Sample a curved limb from (x0,y0,z0) along (dx,dy,dz) for `len` px,
  // tapering from r0 to r1, with mid-span sag offsets.
  function limbRings(x0, y0, z0, dx, dy, dz, len, r0, r1, steps, sagX, sagY, sagZ) {
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx /= dl; dy /= dl; dz /= dl;
    const rings = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const bend = Math.sin(t * Math.PI);
      rings.push({
        x: x0 + dx * len * t + (sagX || 0) * bend,
        y: y0 + dy * len * t + (sagY || 0) * bend,
        z: z0 + dz * len * t + (sagZ || 0) * bend,
        r: r0 + (r1 - r0) * Math.pow(t, 0.85)
      });
    }
    return rings;
  }
  function trunkRings(n, fn) {
    const rings = [];
    for (let i = 0; i <= n; i++) rings.push(fn(i / n));
    return rings;
  }

  // Add a curved ribbon strip (grass blade, fern frond, hanging moss strand).
  // Ribbons are emitted double-sided so they read from every camera angle.
  // o: {x,y,z, heading (radians around Y), lean, height, width, segs, bend,
  //     colBase, colTip, seed, hang (default false)}
  function addRibbon(mesh, o) {
    const hx = o.x || 0, hy = o.y || 0, hz = o.z || 0;
    const heading = o.heading || 0;
    const lean = o.lean === undefined ? 0.3 : o.lean;
    const height = o.height;
    const width = o.width === undefined ? 5 : o.width;
    const segs = o.segs || 3;
    const bend = o.bend || 0;
    const hang = !!o.hang;
    const seed = o.seed || 1;
    const cBase = colLin(o.colBase || '#3e7d37');
    const cTip = colLin(o.colTip || '#8ad868');
    const uOff = hash(seed, 23, 111) * 5.0;
    const vOff = hash(seed, 29, 113) * 5.0;
    const dirX = Math.cos(heading), dirZ = Math.sin(heading);
    const sideX = -dirZ, sideZ = dirX;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const along = hang ? 1 : 1;
      // Horizontal drift: `lean` sets the outward lean at the tip as a
      // fraction of height, while `bend` adds a gentle mid-span arch measured
      // in world px (never a huge flat splay across the ground).
      const drift = height * lean * t * t + bend * Math.sin(t * Math.PI) * t;
      const y = hang ? hy - height * t * (0.92 + 0.08 * Math.sin(t * Math.PI)) : hy + height * t * (1 - 0.06 * t);
      const cx = hx + dirX * drift;
      const cz = hz + dirZ * drift;
      const taper = hang ? Math.pow(1 - t, 1.05) : Math.pow(1 - t, 0.85);
      const w = width * taper * (0.72 + 0.5 * Math.sin(Math.min(1, t * 1.7) * Math.PI * 0.5));
      const c = colMix(cBase, cTip, clamp(t * 0.95 + 0.05 * hash(seed, i, 117), 0, 1));
      pts.push({
        c: [cx, y, cz],
        s: [sideX * w * 0.5, 0, sideZ * w * 0.5],
        col: c,
        t: t
      });
    }
    function emitStrip(flip) {
      for (let i = 0; i < segs; i++) {
        const a = pts[i], b = pts[i + 1];
        const al = [a.c[0] - a.s[0], a.c[1], a.c[2] - a.s[2]];
        const ar = [a.c[0] + a.s[0], a.c[1], a.c[2] + a.s[2]];
        const bl = [b.c[0] - b.s[0], b.c[1], b.c[2] - b.s[2]];
        const br = [b.c[0] + b.s[0], b.c[1], b.c[2] + b.s[2]];
        const u0 = [uOff + 0.0, vOff + a.t * height / UV_TILE];
        const u1 = [uOff + width / UV_TILE, vOff + a.t * height / UV_TILE];
        const u2 = [uOff + 0.0, vOff + b.t * height / UV_TILE];
        const u3 = [uOff + width / UV_TILE, vOff + b.t * height / UV_TILE];
        const isTip = b.t >= 0.999;
        const tris = isTip
          ? [[al, ar, b.c, a.col, a.col, b.col, u0, u1, u2]]
          : [
              [al, ar, br, a.col, a.col, b.col, u0, u1, u3],
              [al, br, bl, a.col, b.col, b.col, u0, u3, u2]
            ];
        for (let ti = 0; ti < tris.length; ti++) {
          const tr = tris[ti];
          if (flip) mesh.triFlat(tr[0], tr[2], tr[1], tr[3], tr[5], tr[4], tr[6], tr[8], tr[7]);
          else mesh.triFlat(tr[0], tr[1], tr[2], tr[3], tr[4], tr[5], tr[6], tr[7], tr[8]);
        }
      }
    }
    emitStrip(false);
    emitStrip(true);
  }

  // ---- trees ------------------------------------------------------------
  function buildPine(variant) {
    const barkMesh = new RawMesh();
    const leafMesh = new RawMesh();
    const slim = variant !== 'pine';
    const trunkH = slim ? 300 : 260;
    const bendX = slim ? 7 : 5;
    const bendZ = slim ? -4 : -3;
    const bark = slim ? '#6b4f37' : '#805a34';
    const barkHi = slim ? '#9a7b5a' : '#b58553';
    const barkLo = slim ? '#3e2b1c' : '#51351d';
    const topY = slim ? 700 : 640;

    // Gnarled tapered trunk with a gentle bend and knotted root collar.
    addTrunk(barkMesh, {
      rings: trunkRings(5, function (t) {
        const bend = Math.sin(t * Math.PI) * 0.4 + t * t;
        return {
          x: bendX * bend, y: t * trunkH, z: bendZ * bend,
          r: (slim ? 13.5 : 16.5) * (1 - 0.72 * t) * (1 + 0.11 * Math.sin(t * 6.2)),
          twist: t * 0.8
        };
      }),
      sides: 7, ridges: 5, ridgeAmp: 0.17, ridgePhase: 0.6, seed: 31,
      color: bark, hi: barkHi, lo: barkLo
    });
    addTrunk(barkMesh, {
      rings: [{ x: 0, y: -5, z: 0, r: 22 }, { x: 0, y: 10, z: 0, r: 19 }, { x: 0, y: 32, z: 0, r: 16 }],
      sides: 6, ridges: 4, ridgeAmp: 0.2, ridgePhase: 2.1, seed: 37,
      color: bark, hi: barkHi, lo: barkLo
    });
    // Root buttresses splayed out at the base.
    for (let i = 0; i < 4; i++) {
      const a = i * TAU / 4 + 0.55 + hash(i, 3, 31) * 0.5;
      addTrunk(barkMesh, {
        rings: limbRings(Math.cos(a) * 9, 5, Math.sin(a) * 9, Math.cos(a), -0.32, Math.sin(a),
          40 + hash(i, 5, 37) * 12, 8, 2.6, 2, Math.sin(a + 1.5) * 7, 0, Math.cos(a + 1.5) * 7),
        sides: 5, ridges: 3, ridgeAmp: 0.2, seed: 41 + i, color: bark, hi: barkHi, lo: barkLo
      });
    }
    // Bare branch stubs poking out under the boughs.
    addTrunk(barkMesh, {
      rings: limbRings(-10, trunkH * 0.7, 4, -0.86, 0.55, 0.2, 54, 5.5, 2, 1, 4, -4, 2),
      sides: 4, ridges: 3, ridgeAmp: 0.15, seed: 53, color: bark, hi: barkHi, lo: barkLo
    });
    addTrunk(barkMesh, {
      rings: limbRings(11, trunkH * 0.78, -5, 0.86, 0.62, -0.24, 48, 5.5, 2, 1, -4, -3, -2),
      sides: 4, ridges: 3, ridgeAmp: 0.15, seed: 59, color: bark, hi: barkHi, lo: barkLo
    });

    // Layered drooping needle boughs: lumpy lobes ringing the trunk in tiers
    // that narrow and brighten toward the sunlit crown.
    const palette = slim
      ? ['#1b7d6c', '#259580', '#33aa8c', '#48c1a1', '#67d6b4', '#8be7c8']
      : ['#227b36', '#2e9243', '#3da54e', '#53b85a', '#6bca63', '#88d96e'];
    const tiers = slim ? [
      { y: 382, ring: 56, lobe: 37, count: 5, tilt: 0.62, drop: 14, seed: 101 },
      { y: 466, ring: 44, lobe: 31, count: 5, tilt: 0.55, drop: 12, seed: 103 },
      { y: 544, ring: 34, lobe: 25, count: 4, tilt: 0.48, drop: 10, seed: 107 },
      { y: 612, ring: 23, lobe: 19, count: 4, tilt: 0.4, drop: 8, seed: 109 },
      { y: 668, ring: 12, lobe: 13, count: 3, tilt: 0.25, drop: 5, seed: 113 }
    ] : [
      { y: 316, ring: 65, lobe: 43, count: 5, tilt: 0.62, drop: 14, seed: 121 },
      { y: 392, ring: 54, lobe: 36, count: 5, tilt: 0.58, drop: 12, seed: 123 },
      { y: 464, ring: 43, lobe: 29, count: 4, tilt: 0.52, drop: 10, seed: 127 },
      { y: 534, ring: 32, lobe: 22, count: 4, tilt: 0.44, drop: 8, seed: 131 },
      { y: 598, ring: 19, lobe: 16, count: 3, tilt: 0.3, drop: 5, seed: 137 }
    ];
    for (let ti = 0; ti < tiers.length; ti++) {
      const tier = tiers[ti];
      const baseAng = hash(tier.seed, ti, 139) * TAU;
      for (let l = 0; l < tier.count; l++) {
        const a = baseAng + (l / tier.count) * TAU + (hash(tier.seed + l, ti, 141) - 0.5) * 0.4;
        const jitter = hash(tier.seed + l * 3, ti, 143);
        const col = palette[Math.min(palette.length - 1, ti + (jitter > 0.62 ? 1 : 0))];
        addBlob(leafMesh, {
          x: Math.cos(a) * tier.ring + (jitter - 0.5) * 12,
          y: tier.y - tier.drop + (hash(tier.seed + l, ti, 147) - 0.5) * 14,
          z: Math.sin(a) * tier.ring + (jitter - 0.5) * 12,
          rx: tier.lobe * (0.82 + 0.2 * hash(tier.seed + l, ti, 149)),
          ry: tier.lobe * (0.98 + 0.18 * hash(tier.seed + l, ti, 151)),
          rz: tier.lobe * (0.82 + 0.2 * hash(tier.seed + l, ti, 153)),
          rotY: -a, rotZ: -(tier.tilt + (jitter - 0.5) * 0.18),
          rotX: (hash(tier.seed + l, ti, 157) - 0.5) * 0.35,
          lump: 0.18, seed: tier.seed + l * 7, color: col,
          top: palette[Math.min(palette.length - 1, ti + 2 + (l % 2))],
          bottom: palette[Math.max(0, ti - 1)],
          segW: ti < 2 ? 5 : 4, segH: 3
        });
      }
    }
    // Drooping skirt lobes at the lowest tier widen the silhouette.
    for (let s = 0; s < 2; s++) {
      const a = (s === 0 ? 1.5 : 4.55) + hash(s, 5, 161) * 0.5;
      addBlob(leafMesh, {
        x: Math.cos(a) * (tiers[0].ring + 10), y: tiers[0].y - 30, z: Math.sin(a) * (tiers[0].ring + 10),
        rx: tiers[0].lobe * 0.82, ry: tiers[0].lobe * 0.92, rz: tiers[0].lobe * 0.82,
        rotY: -a, rotZ: -0.78, lump: 0.2, seed: 171 + s, color: palette[0],
        top: palette[2], bottom: palette[0], segW: 4, segH: 3
      });
    }
    // Sunlit crown cap and a pair of bright top tufts.
    const lastTier = tiers[tiers.length - 1];
    addBlob(leafMesh, {
      x: bendX, y: lastTier.y + 24, z: bendZ, rx: lastTier.lobe * 0.85, ry: lastTier.lobe * 1.15, rz: lastTier.lobe * 0.85,
      rotZ: -0.12, lump: 0.2, seed: 181, color: palette[4],
      top: palette[5], bottom: palette[2], segW: 5, segH: 3
    });
    addBlob(leafMesh, {
      x: bendX + 12, y: lastTier.y + 38, z: bendZ - 7, rx: 10, ry: 15, rz: 10,
      rotZ: -0.42, lump: 0.16, seed: 185, color: palette[5], top: palette[5], bottom: palette[3], segW: 4, segH: 3
    });
    addBlob(leafMesh, {
      x: bendX - 9, y: lastTier.y + 34, z: bendZ + 9, rx: 9, ry: 13, rz: 9,
      rotZ: 0.36, lump: 0.16, seed: 189, color: palette[4], top: palette[5], bottom: palette[3], segW: 4, segH: 3
    });

    return setFlex(mergeParts([
      rawPart(barkMesh.geometry(), 'bark'),
      rawPart(leafMesh.geometry(), 'foliage')
    ], 'foliage'), trunkH * 0.45, topY, slim ? 16 : 15);
  }

  function buildOak() {
    const barkMesh = new RawMesh();
    const leafMesh = new RawMesh();
    const bark = '#805a35';
    const barkHi = '#b58552';
    const barkLo = '#4f331b';

    // Thick, gently bent trunk with a flared root collar.
    addTrunk(barkMesh, {
      rings: trunkRings(6, function (t) {
        const bend = Math.sin(t * Math.PI * 1.25) * 0.5 + t * t;
        return {
          x: 8 * bend + t * 4, y: t * 252,
          z: Math.cos(t * 2.2) * 5 - t * 5,
          r: 27 * (1 - 0.60 * t) * (1 + 0.1 * Math.sin(t * 7.4)),
          twist: t * 0.7
        };
      }),
      sides: 6, ridges: 6, ridgeAmp: 0.2, ridgePhase: 1.3, seed: 67,
      color: bark, hi: barkHi, lo: barkLo
    });
    addTrunk(barkMesh, {
      rings: [{ x: 0, y: -7, z: 0, r: 36 }, { x: 1, y: 12, z: 0, r: 31 }, { x: 2, y: 42, z: 0, r: 26 }],
      sides: 6, ridges: 5, ridgeAmp: 0.22, ridgePhase: 0.4, seed: 71,
      color: bark, hi: barkHi, lo: barkLo
    });
    for (let i = 0; i < 4; i++) {
      const a = i * TAU / 4 + 0.4 + hash(i, 4, 73) * 0.55;
      addTrunk(barkMesh, {
        rings: limbRings(Math.cos(a) * 13, 6, Math.sin(a) * 13, Math.cos(a), -0.3, Math.sin(a),
          58 + hash(i, 7, 79) * 16, 12, 4, 2, Math.sin(a + 1.2) * 9, 0, Math.cos(a + 1.2) * 9),
        sides: 5, ridges: 4, ridgeAmp: 0.22, seed: 81 + i, color: bark, hi: barkHi, lo: barkLo
      });
    }
    // Spreading limbs carrying the broad crown.
    const limbs = [
      [-1, 190, 0, -0.72, 0.70, 0.20, 170, 15, 4.5, 2, 12, 22, 8],
      [1, 198, 0, 0.74, 0.72, -0.20, 165, 15, 4.5, 2, -12, 22, -8],
      [0, 205, 0, 0.26, 0.78, 0.58, 150, 13, 4.2, 2, 8, 18, 12],
      [0, 210, 0, -0.30, 0.82, -0.70, 150, 13, 4.2, 2, -10, 16, -10],
      [0, 236, 0, 0.08, 1.0, -0.12, 136, 11, 3.8, 2, 4, 10, -4]
    ];
    for (let i = 0; i < limbs.length; i++) {
      const L = limbs[i];
      addTrunk(barkMesh, {
        rings: limbRings(L[0], L[1], L[2], L[3], L[4], L[5], L[6], L[7], L[8], L[9], L[10], L[11], L[12]),
        sides: 5, ridges: 4, ridgeAmp: 0.18, seed: 91 + i * 3, color: bark, hi: barkHi, lo: barkLo
      });
    }
    // Secondary forks reaching into the crown lobes, rooted on the limbs.
    const forks = [
      [limbs[0], 0.62, -0.64, 0.72, 0.36, 78, 7, 2.4, 5, 9, 4],
      [limbs[1], 0.62, 0.66, 0.70, -0.36, 72, 7, 2.4, -5, 8, -4],
      [limbs[2], 0.60, 0.36, 0.72, 0.64, 66, 6.5, 2.2, 4, 7, 6],
      [limbs[3], 0.60, -0.36, 0.74, -0.64, 62, 6.5, 2.2, -4, 6, -6]
    ];
    for (let i = 0; i < forks.length; i++) {
      const F = forks[i];
      const p0 = limbPoint(F[0], F[1]);
      addTrunk(barkMesh, {
        rings: limbRings(p0[0], p0[1], p0[2], F[2], F[3], F[4], F[5], F[6], F[7], 2, F[8], F[9], F[10]),
        sides: 4, ridges: 3, ridgeAmp: 0.16, seed: 131 + i, color: bark, hi: barkHi, lo: barkLo
      });
    }

    // Broad, rounded crown: overlapping lumpy leaf masses with bright
    // sunlit tops and deeper greens on the underside.
    const crown = [
      [0, 398, 0, 96, '#2f8f3c', '#54b958', '#286b31', 6, 4],
      [-122, 348, 30, 74, '#3fa04a', '#6cc663', '#2d7c36', 5, 3],
      [124, 354, -28, 72, '#47aa4c', '#79d16d', '#31883a', 5, 3],
      [6, 466, 18, 72, '#5cb84d', '#8add78', '#3b9142', 5, 3],
      [-64, 478, -24, 60, '#69c257', '#9ae883', '#468f44', 5, 3],
      [76, 470, 34, 57, '#7bcf62', '#abf08c', '#509644', 5, 3],
      [-112, 418, -52, 65, '#378c3a', '#62bc5a', '#286b31', 4, 3],
      [118, 422, 44, 62, '#44a648', '#75ca6a', '#308039', 4, 3],
      [0, 338, 86, 66, '#357f36', '#5ab954', '#25642c', 4, 3],
      [4, 360, -88, 68, '#3c8a3c', '#66c05d', '#2b7132', 4, 3],
      [-12, 518, 12, 42, '#8ad46d', '#b9f295', '#5ca554', 5, 3],
      [48, 506, -18, 38, '#79ca62', '#a8ed88', '#4f9447', 4, 3]
    ];
    for (let i = 0; i < crown.length; i++) {
      const L = crown[i];
      const hr = hash(i, 7, 271);
      addBlob(leafMesh, {
        x: L[0] + (hr - 0.5) * 16, y: L[1] + (hash(i, 11, 273) - 0.5) * 10, z: L[2] + (hash(i, 13, 277) - 0.5) * 16,
        rx: L[3] * (0.94 + 0.12 * hr), ry: L[3] * (0.86 + 0.12 * hash(i, 17, 279)), rz: L[3] * (0.94 + 0.1 * hash(i, 19, 281)),
        rotX: (hash(i, 23, 283) - 0.5) * 0.45, rotY: hr * TAU, rotZ: (hash(i, 29, 287) - 0.5) * 0.35,
        lump: 0.17, seed: 291 + i * 5, color: L[4], top: L[5], bottom: L[6],
        segW: L[7], segH: L[8]
      });
    }
    return setFlex(mergeParts([
      rawPart(barkMesh.geometry(), 'bark'),
      rawPart(leafMesh.geometry(), 'foliage')
    ], 'foliage'), 235, 560, 11);
  }

  function buildDeadTree() {
    const barkMesh = new RawMesh();
    const mossMesh = new RawMesh();
    const bark = '#b6ab95';
    const barkHi = '#d8cfbc';
    const barkLo = '#7e7562';

    // Gnarled pale swamp trunk with a knotted, twisted stem.
    addTrunk(barkMesh, {
      rings: [
        { x: 0, y: -4, z: 0, r: 22 },
        { x: -2, y: 24, z: 3, r: 19, twist: 0.2 },
        { x: 3, y: 80, z: 1, r: 16, twist: 0.5 },
        { x: 8, y: 140, z: 5, r: 13, twist: 0.8 },
        { x: 10, y: 195, z: 7, r: 10, twist: 1.1 },
        { x: 5, y: 238, z: 2, r: 8, twist: 1.4 },
        { x: -2, y: 270, z: -3, r: 6, twist: 1.7 },
        { x: 2, y: 298, z: -1, r: 3.6 }
      ],
      sides: 6, ridges: 6, ridgeAmp: 0.22, ridgePhase: 1.7, seed: 151,
      color: bark, hi: barkHi, lo: barkLo
    });
    // Knotted root collar and buttresses.
    addBlob(barkMesh, {
      x: 0, y: 12, z: 0, rx: 30, ry: 21, rz: 27, lump: 0.22, seed: 155,
      color: '#a79c88', top: '#c8beaa', bottom: '#7a7160', segW: 6, segH: 4, smooth: false
    });
    for (let i = 0; i < 4; i++) {
      const a = i * TAU / 4 + 0.5 + hash(i, 2, 157) * 0.6;
      addTrunk(barkMesh, {
        rings: limbRings(Math.cos(a) * 10, 6, Math.sin(a) * 10, Math.cos(a), -0.24, Math.sin(a),
          42 + hash(i, 6, 159) * 14, 10, 3.2, 2, Math.sin(a + 1.4) * 7, 0, Math.cos(a + 1.4) * 7),
        sides: 5, ridges: 4, ridgeAmp: 0.2, seed: 163 + i, color: '#a79c88', hi: barkHi, lo: barkLo
      });
    }
    // Bare, angular limbs reaching out in every direction.
    const limbs = [
      [-1, 214, 2, -0.86, 0.50, 0.10, 140, 10, 2.4, 2, 8, 10, 4],
      [4, 232, 4, 0.84, 0.60, -0.10, 136, 9, 2.2, 2, -8, 8, -4],
      [6, 210, 2, 0.25, 0.78, -0.75, 125, 9, 2.2, 2, 4, 12, -8],
      [2, 222, 0, -0.35, 0.72, 0.80, 120, 9, 2.1, 2, -5, 10, 8],
      [2, 252, 0, 0.10, 0.98, 0.14, 118, 8, 1.9, 2, 5, 6, -3],
      [4, 256, -2, -0.62, 0.85, -0.30, 106, 8, 2.0, 2, -7, 8, -4]
    ];
    for (let i = 0; i < limbs.length; i++) {
      const L = limbs[i];
      addTrunk(barkMesh, {
        rings: limbRings(L[0], L[1], L[2], L[3], L[4], L[5], L[6], L[7], L[8], L[9], L[10], L[11], L[12]),
        sides: 5, ridges: 4, ridgeAmp: 0.18, seed: 171 + i * 3,
        color: i % 2 ? '#a79b85' : '#b1a68f', hi: barkHi, lo: barkLo
      });
    }
    // Twigs fork off the limbs, rooted at each limb's outer stretch.
    const twigs = [
      [limbs[0], 0.85, -0.65, 0.62, 0.25, 46, 4.6, 1.3, 3, 4, 3],
      [limbs[1], 0.85, 0.62, 0.70, -0.35, 48, 4.6, 1.3, -3, 3, -3],
      [limbs[2], 0.85, 0.15, 0.70, -0.72, 46, 4.2, 1.2, 2, 3, -2],
      [limbs[3], 0.85, 0.05, 0.72, 0.60, 40, 4.2, 1.2, -2, 2, 2],
      [limbs[4], 0.85, 0.28, 0.90, 0.20, 44, 4.0, 1.1, 2, 2, 1]
    ];
    for (let i = 0; i < twigs.length; i++) {
      const T = twigs[i];
      const p0 = limbPoint(T[0], T[1]);
      addTrunk(barkMesh, {
        rings: limbRings(p0[0], p0[1], p0[2], T[2], T[3], T[4], T[5], T[6], T[7], 2, T[8], T[9], T[10]),
        sides: 4, ridges: 3, ridgeAmp: 0.15, seed: 191 + i, color: '#bfb49c', hi: barkHi, lo: barkLo
      });
    }
    // Mossy lichen clumps clinging to the limbs, trunk and root flare.
    const lm0 = limbPoint(limbs[0], 0.72);
    addBlob(mossMesh, {
      x: lm0[0], y: lm0[1] + 6, z: lm0[2], rx: 24, ry: 17, rz: 20, lump: 0.22, seed: 203, segW: 5, segH: 3, smooth: false,
      color: '#718542', top: '#93aa55', bottom: '#4e6030'
    });
    const lm1 = limbPoint(limbs[1], 0.65);
    addBlob(mossMesh, {
      x: lm1[0], y: lm1[1] + 5, z: lm1[2], rx: 20, ry: 14, rz: 18, lump: 0.22, seed: 207, segW: 4, segH: 3, smooth: false,
      color: '#7c9148', top: '#a0b85c', bottom: '#586b34'
    });
    addBlob(mossMesh, {
      x: 8, y: 136, z: 13, rx: 14, ry: 21, rz: 13, lump: 0.22, seed: 211, segW: 4, segH: 3, smooth: false,
      color: '#62753a', top: '#82954c', bottom: '#44552a'
    });
    addBlob(mossMesh, {
      x: -14, y: 26, z: 26, rx: 20, ry: 10, rz: 16, lump: 0.18, seed: 213, segW: 4, segH: 3, smooth: false,
      color: '#6b7d3c', top: '#87994c', bottom: '#4b5b2d'
    });
    return setFlex(mergeParts([
      rawPart(barkMesh.geometry(), 'bark'),
      rawPart(mossMesh.geometry(), 'moss')
    ], 'bark'), 160, 470, 9);
  }

  function buildGiantDeadTree() {
    const barkMesh = new RawMesh();
    const mossMesh = new RawMesh();
    const bark = '#bcae96';
    const barkHi = '#e0d4bd';
    const barkLo = '#847a65';

    // Massive twisted trunk with gnarled bends and a hollow scar.
    addTrunk(barkMesh, {
      rings: [
        { x: 0, y: -8, z: 0, r: 62 },
        { x: 2, y: 70, z: 4, r: 55, twist: 0.3 },
        { x: -8, y: 150, z: -4, r: 47, twist: 0.7 },
        { x: 10, y: 235, z: 8, r: 40, twist: 1.1 },
        { x: 3, y: 310, z: -3, r: 32, twist: 1.5 },
        { x: -6, y: 375, z: 4, r: 22, twist: 1.9 },
        { x: 2, y: 430, z: 2, r: 11, twist: 2.3 }
      ],
      sides: 7, ridges: 7, ridgeAmp: 0.24, ridgePhase: 0.9, seed: 221,
      color: bark, hi: barkHi, lo: barkLo
    });
    // Hollow scar and a ring of flared roots gripping the ground.
    addBlob(barkMesh, {
      x: 18, y: 228, z: 20, rx: 20, ry: 28, rz: 16, rotZ: 0.25, lump: 0.24, seed: 225,
      color: '#574b39', top: '#6f614a', bottom: '#352c21', segW: 6, segH: 4, smooth: false
    });
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5 + 0.35 + hash(i, 9, 227) * 0.5;
      addTrunk(barkMesh, {
        rings: limbRings(Math.cos(a) * 28, 4, Math.sin(a) * 28, Math.cos(a), -0.42, Math.sin(a),
          100 + hash(i, 11, 229) * 30, 26, 8, 2, Math.sin(a + 1.3) * 20, 0, Math.cos(a + 1.3) * 20),
        sides: 6, ridges: 5, ridgeAmp: 0.22, seed: 231 + i, color: '#aa9c85', hi: barkHi, lo: barkLo
      });
    }
    // Giant limbs sweeping outward and upward.
    const limbs = [
      [-24, 306, 4, -0.88, 0.42, 0.12, 248, 25, 7, 3, 18, 30, 8],
      [26, 318, -8, 0.86, 0.50, -0.14, 238, 25, 7, 3, -18, 28, -8],
      [6, 330, -4, 0.20, 0.62, -0.76, 225, 22, 6, 3, 10, 28, -16],
      [-8, 316, 6, -0.34, 0.55, 0.78, 218, 21, 6, 3, -10, 26, 16],
      [4, 350, 0, -0.44, 0.88, 0.18, 205, 18, 5, 3, -10, 18, 4],
      [2, 355, 2, 0.42, 0.90, -0.16, 195, 17, 5, 3, 10, 16, -4]
    ];
    for (let i = 0; i < limbs.length; i++) {
      const L = limbs[i];
      addTrunk(barkMesh, {
        rings: limbRings(L[0], L[1], L[2], L[3], L[4], L[5], L[6], L[7], L[8], L[9], L[10], L[11], L[12]),
        sides: 6, ridges: 5, ridgeAmp: 0.2, seed: 241 + i * 3,
        color: i % 2 ? '#b0a28b' : '#a89a84', hi: barkHi, lo: barkLo
      });
    }
    // Sweeping secondary limbs forking off the main limbs, plus crown spires.
    const spires = [];
    const forkDefs = [
      { from: 0, t: 0.82, dx: -0.55, dy: 0.80, dz: 0.25, len: 105, r0: 12, r1: 3.2, sag: [-10, 10, 5] },
      { from: 1, t: 0.82, dx: 0.56, dy: 0.78, dz: -0.22, len: 100, r0: 12, r1: 3.2, sag: [10, 10, -5] },
      { from: 2, t: 0.80, dx: 0.30, dy: 0.75, dz: -0.55, len: 92, r0: 11, r1: 3, sag: [5, 10, -8] },
      { from: 3, t: 0.80, dx: -0.30, dy: 0.72, dz: 0.60, len: 88, r0: 10, r1: 3, sag: [-5, 10, 8] },
      { from: 4, t: 0.85, dx: -0.30, dy: 0.90, dz: 0.10, len: 88, r0: 11, r1: 2.8, sag: [-5, 10, 2] },
      { from: 5, t: 0.85, dx: 0.30, dy: 0.92, dz: -0.15, len: 82, r0: 10, r1: 2.6, sag: [5, 10, -2] }
    ];
    for (let i = 0; i < forkDefs.length; i++) {
      const F = forkDefs[i];
      const p0 = limbPoint(limbs[F.from], F.t);
      spires.push([p0[0], p0[1], p0[2], F.dx, F.dy, F.dz, F.len, F.r0, F.r1, 2, F.sag[0], F.sag[1], F.sag[2]]);
    }
    // Two gnarly mid-limb forks arching up from the sweeping limbs.
    const fm0 = limbPoint(limbs[0], 0.55);
    spires.push([fm0[0], fm0[1], fm0[2], -0.20, 0.92, 0.15, 76, 9, 2.6, 2, -6, 8, 4]);
    const fm1 = limbPoint(limbs[1], 0.55);
    spires.push([fm1[0], fm1[1], fm1[2], 0.38, 0.85, -0.35, 72, 9, 2.6, 2, 6, 8, -4]);
    // Crown spire rising from the trunk top.
    spires.push([2, 430, 2, 0.04, 0.96, 0.06, 128, 14, 4.5, 2, 6, 10, -3]);
    for (let i = 0; i < spires.length; i++) {
      const S = spires[i];
      addTrunk(barkMesh, {
        rings: limbRings(S[0], S[1], S[2], S[3], S[4], S[5], S[6], S[7], S[8], S[9], S[10], S[11], S[12]),
        sides: 5, ridges: 4, ridgeAmp: 0.18, seed: 261 + i, color: '#bfb29b', hi: barkHi, lo: barkLo
      });
    }
    // Moss tufts crowning the limb tips and clinging to the trunk.
    function addMossTuft(L, t, rx, ry, rz, seed, col, top, bot, w, h) {
      const p = limbPoint(L, t);
      addBlob(mossMesh, {
        x: p[0], y: p[1] + ry * 0.12, z: p[2], rx: rx, ry: ry, rz: rz, lump: 0.22, seed: seed,
        segW: w, segH: h, smooth: false, color: col, top: top, bottom: bot
      });
    }
    addMossTuft(limbs[0], 0.98, 38, 26, 32, 271, '#6f803c', '#93aa50', '#4c5c2c', 6, 4);
    addMossTuft(limbs[1], 0.98, 34, 23, 29, 273, '#7c8d42', '#a0b85a', '#566632', 5, 3);
    addMossTuft(limbs[4], 1.0, 26, 20, 24, 275, '#5f7032', '#82954a', '#415026', 5, 3);
    addMossTuft(limbs[2], 0.95, 24, 18, 22, 279, '#6c7d3b', '#8fa04e', '#485829', 5, 3);
    addMossTuft(limbs[3], 0.95, 24, 18, 22, 283, '#6f803c', '#93aa50', '#4c5c2c', 5, 3);
    addBlob(mossMesh, {
      x: -22, y: 178, z: 30, rx: 22, ry: 32, rz: 20, lump: 0.22, seed: 277, segW: 4, segH: 3, smooth: false,
      color: '#76863e', top: '#99aa52', bottom: '#4d5b2c'
    });
    addBlob(mossMesh, {
      x: 24, y: 12, z: 40, rx: 30, ry: 14, rz: 24, lump: 0.18, seed: 281, segW: 4, segH: 3, smooth: false,
      color: '#69793a', top: '#87994c', bottom: '#49572c'
    });
    // Hanging moss strands dangling from the sweeping limbs.
    const strandDefs = [
      { from: 0, t: 0.78, len: 64, r: 6 },
      { from: 1, t: 0.78, len: 58, r: 5.5 },
      { from: 2, t: 0.75, len: 72, r: 5.5 },
      { from: 3, t: 0.75, len: 54, r: 5 },
      { from: 4, t: 0.60, len: 48, r: 5 },
      { from: 0, t: 0.50, len: 46, r: 4.5 },
      { from: 1, t: 0.45, len: 50, r: 4.5 }
    ];
    for (let i = 0; i < strandDefs.length; i++) {
      const D = strandDefs[i];
      const a = limbPoint(limbs[D.from], D.t);
      const r = D.r, len = D.len;
      addTrunk(mossMesh, {
        rings: [
          { x: a[0], y: a[1], z: a[2], r: r },
          { x: a[0] + 3, y: a[1] - len * 0.36, z: a[2] + 2, r: r * 0.66 },
          { x: a[0] - 2, y: a[1] - len * 0.72, z: a[2] - 1, r: r * 0.4 },
          { x: a[0] + 2, y: a[1] - len, z: a[2] + 2, r: r * 0.18 }
        ],
        sides: 4, ridges: 3, ridgeAmp: 0.15, phase: i, seed: 291 + i,
        color: i % 2 ? '#5c6c30' : '#677634', hi: '#8ea354', lo: '#3d4a1f'
      });
    }
    return setFlex(mergeParts([
      rawPart(barkMesh.geometry(), 'bark'),
      rawPart(mossMesh.geometry(), 'moss')
    ], 'bark'), 220, 600, 9);
  }

  // ---- rocks and cliffs --------------------------------------------------
  // Weathered, naturally displaced boulders with lumpy moss caps and a few
  // grass ribbons sprouting from the crevices.
  function buildBoulder() {
    const rock = new RawMesh();
    const moss = new RawMesh();
    const veg = new RawMesh();
    addBlob(rock, {
      x: 0, y: 58, z: 0, rx: 100, ry: 66, rz: 92, lump: 0.28, seed: 311,
      color: '#98a295', top: '#c6ccbf', bottom: '#667066', segW: 6, segH: 4, smooth: false
    });
    addBlob(rock, {
      x: -88, y: 42, z: 24, rx: 66, ry: 52, rz: 60, rotX: 0.12, rotY: 0.7, lump: 0.3, seed: 313,
      color: '#858f83', top: '#b3baab', bottom: '#5d665d', segW: 5, segH: 3, smooth: false
    });
    addBlob(rock, {
      x: 84, y: 40, z: -20, rx: 56, ry: 46, rz: 52, rotY: 2.1, rotZ: 0.1, lump: 0.3, seed: 317,
      color: '#7f9083', top: '#a8b9a3', bottom: '#59685c', segW: 5, segH: 3, smooth: false
    });
    addBlob(rock, {
      x: 14, y: 96, z: -24, rx: 44, ry: 32, rz: 42, rotY: 0.5, lump: 0.26, seed: 319,
      color: '#b8c0b3', top: '#d9dfd3', bottom: '#8a9488', segW: 4, segH: 3, smooth: false
    });
    // Moss caps draping the crown and shoulders.
    addBlob(moss, {
      x: -18, y: 100, z: 6, rx: 64, ry: 19, rz: 56, lump: 0.2, seed: 331,
      color: '#69a24e', top: '#96c874', bottom: '#4b7d38', segW: 5, segH: 3
    });
    addBlob(moss, {
      x: 64, y: 84, z: 16, rx: 38, ry: 14, rz: 34, lump: 0.22, seed: 333,
      color: '#74ab56', top: '#9ed07b', bottom: '#517f3c', segW: 4, segH: 3
    });
    addBlob(moss, {
      x: -68, y: 86, z: -34, rx: 30, ry: 12, rz: 28, lump: 0.2, seed: 337,
      color: '#5c9445', top: '#86bb67', bottom: '#417035', segW: 4, segH: 3
    });
    // Grass blades sprouting out of the moss.
    const tufts = [
      [26, 110, 6, 0.35, 32, '#7ea955'], [-8, 108, 28, 1.9, 28, '#88b25e'],
      [40, 102, -18, -0.9, 26, '#75a150']
    ];
    for (let i = 0; i < tufts.length; i++) {
      const t = tufts[i];
      for (let b = 0; b < 3; b++) {
        addRibbon(veg, {
          x: t[0] + (hash(i, b, 341) - 0.5) * 7, y: t[1] - 4, z: t[2] + (hash(i, b, 343) - 0.5) * 7,
          heading: t[3] + (b - 1) * 0.55, lean: 0.34, height: t[4] * (0.82 + hash(i, b, 347) * 0.3),
          width: 4.6, segs: 2, bend: 3.5, colBase: '#558c40', colTip: t[5], seed: 351 + i * 5 + b
        });
      }
    }
    const geo = mergeParts([
      rawPart(rock.geometry(), 'stone'),
      rawPart(moss.geometry(), 'moss'),
      rawPart(veg.geometry(), 'foliage')
    ], 'stone');
    // Built slightly oversized; the prop scale (0.2–0.4) lands it at a chunky
    // knee-to-waist height.
    geo.scale(1.4, 1.4, 1.4);
    geo.computeBoundingSphere();
    return geo;
  }

  // Rounded highland cliff outcrop: stacked weathered rock masses (no boxes)
  // with mossy ledges and exposed glowing rune-ore crystals.
  function buildCliffOutcrop() {
    const rock = new RawMesh();
    const moss = new RawMesh();
    // Broad base buttresses sinking slightly below the anchor so the outcrop
    // stays planted on rolling highland slopes.
    addBlob(rock, {
      x: 0, y: 54, z: 0, rx: 132, ry: 76, rz: 100, lump: 0.28, seed: 361,
      color: '#868c80', top: '#b4b9aa', bottom: '#5b6057', segW: 7, segH: 4, smooth: false
    });
    addBlob(rock, {
      x: -96, y: 64, z: 26, rx: 84, ry: 66, rz: 78, rotY: 0.9, lump: 0.3, seed: 363,
      color: '#7d8479', top: '#a8ad9f', bottom: '#535951', segW: 5, segH: 3, smooth: false
    });
    addBlob(rock, {
      x: 98, y: 58, z: -30, rx: 82, ry: 68, rz: 76, rotY: 1.6, lump: 0.3, seed: 367,
      color: '#747c74', top: '#9ea59b', bottom: '#4e5550', segW: 5, segH: 3, smooth: false
    });
    // Central stack and upper ledge.
    addBlob(rock, {
      x: 0, y: 132, z: 0, rx: 104, ry: 84, rz: 90, rotY: 0.4, lump: 0.26, seed: 369,
      color: '#949a8d', top: '#bfc4b5', bottom: '#666c64', segW: 6, segH: 4, smooth: false
    });
    addBlob(rock, {
      x: -12, y: 212, z: 2, rx: 80, ry: 60, rz: 72, rotY: 1.1, lump: 0.24, seed: 371,
      color: '#a3a89c', top: '#ced3c4', bottom: '#747b70', segW: 6, segH: 4, smooth: false
    });
    // Secondary pillar and cap rock.
    addBlob(rock, {
      x: 86, y: 168, z: -24, rx: 48, ry: 62, rz: 46, rotY: 2.3, lump: 0.26, seed: 373,
      color: '#999f92', top: '#c4c9bb', bottom: '#6c736a', segW: 5, segH: 3, smooth: false
    });
    addBlob(rock, {
      x: 86, y: 230, z: -24, rx: 32, ry: 24, rz: 30, lump: 0.24, seed: 375,
      color: '#c2c7b9', top: '#e0e4d7', bottom: '#969c8f', segW: 4, segH: 3, smooth: false
    });
    // Mossy caps and lichen patches on the ledges.
    addBlob(moss, {
      x: -8, y: 252, z: 0, rx: 68, ry: 17, rz: 60, lump: 0.2, seed: 381,
      color: '#62994c', top: '#92c370', bottom: '#477536', segW: 5, segH: 3
    });
    addBlob(moss, {
      x: 86, y: 218, z: -24, rx: 36, ry: 12, rz: 33, lump: 0.22, seed: 383,
      color: '#74a956', top: '#9fd17b', bottom: '#517f3c', segW: 4, segH: 3
    });
    addBlob(moss, {
      x: -76, y: 118, z: 34, rx: 36, ry: 13, rz: 34, lump: 0.22, seed: 387,
      color: '#5b9445', top: '#87bb68', bottom: '#427034', segW: 4, segH: 3
    });
    addBlob(moss, {
      x: 26, y: 152, z: -42, rx: 30, ry: 12, rz: 26, lump: 0.22, seed: 389,
      color: '#72a755', top: '#9cd078', bottom: '#4e7c3a', segW: 4, segH: 3
    });
    // Loose rock chips around the base.
    const chips = [
      [128, 16, 34, 22, 14, 20, '#a4a99c', 1.0],
      [-130, 14, -30, 18, 12, 17, '#8f9488', 1.2],
      [36, 12, 82, 16, 10, 15, '#b6bbb0', 1.4]
    ];
    for (let i = 0; i < chips.length; i++) {
      const c = chips[i];
      addBlob(rock, {
        x: c[0], y: c[1], z: c[2], rx: c[3], ry: c[4], rz: c[5], rotY: c[7], lump: 0.26, seed: 401 + i,
        color: c[6], top: colScale(colLin(c[6]), 1.25), bottom: colScale(colLin(c[6]), 0.68),
        segW: 4, segH: 3, smooth: false
      });
    }
    const parts = [
      rawPart(rock.geometry(), 'stone'),
      rawPart(moss.geometry(), 'moss')
    ];
    // Exposed ore veins: glowing rune crystals in amber, gold and sky-blue,
    // seated on the rock shoulders and ledges where they protrude visibly.
    parts.push(part(new THREE.OctahedronGeometry(22, 0), '#ffd968', -55, 112, 50, 0.3, 0.6, 0.2));
    parts.push(part(new THREE.OctahedronGeometry(17, 0), '#ffb54c', -30, 128, 44, 0.4, 1.1, 0.3));
    parts.push(part(new THREE.OctahedronGeometry(15, 0), '#ffe9a0', 38, 108, 68, 0.2, 0.8, 0.4));
    parts.push(part(new THREE.OctahedronGeometry(19, 0), '#8fe6ff', 72, 100, -62, 0.3, 0.3, 0.2));
    parts.push(part(new THREE.OctahedronGeometry(13, 0), '#c9f4ff', 42, 156, 78, 0.5, 1.4, 0.1));
    parts.push(part(new THREE.OctahedronGeometry(17, 0), '#ffd166', -96, 100, -44, 0.2, 0.9, 0.3));
    parts.push(part(new THREE.OctahedronGeometry(13, 0), '#ffe27a', 22, 240, 56, 0.3, 0.2, 0.4));
    parts.push(part(new THREE.OctahedronGeometry(12, 0), '#ffcf5c', -46, 250, 50, 0.4, 1.0, 0.3));
    parts.push(part(new THREE.OctahedronGeometry(11, 0), '#8fe6ff', -52, 172, -70, 0.3, 0.7, 0.2));
    return mergeParts(parts, 'stone');
  }

  // ---- undergrowth geometry builders -------------------------------------
  const VEG_GEO = {};

  // Soft grass blade (curved double-sided ribbon) — shared by tufts, clumps,
  // mossy boulder sprinkles and hedge edging. `height` is the blade's world
  // height (short for ground cover), `lean` the tip's outward lean as a
  // fraction of height, and `bend` a gentle mid-blade arch in world px.
  function grassBlade(mesh, x, z, heading, lean, height, width, colBase, colTip, seed, bend, segs) {
    addRibbon(mesh, {
      x: x, y: 0, z: z, heading: heading, lean: lean, height: height, width: width,
      segs: segs === undefined ? 2 : segs, bend: bend === undefined ? 4 : bend,
      colBase: colBase, colTip: colTip, seed: seed
    });
  }

  function buildGrassTuft() {
    const mesh = new RawMesh();
    // A small rosette of short blades leaning gently outward — knee-height at
    // most and far smaller than the player. Soft natural greens, no neon.
    const blades = 9;
    for (let i = 0; i < blades; i++) {
      const a = i * TAU / blades + (hash(i, 3, 421) - 0.5) * 0.45;
      const r = 1.6 + hash(i, 5, 423) * 3.2;
      const hr = hash(i, 7, 425);
      grassBlade(mesh, Math.cos(a) * r, Math.sin(a) * r, a + (hr - 0.5) * 0.24,
        0.24 + hr * 0.12, 24 + hash(i, 9, 427) * 8, 5.2,
        i % 2 ? '#3d6b30' : '#467736', i % 2 ? '#79a24b' : '#82aa53', 431 + i, 3.8, 2);
    }
    // Low mossy base mound that hides the blade roots.
    addBlob(mesh, {
      x: 0, y: 2, z: 0, rx: 8.4, ry: 3.4, rz: 8.4, lump: 0.16, seed: 441, segW: 4, segH: 2,
      color: '#386330', top: '#4d7c3c', bottom: '#2a4e24'
    });
    return setFlex(mergeParts([rawPart(mesh.geometry(), 'foliage')], 'foliage'), 3, 33, 2.4);
  }

  function buildGrassClump() {
    const mesh = new RawMesh();
    // Taller clump of short, softly leaning blades for cover — still around
    // knee-to-thigh height on the player, never tall spikes.
    const blades = 13;
    for (let i = 0; i < blades; i++) {
      const a = i * TAU / blades + (hash(i, 3, 451) - 0.5) * 0.4;
      const r = 2.4 + hash(i, 5, 453) * 5.4;
      const hr = hash(i, 7, 455);
      grassBlade(mesh, Math.cos(a) * r, Math.sin(a) * r, a + (hr - 0.5) * 0.22,
        0.24 + hr * 0.14, 34 + hash(i, 9, 457) * 12, 6.2,
        i % 2 ? '#3e7133' : '#487a38', i % 2 ? '#7ca750' : '#86b159', 461 + i, 4.6, 2);
    }
    addBlob(mesh, {
      x: 0, y: 3, z: 0, rx: 11.2, ry: 4.2, rz: 11.2, lump: 0.16, seed: 471, segW: 4, segH: 2,
      color: '#37622e', top: '#4e7f3b', bottom: '#294b23'
    });
    return setFlex(mergeParts([rawPart(mesh.geometry(), 'foliage')], 'foliage'), 4, 45, 2.8);
  }

  function buildFern() {
    const mesh = new RawMesh();
    // Low leafy crown, then compact arching fronds radiating outward as short
    // curved ribbons with soft natural greens — a believable fern, not spikes.
    addBlob(mesh, {
      x: 0, y: 4, z: 0, rx: 13, ry: 6.4, rz: 13, lump: 0.18, seed: 481, segW: 4, segH: 2,
      color: '#305f2c', top: '#497a3c', bottom: '#244a22'
    });
    const fronds = [
      [0.00, 0.86, 29, 8.8], [0.78, 0.82, 32, 8.4], [1.58, 0.88, 30, 9.0], [2.36, 0.84, 27, 8.0],
      [3.14, 0.86, 31, 8.6], [3.92, 0.82, 26, 7.8], [4.71, 0.88, 30, 8.4], [5.50, 0.84, 27, 8.2]
    ];
    for (let i = 0; i < fronds.length; i++) {
      const f = fronds[i];
      const hr = hash(i, 3, 491);
      addRibbon(mesh, {
        x: 0, y: 7, z: 0, heading: f[0], lean: f[1], height: f[2] * (0.92 + hr * 0.16), width: f[3],
        segs: 3, bend: 10, colBase: '#33632e', colTip: i % 2 ? '#88af58' : '#80a852', seed: 493 + i
      });
    }
    // Young upright fronds in the centre.
    for (let i = 0; i < 3; i++) {
      const a = i * TAU / 3 + 0.4;
      addRibbon(mesh, {
        x: 0, y: 7, z: 0, heading: a, lean: 0.22, height: 15 + i * 3, width: 5.2, segs: 2,
        bend: 4.5, colBase: '#3c6e34', colTip: '#90b85c', seed: 501 + i
      });
    }
    return setFlex(mergeParts([rawPart(mesh.geometry(), 'foliage')], 'foliage'), 7, 37, 2.4);
  }

  function buildBush() {
    const mesh = new RawMesh();
    addBlob(mesh, {
      x: 0, y: 27, z: 0, rx: 33, ry: 25, rz: 32, lump: 0.2, seed: 511, segW: 5, segH: 3,
      color: '#398a37', top: '#6cc45c', bottom: '#25682b'
    });
    addBlob(mesh, {
      x: -26, y: 26, z: 12, rx: 24, ry: 21, rz: 23, rotY: 1.2, lump: 0.22, seed: 513, segW: 4, segH: 3,
      color: '#47a042', top: '#79cf66', bottom: '#2e7533'
    });
    addBlob(mesh, {
      x: 27, y: 25, z: -12, rx: 23, ry: 20, rz: 22, rotY: 2.4, lump: 0.22, seed: 517, segW: 4, segH: 3,
      color: '#57b24c', top: '#8ad974', bottom: '#367f39'
    });
    addBlob(mesh, {
      x: 3, y: 46, z: 5, rx: 21, ry: 17, rz: 20, lump: 0.2, seed: 519, segW: 4, segH: 3,
      color: '#69c05a', top: '#9be37f', bottom: '#3d8c3f'
    });
    addBlob(mesh, {
      x: -13, y: 44, z: -12, rx: 18, ry: 15, rz: 17, rotY: 0.8, lump: 0.22, seed: 521, segW: 4, segH: 3,
      color: '#44a040', top: '#78cd65', bottom: '#2c7a35'
    });
    // A couple of bright leaf ribbons poking out for a soft, feathery edge.
    for (let i = 0; i < 4; i++) {
      const a = i * TAU / 4 + 0.55;
      addRibbon(mesh, {
        x: Math.cos(a) * 22, y: 26, z: Math.sin(a) * 22, heading: a, lean: 0.5, height: 30,
        width: 8, segs: 3, bend: 8, colBase: '#3f7d38', colTip: '#86b75e', seed: 531 + i
      });
    }
    return setFlex(mergeParts([rawPart(mesh.geometry(), 'foliage')], 'foliage'), 10, 64, 2.8);
  }

  function buildFloweringBush() {
    const mesh = new RawMesh();
    addBlob(mesh, {
      x: 0, y: 26, z: 0, rx: 30, ry: 23, rz: 30, lump: 0.2, seed: 541, segW: 5, segH: 3,
      color: '#3c8e39', top: '#6ec45e', bottom: '#28692d'
    });
    addBlob(mesh, {
      x: -24, y: 26, z: 11, rx: 22, ry: 19, rz: 22, rotY: 1.1, lump: 0.22, seed: 543, segW: 4, segH: 3,
      color: '#4ca246', top: '#7cd168', bottom: '#327b37'
    });
    addBlob(mesh, {
      x: 25, y: 25, z: -11, rx: 22, ry: 19, rz: 21, rotY: 2.3, lump: 0.22, seed: 547, segW: 4, segH: 3,
      color: '#5bb550', top: '#8bd977', bottom: '#397e3c'
    });
    addBlob(mesh, {
      x: 2, y: 44, z: 4, rx: 19, ry: 15, rz: 18, lump: 0.2, seed: 549, segW: 4, segH: 3,
      color: '#70c862', top: '#9ce681', bottom: '#418f42'
    });
    // Rounded petals clustered over the foliage — sunlit cream, gold and pink.
    const blossoms = [
      [-25, 44, 16, 6.2, '#fff3c2', '#ffe6a3'], [18, 52, 10, 5.8, '#ffd9e6', '#ffc2d6'],
      [0, 56, -8, 5.4, '#fff7d8', '#ffedb6'], [-10, 38, -24, 5.2, '#ffc7da', '#ffb2cd'],
      [34, 40, 16, 5.0, '#ffe6a3', '#ffd785'], [12, 38, 32, 4.9, '#ffe0f0', '#ffc7e0'],
      [-34, 30, -6, 4.8, '#fff0b0', '#ffe08f'], [30, 28, -24, 4.4, '#ffd1e3', '#ffb6d2']
    ];
    for (let i = 0; i < blossoms.length; i++) {
      const b = blossoms[i];
      const hr = hash(i, 7, 551);
      addBlob(mesh, {
        x: b[0], y: b[1], z: b[2], rx: b[3], ry: b[3] * 0.72, rz: b[3],
        rotX: (hr - 0.5) * 0.5, rotY: hr * 3.1, rotZ: (hr - 0.5) * 0.3,
        lump: 0.14, seed: 553 + i, segW: 3, segH: 2,
        color: b[4], top: '#ffffff', bottom: b[5]
      });
    }
    return setFlex(mergeParts([rawPart(mesh.geometry(), 'foliage')], 'foliage'), 10, 62, 2.6);
  }

  // A single flower head: curved stem ribbon, ring of rounded petals and a
  // warm pollen core.
  function addFlowerHead(mesh, x, z, h, petalCol, coreCol, seed) {
    // Stem curving gently upward.
    addRibbon(mesh, {
      x: x, y: 0, z: z, heading: seed * 1.7, lean: 0.16, height: h, width: 3.2, segs: 2, bend: 2.5,
      colBase: '#3f7d38', colTip: '#6fb257', seed: seed
    });
    const tilt = 0.35 * (hash(seed, 3, 571) - 0.5);
    const dirX = Math.cos(seed * 1.7), dirZ = Math.sin(seed * 1.7);
    const headX = x + dirX * h * 0.18 + 1.5, headY = h, headZ = z + dirZ * h * 0.18 + 1.5;
    for (let p = 0; p < 5; p++) {
      const a = p * TAU / 5 + seed * 0.6;
      const pr = 4.6 + 1.6 * hash(seed + p, 5, 573);
      addBlob(mesh, {
        x: headX + Math.cos(a) * 3.2, y: headY + 1.2, z: headZ + Math.sin(a) * 3.2,
        rx: pr * 0.85, ry: pr * 0.45, rz: pr * 0.85,
        rotZ: tilt + (hash(seed + p, 7, 577) - 0.5) * 0.4,
        rotX: Math.cos(a) * 0.35, rotY: -a + Math.PI / 2,
        lump: 0.12, seed: 581 + seed + p, segW: 3, segH: 2,
        color: petalCol, top: '#ffffff', bottom: petalCol
      });
    }
    addBlob(mesh, {
      x: headX, y: headY + 3.2, z: headZ, rx: 3.0, ry: 2.2, rz: 3.0, lump: 0.1, seed: 591 + seed,
      segW: 3, segH: 2, color: coreCol, top: '#fffbe8', bottom: coreCol
    });
  }

  function buildFlowerSprig() {
    const mesh = new RawMesh();
    addFlowerHead(mesh, -4, -2, 24, '#fff6d8', '#ffd166', 1);
    addFlowerHead(mesh, 6, 4, 30, '#ffe066', '#fff2b0', 2);
    addFlowerHead(mesh, -9, 7, 20, '#ff9cc8', '#fff6d8', 3);
    // A few small grass blades around the stems.
    grassBlade(mesh, -1, 1, 0.4, 0.35, 22, 4.6, '#407434', '#75a04a', 601, 3.5, 2);
    grassBlade(mesh, 2, -1, 2.2, 0.32, 18, 4.2, '#497c3a', '#7ba752', 603, 3, 2);
    return setFlex(mergeParts([rawPart(mesh.geometry(), 'foliage')], 'foliage'), 6, 40, 3.2);
  }

  function buildFlowerPatch() {
    const mesh = new RawMesh();
    addFlowerHead(mesh, -11, -5, 28, '#fff6d8', '#ffd166', 4);
    addFlowerHead(mesh, 0, 3, 38, '#ffe066', '#fff2b0', 5);
    addFlowerHead(mesh, 12, -4, 32, '#ff9cc8', '#fff6d8', 6);
    addFlowerHead(mesh, -4, 9, 24, '#c59bff', '#ffe066', 7);
    addFlowerHead(mesh, 9, 10, 26, '#9bd6ff', '#fff2b0', 8);
    addFlowerHead(mesh, -15, 5, 20, '#ffd0e8', '#fff6d8', 9);
    // Clover-like leaves between the blooms.
    addBlob(mesh, {
      x: -2, y: 9, z: 0, rx: 10, ry: 6, rz: 10, lump: 0.18, seed: 611, segW: 4, segH: 2,
      color: '#4a9442', top: '#72bd5b', bottom: '#367537'
    });
    grassBlade(mesh, 2, 4, 1.0, 0.4, 26, 5.2, '#447c38', '#79a550', 613, 4, 2);
    grassBlade(mesh, -8, 6, 2.6, 0.38, 23, 5.0, '#487e3a', '#7ea951', 615, 3.6, 2);
    grassBlade(mesh, 8, -8, -0.4, 0.34, 21, 4.8, '#417637', '#77a34e', 617, 3.4, 2);
    return setFlex(mergeParts([rawPart(mesh.geometry(), 'foliage')], 'foliage'), 8, 50, 3.5);
  }

  function buildMushroom() {
    const mesh = new RawMesh();
    const shrooms = [
      [-9, 2, 20, 11.5, 9.5, '#d9a65e', '#f3d6a4', '#a9793c'],
      [6, -5, 27, 12.5, 10.5, '#d98a4a', '#f6c992', '#a26330'],
      [1, 8, 15, 9.5, 7.5, '#e6c68c', '#fbe9c2', '#b89954']
    ];
    for (let i = 0; i < shrooms.length; i++) {
      const s = shrooms[i];
      // Tapered stem with a slight bend.
      addTrunk(mesh, {
        rings: [
          { x: s[0], y: 0, z: s[1], r: 4.2 },
          { x: s[0] + 1.0, y: s[2] * 0.5, z: s[1] + 0.6, r: 3.2 },
          { x: s[0] + 1.2, y: s[2], z: s[1] + 0.8, r: 2.6 }
        ],
        sides: 5, ridges: 3, ridgeAmp: 0.08, seed: 621 + i,
        color: '#efe2bf', hi: '#fff6dc', lo: '#c0ae85'
      });
      // Rounded domed cap with a softly glowing rim.
      addBlob(mesh, {
        x: s[0] + 1.2, y: s[2] + s[4] * 0.42, z: s[1] + 0.8,
        rx: s[3], ry: s[4] * 0.72, rz: s[3], rotY: i * 1.3, lump: 0.16, seed: 631 + i,
        segW: 5, segH: 3, color: s[5], top: s[6], bottom: s[7]
      });
      // Pale spots on the cap.
      for (let k = 0; k < 2; k++) {
        const a = k * 2.3 + i;
        addBlob(mesh, {
          x: s[0] + 1.2 + Math.cos(a) * s[3] * 0.34, y: s[2] + s[4] * 1.01, z: s[1] + 0.8 + Math.sin(a) * s[3] * 0.34,
          rx: s[3] * 0.26, ry: s[3] * 0.13, rz: s[3] * 0.26, lump: 0.1, seed: 641 + i * 3 + k,
          segW: 3, segH: 2, color: '#fff4d4', top: '#fffbe8', bottom: '#f0dcb4'
        });
      }
    }
    // Mossy base cushion.
    addBlob(mesh, {
      x: 0, y: 3, z: 0, rx: 13, ry: 4.5, rz: 13, lump: 0.18, seed: 651, segW: 4, segH: 2,
      color: '#4f8a3a', top: '#72b358', bottom: '#37622b'
    });
    return setFlex(mergeParts([rawPart(mesh.geometry(), 'foliage')], 'foliage'), 4, 38, 2.0);
  }

  function buildReed() {
    const mesh = new RawMesh();
    const stalks = [
      [-8, 0, 0.10, 0.04, 82, '#5c8a3e'], [4, 3, -0.09, 0.07, 96, '#6e9a48'],
      [11, -3, 0.15, -0.05, 76, '#4f7c35'], [-2, -8, -0.07, 0.12, 88, '#639144'],
      [7, 9, 0.05, -0.10, 72, '#578438'], [0, 2, 0.0, 0.0, 100, '#74a04e']
    ];
    for (let i = 0; i < stalks.length; i++) {
      const s = stalks[i];
      const len = s[4];
      // Gentle bend along the stalk via a 3-ring tapered trunk.
      const tipX = s[0] + len * Math.sin(s[3]) * 0.55 - len * Math.sin(s[2]) * 0.4;
      const tipZ = s[1] + len * Math.sin(s[2]) * 0.55 + len * Math.sin(s[3]) * 0.4;
      addTrunk(mesh, {
        rings: [
          { x: s[0], y: 0, z: s[1], r: 2.4 },
          { x: s[0] + (tipX - s[0]) * 0.45, y: len * 0.5, z: s[1] + (tipZ - s[1]) * 0.45, r: 1.7 },
          { x: tipX, y: len, z: tipZ, r: 1.1 }
        ],
        sides: 4, ridges: 3, ridgeAmp: 0.06, seed: 661 + i,
        color: '#4c7b39', hi: s[5], lo: '#35592a'
      });
      // Rounded brown cattail head near the tip.
      addBlob(mesh, {
        x: tipX - (tipX - s[0]) * 0.07, y: len - 12, z: tipZ - (tipZ - s[1]) * 0.07,
        rx: 3.2, ry: 8.6, rz: 3.2, rotZ: -(tipX - s[0]) / len * 0.5, rotX: (tipZ - s[1]) / len * 0.5,
        lump: 0.12, seed: 671 + i, segW: 4, segH: 3, color: '#9b7441', top: '#c69a5c', bottom: '#6b4b28'
      });
    }
    // Broad swamp leaves arching out from the root (soft curved ribbons).
    const leaves = [
      [0.2, 0.44, 48, 9.2, '#56813a', '#8cba64'],
      [2.8, 0.46, 44, 8.6, '#678f40', '#a1ca76'],
      [4.4, 0.44, 40, 8.0, '#4a7432', '#7baa58'],
      [1.4, 0.5, 36, 7.2, '#5f8d3c', '#95c26a']
    ];
    for (let i = 0; i < leaves.length; i++) {
      const l = leaves[i];
      addRibbon(mesh, {
        x: 0, y: 6, z: 0, heading: l[0], lean: l[1], height: l[2], width: l[3], segs: 4, bend: 10,
        colBase: l[4], colTip: l[5], seed: 681 + i
      });
    }
    // Root cushion.
    addBlob(mesh, {
      x: 0, y: 2, z: 0, rx: 12, ry: 4.2, rz: 12, lump: 0.18, seed: 691, segW: 4, segH: 2,
      color: '#4a7c3c', top: '#6da25a', bottom: '#356030'
    });
    return setFlex(mergeParts([rawPart(mesh.geometry(), 'foliage')], 'foliage'), 8, 100, 5.5);
  }

  function buildPebble() {
    const rock = new RawMesh();
    addBlob(rock, {
      x: 0, y: 8, z: 0, rx: 13, ry: 8.6, rz: 12, lump: 0.26, seed: 701, segW: 4, segH: 2, smooth: false,
      color: '#a4aa9d', top: '#c8cdc1', bottom: '#7b8176'
    });
    addBlob(rock, {
      x: 13, y: 6, z: 6, rx: 8.6, ry: 6, rz: 8.4, rotY: 1.4, lump: 0.28, seed: 703, segW: 3, segH: 2, smooth: false,
      color: '#8e968b', top: '#b1b7aa', bottom: '#697068'
    });
    addBlob(rock, {
      x: -9, y: 5, z: -7, rx: 7.2, ry: 5.2, rz: 7, rotY: 2.2, lump: 0.24, seed: 705, segW: 3, segH: 2, smooth: false,
      color: '#c1c7bb', top: '#e1e6da', bottom: '#989e92'
    });
    return mergeParts([rawPart(rock.geometry(), 'stone')], 'stone');
  }

  function buildShoreRock() {
    const rock = new RawMesh();
    const moss = new RawMesh();
    addBlob(rock, {
      x: 0, y: 22, z: 0, rx: 40, ry: 26, rz: 34, rotY: 0.4, lump: 0.28, seed: 711, segW: 6, segH: 4, smooth: false,
      color: '#a3adaa', top: '#d0d8d2', bottom: '#77837f'
    });
    addBlob(rock, {
      x: -30, y: 16, z: 18, rx: 24, ry: 17, rz: 23, rotY: 1.3, lump: 0.28, seed: 713, segW: 5, segH: 3, smooth: false,
      color: '#8e9b99', top: '#b9c5c1', bottom: '#657471'
    });
    addBlob(rock, {
      x: 24, y: 28, z: -14, rx: 21, ry: 15, rz: 20, rotY: 2.1, lump: 0.26, seed: 715, segW: 5, segH: 3, smooth: false,
      color: '#c2ccc7', top: '#e8f0ea', bottom: '#919e99'
    });
    addBlob(rock, {
      x: 6, y: 8, z: 30, rx: 17, ry: 10, rz: 16, rotY: 0.9, lump: 0.26, seed: 717, segW: 4, segH: 3, smooth: false,
      color: '#83948f', top: '#a9b7b2', bottom: '#5e6e6a'
    });
    // Wet pale shell-sand band around the waterline.
    addBlob(rock, {
      x: 0, y: 7, z: 0, rx: 46, ry: 7, rz: 40, lump: 0.14, seed: 719, segW: 5, segH: 2, smooth: false,
      color: '#b9c4be', top: '#dde5df', bottom: '#93a19b'
    });
    addBlob(moss, {
      x: 8, y: 38, z: 4, rx: 24, ry: 9, rz: 20, lump: 0.2, seed: 721, segW: 4, segH: 3,
      color: '#5c9446', top: '#87bc68', bottom: '#417035'
    });
    addBlob(moss, {
      x: -26, y: 26, z: 20, rx: 16, ry: 7, rz: 14, lump: 0.2, seed: 723, segW: 4, segH: 2,
      color: '#6ca250', top: '#93c875', bottom: '#4c7d39'
    });
    return mergeParts([
      rawPart(rock.geometry(), 'stone'),
      rawPart(moss.geometry(), 'moss')
    ], 'stone');
  }

  // Fallen mossy log: a broken, bark-ridged trunk lying along local X with
  // mossy lumps, a hollow pale wood-break cap and a snapped branch stub.
  function buildFallenLog() {
    const barkMesh = new RawMesh();
    const woodMesh = new RawMesh();
    const mossMesh = new RawMesh();
    const bark = '#7e5f3e', barkHi = '#b38658', barkLo = '#503a24';
    const rings = [
      { x: -68, y: 12, z: 4, r: 12, twist: 0.2 },
      { x: -38, y: 14.5, z: 2, r: 16.5, twist: 0.6 },
      { x: 0, y: 13, z: -2, r: 17.5, twist: 1.0 },
      { x: 36, y: 15, z: 1, r: 15.5, twist: 1.4 },
      { x: 66, y: 12, z: -3, r: 11.5, twist: 1.8 }
    ];
    addTrunk(barkMesh, {
      rings: rings, sides: 7, ridges: 5, ridgeAmp: 0.2, ridgePhase: 0.8, seed: 731,
      color: bark, hi: barkHi, lo: barkLo
    });
    // Pale splintered wood discs at each broken end.
    addBlob(woodMesh, {
      x: -68, y: 12, z: 4, rx: 12, ry: 11.5, rz: 12, rotZ: 0.1, rotY: 0.4, lump: 0.22, seed: 733,
      segW: 5, segH: 3, smooth: false, color: '#d7bd90', top: '#f0dcb4', bottom: '#a98d5c'
    });
    addBlob(woodMesh, {
      x: 67, y: 12, z: -3, rx: 11, ry: 10.5, rz: 11, rotZ: -0.15, rotY: 1.3, lump: 0.24, seed: 735,
      segW: 4, segH: 3, smooth: false, color: '#d2b789', top: '#eed9b1', bottom: '#a38658'
    });
    // Snapped branch stub rising from the log.
    addTrunk(barkMesh, {
      rings: limbRings(10, 26, -1, 0.32, 0.9, 0.1, 34, 6.5, 2.4, 1, 3, 2, 2),
      sides: 5, ridges: 4, ridgeAmp: 0.18, seed: 737, color: bark, hi: barkHi, lo: barkLo
    });
    // Moss cushions and hanging tufts along the top and sides.
    addBlob(mossMesh, {
      x: -24, y: 28, z: 2, rx: 26, ry: 10, rz: 20, rotY: 0.3, lump: 0.2, seed: 741, segW: 5, segH: 3,
      color: '#679a4c', top: '#93c270', bottom: '#4a7837'
    });
    addBlob(mossMesh, {
      x: 20, y: 29, z: -2, rx: 22, ry: 9, rz: 17, rotY: 0.8, lump: 0.22, seed: 743, segW: 4, segH: 3,
      color: '#74a854', top: '#9ed27b', bottom: '#517f3c'
    });
    addBlob(mossMesh, {
      x: -54, y: 22, z: 6, rx: 14, ry: 8, rz: 13, lump: 0.2, seed: 745, segW: 4, segH: 2,
      color: '#5b9446', top: '#86bb67', bottom: '#407035'
    });
    // Grass blades sprouting off the mossy top.
    for (let i = 0; i < 5; i++) {
      const gx = -42 + i * 20 + (hash(i, 3, 751) - 0.5) * 8;
      addRibbon(mossMesh, {
        x: gx, y: 30, z: -2 + (hash(i, 5, 753) - 0.5) * 10,
        heading: hash(i, 7, 757) * TAU, lean: 0.38, height: 22 + hash(i, 9, 759) * 9, width: 5,
        segs: 2, bend: 4, colBase: '#558c40', colTip: '#84ae55', seed: 761 + i
      });
    }
    // Rooty knots and broken wood chips on the ground beside the log.
    addBlob(barkMesh, {
      x: -52, y: 4, z: 14, rx: 16, ry: 9, rz: 14, rotY: 0.6, lump: 0.24, seed: 771, segW: 4, segH: 3, smooth: false,
      color: '#6e5236', top: '#98744e', bottom: '#47321e'
    });
    addBlob(woodMesh, {
      x: 76, y: 4, z: 8, rx: 8, ry: 4, rz: 6, rotY: 1.1, lump: 0.2, seed: 773, segW: 3, segH: 2, smooth: false,
      color: '#cdb288', top: '#e8d4ad', bottom: '#a0875a'
    });
    return mergeParts([
      rawPart(barkMesh.geometry(), 'bark'),
      rawPart(woodMesh.geometry(), 'timber'),
      rawPart(mossMesh.geometry(), 'moss')
    ], 'bark');
  }

  function initVegGeos() {
    if (VEG_GEO._inited) return;
    VEG_GEO._inited = true;
    VEG_GEO.grassTuft = buildGrassTuft();
    VEG_GEO.grassClump = buildGrassClump();
    VEG_GEO.fern = buildFern();
    VEG_GEO.bush = buildBush();
    VEG_GEO.floweringBush = buildFloweringBush();
    VEG_GEO.flowerSprig = buildFlowerSprig();
    VEG_GEO.flowerPatch = buildFlowerPatch();
    VEG_GEO.mushroom = buildMushroom();
    VEG_GEO.reed = buildReed();
    VEG_GEO.pebble = buildPebble();
    VEG_GEO.shoreRock = buildShoreRock();
  }

  // ---- raw-mesh architecture toolkit --------------------------------------
  // Buildings, ruins, bridges and town props are assembled from hand-built
  // triangle meshes (rounded worn stone blocks, beveled timber, pitched roofs
  // with layered courses and overhanging eaves, arch voussoirs and recessed
  // fittings) rather than stacked boxes. Each atlas tile gets its own RawMesh
  // bucket; `build()` wraps every bucket as a rawUV part so mergeParts keeps
  // the authored per-vertex linear colours and world-pixel UVs.
  const STONE_PALETTE = ['#c9bb9a', '#b9ab8a', '#d4c7a5', '#aa9a7c', '#cfc19e'];
  const STONE_PALE = ['#d6cab0', '#c8bc9f', '#e0d5ba', '#bcb092'];
  const STONE_TOP = '#e4d8b8';
  const STONE_PLINTH = '#8a7e68';
  const STONE_BACK = '#928567';
  const MOSS_A = '#86ac54';
  const MOSS_B = '#739c44';
  const MOSS_C = '#628a39';
  const TIMBER_DARK = '#7a4e28';
  const TIMBER_MID = '#966238';
  const TIMBER_LIGHT = '#b8854c';
  const TIMBER_PALE = '#cf9f62';

  function ArchKit(defaultTile, seed) {
    this.buckets = {};
    this.defaultTile = defaultTile || 'stone';
    this.seed = seed || 1;
    this.uvOffU = hash(this.seed | 0, 7, 131) * 12;
    this.uvOffV = hash(this.seed | 0, 11, 137) * 12;
  }
  ArchKit.prototype.bucket = function (tile) {
    const t = tile || this.defaultTile;
    let m = this.buckets[t];
    if (!m) m = this.buckets[t] = new RawMesh();
    return m;
  };
  ArchKit.prototype.build = function () {
    const parts = [];
    for (const t in this.buckets) {
      const m = this.buckets[t];
      if (m.pos.length) parts.push(rawPart(m.geometry(), t));
    }
    return mergeParts(parts, this.defaultTile);
  };

  // -- flat-shaded raw primitives --------------------------------------------
  function kCrossN(a, b, c) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l > 1e-9) { nx /= l; ny /= l; nz /= l; } else { nx = 0; ny = 1; nz = 0; }
    return [nx, ny, nz];
  }
  // Dominant-axis UV projection (one atlas repeat per UV_TILE world pixels).
  function kAutoUV(p, n, offU, offV) {
    const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
    let u, v;
    if (ay >= ax && ay >= az) { u = p[0]; v = p[2]; }
    else if (az >= ax) { u = p[0]; v = p[1]; }
    else { u = p[2]; v = p[1]; }
    return [u / UV_TILE + offU, v / UV_TILE + offV];
  }
  // Quad/tri with explicit UVs and an outward hint; winding is corrected so
  // the face normal agrees with the hint (avoids inverted/backface faces).
  function kQuadW(m, A, B, C, D, cA, cB, cC, cD, uA, uB, uC, uD, hint) {
    const n = kCrossN(A, B, C);
    if (hint && (n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2]) < 0) {
      let t = B; B = D; D = t;
      t = cB; cB = cD; cD = t;
      t = uB; uB = uD; uD = t;
    }
    m.triFlat(A, B, C, cA, cB, cC, uA, uB, uC);
    m.triFlat(A, C, D, cA, cC, cD, uA, uC, uD);
  }
  function kTriW(m, A, B, C, cA, cB, cC, uA, uB, uC, hint) {
    const n = kCrossN(A, B, C);
    if (hint && (n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2]) < 0) {
      let t = B; B = C; C = t;
      t = cB; cB = cC; cC = t;
      t = uB; uB = uC; uC = t;
    }
    m.triFlat(A, B, C, cA, cB, cC, uA, uB, uC);
  }
  // World-space flat quad/tri: UVs auto-projected from the facing normal.
  function kQuad(m, A, B, C, D, cA, cB, cC, cD, hint, offU, offV) {
    const n = kCrossN(A, B, C);
    let nh = hint || n;
    let un = n;
    if (n[0] * nh[0] + n[1] * nh[1] + n[2] * nh[2] < 0) un = [-n[0], -n[1], -n[2]];
    kQuadW(m, A, B, C, D, cA, cB, cC, cD,
      kAutoUV(A, un, offU, offV), kAutoUV(B, un, offU, offV),
      kAutoUV(C, un, offU, offV), kAutoUV(D, un, offU, offV), nh);
  }
  function kTri(m, A, B, C, cA, cB, cC, hint, offU, offV) {
    const n = kCrossN(A, B, C);
    const nh = hint || n;
    let un = n;
    if (n[0] * nh[0] + n[1] * nh[1] + n[2] * nh[2] < 0) un = [-n[0], -n[1], -n[2]];
    kTriW(m, A, B, C, cA, cB, cC, kAutoUV(A, un, offU, offV), kAutoUV(B, un, offU, offV), kAutoUV(C, un, offU, offV), nh);
  }
  // Vertical (or arbitrary-angle) quad given a start edge and a direction.
  function kPlane(m, ox, oy, oz, ux, uy, uz, vx, vy, vz, su, sv, c00, c10, c11, c01, hint, offU, offV) {
    const A = [ox, oy, oz];
    const B = [ox + ux * su, oy + uy * su, oz + uz * su];
    const C = [ox + ux * su + vx * sv, oy + uy * su + vy * sv, oz + uz * su + vz * sv];
    const D = [ox + vx * sv, oy + vy * sv, oz + vz * sv];
    kQuad(m, A, B, C, D, c00, c10, c11, c01, hint, offU, offV);
  }

  // -- beveled stone / timber blocks ----------------------------------------
  // A rounded cuboid with 12 edge bevels and 8 cut corners (44 tris) that reads
  // as a worn carved stone or chamfered beam instead of a hard-edged box.
  // opts: { chamfer, rx, ry, rz, jitter, seed, topHex, botHex, sideHex,
  //         frontHex, backHex }
  function kBlock(k, tile, cx, cy, cz, sx, sy, sz, hex, opts) {
    opts = opts || {};
    const m = k.bucket(tile);
    const rx = opts.rx || 0, ry = opts.ry || 0, rz = opts.rz || 0;
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const chMax = Math.min(hx, hy, hz) * 0.82;
    const chRaw = opts.chamfer === undefined ? Math.min(6, chMax) : opts.chamfer;
    const ch = Math.max(0.2, Math.min(chRaw, chMax));
    const seed = opts.seed !== undefined ? opts.seed : (k.seed + Math.round(cx * 0.7 + cy * 1.3 + cz * 0.9));
    const jit = (opts.jitter === undefined ? 0.32 : opts.jitter) * ch * 0.7;
    const base = colLin(hex);
    const topC = opts.topHex ? linHex(opts.topHex) : colScale(base, 1.07);
    const botC = opts.botHex ? linHex(opts.botHex) : colScale(base, 0.78);
    const sideC = opts.sideHex ? linHex(opts.sideHex) : base;
    const frontC = opts.frontHex ? linHex(opts.frontHex) : colScale(base, 1.02);
    const backC = opts.backHex ? linHex(opts.backHex) : colScale(base, 0.87);
    const vFac = 0.93 + 0.14 * hash(seed, 3, 29);
    const offU = k.uvOffU + hash(seed, 1, 3) * 3.2;
    const offV = k.uvOffV + hash(seed, 2, 5) * 3.2;
    const tf = function (p) {
      const q = rotYXZ(p[0], p[1], p[2], rx, ry, rz);
      return [cx + q[0], cy + q[1], cz + q[2]];
    };
    const tfN = function (n) { return rotYXZ(n[0], n[1], n[2], rx, ry, rz); };
    const cache = {};
    const cut = function (a, b, c) {
      const key = a + ',' + b + ',' + c;
      let r = cache[key];
      if (r) return r;
      const jx = (hash(seed + a * 3 + b * 5 + c * 7, 1, 11) - 0.5) * jit * 2;
      const jy = (hash(seed + a * 5 + b * 7 + c * 3, 2, 17) - 0.5) * jit * 2;
      const jz = (hash(seed + a * 7 + b * 3 + c * 5, 3, 23) - 0.5) * jit * 2;
      r = {
        px: [a * hx, b * (hy - ch) + jy, c * (hz - ch) + jz],
        py: [a * (hx - ch) + jx, b * hy, c * (hz - ch) + jz],
        pz: [a * (hx - ch) + jx, b * (hy - ch) + jy, c * hz]
      };
      cache[key] = r;
      return r;
    };
    function face(pts, localN, hintN, col) {
      const wpts = pts.map(tf);
      const uv = pts.map(function (p) { return kAutoUV(p, localN, offU, offV); });
      const sc = colScale(col, vFac);
      if (pts.length === 4) kQuadW(m, wpts[0], wpts[1], wpts[2], wpts[3], sc, sc, sc, sc, uv[0], uv[1], uv[2], uv[3], tfN(hintN));
      else kTriW(m, wpts[0], wpts[1], wpts[2], sc, sc, sc, uv[0], uv[1], uv[2], tfN(hintN));
    }
    // Six main faces.
    face([cut(1, 1, 1).px, cut(1, 1, -1).px, cut(1, -1, -1).px, cut(1, -1, 1).px], [1, 0, 0], [1, 0, 0], colScale(sideC, 0.95));
    face([cut(-1, 1, -1).px, cut(-1, 1, 1).px, cut(-1, -1, 1).px, cut(-1, -1, -1).px], [-1, 0, 0], [-1, 0, 0], colScale(sideC, 0.92));
    face([cut(1, 1, 1).py, cut(-1, 1, 1).py, cut(-1, 1, -1).py, cut(1, 1, -1).py], [0, 1, 0], [0, 1, 0], topC);
    face([cut(1, -1, 1).py, cut(-1, -1, 1).py, cut(-1, -1, -1).py, cut(1, -1, -1).py], [0, -1, 0], [0, -1, 0], botC);
    face([cut(1, 1, 1).pz, cut(1, -1, 1).pz, cut(-1, -1, 1).pz, cut(-1, 1, 1).pz], [0, 0, 1], [0, 0, 1], frontC);
    face([cut(1, 1, -1).pz, cut(-1, 1, -1).pz, cut(-1, -1, -1).pz, cut(1, -1, -1).pz], [0, 0, -1], [0, 0, -1], backC);
    // Twelve edge bevels.
    const edgeCol = colMix(sideC, topC, 0.3);
    for (let b = -1; b <= 1; b += 2) {
      for (let c = -1; c <= 1; c += 2) {
        const hint = [0, b, c];
        face([cut(1, b, c).py, cut(-1, b, c).py, cut(-1, b, c).pz, cut(1, b, c).pz], hint, hint, colScale(b > 0 ? edgeCol : colMix(sideC, botC, 0.25), 1.0));
      }
    }
    for (let a = -1; a <= 1; a += 2) {
      for (let c = -1; c <= 1; c += 2) {
        const hint = [a, 0, c];
        face([cut(a, 1, c).px, cut(a, -1, c).px, cut(a, -1, c).pz, cut(a, 1, c).pz], hint, hint, colScale(sideC, 0.97));
      }
    }
    for (let a = -1; a <= 1; a += 2) {
      for (let b = -1; b <= 1; b += 2) {
        const hint = [a, b, 0];
        face([cut(a, b, 1).px, cut(a, b, -1).px, cut(a, b, -1).py, cut(a, b, 1).py], hint, hint, colScale(sideC, 1.0));
      }
    }
    // Eight corner triangles.
    for (let a = -1; a <= 1; a += 2) {
      for (let b = -1; b <= 1; b += 2) {
        for (let c = -1; c <= 1; c += 2) {
          const hint = [a, b, c];
          const p = cut(a, b, c);
          const col = colScale(colMix(sideC, b > 0 ? topC : botC, 0.35), 0.96);
          face([p.px, p.py, p.pz], hint, hint, col);
        }
      }
    }
  }

  // -- rounded stone / moss lumps --------------------------------------------
  function kRock(k, tile, x, y, z, rx, ry, rz, hex, seed, opts) {
    opts = opts || {};
    addBlob(k.bucket(tile), {
      x: x, y: y, z: z,
      rx: rx, ry: ry === undefined ? rx : ry, rz: rz === undefined ? rx : rz,
      rotX: opts.rotX || 0, rotY: opts.rotY || 0, rotZ: opts.rotZ || 0,
      lump: opts.lump === undefined ? 0.27 : opts.lump, seed: seed || 1,
      color: hex, top: opts.top || null, bottom: opts.bottom || null,
      segW: opts.segW || 5, segH: opts.segH || 3,
      smooth: opts.smooth === undefined ? false : opts.smooth
    });
  }
  function kMoss(k, x, y, z, rx, ry, rz, seed, opts) {
    opts = opts || {};
    addBlob(k.bucket('moss'), {
      x: x, y: y, z: z, rx: rx, ry: ry === undefined ? rx * 0.55 : ry, rz: rz === undefined ? rx : rz,
      rotX: opts.rotX || 0, rotY: opts.rotY || 0, rotZ: opts.rotZ || 0,
      lump: 0.24, seed: seed || 1, color: opts.color || '#6fa24a',
      top: opts.top || '#9bc978', bottom: opts.bottom || '#3f7233',
      segW: opts.segW || 4, segH: opts.segH || 3
    });
  }
  // Hanging ivy strand (double-sided ribbon in the foliage bucket).
  function kIvy(k, x, y, z, height, heading, seed, width) {
    addRibbon(k.bucket('foliage'), {
      x: x, y: y, z: z, heading: heading || 0.25, lean: 0.03, height: height,
      width: width || 9, segs: 3, bend: 0.06, hang: true,
      colBase: '#3f7d38', colTip: '#86c468', seed: seed || 1
    });
  }
  // Grass tufts sprouting from masonry / moss.
  function kTuft(k, x, y, z, heading, height, seed) {
    addRibbon(k.bucket('foliage'), {
      x: x, y: y, z: z, heading: heading, lean: 0.4, height: height,
      width: 5, segs: 2, bend: 4.5, colBase: '#4a8039', colTip: '#8fb95c', seed: seed || 1
    });
  }

  // -- round posts, logs, poles, rails --------------------------------------
  // Tapered ridged cylinder using addTrunk (flat-shaded low-poly facets with a
  // soft top-to-bottom gradient and per-vertex world-pixel UVs).
  function kPost(k, tile, x0, y0, z0, x1, y1, z1, r0, r1, hex, opts) {
    opts = opts || {};
    const m = k.bucket(tile);
    const rings = [
      { x: x0, y: y0, z: z0, r: r0 },
      { x: (x0 + x1) * 0.5, y: (y0 + y1) * 0.5, z: (z0 + z1) * 0.5, r: (r0 + r1) * 0.5 + (opts.bulge || 0) },
      { x: x1, y: y1, z: z1, r: r1 }
    ];
    addTrunk(m, {
      rings: rings,
      sides: opts.sides || 6,
      ridges: opts.ridges || 2,
      ridgeAmp: opts.ridgeAmp === undefined ? 0.04 : opts.ridgeAmp,
      ridgePhase: opts.phase || 0,
      seed: opts.seed || (k.seed * 13 + 7),
      color: hex,
      hi: opts.hi || null,
      lo: opts.lo || null
    });
  }
  // A rounded cap knob (finial, post top, sphere ornament) in a raw tile bucket.
  function kKnob(k, tile, x, y, z, r, hex, opts) {
    opts = opts || {};
    addBlob(k.bucket(tile), {
      x: x, y: y, z: z, rx: r, ry: opts.ry || r, rz: opts.rz || r,
      lump: opts.lump === undefined ? 0.08 : opts.lump, seed: opts.seed || 1,
      color: hex, top: opts.top || null, bottom: opts.bottom || null,
      segW: opts.segW || 5, segH: opts.segH || 3, smooth: opts.smooth !== false
    });
  }

  // -- arch voussoirs --------------------------------------------------------
  // A true annular sector ring (front/back faces, intrados, extrados, radial
  // end caps). Used for bridge spans, ruined gateway arches, door and window
  // heads and the crypt facade. o: { a0, a1, count, segs, skip, frontHexScale }
  function kArch(k, tile, cx, cy, cz, rI, rO, depth, pal, opts) {
    opts = opts || {};
    const a0 = opts.a0 || 0, a1 = opts.a1 === undefined ? Math.PI : opts.a1;
    const count = opts.count || 9;
    const segs = opts.segs || 1;
    const skip = opts.skip || null;
    const m = k.bucket(tile);
    const offU = k.uvOffU, offV = k.uvOffV;
    const zF = cz + depth * 0.5, zB = cz - depth * 0.5;
    for (let w = 0; w < count; w++) {
      if (skip && skip(w)) continue;
      const wa0 = a0 + (a1 - a0) * w / count;
      const wa1 = a0 + (a1 - a0) * (w + 1) / count;
      const base = colLin(pal[w % pal.length]);
      const frontC = colScale(base, opts.frontShade || 1.02);
      const rimC = colScale(base, 0.9);
      const backC = colScale(base, 0.7);
      const inner = [], outer = [];
      for (let j = 0; j <= segs; j++) {
        const a = wa0 + (wa1 - wa0) * j / segs;
        inner.push([cx + rI * Math.cos(a), cy + rI * Math.sin(a)]);
        outer.push([cx + rO * Math.cos(a), cy + rO * Math.sin(a)]);
      }
      for (let j = 0; j < segs; j++) {
        const i0 = inner[j], i1 = inner[j + 1], o0 = outer[j], o1 = outer[j + 1];
        // Front (+Z) and back (-Z) faces.
        kQuad(m, [i0[0], i0[1], zF], [o0[0], o0[1], zF], [o1[0], o1[1], zF], [i1[0], i1[1], zF], frontC, frontC, frontC, frontC, [0, 0, 1], offU, offV);
        kQuad(m, [i0[0], i0[1], zB], [o0[0], o0[1], zB], [o1[0], o1[1], zB], [i1[0], i1[1], zB], backC, backC, backC, backC, [0, 0, -1], offU, offV);
        // Extrados (outer rim).
        kQuad(m, [o0[0], o0[1], zF], [o1[0], o1[1], zF], [o1[0], o1[1], zB], [o0[0], o0[1], zB], rimC, rimC, backC, backC, [o0[0] - cx, o0[1] - cy, 0], offU, offV);
        // Intrados (inner rim).
        kQuad(m, [i0[0], i0[1], zF], [i1[0], i1[1], zF], [i1[0], i1[1], zB], [i0[0], i0[1], zB], rimC, rimC, backC, backC, [cx - i0[0], cy - i0[1], 0], offU, offV);
      }
      // Radial end caps at wa0 and wa1.
      const oA0 = outer[0], iA0 = inner[0], oA1 = outer[segs], iA1 = inner[segs];
      const nStart = [Math.sin(wa0), -Math.cos(wa0), 0];
      const nEnd = [-Math.sin(wa1), Math.cos(wa1), 0];
      kQuad(m, [oA0[0], oA0[1], zF], [iA0[0], iA0[1], zF], [iA0[0], iA0[1], zB], [oA0[0], oA0[1], zB], rimC, rimC, backC, backC, nStart, offU, offV);
      kQuad(m, [oA1[0], oA1[1], zF], [iA1[0], iA1[1], zF], [iA1[0], iA1[1], zB], [oA1[0], oA1[1], zB], rimC, rimC, backC, backC, nEnd, offU, offV);
    }
  }

  // -- roof builder ----------------------------------------------------------
  // Pitched roof ridge along X. Roof spans x0..x1 (overhang included); ridge
  // at z=ridgeZ and height ridgeY; eaves at |z - ridgeZ| = eaveSpan, height
  // eaveY. Layered courses (overlapping lifted bands with shadow lips), rounded
  // ridge log, eave fascia logs, gable end caps and sloped barge boards.
  // o: { x0,x1, ridgeZ, ridgeY, eaveY, eaveSpan, tile, top, mid, low, ridge,
  //      eave, courses, sides:[-1,1], thatchFringe, lift, seed }
  function kRoofX(k, o) {
    const tile = o.tile || 'thatch';
    const m = k.bucket(tile);
    const x0 = o.x0, x1 = o.x1;
    const rz0 = o.ridgeZ || 0, ry = o.ridgeY, ey = o.eaveY, es = o.eaveSpan;
    const d = ry - ey;
    const courses = o.courses || 4;
    const liftStep = o.lift || 1.4;
    const offU = k.uvOffU + hash(o.seed || 1, 3, 7) * 2.5;
    const offV = k.uvOffV + hash(o.seed || 1, 5, 9) * 2.5;
    const topC = colLin(o.top), lowC = colLin(o.low || o.mid || o.top);
    const midC = colLin(o.mid || o.top);
    const ridgeC = colLin(o.ridge || o.mid || o.top);
    const eaveC = colLin(o.eave || o.low || o.mid || o.top);
    const sides = o.sides || [1, -1];
    for (let si = 0; si < sides.length; si++) {
      const s = sides[si];
      const hint = [0, es, d * s];
      const xSign = s > 0 ? 1 : -1;
      for (let i = 0; i < courses; i++) {
        const t0 = i / courses, t1 = (i + 1) / courses;
        const overlap = i > 0 ? Math.min(0.2, 0.8 / courses) : 0;
        const ts = Math.max(0, t0 - overlap);
        const zA = rz0 + s * es * ts, zB = rz0 + s * es * t1;
        const yA = ry - d * ts, yB = ry - d * t1;
        const lift = (courses - 1 - i) * liftStep + (o.liftBase || 0);
        const col = i === 0 ? topC : (i === courses - 1 ? lowC : colMix(midC, lowC, (i - 1) / Math.max(1, courses - 2)));
        const colB = colMix(col, lowC, 0.4);
        const hFac = 0.92 + 0.16 * hash(i + (o.seed || 1), s > 0 ? 4 : 6, 37);
        const cA = colScale(col, hFac), cB = colScale(colB, hFac);
        const A = [x0, yA + lift, zA], B = [x1, yA + lift, zA], C = [x1, yB + lift, zB], D = [x0, yB + lift, zB];
        kQuad(m, A, B, C, D, cA, cA, cB, cB, hint, offU, offV);
        // Shadow lip at the lower edge of the course, stepping down onto the
        // next course (or down to the roof plane at the eave).
        const lipBot = lift - liftStep;
        const lipC = colScale(lowC, 0.72);
        kQuad(m, [x0, yB + lift, zB], [x1, yB + lift, zB], [x1, yB + lipBot, zB], [x0, yB + lipBot, zB], colScale(col, 0.9), colScale(col, 0.9), lipC, lipC, [0, 0, s], offU, offV);
      }
      // Eave fascia log along the overhanging edge.
      const ez = rz0 + s * es;
      kPost(k, 'timber', x0 - 1, ey - 1.5, ez, x1 + 1, ey - 1.5, ez, 4.2, 4.2, o.eave || '#7a4e28', { sides: 5, ridges: 1, ridgeAmp: 0.05, seed: (o.seed || 1) + 3 });
      if (o.thatchFringe && tile === 'thatch') {
        const n = Math.max(4, Math.round((x1 - x0) / 26));
        for (let f = 0; f < n; f++) {
          const fx = x0 + 12 + (x1 - x0 - 24) * f / Math.max(1, n - 1);
          const fl = 10 + hash(f + (o.seed || 1), 3, 41) * 9;
          addRibbon(k.bucket('thatch'), {
            x: fx, y: ey + 3, z: ez, heading: s > 0 ? Math.PI / 2 : -Math.PI / 2, lean: 0.02,
            height: fl, width: 5, segs: 2, bend: 0.05, hang: true,
            colBase: colScale(lowC, 0.9) && '#b98534', colTip: '#e9cf80', seed: f + 9
          });
        }
      }
    }
    // Rounded ridge log and finials.
    kPost(k, 'timber', x0 - 2, ry + 2, rz0, x1 + 2, ry + 2, rz0, 6.5, 6.5, o.ridge || '#8a5a30', { sides: 6, ridges: 1, ridgeAmp: 0.04, seed: (o.seed || 1) + 5 });
    kKnob(k, tile, x0 - 3, ry + 2, rz0, 5.5, o.ridge || '#8a5a30', { seed: 3 });
    kKnob(k, tile, x1 + 3, ry + 2, rz0, 5.5, o.ridge || '#8a5a30', { seed: 4 });
    // Gable end caps (triangles closing the roof overhang) + barge boards.
    const endCol = colScale(ridgeC, 0.86);
    const endA = colScale(eaveC, 0.9);
    kTri(m, [x0, ey, rz0 + es], [x0, ey, rz0 - es], [x0, ry, rz0], endA, endA, endCol, [-1, 0, 0], offU, offV);
    kTri(m, [x1, ey, rz0 + es], [x1, ey, rz0 - es], [x1, ry, rz0], endA, endA, endCol, [1, 0, 0], offU, offV);
    for (let s = -1; s <= 1; s += 2) {
      kPost(k, 'timber', x0 - 2, ry, rz0, x0 - 2, ey, rz0 + s * es, 4.2, 3.6, o.ridge || '#7a4e28', { sides: 5, ridges: 1, ridgeAmp: 0.03, seed: 7 + s });
      kPost(k, 'timber', x1 + 2, ry, rz0, x1 + 2, ey, rz0 + s * es, 4.2, 3.6, o.ridge || '#7a4e28', { sides: 5, ridges: 1, ridgeAmp: 0.03, seed: 9 + s });
    }
    return { ridgeY: ry, eaveY: ey, eaveSpan: es };
  }

  // Pitched roof ridge along Z (shrine, pedimented halls).
  function kRoofZ(k, o) {
    const tile = o.tile || 'slate';
    const m = k.bucket(tile);
    const z0 = o.z0, z1 = o.z1;
    const rx0 = o.ridgeX || 0, ry = o.ridgeY, ey = o.eaveY, es = o.eaveSpan;
    const d = ry - ey;
    const courses = o.courses || 3;
    const liftStep = o.lift || 1.4;
    const offU = k.uvOffU + hash(o.seed || 1, 3, 7) * 2.5;
    const offV = k.uvOffV + hash(o.seed || 1, 5, 9) * 2.5;
    const topC = colLin(o.top), lowC = colLin(o.low || o.mid || o.top);
    const ridgeC = colLin(o.ridge || o.mid || o.top);
    const sides = o.sides || [1, -1];
    for (let si = 0; si < sides.length; si++) {
      const s = sides[si];
      const hint = [es * s, es, d * 0.5];
      for (let i = 0; i < courses; i++) {
        const t0 = i / courses, t1 = (i + 1) / courses;
        const overlap = i > 0 ? Math.min(0.2, 0.8 / courses) : 0;
        const ts = Math.max(0, t0 - overlap);
        const xA = rx0 + s * es * ts, xB = rx0 + s * es * t1;
        const yA = ry - d * ts, yB = ry - d * t1;
        const lift = (courses - 1 - i) * liftStep;
        const col = i === 0 ? topC : (i === courses - 1 ? lowC : colMix(colLin(o.mid || o.top), lowC, (i - 1) / Math.max(1, courses - 2)));
        const hFac = 0.92 + 0.16 * hash(i + (o.seed || 1), s > 0 ? 4 : 6, 37);
        const cA = colScale(col, hFac), cB = colScale(colMix(col, lowC, 0.4), hFac);
        kQuad(m, [xA, yA + lift, z0], [xA, yA + lift, z1], [xB, yB + lift, z1], [xB, yB + lift, z0], cA, cA, cB, cB, hint, offU, offV);
        const lipBot = lift - liftStep;
        const lipC = colScale(lowC, 0.72);
        kQuad(m, [xB, yB + lift, z0], [xB, yB + lift, z1], [xB, yB + lipBot, z1], [xB, yB + lipBot, z0], colScale(col, 0.9), colScale(col, 0.9), lipC, lipC, [s, 0, 0], offU, offV);
      }
      const ex = rx0 + s * es;
      kPost(k, 'timber', ex, ey - 1.5, z0 - 1, ex, ey - 1.5, z1 + 1, 4.2, 4.2, o.eave || '#7a4e28', { sides: 5, ridges: 1, ridgeAmp: 0.05, seed: (o.seed || 1) + 3 });
    }
    kPost(k, 'timber', rx0, ry + 2, z0 - 2, rx0, ry + 2, z1 + 2, 6.2, 6.2, o.ridge || '#8a5a30', { sides: 6, ridges: 1, ridgeAmp: 0.04, seed: (o.seed || 1) + 5 });
    // End caps at z0 and z1.
    kTri(m, [rx0 + es, ey, z0], [rx0 - es, ey, z0], [rx0, ry, z0], colScale(lowC, 0.9), colScale(lowC, 0.9), colScale(ridgeC, 0.86), [0, 0, -1], offU, offV);
    kTri(m, [rx0 + es, ey, z1], [rx0 - es, ey, z1], [rx0, ry, z1], colScale(lowC, 0.9), colScale(lowC, 0.9), colScale(ridgeC, 0.86), [0, 0, 1], offU, offV);
    return { ridgeY: ry, eaveY: ey, eaveSpan: es };
  }

  // Conical slate roof (round towers, wells) built as layered courses with an
  // overhanging eave lip and a rounded apex cap.
  function kConeRoof(k, tile, cx, cy, cz, rBase, height, topHex, midHex, lowHex, rimHex, opts) {
    opts = opts || {};
    const m = k.bucket(tile);
    const offU = k.uvOffU, offV = k.uvOffV;
    const sides = opts.sides || 8;
    const courses = opts.courses || 3;
    const topC = colLin(topHex), midC = colLin(midHex || topHex), lowC = colLin(lowHex || midHex || topHex);
    const rimC = colLin(rimHex || lowHex || midHex || topHex);
    for (let i = 0; i < courses; i++) {
      const t0 = i / courses, t1 = (i + 1) / courses;
      const rA = rBase * (1 - t0), rB = rBase * (1 - t1) * 1.04;
      const yA = cy + height * t0, yB = cy + height * t1;
      // Gradient from the dark eave at the base to the bright apex.
      const col = colMix(lowC, topC, clamp((i + 0.5) / courses * 1.15, 0, 1));
      const cTop = colScale(col, 1.02), cBot = colScale(col, 0.86);
      for (let s = 0; s < sides; s++) {
        const a0 = s * TAU / sides + 0.31, a1 = (s + 1) * TAU / sides + 0.31;
        const pA0 = [cx + Math.cos(a0) * rA, yA, cz + Math.sin(a0) * rA];
        const pA1 = [cx + Math.cos(a1) * rA, yA, cz + Math.sin(a1) * rA];
        const pB0 = [cx + Math.cos(a0) * rB, yB, cz + Math.sin(a0) * rB];
        const pB1 = [cx + Math.cos(a1) * rB, yB, cz + Math.sin(a1) * rB];
        const hint = [Math.cos(a0), 0.5, Math.sin(a0)];
        kQuad(m, pA0, pA1, pB1, pB0, cTop, cTop, cBot, cBot, hint, offU, offV);
      }
    }
    // Overhanging eave rim ring and lip skirt.
    const rimY = cy - 2.5;
    for (let s = 0; s < sides; s++) {
      const a0 = s * TAU / sides + 0.31, a1 = (s + 1) * TAU / sides + 0.31;
      const rO = rBase + 4;
      kQuad(m,
        [cx + Math.cos(a0) * rO, rimY, cz + Math.sin(a0) * rO],
        [cx + Math.cos(a1) * rO, rimY, cz + Math.sin(a1) * rO],
        [cx + Math.cos(a1) * rO, rimY + 6, cz + Math.sin(a1) * rO],
        [cx + Math.cos(a0) * rO, rimY + 6, cz + Math.sin(a0) * rO],
        rimC, rimC, colScale(rimC, 1.12), colScale(rimC, 1.12),
        [Math.cos(a0), 0, Math.sin(a0)], offU, offV);
    }
    kKnob(k, tile, cx, cy + height + 3, cz, opts.capR || 6, topHex, { seed: 4, segW: 5, segH: 3 });
  }

  // -- window / door fittings ------------------------------------------------
  // A warmly lit recessed window facing +Z at (x, y, z), where z is the wall's
  // front face plane. Adds dark reveal, amber glass (gradient), timber frame
  // jambs/sill/lintel, mullions and optional open shutters. `sillHex` lets
  // stone walls use stone surrounds.
  // o: { x, y, z, w, h, glass, frame, shutter, sill, shutters, arched, seed }
  function kWindowFront(k, o) {
    const mTim = k.bucket('timber');
    const mGlass = k.bucket('paint');
    const offU = k.uvOffU + hash(o.seed || 1, 1, 7) * 2;
    const offV = k.uvOffV + hash(o.seed || 1, 2, 9) * 2;
    const x = o.x, y = o.y, z = o.z;
    const w = o.w, h = o.h;
    const frameHex = o.frame || '#6a4222';
    const sillHex = o.sill || '#8a5a30';
    const glassHex = o.glass || '#ffdf95';
    const gHi = o.glassHi || '#fff4b8';
    const gLo = o.glassLo || '#e8a94e';
    const glassC = linHex(glassHex), gHiC = linHex(gHi), gLoC = linHex(gLo);
    const frameC = linHex(frameHex), sillC = linHex(sillHex);
    const zf = z + 1.2; // glass plane (slightly proud of the wall face)
    const zfRev = z + 0.2; // dark reveal
    const zFrame = z + 2.6; // frame blocks protrude
    const halfW = w / 2, halfH = h / 2;
    // Dark reveal backing.
    kQuad(k.bucket('stone'), [x - halfW - 2, y - halfH - 2, zfRev], [x + halfW + 2, y - halfH - 2, zfRev],
      [x + halfW + 2, y + halfH + 2, zfRev], [x - halfW - 2, y + halfH + 2, zfRev], linHex('#4a3b27'), linHex('#4a3b27'), linHex('#4a3b27'), linHex('#4a3b27'), [0, 0, 1], offU, offV);
    // Warm glass: four-quadrant gradient (bright upper-left to warm lower-right).
    const cTL = colMix(gHiC, glassC, 0.35), cTR = glassC, cBR = colMix(glassC, gLoC, 0.45), cBL = colMix(glassC, gLoC, 0.3);
    kQuad(mGlass, [x - halfW, y - halfH, zf], [x + halfW, y - halfH, zf], [x + halfW, y + halfH, zf], [x - halfW, y + halfH, zf],
      colMix(cBR, cBL, 0.5), colMix(cBR, gLoC, 0.6), colMix(cTR, gHiC, 0.35), colMix(cTL, gHiC, 0.6), [0, 0, 1], offU, offV);
    // A bright inner pane highlight (upper third) for the lit look.
    kQuad(mGlass, [x - halfW * 0.72, y + halfH * 0.22, zf + 0.15], [x + halfW * 0.72, y + halfH * 0.22, zf + 0.15],
      [x + halfW * 0.72, y + halfH * 0.8, zf + 0.15], [x - halfW * 0.72, y + halfH * 0.8, zf + 0.15],
      colScale(gHiC, 1.0), colScale(gHiC, 1.0), colScale(gHiC, 1.12), colScale(gHiC, 1.12), [0, 0, 1], offU, offV);
    // Mullions (thin timber bars).
    const barC = colScale(frameC, 0.85);
    kQuad(mTim, [x - 1.6, y - halfH, zFrame - 0.4], [x + 1.6, y - halfH, zFrame - 0.4], [x + 1.6, y + halfH, zFrame - 0.4], [x - 1.6, y + halfH, zFrame - 0.4], barC, barC, colScale(frameC, 1.05), colScale(frameC, 1.05), [0, 0, 1], offU, offV);
    kQuad(mTim, [x - halfW, y - 1.4, zFrame - 0.4], [x + halfW, y - 1.4, zFrame - 0.4], [x + halfW, y + 1.4, zFrame - 0.4], [x - halfW, y + 1.4, zFrame - 0.4], barC, barC, barC, barC, [0, 0, 1], offU, offV);
    // Frame: jambs, lintel and projecting sill.
    const jambW = 5.5, jambH = h + 10;
    for (let s = -1; s <= 1; s += 2) {
      kBlock(k, 'timber', x + s * (halfW + jambW * 0.75), y, zFrame, jambW, jambH, 5.2, frameHex, { chamfer: 1.6, seed: 20 + s });
    }
    kBlock(k, 'timber', x, y + halfH + 4.5, zFrame, w + 10, 6.5, 6, frameHex, { chamfer: 1.8, seed: 23 });
    kBlock(k, 'timber', x, y - halfH - 4, zFrame + 1.6, w + 14, 6.5, 12, sillHex, { chamfer: 2.2, seed: 25, topHex: colScaleHex(sillHex, 1.08) });
    // Optional arched head.
    if (o.arched) {
      kArch(k, 'stone', x, y + halfH, zFrame, halfW, halfW + 6, 6.2, ['#d3c6a4', '#c6b998', '#b9ab8a'], { a0: 0, a1: Math.PI, count: 7, segs: 1 });
    }
    // Open shutters: hinged at the outer jambs, angled outward.
    if (o.shutters) {
      const shHex = o.shutter || '#7da060';
      const ang = 0.62;
      const sw = w * 0.48, sh = h * 0.96;
      const mSh = k.bucket('paint');
      for (let s = -1; s <= 1; s += 2) {
        const hingeX = x + s * (halfW + jambW * 0.75);
        const hingeZ = z + 2.2;
        const dirX = s * Math.cos(ang), dirZ = Math.sin(ang);
        const cxp = hingeX + dirX * sw * 0.5, czp = hingeZ + dirZ * sw * 0.5;
        // Local +X axis along the swung panel; local +Z axis is the panel face normal.
        const lxx = s * Math.cos(ang), lxz = Math.sin(ang);
        const nxx = -s * Math.sin(ang), nxz = Math.cos(ang);
        kBlock(k, 'paint', cxp, y, czp, sw, sh, 3.6, shHex, { chamfer: 1.2, ry: s > 0 ? -ang : Math.PI + ang, seed: 30 + s, frontHex: colScaleHex(shHex, 1.04) });
        const grooveC = linHex('#5b4124');
        for (let q = -1; q <= 1; q += 2) {
          const gx = cxp + lxx * q * sw * 0.2 + nxx * 2.0;
          const gz = czp + lxz * q * sw * 0.2 + nxz * 2.0;
          const hx2 = lxx * 0.7, hz2 = lxz * 0.7;
          kQuad(mTim,
            [gx - hx2, y - sh * 0.42, gz - hz2], [gx + hx2, y - sh * 0.42, gz + hz2],
            [gx + hx2, y + sh * 0.42, gz + hz2], [gx - hx2, y + sh * 0.42, gz - hz2],
            grooveC, grooveC, grooveC, grooveC, [nxx, 0, nxz], offU, offV);
        }
        // Iron hinge strap.
        kBlock(k, 'metal', hingeX + dirX * 4, y + sh * 0.36, hingeZ + dirZ * 4, 14, 3.2, 2, '#52493c', { chamfer: 0.5, ry: s > 0 ? -ang : Math.PI + ang, seed: 38 + s, jitter: 0.1 });
      }
    }
  }
  // Warm recessed window facing -Z (back walls), mirroring kWindowFront.
  function kWindowBack(k, x, y, z, w, h, o) {
    o = o || {};
    const frameHex = o.frame || '#6a4222', sillHex = o.sill || '#8a5a30';
    const glassC = linHex(o.glass || '#ffdf95'), gHiC = linHex(o.glassHi || '#fff4b8'), gLoC = linHex(o.glassLo || '#e8a94e');
    const frameC = linHex(frameHex);
    const offU = k.uvOffU + hash(o.seed || 1, 1, 7) * 2, offV = k.uvOffV + hash(o.seed || 1, 2, 9) * 2;
    const halfW = w / 2, halfH = h / 2;
    const zf = z - 1.2, zr = z - 0.2, zFrame = z - 2.6;
    const nrm = [0, 0, -1];
    const mGlass = k.bucket('paint'), mTim = k.bucket('timber');
    // Dark reveal backing.
    kQuad(k.bucket('stone'), [x - halfW - 2, y - halfH - 2, zr], [x + halfW + 2, y - halfH - 2, zr],
      [x + halfW + 2, y + halfH + 2, zr], [x - halfW - 2, y + halfH + 2, zr], linHex('#4a3b27'), linHex('#4a3b27'), linHex('#4a3b27'), linHex('#4a3b27'), nrm, offU, offV);
    // Warm glass gradient.
    const cTL = colMix(gHiC, glassC, 0.35), cTR = glassC, cBR = colMix(glassC, gLoC, 0.45), cBL = colMix(glassC, gLoC, 0.3);
    kQuad(mGlass, [x - halfW, y - halfH, zf], [x + halfW, y - halfH, zf], [x + halfW, y + halfH, zf], [x - halfW, y + halfH, zf],
      colMix(cBR, cBL, 0.5), colMix(cBR, gLoC, 0.6), colMix(cTR, gHiC, 0.35), colMix(cTL, gHiC, 0.6), nrm, offU, offV);
    // Bright inner pane highlight.
    kQuad(mGlass, [x - halfW * 0.72, y + halfH * 0.22, zf - 0.15], [x + halfW * 0.72, y + halfH * 0.22, zf - 0.15],
      [x + halfW * 0.72, y + halfH * 0.8, zf - 0.15], [x - halfW * 0.72, y + halfH * 0.8, zf - 0.15],
      colScale(gHiC, 1.0), colScale(gHiC, 1.0), colScale(gHiC, 1.12), colScale(gHiC, 1.12), nrm, offU, offV);
    // Mullions.
    const barC = colScale(frameC, 0.85);
    kQuad(mTim, [x - 1.6, y - halfH, zFrame + 0.4], [x + 1.6, y - halfH, zFrame + 0.4], [x + 1.6, y + halfH, zFrame + 0.4], [x - 1.6, y + halfH, zFrame + 0.4], barC, barC, colScale(frameC, 1.05), colScale(frameC, 1.05), nrm, offU, offV);
    kQuad(mTim, [x - halfW, y - 1.4, zFrame + 0.4], [x + halfW, y - 1.4, zFrame + 0.4], [x + halfW, y + 1.4, zFrame + 0.4], [x - halfW, y + 1.4, zFrame + 0.4], barC, barC, barC, barC, nrm, offU, offV);
    // Jambs, lintel and sill.
    const jambW = 5.5, jambH = h + 10;
    for (let s = -1; s <= 1; s += 2) {
      kBlock(k, 'timber', x + s * (halfW + jambW * 0.75), y, zFrame, jambW, jambH, 5.2, frameHex, { chamfer: 1.6, seed: 20 + s });
    }
    kBlock(k, 'timber', x, y + halfH + 4.5, zFrame, w + 10, 6.5, 6, frameHex, { chamfer: 1.8, seed: 23 });
    kBlock(k, 'timber', x, y - halfH - 4, zFrame - 1.6, w + 14, 6.5, 12, sillHex, { chamfer: 2.2, seed: 25, topHex: colScaleHex(sillHex, 1.08) });
  }

  // Linear-colour hex helper for shades passed back into kBlock options.
  function colScaleHex(hex, f) {
    const c = colLin(hex);
    const r = clamp(Math.round(c[0] * f * 255), 0, 255);
    const g = clamp(Math.round(c[1] * f * 255), 0, 255);
    const b = clamp(Math.round(c[2] * f * 255), 0, 255);
    // Convert linear back to sRGB hex for linHex re-parsing.
    const col = new THREE.Color();
    col.setRGB(r / 255, g / 255, b / 255);
    col.convertLinearToSRGB();
    return '#' + col.getHexString();
  }

  // -- stone courses for walls -----------------------------------------------
  // Rows of rounded dressed stone blocks along X (front face at zFront). Used
  // by ruin walls, town curtain walls and stone facades. o: { rows, blockL,
  //   chamfer, jitter, depth, stagger, seed, skipFn }
  function kCourseX(k, tile, x0, x1, zFront, yBottom, yTop, depth, palette, opts) {
    opts = opts || {};
    const rows = opts.rows || 2;
    const blockL = opts.blockL || 70;
    const ch = opts.chamfer === undefined ? 5 : opts.chamfer;
    const rowH = (yTop - yBottom) / rows;
    const seed = opts.seed || k.seed;
    for (let r = 0; r < rows; r++) {
      const yMid = yBottom + r * rowH + rowH / 2;
      const stagger = (r % 2 === 1) ? blockL * 0.5 : 0;
      const a0 = x0 - stagger;
      const n = Math.ceil((x1 - a0) / blockL);
      for (let i = 0; i < n; i++) {
        const bx0 = Math.max(x0, a0 + i * blockL);
        const bx1 = Math.min(x1, a0 + (i + 1) * blockL);
        if (bx1 - bx0 < 6) continue;
        if (opts.skipFn && opts.skipFn(bx0, bx1, r)) continue;
        const hex = palette[(seed + i + r * 3) % palette.length];
        const cy = yMid + (hash(seed + i * 7 + r * 3, 4, 31) - 0.5) * rowH * 0.08;
        kBlock(k, tile, (bx0 + bx1) / 2, cy, zFront - depth / 2, bx1 - bx0 - 1.4, rowH - 1.6, depth, hex,
          { chamfer: ch, jitter: 0.35, seed: seed + i * 11 + r * 5 });
      }
    }
  }
  // Same for a wall running along Z with front face at xFront.
  function kCourseZ(k, tile, z0, z1, xFront, yBottom, yTop, depth, palette, opts) {
    opts = opts || {};
    const rows = opts.rows || 2;
    const blockL = opts.blockL || 70;
    const ch = opts.chamfer === undefined ? 5 : opts.chamfer;
    const rowH = (yTop - yBottom) / rows;
    const seed = opts.seed || k.seed;
    for (let r = 0; r < rows; r++) {
      const yMid = yBottom + r * rowH + rowH / 2;
      const stagger = (r % 2 === 1) ? blockL * 0.5 : 0;
      const a0 = z0 - stagger;
      const n = Math.ceil((z1 - a0) / blockL);
      for (let i = 0; i < n; i++) {
        const bz0 = Math.max(z0, a0 + i * blockL);
        const bz1 = Math.min(z1, a0 + (i + 1) * blockL);
        if (bz1 - bz0 < 6) continue;
        if (opts.skipFn && opts.skipFn(bz0, bz1, r)) continue;
        const hex = palette[(seed + i + r * 3) % palette.length];
        const cy = yMid + (hash(seed + i * 7 + r * 3, 4, 31) - 0.5) * rowH * 0.08;
        kBlock(k, tile, xFront - depth / 2, cy, (bz0 + bz1) / 2, depth, rowH - 1.6, bz1 - bz0 - 1.4, hex,
          { chamfer: ch, jitter: 0.35, seed: seed + i * 11 + r * 5 });
      }
    }
  }

  // -- shared small fittings --------------------------------------------------
  // Iron strap / hinge bar (beveled metal block) on a front (+Z) face.
  function kStrap(k, x, y, z, len, thick, rotZ, seed) {
    kBlock(k, 'metal', x, y, z, len, thick || 4, 2.4, '#52493c', { chamfer: 0.7, rz: rotZ || 0, seed: seed || 1, jitter: 0.1 });
  }
  // Door lantern: iron bracket, dark cage and a warm glowing pane core.
  function kLantern(k, x, y, z, size, seed) {
    const s = size || 1;
    const m = k.bucket('metal');
    const offU = k.uvOffU, offV = k.uvOffV;
    // Bracket arm and hook.
    kPost(k, 'metal', x, y + 10 * s, z - 6 * s, x, y + 12 * s, z + 8 * s, 1.6 * s, 1.6 * s, '#52493c', { sides: 4, ridgeAmp: 0, seed: (seed || 1) + 1 });
    kPost(k, 'metal', x, y + 12 * s, z + 8 * s, x, y + 8 * s, z + 8 * s, 1.3 * s, 1.3 * s, '#52493c', { sides: 4, ridgeAmp: 0, seed: (seed || 1) + 2 });
    // Cage frame (beveled box) and glowing core panes.
    kBlock(k, 'metal', x, y, z + 8 * s, 13 * s, 19 * s, 13 * s, '#3e3526', { chamfer: 2 * s, seed: (seed || 1) + 3 });
    const core = k.bucket('paint');
    const glow = linHex('#ffe6a0'), glowHi = linHex('#fffbe0');
    kQuad(core, [x - 5 * s, y - 7 * s, z + 14.4 * s], [x + 5 * s, y - 7 * s, z + 14.4 * s], [x + 5 * s, y + 7 * s, z + 14.4 * s], [x - 5 * s, y + 7 * s, z + 14.4 * s], glow, glow, glowHi, glowHi, [0, 0, 1], offU, offV);
    kQuad(core, [x - 5 * s, y - 7 * s, z + 1.6 * s], [x + 5 * s, y - 7 * s, z + 1.6 * s], [x + 5 * s, y + 7 * s, z + 1.6 * s], [x - 5 * s, y + 7 * s, z + 1.6 * s], glow, glow, glowHi, glowHi, [0, 0, -1], offU, offV);
    // Top cap and golden finial.
    kBlock(k, 'metal', x, y + 11 * s, z + 8 * s, 17 * s, 3.4 * s, 17 * s, '#52493c', { chamfer: 1.2 * s, seed: (seed || 1) + 4 });
    kKnob(k, 'metal', x, y + 14 * s, z + 8 * s, 2.6 * s, '#ffd166', { seed: 5 });
  }
  // Free-standing crown lantern (gate piers, well posts, dock posts).
  function kCrownLantern(k, x, baseY, z, s, seed) {
    const sd = seed || 1;
    const mGlass = k.bucket('paint');
    const offU = k.uvOffU, offV = k.uvOffV;
    const glow = linHex('#ffe6a0'), glowHi = linHex('#fffbe0');
    const cage = 18 * s, cageH = 22 * s;
    const cy = baseY + 3.4 * s + cageH * 0.5;
    kBlock(k, 'metal', x, baseY + 2 * s, z, 20 * s, 4 * s, 20 * s, '#52493c', { chamfer: 1.4 * s, seed: sd + 1 });
    kBlock(k, 'metal', x, cy, z, cage, cageH, cage, '#3e3526', { chamfer: 2.2 * s, seed: sd + 2 });
    const half = cage * 0.36, zf = cage * 0.5 + 0.3;
    const y0 = cy - cageH * 0.36, y1 = cy + cageH * 0.36;
    kQuad(mGlass, [x - half, y0, z + zf], [x + half, y0, z + zf], [x + half, y1, z + zf], [x - half, y1, z + zf], glow, glow, glowHi, glowHi, [0, 0, 1], offU, offV);
    kQuad(mGlass, [x + half, y0, z - zf], [x - half, y0, z - zf], [x - half, y1, z - zf], [x + half, y1, z - zf], glow, glow, glowHi, glowHi, [0, 0, -1], offU, offV);
    kQuad(mGlass, [x + zf, y0, z + half], [x + zf, y0, z - half], [x + zf, y1, z - half], [x + zf, y1, z + half], glow, glow, glowHi, glowHi, [1, 0, 0], offU, offV);
    kQuad(mGlass, [x - zf, y0, z - half], [x - zf, y0, z + half], [x - zf, y1, z + half], [x - zf, y1, z - half], glow, glow, glowHi, glowHi, [-1, 0, 0], offU, offV);
    kBlock(k, 'metal', x, baseY + 3.4 * s + cageH + 2 * s, z, 22 * s, 4 * s, 22 * s, '#52493c', { chamfer: 1.4 * s, seed: sd + 3 });
    kKnob(k, 'metal', x, baseY + 3.4 * s + cageH + 7.5 * s, z, 3 * s, '#ffd166', { seed: sd + 4 });
  }
  // Side-facing window on an X plane (east/west walls). sign is +1 for a
  // wall whose outer face is +X, -1 for -X. xFace is the wall's outer plane.
  function kWindowX(k, xFace, y, z, sign, w, h, o) {
    o = o || {};
    const mTim = k.bucket('timber');
    const mGlass = k.bucket('paint');
    const offU = k.uvOffU + hash(o.seed || 1, 1, 7) * 2;
    const offV = k.uvOffV + hash(o.seed || 1, 2, 9) * 2;
    const glassC = linHex(o.glass || '#ffdf95');
    const gHiC = linHex(o.glassHi || '#fff4b8');
    const gLoC = linHex(o.glassLo || '#e8a94e');
    const frameHex = o.frame || '#6a4222';
    const frameC = linHex(frameHex);
    const sillHex = o.sill || '#8a5a30';
    const halfW = w / 2, halfH = h / 2;
    const xg = xFace + sign * 1.0;   // glass plane
    const xr = xFace + sign * 0.2;   // dark reveal
    const nrm = [sign, 0, 0];
    const rev = linHex('#4a3b27');
    kQuad(k.bucket('stone'), [xr, y - halfH - 2, z - halfW - 2], [xr, y - halfH - 2, z + halfW + 2], [xr, y + halfH + 2, z + halfW + 2], [xr, y + halfH + 2, z - halfW - 2], rev, rev, rev, rev, nrm, offU, offV);
    const cA = colMix(gHiC, glassC, 0.4), cB = glassC, cC = colMix(glassC, gLoC, 0.55), cD = colMix(glassC, gLoC, 0.3);
    kQuad(mGlass, [xg, y - halfH, z - halfW], [xg, y - halfH, z + halfW], [xg, y + halfH, z + halfW], [xg, y + halfH, z - halfW],
      colMix(cD, cC, 0.4), colMix(cC, gLoC, 0.5), colMix(cB, gHiC, 0.3), colMix(cA, gHiC, 0.55), nrm, offU, offV);
    // Mullions and frame jambs/lintel/sill.
    const xm = xFace + sign * 2.2;
    const bar = colScale(frameC, 0.85);
    kQuad(mTim, [xm, y - halfH, z - 1.4], [xm, y - halfH, z + 1.4], [xm, y + halfH, z + 1.4], [xm, y + halfH, z - 1.4], bar, bar, colScale(frameC, 1.04), colScale(frameC, 1.04), nrm, offU, offV);
    kQuad(mTim, [xm, y - 1.3, z - halfW], [xm, y - 1.3, z + halfW], [xm, y + 1.3, z + halfW], [xm, y + 1.3, z - halfW], bar, bar, bar, bar, nrm, offU, offV);
    kBlock(k, 'timber', xFace + sign * 1.6, y + halfH + 4.5, z, 5, 6.5, w + 10, frameHex, { chamfer: 1.6, seed: 23 });
    kBlock(k, 'timber', xFace + sign * 3.2, y - halfH - 4, z, 9.5, 6.5, w + 12, sillHex, { chamfer: 2.2, seed: 25 });
  }
  // Gable wall triangle facing ±X (plaster triangle closing the roof end).
  function kGableX(k, tile, xPlane, sign, yEave, ridgeY, halfSpan, thickness, hex, opts) {
    opts = opts || {};
    const m = k.bucket(tile);
    const offU = k.uvOffU, offV = k.uvOffV;
    const xf = xPlane + sign * thickness * 0.5;
    const xb = xPlane - sign * thickness * 0.5;
    const base = colLin(hex);
    const cBase = colScale(base, 0.9);
    const cApex = colScale(base, 1.03);
    kTri(m, [xf, yEave, -halfSpan], [xf, yEave, halfSpan], [xf, ridgeY, 0], cBase, cBase, cApex, [sign, 0, 0], offU, offV);
    kTri(m, [xb, yEave, -halfSpan], [xb, yEave, halfSpan], [xb, ridgeY, 0], colScale(base, 0.8), colScale(base, 0.8), colScale(base, 0.86), [-sign, 0, 0], offU, offV);
  }
  // Recessed oak door facing +Z at wall front plane z. o: {w,h, doorHex,
  //   jambHex, lintelHex, strapHex, handleHex, plankHex, ruined, arched, seed}
  function kDoorFront(k, x, y, z, o) {
    o = o || {};
    const w = o.w || 52, h = o.h || 94;
    const doorHex = o.doorHex || '#8a5a30';
    const frameHex = o.jambHex || '#6a4222';
    const lintelHex = o.lintelHex || frameHex;
    const strapHex = o.strapHex || '#52493c';
    const handleHex = o.handleHex || '#ffd166';
    const plankHex = o.plankHex || '#5b3c1f';
    const offU = k.uvOffU, offV = k.uvOffV;
    const halfW = w / 2, halfH = h / 2;
    const mTim = k.bucket('timber');
    const zDoor = z + 2.6;
    // Door leaf.
    kBlock(k, 'timber', x, y, zDoor, w, h, 6, doorHex, { chamfer: 2.4, seed: 41, jitter: 0.15 });
    // Plank grooves on the door face.
    for (let g = -1; g <= 1; g++) {
      const gx = x + g * w * 0.28;
      kQuad(mTim, [gx - 0.7, y - halfH + 2, zDoor + 3.2], [gx + 0.7, y - halfH + 2, zDoor + 3.2], [gx + 0.7, y + halfH - 2, zDoor + 3.2], [gx - 0.7, y + halfH - 2, zDoor + 3.2], linHex(plankHex), linHex(plankHex), linHex(plankHex), linHex(plankHex), [0, 0, 1], offU, offV);
    }
    // Jambs and lintel.
    const jw = 9, jz = z + 3.4;
    for (let s = -1; s <= 1; s += 2) {
      kBlock(k, 'timber', x + s * (halfW + jw * 0.55), y, jz, jw, h + 8, 10, frameHex, { chamfer: 2, seed: 43 + s });
    }
    kBlock(k, 'timber', x, y + halfH + 6, jz + 0.4, w + jw * 2.6, 11, 12.5, lintelHex, { chamfer: 2.4, seed: 47 });
    if (o.arched) {
      // A little round arch head above the lintel.
      kArch(k, 'stone', x, y + halfH + 8, jz + 1, halfW + 4, halfW + 10, 7, STONE_PALE, { a0: 0, a1: Math.PI, count: 6, segs: 1 });
    }
    // Iron straps, hinge plates and golden ring handle.
    kBlock(k, 'metal', x - 8, y + 14, zDoor + 3.8, 34, 4.4, 2.2, strapHex, { chamfer: 0.8, seed: 51, jitter: 0.1 });
    kBlock(k, 'metal', x - 8, y - 16, zDoor + 3.8, 34, 4.4, 2.2, strapHex, { chamfer: 0.8, seed: 53, jitter: 0.1 });
    kBlock(k, 'metal', x + halfW - 9, y + 2, zDoor + 3.8, 9, 8, 2.2, strapHex, { chamfer: 0.8, seed: 55, jitter: 0.1 });
    kKnob(k, 'metal', x + 14, y - 4, zDoor + 4.2, 4.4, handleHex, { seed: 57 });
    if (o.ruined) {
      kBlock(k, 'timber', x, y + 18, zDoor + 3.2, w + 4, 7, 2.6, '#a57c4a', { chamfer: 1, rz: 0.16, seed: 59 });
      kBlock(k, 'timber', x - 6, y - 30, zDoor + 3.2, w * 0.8, 12, 2.6, '#3a2a18', { chamfer: 1, seed: 61 });
    }
  }
  // Carved shield plaque on a vertical Z-facing pier face. dir = +1 (faces +Z)
  // or -1 (faces -Z). z is the plaque face plane.
  function kShieldPlaque(k, x, y, z, dir, accentHex, w, h, seed) {
    const m = k.bucket('paint');
    const offU = k.uvOffU, offV = k.uvOffV;
    const board = linHex('#f7ecd0');
    const acc = linHex(accentHex);
    const bar = linHex('#8a6a42');
    const zf = z + dir * 1.5;
    const zz = z + dir * 2.6;
    const hint = [0, 0, dir];
    // Board backing block, flush behind the painted face.
    kBlock(k, 'timber', x, y, z + dir * 0.6, w + 4, h + 6, 1.8, '#7c4a26', { chamfer: 0.8, seed: seed || 3, jitter: 0.1 });
    // White board face.
    kQuad(m, [x - w / 2, y - h / 2, zf], [x + w / 2, y - h / 2, zf], [x + w / 2, y + h / 2, zf], [x - w / 2, y + h / 2, zf], colScale(board, 1.02), colScale(board, 1.02), board, board, hint, offU, offV);
    // Shield emblem (rounded pentagon-ish plate + boss).
    const sw = w * 0.46, sh = h * 0.52;
    kQuad(m, [x - sw, y - sh * 0.42, zz], [x, y - sh, zz], [x + sw, y - sh * 0.42, zz], [x + sw, y + sh * 0.5, zz], colScale(acc, 0.86), colScale(acc, 0.8), colScale(acc, 1.05), colScale(acc, 0.98), hint, offU, offV);
    kTri(m, [x - sw, y + sh * 0.5, zz], [x + sw, y + sh * 0.5, zz], [x, y + sh, zz], colScale(acc, 0.98), colScale(acc, 1.05), colScale(acc, 1.12), hint, offU, offV);
    kBlock(k, 'metal', x, y + 2, zz + dir * 0.4, 7, 7, 2, '#ffe38a', { chamfer: 2.2, seed: (seed || 3) + 2 });
    // Header bar.
    kBlock(k, 'timber', x, y + h / 2 + 4, z + dir * 0.7, w + 8, 4.4, 2.2, '#8a6a42', { chamfer: 1, seed: (seed || 3) + 4 });
  }
  // Pennant flag on a pole; pole top at (x, y, z).
  function kPennant(k, x, y, z, accentHex, seed) {
    const m = k.bucket('paint');
    const offU = k.uvOffU, offV = k.uvOffV;
    const base = linHex(accentHex);
    const hi = colScale(base, 1.12), lo = colScale(base, 0.78);
    const A = [x + 1.5, y - 6, z + 0.8], B = [x + 38, y + 3, z + 3.2], C = [x + 30, y - 6, z + 3.2], D = [x + 1.5, y - 14, z + 0.8];
    kQuad(m, D, A, B, C, lo, hi, colScale(base, 1.0), colScale(base, 0.9), [0.4, 0.2, 1], offU, offV);
    kQuad(m, [D[0], D[1], z - 0.8], [A[0], A[1], z - 0.8], [B[0], B[1], z - 3.2], [C[0], C[1], z - 3.2], colScale(base, 0.82), colScale(base, 0.94), colScale(base, 0.86), colScale(base, 0.78), [0.4, 0.2, -1], offU, offV);
  }

  function buildWallLong() {
    const k = new ArchKit('stone', 11);
    const seed = 11;
    // Plinth and backing core give the wall real depth behind the stone faces.
    kBlock(k, 'stone', 0, 8, 0, 524, 16, 104, '#7f7562', { chamfer: 5, jitter: 0.25, seed: seed + 1, topHex: STONE_PLINTH });
    kBlock(k, 'stone', 0, 166, -10, 500, 288, 68, STONE_BACK, { chamfer: 6, jitter: 0.3, seed: seed + 2 });
    // Three staggered courses of rounded worn stone, stepping down on the
    // broken right stretch.
    kCourseX(k, 'stone', -252, 252, 42, 24, 312, 30, STONE_PALETTE, {
      rows: 3, blockL: 84, chamfer: 6, seed: seed + 3,
      skipFn: function (bx0, bx1, r) {
        if (r === 2 && bx0 > 36) return true;
        if (r === 1 && bx0 > 160) return true;
        return false;
      }
    });
    // End buttresses with rounded caps.
    for (let s = -1; s <= 1; s += 2) {
      kBlock(k, 'stone', s * 246, 164, 2, 40, 300, 92, s < 0 ? '#c7b998' : '#bfb191', { chamfer: 7, jitter: 0.28, seed: seed + 5 + s });
      kBlock(k, 'stone', s * 246, 326, 2, 48, 22, 100, '#ded3b5', { chamfer: 6, jitter: 0.2, seed: seed + 7 + s, topHex: '#efe3c4' });
    }
    // Intact left stretch: coping stones and crenellation merlons.
    kBlock(k, 'stone', -137, 322, 2, 230, 20, 94, '#ded3b5', { chamfer: 6, jitter: 0.22, seed: seed + 9, topHex: '#efe3c4' });
    const merX = [-240, -168, -96, -24];
    for (let m = 0; m < merX.length; m++) {
      kBlock(k, 'stone', merX[m], 347, 2, 46, 32, 96, '#e6dabb', { chamfer: 6, jitter: 0.24, seed: seed + 11 + m, topHex: '#f4e9cc' });
    }
    // Broken right stretch: jagged broken stones, a fallen chunk and rubble.
    kBlock(k, 'stone', 44, 322, 0, 76, 20, 86, '#d8ccab', { chamfer: 6, jitter: 0.3, rz: 0.08, ry: 0.06, seed: seed + 16 });
    kBlock(k, 'stone', 116, 318, 0, 54, 18, 84, '#c2b493', { chamfer: 5, jitter: 0.34, rx: 0.14, ry: 0.1, rz: -0.18, seed: seed + 17 });
    kBlock(k, 'stone', 188, 298, 0, 58, 26, 86, '#b7a98a', { chamfer: 6, jitter: 0.34, rx: 0.05, ry: 0.25, rz: 0.08, seed: seed + 18 });
    kBlock(k, 'stone', 214, 24, 46, 50, 24, 80, '#c9bb9a', { chamfer: 6, jitter: 0.36, rx: 0.35, ry: 0.5, rz: 0.22, seed: seed + 19 });
    kRock(k, 'stone', 150, 13, 62, 15, 10, 13, '#b3a586', seed + 20, { rotX: 0.4, rotY: 0.8, rotZ: 0.2, segW: 6, segH: 4 });
    kRock(k, 'stone', 88, 10, 66, 11, 8, 10, '#9e9073', seed + 21, { rotX: 0.2, rotY: 1.5, rotZ: 0.3 });
    kRock(k, 'stone', 44, 9, 68, 8, 6, 8, '#b9ab8a', seed + 22);
    // Moss drape on the coping, mossy plinth, moss lumps and hanging ivy.
    kMoss(k, -168, 334, 2, 34, 7, 22, seed + 31);
    kMoss(k, -168, 20, 0, 26, 7, 20, seed + 32);
    kMoss(k, -206, 40, 44, 14, 11, 3.4, seed + 33);
    kMoss(k, -128, 272, 44, 5, 24, 3, seed + 34);
    kMoss(k, -114, 250, 44, 4, 16, 3, seed + 35);
    kMoss(k, 76, 264, 44, 5, 20, 3, seed + 36);
    kIvy(k, -128, 300, 44.6, 78, 0.3, seed + 41);
    kIvy(k, -114, 274, 44.6, 48, -0.2, seed + 42);
    kIvy(k, 76, 290, 44.6, 64, 0.25, seed + 43);
    kTuft(k, -190, 332, 50, 1.2, 18, seed + 51);
    kTuft(k, 40, 333, 44, 2.0, 14, seed + 52);
    kTuft(k, 150, 14, 76, 0.6, 16, seed + 53);
    // Ruined window niche with stone sill and lintel on the front face.
    const mRec = k.bucket('stone');
    kQuad(mRec, [-23, 166, 42.6], [23, 166, 42.6], [23, 226, 42.6], [-23, 226, 42.6], linHex('#5a5140'), linHex('#5a5140'), linHex('#665c47'), linHex('#665c47'), [0, 0, 1], k.uvOffU, k.uvOffV);
    kBlock(k, 'stone', 0, 164, 44.5, 58, 9, 12, STONE_TOP, { chamfer: 3, seed: seed + 61, topHex: '#f0e4c6' });
    kBlock(k, 'stone', 0, 232, 44.5, 58, 10, 12, STONE_TOP, { chamfer: 3, seed: seed + 62, topHex: '#f0e4c6' });
    // Cracked and skewed stones framing the niche.
    kBlock(k, 'stone', 122, 132, 43.4, 6, 56, 3, '#7b6f56', { chamfer: 1, rz: 0.08, jitter: 0.2, seed: seed + 63 });
    kBlock(k, 'stone', -44, 232, 43.4, 6, 42, 3, '#7b6f56', { chamfer: 1, rz: -0.1, jitter: 0.2, seed: seed + 64 });
    return k.build();
  }

  function buildWallLow() {
    const k = new ArchKit('stone', 21);
    const seed = 21;
    kBlock(k, 'stone', 0, 7, 0, 462, 14, 92, '#7f7562', { chamfer: 5, jitter: 0.25, seed: seed + 1, topHex: STONE_PLINTH });
    kBlock(k, 'stone', 0, 110, -12, 438, 184, 60, STONE_BACK, { chamfer: 5, jitter: 0.3, seed: seed + 2 });
    kCourseX(k, 'stone', -220, 220, 39, 20, 196, 26, STONE_PALETTE, {
      rows: 2, blockL: 80, chamfer: 6, seed: seed + 3,
      skipFn: function (bx0, bx1, r) { return r === 1 && bx0 > 70; }
    });
    // End buttresses with caps.
    for (let s = -1; s <= 1; s += 2) {
      kBlock(k, 'stone', s * 220, 112, 2, 34, 192, 84, s < 0 ? '#c7b998' : '#bfb191', { chamfer: 6, jitter: 0.28, seed: seed + 5 + s });
      kBlock(k, 'stone', s * 220, 210, 2, 42, 18, 92, '#ded3b5', { chamfer: 5, jitter: 0.2, seed: seed + 7 + s, topHex: '#efe3c4' });
    }
    // Intact left stretch: coping and two merlons.
    kBlock(k, 'stone', -130, 208, 2, 180, 18, 88, '#ded3b5', { chamfer: 5, jitter: 0.22, seed: seed + 9, topHex: '#efe3c4' });
    kBlock(k, 'stone', -204, 230, 2, 44, 28, 90, '#e6dabb', { chamfer: 6, jitter: 0.24, seed: seed + 11, topHex: '#f4e9cc' });
    kBlock(k, 'stone', -96, 230, 2, 44, 28, 90, '#e6dabb', { chamfer: 6, jitter: 0.24, seed: seed + 12, topHex: '#f4e9cc' });
    // Broken right stretch: jagged stones and fallen rubble.
    kBlock(k, 'stone', 42, 206, 0, 74, 16, 80, '#d8ccab', { chamfer: 5, jitter: 0.32, rz: 0.06, seed: seed + 16 });
    kBlock(k, 'stone', 112, 194, 0, 52, 18, 78, '#c2b493', { chamfer: 5, jitter: 0.34, rx: 0.12, ry: 0.2, rz: -0.16, seed: seed + 17 });
    kBlock(k, 'stone', 176, 172, 0, 44, 24, 80, '#b7a98a', { chamfer: 5, jitter: 0.34, rx: 0.06, ry: 0.3, rz: -0.12, seed: seed + 18 });
    kBlock(k, 'stone', 212, 22, 38, 42, 22, 68, '#c9bb9a', { chamfer: 6, jitter: 0.34, rx: 0.3, ry: 0.5, rz: 0.25, seed: seed + 19 });
    kRock(k, 'stone', 152, 12, 48, 14, 9, 12, '#b3a586', seed + 20, { rotX: 0.4, rotY: 0.8, rotZ: 0.2, segW: 6, segH: 4 });
    kRock(k, 'stone', 96, 9, 56, 9, 7, 9, '#a89a80', seed + 21);
    // Moss, ivy and mossy plinth.
    kMoss(k, -150, 214, 2, 26, 6, 20, seed + 31);
    kMoss(k, -170, 16, 0, 22, 6, 20, seed + 32);
    kMoss(k, 66, 158, 40, 4.4, 22, 3, seed + 33);
    kMoss(k, 54, 146, 40, 3.4, 14, 3, seed + 34);
    kIvy(k, 66, 200, 40.6, 64, 0.25, seed + 41);
    kIvy(k, 54, 180, 40.6, 40, -0.18, seed + 42);
    kTuft(k, -160, 216, 42, 1.3, 15, seed + 51);
    kTuft(k, 152, 13, 58, 0.8, 14, seed + 52);
    // Ruined niche with stone sill and lintel.
    const mRec = k.bucket('stone');
    kQuad(mRec, [-53, 85, 39.6], [-15, 85, 39.6], [-15, 135, 39.6], [-53, 135, 39.6], linHex('#5a5140'), linHex('#5a5140'), linHex('#665c47'), linHex('#665c47'), [0, 0, 1], k.uvOffU, k.uvOffV);
    kBlock(k, 'stone', -34, 88, 41.5, 46, 8, 10, STONE_TOP, { chamfer: 2.6, seed: seed + 61, topHex: '#f0e4c6' });
    kBlock(k, 'stone', -34, 132, 41.5, 46, 8, 10, STONE_TOP, { chamfer: 2.6, seed: seed + 62, topHex: '#f0e4c6' });
    return k.build();
  }

  function buildWallCorner() {
    const k = new ArchKit('stone', 31);
    const seed = 31;
    // Wing A (along X, centred at z = 90).
    kBlock(k, 'stone', 0, 7, 90, 410, 14, 96, '#7f7562', { chamfer: 5, jitter: 0.25, seed: seed + 1, topHex: STONE_PLINTH });
    kBlock(k, 'stone', 0, 160, 76, 380, 270, 60, STONE_BACK, { chamfer: 6, jitter: 0.3, seed: seed + 2 });
    kCourseX(k, 'stone', -195, 195, 130, 20, 290, 30, STONE_PALETTE, {
      rows: 3, blockL: 84, chamfer: 6, seed: seed + 3,
      skipFn: function (bx0, bx1, r) {
        if (r === 2 && bx0 > -36) return true;
        if (r === 1 && bx0 > 110) return true;
        return false;
      }
    });
    // Wing A intact left stretch coping/merlons and jagged broken right.
    kBlock(k, 'stone', -116, 286, 92, 150, 18, 88, '#ded3b5', { chamfer: 5, jitter: 0.22, seed: seed + 5, topHex: '#efe3c4' });
    kBlock(k, 'stone', -182, 308, 92, 44, 28, 90, '#e6dabb', { chamfer: 6, jitter: 0.24, seed: seed + 6, topHex: '#f4e9cc' });
    kBlock(k, 'stone', -80, 308, 92, 44, 28, 90, '#e6dabb', { chamfer: 6, jitter: 0.24, seed: seed + 7, topHex: '#f4e9cc' });
    kBlock(k, 'stone', 44, 286, 90, 62, 16, 80, '#d8ccab', { chamfer: 5, jitter: 0.32, rz: 0.06, seed: seed + 8 });
    kBlock(k, 'stone', 108, 276, 90, 48, 18, 78, '#c2b493', { chamfer: 5, jitter: 0.34, rx: 0.14, ry: 0.2, rz: -0.16, seed: seed + 9 });
    kBlock(k, 'stone', 168, 254, 90, 46, 24, 80, '#b7a98a', { chamfer: 5, jitter: 0.34, rx: 0.06, ry: 0.3, rz: -0.1, seed: seed + 10 });
    kBlock(k, 'stone', 178, 22, 140, 46, 22, 72, '#c9bb9a', { chamfer: 6, jitter: 0.34, rx: 0.3, ry: 0.5, rz: 0.25, seed: seed + 11 });

    // Wing B (along Z at x = -155), z from -243..155.
    kBlock(k, 'stone', -155, 7, -44, 96, 14, 408, '#7f7562', { chamfer: 5, jitter: 0.25, seed: seed + 13, topHex: STONE_PLINTH });
    kBlock(k, 'stone', -143, 160, -44, 60, 270, 380, STONE_BACK, { chamfer: 6, jitter: 0.3, seed: seed + 14 });
    kCourseZ(k, 'stone', -243, 155, -115, 20, 290, 30, STONE_PALETTE, {
      rows: 3, blockL: 84, chamfer: 6, seed: seed + 15,
      skipFn: function (bz0, bz1, r) {
        if (r === 2 && bz0 < -40) return true;
        if (r === 1 && bz0 < -140) return true;
        return false;
      }
    });
    kBlock(k, 'stone', -155, 286, 38, 88, 18, 150, '#ded3b5', { chamfer: 5, jitter: 0.22, seed: seed + 17, topHex: '#efe3c4' });
    kBlock(k, 'stone', -155, 308, 108, 90, 28, 44, '#e6dabb', { chamfer: 6, jitter: 0.24, seed: seed + 18, topHex: '#f4e9cc' });
    kBlock(k, 'stone', -155, 308, 10, 90, 28, 44, '#e6dabb', { chamfer: 6, jitter: 0.24, seed: seed + 19, topHex: '#f4e9cc' });
    kBlock(k, 'stone', -155, 286, -96, 80, 16, 62, '#d8ccab', { chamfer: 5, jitter: 0.32, rz: 0.05, seed: seed + 20 });
    kBlock(k, 'stone', -155, 276, -160, 78, 18, 48, '#c2b493', { chamfer: 5, jitter: 0.34, rx: 0.16, ry: 0.2, rz: 0.14, seed: seed + 21 });
    kBlock(k, 'stone', -155, 254, -210, 80, 24, 46, '#b7a98a', { chamfer: 5, jitter: 0.34, rx: 0.1, ry: 0.3, rz: 0.06, seed: seed + 22 });
    kBlock(k, 'stone', -155, 22, -205, 72, 22, 46, '#c9bb9a', { chamfer: 6, jitter: 0.34, rx: 0.25, ry: 0.5, rz: 0.3, seed: seed + 23 });
    kRock(k, 'stone', -155, 12, -240, 12, 8, 10, '#b3a586', seed + 24, { rotX: 0.4, rotY: 0.7, rotZ: 0.2 });

    // Corner junction pier (tallest point) with rounded cap, merlon and moss.
    kBlock(k, 'stone', -155, 165, 90, 104, 330, 104, '#d2c6a5', { chamfer: 8, jitter: 0.25, seed: seed + 31 });
    kBlock(k, 'stone', -155, 340, 90, 110, 22, 110, '#ded3b5', { chamfer: 6, jitter: 0.2, seed: seed + 32, topHex: '#efe3c4' });
    kBlock(k, 'stone', -155, 366, 90, 54, 34, 54, '#e6dabb', { chamfer: 7, jitter: 0.2, seed: seed + 33, topHex: '#f4e9cc' });
    kMoss(k, -155, 350, 90, 30, 7, 30, seed + 34);
    kMoss(k, -155, 17, -180, 24, 6, 22, seed + 35);
    kMoss(k, -155, 296, 90, 24, 6, 22, seed + 36);
    kMoss(k, -132, 232, 134, 4.4, 22, 3, seed + 37);
    kMoss(k, -111.5, 224, 20, 3, 22, 4.4, seed + 38);
    kIvy(k, -132, 300, 130.6, 70, 0.25, seed + 41);
    kIvy(k, -111.5, 290, 20, 68, 0.35, seed + 42);
    kTuft(k, -155, 352, 90, 1.2, 18, seed + 51);
    kTuft(k, -182, 290, 100, 2.2, 15, seed + 52);
    // Small niche on wing A front.
    const mRec = k.bucket('stone');
    kQuad(mRec, [-78, 137, 130.6], [-42, 137, 130.6], [-42, 183, 130.6], [-78, 183, 130.6], linHex('#5a5140'), linHex('#5a5140'), linHex('#665c47'), linHex('#665c47'), [0, 0, 1], k.uvOffU, k.uvOffV);
    kBlock(k, 'stone', -60, 142, 131.5, 44, 8, 10, STONE_TOP, { chamfer: 2.6, seed: seed + 61, topHex: '#f0e4c6' });
    kBlock(k, 'stone', -60, 178, 131.5, 44, 8, 10, STONE_TOP, { chamfer: 2.6, seed: seed + 62, topHex: '#f0e4c6' });
    return k.build();
  }

  function buildPillarTall() {
    const k = new ArchKit('stone', 41);
    const seed = 41;
    // Stepped plinth and rounded drum base.
    kBlock(k, 'stone', 0, 7, 0, 116, 14, 116, '#7f7562', { chamfer: 4, jitter: 0.24, seed: seed + 1, topHex: STONE_PLINTH });
    kBlock(k, 'stone', 0, 25, 0, 104, 22, 104, STONE_PLINTH, { chamfer: 5, jitter: 0.26, seed: seed + 2, topHex: '#a99b80' });
    kPost(k, 'stone', 0, 34, 0, 0, 62, 0, 39, 31, '#bfb192', { sides: 8, ridges: 2, ridgeAmp: 0.03, seed: seed + 3 });
    // Tapered weathered shaft with carved ring bands.
    kPost(k, 'stone', 0, 60, 0, 0, 370, 0, 30, 24, '#cfc1a1', { sides: 8, ridges: 2, ridgeAmp: 0.025, bulge: 0.8, seed: seed + 4 });
    kPost(k, 'stone', 0, 185, 0, 0, 196, 0, 28.6, 28.6, '#b9ab8b', { sides: 8, ridges: 1, ridgeAmp: 0.02, seed: seed + 5 });
    kPost(k, 'stone', 0, 287, 0, 0, 298, 0, 26.2, 26.2, '#b9ab8b', { sides: 8, ridges: 1, ridgeAmp: 0.02, seed: seed + 6 });
    // Rounded capital, broken crown chunk and fallen rubble.
    kBlock(k, 'stone', 0, 390, 0, 100, 22, 100, '#ded2b2', { chamfer: 8, jitter: 0.28, rx: 0.04, rz: 0.02, seed: seed + 7, topHex: '#efe3c4' });
    kBlock(k, 'stone', 20, 402, 16, 40, 22, 44, '#c4b694', { chamfer: 5, jitter: 0.3, rx: 0.5, ry: 0.8, rz: 0.5, seed: seed + 8 });
    kBlock(k, 'stone', 40, 11, 62, 50, 22, 60, '#c9bb9a', { chamfer: 6, jitter: 0.34, rx: 0.3, ry: 0.5, rz: 0.25, seed: seed + 9 });
    kRock(k, 'stone', 58, 8, 48, 12, 8, 10, '#b3a586', seed + 10, { rotX: 0.3, rotY: 0.7, rotZ: 0.2 });
    kRock(k, 'stone', 20, 7, 78, 9, 6, 8, '#a89a80', seed + 11);
    // Moss caps, ivy trails and grass tufts.
    kMoss(k, -14, 40, 18, 22, 6, 16, seed + 21);
    kMoss(k, 0, 372, 24, 6, 16, 3.4, seed + 22);
    kMoss(k, 0, 300, 26, 4, 12, 3, seed + 23);
    kIvy(k, 22, 320, 28.4, 80, 0.3, seed + 31);
    kIvy(k, 0, 384, 28.4, 44, -0.15, seed + 32);
    kTuft(k, -22, 36, 20, 1.4, 16, seed + 41);
    kTuft(k, 26, 402, 10, 2.1, 14, seed + 42);
    return k.build();
  }

  function buildPillarShort() {
    const k = new ArchKit('stone', 51);
    const seed = 51;
    kBlock(k, 'stone', 0, 7, 0, 156, 14, 156, '#7f7562', { chamfer: 5, jitter: 0.24, seed: seed + 1, topHex: STONE_PLINTH });
    kBlock(k, 'stone', 0, 24, 0, 140, 20, 140, STONE_PLINTH, { chamfer: 5, jitter: 0.26, seed: seed + 2, topHex: '#a99b80' });
    kPost(k, 'stone', 0, 32, 0, 0, 64, 0, 42, 35, '#bfb192', { sides: 8, ridges: 2, ridgeAmp: 0.03, seed: seed + 3 });
    kPost(k, 'stone', 0, 62, 0, 0, 258, 0, 36, 30, '#cdbf9f', { sides: 8, ridges: 2, ridgeAmp: 0.025, bulge: 0.9, seed: seed + 4 });
    kPost(k, 'stone', 0, 153, 0, 0, 163, 0, 34.4, 34.4, '#b9ab8b', { sides: 8, ridges: 1, ridgeAmp: 0.02, seed: seed + 5 });
    kBlock(k, 'stone', 0, 270, 0, 96, 18, 96, '#ded2b2', { chamfer: 7, jitter: 0.28, rx: 0.14, ry: 0.25, rz: 0.12, seed: seed + 6, topHex: '#efe3c4' });
    kBlock(k, 'stone', 16, 286, 10, 60, 26, 56, '#c4b694', { chamfer: 6, jitter: 0.3, rx: 0.3, ry: 0.6, rz: 0.3, seed: seed + 7 });
    kBlock(k, 'stone', 58, 14, 74, 44, 18, 50, '#c9bb9a', { chamfer: 5, jitter: 0.34, rx: 0.3, ry: 0.5, rz: 0.25, seed: seed + 8 });
    kRock(k, 'stone', 44, 11, 52, 11, 8, 9, '#b3a586', seed + 9, { rotX: 0.2, rotY: 0.8, rotZ: 0.2 });
    kRock(k, 'stone', 78, 8, 66, 8, 6, 7, '#a89a80', seed + 10);
    kMoss(k, -18, 40, 20, 24, 6, 18, seed + 21);
    kMoss(k, -20, 238, 22, 4, 18, 3.4, seed + 22);
    kMoss(k, 26, 240, 20, 4, 14, 3, seed + 23);
    kIvy(k, 26, 200, 28.6, 60, 0.28, seed + 31);
    kIvy(k, -20, 250, 24, 50, -0.2, seed + 32);
    kTuft(k, -24, 38, 22, 1.2, 16, seed + 41);
    kTuft(k, 30, 286, 22, 2.0, 14, seed + 42);
    return k.build();
  }

  // A ruined stone gateway arch: rounded stone piers under a semicircular ring
  // of wedge voussoirs, one pier intact and one crumbled with the crown broken
  // away, mossed and scattered with fallen stone.
  function buildRuinArch() {
    const k = new ArchKit('stone', 61);
    const seed = 61;
    const pal = STONE_PALETTE;
    for (let side = -1; side <= 1; side += 2) {
      const px = side * 78;
      kBlock(k, 'stone', px, 6, 0, 60, 12, 64, STONE_PLINTH, { chamfer: 4, jitter: 0.25, seed: seed + 1 + side, topHex: '#a99b80' });
      const courses = side < 0 ? 4 : 3;
      for (let c = 0; c < courses; c++) {
        const col = pal[(c + (side < 0 ? 0 : 2)) % pal.length];
        kBlock(k, 'stone', px, 12 + c * 38 + 18, 0, 44, 36, 46, col, { chamfer: 6, jitter: 0.34, seed: seed + 3 + c + (side < 0 ? 0 : 9) });
      }
      if (side < 0) {
        kBlock(k, 'stone', px, 163, 0, 54, 12, 54, STONE_TOP, { chamfer: 4, jitter: 0.2, seed: seed + 11, topHex: '#f2e8cb' });
      } else {
        kBlock(k, 'stone', px + 4, 131, 0, 40, 20, 44, '#c2b493', { chamfer: 5, jitter: 0.34, rx: 0.15, ry: 0.2, rz: -0.2, seed: seed + 12 });
        kBlock(k, 'stone', px + 36, 14, 38, 38, 24, 40, '#c9bb9a', { chamfer: 6, jitter: 0.34, rx: 0.3, ry: 0.5, rz: 0.25, seed: seed + 13 });
      }
    }
    // Arch ring of wedge voussoirs, broken near the top-right.
    kArch(k, 'stone', 0, 164, 0, 68, 88, 48, pal, {
      a0: 0, a1: Math.PI, count: 9, segs: 1,
      skip: function (w) { return w === 5 || w === 6; }
    });
    // Keystone at the crown, cracked fallen wedge and rubble.
    kBlock(k, 'stone', 0, 246, 0, 32, 26, 56, STONE_TOP, { chamfer: 5, jitter: 0.2, seed: seed + 21, topHex: '#f2e8cb' });
    kBlock(k, 'stone', 58, 224, 26, 26, 18, 44, '#c2b493', { chamfer: 4, jitter: 0.3, rx: 0.3, ry: 0.4, rz: 0.5, seed: seed + 22 });
    kBlock(k, 'stone', 132, 12, 46, 30, 16, 34, '#b7a98a', { chamfer: 4, jitter: 0.3, rx: 0.2, ry: 0.6, rz: 0.3, seed: seed + 23 });
    kRock(k, 'stone', -112, 12, 44, 15, 10, 12, '#b3a586', seed + 24, { rotX: 0.4, rotY: 0.8, rotZ: 0.2, segW: 6, segH: 4 });
    kRock(k, 'stone', 118, 10, 30, 11, 8, 9, '#c9bb9a', seed + 25, { rotX: 0.2, rotY: 1.4, rotZ: 0.3 });
    kRock(k, 'stone', 90, 9, 52, 8, 6, 7, '#a89a80', seed + 26);
    // Moss along the intact pier and arch crown, ivy trails.
    kMoss(k, -78, 168, 0, 28, 6, 27, seed + 31);
    kMoss(k, -100, 12, 8, 26, 6, 22, seed + 32);
    kMoss(k, -8, 250, 2, 15, 5, 24, seed + 33);
    kMoss(k, -78, 110, 24, 4.2, 26, 3.2, seed + 34);
    kIvy(k, -78, 205, 24.8, 70, 0.28, seed + 41);
    kIvy(k, -100, 130, 20, 40, -0.2, seed + 42);
    kTuft(k, -88, 168, 18, 1.3, 16, seed + 51);
    kTuft(k, -8, 252, 22, 2.2, 14, seed + 52);
    kTuft(k, -116, 14, 60, 0.7, 15, seed + 53);
    return k.build();
  }

  // ---- village cottages ---------------------------------------------------
  // Timber-framed medieval cottages with cream plaster walls, pitched thatch or
  // slate roofs, warm lit windows, an oak door and a stone chimney. The ruined
  // variant keeps a collapsed roof exposing rafters and a crumbled side wall.
  function buildCottage(style) {
    const ruined = style === 'ruined';
    const slate = style === 'slate';
    const red = style === 'red';
    const k = new ArchKit('plaster', 211 + (ruined ? 1 : slate ? 2 : red ? 3 : 4));
    const wallCol = ruined ? '#d9cba8' : (slate ? '#efe5d0' : '#f4e7c2');
    const roofTop = slate ? '#7b9bc8' : (red ? '#c25a40' : '#edc473');
    const roofMid = slate ? '#6585b4' : (red ? '#ad4c36' : '#ddae52');
    const roofLow = slate ? '#54739e' : (red ? '#943e2b' : '#c8953c');
    const ridgeCol = slate ? '#48628a' : (red ? '#7c3222' : '#b98534');
    const eaveCol = slate ? '#3f5a7f' : (red ? '#7a3a2a' : '#a9792f');
    const shutterCol = slate ? '#6f9bb5' : (red ? '#6f9b55' : '#7da060');
    const glassCol = ruined ? '#4c4f47' : '#ffdf95';
    const glassHi = ruined ? '#6a6d63' : '#fff4b8';
    const glassLo = ruined ? '#31332d' : '#e8a94e';
    const roofTile = slate ? 'slate' : 'thatch';

    // Foundation plinth + doorstep slabs (rounded worn stone).
    kBlock(k, 'stone', 0, 7, 0, 310, 14, 226, '#9c9582', { chamfer: 4.4, jitter: 0.28, seed: 1, topHex: '#b8ad93', botHex: '#7b7464' });
    kBlock(k, 'stone', 0, 4, 110, 84, 8, 34, '#b6ac94', { chamfer: 2.6, jitter: 0.2, seed: 2, topHex: '#cfc3a6' });
    kBlock(k, 'stone', 0, 12, 100, 66, 8, 26, '#c9bfa5', { chamfer: 2.6, jitter: 0.2, seed: 3, topHex: '#e0d5b9' });

    if (!ruined) {
      // Plaster wall body.
      kBlock(k, 'plaster', 0, 90, 0, 270, 140, 180, wallCol, { chamfer: 5.5, jitter: 0.26, seed: 4, topHex: colScaleHex(wallCol, 1.04), botHex: colScaleHex(wallCol, 0.86), frontHex: colScaleHex(wallCol, 1.01) });
    } else {
      // Ruined cottage: three wall sides remain, the right side crumbled low.
      kBlock(k, 'plaster', -132, 88, 0, 12, 130, 180, wallCol, { chamfer: 4, jitter: 0.3, seed: 4, topHex: colScaleHex(wallCol, 1.02) });
      kBlock(k, 'plaster', 0, 88, 84, 270, 130, 12, wallCol, { chamfer: 4, jitter: 0.3, seed: 5, topHex: colScaleHex(wallCol, 1.02) });
      kBlock(k, 'plaster', 0, 88, -84, 270, 130, 12, wallCol, { chamfer: 4, jitter: 0.3, seed: 6, topHex: colScaleHex(wallCol, 1.02) });
      kBlock(k, 'plaster', 132, 56, 0, 12, 68, 180, wallCol, { chamfer: 4, jitter: 0.34, seed: 7, topHex: colScaleHex(wallCol, 1.03) });
      // Broken plaster chunks and fallen masonry.
      kBlock(k, 'plaster', 132, 70, 20, 30, 26, 30, '#c9bb9a', { chamfer: 6, jitter: 0.4, rx: 0.3, ry: 0.2, rz: 0.4, seed: 8, topHex: '#ddd0b0' });
      kBlock(k, 'plaster', 136, 16, -44, 80, 16, 90, '#d9cba8', { chamfer: 4, jitter: 0.32, rx: 0.2, ry: 0.4, rz: 0.1, seed: 9 });
      kRock(k, 'stone', 142, 11, 24, 18, 10, 15, '#b8ad96', 10, { rotX: 0.2, rotY: 0.5, rotZ: 0.1 });
      kRock(k, 'stone', 146, 8, 44, 12, 7, 10, '#a89d85', 11, { rotX: 0.3, rotY: 0.8, rotZ: 0.2 });
      kRock(k, 'stone', 140, 9, -22, 14, 8, 12, '#b0a58e', 12, { rotX: 0.1, rotY: 0.4, rotZ: 0.2 });
    }

    // Timber sill beam, eaves plate and rounded corner posts.
    kBlock(k, 'timber', 0, 24, 0, 278, 14, 188, TIMBER_DARK, { chamfer: 3.4, jitter: 0.2, seed: 13, topHex: colScaleHex(TIMBER_DARK, 1.14) });
    kBlock(k, 'timber', 0, 158, 0, 282, 12, 190, TIMBER_MID, { chamfer: 3, jitter: 0.2, seed: 14, topHex: colScaleHex(TIMBER_MID, 1.12) });
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        kPost(k, 'timber', sx * 132, 22, sz * 88, sx * 132, 162, sz * 88, 8.6, 7.8, TIMBER_DARK, { sides: 5, ridges: 1, ridgeAmp: 0.035, seed: 16 + sx * 2 + sz, hi: TIMBER_MID, lo: '#5b3a1c' });
        kKnob(k, 'timber', sx * 132, 162, sz * 88, 7.6, TIMBER_MID, { seed: 20 + sx * 2 + sz, lump: 0.14 });
      }
    }
    // Slanted front braces framing the door.
    for (let side = -1; side <= 1; side += 2) {
      kPost(k, 'timber', side * 36, 148, 92.4, side * 60, 66, 92.4, 4.2, 4.2, TIMBER_DARK, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 26 + side });
    }
    // Side wall timber studs and horizontal rail.
    for (let side = -1; side <= 1; side += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        kPost(k, 'timber', side * 137.2, 26, sz * 45, side * 137.2, 156, sz * 45, 4.4, 4.0, TIMBER_MID, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 30 + side + sz });
      }
    }

    // Front door (oak, iron straps and a golden ring handle).
    kDoorFront(k, 0, 76, 90, {
      w: 52, h: 94, doorHex: ruined ? '#6f4a26' : '#8a5a30', jambHex: '#6a4222', lintelHex: '#6a4222',
      strapHex: '#52493c', handleHex: '#ffd166', plankHex: '#5b3c1f', ruined: ruined, seed: 37
    });

    // Front windows: warm amber glass, dark timber frames, mullions and shutters.
    for (let side = -1; side <= 1; side += 2) {
      const wx = side * 88;
      kWindowFront(k, {
        x: wx, y: 98, z: 90, w: 44, h: 46,
        glass: glassCol, glassHi: glassHi, glassLo: glassLo,
        frame: '#6a4222', sill: '#8a5a30',
        shutters: !ruined, shutter: shutterCol, seed: 41 + side
      });
    }
    // Side windows on the east and west walls (visible from the 3/4 camera).
    for (let side = -1; side <= 1; side += 2) {
      kWindowX(k, side * 135, 96, 0, side, 44, 44, {
        glass: glassCol, glassHi: glassHi, glassLo: glassLo,
        frame: '#6a4222', sill: '#8a5a30', seed: 45 + side
      });
    }

    // Pitched roof: layered thatch straw or slate tiles with eaves, ridge log and overhang.
    if (!ruined) {
      kRoofX(k, {
        x0: -162, x1: 162, ridgeZ: 0, ridgeY: 272, eaveY: 160, eaveSpan: 104,
        tile: roofTile, top: roofTop, mid: roofMid, low: roofLow, ridge: ridgeCol, eave: eaveCol,
        courses: 4, thatchFringe: roofTile === 'thatch', lift: 1.7, seed: 51, sides: [1, -1]
      });
    } else {
      // The right-hand bay still carries a patch of thatch on the front slope.
      kRoofX(k, {
        x0: -30, x1: 162, ridgeZ: 0, ridgeY: 272, eaveY: 160, eaveSpan: 104,
        tile: 'thatch', top: roofTop, mid: roofMid, low: roofLow, ridge: ridgeCol, eave: eaveCol,
        courses: 3, thatchFringe: true, lift: 1.6, seed: 53, sides: [1]
      });
      // Partial surviving patch on the back slope over the right bay.
      const d = 112, es = 104;
      const z0 = 0, z1 = -es;
      const y0 = 272, y1 = 160;
      for (let c = 0; c < 2; c++) {
        const t0 = c / 3, t1 = (c + 1) / 3;
        const za = z0 + z1 * t0, zb = z0 + z1 * t1;
        const ya = y0 + (y1 - y0) * t0, yb = y0 + (y1 - y0) * t1;
        const col = c === 0 ? roofTop : roofMid;
        kQuad(k.bucket('thatch'), [56, ya + 2, za], [162, ya + 2, za], [162, yb + 2, zb], [56, yb + 2, zb],
          colLin(col), colLin(col), colMix(colLin(col), colLin(roofLow), 0.4), colMix(colLin(col), colLin(roofLow), 0.4),
          [0, es, -d], k.uvOffU, k.uvOffV);
        kQuad(k.bucket('thatch'), [56, yb + 2, zb], [162, yb + 2, zb], [162, yb - 1.4, zb], [56, yb - 1.4, zb],
          colScale(colLin(col), 0.9), colScale(colLin(col), 0.9), colLin('#7d5e24'), colLin('#7d5e24'),
          [0, 0, -1], k.uvOffU, k.uvOffV);
      }
      // Exposed roof rafters and ridge beam over the open left bay.
      for (let r = 0; r < 4; r++) {
        const rx = -30 - r * 34;
        kPost(k, 'timber', rx, 270, 0, rx, 168, 104, 3.8, 3.2, TIMBER_DARK, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 61 + r });
        kPost(k, 'timber', rx, 270, 0, rx, 168, -104, 3.8, 3.2, TIMBER_MID, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 63 + r });
      }
      kPost(k, 'timber', -30, 270, 82, -30, 270, -82, 5.2, 4.6, TIMBER_DARK, { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 67 });
      kBlock(k, 'timber', -90, 246, 60, 9, 9, 110, TIMBER_DARK, { chamfer: 2.2, rx: 0.4, ry: 0.3, rz: 0.5, seed: 69, topHex: colScaleHex(TIMBER_DARK, 1.12) });
      // Fallen roof chunks beside the cottage.
      kBlock(k, 'thatch', -128, 30, 92, 26, 10, 34, roofLow, { chamfer: 3.2, rx: 0.3, ry: 0.4, rz: 0.2, seed: 71 });
      kBlock(k, 'thatch', -92, 20, 104, 18, 8, 30, roofMid, { chamfer: 2.8, rx: 0.2, ry: 0.6, rz: 0.3, seed: 72 });
      kBlock(k, 'stone', -112, 12, 96, 22, 12, 18, '#c0b49a', { chamfer: 3, rx: 0.3, ry: 0.4, rz: 0.2, seed: 73 });
    }

    // Gable ends (plaster triangles with timber trim and an attic window).
    for (let side = -1; side <= 1; side += 2) {
      if (ruined && side < 0) continue;
      kGableX(k, 'plaster', side * 150, side, 160, 272, 90, 10, wallCol, { seed: 77 + side });
      const gxF = side * 155;
      kBlock(k, 'timber', side * 154.2, 205, 0, 7.6, 80, 13, TIMBER_DARK, { chamfer: 2.2, seed: 79 + side, topHex: colScaleHex(TIMBER_DARK, 1.1) });
      kWindowX(k, gxF, 216, 0, side, 28, 26, {
        glass: glassCol, glassHi: glassHi, glassLo: glassLo, frame: '#6a4222', sill: '#8a5a30', seed: 81 + side
      });
    }

    // Stone chimney on the front slope (weathered courses and cap with a golden weathervane).
    if (ruined) {
      kBlock(k, 'stone', 96, 200, 44, 50, 110, 50, '#b7b0a2', { chamfer: 5, jitter: 0.26, seed: 85, topHex: '#cdc5b4' });
      kBlock(k, 'stone', 96, 262, 44, 46, 40, 46, '#c3bcad', { chamfer: 4.6, jitter: 0.24, seed: 86, topHex: '#d8d0bf' });
    } else {
      kBlock(k, 'stone', 96, 218, 44, 52, 34, 52, '#b7b0a2', { chamfer: 5, jitter: 0.26, seed: 85, topHex: '#cdc5b4' });
      kBlock(k, 'stone', 96, 250, 44, 46, 38, 46, '#c3bcad', { chamfer: 4.6, jitter: 0.24, seed: 86, topHex: '#d8d0bf' });
    }
    kBlock(k, 'stone', 96, 280, 44, 40, 36, 40, '#a8a195', { chamfer: 4.2, jitter: 0.24, seed: 87, topHex: '#bcb5a6' });
    kBlock(k, 'stone', 96, 300, 44, 56, 10, 56, '#8f897d', { chamfer: 3.4, jitter: 0.22, seed: 88, topHex: '#a39d90' });
    kBlock(k, 'stone', 96, 305, 44, 46, 6, 46, '#6f6a5f', { chamfer: 2.4, jitter: 0.18, seed: 89, topHex: '#8a8478' });
    kPost(k, 'metal', 96, 305, 44, 96, 316, 44, 2.2, 1.6, '#7d6a3e', { sides: 4, ridgeAmp: 0, seed: 91 });
    kKnob(k, 'metal', 96, 314, 44, 4.2, '#ffd166', { seed: 92, lump: 0.1 });
    kBlock(k, 'metal', 96, 309, 44, 26, 3.4, 3.4, '#e0b84e', { chamfer: 1, ry: 0.6, rz: 0.35, seed: 93, jitter: 0.1 });

    // Moss and ivy touches, plus flowers at the doorstep.
    kMoss(k, -142, 16, 80, 24, 4.4, 22, 101);
    kMoss(k, 108, 26, 96, 18, 3.6, 12, 102);
    kMoss(k, -70, 20, 102, 14, 3, 10, 103);
    if (!ruined) {
      kMoss(k, 110, 252, 60, 20, 4.2, 20, 104);
      kMoss(k, -50, 168, 96, 16, 3.4, 9, 105);
    } else {
      kMoss(k, 96, 224, 60, 15, 3.4, 14, 104);
      kMoss(k, 128, 62, 84, 10, 3, 8, 105);
    }
    kIvy(k, -128, 276, 92.4, 62, 0.25, 111, 9);
    kIvy(k, -116, 258, 92.4, 40, -0.2, 112, 8);
    kIvy(k, 128, 270, 92.4, 44, 0.3, 113, 8);
    kTuft(k, -138, 18, 86, 1.2, 16, 115);
    kTuft(k, 122, 20, 90, 2.4, 14, 116);
    kTuft(k, 132, 18, 96, 0.6, 15, 117);
    // Flowers: green stems with soft petal blobs.
    kPost(k, 'foliage', -44, 24, 112, -44, 38, 112, 1.6, 1.2, '#5d8a3a', { sides: 4, ridgeAmp: 0.03, seed: 121 });
    kKnob(k, 'paint', -44, 43, 112, 5.6, '#e9a8b8', { seed: 122, lump: 0.42, segW: 5, segH: 3 });
    kKnob(k, 'paint', -44, 47, 112, 2.8, '#fff2b0', { seed: 123, lump: 0.2 });
    kPost(k, 'foliage', 46, 24, 112, 46, 36, 112, 1.6, 1.2, '#5d8a3a', { sides: 4, ridgeAmp: 0.03, seed: 125 });
    kKnob(k, 'paint', 46, 40, 112, 5, '#ffd166', { seed: 126, lump: 0.42, segW: 5, segH: 3 });
    kKnob(k, 'paint', 46, 44, 112, 2.4, '#fff6cc', { seed: 127, lump: 0.2 });
    return k.build();
  }

  // ---- town buildings ------------------------------------------------------
  // All town buildings are centered on their local origin, face +Z (the cobbled
  // square) and match the collision footprints declared in RS.TOWN.footprints.

  // Two-storey timber-framed inn/tavern: stone base course, cream plaster,
  // jetty beam, red-brown or blue-teal slate roof, warm windows, oak door, a
  // chimney and a bracketed hanging sign (golden saw blade or silver fish).
  function buildTavern(variant) {
    const fish = variant === 'fish';
    const k = new ArchKit('plaster', fish ? 331 : 333);
    const wallCol = fish ? '#f3ebd9' : '#f5e6c0';
    const roofTop = fish ? '#6f9fc0' : '#c25a40';
    const roofMid = fish ? '#5a88aa' : '#ad4c36';
    const roofLow = fish ? '#4a7596' : '#943e2b';
    const ridgeCol = fish ? '#3f6484' : '#7c3222';
    const eaveCol = fish ? '#365575' : '#7a3a2a';
    const accent = fish ? '#5fc4e8' : '#e9a23b';
    const shutterCol = fish ? '#5f9bb8' : '#7da060';
    const timber = TIMBER_DARK, timberB = TIMBER_MID, timberL = TIMBER_LIGHT;

    // Foundation plinth, stone base course and doorstep slabs.
    kBlock(k, 'stone', 0, 8, 0, 320, 16, 248, '#9c9582', { chamfer: 4.6, jitter: 0.28, seed: 1, topHex: '#b8ad93', botHex: '#7b7464' });
    kBlock(k, 'stone', 0, 16, 0, 296, 12, 232, '#b6ac94', { chamfer: 4, jitter: 0.24, seed: 2, topHex: '#cfc3a6' });
    kBlock(k, 'stone', 0, 4, 114, 96, 8, 36, '#b6ac94', { chamfer: 2.6, jitter: 0.2, seed: 3, topHex: '#cfc3a6' });
    kBlock(k, 'stone', 0, 12, 106, 74, 8, 26, '#c9bfa5', { chamfer: 2.6, jitter: 0.2, seed: 4, topHex: '#e0d5b9' });

    // Stone ground-floor band and cream plaster ground floor.
    kBlock(k, 'stone', 0, 37, 0, 296, 46, 212, '#c3b494', { chamfer: 5, jitter: 0.3, seed: 6, topHex: '#dbcdb0', botHex: '#9c8e72' });
    kBlock(k, 'plaster', 0, 103, 0, 288, 90, 208, wallCol, { chamfer: 5, jitter: 0.26, seed: 7, topHex: colScaleHex(wallCol, 1.04), frontHex: colScaleHex(wallCol, 1.01) });
    // Timber sill beam, jetty ledge beam and upper-storey plaster.
    kBlock(k, 'timber', 0, 149, 0, 296, 12, 214, timber, { chamfer: 3.4, jitter: 0.2, seed: 8, topHex: colScaleHex(timber, 1.14) });
    kBlock(k, 'timber', 0, 157, 0, 302, 10, 220, timberL, { chamfer: 3.2, jitter: 0.2, seed: 9, topHex: colScaleHex(timberL, 1.1) });
    kBlock(k, 'plaster', 0, 207, 0, 276, 96, 198, wallCol, { chamfer: 5, jitter: 0.26, seed: 10, topHex: colScaleHex(wallCol, 1.04), frontHex: colScaleHex(wallCol, 1.01) });
    kBlock(k, 'timber', 0, 257, 0, 282, 12, 202, timberB, { chamfer: 3.4, jitter: 0.2, seed: 11, topHex: colScaleHex(timberB, 1.1) });

    // Rounded timber corner posts and half-timbered studs/braces on the front.
    for (let sx = -1; sx <= 1; sx += 2) {
      kPost(k, 'timber', sx * 138, 20, 100, sx * 138, 160, 100, 8, 7.4, timber, { sides: 5, ridges: 1, ridgeAmp: 0.035, seed: 15 + sx, hi: timberB, lo: '#5b3a1c' });
      kPost(k, 'timber', sx * 130, 158, 100, sx * 130, 256, 100, 7.4, 6.6, timber, { sides: 5, ridges: 1, ridgeAmp: 0.035, seed: 17 + sx, hi: timberB, lo: '#5b3a1c' });
      kKnob(k, 'timber', sx * 130, 256, 100, 6.4, timberB, { seed: 19 + sx, lump: 0.14 });
      // Back corner posts complete the silhouette.
      kPost(k, 'timber', sx * 138, 20, -100, sx * 138, 160, -100, 8, 7.4, timber, { sides: 5, ridges: 1, ridgeAmp: 0.035, seed: 21 + sx, hi: timberB, lo: '#5b3a1c' });
      kPost(k, 'timber', sx * 130, 158, -100, sx * 130, 256, -100, 7.4, 6.6, timber, { sides: 5, ridges: 1, ridgeAmp: 0.035, seed: 23 + sx, hi: timberB, lo: '#5b3a1c' });
    }
    kPost(k, 'timber', -38, 164, 101.2, -86, 254, 101.2, 4.4, 4.4, timber, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 25 });
    kPost(k, 'timber', 38, 164, 101.2, 86, 254, 101.2, 4.4, 4.4, timber, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 26 });
    kPost(k, 'timber', 0, 160, 101.2, 0, 254, 101.2, 4.6, 4.4, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 27 });
    kPost(k, 'timber', -96, 162, 101.2, -96, 254, 101.2, 4.2, 4.0, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 28 });
    kPost(k, 'timber', 96, 162, 101.2, 96, 254, 101.2, 4.2, 4.0, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 29 });
    // Side-wall studs and rails.
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        kPost(k, 'timber', sx * 144.4, 28, sz * 46, sx * 144.4, 152, sz * 46, 4.4, 4.0, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 31 + sx + sz });
      }
      kPost(k, 'timber', sx * 141, 160, 0, sx * 141, 254, 0, 4.4, 4.0, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 35 + sx });
    }

    // Pitched slate roof: layered courses, ridge log, eaves and overhang.
    kRoofX(k, {
      x0: -164, x1: 164, ridgeZ: 0, ridgeY: 392, eaveY: 262, eaveSpan: 124,
      tile: 'slate', top: roofTop, mid: roofMid, low: roofLow, ridge: ridgeCol, eave: eaveCol,
      courses: 4, lift: 1.8, seed: 37, sides: [1, -1]
    });
    // Gable ends: plaster triangles with timber trim and attic windows.
    for (let side = -1; side <= 1; side += 2) {
      kGableX(k, 'plaster', side * 162, side, 255, 392, 99, 10, wallCol, { seed: 77 + side });
      kPost(k, 'timber', side * 166.6, 160, 0, side * 166.6, 388, 0, 4.6, 3.4, timber, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 79 + side, hi: timberB });
      kKnob(k, 'timber', side * 166.6, 388, 0, 4.6, timberB, { seed: 81 + side, lump: 0.12 });
      kWindowX(k, side * 167, 300, 0, side, 30, 32, {
        glass: '#ffe8a8', glassHi: '#fff9cc', glassLo: '#eeb95e', frame: '#6a4222', sill: '#8a5a30', seed: 83 + side
      });
    }

    // Oak front door with timber jambs, lintel, iron straps and golden handle.
    kDoorFront(k, 0, 67, 106, {
      w: 56, h: 96, doorHex: '#7c4a26', jambHex: '#6a4222', lintelHex: '#6a4222',
      strapHex: '#52493c', handleHex: '#ffd166', plankHex: '#5b3c1f', seed: 39
    });

    // Ground-floor windows (warm amber glass, timber frames, mullions, shutters).
    for (let side = -1; side <= 1; side += 2) {
      kWindowFront(k, {
        x: side * 88, y: 94, z: 106, w: 46, h: 48,
        glass: '#ffdf95', glassHi: '#fff4b8', glassLo: '#e8a94e',
        frame: '#6a4222', sill: '#8a5a30', shutters: true, shutter: shutterCol, seed: 41 + side
      });
    }
    // Upper-storey windows.
    for (let side = -1; side <= 1; side += 2) {
      kWindowFront(k, {
        x: side * 84, y: 208, z: 99, w: 44, h: 38,
        glass: '#ffe8a8', glassHi: '#fff9cc', glassLo: '#eeb95e',
        frame: '#6a4222', sill: '#8a5a30', seed: 45 + side
      });
    }
    // Side windows on both walls.
    for (let side = -1; side <= 1; side += 2) {
      kWindowX(k, side * 144, 94, 0, side, 44, 46, {
        glass: '#ffdf95', glassHi: '#fff4b8', glassLo: '#e8a94e', frame: '#6a4222', sill: '#8a5a30', seed: 51 + side
      });
      kWindowX(k, side * 138, 208, 0, side, 38, 36, {
        glass: '#ffe8a8', glassHi: '#fff9cc', glassLo: '#eeb95e', frame: '#6a4222', sill: '#8a5a30', seed: 53 + side
      });
    }

    // Chimney on the front roof slope (stone stack with cap and golden finial).
    kBlock(k, 'stone', 104, 330, 48, 56, 70, 56, '#b7b0a2', { chamfer: 5, jitter: 0.26, seed: 71, topHex: '#cdc5b4' });
    kBlock(k, 'stone', 104, 382, 48, 48, 44, 48, '#c3bcad', { chamfer: 4.6, jitter: 0.24, seed: 72, topHex: '#d8d0bf' });
    kBlock(k, 'stone', 104, 408, 48, 58, 10, 58, '#8f897d', { chamfer: 3.4, jitter: 0.22, seed: 73, topHex: '#a39d90' });
    kBlock(k, 'stone', 104, 413, 48, 48, 6, 48, '#6f6a5f', { chamfer: 2.4, jitter: 0.18, seed: 74, topHex: '#8a8478' });
    kPost(k, 'metal', 104, 413, 48, 104, 434, 48, 2.6, 2.0, '#6f5632', { sides: 4, ridgeAmp: 0, seed: 75 });
    kKnob(k, 'metal', 104, 432, 48, 4.4, '#ffd166', { seed: 76 });
    kBlock(k, 'metal', 112, 444, 48, 22, 10, 3, accent, { chamfer: 1, rz: 0.15, seed: 77, jitter: 0.1 });

    // Bracketed hanging tavern sign (golden saw blade for Lumber, silver fish for Stilt).
    kPost(k, 'timber', -116, 250, 110, -116, 238, 166, 4.2, 4.2, timber, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 81 });
    kPost(k, 'timber', -116, 240, 110, -116, 240, 166, 3.6, 3.2, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 82 });
    kPost(k, 'metal', -116, 236, 166, -116, 228, 166, 2.2, 2.0, '#52493c', { sides: 4, ridgeAmp: 0, seed: 83 });
    kBlock(k, 'plaster', -116, 204, 166, 78, 54, 5, '#f7ecd0', { chamfer: 2.4, seed: 84, jitter: 0.12, topHex: '#fff6dc', frontHex: '#fdf3da' });
    kBlock(k, 'timber', -116, 233, 166.5, 84, 6, 6, timber, { chamfer: 2.2, seed: 85, topHex: colScaleHex(timber, 1.14) });
    kBlock(k, 'timber', -116, 175, 166.5, 84, 6, 6, timber, { chamfer: 2.2, seed: 86, topHex: colScaleHex(timber, 1.14) });
    kBlock(k, 'timber', -155, 204, 166.5, 6, 64, 6, timber, { chamfer: 1.8, seed: 87 });
    kBlock(k, 'timber', -77, 204, 166.5, 6, 64, 6, timber, { chamfer: 1.8, seed: 88 });
    if (fish) {
      // Painted silver fish on the board.
      kKnob(k, 'paint', -114, 206, 170, 17, '#5fc4e8', { ry: 10, rz: 4, lump: 0.22, seed: 91, segW: 6, segH: 4 });
      kBlock(k, 'paint', -90, 206, 170, 20, 26, 4, '#3f9ac4', { chamfer: 2.2, rz: 0.62, seed: 92, jitter: 0.12 });
      kKnob(k, 'paint', -116, 210, 170.8, 8, '#7fdcf4', { ry: 4.4, rz: 2.4, lump: 0.12, seed: 93 });
      kKnob(k, 'paint', -128, 209, 171, 3, '#2a2f36', { lump: 0.1, seed: 94 });
      kBlock(k, 'paint', -114, 187, 170, 46, 4, 3, '#3f86b8', { chamfer: 1, seed: 95, jitter: 0.1 });
      kBlock(k, 'paint', -104, 180, 170, 30, 4, 3, '#3f86b8', { chamfer: 1, seed: 96, jitter: 0.1 });
    } else {
      // Painted golden saw blade on the board.
      kBlock(k, 'paint', -114, 206, 170, 44, 16, 4, '#e9a23b', { chamfer: 2, rz: 0.28, seed: 91, jitter: 0.12, topHex: '#f0b25a' });
      kBlock(k, 'paint', -114, 206, 170.5, 38, 7, 4, '#ffd166', { chamfer: 1.6, rz: 0.28, seed: 92, jitter: 0.1 });
      kBlock(k, 'paint', -88, 192, 170, 16, 10, 4, '#a9792f', { chamfer: 1.6, rz: -0.5, seed: 93, jitter: 0.1 });
      kBlock(k, 'paint', -92, 216, 170, 22, 6, 4, '#7a4e28', { chamfer: 1.4, seed: 94, jitter: 0.1 });
      for (let t = -2; t <= 2; t++) {
        kBlock(k, 'paint', -116 + t * 7.2, 196 + t * 1.5, 170, 7, 8, 4, '#c9862c', { chamfer: 1.2, rz: 0.28, seed: 95 + t, jitter: 0.1 });
      }
      kKnob(k, 'paint', -142, 217, 171, 3, '#7a4e28', { lump: 0.1, seed: 96 });
    }
    // Door lantern on an iron bracket beside the doorway.
    kLantern(k, 54, 112, 112, 1.1, 97);

    // Moss, ivy and doorstep flowers; casks by the door.
    kMoss(k, -142, 18, 80, 24, 4.4, 22, 101);
    kMoss(k, 112, 352, 40, 20, 4.2, 20, 102);
    kMoss(k, 58, 24, 100, 14, 3, 12, 103);
    kIvy(k, -128, 286, 104, 54, 0.25, 111, 9);
    kIvy(k, 134, 276, 104, 40, -0.2, 112, 8);
    kTuft(k, -134, 20, 90, 1.2, 16, 115);
    kTuft(k, 132, 20, 92, 2.4, 14, 116);
    kPost(k, 'foliage', -50, 28, 116, -50, 42, 116, 1.6, 1.2, '#5d8a3a', { sides: 4, ridgeAmp: 0.03, seed: 121 });
    kKnob(k, 'paint', -50, 47, 116, 5.6, '#e9a8b8', { seed: 122, lump: 0.42, segW: 5, segH: 3 });
    kKnob(k, 'paint', -50, 51, 116, 2.8, '#fff2b0', { seed: 123, lump: 0.2 });
    kPost(k, 'foliage', 42, 26, 114, 42, 38, 114, 1.6, 1.2, '#5d8a3a', { sides: 4, ridgeAmp: 0.03, seed: 125 });
    kKnob(k, 'paint', 42, 43, 114, 5, '#ffd166', { seed: 126, lump: 0.42, segW: 5, segH: 3 });
    kKnob(k, 'paint', 42, 47, 114, 2.4, '#fff6cc', { seed: 127, lump: 0.2 });
    // Oak casks with iron hoops beside the doorway.
    kPost(k, 'timber', -138, 15, 114, -138, 47, 114, 15.5, 17.5, '#8a5a30', { sides: 8, ridges: 1, ridgeAmp: 0.06, bulge: 2.2, seed: 131, hi: '#a9793a', lo: '#6a4522' });
    kBlock(k, 'metal', -138, 23.5, 114, 34, 4.5, 34, '#52493c', { chamfer: 1.4, seed: 132, jitter: 0.1 });
    kBlock(k, 'metal', -138, 36.5, 114, 35, 4.5, 35, '#52493c', { chamfer: 1.4, seed: 133, jitter: 0.1 });
    kPost(k, 'timber', -117, 15, 120, -117, 43, 120, 13.5, 15, '#7a4e28', { sides: 8, ridges: 1, ridgeAmp: 0.06, bulge: 1.8, seed: 135, hi: '#966238', lo: '#5b3a1c' });
    kBlock(k, 'metal', -117, 29, 120, 30, 4, 30, '#52493c', { chamfer: 1.2, seed: 136, jitter: 0.1 });
    return k.build();
  }

  // Stone-and-timber smithy: stone forge hall with an open front bay, glowing
  // forge hearth and tall chimney, iron anvil on a stone block, tool rack and a
  // slate roof. The forge hearth sits at local (-82, 92) — the flame anchor in
  // world.js matches this position.
  function buildSmithy() {
    const k = new ArchKit('stone', 341);
    const stoneA = '#cbbd9d', stoneB = '#b9ab8a', stoneC = '#ded2b2';
    const slateTop = '#7b9bc8', slateMid = '#6585b4', slateLow = '#54739e', slateRidge = '#48628a';
    const timber = TIMBER_DARK, timberB = TIMBER_MID, timberL = TIMBER_LIGHT;

    // Foundation plinth and worn stone step.
    kBlock(k, 'stone', 0, 7, 0, 290, 14, 260, '#9c9582', { chamfer: 4.4, jitter: 0.28, seed: 1, topHex: '#b8ad93', botHex: '#7b7464' });
    kBlock(k, 'stone', 0, 15, 0, 270, 10, 240, '#b6ac94', { chamfer: 4, jitter: 0.24, seed: 2, topHex: '#cfc3a6' });
    kBlock(k, 'stone', 62, 4, 118, 88, 8, 32, '#b6ac94', { chamfer: 2.6, jitter: 0.2, seed: 3, topHex: '#cfc3a6' });

    // Stone forge hall at the back with a base course and rounded corner piers.
    kBlock(k, 'stone', 0, 90, -40, 270, 150, 170, stoneA, { chamfer: 6, jitter: 0.3, seed: 5, topHex: colScaleHex(stoneA, 1.04), botHex: colScaleHex(stoneA, 0.84) });
    kBlock(k, 'stone', 0, 40, -40, 274, 44, 174, stoneB, { chamfer: 5.5, jitter: 0.32, seed: 6, topHex: colScaleHex(stoneB, 1.06), botHex: colScaleHex(stoneB, 0.84) });
    for (let side = -1; side <= 1; side += 2) {
      kBlock(k, 'stone', side * 128, 98, 114, 36, 166, 36, stoneC, { chamfer: 8, jitter: 0.3, seed: 9 + side, topHex: '#f0e4c8', botHex: colScaleHex(stoneC, 0.8) });
      kBlock(k, 'stone', side * 128, 178, 114, 38, 12, 40, '#e8dcbd', { chamfer: 3.4, jitter: 0.22, seed: 11 + side, topHex: '#f7ecd0' });
    }
    // Brick courses on the forge-hall front wall (z = 45, course face z = 49).
    kCourseX(k, 'stone', -135, 135, 49, 32, 92, 8, STONE_PALETTE, { rows: 2, blockL: 50, chamfer: 3.4, seed: 13 });
    // Timber front lintel, centre post and lintel beam.
    kBlock(k, 'timber', 0, 170, 118, 290, 16, 24, timber, { chamfer: 5, jitter: 0.2, seed: 15, topHex: colScaleHex(timber, 1.16), botHex: colScaleHex(timber, 0.8) });
    kPost(k, 'timber', 8, 16, 118, 8, 168, 118, 8.4, 7.2, timber, { sides: 5, ridges: 1, ridgeAmp: 0.035, seed: 17, hi: timberB, lo: '#5b3a1c' });
    kBlock(k, 'timber', 8, 132, 118, 10, 10, 22, timberB, { chamfer: 2.4, seed: 18, topHex: colScaleHex(timberB, 1.1) });
    kBlock(k, 'timber', -96, 160, 120, 60, 10, 12, timberB, { chamfer: 2.6, seed: 19, topHex: colScaleHex(timberB, 1.1) });

    // Forge hearth (front-left bay): stone base, iron rim, glowing coal bed and
    // embers, with a chimney breast rising to the stack above the roof.
    kBlock(k, 'stone', -82, 24, 86, 88, 34, 68, '#8f8570', { chamfer: 6, jitter: 0.3, seed: 21, topHex: '#a79b84', botHex: '#6f6658' });
    kBlock(k, 'metal', -82, 42, 86, 74, 8, 56, '#5e5647', { chamfer: 2.4, jitter: 0.18, seed: 22, topHex: '#776f5f' });
    kBlock(k, 'paint', -82, 46, 86, 64, 6, 46, '#ff923a', { chamfer: 2, jitter: 0.12, seed: 23, topHex: '#ffe36a', botHex: '#e06a20' });
    kBlock(k, 'paint', -82, 50, 86, 40, 4, 28, '#ffe36a', { chamfer: 1.6, jitter: 0.1, seed: 24, topHex: '#fff3b0' });
    kRock(k, 'stone', -118, 24, 70, 7, 7, 7, '#c9c2ae', 25, { rotX: 0.3, rotY: 0.7, rotZ: 0.2 });
    kRock(k, 'stone', -52, 22, 72, 8, 8, 8, '#b7ac94', 26, { rotX: 0.2, rotY: 1.1, rotZ: 0.3 });
    kKnob(k, 'paint', -60, 54, 76, 6, '#ffb056', { lump: 0.42, seed: 27 });
    kKnob(k, 'paint', -96, 55, 82, 6, '#ffcf6a', { lump: 0.42, seed: 28 });
    kKnob(k, 'paint', -70, 55, 92, 5, '#ff923a', { lump: 0.42, seed: 29 });
    kBlock(k, 'stone', -82, 90, 50, 80, 146, 26, stoneB, { chamfer: 5, jitter: 0.28, seed: 31, topHex: colScaleHex(stoneB, 1.05) });
    kBlock(k, 'stone', -82, 168, 50, 86, 16, 30, '#e2d6b7', { chamfer: 3.6, jitter: 0.22, seed: 32, topHex: '#f0e4c8' });
    // Tall forge chimney stack through the roof (smoke-tinted cap).
    kBlock(k, 'stone', -82, 300, 46, 60, 74, 60, stoneB, { chamfer: 5, jitter: 0.26, seed: 33, topHex: colScaleHex(stoneB, 1.05) });
    kBlock(k, 'stone', -82, 360, 46, 54, 34, 54, stoneA, { chamfer: 4.6, jitter: 0.24, seed: 34, topHex: colScaleHex(stoneA, 1.05) });
    kBlock(k, 'stone', -82, 394, 46, 46, 30, 46, stoneB, { chamfer: 4.2, jitter: 0.24, seed: 35, topHex: colScaleHex(stoneB, 1.05) });
    kBlock(k, 'stone', -82, 418, 46, 66, 10, 66, '#8f897d', { chamfer: 3.4, jitter: 0.22, seed: 36, topHex: '#a39d90' });
    kBlock(k, 'stone', -82, 423, 46, 50, 6, 50, '#6f6a5f', { chamfer: 2.4, jitter: 0.18, seed: 37, topHex: '#8a8478' });

    // Anvil on a stone pedestal in the open working bay (front-right).
    kBlock(k, 'stone', 86, 20, 62, 48, 36, 48, '#c3b494', { chamfer: 6, jitter: 0.3, seed: 41, topHex: '#ded2b2', botHex: '#9c8e72' });
    kBlock(k, 'metal', 86, 45, 62, 40, 9, 24, '#4f5a66', { chamfer: 2.4, jitter: 0.16, seed: 42 });
    kBlock(k, 'metal', 86, 53, 62, 62, 15, 28, '#5c6a78', { chamfer: 3.4, jitter: 0.18, seed: 43, topHex: '#7b8b9c' });
    kBlock(k, 'metal', 118, 53, 62, 26, 10, 14, '#4f5a66', { chamfer: 2.2, rz: -0.22, seed: 44, jitter: 0.16 });
    kBlock(k, 'metal', 86, 62, 62, 72, 6, 24, '#8fa0b0', { chamfer: 1.8, jitter: 0.12, seed: 45, topHex: '#b7c6d2' });
    kBlock(k, 'paint', 86, 66, 62, 44, 4, 11, '#ffb45a', { chamfer: 1.4, jitter: 0.1, seed: 46, topHex: '#ffd98a' });
    kBlock(k, 'paint', 86, 68.4, 62, 30, 4, 8, '#ffe36a', { chamfer: 1.2, jitter: 0.1, seed: 47, topHex: '#fff3b0' });
    // Tool rack on the right pier front: hammer and tongs.
    kPost(k, 'timber', 134, 98, 133.4, 144, 134, 133.4, 3.6, 3.2, timber, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 49 });
    kBlock(k, 'metal', 151, 132, 134, 24, 12, 12, '#5c6a78', { chamfer: 2.4, rz: 0.42, seed: 50, jitter: 0.14, topHex: '#7b8b9c' });
    kPost(k, 'metal', 126, 96, 135, 121, 132, 135, 2.6, 2.4, '#3e444d', { sides: 4, ridgeAmp: 0, seed: 51 });
    kPost(k, 'metal', 119, 96, 135, 114, 132, 135, 2.6, 2.4, '#3e444d', { sides: 4, ridgeAmp: 0, seed: 52 });
    // Emblem plaque on the left pier: golden hammer.
    kBlock(k, 'timber', -128, 132, 134, 62, 40, 4.6, timberL, { chamfer: 1.8, jitter: 0.12, seed: 53, topHex: colScaleHex(timberL, 1.1) });
    kBlock(k, 'paint', -128, 136, 137, 24, 12, 3, '#ffd166', { chamfer: 1.2, jitter: 0.1, seed: 54, topHex: '#ffe9a0' });
    kBlock(k, 'paint', -128, 124, 137, 6, 24, 3, '#ffd166', { chamfer: 1.2, jitter: 0.1, seed: 55, topHex: '#ffe9a0' });
    kBlock(k, 'timber', -128, 154, 135.6, 66, 5, 4, timber, { chamfer: 1.4, seed: 56 });
    kBlock(k, 'timber', -128, 110, 135.6, 66, 5, 4, timber, { chamfer: 1.4, seed: 57 });

    // Pitched slate roof (ridge along X), ridge log, eaves and gables.
    kRoofX(k, {
      x0: -156, x1: 156, ridgeZ: 0, ridgeY: 300, eaveY: 190, eaveSpan: 130,
      tile: 'slate', top: slateTop, mid: slateMid, low: slateLow, ridge: slateRidge, eave: '#365575',
      courses: 4, lift: 1.7, seed: 61, sides: [1, -1]
    });
    for (let side = -1; side <= 1; side += 2) {
      kGableX(k, 'stone', side * 155, side, 165, 300, 85, 10, stoneA, { seed: 71 + side });
      kPost(k, 'timber', side * 159.4, 160, 0, side * 159.4, 286, 0, 4.6, 3.6, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 73 + side, hi: colScaleHex(timberB, 1.1) });
      kWindowX(k, side * 160, 240, 0, side, 24, 24, {
        glass: '#ffdf95', glassHi: '#fff4b8', glassLo: '#e8a94e', frame: '#6a4222', sill: '#8a5a30', seed: 75 + side
      });
    }
    // Side windows of the forge hall and a back window.
    for (let side = -1; side <= 1; side += 2) {
      kWindowX(k, side * 135, 96, -58, side, 38, 40, {
        glass: '#ffdf95', glassHi: '#fff4b8', glassLo: '#e8a94e', frame: '#6a4222', sill: '#8a5a30', seed: 81 + side
      });
    }
    kWindowBack(k, 0, 96, -125, 44, 36, {
      glass: '#ffdf95', glassHi: '#fff4b8', glassLo: '#e8a94e', frame: '#6a4222', sill: '#8a5a30', seed: 83
    });

    // Moss, ivy and flowers at the forge doorstep.
    kMoss(k, -130, 181, 100, 26, 4.4, 22, 91);
    kMoss(k, 60, 18, 118, 20, 3.4, 16, 92);
    kMoss(k, 10, 172, 120, 16, 3.4, 12, 93);
    kIvy(k, -128, 180, 134.4, 52, 0.25, 94, 9);
    kTuft(k, -142, 19, 112, 1.2, 16, 95);
    kTuft(k, 118, 19, 124, 2.4, 14, 96);
    kPost(k, 'foliage', 30, 26, 124, 30, 40, 124, 1.6, 1.2, '#5d8a3a', { sides: 4, ridgeAmp: 0.03, seed: 97 });
    kKnob(k, 'paint', 30, 45, 124, 5.6, '#e9a8b8', { seed: 98, lump: 0.42, segW: 5, segH: 3 });
    kKnob(k, 'paint', 30, 49, 124, 2.8, '#fff2b0', { seed: 99, lump: 0.2 });
    return k.build();
  }

  // Stone guardhouse: coursed masonry keep with a flat crenellated roof, a
  // round corner turret with a slate spire and golden banner, oak door, shield
  // plaque, warm windows and door lanterns.
  function buildGuardhouse() {
    const k = new ArchKit('stone', 351);
    const stoneA = '#cbbd9d', stoneB = '#b9ab8a', stoneC = '#ded2b2';
    const slateTop = '#7b9bc8', slateMid = '#6585b4', slateLow = '#54739e', slateRidge = '#48628a';
    const timber = TIMBER_DARK, timberB = TIMBER_MID;

    // Foundation plinth, base band and doorstep slabs.
    kBlock(k, 'stone', 0, 7, 0, 300, 14, 236, '#9c9582', { chamfer: 4.4, jitter: 0.28, seed: 1, topHex: '#b8ad93', botHex: '#7b7464' });
    kBlock(k, 'stone', 0, 15, 0, 284, 10, 220, '#b6ac94', { chamfer: 4, jitter: 0.24, seed: 2, topHex: '#cfc3a6' });
    kBlock(k, 'stone', 0, 4, 108, 92, 8, 34, '#b6ac94', { chamfer: 2.6, jitter: 0.2, seed: 3, topHex: '#cfc3a6' });
    kBlock(k, 'stone', 0, 12, 100, 72, 8, 26, '#c9bfa5', { chamfer: 2.6, jitter: 0.2, seed: 4, topHex: '#e0d5b9' });

    // Stone keep body: base course, main walls and corner quoins.
    kBlock(k, 'stone', 0, 38, 0, 276, 44, 212, stoneB, { chamfer: 5.5, jitter: 0.3, seed: 5, topHex: colScaleHex(stoneB, 1.06), botHex: colScaleHex(stoneB, 0.84) });
    kBlock(k, 'stone', 0, 94, 0, 268, 124, 204, stoneA, { chamfer: 5.5, jitter: 0.3, seed: 6, topHex: colScaleHex(stoneA, 1.05), botHex: colScaleHex(stoneA, 0.84) });
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        kBlock(k, 'stone', sx * 130, 94, sz * 100, 22, 164, 22, stoneC, { chamfer: 5, jitter: 0.24, seed: 9 + sx * 2 + sz, topHex: '#f0e4c8', botHex: colScaleHex(stoneC, 0.8) });
      }
    }
    // Parapet band and flat roof deck.
    kBlock(k, 'stone', 0, 172, 0, 284, 22, 220, stoneC, { chamfer: 5, jitter: 0.26, seed: 11, topHex: '#f0e4c8', botHex: colScaleHex(stoneC, 0.82) });
    kBlock(k, 'stone', 0, 186, 0, 250, 8, 186, '#9a937d', { chamfer: 3, jitter: 0.2, seed: 12, topHex: '#b0a88f' });
    // Crenellation merlons (front-right merlon sits under the turret).
    for (let m = -2; m <= 2; m++) {
      if (m !== 2) kBlock(k, 'stone', m * 52, 200, 104, 32, 28, 24, stoneC, { chamfer: 4.4, jitter: 0.26, seed: 14 + m, topHex: '#f5e9cd' });
      kBlock(k, 'stone', m * 52, 200, -104, 32, 28, 24, stoneC, { chamfer: 4.4, jitter: 0.26, seed: 15 + m, topHex: '#f5e9cd' });
    }
    for (let m = -1; m <= 1; m++) {
      kBlock(k, 'stone', 122, 200, m * 64, 24, 28, 32, stoneC, { chamfer: 4.4, jitter: 0.26, seed: 18 + m, topHex: '#f5e9cd' });
      kBlock(k, 'stone', -122, 200, m * 64, 24, 28, 32, stoneC, { chamfer: 4.4, jitter: 0.26, seed: 19 + m, topHex: '#f5e9cd' });
    }

    // Round corner turret (front-right) with slate spire, golden finial and banner.
    const tx = 104, tz = 66;
    kPost(k, 'stone', tx, 12, tz, tx, 30, tz, 48, 44, stoneB, { sides: 10, ridges: 2, ridgeAmp: 0.03, seed: 21, hi: colScaleHex(stoneB, 1.06), lo: colScaleHex(stoneB, 0.82) });
    kPost(k, 'stone', tx, 28, tz, tx, 162, tz, 44, 38, stoneA, { sides: 10, ridges: 2, ridgeAmp: 0.025, seed: 22, hi: colScaleHex(stoneA, 1.05), lo: colScaleHex(stoneA, 0.84) });
    kPost(k, 'stone', tx, 155, tz, tx, 165, tz, 42.5, 43.5, stoneC, { sides: 10, ridges: 1, ridgeAmp: 0.02, seed: 23 });
    kPost(k, 'stone', tx, 163, tz, tx, 178, tz, 42.5, 41.5, stoneC, { sides: 10, ridges: 1, ridgeAmp: 0.02, seed: 24, hi: '#f0e4c8' });
    kPost(k, 'stone', tx, 177, tz, tx, 188, tz, 40, 36, '#9a937d', { sides: 10, ridges: 1, ridgeAmp: 0.02, seed: 25 });
    kConeRoof(k, 'slate', tx, 189, tz, 44, 62, colScaleHex(slateTop, 1.1), slateMid, slateLow, '#5f7dab', { sides: 8, courses: 3, capR: 6 });
    kBlock(k, 'stone', tx, 132, tz + 38.6, 12, 44, 5, '#4f4637', { chamfer: 2, seed: 27, jitter: 0.1 });
    kKnob(k, 'metal', tx, 254, tz, 7, '#ffd166', { seed: 28, lump: 0.1 });
    kPost(k, 'metal', tx, 255, tz, tx, 330, tz, 3.2, 2.4, '#6f5632', { sides: 4, ridgeAmp: 0, seed: 29 });
    kPennant(k, tx + 1, 332, tz, '#ffd166', 31);
    kPost(k, 'metal', tx + 19, 332, tz + 0.6, tx + 19, 322, tz + 0.6, 2.2, 2.2, '#7c4a26', { sides: 4, ridgeAmp: 0, seed: 32 });
    kPost(k, 'metal', tx + 19, 332, tz + 0.6, tx + 9, 332, tz + 0.6, 2.2, 2.2, '#7c4a26', { sides: 4, ridgeAmp: 0, seed: 33 });

    // Oak front door with stone jambs, lintel and iron straps.
    kDoorFront(k, 0, 60, 102, {
      w: 56, h: 92, doorHex: '#7c4a26', jambHex: '#6a4222', lintelHex: '#6a4222',
      strapHex: '#52493c', handleHex: '#ffd166', plankHex: '#5b3c1f', seed: 41
    });
    for (let s = -1; s <= 1; s += 2) {
      kBlock(k, 'stone', s * 34.6, 64, 104, 14, 100, 14, stoneC, { chamfer: 3.4, jitter: 0.2, seed: 43 + s, topHex: '#f0e4c8' });
    }
    kBlock(k, 'stone', 0, 114, 104, 84, 13, 16, '#e2d6b7', { chamfer: 3, jitter: 0.2, seed: 47, topHex: '#f5e9cd' });
    // Golden shield plaque above the doorway.
    kShieldPlaque(k, 0, 148, 102, 1, '#ffd166', 44, 34, 49);
    // Front windows.
    for (let side = -1; side <= 1; side += 2) {
      kWindowFront(k, {
        x: side * 84, y: 126, z: 102, w: 42, h: 38,
        glass: '#ffe8a8', glassHi: '#fffbe0', glassLo: '#e8b85e',
        frame: '#6a4222', sill: '#8a5a30', seed: 51 + side
      });
    }
    // Door lanterns on iron brackets.
    for (let side = -1; side <= 1; side += 2) {
      kLantern(k, side * 58, 130, 104, 0.95, 55 + side);
    }
    // Side and back windows.
    for (let side = -1; side <= 1; side += 2) {
      kWindowX(k, side * 134, 96, -30, side, 36, 40, {
        glass: '#ffdf95', glassHi: '#fff4b8', glassLo: '#e8a94e', frame: '#6a4222', sill: '#8a5a30', seed: 61 + side
      });
    }
    kWindowBack(k, 0, 96, -102, 44, 36, {
      glass: '#ffdf95', glassHi: '#fff4b8', glassLo: '#e8a94e', frame: '#6a4222', sill: '#8a5a30', seed: 63
    });

    // Moss, ivy and doorstep flowers.
    kMoss(k, -132, 18, 80, 24, 4.4, 22, 91);
    kMoss(k, 110, 187, 60, 26, 4.6, 24, 92);
    kMoss(k, 70, 192, 104, 16, 3.4, 14, 93);
    kIvy(k, -122, 224, 104.6, 54, 0.25, 94, 9);
    kIvy(k, -104, 214, 104.6, 38, -0.2, 95, 8);
    kTuft(k, -136, 19, 86, 1.2, 16, 96);
    kTuft(k, 130, 19, 92, 2.4, 14, 97);
    kPost(k, 'foliage', -48, 26, 110, -48, 40, 110, 1.6, 1.2, '#5d8a3a', { sides: 4, ridgeAmp: 0.03, seed: 98 });
    kKnob(k, 'paint', -48, 45, 110, 5.6, '#e9a8b8', { seed: 99, lump: 0.42, segW: 5, segH: 3 });
    kKnob(k, 'paint', -48, 49, 110, 2.8, '#fff2b0', { seed: 100, lump: 0.2 });
    kPost(k, 'foliage', 40, 24, 108, 40, 36, 108, 1.6, 1.2, '#5d8a3a', { sides: 4, ridgeAmp: 0.03, seed: 102 });
    kKnob(k, 'paint', 40, 41, 108, 5, '#ffd166', { seed: 103, lump: 0.42, segW: 5, segH: 3 });
    kKnob(k, 'paint', 40, 45, 108, 2.4, '#fff6cc', { seed: 104, lump: 0.2 });
    return k.build();
  }

  // Stone chapel: coursed masonry nave with corner buttresses, a steep teal
  // slate roof, arched oak door, stained-glass windows, a bell-cote on the
  // ridge and a golden sun-disc finial.
  function buildChapel() {
    const k = new ArchKit('stone', 361);
    const stoneA = '#d3c6a4', stoneB = '#b9ab8a', stoneC = '#ded2b2';
    const roofTop = '#6f9fc0', roofMid = '#5a88aa', roofLow = '#4a7596', ridgeCol = '#3f6484';
    const timber = TIMBER_DARK, timberB = TIMBER_MID;

    // Foundation plinth, base band and arched stone step.
    kBlock(k, 'stone', 0, 7, 0, 292, 14, 272, '#9c9582', { chamfer: 4.4, jitter: 0.28, seed: 1, topHex: '#b8ad93', botHex: '#7b7464' });
    kBlock(k, 'stone', 0, 15, 0, 280, 10, 254, '#b6ac94', { chamfer: 4, jitter: 0.24, seed: 2, topHex: '#cfc3a6' });
    kBlock(k, 'stone', 0, 4, 126, 98, 8, 34, '#b6ac94', { chamfer: 2.6, jitter: 0.2, seed: 3, topHex: '#cfc3a6' });
    kBlock(k, 'stone', 0, 12, 118, 74, 8, 26, '#c9bfa5', { chamfer: 2.6, jitter: 0.2, seed: 4, topHex: '#e0d5b9' });

    // Stone nave walls, base course and corner buttresses.
    kBlock(k, 'stone', 0, 39, 0, 258, 42, 244, stoneB, { chamfer: 5.5, jitter: 0.3, seed: 5, topHex: colScaleHex(stoneB, 1.06), botHex: colScaleHex(stoneB, 0.84) });
    kBlock(k, 'stone', 0, 98, 0, 250, 140, 236, stoneA, { chamfer: 5.5, jitter: 0.3, seed: 6, topHex: colScaleHex(stoneA, 1.05), botHex: colScaleHex(stoneA, 0.84) });
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        kBlock(k, 'stone', sx * 120, 90, sz * 110, 26, 168, 30, stoneC, { chamfer: 5, jitter: 0.26, seed: 9 + sx * 2 + sz, topHex: '#f0e4c8', botHex: colScaleHex(stoneC, 0.82) });
        kBlock(k, 'stone', sx * 120, 176, sz * 110, 30, 12, 34, '#e8dcbd', { chamfer: 3.4, jitter: 0.2, seed: 13 + sx * 2 + sz, topHex: '#f7ecd0' });
      }
    }

    // Arched oak door with stone jambs, iron straps and golden handle.
    kDoorFront(k, 0, 64, 118, {
      w: 56, h: 98, doorHex: '#7a4a28', jambHex: '#6a4222', lintelHex: '#6a4222',
      strapHex: '#52493c', handleHex: '#ffd166', plankHex: '#5b3c1f', arched: true, seed: 17
    });
    for (let s = -1; s <= 1; s += 2) {
      kBlock(k, 'stone', s * 34.6, 66, 121.4, 12, 104, 14, stoneC, { chamfer: 3, jitter: 0.2, seed: 19 + s, topHex: '#f0e4c8' });
    }
    kBlock(k, 'timber', 0, 66, 124.8, 6, 38, 2, '#8a5a30', { chamfer: 1.4, seed: 21, jitter: 0.1 });

    // Stained-glass front windows (blue and amber panes) with stone arch heads.
    const glassCols = ['#7fb7ff', '#ffcf8a'];
    for (let side = -1; side <= 1; side += 2) {
      const wx = side * 66;
      const gc = glassCols[side > 0 ? 1 : 0];
      kWindowFront(k, {
        x: wx, y: 94, z: 118, w: 34, h: 68,
        glass: gc, glassHi: side > 0 ? '#fff5d8' : '#e0f2ff', glassLo: side > 0 ? '#d98a3c' : '#3f7fd0',
        frame: '#6a5a3a', sill: '#8a5a30', arched: true, seed: 25 + side
      });
      // Amber transom strip across the top of each stained pane.
      kQuad(k.bucket('paint'), [wx - 17, 119, 119.6], [wx + 17, 119, 119.6], [wx + 17, 126, 119.6], [wx - 17, 126, 119.6], linHex('#ffdf95'), linHex('#ffdf95'), linHex('#fff2c0'), linHex('#fff2c0'), [0, 0, 1], k.uvOffU, k.uvOffV);
    }
    // Rose window above the door: stone ring, blue-glass fan disc and cross mullions.
    kArch(k, 'stone', 0, 158, 118.8, 14, 20, 4, ['#d8ccb0', '#c6b998', '#b9ab8a', '#e3d7b8'], { a0: 0, a1: TAU, count: 10, segs: 1 });
    const mRose = k.bucket('paint');
    const rr = 14, nS = 10, czR = 119.6;
    for (let i = 0; i < nS; i++) {
      const a0 = i * TAU / nS, a1 = (i + 1) * TAU / nS;
      const t = 0.5 + 0.5 * Math.cos((a0 + a1) / 2);
      const rimC = colMix(linHex('#3f6fc0'), linHex('#8fb7e8'), t);
      const midC = colMix(linHex('#6fa0d8'), linHex('#c8e2f8'), t);
      kTri(mRose, [0, 158, czR + 0.3], [Math.cos(a0) * rr, 158 + Math.sin(a0) * rr, czR], [Math.cos(a1) * rr, 158 + Math.sin(a1) * rr, czR], linHex('#c8e2f8'), midC, rimC, [0, 0, 1], k.uvOffU, k.uvOffV);
    }
    kBlock(k, 'timber', 0, 158, 120.4, 4, 26, 2.6, '#6a5a3a', { chamfer: 1, seed: 31, jitter: 0.08 });
    kBlock(k, 'timber', 0, 158, 120.4, 26, 4, 2.6, '#6a5a3a', { chamfer: 1, seed: 32, jitter: 0.08 });
    // Side stained-glass windows.
    for (let side = -1; side <= 1; side += 2) {
      kWindowX(k, side * 125, 96, 0, side, 30, 68, {
        glass: side > 0 ? '#ffcf8a' : '#7fb7ff', glassHi: side > 0 ? '#fff5d8' : '#e0f2ff',
        glassLo: side > 0 ? '#d98a3c' : '#3f7fd0', frame: '#6a5a3a', sill: '#8a5a30', seed: 35 + side
      });
      kWindowX(k, side * 125, 96, -62, side, 26, 58, {
        glass: '#8fb7e8', glassHi: '#d8f0ff', glassLo: '#4a7fb0', frame: '#6a5a3a', sill: '#8a5a30', seed: 37 + side
      });
    }

    // Steep slate roof (ridge along X), ridge log, eaves and gables.
    kRoofX(k, {
      x0: -156, x1: 156, ridgeZ: 0, ridgeY: 380, eaveY: 174, eaveSpan: 136,
      tile: 'slate', top: roofTop, mid: roofMid, low: roofLow, ridge: ridgeCol, eave: '#365575',
      courses: 4, lift: 1.9, seed: 41, sides: [1, -1]
    });
    for (let side = -1; side <= 1; side += 2) {
      kGableX(k, 'stone', side * 155, side, 168, 380, 118, 10, stoneA, { seed: 51 + side });
      kPost(k, 'timber', side * 159.4, 160, 0, side * 159.4, 364, 0, 4.6, 3.4, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 53 + side, hi: colScaleHex(timberB, 1.1) });
      kWindowX(k, side * 160, 300, 0, side, 28, 30, {
        glass: '#ffcf8a', glassHi: '#fff5d8', glassLo: '#d98a3c', frame: '#6a5a3a', sill: '#8a5a30', seed: 55 + side
      });
    }

    // Bell-cote on the ridge: stone lantern tower, bell, slate spire and the
    // golden sun-disc finial with radiating rays.
    kBlock(k, 'stone', 0, 412, 0, 48, 80, 46, stoneB, { chamfer: 5, jitter: 0.28, seed: 61, topHex: colScaleHex(stoneB, 1.06) });
    kBlock(k, 'stone', 0, 440, 0, 42, 30, 38, stoneA, { chamfer: 4.2, jitter: 0.24, seed: 62, topHex: colScaleHex(stoneA, 1.06) });
    kBlock(k, 'stone', 0, 434, 20.6, 26, 32, 3.2, '#4f4637', { chamfer: 1.4, jitter: 0.12, seed: 63, topHex: '#5f5745' });
    kBlock(k, 'stone', 0, 434, -20.6, 26, 32, 3.2, '#4f4637', { chamfer: 1.4, jitter: 0.12, seed: 64, topHex: '#5f5745' });
    kKnob(k, 'paint', 0, 427, 22.4, 7, '#ffd166', { ry: 9, rz: 2.6, lump: 0.16, seed: 65 });
    kBlock(k, 'stone', 0, 458, 0, 54, 10, 50, stoneC, { chamfer: 3.2, jitter: 0.22, seed: 66, topHex: '#f0e4c8' });
    kConeRoof(k, 'slate', 0, 463, 0, 32, 80, colScaleHex(roofTop, 1.1), roofMid, roofLow, '#5f7dab', { sides: 8, courses: 3, capR: 5 });
    kPost(k, 'metal', 0, 540, 0, 0, 566, 0, 2.8, 2.4, '#6f5632', { sides: 4, ridgeAmp: 0, seed: 67 });
    kKnob(k, 'metal', 0, 550, 0, 7, '#ffd166', { seed: 68, lump: 0.1 });
    kKnob(k, 'paint', 0, 566, 0, 15, '#ffd166', { ry: 15, rz: 2.6, lump: 0.06, seed: 69, segW: 10, segH: 4 });
    kKnob(k, 'paint', 0, 566, 1.4, 10, '#fff2b0', { ry: 10, rz: 2.4, lump: 0.06, seed: 70, segW: 8, segH: 4 });
    for (let r = 0; r < 8; r++) {
      const a = r * Math.PI / 4;
      kBlock(k, 'paint', Math.sin(a) * 24, 566 + Math.cos(a) * 24, 0.6, 6, 22, 3, '#ffd166', { chamfer: 1.2, rz: -a, seed: 71 + r, jitter: 0.1, topHex: '#ffe9a0' });
    }

    // Moss, ivy and flowers at the chapel door.
    kMoss(k, -124, 20, 96, 28, 4.4, 24, 91);
    kMoss(k, 100, 18, -100, 24, 4.2, 20, 92);
    kMoss(k, 80, 170, 116, 20, 3.8, 16, 93);
    kIvy(k, -120, 172, 121.2, 56, 0.25, 94, 9);
    kIvy(k, -104, 164, 121.2, 38, -0.2, 95, 8);
    kTuft(k, -130, 19, 112, 1.2, 16, 96);
    kTuft(k, 112, 19, 114, 2.4, 14, 97);
    kPost(k, 'foliage', -48, 28, 124, -48, 42, 124, 1.6, 1.2, '#5d8a3a', { sides: 4, ridgeAmp: 0.03, seed: 98 });
    kKnob(k, 'paint', -48, 47, 124, 5.6, '#e9a8b8', { seed: 99, lump: 0.42, segW: 5, segH: 3 });
    kKnob(k, 'paint', -48, 51, 124, 2.8, '#fff2b0', { seed: 100, lump: 0.2 });
    kPost(k, 'foliage', 44, 26, 122, 44, 38, 122, 1.6, 1.2, '#5d8a3a', { sides: 4, ridgeAmp: 0.03, seed: 102 });
    kKnob(k, 'paint', 44, 43, 122, 5.4, '#ffd166', { seed: 103, lump: 0.42, segW: 5, segH: 3 });
    kKnob(k, 'paint', 44, 47, 122, 2.6, '#fff6cc', { seed: 104, lump: 0.2 });
    return k.build();
  }

  // Wooden market stall with a striped cloth awning, trestle counter and
  // colourful wares (produce, fish, cloth bolts or trade goods). Front faces +Z.
  function buildStall(variant) {
    const k = new ArchKit('timber', 371);
    const timber = TIMBER_DARK, timberB = TIMBER_MID, timberL = TIMBER_LIGHT;
    const colA = variant === 'fish' ? '#4fa6c8' : (variant === 'cloth' ? '#c9554a' : (variant === 'goods' ? '#e0a03c' : '#7fc45a'));
    const colB = variant === 'cloth' ? '#f2c96a' : '#f6ead0';
    const emblemCol = variant === 'fish' ? '#9fe3ff' : (variant === 'cloth' ? '#e0a03c' : (variant === 'goods' ? '#b8742a' : '#8fc45a'));

    // Stone footing slab.
    kBlock(k, 'stone', 0, 4, 0, 106, 8, 86, '#b6ac94', { chamfer: 3, jitter: 0.22, seed: 1, topHex: '#cfc3a6', botHex: '#847c68' });

    // Timber corner posts (taller front posts carry the awning) with rounded finials and braces.
    for (let sx = -1; sx <= 1; sx += 2) {
      kPost(k, 'timber', sx * 48, 4, 38, sx * 48, 122, 38, 6.4, 5.2, timber, { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 3 + sx });
      kKnob(k, 'timber', sx * 48, 126, 38, 4.2, colScaleHex(timber, 1.25), { seed: 5 + sx, lump: 0.16 });
      kPost(k, 'timber', sx * 48, 4, -38, sx * 48, 104, -38, 5.6, 4.6, timber, { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 7 + sx });
      kKnob(k, 'timber', sx * 48, 107, -38, 3.6, colScaleHex(timber, 1.25), { seed: 9 + sx, lump: 0.16 });
      kPost(k, 'timber', sx * 44, 56, -36, sx * 46, 104, -8, 3.4, 2.6, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 11 + sx });
    }

    // Counter: front panel, top boards and turned legs.
    kBlock(k, 'timber', 0, 26, 37, 102, 38, 8, timber, { chamfer: 2.6, jitter: 0.26, seed: 15, topHex: colScaleHex(timber, 1.12), frontHex: colScaleHex(timber, 0.94) });
    kBlock(k, 'timber', 0, 46.5, 20, 106, 7, 34, timberL, { chamfer: 2, jitter: 0.2, seed: 16, topHex: colScaleHex(timberL, 1.1) });
    kBlock(k, 'timber', 0, 41, 20, 104, 6, 34, timberB, { chamfer: 1.8, jitter: 0.18, seed: 17 });
    for (let sx = -1; sx <= 1; sx += 2) {
      kPost(k, 'timber', sx * 46, 4, 20, sx * 46, 43, 20, 4.4, 3.8, timber, { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 19 + sx });
    }
    kPost(k, 'timber', -43, 4, 38, -38, 26, 44, 3.6, 3, timber, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 21 });
    kPost(k, 'timber', 43, 4, 38, 38, 26, 44, 3.6, 3, timber, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 22 });

    // Back trestle shelf with angled brackets.
    kBlock(k, 'timber', 0, 86, -34, 100, 8, 22, timber, { chamfer: 2.2, jitter: 0.22, seed: 24, topHex: colScaleHex(timber, 1.1) });
    for (let sx = -1; sx <= 1; sx += 2) {
      kPost(k, 'timber', sx * 47, 76, -40, sx * 47, 88, -30, 3.4, 2.8, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 25 + sx });
    }

    // Striped cloth awning sloping down toward the back, with a scalloped valance.
    const awnRx = -0.267;
    for (let s = 0; s < 5; s++) {
      const cx = -44 + s * 22;
      const hex = s % 2 ? colB : colA;
      kBlock(k, 'cloth', cx, 113.2, 3, 21.2, 3.4, 88, hex, {
        chamfer: 1.2, rx: awnRx, seed: 31 + s, jitter: 0.16,
        topHex: colScaleHex(hex, 1.12), botHex: colScaleHex(hex, 0.86), sideHex: colScaleHex(hex, 0.9)
      });
    }
    kPost(k, 'timber', -56, 125.4, 46, 56, 125.4, 46, 3.8, 3.8, timber, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 37 });
    kKnob(k, 'timber', -57.5, 125.4, 46, 4.2, colScaleHex(timber, 1.25), { seed: 38 });
    kKnob(k, 'timber', 57.5, 125.4, 46, 4.2, colScaleHex(timber, 1.25), { seed: 39 });
    for (let s = 0; s < 5; s++) {
      const cx = -44 + s * 22;
      const hex = s % 2 ? colB : colA;
      kBlock(k, 'cloth', cx, 119.4, 46.8, 19, 9.4, 3.2, hex, { chamfer: 2.6, seed: 41 + s, jitter: 0.15, topHex: colScaleHex(hex, 1.14), botHex: colScaleHex(hex, 0.8) });
      kKnob(k, 'cloth', cx, 114.2, 46.8, 4.4, colScaleHex(hex, 0.88), { ry: 4, rz: 1.5, seed: 43 + s, lump: 0.22 });
    }
    kPost(k, 'timber', -55, 101.4, -39.5, 55, 101.4, -39.5, 3.4, 3.4, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 47 });
    kPost(k, 'timber', -15, 99.8, 44, 15, 99.8, 44, 2.6, 2.6, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 48 });

    // Hanging sign board on the front-left post.
    kPost(k, 'timber', -48, 114, 36, -48, 114, 52, 2.6, 2.2, timber, { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 51 });
    kBlock(k, 'plaster', -48, 92, 48.6, 34, 24, 4, '#f7ecd0', { chamfer: 2, seed: 52, jitter: 0.14, topHex: '#fff8e4', botHex: '#d8cdb0' });
    kBlock(k, 'timber', -48, 104.6, 48.6, 38, 4.4, 5, timber, { chamfer: 1.2, seed: 53 });
    kBlock(k, 'timber', -48, 79.4, 48.6, 38, 4.4, 5, timber, { chamfer: 1.2, seed: 54 });
    if (variant === 'fish') {
      kKnob(k, 'paint', -48, 92, 51.2, 9, emblemCol, { ry: 5, rz: 1.6, lump: 0.1, seed: 55 });
      kKnob(k, 'paint', -56.5, 92, 51.2, 4.4, emblemCol, { ry: 6.5, rz: 1.2, lump: 0.1, seed: 56 });
    } else if (variant === 'cloth') {
      for (let i = 0; i < 3; i++) {
        kBlock(k, 'paint', -54 + i * 6, 92, 51, 3.4, 13, 1.8, i === 1 ? emblemCol : '#c9554a', { chamfer: 0.9, seed: 57 + i });
      }
    } else {
      kKnob(k, 'paint', -48, 92, 51.2, 6.6, emblemCol, { ry: 6.6, rz: 1.7, lump: 0.2, seed: 59 });
    }

    // Wares displayed on the counter (top board is at y 50).
    if (variant === 'fish') {
      kBlock(k, 'timber', -26, 53.4, 18, 40, 6.8, 24, '#8a6a42', { chamfer: 2, seed: 61, topHex: '#b09462' });
      const fishCols = ['#7fb7d8', '#a8d8ee', '#5f9fc4'];
      for (let f = 0; f < 3; f++) {
        const fx = -4 + f * 15, fz = 12 + f * 5;
        kKnob(k, 'paint', fx, 56.6, fz, 7, fishCols[f], { ry: 4.4, rz: 2.6, lump: 0.1, seed: 63 + f });
        kKnob(k, 'paint', fx - 11, 56.4, fz, 4.6, fishCols[f], { ry: 5.6, rz: 1.6, lump: 0.1, seed: 66 + f });
        kKnob(k, 'paint', fx - 5, 58.4, fz + 2.4, 1.6, '#2a2f36', { lump: 0.04, seed: 69 + f });
      }
      kPost(k, 'timber', 36, 50, 16, 36, 62, 16, 7.6, 7, '#c9d8e2', { sides: 6, ridges: 0, ridgeAmp: 0, bulge: 0.5, seed: 71 });
      kKnob(k, 'paint', 36, 61.8, 16, 6.4, '#8fd7ee', { ry: 4.4, rz: 6.4, lump: 0.12, seed: 72 });
    } else if (variant === 'cloth') {
      kBlock(k, 'cloth', -28, 55.4, 18, 36, 10, 22, '#c9554a', { chamfer: 3, seed: 73, jitter: 0.16, topHex: '#e0766a' });
      kBlock(k, 'cloth', -6, 63, 20, 34, 10, 22, '#e0a03c', { chamfer: 3, seed: 74, jitter: 0.16, topHex: '#f6c46a' });
      kBlock(k, 'cloth', 16, 55, 16, 30, 10, 20, '#3f9ac4', { chamfer: 3, seed: 75, jitter: 0.16, topHex: '#62b8dc' });
      kBlock(k, 'cloth', 34, 55.4, 18, 30, 9, 18, '#7fb7d8', { chamfer: 3, rz: 0.1, seed: 76, jitter: 0.16 });
      kPost(k, 'cloth', 8, 62, 16, 8, 62, 42, 6.2, 6.2, '#e9a8b8', { sides: 7, ridges: 0, ridgeAmp: 0, bulge: 0.8, seed: 77 });
      kPost(k, 'cloth', -24, 60, 16, -24, 60, 40, 4.8, 4.8, '#f2c96a', { sides: 7, ridges: 0, ridgeAmp: 0, bulge: 0.7, seed: 78 });
    } else if (variant === 'goods') {
      kBlock(k, 'timber', -26, 56, 18, 38, 12, 26, '#b8874a', { chamfer: 2.4, seed: 79, topHex: '#d8a864' });
      kPost(k, 'timber', -40, 62, 20, -12, 66, 20, 1.8, 1.6, '#7a5a30', { sides: 4, ridgeAmp: 0.02, seed: 80 });
      kPost(k, 'paint', 6, 50, 16, 6, 63, 16, 6.4, 5.4, '#c9764a', { sides: 7, ridges: 0, ridgeAmp: 0, bulge: 2.2, seed: 81 });
      kKnob(k, 'paint', 6, 63.4, 16, 7.6, '#a85a36', { ry: 2.8, rz: 7.6, lump: 0.06, seed: 82 });
      kPost(k, 'paint', 20, 50, 24, 20, 60, 24, 5.4, 4.6, '#d9a06a', { sides: 7, ridges: 0, ridgeAmp: 0, bulge: 1.8, seed: 83 });
      kKnob(k, 'paint', 20, 61.4, 24, 5.4, '#b87a48', { ry: 2.4, rz: 5.4, lump: 0.06, seed: 84 });
      kBlock(k, 'paint', 36, 55, 12, 22, 10, 13, '#e2b56a', { chamfer: 2.6, ry: 0.2, seed: 85 });
      kPost(k, 'paint', -45, 50, 10, -45, 60, 10, 6.2, 5.2, '#c9b48a', { sides: 7, ridges: 0, ridgeAmp: 0, bulge: 1.8, seed: 86 });
      kKnob(k, 'paint', -45, 61.4, 10, 6.2, '#a8996f', { ry: 2.4, rz: 6.2, lump: 0.06, seed: 87 });
    } else {
      kBlock(k, 'timber', -30, 55.4, 18, 34, 10, 24, '#b8874a', { chamfer: 2.4, seed: 89, topHex: '#d8a864' });
      kKnob(k, 'paint', -4, 60.4, 15, 8.2, '#e9782e', { ry: 5.4, rz: 5.6, lump: 0.2, seed: 90 });
      kKnob(k, 'paint', 8, 58.6, 24, 7.4, '#f08a3a', { ry: 5.6, rz: 5.2, lump: 0.2, seed: 91 });
      kKnob(k, 'paint', 24, 57.6, 14, 6, '#d9463c', { ry: 5.6, rz: 5.4, lump: 0.12, seed: 92 });
      kKnob(k, 'paint', 36, 57.4, 24, 6, '#c93a34', { ry: 5.6, rz: 5.4, lump: 0.12, seed: 93 });
      kKnob(k, 'paint', 14, 60, 8, 7, '#8fc45a', { ry: 6.6, rz: 6.2, lump: 0.4, seed: 94 });
      kPost(k, 'foliage', 28, 50, 29, 24, 66, 32, 3.4, 1.4, '#5d8a3a', { sides: 4, ridges: 0, ridgeAmp: 0.02, seed: 95 });
      kKnob(k, 'paint', 24, 67, 32, 4, '#e9782e', { ry: 3, rz: 3, lump: 0.2, seed: 96 });
      kPost(k, 'paint', -46, 50, 12, -46, 62, 12, 6, 5, '#c9b48a', { sides: 7, ridges: 0, ridgeAmp: 0, bulge: 1.6, seed: 97 });
      kKnob(k, 'paint', -46, 62.6, 12, 6, '#a8996f', { ry: 2.4, rz: 6, lump: 0.06, seed: 98 });
    }
    return k.build();
  }

  // Stone well: eight-sided stone drum with a brimming water surface, timber
  // posts and crossbeam, pitched roof, crank axle and rope-hung bucket.
  function buildTownWell() {
    const k = new ArchKit('stone', 381);
    const timber = TIMBER_DARK, timberB = TIMBER_MID, timberL = TIMBER_LIGHT;

    // Octagonal stone plinth and drum.
    kPost(k, 'stone', 0, 0, 0, 0, 10, 0, 43, 40, '#9c9582', { sides: 8, ridges: 0, ridgeAmp: 0, seed: 1, hi: '#bcae90', lo: '#6e6552' });
    kPost(k, 'stone', 0, 9, 0, 0, 36, 0, 39, 37, '#c2b59a', { sides: 8, ridges: 0, ridgeAmp: 0, seed: 2, hi: '#e4d6b6', lo: '#93866c' });
    // Corner quoins around the drum.
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 + PI / 8;
      const hex = i % 2 ? '#b9ab8a' : '#d4c7a5';
      kBlock(k, 'stone', Math.cos(a) * 35.2, 22, Math.sin(a) * 35.2, 20, 26, 9, hex, {
        chamfer: 2.8, ry: -a + PI / 2, seed: 5 + i, jitter: 0.22, topHex: colScaleHex(hex, 1.1), botHex: colScaleHex(hex, 0.84)
      });
    }
    // Rim ring and brimming water surface.
    kPost(k, 'stone', 0, 35, 0, 0, 45, 0, 41, 39, '#ded2b2', { sides: 8, ridges: 1, ridgeAmp: 0.015, seed: 13, hi: '#f6ead0', lo: '#a79b82' });
    kKnob(k, 'paint', 0, 43.8, 0, 36, '#3fa6c8', { ry: 2.6, rz: 36, lump: 0.015, smooth: true, segW: 10, segH: 4, seed: 14, top: '#57bcd8' });
    kKnob(k, 'paint', 0, 45.2, 0, 21, '#8fe0f2', { ry: 1.8, rz: 21, lump: 0.015, smooth: true, segW: 8, segH: 3, seed: 15 });

    // Timber posts, crossbeam, braces and crank axle.
    for (let sx = -1; sx <= 1; sx += 2) {
      kPost(k, 'timber', sx * 36, 36, 0, sx * 36, 118, 0, 5.2, 4.4, timber, { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 17 + sx });
      kPost(k, 'timber', sx * 36, 112, 0, sx * 22, 96, 0, 3.2, 2.6, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 19 + sx });
    }
    kPost(k, 'timber', -46, 118, 0, 46, 118, 0, 4.4, 4.4, timber, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 21 });
    kKnob(k, 'timber', -47, 118, 0, 4.4, colScaleHex(timber, 1.25), { seed: 22 });
    kKnob(k, 'timber', 47, 118, 0, 4.4, colScaleHex(timber, 1.25), { seed: 23 });
    kPost(k, 'timber', 0, 98, -20, 0, 98, 20, 4.2, 4.2, '#8a6a42', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 24 });
    kPost(k, 'timber', 24, 86, 0, 25, 110, 0, 2.8, 2.4, '#6a4a2a', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 25 });
    kKnob(k, 'timber', 25, 111.4, 0, 3, '#6a4a2a', { seed: 26 });

    // Pitched slate roof (ridge along X) with plaster gable ends.
    kRoofX(k, {
      x0: -44, x1: 44, ridgeZ: 0, ridgeY: 172, eaveY: 138, eaveSpan: 36,
      tile: 'slate', top: '#7b9bc8', mid: '#6585b4', low: '#48628a', ridge: '#48628a', eave: '#3f5a7f',
      courses: 2, lift: 1.4, seed: 31, sides: [1, -1]
    });
    for (let sx = -1; sx <= 1; sx += 2) {
      kGableX(k, 'plaster', sx * 41, sx, 138, 172, 36, 6, '#efe5d0', { seed: 35 + sx });
      kPost(k, 'timber', sx * 43, 136, -2, sx * 43, 164, -2, 2.6, 2.2, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 37 + sx });
      kPost(k, 'timber', sx * 43, 136, 2, sx * 43, 164, 2, 2.6, 2.2, timberB, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 39 + sx });
    }

    // Rope coil, bucket and water glint under the crank.
    kKnob(k, 'timber', 0, 92, 0, 5.4, '#b89a6a', { ry: 5.4, rz: 5.4, lump: 0.08, seed: 41 });
    kKnob(k, 'timber', 0, 93.6, 0, 4.2, '#d8c8a8', { ry: 2.2, rz: 4.2, lump: 0.06, seed: 42 });
    kPost(k, 'timber', 0, 88, 9, 0, 94, 9, 1.8, 1.8, '#d8c8a8', { sides: 4, ridgeAmp: 0.02, seed: 43 });
    kPost(k, 'timber', 0, 66, 9, 0, 82, 9, 8.6, 7.6, '#a9793a', { sides: 7, ridges: 1, ridgeAmp: 0.03, bulge: 0.6, seed: 44, hi: '#cfa660', lo: '#6f4c24' });
    kPost(k, 'metal', 0, 78.4, 9, 0, 80.2, 9, 8.4, 8.4, '#52493c', { sides: 7, ridges: 0, ridgeAmp: 0, seed: 45 });
    kPost(k, 'metal', 0, 65.6, 9, 0, 67.4, 9, 8.4, 8.4, '#52493c', { sides: 7, ridges: 0, ridgeAmp: 0, seed: 46 });
    kKnob(k, 'paint', 0, 80, 9, 7.6, '#2f9fd0', { ry: 1.4, rz: 7.6, lump: 0.01, smooth: true, seed: 47 });

    // Moss, flowers and stone flags.
    kMoss(k, -30, 12, 14, 15, 4.4, 11, 51);
    kMoss(k, 24, 9, -30, 11, 3.8, 9, 52);
    kTuft(k, 22, 12, 26, 1.1, 13, 53);
    kTuft(k, 33, 12, 21, 2.6, 11, 54);
    kKnob(k, 'paint', 20, 13, 26, 4.6, '#e9a8b8', { lump: 0.3, seed: 55 });
    kKnob(k, 'paint', 34, 13, 20, 4, '#ffd166', { lump: 0.28, seed: 56 });
    kKnob(k, 'paint', 20, 15.6, 26, 2, '#fff2b0', { lump: 0.1, seed: 57 });
    return k.build();
  }

  // Tiered octagonal stone fountain: wide basin with brimming bright water,
  // pedestal, two upper bowls and a golden fish spout at the crown.
  function buildTownFountain() {
    const k = new ArchKit('stone', 391);
    const stoneA = '#c2b59a', stoneB = '#ded2b2', stoneC = '#b9ab8a';

    // Stepped octagonal plinth and basin wall.
    kPost(k, 'stone', 0, 0, 0, 0, 10, 0, 59, 57, '#9c9582', { sides: 8, ridges: 0, ridgeAmp: 0, seed: 1, hi: '#b8ab92', lo: '#6e6552' });
    kPost(k, 'stone', 0, 9, 0, 0, 39, 0, 53, 49, stoneA, { sides: 8, ridges: 0, ridgeAmp: 0, seed: 2, hi: '#e0d1b2', lo: '#93866c' });
    // Basin rim blocks (rounded voussoirs around the rim so the water sits inside).
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 + PI / 8;
      const hex = i % 2 ? stoneB : '#e8dcbd';
      kBlock(k, 'stone', Math.cos(a) * 48.5, 38.5, Math.sin(a) * 48.5, 34, 9, 14, hex, {
        chamfer: 2.8, ry: -a + PI / 2, seed: 5 + i, jitter: 0.18, topHex: '#f6ead0', botHex: colScaleHex(hex, 0.84)
      });
    }
    kKnob(k, 'paint', 0, 39.8, 0, 46, '#3fb6dc', { ry: 2.8, rz: 46, lump: 0.015, smooth: true, segW: 12, segH: 4, seed: 13, top: '#63cfe8' });
    kKnob(k, 'paint', 0, 41.6, 0, 31, '#8fe6ff', { ry: 1.8, rz: 31, lump: 0.015, smooth: true, segW: 9, segH: 3, seed: 14 });

    // Central pedestal and lower bowl.
    kPost(k, 'stone', 0, 40, 0, 0, 82, 0, 18, 14, stoneA, { sides: 8, ridges: 0, ridgeAmp: 0, seed: 15, hi: '#e0d1b2', lo: '#93866c' });
    kPost(k, 'stone', 0, 79, 0, 0, 87, 0, 18, 16, stoneC, { sides: 8, ridges: 1, ridgeAmp: 0.02, seed: 16, hi: '#d8c8a8', lo: '#93866c' });
    kPost(k, 'stone', 0, 86, 0, 0, 93, 0, 24, 26, stoneA, { sides: 8, ridges: 0, ridgeAmp: 0, seed: 17, hi: '#e8dabb', lo: '#93866c' });
    kKnob(k, 'paint', 0, 92.6, 0, 23, '#4fc8ea', { ry: 2.2, rz: 23, lump: 0.015, smooth: true, segW: 9, segH: 3, seed: 18, top: '#76d6ee' });
    kKnob(k, 'paint', 0, 93.8, 0, 14, '#a8f0ff', { ry: 1.5, rz: 14, lump: 0.015, smooth: true, segW: 7, segH: 3, seed: 19 });

    // Upper pedestal and small bowl.
    kPost(k, 'stone', 0, 94, 0, 0, 118, 0, 10, 8, stoneB, { sides: 8, ridges: 0, ridgeAmp: 0, seed: 20, hi: '#f0e2c4', lo: '#93866c' });
    kPost(k, 'stone', 0, 117, 0, 0, 123, 0, 14, 16, stoneA, { sides: 8, ridges: 1, ridgeAmp: 0.02, seed: 21, hi: '#e8dabb', lo: '#93866c' });
    kKnob(k, 'paint', 0, 123.2, 0, 13, '#4fc8ea', { ry: 1.9, rz: 13, lump: 0.015, smooth: true, segW: 7, segH: 3, seed: 22, top: '#76d6ee' });
    kKnob(k, 'paint', 0, 124.2, 0, 8, '#a8f0ff', { ry: 1.4, rz: 8, lump: 0.015, smooth: true, segW: 6, segH: 3, seed: 23 });

    // Golden fish statue / spout at the crown.
    kPost(k, 'metal', 0, 124, 0, 0, 136, 0, 3, 2.4, '#e9a23b', { sides: 5, ridges: 0, ridgeAmp: 0, seed: 24, hi: '#ffd166', lo: '#a8701f' });
    kKnob(k, 'paint', 0, 148, 0, 8, '#5fc4e8', { ry: 6.2, rz: 6, lump: 0.06, smooth: true, segW: 8, segH: 4, seed: 25, top: '#a8f0ff' });
    kKnob(k, 'paint', -16, 151, 0, 5.2, '#3f9ac4', { ry: 9, rz: 2.4, lump: 0.1, seed: 26 });
    kKnob(k, 'paint', -23, 155, 0, 4.2, '#3f9ac4', { ry: 8, rz: 2, lump: 0.1, seed: 27 });
    kKnob(k, 'paint', 11, 151.4, 4, 1.8, '#2a2f36', { lump: 0.04, seed: 28 });
    kPost(k, 'metal', 0, 140, 0, 0, 148, 0, 2, 1.6, '#e9a23b', { sides: 4, ridgeAmp: 0, seed: 29, hi: '#ffd166', lo: '#a8701f' });
    // Water spouts arcing from the lower bowl rim.
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + PI / 4;
      const sx = Math.cos(a) * 25, sz = Math.sin(a) * 25;
      kPost(k, 'paint', sx, 95, sz, sx + Math.cos(a) * 5, 62, sz + Math.sin(a) * 5, 1.8, 1.2, '#8fe6ff', { sides: 4, ridgeAmp: 0.01, seed: 31 + i, hi: '#c8f6ff', lo: '#5fc4e8' });
      kKnob(k, 'paint', sx + Math.cos(a) * 5.6, 60.5, sz + Math.sin(a) * 5.6, 3, '#5fc4e8', { ry: 4.2, rz: 3, lump: 0.2, seed: 35 + i });
    }

    // Moss and flowers around the basin rim.
    kMoss(k, -36, 11, 31, 12, 4, 10, 41);
    kMoss(k, 37, 11, -29, 10, 3.6, 8, 42);
    kTuft(k, 42, 11, 22, 1.2, 13, 43);
    kTuft(k, -40, 11, -24, 2.8, 11, 44);
    kKnob(k, 'paint', 40, 13, 24, 4.6, '#e9a8b8', { lump: 0.3, seed: 45 });
    kKnob(k, 'paint', -34, 13, -26, 4, '#ffd166', { lump: 0.28, seed: 46 });
    return k.build();
  }

  // Warm lamppost: stone footing, timber post, iron bracket and a glowing
  // amber lantern.
  function buildLamppost() {
    const k = new ArchKit('metal', 401);
    // Stone footing.
    kBlock(k, 'stone', 0, 5, 0, 24, 10, 24, '#9c9582', { chamfer: 3, jitter: 0.22, seed: 1, topHex: '#b8ad93', botHex: '#6f6755' });
    kBlock(k, 'stone', 0, 14, 0, 18, 8, 18, '#b6ac94', { chamfer: 2.6, jitter: 0.2, seed: 2, topHex: '#cfc3a6' });
    // Timber post with iron collar and diagonal brace.
    kPost(k, 'timber', 0, 17, 0, 0, 98, 0, 4.8, 3.6, TIMBER_DARK, { sides: 5, ridges: 1, ridgeAmp: 0.05, seed: 3, hi: colScaleHex(TIMBER_DARK, 1.2), lo: colScaleHex(TIMBER_DARK, 0.7) });
    kPost(k, 'metal', 0, 17, 0, 0, 22, 0, 6.4, 5.4, '#52493c', { sides: 6, ridges: 0, ridgeAmp: 0, seed: 4, hi: '#7a6e58', lo: '#2f2a22' });
    kPost(k, 'metal', 0, 66, 1, 0, 96, 16, 2.2, 1.6, '#52493c', { sides: 4, ridges: 0, ridgeAmp: 0, seed: 5, hi: '#7a6e58', lo: '#2f2a22' });
    // Iron bracket arm reaching out to the lantern.
    kPost(k, 'metal', 0, 96, 3, 0, 101, 25, 2.8, 2.2, '#52493c', { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 6, hi: '#7a6e58', lo: '#2f2a22' });
    kKnob(k, 'metal', 0, 98.6, 6, 3.6, '#52493c', { lump: 0.2, seed: 7 });
    kPost(k, 'metal', 0, 100, 24, 0, 88, 24, 1.8, 1.6, '#52493c', { sides: 4, ridges: 0, ridgeAmp: 0, seed: 8 });
    // Lantern: cage base, iron cage frame and glowing amber core.
    kPost(k, 'metal', 0, 72, 24, 0, 75.6, 24, 10, 9.4, '#52493c', { sides: 6, ridges: 0, ridgeAmp: 0, seed: 9, hi: '#7a6e58', lo: '#2f2a22' });
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        kPost(k, 'metal', sx * 6.8, 75, 24 + sz * 6.8, sx * 6.8, 100, 24 + sz * 6.8, 1.6, 1.5, '#52493c', { sides: 4, ridges: 0, ridgeAmp: 0, seed: 11 + sx + sz * 3, hi: '#7a6e58', lo: '#2f2a22' });
      }
    }
    kBlock(k, 'metal', 0, 86, 24 + 6.8, 14.6, 1.8, 1.8, '#52493c', { chamfer: 0.6, seed: 15 });
    kBlock(k, 'metal', 0, 86, 24 - 6.8, 14.6, 1.8, 1.8, '#52493c', { chamfer: 0.6, seed: 16 });
    kBlock(k, 'metal', 6.8, 86, 24, 1.8, 1.8, 14.6, '#52493c', { chamfer: 0.6, seed: 17 });
    kBlock(k, 'metal', -6.8, 86, 24, 1.8, 1.8, 14.6, '#52493c', { chamfer: 0.6, seed: 18 });
    kKnob(k, 'paint', 0, 86, 24, 6.4, '#ffe6a0', { ry: 10.6, rz: 6.4, lump: 0.03, smooth: true, segW: 7, segH: 5, seed: 19, top: '#fff6c8', bottom: '#f6b04a' });
    // Cap roof, base plate and golden finial.
    kPost(k, 'metal', 0, 99, 24, 0, 101.6, 24, 11.6, 11, '#3e3526', { sides: 6, ridges: 0, ridgeAmp: 0, seed: 21, hi: '#6a5c48', lo: '#221d16' });
    kKnob(k, 'metal', 0, 103.4, 24, 11, '#52493c', { ry: 4.4, rz: 11, lump: 0.05, segW: 6, segH: 2, seed: 22, top: '#8a7a60' });
    kPost(k, 'metal', 0, 106, 24, 0, 112, 24, 1.8, 1.4, '#52493c', { sides: 4, ridgeAmp: 0, seed: 23 });
    kKnob(k, 'metal', 0, 113.6, 24, 3.6, '#ffd166', { ry: 4.2, rz: 3.6, lump: 0.08, seed: 24, top: '#fff2b0', bottom: '#c9932a' });
    // Moss at the footing.
    kMoss(k, -8, 16, 8, 7, 2.6, 5.4, 31);
    kTuft(k, 9, 14, -7, 2.2, 11, 32);
    return k.build();
  }

  // Slatted timber park bench with stone-feel legs and a backrest. Front +Z.
  function buildTownBench() {
    const k = new ArchKit('timber', 411);
    // Seat board and slats.
    kBlock(k, 'timber', 0, 47, 2, 80, 6, 26, TIMBER_LIGHT, { chamfer: 2.2, jitter: 0.2, seed: 1, topHex: colScaleHex(TIMBER_LIGHT, 1.1), botHex: colScaleHex(TIMBER_LIGHT, 0.8) });
    for (let i = 0; i < 3; i++) {
      kBlock(k, 'timber', 0, 50.2, 12 - i * 10, 76, 2.4, 5, TIMBER_MID, { chamfer: 1.1, seed: 3 + i, jitter: 0.14, topHex: colScaleHex(TIMBER_MID, 1.12) });
    }
    // Stone-set legs, back posts and armrests.
    for (let sx = -1; sx <= 1; sx += 2) {
      kBlock(k, 'stone', sx * 33, 20, 4, 10, 40, 10, '#9c9582', { chamfer: 3, jitter: 0.22, seed: 7 + sx, topHex: '#b8ad93', botHex: '#6f6755' });
      kPost(k, 'timber', sx * 36, 44, -10, sx * 36, 86, -10, 4.6, 3.8, TIMBER_DARK, { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 9 + sx, hi: colScaleHex(TIMBER_DARK, 1.2), lo: colScaleHex(TIMBER_DARK, 0.7) });
      kKnob(k, 'timber', sx * 36, 87.4, -10, 3.6, colScaleHex(TIMBER_DARK, 1.25), { lump: 0.14, seed: 11 + sx });
      kBlock(k, 'timber', sx * 37, 52, 2, 8, 5, 24, TIMBER_DARK, { chamfer: 2, seed: 13 + sx, jitter: 0.16, topHex: colScaleHex(TIMBER_DARK, 1.2) });
      kPost(k, 'timber', sx * 37, 50, 12, sx * 36, 22, 8, 3, 2.6, TIMBER_DARK, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 15 + sx });
    }
    // Backrest slats and top rail.
    kBlock(k, 'timber', 0, 57, -12, 76, 8, 6, TIMBER_MID, { chamfer: 2.4, seed: 17, jitter: 0.18, topHex: colScaleHex(TIMBER_MID, 1.12) });
    kBlock(k, 'timber', 0, 67, -12, 76, 8, 6, TIMBER_LIGHT, { chamfer: 2.4, seed: 18, jitter: 0.18, topHex: colScaleHex(TIMBER_LIGHT, 1.12) });
    kBlock(k, 'timber', 0, 77, -12, 76, 8, 6, TIMBER_MID, { chamfer: 2.4, seed: 19, jitter: 0.18, topHex: colScaleHex(TIMBER_MID, 1.12) });
    kBlock(k, 'timber', 0, 82.6, -12, 84, 7, 8, TIMBER_DARK, { chamfer: 2.6, seed: 20, jitter: 0.18, topHex: colScaleHex(TIMBER_DARK, 1.22) });
    // Iron nail studs on the armrest ends.
    kKnob(k, 'metal', -37, 56, 14, 2.4, '#52493c', { rz: 1.6, lump: 0.08, seed: 22 });
    kKnob(k, 'metal', 37, 56, 14, 2.4, '#52493c', { rz: 1.6, lump: 0.08, seed: 23 });
    return k.build();
  }

  // ---- watchtower landmark -------------------------------------------------
  // A tall round stone keep with corner buttresses, arrow slits, a crenellated
  // parapet, a beacon bowl at the crown and a crimson pennant.
  function buildWatchtower() {
    const k = new ArchKit('stone', 421);

    // Stepped octagonal plinth and tapered tower shaft.
    kPost(k, 'stone', 0, 0, 0, 0, 20, 0, 134, 120, '#a89c84', { sides: 8, ridges: 0, ridgeAmp: 0, seed: 1, hi: '#c2b597', lo: '#7c725c' });
    kPost(k, 'stone', 0, 19, 0, 0, 34, 0, 114, 102, '#b8ad96', { sides: 8, ridges: 0, ridgeAmp: 0, seed: 2, hi: '#d0c4a6', lo: '#877d64' });
    kPost(k, 'stone', 0, 33, 0, 0, 354, 0, 98, 76, '#c9bc9e', { sides: 8, ridges: 1, ridgeAmp: 0.018, seed: 3, hi: '#e4d6b8', lo: '#8f8468' });
    // Stone ring courses around the shaft.
    kPost(k, 'stone', 0, 103, 0, 0, 117, 0, 106, 103, '#ada18a', { sides: 8, ridges: 1, ridgeAmp: 0.015, seed: 4, hi: '#c8bc9c', lo: '#847a62' });
    kPost(k, 'stone', 0, 193, 0, 0, 206, 0, 96, 93, '#ada18a', { sides: 8, ridges: 1, ridgeAmp: 0.015, seed: 5, hi: '#c8bc9c', lo: '#847a62' });
    kPost(k, 'stone', 0, 283, 0, 0, 295, 0, 88, 85, '#ada18a', { sides: 8, ridges: 1, ridgeAmp: 0.015, seed: 6, hi: '#c8bc9c', lo: '#847a62' });

    // Corner buttresses around the shaft with rounded caps.
    for (let i = 0; i < 4; i++) {
      const a = PI / 4 + i * PI / 2;
      const bx = Math.cos(a) * 88, bz = Math.sin(a) * 88;
      kBlock(k, 'stone', bx, 160, bz, 44, 240, 34, '#bfb293', {
        chamfer: 8.5, ry: -a, seed: 11 + i, jitter: 0.28,
        topHex: '#d8caaa', botHex: '#8a7f66', frontHex: colScaleHex('#bfb293', 1.06)
      });
      kBlock(k, 'stone', Math.cos(a) * 88, 285, Math.sin(a) * 88, 46, 13, 38, '#e0d3b3', {
        chamfer: 4.4, ry: -a, seed: 16 + i, jitter: 0.2, topHex: '#f2e5c6', botHex: colScaleHex('#e0d3b3', 0.84)
      });
    }

    // Arched oak doorway at the base with stone jambs and iron straps.
    kDoorFront(k, 0, 70, 93.6, {
      w: 48, h: 84, doorHex: '#6b5635', jambHex: '#6a5a3a', lintelHex: '#c8bc9c',
      strapHex: '#52493c', handleHex: '#ffd166', plankHex: '#4f3c22', arched: true, seed: 21
    });
    for (let s = -1; s <= 1; s += 2) {
      kBlock(k, 'stone', s * 33.8, 72, 97.4, 12, 96, 13, '#b9ad90', { chamfer: 3.4, jitter: 0.2, seed: 23 + s, topHex: '#e0d3b3', botHex: '#8a7f66' });
      kBlock(k, 'stone', s * 33.8, 122, 97.4, 16, 10, 15, '#d6caa9', { chamfer: 3, jitter: 0.16, seed: 25 + s, topHex: '#efe2c2' });
    }

    // Arrow slits on the front and sides with stone frames and dark reveals.
    const slitH = 44;
    for (let s = -1; s <= 1; s += 2) {
      kBlock(k, 'stone', s * 22, 215, 82.6, 19, 50, 5, '#b9ad90', { chamfer: 1.8, seed: 27 + s, jitter: 0.14, topHex: '#d9cdae' });
      kBlock(k, 'stone', s * 22, 215, 84.6, 10, 38, 4, '#4a4132', { chamfer: 1.2, seed: 29 + s, topHex: '#3a3327' });
    }
    kBlock(k, 'stone', 0, 300, 78.2, 18, 46, 5, '#b9ad90', { chamfer: 1.8, seed: 31, jitter: 0.14, topHex: '#d9cdae' });
    kBlock(k, 'stone', 0, 300, 80.2, 9, 36, 4, '#4a4132', { chamfer: 1.2, seed: 32, topHex: '#3a3327' });
    for (let sx = -1; sx <= 1; sx += 2) {
      kBlock(k, 'stone', sx * 85, 215, 0, 5, 16, 44, '#b9ad90', { chamfer: 1.8, seed: 34 + sx, topHex: '#d9cdae' });
      kBlock(k, 'stone', sx * 86.6, 215, 0, 4, 36, 12, '#4a4132', { chamfer: 1.2, seed: 36 + sx, topHex: '#3a3327' });
    }

    // Crenellated parapet and merlons.
    kPost(k, 'stone', 0, 353, 0, 0, 367, 0, 96, 96, '#c2b597', { sides: 8, ridges: 1, ridgeAmp: 0.015, seed: 41, hi: '#e2d4b4', lo: '#90856a' });
    kPost(k, 'stone', 0, 366, 0, 0, 378, 0, 96, 94, '#ded2b2', { sides: 8, ridges: 1, ridgeAmp: 0.012, seed: 42, hi: '#f6ead0', lo: '#a79b82' });
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 + PI / 8;
      kBlock(k, 'stone', Math.cos(a) * 86, 392, Math.sin(a) * 86, 32, 34, 26, '#d6caa9', {
        chamfer: 4.6, ry: -a, seed: 45 + i, jitter: 0.22, topHex: '#f0e4c6', botHex: '#a3977e'
      });
      kKnob(k, 'stone', Math.cos(a) * 86, 409, Math.sin(a) * 86, 14, '#e8dcbd', { ry: 4.4, rz: 14, lump: 0.06, seed: 47 + i });
    }

    // Beacon platform, stone pedestal and ember bowl (flame FX sits at y = 466).
    kPost(k, 'stone', 0, 408, 0, 0, 419, 0, 70, 64, '#8a5c33', { sides: 8, ridges: 1, ridgeAmp: 0.015, seed: 51, hi: '#b48a58', lo: '#5a3a1e' });
    kKnob(k, 'stone', 0, 420.4, 0, 64, '#8a5c33', { ry: 4.6, rz: 64, lump: 0.01, smooth: true, segW: 10, segH: 3, seed: 52, top: '#b48a58' });
    kPost(k, 'stone', 0, 419, 0, 0, 439, 0, 42, 34, '#c0b49a', { sides: 8, ridges: 1, ridgeAmp: 0.02, seed: 53, hi: '#e4d6b8', lo: '#93866c' });
    kPost(k, 'stone', 0, 438, 0, 0, 454, 0, 38, 52, '#8f8570', { sides: 8, ridges: 0, ridgeAmp: 0, seed: 54, hi: '#b4a888', lo: '#5f5848' });
    kPost(k, 'stone', 0, 452, 0, 0, 459, 0, 55, 53, '#d2c7ab', { sides: 8, ridges: 1, ridgeAmp: 0.012, seed: 55, hi: '#efe2c2', lo: '#a3977e' });
    kKnob(k, 'paint', 0, 461.4, 0, 45, '#ff9a3c', { ry: 4.7, rz: 45, lump: 0.02, smooth: true, segW: 12, segH: 4, seed: 56, top: '#ffe36a', bottom: '#e05a1e' });
    kKnob(k, 'paint', 0, 462.6, 0, 27, '#ffe36a', { ry: 3.4, rz: 27, lump: 0.02, smooth: true, segW: 8, segH: 3, seed: 57, top: '#fff6c0', bottom: '#ffb84a' });

    // Pennant pole, crimson banner with golden emblem.
    kPost(k, 'timber', -60, 418, 0, -60, 524, 0, 3.4, 2.4, '#6f5632', { sides: 5, ridges: 1, ridgeAmp: 0.03, seed: 61, hi: '#9a7a4a', lo: '#3f2f18' });
    kKnob(k, 'metal', -60, 526, 0, 4.2, '#ffd166', { ry: 4.6, rz: 4.2, lump: 0.08, seed: 62, top: '#fff2b0', bottom: '#c9932a' });
    kPennant(k, -60, 524, 0, '#cc5b4a', 63);
    kKnob(k, 'metal', -40, 514, 2.6, 3.8, '#ffd166', { rz: 1.4, lump: 0.06, seed: 64 });
    for (let i = 0; i < 4; i++) {
      const a = i * PI / 2 + PI / 4;
      kKnob(k, 'metal', -40 + Math.cos(a) * 7, 514 + Math.sin(a) * 7, 2.6, 1.8, '#ffe38a', { rz: 1.1, lump: 0.04, seed: 65 + i });
    }

    // Moss, ivy and tufts.
    kMoss(k, -78, 22, 70, 26, 5, 22, 71);
    kMoss(k, 70, 30, -68, 20, 4.2, 16, 72);
    kMoss(k, -80, 379, 12, 17, 4.6, 13, 73);
    kMoss(k, 30, 379, -82, 14, 4, 11, 74);
    kIvy(k, -42, 356, 68, 72, 0.18, 75, 9);
    kIvy(k, -30, 340, 72, 58, -0.1, 76, 7);
    kIvy(k, 64, 378, 34, 40, 0.2, 77, 6);
    kTuft(k, 96, 378, -40, 2.4, 14, 78);
    kTuft(k, -76, 22, 82, 1.3, 16, 79);
    return k.build();
  }

  // ---- lit shrine ----------------------------------------------------------
  // A classical open-air shrine: stepped stone dais, four fluted columns under
  // a golden-roofed pediment with a radiant sun emblem, and a glowing altar
  // bowl in front (flame FX added separately).
  function buildShrine() {
    const k = new ArchKit('stone', 431);
    const stoneTop = STONE_TOP;

    // Stepped dais and front steps.
    kBlock(k, 'stone', 0, 4, 0, 380, 8, 250, '#c1b697', { chamfer: 4.6, jitter: 0.26, seed: 1, topHex: '#dbd0b1', botHex: '#877d64' });
    kBlock(k, 'stone', 0, 12, 0, 350, 8, 220, '#cfc4a6', { chamfer: 4.4, jitter: 0.24, seed: 2, topHex: '#e7dcbd', botHex: '#93866c' });
    kBlock(k, 'stone', 0, 20, 0, 320, 8, 190, '#dbd0b1', { chamfer: 4.2, jitter: 0.22, seed: 3, topHex: '#f2e7c8', botHex: '#9c8f74' });
    kBlock(k, 'stone', 0, 4, 88, 156, 8, 42, '#d4c9aa', { chamfer: 3, jitter: 0.2, seed: 4, topHex: '#eee2c3' });
    kBlock(k, 'stone', 0, 12, 70, 132, 8, 38, '#c4b998', { chamfer: 3, jitter: 0.2, seed: 5, topHex: '#e0d4b5' });

    // Back wall with rune tablet.
    kBlock(k, 'stone', 0, 128, -85, 240, 190, 40, '#c8bc9c', { chamfer: 5.4, jitter: 0.3, seed: 7, topHex: colScaleHex('#c8bc9c', 1.06), botHex: colScaleHex('#c8bc9c', 0.84) });
    kBlock(k, 'stone', 0, 232, -85, 250, 16, 48, stoneTop, { chamfer: 4, jitter: 0.22, seed: 8, topHex: colScaleHex(stoneTop, 1.1), botHex: colScaleHex(stoneTop, 0.84) });
    kBlock(k, 'stone', 0, 130, -63.2, 60, 74, 3, '#5a5140', { chamfer: 1.4, jitter: 0.14, seed: 9, topHex: '#6f654e' });
    kKnob(k, 'paint', 0, 132, -60.2, 17, '#ffd166', { ry: 20, rz: 2.8, lump: 0.04, smooth: true, segW: 8, segH: 5, seed: 10, top: '#fff2c0', bottom: '#d89a2e' });
    kKnob(k, 'paint', 0, 132, -59.2, 8, '#fff2c0', { ry: 10, rz: 2.2, lump: 0.03, smooth: true, segW: 6, segH: 4, seed: 11 });
    for (let i = 0; i < 4; i++) {
      const sy = 104 + i * 16;
      kBlock(k, 'paint', -18, sy, -61.6, 4, 9, 1.8, '#ffd166', { chamfer: 0.8, seed: 13 + i });
      kBlock(k, 'paint', 18, sy, -61.6, 4, 9, 1.8, '#ffd166', { chamfer: 0.8, seed: 17 + i });
    }

    // Four fluted columns: front pair and back pair.
    const cols = [[-98, 34], [98, 34], [-98, -64], [98, -64]];
    for (let i = 0; i < cols.length; i++) {
      const cx = cols[i][0], cz = cols[i][1];
      kBlock(k, 'stone', cx, 30, cz, 50, 12, 50, '#b3a788', { chamfer: 3.6, jitter: 0.22, seed: 21 + i, topHex: '#d6c9a9', botHex: '#83796a' });
      kPost(k, 'stone', cx, 36, cz, cx, 49, cz, 25, 22, '#c9bc9e', { sides: 8, ridges: 1, ridgeAmp: 0.03, seed: 25 + i, hi: '#e4d6b8', lo: '#93866c' });
      kPost(k, 'stone', cx, 48, cz, cx, 246, cz, 20, 16, '#d8ccb0', { sides: 8, ridges: 2, ridgeAmp: 0.045, seed: 29 + i, hi: '#f6ead0', lo: '#93866c' });
      kPost(k, 'stone', cx, 100, cz, cx, 108, cz, 21, 20, '#b9ad90', { sides: 8, ridges: 1, ridgeAmp: 0.02, seed: 33 + i, hi: '#d8cbaa', lo: '#877d64' });
      kPost(k, 'stone', cx, 196, cz, cx, 204, cz, 19, 18, '#b9ad90', { sides: 8, ridges: 1, ridgeAmp: 0.02, seed: 37 + i, hi: '#d8cbaa', lo: '#877d64' });
      kBlock(k, 'stone', cx, 250, cz, 48, 16, 48, '#e8dcbe', { chamfer: 4.6, jitter: 0.2, seed: 41 + i, topHex: '#fbf0d6', botHex: '#b3a788' });
      kBlock(k, 'stone', cx, 263.5, cz, 44, 9, 44, '#ded2b4', { chamfer: 3.4, jitter: 0.16, seed: 45 + i, topHex: '#f6ead0' });
    }

    // Architrave beam across the columns and projecting cornice fascia.
    kBlock(k, 'stone', 0, 272, -18, 236, 12, 150, '#c6b998', { chamfer: 3.6, jitter: 0.24, seed: 51, topHex: '#e2d6b7', botHex: '#93866c' });
    kBlock(k, 'stone', 0, 279, -18, 240, 6, 154, '#e3d7b8', { chamfer: 2.6, jitter: 0.18, seed: 52, topHex: '#f7eccf' });

    // Gabled roof (ridge along Z, slopes down left/right) in warm golden tiles.
    kRoofZ(k, {
      z0: -100, z1: 52, ridgeX: 0, ridgeY: 344, eaveY: 248, eaveSpan: 156,
      tile: 'paint', top: '#f6d488', mid: '#e7b968', low: '#c39444', ridge: '#f0c879', eave: '#a07834',
      courses: 3, lift: 1.6, seed: 55, sides: [1, -1]
    });
    // Front pediment: stone gable triangle facing the camera with a recessed tympanum.
    const mPed = k.bucket('stone');
    const pLight = linHex('#e3d7b9'), pApex = linHex('#fbf0d6');
    kTri(mPed, [156, 248, 54.2], [-156, 248, 54.2], [0, 344, 54.2], colScale(pLight, 0.96), colScale(pLight, 0.96), pApex, [0, 0, 1], k.uvOffU, k.uvOffV);
    kTri(mPed, [112, 254, 54.7], [-112, 254, 54.7], [0, 334, 54.7], colMix(pLight, pApex, 0.5), colMix(pLight, pApex, 0.5), colScale(pApex, 1.05), [0, 0, 1], k.uvOffU, k.uvOffV);
    // Pediment sill cornice.
    kBlock(k, 'stone', 0, 246, 48, 322, 10, 16, '#ece0c2', { chamfer: 2.8, jitter: 0.18, seed: 57, topHex: '#fbf0d6', botHex: '#b9ad90' });

    // Radiant golden sun emblem on the tympanum.
    kKnob(k, 'metal', 0, 291, 56.2, 26, '#e8b84a', { ry: 26, rz: 3.6, lump: 0.05, smooth: true, segW: 10, segH: 4, seed: 61, top: '#ffd166', bottom: '#b87e26' });
    kKnob(k, 'metal', 0, 291, 58.2, 17, '#ffd166', { ry: 17, rz: 3.2, lump: 0.04, smooth: true, segW: 8, segH: 4, seed: 62, top: '#fff2c0', bottom: '#d89a2e' });
    kKnob(k, 'metal', 0, 291, 60, 9, '#fff4c4', { ry: 9, rz: 2.6, lump: 0.03, smooth: true, segW: 7, segH: 3, seed: 63 });
    for (let i = 0; i < 8; i++) {
      const a = i * PI / 4;
      const rx2 = Math.cos(a) * 38, ry2 = 291 + Math.sin(a) * 38;
      kRock(k, 'metal', rx2, ry2, 55.6, 4.2, 11, 2.4, '#ffcf5c', 65 + i, { rotZ: a - PI / 2, lump: 0.04, smooth: true, segW: 5, segH: 3 });
    }

    // Altar pedestal and glowing bowl at local z = +14 (flame FX sits at y = 122).
    kBlock(k, 'stone', 0, 26, 14, 76, 12, 76, '#b6aa8c', { chamfer: 3.6, jitter: 0.22, seed: 71, topHex: '#d8cbab', botHex: '#83796a' });
    kPost(k, 'stone', 0, 31, 14, 0, 84, 14, 27, 24, '#c9bc9e', { sides: 8, ridges: 1, ridgeAmp: 0.02, seed: 72, hi: '#e4d6b8', lo: '#93866c' });
    kBlock(k, 'stone', 0, 88, 14, 54, 8, 54, '#d8ccb0', { chamfer: 2.8, jitter: 0.18, seed: 73, topHex: '#f2e6c8', botHex: '#a3977e' });
    kPost(k, 'stone', 0, 91, 14, 0, 117, 14, 34, 42, '#8f8570', { sides: 8, ridges: 0, ridgeAmp: 0, seed: 74, hi: '#b4a888', lo: '#5f5848' });
    kPost(k, 'metal', 0, 114, 14, 0, 119, 14, 46, 45, '#e8c66e', { sides: 8, ridges: 1, ridgeAmp: 0.015, seed: 75, hi: '#fff2c0', lo: '#b0883c' });
    kKnob(k, 'paint', 0, 119.2, 14, 36, '#ff9a3c', { ry: 3.9, rz: 36, lump: 0.02, smooth: true, segW: 10, segH: 4, seed: 76, top: '#ffe36a', bottom: '#e05a1e' });
    kKnob(k, 'paint', 0, 120.4, 14, 18, '#ffe36a', { ry: 2.8, rz: 18, lump: 0.02, smooth: true, segW: 8, segH: 3, seed: 77, top: '#fff4c4', bottom: '#ffb84a' });

    // Moss, ivy and tufts.
    kMoss(k, -128, 24, 40, 30, 4.4, 22, 81);
    kMoss(k, 98, 269, -64, 19, 4.2, 16, 82);
    kMoss(k, 124, 23, -60, 22, 4, 16, 83);
    kIvy(k, -98, 238, 50, 60, 0.15, 84, 8);
    kIvy(k, -104, 230, -64, 48, 0.2, 85, 8);
    kIvy(k, 98, 232, -44, 36, 0.1, 86, 7);
    kTuft(k, -112, 22, 34, 1.3, 15, 87);
    kTuft(k, 116, 22, 30, 2.5, 13, 88);
    return k.build();
  }

  // ---- signal fire landmark ------------------------------------------------
  // A great stone-ringed pyre ringed by carved standing stones and stacked
  // timber, with glowing embers and a raised flame (FX added separately).
  function buildSignalFire() {
    const k = new ArchKit('stone', 441);
    const stoneCols = ['#a89c84', '#8f836d', '#bfb298', '#978b75'];
    // Ring of big rounded hearth stones.
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10 + 0.3;
      const sx = Math.cos(a) * 88, sz = Math.sin(a) * 88;
      kRock(k, 'stone', sx, 17, sz, 25, 22, 24, stoneCols[i % 4], 3 + i, { rotX: 0.2, rotY: a, rotZ: 0.18, lump: 0.3, segW: 5, segH: 4, top: colScaleHex(stoneCols[i % 4], 1.14), bottom: colScaleHex(stoneCols[i % 4], 0.74) });
    }
    // Charred inner hearth.
    kPost(k, 'stone', 0, 0, 0, 0, 13, 0, 40, 34, '#5c4a2c', { sides: 8, ridges: 1, ridgeAmp: 0.03, seed: 13, hi: '#8a6f48', lo: '#2a2112' });
    // Crossed logs and glowing ember bed.
    kPost(k, 'timber', -65, 22, 0, 65, 27, 0, 9, 8, '#7a4e28', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 15, hi: '#b0804a', lo: '#3f2812' });
    kPost(k, 'timber', -50, 19, 4, 60, 26, 28, 8, 9, '#8a5a30', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 16, hi: '#c09058', lo: '#442c14' });
    kPost(k, 'timber', -60, 19, -28, 48, 26, -2, 8, 9, '#6b4322', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 17, hi: '#9a6a3a', lo: '#38220f' });
    kPost(k, 'timber', -48, 35, -14, 46, 31, 22, 7, 8, '#93613a', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 18, hi: '#c89658', lo: '#4a3218' });
    kKnob(k, 'paint', 0, 26, 0, 24, '#ffb45a', { ry: 10, rz: 24, lump: 0.3, segW: 8, segH: 4, seed: 19, top: '#ffe9a0', bottom: '#e05a1e' });
    for (let i = 0; i < 4; i++) {
      const ex = [-24, 15, 6, -10][i], ez = [10, -7, 20, -20][i];
      kKnob(k, 'paint', ex, 34 + (i % 2) * 4, ez, 6.4 - i * 0.4, '#ffb45a', { ry: 4.4, rz: 6, lump: 0.32, seed: 21 + i, top: '#ffd98a', bottom: '#e05a1e' });
    }
    // Four carved standing stones around the pyre with golden rune bands.
    const mon = [[-122, 12, 120, 0.35], [122, 14, 136, -0.35], [-48, -96, 104, 0.55], [52, -98, 96, -0.4]];
    for (let i = 0; i < mon.length; i++) {
      const m = mon[i];
      const h = m[2];
      const sx = m[0], sz = m[1], ry = m[3];
      kBlock(k, 'stone', sx, 7, sz, 38, 14, 44, STONE_PLINTH, { chamfer: 4.4, ry: ry, seed: 31 + i, jitter: 0.24, topHex: STONE_TOP });
      kBlock(k, 'stone', sx, 14 + (h - 30) / 2, sz, 30, h - 30, 32, stoneCols[i % 4], {
        chamfer: 8, rx: 0.06 * (i % 2 ? -1 : 1), ry: ry, rz: 0.06, seed: 35 + i, jitter: 0.3,
        topHex: colScaleHex(stoneCols[i % 4], 1.12), botHex: colScaleHex(stoneCols[i % 4], 0.8)
      });
      kBlock(k, 'stone', sx, 14 + h - 30 + 1, sz, 26, 7, 28, STONE_TOP, { chamfer: 3.4, ry: ry, seed: 39 + i, jitter: 0.18, topHex: colScaleHex(STONE_TOP, 1.1) });
      kBlock(k, 'paint', sx, 14 + (h - 30) * 0.72, sz, 31, 8, 34, '#ffd166', { chamfer: 2.6, ry: ry, rz: 0.06, seed: 43 + i, jitter: 0.12, topHex: '#fff2c0' });
      kBlock(k, 'paint', sx, 14 + (h - 30) * 0.45, sz, 31, 4, 34, '#ffe9a0', { chamfer: 1.8, ry: ry, rz: 0.06, seed: 47 + i, jitter: 0.1 });
      kMoss(k, sx, 20, sz, 12, 3.8, 10, 51 + i);
    }
    // A leaning timber tripod over the pyre (signal beacon frame) with a wrapped tinder bundle.
    kPost(k, 'timber', -58, 8, 12, -2, 162, 8, 5.6, 4.4, TIMBER_DARK, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 61, hi: colScaleHex(TIMBER_DARK, 1.22), lo: colScaleHex(TIMBER_DARK, 0.7) });
    kPost(k, 'timber', 58, 8, 12, 2, 162, 8, 5.6, 4.4, TIMBER_MID, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 62, hi: colScaleHex(TIMBER_MID, 1.22), lo: colScaleHex(TIMBER_MID, 0.7) });
    kPost(k, 'timber', 0, 8, -50, 0, 160, -4, 5.2, 4, TIMBER_DARK, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 63, hi: colScaleHex(TIMBER_DARK, 1.22), lo: colScaleHex(TIMBER_DARK, 0.7) });
    kPost(k, 'timber', -28, 161, 9, 28, 161, 9, 4.2, 4.2, TIMBER_LIGHT, { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 64, hi: colScaleHex(TIMBER_LIGHT, 1.12), lo: colScaleHex(TIMBER_LIGHT, 0.7) });
    kKnob(k, 'timber', -29.5, 161, 9, 4.6, colScaleHex(TIMBER_LIGHT, 1.18), { lump: 0.14, seed: 65 });
    kKnob(k, 'timber', 29.5, 161, 9, 4.6, colScaleHex(TIMBER_LIGHT, 1.18), { lump: 0.14, seed: 66 });
    kBlock(k, 'cloth', 0, 172, 8, 30, 22, 30, '#c9a45a', { chamfer: 5, seed: 67, jitter: 0.2, topHex: '#e6c47e', botHex: '#8a6a32' });
    kKnob(k, 'paint', 0, 184, 8, 11, '#ffb45a', { ry: 5.4, rz: 11, lump: 0.25, segW: 6, segH: 3, seed: 68, top: '#ffe9a0', bottom: '#e05a1e' });
    return k.build();
  }

  // ---- lane fence ----------------------------------------------------------
  // A rustic post-and-rail wooden fence, one segment long (90 world px), with
  // stout posts, two rails, mossy post bases and a little gravel.
  function buildWoodFence() {
    const k = new ArchKit('timber', 451);
    // Stout posts with rounded caps, mossy bases and gravel.
    for (let side = -1; side <= 1; side += 2) {
      const px = side * 37;
      kPost(k, 'timber', px, 2, 0, px, 83, 0, 7.4, 5.8, '#a4763f', { sides: 5, ridges: 1, ridgeAmp: 0.045, seed: 3 + side, hi: '#c89658', lo: '#6f4a24' });
      kKnob(k, 'timber', px, 84.4, 0, 6.4, '#c89658', { ry: 6.4, rz: 6.4, lump: 0.14, seed: 5 + side, top: '#e6c08a', bottom: '#8a6235' });
      kMoss(k, px, 10, 2, 9, 3.4, 7, 7 + side);
      kRock(k, 'stone', px + 3, 4, 10, 5.8, 5, 5.2, '#b8ad96', 9 + side, { lump: 0.25 });
      kTuft(k, px - 4, 9, -5, 2.2 + side * 0.6, 11, 11 + side);
    }
    // Two rails running between the posts.
    kPost(k, 'timber', -44, 60, 3, 44, 60, 3, 4.4, 4.4, '#c09054', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 15, hi: '#e0b073', lo: '#7a532c' });
    kPost(k, 'timber', -44, 36, 3, 44, 36, 3, 4.2, 4.2, '#b27f44', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 16, hi: '#d8a464', lo: '#7a532c' });
    // Rail pegs.
    for (let side = -1; side <= 1; side += 2) {
      kKnob(k, 'timber', side * 40, 60, 6, 3.4, '#d9b378', { rz: 2.4, lump: 0.14, seed: 17 + side });
      kKnob(k, 'timber', side * 40, 36, 6, 3.2, '#d9b378', { rz: 2.2, lump: 0.14, seed: 19 + side });
    }
    return k.build();
  }

  // ---- crossroads signpost -------------------------------------------------
  // A tall timber signpost on a stone footing with two carved arrow boards and
  // a coiled rope.
  function buildSignpost() {
    const k = new ArchKit('timber', 461);
    // Stone footing.
    kBlock(k, 'stone', 0, 6, 0, 42, 12, 42, '#a89e87', { chamfer: 3.8, jitter: 0.24, seed: 1, topHex: '#c2b69c', botHex: '#6f6755' });
    kBlock(k, 'stone', 0, 14, 0, 34, 8, 34, '#b8ad96', { chamfer: 3, jitter: 0.2, seed: 2, topHex: '#d6caad' });
    // Tall timber post with a rounded cap and golden finial.
    kPost(k, 'timber', 0, 17, 0, 0, 170, 0, 8.4, 6.4, '#a2713b', { sides: 5, ridges: 1, ridgeAmp: 0.045, seed: 3, hi: '#c89658', lo: '#6f4a24' });
    kKnob(k, 'timber', 0, 173, 0, 7.2, '#c89658', { ry: 5.8, rz: 7.2, lump: 0.12, seed: 4, top: '#e8c08a', bottom: '#8a6235' });
    kPost(k, 'metal', 0, 176, 0, 0, 184, 0, 2.4, 2, '#7a5a30', { sides: 4, ridges: 0, ridgeAmp: 0, seed: 5, hi: '#a08850', lo: '#3f2e16' });
    kKnob(k, 'metal', 0, 186, 0, 6.8, '#ffd166', { ry: 7.4, rz: 6.8, lump: 0.08, seed: 6, top: '#fff2c0', bottom: '#c9932a' });

    // Rope coil around the post.
    kPost(k, 'cloth', 0, 76, 0, 0, 92, 0, 15, 15, '#cfa96c', { sides: 8, ridges: 0, ridgeAmp: 0, bulge: 0.6, seed: 11, hi: '#f0cc90', lo: '#8a6a3a' });
    kPost(k, 'metal', 0, 76.4, 0, 0, 79.6, 0, 16.2, 16.2, '#8a6a3a', { sides: 8, ridges: 0, ridgeAmp: 0, seed: 12, hi: '#b89a62', lo: '#4f3a1c' });
    kPost(k, 'metal', 0, 88.4, 0, 0, 91.6, 0, 16.2, 16.2, '#8a6a3a', { sides: 8, ridges: 0, ridgeAmp: 0, seed: 13, hi: '#b89a62', lo: '#4f3a1c' });

    // Upper carved arrow board pointing left with a pointed tip.
    kBlock(k, 'timber', -38, 140, 9, 88, 24, 8, '#dcb478', { chamfer: 2.4, jitter: 0.2, seed: 21, topHex: '#f6d49a', botHex: '#b28c50' });
    kPost(k, 'timber', -86, 140, 9, -102, 140, 9, 12, 1.4, '#dcb478', { sides: 4, ridges: 0, ridgeAmp: 0, phase: PI / 4, seed: 22, hi: '#f6d49a', lo: '#a8844a' });
    kBlock(k, 'timber', -39, 153, 9, 96, 4.2, 9.4, '#8a5c33', { chamfer: 1.4, seed: 23, jitter: 0.12 });
    kBlock(k, 'timber', -39, 127, 9, 96, 4.2, 9.4, '#8a5c33', { chamfer: 1.4, seed: 24, jitter: 0.12 });
    kBlock(k, 'paint', -44, 146, 13.4, 52, 3.6, 2, '#6f4a26', { chamfer: 0.9, seed: 25 });
    kBlock(k, 'paint', -48, 136, 13.4, 40, 3.6, 2, '#6f4a26', { chamfer: 0.9, seed: 26 });
    kBlock(k, 'paint', -55, 131, 13.4, 26, 3.6, 2, '#6f4a26', { chamfer: 0.9, seed: 27 });

    // Lower carved arrow board pointing right with a pointed tip.
    kBlock(k, 'timber', 41, 104, 9, 84, 22, 8, '#cba369', { chamfer: 2.4, jitter: 0.2, seed: 31, topHex: '#e8c08a', botHex: '#9a7644' });
    kPost(k, 'timber', 88, 104, 9, 103, 104, 9, 11, 1.4, '#cba369', { sides: 4, ridges: 0, ridgeAmp: 0, phase: PI / 4, seed: 32, hi: '#e8c08a', lo: '#967240' });
    kBlock(k, 'timber', 42, 116, 9, 94, 4.2, 9.4, '#8a5c33', { chamfer: 1.4, seed: 33, jitter: 0.12 });
    kBlock(k, 'timber', 42, 92, 9, 94, 4.2, 9.4, '#8a5c33', { chamfer: 1.4, seed: 34, jitter: 0.12 });
    kBlock(k, 'paint', 46, 108, 13.4, 48, 3.6, 2, '#6f4a26', { chamfer: 0.9, seed: 35 });
    kBlock(k, 'paint', 42, 99, 13.4, 36, 3.6, 2, '#6f4a26', { chamfer: 0.9, seed: 36 });
    kBlock(k, 'paint', 36, 94, 13.4, 24, 3.6, 2, '#6f4a26', { chamfer: 0.9, seed: 37 });

    // Iron mounting plates with rivets at the joints.
    kBlock(k, 'metal', 0, 140, 13.4, 26, 10, 4, '#5b5245', { chamfer: 1.6, seed: 41, jitter: 0.12, topHex: '#7a7060' });
    kBlock(k, 'metal', 0, 104, 13.4, 26, 10, 4, '#5b5245', { chamfer: 1.6, seed: 42, jitter: 0.12, topHex: '#7a7060' });
    for (let i = 0; i < 4; i++) {
      const rx = i < 2 ? -8 : 8, ry2 = i % 2 === 0 ? 143 : 137;
      kKnob(k, 'metal', rx, ry2, 15.6, 2.2, '#8a8070', { rz: 1.4, lump: 0.06, seed: 43 + i });
    }
    // Mossy footing and gravel.
    kMoss(k, -14, 14, 16, 11, 3.8, 8, 51);
    kRock(k, 'stone', 20, 8, 14, 6.4, 5.6, 6, '#b8ad96', 52, { lump: 0.26 });
    kTuft(k, 14, 14, 10, 1.4, 12, 53);
    return k.build();
  }

  // ---- cave, crypt and mine entrances -------------------------------------
  function buildCaveMouth() {
    const k = new ArchKit('stone', 471);
    // Deep dark mouth recess (behind the dungeon portal arch).
    kBlock(k, 'stone', 0, 95, -42, 132, 190, 30, '#241c12', { chamfer: 6, seed: 1, jitter: 0.2, topHex: '#2f2518', botHex: '#14100b' });
    kKnob(k, 'stone', 0, 178, -44, 60, '#1b150d', { ry: 50, rz: 34, lump: 0.06, smooth: true, segW: 10, segH: 6, seed: 2, top: '#2a2114', bottom: '#0e0a06' });
    kBlock(k, 'stone', 0, 190, -30, 90, 16, 8, '#3a2c1a', { chamfer: 3, seed: 3, topHex: '#54402a' });
    kBlock(k, 'stone', 0, 170, -26, 10, 52, 6, '#3a2c1a', { chamfer: 2.4, seed: 4, topHex: '#54402a' });

    // Stalactites and stalagmites around the opening.
    kPost(k, 'stone', -34, 242, -27, -34, 194, -27, 11, 1.6, '#a99f8b', { sides: 5, ridges: 1, ridgeAmp: 0.06, seed: 5, hi: '#d2c8b0', lo: '#6f6758' });
    kPost(k, 'stone', 28, 248, -26, 28, 208, -26, 9, 1.4, '#b8ae99', { sides: 5, ridges: 1, ridgeAmp: 0.06, seed: 6, hi: '#dfd5c0', lo: '#786f5e' });
    kPost(k, 'stone', -48, 4, -26, -48, 56, -26, 11, 1.8, '#c0b6a0', { sides: 5, ridges: 1, ridgeAmp: 0.06, seed: 7, hi: '#e8dec8', lo: '#837a68' });
    kPost(k, 'stone', 50, 4, -25, 50, 48, -25, 9.5, 1.6, '#b0a690', { sides: 5, ridges: 1, ridgeAmp: 0.06, seed: 8, hi: '#dcd2bc', lo: '#756d5c' });

    // Rock jambs (left and right) rising to a heavy overhanging lintel.
    const leftRocks = [
      [-130, 52, 2, 58, '#9a9182', 0.2, 0.6, 0.1, 1.15, 1.3, 1.0],
      [-134, 118, -8, 46, '#b0a795', 0.1, 1.2, 0.2, 1.1, 1.35, 1.0],
      [-140, 184, -18, 38, '#8e8574', 0.2, 0.8, 0.1, 1.1, 1.4, 1.0],
      [-122, 232, -30, 30, '#a9a08d', 0.3, 0.5, 0.2, 1.1, 1.2, 1.0]
    ];
    const rightRocks = [
      [128, 50, 0, 60, '#989080', 0.15, 1.4, 0.2, 1.15, 1.25, 1.0],
      [136, 116, -6, 48, '#aea491', 0.2, 0.3, 0.1, 1.1, 1.3, 1.0],
      [142, 182, -16, 40, '#908777', 0.1, 1.8, 0.2, 1.1, 1.35, 1.0],
      [124, 230, -28, 30, '#a8a08d', 0.25, 0.9, 0.1, 1.1, 1.25, 1.0]
    ];
    for (let i = 0; i < leftRocks.length; i++) {
      const r = leftRocks[i];
      kRock(k, 'stone', r[0], r[1], r[2], r[3] * r[8] * 0.95, r[3] * r[9] * 0.85, r[3] * r[10] * 0.9, r[4], 11 + i,
        { rotX: r[5], rotY: r[6], rotZ: r[7], lump: 0.3, segW: 6, segH: 4, top: colScaleHex(r[4], 1.14), bottom: colScaleHex(r[4], 0.7) });
    }
    for (let i = 0; i < rightRocks.length; i++) {
      const r = rightRocks[i];
      kRock(k, 'stone', r[0], r[1], r[2], r[3] * r[8] * 0.95, r[3] * r[9] * 0.85, r[3] * r[10] * 0.9, r[4], 15 + i,
        { rotX: r[5], rotY: r[6], rotZ: r[7], lump: 0.3, segW: 6, segH: 4, top: colScaleHex(r[4], 1.14), bottom: colScaleHex(r[4], 0.7) });
    }
    // Overhanging rock lintel and crown chunks.
    kBlock(k, 'stone', 0, 262, -16, 170, 52, 84, '#a69d8b', { chamfer: 12, rx: 0.14, rz: -0.06, seed: 21, jitter: 0.32, topHex: '#cdc3ad', botHex: '#6e6656' });
    kRock(k, 'stone', -82, 254, -10, 33, 31, 30, '#93897a', 22, { rotX: 0.2, rotY: 0.7, rotZ: 0.1, lump: 0.3, segW: 6, segH: 4 });
    kRock(k, 'stone', 84, 250, -8, 31, 30, 28, '#989080', 23, { rotX: 0.3, rotY: 0.3, rotZ: 0.2, lump: 0.3, segW: 6, segH: 4 });
    kBlock(k, 'stone', 10, 288, -22, 124, 38, 62, '#b7ad99', { chamfer: 10, rx: 0.12, rz: 0.05, seed: 24, jitter: 0.3, topHex: '#ded4be', botHex: '#7f7766' });
    kRock(k, 'stone', -18, 318, -22, 29, 22, 26, '#c2b8a3', 25, { rotX: 0.2, rotY: 0.6, rotZ: 0.1, lump: 0.3, segW: 6, segH: 4, top: '#e6dcc6' });

    // Moss caps and ivy curtains.
    kMoss(k, 4, 322, -18, 54, 6.4, 36, 31);
    kMoss(k, -112, 148, 16, 32, 4.8, 26, 32);
    kMoss(k, 118, 76, 22, 27, 4.4, 24, 33);
    kMoss(k, -132, 16, 18, 22, 4, 16, 34);
    kIvy(k, -58, 296, -6, 74, 0.1, 35, 9);
    kIvy(k, -40, 284, -4, 46, -0.08, 36, 7);
    kIvy(k, 64, 300, -4, 56, -0.12, 37, 8);
    kTuft(k, 84, 296, -2, 2.6, 14, 38);
    kTuft(k, -90, 286, -4, 1.2, 12, 39);

    // Glowing crystal clusters on the rock faces.
    const crystals = [
      [-156, 92, 22, 11, 16, 11, '#8fe6ff', 0.5, 0.2],
      [-143, 72, 30, 8, 12, 8, '#ffe9a8', 0.2, 0.3],
      [148, 148, 16, 12, 17, 12, '#ffd166', 0.8, 0.2],
      [160, 76, 24, 8, 12, 8, '#8fe6ff', 0.4, 0.2]
    ];
    for (let i = 0; i < crystals.length; i++) {
      const c = crystals[i];
      kRock(k, 'paint', c[0], c[1], c[2], c[3], c[4], c[5], c[6], 41 + i, {
        rotY: c[7], rotZ: c[8], lump: 0.28, segW: 4, segH: 3, smooth: false,
        top: colScaleHex(c[6], 1.28), bottom: colScaleHex(c[6], 0.72)
      });
    }

    // Scattered forecourt rocks.
    kRock(k, 'stone', -96, 10, 74, 21, 13, 17, '#b3a98f', 51, { rotX: 0.2, rotY: 0.6, rotZ: 0.15, lump: 0.3, segW: 5, segH: 3, top: '#d8ceb6', bottom: '#7f7562' });
    kRock(k, 'stone', 108, 9, 80, 16, 11, 14, '#a0957f', 52, { rotX: 0.15, rotY: 1.3, rotZ: 0.2, lump: 0.3, segW: 5, segH: 3, top: '#c4baa4', bottom: '#6f6654' });
    return k.build();
  }

  function buildCryptEntrance() {
    const k = new ArchKit('stone', 481);
    // Pale stone paving leading up to the doorway.
    kBlock(k, 'stone', 0, 2, 52, 210, 4, 80, '#c0bacb', { chamfer: 2, seed: 1, jitter: 0.18, topHex: '#d6d0df', botHex: '#8a84a0' });
    kBlock(k, 'stone', 0, 2, 98, 156, 4, 36, '#cac4d6', { chamfer: 2, seed: 2, jitter: 0.18, topHex: '#e0dae8', botHex: '#948eb0' });
    // Foundation and base plinth.
    kBlock(k, 'stone', 0, 7, -18, 360, 14, 188, '#8e89a0', { chamfer: 4.6, seed: 3, jitter: 0.26, topHex: '#a9a3b9', botHex: '#655f7c' });
    kBlock(k, 'stone', 0, 20, -18, 340, 16, 174, '#a9a3b9', { chamfer: 4.4, seed: 4, jitter: 0.24, topHex: '#c4becf', botHex: '#7d7792' });
    // Masonry facade walls flanking the doorway.
    for (let side = -1; side <= 1; side += 2) {
      kBlock(k, 'stone', side * 100, 140, -30, 120, 210, 60, '#c9c3d6', { chamfer: 6, seed: 7 + side, jitter: 0.28, topHex: '#e0dae8', botHex: '#9a94ac' });
      const pal1 = ['#c9c3d6', '#bcb6c9', '#d4cedf', '#b3adc0'];
      kCourseX(k, 'stone', side < 0 ? -160 : 40, side < 0 ? -40 : 160, 2.6, 46, 118, 7, pal1, { rows: 3, blockL: 30, chamfer: 2.2, seed: 11 + side });
      kCourseX(k, 'stone', side < 0 ? -160 : 40, side < 0 ? -40 : 160, 2.6, 118, 192, 7, pal1, { rows: 3, blockL: 30, chamfer: 2.2, seed: 17 + side });
      kCourseX(k, 'stone', side < 0 ? -160 : 40, side < 0 ? -40 : 160, 2.6, 192, 232, 7, pal1, { rows: 2, blockL: 30, chamfer: 2.2, seed: 23 + side });
    }
    // Dark doorway recess behind a carved stone arch ring.
    kBlock(k, 'stone', 0, 128, -38, 88, 200, 44, '#211c2e', { chamfer: 4, seed: 31, jitter: 0.16, topHex: '#2e2840', botHex: '#120e1c' });
    kKnob(k, 'stone', 0, 208, -40, 44, '#211c2e', { ry: 40, rz: 26, lump: 0.04, smooth: true, segW: 10, segH: 5, seed: 32, top: '#2e2840', bottom: '#120e1c' });
    kBlock(k, 'paint', 0, 104, -15.4, 20, 86, 2.6, '#5d5478', { chamfer: 1.4, seed: 33, jitter: 0.12, topHex: '#7a6ca0' });
    kBlock(k, 'paint', 0, 110, -14.2, 10, 46, 2.6, '#7d6fb0', { chamfer: 1.2, seed: 34, jitter: 0.1, topHex: '#9a8ac8' });
    kKnob(k, 'paint', 0, 130, -13.2, 17, '#ffe0a0', { ry: 5, rz: 2.4, lump: 0.06, smooth: true, segW: 8, segH: 3, seed: 35, top: '#fff2c0', bottom: '#d8a04a' });

    // Doorway jambs and arch ring blocks (lavender stone).
    const pal = ['#cfc9db', '#bdb7ca', '#ded8ea', '#b0aac4'];
    for (let side = -1; side <= 1; side += 2) {
      const jx = side * 62;
      kBlock(k, 'stone', jx, 84, 2, 24, 156, 48, '#c4becf', { chamfer: 4.4, seed: 41 + side, jitter: 0.24, topHex: '#e0dae8', botHex: '#948eb0' });
      kBlock(k, 'stone', jx, 168, 2, 34, 14, 54, '#ded8ea', { chamfer: 3.4, seed: 43 + side, jitter: 0.2, topHex: '#f6f0ff' });
      kBlock(k, 'stone', jx, 14, 2, 36, 12, 56, STONE_PLINTH, { chamfer: 3.2, seed: 45 + side, jitter: 0.2, topHex: '#c8bc9c' });
      kBlock(k, 'stone', jx, 96, 4, 12, 80, 20, '#bcb6c9', { chamfer: 2.4, seed: 47 + side, jitter: 0.18 });
    }
    kArch(k, 'stone', 0, 166, 4, 48, 62, 44, pal, { a0: 0, a1: Math.PI, count: 9, segs: 1, frontShade: 1.06 });
    kBlock(k, 'stone', 0, 240, 4, 28, 24, 48, '#e8c982', { chamfer: 4, seed: 51, jitter: 0.18, topHex: '#fff0b0' });
    kBlock(k, 'paint', 0, 240, 6.4, 14, 9, 3.4, '#fff0b0', { chamfer: 1.4, seed: 52, topHex: '#fffbe0' });

    // Entablature with glowing runes.
    kBlock(k, 'stone', 0, 272, -38, 300, 44, 92, '#c6c0d3', { chamfer: 5, seed: 55, jitter: 0.24, topHex: '#e6e0f0', botHex: '#9a94ac' });
    kBlock(k, 'stone', 0, 247, -38, 304, 10, 96, '#e8c982', { chamfer: 2.8, seed: 56, jitter: 0.18, topHex: '#fff0b0', botHex: '#a8894a' });
    kBlock(k, 'stone', 0, 264, 8.4, 140, 24, 2.6, '#8e86a2', { chamfer: 1.2, seed: 57, jitter: 0.12 });
    kBlock(k, 'paint', 0, 264, 9.6, 120, 12, 4, '#ffe0a0', { chamfer: 1.6, seed: 58, topHex: '#fff6d8' });
    for (let s = -1; s <= 1; s += 2) {
      kBlock(k, 'paint', s * 70, 264, 9.6, 60, 8, 4, '#ffe9c0', { chamfer: 1.4, seed: 59 + s, topHex: '#fffbe8' });
    }

    // Stepped pediment with a golden sun-eye medallion.
    kBlock(k, 'stone', 0, 308, -40, 210, 34, 72, '#bfb9cc', { chamfer: 5, seed: 61, jitter: 0.22, topHex: '#ded8e8', botHex: '#8a84a0' });
    kBlock(k, 'stone', 0, 338, -40, 150, 30, 64, '#c8c2d5', { chamfer: 4.6, seed: 62, jitter: 0.2, topHex: '#e6e0f0', botHex: '#9a94ac' });
    kBlock(k, 'stone', 0, 366, -40, 80, 28, 54, '#d2ccdf', { chamfer: 4, seed: 63, jitter: 0.18, topHex: '#efe9fa', botHex: '#a39db6' });
    kKnob(k, 'metal', 0, 396, -26, 15, '#e8c982', { ry: 15, rz: 10, lump: 0.04, smooth: true, segW: 10, segH: 5, seed: 64, top: '#fff0b0', bottom: '#a8894a' });
    kKnob(k, 'metal', 0, 308, -4.6, 22, '#e8c982', { ry: 22, rz: 4, lump: 0.03, smooth: true, segW: 10, segH: 4, seed: 65, top: '#fff0b0', bottom: '#a8894a' });
    kKnob(k, 'stone', 0, 308, -1.2, 15, '#5b5470', { ry: 15, rz: 2.4, lump: 0.02, smooth: true, segW: 8, segH: 3, seed: 66, top: '#6e6684' });
    kKnob(k, 'metal', 0, 308, 0.2, 7, '#ffe9b0', { ry: 7, rz: 2, lump: 0.02, smooth: true, segW: 6, segH: 3, seed: 67, top: '#fffbe8' });

    // Tall flanking columns.
    for (let side = -1; side <= 1; side += 2) {
      const cx = side * 132;
      kBlock(k, 'stone', cx, 32, -10, 60, 28, 60, STONE_PLINTH, { chamfer: 4.6, seed: 71 + side, jitter: 0.22, topHex: '#d8ccb0' });
      kPost(k, 'stone', cx, 46, -10, cx, 276, -10, 26, 23, '#cfc9db', { sides: 8, ridges: 1, ridgeAmp: 0.025, seed: 73 + side, hi: '#eee8f4', lo: '#938ca8' });
      kPost(k, 'stone', cx, 111, -10, cx, 119, -10, 27, 27, '#b3adc0', { sides: 8, ridges: 1, ridgeAmp: 0.015, seed: 75 + side, hi: '#d6d0e2', lo: '#7a7394' });
      kPost(k, 'stone', cx, 206, -10, cx, 214, -10, 25, 25, '#b3adc0', { sides: 8, ridges: 1, ridgeAmp: 0.015, seed: 77 + side, hi: '#d6d0e2', lo: '#7a7394' });
      kBlock(k, 'stone', cx, 286, -10, 58, 22, 58, '#ded8ea', { chamfer: 4.4, seed: 79 + side, jitter: 0.2, topHex: '#f6f0ff', botHex: '#a9a3b9' });
      kBlock(k, 'stone', cx, 301, -10, 40, 10, 40, '#cfc9db', { chamfer: 3.2, seed: 81 + side, jitter: 0.16, topHex: '#eee8f4' });
      kMoss(k, cx, 47, 2, 26, 4.2, 22, 83 + side);
      kIvy(k, cx + side * 4, 274, 12, 52, 0.12 * side, 85 + side, 8);
    }

    // Weathered boulders at the base and moss on the entablature.
    kRock(k, 'stone', -172, 12, 44, 21, 16, 18, '#b3adc0', 91, { rotX: 0.25, rotY: 0.5, rotZ: 0.2, lump: 0.28, segW: 5, segH: 3, top: '#d8d2e2', bottom: '#7f7994' });
    kRock(k, 'stone', 178, 11, 40, 17, 14, 16, '#a7a1b4', 92, { rotX: 0.2, rotY: 1.2, rotZ: 0.3, lump: 0.28, segW: 5, segH: 3, top: '#cdc7da', bottom: '#777188' });
    kMoss(k, -80, 296, -30, 40, 5, 30, 93);
    kMoss(k, 128, 21, 32, 27, 4.4, 24, 94);
    kTuft(k, 104, 20, 44, 2.2, 13, 95);
    kTuft(k, -118, 20, 30, 1.4, 12, 96);
    return k.build();
  }

  function buildMineEntrance() {
    const k = new ArchKit('timber', 491);
    // Dark adit mouth with rounded roof.
    kBlock(k, 'stone', 0, 75, -22, 122, 150, 34, '#241b10', { chamfer: 6, seed: 1, jitter: 0.2, topHex: '#30251a', botHex: '#120d07' });
    kKnob(k, 'stone', 0, 148, -25, 60, '#241b10', { ry: 44, rz: 26, lump: 0.05, smooth: true, segW: 10, segH: 6, seed: 2, top: '#30251a', bottom: '#120d07' });
    kBlock(k, 'stone', 0, 196, -8, 80, 14, 8, '#3b2c1a', { chamfer: 3, seed: 3, topHex: '#564128' });

    // Heavy timber posts with grain grooves, iron straps and braces around the mouth.
    for (let side = -1; side <= 1; side += 2) {
      const px = side * 82;
      kPost(k, 'timber', px, 2, 6, px, 176, 6, 15, 12.5, '#9c6c3e', { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 5 + side, hi: '#c89658', lo: '#5f3e1e' });
      kPost(k, 'timber', px + side * 4, 10, 7, px + side * 4, 160, 7, 6.5, 5.5, '#825731', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 7 + side, hi: '#a87746', lo: '#4a3014' });
      kBlock(k, 'timber', px - 4, 90, 20.4, 3.6, 138, 1.8, '#6f4520', { chamfer: 0.9, seed: 9 + side, jitter: 0.1 });
      kBlock(k, 'timber', px + 4, 90, 20.4, 3.6, 130, 1.8, '#6f4520', { chamfer: 0.9, seed: 11 + side, jitter: 0.1 });
      kBlock(k, 'metal', px, 172, 20.2, 42, 10, 5, '#5b5245', { chamfer: 1.6, seed: 13 + side, jitter: 0.12, topHex: '#7a7060' });
      kKnob(k, 'metal', px - 14, 172, 23, 2.6, '#8a8070', { rz: 1.5, lump: 0.06, seed: 15 + side });
      kKnob(k, 'metal', px + 14, 172, 23, 2.6, '#8a8070', { rz: 1.5, lump: 0.06, seed: 17 + side });
      // Diagonal braces from the posts up to the lintel.
      kPost(k, 'timber', px + side * 2, 110, 8, px - side * 48, 188, 8, 7.4, 6, '#7d5330', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 19 + side, hi: '#a87746', lo: '#4a3014' });
    }
    // Log lintel beam across the posts with rounded ends and a plank over-beam.
    kPost(k, 'timber', -108, 192, 6, 108, 192, 6, 15, 15, '#a87746', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 21, hi: '#d2a064', lo: '#6f4520' });
    kKnob(k, 'timber', -110, 192, 6, 16.4, '#b8935c', { ry: 16.4, rz: 16.4, lump: 0.12, seed: 22, top: '#e0b477', bottom: '#8a6230' });
    kKnob(k, 'timber', 110, 192, 6, 16.4, '#b8935c', { ry: 16.4, rz: 16.4, lump: 0.12, seed: 23, top: '#e0b477', bottom: '#8a6230' });
    kBlock(k, 'timber', 0, 202, 6, 196, 10, 34, '#7f5430', { chamfer: 2.6, seed: 24, jitter: 0.22, topHex: '#a87746', botHex: '#54351a' });
    kBlock(k, 'timber', 0, 221, -5, 186, 20, 28, '#946438', { chamfer: 3.6, seed: 25, jitter: 0.24, topHex: '#b8935c', botHex: '#5f3e1e' });

    // Sloped plank roof over the adit.
    kBlock(k, 'timber', 0, 238, 10, 176, 12, 72, '#8a5c33', { chamfer: 2.6, rx: 0.24, seed: 31, jitter: 0.22, topHex: '#a87746', botHex: '#5f3e1e' });
    kBlock(k, 'timber', 0, 244.4, 8.4, 176, 7, 72, '#a87746', { chamfer: 2, rx: 0.24, seed: 32, jitter: 0.18, topHex: '#c89658', botHex: '#6f4520' });

    // Tall timber A-frame headframe converging above the roof.
    for (let side = -1; side <= 1; side += 2) {
      kPost(k, 'timber', side * 130, 2, -6, 0, 356, -4, 11, 6, '#966238', { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 35 + side, hi: '#c89658', lo: '#5a381c' });
      kPost(k, 'timber', side * 126, 6, -6, side * 4, 344, -4, 4.8, 2.8, '#7d5330', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 37 + side, hi: '#a87746', lo: '#4a3014' });
    }
    kPost(k, 'timber', -56, 224, -4, 56, 224, -4, 6.4, 6.4, '#8a5c33', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 39, hi: '#b4854e', lo: '#54351a' });
    kPost(k, 'timber', -39, 294, -4, 39, 294, -4, 5.2, 5.2, '#a87746', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 40, hi: '#c89658', lo: '#6f4520' });
    kKnob(k, 'timber', -57.5, 224, -4, 7.4, '#a87746', { ry: 7.4, rz: 7.4, lump: 0.12, seed: 41 });
    kKnob(k, 'timber', 57.5, 224, -4, 7.4, '#a87746', { ry: 7.4, rz: 7.4, lump: 0.12, seed: 42 });
    kBlock(k, 'timber', 0, 350, -4, 26, 14, 24, '#b8935c', { chamfer: 3, seed: 43, jitter: 0.2, topHex: '#d6ab72' });
    kBlock(k, 'timber', 0, 362, -4, 22, 10, 22, '#d2ab72', { chamfer: 2.6, seed: 44, jitter: 0.18, topHex: '#efcf94' });

    // Pulley wheel at the peak with hub, spokes and golden crank handle.
    kPost(k, 'metal', 0, 348, -4, 0, 370, -4, 3.4, 2.8, '#6b5638', { sides: 5, ridges: 0, ridgeAmp: 0, seed: 45, hi: '#9a8452', lo: '#3a2d18' });
    kKnob(k, 'metal', 0, 376, -4, 27, '#c9a45a', { ry: 27, rz: 5.6, lump: 0.03, smooth: true, segW: 12, segH: 4, seed: 46, top: '#e8c47a', bottom: '#8a6a30' });
    for (let s = 0; s < 3; s++) {
      kBlock(k, 'metal', 0, 376, 2.4, 3.6, 46, 2.2, '#e0c07a', { chamfer: 1, rz: s * PI / 3, seed: 47 + s, jitter: 0.1, topHex: '#fbe9a0' });
    }
    kKnob(k, 'metal', 0, 376, 2.8, 10.5, '#7b5a35', { ry: 10.5, rz: 4, lump: 0.05, smooth: true, segW: 8, segH: 3, seed: 51, top: '#a8885a' });
    kBlock(k, 'metal', 0, 376, 3.6, 42, 5.4, 2.8, '#ffd166', { chamfer: 1.6, rz: 0.7, seed: 52, jitter: 0.1, topHex: '#fff2b0' });

    // Ore cart parked beside the adit with a golden ore heap.
    kBlock(k, 'timber', 112, 28, 52, 52, 26, 46, '#93633a', { chamfer: 5, seed: 55, jitter: 0.24, topHex: '#b4854e', botHex: '#54351a' });
    kBlock(k, 'timber', 112, 45, 52, 56, 6, 50, '#b4854e', { chamfer: 2.6, seed: 56, jitter: 0.18, topHex: '#d6a86a' });
    kBlock(k, 'paint', 112, 47.4, 52, 46, 3, 40, '#3f2e1a', { chamfer: 1.4, seed: 57, topHex: '#5a452a' });
    const ores = [
      [102, 54, 52, 9, '#ffd166', 1.0], [120, 53, 48, 8, '#ffb066', 0.85],
      [116, 55, 60, 7, '#ffe9a0', 0.9], [108, 57, 46, 5.5, '#ffd166', 0.8], [124, 56, 58, 5, '#ffe9a0', 0.8]
    ];
    for (let i = 0; i < ores.length; i++) {
      const o = ores[i];
      kRock(k, 'paint', o[0], o[1], o[2], o[3] * o[5], o[3] * 0.85, o[3] * 0.8, o[4], 61 + i, { lump: 0.32, segW: 5, segH: 3, smooth: false, top: colScaleHex(o[4], 1.25), bottom: colScaleHex(o[4], 0.72) });
    }
    const wheelPos = [[94, 12, 35], [94, 12, 69], [130, 12, 35], [130, 12, 69]];
    for (let i = 0; i < wheelPos.length; i++) {
      const w = wheelPos[i];
      kKnob(k, 'metal', w[0], w[1], w[2], 10, '#4f4a44', { ry: 10, rz: 10, lump: 0.04, smooth: true, segW: 9, segH: 4, seed: 67 + i, top: '#7a746c', bottom: '#2f2c26' });
      kKnob(k, 'metal', w[0], w[1], w[2], 5.4, '#8a6a3a', { ry: 5.4, rz: 5.4, lump: 0.06, smooth: true, segW: 6, segH: 3, seed: 71 + i });
      kKnob(k, 'metal', w[0], w[1], w[2], 2.6, '#b8935c', { ry: 2.6, rz: 2.6, lump: 0.06, smooth: true, segW: 5, segH: 2, seed: 75 + i });
    }

    // Rail track emerging from the mouth toward the portal arch.
    for (let side = -1; side <= 1; side += 2) {
      kBlock(k, 'metal', side * 18, 5, 10, 5, 5, 46, '#8b8f96', { chamfer: 1.6, seed: 79 + side, jitter: 0.14, topHex: '#b0b4ba', botHex: '#55595f' });
    }
    for (let i = 0; i < 4; i++) {
      kBlock(k, 'timber', 0, 3.5, -2 + i * 12, 48, 5, 9, '#6f5232', { chamfer: 1.6, seed: 81 + i, jitter: 0.18, topHex: '#8a6a45' });
    }

    // Rock buttresses with amber ore crystals.
    const rocks = [
      [-168, 44, 0, 50, '#9b8f7a'], [-186, 104, -20, 38, '#b0a48f'], [-152, 152, -34, 30, '#8f836d'],
      [170, 46, 2, 52, '#a89b84'], [190, 108, -18, 36, '#b8ac96'], [156, 150, -30, 28, '#93876f']
    ];
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i];
      kRock(k, 'stone', r[0], r[1], r[2], r[3] * 1.12, r[3] * 1.3, r[3] * 0.96, r[4], 91 + i, {
        rotX: 0.15, rotY: i * 0.8, rotZ: 0.1, lump: 0.3, segW: 6, segH: 4,
        top: colScaleHex(r[4], 1.14), bottom: colScaleHex(r[4], 0.7)
      });
    }
    const crystals = [
      [-168, 84, 26, 13, 17, 12, '#ffd166'], [-142, 52, 32, 9, 13, 9, '#ffb066'],
      [172, 86, 22, 12, 16, 11, '#ffd166'], [192, 64, 26, 8, 12, 8, '#ffe9a0']
    ];
    for (let i = 0; i < crystals.length; i++) {
      const c = crystals[i];
      kRock(k, 'paint', c[0], c[1], c[2], c[3], c[4], c[5], c[6], 101 + i, { rotY: 0.4 + i * 0.2, rotZ: 0.2, lump: 0.3, segW: 4, segH: 3, smooth: false, top: colScaleHex(c[6], 1.26), bottom: colScaleHex(c[6], 0.74) });
    }

    // Moss, ivy and tufts.
    kMoss(k, 172, 86, 20, 38, 5, 32, 111);
    kMoss(k, -164, 42, 20, 29, 4.6, 27, 112);
    kIvy(k, -62, 180, 20, 66, 0.14, 113, 9);
    kIvy(k, -58, 172, 19, 44, -0.1, 114, 7);
    kIvy(k, 62, 168, 20, 48, -0.14, 115, 8);
    kMoss(k, 0, 250, 14, 40, 4.2, 29, 116);
    kTuft(k, 46, 250, 20, 2.3, 14, 117);
    kTuft(k, -74, 20, 18, 1.3, 12, 118);
    return k.build();
  }

  function buildCampfire() {
    const k = new ArchKit('stone', 501);
    const stoneCols = ['#9a9381', '#7f7868', '#a8a08d', '#867f6e'];
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8;
      const sx = Math.cos(a) * 88, sz = Math.sin(a) * 88;
      kRock(k, 'stone', sx, 15, sz, 22, 19, 22, stoneCols[i % 4], 3 + i, {
        rotX: 0.25, rotY: a, rotZ: 0.18, lump: 0.3, segW: 5, segH: 3,
        top: colScaleHex(stoneCols[i % 4], 1.14), bottom: colScaleHex(stoneCols[i % 4], 0.74)
      });
    }
    kPost(k, 'timber', -75, 24, 0, 75, 26, 0, 8, 7, '#7a4e28', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 11, hi: '#b0804a', lo: '#3f2812' });
    kPost(k, 'timber', -58, 29, -6, 60, 31, 30, 7, 7, '#8a5a30', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 12, hi: '#c09058', lo: '#442c14' });
    kPost(k, 'timber', -60, 30, -32, 58, 32, -8, 7, 7, '#6b4322', { sides: 5, ridges: 1, ridgeAmp: 0.04, seed: 13, hi: '#9a6a3a', lo: '#38220f' });
    kPost(k, 'stone', 0, 0, 0, 0, 13, 0, 34, 28, '#5c4a2c', { sides: 8, ridges: 1, ridgeAmp: 0.03, seed: 14, hi: '#8a6f48', lo: '#2a2112' });
    kKnob(k, 'paint', 0, 25.4, 0, 22, '#ff923a', { ry: 3.2, rz: 22, lump: 0.02, smooth: true, segW: 9, segH: 3, seed: 15, top: '#ffd86a', bottom: '#e05a1e' });
    kKnob(k, 'paint', 0, 26.4, 0, 12, '#ffe36a', { ry: 2.6, rz: 12, lump: 0.02, smooth: true, segW: 7, segH: 3, seed: 16, top: '#fff6c0', bottom: '#ffb84a' });
    for (let i = 0; i < 3; i++) {
      const ea = i * TAU / 3 + 0.6;
      kKnob(k, 'paint', Math.cos(ea) * 28, 28 + i * 2, Math.sin(ea) * 28, 5, '#ff923a', { ry: 3.6, rz: 5, lump: 0.28, seed: 17 + i, top: '#ffd86a', bottom: '#e05a1e' });
    }
    return k.build();
  }

  function buildBrazier() {
    const k = new ArchKit('stone', 511);
    // Stone plinth and tapered pedestal shaft.
    kBlock(k, 'stone', 0, 5, 0, 66, 10, 66, '#8a806c', { chamfer: 4.4, seed: 1, jitter: 0.24, topHex: '#b0a48c', botHex: '#5e5646' });
    kPost(k, 'stone', 0, 9, 0, 0, 70, 0, 28, 22, '#9a917d', { sides: 6, ridges: 1, ridgeAmp: 0.04, seed: 2, hi: '#bcb098', lo: '#655c4a' });
    // Flaring stone bowl and rolled rim ring.
    kPost(k, 'stone', 0, 70, 0, 0, 110, 0, 36, 52, '#7d7462', { sides: 8, ridges: 0, ridgeAmp: 0, seed: 3, hi: '#a59b85', lo: '#4f483a' });
    kPost(k, 'stone', 0, 106, 0, 0, 120, 0, 56, 55, '#978c72', { sides: 8, ridges: 1, ridgeAmp: 0.015, seed: 4, hi: '#c8bca0', lo: '#6f6553' });
    // Glowing ember bed inside the bowl.
    kKnob(k, 'paint', 0, 121.4, 0, 45, '#ff923a', { ry: 4.8, rz: 45, lump: 0.02, smooth: true, segW: 10, segH: 4, seed: 5, top: '#ffe36a', bottom: '#e05a1e' });
    kKnob(k, 'paint', 0, 122.8, 0, 21, '#ffe36a', { ry: 3.4, rz: 21, lump: 0.02, smooth: true, segW: 8, segH: 3, seed: 6, top: '#fff6c0', bottom: '#ffb84a' });
    // Iron fire-grate bars resting over the embers.
    kPost(k, 'metal', -44, 128, -8, 44, 131, 8, 4.2, 3.6, '#5e5647', { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 7, hi: '#8a8172', lo: '#2f2b24' });
    kPost(k, 'metal', -40, 129.6, 10, 42, 128.6, -10, 3.8, 3.4, '#5e5647', { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 8, hi: '#8a8172', lo: '#2f2b24' });
    kKnob(k, 'metal', -45, 128, -8.4, 4.6, '#6f6658', { lump: 0.1, seed: 9 });
    kKnob(k, 'metal', 45, 131, 8.4, 4.6, '#6f6658', { lump: 0.1, seed: 10 });
    // Broken stone fragment and a weathered rock beside the brazier.
    kBlock(k, 'stone', -42, 25, 20, 15, 30, 15, '#8f8570', { chamfer: 5, rx: 0.24, ry: 0.4, rz: 0.16, seed: 11, jitter: 0.28, topHex: '#b0a48c', botHex: '#5e5646' });
    kMoss(k, -42, 39, 20, 8, 3, 6.4, 12);
    kRock(k, 'stone', 42, 8, 18, 9.6, 8.4, 9, '#b7ac94', 13, { lump: 0.28, segW: 5, segH: 3, top: '#d8ccb0', bottom: '#7f7560' });
    return k.build();
  }

  function buildGenericProp() {
    const k = new ArchKit('stone', 521);
    // Weathered stone trunk with a mossy conical cap.
    kPost(k, 'stone', 0, 0, 0, 0, 70, 0, 22, 16, '#8f8672', { sides: 6, ridges: 1, ridgeAmp: 0.06, seed: 1, hi: '#b8ad93', lo: '#5e5545' });
    kPost(k, 'stone', 0, 60, 0, 0, 72, 0, 28, 24, '#7fa06a', { sides: 6, ridges: 1, ridgeAmp: 0.05, seed: 2, hi: '#a8cc86', lo: '#3f7233' });
    kPost(k, 'stone', 0, 70, 0, 0, 118, 0, 24, 1.6, '#6f8f5a', { sides: 6, ridges: 0, ridgeAmp: 0, seed: 3, hi: '#9bc978', lo: '#3f7233' });
    kMoss(k, -12, 8, 12, 10, 3.4, 8, 4);
    return k.build();
  }

  // ---- hedged farm field hedge piece (one 100px segment) -------------------
  // Soft lumpy bush masses chained along the segment, with berry blossoms and
  // leafy side lobes — no boxy core.
  function buildHedge() {
    const mesh = new RawMesh();
    const greens = ['#4a8c3a', '#5ea043', '#3f7a30', '#6fb04a', '#57a03e'];
    const tops = ['#7db85c', '#8fc468', '#6ba94e'];
    for (let i = 0; i < 7; i++) {
      const lx = -44 + i * 14.6;
      const r = 15 + ((i * 7) % 5) * 1.5;
      const y = 22 + ((i * 3) % 4) * 2;
      const lz = ((i * 5) % 7 - 3) * 2.4;
      addBlob(mesh, {
        x: lx, y: y, z: lz, rx: r * 1.08, ry: r * 0.92, rz: r * 0.95,
        rotY: i * 0.73, rotX: (hash(i, 2, 811) - 0.5) * 0.3, lump: 0.22, seed: 812 + i,
        segW: 4, segH: 3, color: greens[i % greens.length],
        top: tops[i % tops.length], bottom: '#2e6027'
      });
    }
    // Front and rear lower lobes fill the base of the hedge.
    for (let k = 0; k < 6; k++) {
      const lx = -40 + k * 16;
      addBlob(mesh, {
        x: lx, y: 12, z: (k % 2 ? 9 : -9), rx: 11, ry: 9, rz: 10,
        rotY: k * 0.5, lump: 0.22, seed: 821 + k, segW: 3, segH: 2,
        color: greens[(k + 2) % greens.length], top: tops[(k + 1) % tops.length], bottom: '#2b5c26'
      });
    }
    // Berry blossoms dotted over the hedge.
    const berries = [
      [-38, 35, 9, '#e0524a'], [-22, 39, -6, '#f4c64e'], [-4, 40, 8, '#e0524a'],
      [14, 37, -8, '#f4c64e'], [34, 34, 7, '#e0524a'], [-10, 31, 12, '#f4c64e'],
      [26, 44, 4, '#f4c64e']
    ];
    for (let k = 0; k < berries.length; k++) {
      const b = berries[k];
      addBlob(mesh, {
        x: b[0], y: b[1], z: b[2], rx: 3.4, ry: 2.6, rz: 3.4, lump: 0.1, seed: 841 + k,
        segW: 3, segH: 2, color: b[3], top: '#fff0b0', bottom: b[3]
      });
    }
    return mergeParts([rawPart(mesh.geometry(), 'foliage')], 'foliage');
  }

  // ---- abandoned cart ------------------------------------------------------
  function buildAbandonedCart() {
    const k = new ArchKit('timber', 531);
    // Cart bed and plank sides, tilted slightly on the uneven ground.
    kBlock(k, 'timber', 0, 34, 0, 88, 12, 48, '#9c6b3b', { chamfer: 4.6, rz: 0.06, seed: 1, jitter: 0.26, topHex: '#c08a54', botHex: '#5f3e1c' });
    kBlock(k, 'timber', 0, 26.5, 0, 84, 6, 44, '#7a5330', { chamfer: 2.8, rz: 0.06, seed: 2, jitter: 0.2 });
    for (let sz = -1; sz <= 1; sz += 2) {
      kBlock(k, 'timber', 0, 40, sz * 23, 90, 16, 6, sz > 0 ? '#b8854c' : '#a9793f', { chamfer: 2.6, rz: 0.06, seed: 3 + sz, jitter: 0.22, topHex: sz > 0 ? '#d6a66a' : '#c8965a' });
    }
    kBlock(k, 'timber', -44, 40, 0, 8, 44, 46, '#b8854c', { chamfer: 3, rz: 0.06, seed: 5, jitter: 0.24, topHex: '#d6a66a' });
    kBlock(k, 'timber', 43, 38, 0, 8, 36, 46, '#a9793f', { chamfer: 3, rz: 0.06, seed: 6, jitter: 0.24, topHex: '#c8965a' });
    // Axle beams.
    for (let sx = -1; sx <= 1; sx += 2) {
      kPost(k, 'timber', sx * 24, 24, -24, sx * 24, 24, 24, 4, 4, '#6b4423', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 7 + sx, hi: '#8a6235', lo: '#3f2812' });
      kKnob(k, 'timber', sx * 24, 24, 24, 4.1, '#8a6235', { ry: 4.1, rz: 4.1, lump: 0.1, seed: 8 + sx, top: '#b8854c', bottom: '#4a3014' });
      kKnob(k, 'timber', sx * 24, 24, -24, 4.1, '#8a6235', { ry: 4.1, rz: 4.1, lump: 0.1, seed: 9 + sx, top: '#b8854c', bottom: '#4a3014' });
    }
    // Two tall wheels on the left axle with iron rims, hubs and wooden spokes.
    for (let sz = -1; sz <= 1; sz += 2) {
      const wx = -26, wy = 17, wz = sz * 27;
      kKnob(k, 'metal', wx, wy, wz, 18.8, '#5b5245', { ry: 18.8, rz: 1.8, lump: 0.03, smooth: true, segW: 10, segH: 4, seed: 11 + sz, top: '#8a8172', bottom: '#2f2b24' });
      kKnob(k, 'timber', wx, wy, wz, 16.6, '#8a6235', { ry: 16.6, rz: 3.4, lump: 0.04, smooth: true, segW: 10, segH: 4, seed: 13 + sz, top: '#b8854c', bottom: '#5f3e1c' });
      kKnob(k, 'timber', wx, wy, wz + sz * 4, 5.8, '#b8854c', { ry: 5.8, rz: 2.6, lump: 0.06, smooth: true, segW: 6, segH: 3, seed: 15 + sz, top: '#d6a66a' });
      for (let sp = 0; sp < 4; sp++) {
        const a = sp * PI / 4 + 0.4;
        kBlock(k, 'timber', wx + Math.cos(a) * 6, wy + Math.sin(a) * 6, wz + sz * 3.4, 2.8, 24, 2.2, '#a9793f', { chamfer: 0.9, rz: a, seed: 17 + sp + sz * 2, jitter: 0.1 });
      }
    }
    // A wheel fallen off the right axle, lying against the cart.
    kRock(k, 'metal', 58, 14, 34, 16.2, 16.2, 1.8, '#5b5245', 21, { rotX: 1.25, rotY: 0.5, rotZ: 0.3, lump: 0.03, smooth: true, segW: 10, segH: 4, top: '#8a8172', bottom: '#2f2b24' });
    kRock(k, 'timber', 58, 14, 34, 14.2, 14.2, 3.2, '#8a6235', 22, { rotX: 1.25, rotY: 0.5, rotZ: 0.3, lump: 0.04, smooth: true, segW: 10, segH: 4, top: '#b8854c', bottom: '#5f3e1c' });
    // Broken draught shafts resting on the ground.
    kPost(k, 'timber', 28, 31, 10, 104, 22, 18, 3.6, 2.4, '#966238', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 23, hi: '#c89658', lo: '#5f3e1e' });
    kKnob(k, 'timber', 104, 22, 18, 2.7, '#b8854c', { ry: 2.7, rz: 2.7, lump: 0.1, seed: 231, top: '#d8a66a', bottom: '#54351a' });
    kPost(k, 'timber', 28, 31, -10, 104, 22, -18, 3.6, 2.4, '#966238', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 24, hi: '#c89658', lo: '#5f3e1e' });
    kKnob(k, 'timber', 104, 22, -18, 2.7, '#b8854c', { ry: 2.7, rz: 2.7, lump: 0.1, seed: 241, top: '#d8a66a', bottom: '#54351a' });
    kPost(k, 'timber', 90, 9, -12, 108, 12, 12, 3.4, 2.8, '#7a5330', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 25, hi: '#a4763f', lo: '#4a3014' });
    kKnob(k, 'timber', 90, 9, -12, 3.1, '#966238', { ry: 3.1, rz: 3.1, lump: 0.1, seed: 251, top: '#b8854c', bottom: '#4a3014' });
    kKnob(k, 'timber', 108, 12, 12, 2.8, '#966238', { ry: 2.8, rz: 2.8, lump: 0.1, seed: 252, top: '#b8854c', bottom: '#4a3014' });
    // Spilled cargo crates and hay.
    kBlock(k, 'timber', 16, 12, 44, 30, 24, 28, '#b98a52', { chamfer: 4.6, rx: 0.15, ry: 0.5, rz: 0.1, seed: 31, jitter: 0.24, topHex: '#d8aa6a', botHex: '#6f4e26' });
    kBlock(k, 'timber', 32, 9, -46, 24, 18, 22, '#a9793f', { chamfer: 4.2, rx: 0.2, ry: -0.4, rz: 0.1, seed: 32, jitter: 0.22, topHex: '#c8965a', botHex: '#6f4e26' });
    kRock(k, 'thatch', -14, 13, 44, 15, 11, 12, '#c9ad6a', 33, { rotX: 0.2, rotY: 0.6, rotZ: 0.1, lump: 0.28, segW: 5, segH: 3, top: '#e6c986', bottom: '#9a7c3a' });
    kRock(k, 'thatch', 8, 8, 58, 10, 8, 10, '#d9c27c', 34, { rotX: 0.3, rotY: 0.2, rotZ: 0.2, lump: 0.28, segW: 5, segH: 3, top: '#f2dc94', bottom: '#a8893c' });
    for (let i = 0; i < 4; i++) {
      const bx = 22 + i * 8, bz = 52 - i * 9;
      kPost(k, 'thatch', bx, 4, bz, bx + 3, 18 + (i % 2) * 4, bz + 3, 4.2, 1.2, '#d9bd60', { sides: 4, ridges: 0, ridgeAmp: 0, seed: 35 + i, hi: '#f2dc94', lo: '#9a7c3a' });
      kKnob(k, 'thatch', bx + 3, 18 + (i % 2) * 4, bz + 3, 1.4, '#f0d888', { ry: 1.5, rz: 1.4, lump: 0.1, seed: 351 + i, top: '#fff4bc', bottom: '#c0a052' });
    }
    kMoss(k, -34, 38, 14, 15, 4, 12, 41);
    kMoss(k, 18, 42, -22, 12, 3.6, 9, 42);
    kTuft(k, 44, 8, 30, 1.5, 13, 43);
    return k.build();
  }

  // ---- roadside stone arch -------------------------------------------------
  function buildRoadArch() {
    const k = new ArchKit('stone', 541);
    const springY = 196, archR = 96;
    for (let side = -1; side <= 1; side += 2) {
      const px = side * 104;
      // Rounded stepped plinth, pedestal ring and fluted shaft.
      kBlock(k, 'stone', px, 20, 0, 42, 40, 46, '#a59d86', { chamfer: 6, seed: 1 + side, jitter: 0.28, topHex: '#c8bea2', botHex: '#6f6755' });
      kBlock(k, 'stone', px, 43, 0, 32, 8, 38, '#c6bea2', { chamfer: 2.8, seed: 3 + side, jitter: 0.2, topHex: '#e2d6b8', botHex: '#8f8672' });
      kPost(k, 'stone', px, 47, 0, px, 178, 0, 15.4, 12.4, '#b3ab93', { sides: 8, ridges: 1, ridgeAmp: 0.028, phase: 0.6, seed: 5 + side, hi: '#e0d6b8', lo: '#7f7660' });
      kPost(k, 'stone', px, 174, 0, px, 191, 0, 15.8, 15.4, '#978f79', { sides: 8, ridges: 1, ridgeAmp: 0.02, seed: 7 + side, hi: '#c2b89b', lo: '#6f6755' });
      kBlock(k, 'stone', px, 196, 0, 36, 10, 38, '#c6bea2', { chamfer: 3.4, seed: 9 + side, jitter: 0.24, topHex: '#e2d6b8', botHex: '#8f8672' });
      // Moss caps, creeping patches and grass on the piers.
      kMoss(k, px, 201, 0, 16, 3.8, 16, 11 + side);
      kMoss(k, px, 96, 18, 7.5, 20, 4.6, 13 + side, { rotZ: 0.05 });
      kMoss(k, px, 16, 20, 8, 4.2, 6, 15 + side, { rotY: 0.4 * side });
      kTuft(k, px + side * 10, 10, 26, 1.2, 13, 17 + side);
      kRock(k, 'stone', px + side * 13, 8, 22, 8, 7, 8, '#b8ad96', 19 + side, { lump: 0.32, rotY: 0.4 * side, top: '#d8ccb0', bottom: '#7a715e' });
    }
    // Arched span with true curved voussoirs, stone key block and moss shoulders.
    kArch(k, 'stone', 0, springY, 0, 84, 108, 36, ['#b3ab93', '#a59d86', '#c6bea2', '#978f79', '#b3ab93', '#d2c8aa', '#a59d86', '#c6bea2', '#978f79', '#b3ab93', '#c6bea2'], { a0: 0, a1: Math.PI, count: 11, segs: 1, frontShade: 1.05 });
    // Crown keystone projecting proud of the ring.
    kBlock(k, 'stone', 0, springY + archR + 1, 0, 30, 34, 41, '#d9cfb0', { chamfer: 4.4, seed: 31, jitter: 0.24, topHex: '#efe2bf', botHex: '#978f79' });
    kMoss(k, 0, springY + archR + 19, 0, 13, 3.4, 13, 33);
    kTuft(k, 6, springY + archR + 21, 8, 0.4, 13, 34);
    // Moss on the voussoir shoulders and ivy trailing down the faces.
    for (let w = 0; w < 11; w++) {
      if (w === 3 || w === 7) {
        const a = (w + 0.5) / 11 * Math.PI;
        const mx = Math.cos(a) * 108, my = springY + Math.sin(a) * 108;
        kMoss(k, mx, my + 1.5, 0, 11, 3.6, 12, 35 + w, { rotZ: Math.cos(a) * 0.25 });
        kTuft(k, mx - 2, my + 4, 10, 0.7, 12, 37 + w);
      }
    }
    kIvy(k, -68, 274, 20, 46, 0.12, 39, 8);
    kIvy(k, -60, 264, -22, 36, -0.08, 40, 7);
    kIvy(k, 70, 271, 21, 40, -0.1, 41, 8);
    // Rubble around the footings.
    kRock(k, 'stone', -128, 12, 18, 10, 9, 10, '#b3ab93', 43, { rotX: 0.2, rotY: 0.5, rotZ: 0.1, lump: 0.3, top: '#d8ccb0', bottom: '#7a715e' });
    kRock(k, 'stone', 132, 11, -20, 9, 8, 9, '#a59d86', 44, { rotX: 0.3, rotY: 0.9, rotZ: 0.2, lump: 0.3, top: '#c9bea4', bottom: '#716854' });
    kRock(k, 'stone', -114, 8, -26, 6, 5, 6, '#c6bea2', 45, { rotX: 0.2, rotY: 0.3, rotZ: 0.1, lump: 0.3 });
    kMoss(k, -128, 20, 18, 7, 3, 7, 46);
    kTuft(k, 128, 19, -20, 1.6, 14, 47);
    return k.build();
  }

  // ---- hay bale ------------------------------------------------------------
  function buildHayBale() {
    const k = new ArchKit('thatch', 551);
    // Straw skirt at ground level and the rounded main bale.
    kBlock(k, 'thatch', 0, 2.6, 0, 54, 5.2, 38, '#b39a4a', { chamfer: 2.4, seed: 1, jitter: 0.3, topHex: '#d4b967', botHex: '#7d682c' });
    kBlock(k, 'thatch', 0, 15, 0, 50, 24, 34, '#dcbf62', { chamfer: 8, seed: 2, jitter: 0.46, topHex: '#f4dc8a', botHex: '#a8893c' });
    kBlock(k, 'thatch', 0, 27.5, 0, 46, 9, 30, '#e9cf74', { chamfer: 4.4, rx: 0.02, ry: 0.05, rz: 0.02, seed: 3, jitter: 0.34, topHex: '#fff0a6', botHex: '#bda250' });
    // Bulging rounded straw ends.
    kKnob(k, 'thatch', -26.5, 16, 0, 6.2, '#c9ad50', { ry: 11, rz: 12.2, lump: 0.12, smooth: true, segW: 6, segH: 4, seed: 5, top: '#ecd076', bottom: '#8f752d' });
    kKnob(k, 'thatch', 26.5, 16, 0, 6.2, '#d4b455', { ry: 11, rz: 12.2, lump: 0.12, smooth: true, segW: 6, segH: 4, seed: 6, top: '#f0d686', bottom: '#93792f' });
    // Binding straps with buckles and knots.
    for (let sx = -1; sx <= 1; sx += 2) {
      kBlock(k, 'timber', sx * 13, 15.5, 0, 5.4, 27, 36, '#8a6a3a', { chamfer: 2.4, seed: 7 + sx, jitter: 0.2, topHex: '#b09060', botHex: '#54401f' });
      kBlock(k, 'metal', sx * 13, 21, 17.8, 5.2, 7, 2.8, '#7d7660', { chamfer: 0.9, seed: 9 + sx, jitter: 0.1, topHex: '#a9a08a', botHex: '#403b30' });
      kKnob(k, 'metal', sx * 13, 21, 19.2, 1.5, '#d9d2b8', { rz: 0.9, seed: 11 + sx, top: '#f6efd4', bottom: '#8a8170' });
      kKnob(k, 'timber', sx * 13, 28.6, 7, 2.8, '#6f5332', { ry: 2.4, rz: 2.8, lump: 0.12, seed: 13 + sx, top: '#9a7a4a', bottom: '#3f2c14' });
    }
    kBlock(k, 'thatch', 0, 32.4, 0, 52, 3.2, 36, '#a9854a', { chamfer: 1.4, seed: 15, jitter: 0.2, topHex: '#c8a468', botHex: '#6f5430' });
    // Straw tufts poking out of the bale.
    kPost(k, 'thatch', -20, 32, 8, -23.5, 48, 10.5, 4.4, 1.3, '#c9ad50', { sides: 4, ridges: 0, ridgeAmp: 0, seed: 17, hi: '#ecd076', lo: '#8f752d' });
    kKnob(k, 'thatch', -23.5, 48, 10.5, 1.4, '#ecd076', { ry: 1.6, rz: 1.4, lump: 0.1, seed: 171, top: '#fff0a6', bottom: '#bda250' });
    kPost(k, 'thatch', 8, 34, -6, 11.5, 50, -8.5, 4.6, 1.3, '#e9cf74', { sides: 4, ridges: 0, ridgeAmp: 0, seed: 18, hi: '#fff0a6', lo: '#bda250' });
    kKnob(k, 'thatch', 11.5, 50, -8.5, 1.4, '#fff0a6', { ry: 1.6, rz: 1.4, lump: 0.1, seed: 181, top: '#fff8d0', bottom: '#d4b866' });
    kPost(k, 'thatch', 22, 31, 12, 25.5, 44.5, 14, 4.2, 1.2, '#d4b455', { sides: 4, ridges: 0, ridgeAmp: 0, seed: 19, hi: '#f0d686', lo: '#93792f' });
    kKnob(k, 'thatch', 25.5, 44.5, 14, 1.3, '#f0d686', { ry: 1.5, rz: 1.3, lump: 0.1, seed: 191, top: '#fff0a6', bottom: '#bda250' });
    kPost(k, 'thatch', -6, 11, 20, -4.5, 23, 24.5, 4, 1.1, '#dcbf62', { sides: 4, ridges: 0, ridgeAmp: 0, seed: 20, hi: '#f4dc8a', lo: '#a8893c' });
    kKnob(k, 'thatch', -4.5, 23, 24.5, 1.2, '#f4dc8a', { ry: 1.4, rz: 1.2, lump: 0.1, seed: 201, top: '#fff8d0', bottom: '#c0a052' });
    for (let i = 0; i < 3; i++) {
      const bx = -12 + i * 14;
      kPost(k, 'thatch', bx, 30.6, 4, bx + 2.2, 38 + i * 1.6, 6, 2.2, 0.9, '#f2dc94', { sides: 3, ridges: 0, ridgeAmp: 0, seed: 21 + i, hi: '#fff4bc', lo: '#c0a052' });
      kKnob(k, 'thatch', bx + 2.2, 38 + i * 1.6, 6, 1.0, '#fff4bc', { ry: 1.2, rz: 1.0, lump: 0.1, seed: 211 + i, top: '#fffbe0', bottom: '#d4b866' });
    }
    // A second smaller bale perched on top, bound and straw-tufted.
    kBlock(k, 'thatch', 4, 39, -2, 34, 16, 24, '#e9cf74', { chamfer: 5.4, rx: 0.04, ry: 0.3, rz: 0.16, seed: 25, jitter: 0.4, topHex: '#fff0a6', botHex: '#bda250' });
    kBlock(k, 'timber', 4, 39, -2, 4.8, 17, 25, '#8a6a3a', { chamfer: 2.2, rx: 0.04, ry: 0.3, rz: 0.16, seed: 26, jitter: 0.18, topHex: '#b09060', botHex: '#54401f' });
    kKnob(k, 'thatch', -8, 49, 2, 5.4, '#e8d28a', { ry: 4.2, rz: 5.4, lump: 0.24, smooth: false, seed: 27, top: '#f8e8a6', bottom: '#b6a060' });
    // Moss and grass around the base.
    kMoss(k, -10, 6.5, 12, 13, 4.2, 11, 31);
    kMoss(k, 21, 5, -14, 8, 3.4, 7, 32);
    kTuft(k, -27, 4, 10, 1.2, 12, 33);
    kTuft(k, 29, 4, -8, 0.7, 11, 34);
    return k.build();
  }

  // ---- stone water trough --------------------------------------------------
  function buildTrough() {
    const k = new ArchKit('stone', 561);
    // Rounded stone trough body with chamfered worn edges.
    kBlock(k, 'stone', 0, 10, 0, 80, 20, 34, '#9a917d', { chamfer: 6, seed: 1, jitter: 0.28, topHex: '#c0b69c', botHex: '#6f6755' });
    // Rounded rim rails capping the basin, and carved end piers.
    for (let sz = -1; sz <= 1; sz += 2) {
      kBlock(k, 'stone', 0, 21.8, sz * 16, 86, 6.6, 7.6, '#b3ab93', { chamfer: 2.4, seed: 3 + sz, jitter: 0.22, topHex: '#d6ccb0', botHex: '#7f7660' });
    }
    for (let sx = -1; sx <= 1; sx += 2) {
      kBlock(k, 'stone', sx * 40, 13, 0, 8, 26, 40, '#a59d86', { chamfer: 3.4, seed: 5 + sx, jitter: 0.22, topHex: '#c9bea4', botHex: '#6f6755' });
      kKnob(k, 'stone', sx * 40, 26.2, 0, 4.4, '#c6bea2', { ry: 2.2, rz: 5.2, lump: 0.16, seed: 7 + sx, top: '#e2d6b8', bottom: '#8f8672' });
    }
    // Water held between the rim rails, with bright ripples and glints.
    kKnob(k, 'paint', 0, 21.4, 0, 34.4, '#4ea6dc', { ry: 2.6, rz: 12.4, lump: 0.01, smooth: true, segW: 10, segH: 3, seed: 9, top: '#6fc4ec', bottom: '#2c7fb4' });
    kKnob(k, 'paint', 0, 23.4, 0, 28, '#7fcbee', { ry: 1.4, rz: 9, lump: 0.01, smooth: true, segW: 8, segH: 2, seed: 10, top: '#b8e6f8', bottom: '#5fb8e4' });
    kKnob(k, 'paint', -10, 24.2, 1, 12, '#a8e0f4', { ry: 1.1, rz: 4.6, lump: 0.01, smooth: true, segW: 6, segH: 2, seed: 11, top: '#e0f6ff', bottom: '#8fd2ec' });
    kKnob(k, 'paint', 16, 24.1, -2, 8, '#a8e0f4', { ry: 1, rz: 3.4, lump: 0.01, smooth: true, segW: 6, segH: 2, seed: 12, top: '#e0f6ff', bottom: '#8fd2ec' });
    // Moss patches on the rim, body and end piers, and grass at the footings.
    kMoss(k, -18, 24.2, 14.6, 12, 3, 4.2, 14);
    kMoss(k, 24, 24, -14.6, 8, 2.6, 3.8, 15);
    kMoss(k, -30, 18.4, 17, 9, 3.2, 3, 16, { rotY: 0.3 });
    kMoss(k, 34, 12, 17, 6, 8, 3, 17, { rotY: -0.2 });
    kMoss(k, -40, 24.6, 8, 4.4, 2, 4, 18);
    kTuft(k, -32, 22, 17.5, 1.2, 11, 19);
    kTuft(k, 36, 22, -17.5, 0.7, 10, 20);
    // Rubble rocks and grass tufts around the trough.
    kRock(k, 'stone', -47, 7, 19, 7.4, 6.6, 7, '#8f8672', 21, { rotX: 0.2, rotY: 0.5, rotZ: 0.1, lump: 0.32, top: '#b6ab94', bottom: '#5e5646' });
    kRock(k, 'stone', 44, 6, -19, 6.2, 5.6, 6, '#b8ad96', 22, { rotX: 0.3, rotY: 0.8, rotZ: 0.2, lump: 0.32, top: '#dad0b8', bottom: '#7a715e' });
    kRock(k, 'stone', 44, 9, 14, 4.6, 4.2, 4.6, '#9a917d', 23, { lump: 0.3 });
    kTuft(k, -50, 13, 19, 0.7, 12, 24);
    kTuft(k, 48, 12, -19, 1.5, 11, 25);
    kTuft(k, -41, 9, -17, 1.9, 12, 26);
    return k.build();
  }

  // ---- fishing dock --------------------------------------------------------
  // Local +X points from the water's edge toward shore; the pier deck runs
  // along local -X out over the water with landing steps descending to sand.
  function buildFishingDock() {
    const k = new ArchKit('timber', 571);
    const plankCols = ['#c99a5f', '#b98a52', '#d4a76c', '#ad7c46', '#c2935a', '#d1a266'];
    const deckX0 = -150, deckX1 = -2;
    const deckLen = deckX1 - deckX0;
    const halfW = 24;
    // Rounded log stringers running under the deck, and cross joists.
    kPost(k, 'timber', deckX0 - 3, -2.0, -18, deckX1 + 3, -2.0, -18, 4.8, 4.8, '#6b4423', { sides: 6, ridges: 1, ridgeAmp: 0.05, seed: 1, hi: '#9a6e40', lo: '#3f2812' });
    kKnob(k, 'timber', deckX0 - 3, -2.0, -18, 4.8, '#8a5a30', { ry: 4.8, rz: 4.8, lump: 0.1, seed: 101, top: '#b4854e', bottom: '#3f2812' });
    kKnob(k, 'timber', deckX1 + 3, -2.0, -18, 4.8, '#8a5a30', { ry: 4.8, rz: 4.8, lump: 0.1, seed: 102, top: '#b4854e', bottom: '#3f2812' });
    kPost(k, 'timber', deckX0 - 3, -2.0, 0, deckX1 + 3, -2.0, 0, 4.8, 4.8, '#7a4e28', { sides: 6, ridges: 1, ridgeAmp: 0.05, seed: 2, hi: '#a4763f', lo: '#4a3014' });
    kKnob(k, 'timber', deckX0 - 3, -2.0, 0, 4.8, '#8a5a30', { ry: 4.8, rz: 4.8, lump: 0.1, seed: 103, top: '#b4854e', bottom: '#3f2812' });
    kKnob(k, 'timber', deckX1 + 3, -2.0, 0, 4.8, '#8a5a30', { ry: 4.8, rz: 4.8, lump: 0.1, seed: 104, top: '#b4854e', bottom: '#3f2812' });
    kPost(k, 'timber', deckX0 - 3, -2.0, 18, deckX1 + 3, -2.0, 18, 4.8, 4.8, '#6b4423', { sides: 6, ridges: 1, ridgeAmp: 0.05, seed: 3, hi: '#9a6e40', lo: '#3f2812' });
    kKnob(k, 'timber', deckX0 - 3, -2.0, 18, 4.8, '#8a5a30', { ry: 4.8, rz: 4.8, lump: 0.1, seed: 105, top: '#b4854e', bottom: '#3f2812' });
    kKnob(k, 'timber', deckX1 + 3, -2.0, 18, 4.8, '#8a5a30', { ry: 4.8, rz: 4.8, lump: 0.1, seed: 106, top: '#b4854e', bottom: '#3f2812' });
    for (let i = 0; i < 6; i++) {
      const jx = deckX0 + 12 + i * 24;
      kPost(k, 'timber', jx, -2.4, -25, jx, -2.4, 25, 3.8, 3.8, '#8a5a30', { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 4 + i, hi: '#b4854e', lo: '#4a3014' });
      kKnob(k, 'timber', jx, -2.4, -25, 3.8, '#966238', { ry: 3.8, rz: 3.8, lump: 0.1, seed: 110 + i, top: '#c09054', bottom: '#4a3014' });
      kKnob(k, 'timber', jx, -2.4, 25, 3.8, '#966238', { ry: 3.8, rz: 3.8, lump: 0.1, seed: 120 + i, top: '#c09054', bottom: '#4a3014' });
    }
    // Rounded deck planks with gaps between rows and little worn strips.
    const nRows = 14;
    const rowW = deckLen / nRows;
    for (let i = 0; i < nRows; i++) {
      const cx = deckX0 + i * rowW + rowW / 2;
      const col = plankCols[(i * 5 + 3) % plankCols.length];
      kBlock(k, 'timber', cx, 3.75, 0, rowW - 1.2, 4.5, halfW * 2, col, { chamfer: 1.8, seed: 10 + i, jitter: 0.24, topHex: colScaleHex(col, 1.12), botHex: colScaleHex(col, 0.76) });
      if (i % 3 === 1) {
        kBlock(k, 'timber', cx - 0.5, 6.2, (i % 2 ? 14 : -14), 5.8, 0.9, 5.8, '#8f6a3d', { chamfer: 0.4, seed: 20 + i, jitter: 0.12, topHex: '#b98f5c' });
      }
    }
    // Curb logs along both deck edges with rounded end caps and top rails.
    for (let sz = -1; sz <= 1; sz += 2) {
      const ez = sz * halfW;
      kPost(k, 'timber', deckX0, 4.5, ez, deckX1, 4.5, ez, 4.3, 4.3, '#966238', { sides: 6, ridges: 1, ridgeAmp: 0.05, seed: 30 + sz, hi: '#c09054', lo: '#54351a' });
      kKnob(k, 'timber', deckX0, 4.5, ez, 4.4, '#b8854c', { ry: 4.4, rz: 4.4, lump: 0.1, seed: 32 + sz, top: '#d8a66a', bottom: '#6f4a24' });
      kKnob(k, 'timber', deckX1, 4.5, ez, 4.4, '#b8854c', { ry: 4.4, rz: 4.4, lump: 0.1, seed: 34 + sz, top: '#d8a66a', bottom: '#6f4a24' });
      kPost(k, 'timber', -140, 9.0, ez, -4, 9.0, ez, 2.7, 2.7, '#b8854c', { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 36 + sz, hi: '#d8a66a', lo: '#6f4a24' });
    }
    // Timber piles driven into the bed with mossy collars and iron-banded tops.
    const pileXs = [-142, -110, -78, -46, -16];
    for (let pi = 0; pi < pileXs.length; pi++) {
      const px = pileXs[pi];
      for (let sz = -1; sz <= 1; sz += 2) {
        const pz = sz * (halfW - 3);
        kPost(k, 'timber', px, -60, pz, px, 8.2, pz, 7, 5.6, '#6b4423', { sides: 6, ridges: 1, ridgeAmp: 0.05, bulge: 0.3, seed: 40 + pi * 2 + sz, hi: '#a08050', lo: '#3f2812' });
        kPost(k, 'timber', px, 4.2, pz, px, 7.2, pz, 6.6, 6.4, '#a4763f', { sides: 6, ridges: 0, seed: 50 + pi, hi: '#c89658', lo: '#6f4a24' });
        kKnob(k, 'timber', px, 8.4, pz, 6.6, '#b8935c', { ry: 2.6, rz: 6.6, lump: 0.14, seed: 60 + pi * 2 + sz, top: '#d8b47a', bottom: '#6f4a24' });
        if (pi % 2 === 0) {
          kMoss(k, px, -8, pz, 7.2, 3.6, 7.2, 70 + pi * 2 + sz);
          kMoss(k, px, 3.8, pz, 6.9, 2.4, 6.9, 72 + pi * 2 + sz, { rotY: 0.4 });
        }
      }
    }
    // Chunky rail posts with rounded caps and double rails along the walkway.
    const railXs = [-140, -104, -68, -32, -4];
    for (let ri = 0; ri < railXs.length; ri++) {
      const px = railXs[ri];
      for (let sz = -1; sz <= 1; sz += 2) {
        const pz = sz * (halfW - 3);
        kPost(k, 'timber', px, 6.5, pz, px, 32, pz, 4.7, 4.0, '#a4763f', { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 80 + ri * 2 + sz, hi: '#c89658', lo: '#6f4a24' });
        kKnob(k, 'timber', px, 33.4, pz, 4.7, '#c89658', { ry: 4.0, rz: 4.7, lump: 0.1, seed: 90 + ri * 2 + sz, top: '#e6b878', bottom: '#8a6235' });
        kMoss(k, px, 16 + (ri % 2) * 5, pz + sz * 1.8, 3.6, 5.2, 2.4, 95 + ri * 2 + sz, { rotZ: 0.06 });
      }
    }
    for (let sz = -1; sz <= 1; sz += 2) {
      const pz = sz * (halfW - 3);
      kPost(k, 'timber', -140, 29, pz, -4, 29, pz, 2.5, 2.5, '#c09054', { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 100 + sz, hi: '#e0b072', lo: '#7f5a30' });
      kPost(k, 'timber', -140, 20, pz, -4, 20, pz, 2.5, 2.5, '#b27f44', { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 102 + sz, hi: '#d49e62', lo: '#6f4a24' });
    }
    // Dock-head lantern post: iron arm, framed glass lantern with a warm core.
    kBlock(k, 'timber', -146, 8, 21, 13, 10, 13, '#8a5a30', { chamfer: 3.2, seed: 110, jitter: 0.24, topHex: '#b4854e', botHex: '#54351a' });
    kPost(k, 'timber', -146, 5, 21, -146, 61.5, 21, 6, 4.6, '#a4763f', { sides: 6, ridges: 1, ridgeAmp: 0.05, seed: 111, hi: '#c89658', lo: '#5f3e1a' });
    kKnob(k, 'timber', -146, 61.8, 21, 4.8, '#b8935c', { ry: 4.2, rz: 4.8, lump: 0.1, seed: 1111, top: '#d8b47a', bottom: '#6f4a24' });
    kPost(k, 'metal', -146, 60.5, 22, -146, 60.5, -4.5, 2.6, 2.2, '#6f4a26', { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 112, hi: '#9a7a4a', lo: '#3f2812' });
    kKnob(k, 'metal', -146, 60.5, 22.4, 2.7, '#6f4a26', { ry: 2.7, rz: 2.7, lump: 0.1, seed: 1121, top: '#9a7a4a', bottom: '#3f2812' });
    kKnob(k, 'metal', -146, 60.5, -4.8, 2.4, '#6f4a26', { ry: 2.4, rz: 2.4, lump: 0.1, seed: 1122, top: '#9a7a4a', bottom: '#3f2812' });
    kPost(k, 'metal', -146, 60.5, -3.4, -146, 55.6, -3.4, 1.4, 1.2, '#3f3524', { sides: 4, ridges: 0, seed: 113, hi: '#6f5f44', lo: '#1f1a12' });
    kBlock(k, 'metal', -146, 44.2, -3.4, 12.6, 2.2, 12.6, '#3e3526', { chamfer: 1, seed: 114, topHex: '#5a4e38', botHex: '#1f1a12' });
    for (let sx = -1; sx <= 1; sx += 2) for (let sz = -1; sz <= 1; sz += 2) {
      kPost(k, 'metal', -146 + sx * 4.5, 45, -3.4 + sz * 4.5, -146 + sx * 4.5, 55.6, -3.4 + sz * 4.5, 1.4, 1.2, '#3e3526', { sides: 4, ridges: 0, seed: 115 + sx * 2 + sz, hi: '#6f5f44', lo: '#1f1a12' });
    }
    for (let sz = -1; sz <= 1; sz += 2) {
      kBlock(k, 'metal', -146, 50.4, -3.4 + sz * 4.5, 8.6, 1.3, 1.5, '#5a4e38', { chamfer: 0.4, seed: 120 + sz });
    }
    kKnob(k, 'paint', -146, 50.6, -3.4, 4.8, '#ffd98a', { ry: 6.2, rz: 4.8, lump: 0.02, smooth: true, segW: 6, segH: 4, seed: 121, top: '#fff3c4', bottom: '#f0a83a' });
    kBlock(k, 'metal', -146, 57.4, -3.4, 15.6, 4.2, 15.6, '#6f4a26', { chamfer: 2.2, seed: 122, jitter: 0.2, topHex: '#9a7a4a', botHex: '#3f2812' });
    kKnob(k, 'metal', -146, 60.4, -3.4, 3, '#ffd166', { ry: 3.6, rz: 3, lump: 0.06, seed: 123, top: '#fff0a6', bottom: '#c08a2a' });
    // Rope coil, banded barrel and water bucket on the deck.
    kKnob(k, 'cloth', -128, 10.6, 8, 10, '#cfa96c', { ry: 4, rz: 10, lump: 0.05, smooth: true, segW: 8, segH: 3, seed: 130, top: '#ecd096', bottom: '#8a6a3a' });
    kKnob(k, 'cloth', -128, 12.6, 8, 6.8, '#8a6a3a', { ry: 2, rz: 6.8, lump: 0.04, smooth: true, segW: 6, segH: 2, seed: 131, top: '#b08a50', bottom: '#6f5332' });
    kPost(k, 'timber', -96, 6.4, -6, -96, 22.6, -6, 10, 10.8, '#93633a', { sides: 8, ridges: 0, bulge: 1.2, seed: 132, hi: '#b4854e', lo: '#54351a' });
    kPost(k, 'metal', -96, 10.6, -6, -96, 12.4, -6, 10.9, 11.2, '#7d7660', { sides: 8, ridges: 0, seed: 133, hi: '#a9a08a', lo: '#403b30' });
    kPost(k, 'metal', -96, 21.2, -6, -96, 24, -6, 11.2, 10.6, '#7d7660', { sides: 8, ridges: 0, seed: 134, hi: '#a9a08a', lo: '#403b30' });
    kKnob(k, 'paint', -96, 24.2, -6, 11.0, '#4ea6dc', { ry: 1.8, rz: 11.0, lump: 0.01, smooth: true, segW: 8, segH: 2, seed: 135, top: '#8fd2ec', bottom: '#2c7fb4' });
    kKnob(k, 'paint', -98, 25, -7, 4.2, '#a8e0f4', { ry: 0.9, rz: 4.2, lump: 0.01, smooth: true, segW: 5, segH: 2, seed: 136, top: '#e0f6ff', bottom: '#8fd2ec' });
    // Shore landing steps descending to the sand at local +X.
    const stepXs = [7, 16, 25, 34];
    for (let si = 0; si < stepXs.length; si++) {
      const sx = stepXs[si];
      const top = 6.0 - si * 1.0;
      const col = si % 2 ? '#b98a52' : '#c99a5f';
      kBlock(k, 'timber', sx, top - 2, 0, 11, 4, 60, col, { chamfer: 2.1, seed: 140 + si, jitter: 0.24, topHex: colScaleHex(col, 1.12), botHex: colScaleHex(col, 0.76) });
      kBlock(k, 'timber', sx, top - 4.4, 30, 11, 6.2, 7, '#966238', { chamfer: 2.1, seed: 145 + si, jitter: 0.22, topHex: '#b8854c', botHex: '#54351a' });
      kBlock(k, 'timber', sx, top - 4.4, -30, 11, 6.2, 7, '#966238', { chamfer: 2.1, seed: 147 + si, jitter: 0.22, topHex: '#b8854c', botHex: '#54351a' });
      kKnob(k, 'timber', sx - 3.2, top - 1.3, 18, 1.6, '#8a6235', { ry: 1.2, rz: 1.6, lump: 0.1, seed: 149 + si });
      kKnob(k, 'timber', sx - 3.2, top - 1.3, -18, 1.6, '#8a6235', { ry: 1.2, rz: 1.6, lump: 0.1, seed: 151 + si });
      if (si % 2 === 0) kMoss(k, sx + 2, top + 0.6, 24, 4.6, 2.4, 4, 155 + si);
    }
    for (let sz = -1; sz <= 1; sz += 2) {
      kPost(k, 'timber', 5, -12, sz * 34, 5, 31.5, sz * 34, 6.4, 5.2, '#a4763f', { sides: 6, ridges: 1, ridgeAmp: 0.05, seed: 160 + sz, hi: '#c89658', lo: '#5f3e1a' });
      kKnob(k, 'timber', 5, 33, sz * 34, 6.4, '#c89658', { ry: 4, rz: 6.4, lump: 0.1, seed: 162 + sz, top: '#e6b878', bottom: '#8a6235' });
      kMoss(k, 5, 25, sz * 34, 5.8, 4.6, 5.8, 164 + sz);
    }
    kRock(k, 'stone', -6, 1.5, 0, 12, 9, 10, '#a49c87', 170, { rotX: 0.2, rotY: 0.6, rotZ: 0.1, lump: 0.32, top: '#c8bea4', bottom: '#716854' });
    kMoss(k, -9, 8, 3, 7, 2.8, 5, 171);
    kTuft(k, -12, 8, -6, 1.1, 11, 172);
    return k.build();
  }

  // ---- hilltop lookout ruin ------------------------------------------------
  // Stepped stone plinth ringed by six broken wall segments (a doorway gap
  // faces local -X) around a central ember pedestal and a tall pennant pole.
  function buildLookoutRuin() {
    const k = new ArchKit('stone', 581);
    const stone = ['#a49c87', '#b8ad96', '#8f8672', '#c6bea2'];
    // Stepped circular plinth built as ridged drums capped with rounded
    // platform discs so each tier reads as worn, mossy masonry.
    kPost(k, 'stone', 0, 0, 0, 0, 10, 0, 108, 104, '#9a937d', { sides: 12, ridges: 1, ridgeAmp: 0.018, seed: 1, hi: '#c8bea2', lo: '#6f6755' });
    kKnob(k, 'stone', 0, 9.4, 0, 105, '#c0b79e', { ry: 3.4, rz: 105, lump: 0.01, smooth: true, segW: 12, segH: 3, seed: 2, top: '#e2d6b8', bottom: '#978f79' });
    kPost(k, 'stone', 0, 8, 0, 0, 17.4, 0, 88, 86, '#b3ac94', { sides: 12, ridges: 1, ridgeAmp: 0.016, seed: 3, hi: '#e0d6b8', lo: '#7f7660' });
    kKnob(k, 'stone', 0, 16.4, 0, 87, '#c9c1a8', { ry: 3, rz: 87, lump: 0.01, smooth: true, segW: 12, segH: 3, seed: 4, top: '#ece0c2', bottom: '#a49c87' });
    kPost(k, 'stone', 0, 16, 0, 0, 22, 0, 66, 64, '#c6bfa8', { sides: 10, ridges: 1, ridgeAmp: 0.014, seed: 5, hi: '#efe4c6', lo: '#8f8672' });
    kKnob(k, 'stone', 0, 21.2, 0, 65, '#cbc3ab', { ry: 2.8, rz: 65, lump: 0.01, smooth: true, segW: 10, segH: 3, seed: 6, top: '#f2e6ca', bottom: '#a49c87' });
    // Broken wall segments around the rim (doorway gap facing local -X).
    const wallAngles = [0.4, 1.185, 1.97, 4.327, 5.112, 5.898];
    const wallH = [38, 62, 48, 52, 70, 42];
    for (let i = 0; i < wallAngles.length; i++) {
      const a = wallAngles[i];
      const wx = Math.cos(a) * 70, wz = Math.sin(a) * 70;
      const h = wallH[i];
      const ry = -a + Math.PI / 2;
      const col = stone[i % stone.length];
      // Rounded weathered wall stub.
      kBlock(k, 'stone', wx, 18 + h / 2, wz, 44, h, 26, col, { chamfer: 6, ry: ry, seed: 10 + i, jitter: 0.3, topHex: colScaleHex(col, 1.14), botHex: colScaleHex(col, 0.72) });
      // Rounded broken cap disc with a mossy crown.
      kRock(k, 'stone', wx, 18 + h + 1.6, wz, 23, 5, 14, stone[(i + 2) % stone.length], 20 + i, { rotY: ry, lump: 0.08, smooth: true, segW: 8, segH: 3, top: '#e0d6b8', bottom: '#7a715e' });
      kMoss(k, wx, 18 + h + 5.2, wz, 16, 3.6, 12, 30 + i, { rotY: ry });
      kTuft(k, wx + Math.sin(a) * 8, 18 + h + 5, wz - Math.cos(a) * 8, 0.9 + i * 0.2, 14, 40 + i);
      // Moss creeping up the outer wall face.
      const mr = 84.5;
      kMoss(k, Math.cos(a) * mr, 20 + h * 0.55, Math.sin(a) * mr, 6.5, Math.min(h * 0.32, 16), 3.4, 50 + i, { rotY: ry });
      kMoss(k, Math.cos(a) * mr, 23, Math.sin(a) * mr, 8, 4.6, 3.6, 55 + i, { rotY: ry });
      // Rounded rubble at the wall foot.
      kRock(k, 'stone', wx + Math.cos(a + 1.4) * 10, 18.4, wz + Math.sin(a + 1.4) * 10, 7.4, 5.6, 6.6, '#b3ac94', 60 + i, { rotX: 0.2, rotY: a + 1.4, rotZ: 0.1, lump: 0.32, top: '#d8ccb0', bottom: '#7a715e' });
      // Rounded crenel/merlon on the taller wall stubs, capped and mossy.
      if (h > 50) {
        const mc = stone[(i + 1) % stone.length];
        kBlock(k, 'stone', wx, 18 + h + 11, wz, 15, 16, 24, mc, { chamfer: 4.2, ry: ry, seed: 70 + i, jitter: 0.28, topHex: colScaleHex(mc, 1.14), botHex: colScaleHex(mc, 0.7) });
        kRock(k, 'stone', wx, 18 + h + 21.4, wz, 8.6, 3.2, 12.6, stone[(i + 2) % stone.length], 80 + i, { rotY: ry, lump: 0.08, smooth: true, segW: 6, segH: 3, top: '#e6dabc', bottom: '#8f8672' });
        kMoss(k, wx, 18 + h + 24, wz, 8, 2.6, 8, 90 + i, { rotY: ry });
      }
    }
    // Central pedestal with a glowing ember bowl (flame anchor sits at y=66).
    kBlock(k, 'stone', 0, 28, 0, 36, 14, 36, '#b8ad96', { chamfer: 4.6, seed: 101, jitter: 0.28, topHex: '#d8ccb0', botHex: '#6f6755' });
    kBlock(k, 'stone', 0, 44, 0, 26, 22, 26, '#a49c87', { chamfer: 4, seed: 102, jitter: 0.28, topHex: '#c6bea2', botHex: '#6f6755' });
    kMoss(k, 25, 25, 13, 7.4, 3, 6, 103, { rotY: 0.6 });
    kMoss(k, -21, 22.4, -15, 5.6, 2.6, 5, 104, { rotY: -0.4 });
    kPost(k, 'stone', 0, 54, 0, 0, 66.6, 0, 19, 25.6, '#8f8672', { sides: 8, ridges: 1, ridgeAmp: 0.028, seed: 105, hi: '#c6bea2', lo: '#5e5646' });
    kPost(k, 'stone', 0, 64.2, 0, 0, 67.6, 0, 26.8, 25.4, '#c6bea2', { sides: 8, ridges: 0, ridgeAmp: 0.01, seed: 106, hi: '#e2d6b8', lo: '#7f7660' });
    kKnob(k, 'paint', 0, 67, 0, 26.4, '#ff923a', { ry: 3.2, rz: 26.4, lump: 0.03, smooth: true, segW: 8, segH: 3, seed: 107, top: '#ffb85c', bottom: '#c8521a' });
    kKnob(k, 'paint', 0, 68.6, 0, 10, '#ffe36a', { ry: 1.7, rz: 10, lump: 0.03, smooth: true, segW: 6, segH: 3, seed: 108, top: '#fff0a6', bottom: '#ffb04a' });
    for (let e = 0; e < 3; e++) {
      const ea = e * 2.1 + 0.6;
      kKnob(k, 'paint', Math.cos(ea) * 12, 68.2, Math.sin(ea) * 12, 3.4, e % 2 ? '#ffd166' : '#ffb04a', { ry: 2.6, rz: 3.4, lump: 0.12, smooth: false, seed: 110 + e, top: '#ffe8a0', bottom: '#c8521a' });
    }
    // Iron poker resting across the bowl.
    kPost(k, 'metal', -21, 56.5, 22, 21, 60, 8, 2.4, 1.9, '#5e5647', { sides: 4, ridges: 1, ridgeAmp: 0.05, seed: 115, hi: '#9a8e72', lo: '#2f2a20' });
    kKnob(k, 'metal', -21.6, 56.4, 22.5, 3, '#6f6755', { ry: 3, rz: 3, lump: 0.12, seed: 116, top: '#9a8e72', bottom: '#2f2a20' });
    kKnob(k, 'metal', 21.6, 60.1, 8.4, 2.8, '#6f6755', { ry: 2.8, rz: 2.8, lump: 0.12, seed: 117, top: '#9a8e72', bottom: '#2f2a20' });
    // Tall timber pennant pole with a fluttering two-tone banner and golden finial.
    kPost(k, 'timber', 74, 20, 0, 74, 222, 0, 4.4, 3.0, '#7a4e28', { sides: 6, ridges: 1, ridgeAmp: 0.04, seed: 120, hi: '#a4763f', lo: '#3f2812' });
    kKnob(k, 'timber', 74, 21.4, 0, 5.6, '#a4763f', { ry: 3.4, rz: 5.6, lump: 0.1, seed: 121, top: '#c89658', bottom: '#54351a' });
    kKnob(k, 'timber', 74, 222.4, 0, 4.2, '#a4763f', { ry: 3.6, rz: 4.2, lump: 0.08, seed: 122, top: '#c89658', bottom: '#54351a' });
    kPost(k, 'metal', 74, 224, 0, 74, 238.4, 0, 2.0, 1.2, '#b8935c', { sides: 4, ridges: 0, seed: 123, hi: '#e0c088', lo: '#6f4a24' });
    kKnob(k, 'metal', 74, 240.8, 0, 4.6, '#ffd166', { ry: 5.4, rz: 4.6, lump: 0.06, smooth: true, segW: 6, segH: 4, seed: 124, top: '#fff0a6', bottom: '#c08a2a' });
    kPennant(k, 74, 200, 0, '#c95a44', 125);
    kPennant(k, 74, 186, 0, '#a94c3a', 126);
    kKnob(k, 'metal', 88, 195, 3.2, 4.8, '#ffd166', { ry: 4.8, rz: 1.2, lump: 0.04, smooth: true, segW: 6, segH: 2, seed: 127, top: '#fff0a6', bottom: '#c08a2a' });
    kKnob(k, 'paint', 88, 195, 4.2, 2.2, '#c95a44', { ry: 2.2, rz: 0.7, lump: 0.04, smooth: true, segW: 5, segH: 2, seed: 128, top: '#f08a72', bottom: '#8a3a2a' });
    // Moss and rubble on the plinth and tier rims.
    kMoss(k, -34, 20.4, 38, 12, 4, 9, 130, { rotY: 0.3 });
    kMoss(k, 36, 20.2, -32, 10, 3.6, 8, 131, { rotY: -0.4 });
    kMoss(k, 77, 9, 52, 10, 4, 8, 132, { rotY: 0.5 });
    kMoss(k, -72, 9, 56, 9, 3.8, 7, 133, { rotY: -0.3 });
    kMoss(k, -80, 17.4, -36, 8, 3.4, 6, 134, { rotY: 0.2 });
    kRock(k, 'stone', -58, 14, -36, 9, 8, 9, '#8f8672', 135, { rotX: 0.3, rotY: 0.6, rotZ: 0.2, lump: 0.32, top: '#b6ab94', bottom: '#5e5646' });
    kRock(k, 'stone', 56, 13, 40, 8, 7, 8, '#b8ad96', 136, { rotX: 0.2, rotY: 0.8, rotZ: 0.1, lump: 0.32, top: '#dad0b8', bottom: '#7a715e' });
    kRock(k, 'stone', -88, 8, 20, 6, 5.4, 6, '#c6bea2', 137, { lump: 0.3 });
    kTuft(k, -88, 17, 22, 1.4, 12, 138);
    kTuft(k, 86, 16, -30, 0.8, 12, 139);
    kTuft(k, -44, 24, 44, 0.5, 13, 140);
    // Ladder leaning against the north-east wall stub (angle 0.4), built in
    // its own tilted frame and mapped to world space.
    const la = 0.4;
    const ladderCx = 70 * Math.cos(la), ladderCz = 70 * Math.sin(la);
    function ladderPt(lx, ly, lz) {
      const cz = Math.cos(0.26), sz = Math.sin(0.26);
      const x1 = lx * cz - ly * sz, y1 = lx * sz + ly * cz;
      const ca = Math.cos(-la), sa = Math.sin(-la);
      return [ladderCx + x1 * ca + lz * sa, 48 + y1, ladderCz - x1 * sa + lz * ca];
    }
    const railA0 = ladderPt(-1.95, -42, 4.6), railA1 = ladderPt(-1.95, 42, 4.6);
    const railB0 = ladderPt(1.95, -42, -4.6), railB1 = ladderPt(1.95, 42, -4.6);
    kPost(k, 'timber', railA0[0], railA0[1], railA0[2], railA1[0], railA1[1], railA1[2], 2.6, 2.2, '#966238', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 141, hi: '#c89658', lo: '#54351a' });
    kPost(k, 'timber', railB0[0], railB0[1], railB0[2], railB1[0], railB1[1], railB1[2], 2.6, 2.2, '#966238', { sides: 4, ridges: 1, ridgeAmp: 0.04, seed: 142, hi: '#c89658', lo: '#54351a' });
    kKnob(k, 'timber', railA1[0], railA1[1], railA1[2], 2.7, '#b8854c', { ry: 2.7, rz: 2.7, lump: 0.1, seed: 143, top: '#d8a66a', bottom: '#6f4a24' });
    kKnob(k, 'timber', railB1[0], railB1[1], railB1[2], 2.7, '#b8854c', { ry: 2.7, rz: 2.7, lump: 0.1, seed: 144, top: '#d8a66a', bottom: '#6f4a24' });
    for (let r = -2; r <= 2; r++) {
      const d = r * 16;
      const p0 = ladderPt(0, d, -7), p1 = ladderPt(0, d, 7);
      kPost(k, 'timber', p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 2.1, 2.1, '#b8854c', { sides: 4, ridges: 1, ridgeAmp: 0.03, seed: 150 + r, hi: '#dca86a', lo: '#7f5a30' });
      kKnob(k, 'timber', p0[0], p0[1], p0[2], 2.2, '#c89658', { ry: 2.2, rz: 2.2, lump: 0.1, seed: 160 + r, top: '#e6b878', bottom: '#6f4a24' });
      kKnob(k, 'timber', p1[0], p1[1], p1[2], 2.2, '#c89658', { ry: 2.2, rz: 2.2, lump: 0.1, seed: 170 + r, top: '#e6b878', bottom: '#6f4a24' });
    }
    const ladderMoss = ladderPt(3.5, -6, 0);
    kMoss(k, ladderMoss[0], ladderMoss[1], ladderMoss[2], 4.4, 2.6, 4, 155);
    return k.build();
  }

  const TREE_GEO_KEYS = [
    'props/tree-pine', 'props/tree-pine-2', 'props/tree-oak',
    'props/tree-dead', 'props/tree-dead-giant'
  ];
  const FADE_CAP = 128;

  function initPropGeos() {
    if (GEO._inited) return;
    GEO._inited = true;
    GEO['props/tree-pine'] = buildPine('pine');
    GEO['props/tree-pine-2'] = buildPine('pine2');
    GEO['props/tree-oak'] = buildOak();
    GEO['props/tree-dead'] = buildDeadTree();
    GEO['props/tree-dead-giant'] = buildGiantDeadTree();
    GEO['props/rocks-mossy-boulders'] = buildBoulder();
    GEO['props/cliff-outcrop'] = buildCliffOutcrop();
    GEO['props/ruin-wall-long'] = buildWallLong();
    GEO['props/ruin-wall-low'] = buildWallLow();
    GEO['props/ruin-wall-corner'] = buildWallCorner();
    GEO['props/ruin-pillar-tall'] = buildPillarTall();
    GEO['props/ruin-pillar-short'] = buildPillarShort();
    GEO['props/ruin-arch'] = buildRuinArch();
    GEO['props/village-hut-thatch'] = buildCottage('thatch');
    GEO['props/village-hut-slate'] = buildCottage('slate');
    GEO['props/village-hut-red'] = buildCottage('red');
    GEO['props/village-hut-ruined'] = buildCottage('ruined');
    GEO['props/town-inn-saw'] = buildTavern('saw');
    GEO['props/town-inn-fish'] = buildTavern('fish');
    GEO['props/town-smithy'] = buildSmithy();
    GEO['props/town-guardhouse'] = buildGuardhouse();
    GEO['props/town-chapel'] = buildChapel();
    GEO['props/town-stall-produce'] = buildStall('produce');
    GEO['props/town-stall-fish'] = buildStall('fish');
    GEO['props/town-stall-cloth'] = buildStall('cloth');
    GEO['props/town-stall-goods'] = buildStall('goods');
    GEO['props/town-well'] = buildTownWell();
    GEO['props/town-fountain'] = buildTownFountain();
    GEO['props/town-lamppost'] = buildLamppost();
    GEO['props/town-bench'] = buildTownBench();
    GEO['props/watchtower'] = buildWatchtower();
    GEO['props/shrine'] = buildShrine();
    GEO['props/signal-fire'] = buildSignalFire();
    GEO['props/wood-fence'] = buildWoodFence();
    GEO['props/signpost'] = buildSignpost();
    GEO['props/cave-mouth'] = buildCaveMouth();
    GEO['props/crypt-entrance'] = buildCryptEntrance();
    GEO['props/mine-entrance'] = buildMineEntrance();
    GEO['props/campfire-stone-ring'] = buildCampfire();
    GEO['props/brazier'] = buildBrazier();
    GEO['props/hedge'] = buildHedge();
    GEO['props/abandoned-cart'] = buildAbandonedCart();
    GEO['props/road-arch'] = buildRoadArch();
    GEO['props/hay-bale'] = buildHayBale();
    GEO['props/trough'] = buildTrough();
    GEO['props/fishing-dock'] = buildFishingDock();
    GEO['props/lookout-ruin'] = buildLookoutRuin();
    GEO['props/fallen-log'] = buildFallenLog();
    // Canopy descriptors (local geometry units) used by the occlusion fade:
    // centre height of the crown and its approximate radius.
    GEO['props/tree-pine'].userData.canopy = { y: 450, r: 115 };
    GEO['props/tree-pine-2'].userData.canopy = { y: 520, r: 100 };
    GEO['props/tree-oak'].userData.canopy = { y: 430, r: 195 };
    GEO['props/tree-dead'].userData.canopy = { y: 320, r: 140 };
    GEO['props/tree-dead-giant'].userData.canopy = { y: 480, r: 270 };
    initVegGeos();
  }

  // Ghosted canopy copies used to keep the player visible behind trees.
  // One small dynamic InstancedMesh per tree geometry key (capacity FADE_CAP).
  function initTreeFadeMeshes(s3d) {
    s3d._fadeMeshes = {};
    s3d._fadeMat = makeSwayMat(true);
    for (let i = 0; i < TREE_GEO_KEYS.length; i++) {
      const key = TREE_GEO_KEYS[i];
      const geo = GEO[key];
      if (!geo) continue;
      const mesh = new THREE.InstancedMesh(geo, s3d._fadeMat, FADE_CAP);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.count = 0;
      mesh.renderOrder = 5;
      mesh.matrixAutoUpdate = false;
      s3d.propGroup.add(mesh);
      s3d._fadeMeshes[key] = mesh;
    }
  }

  // ---- 3D undergrowth scatter ---------------------------------------------
  // Grass tufts, wildflowers, ferns, bushes, reeds, mushrooms, pebbles and
  // Silverwater shore rocks are generated deterministically per grid cell and
  // instanced in 2000px chunks so frustum culling keeps the draw cost low.
  const VEG_CHUNK = 2000;
  const VEG_TINT = {
    pines:     [0.94, 1.0, 0.93],
    highlands: [0.88, 0.97, 1.08],
    mirebog:   [1.04, 1.0, 0.78],
    ruins:     [1.08, 0.99, 0.85],
    shore:     [0.96, 1.04, 1.0]
  };
  const VEG_DETAIL = {
    pines:     [['grassTuft', 58], ['grassClump', 14], ['flowerSprig', 8], ['pebble', 10], ['mushroom', 10]],
    highlands: [['grassTuft', 42], ['grassClump', 12], ['flowerSprig', 12], ['pebble', 28], ['mushroom', 6]],
    mirebog:   [['grassTuft', 40], ['grassClump', 10], ['mushroom', 26], ['reed', 10], ['pebble', 8], ['flowerSprig', 6]],
    ruins:     [['grassTuft', 44], ['grassClump', 16], ['flowerSprig', 24], ['pebble', 8], ['mushroom', 8]],
    shore:     [['grassTuft', 46], ['grassClump', 14], ['flowerSprig', 20], ['pebble', 14], ['mushroom', 6]]
  };
  const VEG_COVER = {
    pines:     [['fern', 30], ['bush', 26], ['grassClump', 22], ['flowerPatch', 10], ['floweringBush', 12]],
    highlands: [['fern', 24], ['bush', 20], ['grassClump', 16], ['flowerPatch', 18], ['floweringBush', 8]],
    mirebog:   [['reed', 30], ['fern', 20], ['mushroom', 20], ['bush', 10], ['grassClump', 16], ['floweringBush', 4]],
    ruins:     [['bush', 18], ['fern', 20], ['grassClump', 14], ['flowerPatch', 26], ['floweringBush', 16]],
    shore:     [['reed', 24], ['fern', 18], ['bush', 14], ['grassClump', 18], ['flowerPatch', 16], ['floweringBush', 10]]
  };
  const VEG_DENSITY = {
    pines: 0.58, highlands: 0.42, mirebog: 0.5, ruins: 0.52, shore: 0.48
  };
  const VEG_SCALE = {
    grassTuft:     { detail: [0.72, 1.42] },
    grassClump:    { detail: [0.56, 0.95], cover: [0.86, 1.35] },
    flowerSprig:   { detail: [0.82, 1.38] },
    flowerPatch:   { cover: [0.86, 1.32] },
    mushroom:      { detail: [0.72, 1.32], cover: [1.15, 2.0] },
    reed:          { detail: [0.6, 0.9], cover: [0.95, 1.45] },
    pebble:        { detail: [0.75, 1.5] },
    fern:          { cover: [0.78, 1.45] },
    bush:          { cover: [0.72, 1.24] },
    floweringBush: { cover: [0.72, 1.18] },
    shoreRock:     { special: [0.85, 1.7] }
  };

  // Undergrowth types that draw a home-grown .glb model instead of the hand-
  // built VEG_GEO geometry. `sway` adds the wind-sway vertex shader; rigid
  // types (pebbles, shore rocks, mushrooms) keep the model's matte material.
  // Anything still loading falls back to VEG_GEO.
  const VEG_MODELS = {
    grassTuft:     { model: 'nature/grass_tuft',  sway: { start: 0.14, amp: 5 } },
    grassClump:    { model: 'nature/grass_clump', sway: { start: 0.14, amp: 6 } },
    flowerSprig:   { model: 'nature/flower_sprig', sway: { start: 0.16, amp: 4 } },
    flowerPatch:   { model: 'nature/flower_patch', sway: { start: 0.16, amp: 4 } },
    fern:          { model: 'nature/fern',        sway: { start: 0.24, amp: 6 } },
    bush:          { model: 'nature/bush',        sway: { start: 0.22, amp: 5 } },
    floweringBush: { model: 'nature/flower_bush', sway: { start: 0.22, amp: 5 } },
    reed:          { model: 'nature/reed',        sway: { start: 0.16, amp: 6 } },
    mushroom:      { model: 'nature/mushroom' },
    pebble:        { model: 'nature/rock_small' },
    shoreRock:     { model: 'nature/shore_rock' }
  };

  // Resolve geometry + material for a vegetation type: the home-grown GLB
  // model once loaded, otherwise the hand-built VEG_GEO fallback.
  function resolveVegAsset(type, scene3d) {
    const spec = VEG_MODELS[type];
    if (spec && RS.ModelLibrary && RS.ModelLibrary.available) {
      const rec = RS.ModelLibrary.get(spec.model);
      if (rec && rec.status === 'ready' && rec.kind === 'static' && rec.geometry) {
        const geo = rec.geometry;
        let mat;
        if (spec.sway) {
          RS.ModelLibrary.ensureFlex(geo, spec.sway, rec.bounds);
          const sm = RS.ModelLibrary.swayMaterials(rec);
          mat = sm ? (sm.length === 1 ? sm[0] : sm) : null;
        } else {
          const mats = RS.ModelLibrary.materialsFor(rec);
          mat = mats ? (mats.length === 1 ? mats[0] : mats) : null;
        }
        if (geo && mat) return { geo: geo, mat: mat, model: true };
      }
    }
    const geo = VEG_GEO[type];
    if (!geo) return null;
    const rigid = type === 'pebble' || type === 'shoreRock';
    const mat = rigid
      ? (scene3d._propMat || scene3d._atlasMat || (scene3d._propMat = new THREE.MeshLambertMaterial({ vertexColors: true })))
      : (scene3d._swayMat || (scene3d._swayMat = makeSwayMat(false)));
    return { geo: geo, mat: mat, model: false };
  }

  function buildVegScatter(world, scene3d) {
    initVegGeos();
    if (!RS.Biomes || !RS.Biomes.at) return;
    const biomeAt = RS.Biomes.at;
    const pathNear = RS.World && RS.World.pathNear ? RS.World.pathNear : null;
    const river = RS.RIVER, lake = RS.LAKE, bridge = RS.BRIDGE;
    const W = world.w || 24000, H = world.h || 16000;
    const zones = world.zones || [];
    const lairs = world.bossLairs || [];
    const camps = world.packCamps || [];
    const mobCamps = world.mobCamps || [];
    const containers = world.containers || [];
    const nodes = world.nodes || [];
    const mudAt = world.mudAt ? function (x, z) { return !!world.mudAt(x, z); } : null;

    const buckets = {};

    function bucketFor(x, z) {
      const ck = Math.floor(x / VEG_CHUNK) + '|' + Math.floor(z / VEG_CHUNK);
      let bk = buckets[ck];
      if (!bk) bk = buckets[ck] = {};
      return bk;
    }

    function addVeg(type, x, z, s, tint, rng) {
      const bk = bucketFor(x, z);
      let list = bk[type];
      if (!list) list = bk[type] = [];
      const ry = rng() * TAU;
      const j = 0.92 + 0.16 * rng();
      const dr = 1 + (rng() - 0.5) * 0.06;
      const dg = 1 + (rng() - 0.5) * 0.06;
      const db = 1 + (rng() - 0.5) * 0.06;
      list.push({
        x: x, y: scene3d.meshHeightRaw(x, z), z: z, ry: ry, s: s,
        r: tint[0] * j * dr, g: tint[1] * j * dg, b: tint[2] * j * db
      });
    }

    function inZone(x, z, pad) {
      for (let i = 0; i < zones.length; i++) {
        const q = zones[i];
        const rr = (q.radius || 84) + pad;
        const dx = x - q.x, dy = z - q.y;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      return false;
    }
    function inLair(x, z, pad) {
      for (let i = 0; i < lairs.length; i++) {
        const l = lairs[i];
        const rr = (l.radius || 120) + pad;
        const dx = x - l.x, dy = z - l.y;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      return false;
    }
    function inCamp(x, z, pad) {
      for (let i = 0; i < camps.length; i++) {
        const c = camps[i];
        const rr = (c.radius || 150) + pad;
        const dx = x - c.x, dy = z - c.y;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      for (let i = 0; i < mobCamps.length; i++) {
        const c = mobCamps[i];
        const rr = (c.radius || 160) + pad;
        const dx = x - c.x, dy = z - c.y;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      return false;
    }

    function nearLoot(x, z, pad) {
      for (let i = 0; i < containers.length; i++) {
        const c = containers[i];
        const rr = Math.max(c.w || 0, c.h || 0) * 0.5 + pad;
        const dx = x - c.x, dy = z - c.y;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const rr = Math.max(n.w || 0, n.h || 0) * 0.5 + pad;
        const dx = x - n.x, dy = z - n.y;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      return false;
    }

    function spotOk(x, z, biomeId, cat, type) {
      if (x < 100 || z < 100 || x > W - 100 || z > H - 100) return false;
      if (pathNear && pathNear(x, z, 84)) return false;
      if (world.onFlagstone(x, z)) return false;
      if (world.nearLandmark(x, z, 16)) return false;
      if (river && world.riverNear(x, z, 70)) return false;
      if (lake && world.lakeNear(x, z, 12)) return false;
      if (cat === 'cover') {
        if (inLair(x, z, 20)) return false;
        if (inZone(x, z, 16)) return false;
        if (inCamp(x, z, 26)) return false;
        if (nearLoot(x, z, 42)) return false;
      } else if (inZone(x, z, 8)) {
        return false;
      }
      if (nearLoot(x, z, 8)) return false;
      if (world.isBlocked(x, z, cat === 'cover' ? 16 : 10)) return false;
      if (biomeId === 'mirebog' && mudAt && mudAt(x, z)) {
        if (type !== 'reed' && type !== 'mushroom' && type !== 'grassTuft' && type !== 'grassClump') return false;
      }
      return true;
    }

    function pickWeighted(list, r) {
      let total = 0;
      for (let i = 0; i < list.length; i++) total += list[i][1];
      let v = r * total;
      for (let i = 0; i < list.length; i++) {
        v -= list[i][1];
        if (v <= 0) return list[i][0];
      }
      return list[list.length - 1][0];
    }

    function pickScale(type, cat, r) {
      const sc = VEG_SCALE[type] || {};
      const range = sc[cat] || sc.detail || sc.cover || sc.special || [0.8, 1.2];
      return range[0] + r * (range[1] - range[0]);
    }

    // Detail cells: grass tufts, small flowers, pebbles and mushrooms.
    const detailCell = 124;
    const dCols = Math.ceil(W / detailCell), dRows = Math.ceil(H / detailCell);
    const rngD = U.mulberry32((world.seed ^ 0x1b873593) >>> 0);
    for (let gy = 0; gy < dRows; gy++) {
      for (let gx = 0; gx < dCols; gx++) {
        const x = gx * detailCell + 6 + rngD() * (detailCell - 12);
        const z = gy * detailCell + 6 + rngD() * (detailCell - 12);
        const b = biomeAt(x, z);
        if (!b) continue;
        if (rngD() > (VEG_DENSITY[b.id] || 0.45)) continue;
        const type = pickWeighted(VEG_DETAIL[b.id] || VEG_DETAIL.pines, rngD());
        const s = pickScale(type, 'detail', rngD());
        if (!spotOk(x, z, b.id, 'detail', type)) continue;
        addVeg(type, x, z, s, VEG_TINT[b.id] || [1, 1, 1], rngD);
      }
    }

    // Cover cells: bushes, ferns, taller grass clumps, flower patches and
    // flowering bushes.
    const coverCell = 196;
    const cCols = Math.ceil(W / coverCell), cRows = Math.ceil(H / coverCell);
    const rngC = U.mulberry32((world.seed ^ 0x2545f491) >>> 0);
    for (let gy = 0; gy < cRows; gy++) {
      for (let gx = 0; gx < cCols; gx++) {
        const x = gx * coverCell + 10 + rngC() * (coverCell - 20);
        const z = gy * coverCell + 10 + rngC() * (coverCell - 20);
        const b = biomeAt(x, z);
        if (!b) continue;
        if (rngC() > (VEG_DENSITY[b.id] || 0.45) * 1.16) continue;
        const type = pickWeighted(VEG_COVER[b.id] || VEG_COVER.pines, rngC());
        const s = pickScale(type, 'cover', rngC());
        if (!spotOk(x, z, b.id, 'cover', type)) continue;
        addVeg(type, x, z, s, VEG_TINT[b.id] || [1, 1, 1], rngC);
      }
    }

    // Riverbank reeds, river stones and pale shore rocks hugging the waterline
    // and the raised grassy bank.
    if (river && river.points && river.points.length >= 2) {
      const hwR = river.halfWidth || 150;
      const rngR = U.mulberry32((world.seed ^ 0x3c6ef372) >>> 0);
      for (let k = 0; k < river.points.length - 1; k++) {
        const a = river.points[k], b = river.points[k + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const n = Math.max(1, Math.ceil(len / 72));
        const nx = -dy / len, ny = dx / len;
        for (let j = 0; j < n; j++) {
          const t = (j + rngR() * 0.8) / n;
          const sx = a[0] + dx * t, sy = a[1] + dy * t;
          for (let side = -1; side <= 1; side += 2) {
            if (rngR() > 0.74) continue;
            // Reeds & shore rocks on the bank rim just past the waterline.
            const off = hwR + 17 + rngR() * 34;
            const px = sx + nx * off * side, py = sy + ny * off * side;
            if (px < 120 || py < 120 || px > W - 120 || py > H - 120) continue;
            if (pathNear && pathNear(px, py, 42)) continue;
            if (world.onFlagstone(px, py)) continue;
            if (world.nearLandmark(px, py, 20)) continue;
            if (bridge && world.onBridge && world.onBridge(px, py, 80)) continue;
            if (world.isBlocked(px, py, 10)) continue;
            const b = biomeAt(px, py);
            if (!b) continue;
            const tint = VEG_TINT[b.id] || [1, 1, 1];
            addVeg('reed', px, py, 0.92 + rngR() * 0.55, tint, rngR);
            if (rngR() < 0.3) {
              const rx2 = px + nx * 22 * side + (rngR() - 0.5) * 26;
              const rz2 = py + ny * 22 * side + (rngR() - 0.5) * 26;
              if (rx2 > 120 && rz2 > 120 && rx2 < W - 120 && rz2 < H - 120 &&
                  !world.isBlocked(rx2, rz2, 12) && !(pathNear && pathNear(rx2, rz2, 32))) {
                addVeg('shoreRock', rx2, rz2, 0.65 + rngR() * 0.55, tint, rngR);
              }
            }
            // River stones and pebbles at the waterline.
            if (rngR() < 0.5) {
              const off2 = hwR + 4 + rngR() * 11;
              const qx = sx + nx * off2 * side + (rngR() - 0.5) * 8;
              const qy = sy + ny * off2 * side + (rngR() - 0.5) * 8;
              if (qx > 120 && qy > 120 && qx < W - 120 && qy < H - 120 &&
                  !(bridge && world.onBridge && world.onBridge(qx, qy, 60)) &&
                  !world.isBlocked(qx, qy, 6)) {
                addVeg('pebble', qx, qy, 0.85 + rngR() * 0.7, tint, rngR);
              }
            }
          }
        }
      }
    }

    // Silverwater lake: reeds at the waterline and pale rocks around the shore.
    if (lake) {
      const rngL = U.mulberry32((world.seed ^ 0x7a6f1b2d) >>> 0);
      const reedN = 54;
      for (let i = 0; i < reedN; i++) {
        const ang = (i / reedN) * TAU + (rngL() - 0.5) * 0.14;
        const f = 1.02 + rngL() * 0.06;
        const px = lake.x + Math.cos(ang) * lake.rx * f;
        const py = lake.y + Math.sin(ang) * lake.ry * f;
        if (px < 120 || py < 120 || px > W - 120 || py > H - 120) continue;
        if (world.lakeNear(px, py, 12)) continue;
        if (pathNear && pathNear(px, py, 50)) continue;
        if (world.onFlagstone(px, py)) continue;
        if (world.nearLandmark(px, py, 24)) continue;
        if (world.isBlocked(px, py, 8)) continue;
        const b = biomeAt(px, py) || { id: 'shore' };
        const tint = VEG_TINT[b.id] || [1, 1, 1];
        addVeg('reed', px, py, 0.92 + rngL() * 0.55, tint, rngL);
      }
      // Pebbles and river stones in the shallows around the waterline.
      const pebN = 72;
      for (let i = 0; i < pebN; i++) {
        const ang = (i / pebN) * TAU + rngL() * 0.5;
        const f = 0.99 + rngL() * 0.09;
        const px = lake.x + Math.cos(ang) * lake.rx * f;
        const py = lake.y + Math.sin(ang) * lake.ry * f;
        if (px < 130 || py < 130 || px > W - 130 || py > H - 130) continue;
        if (world.lakeNear(px, py, 12)) continue;
        if (pathNear && pathNear(px, py, 50)) continue;
        if (world.onFlagstone(px, py)) continue;
        if (world.nearLandmark(px, py, 22)) continue;
        if (world.isBlocked(px, py, 8)) continue;
        const b = biomeAt(px, py) || { id: 'shore' };
        const tint = VEG_TINT[b.id] || [1, 1, 1];
        addVeg('pebble', px, py, 0.8 + rngL() * 0.8, tint, rngL);
      }
      const rockN = 64;
      for (let i = 0; i < rockN; i++) {
        const ang = (i / rockN) * TAU + rngL() * 0.5;
        const f = 1.04 + rngL() * 0.10;
        const px = lake.x + Math.cos(ang) * lake.rx * f;
        const py = lake.y + Math.sin(ang) * lake.ry * f;
        if (px < 130 || py < 130 || px > W - 130 || py > H - 130) continue;
        if (pathNear && pathNear(px, py, 66)) continue;
        if (world.onFlagstone(px, py)) continue;
        if (world.nearLandmark(px, py, 26)) continue;
        if (world.isBlocked(px, py, 14)) continue;
        const b = biomeAt(px, py) || { id: 'shore' };
        const tint = VEG_TINT[b.id] || [1, 1, 1];
        addVeg('shoreRock', px, py, 0.9 + rngL() * 0.8, tint, rngL);
        if (rngL() < 0.45) {
          const rx2 = px + (rngL() - 0.5) * 52;
          const rz2 = py + (rngL() - 0.5) * 52;
          if (rx2 > 130 && rz2 > 130 && rx2 < W - 130 && rz2 < H - 130 &&
              !world.isBlocked(rx2, rz2, 14) && !(pathNear && pathNear(rx2, rz2, 40))) {
            addVeg('shoreRock', rx2, rz2, 0.5 + rngL() * 0.45, tint, rngL);
          }
        }
      }
    }

    // Creek banks: reeds and mossy shore rocks hugging both edges of the
    // winding streams, skipping stretches covered by footbridges.
    if (CREEKS.length) {
      initCreeks();
      const rngK = U.mulberry32((world.seed ^ 0x6f1a3b5d) >>> 0);
      for (let ci = 0; ci < CREEKS.length; ci++) {
        const cr = CREEKS[ci];
        const pts = cr.points || [];
        if (pts.length < 2) continue;
        const hw = cr.halfWidth || 52;
        for (let k = 0; k < pts.length - 1; k++) {
          const a = pts[k], b = pts[k + 1];
          const dx = b[0] - a[0], dy = b[1] - a[1];
          const len = Math.hypot(dx, dy);
          if (len < 1) continue;
          const n = Math.max(1, Math.ceil(len / 80));
          const tx = dx / len, ty = dy / len;
          const nx = -ty, ny = tx;
          for (let j = 0; j < n; j++) {
            const t = (j + rngK() * 0.7) / n;
            const sx = a[0] + dx * t, sy = a[1] + dy * t;
            for (let side = -1; side <= 1; side += 2) {
              if (rngK() > 0.68) continue;
              const off = hw + 6 + rngK() * 10;
              const px = sx + nx * off * side, py = sy + ny * off * side;
              if (px < 120 || py < 120 || px > W - 120 || py > H - 120) continue;
              if (pathNear && pathNear(px, py, 44)) continue;
              if (world.onFlagstone(px, py)) continue;
              if (onFootbridgeDeck(px, py, 12)) continue;
              if (onBridgeDeck(px, py, 60)) continue;
              if (world.isBlocked(px, py, 4)) continue;
              const b = biomeAt(px, py);
              if (!b) continue;
              const tint = VEG_TINT[b.id] || [1, 1, 1];
              addVeg('reed', px, py, 0.9 + rngK() * 0.5, tint, rngK);
              if (rngK() < 0.5) {
                // Pebbles and river stones around the creek waterline.
                const off2 = hw + 2 + rngK() * 8;
                const qx = sx + nx * off2 * side + (rngK() - 0.5) * 8;
                const qy = sy + ny * off2 * side + (rngK() - 0.5) * 8;
                if (qx > 120 && qy > 120 && qx < W - 120 && qy < H - 120 &&
                    !onFootbridgeDeck(qx, qy, 12) && !world.isBlocked(qx, qy, 4)) {
                  addVeg('pebble', qx, qy, 0.75 + rngK() * 0.7, tint, rngK);
                }
              }
              if (rngK() < 0.24) {
                const rx2 = px + nx * 20 * side + (rngK() - 0.5) * 24;
                const rz2 = py + ny * 20 * side + (rngK() - 0.5) * 24;
                if (rx2 > 120 && rz2 > 120 && rx2 < W - 120 && rz2 < H - 120 &&
                    !world.isBlocked(rx2, rz2, 6) && !(pathNear && pathNear(rx2, rz2, 36)) &&
                    !onFootbridgeDeck(rx2, rz2, 12)) {
                  addVeg('shoreRock', rx2, rz2, 0.55 + rngK() * 0.45, tint, rngK);
                }
              }
            }
          }
        }
      }
    }

    // Pond banks: reeds, shore rocks and pebbles ringing the mirebog pools.
    if (PONDS && PONDS.length) {
      const rngP = U.mulberry32((world.seed ^ 0x51a3c9e7) >>> 0);
      for (let pi = 0; pi < PONDS.length; pi++) {
        const p = PONDS[pi];
        const reedN = 26;
        for (let i = 0; i < reedN; i++) {
          const ang = (i / reedN) * TAU + (rngP() - 0.5) * 0.5;
          const f = 0.96 + rngP() * 0.1;
          const lx = Math.cos(ang) * p.rx * f, ly = Math.sin(ang) * p.ry * f;
          const px = p.x + lx * p.cs - ly * p.sn, py = p.y + lx * p.sn + ly * p.cs;
          if (px < 120 || py < 120 || px > W - 120 || py > H - 120) continue;
          if (pathNear && pathNear(px, py, 36)) continue;
          if (world.onFlagstone(px, py)) continue;
          if (world.nearLandmark(px, py, 18)) continue;
          if (world.isBlocked(px, py, 8)) continue;
          const b = biomeAt(px, py) || { id: 'mirebog' };
          const tint = VEG_TINT[b.id] || [1, 1, 1];
          addVeg('reed', px, py, 0.9 + rngP() * 0.5, tint, rngP);
          if (rngP() < 0.3) {
            const rx2 = px + (rngP() - 0.5) * 26;
            const rz2 = py + (rngP() - 0.5) * 26;
            if (rx2 > 120 && rz2 > 120 && rx2 < W - 120 && rz2 < H - 120 && !world.isBlocked(rx2, rz2, 10)) {
              addVeg('shoreRock', rx2, rz2, 0.6 + rngP() * 0.4, tint, rngP);
            }
          }
          if (rngP() < 0.3) {
            const px2 = px + (rngP() - 0.5) * 12;
            const py2 = py + (rngP() - 0.5) * 12;
            addVeg('pebble', px2, py2, 0.8 + rngP() * 0.6, tint, rngP);
          }
        }
      }
    }

    // Turn the per-chunk buckets into instanced meshes (home-grown GLB model
    // when loaded, hand-built VEG_GEO fallback otherwise).
    if (!scene3d._vegMeshes) scene3d._vegMeshes = [];
    scene3d._vegMeshes.length = 0;
    for (const ck in buckets) {
      const bk = buckets[ck];
      for (const type in bk) {
        const list = bk[type];
        if (!list || !list.length) continue;
        const res = resolveVegAsset(type, scene3d);
        if (!res) continue;
        const geo = res.geo;
        const mat = res.mat;
        const mesh = new THREE.InstancedMesh(geo, mat, list.length);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false; // per-chunk culling via _updateChunkCulling
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const gbs = geo.boundingSphere;
        const gcx = gbs.center.x, gcy = gbs.center.y, gcz = gbs.center.z, gr = gbs.radius;
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (let i = 0; i < list.length; i++) {
          const it = list[i];
          instMat(mesh, i, it.x, it.y, it.z, 0, it.ry, 0, it.s, it.s, it.s);
          _col.setRGB(it.r, it.g, it.b);
          mesh.setColorAt(i, _col);
          const rw = gr * it.s;
          const icx = it.x + gcx * it.s, icy = it.y + gcy * it.s, icz = it.z + gcz * it.s;
          if (icx - rw < minX) minX = icx - rw;
          if (icx + rw > maxX) maxX = icx + rw;
          if (icy - rw < minY) minY = icy - rw;
          if (icy + rw > maxY) maxY = icy + rw;
          if (icz - rw < minZ) minZ = icz - rw;
          if (icz + rw > maxZ) maxZ = icz + rw;
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.userData.rsBox = new THREE.Box3(
          new THREE.Vector3(minX, minY, minZ),
          new THREE.Vector3(maxX, maxY, maxZ)
        );
        mesh.matrixAutoUpdate = false;
        scene3d.propGroup.add(mesh);
        scene3d._vegMeshes.push(mesh);
      }
    }
  }

  // =============================================== enemy rig builders
  // Articulated low-poly OSRS monsters. Every enemy kind gets a jointed rig:
  // root → hips/torso → head, arms; legs; plus extras like a spider abdomen
  // and leg pairs, a wolf tail, or a treant canopy. Each joint is baked once
  // as merged vertex-coloured geometry in its pivot-local frame and drawn as
  // one InstancedMesh per part per kind, so camps of dozens of monsters stay
  // cheap on phones. All motion is procedural (idle breathing/sway, patrol
  // stride, alert lunge, melee windup/follow-through, caster thrust, heavy
  // slam windup/slam, hit flinch/knockback lean, and a collapse death).
  // Scaled to ENEMY_SCALE (0.6) of the authored heights: humanoids sit near
  // the 70 px adventurer, while bosses stay proportionally imposing.
  const ENEMY_INFO = {
    skeleton:       { h: 70,  hover: 0,  cap: 400 },
    zombie:         { h: 64,  hover: 0,  cap: 400 },
    goblin:         { h: 56,  hover: 0,  cap: 400 },
    spider:         { h: 29,  hover: 0,  cap: 300 },
    raider:         { h: 76,  hover: 0,  cap: 300 },
    wraith:         { h: 80,  hover: 13, cap: 300 },
    cultist:        { h: 73,  hover: 0,  cap: 300 },
    golem:          { h: 100, hover: 0,  cap: 300 },
    lich:           { h: 89,  hover: 10, cap: 100 },
    goblin_warlord: { h: 119, hover: 0,  cap: 24 },
    elder_treant:   { h: 171, hover: 0,  cap: 24 },
    wolf_matriarch:    { h: 74,  hover: 0,  cap: 24 },
    dread_archon:      { h: 152, hover: 0,  cap: 8 },
    obsidian_behemoth: { h: 168, hover: 0,  cap: 8 },
    abyssal_sovereign: { h: 148, hover: 16, cap: 8 }
  };
  const ENEMY_RIGS = {};
  const ENEMY_TELEGRAPH_COLORS = {
    lich: '#e0c8ff',
    goblin_warlord: '#ffd6aa',
    elder_treant: '#c8ffd4',
    wolf_matriarch: '#d8ecff',
    dread_archon: '#ff7ee6',
    obsidian_behemoth: '#ff9a5c',
    abyssal_sovereign: '#8cffca',
    _default: '#ffb056'
  };

  // Scratch objects for enemy rig geometry building and per-frame transforms.
  const _emDir = new THREE.Vector3();
  const _emQ = new THREE.Quaternion();
  const _emE = new THREE.Euler();
  const _emRoot = new THREE.Matrix4();
  const _emBody = new THREE.Matrix4();
  const _emHead = new THREE.Matrix4();
  const _emTmp = new THREE.Matrix4();
  const _emV = new THREE.Vector3();
  const _emS = new THREE.Vector3();
  const _emCol = new THREE.Color();

  // Tapered limb segment from (px,py,pz) to (px+dx,py+dy,pz+dz), baked into
  // the parts list so the geometry lives in the joint's local frame.
  function segPart(parts, color, px, py, pz, dx, dy, dz, rBase, rTip, sides) {
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.001) return;
    const g = new THREE.CylinderGeometry(rTip, rBase, len, sides || 6, 1);
    _emDir.set(dx / len, dy / len, dz / len);
    _emQ.setFromUnitVectors(_Y, _emDir);
    _emE.setFromQuaternion(_emQ, 'YXZ');
    parts.push(part(g, color, px + dx * 0.5, py + dy * 0.5, pz + dz * 0.5, _emE.x, _emE.y, _emE.z));
  }

  // Cone spike from (px,py,pz) along vector (dx,dy,dz) (length = cone height).
  function conePart(parts, color, px, py, pz, dx, dy, dz, r, sides) {
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.001) return;
    const g = new THREE.ConeGeometry(r, len, sides || 4, 1);
    _emDir.set(dx / len, dy / len, dz / len);
    _emQ.setFromUnitVectors(_Y, _emDir);
    _emE.setFromQuaternion(_emQ, 'YXZ');
    parts.push(part(g, color, px + dx * 0.5, py + dy * 0.5, pz + dz * 0.5, _emE.x, _emE.y, _emE.z));
  }

  // Clawed fingers fanning out from the hand along the forearm direction.
  function claws(parts, hx, hy, dx, dy, color, r, len, count) {
    const ang = Math.atan2(dy, dx);
    const n = count || 3;
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 0.38;
      const a = ang + off;
      conePart(parts, color, hx, hy, 0, Math.cos(a) * len, Math.sin(a) * len, 0, r, 4);
    }
  }

  // Jointed leg hanging from the hip pivot (origin) to the ground. The
  // bottom of the foot sits at local y = -cfg.hipY so feet land on the
  // terrain at the root.
  function buildLegGeo(cfg) {
    const parts = [];
    const len = cfg.hipY;
    const upper = len * (cfg.legUpperFrac || 0.48);
    const bootH = cfg.bootH || 4;
    const bootL = cfg.bootL || 9;
    const bootW = cfg.bootW || 6;
    const shin = len - upper - bootH;
    parts.push(part(new THREE.SphereGeometry(cfg.hipR || 5, 7, 5), cfg.legColor, 0, 0, 0));
    segPart(parts, cfg.legColor, 0, 0, 0, 0, -upper, 0, cfg.legRTop, cfg.legRMid, 6);
    parts.push(part(new THREE.SphereGeometry(cfg.kneeR || cfg.legRMid, 6, 4), cfg.kneeColor || cfg.legColor, 0, -upper, 0));
    segPart(parts, cfg.legColor, 0, -upper, 0, 0, -shin, 0, cfg.legRMid, cfg.legRBot, 6);
    const footX = cfg.footX === undefined ? 2.5 : cfg.footX;
    parts.push(part(new THREE.BoxGeometry(bootL, bootH, bootW), cfg.bootColor || cfg.legColor, footX, -len + bootH * 0.5, 0));
    return mergeParts(parts);
  }

  // Jointed arm hanging from the shoulder pivot (origin). Upper arm down to
  // the elbow, forearm bent forward by cfg.armBend, hand at the tip. The
  // optional weaponFn adds per-kind weapons in the hand's local frame.
  function buildArmGeo(cfg, weaponFn, side) {
    const parts = [];
    const UL = cfg.armUpper, FL = cfg.armFore, bend = cfg.armBend;
    parts.push(part(new THREE.SphereGeometry(cfg.shoulderR || 5, 7, 5), cfg.armColor, 0, 0, 0));
    segPart(parts, cfg.armColor, 0, 0, 0, 0, -UL, 0, cfg.armRTop, cfg.armRBot, 6);
    if (cfg.sleeveLen) {
      const sr = cfg.armRTop * 2.06;
      parts.push(part(new THREE.BoxGeometry(sr, cfg.sleeveLen, sr), cfg.sleeveColor || cfg.armColor, 0, -cfg.sleeveLen * 0.5 - 1, 0));
    }
    const foreCol = cfg.armForeColor || cfg.armColor;
    parts.push(part(new THREE.SphereGeometry(cfg.elbowR || cfg.armRBot * 1.15, 6, 4), foreCol, 0, -UL, 0));
    const dx = Math.sin(bend), dy = -Math.cos(bend);
    segPart(parts, foreCol, 0, -UL, 0, dx * FL, dy * FL, 0, cfg.armRBot, cfg.handR || cfg.armRBot * 0.85, 6);
    const hx = dx * FL, hy = -UL + dy * FL;
    parts.push(part(new THREE.SphereGeometry(cfg.handR || 4, 6, 5), cfg.handColor || foreCol, hx, hy, 0));
    if (weaponFn) weaponFn(parts, hx, hy, dx, dy, side);
    return mergeParts(parts);
  }

  // Gold/rank plating for humanoids, in the hips-local frame so it rides on
  // the torso: pauldrons, chest plate, belt plate and a neck collar of spikes.
  // Vertex colour is near-white so the per-instance rank colour tints it.
  function humanoidRank(cfg, opts) {
    const o = opts || {};
    const parts = [];
    const sy = cfg.shoulderY, sz = cfg.shoulderZ;
    const paR = o.pauldronR || 7.2;
    parts.push(part(new THREE.SphereGeometry(paR, 7, 5), '#fff8e4', 0, sy + 1.5, sz, 0, 0, 0, 1.12, 1.15, 1.0));
    parts.push(part(new THREE.SphereGeometry(paR, 7, 5), '#fff8e4', 0, sy + 1.5, -sz, 0, 0, 0, 1.12, 1.15, 1.0));
    // chest plate on the front of the torso
    const chestY = o.chestY !== undefined ? o.chestY : sy - 6;
    parts.push(part(new THREE.BoxGeometry(o.chestT || 4.5, o.chestH || 15, o.chestW || 22), '#fff8e4', o.chestX || 9.5, chestY, 0, 0.06, 0, 0));
    parts.push(part(new THREE.BoxGeometry(o.chestT || 4.5, 5, (o.chestW || 22) * 0.62), '#fff8e4', (o.chestX || 9.5) + 1.2, chestY + 2, 0, 0.06, 0, 0));
    // belt plate
    parts.push(part(new THREE.BoxGeometry(o.beltT || 4.8, 7, o.beltW || 24), '#fff8e4', o.beltX || 8.6, 4, 0));
    // collar spikes rising behind the neck
    const cR = o.collarR || 2.4, cH = o.collarH || 13, gap = o.collarGap || 9;
    for (let k = -1; k <= 1; k++) {
      const baseY = cfg.neckY + 1 + cH * 0.5;
      conePart(parts, '#fff8e4', 0, baseY, k * gap, k * 3.5, cH, k * 4, cR, 4);
    }
    return parts;
  }

  // Generic humanoid rig: hips → torso/head + arms + two legs, with an
  // optional rank plating mesh. Builders supply the body/head/rank parts and
  // the limb dimensions.
  function makeHumanoid(cfg) {
    const legGeo = buildLegGeo(cfg);
    const armL = buildArmGeo(cfg, cfg.weaponL || null, -1);
    const armR = buildArmGeo(cfg, cfg.weaponR || null, 1);
    const body = mergeParts(cfg.buildBody());
    const head = mergeParts(cfg.buildHead());
    const rank = cfg.buildRank ? mergeParts(cfg.buildRank()) : null;
    return {
      hipY: cfg.hipY, hipZ: cfg.hipZ,
      shoulderY: cfg.shoulderY, shoulderZ: cfg.shoulderZ,
      neckY: cfg.neckY,
      hover: cfg.hover || 0,
      caster: !!cfg.caster,
      meleeArm: cfg.meleeArm || 'R',
      twoHanded: !!cfg.twoHanded,
      amp: cfg.amp || 1,
      auraR: cfg.auraR || 30,
      auraH: cfg.auraH || 1,
      leanIdle: cfg.lean || 0.03,
      cullR: cfg.cullR || 48,
      pose: cfg.pose || null,
      parts: { body: body, head: head, armL: armL, armR: armR, legL: legGeo, legR: legGeo },
      rank: rank
    };
  }

  // ---- skeleton: bony crypt caster, thin limbs, amber eye sockets ----
  function skeletonRig() {
    const cfg = {
      hipY: 62, hipZ: 9, shoulderY: 28, shoulderZ: 12, neckY: 31,
      lean: 0.03, cullR: 40,
      legColor: '#d8d1bd', kneeColor: '#e8e2cf', bootColor: '#8f856a', bootH: 4,
      legRTop: 4.3, legRMid: 3.1, legRBot: 2.3, hipR: 5.2, kneeR: 3.0, footX: 3,
      armColor: '#e6e0cd', armForeColor: '#d8d1bd', handColor: '#f1ead8',
      armUpper: 18, armFore: 16, armBend: 0.45, armRTop: 4.6, armRBot: 3.0,
      shoulderR: 4.8, elbowR: 3.2, handR: 4.2, amp: 0.9, auraR: 30, caster: true,
      buildBody: function () {
        const b = [];
        b.push(part(new THREE.BoxGeometry(15, 8, 21), '#c9c1ab', 0, 1, 0));
        segPart(b, '#b9b3a4', 0, 4, 0, 0, 22, 0, 2.4, 2.9, 5);
        b.push(part(new THREE.BoxGeometry(13, 4, 25), '#e8e2cf', 0, 17.5, 0, 0, 0, 0.04));
        b.push(part(new THREE.BoxGeometry(12.5, 4, 24), '#e8e2cf', 0, 21.5, 0, 0, 0, 0.04));
        b.push(part(new THREE.BoxGeometry(11.5, 4, 22), '#e8e2cf', 0, 25.5, 0, 0, 0, 0.04));
        b.push(part(new THREE.BoxGeometry(5, 13, 5), '#d8d1bd', 5.5, 21.5, 0));
        b.push(part(new THREE.BoxGeometry(7, 4.5, 32), '#d8d1bd', 0, 29, 0));
        segPart(b, '#c9c1ab', 0, 30, 0, 0, 6, 0, 3.0, 3.6, 5);
        b.push(part(new THREE.BoxGeometry(5, 20, 18), '#5a4a34', -8, 20, 0, 0.1, 0, 0));
        b.push(part(new THREE.BoxGeometry(4.2, 6, 23), '#5a4a34', 4.2, 4, 0));
        tileColors(b, ['#5a4a34'], 'cloth');
        return b;
      },
      buildHead: function () {
        const h = [];
        h.push(part(new THREE.SphereGeometry(11.5, 8, 6), '#f1ead8', 0, 12, 0));
        h.push(part(new THREE.BoxGeometry(11, 5.5, 13), '#e6e0cd', 3.5, 5.5, 0));
        h.push(part(new THREE.BoxGeometry(3.5, 3.5, 24), '#d8d1bd', 7.8, 17.5, 0));
        h.push(part(new THREE.SphereGeometry(3.4, 6, 4), '#2f291d', 8.8, 13.4, 4.6));
        h.push(part(new THREE.SphereGeometry(3.4, 6, 4), '#2f291d', 8.8, 13.4, -4.6));
        h.push(part(new THREE.SphereGeometry(1.3, 5, 4), '#ffdf6a', 10.2, 13.4, 4.6));
        h.push(part(new THREE.SphereGeometry(1.3, 5, 4), '#ffdf6a', 10.2, 13.4, -4.6));
        h.push(part(new THREE.BoxGeometry(1.6, 3, 8), '#2f291d', 9.2, 7.4, 0));
        return h;
      },
      buildRank: function () { return humanoidRank(cfg, { chestX: 9.8, chestW: 20, chestH: 14 }); }
    };
    return makeHumanoid(cfg);
  }

  // ---- zombie: hunched husk, long reaching arms, ragged clothes ----
  function zombieRig() {
    const cfg = {
      hipY: 54, hipZ: 10, shoulderY: 22, shoulderZ: 12.5, neckY: 30,
      lean: 0.16, cullR: 42,
      legColor: '#4a4438', kneeColor: '#3a352e', bootColor: '#2f2a24', bootH: 4.5,
      legRTop: 5.6, legRMid: 4.4, legRBot: 3.6, hipR: 6.5, kneeR: 4.2, footX: 2.4,
      armColor: '#7f9a6b', armForeColor: '#93ac78', handColor: '#9ab678',
      armUpper: 21, armFore: 19, armBend: 0.72, armRTop: 5.2, armRBot: 3.8,
      sleeveColor: '#3f5a44', sleeveLen: 14, shoulderR: 5.8, elbowR: 3.8, handR: 4.6,
      amp: 1.0, auraR: 32, meleeArm: 'both', twoHanded: true,
      weaponL: function (parts, hx, hy, dx, dy) { claws(parts, hx, hy, dx, dy, '#9ab678', 1.4, 8, 3); },
      weaponR: function (parts, hx, hy, dx, dy) { claws(parts, hx, hy, dx, dy, '#9ab678', 1.4, 8, 3); },
      buildBody: function () {
        const b = [];
        b.push(part(new THREE.CylinderGeometry(15.5, 20, 32, 6, 1), '#7f9a6b', 0, 15, 0));
        b.push(part(new THREE.BoxGeometry(16, 7, 30), '#3f5a44', 0, 26, 0));
        b.push(part(new THREE.BoxGeometry(10, 14, 20), '#6d8a5c', -8, 23, 0, 0, 0, 0.2));
        b.push(part(new THREE.BoxGeometry(4, 12, 8), '#5a6a4a', 11.5, 14, 0));
        b.push(part(new THREE.BoxGeometry(4, 6, 24), '#3a352e', 0, 5, 0));
        b.push(part(new THREE.BoxGeometry(3, 7, 9), '#3f5a44', 10, 22, 10, 0, 0, 0.2));
        b.push(part(new THREE.BoxGeometry(3, 7, 9), '#3f5a44', 10, 22, -10, 0, 0, 0.2));
        return b;
      },
      buildHead: function () {
        const h = [];
        h.push(part(new THREE.SphereGeometry(11, 8, 6), '#8aa66a', 0, 11, 0));
        h.push(part(new THREE.BoxGeometry(11, 5, 12), '#6f8a5c', 3.5, 5, 0));
        h.push(part(new THREE.BoxGeometry(2.2, 2.2, 9), '#2f2a1e', 11.5, 8, 0));
        h.push(part(new THREE.SphereGeometry(3.4, 6, 4), '#2f3a1e', 8.8, 13.8, 4.5));
        h.push(part(new THREE.SphereGeometry(3.4, 6, 4), '#2f3a1e', 8.8, 13.8, -4.5));
        h.push(part(new THREE.SphereGeometry(1.1, 5, 4), '#ffe27a', 10.1, 13.8, 4.5));
        h.push(part(new THREE.SphereGeometry(1.1, 5, 4), '#ffe27a', 10.1, 13.8, -4.5));
        h.push(part(new THREE.BoxGeometry(8, 3, 12), '#4a4438', -5, 20, 0, 0.2, 0, 0));
        return h;
      },
      buildRank: function () { return humanoidRank(cfg, { chestX: 16.2, chestW: 24, chestH: 14, chestY: 18, beltX: 18.2 }); }
    };
    return makeHumanoid(cfg);
  }

  // ---- goblin: small green brawler, big ears and snout, spiked club ----
  function goblinRig() {
    const cfg = {
      hipY: 42, hipZ: 7.5, shoulderY: 17, shoulderZ: 10, neckY: 21,
      lean: 0.09, cullR: 36,
      legColor: '#5fb04a', kneeColor: '#4fa03c', bootColor: '#4a3a22', bootH: 3.5,
      legRTop: 4.2, legRMid: 3.4, legRBot: 2.7, hipR: 5, kneeR: 3.3, footX: 2,
      armColor: '#5fb04a', armForeColor: '#67b852', handColor: '#67b852',
      armUpper: 15, armFore: 14, armBend: 0.35, armRTop: 4, armRBot: 2.9,
      shoulderR: 4.5, elbowR: 2.9, handR: 4, amp: 1.0, auraR: 26, meleeArm: 'R',
      weaponL: function (parts, hx, hy, dx, dy) { claws(parts, hx, hy, dx, dy, '#4a9a3a', 1.2, 7, 3); },
      weaponR: function (parts, hx, hy, dx, dy) {
        const len = 20;
        segPart(parts, '#8a6a3a', hx, hy, 0, dx * len, dy * len, 0, 2.2, 2.8, 5);
        const cx = hx + dx * (len + 4), cy = hy + dy * (len + 4);
        parts.push(part(new THREE.IcosahedronGeometry(6.2, 0), '#8a7a5a', cx, cy, 0));
        conePart(parts, '#b8a888', cx, cy, 0, dx * 9, dy * 9 + 1, 0, 2, 4);
        conePart(parts, '#b8a888', cx, cy, 0, dx * 6 + 1, dy * 6, 5.5, 2, 4);
        conePart(parts, '#b8a888', cx, cy, 0, dx * 6 + 1, dy * 6, -5.5, 2, 4);
      },
      buildBody: function () {
        const b = [];
        b.push(part(new THREE.CylinderGeometry(12, 16.5, 22, 6, 1), '#5fb04a', 0, 11, 0));
        b.push(part(new THREE.CylinderGeometry(17, 19, 10, 6, 1), '#7a5a34', 0, 3, 0));
        b.push(part(new THREE.BoxGeometry(5, 21, 4), '#4a3a22', 0, 6, 0));
        b.push(part(new THREE.BoxGeometry(3, 5, 24), '#7a5a34', 7, 15, 0));
        b.push(part(new THREE.BoxGeometry(4, 8, 9), '#7a5a34', 10, 9, 9, 0, 0, 0.25));
        b.push(part(new THREE.BoxGeometry(4, 8, 9), '#7a5a34', 10, 9, -9, 0, 0, 0.25));
        return b;
      },
      buildHead: function () {
        const h = [];
        h.push(part(new THREE.SphereGeometry(13, 8, 6), '#67b852', 0, 15, 0));
        conePart(h, '#5fb04a', 8, 13, 0, 15, 0, 0, 6, 5);
        conePart(h, '#4a9a3a', -1, 19, 11.5, 0, 12, 10, 4, 4);
        conePart(h, '#4a9a3a', -1, 19, -11.5, 0, 12, -10, 4, 4);
        h.push(part(new THREE.BoxGeometry(4, 4, 24), '#4a9a3a', 7, 20, 0, 0, 0, 0.1));
        h.push(part(new THREE.SphereGeometry(3.6, 6, 4), '#ffe27a', 11, 16, 5.2));
        h.push(part(new THREE.SphereGeometry(3.6, 6, 4), '#ffe27a', 11, 16, -5.2));
        h.push(part(new THREE.SphereGeometry(1.5, 5, 4), '#2f291d', 12.5, 16, 5.2));
        h.push(part(new THREE.SphereGeometry(1.5, 5, 4), '#2f291d', 12.5, 16, -5.2));
        h.push(part(new THREE.BoxGeometry(2, 2.4, 10), '#3a5a22', 13.5, 9.8, 0));
        conePart(h, '#f4efd8', 13.6, 10, 3.4, 0.6, -4, 0, 1.3, 4);
        conePart(h, '#f4efd8', 13.6, 10, -3.4, 0.6, -4, 0, 1.3, 4);
        return h;
      },
      buildRank: function () { return humanoidRank(cfg, { chestX: 12.8, chestW: 18, chestH: 12, chestY: 13, beltX: 16, pauldronR: 5.4, collarGap: 6, collarH: 9, collarR: 1.8 }); }
    };
    return makeHumanoid(cfg);
  }

  // ---- raider: hostile scavenger, hooded, leather vest, scimitar ----
  function raiderRig() {
    const cfg = {
      hipY: 64, hipZ: 10.5, shoulderY: 27, shoulderZ: 13.5, neckY: 35,
      lean: 0.04, cullR: 46,
      legColor: '#4f3d27', kneeColor: '#3a2e1c', bootColor: '#3a2a1c', bootH: 5,
      legRTop: 5.8, legRMid: 4.6, legRBot: 3.6, hipR: 7, kneeR: 4.4, footX: 2.5,
      armColor: '#7a5a3a', armForeColor: '#d9b08a', handColor: '#d9b08a',
      armUpper: 20, armFore: 18, armBend: 0.35, armRTop: 5, armRBot: 3.6,
      sleeveColor: '#5a4026', sleeveLen: 13, shoulderR: 5.5, elbowR: 3.8, handR: 4.4,
      amp: 1.0, auraR: 34, meleeArm: 'R',
      weaponL: function (parts, hx, hy, dx, dy) { claws(parts, hx, hy, dx, dy, '#d9b08a', 1.3, 8, 3); },
      weaponR: function (parts, hx, hy, dx, dy) {
        const ang = Math.atan2(dy, dx);
        parts.push(part(new THREE.BoxGeometry(27, 3.4, 6.2), '#b8c0c8', hx + dx * 18, hy + dy * 18, 0, 0, 0, ang));
        parts.push(part(new THREE.BoxGeometry(4.5, 3.2, 11), '#8a6a3a', hx + dx * 5, hy + dy * 5, 0, 0, 0, ang));
        parts.push(part(new THREE.BoxGeometry(9, 2.8, 2.8), '#4a3a22', hx - dx * 2, hy - dy * 2, 0, 0, 0, ang));
      },
      buildBody: function () {
        const b = [];
        b.push(part(new THREE.CylinderGeometry(17, 21, 34, 6, 1), '#7a5a3a', 0, 17, 0));
        b.push(part(new THREE.BoxGeometry(4.5, 22, 26), '#5a4026', 8.8, 18, 0));
        b.push(part(new THREE.CylinderGeometry(21, 22, 6, 6, 1), '#c04a3a', 0, 5, 0));
        b.push(part(new THREE.BoxGeometry(10, 16, 20), '#4a3a26', -10, 20, 0));
        b.push(part(new THREE.BoxGeometry(3, 26, 4), '#3a2e1c', 7, 22, 8, 0, 0, 0.5));
        b.push(part(new THREE.BoxGeometry(5, 5, 5), '#ffcf40', 10.5, 5, 0));
        return b;
      },
      buildHead: function () {
        const h = [];
        h.push(part(new THREE.SphereGeometry(12, 8, 6), '#d9b08a', 0, 13, 0));
        h.push(part(new THREE.ConeGeometry(14, 16, 6, 1), '#5f4a34', -2, 20, 0, 0, 0, 0.06));
        h.push(part(new THREE.BoxGeometry(2.4, 3, 24), '#c04a3a', 3, 17, 0));
        h.push(part(new THREE.SphereGeometry(3, 6, 4), '#2f291d', 9.4, 14.4, 4.5));
        h.push(part(new THREE.SphereGeometry(3, 6, 4), '#2f291d', 9.4, 14.4, -4.5));
        h.push(part(new THREE.SphereGeometry(1.1, 5, 4), '#ffe27a', 10.6, 14.4, 4.5));
        h.push(part(new THREE.SphereGeometry(1.1, 5, 4), '#ffe27a', 10.6, 14.4, -4.5));
        h.push(part(new THREE.BoxGeometry(7, 8, 12), '#4a3a2a', 6, 4, 0));
        h.push(part(new THREE.BoxGeometry(8, 4, 5), '#c04a3a', -9, 9, 0, 0, 0, -0.3));
        return h;
      },
      buildRank: function () { return humanoidRank(cfg, { chestX: 17.6, chestW: 24, chestH: 16, chestY: 21, beltX: 19.8 }); }
    };
    return makeHumanoid(cfg);
  }

  // ---- cultist: hooded robe caster with a staff orb ----
  function cultistRig() {
    const cfg = {
      hipY: 58, hipZ: 11, shoulderY: 24, shoulderZ: 13, neckY: 34,
      lean: 0.02, cullR: 42,
      legColor: '#3a2a1c', kneeColor: '#2f2317', bootColor: '#2f2317', bootH: 4,
      legRTop: 5, legRMid: 4, legRBot: 3, hipR: 5.5, kneeR: 4, footX: 2,
      armColor: '#a03038', armForeColor: '#8a2a30', handColor: '#e2c4a0',
      armUpper: 20, armFore: 18, armBend: 0.45, armRTop: 5.2, armRBot: 3.8,
      sleeveColor: '#7a2428', sleeveLen: 14, shoulderR: 5.6, elbowR: 3.8, handR: 4.2,
      amp: 0.9, auraR: 34, caster: true,
      weaponR: function (parts, hx, hy, dx, dy) {
        segPart(parts, '#5a3a22', hx, hy + 2, 0, 0, 46, 0, 2.0, 1.6, 5);
        segPart(parts, '#5a3a22', hx, hy - 24, 0, 0, 20, 0, 2.0, 1.8, 5);
        parts.push(part(new THREE.OctahedronGeometry(6.5, 0), '#ffdf6a', hx, hy + 51, 0));
        parts.push(part(new THREE.SphereGeometry(4.2, 6, 5), '#ff8a4c', hx, hy + 51, 0));
        parts.push(part(new THREE.BoxGeometry(3, 5, 12), '#8a6a3a', hx, hy + 44, 0));
      },
      buildBody: function () {
        const b = [];
        // robe skirt widening toward the hem; hem lands on the ground.
        b.push(part(new THREE.CylinderGeometry(17, 26, 60, 7, 1), '#a03038', 0, -28, 0));
        b.push(part(new THREE.CylinderGeometry(16, 24, 4, 7, 1), '#5a1c22', 0, -56, 0));
        b.push(part(new THREE.CylinderGeometry(15, 19, 30, 7, 1), '#7a2428', 0, 17, 0));
        b.push(part(new THREE.BoxGeometry(5, 30, 6), '#5a1c22', 12, 24, 0, 0.15, 0, 0));
        b.push(part(new THREE.BoxGeometry(4, 6, 24), '#c9a04a', 0, 6, 0));
        b.push(part(new THREE.BoxGeometry(4, 8, 9), '#5a1c22', 14, 6, 0, 0, 0, -0.3));
        b.push(part(new THREE.BoxGeometry(11, 5, 8), '#2f2317', 7, -54, 5.5));
        b.push(part(new THREE.BoxGeometry(11, 5, 8), '#2f2317', 7, -54, -5.5));
        return b;
      },
      buildHead: function () {
        const h = [];
        h.push(part(new THREE.SphereGeometry(11.5, 8, 6), '#e2c4a0', 0, 12, 0));
        h.push(part(new THREE.ConeGeometry(17.5, 24, 6, 1), '#5a1c22', -1, 18, 0, 0, 0, 0.08));
        h.push(part(new THREE.BoxGeometry(8, 5, 24), '#4a141a', 5, 19.5, 0, 0, 0, 0.12));
        h.push(part(new THREE.SphereGeometry(3.2, 6, 4), '#2f1a12', 8.8, 13.4, 4.6));
        h.push(part(new THREE.SphereGeometry(3.2, 6, 4), '#2f1a12', 8.8, 13.4, -4.6));
        h.push(part(new THREE.SphereGeometry(1.4, 5, 4), '#ffdf6a', 10.1, 13.4, 4.6));
        h.push(part(new THREE.SphereGeometry(1.4, 5, 4), '#ffdf6a', 10.1, 13.4, -4.6));
        h.push(part(new THREE.BoxGeometry(9, 26, 7), '#5a1c22', -9, 8, 0, 0.25, 0, 0));
        return h;
      },
      buildRank: function () {
        const parts = humanoidRank(cfg, { chestX: 15.8, chestW: 22, chestH: 14, chestY: 20, beltX: 16.8, pauldronR: 6.4 });
        parts.push(part(new THREE.OctahedronGeometry(5, 0), '#fff8e4', 17, 21, 0));
        return parts;
      }
    };
    return makeHumanoid(cfg);
  }

  // ---- wraith: floating spectral caster, trailing shroud wisps ----
  function wraithRig() {
    const cfg = {
      hipY: 34, hipZ: 0, shoulderY: 52, shoulderZ: 13, neckY: 62,
      armColor: '#6a6ad8', armForeColor: '#8a8ae8', handColor: '#bfe8ff',
      armUpper: 16, armFore: 20, armBend: 0.5, armRTop: 5, armRBot: 3.4,
      shoulderR: 5.5, elbowR: 3.6, handR: 3.8, amp: 0.85, auraR: 36, caster: true,
      weaponL: function (parts, hx, hy, dx, dy) { claws(parts, hx, hy, dx, dy, '#bfe8ff', 1.2, 9, 3); },
      weaponR: function (parts, hx, hy, dx, dy) { claws(parts, hx, hy, dx, dy, '#bfe8ff', 1.2, 9, 3); }
    };
    const bodyParts = [];
    bodyParts.push(part(new THREE.CylinderGeometry(14, 20, 48, 6, 1), '#4a4ac8', 0, 26, 0));
    bodyParts.push(part(new THREE.CylinderGeometry(19, 27, 30, 6, 1), '#3a3a90', 0, -17, 0));
    bodyParts.push(part(new THREE.ConeGeometry(11, 56, 5, 1), '#6a6ae0', 0, 22, 0));
    bodyParts.push(part(new THREE.BoxGeometry(30, 10, 34), '#5a5ad8', 0, 50, 0));
    bodyParts.push(part(new THREE.BoxGeometry(8, 40, 26), '#3a3a90', -10, 40, 0));
    bodyParts.push(part(new THREE.CylinderGeometry(21, 22, 6, 6, 1), '#2b2b6a', 0, 8, 0));
    bodyParts.push(part(new THREE.BoxGeometry(4, 5, 9), '#bfe8ff', 14.5, 9, 0));
    const headParts = [];
    headParts.push(part(new THREE.SphereGeometry(13, 8, 6), '#2b2b6a', 0, 14, 0));
    headParts.push(part(new THREE.ConeGeometry(20, 28, 6, 1), '#3a3a90', 0, 24, 0));
    headParts.push(part(new THREE.SphereGeometry(3.5, 6, 5), '#bfe8ff', 10, 15, 5));
    headParts.push(part(new THREE.SphereGeometry(3.5, 6, 5), '#bfe8ff', 10, 15, -5));
    headParts.push(part(new THREE.SphereGeometry(1.6, 5, 4), '#e8fbff', 11.5, 15, 5));
    headParts.push(part(new THREE.SphereGeometry(1.6, 5, 4), '#e8fbff', 11.5, 15, -5));
    // trailing robe wisps hanging under the hem (separate swaying part)
    const tailParts = [];
    conePart(tailParts, '#6a6ae0', 0, 0, 0, -8, -20, 0, 6, 5);
    conePart(tailParts, '#5a5ad8', 0, 0, 0, -12, -15, 8, 5, 4);
    conePart(tailParts, '#5a5ad8', 0, 0, 0, -12, -15, -8, 5, 4);
    conePart(tailParts, '#8a8ae8', 0, 0, 0, 4, -18, 0, 4, 4);
    // rank plating: shoulder runes, chest sigil, crown spikes above the hood
    const rankParts = [];
    rankParts.push(part(new THREE.OctahedronGeometry(6.4, 0), '#fff8e4', 0, 53, 13));
    rankParts.push(part(new THREE.OctahedronGeometry(6.4, 0), '#fff8e4', 0, 53, -13));
    rankParts.push(part(new THREE.OctahedronGeometry(5, 0), '#fff8e4', 15.5, 36, 0));
    rankParts.push(part(new THREE.BoxGeometry(4.5, 8, 26), '#fff8e4', 13, 30, 0, 0.1, 0, 0));
    for (let k = -2; k <= 2; k++) {
      const z = k * 7;
      conePart(rankParts, '#fff8e4', 0, 84, z, k * 2, 16, k * 3.4, 2.2, 4);
    }
    return {
      hipY: cfg.hipY, hipZ: 0, shoulderY: cfg.shoulderY, shoulderZ: cfg.shoulderZ, neckY: cfg.neckY,
      hover: 22, caster: true, meleeArm: 'R', twoHanded: false, amp: cfg.amp, auraR: cfg.auraR, auraH: 1.4,
      pose: null,
      parts: {
        body: mergeParts(bodyParts),
        head: mergeParts(headParts),
        armL: buildArmGeo(cfg, cfg.weaponL, -1),
        armR: buildArmGeo(cfg, cfg.weaponR, 1),
        tail: mergeParts(tailParts)
      },
      tailPivot: [0, -30, 0],
      rank: mergeParts(rankParts)
    };
  }

  // ---- golem: towering stone construct, massive fists and mossy plates ----
  function golemRig() {
    const cfg = {
      hipY: 80, hipZ: 22, shoulderY: 44, shoulderZ: 28, neckY: 54,
      lean: 0.06, cullR: 70,
      legColor: '#8a8574', kneeColor: '#7c7766', bootColor: '#6f6a5c', bootH: 10,
      legRTop: 13, legRMid: 11, legRBot: 9, hipR: 13, kneeR: 11, footX: 3,
      bootL: 26, bootW: 20,
      armColor: '#8f8a78', armForeColor: '#8a8574', handColor: '#7c7766',
      armUpper: 30, armFore: 30, armBend: 0.25, armRTop: 14, armRBot: 12,
      shoulderR: 14, elbowR: 11.5, handR: 13, amp: 0.7, auraR: 44, auraH: 1.2, meleeArm: 'both', twoHanded: true,
      weaponL: function (parts, hx, hy) {
        parts.push(part(new THREE.BoxGeometry(18, 8, 18), '#6f8f5a', hx, hy - 5, 0));
      },
      weaponR: function (parts, hx, hy) {
        parts.push(part(new THREE.BoxGeometry(18, 8, 18), '#6f8f5a', hx, hy - 5, 0));
      },
      buildBody: function () {
        const b = [];
        b.push(part(new THREE.BoxGeometry(36, 50, 52), '#8f8a78', 0, 26, 0));
        b.push(part(new THREE.BoxGeometry(30, 16, 40), '#7c7766', 0, 6, 0));
        b.push(part(new THREE.BoxGeometry(6, 30, 36), '#a09a86', 18.5, 30, 0));
        b.push(part(new THREE.BoxGeometry(10, 8, 20), '#6f8f5a', 4, 50, 20));
        b.push(part(new THREE.BoxGeometry(8, 10, 16), '#5f7a4a', -10, 30, -26));
        b.push(part(new THREE.BoxGeometry(6, 14, 10), '#5f8f4a', 14, 12, 22));
        b.push(part(new THREE.BoxGeometry(14, 8, 8), '#4a463e', -14, 46, 0, 0, 0, 0.1));
        b.push(part(new THREE.BoxGeometry(10, 20, 8), '#7c7766', -19, 16, 0, 0.2, 0, 0));
        return b;
      },
      buildHead: function () {
        const h = [];
        h.push(part(new THREE.BoxGeometry(30, 30, 30), '#7c7766', 0, 14, 0));
        h.push(part(new THREE.BoxGeometry(6, 6, 32), '#a09a86', 14, 20, 0));
        h.push(part(new THREE.SphereGeometry(3.8, 6, 5), '#ffcf40', 15.5, 13, 7.5));
        h.push(part(new THREE.SphereGeometry(3.8, 6, 5), '#ffcf40', 15.5, 13, -7.5));
        h.push(part(new THREE.BoxGeometry(8, 8, 22), '#6f6a5c', 12.5, 4, 0));
        h.push(part(new THREE.BoxGeometry(18, 5, 22), '#5f8f4a', -3, 25, 0));
        h.push(part(new THREE.OctahedronGeometry(3.6, 0), '#ffcf40', 11, 23, 0));
        conePart(h, '#6f8f5a', -8, 25, 0, -4, 8, 0, 5, 4);
        return h;
      },
      buildRank: function () {
        const parts = humanoidRank(cfg, { chestX: 21.5, chestW: 38, chestH: 28, chestY: 32, pauldronR: 12, beltT: 6.5, beltW: 40, beltX: 18, collarH: 20, collarR: 4, collarGap: 14 });
        conePart(parts, '#fff8e4', -18, 46, 0, -14, 22, 0, 5, 4);
        conePart(parts, '#fff8e4', -17, 40, 10, -10, 20, 8, 4, 4);
        conePart(parts, '#fff8e4', -17, 40, -10, -10, 20, -8, 4, 4);
        return parts;
      }
    };
    return makeHumanoid(cfg);
  }

  // ---- lich: floating crowned mini-boss, robed skeleton with a staff ----
  function lichRig() {
    const cfg = {
      hipY: 44, hipZ: 0, shoulderY: 60, shoulderZ: 14, neckY: 70,
      lean: 0.03, cullR: 60,
      armColor: '#3a3555', armForeColor: '#4a4566', handColor: '#e8e2d2',
      armUpper: 22, armFore: 22, armBend: 0.55, armRTop: 6.5, armRBot: 4.6,
      shoulderR: 7.2, elbowR: 4.8, handR: 4.4, amp: 0.9, auraR: 56, auraH: 1.6, caster: true,
      weaponL: function (parts, hx, hy, dx, dy) { claws(parts, hx, hy, dx, dy, '#e8e2d2', 1.5, 9, 3); },
      weaponR: function (parts, hx, hy, dx, dy) {
        segPart(parts, '#5a4a34', hx + 2, hy - 26, 0, 0, 76, 0, 2.2, 1.8, 5);
        parts.push(part(new THREE.OctahedronGeometry(7.5, 0), '#c9a4ff', hx + 2, hy + 53, 0));
        parts.push(part(new THREE.SphereGeometry(4.6, 6, 5), '#e0c8ff', hx + 2, hy + 53, 0));
        parts.push(part(new THREE.BoxGeometry(4, 7, 14), '#8a6a3a', hx + 2, hy + 46, 0));
        conePart(parts, '#c9a4ff', hx + 2, hy + 40, 0, 0, 14, 0, 2.4, 4);
        conePart(parts, '#c9a4ff', hx + 2, hy + 40, 0, 4, 12, 5, 2.2, 4);
        conePart(parts, '#c9a4ff', hx + 2, hy + 40, 0, 4, 12, -5, 2.2, 4);
      }
    };
    const bodyParts = [];
    // robe skirt widening toward the hem (hem floats above the ground)
    bodyParts.push(part(new THREE.CylinderGeometry(18, 26, 36, 7, 1), '#2c2848', 0, -6, 0));
    bodyParts.push(part(new THREE.CylinderGeometry(26, 27, 4, 7, 1), '#8a6a3a', 0, -22, 0));
    bodyParts.push(part(new THREE.CylinderGeometry(15, 22, 50, 7, 1), '#3a3555', 0, 35, 0));
    bodyParts.push(part(new THREE.BoxGeometry(6, 20, 26), '#4a4566', 14.2, 44, 0, 0.08, 0, 0));
    bodyParts.push(part(new THREE.CylinderGeometry(22, 24, 6, 6, 1), '#2b2545', 0, 14, 0));
    bodyParts.push(part(new THREE.OctahedronGeometry(4.2, 0), '#c9a4ff', 14.8, 36, 0));
    bodyParts.push(part(new THREE.BoxGeometry(9, 34, 24), '#2b2545', -11, 36, 0, 0.12, 0, 0));
    bodyParts.push(part(new THREE.BoxGeometry(30, 8, 34), '#4a4566', 0, 58, 0));
    bodyParts.push(part(new THREE.BoxGeometry(5, 5, 6), '#ffcf40', 9, 16, 0));
    const headParts = [];
    headParts.push(part(new THREE.SphereGeometry(12, 8, 6), '#e8e2d2', 0, 14, 0));
    headParts.push(part(new THREE.BoxGeometry(10, 5, 12), '#d6cfbe', 3.5, 6, 0));
    headParts.push(part(new THREE.SphereGeometry(3.3, 6, 4), '#241c2f', 9.4, 15, 4.6));
    headParts.push(part(new THREE.SphereGeometry(3.3, 6, 4), '#241c2f', 9.4, 15, -4.6));
    headParts.push(part(new THREE.SphereGeometry(1.5, 5, 4), '#9ae8ff', 10.6, 15, 4.6));
    headParts.push(part(new THREE.SphereGeometry(1.5, 5, 4), '#9ae8ff', 10.6, 15, -4.6));
    headParts.push(part(new THREE.CylinderGeometry(15, 16, 6, 6, 1), '#e8b84a', 0, 26.5, 0));
    headParts.push(part(new THREE.BoxGeometry(8, 30, 7), '#2b2545', -10, 8, 0, 0.25, 0, 0));
    // rank plating (boss): big pauldrons, chest plate, tall crown ring
    const rankParts = [];
    rankParts.push(part(new THREE.SphereGeometry(9, 7, 5), '#fff8e4', 0, 62, 14, 0, 0, 0, 1.1, 1.2, 1.0));
    rankParts.push(part(new THREE.SphereGeometry(9, 7, 5), '#fff8e4', 0, 62, -14, 0, 0, 0, 1.1, 1.2, 1.0));
    rankParts.push(part(new THREE.BoxGeometry(5, 26, 28), '#fff8e4', 16.8, 46, 0, 0.06, 0, 0));
    rankParts.push(part(new THREE.BoxGeometry(5.5, 7, 28), '#fff8e4', 20.5, 12, 0));
    rankParts.push(part(new THREE.CylinderGeometry(17, 18, 5, 6, 1), '#fff8e4', 0, 86, 0));
    for (let k = -2; k <= 2; k++) {
      const z = k * 7.2;
      conePart(rankParts, '#fff8e4', 0, 88, z, k * 1.4, 17, k * 3.2, 2.5, 4);
    }
    for (let k = -1; k <= 1; k++) {
      conePart(rankParts, '#fff8e4', 0, 73, k * 12, k * 4, 16, k * 3, 2.2, 4);
    }
    return {
      hipY: cfg.hipY, hipZ: 0, shoulderY: cfg.shoulderY, shoulderZ: cfg.shoulderZ, neckY: cfg.neckY,
      hover: 16, caster: true, meleeArm: 'R', twoHanded: false, amp: cfg.amp, auraR: cfg.auraR, auraH: 1.6,
      pose: null,
      parts: {
        body: mergeParts(bodyParts),
        head: mergeParts(headParts),
        armL: buildArmGeo(cfg, cfg.weaponL, -1),
        armR: buildArmGeo(cfg, cfg.weaponR, 1)
      },
      rank: mergeParts(rankParts)
    };
  }

  // ---- goblin warlord: huge boss goblin in iron plates with a spiked maul ----
  function warlordRig() {
    const cfg = {
      hipY: 88, hipZ: 22, shoulderY: 52, shoulderZ: 30, neckY: 58,
      lean: 0.05, cullR: 80,
      legColor: '#3f5f2a', kneeColor: '#35502a', bootColor: '#3a2a1c', bootH: 8,
      legRTop: 11, legRMid: 9, legRBot: 7.5, hipR: 12, kneeR: 9, footX: 2.5,
      bootL: 22, bootW: 16,
      armColor: '#4aa544', armForeColor: '#3f9a3a', handColor: '#3f8a3a',
      armUpper: 32, armFore: 32, armBend: 0.3, armRTop: 14, armRBot: 12,
      sleeveColor: '#3f5f2a', sleeveLen: 12, shoulderR: 15, elbowR: 12, handR: 14,
      amp: 0.8, auraR: 70, auraH: 1.6, meleeArm: 'both', twoHanded: true,
      weaponL: function (parts, hx, hy) {
        parts.push(part(new THREE.BoxGeometry(12, 12, 12), '#6a6a62', hx, hy, 0));
      },
      weaponR: function (parts, hx, hy, dx, dy) {
        const len = 34;
        segPart(parts, '#6a5a3a', hx, hy, 0, dx * len, dy * len, 0, 3.4, 4.2, 5);
        const cx = hx + dx * (len + 10), cy = hy + dy * (len + 10);
        parts.push(part(new THREE.IcosahedronGeometry(12, 0), '#8a7a5a', cx, cy, 0));
        conePart(parts, '#b8a888', cx, cy, 0, dx * 14, dy * 14 + 2, 0, 3.4, 4);
        conePart(parts, '#b8a888', cx, cy, 0, dx * 10 + 2, dy * 10, 9, 3.2, 4);
        conePart(parts, '#b8a888', cx, cy, 0, dx * 10 + 2, dy * 10, -9, 3.2, 4);
        conePart(parts, '#b8a888', cx, cy, 0, dx * 10 - 2, dy * 10 - 2, 0, 3.0, 4);
        parts.push(part(new THREE.CylinderGeometry(9.5, 9.5, 4, 6, 1), '#5e5a52', cx, cy, 0, 0, 0, 0));
      },
      buildBody: function () {
        const b = [];
        b.push(part(new THREE.CylinderGeometry(22, 30, 50, 6, 1), '#3f9a3a', 0, 30, 0));
        b.push(part(new THREE.BoxGeometry(6, 30, 44), '#5e5a52', 22, 32, 0));
        b.push(part(new THREE.BoxGeometry(4, 8, 8), '#ffcf40', 25, 36, 0));
        b.push(part(new THREE.CylinderGeometry(30, 33, 12, 6, 1), '#3a5a22', 0, 4, 0));
        b.push(part(new THREE.BoxGeometry(31, 6, 34), '#5e5a52', 0, 10, 0));
        b.push(part(new THREE.BoxGeometry(16, 10, 22), '#5e5a52', 0, 48, 20));
        b.push(part(new THREE.BoxGeometry(16, 10, 22), '#5e5a52', 0, 48, -20));
        b.push(part(new THREE.BoxGeometry(10, 16, 18), '#2f6a2f', -16, 22, 0));
        return b;
      },
      buildHead: function () {
        const h = [];
        h.push(part(new THREE.SphereGeometry(22, 8, 6), '#4aa544', 0, 22, 0));
        conePart(h, '#3f9a3a', 12, 17, 0, 22, -2, 0, 9, 5);
        conePart(h, '#3a8a3a', -2, 32, 18, 0, 20, 18, 7, 4);
        conePart(h, '#3a8a3a', -2, 32, -18, 0, 20, -18, 7, 4);
        h.push(part(new THREE.BoxGeometry(6, 6, 42), '#2f8a2f', 16, 31, 0, 0, 0, 0.1));
        h.push(part(new THREE.SphereGeometry(5.4, 6, 4), '#2f2a1e', 18, 25, 8.5));
        h.push(part(new THREE.SphereGeometry(5.4, 6, 4), '#2f2a1e', 18, 25, -8.5));
        h.push(part(new THREE.SphereGeometry(2.2, 5, 4), '#ffe27a', 20, 25, 8.5));
        h.push(part(new THREE.SphereGeometry(2.2, 5, 4), '#ffe27a', 20, 25, -8.5));
        h.push(part(new THREE.BoxGeometry(2.4, 3, 14), '#2f5a1f', 20, 13, 0));
        conePart(h, '#f4efd8', 20, 13, 4.8, 1.4, -7, 0, 2, 4);
        conePart(h, '#f4efd8', 20, 13, -4.8, 1.4, -7, 0, 2, 4);
        h.push(part(new THREE.CylinderGeometry(24, 23, 8, 6, 1), '#6a6a62', 0, 39, 0));
        h.push(part(new THREE.BoxGeometry(6, 7, 10), '#8a8a80', 17, 41, 0));
        return h;
      },
      buildRank: function () {
        const parts = humanoidRank(cfg, { chestX: 26.2, chestW: 42, chestH: 28, chestY: 32, pauldronR: 12, beltT: 6.5, beltW: 44, beltX: 29, collarH: 20, collarR: 3.8, collarGap: 14 });
        // boss crown ring on the helm
        parts.push(part(new THREE.CylinderGeometry(24, 25, 6, 6, 1), '#fff8e4', 0, 90, 0));
        for (let k = -2; k <= 2; k++) {
          conePart(parts, '#fff8e4', 0, 92, k * 9, k * 2, 19, k * 4.2, 3.4, 4);
        }
        parts.push(part(new THREE.OctahedronGeometry(6, 0), '#fff8e4', 26.5, 38, 0));
        return parts;
      }
    };
    return makeHumanoid(cfg);
  }

  // ---- spider: scuttling abdomen, 4 leg pairs, fangs, glowing eyes ----
  function spiderRig() {
    const bodyParts = [];
    bodyParts.push(part(new THREE.IcosahedronGeometry(17, 0), '#3f3d54', 6, 0, 0, 0, 0, 0, 1.25, 0.72, 1.3));
    bodyParts.push(part(new THREE.IcosahedronGeometry(10, 0), '#5a5878', 16, 2, 0, 0, 0, 0, 0.85, 0.8, 0.9));
    // cluster of eyes
    bodyParts.push(part(new THREE.SphereGeometry(2.6, 5, 4), '#ffdf6a', 20, 5, 4.2));
    bodyParts.push(part(new THREE.SphereGeometry(2.6, 5, 4), '#ffdf6a', 20, 5, -4.2));
    bodyParts.push(part(new THREE.SphereGeometry(1.9, 5, 4), '#ffe27a', 18.2, 7.5, 6.6));
    bodyParts.push(part(new THREE.SphereGeometry(1.9, 5, 4), '#ffe27a', 18.2, 7.5, -6.6));
    bodyParts.push(part(new THREE.SphereGeometry(1.3, 4, 3), '#fff4b0', 21.5, 7.4, 0));
    // fangs
    conePart(bodyParts, '#2b2a3a', 17, -5, 4.2, 5, -10, 0.5, 3.2, 4);
    conePart(bodyParts, '#2b2a3a', 17, -5, -4.2, 5, -10, -0.5, 3.2, 4);
    conePart(bodyParts, '#8a6a3a', 12, -4, 8, 4, -7, 1, 2.2, 4);
    conePart(bodyParts, '#8a6a3a', 12, -4, -8, 4, -7, -1, 2.2, 4);
    // cephalothorax markings
    bodyParts.push(part(new THREE.BoxGeometry(4, 2.4, 20), '#5a5878', 8, 10, 0, 0, 0, 0.05));

    // abdomen pivot (body-local): behind the cephalothorax, sways with breath
    const abdomenParts = [];
    abdomenParts.push(part(new THREE.IcosahedronGeometry(15, 0), '#5a5878', -15, 0, 0, 0, 0, 0, 1.2, 1.05, 1.05));
    abdomenParts.push(part(new THREE.BoxGeometry(24, 4, 14), '#6f6c8c', -15, 7, 0, 0, 0, 0));
    abdomenParts.push(part(new THREE.BoxGeometry(18, 4, 12), '#6f6c8c', -17, -2, 0, 0, 0, 0));
    abdomenParts.push(part(new THREE.ConeGeometry(6, 12, 4, 1), '#3f3d54', -34, -1, 0, 0, 0, Math.PI / 2));
    abdomenParts.push(part(new THREE.ConeGeometry(4, 9, 4, 1), '#3f3d54', -30, 6, 0, 0, 0, Math.PI / 2 - 0.4));

    // Leg builder for a single side: knee bends up and out, foot reaches the
    // ground at leg-local y = footY. Left/right legs are separate meshes so
    // each side can lift independently in the scuttle gait and curl up in
    // the collapse pose.
    function spiderLegGeo(sgn, footY, spreadZ, frontX) {
      const parts = [];
      const z0 = sgn * (spreadZ * 0.35);
      const kneeZ = sgn * (spreadZ + 11);
      const footZ = sgn * (spreadZ + 19);
      const kneeX = frontX * 1.5;
      const footX = frontX * 2.5;
      segPart(parts, '#3b3a4f', 0, 0, z0, kneeX, 9, kneeZ - z0, 3.8, 3.0, 5);
      parts.push(part(new THREE.SphereGeometry(3.2, 6, 4), '#4f4a62', kneeX, 9, kneeZ));
      segPart(parts, '#4f4a62', kneeX, 9, kneeZ, footX - kneeX, footY - 9, footZ - kneeZ, 3.0, 1.4, 5);
      parts.push(part(new THREE.SphereGeometry(1.7, 5, 4), '#2b2a3a', footX, footY, footZ));
      return mergeParts(parts);
    }
    const legs = [];
    // four pairs along the body: front, mid-front, mid-back, back. Pivots sit
    // on the body centreline at body-local y=-3 (root y = 27); feet reach the
    // ground at leg-local y = -27.
    const legDefs = [
      { pivot: [9, -3, 0], front: 2 },
      { pivot: [4, -3, 0], front: 1 },
      { pivot: [-2, -3, 0], front: -1 },
      { pivot: [-8, -3, 0], front: -2 }
    ];
    for (let i = 0; i < legDefs.length; i++) {
      const d = legDefs[i];
      for (const sgn of [1, -1]) {
        legs.push({
          geo: spiderLegGeo(sgn, -27, 11, d.front),
          pivot: d.pivot,
          side: sgn,
          pair: i,
          front: i < 2
        });
      }
    }

    // rank plating: dorsal spikes + glowing side saddle plates
    const rankParts = [];
    for (let k = 0; k < 4; k++) {
      conePart(rankParts, '#fff8e4', 10 - k * 7, 10 - k * 1.2, 0, -1, 11, 0, 2.8, 4);
    }
    rankParts.push(part(new THREE.BoxGeometry(6, 6, 12), '#fff8e4', 10, 4, 13));
    rankParts.push(part(new THREE.BoxGeometry(6, 6, 12), '#fff8e4', 10, 4, -13));
    rankParts.push(part(new THREE.BoxGeometry(8, 4, 10), '#fff8e4', -16, 12, 0));

    return {
      hipY: 30, hipZ: 0, bodyY: 30, hover: 0, caster: false, amp: 1, auraR: 36, auraH: 0.7, leanIdle: 0.05, cullR: 58,
      parts: {
        body: mergeParts(bodyParts),
        abdomen: mergeParts(abdomenParts)
      },
      abdomenPivot: [-2, 3, 0],
      legs: legs,
      rank: mergeParts(rankParts)
    };
  }

  // ---- elder treant: walking ancient tree, root legs, branch arms, canopy ----
  function treantRig() {
    const cfg = {
      hipY: 40, hipZ: 28, shoulderY: 82, shoulderZ: 36, neckY: 90,
      legColor: '#6b4a28', kneeColor: '#5a3c20', bootColor: '#5a3c20', bootH: 8,
      legRTop: 17, legRMid: 14, legRBot: 12, hipR: 16, kneeR: 13, footX: 2,
      bootL: 32, bootW: 24, legUpperFrac: 0.5,
      armColor: '#6b4a28', armForeColor: '#7a5530', handColor: '#3fa05a',
      armUpper: 46, armFore: 50, armBend: 0.35, armRTop: 12, armRBot: 9,
      shoulderR: 15, elbowR: 10, handR: 10, amp: 0.6, auraR: 90, auraH: 2.0, meleeArm: 'both', twoHanded: true,
      weaponL: function (parts, hx, hy) {
        parts.push(part(new THREE.IcosahedronGeometry(15, 0), '#3fa05a', hx, hy, 0, 0.3, 1.0, 0.2, 1.1, 0.85, 1.1));
        conePart(parts, '#4fb06a', hx, hy, 0, -8, 16, 0, 5, 4);
        conePart(parts, '#4fb06a', hx, hy, 0, 9, 12, 4, 4, 4);
      },
      weaponR: function (parts, hx, hy) {
        parts.push(part(new THREE.IcosahedronGeometry(15, 0), '#4fb06a', hx, hy, 0, 0.3, 1.0, 0.2, 1.1, 0.85, 1.1));
        conePart(parts, '#3fa05a', hx, hy, 0, -8, 16, 0, 5, 4);
        conePart(parts, '#3fa05a', hx, hy, 0, 9, 12, -4, 4, 4);
      },
      buildBody: function () {
        const b = [];
        // trunk rises from the ground (hips-local -40) to the canopy root
        b.push(part(new THREE.CylinderGeometry(26, 20, 160, 7, 1), '#6b4a28', 0, 40, 0));
        b.push(part(new THREE.CylinderGeometry(9, 13, 96, 6, 1), '#7a5530', 16, 82, 0, 0, 0, -0.14));
        b.push(part(new THREE.CylinderGeometry(8, 12, 80, 6, 1), '#5a3c20', -12, 66, 24, 0.1, 0, 0));
        b.push(part(new THREE.BoxGeometry(8, 34, 26), '#8a6a3a', 24, 30, 0, 0.1, 0, 0.05));
        // mossy bark patches
        b.push(part(new THREE.BoxGeometry(10, 22, 24), '#4a8a4a', -26, 24, -12));
        b.push(part(new THREE.BoxGeometry(8, 16, 18), '#5f9a5a', 10, 100, 24));
        b.push(part(new THREE.IcosahedronGeometry(14, 0), '#4a8a4a', -20, 4, 30, 0, 0.8, 0, 1.0, 0.5, 1.0));
        // carved face on the trunk
        b.push(part(new THREE.SphereGeometry(3.4, 6, 4), '#ffe27a', 23.6, 78, 9));
        b.push(part(new THREE.SphereGeometry(3.4, 6, 4), '#ffe27a', 23.6, 78, -9));
        b.push(part(new THREE.BoxGeometry(4, 10, 14), '#3a2a16', 25.8, 60, 0));
        b.push(part(new THREE.BoxGeometry(4, 8, 16), '#ffd166', 27, 38, 0));
        // shoulder knuckles
        b.push(part(new THREE.BoxGeometry(22, 14, 22), '#7a5530', 0, 82, 26));
        b.push(part(new THREE.BoxGeometry(22, 14, 22), '#7a5530', 0, 82, -26));
        return b;
      },
      buildHead: function () {
        // a mossy crest + twig horns atop the trunk; the canopy sits above it
        const h = [];
        h.push(part(new THREE.IcosahedronGeometry(13, 0), '#5f9a5a', 0, 0, 0, 0.2, 0.5, 0.1, 1.0, 0.7, 1.0));
        conePart(h, '#7a5530', 0, 2, 0, 4, 30, 10, 4, 4);
        conePart(h, '#7a5530', 0, 2, 0, -4, 26, -12, 4, 4);
        return h;
      },
      buildRank: function () {
        const parts = [];
        // glowing rune bands around the trunk
        parts.push(part(new THREE.CylinderGeometry(24, 24.5, 8, 7, 1), '#fff8e4', 0, 8, 0));
        parts.push(part(new THREE.CylinderGeometry(25.5, 26, 7, 7, 1), '#fff8e4', 0, 64, 0));
        parts.push(part(new THREE.CylinderGeometry(27, 27.5, 6, 7, 1), '#fff8e4', 0, 104, 0));
        parts.push(part(new THREE.OctahedronGeometry(8, 0), '#fff8e4', 26.5, 86, 0));
        // root runes
        for (let k = -1; k <= 1; k++) {
          conePart(parts, '#fff8e4', 0, 4, k * 24, k * 4, 14, k * 6, 3, 4);
        }
        // glowing gems tucked in the branch elbows
        parts.push(part(new THREE.OctahedronGeometry(6, 0), '#fff8e4', 0, 84, 34));
        parts.push(part(new THREE.OctahedronGeometry(6, 0), '#fff8e4', 0, 84, -34));
        return parts;
      }
    };
    // Build trunk/head/arms/legs with the shared helpers, but replace the
    // "head" slot with the canopy (pivoting at the canopy root) and add a
    // separate mossy crest part.
    const legGeo = buildLegGeo(cfg);
    const armL = buildArmGeo(cfg, cfg.weaponL, -1);
    const armR = buildArmGeo(cfg, cfg.weaponR, 1);
    const body = mergeParts(cfg.buildBody());
    const crest = mergeParts(cfg.buildHead());
    const canopyParts = [];
    canopyParts.push(part(new THREE.IcosahedronGeometry(58, 0), '#2f8f4a', 0, 46, 0, 0.2, 0.5, 0.1, 1.15, 0.82, 1.15));
    canopyParts.push(part(new THREE.IcosahedronGeometry(44, 0), '#3fa05a', -50, 58, 24, 0.3, 1.0, 0.2, 1.0, 0.86, 1.0));
    canopyParts.push(part(new THREE.IcosahedronGeometry(44, 0), '#3fa05a', 52, 60, -20, 0.4, 2.0, 0.3, 1.0, 0.86, 1.0));
    canopyParts.push(part(new THREE.IcosahedronGeometry(38, 0), '#4fb06a', 4, 92, 4, 0.5, 1.4, 0.2, 1.0, 0.85, 1.0));
    canopyParts.push(part(new THREE.IcosahedronGeometry(30, 0), '#5fc078', 2, 118, 2, 0.3, 2.4, 0.1, 1.0, 0.9, 1.0));
    canopyParts.push(part(new THREE.IcosahedronGeometry(24, 0), '#3fa05a', -24, 70, -40, 0.6, 1.1, 0.2, 1.0, 0.9, 1.0));
    canopyParts.push(part(new THREE.IcosahedronGeometry(22, 0), '#4fb06a', 26, 72, 40, 0.2, 0.7, 0.2, 1.0, 0.9, 1.0));
    const rankParts = mergeParts(cfg.buildRank());
    return {
      hipY: cfg.hipY, hipZ: cfg.hipZ, shoulderY: cfg.shoulderY, shoulderZ: cfg.shoulderZ, neckY: cfg.neckY,
      hover: 0, caster: false, meleeArm: 'both', twoHanded: true, amp: cfg.amp, auraR: cfg.auraR, auraH: 2.0, leanIdle: 0.04, cullR: 110,
      pose: null,
      parts: {
        body: body,
        head: crest,
        canopy: mergeParts(canopyParts),
        armL: armL,
        armR: armR,
        legL: legGeo,
        legR: legGeo
      },
      canopyPivot: [0, 100, 0],
      rank: rankParts
    };
  }

  // ---- wolf matriarch: great dire wolf boss, spiked collar, loping legs ----
  function wolfRig() {
    // body pivot at bodyY = 58 above the ground; torso is built around it.
    const bodyParts = [];
    bodyParts.push(part(new THREE.BoxGeometry(84, 42, 52), '#7f8798', 0, 0, 0));
    bodyParts.push(part(new THREE.BoxGeometry(54, 34, 44), '#727a8c', -30, 2, 0, 0, 0, 0.08));
    bodyParts.push(part(new THREE.BoxGeometry(30, 24, 40), '#8a92a4', 27, 14, 0));
    bodyParts.push(part(new THREE.BoxGeometry(66, 8, 34), '#8f97a8', 8, 21, 0));
    bodyParts.push(part(new THREE.IcosahedronGeometry(13, 0), '#5f6778', -30, -7, 0, 0, 0.6, 0, 1.0, 0.8, 1.2));
    // mane ridge along the spine
    for (let k = -2; k <= 2; k++) {
      conePart(bodyParts, '#9aa2b2', k * 12, 24, 0, -2, 14 + (k === 0 ? 5 : 0), k * 2, 5, 4);
    }
    // rank plating (boss): spiked collar, back ridge spikes, saddle plate
    const rankParts = [];
    rankParts.push(part(new THREE.BoxGeometry(11, 8, 58), '#fff8e4', 36, 25, 0));
    rankParts.push(part(new THREE.BoxGeometry(10, 10, 12), '#fff8e4', 38, 28, 28));
    rankParts.push(part(new THREE.BoxGeometry(10, 10, 12), '#fff8e4', 38, 28, -28));
    rankParts.push(part(new THREE.BoxGeometry(9, 6, 24), '#fff8e4', 0, 26, 0));
    rankParts.push(part(new THREE.BoxGeometry(9, 6, 24), '#fff8e4', -20, 25, 0));
    rankParts.push(part(new THREE.BoxGeometry(9, 6, 24), '#fff8e4', 18, 26, 0));
    conePart(rankParts, '#fff8e4', 36, 30, 28, 0, 14, 4, 3.4, 4);
    conePart(rankParts, '#fff8e4', 36, 30, -28, 0, 14, -4, 3.4, 4);
    conePart(rankParts, '#fff8e4', 0, 30, 0, -2, 16, 0, 3.4, 4);
    conePart(rankParts, '#fff8e4', -18, 30, 0, -2, 15, 0, 3.2, 4);
    // head pivot relative to body pivot (root y = 84)
    const headParts = [];
    headParts.push(part(new THREE.BoxGeometry(42, 32, 36), '#8f97a8', 0, 0, 0));
    headParts.push(part(new THREE.BoxGeometry(24, 16, 22), '#b8c0cc', 19, -6, 0));
    headParts.push(part(new THREE.SphereGeometry(4.2, 6, 4), '#2b2f3a', 24, 8, 8.6));
    headParts.push(part(new THREE.SphereGeometry(4.2, 6, 4), '#2b2f3a', 24, 8, -8.6));
    headParts.push(part(new THREE.SphereGeometry(2.1, 5, 4), '#ffe27a', 25.4, 8.6, 8.6));
    headParts.push(part(new THREE.SphereGeometry(2.1, 5, 4), '#ffe27a', 25.4, 8.6, -8.6));
    conePart(headParts, '#5f6778', -9, 12, 11, -4, 26, 3, 5, 4);
    conePart(headParts, '#5f6778', -9, 12, -11, -4, 26, -3, 5, 4);
    conePart(headParts, '#6f7788', 0, 16, 0, 0, 28, 0, 4.2, 4);
    conePart(headParts, '#e8eef5', 29, 1, 5, 5, -7, 0, 2.4, 4);
    conePart(headParts, '#e8eef5', 29, 1, -5, 5, -7, 0, 2.4, 4);
    headParts.push(part(new THREE.BoxGeometry(2, 3, 12), '#2b2f3a', 31, -4, 0));

    // four legs hanging from body-local pivots to the ground (root y = 0).
    // Front pivots at body-local y=-16 (root 42) → reach 42; hind at y=-14
    // (root 44) → reach 44.
    const legDefs = [
      { pivot: [27, -16, 23], front: 1, reach: 42, phase: Math.PI, side: 1 },
      { pivot: [27, -16, -23], front: 1, reach: 42, phase: 0, side: -1 },
      { pivot: [-28, -14, 22], front: 0, reach: 44, phase: 0, side: 1 },
      { pivot: [-28, -14, -22], front: 0, reach: 44, phase: Math.PI, side: -1 }
    ];
    const legs = [];
    for (let i = 0; i < legDefs.length; i++) {
      const d = legDefs[i];
      const parts = [];
      const total = d.reach;
      const upper = total * 0.46;
      segPart(parts, '#6f7788', 0, 0, 0, 0, -upper, 0, 7.2, 5.6, 6);
      parts.push(part(new THREE.SphereGeometry(5.4, 6, 4), '#5f6778', 0, -upper, 0));
      segPart(parts, '#6f7788', 0, -upper, 0, d.front ? 4 : -4, -(total - upper), 0, 5.6, 3.4, 6);
      parts.push(part(new THREE.BoxGeometry(14, 4.5, 10), '#5a6272', d.front ? 3.5 : -4.5, -total + 2.2, 0));
      conePart(parts, '#e8eef5', d.front ? 8 : -6, -total + 2, 3.4, 5, -1.5, 0, 1.6, 4);
      conePart(parts, '#e8eef5', d.front ? 8 : -6, -total + 2, -3.4, 5, -1.5, 0, 1.6, 4);
      legs.push({ geo: mergeParts(parts), pivot: d.pivot, front: !!d.front, phase: d.phase, side: d.side });
    }
    // tail pivot (body-local, behind the rump)
    const tailParts = [];
    segPart(tailParts, '#7f8798', 0, 0, 0, -14, 8, 0, 6, 4.6, 5);
    segPart(tailParts, '#8f97a8', -14, 8, 0, -12, 12, 0, 4.6, 2.6, 5);
    conePart(tailParts, '#a8b0be', -26, 20, 0, -6, 10, 0, 3.4, 4);

    return {
      hipY: 58, hipZ: 0, bodyY: 58, hover: 0, caster: false, amp: 0.9, auraR: 72, auraH: 1.4, leanIdle: 0.02, cullR: 90,
      parts: {
        body: mergeParts(bodyParts),
        head: mergeParts(headParts),
        tail: mergeParts(tailParts)
      },
      rank: mergeParts(rankParts),
      headPivot: [38, 26, 0],
      tailPivot: [-42, 4, 0],
      legs: legs
    };
  }

  function enemyRigTile(kind) {
    switch (kind) {
      case 'skeleton': case 'golem': return 'stone';
      case 'spider': return 'metal';
      case 'elder_treant': return 'bark';
      case 'wolf_matriarch': return 'cloth';
      default: return 'cloth';
    }
  }

  function buildEnemyRig(kind) {
    return withTileDefault(enemyRigTile(kind), function () {
      switch (kind) {
        case 'skeleton': return skeletonRig();
        case 'zombie': return zombieRig();
        case 'goblin': return goblinRig();
        case 'spider': return spiderRig();
        case 'raider': return raiderRig();
        case 'wraith': return wraithRig();
        case 'cultist': return cultistRig();
        case 'golem': return golemRig();
        case 'lich': return lichRig();
        case 'goblin_warlord': return warlordRig();
        case 'elder_treant': return treantRig();
        case 'wolf_matriarch': return wolfRig();
        case 'dread_archon': return lichRig();
        case 'obsidian_behemoth': return golemRig();
        case 'abyssal_sovereign': return lichRig();
        default: return golemRig();
      }
    });
  }

  let _enemyRigsInited = false;
  function initEnemyGeos() {
    if (_enemyRigsInited) return;
    _enemyRigsInited = true;
    for (const k in ENEMY_INFO) ENEMY_RIGS[k] = buildEnemyRig(k);
  }

  // ================================================= player model
  // The adventurer hero is a home-grown rigged GLB built from scratch by
  // tools/blender/rs_hero_models.py (assets/models/hero/adventurer.glb, 168
  // world px, 19 bones, 8 clips: Idle/Walk/Run/Melee/Cast/Bow/Hit/Death). The
  // rig is cloned once per raid with SkeletonUtils.clone and driven through its
  // AnimationMixer (see createHeroRig/applyHeroGear/updateHeroPlayer): idle,
  // walk and run gait blend by stride speed, Melee/Cast/Bow clips sync to the
  // combat action timer, Hit flinches blend on top and Death plays the collapse.
  // Gear meshes toggle with the equipped loadout (helm/hood, body, legs,
  // gloves, boots, cape, pendant, ring, quiver, shields) and are tinted by
  // tier/set/rarity colours; the weapon mesh follows the weapon family (magic
  // wands/orbs/staves/tomes, melee swords/scimitars/axes/maces, bows) and a
  // ranged weapon slings the round shield on the hero's back. The articulated
  // hand-built rig below is the fallback while the GLB loads or if WebGL/GLB
  // loading fails; its motion is procedural (idle breath, walk/run stride,
  // footfall, melee windup/follow-through, spell cast thrust & recoil, bow
  // draw/release, hit flinch, death collapse).
  const PLAYER_HIP_Y = 88;
  const PLAYER_HEAD_Y = 50;            // torso-local neck pivot
  const PLAYER_SHOULDER_Y = 40;
  const PLAYER_SHOULDER_Z = 23;
  const PLAYER_UPPER = 30;
  const PLAYER_FOREARM = 26;
  const PLAYER_THIGH = 44;
  const PLAYER_SKIN = '#e8b98a';
  const PLAYER_SHOULDER_L = new THREE.Vector3(0, PLAYER_SHOULDER_Y, -PLAYER_SHOULDER_Z);
  const PLAYER_SHOULDER_R = new THREE.Vector3(0, PLAYER_SHOULDER_Y, PLAYER_SHOULDER_Z);
  const PLAYER_ARMOR_TINT = {
    vest: '#8a6238', rig: '#8f98a8', plates: '#4c6fa8', exo: '#7c5cc4', titan: '#d9a441'
  };
  const PLAYER_WEAPON_CACHE = {};
  // Bow geometry constants: grip at origin, limbs arc back to tips at -24.
  const BOW_RAD = 48;
  const BOW_ARC = Math.PI / 3;
  const BOW_TIP_X = -BOW_RAD + BOW_RAD * Math.cos(BOW_ARC);
  const BOW_TIP_Y = BOW_RAD * Math.sin(BOW_ARC);
  const BOW_DRAW = 22;

  function shadeHex(hex, f) {
    if (typeof hex !== 'string' || hex.charAt(0) !== '#') return hex;
    let h = hex.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    const target = f >= 0 ? 255 : 0;
    const a = Math.abs(f);
    function h2(v) {
      const c = Math.round(v + (target - v) * a);
      return ('0' + Math.min(255, Math.max(0, c)).toString(16)).slice(-2);
    }
    return '#' + h2(r) + h2(g) + h2(b);
  }

  function playerArmorInfo(armorDef) {
    const raw = armorDef && armorDef.id ? String(armorDef.id) : '';
    const k = raw.indexOf('~');
    const id = raw ? (k >= 0 ? raw.slice(0, k) : raw) : null;
    let base = id ? (PLAYER_ARMOR_TINT[id] || '#8a6238') : '#7b5a34';
    // Tiered gear tints by its tier family colour; named set pieces take the
    // set colour so full sets read as a matching outfit in the world.
    if (armorDef && armorDef.tier && RS.TIERS && RS.TIERS[armorDef.tier] && RS.TIERS[armorDef.tier].color) {
      base = RS.TIERS[armorDef.tier].color;
    }
    if (armorDef && armorDef.setId && RS.SETS && RS.SETS[armorDef.setId] && RS.SETS[armorDef.setId].color) {
      base = RS.SETS[armorDef.setId].color;
    }
    let rarity = '#d9a24b';
    if (armorDef && RS.RARITY) rarity = (RS.RARITY[armorDef.rarity] || RS.RARITY.common).color || '#d9a24b';
    return { id: id, base: base, light: shadeHex(base, 0.28), dark: shadeHex(base, -0.34), trim: '#d9a24b', rarity: rarity };
  }

  function extrudeGeo(shape, depth) {
    const geo = new THREE.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: false, curveSegments: 3 });
    geo.translate(0, 0, -depth / 2);
    return geo;
  }

  // ---- torso (hips origin; y=0 at the hip line, shoulders at y=40) ---------
  function buildPlayerTorsoGeo(armorDef) {
    const A = playerArmorInfo(armorDef);
    const armored = !!A.id;
    const parts = [];
    // Breeches and leather belt with buckle.
    parts.push(part(new THREE.CylinderGeometry(14.5, 16.5, 16, 8, 1), '#3d4a2a', 0, 2, 0, 0, 0, 0, 0.98, 1, 1.05));
    parts.push(part(new THREE.BoxGeometry(33.2, 6, 40), '#7a5330', 0, 9.5, 0));
    parts.push(part(new THREE.BoxGeometry(33.8, 1.6, 40.6), A.trim, 0, 12.2, 0));
    parts.push(part(new THREE.BoxGeometry(2.2, 6.6, 9), '#e6b84f', 17.2, 9.5, 0));
    parts.push(part(new THREE.BoxGeometry(2.6, 4.4, 5.4), '#7a5330', 17.5, 9.5, 0));

    // Tunic / breastplate body.
    parts.push(part(new THREE.CylinderGeometry(21, 18.4, 33, 8, 1), armored ? A.base : '#7b5a34', 0, 27.5, 0, 0, 0, 0, 0.85, 1, 1.08));
    if (armored) {
      parts.push(part(new THREE.CylinderGeometry(21.4, 19.6, 25, 8, 1), A.light, 0, 30, 0, 0, 0, 0, 0.9, 1, 1.085));
      parts.push(part(new THREE.BoxGeometry(4, 19, 22), A.base, 17.6, 30, 0));
      for (let b = 0; b < 3; b++) {
        parts.push(part(new THREE.BoxGeometry(1.6, 1.8, 22), A.light, 19.4, 23 + b * 7, 0));
      }
      parts.push(part(new THREE.BoxGeometry(4, 21, 24), A.dark, -17.6, 29, 0));
      parts.push(part(new THREE.OctahedronGeometry(5.0, 0), A.trim, 19.5, 33, 0, 0, 0, 0, 0.42, 1.0, 1.0));
      parts.push(part(new THREE.OctahedronGeometry(4.2, 0), A.rarity, 20.3, 33, 0, 0, 0, 0, 0.38, 1.0, 1.0));
      parts.push(part(new THREE.CylinderGeometry(9.4, 10.4, 5, 8, 1), A.light, 0, 43.6, 0, 0, 0, 0, 0.86, 1, 1.08));
    } else {
      parts.push(part(new THREE.BoxGeometry(2.2, 8, 36), '#5a4326', 17.2, 28, 0, 0.62, 0, 0));
      parts.push(part(new THREE.BoxGeometry(2.8, 2.8, 7), '#e6b84f', 18.6, 31, 0, 0, 0, 0));
      parts.push(part(new THREE.CylinderGeometry(9.6, 11.0, 5, 7, 1), '#3c6a3c', 0, 44.2, 0, 0, 0, 0, 0.86, 1, 1.08));
    }

    // Shoulder pads (leather or matching plate pauldrons).
    for (let side = -1; side <= 1; side += 2) {
      const z = side * 21;
      parts.push(part(new THREE.SphereGeometry(9.2, 7, 5), armored ? A.base : '#6a5030', 0, 40.6, z, 0, 0, 0, 1.0, 0.94, 1.04));
      parts.push(part(new THREE.BoxGeometry(7, 3.4, 12), armored ? A.light : '#8a6a42', 2.4, 43.2, z));
      parts.push(part(new THREE.BoxGeometry(2.2, 2.2, 13), A.trim, 5.8, 42.4, z));
    }

    // Neck.
    parts.push(part(new THREE.CylinderGeometry(5.8, 6.6, 9, 6, 1), PLAYER_SKIN, 0, 47, 0));

    // Satchel pack on the back.
    parts.push(part(new THREE.BoxGeometry(11, 19, 19), '#6b4d2c', -25.5, 27, 0));
    parts.push(part(new THREE.BoxGeometry(12, 5.5, 20), '#8a6238', -25.7, 35.6, 0));
    parts.push(part(new THREE.BoxGeometry(3.2, 4.4, 4.4), '#e6b84f', -31.4, 34, 0));
    parts.push(part(new THREE.BoxGeometry(4, 11, 3.2), '#4f3a22', -25.4, 19, 7.4, 0, 0, 0.12));
    parts.push(part(new THREE.BoxGeometry(4, 11, 3.2), '#4f3a22', -25.4, 19, -7.4, 0, 0, 0.12));
    if (armored) tileColors(parts, [A.base, A.light, A.dark, A.trim, A.rarity], 'metal');
    return mergeParts(parts, 'cloth');
  }

  // ---- head (origin at the neck pivot) -------------------------------------
  function buildPlayerHeadGeo() {
    const parts = [];
    parts.push(part(new THREE.SphereGeometry(14.2, 7, 5), PLAYER_SKIN, 1.2, 12.5, 0, 0, 0, 0, 0.92, 1.0, 0.9));
    parts.push(part(new THREE.BoxGeometry(2.6, 4.2, 3.0), '#1f160c', 13.6, 14.0, 5.0));
    parts.push(part(new THREE.BoxGeometry(2.6, 4.2, 3.0), '#1f160c', 13.6, 14.0, -5.0));
    parts.push(part(new THREE.BoxGeometry(1.7, 1.5, 5.6), '#4a3520', 13.4, 17.1, 4.9));
    parts.push(part(new THREE.BoxGeometry(1.7, 1.5, 5.6), '#4a3520', 13.4, 17.1, -4.9));
    parts.push(part(new THREE.BoxGeometry(3.6, 5, 3.4), '#d3a176', 14.5, 11.2, 0));
    parts.push(part(new THREE.BoxGeometry(6.4, 5.4, 12.4), '#5a3e24', 10.3, 2.4, 0));
    parts.push(part(new THREE.BoxGeometry(4.0, 3.6, 6.4), '#d3a176', 12.6, 6.8, 0));
    // Hooded cowl: dome over the crown, gold circlet rim, back drape, peak.
    parts.push(part(new THREE.SphereGeometry(15.4, 7, 4, 0, TAU, 0, Math.PI * 0.56), '#3c6a3c', -2.0, 17.4, 0, 0, 0, 0, 1.0, 1.08, 1.02));
    parts.push(part(new THREE.TorusGeometry(15.7, 1.25, 4, 10), '#d9a24b', -2.0, 17.4, 0, Math.PI / 2, 0, 0));
    parts.push(part(new THREE.SphereGeometry(14.5, 6, 4), '#336030', -6.4, 8.6, 0, 0, 0, 0, 0.85, 1.32, 1.05));
    parts.push(part(new THREE.ConeGeometry(5.4, 8, 5, 1), '#2f5a30', -4.2, 32.4, 0, 0, 0, 0.34));
    return mergeParts(parts, 'cloth');
  }

  // ---- limbs (pivot at origin, limb extends along -Y) ----------------------
  function buildPlayerUpperArmGeo(armorDef) {
    const A = playerArmorInfo(armorDef);
    const sleeve = A.id ? shadeHex(A.base, -0.22) : '#6e5430';
    return mergeParts([
      part(new THREE.CylinderGeometry(8.0, 6.4, PLAYER_UPPER, 6, 1), sleeve, 0, -PLAYER_UPPER / 2, 0),
      part(new THREE.CylinderGeometry(8.4, 8.4, 4, 6, 1), A.trim, 0, -3.2, 0)
    ], 'cloth');
  }

  function buildPlayerForearmGeo(armorDef) {
    const A = playerArmorInfo(armorDef);
    const sleeve = A.id ? shadeHex(A.base, -0.12) : '#7b5c34';
    return mergeParts([
      part(new THREE.CylinderGeometry(6.3, 5.3, PLAYER_FOREARM, 6, 1), sleeve, 0, -PLAYER_FOREARM / 2, 0),
      part(new THREE.CylinderGeometry(6.8, 6.3, 8, 6, 1), '#6b4a2c', 0, -19.5, 0),
      part(new THREE.CylinderGeometry(6.9, 6.9, 2.4, 6, 1), A.trim, 0, -22.5, 0)
    ], 'cloth');
  }

  function buildPlayerHandGeo() {
    return mergeParts([
      part(new THREE.SphereGeometry(6.0, 6, 4), PLAYER_SKIN, 0, -3.4, 0, 0, 0, 0, 1.0, 1.12, 0.95),
      part(new THREE.CylinderGeometry(6.5, 6.5, 3, 6, 1), '#6b4a2c', 0, 0.6, 0)
    ], 'cloth');
  }

  function buildPlayerThighGeo() {
    return mergeParts([
      part(new THREE.CylinderGeometry(8.8, 7.4, PLAYER_THIGH, 6, 1), '#3f4a2c', 0, -PLAYER_THIGH / 2, 0),
      part(new THREE.CylinderGeometry(9.1, 9.1, 4, 6, 1), '#2f381f', 0, -6, 0)
    ], 'cloth');
  }

  function buildPlayerShinGeo() {
    return mergeParts([
      part(new THREE.CylinderGeometry(7.2, 6.1, 34, 6, 1), '#4b5a34', 0, -17, 0),
      part(new THREE.CylinderGeometry(7.7, 7.5, 7, 6, 1), '#5a4226', 0, -32, 0),
      part(new THREE.CylinderGeometry(7.8, 7.8, 2.2, 6, 1), '#c9a455', 0, -29.5, 0),
      part(new THREE.BoxGeometry(20, 8.4, 11.5), '#4a3520', 4, -38.8, 0),
      part(new THREE.BoxGeometry(21, 2.6, 12), '#2c1e10', 4, -42.7, 0),
      part(new THREE.BoxGeometry(5.4, 4.4, 11.5), '#3b2b18', 13.4, -40.2, 0)
    ], 'cloth');
  }

  // ---- cloak (origin at the shoulder pivot; hangs to the hip line) ----------
  function buildPlayerCloakGeo() {
    return mergeParts([
      part(new THREE.CylinderGeometry(16, 21, 48, 6, 1), '#3a6a3e', 0, -24, 0, 0, 0, 0, 0.34, 1, 1.06),
      part(new THREE.CylinderGeometry(21.2, 21.2, 3.2, 6, 1), '#2e5632', 0, -43, 0, 0, 0, 0, 0.36, 1, 1.07),
      part(new THREE.CylinderGeometry(21.5, 21.5, 2.2, 6, 1), '#c9a455', 0, -46.4, 0, 0, 0, 0, 0.36, 1, 1.07),
      part(new THREE.SphereGeometry(14, 6, 4), '#336030', 0, 0, 0, 0, 0, 0, 0.5, 0.8, 1.05)
    ], 'cloth');
  }

  // ---- shield (profile in XY extruded along Z, rotated to face +X) ----------
  function shieldOutline(inset) {
    const k = inset;
    const s = new THREE.Shape();
    s.moveTo(-13 * k, 18.5 * k);
    s.quadraticCurveTo(0, 21.5 * k, 13 * k, 18.5 * k);
    s.quadraticCurveTo(15.8 * k, 17 * k, 15.4 * k, 10 * k);
    s.lineTo(14.4 * k, -4 * k);
    s.quadraticCurveTo(12 * k, -12 * k, 0, -23.5 * k);
    s.quadraticCurveTo(-12 * k, -12 * k, -14.4 * k, -4 * k);
    s.lineTo(-15.4 * k, 10 * k);
    s.quadraticCurveTo(-15.8 * k, 17 * k, -13 * k, 18.5 * k);
    s.closePath();
    return s;
  }

  function buildShieldGeo(armorDef) {
    const A = playerArmorInfo(armorDef);
    const parts = [];
    const rimGeo = extrudeGeo(shieldOutline(1.0), 2.2);
    rimGeo.rotateY(Math.PI / 2);
    parts.push(part(rimGeo, A.trim, 0, 0, 0));
    const plateGeo = extrudeGeo(shieldOutline(0.86), 3.2);
    plateGeo.rotateY(Math.PI / 2);
    parts.push(part(plateGeo, shadeHex(A.base, 0.14), 0, 0, 0));
    parts.push(part(new THREE.BoxGeometry(1.3, 33, 2.4), A.trim, 1.9, -2, 0));
    parts.push(part(new THREE.CylinderGeometry(6.4, 6.4, 1.5, 8, 1), '#e6b84f', 1.9, -1, 0, 0, 0, Math.PI / 2));
    parts.push(part(new THREE.SphereGeometry(5.2, 7, 5), A.rarity, 2.5, -1, 0));
    parts.push(part(new THREE.SphereGeometry(1.9, 5, 4), '#e6b84f', 2.4, 14, 8.6));
    parts.push(part(new THREE.SphereGeometry(1.9, 5, 4), '#e6b84f', 2.4, 14, -8.6));
    parts.push(part(new THREE.BoxGeometry(2.2, 17, 5), '#4f3a22', -1.8, 4, 6.5));
    parts.push(part(new THREE.BoxGeometry(2.2, 17, 5), '#4f3a22', -1.8, 4, -6.5));
    return mergeParts(parts, 'metal');
  }

  // ---- weapon templates (local: grip at origin, weapon along +X) -----------
  function bowTipPoint(theta) {
    return {
      x: -BOW_RAD + BOW_RAD * Math.cos(theta),
      y: BOW_RAD * Math.sin(theta)
    };
  }

  function buildBowTemplate(id, glowCol) {
    const isLong = id === 'longbow';
    const isStorm = id === 'stormbow';
    const wood = isLong ? '#c2b49c' : (isStorm ? '#5a4a78' : '#8a5a2c');
    const woodDark = shadeHex(wood, -0.3);
    const woodLight = shadeHex(wood, 0.25);
    const accent = isStorm ? glowCol : (isLong ? '#e6d8b0' : '#e6b84f');
    const parts = [];
    const segs = 6;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < segs; i++) {
        const t1 = (i / segs) * BOW_ARC;
        const t2 = ((i + 1) / segs) * BOW_ARC;
        const p1 = bowTipPoint(t1);
        const p2 = bowTipPoint(t2);
        const midx = (p1.x + p2.x) * 0.5;
        const midy = (p1.y + p2.y) * 0.5 * side;
        const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const ang = Math.atan2((p2.y - p1.y) * side, p2.x - p1.x);
        parts.push(part(new THREE.BoxGeometry(len + 1.2, 4.8, 4.2), i % 2 ? woodLight : wood, midx, midy, 0, 0, 0, ang));
      }
      parts.push(part(new THREE.OctahedronGeometry(3.6, 0), accent, BOW_TIP_X, BOW_TIP_Y * side, 0));
    }
    parts.push(part(new THREE.BoxGeometry(11, 8.0, 6.4), '#6b4a2c', 0, 0, 0));
    parts.push(part(new THREE.BoxGeometry(11.8, 2.2, 6.8), accent, 0, 3.8, 0));
    parts.push(part(new THREE.BoxGeometry(11.8, 2.2, 6.8), accent, 0, -3.8, 0));
    parts.push(part(new THREE.BoxGeometry(4.2, 4.2, 4.2), woodDark, -4, 0, 0));
    tileColors(parts, [accent], 'metal');
    return {
      geo: mergeParts(parts, 'timber'),
      tip: { x: 6, y: 0, z: 0 },
      float: null,
      bow: true,
      bowTips: { x: BOW_TIP_X, y: BOW_TIP_Y },
      kind: 'ranged',
      icon: 'bow',
      glowCol: glowCol
    };
  }

  function getWeaponTemplate(def) {
    const id = (def && def.id) || 'staff';
    const icon = (def && def.icon) || '';
    const kind = (def && def.kind) || 'magic';
    const glowCol = (def && def.glow) || '#c9a4ff';
    const mk2 = id.indexOf('mk2') >= 0;
    const cacheKey = id + '|' + icon + '|' + kind + '|' + glowCol;
    if (PLAYER_WEAPON_CACHE[cacheKey]) return PLAYER_WEAPON_CACHE[cacheKey];

    let tpl = null;
    if (icon === 'sword') {
      const parts = [];
      parts.push(part(new THREE.CylinderGeometry(2.7, 3.0, 17, 5, 1), '#6b4a2c', -2, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.SphereGeometry(3.5, 5, 4), '#e6b84f', -10.5, 0, 0));
      parts.push(part(new THREE.BoxGeometry(4.4, 12, 7), '#d9a24b', 8.2, 0, 0));
      parts.push(part(new THREE.BoxGeometry(4.8, 5.4, 7.4), '#b8913d', 8.2, 0, 0));
      const tipX = mk2 ? 74 : 68;
      const shape = new THREE.Shape();
      shape.moveTo(10, -2.5);
      shape.lineTo(tipX - 16, -2.2);
      shape.lineTo(tipX, 0);
      shape.lineTo(tipX - 16, 2.2);
      shape.lineTo(10, 2.5);
      shape.closePath();
      parts.push(part(extrudeGeo(shape, 2.2), mk2 ? '#e4e9f2' : '#d8dde4', 0, 0, 0));
      parts.push(part(new THREE.BoxGeometry(tipX - 26, 0.9, 2.4), '#f4f7fc', 10 + (tipX - 26) / 2, 0.6, 0));
      parts.push(part(new THREE.OctahedronGeometry(mk2 ? 3.2 : 2.6, 0), glowCol, 8.2, 0, 3.6, 0, 0, 0, 0.6, 1, 1));
      if (mk2) parts.push(part(new THREE.BoxGeometry(46, 0.8, 2.5), glowCol, 36, -0.5, 0, 0, 0, 0, 1, 1, 1));
      tpl = { geo: mergeParts(parts, 'metal'), tip: { x: tipX, y: 0, z: 0 }, float: null, bow: false, kind: 'melee', icon: icon, glowCol: glowCol };
    } else if (icon === 'scimitar') {
      const parts = [];
      parts.push(part(new THREE.CylinderGeometry(2.7, 3.0, 16, 5, 1), '#6b4a2c', -2, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.SphereGeometry(3.4, 5, 4), '#e6b84f', -10.5, 0, 0));
      parts.push(part(new THREE.BoxGeometry(4.2, 9.5, 7), '#d9a24b', 8.2, 1.4, 0, 0, 0, 0.32));
      const shape = new THREE.Shape();
      shape.moveTo(10, -2.5);
      shape.lineTo(32, -2.6);
      shape.quadraticCurveTo(49, -1.8, 58, 5.6);
      shape.quadraticCurveTo(61, 8.6, 59.5, 11.8);
      shape.quadraticCurveTo(54, 8.4, 43, 5.6);
      shape.quadraticCurveTo(27, 3.2, 10, 2.6);
      shape.closePath();
      parts.push(part(extrudeGeo(shape, 2.2), '#c8d8ec', 0, 0, 0));
      parts.push(part(new THREE.BoxGeometry(36, 1.0, 2.4), glowCol, 30, 1.2, 0, 0, 0, 0.3));
      parts.push(part(new THREE.OctahedronGeometry(2.6, 0), glowCol, 8.2, 1.4, 3.6, 0, 0, 0, 0.6, 1, 1));
      tpl = { geo: mergeParts(parts, 'metal'), tip: { x: 59, y: 10, z: 0 }, float: null, bow: false, kind: 'melee', icon: icon, glowCol: glowCol };
    } else if (icon === 'axe') {
      const parts = [];
      parts.push(part(new THREE.CylinderGeometry(2.9, 2.6, 66, 5, 1), '#8a5a2c', 25, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.2, 3.2, 8, 6, 1), '#d9a24b', 9, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.2, 3.2, 6, 6, 1), '#5a4026', -4, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(4.6, 4.6, 8, 6, 1), '#d9a24b', 53, 0, 0, 0, 0, Math.PI / 2));
      const shape = new THREE.Shape();
      shape.moveTo(48, 0);
      shape.lineTo(56, 0);
      shape.quadraticCurveTo(57, 13, 72, 17.5);
      shape.quadraticCurveTo(75.5, 8.5, 70, 0);
      shape.quadraticCurveTo(75.5, -8.5, 72, -17.5);
      shape.quadraticCurveTo(57, -13, 56, 0);
      shape.closePath();
      parts.push(part(extrudeGeo(shape, 2.4), '#cfd6df', 0, 0, 0));
      parts.push(part(new THREE.BoxGeometry(11, 1.6, 2.7), '#f2f5fa', 64, 0, 0));
      parts.push(part(new THREE.OctahedronGeometry(3.0, 0), glowCol, 58, 0, 2.8, 0, 0, 0, 1, 1, 0.5));
      tpl = { geo: mergeParts(parts, 'metal'), tip: { x: 72, y: 0, z: 0 }, float: null, bow: false, kind: 'melee', icon: icon, glowCol: glowCol };
    } else if (icon === 'mace') {
      const parts = [];
      parts.push(part(new THREE.CylinderGeometry(2.8, 2.5, 58, 5, 1), '#7a5a34', 21, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.2, 3.2, 7, 6, 1), '#d9a24b', 12, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.2, 3.2, 7, 6, 1), '#d9a24b', 42, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.IcosahedronGeometry(10.5, 0), '#b9b2a4', 56, 0, 0));
      parts.push(part(new THREE.ConeGeometry(2.6, 9, 4, 1), '#8f8a7c', 56, 11.5, 0));
      parts.push(part(new THREE.ConeGeometry(2.6, 9, 4, 1), '#8f8a7c', 56, -11.5, 0, 0, 0, Math.PI));
      parts.push(part(new THREE.ConeGeometry(2.6, 9, 4, 1), '#8f8a7c', 56, 0, 11.5, Math.PI / 2, 0, 0));
      parts.push(part(new THREE.ConeGeometry(2.6, 9, 4, 1), '#8f8a7c', 56, 0, -11.5, -Math.PI / 2, 0, 0));
      parts.push(part(new THREE.ConeGeometry(3.0, 9, 4, 1), '#8f8a7c', 66.5, 0, 0, 0, 0, -Math.PI / 2));
      parts.push(part(new THREE.OctahedronGeometry(3.2, 0), glowCol, 56, 0, 5.8, 0, 0, 0, 1, 1, 0.5));
      tpl = { geo: mergeParts(parts, 'metal'), tip: { x: 67, y: 0, z: 0 }, float: null, bow: false, kind: 'melee', icon: icon, glowCol: glowCol };
    } else if (icon === 'wand' || icon === 'wand_glacial') {
      const parts = [];
      const shaftCol = icon === 'wand_glacial' ? '#a8c4d8' : '#8a5a2c';
      parts.push(part(new THREE.CylinderGeometry(2.2, 2.7, 30, 5, 1), shaftCol, 6, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.0, 3.0, 6, 6, 1), '#5a4026', -4, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.1, 3.1, 4.5, 6, 1), '#d9a24b', 17, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.6, 3.6, 2.6, 6, 1), '#e6b84f', 20.5, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.OctahedronGeometry(4.6, 0), glowCol, 24.5, 0, 0, 0, 0, 0, 1, 1.1, 1));
      parts.push(part(new THREE.OctahedronGeometry(2.2, 0), '#ffffff', 25.4, 0.5, 0, 0, 0, 0, 0.5, 1, 1));
      tpl = { geo: mergeParts(parts, 'metal'), tip: { x: 25, y: 0, z: 0 }, float: null, bow: false, kind: 'magic', icon: icon, glowCol: glowCol };
    } else if (icon === 'staff' || icon === 'staff_inferno' || icon === 'staff_void') {
      const parts = [];
      const shaftCol = icon === 'staff_void' ? '#6e5a7a' : (icon === 'staff_inferno' ? '#7a5230' : '#8a6a3a');
      parts.push(part(new THREE.CylinderGeometry(3.0, 2.4, 126, 6, 1), shaftCol, 22, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.6, 3.6, 16, 6, 1), '#5a4026', 0, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.4, 3.4, 4.5, 6, 1), '#d9a24b', 10, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.4, 3.4, 4.5, 6, 1), '#d9a24b', 70, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(4.6, 4.0, 9, 6, 1), '#e6b84f', 84, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.BoxGeometry(17, 3.4, 3.4), '#d9a24b', 94, 6.8, 0, 0, 0, 0.52));
      parts.push(part(new THREE.BoxGeometry(17, 3.4, 3.4), '#d9a24b', 94, -6.8, 0, 0, 0, -0.52));
      parts.push(part(new THREE.OctahedronGeometry(8.2, 0), glowCol, 92, 0, 0, 0, 0, 0, 1, 1.15, 1));
      parts.push(part(new THREE.OctahedronGeometry(3.4, 0), '#ffffff', 93, 0.5, 0, 0, 0, 0, 0.5, 1, 1));
      tpl = { geo: mergeParts(parts, 'metal'), tip: { x: 92, y: 0, z: 0 }, float: null, bow: false, kind: 'magic', icon: icon, glowCol: glowCol };
    } else if (icon === 'orb') {
      const parts = [];
      const orbGeo = mergeParts([
        part(new THREE.IcosahedronGeometry(8.6, 1), glowCol, 0, 0, 0),
        part(new THREE.SphereGeometry(4.2, 6, 4), '#ffffff', 2.4, 2.4, 0, 0, 0, 0, 0.6, 0.6, 0.6),
        part(new THREE.TorusGeometry(12.5, 1.5, 4, 10), '#e6b84f', 0, 0, 0),
        part(new THREE.SphereGeometry(2.2, 5, 4), '#ffe27a', 0, 12.5, 0),
        part(new THREE.SphereGeometry(2.2, 5, 4), '#ffe27a', 0, -12.5, 0)
      ], 'metal');
      tpl = {
        geo: mergeParts([part(new THREE.CylinderGeometry(0.01, 0.01, 0.01, 3, 1), glowCol, 0, 0, 0)], 'metal'),
        tip: { x: 0, y: 0, z: 0 },
        float: { geo: orbGeo, pos: { x: 17, y: 21, z: 0 }, glowPos: { x: 0, y: 0, z: 0 }, radius: 15, spin: 1.5, bobAmp: 2.6, bobRate: 2.2 },
        bow: false, kind: 'magic', icon: icon, glowCol: glowCol
      };
    } else if (icon === 'tome') {
      const tomeParts = [
        part(new THREE.BoxGeometry(26, 2.4, 18), '#6b3f24', 0, 0, 0),
        part(new THREE.BoxGeometry(23, 2.6, 15), '#f2e6c8', 0, 2.2, 0),
        part(new THREE.BoxGeometry(2.2, 0.4, 14.6), '#8b6b3d', 0, 3.6, 0),
        part(new THREE.BoxGeometry(2.8, 3.4, 18.2), '#d9a24b', 0, 1.2, 0),
        part(new THREE.OctahedronGeometry(3.2, 0), glowCol, 0, 4.6, 0, 0, 0, 0, 1, 0.45, 1)
      ];
      tileColors(tomeParts, ['#f2e6c8', '#8b6b3d'], 'paint');
      const tomeGeo = mergeParts(tomeParts, 'metal');
      tpl = {
        geo: mergeParts([part(new THREE.CylinderGeometry(0.01, 0.01, 0.01, 3, 1), glowCol, 0, 0, 0)], 'metal'),
        tip: { x: 0, y: 0, z: 0 },
        float: { geo: tomeGeo, pos: { x: 17, y: 22, z: 0 }, glowPos: { x: 0, y: 4.8, z: 0 }, radius: 13, spin: 0.8, bobAmp: 2.2, bobRate: 1.9 },
        bow: false, kind: 'magic', icon: icon, glowCol: glowCol
      };
    } else if (icon === 'shortbow' || icon === 'longbow' || icon === 'stormbow') {
      tpl = buildBowTemplate(id, glowCol);
    } else if (kind === 'melee') {
      // Unknown melee icon falls back to the sword profile.
      const parts = [];
      parts.push(part(new THREE.CylinderGeometry(2.7, 3.0, 17, 5, 1), '#6b4a2c', -2, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.SphereGeometry(3.5, 5, 4), '#e6b84f', -10.5, 0, 0));
      parts.push(part(new THREE.BoxGeometry(4.4, 12, 7), '#d9a24b', 8.2, 0, 0));
      const shape = new THREE.Shape();
      shape.moveTo(10, -2.5); shape.lineTo(52, -2.2); shape.lineTo(68, 0); shape.lineTo(52, 2.2); shape.lineTo(10, 2.5); shape.closePath();
      parts.push(part(extrudeGeo(shape, 2.2), '#d8dde4', 0, 0, 0));
      parts.push(part(new THREE.OctahedronGeometry(2.6, 0), glowCol, 8.2, 0, 3.6, 0, 0, 0, 0.6, 1, 1));
      tpl = { geo: mergeParts(parts, 'metal'), tip: { x: 68, y: 0, z: 0 }, float: null, bow: false, kind: 'melee', icon: icon, glowCol: glowCol };
    } else if (kind === 'ranged') {
      tpl = buildBowTemplate(id, glowCol);
    } else {
      // Generic staff fallback for any other magic implement.
      const parts = [];
      parts.push(part(new THREE.CylinderGeometry(3.0, 2.4, 126, 6, 1), '#8a6a3a', 22, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.CylinderGeometry(3.6, 3.6, 16, 6, 1), '#5a4026', 0, 0, 0, 0, 0, Math.PI / 2));
      parts.push(part(new THREE.OctahedronGeometry(8.2, 0), glowCol, 92, 0, 0, 0, 0, 0, 1, 1.15, 1));
      tpl = { geo: mergeParts(parts, 'metal'), tip: { x: 92, y: 0, z: 0 }, float: null, bow: false, kind: 'magic', icon: icon, glowCol: glowCol };
    }
    tpl.cacheKey = cacheKey;
    PLAYER_WEAPON_CACHE[cacheKey] = tpl;
    return tpl;
  }

  // Death-pose weapon tilt: the fallen character's grip sits ~8.8 px above the
  // ground, so a bulky weapon (e.g. the mace head) would poke through the
  // terrain if held flat. Pitch the weapon about its local Y axis just enough
  // that its lowest vertex rests on the ground. Cached on the template.
  function weaponDeathTilt(tpl) {
    if (tpl._deathTilt !== undefined) return tpl._deathTilt;
    const g = 7.9; // grip height above ground minus a small roll-tilt margin
    let tilt = 0;
    const pa = tpl.geo && tpl.geo.attributes && tpl.geo.attributes.position;
    if (pa) {
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), z = pa.getZ(i);
        if (x > 0.01 && z > g) {
          const r = Math.sqrt(x * x + z * z);
          const phi = Math.atan2(z, x) - Math.asin(Math.min(1, g / r));
          if (phi > tilt) tilt = phi;
        }
      }
    }
    tpl._deathTilt = tilt;
    return tilt;
  }

  function buildArrowGeo(glowCol) {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(1.1, 1.1, 48, 4, 1), '#c7b08a', 24, 0, 0, 0, 0, Math.PI / 2));
    parts.push(part(new THREE.ConeGeometry(2.8, 9, 4, 1), glowCol, 52, 0, 0, 0, 0, -Math.PI / 2));
    parts.push(part(new THREE.BoxGeometry(7, 2.6, 1.0), '#e8e2d0', -4, 2.6, 0, 0, 0, 0.25));
    parts.push(part(new THREE.BoxGeometry(7, 2.6, 1.0), '#e8e2d0', -4, -2.6, 0, 0, 0, -0.25));
    return mergeParts(parts, 'timber');
  }

  function disposePlayerWeapon(w) {
    if (!w) return;
    // The main and floating geometries are cached per weapon template and
    // shared between rigs, so only per-instance parts are disposed here.
    if (w.glowMesh) {
      w.glowMesh.geometry.dispose();
      if (w.glowMesh.material) w.glowMesh.material.dispose();
    }
    if (w.bowStringTop) w.bowStringTop.geometry.dispose();
    if (w.bowStringBottom) w.bowStringBottom.geometry.dispose();
    if (w.arrow) w.arrow.geometry.dispose();
  }

  function buildPlayerWeapon(tpl, mat) {
    const group = new THREE.Group();
    const w = {
      group: group,
      tpl: tpl,
      kind: tpl.kind,
      icon: tpl.icon,
      glowCol: tpl.glowCol,
      tip: tpl.tip,
      mainMesh: null,
      floatMesh: null,
      floatBase: null,
      glowMesh: null,
      glowMat: null,
      bowStringTop: null,
      bowStringBottom: null,
      arrow: null,
      bowTips: tpl.bowTips || null,
      bowNockX: BOW_TIP_X,
      arrowOn: false
    };
    const mainMesh = new THREE.Mesh(tpl.geo, mat);
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = false;
    group.add(mainMesh);
    w.mainMesh = mainMesh;

    if (tpl.float) {
      const fm = new THREE.Mesh(tpl.float.geo, mat);
      fm.castShadow = false;
      fm.receiveShadow = false;
      fm.position.set(tpl.float.pos.x, tpl.float.pos.y, tpl.float.pos.z);
      group.add(fm);
      w.floatMesh = fm;
      w.floatBase = { x: tpl.float.pos.x, y: tpl.float.pos.y, z: tpl.float.pos.z };
    }

    const glowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(tpl.glowCol),
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false
    });
    const glowGeo = new THREE.SphereGeometry(tpl.float ? tpl.float.radius : (tpl.kind === 'ranged' ? 8 : 11), 8, 6);
    const glowMesh = new THREE.Mesh(glowGeo, glowMat);
    glowMesh.renderOrder = 12;
    glowMesh.visible = false;
    group.add(glowMesh);
    w.glowMesh = glowMesh;
    w.glowMat = glowMat;
    if (tpl.float) {
      glowMesh.position.set(tpl.float.glowPos.x, tpl.float.glowPos.y, tpl.float.glowPos.z);
    } else {
      glowMesh.position.set(tpl.tip.x, tpl.tip.y, tpl.tip.z);
    }

    if (tpl.bow) {
      const strGeo = mergeParts([part(new THREE.CylinderGeometry(0.85, 0.85, 1, 4, 1), '#efe6cc', 0, 0, 0)], 'cloth');
      const sTop = new THREE.Mesh(strGeo, mat);
      const sBot = new THREE.Mesh(strGeo, mat);
      sTop.castShadow = false; sBot.castShadow = false;
      sTop.frustumCulled = false; sBot.frustumCulled = false;
      group.add(sTop); group.add(sBot);
      w.bowStringTop = sTop;
      w.bowStringBottom = sBot;
      const arrow = new THREE.Mesh(buildArrowGeo(tpl.glowCol), mat);
      arrow.castShadow = false;
      arrow.visible = false;
      arrow.frustumCulled = false;
      group.add(arrow);
      w.arrow = arrow;
    }
    return w;
  }

  // ---- rig assembly --------------------------------------------------------
  function createPlayerRig(s3d) {
    const mat = s3d._atlasMat || new THREE.MeshLambertMaterial({ vertexColors: true });
    const root = new THREE.Group();
    root.frustumCulled = false;
    // The hand-built rig is authored in the old 168-px proportions; scale the
    // root so the fallback matches the rebalanced 70-px hero (and props/towns).
    root.scale.setScalar(HERO_SCALE);
    s3d.dynGroup.add(root);

    function makeMesh(geo) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = false;
      return m;
    }

    const hips = new THREE.Group();
    hips.position.set(0, PLAYER_HIP_Y, 0);
    root.add(hips);
    const torsoMesh = makeMesh(buildPlayerTorsoGeo(null));
    hips.add(torsoMesh);

    const cloakGroup = new THREE.Group();
    cloakGroup.position.set(-19, 42, 0);
    hips.add(cloakGroup);
    const cloakMesh = makeMesh(buildPlayerCloakGeo());
    cloakGroup.add(cloakMesh);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, PLAYER_HEAD_Y, 0);
    hips.add(headGroup);
    const headMesh = makeMesh(buildPlayerHeadGeo());
    headGroup.add(headMesh);

    const hipL = new THREE.Group();
    hipL.position.set(0, PLAYER_HIP_Y, -11);
    root.add(hipL);
    hipL.add(makeMesh(buildPlayerThighGeo()));
    const kneeL = new THREE.Group();
    kneeL.position.set(0, -PLAYER_THIGH, 0);
    hipL.add(kneeL);
    kneeL.add(makeMesh(buildPlayerShinGeo()));

    const hipR = new THREE.Group();
    hipR.position.set(0, PLAYER_HIP_Y, 11);
    root.add(hipR);
    hipR.add(makeMesh(buildPlayerThighGeo()));
    const kneeR = new THREE.Group();
    kneeR.position.set(0, -PLAYER_THIGH, 0);
    hipR.add(kneeR);
    kneeR.add(makeMesh(buildPlayerShinGeo()));

    function makeArm(z) {
      const shoulder = new THREE.Group();
      shoulder.position.set(0, PLAYER_SHOULDER_Y, z);
      hips.add(shoulder);
      shoulder.add(makeMesh(buildPlayerUpperArmGeo(null)));
      const elbow = new THREE.Group();
      elbow.position.set(0, -PLAYER_UPPER, 0);
      shoulder.add(elbow);
      elbow.add(makeMesh(buildPlayerForearmGeo(null)));
      const hand = new THREE.Group();
      hand.position.set(0, -PLAYER_FOREARM, 0);
      elbow.add(hand);
      hand.add(makeMesh(buildPlayerHandGeo()));
      return { shoulder: shoulder, elbow: elbow, hand: hand };
    }
    const armL = makeArm(-PLAYER_SHOULDER_Z);
    const armR = makeArm(PLAYER_SHOULDER_Z);

    const shieldHolder = new THREE.Group();
    shieldHolder.position.set(0, -13, 0);
    armL.elbow.add(shieldHolder);
    const backShieldHolder = new THREE.Group();
    backShieldHolder.position.set(-33, 24, 0);
    backShieldHolder.rotation.set(0, Math.PI, 0.06);
    hips.add(backShieldHolder);

    return {
      root: root,
      mat: mat,
      hips: hips,
      torsoMesh: torsoMesh,
      cloakGroup: cloakGroup,
      cloakMesh: cloakMesh,
      headGroup: headGroup,
      headMesh: headMesh,
      hipL: hipL, kneeL: kneeL, hipR: hipR, kneeR: kneeR,
      shoulderL: armL.shoulder, elbowL: armL.elbow, handL: armL.hand,
      shoulderR: armR.shoulder, elbowR: armR.elbow, handR: armR.hand,
      upperArmL: armL.shoulder.children[0], upperArmR: armR.shoulder.children[0],
      forearmL: armL.elbow.children[0], forearmR: armR.elbow.children[0],
      shieldHolder: shieldHolder,
      backShieldHolder: backShieldHolder,
      shieldMesh: null,
      weaponObj: null,
      weaponHand: 'R',
      weaponId: '', armorId: '', weaponKind: '',
      stride: 0,
      turnTwist: 0,
      bowRecoil: 0,
      bowPrevElapsed: -1,
      lastTime: -1
    };
  }

  function applyPlayerGear(rig, wdef, adef, sdef) {
    const mat = rig.mat;
    function setGeo(mesh, geo) {
      if (mesh.geometry && mesh.geometry !== geo) mesh.geometry.dispose();
      mesh.geometry = geo;
    }
    setGeo(rig.torsoMesh, buildPlayerTorsoGeo(adef));
    setGeo(rig.upperArmL, buildPlayerUpperArmGeo(adef));
    setGeo(rig.upperArmR, buildPlayerUpperArmGeo(adef));
    setGeo(rig.forearmL, buildPlayerForearmGeo(adef));
    setGeo(rig.forearmR, buildPlayerForearmGeo(adef));

    if (rig.weaponObj) {
      if (rig.weaponObj.group.parent) rig.weaponObj.group.parent.remove(rig.weaponObj.group);
      disposePlayerWeapon(rig.weaponObj);
      rig.weaponObj = null;
    }
    const useDef = wdef || (RS.ITEMS && RS.ITEMS.staff);
    const tpl = getWeaponTemplate(useDef);
    const weapon = buildPlayerWeapon(tpl, mat);
    rig.weaponObj = weapon;
    rig.weaponHand = tpl.kind === 'ranged' ? 'L' : 'R';
    const hand = rig.weaponHand === 'L' ? rig.handL : rig.handR;
    hand.add(weapon.group);
    weapon.group.position.set(0, -3.2, 0);

    if (rig.shieldMesh) {
      if (rig.shieldMesh.parent) rig.shieldMesh.parent.remove(rig.shieldMesh);
      rig.shieldMesh.geometry.dispose();
      rig.shieldMesh = null;
    }
    if (sdef) {
      const sm = new THREE.Mesh(buildShieldGeo(sdef), mat);
      sm.castShadow = true;
      sm.receiveShadow = false;
      sm.scale.setScalar(0.88);
      rig.shieldMesh = sm;
      if (tpl.kind === 'ranged') {
        rig.backShieldHolder.add(sm);
      } else {
        rig.shieldHolder.add(sm);
      }
    }
  }

  // ---- home-grown GLB hero rig ---------------------------------------------
  // The adventurer hero is an original, home-grown rigged GLB built from scratch
  // by tools/blender/rs_hero_models.py (assets/models/hero/adventurer.glb, 168
  // world px, 19 joints, 8 clips: Idle/Walk/Run/Melee/Cast/Bow/Hit/Death). The
  // rig is cloned once per raid with SkeletonUtils.clone and driven directly
  // through its AnimationMixer: idle/walk/run gait blends by stride speed,
  // Melee/Cast/Bow clips sync to the combat action timer, Hit flinches blend on
  // top, and Death plays the full collapse. Gear meshes toggle per equipped slot
  // (helm/hood, body, legs, gloves, boots, cape, pendant, ring, quiver, shields)
  // and are tinted by tier/set/rarity colours so the weapon, shield and armour
  // read as the equipped loadout. Ranged weapons sling the round shield on the
  // hero's back (skinned to the chest joint) instead of the bow arm.
  const HERO_MODEL_ID = 'hero/adventurer';
  const HERO_GEAR_COLOR = '#6f8fbe';
  const HERO_GOLD = '#e8c86e';
  const HERO_GEM = '#9ae8ff';
  const HERO_EMBLEM = '#ffd166';
  const HERO_IDENTITY = new THREE.Matrix4();
  const HERO_WEAPON_PARTS = [
    'HeroWeaponAxe', 'HeroWeaponBowLong', 'HeroWeaponBowShort', 'HeroWeaponBowStorm',
    'HeroWeaponMace', 'HeroWeaponOrb', 'HeroWeaponScimitar', 'HeroWeaponStaff',
    'HeroWeaponSword', 'HeroWeaponTome', 'HeroWeaponWand'
  ];
  // Shield rest frame (glTF root space): dome normal n = forearm direction,
  // up u = projected forward, side v = n x u. Back mount: dome faces -X (behind
  // the hero), shield up +Y, side +Z. R = diag(-1,1,1) . [n u v]^T.
  const HERO_BACK_R = new THREE.Matrix3().set(
    -0.099054, 0.990534, 0.095091,
     0.995077, 0.098616, 0.009465,
     0.000000, 0.095559, -0.995427
  );
  const HERO_SHIELD_CENTER = new THREE.Vector3(2.0, 78.5, -26.4);
  const HERO_BACK_CENTER = new THREE.Vector3(-29.5, 106.0, 0.0);
  const _heroV = new THREE.Vector3();
  const _heroN = new THREE.Vector3();

  function heroSlotId(def) { return (def && def.id) ? def.id : ''; }

  function heroGearColor(def, fallback) {
    if (!def) return fallback;
    if (def.setId && RS.SETS && RS.SETS[def.setId] && RS.SETS[def.setId].color) return RS.SETS[def.setId].color;
    if (def.tier && RS.TIERS && RS.TIERS[def.tier] && RS.TIERS[def.tier].color) return RS.TIERS[def.tier].color;
    if (def.rarity && RS.RARITY && RS.RARITY[def.rarity] && RS.RARITY[def.rarity].color) return RS.RARITY[def.rarity].color;
    return fallback;
  }

  function heroRarityColor(def, fallback) {
    if (def && def.rarity && RS.RARITY && RS.RARITY[def.rarity] && RS.RARITY[def.rarity].color) return RS.RARITY[def.rarity].color;
    return fallback;
  }

  // Gear family of a worn piece: 'metal' plate, 'robe' woven cloth or 'leather'
  // hide. Prefers the tier's family (bronze…dragon / mystic…void / leather…elite)
  // and falls back to the item icon for un-tiered pieces.
  function heroGearFamily(def) {
    if (!def) return '';
    if (def.tier && RS.TIERS && RS.TIERS[def.tier] && RS.TIERS[def.tier].family) return RS.TIERS[def.tier].family;
    const icon = def.icon || '';
    if (icon === 'hood' || icon === 'robe') return 'robe';
    if (icon === 'vest') return 'leather';
    return 'metal';
  }

  function heroCloneMaterial(src, matMap, mats) {
    if (!src) return null;
    const key = src.name || src.uuid;
    let m = matMap[key];
    if (m) return m;
    m = src.clone();
    m.metalness = 0;
    m.roughness = m.roughnessMap ? 0.9 : Math.max(0.78, Math.min(1.0, m.roughness || 1));
    m.envMap = null;
    m.userData.heroOrig = m.color.clone();
    m.userData.heroTint = m.color.clone();
    matMap[key] = m;
    mats.push(m);
    return m;
  }

  function heroSetTint(mat, hex) {
    if (!mat || !mat.color) return;
    const tint = mat.userData.heroTint || (mat.userData.heroTint = mat.color.clone());
    if (hex) tint.setStyle(hex);
    else tint.copy(mat.userData.heroOrig || tint);
    mat.color.copy(tint);
  }

  function heroGemGlow(mat, intensity) {
    if (!mat || !mat.emissive || !mat.userData.heroTint) return;
    mat.emissive.copy(mat.userData.heroTint);
    mat.emissiveIntensity = intensity;
  }

  // Clone a shield primitive's geometry onto the hero's back, skinned to the
  // chest joint so it follows the torso and stays hidden unless a ranged
  // weapon is equipped.
  function buildHeroBackShield(sourceNode, skeleton, chestIdx, parent) {
    const out = [];
    if (!sourceNode) return out;
    const meshes = [];
    if (sourceNode.isMesh) meshes.push(sourceNode);
    else sourceNode.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    for (let i = 0; i < meshes.length; i++) {
      const src = meshes[i];
      const geo = src.geometry.clone();
      const pos = geo.attributes.position;
      const nor = geo.attributes.normal;
      for (let v = 0; v < pos.count; v++) {
        _heroV.set(pos.getX(v), pos.getY(v), pos.getZ(v))
          .sub(HERO_SHIELD_CENTER).applyMatrix3(HERO_BACK_R).add(HERO_BACK_CENTER);
        pos.setXYZ(v, _heroV.x, _heroV.y, _heroV.z);
        if (nor) {
          _heroN.set(nor.getX(v), nor.getY(v), nor.getZ(v)).applyMatrix3(HERO_BACK_R).normalize();
          nor.setXYZ(v, _heroN.x, _heroN.y, _heroN.z);
        }
      }
      pos.needsUpdate = true;
      if (nor) nor.needsUpdate = true;
      const si = geo.attributes.skinIndex;
      const sw = geo.attributes.skinWeight;
      if (si) {
        for (let v = 0; v < si.count; v++) {
          si.setX(v, chestIdx); si.setY(v, 0); si.setZ(v, 0); si.setW(v, 0);
        }
        si.needsUpdate = true;
      }
      if (sw) {
        for (let v = 0; v < sw.count; v++) {
          sw.setX(v, 1); sw.setY(v, 0); sw.setZ(v, 0); sw.setW(v, 0);
        }
        sw.needsUpdate = true;
      }
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const mesh = new THREE.SkinnedMesh(geo, src.material);
      mesh.name = (src.name || 'HeroShield') + 'Back';
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.bindMode = 'attached';
      mesh.bind(skeleton, HERO_IDENTITY);
      parent.add(mesh);
      out.push(mesh);
    }
    return out;
  }

  // Home-grown AAA 3D Blender weapons & shields (tools/blender/rs_weapon_models.py).
  // Attached directly to the hero rig's hand_R / forearm_L / chest bones with
  // dynamic per-tier/metal material tinting while keeping Three.js r149 UMD
  // constraints (envMap=null, low metalness so sunlit OSRS colours stay vivid).
  const WEAPON_GLB_IDS = {
    sword_long: 'weapons/sword_long',
    scimitar: 'weapons/scimitar',
    battleaxe: 'weapons/battleaxe',
    warhammer: 'weapons/warhammer',
    staff_arcane: 'weapons/staff_arcane',
    bow_long: 'weapons/bow_long',
    shield_kite: 'weapons/shield_kite'
  };

  const WEAPON_TIER_PALETTE = {
    bronze:     { metal: '#c98245', accent: '#e6ba6c', wood: '#7b4e29', gem: '#ffb35c', roughness: 0.44, metalness: 0.14, emissive: null,      emissiveIntensity: 0 },
    iron:       { metal: '#98a6b6', accent: '#c8d0da', wood: '#6e4726', gem: '#a8c4e0', roughness: 0.48, metalness: 0.12, emissive: null,      emissiveIntensity: 0 },
    steel:      { metal: '#cbd6e4', accent: '#e8c86e', wood: '#7a4f2a', gem: '#b8dcff', roughness: 0.38, metalness: 0.15, emissive: null,      emissiveIntensity: 0 },
    mithril:    { metal: '#5f93e2', accent: '#b4d6ff', wood: '#5f4634', gem: '#8ac4ff', roughness: 0.36, metalness: 0.16, emissive: '#1e3c78', emissiveIntensity: 0.08 },
    adamant:    { metal: '#4cb96e', accent: '#a8ecc0', wood: '#56452b', gem: '#7ef2a4', roughness: 0.36, metalness: 0.16, emissive: '#17502c', emissiveIntensity: 0.08 },
    rune:       { metal: '#3cb4f4', accent: '#a6e8ff', wood: '#4c4654', gem: '#7ee6ff', roughness: 0.32, metalness: 0.16, emissive: '#16649c', emissiveIntensity: 0.14 },
    dragon:     { metal: '#e83f30', accent: '#ffd264', wood: '#4e2520', gem: '#ff7a42', roughness: 0.30, metalness: 0.16, emissive: '#8f1b10', emissiveIntensity: 0.18 },
    runesteel:  { metal: '#7cdbff', accent: '#ffe082', wood: '#3e4a5e', gem: '#b8f2ff', roughness: 0.28, metalness: 0.18, emissive: '#2272a8', emissiveIntensity: 0.20 },
    legendary:  { metal: '#ffc247', accent: '#fff0b2', wood: '#694022', gem: '#ffe48a', roughness: 0.28, metalness: 0.16, emissive: '#9c6210', emissiveIntensity: 0.18 },
    mystic:     { metal: '#9280ff', accent: '#e8c86e', wood: '#6e4c36', gem: '#ffb862', roughness: 0.38, metalness: 0.12, emissive: '#342478', emissiveIntensity: 0.10 },
    arcane:     { metal: '#6ea4ff', accent: '#d8e8ff', wood: '#58443c', gem: '#9ae8ff', roughness: 0.36, metalness: 0.14, emissive: '#20488a', emissiveIntensity: 0.12 },
    lunar:      { metal: '#bcc8ff', accent: '#eef2ff', wood: '#565268', gem: '#d4dcff', roughness: 0.34, metalness: 0.14, emissive: '#44508c', emissiveIntensity: 0.14 },
    astral:     { metal: '#e2c4ff', accent: '#ffe08a', wood: '#564066', gem: '#f0d8ff', roughness: 0.32, metalness: 0.15, emissive: '#6a389e', emissiveIntensity: 0.16 },
    void:       { metal: '#b874ff', accent: '#f2b8ff', wood: '#3a2a4a', gem: '#d68eff', roughness: 0.30, metalness: 0.16, emissive: '#581c94', emissiveIntensity: 0.20 },
    leather:    { metal: '#b88a5a', accent: '#e0bc78', wood: '#966438', gem: '#e8d2a0', roughness: 0.46, metalness: 0.10, emissive: null,      emissiveIntensity: 0 },
    studded:    { metal: '#9cb86e', accent: '#d8e4a8', wood: '#845e34', gem: '#b8d48a', roughness: 0.44, metalness: 0.12, emissive: null,      emissiveIntensity: 0 },
    dragonhide: { metal: '#c85a6a', accent: '#f2b488', wood: '#6e3a38', gem: '#ff9a9a', roughness: 0.40, metalness: 0.14, emissive: '#681c28', emissiveIntensity: 0.10 },
    ranger:     { metal: '#4fc49a', accent: '#b4f0d4', wood: '#584c32', gem: '#7ef2c8', roughness: 0.36, metalness: 0.14, emissive: '#185c44', emissiveIntensity: 0.12 },
    elite:      { metal: '#ffb448', accent: '#fff0b2', wood: '#6a4628', gem: '#ffd166', roughness: 0.32, metalness: 0.16, emissive: '#8c5410', emissiveIntensity: 0.16 }
  };

  function resolveWeaponTierStyle(def) {
    if (!def) return WEAPON_TIER_PALETTE.steel;
    const id = (def.id || '').toLowerCase();
    const name = (def.name || '').toLowerCase();
    if (id.indexOf('runesteel') >= 0 || name.indexOf('runesteel') >= 0) return WEAPON_TIER_PALETTE.runesteel;
    if (def.tier && WEAPON_TIER_PALETTE[def.tier]) return WEAPON_TIER_PALETTE[def.tier];
    if (def.setId && RS.SETS && RS.SETS[def.setId] && RS.SETS[def.setId].color) {
      const c = RS.SETS[def.setId].color;
      return { metal: c, accent: HERO_GOLD, wood: null, gem: def.glow || c, roughness: 0.34, metalness: 0.15, emissive: c, emissiveIntensity: 0.12 };
    }
    if (def.rarity === 'legendary') return WEAPON_TIER_PALETTE.legendary;
    const fallback = heroGearColor(def, '#cbd6e4');
    return { metal: fallback, accent: HERO_GOLD, wood: null, gem: def.glow || HERO_GEM, roughness: 0.40, metalness: 0.14, emissive: null, emissiveIntensity: 0 };
  }

  function resolveWeaponGlbSpec(wdef, wkind, wicon) {
    const id = (wdef && wdef.id ? wdef.id : '').toLowerCase();
    const name = (wdef && wdef.name ? wdef.name : '').toLowerCase();
    if (wicon === 'wand' || wicon === 'wand_glacial' || wicon === 'orb' || wicon === 'tome' || wicon === 'tome_ruin') {
      return null;
    }
    if (wicon === 'shortbow' || wicon === 'longbow' || wicon === 'stormbow' || wicon === 'bow' || wkind === 'ranged') {
      const sc = wicon === 'shortbow' ? 0.86 : (wicon === 'stormbow' ? 1.06 : 1.0);
      return { id: WEAPON_GLB_IDS.bow_long, hand: 'R', scale: sc, rotX: 0, rotY: 0, rotZ: Math.PI * 0.5, posX: 0, posY: 0, posZ: 0 };
    }
    if (wicon === 'staff' || wicon === 'staff_inferno' || wicon === 'staff_void' || wicon === 'staff_tempest' || wkind === 'magic') {
      return { id: WEAPON_GLB_IDS.staff_arcane, hand: 'R', scale: 0.96, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0, posZ: 0 };
    }
    if (wicon === 'scimitar' || name.indexOf('scimitar') >= 0 || name.indexOf('sabre') >= 0) {
      return { id: WEAPON_GLB_IDS.scimitar, hand: 'R', scale: 1.0, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0, posZ: 0 };
    }
    if (wicon === 'axe' || name.indexOf('axe') >= 0 || id.indexOf('axe') >= 0) {
      return { id: WEAPON_GLB_IDS.battleaxe, hand: 'R', scale: 0.98, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0, posZ: 0 };
    }
    if (wicon === 'mace' || wicon === 'warhammer' || wicon === 'hammer' || name.indexOf('hammer') >= 0 || name.indexOf('maul') >= 0 || name.indexOf('mace') >= 0) {
      return { id: WEAPON_GLB_IDS.warhammer, hand: 'R', scale: 0.98, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0, posZ: 0 };
    }
    if (wicon === 'sword' || wkind === 'melee') {
      return { id: WEAPON_GLB_IDS.sword_long, hand: 'R', scale: 1.0, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0, posZ: 0 };
    }
    return null;
  }

  function getOrCreateWeaponGlbMesh(modelId, rig) {
    if (!modelId || !RS.ModelLibrary || !RS.ModelLibrary.available) return null;
    if (rig.weaponGlbCache[modelId]) return rig.weaponGlbCache[modelId];
    const rec = RS.ModelLibrary.get(modelId);
    if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) {
      RS.ModelLibrary.load(modelId);
      return null;
    }
    const srcMats = RS.ModelLibrary.materialsFor(rec);
    if (!srcMats || !srcMats.length) return null;
    const clonedMats = srcMats.map(function (src) {
      const m = src.clone();
      m.envMap = null;
      m.userData.origColor = m.color ? m.color.clone() : new THREE.Color(0xffffff);
      m.userData.heroTint = m.userData.origColor.clone();
      return m;
    });
    const mesh = new THREE.Mesh(rec.geometry, clonedMats.length === 1 ? clonedMats[0] : clonedMats);
    mesh.name = 'GlbEquip_' + modelId.replace('/', '_');
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.userData.clonedMats = clonedMats;
    rig.weaponGlbCache[modelId] = mesh;
    return mesh;
  }

  function tintWeaponGlbMesh(mesh, def, glowHex, isShield) {
    if (!mesh || !mesh.userData || !mesh.userData.clonedMats) return null;
    const style = resolveWeaponTierStyle(def);
    const mats = mesh.userData.clonedMats;
    let gemMat = null;
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      const mn = m.name || '';
      if (mn === 'WeaponMetal' || mn === 'ShieldPlate') {
        m.color.setStyle(style.metal);
        m.userData.heroTint = m.color.clone();
        m.roughness = style.roughness;
        m.metalness = style.metalness;
        if (m.emissive) {
          if (style.emissive && style.emissiveIntensity > 0) {
            m.emissive.setStyle(style.emissive);
            m.emissiveIntensity = style.emissiveIntensity;
          } else {
            m.emissive.setHex(0x000000);
            m.emissiveIntensity = 0;
          }
        }
      } else if (mn === 'WeaponAccent' || mn === 'ShieldTrim') {
        m.color.setStyle(style.accent || HERO_GOLD);
        m.userData.heroTint = m.color.clone();
        m.roughness = 0.34;
        m.metalness = 0.14;
      } else if (mn === 'WeaponWood' || mn === 'BowWood') {
        if (style.wood) m.color.setStyle(style.wood);
        else if (m.userData.origColor) m.color.copy(m.userData.origColor);
        m.userData.heroTint = m.color.clone();
        m.roughness = 0.68;
        m.metalness = 0.02;
      } else if (mn === 'WeaponGem') {
        const gc = glowHex || style.gem || HERO_GEM;
        m.color.setStyle(gc);
        m.userData.heroTint = m.color.clone();
        if (m.emissive) {
          m.emissive.setStyle(gc);
          m.emissiveIntensity = 0.48;
        }
        gemMat = m;
      } else if (mn === 'ShieldEmblem') {
        const ec = isShield ? heroRarityColor(def, HERO_EMBLEM) : (glowHex || HERO_EMBLEM);
        m.color.setStyle(ec);
        m.userData.heroTint = m.color.clone();
        if (m.emissive) {
          m.emissive.setStyle(ec);
          m.emissiveIntensity = 0.34;
        }
      } else if (mn === 'WeaponLeather') {
        if (m.userData.origColor) m.color.copy(m.userData.origColor);
        m.roughness = 0.78;
        m.metalness = 0.02;
      }
    }
    return gemMat;
  }

  function createHeroRig(s3d) {
    if (!RS.ModelLibrary || !RS.ModelLibrary.available) return null;
    const base = RS.ModelLibrary.createRig(HERO_MODEL_ID);
    if (!base || !base.root) return null;

    const root = base.root;
    root.visible = false;
    root.frustumCulled = false;
    // The home-grown hero GLB is authored 168 px tall; uniform root scale
    // brings it to PLAYER_H (70 px) so it fits doorways and town walls.
    root.scale.setScalar(HERO_SCALE);
    s3d.dynGroup.add(root);

    const parts = {};
    const bones = {};
    const matMap = {};
    const mats = [];
    const skinned = [];
    let skeleton = null;
    let rigNode = root;

    root.traverse(function (obj) {
      if (obj.name) {
        if (obj.isBone) bones[obj.name] = obj;
        else parts[obj.name] = obj;
      }
      if (obj.isSkinnedMesh) skinned.push(obj);
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = false;
        if (obj.isSkinnedMesh) obj.frustumCulled = false;
        const src = obj.material;
        if (Array.isArray(src)) {
          obj.material = src.map(function (m) { return heroCloneMaterial(m, matMap, mats); });
        } else if (src) {
          obj.material = heroCloneMaterial(src, matMap, mats);
        }
      }
    });
    if (parts.HeroRig) rigNode = parts.HeroRig;

    // Share one skeleton across every skinned mesh (SkeletonUtils.clone makes a
    // skeleton per mesh) so the renderer uploads the bone texture once per frame.
    if (skinned.length) {
      skeleton = skinned[0].skeleton;
      for (let i = 1; i < skinned.length; i++) skinned[i].skeleton = skeleton;
    }

    const backShields = { round: [], kite: [] };
    if (skeleton && bones.chest) {
      const chestIdx = skeleton.bones.indexOf(bones.chest);
      if (chestIdx >= 0) {
        backShields.round = buildHeroBackShield(parts.HeroShieldRound, skeleton, chestIdx, rigNode);
        backShields.kite = buildHeroBackShield(parts.HeroShieldKite, skeleton, chestIdx, rigNode);
      }
    }

    // Start every clip at weight 0; updateHeroPlayer sets times and weights
    // each frame and calls mixer.update(0) to pose the bones.
    const actions = base.actions;
    const clipDur = {};
    for (const name in actions) {
      const act = actions[name];
      act.reset();
      act.play();
      act.setEffectiveWeight(0);
      const clip = act.getClip();
      clipDur[name] = clip && clip.duration ? clip.duration : 1;
    }

    // Dedicated bone-attached equipment mounts for standalone AAA weapon & shield GLBs.
    const weaponMountR = new THREE.Group();
    weaponMountR.name = 'HeroWeaponMountR';
    weaponMountR.position.set(0.4, 6.75, 0.1);
    if (bones.hand_R) bones.hand_R.add(weaponMountR);

    const weaponMountL = new THREE.Group();
    weaponMountL.name = 'HeroWeaponMountL';
    weaponMountL.position.set(0.4, 6.75, -0.1);
    if (bones.hand_L) bones.hand_L.add(weaponMountL);

    const shieldMountL = new THREE.Group();
    shieldMountL.name = 'HeroShieldMountL';
    shieldMountL.position.set(0.8, 20.5, 3.8);
    shieldMountL.rotation.set(0, 0, Math.PI);
    if (bones.forearm_L) bones.forearm_L.add(shieldMountL);

    const backShieldMount = new THREE.Group();
    backShieldMount.name = 'HeroBackShieldMount';
    backShieldMount.position.set(-18.5, -4.0, 0.0);
    backShieldMount.rotation.set(0, -Math.PI * 0.5, 0.08);
    if (bones.chest) bones.chest.add(backShieldMount);

    return {
      id: base.id,
      isHero: true,
      root: root,
      mixer: base.mixer,
      clips: base.clips,
      actions: actions,
      clipDur: clipDur,
      parts: parts,
      bones: bones,
      matMap: matMap,
      mats: mats,
      backShields: backShields,
      rigNode: rigNode,
      weaponMountR: weaponMountR,
      weaponMountL: weaponMountL,
      shieldMountL: shieldMountL,
      backShieldMount: backShieldMount,
      weaponGlbCache: {},
      pendingWeaponGlb: '',
      pendingShieldGlb: '',
      weaponGemMat: matMap.WeaponGem || null,
      weaponPart: 'HeroWeaponStaff',
      weaponKind: 'magic',
      weaponIcon: '',
      weaponGlow: HERO_GEM,
      gearWeaponId: undefined, gearWeaponIcon: undefined, gearWeaponKind: undefined, gearWeaponGlow: undefined,
      gearHeadId: undefined, gearCapeId: undefined, gearNeckId: undefined,
      gearBodyId: undefined, gearLegsId: undefined, gearGlovesId: undefined,
      gearBootsId: undefined, gearRingId: undefined, gearShieldId: undefined,
      gearHeadFam: undefined, gearBodyFam: undefined, gearLegsFam: undefined,
      gearGlovesFam: undefined, gearBootsFam: undefined,
      hurtApplied: -1,
      hitT: 0,
      hitPrev: 0,
      stride: 0,
      turnTwist: 0,
      lastTime: -1
    };
  }

  function applyHeroGear(rig, player) {
    const gd = (player && player.gearDefs) || {};
    const wdef = (player && player.weapon && player.weapon.def) || gd.weapon || null;
    const head = gd.head || null;
    const cape = gd.cape || null;
    const neck = gd.neck || null;
    const body = gd.body || (player && player.armorDef) || null;
    const legs = gd.legs || null;
    const gloves = gd.gloves || null;
    const boots = gd.boots || null;
    const ring = gd.ring || null;
    const shield = gd.shield || (player && player.shieldDef) || null;

    const wkind = (wdef && wdef.kind) || 'magic';
    const wicon = (wdef && wdef.icon) || '';
    const wglow = (wdef && wdef.glow) || HERO_GEM;

    // Gear family per armour slot (metal plate / robe cloth / leather hide) so
    // the worn pieces follow the equipped tier family.
    const headFam = heroGearFamily(head);
    const bodyFam = heroGearFamily(body);
    const legsFam = heroGearFamily(legs);
    const glovesFam = heroGearFamily(gloves);
    const bootsFam = heroGearFamily(boots);

    // Gear signature: _ensurePlayerRig re-applies tints/visibility on change.
    rig.gearWeaponId = heroSlotId(wdef);
    rig.gearWeaponIcon = wicon;
    rig.gearWeaponKind = wkind;
    rig.gearWeaponGlow = wglow;
    rig.gearHeadId = heroSlotId(head);
    rig.gearCapeId = heroSlotId(cape);
    rig.gearNeckId = heroSlotId(neck);
    rig.gearBodyId = heroSlotId(body);
    rig.gearLegsId = heroSlotId(legs);
    rig.gearGlovesId = heroSlotId(gloves);
    rig.gearBootsId = heroSlotId(boots);
    rig.gearRingId = heroSlotId(ring);
    rig.gearShieldId = heroSlotId(shield);
    rig.gearHeadFam = headFam;
    rig.gearBodyFam = bodyFam;
    rig.gearLegsFam = legsFam;
    rig.gearGlovesFam = glovesFam;
    rig.gearBootsFam = bootsFam;

    const parts = rig.parts;
    const mats = rig.matMap;
    const back = rig.backShields;

    function vis(name, on) { const p = parts[name]; if (p) p.visible = on; }

    // ---- visibility ---------------------------------------------------------
    // Robe-tier head gear (and any hood) shows the hood; leather-tier head gear
    // shows the coif; metal-tier head gear shows the helm. Body/legs/gloves/boots
    // pick the plate, robe or leather mesh for their own tier family.
    const hooded = !!head && (head.icon === 'hood' || headFam === 'robe');
    vis('HeroGearArmor', !!body && bodyFam === 'metal');
    vis('HeroGearArmorRobe', !!body && bodyFam === 'robe');
    vis('HeroGearArmorLeather', !!body && bodyFam === 'leather');
    vis('HeroGearLegs', !!legs && legsFam === 'metal');
    vis('HeroGearLegsRobe', !!legs && legsFam === 'robe');
    vis('HeroGearLegsLeather', !!legs && legsFam === 'leather');
    vis('HeroGearGloves', !!gloves && glovesFam === 'metal');
    vis('HeroGearGlovesRobe', !!gloves && glovesFam === 'robe');
    vis('HeroGearGlovesLeather', !!gloves && glovesFam === 'leather');
    vis('HeroGearBoots', !!boots && bootsFam === 'metal');
    vis('HeroGearBootsRobe', !!boots && bootsFam === 'robe');
    vis('HeroGearBootsLeather', !!boots && bootsFam === 'leather');
    vis('HeroGearCape', !!cape);
    vis('HeroGearPendant', !!neck);
    vis('HeroGearRing', !!ring);
    vis('HeroGearHelm', !!head && !hooded && headFam !== 'leather');
    vis('HeroGearHelmCoif', !!head && !hooded && headFam === 'leather');
    vis('HeroGearHood', !!head && hooded);
    vis('HeroHair', !head);
    vis('HeroGearQuiver', wkind === 'ranged');

    // ---- weapon mesh --------------------------------------------------------
    let weaponPart = 'HeroWeaponStaff';
    if (wicon === 'sword') weaponPart = 'HeroWeaponSword';
    else if (wicon === 'scimitar') weaponPart = 'HeroWeaponScimitar';
    else if (wicon === 'axe') weaponPart = 'HeroWeaponAxe';
    else if (wicon === 'mace') weaponPart = 'HeroWeaponMace';
    else if (wicon === 'wand' || wicon === 'wand_glacial') weaponPart = 'HeroWeaponWand';
    else if (wicon === 'orb') weaponPart = 'HeroWeaponOrb';
    else if (wicon === 'staff' || wicon === 'staff_inferno' || wicon === 'staff_void' || wicon === 'staff_tempest') weaponPart = 'HeroWeaponStaff';
    else if (wicon === 'tome' || wicon === 'tome_ruin') weaponPart = 'HeroWeaponTome';
    else if (wicon === 'shortbow') weaponPart = 'HeroWeaponBowShort';
    else if (wicon === 'longbow') weaponPart = 'HeroWeaponBowLong';
    else if (wicon === 'stormbow') weaponPart = 'HeroWeaponBowStorm';
    else if (wkind === 'ranged') weaponPart = 'HeroWeaponBowShort';
    else if (wkind === 'melee') weaponPart = 'HeroWeaponSword';
    for (let i = 0; i < HERO_WEAPON_PARTS.length; i++) {
      const wp = HERO_WEAPON_PARTS[i];
      vis(wp, wp === weaponPart);
    }
    rig.weaponPart = weaponPart;
    rig.weaponKind = wkind;
    rig.weaponIcon = wicon;
    rig.weaponGlow = wglow;

    // ---- shields ------------------------------------------------------------
    // Melee carries the kite shield on the left forearm, magic the round shield;
    // ranged weapons sling the round shield on the hero's back (chest-skinned).
    const hasShield = !!shield;
    vis('HeroShieldKite', hasShield && wkind === 'melee');
    vis('HeroShieldRound', hasShield && wkind !== 'melee' && wkind !== 'ranged');
    const backOn = hasShield && wkind === 'ranged';
    for (let i = 0; i < back.round.length; i++) back.round[i].visible = backOn;
    for (let i = 0; i < back.kite.length; i++) back.kite[i].visible = false;

    // ---- tint palette -------------------------------------------------------
    // Each gear family reads its tier/set colour from the equipped piece:
    // plate steel tinted by the metal tier, pale woven robe cloth tinted by the
    // robe tier (with lighter cloth accents and a lighter hood), and tan hide
    // tinted by the leather tier (with darker hide accents and untinted brass).
    const bodyCol = body ? heroGearColor(body, HERO_GEAR_COLOR) : HERO_GEAR_COLOR;
    const capeCol = cape ? heroGearColor(cape, '#b63f4f') : '#b63f4f';
    const headCol = head ? heroGearColor(head, bodyCol) : bodyCol;
    const legsCol = legs ? heroGearColor(legs, bodyCol) : bodyCol;
    const glovesCol = gloves ? heroGearColor(gloves, bodyCol) : bodyCol;
    const bootsCol = boots ? heroGearColor(boots, bodyCol) : bodyCol;
    const shieldCol = shield ? heroGearColor(shield, bodyCol) : bodyCol;

    // Plate (metal tiers).
    heroSetTint(mats.Armor, bodyCol);
    heroSetTint(mats.ArmorAccent, shadeHex(bodyCol, 0.30));
    heroSetTint(mats.LegsPlate, legsCol);
    heroSetTint(mats.GlovesPlate, glovesCol);
    heroSetTint(mats.BootsPlate, bootsCol);
    heroSetTint(mats.HelmMetal, headCol);
    // Robe (robe tiers).
    heroSetTint(mats.RobeBody, bodyCol);
    heroSetTint(mats.RobeBodyAccent, shadeHex(bodyCol, 0.22));
    heroSetTint(mats.LegsRobe, legsCol);
    heroSetTint(mats.LegsRobeAccent, shadeHex(legsCol, 0.22));
    heroSetTint(mats.GlovesRobe, glovesCol);
    heroSetTint(mats.GlovesRobeAccent, shadeHex(glovesCol, 0.22));
    heroSetTint(mats.BootsRobe, bootsCol);
    heroSetTint(mats.BootsRobeAccent, shadeHex(bootsCol, 0.22));
    heroSetTint(mats.HelmCloth, shadeHex(headCol, 0.14));
    // Leather (leather tiers).
    heroSetTint(mats.LeatherBody, bodyCol);
    heroSetTint(mats.LeatherBodyAccent, shadeHex(bodyCol, -0.28));
    heroSetTint(mats.LegsLeather, legsCol);
    heroSetTint(mats.LegsLeatherAccent, shadeHex(legsCol, -0.28));
    heroSetTint(mats.GlovesLeather, glovesCol);
    heroSetTint(mats.GlovesLeatherAccent, shadeHex(glovesCol, -0.28));
    heroSetTint(mats.BootsLeather, bootsCol);
    heroSetTint(mats.BootsLeatherAccent, shadeHex(bootsCol, -0.28));
    heroSetTint(mats.CoifLeather, headCol);
    heroSetTint(mats.CoifLeatherAccent, shadeHex(headCol, -0.28));
    heroSetTint(mats.Brass, null);
    // Shared gold trim, gems and cape.
    heroSetTint(mats.ArmorTrim, HERO_GOLD);
    heroSetTint(mats.ArmorGem, body ? heroRarityColor(body, '#ffcf6a') : '#ffcf6a');
    heroSetTint(mats.Cloak, cape ? shadeHex(capeCol, -0.14) : '#2c7d55');
    heroSetTint(mats.CloakTrim, HERO_GOLD);
    heroSetTint(mats.CapeCloth, capeCol);
    heroSetTint(mats.CapeTrim, HERO_GOLD);
    heroSetTint(mats.PendantMetal, HERO_GOLD);
    heroSetTint(mats.PendantGem, neck ? heroRarityColor(neck, HERO_GEM) : HERO_GEM);
    heroSetTint(mats.RingMetal, HERO_GOLD);
    heroSetTint(mats.RingGem, ring ? heroRarityColor(ring, HERO_EMBLEM) : HERO_EMBLEM);

    // Weapons: tiered gear takes the tier/set colour on the metal with gold
    // accents and the weapon's glow on the gem; un-tiered implements read as
    // rarity-tinted metal with a rarity accent and glow gem.
    const wTier = !!(wdef && (wdef.setId || wdef.tier));
    const wCol = wdef ? heroGearColor(wdef, null) : null;
    const wRar = heroRarityColor(wdef, null);
    heroSetTint(mats.WeaponMetal, wTier ? (wCol || '#cdd6e0') : shadeHex(wRar || '#cdd6e0', 0.35));
    heroSetTint(mats.WeaponAccent, wTier ? HERO_GOLD : (wRar || HERO_GOLD));
    heroSetTint(mats.WeaponGem, wglow);
    heroSetTint(mats.ArrowMetal, '#cdd6e0');
    heroSetTint(mats.WeaponWood, null);
    heroSetTint(mats.BowWood, null);
    heroSetTint(mats.BowString, null);
    heroSetTint(mats.QuiverLeather, null);

    heroSetTint(mats.ShieldPlate, shieldCol);
    heroSetTint(mats.ShieldTrim, HERO_GOLD);
    heroSetTint(mats.ShieldEmblem, shield ? heroRarityColor(shield, HERO_EMBLEM) : HERO_EMBLEM);

    // ---- gem glow -----------------------------------------------------------
    heroGemGlow(mats.ArmorGem, 0.20);
    heroGemGlow(mats.ShieldEmblem, 0.20);
    heroGemGlow(mats.PendantGem, 0.24);
    heroGemGlow(mats.RingGem, 0.24);
    heroGemGlow(mats.WeaponGem, 0.32);
    rig.weaponGemMat = mats.WeaponGem || null;

    // ---- standalone AAA weapon & shield GLB bone mounts ---------------------
    // Hide all cached GLB equipment first, then mount the active weapon/shield
    // onto hand_R / forearm_L / chest with dynamic tier/metal material tinting.
    for (const mk in rig.weaponGlbCache) {
      if (rig.weaponGlbCache[mk]) rig.weaponGlbCache[mk].visible = false;
    }
    rig.pendingWeaponGlb = '';
    rig.pendingShieldGlb = '';

    const wSpec = resolveWeaponGlbSpec(wdef, wkind, wicon);
    if (wSpec) {
      const wMesh = getOrCreateWeaponGlbMesh(wSpec.id, rig);
      if (wMesh) {
        const mount = wSpec.hand === 'L' ? rig.weaponMountL : rig.weaponMountR;
        if (wMesh.parent !== mount) mount.add(wMesh);
        wMesh.position.set(wSpec.posX, wSpec.posY, wSpec.posZ);
        wMesh.rotation.set(wSpec.rotX, wSpec.rotY, wSpec.rotZ);
        wMesh.scale.setScalar(wSpec.scale);
        wMesh.visible = true;
        const glbGem = tintWeaponGlbMesh(wMesh, wdef, wglow, false);
        if (glbGem) rig.weaponGemMat = glbGem;
        // Hide the baked-in hero weapon mesh so only our AAA GLB renders.
        for (let i = 0; i < HERO_WEAPON_PARTS.length; i++) vis(HERO_WEAPON_PARTS[i], false);
      } else {
        rig.pendingWeaponGlb = wSpec.id;
      }
    }

    if (hasShield) {
      const sMesh = getOrCreateWeaponGlbMesh(WEAPON_GLB_IDS.shield_kite, rig);
      if (sMesh) {
        const onBack = wkind === 'ranged';
        const sMount = onBack ? rig.backShieldMount : rig.shieldMountL;
        if (sMesh.parent !== sMount) sMount.add(sMesh);
        sMesh.position.set(0, 0, 0);
        sMesh.rotation.set(0, 0, 0);
        sMesh.scale.setScalar(onBack ? 0.92 : (wkind === 'magic' ? 0.80 : 0.96));
        sMesh.visible = true;
        tintWeaponGlbMesh(sMesh, shield, null, true);
        // Hide baked-in shield meshes when AAA kiteshield GLB is active.
        vis('HeroShieldKite', false);
        vis('HeroShieldRound', false);
        for (let i = 0; i < back.round.length; i++) back.round[i].visible = false;
        for (let i = 0; i < back.kite.length; i++) back.kite[i].visible = false;
      } else {
        rig.pendingShieldGlb = WEAPON_GLB_IDS.shield_kite;
      }
    }

    rig.hurtApplied = -1;
  }

  function heroGearChanged(rig, player) {
    const gd = (player && player.gearDefs) || {};
    const wdef = (player && player.weapon && player.weapon.def) || gd.weapon || null;
    const head = gd.head || null;
    const cape = gd.cape || null;
    const neck = gd.neck || null;
    const body = gd.body || (player && player.armorDef) || null;
    const legs = gd.legs || null;
    const gloves = gd.gloves || null;
    const boots = gd.boots || null;
    const ring = gd.ring || null;
    const shield = gd.shield || (player && player.shieldDef) || null;
    return heroSlotId(wdef) !== rig.gearWeaponId ||
      ((wdef && wdef.icon) || '') !== rig.gearWeaponIcon ||
      ((wdef && wdef.kind) || 'magic') !== rig.gearWeaponKind ||
      ((wdef && wdef.glow) || HERO_GEM) !== rig.gearWeaponGlow ||
      heroSlotId(head) !== rig.gearHeadId ||
      heroSlotId(cape) !== rig.gearCapeId ||
      heroSlotId(neck) !== rig.gearNeckId ||
      heroSlotId(body) !== rig.gearBodyId ||
      heroSlotId(legs) !== rig.gearLegsId ||
      heroSlotId(gloves) !== rig.gearGlovesId ||
      heroSlotId(boots) !== rig.gearBootsId ||
      heroSlotId(ring) !== rig.gearRingId ||
      heroSlotId(shield) !== rig.gearShieldId ||
      heroGearFamily(head) !== rig.gearHeadFam ||
      heroGearFamily(body) !== rig.gearBodyFam ||
      heroGearFamily(legs) !== rig.gearLegsFam ||
      heroGearFamily(gloves) !== rig.gearGlovesFam ||
      heroGearFamily(boots) !== rig.gearBootsFam ||
      !!(rig.pendingWeaponGlb && RS.ModelLibrary && RS.ModelLibrary.isReady(rig.pendingWeaponGlb)) ||
      !!(rig.pendingShieldGlb && RS.ModelLibrary && RS.ModelLibrary.isReady(rig.pendingShieldGlb));
  }

  // Release the hand-built fallback rig's per-instance geometry (cached weapon
  // template geometries are shared across rigs and stay alive).
  function disposeFallbackRig(fb) {
    if (!fb) return;
    if (fb.weaponObj) {
      disposePlayerWeapon(fb.weaponObj);
      fb.weaponObj = null;
    }
    const shared = [];
    for (const key in PLAYER_WEAPON_CACHE) {
      const tpl = PLAYER_WEAPON_CACHE[key];
      if (tpl && tpl.geo) shared.push(tpl.geo);
      if (tpl && tpl.float && tpl.float.geo) shared.push(tpl.float.geo);
    }
    fb.root.traverse(function (obj) {
      if (!obj.isMesh || !obj.geometry) return;
      const g = obj.geometry;
      if (shared.indexOf(g) >= 0) return;
      if (g._rsDisposed) return;
      g._rsDisposed = true;
      g.dispose();
    });
  }

  Scene3D.prototype._ensurePlayerRig = function (player) {
    let rig = this.playerRig;
    if (!rig) {
      rig = createHeroRig(this);
      if (rig) {
        this.playerRig = rig;
        applyHeroGear(rig, player);
        return rig;
      }
      rig = createPlayerRig(this);
      this.playerRig = rig;
    } else if (!rig.isHero) {
      // Upgrade the hand-built fallback to the home-grown GLB hero as soon as
      // the model settles (createHeroRig returns null while it is loading).
      const hero = createHeroRig(this);
      if (hero) {
        const fb = rig;
        hero.lastTime = fb.lastTime;
        hero.stride = fb.stride;
        hero.turnTwist = fb.turnTwist;
        if (fb.root.parent) fb.root.parent.remove(fb.root);
        disposeFallbackRig(fb);
        rig = hero;
        this.playerRig = rig;
        applyHeroGear(rig, player);
        return rig;
      }
    }

    if (rig.isHero) {
      if (heroGearChanged(rig, player)) applyHeroGear(rig, player);
      return rig;
    }

    const wdef = (player && player.weapon && player.weapon.def) || null;
    const adef = (player && player.armorDef) ? player.armorDef : null;
    const sdef = (player && player.shieldDef) ? player.shieldDef : null;
    const wid = wdef ? wdef.id : '';
    const aid = adef ? adef.id : '';
    const sid = sdef ? sdef.id : '';
    const wk = wdef ? wdef.kind : '';
    // Compare ids directly (no per-frame key string allocation).
    if (wid !== rig.weaponId || aid !== rig.armorId || sid !== rig.shieldId || wk !== rig.weaponKind) {
      rig.weaponId = wid;
      rig.armorId = aid;
      rig.shieldId = sid;
      rig.weaponKind = wk;
      applyPlayerGear(rig, wdef, adef, sdef);
    }
    return rig;
  };

  // Drive the GLB hero's AnimationMixer for one frame: gait blend by stride,
  // one-shot action clip synced to the combat action timer, hit flinch overlay
  // and death collapse; hurt tint and gem glow are applied to the cloned
  // materials. `mixer.update(0)` evaluates each active action at its own
  // action.time so clip times are set explicitly and weights drive the blend.
  function updateHeroPlayer(r, player, time, dt, dead, actionName, elapsed, dur) {
    const acts = r.actions;
    const durs = r.clipDur;
    const stride = clamp(r.stride, 0, 1.5);
    const moveW = smooth01(clamp(stride / 0.45, 0, 1));
    const runW = smooth01(clamp((stride - 0.85) / 0.55, 0, 1));
    const idleW = 1 - moveW;
    const walkW = moveW * (1 - runW);
    const runWt = moveW * runW;

    let actClip = null, actW = 0, actTime = 0;
    let hitW = 0, hitTime = 0;
    let deathW = 0, deathTime = 0;
    let restW = 1;

    if (dead) {
      const dt0 = player.deathT || 0;
      deathW = smooth01(clamp(dt0 / 0.10, 0, 1));
      deathTime = clamp(dt0, 0, durs.Death || 0.5);
      restW = 1 - deathW;
      r.hitT = 0;
      r.hitPrev = 0;
    } else {
      if (actionName === 'melee') actClip = 'Melee';
      else if (actionName === 'cast') actClip = (r.weaponKind === 'ranged') ? 'Bow' : 'Cast';
      if (actClip) {
        const clipDur = durs[actClip] || 0.4667;
        const fadeIn = smooth01(clamp(elapsed / 0.06, 0, 1));
        const fadeOut = smooth01(clamp((dur - elapsed) / 0.07, 0, 1));
        actW = fadeIn * fadeOut;
        actTime = Math.min(elapsed, clipDur);
      }

      // Hit flinch: a new hit (hitAnimT jumping up) restarts the Hit clip;
      // the clip plays at 1x and fades out at its tail.
      const hitNow = player.hitAnimT || 0;
      if (hitNow > 0 && hitNow > r.hitPrev + 0.03) r.hitT = 0.001;
      r.hitPrev = hitNow;
      if (r.hitT > 0) {
        r.hitT += dt;
        const hitDur = durs.Hit || 0.2667;
        if (r.hitT >= hitDur) {
          r.hitT = 0;
        } else {
          hitTime = r.hitT;
          hitW = smooth01(clamp(r.hitT / 0.04, 0, 1)) * smooth01(clamp((hitDur - r.hitT) / 0.07, 0, 1));
        }
      }

      if (actW + hitW > 1) {
        const s = actW + hitW;
        actW /= s;
        hitW /= s;
      }
      restW = 1 - actW - hitW;
    }

    const baseW = restW;
    const idleDur = durs.Idle || 2.0;
    const walkDur = durs.Walk || 1.0;
    const runDur = durs.Run || 0.6667;
    const gaitPhase = (player.walkPhase || 0) / TAU;
    const gaitFrac = gaitPhase - Math.floor(gaitPhase);
    const tIdle = ((time % idleDur) + idleDur) % idleDur;

    const A = acts.Idle, W = acts.Walk, R = acts.Run;
    if (A) { A.time = tIdle; A.setEffectiveWeight(idleW * baseW); }
    if (W) { W.time = gaitFrac * walkDur; W.setEffectiveWeight(walkW * baseW); }
    if (R) { R.time = gaitFrac * runDur; R.setEffectiveWeight(runWt * baseW); }
    if (acts.Melee) acts.Melee.setEffectiveWeight(actClip === 'Melee' ? actW : 0);
    if (acts.Cast) acts.Cast.setEffectiveWeight(actClip === 'Cast' ? actW : 0);
    if (acts.Bow) acts.Bow.setEffectiveWeight(actClip === 'Bow' ? actW : 0);
    if (actClip === 'Melee') acts.Melee.time = actTime;
    else if (actClip === 'Cast') acts.Cast.time = actTime;
    else if (actClip === 'Bow') acts.Bow.time = actTime;
    const H = acts.Hit;
    if (H) { H.time = hitTime; H.setEffectiveWeight(hitW); }
    const D = acts.Death;
    if (D) { D.time = deathTime; D.setEffectiveWeight(deathW); }

    r.mixer.update(0);

    // Hurt tint (red flash) across every cloned hero material.
    const hurt = dead ? 0 : clamp((player.hurtFlash || 0) * 1.1, 0, 1);
    if (Math.abs(hurt - r.hurtApplied) > 0.004) {
      r.hurtApplied = hurt;
      const k = 1 - hurt * 0.45;
      for (let i = 0; i < r.mats.length; i++) {
        const m = r.mats[i];
        if (!m.color || !m.userData.heroTint) continue;
        const t = m.userData.heroTint;
        m.color.r = t.r;
        m.color.g = t.g * k;
        m.color.b = t.b * k;
      }
    }
    // Weapon gem glow pulse with the weapon flash.
    if (r.weaponGemMat) {
      const flash = (player.weapon && player.weapon.flash) || 0;
      r.weaponGemMat.emissiveIntensity = dead ? 0.08 : 0.28 + flash * 1.8;
    }
  }

  // Right-arm IK for the bow draw: place the drawing wrist on the string nock.
  function solvePlayerArmIK(shoulderPos, target, upper, fore, hint, outShoulder, outElbow) {
    _pv1.copy(target).sub(shoulderPos);
    const d = _pv1.length();
    const dd = clamp(d, 0.05, upper + fore - 0.5);
    _pv1.normalize();
    const a = (upper * upper - fore * fore + dd * dd) / (2 * dd);
    const h = Math.sqrt(Math.max(0, upper * upper - a * a));
    _pv2.copy(hint);
    _pv2.addScaledVector(_pv1, -_pv2.dot(_pv1));
    const hl = _pv2.length();
    if (hl < 0.001) _pv2.set(0, 0, 1); else _pv2.multiplyScalar(1 / hl);
    _pv3.copy(shoulderPos).addScaledVector(_pv1, a).addScaledVector(_pv2, h);
    _pv1.copy(_pv3).sub(shoulderPos).normalize();
    outShoulder.setFromUnitVectors(_DOWN, _pv1);
    _pv1.copy(target).sub(_pv3).normalize();
    _pv2.copy(_pv1).applyQuaternion(_pq1.copy(outShoulder).invert());
    outElbow.setFromUnitVectors(_DOWN, _pv2);
  }

  function smooth01(t) {
    t = clamp(t, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function setHandOrientation(hand, shoulderQuat, elbowQuat, desiredQuat) {
    _pq1.multiplyQuaternions(shoulderQuat, elbowQuat);
    _pq2.copy(_pq1).invert().multiply(desiredQuat);
    hand.quaternion.copy(_pq2);
  }


  // ================================================= container / node geos
  const CON_GEO = {};
  const NODE_GEO = {};
  const TRAP_GEO = {};

  // Chest body (static base with brass trim, lock plate and iron straps).
  function buildChestBaseGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(72, 6, 52), '#5b4326', 0, 3, 0));
    parts.push(part(new THREE.BoxGeometry(64, 40, 46), '#8a5a2e', 0, 24, 0));
    parts.push(part(new THREE.BoxGeometry(58, 32, 2.4), '#9a6b38', 0, 24, 23.2));
    parts.push(part(new THREE.BoxGeometry(2, 32, 3), '#5d3d20', -18, 24, 24.2));
    parts.push(part(new THREE.BoxGeometry(2, 32, 3), '#5d3d20', 0, 24, 24.2));
    parts.push(part(new THREE.BoxGeometry(2, 32, 3), '#5d3d20', 18, 24, 24.2));
    parts.push(part(new THREE.BoxGeometry(2.4, 32, 38), '#84562d', -32.2, 24, 0));
    parts.push(part(new THREE.BoxGeometry(2.4, 32, 38), '#84562d', 32.2, 24, 0));
    parts.push(part(new THREE.BoxGeometry(5, 41, 4), '#4d3f2f', -22, 24, 24.5));
    parts.push(part(new THREE.BoxGeometry(5, 41, 4), '#4d3f2f', 22, 24, 24.5));
    parts.push(part(new THREE.BoxGeometry(70, 4, 48), '#c9a455', 0, 43, 0));
    parts.push(part(new THREE.BoxGeometry(18, 20, 4), '#e6c66e', 0, 31, 24.2));
    parts.push(part(new THREE.BoxGeometry(16, 3, 2.5), '#fff0a8', 0, 40, 25.2));
    parts.push(part(new THREE.BoxGeometry(7, 11, 1.6), '#4a351a', 0, 30, 25.6));
    parts.push(part(new THREE.CylinderGeometry(3, 3, 1.6, 6, 1), '#4a351a', 0, 27, 25.8, Math.PI / 2, 0, 0));
    parts.push(part(new THREE.BoxGeometry(9, 9, 4), '#6b4b28', -27, 9, 23.4));
    parts.push(part(new THREE.BoxGeometry(9, 9, 4), '#6b4b28', 27, 9, 23.4));
    parts.push(part(new THREE.BoxGeometry(9, 9, 4), '#6b4b28', -27, 39, 23.4));
    parts.push(part(new THREE.BoxGeometry(9, 9, 4), '#6b4b28', 27, 39, 23.4));
    // dark interior floor so the opened chest reads as a hollow box
    parts.push(part(new THREE.BoxGeometry(60, 2, 42), '#3b2a16', 0, 41, 0));
    parts.push(part(new THREE.BoxGeometry(42, 3, 26), '#ffd88a', 0, 43, 0));
    tileColors(parts, ['#c9a455', '#e6c66e', '#fff0a8', '#6b4b28'], 'metal');
    return mergeParts(parts, 'timber');
  }

  // Lid geometry with its hinge at local (0,0,0) extending along +Z.
  function buildChestLidGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(66, 14, 46), '#936234', 0, 7, 23));
    parts.push(part(new THREE.BoxGeometry(60, 5, 36), '#a87b46', 0, 15.2, 23));
    parts.push(part(new THREE.BoxGeometry(68, 4, 48), '#c9a455', 0, 4, 22));
    parts.push(part(new THREE.BoxGeometry(6, 3, 47), '#c9a455', -20, 14.2, 23));
    parts.push(part(new THREE.BoxGeometry(6, 3, 47), '#c9a455', 20, 14.2, 23));
    parts.push(part(new THREE.BoxGeometry(5, 8, 3), '#4d3b25', -24, 8, 44.5));
    parts.push(part(new THREE.BoxGeometry(5, 8, 3), '#4d3b25', 24, 8, 44.5));
    parts.push(part(new THREE.CylinderGeometry(3.5, 3.5, 10, 6, 1), '#d9b45a', -24, 0, 0, 0, 0, Math.PI / 2));
    parts.push(part(new THREE.CylinderGeometry(3.5, 3.5, 10, 6, 1), '#d9b45a', 24, 0, 0, 0, 0, Math.PI / 2));
    tileColors(parts, ['#c9a455', '#d9b45a'], 'metal');
    return mergeParts(parts, 'timber');
  }

  // Locked-chest overlay: criss-crossed iron chains and a hanging brass padlock.
  function buildChestChainGeo() {
    const parts = [];
    const chainAng = Math.atan2(32, 60);
    for (let k = 0; k < 8; k++) {
      const t = k / 7;
      parts.push(part(new THREE.BoxGeometry(9, 4.5, 4), k % 2 ? '#5c5142' : '#6d6150',
        -30 + 60 * t, 8 + 32 * t, 25.6, 0, 0, chainAng));
    }
    for (let k = 0; k < 8; k++) {
      const t = k / 7;
      parts.push(part(new THREE.BoxGeometry(9, 4.5, 4), k % 2 ? '#6b5f4d' : '#5a5040',
        30 - 60 * t, 8 + 32 * t, 26.2, 0, 0, -chainAng));
    }
    for (let k = 0; k < 6; k++) {
      parts.push(part(new THREE.BoxGeometry(8, 4, 4), '#7a6e58', -22 + 8.8 * k, 43.5, 24.4));
    }
    parts.push(part(new THREE.BoxGeometry(17, 20, 6), '#d9b45a', 0, 26, 27.4));
    parts.push(part(new THREE.BoxGeometry(17, 3, 6), '#ffe9a0', 0, 35, 27.6));
    parts.push(part(new THREE.BoxGeometry(6.4, 7, 2.4), '#2b1e0c', 0, 27, 30.6));
    parts.push(part(new THREE.BoxGeometry(3.2, 8, 2.4), '#2b1e0c', 0, 22, 30.6));
    parts.push(part(new THREE.TorusGeometry(6, 2.2, 4, 8, Math.PI), '#ffe08a', 0, 35, 27.4));
    tileColors(parts, ['#5c5142', '#6d6150', '#6b5f4d', '#5a5040', '#7a6e58', '#d9b45a', '#ffe9a0', '#ffe08a'], 'metal');
    return mergeParts(parts, 'timber');
  }

  // Crystal Shrine ("wreck" container): stone dais with a crystal cluster the
  // instance colour tints to match the shrine buff.
  function buildShrineBaseGeo() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(38, 42, 6, 8, 1), '#8f8672', 0, 3, 0));
    parts.push(part(new THREE.CylinderGeometry(32, 36, 5, 8, 1), '#a59b84', 0, 8.5, 0));
    parts.push(part(new THREE.CylinderGeometry(11, 14, 20, 8, 1), '#b9ad90', 0, 21, 0));
    parts.push(part(new THREE.CylinderGeometry(12, 13, 2.6, 8, 1), '#e8c66e', 0, 26, 0));
    parts.push(part(new THREE.CylinderGeometry(18, 13, 9, 8, 1), '#8f8570', 0, 35, 0));
    parts.push(part(new THREE.CylinderGeometry(19, 19, 3, 8, 1), '#e8c66e', 0, 39.5, 0));
    parts.push(part(new THREE.CylinderGeometry(15, 15, 2, 8, 1), '#ffcf6a', 0, 41, 0));
    parts.push(part(new THREE.DodecahedronGeometry(8, 0), '#a29a86', -24, 8, 12, 0.2, 0.7, 0.3));
    parts.push(part(new THREE.DodecahedronGeometry(7, 0), '#958d7a', 24, 8, -12, 0.3, 1.2, 0.2));
    parts.push(part(new THREE.BoxGeometry(26, 2.4, 12), '#739c44', -20, 11, -6, 0.1, 0.4, 0.1));
    parts.push(part(new THREE.BoxGeometry(20, 2.2, 10), '#86ac54', 16, 11, 10, 0.1, 0.9, 0.1));
    tileColors(parts, ['#e8c66e', '#ffcf6a'], 'metal');
    return mergeParts(parts, 'stone');
  }

  function buildShrineCrystalGeo() {
    const parts = [];
    // Pale/white crystal geometry: per-instance colour tints the whole cluster.
    parts.push(part(new THREE.OctahedronGeometry(13, 0), '#ffffff', 0, 54, 0, 0.1, 0.5, 0.1, 0.95, 1.55, 0.95));
    parts.push(part(new THREE.OctahedronGeometry(9, 0), '#cfcfcf', -19, 48, 8, 0.2, 0.3, 0.5, 0.9, 1.35, 0.9));
    parts.push(part(new THREE.OctahedronGeometry(8, 0), '#e8e8e8', 19, 46, -6, 0.4, 0.8, 0.3, 0.9, 1.3, 0.9));
    parts.push(part(new THREE.OctahedronGeometry(6, 0), '#d8d8d8', -8, 46, -17, 0.3, 0.4, 0.6));
    parts.push(part(new THREE.OctahedronGeometry(5, 0), '#ffffff', 10, 60, 10, 0.2, 1.2, 0.4));
    parts.push(part(new THREE.OctahedronGeometry(4, 0), '#dcdcdc', -6, 70, -4, 0.5, 0.6, 0.2));
    return mergeParts(parts, 'metal');
  }

  // Hidden Iron Key stash: buried gold chest with a hinged lid and floating key.
  function buildKeyCacheBaseGeo() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(28, 32, 7, 8, 1), '#5c6a42', 0, 3.5, 0));
    parts.push(part(new THREE.CylinderGeometry(24, 26, 4, 8, 1), '#8f8672', 0, 8, 0));
    parts.push(part(new THREE.BoxGeometry(40, 24, 28), '#b8912f', 0, 21, 0));
    parts.push(part(new THREE.BoxGeometry(42, 3, 30), '#d9b45a', 0, 32, 0));
    parts.push(part(new THREE.BoxGeometry(34, 4, 2.4), '#f0d27a', 0, 27, 14.4));
    parts.push(part(new THREE.BoxGeometry(11, 13, 3), '#f5e6a0', 0, 22, 15));
    parts.push(part(new THREE.BoxGeometry(4, 6, 1.6), '#5a4320', 0, 22, 16.4));
    parts.push(part(new THREE.BoxGeometry(4, 22, 2.4), '#6d5326', -16, 20, 14.5));
    parts.push(part(new THREE.BoxGeometry(4, 22, 2.4), '#6d5326', 16, 20, 14.5));
    parts.push(part(new THREE.BoxGeometry(36, 2, 26), '#3f2f16', 0, 32.8, 0));
    parts.push(part(new THREE.BoxGeometry(22, 2.4, 14), '#fff0a0', 0, 34, 0));
    tileColors(parts, ['#d9b45a', '#f0d27a', '#f5e6a0', '#fff0a0'], 'metal');
    return mergeParts(parts, 'timber');
  }

  function buildKeyCacheLidGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(42, 10, 30), '#e0b84a', 0, 5, 15));
    parts.push(part(new THREE.BoxGeometry(38, 4, 24), '#f2d27a', 0, 10.5, 15));
    parts.push(part(new THREE.BoxGeometry(44, 3, 31), '#c9a238', 0, 3, 15));
    parts.push(part(new THREE.BoxGeometry(4, 2, 31), '#fff0a0', -15, 10, 15));
    parts.push(part(new THREE.BoxGeometry(4, 2, 31), '#fff0a0', 15, 10, 15));
    parts.push(part(new THREE.CylinderGeometry(2.6, 2.6, 7, 5, 1), '#f0d27a', -17, 0, 0, 0, 0, Math.PI / 2));
    parts.push(part(new THREE.CylinderGeometry(2.6, 2.6, 7, 5, 1), '#f0d27a', 17, 0, 0, 0, 0, Math.PI / 2));
    tileColors(parts, ['#e0b84a', '#f2d27a', '#c9a238', '#fff0a0', '#f0d27a'], 'metal');
    return mergeParts(parts, 'timber');
  }

  function buildKeyEmblemGeo() {
    const parts = [];
    parts.push(part(new THREE.TorusGeometry(8, 3, 4, 10), '#f0d27a', 0, 12, 0));
    parts.push(part(new THREE.CylinderGeometry(3, 3, 30, 6, 1), '#e6c66e', 0, -8, 0));
    parts.push(part(new THREE.BoxGeometry(10, 4, 4), '#e6c66e', 6, -19, 0));
    parts.push(part(new THREE.BoxGeometry(4, 9, 4), '#e6c66e', 5, -16, 0));
    parts.push(part(new THREE.SphereGeometry(3, 6, 5), '#fff4b0', 0, 21, 0));
    return mergeParts(parts, 'metal');
  }

  // Lore journal: stone lectern pedestal with an open book, wax seal and candle.
  function buildJournalBaseGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(48, 8, 40), '#8a8070', 0, 4, 0));
    parts.push(part(new THREE.BoxGeometry(42, 6, 34), '#a59b84', 0, 11, 0));
    parts.push(part(new THREE.BoxGeometry(34, 44, 26), '#b9ad90', 0, 36, 0));
    parts.push(part(new THREE.BoxGeometry(44, 6, 32), '#d8ccb0', 0, 61, 0));
    parts.push(part(new THREE.BoxGeometry(30, 7, 2.2), '#e8c66e', 0, 42, 13.6));
    parts.push(part(new THREE.BoxGeometry(16, 4, 2.4), '#fff0a0', 0, 44, 14.2));
    parts.push(part(new THREE.BoxGeometry(18, 12, 2), '#5a5140', 0, 30, 13.4));
    parts.push(part(new THREE.DodecahedronGeometry(9, 0), '#9c9280', -22, 10, 16, 0.3, 0.8, 0.2));
    parts.push(part(new THREE.DodecahedronGeometry(7, 0), '#8f8672', 24, 9, -8, 0.2, 1.2, 0.3));
    parts.push(part(new THREE.BoxGeometry(28, 2.4, 12), '#739c44', -12, 10, -10, 0.1, 0.4, 0.1));
    parts.push(part(new THREE.BoxGeometry(22, 2.2, 10), '#86ac54', 14, 10, 12, 0.1, 0.9, 0.1));
    return mergeParts(parts, 'stone');
  }

  function buildJournalBookGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(32, 3, 26), '#5a3d21', 0, 64.5, 0));
    parts.push(part(new THREE.BoxGeometry(13.5, 1.6, 22), '#f4e7c6', -8, 67, 0, 0, 0, 0.04));
    parts.push(part(new THREE.BoxGeometry(13.5, 1.6, 22), '#f4e7c6', 8, 67, 0, 0, 0, -0.04));
    parts.push(part(new THREE.BoxGeometry(1.2, 2.4, 22), '#8f7248', 0, 66.2, 0));
    parts.push(part(new THREE.BoxGeometry(1.4, 0.8, 15), '#8b7248', -8, 68.4, 2));
    parts.push(part(new THREE.BoxGeometry(1.4, 0.8, 15), '#8b7248', 8, 68.4, 2));
    parts.push(part(new THREE.BoxGeometry(1.4, 0.8, 11), '#8b7248', -8, 68.4, -4));
    parts.push(part(new THREE.BoxGeometry(1.4, 0.8, 11), '#8b7248', 8, 68.4, -4));
    parts.push(part(new THREE.SphereGeometry(2.4, 6, 5), '#b5372e', 8, 67.4, 9));
    parts.push(part(new THREE.CylinderGeometry(3, 3, 7, 6, 1), '#e8dcbe', 16, 64, -8));
    parts.push(part(new THREE.CylinderGeometry(3.4, 3.4, 3, 6, 1), '#6b5638', 16, 62.5, -8));
    parts.push(part(new THREE.SphereGeometry(2.2, 6, 5), '#ffd166', 16, 69, -8));
    tileColors(parts, ['#f4e7c6'], 'paint');
    return mergeParts(parts, 'timber');
  }

  function buildBarrelGeo() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(22, 23, 46, 8, 1), '#8a5a30', 0, 23, 0));
    parts.push(part(new THREE.CylinderGeometry(23.8, 23.8, 6, 8, 1), '#4f3d27', 0, 11, 0));
    parts.push(part(new THREE.CylinderGeometry(23.8, 23.8, 6, 8, 1), '#4f3d27', 0, 35, 0));
    parts.push(part(new THREE.CylinderGeometry(22.6, 22.6, 4, 8, 1), '#6a4c2c', 0, 46.5, 0));
    parts.push(part(new THREE.CylinderGeometry(21, 21, 3.6, 8, 1), '#a97744', 0, 48.8, 0));
    parts.push(part(new THREE.CylinderGeometry(20, 20, 1.4, 8, 1), '#d0a668', 0, 51, 0));
    // dark stave seams + wood grain highlights
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      parts.push(part(new THREE.BoxGeometry(2.2, 40, 2.2), '#5d3d20', Math.cos(a) * 21.4, 23, Math.sin(a) * 21.4, 0, -a, 0));
    }
    // brass tap and plank hoops detail
    parts.push(part(new THREE.CylinderGeometry(4.5, 4.5, 5, 6, 1), '#c9a455', 22, 26, 0, 0, 0, Math.PI / 2));
    parts.push(part(new THREE.BoxGeometry(7, 4, 3), '#b98d3e', 25, 26, 0));
    tileColors(parts, ['#c9a455', '#b98d3e'], 'metal');
    return mergeParts(parts, 'timber');
  }

  function buildCrateBoxGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(54, 44, 50), '#8f6034', 0, 22, 0));
    // plank seams front and sides
    parts.push(part(new THREE.BoxGeometry(50, 3.2, 1.8), '#6d4824', 0, 12, 25.4));
    parts.push(part(new THREE.BoxGeometry(50, 3.2, 1.8), '#6d4824', 0, 22, 25.4));
    parts.push(part(new THREE.BoxGeometry(50, 3.2, 1.8), '#6d4824', 0, 32, 25.4));
    parts.push(part(new THREE.BoxGeometry(1.8, 3.2, 44), '#6d4824', 27.3, 12, 0));
    parts.push(part(new THREE.BoxGeometry(1.8, 3.2, 44), '#6d4824', 27.3, 22, 0));
    parts.push(part(new THREE.BoxGeometry(1.8, 3.2, 44), '#6d4824', 27.3, 32, 0));
    // iron corner straps
    parts.push(part(new THREE.BoxGeometry(56, 6, 4), '#4d3f2f', 0, 8, 24.4));
    parts.push(part(new THREE.BoxGeometry(56, 6, 4), '#4d3f2f', 0, 40, 24.4));
    parts.push(part(new THREE.BoxGeometry(6, 46, 4), '#4d3f2f', -24, 24, 24.4));
    parts.push(part(new THREE.BoxGeometry(6, 46, 4), '#4d3f2f', 24, 24, 24.4));
    parts.push(part(new THREE.BoxGeometry(6, 46, 4), '#4d3f2f', -24, 24, -24.4));
    parts.push(part(new THREE.BoxGeometry(6, 46, 4), '#4d3f2f', 24, 24, -24.4));
    // lid lip and diagonal brace
    parts.push(part(new THREE.BoxGeometry(58, 5, 54), '#a5773f', 0, 45.5, 0));
    parts.push(part(new THREE.BoxGeometry(6, 40, 4), '#c89a5e', 0, 22, 26.4, 0, 0, 0.72));
    parts.push(part(new THREE.BoxGeometry(8, 8, 3), '#e6c66e', 0, 44, 26.8));
    tileColors(parts, ['#4d3f2f', '#e6c66e'], 'metal');
    return mergeParts(parts, 'timber');
  }

  function buildDropGeo() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(29, 33, 8, 9, 1), '#6b5334', 0, 4, 0));
    parts.push(part(new THREE.CylinderGeometry(24, 27, 5, 9, 1), '#7b603c', 0, 8, 0));
    // spilled sacks and cloth
    parts.push(part(new THREE.SphereGeometry(9, 6, 5), '#3c7a48', 14, 11, 12, 0, 0, 0, 1.2, 0.7, 1.0));
    parts.push(part(new THREE.SphereGeometry(8, 6, 5), '#4b8a55', -16, 10, 10, 0, 0, 0, 1.1, 0.6, 1.0));
    // coin stacks
    parts.push(part(new THREE.CylinderGeometry(7, 7, 3, 8, 1), '#ffd76a', -7, 13, 2));
    parts.push(part(new THREE.CylinderGeometry(6.5, 6.5, 3, 8, 1), '#ffe89a', -8, 17, 0));
    parts.push(part(new THREE.CylinderGeometry(6, 6, 3, 8, 1), '#f0b84a', -9, 20, -2));
    parts.push(part(new THREE.CylinderGeometry(6, 6, 2.6, 8, 1), '#ffd76a', 9, 12, 8, 0.2, 0.6, 0.1));
    parts.push(part(new THREE.CylinderGeometry(5, 5, 2.2, 8, 1), '#ffe89a', -2, 11, 14, 0.2, 0.4, 0.2));
    // gems
    parts.push(part(new THREE.OctahedronGeometry(5, 0), '#8fe6ff', 4, 16, -8, 0.2, 0.5, 0.2));
    parts.push(part(new THREE.OctahedronGeometry(4.5, 0), '#ff9a6a', 15, 14, 2, 0.3, 0.9, 0.2));
    parts.push(part(new THREE.OctahedronGeometry(4, 0), '#d8b0ff', -14, 15, 7, 0.1, 0.3, 0.4));
    // potion bottle
    parts.push(part(new THREE.SphereGeometry(5.5, 7, 5), '#d94a4a', 12, 16, -4, 0, 0, 0, 0.9, 1.15, 0.9));
    parts.push(part(new THREE.CylinderGeometry(2.2, 2.8, 6, 6, 1), '#e6dfd0', 12, 22, -4));
    parts.push(part(new THREE.CylinderGeometry(2.6, 2.6, 2.4, 6, 1), '#8a6a3a', 12, 25.2, -4));
    // rolled parchment/rune
    parts.push(part(new THREE.CylinderGeometry(4, 4, 18, 6, 1), '#d8c8a0', -6, 12, -9, 0, 0, Math.PI / 2 + 0.25));
    // small blade and hilt
    parts.push(part(new THREE.BoxGeometry(22, 2.6, 5), '#c8ccd4', 2, 9, 8, 0, 0.4, 0.15));
    parts.push(part(new THREE.BoxGeometry(7, 3.4, 4), '#c9a455', 13, 10, 10, 0, 0.4, 0.15));
    tileColors(parts, ['#ffd76a', '#ffe89a', '#f0b84a'], 'metal');
    tileColors(parts, ['#3c7a48', '#4b8a55'], 'cloth');
    tileColors(parts, ['#8fe6ff', '#ff9a6a', '#d8b0ff', '#d94a4a', '#d8c8a0'], 'paint');
    tileColors(parts, ['#c8ccd4', '#c9a455'], 'metal');
    return mergeParts(parts, 'timber');
  }

  function buildPortalGeo() {
    const parts = [];
    parts.push(part(new THREE.TorusGeometry(40, 6, 5, 10, Math.PI), '#b6b09a', 0, 55, 0));
    parts.push(part(new THREE.BoxGeometry(12, 55, 12), '#a09a87', -40, 27.5, 0));
    parts.push(part(new THREE.BoxGeometry(12, 55, 12), '#a09a87', 40, 27.5, 0));
    parts.push(part(new THREE.BoxGeometry(20, 12, 20), '#8f8875', -40, 6, 0));
    parts.push(part(new THREE.BoxGeometry(20, 12, 20), '#8f8875', 40, 6, 0));
    parts.push(part(new THREE.BoxGeometry(30, 8, 8), '#c9c2ab', 0, 97, 0));
    return mergeParts(parts, 'stone');
  }

  // ---- dungeon floor traps -------------------------------------------------
  // Stone trap plate (recessed pit, metal rim, corner studs, radial grooves)
  // and the spike cluster that scales up from flat while arming / firing.
  // Instance colors tint both meshes toward the trap kind's glow colour.
  function buildTrapPlateGeo() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(55, 57, 4, 12, 1), '#b9b29c', 0, 2, 0));
    parts.push(part(new THREE.CylinderGeometry(45, 45, 1.3, 10, 1), '#4d4637', 0, 4.1, 0));
    parts.push(part(new THREE.TorusGeometry(45, 2.6, 4, 14), '#8a7d5a', 0, 4.9, 0, Math.PI / 2, 0, 0));
    parts.push(part(new THREE.CylinderGeometry(11, 12, 2.2, 8, 1), '#a89a6c', 0, 5.2, 0));
    for (let k = 0; k < 4; k++) {
      const a = k * TAU / 4 + 0.5;
      parts.push(part(new THREE.BoxGeometry(9, 5, 9), '#6f6250', Math.cos(a) * 50, 4.5, Math.sin(a) * 50, 0, a, 0));
      parts.push(part(new THREE.BoxGeometry(22, 1.2, 3), '#5c5442', Math.cos(a) * 29, 4.4, Math.sin(a) * 29, 0, -a + Math.PI / 2, 0));
    }
    tileColors(parts, ['#8a7d5a'], 'metal');
    return mergeParts(parts, 'stone');
  }

  function buildTrapSpikeGeo() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(39, 41, 1.4, 10, 1), '#2c261c', 0, 0.7, 0));
    const coneA = new THREE.ConeGeometry(9.5, 30, 5, 1); coneA.translate(0, 15, 0);
    const coneB = new THREE.ConeGeometry(8.5, 24, 5, 1); coneB.translate(0, 12, 0);
    for (let k = 0; k < 8; k++) {
      const a = k * TAU / 8 + 0.39;
      const sx = Math.cos(a) * 33, sz = Math.sin(a) * 33;
      if (k % 2 === 0) parts.push(part(coneA, '#e2dccb', sx, 0, sz));
      else parts.push(part(coneB, '#b3ac99', sx, 0, sz));
    }
    const coneC = new THREE.ConeGeometry(10.5, 40, 5, 1); coneC.translate(0, 20, 0);
    parts.push(part(coneC, '#ece5d2', 0, 0, 0));
    return mergeParts(parts, 'metal');
  }

  function buildOreNodeGeo() {
    const parts = [];
    parts.push(part(new THREE.IcosahedronGeometry(38, 0), '#7f8780', -14, 38, 6, 0.3, 0.5, 0.2, 1.0, 0.9, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(30, 0), '#9aa29c', 26, 30, -14, 0.4, 1.2, 0.3));
    parts.push(part(new THREE.IcosahedronGeometry(22, 0), '#6f7570', 4, 44, 24, 0.2, 0.9, 0.4));
    parts.push(part(new THREE.OctahedronGeometry(13, 0), '#ffd166', 2, 54, 0));
    parts.push(part(new THREE.OctahedronGeometry(10, 0), '#ffb066', -22, 46, 16));
    parts.push(part(new THREE.OctahedronGeometry(10, 0), '#ffe066', 24, 52, -8));
    return mergeParts(parts, 'stone');
  }

  function buildScrapNodeGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(48, 12, 34), '#7a6a55', 0, 10, 0));
    parts.push(part(new THREE.BoxGeometry(10, 34, 10), '#9aa4ae', -12, 34, 6, 0.2, 0, 0.5));
    parts.push(part(new THREE.BoxGeometry(10, 34, 10), '#8a8f88', 10, 32, -4, 0, 0, -0.45));
    parts.push(part(new THREE.BoxGeometry(40, 8, 8), '#a9c8ff', 4, 44, 10, 0, 0, 0.9));
    parts.push(part(new THREE.BoxGeometry(30, 6, 8), '#c9b48a', 0, 20, -12, 0.4, 0.5, 0.3));
    parts.push(part(new THREE.OctahedronGeometry(8, 0), '#9fd0ff', 20, 54, -10));
    tileColors(parts, ['#9aa4ae', '#8a8f88', '#a9c8ff', '#9fd0ff'], 'metal');
    return mergeParts(parts, 'metal');
  }

  function buildWoodNodeGeo() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(11, 11, 70, 7, 1), '#8a5f36', 0, 14, 0, 0, 0, Math.PI / 2));
    parts.push(part(new THREE.CylinderGeometry(10, 10, 68, 7, 1), '#9a6c3c', 0, 32, 14, 0, 0, Math.PI / 2));
    parts.push(part(new THREE.CylinderGeometry(10, 10, 64, 7, 1), '#7b5230', 4, 32, -14, 0, 0, Math.PI / 2));
    parts.push(part(new THREE.CylinderGeometry(11, 11, 70, 7, 1), '#6b4526', 0, 48, 0, 0, 0, Math.PI / 2));
    parts.push(part(new THREE.CylinderGeometry(4, 6, 34, 6, 1), '#8a5f36', -38, 6, 0));
    parts.push(part(new THREE.CylinderGeometry(14, 18, 12, 6, 1), '#6b4526', 42, 6, 0));
    parts.push(part(new THREE.BoxGeometry(4, 20, 30), '#e6c47c', -30, 24, 0, 0, 0, 0.9));
    tileColors(parts, ['#e6c47c'], 'metal');
    return mergeParts(parts, 'timber');
  }

  function buildHerbNodeGeo() {
    const parts = [];
    parts.push(part(new THREE.IcosahedronGeometry(24, 0), '#4f9e45', -12, 24, 0, 0.3, 0.5, 0.2));
    parts.push(part(new THREE.IcosahedronGeometry(20, 0), '#5fb04a', 16, 22, 8, 0.4, 1.4, 0.3));
    parts.push(part(new THREE.IcosahedronGeometry(16, 0), '#3f8a3c', 0, 34, -10, 0.2, 0.8, 0.4));
    parts.push(part(new THREE.SphereGeometry(6, 6, 5), '#ff8ab0', -16, 38, 8));
    parts.push(part(new THREE.SphereGeometry(5, 6, 5), '#ffe27a', 8, 44, -4));
    parts.push(part(new THREE.SphereGeometry(5, 6, 5), '#d8b0ff', 20, 34, 12));
    return mergeParts(parts, 'foliage');
  }

  function buildFishNodeGeo() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(4, 6, 44, 6, 1), '#7b5a36', -18, 22, 0));
    parts.push(part(new THREE.CylinderGeometry(24, 24, 3, 8, 1), '#8fdcff', 6, 4, 0, 0, 0, 0, 1, 1, 1));
    parts.push(part(new THREE.SphereGeometry(7, 7, 5), '#ff6a4a', 6, 12, 0));
    parts.push(part(new THREE.SphereGeometry(5, 6, 5), '#ffd166', -10, 34, 10));
    parts.push(part(new THREE.BoxGeometry(14, 4, 4), '#a9c8ff', 12, 30, -6, 0, 0, 0.4));
    tileColors(parts, ['#8fdcff', '#ff6a4a'], 'paint');
    tileColors(parts, ['#ffd166'], 'metal');
    return mergeParts(parts, 'timber');
  }

  function initContainerGeos() {
    if (CON_GEO._inited) return;
    CON_GEO._inited = true;
    CON_GEO.chestBase = buildChestBaseGeo();
    CON_GEO.chestLid = buildChestLidGeo();
    CON_GEO.chestChain = buildChestChainGeo();
    CON_GEO.barrel = buildBarrelGeo();
    CON_GEO.cratebox = buildCrateBoxGeo();
    CON_GEO.drop = buildDropGeo();
    CON_GEO.keycacheBase = buildKeyCacheBaseGeo();
    CON_GEO.keycacheLid = buildKeyCacheLidGeo();
    CON_GEO.keyEmblem = buildKeyEmblemGeo();
    CON_GEO.journalBase = buildJournalBaseGeo();
    CON_GEO.journalBook = buildJournalBookGeo();
    CON_GEO.portal = buildPortalGeo();
    CON_GEO.shrineBase = buildShrineBaseGeo();
    CON_GEO.shrineCrystal = buildShrineCrystalGeo();
    NODE_GEO.ore = buildOreNodeGeo();
    NODE_GEO.scrap = buildScrapNodeGeo();
    NODE_GEO.wood = buildWoodNodeGeo();
    NODE_GEO.herb = buildHerbNodeGeo();
    NODE_GEO.fish = buildFishNodeGeo();
    TRAP_GEO.plate = buildTrapPlateGeo();
    TRAP_GEO.spikes = buildTrapSpikeGeo();
  }

  function containerTop(con) {
    if (con.portal) return 105 * 1.55;
    const open = con.state !== 'closed';
    switch (con.type) {
      case 'crate': return (open ? 96 : 64) * 1.8;
      case 'locker': return (open ? 100 : 68) * 1.9;
      case 'wreck': return 90 * 1.25;
      case 'barrel': return 55 * 1.2;
      case 'cratebox': return 53 * 1.1;
      case 'drop': return 44 * 1.2;
      case 'keycache': return 135 * 0.8; // clears the floating key emblem
      case 'journal': return 78 * 0.95;
      default: return 60;
    }
  }

  // ================================================= FX mesh / texture setup
  let glowTex = null;
  let beamTex = null;
  let smokeTex = null;
  function makeGlowTexture() {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    gr.addColorStop(0.72, 'rgba(255,255,255,0.16)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }
  function makeBeamTexture() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 256;
    const g = c.getContext('2d');
    const lg = g.createLinearGradient(0, 256, 0, 0);
    lg.addColorStop(0, 'rgba(255,255,255,1)');
    lg.addColorStop(0.2, 'rgba(255,255,255,0.9)');
    lg.addColorStop(0.55, 'rgba(255,255,255,0.42)');
    lg.addColorStop(0.85, 'rgba(255,255,255,0.1)');
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg;
    g.fillRect(0, 0, 64, 256);
    const hg = g.createLinearGradient(0, 0, 64, 0);
    hg.addColorStop(0, 'rgba(0,0,0,0)');
    hg.addColorStop(0.22, 'rgba(255,255,255,1)');
    hg.addColorStop(0.5, 'rgba(255,255,255,1)');
    hg.addColorStop(0.78, 'rgba(255,255,255,1)');
    hg.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = hg;
    g.fillRect(0, 0, 64, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // Soft, lumpy smoke puff sprite (white alpha texture tinted per instance).
  function makeSmokeTexture() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 3, 32, 32, 31);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.4, 'rgba(255,255,255,0.6)');
    gr.addColorStop(0.72, 'rgba(255,255,255,0.24)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    // Lighter lumpy highlights break up the radial fade.
    const blobs = [[23, 25, 12], [40, 30, 11], [30, 42, 10], [16, 40, 7], [45, 17, 7], [34, 20, 8]];
    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      const bg = g.createRadialGradient(b[0], b[1], 1, b[0], b[1], b[2]);
      bg.addColorStop(0, 'rgba(255,255,255,0.22)');
      bg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = bg;
      g.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  function makeBeamGeometry() {
    // Two crossed vertical quads, UV 0..1, base at y=0, height 1, width 1.
    const pos = [
      -0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0,
      0, 0, -0.5, 0, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5
    ];
    const uv = [
      0, 0, 1, 0, 1, 1, 0, 1,
      0, 0, 1, 0, 1, 1, 0, 1
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    // Indices: quad A: 0,1,2, 0,2,3 ; quad B: 4,5,6, 4,6,7
    const idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
    geo.setIndex(idx);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  function initFxMeshes(s3d) {
    glowTex = makeGlowTexture();
    beamTex = makeBeamTexture();
    smokeTex = makeSmokeTexture();

    const additiveMat = function (opts) {
      const o = Object.assign({
        color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, fog: false, side: THREE.DoubleSide
      }, opts || {});
      return new THREE.MeshBasicMaterial(o);
    };

    function makeInst(geo, mat, cap, order) {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.frustumCulled = false;
      m.renderOrder = order || 10;
      // Pre-create instanceColor (all white) so the first compiled program for
      // this material always includes USE_INSTANCING_COLOR, even when the
      // first mesh rendered is an empty instance of a shared material.
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      s3d.fxGroup.add(m);
      return m;
    }

    // thick ring
    const ringGeo = new THREE.RingGeometry(0.9, 1.0, 40);
    ringGeo.rotateX(-Math.PI / 2);
    s3d.ringMesh = makeInst(ringGeo, additiveMat(), 180, 12);

    // thin ring
    const thinGeo = new THREE.RingGeometry(0.975, 1.0, 48);
    thinGeo.rotateX(-Math.PI / 2);
    s3d.thinRingMesh = makeInst(thinGeo, additiveMat(), 140, 12);

    // soft glow disc
    const glowGeo = new THREE.PlaneGeometry(1, 1);
    glowGeo.rotateX(-Math.PI / 2);
    s3d.glowMesh = makeInst(glowGeo, additiveMat({ map: glowTex }), 460, 8);

    // octahedron bolts / glints
    s3d.boltMesh = makeInst(new THREE.OctahedronGeometry(1, 0), additiveMat(), 260, 11);

    // zone beam columns
    const beamColGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    beamColGeo.translate(0, 0.5, 0);
    s3d.zbeamMesh = makeInst(beamColGeo, additiveMat({ opacity: 0.5 }), 64, 9);

    // loot beams
    s3d.beamMesh = makeInst(makeBeamGeometry(), additiveMat({ map: beamTex, opacity: 1 }), 320, 10);

    // glint stars
    s3d.glintMesh = makeInst(new THREE.OctahedronGeometry(1, 0), additiveMat(), 100, 11);

    // padlock emblems (opaque gold)
    const padParts = [];
    padParts.push(part(new THREE.BoxGeometry(26, 18, 7), '#d9b45a', 0, 11, 0));
    padParts.push(part(new THREE.BoxGeometry(26, 3, 7), '#ffe9a0', 0, 18, 0));
    padParts.push(part(new THREE.TorusGeometry(9, 3, 5, 10, Math.PI), '#ffe08a', 0, 24, 0));
    padParts.push(part(new THREE.BoxGeometry(8, 8, 4), '#2b1e0c', 0, 11, 4));
    const padGeo = mergeParts(padParts, 'metal');
    const lambertVC = s3d._atlasMat || new THREE.MeshLambertMaterial({ vertexColors: true });
    s3d.padlockMesh = makeInst(padGeo, lambertVC, 24, 0);
    s3d.padlockMesh.castShadow = false;

    // crown emblems (opaque gold)
    const crownParts = [];
    crownParts.push(part(new THREE.CylinderGeometry(14, 16, 10, 6, 1), '#e8b84a', 0, 6, 0));
    crownParts.push(part(new THREE.CylinderGeometry(12, 14, 4, 6, 1), '#ffe27a', 0, 13, 0));
    for (let k = 0; k < 5; k++) {
      const a = k * TAU / 5;
      crownParts.push(part(new THREE.ConeGeometry(4, 16, 4, 1), '#ffe27a', Math.cos(a) * 13, 24, Math.sin(a) * 13));
      crownParts.push(part(new THREE.SphereGeometry(3, 5, 4), '#ff9a3c', Math.cos(a) * 13, 33, Math.sin(a) * 13));
    }
    const crownGeo = mergeParts(crownParts, 'metal');
    s3d.crownMesh = makeInst(crownGeo, lambertVC, 10, 0);
    s3d.crownMesh.castShadow = false;

    // stone gateway arch for extraction portals (tinted per zone state)
    const archParts = [];
    archParts.push(part(new THREE.BoxGeometry(200, 3, 58), '#9c9280', 0, 1.5, 0));
    for (let side = -1; side <= 1; side += 2) {
      const px = side * 78;
      archParts.push(part(new THREE.BoxGeometry(60, 12, 68), '#8a806d', px, 9, 0));
      archParts.push(part(new THREE.BoxGeometry(46, 190, 52), '#cfc4a8', px, 110, 0));
      archParts.push(part(new THREE.BoxGeometry(50, 10, 56), '#b6ab90', px, 30, 0));
      archParts.push(part(new THREE.BoxGeometry(50, 10, 56), '#b6ab90', px, 110, 0));
      archParts.push(part(new THREE.BoxGeometry(50, 10, 56), '#b6ab90', px, 190, 0));
      archParts.push(part(new THREE.BoxGeometry(56, 14, 62), '#e6dbbe', px, 212, 0));
      archParts.push(part(new THREE.BoxGeometry(50, 8, 56), '#d8ccb0', px, 223, 0));
      archParts.push(part(new THREE.BoxGeometry(12, 140, 4), '#d9c089', px, 110, 27));
      archParts.push(part(new THREE.BoxGeometry(6, 90, 4.5), '#5c5240', px, 110, 27.5));
      archParts.push(part(new THREE.BoxGeometry(52, 8, 54), MOSS_A, px - side * 6, 26, 0));
      archParts.push(part(new THREE.BoxGeometry(8, 46, 4), MOSS_B, px, 146, 27));
      archParts.push(part(new THREE.OctahedronGeometry(15, 0), '#f2fbff', px, 240, 0, 0.2, 0.6, 0.1));
    }
    for (let k = 0; k <= 8; k++) {
      const a = k * Math.PI / 8;
      const bx = Math.cos(a) * 80;
      const by = 214 + Math.sin(a) * 80;
      archParts.push(part(new THREE.BoxGeometry(26, 20, 46), STONE_PALETTE[(k + 1) % STONE_PALETTE.length], bx, by, 0, 0, 0, a + Math.PI / 2));
    }
    archParts.push(part(new THREE.BoxGeometry(34, 24, 52), STONE_TOP, 0, 308, 0));
    archParts.push(part(new THREE.BoxGeometry(20, 12, 54), '#d9c089', 0, 308, 0));
    archParts.push(part(new THREE.OctahedronGeometry(14, 0), '#f2fbff', 0, 326, 0, 0.2, 0.6, 0.1));
    archParts.push(part(new THREE.BoxGeometry(50, 7, 46), MOSS_B, -20, 298, 4, 0.2, 0.2, 0.2));
    const archGeo = mergeParts(archParts, 'stone');
    s3d.archMesh = makeInst(archGeo, lambertVC, 12, 0);
    s3d.archMesh.castShadow = true;
    s3d.archMesh.receiveShadow = true;

    // standing-stone ward obelisks ringing boss lairs (tinted per lair)
    const wardParts = [];
    wardParts.push(part(new THREE.BoxGeometry(74, 12, 74), '#8a7f6b', 0, 6, 0));
    wardParts.push(part(new THREE.BoxGeometry(56, 10, 56), '#bfb298', 0, 16, 0));
    wardParts.push(part(new THREE.CylinderGeometry(15, 23, 168, 4, 1), '#cdc0a2', 0, 104, 0));
    wardParts.push(part(new THREE.CylinderGeometry(21, 23, 10, 4, 1), '#b1a487', 0, 94, 0));
    wardParts.push(part(new THREE.BoxGeometry(46, 14, 46), '#e6dbbe', 0, 196, 0));
    wardParts.push(part(new THREE.BoxGeometry(34, 20, 34), '#d4c8aa', 0, 212, 0));
    wardParts.push(part(new THREE.CylinderGeometry(18, 22, 8, 4, 1), '#a89c84', 0, 224, 0));
    wardParts.push(part(new THREE.OctahedronGeometry(15, 0), '#f2fbff', 0, 238, 0, 0.2, 0.6, 0.1));
    wardParts.push(part(new THREE.BoxGeometry(26, 62, 6), '#b9ad90', 0, 104, 15));
    wardParts.push(part(new THREE.BoxGeometry(16, 38, 3), '#ffe08a', 0, 104, 18.2));
    wardParts.push(part(new THREE.BoxGeometry(48, 8, 48), MOSS_B, -4, 22, 4));
    wardParts.push(part(new THREE.DodecahedronGeometry(10, 0), '#b8ad96', -30, 8, 12, 0.3, 0.7, 0.2));
    wardParts.push(part(new THREE.DodecahedronGeometry(10, 0), '#b8ad96', 30, 8, 12, 0.2, 1.1, 0.3));
    wardParts.push(part(new THREE.BoxGeometry(8, 44, 4), MOSS_C, 14, 130, 14));
    const wardGeo = mergeParts(wardParts, 'stone');
    s3d.wardMesh = makeInst(wardGeo, lambertVC, 32, 0);
    s3d.wardMesh.castShadow = true;
    s3d.wardMesh.receiveShadow = true;

    // slash arc
    const arcGeo = new THREE.RingGeometry(0.72, 1.0, 20, 1, -0.6, 1.2);
    arcGeo.rotateX(-Math.PI / 2);
    s3d.arcMesh = makeInst(arcGeo, additiveMat(), 24, 11);

    // arrow shafts for bow shots (local +X along the flight direction).
    const arrowParts = [
      part(new THREE.CylinderGeometry(1.15, 1.15, 48, 4, 1), '#ecd8ae', 0, 0, 0, 0, 0, -Math.PI / 2),
      part(new THREE.ConeGeometry(2.5, 14, 4, 1), '#fff6d0', 30, 0, 0, 0, 0, -Math.PI / 2),
      part(new THREE.BoxGeometry(10, 1.5, 3.6), '#e7bf72', -22, 0, 0, 0, 0, 0.55),
      part(new THREE.BoxGeometry(10, 1.5, 3.6), '#d9b063', -22, 0, 0, 0, 0, -0.55)
    ];
    const arrowGeo = mergeParts(arrowParts, 'metal');
    s3d.arrowMesh = makeInst(arrowGeo, s3d._atlasMat || new THREE.MeshLambertMaterial({ vertexColors: true }), 90, 11);
    s3d.arrowMesh.castShadow = false;

    // camera-facing soft halos (spell orbs, impacts, fires, portal cores).
    const haloGeo = new THREE.PlaneGeometry(1, 1);
    s3d.haloMesh = makeInst(haloGeo, additiveMat({ map: glowTex }), s3d._coarse ? 160 : 260, 8);

    // 3D particle pool: additive billboarded sparks/embers and opaque debris
    // chunks. Fixed capacity so bursts never allocate per frame.
    const sparkCap = s3d._coarse ? 280 : 440;
    const debrisCap = s3d._coarse ? 70 : 110;
    s3d.fxSparkMesh = makeInst(new THREE.PlaneGeometry(1, 1), additiveMat({ map: glowTex }), sparkCap, 9);
    s3d.fxSparkMesh.count = 0;
    const debrisMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    s3d.fxDebrisMesh = makeInst(new THREE.IcosahedronGeometry(1, 0), debrisMat, debrisCap, 3);
    s3d.fxDebrisMesh.castShadow = false;
    s3d.fxDebrisMesh.count = 0;
    s3d._fxParts = [];
    for (let i = 0; i < sparkCap; i++) {
      s3d._fxParts.push({
        active: false, kind: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, size: 3, r: 1, g: 1, b: 1,
        gravity: 0, drag: 0, rot: 0, spin: 0
      });
    }
    s3d._fxCursor = 0;
    s3d._fxDebrisCap = debrisCap;

    // Camera-facing smoke puffs (normal blending, soft alpha texture) for
    // campfires, braziers and smash dust. Fixed pool; puffs drift upward,
    // swell and shrink away near the end of life.
    const smokeCap = s3d._coarse ? 90 : 150;
    s3d.smokeMesh = makeInst(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      map: smokeTex, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide
    }), smokeCap, 7);
    s3d.smokeMesh.count = 0;
    s3d._smokeParts = [];
    for (let i = 0; i < smokeCap; i++) {
      s3d._smokeParts.push({
        active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
        age: 0, life: 1, size: 20, r: 0.62, g: 0.6, b: 0.56
      });
    }
    s3d._smokeCursor = 0;

    // Tumbling wooden planks/staves shattering out of smashed barrels and
    // crates. Fixed pool of opaque boxes with gravity, bounce and spin.
    const shatterCap = s3d._coarse ? 70 : 120;
    const shatterMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    s3d.shatterMesh = makeInst(new THREE.BoxGeometry(1, 1, 1), shatterMat, shatterCap, 3);
    s3d.shatterMesh.castShadow = false;
    s3d.shatterMesh.count = 0;
    s3d._shatterParts = [];
    for (let i = 0; i < shatterCap; i++) {
      s3d._shatterParts.push({
        active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0,
        vrx: 0, vry: 0, vrz: 0, sx: 1, sy: 1, sz: 1, age: 0, life: 1,
        r: 1, g: 1, b: 1, bounced: 0, ground: 0
      });
    }
    s3d._shatterCursor = 0;

    // meteor rock (opaque, not additive)
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x8a7a62 });
    s3d.meteorMesh = makeInst(new THREE.IcosahedronGeometry(1, 1), rockMat, 8, 0);
    s3d.meteorMesh.castShadow = false;

    // projectile orbs
    s3d.projMesh = makeInst(new THREE.IcosahedronGeometry(1, 1), additiveMat(), 200, 11);

    // lightning lines (dynamic BufferGeometry)
    const MAX_LINE_SEG = 1024;
    const lineGeo = new THREE.BufferGeometry();
    const linePos = new Float32Array(MAX_LINE_SEG * 6);
    const lineCol = new Float32Array(MAX_LINE_SEG * 6);
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3).setUsage(THREE.DynamicDrawUsage));
    lineGeo.setAttribute('color', new THREE.BufferAttribute(lineCol, 3).setUsage(THREE.DynamicDrawUsage));
    lineGeo.setDrawRange(0, 0);
    const lineMat = new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false
    });
    s3d.lightningLines = new THREE.LineSegments(lineGeo, lineMat);
    s3d.lightningLines.frustumCulled = false;
    s3d.lightningLines.renderOrder = 12;
    s3d.fxGroup.add(s3d.lightningLines);
    s3d._linePos = linePos;
    s3d._lineCol = lineCol;
    s3d._lineCap = MAX_LINE_SEG;
    s3d._segN = 0;

    // flames (additive, vertex colored cones)
    const flameGeo = mergeParts([
      part(new THREE.ConeGeometry(13, 86, 6, 1), '#ff7a1c', 0, 43, 0),
      part(new THREE.ConeGeometry(7, 62, 5, 1), '#ffe36a', 0, 36, 0)
    ]);
    s3d.flameMesh = makeInst(flameGeo, additiveMat({ vertexColors: true }), 700, 9);

    // ---- home-grown FX GLB models (tools/blender/rs_fx_models.py) ----------
    // Additive FX pieces swap to vertex-coloured glow geometry (no texture map);
    // opaque pieces (arrow, meteor, debris) keep the tuned GLB atlas material.
    // The hand-built stand-ins keep rendering while a model loads or if it fails.
    s3d._fxGlb = {};
    const fxAddVC = additiveMat({ vertexColors: true });
    // Camera-facing impact burst cards (12-ray starburst with a shock ring):
    // slash fronts, spell impacts, crit flashes and lightning strikes.
    s3d.burstMesh = makeInst(new THREE.PlaneGeometry(1, 1), additiveMat({ map: glowTex }), s3d._coarse ? 40 : 64, 9);
    s3d.burstMesh.count = 0;
    // Ambient dust motes / fireflies drifting over the terrain (billboards).
    s3d.moteMesh = makeInst(new THREE.PlaneGeometry(1, 1), additiveMat({ map: glowTex }), s3d._coarse ? 30 : 48, 6);
    s3d.moteMesh.count = 0;
    s3d._moteParts = [];
    for (let mi = 0; mi < s3d.moteMesh.instanceMatrix.count; mi++) {
      s3d._moteParts.push({
        active: false, x: 0, z: 0, alt: 0, vx: 0, vy: 0, bobAmp: 0, bobSpeed: 0, phase: 0,
        twSpeed: 0, rot: 0, spin: 0, size: 1, life: 1, age: 0, fadeIn: 0.8, r: 1, g: 1, b: 1
      });
    }
    s3d._moteSeen = false;
    if (RS.ModelLibrary && RS.ModelLibrary.available) {
      const loadFxGlb = function (id, mesh, additive, shadow) {
        RS.ModelLibrary.load(id, function (rec) {
          if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) return;
          const oldGeo = mesh.geometry;
          const oldMat = mesh.material;
          mesh.geometry = rec.geometry;
          if (additive) {
            mesh.material = fxAddVC;
          } else {
            const mats = RS.ModelLibrary.materialsFor(rec);
            if (!mats || !mats.length) return;
            mesh.material = mats.length === 1 ? mats[0] : mats;
          }
          if (oldGeo && oldGeo !== rec.geometry) oldGeo.dispose();
          if (oldMat && oldMat !== s3d._atlasMat && oldMat !== fxAddVC && oldMat !== mesh.material) oldMat.dispose();
          s3d._fxGlb[id] = true;
          mesh.castShadow = !!shadow;
        });
      };
      loadFxGlb('fx/slash', s3d.arcMesh, true, false);
      loadFxGlb('fx/comet', s3d.projMesh, true, false);
      loadFxGlb('fx/arrow', s3d.arrowMesh, false, false);
      loadFxGlb('fx/spark', s3d.fxSparkMesh, true, false);
      loadFxGlb('fx/glint', s3d.glintMesh, true, false);
      loadFxGlb('fx/flame', s3d.flameMesh, true, false);
      loadFxGlb('fx/meteor', s3d.meteorMesh, false, false);
      loadFxGlb('fx/debris', s3d.fxDebrisMesh, false, false);
      loadFxGlb('fx/burst', s3d.burstMesh, true, false);
      loadFxGlb('fx/mote', s3d.moteMesh, true, false);
    }
  }

  // ================================================= dynamic meshes
  function makeDynMesh(s3d, geo, mat, cap, opts) {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    if (opts && opts.castShadow) m.castShadow = true;
    if (opts && opts.receiveShadow) m.receiveShadow = true;
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    m.count = 0;
    s3d.dynGroup.add(m);
    return m;
  }

  // ---- loot silhouettes (home-grown item models on drop piles) -----------
  // Model scale multipliers applied on top of the drop pile scale so each
  // item kind reads as a crisp silhouette on the pile.
  const LOOT_ITEM_SCALE = {
    'fx/item_coins': 1.3, 'fx/item_gem': 1.45, 'fx/item_potion': 1.25, 'fx/item_rune': 1.2,
    'fx/item_scroll': 1.05, 'fx/item_sword': 0.9, 'fx/item_scimitar': 0.9, 'fx/item_axe': 0.9,
    'fx/item_mace': 0.9, 'fx/item_staff': 0.8, 'fx/item_wand': 1.0, 'fx/item_orb': 1.2,
    'fx/item_tome': 1.08, 'fx/item_bow': 0.95, 'fx/item_shield': 1.05, 'fx/item_helm': 1.1,
    'fx/item_cuirass': 1.08, 'fx/item_greaves': 1.1, 'fx/item_boots': 1.2, 'fx/item_gloves': 1.1,
    'fx/item_ring': 1.55, 'fx/item_amulet': 1.4, 'fx/item_cape': 1.0, 'fx/item_ingot': 1.2,
    'fx/item_logs': 1.0, 'fx/item_herb': 1.02, 'fx/item_fish': 1.2, 'fx/item_key': 1.25,
    'fx/item_arrows': 0.8, 'fx/item_ore': 1.0
  };

  function lootItemModelKey(def, id) {
    if (def) {
      const icon = def.icon || '';
      const slot = def.slot || '';
      const cat = def.cat || '';
      switch (icon) {
        case 'coin': return 'fx/item_coins';
        case 'key': return 'fx/item_key';
        case 'gem': case 'rare_core': case 'void_core': case 'soul_gem': return 'fx/item_gem';
        case 'logs': return 'fx/item_logs';
        case 'herb': return 'fx/item_herb';
        case 'fish': return 'fx/item_fish';
        case 'ingot': case 'scrap_metal': case 'alloy_plate': return 'fx/item_ingot';
        case 'ore': return 'fx/item_ore';
        case 'wiring': case 'circuit': return 'fx/item_scroll';
        case 'coolant': case 'ether': case 'biogel': return 'fx/item_potion';
        case 'bandage': return 'fx/item_scroll';
        case 'medkit': case 'stim': case 'mana_potion': case 'greater_mana': return 'fx/item_potion';
        case 'rune_fire': case 'rune_frost': case 'rune_storm': case 'rune_void': return 'fx/item_rune';
        case 'wand': case 'wand_glacial': return 'fx/item_wand';
        case 'orb': return 'fx/item_orb';
        case 'staff': case 'staff_inferno': case 'staff_void': return 'fx/item_staff';
        case 'tome': return 'fx/item_tome';
        case 'sword': return 'fx/item_sword';
        case 'scimitar': return 'fx/item_scimitar';
        case 'axe': return 'fx/item_axe';
        case 'mace': return 'fx/item_mace';
        case 'shortbow': case 'longbow': case 'stormbow': return 'fx/item_bow';
        case 'arrow': return 'fx/item_arrows';
        case 'helm': case 'hood': return 'fx/item_helm';
        case 'plates': case 'robe': case 'vest': case 'exo': case 'rig': case 'titan': return 'fx/item_cuirass';
        case 'legs': return 'fx/item_greaves';
        case 'boots': return 'fx/item_boots';
        case 'gloves': return 'fx/item_gloves';
        case 'ring': return 'fx/item_ring';
        case 'amulet': return 'fx/item_amulet';
        case 'cape': return 'fx/item_cape';
        case 'shield': return 'fx/item_shield';
      }
      if (slot === 'head') return 'fx/item_helm';
      if (slot === 'body') return 'fx/item_cuirass';
      if (slot === 'legs') return 'fx/item_greaves';
      if (slot === 'boots') return 'fx/item_boots';
      if (slot === 'gloves') return 'fx/item_gloves';
      if (slot === 'ring') return 'fx/item_ring';
      if (slot === 'neck') return 'fx/item_amulet';
      if (slot === 'cape') return 'fx/item_cape';
      if (slot === 'shield') return 'fx/item_shield';
      if (cat === 'weapon') return 'fx/item_sword';
      if (cat === 'armor') return 'fx/item_cuirass';
      if (cat === 'ammo') return 'fx/item_arrows';
      if (cat === 'consumable') return 'fx/item_potion';
      return 'fx/item_scroll';
    }
    const low = (id || '').toLowerCase();
    if (low.indexOf('coin') >= 0) return 'fx/item_coins';
    if (low.indexOf('gem') >= 0 || low.indexOf('core') >= 0) return 'fx/item_gem';
    if (low.indexOf('key') >= 0) return 'fx/item_key';
    if (low.indexOf('rune') >= 0) return 'fx/item_rune';
    if (low.indexOf('fish') >= 0) return 'fx/item_fish';
    if (low.indexOf('herb') >= 0) return 'fx/item_herb';
    if (low.indexOf('log') >= 0 || low.indexOf('wood') >= 0) return 'fx/item_logs';
    if (low.indexOf('ore') >= 0) return 'fx/item_ore';
    if (low.indexOf('potion') >= 0 || low.indexOf('ether') >= 0) return 'fx/item_potion';
    return 'fx/item_scroll';
  }

  function lootItemRarityRank(def) {
    if (!def || !def.rarity) return 0;
    const order = RS.RARITY_ORDER || ['common', 'uncommon', 'rare', 'epic', 'legendary'];
    const r = order.indexOf(def.rarity);
    return r < 0 ? 0 : r;
  }

  // Distinct silhouette models for a drop pile (up to 5, deduped by model and
  // sorted by rarity then value so the best loot reads first). Cached on the
  // container and invalidated whenever the item list length changes.
  function dropSilhouettes(con) {
    const items = con.items || [];
    const n = items.length;
    if (!n) return null;
    let sig = n + ':' + (items[0] && items[0].id) + ':' + (items[n - 1] && items[n - 1].id);
    if (con._sil && con._silSig === sig) return con._sil;
    const out = [];
    const seen = {};
    for (let k = 0; k < n; k++) {
      const it = items[k];
      if (!it || !it.id) continue;
      const def = RS.ITEMS ? RS.ITEMS[it.id] : null;
      const key = lootItemModelKey(def, it.id);
      if (seen[key]) continue;
      seen[key] = true;
      out.push({ key: key, rank: lootItemRarityRank(def), value: (def && def.value) || 0, id: it.id });
    }
    out.sort(function (a, b) {
      if (b.rank !== a.rank) return b.rank - a.rank;
      if (b.value !== a.value) return b.value - a.value;
      return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
    });
    if (out.length > 5) out.length = 5;
    con._sil = out;
    con._silSig = sig;
    return out;
  }

  // Lazily create an instanced mesh for one loot silhouette model. Returns the
  // mesh once loaded, or null while the GLB is loading/failed.
  function ensureLootItemMesh(s3d, key) {
    if (!s3d.lootItems) return null;
    const mesh = s3d.lootItems[key];
    if (mesh) return mesh;
    if (s3d.lootItemState[key]) return null;
    if (!RS.ModelLibrary || !RS.ModelLibrary.available) return null;
    s3d.lootItemState[key] = 'loading';
    RS.ModelLibrary.load(key, function (rec) {
      if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) {
        s3d.lootItemState[key] = 'error';
        return;
      }
      if (s3d.lootItems[key]) return;
      const mats = RS.ModelLibrary.materialsFor(rec);
      if (!mats || !mats.length) {
        s3d.lootItemState[key] = 'error';
        return;
      }
      const m = makeDynMesh(s3d, rec.geometry, mats.length === 1 ? mats[0] : mats, s3d._coarse ? 36 : 64, { castShadow: true });
      s3d.lootItems[key] = m;
      s3d.lootItemState[key] = 'ready';
    });
    return null;
  }

  function initDynamicMeshes(s3d) {
    const lambertVC = s3d._atlasMat || new THREE.MeshLambertMaterial({ vertexColors: true });
    s3d.lambertVC = lambertVC;
    s3d.dyn = {
      chestBase: makeDynMesh(s3d, CON_GEO.chestBase, lambertVC, 400, { castShadow: true }),
      chestLid: makeDynMesh(s3d, CON_GEO.chestLid, lambertVC, 400, { castShadow: true }),
      chestChain: makeDynMesh(s3d, CON_GEO.chestChain, lambertVC, 120, { castShadow: false }),
      chestIron: makeDynMesh(s3d, CON_GEO.chestBase, lambertVC, 200, { castShadow: true }),
      chestLegendary: makeDynMesh(s3d, CON_GEO.chestBase, lambertVC, 120, { castShadow: true }),
      barrel: makeDynMesh(s3d, CON_GEO.barrel, lambertVC, 240, { castShadow: true }),
      cratebox: makeDynMesh(s3d, CON_GEO.cratebox, lambertVC, 180, { castShadow: true }),
      drop: makeDynMesh(s3d, CON_GEO.drop, lambertVC, 600, { castShadow: true }),
      wreckBase: makeDynMesh(s3d, CON_GEO.shrineBase, lambertVC, 80, { castShadow: true }),
      wreckCrystal: makeDynMesh(s3d, CON_GEO.shrineCrystal, lambertVC, 80, { castShadow: false }),
      keycacheBase: makeDynMesh(s3d, CON_GEO.keycacheBase, lambertVC, 60, { castShadow: true }),
      keycacheLid: makeDynMesh(s3d, CON_GEO.keycacheLid, lambertVC, 60, { castShadow: true }),
      keyEmblem: makeDynMesh(s3d, CON_GEO.keyEmblem, lambertVC, 60, { castShadow: false }),
      journalBase: makeDynMesh(s3d, CON_GEO.journalBase, lambertVC, 50, { castShadow: true }),
      journalBook: makeDynMesh(s3d, CON_GEO.journalBook, lambertVC, 50, { castShadow: false }),
      portal: makeDynMesh(s3d, CON_GEO.portal, lambertVC, 24, { castShadow: true }),
      trapPlate: makeDynMesh(s3d, TRAP_GEO.plate, lambertVC, 32, { castShadow: false }),
      trapSpikes: makeDynMesh(s3d, TRAP_GEO.spikes, lambertVC, 32, { castShadow: false }),
      nodes: {
        ore: makeDynMesh(s3d, NODE_GEO.ore, lambertVC, 140, { castShadow: true }),
        ore_mithril: makeDynMesh(s3d, NODE_GEO.ore, lambertVC, 96, { castShadow: true }),
        ore_runite: makeDynMesh(s3d, NODE_GEO.ore, lambertVC, 96, { castShadow: true }),
        scrap: makeDynMesh(s3d, NODE_GEO.scrap, lambertVC, 140, { castShadow: true }),
        wood: makeDynMesh(s3d, NODE_GEO.wood, lambertVC, 140, { castShadow: true }),
        wood_willow: makeDynMesh(s3d, NODE_GEO.wood, lambertVC, 96, { castShadow: true }),
        wood_yew: makeDynMesh(s3d, NODE_GEO.wood, lambertVC, 96, { castShadow: true }),
        wood_magic: makeDynMesh(s3d, NODE_GEO.wood, lambertVC, 64, { castShadow: true }),
        herb: makeDynMesh(s3d, NODE_GEO.herb, lambertVC, 140, { castShadow: true }),
        fish: makeDynMesh(s3d, NODE_GEO.fish, lambertVC, 140, { castShadow: true })
      }
    };

    // The player rig (GLB hero, or the hand-built fallback while it loads) is
    // built lazily on first raid render (see _ensurePlayerRig) so title mode
    // never builds it.
    s3d.playerRig = null;

    s3d.enemyRigs = {};
    s3d.enemyGlbs = {};
    s3d.lootItems = {};
    s3d.lootItemState = {};
    s3d._projOut = { x: 0, y: 0, ok: false };
    s3d._pOut = { x: 0, y: 0, ok: false, headY: 0, feetY: 0 };
    s3d._eOut = { x: 0, y: 0, ok: false, headY: 0, feetY: 0, w: 44 };
    s3d._cOut = { x: 0, y: 0, ok: false, topY: 0, feetY: 0 };

    // Load the home-grown container models (chests, lockers, crates, barrels,
    // key stash, journal lectern, crystal shrine + lid/overlay pieces) and swap
    // each model into its dynamic InstancedMesh once settled. The hand-built
    // CON_GEO stays as the fallback while loading or if a model fails; the
    // authored origins keep hinges, overlays and floating pieces aligned with
    // the `_updateContainers` transforms.
    if (RS.ModelLibrary && RS.ModelLibrary.available) {
      // Warm the home-grown hero GLB so the rig swaps in as soon as it settles.
      RS.ModelLibrary.load(HERO_MODEL_ID);
      for (const wk in WEAPON_GLB_IDS) RS.ModelLibrary.load(WEAPON_GLB_IDS[wk]);
      s3d._containerGlbReady = {};
      for (const key in CONTAINER_MODEL_IDS) {
        const mesh = s3d.dyn[key];
        if (!mesh) continue;
        RS.ModelLibrary.load(CONTAINER_MODEL_IDS[key], function (rec) {
          if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) return;
          const mats = RS.ModelLibrary.materialsFor(rec);
          if (!mats || !mats.length) return;
          const oldGeo = mesh.geometry;
          mesh.geometry = rec.geometry;
          mesh.material = mats.length === 1 ? mats[0] : mats;
          s3d._containerGlbReady[key] = true;
          if (oldGeo && oldGeo !== rec.geometry && CON_GEO[key] === oldGeo) {
            CON_GEO[key] = null;
            oldGeo.dispose();
          }
        });
      }

      // Swap home-grown extraction portal arch and waystone shrine monolith into
      // the instanced archMesh and wardMesh once their GLBs settle.
      if (s3d.archMesh) {
        RS.ModelLibrary.load('props/portal_extract', function (rec) {
          if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) return;
          const mats = RS.ModelLibrary.materialsFor(rec);
          if (!mats || !mats.length) return;
          const oldGeo = s3d.archMesh.geometry;
          s3d.archMesh.geometry = rec.geometry;
          s3d.archMesh.material = mats.length === 1 ? mats[0] : mats;
          if (oldGeo && oldGeo !== rec.geometry) oldGeo.dispose();
        });
      }
      if (s3d.wardMesh) {
        RS.ModelLibrary.load('props/waystone_shrine', function (rec) {
          if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) return;
          const mats = RS.ModelLibrary.materialsFor(rec);
          if (!mats || !mats.length) return;
          const oldGeo = s3d.wardMesh.geometry;
          s3d.wardMesh.geometry = rec.geometry;
          s3d.wardMesh.material = mats.length === 1 ? mats[0] : mats;
          if (oldGeo && oldGeo !== rec.geometry) oldGeo.dispose();
        });
      }

      // Home-grown loot pile mound (fx/loot_pile) swapped into dyn.drop.
      const pileMesh = s3d.dyn.drop;
      if (pileMesh) {
        RS.ModelLibrary.load('fx/loot_pile', function (rec) {
          if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) return;
          const mats = RS.ModelLibrary.materialsFor(rec);
          if (!mats || !mats.length) return;
          const oldGeo = pileMesh.geometry;
          pileMesh.geometry = rec.geometry;
          pileMesh.material = mats.length === 1 ? mats[0] : mats;
          if (oldGeo && oldGeo !== rec.geometry && CON_GEO.drop === oldGeo) {
            CON_GEO.drop = null;
            oldGeo.dispose();
          }
        });
      }

      // Home-grown gathering-node models (dedicated Blender nature veins, trees,
      // herb patches and fishing spots) swapped into dyn.nodes.
      const nodeModelIds = {
        ore: 'nature/ore_iron',
        ore_mithril: 'nature/ore_mithril',
        ore_runite: 'nature/ore_runite',
        scrap: 'fx/node_scrap',
        wood: 'fx/node_wood',
        wood_willow: 'nature/tree_willow',
        wood_yew: 'nature/tree_yew',
        wood_magic: 'nature/tree_magic',
        herb: 'nature/herb_patch',
        fish: 'nature/fishing_spot'
      };
      const nodeTypes = Object.keys(nodeModelIds);
      for (let ni = 0; ni < nodeTypes.length; ni++) {
        const nodeType = nodeTypes[ni];
        const nodeMesh = s3d.dyn.nodes[nodeType];
        if (!nodeMesh) continue;
        RS.ModelLibrary.load(nodeModelIds[nodeType], function (rec) {
          if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) return;
          const mats = RS.ModelLibrary.materialsFor(rec);
          if (!mats || !mats.length) return;
          const oldGeo = nodeMesh.geometry;
          nodeMesh.geometry = rec.geometry;
          nodeMesh.material = mats.length === 1 ? mats[0] : mats;
          if (oldGeo && oldGeo !== rec.geometry && NODE_GEO[nodeType] === oldGeo) {
            NODE_GEO[nodeType] = null;
            oldGeo.dispose();
          }
        });
      }

      // Home-grown dungeon floor traps (dungeons/trap_plate + trap_spikes)
      // swapped into the dyn trap InstancedMeshes once settled. The hand-built
      // TRAP_GEO stays as the fallback while loading or if a model fails; the
      // authored origins match the `_updateTraps` transforms.
      const trapModels = { trapPlate: 'dungeons/trap_plate', trapSpikes: 'dungeons/trap_spikes' };
      for (const trapKey in trapModels) {
        const trapMesh = s3d.dyn[trapKey];
        if (!trapMesh) continue;
        RS.ModelLibrary.load(trapModels[trapKey], function (rec) {
          if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) return;
          const mats = RS.ModelLibrary.materialsFor(rec);
          if (!mats || !mats.length) return;
          const oldGeo = trapMesh.geometry;
          trapMesh.geometry = rec.geometry;
          trapMesh.material = mats.length === 1 ? mats[0] : mats;
          if (oldGeo && oldGeo !== rec.geometry) {
            const geoKey = trapKey === 'trapPlate' ? 'plate' : 'spikes';
            if (TRAP_GEO[geoKey] === oldGeo) TRAP_GEO[geoKey] = null;
            oldGeo.dispose();
          }
        });
      }
    }
  }

  // ------------------------------------------------------------ enemy rig helpers
  function enemyHeavyKind(kind) {
    return kind === 'golem' || kind === 'lich' ||
      kind === 'goblin_warlord' || kind === 'elder_treant' || kind === 'wolf_matriarch' ||
      kind === 'dread_archon' || kind === 'obsidian_behemoth' || kind === 'abyssal_sovereign';
  }

  function composeTRS(target, px, py, pz, rx, ry, rz, sx, sy, sz) {
    _emE.set(rx || 0, ry || 0, rz || 0, 'YXZ');
    _emQ.setFromEuler(_emE);
    _emV.set(px || 0, py || 0, pz || 0);
    _emS.set(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz);
    target.compose(_emV, _emQ, _emS);
    return target;
  }

  function makeEnemyPartMesh(s3d, geo, cap) {
    const mesh = new THREE.InstancedMesh(geo, s3d.lambertVC, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    mesh.count = 0;
    s3d.dynGroup.add(mesh);
    return mesh;
  }

  function ensureEnemyRig(s3d, kind) {
    let entry = s3d.enemyRigs[kind];
    if (entry) return entry;
    const rig = ENEMY_RIGS[kind] || ENEMY_RIGS.golem;
    const info = ENEMY_INFO[kind] || ENEMY_INFO.golem;
    const cap = info.cap || 80;
    const parts = {};
    for (const key in rig.parts) {
      if (rig.parts[key]) parts[key] = makeEnemyPartMesh(s3d, rig.parts[key], cap);
    }
    const legMeshes = [];
    if (rig.legs) {
      for (let i = 0; i < rig.legs.length; i++) legMeshes.push(makeEnemyPartMesh(s3d, rig.legs[i].geo, cap));
    }
    const rankMesh = rig.rank ? makeEnemyPartMesh(s3d, rig.rank, cap) : null;
    entry = { rig: rig, cap: cap, parts: parts, legMeshes: legMeshes, rankMesh: rankMesh, n: 0, rankN: 0 };
    s3d.enemyRigs[kind] = entry;
    return entry;
  }

  // ------------------------------------------------------------ GLB enemy rigs
  // Home-grown rigged enemy models (tools/blender/rs_enemy_models.py) replace
  // the hand-built instanced enemy rigs once their `.glb` settles. Each kind
  // loads lazily on first encounter; rig instances are cloned with
  // RS.ModelLibrary.createRig and pooled per kind, bound to a visible enemy by
  // object identity and released back to the pool when the enemy leaves the
  // view (or is removed). Rigs are driven purely from combat.js enemy fields:
  // alertAnimT (Alert hop), windup/windupT (Slam raise over the telegraph),
  // attackAnimT + attackAnimKind (Attack / Cast / Slam), hitAnimT (Hit
  // flinch), deadT (Death collapse), and the gait clock (Idle/Walk blend).
  const ENEMY_GLB_KINDS = [
    'skeleton', 'zombie', 'goblin', 'spider', 'raider', 'wraith', 'cultist',
    'golem', 'lich', 'goblin_warlord', 'elder_treant', 'wolf_matriarch',
    'dread_archon', 'obsidian_behemoth', 'abyssal_sovereign'
  ];
  const ENEMY_GLB_MAX = {
    lich: 8, goblin_warlord: 8, elder_treant: 8, wolf_matriarch: 8,
    dread_archon: 4, obsidian_behemoth: 4, abyssal_sovereign: 4
  };
  const ENEMY_GLB_DEFAULT_MAX = 48;

  function enemyGlbId(kind) {
    return ENEMY_GLB_KINDS.indexOf(kind) >= 0 ? 'enemies/' + kind : null;
  }

  function ensureEnemyGlbPool(s3d, kind) {
    let pool = s3d.enemyGlbs[kind];
    if (pool) return pool;
    const id = enemyGlbId(kind);
    pool = s3d.enemyGlbs[kind] = {
      kind: kind,
      id: id,
      ready: false,
      loading: false,
      rigs: [],
      free: [],
      bound: new Map(),
      footY: 0,
      hScale: 1,
      max: ENEMY_GLB_MAX[kind] || ENEMY_GLB_DEFAULT_MAX
    };
    if (id && RS.ModelLibrary && RS.ModelLibrary.available) {
      pool.loading = true;
      RS.ModelLibrary.load(id, function (rec) {
        pool.loading = false;
        if (!rec || rec.status !== 'ready' || rec.kind !== 'rigged' || !rec.scene) return;
        pool.ready = true;
        const info = ENEMY_INFO[kind] || ENEMY_INFO.golem;
        const b = rec.bounds;
        pool.footY = (b && b.min && isFinite(b.min.y)) ? b.min.y : 0;
        const height = (b && b.max && b.min && isFinite(b.max.y - b.min.y)) ? (b.max.y - b.min.y) : 0;
        // Normalize the authored model height to ENEMY_INFO.h so the rig keeps
        // the gameplay footprint and health plates / nameplates sit right above
        // the crown (rank scaling multiplies this per-enemy scale).
        pool.hScale = (height > 0.01 && info.h > 0) ? info.h / height : 1;
      });
    }
    return pool;
  }

  function enemyCloneMaterial(src, matMap, mats) {
    if (!src) return null;
    const key = src.name || src.uuid;
    let m = matMap[key];
    if (m) return m;
    m = src.clone();
    m.metalness = 0;
    m.roughness = m.roughnessMap ? 0.9 : Math.max(0.78, Math.min(1.0, m.roughness || 1));
    m.envMap = null;
    matMap[key] = m;
    mats.push(m);
    return m;
  }

  function createEnemyGlbRig(s3d, pool) {
    if (!RS.ModelLibrary || !RS.ModelLibrary.available) return null;
    const base = RS.ModelLibrary.createRig(pool.id);
    if (!base || !base.root) return null;
    const root = base.root;
    root.visible = false;
    root.frustumCulled = false;
    s3d.dynGroup.add(root);

    const matMap = {};
    const mats = [];
    const skinned = [];
    let skeleton = null;
    root.traverse(function (obj) {
      if (obj.isSkinnedMesh) skinned.push(obj);
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = false;
        if (obj.isSkinnedMesh) obj.frustumCulled = false;
        const src = obj.material;
        if (Array.isArray(src)) {
          obj.material = src.map(function (m) { return enemyCloneMaterial(m, matMap, mats); });
        } else if (src) {
          obj.material = enemyCloneMaterial(src, matMap, mats);
        }
      }
    });
    // Share one skeleton across every skinned mesh so each rig uploads a single
    // bone texture per frame (SkeletonUtils.clone builds one per mesh).
    if (skinned.length) {
      skeleton = skinned[0].skeleton;
      for (let i = 1; i < skinned.length; i++) {
        skinned[i].skeleton = skeleton;
        skinned[i].bindMatrix.copy(skinned[0].bindMatrix);
        skinned[i].bindMatrixInverse.copy(skinned[0].bindMatrixInverse);
      }
    }

    // Every clip starts at weight 0; _updateEnemyGlb sets clip times and
    // weights each frame and calls mixer.update(0) to pose the bones.
    const actions = base.actions;
    const clipDur = {};
    for (const name in actions) {
      const act = actions[name];
      const looping = name === 'Idle' || name === 'Walk';
      act.reset();
      act.setLoop(looping ? THREE.LoopRepeat : THREE.LoopOnce, looping ? Infinity : 1);
      act.clampWhenFinished = !looping;
      act.play();
      act.setEffectiveWeight(0);
      const clip = act.getClip();
      clipDur[name] = clip && clip.duration ? clip.duration : 1;
    }

    return {
      root: root,
      mixer: base.mixer,
      actions: actions,
      clipDur: clipDur,
      mats: mats,
      matMap: matMap,
      bodyMat: matMap.EnemyBody || mats[0] || null,
      trimMat: matMap.EnemyTrim || null,
      skeleton: skeleton,
      _used: false
    };
  }

  Scene3D.prototype._acquireEnemyGlbRig = function (pool, e) {
    let rig = pool.bound.get(e);
    if (rig) { rig._used = true; return rig; }
    rig = pool.free.pop();
    if (!rig) {
      if (pool.rigs.length >= pool.max) return null;
      rig = createEnemyGlbRig(this, pool);
      if (!rig) return null;
      pool.rigs.push(rig);
    }
    pool.bound.set(e, rig);
    rig._used = true;
    rig.root.visible = true;
    return rig;
  };

  Scene3D.prototype._releaseEnemyGlbRigs = function () {
    for (const k in this.enemyGlbs) {
      const pool = this.enemyGlbs[k];
      if (!pool.bound.size) continue;
      pool.bound.forEach(function (rig, e) {
        if (rig._used) { rig._used = false; return; }
        pool.bound.delete(e);
        rig.root.visible = false;
        pool.free.push(rig);
      });
    }
  };

  Scene3D.prototype._hideEnemyGlbs = function () {
    if (!this.enemyGlbs) return;
    for (const k in this.enemyGlbs) {
      const pool = this.enemyGlbs[k];
      pool.bound.forEach(function (rig) {
        rig.root.visible = false;
      });
      pool.bound.clear();
      pool.free = pool.rigs.slice();
    }
  };

  // ================================================= GLB model library
  // Cached `.glb` models for the 3D scene. Home-grown game art lives in
  // assets/models/ — nature, building/ruin/bridge/town-wall, prop/container/
  // entrance and rigged hero models are authored from scratch by the headless
  // Blender generators (tools/blender/rs_nature_models.py,
  // rs_building_models.py, rs_prop_models.py, rs_hero_models.py), and the 12
  // rigged enemies (including elites and bosses) by rs_enemy_models.py.
  // Staged CC0 characters are processed by tools/blender/rs_asset_pipeline.py
  // (config tools/blender/assets.json).
  //
  // Every model loads once (fetch -> THREE.GLTFLoader.parse) and is cached:
  //  - static models merge their meshes into one BufferGeometry (positions,
  //    normals and UVs baked in model space, material groups preserved) so
  //    prop chunks can place them many times through InstancedMesh;
  //  - rigged models keep their skinned hierarchy and animation clips so actors
  //    can be cloned with THREE.SkeletonUtils.clone() + THREE.AnimationMixer.
  //
  // GLB materials are tuned for the bright sunlit scene: metalness drops to 0
  // (glTF defaults to 1, which renders flat-colour assets black without an env
  // map), roughness is matte, base-colour maps stay sRGB, and identical pack
  // textures/materials are deduped by content fingerprint so shared atlases
  // upload once.
  const MODEL_BASE = 'assets/models/';
  const MODEL_ASSETS = {
    'nature/tree_pine': 'nature/tree_pine.glb',
    'nature/tree_pine2': 'nature/tree_pine2.glb',
    'nature/tree_oak': 'nature/tree_oak.glb',
    'nature/tree_willow': 'nature/tree_willow.glb',
    'nature/tree_yew': 'nature/tree_yew.glb',
    'nature/tree_magic': 'nature/tree_magic.glb',
    'nature/ore_iron': 'nature/ore_iron.glb',
    'nature/ore_mithril': 'nature/ore_mithril.glb',
    'nature/ore_runite': 'nature/ore_runite.glb',
    'nature/herb_patch': 'nature/herb_patch.glb',
    'nature/fishing_pier': 'nature/fishing_pier.glb',
    'nature/fishing_spot': 'nature/fishing_spot.glb',
    'nature/tree_dead': 'nature/tree_dead.glb',
    'nature/tree_dead_giant': 'nature/tree_dead_giant.glb',
    'nature/boulder': 'nature/boulder.glb',
    'nature/rock_small': 'nature/rock_small.glb',
    'nature/shore_rock': 'nature/shore_rock.glb',
    'nature/cliff_outcrop': 'nature/cliff_outcrop.glb',
    'nature/fallen_log': 'nature/fallen_log.glb',
    'nature/bush': 'nature/bush.glb',
    'nature/flower_bush': 'nature/flower_bush.glb',
    'nature/flower_patch': 'nature/flower_patch.glb',
    'nature/flower_sprig': 'nature/flower_sprig.glb',
    'nature/fern': 'nature/fern.glb',
    'nature/mushroom': 'nature/mushroom.glb',
    'nature/reed': 'nature/reed.glb',
    'nature/grass_tuft': 'nature/grass_tuft.glb',
    'nature/grass_clump': 'nature/grass_clump.glb',
    'buildings/cottage_thatch': 'buildings/cottage_thatch.glb',
    'buildings/cottage_slate': 'buildings/cottage_slate.glb',
    'buildings/cottage_red': 'buildings/cottage_red.glb',
    'buildings/cottage_ruined': 'buildings/cottage_ruined.glb',
    'buildings/tavern_saw': 'buildings/tavern_saw.glb',
    'buildings/tavern_fish': 'buildings/tavern_fish.glb',
    'buildings/smithy': 'buildings/smithy.glb',
    'buildings/guardhouse': 'buildings/guardhouse.glb',
    'buildings/chapel': 'buildings/chapel.glb',
    'buildings/stall_produce': 'buildings/stall_produce.glb',
    'buildings/stall_fish': 'buildings/stall_fish.glb',
    'buildings/stall_cloth': 'buildings/stall_cloth.glb',
    'buildings/stall_goods': 'buildings/stall_goods.glb',
    'buildings/town_well': 'buildings/town_well.glb',
    'buildings/town_fountain': 'buildings/town_fountain.glb',
    'buildings/lamppost': 'buildings/lamppost.glb',
    'buildings/town_bench': 'buildings/town_bench.glb',
    'buildings/watchtower': 'buildings/watchtower.glb',
    'buildings/wall_long': 'buildings/wall_long.glb',
    'buildings/wall_low': 'buildings/wall_low.glb',
    'buildings/wall_corner': 'buildings/wall_corner.glb',
    'buildings/pillar_tall': 'buildings/pillar_tall.glb',
    'buildings/pillar_short': 'buildings/pillar_short.glb',
    'buildings/ruin_arch': 'buildings/ruin_arch.glb',
    'buildings/road_arch': 'buildings/road_arch.glb',
    'buildings/lookout_ruin': 'buildings/lookout_ruin.glb',
    'buildings/bridge_river': 'buildings/bridge_river.glb',
    'buildings/footbridge': 'buildings/footbridge.glb',
    'buildings/town_wall': 'buildings/town_wall.glb',
    'buildings/town_tower_red': 'buildings/town_tower_red.glb',
    'buildings/town_tower_teal': 'buildings/town_tower_teal.glb',
    'buildings/gate_pier': 'buildings/gate_pier.glb',
    'buildings/gate_leaf': 'buildings/gate_leaf.glb',
    'buildings/gate_threshold': 'buildings/gate_threshold.glb',
    'buildings/castle_keep': 'buildings/castle_keep.glb',
    'buildings/castle_gatehouse': 'buildings/castle_gatehouse.glb',
    'buildings/lighthouse': 'buildings/lighthouse.glb',
    'buildings/harbor_warehouse': 'buildings/harbor_warehouse.glb',
    'buildings/docked_boat': 'buildings/docked_boat.glb',
    'buildings/wizard_tower': 'buildings/wizard_tower.glb',
    'buildings/abbey': 'buildings/abbey.glb',
    'buildings/harbor_pier': 'buildings/harbor_pier.glb',
    'buildings/stone_quay': 'buildings/stone_quay.glb',
    'buildings/cloister_arch': 'buildings/cloister_arch.glb',
    'buildings/library_hall': 'buildings/library_hall.glb',
    'buildings/sawmill': 'buildings/sawmill.glb',
    'buildings/stables': 'buildings/stables.glb',
    'buildings/stilt_hut': 'buildings/stilt_hut.glb',
    'buildings/drying_rack': 'buildings/drying_rack.glb',
    'buildings/minehead': 'buildings/minehead.glb',
    'buildings/smelter': 'buildings/smelter.glb',
    // Home-grown town/outdoor props, containers and dungeon entrances
    // (tools/blender/rs_prop_models.py; props/props_atlas.png +
    // props_normal.png). Authored at their placement origin (ground y=0,
    // hinge/flame anchors at the authored positions) so mergeModelScene keeps
    // the authored origin for every props/* model.
    'props/wood_fence': 'props/wood_fence.glb',
    'props/signpost': 'props/signpost.glb',
    'props/hedge': 'props/hedge.glb',
    'props/abandoned_cart': 'props/abandoned_cart.glb',
    'props/hay_bale': 'props/hay_bale.glb',
    'props/trough': 'props/trough.glb',
    'props/fishing_dock': 'props/fishing_dock.glb',
    'props/shrine': 'props/shrine.glb',
    'props/signal_fire': 'props/signal_fire.glb',
    'props/campfire': 'props/campfire.glb',
    'props/brazier': 'props/brazier.glb',
    'props/cave_mouth': 'props/cave_mouth.glb',
    'props/crypt_entrance': 'props/crypt_entrance.glb',
    'props/mine_entrance': 'props/mine_entrance.glb',
    'props/wild_ruin_tower': 'props/wild_ruin_tower.glb',
    'props/wild_bone_altar': 'props/wild_bone_altar.glb',
    'props/wild_obelisk': 'props/wild_obelisk.glb',
    'props/wild_dead_tree': 'props/wild_dead_tree.glb',
    'props/wild_border_pillar': 'props/wild_border_pillar.glb',
    'props/chest': 'props/chest.glb',
    'props/chest_lid': 'props/chest_lid.glb',
    'props/chest_chain': 'props/chest_chain.glb',
    'props/barrel': 'props/barrel.glb',
    'props/crate': 'props/crate.glb',
    'props/keycache_base': 'props/keycache_base.glb',
    'props/keycache_lid': 'props/keycache_lid.glb',
    'props/key_emblem': 'props/key_emblem.glb',
    'props/journal_base': 'props/journal_base.glb',
    'props/journal_book': 'props/journal_book.glb',
    'props/crystal_shrine_base': 'props/crystal_shrine_base.glb',
    'props/crystal_cluster': 'props/crystal_cluster.glb',
    'props/chest_iron': 'props/chest_iron.glb',
    'props/chest_legendary': 'props/chest_legendary.glb',
    'props/portal_extract': 'props/portal_extract.glb',
    'props/waystone_shrine': 'props/waystone_shrine.glb',
    'props/gravestone_osrs': 'props/gravestone_osrs.glb',
    'props/campfire_stone': 'props/campfire_stone.glb',
    // Home-grown dungeon interior models (tools/blender/rs_dungeon_models.py;
    // dungeons/dungeon_atlas.png + dungeon_normal.png + dungeon_rough.png,
    // single RS_Dungeon material, vertex colours baked). Merged with keepOrigin
    // so authored bases sit on the floor and wall fronts/arches stay in place.
    // 35 models: cave/crypt/mine walls, low walls, parapets, corner buttresses,
    // pillars and doorway/exit arches, plus braziers, campfire, mine rails and
    // carts, crypt tombs, crystal clusters, ore heaps, rune rings/sigils, moss
    // clumps, puddles, pebble clusters and floor trap plates/spikes.
    'dungeons/wall_cave': 'dungeons/wall_cave.glb',
    'dungeons/wall_crypt': 'dungeons/wall_crypt.glb',
    'dungeons/wall_mine': 'dungeons/wall_mine.glb',
    'dungeons/wall_low_cave': 'dungeons/wall_low_cave.glb',
    'dungeons/wall_low_crypt': 'dungeons/wall_low_crypt.glb',
    'dungeons/wall_low_mine': 'dungeons/wall_low_mine.glb',
    'dungeons/wall_parapet_cave': 'dungeons/wall_parapet_cave.glb',
    'dungeons/wall_parapet_crypt': 'dungeons/wall_parapet_crypt.glb',
    'dungeons/wall_parapet_mine': 'dungeons/wall_parapet_mine.glb',
    'dungeons/corner_cave': 'dungeons/corner_cave.glb',
    'dungeons/corner_crypt': 'dungeons/corner_crypt.glb',
    'dungeons/corner_mine': 'dungeons/corner_mine.glb',
    'dungeons/pillar_cave': 'dungeons/pillar_cave.glb',
    'dungeons/pillar_crypt': 'dungeons/pillar_crypt.glb',
    'dungeons/pillar_mine': 'dungeons/pillar_mine.glb',
    'dungeons/arch_doorway_cave': 'dungeons/arch_doorway_cave.glb',
    'dungeons/arch_doorway_crypt': 'dungeons/arch_doorway_crypt.glb',
    'dungeons/arch_doorway_mine': 'dungeons/arch_doorway_mine.glb',
    'dungeons/arch_exit_cave': 'dungeons/arch_exit_cave.glb',
    'dungeons/arch_exit_crypt': 'dungeons/arch_exit_crypt.glb',
    'dungeons/arch_exit_mine': 'dungeons/arch_exit_mine.glb',
    'dungeons/brazier_dungeon': 'dungeons/brazier_dungeon.glb',
    'dungeons/campfire_dungeon': 'dungeons/campfire_dungeon.glb',
    'dungeons/mine_rail': 'dungeons/mine_rail.glb',
    'dungeons/mine_cart': 'dungeons/mine_cart.glb',
    'dungeons/crystal_cluster': 'dungeons/crystal_cluster.glb',
    'dungeons/crypt_tomb': 'dungeons/crypt_tomb.glb',
    'dungeons/ore_heap': 'dungeons/ore_heap.glb',
    'dungeons/rune_ring': 'dungeons/rune_ring.glb',
    'dungeons/rune_sigil': 'dungeons/rune_sigil.glb',
    'dungeons/moss_clump': 'dungeons/moss_clump.glb',
    'dungeons/puddle': 'dungeons/puddle.glb',
    'dungeons/pebble_cluster': 'dungeons/pebble_cluster.glb',
    'dungeons/trap_plate': 'dungeons/trap_plate.glb',
    'dungeons/trap_spikes': 'dungeons/trap_spikes.glb',
    // Home-grown rigged hero (tools/blender/rs_hero_models.py; 168 world px,
    // 8 clips Idle/Walk/Run/Melee/Cast/Bow/Hit/Death; hero_atlas.png +
    // hero_normal.png). Cloned once per raid and driven by its AnimationMixer.
    'hero/adventurer': 'hero/adventurer.glb',
    // Home-grown AAA 3D weapons & kiteshield (tools/blender/rs_weapon_models.py).
    'weapons/sword_long': 'weapons/sword_long.glb',
    'weapons/scimitar': 'weapons/scimitar.glb',
    'weapons/battleaxe': 'weapons/battleaxe.glb',
    'weapons/warhammer': 'weapons/warhammer.glb',
    'weapons/staff_arcane': 'weapons/staff_arcane.glb',
    'weapons/bow_long': 'weapons/bow_long.glb',
    'weapons/shield_kite': 'weapons/shield_kite.glb',
    'characters/mage': 'characters/mage.glb',
    'characters/knight': 'characters/knight.glb',
    'characters/rogue': 'characters/rogue.glb',
    // Home-grown rigged enemies (tools/blender/rs_enemy_models.py; shared
    // enemies/enemy_atlas.png + enemy_normal.png, 8 clips Idle/Walk/Alert/
    // Attack/Cast/Slam/Hit/Death). Loaded lazily per kind on first encounter
    // and driven from the combat enemy animation state (see _updateEnemyGlb).
    'enemies/skeleton': 'enemies/skeleton.glb',
    'enemies/zombie': 'enemies/zombie.glb',
    'enemies/goblin': 'enemies/goblin.glb',
    'enemies/spider': 'enemies/spider.glb',
    'enemies/raider': 'enemies/raider.glb',
    'enemies/wraith': 'enemies/wraith.glb',
    'enemies/cultist': 'enemies/cultist.glb',
    'enemies/golem': 'enemies/golem.glb',
    'enemies/lich': 'enemies/lich.glb',
    'enemies/goblin_warlord': 'enemies/goblin_warlord.glb',
    'enemies/elder_treant': 'enemies/elder_treant.glb',
    'enemies/wolf_matriarch': 'enemies/wolf_matriarch.glb',
    'enemies/dread_archon': 'enemies/dread_archon.glb',
    'enemies/obsidian_behemoth': 'enemies/obsidian_behemoth.glb',
    'enemies/abyssal_sovereign': 'enemies/abyssal_sovereign.glb',
    // Home-grown FX, loot silhouettes and gathering-node models
    // (tools/blender/rs_fx_models.py; fx/fx_atlas.png + fx/fx_normal.png).
    // Merged with keepOrigin so authored FX origins (0,0,0) and grounded loot stay in place.
    'fx/loot_pile': 'fx/loot_pile.glb',
    'fx/item_coins': 'fx/item_coins.glb',
    'fx/item_gem': 'fx/item_gem.glb',
    'fx/item_potion': 'fx/item_potion.glb',
    'fx/item_rune': 'fx/item_rune.glb',
    'fx/item_scroll': 'fx/item_scroll.glb',
    'fx/item_sword': 'fx/item_sword.glb',
    'fx/item_scimitar': 'fx/item_scimitar.glb',
    'fx/item_axe': 'fx/item_axe.glb',
    'fx/item_mace': 'fx/item_mace.glb',
    'fx/item_staff': 'fx/item_staff.glb',
    'fx/item_wand': 'fx/item_wand.glb',
    'fx/item_orb': 'fx/item_orb.glb',
    'fx/item_tome': 'fx/item_tome.glb',
    'fx/item_bow': 'fx/item_bow.glb',
    'fx/item_shield': 'fx/item_shield.glb',
    'fx/item_helm': 'fx/item_helm.glb',
    'fx/item_cuirass': 'fx/item_cuirass.glb',
    'fx/item_greaves': 'fx/item_greaves.glb',
    'fx/item_boots': 'fx/item_boots.glb',
    'fx/item_gloves': 'fx/item_gloves.glb',
    'fx/item_ring': 'fx/item_ring.glb',
    'fx/item_amulet': 'fx/item_amulet.glb',
    'fx/item_cape': 'fx/item_cape.glb',
    'fx/item_ingot': 'fx/item_ingot.glb',
    'fx/item_logs': 'fx/item_logs.glb',
    'fx/item_herb': 'fx/item_herb.glb',
    'fx/item_fish': 'fx/item_fish.glb',
    'fx/item_key': 'fx/item_key.glb',
    'fx/item_arrows': 'fx/item_arrows.glb',
    'fx/item_ore': 'fx/item_ore.glb',
    'fx/node_ore': 'fx/node_ore.glb',
    'fx/node_scrap': 'fx/node_scrap.glb',
    'fx/node_wood': 'fx/node_wood.glb',
    'fx/node_herb': 'fx/node_herb.glb',
    'fx/node_fish': 'fx/node_fish.glb',
    'fx/slash': 'fx/slash.glb',
    'fx/comet': 'fx/comet.glb',
    'fx/arrow': 'fx/arrow.glb',
    'fx/spark': 'fx/spark.glb',
    'fx/glint': 'fx/glint.glb',
    'fx/burst': 'fx/burst.glb',
    'fx/flame': 'fx/flame.glb',
    'fx/meteor': 'fx/meteor.glb',
    'fx/debris': 'fx/debris.glb',
    'fx/mote': 'fx/mote.glb',
    // Home-grown mountain models (tools/blender/rs_mountain_models.py;
    // mountains/mountain_atlas.png + mountain_normal.png). Terraced ranges,
    // craggy peaks, cliff walls, rock faces, ore ledges, plateau shelves, the
    // pass arch, lookout cairns and the Frostpeak Pass dressing. Merged with
    // keepOrigin so the authored footprint origins line up with the world
    // colliders in js/world.js (`_buildMountains`).
    'mountains/mountain_peak': 'mountains/mountain_peak.glb',
    'mountains/mountain_peak_snow': 'mountains/mountain_peak_snow.glb',
    'mountains/mountain_ridge': 'mountains/mountain_ridge.glb',
    'mountains/mountain_ridge_snow': 'mountains/mountain_ridge_snow.glb',
    'mountains/cliff_wall': 'mountains/cliff_wall.glb',
    'mountains/cliff_wall_tall': 'mountains/cliff_wall_tall.glb',
    'mountains/rock_face': 'mountains/rock_face.glb',
    'mountains/pass_arch': 'mountains/pass_arch.glb',
    'mountains/pass_cairn': 'mountains/pass_cairn.glb',
    'mountains/ore_ledge': 'mountains/ore_ledge.glb',
    'mountains/plateau_ledge': 'mountains/plateau_ledge.glb',
    // 10f5 home-grown AAA landmarks (landmarks/landmark_atlas.png + landmark_normal.png).
    'landmarks/windmill':            'landmarks/windmill.glb',
    'landmarks/standing_stones':     'landmarks/standing_stones.glb',
    'landmarks/toll_gate':           'landmarks/toll_gate.glb',
    'landmarks/graveyard_headstone': 'landmarks/graveyard_headstone.glb',
    'landmarks/iron_fence':          'landmarks/iron_fence.glb',
    'landmarks/waterfall_ledge':     'landmarks/waterfall_ledge.glb',
    'landmarks/signpost_dir':        'landmarks/signpost_dir.glb',
    'landmarks/scarecrow':           'landmarks/scarecrow.glb',
    'landmarks/milestone':           'landmarks/milestone.glb',
    'landmarks/roadside_shrine':     'landmarks/roadside_shrine.glb'
  };

  // Prop keys that draw a home-grown .glb model instead of the hand-built GEO.
  // `sway` adds the wind-sway vertex shader (flex weights from `start`
  // fraction of height to the crown, amplitude in model units). `canopy`
  // feeds the tree occlusion fade: `y` is the crown height as a fraction of
  // model height and `r` the crown radius as a fraction of half the model's
  // footprint. Anything not listed falls back to GEO[key] (and stays on the
  // hand-built geometry if its model is still loading or failed).
  const PROP_MODELS = {
    'props/tree-pine':       { model: 'nature/tree_pine',  sway: { start: 0.42, amp: 14 }, canopy: { y: 0.600, r: 1.098 } },
    'props/tree-pine-2':     { model: 'nature/tree_pine2', sway: { start: 0.42, amp: 14 }, canopy: { y: 0.611, r: 1.121 } },
    'props/tree-oak':        { model: 'nature/tree_oak',    sway: { start: 0.45, amp: 10 }, canopy: { y: 0.640, r: 0.920 } },
    'props/tree-willow':     { model: 'nature/tree_willow', sway: { start: 0.34, amp: 14 }, canopy: { y: 0.644, r: 0.960 } },
    'props/tree-yew':        { model: 'nature/tree_yew',    sway: { start: 0.44, amp: 9 },  canopy: { y: 0.636, r: 0.890 } },
    'props/tree-magic':      { model: 'nature/tree_magic',  sway: { start: 0.42, amp: 11 }, canopy: { y: 0.636, r: 0.930 } },
    'props/tree-dead':       { model: 'nature/tree_dead',  sway: { start: 0.46, amp: 9 },  canopy: { y: 0.845, r: 1.341 } },
    'props/tree-dead-giant': { model: 'nature/tree_dead_giant', sway: { start: 0.52, amp: 10 }, canopy: { y: 0.859, r: 1.209 } },
    'props/rocks-mossy-boulders': { model: 'nature/boulder' },
    'props/cliff-outcrop':   { model: 'nature/cliff_outcrop' },
    'props/fallen-log':      { model: 'nature/fallen_log' },
    // Home-grown village + town buildings, ruin pieces and props. `origin`
    // is the authored bbox centre offset in XZ (the merged GLB geometry is
    // recentered on its bbox), so asymmetric models still place from the same
    // footprint point as the hand-built GEO fallback.
    'props/village-hut-thatch':  { model: 'buildings/cottage_thatch',  origin: [0, -0.24] },
    'props/village-hut-slate':   { model: 'buildings/cottage_slate',   origin: [0, 0.11] },
    'props/village-hut-red':     { model: 'buildings/cottage_red',     origin: [0, 0.24] },
    'props/village-hut-ruined':  { model: 'buildings/cottage_ruined',  origin: [17.2, -0.09] },
    'props/town-inn-saw':        { model: 'buildings/tavern_saw' },
    'props/town-inn-fish':       { model: 'buildings/tavern_fish' },
    'props/town-smithy':         { model: 'buildings/smithy',          origin: [0, 0.77] },
    'props/town-guardhouse':     { model: 'buildings/guardhouse',      origin: [-0.21, 0.11] },
    'props/town-chapel':         { model: 'buildings/chapel' },
    'props/town-stall-produce':  { model: 'buildings/stall_produce',   origin: [-2.55, 0.88] },
    'props/town-stall-fish':     { model: 'buildings/stall_fish',      origin: [-2.55, 0.88] },
    'props/town-stall-cloth':    { model: 'buildings/stall_cloth',     origin: [-2.55, 0.88] },
    'props/town-stall-goods':    { model: 'buildings/stall_goods',     origin: [-2.55, 0.88] },
    'props/town-well':           { model: 'buildings/town_well',       origin: [0.24, 0] },
    'props/town-fountain':       { model: 'buildings/town_fountain',   origin: [0.57, 0] },
    'props/town-lamppost':       { model: 'buildings/lamppost',        origin: [3.59, 2.73] },
    'props/town-bench':          { model: 'buildings/town_bench',      origin: [0.74, 0.52] },
    'props/watchtower':          { model: 'buildings/watchtower' },
    'props/ruin-wall-long':      { model: 'buildings/wall_long',       origin: [0.05, 0.15] },
    'props/ruin-wall-low':       { model: 'buildings/wall_low',        origin: [-0.11, 0.25] },
    'props/ruin-wall-corner':    { model: 'buildings/wall_corner',     origin: [-2.4, -44.02] },
    'props/ruin-pillar-tall':    { model: 'buildings/pillar_tall',     origin: [0.19, -0.31] },
    'props/ruin-pillar-short':   { model: 'buildings/pillar_short',    origin: [0.14, -0.28] },
    'props/ruin-arch':           { model: 'buildings/ruin_arch',       origin: [3.06, 9.37] },
    'props/road-arch':           { model: 'buildings/road_arch',       origin: [-0.08, 0.23] },
    'props/lookout-ruin':        { model: 'buildings/lookout_ruin' },
    'props/castle-keep':         { model: 'buildings/castle_keep',      origin: [0.02, -0.29], fallback: null },
    'props/castle-gatehouse':    { model: 'buildings/castle_gatehouse', origin: [0.33, 0.03],  fallback: null },
    'props/harbor-lighthouse':   { model: 'buildings/lighthouse',       fallback: null },
    'props/harbor-warehouse':    { model: 'buildings/harbor_warehouse', origin: [0.1, 21.62],  fallback: null },
    'props/docked-boat':         { model: 'buildings/docked_boat',      origin: [22.01, 0],    fallback: null },
    'props/wizard-tower':        { model: 'buildings/wizard_tower',     fallback: null },
    'props/grand-abbey':         { model: 'buildings/abbey',            origin: [0.17, 0.73],  fallback: null },
    'props/harbor-pier':         { model: 'buildings/harbor_pier',      origin: [0, -0.07],    fallback: null },
    'props/stone-quay':          { model: 'buildings/stone_quay',       origin: [9.95, -8.46], fallback: null },
    'props/cloister-arch':       { model: 'buildings/cloister_arch',    origin: [-0.01, 0.13], fallback: null },
    'props/library-hall':        { model: 'buildings/library_hall',     origin: [0.18, 7.75],  fallback: null },
    'props/town-sawmill':        { model: 'buildings/sawmill',          origin: [0, 5.81],     fallback: null },
    'props/roadside-stables':    { model: 'buildings/stables',          fallback: null },
    'props/stilt-hut':           { model: 'buildings/stilt_hut',        origin: [0, 13.01],    fallback: null },
    'props/drying-rack':         { model: 'buildings/drying_rack',      origin: [0, 0.75],     fallback: null },
    'props/minehead-frame':      { model: 'buildings/minehead',         origin: [-0.15, 0.26], fallback: null },
    'props/smelting-furnace':    { model: 'buildings/smelter',          origin: [0.14, -0.1],  fallback: null },
    // Home-grown town/outdoor props and dungeon entrances
    // (tools/blender/rs_prop_models.py). Authored at their placement origin
    // (keepOrigin merge) so the flame/smoke FX anchors authored in the models
    // (campfire 26, brazier 128, shrine altar 122, signal-fire pyre 46) line
    // up with the `_buildFireList` anchors used by js/world.js.
    'props/wood-fence':          { model: 'props/wood_fence' },
    'props/signpost':            { model: 'props/signpost' },
    'props/hedge':               { model: 'props/hedge' },
    'props/abandoned-cart':      { model: 'props/abandoned_cart' },
    'props/hay-bale':            { model: 'props/hay_bale' },
    'props/trough':              { model: 'props/trough' },
    'props/fishing-dock':        { model: 'props/fishing_dock' },
    'props/fishing-pier':        { model: 'nature/fishing_pier' },
    'props/shrine':              { model: 'props/shrine' },
    'props/signal-fire':         { model: 'props/signal_fire' },
    'props/campfire-stone-ring': { model: 'props/campfire_stone' },
    'props/campfire-stone':      { model: 'props/campfire_stone' },
    'props/chest-iron':          { model: 'props/chest_iron' },
    'props/chest-legendary':     { model: 'props/chest_legendary' },
    'props/portal-extract':      { model: 'props/portal_extract' },
    'props/waystone-shrine':     { model: 'props/waystone_shrine' },
    'props/gravestone-osrs':     { model: 'props/gravestone_osrs' },
    'props/gravestone':          { model: 'props/gravestone_osrs' },
    'props/brazier':             { model: 'props/brazier' },
    'props/cave-mouth':          { model: 'props/cave_mouth' },
    'props/crypt-entrance':      { model: 'props/crypt_entrance' },
    'props/mine-entrance':       { model: 'props/mine_entrance' },
    // Home-grown AAA OSRS Wilderness ruins & props (tools/blender/rs_wilderness_models.py)
    'props/wild-ruin-tower':     { model: 'props/wild_ruin_tower',    fallback: 'props/lookout-ruin' },
    'props/wild-bone-altar':     { model: 'props/wild_bone_altar',    fallback: 'props/shrine' },
    'props/wild-obelisk':        { model: 'props/wild_obelisk',       fallback: 'props/ruin-pillar-tall' },
    'props/wild-dead-tree':      { model: 'props/wild_dead_tree',     sway: { start: 0.46, amp: 9 }, canopy: { y: 0.84, r: 1.32 }, fallback: 'props/tree-dead' },
    'props/wild-border-pillar':  { model: 'props/wild_border_pillar', fallback: 'props/ruin-pillar-short' },
    // Home-grown dungeon interior models (tools/blender/rs_dungeon_models.py,
    // merged with keepOrigin so authored bases sit on the floor and wall
    // fronts/arches stay in place). `fallback` names the hand-built GEO key
    // used while the GLB loads (or null to skip the prop until it settles, so
    // dressing only appears once its model is ready).
    'dungeons/wall_cave':         { model: 'dungeons/wall_cave',         fallback: 'props/ruin-wall-long' },
    'dungeons/wall_crypt':        { model: 'dungeons/wall_crypt',        fallback: 'props/ruin-wall-long' },
    'dungeons/wall_mine':         { model: 'dungeons/wall_mine',         fallback: 'props/ruin-wall-long' },
    'dungeons/wall_low_cave':     { model: 'dungeons/wall_low_cave',     fallback: 'props/ruin-wall-low' },
    'dungeons/wall_low_crypt':    { model: 'dungeons/wall_low_crypt',    fallback: 'props/ruin-wall-low' },
    'dungeons/wall_low_mine':     { model: 'dungeons/wall_low_mine',     fallback: 'props/ruin-wall-low' },
    'dungeons/wall_parapet_cave': { model: 'dungeons/wall_parapet_cave', fallback: 'props/ruin-wall-low' },
    'dungeons/wall_parapet_crypt': { model: 'dungeons/wall_parapet_crypt', fallback: 'props/ruin-wall-low' },
    'dungeons/wall_parapet_mine': { model: 'dungeons/wall_parapet_mine', fallback: 'props/ruin-wall-low' },
    'dungeons/corner_cave':       { model: 'dungeons/corner_cave',       fallback: 'props/ruin-wall-corner' },
    'dungeons/corner_crypt':      { model: 'dungeons/corner_crypt',      fallback: 'props/ruin-wall-corner' },
    'dungeons/corner_mine':       { model: 'dungeons/corner_mine',       fallback: 'props/ruin-wall-corner' },
    'dungeons/pillar_cave':       { model: 'dungeons/pillar_cave',       fallback: 'props/ruin-pillar-tall' },
    'dungeons/pillar_crypt':      { model: 'dungeons/pillar_crypt',      fallback: 'props/ruin-pillar-tall' },
    'dungeons/pillar_mine':       { model: 'dungeons/pillar_mine',       fallback: 'props/ruin-pillar-tall' },
    'dungeons/arch_doorway_cave': { model: 'dungeons/arch_doorway_cave', fallback: 'props/ruin-arch' },
    'dungeons/arch_doorway_crypt': { model: 'dungeons/arch_doorway_crypt', fallback: 'props/ruin-arch' },
    'dungeons/arch_doorway_mine': { model: 'dungeons/arch_doorway_mine', fallback: 'props/ruin-arch' },
    'dungeons/arch_exit_cave':    { model: 'dungeons/arch_exit_cave',    fallback: 'props/road-arch' },
    'dungeons/arch_exit_crypt':   { model: 'dungeons/arch_exit_crypt',   fallback: 'props/road-arch' },
    'dungeons/arch_exit_mine':    { model: 'dungeons/arch_exit_mine',    fallback: 'props/road-arch' },
    'dungeons/brazier_dungeon':   { model: 'dungeons/brazier_dungeon',   fallback: 'props/brazier' },
    'dungeons/campfire_dungeon':  { model: 'dungeons/campfire_dungeon',  fallback: 'props/campfire-stone-ring' },
    'dungeons/mine_rail':         { model: 'dungeons/mine_rail',         fallback: null },
    'dungeons/mine_cart':         { model: 'dungeons/mine_cart',         fallback: null },
    'dungeons/crystal_cluster':   { model: 'dungeons/crystal_cluster',   fallback: null },
    'dungeons/crypt_tomb':        { model: 'dungeons/crypt_tomb',        fallback: null },
    'dungeons/ore_heap':          { model: 'dungeons/ore_heap',          fallback: null },
    'dungeons/rune_ring':         { model: 'dungeons/rune_ring',         fallback: null },
    'dungeons/rune_sigil':        { model: 'dungeons/rune_sigil',        fallback: null },
    'dungeons/moss_clump':        { model: 'dungeons/moss_clump',        fallback: null },
    'dungeons/puddle':            { model: 'dungeons/puddle',            fallback: null },
    'dungeons/pebble_cluster':    { model: 'dungeons/pebble_cluster',    fallback: null },
    // Home-grown mountain models (tools/blender/rs_mountain_models.py, merged
    // with keepOrigin). Ranges are chained ridge pieces authored along local
    // +X (0..960), so `origin: [-480, 0]` puts the piece start at the instance
    // origin and the crest at the midpoint; cliff walls span local 0..480 /
    // 0..540 with their front skirt on local -Z, `origin` puts the wall start
    // at the instance origin. Peaks, rock faces, ore ledges, plateau shelves,
    // the pass arch and cairns keep their authored origins.
    'mountains/mountain_ridge':      { model: 'mountains/mountain_ridge',      origin: [-480, 0] },
    'mountains/mountain_ridge_snow': { model: 'mountains/mountain_ridge_snow', origin: [-480, 0] },
    'mountains/mountain_peak':       { model: 'mountains/mountain_peak' },
    'mountains/mountain_peak_snow':  { model: 'mountains/mountain_peak_snow' },
    'mountains/cliff_wall':          { model: 'mountains/cliff_wall',          origin: [-240, 0] },
    'mountains/cliff_wall_tall':     { model: 'mountains/cliff_wall_tall',     origin: [-270, 0] },
    'mountains/rock_face':           { model: 'mountains/rock_face' },
    'mountains/pass_arch':           { model: 'mountains/pass_arch' },
    'mountains/pass_cairn':          { model: 'mountains/pass_cairn' },
    'mountains/ore_ledge':           { model: 'mountains/ore_ledge' },
    'mountains/plateau_ledge':       { model: 'mountains/plateau_ledge' },
    'landmarks/windmill':            { model: 'landmarks/windmill',            fallback: null },
    'landmarks/standing_stones':     { model: 'landmarks/standing_stones',     fallback: null },
    'landmarks/toll_gate':           { model: 'landmarks/toll_gate',           fallback: null },
    'landmarks/graveyard_headstone': { model: 'landmarks/graveyard_headstone', fallback: null },
    'landmarks/iron_fence':          { model: 'landmarks/iron_fence',          fallback: null },
    'landmarks/waterfall_ledge':     { model: 'landmarks/waterfall_ledge',     fallback: null },
    'landmarks/signpost_dir':        { model: 'landmarks/signpost_dir',        fallback: null },
    'landmarks/scarecrow':           { model: 'landmarks/scarecrow',           fallback: null },
    'landmarks/milestone':           { model: 'landmarks/milestone',           fallback: null },
    'landmarks/roadside_shrine':     { model: 'landmarks/roadside_shrine',     fallback: null }
  };

  // Container dyn meshes -> home-grown container models (props/* keep their
  // authored origins so hinged lids, chain overlays, floating key emblem, book
  // on the lectern desk and crystal cluster sit at the exact anchors the
  // `_updateContainers` transforms target). Swapped in on settle; the
  // hand-built CON_GEO stays as the fallback while loading/failed.
  const CONTAINER_MODEL_IDS = {
    chestBase: 'props/chest',
    chestLid: 'props/chest_lid',
    chestChain: 'props/chest_chain',
    chestIron: 'props/chest_iron',
    chestLegendary: 'props/chest_legendary',
    barrel: 'props/barrel',
    cratebox: 'props/crate',
    wreckBase: 'props/crystal_shrine_base',
    wreckCrystal: 'props/crystal_cluster',
    keycacheBase: 'props/keycache_base',
    keycacheLid: 'props/keycache_lid',
    keyEmblem: 'props/key_emblem',
    journalBase: 'props/journal_base',
    journalBook: 'props/journal_book'
  };

  // Home-grown structure models (single/instanced meshes placed by the world
  // layout builders rather than prop chunks): river bridge, creek footbridge,
  // town curtain walls, towers and gates. `STRUCT_BASE_DEPTH` mirrors each
  // model's authored `base_depth` meta: the merged geometry rests its base at
  // y=0, so instances sit at (anchorY - base_depth).
  const STRUCT_MODEL_IDS = [
    'buildings/bridge_river', 'buildings/footbridge', 'buildings/town_wall',
    'buildings/town_tower_red', 'buildings/town_tower_teal',
    'buildings/gate_pier', 'buildings/gate_leaf', 'buildings/gate_threshold'
  ];
  const STRUCT_BASE_DEPTH = {
    'buildings/bridge_river': 62.5,
    'buildings/footbridge': 7.0,
    'buildings/town_tower_red': 4.0,
    'buildings/town_tower_teal': 4.0,
    'buildings/gate_leaf': -4.1,
    'buildings/gate_threshold': -1.9
  };

  // Resolve a ready home-grown structure model (geometry, material, bounds and
  // authored base depth); null while loading/failed so builders use GEO.
  function structModel(scene3d, id) {
    if (!RS.ModelLibrary) return null;
    const rec = RS.ModelLibrary.get(id);
    if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) return null;
    const mats = RS.ModelLibrary.materialsFor(rec);
    if (!mats || !mats.length) return null;
    const mat = mats.length === 1 ? mats[0] : mats;
    const depth = STRUCT_BASE_DEPTH[id];
    return {
      geo: rec.geometry, mat: mat, bounds: rec.bounds,
      depth: (depth !== undefined ? depth : 0)
    };
  }

  function addStructMesh(scene3d, mesh, ownGeo) {
    if (ownGeo) mesh.userData.rsOwnGeo = true;
    scene3d.worldGroup.add(mesh);
    scene3d._structMeshes.push(mesh);
  }

  const MODEL_CACHE = {};       // id -> record { status, kind, geometry, materials, scene, clips, ... }
  const MODEL_SWAY_MATS = {};   // base material uuid -> sway/fade material clones
  const MODEL_TEX_CACHE = {};   // content fingerprint -> Texture
  const MODEL_MAT_CACHE = {};   // material signature -> Material
  const MODEL_MAT_DISPOSED = {};
  const _mv3 = new THREE.Vector3();
  const _mn3 = new THREE.Vector3();
  const _mm3 = new THREE.Matrix3();

  function modelTextureFingerprint(tex) {
    if (!tex) return null;
    const img = tex.image || (tex.source && tex.source.data);
    if (!img) return null;
    const w = img.width || img.videoWidth || 0;
    const h = img.height || img.videoHeight || 0;
    if (!w || !h) return null;
    try {
      const c = document.createElement('canvas');
      c.width = 8;
      c.height = 8;
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, 8, 8);
      const d = ctx.getImageData(0, 0, 8, 8).data;
      let hash = 2166136261;
      for (let i = 0; i < d.length; i++) {
        hash ^= d[i];
        hash = (hash * 16777619) >>> 0;
      }
      return w + 'x' + h + ':' + hash.toString(36);
    } catch (e) {
      return null;
    }
  }

  function tuneModelTexture(tex, linear) {
    if (!tex || !tex.isTexture) return tex;
    // Base-colour maps carry sRGB data; normal maps (and other linear data
    // maps) stay un-encoded so their vectors aren't gamma-distorted.
    if (linear) {
      if (tex.encoding !== undefined) tex.encoding = THREE.LinearEncoding;
    } else if (tex.encoding !== undefined) {
      tex.encoding = THREE.sRGBEncoding;
    }
    const fp = modelTextureFingerprint(tex);
    if (!fp) return tex;
    const key = (linear ? 'l:' : 's:') + fp;
    const cached = MODEL_TEX_CACHE[key];
    if (cached && cached !== tex) {
      tex.dispose();
      return cached;
    }
    tex.anisotropy = 4;
    MODEL_TEX_CACHE[key] = tex;
    return tex;
  }

  function modelMaterialSignature(mat) {
    if (!mat || !mat.isMeshStandardMaterial) return null;
    return [
      mat.color ? mat.color.getHexString() : '-',
      mat.map ? mat.map.uuid : '-',
      mat.emissive ? mat.emissive.getHexString() : '-',
      mat.emissiveMap ? mat.emissiveMap.uuid : '-',
      mat.normalMap ? mat.normalMap.uuid : '-',
      mat.roughnessMap ? mat.roughnessMap.uuid : '-',
      mat.metalnessMap ? mat.metalnessMap.uuid : '-',
      mat.vertexColors ? 1 : 0,
      mat.skinning ? 1 : 0,
      mat.transparent ? 1 : 0,
      mat.side,
      mat.depthWrite ? 1 : 0,
      mat.alphaTest || 0,
      mat.flatShading ? 1 : 0,
      Math.round(mat.metalness * 100),
      Math.round(mat.roughness * 100)
    ].join('|');
  }

  function tuneModelMaterial(mat) {
    if (!mat) return mat;
    if (!mat.isMeshStandardMaterial) return mat;
    // No environment map in the scene: metallic PBR surfaces go black, so
    // every model material is kept matte and diffuses the sunlit palette.
    mat.metalness = 0;
    if (mat.roughnessMap) mat.roughness = 0.9;
    else mat.roughness = Math.max(0.78, Math.min(1.0, mat.roughness || 1));
    if (mat.map) mat.map = tuneModelTexture(mat.map, false);
    if (mat.normalMap) mat.normalMap = tuneModelTexture(mat.normalMap, true);
    if (mat.roughnessMap) mat.roughnessMap = tuneModelTexture(mat.roughnessMap, true);
    if (mat.metalnessMap) mat.metalnessMap = tuneModelTexture(mat.metalnessMap, true);
    const sig = modelMaterialSignature(mat);
    if (!sig) return mat;
    const cached = MODEL_MAT_CACHE[sig];
    if (cached && cached !== mat) {
      if (!MODEL_MAT_DISPOSED[mat.uuid]) {
        MODEL_MAT_DISPOSED[mat.uuid] = true;
        mat.dispose();
      }
      return cached;
    }
    MODEL_MAT_CACHE[sig] = mat;
    return mat;
  }

  // Sway-patched clone of a GLB material. `fade` builds the translucent ghost
  // used when a tree canopy occludes the player (matches makeSwayMat(true)).
  function modelSwayMaterial(base, fade) {
    if (!base) return null;
    const key = (fade ? 'f:' : 's:') + base.uuid;
    if (MODEL_SWAY_MATS[key]) return MODEL_SWAY_MATS[key];
    const mat = base.clone();
    if (fade) {
      mat.transparent = true;
      mat.opacity = 0.24;
      mat.depthWrite = false;
    }
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uSwayTime = SWAY_TIME;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uSwayTime;\nattribute float aFlex;')
        .replace('#include <begin_vertex>', [
          '#include <begin_vertex>',
          'float swayPh = 0.0;',
          '#ifdef USE_INSTANCING',
          'swayPh = instanceMatrix[3].x * 0.011 + instanceMatrix[3].z * 0.017;',
          '#endif',
          'float swayAmp = sin(uSwayTime * 1.12 + swayPh) * 0.62 + sin(uSwayTime * 0.43 + swayPh * 1.73) * 0.38;',
          'transformed.x += swayAmp * aFlex * 0.85;',
          'transformed.z += swayAmp * aFlex * 0.5;'
        ].join('\n'));
    };
    mat.customProgramCacheKey = function () { return fade ? 'rs-model-sway-fade' : 'rs-model-sway'; };
    MODEL_SWAY_MATS[key] = mat;
    return mat;
  }

  // Merge every static mesh under a GLTF scene into one non-indexed
  // BufferGeometry with material groups. Vertices are baked in model space so
  // InstancedMesh can place the geometry directly; the result is re-origined
  // to base y=0 and XZ centre 0 unless `keepOrigin` is set (props/* models are
  // authored at their placement origin so hinged lids, chain overlays, the
  // floating key emblem and dock piles keep their exact authored anchors).
  // Materials are kept in first-seen order.
  function mergeModelScene(scene, keepOrigin) {
    scene.updateMatrixWorld(true);
    const buckets = {};
    const order = [];
    let hasColor = false;
    scene.traverse(function (obj) {
      if (!obj.isMesh || obj.isSkinnedMesh) return;
      const geom = obj.geometry;
      if (!geom || !geom.attributes || !geom.attributes.position) return;
      const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
      const posAttr = geom.attributes.position;
      const normAttr = geom.attributes.normal;
      const uvAttr = geom.attributes.uv;
      const colAttr = geom.attributes.color;
      if (colAttr) hasColor = true;
      const mw = obj.matrixWorld;
      _mm3.getNormalMatrix(mw);
      const idx = geom.index;
      const idxArr = idx ? idx.array : null;
      const groups = (Array.isArray(obj.material) && geom.groups && geom.groups.length)
        ? geom.groups
        : [{ start: 0, count: (idx ? idx.count : posAttr.count), materialIndex: 0 }];
      for (let gi = 0; gi < groups.length; gi++) {
        const grp = groups[gi];
        const mat = matList[grp.materialIndex] || matList[0];
        if (!mat) continue;
        let b = buckets[mat.uuid];
        if (!b) {
          b = buckets[mat.uuid] = { mat: mat, pos: [], norm: [], uv: [], col: [], count: 0 };
          order.push(mat.uuid);
        }
        const start = grp.start || 0;
        const count = grp.count !== undefined ? grp.count : (idxArr ? idxArr.length : posAttr.count);
        const end = Math.min(start + count, idxArr ? idxArr.length : posAttr.count);
        for (let i = start; i < end; i++) {
          const vi = idxArr ? idxArr[i] : i;
          _mv3.fromBufferAttribute(posAttr, vi).applyMatrix4(mw);
          b.pos.push(_mv3.x, _mv3.y, _mv3.z);
          if (normAttr) {
            _mn3.fromBufferAttribute(normAttr, vi).applyMatrix3(_mm3).normalize();
            b.norm.push(_mn3.x, _mn3.y, _mn3.z);
          } else {
            b.norm.push(0, 1, 0);
          }
          if (uvAttr) b.uv.push(uvAttr.getX(vi), uvAttr.getY(vi));
          else b.uv.push(0, 0);
          if (colAttr) b.col.push(colAttr.getX(vi), colAttr.getY(vi), colAttr.getZ(vi));
          else b.col.push(1, 1, 1);
          b.count++;
        }
      }
    });
    if (!order.length) throw new Error('model has no static meshes');

    let total = 0;
    for (let i = 0; i < order.length; i++) total += buckets[order[i]].count;
    const posArr = new Float32Array(total * 3);
    const normArr = new Float32Array(total * 3);
    const uvArr = new Float32Array(total * 2);
    const colArr = new Float32Array(total * 3);
    const materials = [];
    let off = 0;
    for (let i = 0; i < order.length; i++) {
      const b = buckets[order[i]];
      posArr.set(b.pos, off * 3);
      normArr.set(b.norm, off * 3);
      uvArr.set(b.uv, off * 2);
      colArr.set(b.col, off * 3);
      materials.push(b.mat);
      off += b.count;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    if (hasColor) geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    let gOff = 0;
    for (let i = 0; i < order.length; i++) {
      const b = buckets[order[i]];
      geo.addGroup(gOff, b.count, i);
      gOff += b.count;
    }
    geo.computeBoundingBox();
    if (!keepOrigin) {
      const bb = geo.boundingBox;
      const cx = (bb.min.x + bb.max.x) * 0.5;
      const cz = (bb.min.z + bb.max.z) * 0.5;
      geo.translate(-cx, -bb.min.y, -cz);
    }
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geo.userData.model = true;
    return { geometry: geo, materials: materials, box: geo.boundingBox.clone() };
  }

  function disposeModelScene(scene) {
    scene.traverse(function (obj) {
      if (obj.isMesh && obj.geometry) obj.geometry.dispose();
    });
  }

  function ensureModelFlex(geo, sway, bounds) {
    if (!geo || !sway || geo.attributes.aFlex) return;
    const minY = bounds ? bounds.min.y : 0;
    const maxY = bounds ? bounds.max.y : 100;
    const h = Math.max(1, maxY - minY);
    setFlex(geo, minY + h * (sway.start || 0.45), maxY, sway.amp || 12);
  }

  function findModelSkeleton(scene) {
    let sk = null;
    scene.traverse(function (obj) {
      if (!sk && obj.isSkinnedMesh && obj.skeleton) sk = obj.skeleton;
    });
    return sk;
  }

  function createRigInstance(rec) {
    const root = (THREE.SkeletonUtils && THREE.SkeletonUtils.clone)
      ? THREE.SkeletonUtils.clone(rec.scene)
      : rec.scene.clone(true);
    root.traverse(function (obj) {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.isSkinnedMesh) obj.frustumCulled = false;
      }
    });
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (let i = 0; i < rec.clips.length; i++) {
      const clip = rec.clips[i];
      actions[clip.name] = mixer.clipAction(clip);
    }
    const rig = {
      id: rec.id,
      root: root,
      mixer: mixer,
      clips: rec.clips,
      actions: actions,
      current: null,
      play: function (name, opts) {
        opts = opts || {};
        const next = actions[name] || (opts.fallback ? actions[opts.fallback] : null);
        if (!next) return null;
        const prev = this.current;
        if (prev === next && !opts.restart) {
          if (opts.loop === false) next.reset();
          return next;
        }
        next.reset();
        next.setLoop(opts.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, opts.loop === false ? 1 : Infinity);
        next.clampWhenFinished = opts.loop === false;
        next.play();
        if (prev && prev !== next) {
          if (opts.fade) { prev.fadeOut(opts.fade); next.fadeIn(opts.fade); }
          else prev.stop();
        }
        this.current = next;
        return next;
      },
      update: function (dt) { mixer.update(dt); },
      dispose: function () { mixer.stopAllAction(); }
    };
    return rig;
  }

  function buildModelRecord(rec, gltf) {
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);
    let rigged = false;
    scene.traverse(function (obj) {
      if (obj.isSkinnedMesh) rigged = true;
      if (obj.isMesh && obj.material) {
        if (Array.isArray(obj.material)) obj.material = obj.material.map(tuneModelMaterial);
        else obj.material = tuneModelMaterial(obj.material);
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.isSkinnedMesh) obj.frustumCulled = false;
      }
    });
    const clips = gltf.animations || [];
    if (rigged || clips.length) {
      rec.kind = 'rigged';
      rec.scene = scene;
      rec.clips = clips;
      rec.animNames = clips.map(function (c) { return c.name; });
      rec.skeleton = findModelSkeleton(scene);
      rec.bounds = new THREE.Box3().setFromObject(scene);
      return rec;
    }
    const merged = mergeModelScene(scene, rec.id.indexOf('props/') === 0 || rec.id.indexOf('fx/') === 0 || rec.id.indexOf('dungeons/') === 0 || rec.id.indexOf('mountains/') === 0 || rec.id.indexOf('landmarks/') === 0 || rec.id.indexOf('weapons/') === 0);
    rec.kind = 'static';
    rec.geometry = merged.geometry;
    rec.materials = merged.materials;
    rec.bounds = merged.box;
    disposeModelScene(scene);
    return rec;
  }

  function notifyModelSettled(rec) {
    const cbs = rec.callbacks;
    rec.callbacks = [];
    for (let i = 0; i < cbs.length; i++) {
      try { cbs[i](rec); } catch (e) { /* listener error */ }
    }
  }

  function loadModelRecord(id, cb) {
    let rec = MODEL_CACHE[id];
    if (rec) {
      if (cb) {
        if (rec.status === 'ready' || rec.status === 'error') cb(rec);
        else rec.callbacks.push(cb);
      }
      return rec;
    }
    const file = MODEL_ASSETS[id];
    if (!file) {
      rec = { id: id, file: '', status: 'error', error: 'unknown model', callbacks: [] };
      MODEL_CACHE[id] = rec;
      if (cb) cb(rec);
      return rec;
    }
    rec = { id: id, file: file, status: 'loading', callbacks: [] };
    MODEL_CACHE[id] = rec;
    if (cb) rec.callbacks.push(cb);
    if (!THREE.GLTFLoader) {
      rec.status = 'error';
      rec.error = 'GLTFLoader unavailable';
      notifyModelSettled(rec);
      return rec;
    }
    const fail = function (err) {
      if (rec.status === 'ready') return;
      rec.status = 'error';
      rec.error = err || 'load failed';
      notifyModelSettled(rec);
    };
    fetch(MODEL_BASE + file).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.arrayBuffer();
    }).then(function (buf) {
      const loader = new THREE.GLTFLoader();
      loader.parse(buf, MODEL_BASE, function (gltf) {
        try {
          buildModelRecord(rec, gltf);
          rec.status = 'ready';
          notifyModelSettled(rec);
        } catch (e) {
          fail(e);
        }
      }, fail);
    }).catch(fail);
    return rec;
  }

  RS.ModelLibrary = {
    available: !!(THREE.GLTFLoader),
    base: MODEL_BASE,
    assets: MODEL_ASSETS,
    propModels: PROP_MODELS,
    register: function (id, file) { MODEL_ASSETS[id] = file; },
    load: loadModelRecord,
    get: function (id) { return MODEL_CACHE[id] || null; },
    isReady: function (id) {
      const rec = MODEL_CACHE[id];
      return !!(rec && rec.status === 'ready');
    },
    preload: function (ids, cb) {
      const list = ids || Object.keys(MODEL_ASSETS);
      let pending = list.length;
      if (!pending) { if (cb) cb([]); return; }
      const out = [];
      for (let i = 0; i < list.length; i++) {
        loadModelRecord(list[i], function (rec) {
          out.push(rec);
          pending--;
          if (!pending && cb) cb(out);
        });
      }
    },
    createRig: function (id) {
      const rec = MODEL_CACHE[id];
      if (!rec || rec.status !== 'ready' || rec.kind !== 'rigged') return null;
      return createRigInstance(rec);
    },
    materialsFor: function (rec) { return rec ? rec.materials : null; },
    swayMaterials: function (rec) {
      if (!rec || !rec.materials) return null;
      if (!rec._swayMats) rec._swayMats = rec.materials.map(function (m) { return modelSwayMaterial(m, false); });
      return rec._swayMats;
    },
    fadeMaterials: function (rec) {
      if (!rec || !rec.materials) return null;
      if (!rec._fadeMats) rec._fadeMats = rec.materials.map(function (m) { return modelSwayMaterial(m, true); });
      return rec._fadeMats;
    },
    ensureFlex: ensureModelFlex
  };

  // ================================================= Scene3D
  function Scene3D() {
    this.ready = false;
    this._inited = false;
    this.world = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.worldGroup = null;
    this.propGroup = null;
    this.dynGroup = null;
    this.fxGroup = null;
    this._worldMeshes = [];
    this._propMeshes = [];
    this._vegMeshes = [];
    this._structMeshes = [];
    this._treeEntries = [];
    this._treeChunks = {};
    this._faded = [];
    this._fadeFrame = {};
    this._fadeMeshes = null;
    this._fadeMat = null;
    this._fadeOut = { x: 0, y: 0, ok: false };
    this._fadeOut2 = { x: 0, y: 0, ok: false };
    this._propMat = null;
    this._swayMat = null;
    this._propModelDirty = false;
    this._modelReqSeq = 0;
    this._fires = [];
    this._hgrid = null;
    this._gridCols = 0;
    this._gridRows = 0;
    this._w = 1;
    this._h = 1;
    this._lastCam = null;
    this._camValid = false;
    this._vp = new THREE.Matrix4();
    this._pixelScale = 1;
    this._proj = new THREE.Vector3();
    this._rayDir = new THREE.Vector3();
    this._rayOrigin = new THREE.Vector3();
    this._time = 0;

    // effect instance counters
    this._ringN = 0; this._thinN = 0; this._glowN = 0; this._boltN = 0;
    this._zbeamN = 0; this._padN = 0; this._crownN = 0; this._arcN = 0;
    this._archN = 0; this._wardN = 0;
    this._metN = 0; this._glintN = 0; this._projN = 0; this._beamN = 0;
    this._flameN = 0; this._segN = 0; this._haloN = 0; this._burstN = 0;
    // Dynamic light pool + 3D particle pool + transient flash lights.
    this._pointLights = [];
    this._flashLights = [];
    this._lightCands = [];
    this._lightPool = [];
    for (let lp = 0; lp < 96; lp++) {
      this._lightPool.push({ x: 0, y: 0, z: 0, color: '#fff', intensity: 0, dist: 0, score: 0 });
    }
    this._fxParts = null;
    this._fxCursor = 0;
    this._fxDebrisCap = 0;
    this._fxDt = 0.016;
    this._fxLastTime = -1;
    this._fxFrame = 0;
    this._projOut = { x: 0, y: 0, ok: false };
    this._pOut = { x: 0, y: 0, ok: false, headY: 0, feetY: 0 };
    this._eOut = { x: 0, y: 0, ok: false, headY: 0, feetY: 0, w: 44 };
    this._cOut = { x: 0, y: 0, ok: false, topY: 0, feetY: 0 };
    this._zOut = { x: 0, y: 0, ok: false, radius: 0 };
    this._fOut = { x: 0, y: 0, ok: false };
    this._scratchMat = new THREE.Matrix4();
    this._scratchPos = new THREE.Vector3();
    this._scratchScl = new THREE.Vector3();
    this._scratchQuat = new THREE.Quaternion();
    this._scratchEul = new THREE.Euler();
  }

  Scene3D.prototype.init = function () {
    if (this._inited) return;
    this._inited = true;
    const el = document.getElementById('scene3d');
    if (!el) { this.ready = false; return; }
    try {
      initBiomePolys();
      initRiver();
      initCreeks();
      this.canvas = el;
      this._coarse = !!((window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
        ((navigator.maxTouchPoints || 0) > 0 && Math.min(window.innerWidth || 999, window.innerHeight || 999) <= 600));
      this._dprCap = this._coarse ? 1.5 : 2;
      this.renderer = new THREE.WebGLRenderer({
        canvas: el, antialias: !this._coarse, alpha: false, powerPreference: 'high-performance'
      });
      // Bright clear-sky backdrop; subtle sunlit haze only at distance so the
      // foreground stays crisp and saturated while far hills melt into sky.
      this.renderer.setClearColor(0x8ad2f7, 1);
      if (THREE.sRGBEncoding !== undefined) this.renderer.outputEncoding = THREE.sRGBEncoding;
      // No tone mapping: keeps flat-shaded OSRS colours vivid and saturated
      // (ACES/Reinhard would desaturate the sunlit palette and dull the pop).
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = 1.0;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x8ad2f7);
      this.scene.fog = new THREE.Fog(0xd5efff, 2400, 5600);
      this.camera = new THREE.PerspectiveCamera(FOV, 1, 20, 6000);

      // Warm golden sunlight + bright sky/earth hemisphere fill. The sun
      // carries most of the light; the sky fill keeps shadowed faces readable
      // and gives shadows a fresh blue-green cast.
      this.hemi = new THREE.HemisphereLight(0xcfefff, 0xd2b985, 0.88);
      this.scene.add(this.hemi);
      this.dirLight = new THREE.DirectionalLight(0xffe9b8, 1.30);
      this.dirLight.castShadow = true;
      const sh = this.dirLight.shadow;
      const mapSize = this._coarse ? 1024 : 2048;
      const shHalf = this._coarse ? 1200 : 1450;
      sh.mapSize.set(mapSize, mapSize);
      sh.camera.left = -shHalf;
      sh.camera.right = shHalf;
      sh.camera.top = shHalf;
      sh.camera.bottom = -shHalf;
      sh.camera.near = 550;
      sh.camera.far = 3100;
      sh.bias = this._coarse ? -0.0004 : -0.00035;
      sh.normalBias = this._coarse ? 1.6 : 1.4;
      this._shadowTexel = (shHalf * 2) / mapSize;
      this._sunOffX = 760;
      this._sunOffY = 1500;
      this._sunOffZ = -420;
      this._haloBoost = 1;
      this._haloRad = 1;
      this.scene.add(this.dirLight);
      this.scene.add(this.dirLight.target);

      // Pooled point lights for warm fires, landmarks, portals and spell
      // impacts. The pool is fixed and small (phones get fewer slots); all
      // lights stay in the scene and unused slots idle at intensity 0, so
      // shader programs never recompile mid-raid.
      const lightCap = this._coarse ? 3 : 6;
      for (let li = 0; li < lightCap; li++) {
        const pl = new THREE.PointLight(0xffb050, 0, 1100, 2);
        pl.castShadow = false;
        pl.position.set(0, -500, 0);
        this.scene.add(pl);
        this._pointLights.push(pl);
      }

      this.worldGroup = new THREE.Group();
      this.propGroup = new THREE.Group();
      this.dynGroup = new THREE.Group();
      this.fxGroup = new THREE.Group();
      this.scene.add(this.worldGroup);
      this.scene.add(this.propGroup);
      this.scene.add(this.dynGroup);
      this.scene.add(this.fxGroup);

      initAtlas(this);
      this._atlasMat = _ATLAS.mats.mesh;
      this._dungeonMat = _DUNGEON ? _DUNGEON.mat : null;
      this._terrainMat = _ATLAS.mats['mesh-blend'];
      this.lambertVC = this._atlasMat;
      this._propMat = this._atlasMat;
      this._swayMat = makeSwayMat(false);
      initPropGeos();
      initTreeFadeMeshes(this);
      initEnemyGeos();
      initContainerGeos();
      initFxMeshes(this);
      initDynamicMeshes(this);

      this.ready = true;
    } catch (e) {
      this.ready = false;
    }
  };

  Scene3D.prototype.resize = function (W, H, dpr) {
    this._w = Math.max(1, W);
    this._h = Math.max(1, H);
    if (!this.ready || !this.renderer) return;
    try {
      const pr = Math.min(window.devicePixelRatio || 1, this._dprCap || 2);
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(this._w, this._h, false);
    } catch (e) { /* ignore */ }
    if (this._lastCam) this.syncCamera(this._lastCam);
  };

  // ------------------------------------------------------------ world setup
  Scene3D.prototype.clearWorld = function () {
    this._hideEnemyGlbs();
    for (let i = 0; i < this._worldMeshes.length; i++) {
      const m = this._worldMeshes[i];
      this.worldGroup.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material && m.material !== this.lambertVC && m.material !== this._dungeonMat) m.material.dispose();
    }
    this._worldMeshes.length = 0;
    this._clearStructMeshes();
    for (let i = 0; i < this._propMeshes.length; i++) {
      const m = this._propMeshes[i];
      this.propGroup.remove(m);
      // Chunk meshes share cached prop geometries and materials: don't dispose.
    }
    this._propMeshes.length = 0;
    for (let i = 0; i < this._vegMeshes.length; i++) {
      const m = this._vegMeshes[i];
      this.propGroup.remove(m);
      // Vegetation shares cached GLB/VEG_GEO geometries and materials.
      if (m.dispose) m.dispose();
    }
    this._vegMeshes.length = 0;
    if (this._fadeMeshes) {
      for (const k in this._fadeMeshes) {
        const fm = this._fadeMeshes[k];
        if (fm) fm.count = 0;
      }
    }
    this._fadeFrame = {};
    this._faded.length = 0;
    this._treeEntries.length = 0;
    this._treeChunks = {};
    this._fires.length = 0;
    this._hgrid = null;
    if (this._waterHeightTex) {
      if (this._waterHeightTex.dispose) this._waterHeightTex.dispose();
      this._waterHeightTex = null;
    }
    _bridgeH = null;
    PONDS = null;
    MUD_GRID = null;
    PAD_GRID = null;
    if (this._smokeParts) {
      for (let i = 0; i < this._smokeParts.length; i++) this._smokeParts[i].active = false;
    }
    if (this._shatterParts) {
      for (let i = 0; i < this._shatterParts.length; i++) this._shatterParts[i].active = false;
    }
    if (this.smokeMesh) this.smokeMesh.count = 0;
    if (this.shatterMesh) this.shatterMesh.count = 0;
    this._moteSeen = false;
  };

  Scene3D.prototype.setWorld = function (world) {
    if (!this.ready) return;
    if (this.world === world) return;
    this.clearWorld();
    this.world = world;
    if (!world) return;
    applyWorldEnvironment(this, world);
    if (world.isDungeon) {
      this._gridCols = 0; this._gridRows = 0; this._hgrid = null;
      buildDungeonGround(world, this);
    } else {
      buildRoadIndex(world);
      buildTerrainMesh(world, this);
      buildRoadMesh(world, this);
      buildWaterMesh(world, this);
      buildPadMesh(world, this);
      buildMudMesh(world, this);
      buildBridgeMesh(this);
      buildFootbridgeMeshes(world, this);
      buildFieldMesh(world, this);
      buildTownGround(world, this);
      buildTownWalls(world, this);
    }
    this._buildPropChunks(world);
    this._requestPropModels();
    this._buildFireList(world);
    if (!world.isDungeon) buildVegScatter(world, this);
  };

  // Remove the structure meshes (bridge, footbridges, town walls). Shared GLB
  // geometry/materials stay cached; hand-built fallback meshes own their
  // geometry and are disposed here.
  Scene3D.prototype._clearStructMeshes = function () {
    for (let i = 0; i < this._structMeshes.length; i++) {
      const m = this._structMeshes[i];
      this.worldGroup.remove(m);
      if (m.userData && m.userData.rsOwnGeo && m.geometry) m.geometry.dispose();
    }
    this._structMeshes.length = 0;
  };

  // Kick off loading for every prop, vegetation and structure model (each
  // loads once; the cache is shared across title/raid/dungeon worlds). When a
  // model settles the prop chunks, veg scatter and structures rebuild once so
  // the GLB geometry replaces the hand-built fallback.
  Scene3D.prototype._requestPropModels = function () {
    if (!RS.ModelLibrary || !RS.ModelLibrary.available) return;
    const self = this;
    const world = this.world;
    const isDungeon = !!(world && world.isDungeon);
    // Collect the unique model ids this world needs. Dungeon interiors only
    // load the dungeon models they place (walls, arches, pillars, braziers and
    // kind dressing) instead of every overworld prop/veg/structure model;
    // overworld worlds skip the dungeons/* family entirely.
    const ids = [];
    const seen = {};
    function want(id) {
      if (id && !seen[id]) { seen[id] = 1; ids.push(id); }
    }
    if (isDungeon) {
      const props = world.props || [];
      for (let i = 0; i < props.length; i++) {
        const p = props[i];
        if (!p || !p.key || p.fireOnly) continue;
        const spec = PROP_MODELS[p.key];
        if (spec && spec.model) want(spec.model);
      }
    } else {
      for (const key in PROP_MODELS) {
        if (key.indexOf('dungeons/') === 0) continue;
        const spec = PROP_MODELS[key];
        if (spec && spec.model) want(spec.model);
      }
      for (const type in VEG_MODELS) {
        const spec = VEG_MODELS[type];
        if (spec && spec.model) want(spec.model);
      }
      for (let i = 0; i < STRUCT_MODEL_IDS.length; i++) want(STRUCT_MODEL_IDS[i]);
    }
    // Load the batch in parallel and rebuild prop chunks + veg scatter + the
    // structure meshes once every still-pending model has settled (already-
    // cached models need no rebuild — setWorld built with them directly).
    const req = ++self._modelReqSeq;
    let pending = 0;
    const onSettled = function () {
      if (req !== self._modelReqSeq) return; // superseded by a newer world
      pending--;
      if (pending <= 0) self._propModelDirty = true;
    };
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const rec = RS.ModelLibrary.get(id);
      if (rec && rec.status !== 'loading') continue; // ready/error: no rebuild needed
      pending++;
      RS.ModelLibrary.load(id, onSettled);
    }
  };

  Scene3D.prototype.loadModel = function (id, cb) {
    if (!RS.ModelLibrary) return null;
    return RS.ModelLibrary.load(id, cb);
  };

  // Resolve the geometry, materials and canopy descriptor for a prop key:
  // staged GLB model when ready, hand-built GEO fallback while loading/failed.
  Scene3D.prototype._resolvePropAsset = function (key) {
    const spec = PROP_MODELS[key];
    if (spec && RS.ModelLibrary) {
      const rec = RS.ModelLibrary.get(spec.model);
      if (rec && rec.status === 'ready' && rec.kind === 'static' && rec.geometry) {
        const geo = rec.geometry;
        const sway = !!spec.sway;
        if (sway) RS.ModelLibrary.ensureFlex(geo, spec.sway, rec.bounds);
        let canopy = null;
        if (spec.canopy && rec.bounds) {
          const b = rec.bounds;
          const h = b.max.y - b.min.y;
          const halfXZ = ((b.max.x - b.min.x) + (b.max.z - b.min.z)) / 4;
          canopy = { y: spec.canopy.y * h, r: spec.canopy.r * halfXZ };
        }
        const mats = sway ? RS.ModelLibrary.swayMaterials(rec) : RS.ModelLibrary.materialsFor(rec);
        const fade = sway ? RS.ModelLibrary.fadeMaterials(rec) : null;
        return {
          geo: geo, mats: mats, fade: fade, canopy: canopy, model: true,
          material: mats ? (mats.length === 1 ? mats[0] : mats) : null,
          fadeMaterial: fade ? (fade.length === 1 ? fade[0] : fade) : null,
          origin: spec.origin || null
        };
      }
    }
    // Fallback for props whose GLB is still loading (or unavailable). Dungeon
    // dressing keys declare `fallback: null` so they simply stay hidden until
    // their model settles instead of showing a mismatched stand-in.
    const fb = spec ? (spec.fallback !== undefined ? spec.fallback : key) : key;
    if (fb === null) return null;
    let geo = GEO[fb];
    if (!geo && fb.indexOf('tree') !== -1) geo = GEO['props/tree-pine'];
    if (!geo) return null;
    const isTree = fb.indexOf('tree') !== -1;
    const mat = isTree
      ? (this._swayMat || (this._swayMat = makeSwayMat(false)))
      : (this._propMat || this._atlasMat || (this._propMat = new THREE.MeshLambertMaterial({ vertexColors: true })));
    return {
      geo: geo, mats: mat, fade: null, model: false,
      canopy: geo.userData && geo.userData.canopy ? geo.userData.canopy : null,
      material: mat, fadeMaterial: this._fadeMat, origin: null
    };
  };

  Scene3D.prototype._rebuildPropChunks = function () {
    const world = this.world;
    this._propModelDirty = false;
    if (!world || !this.ready) return;
    for (let i = 0; i < this._propMeshes.length; i++) {
      const m = this._propMeshes[i];
      this.propGroup.remove(m);
      if (m.dispose) m.dispose();
    }
    this._propMeshes.length = 0;
    this._buildPropChunks(world);
    // Vegetation InstancedMeshes bind the resolved GLB/VEG_GEO geometry and
    // material, so rebuild the scatter too when models settle.
    if (!world.isDungeon) {
      for (let i = 0; i < this._vegMeshes.length; i++) {
        const m = this._vegMeshes[i];
        this.propGroup.remove(m);
        if (m.dispose) m.dispose();
      }
      this._vegMeshes.length = 0;
      buildVegScatter(world, this);
      // Structures (river bridge, creek footbridges, town walls/towers/gates)
      // rebuild once their GLB models settle, swapping in for the GEO fallback.
      this._clearStructMeshes();
      buildBridgeMesh(this);
      buildFootbridgeMeshes(world, this);
      buildTownWalls(world, this);
    }
  };

  Scene3D.prototype._buildPropChunks = function (world) {
    const props = world.props || [];
    this._treeEntries = [];
    this._treeChunks = {};
    this._faded.length = 0;
    // Swap the ghost canopy copies to the resolved geometry/material for each
    // tree key (GLB model when ready, hand-built fallback otherwise).
    if (this._fadeMeshes) {
      for (const fk in this._fadeMeshes) {
        const fm = this._fadeMeshes[fk];
        const fres = this._resolvePropAsset(fk);
        if (!fres || !fres.geo) { fm.count = 0; continue; }
        fm.geometry = fres.geo;
        fm.material = fres.fadeMaterial || this._fadeMat || makeSwayMat(true);
        fm.count = 0;
      }
    }
    if (!props.length) return;
    const chunks = {};
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p || !p.key) continue;
      if (p.fireOnly) continue; // flame-only anchors (beacons, altars, pyres) carry no geometry
      const cx = Math.floor(p.x / CHUNK);
      const cy = Math.floor(p.y / CHUNK);
      const k = cx + '|' + cy;
      if (!chunks[k]) chunks[k] = [];
      chunks[k].push(p);
    }
    for (const k in chunks) {
      const list = chunks[k];
      const byKey = {};
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        let gkey = (p.key === 'props/tree-dead' && p.giant) ? 'props/tree-dead-giant' : p.key;
        if (!world.isDungeon) {
          const regionId = world.region && world.region.id ? world.region.id : '';
          const isDarkRegion = (regionId === 'foundry' || regionId === 'crypts');
          const bio = (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at(p.x, p.y) : null;
          const isNorthWild = (p.y < 5200) || (bio && (bio.id === 'highlands' || bio.id === 'mirebog')) || isDarkRegion;
          const isBorderBand = (p.y >= 4600 && p.y <= 5600) || isDarkRegion;
          if (isNorthWild) {
            if (gkey === 'props/lookout-ruin' || (gkey === 'props/watchtower' && (p.y < 4600 || isDarkRegion))) {
              gkey = 'props/wild-ruin-tower';
            } else if (gkey === 'props/shrine') {
              gkey = 'props/wild-bone-altar';
            } else if (gkey === 'props/ruin-pillar-tall' && hash(Math.floor(p.x), Math.floor(p.y), 91) < 0.55) {
              gkey = 'props/wild-obelisk';
            } else if (gkey === 'props/tree-dead' && hash(Math.floor(p.x), Math.floor(p.y), 93) < 0.65) {
              gkey = 'props/wild-dead-tree';
            } else if (gkey === 'props/ruin-pillar-short' && hash(Math.floor(p.x), Math.floor(p.y), 97) < 0.55) {
              gkey = 'props/wild-border-pillar';
            }
          }
          if (gkey === 'props/signpost' && isBorderBand && hash(Math.floor(p.x), Math.floor(p.y), 99) < 0.60) {
            gkey = 'props/wild-border-pillar';
          }
        }
        if (!byKey[gkey]) byKey[gkey] = [];
        byKey[gkey].push(p);
      }
      for (const key in byKey) {
        const res = this._resolvePropAsset(key);
        if (!res || !res.geo) continue;
        const geo = res.geo;
        const arr = byKey[key];
        const isTree = key.indexOf('tree') !== -1;
        const mat = res.material;
        const mesh = new THREE.InstancedMesh(geo, mat, arr.length);
        if (isTree) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false; // per-chunk culling via _updateChunkCulling
        const tintCol = new THREE.Color();
        const canopy = res.canopy;
        const origin = res.origin;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const gbs = geo.boundingSphere;
        const gcx = gbs.center.x, gcy = gbs.center.y, gcz = gbs.center.z, gr = gbs.radius;
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (let i = 0; i < arr.length; i++) {
          const p = arr[i];
          const x = p.x, z = p.y;
          const h = p.fixedY !== undefined ? p.fixedY : this.meshHeightRaw(x, z);
          let ry;
          const isWall = p.ruinWall || (key.indexOf('ruin-wall') !== -1);
          const isPillar = key.indexOf('ruin-pillar') !== -1 || key === 'props/wild-obelisk' || key === 'props/wild-border-pillar';
          const isBoulder = key.indexOf('boulder') !== -1;
          if (isWall) ry = -(p.rot || 0) + (p.flip ? Math.PI : 0);
          else if (isPillar) ry = -(p.rot || 0) + hash(Math.floor(x), Math.floor(z), 7) * 0.5 - 0.25;
          else if (isTree) ry = hash(Math.floor(x), Math.floor(z), 3) * TAU;
          else if (isBoulder) ry = hash(Math.floor(x), Math.floor(z), 5) * TAU;
          else ry = -(p.rot || 0);
          const s = p.scale || 1;
          // Recentered GLB models with an asymmetric bbox keep their authored
          // footprint point: shift the instance so the authored origin lands
          // at (x, z) after rotation and scale.
          let px = x, pz = z;
          if (origin) {
            const cosR = Math.cos(ry), sinR = Math.sin(ry);
            px = x + s * (origin[0] * cosR + origin[1] * sinR);
            pz = z + s * (-origin[0] * sinR + origin[1] * cosR);
          }
          instMat(mesh, i, px, h, pz, 0, ry, 0, s, s, s);
          const rw = gr * s;
          const icx = px + gcx * s, icy = h + gcy * s, icz = pz + gcz * s;
          if (icx - rw < minX) minX = icx - rw;
          if (icx + rw > maxX) maxX = icx + rw;
          if (icy - rw < minY) minY = icy - rw;
          if (icy + rw > maxY) maxY = icy + rw;
          if (icz - rw < minZ) minZ = icz - rw;
          if (icz + rw > maxZ) maxZ = icz + rw;
          // tint + gentle brightness jitter
          let r = 1, g = 1, b = 1;
          if (p.tint && p.tint.color) {
            hexToColor(p.tint.color, tintCol);
            const a = clamp((p.tint.alpha || 0) * 1.2, 0, 1);
            r = 1 + (tintCol.r - 1) * a;
            g = 1 + (tintCol.g - 1) * a;
            b = 1 + (tintCol.b - 1) * a;
          }
          const j = 0.94 + 0.12 * hash(Math.floor(x), Math.floor(z), 11);
          const cr = r * j, cg = g * j, cb = b * j;
          _col.setRGB(cr, cg, cb);
          mesh.setColorAt(i, _col);
          if (isTree && canopy) {
            const entry = {
              mesh: mesh, idx: i, geoKey: key,
              x: x, z: z, h: h, ry: ry, s: s,
              r: cr, g: cg, b: cb,
              canopyY: canopy.y, canopyR: canopy.r
            };
            this._treeEntries.push(entry);
            let bucket = this._treeChunks[k];
            if (!bucket) bucket = this._treeChunks[k] = [];
            bucket.push(entry);
          }
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.userData.rsBox = new THREE.Box3(
          new THREE.Vector3(minX, minY, minZ),
          new THREE.Vector3(maxX, maxY, maxZ)
        );
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        this.propGroup.add(mesh);
        this._propMeshes.push(mesh);
      }
    }
  };

  // Canopy occlusion fade: any tree on the camera side of the player whose
  // projected crown overlaps the player's screen box is swapped for a
  // translucent ghost copy (restoring the original the moment it clears).
  Scene3D.prototype._updateTreeFade = function (player) {
    const faded = this._faded;
    for (let i = 0; i < faded.length; i++) {
      const e = faded[i];
      instMat(e.mesh, e.idx, e.x, e.h, e.z, 0, e.ry, 0, e.s, e.s, e.s);
      e.mesh.instanceMatrix.needsUpdate = true;
    }
    faded.length = 0;

    const frame = this._fadeFrame;
    for (const k in frame) frame[k].length = 0;

    const entries = this._treeEntries;
    if (player && entries.length && this._fadeMeshes) {
      const p = this.playerScreen(player);
      if (p.ok) {
        const px = p.x;
        const pHeight = Math.abs(p.feetY - p.headY);
        const centerY = (p.headY + p.feetY) * 0.5;
        const halfH = pHeight * 0.5 + 6;
        const halfW = pHeight * 0.22 + 8;
        const cx = Math.floor(player.x / CHUNK);
        const cy = Math.floor(player.y / CHUNK);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const bucket = this._treeChunks[(cx + dx) + '|' + (cy + dy)];
            if (!bucket) continue;
            for (let i = 0; i < bucket.length; i++) {
              const e = bucket[i];
              // Only trees between the player and the camera (world y greater
              // than the player's; the camera sits at +y of the target).
              if (e.z <= player.y - 2) continue;
              const sCanopy = e.canopyR * e.s;
              if (Math.abs(e.x - player.x) > sCanopy + 220) continue;
              if (e.z - player.y > 1150) continue;
              const offY = e.canopyY * e.s;
              const out = this._projectWorld(e.x, e.h + offY, e.z, this._fadeOut);
              if (!out.ok) continue;
              const out2 = this._projectWorld(e.x + sCanopy, e.h + offY, e.z, this._fadeOut2);
              if (!out2.ok) continue;
              const rpx = Math.abs(out2.x - out.x);
              const nx = clamp(out.x, px - halfW, px + halfW);
              const ny = clamp(out.y, centerY - halfH, centerY + halfH);
              const ddx = out.x - nx, ddy = out.y - ny;
              if (ddx * ddx + ddy * ddy >= rpx * rpx) continue;
              const key = e.geoKey;
              let list = frame[key];
              if (!list) list = frame[key] = [];
              if (list.length >= FADE_CAP) continue;
              instMat(e.mesh, e.idx, e.x, e.h, e.z, 0, e.ry, 0, 0, 0, 0);
              e.mesh.instanceMatrix.needsUpdate = true;
              faded.push(e);
              list.push(e);
            }
          }
        }
      }
    }

    for (const key in this._fadeMeshes) {
      const fm = this._fadeMeshes[key];
      const list = frame[key];
      const n = list ? Math.min(list.length, FADE_CAP) : 0;
      fm.count = n;
      for (let i = 0; i < n; i++) {
        const e = list[i];
        instMat(fm, i, e.x, e.h, e.z, 0, e.ry, 0, e.s, e.s, e.s);
        _col.setRGB(e.r, e.g, e.b);
        fm.setColorAt(i, _col);
      }
      fm.instanceMatrix.needsUpdate = true;
      if (fm.instanceColor) fm.instanceColor.needsUpdate = true;
    }
  };

  Scene3D.prototype._buildFireList = function (world) {
    const props = world.props || [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p.fireType) continue;
      const h = this.meshHeightRaw(p.x, p.y);
      const isCamp = p.fireType === 'campfire';
      const s = p.scale || 0.4;
      const base = p.fireH !== undefined ? p.fireH : (isCamp ? 26 : 128) * s;
      // Fire glow pool sized to read clearly at 3D camera distances (campfires
      // get a wider warm pool than braziers, scaled up for landmarks/pyres).
      const glowR = Math.max(isCamp ? 110 : 70, (isCamp ? 250 : 150) * s * (p.glowMul || 1));
      this._fires.push({
        x: p.x, z: p.y, y: h, scale: s, type: p.fireType,
        ph: (i * 0.77 + 0.3) % TAU,
        base: base,
        glowR: glowR,
        smoke: !!p.smoke,
        big: !!p.smokeBig,
        // Landmark flames (tower beacons, shrine altars, signal-fire pyres)
        // get their own higher-reach landmark light candidate instead.
        // Dungeon braziers/campfires always stay ordinary room lights.
        landmark: !(world && world.isDungeon) && !!(p.smokeBig || (p.fireH || 0) >= 100)
      });
    }
  };

  // ------------------------------------------------------------ height sample
  // Interpolates the rendered terrain mesh triangles (O(1), no noise calls).
  Scene3D.prototype.meshHeightRaw = function (x, y) {
    if (!this._hgrid) return 0;
    const cols = this._gridCols, rows = this._gridRows;
    if (cols <= 0 || rows <= 0) return 0;
    let gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
    gx = clamp(gx, 0, cols - 1);
    gy = clamp(gy, 0, rows - 1);
    const fx = clamp(x / CELL - gx, 0, 1);
    const fy = clamp(y / CELL - gy, 0, 1);
    const stride = cols + 1;
    const h00 = this._hgrid[gy * stride + gx];
    const h10 = this._hgrid[gy * stride + gx + 1];
    const h01 = this._hgrid[(gy + 1) * stride + gx];
    const h11 = this._hgrid[(gy + 1) * stride + gx + 1];
    if (fx + fy <= 1) {
      return h00 + fx * (h10 - h00) + fy * (h01 - h00);
    }
    return fx * (h11 - h01) + fy * (h11 - h10) + (h10 + h01 - h11);
  };

  Scene3D.prototype.terrainY = function (x, y) {
    if (!this.world || this.world.isDungeon) return 0;
    return this.meshHeightRaw(x, y);
  };
  Scene3D.prototype.heightLoose = function (x, y) {
    return this.terrainY(x, y);
  };

  // ------------------------------------------------------------ camera
  Scene3D.prototype.syncCamera = function (cam) {
    if (!this.camera || !cam) return;
    this._lastCam = cam;
    const uz = cam.userZoom || 1;
    const cx = cam.x + (cam.shakeX || 0);
    const cy = cam.y + (cam.shakeY || 0);
    const dist = BASE_DIST / uz;
    const cam3 = this.camera;
    // Look at the ground height under the camera target so the target stays
    // centred on screen when crossing hills or sunken bog (3D terrain follow).
    const groundY = (this.world && !this.world.isDungeon && this._hgrid) ? this.meshHeightRaw(cx, cy) : 0;
    cam3.position.set(cx, groundY + dist * Math.sin(PITCH), cy + dist * Math.cos(PITCH));
    cam3.lookAt(cx, groundY, cy);
    cam3.fov = FOV;
    cam3.aspect = this._w / Math.max(1, this._h);
    cam3.updateProjectionMatrix();
    cam3.updateMatrixWorld(true);
    cam3.matrixWorldInverse.copy(cam3.matrixWorld).invert();
    this._vp.multiplyMatrices(cam3.projectionMatrix, cam3.matrixWorldInverse);
    this._camValid = true;
    this._pixelScale = (this._h / 2) / (dist * Math.tan(FOV * Math.PI / 360));

    // Sun follows the camera target, snapped to shadow-map texel increments so
    // shadow edges stay rock-steady with zero shimmering while walking.
    if (this.dirLight) {
      const texel = this._shadowTexel || 2;
      const sx = Math.round(cx / texel) * texel;
      const sz = Math.round(cy / texel) * texel;
      const ox = this._sunOffX !== undefined ? this._sunOffX : 760;
      const oy = this._sunOffY !== undefined ? this._sunOffY : 1500;
      const oz = this._sunOffZ !== undefined ? this._sunOffZ : -420;
      this.dirLight.position.set(sx + ox, groundY + oy, sz + oz);
      this.dirLight.target.position.set(sx, groundY, sz);
      this.dirLight.target.updateMatrixWorld();
      if (this.dirLight.shadow) this.dirLight.shadow.updateMatrices(this.dirLight);
    }
  };

  Scene3D.prototype.pixelScale = function () {
    return this._pixelScale || 1;
  };

  Scene3D.prototype.zoomBy = function (factor) {
    if (!this._lastCam || !this._lastCam.zoomBy) return 1;
    const v = this._lastCam.zoomBy(factor);
    const cam = this._lastCam;
    if (this.world && cam.clampTo) cam.clampTo(this.world, this._w, this._h);
    this.syncCamera(cam);
    return v;
  };

  Scene3D.prototype._projectWorld = function (x, wy, z, out) {
    const m = this._vp.elements;
    const wx = m[0] * x + m[4] * wy + m[8] * z + m[12];
    const wyv = m[1] * x + m[5] * wy + m[9] * z + m[13];
    const ww = m[3] * x + m[7] * wy + m[11] * z + m[15];
    if (!this._camValid || ww <= 0.001) {
      out.ok = false;
      out.x = 0; out.y = 0;
      return out;
    }
    const nx = wx / ww, ny = wyv / ww;
    out.x = (nx + 1) * 0.5 * this._w;
    out.y = (1 - ny) * 0.5 * this._h;
    out.ok = true;
    return out;
  };

  // Project a world position (with optional height above terrain) to screen px.
  Scene3D.prototype.screenAt = function (x, y, zOff, out) {
    const o = out || this._fOut;
    const wy = (this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(x, y)) + (zOff || 0);
    return this._projectWorld(x, wy, y, o);
  };

  Scene3D.prototype.playerScreen = function (p) {
    const out = this._pOut;
    const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(p.x, p.y);
    const m = this._vp.elements;
    // feet
    const fx = m[0] * p.x + m[4] * h + m[8] * p.y + m[12];
    const fy = m[1] * p.x + m[5] * h + m[9] * p.y + m[13];
    const fw = m[3] * p.x + m[7] * h + m[11] * p.y + m[15];
    // head
    const hy = h + PLAYER_H;
    const hx = m[0] * p.x + m[4] * hy + m[8] * p.y + m[12];
    const hyv = m[1] * p.x + m[5] * hy + m[9] * p.y + m[13];
    const hw = m[3] * p.x + m[7] * hy + m[11] * p.y + m[15];
    if (!this._camValid || hw <= 0.001 || fw <= 0.001) {
      out.ok = false; out.x = 0; out.y = 0; out.headY = 0; out.feetY = 0;
      return out;
    }
    out.x = (hx / hw + 1) * 0.5 * this._w;
    out.headY = (1 - hyv / hw) * 0.5 * this._h;
    out.feetY = (1 - fy / fw) * 0.5 * this._h;
    out.y = out.headY;
    out.ok = true;
    return out;
  };

  Scene3D.prototype.zoneScreen = function (z) {
    const out = this._zOut;
    const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(z.x, z.y);
    this._projectWorld(z.x, h, z.y, out);
    if (!out.ok) { out.radius = 0; return out; }
    const cx = out.x, cy = out.y;
    const r0 = z.radius || 84;
    const m = this._vp.elements;
    const nz = z.y - r0;
    const wx2 = m[0] * z.x + m[4] * h + m[8] * nz + m[12];
    const wyv2 = m[1] * z.x + m[5] * h + m[9] * nz + m[13];
    const ww2 = m[3] * z.x + m[7] * h + m[11] * nz + m[15];
    let r = 0;
    if (ww2 > 0.001) r = Math.abs(cy - (1 - wyv2 / ww2) * 0.5 * this._h);
    if (r <= 0) r = r0 * this._pixelScale * 0.85;
    out.x = cx; out.y = cy; out.radius = r; out.ok = true;
    return out;
  };

  Scene3D.prototype.enemyScreen = function (e) {
    const out = this._eOut;
    const info = ENEMY_INFO[e.kind] || { h: 66, hover: 0 };
    const s = e.scale || 1;
    const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(e.x, e.y);
    const zOff = info.h * s + (info.hover || 0) * s;
    const m = this._vp.elements;
    const wy = h + zOff;
    const wx = m[0] * e.x + m[4] * wy + m[8] * e.y + m[12];
    const wyv = m[1] * e.x + m[5] * wy + m[9] * e.y + m[13];
    const ww = m[3] * e.x + m[7] * wy + m[11] * e.y + m[15];
    if (!this._camValid || ww <= 0.001) {
      out.ok = false; out.x = 0; out.y = 0; out.headY = 0;
      return out;
    }
    out.x = (wx / ww + 1) * 0.5 * this._w;
    out.y = (1 - wyv / ww) * 0.5 * this._h;
    out.headY = out.y;
    out.ok = true;
    out.w = e.rank === 'boss' ? 88 : Math.max(24, Math.min(64, Math.round(44 * s)));
    return out;
  };

  // A single world point to screen px (convenience alias).
  Scene3D.prototype.projectPoint = function (x, y, zOff) {
    return this.screenAt(x, y, zOff, this._projOut);
  };

  Scene3D.prototype.containerScreen = function (con) {
    const out = this._cOut;
    const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(con.x, con.y);
    const top = containerTop(con);
    const m = this._vp.elements;
    const wyT = h + top;
    const wxT = m[0] * con.x + m[4] * wyT + m[8] * con.y + m[12];
    const wyvT = m[1] * con.x + m[5] * wyT + m[9] * con.y + m[13];
    const wwT = m[3] * con.x + m[7] * wyT + m[11] * con.y + m[15];
    const wxF = m[0] * con.x + m[4] * h + m[8] * con.y + m[12];
    const wyF = m[1] * con.x + m[5] * h + m[9] * con.y + m[13];
    const wwF = m[3] * con.x + m[7] * h + m[11] * con.y + m[15];
    if (!this._camValid || wwT <= 0.001 || wwF <= 0.001) {
      out.ok = false; out.x = 0; out.y = 0; out.topY = 0; out.feetY = 0;
      return out;
    }
    out.x = (wxT / wwT + 1) * 0.5 * this._w;
    out.topY = (1 - wyvT / wwT) * 0.5 * this._h;
    out.feetY = (1 - wyF / wwF) * 0.5 * this._h;
    out.y = out.topY;
    out.ok = true;
    return out;
  };

  // Project a world position to screen (alias for overlay code).
  Scene3D.prototype.project = function (x, y, zOff) {
    return this.screenAt(x, y, zOff, this._projOut);
  };

  // Screen px → world ground position under the cursor (ray vs terrain).
  Scene3D.prototype.screenToWorld = function (sx, sy) {
    if (!this.camera || !this._camValid) return null;
    const W = this._w, H = this._h;
    const nx = (sx / W) * 2 - 1;
    const ny = -(sy / H) * 2 + 1;
    this._rayDir.set(nx, ny, 0.5);
    // Unproject the far-ish point to world space, then build the ray.
    const dir = this._rayDir;
    dir.x = dir.x * 2 - 1; dir.y = dir.y * 2 - 1;
    // Vector3.unproject expects NDC in [-1,1]; we already have nx, ny.
    dir.set(nx, ny, 0.5).unproject(this.camera);
    this._rayOrigin.setFromMatrixPosition(this.camera.matrixWorld);
    dir.sub(this._rayOrigin);
    if (dir.y >= -0.0001) return null;
    // Iterate the ray against the terrain height field (2-4 passes converge).
    let guessY = this.world && !this.world.isDungeon ? this.meshHeightRaw(this._rayOrigin.x, this._rayOrigin.z) : 0;
    // Start from the ground directly below the camera.
    let t = (guessY - this._rayOrigin.y) / dir.y;
    let px = this._rayOrigin.x + dir.x * t;
    let py = this._rayOrigin.z + dir.z * t;
    for (let i = 0; i < 4; i++) {
      const wy = (this.world && !this.world.isDungeon) ? this.meshHeightRaw(px, py) : 0;
      t = (wy - this._rayOrigin.y) / dir.y;
      px = this._rayOrigin.x + dir.x * t;
      py = this._rayOrigin.z + dir.z * t;
    }
    if (this.world) {
      px = clamp(px, 0, this.world.w);
      py = clamp(py, 0, this.world.h);
    }
    return { x: px, y: py };
  };

  // ------------------------------------------------------------ instancing helpers
  function setInstMat(mesh, i, x, y, z, rx, ry, rz, sx, sy, sz) {
    _eul.set(rx || 0, ry || 0, rz || 0, 'YXZ');
    _quat.setFromEuler(_eul);
    _pos.set(x, y, z);
    _scl.set(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz);
    _mat4.compose(_pos, _quat, _scl);
    mesh.setMatrixAt(i, _mat4);
  }
  const instMat = setInstMat;

  // Same as setInstMat but with an explicit quaternion (used to billboard
  // glowing FX quads toward the camera).
  function setInstMatQuat(mesh, i, x, y, z, quat, sx, sy, sz) {
    _pos.set(x, y, z);
    _scl.set(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz);
    _mat4.compose(_pos, quat, _scl);
    mesh.setMatrixAt(i, _mat4);
  }

  function setInstColor(mesh, i, r, g, b) {
    _col.setRGB(r, g, b);
    mesh.setColorAt(i, _col);
  }

  // ------------------------------------------------------------ dynamic update
  Scene3D.prototype._updateFlames = function (time) {
    const mesh = this.flameMesh;
    if (!mesh) return;
    const fires = this._fires;
    let n = 0;
    for (let i = 0; i < fires.length; i++) {
      const f = fires[i];
      const pulse = 0.86 + 0.18 * Math.sin(time * 5.3 + f.ph) + 0.06 * Math.sin(time * 11.7 + f.ph * 2.1);
      const s = f.scale * pulse;
      const baseY = f.y + f.base;
      // outer flame + core flame
      setInstMat(mesh, n, f.x, baseY, f.z, 0, time * 1.2 + f.ph, 0, s, s, s);
      setInstColor(mesh, n, 1.0, 0.9, 0.75);
      n++;
      if (n < mesh.instanceMatrix.count) {
        setInstMat(mesh, n, f.x + Math.sin(time * 1.7 + f.ph) * s * 2, baseY - s * 1.5, f.z + Math.cos(time * 1.3 + f.ph) * s * 2, 0, time * 1.9 + f.ph * 1.3, 0, s * 0.62, s * 0.7, s * 0.62);
        setInstColor(mesh, n, 1.0, 0.96, 0.72);
        n++;
      }
      if (n >= mesh.instanceMatrix.count) break;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  Scene3D.prototype._updatePlayer = function (player, time) {
    if (!this.playerRig && !player) return;
    let r = this.playerRig;
    if (!player) { if (r) r.root.visible = false; return; }
    r = this._ensurePlayerRig(player);
    r.root.visible = true;

    let dt = 0;
    if (r.lastTime >= 0 && time >= r.lastTime) dt = Math.min(0.1, time - r.lastTime);
    r.lastTime = time;

    const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(player.x, player.y);
    const angle = player.angle || 0;
    const dead = !player.alive;
    const collapse = dead ? smooth01(clamp((player.deathT || 0) / 0.5, 0, 1)) : 0;
    const speed = Math.hypot(player.vx || 0, player.vy || 0);
    r.stride = U.damp(r.stride, clamp(speed / 252, 0, 1.5), 9, dt);
    if (r.stride < 0.005) r.stride = 0;

    // Root placement: yaw around Y so local +x points along the 2D facing.
    r.root.position.set(player.x, h, player.y);
    r.root.quaternion.setFromAxisAngle(_Y, -angle);

    // Shoulders lead the turn toward the aim/movement direction.
    const yawDelta = U.angleDiff(angle, player.targetAngle || angle);
    r.turnTwist = U.damp(r.turnTwist, clamp(yawDelta * 0.35, -0.45, 0.45), 14, dt);

    // Action timing (actionT counts down from actionDur).
    let actionName = null, elapsed = 0, dur = 0.44, p = 0;
    if (!dead && player.actionAnim && player.actionT > 0) {
      actionName = player.actionAnim;
      dur = player.actionDur || 0.44;
      elapsed = Math.max(0, dur - player.actionT);
      p = clamp(elapsed / dur, 0, 1);
    }

    // ---- home-grown GLB hero ------------------------------------------------
    // The rig is driven by its AnimationMixer: gait blend by stride, action
    // clip synced to the combat timer, hit flinch overlay and death collapse.
    if (r.isHero) {
      r.root.quaternion.setFromAxisAngle(_Y, -(angle + r.turnTwist));
      updateHeroPlayer(r, player, time, dt, dead, actionName, elapsed, dur);
      return;
    }

    const wobj = r.weaponObj;
    const weapon = player.weapon || {};
    const flash = weapon.flash || 0;
    const kick = weapon.kick || 0;
    const wdef = weapon.def || null;
    const wkind = wobj ? wobj.kind : ((wdef && wdef.kind) || 'magic');
    const isBow = wkind === 'ranged';
    const hasShield = !!r.shieldMesh;

    // ---- bow draw/release timing -------------------------------------------
    let bowDraw = 0, bowSnap = -1, arrowOn = false;
    if (isBow && wobj) {
      const releaseT = 0.13;
      if (actionName === 'cast') {
        const prev = r.bowPrevElapsed;
        if (elapsed >= releaseT) {
          bowSnap = elapsed - releaseT;
          if (prev >= 0 && prev < releaseT) r.bowRecoil = 1;
        } else {
          bowDraw = smooth01(clamp(elapsed / releaseT, 0, 1));
          arrowOn = true;
        }
        r.bowPrevElapsed = elapsed;
      } else {
        r.bowPrevElapsed = -1;
      }
    } else {
      r.bowPrevElapsed = -1;
    }
    r.bowRecoil = Math.max(0, r.bowRecoil - dt * 7);

    // ---- action curves -------------------------------------------------------
    let meleeWind = 0, meleeSwing = 0;
    let castThrust = 0, castRaise = 0;
    if (actionName === 'melee') {
      meleeWind = smooth01(clamp(p / 0.28, 0, 1)) * (1 - smooth01(clamp((p - 0.24) / 0.16, 0, 1)));
      meleeSwing = smooth01(clamp((p - 0.24) / 0.38, 0, 1)) * (1 - smooth01(clamp((p - 0.7) / 0.2, 0, 1)));
    } else if (actionName === 'cast') {
      const rise = smooth01(clamp(p / 0.26, 0, 1));
      const fall = smooth01(clamp((p - 0.26) / 0.7, 0, 1));
      castThrust = rise * (1 - fall);
      castRaise = rise * (1 - fall * 0.85);
    }

    // ---- hit flinch ----------------------------------------------------------
    let flinch = 0, flinchFwd = 0, flinchSide = 0;
    if (!dead && player.hitAnimT > 0) {
      flinch = clamp(player.hitAnimT / 0.222, 0, 1);
      const rel = (player.hitDir || 0) - angle;
      flinchFwd = Math.cos(rel) * flinch;
      flinchSide = Math.sin(rel) * flinch;
    }

    // Hurt tint: red flash on the rig material.
    const hurt = dead ? 0 : clamp((player.hurtFlash || 0) * 1.1, 0, 1);
    r.mat.color.setRGB(1, 1 - hurt * 0.45, 1 - hurt * 0.45);

    // ---- weapon glow / floating implements -----------------------------------
    if (wobj) {
      const glowBase = wobj.floatMesh ? 0.30 : 0.0;
      const pulse = wobj.floatMesh ? (0.5 + 0.5 * Math.sin(time * 2.4)) * 0.08 : 0;
      const op = clamp(glowBase + pulse + flash * 0.85, 0, 1);
      if (wobj.glowMat) wobj.glowMat.opacity = op;
      if (wobj.glowMesh) {
        wobj.glowMesh.visible = op > 0.02;
        const gs = 1 + flash * 0.7 + (wobj.floatMesh ? pulse * 0.6 : 0);
        wobj.glowMesh.scale.setScalar(gs);
      }
      if (wobj.floatMesh && wobj.floatBase) {
        const t = wobj.tpl.float;
        const bobF = Math.sin(time * t.bobRate) * t.bobAmp;
        wobj.floatMesh.position.set(wobj.floatBase.x, wobj.floatBase.y + bobF, wobj.floatBase.z);
        wobj.floatMesh.rotation.set(0, time * t.spin, 0);
        if (wobj.glowMesh) {
          wobj.glowMesh.position.set(wobj.floatBase.x + t.glowPos.x, wobj.floatBase.y + bobF + t.glowPos.y, wobj.floatBase.z + t.glowPos.z);
        }
      }
    }
    if (wobj && wobj.kind === 'ranged') {
      // Bow string + nocked arrow geometry (local to the bow group).
      const restX = BOW_TIP_X;
      const drawnX = restX - BOW_DRAW;
      let nx = restX;
      if (arrowOn) {
        nx = restX - BOW_DRAW * bowDraw;
      } else if (bowSnap >= 0) {
        const k = clamp(bowSnap / 0.13, 0, 1);
        const snap = 1 - Math.pow(1 - k, 3);
        nx = drawnX + (restX - drawnX) * snap + 4.2 * Math.sin(k * Math.PI) * (1 - k);
      }
      wobj.bowNockX = nx;
      const tipX = wobj.bowTips.x, tipY = wobj.bowTips.y;
      for (let side = -1; side <= 1; side += 2) {
        const str = side < 0 ? wobj.bowStringTop : wobj.bowStringBottom;
        if (!str) continue;
        _pv1.set(nx - tipX, 0 - tipY * side, 0);
        const len = _pv1.length();
        _pv1.multiplyScalar(1 / Math.max(0.001, len));
        _pv2.set((tipX + nx) * 0.5, tipY * side * 0.5, 0);
        str.position.copy(_pv2);
        _pq3.setFromUnitVectors(_Y, _pv1);
        str.quaternion.copy(_pq3);
        str.scale.set(1, len, 1);
      }
      if (wobj.arrow) {
        wobj.arrow.visible = arrowOn;
        wobj.arrow.position.set(nx + 2, 0, 0);
      }
    }

    // ---- death pose -----------------------------------------------------------
    if (dead) {
      const c = collapse;
      // Forward (prone) collapse: hips sink to the ground and the torso
      // pitches forward, so the pack/shield stay above the body rather than
      // being buried under it. Knees fold behind with the lower legs kicked up.
      // The hip drop lags the fold (c^2) so the legs fold out from under the
      // body before it lands instead of punching through the ground.
      const hipsY = PLAYER_HIP_Y - 72 * c * c;
      r.hips.position.set(0, hipsY, 0);
      r.hips.rotation.set(0.06 * c, 0, -1.42 * c);
      r.headGroup.rotation.set(0, 0, -0.75 * c);
      r.hipL.position.set(0, hipsY, -11);
      r.hipR.position.set(0, hipsY, 11);
      r.hipL.rotation.set(0, 0, -1.4 * c);
      r.hipR.rotation.set(0, 0, -1.38 * c);
      r.kneeL.rotation.set(0, 0, -1.1 * c);
      r.kneeR.rotation.set(0, 0, -1.14 * c);
      // Arms splay out to the sides, hands resting on the ground, blending
      // from the standing arm pose so the fall starts smoothly. (No forward
      // bend: in the prone torso torso +X is world-down, so a positive shoulder
      // rz would drive the arms through the ground.)
      const armK = 1 - c;
      r.shoulderL.rotation.set(0.16 * armK + 0.8 * c * c, 0, 0.6 * armK);
      r.shoulderR.rotation.set(-0.16 * armK - 0.8 * c * c, 0, 0.7 * armK);
      r.elbowL.rotation.set(0, 0, 0.8 * armK + 0.2 * c * c);
      r.elbowR.rotation.set(0, 0, 0.7 * armK + 0.15 * c * c);
      r.handL.rotation.set(0, 0, 0);
      r.handR.rotation.set(0, 0, 0);
      if (wobj && wobj.glowMesh) wobj.glowMesh.visible = false;
      // Flat-on-the-ground hand orientation: local +X points forward along
      // world +x, local +Y sideways (+world z) and local +Z straight down.
      const cp = Math.cos(1.42 * c), sp = Math.sin(1.42 * c);
      _mat4.makeBasis(
        _pv1.set(cp, sp, 0),
        _pv2.set(0, 0, 1),
        _pv3.set(sp, -cp, 0)
      );
      _pq4.setFromRotationMatrix(_mat4);
      if (wobj && wobj.kind !== 'ranged' && r.weaponHand === 'R') {
        // Blend from the standing rest grip to the flat-on-the-ground grip as
        // the collapse progresses, so there is no pop at the start of the fall.
        _pq5.setFromEuler(_pe2.set(0, -0.22, 0.34, 'YXZ'));
        _pq5.slerp(_pq4, c);
        _pq1.multiplyQuaternions(r.shoulderR.quaternion, r.elbowR.quaternion);
        _pq2.copy(_pq1).invert().multiply(_pq5);
        r.handR.quaternion.copy(_pq2);
        wobj.group.rotation.y = weaponDeathTilt(wobj.tpl) * c;
      } else if (wobj && wobj.kind === 'ranged' && r.weaponHand === 'L') {
        _pq5.setFromEuler(_pe2.set(0, 0.10, 0.06, 'YXZ'));
        _pq5.slerp(_pq4, c);
        _pq1.multiplyQuaternions(r.shoulderL.quaternion, r.elbowL.quaternion);
        _pq2.copy(_pq1).invert().multiply(_pq5);
        r.handL.quaternion.copy(_pq2);
      }
      // Floating implements (orb / tome) settle onto the ground beside the hand,
      // blending from their hovering pose so nothing jumps at the start of the fall.
      if (wobj && wobj.floatMesh && wobj.tpl.float) {
        const fm = wobj.floatMesh;
        const t = wobj.tpl.float;
        const gyRel = wobj.group.getWorldPosition(_pv1).y - h;
        // World-up axis expressed in the weapon group's local frame, so the
        // resting height is right even with the prone torso's roll tilt.
        _pq2.copy(wobj.group.getWorldQuaternion(_pq1)).invert();
        _pv2.set(0, 1, 0).applyQuaternion(_pq2);
        let restH = 8.75;
        let restRotX = 0;
        if (wobj.icon === 'tome') {
          restRotX = -Math.PI / 2;        // lay the book flat, pages up
          restH = 1.7;                    // bottom cover rests on the ground
        }
        const px = t.pos.x, py = t.pos.y;
        const pz = (restH - gyRel - px * _pv2.x - py * _pv2.y) / _pv2.z;
        _pv3.copy(fm.position);
        _pq3.copy(fm.quaternion);
        _pv4.set(px, py, pz);
        _pq4.setFromEuler(_pe3.set(restRotX, 0, 0, 'YXZ'));
        fm.position.copy(_pv3).lerp(_pv4, c);
        fm.quaternion.copy(_pq3).slerp(_pq4, c);
      }
      if (r.shieldMesh) {
        if (r.shieldMesh.parent === r.shieldHolder) {
          // Blend the shield's torso-space orientation from the standing rest
          // pose (yaw 0.26, pitch 0.04) to the prone rest pose.
          _pq5.setFromEuler(_pe1.set(0, 0.26 + 0.14 * c, 0.04 - 0.34 * c, 'YXZ'));
          _pq1.multiplyQuaternions(r.shoulderL.quaternion, r.elbowL.quaternion);
          _pq2.copy(_pq1).invert().multiply(_pq5);
          r.shieldHolder.quaternion.copy(_pq2);
        }
      }
      // The cloak drapes over the fallen back down to the ground.
      r.cloakGroup.rotation.set(0, 0, 0.82 * c);
      r.cloakGroup.position.set(-19, 42, 0);
      return;
    }

    // ======================= alive pose =========================================
    // Clear any death-pose weapon tilt / floating-implement rest state.
    if (wobj) wobj.group.rotation.y = 0;
    const s = clamp(r.stride, 0, 1.5);
    const strideAmt = Math.min(s, 1);
    const runLean = clamp((s - 0.85) / 0.55, 0, 1);
    const wp = player.walkPhase || 0;
    const breathing = Math.sin(time * 1.9);
    const idleSway = Math.sin(time * 1.25);
    const bob = breathing * 1.5 - (0.5 - 0.5 * Math.cos(wp * 2)) * 4.0 * strideAmt;

    const hipSwing = Math.sin(wp) * 0.42 * strideAmt;
    const hipSwingR = -hipSwing;
    // Knee flexion peaks while each leg swings forward under the body:
    // the left leg swings forward around wp=0, the right leg around wp=PI.
    const bendL = 0.08 + 0.55 * strideAmt * Math.max(0, Math.cos(wp));
    const bendR = 0.08 + 0.55 * strideAmt * Math.max(0, -Math.cos(wp));

    // ---- hips / torso -------------------------------------------------------
    const hipsY = PLAYER_HIP_Y + bob;
    r.hips.position.set(0, hipsY, 0);
    const leanFwd = 0.05 * strideAmt + 0.15 * runLean - flinchFwd * 0.4;
    const leanSide = flinchSide * 0.35 - Math.sin(wp) * 0.03 * strideAmt;
    const meleeTwist = actionName === 'melee' ? (-0.38 * meleeWind + 0.5 * meleeSwing) : 0;
    r.hips.rotation.set(leanSide, -r.turnTwist + meleeTwist, -leanFwd + (meleeWind * 0.08 - meleeSwing * 0.1));

    // ---- legs ---------------------------------------------------------------
    r.hipL.position.set(0, hipsY, -11);
    r.hipR.position.set(0, hipsY, 11);
    r.hipL.rotation.set(0, 0, hipSwing);
    r.hipR.rotation.set(0, 0, hipSwingR);
    r.kneeL.rotation.set(0, 0, -bendL);
    r.kneeR.rotation.set(0, 0, -bendR);

    // ---- head ---------------------------------------------------------------
    r.headGroup.position.set(0, PLAYER_HEAD_Y, 0);
    r.headGroup.rotation.set(
      Math.sin(time * 0.9) * 0.03 + flinchSide * 0.12 - meleeSwing * 0.14 + castThrust * 0.06,
      Math.sin(time * 0.7) * 0.06 + r.turnTwist * 0.5 + (actionName === 'melee' ? 0.5 * meleeWind - 0.38 * meleeSwing : 0),
      -0.04 * strideAmt - 0.08 * runLean + 0.10 * flinchFwd + Math.sin(time * 1.9) * 0.02
    );

    // ---- cloak sway (trails backward with stride; gentle idle flutter) ------
    const cloakTrail = strideAmt * 0.30 + runLean * 0.22;
    const cloakSway = Math.sin(time * 1.7) * 0.05;
    r.cloakGroup.rotation.set(Math.sin(time * 1.3) * 0.04, 0, -0.04 + cloakSway - cloakTrail + meleeSwing * 0.1);
    r.cloakGroup.position.set(-19, 42 + breathing * 0.6, 0);

    // ---- arms ---------------------------------------------------------------
    const armSwing = Math.sin(wp) * 0.24 * strideAmt;
    const idleArm = Math.sin(time * 1.9 + 0.6) * 0.02;

    // Right arm (weapon arm for melee/magic; free arm for ranged).
    const rShoulderRx = -0.16;
    const rShoulderRzBase = 0.70 + idleArm;
    const rElbowRzBase = 0.70;

    if (isBow) {
      // Free right arm: relaxed forward, swings a little with the stride.
      r.shoulderR.rotation.set(rShoulderRx, 0, 0.28 + armSwing + idleArm);
      r.elbowR.rotation.set(0, 0, 0.85 - Math.max(0, armSwing) * 0.25);
      r.handR.rotation.set(0, 0, 0);
    } else if (actionName === 'melee') {
      // Windup: arm pulls back and up; swing: sweeps forward across the body;
      // settle: returns to rest.
      const windRz = rShoulderRzBase + 0.65 * meleeWind - 0.35 * meleeSwing;
      const windRx = rShoulderRx - 0.3 * meleeWind - 0.12 * meleeSwing;
      const windElbow = rElbowRzBase + 0.5 * meleeWind - 0.45 * meleeSwing;
      r.shoulderR.rotation.set(windRx, 0, windRz + armSwing * 0.35);
      r.elbowR.rotation.set(0, 0, windElbow);
      r.handR.rotation.set(0, 0, 0);
    } else if (actionName === 'cast') {
      const thrustRz = 0.2 * castThrust + 0.1 * castRaise;
      const thrustRx = -0.3 * castThrust - 0.12 * castRaise;
      r.shoulderR.rotation.set(rShoulderRx + thrustRx, 0, rShoulderRzBase + thrustRz + armSwing * 0.25);
      r.elbowR.rotation.set(0, 0, rElbowRzBase + 0.4 * castThrust + 0.1 * castRaise);
      r.handR.rotation.set(0, 0, 0);
    } else {
      r.shoulderR.rotation.set(rShoulderRx - kick * 0.06, 0, rShoulderRzBase + armSwing * 0.35 - kick * 0.1);
      r.elbowR.rotation.set(0, 0, rElbowRzBase - kick * 0.08);
      r.handR.rotation.set(0, 0, 0);
    }

    // Left arm: shield carry (melee/magic) or bow hold (ranged).
    if (isBow) {
      r.shoulderL.rotation.set(-0.32, 0, 1.10 - 0.12 * r.bowRecoil);
      r.elbowL.rotation.set(0, 0, 0.50 + 0.10 * r.bowRecoil);
      r.handL.rotation.set(0, 0, 0);
    } else if (actionName === 'melee') {
      const lRx = 0.16 + 0.5 * meleeSwing * 0.5 + 0.35 * meleeWind;
      r.shoulderL.rotation.set(lRx, 0, 0.55 - armSwing * 0.3 + 0.2 * meleeSwing - 0.1 * meleeWind);
      r.elbowL.rotation.set(0, 0, 0.75 + 0.2 * meleeSwing + 0.25 * meleeWind);
      r.handL.rotation.set(0, 0, 0);
    } else if (actionName === 'cast') {
      r.shoulderL.rotation.set(0.16 + 0.2 * castRaise, 0, 0.6 + armSwing * 0.2 + 0.25 * castRaise);
      r.elbowL.rotation.set(0, 0, 0.8 - 0.1 * castThrust);
      r.handL.rotation.set(0, 0, 0);
    } else {
      r.shoulderL.rotation.set(0.16 + kick * 0.04, 0, 0.6 - armSwing * 0.25 + kick * 0.08);
      r.elbowL.rotation.set(0, 0, 0.8);
      r.handL.rotation.set(0, 0, 0);
    }

    // ---- hand/weapon/shield orientations (torso-space) -----------------------
    // Compute limb quaternions in torso space: shoulder.quaternion and the
    // combined shoulder*elbow quaternion.
    if (isBow && wobj) {
      // Bow hand orientation in torso space (pitch dips slightly on release).
      _pq4.setFromEuler(_pe1.set(0, 0.10, 0.06 - r.bowRecoil * 0.14, 'YXZ'));
      _pq1.multiplyQuaternions(r.shoulderL.quaternion, r.elbowL.quaternion);
      _pq2.copy(_pq1).invert().multiply(_pq4);
      r.handL.quaternion.copy(_pq2);

      // Chain the left arm to find the bow grip and the string nock in torso space.
      // shoulder pivot is (0, 40, -23).
      _pv4.copy(PLAYER_SHOULDER_L);
      _pv5.set(0, -PLAYER_UPPER, 0).applyQuaternion(r.shoulderL.quaternion);
      _pv4.add(_pv5); // elbow position
      _pv5.set(0, -PLAYER_FOREARM, 0).applyQuaternion(_pq1); // wrist offset (qS*qE)
      _pv4.add(_pv5); // wrist position
      _pv6.set(0, -3.2, 0).applyQuaternion(_pq4);
      _pv4.add(_pv6); // bow grip position
      // Nock: bow-local (nockX, 0, 0)
      _pv6.set(wobj.bowNockX, 0, 0).applyQuaternion(_pq4);
      _pv4.add(_pv6); // nock position in torso space

      // Two-bone IK for the right arm to put the drawing hand on the nock.
      // hint: elbow hangs below the line to the target
      solvePlayerArmIK(PLAYER_SHOULDER_R, _pv4, PLAYER_UPPER, PLAYER_FOREARM, _DOWN, _pq3, _pq4);
      r.shoulderR.quaternion.copy(_pq3);
      r.elbowR.quaternion.copy(_pq4);
      _pq1.multiplyQuaternions(_pq3, _pq4);
      _pq2.copy(_pq1).invert().multiply(_pq5.setFromEuler(_pe2.set(0, 0.25, 0.35, 'YXZ')));
      r.handR.quaternion.copy(_pq2);

      // Shield slung on the back (no hand-relative compensation).
    } else if (wobj) {
      // Weapon hand (right) orientation in torso space.
      let wy = -0.22, wpitch = 0.34;
      if (actionName === 'melee') {
        wy = -0.22 - 0.55 * meleeWind + 0.95 * meleeSwing;
        wpitch = 0.34 + 0.9 * meleeWind - 0.62 * meleeSwing;
      } else if (actionName === 'cast') {
        wy = -0.22 - 0.05 * castThrust;
        wpitch = 0.34 + 0.45 * castRaise + 0.35 * castThrust - 0.12 * kick;
      } else {
        wpitch = 0.34 - 0.06 * kick;
      }
      _pq4.setFromEuler(_pe1.set(0, wy, wpitch, 'YXZ'));
      _pq1.multiplyQuaternions(r.shoulderR.quaternion, r.elbowR.quaternion);
      _pq2.copy(_pq1).invert().multiply(_pq4);
      r.handR.quaternion.copy(_pq2);

      // Shield on the left forearm (if armored & not ranged).
      if (hasShield && r.shieldMesh.parent === r.shieldHolder) {
        const syaw = 0.26 - 0.3 * meleeSwing + 0.18 * meleeWind;
        _pq5.setFromEuler(_pe2.set(0, syaw, 0.04 - 0.12 * meleeSwing + 0.06 * meleeWind, 'YXZ'));
        _pq1.multiplyQuaternions(r.shoulderL.quaternion, r.elbowL.quaternion);
        _pq2.copy(_pq1).invert().multiply(_pq5);
        r.shieldHolder.quaternion.copy(_pq2);
      }
    } else {
      // No weapon object (shouldn't happen) — keep hands neutral.
      r.handR.rotation.set(0, 0, 0);
      r.handL.rotation.set(0, 0, 0);
    }
  };

  Scene3D.prototype._finishEnemyRig = function (entry) {
    const n = entry.n;
    for (const key in entry.parts) {
      const mesh = entry.parts[key];
      mesh.count = n;
      mesh.visible = n > 0;
      if (n > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
    for (let i = 0; i < entry.legMeshes.length; i++) {
      const mesh = entry.legMeshes[i];
      mesh.count = n;
      mesh.visible = n > 0;
      if (n > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
    if (entry.rankMesh) {
      const rn = entry.rankN;
      entry.rankMesh.count = rn;
      entry.rankMesh.visible = rn > 0;
      if (rn > 0) {
        entry.rankMesh.instanceMatrix.needsUpdate = true;
        if (entry.rankMesh.instanceColor) entry.rankMesh.instanceColor.needsUpdate = true;
      }
    }
  };

  Scene3D.prototype._enemyDt = function (time) {
    const prev = this._enemyTime;
    let dt = prev === undefined ? 0.016 : time - prev;
    if (!(dt > 0) || dt > 0.25) dt = 0.016;
    this._enemyTime = time;
    return dt;
  };

  // Per-instance colour helper for enemy part meshes (linear RGB).
  function setEnemyInstColor(mesh, i, r, g, b) {
    _emCol.setRGB(r, g, b);
    mesh.setColorAt(i, _emCol);
  }

  Scene3D.prototype._updateEnemies = function (combat, time) {
    const rigs = this.enemyRigs;
    for (const k in rigs) { rigs[k].n = 0; rigs[k].rankN = 0; }
    if (!this.enemyGlbs) this.enemyGlbs = {};
    if (!combat) {
      for (const k in rigs) this._finishEnemyRig(rigs[k]);
      this._hideEnemyGlbs();
      return;
    }
    const list = combat.enemies || [];
    const indoor = !!(this.world && this.world.isDungeon);
    const dt = this._enemyDt(time);
    const canCull = this._camValid && this._cullFrustum;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.removed || !e.kind) continue;
      const rig = ENEMY_RIGS[e.kind] || ENEMY_RIGS.golem;
      const info = ENEMY_INFO[e.kind] || ENEMY_INFO.golem;
      const s = e.scale || 1;
      const dead = !e.alive;
      const hover = info.hover || 0;
      const h = indoor ? 0 : this.meshHeightRaw(e.x, e.y);

      // Cheap per-enemy gait clock (advanced even when off-screen so motion
      // resumes smoothly as the enemy scrolls into view).
      let a = e._a;
      if (!a) a = e._a = { wp: e.phase || 0, stride: 0 };
      const speed = Math.hypot(e.vx || 0, e.vy || 0);
      a.stride = U.damp(a.stride, clamp(speed / 120, 0, 1.25), 9, dt);
      a.wp += speed * dt * 0.052;

      // Frustum cull: skip enemies outside the camera view. A heavy enemy
      // winding up keeps its ground telegraph alive even if its body is just
      // off-screen, because the slam zone sits near the player.
      if (canCull) {
        const windingHeavy = !dead && enemyHeavyKind(e.kind) && e.windup >= 0;
        if (!windingHeavy) {
          const cullR = (rig.cullR || 48) * ENEMY_SCALE * s + 18;
          const halfW = dead ? cullR * 1.7 : cullR;
          const top = h + (info.h + hover + 10) * s + 10;
          _cullBox.min.set(e.x - halfW, h - 8, e.y - halfW);
          _cullBox.max.set(e.x + halfW, top, e.y + halfW);
          if (!_cullFrustum.intersectsBox(_cullBox)) continue;
        }
      }

      // Home-grown GLB rig path. While the model is loading/failed or the
      // per-kind pool is at its cap, fall through to the instanced hand-built
      // rig below.
      const pool = ensureEnemyGlbPool(this, e.kind);
      if (pool.ready) {
        const grig = this._acquireEnemyGlbRig(pool, e);
        if (grig) {
          this._updateEnemyGlb(e, rig, pool, grig, time, dt, s, h, dead, hover, a);
          continue;
        }
      }

      const entry = ensureEnemyRig(this, e.kind);
      if (entry.n >= entry.cap) continue;
      const idx = entry.n++;
      const def = e.def || null;
      const atk = def && def.attack ? def.attack : null;
      const phase = e.phase || 0;
      const angle = e.angle || 0;
      const heavy = enemyHeavyKind(e.kind);
      const caster = !!rig.caster;
      const strideAmt = clamp(a.stride, 0, 1.15);
      const wp = a.wp;
      const breathe = Math.sin(time * 1.9 + phase * 1.3);
      const amp = rig.amp || 1;

      // ---- action clocks driven by combat.js fields ----
      let alertK = 0;
      if (e.alertAnimT > 0) {
        const p = 1 - e.alertAnimT / 0.5;
        const rise = smooth01(clamp(p / 0.16, 0, 1));
        const fall = smooth01(clamp((p - 0.42) / 0.58, 0, 1));
        alertK = rise * (1 - fall);
      }
      let windupP = -1;
      if (e.windup >= 0 && atk && atk.windup) windupP = clamp(e.windupT / atk.windup, 0, 1);
      const animKind = e.attackAnimKind || (caster ? 'cast' : 'melee');
      let swingK = 0, castK = 0;
      if (e.attackAnimT > 0) {
        if (animKind === 'cast') castK = clamp(1 - e.attackAnimT / 0.444, 0, 1);
        else if (animKind === 'slam') swingK = clamp(1 - e.attackAnimT / 0.444, 0, 1);
        else {
          const base = Math.max(0.08, 0.444 - (atk && atk.windup ? atk.windup : 0.2));
          swingK = clamp(1 - e.attackAnimT / base, 0, 1);
        }
      }
      const hitK = e.hitAnimT > 0 ? clamp(e.hitAnimT / 0.222, 0, 1) : 0;
      let hitDX = 1, hitDZ = 0;
      const kvx = e.knockVx || 0, kvy = e.knockVy || 0;
      if (kvx * kvx + kvy * kvy > 4) {
        const rel = Math.atan2(kvy, kvx) - angle;
        hitDX = Math.cos(rel);
        hitDZ = Math.sin(rel);
      }
      const deadT = e.deadT || 0;
      const deadK = dead ? smooth01(clamp(deadT / 0.42, 0, 1)) : 0;

      // Cast thrust envelope (rises, holds, recoils) shared by casters.
      let castThrust = 0;
      if (castK > 0) {
        const rise = smooth01(clamp(castK / 0.28, 0, 1));
        const fall = smooth01(clamp((castK - 0.5) / 0.5, 0, 1));
        castThrust = rise * (1 - fall * 0.85);
      }

      // Melee swing envelope: -1 on windup (weapon pulled back), then sweeps
      // to +1 on the strike and settles back to 0.
      let mr = 0;
      if (!caster && !heavy) {
        if (windupP >= 0) mr = -smooth01(windupP);
        else if (swingK > 0) {
          const out = smooth01(clamp(swingK / 0.3, 0, 1));
          const settle = smooth01(clamp((swingK - 0.55) / 0.45, 0, 1));
          mr = (-1 + 2 * out) * (1 - settle);
        }
      }
      // Heavy slam envelope: arms overhead on windup, sweeping down on strike.
      let raise = 0, slamDown = 0;
      if (heavy) {
        if (windupP >= 0) {
          raise = smooth01(windupP);
        } else if (swingK > 0) {
          const sweep = smooth01(clamp(swingK / 0.3, 0, 1));
          const settle = smooth01(clamp((swingK - 0.6) / 0.4, 0, 1));
          slamDown = sweep * (1 - settle);
          raise = (1 - sweep) * (1 - settle);
        }
      }

      // ---- root placement (yaw + scale; alive hop/lunge on alert) ----
      // Hand-built rigs are authored at the old human scale, so root scale
      // includes ENEMY_SCALE; hop/hover/bob offsets are scaled likewise.
      const emS = s * ENEMY_SCALE;
      let rootX = e.x, rootY, rootZ = e.y;
      if (!dead) {
        const hopFwd = alertK * 8 * emS;
        rootX = e.x + Math.cos(angle) * hopFwd;
        rootZ = e.y + Math.sin(angle) * hopFwd;
        const hoverBob = hover > 0 ? Math.sin(time * 3.4 + phase) * 6 * amp * emS : 0;
        rootY = h + hover * s + hoverBob + alertK * 4 * emS;
      } else {
        rootY = h + hover * s * (1 - deadK) + 2.5 * emS * deadK;
      }
      composeTRS(_emRoot, rootX, rootY, rootZ, 0, -angle, 0, emS, emS, emS);

      // ---- rank tint + hit flash colours for the body parts ----
      let tr = 1, tg = 1, tb = 1;
      if (e.rank === 'elite') { tr = 1.13; tg = 1.07; tb = 0.86; }
      else if (e.rank === 'champion') { tr = 1.20; tg = 1.07; tb = 0.82; }
      else if (e.rank === 'boss') { tr = 1.08; tg = 0.97; tb = 0.86; }
      const flash = e.hitFlash || 0;
      const ff = 1 + flash * 0.9;
      const br = tr * ff, bg = tg * ff, bb = tb * ff;

      const isTreant = !!entry.parts.canopy;
      const isWolf = !isTreant && !!rig.headPivot;
      const isSpider = !isTreant && !isWolf && !!entry.parts.abdomen;

      if (isTreant) {
        // ================================================= elder treant
        const hipY = rig.hipY;
        let hipsY, bodyRx, bodyRy, bodyRz;
        let canopyRx, canopyRy, canopyRz;
        let crestRx, crestRy, crestRz;
        let armLrx, armLry, armLrz, armRrx, armRry, armRrz;
        let legLrx, legLrz, legRrx, legRrz;
        if (dead) {
          hipsY = hipY + (18 - hipY) * deadK + Math.sin(deadK * Math.PI) * 1.4;
          bodyRz = -1.42 * deadK;
          bodyRx = 0.14 * deadK;
          bodyRy = 0.20 * deadK;
          canopyRx = 0.22 * deadK; canopyRy = 0.28 * deadK; canopyRz = -0.48 * deadK;
          crestRx = 0.20 * deadK; crestRy = 0.15 * deadK; crestRz = -0.30 * deadK;
          armLrx = 0.95 * deadK; armLry = 0; armLrz = -0.55 * deadK;
          armRrx = -0.95 * deadK; armRry = 0; armRrz = -0.55 * deadK;
          legLrx = 0.40 * deadK; legLrz = -1.30 * deadK;
          legRrx = -0.40 * deadK; legRrz = -1.30 * deadK;
        } else {
          const leanFwd = (rig.leanIdle || 0.04) + 0.04 * strideAmt + 0.16 * alertK + 0.08 * slamDown - 0.12 * raise;
          hipsY = hipY + breathe * 2.2 * amp + Math.sin(wp * 2) * 1.4 * strideAmt * amp - 7 * raise * amp - 4 * slamDown * amp;
          bodyRx = Math.sin(time * 0.75 + phase) * 0.02 * amp + 0.05 * Math.sin(wp) * strideAmt * amp;
          bodyRy = Math.sin(time * 0.6 + phase * 0.8) * 0.03 * amp + 0.05 * Math.sin(wp) * strideAmt;
          bodyRz = -leanFwd;
          canopyRx = Math.sin(time * 1.05 + phase) * 0.035 * amp + 0.05 * Math.sin(wp) * strideAmt;
          canopyRy = Math.sin(time * 0.85 + phase * 1.2) * 0.045 * amp;
          canopyRz = Math.sin(time * 0.7 + phase) * 0.025 + 0.10 * raise - 0.16 * slamDown - 0.07 * alertK;
          crestRx = bodyRx * 0.8 + Math.sin(time * 0.9 + phase * 1.1) * 0.02;
          crestRy = Math.sin(time * 0.7 + phase) * 0.03;
          crestRz = -0.06 * alertK + 0.08 * raise - 0.10 * slamDown;
          const armSway = 0.05 * breathe * amp + Math.sin(wp) * 0.12 * strideAmt;
          armLrx = 0.10 + 0.06 * Math.sin(time * 0.9 + phase) * amp + 0.10 * alertK;
          armRrx = -0.10 - 0.06 * Math.sin(time * 0.9 + phase) * amp - 0.10 * alertK;
          armLry = 0; armRry = 0;
          armLrz = 0.08 + armSway + 0.25 * alertK + raise * (2.6 - 0.08) + slamDown * (0.55 - 2.6);
          armRrz = 0.08 - armSway + 0.25 * alertK + raise * (2.6 - 0.08) + slamDown * (0.55 - 2.6);
          armLrx += 0.30 * raise + 0.10 * slamDown;
          armRrx -= 0.30 * raise - 0.10 * slamDown;
          const legSwing = 0.34 * strideAmt;
          legLrz = Math.sin(wp) * legSwing + 0.05 * raise;
          legRrz = -Math.sin(wp) * legSwing + 0.05 * raise;
          legLrx = 0.05 + 0.10 * raise + 0.10 * alertK;
          legRrx = -0.05 - 0.10 * raise - 0.10 * alertK;
        }
        composeTRS(_emBody, 0, hipsY, 0, bodyRx, bodyRy, bodyRz, 1, 1, 1);
        _emBody.premultiply(_emRoot);
        entry.parts.body.setMatrixAt(idx, _emBody);
        const cp = rig.canopyPivot || [0, 100, 0];
        composeTRS(_emHead, cp[0], cp[1], cp[2], canopyRx, canopyRy, canopyRz, 1, 1, 1);
        _emHead.premultiply(_emBody);
        entry.parts.canopy.setMatrixAt(idx, _emHead);
        composeTRS(_emHead, 0, rig.neckY, 0, crestRx, crestRy, crestRz, 1, 1, 1);
        _emHead.premultiply(_emBody);
        entry.parts.head.setMatrixAt(idx, _emHead);
        composeTRS(_emTmp, 0, rig.shoulderY, -rig.shoulderZ, armLrx, armLry, armLrz, 1, 1, 1);
        _emTmp.premultiply(_emBody);
        entry.parts.armL.setMatrixAt(idx, _emTmp);
        composeTRS(_emTmp, 0, rig.shoulderY, rig.shoulderZ, armRrx, armRry, armRrz, 1, 1, 1);
        _emTmp.premultiply(_emBody);
        entry.parts.armR.setMatrixAt(idx, _emTmp);
        composeTRS(_emTmp, 0, hipsY, -rig.hipZ, legLrx, 0, legLrz, 1, 1, 1);
        _emTmp.premultiply(_emRoot);
        entry.parts.legL.setMatrixAt(idx, _emTmp);
        composeTRS(_emTmp, 0, hipsY, rig.hipZ, legRrx, 0, legRrz, 1, 1, 1);
        _emTmp.premultiply(_emRoot);
        entry.parts.legR.setMatrixAt(idx, _emTmp);
        for (const k in entry.parts) setEnemyInstColor(entry.parts[k], idx, br, bg, bb);
        this._enemyRankFx(e, def, entry, _emBody, s, h, dead, time, phase, atk, windupP, heavy);
      } else if (isWolf) {
        // ================================================= wolf matriarch
        const bodyY = rig.bodyY || 58;
        const headPiv = rig.headPivot;
        const tailPiv = rig.tailPivot;
        let hipsY, bodyRx, bodyRy, bodyRz, headRx, headRy, headRz, tailRx, tailRy, tailRz;
        if (dead) {
          hipsY = bodyY + (26 - bodyY) * deadK;
          bodyRz = -0.20 * deadK;
          bodyRx = 0.25 * deadK;
          bodyRy = 0.16 * deadK;
          headRx = 0.10 * deadK; headRy = 0.10 * deadK; headRz = -0.55 * deadK;
          tailRx = 0.20 * deadK; tailRy = 0.10 * deadK; tailRz = -0.85 * deadK;
        } else {
          const leanFwd = (rig.leanIdle || 0.02) + 0.07 * strideAmt + 0.14 * alertK - 0.42 * raise + 0.30 * slamDown;
          hipsY = bodyY + breathe * 1.0 * amp + Math.sin(wp * 2) * 1.8 * strideAmt * amp + 7 * raise * amp - 5 * slamDown * amp;
          bodyRx = Math.sin(wp) * 0.05 * strideAmt + Math.sin(time * 1.2 + phase) * 0.02 * amp;
          bodyRy = Math.sin(wp) * 0.07 * strideAmt + Math.sin(time * 0.8 + phase) * 0.04 * amp;
          bodyRz = -leanFwd;
          headRx = Math.sin(time * 0.7 + phase) * 0.03;
          headRy = Math.sin(time * 0.9 + phase * 1.2) * 0.06 + 0.06 * Math.sin(wp) * strideAmt - 0.10 * alertK;
          headRz = 0.06 * breathe + 0.26 * raise - 0.50 * slamDown - 0.20 * alertK + 0.10 * castThrust;
          tailRx = Math.sin(time * 2.0 + phase) * 0.06;
          tailRy = Math.sin(time * 2.4 + phase * 0.7) * 0.24 + Math.sin(wp) * 0.10 * strideAmt;
          tailRz = 0.12 + 0.18 * Math.sin(time * 1.6 + phase) + 0.26 * raise - 0.20 * alertK;
        }
        composeTRS(_emBody, 0, hipsY, 0, bodyRx, bodyRy, bodyRz, 1, 1, 1);
        _emBody.premultiply(_emRoot);
        entry.parts.body.setMatrixAt(idx, _emBody);
        composeTRS(_emHead, headPiv[0], headPiv[1], headPiv[2], headRx, headRy, headRz, 1, 1, 1);
        _emHead.premultiply(_emBody);
        entry.parts.head.setMatrixAt(idx, _emHead);
        composeTRS(_emTmp, tailPiv[0], tailPiv[1], tailPiv[2], tailRx, tailRy, tailRz, 1, 1, 1);
        _emTmp.premultiply(_emBody);
        entry.parts.tail.setMatrixAt(idx, _emTmp);
        for (let li = 0; li < rig.legs.length; li++) {
          const leg = rig.legs[li];
          const pv = leg.pivot;
          let lrz = 0, lrx = 0;
          const side = leg.side || (pv[2] > 0 ? 1 : -1);
          if (dead) {
            lrz = leg.front ? -1.30 * deadK : 1.30 * deadK;
            lrx = side > 0 ? -0.70 * deadK : 0.70 * deadK;
          } else {
            const phaseW = wp + leg.phase;
            lrz = Math.sin(phaseW) * 0.50 * strideAmt;
            lrx = side > 0 ? -0.06 : 0.06;
            if (leg.front) {
              lrz += 0.32 * alertK + 0.85 * raise - 0.55 * slamDown;
              lrx += (side > 0 ? -1 : 1) * (0.05 + 0.25 * raise + 0.15 * alertK);
            } else {
              lrz += -0.15 * raise + 0.15 * slamDown;
              lrx += (side > 0 ? -1 : 1) * 0.08 * raise;
            }
          }
          composeTRS(_emTmp, pv[0], pv[1], pv[2], lrx, 0, lrz, 1, 1, 1);
          _emTmp.premultiply(_emBody);
          entry.legMeshes[li].setMatrixAt(idx, _emTmp);
        }
        for (const k in entry.parts) setEnemyInstColor(entry.parts[k], idx, br, bg, bb);
        for (let li = 0; li < entry.legMeshes.length; li++) setEnemyInstColor(entry.legMeshes[li], idx, br, bg, bb);
        this._enemyRankFx(e, def, entry, _emBody, s, h, dead, time, phase, atk, windupP, heavy);
      } else if (isSpider) {
        // ================================================= giant spider
        const bodyY = rig.bodyY || 30;
        let hipsY, bodyRx, bodyRy, bodyRz, abdRx, abdRy, abdRz;
        if (dead) {
          hipsY = bodyY + (8 - bodyY) * deadK;
          bodyRz = -0.30 * deadK;
          bodyRx = 0.28 * deadK;
          bodyRy = 0.18 * deadK;
          abdRx = 0.30 * deadK; abdRy = 0.10 * deadK; abdRz = 0.25 * deadK;
        } else {
          const leanFwd = (rig.leanIdle || 0.05) + 0.05 * strideAmt + 0.26 * alertK + 0.24 * mr;
          hipsY = bodyY + breathe * 1.1 * amp + Math.sin(wp * 2) * 1.4 * strideAmt * amp - 3 * Math.max(0, -mr) * amp;
          bodyRx = Math.sin(time * 1.3 + phase) * 0.03 * amp + Math.sin(wp) * 0.05 * strideAmt;
          bodyRy = Math.sin(time * 0.9 + phase) * 0.05 + Math.sin(wp) * 0.06 * strideAmt;
          bodyRz = -leanFwd;
          abdRx = Math.sin(time * 1.5 + phase * 0.6) * 0.06 * amp;
          abdRy = Math.sin(wp) * 0.10 * strideAmt + 0.06 * mr;
          abdRz = -0.12 * alertK + 0.08 * Math.sin(time * 1.1 + phase);
        }
        composeTRS(_emBody, 0, hipsY, 0, bodyRx, bodyRy, bodyRz, 1, 1, 1);
        _emBody.premultiply(_emRoot);
        entry.parts.body.setMatrixAt(idx, _emBody);
        const ap = rig.abdomenPivot || [0, 0, 0];
        composeTRS(_emTmp, ap[0], ap[1], ap[2], abdRx, abdRy, abdRz, 1, 1, 1);
        _emTmp.premultiply(_emBody);
        entry.parts.abdomen.setMatrixAt(idx, _emTmp);
        for (let li = 0; li < rig.legs.length; li++) {
          const leg = rig.legs[li];
          const pv = leg.pivot;
          const side = leg.side;
          let lyaw = 0, lrx = 0;
          if (dead) {
            lrx = side > 0 ? -1.02 * deadK : 1.02 * deadK;
            lyaw = (leg.front ? -1 : 1) * side * 0.25 * deadK;
          } else {
            const off = leg.pair * Math.PI * 0.5 + (side < 0 ? Math.PI : 0);
            const phaseW = wp + off;
            lyaw = Math.sin(phaseW) * 0.28 * strideAmt;
            const lift = Math.max(0, Math.sin(phaseW + 0.7)) * 0.30 * strideAmt;
            lrx = (side > 0 ? -1 : 1) * lift;
            lrx += (side > 0 ? -1 : 1) * 0.04 * Math.abs(Math.sin(time * 1.4 + phase + li * 0.5)) * amp;
            if (leg.front) {
              lyaw += 0.30 * alertK + 0.55 * mr;
              lrx += (side > 0 ? -1 : 1) * (0.20 * alertK + 0.30 * Math.max(0, -mr));
            }
          }
          composeTRS(_emTmp, pv[0], pv[1], pv[2], lrx, lyaw, 0, 1, 1, 1);
          _emTmp.premultiply(_emBody);
          entry.legMeshes[li].setMatrixAt(idx, _emTmp);
        }
        for (const k in entry.parts) setEnemyInstColor(entry.parts[k], idx, br, bg, bb);
        for (let li = 0; li < entry.legMeshes.length; li++) setEnemyInstColor(entry.legMeshes[li], idx, br, bg, bb);
        this._enemyRankFx(e, def, entry, _emBody, s, h, dead, time, phase, atk, windupP, heavy);
      } else {
        // ================================================= humanoids, wraith, lich
        const hipY = rig.hipY;
        const hasLegs = !!(entry.parts.legL && entry.parts.legR);
        let hipsY, bodyRx, bodyRy, bodyRz;
        let headRx, headRy, headRz;
        let armLrx, armLry, armLrz, armRrx, armRry, armRrz;
        let legLrx, legLrz, legRrx, legRrz;
        if (dead) {
          const groundHip = hover > 0 ? hipY * 0.72 : Math.max(7, hipY * 0.2);
          hipsY = hipY + (groundHip - hipY) * deadK + Math.sin(deadK * Math.PI) * 0.8;
          bodyRz = -1.5 * deadK;
          bodyRx = 0.10 * deadK;
          bodyRy = 0.22 * deadK;
          headRx = 0.22 * deadK;
          headRy = 0.16 * deadK;
          headRz = -0.28 * deadK;
          armLrx = 1.18 * deadK; armLry = 0.16 * deadK; armLrz = -0.12 * deadK;
          armRrx = -1.18 * deadK; armRry = -0.16 * deadK; armRrz = -0.12 * deadK;
          legLrx = 0.42 * deadK; legLrz = -1.46 * deadK;
          legRrx = -0.42 * deadK; legRrz = -1.46 * deadK;
        } else {
          let leanFwd = (rig.leanIdle || 0.03) + 0.06 * strideAmt;
          let leanSide = Math.sin(time * 0.9 + phase * 0.7) * 0.015 + Math.sin(wp) * 0.032 * strideAmt;
          let twist = Math.sin(time * 0.8 + phase) * 0.03 + Math.sin(wp) * 0.05 * strideAmt;
          let crouch = 0;

          // Aggro alert lunge.
          leanFwd += 0.30 * alertK;
          twist -= 0.10 * alertK;
          crouch -= 2.2 * alertK;

          // Hit flinch / knockback lean.
          leanFwd -= 0.42 * hitK * hitDX;
          leanSide -= 0.32 * hitK * hitDZ;
          twist += 0.14 * hitK * hitDZ;

          // Action poses.
          if (heavy) {
            if (raise > 0) {
              leanFwd -= 0.15 * raise;
              crouch -= 5.5 * raise * amp;
            }
            if (slamDown > 0) {
              leanFwd += 0.30 * slamDown;
              crouch -= 3.5 * slamDown * amp;
              twist -= 0.14 * slamDown;
            }
          } else if (mr !== 0) {
            leanFwd += 0.12 * mr;
            twist += 0.24 * mr;
          }
          if (castThrust > 0) {
            leanFwd += 0.05 * castThrust;
            twist += 0.10 * castThrust;
          }

          hipsY = hipY + breathe * 1.1 * amp + (0.5 - 0.5 * Math.cos(wp * 2)) * 2.4 * strideAmt * amp + crouch;
          bodyRz = -leanFwd;
          bodyRx = leanSide;
          bodyRy = twist;

          headRx = Math.sin(time * 0.7 + phase * 0.9) * 0.04 + leanSide * 0.35 - hitK * hitDZ * 0.3;
          headRy = Math.sin(time * 1.1 + phase * 0.5) * 0.10 * (1 - alertK) + Math.sin(wp) * 0.05 * strideAmt + twist * 0.35;
          headRz = Math.sin(time * 0.85 + phase) * 0.04 - 0.02 * strideAmt * Math.cos(wp * 2) * 0.6
            - 0.20 * alertK + 0.16 * castThrust + 0.10 * mr - 0.18 * slamDown + 0.10 * raise;

          // Arm rest pose: slight elbow-forward hang + breathing sway + stride
          // counter-swing (left arm back as the left leg comes forward).
          const baseRz = 0.14 + 0.06 * breathe * amp;
          const armSwing = 0.30 * strideAmt;
          armLrx = 0.10; armRrx = -0.10; armLry = 0; armRry = 0;
          armLrz = baseRz - Math.sin(wp) * armSwing + Math.sin(time * 1.6 + phase * 1.1) * 0.03 * amp;
          armRrz = baseRz + Math.sin(wp) * armSwing + Math.sin(time * 1.6 + phase * 1.1 + 1.0) * 0.03 * amp;

          // Alert: arms flare forward and out.
          armLrx += 0.10 * alertK; armRrx -= 0.10 * alertK;
          armLrz += 0.42 * alertK; armRrz += 0.42 * alertK;
          // Hit flinch: arms jerk outward.
          armLrx += 0.30 * hitK; armRrx -= 0.30 * hitK;

          if (caster) {
            armRrz += castThrust * 1.45;
            armRrx -= castThrust * 0.22;
            armLrz += castThrust * 0.35;
            armLrx += castThrust * 0.14;
          }
          if (heavy) {
            const upRz = 2.7 - baseRz;
            armLrz += raise * upRz + slamDown * (0.6 - 2.7);
            armRrz += raise * upRz + slamDown * (0.6 - 2.7);
            armLrx += 0.35 * raise + 0.10 * slamDown;
            armRrx -= 0.35 * raise - 0.10 * slamDown;
            armLry += 0.15 * slamDown;
            armRry -= 0.15 * slamDown;
          } else if (!caster && mr !== 0) {
            if (rig.twoHanded || rig.meleeArm === 'both') {
              armRrz += mr * 0.85 * 1.15;
              armLrz += mr * 0.85 * 1.0;
              armRrx -= 0.18 * mr;
              armLrx += 0.10 * mr;
            } else if (rig.meleeArm === 'L') {
              armLrz += mr * 0.85 * 1.15;
              armLrx += 0.20 * mr;
            } else {
              armRrz += mr * 0.85 * 1.15;
              armRrx -= 0.20 * mr;
            }
          }

          // Legs: patrol stride, alert widen, slam brace, hit spread.
          const legSwing = 0.62 * strideAmt;
          legLrz = Math.sin(wp) * legSwing + 0.06 * alertK + 0.14 * (raise + slamDown);
          legRrz = -Math.sin(wp) * legSwing + 0.06 * alertK + 0.14 * (raise + slamDown);
          legLrx = 0.06 + 0.12 * alertK + 0.10 * raise + 0.25 * hitK;
          legRrx = -0.06 - 0.12 * alertK - 0.10 * raise - 0.25 * hitK;
        }

        composeTRS(_emBody, 0, hipsY, 0, bodyRx, bodyRy, bodyRz, 1, 1, 1);
        _emBody.premultiply(_emRoot);
        entry.parts.body.setMatrixAt(idx, _emBody);
        composeTRS(_emHead, 0, rig.neckY, 0, headRx, headRy, headRz, 1, 1, 1);
        _emHead.premultiply(_emBody);
        entry.parts.head.setMatrixAt(idx, _emHead);
        composeTRS(_emTmp, 0, rig.shoulderY, -rig.shoulderZ, armLrx, armLry, armLrz, 1, 1, 1);
        _emTmp.premultiply(_emBody);
        entry.parts.armL.setMatrixAt(idx, _emTmp);
        composeTRS(_emTmp, 0, rig.shoulderY, rig.shoulderZ, armRrx, armRry, armRrz, 1, 1, 1);
        _emTmp.premultiply(_emBody);
        entry.parts.armR.setMatrixAt(idx, _emTmp);
        if (hasLegs) {
          composeTRS(_emTmp, 0, hipsY, -rig.hipZ, legLrx, 0, legLrz, 1, 1, 1);
          _emTmp.premultiply(_emRoot);
          entry.parts.legL.setMatrixAt(idx, _emTmp);
          composeTRS(_emTmp, 0, hipsY, rig.hipZ, legRrx, 0, legRrz, 1, 1, 1);
          _emTmp.premultiply(_emRoot);
          entry.parts.legR.setMatrixAt(idx, _emTmp);
        }
        if (entry.parts.tail) {
          const tp = rig.tailPivot || [0, -10, 0];
          let tx, ty, tz;
          if (dead) {
            tx = 0.50 * deadK; ty = 0.20 * deadK; tz = 0.40 * deadK;
          } else {
            tx = Math.sin(time * 2.1 + phase) * 0.08 + 0.25 * alertK;
            ty = Math.sin(time * 1.6 + phase * 0.7) * 0.22 + 0.10 * strideAmt * Math.sin(wp);
            tz = 0.15 * strideAmt * Math.sin(wp * 2) - 0.15 * alertK;
          }
          composeTRS(_emTmp, tp[0], tp[1], tp[2], tx, ty, tz, 1, 1, 1);
          _emTmp.premultiply(_emBody);
          entry.parts.tail.setMatrixAt(idx, _emTmp);
        }
        for (const k in entry.parts) setEnemyInstColor(entry.parts[k], idx, br, bg, bb);
        this._enemyRankFx(e, def, entry, _emBody, s, h, dead, time, phase, atk, windupP, heavy);
      }
    }
    this._releaseEnemyGlbRigs();
    for (const k in rigs) this._finishEnemyRig(rigs[k]);
  };

  // Drive one home-grown GLB enemy rig from the combat enemy state: root
  // placement (terrain height, hover bob, yaw, rank scale), the 8 clips
  // blended by the combat timers (Idle/Walk gait, Alert hop, Attack/Cast,
  // Slam windup + strike, Hit flinch, Death collapse), and rank/hit tints on
  // the cloned EnemyBody + EnemyTrim materials.
  Scene3D.prototype._updateEnemyGlb = function (e, rig, pool, grig, time, dt, s, h, dead, hover, a) {
    const def = e.def || null;
    const atk = def && def.attack ? def.attack : null;
    const phase = e.phase || 0;
    const angle = e.angle || 0;
    const heavy = enemyHeavyKind(e.kind);
    const caster = !!rig.caster;
    const amp = rig.amp || 1;
    const deadT = e.deadT || 0;
    const deadK = dead ? smooth01(clamp(deadT / 0.4, 0, 1)) : 0;
    const A = grig.actions;
    const D = grig.clipDur;

    // ---- root placement (GLB forward is +X, matching the hand-built rigs) ----
    const footY = pool.footY || 0;
    const hScale = pool.hScale || 1;
    const sy = s * hScale;
    const hoverBob = (!dead && hover > 0) ? Math.sin(time * 3.4 + phase) * 4 * amp * ENEMY_SCALE * s : 0;
    const rootY = dead
      ? h + hover * s * (1 - deadK) - footY * sy
      : h + hover * s + hoverBob - footY * sy;
    const root = grig.root;
    root.position.set(e.x, rootY, e.y);
    root.rotation.y = -angle;
    root.scale.set(sy, sy, sy);

    // ---- combat-state clocks ----
    let windupP = -1;
    if (heavy && e.windup >= 0 && atk && atk.windup) windupP = clamp(e.windupT / atk.windup, 0, 1);
    const animKind = e.attackAnimKind || (caster ? 'cast' : 'melee');
    const hitNow = e.hitAnimT || 0;
    const alertNow = e.alertAnimT || 0;
    const atkT = e.attackAnimT || 0;

    const idleDur = D.Idle || 2.0;
    const walkDur = D.Walk || 1.0;
    const alertDur = D.Alert || 0.5;
    const attackDur = D.Attack || 0.6;
    const castDur = D.Cast || 0.4667;
    const slamDur = D.Slam || 1.2;
    const hitDur = D.Hit || 0.2667;
    const deathDur = D.Death || 1.0;

    let idleW = 0, idleT = 0, walkW = 0, walkT = 0;
    let alertW = 0, alertT = 0;
    let actW = 0, actT = 0, actName = '';
    let hitW = 0, hitT = 0;
    let deathW = 0, deathT = 0;

    if (dead) {
      // Weight 1 from the first death frame so the rig shows the Death clip's
      // standing pose (never the bind pose); the clip collapses from there.
      deathW = 1;
      deathT = clamp(deadT, 0, deathDur);
    } else {
      // Primary action clip from the combat timers.
      if (windupP >= 0) {
        // Heavy slam windup: arms rise to overhead by the telegraph lock,
        // then hold the charged pose while the ring fills.
        const lockT = Math.min(atk.windup, Math.max(0.05, atk.telegraphLock || atk.windup * 0.6));
        const wt = clamp(e.windupT, 0, atk.windup);
        actName = 'Slam';
        if (wt <= lockT) actT = (wt / lockT) * 0.58;
        else actT = 0.58 + ((wt - lockT) / Math.max(0.01, atk.windup - lockT)) * (0.72 - 0.58);
        actW = smooth01(clamp(e.windupT / 0.08, 0, 1));
      } else if (atkT > 0) {
        const elapsed = 0.444 - atkT;
        if (animKind === 'slam') {
          actName = 'Slam';
          actT = 0.72 + clamp(elapsed / 0.444, 0, 1) * (slamDur - 0.72);
          actW = smooth01(clamp(atkT / 0.07, 0, 1));
        } else if (animKind === 'cast') {
          actName = 'Cast';
          // Raise + thrust by 0.12 s so the gesture lands with the bolt burst,
          // then recoil back to guard.
          const thrustFrac = 0.557;
          if (elapsed <= 0.12) actT = clamp(elapsed / 0.12, 0, 1) * (castDur * thrustFrac);
          else actT = castDur * thrustFrac + clamp((elapsed - 0.12) / 0.324, 0, 1) * (castDur * (1 - thrustFrac));
          actW = smooth01(clamp(elapsed / 0.04, 0, 1)) * smooth01(clamp(atkT / 0.08, 0, 1));
        } else {
          actName = 'Attack';
          // Windup into the strike pose (0.517 of the clip) at atk.windup, then
          // follow through and settle.
          const w = (atk && atk.windup > 0) ? atk.windup : 0.2;
          const strikeFrac = 0.517;
          if (elapsed <= w) actT = clamp(elapsed / w, 0, 1) * (attackDur * strikeFrac);
          else actT = attackDur * strikeFrac + clamp((elapsed - w) / Math.max(0.01, 0.444 - w), 0, 1) * (attackDur * (1 - strikeFrac));
          actW = smooth01(clamp(elapsed / 0.04, 0, 1)) * smooth01(clamp(atkT / 0.07, 0, 1));
        }
      }
      if (hitNow > 0) {
        const hel = 0.222 - hitNow;
        hitT = clamp(hel / 0.222, 0, 1) * hitDur;
        hitW = smooth01(clamp(hel / 0.03, 0, 1)) * smooth01(clamp(hitNow / 0.07, 0, 1));
      }
      if (alertNow > 0) {
        const ael = 0.5 - alertNow;
        alertT = clamp(ael, 0, alertDur);
        alertW = smooth01(clamp(ael / 0.06, 0, 1)) * smooth01(clamp((0.5 - ael) / 0.16, 0, 1));
      }
      // Normalize overlapping one-shots so they share the pose budget.
      let over = actW + hitW + alertW;
      if (over > 1) { actW /= over; hitW /= over; alertW /= over; over = 1; }
      const restW = 1 - over;
      const moveW = smooth01(clamp(a.stride / 0.45, 0, 1));
      idleW = (1 - moveW) * restW;
      walkW = moveW * restW;
      idleT = ((time + phase * 0.37) % idleDur + idleDur) % idleDur;
      walkT = (a.wp / TAU - Math.floor(a.wp / TAU)) * walkDur;
    }

    function setClip(name, t, w) {
      const act = A[name];
      if (!act) return;
      act.time = t;
      act.setEffectiveWeight(w);
    }
    setClip('Idle', idleT, idleW);
    setClip('Walk', walkT, walkW);
    setClip('Alert', alertT, alertW);
    setClip('Attack', actName === 'Attack' ? actT : 0, actName === 'Attack' ? actW : 0);
    setClip('Cast', actName === 'Cast' ? actT : 0, actName === 'Cast' ? actW : 0);
    setClip('Slam', actName === 'Slam' ? actT : 0, actName === 'Slam' ? actW : 0);
    setClip('Hit', hitT, hitW);
    setClip('Death', deathT, deathW);
    grig.mixer.update(0);

    // ---- rank tint, hit flash and trim glow ----
    const rank = e.rank || 'normal';
    let tr = 1, tg = 1, tb = 1;
    if (rank === 'elite') { tr = 1.13; tg = 1.07; tb = 0.86; }
    else if (rank === 'champion') { tr = 1.20; tg = 1.07; tb = 0.82; }
    else if (rank === 'boss') { tr = 1.08; tg = 0.97; tb = 0.86; }
    const flash = e.hitFlash || 0;
    const ff = 1 + flash * 0.9;
    const bodyMat = grig.bodyMat;
    if (bodyMat) {
      bodyMat.color.setRGB(tr * ff, tg * ff, tb * ff);
    }
    const trimMat = grig.trimMat;
    if (trimMat) {
      const bPhase = (e.bossPhase || 1);
      const pulseFreq = bPhase >= 3 ? 6.2 : (bPhase >= 2 ? 4.2 : 2.6);
      const pulse = 0.72 + 0.28 * Math.sin(time * pulseFreq + phase * 1.4);
      if (rank !== 'normal') {
        const trimHex = (rank === 'boss' && def && def.fxColor) ? def.fxColor : (e.rankColor || '#ffd166');
        hexToColor(trimHex, _emCol);
        trimMat.color.setRGB(_emCol.r * ff, _emCol.g * ff, _emCol.b * ff);
        trimMat.emissive.copy(_emCol);
        const phaseBoost = bPhase >= 3 ? 0.48 : (bPhase >= 2 ? 0.24 : 0);
        trimMat.emissiveIntensity = dead ? 0.06 : (0.30 + phaseBoost + 0.28 * pulse + flash * 0.9);
      } else {
        trimMat.color.setRGB(ff, ff, ff);
        trimMat.emissive.setRGB(0, 0, 0);
        trimMat.emissiveIntensity = 0;
      }
    }

    // ---- rank aura rings + heavy-slam telegraph ----
    this._enemyRankFx(e, def, null, null, s, h, dead, time, phase, atk, windupP, heavy);
  };

  // Rank plating + ground aura + 3D heavy-slam telegraph rings, called once
  // per visible enemy from _updateEnemies (entry is null for GLB rigs, which
  // mark rank by tinting the EnemyTrim material instead of plating meshes).
  Scene3D.prototype._enemyRankFx = function (e, def, entry, bodyMat, s, h, dead, time, phase, atk, windupP, heavy) {
    const indoor = !!(this.world && this.world.isDungeon);
    const rank = e.rank || 'normal';
    if (entry && entry.rankMesh && rank !== 'normal') {
      const ridx = entry.rankN++;
      entry.rankMesh.setMatrixAt(ridx, bodyMat);
      const f = 1 + (e.hitFlash || 0) * 0.75;
      hexToColor(e.rankColor || '#ffd166', _emCol);
      setInstColor(entry.rankMesh, ridx, _emCol.r * f, _emCol.g * f, _emCol.b * f);
    }
    if (rank !== 'normal' && !dead) {
      const auraCol = (rank === 'boss' && def && def.fxColor) ? def.fxColor : (e.rankColor || '#ffd166');
      const baseRig = ENEMY_RIGS[e.kind] || ENEMY_RIGS.golem;
      // Aura rings are authored at the old enemy scale; bring them down with
      // ENEMY_SCALE so they hug the rebalanced enemies.
      const ar = Math.max(12, (((entry && entry.rig && entry.rig.auraR) || baseRig.auraR || 30)) * ENEMY_SCALE * s);
      const pulse = 0.6 + 0.4 * Math.sin(time * 2.6 + phase * 1.4);
      if (rank === 'boss') {
        const bPhase = e.bossPhase || 1;
        const pBoost = bPhase >= 3 ? 1.35 : (bPhase >= 2 ? 1.18 : 1.0);
        this.pushRing(e.x, h + 1.5, e.y, ar * 1.04 * pBoost, auraCol, (0.55 + 0.25 * pulse) * pBoost, time * (0.25 * pBoost));
        this.pushThinRing(e.x, h + 1.9, e.y, ar * 1.24 * pBoost, auraCol, (0.44 + 0.20 * pulse) * pBoost, -time * (0.35 * pBoost));
        if (bPhase >= 2) {
          this.pushThinRing(e.x, h + 2.3, e.y, ar * (bPhase >= 3 ? 1.52 : 1.38), auraCol, 0.58 + 0.28 * pulse, time * 0.65);
        }
        this.pushGlow(e.x, h + 1.2, e.y, ar * 1.7 * pBoost, auraCol, (0.18 + 0.08 * pulse) * pBoost);
      } else if (rank === 'champion') {
        this.pushThinRing(e.x, h + 1.7, e.y, ar * 1.04, auraCol, 0.58 + 0.28 * pulse, time * 0.4);
        this.pushGlow(e.x, h + 1.2, e.y, ar * 1.1, auraCol, 0.09 + 0.05 * pulse);
      } else {
        this.pushThinRing(e.x, h + 1.7, e.y, ar, auraCol, 0.50 + 0.25 * pulse, time * 0.35);
        this.pushGlow(e.x, h + 1.2, e.y, ar * 0.9, auraCol, 0.07 + 0.04 * pulse);
      }
    }
    if (heavy && !dead && e.windup >= 0 && atk && atk.radius) {
      const frac = windupP >= 0 ? windupP : 0;
      const locked = atk.telegraphLock !== undefined && e.windupT > atk.telegraphLock;
      const col = ENEMY_TELEGRAPH_COLORS[e.kind] || ENEMY_TELEGRAPH_COLORS._default;
      const wx = e.windupX, wy = e.windupY;
      const wh = indoor ? 0 : this.meshHeightRaw(wx, wy);
      const R = atk.radius;
      const pulse = 0.5 + 0.5 * Math.sin(time * 22);
      const flick = 0.8 + 0.2 * Math.sin(time * 38);
      // Readable ground telegraph: danger edge ring, growing blast fill, a
      // charge ring sweeping outward from the centre and a soft halo.
      this.pushRing(wx, wh + 1.4, wy, R, col, 0.72 + 0.35 * frac + 0.22 * pulse, 0);
      this.pushGlow(wx, wh + 1.0, wy, R * (0.3 + 0.7 * frac), col, 0.28 + 0.34 * frac * pulse);
      this.pushThinRing(wx, wh + 1.9, wy, Math.max(12, R * (0.15 + 0.85 * frac)), col, 1.0 + 0.45 * pulse, time * 0.4);
      this.pushHalo(wx, wh + 26 + 40 * frac, wy, 26 + 30 * frac, col, (0.5 + 0.3 * frac) * flick);
      // Embers drawn inward toward the slam centre as the windup charges.
      if (frac < 0.95 && Math.random() < (this._coarse ? 0.35 : 0.55)) {
        hexToColor(col, _tmpCol);
        const ea = Math.random() * TAU;
        const er = R * (0.75 + Math.random() * 0.3);
        this._spawnFxPart(0, wx + Math.cos(ea) * er, wh + 8 + Math.random() * 14, wy + Math.sin(ea) * er,
          -Math.cos(ea) * (80 + 60 * frac), 30 + Math.random() * 50, -Math.sin(ea) * (80 + 60 * frac),
          0.4 + 0.25 * frac, 2.2 + 2.4 * frac, _tmpCol.r, _tmpCol.g, _tmpCol.b, 0, 0.4, 0);
      }
      if (locked) {
        // Locked-on slam: crisp white inner rings, rotating crosshair ticks and
        // a hot centre halo so the exact hit spot reads clearly on the ground.
        this.pushThinRing(wx, wh + 2.2, wy, R * 0.3, '#ffffff', 0.7 + 0.4 * pulse, -time * 0.8);
        this.pushThinRing(wx, wh + 2.3, wy, R * 0.15, '#ffffff', 0.55 + 0.3 * pulse, time * 1.1);
        this.pushHalo(wx, wh + 14, wy, R * 0.42, '#ffffff', 0.36 + 0.2 * pulse);
        hexToColor('#ffffff', _tmpCol);
        for (let k = 0; k < 4; k++) {
          const a = k * Math.PI / 2 + time * 0.5;
          addLineSeg.call(this,
            wx + Math.cos(a) * R * 0.5, wh + 8, wy + Math.sin(a) * R * 0.5,
            wx + Math.cos(a) * R * 0.92, wh + 8, wy + Math.sin(a) * R * 0.92,
            _tmpCol.r * 0.9, _tmpCol.g * 0.9, _tmpCol.b * 0.9);
        }
      }
    }
  };

  // Rarity color lookup for loot beams/glints.
  function rarityColor(id, out) {
    const def = RS.ITEMS ? RS.ITEMS[id] : null;
    const order = RS.RARITY_ORDER || ['common', 'uncommon', 'rare', 'epic', 'legendary'];
    const rank = def ? order.indexOf(def.rarity) : -1;
    if (rank < 1) return null;
    const rar = RS.RARITY[order[rank]] || RS.RARITY.uncommon;
    hexToColor(rar.color, out);
    return { rank: rank, color: rar.color, r: out.r, g: out.g, b: out.b };
  }

  // Harvest-node glow colours (shared with the 2D overlay FX).
  const NODE_FX_COLOR = {
    ore: '#ffcf6a', ore_mithril: '#70a8ff', ore_runite: '#4af2e8',
    scrap: '#9fd0ff', wood: '#e6c47c', wood_willow: '#b6eb7a', wood_yew: '#6cd98a', wood_magic: '#66d9ff',
    herb: '#a6f28a', fish: '#7fd8ff'
  };

  // Critically-damped spring used to swing chest lids open/closed.
  function stepLidSpring(con, target, dt) {
    const d = Math.min(dt || 0.016, 0.033);
    if (con._lidK === undefined) {
      con._lidK = target;
      con._lidV = 0;
      return con._lidK;
    }
    const stiffness = 180, damping = 22;
    let v = con._lidV || 0;
    v += (target - con._lidK) * stiffness * d;
    v *= Math.max(0, 1 - damping * d);
    con._lidV = v;
    con._lidK += v * d;
    if (con._lidK < 0) { con._lidK = 0; con._lidV = 0; }
    if (con._lidK > 1.06) {
      con._lidK = 1.06;
      if (v > 0) con._lidV = 0;
    }
    return con._lidK;
  }

  Scene3D.prototype._updateContainers = function (lootSys, time, dt) {
    const dyn = this.dyn;
    if (!dyn) return;
    const cons = lootSys && lootSys.containers ? lootSys.containers : [];
    const nodes = lootSys && lootSys.nodes ? lootSys.nodes : [];
    const stepDt = dt || 0.016;
    const cam = this._lastCam;
    const camX = cam ? cam.x : 0, camY = cam ? cam.y : 0;
    const indoor = !!(this.world && this.world.isDungeon);
    const search = lootSys && lootSys.search ? lootSys.search : null;

    // Reset counts for container/nodes meshes.
    const counts = {
      chestBase: 0, chestLid: 0, chestChain: 0, chestIron: 0, chestLegendary: 0,
      barrel: 0, cratebox: 0, drop: 0,
      wreckBase: 0, wreckCrystal: 0,
      keycacheBase: 0, keycacheLid: 0, keyEmblem: 0,
      journalBase: 0, journalBook: 0, portal: 0
    };
    const nodeCounts = { ore: 0, ore_mithril: 0, ore_runite: 0, scrap: 0, wood: 0, wood_willow: 0, wood_yew: 0, wood_magic: 0, herb: 0, fish: 0 };
    const itemCounts = {};

    for (let i = 0; i < cons.length; i++) {
      const con = cons[i];
      if (!con || con.broken) continue;
      const h = indoor ? 0 : this.meshHeightRaw(con.x, con.y);
      const dCam = cam ? Math.hypot(con.x - camX, con.y - camY) : 0;
      const fxNear = dCam < 1500;
      const fxTight = dCam < 1000;

      if (con.type === 'dungeon' || con.type === 'exit' || con.portal) {
        const idx = counts.portal;
        if (idx < dyn.portal.instanceMatrix.count) {
          counts.portal++;
          setInstMat(dyn.portal, idx, con.x, h, con.y, 0, -(con.rot || 0), 0, 1.55, 1.55, 1.55);
          const glowCol = con.glow || (con.portalKind === 'exit' ? '#ffd166' : '#7fd4ff');
          hexToColor(glowCol, _col);
          dyn.portal.setColorAt(idx, _col);
        }
        continue;
      }

      if (con.type === 'drop') {
        // Enemy drops pop up on spawn then settle into a loot pile.
        if (con.state === 'empty' || !con.items || !con.items.length) continue;
        const idx = counts.drop;
        if (idx >= dyn.drop.instanceMatrix.count) continue;
        counts.drop++;
        const pop = Math.max(0, Math.min(1, con.popT || 0));
        const s = 1.2 * (1 + 0.12 * pop);
        const yOff = 9 * pop;
        const ry = -(con.seed || 0) * 0.001;
        setInstMat(dyn.drop, idx, con.x, h + yOff, con.y, 0, ry, 0, s, s, s);
        dyn.drop.setColorAt(idx, _white);
        // Distinct loot silhouettes resting on the pile: the highest-rarity
        // item kinds (up to 5) sit on the mound in deterministic spots, bob
        // gently and carry a light rarity wash so the drop reads at a glance.
        const cands = fxNear ? dropSilhouettes(con) : null;
        if (cands && cands.length) {
          const seedI = (con.seed || 0) | 0;
          for (let k = 0; k < cands.length; k++) {
            const cnd = cands[k];
            const im = ensureLootItemMesh(this, cnd.key);
            if (!im) continue;
            let ci = itemCounts[cnd.key] || 0;
            if (ci >= im.instanceMatrix.count) continue;
            itemCounts[cnd.key] = ci + 1;
            const hs = hash(seedI, k * 7 + 3, 31);
            const hr = hash(seedI, k * 11 + 5, 47);
            const hy = hash(seedI, k * 13 + 9, 59);
            const tiltH = hash(seedI, k * 17 + 1, 71);
            const longItem = cnd.key === 'fx/item_staff' || cnd.key === 'fx/item_arrows' || cnd.key === 'fx/item_sword' ||
              cnd.key === 'fx/item_scimitar' || cnd.key === 'fx/item_axe' || cnd.key === 'fx/item_bow' ||
              cnd.key === 'fx/item_logs' || cnd.key === 'fx/item_scroll' || cnd.key === 'fx/item_cape' || cnd.key === 'fx/item_gloves';
            const angle = k * (TAU / cands.length) + hs * 0.85 + seedI * 0.013;
            const rr = (longItem ? (3.2 + hr * 8.5) : (4.5 + hr * 13.5)) * s;
            const ix = con.x + Math.cos(angle) * rr;
            const iz = con.y + Math.sin(angle) * rr;
            const bob = 0.5 + 0.5 * Math.sin(time * 1.6 + seedI * 0.021 + k * 1.7);
            const iscale = (LOOT_ITEM_SCALE[cnd.key] || 1.0) * s;
            const tiltAmt = longItem ? 0.10 : 0.06;
            const rx = (tiltH - 0.5) * 2 * tiltAmt;
            const rz = (hy - 0.5) * 1.3 * tiltAmt;
            const ry2 = (hs * 0.6 + seedI * 0.004) * TAU;
            const iy = h + yOff + (9.8 + bob * 0.5) * s;
            setInstMat(im, ci, ix, iy, iz, rx, ry2, rz, iscale, iscale, iscale);
            let tk = cnd.rank > 0 ? 0.07 + 0.05 * cnd.rank : 0;
            if (con.bossDrop) tk = Math.max(tk, 0.16);
            if (tk > 0) {
              const rar = cnd.rank > 0 ? RS.RARITY[RS.RARITY_ORDER[cnd.rank]] : null;
              hexToColor(rar && rar.color ? rar.color : '#ffd166', _tmpCol);
              _col.setRGB(1 - tk * (1 - _tmpCol.r), 1 - tk * (1 - _tmpCol.g), 1 - tk * (1 - _tmpCol.b));
            } else {
              _col.copy(_white);
            }
            im.setColorAt(ci, _col);
          }
        }
        if (fxNear) {
          const lv = RS.LootVis;
          const allowBeam = !(lv && lv.shouldDrawBeam && !lv.shouldDrawBeam(con));
          const sum = (lv && lv.containerSummary) ? lv.containerSummary(con) : null;
          const effRank = sum ? (sum.pass ? sum.bestRank : -1) : (con.glintRank || 0);
          if (allowBeam && effRank >= 1) {
            const rar = RS.RARITY[RS.RARITY_ORDER[effRank]] || RS.RARITY.uncommon;
            const pulse = 0.5 + 0.5 * Math.sin(time * 2.7 + (con.seed || 0) * 0.05);
            this.pushGlow(con.x, h + 2.2, con.y, 34 + effRank * 9, rar.color, 0.18 + 0.1 * pulse);
            this.pushGlint(con.x, h + 44 + 4 * pulse, con.y, 3.4 + 2.2 * pulse + effRank * 0.6, rar.color, 1.0 + 0.35 * pulse);
          }
        }
        // Boss spoils piles get a larger golden glow, rotating ring, halo,
        // bright glint and drifting motes so they read as the dungeon prize.
        if (con.bossDrop && fxNear) {
          const bp = 0.5 + 0.5 * Math.sin(time * 2.2 + (con.seed || 0) * 0.03);
          this.pushGlow(con.x, h + 2.4, con.y, 82 + 14 * bp, '#ffd166', 0.34 + 0.16 * bp);
          this.pushThinRing(con.x, h + 2.8, con.y, 52 + 5 * bp, '#ffe9a8', 0.75 + 0.25 * bp, time * 0.5);
          this.pushHalo(con.x, h + 68, con.y, 40 + 9 * bp, '#ffd166', 0.48 + 0.2 * bp);
          this.pushGlint(con.x, h + 68 + 8 * bp, con.y, 5.0 + 2.6 * bp, '#fff2c0', 1.0 + 0.3 * bp);
          if (Math.random() < stepDt * 6.0) {
            hexToColor('#ffd166', _tmpCol);
            this._spawnFxPart(0, con.x + (Math.random() - 0.5) * 44, h + 18 + Math.random() * 40, con.y + (Math.random() - 0.5) * 44,
              (Math.random() - 0.5) * 18, 30 + Math.random() * 48, (Math.random() - 0.5) * 18,
              0.55 + Math.random() * 0.7, 2.0 + Math.random() * 2.2, _tmpCol.r, _tmpCol.g, _tmpCol.b, 4, 0.8, 0);
          }
        }
        continue;
      }

      if (con.type === 'barrel' || con.type === 'cratebox') {
        // Smashables stand until broken (hidden above by con.broken).
        const idx = counts[con.type];
        if (idx < dyn[con.type].instanceMatrix.count) {
          counts[con.type]++;
          const s = con.type === 'barrel' ? 1.2 : 1.1;
          const ry = hash(Math.floor(con.x), Math.floor(con.y), 17) * TAU;
          setInstMat(dyn[con.type], idx, con.x, h, con.y, 0, ry, 0, s, s, s);
          dyn[con.type].setColorAt(idx, _white);
        }
        continue;
      }

      if (con.type === 'wreck') {
        // Crystal Shrine: stone dais + crystal cluster tinted by its buff.
        const s = 1.25;
        const ry = -(con.rot || 0);
        let bi = counts.wreckBase;
        if (bi < dyn.wreckBase.instanceMatrix.count) {
          counts.wreckBase++;
          setInstMat(dyn.wreckBase, bi, con.x, h, con.y, 0, ry, 0, s, s, s);
          dyn.wreckBase.setColorAt(bi, _white);
        }
        let bdef = null;
        if (RS.Loot && RS.Loot.shrineBuffFor) bdef = RS.Loot.shrineBuffFor(con);
        const buffCol = bdef ? bdef.color : '#ffd166';
        const closed = con.state === 'closed';
        const pulse = 0.5 + 0.5 * Math.sin(time * 1.9 + (con.seed || 0) * 0.011);
        hexToColor(buffCol, _tmpCol);
        const bright = closed ? 1.15 + 0.35 * pulse : 0.62 + 0.1 * pulse;
        let ci = counts.wreckCrystal;
        if (ci < dyn.wreckCrystal.instanceMatrix.count) {
          counts.wreckCrystal++;
          const sway = 0.04 * Math.sin(time * 1.5 + (con.seed || 0) * 0.007);
          const bob = closed ? 3 + 3 * pulse : 0;
          setInstMat(dyn.wreckCrystal, ci, con.x, h + bob, con.y, sway, ry, sway * 0.5, s, s, s);
          _col.setRGB(_tmpCol.r * bright, _tmpCol.g * bright, _tmpCol.b * bright);
          dyn.wreckCrystal.setColorAt(ci, _col);
        }
        if (fxNear) {
          this.pushGlow(con.x, h + 2.2, con.y, 74 + 14 * pulse, buffCol, closed ? 0.26 + 0.12 * pulse : 0.1);
          if (closed) {
            this.pushThinRing(con.x, h + 2.6, con.y, 66 + 3 * pulse, buffCol, 0.55 + 0.25 * pulse, time * 0.5);
            this.pushHalo(con.x, h + 74 * s + 8, con.y, 26 + 9 * pulse, buffCol, 0.42 + 0.2 * pulse);
            this.pushGlint(con.x, h + 88 * s + 4 * pulse, con.y, 3.2 + 2 * pulse, buffCol, 1.0 + 0.35 * pulse);
            if (fxTight && Math.random() < stepDt * 4.2) {
              hexToColor(buffCol, _tmpCol);
              this._spawnFxPart(0, con.x + (Math.random() - 0.5) * 34, h + 30 + Math.random() * 62, con.y + (Math.random() - 0.5) * 34,
                (Math.random() - 0.5) * 12, 16 + Math.random() * 26, (Math.random() - 0.5) * 12,
                0.65 + Math.random() * 0.8, 1.8 + Math.random() * 1.8, _tmpCol.r, _tmpCol.g, _tmpCol.b, 4, 0.8, 0);
            }
          }
        }
        continue;
      }

      if (con.type === 'keycache') {
        // Hidden Iron Key stash: gold chest with hinged lid and a floating key
        // emblem that spins over it while closed.
        const s = 0.8;
        const open = con.state !== 'closed';
        const ry = -(con.seed || 0) * 0.001;
        const lidK = stepLidSpring(con, open ? 1 : 0, stepDt);
        const lidAngle = -lidK * 1.08;
        let bi = counts.keycacheBase;
        if (bi < dyn.keycacheBase.instanceMatrix.count) {
          counts.keycacheBase++;
          setInstMat(dyn.keycacheBase, bi, con.x, h, con.y, 0, ry, 0, s, s, s);
          dyn.keycacheBase.setColorAt(bi, _white);
        }
        let li = counts.keycacheLid;
        if (li < dyn.keycacheLid.instanceMatrix.count) {
          counts.keycacheLid++;
          const hingeZ = -14 * s;
          const hx = con.x + hingeZ * Math.sin(ry);
          const hz = con.y + hingeZ * Math.cos(ry);
          setInstMat(dyn.keycacheLid, li, hx, h + 32 * s, hz, lidAngle, ry, 0, s, s, s);
          dyn.keycacheLid.setColorAt(li, _white);
        }
        if (!open) {
          let ei = counts.keyEmblem;
          if (ei < dyn.keyEmblem.instanceMatrix.count) {
            counts.keyEmblem++;
            const seed = (con.seed || 0) * 0.01;
            const bob = 80 + Math.sin(time * 2.2 + seed) * 7;
            const es = 0.8 + 0.06 * Math.sin(time * 2.8 + seed);
            setInstMat(dyn.keyEmblem, ei, con.x, h + bob, con.y, 0, time * 1.6, 0, es, es, es);
            dyn.keyEmblem.setColorAt(ei, _white);
          }
          if (fxNear) {
            const pulse = 0.5 + 0.5 * Math.sin(time * 2.4 + (con.seed || 0) * 0.01);
            this.pushGlow(con.x, h + 2.2, con.y, 42 + 8 * pulse, '#ffe066', 0.24 + 0.1 * pulse);
            this.pushThinRing(con.x, h + 2.6, con.y, 34 + 4 * pulse, '#ffe066', 0.55 + 0.25 * pulse, time * 0.8);
            this.pushHalo(con.x, h + 82, con.y, 22 + 8 * pulse, '#ffe066', 0.4 + 0.18 * pulse);
            this.pushGlint(con.x, h + 96 + 4 * pulse, con.y, 3 + 2 * pulse, '#ffe066', 1.0 + 0.35 * pulse);
          }
        }
        continue;
      }

      if (con.type === 'journal') {
        // Tattered Journal: stone lectern with an open book, wax seal and
        // candle. Unread journals glow warm; read ones go dim stone-grey.
        const s = 0.95;
        const ry = -(con.rot || 0);
        const read = !!con.read;
        let bi = counts.journalBase;
        if (bi < dyn.journalBase.instanceMatrix.count) {
          counts.journalBase++;
          setInstMat(dyn.journalBase, bi, con.x, h, con.y, 0, ry, 0, s, s, s);
          dyn.journalBase.setColorAt(bi, read ? _col.setRGB(0.76, 0.76, 0.72) : _white);
        }
        let bki = counts.journalBook;
        if (bki < dyn.journalBook.instanceMatrix.count) {
          counts.journalBook++;
          const bob = read ? 0 : 1.2 * Math.sin(time * 2.0 + (con.seed || 0) * 0.01);
          setInstMat(dyn.journalBook, bki, con.x, h + bob, con.y, 0, ry, 0, s, s, s);
          dyn.journalBook.setColorAt(bki, read ? _col.setRGB(0.72, 0.7, 0.65) : _white);
        }
        if (!read && fxNear) {
          const pulse = 0.5 + 0.5 * Math.sin(time * 2.1 + (con.seed || 0) * 0.01);
          this.pushGlow(con.x, h + 2.2, con.y, 46 + 8 * pulse, '#ffd166', 0.18 + 0.08 * pulse);
          this.pushHalo(con.x, h + 76 * s, con.y, 15 + 6 * pulse, '#ffe8a0', 0.34 + 0.16 * pulse);
          this.pushGlint(con.x, h + 84, con.y, 3 + 2 * pulse, '#ffe8a0', 0.9 + 0.3 * pulse);
        }
        continue;
      }

      // Chests (Reliquary) and lockers (Vault Coffer): articulated lid rig.
      const closed = con.state === 'closed';
      const lidK = stepLidSpring(con, closed ? 0 : 1, stepDt);
      const lidAngle = -lidK * 1.1;
      const isLocker = con.type === 'locker';
      const s = isLocker ? 1.9 : 1.8;
      const sx = s * (isLocker ? 1.12 : 1);
      const sz = s * (isLocker ? 1.22 : 1);
      const ry = -(con.rot || 0);
      const tintR = isLocker ? 0.86 : 1, tintG = isLocker ? 0.9 : 1, tintB = isLocker ? 1.05 : 1;

      const isLegendaryChest = (con.glintRank || 0) >= 3 || con.rarity === 'legendary' || con.rarity === 'epic' || !!con.bossChest;
      const glbReady = this._containerGlbReady || {};
      if (closed && isLegendaryChest && glbReady.chestLegendary && counts.chestLegendary < dyn.chestLegendary.instanceMatrix.count) {
        const lgi = counts.chestLegendary++;
        setInstMat(dyn.chestLegendary, lgi, con.x, h, con.y, 0, ry, 0, sx, s, sz);
        dyn.chestLegendary.setColorAt(lgi, _white);
      } else if (closed && isLocker && glbReady.chestIron && counts.chestIron < dyn.chestIron.instanceMatrix.count) {
        const iri = counts.chestIron++;
        setInstMat(dyn.chestIron, iri, con.x, h, con.y, 0, ry, 0, sx, s, sz);
        dyn.chestIron.setColorAt(iri, _white);
      } else {
        let bi = counts.chestBase;
        if (bi < dyn.chestBase.instanceMatrix.count) {
          counts.chestBase++;
          setInstMat(dyn.chestBase, bi, con.x, h, con.y, 0, ry, 0, sx, s, sz);
          dyn.chestBase.setColorAt(bi, _col.setRGB(tintR, tintG, tintB));
        }
        let li = counts.chestLid;
        if (li < dyn.chestLid.instanceMatrix.count) {
          counts.chestLid++;
          const hingeZ = -23 * sz;
          const hx = con.x + hingeZ * Math.sin(ry);
          const hz = con.y + hingeZ * Math.cos(ry);
          setInstMat(dyn.chestLid, li, hx, h + 44 * s, hz, lidAngle, ry, 0, sx, s, sz);
          dyn.chestLid.setColorAt(li, _col.setRGB(tintR, tintG, tintB));
        }
      }

      // Locked closed chests: iron chain overlay, amber ward ring, padlock.
      if (closed && con.locked) {
        let ch = counts.chestChain;
        if (ch < dyn.chestChain.instanceMatrix.count) {
          counts.chestChain++;
          setInstMat(dyn.chestChain, ch, con.x, h, con.y, 0, ry, 0, sx, s, sz);
          dyn.chestChain.setColorAt(ch, _white);
        }
        if (fxNear) {
          const pulse = 0.5 + 0.5 * Math.sin(time * 2.8 + (con.seed || 0) * 0.07);
          const radius = 48 * s * 0.64 + 4;
          this.pushRing(con.x, h + 1.5, con.y, radius, '#e8a02c', 0.85 + 0.3 * pulse, 0);
          this.pushThinRing(con.x, h + 2.0, con.y, radius * 0.76, '#ffd98a', 0.55 + 0.22 * pulse, time * 0.5);
          const padTop = h + 62 * s + 52;
          const padIdx = this._padN;
          if (padIdx < this.padlockMesh.instanceMatrix.count) {
            this._padN++;
            const padScale = 0.68 * pulse + 0.42;
            setInstMat(this.padlockMesh, padIdx, con.x, padTop + Math.sin(time * 2.2 + (con.seed || 0) * 0.05) * 5, con.y, 0, time * 0.8, 0, padScale, padScale, padScale);
            this.padlockMesh.setColorAt(padIdx, _white);
          }
          this.pushHalo(con.x, padTop + 12, con.y, 28 + 8 * pulse, '#ffcc66', 0.28 + 0.13 * pulse);
        }
      } else if (closed && fxNear && (con.glintRank || 0) >= 2) {
        // Rare closed chests twinkle with a few rarity-coloured stars.
        const order = RS.RARITY_ORDER || [];
        const rar = RS.RARITY[order[con.glintRank]] || RS.RARITY.rare;
        hexToColor(rar.color, _tmpCol);
        const strength = con.glintRank >= 4 ? 1 : (con.glintRank === 3 ? 0.84 : 0.7);
        const stars = con.glintRank >= 4 ? 3 : (con.glintRank === 3 ? 2 : 1);
        const seed = (con.seed || 0) % 97;
        for (let k = 0; k < stars; k++) {
          const gi = this._glintN;
          if (gi >= this.glintMesh.instanceMatrix.count) break;
          const ph = time * 1.9 + seed * 0.31 + k * 2.1;
          const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(ph));
          const sxOff = (k === 0 ? 0 : (k === 1 ? -con.w * 0.45 : con.w * 0.45));
          const gy = h + 76 * s + 26 + (k === 2 ? -4 : 0);
          this._glintN++;
          const gs = (3.2 + 3.2 * tw) * strength * 1.1;
          setInstMat(this.glintMesh, gi, con.x + sxOff, gy, con.y + (k === 1 ? 2 : 0), 0.4, time * 2.2 + k, 0.3, gs, gs * 1.4, gs);
          _col.setRGB(_tmpCol.r * 1.6, _tmpCol.g * 1.6, _tmpCol.b * 1.6);
          this.glintMesh.setColorAt(gi, _col);
        }
      }

      if (!closed && fxNear) {
        // Open chests leak a soft rarity glow from the mouth while loot remains.
        if ((con.glintRank || 0) >= 1 && con.items && con.items.length) {
          const rar = RS.RARITY[RS.RARITY_ORDER[con.glintRank]] || RS.RARITY.uncommon;
          const pulse = 0.5 + 0.5 * Math.sin(time * 2.4 + (con.seed || 0) * 0.06);
          this.pushGlow(con.x, h + 2.2, con.y, 60 + con.glintRank * 12, rar.color, 0.2 + 0.1 * pulse);
          this.pushHalo(con.x, h + 86 * s, con.y, 28 + 10 * pulse, rar.color, 0.36 + 0.16 * pulse);
        }
      }
    }

    // Harvest nodes (routed to tier-specific Blender nature/ore/tree GLBs).
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n || n.state === 'depleted') continue;
      const type = n.type;
      const tier = n.nodeTier || 1;
      const seed = n.seed || 0;
      let meshKey = type;
      let baseScale = 1.0;
      if (type === 'ore') {
        meshKey = tier >= 3 ? 'ore_runite' : (tier === 2 ? 'ore_mithril' : 'ore');
      } else if (type === 'wood') {
        if (tier >= 4 || (tier === 3 && (seed % 5 === 0))) {
          meshKey = 'wood_magic';
          baseScale = 0.25;
        } else if (tier === 3) {
          meshKey = 'wood_yew';
          baseScale = 0.25;
        } else if (tier === 2) {
          meshKey = 'wood_willow';
          baseScale = 0.27;
        }
      }
      const mesh = dyn.nodes[meshKey] || dyn.nodes[type] || dyn.nodes.scrap;
      const idx = nodeCounts[meshKey] !== undefined ? nodeCounts[meshKey] : 0;
      if (idx >= mesh.instanceMatrix.count) continue;
      nodeCounts[meshKey] = idx + 1;
      const h = indoor ? 0 : this.meshHeightRaw(n.x, n.y);
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.0 + seed * 0.002);
      const searching = !!(search && search.c === n);
      const pop = Math.max(0, Math.min(1, n.popT || 0));
      const s = baseScale * (1 + 0.04 * pulse + 0.12 * pop);
      const ry = seed * 0.001 + (baseScale < 0.5 ? 0.015 : 0.06) * Math.sin(time * 0.9 + seed * 0.001);
      setInstMat(mesh, idx, n.x, h, n.y, 0, ry, 0, s, s, s);
      mesh.setColorAt(idx, _white);
      const dCam = cam ? Math.hypot(n.x - camX, n.y - camY) : 0;
      if (dCam < 1300) {
        const col = NODE_FX_COLOR[meshKey] || NODE_FX_COLOR[type] || '#ffd166';
        const glowR = (type === 'fish' ? 58 : 68) + 10 * pulse;
        this.pushGlow(n.x, h + 2.2, n.y, glowR, col, 0.16 + 0.08 * pulse + (searching ? 0.16 : 0));
        if (searching) {
          const frac = clamp((search.t || 0) / Math.max(0.01, search.time || 1), 0, 1);
          this.pushThinRing(n.x, h + 2.6, n.y, 56, col, 0.72 + 0.24 * pulse, time * 0.9);
          this.pushRing(n.x, h + 2.4, n.y, 56 * Math.max(0.16, frac), col, 1.05 + 0.25 * pulse, 0);
          this.pushHalo(n.x, h + 58, n.y, 28 + 12 * frac, col, 0.48 + 0.2 * pulse);
          if (Math.random() < stepDt * 7.0) {
            hexToColor(col, _tmpCol);
            this._spawnFxPart(0, n.x + (Math.random() - 0.5) * 32, h + 24 + Math.random() * 36, n.y + (Math.random() - 0.5) * 32,
              (Math.random() - 0.5) * 36, 40 + Math.random() * 70, (Math.random() - 0.5) * 36,
              0.35 + Math.random() * 0.35, 2.2 + Math.random() * 1.6, _tmpCol.r, _tmpCol.g, _tmpCol.b, -20, 0.7, 0);
          }
        } else if (dCam < 1000) {
          this.pushGlint(n.x, h + 66 + 4 * pulse, n.y, 2.6 + 1.8 * pulse, col, 0.8 + 0.3 * pulse);
        }
      }
    }

    // Commit counts.
    for (const name in counts) {
      const m = dyn[name];
      if (!m) continue;
      m.count = counts[name];
      if (counts[name] > 0) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
    for (const t in nodeCounts) {
      const m = dyn.nodes[t];
      if (!m) continue;
      m.count = nodeCounts[t];
      if (nodeCounts[t] > 0) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
    this._nodeCounts = nodeCounts;
    if (this.lootItems) {
      for (const key in this.lootItems) {
        const m = this.lootItems[key];
        if (!m) continue;
        const cnt = itemCounts[key] || 0;
        m.count = cnt;
        if (cnt > 0) {
          m.instanceMatrix.needsUpdate = true;
          if (m.instanceColor) m.instanceColor.needsUpdate = true;
        }
      }
    }
  };

  // ------------------------------------------------------------ effect pushers
  Scene3D.prototype.pushRing = function (x, y, z, radius, colorHex, brightness, rotY) {
    const mesh = this.ringMesh;
    const i = this._ringN;
    if (i >= mesh.instanceMatrix.count) return;
    this._ringN++;
    setInstMat(mesh, i, x, y, z, 0, rotY || 0, 0, radius, 1, radius);
    hexToColor(colorHex, _col);
    _col.multiplyScalar(brightness);
    mesh.setColorAt(i, _col);
  };
  Scene3D.prototype.pushThinRing = function (x, y, z, radius, colorHex, brightness, rotY) {
    const mesh = this.thinRingMesh;
    const i = this._thinN;
    if (i >= mesh.instanceMatrix.count) return;
    this._thinN++;
    setInstMat(mesh, i, x, y, z, 0, rotY || 0, 0, radius, 1, radius);
    hexToColor(colorHex, _col);
    _col.multiplyScalar(brightness);
    mesh.setColorAt(i, _col);
  };
  Scene3D.prototype.pushGlow = function (x, y, z, radius, colorHex, brightness) {
    const mesh = this.glowMesh;
    const i = this._glowN;
    if (i >= mesh.instanceMatrix.count) return;
    this._glowN++;
    setInstMat(mesh, i, x, y, z, 0, 0, 0, radius * 2, 1, radius * 2);
    hexToColor(colorHex, _col);
    _col.multiplyScalar(brightness);
    mesh.setColorAt(i, _col);
  };
  Scene3D.prototype.pushBolt = function (x, y, z, size, colorHex, brightness) {
    const mesh = this.boltMesh;
    const i = this._boltN;
    if (i >= mesh.instanceMatrix.count) return;
    this._boltN++;
    setInstMat(mesh, i, x, y, z, 0, this._time * 2.0, 0, size, size, size);
    hexToColor(colorHex, _col);
    _col.multiplyScalar(brightness);
    mesh.setColorAt(i, _col);
  };
  Scene3D.prototype.pushZBeam = function (x, y, z, radius, height, colorHex, brightness) {
    const mesh = this.zbeamMesh;
    const i = this._zbeamN;
    if (i >= mesh.instanceMatrix.count) return;
    this._zbeamN++;
    setInstMat(mesh, i, x, y, z, 0, 0, 0, radius, height, radius);
    hexToColor(colorHex, _col);
    _col.multiplyScalar(brightness);
    mesh.setColorAt(i, _col);
  };
  Scene3D.prototype.pushArc = function (x, y, z, reach, ang, colorHex, brightness) {
    const mesh = this.arcMesh;
    const i = this._arcN;
    if (i >= mesh.instanceMatrix.count) return;
    this._arcN++;
    setInstMat(mesh, i, x, y, z, 0, -ang, 0, reach, 1, reach);
    hexToColor(colorHex, _col);
    _col.multiplyScalar(brightness);
    mesh.setColorAt(i, _col);
  };
  // Camera-facing soft halo (billboarded additive glow). Used for spell orbs,
  // impacts, fire cores and portal beams so glows read from the 3/4 camera.
  Scene3D.prototype.pushHalo = function (x, y, z, radius, colorHex, brightness) {
    const mesh = this.haloMesh;
    if (!mesh) return;
    const i = this._haloN;
    if (i >= mesh.instanceMatrix.count) return;
    this._haloN++;
    const q = this.camera ? this.camera.quaternion : null;
    if (q) setInstMatQuat(mesh, i, x, y, z, q, radius * 2, radius * 2, 1);
    else setInstMat(mesh, i, x, y, z, 0, 0, 0, radius * 2, radius * 2, 1);
    hexToColor(colorHex, _col);
    _col.multiplyScalar(brightness);
    mesh.setColorAt(i, _col);
  };

  Scene3D.prototype.pushGlint = function (x, y, z, size, colorHex, brightness) {
    const mesh = this.glintMesh;
    const i = this._glintN;
    if (i >= mesh.instanceMatrix.count) return;
    this._glintN++;
    setInstMat(mesh, i, x, y, z, 0.4, this._time * 2.4, 0.3, size, size * 1.4, size);
    hexToColor(colorHex, _col);
    _col.multiplyScalar(brightness);
    mesh.setColorAt(i, _col);
  };
  // Camera-facing starburst flash (additive 12-ray card). `radius` is the
  // world-space radius; `rot` spins the burst around the view axis.
  Scene3D.prototype.pushBurst = function (x, y, z, radius, colorHex, brightness, rot) {
    const mesh = this.burstMesh;
    if (!mesh) return;
    const i = this._burstN;
    if (i >= mesh.instanceMatrix.count) return;
    this._burstN++;
    const camQ = this.camera ? this.camera.quaternion : null;
    if (camQ) {
      _fxQ.copy(camQ);
      _fxQ.multiply(_fxQZ.setFromAxisAngle(_Z, rot || 0));
      setInstMatQuat(mesh, i, x, y, z, _fxQ, radius, radius, 1);
    } else {
      setInstMat(mesh, i, x, y, z, 0, 0, rot || 0, radius, radius, 1);
    }
    hexToColor(colorHex, _col);
    _col.multiplyScalar(brightness);
    mesh.setColorAt(i, _col);
  };
  // Mix a stone arch's vertex colours toward `tintHex` by `alpha` (0 = natural
  // stone). `hexToColor` already yields linear colour under the linear colour
  // workflow; darken it a little so the tint reads richly under bright sun.
  function tintStone(hex, alpha) {
    hexToColor(hex, _col);
    const k = 0.45;
    const lr = _col.r * k, lg = _col.g * k, lb = _col.b * k;
    _col.setRGB(1 + (lr - 1) * alpha, 1 + (lg - 1) * alpha, 1 + (lb - 1) * alpha);
    return _col;
  }
  Scene3D.prototype.pushArch = function (x, y, z, tintHex, alpha, scale) {
    const mesh = this.archMesh;
    const i = this._archN;
    if (!mesh || i >= mesh.instanceMatrix.count) return;
    this._archN++;
    const s = scale || 1;
    setInstMat(mesh, i, x, y, z, 0, 0, 0, s, s, s);
    if (tintHex && alpha > 0) tintStone(tintHex, alpha);
    else _col.setRGB(1, 1, 1);
    mesh.setColorAt(i, _col);
  };
  Scene3D.prototype.pushWard = function (x, y, z, tintHex, alpha, scale) {
    const mesh = this.wardMesh;
    const i = this._wardN;
    if (!mesh || i >= mesh.instanceMatrix.count) return;
    this._wardN++;
    const s = scale || 1;
    setInstMat(mesh, i, x, y, z, 0, 0, 0, s, s, s);
    if (tintHex && alpha > 0) tintStone(tintHex, alpha);
    else _col.setRGB(1, 1, 1);
    mesh.setColorAt(i, _col);
  };

  // Add a line segment to the lightning buffer.
  function addLineSeg(x0, y0, z0, x1, y1, z1, r, g, b) {
    const seg = this._segN;
    if (seg >= this._lineCap) return;
    const p = this._linePos, c = this._lineCol;
    const o = seg * 6;
    p[o] = x0; p[o + 1] = y0; p[o + 2] = z0;
    p[o + 3] = x1; p[o + 4] = y1; p[o + 5] = z1;
    c[o] = r; c[o + 1] = g; c[o + 2] = b;
    c[o + 3] = r; c[o + 4] = g; c[o + 5] = b;
    this._segN = seg + 1;
  }

  // =================================================== 3D FX particles & lights
  // Fixed-size 3D particle pool rendered with two instanced meshes:
  // billboarded additive glow sprites (sparks, embers, spell motes) and opaque
  // low-poly debris chunks (wood chips, stone shards). Nothing allocates per
  // frame; bursts recycle slots from a ring cursor.
  Scene3D.prototype._spawnFxPart = function (kind, x, y, z, vx, vy, vz, life, size, r, g, b, gravity, drag, spin) {
    const parts = this._fxParts;
    if (!parts || !parts.length) return null;
    for (let k = 0; k < parts.length; k++) {
      this._fxCursor = (this._fxCursor + 1) % parts.length;
      const p = parts[this._fxCursor];
      if (p.active) continue;
      p.active = true;
      p.kind = kind;
      p.x = x; p.y = y; p.z = z;
      p.vx = vx; p.vy = vy; p.vz = vz;
      p.life = life; p.maxLife = life;
      p.size = size;
      p.r = r; p.g = g; p.b = b;
      p.gravity = gravity || 0;
      p.drag = drag || 0;
      p.rot = Math.random() * TAU;
      p.spin = spin || 0;
      return p;
    }
    return null;
  };

  // Spawn a 3D particle burst at a world position. `opts`:
  //   color, count, height (emission above terrain), jitter, spread, speed,
  //   up, gravity, drag, sizeMin/sizeMax, lifeMin/lifeMax, dirX/dirY,
  //   debris (chunk count), debrisColor,
  //   flashColor/flashIntensity/flashDist/flashLife (transient point light).
  Scene3D.prototype.spawnFx = function (x, y, opts) {
    if (!this.ready || !this._fxParts) return;
    const o = opts || {};
    const ground = (this.world && this.world.isDungeon) ? 0 : this.meshHeightRaw(x, y);
    const baseH = ground + (o.height || 0);
    const count = o.count || 8;
    const speed = o.speed || 90;
    const up = o.up || 80;
    const lifeMin = o.lifeMin || 0.22;
    const lifeMax = o.lifeMax || 0.55;
    const sizeMin = o.sizeMin || 2.2;
    const sizeMax = o.sizeMax || 5;
    const gravity = o.gravity === undefined ? 160 : o.gravity;
    const drag = o.drag === undefined ? 1.8 : o.drag;
    const jitter = o.jitter === undefined ? 12 : o.jitter;
    const spread = o.spread || 0;
    const dirX = o.dirX || 0, dirY = o.dirY || 0;
    hexToColor(o.color || '#ffd28a', _tmpCol);
    const cr = _tmpCol.r, cg = _tmpCol.g, cb = _tmpCol.b;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const sp = speed * (0.35 + Math.random() * 0.95);
      const px = x + (Math.random() - 0.5) * spread;
      const pz = y + (Math.random() - 0.5) * spread;
      const py = baseH + Math.random() * jitter;
      const vx = Math.cos(a) * sp + dirX;
      const vz = Math.sin(a) * sp + dirY;
      const vy = up * (0.45 + Math.random());
      const life = lifeMin + Math.random() * Math.max(0.01, lifeMax - lifeMin);
      const size = sizeMin + Math.random() * Math.max(0.01, sizeMax - sizeMin);
      this._spawnFxPart(0, px, py, pz, vx, vy, vz, life, size, cr, cg, cb, gravity, drag, 0);
    }
    const debris = o.debris || 0;
    if (debris > 0) {
      hexToColor(o.debrisColor || '#8a6a3c', _tmpCol);
      const dr = _tmpCol.r, dg = _tmpCol.g, db = _tmpCol.b;
      for (let i = 0; i < debris; i++) {
        const a = Math.random() * TAU;
        const sp = speed * (0.6 + Math.random() * 0.9);
        const px = x + (Math.random() - 0.5) * spread;
        const pz = y + (Math.random() - 0.5) * spread;
        const py = baseH + 8 + Math.random() * jitter;
        const dsize = 2.4 + Math.random() * 3.6;
        const dlife = 0.55 + Math.random() * 0.55;
        this._spawnFxPart(1, px, py, pz,
          Math.cos(a) * sp + dirX * 0.5, 90 + Math.random() * 160, Math.sin(a) * sp + dirY * 0.5,
          dlife, dsize, dr, dg, db, 520, 0.6, (Math.random() - 0.5) * 18);
      }
    }
    if (o.flashColor && o.flashIntensity) {
      this.flashLight(x, baseH + (o.flashHeight || 30), y, o.flashColor, o.flashIntensity,
        o.flashDist || 800, o.flashLife || 0.22);
    }
  };

  // Transient point light flash (decays over `life` seconds).
  Scene3D.prototype.flashLight = function (x, y, z, colorHex, intensity, dist, life) {
    this._flashLights.push({
      x: x, y: y, z: z, color: colorHex, intensity: intensity,
      dist: dist || 800, life: life || 0.2, t: 0
    });
  };

  Scene3D.prototype._updateFxParticles = function (dt, time) {
    const parts = this._fxParts;
    const sparkMesh = this.fxSparkMesh;
    const debrisMesh = this.fxDebrisMesh;
    if (!parts || !sparkMesh || !debrisMesh) return;
    const sparkCap = sparkMesh.instanceMatrix.count;
    const debrisCap = debrisMesh.instanceMatrix.count;
    const camQuat = this.camera ? this.camera.quaternion : null;
    let sn = 0, dn = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.vy -= p.gravity * dt;
      if (p.drag > 0) {
        const k = Math.max(0, 1 - p.drag * dt);
        p.vx *= k; p.vy *= k; p.vz *= k;
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const frac = p.life / p.maxLife;
      if (p.kind === 0) {
        if (sn >= sparkCap) continue;
        const s = p.size * (0.5 + 0.5 * frac);
        const fade = frac < 0.3 ? frac / 0.3 : 1;
        p.rot += p.spin * dt;
        if (camQuat) {
          _fxQ.copy(camQuat);
          _fxQ.multiply(_fxQZ.setFromAxisAngle(_Z, p.rot));
          setInstMatQuat(sparkMesh, sn, p.x, p.y, p.z, _fxQ, s * 1.1, s * 1.1, 1);
        } else {
          setInstMat(sparkMesh, sn, p.x, p.y, p.z, 0, 0, p.rot, s * 1.1, s * 1.1, 1);
        }
        _col.setRGB(p.r * fade, p.g * fade, p.b * fade);
        sparkMesh.setColorAt(sn, _col);
        sn++;
      } else {
        if (dn >= debrisCap) continue;
        p.rot += p.spin * dt;
        const fade = frac < 0.25 ? frac / 0.25 : 1;
        const s = p.size * (0.45 + 0.55 * Math.min(1, frac * 2));
        setInstMat(debrisMesh, dn, p.x, p.y, p.z, p.rot * 0.7, p.rot, 0, s, s * 0.72, s);
        _col.setRGB(p.r * fade, p.g * fade, p.b * fade);
        debrisMesh.setColorAt(dn, _col);
        dn++;
      }
    }
    sparkMesh.count = sn;
    debrisMesh.count = dn;
    if (sn > 0) {
      sparkMesh.instanceMatrix.needsUpdate = true;
      sparkMesh.instanceColor.needsUpdate = true;
    }
    if (dn > 0) {
      debrisMesh.instanceMatrix.needsUpdate = true;
      debrisMesh.instanceColor.needsUpdate = true;
    }
  };

  // ---- ambient dust motes / fireflies ------------------------------------
  // Biome-tinted additive sparkles drifting over the terrain (warm pollen in
  // pines, cool mineral motes in highlands, green spores in mirebog, embers in
  // ruins and salt spray on the shore; warm amber dust indoors). Fixed pool,
  // respawned around the camera focus so the field always feels alive without
  // allocating per frame.
  const MOTE_PALETTES = {
    pines: ['#ffe9a8', '#f7e07a', '#c8f6b8', '#fff2c8'],
    highlands: ['#cfe9ff', '#e4f4ff', '#a8d8ff', '#ffffff'],
    mirebog: ['#c9ff7a', '#e8ff9a', '#ffdf8a', '#a6f28a'],
    ruins: ['#ffd98a', '#ffe9b8', '#ffc97a'],
    shore: ['#fff4d8', '#bfefff', '#ffe9c0'],
    dungeon: ['#ffcf90', '#ffb066', '#ffe0b0'],
    default: ['#ffe9b0', '#fff2cc']
  };

  Scene3D.prototype._respawnMote = function (m, cx, cy, range, indoor, fresh) {
    let x, z;
    if (indoor && this.world && this.world.floor) {
      const F = this.world.floor;
      const x0 = Math.max(F.x0 + 34, cx - range), x1 = Math.min(F.x1 - 34, cx + range);
      const y0 = Math.max(F.y0 + 34, cy - range), y1 = Math.min(F.y1 - 34, cy + range);
      x = x0 + Math.random() * Math.max(1, x1 - x0);
      z = y0 + Math.random() * Math.max(1, y1 - y0);
    } else {
      const a = Math.random() * TAU;
      const r = 70 + Math.random() * Math.max(80, range - 70);
      x = cx + Math.cos(a) * r;
      z = cy + Math.sin(a) * r;
    }
    let pal = MOTE_PALETTES.default;
    if (indoor) pal = MOTE_PALETTES.dungeon;
    else if (RS.Biomes && RS.Biomes.at) {
      const bio = RS.Biomes.at(x, z);
      if (bio && bio.id && MOTE_PALETTES[bio.id]) pal = MOTE_PALETTES[bio.id];
    }
    hexToColor(pal[(Math.random() * pal.length) | 0], _tmpCol);
    m.r = _tmpCol.r; m.g = _tmpCol.g; m.b = _tmpCol.b;
    m.active = true;
    m.x = x; m.z = z;
    m.alt = indoor ? (8 + Math.random() * 52) : (14 + Math.random() * 86);
    m.vy = 2 + Math.random() * 12;
    m.bobAmp = 2.5 + Math.random() * 7;
    m.bobSpeed = 0.7 + Math.random() * 1.1;
    m.phase = Math.random() * TAU;
    m.twSpeed = 2.4 + Math.random() * 3.0;
    m.rot = Math.random() * TAU;
    m.spin = (Math.random() - 0.5) * 1.6;
    m.size = indoor ? (1.0 + Math.random() * 1.9) : (1.2 + Math.random() * 2.8);
    m.life = 7 + Math.random() * 8;
    m.age = fresh ? Math.random() * m.life * 0.6 : 0;
    m.fadeIn = 0.8 + Math.random() * 0.6;
    m.vx = (Math.random() - 0.5) * 14;
  };

  Scene3D.prototype._updateAmbientMotes = function (mode, opts, time, dt) {
    const mesh = this.moteMesh;
    const parts = this._moteParts;
    if (!mesh || !parts || !parts.length) return;
    const indoor = !!(this.world && this.world.isDungeon);
    const cam = this._lastCam || opts.cam;
    const cx = cam ? cam.x : 0, cy = cam ? cam.y : 0;
    const zoom = (cam && cam.userZoom) || 1;
    const range = indoor ? 620 : clamp(900 * zoom, 520, 1650);
    const camQuat = this.camera ? this.camera.quaternion : null;
    const cap = mesh.instanceMatrix.count;
    let n = 0;
    for (let i = 0; i < parts.length; i++) {
      const m = parts[i];
      if (!m.active) {
        if (this._moteSeen) continue;
        this._respawnMote(m, cx, cy, range, indoor, true);
      }
      m.age += dt;
      if (m.age >= m.life) {
        this._respawnMote(m, cx, cy, range, indoor, false);
        m.age = 0;
      }
      m.x += m.vx * dt;
      m.z += m.vy * dt;
      const dx = m.x - cx, dz = m.z - cy;
      if (dx * dx + dz * dz > range * range * 1.35) {
        this._respawnMote(m, cx, cy, range, indoor, true);
      }
      if (n >= cap) continue;
      const g = indoor ? 0 : this.meshHeightRaw(m.x, m.z);
      const bob = Math.sin(m.age * m.bobSpeed + m.phase) * m.bobAmp;
      const y = g + m.alt + bob;
      const fadeIn = Math.min(1, m.age / m.fadeIn);
      const fadeOut = Math.min(1, (m.life - m.age) / 1.4);
      const tw = 0.5 + 0.5 * Math.sin(m.age * m.twSpeed + m.phase * 1.7);
      const fade = fadeIn * Math.max(0, fadeOut);
      m.rot += m.spin * dt;
      const s = m.size * (0.85 + 0.3 * tw);
      if (camQuat) {
        _fxQ.copy(camQuat);
        _fxQ.multiply(_fxQZ.setFromAxisAngle(_Z, m.rot));
        setInstMatQuat(mesh, n, m.x, y, m.z, _fxQ, s, s, 1);
      } else {
        setInstMat(mesh, n, m.x, y, m.z, 0, 0, m.rot, s, s, 1);
      }
      const bright = fade * (0.34 + 0.56 * tw);
      _col.setRGB(m.r * bright, m.g * bright, m.b * bright);
      mesh.setColorAt(n, _col);
      n++;
    }
    this._moteSeen = true;
    mesh.count = n;
    if (n > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };

  // ---- smoke puffs (campfires, braziers, smash dust) ---------------------
  Scene3D.prototype._spawnSmokePuff = function (x, y, z, vx, vy, vz, life, size, r, g, b) {
    const parts = this._smokeParts;
    if (!parts || !parts.length) return null;
    for (let k = 0; k < parts.length; k++) {
      this._smokeCursor = (this._smokeCursor + 1) % parts.length;
      const p = parts[this._smokeCursor];
      if (p.active) continue;
      p.active = true;
      p.x = x; p.y = y; p.z = z;
      p.vx = vx; p.vy = vy; p.vz = vz;
      p.age = 0; p.life = life; p.size = size;
      p.r = r; p.g = g; p.b = b;
      return p;
    }
    return null;
  };

  Scene3D.prototype._updateSmoke = function (dt, time) {
    const mesh = this.smokeMesh;
    const parts = this._smokeParts;
    if (!mesh || !parts) return;
    const cap = mesh.instanceMatrix.count;
    const camQuat = this.camera ? this.camera.quaternion : null;
    let n = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) { p.active = false; continue; }
      // Buoyant rise: upward speed bleeds off, lateral drift eases out.
      p.vy = Math.max(4, p.vy - 14 * dt);
      const dragK = Math.max(0, 1 - 1.6 * dt);
      p.vx *= dragK; p.vz *= dragK;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const k = p.age / p.life;
      // Swell in quickly, then shrink away near the end of life to dissolve.
      const grow = Math.min(1, k * 3.2);
      const dissolve = k > 0.62 ? Math.max(0, 1 - (k - 0.62) / 0.38) : 1;
      const s = p.size * (0.48 + 0.8 * grow) * dissolve;
      if (s <= 0.1 || n >= cap) continue;
      if (camQuat) setInstMatQuat(mesh, n, p.x, p.y, p.z, camQuat, s * 1.18, s, 1);
      else setInstMat(mesh, n, p.x, p.y, p.z, 0, 0, 0, s * 1.18, s, 1);
      // Cool slightly toward pale grey as the puff thins.
      const bri = 0.72 + 0.28 * (1 - k * 0.5);
      _col.setRGB(p.r * bri, p.g * bri, p.b * bri);
      mesh.setColorAt(n, _col);
      n++;
    }
    mesh.count = n;
    if (n > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  };

  // ---- tumbling wooden shards from smashed barrels/crates -----------------
  Scene3D.prototype._spawnShatterPart = function (x, y, z, vx, vy, vz, sx, sy, sz, life, r, g, b, ground) {
    const parts = this._shatterParts;
    if (!parts || !parts.length) return null;
    for (let k = 0; k < parts.length; k++) {
      this._shatterCursor = (this._shatterCursor + 1) % parts.length;
      const p = parts[this._shatterCursor];
      if (p.active) continue;
      p.active = true;
      p.x = x; p.y = y; p.z = z;
      p.vx = vx; p.vy = vy; p.vz = vz;
      p.rx = Math.random() * TAU; p.ry = Math.random() * TAU; p.rz = Math.random() * TAU;
      p.vrx = (Math.random() - 0.5) * 18; p.vry = (Math.random() - 0.5) * 16; p.vrz = (Math.random() - 0.5) * 18;
      p.sx = sx; p.sy = sy; p.sz = sz;
      p.age = 0; p.life = life;
      p.r = r; p.g = g; p.b = b;
      p.bounced = 0;
      p.ground = ground;
      return p;
    }
    return null;
  };

  Scene3D.prototype.shatterContainer = function (con, ang) {
    if (!this.ready || !this._shatterParts || !con) return;
    const indoor = !!(this.world && this.world.isDungeon);
    const h = indoor ? 0 : this.meshHeightRaw(con.x, con.y);
    const isCrate = con.type === 'cratebox';
    const angDir = ang || 0;
    // Shards splatter back along the swing (matching the 2D debris fan),
    // while dust drifts away from the attacker along the strike direction.
    const dir = angDir + Math.PI;
    const px = Math.cos(dir), pz = Math.sin(dir);
    const sxDir = Math.cos(angDir), szDir = Math.sin(angDir);
    // Wood tones sampled from the barrel/crate art.
    const woods = [[0.72, 0.5, 0.28], [0.62, 0.42, 0.22], [0.8, 0.58, 0.34], [0.55, 0.36, 0.18]];
    const plankN = isCrate ? 14 : 12;
    for (let i = 0; i < plankN; i++) {
      const col = woods[(i + Math.floor(Math.random() * 3)) % woods.length];
      const a = Math.random() * TAU;
      const outSpeed = 120 + Math.random() * 190;
      const dx = Math.cos(a) * 0.5 + px * 0.85;
      const dz = Math.sin(a) * 0.5 + pz * 0.85;
      const sx = isCrate ? 8 + Math.random() * 10 : 3.2 + Math.random() * 2.4;
      const sy = isCrate ? 2.6 + Math.random() * 2.0 : 9 + Math.random() * 12;
      const sz = isCrate ? 3 + Math.random() * 4 : 3 + Math.random() * 2.4;
      const life = 1.5 + Math.random() * 1.2;
      this._spawnShatterPart(
        con.x + (Math.random() - 0.5) * 24, h + 14 + Math.random() * 26, con.y + (Math.random() - 0.5) * 24,
        dx * outSpeed, 150 + Math.random() * 190, dz * outSpeed,
        sx, sy, sz, life, col[0], col[1], col[2], h);
    }
    // Bigger lid/stave chunks tumbling a little higher.
    for (let i = 0; i < 4; i++) {
      const col = woods[i % woods.length];
      const a = Math.random() * TAU;
      this._spawnShatterPart(
        con.x + (Math.random() - 0.5) * 18, h + 24 + Math.random() * 20, con.y + (Math.random() - 0.5) * 18,
        (Math.cos(a) * 0.6 + px) * (140 + Math.random() * 120),
        190 + Math.random() * 160,
        (Math.sin(a) * 0.6 + pz) * (140 + Math.random() * 120),
        5 + Math.random() * 6, 5 + Math.random() * 6, 16 + Math.random() * 12,
        1.6 + Math.random() * 1.1, col[0] * 0.9, col[1] * 0.9, col[2] * 0.9, h);
    }
    // Dust/smoke puffs rising from the wreckage.
    const nSmoke = this._coarse ? 3 : 5;
    for (let i = 0; i < nSmoke; i++) {
      this._spawnSmokePuff(
        con.x + (Math.random() - 0.5) * 20, h + 12 + Math.random() * 20, con.y + (Math.random() - 0.5) * 20,
        (Math.random() - 0.5) * 26 + sxDir * 26, 26 + Math.random() * 38, (Math.random() - 0.5) * 26 + szDir * 26,
        1.1 + Math.random() * 0.6, 24 + Math.random() * 16,
        0.72, 0.68, 0.6);
    }
    this.flashLight(con.x, h + 40, con.y, '#ffcf8a', 0.9, 620, 0.2);
  };

  Scene3D.prototype._updateShatter = function (dt) {
    const mesh = this.shatterMesh;
    const parts = this._shatterParts;
    if (!mesh || !parts) return;
    const cap = mesh.instanceMatrix.count;
    const gravity = 1050;
    let n = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) { p.active = false; continue; }
      p.vy -= gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.rx += p.vrx * dt; p.ry += p.vry * dt; p.rz += p.vrz * dt;
      // Bounce on the ground a couple of times with damping.
      const rest = Math.max(p.sy, p.sz, p.sx) * 0.35;
      const floorY = p.ground + rest;
      if (p.y < floorY && p.vy < 0) {
        p.y = floorY;
        if (p.bounced < 2) {
          p.bounced++;
          p.vy = -p.vy * 0.38;
          p.vx *= 0.62; p.vz *= 0.62;
          p.vrx *= 0.5; p.vry *= 0.5; p.vrz *= 0.5;
        } else {
          p.vy = 0;
          p.vx *= 0.7; p.vz *= 0.7;
          p.vrx *= 0.3; p.vry *= 0.3; p.vrz *= 0.3;
        }
      }
      if (n >= cap) continue;
      const frac = p.age / p.life;
      // Shrink away during the last 30% of life so pieces dissolve cleanly.
      const fade = frac > 0.7 ? Math.max(0, 1 - (frac - 0.7) / 0.3) : 1;
      const sc = 0.55 + 0.45 * fade;
      if (sc <= 0.06) continue;
      setInstMat(mesh, n, p.x, p.y, p.z, p.rx, p.ry, p.rz, p.sx * sc, p.sy * sc, p.sz * sc);
      _col.setRGB(p.r, p.g, p.b);
      mesh.setColorAt(n, _col);
      n++;
    }
    mesh.count = n;
    if (n > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  };

  function lightCmp(a, b) { return b.score - a.score; }

  function pushLightCandidate(cands, pool, focusX, focusY, x, wy, y, colorHex, intensity, dist, boost) {
    if (!pool.length) return;
    const d = Math.hypot(x - focusX, y - focusY);
    if (d > 2600) return; // lights far off-screen would only waste a slot
    const c = pool.pop();
    c.x = x; c.y = wy; c.z = y;
    c.color = colorHex;
    c.intensity = intensity;
    c.dist = dist;
    c.score = (boost || 0) + intensity * 900 / (1 + d / 320);
    cands.push(c);
  }

  // Bounded dynamic point-light pool: picks the highest-priority nearby fires,
  // landmarks, portals, lairs, spell impacts and transient flash lights and
  // assigns them to the pooled lights. Unused slots idle at intensity 0.
  Scene3D.prototype._applyEnvironment = function (mode, opts, time) {
    if (!this.scene || (this.world && this.world.isDungeon)) {
      this._haloBoost = 1.25;
      this._haloRad = 1.08;
      return;
    }
    if (mode !== 'raid' || !RS.WorldLife || !RS.WorldLife.getEnvironment) {
      this._sunOffX = 760; this._sunOffY = 1500; this._sunOffZ = -420;
      this._haloBoost = 1.0; this._haloRad = 1.0;
      WATER_SUN_DIR.value.set(760, 1500, -420).normalize();
      WATER_SUN_COL.value.setHex(0xfff2cc);
      WATER_SKY_COL.value.setHex(0x5799e0);
      WATER_NIGHT.value = 0;
      return;
    }
    let env = RS.WorldLife.getEnvironment();
    if (!env) return;
    if (RS.Wilderness && RS.Wilderness.modifyEnvironment) env = RS.Wilderness.modifyEnvironment(env);
    if (this.scene.background && this.scene.background.setHex) this.scene.background.setHex(env.skyHex);
    if (this.scene.fog) {
      if (this.scene.fog.color && this.scene.fog.color.setHex) this.scene.fog.color.setHex(env.fogHex);
      this.scene.fog.near = env.fogNear;
      this.scene.fog.far = env.fogFar;
    }
    if (this.hemi) {
      this.hemi.color.setHex(env.hemiSkyHex);
      this.hemi.groundColor.setHex(env.hemiGroundHex);
      this.hemi.intensity = env.hemiIntensity;
    }
    if (this.dirLight) {
      this.dirLight.color.setHex(env.dirHex);
      this.dirLight.intensity = env.dirIntensity;
    }
    // Smoothly track WorldLife sun arc for directional shadows & water glints.
    const tx = env.dirX !== undefined ? env.dirX : 760;
    const ty = env.dirY !== undefined ? env.dirY : 1500;
    const tz = env.dirZ !== undefined ? env.dirZ : -420;
    const k = Math.min(1, (this._fxDt || 0.016) * 4.0);
    this._sunOffX += (tx - this._sunOffX) * k;
    this._sunOffY += (ty - this._sunOffY) * k;
    this._sunOffZ += (tz - this._sunOffZ) * k;
    WATER_SUN_DIR.value.set(this._sunOffX, this._sunOffY, this._sunOffZ).normalize();
    WATER_SUN_COL.value.setHex(env.dirHex || 0xffe9b8).lerp(_white, 0.22);
    WATER_SKY_COL.value.setHex(env.skyHex || 0x8ad2f7).multiplyScalar(0.88);
    const nf = clamp(env.nightFactor || 0, 0, 1);
    const dg = clamp(env.duskGlow || 0, 0, 1);
    WATER_NIGHT.value = nf;
    this._haloBoost = 1.0 + nf * 0.68 + dg * 0.36;
    this._haloRad = 1.0 + nf * 0.26 + dg * 0.14;
  };

  Scene3D.prototype._updateLights = function (mode, opts, time) {
    const lights = this._pointLights;
    if (!lights || !lights.length) return;
    const cap = lights.length;
    const dt = this._fxDt || 0.016;
    const cands = this._lightCands;
    const pool = this._lightPool;
    cands.length = 0;
    const cam = opts.cam || this._lastCam;
    const focusX = cam ? cam.x : 0;
    const focusY = cam ? cam.y : 0;
    const indoor = !!(this.world && this.world.isDungeon);
    const world = this.world;

    const nightBoost = (!indoor && mode === 'raid' && RS.WorldLife && RS.WorldLife.getEnvironment)
      ? (RS.WorldLife.getEnvironment().lightBoost || 1) : 1;
    function add(x, wy, y, colorHex, intensity, dist, boost) {
      pushLightCandidate(cands, pool, focusX, focusY, x, wy, y, colorHex, intensity * nightBoost, dist, boost);
    }

    // Warm fires: campfires, braziers and landmark pyres.
    const fires = this._fires;
    for (let i = 0; i < fires.length; i++) {
      const f = fires[i];
      if (f.landmark) continue;
      const d = Math.hypot(f.x - focusX, f.z - focusY);
      if (d > 1500) continue;
      const flick = 0.86 + 0.14 * Math.sin(time * 7.1 + f.ph) + 0.06 * Math.sin(time * 13.3 + f.ph * 2);
      const isCamp = f.type === 'campfire';
      const sizeK = f.scale ? clamp(f.scale * 1.4, 0.8, 1.5) : 1;
      const intensity = (isCamp ? (f.big ? 1.7 : 1.25) : 0.95) * flick * sizeK;
      add(f.x, f.y + f.base + 40, f.z, isCamp ? '#ffb14a' : '#ffa040',
        intensity, isCamp ? (f.big ? 1250 : 1000) : 760, 30);
    }

    // Landmark FX (shrine altars, signal fires, cave mouths, watchtower beacons).
    if (!indoor) {
      const lmfx = world && world.landmarkFx ? world.landmarkFx : [];
      for (let i = 0; i < lmfx.length; i++) {
        const fx = lmfx[i];
        if (!fx) continue;
        const lx = fx.x, ly = fx.y;
        const d = Math.hypot(lx - focusX, ly - focusY);
        if (d > 2000) continue;
        const lh = this.meshHeightRaw(lx, ly);
        if (fx.type === 'shrine') {
          add(lx, lh + 150, ly, fx.color || '#ffd98a', 1.45, 1500, 70);
        } else if (fx.type === 'signal_fire') {
          add(lx, lh + 70, ly, '#ffb04a', 1.8, 1500, 80);
        } else if (fx.type === 'cave') {
          add(lx, lh + 70, ly - 30, fx.color || '#7fd4ff', 1.05, 1100, 50);
        } else if (fx.type === 'tower') {
          add(lx, lh + 470, ly, '#ffd166', 0.8, 1200, 30);
        }
      }
    }

    // Town lanterns, wells and fountains.
    if (!indoor) {
      const townLights = world && world.townLights ? world.townLights : [];
      for (let i = 0; i < townLights.length; i++) {
        const L = townLights[i];
        const lx = L.x, ly = L.y;
        const d = Math.hypot(lx - focusX, ly - focusY);
        if (d > 1300) continue;
        const lh = this.meshHeightRaw(lx, ly);
        const ph = L.ph || 0;
        const col = L.color || '#ffd98a';
        const flick = 0.86 + 0.12 * Math.sin(time * 6.3 + ph);
        if (L.kind === 'lantern') {
          add(lx, lh + L.h, ly, col, 0.9 * flick, 820, 20);
        } else if (L.kind === 'well' || L.kind === 'fountain') {
          add(lx, lh + L.h + 20, ly, L.kind === 'fountain' ? '#7fd8ff' : col, 0.6, 700, 10);
        }
      }
      // Waystone Shrines: warm gold when dormant, arcane cyan when unlocked.
      const shrines = (RS.WorldLife && RS.WorldLife.getShrines) ? RS.WorldLife.getShrines() : null;
      if (shrines && shrines.length) {
        for (let i = 0; i < shrines.length; i++) {
          const sh = shrines[i];
          if (!sh) continue;
          const d = Math.hypot(sh.x - focusX, sh.y - focusY);
          if (d > 1650) continue;
          const unlocked = RS.WorldLife.isShrineUnlocked ? RS.WorldLife.isShrineUnlocked(sh.id) : !!sh.starter;
          const shH = this.meshHeightRaw(sh.x, sh.y);
          const pulse = 0.5 + 0.5 * Math.sin(time * 2.2 + i * 1.3);
          const col = unlocked ? (sh.color || '#78d8ff') : '#ffd478';
          add(sh.x, shH + 110, sh.y, col, (unlocked ? 1.35 : 0.85) + 0.28 * pulse, 1250, unlocked ? 45 : 22);
        }
      }
    }

    // Extraction portals and boss lairs (overworld).
    if (!indoor) {
      const zones = opts.zones || [];
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (!z || z.open === false) continue;
        const h = this.meshHeightRaw(z.x, z.y);
        const active = opts.activeZone === z || (z.progress || 0) > 0.02 || z.inside;
        const pulse = 0.5 + 0.5 * Math.sin(time * 2.1 + z.x * 0.01);
        add(z.x, h + 180, z.y, active ? '#ffd166' : '#5be29a', (active ? 1.6 : 1.15) + 0.35 * pulse, 1400, 35);
      }
      const lairs = world && world.bossLairs ? world.bossLairs : [];
      for (let i = 0; i < lairs.length; i++) {
        const lair = lairs[i];
        if (!lair || lair.slain) continue;
        const h = this.meshHeightRaw(lair.x, lair.y);
        const pulse = 0.5 + 0.5 * Math.sin(time * 2.0 + lair.x * 0.001);
        add(lair.x, h + 160, lair.y, lair.color || '#ffcf40', 1.2 + 0.3 * pulse, 1350, 30);
      }
    }

    // Dungeon exit gates and loot portal arches.
    if (indoor && world && world.exit) {
      const ex = world.exit;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.6);
      add(ex.x, 95, ex.y, '#ffd166', 1.35 + 0.3 * pulse, 950, 50);
    }
    const lootSys = opts.lootSys;
    if (lootSys && lootSys.containers) {
      for (let i = 0; i < lootSys.containers.length; i++) {
        const con = lootSys.containers[i];
        if (!con || con.broken || !con.portal) continue;
        const h = indoor ? 0 : this.meshHeightRaw(con.x, con.y);
        const glowCol = con.glow || (con.portalKind === 'exit' ? '#ffd166' : '#7fd4ff');
        const pulse = 0.5 + 0.5 * Math.sin(time * 2.3 + i * 1.7);
        add(con.x, h + 80, con.y, glowCol, 1.1 + 0.3 * pulse, 950, 40);
      }
    }

    // Combat spell/impact lights.
    const combat = opts.combat;
    if (combat) {
      const fxList = combat.fx || [];
      for (let i = 0; i < fxList.length; i++) {
        const fx = fxList[i];
        const f = clamp(fx.t / fx.life, 0, 1);
        if (fx.type === 'fireImpact') {
          const fade = 1 - f;
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          add(fx.x, h + 30, fx.y, '#ffb056', 2.3 * (fx.scale || 0.95) * fade, 850, 420 * fade);
        } else if (fx.type === 'blast') {
          const fade = 1 - f;
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          add(fx.x, h + 30, fx.y, fx.color || '#ffb056', 2.1 * fade, 900, 420 * fade);
        } else if (fx.type === 'meteor') {
          if (!fx.exploded) {
            const mf = clamp(fx.t / fx.fall, 0, 1);
            const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
            add(fx.x, h + 24, fx.y, '#ff9a3c', 1.4 + 1.2 * mf, 950, 350 + 200 * mf);
          }
        } else if (fx.type === 'lightningStrike') {
          const fade = clamp(1 - (f - 0.7) / 0.3, 0, 1) * (0.75 + 0.25 * Math.sin(time * 55 + fx.x));
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          add(fx.x, h + 48, fx.y, '#ffe66a', 2.6 * (fx.scale || 0.5) + 0.6, 950, 450 * fade);
        } else if (fx.type === 'lightning') {
          const chains = fx.chains || [];
          if (chains.length && chains[0] && chains[0][0]) {
            const p0 = chains[0][0];
            const h0 = indoor ? 0 : this.meshHeightRaw(p0.x, p0.y);
            add(p0.x, h0 + 46, p0.y, fx.color || '#ffe66a', 1.8 * (1 - f), 850, 300 * (1 - f));
          }
        } else if (fx.type === 'nova') {
          const fade = 1 - f;
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          add(fx.x, h + 22, fx.y, fx.color || '#9ae8ff', 1.7 * fade, 900, 380 * fade);
        } else if (fx.type === 'blink') {
          const alpha = 1 - f;
          const h0 = indoor ? 0 : this.meshHeightRaw(fx.x0, fx.y0);
          add(fx.x0, h0 + 40, fx.y0, fx.color || '#c9a4ff', 1.3 * alpha, 800, 300 * alpha);
        } else if (fx.type === 'slash') {
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          add(fx.x, h + 40, fx.y, fx.color || '#ffe8b0', 0.8 * (1 - f), 520, 120 * (1 - f));
        }
      }
      const shots = combat.projectiles || [];
      for (let i = 0; i < shots.length; i++) {
        const b = shots[i];
        if (!b.active) continue;
        const h = indoor ? 0 : this.meshHeightRaw(b.x, b.y);
        const sp = b.spell || '';
        const magical = b.kind === 'magic' || sp === 'firebolt' || sp === 'firestorm' || sp === 'cinderburst' ||
          sp === 'frostshard' || sp === 'frostbolt' || sp === 'arcanemissile' || sp === 'voidlance' ||
          sp === 'chainlightning' || sp === 'thunderbolt' || sp === 'tempestbolt' || sp === 'stormarrow';
        if (magical) {
          add(b.x, h + 44, b.y, b.color || '#ffd166', b.owner === 0 ? 1.1 : 0.65, 620, 220);
        }
      }
    }

    // Transient flash lights from bursts / hits / smashes / level-ups.
    const flash = this._flashLights;
    for (let i = flash.length - 1; i >= 0; i--) {
      const fl = flash[i];
      fl.t += dt;
      if (fl.t >= fl.life) {
        flash.splice(i, 1);
        continue;
      }
      const fade = 1 - fl.t / fl.life;
      add(fl.x, fl.y, fl.z, fl.color, fl.intensity * fade, fl.dist, 240 * fade);
    }

    cands.sort(lightCmp);
    for (let i = 0; i < cap; i++) {
      const L = lights[i];
      if (i < cands.length) {
        const c = cands[i];
        L.position.set(c.x, c.y, c.z);
        hexToColor(c.color, _tmpCol);
        L.color.copy(_tmpCol);
        L.intensity = c.intensity;
        L.distance = c.dist;
      } else {
        L.intensity = 0;
      }
    }
    // Return candidate objects to the pool for reuse next frame.
    for (let i = 0; i < cands.length; i++) pool.push(cands[i]);
    cands.length = 0;
  };

  // Dungeon floor traps: one tinted stone plate per trap, plus the spike pit
  // cluster for `spikes`-kind traps. Plate brightness rises through the arming
  // telegraph, flares while firing, then settles during the cooldown.
  Scene3D.prototype._updateTraps = function (time) {
    const dyn = this.dyn;
    if (!dyn || !dyn.trapPlate || !dyn.trapSpikes) return;
    const world = this.world;
    const traps = (world && world.isDungeon && world.traps) ? world.traps : null;
    if (!traps || !traps.length) {
      dyn.trapPlate.count = 0;
      dyn.trapSpikes.count = 0;
      return;
    }
    const plate = dyn.trapPlate;
    const spikes = dyn.trapSpikes;
    const plateCap = plate.instanceMatrix.count;
    const spikeCap = spikes.instanceMatrix.count;
    const t = time || 0;
    let pi = 0, si = 0;
    for (let i = 0; i < traps.length; i++) {
      const tr = traps[i];
      const state = tr.state || 'idle';
      const lit = clamp(tr.lit || 0, 0, 1);
      const flick = 0.5 + 0.5 * Math.sin(t * 24 + i * 1.7);
      let bright, mix;
      if (state === 'arming') { bright = 0.85 + 0.6 * lit; mix = 0.22 + 0.52 * lit; }
      else if (state === 'firing') { bright = 1.42 + 0.2 * flick; mix = 0.86; }
      else if (state === 'cooldown') { bright = 0.9 + 0.15 * lit; mix = 0.46; }
      else { bright = 0.85; mix = 0.14; }
      if (pi < plateCap) {
        setInstMat(plate, pi, tr.x, 0.4, tr.y, 0, tr.rot || 0, 0, 1, 1, 1);
        hexToColor(tr.color || '#ffb066', _tmpCol);
        _col.setRGB((1 - mix) * bright + _tmpCol.r * mix * bright,
          (1 - mix) * bright + _tmpCol.g * mix * bright,
          (1 - mix) * bright + _tmpCol.b * mix * bright);
        plate.setColorAt(pi, _col);
        pi++;
      }
      if (tr.kind === 'spikes' && si < spikeCap) {
        let sy;
        if (state === 'arming') sy = 0.05 + 0.5 * lit;
        else if (state === 'firing') sy = 1.15 + 0.12 * flick;
        else if (state === 'cooldown') sy = 0.05 + 0.9 * clamp(tr.t / (tr.cooldown || 2), 0, 1) * 0.75;
        else sy = 0.05;
        setInstMat(spikes, si, tr.x, 4.0, tr.y, 0, tr.rot || 0, 0, 1, sy, 1);
        const sMix = state === 'idle' ? 0.16 : (state === 'firing' ? 0.72 : 0.36);
        const sBright = state === 'firing' ? 1.25 + 0.2 * flick : (state === 'arming' ? 0.95 + 0.3 * lit : 0.95);
        hexToColor(tr.color || '#ffb066', _tmpCol);
        _col.setRGB((1 - sMix) * sBright + _tmpCol.r * sMix * sBright,
          (1 - sMix) * sBright + _tmpCol.g * sMix * sBright,
          (1 - sMix) * sBright + _tmpCol.b * sMix * sBright);
        spikes.setColorAt(si, _col);
        si++;
      }
    }
    plate.count = pi;
    spikes.count = si;
    if (pi > 0) {
      plate.instanceMatrix.needsUpdate = true;
      if (plate.instanceColor) plate.instanceColor.needsUpdate = true;
    }
    if (si > 0) {
      spikes.instanceMatrix.needsUpdate = true;
      if (spikes.instanceColor) spikes.instanceColor.needsUpdate = true;
    }
  };

  Scene3D.prototype._resetFx = function () {
    this._ringN = 0; this._thinN = 0; this._glowN = 0; this._boltN = 0;
    this._zbeamN = 0; this._padN = 0; this._crownN = 0; this._arcN = 0;
    this._archN = 0; this._wardN = 0;
    this._metN = 0; this._glintN = 0; this._projN = 0; this._beamN = 0;
    this._segN = 0; this._haloN = 0; this._arrowN = 0; this._burstN = 0;
  };

  Scene3D.prototype._flushFx = function () {
    const m = this;
    function flushInst(mesh, count) {
      if (!mesh) return;
      mesh.count = count;
      if (count > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
    flushInst(m.ringMesh, m._ringN);
    flushInst(m.thinRingMesh, m._thinN);
    flushInst(m.glowMesh, m._glowN);
    flushInst(m.boltMesh, m._boltN);
    flushInst(m.zbeamMesh, m._zbeamN);
    flushInst(m.padlockMesh, m._padN);
    flushInst(m.crownMesh, m._crownN);
    flushInst(m.archMesh, m._archN);
    flushInst(m.wardMesh, m._wardN);
    flushInst(m.arcMesh, m._arcN);
    flushInst(m.meteorMesh, m._metN);
    flushInst(m.glintMesh, m._glintN);
    flushInst(m.beamMesh, m._beamN);
    flushInst(m.haloMesh, m._haloN);
    flushInst(m.arrowMesh, m._arrowN);
    flushInst(m.burstMesh, m._burstN);

    if (m.lightningLines) {
      const geo = m.lightningLines.geometry;
      geo.setDrawRange(0, m._segN * 2);
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
  };

  // ------------------------------------------------------------ effects
  Scene3D.prototype._updateEffects = function (mode, opts, time, dt) {
    const world = this.world;
    if (!world) { this._flushFx(); return; }
    const indoor = !!world.isDungeon;
    const t = time || 0;
    const stepDt = dt || 0.016;

    const haloBoost = this._haloBoost || 1;
    const haloRad = this._haloRad || 1;
    const fireGlowMaxD = this._coarse ? 1550 : 2000;
    const fireHaloMaxD = this._coarse ? 1150 : 1450;

    // Fires: warm glow pools on the ground + dual-layer flame halos + drifting embers.
    for (let i = 0; i < this._fires.length; i++) {
      const f = this._fires[i];
      const dCam = this._lastCam ? Math.hypot(f.x - this._lastCam.x, f.z - this._lastCam.y) : 0;
      if (dCam > fireGlowMaxD) continue;
      const flick = 0.8 + 0.15 * Math.sin(t * 7.1 + f.ph) + 0.05 * Math.sin(t * 13.3 + f.ph * 2);
      const r = f.glowR * flick * (0.94 + 0.12 * haloRad);
      const h = f.y + 1.6;
      this.pushGlow(f.x, h, f.z, r, '#ff9a3c', (0.34 + 0.14 * flick) * Math.min(1.55, haloBoost));
      // Only nearby fires get halos/embers so the FX instance caps stay free
      // for spell impacts and the per-frame work stays bounded on phones.
      if (dCam < fireHaloMaxD && !f.landmark) {
        const hy = f.y + f.base + 40 * f.scale;
        const baseR = (26 + 24 * f.scale) * haloRad;
        // Hot inner flame halo + wider soft warm atmospheric aura at dusk/night.
        this.pushHalo(f.x, hy, f.z, baseR, '#ffbe6a', Math.min(1.15, 0.46 * flick * haloBoost));
        if (haloBoost > 1.06 || f.type === 'campfire') {
          this.pushHalo(f.x, hy + 8, f.z, baseR * 2.05, '#ff8a32', Math.min(0.62, 0.20 * flick * haloBoost));
        }
      }
      // Embers drifting up from nearby fires (bounded rate, pooled slots).
      if (dCam < 1050 && !f.landmark && Math.random() < stepDt * (f.type === 'campfire' ? 5.5 : 3.2)) {
        const sc = f.scale || 0.4;
        this._spawnFxPart(0,
          f.x + (Math.random() - 0.5) * 16 * sc, f.y + f.base + 8 * sc, f.z + (Math.random() - 0.5) * 12 * sc,
          (Math.random() - 0.5) * 16, 34 + Math.random() * 42, (Math.random() - 0.5) * 16,
          0.55 + Math.random() * 0.65, 1.6 + Math.random() * 1.8,
          1.0, 0.62, 0.22, -8, 0.8, 0);
      }
      // Crackling sparks snapping off nearby campfires and braziers.
      if (dCam < 950 && !f.landmark && Math.random() < stepDt * (f.type === 'campfire' ? 7.0 : 4.0)) {
        const sc = f.scale || 0.4;
        this._spawnFxPart(0,
          f.x + (Math.random() - 0.5) * 20 * sc, f.y + f.base + 4 * sc, f.z + (Math.random() - 0.5) * 16 * sc,
          (Math.random() - 0.5) * 44, 70 + Math.random() * 90, (Math.random() - 0.5) * 44,
          0.24 + Math.random() * 0.3, 1.4 + Math.random() * 1.6,
          1.0, 0.82, 0.38, -40, 0.6, 0);
      }
      // Rising smoke puffs (campfires, braziers, signal fires and landmark
      // pyres). Soft billboarded sprites that drift upward and dissolve.
      if (dCam < 1250 && (f.smoke || f.big || f.type === 'campfire')) {
        const rate = (f.big ? 4.2 : (f.type === 'campfire' ? 2.8 : 1.6)) * (this._coarse ? 0.72 : 1);
        if (Math.random() < stepDt * rate) {
          const sc = f.scale || 0.4;
          const warm = f.type === 'campfire';
          const size = (f.big ? 30 : 15) + 20 * sc + Math.random() * 8;
          this._spawnSmokePuff(
            f.x + (Math.random() - 0.5) * 10 * sc,
            f.y + f.base + 26 * sc + 6,
            f.z + (Math.random() - 0.5) * 10 * sc,
            (Math.random() - 0.5) * 12 + 5, 28 + Math.random() * 26, (Math.random() - 0.5) * 10,
            1.4 + Math.random() * 0.9, size,
            warm ? 0.7 : (f.big ? 0.56 : 0.62), warm ? 0.66 : (f.big ? 0.5 : 0.6), warm ? 0.6 : (f.big ? 0.44 : 0.54));
        }
      }
    }

    // Landmark FX: glowing shrines, watchtower beacons, cave mouths and signal fires.
    const lmfx = world.landmarkFx || [];
    if (!indoor) {
      for (let i = 0; i < lmfx.length; i++) {
        const fx = lmfx[i];
        if (!fx) continue;
        const lx = fx.x, ly = fx.y;
        const lh = this.meshHeightRaw(lx, ly);
        if (fx.type === 'shrine') {
          const col = fx.color || '#ffd98a';
          const pulse = 0.5 + 0.5 * Math.sin(t * 1.9 + lx * 0.01);
          this.pushGlow(lx, lh + 2.2, ly, 200, col, 0.20 + 0.09 * pulse);
          this.pushZBeam(lx, lh + 118, ly + 14, 11, 230 + 40 * pulse, col, 0.5 + 0.22 * pulse);
          this.pushBolt(lx, lh + 290, ly, 12 + 3 * pulse, col, 1.0 + 0.3 * pulse);
          this.pushThinRing(lx, lh + 2.6, ly, 132, col, 0.42 + 0.18 * pulse, t * 0.3);
          this.pushHalo(lx, lh + 300, ly, 56 + 10 * pulse, col, 0.62 + 0.26 * pulse);
          const dS = this._lastCam ? Math.hypot(lx - this._lastCam.x, ly - this._lastCam.y) : 0;
          if (dS < 1200 && Math.random() < stepDt * 3.0) {
            this._spawnFxPart(0, lx + (Math.random() - 0.5) * 70, lh + 40 + Math.random() * 120, ly + (Math.random() - 0.5) * 70,
              (Math.random() - 0.5) * 12, 30 + Math.random() * 44, (Math.random() - 0.5) * 12,
              0.7 + Math.random() * 0.6, 1.8 + Math.random() * 1.8, 1.0, 0.86, 0.5, 4, 0.8, 0);
          }
        } else if (fx.type === 'tower') {
          const pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + lx * 0.01);
          this.pushGlow(lx, lh + 2.2, ly, 185, '#ffd166', 0.16 + 0.07 * pulse);
          this.pushBolt(lx, lh + 470, ly, 15 + 3.5 * pulse, '#ffd166', 1.1 + 0.4 * pulse);
          this.pushThinRing(lx, lh + 2.6, ly, 110, '#ffd166', 0.32 + 0.14 * pulse, 0);
          this.pushHalo(lx, lh + 470, ly, 46 + 8 * pulse, '#ffd166', 0.55 + 0.2 * pulse);
        } else if (fx.type === 'cave') {
          const col = fx.color || '#7fd4ff';
          const pulse = 0.5 + 0.5 * Math.sin(t * 1.7 + lx * 0.01);
          this.pushGlow(lx, lh + 4, ly - 34, 105, col, 0.28 + 0.12 * pulse);
          this.pushZBeam(lx, lh + 26, ly - 36, 15, 130, col, 0.34 + 0.15 * pulse);
          this.pushBolt(lx, lh + 178, ly - 30, 10 + 2.5 * pulse, col, 0.85 + 0.28 * pulse);
          this.pushHalo(lx, lh + 178, ly - 30, 34 + 7 * pulse, col, 0.52 + 0.2 * pulse);
          const dC = this._lastCam ? Math.hypot(lx - this._lastCam.x, ly - this._lastCam.y) : 0;
          if (dC < 1200 && Math.random() < stepDt * 2.2) {
            this._spawnFxPart(0, lx + (Math.random() - 0.5) * 80, lh + 6 + Math.random() * 40, ly - 30 + (Math.random() - 0.5) * 60,
              (Math.random() - 0.5) * 10, 12 + Math.random() * 30, (Math.random() - 0.5) * 10,
              0.8 + Math.random() * 0.8, 1.7 + Math.random() * 1.6, 0.55, 0.85, 1.0, 3, 0.7, 0);
          }
        } else if (fx.type === 'signal_fire') {
          const pulse = 0.5 + 0.5 * Math.sin(t * 2.3 + lx * 0.01);
          this.pushGlow(lx, lh + 2.2, ly, 300, '#ff9a3c', 0.16 + 0.08 * pulse);
          this.pushThinRing(lx, lh + 2.6, ly, 150, '#ffb84a', 0.38 + 0.18 * pulse, 0);
          this.pushBolt(lx, lh + 205, ly, 14 + 4 * pulse, '#ffd166', 1.0 + 0.4 * pulse);
          this.pushHalo(lx, lh + 205, ly, 60 + 12 * pulse, '#ffb056', 0.6 + 0.24 * pulse);
          const dF = this._lastCam ? Math.hypot(lx - this._lastCam.x, ly - this._lastCam.y) : 0;
          if (dF < 1200 && Math.random() < stepDt * 3.4) {
            this._spawnFxPart(0, lx + (Math.random() - 0.5) * 30, lh + 44 + Math.random() * 20, ly + (Math.random() - 0.5) * 30,
              (Math.random() - 0.5) * 20, 46 + Math.random() * 60, (Math.random() - 0.5) * 20,
              0.7 + Math.random() * 0.8, 2.0 + Math.random() * 2.2, 1.0, 0.58, 0.2, -8, 0.8, 0);
          }
        }
      }
    }

    // Town lights: warm lantern glows at gate piers and lampposts, fountain
    // shimmer and a gentle well glow.
    const townLights = world.townLights || [];
    const townMaxD = this._coarse ? 1450 : 1900;
    const townHaloD = this._coarse ? 1150 : 1450;
    if (!indoor && townLights.length) {
      for (let i = 0; i < townLights.length; i++) {
        const L = townLights[i];
        const lx = L.x, ly = L.y;
        const dT = this._lastCam ? Math.hypot(lx - this._lastCam.x, ly - this._lastCam.y) : 0;
        if (dT > townMaxD) continue;
        const lh = this.meshHeightRaw(lx, ly);
        const ph = L.ph || 0;
        const col = L.color || '#ffd98a';
        const flick = 0.84 + 0.12 * Math.sin(t * 6.3 + ph) + 0.06 * Math.sin(t * 11.7 + ph * 2);
        if (L.kind === 'lantern') {
          this.pushGlow(lx, lh + L.h, ly, L.r * 0.42 * haloRad, col, Math.min(0.85, 0.32 * flick * haloBoost));
          this.pushGlow(lx, lh + 2.6, ly, L.r * 0.82 * haloRad, col, Math.min(0.45, 0.13 * flick * haloBoost));
          if (dT < townHaloD) {
            this.pushHalo(lx, lh + L.h, ly, L.r * 0.38 * haloRad, col, Math.min(1.1, 0.46 * flick * haloBoost));
            if (haloBoost > 1.08) {
              this.pushHalo(lx, lh + L.h, ly, L.r * 0.78 * haloRad, '#ffb454', Math.min(0.55, 0.20 * flick * haloBoost));
            }
          }
        } else if (L.kind === 'well') {
          const pulse = 0.5 + 0.5 * Math.sin(t * 1.5 + ph);
          this.pushGlow(lx, lh + L.h, ly, L.r * 0.42, col, 0.14 + 0.05 * pulse);
          this.pushThinRing(lx, lh + 2.9, ly, 50, col, 0.26 + 0.1 * pulse, 0);
        } else if (L.kind === 'fountain') {
          const pulse = 0.5 + 0.5 * Math.sin(t * 1.7 + ph);
          this.pushGlow(lx, lh + L.h, ly, L.r * 0.5, col, 0.24 + 0.1 * pulse);
          this.pushThinRing(lx, lh + 2.9, ly, 62, '#5fd0f0', 0.30 + 0.12 * pulse, 0);
        }
      }
    }

    // Waystone Shrines (from WorldLife): soft atmospheric halos, rune rings & motes.
    if (!indoor && RS.WorldLife && RS.WorldLife.getShrines) {
      const shrines = RS.WorldLife.getShrines();
      const shrineMaxD = this._coarse ? 1650 : 2200;
      for (let i = 0; i < shrines.length; i++) {
        const sh = shrines[i];
        if (!sh) continue;
        const dSh = this._lastCam ? Math.hypot(sh.x - this._lastCam.x, sh.y - this._lastCam.y) : 0;
        if (dSh > shrineMaxD) continue;
        const unlocked = RS.WorldLife.isShrineUnlocked ? RS.WorldLife.isShrineUnlocked(sh.id) : !!sh.starter;
        const shH = this.meshHeightRaw(sh.x, sh.y);
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.1 + i * 1.7);
        const col = unlocked ? (sh.color || '#78d8ff') : '#ffd478';
        this.pushGlow(sh.x, shH + 2.2, sh.y, (unlocked ? 128 : 96) * haloRad, col, Math.min(0.75, (unlocked ? 0.24 : 0.15) * haloBoost + 0.08 * pulse));
        this.pushThinRing(sh.x, shH + 2.6, sh.y, unlocked ? 74 : 58, col, Math.min(1.0, (unlocked ? 0.45 : 0.28) * haloBoost + 0.16 * pulse), t * 0.35 + i);
        const coreY = shH + 116 + Math.sin(t * 1.8 + i) * 6;
        this.pushHalo(sh.x, coreY, sh.y, (unlocked ? 42 : 30) * haloRad + 8 * pulse, col, Math.min(1.2, (unlocked ? 0.58 : 0.36) * haloBoost + 0.18 * pulse));
        this.pushHalo(sh.x, coreY, sh.y, (unlocked ? 88 : 62) * haloRad, col, Math.min(0.55, (unlocked ? 0.22 : 0.14) * haloBoost));
        if (unlocked) {
          this.pushBolt(sh.x, coreY, sh.y, 9 + 2.5 * pulse, '#ffffff', 0.95 + 0.3 * pulse);
        }
      }
    }

    if (mode === 'title') {
      const zones = opts.zones || [];
      for (let i = 0; i < zones.length; i++) {
        this._pushZone(zones[i], t, null, true);
      }
      const lairs = world.bossLairs || [];
      for (let i = 0; i < lairs.length; i++) this._pushLair(lairs[i], t);
      const dzones = world.dangerZones || [];
      for (let i = 0; i < dzones.length; i++) this._pushHotZone(dzones[i], t, i);
    if (mode !== 'title' && RS.Bosses && RS.Bosses.draw3D) RS.Bosses.draw3D(this, opts && opts.combat, t, stepDt);
      this._flushFx();
      return;
    }

    // Raid mode.
    if (!indoor) {
      const zones = opts.zones || [];
      const activeZone = opts.activeZone || null;
      for (let i = 0; i < zones.length; i++) {
        this._pushZone(zones[i], t, activeZone, false);
      }
      const lairs = world.bossLairs || [];
      for (let i = 0; i < lairs.length; i++) this._pushLair(lairs[i], t);
      const dzones = world.dangerZones || [];
      for (let i = 0; i < dzones.length; i++) this._pushHotZone(dzones[i], t, i);
    }

    // Dungeon exit portal glow (container portals are pushed below).
    if (indoor && world.exit) {
      const ex = world.exit;
      const h = 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.6);
      this.pushGlow(ex.x, h + 1.5, ex.y, ex.r * 1.15, '#ffd166', 0.34 + 0.12 * pulse);
      this.pushRing(ex.x, h + 2, ex.y, ex.r, '#ffd166', 0.9 + 0.2 * pulse, 0);
      this.pushThinRing(ex.x, h + 2, ex.y, ex.r * 0.86, '#ffe9a8', 0.7 + 0.25 * pulse, 0);
      this.pushHalo(ex.x, h + 90, ex.y, ex.r * 0.85, '#ffd166', 0.52 + 0.2 * pulse);
    }

    // Dungeon floor traps: pulsing idle rings, telegraph glow while arming,
    // burst rings/halo/kind FX while firing and fading rings during cooldown.
    const traps = world.traps;
    if (indoor && traps && traps.length) {
      const camX = this._lastCam ? this._lastCam.x : 0;
      const camY = this._lastCam ? this._lastCam.y : 0;
      for (let i = 0; i < traps.length; i++) {
        const tr = traps[i];
        const state = tr.state || 'idle';
        const lit = clamp(tr.lit || 0, 0, 1);
        const col = tr.color || '#ffb066';
        const dT = Math.hypot(tr.x - camX, tr.y - camY);
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + i * 1.9);
        if (state === 'idle') {
          if (dT < 1500) {
            this.pushThinRing(tr.x, 4.2, tr.y, tr.r * 0.9, col, 0.16 + 0.08 * pulse, t * 0.22 + tr.rot);
          }
          continue;
        }
        if (state === 'arming') {
          const ringR = tr.r * (0.5 + 0.45 * lit);
          this.pushThinRing(tr.x, 4.6, tr.y, ringR, col, 0.45 + 0.55 * lit, t * 0.9);
          this.pushGlow(tr.x, 4.2, tr.y, tr.r * (0.72 + 0.5 * lit), col, 0.13 + 0.25 * lit);
          if (dT < 1300) {
            this.pushHalo(tr.x, 24 + 12 * lit, tr.y, 20 + 28 * lit, col, 0.3 + 0.35 * lit);
            this.pushRing(tr.x, 4.4, tr.y, tr.r * (0.25 + 0.72 * lit), col, 0.35 + 0.5 * lit, 0);
          }
          if (dT < 1200 && Math.random() < stepDt * 6.5 * lit) {
            hexToColor(col, _tmpCol);
            this._spawnFxPart(0, tr.x + (Math.random() - 0.5) * tr.r * 1.1, 8 + Math.random() * 16 * lit, tr.y + (Math.random() - 0.5) * tr.r * 1.1,
              (Math.random() - 0.5) * 18, 26 + Math.random() * 46, (Math.random() - 0.5) * 18,
              0.35 + Math.random() * 0.45, 1.7 + Math.random() * 1.5, _tmpCol.r, _tmpCol.g, _tmpCol.b, -10, 0.8, 0);
          }
          continue;
        }
        if (state === 'firing') {
          const flick = 0.5 + 0.5 * Math.sin(t * 27 + i * 2.3);
          this.pushGlow(tr.x, 4.2, tr.y, tr.r * 1.42, col, 0.5 + 0.24 * flick);
          this.pushRing(tr.x, 4.6, tr.y, tr.r * 0.94, col, 1.0 + 0.3 * flick, 0);
          this.pushThinRing(tr.x, 4.9, tr.y, tr.r * 0.6, '#fff2cc', 0.85 + 0.3 * flick, t * 2.0);
          if (dT < 1400) {
            this.pushHalo(tr.x, 32 + 12 * flick, tr.y, 34 + 14 * flick, col, 0.52 + 0.22 * flick);
          }
          if (tr.kind === 'runes') {
            for (let k = 0; k < 4; k++) {
              const a = k * TAU / 4 + t * 2.6 + tr.rot;
              this.pushBolt(tr.x + Math.cos(a) * tr.r * 0.82, 22 + 8 * flick, tr.y + Math.sin(a) * tr.r * 0.82,
                5.5 + 1.8 * flick, '#d8b8ff', 0.95 + 0.3 * flick);
            }
            if (dT < 1200 && Math.random() < stepDt * 10) {
              this._spawnFxPart(0, tr.x + (Math.random() - 0.5) * tr.r, 10 + Math.random() * 26, tr.y + (Math.random() - 0.5) * tr.r,
                (Math.random() - 0.5) * 20, 50 + Math.random() * 60, (Math.random() - 0.5) * 20,
                0.45 + Math.random() * 0.5, 2.0 + Math.random() * 1.6, 0.82, 0.68, 1.0, 6, 0.7, 0);
            }
          } else if (tr.kind === 'ember') {
            if (dT < 1200 && Math.random() < stepDt * 15) {
              this._spawnFxPart(0, tr.x + (Math.random() - 0.5) * tr.r * 0.9, 8 + Math.random() * 10, tr.y + (Math.random() - 0.5) * tr.r * 0.9,
                (Math.random() - 0.5) * 26, 90 + Math.random() * 90, (Math.random() - 0.5) * 26,
                0.4 + Math.random() * 0.55, 2.0 + Math.random() * 2.0, 1.0, 0.6, 0.22, 30, 0.6, 0);
            }
          } else if (tr.kind === 'spikes') {
            this.pushGlint(tr.x, 46 + 10 * flick, tr.y, 4.8 + 2.0 * flick, '#e2f2d0', 0.8 + 0.3 * flick);
            if (dT < 1200 && Math.random() < stepDt * 5) {
              this._spawnFxPart(0, tr.x + (Math.random() - 0.5) * tr.r, 8 + Math.random() * 18, tr.y + (Math.random() - 0.5) * tr.r,
                (Math.random() - 0.5) * 30, 60 + Math.random() * 70, (Math.random() - 0.5) * 30,
                0.3 + Math.random() * 0.35, 1.6 + Math.random() * 1.4, 0.75, 0.95, 0.78, -20, 0.7, 0);
            }
          }
          continue;
        }
        if (state === 'cooldown') {
          const fade = clamp(tr.t / (tr.cooldown || 2), 0, 1);
          this.pushThinRing(tr.x, 4.6, tr.y, tr.r * (0.55 + 0.25 * fade), col, 0.42 * fade, t * 0.4);
          this.pushGlow(tr.x, 4.2, tr.y, tr.r * 0.7, col, 0.2 * fade);
        }
      }
    }

    // Loot containers: beams, portal glows, glints already pushed by
    // _updateContainers; here add beams and portal glows/beams.
    const cons = (opts.lootSys && opts.lootSys.containers) ? opts.lootSys.containers : [];
    for (let i = 0; i < cons.length; i++) {
      const con = cons[i];
      if (!con || con.broken) continue;
      const h = indoor ? 0 : this.meshHeightRaw(con.x, con.y);
      if (con.portal) {
        const glowCol = con.glow || (con.portalKind === 'exit' ? '#ffd166' : '#7fd4ff');
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.3 + i * 1.7);
        const rad = con.portalKind === 'exit' ? 58 : 44;
        this.pushGlow(con.x, h + 1.6, con.y, rad * 1.5, glowCol, 0.36 + 0.14 * pulse);
        this.pushZBeam(con.x, h + 4, con.y, rad * 0.62, 90, glowCol, 0.42 + 0.16 * pulse);
        this.pushHalo(con.x, h + 72, con.y, rad * 0.85, glowCol, 0.52 + 0.2 * pulse);
        continue;
      }
      if (con.state === 'empty') continue;
      if (!con.items || !con.items.length) continue;
      if ((con.glintRank || 0) < 1) continue;
      const camC = this._lastCam;
      const dCon = camC ? Math.hypot(con.x - camC.x, con.y - camC.y) : 0;
      // Beams are drawn for containers near the camera so the pooled instance
      // caps stay free for spell impacts on distant loot.
      if (dCon > 1700) continue;
      // Beams for uncommon+ loot (max 3).
      const beams = [];
      for (let k = 0; k < con.items.length; k++) {
        const it = con.items[k];
        const rc = rarityColor(it.id, _tmpCol);
        if (!rc) continue;
        beams.push({ rank: rc.rank, r: rc.r, g: rc.g, b: rc.b, color: rc.color });
      }
      if (!beams.length) continue;
      beams.sort(function (a, b) { return b.rank - a.rank; });
      const n = Math.min(beams.length, 3);
      const seedPh = (con.seed || 0) % 29 * 0.13;
      const isDrop = con.type === 'drop';
      const isWreck = con.type === 'wreck';
      const isLocker = con.type === 'locker';
      const closedChest = con.state === 'closed';
      const spread = n === 1 ? 0 : (n === 2 ? 18 : 30);
      // Drop beams burst straight out of the loot pile; chest beams rise from
      // the lid top (closed) or the open mouth (looted) so the light reads as
      // coming from inside the container.
      let beamBaseY, beamHBase, beamWidthBase;
      if (isDrop) {
        beamBaseY = h + 12 + 8 * Math.min(1, con.popT || 0);
        beamHBase = 128;
        beamWidthBase = 28;
      } else if (isWreck) {
        beamBaseY = h + 46 * 1.25;
        beamHBase = 136;
        beamWidthBase = 30;
      } else if (con.type === 'crate' || con.type === 'locker') {
        const cs = isLocker ? 1.9 : 1.8;
        beamBaseY = h + (closedChest ? 60 : 46) * cs;
        beamHBase = 132;
        beamWidthBase = 28;
      } else {
        beamBaseY = h + 30;
        beamHBase = 118;
        beamWidthBase = 24;
      }
      for (let bi = 0; bi < n; bi++) {
        const b = beams[bi];
        const tx = n === 1 ? 0 : ((bi / (n - 1)) - 0.5) * 2;
        const bx = con.x + tx * spread;
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.1 + bi * 1.3 + seedPh);
        const beamH = beamHBase + b.rank * 24 + pulse * 12;
        const beamWidth = beamWidthBase + b.rank * 3.4;
        const idx = this._beamN;
        if (idx >= this.beamMesh.instanceMatrix.count) break;
        this._beamN++;
        setInstMat(this.beamMesh, idx, bx, beamBaseY, con.y, 0, Math.PI * 0.25 + bi * 0.5, 0, beamWidth, beamH, beamWidth);
        _col.setRGB(b.r * (0.95 + 0.2 * pulse), b.g * (0.95 + 0.2 * pulse), b.b * (0.95 + 0.2 * pulse));
        this.beamMesh.setColorAt(idx, _col);
        // Ground glow pool + halo at the source of the beam.
        const poolR = (isDrop ? 26 : 36) + b.rank * 8;
        this.pushGlow(con.x, h + 2.2, con.y, poolR, b.color, 0.36 + 0.15 * pulse);
        this.pushHalo(bx, beamBaseY + beamH * 0.08, con.y, 22 + b.rank * 4 + pulse * 4, b.color, 0.4 + 0.16 * pulse);
        // Rising motes drifting up the beam for rare loot.
        if (b.rank >= 2 && dCon < 1100 && Math.random() < stepDt * (2.2 + b.rank * 0.7)) {
          hexToColor(b.color, _tmpCol);
          this._spawnFxPart(0,
            con.x + (Math.random() - 0.5) * 24, beamBaseY + 12 + Math.random() * 30, con.y + (Math.random() - 0.5) * 20,
            (Math.random() - 0.5) * 10, 26 + Math.random() * 38, (Math.random() - 0.5) * 10,
            0.7 + Math.random() * 0.7, 1.6 + Math.random() * 1.6,
            _tmpCol.r, _tmpCol.g, _tmpCol.b, -4, 0.9, 0);
        }
      }
      // Drop piles get a pulsing rarity ring + halo on the ground under them.
      if (isDrop) {
        const top = beams[0];
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + seedPh);
        this.pushThinRing(con.x, h + 2.6, con.y, 36 + 5 * pulse + top.rank * 2, top.color, 0.6 + 0.24 * pulse, t * 0.4);
        this.pushHalo(con.x, h + 28, con.y, 26 + 10 * pulse, top.color, 0.42 + 0.18 * pulse);
      }
    }

    // Combat projectiles: arrows get proper 3D shafts, spells/enemy bolts get a
    // comet head with a white-hot core, camera-facing halo, family ring and a
    // spark trail. All pooled and bounded.
    const combat = opts.combat;
    if (combat) {
      const shots = combat.projectiles || [];
      for (let i = 0; i < shots.length; i++) {
        const b = shots[i];
        if (!b.active) continue;
        const h = indoor ? 0 : this.meshHeightRaw(b.x, b.y);
        const ang = Math.atan2(b.vy || 0, b.vx || 0);
        const cosA = Math.cos(ang), sinA = Math.sin(ang);
        const scale = b.r || 9;
        const y3 = h + 44;
        const cHex = b.color || '#ffd166';
        const spell = b.spell || '';
        const isArrow = b.kind === 'ranged' || spell === 'arrow' || spell === 'moonarrow';
        const isEnemy = b.kind === 'enemy';
        const isFrost = /frost/i.test(spell);
        const isStorm = /thunder|tempest|storm|lightning/i.test(spell);
        const isArcane = /arcane|void/i.test(spell);
        const isFire = /fire|flame|cinder|ember/i.test(spell);
        const isMoon = /moon/i.test(spell);

        if (isArrow) {
          const as = 0.82;
          const ai = this._arrowN;
          if (ai < this.arrowMesh.instanceMatrix.count) {
            this._arrowN++;
            setInstMat(this.arrowMesh, ai, b.x - cosA * 20 * as, y3, b.y - sinA * 20 * as, 0, -ang, 0, as, as, as);
            if (isMoon) _col.setRGB(0.9, 0.96, 1.18);
            else _col.setRGB(1.0, 0.98, 0.92);
            this.arrowMesh.setColorAt(ai, _col);
          }
          this.pushHalo(b.x, y3, b.y, 16 + scale * 0.35, isMoon ? '#cfe4ff' : '#ffe9a8', 0.4);
          this.pushBolt(b.x, y3, b.y, Math.max(4, scale * 0.42), isMoon ? '#f4fbff' : '#fff2c0', 0.9);
        } else {
          const idx = this._projN;
          if (idx < this.projMesh.instanceMatrix.count) {
            this._projN++;
            if (this._fxGlb['fx/comet']) {
              setInstMat(this.projMesh, idx, b.x - cosA * scale * 1.05, y3, b.y - sinA * scale * 1.05, 0, -ang, 0, scale * 2.25, scale * 2.0, scale * 2.0);
            } else {
              setInstMat(this.projMesh, idx, b.x, y3, b.y, 0, -ang, 0, scale * 2.25, scale * 1.06, scale * 1.06);
            }
            hexToColor(cHex, _col);
            _col.multiplyScalar(isEnemy ? 1.25 : 1.55);
            this.projMesh.setColorAt(idx, _col);
          }
          // Tail orb trailing behind the head for fire/storm/arcane comets
          // (the home-grown comet mesh carries its own tail once loaded).
          if (!this._fxGlb['fx/comet'] && !isEnemy && (isFire || isStorm || isArcane)) {
            const ti = this._projN;
            if (ti < this.projMesh.instanceMatrix.count) {
              this._projN++;
              setInstMat(this.projMesh, ti, b.x - cosA * scale * 1.15, y3 - 1, b.y - sinA * scale * 1.15, 0, -ang, 0, scale * 1.1, scale * 0.72, scale * 0.72);
              hexToColor(cHex, _col);
              _col.multiplyScalar(0.72);
              this.projMesh.setColorAt(ti, _col);
            }
          }
          const coreHex = isFrost ? '#e8fbff' : isStorm ? '#fffde0' : isArcane ? '#efe0ff' : '#fff3cc';
          this.pushBolt(b.x, y3, b.y, Math.max(3.5, scale * 0.55), coreHex, isEnemy ? 1.1 : 1.45);
          this.pushHalo(b.x, y3, b.y, isEnemy ? 17 + scale * 1.1 : 22 + scale * 1.6, cHex, isEnemy ? 0.4 : 0.55);
          // Thin aerial ring around non-fire spell orbs (frost, storm, arcane, moon).
          if (isFrost || isStorm || isArcane || isMoon) {
            const ringHex = isFrost ? '#9ae8ff' : isStorm ? '#ffe66a' : isArcane ? '#c9a4ff' : '#cfe4ff';
            this.pushThinRing(b.x, y3 + 2, b.y, 20 + scale * 0.9, ringHex, 0.32 + 0.12 * Math.sin(t * 12 + b.x * 0.1), 0);
          }
        }

        // Particle trail: emit pooled sparks every ~12 px travelled (bounded
        // so a swarm of projectiles never exhausts the spark pool).
        const trailStep = this._coarse ? 16 : 12;
        if (b.t <= 0.004 || b.t < (b._fxPrevT || 0) || b._fxTrailX === undefined) {
          b._fxTrailX = b.x; b._fxTrailY = b.y; b._fxPrevT = b.t;
        } else {
          const tx = b._fxTrailX, ty = b._fxTrailY;
          const dx = b.x - tx, dy = b.y - ty;
          if (dx * dx + dy * dy >= trailStep * trailStep) {
            b._fxTrailX = b.x; b._fxTrailY = b.y;
            hexToColor(cHex, _tmpCol);
            const cr = _tmpCol.r, cg = _tmpCol.g, cb = _tmpCol.b;
            const n = (isFire && !isEnemy && !this._coarse) ? 2 : 1;
            for (let k = 0; k < n; k++) {
              this._spawnFxPart(0,
                b.x - cosA * (6 + Math.random() * 10) + (Math.random() - 0.5) * 7,
                y3 - 4 + (Math.random() - 0.5) * 8,
                b.y - sinA * (6 + Math.random() * 10) + (Math.random() - 0.5) * 7,
                -cosA * (14 + Math.random() * 18) + (Math.random() - 0.5) * 14,
                (isFire ? 18 : 8) + Math.random() * 18,
                -sinA * (14 + Math.random() * 18) + (Math.random() - 0.5) * 14,
                isEnemy ? 0.2 + Math.random() * 0.18 : 0.24 + Math.random() * 0.22,
                isEnemy ? 2.2 + Math.random() * 1.8 : 2.8 + Math.random() * 2.4,
                cr, cg, cb, isFire ? -10 : 4, 0.9, 0);
            }
          }
          b._fxPrevT = b.t;
        }
      }

      const fxList = combat.fx || [];
      for (let i = 0; i < fxList.length; i++) {
        const fx = fxList[i];
        const f = clamp(fx.t / fx.life, 0, 1);
        if (fx.type === 'slash') {
          const alpha = 1 - f;
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          const arcHalf = fx.arc || 0.75;
          const reach = fx.reach || 120;
          const col = fx.color || '#e6dfd2';
          const ang = fx.ang || 0;
          // Sweeping melee arc: thick trail + hot inner edge + soft halo at the
          // swing front, with sparks thrown off along the blade path.
          this.pushArc(fx.x, h + 6, fx.y, reach, ang, col, alpha * 1.35);
          this.pushArc(fx.x, h + 7, fx.y, reach * 0.78, ang, '#fff6e0', alpha * 0.95);
          const front = ang - arcHalf * 0.55 * (1 - f) + arcHalf * 0.35;
          this.pushHalo(fx.x + Math.cos(front) * reach * 0.6, h + 18, fx.y + Math.sin(front) * reach * 0.6, 30 + 16 * alpha, col, 0.42 * alpha);
          this.pushBurst(fx.x + Math.cos(front) * reach * 0.62, h + 14, fx.y + Math.sin(front) * reach * 0.62, 18 + 14 * alpha, '#fff4d8', 0.7 * alpha, front + f * 1.8);
          if (f < 0.85 && Math.random() < (this._coarse ? 0.4 : 0.65)) {
            hexToColor(col, _tmpCol);
            const sa = ang + (Math.random() - 0.5) * 2 * arcHalf;
            const sr = reach * (0.55 + Math.random() * 0.4);
            this._spawnFxPart(0, fx.x + Math.cos(sa) * sr, h + 8 + Math.random() * 12, fx.y + Math.sin(sa) * sr,
              Math.cos(sa) * 30 + (Math.random() - 0.5) * 40, 60 + Math.random() * 120, Math.sin(sa) * 30 + (Math.random() - 0.5) * 40,
              0.24 + Math.random() * 0.2, 2.2 + Math.random() * 2.2, _tmpCol.r, _tmpCol.g, _tmpCol.b, 260, 0.5, 0);
          }
        } else if (fx.type === 'nova') {
          const ease = 1 - Math.pow(1 - f, 3);
          const r = fx.radius * (0.15 + 0.85 * ease);
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          const col = fx.color || '#9ae8ff';
          this.pushRing(fx.x, h + 2.5, fx.y, r, col, 1.25 * (1 - f));
          this.pushThinRing(fx.x, h + 2.5, fx.y, r * 0.84, '#eef8ff', 0.8 * (1 - f), f * 1.6);
          this.pushGlow(fx.x, h + 2.0, fx.y, r * 0.9, col, 0.32 * (1 - f));
          this.pushHalo(fx.x, h + 28, fx.y, 60 + r * 0.35, col, 0.42 * (1 - f));
          this.pushBurst(fx.x, h + 10, fx.y, 22 + r * 0.32, col, 0.55 * (1 - f), f * 2.4);
          if (f < 0.85 && Math.random() < (this._coarse ? 0.55 : 0.8)) {
            hexToColor(col, _tmpCol);
            const na = Math.random() * TAU;
            const nr = r * (0.3 + Math.random() * 0.65);
            this._spawnFxPart(0, fx.x + Math.cos(na) * nr, h + 6 + Math.random() * 16, fx.y + Math.sin(na) * nr,
              Math.cos(na) * 46, 44 + Math.random() * 90, Math.sin(na) * 46,
              0.35 + Math.random() * 0.3, 2.6 + Math.random() * 2.6, _tmpCol.r, _tmpCol.g, _tmpCol.b, 90, 0.7, 0);
          }
        } else if (fx.type === 'blast') {
          const ease = 1 - Math.pow(1 - f, 3);
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          const col = fx.color || '#ffb056';
          const rr = fx.radius * (0.4 + 0.6 * ease);
          this.pushRing(fx.x, h + 2.5, fx.y, rr, col, 1.1 * (1 - f));
          this.pushRing(fx.x, h + 3.2, fx.y, rr * 0.66, '#ffe9c0', 0.72 * (1 - f));
          this.pushGlow(fx.x, h + 2.0, fx.y, fx.radius * ease, col, 0.5 * (1 - f));
          this.pushHalo(fx.x, h + 30, fx.y, 48 + rr * 0.4, col, 0.5 * (1 - f));
          this.pushBurst(fx.x, h + 16, fx.y, 26 + rr * 0.4, col, 0.7 * (1 - f), f * 1.6);
          if (f < 0.85 && Math.random() < (this._coarse ? 0.55 : 0.8)) {
            hexToColor(col, _tmpCol);
            const ba = Math.random() * TAU;
            const br = rr * (0.25 + Math.random() * 0.6);
            this._spawnFxPart(0, fx.x + Math.cos(ba) * br, h + 6 + Math.random() * 14, fx.y + Math.sin(ba) * br,
              Math.cos(ba) * 55, 50 + Math.random() * 100, Math.sin(ba) * 55,
              0.3 + Math.random() * 0.3, 2.6 + Math.random() * 2.6, _tmpCol.r, _tmpCol.g, _tmpCol.b, -20, 0.7, 0);
          }
        } else if (fx.type === 'meteor') {
          if (fx.exploded) continue;
          const mf = clamp(fx.t / fx.fall, 0, 1);
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          const pulse = 0.5 + 0.5 * Math.sin(t * 24);
          const radius = fx.radius || 112;
          // Ground target ring, closing inner ring, glow pool and beacon column.
          this.pushRing(fx.x, h + 2.5, fx.y, radius * (1 - mf * 0.55), '#ffcf90', 0.7 + 0.3 * mf);
          this.pushThinRing(fx.x, h + 2.5, fx.y, radius * (0.42 + 0.2 * mf), '#ffe9c0', 0.5 + 0.3 * mf, 0);
          this.pushGlow(fx.x, h + 2.0, fx.y, radius, '#ff8a3c', 0.25 + 0.3 * mf);
          this.pushZBeam(fx.x, h + 2, fx.y, 6 + 6 * mf, 860, '#ffb056', 0.12 + 0.2 * mf);
          // Falling rock from the sky with halo + hot core + ember trail.
          const fallY = h + (1 - mf) * 900 + 40;
          const idx = this._metN;
          if (idx < this.meteorMesh.instanceMatrix.count) {
            this._metN++;
            const ms = 10 + 10 * mf;
            setInstMat(this.meteorMesh, idx, fx.x, fallY, fx.y, 0.5, t * 3.2, 0.3, ms, ms, ms);
          }
          const bi = this._boltN;
          if (bi < this.boltMesh.instanceMatrix.count) {
            this._boltN++;
            setInstMat(this.boltMesh, bi, fx.x, fallY + 6, fx.y, 0.2, t * 4, 0.1, 14 + 16 * mf, 20 + 22 * mf, 14 + 16 * mf);
            hexToColor('#ffb056', _col);
            _col.multiplyScalar(1.4 + 0.5 * pulse);
            this.boltMesh.setColorAt(bi, _col);
          }
          this.pushHalo(fx.x, fallY + 8, fx.y, 34 + 46 * mf, '#ffb056', 0.55 + 0.25 * mf);
          this.pushBurst(fx.x, fallY, fx.y, 14 + 14 * mf, '#ffd28a', 0.55 + 0.3 * mf, t * 4.5);
          if (Math.random() < (this._coarse ? 0.6 : 0.9)) {
            hexToColor('#ffb056', _tmpCol);
            this._spawnFxPart(0, fx.x + (Math.random() - 0.5) * 26, fallY + 8 + Math.random() * 24, fx.y + (Math.random() - 0.5) * 26,
              (Math.random() - 0.5) * 36, 30 + Math.random() * 70, (Math.random() - 0.5) * 36,
              0.35 + Math.random() * 0.4, 2.8 + Math.random() * 3.2, _tmpCol.r * 1.1, _tmpCol.g * 0.85, _tmpCol.b * 0.6, -12, 0.8, 0);
          }
        } else if (fx.type === 'fireImpact') {
          const s = fx.scale || 0.95;
          const fade = 1 - f;
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          const r = (70 * s + 20 * f);
          this.pushGlow(fx.x, h + 30, fx.y, r, '#ffb056', 0.72 * fade);
          this.pushBolt(fx.x, h + 42, fx.y, 14 * s + 8 * f, '#ffe9c0', 1.1 * fade);
          this.pushRing(fx.x, h + 2.5, fx.y, 24 * s + 68 * s * f, '#ffcf90', 1.1 * fade);
          this.pushHalo(fx.x, h + 44, fx.y, r * 0.85, '#ffb056', 0.8 * fade);
          this.pushBurst(fx.x, h + 40, fx.y, r * 0.72, '#ffdc9a', 0.9 * fade, f * 2.0 + 0.3);
          if (f < 0.62 && Math.random() < (this._coarse ? 0.65 : 0.92)) {
            hexToColor('#ffb056', _tmpCol);
            const fa = Math.random() * TAU;
            const fr = (18 + 46 * f) * s;
            this._spawnFxPart(0, fx.x + Math.cos(fa) * fr, h + 12 + Math.random() * 16, fx.y + Math.sin(fa) * fr,
              Math.cos(fa) * (36 + 46 * f), 70 + Math.random() * 130, Math.sin(fa) * (36 + 46 * f),
              0.35 + Math.random() * 0.45, 2.6 + Math.random() * 3.4, _tmpCol.r * 1.1, _tmpCol.g * 0.85, _tmpCol.b * 0.62, -30, 0.7, 0);
          }
        } else if (fx.type === 'lightningStrike') {
          const fade = clamp(1 - (f - 0.7) / 0.3, 0, 1);
          const flick = 0.72 + 0.28 * Math.sin(t * 61 + fx.x * 0.3);
          const s = fx.scale || 0.5;
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          const col = fx.color || '#ffe66a';
          this.pushGlow(fx.x, h + 20, fx.y, 46 * s + 12, '#ffe66a', 0.55 * fade);
          this.pushBolt(fx.x, h + 70 * s, fx.y, 9 * s + 6 * fade, '#fff4b0', 1.25 * fade);
          this.pushRing(fx.x, h + 2.5, fx.y, 26 * s + 72 * s * (1 - fade * 0.8), '#ffe66a', 1.15 * fade);
          this.pushHalo(fx.x, h + 30, fx.y, 44 * s + 20, '#ffe66a', 0.72 * fade * flick);
          this.pushBurst(fx.x, h + 26, fx.y, 28 * s + 12 * fade, '#fff8d0', 0.85 * fade * flick, t * 5.0);
          // Jagged bolt from the sky to the impact point (flickers each frame).
          hexToColor(col, _tmpCol);
          const lr = _tmpCol.r * fade * flick * 1.35, lg = _tmpCol.g * fade * flick * 1.35, lb = _tmpCol.b * fade * flick * 1.15;
          const topJ = (Math.random() - 0.5) * 110;
          const topZ = (Math.random() - 0.5) * 90;
          const yTop = h + 620;
          const yMidA = h + 440, yMidB = h + 260, yMidC = h + 120;
          const xA = fx.x + topJ, zA = fx.y + topZ;
          const xB = fx.x + topJ * 0.45 + (Math.random() - 0.5) * 50, zB = fx.y + topZ * 0.45 + (Math.random() - 0.5) * 46;
          const xC = fx.x + (Math.random() - 0.5) * 44, zC = fx.y + (Math.random() - 0.5) * 40;
          const xD = fx.x + (Math.random() - 0.5) * 20, zD = fx.y + (Math.random() - 0.5) * 18;
          addLineSeg.call(this, xA, yTop, zA, xB, yMidA, zB, lr, lg, lb);
          addLineSeg.call(this, xB, yMidA, zB, xC, yMidB, zC, lr, lg, lb);
          addLineSeg.call(this, xC, yMidB, zC, xD, yMidC, zD, lr, lg, lb);
          addLineSeg.call(this, xD, yMidC, zD, fx.x, h + 24, fx.y, lr, lg, lb);
          // Fork off the main bolt.
          addLineSeg.call(this, xB, yMidA, zB, fx.x + (Math.random() - 0.5) * 130, h + 300, fx.y + (Math.random() - 0.5) * 110, lr * 0.8, lg * 0.8, lb * 0.8);
          this.pushBolt(xA, yTop, zA, 11 + 5 * fade, '#fffbe0', fade * flick * 1.2);
          this.pushBolt(xC, yMidB, zC, 9 + 4 * fade, '#fffbe0', fade * flick * 1.15);
          if (f < 0.3 && Math.random() < (this._coarse ? 0.5 : 0.8)) {
            hexToColor('#ffe66a', _tmpCol);
            const la = Math.random() * TAU;
            this._spawnFxPart(0, fx.x + Math.cos(la) * 16, h + 10 + Math.random() * 16, fx.y + Math.sin(la) * 16,
              Math.cos(la) * (40 + 60 * f), 70 + Math.random() * 140, Math.sin(la) * (40 + 60 * f),
              0.3 + Math.random() * 0.35, 2.4 + Math.random() * 3.2, _tmpCol.r, _tmpCol.g, _tmpCol.b * 0.85, -20, 0.7, 0);
          }
        } else if (fx.type === 'blink') {
          const alpha = 1 - f;
          const h0 = indoor ? 0 : this.meshHeightRaw(fx.x0, fx.y0);
          const h1 = indoor ? 0 : this.meshHeightRaw(fx.x1, fx.y1);
          const col = fx.color || '#c9a4ff';
          hexToColor(col, _tmpCol);
          addLineSeg.call(this, fx.x0, h0 + 40, fx.y0, fx.x1, h1 + 40, fx.y1,
            _tmpCol.r * alpha * 1.2, _tmpCol.g * alpha * 1.2, _tmpCol.b * alpha * 1.2);
          this.pushHalo(fx.x0, h0 + 42, fx.y0, 30 + 10 * alpha, col, 0.7 * alpha);
          this.pushHalo(fx.x1, h1 + 42, fx.y1, 30 + 10 * alpha, col, 0.7 * alpha);
          this.pushBurst(fx.x0, h0 + 40, fx.y0, 22 + 10 * alpha, '#e2d2ff', 0.72 * alpha, t * 2.6);
          this.pushBurst(fx.x1, h1 + 40, fx.y1, 22 + 10 * alpha, '#e2d2ff', 0.72 * alpha, -t * 2.6);
          this.pushBolt(fx.x0, h0 + 40, fx.y0, 12 + 4 * alpha, '#fff2ff', 1.0 * alpha);
          this.pushBolt(fx.x1, h1 + 40, fx.y1, 12 + 4 * alpha, '#fff2ff', 1.0 * alpha);
        } else if (fx.type === 'lightning') {
          const alpha = 1 - f;
          const flick = 0.65 + 0.35 * Math.sin(t * 55 + fx.t * 30);
          const chains = fx.chains || [];
          const col = fx.color || '#ffe66a';
          hexToColor(col, _tmpCol);
          const rr = _tmpCol.r * alpha * flick * 1.1, gg = _tmpCol.g * alpha * flick * 1.1, bb = _tmpCol.b * alpha * flick * 1.1;
          for (let c = 0; c < chains.length; c++) {
            const pts = chains[c];
            if (!pts || pts.length < 2) continue;
            // Node halo/bolt at the chain origin.
            const p0 = pts[0];
            const hp0 = indoor ? 0 : this.meshHeightRaw(p0.x, p0.y);
            this.pushHalo(p0.x, hp0 + 44, p0.y, 24, col, 0.6 * alpha * flick);
            this.pushBolt(p0.x, hp0 + 44, p0.y, 8 + 3 * alpha, '#fffbe0', 1.1 * alpha * flick);
            this.pushBurst(p0.x, hp0 + 44, p0.y, 16 + 6 * alpha, '#fff7c8', 0.6 * alpha * flick, t * 4.0);
            for (let k = 0; k < pts.length - 1; k++) {
              const a = pts[k], b = pts[k + 1];
              const hA = indoor ? 0 : this.meshHeightRaw(a.x, a.y);
              const hB = indoor ? 0 : this.meshHeightRaw(b.x, b.y);
              // Raised zig-zag arc between chain nodes so bolts hop in the air.
              const mx = (a.x + b.x) * 0.5, mz = (a.y + b.y) * 0.5;
              const lift = 24 + 12 * Math.sin(t * 47 + k * 1.9 + c * 0.7);
              const mh = ((hA + hB) * 0.5) + 44 + lift;
              const jmx = mx + (Math.random() - 0.5) * 10, jmz = mz + (Math.random() - 0.5) * 10;
              addLineSeg.call(this, a.x, hA + 44, a.y, jmx, mh, jmz, rr, gg, bb);
              addLineSeg.call(this, jmx, mh, jmz, b.x, hB + 44, b.y, rr, gg, bb);
              // Bright bolt beads along the chain.
              if (k % 2 === 0) {
                const bi = this._boltN;
                if (bi < this.boltMesh.instanceMatrix.count) {
                  this._boltN++;
                  setInstMat(this.boltMesh, bi, a.x, hA + 44, a.y, 0.3, t * 6, 0.2, 6, 8, 6);
                  _col.setRGB(_tmpCol.r * 1.5, _tmpCol.g * 1.5, _tmpCol.b * 1.5);
                  this.boltMesh.setColorAt(bi, _col);
                }
              }
            }
          }
        }
      }
    }

    this._flushFx();
  };

  Scene3D.prototype._pushZone = function (z, t, activeZone, titleMode) {
    const open = titleMode || z.open !== false;
    const active = activeZone === z || (z.progress || 0) > 0.02 || z.inside;
    const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(z.x, z.y);
    const r = z.radius || 84;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.1 + z.x * 0.01);
    const prog = clamp((z.progress || 0) / 3.0, 0, 1);
    const archS = 0.9;
    if (open) {
      const baseCol = active ? '#ffd166' : '#5be29a';
      const bright = active ? 1.35 + 0.3 * pulse : 0.95 + 0.2 * pulse;
      // Stone gateway arch tinted by the portal's state.
      this.pushArch(z.x, h, z.y, baseCol, 0.85, archS);
      this.pushRing(z.x, h + 2.4, z.y, r, baseCol, bright, 0);
      this.pushThinRing(z.x, h + 2.4, z.y, r * 0.86, active ? '#ffe9b0' : '#b8ffcc', 0.75 + 0.25 * pulse, t * 0.3);
      this.pushGlow(z.x, h + 2.0, z.y, r * 1.55, baseCol, 0.24 + 0.1 * pulse);
      this.pushZBeam(z.x, h + 2, z.y, r * 0.36, 300 + 60 * pulse, baseCol, (active ? 0.8 : 0.42) + 0.2 * pulse);
      const hBoost = this._haloBoost || 1;
      const hRad = this._haloRad || 1;
      const haloCol = active ? '#ffe9a8' : '#8fffc0';
      this.pushHalo(z.x, h + 326 * archS, z.y, (52 + 12 * pulse) * hRad, haloCol, Math.min(1.3, ((active ? 0.68 : 0.48) + 0.22 * pulse) * hBoost));
      this.pushHalo(z.x, h + 185 * archS, z.y, (92 + 16 * pulse) * hRad, baseCol, Math.min(0.65, ((active ? 0.30 : 0.20) + 0.10 * pulse) * hBoost));
      // Crystal finials glow at the arch crown and pylons.
      const cyr = archS;
      this.pushBolt(z.x, h + 326 * cyr, z.y, 12 + 3 * pulse, active ? '#ffe9a8' : '#8fffc0', (active ? 1.25 : 0.95) + 0.3 * pulse);
      this.pushBolt(z.x - 78 * cyr, h + 240 * cyr, z.y, 10 + 2.5 * pulse, active ? '#ffe9a8' : '#8fffc0', (active ? 1.1 : 0.85) + 0.3 * pulse);
      this.pushBolt(z.x + 78 * cyr, h + 240 * cyr, z.y, 10 + 2.5 * pulse, active ? '#ffe9a8' : '#8fffc0', (active ? 1.1 : 0.85) + 0.3 * pulse);
      if (active && prog > 0) {
        this.pushThinRing(z.x, h + 2.4, z.y, r * Math.max(0.12, prog), '#fff2c0', 1.2 + 0.3 * pulse, 0);
        this.pushGlow(z.x, h + 2.0, z.y, r * (0.6 + 0.6 * prog), '#ffe8a0', 0.4 + 0.25 * pulse);
      }
    } else {
      // Sealed late portal: dormant stone arch, dim amber crystals, ring + padlock.
      const bright = 0.72 + 0.18 * Math.sin(t * 1.4 + z.x * 0.01);
      const dim = 0.42 + 0.14 * Math.sin(t * 1.4 + z.x * 0.01);
      this.pushArch(z.x, h, z.y, '#c8a052', 0.85, archS);
      this.pushRing(z.x, h + 2.4, z.y, r, '#c8a052', bright, 0);
      this.pushGlow(z.x, h + 2.0, z.y, r * 1.3, '#b08434', 0.15 + 0.05 * Math.sin(t * 1.4));
      this.pushBolt(z.x, h + 326 * archS, z.y, 7 + 1.5 * dim, '#ffb84a', dim);
      this.pushBolt(z.x - 78 * archS, h + 240 * archS, z.y, 6 + 1.2 * dim, '#ffb84a', dim);
      this.pushBolt(z.x + 78 * archS, h + 240 * archS, z.y, 6 + 1.2 * dim, '#ffb84a', dim);
      const pi = this._padN;
      if (pi < this.padlockMesh.instanceMatrix.count) {
        this._padN++;
        const ps = 1.15 + 0.05 * Math.sin(t * 2.4);
        setInstMat(this.padlockMesh, pi, z.x, h + 140 + Math.sin(t * 2.0) * 4, z.y, 0, 0, 0, ps, ps, ps);
        this.padlockMesh.setColorAt(pi, _white);
      }
    }
  };

  Scene3D.prototype._pushLair = function (lair, t) {
    const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(lair.x, lair.y);
    const col = lair.color || '#ffcf40';
    const alive = !lair.slain;
    const pulse = 0.5 + 0.5 * Math.sin(t * (alive ? 2.0 : 1.2) + lair.x * 0.001);
    if (alive) {
      this.pushRing(lair.x, h + 2.6, lair.y, lair.radius, col, 1.05 + 0.28 * pulse, 0);
      this.pushThinRing(lair.x, h + 2.6, lair.y, lair.radius - 14, col, 0.75 + 0.25 * pulse, 0);
      this.pushGlow(lair.x, h + 2.0, lair.y, lair.radius * 1.25, col, 0.28 + 0.12 * pulse);
      this.pushHalo(lair.x, h + 110, lair.y, lair.radius * 0.5, col, 0.42 + 0.18 * pulse);
    } else {
      this.pushRing(lair.x, h + 2.6, lair.y, lair.radius, '#a09478', 0.55, 0);
      this.pushThinRing(lair.x, h + 2.6, lair.y, lair.radius - 14, '#8c8170', 0.35, 0);
      this.pushGlow(lair.x, h + 2.0, lair.y, lair.radius * 1.1, '#a09478', 0.12);
    }
    // Ring of ward obelisks on the lair pad ellipse (alive ones tinted with the
    // lair colour and topped by pulsing crystals; slain ones turn to dull stone).
    const rx = lair.radius * 0.86, ry = lair.radius * 0.62;
    const indoor = this.world && this.world.isDungeon;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4 + Math.PI / 8;
      const wx = lair.x + Math.cos(a) * rx;
      const wy = lair.y + Math.sin(a) * ry;
      const wh = indoor ? 0 : this.meshHeightRaw(wx, wy);
      const ws = 1.1;
      this.pushWard(wx, wh, wy, alive ? col : '#8c8170', alive ? 0.85 : 0.7, ws);
      if (alive) {
        this.pushGlow(wx, wh + 1.6, wy, 72, col, 0.18 + 0.09 * pulse);
        this.pushBolt(wx, wh + 238 * ws + Math.sin(t * 2.4 + k) * 5, wy, 13 + 4 * pulse, col, 1.3 + 0.4 * pulse);
        if (k % 2 === 0) {
          this.pushZBeam(wx, wh + 30, wy, 5, 150 + 24 * pulse, col, 0.46 + 0.16 * pulse);
        }
      } else {
        this.pushBolt(wx, wh + 238 * ws, wy, 5, '#a09478', 0.4);
      }
    }
    // Crown emblem floating above the lair centre.
    const ci = this._crownN;
    if (ci < this.crownMesh.instanceMatrix.count) {
      this._crownN++;
      const cs = 1.5 + 0.12 * pulse;
      setInstMat(this.crownMesh, ci, lair.x, h + 86 + Math.sin(t * 1.8) * 8, lair.y, 0, t * (alive ? 0.8 : 0.2), 0, cs, cs, cs);
      if (alive) _col.setRGB(1.0, 1.0, 1.0);
      else _col.setRGB(0.72, 0.7, 0.65);
      this.crownMesh.setColorAt(ci, _col);
    }
  };

  Scene3D.prototype._pushHotZone = function (z, t, idx) {
    if (!z || z.tier !== 'hot') return;
    const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(z.x, z.y);
    const seedA = (idx + 1) * 1.9;
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.9 + seedA);
    this.pushRing(z.x, h + 2.6, z.y, z.radius, '#ff8a3c', 0.95 + 0.28 * pulse, 0);
    this.pushThinRing(z.x, h + 2.6, z.y, z.radius - 12, '#ffd08a', 0.62 + 0.24 * pulse, t * 0.32 + seedA);
    this.pushGlow(z.x, h + 2.0, z.y, z.radius * 1.16, '#ff7a2c', 0.2 + 0.12 * pulse);
  };

  // Frustum-cull the instanced prop and vegetation chunk meshes. r149's
  // built-in InstancedMesh culling only tests the shared geometry's
  // origin-space bounds, so each chunk stores a world-space AABB and we
  // toggle `visible` against the camera frustum. The prop margin keeps trees
  // just outside the view so their shadows still fall into the frame.
  Scene3D.prototype._updateChunkCulling = function () {
    if (!this._camValid) return;
    _cullFrustum.setFromProjectionMatrix(this._vp);
    const cam = this._lastCam;
    const cx = cam ? cam.x : 0;
    const cy = cam ? cam.y : 0;
    const propMaxD2 = this._coarse ? (3600 * 3600) : (4800 * 4800);
    const vegMaxD2 = this._coarse ? (2700 * 2700) : (3800 * 3800);
    const props = this._propMeshes;
    for (let i = 0; i < props.length; i++) {
      const m = props[i];
      const box = m.userData.rsBox;
      if (!box) continue;
      const dx = (box.min.x + box.max.x) * 0.5 - cx;
      const dz = (box.min.z + box.max.z) * 0.5 - cy;
      if (dx * dx + dz * dz > propMaxD2) { m.visible = false; continue; }
      _cullBox.min.set(box.min.x - 450, box.min.y - 60, box.min.z - 280);
      _cullBox.max.set(box.max.x + 450, box.max.y + 60, box.max.z + 280);
      m.visible = _cullFrustum.intersectsBox(_cullBox);
    }
    const veg = this._vegMeshes;
    for (let i = 0; i < veg.length; i++) {
      const m = veg[i];
      const box = m.userData.rsBox;
      if (!box) continue;
      const dx = (box.min.x + box.max.x) * 0.5 - cx;
      const dz = (box.min.z + box.max.z) * 0.5 - cy;
      if (dx * dx + dz * dz > vegMaxD2) { m.visible = false; continue; }
      _cullBox.min.set(box.min.x - 120, box.min.y - 40, box.min.z - 120);
      _cullBox.max.set(box.max.x + 120, box.max.y + 40, box.max.z + 120);
      m.visible = _cullFrustum.intersectsBox(_cullBox);
    }
    const structs = this._structMeshes;
    if (structs && structs.length) {
      const structMaxD2 = this._coarse ? (4000 * 4000) : (5400 * 5400);
      for (let i = 0; i < structs.length; i++) {
        const m = structs[i];
        const box = m.userData && m.userData.rsBox;
        if (box) {
          const dx = (box.min.x + box.max.x) * 0.5 - cx;
          const dz = (box.min.z + box.max.z) * 0.5 - cy;
          if (dx * dx + dz * dz > structMaxD2) { m.visible = false; continue; }
          _cullBox.min.set(box.min.x - 450, box.min.y - 60, box.min.z - 280);
          _cullBox.max.set(box.max.x + 450, box.max.y + 60, box.max.z + 280);
          m.visible = _cullFrustum.intersectsBox(_cullBox);
        } else if (m.position && (m.position.x !== 0 || m.position.z !== 0)) {
          const dx = m.position.x - cx;
          const dz = m.position.z - cy;
          m.visible = (dx * dx + dz * dz) <= structMaxD2;
        }
      }
    }
  };

  // ------------------------------------------------------------ render entry
  Scene3D.prototype.render = function (opts) {
    if (!this.ready || !this.renderer || !this.scene) return;
    const time = opts.time || 0;
    this._time = time;
    SWAY_TIME.value = time;
    WATER_TIME.value = time;
    // Delta time for particle/light decay (clamped so tab-switch jumps don't
    // fling sparks across the map).
    const rawDt = this._fxLastTime >= 0 ? time - this._fxLastTime : 0.016;
    const dt = rawDt > 0 ? Math.min(rawDt, 0.05) : 0.016;
    this._fxLastTime = time;
    this._fxDt = dt;
    if (opts.world) {
      if (this.world !== opts.world) this.setWorld(opts.world);
      else if (opts.world.isDungeon && this._gridCols > 0) this.setWorld(opts.world);
    }
    // GLB prop models settle asynchronously; rebuild chunks once they arrive
    // (the mesh height grid is ready from setWorld).
    if (this._propModelDirty && this.world) this._rebuildPropChunks();
    const cam = opts.cam || this._lastCam;
    this.syncCamera(cam);
    this._updateChunkCulling();
    this._resetFx();
    this._updateFlames(time);

    const mode = opts.mode || 'raid';
    this._updateTreeFade(mode === 'raid' ? opts.player : null);
    this._applyEnvironment(mode, opts, time);
    this._updateLights(mode, opts, time);
    this._updateTraps(time);
    if (mode === 'title') {
      if (this.playerRig) this.playerRig.root.visible = false;
      for (const k in this.enemyRigs) {
        const entry = this.enemyRigs[k];
        entry.n = 0;
        entry.rankN = 0;
        this._finishEnemyRig(entry);
      }
      this._hideEnemyGlbs();
      this._updateContainers(null, time, dt);
      this._updateEffects('title', opts, time, dt);
    } else {
      this._updatePlayer(opts.player, time);
      if (RS.Collection && RS.Collection.syncPet3D) RS.Collection.syncPet3D(this, time);
      this._updateEnemies(opts.combat, time);
      this._updateContainers(opts.lootSys, time, dt);
      this._updateEffects('raid', opts, time, dt);
    }
    if (RS.Followers && RS.Followers.sync3D) RS.Followers.sync3D(this, opts);
    this._updateSmoke(dt, time);
    this._updateShatter(dt);
    this._updateFxParticles(dt, time);
    this._updateAmbientMotes(mode, opts, time, dt);
    this.renderer.render(this.scene, this.camera);
  };

  RS.Scene3D = new Scene3D();
})();

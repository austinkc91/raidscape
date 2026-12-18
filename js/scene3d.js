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
  const TAU = Math.PI * 2;

  // Camera rig: angled 3/4 overhead perspective. BASE_DIST is chosen so the
  // visible ground band at the look-at target is ~1050 world px, matching the
  // 2D camera's framing. Zooming changes the rig distance (world px).
  const PITCH = 54 * Math.PI / 180;
  const FOV = 40;
  const BASE_DIST = 1085;
  const PLAYER_H = 168;
  const WATER_Y = -14;
  const CELL = 240;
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
  if (!THREE) { RS.Scene3D = stub(); return; }

  // ================================================================ helpers
  const _white = new THREE.Color(1, 1, 1);
  const _col = new THREE.Color();
  const _tmpCol = new THREE.Color();
  const _mat4 = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _scl = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _quat2 = new THREE.Quaternion();
  const _eul = new THREE.Euler();
  const _Y = new THREE.Vector3(0, 1, 0);
  const _X = new THREE.Vector3(1, 0, 0);
  const _Z = new THREE.Vector3(0, 0, 1);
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

  // ---- part / merge helpers (r149 UMD has no BufferGeometryUtils) ---------
  // Build a low-poly vertex-colored geometry by merging transformed primitives.
  // `part(geo, color, x, y, z, rx, ry, rz, sx, sy, sz)`.
  function part(geo, color, x, y, z, rx, ry, rz, sx, sy, sz) {
    return {
      geo: geo, color: color,
      x: x || 0, y: y || 0, z: z || 0,
      rx: rx || 0, ry: ry || 0, rz: rz || 0,
      sx: sx === undefined ? 1 : sx,
      sy: sy === undefined ? 1 : sy,
      sz: sz === undefined ? 1 : sz
    };
  }

  function mergeParts(parts) {
    let total = 0;
    const converted = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
      _eul.set(p.rx, p.ry, p.rz, 'YXZ');
      _quat.setFromEuler(_eul);
      _pos.set(p.x, p.y, p.z);
      _scl.set(p.sx, p.sy, p.sz);
      _mat4.compose(_pos, _quat, _scl);
      g.applyMatrix4(_mat4);
      g.computeVertexNormals();
      converted.push({ geo: g, col: new THREE.Color(p.color) });
      total += g.attributes.position.count;
    }
    const posArr = new Float32Array(total * 3);
    const normArr = new Float32Array(total * 3);
    const colArr = new Float32Array(total * 3);
    let off = 0;
    for (let i = 0; i < converted.length; i++) {
      const g = converted[i].geo;
      const cnt = g.attributes.position.count;
      posArr.set(g.attributes.position.array, off * 3);
      normArr.set(g.attributes.normal.array, off * 3);
      const c = converted[i].col;
      for (let k = 0; k < cnt; k++) {
        colArr[(off + k) * 3] = c.r;
        colArr[(off + k) * 3 + 1] = c.g;
        colArr[(off + k) * 3 + 2] = c.b;
      }
      off += cnt;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    out.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    out.computeVertexNormals();
    out.computeBoundingSphere();
    return out;
  }

  // Shared time uniforms for wind-swayed vegetation and animated water.
  const SWAY_TIME = { value: 0 };
  const WATER_TIME = { value: 0 };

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

  // Vertex-colored Lambert material with gentle wind sway driven by the
  // per-vertex `aFlex` attribute. Instances phase their sway from world
  // position so neighbouring trees/grass move organically. `transparent`
  // builds the ghosted canopy copy used when a tree occludes the player.
  function makeSwayMat(transparent) {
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

  // Sparkling water material: vertex ripples + animated glint bands in the
  // fragment stage. Vertices live in world coordinates (mesh sits at origin).
  function makeWaterMat() {
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false
    });
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uWaterTime = WATER_TIME;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWaterTime;\nvarying vec2 vWaterXZ;')
        .replace('#include <begin_vertex>', [
          '#include <begin_vertex>',
          'vWaterXZ = position.xz;',
          'float wt = uWaterTime;',
          'float w1 = sin(position.x * 0.0105 + position.z * 0.0072 + wt * 1.45);',
          'float w2 = sin(position.x * 0.021 - position.z * 0.0185 - wt * 0.95);',
          'float w3 = sin(position.x * 0.004 - position.z * 0.005 + wt * 0.6);',
          'transformed.y += w1 * 0.75 + w2 * 0.32 + w3 * 0.45;'
        ].join('\n'));
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uWaterTime;\nvarying vec2 vWaterXZ;')
        .replace('#include <color_fragment>', [
          '#include <color_fragment>',
          'float wt = uWaterTime;',
          'float s1 = sin(vWaterXZ.x * 0.036 + vWaterXZ.y * 0.021 + wt * 1.9) * 0.5 + 0.5;',
          'float s2 = sin(vWaterXZ.x * 0.017 - vWaterXZ.y * 0.030 - wt * 1.3 + 1.7) * 0.5 + 0.5;',
          'float glint = smoothstep(0.62, 0.95, s1 * s2 * 1.35);',
          'diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.12 + vec3(0.16, 0.24, 0.22), glint);',
          'diffuseColor.rgb *= 0.94 + 0.10 * (sin(vWaterXZ.x * 0.012 + vWaterXZ.y * 0.009 + wt * 1.1) * 0.5 + 0.5);'
        ].join('\n'));
    };
    mat.customProgramCacheKey = function () { return 'rs-water'; };
    return mat;
  }

  // ======================================================== biome terrain
  const BIOME_LOOK = {
    pines:     { off: 6,   amp: 17, micro: 7,  dirt: '#b99a66', colors: ['#5fae45', '#6fbb4f', '#4f9c3b', '#7ac35a'] },
    highlands: { off: 10,  amp: 46, micro: 10, dirt: '#b3b0a0', colors: ['#9aa98e', '#aab7a0', '#87987f', '#bfcab3'] },
    mirebog:   { off: -22, amp: 6,  micro: 3,  dirt: '#a49a68', colors: ['#8a9248', '#969b52', '#7a833c', '#a5a65c'] },
    ruins:     { off: 2,   amp: 13, micro: 5,  dirt: '#c1a678', colors: ['#b8a06a', '#c4ad78', '#9aa85e', '#a68e5a'] },
    shore:     { off: -5,  amp: 6,  micro: 3,  dirt: '#c9b485', colors: ['#ecd9a0', '#f2e3b2', '#b9cd9a', '#d8c28c'] }
  };
  const BIOME_BLEND = 650;
  const BIOME_IDS = ['pines', 'highlands', 'mirebog', 'ruins', 'shore'];
  const BIOME_PARAMS = BIOME_IDS.map(function (id) { return BIOME_LOOK[id]; });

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
      BIOME_POLYS.push({ id: b.id, edges: edges, look: BIOME_LOOK[b.id] || BIOME_LOOK.pines });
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
      _off = 6; _amp = 17; _micro = 7; _curDirt = '#b99a66';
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

  // Road index: sampled road points in a coarse grid for fast proximity tests.
  const ROAD_TOL = 120;
  const ROAD_BLEND = 110;
  const ROAD_RANGE = ROAD_TOL + ROAD_BLEND;   // 230 < CELL so 1-cell neighbours suffice
  let ROAD_COLS = 100, ROAD_ROWS = 67, ROAD_GRID = null;
  function buildRoadIndex(world) {
    ROAD_COLS = Math.ceil(world.w / CELL);
    ROAD_ROWS = Math.ceil(world.h / CELL);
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
          const cx = clamp(Math.floor(px / CELL), 0, ROAD_COLS - 1);
          const cy = clamp(Math.floor(py / CELL), 0, ROAD_ROWS - 1);
          const idx = cy * ROAD_COLS + cx;
          let cell = ROAD_GRID[idx];
          if (!cell) { cell = []; ROAD_GRID[idx] = cell; }
          cell.push(px, py);
        }
      }
    }
  }
  function roadDist(x, y) {
    if (!ROAD_GRID) return Infinity;
    const cx = clamp(Math.floor(x / CELL), 0, ROAD_COLS - 1);
    const cy = clamp(Math.floor(y / CELL), 0, ROAD_ROWS - 1);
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

  // Pads: ellipse patches built from floorPatches. Pad heights precomputed.
  function padHeightFor(x, y) { return computeBase(x, y) + 0.4; }

  // Height field for the terrain grid corners. Order: biome base → road
  // flattening → river/lake carving → bridge deck → flagstone pads → mud.
  let _bridgeH = null;
  function computeHeight(x, y, world) {
    if (world && world.isDungeon) return 0;
    let h = computeBase(x, y);
    const smoothH = _off + _amp * _macro * 0.55 + 1.2;

    // Road flattening.
    const rw = roadWeight(x, y);
    if (rw > 0) h = h * (1 - rw) + smoothH * rw;

    // River channel + banks.
    const river = RS.RIVER;
    if (river && RIVER_SEGS && RIVER_SEGS.length) {
      const d = riverDist(x, y);
      const hw = river.halfWidth || 150;
      const shore = river.shoreWidth || 90;
      const bedInner = hw - 40;
      if (d <= bedInner) h = -28;
      else if (d <= hw) {
        const t = smoothstep((d - bedInner) / 40);
        h = -28 + (-15 + 28) * t;
      } else if (d < hw + shore) {
        const t = smoothstep((d - hw) / shore);
        h = -15 + (h + 15) * t;
      }
    }

    // Silverwater lake basin and shore.
    const lake = RS.LAKE;
    if (lake) {
      const d = lakeDist(x, y);
      const shore = lake.shore || 130;
      if (d <= -90) h = -28;
      else if (d <= 0) {
        const t = smoothstep((d + 90) / 90);
        h = -28 + (-15 + 28) * t;
      } else if (d < shore) {
        const t = smoothstep(d / shore);
        h = -15 + (h + 15) * t;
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

    // Flagstone pads.
    const patches = world && world.floorPatches ? world.floorPatches : null;
    if (patches) {
      for (let i = 0; i < patches.length; i++) {
        const e = patches[i];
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

    // Mirebog mud pools sag slightly.
    if (world && world.mudAt && world.mudAt(x, y)) h -= 3.5;
    return h;
  }

  // ---- build terrain / roads / water / pads --------------------------------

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

    const hgrid = new Float32Array((cols + 1) * (rows + 1));
    for (let gy = 0; gy <= rows; gy++) {
      for (let gx = 0; gx <= cols; gx++) {
        const x = Math.min(world.w, gx * CELL);
        const y = Math.min(world.h, gy * CELL);
        hgrid[gy * (cols + 1) + gx] = computeHeight(x, y, world);
      }
    }
    scene3d._hgrid = hgrid;

    const triCount = cols * rows * 2;
    const pos = new Float32Array(triCount * 9);
    const col = new Float32Array(triCount * 9);
    let pi = 0, ci = 0;

    const cPalette = [null, null, null, null];
    function fillTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b) {
      pos[pi++] = ax; pos[pi++] = ay; pos[pi++] = az;
      pos[pi++] = bx; pos[pi++] = by; pos[pi++] = bz;
      pos[pi++] = cx; pos[pi++] = cy; pos[pi++] = cz;
      col[ci++] = r; col[ci++] = g; col[ci++] = b;
      col[ci++] = r; col[ci++] = g; col[ci++] = b;
      col[ci++] = r; col[ci++] = g; col[ci++] = b;
    }
    function triColor(wx, wy, out) {
      // Terrain colour from biome palette + organic patch variation.
      const polys = BIOME_POLYS;
      let sum = 0, r = 0, g = 0, b = 0;
      let best = -Infinity, bestI = 0;
      for (let i = 0; i < polys.length; i++) {
        const sd = signedDistPoly(wx, wy, polys[i]);
        let w;
        if (sd >= 0) w = BIOME_BLEND; else w = BIOME_BLEND + sd;
        if (w < 0) w = 0;
        _weights[i] = w;
        sum += w;
        if (sd > best) { best = sd; bestI = i; }
      }
      const look = polys[bestI].look;
      const colors = look.colors;
      const tone = noise(wx, wy, 850, 777) * 3.999;
      const idx = clamp(Math.floor(tone), 0, 3);
      const cn = noise(wx, wy, 380, 555);
      _tmpCol.setStyle(colors[idx]);
      let rr = _tmpCol.r, gg = _tmpCol.g, bb = _tmpCol.b;
      // Soft light/dark patch variation.
      const v = 0.92 + 0.16 * cn;
      rr *= v; gg *= v; bb *= v;
      if (sum > 0) {
        // Blend the selected tone between biomes (rare at borders; closest
        // biome dominates when weights are blended).
        for (let i = 0; i < polys.length; i++) {
          if (_weights[i] <= 0 || i === bestI) continue;
          const w = _weights[i] / sum;
          // Only tint strongly when the neighbouring biome has meaningful weight.
          if (w > 0.28) {
            const c2 = polys[i].look.colors[idx];
            _tmpCol.setStyle(c2);
            rr = rr * (1 - w) + _tmpCol.r * w;
            gg = gg * (1 - w) + _tmpCol.g * w;
            bb = bb * (1 - w) + _tmpCol.b * w;
          }
        }
      }
      // Sandy shore bands near river/lake.
      const river = RS.RIVER;
      if (river && RIVER_SEGS && RIVER_SEGS.length) {
        const d = riverDist(wx, wy);
        if (d > river.halfWidth - 40 && d < river.halfWidth + river.shoreWidth + 30) {
          const sand = clamp((river.halfWidth + river.shoreWidth + 30 - d) / (river.shoreWidth + 30), 0, 1) * 0.72;
          rr = rr * (1 - sand) + 0.86 * sand;
          gg = gg * (1 - sand) + 0.78 * sand;
          bb = bb * (1 - sand) + 0.58 * sand;
        }
      }
      const lake = RS.LAKE;
      if (lake) {
        const d = lakeDist(wx, wy);
        if (d > -10 && d < (lake.shore || 130) + 30) {
          const sand = clamp(((lake.shore || 130) + 30 - d) / ((lake.shore || 130) + 30), 0, 1) * 0.7;
          rr = rr * (1 - sand) + 0.88 * sand;
          gg = gg * (1 - sand) + 0.80 * sand;
          bb = bb * (1 - sand) + 0.62 * sand;
        }
      }
      // Subtle dirt tint under the road ribbon.
      const rw = roadWeight(wx, wy);
      if (rw > 0.55) {
        const dirtAmt = (rw - 0.55) / 0.45 * 0.7;
        _tmpCol.setStyle(look.dirt);
        rr = rr * (1 - dirtAmt) + _tmpCol.r * dirtAmt;
        gg = gg * (1 - dirtAmt) + _tmpCol.g * dirtAmt;
        bb = bb * (1 - dirtAmt) + _tmpCol.b * dirtAmt;
      }
      out[0] = rr; out[1] = gg; out[2] = bb;
    }

    const cOut = [0, 0, 0];
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const x0 = Math.min(world.w, gx * CELL);
        const x1 = Math.min(world.w, (gx + 1) * CELL);
        const y0 = Math.min(world.h, gy * CELL);
        const y1 = Math.min(world.h, (gy + 1) * CELL);
        const i0 = gy * (cols + 1) + gx;
        const i1 = gy * (cols + 1) + gx + 1;
        const i2 = (gy + 1) * (cols + 1) + gx;
        const i3 = (gy + 1) * (cols + 1) + gx + 1;
        const h00 = hgrid[i0], h10 = hgrid[i1], h01 = hgrid[i2], h11 = hgrid[i3];
        // Triangle 1 (lower-left): (x0,y0), (x0,y1), (x1,y0)
        triColor((x0 * 2 + x1) / 3, (y0 * 2 + y1) / 3, cOut);
        fillTri(x0, h00, y0, x0, h01, y1, x1, h10, y0, cOut[0], cOut[1], cOut[2]);
        // Triangle 2 (lower-right): (x1,y0), (x0,y1), (x1,y1)
        triColor((x1 + x0 + x1) / 3, (y0 + y1 + y1) / 3, cOut);
        fillTri(x1, h10, y0, x0, h01, y1, x1, h11, y1, cOut[0], cOut[1], cOut[2]);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);

    return hgrid;
  }

  // ---- roads (ribbon mesh) ------------------------------------------------
  function buildRoadMesh(world, scene3d) {
    const paths = world.paths || [];
    const positions = [];
    const colors = [];
    const halfW = 65;
    const fracs = [-1, -0.84, -0.4, 0.4, 0.84, 1];
    const bandCols = ['#b08a50', '#c9a565', '#ddb77c', '#ddb77c', '#c9a565', '#b08a50'];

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
        const n = Math.max(1, Math.ceil(len / 95));
        const tx = dx / len, ty = dy / len;
        for (let j = 0; j < n; j++) {
          const t = j / n;
          samples.push({ x: a[0] + dx * t, y: a[1] + dy * t, nx: -ty, ny: tx, skip: onBridgeDeck(a[0] + dx * t, a[1] + dy * t, 90) });
        }
      }
      const lastSeg = pts[pts.length - 1];
      const prev = pts[pts.length - 2];
      const ldx = lastSeg[0] - prev[0], ldy = lastSeg[1] - prev[1];
      const llen = Math.hypot(ldx, ldy) || 1;
      samples.push({ x: lastSeg[0], y: lastSeg[1], nx: -ldy / llen, ny: ldx / llen, skip: onBridgeDeck(lastSeg[0], lastSeg[1], 90) });

      for (let s = 0; s < samples.length - 1; s++) {
        const a = samples[s], b = samples[s + 1];
        if (a.skip || b.skip) continue;
        for (let band = 0; band < 5; band++) {
          const o0 = fracs[band] * halfW, o1 = fracs[band + 1] * halfW;
          const ax0 = a.x + a.nx * o0, ay0 = a.y + a.ny * o0;
          const ax1 = a.x + a.nx * o1, ay1 = a.y + a.ny * o1;
          const bx0 = b.x + b.nx * o0, by0 = b.y + b.ny * o0;
          const bx1 = b.x + b.nx * o1, by1 = b.y + b.ny * o1;
          const hA0 = scene3d.meshHeightRaw(ax0, ay0) + 1.7;
          const hA1 = scene3d.meshHeightRaw(ax1, ay1) + 1.7;
          const hB0 = scene3d.meshHeightRaw(bx0, by0) + 1.7;
          const hB1 = scene3d.meshHeightRaw(bx1, by1) + 1.7;
          _tmpCol.setStyle(bandCols[band]);
          const jitter = 0.96 + 0.08 * hash(Math.floor(ax0), Math.floor(ay0), 311);
          const r = _tmpCol.r * jitter, g = _tmpCol.g * jitter, bl = _tmpCol.b * jitter;
          // Triangle A: a0, a1, b0 ; Triangle B: b0, a1, b1 (up-facing winding)
          const quad = [
            ax0, hA0, ay0, ax1, hA1, ay1, bx0, hB0, by0,
            bx0, hB0, by0, ax1, hA1, ay1, bx1, hB1, by1
          ];
          for (let v = 0; v < 6; v++) {
            positions.push(quad[v * 3], quad[v * 3 + 1], quad[v * 3 + 2]);
            colors.push(r, g, bl);
          }
        }
      }
    }
    if (!positions.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.position.y = 0;
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);
  }

  // ---- river ribbon & lake basin water ------------------------------------
  function buildWaterMesh(world, scene3d) {
    const positions = [];
    const colors = [];
    const river = RS.RIVER;
    if (river && river.points && river.points.length >= 2 && RIVER_SEGS) {
      const hw = river.halfWidth || 150;
      const ribbonHalf = 158;
      const fracs = [-1, -0.76, -0.5, -0.24, 0.24, 0.5, 0.76, 1];
      const cols = ['#9ad8f4', '#6fc0ee', '#4da2e4', '#3790dc', '#4da2e4', '#6fc0ee', '#9ad8f4'];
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
          _tmpCol.setStyle(cols[band]);
          const r = _tmpCol.r, g = _tmpCol.g, bl = _tmpCol.b;
          const quad = [
            ax0, WATER_Y, ay0, ax1, WATER_Y, ay1, bx0, WATER_Y, by0,
            bx0, WATER_Y, by0, ax1, WATER_Y, ay1, bx1, WATER_Y, by1
          ];
          for (let v = 0; v < 6; v++) {
            positions.push(quad[v * 3], quad[v * 3 + 1], quad[v * 3 + 2]);
            colors.push(r, g, bl);
          }
        }
      }
    }
    // Silverwater lake ellipse disc: six concentric colour bands for the
    // animated ripple shader to shimmer across.
    const lake = RS.LAKE;
    if (lake) {
      const segs = 56;
      const rings = [0, 0.32, 0.55, 0.76, 0.92, 1.0];
      const ringCols = ['#3188d8', '#449ae4', '#58adec', '#74c0f2', '#9ad6fa'];
      for (let r = 0; r < rings.length - 1; r++) {
        const r0 = rings[r], r1 = rings[r + 1];
        _tmpCol.setStyle(ringCols[r]);
        const cr = _tmpCol.r, cg = _tmpCol.g, cb = _tmpCol.b;
        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * TAU, a1 = ((s + 1) / segs) * TAU;
          const x0 = lake.x + Math.cos(a0) * lake.rx * r0, y0 = lake.y + Math.sin(a0) * lake.ry * r0;
          const x1 = lake.x + Math.cos(a0) * lake.rx * r1, y1 = lake.y + Math.sin(a0) * lake.ry * r1;
          const x2 = lake.x + Math.cos(a1) * lake.rx * r0, y2 = lake.y + Math.sin(a1) * lake.ry * r0;
          const x3 = lake.x + Math.cos(a1) * lake.rx * r1, y3 = lake.y + Math.sin(a1) * lake.ry * r1;
          // two triangles (fan quad, up-facing winding)
          const quad = [
            x0, WATER_Y, y0, x2, WATER_Y, y2, x1, WATER_Y, y1,
            x1, WATER_Y, y1, x2, WATER_Y, y2, x3, WATER_Y, y3
          ];
          for (let v = 0; v < 6; v++) {
            positions.push(quad[v * 3], quad[v * 3 + 1], quad[v * 3 + 2]);
            colors.push(cr, cg, cb);
          }
        }
      }
    }
    if (!positions.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = makeWaterMat();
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
    const segs = 20;
    const rings = [0, 0.6, 0.9, 1.0];
    const ringCols = ['#c6bfa8', '#b3ac94', '#9a937d'];

    function addFan(cx, cy, rx, rz, rot, lighten) {
      const cs = Math.cos(rot || 0), sn = Math.sin(rot || 0);
      for (let r = 0; r < rings.length - 1; r++) {
        const r0 = rings[r], r1 = rings[r + 1];
        _tmpCol.setStyle(ringCols[r]);
        const cr = _tmpCol.r * lighten, cg = _tmpCol.g * lighten, cb = _tmpCol.b * lighten;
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
          for (let v = 0; v < 6; v++) {
            positions.push(quad[v * 3], quad[v * 3 + 1], quad[v * 3 + 2]);
            colors.push(cr, cg, cb);
          }
        }
      }
    }

    for (let i = 0; i < patches.length; i++) {
      const e = patches[i];
      if (e.kind === 'bridge') continue;
      const lighten = 0.94 + 0.1 * hash(Math.floor(e.x), Math.floor(e.y), 91);
      addFan(e.x, e.y, e.rx, e.ry, e.rot || 0, lighten);
    }
    if (!positions.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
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
    const segs = 18;
    const rings = [0, 0.6, 1.0];
    const ringCols = ['#8a7048', '#7d643e', '#5d4a2b'];
    for (let i = 0; i < pools.length; i++) {
      const p = pools[i];
      const cs = Math.cos(p.rot || 0), sn = Math.sin(p.rot || 0);
      for (let r = 0; r < rings.length - 1; r++) {
        const r0 = rings[r], r1 = rings[r + 1];
        _tmpCol.setStyle(ringCols[r]);
        const cr = _tmpCol.r, cg = _tmpCol.g, cb = _tmpCol.b;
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
          for (let v = 0; v < 6; v++) {
            positions.push(quad[v * 3], quad[v * 3 + 1], quad[v * 3 + 2]);
            colors.push(cr, cg, cb);
          }
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);
  }

  // ---- bridge deck --------------------------------------------------------
  function buildBridgeMesh(scene3d) {
    if (!BRIDGE) return;
    const h = _bridgeH !== null ? _bridgeH : (computeBase(BRIDGE.x, BRIDGE.y) + 6);
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(BRIDGE.length, 10, BRIDGE.width), '#b6af98', 0, -5, 0));
    parts.push(part(new THREE.BoxGeometry(BRIDGE.length - 20, 2, BRIDGE.width - 18), '#c9c2ab', 0, 1, 0));
    const geo = mergeParts(parts);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(BRIDGE.x, h, BRIDGE.y);
    mesh.rotation.y = -BRIDGE.angle;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);
  }

  // ---- dungeon floor ------------------------------------------------------
  function buildDungeonGround(world, scene3d) {
    const FLOOR_X0 = 190, FLOOR_Y0 = 360, FLOOR_X1 = 2210, FLOOR_Y1 = 1470;
    const positions = [];
    const colors = [];
    function addQuad(x0, y0, x1, y1, yy, colHex) {
      _tmpCol.setStyle(colHex);
      const r = _tmpCol.r, g = _tmpCol.g, b = _tmpCol.b;
      const quad = [x0, yy, y0, x0, yy, y1, x1, yy, y0, x1, yy, y0, x0, yy, y1, x1, yy, y1];
      for (let i = 0; i < 6; i++) {
        positions.push(quad[i * 3], quad[i * 3 + 1], quad[i * 3 + 2]);
        colors.push(r, g, b);
      }
    }
    // Void surround.
    addQuad(0, 0, world.w, world.h, -6, '#15130f');
    // Carved chamber floor (tiled stone blocks for an OSRS flagstone feel).
    const kind = world.kind || 'cave';
    const pal = kind === 'mine' ? ['#8c7a5e', '#948267', '#847255']
      : (kind === 'crypt' ? ['#8b89a2', '#9492ab', '#85839a']
        : ['#88958a', '#919d90', '#7e8b80']);
    const tile = 130;
    for (let ty = FLOOR_Y0; ty < FLOOR_Y1; ty += tile) {
      for (let tx = FLOOR_X0; tx < FLOOR_X1; tx += tile) {
        const x1 = Math.min(FLOOR_X1, tx + tile), y1 = Math.min(FLOOR_Y1, ty + tile);
        const idx = Math.floor(hash(tx, ty, 9) * pal.length) % pal.length;
        addQuad(tx, ty, x1, y1, 0, pal[idx]);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    scene3d.worldGroup.add(mesh);
    scene3d._worldMeshes.push(mesh);
  }

  // =============================================== prop geometry builders
  const GEO = {};

  // ---- trees ------------------------------------------------------------
  function buildPine(variant) {
    const parts = [];
    if (variant === 'pine') {
      // Trunk with flared root collar and root buttresses.
      parts.push(taperCyl(10, 15, 250, 7, '#7c5532', 0, 0, 0));
      parts.push(part(new THREE.CylinderGeometry(14, 19, 50, 7, 1), '#6b4628', 0, 25, 0));
      parts.push(taperCyl(3, 8, 46, 5, '#6b4628', 10, 0, 5, 0.55, 0, -0.75));
      parts.push(taperCyl(3, 8, 44, 5, '#6b4628', -11, 0, -4, 0, 0, 0.7));
      parts.push(taperCyl(2, 6, 36, 5, '#6b4628', -2, 0, 14, -0.8, 0, 0));
      // Bare branch stubs under the canopy.
      parts.push(taperCyl(2, 6, 82, 5, '#745230', -13, 195, 6, 0, 0, 0.85));
      parts.push(taperCyl(2, 6, 74, 5, '#745230', 12, 200, -5, 0.7, 0, -0.8));
      // Four-tier canopy, deep green at the bottom rising to sunlit tips.
      parts.push(part(new THREE.ConeGeometry(96, 195, 8, 1), '#2f8d3e', 3, 302, -4, 0.04, 0.35, -0.03));
      parts.push(part(new THREE.ConeGeometry(83, 180, 8, 1), '#3fa04c', -5, 396, 6, -0.03, 1.3, 0.04));
      parts.push(part(new THREE.ConeGeometry(65, 165, 8, 1), '#53b55a', 4, 486, 0, 0.03, 2.1, -0.03));
      parts.push(part(new THREE.ConeGeometry(43, 140, 7, 1), '#6ec867', 0, 558, 0, 0, 0.7, 0));
      // Small drooping side skirts give the pine a fuller silhouette.
      parts.push(part(new THREE.ConeGeometry(34, 90, 6, 1), '#349442', -74, 290, 10, 0, 0, 0.7));
      parts.push(part(new THREE.ConeGeometry(32, 86, 6, 1), '#3ea14d', 76, 296, -12, 0, 0, -0.7));
      return setFlex(mergeParts(parts), 230, 630, 15);
    }
    // pine-2: tall, slim, cool teal needles.
    parts.push(taperCyl(7, 12, 300, 6, '#6d4a2c', 0, 0, 0));
    parts.push(part(new THREE.CylinderGeometry(11, 16, 42, 6, 1), '#5c3d24', 0, 21, 0));
    parts.push(taperCyl(3, 7, 42, 5, '#5c3d24', 9, 0, 4, 0.6, 0, -0.7));
    parts.push(taperCyl(3, 7, 40, 5, '#5c3d24', -9, 0, -4, 0, 0, 0.7));
    parts.push(taperCyl(2, 5, 64, 5, '#64452a', 4, 232, 0, 0, 0, 0.6));
    parts.push(part(new THREE.ConeGeometry(74, 190, 7, 1), '#2d8a6a', 2, 360, -3, 0.03, 0.2, -0.02));
    parts.push(part(new THREE.ConeGeometry(62, 175, 7, 1), '#3ba079', -4, 458, 4, -0.03, 1.1, 0.03));
    parts.push(part(new THREE.ConeGeometry(47, 160, 7, 1), '#50b58a', 4, 548, 0, 0.03, 2.0, -0.03));
    parts.push(part(new THREE.ConeGeometry(32, 130, 6, 1), '#67c59f', 0, 630, 0));
    parts.push(part(new THREE.ConeGeometry(28, 86, 6, 1), '#37a17b', 56, 305, -8, 0, 0, -0.65));
    parts.push(part(new THREE.ConeGeometry(26, 82, 6, 1), '#44ab86', -58, 310, 6, 0, 0, 0.65));
    return setFlex(mergeParts(parts), 270, 700, 16);
  }

  function buildOak() {
    const parts = [];
    // Thick trunk, flared root collar and spreading root buttresses.
    parts.push(taperCyl(15, 24, 235, 7, '#7c5733', 0, 0, 0));
    parts.push(part(new THREE.CylinderGeometry(22, 29, 46, 7, 1), '#6a4829', 0, 23, 0));
    parts.push(taperCyl(5, 11, 56, 5, '#6a4829', 15, 0, 7, 0.5, 0, -0.8));
    parts.push(taperCyl(5, 11, 52, 5, '#6a4829', -17, 0, -6, 0, 0, 0.8));
    parts.push(taperCyl(4, 9, 44, 5, '#6a4829', 1, 0, 19, -0.9, 0, 0));
    // Spreading limbs that carry the broad crown.
    parts.push(taperCyl(8, 14, 165, 6, '#734e2c', -7, 192, 4, 0, 0, 0.72));
    parts.push(taperCyl(8, 14, 155, 6, '#734e2c', 8, 198, -4, 0.55, 0, -0.8));
    parts.push(taperCyl(6, 11, 140, 6, '#80602f', 2, 228, 10, -0.55, 0.4, 0));
    // Broad, rounded crown: clustered low-poly foliage lobes, bright sunlit tops.
    parts.push(part(new THREE.IcosahedronGeometry(118, 0), '#3f9e3b', 0, 370, 0, 0.4, 0.8, 0.1, 1.12, 0.92, 1.12));
    parts.push(part(new THREE.IcosahedronGeometry(92, 0), '#4aa844', -128, 325, 26, 0.3, 1.6, 0.3, 1.05, 0.9, 1.05));
    parts.push(part(new THREE.IcosahedronGeometry(90, 0), '#58b44d', 134, 338, -28, 0.4, 2.4, 0.2, 1.02, 0.9, 1.02));
    parts.push(part(new THREE.IcosahedronGeometry(84, 0), '#6ac258', 14, 472, 12, 0.6, 1.2, 0.2, 1.0, 0.92, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(74, 0), '#5cb04b', -52, 478, -18, 0.2, 2.0, 0.4, 1.0, 0.88, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(70, 0), '#76cc62', 58, 486, 34, 0.5, 0.5, 0.1, 0.95, 0.9, 0.95));
    parts.push(part(new THREE.IcosahedronGeometry(72, 0), '#4a9f3f', -112, 415, -46, 0.4, 1.9, 0.5, 1.0, 0.9, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(68, 0), '#59b24b', 118, 422, 42, 0.7, 1.1, 0.2, 1.0, 0.9, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(74, 0), '#418f39', 0, 310, 70, 0.3, 2.6, 0.2, 1.05, 0.88, 1.05));
    return setFlex(mergeParts(parts), 240, 556, 11);
  }

  function buildDeadTree() {
    const parts = [];
    // Gnarled pale swamp trunk with a knotted base and twisted upper stem.
    parts.push(taperCyl(9, 22, 250, 6, '#b2a48c', 0, 0, 0, 0.06, 0, 0.05));
    parts.push(part(new THREE.DodecahedronGeometry(25, 0), '#9d9079', -4, 12, 3, 0.4, 0.8, 0.3, 1.12, 0.82, 1.12));
    parts.push(taperCyl(4, 10, 62, 5, '#a79a82', 14, 0, 5, 0.55, 0, -0.9));
    parts.push(taperCyl(4, 10, 56, 5, '#a79a82', -16, 0, -4, 0, 0, 0.85));
    parts.push(taperCyl(3, 8, 48, 5, '#9a8d78', 1, 0, 17, -1.0, 0, 0));
    parts.push(taperCyl(5, 10, 160, 6, '#aba08a', 7, 225, 2, 0.1, 0.5, -0.28));
    // Bare angular limbs reaching out in every direction.
    parts.push(taperCyl(3, 9, 160, 5, '#9f9380', -8, 235, 0, 0, 0, 0.9));
    parts.push(taperCyl(2, 6, 110, 5, '#b1a58d', -70, 300, 0, 0.3, 0, 1.35));
    parts.push(taperCyl(3, 9, 165, 5, '#9f9380', 10, 250, 6, 0.72, 0, -0.86));
    parts.push(taperCyl(2, 6, 105, 5, '#b1a58d', 72, 330, 22, 0.2, 0, -1.35));
    parts.push(taperCyl(3, 8, 130, 5, '#9a8e7a', 0, 270, -10, -0.85, 0, 0.2));
    parts.push(taperCyl(2, 6, 96, 5, '#b5a891', 0, 350, -76, -0.9, 0, -0.2));
    parts.push(taperCyl(2, 7, 120, 5, '#a79b84', -6, 285, 8, 0.5, 0.3, 0.75));
    parts.push(taperCyl(2, 6, 82, 5, '#9c907b', -8, 355, 12, 0.2, 0, -0.55));
    parts.push(taperCyl(2, 5, 58, 5, '#b9ac95', 2, 372, 2, 0, 0, 0.3));
    // Moss, lichen and a ragged crown remnant clinging to the limbs.
    parts.push(part(new THREE.IcosahedronGeometry(22, 0), '#6d7c3a', -20, 360, -8, 0.3, 0.5, 0.2, 1.0, 0.8, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(16, 0), '#7a893f', 54, 352, 28, 0.5, 1.2, 0.2, 1.0, 0.7, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(14, 0), '#5d6d32', 1, 130, 6, 0.2, 0.8, 0.3, 0.8, 1.3, 0.8));
    return setFlex(mergeParts(parts), 160, 440, 9);
  }

  function buildGiantDeadTree() {
    const parts = [];
    // Massive twisted trunk with a hollow scar and flared roots.
    parts.push(taperCyl(25, 62, 370, 7, '#bcae96', 0, 0, 0, 0.05, 0, 0.04));
    parts.push(part(new THREE.CylinderGeometry(58, 74, 76, 7, 1), '#a99b84', 0, 38, 0));
    parts.push(taperCyl(11, 28, 135, 5, '#a2947e', 28, 0, 13, 0.6, 0, -1.05));
    parts.push(taperCyl(11, 28, 135, 5, '#a2947e', -30, 0, -10, 0, 0, 1.05));
    parts.push(taperCyl(9, 24, 120, 5, '#9c8e79', 3, 0, 42, -1.05, 0, 0));
    parts.push(taperCyl(8, 22, 115, 5, '#b0a28b', -9, 0, -34, 0.9, 0, 0.4));
    parts.push(part(new THREE.DodecahedronGeometry(30, 0), '#6b5e4a', 16, 230, 8, 0.3, 0.8, 0.2, 1.1, 0.85, 0.9));
    // Giant limbs sweeping outward and upward.
    parts.push(taperCyl(9, 26, 240, 6, '#b0a28b', -26, 300, 0, 0, 0, 0.72));
    parts.push(taperCyl(5, 14, 100, 5, '#bfb29b', -184, 460, 8, 0.1, 0, 1.25));
    parts.push(taperCyl(9, 26, 230, 6, '#b0a28b', 30, 315, -10, 0.5, 0, -0.72));
    parts.push(taperCyl(5, 14, 95, 5, '#bfb29b', 182, 470, -55, 0.2, 0, -1.25));
    parts.push(taperCyl(8, 22, 240, 6, '#a89a84', 6, 330, -8, -0.75, 0.3, 0.15));
    parts.push(taperCyl(4, 12, 130, 5, '#b7aa94', 18, 480, -150, -0.9, 0, -0.2));
    parts.push(taperCyl(8, 20, 225, 6, '#a89a84', -8, 310, 12, 0.62, 0.2, 0.35));
    parts.push(taperCyl(4, 12, 130, 5, '#b7aa94', -55, 470, 86, 0.8, 0, 0.3));
    // Top crown spires.
    parts.push(taperCyl(6, 15, 150, 5, '#b9ac96', 2, 355, 4, 0, 0, 0.12));
    parts.push(taperCyl(4, 9, 95, 5, '#c6b9a2', 4, 480, 2, 0, 0, 0.4));
    // Moss tufts and hanging moss strands.
    parts.push(part(new THREE.IcosahedronGeometry(36, 0), '#6f803c', -195, 510, 8, 0.3, 0.6, 0.2, 1.0, 0.8, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(30, 0), '#7c8d42', 215, 515, -55, 0.4, 1.4, 0.3, 1.0, 0.75, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(24, 0), '#5f7032', 5, 555, 0, 0.2, 0.9, 0.2, 0.9, 1.0, 0.9));
    parts.push(part(new THREE.IcosahedronGeometry(20, 0), '#76863e', -10, 180, 8, 0.3, 0.5, 0.2, 0.8, 1.4, 0.8));
    parts.push(part(new THREE.ConeGeometry(6, 70, 4, 1), '#5c6c30', -155, 425, 10, Math.PI, 0, 0.1));
    parts.push(part(new THREE.ConeGeometry(5, 62, 4, 1), '#677634', 160, 430, -38, Math.PI, 0, 0));
    parts.push(part(new THREE.ConeGeometry(5, 58, 4, 1), '#5a6a2e', 0, 425, -92, Math.PI, 0, 0));
    return setFlex(mergeParts(parts), 220, 600, 9);
  }

  // ---- rocks and cliffs --------------------------------------------------
  function buildBoulder() {
    const parts = [];
    parts.push(part(new THREE.DodecahedronGeometry(100, 0), '#9aa396', 0, 60, 0, 0.18, 0.8, 0.12, 1.18, 0.82, 1.08));
    parts.push(part(new THREE.DodecahedronGeometry(64, 0), '#828d82', -92, 44, 26, 0.4, 1.4, 0.3, 1.0, 0.8, 0.95));
    parts.push(part(new THREE.DodecahedronGeometry(50, 0), '#6d8160', 86, 40, -22, 0.5, 2.1, 0.2));
    parts.push(part(new THREE.IcosahedronGeometry(46, 0), '#b5bfb2', 14, 96, -26, 0.3, 0.7, 0.4, 1.0, 0.72, 1.0));
    // Moss caps and lichen patches.
    parts.push(part(new THREE.IcosahedronGeometry(60, 0), '#5f8f45', -18, 96, 6, 0.25, 0.4, 0.1, 1.1, 0.35, 0.95));
    parts.push(part(new THREE.IcosahedronGeometry(38, 0), '#6fa054', 72, 82, 18, 0.35, 1.4, 0.2, 0.95, 0.4, 0.9));
    parts.push(part(new THREE.IcosahedronGeometry(30, 0), '#518a3f', -76, 84, -36, 0.3, 0.9, 0.3, 1.0, 0.42, 0.9));
    // Small grass tufts sprouting from the moss.
    parts.push(part(new THREE.ConeGeometry(6, 30, 4, 1), '#78c25c', 30, 130, 8, 0.2, 0, 0.2));
    parts.push(part(new THREE.ConeGeometry(5, 26, 4, 1), '#88cf68', -8, 128, 30, 0.1, 0, -0.3));
    parts.push(part(new THREE.ConeGeometry(5, 24, 4, 1), '#70ba58', 40, 110, -20, 0, 0, 0.3));
    // Boulders are built slightly oversized and scaled down by the prop
    // scale (0.2–0.4), so this lands them at a chunky knee-to-waist height.
    const geo = mergeParts(parts);
    geo.scale(1.4, 1.4, 1.4);
    geo.computeBoundingSphere();
    return geo;
  }

  function buildCliffOutcrop() {
    const parts = [];
    // Broad base buttresses of mossy highland rock. The base block sinks below
    // the anchor so the outcrop stays planted on rolling highland slopes.
    parts.push(part(new THREE.BoxGeometry(250, 140, 200), '#878a80', 0, 30, 0, 0.03, 0.22, 0.02));
    parts.push(part(new THREE.DodecahedronGeometry(122, 0), '#989c92', 0, 96, 0, 0.12, 0.4, 0.08, 1.0, 1.15, 0.95));
    parts.push(part(new THREE.DodecahedronGeometry(92, 0), '#7d8279', -98, 84, 28, 0.25, 0.9, 0.15, 1.0, 1.18, 0.95));
    parts.push(part(new THREE.DodecahedronGeometry(80, 0), '#727972', 98, 76, -30, 0.2, 1.5, 0.1, 1.0, 1.2, 0.9));
    // Upper rock ledge and secondary pillar.
    parts.push(part(new THREE.BoxGeometry(176, 60, 134), '#a6ab9f', -12, 176, 6, 0.03, 0.5, -0.02));
    parts.push(part(new THREE.DodecahedronGeometry(68, 0), '#b1b6aa', -12, 228, 0, 0.1, 0.7, 0.05, 1.05, 0.8, 0.95));
    parts.push(part(new THREE.BoxGeometry(102, 48, 88), '#959b90', 86, 154, -24, -0.04, 1.1, 0.04));
    parts.push(part(new THREE.DodecahedronGeometry(46, 0), '#c4c9bd', 84, 192, -24, 0.2, 0.3, 0.1, 1.0, 0.7, 1.0));
    // Mossy caps and lichen patches on the ledges.
    parts.push(part(new THREE.IcosahedronGeometry(72, 0), '#5d8f48', -8, 198, 0, 0.15, 0.5, 0.1, 1.15, 0.32, 0.95));
    parts.push(part(new THREE.IcosahedronGeometry(42, 0), '#6fa454', 86, 198, -24, 0.2, 1.2, 0.1, 1.0, 0.36, 0.9));
    parts.push(part(new THREE.IcosahedronGeometry(38, 0), '#4f8040', -76, 132, 34, 0.3, 0.8, 0.2, 1.0, 0.45, 0.9));
    parts.push(part(new THREE.IcosahedronGeometry(30, 0), '#72a155', 26, 150, -42, 0.25, 1.6, 0.15, 1.0, 0.4, 0.85));
    // Exposed ore veins: glowing rune crystals in amber, gold and sky-blue.
    parts.push(part(new THREE.OctahedronGeometry(24, 0), '#ffd968', -52, 140, 52, 0.3, 0.6, 0.2));
    parts.push(part(new THREE.OctahedronGeometry(18, 0), '#ffb54c', -30, 164, 64, 0.4, 1.1, 0.3));
    parts.push(part(new THREE.OctahedronGeometry(16, 0), '#ffe9a0', 24, 116, 70, 0.2, 0.8, 0.4));
    parts.push(part(new THREE.OctahedronGeometry(20, 0), '#8fe6ff', 74, 140, 52, 0.3, 0.3, 0.2));
    parts.push(part(new THREE.OctahedronGeometry(14, 0), '#c9f4ff', 48, 164, 44, 0.5, 1.4, 0.1));
    parts.push(part(new THREE.OctahedronGeometry(18, 0), '#ffd166', -86, 172, -12, 0.2, 0.9, 0.3));
    parts.push(part(new THREE.OctahedronGeometry(14, 0), '#ffe27a', 30, 240, 30, 0.3, 0.2, 0.4));
    parts.push(part(new THREE.OctahedronGeometry(12, 0), '#ffcf5c', -44, 248, -8, 0.4, 1.0, 0.3));
    // Loose rock chips around the base.
    parts.push(part(new THREE.DodecahedronGeometry(24, 0), '#9ea399', 130, 18, 34, 0.3, 1.0, 0.2));
    parts.push(part(new THREE.DodecahedronGeometry(20, 0), '#8b9087', -132, 16, -30, 0.2, 0.6, 0.4));
    parts.push(part(new THREE.DodecahedronGeometry(18, 0), '#b5bab0', 36, 14, 82, 0.4, 1.4, 0.1));
    return mergeParts(parts);
  }

  // ---- undergrowth geometry builders -------------------------------------
  const VEG_GEO = {};

  function buildGrassTuft() {
    const parts = [];
    const blades = [
      [-8, -4, 0.35, 0.0, 30, '#4f9a44'],
      [0, 2, 0.05, 0.15, 38, '#62b04c'],
      [9, -2, -0.4, 0.0, 32, '#58a648'],
      [-4, 8, 0.7, 0.0, 27, '#48903f'],
      [5, 7, -0.75, 0.0, 25, '#6bb752'],
      [1, -8, 0.1, 0.8, 29, '#5aa84a'],
      [-11, 3, 0.55, 0.2, 22, '#43883b'],
      [11, 2, -0.6, 0.3, 23, '#4d9641']
    ];
    for (let i = 0; i < blades.length; i++) {
      const b = blades[i];
      const g = new THREE.ConeGeometry(3.6, b[4], 3, 1);
      g.translate(0, b[4] / 2, 0);
      parts.push(part(g, b[5], b[0], 0, b[1], b[2], b[3], 0, 1, 1, 0.62));
    }
    parts.push(part(new THREE.CylinderGeometry(10, 13, 5, 6, 1), '#3c7437', 0, 2, 0));
    return setFlex(mergeParts(parts), 4, 38, 4.5);
  }

  function buildGrassClump() {
    const parts = [];
    const blades = [
      [-11, -5, 0.5, 0.0, 50, '#4b9540'],
      [-2, -1, 0.12, 0.2, 62, '#63b24d'],
      [8, -6, -0.48, 0.0, 54, '#57a547'],
      [15, 1, -0.72, 0.0, 44, '#6bb952'],
      [-8, 7, 0.76, 0.0, 47, '#46903d'],
      [6, 9, -0.86, 0.0, 42, '#5eb04c'],
      [1, -10, 0.08, 0.9, 56, '#5aa84a'],
      [-16, 4, 0.6, 0.25, 38, '#408839'],
      [14, 6, -0.7, 0.3, 40, '#4d9641'],
      [2, 4, 0.25, -0.15, 58, '#6fc458'],
      [-5, -8, -0.3, 0.35, 46, '#539d45'],
      [4, 11, 0.42, 0.4, 36, '#6bb852']
    ];
    for (let i = 0; i < blades.length; i++) {
      const b = blades[i];
      const g = new THREE.ConeGeometry(4.2, b[4], 3, 1);
      g.translate(0, b[4] / 2, 0);
      parts.push(part(g, b[5], b[0], 0, b[1], b[2], b[3], 0, 1, 1, 0.6));
    }
    parts.push(part(new THREE.CylinderGeometry(14, 18, 6, 6, 1), '#38703a', 0, 3, 0));
    return setFlex(mergeParts(parts), 6, 62, 5.5);
  }

  function buildFern() {
    const parts = [];
    // Low dark centre and arching fronds radiating in a fan.
    parts.push(part(new THREE.CylinderGeometry(8, 12, 9, 6, 1), '#2f6b35', 0, 4, 0));
    const fronds = [
      [0.0, 1.10, 0.95, '#3f8f3e'],
      [0.78, 1.05, 1.10, '#4ba246'],
      [1.58, 1.18, 0.92, '#5bb550'],
      [2.36, 1.00, 1.06, '#6cc45c'],
      [3.14, 1.12, 1.02, '#4a9640'],
      [3.92, 1.04, 0.90, '#58ad4b'],
      [4.71, 1.16, 1.08, '#4f9f44'],
      [5.50, 1.08, 0.94, '#62b554']
    ];
    for (let i = 0; i < fronds.length; i++) {
      const f = fronds[i];
      const g = new THREE.ConeGeometry(10, 50, 4, 2);
      g.translate(0, 25, 0);
      parts.push(part(g, f[3], 0, 7, 0, f[1], f[0], 0, 1, f[2], 0.42));
    }
    return setFlex(mergeParts(parts), 8, 56, 5.0);
  }

  function buildBush() {
    const parts = [];
    parts.push(part(new THREE.IcosahedronGeometry(31, 0), '#398a37', 0, 27, 0, 0.2, 0.5, 0.1, 1.08, 0.92, 1.08));
    parts.push(part(new THREE.IcosahedronGeometry(24, 0), '#47a042', -25, 27, 12, 0.3, 1.4, 0.2, 1.0, 0.9, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(23, 0), '#57b24c', 26, 26, -12, 0.4, 2.1, 0.3, 1.0, 0.9, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(20, 0), '#69c05a', 2, 47, 4, 0.3, 1.0, 0.2, 1.0, 0.9, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(18, 0), '#44a040', -12, 45, -12, 0.4, 2.5, 0.1, 1.0, 0.9, 1.0));
    return setFlex(mergeParts(parts), 10, 64, 2.8);
  }

  function buildFloweringBush() {
    const parts = [];
    parts.push(part(new THREE.IcosahedronGeometry(29, 0), '#3c8e39', 0, 26, 0, 0.2, 0.5, 0.1, 1.06, 0.9, 1.06));
    parts.push(part(new THREE.IcosahedronGeometry(23, 0), '#4ca246', -24, 26, 11, 0.3, 1.4, 0.2, 1.0, 0.9, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(22, 0), '#5bb550', 25, 25, -11, 0.4, 2.1, 0.3, 1.0, 0.9, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(19, 0), '#70c862', 2, 45, 4, 0.3, 1.0, 0.2, 1.0, 0.9, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(17, 0), '#489d41', -12, 44, -12, 0.4, 2.5, 0.1, 1.0, 0.9, 1.0));
    const blossoms = [
      [-25, 44, 16, 6.5, '#fff3c2'], [18, 52, 10, 6.0, '#ffd9e6'],
      [0, 56, -8, 5.5, '#fff7d8'], [-10, 38, -24, 5.5, '#ffc7da'],
      [34, 40, 16, 5.0, '#ffe6a3'], [12, 38, 32, 5.0, '#ffe0f0'],
      [-34, 30, -6, 5.0, '#fff0b0'], [30, 28, -24, 4.5, '#ffd1e3']
    ];
    for (let i = 0; i < blossoms.length; i++) {
      const b = blossoms[i];
      parts.push(part(new THREE.OctahedronGeometry(b[3], 0), b[4], b[0], b[1], b[2], 0.2, 0.4, 0.1));
    }
    return setFlex(mergeParts(parts), 10, 62, 2.6);
  }

  function addFlowerParts(parts, x, z, h, color, core) {
    const g = new THREE.CylinderGeometry(0.9, 1.8, h, 4, 1, true);
    g.translate(0, h / 2, 0);
    parts.push(part(g, '#4d8e3e', x, 0, z));
    parts.push(part(new THREE.OctahedronGeometry(6.0, 0), color, x, h + 1.5, z, 0, 0.4, 0, 1, 0.72, 1));
    parts.push(part(new THREE.OctahedronGeometry(2.4, 0), core, x, h + 3.6, z, 0, 0.4, 0, 1, 0.8, 1));
  }

  function buildFlowerSprig() {
    const parts = [];
    addFlowerParts(parts, -4, -2, 24, '#fff6d8', '#ffd166');
    addFlowerParts(parts, 6, 4, 30, '#ffe066', '#fff2b0');
    addFlowerParts(parts, -9, 7, 20, '#ff9cc8', '#fff6d8');
    parts.push(part(new THREE.ConeGeometry(5, 18, 3, 1), '#4a923f', 0, 9, 0, 0.3, 0, 0.3));
    return setFlex(mergeParts(parts), 6, 40, 3.2);
  }

  function buildFlowerPatch() {
    const parts = [];
    addFlowerParts(parts, -11, -5, 28, '#fff6d8', '#ffd166');
    addFlowerParts(parts, 0, 3, 38, '#ffe066', '#fff2b0');
    addFlowerParts(parts, 12, -4, 32, '#ff9cc8', '#fff6d8');
    addFlowerParts(parts, -4, 9, 24, '#c59bff', '#ffe066');
    addFlowerParts(parts, 9, 10, 26, '#9bd6ff', '#fff2b0');
    addFlowerParts(parts, -15, 5, 20, '#ffd0e8', '#fff6d8');
    parts.push(part(new THREE.ConeGeometry(7, 20, 4, 1), '#4d9442', -2, 10, 0, 0.4, 0, -0.35));
    return setFlex(mergeParts(parts), 8, 50, 3.5);
  }

  function buildMushroom() {
    const parts = [];
    const shrooms = [
      [-9, 2, 20, 12, 10, '#d9a65e'],
      [6, -5, 26, 13, 11, '#d98a4a'],
      [1, 8, 16, 10, 8, '#e6c68c']
    ];
    for (let i = 0; i < shrooms.length; i++) {
      const s = shrooms[i];
      const stemG = new THREE.CylinderGeometry(2.6, 3.6, s[2], 4, 1, true);
      stemG.translate(0, s[2] / 2, 0);
      parts.push(part(stemG, '#f0e6c4', s[0], 0, s[1]));
      parts.push(part(new THREE.ConeGeometry(s[3], s[4] * 1.25, 6, 1), s[5], s[0], s[2] + s[4] * 0.35, s[1], 0, 0, 0, 1, 0.82, 1));
      parts.push(part(new THREE.IcosahedronGeometry(s[3] * 0.34, 0), '#fff3d0', s[0] - s[3] * 0.3, s[2] + s[4] * 0.62, s[1] + s[3] * 0.3));
    }
    parts.push(part(new THREE.IcosahedronGeometry(10, 0), '#4f8a3a', 0, 3, 0, 0.2, 0.5, 0.1, 1.4, 0.35, 1.4));
    return setFlex(mergeParts(parts), 4, 36, 2.0);
  }

  function buildReed() {
    const parts = [];
    const stalks = [
      [-8, 0, 0.10, 0.04, 82, '#5c8a3e'],
      [4, 3, -0.09, 0.07, 96, '#6e9a48'],
      [11, -3, 0.15, -0.05, 76, '#4f7c35'],
      [-2, -8, -0.07, 0.12, 88, '#639144'],
      [7, 9, 0.05, -0.10, 72, '#578438'],
      [0, 2, 0.0, 0.0, 100, '#74a04e']
    ];
    for (let i = 0; i < stalks.length; i++) {
      const s = stalks[i];
      const len = s[4];
      const g = new THREE.CylinderGeometry(1.1, 2.1, len, 4, 1, true);
      g.translate(0, len / 2, 0);
      parts.push(part(g, s[5], s[0], 0, s[1], s[2], 0, s[3]));
      // Tilted stalk tip for the cattail head.
      const rx = s[2], rz = s[3];
      const tipX = s[0] - len * Math.sin(rz) * Math.cos(rx);
      const tipY = len * Math.cos(rz) * Math.cos(rx);
      const tipZ = s[1] + len * Math.cos(rz) * Math.sin(rx);
      parts.push(taperCyl(2.6, 3.4, 15, 4, '#8a6338', tipX, tipY - 9, tipZ, rx, 0, rz));
    }
    // Broad swamp leaves arching out from the root.
    parts.push(part(new THREE.ConeGeometry(9, 46, 4, 1), '#56813a', 0, 23, 0, 1.15, 0.4, 0));
    parts.push(part(new THREE.ConeGeometry(8, 42, 4, 1), '#678f40', 0, 21, 0, 0.6, 2.6, 0));
    parts.push(part(new THREE.ConeGeometry(7, 38, 4, 1), '#4a7432', 0, 19, 0, -1.1, 1.7, 0));
    return setFlex(mergeParts(parts), 8, 96, 5.5);
  }

  function buildPebble() {
    const parts = [];
    parts.push(part(new THREE.DodecahedronGeometry(12, 0), '#a7ada0', 0, 8, 0, 0.2, 0.6, 0.1, 1.15, 0.7, 1.0));
    parts.push(part(new THREE.DodecahedronGeometry(8, 0), '#8f968c', 13, 6, 6, 0.3, 1.4, 0.2, 1.0, 0.75, 1.0));
    parts.push(part(new THREE.DodecahedronGeometry(7, 0), '#c1c7bb', -9, 5, -7, 0.4, 2.2, 0.3));
    return mergeParts(parts);
  }

  function buildShoreRock() {
    const parts = [];
    parts.push(part(new THREE.DodecahedronGeometry(32, 0), '#a8b2b0', 0, 22, 0, 0.15, 0.6, 0.1, 1.25, 0.72, 1.05));
    parts.push(part(new THREE.DodecahedronGeometry(22, 0), '#8e9b9b', -30, 16, 18, 0.3, 1.4, 0.2, 1.0, 0.7, 0.95));
    parts.push(part(new THREE.IcosahedronGeometry(18, 0), '#cbd3cd', 24, 28, -14, 0.3, 0.8, 0.2, 1.0, 0.62, 0.95));
    parts.push(part(new THREE.IcosahedronGeometry(14, 0), '#7c8c88', 6, 8, 30, 0.2, 1.8, 0.3, 1.0, 0.5, 1.0));
    return mergeParts(parts);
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

  function buildWallLong() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(512, 310, 90), '#a49e8b', 0, 155, 0));
    parts.push(part(new THREE.BoxGeometry(512, 12, 92), '#8c8675', 0, 95, 0));
    parts.push(part(new THREE.BoxGeometry(512, 46, 104), '#beb8a2', 0, 333, 0));
    parts.push(part(new THREE.BoxGeometry(140, 44, 104), '#c8c1ab', -170, 378, 0));
    parts.push(part(new THREE.BoxGeometry(140, 44, 104), '#c8c1ab', 170, 378, 0));
    parts.push(part(new THREE.BoxGeometry(150, 14, 100), '#7d955a', -150, 360, 0));
    parts.push(part(new THREE.BoxGeometry(70, 60, 92), '#8f8a79', 250, 240, 0));
    parts.push(part(new THREE.BoxGeometry(90, 30, 96), '#7a8f56', 90, 372, 0));
    return mergeParts(parts);
  }

  function buildWallLow() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(448, 330, 80), '#9d9784', 0, 165, 0));
    parts.push(part(new THREE.BoxGeometry(448, 10, 82), '#857f6e', 0, 90, 0));
    parts.push(part(new THREE.BoxGeometry(448, 46, 92), '#b8b29c', 0, 353, 0));
    parts.push(part(new THREE.BoxGeometry(120, 14, 90), '#7d955a', 130, 372, 0));
    parts.push(part(new THREE.BoxGeometry(70, 44, 86), '#a39d8a', -150, 330, 0));
    return mergeParts(parts);
  }

  function buildWallCorner() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(398, 310, 90), '#a49e8b', 0, 155, 90));
    parts.push(part(new THREE.BoxGeometry(90, 310, 398), '#a49e8b', -155, 155, -44));
    parts.push(part(new THREE.BoxGeometry(398, 46, 104), '#beb8a2', 0, 333, 90));
    parts.push(part(new THREE.BoxGeometry(104, 46, 398), '#beb8a2', -155, 333, -44));
    parts.push(part(new THREE.BoxGeometry(104, 44, 104), '#c8c1ab', -155, 378, 90));
    parts.push(part(new THREE.BoxGeometry(60, 40, 104), '#c8c1ab', 170, 378, 90));
    parts.push(part(new THREE.BoxGeometry(104, 40, 60), '#c8c1ab', -155, 378, -230));
    parts.push(part(new THREE.BoxGeometry(130, 12, 96), '#7d955a', 80, 360, 90));
    return mergeParts(parts);
  }

  function buildPillarTall() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(100, 46, 100), '#8f8875', 0, 23, 0));
    parts.push(part(new THREE.CylinderGeometry(23, 27, 340, 6, 1), '#c2bba5', 0, 220, 0));
    parts.push(part(new THREE.BoxGeometry(98, 40, 98), '#d2cbb5', 0, 410, 0));
    parts.push(part(new THREE.BoxGeometry(60, 12, 100), '#8a8f70', 0, 392, 0));
    return mergeParts(parts);
  }

  function buildPillarShort() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(140, 44, 140), '#8f8875', 0, 22, 0));
    parts.push(part(new THREE.CylinderGeometry(30, 34, 230, 6, 1), '#b6af99', 0, 159, 0));
    parts.push(part(new THREE.BoxGeometry(100, 36, 100), '#a8a18d', 0, 292, 0, 0.16, 0, 0.06));
    parts.push(part(new THREE.BoxGeometry(70, 14, 100), '#8f8875', 0, 274, 0));
    return mergeParts(parts);
  }

  function buildCampfire() {
    const parts = [];
    const stoneCols = ['#9a9381', '#7f7868', '#a8a08d', '#867f6e'];
    for (let k = 0; k < 8; k++) {
      const a = k * TAU / 8;
      const sx = Math.cos(a) * 88, sz = Math.sin(a) * 88;
      parts.push(part(new THREE.DodecahedronGeometry(21, 0), stoneCols[k % 4], sx, 15, sz, 0.3, a, 0.2));
    }
    parts.push(part(new THREE.CylinderGeometry(8, 8, 150, 5, 1), '#7a4e28', 0, 24, 0, 0, 0, Math.PI / 2));
    parts.push(part(new THREE.CylinderGeometry(7, 7, 130, 5, 1), '#8a5a30', 10, 30, 18, 0, 0.4, Math.PI / 2));
    parts.push(part(new THREE.CylinderGeometry(7, 7, 130, 5, 1), '#6b4322', -10, 30, -18, 0, -0.4, Math.PI / 2));
    parts.push(part(new THREE.DodecahedronGeometry(30, 0), '#5c4a2c', 0, 12, 0, 0.2, 0.5, 0.1));
    return mergeParts(parts);
  }

  function buildBrazier() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(24, 32, 70, 6, 1), '#9a917d', 0, 35, 0));
    parts.push(part(new THREE.CylinderGeometry(52, 38, 40, 8, 1), '#7d7462', 0, 90, 0));
    parts.push(part(new THREE.CylinderGeometry(56, 56, 14, 8, 1), '#978c72', 0, 118, 0));
    parts.push(part(new THREE.CylinderGeometry(44, 44, 8, 8, 1), '#ff923a', 0, 126, 0));
    parts.push(part(new THREE.BoxGeometry(90, 8, 14), '#5e5647', 0, 132, 0, 0.2, 0.6, 0));
    return mergeParts(parts);
  }

  function buildGenericProp() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(16, 22, 70, 6, 1), '#8f8672', 0, 35, 0));
    parts.push(part(new THREE.ConeGeometry(30, 60, 6, 1), '#6f8f5a', 0, 90, 0));
    return mergeParts(parts);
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
    GEO['props/campfire-stone-ring'] = buildCampfire();
    GEO['props/brazier'] = buildBrazier();
    // Canopy descriptors (local geometry units) used by the occlusion fade:
    // centre height of the crown and its approximate radius.
    GEO['props/tree-pine'].userData.canopy = { y: 418, r: 128 };
    GEO['props/tree-pine-2'].userData.canopy = { y: 478, r: 110 };
    GEO['props/tree-oak'].userData.canopy = { y: 420, r: 172 };
    GEO['props/tree-dead'].userData.canopy = { y: 300, r: 150 };
    GEO['props/tree-dead-giant'].userData.canopy = { y: 390, r: 280 };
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

    // Riverbank reeds and occasional shore rocks hugging the creek waterline.
    if (river && river.points && river.points.length >= 2) {
      const ribbonHalf = 158;
      const rngR = U.mulberry32((world.seed ^ 0x3c6ef372) >>> 0);
      for (let k = 0; k < river.points.length - 1; k++) {
        const a = river.points[k], b = river.points[k + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const n = Math.max(1, Math.ceil(len / 100));
        const nx = -dy / len, ny = dx / len;
        for (let j = 0; j < n; j++) {
          const t = (j + rngR() * 0.8) / n;
          const sx = a[0] + dx * t, sy = a[1] + dy * t;
          for (let side = -1; side <= 1; side += 2) {
            if (rngR() > 0.72) continue;
            const off = ribbonHalf + 14 + rngR() * 44;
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
            if (rngR() < 0.26) {
              const rx2 = px + nx * 24 * side + (rngR() - 0.5) * 26;
              const rz2 = py + ny * 24 * side + (rngR() - 0.5) * 26;
              if (rx2 > 120 && rz2 > 120 && rx2 < W - 120 && rz2 < H - 120 &&
                  !world.isBlocked(rx2, rz2, 12) && !(pathNear && pathNear(rx2, rz2, 32))) {
                addVeg('shoreRock', rx2, rz2, 0.65 + rngR() * 0.55, tint, rngR);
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

    // Turn the per-chunk buckets into instanced meshes.
    if (!scene3d._vegMeshes) scene3d._vegMeshes = [];
    scene3d._vegMeshes.length = 0;
    let swayMat = scene3d._swayMat;
    let propMat = scene3d._propMat;
    if (!swayMat) scene3d._swayMat = swayMat = makeSwayMat(false);
    if (!propMat) scene3d._propMat = propMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const ck in buckets) {
      const bk = buckets[ck];
      for (const type in bk) {
        const list = bk[type];
        if (!list || !list.length) continue;
        const geo = VEG_GEO[type];
        if (!geo) continue;
        const mat = (type === 'pebble' || type === 'shoreRock') ? propMat : swayMat;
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

  // =============================================== enemy geometry builders
  const ENEMY_INFO = {
    skeleton:       { h: 112, hover: 0,  cap: 400 },
    zombie:         { h: 108, hover: 0,  cap: 400 },
    goblin:         { h: 92,  hover: 0,  cap: 400 },
    spider:         { h: 58,  hover: 0,  cap: 300 },
    raider:         { h: 116, hover: 0,  cap: 300 },
    wraith:         { h: 134, hover: 22, cap: 300 },
    cultist:        { h: 118, hover: 0,  cap: 300 },
    golem:          { h: 168, hover: 0,  cap: 300 },
    lich:           { h: 152, hover: 16, cap: 100 },
    goblin_warlord: { h: 205, hover: 0,  cap: 24 },
    elder_treant:   { h: 280, hover: 0,  cap: 24 },
    wolf_matriarch: { h: 130, hover: 0,  cap: 24 }
  };
  const ENEMY_GEO = {};

  function buildEnemyGeo(kind) {
    const parts = [];
    if (kind === 'skeleton') {
      parts.push(part(new THREE.BoxGeometry(11, 42, 11), '#cfc8b4', -9, 21, 0));
      parts.push(part(new THREE.BoxGeometry(11, 42, 11), '#cfc8b4', 9, 21, 0));
      parts.push(part(new THREE.CylinderGeometry(14, 19, 46, 6, 1), '#e6e0cd', 0, 66, 0));
      parts.push(part(new THREE.BoxGeometry(4, 40, 20), '#c9c1ab', 0, 68, 0));
      parts.push(part(new THREE.SphereGeometry(13, 8, 6), '#f1ead8', 0, 98, 0));
      parts.push(part(new THREE.BoxGeometry(4, 4, 6), '#2f291d', 12, 100, 4));
      parts.push(part(new THREE.BoxGeometry(4, 4, 6), '#2f291d', 12, 100, -4));
      parts.push(part(new THREE.BoxGeometry(8, 38, 8), '#d8d1bd', 0, 72, 20, 0, 0, 0.35));
      parts.push(part(new THREE.BoxGeometry(8, 38, 8), '#d8d1bd', 0, 72, -20, 0, 0, -0.35));
      parts.push(part(new THREE.BoxGeometry(44, 6, 8), '#b9b3a4', 34, 80, 22, 0, 0, -0.25));
      parts.push(part(new THREE.BoxGeometry(4, 16, 4), '#8f856a', 20, 70, 22));
    } else if (kind === 'zombie') {
      parts.push(part(new THREE.BoxGeometry(12, 40, 12), '#5e5a52', -10, 20, 0));
      parts.push(part(new THREE.BoxGeometry(12, 40, 12), '#5e5a52', 10, 20, 0));
      parts.push(part(new THREE.CylinderGeometry(15, 20, 44, 6, 1), '#6d6a5e', 0, 62, 0));
      parts.push(part(new THREE.BoxGeometry(18, 8, 26), '#3f5a44', 0, 72, 0));
      parts.push(part(new THREE.SphereGeometry(13, 8, 6), '#7fa75b', 0, 96, 0));
      parts.push(part(new THREE.BoxGeometry(34, 8, 8), '#8fae66', 24, 72, 19, 0, 0, 0.1));
      parts.push(part(new THREE.BoxGeometry(34, 8, 8), '#8fae66', 24, 72, -19, 0, 0, 0.1));
      parts.push(part(new THREE.BoxGeometry(5, 4, 5), '#2f3a1e', 12, 97, 5));
      parts.push(part(new THREE.BoxGeometry(5, 4, 5), '#2f3a1e', 12, 97, -5));
    } else if (kind === 'goblin') {
      parts.push(part(new THREE.BoxGeometry(9, 28, 9), '#5e3f1e', -8, 14, 0));
      parts.push(part(new THREE.BoxGeometry(9, 28, 9), '#5e3f1e', 8, 14, 0));
      parts.push(part(new THREE.CylinderGeometry(13, 17, 34, 6, 1), '#5fb04a', 0, 42, 0));
      parts.push(part(new THREE.SphereGeometry(15, 8, 6), '#67b852', 0, 74, 0));
      parts.push(part(new THREE.ConeGeometry(6, 18, 4, 1), '#4a9a3a', 0, 86, 8, 0.6, 0, 0));
      parts.push(part(new THREE.ConeGeometry(6, 18, 4, 1), '#4a9a3a', 0, 86, -8, -0.6, 0, 0));
      parts.push(part(new THREE.BoxGeometry(4, 4, 4), '#ffdf6a', 13, 76, 5));
      parts.push(part(new THREE.BoxGeometry(4, 4, 4), '#ffdf6a', 13, 76, -5));
      parts.push(part(new THREE.BoxGeometry(8, 30, 8), '#5fb04a', 0, 46, 16, 0, 0, 0.5));
      parts.push(part(new THREE.BoxGeometry(8, 30, 8), '#5fb04a', 0, 46, -16, 0, 0, -0.5));
      parts.push(part(new THREE.BoxGeometry(38, 5, 5), '#8a6a3a', 24, 50, 18, 0, 0, -0.3));
      parts.push(part(new THREE.BoxGeometry(10, 14, 10), '#7a6a4a', 40, 46, 18, 0.3, 0, 0.2));
    } else if (kind === 'spider') {
      parts.push(part(new THREE.IcosahedronGeometry(20, 0), '#3b3a4f', 0, 26, 0, 0, 0, 0, 1.2, 0.75, 1.0));
      parts.push(part(new THREE.IcosahedronGeometry(14, 0), '#5c5a7a', 20, 30, 0, 0, 0, 0, 0.9, 0.7, 0.9));
      parts.push(part(new THREE.SphereGeometry(5, 6, 5), '#ffdf6a', 30, 33, 6));
      parts.push(part(new THREE.SphereGeometry(5, 6, 5), '#ffdf6a', 30, 33, -6));
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU + 0.35;
        const cx = Math.cos(a) * 38, cz = Math.sin(a) * 38;
        parts.push(part(new THREE.BoxGeometry(78, 5, 6), k % 2 ? '#4f4a62' : '#3b3a4f', cx, 22, cz, 0.2, -a, 0, 1, 1, 1));
      }
      parts.push(part(new THREE.ConeGeometry(5, 16, 4, 1), '#2b2a3a', 34, 20, 4, 1.2, 0, 0));
      parts.push(part(new THREE.ConeGeometry(5, 16, 4, 1), '#2b2a3a', 34, 20, -4, 1.2, 0, 0));
    } else if (kind === 'raider') {
      parts.push(part(new THREE.BoxGeometry(11, 40, 11), '#4f3d27', -9, 20, 0));
      parts.push(part(new THREE.BoxGeometry(11, 40, 11), '#4f3d27', 9, 20, 0));
      parts.push(part(new THREE.CylinderGeometry(15, 20, 48, 6, 1), '#7a5a3a', 0, 64, 0));
      parts.push(part(new THREE.BoxGeometry(20, 10, 28), '#c04a3a', 2, 80, 0));
      parts.push(part(new THREE.SphereGeometry(13, 8, 6), '#d9b08a', 0, 102, 0));
      parts.push(part(new THREE.ConeGeometry(16, 26, 6, 1), '#5f4a34', -3, 114, 0, 0.1, 0, 0));
      parts.push(part(new THREE.BoxGeometry(8, 36, 8), '#7a5a3a', 0, 72, 19, 0, 0, 0.4));
      parts.push(part(new THREE.BoxGeometry(8, 36, 8), '#7a5a3a', 0, 72, -19, 0, 0, -0.4));
      parts.push(part(new THREE.BoxGeometry(46, 5, 5), '#8a6a3a', 34, 74, 20, 0, 0, -0.2));
      parts.push(part(new THREE.ConeGeometry(5, 14, 4, 1), '#b8c0c8', 57, 76, 20, 0, 0, Math.PI / 2));
    } else if (kind === 'wraith') {
      parts.push(part(new THREE.ConeGeometry(30, 100, 6, 1), '#4a4ac8', 0, 50, 0));
      parts.push(part(new THREE.ConeGeometry(20, 80, 5, 1), '#6a6ae0', 0, 70, 0));
      parts.push(part(new THREE.SphereGeometry(15, 8, 6), '#2b2b6a', 0, 104, 0));
      parts.push(part(new THREE.ConeGeometry(22, 26, 6, 1), '#3a3a90', -2, 122, 0, 0.2, 0, 0));
      parts.push(part(new THREE.SphereGeometry(4, 5, 4), '#bfe8ff', 12, 104, 5));
      parts.push(part(new THREE.SphereGeometry(4, 5, 4), '#bfe8ff', 12, 104, -5));
      parts.push(part(new THREE.ConeGeometry(8, 46, 4, 1), '#8a8ae8', 24, 86, 16, 0.5, 0, 0.4));
      parts.push(part(new THREE.ConeGeometry(8, 46, 4, 1), '#8a8ae8', 24, 86, -16, -0.5, 0, -0.4));
    } else if (kind === 'cultist') {
      parts.push(part(new THREE.ConeGeometry(30, 96, 7, 1), '#a03038', 0, 48, 0));
      parts.push(part(new THREE.CylinderGeometry(16, 24, 40, 7, 1), '#7a2428', 0, 76, 0));
      parts.push(part(new THREE.SphereGeometry(13, 8, 6), '#e2c4a0', 0, 100, 0));
      parts.push(part(new THREE.ConeGeometry(19, 30, 6, 1), '#5a1c22', -1, 116, 0, 0.1, 0, 0));
      parts.push(part(new THREE.BoxGeometry(8, 34, 8), '#a03038', 0, 72, 20, 0, 0, 0.5));
      parts.push(part(new THREE.BoxGeometry(8, 34, 8), '#a03038', 0, 72, -20, 0, 0, -0.5));
      parts.push(part(new THREE.BoxGeometry(6, 90, 6), '#d9b45a', 22, 54, 20, 0, 0, 0.15));
      parts.push(part(new THREE.OctahedronGeometry(9, 0), '#ffdf6a', 30, 104, 20));
    } else if (kind === 'golem') {
      parts.push(part(new THREE.BoxGeometry(30, 42, 30), '#6f6a5c', -20, 22, 0));
      parts.push(part(new THREE.BoxGeometry(30, 42, 30), '#6f6a5c', 20, 22, 0));
      parts.push(part(new THREE.BoxGeometry(74, 90, 62), '#8f8a78', 0, 88, 0));
      parts.push(part(new THREE.BoxGeometry(26, 80, 26), '#8a8574', 0, 84, 44, 0, 0, 0));
      parts.push(part(new THREE.BoxGeometry(26, 80, 26), '#8a8574', 0, 84, -44, 0, 0, 0));
      parts.push(part(new THREE.BoxGeometry(34, 28, 30), '#7c7766', 0, 150, 0));
      parts.push(part(new THREE.BoxGeometry(10, 10, 4), '#ffcf40', 16, 152, 16));
      parts.push(part(new THREE.BoxGeometry(10, 10, 4), '#ffcf40', 16, 152, -16));
      parts.push(part(new THREE.BoxGeometry(44, 20, 12), '#6f8f5a', -10, 120, 20, 0.2, 0, 0.1));
      parts.push(part(new THREE.BoxGeometry(36, 16, 12), '#5f7a4a', 16, 70, -20, 0.3, 0, 0.2));
    } else if (kind === 'lich') {
      parts.push(part(new THREE.ConeGeometry(27, 104, 6, 1), '#3a3555', 0, 52, 0));
      parts.push(part(new THREE.CylinderGeometry(17, 24, 36, 6, 1), '#2c2848', 0, 82, 0));
      parts.push(part(new THREE.SphereGeometry(13, 8, 6), '#e8e2d2', 0, 122, 0));
      parts.push(part(new THREE.CylinderGeometry(15, 16, 7, 6, 1), '#e8b84a', 0, 137, 0));
      for (let k = 0; k < 4; k++) {
        parts.push(part(new THREE.ConeGeometry(4, 13, 4, 1), '#ffe27a', Math.cos(k * Math.PI / 2) * 11, 144, Math.sin(k * Math.PI / 2) * 11));
      }
      parts.push(part(new THREE.BoxGeometry(7, 112, 7), '#8a6a3a', 24, 56, 20, 0, 0, 0.12));
      parts.push(part(new THREE.OctahedronGeometry(11, 0), '#c9a4ff', 26, 124, 20));
      parts.push(part(new THREE.BoxGeometry(4, 4, 4), '#9ae8ff', 12, 124, 5));
      parts.push(part(new THREE.BoxGeometry(4, 4, 4), '#9ae8ff', 12, 124, -5));
    } else if (kind === 'goblin_warlord') {
      parts.push(part(new THREE.BoxGeometry(18, 60, 18), '#3f5f2a', -16, 30, 0));
      parts.push(part(new THREE.BoxGeometry(18, 60, 18), '#3f5f2a', 16, 30, 0));
      parts.push(part(new THREE.CylinderGeometry(28, 40, 84, 6, 1), '#3f9a3a', 0, 88, 0));
      parts.push(part(new THREE.BoxGeometry(36, 24, 50), '#2f6a2f', 0, 108, 0));
      parts.push(part(new THREE.SphereGeometry(24, 8, 6), '#4aa544', 0, 150, 0));
      parts.push(part(new THREE.ConeGeometry(8, 30, 4, 1), '#2f7a2f', -12, 172, 0, 0, 0, 0.35));
      parts.push(part(new THREE.ConeGeometry(8, 30, 4, 1), '#2f7a2f', 12, 172, 0, 0, 0, -0.35));
      parts.push(part(new THREE.BoxGeometry(8, 8, 8), '#ffe27a', 20, 152, 8));
      parts.push(part(new THREE.BoxGeometry(8, 8, 8), '#ffe27a', 20, 152, -8));
      parts.push(part(new THREE.BoxGeometry(18, 80, 18), '#4aa544', 0, 104, 40, 0, 0, 0.4));
      parts.push(part(new THREE.BoxGeometry(18, 80, 18), '#4aa544', 0, 104, -40, 0, 0, -0.4));
      parts.push(part(new THREE.BoxGeometry(88, 14, 12), '#5e5a52', 56, 126, 40, 0, 0, -0.2));
      parts.push(part(new THREE.BoxGeometry(42, 28, 8), '#8f8a78', 84, 132, 40, 0, 0, -0.2));
    } else if (kind === 'elder_treant') {
      parts.push(part(new THREE.CylinderGeometry(26, 38, 150, 6, 1), '#6b4a28', 0, 75, 0));
      parts.push(part(new THREE.IcosahedronGeometry(72, 0), '#2f8f4a', 0, 220, 0, 0.2, 0.5, 0.1, 1.0, 0.9, 1.0));
      parts.push(part(new THREE.IcosahedronGeometry(56, 0), '#3fa05a', -70, 195, 20, 0.3, 1.0, 0.2));
      parts.push(part(new THREE.IcosahedronGeometry(56, 0), '#3fa05a', 70, 205, -20, 0.4, 2.0, 0.3));
      parts.push(part(new THREE.IcosahedronGeometry(46, 0), '#4fb06a', 10, 270, 10, 0.5, 1.4, 0.2));
      parts.push(part(new THREE.ConeGeometry(18, 120, 5, 1), '#6b4a28', 0, 130, 0, 0, 0, 1.0));
      parts.push(part(new THREE.ConeGeometry(18, 120, 5, 1), '#6b4a28', 0, 130, 0, 0, 0, -1.0));
      parts.push(part(new THREE.BoxGeometry(10, 10, 6), '#ffe27a', 24, 92, 14));
      parts.push(part(new THREE.BoxGeometry(10, 10, 6), '#ffe27a', 24, 92, -14));
    } else if (kind === 'wolf_matriarch') {
      parts.push(part(new THREE.BoxGeometry(95, 50, 62), '#7f8798', 0, 72, 0, 0, 0, 0));
      parts.push(part(new THREE.BoxGeometry(44, 36, 40), '#8f97a8', 62, 92, 0, 0, 0, 0));
      parts.push(part(new THREE.BoxGeometry(26, 18, 24), '#b8c0cc', 88, 84, 0));
      parts.push(part(new THREE.ConeGeometry(12, 20, 4, 1), '#5f6778', 54, 116, 12, 0, 0, 0.1));
      parts.push(part(new THREE.ConeGeometry(12, 20, 4, 1), '#5f6778', 54, 116, -12, 0, 0, -0.1));
      parts.push(part(new THREE.BoxGeometry(18, 40, 14), '#6f7788', 30, 24, 22));
      parts.push(part(new THREE.BoxGeometry(18, 40, 14), '#6f7788', 30, 24, -22));
      parts.push(part(new THREE.BoxGeometry(18, 40, 14), '#6f7788', -30, 24, 22));
      parts.push(part(new THREE.BoxGeometry(18, 40, 14), '#6f7788', -30, 24, -22));
      parts.push(part(new THREE.ConeGeometry(14, 70, 4, 1), '#9aa2b2', -64, 80, 0, 0.5, 0, 0));
      parts.push(part(new THREE.BoxGeometry(4, 4, 4), '#ffdf6a', 86, 96, 8));
      parts.push(part(new THREE.BoxGeometry(4, 4, 4), '#ffdf6a', 86, 96, -8));
    } else {
      parts.push(part(new THREE.CylinderGeometry(16, 22, 70, 6, 1), '#8a7a6a', 0, 35, 0));
      parts.push(part(new THREE.SphereGeometry(14, 8, 6), '#c9b48a', 0, 88, 0));
    }
    return mergeParts(parts);
  }

  function initEnemyGeos() {
    if (ENEMY_GEO._inited) return;
    ENEMY_GEO._inited = true;
    for (const k in ENEMY_INFO) ENEMY_GEO[k] = buildEnemyGeo(k);
  }

  // ================================================= player model
  function buildPlayerGeo() {
    const parts = [];
    parts.push(part(new THREE.ConeGeometry(36, 84, 7, 1), '#3860cc', 0, 42, 0));
    parts.push(part(new THREE.CylinderGeometry(33, 34, 9, 7, 1), '#e8b84a', 0, 72, 0));
    parts.push(part(new THREE.CylinderGeometry(18, 25, 34, 7, 1), '#4a75da', 0, 94, 0));
    parts.push(part(new THREE.CylinderGeometry(7, 7, 30, 5, 1), '#4a75da', 0, 94, 23, 0, 0, 0.45));
    parts.push(part(new THREE.CylinderGeometry(7, 7, 30, 5, 1), '#4a75da', 0, 94, -23, 0, 0, -0.45));
    parts.push(part(new THREE.SphereGeometry(12, 8, 6), '#f3cfa6', 0, 122, 0));
    parts.push(part(new THREE.CylinderGeometry(24, 26, 5, 7, 1), '#3359b8', 0, 132, 0));
    parts.push(part(new THREE.ConeGeometry(20, 36, 7, 1), '#2a4fa8', 0, 150, 0));
    parts.push(part(new THREE.CylinderGeometry(3.5, 4.5, 120, 6, 1), '#8a6a3a', 20, 60, -14, 0, 0, -0.12));
    parts.push(part(new THREE.SphereGeometry(9, 8, 6), '#ffe27a', 14, 123, -14));
    parts.push(part(new THREE.CylinderGeometry(30, 32, 3, 7, 1), '#2b49a0', 0, 82, 0));
    return mergeParts(parts);
  }

  // ================================================= container / node geos
  const CON_GEO = {};
  const NODE_GEO = {};

  function buildChestClosed() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(64, 38, 44), '#8a5a2e', 0, 19, 0));
    parts.push(part(new THREE.BoxGeometry(66, 15, 46), '#936234', 0, 45, 0));
    parts.push(part(new THREE.BoxGeometry(62, 5, 44), '#c9a455', 0, 40, 0));
    parts.push(part(new THREE.BoxGeometry(14, 16, 4), '#e6c66e', 0, 31, 23));
    parts.push(part(new THREE.BoxGeometry(5, 36, 3), '#4d3b25', -20, 19, 23));
    parts.push(part(new THREE.BoxGeometry(5, 36, 3), '#4d3b25', 20, 19, 23));
    parts.push(part(new THREE.BoxGeometry(5, 36, 3), '#4d3b25', -20, 19, -23));
    parts.push(part(new THREE.BoxGeometry(5, 36, 3), '#4d3b25', 20, 19, -23));
    parts.push(part(new THREE.BoxGeometry(14, 4, 46), '#c9a455', 0, 54, 0));
    return mergeParts(parts);
  }

  function buildChestOpen() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(64, 38, 44), '#8a5a2e', 0, 19, 0));
    parts.push(part(new THREE.BoxGeometry(5, 36, 3), '#4d3b25', -20, 19, 23));
    parts.push(part(new THREE.BoxGeometry(5, 36, 3), '#4d3b25', 20, 19, 23));
    parts.push(part(new THREE.BoxGeometry(58, 4, 38), '#3b2a16', 0, 39, 0));
    parts.push(part(new THREE.BoxGeometry(28, 3, 22), '#ffd88a', 0, 41, 0));
    parts.push(part(new THREE.BoxGeometry(14, 16, 4), '#e6c66e', 0, 31, 23));
    parts.push(part(new THREE.BoxGeometry(66, 15, 46), '#936234', 0, 59.85, -13.07, -0.85, 0, 0));
    parts.push(part(new THREE.BoxGeometry(62, 4, 40), '#c9a455', 0, 54.6, -17.7, -0.85, 0, 0));
    return mergeParts(parts);
  }

  function buildBarrelGeo() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(22, 22, 50, 8, 1), '#8a5a30', 0, 25, 0));
    parts.push(part(new THREE.CylinderGeometry(23.5, 23.5, 6, 8, 1), '#4f3d27', 0, 12, 0));
    parts.push(part(new THREE.CylinderGeometry(23.5, 23.5, 6, 8, 1), '#4f3d27', 0, 38, 0));
    parts.push(part(new THREE.CylinderGeometry(21, 21, 4, 8, 1), '#a97744', 0, 51, 0));
    parts.push(part(new THREE.CylinderGeometry(23, 23, 4, 8, 1), '#6a4c2c', 0, 49, 0));
    return mergeParts(parts);
  }

  function buildCrateBoxGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(56, 48, 52), '#8f6034', 0, 24, 0));
    parts.push(part(new THREE.BoxGeometry(58, 6, 54), '#b07c46', 0, 30, 0));
    parts.push(part(new THREE.BoxGeometry(58, 6, 54), '#6f4a26', 0, 10, 0));
    parts.push(part(new THREE.BoxGeometry(60, 5, 56), '#a5773f', 0, 50, 0));
    parts.push(part(new THREE.BoxGeometry(6, 46, 6), '#c89a5e', 20, 24, 26, 0, 0, 0.65));
    return mergeParts(parts);
  }

  function buildDropGeo() {
    const parts = [];
    parts.push(part(new THREE.SphereGeometry(20, 8, 6), '#9a6c3d', 0, 18, 0, 0, 0, 0, 1.1, 0.85, 1.1));
    parts.push(part(new THREE.SphereGeometry(10, 7, 5), '#b0844a', 16, 30, 12));
    parts.push(part(new THREE.CylinderGeometry(12, 12, 4, 8, 1), '#ffd76a', -4, 32, 0));
    parts.push(part(new THREE.CylinderGeometry(7, 7, 3, 8, 1), '#ffe89a', 8, 36, -8));
    parts.push(part(new THREE.BoxGeometry(8, 6, 4), '#e0b85a', 4, 26, 14, 0.4, 0.6, 0.2));
    return mergeParts(parts);
  }

  function buildKeyCacheGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(40, 26, 28), '#c9a238', 0, 13, 0));
    parts.push(part(new THREE.BoxGeometry(42, 12, 30), '#e8c65a', 0, 32, 0));
    parts.push(part(new THREE.BoxGeometry(10, 12, 4), '#fff0a0', 0, 26, 15));
    parts.push(part(new THREE.CylinderGeometry(6, 6, 3, 8, 1), '#fff4b0', 0, 46, 0));
    parts.push(part(new THREE.ConeGeometry(5, 8, 4, 1), '#fff4b0', 0, 52, 0));
    return mergeParts(parts);
  }

  function buildJournalGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(46, 28, 36), '#6f4e2e', 0, 14, 0));
    parts.push(part(new THREE.BoxGeometry(44, 10, 34), '#d8b978', 0, 36, 0, 0, 0, 0));
    parts.push(part(new THREE.BoxGeometry(40, 4, 30), '#f6e3b0', 0, 43, 0));
    parts.push(part(new THREE.BoxGeometry(30, 2, 20), '#8f6a3a', 4, 45.5, 0));
    return mergeParts(parts);
  }

  function buildPortalGeo() {
    const parts = [];
    parts.push(part(new THREE.TorusGeometry(40, 6, 5, 10, Math.PI), '#b6b09a', 0, 55, 0));
    parts.push(part(new THREE.BoxGeometry(12, 55, 12), '#a09a87', -40, 27.5, 0));
    parts.push(part(new THREE.BoxGeometry(12, 55, 12), '#a09a87', 40, 27.5, 0));
    parts.push(part(new THREE.BoxGeometry(20, 12, 20), '#8f8875', -40, 6, 0));
    parts.push(part(new THREE.BoxGeometry(20, 12, 20), '#8f8875', 40, 6, 0));
    parts.push(part(new THREE.BoxGeometry(30, 8, 8), '#c9c2ab', 0, 97, 0));
    return mergeParts(parts);
  }

  function buildOreNodeGeo() {
    const parts = [];
    parts.push(part(new THREE.IcosahedronGeometry(38, 0), '#7f8780', -14, 38, 6, 0.3, 0.5, 0.2, 1.0, 0.9, 1.0));
    parts.push(part(new THREE.IcosahedronGeometry(30, 0), '#9aa29c', 26, 30, -14, 0.4, 1.2, 0.3));
    parts.push(part(new THREE.IcosahedronGeometry(22, 0), '#6f7570', 4, 44, 24, 0.2, 0.9, 0.4));
    parts.push(part(new THREE.OctahedronGeometry(13, 0), '#ffd166', 2, 54, 0));
    parts.push(part(new THREE.OctahedronGeometry(10, 0), '#ffb066', -22, 46, 16));
    parts.push(part(new THREE.OctahedronGeometry(10, 0), '#ffe066', 24, 52, -8));
    return mergeParts(parts);
  }

  function buildScrapNodeGeo() {
    const parts = [];
    parts.push(part(new THREE.BoxGeometry(48, 12, 34), '#7a6a55', 0, 10, 0));
    parts.push(part(new THREE.BoxGeometry(10, 34, 10), '#9aa4ae', -12, 34, 6, 0.2, 0, 0.5));
    parts.push(part(new THREE.BoxGeometry(10, 34, 10), '#8a8f88', 10, 32, -4, 0, 0, -0.45));
    parts.push(part(new THREE.BoxGeometry(40, 8, 8), '#a9c8ff', 4, 44, 10, 0, 0, 0.9));
    parts.push(part(new THREE.BoxGeometry(30, 6, 8), '#c9b48a', 0, 20, -12, 0.4, 0.5, 0.3));
    parts.push(part(new THREE.OctahedronGeometry(8, 0), '#9fd0ff', 20, 54, -10));
    return mergeParts(parts);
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
    return mergeParts(parts);
  }

  function buildHerbNodeGeo() {
    const parts = [];
    parts.push(part(new THREE.IcosahedronGeometry(24, 0), '#4f9e45', -12, 24, 0, 0.3, 0.5, 0.2));
    parts.push(part(new THREE.IcosahedronGeometry(20, 0), '#5fb04a', 16, 22, 8, 0.4, 1.4, 0.3));
    parts.push(part(new THREE.IcosahedronGeometry(16, 0), '#3f8a3c', 0, 34, -10, 0.2, 0.8, 0.4));
    parts.push(part(new THREE.SphereGeometry(6, 6, 5), '#ff8ab0', -16, 38, 8));
    parts.push(part(new THREE.SphereGeometry(5, 6, 5), '#ffe27a', 8, 44, -4));
    parts.push(part(new THREE.SphereGeometry(5, 6, 5), '#d8b0ff', 20, 34, 12));
    return mergeParts(parts);
  }

  function buildFishNodeGeo() {
    const parts = [];
    parts.push(part(new THREE.CylinderGeometry(4, 6, 44, 6, 1), '#7b5a36', -18, 22, 0));
    parts.push(part(new THREE.CylinderGeometry(24, 24, 3, 8, 1), '#8fdcff', 6, 4, 0, 0, 0, 0, 1, 1, 1));
    parts.push(part(new THREE.SphereGeometry(7, 7, 5), '#ff6a4a', 6, 12, 0));
    parts.push(part(new THREE.SphereGeometry(5, 6, 5), '#ffd166', -10, 34, 10));
    parts.push(part(new THREE.BoxGeometry(14, 4, 4), '#a9c8ff', 12, 30, -6, 0, 0, 0.4));
    return mergeParts(parts);
  }

  function initContainerGeos() {
    if (CON_GEO._inited) return;
    CON_GEO._inited = true;
    CON_GEO.chestClosed = buildChestClosed();
    CON_GEO.chestOpen = buildChestOpen();
    CON_GEO.barrel = buildBarrelGeo();
    CON_GEO.cratebox = buildCrateBoxGeo();
    CON_GEO.drop = buildDropGeo();
    CON_GEO.keycache = buildKeyCacheGeo();
    CON_GEO.journal = buildJournalGeo();
    CON_GEO.portal = buildPortalGeo();
    NODE_GEO.ore = buildOreNodeGeo();
    NODE_GEO.scrap = buildScrapNodeGeo();
    NODE_GEO.wood = buildWoodNodeGeo();
    NODE_GEO.herb = buildHerbNodeGeo();
    NODE_GEO.fish = buildFishNodeGeo();
  }

  function containerTop(con) {
    if (con.portal) return 105 * 1.55;
    switch (con.type) {
      case 'crate': return 54 * 1.8;
      case 'locker': return 58 * 1.9;
      case 'wreck': return 62 * 1.5;
      case 'barrel': return 55 * 1.2;
      case 'cratebox': return 53 * 1.1;
      case 'drop': return 44 * 1.2;
      case 'keycache': return 54 * 0.65;
      case 'journal': return 47 * 0.85;
      default: return 60;
    }
  }

  // ================================================= FX mesh / texture setup
  let glowTex = null;
  let beamTex = null;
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
    s3d.boltMesh = makeInst(new THREE.OctahedronGeometry(1, 0), additiveMat(), 160, 11);

    // zone beam columns
    const beamColGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    beamColGeo.translate(0, 0.5, 0);
    s3d.zbeamMesh = makeInst(beamColGeo, additiveMat({ opacity: 0.5 }), 32, 9);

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
    const padGeo = mergeParts(padParts);
    const lambertVC = new THREE.MeshLambertMaterial({ vertexColors: true });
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
    const crownGeo = mergeParts(crownParts);
    s3d.crownMesh = makeInst(crownGeo, lambertVC, 10, 0);
    s3d.crownMesh.castShadow = false;

    // slash arc
    const arcGeo = new THREE.RingGeometry(0.72, 1.0, 20, 1, -0.6, 1.2);
    arcGeo.rotateX(-Math.PI / 2);
    s3d.arcMesh = makeInst(arcGeo, additiveMat(), 24, 11);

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
  }

  // ================================================= dynamic meshes
  function makeDynMesh(s3d, geo, mat, cap, opts) {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    if (opts && opts.castShadow) m.castShadow = true;
    if (opts && opts.receiveShadow) m.receiveShadow = true;
    s3d.dynGroup.add(m);
    return m;
  }

  function initDynamicMeshes(s3d) {
    const lambertVC = new THREE.MeshLambertMaterial({ vertexColors: true });
    s3d.lambertVC = lambertVC;
    s3d.dyn = {
      chestClosed: makeDynMesh(s3d, CON_GEO.chestClosed, lambertVC, 400, { castShadow: true }),
      chestOpen: makeDynMesh(s3d, CON_GEO.chestOpen, lambertVC, 400, { castShadow: true }),
      barrel: makeDynMesh(s3d, CON_GEO.barrel, lambertVC, 240, { castShadow: true }),
      cratebox: makeDynMesh(s3d, CON_GEO.cratebox, lambertVC, 180, { castShadow: true }),
      drop: makeDynMesh(s3d, CON_GEO.drop, lambertVC, 600, { castShadow: true }),
      keycache: makeDynMesh(s3d, CON_GEO.keycache, lambertVC, 60, { castShadow: true }),
      journal: makeDynMesh(s3d, CON_GEO.journal, lambertVC, 40, { castShadow: true }),
      portal: makeDynMesh(s3d, CON_GEO.portal, lambertVC, 24, { castShadow: true }),
      nodes: {
        ore: makeDynMesh(s3d, NODE_GEO.ore, lambertVC, 140, { castShadow: true }),
        scrap: makeDynMesh(s3d, NODE_GEO.scrap, lambertVC, 140, { castShadow: true }),
        wood: makeDynMesh(s3d, NODE_GEO.wood, lambertVC, 140, { castShadow: true }),
        herb: makeDynMesh(s3d, NODE_GEO.herb, lambertVC, 140, { castShadow: true }),
        fish: makeDynMesh(s3d, NODE_GEO.fish, lambertVC, 140, { castShadow: true })
      }
    };

    // player mesh
    const pGeo = buildPlayerGeo();
    const pMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    s3d.playerMesh = new THREE.Mesh(pGeo, pMat);
    s3d.playerMesh.castShadow = true;
    s3d.playerMesh.receiveShadow = false;
    s3d.playerMesh.visible = false;
    s3d.dynGroup.add(s3d.playerMesh);

    s3d.enemyMeshes = {};
    s3d._projOut = { x: 0, y: 0, ok: false };
    s3d._pOut = { x: 0, y: 0, ok: false, headY: 0, feetY: 0 };
    s3d._eOut = { x: 0, y: 0, ok: false, headY: 0, feetY: 0, w: 44 };
    s3d._cOut = { x: 0, y: 0, ok: false, topY: 0, feetY: 0 };
  }

  function ensureEnemyMesh(s3d, kind) {
    let entry = s3d.enemyMeshes[kind];
    if (entry) return entry;
    const info = ENEMY_INFO[kind] || { cap: 80 };
    const geo = ENEMY_GEO[kind] || ENEMY_GEO.golem;
    const mesh = new THREE.InstancedMesh(geo, s3d.lambertVC, info.cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    s3d.dynGroup.add(mesh);
    entry = { mesh: mesh, cap: info.cap, n: 0, seen: new Uint8Array(info.cap) };
    s3d.enemyMeshes[kind] = entry;
    return entry;
  }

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
    this._metN = 0; this._glintN = 0; this._projN = 0; this._beamN = 0;
    this._flameN = 0; this._segN = 0;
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
      this.canvas = el;
      this._coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      this._dprCap = this._coarse ? 1.5 : 2;
      this.renderer = new THREE.WebGLRenderer({
        canvas: el, antialias: !this._coarse, alpha: false, powerPreference: 'high-performance'
      });
      this.renderer.setClearColor(0x9fd8f5, 1);
      if (THREE.sRGBEncoding !== undefined) this.renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x9fd8f5);
      this.scene.fog = new THREE.Fog(0xd4ebff, 1300, 3300);
      this.camera = new THREE.PerspectiveCamera(FOV, 1, 20, 6000);

      // Bright warm sun + sky/grass hemisphere fill.
      this.hemi = new THREE.HemisphereLight(0xdff2ff, 0x78a85c, 0.66);
      this.scene.add(this.hemi);
      this.dirLight = new THREE.DirectionalLight(0xfff0c6, 0.95);
      this.dirLight.castShadow = true;
      const sh = this.dirLight.shadow;
      const mapSize = this._coarse ? 1024 : 2048;
      sh.mapSize.set(mapSize, mapSize);
      sh.camera.left = -1550;
      sh.camera.right = 1550;
      sh.camera.top = 1550;
      sh.camera.bottom = -1550;
      sh.camera.near = 400;
      sh.camera.far = 3600;
      sh.bias = -0.0008;
      sh.normalBias = 2.0;
      this.scene.add(this.dirLight);
      this.scene.add(this.dirLight.target);

      this.worldGroup = new THREE.Group();
      this.propGroup = new THREE.Group();
      this.dynGroup = new THREE.Group();
      this.fxGroup = new THREE.Group();
      this.scene.add(this.worldGroup);
      this.scene.add(this.propGroup);
      this.scene.add(this.dynGroup);
      this.scene.add(this.fxGroup);

      this._propMat = new THREE.MeshLambertMaterial({ vertexColors: true });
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
    for (let i = 0; i < this._worldMeshes.length; i++) {
      const m = this._worldMeshes[i];
      this.worldGroup.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material && m.material !== this.lambertVC) m.material.dispose();
    }
    this._worldMeshes.length = 0;
    for (let i = 0; i < this._propMeshes.length; i++) {
      const m = this._propMeshes[i];
      this.propGroup.remove(m);
      // Chunk meshes share cached prop geometries and materials: don't dispose.
    }
    this._propMeshes.length = 0;
    for (let i = 0; i < this._vegMeshes.length; i++) {
      this.propGroup.remove(this._vegMeshes[i]);
      // Vegetation shares cached VEG_GEO geometries and materials.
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
    _bridgeH = null;
  };

  Scene3D.prototype.setWorld = function (world) {
    if (!this.ready) return;
    if (this.world === world) return;
    this.clearWorld();
    this.world = world;
    if (!world) return;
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
    }
    this._buildPropChunks(world);
    this._buildFireList(world);
    if (!world.isDungeon) buildVegScatter(world, this);
  };

  Scene3D.prototype._buildPropChunks = function (world) {
    const props = world.props || [];
    this._treeEntries = [];
    this._treeChunks = {};
    this._faded.length = 0;
    if (!props.length) return;
    const chunks = {};
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p || !p.key) continue;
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
        const gkey = (p.key === 'props/tree-dead' && p.giant) ? 'props/tree-dead-giant' : p.key;
        if (!byKey[gkey]) byKey[gkey] = [];
        byKey[gkey].push(p);
      }
      for (const key in byKey) {
        const geo = GEO[key] || GEO['props/tree-pine'];
        const arr = byKey[key];
        const isTree = key.indexOf('tree') !== -1;
        const mat = isTree
          ? (this._swayMat || (this._swayMat = makeSwayMat(false)))
          : (this._propMat || (this._propMat = new THREE.MeshLambertMaterial({ vertexColors: true })));
        const mesh = new THREE.InstancedMesh(geo, mat, arr.length);
        if (isTree) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false; // per-chunk culling via _updateChunkCulling
        const tintCol = new THREE.Color();
        const canopy = geo.userData && geo.userData.canopy ? geo.userData.canopy : null;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const gbs = geo.boundingSphere;
        const gcx = gbs.center.x, gcy = gbs.center.y, gcz = gbs.center.z, gr = gbs.radius;
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (let i = 0; i < arr.length; i++) {
          const p = arr[i];
          const x = p.x, z = p.y;
          const h = this.meshHeightRaw(x, z);
          let ry;
          const isWall = p.ruinWall || (key.indexOf('ruin-wall') !== -1);
          const isPillar = key.indexOf('ruin-pillar') !== -1;
          const isBoulder = key.indexOf('boulder') !== -1;
          if (isWall) ry = -(p.rot || 0) + (p.flip ? Math.PI : 0);
          else if (isPillar) ry = -(p.rot || 0) + hash(Math.floor(x), Math.floor(z), 7) * 0.5 - 0.25;
          else if (isTree) ry = hash(Math.floor(x), Math.floor(z), 3) * TAU;
          else if (isBoulder) ry = hash(Math.floor(x), Math.floor(z), 5) * TAU;
          else ry = -(p.rot || 0);
          const s = p.scale || 1;
          instMat(mesh, i, x, h, z, 0, ry, 0, s, s, s);
          const rw = gr * s;
          const icx = x + gcx * s, icy = h + gcy * s, icz = z + gcz * s;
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
      this._fires.push({
        x: p.x, z: p.y, y: h, scale: s, type: p.fireType,
        ph: (i * 0.77 + 0.3) % TAU,
        base: (isCamp ? 26 : 128) * s,
        glowR: (isCamp ? 155 : 100) * s,
        big: !!p.smokeBig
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

    // Sun follows the camera target so the shadow frustum always covers the view.
    if (this.dirLight) {
      this.dirLight.position.set(cx + 760, groundY + 1500, cy - 420);
      this.dirLight.target.position.set(cx, groundY, cy);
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
    const info = ENEMY_INFO[e.kind] || { h: 110, hover: 0 };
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
    const mesh = this.playerMesh;
    if (!mesh) return;
    if (!player) { mesh.visible = false; return; }
    mesh.visible = true;
    const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(player.x, player.y);
    const moving = Math.hypot(player.vx || 0, player.vy || 0) > 30;
    const bob = moving ? Math.abs(Math.sin(time * 9)) * 4 : 0;
    const dead = !player.alive;
    if (dead) {
      const tilt = Math.min(1.4, (player.deathT || 0) * 2.4);
      mesh.position.set(player.x, h + 4, player.y);
      _quat.setFromAxisAngle(_Y, -(player.angle || 0));
      _quat2.setFromAxisAngle(_X, -tilt);
      _quat.multiply(_quat2);
      mesh.quaternion.copy(_quat);
    } else {
      mesh.position.set(player.x, h + bob, player.y);
      mesh.rotation.set(0, -(player.angle || 0), 0);
    }
  };

  Scene3D.prototype._updateEnemies = function (combat, time) {
    const entries = this.enemyMeshes;
    // Reset counts each frame.
    for (const k in entries) entries[k].n = 0;
    if (!combat) {
      for (const k in entries) {
        entries[k].mesh.count = 0;
        entries[k].mesh.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    const list = combat.enemies || [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.removed || !e.kind) continue;
      const entry = ensureEnemyMesh(this, e.kind);
      if (entry.n >= entry.cap) continue;
      const idx = entry.n++;
      const s = e.scale || 1;
      const info = ENEMY_INFO[e.kind] || { h: 110, hover: 0 };
      const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(e.x, e.y);
      const dead = !e.alive;
      const hover = info.hover || 0;
      if (dead) {
        const tilt = Math.min(1.45, (e.deadT || 0) * 2.6);
        const baseY = h + 8 + tilt * 12;
        // local rotation: lie back, then face
        _eul.set(-tilt, -(e.angle || 0), 0, 'YXZ');
        _quat.setFromEuler(_eul);
        _pos.set(e.x, baseY, e.y);
        _scl.set(s, s, s);
        _mat4.compose(_pos, _quat, _scl);
        entry.mesh.setMatrixAt(idx, _mat4);
      } else {
        const bobY = hover > 0 ? Math.sin(time * 3.4 + (e.phase || 0)) * 6 : 0;
        const stepBob = info.hover === 0 ? Math.abs(Math.sin(time * 8 + (e.phase || 0))) * 2 : 0;
        _eul.set(0, -(e.angle || 0), 0, 'YXZ');
        _quat.setFromEuler(_eul);
        _pos.set(e.x, h + hover * s + bobY + stepBob, e.y);
        _scl.set(s, s, s);
        _mat4.compose(_pos, _quat, _scl);
        entry.mesh.setMatrixAt(idx, _mat4);
      }
      // Rank tint + hit flash.
      let r = 1, g = 1, b = 1;
      if (e.rank === 'elite') { r = 1.16; g = 1.09; b = 0.82; }
      else if (e.rank === 'champion') { r = 1.24; g = 1.1; b = 0.72; }
      else if (e.rank === 'boss') { r = 1.12; g = 0.94; b = 0.72; }
      const flash = e.hitFlash || 0;
      const f = 1 + flash * 0.9;
      setInstColor(entry.mesh, idx, r * f, g * f, b * f);
    }
    for (const k in entries) {
      const entry = entries[k];
      entry.mesh.count = entry.n;
      if (entry.n > 0) {
        entry.mesh.instanceMatrix.needsUpdate = true;
        if (entry.mesh.instanceColor) entry.mesh.instanceColor.needsUpdate = true;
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

  Scene3D.prototype._updateContainers = function (lootSys, time) {
    const dyn = this.dyn;
    if (!dyn) return;
    const cons = lootSys && lootSys.containers ? lootSys.containers : [];
    const nodes = lootSys && lootSys.nodes ? lootSys.nodes : [];

    // Reset counts for container/nodes meshes.
    const counts = {
      chestClosed: 0, chestOpen: 0, barrel: 0, cratebox: 0, drop: 0,
      keycache: 0, journal: 0, portal: 0
    };
    const nodeCounts = { ore: 0, scrap: 0, wood: 0, herb: 0, fish: 0 };

    for (let i = 0; i < cons.length; i++) {
      const con = cons[i];
      if (!con || con.broken) continue;
      if (con.type === 'dungeon' || con.type === 'exit' || con.portal) {
        // portal arch
        const idx = counts.portal;
        if (idx < dyn.portal.instanceMatrix.count) {
          counts.portal++;
          const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(con.x, con.y);
          setInstMat(dyn.portal, idx, con.x, h, con.y, 0, -(con.rot || 0), 0, 1.55, 1.55, 1.55);
          const glowCol = con.glow || (con.portalKind === 'exit' ? '#ffd166' : '#7fd4ff');
          hexToColor(glowCol, _col);
          dyn.portal.setColorAt(idx, _col);
        }
        // portal glow + beam via fx (handled in _updateEffects)
        continue;
      }
      if (con.type === 'drop') {
        // Enemy drops stay visible while loot remains.
        const stateOk = con.state !== 'empty';
        if (stateOk && con.items && con.items.length) {
          const idx = counts.drop;
          if (idx < dyn.drop.instanceMatrix.count) {
            counts.drop++;
            const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(con.x, con.y);
            const pop = con.popT || 0;
            const s = 1.2 * (0.55 + 0.45 * Math.min(1, pop / 0.22));
            setInstMat(dyn.drop, idx, con.x, h, con.y, 0, -(con.seed || 0) * 0.001, 0, s, s, s);
            dyn.drop.setColorAt(idx, _white);
          }
        }
        continue;
      }
      if (con.type === 'barrel' || con.type === 'cratebox') {
        // Smashables stand until broken (hidden above by con.broken).
        const idx = counts[con.type];
        if (idx < dyn[con.type].instanceMatrix.count) {
          counts[con.type]++;
          const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(con.x, con.y);
          const s = con.type === 'barrel' ? 1.2 : 1.1;
          const ry = hash(Math.floor(con.x), Math.floor(con.y), 17) * TAU;
          setInstMat(dyn[con.type], idx, con.x, h, con.y, 0, ry, 0, s, s, s);
          dyn[con.type].setColorAt(idx, _white);
        }
        continue;
      }
      if (con.type === 'keycache') {
        const idx = counts.keycache;
        if (idx < dyn.keycache.instanceMatrix.count) {
          counts.keycache++;
          const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(con.x, con.y);
          const open = con.state !== 'closed';
          const s = 0.65;
          setInstMat(dyn.keycache, idx, con.x, h, con.y, 0, -(con.seed || 0) * 0.001, 0, s, s, s);
          dyn.keycache.setColorAt(idx, open ? _col.setRGB(0.8, 0.75, 0.6) : _white);
        }
        continue;
      }
      if (con.type === 'journal') {
        const idx = counts.journal;
        if (idx < dyn.journal.instanceMatrix.count) {
          counts.journal++;
          const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(con.x, con.y);
          const s = 0.85;
          setInstMat(dyn.journal, idx, con.x, h, con.y, 0, -(con.rot || 0), 0, s, s, s);
          dyn.journal.setColorAt(idx, con.read ? _col.setRGB(0.85, 0.82, 0.75) : _white);
        }
        continue;
      }
      // Chests, lockers, shrines/wrecks.
      const closed = con.state === 'closed';
      const meshName = closed ? 'chestClosed' : 'chestOpen';
      const idx = counts[meshName];
      const mesh = dyn[meshName];
      if (idx >= mesh.instanceMatrix.count) continue;
      counts[meshName]++;
      const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(con.x, con.y);
      let s = 1.8;
      if (con.type === 'locker') s = 1.9;
      else if (con.type === 'wreck') s = 1.5;
      else if (con.type === 'crate') s = 1.8;
      const ry = -(con.rot || 0);
      const isLocker = con.type === 'locker';
      const sx = s * (isLocker ? 1.12 : 1);
      const sz = s * (isLocker ? 1.22 : 1);
      setInstMat(mesh, idx, con.x, h, con.y, 0, ry, 0, sx, s, sz);
      mesh.setColorAt(idx, _white);

      // Locked closed containers: amber ward halo ring + padlock emblem above.
      if (closed && con.locked) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 2.8 + (con.seed || 0) * 0.07);
        const radius = 46 * s * 0.62 + 6;
        this.pushRing(con.x, h + 1.5, con.y, radius, '#e8a02c', 0.85 + 0.3 * pulse, 0);
        const padTop = h + 54 * s + 40;
        const padIdx = this._padN;
        if (padIdx < this.padlockMesh.instanceMatrix.count) {
          this._padN++;
          const padScale = 0.72 * pulse + 0.35;
          setInstMat(this.padlockMesh, padIdx, con.x, padTop + Math.sin(time * 2.2 + (con.seed || 0) * 0.05) * 4, con.y, 0, time * 0.8, 0, padScale, padScale, padScale);
          this.padlockMesh.setColorAt(padIdx, _white);
        }
      }
      // Twinkling glint stars over closed containers holding rare+ loot.
      if (closed && (con.glintRank || 0) >= 2) {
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
          const sxOff = (k === 0 ? 0 : (k === 1 ? -con.w * 0.4 : con.w * 0.4));
          const szOff = (k === 1 ? 1 : (k === 2 ? -2 : 0));
          const gy = h + 60 * s + 36 + szOff;
          this._glintN++;
          const gs = (3.2 + 3.2 * tw) * strength * 1.1;
          setInstMat(this.glintMesh, gi, con.x + sxOff, gy, con.y + 2, 0.4, time * 2.2 + k, 0.3, gs, gs * 1.4, gs);
          _col.setRGB(_tmpCol.r * 1.6, _tmpCol.g * 1.6, _tmpCol.b * 1.6);
          this.glintMesh.setColorAt(gi, _col);
        }
      }
    }

    // Harvest nodes.
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n || n.state === 'depleted') continue;
      const type = n.type;
      const mesh = dyn.nodes[type] || dyn.nodes.scrap;
      const idx = nodeCounts[type] !== undefined ? nodeCounts[type] : 0;
      if (idx >= mesh.instanceMatrix.count) continue;
      nodeCounts[type] = idx + 1;
      const h = this.world && this.world.isDungeon ? 0 : this.meshHeightRaw(n.x, n.y);
      const s = 1.0;
      setInstMat(mesh, idx, n.x, h, n.y, 0, (n.seed || 0) * 0.001, 0, s, s, s);
      mesh.setColorAt(idx, _white);
    }

    // Commit counts.
    for (const name in counts) {
      const m = dyn[name];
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

  Scene3D.prototype._resetFx = function () {
    this._ringN = 0; this._thinN = 0; this._glowN = 0; this._boltN = 0;
    this._zbeamN = 0; this._padN = 0; this._crownN = 0; this._arcN = 0;
    this._metN = 0; this._glintN = 0; this._projN = 0; this._beamN = 0;
    this._segN = 0;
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
    flushInst(m.arcMesh, m._arcN);
    flushInst(m.meteorMesh, m._metN);
    flushInst(m.glintMesh, m._glintN);
    flushInst(m.beamMesh, m._beamN);

    if (m.lightningLines) {
      const geo = m.lightningLines.geometry;
      geo.setDrawRange(0, m._segN * 2);
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
  };

  // ------------------------------------------------------------ effects
  Scene3D.prototype._updateEffects = function (mode, opts, time) {
    const world = this.world;
    if (!world) { this._flushFx(); return; }
    const indoor = !!world.isDungeon;
    const t = time || 0;

    // Fires: warm glow pools on the ground.
    for (let i = 0; i < this._fires.length; i++) {
      const f = this._fires[i];
      const flick = 0.8 + 0.15 * Math.sin(t * 7.1 + f.ph) + 0.05 * Math.sin(t * 13.3 + f.ph * 2);
      const r = f.glowR * flick;
      const h = f.y + 1.6;
      this.pushGlow(f.x, h, f.z, r, '#ff9a3c', 0.34 + 0.14 * flick);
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
        continue;
      }
      if (con.state === 'empty') continue;
      if (!con.items || !con.items.length) continue;
      if ((con.glintRank || 0) < 1) continue;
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
      const spread = n === 1 ? 0 : (n === 2 ? 18 : 30);
      const isDrop = con.type === 'drop';
      const baseH = 44;
      const beamBaseY = h + baseH * 0.55;
      const beamWidth = 30 + 5;
      for (let bi = 0; bi < n; bi++) {
        const b = beams[bi];
        const tx = n === 1 ? 0 : ((bi / (n - 1)) - 0.5) * 2;
        const bx = con.x + tx * spread;
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.1 + bi * 1.3 + seedPh);
        const beamH = (isDrop ? 115 : 150) + b.rank * 22 + pulse * 10;
        const idx = this._beamN;
        if (idx >= this.beamMesh.instanceMatrix.count) break;
        this._beamN++;
        setInstMat(this.beamMesh, idx, bx, beamBaseY, con.y, 0, Math.PI * 0.25 + bi * 0.5, 0, beamWidth, beamH, beamWidth);
        _col.setRGB(b.r * (0.95 + 0.2 * pulse), b.g * (0.95 + 0.2 * pulse), b.b * (0.95 + 0.2 * pulse));
        this.beamMesh.setColorAt(idx, _col);
        // Ground glow pool at the chest mouth.
        const poolR = (isDrop ? 22 : 36) + b.rank * 7;
        this.pushGlow(bx, h + 2.2, con.y, poolR, b.color, 0.34 + 0.14 * pulse);
      }
    }

    // Combat projectiles, effects.
    const combat = opts.combat;
    if (combat) {
      const shots = combat.projectiles || [];
      for (let i = 0; i < shots.length; i++) {
        const b = shots[i];
        if (!b.active) continue;
        const idx = this._projN;
        if (idx >= this.projMesh.instanceMatrix.count) break;
        this._projN++;
        const h = indoor ? 0 : this.meshHeightRaw(b.x, b.y);
        const speed = Math.hypot(b.vx || 0, b.vy || 0) || 1;
        const ang = Math.atan2(b.vy || 0, b.vx || 0);
        const scale = b.r || 9;
        setInstMat(this.projMesh, idx, b.x, h + 44, b.y, 0, -ang, 0, scale * 1.7, scale * 1.05, scale * 1.05);
        const cHex = b.color || '#ffd166';
        hexToColor(cHex, _col);
        _col.multiplyScalar(1.5);
        this.projMesh.setColorAt(idx, _col);
      }

      const fxList = combat.fx || [];
      for (let i = 0; i < fxList.length; i++) {
        const fx = fxList[i];
        const f = clamp(fx.t / fx.life, 0, 1);
        if (fx.type === 'slash') {
          const alpha = 1 - f;
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          this.pushArc(fx.x, h + 6, fx.y, fx.reach || 120, fx.ang || 0, fx.color || '#e6dfd2', alpha * 1.35);
        } else if (fx.type === 'nova') {
          const ease = 1 - Math.pow(1 - f, 3);
          const r = fx.radius * (0.15 + 0.85 * ease);
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          this.pushRing(fx.x, h + 2.5, fx.y, r, fx.color || '#9ae8ff', 1.25 * (1 - f));
          this.pushThinRing(fx.x, h + 2.5, fx.y, r * 0.84, '#eef8ff', 0.8 * (1 - f), f * 1.6);
        } else if (fx.type === 'blast') {
          const ease = 1 - Math.pow(1 - f, 3);
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          const col = fx.color || '#ffb056';
          this.pushRing(fx.x, h + 2.5, fx.y, fx.radius * (0.4 + 0.6 * ease), col, 1.1 * (1 - f));
          this.pushGlow(fx.x, h + 2.0, fx.y, fx.radius * ease, col, 0.5 * (1 - f));
        } else if (fx.type === 'meteor') {
          if (fx.exploded) continue;
          const mf = clamp(fx.t / fx.fall, 0, 1);
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          const pulse = 0.5 + 0.5 * Math.sin(t * 24);
          const radius = fx.radius || 112;
          // Ground target ring + glow pool.
          this.pushRing(fx.x, h + 2.5, fx.y, radius * (1 - mf * 0.55), '#ffcf90', 0.7 + 0.3 * mf);
          this.pushGlow(fx.x, h + 2.0, fx.y, radius, '#ff8a3c', 0.25 + 0.3 * mf);
          // Falling rock from the sky.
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
        } else if (fx.type === 'fireImpact') {
          const s = fx.scale || 0.95;
          const fade = 1 - f;
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          const r = (70 * s + 20 * f);
          this.pushGlow(fx.x, h + 30, fx.y, r, '#ffb056', 0.72 * fade);
          this.pushBolt(fx.x, h + 42, fx.y, 14 * s + 8 * f, '#ffe9c0', 1.1 * fade);
        } else if (fx.type === 'lightningStrike') {
          const fade = clamp(1 - (f - 0.7) / 0.3, 0, 1);
          const s = fx.scale || 0.5;
          const h = indoor ? 0 : this.meshHeightRaw(fx.x, fx.y);
          this.pushGlow(fx.x, h + 20, fx.y, 46 * s + 12, '#ffe66a', 0.55 * fade);
          this.pushBolt(fx.x, h + 70 * s, fx.y, 9 * s + 6 * fade, '#fff4b0', 1.25 * fade);
        } else if (fx.type === 'blink') {
          const alpha = 1 - f;
          const h0 = indoor ? 0 : this.meshHeightRaw(fx.x0, fx.y0);
          const h1 = indoor ? 0 : this.meshHeightRaw(fx.x1, fx.y1);
          hexToColor(fx.color || '#c9a4ff', _tmpCol);
          addLineSeg.call(this, fx.x0, h0 + 40, fx.y0, fx.x1, h1 + 40, fx.y1,
            _tmpCol.r * alpha * 1.2, _tmpCol.g * alpha * 1.2, _tmpCol.b * alpha * 1.2);
        } else if (fx.type === 'lightning') {
          const alpha = 1 - f;
          const flick = 0.65 + 0.35 * Math.sin(t * 55 + fx.t * 30);
          const chains = fx.chains || [];
          hexToColor(fx.color || '#ffe66a', _tmpCol);
          const rr = _tmpCol.r * alpha * flick * 1.1, gg = _tmpCol.g * alpha * flick * 1.1, bb = _tmpCol.b * alpha * flick * 1.1;
          for (let c = 0; c < chains.length; c++) {
            const pts = chains[c];
            if (!pts || pts.length < 2) continue;
            for (let k = 0; k < pts.length - 1; k++) {
              const a = pts[k], b = pts[k + 1];
              const hA = indoor ? 0 : this.meshHeightRaw(a.x, a.y);
              const hB = indoor ? 0 : this.meshHeightRaw(b.x, b.y);
              addLineSeg.call(this, a.x, hA + 44, a.y, b.x, hB + 44, b.y, rr, gg, bb);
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
    if (open) {
      const baseCol = active ? '#ffd166' : '#5be29a';
      const bright = active ? 1.35 + 0.3 * pulse : 0.95 + 0.2 * pulse;
      this.pushRing(z.x, h + 2.4, z.y, r, baseCol, bright, 0);
      this.pushThinRing(z.x, h + 2.4, z.y, r * 0.86, active ? '#ffe9b0' : '#b8ffcc', 0.75 + 0.25 * pulse, t * 0.3);
      this.pushGlow(z.x, h + 2.0, z.y, r * 1.55, baseCol, 0.24 + 0.1 * pulse);
      this.pushZBeam(z.x, h + 2, z.y, r * 0.36, 300 + 60 * pulse, baseCol, (active ? 0.8 : 0.42) + 0.2 * pulse);
      if (active && prog > 0) {
        this.pushThinRing(z.x, h + 2.4, z.y, r * Math.max(0.12, prog), '#fff2c0', 1.2 + 0.3 * pulse, 0);
        this.pushGlow(z.x, h + 2.0, z.y, r * (0.6 + 0.6 * prog), '#ffe8a0', 0.4 + 0.25 * pulse);
      }
    } else {
      // Sealed late portal: dormant amber ring + padlock emblem.
      const bright = 0.72 + 0.18 * Math.sin(t * 1.4 + z.x * 0.01);
      this.pushRing(z.x, h + 2.4, z.y, r, '#c8a052', bright, 0);
      this.pushGlow(z.x, h + 2.0, z.y, r * 1.3, '#b08434', 0.15 + 0.05 * Math.sin(t * 1.4));
      const pi = this._padN;
      if (pi < this.padlockMesh.instanceMatrix.count) {
        this._padN++;
        const ps = 1.25 + 0.05 * Math.sin(t * 2.4);
        setInstMat(this.padlockMesh, pi, z.x, h + 62 + Math.sin(t * 2.0) * 4, z.y, 0, 0, 0, ps, ps, ps);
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
    } else {
      this.pushRing(lair.x, h + 2.6, lair.y, lair.radius, '#a09478', 0.55, 0);
      this.pushThinRing(lair.x, h + 2.6, lair.y, lair.radius - 14, '#8c8170', 0.35, 0);
      this.pushGlow(lair.x, h + 2.0, lair.y, lair.radius * 1.1, '#a09478', 0.12);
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
    const props = this._propMeshes;
    for (let i = 0; i < props.length; i++) {
      const m = props[i];
      const box = m.userData.rsBox;
      if (!box) continue;
      _cullBox.min.set(box.min.x - 450, box.min.y - 60, box.min.z - 280);
      _cullBox.max.set(box.max.x + 450, box.max.y + 60, box.max.z + 280);
      m.visible = _cullFrustum.intersectsBox(_cullBox);
    }
    const veg = this._vegMeshes;
    for (let i = 0; i < veg.length; i++) {
      const m = veg[i];
      const box = m.userData.rsBox;
      if (!box) continue;
      _cullBox.min.set(box.min.x - 120, box.min.y - 40, box.min.z - 120);
      _cullBox.max.set(box.max.x + 120, box.max.y + 40, box.max.z + 120);
      m.visible = _cullFrustum.intersectsBox(_cullBox);
    }
  };

  // ------------------------------------------------------------ render entry
  Scene3D.prototype.render = function (opts) {
    if (!this.ready || !this.renderer || !this.scene) return;
    const time = opts.time || 0;
    this._time = time;
    SWAY_TIME.value = time;
    WATER_TIME.value = time;
    if (opts.world) {
      if (this.world !== opts.world) this.setWorld(opts.world);
      else if (opts.world.isDungeon && this._gridCols > 0) this.setWorld(opts.world);
    }
    const cam = opts.cam || this._lastCam;
    this.syncCamera(cam);
    this._updateChunkCulling();
    this._resetFx();
    this._updateFlames(time);

    const mode = opts.mode || 'raid';
    this._updateTreeFade(mode === 'raid' ? opts.player : null);
    if (mode === 'title') {
      this.playerMesh.visible = false;
      for (const k in this.enemyMeshes) {
        this.enemyMeshes[k].mesh.count = 0;
        this.enemyMeshes[k].n = 0;
      }
      this._updateContainers(null, time);
      this._updateEffects('title', opts, time);
    } else {
      this._updatePlayer(opts.player, time);
      this._updateEnemies(opts.combat, time);
      this._updateContainers(opts.lootSys, time);
      this._updateEffects('raid', opts, time);
    }
    this.renderer.render(this.scene, this.camera);
  };

  RS.Scene3D = new Scene3D();
})();

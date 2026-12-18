// Raidscape — raid world built from the Raidscape art pack.
// Whispering Woods: a large open forest region with mossy grass, dirt lanes,
// a winding river spanned by a stone bridge, two ruined villages, ruin yards,
// groves, campfires/braziers, extraction pads and a dense forest rim.
//
// Ground is drawn live from the art-pack tile patterns (grass, dirt, flagstone)
// and scattered detail is cached in 1024 px chunks (rendered at half resolution
// and reused via a small LRU cache). Only tiles, props, scatter chunks, fire
// glows and enemies that intersect the camera view are drawn each frame, and
// colliders live in a spatial hash grid so physics and line-of-sight stay fast
// on phones.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const T = RS.TILE;
  const TILE = CFG.tile;
  const COLS = CFG.cols;
  const ROWS = CFG.rows;
  const WW = CFG.worldW;
  const WH = CFG.worldH;
  const TAU = U.TAU;

  // Soft forest border: outside this margin there are no ground paths; solid
  // trees and undergrowth line the rim so the playable area stays enclosed.
  const PLAY_MARGIN = 44;
  const BORDER_BAND = 58;

  // ---- shared prop tables (art key, scale, footprint radius, shadow) ----
  const WALL_SCALE = 0.34;
  const WALL_ART_MUL = 0.37 / 0.34;
  const PILLAR_TALL_SCALE = 0.42;
  const PILLAR_SHORT_SCALE = 0.42;
  const BRAZIER_SCALE = 0.46;
  const TREE_SCALE_MUL = 1.18;
  const BOULDER_ART_MUL = 0.75;
  const CAMPFIRE_ART_MUL = 0.84;

  // Art-pack tile keys.
  const TILE_GRASS = 'tiles/ground-mossy-grass';
  const TILE_DIRT = 'tiles/ground-dirt-path';
  const TILE_FLAG = 'tiles/ground-flagstone';

  // Decal key groups baked into the scatter chunks.
  const DECAL_TUFTS = [];
  const DECAL_MIXED = [];
  const DECAL_WHITE = [];
  for (let i = 1; i <= 12; i++) {
    const n = ('0' + i).slice(-2);
    DECAL_TUFTS.push('props/decals/decal-grass-tuft-' + n);
    DECAL_MIXED.push('props/decals/decal-flowers-mixed-' + n);
    DECAL_WHITE.push('props/decals/decal-flowers-white-' + n);
  }
  const COVER_KEYS = [
    { key: 'props/flowers-white-patch', weight: 20, minS: 0.28, maxS: 0.42 },
    { key: 'props/flowers-purple-patch', weight: 16, minS: 0.28, maxS: 0.42 },
    { key: 'props/flowers-wild-meadow', weight: 16, minS: 0.27, maxS: 0.41 },
    { key: 'props/fern-clump', weight: 28, minS: 0.30, maxS: 0.44 },
    { key: 'props/grass-clump-tall', weight: 26, minS: 0.30, maxS: 0.44 },
    { key: 'props/bush-round', weight: 18, minS: 0.28, maxS: 0.40 },
  ];
  let COVER_WEIGHT_SUM = 0;
  for (let i = 0; i < COVER_KEYS.length; i++) COVER_WEIGHT_SUM += COVER_KEYS[i].weight;

  // ---- river helpers (computed once from RS.RIVER) ----
  const RIVER = RS.RIVER || null;
  const RIVER_HW = RIVER ? RIVER.halfWidth : 0;
  const RIVER_SHORE = RIVER ? RIVER.shoreWidth : 0;
  let RIVER_MINX = 0, RIVER_MAXX = 0, RIVER_MINY = 0, RIVER_MAXY = 0;
  if (RIVER && RIVER.points && RIVER.points.length) {
    for (let i = 0; i < RIVER.points.length; i++) {
      const p = RIVER.points[i];
      if (i === 0) { RIVER_MINX = RIVER_MAXX = p[0]; RIVER_MINY = RIVER_MAXY = p[1]; }
      else {
        if (p[0] < RIVER_MINX) RIVER_MINX = p[0];
        if (p[0] > RIVER_MAXX) RIVER_MAXX = p[0];
        if (p[1] < RIVER_MINY) RIVER_MINY = p[1];
        if (p[1] > RIVER_MAXY) RIVER_MAXY = p[1];
      }
    }
    RIVER_MINX -= RIVER_HW + RIVER_SHORE;
    RIVER_MAXX += RIVER_HW + RIVER_SHORE;
    RIVER_MINY -= RIVER_HW + RIVER_SHORE;
    RIVER_MAXY += RIVER_HW + RIVER_SHORE;
  }
  const BRIDGE = RS.BRIDGE || null;
  const BRIDGE_COS = BRIDGE ? Math.cos(BRIDGE.angle) : 1;
  const BRIDGE_SIN = BRIDGE ? Math.sin(BRIDGE.angle) : 0;

  // Biomes partition the Whispering Woods map (regions.js). The lake sits in
  // the south-east Silverwater Shore biome.
  const BIOMES = RS.Biomes && RS.Biomes.list ? RS.Biomes.list : [];
  const LAKE = RS.LAKE || null;

  // Trace a world-space polygon path on a canvas (does not fill/stroke).
  function tracePoly(c, pts) {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
  }

  // Quick AABB test for a polygon against a world-space rect.
  function polyBoxHit(poly, minx, miny, maxx, maxy) {
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      if (p[0] < bx0) bx0 = p[0];
      if (p[0] > bx1) bx1 = p[0];
      if (p[1] < by0) by0 = p[1];
      if (p[1] > by1) by1 = p[1];
    }
    return bx1 > minx && bx0 < maxx && by1 > miny && by0 < maxy;
  }

  function pointInPoly(poly, x, y) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  // Wide dirt lanes threading Whispering Woods. Paths branch off the three
  // extraction lanes, the river bridge, the villages and the ruin yards.
  const PATH_LINES = [
    // Spawn clearing -> Moon Gate (north).
    [[11900, 8000], [11840, 6900], [11720, 5700], [11780, 4400], [11850, 3100], [11930, 1800], [12000, 900], [12000, 520]],
    // Spawn clearing -> Vesper Shrine (east).
    [[11900, 8000], [13200, 7950], [14500, 7920], [15800, 7980], [17200, 8040], [18600, 8010], [20000, 7980], [21400, 7990], [22400, 8000], [23300, 8000]],
    // Spawn clearing -> Ashen Gate (south).
    [[11900, 8000], [11720, 8900], [11530, 9900], [11350, 10850], [11120, 11650], [10850, 12450], [10610, 13220], [10470, 14000], [10420, 14800], [10400, 15400]],
    // Spawn clearing -> river bridge (east end), the main west lane.
    [[11900, 8000], [11000, 8020], [9800, 8020], [8600, 8190], [8020, 7930], [7420, 7430], [6780, 6900], [6190, 6390], [5608, 5838]],
    // Bridge (west end) -> Lumber Village front.
    [[5032, 5522], [4740, 5390], [4440, 5040], [4120, 4600], [3800, 4200], [3600, 3600], [3500, 2960]],
    // Bridge (west end) -> Wizard Tower front.
    [[5032, 5522], [4620, 5120], [4200, 4850], [3720, 4780], [3200, 4980], [2700, 5250], [2240, 5560]],
    // Lumber Village -> Wizard Tower connector.
    [[3500, 2960], [3280, 3600], [2900, 4300], [2600, 4950], [2380, 5350], [2240, 5560]],
    // North lane -> Haunted Mill yard front.
    [[11930, 1800], [13300, 1950], [14600, 2400], [15100, 2800], [15040, 3300], [15040, 3600]],
    // North lane -> Reliquary yard front.
    [[11930, 1800], [14200, 1700], [16600, 1680], [18500, 1800], [19500, 2500], [19600, 3800], [19392, 5190]],
    // East lane -> Ruined Chapel yard front.
    [[21400, 7990], [22000, 8900], [22500, 9900], [22200, 10800], [21200, 11500], [19500, 11900], [17600, 12050], [17152, 11880]],
    // South lane -> The Ossuary yard front.
    [[11120, 11650], [10500, 11750], [9800, 12000], [9300, 12350], [9152, 12600], [9152, 12690]],
    // South lane -> Stilt Village front.
    [[11350, 10850], [10400, 10450], [9400, 10150], [8600, 9950], [8000, 10400], [7500, 10850], [6900, 11280]],
    // South-west trail along the river's west bank.
    [[10850, 12450], [9700, 12550], [8500, 12900], [7300, 13150], [6000, 13350], [5200, 13550], [4500, 13800]],
    // West lane spur up the river's west bank toward the stone mine.
    [[5032, 5522], [4700, 5000], [4500, 4700], [4300, 4900], [4100, 5300], [3800, 5600], [3500, 6000]],
    // Bridge west end -> Westwood Gate (west rim).
    [[5032, 5522], [4300, 6100], [3400, 6700], [2400, 7200], [1700, 7600], [1400, 8000]],
    // Lumber Village -> Oldwood Gate (north-west rim): leaves through the
    // town's north gate, then bends north-west toward the gate.
    [[3500, 2960], [3500, 2500], [3500, 2030], [3500, 1780], [3200, 1630], [3000, 1600], [3400, 1100], [3600, 900]],
    // East lane -> Emberwatch Gate (late-opening east gate).
    [[21400, 7990], [21400, 7500], [21300, 7200]],
    // East lane / Ruined Chapel spur -> Duskwood Gate (late-opening south-east gate).
    [[19500, 11900], [20000, 12600], [20300, 13300], [20500, 14000]],
    // South lane -> Mirefen Gate (late-opening south gate).
    [[10850, 12450], [12000, 13000], [13200, 13600], [14400, 14200], [15600, 14800]],
    // North lane -> Goblin Warlord lair (south-east of the Haunted Mill lane).
    [[11780, 4400], [10800, 3900], [9800, 3500], [8700, 2900]],
    // North lane -> Elder Treant lair (north of the drop point).
    [[11840, 6900], [11400, 6700], [10900, 6500]],
    // Haunted Mill yard front -> Wolf Matriarch lair (east woods).
    [[15040, 3600], [15900, 3750], [16800, 3900]],
    // Lake shore trail: Mirefen Gate -> Duskwood Gate along Silverwater's south shore.
    [[15600, 14800], [16400, 14920], [17300, 15050], [18500, 15180], [19800, 15180], [20700, 14700], [20500, 14000]],
  ];

  // Cave and landmark trails declared in data.js join the shared lane network,
  // so every road (and every funnel/landmark approach) is painted, shown on
  // the minimap and respected by prop/loot exclusion.
  const BASE_PATHS = PATH_LINES.slice();
  const CAVE_LIST = RS.CAVE_ENTRANCES || [];
  for (let i = 0; i < CAVE_LIST.length; i++) {
    if (CAVE_LIST[i].trail) BASE_PATHS.push(CAVE_LIST[i].trail);
  }
  const LANDMARK_LIST = RS.LANDMARKS || [];
  for (let i = 0; i < LANDMARK_LIST.length; i++) {
    if (LANDMARK_LIST[i].trail) BASE_PATHS.push(LANDMARK_LIST[i].trail);
  }

  // ---- path segments + bounding info for fast culling/exclusion ----
  const PATH_SEGS = [];
  for (let i = 0; i < BASE_PATHS.length; i++) {
    const pts = BASE_PATHS[i];
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      PATH_SEGS.push({
        ax: a[0], ay: a[1], bx: b[0], by: b[1],
        minx: Math.min(a[0], b[0]), maxx: Math.max(a[0], b[0]),
        miny: Math.min(a[1], b[1]), maxy: Math.max(a[1], b[1]),
      });
    }
  }

  // ---- funnel walls along lane edges / bridge approach ----
  // Each run places `count` weathered low-wall slabs per side at 90 px
  // intervals, 130 px off the lane centre, so the broken walls channel travel
  // down the road and onto the bridge.
  const FENCE_OFFSET = 130;
  const FENCE_SPACING = 90;
  const FENCE_SCALE = 0.16;
  const FENCE_COLLIDER_R = 42;
  const FENCE_TINT = { color: '#43403a', alpha: 0.46 };
  const FENCE_SHADOW = { rx: 31, ry: 9, ox: 0, oy: 3, alpha: 0.32 };
  const FENCE_RUNS = [
    { pts: PATH_LINES[3], seg: 6, count: 4 },  // main west lane -> stone bridge
    { pts: PATH_LINES[14], seg: 1, count: 2 }, // bridge west road toward Westwood Gate
    { pts: PATH_LINES[2], seg: 7, count: 2 },  // south lane -> Ashen Gate
    { pts: PATH_LINES[4], seg: 4, count: 2 },  // Lumber Village entrance
    { pts: PATH_LINES[0], seg: 2, count: 2 },  // north lane
    { pts: PATH_LINES[8], seg: 3, count: 2 },  // Reliquary road
    { pts: PATH_LINES[21], seg: 1, count: 2 }, // Wolf Matriarch road
    { pts: PATH_LINES[11], seg: 1, count: 2 }, // Stilt Village road
    { pts: PATH_LINES[15], seg: 5, count: 2 }, // Oldwood Gate road
    { pts: PATH_LINES[18], seg: 2, count: 2 }, // Mirefen Gate road
    { pts: PATH_LINES[17], seg: 1, count: 2 }, // Duskwood Gate road
    { pts: PATH_LINES[1], seg: 6, count: 2 },  // east lane
    { pts: PATH_LINES[9], seg: 4, count: 2 },  // Ruined Chapel road
    { pts: PATH_LINES[22], seg: 2, count: 2 }, // lake shore trail (mid)
    { pts: PATH_LINES[22], seg: 4, count: 2 }, // lake shore trail (east)
    { pts: RS.CAVE_ENTRANCES && RS.CAVE_ENTRANCES[0] ? RS.CAVE_ENTRANCES[0].trail : null, seg: 1, count: 2 },
    { pts: RS.CAVE_ENTRANCES && RS.CAVE_ENTRANCES[1] ? RS.CAVE_ENTRANCES[1].trail : null, seg: 2, count: 2 },
    { pts: RS.CAVE_ENTRANCES && RS.CAVE_ENTRANCES[2] ? RS.CAVE_ENTRANCES[2].trail : null, seg: 2, count: 2 },
    { pts: RS.LANDMARKS && RS.LANDMARKS[0] ? RS.LANDMARKS[0].trail : null, seg: 1, count: 2 },
    { pts: RS.LANDMARKS && RS.LANDMARKS[1] ? RS.LANDMARKS[1].trail : null, seg: 1, count: 2 },
  ];

  // ---- OSRS-style town layout ---------------------------------------------
  // Resolves RS.VILLAGES entries into world-space curtain walls, corner towers,
  // gate piers and paving lanes. Collision (world.js), the 3D wall/cobble
  // meshes (scene3d.js) and the minimap all consume this one layout.
  function townFaceRot(face) {
    switch (face) {
      case 'north': return Math.PI;
      case 'east': return -Math.PI / 2;
      case 'west': return Math.PI / 2;
      default: return 0;
    }
  }

  function townLayout(v) {
    const T = RS.TOWN || {};
    const H = T.wallHalf || 470;
    const PW = T.pierW || 36;
    const gates = (v.gates || []).map(function (g) {
      const half = g.half || 112;
      const cx = g.cx || 0;
      const off = half + PW / 2;
      const gy = g.dir === 'north' ? v.y - H : v.y + H;
      return {
        dir: g.dir, cx: cx, half: half, pierOff: off,
        pierW: PW, pierD: PW + 8, cut: half + PW,
        piers: [
          { x: v.x + cx - off, y: gy, side: g.dir === 'north' ? 'N' : 'S', gate: g.dir, mirror: -1 },
          { x: v.x + cx + off, y: gy, side: g.dir === 'north' ? 'N' : 'S', gate: g.dir, mirror: 1 },
        ],
      };
    });
    const towers = [
      { x: v.x - H, y: v.y - H, corner: 'NW' },
      { x: v.x + H, y: v.y - H, corner: 'NE' },
      { x: v.x - H, y: v.y + H, corner: 'SW' },
      { x: v.x + H, y: v.y + H, corner: 'SE' },
    ];
    const wallRuns = [];
    const southGate = gates.filter(function (g) { return g.dir === 'south'; })[0];
    const northGate = gates.filter(function (g) { return g.dir === 'north'; })[0];
    if (southGate) {
      wallRuns.push({ side: 'S', x0: -H, x1: southGate.cx - southGate.cut, y: v.y + H });
      wallRuns.push({ side: 'S', x0: southGate.cx + southGate.cut, x1: H, y: v.y + H });
    } else {
      wallRuns.push({ side: 'S', x0: -H, x1: H, y: v.y + H });
    }
    if (northGate) {
      wallRuns.push({ side: 'N', x0: -H, x1: northGate.cx - northGate.cut, y: v.y - H });
      wallRuns.push({ side: 'N', x0: northGate.cx + northGate.cut, x1: H, y: v.y - H });
    } else {
      wallRuns.push({ side: 'N', x0: -H, x1: H, y: v.y - H });
    }
    wallRuns.push({ side: 'W', x: v.x - H, y0: -H, y1: H });
    wallRuns.push({ side: 'E', x: v.x + H, y0: -H, y1: H });
    const paving = T.paving || { halfX: 260, halfY: 200, cornerR: 72, cell: 32 };
    const southCx = southGate ? southGate.cx : 0;
    const lanes = [
      { dir: 'south', half: T.laneHalf || 62, cx: southCx },
      { dir: 'north', half: T.laneHalfNorth || 52, cx: northGate ? northGate.cx : 0, open: !!northGate },
    ];
    return {
      v: v, x: v.x, y: v.y, H: H, wallH: T.wallH || 76, wallTh: T.wallTh || 32,
      towerR: T.towerR || 44, towerH: T.towerH || 118,
      pierW: PW, pierH: T.pierH || 120,
      gates: gates, towers: towers, wallRuns: wallRuns, paving: paving, lanes: lanes,
    };
  }

  // True when (x,y) sits inside a town's walled footprint (expanded by `pad`).
  function inTown(v, x, y, pad) {
    const H = ((RS.TOWN && RS.TOWN.wallHalf) || 470) + (pad || 0);
    return Math.abs(x - v.x) <= H && Math.abs(y - v.y) <= H;
  }
  RS.World = RS.World || {};
  RS.World.inTown = inTown;

  // ---- chunked scatter cache constants ----
  const CHUNK = 1024;
  const CHUNK_SCALE = 0.5;
  const CHUNK_PX = CHUNK * CHUNK_SCALE;
  const CHUNK_CACHE_MAX = 16;
  const SCATTER_MARGIN = 160;
  const DECAL_CELL = 80;
  const COVER_CELL = 160;
  const DECAL_P = 0.95;
  const COVER_P = 0.92;
  const GRID_CELL = 256;
  const GRID_COLS = Math.ceil(WW / GRID_CELL);
  const GRID_ROWS = Math.ceil(WH / GRID_CELL);

  // ---- deterministic cell hashing / rng ----
  function cellHash(seed, gx, gy, salt) {
    let h = (seed | 0) ^ Math.imul(gx | 0, 374761393) ^ Math.imul(gy | 0, 668265263) ^ (salt | 0);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) || 1;
  }
  function cellRng(seed, gx, gy, salt) {
    let a = cellHash(seed, gx, gy, salt);
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Scatter asset metadata cache (key -> bbox relative to anchor).
  const SCATTER_META = {};
  function scatterMeta(key) {
    let m = SCATTER_META[key];
    if (m) return m;
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    if (!a) { m = { w: 0, h: 0, ax: 0, ay: 0 }; SCATTER_META[key] = m; return m; }
    const ax = a.anchor ? a.anchor[0] : a.w / 2;
    const ay = a.anchor ? a.anchor[1] : a.h;
    m = { w: a.w, h: a.h, ax: ax, ay: ay };
    SCATTER_META[key] = m;
    return m;
  }
  // ---------- small helpers ----------
  function dist(x0, y0, x1, y1) {
    return Math.hypot(x1 - x0, y1 - y0);
  }

  function segDist2(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const ex = ax + dx * t - px, ey = ay + dy * t - py;
    return ex * ex + ey * ey;
  }

  function clampX(v) { return Math.max(80, Math.min(WW - 80, v)); }
  function clampY(v) { return Math.max(80, Math.min(WH - 80, v)); }

  // Painted lanes for a region: the shared Whispering Woods road network
  // (spawn lanes to the eight gates, bridge and village/boss spurs) plus every
  // cave and landmark trail, and any region-specific lanes declared in
  // `region.paths`.
  function buildRegionPaths(region) {
    const out = BASE_PATHS.slice();
    if (region && region.paths && region.paths.length) {
      for (let i = 0; i < region.paths.length; i++) out.push(region.paths[i]);
    }
    return out;
  }

  function pickWeightedKind(rng, kinds) {
    if (!kinds || !kinds.length) return { key: 'props/tree-pine', r: 12, w: 1 };
    let total = 0;
    for (let i = 0; i < kinds.length; i++) total += kinds[i].w || 1;
    let r = rng() * total;
    for (let i = 0; i < kinds.length; i++) {
      r -= (kinds[i].w || 1);
      if (r <= 0) return kinds[i];
    }
    return kinds[kinds.length - 1];
  }

  function regionCampfires(region) {
    const fires = [{ x: region.spawn.x - 152, y: region.spawn.y - 80, scale: 0.4 }];
    for (let i = 0; i < region.buildings.length; i++) {
      const b = region.buildings[i];
      fires.push({
        x: ((b.x0 + b.x1 + 1) / 2) * TILE,
        y: (b.y1 + 1) * TILE + 100,
        scale: 0.36,
      });
    }
    return fires;
  }

  function regionBraziers(region) {
    const out = [];
    for (let i = 0; i < region.zones.length; i++) {
      const z = region.zones[i];
      out.push({ x: clampX(z.x - 110), y: clampY(z.y + 162), scale: 0.34 });
      out.push({ x: clampX(z.x + 110), y: clampY(z.y + 162), scale: 0.34 });
    }
    return out;
  }

  function insideEllipse(px, py, e) {
    const dx = px - e.x, dy = py - e.y;
    const cs = Math.cos(e.rot || 0), sn = Math.sin(e.rot || 0);
    const lx = dx * cs + dy * sn;
    const ly = -dx * sn + dy * cs;
    const nx = lx / e.rx, ny = ly / e.ry;
    return nx * nx + ny * ny <= 1;
  }

  function smoothPolyline(c, pts) {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    if (pts.length === 2) {
      c.lineTo(pts[1][0], pts[1][1]);
      return;
    }
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      c.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    c.lineTo(last[0], last[1]);
  }

  function straightPolyline(c, pts) {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  }

  // Canvas-scoped pattern cache (patterns are tied to a 2D context).
  const PATTERN_CACHE = new WeakMap();
  function getPattern(c, key, fallbackColor) {
    let map = PATTERN_CACHE.get(c);
    if (!map) { map = {}; PATTERN_CACHE.set(c, map); }
    if (map[key] !== undefined) return map[key];
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    let val = fallbackColor;
    if (a && a.img) {
      try {
        const p = c.createPattern(a.img, 'repeat');
        if (p) val = p;
      } catch (e) { /* fall back to flat colour */ }
    }
    map[key] = val;
    return val;
  }

  function drawSoftShadow(c, x, y, rx, ry, alpha) {
    c.save();
    c.translate(x, y);
    c.scale(rx, ry);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(8,5,2,' + alpha.toFixed(3) + ')');
    g.addColorStop(0.52, 'rgba(8,5,2,' + (alpha * 0.72).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(8,5,2,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, 1, 0, TAU);
    c.fill();
    c.restore();
  }

  // Ellipse pads cache precomputed cos/sin so hit-testing is cheap.
  function makeEllipse(x, y, rx, ry, rot) {
    const r = rot || 0;
    return { kind: 'ellipse', x: x, y: y, rx: rx, ry: ry, rot: r, cs: Math.cos(r), sn: Math.sin(r) };
  }

  // =====================================================================
  // World
  // =====================================================================
  function World(seed, region, modifier) {
    seed = (seed >>> 0) || 1;
    this.seed = seed;
    this.region = region || (RS.Regions && RS.Regions.get ? RS.Regions.get('isle') : null) || {
      id: 'isle', spawn: RS.SPAWN, zones: RS.ZONES, buildings: RS.BUILDINGS,
      packCamps: RS.PACK_CAMPS, mobCamps: RS.MOB_CAMPS, campRosters: RS.CAMP_ROSTERS,
      population: RS.ENEMY_POPULATION, floorExtras: null,
      theme: { grassFallback: '#33472a', dirtFallback: '#6b5a3c', flagFallback: '#7b7863', tint: null },
    };
    this.modifier = modifier || (RS.Modifiers ? RS.Modifiers.get('standard') : null);
    this.cols = COLS;
    this.rows = ROWS;
    this.tile = TILE;
    this.w = WW;
    this.h = WH;
    this.tiles = new Uint8Array(COLS * ROWS);
    this.props = [];
    this.colliders = [];
    this.spawn = { x: this.region.spawn.x, y: this.region.spawn.y };
    this.zones = this.region.zones;
    this.buildings = this.region.buildings;
    this.packCamps = this.region.packCamps;
    this.mobCamps = this.region.mobCamps || RS.MOB_CAMPS || [];
    this.campRosters = this.region.campRosters || RS.CAMP_ROSTERS || null;
    this.population = this.region.population;
    this.zonePacks = this.region.zonePacks || RS.ZONE_PACKS;
    this.dangerZones = RS.DangerZones ? RS.DangerZones.forRegion(this.region) : RS.DANGER_ZONES;
    const lairSrc = this.region.bossLairs || RS.BOSS_LAIRS || [];
    this.bossLairs = lairSrc.map(function (l) {
      return {
        id: l.id, boss: l.boss, name: l.name, short: l.short,
        x: l.x, y: l.y, radius: l.radius, color: l.color, slain: false,
      };
    });
    this.doors = [];
    this.containers = [];
    this.nodes = [];
    this.paths = buildRegionPaths(this.region);
    this.landmarks = RS.LANDMARKS || [];
    this.caveEntrances = RS.CAVE_ENTRANCES || [];
    this.dungeons = RS.DUNGEONS || this.caveEntrances;
    this.crossroads = RS.CROSSROADS || [];
    this.landmarkFx = [];
    this.townLayouts = (RS.VILLAGES || []).map(townLayout);
    this.townLights = [];
    this.floorPatches = [];
    this.ruinWalls = [];
    this.fireProps = [];
    this.campfires = [];
    this.fenceProps = [];
    this.sortedProps = [];
    this._sceneList = [];
    this._grid = new Array(GRID_COLS * GRID_ROWS);
    this._shadowBuckets = new Array(GRID_COLS * GRID_ROWS);
    this._chunks = new Map();
    this._neededChunks = new Set();
    this._mossPatches = [];
    this.biomes = BIOMES;
    this.biomePatches = {};
    this.mudPools = [];
    this.ruinFragments = [];
    this.cliffProps = [];
    this._buildMap(seed);
    this._buildMoss(seed);
    this._buildMud(seed);
    this._buildBiomeDetails(seed);
    this._buildProps(seed);
    if (RS.Loot && RS.Loot.buildMapContainers) RS.Loot.buildMapContainers(this, seed);
    if (RS.Loot && RS.Loot.buildMapNodes) RS.Loot.buildMapNodes(this, seed);
    this._buildShadowIndex();
    this._buildMinimap();
  }

  World.prototype.tileAt = function (tx, ty) {
    if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return T.WALL;
    return this.tiles[ty * COLS + tx];
  };

  World.prototype.isBlockTile = function (tx, ty) {
    return this.tileAt(tx, ty) === T.WALL;
  };

  // ---- spatial hash colliders ----
  World.prototype._addCollider = function (c) {
    c._idx = this.colliders.length;
    this.colliders.push(c);
    // Insert into every grid cell overlapping the collider's bounding box.
    let x0, x1, y0, y1;
    if (c.r !== undefined) {
      x0 = c.x - c.r; x1 = c.x + c.r;
      y0 = c.y - c.r; y1 = c.y + c.r;
    } else {
      x0 = c.x - c.w / 2; x1 = c.x + c.w / 2;
      y0 = c.y - c.h / 2; y1 = c.y + c.h / 2;
    }
    const gx0 = Math.max(0, Math.floor(x0 / GRID_CELL));
    const gx1 = Math.min(GRID_COLS - 1, Math.floor(x1 / GRID_CELL));
    const gy0 = Math.max(0, Math.floor(y0 / GRID_CELL));
    const gy1 = Math.min(GRID_ROWS - 1, Math.floor(y1 / GRID_CELL));
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const idx = gy * GRID_COLS + gx;
        let cell = this._grid[idx];
        if (!cell) { cell = []; this._grid[idx] = cell; }
        cell.push(c);
      }
    }
    return c;
  };

  // ---- river / bridge geometry ----
  World.prototype.riverNear = function (x, y, margin) {
    if (!RIVER || !RIVER.points || RIVER.points.length < 2) return false;
    const m = margin || 0;
    if (x < RIVER_MINX - m || x > RIVER_MAXX + m || y < RIVER_MINY - m || y > RIVER_MAXY + m) return false;
    const hw = RIVER_HW + m;
    const hw2 = hw * hw;
    const pts = RIVER.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0], ay = pts[i][1], bx = pts[i + 1][0], by = pts[i + 1][1];
      if (x < Math.min(ax, bx) - hw || x > Math.max(ax, bx) + hw ||
          y < Math.min(ay, by) - hw || y > Math.max(ay, by) + hw) continue;
      const dx = bx - ax, dy = by - ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const ex = ax + dx * t - x, ey = ay + dy * t - y;
      if (ex * ex + ey * ey <= hw2) return true;
    }
    return false;
  };

  // Rotated-rect test for the bridge deck. `margin` expands the deck.
  World.prototype.onBridge = function (x, y, margin) {
    if (!BRIDGE) return false;
    const dx = x - BRIDGE.x, dy = y - BRIDGE.y;
    const lx = dx * BRIDGE_COS + dy * BRIDGE_SIN;
    const ly = -dx * BRIDGE_SIN + dy * BRIDGE_COS;
    const hl = BRIDGE.length / 2 + (margin || 0);
    const hw = BRIDGE.width / 2 + (margin || 0);
    return Math.abs(lx) <= hl && Math.abs(ly) <= hw;
  };

  // Impassable Silverwater lake water. The wide sand shore around it is
  // walkable; `margin` expands the blocked ellipse.
  World.prototype.lakeNear = function (x, y, margin) {
    if (!LAKE) return false;
    const m = margin || 0;
    const nx = (x - LAKE.x) / (LAKE.rx + m);
    const ny = (y - LAKE.y) / (LAKE.ry + m);
    return nx * nx + ny * ny <= 1;
  };

  // True when (x,y) sits within `pad` px of a landmark, cave mouth or
  // crossroads marker. Scatter props, mud pools and loot placements stay
  // clear of these focal landmarks.
  World.prototype.nearLandmark = function (x, y, pad) {
    pad = pad || 0;
    const lms = this.landmarks || [];
    for (let i = 0; i < lms.length; i++) {
      const l = lms[i];
      const rr = (l.clearR || 160) + pad;
      const dx = x - l.x, dy = y - l.y;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    const caves = this.caveEntrances || [];
    for (let i = 0; i < caves.length; i++) {
      const c = caves[i];
      const rr = (c.clearR || 230) + pad;
      const dx = x - c.x, dy = y - c.y;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    const crosses = this.crossroads || [];
    for (let i = 0; i < crosses.length; i++) {
      const c = crosses[i];
      const rr = 80 + pad;
      const dx = x - c.x, dy = y - c.y;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    return false;
  };

  // ---------------------------------------------------------------- biomes
  World.prototype.biomeAt = function (x, y) {
    if (RS.Biomes && RS.Biomes.at) return RS.Biomes.at(x, y);
    return null;
  };

  // Deterministic mud pools scattered through Mirebog. Each pool is a soft
  // ellipse that slows walking; pools are kept clear of wards, villages, the
  // spawn clearing and the bridge.
  World.prototype._buildMud = function (seed) {
    const pools = this.mudPools;
    if (!RS.Biomes) return;
    const biome = RS.Biomes.get('mirebog');
    if (!biome || !biome.poly) return;
    const CELL = 680;
    const cols = Math.ceil(WW / CELL);
    const rows = Math.ceil(WH / CELL);
    const zones = this.zones || [];
    const lairs = this.bossLairs || [];
    const villages = RS.VILLAGES || [];
    const buildings = this.buildings || [];
    const nearLandmark = (x, y) => {
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        const dx = x - z.x, dy = y - z.y;
        if (dx * dx + dy * dy < (z.radius + 150) * (z.radius + 150)) return true;
      }
      for (let i = 0; i < lairs.length; i++) {
        const l = lairs[i];
        const dx = x - l.x, dy = y - l.y;
        if (dx * dx + dy * dy < (l.radius + 80) * (l.radius + 80)) return true;
      }
      for (let i = 0; i < villages.length; i++) {
        if (inTown(villages[i], x, y, 60)) return true;
      }
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const x0 = b.x0 * TILE - 100, x1 = (b.x1 + 1) * TILE + 100;
        const y0 = b.y0 * TILE - 100, y1 = (b.y1 + 1) * TILE + 100;
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return true;
      }
      const dxs = x - this.spawn.x, dys = y - this.spawn.y;
      if (dxs * dxs + dys * dys < 480 * 480) return true;
      const sc = RS.STARTER_CAMP;
      if (sc) {
        const dx = x - sc.x, dy = y - sc.y;
        if (dx * dx + dy * dy < 420 * 420) return true;
      }
      const packCamps = this.packCamps || [];
      for (let i = 0; i < packCamps.length; i++) {
        const c = packCamps[i];
        const dx = x - c.x, dy = y - c.y;
        if (dx * dx + dy * dy < 380 * 380) return true;
      }
      const mobCamps = this.mobCamps || [];
      for (let i = 0; i < mobCamps.length; i++) {
        const c = mobCamps[i];
        const dx = x - c.x, dy = y - c.y;
        const rr = (c.radius || 160) + 160;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      if (BRIDGE) {
        const dx = x - BRIDGE.x, dy = y - BRIDGE.y;
        const rr = BRIDGE.length / 2 + 300;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      if (this.nearLandmark(x, y, 150)) return true;
      if (pathNear(x, y, 280)) return true;
      return false;
    }
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const cxp = gx * CELL + CELL * 0.5, cyp = gy * CELL + CELL * 0.5;
        if (!RS.Biomes.inPoly(biome.poly, cxp, cyp)) continue;
        const rng = cellRng(seed, gx, gy, 0x4d7564);
        const count = 1 + Math.floor(rng() * 2);
        for (let k = 0; k < count; k++) {
          const x = gx * CELL + rng() * CELL;
          const y = gy * CELL + rng() * CELL;
          if (!RS.Biomes.inPoly(biome.poly, x, y)) continue;
          if (nearLandmark(x, y)) continue;
          if (RIVER && this.riverNear(x, y, RIVER_HW + 20)) continue;
          const rx = 70 + rng() * 90;
          const ry = 46 + rng() * 58;
          const rot = (rng() - 0.5) * 0.8;
          pools.push({
            x: x, y: y, rx: rx, ry: ry, rot: rot,
            cs: Math.cos(rot), sn: Math.sin(rot),
          });
        }
      }
    }
  };

  // True while (x,y) sits in a slow mud pool.
  World.prototype.mudAt = function (x, y) {
    const pools = this.mudPools;
    if (!pools || !pools.length) return null;
    for (let i = 0; i < pools.length; i++) {
      const p = pools[i];
      const dx = x - p.x, dy = y - p.y;
      if (dx > p.rx + p.ry || dx < -(p.rx + p.ry) || dy > p.rx + p.ry || dy < -(p.rx + p.ry)) continue;
      const lx = dx * p.cs + dy * p.sn;
      const ly = -dx * p.sn + dy * p.cs;
      if ((lx * lx) / (p.rx * p.rx) + (ly * ly) / (p.ry * p.ry) <= 1) return p;
    }
    return null;
  };

  // Walking speed multiplier at (x,y): slow mud drags the wizard down.
  World.prototype.moveMulAt = function (x, y) {
    if (this.mudAt(x, y)) {
      const b = RS.Biomes && RS.Biomes.get ? RS.Biomes.get('mirebog') : null;
      return (b && b.speedMul) || 0.58;
    }
    return 1;
  };

  // Precompute soft ground-detail patches (pine litter, frost, dust, sand)
  // inside each biome so the ground reads differently at a glance.
  World.prototype._buildBiomeDetails = function (seed) {
    const out = this.biomePatches;
    for (let bi = 0; bi < BIOMES.length; bi++) {
      const b = BIOMES[bi];
      const specs = (b.theme && b.theme.groundPatches) || [];
      if (!specs.length) continue;
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (let i = 0; i < b.poly.length; i++) {
        const p = b.poly[i];
        if (p[0] < bx0) bx0 = p[0];
        if (p[0] > bx1) bx1 = p[0];
        if (p[1] < by0) by0 = p[1];
        if (p[1] > by1) by1 = p[1];
      }
      const rng = U.mulberry32((seed ^ (0x9e37 + bi * 7919)) >>> 0);
      const list = [];
      for (let s = 0; s < specs.length; s++) {
        const spec = specs[s];
        let made = 0, tries = 0;
        while (made < spec.count && tries < spec.count * 6) {
          tries++;
          const x = bx0 + rng() * (bx1 - bx0);
          const y = by0 + rng() * (by1 - by0);
          if (!pointInPoly(b.poly, x, y)) continue;
          if (LAKE && this.lakeNear(x, y, (LAKE.shore || 130) + 60)) continue;
          const rx = spec.rx[0] + rng() * (spec.rx[1] - spec.rx[0]);
          const ry = spec.ry[0] + rng() * (spec.ry[1] - spec.ry[0]);
          list.push({ x: x, y: y, rx: rx, ry: ry, rot: (rng() - 0.5) * 0.6, color: spec.color, alpha: spec.alpha });
          made++;
        }
      }
      out[b.id] = list;
    }
  };

  // World bounds + river + solid prop colliders (spatial hash query).
  World.prototype.isBlocked = function (x, y, r) {
    r = r || 0;
    if (x < PLAY_MARGIN + r || y < PLAY_MARGIN + r || x > WW - PLAY_MARGIN - r || y > WH - PLAY_MARGIN - r) return true;
    if (this.riverNear(x, y, r)) {
      // The bridge deck is the only walkable crossing over the channel.
      const dx = x - BRIDGE.x, dy = y - BRIDGE.y;
      const ly = -dx * BRIDGE_SIN + dy * BRIDGE_COS;
      const lx = dx * BRIDGE_COS + dy * BRIDGE_SIN;
      const okDeck = BRIDGE && Math.abs(lx) <= BRIDGE.length / 2 + 6 && Math.abs(ly) <= Math.max(8, BRIDGE.width / 2 - r * 0.35);
      if (!okDeck) return true;
    }
    if (LAKE && this.lakeNear(x, y, r)) return true;
    const gx0 = Math.max(0, Math.floor((x - r) / GRID_CELL));
    const gx1 = Math.min(GRID_COLS - 1, Math.floor((x + r) / GRID_CELL));
    const gy0 = Math.max(0, Math.floor((y - r) / GRID_CELL));
    const gy1 = Math.min(GRID_ROWS - 1, Math.floor((y + r) / GRID_CELL));
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const cell = this._grid[gy * GRID_COLS + gx];
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const c = cell[i];
          if (c.disabled) continue;
          const dx = x - c.x, dy = y - c.y;
          if (c.r !== undefined) {
            const rr = r + c.r;
            if (dx * dx + dy * dy < rr * rr) return true;
          } else {
            const reach = c.br + r;
            if (dx * dx + dy * dy > reach * reach) continue;
            const cx = x < c.x - c.w / 2 ? c.x - c.w / 2 : (x > c.x + c.w / 2 ? c.x + c.w / 2 : x);
            const cy = y < c.y - c.h / 2 ? c.y - c.h / 2 : (y > c.y + c.h / 2 ? c.y + c.h / 2 : y);
            const ex = x - cx, ey = y - cy;
            if (ex * ex + ey * ey < r * r) return true;
          }
        }
      }
    }
    return false;
  };

  // Segment blocking test for projectiles and line of sight. Walks the
  // spatial hash cells the segment touches instead of scanning every collider.
  // `skipBreakables` ignores smashable barrel/crate colliders so callers can
  // resolve a breakable hit first and then test for walls behind it.
  World.prototype.segBlocked = function (ax, ay, bx, by, skipBreakables) {
    const dx = bx - ax, dy = by - ay;
    const minx = Math.min(ax, bx), maxx = Math.max(ax, bx);
    const miny = Math.min(ay, by), maxy = Math.max(ay, by);
    const gx0 = Math.max(0, Math.floor(minx / GRID_CELL));
    const gx1 = Math.min(GRID_COLS - 1, Math.floor(maxx / GRID_CELL));
    const gy0 = Math.max(0, Math.floor(miny / GRID_CELL));
    const gy1 = Math.min(GRID_ROWS - 1, Math.floor(maxy / GRID_CELL));
    // Candidate colliders are gathered from the cells whose rectangle overlaps
    // the segment's bounding box. Each collider may appear in several cells;
    // dedupe with a stamp array.
    const stamp = this._segStamp || (this._segStamp = new Int32Array(this.colliders.length + 64));
    if (stamp.length < this.colliders.length) {
      this._segStamp = new Int32Array(this.colliders.length + 64);
    }
    const st = this._segStamp;
    const gen = (this._segGen = (this._segGen || 0) + 1);
    let hit = false;
    for (let gy = gy0; gy <= gy1 && !hit; gy++) {
      for (let gx = gx0; gx <= gx1 && !hit; gx++) {
        const cell = this._grid[gy * GRID_COLS + gx];
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const c = cell[i];
          if (c.disabled) continue;
          if (skipBreakables && c.container && c.container.breakable) continue;
          if (st[c._idx] === gen) continue;
          st[c._idx] = gen;
          if (c.r !== undefined) {
            if (segDist2(c.x, c.y, ax, ay, bx, by) < c.r * c.r) { hit = true; break; }
          } else {
            // Segment vs AABB (slab test).
            const x0 = c.x - c.w / 2, x1 = c.x + c.w / 2;
            const y0 = c.y - c.h / 2, y1 = c.y + c.h / 2;
            let t0 = 0, t1 = 1;
            if (Math.abs(dx) < 1e-6) {
              if (ax < x0 || ax > x1) continue;
            } else {
              let ta = (x0 - ax) / dx, tb = (x1 - ax) / dx;
              if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
              if (ta > t0) t0 = ta;
              if (tb < t1) t1 = tb;
              if (t0 > t1) continue;
            }
            if (Math.abs(dy) < 1e-6) {
              if (ay < y0 || ay > y1) continue;
            } else {
              let ta = (y0 - ay) / dy, tb = (y1 - ay) / dy;
              if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
              if (ta > t0) t0 = ta;
              if (tb < t1) t1 = tb;
              if (t0 > t1) continue;
            }
            hit = true;
          }
        }
      }
    }
    return hit;
  };

  // Gather colliders whose bounding boxes overlap the square around (x,y).
  // Used by enemy cover-seeking so it only looks at nearby props.
  World.prototype.nearColliders = function (x, y, radius, out) {
    out = out || [];
    out.length = 0;
    const gx0 = Math.max(0, Math.floor((x - radius) / GRID_CELL));
    const gx1 = Math.min(GRID_COLS - 1, Math.floor((x + radius) / GRID_CELL));
    const gy0 = Math.max(0, Math.floor((y - radius) / GRID_CELL));
    const gy1 = Math.min(GRID_ROWS - 1, Math.floor((y + radius) / GRID_CELL));
    const stamp = this._segStamp || (this._segStamp = new Int32Array(this.colliders.length + 64));
    const gen = (this._segGen = (this._segGen || 0) + 1);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const cell = this._grid[gy * GRID_COLS + gx];
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const c = cell[i];
          if (c.disabled) continue;
          if (stamp[c._idx] === gen) continue;
          stamp[c._idx] = gen;
          out.push(c);
        }
      }
    }
    return out;
  };

  // True when (x,y) is within `rad` px of a ruin wall base — loot lockers use
  // this to tuck themselves beside walls.
  World.prototype.isNearRuinWall = function (x, y, rad) {
    const walls = this.ruinWalls;
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (Math.abs(x - w.x) <= rad + w.halfW && Math.abs(y - w.y) <= rad) return true;
    }
    return false;
  };

  World.prototype.onFlagstone = function (x, y) {
    const patches = this.floorPatches;
    for (let i = 0; i < patches.length; i++) {
      const e = patches[i];
      if (e.kind === 'bridge') {
        const dx = x - e.x, dy = y - e.y;
        const lx = dx * e.cs + dy * e.sn;
        const ly = -dx * e.sn + dy * e.cs;
        if (Math.abs(lx) <= e.length / 2 && Math.abs(ly) <= e.width / 2) return true;
        continue;
      }
      const dx = x - e.x, dy = y - e.y;
      const lx = dx * e.cs + dy * e.sn;
      const ly = -dx * e.sn + dy * e.cs;
      const nx = lx / e.rx, ny = ly / e.ry;
      if (nx * nx + ny * ny <= 1) return true;
    }
    return false;
  };

  // Path proximity test used to keep trees/boulders off the lanes.
  function pathNear(x, y, tol) {
    const tol2 = tol * tol;
    for (let i = 0; i < PATH_SEGS.length; i++) {
      const s = PATH_SEGS[i];
      if (x < s.minx - tol || x > s.maxx + tol || y < s.miny - tol || y > s.maxy + tol) continue;
      if (segDist2(x, y, s.ax, s.ay, s.bx, s.by) < tol2) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- map
  World.prototype._buildMap = function (seed) {
    // All tiles are open forest floor; bounds keep the playable area inside
    // the tree-lined rim. Existing systems only use tileAt() for the perimeter.
    this.tiles.fill(T.ASPHALT);
  };

  // ---------------------------------------------------------------- moss
  World.prototype._buildMoss = function (seed) {
    const patches = this._mossPatches;
    const CELL = 1400;
    const cxCount = Math.ceil(WW / CELL);
    const cyCount = Math.ceil(WH / CELL);
    for (let gy = 0; gy < cyCount; gy++) {
      for (let gx = 0; gx < cxCount; gx++) {
        const rng = cellRng(seed, gx, gy, 0x51a7e5);
        const count = Math.floor(rng() * 4);
        for (let k = 0; k < count; k++) {
          const x = gx * CELL + rng() * CELL;
          const y = gy * CELL + rng() * CELL;
          const r = 170 + rng() * 240;
          patches.push({ x: x, y: y, r: r, rot: rng() * TAU, dark: rng() < 0.55 });
        }
      }
    }
  };

  // ---------------------------------------------------------------- props
  World.prototype._addProp = function (key, x, y, scale, opts) {
    opts = opts || {};
    const p = {
      _draw: 'prop',
      key: key,
      x: x,
      y: y,
      scale: scale,
      flip: !!opts.flip,
      rot: opts.rot || 0,
      sortY: y + (opts.sortOff || 0),
      solid: true,
      ruinWall: !!opts.ruinWall,
      fireType: opts.fireType || null,
      wallKind: opts.wallKind || null,
      halfW: opts.halfW || 0,
      tint: opts.tint || null,
      shadow: opts.shadow || null,
      smoke: !!opts.smoke,
      smokeBig: !!opts.smokeBig,
      fence: !!opts.fence,
      giant: !!opts.giant,
      fireOnly: !!opts.fireOnly,
      fireH: opts.fireH,
      glowMul: opts.glowMul || 1,
    };
    this.props.push(p);
    if (opts.fireType) this.fireProps.push(p);
    if (opts.ruinWall) this.ruinWalls.push(p);
    if (opts.fence) this.fenceProps.push(p);
    return p;
  };

  World.prototype._addWall = function (key, x, y, scale, kind, opts) {
    opts = opts || {};
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    const artW = a ? a.w * scale : 150;
    const visW = a ? a.w * scale * WALL_ART_MUL : 150;
    let w, h, cy;
    if (kind === 'long') {
      w = artW * 0.66; h = 34; cy = y - 10;
    } else if (kind === 'low') {
      w = artW * 0.6; h = 28; cy = y - 8;
    } else {
      w = artW * 0.5; h = 36; cy = y - 10;
    }
    this._addProp(key, x, y, scale * WALL_ART_MUL, {
      flip: opts.flip,
      rot: opts.rot || 0,
      tint: opts.tint || null,
      ruinWall: true,
      wallKind: kind,
      halfW: w / 2,
      shadow: opts.shadow || { rx: visW * 0.38, ry: 13, ox: 2, oy: 4, alpha: 0.34 },
    });
    this._addCollider({ x: x, y: cy, w: w, h: h, br: Math.hypot(w, h) / 2 });
  };

  World.prototype._addPillar = function (key, x, y, scale, opts) {
    opts = opts || {};
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    const artW = a ? a.w * scale : 70;
    const r = opts.r !== undefined ? opts.r : Math.max(12, artW * 0.24);
    this._addProp(key, x, y, scale, {
      flip: opts.flip,
      rot: opts.rot || 0,
      tint: opts.tint || null,
      sortOff: opts.sortOff || 0,
      shadow: opts.shadow || { rx: artW * 0.34, ry: 12, ox: 2, oy: 4, alpha: 0.32 },
    });
    if (!opts.noCollider) this._addCollider({ x: x, y: y - 6, r: r });
  };

  // A ruined stone gateway arch with two pier colliders.
  World.prototype._addArch = function (x, y, scale, opts) {
    opts = opts || {};
    const s = scale || 1;
    const rot = opts.rot || 0;
    this._addProp('props/ruin-arch', x, y, s, {
      rot: rot,
      tint: opts.tint || null,
      shadow: opts.shadow || { rx: 86 * s, ry: 16, ox: 2, oy: 5, alpha: 0.32 },
    });
    if (!opts.noCollider) {
      const c = Math.cos(rot), sn = Math.sin(rot);
      for (let side = -1; side <= 1; side += 2) {
        this._addCollider({
          x: x + c * side * 78 * s,
          y: y + sn * side * 78 * s - 4,
          r: 25 * s,
        });
      }
    }
  };

  World.prototype._addTree = function (key, x, y, scale, r, flip, opts) {
    opts = opts || {};
    scale *= TREE_SCALE_MUL;
    const base = key === 'props/tree-oak' ? 62 : (key === 'props/tree-pine-2' ? 33 : (key === 'props/tree-dead' ? 34 : 27));
    const f = scale / 0.44;
    this._addProp(key, x, y, scale, {
      flip: flip,
      tint: opts.tint || null,
      giant: opts.giant,
      shadow: { rx: base * f, ry: base * 0.36 * f, ox: 3, oy: 5, alpha: 0.36 },
    });
    this._addCollider({ x: x, y: y - 4, r: r });
  };

  World.prototype._addBoulder = function (key, x, y, scale, flip, opts) {
    opts = opts || {};
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    const artW = a ? a.w * scale : 130;
    const visW = artW * BOULDER_ART_MUL;
    this._addProp(key, x, y, scale * BOULDER_ART_MUL, {
      flip: flip,
      tint: opts.tint || null,
      shadow: { rx: visW * 0.44, ry: 16, ox: 2, oy: 5, alpha: 0.34 },
    });
    this._addCollider({ x: x, y: y - 8, r: Math.max(20, artW * 0.29) });
  };

  World.prototype._addFire = function (key, x, y, scale, fireType, artMul, opts) {
    opts = opts || {};
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    const artW = a ? a.w * scale : 110;
    const mul = artMul || 1;
    const visW = artW * mul;
    this._addProp(key, x, y, scale * mul, {
      fireType: fireType,
      fireOnly: !!opts.fireOnly,
      fireH: opts.fireH,
      glowMul: opts.glowMul,
      smoke: opts.smoke,
      smokeBig: opts.smokeBig,
      tint: opts.tint || null,
      shadow: opts.fireOnly ? null : (opts.shadow || { rx: visW * 0.36, ry: 12, ox: 0, oy: 4, alpha: 0.3 }),
    });
    if (!opts.noCollider) {
      this._addCollider({ x: x, y: y - 4, r: opts.r !== undefined ? opts.r : Math.max(12, artW * 0.16) });
    }
    if (fireType === 'campfire') {
      // Safe rest spot: a warm circle around the stone-ring campfire.
      this.campfires.push({ x: x, y: y, r: opts.safeR !== undefined ? opts.safeR : Math.max(128, visW * 1.2) });
    }
  };

  // Returns the campfire whose safe rest radius covers (x, y) (expanded by
  // optional `pad`), or null. Campfires are safe spots: resting restores HP
  // and nearby camp enemies will not follow the player onto one.
  World.prototype.campfireAt = function (x, y, pad) {
    const extra = pad || 0;
    for (let i = 0; i < this.campfires.length; i++) {
      const f = this.campfires[i];
      const rr = f.r + extra;
      const dx = x - f.x, dy = y - f.y;
      if (dx * dx + dy * dy <= rr * rr) return f;
    }
    return null;
  };

  // True when a point sits at least `pad` px clear of all road lanes (used by
  // dead-tree grove props so flanking trees never land on the lane).
  function roadClear(x, y, pad) {
    return !pathNear(x, y, pad);
  }

  // ---- lane fences (rustic wooden post-and-rail segments) ----
  World.prototype._addFencePiece = function (x, y, rot) {
    this._addProp('props/wood-fence', x, y, 1, {
      rot: rot || 0,
      fence: true,
      shadow: FENCE_SHADOW,
    });
    this._addCollider({ x: x, y: y - 12, r: FENCE_COLLIDER_R });
  };

  World.prototype._buildFences = function () {
    for (let i = 0; i < FENCE_RUNS.length; i++) {
      const run = FENCE_RUNS[i];
      const pts = run.pts;
      if (!pts || run.seg + 1 >= pts.length) continue;
      const a = pts[run.seg], b = pts[run.seg + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len, uy = dy / len;
      const nx = -uy, ny = ux;
      // The fence segment's local +X runs along the lane.
      const rot = Math.atan2(uy, ux);
      for (let k = 0; k < run.count; k++) {
        const s = (k + 0.5) * FENCE_SPACING;
        for (let side = -1; side <= 1; side += 2) {
          this._addFencePiece(
            a[0] + ux * s + nx * FENCE_OFFSET * side,
            a[1] + uy * s + ny * FENCE_OFFSET * side,
            rot
          );
        }
      }
    }
  };

  // ---- far-visible landmarks (real 3D structures) ----
  World.prototype._buildWatchtower = function (lm) {
    const x = lm.x, y = lm.y;
    // A tall round stone keep with a crenellated parapet and a lit beacon bowl
    // at its crown.
    this._addProp('props/watchtower', x, y, 1, {
      shadow: { rx: 120, ry: 26, ox: 4, oy: 8, alpha: 0.36 },
    });
    this._addCollider({ x: x, y: y - 4, r: 98 });
    // Beacon flame at the crown (fire-only anchor; the tower mesh holds the bowl).
    this._addFire('props/brazier', x, y, 0.9, 'brazier', 1, {
      fireOnly: true, fireH: 466, glowMul: 2.6, smoke: true, noCollider: true,
    });
    this.landmarkFx.push({ type: 'tower', x: x, y: y, topY: y - 590, name: lm.name });
  };

  World.prototype._buildDeadTree = function (lm) {
    const pale = { color: '#a49e86', alpha: 0.22 };
    const x = lm.x, y = lm.y;
    let ux = 0, uy = 1;
    if (lm.trail && lm.trail.length >= 2) {
      const a = lm.trail[lm.trail.length - 2], b = lm.trail[lm.trail.length - 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len > 0) { ux = dx / len; uy = dy / len; }
    }
    const nx = -uy, ny = ux;
    // The giant pale dead tree is the focal landmark.
    this._addTree('props/tree-dead', x, y, 1.08, 70, false, { tint: pale, giant: true });
    // Smaller dead trees flank it. Candidate spots sit well clear of every
    // lane so crowns never hang over a road; the first two clear spots win.
    const treeSpots = [
      [x + nx * 280, y + ny * 280],
      [x - nx * 280, y - ny * 280],
      [x + nx * 270 + ux * 150, y + ny * 270 + uy * 150],
      [x - nx * 270 + ux * 150, y - ny * 270 + uy * 150],
    ];
    const treeScale = [0.62, 0.56];
    let treesPlaced = 0;
    for (let i = 0; i < treeSpots.length && treesPlaced < 2; i++) {
      const sp = treeSpots[i];
      if (!roadClear(sp[0], sp[1], 250)) continue;
      this._addTree('props/tree-dead', sp[0], sp[1], treeScale[treesPlaced], 18, treesPlaced === 1, { tint: pale });
      treesPlaced++;
    }
    // Weathered boulders at the roots.
    const rockTint = { color: '#7a7564', alpha: 0.25 };
    const rockSpots = [
      [x + nx * 200, y + ny * 200],
      [x - nx * 200, y - ny * 200],
      [x + nx * 250 + ux * 90, y + ny * 250 + uy * 90],
      [x - nx * 250 + ux * 90, y - ny * 250 + uy * 90],
      [x + ux * 220, y + uy * 220],
    ];
    let rocksPlaced = 0;
    for (let i = 0; i < rockSpots.length && rocksPlaced < 2; i++) {
      const sp = rockSpots[i];
      if (!roadClear(sp[0], sp[1], 180)) continue;
      this._addBoulder('props/rocks-mossy-boulders', sp[0], sp[1], rocksPlaced === 0 ? 0.52 : 0.48, rocksPlaced === 1, { tint: rockTint });
      rocksPlaced++;
    }
  };

  World.prototype._buildShrine = function (lm) {
    const x = lm.x, y = lm.y;
    // An open-air stone shrine: stepped dais, four columns, a golden pediment
    // with a sun emblem and a glowing altar bowl (flame-only anchor).
    this._addProp('props/shrine', x, y, 1, {
      shadow: { rx: 150, ry: 24, ox: 4, oy: 8, alpha: 0.34 },
    });
    // Back wall and front column colliders; the altar bowl gets a small one.
    this._addCollider({ x: x, y: y - 85, w: 240, h: 40, br: Math.hypot(240, 40) / 2 });
    this._addCollider({ x: x - 98, y: y + 24, r: 24 });
    this._addCollider({ x: x + 98, y: y + 24, r: 24 });
    this._addFire('props/brazier', x, y + 14, 0.5, 'brazier', 1, {
      fireOnly: true, fireH: 122, glowMul: 2.4, r: 28,
    });
    // Braziers flanking the approach steps.
    this._addFire('props/brazier', x - 132, y + 158, 0.28, 'brazier');
    this._addFire('props/brazier', x + 132, y + 158, 0.28, 'brazier');
    this.landmarkFx.push({ type: 'shrine', x: x, y: y, color: lm.glow || '#ffd98a', name: lm.name });
  };

  World.prototype._buildSignalFire = function (lm) {
    const x = lm.x, y = lm.y;
    // A great stone-ringed pyre with carved standing stones and a timber
    // tripod; a big flame + warm glow marks it from across the woods.
    this._addProp('props/signal-fire', x, y, 1, {
      shadow: { rx: 105, ry: 22, ox: 3, oy: 7, alpha: 0.34 },
    });
    this._addCollider({ x: x, y: y - 4, r: 86 });
    this._addFire('props/campfire-stone-ring', x, y, 1.1, 'campfire', CAMPFIRE_ART_MUL, {
      fireOnly: true, fireH: 46, glowMul: 2.8, smoke: true, smokeBig: true, noCollider: true, safeR: 300,
    });
    this.landmarkFx.push({ type: 'signal_fire', x: x, y: y, name: lm.name });
  };

  World.prototype._buildCaveEntrance = function (cv) {
    const kind = cv.kind || 'cave';
    const x = cv.x, y = cv.y;
    const key = kind === 'mine' ? 'props/mine-entrance'
      : (kind === 'crypt' ? 'props/crypt-entrance' : 'props/cave-mouth');
    // Real 3D entrance facade: rock mouth, stone crypt portal or timber mine adit.
    this._addProp(key, x, y, 1, {
      shadow: { rx: 140, ry: 26, ox: 3, oy: 7, alpha: 0.36 },
    });
    // Block the dark recess behind the mouth and the rock jambs/columns.
    this._addCollider({ x: x, y: y - 44, w: 240, h: 64, br: Math.hypot(240, 64) / 2 });
    this._addCollider({ x: x - 150, y: y - 10, r: 44 });
    this._addCollider({ x: x + 150, y: y - 10, r: 44 });
    if (kind === 'mine') {
      // Timber adit posts on either side of the opening.
      this._addCollider({ x: x - 82, y: y - 2, r: 22 });
      this._addCollider({ x: x + 82, y: y - 2, r: 22 });
    }

    // Brazier sits beside the trail end, clear of the road.
    let ux = 0, uy = -1;
    if (cv.trail && cv.trail.length >= 2) {
      const a = cv.trail[cv.trail.length - 2], b = cv.trail[cv.trail.length - 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len > 0) { ux = dx / len; uy = dy / len; }
    }
    const nx = -uy, ny = ux;
    this._addFire('props/brazier', x + nx * 130 + ux * 20, y + ny * 130 + uy * 20, 0.34, 'brazier', 1, { smoke: true });
    this.landmarkFx.push({ type: 'cave', kind: kind, x: x, y: y, color: cv.glow || '#7fd4ff', name: cv.name });
  };

  World.prototype._buildCrossroads = function () {
    const crosses = this.crossroads || [];
    for (let i = 0; i < crosses.length; i++) {
      const c = crosses[i];
      // A carved timber signpost with two arrow boards pointing along the lanes.
      this._addProp('props/signpost', c.x, c.y, 1, {
        rot: (i % 2 === 0) ? 0 : 0.22,
        shadow: { rx: 44, ry: 12, ox: 2, oy: 4, alpha: 0.3 },
      });
      this._addCollider({ x: c.x, y: c.y - 6, r: 16 });
    }
  };

  // True when a tree/boulder can be placed at (x,y) without crowding the
  // river, bridge, zones, spawn, camps, villages, ruin yards, lanes or pads.
  World.prototype._landmarkClear = function (x, y, pad) {
    pad = pad || 0;
    if (x < 130 || y < 130 || x > WW - 130 || y > WH - 130) return false;
    if (RIVER && x > RIVER_MINX - pad && x < RIVER_MAXX + pad && y > RIVER_MINY - pad && y < RIVER_MAXY + pad) {
      if (this.riverNear(x, y, RIVER_SHORE + pad)) return false;
    }
    if (BRIDGE) {
      const dx = x - BRIDGE.x, dy = y - BRIDGE.y;
      const rr = BRIDGE.length / 2 + 95 + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    const zones = this.zones || [];
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const dx = x - z.x, dy = y - z.y;
      const rr = z.radius + 110 + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    const lairs = this.bossLairs || [];
    for (let i = 0; i < lairs.length; i++) {
      const l = lairs[i];
      const dx = x - l.x, dy = y - l.y;
      const rr = l.radius + 80 + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    {
      const dx = x - this.spawn.x, dy = y - this.spawn.y;
      const rr = 430 + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    const camps = this.packCamps || [];
    for (let i = 0; i < camps.length; i++) {
      const c = camps[i];
      const dx = x - c.x, dy = y - c.y;
      const rr = 205 + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    // Mob camps, dens, ruin guards and guard posts are kept clear of trees
    // and boulders too, so every camp sits in its own open pocket.
    const mobCamps = this.mobCamps || [];
    for (let i = 0; i < mobCamps.length; i++) {
      const c = mobCamps[i];
      const dx = x - c.x, dy = y - c.y;
      const rr = (c.radius || 160) + 70 + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    const villages = RS.VILLAGES || [];
    for (let i = 0; i < villages.length; i++) {
      if (inTown(villages[i], x, y, 90 + pad)) return false;
    }
    const buildings = this.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const x0 = b.x0 * TILE - 130 - pad, x1 = (b.x1 + 1) * TILE + 130 + pad;
      const y0 = b.y0 * TILE - 130 - pad, y1 = (b.y1 + 1) * TILE + 130 + pad;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return false;
    }
    if (LAKE && this.lakeNear(x, y, (LAKE.shore || 130) + pad)) return false;
    if (this.mudAt && this.mudAt(x, y)) return false;
    const frags = this.ruinFragments || [];
    for (let i = 0; i < frags.length; i++) {
      const f = frags[i];
      const dx = x - f.x, dy = y - f.y;
      const rr = 130 + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    const cliffs = this.cliffProps || [];
    for (let i = 0; i < cliffs.length; i++) {
      const c = cliffs[i];
      const dx = x - c.x, dy = y - c.y;
      const rr = c.r + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    if (pathNear(x, y, 145 + pad)) return false;
    if (this.nearLandmark(x, y, pad)) return false;
    const fences = this.fenceProps || [];
    for (let i = 0; i < fences.length; i++) {
      const f = fences[i];
      const dx = x - f.x, dy = y - f.y;
      const rr = 72 + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    if (this.onFlagstone(x, y)) return false;
    return true;
  };

  World.prototype._buildProps = function (seed) {
    const rng = U.mulberry32((seed ^ 0x2c1b3c6d) >>> 0);
    this._buildFloorPatches(rng);

    // ---- ruin yards around the five building footprints ----
    const yardCenters = [];
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      const rx0 = b.x0 * TILE;
      const ry0 = b.y0 * TILE;
      const rx1 = (b.x1 + 1) * TILE;
      const ry1 = (b.y1 + 1) * TILE;
      const rw = rx1 - rx0;
      const backY = ry0 + 26;

      this._addWall('props/ruin-wall-corner', rx0 + 46, ry0 + 44, WALL_SCALE * 1.02, 'corner', { flip: false });
      this._addWall('props/ruin-wall-corner', rx1 - 46, ry0 + 44, WALL_SCALE * 1.02, 'corner', { flip: true });

      const isLow = rng() < 0.28;
      const key = isLow ? 'props/ruin-wall-low' : 'props/ruin-wall-long';
      this._addWall(key, rx0 + rw * 0.5 + (rng() - 0.5) * 10, backY + (rng() - 0.5) * 8,
        WALL_SCALE * (isLow ? 0.94 : 1), isLow ? 'low' : 'long', { flip: rng() < 0.5 });

      this._addPillar('props/ruin-pillar-tall', rx0 + 70, ry1 - 34, PILLAR_TALL_SCALE);
      this._addPillar('props/ruin-pillar-tall', rx1 - 70, ry1 - 34, PILLAR_TALL_SCALE);

      // A crumbling stone gateway arch marks the front entrance of the yard.
      this._addArch(rx0 + rw * 0.5, ry1 - 42, 0.95, {
        rot: 0,
        shadow: { rx: 84, ry: 18, ox: 3, oy: 6, alpha: 0.32 },
      });

      this._addBoulder('props/rocks-mossy-boulders', rx0 - 30 + (rng() - 0.5) * 14, ry0 + 100 + (rng() - 0.5) * 16, 0.36 + rng() * 0.06, rng() < 0.5);
      this._addBoulder('props/rocks-mossy-boulders', rx1 + 30 + (rng() - 0.5) * 14, ry0 + 120 + (rng() - 0.5) * 16, 0.36 + rng() * 0.06, rng() < 0.5);

      yardCenters.push({ x: rx0 + rw * 0.5, y: ry1 + 100, scale: 0.36 });
    }

    // ---- OSRS-style walled towns ------------------------------------------
    // Each town is a cobbled square ringed by timber-framed inn/tavern,
    // smithy (forge + anvil), guardhouse or chapel, cottages and market stalls,
    // enclosed by a low stone curtain wall with round corner towers and open
    // road gates. All collision footprints match the 3D meshes in scene3d.js.
    const towns = this.townLayouts || [];
    const T = RS.TOWN || {};
    const fp = T.footprints || {};
    const shadowByKey = {
      'props/town-inn-saw': { rx: 176, ry: 28, ox: 5, oy: 9, alpha: 0.34 },
      'props/town-inn-fish': { rx: 176, ry: 28, ox: 5, oy: 9, alpha: 0.34 },
      'props/town-guardhouse': { rx: 166, ry: 26, ox: 5, oy: 9, alpha: 0.34 },
      'props/town-chapel': { rx: 162, ry: 26, ox: 5, oy: 9, alpha: 0.34 },
      'props/town-smithy': { rx: 160, ry: 26, ox: 5, oy: 9, alpha: 0.34 },
      'props/town-stall-produce': { rx: 54, ry: 15, ox: 2, oy: 5, alpha: 0.3 },
      'props/town-stall-fish': { rx: 54, ry: 15, ox: 2, oy: 5, alpha: 0.3 },
      'props/town-stall-cloth': { rx: 54, ry: 15, ox: 2, oy: 5, alpha: 0.3 },
      'props/town-stall-goods': { rx: 54, ry: 15, ox: 2, oy: 5, alpha: 0.3 },
      'props/town-bench': { rx: 34, ry: 11, ox: 2, oy: 4, alpha: 0.3 },
      'props/town-lamppost': { rx: 15, ry: 9, ox: 2, oy: 4, alpha: 0.28 },
    };
    for (let ti = 0; ti < towns.length; ti++) {
      const layout = towns[ti];
      const v = layout.v;
      const vx = v.x, vy = v.y;
      // Curtain-wall segment colliders (between gate piers).
      for (let i = 0; i < layout.wallRuns.length; i++) {
        const r = layout.wallRuns[i];
        if (r.side === 'S' || r.side === 'N') {
          const len = r.x1 - r.x0;
          if (len <= 0) continue;
          this._addCollider({
            x: vx + (r.x0 + r.x1) / 2, y: r.y,
            w: len, h: layout.wallTh + 2,
            br: Math.hypot(len, layout.wallTh + 2) / 2,
          });
        } else {
          const len = r.y1 - r.y0;
          this._addCollider({
            x: r.x, y: vy + (r.y0 + r.y1) / 2,
            w: layout.wallTh + 2, h: len,
            br: Math.hypot(layout.wallTh + 2, len) / 2,
          });
        }
      }
      // Round corner towers.
      for (let i = 0; i < layout.towers.length; i++) {
        const tw = layout.towers[i];
        this._addCollider({ x: tw.x, y: tw.y, r: layout.towerR - 2 });
      }
      // Gate piers, their lanterns, and the flanking braziers just outside.
      for (let gi = 0; gi < layout.gates.length; gi++) {
        const g = layout.gates[gi];
        for (let p = 0; p < g.piers.length; p++) {
          const pier = g.piers[p];
          this._addCollider({
            x: pier.x, y: pier.y,
            w: g.pierW, h: g.pierD,
            br: Math.hypot(g.pierW, g.pierD) / 2,
          });
          this.townLights.push({
            x: pier.x, y: pier.y, h: layout.pierH + 16, r: 92,
            color: '#ffd98a', kind: 'lantern',
            ph: ti * 1.7 + p * 2.1 + gi * 1.3,
          });
        }
        const gy = g.dir === 'north' ? vy - layout.H - 48 : vy + layout.H + 48;
        const bxOff = 166;
        this._addFire('props/brazier', vx + g.cx - bxOff, gy, 0.34, 'brazier');
        this._addFire('props/brazier', vx + g.cx + bxOff, gy, 0.34, 'brazier');
      }
      // Well or fountain at the heart of the cobbled square.
      if (v.fountain) {
        const f = v.fountain;
        const fx = vx + f.x, fy = vy + f.y;
        const fpt = fp[f.key] || { r: 48 };
        this._addProp(f.key, fx, fy, 1, {
          rot: 0,
          shadow: { rx: 54, ry: 16, ox: 2, oy: 6, alpha: 0.34 },
        });
        this._addCollider({ x: fx, y: fy, r: fpt.r });
        this.townLights.push({
          x: fx, y: fy, h: f.key === 'props/town-fountain' ? 64 : 44,
          r: 128, color: f.key === 'props/town-fountain' ? '#8fe6ff' : '#ffe2a4',
          kind: f.key === 'props/town-fountain' ? 'fountain' : 'well',
          ph: ti * 2.3,
        });
      }
      // Town campfire: the safe-rest spot in the cobbled square.
      if (v.campfire) {
        const cf = v.campfire;
        this._addFire('props/campfire-stone-ring', vx + cf.x, vy + cf.y,
          cf.scale || 0.38, 'campfire', CAMPFIRE_ART_MUL, { smoke: true, safeR: 110 });
      }
      // Buildings: inn/tavern, smithy, guardhouse/chapel and cottages.
      const buildings = v.buildings || [];
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi];
        const rot = townFaceRot(b.face || 'south');
        const bx = vx + b.x, by = vy + b.y;
        const fpt = fp[b.key] || { hw: 150, hd: 115 };
        this._addProp(b.key, bx, by, 1, {
          rot: rot,
          shadow: shadowByKey[b.key] || { rx: 150, ry: 26, ox: 4, oy: 8, alpha: 0.34 },
        });
        const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
        const halfW = fpt.hw * cs + fpt.hd * sn;
        const halfD = fpt.hw * sn + fpt.hd * cs;
        this._addCollider({
          x: bx, y: by, w: halfW * 2, h: halfD * 2,
          br: Math.hypot(halfW * 2, halfD * 2) / 2,
        });
        // Smithy forge hearth: flame-only anchor matched to the 3D forge bowl
        // at local (-82, 92) on the building (front-left as it faces the square).
        if (b.key === 'props/town-smithy') {
          const lx = -82, lz = 88;
          const fx = bx + lx * Math.cos(rot) - lz * Math.sin(rot);
          const fy = by + lx * Math.sin(rot) + lz * Math.cos(rot);
          this._addFire('props/brazier', fx, fy, 0.7, 'brazier', 1, {
            fireOnly: true, noCollider: true, fireH: 47, glowMul: 1.6,
          });
        } else if (b.key === 'props/town-inn-saw' || b.key === 'props/town-inn-fish') {
          // Warm door lantern over the tavern entrance (local 54, 126).
          const lx = 54, lz = 126;
          const fx = bx + lx * Math.cos(rot) - lz * Math.sin(rot);
          const fy = by + lx * Math.sin(rot) + lz * Math.cos(rot);
          this.townLights.push({
            x: fx, y: fy, h: 110, r: 74, color: '#ffd98a', kind: 'lantern',
            ph: ti * 1.9 + bi * 1.3,
          });
        }
      }
      // Wooden market stalls with colourful cloth awnings.
      const stalls = v.stalls || [];
      for (let si = 0; si < stalls.length; si++) {
        const s = stalls[si];
        const rot = townFaceRot(s.face || 'south');
        const sx = vx + s.x, sy = vy + s.y;
        const fpt = fp[s.key] || { hw: 55, hd: 46 };
        this._addProp(s.key, sx, sy, 1, {
          rot: rot,
          shadow: shadowByKey[s.key] || { rx: 54, ry: 15, ox: 2, oy: 5, alpha: 0.3 },
        });
        const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
        const halfW = fpt.hw * cs + fpt.hd * sn;
        const halfD = fpt.hw * sn + fpt.hd * cs;
        this._addCollider({
          x: sx, y: sy, w: halfW * 2, h: halfD * 2,
          br: Math.hypot(halfW * 2, halfD * 2) / 2,
        });
      }
      // Wooden benches around the square.
      const benches = v.benches || [];
      for (let bi = 0; bi < benches.length; bi++) {
        const b = benches[bi];
        const rot = townFaceRot(b.face || 'north');
        const bx = vx + b.x, by = vy + b.y;
        const fpt = fp['props/town-bench'] || { hw: 40, hd: 16 };
        this._addProp('props/town-bench', bx, by, 1, {
          rot: rot,
          shadow: shadowByKey['props/town-bench'],
        });
        const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
        const halfW = fpt.hw * cs + fpt.hd * sn;
        const halfD = fpt.hw * sn + fpt.hd * cs;
        this._addCollider({
          x: bx, y: by, w: halfW * 2, h: halfD * 2,
          br: Math.hypot(halfW * 2, halfD * 2) / 2,
        });
      }
      // Warm lampposts at the corners of the cobbled square.
      const lamps = v.lamps || [];
      for (let li = 0; li < lamps.length; li++) {
        const l = lamps[li];
        const lx = vx + l.x, ly = vy + l.y;
        this._addProp('props/town-lamppost', lx, ly, 1, {
          rot: (li % 2) ? Math.PI / 2 : -Math.PI / 2,
          shadow: shadowByKey['props/town-lamppost'],
        });
        this._addCollider({ x: lx, y: ly, r: 10 });
        this.townLights.push({
          x: lx, y: ly, h: 90, r: 96, color: '#ffd98a', kind: 'lantern',
          ph: ti * 3.1 + li * 1.6,
        });
      }
    }

    // ---- spawn clearing ruins: four wall fragments + two tall gate pillars ----
    const sp = this.spawn;
    this._addWall('props/ruin-wall-long', sp.x - 447, sp.y - 200, WALL_SCALE, 'long', { flip: false });
    this._addWall('props/ruin-wall-long', sp.x + 447, sp.y - 180, WALL_SCALE, 'long', { flip: true });
    this._addWall('props/ruin-wall-low', sp.x - 412, sp.y + 215, WALL_SCALE * 0.94, 'low', { flip: false });
    this._addWall('props/ruin-wall-corner', sp.x + 388, sp.y + 250, WALL_SCALE * 1.02, 'corner', { flip: false });
    this._addPillar('props/ruin-pillar-tall', sp.x - 527, sp.y - 40, PILLAR_TALL_SCALE);
    this._addPillar('props/ruin-pillar-tall', sp.x + 523, sp.y - 20, PILLAR_TALL_SCALE);

    // ---- far-visible landmarks, cave entrances, crossroads and funnel walls ----
    const lms = this.landmarks || [];
    for (let i = 0; i < lms.length; i++) {
      const lm = lms[i];
      if (lm.kind === 'tower') this._buildWatchtower(lm);
      else if (lm.kind === 'dead_tree') this._buildDeadTree(lm);
      else if (lm.kind === 'shrine') this._buildShrine(lm);
      else if (lm.kind === 'signal_fire') this._buildSignalFire(lm);
    }
    for (let i = 0; i < this.caveEntrances.length; i++) this._buildCaveEntrance(this.caveEntrances[i]);
    this._buildCrossroads();
    this._buildFences();

    // ---- dense forest rim along all four edges (biome-flavoured tree mix) ----
    const theme = this.region.theme || {};
    const biomeAt = (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at : function () { return null; };
    const borderKinds = theme.rimKinds || [
      { key: 'props/tree-pine', r: 12, w: 3 },
      { key: 'props/tree-pine-2', r: 15, w: 3 },
      { key: 'props/tree-oak', r: 22, w: 2 },
      { key: 'props/tree-dead', r: 13, w: 1 },
    ];
    const rim = (x, y) => {
      if (RIVER && this.riverNear(x, y, RIVER_HW + 30)) return;
      const b = biomeAt(x, y);
      const kinds = (b && b.theme && b.theme.rimKinds) ? b.theme.rimKinds : borderKinds;
      const k = pickWeightedKind(rng, kinds);
      const s = k.key === 'props/tree-oak' ? 0.42 + rng() * 0.08 : 0.38 + rng() * 0.09;
      const tint = k.tint ? { color: k.tint, alpha: k.tintAlpha || 0.25 } : null;
      this._addTree(k.key, x, y, s, k.r, rng() < 0.5, tint ? { tint: tint } : null);
    };
    // Two staggered rows along each edge so the rim reads as a dense forest wall.
    const rimBand = 44;
    for (let row = 0; row < 2; row++) {
      const off = row === 0 ? 22 : rimBand + 24;
      for (let x = 18 + row * 20; x <= WW - 18; x += 76 + rng() * 44) {
        rim(x + (rng() - 0.5) * 24, off + (rng() - 0.5) * 26);
      }
      for (let x = 26 - row * 18; x <= WW - 26; x += 80 + rng() * 44) {
        rim(x + (rng() - 0.5) * 24, WH - off - (rng() - 0.5) * 26);
      }
    }
    for (let row = 0; row < 2; row++) {
      const off = row === 0 ? 22 : rimBand + 24;
      for (let y = 26 + row * 20; y <= WH - 26; y += 78 + rng() * 40) {
        rim(off + (rng() - 0.5) * 26, y + (rng() - 0.5) * 24);
      }
      for (let y = 30 - row * 16; y <= WH - 30; y += 80 + rng() * 40) {
        rim(WW - off - (rng() - 0.5) * 26, y + (rng() - 0.5) * 24);
      }
    }

    // ---- scattered old ruin fragments across the Ruined Haven biome ----
    // Broken wall stumps and short pillars dot the old-ruins belt so it reads
    // as one continuous ruined settlement rather than only the landmark yards.
    const fragCell = 1400;
    const fragCols = Math.ceil(WW / fragCell);
    const fragRows = Math.ceil(WH / fragCell);
    for (let gy = 0; gy < fragRows; gy++) {
      for (let gx = 0; gx < fragCols; gx++) {
        const frng = cellRng(seed, gx, gy, 0x57a1c3);
        const fx = gx * fragCell + 180 + frng() * (fragCell - 360);
        const fy = gy * fragCell + 180 + frng() * (fragCell - 360);
        const fb = biomeAt(fx, fy);
        if (!fb || fb.id !== 'ruins') continue;
        const chance = (fb.theme && fb.theme.ruinFragments !== undefined) ? fb.theme.ruinFragments : 0.6;
        if (frng() > chance) continue;
        if (!this._landmarkClear(fx, fy, 26)) continue;
        if (this.nearColliders(fx, fy, 115).length) continue;
        const r = frng();
        if (r < 0.46) {
          this._addWall('props/ruin-wall-low', fx, fy, WALL_SCALE * 0.66, 'low', { flip: frng() < 0.5 });
        } else if (r < 0.74) {
          this._addPillar('props/ruin-pillar-short', fx, fy, PILLAR_SHORT_SCALE * 0.72);
        } else if (r < 0.88) {
          this._addWall('props/ruin-wall-corner', fx, fy, WALL_SCALE * 0.72, 'corner', { flip: frng() < 0.5 });
        } else {
          // A weathered gateway arch adds variety among the scattered fragments.
          this._addArch(fx, fy, 0.82, { rot: (frng() - 0.5) * 0.5 });
        }
        this.ruinFragments.push({ x: fx, y: fy });
      }
    }

    // ---- rocky cliff outcrops with ore veins in the highlands ----
    // Stacked rock ledges and exposed rune-ore crystals dot the Frostpeak
    // foothills. They are solid (with a collider) and pushed into cliffProps
    // so copse/lone trees placed later keep clear of them.
    const cliffCell = 1150;
    const cliffCols = Math.ceil(WW / cliffCell);
    const cliffRows = Math.ceil(WH / cliffCell);
    for (let gy = 0; gy < cliffRows; gy++) {
      for (let gx = 0; gx < cliffCols; gx++) {
        const crng = cellRng(seed, gx, gy, 0x4c1ff0);
        const fx = gx * cliffCell + 140 + crng() * (cliffCell - 280);
        const fy = gy * cliffCell + 140 + crng() * (cliffCell - 280);
        const cb = biomeAt(fx, fy);
        if (!cb || cb.id !== 'highlands') continue;
        if (crng() > 0.5) continue;
        if (!this._landmarkClear(fx, fy, 80)) continue;
        const scale = 0.85 + crng() * 0.35;
        let tooClose = false;
        for (let i = 0; i < this.cliffProps.length; i++) {
          const c = this.cliffProps[i];
          const dx = fx - c.x, dy = fy - c.y;
          const rr = c.r + 195 * scale;
          if (dx * dx + dy * dy < rr * rr) { tooClose = true; break; }
        }
        if (tooClose) continue;
        // Keep clear of rim trees, boulders and other solid props so the
        // rock mass never grows through existing colliders.
        const cr = 145 * scale;
        const nearC = this.nearColliders(fx, fy, cr + 90);
        for (let i = 0; i < nearC.length; i++) {
          const c = nearC[i];
          const dx = fx - c.x, dy = fy - c.y;
          const rr = cr + (c.r || 0);
          if (dx * dx + dy * dy < rr * rr) { tooClose = true; break; }
        }
        if (tooClose) continue;
        const rot = crng() * TAU;
        this._addProp('props/cliff-outcrop', fx, fy, scale, { rot: rot });
        this._addCollider({ x: fx, y: fy - 8, r: 145 * scale });
        this.cliffProps.push({ x: fx, y: fy, r: 195 * scale });
      }
    }

    // ---- interior copses: small tree clusters on a deterministic grid ----
    const copseCell = 520;
    const copseCols = Math.ceil(WW / copseCell);
    const copseRows = Math.ceil(WH / copseCell);
    const defaultTreeKinds = [
      { key: 'props/tree-pine', r: 12, minS: 0.38, maxS: 0.46 },
      { key: 'props/tree-pine-2', r: 15, minS: 0.39, maxS: 0.48 },
      { key: 'props/tree-oak', r: 22, minS: 0.42, maxS: 0.50 },
      { key: 'props/tree-dead', r: 13, minS: 0.38, maxS: 0.46 },
    ];
    function treeKindFor(key) {
      if (key === 'props/tree-oak') return { key: key, r: 22, minS: 0.42, maxS: 0.50 };
      if (key === 'props/tree-pine-2') return { key: key, r: 15, minS: 0.39, maxS: 0.48 };
      if (key === 'props/tree-dead') return { key: key, r: 13, minS: 0.38, maxS: 0.46 };
      return { key: key, r: 12, minS: 0.38, maxS: 0.46 };
    }
    const TREE_KINDS = (theme.groveKeys && theme.groveKeys.length)
      ? theme.groveKeys.map(function (gk) { return treeKindFor(typeof gk === 'string' ? gk : gk.key); })
      : defaultTreeKinds;
    function treeKindsFor(b) {
      if (b && b.theme && b.theme.treeKinds && b.theme.treeKinds.length) return b.theme.treeKinds;
      return TREE_KINDS;
    }
    const addTreeKind = (tk, tx, ty, flip, s) => {
      const tint = tk.tint ? { color: tk.tint, alpha: tk.tintAlpha || 0.25 } : null;
      this._addTree(tk.key, tx, ty, s, tk.r, flip, tint ? { tint: tint } : null);
    };
    for (let gy = 0; gy < copseRows; gy++) {
      for (let gx = 0; gx < copseCols; gx++) {
        const crng = cellRng(seed, gx, gy, 0x9e3779b1);
        const cb = biomeAt(gx * copseCell + copseCell * 0.5, gy * copseCell + copseCell * 0.5);
        const ct = (cb && cb.theme) || theme;
        const chance = ct.copseChance !== undefined ? ct.copseChance : 0.38;
        if (crng() > chance) continue;
        const bx = gx * copseCell + 60 + crng() * (copseCell - 120);
        const by = gy * copseCell + 60 + crng() * (copseCell - 120);
        const cmin = ct.copseMin !== undefined ? ct.copseMin : 3;
        const cmax = ct.copseMax !== undefined ? ct.copseMax : 5;
        const count = cmin + Math.floor(crng() * (cmax - cmin + 1));
        for (let k = 0; k < count; k++) {
          const a = crng() * TAU;
          const d = 30 + crng() * 150;
          const tx = bx + Math.cos(a) * d;
          const ty = by + Math.sin(a) * d;
          if (!this._landmarkClear(tx, ty, 16)) continue;
          const tb = biomeAt(tx, ty);
          const tk = pickWeightedKind(crng, treeKindsFor(tb));
          const s = tk.minS + crng() * (tk.maxS - tk.minS);
          addTreeKind(tk, tx, ty, crng() < 0.5, s);
        }
      }
    }

    // ---- scattered lone trees and boulders for forest texture ----
    for (let i = 0; i < 620; i++) {
      const tx = 150 + rng() * (WW - 300);
      const ty = 150 + rng() * (WH - 300);
      if (!this._landmarkClear(tx, ty, 8)) continue;
      const b = biomeAt(tx, ty);
      const bt = (b && b.theme) || theme;
      const chance = bt.loneTreeChance !== undefined ? bt.loneTreeChance : 0.7;
      if (rng() > chance) continue;
      const tk = pickWeightedKind(rng, treeKindsFor(b));
      const s = tk.minS + rng() * (tk.maxS - tk.minS);
      addTreeKind(tk, tx, ty, rng() < 0.5, s);
    }
    for (let i = 0; i < 420; i++) {
      const bx = 150 + rng() * (WW - 300);
      const by = 150 + rng() * (WH - 300);
      if (!this._landmarkClear(bx, by, 6)) continue;
      const b = biomeAt(bx, by);
      const bt = (b && b.theme) || theme;
      const chance = bt.boulderChance !== undefined ? bt.boulderChance : 0.42;
      if (rng() > chance) continue;
      const sMin = bt.boulderMinS !== undefined ? bt.boulderMinS : 0.26;
      const sMax = bt.boulderMaxS !== undefined ? bt.boulderMaxS : 0.4;
      const tint = bt.boulderTint ? { color: bt.boulderTint, alpha: bt.boulderTintAlpha || 0.2 } : null;
      const opts = tint ? { tint: tint } : null;
      this._addBoulder('props/rocks-mossy-boulders', bx, by, sMin + rng() * (sMax - sMin), rng() < 0.5, opts);
      // Rocky highlands: boulders gather in outcrop clusters.
      if (b && b.id === 'highlands' && rng() < 0.45) {
        for (let k = 0; k < 2; k++) {
          const ox = bx + (rng() - 0.5) * 95;
          const oy = by + (rng() - 0.5) * 75;
          if (!this._landmarkClear(ox, oy, 4)) continue;
          if (this.nearColliders(ox, oy, 42).length) continue;
          this._addBoulder('props/rocks-mossy-boulders', ox, oy, sMin + rng() * (sMax - sMin), rng() < 0.5, opts);
        }
      }
    }

    // ---- campfires: spawn clearing, ruin yards, villages ----
    this._addFire('props/campfire-stone-ring', sp.x - 152, sp.y - 80, 0.4, 'campfire', CAMPFIRE_ART_MUL, { smoke: true, smokeBig: true });
    for (let i = 0; i < yardCenters.length; i++) {
      const f = yardCenters[i];
      this._addFire('props/campfire-stone-ring', f.x, f.y, f.scale, 'campfire', CAMPFIRE_ART_MUL, { smoke: true });
    }
    // (Town campfires and gate-flanking braziers are placed in the town loop.)

    // ---- braziers: extraction approaches, bridge ends ----
    const braziers = [
      // Moon Gate approach.
      { x: 11680, y: 760, scale: 0.34 },
      { x: 12320, y: 760, scale: 0.34 },
      // Vesper Shrine approach.
      { x: 22860, y: 7770, scale: 0.34 },
      { x: 22860, y: 8230, scale: 0.34 },
      // Ashen Gate approach.
      { x: 10160, y: 15240, scale: 0.34 },
      { x: 10160, y: 15560, scale: 0.34 },
      // Westwood Gate approach.
      { x: 1520, y: 7700, scale: 0.34 },
      { x: 1680, y: 8060, scale: 0.34 },
      // Oldwood Gate approach.
      { x: 3430, y: 1110, scale: 0.34 },
      { x: 3670, y: 1150, scale: 0.34 },
      // Emberwatch Gate approach.
      { x: 21150, y: 7520, scale: 0.34 },
      { x: 21480, y: 7520, scale: 0.34 },
      // Duskwood Gate approach.
      { x: 20340, y: 13720, scale: 0.34 },
      { x: 20660, y: 13720, scale: 0.34 },
      // Mirefen Gate approach.
      { x: 15380, y: 14540, scale: 0.34 },
      { x: 15780, y: 14540, scale: 0.34 },
      // Boss lair thresholds.
      { x: 8520, y: 3520, scale: 0.34 },
      { x: 8880, y: 3520, scale: 0.34 },
      { x: 10720, y: 7120, scale: 0.34 },
      { x: 11080, y: 7120, scale: 0.34 },
      { x: 16620, y: 4520, scale: 0.34 },
      { x: 16980, y: 4520, scale: 0.34 },
    ];
    if (BRIDGE) {
      const hl = BRIDGE.length / 2, hw = BRIDGE.width / 2;
      const nx = -BRIDGE_SIN, ny = BRIDGE_COS;
      // Warm braziers flank the approach at each end of the wooden bridge
      // (the bridge mesh itself carries the stone abutments and railings).
      for (let e = -1; e <= 1; e += 2) {
        const ex = BRIDGE.x + BRIDGE_COS * hl * e;
        const ey = BRIDGE.y + BRIDGE_SIN * hl * e;
        for (let side = -1; side <= 1; side += 2) {
          this._addFire('props/brazier', ex + BRIDGE_COS * 46 * e + nx * (hw + 36) * side,
            ey + BRIDGE_SIN * 46 * e + ny * (hw + 36) * side, 0.3, 'brazier');
        }
      }
    }
    for (let i = 0; i < braziers.length; i++) {
      const b = braziers[i];
      this._addFire('props/brazier', b.x, b.y, b.scale, 'brazier');
    }

    // Sorting list for drawing.
    const list = this.props.slice();
    list.sort(function (a, b) { return a.sortY - b.sortY; });
    this.sortedProps = list;
  };

  World.prototype._buildFloorPatches = function (rng) {
    const patches = [];
    // Ruin yards: irregular flagstone pads (two overlapping ellipses per yard).
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      const x0 = b.x0 * TILE, y0 = b.y0 * TILE;
      const x1 = (b.x1 + 1) * TILE, y1 = (b.y1 + 1) * TILE;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const rw = x1 - x0, rh = y1 - y0;
      patches.push(makeEllipse(cx + (rng() - 0.5) * 24, cy + 12, rw * 0.36, rh * 0.38, (rng() - 0.5) * 0.2));
      patches.push(makeEllipse(cx + (rng() - 0.5) * 90, cy + rh * 0.14, rw * 0.24, rh * 0.24, (rng() - 0.5) * 0.4));
    }
    // Extraction wards sit on stone pads.
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      patches.push(makeEllipse(z.x, z.y, z.radius + 8, z.radius + 8, 0));
    }
    // Boss lairs sit on worn flagstone pads in the woods.
    const lairs = this.bossLairs || [];
    for (let i = 0; i < lairs.length; i++) {
      const l = lairs[i];
      patches.push(makeEllipse(l.x, l.y, l.radius * 0.86, l.radius * 0.62, 0));
    }
    // Spawn clearing flat and the starter camp pad beside it.
    patches.push(makeEllipse(this.spawn.x + 140, this.spawn.y + 190, 168, 112, 0.12));
    patches.push(makeEllipse(this.spawn.x + 10, this.spawn.y + 30, 86, 58, 0));
    const sc = RS.STARTER_CAMP;
    if (sc) patches.push(makeEllipse(sc.x, sc.y, 135, 96, 0.18));
    // Town ground pads: one wide flat ellipse per town that levels the cobbled
    // square, curtain walls and corner towers. `town: true` tells the 3D pad
    // mesh, minimap and legacy 2D pad loops to skip it (towns draw their own
    // cobblestone paving and walls).
    const towns = RS.VILLAGES || [];
    for (let i = 0; i < towns.length; i++) {
      const v = towns[i];
      const e = makeEllipse(v.x, v.y, (RS.TOWN && RS.TOWN.padR) || 720, (RS.TOWN && RS.TOWN.padR) || 720, 0);
      e.town = true;
      patches.push(e);
    }
    // Bridge deck (rotated stone deck).
    if (BRIDGE) {
      patches.push({
        kind: 'bridge', x: BRIDGE.x, y: BRIDGE.y,
        length: BRIDGE.length, width: BRIDGE.width,
        cs: BRIDGE_COS, sn: BRIDGE_SIN,
      });
    }
    // Landmark stone pads: watchtowers, lit shrines and cave mouths sit on
    // worn flagstone; signal fires clear a small stone hearth.
    const lms = this.landmarks || [];
    for (let i = 0; i < lms.length; i++) {
      const lm = lms[i];
      if (lm.kind === 'tower') patches.push(makeEllipse(lm.x, lm.y + 6, 122, 72, 0.08));
      else if (lm.kind === 'shrine') patches.push(makeEllipse(lm.x, lm.y + 6, 134, 74, 0.06));
      else if (lm.kind === 'signal_fire') patches.push(makeEllipse(lm.x, lm.y + 4, 98, 58, 0.1));
    }
    const caves = this.caveEntrances || [];
    for (let i = 0; i < caves.length; i++) {
      const cv = caves[i];
      const kind = cv.kind || 'cave';
      if (kind === 'mine') patches.push(makeEllipse(cv.x, cv.y + 8, 118, 66, 0.05));
      else if (kind === 'crypt') patches.push(makeEllipse(cv.x, cv.y + 8, 126, 68, 0.05));
      else patches.push(makeEllipse(cv.x, cv.y + 8, 104, 60, 0.05));
    }
    // Flagstone outcrops scattered through the woods, weighted by biome:
    // rocky highlands and old ruins are strewn with stone slabs, while the
    // bog and pine forest keep only a few.
    const OUTCROP_P = { highlands: 0.95, ruins: 0.9, shore: 0.55, pines: 0.32, mirebog: 0.12 };
    for (let i = 0; i < 48; i++) {
      const rngO = cellRng(this.seed, i, 7, 0x3c6ef372);
      const x = 300 + rngO() * (WW - 600);
      const y = 300 + rngO() * (WH - 600);
      const b = RS.Biomes && RS.Biomes.at ? RS.Biomes.at(x, y) : null;
      const p = b && OUTCROP_P[b.id] !== undefined ? OUTCROP_P[b.id] : 0.4;
      if (rngO() > p) continue;
      const rx = 70 + rngO() * 46, ry = 48 + rngO() * 30, rot = (rngO() - 0.5) * 0.8;
      if (RIVER && x > RIVER_MINX && x < RIVER_MAXX && this.riverNear(x, y, RIVER_SHORE + 40)) continue;
      if (LAKE && this.lakeNear(x, y, (LAKE.shore || 130) + 40)) continue;
      if (this.mudAt && this.mudAt(x, y)) continue;
      if (this.nearLandmark(x, y, 80)) continue;
      if (pathNear(x, y, 150)) continue;
      let inTownArea = false;
      for (let ti = 0; ti < towns.length; ti++) {
        if (inTown(towns[ti], x, y, 80)) { inTownArea = true; break; }
      }
      if (inTownArea) continue;
      const sizeMul = (b && b.id === 'highlands') ? 1.18 : 1;
      patches.push(makeEllipse(x, y, rx * sizeMul, ry * sizeMul, rot));
    }
    this.floorPatches = patches;
  };

  // ---------------------------------------------------------------- scatter index
  // Shadows are bucketed by grid cell so chunk rendering only looks at nearby ones.
  World.prototype._buildShadowIndex = function () {
    const buckets = this._shadowBuckets;
    function addShadow(x, y, rx, ry, alpha) {
      const gx = Math.max(0, Math.floor(x / GRID_CELL));
      const gy = Math.max(0, Math.floor(y / GRID_CELL));
      const idx = gy * GRID_COLS + gx;
      let b = buckets[idx];
      if (!b) { b = []; buckets[idx] = b; }
      b.push({ x: x, y: y, rx: rx, ry: ry, alpha: alpha });
    }
    const props = this.props;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p.shadow) continue;
      addShadow(p.x + (p.shadow.ox || 0), p.y + (p.shadow.oy || 4), p.shadow.rx, p.shadow.ry, p.shadow.alpha);
    }
    const cons = this.containers || [];
    for (let i = 0; i < cons.length; i++) {
      const con = cons[i];
      if (con.type === 'crate' || con.type === 'locker') addShadow(con.x + 2, con.y + 6, 50, 18, 0.34);
      else if (con.type === 'wreck') addShadow(con.x + 1, con.y + 5, 28, 12, 0.3);
      // Barrels, crates and key stashes are smashed/opened in play, so they
      // draw their own soft shadow with the entity rather than baking it into
      // the ground scatter chunk (which would leave a ghost shadow behind).
    }
    const nodes = this.nodes || [];
    for (let i = 0; i < nodes.length; i++) addShadow(nodes[i].x + 2, nodes[i].y + 5, 26, 10, 0.3);
  };

  // ---------------------------------------------------------------- scatter chunk rendering
  World.prototype._renderScatter = function (c, cx, cy) {
    const x0 = cx * CHUNK, y0 = cy * CHUNK;
    const x1 = Math.min(WW, x0 + CHUNK), y1 = Math.min(WH, y0 + CHUNK);
    const qx0 = x0 - SCATTER_MARGIN, qy0 = y0 - SCATTER_MARGIN;
    const qx1 = x1 + SCATTER_MARGIN, qy1 = y1 + SCATTER_MARGIN;
    c.setTransform(CHUNK_SCALE, 0, 0, CHUNK_SCALE, -x0 * CHUNK_SCALE, -y0 * CHUNK_SCALE);

    const draw = RS.Assets && RS.Assets.drawAsset ? RS.Assets.drawAsset : null;
    const shaded = RS.Assets && RS.Assets.drawShadedAsset ? RS.Assets.drawShadedAsset : null;
    const biomeAt = (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at : function () { return null; };
    const self = this;
    const seed = this.seed;
    const theme = this.region.theme || {};
    const zones = this.zones || [];

    function inZone(x, y, pad) {
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        const dx = x - z.x, dy = y - z.y;
        const rr = z.radius + pad;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      return false;
    }

    // ---- baked fire glow (additive) ----
    const fires = this.fireProps;
    for (let i = 0; i < fires.length; i++) {
      const f = fires[i];
      const radius = f.smokeBig ? 200 : (f.fireType === 'campfire' ? 150 : 78);
      const reach = radius + 10;
      if (f.x < qx0 - reach || f.x > qx1 + reach || f.y - 14 < qy0 - reach || f.y - 14 > qy1 + reach) continue;
      // Quick reject against the chunk rect itself (not the expanded query rect).
      if (f.x + reach < x0 || f.x - reach > x1 || f.y - 14 + reach < y0 || f.y - 14 - reach > y1) continue;
      c.save();
      c.globalCompositeOperation = 'lighter';
      const g = c.createRadialGradient(f.x, f.y - 14, 0, f.x, f.y - 14, radius);
      if (f.fireType === 'campfire') {
        g.addColorStop(0, 'rgba(255,176,86,0.26)');
        g.addColorStop(0.4, 'rgba(255,150,60,0.12)');
        g.addColorStop(1, 'rgba(255,130,40,0)');
      } else {
        g.addColorStop(0, 'rgba(255,200,110,0.22)');
        g.addColorStop(0.45, 'rgba(255,170,70,0.1)');
        g.addColorStop(1, 'rgba(255,150,50,0)');
      }
      c.fillStyle = g;
      c.beginPath();
      c.arc(f.x, f.y - 14, radius, 0, TAU);
      c.fill();
      c.restore();
    }

    // ---- baked shadows from nearby props / containers / nodes ----
    const shadowReach = 130;
    const sgx0 = Math.max(0, Math.floor((qx0 - shadowReach) / GRID_CELL));
    const sgx1 = Math.min(GRID_COLS - 1, Math.floor((qx1 + shadowReach) / GRID_CELL));
    const sgy0 = Math.max(0, Math.floor((qy0 - shadowReach) / GRID_CELL));
    const sgy1 = Math.min(GRID_ROWS - 1, Math.floor((qy1 + shadowReach) / GRID_CELL));
    for (let gy = sgy0; gy <= sgy1; gy++) {
      for (let gx = sgx0; gx <= sgx1; gx++) {
        const b = this._shadowBuckets[gy * GRID_COLS + gx];
        if (!b) continue;
        for (let i = 0; i < b.length; i++) {
          const s = b[i];
          const reach = Math.max(s.rx, s.ry) * 1.15;
          if (s.x + reach < x0 || s.x - reach > x1 || s.y + reach < y0 || s.y - reach > y1) continue;
          drawSoftShadow(c, s.x, s.y, s.rx, s.ry, s.alpha);
        }
      }
    }

    // ---- rubble chips around ruin walls ----
    const walls = this.ruinWalls;
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      const reach = w.halfW * 1.1 + 12;
      if (w.x + reach < x0 || w.x - reach > x1 || w.y + 16 < y0 || w.y - 16 > y1) continue;
      for (let k = 0; k < 4; k++) {
        const rr = cellRng(seed, i, k, 0x77f1a3);
        const px = w.x + (rr() - 0.5) * w.halfW * 2.1;
        const py = w.y + 2 + rr() * 10;
        const e1 = rr(), e2 = rr(), e3 = rr(), e4 = rr(), e5 = rr();
        if (px + 8 < x0 || px - 8 > x1 || py + 6 < y0 || py - 6 > y1) continue;
        c.save();
        c.fillStyle = e1 < 0.5 ? 'rgba(92,90,78,0.55)' : 'rgba(62,70,44,0.5)';
        c.beginPath();
        c.ellipse(px, py, 3 + e2 * 5, 2 + e3 * 3, e4 * TAU, 0, TAU);
        c.fill();
        c.restore();
      }
    }

    if (!draw) return;

    function bboxIntersects(m, x, y, s, flip) {
      const left = x - (flip ? (m.w - m.ax) : m.ax) * s;
      const right = x + (flip ? m.ax : (m.w - m.ax)) * s;
      const top = y - m.ay * s;
      const bottom = y + (m.h - m.ay) * s;
      return right > x0 && left < x1 && bottom > y0 && top < y1;
    }

    // ---- decal cells: biome-flavoured grass tufts / flowers / litter ----
    const dgx0 = Math.floor(qx0 / DECAL_CELL);
    const dgx1 = Math.floor(qx1 / DECAL_CELL);
    const dgy0 = Math.floor(qy0 / DECAL_CELL);
    const dgy1 = Math.floor(qy1 / DECAL_CELL);
    for (let gy = dgy0; gy <= dgy1; gy++) {
      for (let gx = dgx0; gx <= dgx1; gx++) {
        const bcx = gx * DECAL_CELL + DECAL_CELL * 0.5;
        const bcy = gy * DECAL_CELL + DECAL_CELL * 0.5;
        const b = biomeAt(bcx, bcy);
        const bt = (b && b.theme) || theme;
        const bDensity = bt.decalTotal ? Math.min(1, bt.decalTotal / 1500) : 1;
        const rng = cellRng(seed, gx, gy, 0x1b873593);
        if (rng() > DECAL_P * bDensity) continue;
        const x = gx * DECAL_CELL + 8 + rng() * (DECAL_CELL - 16);
        const y = gy * DECAL_CELL + 8 + rng() * (DECAL_CELL - 16);
        if (x < 12 || y < 12 || x > WW - 12 || y > WH - 12) continue;
        const onStone = self.onFlagstone(x, y);
        const r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng();
        const dTint = bt.decalTint;
        const dTintAlpha = bt.decalTintAlpha || 0.3;
        const tuftCut = bt.tuftCut || 0.44;
        const mixedCut = bt.mixedCut || 0.74;
        if (!onStone) {
          if (RIVER && x > RIVER_MINX && x < RIVER_MAXX && self.riverNear(x, y, RIVER_SHORE * 0.45)) continue;
          if (LAKE && self.lakeNear(x, y, (LAKE.shore || 130) * 0.5)) continue;
          if (self.mudAt(x, y)) continue;
          if (inZone(x, y, 4)) continue;
          const roll = r3;
          let key, scale;
          if (roll < tuftCut) key = DECAL_TUFTS[Math.floor(r4 * DECAL_TUFTS.length)];
          else if (roll < mixedCut) key = DECAL_MIXED[Math.floor(r4 * DECAL_MIXED.length)];
          else key = DECAL_WHITE[Math.floor(r4 * DECAL_WHITE.length)];
          scale = 0.3 + r2 * 0.42;
          const m = scatterMeta(key);
          const flip = r5 < 0.5;
          if (!bboxIntersects(m, x, y, scale, flip)) continue;
          if (dTint && shaded) shaded(c, key, dTint, dTintAlpha, x, y, scale, { flip: flip });
          else draw(c, key, x, y, scale, { flip: flip });
        } else {
          // Stone pads get sparse grass tufts tinted translucently.
          if (r3 >= 0.25) continue;
          const key = DECAL_TUFTS[Math.floor(r4 * DECAL_TUFTS.length)];
          const scale = 0.28 + r2 * 0.3;
          const m = scatterMeta(key);
          const flip = r5 < 0.5;
          if (!bboxIntersects(m, x, y, scale, flip)) continue;
          draw(c, key, x, y, scale, { flip: flip, alpha: 0.7 });
        }
      }
    }

    // ---- cover cells (flower patches, ferns, grass clumps, bushes) ----
    const cgx0 = Math.floor(qx0 / COVER_CELL);
    const cgx1 = Math.floor(qx1 / COVER_CELL);
    const cgy0 = Math.floor(qy0 / COVER_CELL);
    const cgy1 = Math.floor(qy1 / COVER_CELL);
    for (let gy = cgy0; gy <= cgy1; gy++) {
      for (let gx = cgx0; gx <= cgx1; gx++) {
        const bcx = gx * COVER_CELL + COVER_CELL * 0.5;
        const bcy = gy * COVER_CELL + COVER_CELL * 0.5;
        const b = biomeAt(bcx, bcy);
        const bt = (b && b.theme) || theme;
        const cKeys = (bt.coverKeys && bt.coverKeys.length) ? bt.coverKeys : COVER_KEYS;
        const bDensity = bt.decalTotal ? Math.min(1, bt.decalTotal / 1500) : 1;
        const rng = cellRng(seed, gx, gy, 0x2545f491);
        if (rng() > COVER_P * bDensity) continue;
        const x = gx * COVER_CELL + 10 + rng() * (COVER_CELL - 20);
        const y = gy * COVER_CELL + 10 + rng() * (COVER_CELL - 20);
        if (x < 40 || y < 40 || x > WW - 40 || y > WH - 40) continue;
        if (inZone(x, y, 10) || self.onFlagstone(x, y)) continue;
        if (RIVER && x > RIVER_MINX && x < RIVER_MAXX && self.riverNear(x, y, RIVER_SHORE + 8)) continue;
        if (LAKE && self.lakeNear(x, y, (LAKE.shore || 130) + 8)) continue;
        if (self.mudAt(x, y)) continue;
        if (self.isNearRuinWall(x, y, 30)) continue;
        const r2 = rng(), r3 = rng(), r4 = rng();
        let weightSum = 0;
        for (let k = 0; k < cKeys.length; k++) weightSum += cKeys[k].weight || 1;
        let r = r2 * weightSum;
        let pickIdx = cKeys.length - 1;
        for (let k = 0; k < cKeys.length; k++) {
          r -= (cKeys[k].weight || 1);
          if (r <= 0) { pickIdx = k; break; }
        }
        const ck = cKeys[pickIdx];
        const scale = ck.minS + r3 * (ck.maxS - ck.minS);
        const flip = r4 < 0.5;
        const m = scatterMeta(ck.key);
        if (!bboxIntersects(m, x, y, scale, flip)) continue;
        if (ck.tint && shaded) shaded(c, ck.key, ck.tint, ck.tintAlpha || 0.25, x, y, scale, { flip: flip });
        else draw(c, ck.key, x, y, scale, { flip: flip });
      }
    }
  };

  World.prototype._ensureChunk = function (cx, cy) {
    const key = cx + ',' + cy;
    let ch = this._chunks.get(key);
    if (ch) {
      // Refresh LRU order.
      this._chunks.delete(key);
      this._chunks.set(key, ch);
      return ch;
    }
    const cv = document.createElement('canvas');
    cv.width = CHUNK_PX;
    cv.height = CHUNK_PX;
    this._renderScatter(cv.getContext('2d'), cx, cy);
    ch = { canvas: cv, cx: cx, cy: cy };
    this._chunks.set(key, ch);
    return ch;
  };

  World.prototype._drawScatterChunks = function (ctx, left, top, right, bottom) {
    const chunksX = Math.ceil(WW / CHUNK);
    const chunksY = Math.ceil(WH / CHUNK);
    const cx0 = Math.max(0, Math.floor(left / CHUNK));
    const cx1 = Math.min(chunksX - 1, Math.floor(right / CHUNK));
    const cy0 = Math.max(0, Math.floor(top / CHUNK));
    const cy1 = Math.min(chunksY - 1, Math.floor(bottom / CHUNK));
    if (cx0 > cx1 || cy0 > cy1) return;

    const needed = this._neededChunks;
    needed.clear();
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) needed.add(cx + ',' + cy);
    }
    // Render any chunks that are not cached yet.
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) this._ensureChunk(cx, cy);
    }
    // Evict the oldest chunks that are not needed for this frame.
    while (this._chunks.size > CHUNK_CACHE_MAX) {
      let evictKey = null;
      for (const k of this._chunks.keys()) {
        if (!needed.has(k)) { evictKey = k; break; }
      }
      if (!evictKey) break;
      this._chunks.delete(evictKey);
    }
    // Blit the visible intersection of each needed chunk (no overdraw).
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const ch = this._chunks.get(cx + ',' + cy);
        if (!ch) continue;
        const x0 = cx * CHUNK, y0 = cy * CHUNK;
        const x1 = Math.min(WW, x0 + CHUNK), y1 = Math.min(WH, y0 + CHUNK);
        const sx0 = Math.max(x0, left), sy0 = Math.max(y0, top);
        const sx1 = Math.min(x1, right), sy1 = Math.min(y1, bottom);
        if (sx1 <= sx0 || sy1 <= sy0) continue;
        const srcX = (sx0 - x0) * CHUNK_SCALE;
        const srcY = (sy0 - y0) * CHUNK_SCALE;
        const srcW = (sx1 - sx0) * CHUNK_SCALE;
        const srcH = (sy1 - sy0) * CHUNK_SCALE;
        ctx.drawImage(ch.canvas, srcX, srcY, srcW, srcH, sx0, sy0, sx1 - sx0, sy1 - sy0);
      }
    }
  };

  // ---------------------------------------------------------------- ground drawing (live)
  World.prototype._drawBaseGround = function (ctx, left, top, right, bottom, camX, camY, viewW, viewH) {
    const sx = Math.max(0, left), sy = Math.max(0, top);
    const ex = Math.min(WW, right), ey = Math.min(WH, bottom);
    if (ex <= sx || ey <= sy) return;
    const theme = this.region.theme || {};
    const dirt = getPattern(ctx, theme.dirtKey || TILE_DIRT, theme.dirtFallback || '#6b5a3c');
    const flag = getPattern(ctx, theme.flagKey || TILE_FLAG, theme.flagFallback || '#7b7863');
    const grassBase = getPattern(ctx, theme.grassKey || TILE_GRASS, theme.grassFallback || '#33472a');
    const biomes = this.biomes || [];
    const biomeCount = biomes.length;

    // Biome ground fills. Each biome clips to its polygon, paints the mossy
    // grass pattern, applies its own colour wash and moss / detail patches, so
    // the border between biomes is a crisp, obvious line on screen.
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx, sy, ex - sx, ey - sy);
    ctx.clip();

    if (biomeCount) {
      for (let bi = 0; bi < biomeCount; bi++) {
        const b = biomes[bi];
        if (!polyBoxHit(b.poly, sx, sy, ex, ey)) continue;
        const bt = b.theme || theme;
        ctx.save();
        tracePoly(ctx, b.poly);
        ctx.clip();
        ctx.fillStyle = getPattern(ctx, bt.grassKey || theme.grassKey || TILE_GRASS, bt.grassFallback || theme.grassFallback || '#33472a');
        ctx.fillRect(sx, sy, ex - sx, ey - sy);
        const grassTint = bt.grassTint || bt.groundTint;
        if (grassTint) {
          ctx.fillStyle = grassTint;
          ctx.fillRect(sx, sy, ex - sx, ey - sy);
        }
        const patchDark = bt.patchDark || theme.patchDark || '#101d0a';
        const patchLight = bt.patchLight || theme.patchLight || '#6f8c3c';
        const moss = this._mossPatches;
        for (let i = 0; i < moss.length; i++) {
          const m = moss[i];
          if (m.x + m.r < sx || m.x - m.r > ex || m.y + m.r * 0.75 < sy || m.y - m.r * 0.75 > ey) continue;
          if (!pointInPoly(b.poly, m.x, m.y)) continue;
          ctx.globalAlpha = m.dark ? 0.16 : 0.1;
          ctx.fillStyle = m.dark ? patchDark : patchLight;
          ctx.beginPath();
          ctx.ellipse(m.x, m.y, m.r, m.r * 0.75, m.rot, 0, TAU);
          ctx.fill();
        }
        const patches = this.biomePatches && this.biomePatches[b.id];
        if (patches && patches.length) {
          for (let i = 0; i < patches.length; i++) {
            const p = patches[i];
            const reach = Math.max(p.rx, p.ry);
            if (p.x + reach < sx || p.x - reach > ex || p.y + reach < sy || p.y - reach > ey) continue;
            ctx.globalAlpha = p.alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, p.rx, p.ry, p.rot, 0, TAU);
            ctx.fill();
          }
        }
        ctx.globalAlpha = 1;
        ctx.restore();
      }

      // ---- Mirebog slow mud pools (walkable, murky, wet sheen) ----
      const pools = this.mudPools;
      if (pools && pools.length) {
        for (let i = 0; i < pools.length; i++) {
          const p = pools[i];
          const reach = Math.max(p.rx, p.ry) + 24;
          if (p.x + reach < sx || p.x - reach > ex || p.y + reach < sy || p.y - reach > ey) continue;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = '#221a0c';
          ctx.beginPath(); ctx.ellipse(0, 0, p.rx + 12, p.ry + 10, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.92;
          ctx.fillStyle = dirt;
          ctx.beginPath(); ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.58;
          ctx.fillStyle = '#3a2e14';
          ctx.beginPath(); ctx.ellipse(0, 0, p.rx * 0.92, p.ry * 0.9, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.4;
          ctx.fillStyle = '#9c9656';
          ctx.beginPath(); ctx.ellipse(-p.rx * 0.22, -p.ry * 0.18, p.rx * 0.46, p.ry * 0.3, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.34;
          ctx.strokeStyle = '#beb46e';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.ellipse(0, 0, p.rx * 0.72, p.ry * 0.72, 0, 0, TAU); ctx.stroke();
          ctx.restore();
        }
      }

      // ---- Silverwater lake: sandy shore band and tinted water basin ----
      if (LAKE) {
        const shore = LAKE.shore || 130;
        const lx = LAKE.x, ly = LAKE.y;
        const rxs = LAKE.rx + shore, rys = LAKE.ry + shore;
        if (lx + rxs > sx && lx - rxs < ex && ly + rys > sy && ly - rys < ey) {
          ctx.save();
          ctx.globalAlpha = 0.86;
          ctx.fillStyle = dirt;
          ctx.beginPath(); ctx.ellipse(lx, ly, rxs, rys, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.56;
          ctx.fillStyle = '#c9b888';
          ctx.beginPath(); ctx.ellipse(lx, ly, rxs, rys, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.5;
          ctx.fillStyle = '#e6d4a2';
          ctx.beginPath(); ctx.ellipse(lx, ly, rxs * 0.86, rys * 0.86, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.86;
          ctx.fillStyle = '#2c3a2c';
          ctx.beginPath(); ctx.ellipse(lx, ly, LAKE.rx + 14, LAKE.ry + 14, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = dirt;
          ctx.beginPath(); ctx.ellipse(lx, ly, LAKE.rx, LAKE.ry, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.92;
          ctx.fillStyle = '#2d5f6b';
          ctx.beginPath(); ctx.ellipse(lx, ly, LAKE.rx, LAKE.ry, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.6;
          ctx.fillStyle = '#3f7f8c';
          ctx.beginPath(); ctx.ellipse(lx, ly, LAKE.rx * 0.72, LAKE.ry * 0.72, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.36;
          ctx.fillStyle = '#9fd8e0';
          ctx.beginPath(); ctx.ellipse(lx - LAKE.rx * 0.2, ly - LAKE.ry * 0.16, LAKE.rx * 0.36, LAKE.ry * 0.24, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.6;
          ctx.strokeStyle = '#d8ecd0';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.ellipse(lx, ly, LAKE.rx, LAKE.ry, 0, 0, TAU); ctx.stroke();
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = '#b8a678';
          ctx.lineWidth = 6;
          ctx.beginPath(); ctx.ellipse(lx, ly, rxs, rys, 0, 0, TAU); ctx.stroke();
          ctx.restore();
        }
      }
    } else {
      // Fallback single-region look (same as the original green forest).
      ctx.fillStyle = grassBase;
      ctx.fillRect(sx, sy, ex - sx, ey - sy);
      const patchDark = theme.patchDark || '#101d0a';
      const patchLight = theme.patchLight || '#6f8c3c';
      for (let i = 0; i < this._mossPatches.length; i++) {
        const m = this._mossPatches[i];
        if (m.x + m.r < sx || m.x - m.r > ex || m.y + m.r * 0.75 < sy || m.y - m.r * 0.75 > ey) continue;
        ctx.globalAlpha = m.dark ? 0.16 : 0.1;
        ctx.fillStyle = m.dark ? patchDark : patchLight;
        ctx.beginPath();
        ctx.ellipse(m.x, m.y, m.r, m.r * 0.75, m.rot, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // ---- biome border bands: dark seam + pale rim along polygon edges ----
    if (biomeCount) {
      for (let bi = 0; bi < biomeCount; bi++) {
        const b = biomes[bi];
        if (!polyBoxHit(b.poly, sx, sy, ex, ey)) continue;
        ctx.save();
        tracePoly(ctx, b.poly);
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(12,10,6,0.30)';
        ctx.lineWidth = 46;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,236,180,0.15)';
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.restore();
      }
    }

    // ---- river (culled by the river's bounding box) ----
    if (RIVER && RIVER.points && RIVER.points.length > 1) {
      if (RIVER_MAXX > sx && RIVER_MINX < ex && RIVER_MAXY > sy && RIVER_MINY < ey) {
        const bank = RIVER_HW + RIVER_SHORE;
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        // Muddy banks: dirt tile pattern, feathered outer band then denser shore.
        ctx.strokeStyle = dirt;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = bank * 2;
        straightPolyline(ctx, RIVER.points);
        ctx.stroke();
        ctx.globalAlpha = 0.66;
        ctx.lineWidth = bank * 1.45;
        straightPolyline(ctx, RIVER.points);
        ctx.stroke();
        ctx.globalAlpha = 1;
        // Dark wet bank edge.
        ctx.strokeStyle = 'rgba(32,46,38,0.85)';
        ctx.lineWidth = RIVER_HW * 2 + 10;
        straightPolyline(ctx, RIVER.points);
        ctx.stroke();
        // Riverbed water base: dirt tile texture washed blue.
        ctx.strokeStyle = dirt;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = RIVER_HW * 2;
        straightPolyline(ctx, RIVER.points);
        ctx.stroke();
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#2c5670';
        ctx.lineWidth = RIVER_HW * 2 - 8;
        straightPolyline(ctx, RIVER.points);
        ctx.stroke();
        // Mid channel and pale centre highlight.
        ctx.globalAlpha = 0.6;
        ctx.strokeStyle = '#3f7594';
        ctx.lineWidth = RIVER_HW * 1.15;
        straightPolyline(ctx, RIVER.points);
        ctx.stroke();
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#7fb3c9';
        ctx.lineWidth = RIVER_HW * 0.45;
        straightPolyline(ctx, RIVER.points);
        ctx.stroke();
        ctx.restore();
      }
    }

    // ---- dirt lanes (three feathered passes, culled to the view rect) ----
    const passes = [[236, 0.24], [178, 0.56], [128, 0.92]];
    ctx.save();
    ctx.strokeStyle = dirt;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let p = 0; p < passes.length; p++) {
      ctx.globalAlpha = passes[p][1];
      ctx.lineWidth = passes[p][0];
      const halfW = passes[p][0] / 2 + 8;
      for (let i = 0; i < this.paths.length; i++) {
        const pts = this.paths[i];
        // Segment-level cull: skip lanes whose bbox misses the view.
        let minx = pts[0][0], maxx = pts[0][0], miny = pts[0][1], maxy = pts[0][1];
        for (let k = 1; k < pts.length; k++) {
          if (pts[k][0] < minx) minx = pts[k][0];
          if (pts[k][0] > maxx) maxx = pts[k][0];
          if (pts[k][1] < miny) miny = pts[k][1];
          if (pts[k][1] > maxy) maxy = pts[k][1];
        }
        if (maxx + halfW < sx || minx - halfW > ex || maxy + halfW < sy || miny - halfW > ey) continue;
        smoothPolyline(ctx, pts);
        ctx.stroke();
      }
    }
    ctx.restore();

    // ---- OSRS-style towns (legacy 2D fallback): cobbled square + lanes ----
    const townList = RS.VILLAGES || [];
    const townLays = this.townLayouts || [];
    for (let ti = 0; ti < townList.length; ti++) {
      const v = townList[ti];
      const lay = townLays[ti];
      if (!lay) continue;
      const P = lay.paving;
      const reach = lay.H + 60;
      if (v.x + reach < sx || v.x - reach > ex || v.y + reach < sy || v.y - reach > ey) continue;
      ctx.save();
      // dirt halo
      ctx.fillStyle = dirt;
      ctx.globalAlpha = 0.34;
      ctx.fillRect(v.x - P.halfX - 26, v.y - P.halfY - 26, P.halfX * 2 + 52, P.halfY * 2 + 52);
      // cobbled paving (rounded rect + lanes)
      ctx.globalAlpha = 0.94;
      ctx.fillStyle = '#c9bfa4';
      ctx.beginPath();
      const rr = P.cornerR;
      ctx.moveTo(v.x - P.halfX + rr, v.y - P.halfY);
      ctx.lineTo(v.x + P.halfX - rr, v.y - P.halfY);
      ctx.quadraticCurveTo(v.x + P.halfX, v.y - P.halfY, v.x + P.halfX, v.y - P.halfY + rr);
      ctx.lineTo(v.x + P.halfX, v.y + P.halfY - rr);
      ctx.quadraticCurveTo(v.x + P.halfX, v.y + P.halfY, v.x + P.halfX - rr, v.y + P.halfY);
      ctx.lineTo(v.x - P.halfX + rr, v.y + P.halfY);
      ctx.quadraticCurveTo(v.x - P.halfX, v.y + P.halfY, v.x - P.halfX, v.y + P.halfY - rr);
      ctx.lineTo(v.x - P.halfX, v.y - P.halfY + rr);
      ctx.quadraticCurveTo(v.x - P.halfX, v.y - P.halfY, v.x - P.halfX + rr, v.y - P.halfY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#b7ac92';
      for (let li = 0; li < lay.lanes.length; li++) {
        const ln = lay.lanes[li];
        if (!ln.open && ln.dir === 'north') continue;
        const y0 = ln.dir === 'south' ? v.y + P.halfY : v.y - lay.H;
        const y1 = ln.dir === 'south' ? v.y + lay.H : v.y - P.halfY;
        ctx.fillRect(v.x + ln.cx - ln.half, y0, ln.half * 2, y1 - y0);
      }
      // stone wall ring
      ctx.fillStyle = '#d8ccb0';
      ctx.strokeStyle = '#4a4032';
      ctx.lineWidth = 4;
      for (let i = 0; i < lay.wallRuns.length; i++) {
        const r = lay.wallRuns[i];
        if (r.side === 'S' || r.side === 'N') {
          ctx.fillRect(v.x + r.x0, r.y - lay.wallTh / 2, r.x1 - r.x0, lay.wallTh);
        } else {
          ctx.fillRect(r.x - lay.wallTh / 2, v.y + r.y0, lay.wallTh, r.y1 - r.y0);
        }
      }
      // corner towers
      ctx.fillStyle = '#efe4c6';
      ctx.strokeStyle = '#5c5040';
      ctx.lineWidth = 3;
      for (let i = 0; i < lay.towers.length; i++) {
        const tw = lay.towers[i];
        ctx.beginPath();
        ctx.arc(tw.x, tw.y, lay.towerR, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // ---- flagstone pads (dirt halo, then cracked stone), culled ----
    const patches = this.floorPatches;
    for (let i = 0; i < patches.length; i++) {
      const e = patches[i];
      if (e.kind === 'bridge' || e.town) continue;
      const reach = Math.max(e.rx, e.ry) + 32;
      if (e.x + reach < sx || e.x - reach > ex || e.y + reach < sy || e.y - reach > ey) continue;
      ctx.save();
      ctx.fillStyle = dirt;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.ellipse(e.x, e.y, e.rx + 30, e.ry + 30, e.rot, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    for (let i = 0; i < patches.length; i++) {
      const e = patches[i];
      if (e.kind === 'bridge' || e.town) continue;
      const reach = Math.max(e.rx, e.ry) + 2;
      if (e.x + reach < sx || e.x - reach > ex || e.y + reach < sy || e.y - reach > ey) continue;
      ctx.save();
      ctx.fillStyle = flag;
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.ellipse(e.x, e.y, e.rx, e.ry, e.rot, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // ---- bridge deck (rotated flagstone slab with dirt halo and stone edging) ----
    if (BRIDGE) {
      const hl = BRIDGE.length / 2, hw = BRIDGE.width / 2;
      const bx = BRIDGE.x, by = BRIDGE.y;
      const reachX = Math.abs(BRIDGE_COS * hl) + Math.abs(BRIDGE_SIN * hw) + 30;
      const reachY = Math.abs(BRIDGE_SIN * hl) + Math.abs(BRIDGE_COS * hw) + 30;
      if (bx + reachX > sx && bx - reachX < ex && by + reachY > sy && by - reachY < ey) {
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(BRIDGE.angle);
        ctx.fillStyle = dirt;
        ctx.globalAlpha = 0.42;
        ctx.fillRect(-hl - 24, -hw - 24, BRIDGE.length + 48, BRIDGE.width + 48);
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = flag;
        ctx.fillRect(-hl, -hw, BRIDGE.length, BRIDGE.width);
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = '#463c2e';
        ctx.lineWidth = 7;
        ctx.strokeRect(-hl, -hw, BRIDGE.length, BRIDGE.width);
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#e8dfc4';
        ctx.lineWidth = 2;
        ctx.strokeRect(-hl + 9, -hw + 9, BRIDGE.length - 18, BRIDGE.width - 18);
        ctx.restore();
      }
    }

    // ---- rim darkening toward the forest wall (only near edges) ----
    const edge = 120;
    ctx.save();
    function rimShade(x0, y0, x1, y1, gx0, gy0, gx1, gy1, rx, ry, rw, rh) {
      const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
      g.addColorStop(0, 'rgba(6,5,2,0.62)');
      g.addColorStop(1, 'rgba(6,5,2,0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    }
    if (top < edge) rimShade(0, 0, WW, edge, 0, 0, 0, edge, 0, 0, WW, Math.min(edge, WH));
    if (bottom > WH - edge) rimShade(0, WH, WW, WH - edge, 0, WH, 0, WH - edge, 0, WH - edge, WW, edge);
    if (left < edge) rimShade(0, 0, edge, WH, 0, 0, edge, 0, 0, 0, edge, WH);
    if (right > WW - edge) rimShade(WW, 0, WW - edge, WH, WW, 0, WW - edge, 0, WW - edge, 0, edge, WH);
    ctx.restore();
  };

  // ---------------------------------------------------------------- scene
  World.prototype.beginScene = function (camX, camY, viewW, viewH) {
    const list = this._sceneList;
    list.length = 0;
    const left = camX - viewW / 2 - 190;
    const right = camX + viewW / 2 + 190;
    const top = camY - viewH / 2 - 300;
    const bottom = camY + viewH / 2 + 40;
    const props = this.sortedProps;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (p.x > left && p.x < right && p.y > top && p.y < bottom) list.push(p);
    }
    return list;
  };

  World.prototype.drawProp = function (ctx, p) {
    const draw = RS.Assets && RS.Assets.drawAsset ? RS.Assets.drawAsset : null;
    const shaded = RS.Assets && RS.Assets.drawShadedAsset ? RS.Assets.drawShadedAsset : null;
    if (p.tint && shaded) {
      shaded(ctx, p.key, p.tint.color, p.tint.alpha, p.x, p.y, p.scale, { flip: p.flip, rot: p.rot });
    } else if (draw) {
      draw(ctx, p.key, p.x, p.y, p.scale, { flip: p.flip, rot: p.rot });
    } else {
      ctx.save();
      ctx.fillStyle = p.key.indexOf('wall') !== -1 ? '#8b7f68' : (p.key.indexOf('tree') !== -1 ? '#39502c' : '#6b5c44');
      ctx.fillRect(p.x - 24 * p.scale, p.y - 90 * p.scale, 48 * p.scale, 90 * p.scale);
      ctx.restore();
    }
  };

  World.prototype.drawProps = function (ctx, camX, camY, viewW, viewH) {
    const list = this.beginScene(camX, camY, viewW, viewH);
    list.sort(function (a, b) { return a.sortY - b.sortY; });
    for (let i = 0; i < list.length; i++) this.drawProp(ctx, list[i]);
  };

  World.prototype.drawGround = function (ctx, camX, camY, viewW, viewH) {
    const left = camX - viewW / 2 - 2;
    const top = camY - viewH / 2 - 2;
    const right = camX + viewW / 2 + 2;
    const bottom = camY + viewH / 2 + 2;
    if (right <= 0 || bottom <= 0 || left >= WW || top >= WH) return;
    this._drawBaseGround(ctx, left, top, right, bottom, camX, camY, viewW, viewH);
    this._drawScatterChunks(ctx, left, top, right, bottom);
    const theme = this.region.theme || {};
    if (theme.tint) {
      const sx = Math.max(0, left), sy = Math.max(0, top);
      const ex = Math.min(WW, right), ey = Math.min(WH, bottom);
      if (ex > sx && ey > sy) {
        ctx.save();
        ctx.fillStyle = theme.tint;
        ctx.fillRect(sx, sy, ex - sx, ey - sy);
        ctx.restore();
      }
    }
  };

  World.prototype.draw = function (ctx, camX, camY, viewW, viewH) {
    this.drawGround(ctx, camX, camY, viewW, viewH);
    this.drawProps(ctx, camX, camY, viewW, viewH);
  };

  // ---------------------------------------------------------------- minimap
  World.prototype._buildMinimap = function () {
    const SIZE = 160;
    // Fit the world into the square, preserving aspect ratio (whichever axis
    // is longer sets the scale). The map is centred horizontally and vertically.
    const S = SIZE / Math.max(WW, WH);
    const drawW = WW * S;
    const drawH = WH * S;
    const X0 = (SIZE - drawW) / 2;
    const Y0 = (SIZE - drawH) / 2;
    const cv = document.createElement('canvas');
    cv.width = SIZE;
    cv.height = SIZE;
    const c = cv.getContext('2d');
    c.setTransform(S, 0, 0, S, X0, Y0);

    const theme = this.region.theme || {};
    const mm = theme.minimap || {
      border: '#111d12', field: '#34462a',
      path: 'rgba(186,158,108,0.78)', patch: 'rgba(146,140,118,0.72)',
      wall: '#c9bda0', pillar: '#b9b09a', boulder: '#8a8978',
      tree: '#26391d', deadTree: '#4b5640',
      zoneFill: 'rgba(150,220,170,0.28)', zone: '#a8e6b4',
      campfire: '#ff9d44', brazier: '#ffd27a',
    };

    const biomeAt = (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at : function () { return null; };
    const biomes = this.biomes || [];

    // Deep forest rim, then the playable field: each biome fills its own
    // polygon with its minimap field colour, so biome borders show clearly.
    c.fillStyle = mm.border;
    c.fillRect(0, 0, WW, WH);
    c.save();
    c.beginPath();
    c.rect(PLAY_MARGIN, PLAY_MARGIN, WW - PLAY_MARGIN * 2, WH - PLAY_MARGIN * 2);
    c.clip();
    if (biomes.length) {
      for (let bi = 0; bi < biomes.length; bi++) {
        const b = biomes[bi];
        const bm = (b.theme && b.theme.minimap) || mm;
        c.save();
        tracePoly(c, b.poly);
        c.clip();
        c.fillStyle = bm.field || mm.field;
        c.fillRect(0, 0, WW, WH);
        // Soft in-biome variation blobs (3 per biome).
        for (let k = 0; k < 3; k++) {
          const rng = U.mulberry32((this.seed + 31 * bi + 13 * k) >>> 0);
          const x = (0.05 + rng() * 0.9) * WW;
          const y = (0.05 + rng() * 0.9) * WH;
          c.fillStyle = k % 2 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.14)';
          c.beginPath();
          c.arc(x, y, 1500 + rng() * 2400, 0, TAU);
          c.fill();
        }
        c.restore();
      }
    } else {
      c.fillStyle = mm.field;
      c.fillRect(0, 0, WW, WH);
    }
    c.restore();

    // Biome border seams.
    if (biomes.length) {
      for (let bi = 0; bi < biomes.length; bi++) {
        c.save();
        tracePoly(c, biomes[bi].poly);
        c.strokeStyle = 'rgba(12,10,6,0.6)';
        c.lineWidth = 210;
        c.lineJoin = 'round';
        c.stroke();
        c.restore();
      }
    }

    // River and muddy banks.
    if (RIVER && RIVER.points && RIVER.points.length > 1) {
      c.save();
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(120,100,72,0.55)';
      c.lineWidth = RIVER_HW * 2 + RIVER_SHORE * 2;
      straightPolyline(c, RIVER.points);
      c.stroke();
      c.strokeStyle = '#4f86a4';
      c.lineWidth = RIVER_HW * 2;
      straightPolyline(c, RIVER.points);
      c.stroke();
      c.strokeStyle = 'rgba(160,210,232,0.5)';
      c.lineWidth = RIVER_HW * 0.7;
      straightPolyline(c, RIVER.points);
      c.stroke();
      c.restore();
    }

    // Silverwater lake (pale shore band + water).
    if (LAKE) {
      c.save();
      const shore = LAKE.shore || 130;
      c.fillStyle = 'rgba(214, 198, 158, 0.95)';
      c.beginPath(); c.ellipse(LAKE.x, LAKE.y, LAKE.rx + shore, LAKE.ry + shore, 0, 0, TAU); c.fill();
      c.fillStyle = '#2f6874';
      c.beginPath(); c.ellipse(LAKE.x, LAKE.y, LAKE.rx, LAKE.ry, 0, 0, TAU); c.fill();
      c.fillStyle = 'rgba(140, 210, 222, 0.55)';
      c.beginPath(); c.ellipse(LAKE.x - LAKE.rx * 0.2, LAKE.y - LAKE.ry * 0.18, LAKE.rx * 0.4, LAKE.ry * 0.28, 0, 0, TAU); c.fill();
      c.restore();
    }

    // Mirebog mud pools as dark murky dots.
    if (this.mudPools && this.mudPools.length) {
      c.fillStyle = 'rgba(62, 54, 26, 0.92)';
      for (let i = 0; i < this.mudPools.length; i++) {
        const p = this.mudPools[i];
        c.beginPath();
        c.ellipse(p.x, p.y, p.rx * 1.25, p.ry * 1.25, p.rot, 0, TAU);
        c.fill();
      }
    }

    // Forest trees first (texture, coloured by the biome they stand in), then
    // lanes, pads, bridge and landmarks on top.
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.key.indexOf('tree-') === -1) continue;
      const b = biomeAt(p.x, p.y);
      const bm = (b && b.theme && b.theme.minimap) || mm;
      const dead = p.key === 'props/tree-dead';
      c.fillStyle = dead ? (bm.deadTree || mm.deadTree) : (bm.tree || mm.tree);
      c.beginPath();
      c.arc(p.x, p.y, p.key === 'props/tree-oak' ? 78 : 52, 0, TAU);
      c.fill();
    }

    // Dirt lanes.
    c.strokeStyle = mm.path;
    c.lineWidth = 236;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    for (let i = 0; i < this.paths.length; i++) {
      smoothPolyline(c, this.paths[i]);
      c.stroke();
    }

    // Flagstone pads, tinted by the biome they sit in (town pads are skipped —
    // towns paint their own cobbled paving below).
    for (let i = 0; i < this.floorPatches.length; i++) {
      const e = this.floorPatches[i];
      if (e.kind === 'bridge' || e.town) continue;
      const b = biomeAt(e.x, e.y);
      const bm = (b && b.theme && b.theme.minimap) || mm;
      c.fillStyle = bm.patch || mm.patch;
      c.beginPath();
      c.ellipse(e.x, e.y, e.rx, e.ry, e.rot, 0, TAU);
      c.fill();
    }

    // Bridge deck highlight.
    if (BRIDGE) {
      c.save();
      c.translate(BRIDGE.x, BRIDGE.y);
      c.rotate(BRIDGE.angle);
      c.fillStyle = mm.wall;
      c.fillRect(-BRIDGE.length / 2, -BRIDGE.width / 2, BRIDGE.length, BRIDGE.width);
      c.restore();
    }

    // OSRS-style towns: cobbled square, wall ring with open gate gaps, round
    // corner towers, coloured roof blocks and the well/fountain at the centre.
    const townCols = {
      'props/town-inn-saw': '#c25a40',
      'props/town-inn-fish': '#4f8f9e',
      'props/town-guardhouse': '#9aa7a0',
      'props/town-chapel': '#54739e',
      'props/town-smithy': '#7b9bc8',
      'props/village-hut-thatch': '#ddae52',
      'props/village-hut-slate': '#6585b4',
      'props/village-hut-red': '#c25a40',
      'props/town-stall-produce': '#8fc45a',
      'props/town-stall-fish': '#5fc4e8',
      'props/town-stall-cloth': '#d68a5a',
      'props/town-stall-goods': '#d8b25c'
    };
    const townList = RS.VILLAGES || [];
    const tlays = this.townLayouts || [];
    const fp = (RS.TOWN && RS.TOWN.footprints) || {};
    for (let ti = 0; ti < townList.length; ti++) {
      const v = townList[ti];
      const lay = tlays[ti];
      if (!lay) continue;
      c.save();
      // cobbled square + lanes
      c.fillStyle = 'rgba(214, 204, 178, 0.96)';
      const P = lay.paving;
      c.fillRect(v.x - P.halfX, v.y - P.halfY, P.halfX * 2, P.halfY * 2);
      c.fillStyle = 'rgba(198, 186, 158, 0.92)';
      for (let li = 0; li < lay.lanes.length; li++) {
        const ln = lay.lanes[li];
        if (!ln.open && ln.dir === 'north') continue;
        const y0 = ln.dir === 'south' ? v.y + P.halfY : v.y - lay.H;
        const y1 = ln.dir === 'south' ? v.y + lay.H : v.y - P.halfY;
        c.fillRect(v.x + ln.cx - ln.half, y0, ln.half * 2, y1 - y0);
      }
      // wall ring (stone) with the gate openings left open
      c.strokeStyle = '#efe4c6';
      c.lineWidth = 100;
      c.lineCap = 'butt';
      c.beginPath();
      for (let i = 0; i < lay.wallRuns.length; i++) {
        const r = lay.wallRuns[i];
        if (r.side === 'S' || r.side === 'N') {
          c.moveTo(v.x + r.x0, r.y);
          c.lineTo(v.x + r.x1, r.y);
        } else {
          c.moveTo(r.x, v.y + r.y0);
          c.lineTo(r.x, v.y + r.y1);
        }
      }
      c.stroke();
      // corner towers
      c.fillStyle = '#f5ecd0';
      c.strokeStyle = '#5c5040';
      c.lineWidth = 40;
      for (let i = 0; i < lay.towers.length; i++) {
        const tw = lay.towers[i];
        c.beginPath();
        c.arc(tw.x, tw.y, lay.towerR * 1.12, 0, TAU);
        c.fill();
        c.stroke();
      }
      // building roof blocks
      for (let bi = 0; bi < v.buildings.length; bi++) {
        const b = v.buildings[bi];
        const rot = townFaceRot(b.face || 'south');
        const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
        const fpt = fp[b.key] || { hw: 150, hd: 115 };
        const hw = fpt.hw * cs + fpt.hd * sn;
        const hd = fpt.hw * sn + fpt.hd * cs;
        c.fillStyle = townCols[b.key] || '#b8a888';
        c.fillRect(v.x + b.x - hw, v.y + b.y - hd, hw * 2, hd * 2);
      }
      // market stall canopies
      for (let si = 0; si < v.stalls.length; si++) {
        const s = v.stalls[si];
        const rot = townFaceRot(s.face || 'south');
        const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
        const fpt = fp[s.key] || { hw: 55, hd: 46 };
        const hw = fpt.hw * cs + fpt.hd * sn;
        const hd = fpt.hw * sn + fpt.hd * cs;
        c.fillStyle = townCols[s.key] || '#d8b25c';
        c.fillRect(v.x + s.x - hw, v.y + s.y - hd, hw * 2, hd * 2);
      }
      // well / fountain at the heart of the square
      if (v.fountain) {
        c.fillStyle = v.fountain.key === 'props/town-fountain' ? '#5fc4e8' : '#ffe9a8';
        c.beginPath();
        c.arc(v.x + v.fountain.x, v.y + v.fountain.y, 86, 0, TAU);
        c.fill();
        c.strokeStyle = '#5c5040';
        c.lineWidth = 32;
        c.stroke();
      }
      c.restore();
    }

    // Ruin walls, pillars, boulders and fires.
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.fireType) {
        c.fillStyle = p.fireType === 'campfire' ? mm.campfire : mm.brazier;
        c.beginPath();
        c.arc(p.x, p.y, p.fireType === 'campfire' ? (p.smokeBig ? 150 : 110) : 80, 0, TAU);
        c.fill();
      } else if (p.ruinWall) {
        const b = biomeAt(p.x, p.y);
        const bm = (b && b.theme && b.theme.minimap) || mm;
        c.fillStyle = bm.wall || mm.wall;
        c.fillRect(p.x - p.halfW, p.y - 30, p.halfW * 2, 60);
      } else if (p.key.indexOf('pillar') !== -1) {
        const b = biomeAt(p.x, p.y);
        const bm = (b && b.theme && b.theme.minimap) || mm;
        c.fillStyle = bm.pillar || mm.pillar;
        c.fillRect(p.x - 40, p.y - 50, 80, 100);
      } else if (p.key.indexOf('boulders') !== -1) {
        const b = biomeAt(p.x, p.y);
        const bm = (b && b.theme && b.theme.minimap) || mm;
        c.fillStyle = bm.boulder || mm.boulder;
        c.fillRect(p.x - 50, p.y - 38, 100, 76);
      }
    }

    // Landmark markers: watchtower spires, giant dead trees, lit shrines.
    // (Signal fires show as enlarged campfire dots in the prop loop above.)
    const lms = this.landmarks || [];
    for (let i = 0; i < lms.length; i++) {
      const lm = lms[i];
      if (lm.kind === 'tower') {
        c.fillStyle = 'rgba(232,226,200,0.95)';
        c.beginPath();
        c.moveTo(lm.x, lm.y - 320);
        c.lineTo(lm.x + 65, lm.y);
        c.lineTo(lm.x - 65, lm.y);
        c.closePath();
        c.fill();
        c.fillStyle = '#ffd166';
        c.beginPath();
        c.arc(lm.x, lm.y - 300, 46, 0, TAU);
        c.fill();
      } else if (lm.kind === 'dead_tree') {
        c.fillStyle = 'rgba(214,206,182,0.95)';
        c.beginPath();
        c.arc(lm.x, lm.y - 60, 120, 0, TAU);
        c.fill();
        c.strokeStyle = 'rgba(30,26,18,0.7)';
        c.lineWidth = 24;
        c.stroke();
      } else if (lm.kind === 'shrine') {
        c.strokeStyle = '#ffd166';
        c.lineWidth = 30;
        c.beginPath();
        c.arc(lm.x, lm.y, 95, 0, TAU);
        c.stroke();
        c.fillStyle = '#fff0b8';
        c.beginPath();
        c.arc(lm.x, lm.y, 42, 0, TAU);
        c.fill();
      }
    }

    // Dungeon entrances: kind-coloured portal markers with a dark mouth and a
    // glowing rim — mine (amber), crypt (violet), cave (emerald). They read at
    // a glance on the minimap as places you can step inside.
    const caves = this.caveEntrances || [];
    for (let i = 0; i < caves.length; i++) {
      const cv = caves[i];
      const kind = cv.kind || 'cave';
      const col = cv.glow || (kind === 'mine' ? '#ffb066' : (kind === 'crypt' ? '#c8a0ff' : '#8fe4b0'));
      c.save();
      c.globalAlpha = 0.5;
      c.fillStyle = col;
      c.beginPath();
      c.arc(cv.x, cv.y, 225, 0, TAU);
      c.fill();
      c.globalAlpha = 1;
      c.fillStyle = 'rgba(18,15,11,0.96)';
      c.beginPath();
      c.ellipse(cv.x, cv.y, 130, 84, 0, 0, TAU);
      c.fill();
      c.strokeStyle = col;
      c.lineWidth = 42;
      c.beginPath();
      c.ellipse(cv.x, cv.y, 130, 84, 0, 0, TAU);
      c.stroke();
      c.fillStyle = col;
      if (kind === 'mine') {
        c.fillRect(cv.x - 54, cv.y - 9, 108, 18);
        c.fillRect(cv.x - 80, cv.y - 62, 20, 52);
        c.fillRect(cv.x + 60, cv.y - 62, 20, 52);
      } else if (kind === 'crypt') {
        c.fillRect(cv.x - 14, cv.y - 44, 28, 88);
        c.fillRect(cv.x - 50, cv.y - 12, 100, 18);
      } else {
        c.beginPath();
        c.arc(cv.x, cv.y, 36, 0, TAU);
        c.fill();
      }
      c.restore();
    }

    // Crossroads signpost markers.
    const crosses = this.crossroads || [];
    c.fillStyle = 'rgba(240,216,160,0.95)';
    for (let i = 0; i < crosses.length; i++) {
      const cr = crosses[i];
      c.beginPath();
      c.arc(cr.x, cr.y, 46, 0, TAU);
      c.fill();
    }

    // Extraction wards.
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      c.fillStyle = mm.zoneFill;
      c.strokeStyle = mm.zone;
      c.lineWidth = 120;
      c.beginPath();
      c.arc(z.x, z.y, z.radius * 1.7, 0, TAU);
      c.fill();
      c.stroke();
    }

    // Store geometry used by the HUD minimap to place overlays.
    this.minimapS = S;
    this.minimapX0 = X0;
    this.minimapY0 = Y0;
    this.minimap = cv;
  };

  RS.World = World;
  RS.World.generate = function (seed, region, modifier) { return new World(seed, region, modifier); };
  RS.World.PLAY_MARGIN = PLAY_MARGIN;
  RS.World.pathNear = pathNear;
})();

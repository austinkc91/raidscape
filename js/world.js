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
  // World-prop scales, rebalanced against the 70-px hero and 1.2x town
  // buildings: ruin walls ~166 px tall (~2.4x hero), tall pillars ~214 px,
  // short pillars ~145 px, trees and boulders a touch grander, and braziers
  // chest-high to the adventurer. `*_ART_MUL` converts the legacy 2D art-pack
  // scale to the home-grown GLB scale so both renderers stay in proportion.
  const WALL_SCALE = 0.40;
  const WALL_ART_MUL = 1.1;
  const PILLAR_TALL_SCALE = 0.50;
  const PILLAR_SHORT_SCALE = 0.46;
  const BRAZIER_SCALE = 0.50;
  const TREE_SCALE_MUL = 1.26;
  const BOULDER_ART_MUL = 0.90;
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

  // ---- creek / footbridge geometry (computed once from RS.CREEKS) ----
  // Tributary creeks are impassable water channels just like the river; the
  // wooden footbridges carry lanes and trails across them. `creekNear` tests
  // the water channel (margin expands it) and `onFootbridge` is the rotated
  // deck exemption used by collision.
  const CREEKS = RS.CREEKS || [];
  const CREEK_SEGS = [];
  const CREEK_BRIDGES = [];
  for (let ci = 0; ci < CREEKS.length; ci++) {
    const cr = CREEKS[ci];
    const pts = cr.points || [];
    const hw = cr.halfWidth || 52;
    const shore = cr.shore || 26;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      CREEK_SEGS.push({
        ax: a[0], ay: a[1], bx: b[0], by: b[1],
        minx: Math.min(a[0], b[0]), maxx: Math.max(a[0], b[0]),
        miny: Math.min(a[1], b[1]), maxy: Math.max(a[1], b[1]),
        hw: hw, shore: shore, creek: cr,
      });
    }
    const bridges = cr.bridges || [];
    for (let k = 0; k < bridges.length; k++) {
      const br = bridges[k];
      const ang = br.angle || 0;
      const len = br.length || 150, wid = br.width || 56;
      CREEK_BRIDGES.push({
        creek: cr, x: br.x, y: br.y, angle: ang,
        cs: Math.cos(ang), sn: Math.sin(ang),
        length: len, width: wid, halfL: len / 2, halfW: wid / 2,
      });
    }
  }

  // Distance from (x,y) to the nearest creek centreline, or Infinity.
  function creekDist(x, y) {
    if (!CREEK_SEGS.length) return Infinity;
    let minD2 = Infinity;
    for (let i = 0; i < CREEK_SEGS.length; i++) {
      const s = CREEK_SEGS[i];
      const pad = s.hw + s.shore + 2;
      if (x < s.minx - pad || x > s.maxx + pad || y < s.miny - pad || y > s.maxy + pad) continue;
      const dx = s.bx - s.ax, dy = s.by - s.ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((x - s.ax) * dx + (y - s.ay) * dy) / l2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const ex = s.ax + dx * t - x, ey = s.ay + dy * t - y;
      const d2 = ex * ex + ey * ey;
      if (d2 < minD2) minD2 = d2;
    }
    return Math.sqrt(minD2);
  }

  // True inside (or within `margin` of) a creek's water channel.
  function creekNear(x, y, margin) {
    if (!CREEK_SEGS.length) return false;
    const m = margin || 0;
    for (let i = 0; i < CREEK_SEGS.length; i++) {
      const s = CREEK_SEGS[i];
      const hw = s.hw + m;
      if (x < s.minx - hw || x > s.maxx + hw || y < s.miny - hw || y > s.maxy + hw) continue;
      const dx = s.bx - s.ax, dy = s.by - s.ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((x - s.ax) * dx + (y - s.ay) * dy) / l2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const ex = s.ax + dx * t - x, ey = s.ay + dy * t - y;
      if (ex * ex + ey * ey <= hw * hw) return true;
    }
    return false;
  }

  // True inside the creek channel plus its muddy shore bank band.
  function creekBankNear(x, y, margin) {
    if (!CREEK_SEGS.length) return false;
    const m = margin || 0;
    for (let i = 0; i < CREEK_SEGS.length; i++) {
      const s = CREEK_SEGS[i];
      const hw = s.hw + s.shore + m;
      if (x < s.minx - hw || x > s.maxx + hw || y < s.miny - hw || y > s.maxy + hw) continue;
      const dx = s.bx - s.ax, dy = s.by - s.ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((x - s.ax) * dx + (y - s.ay) * dy) / l2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const ex = s.ax + dx * t - x, ey = s.ay + dy * t - y;
      if (ex * ex + ey * ey <= hw * hw) return true;
    }
    return false;
  }

  // True when (x,y) lies on a creek footbridge deck, with a body radius `r`
  // (matching the river bridge's deck exemption).
  function onFootbridge(x, y, r) {
    const rr = r || 0;
    for (let i = 0; i < CREEK_BRIDGES.length; i++) {
      const br = CREEK_BRIDGES[i];
      const dx = x - br.x, dy = y - br.y;
      const lx = dx * br.cs + dy * br.sn;
      const ly = -dx * br.sn + dy * br.cs;
      if (Math.abs(lx) <= br.halfL + 6 && Math.abs(ly) <= Math.max(8, br.halfW - rr * 0.35)) return true;
    }
    return false;
  }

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
    // Bridge (west end) -> Lumber Village south gate (the wall sits at
    // v.y + wallHalf = 3111; the cobbled lane mesh takes over inside the gate).
    [[5032, 5522], [4740, 5390], [4440, 5040], [4120, 4600], [3800, 4200], [3600, 3600], [3500, 3200]],
    // Bridge (west end) -> Wizard Tower front.
    [[5032, 5522], [4620, 5120], [4200, 4850], [3720, 4780], [3200, 4980], [2700, 5250], [2240, 5560]],
    // Lumber Village south gate -> Wizard Tower connector.
    [[3500, 3200], [3280, 3600], [2900, 4300], [2600, 4950], [2380, 5350], [2240, 5560]],
    // North lane -> Haunted Mill yard front.
    [[11930, 1800], [13300, 1950], [14600, 2400], [15100, 2800], [15040, 3300], [15040, 3600]],
    // North lane -> Reliquary yard front.
    [[11930, 1800], [14200, 1700], [16600, 1680], [18500, 1800], [19500, 2500], [19600, 3800], [19392, 5190]],
    // East lane -> Ruined Chapel yard front.
    [[21400, 7990], [22000, 8900], [22500, 9900], [22200, 10800], [21200, 11500], [19500, 11900], [17600, 12050], [17152, 11880]],
    // South lane -> The Ossuary yard front.
    [[11120, 11650], [10500, 11750], [9800, 12000], [9300, 12350], [9152, 12600], [9152, 12690]],
    // South lane -> Stilt Village south gate. The wall sits at v.y + wallHalf
    // (11411), so the approach swings well around the south-east corner tower
    // and Stilt Crypt, then enters through the gate opening rather than
    // crossing the curtain wall.
    [[11350, 10850], [10400, 10450], [9400, 10150], [8600, 9950], [8000, 10400], [8300, 11200], [8300, 12100], [7600, 12250], [7000, 12000], [6900, 11440]],
    // South-west trail along the river's west bank.
    [[10850, 12450], [9700, 12550], [8500, 12900], [7300, 13150], [6000, 13350], [5200, 13550], [4500, 13800]],
    // West lane spur up the river's west bank toward the stone mine.
    [[5032, 5522], [4700, 5000], [4500, 4700], [4300, 4900], [4100, 5300], [3800, 5600], [3500, 6000]],
    // Bridge west end -> Westwood Gate (west rim).
    [[5032, 5522], [4300, 6100], [3400, 6700], [2400, 7200], [1700, 7600], [1400, 8000]],
    // Lumber Village south gate -> Oldwood Gate (north-west rim): runs across
    // the cobbled square and leaves through the town's north gate, then bends
    // north-west toward the gate.
    [[3500, 3200], [3500, 2500], [3500, 1800], [3500, 1680], [3200, 1630], [3000, 1600], [3400, 1100], [3600, 900]],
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
    // Highstone Keep south gatehouse -> North lane.
    [[11780, 4400], [12480, 4300], [13120, 4180], [13300, 3970]],
    // Highstone Keep north gate -> Haunted Mill highway.
    [[13300, 2330], [13300, 1950]],
    // Port Silverwater north gate -> Ruined Chapel / Duskwood highway.
    [[19500, 11900], [18900, 12180], [18460, 12440], [18400, 12660]],
    // Port Silverwater north gate -> west Ruined Chapel spur.
    [[17600, 12050], [18050, 12340], [18400, 12660]],
    // Crossroads Abbey south gate -> main west lane (east toward Haven).
    [[8600, 8190], [8480, 7750], [8450, 7360]],
    // Crossroads Abbey south gate -> main west lane (west toward River Bridge).
    [[7420, 7430], [7980, 7560], [8450, 7560], [8450, 7360]],
  ];

  // Mountain pass roads declared in data.js (`RS.Mountains.passes`, e.g. the
  // winding Frostpeak Pass up to Frostpeak Mine) join the shared lane network
  // so they are painted, shown on the minimap and respected by prop/loot
  // exclusion. Appended after the fixed lane indices used by FENCE_RUNS.
  if (RS.Mountains && RS.Mountains.passes) {
    for (let i = 0; i < RS.Mountains.passes.length; i++) PATH_LINES.push(RS.Mountains.passes[i].road);
  }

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
  // Roadside POI spur trails (pastures, docks, hilltop lookouts) join the
  // painted lane network so every POI has a worn path leading to it.
  const POI_LIST = RS.POIS || [];
  for (let i = 0; i < POI_LIST.length; i++) {
    if (POI_LIST[i].trail) BASE_PATHS.push(POI_LIST[i].trail);
  }
  // Hedged farm fields: a short spur trail leaves the lane and ends at the
  // field gate, so the approach is painted like every other lane.
  const FIELD_LIST = RS.FIELDS || [];
  for (let i = 0; i < FIELD_LIST.length; i++) {
    if (FIELD_LIST[i].trail) BASE_PATHS.push(FIELD_LIST[i].trail);
  }
  const VILLAGE_TRAIL_LIST = RS.VILLAGES || [];
  for (let i = 0; i < VILLAGE_TRAIL_LIST.length; i++) {
    const vt = VILLAGE_TRAIL_LIST[i].trails || (VILLAGE_TRAIL_LIST[i].trail ? [VILLAGE_TRAIL_LIST[i].trail] : null);
    if (vt) for (let j = 0; j < vt.length; j++) BASE_PATHS.push(vt[j]);
  }
  const DENSITY_TRAILS = (RS.WorldDensity && RS.WorldDensity.EXTRA_TRAILS) || [];
  for (let i = 0; i < DENSITY_TRAILS.length; i++) BASE_PATHS.push(DENSITY_TRAILS[i]);
  const VILLAGE_EXTRA_TRAILS = (RS.WorldVillages && RS.WorldVillages.EXTRA_TRAILS) || [];
  for (let i = 0; i < VILLAGE_EXTRA_TRAILS.length; i++) BASE_PATHS.push(VILLAGE_EXTRA_TRAILS[i]);
  const ROAD_NET_PATHS = (RS.WorldRoads && RS.WorldRoads.EXTRA_PATHS) || [];
  for (let i = 0; i < ROAD_NET_PATHS.length; i++) BASE_PATHS.push(ROAD_NET_PATHS[i]);
  const WATERWAY_TRAILS = (RS.WorldWaterways && RS.WorldWaterways.EXTRA_TRAILS) || [];
  for (let i = 0; i < WATERWAY_TRAILS.length; i++) BASE_PATHS.push(WATERWAY_TRAILS[i]);
  const THICKET_LIST = RS.THICKETS || [];
  const RIDGE_LIST = RS.RIDGES || [];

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

  // Minimum distance squared between two segments (used to keep mountain
  // ridge pieces and pass walls clear of the road network).
  function segSegDist2(ax, ay, bx, by, cx, cy, dx, dy) {
    const d1x = bx - ax, d1y = by - ay;
    const d2x = dx - cx, d2y = dy - cy;
    const den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) > 1e-9) {
      const t = ((cx - ax) * d2y - (cy - ay) * d2x) / den;
      const u = ((cx - ax) * d1y - (cy - ay) * d1x) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
    }
    return Math.min(
      segDist2(ax, ay, cx, cy, dx, dy), segDist2(bx, by, cx, cy, dx, dy),
      segDist2(cx, cy, ax, ay, bx, by), segDist2(dx, dy, ax, ay, bx, by));
  }

  // True when the segment (ax,ay)-(bx,by) comes within `tol` of any lane or
  // trail segment.
  function segNearRoad(ax, ay, bx, by, tol) {
    const tol2 = tol * tol;
    const minx = Math.min(ax, bx) - tol, maxx = Math.max(ax, bx) + tol;
    const miny = Math.min(ay, by) - tol, maxy = Math.max(ay, by) + tol;
    for (let i = 0; i < PATH_SEGS.length; i++) {
      const s = PATH_SEGS[i];
      if (s.maxx < minx || s.minx > maxx || s.maxy < miny || s.miny > maxy) continue;
      if (segSegDist2(ax, ay, bx, by, s.ax, s.ay, s.bx, s.by) < tol2) return true;
    }
    return false;
  }

  // Authored lengths of the chained mountain GLB pieces (local +X along the
  // piece heading) used to lay collider chains over their world footprints.
  const MT_AUTH_LEN = {
    'mountains/mountain_ridge': 960,
    'mountains/mountain_ridge_snow': 960,
    'mountains/cliff_wall': 480,
    'mountains/cliff_wall_tall': 540,
  };
  const MT_ROAD_PAD = 500;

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

  // ---- hedged fields, pasture pens and hilltop lookouts ----
  const HEDGE_LEN = 100;          // 3D hedge piece length at scale 1
  const HEDGE_ART_SPACING = 84;   // spacing between hedge pieces along a field side
  const HEDGE_COLLIDER_R = 44;    // collider radius of a scale-1 hedge piece
  const PASTURE_RX = 132, PASTURE_RY = 110;
  const PASTURE_FENCE_LEN = 88;   // 3D wood-fence piece length at scale 1
  const PASTURE_FENCE_R = 42;     // collider radius of a scale-1 wood-fence piece
  // Wall segment angles of the round lookout ruin (the two segments nearest
  // local -X are left open as a doorway; keep in sync with scene3d.js).
  const LOOKOUT_WALL_ANGLES = [0.4, 1.185, 1.97, 4.327, 5.112, 5.898];
  const LOOKOUT_WALL_R = 70;
  const LOOKOUT_WALL_COLLIDER_R = 26;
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
    const HX = v.wallHalfX || v.wallHalf || T.wallHalf || 611;
    const HY = v.wallHalfY || v.wallHalf || T.wallHalf || 611;
    const H = Math.max(HX, HY);
    const PW = T.pierW || 86;
    const PD = T.pierD || 104;
    const openSides = v.unwalled ? ['north', 'south', 'east', 'west'] : (v.openSides || []);
    const openS = openSides.indexOf('south') !== -1;
    const openN = openSides.indexOf('north') !== -1;
    const openW = openSides.indexOf('west') !== -1;
    const openE = openSides.indexOf('east') !== -1;
    const gates = (v.gates || []).map(function (g) {
      const half = g.half || 112;
      const cx = g.cx || 0;
      const off = half + PW / 2;
      const gy = g.dir === 'north' ? v.y - HY : v.y + HY;
      const cut = g.gatehouse ? Math.max(half + PW, 204) : (half + PW);
      return {
        dir: g.dir, cx: cx, half: half, pierOff: off, gatehouse: !!g.gatehouse,
        pierW: PW, pierD: PD, cut: cut,
        piers: [
          { x: v.x + cx - off, y: gy, side: g.dir === 'north' ? 'N' : 'S', gate: g.dir, mirror: -1 },
          { x: v.x + cx + off, y: gy, side: g.dir === 'north' ? 'N' : 'S', gate: g.dir, mirror: 1 },
        ],
      };
    });
    const allCorners = [
      { x: v.x - HX, y: v.y - HY, corner: 'NW' },
      { x: v.x + HX, y: v.y - HY, corner: 'NE' },
      { x: v.x - HX, y: v.y + HY, corner: 'SW' },
      { x: v.x + HX, y: v.y + HY, corner: 'SE' },
    ];
    const towers = v.unwalled ? []
      : (v.cornerTowers ? allCorners.filter(function (c) { return v.cornerTowers.indexOf(c.corner) !== -1; }) : allCorners);
    if (v.extraTowers && v.extraTowers.length) {
      for (let i = 0; i < v.extraTowers.length; i++) {
        const et = v.extraTowers[i];
        towers.push({ x: v.x + et.x, y: v.y + et.y, corner: et.corner || 'M' });
      }
    }
    const wallRuns = [];
    const southGate = gates.filter(function (g) { return g.dir === 'south'; })[0];
    const northGate = gates.filter(function (g) { return g.dir === 'north'; })[0];
    if (!openS) {
      if (southGate) {
        wallRuns.push({ side: 'S', x0: -HX, x1: southGate.cx - southGate.cut, y: v.y + HY });
        wallRuns.push({ side: 'S', x0: southGate.cx + southGate.cut, x1: HX, y: v.y + HY });
      } else {
        wallRuns.push({ side: 'S', x0: -HX, x1: HX, y: v.y + HY });
      }
    }
    if (!openN) {
      if (northGate) {
        wallRuns.push({ side: 'N', x0: -HX, x1: northGate.cx - northGate.cut, y: v.y - HY });
        wallRuns.push({ side: 'N', x0: northGate.cx + northGate.cut, x1: HX, y: v.y - HY });
      } else {
        wallRuns.push({ side: 'N', x0: -HX, x1: HX, y: v.y - HY });
      }
    }
    if (!openW) wallRuns.push({ side: 'W', x: v.x - HX, y0: -HY, y1: HY });
    if (!openE) wallRuns.push({ side: 'E', x: v.x + HX, y0: -HY, y1: HY });
    const paving = v.paving || T.paving || { halfX: 338, halfY: 260, cornerR: 100, cell: 38 };
    const southCx = southGate ? southGate.cx : 0;
    const lanes = [
      { dir: 'south', half: T.laneHalf || 74, cx: southCx, open: !!(southGate || openS) },
      { dir: 'north', half: T.laneHalfNorth || 64, cx: northGate ? northGate.cx : 0, open: !!northGate },
    ];
    return {
      v: v, x: v.x, y: v.y, H: H, HX: HX, HY: HY, wallH: T.wallH || 232, wallTh: T.wallTh || 104,
      towerR: T.towerR || 81, towerH: T.towerH || 310,
      pierW: PW, pierD: PD, pierH: T.pierH || 242,
      gates: gates, towers: towers, wallRuns: wallRuns, paving: paving, lanes: lanes,
    };
  }

  // True when (x,y) sits inside a town's walled footprint (expanded by `pad`).
  function inTown(v, x, y, pad) {
    const p = pad || 0;
    const HX = (v.wallHalfX || v.wallHalf || (RS.TOWN && RS.TOWN.wallHalf) || 611) + p;
    const HY = (v.wallHalfY || v.wallHalf || (RS.TOWN && RS.TOWN.wallHalf) || 611) + p;
    return Math.abs(x - v.x) <= HX && Math.abs(y - v.y) <= HY;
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

  // Opt-in physical extent contract. Only a real continentProfile region
  // may opt in, and only to the single supported continent extent
  // 48000x32000 (750x500 tiles at tile64). Any other explicit
  // physicalBounds — legacy regions, other sizes, or malformed values — is
  // refused with a RangeError so no world is ever generated half-sized or
  // at an arbitrary aligned extent. Regions without physicalBounds keep the
  // exact default CFG extent and every existing region stays byte-identical.
  // The region object itself is never mutated.
  const PB_CONTINENT_W = 48000;
  const PB_CONTINENT_H = 32000;
  function resolvePhysicalBounds(pb, region) {
    if (!pb) return { w: WW, h: WH };
    const isContinent = !!(region && region.continentProfile);
    if (isContinent && typeof pb === 'object' &&
        pb.w === PB_CONTINENT_W && pb.h === PB_CONTINENT_H) {
      return { w: PB_CONTINENT_W, h: PB_CONTINENT_H };
    }
    throw new RangeError(
      'physicalBounds opt-in requires a continentProfile region at exactly ' +
      PB_CONTINENT_W + 'x' + PB_CONTINENT_H);
  }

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

  // Aurora Wilds — Northlight Spire three-arm roundabout. The three native
  // Aurora roads (profile path indices 0, 5 and 7) all end on the solid
  // Spire collider at (8230,15156), so walking a painted road ends in an
  // invisible wall. For the exact active 48k Aurora profile only, after
  // every native prop/resource/loot/scenery is settled and before shadow/
  // minimap publication: clip the final 165u of the three live arm
  // endpoints to exact joins on one deterministic radius-165 closed circle
  // (24 evenly spaced angles plus the three join angles, sorted ascending)
  // and append that single closed ring as one live road. The immutable
  // profile roads, the Spire landmark/GLB/collider and every other live
  // road stay untouched. Fail closed: malformed, foreign, legacy,
  // missing-landmark or late-obstacle layouts keep the original 22 roads
  // atomically with zero partial edits.
  const NORTHLIGHT_ROUNDABOUT = {
    x: 8230,
    y: 15156,
    colliderR: 60,
    ringR: 165,
    arms: [
      { road: 0, anchor: [14844, 12910], outer: [[19854, 7736], [25970, 5420]], atStart: true },
      { road: 5, anchor: [10392, 16506], outer: [[13180, 16838], [15440, 18362]], atStart: false },
      { road: 7, anchor: [10554, 12284], outer: [[11336, 8558], [13418, 5798]], atStart: true },
    ],
  };
  function northlightArmMatches(road, expected) {
    return Array.isArray(road) && road.length === expected.length &&
      expected.every(([x, y], i) => Array.isArray(road[i]) && road[i].length === 2 &&
        road[i][0] === x && road[i][1] === y);
  }
  function northlightSegmentClear(world, a, b, radius) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.ceil(len / 8);
    for (let i = 0; i <= steps; i++) {
      const t = steps ? i / steps : 0;
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      if (world.isBlocked(x, y, radius)) return false;
    }
    return true;
  }
  function applyNorthlightRoundabout(world) {
    const spec = NORTHLIGHT_ROUNDABOUT;
    const profile = world.continentProfile;
    // Exact active 48k aurora profile only: fail closed on everything
    // foreign, legacy or malformed.
    const runtime = RS.ContinentRuntime;
    if (world.region?.id !== 'aurora' || !runtime?.physicalActive?.('aurora') ||
        world.region !== RS.Regions.get('aurora') || profile?.id !== 'aurora' ||
        profile !== runtime.getProfile('aurora') || profile !== world.region.continentProfile ||
        profile.status?.enabled !== true || profile.localBounds?.[0] !== 48000 ||
        profile.localBounds[1] !== 32000 || world.w !== 48000 || world.h !== 32000 ||
        !Array.isArray(profile.paths) || profile.paths.length !== 22 ||
        !Array.isArray(world.paths) || world.paths.length !== 22) return false;
    // The live Spire: one current aurora landmark at the exact site, the
    // single r60 solid collider there, and a genuinely blocked body25 core.
    const marks = (world.landmarks || []).filter(l => l && l.id === 'aurora-landmark');
    if (marks.length !== 1 || marks[0].name !== 'The Northlight Spire' ||
        marks[0].x !== spec.x || marks[0].y !== spec.y) return false;
    if (!Array.isArray(world.props) || !Array.isArray(world.sortedProps)) return false;
    const meshes = world.props.filter(p => p?.key === 'props/aurora-northlight-spire');
    if (meshes.length !== 1 || meshes[0].x !== spec.x || meshes[0].y !== spec.y ||
        meshes[0]._draw !== 'prop' || meshes[0].scale !== 1 ||
        !meshes[0].solid || !world.sortedProps.includes(meshes[0])) return false;
    const spires = (world.colliders || []).filter(c =>
      c && c.x === spec.x && c.y === spec.y && c.r === spec.colliderR);
    if (spires.length !== 1 || !world.isBlocked(spec.x, spec.y, 25)) return false;
    // Exact three native arms converging on the Spire.
    const C = [spec.x, spec.y];
    for (const arm of spec.arms) {
      // Validate both copies against the authored geometry, even if aliased.
      const expected = [C, arm.anchor, ...arm.outer];
      if (!arm.atStart) expected.reverse();
      if (!northlightArmMatches(profile.paths[arm.road], expected) ||
          !northlightArmMatches(world.paths[arm.road], expected)) return false;
    }
    // Deterministic closed ring: 24 evenly spaced angles plus the exact
    // three join angles (atan2, wrapped), sorted ascending, radius 165.
    const TAU = Math.PI * 2;
    const joinAngles = spec.arms.map(arm =>
      (Math.atan2(arm.anchor[1] - spec.y, arm.anchor[0] - spec.x) + TAU) % TAU);
    const angles = Array.from({ length: 24 }, (_, i) => i * TAU / 24)
      .concat(joinAngles).sort((a, b) => a - b);
    const ring = angles.map(a =>
      [spec.x + Math.cos(a) * spec.ringR, spec.y + Math.sin(a) * spec.ringR]);
    const ringClosed = ring.concat([ring[0]]);
    const joins = joinAngles.map(a =>
      [spec.x + Math.cos(a) * spec.ringR, spec.y + Math.sin(a) * spec.ringR]);
    // Native body75 segment clearance on the real ring and the near radial
    // arms (join -> the point 500u out from the Spire toward the anchor,
    // which lies on the straight first/last arm segment). Any late obstacle
    // refuses the whole feature atomically; the original 22 roads stay
    // byte-identical.
    const approaches = [ringClosed];
    for (let i = 1; i < ringClosed.length; i++) {
      if (!northlightSegmentClear(world, ringClosed[i - 1], ringClosed[i], 75)) return false;
    }
    for (let i = 0; i < spec.arms.length; i++) {
      const arm = spec.arms[i];
      const dx = arm.anchor[0] - spec.x;
      const dy = arm.anchor[1] - spec.y;
      const len = Math.hypot(dx, dy);
      const near = [spec.x + dx * (500 / len), spec.y + dy * (500 / len)];
      if (!northlightSegmentClear(world, joins[i], near, 75)) return false;
      approaches.push([joins[i], near]);
    }
    // Non-solid resources and containers bypass isBlocked. Keep their
    // physical edges at least 69 units from the ring and near arms.
    for (const items of [world.nodes, world.containers]) {
      if (!Array.isArray(items)) return false;
      for (const item of items) {
        if (!Number.isFinite(item?.x) || !Number.isFinite(item.y)) return false;
        const distance = runtime.localDistanceToPath(approaches, item.x, item.y);
        if (item.solid) {
          if (distance <= 69) return false;
        } else if (!Number.isFinite(item.r) || item.r < 0 || distance - item.r < 69) {
          return false;
        }
      }
    }
    // Clip only the final 165u endpoints to the exact joins, retain every
    // other live road vertex and append the one closed ring. The live and
    // immutable profile arrays are never mutated in place.
    const next = world.paths.slice();
    const clip = (road, join, atStart) => atStart
      ? [join].concat(road.slice(1))
      : road.slice(0, -1).concat([join]);
    for (let i = 0; i < spec.arms.length; i++) {
      next[spec.arms[i].road] = clip(world.paths[spec.arms[i].road], joins[i], spec.arms[i].atStart);
    }
    next.push(ringClosed);
    world.paths = next;
    return true;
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
  function World(seed, region, modifier, opts) {
    seed = (seed >>> 0) || 1;
    this.seed = seed;
    this.region = region || (RS.Regions && RS.Regions.get ? RS.Regions.get('isle') : null) || {
      id: 'isle', spawn: RS.SPAWN, zones: RS.ZONES, buildings: RS.BUILDINGS,
      packCamps: RS.PACK_CAMPS, mobCamps: RS.MOB_CAMPS, campRosters: RS.CAMP_ROSTERS,
      population: RS.ENEMY_POPULATION, floorExtras: null,
      theme: { grassFallback: '#33472a', dirtFallback: '#6b5a3c', flagFallback: '#7b7863', tint: null },
    };
    this.continentProfile = this.region.continentProfile || null;
    this.modifier = modifier || (RS.Modifiers ? RS.Modifiers.get('standard') : null);
    const pb = resolvePhysicalBounds(region && region.physicalBounds, region);
    this.w = pb.w;
    this.h = pb.h;
    this.cols = pb.w / TILE;
    this.rows = pb.h / TILE;
    this.tile = TILE;
    this.gridCols = Math.ceil(this.w / GRID_CELL);
    this.gridRows = Math.ceil(this.h / GRID_CELL);
    // Optional physical watercourse runtime: dormant unless the continent
    // profile explicitly opts in. Validated layout only, fully detached from
    // caller descriptors; malformed opt-ins yield no channels and no barriers.
    this.continentWatercourses = [];
    if (this.continentProfile && this.continentProfile.watercourseRuntimeEnabled &&
        RS.ContinentRuntime && typeof RS.ContinentRuntime.watercourseLayout === 'function') {
      this.continentWatercourses =
        RS.ContinentRuntime.watercourseLayout(this.continentProfile, { w: this.w, h: this.h }) || [];
    }
    this.tiles = new Uint8Array(this.cols * this.rows);
    this.props = [];
    this.colliders = [];

    // Drop-in spawn: the raid opens at the chosen point (`world.spawn`), not
    // always the region's RS.SPAWN. Combat, loot and the map all read
    // `world.spawn`; the danger gradient stays centred on the RS.SPAWN hub.
    let spawnSrc = null;
    let spawnId = null;
    if (opts) {
      if (opts.spawn && typeof opts.spawn.x === 'number' && typeof opts.spawn.y === 'number') {
        spawnSrc = opts.spawn;
        spawnId = opts.spawn.id || null;
      }
      if (!spawnSrc && opts.spawnId && RS.SpawnPoints) {
        spawnSrc = RS.SpawnPoints.get(opts.spawnId);
        spawnId = spawnSrc.id;
      }
    }
    if (!spawnSrc) spawnSrc = this.region.spawn || RS.SPAWN;
    if (!spawnId && RS.SpawnPoints && spawnSrc.x === RS.SPAWN.x && spawnSrc.y === RS.SPAWN.y) spawnId = 'haven';
    this.spawn = { x: spawnSrc.x, y: spawnSrc.y };
    this.spawnId = spawnId;
    this.spawnRisk = RS.SpawnPoints ? RS.SpawnPoints.riskOf(spawnSrc) : null;
    this.zones = this.region.zones;
    this.buildings = this.region.buildings;
    this.packCamps = this.region.packCamps;
    this.mobCamps = this.region.mobCamps || RS.MOB_CAMPS || [];
    this.campRosters = this.region.campRosters || RS.CAMP_ROSTERS || null;
    this.population = this.region.population;
    this.zonePacks = this.region.zonePacks || RS.ZONE_PACKS;
    this.dangerZones = this.continentProfile ? this.continentProfile.dangerZones : RS.DangerZones ? RS.DangerZones.forRegion(this.region) : RS.DANGER_ZONES;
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
    this.pois = RS.POIS || [];
    this.creeks = CREEKS;
    this.creekBridges = CREEK_BRIDGES;
    this.fields = RS.FIELDS || [];
    this.thickets = RS.THICKETS || [];
    this.ridges = RS.RIDGES || [];
    this.landmarkFx = [];
    if (this.continentProfile) {
      const p = this.continentProfile;
      this.paths = RS.ContinentTravelGraph ? RS.ContinentTravelGraph.approaches(p.id,p.paths) : p.paths;
      this.landmarks = p.landmarks;
      this.caveEntrances = p.dungeons;
      this.dungeons = p.dungeons;
      this.villages = [Object.assign({},p.town,{wallHalf:400,unwalled:true,desc:p.town.name+' settlement',labelColor:p.visual?.accent||'#a8deb4'})];
      this.crossroads = []; this.pois = []; this.creeks = []; this.creekBridges = [];
      this.fields = []; this.thickets = []; this.ridges = []; this.townLayouts = [];
    } else {
      if (RS.WorldCities && RS.WorldCities.applyVillageSpecs) RS.WorldCities.applyVillageSpecs();
      this.townLayouts = (RS.VILLAGES || []).map(townLayout);
    }
    this.harborPiers = [];
    this.townLights = [];
    this.floorPatches = [];
    this.ruinWalls = [];
    this.fireProps = [];
    this.campfires = [];
    this.fenceProps = [];
    this.hedgeProps = [];
    this.poiProps = [];
    this.thicketProps = [];
    this.sortedProps = [];
    this._sceneList = [];
    this._grid = new Array(this.gridCols * this.gridRows);
    this._shadowBuckets = new Array(this.gridCols * this.gridRows);
    this._chunks = new Map();
    this._neededChunks = new Set();
    this._mossPatches = [];
    this.biomes = this.continentProfile ? [this.continentProfile.biome] : BIOMES;
    this.biomePatches = {};
    this.mudPools = [];
    this.ruinFragments = [];
    this.cliffProps = [];
    this.mountainProps = [];
    this._buildMap(seed);
    if (this.continentProfile) {
      RS.ContinentRuntime.buildProps(this,seed);
    } else {
      this._buildMoss(seed);
      this._buildMud(seed);
      this._buildBiomeDetails(seed);
      this._buildProps(seed);
    }
    if (RS.Loot && RS.Loot.buildMapContainers) RS.Loot.buildMapContainers(this, seed);
    if (RS.Loot && RS.Loot.buildMapNodes) RS.Loot.buildMapNodes(this, seed);
    if (!this.continentProfile && RS.WorldPois && RS.WorldPois.spawnContainers) RS.WorldPois.spawnContainers(this, seed);
    if (this.continentProfile && RS.ContinentRuntime?.dressScenery) RS.ContinentRuntime.dressScenery(this);
    // Opt-in transit-only route choice (storm Siren's Road fork): resolved
    // against the fully dressed world, fail-closed, appended after every
    // authored path so the existing 23 stay byte-identical. Nothing else
    // about the route network, atlas or progression changes.
    if (this.continentProfile && RS.ContinentRuntime?.resolveTransitRoutes) {
      const transit = RS.ContinentRuntime.resolveTransitRoutes(this);
      if (transit) {
        this.paths = this.paths.slice().concat([transit.points]);
        this.transitRoutes = (this.transitRoutes || []).concat([transit.record]);
      }
    }
    // Aurora Northlight Spire roundabout: validated, atomic and after every
    // native dressing/settling, before shadow/minimap publication.
    applyNorthlightRoundabout(this);
    this._ensureSpawnWalkable();
    this._buildShadowIndex();
    this._buildMinimap();
  }

  // Drop-in safety: an authored spawn can sit flush against a solid prop
  // (e.g. the Mirebog Watchpost lamppost stands 25 px from the Reliquary
  // drop, inside the hero's 15 px collision ring). When the chosen point is
  // blocked, nudge `world.spawn` to the nearest clear, open standing spot —
  // ring-searched like the deploy-time check — so no raid ever starts inside
  // a collider or in a one-cell crack. Colliders and visuals stay untouched;
  // `spawnId`/`spawnRisk` keep describing the authored drop pocket.
  World.prototype._ensureSpawnWalkable = function () {
    var self = this;
    var r = (CFG.player && CFG.player.radius) || 15;
    var pad = r + 7; // same 22 px probe the deploy flow uses
    if (!this.isBlocked(this.spawn.x, this.spawn.y, pad)) return;
    function open(px, py) {
      if (self.isBlocked(px, py, pad)) return false;
      var free = 0;
      for (var k = 0; k < 8; k++) {
        var a = k * Math.PI / 4;
        if (!self.isBlocked(px + Math.cos(a) * 30, py + Math.sin(a) * 30, r)) free++;
      }
      return free >= 3;
    }
    for (var ring = 24; ring <= 960; ring += 24) {
      var steps = Math.max(12, Math.round(ring / 12));
      for (var k = 0; k < steps; k++) {
        var a = (k / steps) * Math.PI * 2;
        var px = this.spawn.x + Math.cos(a) * ring, py = this.spawn.y + Math.sin(a) * ring;
        if (open(px, py)) { this.spawn.x = px; this.spawn.y = py; return; }
      }
    }
    // Last resort: any unblocked spot, even without the openness margin.
    for (var ring2 = 24; ring2 <= 960; ring2 += 24) {
      for (var k2 = 0; k2 < 16; k2++) {
        var a2 = (k2 / 16) * Math.PI * 2;
        var px2 = this.spawn.x + Math.cos(a2) * ring2, py2 = this.spawn.y + Math.sin(a2) * ring2;
        if (!this.isBlocked(px2, py2, r)) { this.spawn.x = px2; this.spawn.y = py2; return; }
      }
    }
    // Truly nowhere to go: keep the authored point (extremely unlikely).
  };

  World.prototype.tileAt = function (tx, ty) {
    if (tx < 0 || ty < 0 || tx >= this.cols || ty >= this.rows) return T.WALL;
    return this.tiles[ty * this.cols + tx];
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
    const gx1 = Math.min(this.gridCols - 1, Math.floor(x1 / GRID_CELL));
    const gy0 = Math.max(0, Math.floor(y0 / GRID_CELL));
    const gy1 = Math.min(this.gridRows - 1, Math.floor(y1 / GRID_CELL));
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const idx = gy * this.gridCols + gx;
        let cell = this._grid[idx];
        if (!cell) { cell = []; this._grid[idx] = cell; }
        cell.push(c);
      }
    }
    return c;
  };

  // ---- river / bridge geometry ----
  World.prototype.riverNear = function (x, y, margin) {
    if (this.continentProfile) return false;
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
    if (this.continentProfile) return false;
    if (RS.WorldRoads && RS.WorldRoads.onAnyRiverBridge) return RS.WorldRoads.onAnyRiverBridge(x, y, margin);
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
  // Walkable timber harbor piers jutting into Silverwater Lake.
  World.prototype.onHarborPier = function (x, y, margin) {
    const piers = this.harborPiers;
    if (!piers || !piers.length) return false;
    const m = margin || 0;
    for (let i = 0; i < piers.length; i++) {
      const p = piers[i];
      if (Math.abs(x - p.x) <= p.hw - m * 0.25 && Math.abs(y - p.y) <= p.hd + 10) return true;
    }
    return false;
  };

  World.prototype.lakeNear = function (x, y, margin) {
    if (this.continentProfile) return false;
    if (!LAKE) return false;
    const m = margin || 0;
    const nx = (x - LAKE.x) / (LAKE.rx + m);
    const ny = (y - LAKE.y) / (LAKE.ry + m);
    return nx * nx + ny * ny <= 1;
  };

  // Clearance radius for a roadside POI (pasture pens are large; carts are small).
  function poiClearR(p) {
    if (p.kind === 'pasture') return 240;
    if (p.kind === 'lookout') return 160;
    if (p.kind === 'dock') return 130;
    if (p.kind === 'arch') return 130;
    if (p.kind === 'cart') return 70;
    return 100;
  }

  // True when (x,y) lies inside a hedged field rectangle (expanded by `pad`).
  function fieldRectContains(f, x, y, pad) {
    const cs = Math.cos(f.rot || 0), sn = Math.sin(f.rot || 0);
    const dx = x - f.x, dy = y - f.y;
    const lx = dx * cs + dy * sn;
    const ly = -dx * sn + dy * cs;
    const p = pad || 0;
    return Math.abs(lx) <= f.rx + p && Math.abs(ly) <= f.ry + p;
  }

  // True when (x,y) sits within `pad` px of a landmark, cave mouth,
  // crossroads, roadside POI, creek bank or hedged field. Scatter props, mud
  // pools and loot placements stay clear of these focal places and water
  // channels.
  World.prototype.nearLandmark = function (x, y, pad) {
    if (this.continentProfile) return this.continentProfile.places.some(p=>Math.hypot(p.x-x,p.y-y)<(pad||0)+140);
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
      const rr = Math.max(c.clearR || 230, c.isRaid ? 380 : 340) + pad;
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
    const pois = this.pois || [];
    for (let i = 0; i < pois.length; i++) {
      const p = pois[i];
      const rr = poiClearR(p) + pad;
      const dx = x - p.x, dy = y - p.y;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    const fields = this.fields || [];
    for (let i = 0; i < fields.length; i++) {
      if (fieldRectContains(fields[i], x, y, pad + 20)) return true;
    }
    if (creekBankNear(x, y, pad)) return true;
    const advPois = (RS.WorldPois && RS.WorldPois.list) || [];
    for (let i = 0; i < advPois.length; i++) {
      const ap = advPois[i];
      const rr = (ap.clearR || 220) + pad;
      const dx = x - ap.x, dy = y - ap.y;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    return false;
  };

  // ---------------------------------------------------------------- biomes
  World.prototype.biomeAt = function (x, y) {
    if (this.continentProfile) return this.continentProfile.biome;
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
    const cols = Math.ceil(this.w / CELL);
    const rows = Math.ceil(this.h / CELL);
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
      if (creekBankNear(x, y, 120)) return true;
      const pois = this.pois || [];
      for (let i = 0; i < pois.length; i++) {
        const p = pois[i];
        const rr = poiClearR(p) + 80;
        const dx = x - p.x, dy = y - p.y;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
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
          if (creekBankNear(x, y, 40)) continue;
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
    if (x < PLAY_MARGIN + r || y < PLAY_MARGIN + r || x > this.w - PLAY_MARGIN - r || y > this.h - PLAY_MARGIN - r) return true;
    if (this.riverNear(x, y, r)) {
      // Bridge decks are the only walkable crossings over the river channel.
      const okDeck = (RS.WorldRoads && RS.WorldRoads.onAnyRiverBridgeDeck)
        ? RS.WorldRoads.onAnyRiverBridgeDeck(x, y, r)
        : (BRIDGE && Math.abs((x - BRIDGE.x) * BRIDGE_COS + (y - BRIDGE.y) * BRIDGE_SIN) <= BRIDGE.length / 2 + 6 && Math.abs(-(x - BRIDGE.x) * BRIDGE_SIN + (y - BRIDGE.y) * BRIDGE_COS) <= Math.max(8, BRIDGE.width / 2 - r * 0.35));
      const okJetty = RS.WorldWaterways && RS.WorldWaterways.riverExempt && RS.WorldWaterways.riverExempt(x, y, r);
      if (!okDeck && !okJetty) return true;
    }
    if (LAKE && this.lakeNear(x, y, r) && !this.onHarborPier(x, y, r) && !(RS.WorldWaterways && RS.WorldWaterways.lakeExempt && RS.WorldWaterways.lakeExempt(x, y, r))) return true;
    if (!this.continentProfile && RS.WorldWaterways && RS.WorldWaterways.isBlockedWater && RS.WorldWaterways.isBlockedWater(x, y, r)) return true;
    // Creek channels block movement; wooden footbridge decks are the crossings.
    if (!this.continentProfile && creekNear(x, y, r)) {
      if (!onFootbridge(x, y, r) && !(RS.WorldWaterways && RS.WorldWaterways.onJetty && RS.WorldWaterways.onJetty(x, y, r))) return true;
    }
    // Optional validated continent watercourses: the real channel blocks any
    // actor body overlapping the water; only that course's real bridge deck
    // (body fully supported by the deck) is a lawful crossing.
    if (this.continentWatercourses && this.continentWatercourses.length) {
      for (let ci = 0; ci < this.continentWatercourses.length; ci++) {
        const wc = this.continentWatercourses[ci];
        const reach = wc.width / 2 + r;
        let inWater = false;
        for (let i = 1; i < wc.points.length; i++) {
          const d2 = segDist2(x, y, wc.points[i - 1][0], wc.points[i - 1][1], wc.points[i][0], wc.points[i][1]);
          if (d2 < reach * reach) { inWater = true; break; }
        }
        if (!inWater) continue;
        let onDeck = false;
        for (let bi = 0; bi < wc.bridges.length; bi++) {
          const b = wc.bridges[bi];
          const ca = Math.cos(b.angle), sa = Math.sin(b.angle);
          const ox = x - b.x, oy = y - b.y;
          const u = ox * ca + oy * sa, v = -ox * sa + oy * ca;
          if (Math.abs(u) + r <= b.length / 2 && Math.abs(v) + r <= b.width / 2) { onDeck = true; break; }
        }
        if (!onDeck) return true;
      }
    }
    const gx0 = Math.max(0, Math.floor((x - r) / GRID_CELL));
    const gx1 = Math.min(this.gridCols - 1, Math.floor((x + r) / GRID_CELL));
    const gy0 = Math.max(0, Math.floor((y - r) / GRID_CELL));
    const gy1 = Math.min(this.gridRows - 1, Math.floor((y + r) / GRID_CELL));
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const cell = this._grid[gy * this.gridCols + gx];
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
    const gx1 = Math.min(this.gridCols - 1, Math.floor(maxx / GRID_CELL));
    const gy0 = Math.max(0, Math.floor(miny / GRID_CELL));
    const gy1 = Math.min(this.gridRows - 1, Math.floor(maxy / GRID_CELL));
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
        const cell = this._grid[gy * this.gridCols + gx];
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
    const gx1 = Math.min(this.gridCols - 1, Math.floor((x + radius) / GRID_CELL));
    const gy0 = Math.max(0, Math.floor((y - radius) / GRID_CELL));
    const gy1 = Math.min(this.gridRows - 1, Math.floor((y + radius) / GRID_CELL));
    const stamp = this._segStamp || (this._segStamp = new Int32Array(this.colliders.length + 64));
    const gen = (this._segGen = (this._segGen || 0) + 1);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const cell = this._grid[gy * this.gridCols + gx];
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

  // Heading (radians) of the lane segment closest to (x,y), used to turn
  // crossroads signposts so their arrow boards point along the meeting lanes.
  function nearestPathAngle(x, y) {
    let bestD2 = Infinity, bx = 0, by = 0;
    for (let i = 0; i < PATH_SEGS.length; i++) {
      const s = PATH_SEGS[i];
      const dx = s.bx - s.ax, dy = s.by - s.ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((x - s.ax) * dx + (y - s.ay) * dy) / l2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const ex = s.ax + dx * t - x, ey = s.ay + dy * t - y;
      const d2 = ex * ex + ey * ey;
      if (d2 < bestD2) {
        bestD2 = d2;
        bx = dx; by = dy;
      }
    }
    if (bestD2 === Infinity) return 0;
    return Math.atan2(by, bx);
  }

  // Deterministic pseudo-random value in [0,1) for placement jitter.
  function rngHash(a, b) {
    const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return s - Math.floor(s);
  }

  // Walks a polyline at even spacing, carrying the remainder around corners
  // so consecutive pieces along the run stay evenly spaced.
  function walkPolyline(pts, spacing, fn) {
    if (!pts || pts.length < 2) return;
    let carry = spacing * 0.5;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len, uy = dy / len;
      let s = carry;
      while (s < len) {
        fn(a[0] + ux * s, a[1] + uy * s, ux, uy);
        s += spacing;
      }
      carry = s - len;
    }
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
    const cxCount = Math.ceil(this.w / CELL);
    const cyCount = Math.ceil(this.h / CELL);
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
      shadow: opts.shadow || { rx: 96 * s, ry: 18, ox: 2, oy: 5, alpha: 0.32 },
    });
    if (!opts.noCollider) {
      const c = Math.cos(rot), sn = Math.sin(rot);
      for (let side = -1; side <= 1; side += 2) {
        this._addCollider({
          x: x + c * side * 88 * s,
          y: y + sn * side * 88 * s - 4,
          r: 28 * s,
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

  // Fallen mossy log: a horizontal prop with a chain of circle colliders
  // running along its trunk axis (local X maps to world (cos rot, sin rot)).
  World.prototype._addFallenLog = function (x, y, scale, rot, opts) {
    opts = opts || {};
    const r = rot || 0;
    const ca = Math.cos(r), sa = Math.sin(r);
    this._addProp('props/fallen-log', x, y, scale, {
      rot: r,
      tint: opts.tint || null,
      shadow: { rx: 76 * scale, ry: 17 * scale, ox: 2, oy: 5, alpha: 0.34 },
    });
    const cr = Math.max(12, 16 * scale);
    const offs = [-60, -30, 0, 30, 60];
    for (let i = 0; i < offs.length; i++) {
      const o = offs[i] * scale;
      this._addCollider({ x: x + ca * o, y: y + sa * o - 4, r: cr });
    }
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
      rot: opts.rot || 0,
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
    this._addFire('props/brazier', x - 132, y + 158, 0.36, 'brazier');
    this._addFire('props/brazier', x + 132, y + 158, 0.36, 'brazier');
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

  World.prototype._buildWindmill = function (lm) {
    const x = lm.x, y = lm.y;
    this._addProp('props/landmark-windmill', x, y, 1, {
      shadow: { rx: 132, ry: 28, ox: 5, oy: 9, alpha: 0.36 },
    });
    this._addCollider({ x: x, y: y - 4, r: 106 });
    this.landmarkFx.push({ type: 'windmill', x: x, y: y, topY: y - 460, name: lm.name });
  };

  World.prototype._buildAbbeyRuin = function (lm) {
    const x = lm.x, y = lm.y;
    this._addProp('props/landmark-abbey-ruin', x, y, 1, {
      shadow: { rx: 158, ry: 28, ox: 5, oy: 9, alpha: 0.35 },
    });
    // Left and right Gothic pier colliders so players can walk right through the pointed archway.
    this._addCollider({ x: x - 102, y: y, r: 44 });
    this._addCollider({ x: x + 102, y: y, r: 44 });
    this.landmarkFx.push({ type: 'abbey_ruin', x: x, y: y, name: lm.name });
  };

  World.prototype._buildLighthouse = function (lm) {
    const x = lm.x, y = lm.y;
    this._addProp('props/landmark-lighthouse', x, y, 1, {
      shadow: { rx: 105, ry: 24, ox: 4, oy: 8, alpha: 0.38 },
    });
    this._addCollider({ x: x, y: y - 2, r: 84 });
    // Glowing beacon light inside the iron lantern gallery.
    this._addFire('props/brazier', x, y, 0.95, 'brazier', 1, {
      fireOnly: true, fireH: 416, glowMul: 2.9, smoke: false, noCollider: true,
    });
    this.landmarkFx.push({ type: 'lighthouse', x: x, y: y, topY: y - 500, name: lm.name });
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
    this._addFire('props/brazier', x + nx * 130 + ux * 20, y + ny * 130 + uy * 20, 0.46, 'brazier', 1, { smoke: true });
    this.landmarkFx.push({ type: 'cave', kind: kind, x: x, y: y, color: cv.glow || '#7fd4ff', name: cv.name });
  };

  World.prototype._buildCrossroads = function () {
    const crosses = this.crossroads || [];
    for (let i = 0; i < crosses.length; i++) {
      const c = crosses[i];
      // A carved timber signpost turned so its two arrow boards point along
      // the lane meeting at this fork (toward the neighbouring destinations).
      const laneAng = nearestPathAngle(c.x, c.y);
      this._addProp('props/signpost', c.x, c.y, 1, {
        rot: laneAng + (i % 2 === 0 ? 0.03 : -0.03),
        shadow: { rx: 44, ry: 12, ox: 2, oy: 4, alpha: 0.3 },
      });
      this._addCollider({ x: c.x, y: c.y - 6, r: 16 });
    }
  };

  // ---- roadside points of interest (carts, stone arches, pasture pens,
  // fishing docks and hilltop lookout ruins) ----
  World.prototype._addPastureFencePiece = function (x, y, rot, scale) {
    this._addProp('props/wood-fence', x, y, scale, {
      rot: rot,
      fence: true,
      shadow: { rx: 31 * scale, ry: 9 * scale, ox: 0, oy: 3, alpha: 0.32 },
    });
    this._addCollider({ x: x, y: y - 12 * scale, r: PASTURE_FENCE_R * scale });
  };

  World.prototype._buildPasture = function (p) {
    const rx = PASTURE_RX, ry = PASTURE_RY;
    const rot = p.rot || 0;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const toW = (lx, ly) => ({ x: p.x + lx * cs - ly * sn, y: p.y + lx * sn + ly * cs });

    // North and south sides (local z = ±ry), pieces running along local X.
    const sideLen = rx * 2;
    const sideN = Math.max(1, Math.round(sideLen / PASTURE_FENCE_LEN));
    const sidePieceLen = sideLen / sideN;
    const sideScale = sidePieceLen / PASTURE_FENCE_LEN;
    for (let sz = -1; sz <= 1; sz += 2) {
      for (let k = 0; k < sideN; k++) {
        const lx = -rx + (k + 0.5) * sidePieceLen;
        const wp = toW(lx, sz * ry);
        this._addPastureFencePiece(wp.x, wp.y, rot, sideScale);
      }
    }

    // East side (local x = +rx), pieces running along local Z.
    {
      const n = Math.max(1, Math.round((ry * 2) / PASTURE_FENCE_LEN));
      const pieceLen = (ry * 2) / n;
      const sc = pieceLen / PASTURE_FENCE_LEN;
      for (let k = 0; k < n; k++) {
        const ly = -ry + (k + 0.5) * pieceLen;
        const wp = toW(rx, ly);
        this._addPastureFencePiece(wp.x, wp.y, rot + Math.PI / 2, sc);
      }
    }

    // West side (local x = -rx): pieces next to the centre are left out to
    // leave a walkable gate opening facing the trail.
    {
      const n = Math.max(1, Math.round((ry * 2) / 84));
      const pieceLen = (ry * 2) / n;
      const sc = pieceLen / PASTURE_FENCE_LEN;
      for (let k = 0; k < n; k++) {
        const ly = -ry + (k + 0.5) * pieceLen;
        if (Math.abs(ly) < 62) continue;
        const wp = toW(-rx, ly);
        this._addPastureFencePiece(wp.x, wp.y, rot + Math.PI / 2, sc);
      }
    }

    // Hay bales stacked tightly beside the east fence, with the stone water
    // trough resting against the stack. Keeping the bales overlapping (no
    // gaps wide enough to stand in) means the pen stays one open walkable
    // enclosure instead of forming a sealed ring around the middle.
    const hay = [[18, -36, 0.35], [60, -36, -0.2], [18, 12, 0.15], [60, 12, 0.6]];
    for (let i = 0; i < hay.length; i++) {
      const wp = toW(hay[i][0], hay[i][1]);
      this._addProp('props/hay-bale', wp.x, wp.y, 1, {
        rot: rot + hay[i][2],
        shadow: { rx: 36, ry: 10, ox: 2, oy: 5, alpha: 0.32 },
      });
      this._addCollider({ x: wp.x, y: wp.y - 4, r: 30 });
    }
    const twp = toW(-10, 34);
    this._addProp('props/trough', twp.x, twp.y, 1, {
      rot: rot + 0.1,
      shadow: { rx: 44, ry: 10, ox: 2, oy: 5, alpha: 0.3 },
    });
    this._addCollider({ x: twp.x, y: twp.y - 6, r: 26 });
  };

  World.prototype._buildPois = function () {
    const pois = this.pois || [];
    for (let i = 0; i < pois.length; i++) {
      const p = pois[i];
      const kind = p.kind;
      const rot = p.rot || 0;
      const cs = Math.cos(rot), sn = Math.sin(rot);
      if (kind === 'cart') {
        this._addProp('props/abandoned-cart', p.x, p.y, 1, {
          rot: rot,
          shadow: { rx: 84, ry: 22, ox: 3, oy: 6, alpha: 0.34 },
        });
        this._addCollider({ x: p.x, y: p.y - 8, r: 48 });
        this.poiProps.push({ x: p.x, y: p.y, r: 72, kind: 'cart' });
      } else if (kind === 'arch') {
        this._addProp('props/road-arch', p.x, p.y, 1, {
          rot: rot,
          shadow: { rx: 118, ry: 18, ox: 2, oy: 5, alpha: 0.34 },
        });
        for (let side = -1; side <= 1; side += 2) {
          const lx = 104 * side;
          this._addCollider({ x: p.x + cs * lx, y: p.y + sn * lx - 6, r: 25 });
        }
        this.poiProps.push({ x: p.x, y: p.y, r: 130, kind: 'arch' });
      } else if (kind === 'pasture') {
        this._buildPasture(p);
        this.poiProps.push({ x: p.x, y: p.y, r: 240, kind: 'pasture' });
      } else if (kind === 'dock') {
        // Walkable timber pier: no collider, players can fish from the head.
        this._addProp('props/fishing-dock', p.x, p.y, 1, {
          rot: rot,
          shadow: null,
        });
        this.poiProps.push({ x: p.x, y: p.y, r: 130, kind: 'dock' });
      } else if (kind === 'lookout') {
        this._addProp('props/lookout-ruin', p.x, p.y, 1, {
          rot: rot,
          shadow: { rx: 112, ry: 26, ox: 4, oy: 8, alpha: 0.36 },
        });
        this._addCollider({ x: p.x, y: p.y - 4, r: 28 });
        for (let w = 0; w < LOOKOUT_WALL_ANGLES.length; w++) {
          const a = LOOKOUT_WALL_ANGLES[w];
          const lx = LOOKOUT_WALL_R * Math.cos(a);
          const ly = LOOKOUT_WALL_R * Math.sin(a);
          this._addCollider({
            x: p.x + lx * cs - ly * sn,
            y: p.y + lx * sn + ly * cs - 4,
            r: LOOKOUT_WALL_COLLIDER_R,
          });
        }
        // Ember bowl at the crown of the ruin (the mesh holds the bowl).
        this._addFire('props/brazier', p.x, p.y, 0.5, 'brazier', 1, {
          fireOnly: true, fireH: 66, glowMul: 2.0, noCollider: true,
        });
        this.poiProps.push({ x: p.x, y: p.y, r: 160, kind: 'lookout' });
      }
    }
  };

  // Hedged farm fields: crop plots ringed by leafy hedgerows with a gap on
  // the gate side so trails and foot traffic can walk in.
  World.prototype._buildFields = function () {
    const fields = this.fields || [];
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      if (f.border === 'fence') continue;
      const rx = f.rx, ry = f.ry;
      const rot = f.rot || 0;
      const cs = Math.cos(rot), sn = Math.sin(rot);
      const gate = f.gate || 'west';
      let gx = 0, gy = 0;
      if (gate === 'west') gx = -rx;
      else if (gate === 'east') gx = rx;
      else if (gate === 'north') gy = -ry;
      else if (gate === 'south') gy = ry;
      const toW = (lx, ly) => ({ x: f.x + lx * cs - ly * sn, y: f.y + lx * sn + ly * cs });

      const addSide = (self, startX, startY, dirX, dirY, sideLen, sideRot, hasGate) => {
        const n = Math.max(1, Math.round(sideLen / HEDGE_ART_SPACING));
        const pieceLen = sideLen / n;
        const sc = pieceLen / HEDGE_LEN;
        const cr = HEDGE_COLLIDER_R * sc;
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) * pieceLen;
          const lx = startX + dirX * t, ly = startY + dirY * t;
          if (hasGate) {
            const ddx = lx - gx, ddy = ly - gy;
            if (ddx * ddx + ddy * ddy < 95 * 95) continue;
          }
          const wp = toW(lx, ly);
          // Never grow a hedge through an existing solid collider (town walls,
          // fences, ruined masonry); adjacent hedge pieces are allowed to meet
          // at the corners.
          let hit = false;
          const near = self.nearColliders(wp.x, wp.y, cr + 12);
          for (let q = 0; q < near.length; q++) {
            const c = near[q];
            if (c.hedge) continue;
            const dx2 = wp.x - c.x, dy2 = wp.y - c.y;
            const other = c.r !== undefined ? c.r : (c.br || 0);
            const rr = cr + other + 2;
            if (dx2 * dx2 + dy2 * dy2 < rr * rr) { hit = true; break; }
          }
          if (hit) continue;
          self._addProp('props/hedge', wp.x, wp.y, sc, {
            rot: sideRot,
            shadow: { rx: 46 * sc, ry: 12 * sc, ox: 1, oy: 4, alpha: 0.3 },
          });
          const col = self._addCollider({ x: wp.x, y: wp.y - 3, r: cr });
          col.hedge = true;
          self.hedgeProps.push({ x: wp.x, y: wp.y, r: cr });
        }
      };

      addSide(this, -rx, -ry, 1, 0, rx * 2, rot, gate === 'north' || gate === 'south');
      addSide(this, -rx, ry, 1, 0, rx * 2, rot, gate === 'north' || gate === 'south');
      addSide(this, rx, -ry, 0, 1, ry * 2, rot + Math.PI / 2, gate === 'east' || gate === 'west');
      addSide(this, -rx, -ry, 0, 1, ry * 2, rot + Math.PI / 2, gate === 'east' || gate === 'west');
    }
  };

  // Dense impassable pine thicket walls marking natural borders between
  // biomes. Trees are packed shoulder-to-shoulder so the wall can only be
  // crossed at road/trail crossings and natural gaps.
  World.prototype._buildThickets = function () {
    const runs = this.thickets || [];
    for (let r = 0; r < runs.length; r++) {
      const run = runs[r];
      const pts = run.pts || run;
      if (!pts || pts.length < 2) continue;
      walkPolyline(pts, 64, (x, y) => {
        const jx = x + (rngHash(x, y) - 0.5) * 10;
        const jy = y + (rngHash(y, x) - 0.5) * 10;
        if (!this._landmarkClear(jx, jy, 24, { skipThicket: true })) return;
        const scale = 0.44 + rngHash(x + 7, y - 3) * 0.07;
        const key = rngHash(x * 1.3, y * 0.7) < 0.55 ? 'props/tree-pine' : 'props/tree-pine-2';
        const flip = rngHash(x - 5, y + 9) < 0.5;
        const tint = rngHash(x + 2, y + 4) < 0.35 ? { color: '#2e6a3c', alpha: 0.2 } : null;
        this._addTree(key, jx, jy, scale, 26, flip, tint ? { tint: tint } : null);
        this.thicketProps.push({ x: jx, y: jy, r: 26 });
      });
    }
  };

  // Rocky highland cliff ridges: continuous outcrops that carve passes and
  // valleys between biomes. Placed before scattered outcrops so those keep
  // clear of the ridge line.
  World.prototype._buildRidges = function () {
    const runs = this.ridges || [];
    for (let r = 0; r < runs.length; r++) {
      const run = runs[r];
      const pts = run.pts || run;
      if (!pts || pts.length < 2) continue;
      walkPolyline(pts, 270, (x, y) => {
        const jx = x + (rngHash(x, y) - 0.5) * 30;
        const jy = y + (rngHash(y, x) - 0.5) * 30;
        if (!this._landmarkClear(jx, jy, 170, { skipCliff: true })) return;
        const scale = 1.0 + rngHash(x + 3, y + 1) * 0.12;
        const rot = rngHash(x * 1.7, y * 0.9) * TAU;
        this._addProp('props/cliff-outcrop', jx, jy, scale, { rot: rot });
        this._addCollider({ x: jx, y: jy - 8, r: 145 * scale });
        this.cliffProps.push({ x: jx, y: jy, r: 195 * scale });
      });
    }
  };

  // ---- home-grown mountain ranges, peaks and Frostpeak Pass -------------
  // The terraced elevation humps live in `RS.Mountains` and are rendered by
  // the terrain shader in js/scene3d.js. This builder chains the home-grown
  // ridge GLB pieces along each range axis, sets one footprint collider per
  // peak, rings the flat plateau shelves with alpine pines and dresses the
  // Frostpeak Pass with sheer cliff walls, a gateway arch, beacon cairns,
  // rock faces, ore ledges and mossy plateau shelves. Pieces whose footprint
  // would sit inside a settlement pad or cut into a lane are skipped, so the
  // ranges read as natural passes through the rock wall. Colliders are
  // capsule chains over the authored footprints (step 72 for ridges, 56 for
  // walls, sized so a player of radius 15 is blocked cleanly outside the
  // talus while every lane, pass opening and pad stays fully walkable).
  World.prototype._buildMountains = function (seed) {
    const MT = RS.Mountains;
    this.mountainProps = [];
    if (!MT) return;
    const rng = U.mulberry32((seed ^ 0x5b6d37c1) >>> 0);
    const nearOut = [];

    // Terraced ranges along the map rim: ridge GLB pieces chained end to end
    // with capsule colliders covering the talus footprint.
    for (let i = 0; i < MT.ranges.length; i++) {
      const rg = MT.ranges[i];
      const fr = rg.footprintReach;
      const authLen = MT_AUTH_LEN[rg.model] || 960;
      for (let k = 0; k < rg.pieces.length; k++) {
        const pc = rg.pieces[k];
        if (!MT.padClear(pc.x, pc.y, fr + 14)) continue;
        const halfL = authLen * pc.scale * 0.5;
        const cosA = Math.cos(pc.rot), sinA = Math.sin(pc.rot);
        if (segNearRoad(pc.x - cosA * halfL, pc.y - sinA * halfL,
                        pc.x + cosA * halfL, pc.y + sinA * halfL,
                        MT_ROAD_PAD + fr * 1.3 + 6)) continue;
        this._addProp(rg.model, pc.x, pc.y, pc.scale, {
          rot: pc.rot,
          tint: rg.snow ? { color: '#e8f2fb', alpha: 0.12 } : { color: '#cfc6b4', alpha: 0.10 },
          shadow: { rx: fr * 0.85, ry: fr * 0.30, ox: 2, oy: 5, alpha: 0.3 },
        });
        const nCol = Math.max(2, Math.round((halfL * 2) / 72));
        for (let c = 0; c < nCol; c++) {
          const t = -halfL + (c / (nCol - 1)) * halfL * 2;
          this._addCollider({ x: pc.x + cosA * t, y: pc.y + sinA * t, r: fr + 4, mt: true });
        }
        this.mountainProps.push({ kind: 'ridge', id: rg.id, x: pc.x, y: pc.y, r: fr, snow: rg.snow });

        // Alpine pine belt on the plateau shelf: the flat shelf between the
        // ridge talus and the shoulder drop, on the side facing the heart of
        // the map. Snow ranges get frost-rimed pines.
        const nx = -sinA, ny = cosA;
        const inward = nx * (this.w * 0.5 - pc.x) + ny * (this.h * 0.5 - pc.y) >= 0 ? 1 : -1;
        const shelfLo = fr + 78, shelfHi = rg.foot - 96;
        if (shelfHi > shelfLo + 30) {
          const nTree = 4 + Math.floor(rng() * 2);
          for (let s = 0; s < nTree; s++) {
            const t = ((s + 0.35 + rng() * 0.3) / nTree) * halfL * 2 - halfL;
            const bx = pc.x + cosA * t, by = pc.y + sinA * t;
            const lat = shelfLo + rng() * (shelfHi - shelfLo);
            const tx = bx + inward * nx * lat, ty = by + inward * ny * lat;
            if (tx < 200 || ty < 200 || tx > this.w - 200 || ty > this.h - 200) continue;
            if (MT.padAtten(tx, ty) < 0.995) continue;
            if (MT.elevation(tx, ty) < rg.H * 0.98) continue;
            if (pathNear(tx, ty, MT.ROAD_CUT + MT.ROAD_CUT_FADE + 24)) continue;
            let clash = false;
            const near = this.nearColliders(tx, ty, 90, nearOut);
            for (let q = 0; q < near.length; q++) {
              const cc = near[q];
              if (cc.mt) continue;
              const cr = cc.r !== undefined ? cc.r : Math.max(cc.w || 0, cc.h || 0) * 0.5;
              const ddx = tx - cc.x, ddy = ty - cc.y, rr = cr + 30;
              if (ddx * ddx + ddy * ddy < rr * rr) { clash = true; break; }
            }
            if (clash) continue;
            const rv = rng();
            const kind = rv < 0.48 ? { key: 'props/tree-pine', r: 12 }
              : (rv < 0.84 ? { key: 'props/tree-pine-2', r: 15 } : { key: 'props/tree-oak', r: 18 });
            const sTree = kind.key === 'props/tree-oak' ? 0.36 + rng() * 0.06 : 0.35 + rng() * 0.08;
            const tint = rg.snow ? { color: '#b7cfe4', alpha: 0.22 } : { color: '#c9c3b4', alpha: 0.16 };
            this._addTree(kind.key, tx, ty, sTree, kind.r, rng() < 0.5, { tint: tint });
          }
        }
      }
    }

    // Craggy peaks: one GLB summit each with a single footprint collider.
    for (let i = 0; i < MT.peaks.length; i++) {
      const pk = MT.peaks[i];
      const fr = pk.footprintReach * pk.scale;
      if (!MT.padClear(pk.x, pk.y, fr + 14)) continue;
      if (pathNear(pk.x, pk.y, MT_ROAD_PAD + fr * 1.05 + 6)) continue;
      this._addProp(pk.model, pk.x, pk.y, pk.scale, {
        rot: 0.6 + i * 2.1 + rng() * 0.6,
        tint: pk.snow ? { color: '#eef6ff', alpha: 0.12 } : { color: '#d6c9b2', alpha: 0.12 },
        shadow: { rx: fr * 0.8, ry: fr * 0.28, ox: 2, oy: 5, alpha: 0.32 },
      });
      this._addCollider({ x: pk.x, y: pk.y, r: fr, mt: true });
      this.mountainProps.push({ kind: 'peak', id: pk.id, x: pk.x, y: pk.y, r: fr, snow: pk.snow });
    }

    // Frostpeak Pass: cliff walls on both sides of the lane, the stone
    // gateway arch, beacon cairns (lookouts), rock faces, ore ledges and
    // mossy plateau shelves.
    for (let i = 0; i < MT.passes.length; i++) {
      const pass = MT.passes[i];
      for (let w = 0; w < pass.walls.length; w++) {
        const wall = pass.walls[w];
        const authLen = MT_AUTH_LEN[wall.model] || 480;
        const colR = wall.colliderR + 1;
        for (let k = 0; k < wall.pieces.length; k++) {
          const pc = wall.pieces[k];
          this._addProp(wall.model, pc.x, pc.y, pc.scale, {
            rot: pc.rot,
            tint: wall.tint || null,
            shadow: { rx: wall.colliderR * 0.9, ry: 20, ox: 2, oy: 5, alpha: 0.32 },
          });
          const halfL = authLen * pc.scale * 0.5;
          const cosA = Math.cos(pc.rot), sinA = Math.sin(pc.rot);
          const nCol = Math.max(2, Math.round((halfL * 2) / 56));
          for (let c = 0; c < nCol; c++) {
            const t = -halfL + (c / (nCol - 1)) * halfL * 2;
            this._addCollider({ x: pc.x + cosA * t, y: pc.y + sinA * t, r: colR, mt: true });
          }
          this.mountainProps.push({ kind: 'wall', id: wall.name, x: pc.x, y: pc.y, r: colR });
        }
      }
      for (let a = 0; a < pass.arches.length; a++) {
        const arch = pass.arches[a];
        this._addProp(arch.model, arch.x, arch.y, arch.scale, {
          rot: arch.rot,
          tint: arch.tint || null,
          shadow: { rx: 110 * arch.scale, ry: 22, ox: 2, oy: 5, alpha: 0.32 },
        });
        for (let p = 0; p < arch.piers.length; p++) {
          const pier = arch.piers[p];
          this._addCollider({ x: pier.x, y: pier.y, r: pier.r, mt: true });
        }
        this.mountainProps.push({ kind: 'arch', id: pass.id, x: arch.x, y: arch.y, r: 90 * arch.scale });
      }
      for (let c = 0; c < pass.cairns.length; c++) {
        const cairn = pass.cairns[c];
        this._addFire(cairn.model, cairn.x, cairn.y, cairn.scale, 'brazier', 1, {
          fireH: cairn.fireH,
          glowMul: cairn.glowMul,
          rot: cairn.rot,
          r: cairn.colliderR,
          tint: { color: '#cbd4dd', alpha: 0.12 },
        });
        const cc = this.colliders[this.colliders.length - 1];
        if (cc) cc.mt = true;
        this.mountainProps.push({ kind: 'cairn', id: pass.id, x: cairn.x, y: cairn.y, r: cairn.colliderR });
      }
      for (let r = 0; r < pass.rockFaces.length; r++) {
        const rf = pass.rockFaces[r];
        this._addProp(rf.model, rf.x, rf.y, rf.scale, {
          rot: rf.rot,
          tint: rf.tint || null,
          shadow: { rx: 120 * rf.scale, ry: 20, ox: 2, oy: 5, alpha: 0.3 },
        });
        this._addCollider({ x: rf.x, y: rf.y, r: rf.colliderR, mt: true });
        this.mountainProps.push({ kind: 'rockface', id: pass.id, x: rf.x, y: rf.y, r: rf.colliderR });
      }
      for (let o = 0; o < pass.oreLedges.length; o++) {
        const ol = pass.oreLedges[o];
        this._addProp(ol.model, ol.x, ol.y, ol.scale, {
          rot: ol.rot,
          tint: ol.tint || null,
          shadow: { rx: 90 * ol.scale, ry: 18, ox: 2, oy: 5, alpha: 0.3 },
        });
        this._addCollider({ x: ol.x, y: ol.y, r: ol.colliderR, mt: true });
        this.mountainProps.push({ kind: 'ore', id: pass.id, x: ol.x, y: ol.y, r: ol.colliderR });
      }
      for (let p = 0; p < pass.plateauLedges.length; p++) {
        const pl = pass.plateauLedges[p];
        this._addProp(pl.model, pl.x, pl.y, pl.scale, {
          rot: pl.rot,
          tint: pl.tint || null,
          shadow: { rx: 90 * pl.scale, ry: 16, ox: 2, oy: 5, alpha: 0.28 },
        });
        this._addCollider({ x: pl.x, y: pl.y, r: pl.colliderR, mt: true });
        this.mountainProps.push({ kind: 'plateau', id: pass.id, x: pl.x, y: pl.y, r: pl.colliderR });
      }
    }
  };

  // True when a tree/boulder can be placed at (x,y) without crowding the
  // river, bridge, zones, spawn, camps, villages, ruin yards, lanes or pads.
  // `opts.skipThicket` / `opts.skipCliff` let a thicket or ridge builder
  // chain its own pieces without rejecting its neighbours.
  World.prototype._landmarkClear = function (x, y, pad, opts) {
    pad = pad || 0;
    const skipThicket = !!(opts && opts.skipThicket);
    const skipCliff = !!(opts && opts.skipCliff);
    if (x < 130 || y < 130 || x > this.w - 130 || y > this.h - 130) return false;
    // Scatter props, trees and ruins stay off the mountain humps (the ranges
    // carry their own alpine pine belt on the plateau shelves).
    if (RS.Mountains && RS.Mountains.elevation(x, y) > 24) return false;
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
    const wCamps = (RS.WorldVillages && RS.WorldVillages.WAYFARER_CAMPS) || [];
    for (let i = 0; i < wCamps.length; i++) {
      if (Math.hypot(x - wCamps[i].x, y - wCamps[i].y) < 260 + pad) return false;
    }
    if (RS.WorldCities && RS.WorldCities.inHavenCrossing && RS.WorldCities.inHavenCrossing(x, y, pad)) return false;
    const buildings = this.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const x0 = b.x0 * TILE - 130 - pad, x1 = (b.x1 + 1) * TILE + 130 + pad;
      const y0 = b.y0 * TILE - 130 - pad, y1 = (b.y1 + 1) * TILE + 130 + pad;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return false;
    }
    if (LAKE && this.lakeNear(x, y, (LAKE.shore || 130) + pad)) return false;
    if (RS.WorldWaterways && RS.WorldWaterways.extraLakeShoreNear && RS.WorldWaterways.extraLakeShoreNear(x, y, pad)) return false;
    if (this.mudAt && this.mudAt(x, y)) return false;
    const frags = this.ruinFragments || [];
    for (let i = 0; i < frags.length; i++) {
      const f = frags[i];
      const dx = x - f.x, dy = y - f.y;
      const rr = 130 + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    const cliffs = this.cliffProps || [];
    if (!skipCliff) {
      for (let i = 0; i < cliffs.length; i++) {
        const c = cliffs[i];
        const dx = x - c.x, dy = y - c.y;
        const rr = c.r + pad;
        if (dx * dx + dy * dy < rr * rr) return false;
      }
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
    const hedges = this.hedgeProps || [];
    for (let i = 0; i < hedges.length; i++) {
      const h = hedges[i];
      const dx = x - h.x, dy = y - h.y;
      const rr = h.r + 28 + pad;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    if (!skipThicket) {
      const thickets = this.thicketProps || [];
      for (let i = 0; i < thickets.length; i++) {
        const t = thickets[i];
        const dx = x - t.x, dy = y - t.y;
        const rr = t.r + 22 + pad;
        if (dx * dx + dy * dy < rr * rr) return false;
      }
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
      this._addArch(rx0 + rw * 0.5, ry1 - 42, 1.1, {
        rot: 0,
        shadow: { rx: 100, ry: 20, ox: 3, oy: 6, alpha: 0.32 },
      });

      this._addBoulder('props/rocks-mossy-boulders', rx0 - 30 + (rng() - 0.5) * 14, ry0 + 100 + (rng() - 0.5) * 16, 0.36 + rng() * 0.06, rng() < 0.5);
      this._addBoulder('props/rocks-mossy-boulders', rx1 + 30 + (rng() - 0.5) * 14, ry0 + 120 + (rng() - 0.5) * 16, 0.36 + rng() * 0.06, rng() < 0.5);

      yardCenters.push({ x: rx0 + rw * 0.5, y: ry1 + 100, scale: 0.44 });
    }

    // ---- OSRS-style walled towns ------------------------------------------
    // Each town is a cobbled square ringed by timber-framed inn/tavern,
    // smithy (forge + anvil), guardhouse or chapel, cottages and market stalls,
    // enclosed by a low stone curtain wall with round corner towers and open
    // road gates. All collision footprints match the 3D meshes in scene3d.js.
    const towns = this.townLayouts || [];
    const T = RS.TOWN || {};
    const fp = T.footprints || {};
    // Town buildings/stalls/street furniture are authored at the old small
    // scale; 1.2x brings cottages to ~270-330 px tall with ~115 px doorways so
    // the 70-px adventurer fits through every door and reads as a real visitor.
    const TS = 1.2;
    const shadowByKey = {
      'props/town-inn-saw': { rx: 211, ry: 34, ox: 6, oy: 11, alpha: 0.34 },
      'props/town-inn-fish': { rx: 211, ry: 34, ox: 6, oy: 11, alpha: 0.34 },
      'props/town-guardhouse': { rx: 199, ry: 31, ox: 6, oy: 11, alpha: 0.34 },
      'props/town-chapel': { rx: 194, ry: 31, ox: 6, oy: 11, alpha: 0.34 },
      'props/town-smithy': { rx: 192, ry: 31, ox: 6, oy: 11, alpha: 0.34 },
      'props/town-stall-produce': { rx: 65, ry: 18, ox: 2.4, oy: 6, alpha: 0.3 },
      'props/town-stall-fish': { rx: 65, ry: 18, ox: 2.4, oy: 6, alpha: 0.3 },
      'props/town-stall-cloth': { rx: 65, ry: 18, ox: 2.4, oy: 6, alpha: 0.3 },
      'props/town-stall-goods': { rx: 65, ry: 18, ox: 2.4, oy: 6, alpha: 0.3 },
      'props/town-bench': { rx: 41, ry: 13, ox: 2.4, oy: 4.8, alpha: 0.3 },
      'props/town-lamppost': { rx: 18, ry: 11, ox: 2.4, oy: 4.8, alpha: 0.28 },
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
        if (!g.gatehouse) {
          for (let p = 0; p < g.piers.length; p++) {
            const pier = g.piers[p];
            this._addCollider({
              x: pier.x, y: pier.y,
              w: g.pierW, h: g.pierD,
              br: Math.hypot(g.pierW, g.pierD) / 2,
            });
            this.townLights.push({
              // Crown lantern sits at authored y 122.4 on the 1.65x gate_pier
              // GLB (~202 world px, just under the pier's 243-px cap).
              x: pier.x, y: pier.y, h: layout.pierH * 0.834, r: 132,
              color: '#ffd98a', kind: 'lantern',
              ph: ti * 1.7 + p * 2.1 + gi * 1.3,
            });
          }
        }
        const gy = g.dir === 'north'
          ? vy - layout.HY - layout.wallTh / 2 - 30
          : vy + layout.HY + layout.wallTh / 2 + 30;
        const bxOff = g.gatehouse ? 236 : (g.half + g.pierW + 36);
        this._addFire('props/brazier', vx + g.cx - bxOff, gy, 0.46, 'brazier');
        this._addFire('props/brazier', vx + g.cx + bxOff, gy, 0.46, 'brazier');
      }
      // Well or fountain at the heart of the cobbled square.
      if (v.fountain) {
        const f = v.fountain;
        const fx = vx + f.x, fy = vy + f.y;
        const fpt = fp[f.key] || { r: 48 };
        this._addProp(f.key, fx, fy, TS, {
          rot: 0,
          shadow: { rx: 54 * TS, ry: 16 * TS, ox: 2 * TS, oy: 6 * TS, alpha: 0.34 },
        });
        this._addCollider({ x: fx, y: fy, r: fpt.r });
        this.townLights.push({
          x: fx, y: fy, h: ((f.key === 'props/town-fountain' || f.key === 'props/landmark-fountain') ? 72 : 44) * TS,
          r: 136 * TS, color: (f.key === 'props/town-fountain' || f.key === 'props/landmark-fountain') ? '#8fe6ff' : '#ffe2a4',
          kind: (f.key === 'props/town-fountain' || f.key === 'props/landmark-fountain') ? 'fountain' : 'well',
          ph: ti * 2.3,
        });
      }
      // Town campfire: the safe-rest spot in the cobbled square.
      if (v.campfire) {
        const cf = v.campfire;
        this._addFire('props/campfire-stone-ring', vx + cf.x, vy + cf.y,
          (cf.scale || 0.38) * TS, 'campfire', CAMPFIRE_ART_MUL, { smoke: true, safeR: 132 });
      }
      // Buildings: inn/tavern, smithy, guardhouse/chapel and cottages.
      const buildings = v.buildings || [];
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi];
        const rot = townFaceRot(b.face || 'south');
        const bx = vx + b.x, by = vy + b.y;
        const bScale = b.scale !== undefined ? b.scale : TS;
        const fpt = fp[b.key] || { hw: 150, hd: 115 };
        this._addProp(b.key, bx, by, bScale, {
          rot: rot,
          shadow: shadowByKey[b.key] || { rx: 150 * bScale, ry: 26 * bScale, ox: 4 * bScale, oy: 8 * bScale, alpha: 0.34 },
        });
        if (fpt.r !== undefined) {
          this._addCollider({ x: bx, y: by, r: fpt.r });
        } else {
          const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
          const halfW = fpt.hw * cs + fpt.hd * sn;
          const halfD = fpt.hw * sn + fpt.hd * cs;
          this._addCollider({
            x: bx, y: by, w: halfW * 2, h: halfD * 2,
            br: Math.hypot(halfW * 2, halfD * 2) / 2,
          });
        }
        if (b.beacon) {
          this.townLights.push({
            x: bx, y: by, h: 365 * bScale, r: 280,
            color: '#ffe4a0', kind: 'lantern', ph: ti * 1.3 + bi,
          });
        } else if (b.arcaneBeacon) {
          this.townLights.push({
            x: bx, y: by, h: 610 * bScale, r: 280,
            color: '#c49bff', kind: 'lantern', ph: ti * 1.7 + bi,
          });
        }
        // Smithy forge hearth: flame-only anchor matched to the 3D forge bowl
        // at local (-82, 88) on the 1.2x-scaled building (front-left as it
        // faces the square).
        if (b.key === 'props/town-smithy') {
          const lx = -82 * TS, lz = 88 * TS;
          const fx = bx + lx * Math.cos(rot) - lz * Math.sin(rot);
          const fy = by + lx * Math.sin(rot) + lz * Math.cos(rot);
          this._addFire('props/brazier', fx, fy, 0.7 * TS, 'brazier', 1, {
            fireOnly: true, noCollider: true, fireH: 47 * TS, glowMul: 1.6,
          });
        } else if (b.key === 'props/town-inn-saw' || b.key === 'props/town-inn-fish') {
          // Warm door lantern over the tavern entrance (local 54, 126).
          const lx = 54 * TS, lz = 126 * TS;
          const fx = bx + lx * Math.cos(rot) - lz * Math.sin(rot);
          const fy = by + lx * Math.sin(rot) + lz * Math.cos(rot);
          this.townLights.push({
            x: fx, y: fy, h: 110 * TS, r: 74 * TS, color: '#ffd98a', kind: 'lantern',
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
        this._addProp(s.key, sx, sy, TS, {
          rot: rot,
          shadow: shadowByKey[s.key] || { rx: 54 * TS, ry: 15 * TS, ox: 2 * TS, oy: 5 * TS, alpha: 0.3 },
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
        // Hero-proportional bench (92.7 px authored tall -> ~53 px at TS*0.48).
        const bScale = TS * 0.48, bFit = bScale / TS;
        this._addProp('props/town-bench', bx, by, bScale, {
          rot: rot,
          shadow: shadowByKey['props/town-bench'],
        });
        const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
        const halfW = (fpt.hw * cs + fpt.hd * sn) * bFit;
        const halfD = (fpt.hw * sn + fpt.hd * cs) * bFit;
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
        this._addProp('props/town-lamppost', lx, ly, TS, {
          rot: (li % 2) ? Math.PI / 2 : -Math.PI / 2,
          shadow: shadowByKey['props/town-lamppost'],
        });
        this._addCollider({ x: lx, y: ly, r: 12 });
        this.townLights.push({
          // Lamppost GLB lantern glass core is authored at y 100.4.
          x: lx, y: ly, h: 100.4 * TS, r: 96 * TS, color: '#ffd98a', kind: 'lantern',
          ph: ti * 3.1 + li * 1.6,
        });
      }
      // Major city extras: grand gatehouses, stone quays, timber harbor piers, moored boats and cloister arches.
      const extras = v.extras || [];
      for (let ei = 0; ei < extras.length; ei++) {
        const ex = extras[ei];
        const rot = townFaceRot(ex.face || 'south');
        const exX = vx + ex.x, exY = vy + ex.y;
        const exScale = ex.scale !== undefined ? ex.scale : 1.0;
        if (ex.fire) {
          this._addFire(ex.key, exX, exY, exScale, ex.fire);
          continue;
        }
        const opts = { rot: rot, shadow: ex.walkable ? null : { rx: 110 * exScale, ry: 22 * exScale, ox: 4, oy: 8, alpha: 0.3 } };
        if (ex.fixedY !== undefined) opts.fixedY = ex.fixedY;
        this._addProp(ex.key, exX, exY, exScale, opts);
        if (ex.light) {
          this.townLights.push({
            x: exX, y: exY, h: (ex.light.h || 72) * exScale, r: ex.light.r || 160,
            color: ex.light.color || '#ffaa55', kind: 'lantern', ph: ti * 1.9 + ei * 1.3,
          });
        }
        if (ex.harborPier) {
          this.harborPiers.push({ x: exX, y: exY, hw: 34 * exScale, hd: 135 * exScale });
        } else if (ex.gatehouse) {
          // Flanking drum-tower colliders leave the central portcullis archway open.
          this._addCollider({ x: exX - 150 * exScale, y: exY, r: 58 * exScale });
          this._addCollider({ x: exX + 150 * exScale, y: exY, r: 58 * exScale });
          this.townLights.push({ x: exX - 120 * exScale, y: exY + 54 * exScale, h: 210 * exScale, r: 150, color: '#ffd98a', kind: 'lantern', ph: ti + ei });
          this.townLights.push({ x: exX + 120 * exScale, y: exY + 54 * exScale, h: 210 * exScale, r: 150, color: '#ffd98a', kind: 'lantern', ph: ti + ei + 1.5 });
        } else if (ex.arch) {
          // Cloister arch pillar colliders at both ends leave the arcade bay walkable.
          const cs = Math.cos(rot), sn = Math.sin(rot);
          const pxOff = 68 * exScale;
          this._addCollider({ x: exX - pxOff * cs, y: exY - pxOff * sn, r: 14 * exScale });
          this._addCollider({ x: exX + pxOff * cs, y: exY + pxOff * sn, r: 14 * exScale });
        } else if (!ex.walkable) {
          const efpt = fp[ex.key];
          if (efpt) {
            if (efpt.r !== undefined) {
              this._addCollider({ x: exX, y: exY, r: efpt.r });
            } else {
              const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
              const hw = efpt.hw * cs + efpt.hd * sn;
              const hd = efpt.hw * sn + efpt.hd * cs;
              this._addCollider({ x: exX, y: exY, w: hw * 2, h: hd * 2, br: Math.hypot(hw * 2, hd * 2) / 2 });
            }
          }
        }
      }
    }

    // ---- spawn clearing ruins (replaced by Haven Crossing plaza when WorldCities is loaded) ----
    const sp = this.spawn;
    if (!(RS.WorldCities && RS.WorldCities.build)) {
      this._addWall('props/ruin-wall-long', sp.x - 447, sp.y - 200, WALL_SCALE, 'long', { flip: false });
      this._addWall('props/ruin-wall-long', sp.x + 447, sp.y - 180, WALL_SCALE, 'long', { flip: true });
      this._addWall('props/ruin-wall-low', sp.x - 412, sp.y + 215, WALL_SCALE * 0.94, 'low', { flip: false });
      this._addWall('props/ruin-wall-corner', sp.x + 388, sp.y + 250, WALL_SCALE * 1.02, 'corner', { flip: false });
      this._addPillar('props/ruin-pillar-tall', sp.x - 527, sp.y - 40, PILLAR_TALL_SCALE);
      this._addPillar('props/ruin-pillar-tall', sp.x + 523, sp.y - 20, PILLAR_TALL_SCALE);
    }

    // ---- far-visible landmarks, cave entrances, crossroads and funnel walls ----
    const lms = this.landmarks || [];
    for (let i = 0; i < lms.length; i++) {
      const lm = lms[i];
      if (lm.kind === 'tower') this._buildWatchtower(lm);
      else if (lm.kind === 'dead_tree') this._buildDeadTree(lm);
      else if (lm.kind === 'shrine') this._buildShrine(lm);
      else if (lm.kind === 'signal_fire') this._buildSignalFire(lm);
      else if (lm.kind === 'windmill') this._buildWindmill(lm);
      else if (lm.kind === 'abbey_ruin') this._buildAbbeyRuin(lm);
      else if (lm.kind === 'lighthouse') this._buildLighthouse(lm);
    }
    for (let i = 0; i < this.caveEntrances.length; i++) this._buildCaveEntrance(this.caveEntrances[i]);
    if (RS.WorldDungeonApproaches && RS.WorldDungeonApproaches.buildWorld) RS.WorldDungeonApproaches.buildWorld(this, seed);
    this._buildCrossroads();
    this._buildFences();
    this._buildPois();
    this._buildFields();
    this._buildThickets();
    this._buildRidges();
    this._buildMountains(seed);
    if (RS.WorldMountains && RS.WorldMountains.build) RS.WorldMountains.build(this, seed);
    if (RS.WorldDensity && RS.WorldDensity.build) RS.WorldDensity.build(this, seed);
    if (RS.WorldBiomes && RS.WorldBiomes.build) RS.WorldBiomes.build(this, seed);
    if (RS.WorldRiskLayout && RS.WorldRiskLayout.build) RS.WorldRiskLayout.build(this, seed);
    if (RS.WorldPois && RS.WorldPois.build) RS.WorldPois.build(this, seed);
    if (RS.WorldVillages && RS.WorldVillages.build) RS.WorldVillages.build(this, seed);
    if (RS.WorldRoads && RS.WorldRoads.build) RS.WorldRoads.build(this, seed);
    if (RS.WorldWaterways && RS.WorldWaterways.build) RS.WorldWaterways.build(this, seed);
    if (RS.WorldCities && RS.WorldCities.build) RS.WorldCities.build(this, seed);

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
      if (RS.Mountains && RS.Mountains.elevation(x, y) > 20) return;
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
      for (let x = 18 + row * 20; x <= this.w - 18; x += 76 + rng() * 44) {
        rim(x + (rng() - 0.5) * 24, off + (rng() - 0.5) * 26);
      }
      for (let x = 26 - row * 18; x <= this.w - 26; x += 80 + rng() * 44) {
        rim(x + (rng() - 0.5) * 24, this.h - off - (rng() - 0.5) * 26);
      }
    }
    for (let row = 0; row < 2; row++) {
      const off = row === 0 ? 22 : rimBand + 24;
      for (let y = 26 + row * 20; y <= this.h - 26; y += 78 + rng() * 40) {
        rim(off + (rng() - 0.5) * 26, y + (rng() - 0.5) * 24);
      }
      for (let y = 30 - row * 16; y <= this.h - 30; y += 80 + rng() * 40) {
        rim(this.w - off - (rng() - 0.5) * 26, y + (rng() - 0.5) * 24);
      }
    }

    // ---- scattered old ruin fragments across the Ruined Haven biome ----
    // Broken wall stumps and short pillars dot the old-ruins belt so it reads
    // as one continuous ruined settlement rather than only the landmark yards.
    const fragCell = 1400;
    const fragCols = Math.ceil(this.w / fragCell);
    const fragRows = Math.ceil(this.h / fragCell);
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
          this._addArch(fx, fy, 1.0, { rot: (frng() - 0.5) * 0.5 });
        }
        this.ruinFragments.push({ x: fx, y: fy });
      }
    }

    // ---- rocky cliff outcrops with ore veins in the highlands ----
    // Stacked rock ledges and exposed rune-ore crystals dot the Frostpeak
    // foothills. They are solid (with a collider) and pushed into cliffProps
    // so copse/lone trees placed later keep clear of them.
    const cliffCell = 1150;
    const cliffCols = Math.ceil(this.w / cliffCell);
    const cliffRows = Math.ceil(this.h / cliffCell);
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
    const copseCols = Math.ceil(this.w / copseCell);
    const copseRows = Math.ceil(this.h / copseCell);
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
      const tx = 150 + rng() * (this.w - 300);
      const ty = 150 + rng() * (this.h - 300);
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
      const bx = 150 + rng() * (this.w - 300);
      const by = 150 + rng() * (this.h - 300);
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

    // ---- fallen mossy logs scattered through woods, bog and ruins ----
    const logRng = U.mulberry32((seed ^ 0x7f3a51b9) >>> 0);
    for (let i = 0; i < 280; i++) {
      const lx = 170 + logRng() * (this.w - 340);
      const ly = 170 + logRng() * (this.h - 340);
      const lb = biomeAt(lx, ly);
      const lbId = lb && lb.id ? lb.id : '';
      const chance = lbId === 'pines' ? 0.58 : (lbId === 'mirebog' ? 0.6 : (lbId === 'ruins' ? 0.5 : 0.3));
      if (logRng() > chance) continue;
      const sc = 0.86 + logRng() * 0.48;
      const rot = logRng() * TAU;
      const ca = Math.cos(rot), sa = Math.sin(rot);
      if (!this._landmarkClear(lx, ly, 30)) continue;
      if (!this._landmarkClear(lx + ca * 62 * sc, ly + sa * 62 * sc, 12)) continue;
      if (!this._landmarkClear(lx - ca * 62 * sc, ly - sa * 62 * sc, 12)) continue;
      if (this.nearColliders(lx, ly, 26 + 70 * sc).length) continue;
      this._addFallenLog(lx, ly, sc, rot, null);
    }

    // ---- campfires: spawn clearing, ruin yards, villages ----
    this._addFire('props/campfire-stone-ring', sp.x - 152, sp.y - 80, 0.46, 'campfire', CAMPFIRE_ART_MUL, { smoke: true, smokeBig: true });
    for (let i = 0; i < yardCenters.length; i++) {
      const f = yardCenters[i];
      this._addFire('props/campfire-stone-ring', f.x, f.y, f.scale, 'campfire', CAMPFIRE_ART_MUL, { smoke: true });
    }
    // (Town campfires and gate-flanking braziers are placed in the town loop.)

    // ---- braziers: extraction approaches, bridge ends ----
    const braziers = [
      // Moon Gate approach.
      { x: 11680, y: 760, scale: 0.46 },
      { x: 12320, y: 760, scale: 0.46 },
      // Vesper Shrine approach.
      { x: 22860, y: 7770, scale: 0.46 },
      { x: 22860, y: 8230, scale: 0.46 },
      // Ashen Gate approach.
      { x: 10160, y: 15240, scale: 0.46 },
      { x: 10160, y: 15560, scale: 0.46 },
      // Westwood Gate approach.
      { x: 1520, y: 7700, scale: 0.46 },
      { x: 1680, y: 8060, scale: 0.46 },
      // Oldwood Gate approach.
      { x: 3430, y: 1110, scale: 0.46 },
      { x: 3670, y: 1150, scale: 0.46 },
      // Emberwatch Gate approach.
      { x: 21150, y: 7520, scale: 0.46 },
      { x: 21480, y: 7520, scale: 0.46 },
      // Duskwood Gate approach.
      { x: 20340, y: 13720, scale: 0.46 },
      { x: 20660, y: 13720, scale: 0.46 },
      // Mirefen Gate approach.
      { x: 15380, y: 14540, scale: 0.46 },
      { x: 15780, y: 14540, scale: 0.46 },
      // Boss lair thresholds.
      { x: 8520, y: 3520, scale: 0.46 },
      { x: 8880, y: 3520, scale: 0.46 },
      { x: 10720, y: 7120, scale: 0.46 },
      { x: 11080, y: 7120, scale: 0.46 },
      { x: 16620, y: 4520, scale: 0.46 },
      { x: 16980, y: 4520, scale: 0.46 },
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
            ey + BRIDGE_SIN * 46 * e + ny * (hw + 36) * side, 0.42, 'brazier');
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
      const tPad = Math.max((RS.TOWN && RS.TOWN.padR) || 1000, Math.max(v.wallHalfX || v.wallHalf || 611, v.wallHalfY || v.wallHalf || 611) + 400);
      const e = makeEllipse(v.x, v.y, tPad, tPad, 0);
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
      if (cv.isRaid) patches.push(makeEllipse(cv.x, cv.y + 36, 190, 145, 0.04));
      else if (kind === 'mine') patches.push(makeEllipse(cv.x, cv.y + 28, 160, 120, 0.05));
      else if (kind === 'crypt') patches.push(makeEllipse(cv.x, cv.y + 28, 168, 124, 0.05));
      else patches.push(makeEllipse(cv.x, cv.y + 24, 152, 114, 0.05));
    }
    // Hilltop lookout ruins sit on worn flagstone plinths.
    const pois = this.pois || [];
    for (let i = 0; i < pois.length; i++) {
      const p = pois[i];
      if (p.kind === 'lookout') patches.push(makeEllipse(p.x, p.y + 4, 165, 110, p.rot || 0));
    }
    // Flagstone outcrops scattered through the woods, weighted by biome:
    // rocky highlands and old ruins are strewn with stone slabs, while the
    // bog and pine forest keep only a few.
    const OUTCROP_P = { highlands: 0.95, ruins: 0.9, shore: 0.55, pines: 0.32, mirebog: 0.12 };
    for (let i = 0; i < 48; i++) {
      const rngO = cellRng(this.seed, i, 7, 0x3c6ef372);
      const x = 300 + rngO() * (this.w - 600);
      const y = 300 + rngO() * (this.h - 600);
      const b = RS.Biomes && RS.Biomes.at ? RS.Biomes.at(x, y) : null;
      const p = b && OUTCROP_P[b.id] !== undefined ? OUTCROP_P[b.id] : 0.4;
      if (rngO() > p) continue;
      const rx = 70 + rngO() * 46, ry = 48 + rngO() * 30, rot = (rngO() - 0.5) * 0.8;
      if (RIVER && x > RIVER_MINX && x < RIVER_MAXX && this.riverNear(x, y, RIVER_SHORE + 40)) continue;
      if (LAKE && this.lakeNear(x, y, (LAKE.shore || 130) + 40)) continue;
      if (RS.WorldWaterways && RS.WorldWaterways.extraLakeShoreNear && RS.WorldWaterways.extraLakeShoreNear(x, y, 40)) continue;
      if (this.mudAt && this.mudAt(x, y)) continue;
      if (RS.Mountains && RS.Mountains.elevation(x, y) > 20) continue;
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
      const idx = gy * this.gridCols + gx;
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
    const x1 = Math.min(this.w, x0 + CHUNK), y1 = Math.min(this.h, y0 + CHUNK);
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
    const sgx1 = Math.min(this.gridCols - 1, Math.floor((qx1 + shadowReach) / GRID_CELL));
    const sgy0 = Math.max(0, Math.floor((qy0 - shadowReach) / GRID_CELL));
    const sgy1 = Math.min(this.gridRows - 1, Math.floor((qy1 + shadowReach) / GRID_CELL));
    for (let gy = sgy0; gy <= sgy1; gy++) {
      for (let gx = sgx0; gx <= sgx1; gx++) {
        const b = this._shadowBuckets[gy * this.gridCols + gx];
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
        if (x < 12 || y < 12 || x > this.w - 12 || y > this.h - 12) continue;
        const onStone = self.onFlagstone(x, y);
        const r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng();
        const dTint = bt.decalTint;
        const dTintAlpha = bt.decalTintAlpha || 0.3;
        const tuftCut = bt.tuftCut || 0.44;
        const mixedCut = bt.mixedCut || 0.74;
        if (!onStone) {
          if (RIVER && x > RIVER_MINX && x < RIVER_MAXX && self.riverNear(x, y, RIVER_SHORE * 0.45)) continue;
          if (LAKE && self.lakeNear(x, y, (LAKE.shore || 130) * 0.5)) continue;
          if (RS.WorldWaterways && RS.WorldWaterways.extraLakeNear && RS.WorldWaterways.extraLakeNear(x, y, 45)) continue;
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
        if (x < 40 || y < 40 || x > this.w - 40 || y > this.h - 40) continue;
        if (inZone(x, y, 10) || self.onFlagstone(x, y)) continue;
        if (RIVER && x > RIVER_MINX && x < RIVER_MAXX && self.riverNear(x, y, RIVER_SHORE + 8)) continue;
        if (LAKE && self.lakeNear(x, y, (LAKE.shore || 130) + 8)) continue;
        if (RS.WorldWaterways && RS.WorldWaterways.extraLakeShoreNear && RS.WorldWaterways.extraLakeShoreNear(x, y, 8)) continue;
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
    const chunksX = Math.ceil(this.w / CHUNK);
    const chunksY = Math.ceil(this.h / CHUNK);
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
        const x1 = Math.min(this.w, x0 + CHUNK), y1 = Math.min(this.h, y0 + CHUNK);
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
    const ex = Math.min(this.w, right), ey = Math.min(this.h, bottom);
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
      if (RS.WorldWaterways && RS.WorldWaterways.draw2DGround) RS.WorldWaterways.draw2DGround(ctx, sx, sy, ex, ey);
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

    // ---- tributary creeks (muddy banks + shallow blue water channel) ----
    const creekList = this.creeks || [];
    if (creekList.length) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (let ci = 0; ci < creekList.length; ci++) {
        const cr = creekList[ci];
        const pts = cr.points || [];
        if (pts.length < 2) continue;
        const hw = cr.halfWidth || 52, shore = cr.shore || 26;
        const bank = hw + shore;
        let minx = pts[0][0], maxx = pts[0][0], miny = pts[0][1], maxy = pts[0][1];
        for (let k = 1; k < pts.length; k++) {
          if (pts[k][0] < minx) minx = pts[k][0];
          if (pts[k][0] > maxx) maxx = pts[k][0];
          if (pts[k][1] < miny) miny = pts[k][1];
          if (pts[k][1] > maxy) maxy = pts[k][1];
        }
        if (maxx + bank < sx || minx - bank > ex || maxy + bank < sy || miny - bank > ey) continue;
        // Feathered muddy banks.
        ctx.strokeStyle = dirt;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = bank * 2;
        straightPolyline(ctx, pts);
        ctx.stroke();
        ctx.globalAlpha = 0.62;
        ctx.lineWidth = bank * 1.4;
        straightPolyline(ctx, pts);
        ctx.stroke();
        ctx.globalAlpha = 1;
        // Dark wet bank rim.
        ctx.strokeStyle = 'rgba(34,50,40,0.8)';
        ctx.lineWidth = hw * 2 + 8;
        straightPolyline(ctx, pts);
        ctx.stroke();
        // Creek water channel and pale centre highlight.
        ctx.strokeStyle = '#4d94b4';
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = hw * 2 - 4;
        straightPolyline(ctx, pts);
        ctx.stroke();
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = '#76b8d2';
        ctx.lineWidth = hw * 1.1;
        straightPolyline(ctx, pts);
        ctx.stroke();
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#b6e0ee';
        ctx.lineWidth = hw * 0.4;
        straightPolyline(ctx, pts);
        ctx.stroke();
      }
      ctx.restore();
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

    // ---- hedged farm field crop plots (striped tilled rows) ----
    const fieldList = this.fields || [];
    if (fieldList.length) {
      const crops = {
        lumber_wheat: ['#d8b84a', '#c9a83e', '#e3c763', '#9c7a3e'],
        stilt_barley: ['#b7c66a', '#a8b95c', '#c5d47a', '#93894a'],
        wayfarer: ['#8fb85a', '#7fa84f', '#a3c96a', '#8f7f46']
      };
      for (let fi = 0; fi < fieldList.length; fi++) {
        const f = fieldList[fi];
        const reach = Math.hypot(f.rx, f.ry) + 8;
        if (f.x + reach < sx || f.x - reach > ex || f.y + reach < sy || f.y - reach > ey) continue;
        const pal = crops[f.id] || crops.lumber_wheat;
        const ix = Math.max(40, f.rx - 30);
        const iz = Math.max(30, f.ry - 30);
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot || 0);
        const rows = Math.max(3, Math.round((iz * 2) / 32));
        const rowH = (iz * 2) / rows;
        for (let r = 0; r < rows; r++) {
          ctx.fillStyle = pal[r % pal.length];
          ctx.globalAlpha = 0.9;
          ctx.fillRect(-ix, -iz + r * rowH, ix * 2, rowH + 0.5);
        }
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = '#4a7a38';
        ctx.lineWidth = 6;
        ctx.strokeRect(-f.rx, -f.ry, f.rx * 2, f.ry * 2);
        ctx.restore();
      }
    }

    // ---- creek footbridges (timber decks over the creek crossings) ----
    const fbList = this.creekBridges || [];
    if (fbList.length) {
      for (let bi = 0; bi < fbList.length; bi++) {
        const br = fbList[bi];
        const hl = br.halfL + 10, hw = br.halfW;
        const bx = br.x, by = br.y;
        if (bx + hl + hw < sx || bx - hl - hw > ex || by + hl + hw < sy || by - hl - hw > ey) continue;
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(br.angle);
        ctx.fillStyle = '#b98a52';
        ctx.globalAlpha = 0.95;
        ctx.fillRect(-hl, -hw + 4, hl * 2, hw * 2 - 8);
        ctx.fillStyle = '#8a6235';
        ctx.globalAlpha = 0.55;
        for (let k = -3; k <= 3; k++) ctx.fillRect(k * (hl / 3.5), -hw + 6, 2, hw * 2 - 12);
        ctx.strokeStyle = '#6f5332';
        ctx.lineWidth = 4;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.moveTo(-hl, -hw + 4); ctx.lineTo(hl, -hw + 4);
        ctx.moveTo(-hl, hw - 4); ctx.lineTo(hl, hw - 4);
        ctx.stroke();
        ctx.restore();
      }
    }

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
        if (ln.open === false) continue;
        const y0 = ln.dir === 'south' ? v.y + P.halfY : v.y - lay.HY;
        const y1 = ln.dir === 'south' ? v.y + lay.HY : v.y - P.halfY;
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
    if (top < edge) rimShade(0, 0, this.w, edge, 0, 0, 0, edge, 0, 0, this.w, Math.min(edge, this.h));
    if (bottom > this.h - edge) rimShade(0, this.h, this.w, this.h - edge, 0, this.h, 0, this.h - edge, 0, this.h - edge, this.w, edge);
    if (left < edge) rimShade(0, 0, edge, this.h, 0, 0, edge, 0, 0, 0, edge, this.h);
    if (right > this.w - edge) rimShade(this.w, 0, this.w - edge, this.h, this.w, 0, this.w - edge, 0, this.w - edge, 0, edge, this.h);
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

  // 2D fallback glyphs for the home-grown mountain props (only used when
  // WebGL/THREE is unavailable). Ridge and wall pieces chain along their
  // heading so a range reads as a continuous painted rock wall.
  function drawFallbackMountain(ctx, p) {
    const key = p.key;
    const s = p.scale || 1;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot || 0);
    if (key === 'mountains/mountain_ridge' || key === 'mountains/mountain_ridge_snow') {
      const snow = key.indexOf('_snow') !== -1;
      const halfL = 480 * s, fr = 236.0 * s, foot = fr + 340;
      ctx.fillStyle = snow ? 'rgba(188, 208, 230, 0.34)' : 'rgba(214, 206, 186, 0.32)';
      ctx.beginPath(); ctx.ellipse(0, 0, halfL + foot * 0.7, foot, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = snow ? '#8796a8' : '#8c8069';
      ctx.beginPath(); ctx.ellipse(0, 0, halfL + fr * 0.6, fr, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = snow ? '#aebdd0' : '#ab9e84';
      ctx.beginPath(); ctx.ellipse(0, -fr * 0.12, halfL + fr * 0.25, fr * 0.62, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = snow ? 'rgba(255,255,255,0.62)' : 'rgba(255,236,186,0.56)';
      ctx.beginPath(); ctx.ellipse(-halfL * 0.2, -fr * 0.42, halfL * 0.9, fr * 0.3, 0, 0, TAU); ctx.fill();
      if (snow) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 6;
        ctx.setLineDash([18, 26]);
        ctx.beginPath(); ctx.moveTo(-halfL, -fr * 0.4); ctx.lineTo(halfL, -fr * 0.4); ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (key === 'mountains/mountain_peak' || key === 'mountains/mountain_peak_snow') {
      const snow = key.indexOf('_snow') !== -1;
      const fr = 350.6 * s, foot = fr + 340;
      ctx.fillStyle = snow ? 'rgba(188, 208, 230, 0.34)' : 'rgba(214, 206, 186, 0.32)';
      ctx.beginPath(); ctx.arc(0, 0, foot, 0, TAU); ctx.fill();
      ctx.fillStyle = snow ? '#8796a8' : '#8c8069';
      ctx.beginPath(); ctx.arc(0, 0, fr * 1.9, 0, TAU); ctx.fill();
      ctx.fillStyle = snow ? '#aebdd0' : '#ab9e84';
      ctx.beginPath(); ctx.arc(0, 0, fr * 1.2, 0, TAU); ctx.fill();
      ctx.fillStyle = snow ? '#f4f9ff' : '#e7d8b8';
      ctx.beginPath(); ctx.arc(0, 0, fr * 0.46, 0, TAU); ctx.fill();
    } else if (key === 'mountains/cliff_wall' || key === 'mountains/cliff_wall_tall') {
      const authLen = key === 'mountains/cliff_wall_tall' ? 540 : 480;
      const fr = (key === 'mountains/cliff_wall_tall' ? 130 : 110) * s;
      const halfL = authLen * s * 0.5;
      ctx.fillStyle = '#9a9382';
      ctx.beginPath(); ctx.ellipse(0, 0, halfL, fr, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#b7af9a';
      ctx.beginPath(); ctx.ellipse(0, -fr * 0.2, halfL * 0.9, fr * 0.6, 0, 0, TAU); ctx.fill();
    } else if (key === 'mountains/pass_arch') {
      ctx.fillStyle = '#a8a290';
      ctx.fillRect(-90 * s, -22 * s, 36 * s, 44 * s);
      ctx.fillRect(54 * s, -22 * s, 36 * s, 44 * s);
      ctx.fillStyle = '#bdb5a0';
      ctx.beginPath(); ctx.ellipse(0, -20 * s, 96 * s, 26 * s, 0, Math.PI, TAU); ctx.fill();
      ctx.fillStyle = '#4b4335';
      ctx.beginPath(); ctx.ellipse(0, 0, 54 * s, 30 * s, 0, 0, TAU); ctx.fill();
    } else if (key === 'mountains/pass_cairn') {
      ctx.fillStyle = 'rgba(30,24,12,0.3)';
      ctx.beginPath(); ctx.ellipse(0, 4 * s, 60 * s, 22 * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#8f8876';
      ctx.beginPath(); ctx.ellipse(0, -18 * s, 46 * s, 30 * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#b3ab94';
      ctx.beginPath(); ctx.ellipse(0, -34 * s, 30 * s, 18 * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffb347';
      ctx.beginPath(); ctx.ellipse(0, -50 * s, 12 * s, 8 * s, 0, 0, TAU); ctx.fill();
    } else {
      const fr = key === 'mountains/rock_face' ? 184.6 : (key === 'mountains/ore_ledge' ? 133.2 : 144.7);
      ctx.fillStyle = '#8f8874';
      ctx.beginPath(); ctx.ellipse(0, 0, fr * s * 0.9, fr * s * 0.62, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#b1a58d';
      ctx.beginPath(); ctx.ellipse(-fr * s * 0.12, -fr * s * 0.16, fr * s * 0.6, fr * s * 0.4, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // 2D fallback drawings for 3D-only props that have no painted art-pack
  // sprite (hedges, carts, stone arches, hay bales, troughs, docks, lookouts).
  function drawFallbackProp(ctx, p) {
    const key = p.key;
    if (key.indexOf('mountains/') === 0) { drawFallbackMountain(ctx, p); return; }
    if (key !== 'props/hedge' && key !== 'props/abandoned-cart' && key !== 'props/road-arch' &&
        key !== 'props/hay-bale' && key !== 'props/trough' && key !== 'props/fishing-dock' &&
        key !== 'props/lookout-ruin' && key !== 'props/fallen-log') {
      ctx.save();
      ctx.fillStyle = key.indexOf('wall') !== -1 ? '#8b7f68' : (key.indexOf('tree') !== -1 ? '#39502c' : '#6b5c44');
      ctx.fillRect(p.x - 24 * p.scale, p.y - 90 * p.scale, 48 * p.scale, 90 * p.scale);
      ctx.restore();
      return;
    }
    const s = p.scale || 1;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot || 0);
    ctx.scale(s, s);
    if (key === 'props/hedge') {
      ctx.fillStyle = 'rgba(30,40,20,0.25)';
      ctx.beginPath(); ctx.ellipse(0, 6, 54, 16, 0, 0, TAU); ctx.fill();
      const greens = ['#4f8f3a', '#5ea043', '#3f7a30', '#6fb04a', '#57a03e'];
      const tips = ['#8cc45e', '#7fb853', '#97cf68'];
      for (let i = 0; i < 7; i++) {
        const lx = -44 + i * 14.6, r = 15 + ((i * 7) % 5) * 1.5;
        ctx.fillStyle = greens[i % greens.length];
        ctx.beginPath();
        ctx.ellipse(lx, -22 - ((i * 3) % 4) * 2, r * 1.08, r * 0.92, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = tips[i % tips.length];
        ctx.beginPath(); ctx.ellipse(lx, -32, r * 0.7, r * 0.45, 0, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = '#e0524a';
      for (let k = 0; k < 4; k++) {
        ctx.beginPath(); ctx.arc(-38 + k * 22, -36, 3, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = '#f4c64e';
      for (let k = 0; k < 3; k++) {
        ctx.beginPath(); ctx.arc(-24 + k * 24, -39, 2.6, 0, TAU); ctx.fill();
      }
    } else if (key === 'props/fallen-log') {
      ctx.fillStyle = 'rgba(30,24,12,0.26)';
      ctx.beginPath(); ctx.ellipse(4, 8, 74, 15, 0, 0, TAU); ctx.fill();
      // Rounded bark trunk lying along X.
      ctx.fillStyle = '#7e5f3e';
      ctx.beginPath();
      ctx.moveTo(-70, -2);
      ctx.bezierCurveTo(-64, -32, 60, -34, 70, -6);
      ctx.bezierCurveTo(72, 8, -64, 12, -70, -2);
      ctx.fill();
      ctx.fillStyle = '#b38658';
      ctx.beginPath(); ctx.ellipse(-2, -20, 46, 8, 0, 0, TAU); ctx.fill();
      // Pale splintered broken ends.
      ctx.fillStyle = '#d7bd90';
      ctx.beginPath(); ctx.ellipse(-68, -3, 10, 13, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(68, -5, 9, 11, 0, 0, TAU); ctx.fill();
      // Moss cushions and tufts.
      ctx.fillStyle = '#679a4c';
      ctx.beginPath(); ctx.ellipse(-26, -26, 25, 10, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#74a854';
      ctx.beginPath(); ctx.ellipse(20, -27, 20, 9, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#93c270';
      ctx.beginPath(); ctx.ellipse(-30, -30, 11, 4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#9ed27b';
      ctx.beginPath(); ctx.ellipse(22, -31, 8, 3, 0, 0, TAU); ctx.fill();
    } else if (key === 'props/abandoned-cart') {
      ctx.fillStyle = 'rgba(30,24,12,0.26)';
      ctx.beginPath(); ctx.ellipse(4, 8, 64, 18, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#9c6b3b';
      ctx.fillRect(-44, -44, 88, 36);
      ctx.fillStyle = '#b8854c';
      ctx.fillRect(-45, -48, 90, 8);
      ctx.fillStyle = '#7a5330';
      ctx.beginPath(); ctx.arc(-26, -8, 14, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(-26, -44, 14, 0, TAU); ctx.fill();
      ctx.fillStyle = '#b8854c';
      ctx.beginPath(); ctx.arc(-26, -8, 6, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(-26, -44, 6, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#966238';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(44, -20); ctx.lineTo(98, -20); ctx.stroke();
      ctx.fillStyle = '#b98a52';
      ctx.fillRect(8, -30, 30, 24);
      ctx.fillStyle = '#c9ad6a';
      ctx.beginPath(); ctx.arc(-14, -10, 11, 0, TAU); ctx.fill();
    } else if (key === 'props/road-arch') {
      ctx.fillStyle = 'rgba(30,24,12,0.24)';
      ctx.beginPath(); ctx.ellipse(0, 6, 128, 22, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#a59d86';
      ctx.fillRect(-118, -192, 28, 192);
      ctx.fillRect(90, -192, 28, 192);
      ctx.fillStyle = '#b3ab93';
      ctx.fillRect(-124, -38, 38, 38);
      ctx.fillRect(86, -38, 38, 38);
      ctx.fillStyle = '#86ac54';
      ctx.fillRect(-120, -198, 30, 7);
      ctx.fillRect(90, -198, 30, 7);
      ctx.strokeStyle = '#b3ab93';
      ctx.lineWidth = 26;
      ctx.beginPath();
      ctx.moveTo(-104, -192);
      ctx.bezierCurveTo(-84, -318, 84, -318, 104, -192);
      ctx.stroke();
      ctx.strokeStyle = '#86ac54';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-38, -296);
      ctx.quadraticCurveTo(0, -318, 38, -296);
      ctx.stroke();
    } else if (key === 'props/hay-bale') {
      ctx.fillStyle = 'rgba(40,32,12,0.24)';
      ctx.beginPath(); ctx.ellipse(0, 6, 32, 11, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#dcbf62';
      ctx.fillRect(-26, -38, 52, 34);
      ctx.fillStyle = '#e9cf74';
      ctx.fillRect(-23, -44, 46, 8);
      ctx.fillStyle = '#8a6a3a';
      ctx.fillRect(-15, -40, 5, 34);
      ctx.fillRect(10, -40, 5, 34);
      ctx.fillStyle = '#d4b455';
      ctx.fillRect(2, -56, 32, 16);
    } else if (key === 'props/trough') {
      ctx.fillStyle = 'rgba(40,32,12,0.24)';
      ctx.beginPath(); ctx.ellipse(0, 6, 44, 12, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#9a917d';
      ctx.fillRect(-44, -24, 88, 24);
      ctx.fillStyle = '#4ea6dc';
      ctx.fillRect(-36, -23, 72, 5);
      ctx.fillStyle = '#b3ab93';
      ctx.fillRect(-45, -28, 90, 7);
      ctx.fillStyle = '#86ac54';
      ctx.fillRect(-20, -27, 24, 4);
    } else if (key === 'props/fishing-dock') {
      ctx.fillStyle = 'rgba(20,28,30,0.22)';
      ctx.beginPath(); ctx.ellipse(-72, 6, 84, 26, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#b98a52';
      ctx.fillRect(-150, -26, 150, 52);
      ctx.fillStyle = '#8a6235';
      ctx.fillRect(-150, -26, 4, 52);
      for (let k = -5; k <= 1; k++) ctx.fillRect(k * 24, -24, 2, 48);
      ctx.strokeStyle = '#6f5332';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-150, -26); ctx.lineTo(-150, -52); ctx.lineTo(-10, -52);
      ctx.moveTo(-150, 26); ctx.lineTo(-150, 52); ctx.lineTo(-10, 52);
      ctx.stroke();
      ctx.fillStyle = '#ffd98a';
      ctx.beginPath(); ctx.arc(-146, -64, 9, 0, TAU); ctx.fill();
      ctx.fillStyle = '#93633a';
      ctx.beginPath(); ctx.arc(-96, -8, 11, 0, TAU); ctx.fill();
      ctx.fillStyle = '#c99a5f';
      ctx.fillRect(2, -18, 40, 36);
      ctx.fillStyle = '#c99a5f';
      for (let k = 0; k < 3; k++) ctx.fillRect(6 + k * 11, -14 + k * 4, 10, 28 - k * 4);
    } else if (key === 'props/lookout-ruin') {
      ctx.fillStyle = 'rgba(30,24,12,0.28)';
      ctx.beginPath(); ctx.ellipse(0, 6, 116, 30, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#9a937d';
      ctx.beginPath(); ctx.ellipse(0, -6, 104, 46, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#c6bfa8';
      ctx.beginPath(); ctx.ellipse(0, -8, 64, 28, 0, 0, TAU); ctx.fill();
      const wallAngles = [0.4, 1.185, 1.97, 4.327, 5.112, 5.898];
      const wallH = [38, 62, 48, 52, 70, 42];
      for (let i = 0; i < wallAngles.length; i++) {
        const a = wallAngles[i];
        const wx = Math.cos(a) * 70, wz = Math.sin(a) * 70;
        ctx.save();
        ctx.translate(wx, -wz - 20);
        ctx.fillStyle = i % 2 ? '#b8ad96' : '#a49c87';
        ctx.fillRect(-21, -wallH[i], 42, wallH[i]);
        ctx.fillStyle = '#86ac54';
        ctx.fillRect(-20, -wallH[i] - 6, 40, 6);
        ctx.restore();
      }
      ctx.fillStyle = '#b3ac94';
      ctx.fillRect(-13, -46, 26, 32);
      ctx.fillStyle = '#ff923a';
      ctx.beginPath(); ctx.ellipse(0, -62, 14, 5, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#7a4e28';
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(74, -18); ctx.lineTo(74, -232); ctx.stroke();
      ctx.fillStyle = '#c95a44';
      ctx.beginPath(); ctx.moveTo(74, -232); ctx.lineTo(130, -218); ctx.lineTo(74, -202); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  World.prototype.drawProp = function (ctx, p) {
    const draw = RS.Assets && RS.Assets.drawAsset ? RS.Assets.drawAsset : null;
    const shaded = RS.Assets && RS.Assets.drawShadedAsset ? RS.Assets.drawShadedAsset : null;
    let drawn = false;
    if (p.tint && shaded) {
      drawn = shaded(ctx, p.key, p.tint.color, p.tint.alpha, p.x, p.y, p.scale, { flip: p.flip, rot: p.rot });
    }
    if (!drawn && draw) {
      drawn = draw(ctx, p.key, p.x, p.y, p.scale, { flip: p.flip, rot: p.rot });
    }
    if (!drawn) drawFallbackProp(ctx, p);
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
    if (right <= 0 || bottom <= 0 || left >= this.w || top >= this.h) return;
    this._drawBaseGround(ctx, left, top, right, bottom, camX, camY, viewW, viewH);
    this._drawScatterChunks(ctx, left, top, right, bottom);
    const theme = this.region.theme || {};
    if (theme.tint) {
      const sx = Math.max(0, left), sy = Math.max(0, top);
      const ex = Math.min(this.w, right), ey = Math.min(this.h, bottom);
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
  // Build a painted minimap sheet at the given pixel size. The HUD minimap uses
  // a 400 px sheet drawn into the 160-unit circular canvas (so it stays crisp
  // on Retina / iPhone displays); the full world-map atlas and drop-point
  // picker lazily build a 960 px sheet. Feature sizes are expressed in logical
  // minimap pixels (1 logical px = 160 px map) so the art reads the same at
  // any sheet resolution and scales smoothly.
  World.prototype._buildMinimapSheet = function (SIZE) {
    SIZE = SIZE || 160;
    if (this.continentProfile) return RS.ContinentRuntime.minimap(this,SIZE);
    // Fit the world into the square, preserving aspect ratio (whichever axis
    // is longer sets the scale). The map is centred horizontally and vertically.
    const S = SIZE / Math.max(this.w, this.h);
    const drawW = this.w * S;
    const drawH = this.h * S;
    const X0 = (SIZE - drawW) / 2;
    const Y0 = (SIZE - drawH) / 2;
    // World units per logical minimap pixel (150 on the 24000-wide map).
    const UPX = Math.max(this.w, this.h) / 160;
    function px(n) { return n * UPX; }
    // Colour helpers: lighten toward warm sunlight, darken toward deep umber.
    function hexMix(hex, other, t) {
      if (typeof hex !== 'string' || hex.charAt(0) !== '#') return hex;
      const h = parseInt(hex.slice(1), 16);
      const o = parseInt(other.slice(1), 16);
      const hr = (h >> 16) & 255, hg = (h >> 8) & 255, hb = h & 255;
      const or = (o >> 16) & 255, og = (o >> 8) & 255, ob = o & 255;
      return 'rgb(' + Math.round(hr + (or - hr) * t) + ',' + Math.round(hg + (og - hg) * t) + ',' + Math.round(hb + (ob - hb) * t) + ')';
    }
    function light(hex, t) { return hexMix(hex, '#fff4cc', t); }
    function dark(hex, t) { return hexMix(hex, '#0e0903', t); }
    function hexA(hex, a) {
      if (typeof hex !== 'string' || hex.charAt(0) !== '#') return hex;
      const h = parseInt(hex.slice(1), 16);
      return 'rgba(' + ((h >> 16) & 255) + ',' + ((h >> 8) & 255) + ',' + (h & 255) + ',' + a + ')';
    }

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

    // Deep forest rim: the whole sheet starts in border colour, with a soft
    // top-light / bottom-shadow wash for relief.
    c.fillStyle = mm.border;
    c.fillRect(0, 0, this.w, this.h);
    const rimGrad = c.createLinearGradient(0, 0, 0, this.h);
    rimGrad.addColorStop(0, 'rgba(8,12,5,0.10)');
    rimGrad.addColorStop(0.45, 'rgba(8,12,5,0.02)');
    rimGrad.addColorStop(1, 'rgba(8,12,5,0.34)');
    c.fillStyle = rimGrad;
    c.fillRect(0, 0, this.w, this.h);

    // Playable field: each biome fills its own polygon with its minimap field
    // colour, a warm sunlit centre wash, mottled glades/meadows and a seeded
    // micro-speckle so the fields read as painted terrain rather than flat fill.
    c.save();
    c.beginPath();
    c.rect(PLAY_MARGIN, PLAY_MARGIN, this.w - PLAY_MARGIN * 2, this.h - PLAY_MARGIN * 2);
    c.clip();
    if (biomes.length) {
      for (let bi = 0; bi < biomes.length; bi++) {
        const b = biomes[bi];
        const bm = (b.theme && b.theme.minimap) || mm;
        const poly = b.poly || [];
        let cx = 0, cy = 0;
        for (let k = 0; k < poly.length; k++) { cx += poly[k][0]; cy += poly[k][1]; }
        if (poly.length) { cx /= poly.length; cy /= poly.length; }
        c.save();
        tracePoly(c, poly);
        c.clip();
        c.fillStyle = bm.field || mm.field;
        c.fillRect(0, 0, this.w, this.h);
        // sunlit centre wash fading into cooler shade at the biome's edge
        const rg = c.createRadialGradient(cx, cy, 0, cx, cy, Math.max(this.w, this.h) * 0.44);
        rg.addColorStop(0, 'rgba(255,246,205,0.14)');
        rg.addColorStop(0.55, 'rgba(255,246,205,0.04)');
        rg.addColorStop(1, 'rgba(10,8,4,0.10)');
        c.fillStyle = rg;
        c.fillRect(0, 0, this.w, this.h);
        // soft in-biome variation blobs (glades and meadow patches)
        for (let k = 0; k < 4; k++) {
          const rng = RS.U.mulberry32((this.seed + 31 * bi + 13 * k) >>> 0);
          const x = (0.08 + rng() * 0.84) * this.w;
          const y = (0.08 + rng() * 0.84) * this.h;
          const r = px(8 + rng() * 16);
          c.fillStyle = k % 2 ? 'rgba(255,246,205,0.10)' : 'rgba(12,14,6,0.16)';
          c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
        }
        // micro-speckle: tiny grass-tuft dashes (seeded per biome)
        const srng = RS.U.mulberry32((this.seed + 57 * bi + 7) >>> 0);
        c.fillStyle = 'rgba(255,244,200,0.12)';
        for (let k = 0; k < 46; k++) {
          const x = srng() * this.w, y = srng() * this.h;
          const r = px(0.35 + srng() * 0.6);
          c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
        }
        c.restore();
      }
    } else {
      c.fillStyle = mm.field;
      c.fillRect(0, 0, this.w, this.h);
    }
    c.restore();

    // Biome border seams: dark mossy trench with a pale sunlit rim highlight.
    if (biomes.length) {
      for (let bi = 0; bi < biomes.length; bi++) {
        c.save();
        tracePoly(c, biomes[bi].poly);
        c.lineJoin = 'round';
        c.strokeStyle = 'rgba(12,10,6,0.5)';
        c.lineWidth = px(2.3);
        c.stroke();
        c.strokeStyle = 'rgba(18,28,12,0.72)';
        c.lineWidth = px(1.2);
        c.stroke();
        c.strokeStyle = 'rgba(240,230,190,0.34)';
        c.lineWidth = px(0.42);
        c.stroke();
        c.restore();
      }
    }

    // River and muddy banks, drawn as layered strokes for depth: sandy shore,
    // deep blue channel, lighter moving water, a glint ribbon and sparkle dashes.
    if (RIVER && RIVER.points && RIVER.points.length > 1) {
      c.save();
      c.lineJoin = 'round';
      c.lineCap = 'round';
      // soft shore drop shadow
      c.strokeStyle = 'rgba(30,20,8,0.30)';
      c.lineWidth = px(7.0);
      c.translate(px(0.12), px(0.18));
      straightPolyline(c, RIVER.points);
      c.stroke();
      c.translate(-px(0.12), -px(0.18));
      // sandy bank
      c.strokeStyle = 'rgba(214,188,132,0.9)';
      c.lineWidth = px(6.6);
      straightPolyline(c, RIVER.points);
      c.stroke();
      c.strokeStyle = 'rgba(120,96,56,0.5)';
      c.lineWidth = px(5.2);
      straightPolyline(c, RIVER.points);
      c.stroke();
      // deep water body
      c.strokeStyle = '#2c6b93';
      c.lineWidth = px(4.2);
      straightPolyline(c, RIVER.points);
      c.stroke();
      // lighter water along the channel
      c.strokeStyle = '#4d9ecf';
      c.lineWidth = px(2.7);
      straightPolyline(c, RIVER.points);
      c.stroke();
      // sunlit glint ribbon
      c.strokeStyle = 'rgba(170,232,255,0.6)';
      c.lineWidth = px(1.0);
      c.translate(px(-0.38), px(-0.46));
      straightPolyline(c, RIVER.points);
      c.stroke();
      c.translate(px(0.38), px(0.46));
      // sparkle dashes on the crest
      c.strokeStyle = 'rgba(255,255,255,0.72)';
      c.lineWidth = px(0.38);
      c.setLineDash([px(1.4), px(2.6)]);
      straightPolyline(c, RIVER.points);
      c.stroke();
      c.setLineDash([]);
      c.restore();
    }

    // Silverwater lake: pale sandy shore band, gradient basin, sun glint and
    // ripple arcs, with a crisp shoreline rim.
    if (LAKE) {
      c.save();
      const shore = LAKE.shore || 130;
      const lx = LAKE.x, ly = LAKE.y;
      const lrx = LAKE.rx * 1.24, lry = LAKE.ry * 1.24;
      // shore drop shadow
      c.fillStyle = 'rgba(30,20,8,0.26)';
      c.beginPath(); c.ellipse(lx + px(0.2), ly + px(0.24), lrx + shore, lry + shore, 0, 0, TAU); c.fill();
      // sandy rim
      c.fillStyle = 'rgba(228, 208, 162, 0.96)';
      c.beginPath(); c.ellipse(lx, ly, lrx + shore, lry + shore, 0, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(255,246,214,0.75)';
      c.lineWidth = px(0.42);
      c.beginPath(); c.ellipse(lx, ly, lrx + shore - px(0.25), lry + shore - px(0.25), 0, 0, TAU); c.stroke();
      // basin gradient
      const rg = c.createRadialGradient(lx - lrx * 0.3, ly - lry * 0.3, 1, lx, ly, lrx * 1.5);
      rg.addColorStop(0, '#8fd9e8');
      rg.addColorStop(0.34, '#4aa6cc');
      rg.addColorStop(0.72, '#2c6f99');
      rg.addColorStop(1, '#1a4468');
      c.fillStyle = rg;
      c.beginPath(); c.ellipse(lx, ly, lrx, lry, 0, 0, TAU); c.fill();
      // shoreline rim
      c.strokeStyle = 'rgba(16,40,62,0.62)';
      c.lineWidth = px(0.62);
      c.beginPath(); c.ellipse(lx, ly, lrx, lry, 0, 0, TAU); c.stroke();
      // sun glint highlight
      c.fillStyle = 'rgba(255,255,255,0.42)';
      c.beginPath(); c.ellipse(lx - lrx * 0.42, ly - lry * 0.4, lrx * 0.46, lry * 0.26, 0, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.52)';
      c.beginPath(); c.ellipse(lx - lrx * 0.34, ly - lry * 0.36, lrx * 0.19, lry * 0.11, 0, 0, TAU); c.fill();
      // ripple arcs
      c.strokeStyle = 'rgba(210,245,255,0.5)';
      c.lineWidth = px(0.42);
      for (let k = 0; k < 3; k++) {
        c.beginPath();
        c.ellipse(lx + lrx * (0.08 + k * 0.12), ly + lry * (0.06 + k * 0.1), lrx * (0.56 - k * 0.11), lry * (0.32 - k * 0.06), 0, 0, TAU);
        c.stroke();
      }
      c.restore();
    }
    if (RS.WorldWaterways && RS.WorldWaterways.drawMapWater) RS.WorldWaterways.drawMapWater(c, px, TAU);

    // Tributary creeks: sandy banks, a shallow blue channel and a pale glint.
    const creekList = this.creeks || [];
    if (creekList.length) {
      c.save();
      c.lineJoin = 'round';
      c.lineCap = 'round';
      for (let ci = 0; ci < creekList.length; ci++) {
        const cr = creekList[ci];
        const pts = cr.points || [];
        if (pts.length < 2) continue;
        c.strokeStyle = 'rgba(30,20,8,0.26)';
        c.lineWidth = px(3.0);
        c.translate(px(0.08), px(0.12));
        straightPolyline(c, pts);
        c.stroke();
        c.translate(-px(0.08), -px(0.12));
        c.strokeStyle = 'rgba(214,188,132,0.86)';
        c.lineWidth = px(2.7);
        straightPolyline(c, pts);
        c.stroke();
        c.strokeStyle = '#3b7ea8';
        c.lineWidth = px(1.6);
        straightPolyline(c, pts);
        c.stroke();
        c.strokeStyle = '#6fbbe0';
        c.lineWidth = px(0.85);
        straightPolyline(c, pts);
        c.stroke();
        c.strokeStyle = 'rgba(205,242,255,0.56)';
        c.lineWidth = px(0.32);
        straightPolyline(c, pts);
        c.stroke();
      }
      c.restore();
    }

    // Mirebog mud pools: murky umber ellipses with a wet rim and gloss.
    if (this.mudPools && this.mudPools.length) {
      for (let i = 0; i < this.mudPools.length; i++) {
        const p = this.mudPools[i];
        c.fillStyle = 'rgba(70, 54, 26, 0.4)';
        c.beginPath(); c.ellipse(p.x, p.y, p.rx * 1.55, p.ry * 1.55, p.rot, 0, TAU); c.fill();
        c.fillStyle = '#49391a';
        c.beginPath(); c.ellipse(p.x, p.y, p.rx * 1.3, p.ry * 1.3, p.rot, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(168,136,72,0.72)';
        c.lineWidth = px(0.52);
        c.beginPath(); c.ellipse(p.x, p.y, p.rx * 1.3, p.ry * 1.3, p.rot, 0, TAU); c.stroke();
        c.fillStyle = 'rgba(205,175,105,0.42)';
        c.beginPath(); c.ellipse(p.x - p.rx * 0.26, p.y - p.ry * 0.26, p.rx * 0.5, p.ry * 0.38, p.rot, 0, TAU); c.fill();
      }
    }

    // Mountain ranges and craggy peaks: terraced rock walls ringing the rim,
    // painted as a wide shoulder wash, a stone talus band, a sunlit crest
    // ribbon and (for snow ranges) pale snow-dusted crest dashes, with the
    // peaks as layered rock mounds under a bright snow cap.
    const MT = RS.Mountains;
    if (MT && MT.ranges && MT.ranges.length) {
      c.save();
      c.beginPath();
      c.rect(PLAY_MARGIN, PLAY_MARGIN, this.w - PLAY_MARGIN * 2, this.h - PLAY_MARGIN * 2);
      c.clip();
      c.lineJoin = 'round';
      c.lineCap = 'round';
      for (let i = 0; i < MT.ranges.length; i++) {
        const rg = MT.ranges[i];
        const pts = rg.pts || [];
        if (pts.length < 2) continue;
        const snow = rg.snow;
        const footW = rg.foot * 2;
        const rockW = rg.footprintReach * 2;
        // drop shadow under the shoulder
        c.strokeStyle = 'rgba(28, 22, 10, 0.32)';
        c.lineWidth = footW;
        c.translate(px(0.12), px(0.2));
        straightPolyline(c, pts); c.stroke();
        c.translate(-px(0.12), -px(0.2));
        // shoulder wash (terraced lower slope)
        c.strokeStyle = snow ? 'rgba(188, 208, 230, 0.34)' : 'rgba(214, 206, 186, 0.32)';
        c.lineWidth = footW;
        straightPolyline(c, pts); c.stroke();
        // stone talus band
        c.strokeStyle = snow ? '#8796a8' : '#8c8069';
        c.lineWidth = rockW;
        straightPolyline(c, pts); c.stroke();
        // crest rock body
        c.strokeStyle = snow ? '#aebdd0' : '#ab9e84';
        c.lineWidth = rg.footprintReach * 1.15;
        straightPolyline(c, pts); c.stroke();
        // sunlit crest highlight on the sunward side
        c.strokeStyle = snow ? 'rgba(255, 255, 255, 0.62)' : 'rgba(255, 236, 186, 0.56)';
        c.lineWidth = px(0.62);
        c.translate(px(-0.12), px(-0.22));
        straightPolyline(c, pts); c.stroke();
        c.translate(px(0.12), px(0.22));
        // snow-dusted dashes along the crest
        if (snow) {
          c.strokeStyle = 'rgba(255, 255, 255, 0.8)';
          c.lineWidth = px(0.46);
          c.setLineDash([px(1.3), px(2.1)]);
          c.translate(px(-0.06), px(-0.1));
          straightPolyline(c, pts); c.stroke();
          c.setLineDash([]);
          c.translate(px(0.06), px(0.1));
        }
      }
      for (let i = 0; i < MT.peaks.length; i++) {
        const pk = MT.peaks[i];
        const fr = pk.footprintReach * pk.scale;
        const snow = pk.snow;
        // drop shadow under the shoulder
        c.fillStyle = 'rgba(28, 22, 10, 0.30)';
        c.beginPath(); c.arc(pk.x + px(0.16), pk.y + px(0.24), pk.foot, 0, TAU); c.fill();
        // shoulder wash (terraced lower slope)
        c.fillStyle = snow ? 'rgba(188, 208, 230, 0.34)' : 'rgba(214, 206, 186, 0.32)';
        c.beginPath(); c.arc(pk.x, pk.y, pk.foot, 0, TAU); c.fill();
        // stone talus band
        c.fillStyle = snow ? '#8796a8' : '#8c8069';
        c.beginPath(); c.arc(pk.x, pk.y, fr * 1.9, 0, TAU); c.fill();
        // crest rock body
        c.fillStyle = snow ? '#aebdd0' : '#ab9e84';
        c.beginPath(); c.arc(pk.x, pk.y, fr * 1.2, 0, TAU); c.fill();
        // sunlit crown highlight
        c.fillStyle = snow ? 'rgba(255, 255, 255, 0.58)' : 'rgba(255, 236, 186, 0.56)';
        c.beginPath(); c.arc(pk.x - fr * 0.3, pk.y - fr * 0.34, fr * 0.7, 0, TAU); c.fill();
        // snow cap / bright summit
        c.fillStyle = snow ? '#f4f9ff' : '#e7d8b8';
        c.beginPath(); c.arc(pk.x, pk.y, fr * 0.46, 0, TAU); c.fill();
        c.strokeStyle = snow ? 'rgba(80, 100, 128, 0.72)' : 'rgba(74, 60, 36, 0.72)';
        c.lineWidth = px(0.5);
        c.beginPath(); c.arc(pk.x, pk.y, fr * 0.46, 0, TAU); c.stroke();
      }
      c.restore();
    }

    // Forest canopies first (texture, coloured by the biome they stand in):
    // each tree is a shaded cluster — drop shadow, darker base, canopy and a
    // sunlit crown highlight — so forests read as lush painted canopy cover.
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.key.indexOf('tree-') === -1) continue;
      const b = biomeAt(p.x, p.y);
      const bm = (b && b.theme && b.theme.minimap) || mm;
      const dead = p.key === 'props/tree-dead';
      const giant = p.key === 'props/tree-dead-giant';
      let r = 1.4, col = bm.tree || mm.tree;
      if (dead) { r = 1.35; col = bm.deadTree || mm.deadTree; }
      else if (giant) { r = 1.9; col = bm.deadTree || mm.deadTree; }
      else if (p.key === 'props/tree-oak') { r = 2.05; col = bm.tree || mm.tree; }
      // drop shadow
      c.fillStyle = 'rgba(10, 14, 5, 0.32)';
      c.beginPath(); c.ellipse(p.x + px(0.24), p.y + px(0.34), r, r * 0.88, 0, 0, TAU); c.fill();
      // darker base rim
      c.fillStyle = dark(col, 0.34);
      c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill();
      // canopy body
      c.fillStyle = col;
      c.beginPath(); c.arc(p.x, p.y, r * 0.88, 0, TAU); c.fill();
      // sunlit crown
      c.fillStyle = light(col, 0.4);
      c.beginPath(); c.arc(p.x - r * 0.3, p.y - r * 0.32, r * 0.5, 0, TAU); c.fill();
      if (dead || giant) {
        c.strokeStyle = dark(col, 0.55);
        c.lineWidth = px(0.32);
        c.beginPath(); c.arc(p.x, p.y, r * 0.9, 0, TAU); c.stroke();
      }
    }

    // Dirt lanes: soft drop shadow, warm shoulder, theme path fill, worn rut
    // and a sunlit centre line so the road network reads as a raised ribbon.
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(52, 34, 12, 0.34)';
    c.lineWidth = px(4.6);
    c.translate(px(0.14), px(0.22));
    for (let i = 0; i < this.paths.length; i++) { smoothPolyline(c, this.paths[i]); c.stroke(); }
    c.translate(-px(0.14), -px(0.22));
    c.strokeStyle = 'rgba(118, 84, 44, 0.9)';
    c.lineWidth = px(4.2);
    for (let i = 0; i < this.paths.length; i++) { smoothPolyline(c, this.paths[i]); c.stroke(); }
    c.strokeStyle = mm.path;
    c.lineWidth = px(3.4);
    for (let i = 0; i < this.paths.length; i++) { smoothPolyline(c, this.paths[i]); c.stroke(); }
    c.strokeStyle = 'rgba(255, 228, 168, 0.4)';
    c.lineWidth = px(1.5);
    for (let i = 0; i < this.paths.length; i++) { smoothPolyline(c, this.paths[i]); c.stroke(); }
    c.strokeStyle = 'rgba(255, 246, 210, 0.58)';
    c.lineWidth = px(0.6);
    for (let i = 0; i < this.paths.length; i++) { smoothPolyline(c, this.paths[i]); c.stroke(); }
    c.restore();

    // Hedged farm fields: striped crop plot inside a shaded hedge outline.
    const fieldList = this.fields || [];
    if (fieldList.length) {
      const cropCols = {
        lumber_wheat: ['#d9b94c', '#a9823f'],
        stilt_barley: ['#b6c869', '#8f8a47'],
        wayfarer: ['#8fb85a', '#8a7a44']
      };
      for (let fi = 0; fi < fieldList.length; fi++) {
        const f = fieldList[fi];
        const pal = cropCols[f.id] || cropCols.lumber_wheat;
        c.save();
        c.translate(f.x, f.y);
        c.rotate(f.rot || 0);
        const ix = f.rx - 30, iz = f.ry - 30;
        // soft plot shadow
        c.fillStyle = 'rgba(16,14,5,0.36)';
        c.fillRect(-ix + px(0.22), -iz + px(0.3), ix * 2, iz * 2);
        const rows = 4;
        for (let r = 0; r < rows; r++) {
          c.fillStyle = pal[r % pal.length];
          c.fillRect(-ix, -iz + r * (iz * 2 / rows), ix * 2, iz * 2 / rows + 0.5);
          // furrow highlight along the top of each strip
          c.fillStyle = 'rgba(255,248,205,0.22)';
          c.fillRect(-ix, -iz + r * (iz * 2 / rows), ix * 2, iz * 0.1);
        }
        // hedge: dark base, bright body, pale sunlit rim
        c.strokeStyle = 'rgba(16,24,8,0.82)';
        c.lineWidth = px(1.7);
        c.strokeRect(-f.rx, -f.ry, f.rx * 2, f.ry * 2);
        c.strokeStyle = '#57903a';
        c.lineWidth = px(1.1);
        c.strokeRect(-f.rx, -f.ry, f.rx * 2, f.ry * 2);
        c.strokeStyle = 'rgba(192,236,142,0.62)';
        c.lineWidth = px(0.34);
        c.strokeRect(-f.rx + px(0.42), -f.ry + px(0.42), f.rx * 2 - px(0.84), f.ry * 2 - px(0.84));
        c.restore();
      }
    }

    // Creek footbridges: timber decks with rail posts over the creek crossings.
    const fbList = this.creekBridges || [];
    if (fbList.length) {
      for (let bi = 0; bi < fbList.length; bi++) {
        const br = fbList[bi];
        const L = px(2.4), Wd = px(1.5);
        c.save();
        c.translate(br.x, br.y);
        c.rotate(br.angle);
        c.fillStyle = 'rgba(14,10,4,0.36)';
        c.fillRect(-L / 2 + px(0.16), -Wd / 2 + px(0.2), L, Wd);
        c.fillStyle = '#d9b273';
        c.fillRect(-L / 2, -Wd / 2, L, Wd);
        c.fillStyle = 'rgba(255,236,180,0.52)';
        c.fillRect(-L / 2, -Wd / 2, L, Wd * 0.36);
        c.strokeStyle = '#6a4a20';
        c.lineWidth = px(0.4);
        c.strokeRect(-L / 2, -Wd / 2, L, Wd);
        // plank seams and rail posts
        c.fillStyle = '#5a3d18';
        c.fillRect(-L / 2 - px(0.22), -Wd / 2 - px(0.26), px(0.58), Wd + px(0.52));
        c.fillRect(L / 2 - px(0.36), -Wd / 2 - px(0.26), px(0.58), Wd + px(0.52));
        c.strokeStyle = 'rgba(80,52,20,0.55)';
        c.lineWidth = px(0.22);
        for (let k = -1; k <= 1; k++) {
          c.beginPath(); c.moveTo(k * L / 4, -Wd / 2); c.lineTo(k * L / 4, Wd / 2); c.stroke();
        }
        c.restore();
      }
    }

    // Flagstone pads, tinted by the biome they sit in (town pads are skipped —
    // towns paint their own cobbled paving below).
    for (let i = 0; i < this.floorPatches.length; i++) {
      const e = this.floorPatches[i];
      if (e.kind === 'bridge' || e.town) continue;
      const b = biomeAt(e.x, e.y);
      const bm = (b && b.theme && b.theme.minimap) || mm;
      c.fillStyle = 'rgba(36,28,14,0.28)';
      c.beginPath(); c.ellipse(e.x + px(0.1), e.y + px(0.15), e.rx + px(0.22), e.ry + px(0.22), e.rot, 0, TAU); c.fill();
      c.fillStyle = bm.patch || mm.patch;
      c.beginPath(); c.ellipse(e.x, e.y, e.rx, e.ry, e.rot, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(255,244,214,0.52)';
      c.lineWidth = px(0.38);
      c.beginPath(); c.ellipse(e.x, e.y, Math.max(0.5, e.rx - px(0.34)), Math.max(0.5, e.ry - px(0.34)), e.rot, 0, TAU); c.stroke();
    }

    // Bridge deck highlight: stone deck with courses and a pale crest.
    if (BRIDGE) {
      const bl = px(4.6), bw = px(1.5);
      c.save();
      c.translate(BRIDGE.x, BRIDGE.y);
      c.rotate(BRIDGE.angle);
      c.fillStyle = 'rgba(14,10,4,0.4)';
      c.fillRect(-bl / 2 + px(0.14), -bw / 2 + px(0.2), bl, bw);
      c.fillStyle = '#ece0c2';
      c.fillRect(-bl / 2, -bw / 2, bl, bw);
      c.fillStyle = 'rgba(255,252,236,0.56)';
      c.fillRect(-bl / 2, -bw / 2, bl, bw * 0.36);
      c.strokeStyle = '#6a5a40';
      c.lineWidth = px(0.42);
      c.strokeRect(-bl / 2, -bw / 2, bl, bw);
      c.strokeStyle = 'rgba(110,95,70,0.5)';
      c.lineWidth = px(0.3);
      for (let k = -2; k <= 2; k++) {
        c.beginPath();
        c.moveTo(k * bl / 6, -bw / 2 + px(0.1));
        c.lineTo(k * bl / 6, bw / 2 - px(0.1));
        c.stroke();
      }
      c.restore();
    }

    if (RS.WorldRoads && RS.WorldRoads.drawMinimapRoadsAndBridges) {
      RS.WorldRoads.drawMinimapRoadsAndBridges(c, px, smoothPolyline);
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
      'props/town-stall-goods': '#d8b25c',
      'props/castle-keep': '#b8483a',
      'props/castle-gatehouse': '#a84436',
      'props/harbor-warehouse': '#4f7b92',
      'props/harbor-lighthouse': '#e8e2d0',
      'props/grand-abbey': '#5a5f9e',
      'props/wizard-tower': '#7d68c4',
      'props/library-hall': '#626c9e'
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
      const P = lay.paving;
      c.fillStyle = 'rgba(30,22,10,0.26)';
      c.fillRect(v.x - P.halfX + px(0.15), v.y - P.halfY + px(0.2), P.halfX * 2, P.halfY * 2);
      const cob = c.createRadialGradient(v.x, v.y, 0, v.x, v.y, P.halfX * 1.35);
      cob.addColorStop(0, 'rgba(238, 228, 202, 0.98)');
      cob.addColorStop(0.7, 'rgba(214, 204, 178, 0.96)');
      cob.addColorStop(1, 'rgba(186, 172, 142, 0.96)');
      c.fillStyle = cob;
      c.fillRect(v.x - P.halfX, v.y - P.halfY, P.halfX * 2, P.halfY * 2);
      // cobble flecks inside the paving
      c.fillStyle = 'rgba(120, 104, 78, 0.28)';
      for (let fy = 0; fy < 4; fy++) {
        for (let fx = 0; fx < 5; fx++) {
          const dx = (fx - 2) * (P.halfX * 0.36), dy = (fy - 1.5) * (P.halfY * 0.48);
          if (((fx + fy) & 1) === 0) c.fillRect(v.x + dx - px(0.08), v.y + dy - px(0.08), px(0.5), px(0.34));
        }
      }
      c.strokeStyle = 'rgba(110, 96, 70, 0.72)';
      c.lineWidth = px(0.4);
      c.strokeRect(v.x - P.halfX, v.y - P.halfY, P.halfX * 2, P.halfY * 2);
      c.strokeStyle = 'rgba(255, 246, 222, 0.6)';
      c.lineWidth = px(0.3);
      c.strokeRect(v.x - P.halfX + px(0.35), v.y - P.halfY + px(0.35), P.halfX * 2 - px(0.7), P.halfY * 2 - px(0.7));
      c.fillStyle = 'rgba(206, 192, 164, 0.92)';
      for (let li = 0; li < lay.lanes.length; li++) {
        const ln = lay.lanes[li];
        if (ln.open === false) continue;
        const y0 = ln.dir === 'south' ? v.y + P.halfY : v.y - lay.HY;
        const y1 = ln.dir === 'south' ? v.y + lay.HY : v.y - P.halfY;
        c.fillRect(v.x + ln.cx - ln.half, y0, ln.half * 2, y1 - y0);
        c.strokeStyle = 'rgba(110, 96, 70, 0.5)';
        c.lineWidth = px(0.32);
        c.strokeRect(v.x + ln.cx - ln.half, Math.min(y0, y1), ln.half * 2, Math.abs(y1 - y0));
      }
      // wall ring (stone) with the gate openings left open
      function wallPath() {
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
      }
      c.lineCap = 'butt';
      c.save();
      c.translate(px(0.12), px(0.18));
      wallPath();
      c.strokeStyle = 'rgba(24,16,8,0.5)';
      c.lineWidth = px(1.2);
      c.stroke();
      c.restore();
      wallPath();
      c.strokeStyle = '#5c5040';
      c.lineWidth = px(1.2);
      c.stroke();
      wallPath();
      c.strokeStyle = '#f0e5c8';
      c.lineWidth = px(0.86);
      c.stroke();
      wallPath();
      c.strokeStyle = 'rgba(255, 250, 228, 0.7)';
      c.lineWidth = px(0.3);
      c.stroke();
      // corner towers
      const tr = px(0.86);
      for (let i = 0; i < lay.towers.length; i++) {
        const tw = lay.towers[i];
        c.fillStyle = 'rgba(20,14,6,0.4)';
        c.beginPath(); c.arc(tw.x + px(0.14), tw.y + px(0.2), tr, 0, TAU); c.fill();
        c.fillStyle = '#f5ecd0';
        c.beginPath(); c.arc(tw.x, tw.y, tr, 0, TAU); c.fill();
        c.fillStyle = 'rgba(255, 252, 236, 0.72)';
        c.beginPath(); c.arc(tw.x - tr * 0.3, tw.y - tr * 0.32, tr * 0.48, 0, TAU); c.fill();
        c.strokeStyle = '#5c5040';
        c.lineWidth = px(0.38);
        c.beginPath(); c.arc(tw.x, tw.y, tr, 0, TAU); c.stroke();
      }
      // building roof blocks: shaded base, roof ridge inset and dark outline
      for (let bi = 0; bi < v.buildings.length; bi++) {
        const b = v.buildings[bi];
        const rot = townFaceRot(b.face || 'south');
        const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
        const fpt = fp[b.key] || { hw: 150, hd: 115 };
        const rhw = fpt.hw !== undefined ? fpt.hw : (fpt.r || 90);
        const rhd = fpt.hd !== undefined ? fpt.hd : (fpt.r || 90);
        const hw = rhw * cs + rhd * sn;
        const hd = rhw * sn + rhd * cs;
        const col = townCols[b.key] || '#b8a888';
        c.fillStyle = 'rgba(20,14,6,0.36)';
        c.fillRect(v.x + b.x - hw + px(0.12), v.y + b.y - hd + px(0.16), hw * 2, hd * 2);
        c.fillStyle = col;
        c.fillRect(v.x + b.x - hw, v.y + b.y - hd, hw * 2, hd * 2);
        c.fillStyle = 'rgba(255, 250, 232, 0.4)';
        c.fillRect(v.x + b.x - hw + px(0.12), v.y + b.y - hd + px(0.12), hw * 2 - px(0.24), hd * 0.5);
        c.fillStyle = 'rgba(30, 20, 8, 0.24)';
        c.fillRect(v.x + b.x - hw, v.y + b.y + hd - hd * 0.4, hw * 2, hd * 0.4);
        c.strokeStyle = 'rgba(40, 28, 12, 0.72)';
        c.lineWidth = px(0.36);
        c.strokeRect(v.x + b.x - hw, v.y + b.y - hd, hw * 2, hd * 2);
      }
      // market stall canopies: striped cloth over the stall footprint
      for (let si = 0; si < v.stalls.length; si++) {
        const s = v.stalls[si];
        const rot = townFaceRot(s.face || 'south');
        const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
        const fpt = fp[s.key] || { hw: 55, hd: 46 };
        const hw = fpt.hw * cs + fpt.hd * sn;
        const hd = fpt.hw * sn + fpt.hd * cs;
        const col = townCols[s.key] || '#d8b25c';
        c.fillStyle = col;
        c.fillRect(v.x + s.x - hw, v.y + s.y - hd, hw * 2, hd * 2);
        c.fillStyle = 'rgba(255, 250, 232, 0.46)';
        c.fillRect(v.x + s.x - hw, v.y + s.y - hd, hw * 2, hd * 0.5);
        c.fillStyle = 'rgba(24, 16, 6, 0.3)';
        c.fillRect(v.x + s.x - hw, v.y + s.y, hw * 2, hd);
        c.strokeStyle = 'rgba(40, 28, 12, 0.7)';
        c.lineWidth = px(0.34);
        c.strokeRect(v.x + s.x - hw, v.y + s.y - hd, hw * 2, hd * 2);
      }
      // well / fountain at the heart of the square
      if (v.fountain) {
        const wf = px(0.7);
        c.fillStyle = 'rgba(20,14,6,0.4)';
        c.beginPath(); c.arc(v.x + v.fountain.x + px(0.12), v.y + v.fountain.y + px(0.16), wf, 0, TAU); c.fill();
        c.fillStyle = (v.fountain.key === 'props/town-fountain' || v.fountain.key === 'props/landmark-fountain') ? '#5fc4e8' : '#ffe9a8';
        c.beginPath(); c.arc(v.x + v.fountain.x, v.y + v.fountain.y, wf, 0, TAU); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.5)';
        c.beginPath(); c.arc(v.x + v.fountain.x - wf * 0.3, v.y + v.fountain.y - wf * 0.32, wf * 0.42, 0, TAU); c.fill();
        c.strokeStyle = '#5c5040';
        c.lineWidth = px(0.36);
        c.beginPath(); c.arc(v.x + v.fountain.x, v.y + v.fountain.y, wf, 0, TAU); c.stroke();
      }
      c.restore();
    }

    // Ruin walls, pillars, boulders, cliff outcrops and fires.
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.fireType) {
        const camp = p.fireType === 'campfire';
        const big = camp && p.smokeBig;
        const gr = camp ? px(big ? 2.7 : 2.1) : px(1.6);
        const rad = camp ? px(big ? 1.15 : 0.95) : px(0.75);
        const rg = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, gr);
        rg.addColorStop(0, camp ? 'rgba(255,176,86,0.46)' : 'rgba(255,214,130,0.4)');
        rg.addColorStop(0.6, camp ? 'rgba(255,140,50,0.18)' : 'rgba(255,190,90,0.14)');
        rg.addColorStop(1, 'rgba(255,120,30,0)');
        c.fillStyle = rg;
        c.beginPath(); c.arc(p.x, p.y, gr, 0, TAU); c.fill();
        c.fillStyle = camp ? mm.campfire : mm.brazier;
        c.beginPath(); c.arc(p.x, p.y, rad, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(70,36,8,0.6)';
        c.lineWidth = px(0.36);
        c.beginPath(); c.arc(p.x, p.y, rad, 0, TAU); c.stroke();
        c.fillStyle = '#fff3c4';
        c.beginPath(); c.arc(p.x, p.y, rad * 0.42, 0, TAU); c.fill();
      } else if (p.ruinWall) {
        const b = biomeAt(p.x, p.y);
        const bm = (b && b.theme && b.theme.minimap) || mm;
        const col = bm.wall || mm.wall;
        const h = px(0.9), hw = p.halfW;
        c.fillStyle = 'rgba(20,14,6,0.38)';
        c.fillRect(p.x - hw + px(0.1), p.y - h / 2 + px(0.16), hw * 2, h);
        c.fillStyle = col;
        c.fillRect(p.x - hw, p.y - h / 2, hw * 2, h);
        c.fillStyle = 'rgba(255, 250, 232, 0.62)';
        c.fillRect(p.x - hw, p.y - h / 2, hw * 2, h * 0.34);
        c.fillStyle = 'rgba(30, 22, 10, 0.34)';
        c.fillRect(p.x - hw, p.y + h * 0.2, hw * 2, h * 0.3);
        c.strokeStyle = 'rgba(38, 26, 12, 0.72)';
        c.lineWidth = px(0.32);
        c.strokeRect(p.x - hw, p.y - h / 2, hw * 2, h);
      } else if (p.key.indexOf('pillar') !== -1) {
        const b = biomeAt(p.x, p.y);
        const bm = (b && b.theme && b.theme.minimap) || mm;
        const col = bm.pillar || mm.pillar;
        const r = px(0.62);
        c.fillStyle = 'rgba(20,14,6,0.38)';
        c.beginPath(); c.arc(p.x + px(0.12), p.y + px(0.16), r, 0, TAU); c.fill();
        c.fillStyle = col;
        c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill();
        c.fillStyle = 'rgba(255,250,232,0.6)';
        c.beginPath(); c.arc(p.x - r * 0.28, p.y - r * 0.3, r * 0.5, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(38,26,12,0.66)';
        c.lineWidth = px(0.33);
        c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.stroke();
      } else if (p.key.indexOf('boulders') !== -1) {
        const b = biomeAt(p.x, p.y);
        const bm = (b && b.theme && b.theme.minimap) || mm;
        const col = bm.boulder || mm.boulder;
        const r = px(0.62);
        c.fillStyle = 'rgba(20,14,6,0.34)';
        c.beginPath(); c.arc(p.x + px(0.14), p.y + px(0.18), r * 1.05, 0, TAU); c.fill();
        c.fillStyle = dark(col, 0.2);
        c.beginPath(); c.arc(p.x - r * 0.5, p.y + r * 0.2, r * 0.82, 0, TAU); c.fill();
        c.fillStyle = col;
        c.beginPath(); c.arc(p.x + r * 0.3, p.y - r * 0.2, r, 0, TAU); c.fill();
        c.fillStyle = light(col, 0.4);
        c.beginPath(); c.arc(p.x + r * 0.06, p.y - r * 0.48, r * 0.48, 0, TAU); c.fill();
      } else if (p.key.indexOf('cliff-outcrop') !== -1) {
        const r = px(2.0);
        c.fillStyle = 'rgba(20,14,6,0.34)';
        c.beginPath(); c.arc(p.x + px(0.18), p.y + px(0.24), r, 0, TAU); c.fill();
        const rg = c.createRadialGradient(p.x - r * 0.35, p.y - r * 0.4, r * 0.1, p.x, p.y, r * 1.15);
        rg.addColorStop(0, '#e2dac4');
        rg.addColorStop(0.5, '#b8ab90');
        rg.addColorStop(1, '#7d7158');
        c.fillStyle = rg;
        c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(60, 52, 36, 0.72)';
        c.lineWidth = px(0.5);
        c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.stroke();
        c.fillStyle = 'rgba(255, 248, 224, 0.56)';
        c.beginPath(); c.arc(p.x - r * 0.36, p.y - r * 0.38, r * 0.36, 0, TAU); c.fill();
        // faceted ridge marks
        c.strokeStyle = 'rgba(70, 60, 42, 0.6)';
        c.lineWidth = px(0.34);
        c.beginPath(); c.moveTo(p.x - r * 0.25, p.y + r * 0.5); c.lineTo(p.x + r * 0.05, p.y - r * 0.1); c.lineTo(p.x + r * 0.42, p.y + r * 0.56); c.stroke();
      }
    }

    // Landmark markers: watchtower spires with glowing beacons, giant pale dead
    // trees and lit shrines — each with a soft halo so they read on the map.
    const lms = this.landmarks || [];
    for (let i = 0; i < lms.length; i++) {
      const lm = lms[i];
      if (lm.kind === 'tower' || lm.kind === 'lighthouse') {
        const hh = px(3.4), hw2 = px(0.92);
        const rg = c.createRadialGradient(lm.x, lm.y - hh, 0, lm.x, lm.y - hh, px(2.6));
        rg.addColorStop(0, 'rgba(255,209,102,0.45)');
        rg.addColorStop(1, 'rgba(255,209,102,0)');
        c.fillStyle = rg;
        c.beginPath(); c.arc(lm.x, lm.y - hh, px(2.6), 0, TAU); c.fill();
        c.fillStyle = 'rgba(20,14,6,0.36)';
        c.beginPath(); c.moveTo(lm.x + px(0.1), lm.y - hh + px(0.15)); c.lineTo(lm.x + hw2 + px(0.1), lm.y + px(0.18)); c.lineTo(lm.x - hw2 + px(0.1), lm.y + px(0.18)); c.closePath(); c.fill();
        c.fillStyle = '#efe6c8';
        c.beginPath(); c.moveTo(lm.x, lm.y - hh); c.lineTo(lm.x + hw2, lm.y); c.lineTo(lm.x, lm.y); c.closePath(); c.fill();
        c.fillStyle = '#bfb292';
        c.beginPath(); c.moveTo(lm.x, lm.y - hh); c.lineTo(lm.x - hw2, lm.y); c.lineTo(lm.x, lm.y); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(60,48,28,0.75)';
        c.lineWidth = px(0.34);
        c.beginPath(); c.moveTo(lm.x, lm.y - hh); c.lineTo(lm.x + hw2, lm.y); c.lineTo(lm.x - hw2, lm.y); c.closePath(); c.stroke();
        // beacon flame
        c.fillStyle = '#ffd166';
        c.beginPath(); c.arc(lm.x, lm.y - hh, px(0.72), 0, TAU); c.fill();
        c.fillStyle = '#fff6d4';
        c.beginPath(); c.arc(lm.x, lm.y - hh, px(0.4), 0, TAU); c.fill();
        c.strokeStyle = 'rgba(70,40,8,0.7)';
        c.lineWidth = px(0.3);
        c.beginPath(); c.arc(lm.x, lm.y - hh, px(0.72), 0, TAU); c.stroke();
      } else if (lm.kind === 'dead_tree') {
        const r = px(1.35);
        c.fillStyle = 'rgba(8,10,5,0.32)';
        c.beginPath(); c.ellipse(lm.x + px(0.22), lm.y + px(0.24), r * 1.05, r * 0.88, 0, 0, TAU); c.fill();
        // trunk
        c.fillStyle = '#8b836a';
        c.fillRect(lm.x - px(0.22), lm.y - px(0.4), px(0.44), px(1.9));
        c.strokeStyle = 'rgba(36,28,16,0.7)';
        c.lineWidth = px(0.3);
        c.strokeRect(lm.x - px(0.22), lm.y - px(0.4), px(0.44), px(1.9));
        // pale crown clusters
        for (let k = 0; k < 3; k++) {
          const ox = (k - 1) * px(0.85), oy = -px(0.95) - (k % 2) * px(0.22);
          c.fillStyle = '#cdc4a8';
          c.beginPath(); c.arc(lm.x + ox, lm.y + oy, r, 0, TAU); c.fill();
          c.fillStyle = 'rgba(255, 248, 222, 0.62)';
          c.beginPath(); c.arc(lm.x + ox - r * 0.28, lm.y + oy - r * 0.3, r * 0.48, 0, TAU); c.fill();
          c.strokeStyle = 'rgba(34,28,18,0.72)';
          c.lineWidth = px(0.34);
          c.beginPath(); c.arc(lm.x + ox, lm.y + oy, r, 0, TAU); c.stroke();
        }
        // branches
        c.strokeStyle = 'rgba(34,28,18,0.72)';
        c.lineWidth = px(0.36);
        c.beginPath(); c.moveTo(lm.x, lm.y - px(0.4)); c.lineTo(lm.x - px(0.6), lm.y - px(1.6)); c.moveTo(lm.x, lm.y - px(0.5)); c.lineTo(lm.x + px(0.7), lm.y - px(1.7)); c.stroke();
      } else if (lm.kind === 'shrine') {
        const r = px(1.25);
        const rg = c.createRadialGradient(lm.x, lm.y, r * 0.4, lm.x, lm.y, r * 2.6);
        rg.addColorStop(0, 'rgba(255,209,102,0.46)');
        rg.addColorStop(1, 'rgba(255,209,102,0)');
        c.fillStyle = rg;
        c.beginPath(); c.arc(lm.x, lm.y, r * 2.6, 0, TAU); c.fill();
        c.strokeStyle = '#3a2a0e';
        c.lineWidth = px(0.9);
        c.beginPath(); c.arc(lm.x, lm.y, r, 0, TAU); c.stroke();
        c.strokeStyle = '#ffd166';
        c.lineWidth = px(0.62);
        c.beginPath(); c.arc(lm.x, lm.y, r, 0, TAU); c.stroke();
        c.fillStyle = '#fff0b8';
        c.beginPath(); c.arc(lm.x, lm.y, r * 0.5, 0, TAU); c.fill();
        // radiant rays
        c.strokeStyle = 'rgba(255, 224, 130, 0.85)';
        c.lineWidth = px(0.38);
        for (let k = 0; k < 8; k++) {
          const a = k * Math.PI / 4;
          c.beginPath();
          c.moveTo(lm.x + Math.cos(a) * r * 1.3, lm.y + Math.sin(a) * r * 1.3);
          c.lineTo(lm.x + Math.cos(a) * r * 1.85, lm.y + Math.sin(a) * r * 1.85);
          c.stroke();
        }
      }
    }

    // Dungeon entrances: kind-coloured portals with a glowing halo, dark mouth
    // and a glowing rim — mine (amber), crypt (violet), cave (emerald).
    const caves = this.caveEntrances || [];
    for (let i = 0; i < caves.length; i++) {
      const cv = caves[i];
      const kind = cv.kind || 'cave';
      const col = cv.glow || (kind === 'mine' ? '#ffb066' : (kind === 'crypt' ? '#c8a0ff' : '#8fe4b0'));
      const rX = px(1.55), rY = px(1.05);
      c.save();
      // halo
      const rg = c.createRadialGradient(cv.x, cv.y, rX * 0.7, cv.x, cv.y, px(3.1));
      rg.addColorStop(0, hexA(col, 0.62));
      rg.addColorStop(0.55, hexA(col, 0.34));
      rg.addColorStop(1, hexA(col, 0));
      c.fillStyle = rg;
      c.beginPath(); c.arc(cv.x, cv.y, px(3.1), 0, TAU); c.fill();
      // dark mouth
      c.fillStyle = 'rgba(18,15,11,0.96)';
      c.beginPath(); c.ellipse(cv.x, cv.y, rX, rY, 0, 0, TAU); c.fill();
      // inner glow ring
      c.strokeStyle = hexA(col, 0.35);
      c.lineWidth = px(0.35);
      c.beginPath(); c.ellipse(cv.x, cv.y, rX * 0.72, rY * 0.68, 0, 0, TAU); c.stroke();
      // glowing rim
      c.strokeStyle = col;
      c.lineWidth = px(0.6);
      c.beginPath(); c.ellipse(cv.x, cv.y, rX, rY, 0, 0, TAU); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.42)';
      c.lineWidth = px(0.24);
      c.beginPath(); c.ellipse(cv.x - px(0.1), cv.y - px(0.1), rX * 0.86, rY * 0.84, 0, 0, TAU); c.stroke();
      // kind glyph
      c.fillStyle = col;
      if (kind === 'mine') {
        const bw = px(0.52);
        c.fillRect(cv.x - bw * 0.5, cv.y - px(0.12), bw, px(0.24));
        c.fillRect(cv.x - px(0.82), cv.y - px(0.42), px(0.24), px(0.74));
        c.fillRect(cv.x + px(0.58), cv.y - px(0.42), px(0.24), px(0.74));
        c.fillRect(cv.x - px(0.5), cv.y - px(0.62), px(1.0), px(0.16));
      } else if (kind === 'crypt') {
        c.fillRect(cv.x - px(0.2), cv.y - px(0.62), px(0.4), px(1.2));
        c.fillRect(cv.x - px(0.62), cv.y - px(0.2), px(1.24), px(0.26));
        c.fillRect(cv.x - px(0.32), cv.y - px(0.5), px(0.1), px(0.3));
        c.fillRect(cv.x + px(0.22), cv.y - px(0.5), px(0.1), px(0.3));
      } else {
        c.beginPath(); c.arc(cv.x, cv.y, px(0.5), 0, TAU); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.5)';
        c.beginPath(); c.arc(cv.x - px(0.14), cv.y - px(0.16), px(0.2), 0, TAU); c.fill();
      }
      c.restore();
    }

    // Crossroads signposts: timber posts with two tilted gold boards.
    const crosses = this.crossroads || [];
    for (let i = 0; i < crosses.length; i++) {
      const cr = crosses[i];
      c.fillStyle = 'rgba(20,14,6,0.34)';
      c.beginPath(); c.ellipse(cr.x + px(0.1), cr.y + px(0.38), px(0.65), px(0.24), 0, 0, TAU); c.fill();
      c.fillStyle = '#c9a55c';
      c.fillRect(cr.x - px(0.18), cr.y - px(0.85), px(0.36), px(1.25));
      c.fillStyle = '#f3d78e';
      c.fillRect(cr.x - px(0.09), cr.y - px(0.85), px(0.16), px(1.25));
      c.fillStyle = '#e6c073';
      c.save(); c.translate(cr.x, cr.y - px(0.72)); c.rotate(-0.18); c.fillRect(-px(0.7), -px(0.16), px(1.4), px(0.32)); c.restore();
      c.fillStyle = '#e6c073';
      c.save(); c.translate(cr.x, cr.y - px(0.42)); c.rotate(0.16); c.fillRect(-px(0.7), -px(0.16), px(1.4), px(0.32)); c.restore();
      c.strokeStyle = 'rgba(70,44,10,0.8)';
      c.lineWidth = px(0.3);
      c.beginPath(); c.arc(cr.x, cr.y, px(0.55), 0, TAU); c.stroke();
    }

    // Roadside points of interest: carts, stone arches, pasture pens,
    // fishing docks and hilltop lookout ruins.
    const pois = this.pois || [];
    for (let i = 0; i < pois.length; i++) {
      const p = pois[i];
      const rot = p.rot || 0;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(rot);
      if (p.kind === 'cart') {
        c.fillStyle = 'rgba(16,10,4,0.36)';
        c.fillRect(-px(0.9) + px(0.1), -px(0.42) + px(0.14), px(1.8), px(0.84));
        c.fillStyle = '#b98a52';
        c.fillRect(-px(0.9), -px(0.42), px(1.8), px(0.84));
        c.fillStyle = '#e2bd7a';
        c.fillRect(-px(0.9), -px(0.42), px(1.8), px(0.32));
        c.fillStyle = '#7a5330';
        c.beginPath(); c.arc(-px(0.5), -px(0.62), px(0.36), 0, TAU); c.fill();
        c.beginPath(); c.arc(-px(0.5), px(0.62), px(0.36), 0, TAU); c.fill();
        c.strokeStyle = '#4c3212';
        c.lineWidth = px(0.3);
        c.beginPath(); c.arc(-px(0.5), -px(0.62), px(0.36), 0, TAU); c.stroke();
        c.beginPath(); c.arc(-px(0.5), px(0.62), px(0.36), 0, TAU); c.stroke();
        c.strokeStyle = '#4c3212';
        c.lineWidth = px(0.34);
        c.strokeRect(-px(0.9), -px(0.42), px(1.8), px(0.84));
      } else if (p.kind === 'arch') {
        const rr = px(1.4);
        c.strokeStyle = 'rgba(60,48,28,0.6)';
        c.lineWidth = px(0.8);
        c.beginPath(); c.arc(0, 0, rr, Math.PI, TAU); c.stroke();
        c.strokeStyle = 'rgba(232,226,200,0.98)';
        c.lineWidth = px(0.55);
        c.beginPath(); c.arc(0, 0, rr, Math.PI, TAU); c.stroke();
        c.strokeStyle = 'rgba(255,250,232,0.7)';
        c.lineWidth = px(0.2);
        c.beginPath(); c.arc(0, 0, rr + px(0.28), Math.PI, TAU); c.stroke();
        c.fillStyle = '#e0d6b8';
        c.fillRect(-rr - px(0.38), 0, px(0.42), px(0.95));
        c.fillRect(rr - px(0.04), 0, px(0.42), px(0.95));
        c.strokeStyle = 'rgba(50,40,22,0.7)';
        c.lineWidth = px(0.28);
        c.strokeRect(-rr - px(0.38), 0, px(0.42), px(0.95));
        c.strokeRect(rr - px(0.04), 0, px(0.42), px(0.95));
      } else if (p.kind === 'pasture') {
        const rx2 = px(1.5), ry2 = px(1.25);
        c.strokeStyle = 'rgba(16,24,8,0.8)';
        c.lineWidth = px(0.9);
        c.strokeRect(-rx2, -ry2, rx2 * 2, ry2 * 2);
        c.strokeStyle = '#e2c789';
        c.lineWidth = px(0.55);
        c.strokeRect(-rx2, -ry2, rx2 * 2, ry2 * 2);
        c.fillStyle = '#f6ecd2';
        c.beginPath(); c.ellipse(-px(0.55), -px(0.4), px(0.38), px(0.27), 0, 0, TAU); c.fill();
        c.beginPath(); c.ellipse(px(0.35), px(0.18), px(0.36), px(0.25), 0, 0, TAU); c.fill();
        c.fillStyle = '#8f8466';
        c.beginPath(); c.arc(-px(0.9), -px(0.42), px(0.15), 0, TAU); c.fill();
        c.beginPath(); c.arc(px(0.02), px(0.16), px(0.14), 0, TAU); c.fill();
        c.fillStyle = '#7fcbee';
        c.fillRect(-px(0.4), px(0.56), px(0.75), px(0.42));
      } else if (p.kind === 'dock') {
        c.fillStyle = 'rgba(20,12,4,0.34)';
        c.fillRect(-px(1.9) + px(0.1), -px(0.34) + px(0.12), px(1.9), px(0.68));
        c.fillStyle = '#d9b478';
        c.fillRect(-px(1.9), -px(0.34), px(1.9), px(0.68));
        c.fillStyle = '#f0d494';
        c.fillRect(-px(1.9), -px(0.34), px(1.9), px(0.28));
        c.strokeStyle = 'rgba(90,60,30,0.82)';
        c.lineWidth = px(0.34);
        c.strokeRect(-px(1.9), -px(0.34), px(1.9), px(0.68));
        for (let k = 1; k < 4; k++) {
          c.beginPath(); c.moveTo(-px(1.9) + k * px(0.475), -px(0.34)); c.lineTo(-px(1.9) + k * px(0.475), px(0.34)); c.stroke();
        }
        c.fillStyle = '#6fbbe0';
        c.beginPath(); c.ellipse(px(0.6), px(0.7), px(1.3), px(0.26), 0, 0, TAU); c.fill();
        c.fillStyle = '#ffd98a';
        c.beginPath(); c.arc(-px(1.72), -px(0.62), px(0.42), 0, TAU); c.fill();
        c.fillStyle = '#fff6d4';
        c.beginPath(); c.arc(-px(1.72), -px(0.62), px(0.22), 0, TAU); c.fill();
      } else if (p.kind === 'lookout') {
        const rr = px(1.3);
        c.strokeStyle = 'rgba(40,28,12,0.7)';
        c.lineWidth = px(1.0);
        c.beginPath(); c.arc(0, 0, rr, 0, TAU); c.stroke();
        c.strokeStyle = '#ece0c0';
        c.lineWidth = px(0.7);
        c.beginPath(); c.arc(0, 0, rr, 0, TAU); c.stroke();
        c.strokeStyle = 'rgba(255,250,230,0.7)';
        c.lineWidth = px(0.22);
        c.beginPath(); c.arc(0, 0, rr + px(0.32), 0, TAU); c.stroke();
        c.fillStyle = '#ff923a';
        c.beginPath(); c.arc(0, 0, px(0.78), 0, TAU); c.fill();
        c.fillStyle = '#ffe9a8';
        c.beginPath(); c.arc(0, 0, px(0.42), 0, TAU); c.fill();
        c.fillStyle = '#c95a44';
        c.beginPath(); c.moveTo(px(0.95), -px(1.15)); c.lineTo(px(2.1), -px(1.6)); c.lineTo(px(0.95), -px(1.82)); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(60,20,10,0.7)';
        c.lineWidth = px(0.26);
        c.beginPath(); c.moveTo(px(0.95), -px(1.82)); c.lineTo(px(0.95), px(0.1)); c.stroke();
      }
      c.restore();
    }

    // Extraction wards: soft emerald ward halos with a gold-dark rim, an inner
    // highlight ring and a bright rune core.
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      const r = px(2.0);
      const gr = px(3.2);
      const rg = c.createRadialGradient(z.x, z.y, r * 0.6, z.x, z.y, gr);
      rg.addColorStop(0, mm.zoneFill);
      rg.addColorStop(1, 'rgba(120,220,160,0)');
      c.fillStyle = rg;
      c.beginPath(); c.arc(z.x, z.y, gr, 0, TAU); c.fill();
      c.fillStyle = mm.zoneFill;
      c.beginPath(); c.arc(z.x, z.y, r, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(12,40,22,0.72)';
      c.lineWidth = px(0.9);
      c.beginPath(); c.arc(z.x, z.y, r, 0, TAU); c.stroke();
      c.strokeStyle = mm.zone;
      c.lineWidth = px(0.62);
      c.beginPath(); c.arc(z.x, z.y, r, 0, TAU); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.62)';
      c.lineWidth = px(0.3);
      c.beginPath(); c.arc(z.x, z.y, r - px(0.45), 0, TAU); c.stroke();
      // rune diamond in the centre
      c.fillStyle = '#fff3d0';
      c.beginPath();
      c.moveTo(z.x, z.y - px(0.7)); c.lineTo(z.x + px(0.7), z.y); c.lineTo(z.x, z.y + px(0.7)); c.lineTo(z.x - px(0.7), z.y);
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(30,70,40,0.8)';
      c.lineWidth = px(0.28);
      c.beginPath();
      c.moveTo(z.x, z.y - px(0.7)); c.lineTo(z.x + px(0.7), z.y); c.lineTo(z.x, z.y + px(0.7)); c.lineTo(z.x - px(0.7), z.y);
      c.closePath(); c.stroke();
    }

    // Painterly finish: seeded paper grain, warm sunlight wash, corner
    // vignette and a beveled frame around the map sheet (sheet-pixel space).
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    // grain tile (specks + soft blotches)
    const tile = document.createElement('canvas');
    tile.width = 256; tile.height = 256;
    const tc = tile.getContext('2d');
    let gseed = ((this.seed | 0) ^ 0x9e3779b9) >>> 0;
    function grnd() { gseed = (gseed * 1664525 + 1013904223) >>> 0; return gseed / 4294967296; }
    for (let i = 0; i < 14; i++) {
      const x = grnd() * 256, y = grnd() * 256, r = 18 + grnd() * 48;
      tc.fillStyle = grnd() < 0.5 ? 'rgba(255,240,190,0.035)' : 'rgba(18,12,4,0.045)';
      tc.beginPath(); tc.arc(x, y, r, 0, TAU); tc.fill();
    }
    for (let i = 0; i < 420; i++) {
      const x = grnd() * 256, y = grnd() * 256, r = 0.5 + grnd() * 2.2;
      tc.fillStyle = grnd() < 0.52 ? 'rgba(255,244,200,' + (0.02 + grnd() * 0.05).toFixed(3) + ')' : 'rgba(16,10,4,' + (0.02 + grnd() * 0.06).toFixed(3) + ')';
      tc.beginPath(); tc.arc(x, y, r, 0, TAU); tc.fill();
    }
    const grain = c.createPattern(tile, 'repeat');
    if (grain) {
      c.globalAlpha = 0.9;
      c.fillStyle = grain;
      c.fillRect(0, 0, SIZE, SIZE);
      c.globalAlpha = 1;
    }
    // warm sunlight wash from the upper-left
    const sun = c.createRadialGradient(SIZE * 0.34, SIZE * 0.28, 0, SIZE * 0.34, SIZE * 0.28, SIZE * 0.85);
    sun.addColorStop(0, 'rgba(255, 246, 208, 0.12)');
    sun.addColorStop(0.5, 'rgba(255, 246, 208, 0.04)');
    sun.addColorStop(1, 'rgba(255, 246, 208, 0)');
    c.fillStyle = sun;
    c.fillRect(0, 0, SIZE, SIZE);
    // corner vignette
    const vig = c.createRadialGradient(SIZE * 0.5, SIZE * 0.5, SIZE * 0.38, SIZE * 0.5, SIZE * 0.5, SIZE * 0.74);
    vig.addColorStop(0, 'rgba(8, 5, 2, 0)');
    vig.addColorStop(0.75, 'rgba(8, 5, 2, 0.12)');
    vig.addColorStop(1, 'rgba(8, 5, 2, 0.34)');
    c.fillStyle = vig;
    c.fillRect(0, 0, SIZE, SIZE);
    // beveled frame around the map sheet
    const fr = Math.max(2, SIZE * 0.008);
    c.fillStyle = 'rgba(14, 9, 3, 0.55)';
    c.fillRect(X0 - fr, Y0 - fr, drawW + fr * 2, drawH + fr * 2);
    c.strokeStyle = 'rgba(255, 222, 150, 0.55)';
    c.lineWidth = Math.max(1, fr * 0.45);
    c.strokeRect(X0, Y0, drawW, drawH);
    c.strokeStyle = 'rgba(20, 12, 4, 0.85)';
    c.lineWidth = Math.max(1, fr * 0.4);
    c.strokeRect(X0 - fr * 0.5, Y0 - fr * 0.5, drawW + fr, drawH + fr);
    c.restore();

    return { canvas: cv, S: S, X0: X0, Y0: Y0 };
  };

  World.prototype._buildMinimap = function () {
    // Paint the HUD sheet at 400 px so it stays crisp on HiDPI displays, but
    // publish logical (160-unit) placement numbers for the UI overlay code.
    const sheet = this._buildMinimapSheet(400);
    const HUD = 160;
    const k = HUD / 400;
    this.minimapS = HUD / Math.max(this.w, this.h);
    this.minimapX0 = sheet.X0 * k;
    this.minimapY0 = sheet.Y0 * k;
    this.minimap = sheet.canvas;
    this._atlasSheet = null;
  };

  // High-resolution sheet for the full world-map atlas / drop-point picker.
  // Built lazily once per world and cached.
  World.prototype.atlasSheet = function () {
    if (this._atlasSheet) return this._atlasSheet;
    const sheet = this._buildMinimapSheet(960);
    this._atlasSheet = sheet;
    return sheet;
  };

  RS.World = World;
  RS.World.generate = function (seed, region, modifier, opts) { return new World(seed, region, modifier, opts); };
  RS.World.PLAY_MARGIN = PLAY_MARGIN;
  RS.World.segSegDist2 = segSegDist2;
  RS.World.pathNear = pathNear;
  RS.World.inTown = inTown;
})();

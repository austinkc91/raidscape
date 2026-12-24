// Raidscape — Grand King's Road & Frontier Trail Network.
// Modular world layout helper providing:
//  - Primary cobblestone King's Roads radiating from Haven Crossing to every Major City
//  - Winding dirt Frontier Trails to Villages, Outposts, Mountain Passes, Dungeons & Wilderness Ditch
//  - Additional Arched Stone River Bridges (Oldwood Stone Bridge & Mirebog Stone Bridge)
//  - Wooden Crossroads Signposts with readable direction names at major intersections
//  - Warm street lanterns along city approaches and bridge abutments
//  - Fast spatial cobble-weight & bridge helpers for world.js, scene3d.js, and discovery.js
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};

  // -------------------------------------------------- extra creek footbridges
  // Registered on RS.CREEKS before world.js loads so both world.js collision
  // and scene3d.js timber footbridge meshes pick them up automatically.
  (function registerExtraCreekBridges() {
    const creeks = RS.CREEKS || [];
    const addTo = {
      fen:  { x: 5494,  y: 11738, angle: -0.20, length: 190, width: 124 },
      toll: { x: 13400, y: 4360,  angle: 0.94,  length: 190, width: 124 },
    };
    for (let i = 0; i < creeks.length; i++) {
      const br = addTo[creeks[i].id];
      if (!br) continue;
      creeks[i].bridges = creeks[i].bridges || [];
      const exists = creeks[i].bridges.some(function (b) { return Math.hypot(b.x - br.x, b.y - br.y) < 40; });
      if (!exists) creeks[i].bridges.push(br);
    }
  })();

  // ------------------------------------------------------------------ bridges
  // Additional arched stone river bridges (paired with RS.BRIDGE at 5320,5680).
  const EXTRA_BRIDGES = [
    {
      id: 'oldwood_bridge',
      name: 'Oldwood Stone Bridge',
      x: 6370,
      y: 2250,
      angle: -0.067,
      length: 660,
      width: 112,
    },
    {
      id: 'mirebog_bridge',
      name: 'Mirebog Stone Bridge',
      x: 6065,
      y: 11700,
      angle: -0.131,
      length: 660,
      width: 112,
    },
  ];

  function makeBridgeRec(b) {
    const ang = b.angle || 0;
    return {
      id: b.id || 'river_bridge',
      name: b.name || 'King\'s Bridge',
      x: b.x,
      y: b.y,
      angle: ang,
      cs: Math.cos(ang),
      sn: Math.sin(ang),
      length: b.length || 660,
      width: b.width || 112,
      halfL: (b.length || 660) / 2,
      halfW: (b.width || 112) / 2,
    };
  }

  let _riverBridgesCache = null;
  function getRiverBridges() {
    if (_riverBridgesCache) return _riverBridgesCache;
    const out = [];
    if (RS.BRIDGE) out.push(makeBridgeRec(Object.assign({ id: 'central_bridge', name: 'King\'s Bridge' }, RS.BRIDGE)));
    for (let i = 0; i < EXTRA_BRIDGES.length; i++) out.push(makeBridgeRec(EXTRA_BRIDGES[i]));
    _riverBridgesCache = out;
    return out;
  }

  function getExtraBridges() {
    const all = getRiverBridges();
    return RS.BRIDGE ? all.slice(1) : all;
  }

  function onAnyRiverBridge(x, y, margin) {
    const m = margin || 0;
    const list = getRiverBridges();
    for (let i = 0; i < list.length; i++) {
      const br = list[i];
      const dx = x - br.x, dy = y - br.y;
      const lx = dx * br.cs + dy * br.sn;
      const ly = -dx * br.sn + dy * br.cs;
      if (Math.abs(lx) <= br.halfL + m && Math.abs(ly) <= br.halfW + m) return true;
    }
    return false;
  }

  function onAnyRiverBridgeDeck(x, y, bodyR) {
    const r = bodyR || 0;
    const list = getRiverBridges();
    for (let i = 0; i < list.length; i++) {
      const br = list[i];
      const dx = x - br.x, dy = y - br.y;
      const lx = dx * br.cs + dy * br.sn;
      const ly = -dx * br.sn + dy * br.cs;
      if (Math.abs(lx) <= br.halfL + 6 && Math.abs(ly) <= Math.max(8, br.halfW - r * 0.35)) return true;
    }
    return false;
  }

  function nearestBridgeDist(x, y) {
    const list = getRiverBridges();
    let bestD = Infinity;
    let bestBr = null;
    for (let i = 0; i < list.length; i++) {
      const br = list[i];
      const dx = x - br.x, dy = y - br.y;
      const lx = dx * br.cs + dy * br.sn;
      const ly = -dx * br.sn + dy * br.cs;
      const ox = Math.abs(lx) - br.halfL;
      const oy = Math.abs(ly) - br.halfW;
      const d = (ox <= 0 && oy <= 0) ? 0 : Math.hypot(Math.max(0, ox), Math.max(0, oy));
      if (d < bestD) { bestD = d; bestBr = br; }
    }
    return { dist: bestD, bridge: bestBr };
  }

  // ------------------------------------------------------------- King's Roads
  // Primary royal cobblestone highways radiating from Haven Crossing (11900,8000)
  // to Highstone Keep, Crossroads Abbey, Lumber Village, Port Silverwater,
  // Stilt Village, Wayfarer's Crossroads Inn, and Vesper Shrine.
  const KINGS_ROADS = [
    {
      id: 'kings_north_highstone',
      name: 'North King\'s Road',
      points: [
        [11900, 8000], [11840, 6900], [11720, 5700], [11750, 5050],
        [11780, 4520], [12480, 4380], [13100, 4220], [13300, 4040],
      ],
    },
    {
      id: 'kings_highstone_moon',
      name: 'Highstone North Causeway',
      points: [
        [13300, 2240], [12900, 1750], [12350, 1200], [12000, 900], [12000, 520],
      ],
    },
    {
      id: 'kings_west_abbey',
      name: 'West King\'s Road',
      points: [
        [11900, 8000], [11000, 8020], [9800, 8020], [8600, 8190],
        [8020, 7930], [7420, 7430], [6780, 6900], [6190, 6390], [5608, 5838],
      ],
    },
    {
      id: 'kings_abbey_gate',
      name: 'Abbey Royal Spur',
      points: [
        [8600, 8190], [8500, 7750], [8450, 7420],
      ],
    },
    {
      id: 'kings_west_lumber',
      name: 'Lumber Royal Road',
      points: [
        [5032, 5522], [4740, 5390], [4440, 5040], [4120, 4600],
        [3800, 4200], [3600, 3600], [3500, 3200],
      ],
    },
    {
      id: 'kings_east_highway',
      name: 'East King\'s Highway',
      points: [
        [11900, 8000], [13200, 7950], [14500, 7920], [15800, 7980],
        [17200, 8040], [18600, 8010], [20000, 7980], [21400, 7990],
        [22400, 8000], [23300, 8000],
      ],
    },
    {
      id: 'kings_southeast_silverwater',
      name: 'Silverwater King\'s Road',
      points: [
        [15350, 7950], [16150, 8650], [16950, 9550], [17650, 10550],
        [18150, 11550], [18400, 12460],
      ],
    },
    {
      id: 'kings_south_ashen',
      name: 'South King\'s Road',
      points: [
        [11900, 8000], [11720, 8900], [11530, 9900], [11350, 10850],
        [11120, 11650], [10850, 12450], [10610, 13220], [10470, 14000],
        [10420, 14800], [10400, 15400],
      ],
    },
    {
      id: 'kings_stilt_branch',
      name: 'Stilt Causeway',
      points: [
        [11350, 10850], [10400, 11200], [9200, 11640], [8100, 11960],
        [7260, 11880], [6900, 11620],
      ],
    },
  ];

  // New King's Road polylines not already in world.js PATH_LINES (pushed into BASE_PATHS).
  const NEW_KINGS_PATHS = [
    KINGS_ROADS[0].points,
    KINGS_ROADS[1].points,
    KINGS_ROADS[3].points,
    KINGS_ROADS[6].points,
    KINGS_ROADS[8].points,
  ];

  // ---------------------------------------------------------- Frontier Trails
  // Winding dirt trails linking outposts, northern/southern stone bridges,
  // Frostpeak Pass, every dungeon approach, and Wilderness Ditch crossings.
  const FRONTIER_TRAILS = [
    {
      id: 'trail_lumber_oldwood_west',
      name: 'Oldwood Timber Trail',
      points: [
        [3600, 3600], [4450, 3300], [5420, 2960], [5880, 2860], [6041, 2272],
      ],
    },
    {
      id: 'trail_oldwood_east_fort',
      name: 'Border Fort Trail',
      points: [
        [6699, 2228], [6740, 2480], [7280, 2540], [7900, 2460], [8550, 1950],
        [9500, 1560], [10750, 1680], [11930, 1800],
      ],
    },
    {
      id: 'trail_stilt_mirebog_east',
      name: 'Mirebog Bridge Approach',
      points: [
        [6900, 11620], [6640, 11640], [6392, 11657],
      ],
    },
    {
      id: 'trail_mirebog_west_hollow',
      name: 'Mirebog Frontier Trail',
      points: [
        [5738, 11743], [5494, 11738], [5160, 11820], [4550, 11840], [3600, 11960], [2600, 12310],
      ],
    },
    {
      id: 'trail_mirebog_sovereign',
      name: 'Sovereign\'s Vault Trail',
      points: [
        [4550, 11840], [4550, 12720], [4760, 13175], [4900, 13193], [5040, 13212], [5040, 13800], [4200, 14450],
      ],
    },
    {
      id: 'trail_highstone_frostpeak',
      name: 'Frostpeak Pass Trail',
      points: [
        [13300, 2240], [14550, 1850], [15650, 1700], [16086, 1684],
        [16620, 1760], [17320, 1760], [18100, 1775],
      ],
    },
    {
      id: 'trail_wilderness_ditch_west',
      name: 'Watchspire Ditch Trail',
      points: [
        [12950, 4260], [13310, 4240], [13400, 4360], [13500, 4490],
        [14150, 4560], [14720, 4380], [15900, 4910],
      ],
    },
    {
      id: 'trail_wilderness_ditch_east',
      name: 'Dread Spire Wilderness Trail',
      points: [
        [17400, 8020], [17620, 7680], [17620, 6100], [17600, 4600],
        [18500, 3600], [19450, 2600],
      ],
    },
    {
      id: 'trail_haven_ashen_spire',
      name: 'Ashen Spire Path',
      // Detours south/east of the solid Haven merchant-stall rects so the
      // authored route stays continuously walkable at hero radius 15.
      points: [
        [11900, 8000], [11800, 8300], [11750, 8575], [11450, 8600], [11260, 8510],
      ],
    },
    {
      id: 'trail_south_haven_crypts',
      name: 'Haven Crypts Path',
      points: [
        [11530, 9900], [12400, 10120], [13220, 10220],
      ],
    },
    {
      id: 'trail_stilt_crypt',
      name: 'Stilt Crypt Path',
      points: [
        [8100, 11960], [7860, 11910],
      ],
    },
    {
      id: 'trail_silverwater_grotto',
      name: 'Silverwater Grotto Trail',
      // Leaves the trailhead west of the town's solid north/west walls, passes
      // the wall-base gap south of them, then follows open ground to the grotto.
      points: [
        [17900, 12300], [17350, 12475], [17380, 12800], [17380, 13650], [17430, 13750],
        [17130, 13750], [17120, 13950], [17130, 14120], [16650, 14150], [16450, 14450],
        [16200, 14625], [15900, 14775], [15600, 14800], [15960, 15250],
      ],
    },
    // Task 31: the grotto's rear prompt is a dead end. Add ONE continuous trail from the
    // road's old endpoint round the safe east side to the real front (16020, 15450, fEdge 11).
    // The suggested 16170/16210 bends sit only 60-63u from the east pillar (16150, 15340 r44),
    // inside the road-clearance safeguard ring (46 + r = 90), which would silently disable the
    // pillar collider; the sweep therefore hugs the clear band at y~15230-15250 and runs the
    // pillar's latitude at x~16250-16280 (>=90u clearance). Centerline verified clear every 5u
    // at hero radius on seeds 424/1207; no existing collider, portal, region or road moves.
    {
      id: 'trail_silverwater_grotto_front_approach',
      name: 'Grotto Front Approach',
      points: [
        [15960, 15250], [16100, 15230], [16250, 15250],
        [16280, 15340], [16260, 15430], [16020, 15450],
      ],
    },
  ];

  // All new polylines to merge into world.js BASE_PATHS / PATH_SEGS.
  const EXTRA_PATHS = NEW_KINGS_PATHS.concat(FRONTIER_TRAILS.map(function (t) { return t.points; }));

  // ------------------------------------------------ Crossroads Signposts
  // Placed cleanly off-carriageway (verge/fork island) with readable direction names.
  const SIGNPOSTS = [
    {
      id: 'sign_haven_hub',
      name: 'Haven Crossing',
      x: 11755, y: 7855,
      rot: -0.45,
      dirs: ['Highstone Keep N', 'Port Silverwater SE', 'Abbey W'],
    },
    {
      id: 'sign_highstone_south',
      name: 'Highstone Fork',
      x: 13080, y: 4545,
      rot: 0.35,
      dirs: ['Highstone Keep N', 'Wilderness Ditch E ☠', 'Haven S'],
    },
    {
      id: 'sign_abbey_fork',
      name: 'Abbey Crossroads',
      x: 8715, y: 8080,
      rot: -0.8,
      dirs: ['Crossroads Abbey N', 'King\'s Bridge W', 'Haven E'],
    },
    {
      id: 'sign_silverwater_fork',
      name: 'Wayfarer\'s Fork',
      x: 15510, y: 8105,
      rot: 0.72,
      dirs: ['Port Silverwater SE', 'Vesper Shrine E', 'Haven W'],
    },
    {
      id: 'sign_oldwood_bridge_w',
      name: 'Oldwood Bridge W',
      x: 5935, y: 2155,
      rot: 0.15,
      dirs: ['Oldwood Fort E', 'Stone Mine SW', 'Lumber Village W'],
    },
    {
      id: 'sign_oldwood_bridge_e',
      name: 'Oldwood Bridge E',
      x: 6815, y: 2105,
      rot: -0.18,
      dirs: ['Spider Den E', 'Highstone Keep SE', 'Lumber Village W'],
    },
    {
      id: 'sign_mirebog_bridge_e',
      name: 'Mirebog Bridge E',
      x: 6515, y: 11535,
      rot: 0.2,
      dirs: ['Stilt Village E', 'Mirebog Watchpost W', 'Sunken Hollow W'],
    },
    {
      id: 'sign_mirebog_bridge_w',
      name: 'Mirebog Bridge W',
      x: 5625, y: 11610,
      rot: -0.22,
      dirs: ['Mirebog Watchpost W', 'Sovereign\'s Vault S', 'Stilt Village E'],
    },
    {
      id: 'sign_wildy_ditch_west',
      name: 'Wilderness Ditch W',
      x: 14030, y: 4725,
      rot: -0.3,
      dirs: ['Wilderness Lvl 1+ N ☠', 'Watchspire NE', 'Highstone W'],
    },
    {
      id: 'sign_wildy_ditch_east',
      name: 'Wilderness Ditch E',
      x: 17735, y: 4725,
      rot: 0.25,
      dirs: ['Wilderness Lvl 1+ N ☠', 'Frostpeak Pass NE', 'Dread Spire S'],
    },
    {
      id: 'sign_frostpeak_pass',
      name: 'Frostpeak Pass Fork',
      x: 17960, y: 1665,
      rot: 0.55,
      dirs: ['Frostpeak Pass E', 'Obsidian Forge E', 'Highstone Keep W'],
    },
    {
      id: 'sign_dread_spire_fork',
      name: 'Dread Spire Fork',
      x: 17535, y: 7895,
      rot: -0.6,
      dirs: ['Dread Spire N', 'Wilderness Ditch N ☠', 'Vesper Shrine E'],
    },
    {
      id: 'sign_silverwater_gate',
      name: 'Silverwater Gate Fork',
      x: 18050, y: 12195,
      rot: 0.9,
      dirs: ['Port Silverwater S', 'Silverwater Grotto SW', 'Haven NW'],
    },
    {
      id: 'sign_haven_crypts_fork',
      name: 'Crypts Fork',
      x: 11680, y: 9780,
      rot: 0.15,
      dirs: ['Haven Crypts E', 'Stilt Village SW', 'Haven N'],
    },
  ];

  // ------------------------------------------------ Spatial Cobble Weight
  // Fast grid-indexed segment lookup so scene3d.js cobbleWeightAt(x, y) can
  // surface all primary King's Roads with cobblestones at ~O(1) cost.
  const KINGS_SEGS = [];
  for (let i = 0; i < KINGS_ROADS.length; i++) {
    const pts = KINGS_ROADS[i].points;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      KINGS_SEGS.push({
        ax: a[0], ay: a[1], bx: b[0], by: b[1],
        minx: Math.min(a[0], b[0]), maxx: Math.max(a[0], b[0]),
        miny: Math.min(a[1], b[1]), maxy: Math.max(a[1], b[1]),
      });
    }
  }

  function segDist2(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const ex = ax + dx * t - px, ey = ay + dy * t - py;
    return ex * ex + ey * ey;
  }

  // Returns [0..1] cobblestone weight for primary King's Roads (1 across the
  // 88 px core half-width, smoothly tapering to 0 by 145 px).
  function kingsRoadCobbleWeight(x, y) {
    const pad = 145;
    let minD2 = pad * pad;
    for (let i = 0; i < KINGS_SEGS.length; i++) {
      const s = KINGS_SEGS[i];
      if (x < s.minx - pad || x > s.maxx + pad || y < s.miny - pad || y > s.maxy + pad) continue;
      const d2 = segDist2(x, y, s.ax, s.ay, s.bx, s.by);
      if (d2 < minD2) minD2 = d2;
    }
    if (minD2 >= pad * pad) return 0;
    const d = Math.sqrt(minD2);
    if (d <= 88) return 1;
    return Math.max(0, Math.min(1, 1 - (d - 88) / (pad - 88)));
  }

  // ------------------------------------------------ Street Lantern Placement
  // City approach stretches lined with warm street lanterns set back outside
  // the carriageway (+/-108 px from centerline, zero road blockage).
  const LANTERN_APPROACHES = [
    // Haven Crossing radial approaches (N, E, S, W)
    { pts: [[11900, 7700], [11840, 6900], [11790, 6350]], spacing: 340, offset: 108, both: true },
    { pts: [[12200, 7990], [13200, 7950], [13950, 7935]], spacing: 360, offset: 108, both: true },
    { pts: [[11840, 8300], [11720, 8900], [11610, 9450]], spacing: 340, offset: 108, both: true },
    { pts: [[11600, 8005], [11000, 8020], [10250, 8020]], spacing: 360, offset: 108, both: true },
    // Highstone Keep south & north approaches
    { pts: [[12500, 4720], [12950, 4420], [13250, 4120]], spacing: 300, offset: 108, both: true },
    { pts: [[13260, 2180], [12900, 1750], [12550, 1400]], spacing: 330, offset: 108, both: false },
    // Crossroads Abbey south approach
    { pts: [[8600, 8190], [8500, 7750], [8460, 7500]], spacing: 280, offset: 108, both: true },
    // Port Silverwater north approach
    { pts: [[17650, 10550], [18150, 11550], [18370, 12360]], spacing: 340, offset: 108, both: true },
    // Lumber Village south approach
    { pts: [[3800, 4200], [3600, 3600], [3520, 3300]], spacing: 320, offset: 108, both: false },
    // Stilt Village south-east approach
    { pts: [[8000, 11720], [7200, 11680], [6960, 11560]], spacing: 320, offset: 108, both: false },
    // Wayfarer's Crossroads Inn highway frontage
    { pts: [[14800, 7935], [15350, 7950], [15900, 7985]], spacing: 330, offset: 108, both: true },
  ];

  // Distance to ANY road segment in world.paths (to ensure lampposts & signposts
  // never encroach on the walkable road carriageway).
  function distToAnyRoad(world, x, y) {
    const paths = world.paths || [];
    let minD2 = Infinity;
    for (let i = 0; i < paths.length; i++) {
      const pts = paths[i];
      if (!pts || pts.length < 2) continue;
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1];
        const minx = Math.min(a[0], b[0]) - 120, maxx = Math.max(a[0], b[0]) + 120;
        const miny = Math.min(a[1], b[1]) - 120, maxy = Math.max(a[1], b[1]) + 120;
        if (x < minx || x > maxx || y < miny || y > maxy) continue;
        const d2 = segDist2(x, y, a[0], a[1], b[0], b[1]);
        if (d2 < minD2) minD2 = d2;
      }
    }
    return Math.sqrt(minD2);
  }

  function hasColliderNear(world, x, y, r) {
    if (!world || !world.isBlocked) return false;
    return world.isBlocked(x, y, r);
  }

  // ------------------------------------------------ World Build Hook
  // Called by world.js after WorldDensity.build(this, seed).
  function build(world, seed) {
    if (!world) return;
    world.kingsRoads = KINGS_ROADS;
    world.frontierTrails = FRONTIER_TRAILS;
    world.extraBridges = getExtraBridges();
    world.roadSignposts = SIGNPOSTS;

    // 1. Floor patches & abutment braziers/lanterns for extra stone river bridges
    const extras = getExtraBridges();
    for (let bi = 0; bi < extras.length; bi++) {
      const br = extras[bi];
      if (world.floorPatches) {
        world.floorPatches.push({
          kind: 'bridge',
          x: br.x,
          y: br.y,
          length: br.length,
          width: br.width,
          cs: br.cs,
          sn: br.sn,
        });
      }
      const nx = -br.sn, ny = br.cs;
      for (let e = -1; e <= 1; e += 2) {
        const ex = br.x + br.cs * br.halfL * e;
        const ey = br.y + br.sn * br.halfL * e;
        for (let side = -1; side <= 1; side += 2) {
          const bx = ex + br.cs * 48 * e + nx * (br.halfW + 44) * side;
          const by = ey + br.sn * 48 * e + ny * (br.halfW + 44) * side;
          if (world._addFire) {
            world._addFire('props/brazier', bx, by, 0.42, 'brazier');
          }
          if (world.townLights) {
            world.townLights.push({
              x: bx, y: by, h: 64, r: 128,
              color: '#ffd98a', kind: 'lantern',
              ph: bi * 2.1 + e * 1.3 + side * 0.7,
            });
          }
        }
      }
    }

    // 2. Warm street lanterns along city approaches (strictly off-road >= 94 px)
    let lampIdx = 0;
    const lampShadow = { rx: 18, ry: 11, ox: 2.4, oy: 4.8, alpha: 0.28 };
    for (let ai = 0; ai < LANTERN_APPROACHES.length; ai++) {
      const ap = LANTERN_APPROACHES[ai];
      const pts = ap.pts;
      let acc = ap.spacing * 0.4;
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const segLen = Math.hypot(dx, dy);
        if (segLen < 1) continue;
        const ux = dx / segLen, uy = dy / segLen;
        const nx = -uy, ny = ux;
        let d = acc;
        while (d < segLen) {
          const cx = a[0] + ux * d, cy = a[1] + uy * d;
          const sides = ap.both ? [-1, 1] : [((lampIdx % 2) ? 1 : -1)];
          for (let si = 0; si < sides.length; si++) {
            const s = sides[si];
            const lx = Math.round(cx + nx * ap.offset * s);
            const ly = Math.round(cy + ny * ap.offset * s);
            if (distToAnyRoad(world, lx, ly) < 92) continue;
            if (world.riverNear && world.riverNear(lx, ly, 45)) continue;
            if (hasColliderNear(world, lx, ly, 20)) continue;
            world._addProp('props/town-lamppost', lx, ly, 1.0, {
              rot: Math.atan2(ny * -s, nx * -s),
              shadow: lampShadow,
            });
            world._addCollider({ x: lx, y: ly, r: 11 });
            if (world.townLights) {
              world.townLights.push({
                x: lx, y: ly, h: 100.4, r: 118,
                color: '#ffd98a', kind: 'lantern',
                ph: lampIdx * 1.37 + si * 0.9,
              });
            }
          }
          lampIdx++;
          d += ap.spacing;
        }
        acc = d - segLen;
      }
    }

    // 3. Wooden Crossroads Signposts at major intersections (strictly off-road)
    for (let i = 0; i < SIGNPOSTS.length; i++) {
      const sp = SIGNPOSTS[i];
      if (distToAnyRoad(world, sp.x, sp.y) < 88) continue;
      if (hasColliderNear(world, sp.x, sp.y, 22)) continue;
      world._addProp('landmarks/signpost_dir', sp.x, sp.y, 1.0, {
        rot: sp.rot || 0,
        shadow: { rx: 22, ry: 8, ox: 2, oy: 4, alpha: 0.28 },
      });
      world._addCollider({ x: sp.x, y: sp.y - 3, r: 14 });
    }

    // 4. Road-clearance safeguard: disable any stray circle prop collider that
    // accidentally sits inside the 48-px walkable center of any King's Road or
    // Frontier Trail (leaves structural rectangular town walls/piers untouched).
    const allNew = KINGS_ROADS.map(function (r) { return r.points; }).concat(
      FRONTIER_TRAILS.map(function (t) { return t.points; })
    );
    const clearR = 46;
    const cols = world.colliders || [];
    for (let ci = 0; ci < cols.length; ci++) {
      const c = cols[ci];
      if (c.disabled || c.r === undefined) continue;
      for (let pi = 0; pi < allNew.length; pi++) {
        const pts = allNew[pi];
        let hit = false;
        for (let k = 0; k < pts.length - 1; k++) {
          const a = pts[k], b = pts[k + 1];
          const pad = clearR + c.r;
          if (c.x < Math.min(a[0], b[0]) - pad || c.x > Math.max(a[0], b[0]) + pad ||
              c.y < Math.min(a[1], b[1]) - pad || c.y > Math.max(a[1], b[1]) + pad) continue;
          if (segDist2(c.x, c.y, a[0], a[1], b[0], b[1]) < pad * pad) {
            c.disabled = true;
            hit = true;
            break;
          }
        }
        if (hit) break;
      }
    }
  }

  // ------------------------------------------------ 2D Minimap / Atlas Helpers
  // Draws primary cobblestone King's Roads (distinct stone-curbed royal ribbon)
  // and extra arched stone river bridges onto world.js's minimap/atlas sheet.
  function drawMinimapRoadsAndBridges(c, px, smoothPolyline) {
    // Cobblestone King's Roads highlight over base dirt lanes
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(72, 62, 46, 0.85)';
    c.lineWidth = px(4.6);
    for (let i = 0; i < KINGS_ROADS.length; i++) {
      smoothPolyline(c, KINGS_ROADS[i].points);
      c.stroke();
    }
    c.strokeStyle = '#c8baa0';
    c.lineWidth = px(3.2);
    for (let i = 0; i < KINGS_ROADS.length; i++) {
      smoothPolyline(c, KINGS_ROADS[i].points);
      c.stroke();
    }
    c.strokeStyle = 'rgba(255, 246, 224, 0.65)';
    c.lineWidth = px(1.1);
    for (let i = 0; i < KINGS_ROADS.length; i++) {
      smoothPolyline(c, KINGS_ROADS[i].points);
      c.stroke();
    }
    c.restore();

    // Extra arched stone river bridges
    const extras = getExtraBridges();
    for (let i = 0; i < extras.length; i++) {
      const br = extras[i];
      const bl = px(4.6), bw = px(1.5);
      c.save();
      c.translate(br.x, br.y);
      c.rotate(br.angle);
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

    // Crossroads signpost icons on the atlas sheet
    for (let i = 0; i < SIGNPOSTS.length; i++) {
      const sp = SIGNPOSTS[i];
      c.fillStyle = 'rgba(20,14,6,0.34)';
      c.beginPath(); c.ellipse(sp.x + px(0.1), sp.y + px(0.38), px(0.65), px(0.24), 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#c9a55c';
      c.fillRect(sp.x - px(0.18), sp.y - px(0.85), px(0.36), px(1.25));
      c.fillStyle = '#f3d78e';
      c.fillRect(sp.x - px(0.09), sp.y - px(0.85), px(0.16), px(1.25));
      c.fillStyle = '#e6c073';
      c.save(); c.translate(sp.x, sp.y - px(0.72)); c.rotate(-0.18); c.fillRect(-px(0.7), -px(0.16), px(1.4), px(0.32)); c.restore();
      c.fillStyle = '#e6c073';
      c.save(); c.translate(sp.x, sp.y - px(0.42)); c.rotate(0.16); c.fillRect(-px(0.7), -px(0.16), px(1.4), px(0.32)); c.restore();
    }
  }

  // Draws readable bridge names and crossroads signpost direction callouts on
  // the interactive World Atlas (discovery.js).
  function drawAtlasOverlay(ctx, mx, my, mapScale, opts) {
    if (!ctx) return;
    // opts.deferLabels: the atlas caller (discovery.js) places bridge name
    // plates itself via drawAtlasBridgeLabels once the name-pill pass has run,
    // so plates never end up painted under biome/POI pills.
    const deferLabels = !!(opts && opts.deferLabels);
    ctx.save();
    const fontPx = Math.max(8, Math.min(10.5, mapScale * 260));
    ctx.font = '600 ' + fontPx.toFixed(1) + 'px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Label the arched stone river bridges
    const bridges = getRiverBridges();
    if (!deferLabels) {
      for (let i = 0; i < bridges.length; i++) {
        const br = bridges[i];
        const bx = mx(br.x), by = my(br.y);
        ctx.fillStyle = 'rgba(18,14,10,0.72)';
        const w = ctx.measureText(br.name).width + 8;
        ctx.fillRect(bx - w / 2, by - fontPx * 0.65 - 10, w, fontPx + 3);
        ctx.strokeStyle = 'rgba(232,212,168,0.55)';
        ctx.lineWidth = 0.7;
        ctx.strokeRect(bx - w / 2, by - fontPx * 0.65 - 10, w, fontPx + 3);
        ctx.fillStyle = '#f5e6c4';
        ctx.fillText(br.name, bx, by - 10);
      }
    }

    // Subtle directional signpost dots at major crossroads
    for (let i = 0; i < SIGNPOSTS.length; i++) {
      const sp = SIGNPOSTS[i];
      const sx = mx(sp.x), sy = my(sp.y);
      ctx.fillStyle = '#f3d78e';
      ctx.strokeStyle = '#3a240e';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Collision-aware bridge name plates for the atlas. Uses the discovery
  // placeLabel placer (opts.placeLabel/occupied/mapRect) when available so the
  // plate dodges already-placed name pills; falls back to the raw plate when
  // no placer is supplied.
  function drawAtlasBridgeLabels(ctx, mx, my, opts) {
    if (!ctx || typeof mx !== 'function' || typeof my !== 'function') return;
    const o = opts || {};
    const fontPx = Math.max(8, Math.min(10.5, o.fontPx || 10));
    const place = typeof o.placeLabel === 'function' ? o.placeLabel : null;
    ctx.save();
    ctx.font = '600 ' + fontPx.toFixed(1) + 'px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bridges = getRiverBridges();
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if (!br || !br.name || typeof br.x !== 'number' || typeof br.y !== 'number') continue;
      const bx = mx(br.x), by = my(br.y);
      if (place && o.occupied && o.mapRect) {
        place(ctx, bx, by, 3, br.name, '#f5e6c4', fontPx, o.mapRect, o.occupied, {
          far: false,
          cur: false,
          iconGap: 4,
          pillBg: 'rgba(18,14,10,0.72)',
          pillStroke: 'rgba(232,212,168,0.55)',
          pillLine: 0.7,
          pillR: 3,
          labelPadX: 4,
          labelPadY: 2.4,
          labelGap: 4.5,
        }, false);
      } else {
        ctx.fillStyle = 'rgba(18,14,10,0.72)';
        const w = ctx.measureText(br.name).width + 8;
        ctx.fillRect(bx - w / 2, by - fontPx * 0.65 - 10, w, fontPx + 3);
        ctx.strokeStyle = 'rgba(232,212,168,0.55)';
        ctx.lineWidth = 0.7;
        ctx.strokeRect(bx - w / 2, by - fontPx * 0.65 - 10, w, fontPx + 3);
        ctx.fillStyle = '#f5e6c4';
        ctx.fillText(br.name, bx, by - 10);
      }
    }
    ctx.restore();
  }

  // Expose public API
  RS.WorldRoads = {
    KINGS_ROADS: KINGS_ROADS,
    FRONTIER_TRAILS: FRONTIER_TRAILS,
    EXTRA_PATHS: EXTRA_PATHS,
    EXTRA_BRIDGES: EXTRA_BRIDGES,
    SIGNPOSTS: SIGNPOSTS,
    getRiverBridges: getRiverBridges,
    getExtraBridges: getExtraBridges,
    onAnyRiverBridge: onAnyRiverBridge,
    onAnyRiverBridgeDeck: onAnyRiverBridgeDeck,
    nearestBridgeDist: nearestBridgeDist,
    kingsRoadCobbleWeight: kingsRoadCobbleWeight,
    build: build,
    drawMinimapRoadsAndBridges: drawMinimapRoadsAndBridges,
    drawAtlasOverlay: drawAtlasOverlay,
    drawAtlasBridgeLabels: drawAtlasBridgeLabels,
  };
})();


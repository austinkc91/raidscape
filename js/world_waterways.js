// Raidscape — Rivers, Scenic Lakes, Treasure Islands, Shallow Fords & Coastal Coves.
// Loaded before world.js so trails, water collision exemptions, 3D basins/islands/
// footbridges/fords/jetties/reeds/lily-pads, canoe landings, island treasure chests,
// fishing hotspots, and atlas discovery POIs all share one single source of truth.
(function () {
  const RS = (window.RS = window.RS || {});
  const U = RS.U || {
    clamp: function (v, a, b) { return Math.max(a, Math.min(b, v)); },
    mulberry32: function (a) {
      return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
  };
  const TAU = Math.PI * 2;

  // ---------------------------------------------------------------------------
  // 1. Extra Scenic Lakes (in wide-open, road-free, mountain-free basins)
  // ---------------------------------------------------------------------------
  const LAKES = [
    {
      id: 'mirrorpine_tarn',
      name: 'Mirrorpine Tarn',
      short: 'Mirrorpine',
      x: 1950, y: 3750, rx: 620, ry: 410, shore: 105,
      biome: 'pines',
      palette: ['#1b6e94', '#2382ab', '#2e97be', '#42adc9', '#61c2da', '#88d6e8', '#aee5f1', '#cdeff7'],
      mapRim: '#c7b88b',
      lilyDensity: 18,
      reedCount: 44,
    },
    {
      id: 'ruinmere_basin',
      name: 'Ruinmere Basin',
      short: 'Ruinmere',
      x: 15000, y: 12000, rx: 700, ry: 440, shore: 115,
      biome: 'ruins',
      palette: ['#1a6f8c', '#2283a2', '#2f98b5', '#46aec7', '#65c4d8', '#8ad8e6', '#b1e8f0', '#d0f2f7'],
      mapRim: '#cbb88c',
      lilyDensity: 24,
      reedCount: 52,
    },
    {
      id: 'witchmere_lagoon',
      name: 'Witchmere Lagoon',
      short: 'Witchmere',
      x: 2200, y: 10000, rx: 630, ry: 405, shore: 105,
      biome: 'mirebog',
      palette: ['#175b69', '#1e6e7a', '#28828c', '#37979e', '#4faeae', '#70c4bf', '#98d9d2', '#bde8e2'],
      mapRim: '#9d9a72',
      lilyDensity: 30,
      reedCount: 56,
    },
  ];

  // ---------------------------------------------------------------------------
  // 2. Scenic Lake Treasure Islands (1 inside Silverwater Lake + 3 in new lakes)
  // ---------------------------------------------------------------------------
  const ISLANDS = [
    {
      id: 'silverwater_isle',
      lakeId: 'silverwater',
      name: 'Silverwater Treasure Isle',
      short: 'Treasure Isle',
      x: 18940, y: 14280, rx: 235, ry: 160, shore: 42,
      peakLift: 7.4,
      shrine: { x: 18940, y: 14205, name: 'Silverwater Tide Shrine', glow: '#7ef0ff' },
      chest:  { x: 18965, y: 14350, name: 'Silverwater Sunken Coffer', tier: 3 },
      trees:  [
        { key: 'props/tree-oak',  x: 18790, y: 14245, scale: 0.42, r: 18 },
        { key: 'props/tree-pine', x: 19095, y: 14235, scale: 0.38, r: 14 },
      ],
      lanterns: [
        { x: 18805, y: 14365 },
        { x: 19115, y: 14285 },
      ],
      reedCount: 24,
      lilyCount: 16,
    },
    {
      id: 'cairn_isle',
      lakeId: 'mirrorpine_tarn',
      name: 'Cairn Treasure Isle',
      short: 'Cairn Isle',
      x: 1950, y: 3750, rx: 185, ry: 130, shore: 36,
      peakLift: 6.8,
      shrine: { x: 1935, y: 3695, name: 'Mirrorpine Wayshrine', glow: '#8ef5c8' },
      chest:  { x: 1975, y: 3815, name: 'Cairn Isle Treasure Chest', tier: 3 },
      trees:  [
        { key: 'props/tree-pine',   x: 1825, y: 3735, scale: 0.40, r: 14 },
        { key: 'props/tree-pine-2', x: 2055, y: 3690, scale: 0.36, r: 13 },
      ],
      lanterns: [
        { x: 2075, y: 3750 },
      ],
      reedCount: 18,
      lilyCount: 12,
    },
    {
      id: 'gilded_reed_isle',
      lakeId: 'ruinmere_basin',
      name: 'Gilded Reed Isle',
      short: 'Reed Isle',
      x: 15020, y: 11990, rx: 205, ry: 140, shore: 38,
      peakLift: 7.0,
      shrine: { x: 15015, y: 11920, name: 'Gilded Reed Shrine', glow: '#ffd98a' },
      chest:  { x: 15055, y: 12055, name: 'Gilded Reed Reliquary', tier: 3 },
      trees:  [
        { key: 'props/tree-oak',  x: 14880, y: 11955, scale: 0.40, r: 16 },
        { key: 'props/tree-pine', x: 15155, y: 11950, scale: 0.36, r: 13 },
      ],
      lanterns: [
        { x: 14865, y: 11995 },
        { x: 15020, y: 12095 },
      ],
      reedCount: 22,
      lilyCount: 18,
    },
    {
      id: 'lantern_isle',
      lakeId: 'witchmere_lagoon',
      name: 'Sunken Lantern Isle',
      short: 'Lantern Isle',
      x: 2220, y: 10000, rx: 185, ry: 130, shore: 36,
      peakLift: 6.4,
      shrine: { x: 2205, y: 9940, name: 'Witchlight Water Shrine', glow: '#84ffd4' },
      chest:  { x: 2245, y: 10065, name: 'Sunken Lantern Chest', tier: 3 },
      trees:  [
        { key: 'props/tree-dead', x: 2095, y: 9975, scale: 0.38, r: 13 },
        { key: 'props/tree-oak',  x: 2330, y: 9945, scale: 0.38, r: 16 },
      ],
      lanterns: [
        { x: 2350, y: 10000 },
      ],
      reedCount: 24,
      lilyCount: 20,
    },
  ];

  // ---------------------------------------------------------------------------
  // 3. Island Crossings: Wooden Footbridges & Shallow Stone Fords
  //    Each crossing extends well into dry shore on BOTH ends so the player
  //    can never get snagged at a waterline transition.
  // ---------------------------------------------------------------------------
  const CROSSINGS = [
    // Silverwater SW shore (18110, 14775) -> Silverwater Treasure Isle (18775, 14375)
    {
      id: 'silverwater_bridge',
      kind: 'footbridge',
      lakeId: 'silverwater',
      name: 'Silverwater Isle Footbridge',
      x: 18442, y: 14575,
      angle: Math.atan2(14375 - 14775, 18775 - 18110),
      length: 790,
      width: 98,
    },
    // Silverwater East shore (19835, 14280) -> Silverwater Treasure Isle (19125, 14280)
    {
      id: 'silverwater_ford',
      kind: 'ford',
      lakeId: 'silverwater',
      name: 'Lighthouse Stepping Ford',
      x: 19480, y: 14280,
      angle: 0,
      length: 720,
      width: 112,
    },
    // Mirrorpine Tarn East shore (2650, 3750) -> Cairn Isle (2095, 3750)
    {
      id: 'mirrorpine_ford',
      kind: 'ford',
      lakeId: 'mirrorpine_tarn',
      name: 'Mirrorpine Stone Ford',
      x: 2372, y: 3750,
      angle: 0,
      length: 560,
      width: 110,
    },
    // Ruinmere West shore (14210, 11990) -> Gilded Reed Isle (14855, 11990)
    {
      id: 'ruinmere_bridge',
      kind: 'footbridge',
      lakeId: 'ruinmere_basin',
      name: 'Gilded Reed Footbridge',
      x: 14532, y: 11990,
      angle: 0,
      length: 650,
      width: 98,
    },
    // Ruinmere South shore (15020, 12520) -> Gilded Reed Isle (15020, 12100)
    {
      id: 'ruinmere_ford',
      kind: 'ford',
      lakeId: 'ruinmere_basin',
      name: 'Ruinmere Shallow Ford',
      x: 15020, y: 12310,
      angle: Math.PI / 2,
      length: 430,
      width: 108,
    },
    // Witchmere East shore (2910, 10000) -> Sunken Lantern Isle (2365, 10000)
    {
      id: 'witchmere_bridge',
      kind: 'footbridge',
      lakeId: 'witchmere_lagoon',
      name: 'Witchmere Plank Bridge',
      x: 2638, y: 10000,
      angle: 0,
      length: 550,
      width: 96,
    },
    // Mirrorpine Tarn West shore (1250, 3750) -> Cairn Isle west lip (1780, 3750).
    // Appended after every pre-#693 crossing so all earlier crossings keep
    // their array index and the ford builder's 9100 + i * 173 seeds stay stable.
    {
      id: 'mirrorpine_west_footbridge',
      kind: 'footbridge',
      lakeId: 'mirrorpine_tarn',
      name: 'Mirrorpine West Footbridge',
      x: 1515, y: 3750,
      angle: 0,
      length: 560,
      width: 96,
    },
    // Witchmere West shore (1500, 10060) -> Sunken Lantern Isle west lip
    // (2080, 10060). Appended last so every existing crossing keeps its array
    // index and the ford builder's 9100 + i * 173 seeds stay stable.
    {
      id: 'witchmere_west_ford',
      kind: 'ford',
      lakeId: 'witchmere_lagoon',
      name: 'Witchmere West Stone Ford',
      x: 1790, y: 10060,
      angle: 0,
      length: 610,
      width: 110,
    },
  ];

  // Exact stable count of the ORIGINAL first-six crossings that predate the
  // first late-skip crossing (Mirrorpine West Footbridge, #693). Vegetation
  // and boulder passes must keep using this named constant as their early-skip
  // set, so Mirrorpine AND every crossing appended after it (e.g. Witchmere
  // West Stone Ford) are only excluded after consuming the same size/rotation
  // RNG draws — never before — preserving the legacy shared generation stream.
  const LEGACY_EARLY_SKIP_COUNT = 6;

  // Precompute trig for crossings
  for (let i = 0; i < CROSSINGS.length; i++) {
    const c = CROSSINGS[i];
    c.cs = Math.cos(c.angle);
    c.sn = Math.sin(c.angle);
    c.halfL = c.length * 0.5;
    c.halfW = c.width * 0.5;
  }

  // ---------------------------------------------------------------------------
  // 4. Coastal Coves & Canoe Station Wooden Jetties
  //    Each jetty starts on dry bank and extends cleanly out over the water.
  //    angle points from shore toward open water.
  // ---------------------------------------------------------------------------
  const COVES = [
    {
      id: 'northbend_cove',
      name: 'Northbend Canoe Cove',
      water: 'river',
      x: 6160, y: 1920, angle: 0.08, length: 210, width: 74,
      boatOffset: { fwd: 78, side: 56, rot: 0.35 },
      reeds: 16, lilies: 8,
    },
    {
      id: 'stonebridge_cove',
      name: 'Stonebridge Canoe Cove',
      water: 'river',
      x: 5065, y: 5840, angle: 0.48, length: 195, width: 72,
      boatOffset: { fwd: 72, side: -54, rot: 0.85 },
      reeds: 14, lilies: 6,
    },
    {
      id: 'mirebank_cove',
      name: 'Mirebank Canoe Cove',
      water: 'river',
      x: 5690, y: 10180, angle: 0.14, length: 200, width: 74,
      boatOffset: { fwd: 74, side: 54, rot: 0.4 },
      reeds: 18, lilies: 12,
    },
    {
      id: 'southreach_cove',
      name: 'Southreach River Cove',
      water: 'river',
      x: 6505, y: 14650, angle: 0.16, length: 205, width: 74,
      boatOffset: { fwd: 76, side: -54, rot: 0.42 },
      reeds: 18, lilies: 12,
    },
    {
      id: 'silverwater_west_quay',
      name: 'Silverwater Canoe Quay',
      water: 'lake',
      x: 17845, y: 14320, angle: 0.0, length: 220, width: 76,
      boatOffset: { fwd: 86, side: 58, rot: 0.25 },
      reeds: 16, lilies: 10,
    },
    {
      id: 'silverwater_south_cove',
      name: 'Silverwater Emerald Cove',
      water: 'lake',
      x: 19555, y: 14705, angle: -2.35, length: 215, width: 74,
      boatOffset: { fwd: 82, side: 56, rot: -2.1 },
      reeds: 20, lilies: 14,
    },
    {
      id: 'mirrorpine_cove',
      name: 'Mirrorpine Canoe Cove',
      water: 'mirrorpine_tarn',
      x: 2495, y: 3485, angle: 2.52, length: 195, width: 72,
      boatOffset: { fwd: 74, side: -52, rot: 2.8 },
      reeds: 16, lilies: 10,
    },
    {
      id: 'ruinmere_cove',
      name: 'Ruinmere Canoe Quay',
      water: 'ruinmere_basin',
      x: 15640, y: 12235, angle: -2.62, length: 210, width: 74,
      boatOffset: { fwd: 80, side: 56, rot: -2.3 },
      reeds: 18, lilies: 14,
    },
  ];

  for (let i = 0; i < COVES.length; i++) {
    const cv = COVES[i];
    cv.cs = Math.cos(cv.angle);
    cv.sn = Math.sin(cv.angle);
    cv.halfL = cv.length * 0.5;
    cv.halfW = cv.width * 0.5;
    // Center of jetty sits half-length forward from shore anchor minus 36px overlap onto dry bank
    const shift = cv.halfL - 36;
    cv.cx = cv.x + cv.cs * shift;
    cv.cy = cv.y + cv.sn * shift;
  }

  // ---------------------------------------------------------------------------
  // 5. Extra Canoe Travel Stations (merged cleanly into RS.Mounts / js/mounts.js)
  // ---------------------------------------------------------------------------
  const EXTRA_CANOE_STATIONS = [
    { id: 'canoe_south',    name: 'Southreach Canoe Cove',   short: 'Southreach',  x: 6415,  y: 14650, color: '#78d8ff' },
    { id: 'canoe_tarn',     name: 'Mirrorpine Canoe Dock',   short: 'Mirrorpine',  x: 2580,  y: 3440,  color: '#78d8ff' },
    { id: 'canoe_ruinmere', name: 'Ruinmere Canoe Quay',     short: 'Ruinmere',    x: 15725, y: 12270, color: '#78d8ff' },
  ];

  // ---------------------------------------------------------------------------
  // 6. Curated Fishing Hotspots (guaranteed walkable shoreline & island spots)
  // ---------------------------------------------------------------------------
  const FISHING_HOTSPOTS = [
    // Silverwater Treasure Isle & Emerald Cove
    { x: 18825, y: 14215, name: 'Silverwater Isle Shoal' },
    { x: 19065, y: 14355, name: 'Silverwater Deep Pool' },
    { x: 19480, y: 14790, name: 'Emerald Cove Jetty Shoal' },
    { x: 17790, y: 14435, name: 'Silverwater Quay Shoal' },
    // Mirrorpine Tarn & Cairn Isle
    { x: 1885,  y: 3825,  name: 'Cairn Isle Trout Pool' },
    { x: 2595,  y: 3560,  name: 'Mirrorpine Dock Shoal' },
    { x: 1950,  y: 3295,  name: 'Mirrorpine North Bank' },
    { x: 1410,  y: 3980,  name: 'Mirrorpine Pine Cove' },
    // Ruinmere Basin & Gilded Reed Isle
    { x: 14920, y: 12050, name: 'Gilded Reed Shoal' },
    { x: 15125, y: 12035, name: 'Ruinmere Lotus Pool' },
    { x: 15760, y: 12120, name: 'Ruinmere Quay Shoal' },
    { x: 14310, y: 12215, name: 'Ruinmere West Bank' },
    // Witchmere Lagoon & Lantern Isle
    { x: 2155,  y: 10060, name: 'Lantern Isle Deep Pool' },
    { x: 2860,  y: 9835,  name: 'Witchmere Reed Bank' },
    { x: 1640,  y: 10250, name: 'Witchmere Foggy Cove' },
    // Whispering River Bends & Canoe Coves
    { x: 6055,  y: 1985,  name: 'Northbend River Shoal' },
    { x: 5000,  y: 5910,  name: 'Stonebridge Bend Shoal' },
    { x: 5625,  y: 10290, name: 'Mirebank Confluence Shoal' },
    { x: 6395,  y: 14720, name: 'Southreach River Shoal' },
  ];

  // ---------------------------------------------------------------------------
  // 7. Spur Trails connecting new lakes, islands, coves & canoe landings to roads
  // ---------------------------------------------------------------------------
  const EXTRA_TRAILS = [
    // Mirrorpine Tarn east ford & canoe dock -> Lumber Village / Wizard Tower road
    [[2635, 3750], [2850, 3820], [3080, 3960]],
    [[2580, 3440], [2780, 3540], [2980, 3720], [3080, 3960]],
    // Ruinmere Basin south ford & canoe quay -> Mirefen road
    [[15020, 12505], [15020, 13150], [14860, 13800], [14720, 14360]],
    [[15725, 12270], [15860, 12950], [15780, 13850], [15600, 14800]],
    // Ruinmere west footbridge -> South lane
    [[14225, 11990], [13450, 12120], [12550, 12450], [11650, 12650], [10850, 12450]],
    // Witchmere Lagoon east footbridge -> Mirebog Watchpost
    [[2895, 10000], [3420, 10320], [3980, 10850], [4550, 11500]],
    // Silverwater SW footbridge -> south shore trail
    [[18130, 14765], [18150, 15020], [18280, 15180]],
    // Silverwater East ford -> Lighthouse & Duskwood shore trail
    [[19820, 14280], [19940, 14410], [20240, 14680], [20700, 14700]],
    // Silverwater Emerald Cove -> south shore trail
    [[19555, 14705], [19660, 14950], [19800, 15180]],
    // Silverwater Canoe Quay -> south shore trail
    [[17720, 14320], [17480, 14680], [17300, 15050]],
    // Northbend Canoe Cove -> Oldwood road
    [[5960, 1920], [5420, 1980], [4820, 2120], [4200, 2320]],
    // Southreach Canoe Cove -> SW Mirebog trail
    [[6415, 14650], [6250, 14050], [6000, 13350]],
  ];

  // ---------------------------------------------------------------------------
  // 8. Discoverable Waterway POIs (for js/discovery.js)
  // ---------------------------------------------------------------------------
  const WATER_POIS = [
    { id: 'ww_silverwater_isle', name: 'Silverwater Treasure Isle', short: 'Treasure Isle', x: 18940, y: 14280, r: 280, color: '#78e6ff' },
    { id: 'ww_mirrorpine_tarn',  name: 'Mirrorpine Tarn',           short: 'Mirrorpine',    x: 1950,  y: 3750,  r: 560, color: '#6fd8f5' },
    { id: 'ww_ruinmere_basin',   name: 'Ruinmere Basin',            short: 'Ruinmere',      x: 15000, y: 12000, r: 620, color: '#75e0f0' },
    { id: 'ww_witchmere_lagoon', name: 'Witchmere Lagoon',          short: 'Witchmere',     x: 2200,  y: 10000, r: 560, color: '#6cd9c5' },
    { id: 'ww_southreach_cove',  name: 'Southreach River Cove',     short: 'Southreach',    x: 6460,  y: 14650, r: 260, color: '#78d8ff' },
  ];

  // ---------------------------------------------------------------------------
  // 9. Geometry & Collision Helpers
  // ---------------------------------------------------------------------------
  function inEllipse(x, y, cx, cy, rx, ry) {
    if (rx <= 0 || ry <= 0) return false;
    const nx = (x - cx) / rx, ny = (y - cy) / ry;
    return nx * nx + ny * ny <= 1;
  }

  function onIsland(x, y, margin) {
    const m = margin || 0;
    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      if (inEllipse(x, y, isl.x, isl.y, isl.rx - m * 0.45, isl.ry - m * 0.45)) return true;
    }
    return false;
  }

  // `upTo` optionally limits iteration to the first `upTo` entries; used by
  // the vegetation/boulder passes with LEGACY_EARLY_SKIP_COUNT so a newly
  // appended crossing cannot change the legacy skip pattern of older crossings.
  function onCrossing(x, y, r, upTo) {
    const rr = r || 0;
    const count = upTo === undefined ? CROSSINGS.length : upTo;
    for (let i = 0; i < count; i++) {
      const c = CROSSINGS[i];
      const dx = x - c.x, dy = y - c.y;
      const lx = dx * c.cs + dy * c.sn;
      const ly = -dx * c.sn + dy * c.cs;
      if (Math.abs(lx) <= c.halfL + 10 && Math.abs(ly) <= Math.max(12, c.halfW - rr * 0.35)) {
        return true;
      }
    }
    return false;
  }

  function onJetty(x, y, r) {
    const rr = r || 0;
    for (let i = 0; i < COVES.length; i++) {
      const cv = COVES[i];
      const dx = x - cv.cx, dy = y - cv.cy;
      const lx = dx * cv.cs + dy * cv.sn;
      const ly = -dx * cv.sn + dy * cv.cs;
      if (Math.abs(lx) <= cv.halfL + 8 && Math.abs(ly) <= Math.max(10, cv.halfW - rr * 0.35)) {
        return true;
      }
    }
    return false;
  }

  function onWalkableWaterFeature(x, y, r) {
    return onIsland(x, y, r) || onCrossing(x, y, r) || onJetty(x, y, r);
  }

  function extraLakeNear(x, y, margin) {
    const m = margin || 0;
    for (let i = 0; i < LAKES.length; i++) {
      const lk = LAKES[i];
      if (inEllipse(x, y, lk.x, lk.y, lk.rx + m, lk.ry + m)) return true;
    }
    return false;
  }

  function extraLakeShoreNear(x, y, margin) {
    const m = margin || 0;
    for (let i = 0; i < LAKES.length; i++) {
      const lk = LAKES[i];
      const s = (lk.shore || 105) + m;
      if (inEllipse(x, y, lk.x, lk.y, lk.rx + s, lk.ry + s)) return true;
    }
    return false;
  }

  function isBlockedWater(x, y, r) {
    if (!extraLakeNear(x, y, r || 0)) return false;
    return !onWalkableWaterFeature(x, y, r || 0);
  }

  function lakeExempt(x, y, r) {
    return onWalkableWaterFeature(x, y, r || 0);
  }

  function riverExempt(x, y, r) {
    return onJetty(x, y, r || 0);
  }

  function ellipseDist(x, y, cx, cy, rx, ry) {
    const nx = (x - cx) / rx, ny = (y - cy) / ry;
    const n = Math.sqrt(nx * nx + ny * ny);
    const minR = Math.min(rx, ry);
    return (n - 1) * minR;
  }

  // ---------------------------------------------------------------------------
  // 10. 3D Terrain Height Adjustment (called inside scene3d.js meshHeightRaw)
  // ---------------------------------------------------------------------------
  function adjustTerrainHeight(x, y, h, waterY, smoothstep, clamp) {
    const bedY = waterY - 12.6;
    const shelfY = waterY - 1.4;

    // 1) Carve the 3 new scenic lake basins with sculpted shore rims
    for (let i = 0; i < LAKES.length; i++) {
      const lk = LAKES[i];
      const pad = lk.shore + 90;
      if (x < lk.x - lk.rx - pad || x > lk.x + lk.rx + pad ||
          y < lk.y - lk.ry - pad || y > lk.y + lk.ry + pad) continue;
      const d = ellipseDist(x, y, lk.x, lk.y, lk.rx, lk.ry);
      const shore = lk.shore || 105;
      const rimW = 46;
      const crest = Math.max(h, waterY + 2.2);
      if (d <= -80) {
        h = bedY;
      } else if (d <= 0) {
        const t = smoothstep((d + 80) / 80);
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

    // 2) Raise all 4 Treasure Islands smoothly above waterY so the water shader
    //    clips cleanly around every island beach!
    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      const pad = isl.shore + 80;
      if (x < isl.x - isl.rx - pad || x > isl.x + isl.rx + pad ||
          y < isl.y - isl.ry - pad || y > isl.y + isl.ry + pad) continue;
      const nx = (x - isl.x) / isl.rx, ny = (y - isl.y) / isl.ry;
      const n = Math.sqrt(nx * nx + ny * ny);
      if (n < 1.38) {
        const crown = waterY + (isl.peakLift || 6.8);
        let ih;
        if (n <= 0.62) {
          ih = crown;
        } else if (n <= 1.0) {
          const t = smoothstep((n - 0.62) / 0.38);
          ih = crown + (waterY + 1.6 - crown) * t;
        } else {
          const t = smoothstep((n - 1.0) / 0.38);
          ih = (waterY + 1.6) + (bedY - (waterY + 1.6)) * t;
        }
        if (ih > h) h = ih;
      }
    }

    // 3) Raise shallow stone ford channels to ankle-deep water (waterY - 0.55)
    //    so stepping stones sit crisply above sparkling shallow water.
    for (let i = 0; i < CROSSINGS.length; i++) {
      const c = CROSSINGS[i];
      if (c.kind !== 'ford') continue;
      const dx = x - c.x, dy = y - c.y;
      if (dx * dx + dy * dy > (c.halfL + 120) * (c.halfL + 120)) continue;
      const lx = dx * c.cs + dy * c.sn;
      const ly = -dx * c.sn + dy * c.cs;
      const ax = Math.abs(lx), ay = Math.abs(ly);
      if (ax <= c.halfL + 28 && ay <= c.halfW + 46) {
        const fordY = waterY - 0.55;
        const wy = ay <= c.halfW ? 1 : (1 - smoothstep((ay - c.halfW) / 46));
        const wx = ax <= c.halfL ? 1 : (1 - smoothstep((ax - c.halfL) / 28));
        const w = wx * wy;
        const target = h + (fordY - h) * w;
        if (target > h) h = target;
      }
    }

    return h;
  }

  // ---------------------------------------------------------------------------
  // 11. Living 3D Water Mesh Vertices for the 3 New Lakes (buildWaterMesh hook)
  // ---------------------------------------------------------------------------
  function buildWaterVertices(pushW, linHex, waterY, tau) {
    const segs = 54;
    const rings = [0, 0.14, 0.30, 0.48, 0.66, 0.82, 0.94, 1.02, 1.10];
    const foamW = [0, 0, 0.02, 0.06, 0.18, 0.42, 0.72, 0.94, 0.86];
    for (let li = 0; li < LAKES.length; li++) {
      const lk = LAKES[li];
      const ringCols = lk.palette.map(linHex);
      for (let r = 0; r < rings.length - 1; r++) {
        const r0 = rings[r], r1 = rings[r + 1];
        const col = ringCols[Math.min(r, ringCols.length - 1)];
        const f0 = foamW[r], f1 = foamW[r + 1];
        for (let s2 = 0; s2 < segs; s2++) {
          const a0 = (s2 / segs) * tau, a1 = ((s2 + 1) / segs) * tau;
          const x0 = lk.x + Math.cos(a0) * lk.rx * r0, y0 = lk.y + Math.sin(a0) * lk.ry * r0;
          const x1 = lk.x + Math.cos(a0) * lk.rx * r1, y1 = lk.y + Math.sin(a0) * lk.ry * r1;
          const x2 = lk.x + Math.cos(a1) * lk.rx * r0, y2 = lk.y + Math.sin(a1) * lk.ry * r0;
          const x3 = lk.x + Math.cos(a1) * lk.rx * r1, y3 = lk.y + Math.sin(a1) * lk.ry * r1;
          pushW(x0, waterY, y0, col, 0.85, f0, waterY);
          pushW(x2, waterY, y2, col, 0.85, f0, waterY);
          pushW(x1, waterY, y1, col, 0.85, f1, waterY);
          pushW(x1, waterY, y1, col, 0.85, f1, waterY);
          pushW(x2, waterY, y2, col, 0.85, f0, waterY);
          pushW(x3, waterY, y3, col, 0.85, f1, waterY);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 12. 3D Structures: Island Footbridges, Shallow Stone Fords, Wooden Jetties,
  //     Swaying Shoreline Reeds & Floating Lily Pads with Lotus Blossoms
  // ---------------------------------------------------------------------------
  function build3D(world, scene3d, THREE, helpers) {
    if (!world || world.isDungeon || !scene3d || !scene3d.worldGroup || !THREE) return;
    const WATER_Y = (helpers && typeof helpers.WATER_Y === 'number') ? helpers.WATER_Y : -6;
    const group = new THREE.Group();
    group.name = 'world_waterways_3d';

    const matPlank = new THREE.MeshStandardMaterial({ color: 0x9b6e42, roughness: 0.88, metalness: 0.04 });
    const matDarkWood = new THREE.MeshStandardMaterial({ color: 0x614127, roughness: 0.92, metalness: 0.04 });
    const matStone = new THREE.MeshStandardMaterial({ color: 0x8e938a, roughness: 0.90, metalness: 0.05 });
    const matMossStone = new THREE.MeshStandardMaterial({ color: 0x6e8268, roughness: 0.92, metalness: 0.04 });
    const matLantern = new THREE.MeshStandardMaterial({
      color: 0xffd27a, emissive: 0xffa630, emissiveIntensity: 1.35, roughness: 0.3,
    });
    const matIron = new THREE.MeshStandardMaterial({ color: 0x3b3f46, roughness: 0.65, metalness: 0.5 });

    function addLanternPost(parent, lx, ly, lz) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(5.5, 34, 5.5), matDarkWood);
      post.position.set(lx, ly + 17, lz);
      post.castShadow = true;
      parent.add(post);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(10, 3, 3.5), matIron);
      arm.position.set(lx, ly + 33, lz - (lz > 0 ? 4 : -4));
      parent.add(arm);
      const globe = new THREE.Mesh(new THREE.OctahedronGeometry(4.4, 0), matLantern);
      globe.position.set(lx, ly + 29, lz - (lz > 0 ? 7 : -7));
      parent.add(globe);
    }

    // A. Wooden Island Footbridges & Shallow Stone Fords
    for (let i = 0; i < CROSSINGS.length; i++) {
      const c = CROSSINGS[i];
      const holder = new THREE.Group();
      holder.position.set(c.x, 0, c.y);
      holder.rotation.y = -c.angle;

      if (c.kind === 'footbridge') {
        const deckY = WATER_Y + 6.4;
        const plankW = 14;
        const plankGap = 16.5;
        const count = Math.max(4, Math.floor(c.length / plankGap));
        const startX = -c.halfL + plankGap * 0.5;

        for (let s = -1; s <= 1; s += 2) {
          const beam = new THREE.Mesh(new THREE.BoxGeometry(c.length, 5.5, 8), matDarkWood);
          beam.position.set(0, deckY - 3.8, s * (c.halfW - 14));
          beam.castShadow = true;
          beam.receiveShadow = true;
          holder.add(beam);
        }

        const plankGeo = new THREE.BoxGeometry(plankW, 3.6, c.width - 8);
        for (let p = 0; p < count; p++) {
          const px = startX + p * plankGap;
          const arch = Math.sin((p / Math.max(1, count - 1)) * Math.PI) * 3.2;
          const plank = new THREE.Mesh(plankGeo, matPlank);
          plank.position.set(px, deckY + arch, 0);
          plank.receiveShadow = true;
          plank.castShadow = true;
          holder.add(plank);
        }

        const postSpacing = 96;
        const postN = Math.max(3, Math.floor(c.length / postSpacing) + 1);
        for (let p = 0; p < postN; p++) {
          const u = p / Math.max(1, postN - 1);
          const px = -c.halfL + u * c.length;
          const arch = Math.sin(u * Math.PI) * 3.2;
          for (let s = -1; s <= 1; s += 2) {
            const pz = s * (c.halfW - 6);
            const pile = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.0, 42, 6), matDarkWood);
            pile.position.set(px, deckY + arch - 8, pz);
            pile.castShadow = true;
            holder.add(pile);
            const railPost = new THREE.Mesh(new THREE.BoxGeometry(5.5, 22, 5.5), matDarkWood);
            railPost.position.set(px, deckY + arch + 11, pz);
            railPost.castShadow = true;
            holder.add(railPost);
          }
          if (p === 0 || p === postN - 1 || p === Math.floor(postN / 2)) {
            addLanternPost(holder, px, deckY + arch, c.halfW - 6);
          }
        }
        for (let s = -1; s <= 1; s += 2) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(c.length, 3.6, 4.2), matPlank);
          rail.position.set(0, deckY + 21.5, s * (c.halfW - 6));
          rail.castShadow = true;
          holder.add(rail);
        }
      } else {
        // Shallow Stone Ford: flat mossy river stepping stones & guide cairns
        const rng = U.mulberry32(9100 + i * 173);
        const stoneStep = 34;
        const rows = Math.max(4, Math.floor(c.length / stoneStep));
        for (let r = 0; r < rows; r++) {
          const u = (r + 0.5) / rows;
          const lx = -c.halfL + u * c.length;
          const slabs = (r % 2 === 0) ? 3 : 2;
          for (let k = 0; k < slabs; k++) {
            const lane = slabs === 3 ? (k - 1) * 30 : (k - 0.5) * 38;
            const jx = (rng() - 0.5) * 8;
            const jz = (rng() - 0.5) * 8;
            const rad = 14 + rng() * 7;
            const slab = new THREE.Mesh(
              new THREE.CylinderGeometry(rad, rad * 1.12, 4.2, 7),
              (k + r) % 3 === 0 ? matMossStone : matStone
            );
            slab.position.set(lx + jx, WATER_Y + 0.9 + (rng() - 0.5) * 0.4, lane + jz);
            slab.rotation.y = rng() * TAU;
            slab.receiveShadow = true;
            holder.add(slab);
          }
        }
        for (let end = -1; end <= 1; end += 2) {
          const ex = end * (c.halfL - 18);
          for (let s = -1; s <= 1; s += 2) {
            const ez = s * (c.halfW + 6);
            const base = new THREE.Mesh(new THREE.DodecahedronGeometry(11, 0), matStone);
            base.position.set(ex, WATER_Y + 5, ez);
            base.scale.set(1.2, 0.85, 1.1);
            base.castShadow = true;
            holder.add(base);
            const mid = new THREE.Mesh(new THREE.DodecahedronGeometry(7.5, 0), matMossStone);
            mid.position.set(ex, WATER_Y + 13, ez);
            holder.add(mid);
          }
          addLanternPost(holder, ex, WATER_Y + 2, c.halfW + 10);
        }
      }
      group.add(holder);
    }

    // B. Coastal & Canoe Wooden Jetties
    for (let i = 0; i < COVES.length; i++) {
      const cv = COVES[i];
      const holder = new THREE.Group();
      holder.position.set(cv.cx, 0, cv.cy);
      holder.rotation.y = -cv.angle;

      const deckY = WATER_Y + 5.6;
      const plankGap = 15;
      const count = Math.max(4, Math.floor(cv.length / plankGap));
      const startX = -cv.halfL + plankGap * 0.5;
      const plankGeo = new THREE.BoxGeometry(12.5, 3.2, cv.width - 6);

      for (let s = -1; s <= 1; s += 2) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(cv.length, 4.8, 7), matDarkWood);
        beam.position.set(0, deckY - 3.4, s * (cv.halfW - 11));
        beam.castShadow = true;
        holder.add(beam);
      }
      for (let p = 0; p < count; p++) {
        const plank = new THREE.Mesh(plankGeo, matPlank);
        plank.position.set(startX + p * plankGap, deckY, 0);
        plank.receiveShadow = true;
        plank.castShadow = true;
        holder.add(plank);
      }
      const pileXs = [-cv.halfL + 16, 0, cv.halfL - 12];
      for (let p = 0; p < pileXs.length; p++) {
        for (let s = -1; s <= 1; s += 2) {
          const pile = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.8, 36, 6), matDarkWood);
          pile.position.set(pileXs[p], deckY - 6, s * (cv.halfW - 4));
          pile.castShadow = true;
          holder.add(pile);
        }
      }
      addLanternPost(holder, cv.halfL - 14, deckY, cv.halfW - 5);
      group.add(holder);
    }

    // C. Instanced Shoreline Reeds & Cattails + Floating Lily Pads & Lotuses
    const reedPts = [];
    const lilyPts = [];
    const rngVeg = U.mulberry32(7331);

    function addRingVeg(cx, cy, rx, ry, reedN, lilyN, isIsland) {
      for (let i = 0; i < reedN; i++) {
        const a = (i / Math.max(1, reedN)) * TAU + (rngVeg() - 0.5) * 0.25;
        const f = isIsland ? (1.02 + rngVeg() * 0.14) : (0.95 + rngVeg() * 0.13);
        const px = cx + Math.cos(a) * rx * f;
        const py = cy + Math.sin(a) * ry * f;
        // Preserve the legacy fixed-seed vegetation draws: reeds that older
        // crossings or jetties already covered consumed only the angle + radius
        // draws, so keep that exact pattern for them (the limit excludes the
        // newest appended crossing).
        if (onCrossing(px, py, 28, LEGACY_EARLY_SKIP_COUNT) || onJetty(px, py, 24)) continue;
        const reedS = 0.78 + rngVeg() * 0.58;
        const reedR = rngVeg() * TAU;
        if (onCrossing(px, py, 28) || onJetty(px, py, 24)) continue;
        reedPts.push({ x: px, y: py, s: reedS, r: reedR });
      }
      for (let i = 0; i < lilyN; i++) {
        const a = (i / Math.max(1, lilyN)) * TAU + (rngVeg() - 0.5) * 0.35;
        const f = isIsland ? (1.16 + rngVeg() * 0.34) : (0.76 + rngVeg() * 0.17);
        const px = cx + Math.cos(a) * rx * f;
        const py = cy + Math.sin(a) * ry * f;
        // Same legacy draw preservation as the reed ring above: lilies covered
        // by older crossings/jetties consumed only angle + radius; the newest
        // crossing keeps the full three-draw pattern even when it now covers them.
        if (onIsland(px, py, -16) || onCrossing(px, py, 20, LEGACY_EARLY_SKIP_COUNT) || onJetty(px, py, 16)) continue;
        const lilyS = 0.8 + rngVeg() * 0.65;
        const lilyR = rngVeg() * TAU;
        const lilyFlower = rngVeg() < 0.34;
        if (onIsland(px, py, -16) || onCrossing(px, py, 20) || onJetty(px, py, 16)) continue;
        lilyPts.push({ x: px, y: py, s: lilyS, r: lilyR, flower: lilyFlower });
      }
    }

    for (let i = 0; i < LAKES.length; i++) {
      const lk = LAKES[i];
      addRingVeg(lk.x, lk.y, lk.rx, lk.ry, lk.reedCount || 44, lk.lilyDensity || 20, false);
    }
    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      addRingVeg(isl.x, isl.y, isl.rx, isl.ry, isl.reedCount || 20, isl.lilyCount || 14, true);
    }
    if (RS.LAKE) {
      addRingVeg(RS.LAKE.x, RS.LAKE.y, RS.LAKE.rx, RS.LAKE.ry, 56, 26, false);
    }
    for (let i = 0; i < COVES.length; i++) {
      const cv = COVES[i];
      for (let k = 0; k < (cv.reeds || 14); k++) {
        const side = (k % 2 === 0 ? 1 : -1) * (cv.halfW + 18 + rngVeg() * 88);
        const fwd = (rngVeg() - 0.35) * cv.length * 1.1;
        const px = cv.cx + cv.cs * fwd - cv.sn * side;
        const py = cv.cy + cv.sn * fwd + cv.cs * side;
        // Legacy draw preservation (see addRingVeg): only the newest crossing
        // may skip after its size draws, never before.
        if (onCrossing(px, py, 20, LEGACY_EARLY_SKIP_COUNT) || onJetty(px, py, 18)) continue;
        const creedS = 0.75 + rngVeg() * 0.55;
        const creedR = rngVeg() * TAU;
        if (onCrossing(px, py, 20) || onJetty(px, py, 18)) continue;
        reedPts.push({ x: px, y: py, s: creedS, r: creedR });
      }
      for (let k = 0; k < (cv.lilies || 10); k++) {
        const side = (k % 2 === 0 ? 1 : -1) * (cv.halfW + 24 + rngVeg() * 110);
        const fwd = (0.1 + rngVeg() * 0.95) * cv.length;
        const px = cv.x + cv.cs * fwd - cv.sn * side;
        const py = cv.y + cv.sn * fwd + cv.cs * side;
        if (onJetty(px, py, 16)) continue;
        lilyPts.push({ x: px, y: py, s: 0.75 + rngVeg() * 0.65, r: rngVeg() * TAU, flower: rngVeg() < 0.38 });
      }
    }

    const dummy = new THREE.Object3D();

    if (reedPts.length) {
      const matReed = new THREE.MeshStandardMaterial({ color: 0x4f7d3a, roughness: 0.88, side: THREE.DoubleSide });
      const matCattail = new THREE.MeshStandardMaterial({ color: 0x5c361e, roughness: 0.92 });
      const stalkGeo = new THREE.CylinderGeometry(0.9, 1.5, 28, 4);
      const headGeo = new THREE.CylinderGeometry(2.1, 2.1, 8.5, 5);
      const stalkMesh = new THREE.InstancedMesh(stalkGeo, matReed, reedPts.length * 3);
      const headMesh = new THREE.InstancedMesh(headGeo, matCattail, reedPts.length);
      let si = 0;
      for (let i = 0; i < reedPts.length; i++) {
        const p = reedPts[i];
        const baseY = WATER_Y + 0.2;
        for (let b = 0; b < 3; b++) {
          const ang = p.r + b * 2.09;
          const off = 3.5 * p.s;
          dummy.position.set(p.x + Math.cos(ang) * off, baseY + 11 * p.s, p.y + Math.sin(ang) * off);
          dummy.rotation.set((b - 1) * 0.14, ang, (b === 1 ? 0.16 : -0.12));
          dummy.scale.set(p.s, p.s * (0.85 + b * 0.12), p.s);
          dummy.updateMatrix();
          stalkMesh.setMatrixAt(si++, dummy.matrix);
        }
        dummy.position.set(p.x, baseY + 23 * p.s, p.y);
        dummy.rotation.set(0.08, p.r, -0.06);
        dummy.scale.set(p.s, p.s, p.s);
        dummy.updateMatrix();
        headMesh.setMatrixAt(i, dummy.matrix);
      }
      stalkMesh.instanceMatrix.needsUpdate = true;
      headMesh.instanceMatrix.needsUpdate = true;
      group.add(stalkMesh);
      group.add(headMesh);
    }

    if (lilyPts.length) {
      const matPad = new THREE.MeshStandardMaterial({ color: 0x3b8444, roughness: 0.72, metalness: 0.04 });
      const matLotus = new THREE.MeshStandardMaterial({
        color: 0xffd6e6, emissive: 0xff9ec2, emissiveIntensity: 0.22, roughness: 0.45,
      });
      const padGeo = new THREE.CylinderGeometry(8.5, 8.5, 0.8, 9, 1, false, 0, TAU * 0.9);
      const lotusGeo = new THREE.ConeGeometry(3.4, 3.6, 6);
      const padMesh = new THREE.InstancedMesh(padGeo, matPad, lilyPts.length);
      let flowerCount = 0;
      for (let i = 0; i < lilyPts.length; i++) if (lilyPts[i].flower) flowerCount++;
      const lotusMesh = flowerCount ? new THREE.InstancedMesh(lotusGeo, matLotus, flowerCount) : null;
      let fi = 0;
      for (let i = 0; i < lilyPts.length; i++) {
        const p = lilyPts[i];
        dummy.position.set(p.x, WATER_Y + 0.35, p.y);
        dummy.rotation.set(0, p.r, 0);
        dummy.scale.set(p.s, 1, p.s);
        dummy.updateMatrix();
        padMesh.setMatrixAt(i, dummy.matrix);
        if (lotusMesh && p.flower) {
          dummy.position.set(p.x, WATER_Y + 2.1, p.y);
          dummy.rotation.set(Math.PI, p.r, 0);
          dummy.scale.set(p.s * 0.9, p.s * 0.9, p.s * 0.9);
          dummy.updateMatrix();
          lotusMesh.setMatrixAt(fi++, dummy.matrix);
        }
      }
      padMesh.instanceMatrix.needsUpdate = true;
      group.add(padMesh);
      if (lotusMesh) {
        lotusMesh.instanceMatrix.needsUpdate = true;
        group.add(lotusMesh);
      }
    }

    scene3d.worldGroup.add(group);
    if (scene3d._worldMeshes) scene3d._worldMeshes.push(group);
  }

  // ---------------------------------------------------------------------------
  // 13. World Props, Island Shrines & Cove Landings (called from world.js)
  // ---------------------------------------------------------------------------
  function build(world, seed) {
    if (!world || world.isDungeon) return;
    const rng = U.mulberry32((seed || 1337) ^ 0x57415452);

    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      if (isl.shrine) {
        const sh = isl.shrine;
        world._addProp('props/shrine', sh.x, sh.y, 0.72, {
          shadow: { rx: 105, ry: 18, ox: 3, oy: 6, alpha: 0.3 },
        });
        world._addCollider({ x: sh.x, y: sh.y - 54, w: 150, h: 28, br: 78 });
        if (world._addFire) {
          world._addFire('props/brazier', sh.x, sh.y + 8, 0.42, 'brazier', 1, {
            fireOnly: true, fireH: 92, glowMul: 2.0, r: 18,
          });
        }
        if (world.landmarkFx) {
          world.landmarkFx.push({ type: 'shrine', x: sh.x, y: sh.y, color: sh.glow || '#7ef0ff', name: sh.name });
        }
      }
      if (isl.trees) {
        for (let t = 0; t < isl.trees.length; t++) {
          const tr = isl.trees[t];
          if (world._addTree) {
            world._addTree(tr.key, tr.x, tr.y, tr.scale || 0.38, tr.r || 14, rng() < 0.5);
          }
        }
      }
      for (let r = 0; r < 6; r++) {
        const ang = (r / 6) * TAU + rng() * 0.4;
        const rx = isl.x + Math.cos(ang) * isl.rx * 0.88;
        const ry = isl.y + Math.sin(ang) * isl.ry * 0.88;
        // Rocks overlapping an older crossing have always consumed only the
        // single angle draw; keep that exact pattern (the limit excludes the
        // newest appended crossing) so the shared generation stream never shifts.
        if (onCrossing(rx, ry, 55, LEGACY_EARLY_SKIP_COUNT)) continue;
        // A rock clear of older crossings always consumes all three draws, even
        // when the newest footbridge deck now covers the spot: the boulder is
        // dropped visually, but its original RNG consumption is preserved.
        const boulderScale = 0.32 + rng() * 0.14;
        const boulderRot = rng() * TAU;
        if (onCrossing(rx, ry, 55)) continue;
        world._addProp('props/rocks-mossy-boulders', rx, ry, boulderScale, { rot: boulderRot });
      }
    }

    for (let i = 0; i < COVES.length; i++) {
      const cv = COVES[i];
      if (cv.boatOffset) {
        const bo = cv.boatOffset;
        const bx = cv.cx + cv.cs * bo.fwd - cv.sn * bo.side;
        const by = cv.cy + cv.sn * bo.fwd + cv.cs * bo.side;
        world._addProp('props/docked-boat', bx, by, 0.88, { rot: bo.rot || cv.angle });
      }
      const fx = cv.x - cv.cs * 58 - cv.sn * (cv.halfW + 38);
      const fy = cv.y - cv.sn * 58 + cv.cs * (cv.halfW + 38);
      if (world._addFire && !world.isBlocked(fx, fy, 24)) {
        world._addFire('props/brazier', fx, fy, 0.34, 'brazier');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 14. 2D Minimap & World Atlas Map Water Painting (world.js & discovery.js)
  // ---------------------------------------------------------------------------
  function drawMapWater(c, px, tau) {
    for (let i = 0; i < LAKES.length; i++) {
      const lk = LAKES[i];
      c.save();
      const shore = lk.shore || 105;
      const lx = lk.x, ly = lk.y;
      const lrx = lk.rx * 1.12, lry = lk.ry * 1.12;
      c.fillStyle = 'rgba(30,20,8,0.22)';
      c.beginPath(); c.ellipse(lx + px(0.2), ly + px(0.24), lrx + shore, lry + shore, 0, 0, tau); c.fill();
      c.fillStyle = lk.mapRim || 'rgba(218, 200, 156, 0.94)';
      c.beginPath(); c.ellipse(lx, ly, lrx + shore, lry + shore, 0, 0, tau); c.fill();
      const rg = c.createRadialGradient(lx - lrx * 0.28, ly - lry * 0.28, 1, lx, ly, lrx * 1.4);
      rg.addColorStop(0, lk.palette[6] || '#8fd9e8');
      rg.addColorStop(0.4, lk.palette[3] || '#4aa6cc');
      rg.addColorStop(0.8, lk.palette[1] || '#2c6f99');
      rg.addColorStop(1, lk.palette[0] || '#1a4468');
      c.fillStyle = rg;
      c.beginPath(); c.ellipse(lx, ly, lrx, lry, 0, 0, tau); c.fill();
      c.strokeStyle = 'rgba(16,40,62,0.58)';
      c.lineWidth = px(0.55);
      c.beginPath(); c.ellipse(lx, ly, lrx, lry, 0, 0, tau); c.stroke();
      c.restore();
    }

    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      c.save();
      c.fillStyle = '#d9c492';
      c.beginPath(); c.ellipse(isl.x, isl.y, isl.rx + 26, isl.ry + 26, 0, 0, tau); c.fill();
      c.fillStyle = '#5c8c4a';
      c.beginPath(); c.ellipse(isl.x, isl.y, isl.rx, isl.ry, 0, 0, tau); c.fill();
      c.strokeStyle = 'rgba(32,58,28,0.65)';
      c.lineWidth = px(0.45);
      c.beginPath(); c.ellipse(isl.x, isl.y, isl.rx, isl.ry, 0, 0, tau); c.stroke();
      c.restore();
    }

    for (let i = 0; i < CROSSINGS.length; i++) {
      const cr = CROSSINGS[i];
      c.save();
      c.translate(cr.x, cr.y);
      c.rotate(cr.angle);
      if (cr.kind === 'footbridge') {
        c.fillStyle = '#9c6f3e';
        c.fillRect(-cr.halfL, -cr.halfW * 0.55, cr.length, cr.width * 0.55);
        c.strokeStyle = '#4e3319';
        c.lineWidth = px(0.35);
        c.strokeRect(-cr.halfL, -cr.halfW * 0.55, cr.length, cr.width * 0.55);
      } else {
        c.fillStyle = '#d8d3be';
        const steps = 7;
        for (let k = 0; k < steps; k++) {
          const sx = -cr.halfL * 0.82 + (k / (steps - 1)) * cr.length * 0.82;
          c.beginPath();
          c.ellipse(sx, 0, cr.length * 0.055, cr.width * 0.34, 0, 0, tau);
          c.fill();
        }
      }
      c.restore();
    }

    for (let i = 0; i < COVES.length; i++) {
      const cv = COVES[i];
      c.save();
      c.translate(cv.cx, cv.cy);
      c.rotate(cv.angle);
      c.fillStyle = '#a67644';
      c.fillRect(-cv.halfL, -cv.halfW * 0.45, cv.length, cv.width * 0.45);
      c.restore();
    }
  }

  function draw2DGround(ctx, sx, sy, ex, ey) {
    for (let i = 0; i < LAKES.length; i++) {
      const lk = LAKES[i];
      const rxs = lk.rx + lk.shore, rys = lk.ry + lk.shore;
      if (lk.x + rxs < sx || lk.x - rxs > ex || lk.y + rys < sy || lk.y - rys > ey) continue;
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = '#cbb888';
      ctx.beginPath(); ctx.ellipse(lk.x, lk.y, rxs, rys, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = lk.palette[1] || '#2d5f6b';
      ctx.beginPath(); ctx.ellipse(lk.x, lk.y, lk.rx, lk.ry, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = lk.palette[4] || '#5ec6e6';
      ctx.beginPath(); ctx.ellipse(lk.x, lk.y, lk.rx * 0.72, lk.ry * 0.72, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      if (isl.x + isl.rx + 40 < sx || isl.x - isl.rx - 40 > ex || isl.y + isl.ry + 40 < sy || isl.y - isl.ry - 40 > ey) continue;
      ctx.save();
      ctx.fillStyle = '#d6c18f';
      ctx.beginPath(); ctx.ellipse(isl.x, isl.y, isl.rx + 24, isl.ry + 24, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#4e7a3e';
      ctx.beginPath(); ctx.ellipse(isl.x, isl.y, isl.rx, isl.ry, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    for (let i = 0; i < CROSSINGS.length; i++) {
      const cr = CROSSINGS[i];
      if (cr.x + cr.halfL < sx || cr.x - cr.halfL > ex || cr.y + cr.halfL < sy || cr.y - cr.halfL > ey) continue;
      ctx.save();
      ctx.translate(cr.x, cr.y);
      ctx.rotate(cr.angle);
      if (cr.kind === 'footbridge') {
        ctx.fillStyle = '#996c3e';
        ctx.fillRect(-cr.halfL, -cr.halfW * 0.5, cr.length, cr.width);
      } else {
        ctx.fillStyle = '#c8c3ae';
        for (let x = -cr.halfL + 26; x <= cr.halfL - 26; x += 44) {
          ctx.beginPath(); ctx.ellipse(x, 0, 18, cr.halfW * 0.65, 0, 0, TAU); ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  function drawMapOverlay(ctx, mapX, mapY, s, time, isAtlas) {
    if (!isAtlas) return;
    ctx.save();
    const riverRoute = [
      [5960, 1920], [6320, 3100], [5020, 5620], [4860, 8000], [5620, 10180], [6415, 14650],
    ];
    ctx.strokeStyle = 'rgba(120, 226, 255, 0.36)';
    ctx.lineWidth = Math.max(1.2, s * 36);
    ctx.setLineDash([Math.max(4, s * 140), Math.max(3, s * 95)]);
    ctx.beginPath();
    for (let i = 0; i < riverRoute.length; i++) {
      const px = mapX + riverRoute[i][0] * s;
      const py = mapY + riverRoute[i][1] * s;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    const pulse = 0.75 + 0.25 * Math.sin((time || 0) * 2.6);
    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      const ix = mapX + isl.x * s;
      const iy = mapY + isl.y * s;
      const r = Math.max(3.5, s * 95);
      ctx.fillStyle = 'rgba(255, 218, 102, ' + (0.72 * pulse).toFixed(2) + ')';
      ctx.beginPath();
      ctx.moveTo(ix, iy - r);
      ctx.lineTo(ix + r * 0.75, iy);
      ctx.lineTo(ix, iy + r);
      ctx.lineTo(ix - r * 0.75, iy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(60, 38, 10, 0.85)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  const TREASURE_CHESTS = [];
  for (let i = 0; i < ISLANDS.length; i++) {
    if (ISLANDS[i].chest) TREASURE_CHESTS.push(ISLANDS[i].chest);
  }

  RS.WorldWaterways = {
    LAKES: LAKES,
    ISLANDS: ISLANDS,
    CROSSINGS: CROSSINGS,
    COVES: COVES,
    EXTRA_CANOE_STATIONS: EXTRA_CANOE_STATIONS,
    FISHING_HOTSPOTS: FISHING_HOTSPOTS,
    TREASURE_CHESTS: TREASURE_CHESTS,
    EXTRA_TRAILS: EXTRA_TRAILS,
    WATER_POIS: WATER_POIS,
    onIsland: onIsland,
    onCrossing: onCrossing,
    onJetty: onJetty,
    onWalkableWaterFeature: onWalkableWaterFeature,
    extraLakeNear: extraLakeNear,
    extraLakeShoreNear: extraLakeShoreNear,
    isBlockedWater: isBlockedWater,
    lakeExempt: lakeExempt,
    riverExempt: riverExempt,
    adjustTerrainHeight: adjustTerrainHeight,
    buildWaterVertices: buildWaterVertices,
    build3D: build3D,
    build: build,
    drawMapWater: drawMapWater,
    draw2DGround: draw2DGround,
    drawMapOverlay: drawMapOverlay,
  };
})();


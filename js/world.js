// Raidscape — raid world built from the Raidscape art pack.
// An angled 3/4 forest clearing with wide open play lanes: dark mossy grass,
// dirt paths, a handful of compact ruin yards (broken wall facade, gate
// pillars and rubble boulders), grove clusters, campfire spots, extraction
// pads, a dense forest rim along the edges and baked vegetation + shadows. The
// ground is pre-rendered once into a world canvas; solid props are drawn
// y-sorted each frame with the actors so characters can pass behind walls and
// trees.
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
  // Layout scales (colliders, footprints, placement rng) are kept at their
  // original values so raid generation stays deterministic; the *_ART_MUL
  // factors only change how big the art is drawn. Art is tuned against the
  // wizard's world height (205 * 0.72 = 147.6 px): ruin walls read about
  // wizard height or a little taller, trees tower well above the wizard, and
  // chests stay small beside them.
  const WALL_SCALE = 0.34;
  const WALL_ART_MUL = 0.37 / 0.34;   // long wall 398 * 0.37 = 147 px = wizard height
  const PILLAR_TALL_SCALE = 0.42;
  const PILLAR_SHORT_SCALE = 0.42;
  const BRAZIER_SCALE = 0.46;
  const TREE_SCALE_MUL = 1.18;        // tree art 0.45-0.6 of 512px -> ~1.8x wizard
  const BOULDER_ART_MUL = 0.75;       // mossy boulders drawn at ~0.27-0.36
  const CAMPFIRE_ART_MUL = 0.84;      // campfire ring drawn at ~0.30-0.34

  // Art-pack tile keys.
  const TILE_GRASS = 'tiles/ground-mossy-grass';
  const TILE_DIRT = 'tiles/ground-dirt-path';
  const TILE_FLAG = 'tiles/ground-flagstone';

  // Decal key groups baked into the ground.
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

  // Wide dirt lanes radiating from the drop-point clearing to each extraction
  // ward and out to the ruin yards. Every lane runs through open ground so
  // players have room to kite and fight along it.
  const PATH_LINES = [
    // North lane: drop point to Moon Gate, between the Ossuary and Ember Forge.
    [[1600, 168], [1625, 330], [1610, 560], [1620, 830], [1630, 1090], [1632, 1600]],
    // East lane: drop point to Vesper Shrine across the open east meadow.
    [[1632, 1600], [1890, 1550], [2180, 1470], [2500, 1400], [2810, 1330], [3056, 1280]],
    // South lane: drop point to Ashen Gate, past the Reliquary.
    [[1632, 1600], [1490, 1800], [1350, 1970], [1170, 2110], [990, 2200], [896, 2272]],
    // Ossuary spur: north lane out past the yard front to its campfire spot.
    [[1610, 560], [1370, 590], [1130, 630], [900, 710], [700, 760], [560, 770]],
    // Ember Forge spur: east lane up to the forge's campfire front.
    [[2180, 1470], [2200, 1250], [2240, 1050], [2340, 880], [2380, 740]],
    // West spur: clearing out to Warden's Hall's open front (clear of the campfire).
    [[1632, 1600], [1470, 1580], [1310, 1560], [1170, 1500], [1010, 1450], [850, 1430]],
    // Reliquary spur: branches off the south lane along the Reliquary yard front.
    [[1350, 1970], [1180, 2020], [1000, 2040], [880, 2030], [740, 2040], [600, 2060]],
    // Cathedral spur: branches off the east lane around the yard flank to its front.
    [[2810, 1330], [2900, 1450], [2930, 1600], [2920, 1800], [2860, 1980], [2780, 2040], [2528, 2040]],
    // Oldwood Gate lane: north lane out past the Ossuary's upper flank to the gate.
    [[1610, 560], [1380, 430], [1180, 300], [980, 240], [880, 235], [680, 270], [560, 275], [560, 150]],
    // Goblin Warlord lair spur: short side lane off the north lane into the grove clearing.
    [[1610, 560], [1370, 580], [1170, 600], [1030, 570], [980, 520]],
    // Elder Treant lair spur: branches off the north lane at the old warden oak.
    [[1620, 830], [1500, 865], [1430, 900]],
    // Wolf Matriarch lair spur: climbs from the east meadow lane to the matriarch's den.
    [[2500, 1400], [2500, 1240], [2500, 1080]],
    // Westwood Gate lane: clearing west past Warden's Hall to the western gate.
    [[850, 1430], [700, 1520], [520, 1545], [320, 1560], [220, 1430], [200, 1340], [200, 1240]],
    // Emberwatch Gate lane: east lane north-east up to the late-opening gate.
    [[2810, 1330], [2820, 1220], [2820, 1100]],
    // Duskwood Gate lane: cathedral spur down to the late-opening south-east gate.
    [[2780, 2040], [2700, 2150]],
    // Mirefen Gate lane: south lane east along the fen to the late-opening gate.
    [[1490, 1800], [1750, 2050], [1950, 2180], [2080, 2240]],
  ];

  // Hand-placed ruin fragments framing the spawn clearing: four pieces with
  // wide gaps (a broken ring around a ~420 px open clearing) plus two tall
  // gate pillars. Nothing sits inside the clearing except the campfire.
  const EXTRA_WALLS = [
    { key: 'props/ruin-wall-long', x: 1185, y: 1400, kind: 'long' },
    { key: 'props/ruin-wall-long', x: 2079, y: 1420, kind: 'long', flip: true },
    { key: 'props/ruin-wall-low', x: 1220, y: 1815, kind: 'low' },
    { key: 'props/ruin-wall-corner', x: 2020, y: 1850, kind: 'corner' },
  ];
  const EXTRA_PILLARS = [
    { key: 'props/ruin-pillar-tall', x: 1105, y: 1560, scale: PILLAR_TALL_SCALE },
    { key: 'props/ruin-pillar-tall', x: 2155, y: 1580, scale: PILLAR_TALL_SCALE },
  ];
  // Grove landmarks: small clusters of trees in open ground off the lanes.
  // Trees stay out of the play lanes and the clearing; the rim forest frames
  // the whole isle as the border.
  const GROVE_TREES = [
    // West grove, between Warden's Hall and the clearing.
    { key: 'props/tree-oak', x: 1000, y: 1280, scale: 0.44, r: 21 },
    { key: 'props/tree-pine', x: 1105, y: 1215, scale: 0.44, r: 12 },
    { key: 'props/tree-pine-2', x: 1080, y: 1305, scale: 0.45, r: 14 },
    // North grove, west of the north lane.
    { key: 'props/tree-pine', x: 1160, y: 450, scale: 0.44, r: 12 },
    { key: 'props/tree-pine-2', x: 1275, y: 480, scale: 0.45, r: 15 },
    { key: 'props/tree-oak', x: 1210, y: 520, scale: 0.46, r: 21 },
    // East grove, in the open east meadow above the east lane.
    { key: 'props/tree-pine', x: 2700, y: 860, scale: 0.44, r: 12 },
    { key: 'props/tree-pine-2', x: 2820, y: 890, scale: 0.45, r: 15 },
    { key: 'props/tree-oak', x: 2760, y: 975, scale: 0.46, r: 21 },
    // South-east grove, tucked between the Cathedral and the rim forest.
    { key: 'props/tree-pine', x: 3010, y: 1870, scale: 0.44, r: 12 },
    { key: 'props/tree-oak', x: 3030, y: 1960, scale: 0.44, r: 21 },
    { key: 'props/tree-pine-2', x: 2970, y: 2070, scale: 0.45, r: 14 },
  ];
  // Campfire spots: one in the spawn clearing, one at each ruin yard's front.
  const CAMPFIRES = [
    { x: 1480, y: 1520, scale: 0.4 },
    { x: 544, y: 804, scale: 0.36 },
    { x: 2400, y: 804, scale: 0.36 },
    { x: 544, y: 2084, scale: 0.36 },
    { x: 2528, y: 2084, scale: 0.36 },
  ];
  // Braziers mark the extraction approaches and Warden's Hall gate.
  const BRAZIERS = [
    { x: 1490, y: 330, scale: 0.34 },
    { x: 1710, y: 330, scale: 0.34 },
    { x: 2890, y: 1250, scale: 0.34 },
    { x: 1000, y: 2130, scale: 0.34 },
    { x: 790, y: 2130, scale: 0.34 },
    { x: 330, y: 1480, scale: 0.34 },
    { x: 890, y: 1480, scale: 0.34 },
    // Westwood Gate approach.
    { x: 330, y: 1150, scale: 0.34 },
    { x: 330, y: 1330, scale: 0.34 },
    // Oldwood Gate approach.
    { x: 450, y: 280, scale: 0.34 },
    { x: 670, y: 280, scale: 0.34 },
    // Emberwatch Gate approach.
    { x: 2710, y: 1262, scale: 0.34 },
    { x: 2930, y: 1262, scale: 0.34 },
    // Duskwood Gate approach.
    { x: 2590, y: 2150, scale: 0.34 },
    { x: 2810, y: 2150, scale: 0.34 },
    // Mirefen Gate approach.
    { x: 1970, y: 2240, scale: 0.34 },
    { x: 2190, y: 2240, scale: 0.34 },
  ];

  // ---------- small helpers ----------
  function dist(x0, y0, x1, y1) {
    return Math.hypot(x1 - x0, y1 - y0);
  }

  function clampX(v) { return Math.max(80, Math.min(WW - 80, v)); }
  function clampY(v) { return Math.max(80, Math.min(WH - 80, v)); }

  // Auto lanes from the drop point out to each ward and each ruin yard front.
  function buildRegionPaths(region) {
    const sp = region.spawn;
    const out = [];
    function lane(tx, ty) {
      const dx = tx - sp.x, dy = ty - sp.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const off = len > 700 ? 64 : 28;
      const pts = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        const wob = Math.sin(t * Math.PI) * off;
        pts.push([sp.x + dx * t + nx * wob, sp.y + dy * t + ny * wob]);
      }
      return pts;
    }
    for (let i = 0; i < region.zones.length; i++) {
      out.push(lane(region.zones[i].x, region.zones[i].y));
    }
    for (let i = 0; i < region.buildings.length; i++) {
      const b = region.buildings[i];
      const cx = ((b.x0 + b.x1 + 1) / 2) * TILE;
      const fy = (b.y1 + 1) * TILE + 72;
      out.push(lane(cx, fy));
    }
    return out;
  }

  function pickWeightedKind(rng, kinds) {
    if (!kinds || !kinds.length) return { key: 'props/tree-pine', r: 12 };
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

  function getPattern(c, key, fallbackColor) {
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    if (a && a.img) {
      const p = c.createPattern(a.img, 'repeat');
      if (p) return p;
    }
    return fallbackColor;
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

  // =====================================================================
  // World
  // =====================================================================
  function World(seed, region, modifier) {
    seed = (seed >>> 0) || 1;
    this.seed = seed;
    this.region = region || (RS.Regions && RS.Regions.get ? RS.Regions.get('isle') : null) || {
      id: 'isle', spawn: RS.SPAWN, zones: RS.ZONES, buildings: RS.BUILDINGS,
      packCamps: RS.PACK_CAMPS, population: RS.ENEMY_POPULATION, floorExtras: null,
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
    this.paths = this.region.paths || (this.region.id === 'isle' ? PATH_LINES : buildRegionPaths(this.region));
    this.floorPatches = [];
    this.ruinWalls = [];
    this.fireProps = [];
    this.sortedProps = [];
    this._sceneList = [];
    this._buildMap(seed);
    this._buildProps(seed);
    this._buildColliders();
    if (RS.Loot && RS.Loot.buildMapContainers) RS.Loot.buildMapContainers(this, seed);
    if (RS.Loot && RS.Loot.buildMapNodes) RS.Loot.buildMapNodes(this, seed);
    this._prerender();
    this._buildMinimap();
  }

  World.prototype.tileAt = function (tx, ty) {
    if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return T.WALL;
    return this.tiles[ty * COLS + tx];
  };

  World.prototype.isBlockTile = function (tx, ty) {
    return this.tileAt(tx, ty) === T.WALL;
  };

  // World bounds + solid prop colliders. Tile WALL is only the out-of-bounds
  // marker; inside the map everything is open forest floor, so props do the blocking.
  World.prototype.isBlocked = function (x, y, r) {
    r = r || 0;
    if (x < PLAY_MARGIN + r || y < PLAY_MARGIN + r || x > WW - PLAY_MARGIN - r || y > WH - PLAY_MARGIN - r) return true;
    const cols = this.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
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
    return false;
  };

  // True when (x,y) is within `rad` px of a ruin wall base — loot lockers use
  // this to tuck themselves beside walls, the way the old crypt rooms did.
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
      if (insideEllipse(x, y, patches[i])) return true;
    }
    return false;
  };

  // ---------------------------------------------------------------- map
  World.prototype._buildMap = function (seed) {
    // All tiles are open forest floor; bounds keep the playable area inside
    // the tree-lined rim. Existing systems only use tileAt() for the perimeter.
    this.tiles.fill(T.ASPHALT);
  };

  // ---------------------------------------------------------------- props
  World.prototype._addCircleCollider = function (x, y, r) {
    this.colliders.push({ x: x, y: y, r: r });
  };
  World.prototype._addBoxCollider = function (x, y, w, h) {
    this.colliders.push({ x: x, y: y, w: w, h: h, br: Math.hypot(w, h) / 2 });
  };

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
      shadow: opts.shadow || null,
    };
    this.props.push(p);
    if (opts.fireType) this.fireProps.push(p);
    if (opts.ruinWall) this.ruinWalls.push(p);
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
      ruinWall: true,
      wallKind: kind,
      halfW: w / 2,
      shadow: { rx: visW * 0.38, ry: 13, ox: 2, oy: 4, alpha: 0.34 },
    });
    this._addBoxCollider(x, cy, w, h);
  };

  World.prototype._addPillar = function (key, x, y, scale) {
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    const artW = a ? a.w * scale : 70;
    const r = Math.max(12, artW * 0.24);
    this._addProp(key, x, y, scale, {
      shadow: { rx: artW * 0.34, ry: 12, ox: 2, oy: 4, alpha: 0.32 },
    });
    this._addCircleCollider(x, y - 6, r);
  };

  World.prototype._addTree = function (key, x, y, scale, r, flip) {
    scale *= TREE_SCALE_MUL;
    const base = key === 'props/tree-oak' ? 62 : (key === 'props/tree-pine-2' ? 33 : (key === 'props/tree-dead' ? 34 : 27));
    const f = scale / 0.44;
    this._addProp(key, x, y, scale, {
      flip: flip,
      shadow: { rx: base * f, ry: base * 0.36 * f, ox: 3, oy: 5, alpha: 0.36 },
    });
    this._addCircleCollider(x, y - 4, r);
  };

  World.prototype._addBoulder = function (key, x, y, scale, flip) {
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    const artW = a ? a.w * scale : 130;
    const visW = artW * BOULDER_ART_MUL;
    this._addProp(key, x, y, scale * BOULDER_ART_MUL, {
      flip: flip,
      shadow: { rx: visW * 0.44, ry: 16, ox: 2, oy: 5, alpha: 0.34 },
    });
    this._addCircleCollider(x, y - 8, Math.max(20, artW * 0.29));
  };

  World.prototype._addFire = function (key, x, y, scale, fireType, artMul) {
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    const artW = a ? a.w * scale : 110;
    const mul = artMul || 1;
    const visW = artW * mul;
    this._addProp(key, x, y, scale * mul, {
      fireType: fireType,
      shadow: { rx: visW * 0.36, ry: 12, ox: 0, oy: 4, alpha: 0.3 },
    });
    this._addCircleCollider(x, y - 4, Math.max(12, artW * 0.16));
  };

  World.prototype._buildProps = function (seed) {
    const rng = U.mulberry32((seed ^ 0x2c1b3c6d) >>> 0);
    this._buildFloorPatches(rng);

    // ---- ruin yards: compact landmarks around the five building footprints ----
    // Each yard has a broken back facade: corner fragments at the back corners
    // with one long wall between them and wide gaps (never a closed pocket),
    // two tall gate pillars at the open front corners and rubble boulders
    // tucked beside the back corners. The front and flanks stay fully open.
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      const rx0 = b.x0 * TILE;
      const ry0 = b.y0 * TILE;
      const rx1 = (b.x1 + 1) * TILE;
      const ry1 = (b.y1 + 1) * TILE;
      const rw = rx1 - rx0;
      const backY = ry0 + 26;

      // Corner towers at the back corners of the yard.
      this._addWall('props/ruin-wall-corner', rx0 + 46, ry0 + 44, WALL_SCALE * 1.02, 'corner', { flip: false });
      this._addWall('props/ruin-wall-corner', rx1 - 46, ry0 + 44, WALL_SCALE * 1.02, 'corner', { flip: true });

      // One crumbling long wall between the corner towers, with wide gaps at
      // either end (~90 px visual, ~165 px collider) so the facade reads as
      // separate ruin fragments and never encloses a pocket.
      const isLow = rng() < 0.28;
      const key = isLow ? 'props/ruin-wall-low' : 'props/ruin-wall-long';
      this._addWall(key, rx0 + rw * 0.5 + (rng() - 0.5) * 10, backY + (rng() - 0.5) * 8,
        WALL_SCALE * (isLow ? 0.94 : 1), isLow ? 'low' : 'long', { flip: rng() < 0.5 });

      // Tall pillars frame the open front corners of the yard.
      this._addPillar('props/ruin-pillar-tall', rx0 + 70, ry1 - 34, PILLAR_TALL_SCALE);
      this._addPillar('props/ruin-pillar-tall', rx1 - 70, ry1 - 34, PILLAR_TALL_SCALE);

      // Mossy rubble boulders tucked outside the back corners.
      this._addBoulder('props/rocks-mossy-boulders', rx0 - 30 + (rng() - 0.5) * 14, ry0 + 100 + (rng() - 0.5) * 16, 0.36 + rng() * 0.06, rng() < 0.5);
      this._addBoulder('props/rocks-mossy-boulders', rx1 + 30 + (rng() - 0.5) * 14, ry0 + 120 + (rng() - 0.5) * 16, 0.36 + rng() * 0.06, rng() < 0.5);
    }

    // ---- hand-placed ruin fragments framing the spawn clearing ----
    for (let i = 0; i < EXTRA_WALLS.length; i++) {
      const w = EXTRA_WALLS[i];
      const mul = w.kind === 'low' ? 0.94 : (w.kind === 'corner' ? 1.02 : 1);
      this._addWall(w.key, w.x, w.y, WALL_SCALE * mul, w.kind, { flip: !!w.flip });
    }
    for (let i = 0; i < EXTRA_PILLARS.length; i++) {
      const p = EXTRA_PILLARS[i];
      this._addPillar(p.key, p.x, p.y, p.scale);
    }

    // ---- dense forest rim along the edges (region border) ----
    const theme = this.region.theme || {};
    const borderKinds = theme.rimKinds || [
      { key: 'props/tree-pine', r: 12, w: 1 },
      { key: 'props/tree-pine-2', r: 15, w: 1 },
      { key: 'props/tree-oak', r: 22, w: 1 },
      { key: 'props/tree-dead', r: 13, w: 1 },
    ];
    const rimY0 = BORDER_BAND * 0.55;
    const rimY1 = WH - BORDER_BAND * 0.55;
    const rimX0 = BORDER_BAND * 0.6;
    const rimX1 = WW - BORDER_BAND * 0.6;
    function rimTree(x, y) {
      const k = pickWeightedKind(rng, borderKinds);
      const s = k.key === 'props/tree-oak' ? 0.42 + rng() * 0.08 : 0.38 + rng() * 0.09;
      this._addTree(k.key, x, y, s, k.r, rng() < 0.5);
    }
    // top edge
    for (let x = 18; x <= WW - 18; x += 82 + rng() * 46) {
      rimTree.call(this, x, rimY0 + rng() * 22 - 8);
    }
    // bottom edge
    for (let x = 30; x <= WW - 30; x += 88 + rng() * 46) {
      rimTree.call(this, x, rimY1 - rng() * 20 + 10);
    }
    // left edge
    for (let y = 40; y <= WH - 40; y += 78 + rng() * 40) {
      rimTree.call(this, rimX0 + rng() * 20 - 8, y);
    }
    // right edge
    for (let y = 56; y <= WH - 56; y += 80 + rng() * 40) {
      rimTree.call(this, rimX1 - rng() * 20 + 8, y);
    }
    // Fill rim gaps with undergrowth (ferns/bushes baked as cover, not colliders).

    // ---- grove landmarks: clusters of trees in open ground off the lanes ----
    const groveKeys = theme.groveKeys || GROVE_TREES;
    for (let i = 0; i < GROVE_TREES.length; i++) {
      const t = GROVE_TREES[i];
      let key = t.key;
      if (theme.groveKeys && i < theme.groveKeys.length) {
        const g = theme.groveKeys[i];
        key = typeof g === 'string' ? g : g.key;
      }
      this._addTree(key, t.x, t.y, t.scale, t.r, rng() < 0.5);
    }

    // ---- campfires & braziers ----
    const fires = this.region.id === 'isle' ? CAMPFIRES : regionCampfires(this.region);
    for (let i = 0; i < fires.length; i++) {
      const f = fires[i];
      this._addFire('props/campfire-stone-ring', f.x, f.y, f.scale, 'campfire', CAMPFIRE_ART_MUL);
    }
    const braziers = this.region.id === 'isle' ? BRAZIERS : regionBraziers(this.region);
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
    // Ruin yards: irregular flagstone pads (two overlapping ellipses per yard,
    // fitted inside the yard footprint so the stone reads as a ruined floor).
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      const x0 = b.x0 * TILE, y0 = b.y0 * TILE;
      const x1 = (b.x1 + 1) * TILE, y1 = (b.y1 + 1) * TILE;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const rw = x1 - x0, rh = y1 - y0;
      patches.push({ x: cx + (rng() - 0.5) * 24, y: cy + 12, rx: rw * 0.36, ry: rh * 0.38, rot: (rng() - 0.5) * 0.2 });
      patches.push({ x: cx + (rng() - 0.5) * 90, y: cy + rh * 0.14, rx: rw * 0.24, ry: rh * 0.24, rot: (rng() - 0.5) * 0.4 });
    }
    // Extraction wards sit on stone pads.
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      patches.push({ x: z.x, y: z.y, rx: z.radius + 8, ry: z.radius + 8, rot: 0 });
    }
    // Boss lairs sit on worn flagstone pads in the woods.
    const lairs = this.bossLairs || RS.BOSS_LAIRS || [];
    for (let i = 0; i < lairs.length; i++) {
      const l = lairs[i];
      patches.push({ x: l.x, y: l.y, rx: l.radius * 0.86, ry: l.radius * 0.62, rot: 0 });
    }
    // Region floor extras: spawn clearing flat + outcrops.
    const sp = this.spawn;
    if (this.region.floorExtras && this.region.floorExtras.length) {
      for (let i = 0; i < this.region.floorExtras.length; i++) {
        patches.push(this.region.floorExtras[i]);
      }
    } else {
      patches.push({ x: sp.x + 138, y: sp.y + 190, rx: 168, ry: 112, rot: 0.12 });
      patches.push({ x: sp.x + 8, y: sp.y + 30, rx: 86, ry: 58, rot: 0 });
      patches.push({ x: 1250, y: 620, rx: 108, ry: 74, rot: 0.4 });
      patches.push({ x: 2050, y: 1160, rx: 88, ry: 62, rot: -0.3 });
      patches.push({ x: 760, y: 1420, rx: 96, ry: 68, rot: 0.2 });
      patches.push({ x: 2740, y: 1250, rx: 92, ry: 64, rot: 0.35 });
    }
    this.floorPatches = patches;
  };

  World.prototype._buildColliders = function () {
    // Prop colliders are registered as props are placed; nothing extra needed.
  };

  // ---------------------------------------------------------------- prerender
  World.prototype._prerender = function () {
    const cv = document.createElement('canvas');
    cv.width = WW;
    cv.height = WH;
    const c = cv.getContext('2d');
    const rng = U.mulberry32((this.seed ^ 0x51a7e5) >>> 0);
    this._paintGround(c, rng);
    this._paintScatter(c, rng);
    this._paintTint(c);
    this._paintShadows(c);
    this._paintLights(c);
    this.canvas = cv;
  };

  World.prototype._paintTint = function (c) {
    const theme = this.region.theme || {};
    if (!theme.tint) return;
    c.save();
    c.fillStyle = theme.tint;
    c.fillRect(0, 0, WW, WH);
    c.restore();
  };

  World.prototype._paintGround = function (c, rng) {
    const theme = this.region.theme || {};
    // Mossy grass base.
    c.fillStyle = getPattern(c, TILE_GRASS, theme.grassFallback || '#33472a');
    c.fillRect(0, 0, WW, WH);

    // Large soft patches to break the tile repetition and deepen the moss.
    const patchDark = theme.patchDark || '#101d0a';
    const patchLight = theme.patchLight || '#6f8c3c';
    for (let i = 0; i < 34; i++) {
      const x = rng() * WW, y = rng() * WH;
      const r = 170 + rng() * 240;
      const dark = rng() < 0.55;
      c.save();
      c.globalAlpha = dark ? 0.16 : 0.1;
      c.fillStyle = dark ? patchDark : patchLight;
      c.beginPath();
      c.ellipse(x, y, r, r * 0.75, rng() * TAU, 0, TAU);
      c.fill();
      c.restore();
    }

    // Dirt paths (three passes for a soft feathered edge).
    const dirt = getPattern(c, TILE_DIRT, theme.dirtFallback || '#6b5a3c');
    const passes = [[236, 0.24], [178, 0.56], [128, 0.92]];
    for (let p = 0; p < passes.length; p++) {
      c.save();
      c.strokeStyle = dirt;
      c.globalAlpha = passes[p][1];
      c.lineWidth = passes[p][0];
      c.lineJoin = 'round';
      c.lineCap = 'round';
      for (let i = 0; i < this.paths.length; i++) {
        smoothPolyline(c, this.paths[i]);
        c.stroke();
      }
      c.restore();
    }

    // Flagstone pads: dirt halo first, then cracked stone.
    const flag = getPattern(c, TILE_FLAG, theme.flagFallback || '#7b7863');
    const patches = this.floorPatches;
    for (let i = 0; i < patches.length; i++) {
      const e = patches[i];
      c.save();
      c.strokeStyle = dirt;
      c.globalAlpha = 0.42;
      c.lineWidth = 36;
      c.fillStyle = dirt;
      c.beginPath();
      c.ellipse(e.x, e.y, e.rx + 30, e.ry + 30, e.rot || 0, 0, TAU);
      c.fill();
      c.restore();
    }
    for (let i = 0; i < patches.length; i++) {
      const e = patches[i];
      c.save();
      c.fillStyle = flag;
      c.globalAlpha = 0.92;
      c.beginPath();
      c.ellipse(e.x, e.y, e.rx, e.ry, e.rot || 0, 0, TAU);
      c.fill();
      c.restore();
    }

    // Darken the rim toward the forest wall (soft edge shading).
    const edge = 120;
    const sides = [
      [0, 0, WW, edge, 0, 0, 0, edge],
      [0, WH, WW, WH - edge, 0, WH, 0, WH - edge],
      [0, 0, edge, WH, 0, 0, edge, 0],
      [WW, 0, WW - edge, WH, WW, 0, WW - edge, 0],
    ];
    for (let i = 0; i < sides.length; i++) {
      const s = sides[i];
      const g = c.createLinearGradient(s[4], s[5], s[6], s[7]);
      g.addColorStop(0, 'rgba(6,5,2,0.62)');
      g.addColorStop(1, 'rgba(6,5,2,0)');
      c.fillStyle = g;
      c.fillRect(s[0], s[1], Math.abs(s[2] - s[0]), Math.abs(s[3] - s[1]));
    }
  };

  World.prototype._paintScatter = function (c, rng) {
    const draw = RS.Assets && RS.Assets.drawAsset ? RS.Assets.drawAsset : null;
    if (!draw) return;
    const theme = this.region.theme || {};
    const zones = this.zones;
    const coverKeys = theme.coverKeys || COVER_KEYS;
    function inZone(x, y, pad) {
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (Math.hypot(x - z.x, y - z.y) < z.radius + pad) return true;
      }
      return false;
    }
    function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }

    // Decals scattered across the grass.
    const total = theme.decalTotal || 1500;
    const tuftCut = theme.tuftCut || 0.44;
    const mixedCut = theme.mixedCut || 0.74;
    for (let i = 0; i < total; i++) {
      const x = 24 + rng() * (WW - 48);
      const y = 24 + rng() * (WH - 48);
      if (inZone(x, y, 4)) continue;
      const onStone = this.onFlagstone(x, y);
      const roll = rng();
      if (onStone) {
        if (roll < 0.25) {
          draw(c, pick(DECAL_TUFTS), x, y, 0.28 + rng() * 0.3, { flip: rng() < 0.5, alpha: 0.7 });
        }
        continue;
      }
      let key;
      if (roll < tuftCut) key = pick(DECAL_TUFTS);
      else if (roll < mixedCut) key = pick(DECAL_MIXED);
      else key = pick(DECAL_WHITE);
      draw(c, key, x, y, 0.3 + rng() * 0.42, { flip: rng() < 0.5 });
    }

    // Medium vegetation (flower patches, ferns, grass clumps, bushes) baked in.
    let weightSum = 0;
    for (let i = 0; i < coverKeys.length; i++) weightSum += coverKeys[i].weight;
    let placed = 0, tries = 0;
    const coverMax = theme.coverMax || 300;
    while (placed < coverMax && tries < coverMax * 3) {
      tries++;
      const x = 40 + rng() * (WW - 80);
      const y = 40 + rng() * (WH - 80);
      if (inZone(x, y, 10) || this.onFlagstone(x, y)) continue;
      // avoid heavily overlapping ruin wall bases
      if (this.isNearRuinWall(x, y, 30)) continue;
      let r = rng() * weightSum, pickIdx = coverKeys.length - 1;
      for (let k = 0; k < coverKeys.length; k++) {
        r -= coverKeys[k].weight;
        if (r <= 0) { pickIdx = k; break; }
      }
      const ck = coverKeys[pickIdx];
      const s = ck.minS + rng() * (ck.maxS - ck.minS);
      draw(c, ck.key, x, y, s, { flip: rng() < 0.5 });
      placed++;
    }

    // Small rubble chips around ruin wall bases, blending walls into the earth.
    for (let i = 0; i < this.ruinWalls.length; i++) {
      const w = this.ruinWalls[i];
      for (let k = 0; k < 4; k++) {
        const px = w.x + (rng() - 0.5) * w.halfW * 2.1;
        const py = w.y + 2 + rng() * 10;
        c.save();
        c.fillStyle = rng() < 0.5 ? 'rgba(92,90,78,0.55)' : 'rgba(62,70,44,0.5)';
        c.beginPath();
        c.ellipse(px, py, 3 + rng() * 5, 2 + rng() * 3, rng() * TAU, 0, TAU);
        c.fill();
        c.restore();
      }
    }
  };

  World.prototype._paintShadows = function (c) {
    const props = this.props;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p.shadow) continue;
      drawSoftShadow(c, p.x + (p.shadow.ox || 0), p.y + (p.shadow.oy || 4), p.shadow.rx, p.shadow.ry, p.shadow.alpha);
    }
    // Baked shadows for loot containers / nodes (placed before prerender).
    const cons = this.containers || [];
    for (let i = 0; i < cons.length; i++) {
      const con = cons[i];
      if (con.type === 'crate' || con.type === 'locker') {
        drawSoftShadow(c, con.x + 2, con.y + 6, 50, 18, 0.34);
      } else if (con.type === 'wreck') {
        drawSoftShadow(c, con.x + 1, con.y + 5, 28, 12, 0.3);
      }
    }
    const nodes = this.nodes || [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      drawSoftShadow(c, n.x + 2, n.y + 5, 26, 10, 0.3);
    }
  };

  World.prototype._paintLights = function (c) {
    const fires = this.fireProps;
    if (!fires.length) return;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < fires.length; i++) {
      const f = fires[i];
      const radius = f.fireType === 'campfire' ? 150 : 78;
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
    }
    c.restore();
  };

  // ---------------------------------------------------------------- scene
  // Fills the shared scene list with visible props and returns it. Callers push
  // loot, enemies and the player, then sort the list by base Y.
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
    if (draw) {
      draw(ctx, p.key, p.x, p.y, p.scale, { flip: p.flip, rot: p.rot });
    } else {
      // Minimal fallback if the art pack failed to load.
      ctx.save();
      ctx.fillStyle = p.key.indexOf('wall') !== -1 ? '#8b7f68' : (p.key.indexOf('tree') !== -1 ? '#39502c' : '#6b5c44');
      ctx.fillRect(p.x - 24 * p.scale, p.y - 90 * p.scale, 48 * p.scale, 90 * p.scale);
      ctx.restore();
    }
  };

  World.prototype.drawProps = function (ctx, camX, camY, viewW, viewH) {
    const list = this.beginScene(camX, camY, viewW, viewH);
    list.sort(function (a, b) { return a.sortY - b.sortY; });
    for (let i = 0; i < list.length; i++) {
      this.drawProp(ctx, list[i]);
    }
  };

  World.prototype.drawGround = function (ctx, camX, camY, viewW, viewH) {
    const sx = Math.max(0, Math.floor(camX - viewW / 2 - 2));
    const sy = Math.max(0, Math.floor(camY - viewH / 2 - 2));
    const ex = Math.min(WW, Math.ceil(camX + viewW / 2 + 2));
    const ey = Math.min(WH, Math.ceil(camY + viewH / 2 + 2));
    const sw = ex - sx, sh = ey - sy;
    if (sw > 0 && sh > 0) ctx.drawImage(this.canvas, sx, sy, sw, sh, sx, sy, sw, sh);
  };

  World.prototype.draw = function (ctx, camX, camY, viewW, viewH) {
    this.drawGround(ctx, camX, camY, viewW, viewH);
    this.drawProps(ctx, camX, camY, viewW, viewH);
  };

  // ---------------------------------------------------------------- minimap
  World.prototype._buildMinimap = function () {
    const SIZE = 160;
    const S = SIZE / WW;
    const Y0 = (SIZE - WH * S) / 2;
    const cv = document.createElement('canvas');
    cv.width = SIZE;
    cv.height = SIZE;
    const c = cv.getContext('2d');
    const mm = (this.region.theme && this.region.theme.minimap) || {
      border: '#111d12', field: '#34462a', path: 'rgba(186,158,108,0.78)',
      patch: 'rgba(146,140,118,0.72)', wall: '#c9bda0', pillar: '#b9b09a',
      boulder: '#8a8978', tree: '#26391d', deadTree: '#4b5640',
      zoneFill: 'rgba(150,220,170,0.28)', zone: '#a8e6b4',
      campfire: '#ff9d44', brazier: '#ffd27a',
    };

    // Region rim, then the playable field.
    c.fillStyle = mm.border;
    c.fillRect(0, 0, SIZE, SIZE);
    c.fillStyle = mm.field;
    c.fillRect(PLAY_MARGIN * S, Y0 + PLAY_MARGIN * S, (WW - PLAY_MARGIN * 2) * S, (WH - PLAY_MARGIN * 2) * S);

    // Soft field variation.
    for (let i = 0; i < 12; i++) {
      const rng = U.mulberry32((this.seed + 17 * i) >>> 0);
      const x = (0.12 + rng() * 0.76) * SIZE;
      const y = Y0 + (0.12 + rng() * 0.76) * SIZE * 1.14;
      c.fillStyle = i % 2 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.18)';
      c.beginPath();
      c.arc(x, y, 12 + rng() * 16, 0, TAU);
      c.fill();
    }

    // Dirt paths.
    c.strokeStyle = mm.path;
    c.lineWidth = 3.2;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    for (let i = 0; i < this.paths.length; i++) {
      c.save();
      c.setTransform(S, 0, 0, S, 0, Y0);
      smoothPolyline(c, this.paths[i]);
      c.stroke();
      c.restore();
    }

    // Flagstone pads.
    c.fillStyle = mm.patch;
    for (let i = 0; i < this.floorPatches.length; i++) {
      const e = this.floorPatches[i];
      c.beginPath();
      c.ellipse(e.x * S, Y0 + e.y * S, e.rx * S, e.ry * S, e.rot || 0, 0, TAU);
      c.fill();
    }

    // Props: walls/pillars stone, trees dark, fires amber.
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      const px = p.x * S, py = Y0 + p.y * S;
      if (p.fireType) {
        c.fillStyle = p.fireType === 'campfire' ? mm.campfire : mm.brazier;
        c.beginPath();
        c.arc(px, py, 1.9, 0, TAU);
        c.fill();
      } else if (p.ruinWall) {
        c.fillStyle = mm.wall;
        c.fillRect(px - 2.6, py - 1.2, 5.2, 2.4);
      } else if (p.key.indexOf('tree-') !== -1) {
        c.fillStyle = p.key === 'props/tree-dead' ? mm.deadTree : mm.tree;
        c.beginPath();
        c.arc(px, py, p.key === 'props/tree-oak' ? 2.8 : 2.1, 0, TAU);
        c.fill();
      } else if (p.key.indexOf('pillar') !== -1) {
        c.fillStyle = mm.pillar;
        c.fillRect(px - 1.3, py - 1.8, 2.6, 3.4);
      } else if (p.key.indexOf('boulders') !== -1) {
        c.fillStyle = mm.boulder;
        c.fillRect(px - 2, py - 1.4, 4, 2.8);
      }
    }

    // Extraction wards.
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      c.fillStyle = mm.zoneFill;
      c.strokeStyle = mm.zone;
      c.lineWidth = 1.3;
      c.beginPath();
      c.arc(z.x * S, Y0 + z.y * S, z.radius * S, 0, TAU);
      c.fill();
      c.stroke();
    }

    this.minimap = cv;
  };

  RS.World = World;
  RS.World.generate = function (seed, region, modifier) { return new World(seed, region, modifier); };
  RS.World.PLAY_MARGIN = PLAY_MARGIN;
})();

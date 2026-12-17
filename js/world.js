// Raidscape — raid world built from the Raidscape art pack.
// An angled 3/4 forest clearing: dark mossy grass, dirt paths, flagstone ruin
// yards, crumbling mossy walls and pillars, dense edge forest, scattered trees,
// boulders, campfires, braziers and baked vegetation + shadows. The ground is
// pre-rendered once into a world canvas; solid props are drawn y-sorted each
// frame with the actors so characters can pass behind walls and trees.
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

  // Winding dirt paths through the forest.
  const PATH_LINES = [
    [[1600, 168], [1660, 380], [1510, 640], [1690, 880], [1570, 1130], [1632, 1600]],
    [[1632, 1600], [1880, 1660], [2150, 1520], [2530, 1460], [2790, 1360], [3056, 1280]],
    [[1632, 1600], [1490, 1840], [1330, 2010], [1120, 2140], [896, 2272]],
    [[1510, 640], [1310, 560], [1050, 540], [810, 600], [610, 610]],
    [[1690, 880], [1960, 790], [2220, 670], [2490, 570]],
    [[1490, 1840], [1250, 1770], [950, 1760], [672, 1830]],
    [[1880, 1660], [2150, 1720], [2380, 1790], [2528, 1890]],
    [[2530, 1460], [2500, 1650], [2528, 1890]],
  ];

  // Hand-placed ruin fragments framing the spawn clearing (the Warden's Hall
  // is just north of it); these give the immediate phone view a strong ruin feel.
  const EXTRA_WALLS = [
    { key: 'props/ruin-wall-long', x: 1170, y: 1560, kind: 'long' },
    { key: 'props/ruin-wall-low', x: 1230, y: 1700, kind: 'low' },
    { key: 'props/ruin-wall-corner', x: 1320, y: 1820, kind: 'corner', flip: true },
    { key: 'props/ruin-wall-long', x: 2060, y: 1560, kind: 'long', flip: true },
    { key: 'props/ruin-wall-low', x: 2000, y: 1700, kind: 'low', flip: true },
    { key: 'props/ruin-wall-corner', x: 1910, y: 1820, kind: 'corner' },
  ];
  const EXTRA_PILLARS = [
    { key: 'props/ruin-pillar-tall', x: 1110, y: 1660, scale: PILLAR_TALL_SCALE },
    { key: 'props/ruin-pillar-tall', x: 2140, y: 1680, scale: PILLAR_TALL_SCALE },
    { key: 'props/ruin-pillar-short', x: 1250, y: 1460, scale: PILLAR_SHORT_SCALE },
    { key: 'props/ruin-pillar-short', x: 1990, y: 1470, scale: PILLAR_SHORT_SCALE },
  ];
  // Hand-placed trees around the clearing so the phone view always has framed forest.
  const EXTRA_TREES = [
    { key: 'props/tree-oak', x: 1090, y: 1540, scale: 0.46, r: 22 },
    { key: 'props/tree-pine', x: 2140, y: 1640, scale: 0.44, r: 12 },
    { key: 'props/tree-pine-2', x: 1260, y: 1880, scale: 0.46, r: 15 },
    { key: 'props/tree-oak', x: 2010, y: 1870, scale: 0.47, r: 23 },
    { key: 'props/tree-dead', x: 1380, y: 1420, scale: 0.42, r: 13 },
    { key: 'props/tree-pine', x: 1920, y: 1440, scale: 0.42, r: 12 },
  ];
  // Campfires: one right beside the spawn clearing, others near ruin yards.
  const CAMPFIRES = [
    { x: 1480, y: 1520, scale: 0.4 },
    { x: 1130, y: 640, scale: 0.38 },
    { x: 2380, y: 620, scale: 0.38 },
    { x: 840, y: 1840, scale: 0.38 },
    { x: 2700, y: 1920, scale: 0.38 },
    { x: 1790, y: 1180, scale: 0.36 },
  ];
  // Braziers mark ruin thresholds and extraction approaches.
  const BRAZIERS = [
    { x: 1385, y: 1370, scale: 0.38 },
    { x: 1880, y: 1380, scale: 0.38 },
    { x: 640, y: 860, scale: 0.36 },
    { x: 2860, y: 860, scale: 0.36 },
    { x: 640, y: 2150, scale: 0.36 },
    { x: 2860, y: 2180, scale: 0.36 },
    { x: 1620, y: 300, scale: 0.34 },
    { x: 2980, y: 1290, scale: 0.34 },
    { x: 920, y: 2250, scale: 0.34 },
  ];

  // ---------- small helpers ----------
  function dist(x0, y0, x1, y1) {
    return Math.hypot(x1 - x0, y1 - y0);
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
  function World(seed) {
    seed = (seed >>> 0) || 1;
    this.seed = seed;
    this.cols = COLS;
    this.rows = ROWS;
    this.tile = TILE;
    this.w = WW;
    this.h = WH;
    this.tiles = new Uint8Array(COLS * ROWS);
    this.props = [];
    this.colliders = [];
    this.spawn = { x: RS.SPAWN.x, y: RS.SPAWN.y };
    this.doors = [];
    this.containers = [];
    this.nodes = [];
    this.paths = PATH_LINES;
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

  World.prototype._treeBlocked = function (x, y, r, minTreeDist) {
    // Keep trees off ruin floors and away from the spawn / extraction wards.
    for (let i = 0; i < RS.BUILDINGS.length; i++) {
      const b = RS.BUILDINGS[i];
      const x0 = b.x0 * TILE - 55, y0 = b.y0 * TILE - 55;
      const x1 = (b.x1 + 1) * TILE + 55, y1 = (b.y1 + 1) * TILE + 55;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return true;
    }
    if (dist(x, y, this.spawn.x, this.spawn.y) < 260) return true;
    for (let i = 0; i < RS.ZONES.length; i++) {
      const z = RS.ZONES[i];
      if (dist(x, y, z.x, z.y) < z.radius + 110) return true;
    }
    if (this.isBlocked(x, y, r + 46)) return true;
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.x > x - minTreeDist && p.x < x + minTreeDist && p.y > y - minTreeDist && p.y < y + minTreeDist) {
        // Only reject against trees (canopies overlap heavily otherwise).
        if (p.key.indexOf('tree-') !== -1) return true;
      }
    }
    return false;
  };

  World.prototype._buildProps = function (seed) {
    const rng = U.mulberry32((seed ^ 0x2c1b3c6d) >>> 0);
    this._buildFloorPatches(rng);

    // ---- ruin yards built around the five building footprints ----
    for (let i = 0; i < RS.BUILDINGS.length; i++) {
      const b = RS.BUILDINGS[i];
      const rx0 = b.x0 * TILE;
      const ry0 = b.y0 * TILE;
      const rx1 = (b.x1 + 1) * TILE;
      const ry1 = (b.y1 + 1) * TILE;
      const rw = rx1 - rx0, rh = ry1 - ry0;
      const wallW = 512 * WALL_SCALE;

      // Top wall row: crumbling long walls with gaps.
      const topY = ry0 + 26;
      const startX = rx0 + wallW * 0.5;
      const endX = rx1 - wallW * 0.5;
      const step = wallW * 0.82;
      let placed = 0;
      for (let x = startX; x <= endX + 0.5; x += step) {
        const jitterX = x + (rng() - 0.5) * 22;
        const jitterY = topY + (rng() - 0.5) * 8;
        if (rng() < 0.24) continue;
        const isLow = rng() < 0.16;
        const key = isLow ? 'props/ruin-wall-low' : 'props/ruin-wall-long';
        this._addWall(key, jitterX, jitterY, WALL_SCALE * (isLow ? 0.94 : 1), isLow ? 'low' : 'long', {
          flip: rng() < 0.5,
        });
        placed++;
      }
      if (placed === 0) this._addWall('props/ruin-wall-long', (rx0 + rx1) / 2, topY, WALL_SCALE, 'long');

      // Corner towers at the top corners of the yard.
      this._addWall('props/ruin-wall-corner', rx0 + 46, ry0 + 44, WALL_SCALE * 1.02, 'corner', { flip: false });
      this._addWall('props/ruin-wall-corner', rx1 - 46, ry0 + 44, WALL_SCALE * 1.02, 'corner', { flip: true });

      // Tall pillars down both flanks (the bottom edge stays open so chests
      // tucked inside the ruin are never hidden behind walls).
      const sideY0 = ry0 + 170;
      const sideY1 = ry1 - 130;
      for (let y = sideY0; y <= sideY1; y += 148) {
        if (rng() < 0.62) {
          this._addPillar('props/ruin-pillar-tall', rx0 + 40 + (rng() - 0.5) * 10, y + (rng() - 0.5) * 16, PILLAR_TALL_SCALE);
        }
        if (rng() < 0.62) {
          this._addPillar('props/ruin-pillar-tall', rx1 - 40 + (rng() - 0.5) * 10, y + 30 + (rng() - 0.5) * 16, PILLAR_TALL_SCALE);
        }
      }
      // A short broken pillar near each front corner.
      if (rng() < 0.7) this._addPillar('props/ruin-pillar-short', rx0 + 72, ry1 - 26, PILLAR_SHORT_SCALE);
      if (rng() < 0.7) this._addPillar('props/ruin-pillar-short', rx1 - 72, ry1 - 26, PILLAR_SHORT_SCALE);

      // Mossy rubble boulders tucked around the ruin.
      const boulderSpots = [
        [rx0 - 34, ry0 + 92], [rx1 + 34, ry0 + 112], [rx0 - 26, ry1 - 70], [rx1 + 26, ry1 - 90],
      ];
      for (let k = 0; k < boulderSpots.length; k++) {
        if (rng() < 0.72) {
          this._addBoulder('props/rocks-mossy-boulders', boulderSpots[k][0] + (rng() - 0.5) * 30, boulderSpots[k][1] + (rng() - 0.5) * 24, 0.36 + rng() * 0.08, rng() < 0.5);
        }
      }
      this._lastRuin = { rx0: rx0, ry0: ry0, rx1: rx1, ry1: ry1, rw: rw, rh: rh };
    }

    // ---- hand-placed ruin fragments framing the spawn clearing ----
    for (let i = 0; i < EXTRA_WALLS.length; i++) {
      const w = EXTRA_WALLS[i];
      this._addWall(w.key, w.x, w.y, WALL_SCALE, w.kind, { flip: !!w.flip });
    }
    for (let i = 0; i < EXTRA_PILLARS.length; i++) {
      const p = EXTRA_PILLARS[i];
      this._addPillar(p.key, p.x, p.y, p.scale);
    }

    // ---- dense forest rim along the edges ----
    const borderKinds = [
      { key: 'props/tree-pine', r: 12 },
      { key: 'props/tree-pine-2', r: 15 },
      { key: 'props/tree-oak', r: 22 },
      { key: 'props/tree-dead', r: 13 },
    ];
    const rimY0 = BORDER_BAND * 0.55;
    const rimY1 = WH - BORDER_BAND * 0.55;
    const rimX0 = BORDER_BAND * 0.6;
    const rimX1 = WW - BORDER_BAND * 0.6;
    function rimTree(x, y) {
      const k = borderKinds[Math.floor(rng() * borderKinds.length)];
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

    // ---- hand-placed clearing trees ----
    for (let i = 0; i < EXTRA_TREES.length; i++) {
      const t = EXTRA_TREES[i];
      this._addTree(t.key, t.x, t.y, t.scale, t.r, rng() < 0.5);
    }

    // ---- scattered trees in the forest ----
    const scatterKinds = [
      { key: 'props/tree-pine', r: 11, s0: 0.38, s1: 0.48 },
      { key: 'props/tree-pine-2', r: 14, s0: 0.38, s1: 0.48 },
      { key: 'props/tree-oak', r: 21, s0: 0.42, s1: 0.5 },
      { key: 'props/tree-dead', r: 12, s0: 0.38, s1: 0.46 },
    ];
    const treeTargets = 40;
    let treesPlaced = 0;
    for (let a = 0; a < 700 && treesPlaced < treeTargets; a++) {
      const x = 140 + rng() * (WW - 280);
      const y = 140 + rng() * (WH - 280);
      const k = scatterKinds[Math.floor(rng() * scatterKinds.length)];
      if (this._treeBlocked(x, y, k.r, 104)) continue;
      const s = k.s0 + rng() * (k.s1 - k.s0);
      this._addTree(k.key, x, y, s, k.r, rng() < 0.5);
      treesPlaced++;
    }

    // ---- scattered mossy boulders ----
    let bouldersPlaced = 0;
    for (let a = 0; a < 260 && bouldersPlaced < 12; a++) {
      const x = 130 + rng() * (WW - 260);
      const y = 130 + rng() * (WH - 260);
      if (this._treeBlocked(x, y, 30, 100)) continue;
      if (this.isBlocked(x, y, 30)) continue;
      this._addBoulder('props/rocks-mossy-boulders', x, y, 0.36 + rng() * 0.12, rng() < 0.5);
      bouldersPlaced++;
    }

    // ---- campfires & braziers ----
    for (let i = 0; i < CAMPFIRES.length; i++) {
      const f = CAMPFIRES[i];
      this._addFire('props/campfire-stone-ring', f.x, f.y, f.scale, 'campfire', CAMPFIRE_ART_MUL);
    }
    for (let i = 0; i < BRAZIERS.length; i++) {
      const b = BRAZIERS[i];
      this._addFire('props/brazier', b.x, b.y, b.scale, 'brazier');
    }

    // Sorting list for drawing.
    const list = this.props.slice();
    list.sort(function (a, b) { return a.sortY - b.sortY; });
    this.sortedProps = list;
  };

  World.prototype._buildFloorPatches = function (rng) {
    const patches = [];
    // Ruin yards: irregular flagstone pads (two or three overlapping ellipses).
    for (let i = 0; i < RS.BUILDINGS.length; i++) {
      const b = RS.BUILDINGS[i];
      const x0 = b.x0 * TILE, y0 = b.y0 * TILE;
      const x1 = (b.x1 + 1) * TILE, y1 = (b.y1 + 1) * TILE;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + 18;
      const rw = x1 - x0, rh = y1 - y0;
      patches.push({ x: cx + (rng() - 0.5) * 30, y: cy + (rng() - 0.5) * 20, rx: rw * 0.3, ry: rh * 0.31, rot: (rng() - 0.5) * 0.28 });
      patches.push({ x: cx + rw * 0.14 * (rng() < 0.5 ? -1 : 1), y: cy + rh * 0.12, rx: rw * 0.21, ry: rh * 0.24, rot: (rng() - 0.5) * 0.5 });
      patches.push({ x: cx - rw * 0.1, y: cy - rh * 0.06, rx: rw * 0.23, ry: rh * 0.19, rot: (rng() - 0.5) * 0.5 });
    }
    // Extraction wards sit on stone pads.
    for (let i = 0; i < RS.ZONES.length; i++) {
      const z = RS.ZONES[i];
      patches.push({ x: z.x, y: z.y, rx: z.radius + 8, ry: z.radius + 8, rot: 0 });
    }
    // Spawn clearing + the chest flat beside it.
    patches.push({ x: 1770, y: 1790, rx: 168, ry: 112, rot: 0.12 });
    patches.push({ x: 1640, y: 1630, rx: 86, ry: 58, rot: 0 });
    // A few smaller flagstone outcrops in the woods.
    patches.push({ x: 1250, y: 620, rx: 108, ry: 74, rot: 0.4 });
    patches.push({ x: 2050, y: 1160, rx: 88, ry: 62, rot: -0.3 });
    patches.push({ x: 760, y: 1420, rx: 96, ry: 68, rot: 0.2 });
    patches.push({ x: 2560, y: 480, rx: 92, ry: 64, rot: 0.35 });
    patches.push({ x: 1500, y: 2080, rx: 102, ry: 70, rot: -0.25 });
    patches.push({ x: 2380, y: 2180, rx: 90, ry: 64, rot: 0.15 });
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
    this._paintShadows(c);
    this._paintLights(c);
    this.canvas = cv;
  };

  World.prototype._paintGround = function (c, rng) {
    // Mossy grass base.
    c.fillStyle = getPattern(c, TILE_GRASS, '#33472a');
    c.fillRect(0, 0, WW, WH);

    // Large soft patches to break the tile repetition and deepen the moss.
    for (let i = 0; i < 34; i++) {
      const x = rng() * WW, y = rng() * WH;
      const r = 170 + rng() * 240;
      const dark = rng() < 0.55;
      c.save();
      c.globalAlpha = dark ? 0.16 : 0.1;
      c.fillStyle = dark ? '#101d0a' : '#6f8c3c';
      c.beginPath();
      c.ellipse(x, y, r, r * 0.75, rng() * TAU, 0, TAU);
      c.fill();
      c.restore();
    }

    // Dirt paths (three passes for a soft feathered edge).
    const dirt = getPattern(c, TILE_DIRT, '#6b5a3c');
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
    const flag = getPattern(c, TILE_FLAG, '#7b7863');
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
    function inZone(x, y, pad) {
      for (let i = 0; i < RS.ZONES.length; i++) {
        const z = RS.ZONES[i];
        if (Math.hypot(x - z.x, y - z.y) < z.radius + pad) return true;
      }
      return false;
    }
    function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }

    // Decals scattered across the grass.
    const total = 1500;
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
      if (roll < 0.44) key = pick(DECAL_TUFTS);
      else if (roll < 0.74) key = pick(DECAL_MIXED);
      else key = pick(DECAL_WHITE);
      draw(c, key, x, y, 0.3 + rng() * 0.42, { flip: rng() < 0.5 });
    }

    // Medium vegetation (flower patches, ferns, grass clumps, bushes) baked in.
    let weightSum = 0;
    for (let i = 0; i < COVER_KEYS.length; i++) weightSum += COVER_KEYS[i].weight;
    let placed = 0, tries = 0;
    while (placed < 300 && tries < 900) {
      tries++;
      const x = 40 + rng() * (WW - 80);
      const y = 40 + rng() * (WH - 80);
      if (inZone(x, y, 10) || this.onFlagstone(x, y)) continue;
      // avoid heavily overlapping ruin wall bases
      if (this.isNearRuinWall(x, y, 30)) continue;
      let r = rng() * weightSum, pickIdx = COVER_KEYS.length - 1;
      for (let k = 0; k < COVER_KEYS.length; k++) {
        r -= COVER_KEYS[k].weight;
        if (r <= 0) { pickIdx = k; break; }
      }
      const ck = COVER_KEYS[pickIdx];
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

    // Deep forest rim, then the mossy playable field.
    c.fillStyle = '#111d12';
    c.fillRect(0, 0, SIZE, SIZE);
    c.fillStyle = '#34462a';
    c.fillRect(PLAY_MARGIN * S, Y0 + PLAY_MARGIN * S, (WW - PLAY_MARGIN * 2) * S, (WH - PLAY_MARGIN * 2) * S);

    // Soft moss variation.
    for (let i = 0; i < 12; i++) {
      const rng = U.mulberry32((this.seed + 17 * i) >>> 0);
      const x = (0.12 + rng() * 0.76) * SIZE;
      const y = Y0 + (0.12 + rng() * 0.76) * SIZE * 1.14;
      c.fillStyle = i % 2 ? 'rgba(74,96,52,0.5)' : 'rgba(24,36,18,0.45)';
      c.beginPath();
      c.arc(x, y, 12 + rng() * 16, 0, TAU);
      c.fill();
    }

    // Dirt paths.
    c.strokeStyle = 'rgba(186,158,108,0.78)';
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
    c.fillStyle = 'rgba(146,140,118,0.72)';
    for (let i = 0; i < this.floorPatches.length; i++) {
      const e = this.floorPatches[i];
      c.beginPath();
      c.ellipse(e.x * S, Y0 + e.y * S, e.rx * S, e.ry * S, e.rot || 0, 0, TAU);
      c.fill();
    }

    // Props: walls/pillars light stone, trees deep green, fires amber.
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      const px = p.x * S, py = Y0 + p.y * S;
      if (p.fireType) {
        c.fillStyle = p.fireType === 'campfire' ? '#ff9d44' : '#ffd27a';
        c.beginPath();
        c.arc(px, py, 1.9, 0, TAU);
        c.fill();
      } else if (p.ruinWall) {
        c.fillStyle = '#c9bda0';
        c.fillRect(px - 2.6, py - 1.2, 5.2, 2.4);
      } else if (p.key.indexOf('tree-') !== -1) {
        c.fillStyle = p.key === 'props/tree-dead' ? '#4b5640' : '#26391d';
        c.beginPath();
        c.arc(px, py, p.key === 'props/tree-oak' ? 2.8 : 2.1, 0, TAU);
        c.fill();
      } else if (p.key.indexOf('pillar') !== -1) {
        c.fillStyle = '#b9b09a';
        c.fillRect(px - 1.3, py - 1.8, 2.6, 3.4);
      } else if (p.key.indexOf('boulders') !== -1) {
        c.fillStyle = '#8a8978';
        c.fillRect(px - 2, py - 1.4, 4, 2.8);
      }
    }

    // Extraction wards.
    for (let i = 0; i < RS.ZONES.length; i++) {
      const z = RS.ZONES[i];
      c.fillStyle = 'rgba(150,220,170,0.28)';
      c.strokeStyle = '#a8e6b4';
      c.lineWidth = 1.3;
      c.beginPath();
      c.arc(z.x * S, Y0 + z.y * S, z.radius * S, 0, TAU);
      c.fill();
      c.stroke();
    }

    this.minimap = cv;
  };

  RS.World = World;
  RS.World.generate = function (seed) { return new World(seed); };
  RS.World.PLAY_MARGIN = PLAY_MARGIN;
})();

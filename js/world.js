// Raidscape — raid map: tile grid, props, collision and pre-rendered art.
// Dark-fantasy dungeon/ruins/crypt art pass: mossy flagstones, cobbled courtyards,
// cracked runed stone walls, iron-bound crypt grates and arcane sigil pads.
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

  const DIMS = {
    container: [116, 54],
    crate: [44, 44],
    barrel: [34, 34],
    barrier: [84, 20],
    wreck: [104, 54],
    pipe: [150, 24],
    tank: [60, 60],
  };

  // Fantasy display names for the raid structures. The data table keeps its
  // original building ids; the floor inscriptions read as crypt / ruin names.
  const BUILDING_LABELS = {
    'WAREHOUSE 04': 'THE RELIQUARY',
    'FOUNDRY': 'THE FORGE',
    'OPS // CONTROL': 'CRYPT OF OMENS',
    'DEPOT 02': 'THE VAULT',
    'MOTOR POOL': 'THE ARMORY',
  };
  const BUILDING_LABELS_BY_INDEX = ['THE RELIQUARY', 'THE FORGE', 'CRYPT OF OMENS', 'THE VAULT', 'THE ARMORY'];

  // ---------- helpers ----------
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.min(255, Math.round(r * f));
    g = Math.min(255, Math.round(g * f));
    b = Math.min(255, Math.round(b * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function distPointBox(px, py, b) {
    const dx = px < b.x0 ? b.x0 - px : (px > b.x1 ? px - b.x1 : 0);
    const dy = py < b.y0 ? b.y0 - py : (py > b.y1 ? py - b.y1 : 0);
    return Math.hypot(dx, dy);
  }

  function propBox(p) {
    return { x0: p.x - p.w / 2, y0: p.y - p.h / 2, x1: p.x + p.w / 2, y1: p.y + p.h / 2 };
  }

  // Small carved rune strokes shared by walls, thresholds, sigils and props.
  function runePath(c, cx, cy, s, v) {
    const m = ((Math.floor(v) % 8) + 8) % 8;
    c.beginPath();
    if (m === 0) {
      c.moveTo(cx, cy - s); c.lineTo(cx, cy + s);
      c.moveTo(cx, cy - s * 0.5); c.lineTo(cx - s * 0.8, cy);
      c.moveTo(cx, cy - s * 0.5); c.lineTo(cx + s * 0.8, cy);
    } else if (m === 1) {
      c.moveTo(cx, cy - s); c.lineTo(cx + s * 0.8, cy); c.lineTo(cx, cy + s); c.lineTo(cx - s * 0.8, cy);
      c.closePath();
      c.moveTo(cx, cy - s); c.lineTo(cx, cy + s);
    } else if (m === 2) {
      c.moveTo(cx - s * 0.8, cy - s * 0.7); c.lineTo(cx, cy + s * 0.2); c.lineTo(cx + s * 0.8, cy - s * 0.7);
      c.moveTo(cx, cy + s * 0.2); c.lineTo(cx, cy + s);
    } else if (m === 3) {
      c.moveTo(cx - s * 0.7, cy - s * 0.8); c.lineTo(cx + s * 0.7, cy + s * 0.8);
      c.moveTo(cx + s * 0.7, cy - s * 0.8); c.lineTo(cx - s * 0.7, cy + s * 0.8);
      c.moveTo(cx - s * 0.8, cy); c.lineTo(cx + s * 0.8, cy);
    } else if (m === 4) {
      c.arc(cx, cy - s * 0.3, s * 0.45, 0, U.TAU);
      c.moveTo(cx - s * 0.45, cy - s * 0.3); c.lineTo(cx - s * 0.45, cy + s);
      c.moveTo(cx + s * 0.45, cy - s * 0.3); c.lineTo(cx + s * 0.45, cy + s);
    } else if (m === 5) {
      c.moveTo(cx - s * 0.7, cy + s); c.lineTo(cx + s * 0.7, cy - s * 0.6);
      c.lineTo(cx - s * 0.7, cy - s * 0.2); c.lineTo(cx + s * 0.7, cy + s * 0.4);
    } else if (m === 6) {
      c.moveTo(cx, cy - s); c.lineTo(cx, cy + s);
      c.moveTo(cx - s * 0.8, cy - s * 0.5); c.lineTo(cx + s * 0.8, cy - s * 0.5);
      c.moveTo(cx - s * 0.8, cy - s * 0.5); c.lineTo(cx - s * 0.8, cy - s * 0.1);
    } else {
      c.moveTo(cx, cy - s); c.lineTo(cx + s * 0.85, cy + s * 0.4); c.lineTo(cx - s * 0.85, cy + s * 0.4);
      c.closePath();
      c.moveTo(cx, cy + s * 0.4); c.lineTo(cx, cy + s);
    }
  }

  function drawRuneGlyph(c, cx, cy, s, v, color, lw) {
    c.save();
    c.translate(0.8, 0.8);
    c.strokeStyle = 'rgba(4,3,8,0.6)';
    c.lineWidth = lw + 0.5;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    runePath(c, cx, cy, s, v);
    c.stroke();
    c.restore();
    c.save();
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    runePath(c, cx, cy, s, v);
    c.stroke();
    c.restore();
  }

  function makeProp(type, x, y, vertical, rng) {
    const d = DIMS[type] || [40, 40];
    const baseW = d[0], baseH = d[1];
    const p = {
      type: type, x: x, y: y, vertical: !!vertical,
      baseW: baseW, baseH: baseH,
      w: vertical ? baseH : baseW,
      h: vertical ? baseW : baseH,
      r: 0, color: null, code: null,
      seed: (Math.floor(rng() * 1e9)) >>> 0,
    };
    if (type === 'barrel') {
      p.r = 17; p.w = 34; p.h = 34;
      const roll = rng();
      p.color = roll < 0.6 ? '#ff8a3c' : (roll < 0.85 ? '#9a72e6' : '#ffc06a');
    } else if (type === 'tank') {
      p.r = 30; p.w = 60; p.h = 60;
    } else if (type === 'container') {
      p.color = RS.CONTAINER_COLORS[Math.floor(rng() * RS.CONTAINER_COLORS.length)];
      p.code = 'RS-' + (1000 + Math.floor(rng() * 9000));
    } else if (type === 'crate') {
      p.color = rng() < 0.5 ? '#5c5546' : '#4f4b5e';
    }
    p.br = Math.hypot(p.w, p.h) / 2;
    return p;
  }

  function pickWeighted(table, rng) {
    let total = 0;
    for (let i = 0; i < table.length; i++) total += table[i][1];
    let r = rng() * total;
    for (let i = 0; i < table.length; i++) {
      r -= table[i][1];
      if (r <= 0) return table[i][0];
    }
    return table[table.length - 1][0];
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

  World.prototype.isBlocked = function (x, y, r) {
    const tiles = this.tiles;
    const tx0 = Math.floor((x - r) / TILE), tx1 = Math.floor((x + r) / TILE);
    const ty0 = Math.floor((y - r) / TILE), ty1 = Math.floor((y + r) / TILE);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) ? T.WALL : tiles[ty * COLS + tx];
        if (t !== T.WALL) continue;
        const cx = U.clamp(x, tx * TILE, (tx + 1) * TILE);
        const cy = U.clamp(y, ty * TILE, (ty + 1) * TILE);
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy < r * r) return true;
      }
    }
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

  // ---------------------------------------------------------------- map
  World.prototype._buildMap = function (seed) {
    const tiles = this.tiles;

    function noise(x, y) {
      const xi = Math.floor(x), yi = Math.floor(y);
      const xf = x - xi, yf = y - yi;
      const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      const a = U.hash2(xi, yi, seed);
      const b = U.hash2(xi + 1, yi, seed);
      const c = U.hash2(xi, yi + 1, seed);
      const d = U.hash2(xi + 1, yi + 1, seed);
      return U.lerp(U.lerp(a, b, u), U.lerp(c, d, u), v);
    }

    const spawnT = { x: RS.SPAWN.x / TILE, y: RS.SPAWN.y / TILE };

    // 1. Base ground: cobbled courtyard stone with worn flagstone around ruins
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        let t = T.ASPHALT;
        const n = noise(x * 0.17, y * 0.17);
        const n2 = noise(x * 0.41 + 31, y * 0.41 + 7);
        let nearB = false;
        for (let i = 0; i < RS.BUILDINGS.length; i++) {
          const b = RS.BUILDINGS[i];
          if (x >= b.x0 - 2 && x <= b.x1 + 2 && y >= b.y0 - 2 && y <= b.y1 + 2) { nearB = true; break; }
        }
        if (nearB) t = T.CONCRETE;
        else if (n > 0.63 && n2 > 0.32) t = T.RUBBLE;
        // drop-site flagstones
        if (U.dist(x + 0.5, y + 0.5, spawnT.x, spawnT.y) < 3.4) t = T.CONCRETE;
        tiles[y * COLS + x] = t;
      }
    }

    // Ritual pads sit on worn flagstone clearings
    for (let i = 0; i < RS.ZONES.length; i++) {
      const z = RS.ZONES[i];
      const cx = z.x / TILE, cy = z.y / TILE;
      const rr = (z.radius + 28) / TILE;
      for (let y = Math.floor(cy - rr); y <= Math.ceil(cy + rr); y++) {
        for (let x = Math.floor(cx - rr); x <= Math.ceil(cx + rr); x++) {
          if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
          if (U.dist(x + 0.5, y + 0.5, cx, cy) <= rr) tiles[y * COLS + x] = T.CONCRETE;
        }
      }
    }

    // 2. Perimeter wall with extraction gate openings
    for (let x = 0; x < COLS; x++) {
      tiles[x] = T.WALL;
      tiles[(ROWS - 1) * COLS + x] = T.WALL;
    }
    for (let y = 0; y < ROWS; y++) {
      tiles[y * COLS] = T.WALL;
      tiles[y * COLS + COLS - 1] = T.WALL;
    }
    for (let i = 0; i < RS.BORDER_OPENINGS.length; i++) {
      const op = RS.BORDER_OPENINGS[i];
      if (op.side === 'top') {
        for (let x = op.from; x <= op.to; x++) tiles[x] = T.CONCRETE;
      } else if (op.side === 'bottom') {
        for (let x = op.from; x <= op.to; x++) tiles[(ROWS - 1) * COLS + x] = T.CONCRETE;
      } else if (op.side === 'right') {
        for (let y = op.from; y <= op.to; y++) tiles[y * COLS + COLS - 1] = T.CONCRETE;
      }
    }

    // 3. Buildings
    for (let i = 0; i < RS.BUILDINGS.length; i++) {
      const b = RS.BUILDINGS[i];
      const floor = b.floor !== undefined ? b.floor : T.CONCRETE;
      for (let y = b.y0; y <= b.y1; y++) {
        for (let x = b.x0; x <= b.x1; x++) {
          const edge = x === b.x0 || x === b.x1 || y === b.y0 || y === b.y1;
          tiles[y * COLS + x] = edge ? T.WALL : floor;
        }
      }
      for (let d = 0; d < b.doors.length; d++) {
        const dx = b.doors[d][0], dy = b.doors[d][1];
        tiles[dy * COLS + dx] = T.CONCRETE;
        this.doors.push({ x: (dx + 0.5) * TILE, y: (dy + 0.5) * TILE });
      }
    }
  };

  // ---------------------------------------------------------------- props
  World.prototype._buildProps = function (seed) {
    const rng = U.mulberry32(seed ^ 0x2c1b3c6d);
    const props = this.props;
    const self = this;

    function canPlace(p, o) {
      const wallPad = o.wallPad;
      const bx = propBox(p);
      const tx0 = Math.floor((bx.x0 - wallPad) / TILE);
      const tx1 = Math.floor((bx.x1 + wallPad) / TILE);
      const ty0 = Math.floor((bx.y0 - wallPad) / TILE);
      const ty1 = Math.floor((bx.y1 + wallPad) / TILE);
      if (tx0 < 1 || ty0 < 1 || tx1 >= COLS - 1 || ty1 >= ROWS - 1) return false;
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          if (self.tiles[ty * COLS + tx] === T.WALL) return false;
        }
      }
      for (let i = 0; i < self.doors.length; i++) {
        if (distPointBox(self.doors[i].x, self.doors[i].y, bx) < o.doorPad) return false;
      }
      for (let i = 0; i < RS.ZONES.length; i++) {
        const z = RS.ZONES[i];
        if (distPointBox(z.x, z.y, bx) < z.radius + o.zonePad) return false;
      }
      if (distPointBox(self.spawn.x, self.spawn.y, bx) < o.spawnPad) return false;
      const g = o.gap / 2;
      for (let i = 0; i < props.length; i++) {
        const q = props[i];
        if (p.x + p.w / 2 + g > q.x - q.w / 2 - g && p.x - p.w / 2 - g < q.x + q.w / 2 + g &&
            p.y + p.h / 2 + g > q.y - q.h / 2 - g && p.y - p.h / 2 - g < q.y + q.h / 2 + g) return false;
      }
      return true;
    }

    // Interior cover (hand-placed)
    const inOpts = { wallPad: 8, gap: 16, doorPad: 38, zonePad: 10, spawnPad: 20 };
    for (let i = 0; i < RS.INTERIOR_PROPS.length; i++) {
      const it = RS.INTERIOR_PROPS[i];
      const p = makeProp(it[0], it[1], it[2], it[3], rng);
      if (canPlace(p, inOpts)) props.push(p);
    }

    // Outdoor clusters
    const outOpts = { wallPad: 24, gap: 28, doorPad: 96, zonePad: 46, spawnPad: 70 };
    const mainTable = [['container', 30], ['wreck', 14], ['tank', 8], ['pipe', 10], ['barrier', 20], ['crate', 10], ['barrel', 8]];
    const compTable = [['crate', 30], ['barrel', 30], ['barrier', 24], ['pipe', 8], ['container', 8]];
    const mx = TILE * 2.2, my = TILE * 2.2;
    const mw = WW - TILE * 4.4, mh = WH - TILE * 4.4;

    for (let i = 0; i < 36; i++) {
      for (let a = 0; a < 60; a++) {
        const x = mx + rng() * mw;
        const y = my + rng() * mh;
        const type = pickWeighted(mainTable, rng);
        const p = makeProp(type, x, y, rng() < 0.5, rng);
        if (!canPlace(p, outOpts)) continue;
        props.push(p);
        const n = 1 + Math.floor(rng() * 3);
        for (let k = 0; k < n; k++) {
          const ang = rng() * U.TAU;
          const dd = 62 + rng() * 74;
          const ct = pickWeighted(compTable, rng);
          const cp = makeProp(ct, p.x + Math.cos(ang) * dd, p.y + Math.sin(ang) * dd, rng() < 0.5, rng);
          if (canPlace(cp, outOpts)) props.push(cp);
        }
        break;
      }
    }

    // Scattered singles
    const singleTable = [['crate', 26], ['barrel', 26], ['barrier', 20], ['container', 10], ['pipe', 8], ['wreck', 6], ['tank', 4]];
    const smx = TILE * 2.0, smy = TILE * 2.0;
    const smw = WW - TILE * 4.0, smh = WH - TILE * 4.0;
    for (let i = 0; i < 50; i++) {
      for (let a = 0; a < 40; a++) {
        const x = smx + rng() * smw;
        const y = smy + rng() * smh;
        const p = makeProp(pickWeighted(singleTable, rng), x, y, rng() < 0.5, rng);
        if (canPlace(p, outOpts)) { props.push(p); break; }
      }
    }
  };

  World.prototype._buildColliders = function () {
    const cols = this.colliders;
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.type === 'barrel' || p.type === 'tank') cols.push({ x: p.x, y: p.y, r: p.r });
      else cols.push({ x: p.x, y: p.y, w: p.w, h: p.h, br: p.br });
    }
  };

  // ------------------------------------------------------------ prerender
  World.prototype._prerender = function () {
    const cv = document.createElement('canvas');
    cv.width = WW;
    cv.height = WH;
    const c = cv.getContext('2d');
    const rng = U.mulberry32(this.seed ^ 0x51ed270b);
    this._drawGround(c, rng);
    this._drawGroundDetails(c, rng);
    this._drawWallShadows(c);
    this._drawProps(c);
    this._drawWalls(c);
    this._drawLamps(c);
    this.canvas = cv;
  };

  World.prototype._drawGround = function (c, rng) {
    const tiles = this.tiles;
    // Base fills per tile: cobbled stone, worn flagstone, bone-dust debris, dark crypt grates.
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = tiles[y * COLS + x];
        const px = x * TILE, py = y * TILE;
        const v = Math.floor(rng() * 9) - 4;
        let col;
        if (t === T.CONCRETE) col = 'rgb(' + (43 + v) + ',' + (42 + v) + ',' + (57 + v) + ')';
        else if (t === T.RUBBLE) col = 'rgb(' + (33 + v) + ',' + (29 + v) + ',' + (40 + v) + ')';
        else if (t === T.GRATE) col = 'rgb(' + (9 + v) + ',' + (8 + v) + ',' + (16 + v) + ')';
        else col = 'rgb(' + (24 + v) + ',' + (22 + v) + ',' + (35 + v) + ')';
        c.fillStyle = col;
        c.fillRect(px, py, TILE + 1, TILE + 1);
      }
    }
    // Soft tonal blotches: shadow pools, moss tint and faint arcane mist break the tile grid
    for (let i = 0; i < 90; i++) {
      const x = rng() * WW, y = rng() * WH, r = 70 + rng() * 190;
      const kind = rng();
      let col0, col1;
      if (kind < 0.58) { col0 = 'rgba(0,0,0,0.16)'; col1 = 'rgba(0,0,0,0)'; }
      else if (kind < 0.82) { col0 = 'rgba(66,112,72,0.055)'; col1 = 'rgba(66,112,72,0)'; }
      else { col0 = 'rgba(132,96,198,0.05)'; col1 = 'rgba(132,96,198,0)'; }
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, col0);
      g.addColorStop(1, col1);
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Tile-level detail: flagstone slabs, cobbles, iron crypt grates, bone-dust rubble
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = tiles[y * COLS + x];
        const px = x * TILE, py = y * TILE;
        const h = U.hash2(x, y, this.seed ^ 0x9e37);
        if (t === T.CONCRETE) {
          // worn flagstone slabs (2x2 per tile) with mortar joints
          for (let ry = 0; ry < 2; ry++) {
            for (let rx = 0; rx < 2; rx++) {
              const sx = px + rx * 32, sy = py + ry * 32;
              const tone = 0.8 + rng() * 0.4;
              const warm = rng() < 0.35;
              const cr = Math.round((warm ? 49 : 44) * tone);
              const cg2 = Math.round((warm ? 45 : 43) * tone);
              const cb = Math.round((warm ? 56 : 63) * tone);
              U.roundRect(c, sx + 1.4, sy + 1.4, 30.2, 30.2, 3);
              c.fillStyle = 'rgb(' + cr + ',' + cg2 + ',' + cb + ')';
              c.fill();
              // worn bevel highlight and shadow
              c.strokeStyle = 'rgba(255,255,255,0.06)';
              c.lineWidth = 1;
              c.beginPath(); c.moveTo(sx + 4, sy + 2.4); c.lineTo(sx + 28, sy + 2.4); c.stroke();
              c.strokeStyle = 'rgba(0,0,0,0.3)';
              c.beginPath(); c.moveTo(sx + 3, sy + 29.6); c.lineTo(sx + 29, sy + 29.6); c.stroke();
            }
          }
          // cracks across some flagstones
          if (h < 0.28) {
            c.strokeStyle = 'rgba(8,6,14,0.45)';
            c.lineWidth = 1.2;
            const cx = px + 8 + ((h * 7) % 1) * 46;
            c.beginPath();
            c.moveTo(cx, py + 6);
            c.lineTo(cx + 4, py + 20);
            c.lineTo(cx - 1, py + 33);
            c.stroke();
          }
          // moss creeping over some slabs
          if (rng() < 0.24) {
            const mx = px + 6 + rng() * 52, my = py + 8 + rng() * 48;
            c.fillStyle = 'rgba(66,104,66,0.28)';
            c.beginPath(); c.ellipse(mx, my, 5 + rng() * 6, 3 + rng() * 4, rng() * 3, 0, U.TAU); c.fill();
          }
        } else if (t === T.ASPHALT) {
          // cobblestones (3x3) set in dark mortar
          for (let ry = 0; ry < 3; ry++) {
            for (let rx = 0; rx < 3; rx++) {
              const ox = px + rx * 21.33 + (rng() * 1.6 - 0.8);
              const oy = py + ry * 21.33 + (rng() * 1.6 - 0.8);
              const tone = 0.78 + rng() * 0.5;
              const cr = Math.round((38 + rng() * 10) * tone);
              const cg2 = Math.round((36 + rng() * 8) * tone);
              const cb = Math.round((50 + rng() * 12) * tone);
              U.roundRect(c, ox + 1, oy + 1, 19.4, 19.4, 6);
              c.fillStyle = 'rgb(' + cr + ',' + cg2 + ',' + cb + ')';
              c.fill();
              c.strokeStyle = 'rgba(255,255,255,0.07)';
              c.lineWidth = 1;
              c.beginPath(); c.moveTo(ox + 5, oy + 2.6); c.lineTo(ox + 15, oy + 2.6); c.stroke();
              c.strokeStyle = 'rgba(0,0,0,0.24)';
              c.lineWidth = 1.2;
              U.roundRect(c, ox + 1, oy + 1, 19.4, 19.4, 6); c.stroke();
            }
          }
          // mossy cobble seams
          if (rng() < 0.3) {
            c.fillStyle = 'rgba(64,100,66,0.24)';
            c.beginPath(); c.ellipse(px + 8 + rng() * 46, py + 8 + rng() * 46, 5 + rng() * 6, 3 + rng() * 3, rng() * 3, 0, U.TAU); c.fill();
          }
        } else if (t === T.GRATE) {
          // iron-bound crypt grate over a dark shaft with a faint arcane glimmer
          const vg = c.createRadialGradient(px + TILE / 2, py + TILE / 2, 2, px + TILE / 2, py + TILE / 2, 30);
          vg.addColorStop(0, 'rgba(110,72,190,0.20)');
          vg.addColorStop(1, 'rgba(40,20,80,0)');
          c.fillStyle = vg;
          c.fillRect(px + 6, py + 6, TILE - 12, TILE - 12);
          // iron frame
          c.fillStyle = '#2d283b';
          c.fillRect(px + 1, py + 1, TILE - 2, 7);
          c.fillRect(px + 1, py + TILE - 8, TILE - 2, 7);
          c.fillRect(px + 1, py + 8, 7, TILE - 16);
          c.fillRect(px + TILE - 8, py + 8, 7, TILE - 16);
          c.fillStyle = 'rgba(160,145,195,0.36)';
          c.fillRect(px + 2, py + 2, TILE - 4, 1.8);
          c.fillRect(px + 9, py + 9, 1.6, TILE - 18);
          // iron bars
          for (let i = 0; i < 5; i++) {
            const bx = px + 15 + i * 8.6;
            c.fillStyle = '#3c3650';
            c.fillRect(bx, py + 8, 4.2, TILE - 16);
            c.fillStyle = 'rgba(160,145,195,0.34)';
            c.fillRect(bx, py + 8, 1.4, TILE - 16);
            c.fillStyle = 'rgba(6,4,12,0.5)';
            c.fillRect(bx + 3, py + 8, 1.2, TILE - 16);
          }
          // rivets on frame corners
          const rivets = [[7, 7], [TILE - 7, 7], [7, TILE - 7], [TILE - 7, TILE - 7]];
          for (let k = 0; k < 4; k++) {
            c.fillStyle = 'rgba(8,6,14,0.8)';
            c.beginPath(); c.arc(px + rivets[k][0], py + rivets[k][1], 2.4, 0, U.TAU); c.fill();
            c.fillStyle = 'rgba(190,175,225,0.4)';
            c.beginPath(); c.arc(px + rivets[k][0] - 0.7, py + rivets[k][1] - 0.7, 0.9, 0, U.TAU); c.fill();
          }
          // faint rune glint in the shaft below
          c.fillStyle = 'rgba(176,140,255,0.28)';
          c.beginPath(); c.ellipse(px + 38, py + 44, 2.2, 3.6, 0, 0, U.TAU); c.fill();
          c.strokeStyle = 'rgba(8,6,14,0.5)';
          c.lineWidth = 1.4;
          c.beginPath(); c.moveTo(px + 20, py + 40); c.lineTo(px + 24, py + 46); c.lineTo(px + 20, py + 50); c.stroke();
        } else if (t === T.RUBBLE) {
          // bone-dust and shattered stone debris
          for (let k = 0; k < 5; k++) {
            const sx = px + 6 + rng() * (TILE - 12);
            const sy = py + 6 + rng() * (TILE - 12);
            const sr = 2 + rng() * 4;
            const stone = rng() < 0.55;
            c.fillStyle = stone ? 'rgba(86,80,108,0.55)' : 'rgba(14,11,20,0.55)';
            c.beginPath();
            c.ellipse(sx, sy, sr * 1.3, sr, rng() * 3, 0, U.TAU);
            c.fill();
            if (stone && rng() < 0.4) {
              c.fillStyle = 'rgba(190,180,215,0.22)';
              c.beginPath();
              c.ellipse(sx - sr * 0.3, sy - sr * 0.4, sr * 0.5, sr * 0.35, rng() * 3, 0, U.TAU);
              c.fill();
            }
          }
          // pale bone shards
          c.lineCap = 'round';
          for (let k = 0; k < 3; k++) {
            if (rng() < 0.55) continue;
            const bx2 = px + 8 + rng() * (TILE - 16);
            const by2 = py + 8 + rng() * (TILE - 16);
            c.strokeStyle = 'rgba(208,196,170,0.38)';
            c.lineWidth = 1.6 + rng() * 1.2;
            c.beginPath();
            c.moveTo(bx2, by2);
            c.lineTo(bx2 + 4 + rng() * 5, by2 + (rng() - 0.5) * 5);
            c.stroke();
          }
          c.lineCap = 'butt';
          // bone-dust specks
          c.fillStyle = 'rgba(190,176,152,0.20)';
          for (let k = 0; k < 4; k++) {
            c.beginPath();
            c.arc(px + 5 + rng() * (TILE - 10), py + 5 + rng() * (TILE - 10), 0.8 + rng() * 1.1, 0, U.TAU);
            c.fill();
          }
        }
      }
    }
  };

  World.prototype._drawGroundDetails = function (c, rng) {
    const tiles = this.tiles;
    const walkable = function (px, py) {
      if (px < 0 || py < 0 || px >= WW || py >= WH) return false;
      return tiles[Math.floor(py / TILE) * COLS + Math.floor(px / TILE)] !== T.WALL;
    };

    // Damp moss and ash stains
    for (let i = 0; i < 30; i++) {
      const x = rng() * WW, y = rng() * WH;
      if (!walkable(x, y)) continue;
      c.save();
      c.translate(x, y);
      const parts = 3 + Math.floor(rng() * 3);
      for (let k = 0; k < parts; k++) {
        const moss = rng() < 0.6;
        c.fillStyle = moss ? 'rgba(58,92,54,' + (0.12 + rng() * 0.12) + ')' : 'rgba(10,8,16,' + (0.18 + rng() * 0.12) + ')';
        c.beginPath();
        c.ellipse((rng() - 0.5) * 34, (rng() - 0.5) * 26, 12 + rng() * 22, 8 + rng() * 14, rng() * 3, 0, U.TAU);
        c.fill();
      }
      c.restore();
    }

    // Stagnant pools — dark water with a faint arcane sheen
    for (let i = 0; i < 26; i++) {
      const x = rng() * WW, y = rng() * WH;
      if (!walkable(x, y)) continue;
      const rx = 28 + rng() * 44, ry = rx * (0.42 + rng() * 0.26), rot = (rng() - 0.5) * 0.7;
      c.save();
      c.translate(x, y);
      c.rotate(rot);
      const g = c.createRadialGradient(0, 0, 2, 0, 0, rx);
      g.addColorStop(0, 'rgba(24,42,58,0.52)');
      g.addColorStop(0.72, 'rgba(14,24,36,0.40)');
      g.addColorStop(1, 'rgba(10,16,26,0.04)');
      c.fillStyle = g;
      c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, U.TAU); c.fill();
      c.strokeStyle = 'rgba(130,150,220,0.12)';
      c.lineWidth = 1.5;
      c.beginPath(); c.ellipse(0, 0, rx * 0.92, ry * 0.9, 0, 0.1 * Math.PI, 0.9 * Math.PI); c.stroke();
      c.strokeStyle = 'rgba(176,160,255,0.15)';
      c.lineWidth = 2;
      c.beginPath(); c.ellipse(-rx * 0.25, -ry * 0.22, rx * 0.34, ry * 0.24, 0, Math.PI * 1.05, Math.PI * 1.7); c.stroke();
      c.fillStyle = 'rgba(180,150,255,0.16)';
      c.beginPath(); c.ellipse(rx * 0.25, ry * 0.14, rx * 0.12, ry * 0.1, 0, 0, U.TAU); c.fill();
      c.restore();
    }

    // Stone cracks
    for (let i = 0; i < 130; i++) {
      let x = rng() * WW, y = rng() * WH;
      if (!walkable(x, y)) continue;
      let ang = rng() * U.TAU;
      const segs = 3 + Math.floor(rng() * 5);
      c.beginPath();
      c.moveTo(x, y);
      for (let s = 0; s < segs; s++) {
        ang += (rng() - 0.5) * 1.3;
        x += Math.cos(ang) * (10 + rng() * 22);
        y += Math.sin(ang) * (10 + rng() * 22);
        c.lineTo(x, y);
      }
      c.strokeStyle = 'rgba(8,6,14,' + (0.3 + rng() * 0.2) + ')';
      c.lineWidth = 1 + rng() * 1.2;
      c.stroke();
    }

    // Ancient rune-bound causeway lines — worn copper inlay crossing the ruins
    c.save();
    c.strokeStyle = 'rgba(202,168,104,0.16)';
    c.lineWidth = 4;
    c.setLineDash([38, 30]);
    c.beginPath(); c.moveTo(150, 1536); c.lineTo(WW - 150, 1536); c.stroke();
    c.strokeStyle = 'rgba(202,168,104,0.13)';
    c.beginPath(); c.moveTo(1216, 150); c.lineTo(1216, WH - 150); c.stroke();
    c.setLineDash([]);
    // worn rune marks along the causeway
    for (let x = 190; x < WW - 190; x += 128) {
      drawRuneGlyph(c, x, 1536, 5, Math.floor(x / 128) % 8, 'rgba(214,180,118,0.16)', 1.6);
    }
    for (let y = 190; y < WH - 190; y += 128) {
      drawRuneGlyph(c, 1216, y, 5, (Math.floor(y / 128) + 3) % 8, 'rgba(214,180,118,0.16)', 1.6);
    }
    // worn mosaic paving along the causeway near the drop site
    for (let i = 0; i < 8; i++) {
      const mx = 1360 + i * 34;
      c.fillStyle = i % 2 === 0 ? 'rgba(112,100,140,0.08)' : 'rgba(196,164,110,0.07)';
      c.fillRect(mx, 1520, 26, 32);
      c.strokeStyle = 'rgba(20,16,28,0.18)';
      c.lineWidth = 1;
      c.strokeRect(mx + 0.5, 1520.5, 26, 32);
    }
    c.restore();

    // Carved stone inscriptions on building floors (crypt / ruin names)
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < RS.BUILDINGS.length; i++) {
      const b = RS.BUILDINGS[i];
      let label = BUILDING_LABELS[b.name];
      if (!label) label = BUILDING_LABELS_BY_INDEX[i] || 'RUINED HALL';
      const cx = ((b.x0 + b.x1 + 1) / 2) * TILE;
      const cy = ((b.y0 + b.y1 + 1) / 2) * TILE;
      const innerW = (b.x1 - b.x0 - 1) * TILE;
      const size = Math.min(42, Math.floor(innerW / (label.length * 0.68)));
      const tw = label.length * size * 0.64 + 48;
      const th = size * 1.7;
      // carved tablet surround
      c.fillStyle = 'rgba(28,22,40,0.14)';
      U.roundRect(c, cx - tw / 2, cy - th / 2, tw, th, 6); c.fill();
      c.strokeStyle = 'rgba(214,196,160,0.10)';
      c.lineWidth = 2;
      U.roundRect(c, cx - tw / 2, cy - th / 2, tw, th, 6); c.stroke();
      // engraved shadow then pale carved lettering
      c.font = '700 ' + size + 'px Georgia, "Times New Roman", serif';
      c.fillStyle = 'rgba(6,4,10,0.42)';
      c.fillText(label, cx + 2, cy + 2);
      c.fillStyle = 'rgba(226,206,168,0.13)';
      c.fillText(label, cx, cy);
      // flanking rune ornaments
      drawRuneGlyph(c, cx - tw / 2 + 20, cy, size * 0.24, 1 + (i % 5), 'rgba(176,140,255,0.17)', 2);
      drawRuneGlyph(c, cx + tw / 2 - 20, cy, size * 0.24, 4 + (i % 4), 'rgba(255,168,96,0.17)', 2);
    }
    c.restore();

    // Rune-carved door thresholds
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      runeThreshold(c, d.x - TILE / 2 + 3, d.y - TILE / 2 + 3, TILE - 6, TILE - 6, 0.5, false, true);
    }

    // Rune-carved gate thresholds on the perimeter wall
    for (let i = 0; i < RS.BORDER_OPENINGS.length; i++) {
      const op = RS.BORDER_OPENINGS[i];
      if (op.side === 'top') runeThreshold(c, op.from * TILE, 0, (op.to - op.from + 1) * TILE, 18, 0.55, false, false);
      else if (op.side === 'bottom') runeThreshold(c, op.from * TILE, WH - 18, (op.to - op.from + 1) * TILE, 18, 0.55, false, false);
      else if (op.side === 'right') runeThreshold(c, WW - 18, op.from * TILE, 18, (op.to - op.from + 1) * TILE, 0.55, true, false);
    }

    // Extraction pad static base — glowing rune circle / arcane sigil
    for (let i = 0; i < RS.ZONES.length; i++) {
      const z = RS.ZONES[i];
      c.save();
      c.translate(z.x, z.y);
      const g = c.createRadialGradient(0, 0, 8, 0, 0, z.radius);
      g.addColorStop(0, 'rgba(178,138,255,0.16)');
      g.addColorStop(0.6, 'rgba(255,142,68,0.08)');
      g.addColorStop(1, 'rgba(255,142,68,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(0, 0, z.radius, 0, U.TAU); c.fill();
      // dark stone floor of the sigil
      c.fillStyle = 'rgba(12,9,20,0.58)';
      c.beginPath(); c.arc(0, 0, z.radius - 12, 0, U.TAU); c.fill();
      // outer ember ring and inner arcane ring
      c.strokeStyle = 'rgba(255,172,96,0.62)';
      c.lineWidth = 3;
      c.beginPath(); c.arc(0, 0, z.radius - 2, 0, U.TAU); c.stroke();
      c.strokeStyle = 'rgba(186,150,255,0.55)';
      c.lineWidth = 1.8;
      c.beginPath(); c.arc(0, 0, z.radius - 9.5, 0, U.TAU); c.stroke();
      // tick marks on the outer ring
      for (let k = 0; k < 24; k++) {
        const a = k / 24 * U.TAU;
        const warm = k % 2 === 0;
        c.strokeStyle = warm ? 'rgba(255,172,96,0.55)' : 'rgba(186,150,255,0.5)';
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(Math.cos(a) * (z.radius - 9.5), Math.sin(a) * (z.radius - 9.5));
        c.lineTo(Math.cos(a) * (z.radius - 5), Math.sin(a) * (z.radius - 5));
        c.stroke();
      }
      // rune ring
      const rr = z.radius - 26;
      for (let k = 0; k < 16; k++) {
        const a = k / 16 * U.TAU + Math.PI / 16;
        const rx = Math.cos(a) * rr, ry = Math.sin(a) * rr;
        const warm = k % 2 === 0;
        const gg = c.createRadialGradient(rx, ry, 0, rx, ry, 12);
        gg.addColorStop(0, warm ? 'rgba(255,150,70,0.22)' : 'rgba(170,130,255,0.22)');
        gg.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = gg;
        c.beginPath(); c.arc(rx, ry, 12, 0, U.TAU); c.fill();
        drawRuneGlyph(c, rx, ry, 5.2, k % 8, warm ? 'rgba(255,174,100,0.72)' : 'rgba(188,154,255,0.72)', 1.7);
      }
      // inscribed hexagram — faint arcane star
      c.strokeStyle = 'rgba(186,150,255,0.20)';
      c.lineWidth = 1.8;
      for (let tri = 0; tri < 2; tri++) {
        c.beginPath();
        for (let k = 0; k < 3; k++) {
          const a = (tri * Math.PI / 6) + k / 3 * U.TAU;
          const px = Math.cos(a) * 36, py = Math.sin(a) * 36;
          if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.closePath();
        c.stroke();
      }
      // dashed inner ritual ring
      c.strokeStyle = 'rgba(255,184,120,0.34)';
      c.lineWidth = 2;
      c.setLineDash([10, 10]);
      c.beginPath(); c.arc(0, 0, z.radius - 16, 0, U.TAU); c.stroke();
      c.setLineDash([]);
      // zone code in warm flame
      c.fillStyle = 'rgba(255,180,116,0.82)';
      c.strokeStyle = 'rgba(30,20,50,0.6)';
      c.lineWidth = 2;
      c.font = '700 60px Georgia, "Times New Roman", serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.strokeText(z.code, 1.5, -3);
      c.fillText(z.code, 0, -4);
      c.font = '700 10px Georgia, "Times New Roman", serif';
      c.fillStyle = 'rgba(210,180,255,0.6)';
      c.fillText('E X T R A C T I O N', 0, 43);
      c.restore();
    }

    // Drop-point marker — faint rune ring
    c.save();
    c.translate(this.spawn.x, this.spawn.y);
    c.strokeStyle = 'rgba(190,160,255,0.20)';
    c.lineWidth = 2;
    c.setLineDash([6, 8]);
    c.beginPath(); c.arc(0, 0, 34, 0, U.TAU); c.stroke();
    c.setLineDash([]);
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * U.TAU + Math.PI / 8;
      c.strokeStyle = k % 2 === 0 ? 'rgba(255,168,96,0.16)' : 'rgba(190,160,255,0.16)';
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(Math.cos(a) * 30, Math.sin(a) * 30);
      c.lineTo(Math.cos(a) * 38, Math.sin(a) * 38);
      c.stroke();
    }
    c.restore();
  };

  function drawRuneBand(c, len, thick, alpha) {
    // Drawn in local coordinates centred on (0, 0); len runs along x, thick along y.
    c.strokeStyle = 'rgba(190,160,255,' + (alpha * 0.72) + ')';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-len / 2 + 3, -thick / 2 + 2.4);
    c.lineTo(len / 2 - 3, -thick / 2 + 2.4);
    c.moveTo(-len / 2 + 3, thick / 2 - 2.4);
    c.lineTo(len / 2 - 3, thick / 2 - 2.4);
    c.stroke();
    const step = 34;
    const count = Math.floor(len / step);
    for (let i = 0; i < count; i++) {
      const rx = -len / 2 + step * (i + 0.5);
      const warm = i % 2 === 0;
      const gg = c.createRadialGradient(rx, 0, 0, rx, 0, 11);
      gg.addColorStop(0, warm ? 'rgba(255,150,70,' + (alpha * 0.45) + ')' : 'rgba(170,130,255,' + (alpha * 0.45) + ')');
      gg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gg;
      c.beginPath(); c.arc(rx, 0, 11, 0, U.TAU); c.fill();
      drawRuneGlyph(c, rx, 0, 4.6, i % 8,
        warm ? 'rgba(255,168,96,' + Math.min(1, alpha + 0.16) + ')' : 'rgba(188,150,255,' + Math.min(1, alpha + 0.14) + ')', 1.5);
    }
  }

  function runeThreshold(c, x, y, w, h, alpha, vertical, square) {
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    // weathered stone sill
    c.fillStyle = 'rgba(28,23,40,0.62)';
    c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(104,96,132,0.13)';
    c.fillRect(x + 2, y + 2, w - 4, Math.max(2, h * 0.24));
    c.fillStyle = 'rgba(0,0,0,0.28)';
    c.fillRect(x + 2, y + Math.max(4, h - 5), w - 4, 3);
    if (square) {
      const cx = x + w / 2, cy = y + h / 2;
      const g = c.createRadialGradient(cx, cy, 1, cx, cy, w * 0.44);
      g.addColorStop(0, 'rgba(176,140,255,' + (alpha * 0.5) + ')');
      g.addColorStop(1, 'rgba(176,140,255,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(cx, cy, w * 0.44, 0, U.TAU); c.fill();
      c.strokeStyle = 'rgba(196,166,255,' + (alpha * 0.8) + ')';
      c.lineWidth = 2;
      c.beginPath(); c.arc(cx, cy, w * 0.28, 0, U.TAU); c.stroke();
      drawRuneGlyph(c, cx, cy, 7, 1, 'rgba(255,168,96,' + Math.min(1, alpha + 0.25) + ')', 2.2);
      c.strokeStyle = 'rgba(196,166,255,' + (alpha * 0.6) + ')';
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(x + 6, y + 7); c.lineTo(x + 15, y + 7);
      c.moveTo(x + w - 15, y + 7); c.lineTo(x + w - 6, y + 7);
      c.moveTo(x + 6, y + h - 7); c.lineTo(x + 15, y + h - 7);
      c.moveTo(x + w - 15, y + h - 7); c.lineTo(x + w - 6, y + h - 7);
      c.stroke();
    } else {
      c.save();
      c.translate(x + w / 2, y + h / 2);
      if (vertical) {
        c.rotate(-Math.PI / 2);
        drawRuneBand(c, h, w, alpha);
      } else {
        drawRuneBand(c, w, h, alpha);
      }
      c.restore();
    }
    c.restore();
  }

  World.prototype._drawWallShadows = function (c) {
    const tiles = this.tiles;
    c.fillStyle = 'rgba(4,3,10,0.4)';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (tiles[y * COLS + x] !== T.WALL) continue;
        c.fillRect(x * TILE + 10, y * TILE + 12, TILE, TILE);
      }
    }
  };

  World.prototype._drawWalls = function (c) {
    const tiles = this.tiles;
    // Dark mortar base
    c.fillStyle = '#181422';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (tiles[y * COLS + x] === T.WALL) c.fillRect(x * TILE, y * TILE, TILE + 1, TILE + 1);
      }
    }
    // Cracked masonry blocks with carved runes, moss and exposed-face rims
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (tiles[y * COLS + x] !== T.WALL) continue;
        const px = x * TILE, py = y * TILE;
        const h = U.hash2(x, y, this.seed ^ 0x5a17c3);
        const h2 = U.hash2(x + 11, y - 7, this.seed ^ 0x3d1f);
        // stone block face
        c.fillStyle = '#312c43';
        c.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
        const g = c.createLinearGradient(px, py, px + TILE, py + TILE);
        g.addColorStop(0, 'rgba(255,255,255,0.09)');
        g.addColorStop(0.45, 'rgba(255,255,255,0)');
        g.addColorStop(1, 'rgba(0,0,0,0.24)');
        c.fillStyle = g;
        c.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
        // brick courses: mortar seams with offset vertical joints
        c.strokeStyle = 'rgba(8,6,14,0.55)';
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(px + 4, py + 31); c.lineTo(px + TILE - 4, py + 31);
        const j1 = 12 + Math.floor(h * 34);
        const j2 = 12 + Math.floor(h2 * 34);
        c.moveTo(px + j1, py + 4); c.lineTo(px + j1, py + 31);
        c.moveTo(px + j2, py + 32); c.lineTo(px + j2, py + TILE - 4);
        c.stroke();
        // seam highlights
        c.strokeStyle = 'rgba(255,255,255,0.07)';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(px + 4, py + 32.6); c.lineTo(px + TILE - 4, py + 32.6);
        c.moveTo(px + j1 + 1.4, py + 4); c.lineTo(px + j1 + 1.4, py + 29);
        c.stroke();
        // cracks
        if (h2 < 0.30) {
          c.strokeStyle = 'rgba(8,6,14,0.55)';
          c.lineWidth = 1.3;
          const cx = px + 8 + h * 44;
          c.beginPath();
          c.moveTo(cx, py + 4);
          c.lineTo(cx + 3, py + 18);
          c.lineTo(cx - 3, py + 28);
          c.stroke();
        }
        // moss creeping along the stone
        if (h > 0.72) {
          const mx = px + 12 + h2 * 38;
          const my = py + TILE - 8 - h * 8;
          const rg = c.createRadialGradient(mx, my, 0, mx, my, 15);
          rg.addColorStop(0, 'rgba(62,104,64,0.36)');
          rg.addColorStop(1, 'rgba(62,104,64,0)');
          c.fillStyle = rg;
          c.fillRect(mx - 15, my - 15, 30, 30);
        }
        // carved rune on some blocks
        if (h2 < 0.20) {
          const warm = h < 0.5;
          const rv = Math.floor(h2 * 100) % 8;
          const gx = px + 26 + h * 12, gy = py + 18 + h2 * 24;
          const glow = c.createRadialGradient(gx, gy, 0, gx, gy, 17);
          glow.addColorStop(0, warm ? 'rgba(255,156,76,0.20)' : 'rgba(170,130,255,0.22)');
          glow.addColorStop(1, 'rgba(0,0,0,0)');
          c.fillStyle = glow;
          c.fillRect(gx - 17, gy - 17, 34, 34);
          drawRuneGlyph(c, gx, gy, 7.5, rv, warm ? 'rgba(255,176,104,0.62)' : 'rgba(190,156,255,0.66)', 2);
        }
        // chipped stone corner on some blocks
        if (h < 0.15) {
          c.fillStyle = 'rgba(255,255,255,0.10)';
          c.beginPath();
          c.moveTo(px + 3, py + 3); c.lineTo(px + 14, py + 3); c.lineTo(px + 3, py + 12); c.closePath();
          c.fill();
        }
        // exposed-face rims (light on the top/left faces, dark on bottom/right)
        const up = this.tileAt(x, y - 1) !== T.WALL;
        const dn = this.tileAt(x, y + 1) !== T.WALL;
        const lf = this.tileAt(x - 1, y) !== T.WALL;
        const rt = this.tileAt(x + 1, y) !== T.WALL;
        if (up) {
          c.fillStyle = '#726c8f';
          c.fillRect(px, py, TILE, 4);
          c.fillStyle = 'rgba(255,255,255,0.22)';
          c.fillRect(px, py, TILE, 1.4);
        }
        if (lf) {
          c.fillStyle = '#5a5575';
          c.fillRect(px, py, 4, TILE);
        }
        if (dn) {
          c.fillStyle = '#120e1e';
          c.fillRect(px, py + TILE - 4, TILE, 4);
        }
        if (rt) {
          c.fillStyle = '#171321';
          c.fillRect(px + TILE - 4, py, 4, TILE);
        }
      }
    }
  };

  World.prototype._drawProps = function (c) {
    const props = this.props;
    // soft ground shadows first
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      c.save();
      c.translate(p.x + 9, p.y + 12);
      c.fillStyle = 'rgba(0,0,0,0.42)';
      if (p.type === 'barrel' || p.type === 'tank') {
        c.beginPath(); c.arc(0, 0, p.r, 0, U.TAU); c.fill();
      } else {
        if (p.vertical) c.rotate(Math.PI / 2);
        U.roundRect(c, -p.baseW / 2, -p.baseH / 2, p.baseW, p.baseH, p.type === 'crate' ? 3 : 7);
        c.fill();
      }
      c.restore();
    }
    // bodies, painter-sorted by y
    const sorted = props.slice().sort(function (a, b) { return a.y - b.y; });
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      c.save();
      c.translate(p.x, p.y);
      if (p.vertical && p.type !== 'barrel' && p.type !== 'tank') c.rotate(Math.PI / 2);
      drawPropArt(c, p);
      c.restore();
    }
  };

  function drawPropArt(c, p) {
    switch (p.type) {
      case 'container': return drawContainer(c, p);
      case 'crate': return drawCrate(c, p);
      case 'barrel': return drawBarrel(c, p);
      case 'barrier': return drawBarrier(c, p);
      case 'wreck': return drawWreck(c, p);
      case 'pipe': return drawPipe(c, p);
      case 'tank': return drawTank(c, p);
    }
  }

  // container — ornate iron-bound reliquary chest
  function drawContainer(c, p) {
    const w = 116, h = 54;
    const rnd = U.mulberry32(p.seed);
    const base = p.color || '#4a5562';
    U.roundRect(c, -w / 2, -h / 2, w, h, 4);
    const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, '#16121f');
    g.addColorStop(0.16, shade(base, 0.72));
    g.addColorStop(0.5, shade(base, 0.98));
    g.addColorStop(0.84, shade(base, 0.68));
    g.addColorStop(1, '#0c0912');
    c.fillStyle = g;
    c.fill();
    c.save();
    U.roundRect(c, -w / 2, -h / 2, w, h, 4);
    c.clip();
    const lidY = -h / 2 + 17;
    // lid seam
    c.fillStyle = 'rgba(8,6,12,0.55)';
    c.fillRect(-w / 2, lidY, w, 3);
    c.fillStyle = 'rgba(255,255,255,0.10)';
    c.fillRect(-w / 2, lidY + 3, w, 1.3);
    // lacquered wood grain strips
    for (let x = -w / 2 + 9; x < w / 2 - 4; x += 9) {
      c.fillStyle = 'rgba(0,0,0,0.20)';
      c.fillRect(x, -h / 2, 1.8, h);
      c.fillStyle = 'rgba(255,255,255,0.055)';
      c.fillRect(x + 1.8, -h / 2, 1.1, h);
    }
    // aged moss and soot blotches
    for (let k = 0; k < 4; k++) {
      const rx = -w / 2 + rnd() * w, ry = -h / 2 + rnd() * h, rr = 5 + rnd() * 10;
      const rg = c.createRadialGradient(rx, ry, 0, rx, ry, rr);
      rg.addColorStop(0, rnd() < 0.5 ? 'rgba(52,88,54,0.35)' : 'rgba(10,8,16,0.45)');
      rg.addColorStop(1, 'rgba(10,8,16,0)');
      c.fillStyle = rg;
      c.beginPath(); c.arc(rx, ry, rr, 0, U.TAU); c.fill();
    }
    c.restore();
    // heavy iron outer frame
    c.strokeStyle = 'rgba(7,5,11,0.9)';
    c.lineWidth = 3;
    U.roundRect(c, -w / 2 + 1.5, -h / 2 + 1.5, w - 3, h - 3, 3.5);
    c.stroke();
    c.strokeStyle = 'rgba(220,200,235,0.09)';
    c.lineWidth = 1;
    U.roundRect(c, -w / 2 + 4.5, -h / 2 + 4.5, w - 9, h - 9, 3);
    c.stroke();
    // ornate iron straps
    const strapTop = lidY - 4;
    const strapBot = h / 2 - 10;
    c.fillStyle = '#2c273b';
    c.fillRect(-w / 2 + 2, strapTop, w - 4, 9);
    c.fillRect(-w / 2 + 2, strapBot, w - 4, 8);
    c.fillStyle = 'rgba(165,150,195,0.36)';
    c.fillRect(-w / 2 + 2, strapTop, w - 4, 1.5);
    c.fillRect(-w / 2 + 2, strapBot, w - 4, 1.2);
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.fillRect(-w / 2 + 2, strapTop + 7, w - 4, 1.5);
    c.fillRect(-w / 2 + 2, strapBot + 6, w - 4, 1.4);
    // iron corner brackets
    c.fillStyle = '#231e30';
    for (let sx = -1; sx <= 1; sx += 2) {
      const bx = sx > 0 ? w / 2 - 17 : -w / 2 + 2;
      c.fillRect(bx, -h / 2 + 2, 15, 11);
      c.fillRect(bx, h / 2 - 14, 15, 12);
    }
    // rivets along the straps
    for (let x = -w / 2 + 12; x <= w / 2 - 12; x += 13) {
      if (x > 22 && x < 56) continue;
      c.fillStyle = 'rgba(8,6,12,0.8)';
      c.beginPath(); c.arc(x, strapTop + 4.5, 1.7, 0, U.TAU); c.fill();
      c.fillStyle = 'rgba(205,190,235,0.36)';
      c.beginPath(); c.arc(x - 0.6, strapTop + 3.9, 0.7, 0, U.TAU); c.fill();
    }
    // rune-engraved nameplate
    c.fillStyle = 'rgba(10,7,14,0.55)';
    U.roundRect(c, -46, -1, 72, 17, 3); c.fill();
    c.strokeStyle = 'rgba(190,165,120,0.28)';
    c.lineWidth = 1;
    U.roundRect(c, -46, -1, 72, 17, 3); c.stroke();
    c.fillStyle = 'rgba(232,210,172,0.66)';
    c.font = '700 13px Georgia, "Times New Roman", serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(p.code || 'RS-0000', -10, 7.5);
    drawRuneGlyph(c, -41, 7.5, 3, 2, 'rgba(176,140,255,0.6)', 1.2);
    drawRuneGlyph(c, 20, 7.5, 3, 5, 'rgba(176,140,255,0.6)', 1.2);
    // ornate lock plate with glowing ember gem
    const lx = 39, ly = 3;
    c.fillStyle = '#1e1829';
    U.roundRect(c, lx - 12, ly - 12, 24, 24, 4); c.fill();
    c.strokeStyle = 'rgba(135,112,176,0.6)';
    c.lineWidth = 1.5;
    U.roundRect(c, lx - 12, ly - 12, 24, 24, 4); c.stroke();
    const gg = c.createRadialGradient(lx, ly, 1, lx, ly, 15);
    gg.addColorStop(0, 'rgba(255,190,120,0.5)');
    gg.addColorStop(1, 'rgba(255,160,80,0)');
    c.fillStyle = gg;
    c.beginPath(); c.arc(lx, ly, 15, 0, U.TAU); c.fill();
    const gem = c.createRadialGradient(lx - 2, ly - 2, 0.5, lx, ly, 6.5);
    gem.addColorStop(0, '#fff0c8');
    gem.addColorStop(0.4, '#ff9a48');
    gem.addColorStop(1, '#7a2c12');
    c.fillStyle = gem;
    c.beginPath(); c.arc(lx, ly, 6, 0, U.TAU); c.fill();
    c.strokeStyle = 'rgba(12,8,16,0.8)';
    c.lineWidth = 1.4;
    c.stroke();
    drawRuneGlyph(c, lx - 7, ly - 8, 2.2, 3, 'rgba(176,140,255,0.55)', 1);
    drawRuneGlyph(c, lx + 7, ly + 8, 2.2, 6, 'rgba(176,140,255,0.55)', 1);
  }

  // crate — stone sarcophagus / crypt chest
  function drawCrate(c, p) {
    const w = 44, h = 44, col = p.color || '#4d4a5a';
    U.roundRect(c, -w / 2, -h / 2, w, h, 3);
    const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, shade(col, 1.32));
    g.addColorStop(0.5, col);
    g.addColorStop(1, shade(col, 0.6));
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(8,6,12,0.9)';
    c.lineWidth = 2.5;
    U.roundRect(c, -w / 2 + 1, -h / 2 + 1, w - 2, h - 2, 3);
    c.stroke();
    // raised sarcophagus lid slab
    c.fillStyle = 'rgba(255,255,255,0.08)';
    U.roundRect(c, -w / 2 + 6, -h / 2 + 6, w - 12, h - 12, 2); c.fill();
    c.strokeStyle = 'rgba(20,16,28,0.6)';
    c.lineWidth = 1.5;
    U.roundRect(c, -w / 2 + 6, -h / 2 + 6, w - 12, h - 12, 2); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.10)';
    c.lineWidth = 1;
    U.roundRect(c, -w / 2 + 7.5, -h / 2 + 7.5, w - 15, h - 15, 1.5); c.stroke();
    // carved rune seal with faint violet glow
    const rg = c.createRadialGradient(0, 0, 1, 0, 0, 14);
    rg.addColorStop(0, 'rgba(180,145,255,0.26)');
    rg.addColorStop(1, 'rgba(180,145,255,0)');
    c.fillStyle = rg;
    c.beginPath(); c.arc(0, 0, 14, 0, U.TAU); c.fill();
    c.strokeStyle = 'rgba(20,16,28,0.55)';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(0, -10); c.lineTo(9, 0); c.lineTo(0, 10); c.lineTo(-9, 0); c.closePath();
    c.stroke();
    drawRuneGlyph(c, 0, 0, 5.5, 1 + (p.seed % 6), 'rgba(230,180,120,0.55)', 1.8);
    // iron corner clamps
    c.fillStyle = '#282232';
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        const bx = sx > 0 ? w / 2 - 9 : -w / 2 + 2;
        const by = sy > 0 ? h / 2 - 9 : -h / 2 + 2;
        U.roundRect(c, bx, by, 7, 7, 2); c.fill();
      }
    }
    // rivets
    c.fillStyle = 'rgba(6,4,10,0.75)';
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        c.beginPath(); c.arc(sx * (w / 2 - 8), sy * (h / 2 - 8), 1.6, 0, U.TAU); c.fill();
      }
    }
    // crack near a corner
    c.strokeStyle = 'rgba(10,8,14,0.45)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(w / 2 - 14, -h / 2 + 8); c.lineTo(w / 2 - 9, -h / 2 + 13); c.lineTo(w / 2 - 11, -h / 2 + 18);
    c.stroke();
    // moss on the stone
    c.fillStyle = 'rgba(70,104,68,0.28)';
    c.beginPath(); c.ellipse(-w / 2 + 10, h / 2 - 8, 8, 4, 0.4, 0, U.TAU); c.fill();
  }

  // barrel — glowing ember brazier / urn
  function drawBarrel(c, p) {
    const r = p.r, col = p.color || '#ff8a3c';
    const rnd = U.mulberry32(p.seed);
    // soft ember halo
    const og = c.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 2.2);
    og.addColorStop(0, hexA(col, 0.24));
    og.addColorStop(0.6, hexA(col, 0.08));
    og.addColorStop(1, hexA(col, 0));
    c.fillStyle = og;
    c.beginPath(); c.arc(0, 0, r * 2.2, 0, U.TAU); c.fill();
    // iron bowl
    const g = c.createRadialGradient(-r * 0.35, -r * 0.4, 1, 0, 0, r);
    g.addColorStop(0, '#5b546e');
    g.addColorStop(0.55, '#353044');
    g.addColorStop(1, '#181422');
    c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, r, 0, U.TAU); c.fill();
    c.strokeStyle = 'rgba(8,6,12,0.9)';
    c.lineWidth = 2;
    c.stroke();
    // rim band
    c.strokeStyle = '#4b455f';
    c.lineWidth = 2.6;
    c.beginPath(); c.arc(0, 0, r - 2.2, 0, U.TAU); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.16)';
    c.lineWidth = 1.4;
    c.beginPath(); c.arc(0, 0, r - 2.2, Math.PI * 1.05, Math.PI * 1.55); c.stroke();
    // glowing coal bed
    const bg = c.createRadialGradient(-1, -2, 1, 0, 0, r * 0.64);
    bg.addColorStop(0, '#fff3cc');
    bg.addColorStop(0.3, shade(col, 1.42));
    bg.addColorStop(0.72, shade(col, 0.85));
    bg.addColorStop(1, shade(col, 0.32));
    c.fillStyle = bg;
    c.beginPath(); c.arc(0, 0, r * 0.6, 0, U.TAU); c.fill();
    c.strokeStyle = 'rgba(16,10,10,0.55)';
    c.lineWidth = 1.5;
    c.beginPath(); c.arc(0, 0, r * 0.6, 0, U.TAU); c.stroke();
    // charcoal chunks
    c.fillStyle = 'rgba(24,12,10,0.55)';
    const chunks = [[-5, 4, 4, 2.2, 0.6], [4, -5, 3.4, 2, -0.4], [5, 5, 3, 1.6, 0.2]];
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      c.beginPath(); c.ellipse(ch[0], ch[1], ch[2], ch[3], ch[4], 0, U.TAU); c.fill();
    }
    // hot embers and sparks
    c.fillStyle = 'rgba(255,240,205,0.85)';
    for (let i = 0; i < 4; i++) {
      const a = rnd() * U.TAU, rr = rnd() * r * 0.4;
      c.beginPath(); c.arc(Math.cos(a) * rr, Math.sin(a) * rr, 1 + rnd() * 1.2, 0, U.TAU); c.fill();
    }
    c.fillStyle = hexA(col, 0.8);
    for (let i = 0; i < 3; i++) {
      const a = rnd() * U.TAU, rr = 8 + rnd() * 4;
      c.beginPath(); c.arc(Math.cos(a) * rr, Math.sin(a) * rr, 0.9, 0, U.TAU); c.fill();
    }
    // iron studs on rim
    c.fillStyle = 'rgba(8,6,12,0.65)';
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * U.TAU + 0.4;
      c.beginPath(); c.arc(Math.cos(a) * (r - 2.2), Math.sin(a) * (r - 2.2), 1.2, 0, U.TAU); c.fill();
    }
  }

  // barrier — broken stone pillar / ruin block
  function drawBarrier(c, p) {
    const w = 84, h = 20;
    U.roundRect(c, -w / 2, -h / 2, w, h, 4);
    const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, '#8a8299');
    g.addColorStop(0.42, '#655e76');
    g.addColorStop(1, '#383347');
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(8,6,12,0.9)';
    c.lineWidth = 2.2;
    c.stroke();
    c.save();
    U.roundRect(c, -w / 2, -h / 2, w, h, 4);
    c.clip();
    // fluted pillar grooves
    for (let i = 0; i < 7; i++) {
      const gx = -w / 2 + 10 + i * 10;
      c.fillStyle = 'rgba(10,8,16,0.34)';
      c.fillRect(gx, -h / 2, 3, h);
      c.fillStyle = 'rgba(255,255,255,0.10)';
      c.fillRect(gx + 3, -h / 2, 1.5, h);
    }
    // carved rune band
    const rv = 2 + (p.seed % 6);
    drawRuneGlyph(c, -18, 0, 5, rv, 'rgba(180,140,255,0.6)', 1.6);
    drawRuneGlyph(c, 18, 0, 5, (rv + 3) % 8, 'rgba(255,160,90,0.65)', 1.6);
    // cracks
    c.strokeStyle = 'rgba(10,8,14,0.5)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(26, -h / 2 + 3); c.lineTo(31, 0); c.lineTo(28, h / 2 - 3);
    c.moveTo(31, 0); c.lineTo(38, 4);
    c.stroke();
    // moss along the base
    c.fillStyle = 'rgba(72,108,70,0.4)';
    c.beginPath(); c.ellipse(-w / 2 + 22, h / 2 - 3, 15, 5, 0.2, 0, U.TAU); c.fill();
    c.beginPath(); c.ellipse(w / 2 - 26, h / 2 - 2, 11, 4, -0.2, 0, U.TAU); c.fill();
    // jagged broken end with a pale stone chip
    c.fillStyle = '#141020';
    c.beginPath();
    c.moveTo(w / 2 - 6, -h / 2); c.lineTo(w / 2 - 10, -3); c.lineTo(w / 2 - 5, 1);
    c.lineTo(w / 2 - 8, h / 2); c.lineTo(w / 2, h / 2); c.lineTo(w / 2, -h / 2);
    c.closePath(); c.fill();
    c.fillStyle = 'rgba(215,205,235,0.20)';
    c.beginPath();
    c.moveTo(w / 2 - 10, -h / 2 + 1); c.lineTo(w / 2 - 6, -h / 2 + 1); c.lineTo(w / 2 - 8, -3);
    c.closePath(); c.fill();
    c.restore();
    // top highlight
    c.fillStyle = 'rgba(255,255,255,0.16)';
    c.fillRect(-w / 2 + 5, -h / 2 + 2, w - 10, 2);
  }

  // wreck — fallen statue / ruined rubble
  function drawWreck(c, p) {
    const w = 104, h = 54;
    // rubble bed
    U.roundRect(c, -w / 2, -h / 2 + 4, w, h - 8, 12);
    const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, '#343041');
    g.addColorStop(0.5, '#232030');
    g.addColorStop(1, '#141220');
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(8,6,12,0.85)';
    c.lineWidth = 2.5;
    c.stroke();
    c.save();
    U.roundRect(c, -w / 2, -h / 2 + 4, w, h - 8, 12);
    c.clip();
    // scattered rubble chunks
    const chunks = [[-30, 16, 18, 10, 0.2], [24, -15, 20, 9, -0.3], [38, 16, 14, 8, 0.5], [-8, -19, 16, 7, -0.2], [10, 19, 22, 8, 0.1]];
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      c.fillStyle = 'rgba(92,86,108,0.6)';
      c.beginPath(); c.ellipse(ch[0], ch[1], ch[2], ch[3], ch[4], 0, U.TAU); c.fill();
      c.fillStyle = 'rgba(160,152,178,0.22)';
      c.beginPath(); c.ellipse(ch[0] - 3, ch[1] - 2, ch[2] * 0.5, ch[3] * 0.4, ch[4], 0, U.TAU); c.fill();
    }
    // moss on the rubble
    c.fillStyle = 'rgba(70,104,68,0.35)';
    c.beginPath(); c.ellipse(-36, 19, 16, 6, 0.1, 0, U.TAU); c.fill();
    c.beginPath(); c.ellipse(34, -16, 12, 5, -0.2, 0, U.TAU); c.fill();
    // broken pedestal slab (left)
    c.save();
    c.translate(-32, 2);
    c.rotate(-0.18);
    U.roundRect(c, -14, -18, 26, 32, 3);
    const pg = c.createLinearGradient(0, -18, 0, 14);
    pg.addColorStop(0, '#8a8299');
    pg.addColorStop(0.5, '#655e76');
    pg.addColorStop(1, '#383347');
    c.fillStyle = pg;
    c.fill();
    c.strokeStyle = 'rgba(10,8,14,0.75)';
    c.lineWidth = 2;
    c.stroke();
    drawRuneGlyph(c, 0, -4, 6, 1 + (p.seed % 6), 'rgba(176,140,255,0.6)', 1.8);
    c.strokeStyle = 'rgba(10,8,14,0.5)';
    c.lineWidth = 1.3;
    c.beginPath(); c.moveTo(-8, 8); c.lineTo(-3, 14); c.stroke();
    c.restore();
    // toppled statue torso
    c.save();
    c.translate(4, -2);
    c.rotate(-0.5);
    U.roundRect(c, -22, -10, 44, 20, 8);
    const tg = c.createLinearGradient(0, -10, 0, 10);
    tg.addColorStop(0, '#9b93ac');
    tg.addColorStop(0.45, '#726b83');
    tg.addColorStop(1, '#4a4559');
    c.fillStyle = tg;
    c.fill();
    c.strokeStyle = 'rgba(10,8,14,0.75)';
    c.lineWidth = 2;
    c.stroke();
    // drapery folds
    c.strokeStyle = 'rgba(20,16,30,0.4)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(-14, -6); c.lineTo(-10, 6);
    c.moveTo(-4, -7); c.lineTo(0, 6);
    c.moveTo(8, -5); c.lineTo(11, 5);
    c.stroke();
    // crack across the torso
    c.strokeStyle = 'rgba(10,8,14,0.6)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(14, -10); c.lineTo(17, -2); c.lineTo(13, 3); c.lineTo(18, 9);
    c.stroke();
    c.restore();
    // broken statue head
    c.save();
    c.translate(32, -12);
    const hg = c.createRadialGradient(-4, -4, 1, 0, 0, 11);
    hg.addColorStop(0, '#a59db5');
    hg.addColorStop(0.6, '#736c84');
    hg.addColorStop(1, '#413d50');
    c.fillStyle = hg;
    c.beginPath(); c.arc(0, 0, 10, 0, U.TAU); c.fill();
    c.strokeStyle = 'rgba(10,8,14,0.8)';
    c.lineWidth = 2;
    c.stroke();
    c.strokeStyle = 'rgba(10,8,14,0.55)';
    c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(-6, -3); c.lineTo(0, 1); c.lineTo(-2, 7); c.stroke();
    c.restore();
    // fallen arm fragment
    c.save();
    c.translate(26, 16);
    c.rotate(0.28);
    U.roundRect(c, -13, -4, 26, 8, 4);
    c.fillStyle = '#6e6780';
    c.fill();
    c.strokeStyle = 'rgba(10,8,14,0.7)';
    c.lineWidth = 1.8;
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.14)';
    c.fillRect(-10, -2, 18, 1.6);
    c.restore();
    // faint violet arcane glint on the pedestal
    c.fillStyle = 'rgba(176,140,255,0.16)';
    c.beginPath(); c.ellipse(-30, 2, 10, 7, 0.2, 0, U.TAU); c.fill();
    c.restore();
  }

  // pipe — fallen iron rail bound with chain and creeping roots
  function drawPipe(c, p) {
    const w = 150, h = 24;
    U.roundRect(c, -w / 2, -h / 2, w, h, 8);
    const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, '#8a8299');
    g.addColorStop(0.35, '#625c74');
    g.addColorStop(0.75, '#403b51');
    g.addColorStop(1, '#232030');
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(8,6,12,0.9)';
    c.lineWidth = 2.2;
    c.stroke();
    // worn inlay groove along the rail
    c.fillStyle = 'rgba(10,8,16,0.35)';
    c.fillRect(-w / 2 + 16, -3, w - 32, 6);
    c.fillStyle = 'rgba(255,255,255,0.14)';
    c.fillRect(-w / 2 + 16, -h / 2 + 3, w - 32, 2.2);
    // moss and rust blotches
    c.fillStyle = 'rgba(70,104,68,0.38)';
    c.beginPath(); c.ellipse(-30, 6, 20, 5, 0.1, 0, U.TAU); c.fill();
    c.fillStyle = 'rgba(120,72,38,0.35)';
    c.beginPath(); c.ellipse(44, -5, 16, 4, -0.1, 0, U.TAU); c.fill();
    // chain links draped along the rail
    const links = [-56, -38, -20, -2, 16, 34, 52];
    for (let i = 0; i < links.length; i++) {
      const lx = links[i];
      const upright = i % 2 === 0;
      c.save();
      c.translate(lx, 0);
      c.rotate(upright ? 0 : Math.PI / 2);
      c.beginPath(); c.ellipse(0, 0, 5.2, 8.8, 0, 0, U.TAU);
      c.strokeStyle = '#141020';
      c.lineWidth = 3.4;
      c.stroke();
      c.beginPath(); c.ellipse(0, 0, 5.2, 8.8, 0, 0, U.TAU);
      c.strokeStyle = 'rgba(198,186,224,0.42)';
      c.lineWidth = 1.2;
      c.stroke();
      c.restore();
    }
    // broken dangling chain end
    c.save();
    c.translate(w / 2 - 10, 4);
    c.rotate(0.5);
    c.beginPath(); c.ellipse(0, 4, 3.4, 6.6, 0, 0, U.TAU);
    c.strokeStyle = '#141020';
    c.lineWidth = 2.6;
    c.stroke();
    c.restore();
    // creeping root tendrils along the rail
    c.strokeStyle = 'rgba(96,116,74,0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-w / 2 + 4, 8);
    c.bezierCurveTo(-40, 11, 10, 4, 50, 8);
    c.bezierCurveTo(64, 9, 72, 7, w / 2 - 2, 6);
    c.stroke();
    c.strokeStyle = 'rgba(64,82,52,0.55)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(-w / 2 + 8, -7);
    c.bezierCurveTo(-30, -10, 20, -9, 60, -6);
    c.stroke();
  }

  // tank — stone urn / crystal shrine
  function drawTank(c, p) {
    const r = p.r;
    // stone urn body
    const g = c.createRadialGradient(-r * 0.35, -r * 0.4, 2, 0, 0, r);
    g.addColorStop(0, '#5f5a76');
    g.addColorStop(0.5, '#3b3650');
    g.addColorStop(1, '#1c1928');
    c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, r, 0, U.TAU); c.fill();
    c.strokeStyle = 'rgba(8,6,12,0.9)';
    c.lineWidth = 2.5;
    c.stroke();
    // carved rim ring
    c.strokeStyle = 'rgba(30,26,42,0.7)';
    c.lineWidth = 4;
    c.beginPath(); c.arc(0, 0, r - 5, 0, U.TAU); c.stroke();
    c.strokeStyle = 'rgba(190,180,220,0.25)';
    c.lineWidth = 1.4;
    c.beginPath(); c.arc(0, 0, r - 7.5, Math.PI * 1.05, Math.PI * 1.6); c.stroke();
    // rune ring around the rim
    const rv0 = p.seed % 8;
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * U.TAU + 0.26;
      const rx = Math.cos(a) * (r - 11), ry = Math.sin(a) * (r - 11);
      const warm = i % 3 === 0;
      drawRuneGlyph(c, rx, ry, 2.6, (rv0 + i) % 8, warm ? 'rgba(255,168,96,0.55)' : 'rgba(176,140,255,0.55)', 1.1);
    }
    // dark basin
    c.fillStyle = '#0d0a17';
    c.beginPath(); c.arc(0, 0, r * 0.52, 0, U.TAU); c.fill();
    // crystal glow
    const cg = c.createRadialGradient(0, 0, 1, 0, 0, r * 0.6);
    cg.addColorStop(0, 'rgba(200,170,255,0.62)');
    cg.addColorStop(0.6, 'rgba(140,100,240,0.28)');
    cg.addColorStop(1, 'rgba(110,80,220,0)');
    c.fillStyle = cg;
    c.beginPath(); c.arc(0, 0, r * 0.6, 0, U.TAU); c.fill();
    // faceted crystal cluster
    function crystal(cx, cy, s, rot) {
      c.save();
      c.translate(cx, cy);
      c.rotate(rot);
      const lg = c.createLinearGradient(-s, -s, s, s);
      lg.addColorStop(0, '#f0e8ff');
      lg.addColorStop(0.4, '#b99cff');
      lg.addColorStop(1, '#5d3da8');
      c.fillStyle = lg;
      c.beginPath();
      c.moveTo(0, -s); c.lineTo(s * 0.62, -s * 0.2); c.lineTo(s * 0.46, s);
      c.lineTo(-s * 0.46, s); c.lineTo(-s * 0.62, -s * 0.2);
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(30,20,60,0.8)';
      c.lineWidth = 1.4;
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.55)';
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(0, -s); c.lineTo(0, s); c.stroke();
      c.restore();
    }
    crystal(-6, 2, 11, -0.35);
    crystal(8, -3, 9, 0.5);
    crystal(2, 10, 7, 0.1);
    crystal(-10, 13, 6, 0.8);
    // drifting embers around the crystal
    c.fillStyle = 'rgba(255,200,130,0.7)';
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + 0.5;
      c.beginPath(); c.arc(Math.cos(a) * 15, Math.sin(a) * 13, 1.4, 0, U.TAU); c.fill();
    }
  }

  const LAMP_TILES = [
    [18, 6], [31, 6], [19, 24], [31, 24], [20, 14], [47, 23],
    [17, 31], [2, 22], [32, 31], [2, 3], [47, 3], [24, 14],
  ];

  World.prototype._drawLamps = function (c) {
    for (let i = 0; i < LAMP_TILES.length; i++) {
      const x = (LAMP_TILES[i][0] + 0.5) * TILE;
      const y = (LAMP_TILES[i][1] + 0.5) * TILE;
      // warm torch glow
      const g = c.createRadialGradient(x, y, 4, x, y, 140);
      g.addColorStop(0, 'rgba(255,170,100,0.20)');
      g.addColorStop(0.45, 'rgba(255,145,80,0.08)');
      g.addColorStop(1, 'rgba(255,140,70,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, 140, 0, U.TAU); c.fill();
      // iron torch bowl
      c.fillStyle = '#16121f';
      c.beginPath(); c.arc(x, y, 7.5, 0, U.TAU); c.fill();
      c.strokeStyle = 'rgba(90,80,110,0.7)';
      c.lineWidth = 1.5;
      c.beginPath(); c.arc(x, y, 7.5, 0, U.TAU); c.stroke();
      // flame
      c.fillStyle = 'rgba(255,120,40,0.9)';
      c.beginPath();
      c.moveTo(x, y + 7);
      c.bezierCurveTo(x - 7, y + 3, x - 4, y - 5, x, y - 9);
      c.bezierCurveTo(x + 4, y - 5, x + 7, y + 3, x, y + 7);
      c.fill();
      c.fillStyle = 'rgba(255,190,90,0.9)';
      c.beginPath();
      c.moveTo(x, y + 4);
      c.bezierCurveTo(x - 4, y + 2, x - 2.5, y - 3, x, y - 6);
      c.bezierCurveTo(x + 2.5, y - 3, x + 4, y + 2, x, y + 4);
      c.fill();
      c.fillStyle = 'rgba(255,245,210,0.85)';
      c.beginPath(); c.ellipse(x, y + 1.5, 1.8, 2.6, 0, 0, U.TAU); c.fill();
      // embers drifting up
      c.fillStyle = 'rgba(255,200,130,0.75)';
      for (let k = 0; k < 4; k++) {
        const a = k * 1.6 + i * 0.7;
        c.beginPath();
        c.arc(x + Math.cos(a) * (4 + k), y - 5 - (k % 2) * 4, 1.1, 0, U.TAU);
        c.fill();
      }
    }
  };

  World.prototype._buildMinimap = function () {
    const cv = document.createElement('canvas');
    cv.width = 200;
    cv.height = 152;
    const c = cv.getContext('2d');
    c.fillStyle = '#0b0915';
    c.fillRect(0, 0, 200, 152);
    const colors = {};
    colors[T.CONCRETE] = '#3a3554';
    colors[T.ASPHALT] = '#211e33';
    colors[T.RUBBLE] = '#2c2538';
    colors[T.GRATE] = '#2a3048';
    colors[T.WALL] = '#8a7fa6';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        c.fillStyle = colors[this.tiles[y * COLS + x]] || '#211e33';
        c.fillRect(x * 4, y * 4, 4.2, 4.2);
      }
    }
    c.fillStyle = 'rgba(214,178,118,0.85)';
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      c.fillRect(Math.round(p.x / 16 - p.w / 32), Math.round(p.y / 16 - p.h / 32), Math.max(2, Math.round(p.w / 16)), Math.max(2, Math.round(p.h / 16)));
    }
    this.minimap = cv;
  };

  World.prototype.draw = function (ctx, camX, camY, viewW, viewH) {
    const sx = Math.max(0, Math.floor(camX - viewW / 2 - 2));
    const sy = Math.max(0, Math.floor(camY - viewH / 2 - 2));
    const ex = Math.min(WW, Math.ceil(camX + viewW / 2 + 2));
    const ey = Math.min(WH, Math.ceil(camY + viewH / 2 + 2));
    const sw = ex - sx, sh = ey - sy;
    if (sw > 0 && sh > 0) ctx.drawImage(this.canvas, sx, sy, sw, sh, sx, sy, sw, sh);
  };


  // =====================================================================
  // OSRS art override — earthy medieval palette and flat-shaded chunky art.
  // Map layout, tile collision, prop placement and colliders built above are
  // untouched; this block replaces only the pre-rendered visual pass and the
  // minimap image.
  // =====================================================================
  const WL = '#1b130b';
  const OSRS_STONE_TONES = [[156, 146, 124], [142, 132, 112], [166, 154, 130], [132, 122, 104]];
  const OSRS_PATHS = [
    [RS.SPAWN.x, RS.SPAWN.y, RS.ZONES[0].x, RS.ZONES[0].y],
    [RS.SPAWN.x, RS.SPAWN.y, RS.ZONES[1].x, RS.ZONES[1].y],
    [RS.SPAWN.x, RS.SPAWN.y, RS.ZONES[2].x, RS.ZONES[2].y],
  ];

  function wRR(c, x, y, w, h, r, fill, stroke, lw) {
    U.roundRect(c, x, y, w, h, r);
    c.fillStyle = fill;
    c.fill();
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 2; c.stroke(); }
  }

  function wPoly(c, pts, fill, stroke, lw) {
    c.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      if (i === 0) c.moveTo(pts[i], pts[i + 1]); else c.lineTo(pts[i], pts[i + 1]);
    }
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 2; c.stroke(); }
  }

  function wEll(c, x, y, rx, ry, fill, stroke, lw) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, U.TAU);
    c.fillStyle = fill;
    c.fill();
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 2; c.stroke(); }
  }

  function wShadow(c, x, y, rx, ry) {
    c.fillStyle = 'rgba(14,9,4,0.38)';
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, U.TAU);
    c.fill();
  }

  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = U.clamp(t, 0, 1);
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
  }

  function inBuilding(tx, ty) {
    for (let i = 0; i < RS.BUILDINGS.length; i++) {
      const b = RS.BUILDINGS[i];
      if (tx >= b.x0 && tx <= b.x1 && ty >= b.y0 && ty <= b.y1) return true;
    }
    return false;
  }

  // 0 = grass, 1 = dirt path/patch. Dirt paths run from the drop point to each
  // extraction ward so the isle reads like an OSRS overworld.
  function asphaltKind(tx, ty, seed) {
    const cx = (tx + 0.5) * 64, cy = (ty + 0.5) * 64;
    let md = 1e9;
    for (let i = 0; i < OSRS_PATHS.length; i++) {
      const s = OSRS_PATHS[i];
      const d = segDist(cx, cy, s[0], s[1], s[2], s[3]) + Math.sin(cy * 0.021 + tx * 0.7) * 8;
      if (d < md) md = d;
    }
    if (md < 60) return 1;
    const h = U.hash2(tx >> 1, ty >> 1, seed ^ 0x77a1);
    const h2 = U.hash2(tx, ty, seed ^ 0x3c5f);
    if (h > 0.84 && h2 > 0.42) return 1;
    return 0;
  }

  World.prototype._prerender = function () {
    const cv = document.createElement('canvas');
    cv.width = WW;
    cv.height = WH;
    const c = cv.getContext('2d');
    const rng = U.mulberry32(this.seed ^ 0x51ed270b);
    this._osrsGround(c, rng);
    this._osrsGroundDetails(c);
    this._osrsWallShadows(c);
    this._osrsProps(c);
    this._osrsWalls(c);
    this._osrsLamps(c);
    this.canvas = cv;
  };

  World.prototype._osrsGround = function (c, rng) {
    const tiles = this.tiles;
    const seed = this.seed;
    c.fillStyle = '#1c160d';
    c.fillRect(0, 0, WW, WH);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = tiles[y * COLS + x];
        const px = x * TILE, py = y * TILE;
        const h = U.hash2(x, y, seed ^ 0x11af);
        if (t === T.WALL) {
          c.fillStyle = '#2a241b';
          c.fillRect(px, py, TILE + 1, TILE + 1);
          continue;
        }
        if (t === T.CONCRETE) {
          if (inBuilding(x, y)) {
            c.fillStyle = 'rgb(' + (106 + Math.floor(h * 8)) + ',' + (102 + Math.floor(h * 8)) + ',' + (88 + Math.floor(h * 7)) + ')';
          } else {
            c.fillStyle = 'rgb(' + (96 + Math.floor(h * 8)) + ',' + (88 + Math.floor(h * 8)) + ',' + (72 + Math.floor(h * 7)) + ')';
          }
          c.fillRect(px, py, TILE + 1, TILE + 1);
        } else if (t === T.GRATE) {
          c.fillStyle = 'rgb(' + (50 + Math.floor(h * 6)) + ',' + (43 + Math.floor(h * 5)) + ',' + (36 + Math.floor(h * 5)) + ')';
          c.fillRect(px, py, TILE + 1, TILE + 1);
        } else if (t === T.RUBBLE) {
          c.fillStyle = 'rgb(' + (108 + Math.floor(h * 12)) + ',' + (88 + Math.floor(h * 10)) + ',' + (60 + Math.floor(h * 8)) + ')';
          c.fillRect(px, py, TILE + 1, TILE + 1);
        } else if (asphaltKind(x, y, seed) === 1) {
          c.fillStyle = 'rgb(' + (118 + Math.floor(h * 14)) + ',' + (96 + Math.floor(h * 12)) + ',' + (66 + Math.floor(h * 10)) + ')';
          c.fillRect(px, py, TILE + 1, TILE + 1);
        } else {
          c.fillStyle = 'rgb(' + (66 + Math.floor(h * 18)) + ',' + (108 + Math.floor(h * 18)) + ',' + (44 + Math.floor(h * 10)) + ')';
          c.fillRect(px, py, TILE + 1, TILE + 1);
        }
      }
    }
    // Soft tonal blotches: warm sun patches, mossy hollows and shadow pools.
    for (let i = 0; i < 46; i++) {
      const x = rng() * WW, y = rng() * WH, r = 90 + rng() * 260;
      const k = rng();
      let col0, col1;
      if (k < 0.36) { col0 = 'rgba(30,20,8,0.14)'; col1 = 'rgba(30,20,8,0)'; }
      else if (k < 0.72) { col0 = 'rgba(130,150,70,0.055)'; col1 = 'rgba(130,150,70,0)'; }
      else { col0 = 'rgba(255,236,170,0.06)'; col1 = 'rgba(255,236,170,0)'; }
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, col0);
      g.addColorStop(1, col1);
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  };

  function drawGrassTile(c, px, py, x, y, seed) {
    const n = 2 + Math.floor(U.hash2(x + 5, y + 3, seed ^ 0x88b1) * 2);
    c.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const hx = U.hash2(x + i * 7 + 1, y + i * 3, seed ^ 0x2c1);
      const hy = U.hash2(x + i * 5 + 2, y + i * 9, seed ^ 0x9a2);
      const tx = px + 6 + hx * 52, ty = py + 8 + hy * 46;
      c.lineWidth = 1.7;
      c.strokeStyle = 'rgba(34,70,24,0.8)';
      c.beginPath();
      c.moveTo(tx, ty + 5); c.lineTo(tx - 2.2, ty - 2);
      c.moveTo(tx, ty + 5); c.lineTo(tx + 2.4, ty - 1.5);
      c.stroke();
      c.strokeStyle = 'rgba(148,190,96,0.75)';
      c.lineWidth = 1.3;
      c.beginPath();
      c.moveTo(tx, ty + 5); c.lineTo(tx + 0.8, ty - 4.5);
      c.stroke();
    }
    // Wildflowers on some tiles.
    const hf = U.hash2(x + 11, y + 17, seed ^ 0x71e3);
    if (hf < 0.24) {
      const fx = px + 10 + U.hash2(x + 3, y + 8, seed ^ 0x11) * 44;
      const fy = py + 10 + U.hash2(x + 7, y + 4, seed ^ 0x22) * 44;
      const white = hf < 0.12;
      c.fillStyle = white ? '#f4f1dc' : '#ffe066';
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + 0.4;
        c.beginPath(); c.arc(fx + Math.cos(a) * 1.9, fy + Math.sin(a) * 1.9, 1.5, 0, U.TAU); c.fill();
      }
      c.fillStyle = white ? '#ffd166' : '#c98a1c';
      c.beginPath(); c.arc(fx, fy, 1.1, 0, U.TAU); c.fill();
      c.strokeStyle = 'rgba(34,70,24,0.8)';
      c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(fx, fy + 1); c.lineTo(fx, fy + 5); c.stroke();
    }
    // Grass grain specks.
    c.fillStyle = 'rgba(60,80,34,0.4)';
    for (let i = 0; i < 2; i++) {
      const hx = U.hash2(x + 21 + i, y + 29, seed ^ 0x5c);
      const hy = U.hash2(x + 31, y + 19 + i, seed ^ 0x6d);
      c.beginPath(); c.arc(px + 5 + hx * 54, py + 5 + hy * 54, 1.2, 0, U.TAU); c.fill();
    }
  }

  function drawDirtTile(c, px, py, x, y, seed) {
    // Speckled earth.
    for (let i = 0; i < 4; i++) {
      const hx = U.hash2(x + i * 3 + 1, y + i * 7, seed ^ 0x1d1);
      const hy = U.hash2(x + i * 9, y + i * 3 + 2, seed ^ 0x2e2);
      c.fillStyle = (i % 2 === 0) ? 'rgba(70,50,28,0.42)' : 'rgba(170,146,104,0.35)';
      c.beginPath(); c.arc(px + 5 + hx * 54, py + 5 + hy * 54, 1.3 + (i % 2) * 0.4, 0, U.TAU); c.fill();
    }
    // Pebbles.
    const hp = U.hash2(x + 13, y + 27, seed ^ 0x3f3);
    if (hp < 0.5) {
      const hx = U.hash2(x + 5, y + 9, seed ^ 0x4a4);
      const hy = U.hash2(x + 7, y + 15, seed ^ 0x5b5);
      const sx = px + 8 + hx * 48, sy = py + 8 + hy * 48;
      wEll(c, sx, sy, 3.2, 2.2, '#a99878', 'rgba(60,42,20,0.8)', 1.2);
      c.fillStyle = 'rgba(255,235,190,0.4)';
      c.beginPath(); c.ellipse(sx - 0.8, sy - 0.8, 1.6, 1.0, 0.2, 0, U.TAU); c.fill();
    }
    // Grass tufts along the path edge.
    const hg = U.hash2(x + 3, y + 21, seed ^ 0x6c6);
    if (hg < 0.35) {
      const tx = px + (hg < 0.17 ? 7 : 52), ty = py + 12 + U.hash2(x, y + 2, seed ^ 0x7d7) * 36;
      c.strokeStyle = 'rgba(38,74,26,0.8)';
      c.lineWidth = 1.6;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(tx, ty + 4); c.lineTo(tx - 1.8, ty - 2);
      c.moveTo(tx, ty + 4); c.lineTo(tx + 2, ty - 1);
      c.stroke();
    }
  }

  function drawCobbleTile(c, px, py, x, y, seed) {
    for (let ry = 0; ry < 4; ry++) {
      for (let rx = 0; rx < 4; rx++) {
        const ch = U.hash2(x * 4 + rx, y * 4 + ry, seed ^ 0x55a1);
        const worn = U.hash2(x + rx * 5, y + ry * 3, seed ^ 0x66b2);
        const sx = px + rx * 16 + 1, sy = py + ry * 16 + 1;
        if (worn < 0.08) {
          // Worn cobble: bare dirt patch in the courtyard.
          c.fillStyle = '#8a7350';
          U.roundRect(c, sx, sy, 14, 14, 2.5); c.fill();
          c.fillStyle = 'rgba(70,50,28,0.4)';
          c.beginPath(); c.arc(sx + 6, sy + 8, 2, 0, U.TAU); c.fill();
          continue;
        }
        const tone = OSRS_STONE_TONES[Math.floor(ch * OSRS_STONE_TONES.length)];
        const f = 0.9 + U.hash2(x + rx * 3, y + ry * 7, seed ^ 0x77c3) * 0.2;
        U.roundRect(c, sx, sy, 14, 14, 3);
        c.fillStyle = 'rgb(' + Math.round(tone[0] * f) + ',' + Math.round(tone[1] * f) + ',' + Math.round(tone[2] * f) + ')';
        c.fill();
        c.strokeStyle = 'rgba(30,24,14,0.55)';
        c.lineWidth = 1.2;
        c.stroke();
        c.strokeStyle = 'rgba(255,244,214,0.18)';
        c.lineWidth = 1;
        c.beginPath(); c.moveTo(sx + 2.4, sy + 2); c.lineTo(sx + 11.6, sy + 2); c.stroke();
      }
    }
  }

  function drawDungeonFloor(c, px, py, x, y, seed) {
    for (let ry = 0; ry < 2; ry++) {
      for (let rx = 0; rx < 2; rx++) {
        const sh = U.hash2(x * 2 + rx, y * 2 + ry, seed ^ 0x9e37);
        const sx = px + rx * 32 + 1.4, sy = py + ry * 32 + 1.4;
        const tone = 0.88 + sh * 0.24;
        U.roundRect(c, sx, sy, 29.2, 29.2, 3);
        c.fillStyle = 'rgb(' + Math.round(134 * tone) + ',' + Math.round(127 * tone) + ',' + Math.round(110 * tone) + ')';
        c.fill();
        c.strokeStyle = 'rgba(34,28,18,0.6)';
        c.lineWidth = 1.2;
        c.stroke();
        c.strokeStyle = 'rgba(255,244,214,0.14)';
        c.lineWidth = 1;
        c.beginPath(); c.moveTo(sx + 3, sy + 2.6); c.lineTo(sx + 25, sy + 2.6); c.stroke();
      }
    }
    const h = U.hash2(x, y, seed ^ 0x3f8c);
    if (h < 0.26) {
      const cx = px + 14 + U.hash2(x + 2, y + 5, seed ^ 0x4a) * 32;
      c.strokeStyle = 'rgba(40,32,20,0.6)';
      c.lineWidth = 1.3;
      c.beginPath(); c.moveTo(cx, py + 4); c.lineTo(cx + 3, py + 18); c.lineTo(cx - 3, py + 28); c.stroke();
    }
    if (h > 0.8) {
      const mx = px + 8 + U.hash2(x + 5, y + 1, seed ^ 0x5b) * 48;
      const my = py + 8 + U.hash2(x + 9, y + 3, seed ^ 0x6c) * 48;
      const rg = c.createRadialGradient(mx, my, 0, mx, my, 14);
      rg.addColorStop(0, 'rgba(74,118,66,0.5)');
      rg.addColorStop(1, 'rgba(74,118,66,0)');
      c.fillStyle = rg;
      c.fillRect(mx - 14, my - 14, 28, 28);
    }
    if (h > 0.93) {
      c.fillStyle = 'rgba(255,244,214,0.25)';
      c.beginPath();
      c.moveTo(px + 3, py + 3); c.lineTo(px + 15, py + 3); c.lineTo(px + 3, py + 13);
      c.closePath();
      c.fill();
    }
  }

  function drawForgeFloor(c, px, py, x, y, seed) {
    for (let ry = 0; ry < 2; ry++) {
      for (let rx = 0; rx < 2; rx++) {
        const sh = U.hash2(x * 2 + rx, y * 2 + ry, seed ^ 0xab13);
        const sx = px + rx * 32 + 1.4, sy = py + ry * 32 + 1.4;
        const tone = 0.86 + sh * 0.22;
        U.roundRect(c, sx, sy, 29.2, 29.2, 2.6);
        c.fillStyle = 'rgb(' + Math.round(88 * tone) + ',' + Math.round(78 * tone) + ',' + Math.round(64 * tone) + ')';
        c.fill();
        c.strokeStyle = 'rgba(16,11,6,0.7)';
        c.lineWidth = 1.3;
        c.stroke();
        c.strokeStyle = 'rgba(255,200,130,0.12)';
        c.lineWidth = 1;
        c.beginPath(); c.moveTo(sx + 3, sy + 2.6); c.lineTo(sx + 25, sy + 2.6); c.stroke();
      }
    }
    const h = U.hash2(x, y, seed ^ 0xc4f1);
    if (h < 0.42) {
      const ex = px + 10 + U.hash2(x + 4, y + 2, seed ^ 0xd5) * 34;
      const ey = py + 14 + U.hash2(x + 6, y + 7, seed ^ 0xe6) * 30;
      const glow = c.createRadialGradient(ex, ey, 0, ex, ey, 20);
      glow.addColorStop(0, 'rgba(255,150,60,0.35)');
      glow.addColorStop(1, 'rgba(255,150,60,0)');
      c.fillStyle = glow;
      c.fillRect(ex - 20, ey - 20, 40, 40);
      c.strokeStyle = 'rgba(255,170,80,0.8)';
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(ex - 10, ey + 7); c.lineTo(ex - 3, ey - 2); c.lineTo(ex + 1, ey + 3);
      c.lineTo(ex + 6, ey - 6); c.lineTo(ex + 11, ey + 2);
      c.stroke();
      c.strokeStyle = 'rgba(255,230,170,0.85)';
      c.lineWidth = 0.9;
      c.beginPath(); c.moveTo(ex - 8, ey + 5); c.lineTo(ex - 3, ey - 1); c.stroke();
    }
    for (let i = 0; i < 3; i++) {
      const eh = U.hash2(x + i * 13, y + i * 7, seed ^ 0xf7);
      c.fillStyle = 'rgba(255,180,90,0.6)';
      c.beginPath();
      c.arc(px + 6 + eh * 52, py + 6 + U.hash2(x + i, y + i * 3, seed ^ 0x1a) * 52, 1.2, 0, U.TAU);
      c.fill();
    }
  }

  function drawRubbleTile(c, px, py, x, y, seed) {
    for (let i = 0; i < 3; i++) {
      const hx = U.hash2(x + i * 4 + 1, y + i * 5, seed ^ 0x2a1);
      const hy = U.hash2(x + i * 7, y + i * 3 + 4, seed ^ 0x3b2);
      c.fillStyle = 'rgba(62,42,22,0.45)';
      c.beginPath(); c.arc(px + 6 + hx * 52, py + 6 + hy * 52, 1.5, 0, U.TAU); c.fill();
    }
    const count = 1 + Math.floor(U.hash2(x + 3, y + 9, seed ^ 0x4c3) * 3);
    for (let i = 0; i < count; i++) {
      const hx = U.hash2(x + i * 11 + 2, y + i * 5 + 1, seed ^ 0x5d4);
      const hy = U.hash2(x + i * 3 + 8, y + i * 7 + 6, seed ^ 0x6e5);
      const sx = px + 8 + hx * 44, sy = py + 8 + hy * 42;
      const sz = 4 + U.hash2(x + i * 5, y + i * 2, seed ^ 0x7f6) * 5;
      c.save();
      c.translate(sx, sy);
      c.rotate((hx - 0.5) * 0.8);
      wRR(c, -sz, -sz * 0.7, sz * 2, sz * 1.4, 1.6, i % 2 === 0 ? '#9a9180' : '#837a69', WL, 1.6);
      c.fillStyle = 'rgba(255,244,214,0.22)';
      c.fillRect(-sz + 2, -sz * 0.7 + 1.4, sz * 2 - 4, 1.6);
      c.restore();
    }
    const hw = U.hash2(x + 5, y + 15, seed ^ 0x8a7);
    if (hw < 0.4) {
      const wx = px + 8 + U.hash2(x + 2, y + 4, seed ^ 0x9b8) * 48;
      const wy = py + 10 + U.hash2(x + 6, y + 8, seed ^ 0xac9) * 44;
      c.strokeStyle = 'rgba(46,84,30,0.85)';
      c.lineWidth = 1.7;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(wx, wy + 4); c.lineTo(wx - 2, wy - 3);
      c.moveTo(wx, wy + 4); c.lineTo(wx + 2.4, wy - 2);
      c.stroke();
    }
  }

  World.prototype._osrsGroundDetails = function (c) {
    const tiles = this.tiles;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = tiles[y * COLS + x];
        if (t === T.WALL) continue;
        const px = x * TILE, py = y * TILE;
        if (t === T.CONCRETE) {
          if (inBuilding(x, y)) drawDungeonFloor(c, px, py, x, y, this.seed);
          else drawCobbleTile(c, px, py, x, y, this.seed);
        } else if (t === T.GRATE) {
          drawForgeFloor(c, px, py, x, y, this.seed);
        } else if (t === T.RUBBLE) {
          drawRubbleTile(c, px, py, x, y, this.seed);
        } else if (asphaltKind(x, y, this.seed) === 1) {
          drawDirtTile(c, px, py, x, y, this.seed);
        } else {
          drawGrassTile(c, px, py, x, y, this.seed);
        }
      }
    }
    // Faint tile seams, like OSRS tile blends.
    c.fillStyle = 'rgba(16,11,5,0.08)';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (tiles[y * COLS + x] === T.WALL) continue;
        c.fillRect(x * TILE + TILE - 1, y * TILE, 1, TILE);
        c.fillRect(x * TILE, y * TILE + TILE - 1, TILE, 1);
      }
    }
  };

  World.prototype._osrsWallShadows = function (c) {
    const tiles = this.tiles;
    c.fillStyle = 'rgba(14,9,4,0.36)';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (tiles[y * COLS + x] !== T.WALL) continue;
        c.fillRect(x * TILE + 10, y * TILE + 12, TILE, TILE);
      }
    }
  };

  World.prototype._osrsWalls = function (c) {
    const tiles = this.tiles;
    // Dark mortar base.
    c.fillStyle = '#2a241b';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (tiles[y * COLS + x] === T.WALL) c.fillRect(x * TILE, y * TILE, TILE + 1, TILE + 1);
      }
    }
    // Chunky stone blocks with beveled rims, cracks, moss and gold runes.
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (tiles[y * COLS + x] !== T.WALL) continue;
        const px = x * TILE, py = y * TILE;
        const h = U.hash2(x, y, this.seed ^ 0x5a17c3);
        const h2 = U.hash2(x + 11, y - 7, this.seed ^ 0x3d1f);
        const tone = 0.9 + h * 0.22;
        c.fillStyle = 'rgb(' + Math.round(126 * tone) + ',' + Math.round(118 * tone) + ',' + Math.round(98 * tone) + ')';
        c.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
        const g = c.createLinearGradient(px, py, px + TILE, py + TILE);
        g.addColorStop(0, 'rgba(255,240,200,0.14)');
        g.addColorStop(0.45, 'rgba(255,240,200,0)');
        g.addColorStop(1, 'rgba(20,14,8,0.28)');
        c.fillStyle = g;
        c.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
        // Brick courses.
        c.strokeStyle = 'rgba(32,26,18,0.62)';
        c.lineWidth = 1.8;
        c.beginPath();
        c.moveTo(px + 4, py + 31); c.lineTo(px + TILE - 4, py + 31);
        const j1 = 12 + Math.floor(h * 34);
        const j2 = 12 + Math.floor(h2 * 34);
        c.moveTo(px + j1, py + 4); c.lineTo(px + j1, py + 31);
        c.moveTo(px + j2, py + 32); c.lineTo(px + j2, py + TILE - 4);
        c.stroke();
        // Seam highlights.
        c.strokeStyle = 'rgba(255,235,195,0.16)';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(px + 4, py + 32.6); c.lineTo(px + TILE - 4, py + 32.6);
        c.moveTo(px + j1 + 1.4, py + 4); c.lineTo(px + j1 + 1.4, py + 29);
        c.stroke();
        // Cracks.
        if (h2 < 0.30) {
          c.strokeStyle = 'rgba(30,24,16,0.65)';
          c.lineWidth = 1.4;
          const cx = px + 8 + h * 44;
          c.beginPath();
          c.moveTo(cx, py + 4); c.lineTo(cx + 3, py + 18); c.lineTo(cx - 3, py + 28);
          c.stroke();
        }
        // Moss creeping down the stone.
        if (h > 0.72) {
          const mx = px + 12 + h2 * 38;
          const my = py + TILE - 8 - h * 8;
          const rg = c.createRadialGradient(mx, my, 0, mx, my, 14);
          rg.addColorStop(0, 'rgba(86,130,70,0.55)');
          rg.addColorStop(1, 'rgba(86,130,70,0)');
          c.fillStyle = rg;
          c.fillRect(mx - 14, my - 14, 28, 28);
        }
        // Carved gold rune on some blocks.
        if (h2 < 0.20) {
          const rv = Math.floor(h2 * 100) % 8;
          const gx = px + 26 + h * 12, gy = py + 18 + h2 * 24;
          const glow = c.createRadialGradient(gx, gy, 0, gx, gy, 16);
          glow.addColorStop(0, 'rgba(255,190,90,0.28)');
          glow.addColorStop(1, 'rgba(255,190,90,0)');
          c.fillStyle = glow;
          c.fillRect(gx - 16, gy - 16, 32, 32);
          drawRuneGlyph(c, gx, gy, 7.5, rv, 'rgba(255,200,110,0.8)', 2);
        }
        // Chipped corner chip.
        if (h < 0.15) {
          c.fillStyle = 'rgba(255,240,200,0.14)';
          c.beginPath();
          c.moveTo(px + 3, py + 3); c.lineTo(px + 14, py + 3); c.lineTo(px + 3, py + 12);
          c.closePath();
          c.fill();
        }
        // Exposed-face rims.
        const up = this.tileAt(x, y - 1) !== T.WALL;
        const dn = this.tileAt(x, y + 1) !== T.WALL;
        const lf = this.tileAt(x - 1, y) !== T.WALL;
        const rt = this.tileAt(x + 1, y) !== T.WALL;
        if (up) {
          c.fillStyle = '#b9a986';
          c.fillRect(px, py, TILE, 4);
          c.fillStyle = 'rgba(255,245,220,0.4)';
          c.fillRect(px, py, TILE, 1.4);
        }
        if (lf) {
          c.fillStyle = '#a89877';
          c.fillRect(px, py, 4, TILE);
        }
        if (dn) {
          c.fillStyle = '#3c3425';
          c.fillRect(px, py + TILE - 4, TILE, 4);
        }
        if (rt) {
          c.fillStyle = '#342d20';
          c.fillRect(px + TILE - 4, py, 4, TILE);
        }
      }
    }
  };

  // ---------------------------------------------------------- OSRS props
  function osrsContainerProp(c, p) {
    const w = 116, h = 54;
    c.lineJoin = 'round';
    wRR(c, -w / 2, -h / 2, w, h, 4, '#6f5230', WL, 3);
    wRR(c, -w / 2 + 1.5, -h / 2 + 1.5, w - 3, 17, 3, '#94713f', WL, 2.4);
    c.fillStyle = '#b08a50';
    c.fillRect(-w / 2 + 5, -h / 2 + 4, w - 10, 3.4);
    c.strokeStyle = WL;
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(-w / 2 + 2, -h / 2 + 19); c.lineTo(w / 2 - 2, -h / 2 + 19); c.stroke();
    c.fillStyle = '#5a4125';
    c.fillRect(-w / 2 + 3, h / 2 - 12, w - 6, 9.5);
    for (let i = 0; i < 5; i++) {
      const px = -w / 2 + 14 + i * 22;
      c.strokeStyle = 'rgba(27,19,11,0.7)';
      c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(px, -h / 2 + 20); c.lineTo(px, h / 2 - 3); c.stroke();
      c.strokeStyle = 'rgba(255,230,180,0.14)';
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(px + 2, -h / 2 + 21); c.lineTo(px + 2, h / 2 - 4); c.stroke();
    }
    // Iron straps with rivets.
    const straps = [-w / 2 + 17, w / 2 - 23];
    for (let i = 0; i < straps.length; i++) {
      const sx = straps[i];
      wRR(c, sx, -h / 2 + 20, 6, h - 24, 1, '#4e5259', WL, 1.6);
      c.fillStyle = 'rgba(255,255,255,0.22)';
      c.fillRect(sx + 1.4, -h / 2 + 21.4, 2, h - 27);
      c.fillStyle = '#b8ae96';
      c.beginPath(); c.arc(sx + 3, -h / 2 + 25, 1.3, 0, U.TAU); c.fill();
      c.beginPath(); c.arc(sx + 3, h / 2 - 8, 1.3, 0, U.TAU); c.fill();
    }
    // Brass corner caps.
    const corners = [
      [-w / 2 + 4, -h / 2 + 4], [w / 2 - 14, -h / 2 + 4],
      [-w / 2 + 4, h / 2 - 10], [w / 2 - 14, h / 2 - 10],
    ];
    for (let i = 0; i < corners.length; i++) {
      wRR(c, corners[i][0], corners[i][1], 10, 8, 1.6, '#b89345', WL, 1.6);
    }
    // Brass lock plate.
    wEll(c, 0, 3, 10, 10, '#d9b45a', WL, 2.2);
    wEll(c, 0, 3, 4.2, 4.2, WL, null, 0);
    c.fillStyle = '#6a5320';
    c.fillRect(-2, 3, 4, 6);
    const gl = c.createRadialGradient(0, 3, 0, 0, 3, 16);
    gl.addColorStop(0, 'rgba(255,205,100,0.28)');
    gl.addColorStop(1, 'rgba(255,205,100,0)');
    c.fillStyle = gl;
    c.fillRect(-16, -13, 32, 32);
  }

  function osrsCrateProp(c, p) {
    const w = 44, h = 44;
    c.lineJoin = 'round';
    wRR(c, -w / 2, -h / 2, w, h, 3, '#7b5b36', WL, 2.8);
    wRR(c, -w / 2 + 2.5, -h / 2 + 2.5, w - 5, h - 5, 2, '#916d43', WL, 1.8);
    c.fillStyle = 'rgba(60,40,20,0.35)';
    for (let i = 1; i < 4; i++) c.fillRect(-w / 2 + 4, -h / 2 + i * 11, w - 8, 1.4);
    c.strokeStyle = 'rgba(255,235,190,0.2)';
    c.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      c.beginPath(); c.moveTo(-w / 2 + 5, -h / 2 + i * 11 + 2); c.lineTo(w / 2 - 5, -h / 2 + i * 11 + 2); c.stroke();
    }
    // Cross braces.
    c.strokeStyle = WL;
    c.lineWidth = 3.4;
    c.beginPath();
    c.moveTo(-w / 2 + 6, -h / 2 + 6); c.lineTo(w / 2 - 6, h / 2 - 6);
    c.moveTo(w / 2 - 6, -h / 2 + 6); c.lineTo(-w / 2 + 6, h / 2 - 6);
    c.stroke();
    c.strokeStyle = '#a07a4a';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-w / 2 + 6, -h / 2 + 6); c.lineTo(w / 2 - 6, h / 2 - 6);
    c.moveTo(w / 2 - 6, -h / 2 + 6); c.lineTo(-w / 2 + 6, h / 2 - 6);
    c.stroke();
    // Iron corner plates.
    const cs = [[-w / 2 + 1, -h / 2 + 1], [w / 2 - 9, -h / 2 + 1], [-w / 2 + 1, h / 2 - 9], [w / 2 - 9, h / 2 - 9]];
    for (let i = 0; i < cs.length; i++) {
      wRR(c, cs[i][0], cs[i][1], 8, 8, 1.5, '#4e5259', WL, 1.5);
      c.fillStyle = '#b0a892';
      c.beginPath(); c.arc(cs[i][0] + 4, cs[i][1] + 4, 1.4, 0, U.TAU); c.fill();
    }
  }

  function osrsBarrelProp(c, p) {
    const r = 17;
    wEll(c, 0, 0, r, r, '#7b5a33', WL, 2.8);
    wEll(c, 0, 0, r - 3.2, r - 3.2, '#8e6b3f', WL, 1.8);
    c.strokeStyle = 'rgba(60,40,20,0.6)';
    c.lineWidth = 1.4;
    for (let i = -2; i <= 2; i++) {
      const off = i * 4.8;
      const half = Math.sqrt(Math.max(0, (r - 4) * (r - 4) - off * off));
      c.beginPath(); c.moveTo(-half, off); c.lineTo(half, off); c.stroke();
    }
    c.strokeStyle = '#4a4e55';
    c.lineWidth = 2.2;
    c.beginPath(); c.arc(0, 0, r - 1.2, 0, U.TAU); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.25)';
    c.lineWidth = 1;
    c.beginPath(); c.arc(0, 0, r - 1.2, -Math.PI * 0.9, -Math.PI * 0.1); c.stroke();
    c.strokeStyle = 'rgba(255,230,180,0.3)';
    c.lineWidth = 1.4;
    c.beginPath(); c.arc(0, 0, r - 3.8, -Math.PI * 0.95, -Math.PI * 0.3); c.stroke();
    wEll(c, 0, 0, 3.2, 3.2, '#5a4125', WL, 1.4);
  }

  function osrsBarrierProp(c, p) {
    const w = 84, h = 20;
    c.lineJoin = 'round';
    wRR(c, -w / 2, -h / 2, w, h, 2.5, '#4a3520', WL, 2.6);
    wRR(c, -w / 2 + 2, -h / 2 + 2, w - 4, 7, 1.5, '#7d5c37', WL, 1.8);
    wRR(c, -w / 2 + 2, 1, w - 4, 7, 1.5, '#6b4d2c', WL, 1.8);
    c.strokeStyle = 'rgba(255,235,190,0.22)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-w / 2 + 5, -h / 2 + 3.6); c.lineTo(w / 2 - 5, -h / 2 + 3.6);
    c.moveTo(-w / 2 + 5, 3.6); c.lineTo(w / 2 - 5, 3.6);
    c.stroke();
    wRR(c, -w / 2 + 1.5, -h / 2 + 1, 7, h - 2, 1.2, '#4e5259', WL, 1.5);
    wRR(c, w / 2 - 8.5, -h / 2 + 1, 7, h - 2, 1.2, '#4e5259', WL, 1.5);
    // Iron stakes.
    for (let i = 0; i < 4; i++) {
      const sx = -w / 2 + 16 + i * 17.3;
      c.strokeStyle = WL;
      c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(sx, -h / 2 + 5); c.lineTo(sx + 2, -h / 2 - 2); c.stroke();
      c.strokeStyle = '#b89345';
      c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(sx, -h / 2 + 5); c.lineTo(sx + 2, -h / 2 - 1.5); c.stroke();
    }
  }

  function osrsWreckProp(c, p) {
    const w = 104, h = 54;
    c.lineJoin = 'round';
    // Stone rubble base.
    wRR(c, -w / 2, h / 2 - 18, w, 18, 3, '#5d5748', WL, 2.4);
    c.fillStyle = '#7c7562';
    c.fillRect(-w / 2 + 3, h / 2 - 16, w - 6, 4);
    const chunks = [[-36, 10, 16, 9, -0.2], [-12, 12, 18, 8, 0.1], [12, 11, 14, 9, 0.25], [34, 10, 14, 8, -0.15]];
    for (let i = 0; i < chunks.length; i++) {
      const q = chunks[i];
      c.save();
      c.translate(q[0], q[1]);
      c.rotate(q[4]);
      wRR(c, -q[2] / 2, -q[3] / 2, q[2], q[3], 2, i % 2 ? '#8a8172' : '#7a7260', WL, 1.8);
      c.fillStyle = 'rgba(255,244,214,0.2)';
      c.fillRect(-q[2] / 2 + 2, -q[3] / 2 + 1.4, q[2] - 4, 1.4);
      c.restore();
    }
    // Broken cart bed tipped over.
    c.save();
    c.translate(-8, -6);
    c.rotate(-0.14);
    wRR(c, -36, -12, 72, 22, 2.5, '#6b4f2c', WL, 2.6);
    c.strokeStyle = 'rgba(27,19,11,0.7)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(-34, -5); c.lineTo(34, -5);
    c.moveTo(-34, 2); c.lineTo(34, 2);
    c.stroke();
    c.fillStyle = 'rgba(255,235,190,0.2)';
    c.fillRect(-34, -10, 68, 2.4);
    wRR(c, -26, -13, 5, 24, 1, '#4e5259', WL, 1.4);
    wRR(c, 20, -13, 5, 24, 1, '#4e5259', WL, 1.4);
    wPoly(c, [36, -12, 44, -8, 38, -2, 40, 4, 36, 8, 36, 10], '#8c6a3f', WL, 1.8);
    c.restore();
    // Half-buried wheel.
    c.save();
    c.translate(26, 6);
    c.rotate(0.3);
    c.strokeStyle = WL;
    c.lineWidth = 5;
    c.beginPath(); c.arc(0, 0, 16, 0, U.TAU); c.stroke();
    c.strokeStyle = '#7b5a33';
    c.lineWidth = 2.4;
    c.beginPath(); c.arc(0, 0, 16, 0, U.TAU); c.stroke();
    c.strokeStyle = WL;
    c.lineWidth = 3.4;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(14, 4); c.moveTo(0, 0); c.lineTo(-10, -10); c.stroke();
    c.strokeStyle = '#a07a4a';
    c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(13, 4); c.moveTo(0, 0); c.lineTo(-9, -10); c.stroke();
    wEll(c, 0, 0, 4.5, 4.5, '#4e5259', WL, 1.6);
    c.restore();
    // Fallen beam.
    c.save();
    c.translate(-34, 4);
    c.rotate(0.9);
    wRR(c, -22, -3, 44, 6, 2, '#5a4125', WL, 1.8);
    c.restore();
  }

  function osrsPipeProp(c, p) {
    const w = 150, h = 24;
    c.lineJoin = 'round';
    wRR(c, -w / 2, -h / 2, w, h, 3, '#6b4f2c', WL, 2.6);
    wRR(c, -w / 2 + 2, -h / 2 + 2, w - 4, h - 6, 2, '#7d5c37', null, 0);
    c.fillStyle = 'rgba(255,235,190,0.24)';
    c.fillRect(-w / 2 + 4, -h / 2 + 3.5, w - 8, 2.6);
    c.strokeStyle = 'rgba(40,26,12,0.45)';
    c.lineWidth = 1.3;
    for (let i = 0; i < 3; i++) {
      const gy = -h / 2 + 7 + i * 4.4;
      c.beginPath();
      c.moveTo(-w / 2 + 8, gy); c.lineTo(-w / 2 + 40, gy + 0.8);
      c.moveTo(-w / 2 + 60, gy - 0.4); c.lineTo(w / 2 - 10, gy + 0.4);
      c.stroke();
    }
    const bands = [-w / 2 + 16, -8, w / 2 - 34];
    for (let i = 0; i < bands.length; i++) {
      wRR(c, bands[i], -h / 2 + 1, 9, h - 2, 1.5, '#4e5259', WL, 1.8);
      c.fillStyle = 'rgba(255,255,255,0.22)';
      c.fillRect(bands[i] + 1.8, -h / 2 + 2.6, 2.4, h - 5.2);
      c.fillStyle = '#b8ae96';
      c.beginPath(); c.arc(bands[i] + 4.5, 0, 1.6, 0, U.TAU); c.fill();
    }
    wRR(c, -w / 2 + 1, -h / 2 + 1.5, 7, h - 3, 1.5, '#5a5e66', WL, 1.8);
    wRR(c, w / 2 - 8, -h / 2 + 1.5, 7, h - 3, 1.5, '#5a5e66', WL, 1.8);
    c.strokeStyle = WL;
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(w / 2 - 30, -h / 2 + 2); c.lineTo(w / 2 - 26, 0); c.lineTo(w / 2 - 30, h / 2 - 2);
    c.stroke();
  }

  function osrsTankProp(c, p) {
    const r = 30;
    c.lineJoin = 'round';
    wEll(c, 0, 0, r, r, '#6d4f2c', WL, 3);
    wEll(c, 0, 0, r - 5, r - 5, '#8a663c', WL, 2.2);
    c.strokeStyle = 'rgba(60,40,20,0.55)';
    c.lineWidth = 1.6;
    for (let i = -2; i <= 2; i++) {
      const off = i * 8.4;
      const half = Math.sqrt(Math.max(0, (r - 7) * (r - 7) - off * off));
      c.beginPath(); c.moveTo(off, -half); c.lineTo(off, half); c.stroke();
    }
    c.strokeStyle = 'rgba(255,235,190,0.2)';
    c.lineWidth = 1.2;
    for (let i = -2; i <= 2; i++) {
      const off = i * 8.4 + 1.6;
      const half = Math.sqrt(Math.max(0, (r - 8) * (r - 8) - off * off));
      c.beginPath(); c.moveTo(off, -half); c.lineTo(off, half); c.stroke();
    }
    c.strokeStyle = '#4a4e55';
    c.lineWidth = 3;
    c.beginPath(); c.arc(0, 0, r - 2.2, 0, U.TAU); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.24)';
    c.lineWidth = 1.2;
    c.beginPath(); c.arc(0, 0, r - 2.2, -Math.PI * 0.95, -Math.PI * 0.25); c.stroke();
    c.strokeStyle = '#4a4e55';
    c.lineWidth = 2;
    c.beginPath(); c.arc(0, 0, r - 9.5, 0, U.TAU); c.stroke();
    c.fillStyle = '#c9a45a';
    for (let i = 0; i < 6; i++) {
      const a = i * (U.TAU / 6) + 0.4;
      c.beginPath(); c.arc(Math.cos(a) * (r - 6), Math.sin(a) * (r - 6), 1.7, 0, U.TAU); c.fill();
    }
    // Cross brace.
    c.strokeStyle = WL;
    c.lineWidth = 3.2;
    c.beginPath();
    c.moveTo(-r + 6, -r + 8); c.lineTo(r - 6, r - 8);
    c.moveTo(r - 6, -r + 8); c.lineTo(-r + 6, r - 8);
    c.stroke();
    c.strokeStyle = '#a07a4a';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(-r + 6, -r + 8); c.lineTo(r - 6, r - 8);
    c.moveTo(r - 6, -r + 8); c.lineTo(-r + 6, r - 8);
    c.stroke();
    // Centre bung.
    wEll(c, 0, 0, 6.5, 6.5, '#d9b45a', WL, 2);
    wEll(c, 0, 0, 2.8, 2.8, WL, null, 0);
  }

  World.prototype._osrsProps = function (c) {
    const props = this.props;
    // Soft ground shadows.
    c.save();
    c.fillStyle = 'rgba(14,9,4,0.38)';
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      c.save();
      c.translate(p.x + 8, p.y + 11);
      if (p.type === 'barrel' || p.type === 'tank') {
        c.beginPath(); c.ellipse(0, 0, p.r + 2, p.r * 0.72, 0, 0, U.TAU); c.fill();
      } else if (p.type === 'pipe') {
        if (p.vertical) c.rotate(Math.PI / 2);
        c.beginPath(); c.ellipse(0, 2, p.baseW / 2, 10, 0, 0, U.TAU); c.fill();
      } else {
        if (p.vertical) c.rotate(Math.PI / 2);
        U.roundRect(c, -p.baseW / 2, -p.baseH / 2 + 4, p.baseW, p.baseH, 4);
        c.fill();
      }
      c.restore();
    }
    c.restore();
    // Bodies, painter-sorted by y.
    const sorted = props.slice().sort(function (a, b) { return a.y - b.y; });
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      c.save();
      c.translate(p.x, p.y);
      if (p.vertical && p.type !== 'barrel' && p.type !== 'tank') c.rotate(Math.PI / 2);
      switch (p.type) {
        case 'container': osrsContainerProp(c, p); break;
        case 'crate': osrsCrateProp(c, p); break;
        case 'barrel': osrsBarrelProp(c, p); break;
        case 'barrier': osrsBarrierProp(c, p); break;
        case 'wreck': osrsWreckProp(c, p); break;
        case 'pipe': osrsPipeProp(c, p); break;
        case 'tank': osrsTankProp(c, p); break;
      }
      c.restore();
    }
  };

  World.prototype._osrsLamps = function (c) {
    for (let i = 0; i < LAMP_TILES.length; i++) {
      const x = (LAMP_TILES[i][0] + 0.5) * TILE;
      const y = (LAMP_TILES[i][1] + 0.5) * TILE;
      // Warm torch glow.
      const g = c.createRadialGradient(x, y, 4, x, y, 150);
      g.addColorStop(0, 'rgba(255,180,90,0.26)');
      g.addColorStop(0.45, 'rgba(255,150,70,0.10)');
      g.addColorStop(1, 'rgba(255,140,60,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, 150, 0, U.TAU); c.fill();
      // Stone plinth.
      wRR(c, x - 12, y + 3, 24, 9, 2.5, '#8f8570', WL, 2);
      c.fillStyle = '#b3a88d';
      c.fillRect(x - 9, y + 4.4, 18, 2);
      // Iron torch bowl.
      wEll(c, x, y, 8.5, 8.5, '#3d3a33', WL, 2.2);
      c.strokeStyle = '#9a9280';
      c.lineWidth = 1.6;
      c.beginPath(); c.arc(x, y, 7.2, 0, U.TAU); c.stroke();
      // Flame.
      wPoly(c, [x, y + 8, x - 7, y + 3, x - 4.5, y - 5, x, y - 10, x + 4.5, y - 5, x + 7, y + 3], '#ff9a3c', WL, 1.8);
      wPoly(c, [x, y + 5.5, x - 4.5, y + 2.5, x - 2.8, y - 3.5, x, y - 7, x + 2.8, y - 3.5, x + 4.5, y + 2.5], '#ffc24a', null, 0);
      c.fillStyle = '#fff3c4';
      c.beginPath(); c.ellipse(x, y + 1.5, 2.2, 3, 0, 0, U.TAU); c.fill();
      // Embers.
      c.fillStyle = 'rgba(255,210,130,0.8)';
      for (let k = 0; k < 4; k++) {
        const a = k * 1.6 + i * 0.7;
        c.beginPath();
        c.arc(x + Math.cos(a) * (4 + k), y - 7 - (k % 2) * 4, 1.2, 0, U.TAU);
        c.fill();
      }
    }
  };

  World.prototype._buildMinimap = function () {
    const SIZE = 160;
    const S = SIZE / WW;
    const Y0 = (SIZE - WH * S) / 2;
    const cv = document.createElement('canvas');
    cv.width = SIZE;
    cv.height = SIZE;
    const c = cv.getContext('2d');
    c.fillStyle = '#18120b';
    c.fillRect(0, 0, SIZE, SIZE);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = this.tiles[y * COLS + x];
        let col;
        if (t === T.WALL) col = '#b7a98a';
        else if (t === T.GRATE) col = '#8a7760';
        else if (t === T.CONCRETE) col = inBuilding(x, y) ? '#9b927d' : '#b0a184';
        else if (t === T.RUBBLE) col = '#9c8559';
        else col = asphaltKind(x, y, this.seed) === 1 ? '#b59b6c' : '#6b9a4c';
        c.fillStyle = col;
        c.fillRect(x * TILE * S, Y0 + y * TILE * S, TILE * S + 0.25, TILE * S + 0.25);
      }
    }
    // Props as small tan marks.
    c.fillStyle = 'rgba(86,58,28,0.8)';
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      const w = Math.max(1.4, p.w * S);
      const h = Math.max(1.4, p.h * S);
      c.fillRect(p.x * S - w / 2, Y0 + p.y * S - h / 2, w, h);
    }
    this.minimap = cv;
  };

  RS.World = World;
  RS.World.generate = function (seed) { return new World(seed); };
})();

// Raidscape — raid map: tile grid, props, collision and pre-rendered art.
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

  // ---------- helpers ----------
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.min(255, Math.round(r * f));
    g = Math.min(255, Math.round(g * f));
    b = Math.min(255, Math.round(b * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function distPointBox(px, py, b) {
    const dx = px < b.x0 ? b.x0 - px : (px > b.x1 ? px - b.x1 : 0);
    const dy = py < b.y0 ? b.y0 - py : (py > b.y1 ? py - b.y1 : 0);
    return Math.hypot(dx, dy);
  }

  function propBox(p) {
    return { x0: p.x - p.w / 2, y0: p.y - p.h / 2, x1: p.x + p.w / 2, y1: p.y + p.h / 2 };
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
      p.color = rng() < 0.38 ? '#b35a22' : (rng() < 0.32 ? '#3d6a73' : '#4a5866');
    } else if (type === 'tank') {
      p.r = 30; p.w = 60; p.h = 60;
    } else if (type === 'container') {
      p.color = RS.CONTAINER_COLORS[Math.floor(rng() * RS.CONTAINER_COLORS.length)];
      p.code = 'RS-' + (1000 + Math.floor(rng() * 9000));
    } else if (type === 'crate') {
      p.color = rng() < 0.3 ? '#5a4a33' : '#3d4a58';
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

    // 1. Base ground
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
        // spawn apron
        if (U.dist(x + 0.5, y + 0.5, spawnT.x, spawnT.y) < 3.4) t = T.CONCRETE;
        tiles[y * COLS + x] = t;
      }
    }

    // Zone pads sit on concrete aprons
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
    // Base fills per tile
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = tiles[y * COLS + x];
        const px = x * TILE, py = y * TILE;
        const v = Math.floor(rng() * 9) - 4;
        let col;
        if (t === T.CONCRETE) col = 'rgb(' + (36 + v) + ',' + (43 + v) + ',' + (51 + v) + ')';
        else if (t === T.RUBBLE) col = 'rgb(' + (31 + v) + ',' + (33 + v) + ',' + (35 + v) + ')';
        else if (t === T.GRATE) col = 'rgb(' + (25 + v) + ',' + (31 + v) + ',' + (38 + v) + ')';
        else col = 'rgb(' + (20 + v) + ',' + (26 + v) + ',' + (33 + v) + ')';
        c.fillStyle = col;
        c.fillRect(px, py, TILE + 1, TILE + 1);
      }
    }
    // Soft tonal blotches to break the tile grid
    for (let i = 0; i < 90; i++) {
      const x = rng() * WW, y = rng() * WH, r = 70 + rng() * 190;
      const dark = rng() < 0.62;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, dark ? 'rgba(0,0,0,0.13)' : 'rgba(120,150,175,0.045)');
      g.addColorStop(1, dark ? 'rgba(0,0,0,0)' : 'rgba(120,150,175,0)');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Tile-level detail: concrete joints, grate slats, rubble stones
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = tiles[y * COLS + x];
        const px = x * TILE, py = y * TILE;
        if (t === T.CONCRETE) {
          c.strokeStyle = 'rgba(0,0,0,0.16)';
          c.lineWidth = 1;
          c.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
          if (rng() < 0.3) {
            c.fillStyle = 'rgba(255,255,255,0.025)';
            c.fillRect(px + 4, py + 4, TILE - 8, TILE - 8);
          }
        } else if (t === T.GRATE) {
          c.fillStyle = 'rgba(0,0,0,0.34)';
          for (let i = 7; i < TILE - 4; i += 9) c.fillRect(px + i, py + 2, 3, TILE - 4);
          c.fillStyle = 'rgba(140,175,200,0.065)';
          for (let i = 10; i < TILE - 4; i += 9) c.fillRect(px + i, py + 2, 1.5, TILE - 4);
          c.strokeStyle = 'rgba(0,0,0,0.42)';
          c.lineWidth = 2;
          c.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2);
        } else if (t === T.RUBBLE) {
          for (let k = 0; k < 5; k++) {
            const sx = px + 6 + rng() * (TILE - 12);
            const sy = py + 6 + rng() * (TILE - 12);
            const sr = 2 + rng() * 4;
            c.fillStyle = rng() < 0.5 ? 'rgba(74,80,86,0.55)' : 'rgba(14,17,20,0.55)';
            c.beginPath();
            c.ellipse(sx, sy, sr * 1.3, sr, rng() * 3, 0, U.TAU);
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

    // Oil stains
    for (let i = 0; i < 26; i++) {
      const x = rng() * WW, y = rng() * WH;
      if (!walkable(x, y)) continue;
      c.save();
      c.translate(x, y);
      const parts = 3 + Math.floor(rng() * 3);
      for (let k = 0; k < parts; k++) {
        c.fillStyle = 'rgba(4,7,10,' + (0.16 + rng() * 0.12) + ')';
        c.beginPath();
        c.ellipse((rng() - 0.5) * 34, (rng() - 0.5) * 26, 12 + rng() * 22, 8 + rng() * 14, rng() * 3, 0, U.TAU);
        c.fill();
      }
      c.restore();
    }

    // Puddles
    for (let i = 0; i < 28; i++) {
      const x = rng() * WW, y = rng() * WH;
      if (!walkable(x, y)) continue;
      const rx = 28 + rng() * 44, ry = rx * (0.42 + rng() * 0.26), rot = (rng() - 0.5) * 0.7;
      c.save();
      c.translate(x, y);
      c.rotate(rot);
      const g = c.createRadialGradient(0, 0, 2, 0, 0, rx);
      g.addColorStop(0, 'rgba(26,50,63,0.55)');
      g.addColorStop(0.72, 'rgba(15,29,39,0.42)');
      g.addColorStop(1, 'rgba(10,20,28,0.04)');
      c.fillStyle = g;
      c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, U.TAU); c.fill();
      c.strokeStyle = 'rgba(140,190,215,0.10)';
      c.lineWidth = 1.5;
      c.beginPath(); c.ellipse(0, 0, rx * 0.92, ry * 0.9, 0, 0.1 * Math.PI, 0.9 * Math.PI); c.stroke();
      c.strokeStyle = 'rgba(180,220,240,0.13)';
      c.lineWidth = 2;
      c.beginPath(); c.ellipse(-rx * 0.25, -ry * 0.22, rx * 0.34, ry * 0.24, 0, Math.PI * 1.05, Math.PI * 1.7); c.stroke();
      c.restore();
    }

    // Cracks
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
      c.strokeStyle = 'rgba(0,0,0,' + (0.2 + rng() * 0.18) + ')';
      c.lineWidth = 1 + rng() * 1.2;
      c.stroke();
    }

    // Faded road markings
    c.save();
    c.strokeStyle = 'rgba(214,164,60,0.15)';
    c.lineWidth = 5;
    c.setLineDash([42, 34]);
    c.beginPath(); c.moveTo(150, 1536); c.lineTo(WW - 150, 1536); c.stroke();
    c.strokeStyle = 'rgba(214,164,60,0.12)';
    c.beginPath(); c.moveTo(1216, 150); c.lineTo(1216, WH - 150); c.stroke();
    c.setLineDash([]);
    // worn crosswalk near the drop point
    for (let i = 0; i < 7; i++) {
      c.fillStyle = 'rgba(215,228,236,0.065)';
      c.fillRect(1376 + i * 36, 1509, 20, 54);
    }
    c.restore();

    // Building stencil labels on floors
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < RS.BUILDINGS.length; i++) {
      const b = RS.BUILDINGS[i];
      const cx = ((b.x0 + b.x1 + 1) / 2) * TILE;
      const cy = ((b.y0 + b.y1 + 1) / 2) * TILE;
      const innerW = (b.x1 - b.x0 - 1) * TILE;
      const size = Math.min(48, Math.floor(innerW / (b.name.length * 0.62)));
      c.font = '900 ' + size + 'px ui-monospace, Menlo, monospace';
      c.fillStyle = 'rgba(190,215,235,0.075)';
      c.fillText(b.name, cx, cy);
      c.strokeStyle = 'rgba(190,215,235,0.05)';
      c.lineWidth = 1.5;
      c.strokeRect(cx - innerW * 0.36, cy - size * 0.95, innerW * 0.72, size * 1.9);
    }
    c.restore();

    // Door thresholds with hazard stripes
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      hazardRect(c, d.x - TILE / 2 + 3, d.y - TILE / 2 + 3, TILE - 6, TILE - 6, 0.5, true);
    }

    // Perimeter gate thresholds
    for (let i = 0; i < RS.BORDER_OPENINGS.length; i++) {
      const op = RS.BORDER_OPENINGS[i];
      if (op.side === 'top') hazardRect(c, op.from * TILE, 0, (op.to - op.from + 1) * TILE, 18, 0.55, false);
      else if (op.side === 'bottom') hazardRect(c, op.from * TILE, WH - 18, (op.to - op.from + 1) * TILE, 18, 0.55, false);
      else if (op.side === 'right') hazardRect(c, WW - 18, op.from * TILE, 18, (op.to - op.from + 1) * TILE, 0.55, false);
    }

    // Extraction pad static base
    for (let i = 0; i < RS.ZONES.length; i++) {
      const z = RS.ZONES[i];
      c.save();
      c.translate(z.x, z.y);
      const g = c.createRadialGradient(0, 0, 8, 0, 0, z.radius);
      g.addColorStop(0, 'rgba(255,138,61,0.14)');
      g.addColorStop(0.75, 'rgba(255,138,61,0.05)');
      g.addColorStop(1, 'rgba(255,138,61,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(0, 0, z.radius, 0, U.TAU); c.fill();
      c.fillStyle = 'rgba(10,14,19,0.5)';
      c.beginPath(); c.arc(0, 0, z.radius - 12, 0, U.TAU); c.fill();
      c.strokeStyle = 'rgba(255,145,65,0.55)';
      c.lineWidth = 3;
      c.beginPath(); c.arc(0, 0, z.radius - 2, 0, U.TAU); c.stroke();
      c.strokeStyle = 'rgba(255,180,120,0.35)';
      c.lineWidth = 2;
      c.setLineDash([10, 10]);
      c.beginPath(); c.arc(0, 0, z.radius - 18, 0, U.TAU); c.stroke();
      c.setLineDash([]);
      c.fillStyle = 'rgba(255,150,75,0.20)';
      c.font = '900 66px ui-monospace, Menlo, monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(z.code, 0, -4);
      c.font = '700 11px ui-monospace, Menlo, monospace';
      c.fillStyle = 'rgba(255,175,110,0.42)';
      c.fillText('EXTRACTION', 0, 38);
      c.restore();
    }

    // Drop-point marker
    c.save();
    c.translate(this.spawn.x, this.spawn.y);
    c.strokeStyle = 'rgba(160,200,230,0.16)';
    c.lineWidth = 2;
    c.setLineDash([6, 8]);
    c.beginPath(); c.arc(0, 0, 34, 0, U.TAU); c.stroke();
    c.setLineDash([]);
    c.restore();
  };

  function hazardRect(c, x, y, w, h, alpha, darkBase) {
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    if (darkBase) {
      c.fillStyle = 'rgba(12,16,21,0.5)';
      c.fillRect(x, y, w, h);
    }
    c.strokeStyle = 'rgba(232,146,54,' + alpha + ')';
    c.lineWidth = Math.min(w, h) > 40 ? 8 : 6;
    const span = w + h;
    for (let i = -h; i < span; i += 20) {
      c.beginPath();
      c.moveTo(x + i, y + h);
      c.lineTo(x + i + h, y);
      c.stroke();
    }
    c.restore();
  }

  World.prototype._drawWallShadows = function (c) {
    const tiles = this.tiles;
    c.fillStyle = 'rgba(0,0,0,0.36)';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (tiles[y * COLS + x] !== T.WALL) continue;
        c.fillRect(x * TILE + 10, y * TILE + 12, TILE, TILE);
      }
    }
  };

  World.prototype._drawWalls = function (c) {
    const tiles = this.tiles;
    // Base
    c.fillStyle = '#232d39';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (tiles[y * COLS + x] === T.WALL) c.fillRect(x * TILE, y * TILE, TILE + 1, TILE + 1);
      }
    }
    // Faces and edge highlights
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (tiles[y * COLS + x] !== T.WALL) continue;
        const px = x * TILE, py = y * TILE;
        c.fillStyle = '#35424f';
        c.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
        const g = c.createLinearGradient(px, py, px + TILE, py + TILE);
        g.addColorStop(0, 'rgba(255,255,255,0.07)');
        g.addColorStop(0.5, 'rgba(255,255,255,0)');
        g.addColorStop(1, 'rgba(0,0,0,0.16)');
        c.fillStyle = g;
        c.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
        c.strokeStyle = 'rgba(0,0,0,0.28)';
        c.lineWidth = 1.5;
        c.strokeRect(px + 2.5, py + 2.5, TILE - 5, TILE - 5);
        // inner panel
        c.fillStyle = 'rgba(0,0,0,0.09)';
        c.fillRect(px + 15, py + 15, TILE - 30, TILE - 30);
        c.strokeStyle = 'rgba(255,255,255,0.04)';
        c.lineWidth = 1;
        c.strokeRect(px + 15.5, py + 15.5, TILE - 31, TILE - 31);

        const up = this.tileAt(x, y - 1) !== T.WALL;
        const dn = this.tileAt(x, y + 1) !== T.WALL;
        const lf = this.tileAt(x - 1, y) !== T.WALL;
        const rt = this.tileAt(x + 1, y) !== T.WALL;
        if (up) {
          c.fillStyle = '#5f7389';
          c.fillRect(px, py, TILE, 4);
          c.fillStyle = 'rgba(255,255,255,0.14)';
          c.fillRect(px, py, TILE, 1.5);
        }
        if (lf) {
          c.fillStyle = '#4a5c71';
          c.fillRect(px, py, 4, TILE);
        }
        if (dn) {
          c.fillStyle = '#121820';
          c.fillRect(px, py + TILE - 4, TILE, 4);
        }
        if (rt) {
          c.fillStyle = '#18202a';
          c.fillRect(px + TILE - 4, py, 4, TILE);
        }
        // rivets
        const inset = 11;
        const rp = [[inset, inset], [TILE - inset, inset], [inset, TILE - inset], [TILE - inset, TILE - inset]];
        for (let k = 0; k < 4; k++) {
          c.fillStyle = 'rgba(10,14,19,0.6)';
          c.beginPath(); c.arc(px + rp[k][0], py + rp[k][1], 2.2, 0, U.TAU); c.fill();
          c.fillStyle = 'rgba(255,255,255,0.10)';
          c.beginPath(); c.arc(px + rp[k][0] - 0.8, py + rp[k][1] - 0.8, 0.9, 0, U.TAU); c.fill();
        }
        // occasional rust streak
        const h = U.hash2(x, y, this.seed ^ 0x77aa);
        if (h < 0.16) {
          const rx = px + 12 + U.hash2(x + 7, y, this.seed) * (TILE - 24);
          const ry = py + 14 + U.hash2(x, y + 7, this.seed) * (TILE - 24);
          const rg = c.createRadialGradient(rx, ry, 0, rx, ry, 16);
          rg.addColorStop(0, 'rgba(110,60,32,0.35)');
          rg.addColorStop(1, 'rgba(110,60,32,0)');
          c.fillStyle = rg;
          c.fillRect(rx - 16, ry - 16, 32, 32);
        }
      }
    }
  };

  World.prototype._drawProps = function (c) {
    const props = this.props;
    // shadows first
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      c.save();
      c.translate(p.x + 9, p.y + 12);
      c.fillStyle = 'rgba(0,0,0,0.36)';
      if (p.type === 'barrel' || p.type === 'tank') {
        c.beginPath(); c.arc(0, 0, p.r, 0, U.TAU); c.fill();
      } else {
        if (p.vertical) c.rotate(Math.PI / 2);
        U.roundRect(c, -p.baseW / 2, -p.baseH / 2, p.baseW, p.baseH, p.type === 'crate' ? 4 : 7);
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

  function drawContainer(c, p) {
    const w = 116, h = 54;
    const r = U.mulberry32(p.seed);
    U.roundRect(c, -w / 2, -h / 2, w, h, 5);
    const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, '#121a22');
    g.addColorStop(0.16, shade(p.color, 0.85));
    g.addColorStop(0.5, shade(p.color, 1.18));
    g.addColorStop(0.84, shade(p.color, 0.9));
    g.addColorStop(1, '#0e141a');
    c.fillStyle = g;
    c.fill();
    c.save();
    U.roundRect(c, -w / 2, -h / 2, w, h, 5);
    c.clip();
    for (let x = -w / 2 + 10; x < w / 2 - 4; x += 8) {
      c.fillStyle = 'rgba(0,0,0,0.22)';
      c.fillRect(x, -h / 2, 2.5, h);
      c.fillStyle = 'rgba(255,255,255,0.07)';
      c.fillRect(x + 2.5, -h / 2, 1.2, h);
    }
    for (let k = 0; k < 4; k++) {
      const rx = -w / 2 + r() * w, ry = -h / 2 + r() * h, rr = 5 + r() * 10;
      const rg = c.createRadialGradient(rx, ry, 0, rx, ry, rr);
      rg.addColorStop(0, 'rgba(105,56,28,0.5)');
      rg.addColorStop(1, 'rgba(105,56,28,0)');
      c.fillStyle = rg;
      c.beginPath(); c.arc(rx, ry, rr, 0, U.TAU); c.fill();
    }
    c.restore();
    c.strokeStyle = 'rgba(7,11,15,0.85)';
    c.lineWidth = 3;
    U.roundRect(c, -w / 2 + 1.5, -h / 2 + 1.5, w - 3, h - 3, 4);
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.09)';
    c.lineWidth = 1;
    U.roundRect(c, -w / 2 + 4.5, -h / 2 + 4.5, w - 9, h - 9, 3);
    c.stroke();
    // corner castings
    c.fillStyle = '#151c24';
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        c.fillRect(sx * (w / 2 - 11) - (sx > 0 ? 0 : 11), sy * (h / 2 - 11) - (sy > 0 ? 0 : 11), 11, 11);
      }
    }
    // accent stripe + lock rod
    c.fillStyle = 'rgba(255,138,61,0.6)';
    c.fillRect(w / 2 - 28, -h / 2 + 4, 4, h - 8);
    c.fillStyle = 'rgba(10,14,18,0.6)';
    c.fillRect(w / 2 - 17, -h / 2 + 3, 2.5, h - 6);
    c.fillStyle = 'rgba(205,220,235,0.25)';
    c.fillRect(w / 2 - 17, -h / 2 + 3, 1, h - 6);
    // stencil code
    c.fillStyle = 'rgba(240,246,252,0.62)';
    c.font = '700 15px ui-monospace, Menlo, monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(p.code || 'RS-0000', -10, 1);
  }

  function drawCrate(c, p) {
    const w = 44, h = 44, col = p.color || '#3d4a58';
    U.roundRect(c, -w / 2, -h / 2, w, h, 4);
    const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, shade(col, 1.3));
    g.addColorStop(0.5, col);
    g.addColorStop(1, shade(col, 0.66));
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(8,12,16,0.85)';
    c.lineWidth = 2.5;
    U.roundRect(c, -w / 2 + 1, -h / 2 + 1, w - 2, h - 2, 3);
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.10)';
    c.lineWidth = 1.5;
    U.roundRect(c, -w / 2 + 6, -h / 2 + 6, w - 12, h - 12, 2);
    c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.32)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(-w / 2 + 7, -h / 2 + 7); c.lineTo(w / 2 - 7, h / 2 - 7);
    c.moveTo(w / 2 - 7, -h / 2 + 7); c.lineTo(-w / 2 + 7, h / 2 - 7);
    c.stroke();
    c.fillStyle = 'rgba(255,138,61,0.82)';
    c.fillRect(-w / 2 + 4, -3, 9, 6);
    c.fillStyle = 'rgba(12,16,20,0.75)';
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        c.beginPath(); c.arc(sx * (w / 2 - 6), sy * (h / 2 - 6), 1.7, 0, U.TAU); c.fill();
      }
    }
  }

  function drawBarrel(c, p) {
    const r = p.r, col = p.color || '#4a5866';
    const g = c.createRadialGradient(-r * 0.35, -r * 0.4, 1, 0, 0, r);
    g.addColorStop(0, shade(col, 1.65));
    g.addColorStop(0.55, col);
    g.addColorStop(1, shade(col, 0.52));
    c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, r, 0, U.TAU); c.fill();
    c.strokeStyle = 'rgba(8,12,16,0.9)';
    c.lineWidth = 2;
    c.stroke();
    c.strokeStyle = 'rgba(255,150,70,0.72)';
    c.lineWidth = 3.5;
    c.beginPath(); c.arc(0, 0, r * 0.68, 0, U.TAU); c.stroke();
    c.strokeStyle = 'rgba(10,14,18,0.5)';
    c.lineWidth = 1;
    c.beginPath(); c.arc(0, 0, r * 0.68, 0, U.TAU); c.stroke();
    c.fillStyle = '#1b232c';
    c.beginPath(); c.arc(0, 0, r * 0.34, 0, U.TAU); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.16)';
    c.beginPath(); c.arc(-r * 0.1, -r * 0.12, r * 0.12, 0, U.TAU); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.16)';
    c.lineWidth = 1.5;
    c.beginPath(); c.arc(0, 0, r - 2.2, Math.PI * 1.05, Math.PI * 1.6); c.stroke();
  }

  function drawBarrier(c, p) {
    const w = 84, h = 20;
    U.roundRect(c, -w / 2, -h / 2, w, h, 6);
    const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, '#8e98a1');
    g.addColorStop(0.45, '#667079');
    g.addColorStop(1, '#39424b');
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(8,12,16,0.85)';
    c.lineWidth = 2;
    c.stroke();
    c.save();
    U.roundRect(c, -w / 2, -h / 2, w, h, 6);
    c.clip();
    c.strokeStyle = 'rgba(240,145,50,0.85)';
    c.lineWidth = 5;
    for (let x = -w / 2 - 14; x < -w / 2 + 26; x += 12) {
      c.beginPath(); c.moveTo(x, h / 2); c.lineTo(x + h, -h / 2); c.stroke();
    }
    for (let x = w / 2 - 26; x < w / 2 + 14; x += 12) {
      c.beginPath(); c.moveTo(x, h / 2); c.lineTo(x + h, -h / 2); c.stroke();
    }
    c.restore();
    c.fillStyle = 'rgba(255,255,255,0.18)';
    c.fillRect(-w / 2 + 8, -h / 2 + 2.5, w - 16, 2);
  }

  function drawWreck(c, p) {
    const w = 104, h = 54;
    // wheels
    c.fillStyle = '#0c1015';
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        U.roundRect(c, sx > 0 ? w / 2 - 24 : -w / 2 - 3, sy > 0 ? h / 2 - 9 : -h / 2 - 5, 27, 14, 4);
        c.fill();
      }
    }
    U.roundRect(c, -w / 2, -h / 2, w, h, 14);
    const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, '#4d5762');
    g.addColorStop(0.5, '#363f49');
    g.addColorStop(1, '#1e252d');
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(6,10,14,0.9)';
    c.lineWidth = 2.5;
    c.stroke();
    U.roundRect(c, -24, -h / 2 + 8, 44, h - 16, 7);
    c.fillStyle = '#192027';
    c.fill();
    c.strokeStyle = 'rgba(120,160,185,0.35)';
    c.lineWidth = 1.5;
    c.stroke();
    // cracked windshield
    c.strokeStyle = 'rgba(150,200,225,0.4)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(21, -12); c.lineTo(27, -3); c.lineTo(22, 4);
    c.moveTo(27, -3); c.lineTo(32, -8);
    c.stroke();
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.fillRect(-w / 2 + 6, -h / 2 + 8, 12, h - 16);
    // scorch
    const rg = c.createRadialGradient(-14, 2, 2, -14, 2, 30);
    rg.addColorStop(0, 'rgba(10,8,6,0.55)');
    rg.addColorStop(1, 'rgba(10,8,6,0)');
    c.fillStyle = rg;
    c.beginPath(); c.arc(-14, 2, 30, 0, U.TAU); c.fill();
    // dead headlight
    c.fillStyle = 'rgba(255,138,61,0.5)';
    c.fillRect(w / 2 - 9, -h / 2 + 10, 5, 8);
  }

  function drawPipe(c, p) {
    const w = 150, h = 24;
    const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, '#8b96a1');
    g.addColorStop(0.35, '#606c78');
    g.addColorStop(0.75, '#3a444f');
    g.addColorStop(1, '#232b33');
    c.fillStyle = g;
    U.roundRect(c, -w / 2, -h / 2, w, h, h / 2);
    c.fill();
    c.strokeStyle = 'rgba(6,10,14,0.85)';
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = 'rgba(120,62,30,0.4)';
    c.fillRect(36, -h / 2 + 3, 18, h - 6);
    c.fillStyle = 'rgba(255,255,255,0.16)';
    c.fillRect(-w / 2 + 18, -h / 2 + 4, w - 36, 2.5);
    for (let i = 0; i < 3; i++) {
      const fx = [-w / 2 + 12, 0, w / 2 - 12][i];
      c.fillStyle = '#2b3540';
      U.roundRect(c, fx - 5, -h / 2 - 3, 10, h + 6, 2.5);
      c.fill();
      c.strokeStyle = 'rgba(6,10,14,0.8)';
      c.lineWidth = 1.5;
      c.stroke();
      c.fillStyle = 'rgba(200,220,235,0.3)';
      c.fillRect(fx - 5, -h / 2 - 1, 10, 2);
    }
  }

  function drawTank(c, p) {
    const r = p.r;
    const g = c.createRadialGradient(-r * 0.35, -r * 0.4, 2, 0, 0, r);
    g.addColorStop(0, '#a7b2bc');
    g.addColorStop(0.4, '#6c7783');
    g.addColorStop(0.8, '#414c57');
    g.addColorStop(1, '#28313a');
    c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, r, 0, U.TAU); c.fill();
    c.strokeStyle = 'rgba(6,10,14,0.9)';
    c.lineWidth = 2.5;
    c.stroke();
    c.save();
    c.beginPath(); c.arc(0, 0, r - 6, 0, U.TAU); c.clip();
    c.strokeStyle = 'rgba(232,142,52,0.75)';
    c.lineWidth = 6;
    c.setLineDash([12, 10]);
    c.beginPath(); c.arc(0, 0, r - 12, 0, U.TAU); c.stroke();
    c.setLineDash([]);
    c.restore();
    c.fillStyle = '#2a333d';
    c.beginPath(); c.arc(0, 0, r * 0.48, 0, U.TAU); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.5)';
    c.lineWidth = 2;
    c.stroke();
    c.strokeStyle = 'rgba(200,220,235,0.25)';
    c.lineWidth = 1.5;
    c.beginPath(); c.arc(0, 0, r * 0.3, 0, U.TAU); c.stroke();
    c.fillStyle = 'rgba(15,20,26,0.8)';
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * U.TAU + 0.2;
      c.beginPath(); c.arc(Math.cos(a) * (r - 4), Math.sin(a) * (r - 4), 2, 0, U.TAU); c.fill();
    }
    c.strokeStyle = 'rgba(255,255,255,0.22)';
    c.lineWidth = 2.5;
    c.beginPath(); c.arc(0, 0, r - 8, Math.PI * 1.08, Math.PI * 1.5); c.stroke();
  }

  const LAMP_TILES = [
    [18, 6], [31, 6], [19, 24], [31, 24], [20, 14], [47, 23],
    [17, 31], [2, 22], [32, 31], [2, 3], [47, 3], [24, 14],
  ];

  World.prototype._drawLamps = function (c) {
    for (let i = 0; i < LAMP_TILES.length; i++) {
      const x = (LAMP_TILES[i][0] + 0.5) * TILE;
      const y = (LAMP_TILES[i][1] + 0.5) * TILE;
      const g = c.createRadialGradient(x, y, 4, x, y, 140);
      g.addColorStop(0, 'rgba(255,176,110,0.17)');
      g.addColorStop(0.45, 'rgba(255,150,80,0.07)');
      g.addColorStop(1, 'rgba(255,140,70,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, 140, 0, U.TAU); c.fill();
      c.fillStyle = '#111820';
      c.beginPath(); c.arc(x, y, 6.5, 0, U.TAU); c.fill();
      c.fillStyle = '#ffb066';
      c.beginPath(); c.arc(x, y, 3.4, 0, U.TAU); c.fill();
      c.fillStyle = 'rgba(255,240,220,0.8)';
      c.beginPath(); c.arc(x - 1, y - 1, 1.2, 0, U.TAU); c.fill();
    }
  };

  World.prototype._buildMinimap = function () {
    const cv = document.createElement('canvas');
    cv.width = 200;
    cv.height = 152;
    const c = cv.getContext('2d');
    c.fillStyle = '#0a1016';
    c.fillRect(0, 0, 200, 152);
    const colors = {};
    colors[T.CONCRETE] = '#212c36';
    colors[T.ASPHALT] = '#17212a';
    colors[T.RUBBLE] = '#1c2227';
    colors[T.GRATE] = '#1d2a35';
    colors[T.WALL] = '#5a6d81';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        c.fillStyle = colors[this.tiles[y * COLS + x]] || '#17212a';
        c.fillRect(x * 4, y * 4, 4.2, 4.2);
      }
    }
    c.fillStyle = 'rgba(96,116,138,0.8)';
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

  RS.World = World;
  RS.World.generate = function (seed) { return new World(seed); };
})();

// Raidscape — interior dungeon worlds and entrance art for the cave, crypt and
// mine entrances. Each dungeon is a compact three-room chamber — a guard hall
// around the exit gate, a vault gallery behind the first walled doorway and a
// boss sanctum behind the second — built from the same reused, tinted art-pack
// props (ruin walls, pillars, boulders, braziers, campfire, painted tile
// floors) as the overworld, plus floor traps (spike pits, rune wards or ember
// vents by entrance kind). Walking up to an entrance and pressing interact
// steps inside; the exit gate on the far wall returns the raider to the
// overworld. Dungeon foes live in three room camps that never respawn and never
// chase across room boundaries, so clearing rooms is lasting loot progress.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const T = RS.TILE;
  const TAU = U.TAU;

  const DW_W = 2400;
  const DW_H = 1860;
  const FLOOR_X0 = 190, FLOOR_Y0 = 360, FLOOR_X1 = 2210, FLOOR_Y1 = 1710;
  const GRID_CELL = 256;
  const GRID_COLS = Math.ceil(DW_W / GRID_CELL);
  const GRID_ROWS = Math.ceil(DW_H / GRID_CELL);
  const WALL_ART_MUL = 0.37 / 0.34;
  const BOULDER_ART_MUL = 0.75;
  const CAMPFIRE_ART_MUL = 0.84;

  // Interior landmarks / anchors (kept in sync with loot.js EXIT pseudo-container).
  // Three connected rooms stacked north-to-south: boss sanctum (north), vault
  // gallery (middle), guard hall (south, holding the spawn and exit gate).
  const SPAWN_X = 1200;
  const SPAWN_Y = 1455;
  const EXIT_X = 1200;
  const EXIT_Y = 1640;
  const EXIT_R = 70;
  const EXIT_GAP_X0 = 1040, EXIT_GAP_X1 = 1360;
  const DOORWAY_X = 1200;
  const DOORWAY1_Y = 1160;   // hall <-> gallery doorway
  const DOORWAY2_Y = 820;    // gallery <-> sanctum doorway
  const ROOM_X0 = FLOOR_X0, ROOM_X1 = FLOOR_X1;

  // Playable room rects (used by combat.js to keep each room's foes at home;
  // the doorway bands are inset 20 px so an enemy never chases through a door).
  const HALL_CAMP = {
    x: 620, y: 1360, radius: 210, leash: 1400,
    room: { x0: ROOM_X0, y0: 1180, x1: ROOM_X1, y1: FLOOR_Y1 },
  };
  const GALLERY_CAMP = {
    x: 640, y: 990, radius: 200, leash: 1400,
    room: { x0: ROOM_X0, y0: 840, x1: ROOM_X1, y1: 1140 },
  };
  const SANCTUM_CAMP = {
    x: 1200, y: 590, radius: 230, leash: 1300,
    room: { x0: ROOM_X0, y0: FLOOR_Y0, x1: ROOM_X1, y1: 800 },
  };
  const CAMPFIRE_X = 1720, CAMPFIRE_Y = 1490;

  // Room bands for HUD/minimap naming (full floor partitions).
  const ROOM_BANDS = [
    { id: 'hall',    short: 'Hall',    y0: DOORWAY1_Y, y1: FLOOR_Y1, color: '#ffd166' },
    { id: 'gallery', short: 'Gallery', y0: DOORWAY2_Y, y1: DOORWAY1_Y, color: '#ffd166' },
    { id: 'sanctum', short: 'Sanctum', y0: FLOOR_Y0,   y1: DOORWAY2_Y, color: '#ff9a5c' },
  ];
  const ROOM_NAMES = {
    cave:  ['Cave Hall', 'Grotto Gallery', 'Deep Sanctum'],
    crypt: ['Crypt Hall', 'Vault Gallery', 'Burial Sanctum'],
    mine:  ['Adit Hall', 'Ore Gallery', 'Deep Sanctum'],
  };

  // Floor traps: one kind per entrance palette, placed on the flanks of each
  // room so the central doorway line stays passable while loot sits near them.
  const TRAP_KINDS = {
    cave:  { id: 'spikes', name: 'Spike Pit',  color: '#8fe4b0', glow: '#7adca0', baseDamage: 15 },
    crypt: { id: 'runes',  name: 'Rune Ward',  color: '#c8a0ff', glow: '#b084ff', baseDamage: 17 },
    mine:  { id: 'ember',  name: 'Ember Vent', color: '#ffb066', glow: '#ff8a3c', baseDamage: 16 },
  };
  const TRAP_SPOTS = [
    { id: 'hall_west',    x: 900,  y: 1320, r: 58, room: 'hall' },
    { id: 'hall_east',    x: 1480, y: 1320, r: 58, room: 'hall' },
    { id: 'gallery_west', x: 980,  y: 1010, r: 58, room: 'gallery' },
    { id: 'gallery_east', x: 1420, y: 1010, r: 58, room: 'gallery' },
    { id: 'sanctum_west', x: 900,  y: 680,  r: 60, room: 'sanctum' },
    { id: 'sanctum_east', x: 1500, y: 680,  r: 60, room: 'sanctum' },
  ];

  // Painted-floor palette and tinted prop palettes per entrance kind.
  const KINDS = {
    cave: {
      wallTint: { color: '#4a5346', alpha: 0.5 },
      pillarTint: { color: '#666f5c', alpha: 0.46 },
      doorTint: { color: '#5c6654', alpha: 0.64 },
      tile: 'tiles/ground-flagstone',
      wash: 'rgba(26, 36, 22, 0.34)',
      rim: '#211d14',
      accent: '#8fe4b0',
      minimapFloor: '#3b4935',
    },
    crypt: {
      wallTint: { color: '#43465a', alpha: 0.52 },
      pillarTint: { color: '#686c84', alpha: 0.46 },
      doorTint: { color: '#5a5e7e', alpha: 0.7 },
      tile: 'tiles/ground-flagstone',
      wash: 'rgba(26, 22, 48, 0.36)',
      rim: '#1b1828',
      accent: '#c8a0ff',
      minimapFloor: '#3b3a50',
    },
    mine: {
      wallTint: { color: '#5a4b36', alpha: 0.5 },
      pillarTint: { color: '#8a6a42', alpha: 0.72 },
      doorTint: { color: '#7a5a36', alpha: 0.78 },
      tile: 'tiles/ground-dirt-path',
      wash: 'rgba(54, 36, 18, 0.36)',
      rim: '#22180c',
      accent: '#ffb066',
      minimapFloor: '#4b3d25',
    },
  };

  function hexA(hex, a) {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  }

  function kindOf(def) {
    const k = (def && def.kind) || 'cave';
    return KINDS[k] ? k : 'cave';
  }

  // ---------------------------------------------------------------- tiers
  function lerpDeep(base, key, t) {
    const a = base[key] !== undefined ? base[key] : 0;
    const b = base[key + 'Deep'] !== undefined ? base[key + 'Deep'] : a;
    return a + (b - a) * t;
  }

  // Interior danger tier: the entrance's difficulty selects the shallow mid
  // or hot tier and interpolates toward its deep values so interior enemies,
  // promotions, loot rolls and container tiers climb like the overworld
  // gradient. Never mutates RS.ZONE_TIERS.
  function tierFor(def) {
    const name = (def && def.difficulty === 'hot') ? 'hot' : 'mid';
    const base = RS.ZONE_TIERS[name] || RS.ZONE_TIERS.mid;
    const t = name === 'hot' ? 0.85 : 0.65;
    const tier = Object.assign({}, base);
    tier.key = name;
    tier.tierName = name;
    tier.depth = t;
    tier.enemyMul = lerpDeep(base, 'enemyMul', t);
    tier.hpMul = lerpDeep(base, 'hpMul', t);
    tier.dmgMul = lerpDeep(base, 'dmgMul', t);
    tier.champCut = lerpDeep(base, 'champCut', t);
    tier.eliteCut = lerpDeep(base, 'eliteCut', t);
    tier.soloElite = lerpDeep(base, 'soloElite', t);
    tier.lootTierBonus = Math.round(lerpDeep(base, 'lootTierBonus', t));
    tier.extraRolls = Math.round(lerpDeep(base, 'extraRolls', t));
    tier.containerTierBonus = Math.round(lerpDeep(base, 'containerTierBonus', t));
    tier.nodeYieldBonus = Math.round(lerpDeep(base, 'nodeYieldBonus', t));
    return tier;
  }

  // Scale a roster by a headcount multiplier (mirrors combat.js
  // scaleCampRoster: bosses stay unique, other entries are distributed
  // proportionally so the total headcount tracks the multiplier).
  function scaleRoster(roster, mul) {
    const out = [];
    if (!roster || !roster.length) return out;
    let baseTotal = 0;
    for (let i = 0; i < roster.length; i++) {
      const r = roster[i];
      const d = RS.ENEMY_TYPES[r.type];
      if (!d || d.boss) continue;
      baseTotal += r.count;
    }
    if (baseTotal <= 0) {
      for (let i = 0; i < roster.length; i++) {
        const r = roster[i];
        const d = RS.ENEMY_TYPES[r.type];
        if (d && d.boss) out.push({ type: r.type, count: 1 });
      }
      return out;
    }
    const scaled = Math.max(1, Math.round(baseTotal * (mul || 1)));
    const counts = new Array(roster.length).fill(0);
    let assigned = 0;
    for (let i = 0; i < roster.length; i++) {
      const r = roster[i];
      const d = RS.ENEMY_TYPES[r.type];
      if (!d) continue;
      if (d.boss) { counts[i] = 1; continue; }
      const exact = scaled * r.count / baseTotal;
      counts[i] = Math.floor(exact);
      assigned += counts[i];
    }
    let left = scaled - assigned;
    const fracs = [];
    for (let i = 0; i < roster.length; i++) {
      const r = roster[i];
      const d = RS.ENEMY_TYPES[r.type];
      if (!d || d.boss) continue;
      const exact = scaled * r.count / baseTotal;
      fracs.push({ i: i, f: exact - Math.floor(exact), c: r.count });
    }
    fracs.sort(function (a, b) { return (b.f - a.f) || (b.c - a.c); });
    for (let k = 0; k < fracs.length && left > 0; k++) { counts[fracs[k].i] += 1; left--; }
    for (let k = 0; k < roster.length && left > 0; k++) {
      const d = RS.ENEMY_TYPES[roster[k].type];
      if (d && !d.boss) { counts[k] += 1; left--; }
    }
    for (let i = 0; i < roster.length; i++) {
      if (counts[i] > 0) out.push({ type: roster[i].type, count: counts[i] });
    }
    return out;
  }

  function get(id) {
    const list = RS.DUNGEONS || RS.CAVE_ENTRANCES || [];
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  // Find a free spot just outside the cave mouth to land the raider when
  // leaving a dungeon. Avoids solid props, campfires and the entrance portal
  // so the exit prompt doesn't immediately re-trigger.
  function landingPoint(overworld, def) {
    const cx = def.x, cy = def.y;
    const cands = [
      [0, 175], [0, 200], [0, 230], [70, 185], [-70, 185],
      [110, 205], [-110, 205], [0, 270], [150, 235], [-150, 235],
    ];
    for (let i = 0; i < cands.length; i++) {
      const x = cx + cands[i][0], y = cy + cands[i][1];
      if (x < 80 || y < 80 || x > overworld.w - 80 || y > overworld.h - 80) continue;
      if (overworld.isBlocked(x, y, 22)) continue;
      if (overworld.campfireAt && overworld.campfireAt(x, y, 24)) continue;
      return { x: x, y: y };
    }
    for (let d = 240; d <= 420; d += 20) {
      for (let a = 0; a < TAU; a += TAU / 24) {
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        if (x < 80 || y < 80 || x > overworld.w - 80 || y > overworld.h - 80) continue;
        if (overworld.isBlocked(x, y, 22)) continue;
        if (overworld.campfireAt && overworld.campfireAt(x, y, 24)) continue;
        return { x: x, y: y };
      }
    }
    return { x: cx, y: cy + 180 };
  }

  // =====================================================================
  // DungeonWorld — a self-contained interior world. Implements the same
  // queries combat.js / player.js / loot.js rely on: isBlocked, segBlocked,
  // nearColliders, moveMulAt, campfireAt, tileAt, beginScene/drawProp,
  // drawGround, _addCollider, colliders, props/fireProps/campfires.
  // =====================================================================
  function DungeonWorld(def, overworld, seed) {
    this.isDungeon = true;
    this.id = def.id;
    this.def = def;
    this.name = def.name;
    this.kind = kindOf(def);
    this.kc = KINDS[this.kind];
    this.seed = ((seed >>> 0) || 1);
    this.w = DW_W;
    this.h = DW_H;
    this.floor = { x0: FLOOR_X0, y0: FLOOR_Y0, x1: FLOOR_X1, y1: FLOOR_Y1 };
    this.region = overworld ? overworld.region : null;
    this.modifier = overworld ? overworld.modifier : null;
    this.tierName = (def.difficulty === 'hot') ? 'hot' : 'mid';
    this.tier = tierFor(def);
    this.glow = def.glow || this.kc.accent;
    this.spawn = { x: SPAWN_X, y: SPAWN_Y };
    this.exit = {
      x: EXIT_X, y: EXIT_Y, r: EXIT_R,
      gapX0: EXIT_GAP_X0, gapX1: EXIT_GAP_X1,
    };
    this.hallCamp = HALL_CAMP;
    this.galleryCamp = GALLERY_CAMP;
    this.sanctumCamp = SANCTUM_CAMP;

    // Three connected rooms with human-readable names per entrance kind.
    const names = ROOM_NAMES[this.kind] || ROOM_NAMES.cave;
    this.rooms = [
      { id: 'hall', name: names[0], short: ROOM_BANDS[0].short, color: ROOM_BANDS[0].color,
        x0: ROOM_X0, y0: ROOM_BANDS[0].y0, x1: ROOM_X1, y1: ROOM_BANDS[0].y1,
        combat: this.hallCamp.room },
      { id: 'gallery', name: names[1], short: ROOM_BANDS[1].short, color: ROOM_BANDS[1].color,
        x0: ROOM_X0, y0: ROOM_BANDS[1].y0, x1: ROOM_X1, y1: ROOM_BANDS[1].y1,
        combat: this.galleryCamp.room },
      { id: 'sanctum', name: names[2], short: ROOM_BANDS[2].short, color: ROOM_BANDS[2].color,
        x0: ROOM_X0, y0: ROOM_BANDS[2].y0, x1: ROOM_X1, y1: ROOM_BANDS[2].y1,
        combat: this.sanctumCamp.room },
    ];
    this.zone = {
      id: def.id, name: def.name, tier: this.tierName, tierKey: this.tierName,
      x: SPAWN_X, y: SPAWN_Y, radius: 900,
    };
    this.zones = [];
    this.bossLairs = [];
    this.dangerZones = [];
    this.containers = [];
    this.nodes = [];
    this.breakables = [];
    this.props = [];
    this.sortedProps = [];
    this.ruinWalls = [];
    this.fireProps = [];
    this.campfires = [];
    this.fenceProps = [];
    this.landmarkFx = [];
    this.colliders = [];
    this.doors = [];
    this.traps = [];
    this._grid = new Array(GRID_COLS * GRID_ROWS);
    this._segStamp = null;
    this._segGen = 0;
    this._sceneList = [];
    this.floorCanvas = null;
    this._buildProps();
    this.traps = this._buildTraps();
    this.landmarkFx.push({ type: 'exit', x: EXIT_X, y: EXIT_Y, color: '#ffd166', name: def.name });
    if (RS.Loot && RS.Loot.buildDungeonLoot) RS.Loot.buildDungeonLoot(this, def, this.tier, this.seed);
    this._buildFloor();
    this._buildMinimap();
  }

  // Which room (hall/gallery/sanctum) a floor position lies in, or null.
  DungeonWorld.prototype.roomAt = function (x, y) {
    const rooms = this.rooms;
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y < r.y1) return r;
    }
    return null;
  };

  DungeonWorld.prototype._buildTraps = function () {
    const tk = TRAP_KINDS[this.kind] || TRAP_KINDS.cave;
    const out = [];
    for (let i = 0; i < TRAP_SPOTS.length; i++) {
      const s = TRAP_SPOTS[i];
      out.push({
        id: s.id, kind: tk.id, name: tk.name, color: tk.color, glow: tk.glow,
        x: s.x, y: s.y, r: s.r, room: s.room,
        triggerR: s.r + 110, telegraph: 0.85, fireT: 0.42, cooldown: 1.9,
        baseDamage: tk.baseDamage,
        state: 'idle', t: 0, lit: 0, fired: false,
        rot: ((s.x * 0.013 + s.y * 0.017) % 1) * TAU,
      });
    }
    return out;
  };

  DungeonWorld.prototype._addCollider = function (c) {
    c._idx = this.colliders.length;
    this.colliders.push(c);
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

  DungeonWorld.prototype.tileAt = function (tx, ty) {
    const px = tx * CFG.tile, py = ty * CFG.tile;
    if (px >= FLOOR_X0 && px < FLOOR_X1 && py >= FLOOR_Y0 && py < FLOOR_Y1) return 0;
    return T.WALL;
  };

  DungeonWorld.prototype.isBlocked = function (x, y, r) {
    r = r || 0;
    if (x < FLOOR_X0 + r || y < FLOOR_Y0 + r || x > FLOOR_X1 - r || y > FLOOR_Y1 - r) return true;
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

  function segDist2(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const ex = ax + dx * t - px, ey = ay + dy * t - py;
    return ex * ex + ey * ey;
  }

  DungeonWorld.prototype.segBlocked = function (ax, ay, bx, by, skipBreakables) {
    if (ax < FLOOR_X0 || ax > FLOOR_X1 || ay < FLOOR_Y0 || ay > FLOOR_Y1 ||
        bx < FLOOR_X0 || bx > FLOOR_X1 || by < FLOOR_Y0 || by > FLOOR_Y1) return true;
    const dx = bx - ax, dy = by - ay;
    const minx = Math.min(ax, bx), maxx = Math.max(ax, bx);
    const miny = Math.min(ay, by), maxy = Math.max(ay, by);
    const gx0 = Math.max(0, Math.floor(minx / GRID_CELL));
    const gx1 = Math.min(GRID_COLS - 1, Math.floor(maxx / GRID_CELL));
    const gy0 = Math.max(0, Math.floor(miny / GRID_CELL));
    const gy1 = Math.min(GRID_ROWS - 1, Math.floor(maxy / GRID_CELL));
    if (!this._segStamp || this._segStamp.length < this.colliders.length) {
      this._segStamp = new Int32Array(this.colliders.length + 64);
    }
    const st = this._segStamp;
    const gen = (this._segGen = (this._segGen || 0) + 1);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const cell = this._grid[gy * GRID_COLS + gx];
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const c = cell[i];
          if (c.disabled) continue;
          if (skipBreakables && c.container && c.container.breakable) continue;
          if (st[c._idx] === gen) continue;
          st[c._idx] = gen;
          if (c.r !== undefined) {
            if (segDist2(c.x, c.y, ax, ay, bx, by) < c.r * c.r) return true;
          } else {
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
            return true;
          }
        }
      }
    }
    return false;
  };

  DungeonWorld.prototype.nearColliders = function (x, y, radius, out) {
    out = out || [];
    out.length = 0;
    const gx0 = Math.max(0, Math.floor((x - radius) / GRID_CELL));
    const gx1 = Math.min(GRID_COLS - 1, Math.floor((x + radius) / GRID_CELL));
    const gy0 = Math.max(0, Math.floor((y - radius) / GRID_CELL));
    const gy1 = Math.min(GRID_ROWS - 1, Math.floor((y + radius) / GRID_CELL));
    if (!this._segStamp || this._segStamp.length < this.colliders.length) {
      this._segStamp = new Int32Array(this.colliders.length + 64);
    }
    const st = this._segStamp;
    const gen = (this._segGen = (this._segGen || 0) + 1);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const cell = this._grid[gy * GRID_COLS + gx];
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const c = cell[i];
          if (c.disabled) continue;
          if (st[c._idx] === gen) continue;
          st[c._idx] = gen;
          out.push(c);
        }
      }
    }
    return out;
  };

  DungeonWorld.prototype.moveMulAt = function () { return 1; };
  DungeonWorld.prototype.biomeAt = function () { return null; };
  DungeonWorld.prototype.nearLandmark = function () { return false; };
  DungeonWorld.prototype.campfireAt = function (x, y, pad) {
    const extra = pad || 0;
    for (let i = 0; i < this.campfires.length; i++) {
      const f = this.campfires[i];
      const rr = f.r + extra;
      const dx = x - f.x, dy = y - f.y;
      if (dx * dx + dy * dy <= rr * rr) return f;
    }
    return null;
  };

  // ---------------------------------------------------------------- props
  DungeonWorld.prototype._addProp = function (key, x, y, scale, opts) {
    opts = opts || {};
    const p = {
      _draw: 'prop', key: key, x: x, y: y, scale: scale,
      flip: !!opts.flip, rot: opts.rot || 0,
      sortY: y + (opts.sortOff || 0),
      solid: true,
      ruinWall: !!opts.ruinWall, fireType: opts.fireType || null,
      wallKind: opts.wallKind || null, halfW: opts.halfW || 0,
      tint: opts.tint || null, shadow: opts.shadow || null,
      smoke: !!opts.smoke, smokeBig: !!opts.smokeBig, fence: !!opts.fence,
    };
    p._sortY = p.sortY;
    this.props.push(p);
    if (opts.fireType) this.fireProps.push(p);
    if (opts.ruinWall) this.ruinWalls.push(p);
    if (opts.fence) this.fenceProps.push(p);
    return p;
  };

  DungeonWorld.prototype._addWall = function (key, x, y, scale, kind, opts) {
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
      shadow: opts.shadow || { rx: visW * 0.36, ry: 13, ox: 2, oy: 4, alpha: 0.4 },
    });
    this._addCollider({ x: x, y: cy, w: w, h: h, br: Math.hypot(w, h) / 2 });
  };

  DungeonWorld.prototype._addPillar = function (key, x, y, scale, opts) {
    opts = opts || {};
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    const artW = a ? a.w * scale : 70;
    const r = opts.r !== undefined ? opts.r : Math.max(12, artW * 0.24);
    this._addProp(key, x, y, scale, {
      flip: opts.flip,
      rot: opts.rot || 0,
      tint: opts.tint || null,
      sortOff: opts.sortOff || 0,
      shadow: opts.shadow || { rx: artW * 0.34, ry: 12, ox: 2, oy: 4, alpha: 0.34 },
    });
    if (!opts.noCollider) this._addCollider({ x: x, y: y - 6, r: r });
  };

  DungeonWorld.prototype._addBoulder = function (key, x, y, scale, flip, opts) {
    opts = opts || {};
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    const artW = a ? a.w * scale : 130;
    const visW = artW * BOULDER_ART_MUL;
    this._addProp(key, x, y, scale * BOULDER_ART_MUL, {
      flip: flip,
      tint: opts.tint || null,
      shadow: { rx: visW * 0.44, ry: 16, ox: 2, oy: 5, alpha: 0.36 },
    });
    this._addCollider({ x: x, y: y - 8, r: Math.max(20, artW * 0.29) });
  };

  DungeonWorld.prototype._addFire = function (key, x, y, scale, fireType, artMul, opts) {
    opts = opts || {};
    const a = RS.Assets && RS.Assets.get ? RS.Assets.get(key) : null;
    const artW = a ? a.w * scale : 110;
    const mul = artMul || 1;
    const visW = artW * mul;
    this._addProp(key, x, y, scale * mul, {
      fireType: fireType,
      smoke: opts.smoke,
      smokeBig: opts.smokeBig,
      tint: opts.tint || null,
      shadow: opts.shadow || { rx: visW * 0.36, ry: 12, ox: 0, oy: 4, alpha: 0.32 },
    });
    this._addCollider({ x: x, y: y - 4, r: opts.r !== undefined ? opts.r : Math.max(12, artW * 0.16) });
    if (fireType === 'campfire') {
      this.campfires.push({ x: x, y: y, r: Math.max(128, visW * 1.2) });
    }
  };

  DungeonWorld.prototype._buildProps = function () {
    const kc = this.kc;
    const x0 = FLOOR_X0, y0 = FLOOR_Y0, x1 = FLOOR_X1, y1 = FLOOR_Y1;

    // ---- north (back) wall of the boss sanctum: long stone slabs + corner buttresses.
    for (let x = 260; x <= 2180; x += 240) {
      this._addWall('props/ruin-wall-long', x, y0, 0.86, 'long', { tint: kc.wallTint });
    }
    this._addWall('props/ruin-wall-corner', x0 + 45, y0 + 10, 0.56, 'corner', { tint: kc.wallTint, flip: false });
    this._addWall('props/ruin-wall-corner', x1 - 45, y0 + 10, 0.56, 'corner', { tint: kc.wallTint, flip: true });

    // ---- side colonnades: tall pillars lining both walls through all three rooms.
    const sidePillarY = [480, 650, 900, 1070, 1300, 1550];
    for (let i = 0; i < sidePillarY.length; i++) {
      const y = sidePillarY[i];
      this._addPillar('props/ruin-pillar-tall', 225, y, 0.72, { tint: kc.pillarTint, r: 32, flip: false });
      this._addPillar('props/ruin-pillar-tall', DW_W - 225, y, 0.72, { tint: kc.pillarTint, r: 32, flip: true });
    }

    // ---- two dividing walls with pillared doorways at their centres: the
    //      hall/gallery doorway (y=1160) and the gallery/sanctum doorway
    //      (y=820). Each gap is 184 px wide between the doorway pillars, wide
    //      enough for the wizard and every enemy but sealed everywhere else.
    const dividers = [DOORWAY1_Y, DOORWAY2_Y];
    for (let d = 0; d < dividers.length; d++) {
      const dy = dividers[d];
      for (let x = 280; x <= 1000; x += 120) {
        this._addWall('props/ruin-wall-low', x, dy, 0.45, 'low', { tint: kc.wallTint, flip: false });
      }
      for (let x = 1400; x <= 2120; x += 120) {
        this._addWall('props/ruin-wall-low', x, dy, 0.45, 'low', { tint: kc.wallTint, flip: true });
      }
      this._addPillar('props/ruin-pillar-tall', DOORWAY_X - 120, dy, 0.66, { tint: kc.doorTint, r: 28, flip: false });
      this._addPillar('props/ruin-pillar-tall', DOORWAY_X + 120, dy, 0.66, { tint: kc.doorTint, r: 28, flip: true });
      // Braziers flanking the doorway on the south side of the wall (hall side
      // for doorway 1, gallery side for doorway 2), so the threshold glows.
      this._addFire('props/brazier', DOORWAY_X - 220, dy + 60, 0.36, 'brazier', 1, { smoke: true });
      this._addFire('props/brazier', DOORWAY_X + 220, dy + 60, 0.36, 'brazier', 1, { smoke: true });
    }

    // ---- hall & gallery side braziers (mid-room wall lights).
    this._addFire('props/brazier', 310, 1420, 0.36, 'brazier', 1, { smoke: true });
    this._addFire('props/brazier', DW_W - 310, 1420, 0.36, 'brazier', 1, { smoke: true });
    this._addFire('props/brazier', 310, 1000, 0.36, 'brazier', 1, { smoke: true });
    this._addFire('props/brazier', DW_W - 310, 1000, 0.36, 'brazier', 1, { smoke: true });

    // ---- boss sanctum braziers: north corners and a pair flanking the boss dais.
    this._addFire('props/brazier', 330, 430, 0.36, 'brazier', 1, { smoke: true });
    this._addFire('props/brazier', DW_W - 330, 430, 0.36, 'brazier', 1, { smoke: true });
    this._addFire('props/brazier', 820, 520, 0.36, 'brazier', 1, { smoke: true });
    this._addFire('props/brazier', DW_W - 820, 520, 0.36, 'brazier', 1, { smoke: true });

    // ---- south (front) wall of the hall: low slabs with a wide opening for
    //      the exit arch, flanked by short pillars and braziers. Kept low so
    //      the 3/4 camera looking south-to-north never has the front wall
    //      occlude the wizard standing at the exit gate.
    for (let x = 240; x <= 990; x += 150) {
      this._addWall('props/ruin-wall-low', x, y1, 0.30, 'low', { tint: kc.wallTint, flip: false });
    }
    for (let x = 1420; x <= 2170; x += 150) {
      this._addWall('props/ruin-wall-low', x, y1, 0.30, 'low', { tint: kc.wallTint, flip: true });
    }
    this._addPillar('props/ruin-pillar-short', EXIT_X - 160, y1 - 30, 0.72, { tint: kc.doorTint, r: 30, flip: false });
    this._addPillar('props/ruin-pillar-short', EXIT_X + 160, y1 - 30, 0.72, { tint: kc.doorTint, r: 30, flip: true });
    this._addFire('props/brazier', EXIT_X - 320, y1 - 30, 0.36, 'brazier', 1, { smoke: true });
    this._addFire('props/brazier', EXIT_X + 320, y1 - 30, 0.36, 'brazier', 1, { smoke: true });

    // ---- safe campfire in the hall (rest spot that dungeon foes won't cross).
    this._addFire('props/campfire-stone-ring', CAMPFIRE_X, CAMPFIRE_Y, 0.56, 'campfire', CAMPFIRE_ART_MUL);

    // ---- corner boulders scattered around each room's edge.
    const rockTint = { color: this.kind === 'mine' ? '#6e5e44' : (this.kind === 'crypt' ? '#6c6c7a' : '#686f5e'), alpha: 0.5 };
    this._addBoulder('props/rocks-mossy-boulders', 340, 1240, 0.46, true, { tint: rockTint });
    this._addBoulder('props/rocks-mossy-boulders', 2050, 1640, 0.44, false, { tint: rockTint });
    this._addBoulder('props/rocks-mossy-boulders', 340, 1120, 0.42, true, { tint: rockTint });
    this._addBoulder('props/rocks-mossy-boulders', 2000, 1120, 0.42, false, { tint: rockTint });
    this._addBoulder('props/rocks-mossy-boulders', 290, 740, 0.44, true, { tint: rockTint });
    this._addBoulder('props/rocks-mossy-boulders', 2110, 740, 0.42, false, { tint: rockTint });

    // Sorting list for drawing.
    const list = this.props.slice();
    list.sort(function (a, b) { return a.sortY - b.sortY; });
    this.sortedProps = list;
  };

  DungeonWorld.prototype._buildFloor = function () {
    const kc = this.kc;
    const cv = document.createElement('canvas');
    cv.width = DW_W;
    cv.height = DW_H;
    const c = cv.getContext('2d');
    const x0 = FLOOR_X0, y0 = FLOOR_Y0, x1 = FLOOR_X1, y1 = FLOOR_Y1;

    // Void around the carved chamber.
    c.fillStyle = '#090706';
    c.fillRect(0, 0, DW_W, DW_H);

    // Chamber floor: painted tile pattern at native 512 scale + mood wash.
    c.save();
    c.beginPath();
    c.rect(x0, y0, x1 - x0, y1 - y0);
    c.clip();
    const art = RS.Assets && RS.Assets.get ? RS.Assets.get(kc.tile) : null;
    if (art && art.img) {
      c.fillStyle = c.createPattern(art.img, 'repeat');
      c.fillRect(x0, y0, x1 - x0, y1 - y0);
    } else {
      c.fillStyle = this.kind === 'mine' ? '#5b4a33' : '#5f6360';
      c.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    c.fillStyle = kc.wash;
    c.fillRect(x0, y0, x1 - x0, y1 - y0);

    if (this.kind === 'mine') {
      // Mine rails and sleepers running from the exit gate up through the
      // galleries to the back wall, with a warm lantern spill at the exit.
      c.strokeStyle = 'rgba(38,26,14,0.62)';
      c.lineWidth = 9;
      c.beginPath(); c.moveTo(1200 - 46, 1660); c.lineTo(1200 - 46, 372); c.stroke();
      c.beginPath(); c.moveTo(1200 + 46, 1660); c.lineTo(1200 + 46, 372); c.stroke();
      c.strokeStyle = 'rgba(198,150,86,0.55)';
      c.lineWidth = 3;
      c.beginPath(); c.moveTo(1200 - 46, 1660); c.lineTo(1200 - 46, 372); c.stroke();
      c.beginPath(); c.moveTo(1200 + 46, 1660); c.lineTo(1200 + 46, 372); c.stroke();
      c.strokeStyle = 'rgba(58,40,20,0.7)';
      c.lineWidth = 10;
      for (let y = 392; y <= 1640; y += 60) {
        c.beginPath(); c.moveTo(1200 - 76, y); c.lineTo(1200 + 76, y); c.stroke();
      }
      // Ore cart / crate marks beside the rails in the gallery.
      for (let i = 0; i < 3; i++) {
        const oy = 430 + i * 190;
        c.fillStyle = 'rgba(26,18,10,0.5)';
        c.fillRect(1200 + 86, oy - 14, 62, 28);
        c.fillStyle = 'rgba(160,120,72,0.45)';
        c.fillRect(1200 + 90, oy - 10, 54, 20);
      }
      const g = c.createRadialGradient(1200, 1640, 10, 1200, 1640, 300);
      g.addColorStop(0, 'rgba(255,190,90,0.20)');
      g.addColorStop(1, 'rgba(255,190,90,0)');
      c.fillStyle = g;
      c.fillRect(x0, y0, x1 - x0, y1 - y0);
    } else if (this.kind === 'crypt') {
      // Glowing rune circles on each doorway threshold, the boss chamber,
      // the exit gate and both guard camps.
      const rings = [
        [1200, 1160, 110, 6],
        [1200, 820, 110, 6],
        [1200, 590, 152, 7],
        [1200, 1640, 84, 5],
        [620, 1360, 82, 4],
        [640, 990, 82, 4],
      ];
      for (let i = 0; i < rings.length; i++) {
        const rr = rings[i];
        c.strokeStyle = 'rgba(150, 120, 220, 0.30)';
        c.lineWidth = rr[3];
        c.beginPath(); c.arc(rr[0], rr[1], rr[2], 0, TAU); c.stroke();
        c.strokeStyle = 'rgba(190, 170, 255, 0.22)';
        c.lineWidth = 3;
        c.beginPath(); c.arc(rr[0], rr[1], rr[2] - 24, 0, TAU); c.stroke();
        for (let k = 0; k < 8; k++) {
          const a = k * TAU / 8;
          c.fillStyle = 'rgba(190, 170, 255, 0.30)';
          c.beginPath(); c.arc(rr[0] + Math.cos(a) * (rr[2] - 12), rr[1] + Math.sin(a) * (rr[2] - 12), 5, 0, TAU); c.fill();
        }
      }
      c.strokeStyle = 'rgba(150, 120, 220, 0.16)';
      c.lineWidth = 4;
      c.beginPath(); c.moveTo(1200, 1160); c.lineTo(1200, 820); c.stroke();
      c.beginPath(); c.moveTo(1200, 1160); c.lineTo(1200, 1640); c.stroke();
    } else {
      // Cave: moss blobs and damp patches scattered over the flagstones.
      for (let i = 0; i < 40; i++) {
        const r1 = (this.seed ^ (i * 7919 + 13)) >>> 0;
        const mx = 260 + (r1 % 1880);
        const my = 400 + ((r1 >>> 9) % 1280);
        const rr = 26 + ((r1 >>> 20) % 46);
        c.fillStyle = 'rgba(48, 82, 42, 0.20)';
        c.beginPath(); c.ellipse(mx, my, rr, rr * 0.62, (r1 % 7) * 0.4, 0, TAU); c.fill();
        if (i % 5 === 0) {
          c.fillStyle = 'rgba(24, 44, 30, 0.28)';
          c.beginPath(); c.ellipse(mx + 12, my + 4, rr * 0.5, rr * 0.28, 0, 0, TAU); c.fill();
        }
      }
    }

    // Trap plates baked on the stone: a dark recessed disc with a glowing
    // ring tinted to the dungeon's trap kind.
    for (let i = 0; i < this.traps.length; i++) {
      const tr = this.traps[i];
      const r = tr.r;
      c.fillStyle = 'rgba(16,12,8,0.46)';
      c.beginPath(); c.arc(tr.x, tr.y, r * 1.06, 0, TAU); c.fill();
      c.fillStyle = 'rgba(72,62,46,0.55)';
      c.beginPath(); c.arc(tr.x, tr.y, r * 0.92, 0, TAU); c.fill();
      c.strokeStyle = hexA(tr.color, 0.62);
      c.lineWidth = 5;
      c.beginPath(); c.arc(tr.x, tr.y, r * 0.86, 0, TAU); c.stroke();
      c.fillStyle = hexA(tr.glow, 0.24);
      c.beginPath(); c.arc(tr.x, tr.y, r * 0.66, 0, TAU); c.fill();
      c.fillStyle = hexA(tr.color, 0.55);
      c.beginPath(); c.arc(tr.x, tr.y, 12, 0, TAU); c.fill();
      for (let k = 0; k < 4; k++) {
        const a = k * TAU / 4 + 0.6;
        const sx = tr.x + Math.cos(a) * r * 0.94;
        const sy = tr.y + Math.sin(a) * r * 0.94;
        c.fillStyle = 'rgba(28,22,14,0.8)';
        c.beginPath(); c.arc(sx, sy, 7, 0, TAU); c.fill();
        c.fillStyle = hexA(tr.color, 0.7);
        c.beginPath(); c.arc(sx, sy, 3.4, 0, TAU); c.fill();
      }
    }
    c.restore();

    // Carved floor rim: dark border band with a pale inner edge highlight.
    c.save();
    c.strokeStyle = kc.rim;
    c.lineWidth = 22;
    c.strokeRect(x0 - 11, y0 - 11, x1 - x0 + 22, y1 - y0 + 22);
    c.strokeStyle = 'rgba(200,180,140,0.18)';
    c.lineWidth = 3;
    c.strokeRect(x0 + 4, y0 + 4, x1 - x0 - 8, y1 - y0 - 8);
    c.restore();

    // Soft baked shadows under the standing props.
    c.save();
    c.beginPath();
    c.rect(x0, y0, x1 - x0, y1 - y0);
    c.clip();
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      const s = p.shadow;
      if (!s) continue;
      const rad = Math.max(8, Math.max(s.rx, s.ry));
      c.save();
      c.translate(p.x + (s.ox || 0), p.y + (s.oy || 0));
      c.scale(Math.max(4, s.rx), Math.max(4, s.ry));
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      const a = s.alpha || 0.3;
      g.addColorStop(0, 'rgba(6,4,2,' + a.toFixed(3) + ')');
      g.addColorStop(0.6, 'rgba(6,4,2,' + (a * 0.6).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(6,4,2,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, Math.max(1, rad / Math.max(s.rx, s.ry)) * 1.6, 0, TAU);
      c.fill();
      c.restore();
    }
    c.restore();

    // Deep edge vignette baked over the chambers so the rooms read as a
    // closed underground space.
    c.save();
    const vg = c.createRadialGradient(DW_W / 2, DW_H / 2, 600, DW_W / 2, DW_H / 2, 1420);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(0.72, 'rgba(0,0,0,0.12)');
    vg.addColorStop(1, 'rgba(0,0,0,0.45)');
    c.fillStyle = vg;
    c.fillRect(0, 0, DW_W, DW_H);
    c.restore();

    this.floorCanvas = cv;
  };

  DungeonWorld.prototype.drawGround = function (ctx, camX, camY, viewW, viewH) {
    if (!this.floorCanvas) return;
    const sx = Math.max(0, Math.floor(camX - viewW / 2 - 2));
    const sy = Math.max(0, Math.floor(camY - viewH / 2 - 2));
    const ex = Math.min(DW_W, Math.ceil(camX + viewW / 2 + 2));
    const ey = Math.min(DW_H, Math.ceil(camY + viewH / 2 + 2));
    if (ex <= sx || ey <= sy) return;
    ctx.drawImage(this.floorCanvas, sx, sy, ex - sx, ey - sy, sx, sy, ex - sx, ey - sy);
  };

  DungeonWorld.prototype.beginScene = function (camX, camY, viewW, viewH) {
    const list = this._sceneList;
    list.length = 0;
    const left = camX - viewW / 2 - 190;
    const right = camX + viewW / 2 + 190;
    const top = camY - viewH / 2 - 360;
    const bottom = camY + viewH / 2 + 80;
    const props = this.sortedProps;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (p.x > left && p.x < right && p.y > top && p.y < bottom) list.push(p);
    }
    return list;
  };

  DungeonWorld.prototype.drawProp = function (ctx, p) {
    const draw = RS.Assets && RS.Assets.drawAsset ? RS.Assets.drawAsset : null;
    const shaded = RS.Assets && RS.Assets.drawShadedAsset ? RS.Assets.drawShadedAsset : null;
    if (p.tint && shaded) {
      shaded(ctx, p.key, p.tint.color, p.tint.alpha, p.x, p.y, p.scale, { flip: p.flip, rot: p.rot });
    } else if (draw) {
      draw(ctx, p.key, p.x, p.y, p.scale, { flip: p.flip, rot: p.rot });
    } else {
      ctx.save();
      ctx.fillStyle = '#6b5c44';
      ctx.fillRect(p.x - 24 * p.scale, p.y - 90 * p.scale, 48 * p.scale, 90 * p.scale);
      ctx.restore();
    }
  };

  DungeonWorld.prototype.drawProps = function (ctx, camX, camY, viewW, viewH) {
    const list = this.beginScene(camX, camY, viewW, viewH);
    list.sort(function (a, b) { return a.sortY - b.sortY; });
    for (let i = 0; i < list.length; i++) this.drawProp(ctx, list[i]);
  };

  DungeonWorld.prototype.draw = function (ctx, camX, camY, viewW, viewH) {
    this.drawGround(ctx, camX, camY, viewW, viewH);
    this.drawProps(ctx, camX, camY, viewW, viewH);
  };

  // ---------------------------------------------------------------- minimap
  DungeonWorld.prototype._buildMinimap = function () {
    const SIZE = 160;
    const S = SIZE / Math.max(DW_W, DW_H);
    const drawW = DW_W * S;
    const drawH = DW_H * S;
    const X0 = (SIZE - drawW) / 2;
    const Y0 = (SIZE - drawH) / 2;
    const cv = document.createElement('canvas');
    cv.width = SIZE;
    cv.height = SIZE;
    const c = cv.getContext('2d');
    c.setTransform(S, 0, 0, S, X0, Y0);
    const kc = this.kc;

    // Void behind the chamber.
    c.fillStyle = '#16120d';
    c.fillRect(0, 0, DW_W, DW_H);

    // Floor.
    c.fillStyle = kc.minimapFloor;
    c.fillRect(FLOOR_X0, FLOOR_Y0, FLOOR_X1 - FLOOR_X0, FLOOR_Y1 - FLOOR_Y0);

    // Walls: north wall, two dividing walls with doorway gaps, south parapet
    // with the exit gap (1040..1360).
    c.fillStyle = '#c9c0a8';
    c.fillRect(FLOOR_X0, FLOOR_Y0 - 14, FLOOR_X1 - FLOOR_X0, 44);
    const divs = [DOORWAY1_Y, DOORWAY2_Y];
    for (let d = 0; d < divs.length; d++) {
      c.fillRect(FLOOR_X0, divs[d] - 14, 1000 - FLOOR_X0, 44);
      c.fillRect(1400, divs[d] - 14, FLOOR_X1 - 1400, 44);
    }
    c.fillRect(FLOOR_X0, FLOOR_Y1 - 26, EXIT_GAP_X0 - FLOOR_X0, 44);
    c.fillRect(EXIT_GAP_X1, FLOOR_Y1 - 26, FLOOR_X1 - EXIT_GAP_X1, 44);

    // Side colonnade pillar dots.
    c.fillStyle = '#a6a08a';
    const pillarYs = [480, 650, 900, 1070, 1300, 1550];
    for (let i = 0; i < pillarYs.length; i++) {
      const py = pillarYs[i];
      c.beginPath(); c.arc(225, py, 42, 0, TAU); c.fill();
      c.beginPath(); c.arc(DW_W - 225, py, 42, 0, TAU); c.fill();
    }
    // Doorway pillars and exit pillars.
    c.fillStyle = '#e3d6b4';
    for (let d = 0; d < divs.length; d++) {
      c.beginPath(); c.arc(DOORWAY_X - 120, divs[d], 44, 0, TAU); c.fill();
      c.beginPath(); c.arc(DOORWAY_X + 120, divs[d], 44, 0, TAU); c.fill();
    }
    c.beginPath(); c.arc(EXIT_X - 160, FLOOR_Y1 - 30, 44, 0, TAU); c.fill();
    c.beginPath(); c.arc(EXIT_X + 160, FLOOR_Y1 - 30, 44, 0, TAU); c.fill();

    // Trap markers: baked dark-orange discs with a pale rim, matching the
    // floor plates.
    for (let i = 0; i < this.traps.length; i++) {
      const tr = this.traps[i];
      c.fillStyle = 'rgba(70,40,18,0.85)';
      c.beginPath(); c.arc(tr.x, tr.y, tr.r * 0.86, 0, TAU); c.fill();
      c.strokeStyle = hexA(tr.color, 0.9);
      c.lineWidth = 18;
      c.beginPath(); c.arc(tr.x, tr.y, tr.r * 0.7, 0, TAU); c.stroke();
      c.fillStyle = hexA(tr.color, 0.9);
      c.beginPath(); c.arc(tr.x, tr.y, tr.r * 0.3, 0, TAU); c.fill();
    }

    // Boss chamber sigil ring in the sanctum.
    c.strokeStyle = '#f0c060';
    c.lineWidth = 14;
    c.beginPath(); c.arc(1200, 590, 152, 0, TAU); c.stroke();
    c.fillStyle = '#f0c060';
    c.beginPath(); c.arc(1200, 590, 26, 0, TAU); c.fill();

    // Fires: campfire (bigger, warm orange) and braziers (smaller gold).
    for (let i = 0; i < this.fireProps.length; i++) {
      const f = this.fireProps[i];
      c.fillStyle = f.fireType === 'campfire' ? '#ff9d44' : '#ffd27a';
      c.beginPath(); c.arc(f.x, f.y, f.fireType === 'campfire' ? 82 : 46, 0, TAU); c.fill();
    }

    // Chamber rim.
    c.strokeStyle = '#3a2f22';
    c.lineWidth = 26;
    c.strokeRect(FLOOR_X0 - 13, FLOOR_Y0 - 13, FLOOR_X1 - FLOOR_X0 + 26, FLOOR_Y1 - FLOOR_Y0 + 26);

    this.minimap = cv;
    this.minimapS = S;
    this.minimapX0 = X0;
    this.minimapY0 = Y0;
  };

  // =====================================================================
  // Entrance / exit art (drawn in world space from loot.js drawContainerArt)
  // =====================================================================
  function drawEntranceArt(ctx, con, time) {
    const col = con.glow || '#7fd4ff';
    const seed = con.seed || 0;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.6 + seed * 0.01);
    ctx.save();
    // Soft glowing pool spilling from the mouth onto the threshold.
    ctx.globalCompositeOperation = 'lighter';
    const pg = ctx.createRadialGradient(0, 8, 0, 0, 8, 88);
    pg.addColorStop(0, hexA(col, 0.44 + 0.2 * pulse));
    pg.addColorStop(0.5, hexA(col, 0.18));
    pg.addColorStop(1, hexA(col, 0));
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.ellipse(0, 8, 88, 34, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Glowing arch doorway framing the dark mouth wall (portal look).
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const ig = ctx.createRadialGradient(0, -72, 4, 0, -72, 58);
    ig.addColorStop(0, hexA(col, 0.34 + 0.2 * pulse));
    ig.addColorStop(0.6, hexA(col, 0.12 + 0.08 * pulse));
    ig.addColorStop(1, hexA(col, 0));
    ctx.fillStyle = ig;
    ctx.beginPath();
    ctx.ellipse(0, -70, 44, 48, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = hexA(col, 0.55 + 0.3 * pulse);
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, -86, 54, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-54, -86); ctx.lineTo(-54, -12);
    ctx.moveTo(54, -86); ctx.lineTo(54, -12);
    ctx.stroke();
    // Inner bright rim.
    ctx.strokeStyle = hexA('#fff8e4', 0.45 + 0.25 * pulse);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, -86, 47, Math.PI, 0);
    ctx.stroke();
    // Threshold rune bar at the mouth.
    ctx.strokeStyle = hexA(col, 0.8 + 0.2 * pulse);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-40, -12); ctx.lineTo(40, -12);
    ctx.stroke();
    ctx.restore();

    // Drifting portal motes rising through the doorway.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const tt = (time * 0.42 + i * 0.27 + seed * 0.017) % 1;
      const mx = Math.sin(i * 2.1 + tt * 5.2) * 30;
      const my = -24 - tt * 90;
      ctx.fillStyle = hexA(col, (1 - tt) * 0.8);
      ctx.beginPath();
      ctx.arc(mx, my, 2.2 + (1 - tt) * 2.6, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawExitArt(ctx, con, time) {
    const col = '#ffd166';
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.8);
    ctx.save();
    // Golden pool on the threshold.
    ctx.globalCompositeOperation = 'lighter';
    const pg = ctx.createRadialGradient(0, 6, 0, 0, 6, 96);
    pg.addColorStop(0, hexA(col, 0.42 + 0.2 * pulse));
    pg.addColorStop(0.5, hexA(col, 0.16));
    pg.addColorStop(1, hexA(col, 0));
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.ellipse(0, 6, 96, 34, 0, 0, TAU);
    ctx.fill();
    // Bright portal field inside the arch.
    const ig = ctx.createRadialGradient(0, -78, 4, 0, -78, 66);
    ig.addColorStop(0, hexA('#fff4cc', 0.32 + 0.2 * pulse));
    ig.addColorStop(0.5, hexA(col, 0.2 + 0.12 * pulse));
    ig.addColorStop(1, hexA(col, 0));
    ctx.fillStyle = ig;
    ctx.beginPath();
    ctx.ellipse(0, -74, 58, 64, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Stone-and-gold arch doorway.
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#3a2c18';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(0, -88, 64, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-64, -88); ctx.lineTo(-64, -14);
    ctx.moveTo(64, -88); ctx.lineTo(64, -14);
    ctx.stroke();
    ctx.strokeStyle = hexA(col, 0.72 + 0.24 * pulse);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, -88, 60, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-60, -88); ctx.lineTo(-60, -14);
    ctx.moveTo(60, -88); ctx.lineTo(60, -14);
    ctx.stroke();
    ctx.strokeStyle = hexA('#fff4cc', 0.5 + 0.25 * pulse);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, -88, 52, Math.PI, 0);
    ctx.stroke();
    // Sill rune bar across the threshold.
    ctx.strokeStyle = hexA('#ffe9a8', 0.85 + 0.15 * pulse);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-48, -14); ctx.lineTo(48, -14);
    ctx.stroke();
    ctx.restore();

    // Rising golden motes through the exit gate.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const tt = (time * 0.5 + i * 0.2) % 1;
      const mx = Math.sin(i * 1.9 + tt * 6.2) * 38;
      const my = -26 - tt * 100;
      ctx.fillStyle = hexA('#ffe9a8', (1 - tt) * 0.85);
      ctx.beginPath();
      ctx.arc(mx, my, 2.4 + (1 - tt) * 2.8, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // The floating EXIT label is drawn in screen space by RS.Render's
    // drawLandmarkFx so it stays legible over props and actors near the gate.
  }

  // Helper for main.js render: small downward chevron painted at a dungeon
  // entrance when the player is not near it? (entrances rely on landmark FX
  // beams + the interact prompt; nothing extra needed here.)

  // =====================================================================
  // Public API
  // =====================================================================
  RS.Dungeons = {
    list: RS.DUNGEONS || [],
    KINDS,
    TRAP_KINDS,
    ROOM_BANDS,
    DW_W,
    DW_H,
    get,
    tierFor,
    scaleRoster,
    landingPoint,
    drawEntranceArt,
    drawExitArt,
    createWorld: function (def, overworld, seed) {
      if (!def) return null;
      return new DungeonWorld(def, overworld, seed);
    },
    worldClass: DungeonWorld,
  };
})();

// Raidscape — interior dungeon worlds and entrance art for the cave, crypt and
// mine entrances. Each dungeon is a compact three-room chamber — a guard hall
// around the exit gate, a vault gallery behind the first walled doorway and a
// boss sanctum behind the second — dressed with home-grown GLB models
// (assets/models/dungeons/*.glb from tools/blender/rs_dungeon_models.py:
// coursed walls, corner buttresses, pillars, arch doorways, braziers, campfire,
// mine rails/carts/ore, crypt rune rings/sigils/tombs, cave crystals/moss/
// puddles/pebbles, trap plates/spikes) over a dungeon-atlas slab floor rendered
// by js/scene3d.js, plus floor traps (spike pits, rune wards or ember vents by
// entrance kind). The legacy 2D fallback draws art-pack stand-ins recorded in
// each prop's artKey. Walking up to an entrance and pressing interact steps
// inside; the exit gate on the far wall returns the raider to the overworld.
// Dungeon foes live in three room camps that never respawn and never chase
// across room boundaries, so clearing rooms is lasting loot progress.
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
    tower: ['Spire Antechamber', 'Arcane Gallery', 'Apex Sanctum'],
  };

  // Floor traps: one kind per entrance palette, placed on the flanks of each
  // room so the central doorway line stays passable while loot sits near them.
  const TRAP_KINDS = {
    cave:  { id: 'spikes', name: 'Spike Pit',    color: '#8fe4b0', glow: '#7adca0', baseDamage: 15 },
    crypt: { id: 'runes',  name: 'Rune Ward',    color: '#c8a0ff', glow: '#b084ff', baseDamage: 17 },
    mine:  { id: 'ember',  name: 'Ember Vent',   color: '#ffb066', glow: '#ff8a3c', baseDamage: 16 },
    tower: { id: 'runes',  name: 'Arcane Sigil', color: '#e29eff', glow: '#d47aff', baseDamage: 19 },
  };
  // Frozen Labyrinth fracture plate (frost-dungeon floors 2–3 only): the two
  // gallery flank plates become a distinct cyan 'fracture' kind. Only the
  // kind/name/color/glow change — geometry, spot count, baseDamage, trigger
  // ring, radii, telegraph, fire duration and cooldown stay identical to the
  // mine plates they replace. Scene3D stage rings already consume tr.color,
  // and non-ember kinds bypass the ember particle path, so no renderer edit.
  const FRACTURE_PLATE = { id: 'fracture', name: 'Fracture Plate', color: '#54e6e6', glow: '#2bd4e0' };
  // Sunken Fleet bilge sluice (tide-dungeon floor 2 only): the two gallery
  // flank plates become a distinct teal 'bilge' kind. Only kind/name/color/
  // glow change — geometry, spot count, baseDamage, trigger ring, radii,
  // telegraph, fire duration and cooldown stay identical to the cave plates
  // they replace. Scene3D stage rings already consume tr.color, and the
  // bilge current pulse lives in combat.js, so no renderer edit is needed.
  const BILGE_PLATE = { id: 'bilge', name: 'Bilge Sluice', color: '#39d6c4', glow: '#1fb8a8' };
  // Deep crypt gallery rhythm (Haven Crypts floors 2+ only): the gallery's
  // flank wards alternate left/right into two readable, fair rhythms. Golden
  // "Echo Ward" is the slow tell (long telegraph, long cooldown); violet
  // "Pulse Ward" is a distinct faster-but-still-fair beat. The side↔rhythm
  // mapping is deterministic from the floor index and spot id — never a
  // persisted random reroll. Damage, radius, trigger ring, fire time, spots
  // and trap count are untouched; the central doorway lane stays clear.
  const CRYPT_GALLERY_RHYTHMS = {
    echo:  { name: 'Echo Ward',  color: '#ffd166', glow: '#ffb648', telegraph: 1.3,  cooldown: 2.3 },
    pulse: { name: 'Pulse Ward', color: '#a86bff', glow: '#8438ff', telegraph: 0.9,  cooldown: 1.65 },
  };
  const DEEP_TRAP_SPOTS = [
    { id: 'hall_mid_w',    x: 720,  y: 1240, r: 56, room: 'hall' },
    { id: 'hall_mid_e',    x: 1660, y: 1240, r: 56, room: 'hall' },
    { id: 'gallery_mid_w', x: 760,  y: 940,  r: 56, room: 'gallery' },
    { id: 'gallery_mid_e', x: 1640, y: 940,  r: 56, room: 'gallery' },
  ];
  const TRAP_SPOTS = [
    { id: 'hall_west',    x: 900,  y: 1320, r: 58, room: 'hall' },
    { id: 'hall_east',    x: 1480, y: 1320, r: 58, room: 'hall' },
    { id: 'gallery_west', x: 980,  y: 1010, r: 58, room: 'gallery' },
    { id: 'gallery_east', x: 1420, y: 1010, r: 58, room: 'gallery' },
    { id: 'sanctum_west', x: 900,  y: 680,  r: 60, room: 'sanctum' },
    { id: 'sanctum_east', x: 1500, y: 680,  r: 60, room: 'sanctum' },
  ];

  // Painted-floor palette and prop tint palettes per entrance kind. The 3D
  // dungeon interiors use the home-grown GLB models (dungeons/*) whose colours
  // are baked per kind; the tint hints are gentle near-white washes (so the
  // GLBs keep their authored palette) and feed the legacy 2D art fallback.
  const KINDS = {
    cave: {
      wallTint: { color: '#f2faee', alpha: 0.18 },
      pillarTint: { color: '#ecf7ea', alpha: 0.16 },
      doorTint: { color: '#f6fff1', alpha: 0.2 },
      tile: 'tiles/ground-flagstone',
      wash: 'rgba(26, 36, 22, 0.34)',
      rim: '#211d14',
      accent: '#8fe4b0',
      minimapFloor: '#3b4935',
    },
    crypt: {
      wallTint: { color: '#f2ecff', alpha: 0.18 },
      pillarTint: { color: '#eee8ff', alpha: 0.16 },
      doorTint: { color: '#f6f0ff', alpha: 0.2 },
      tile: 'tiles/ground-flagstone',
      wash: 'rgba(26, 22, 48, 0.36)',
      rim: '#1b1828',
      accent: '#c8a0ff',
      minimapFloor: '#3b3a50',
    },
    mine: {
      wallTint: { color: '#fff6e4', alpha: 0.18 },
      pillarTint: { color: '#fff2dc', alpha: 0.16 },
      doorTint: { color: '#fff8ea', alpha: 0.2 },
      tile: 'tiles/ground-dirt-path',
      wash: 'rgba(54, 36, 18, 0.36)',
      rim: '#22180c',
      accent: '#ffb066',
      minimapFloor: '#4b3d25',
    },
    tower: {
      wallTint: { color: '#f5e8ff', alpha: 0.20 },
      pillarTint: { color: '#efe0ff', alpha: 0.18 },
      doorTint: { color: '#faf0ff', alpha: 0.22 },
      tile: 'tiles/ground-flagstone',
      wash: 'rgba(36, 18, 56, 0.38)',
      rim: '#1c122a',
      accent: '#d48cff',
      minimapFloor: '#44335e',
    },
  };

  // Deterministic hash used to scatter dressing and vary slab colours.
  function dHash(a, b, seed) {
    let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  // Home-grown dungeon interior models (tools/blender/rs_dungeon_models.py,
  // assets/models/dungeons/*.glb; atlas dungeon_atlas.png). Per-kind walls,
  // arches, pillars and corner buttresses share the same building kit as the
  // floor dressing; `art*` keys are the legacy 2D art-pack stand-ins.
  function dungeonModels(kind) {
    const k = (kind === 'crypt' || kind === 'tower') ? 'crypt' : (kind === 'mine' ? 'mine' : 'cave');
    return {
      wall: 'dungeons/wall_' + k,
      wallLow: 'dungeons/wall_low_' + k,
      parapet: 'dungeons/wall_parapet_' + k,
      corner: 'dungeons/corner_' + k,
      pillar: 'dungeons/pillar_' + k,
      doorway: 'dungeons/arch_doorway_' + k,
      exit: 'dungeons/arch_exit_' + k,
      brazier: 'dungeons/brazier_dungeon',
      campfire: 'dungeons/campfire_dungeon',
      rail: 'dungeons/mine_rail',
      cart: 'dungeons/mine_cart',
      crystal: 'dungeons/crystal_cluster',
      tomb: 'dungeons/crypt_tomb',
      ore: 'dungeons/ore_heap',
      ring: 'dungeons/rune_ring',
      sigil: 'dungeons/rune_sigil',
      moss: 'dungeons/moss_clump',
      puddle: 'dungeons/puddle',
      pebbles: 'dungeons/pebble_cluster',
      artWall: 'props/ruin-wall-long',
      artLow: 'props/ruin-wall-low',
      artCorner: 'props/ruin-wall-corner',
      artPillar: 'props/ruin-pillar-tall',
      artPillarShort: 'props/ruin-pillar-short',
      artBrazier: 'props/brazier',
      artCampfire: 'props/campfire-stone-ring'
    };
  }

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
  function tierFor(def, floorIndex) {
    const floor = Math.max(1, Math.floor(floorIndex || 1));
    const isRaid = !!(def && def.isRaid);
    const name = (def && (def.difficulty === 'hot' || isRaid)) ? 'hot' : 'mid';
    const base = RS.ZONE_TIERS[name] || RS.ZONE_TIERS.mid;
    const t = Math.min(1, (name === 'hot' ? 0.85 : 0.65) + (floor - 1) * 0.15);
    const tier = Object.assign({}, base);
    tier.enemyMul = lerpDeep(base, 'enemyMul', t) * (1 + (floor - 1) * 0.22) * (isRaid ? 1.15 : 1);
    tier.hpMul = (lerpDeep(base, 'hpMul', t) || 1) * (1 + (floor - 1) * 0.22) * (isRaid ? 1.22 : 1);
    tier.dmgMul = (lerpDeep(base, 'dmgMul', t) || 1) * (1 + (floor - 1) * 0.14) * (isRaid ? 1.15 : 1);
    tier.champCut = Math.min(0.85, lerpDeep(base, 'champCut', t) + (floor - 1) * 0.10 + (isRaid ? 0.12 : 0));
    tier.eliteCut = Math.min(0.95, lerpDeep(base, 'eliteCut', t) + (floor - 1) * 0.12 + (isRaid ? 0.15 : 0));
    tier.soloElite = Math.min(0.9, lerpDeep(base, 'soloElite', t) + (floor - 1) * 0.12);
    tier.lootTierBonus = (base.lootTierBonus || 0) + (floor - 1) + (isRaid ? 1 : 0);
    tier.extraRolls = (base.extraRolls || 0) + (floor - 1) + (isRaid ? 2 : 0);
    tier.floor = floor;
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

  function get(id, world) {
    // Regional portal lookup is confined to the actual active overworld.
    // A stale portal ID in another region cannot open a dungeon here.
    if(!world && typeof window!=='undefined' && window.__game && !window.__game.insideDungeon)world=window.__game.world;
    if(world && world.continentProfile)return world.continentProfile.dungeons.find(d=>d.id===id)||null;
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
  function DungeonWorld(def, overworld, seed, floorIndex) {
    this.isDungeon = true;
    this.id = def.id;
    this.def = def;
    this.name = def.name;
    this.kind = kindOf(def);
    this.kc = KINDS[this.kind];
    this.maxFloors = Math.max(1, Math.floor(def.floors || 1));
    this.floorIndex = Math.max(1, Math.min(this.maxFloors, Math.floor(floorIndex || 1)));
    this.isBottomFloor = this.floorIndex >= this.maxFloors;
    this.isRaid = !!def.isRaid;
    this.bossSlain = false;
    this.seed = (((seed >>> 0) ^ Math.imul(this.floorIndex, 0x9e3779b1)) >>> 0) || 1;
    this.w = DW_W;
    this.h = DW_H;
    this.floor = { x0: FLOOR_X0, y0: FLOOR_Y0, x1: FLOOR_X1, y1: FLOOR_Y1 };
    this.region = overworld ? overworld.region : null;
    this.modifier = overworld ? overworld.modifier : null;
    this.tierName = (def.difficulty === 'hot' || this.isRaid || this.floorIndex >= 3) ? 'hot' : 'mid';
    this.tier = tierFor(def, this.floorIndex);
    this.glow = def.glow || this.kc.accent;
    this.spawn = { x: SPAWN_X, y: SPAWN_Y };
    this.exit = {
      x: EXIT_X, y: EXIT_Y, r: EXIT_R,
      gapX0: EXIT_GAP_X0, gapX1: EXIT_GAP_X1,
    };
    this.stairsDown = !this.isBottomFloor ? { x: DOORWAY_X, y: 455, r: 66 } : null;
    this.stairsUp = this.floorIndex > 1 ? { x: EXIT_X, y: EXIT_Y, r: EXIT_R } : null;
    this.hiddenExit = (this.isBottomFloor && (this.maxFloors >= 2 || this.isRaid)) ? {
      x: ((this.seed & 1) ? 2040 : 360),
      y: 495,
      r: 66,
      sealed: true,
    } : null;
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
    if (this.floorIndex === 1) {
      this.landmarkFx.push({ type: 'exit', x: EXIT_X, y: EXIT_Y, color: '#ffd166', name: def.name });
    } else {
      this.landmarkFx.push({ type: 'stairs_up', x: EXIT_X, y: EXIT_Y, color: '#9cc7ff', name: 'Floor ' + (this.floorIndex - 1) });
    }
    if (this.stairsDown) {
      this.landmarkFx.push({ type: 'stairs_down', x: this.stairsDown.x, y: this.stairsDown.y, color: '#ff9a5c', name: 'Floor ' + (this.floorIndex + 1) });
    }
    if (this.hiddenExit) {
      this.landmarkFx.push({ type: 'hidden_exit', x: this.hiddenExit.x, y: this.hiddenExit.y, color: '#6dffb3', name: 'Hidden Exit' });
    }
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
    const fl = this.floorIndex || 1;
    const spots = fl >= 2 ? TRAP_SPOTS.concat(DEEP_TRAP_SPOTS.slice(0, fl >= 3 ? 4 : 2)) : TRAP_SPOTS;
    const dmgMul = (1 + (fl - 1) * 0.25) * (this.isRaid ? 1.2 : 1);
    const tele = Math.max(0.58, 0.85 - (fl - 1) * 0.08);
    const cd = Math.max(1.35, 1.9 - (fl - 1) * 0.18);
    // Gallery rhythm override: Haven Crypts only (exact id, floors 2–3),
    // gallery room spots only. West flank keeps Echo on even floors (Pulse on
    // odd), east gets the other — a stable left/right alternation per floor
    // and id. Other crypt-kind dungeons keep their ordinary Rune Ward.
    const galleryRhythm = (this.id === 'haven_crypts' && (fl === 2 || fl === 3))
      ? function (s) {
          if (s.room !== 'gallery') return null;
          const west = s.x < 1200;
          const echoWest = fl % 2 === 0;
          return (west === echoWest) ? CRYPT_GALLERY_RHYTHMS.echo : CRYPT_GALLERY_RHYTHMS.pulse;
        }
      : null;
    // Frostveil fracture override: Frozen Labyrinth only (exact id, floors
    // 2–3), and only the two authored gallery flank spots. Deterministic and
    // floor-stable — never a persisted reroll. Every other plate (floor 1,
    // hall, sanctum, deep spots) keeps the ordinary mine Ember Vent.
    const frostFracture = (this.id === 'frost-dungeon' && (fl === 2 || fl === 3))
      ? function (s) {
          return (s.id === 'gallery_west' || s.id === 'gallery_east') ? FRACTURE_PLATE : null;
        }
      : null;
    // Sunken Fleet bilge override: The Sunken Fleet only (exact id), floor 2
    // (the final, bilge-flooded deck) and only the two authored gallery flank
    // spots. Deterministic and floor-stable — never a persisted reroll. Every
    // other plate (floor 1, hall, sanctum, deep spots, every other region)
    // keeps its ordinary cave Spike Pit.
    const tideBilge = (this.id === 'tide-dungeon' && fl === 2)
      ? function (s) {
          return (s.id === 'gallery_west' || s.id === 'gallery_east') ? BILGE_PLATE : null;
        }
      : null;
    const out = [];
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const rh = galleryRhythm ? galleryRhythm(s) : null;
      const fp = frostFracture ? frostFracture(s) : null;
      const bp = tideBilge ? tideBilge(s) : null;
      out.push({
        id: s.id, kind: (fp && fp.id) || (bp && bp.id) || tk.id, name: (fp && fp.name) || (bp && bp.name) || (rh && rh.name) || tk.name,
        color: (fp && fp.color) || (bp && bp.color) || (rh && rh.color) || tk.color, glow: (fp && fp.glow) || (bp && bp.glow) || (rh && rh.glow) || tk.glow,
        x: s.x, y: s.y, r: s.r, room: s.room,
        triggerR: s.r + 112, fireT: 0.42,
        telegraph: (rh && rh.telegraph) || tele, cooldown: (rh && rh.cooldown) || cd,
        baseDamage: Math.round(tk.baseDamage * dmgMul),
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
  // Dungeon interior props are home-grown GLB models (dungeons/*) placed in
  // 3D by scene3d.js `_buildPropChunks`. Each prop carries its model key plus
  // a legacy 2D art-pack stand-in (`artKey`/`artScale`/`artRot`) for the
  // non-WebGL fallback renderer.
  DungeonWorld.prototype._addProp = function (key, x, y, scale, opts) {
    opts = opts || {};
    const p = {
      _draw: 'prop', key: key, x: x, y: y, scale: scale,
      flip: !!opts.flip, rot: opts.rot || 0,
      sortY: y + (opts.sortOff || 0),
      solid: opts.solid !== false,
      ruinWall: false, fireType: opts.fireType || null,
      tint: opts.tint || null, shadow: null,
      smoke: !!opts.smoke, smokeBig: !!opts.smokeBig, fence: false,
      artKey: opts.artKey !== undefined ? opts.artKey : null,
      artScale: opts.artScale !== undefined ? opts.artScale : 0,
      artRot: opts.artRot !== undefined ? opts.artRot : (opts.rot || 0),
    };
    p._sortY = p.sortY;
    this.props.push(p);
    if (opts.fireType) this.fireProps.push(p);
    return p;
  };

  DungeonWorld.prototype._addFire = function (key, x, y, scale, fireType, opts) {
    opts = opts || {};
    const isCamp = fireType === 'campfire';
    const artScale = opts.artScale !== undefined ? opts.artScale : (isCamp ? 0.5 : 0.36);
    const artKey = opts.artKey || (isCamp ? 'props/campfire-stone-ring' : 'props/brazier');
    this._addProp(key, x, y, scale, {
      fireType: fireType,
      smoke: opts.smoke, smokeBig: opts.smokeBig,
      tint: opts.tint || null,
      rot: opts.rot || 0,
      artKey: artKey, artScale: artScale, artRot: opts.rot || 0,
      solid: false
    });
    // The GLB fire anchors are authored at y=26 (campfire) and y=128 (brazier)
    // model units; scene3d's `_buildFireList` multiplies those by the prop
    // scale, so the flames line up with the bowls exactly.
    this._addCollider({ x: x, y: y, r: opts.r !== undefined ? opts.r : (isCamp ? 50 : 28 * scale) });
    if (isCamp) {
      this.campfires.push({ x: x, y: y, r: opts.safeR !== undefined ? opts.safeR : 130 });
    }
  };

  DungeonWorld.prototype._buildProps = function () {
    const kc = this.kc;
    const mk = dungeonModels(this.kind);
    const kind = this.kind;
    const x0 = FLOOR_X0, y0 = FLOOR_Y0, x1 = FLOOR_X1, y1 = FLOOR_Y1;
    const self = this;
    const blockers = [];
    const decoBlockers = [];
    function block(x, y, r) { blockers.push({ x: x, y: y, r: r }); }

    function addWall(key, artKey, x, y, scale, rot, tint, artScale, artRot) {
      self._addProp(key, x, y, scale, {
        rot: rot || 0, tint: tint || null,
        artKey: artKey || null,
        artScale: artScale === undefined ? scale * 0.5 : artScale,
        artRot: artRot === undefined ? (rot || 0) : artRot
      });
    }
    function addWallBox(x, y, w, h) {
      self._addCollider({ x: x, y: y, w: w, h: h, br: Math.hypot(w, h) / 2 });
    }
    function addPillar(x, y, scale, tint, r) {
      self._addProp(mk.pillar, x, y, scale, {
        tint: tint, artKey: mk.artPillar, artScale: 0.72 * scale, artRot: 0
      });
      const rr = r !== undefined ? r : 36 * scale;
      self._addCollider({ x: x, y: y, r: rr });
      block(x, y, 40 * scale + 8);
    }
    function addBrazier(x, y, scale, smoke, tint) {
      const s = scale || 0.85;
      self._addFire(mk.brazier, x, y, s, 'brazier', {
        smoke: smoke !== false, tint: tint || null,
        artKey: mk.artBrazier, artScale: 0.36 * (s / 0.85), r: 28 * s
      });
      block(x, y, 37 * s + 8);
    }
    function addDressing(key, artKey, artScale, x, y, scale, rot, colliderR, footprintR) {
      self._addProp(key, x, y, scale, {
        rot: rot || 0, tint: null, solid: colliderR > 0,
        artKey: artKey || null, artScale: artScale || 0, artRot: rot || 0
      });
      if (colliderR > 0) self._addCollider({ x: x, y: y, r: colliderR });
      block(x, y, footprintR + 8);
    }

    // ---- north (boss sanctum) wall: 8 tall bays of the home-grown wall model
    //      spanning the whole floor width, flanked by corner buttresses.
    const nBays = 8;
    const nSpan = (x1 - x0) / nBays;
    const nS = nSpan / 270;
    for (let i = 0; i < nBays; i++) {
      addWall(mk.wall, mk.artWall, x0 + nSpan * (i + 0.5), y0 - 30 * nS, nS, 0, kc.wallTint, 0.72 * nS, 0);
    }
    addWall(mk.corner, mk.artCorner, x0 + 45, y0 - 27, 0.9, 0, kc.wallTint, 0.44, 0);
    addWall(mk.corner, mk.artCorner, x1 - 45, y0 - 27, 0.9, 0, kc.wallTint, 0.44, 0);

    // ---- side walls: 5 bays per side, fronts facing inward at the floor edge.
    const sideN = 5;
    const sideSpan = (y1 - y0) / sideN;
    const sideS = sideSpan / 270;
    for (let i = 0; i < sideN; i++) {
      const cy = y0 + sideSpan * (i + 0.5);
      addWall(mk.wall, mk.artWall, x0 - 30 * sideS, cy, sideS, -Math.PI / 2, kc.wallTint, 0.72 * sideS, Math.PI / 2);
      addWall(mk.wall, mk.artWall, x1 + 30 * sideS, cy, sideS, Math.PI / 2, kc.wallTint, 0.72 * sideS, -Math.PI / 2);
    }

    // ---- side colonnade: tall engaged pillars lining both walls through all
    //      three rooms (solid, so the player weaves around them).
    const sidePillarY = [480, 650, 900, 1070, 1300, 1550];
    for (let i = 0; i < sidePillarY.length; i++) {
      const py = sidePillarY[i];
      addPillar(235, py, 1.0, kc.pillarTint, 36);
      addPillar(DW_W - 235, py, 1.0, kc.pillarTint, 36);
    }

    // ---- two dividing walls with grand arch doorways at their centres: the
    //      hall/gallery doorway (y=1160) and gallery/sanctum doorway (y=820).
    //      Low-wall bays seal both sides; the 184 px gap between the arch posts
    //      stays passable for the player, while dungeon foes stay in their rooms.
    const dividers = [DOORWAY1_Y, DOORWAY2_Y];
    const archHalf = 151;
    const doorBays = 6;
    for (let d = 0; d < dividers.length; d++) {
      const dy = dividers[d];
      const lx0 = x0, lx1 = DOORWAY_X - archHalf;
      const rx0 = DOORWAY_X + archHalf, rx1 = x1;
      const bwL = (lx1 - lx0) / doorBays;
      const sL = bwL / 150;
      for (let i = 0; i < doorBays; i++) {
        const cx = lx0 + bwL * (i + 0.5);
        addWall(mk.wallLow, mk.artLow, cx, dy, sL, 0, kc.wallTint, 0.62 * sL, 0);
        addWallBox(cx, dy, bwL + 1, 56);
      }
      const bwR = (rx1 - rx0) / doorBays;
      const sR = bwR / 150;
      for (let i = 0; i < doorBays; i++) {
        const cx = rx0 + bwR * (i + 0.5);
        addWall(mk.wallLow, mk.artLow, cx, dy, sR, 0, kc.wallTint, 0.62 * sR, 0);
        addWallBox(cx, dy, bwR + 1, 56);
      }
      addWall(mk.doorway, null, DOORWAY_X, dy, 1.0, 0, kc.doorTint, 0, 0);
      this._addCollider({ x: DOORWAY_X - 120, y: dy, r: 32 });
      this._addCollider({ x: DOORWAY_X + 120, y: dy, r: 32 });
      block(DOORWAY_X - 120, dy, 64);
      block(DOORWAY_X + 120, dy, 64);
      // Braziers flanking the doorway on the south side of the wall (hall side
      // for doorway 1, gallery side for doorway 2), so the threshold glows.
      addBrazier(DOORWAY_X - 240, dy + 70, 0.85, true, null);
      addBrazier(DOORWAY_X + 240, dy + 70, 0.85, true, null);
    }

    // ---- hall & gallery side braziers (mid-room wall lights).
    addBrazier(325, 1420, 0.85, true, null);
    addBrazier(DW_W - 325, 1420, 0.85, true, null);
    addBrazier(325, 1000, 0.85, true, null);
    addBrazier(DW_W - 325, 1000, 0.85, true, null);

    // ---- boss sanctum braziers: north corners and a pair flanking the boss dais.
    addBrazier(330, 430, 0.85, true, null);
    addBrazier(DW_W - 330, 430, 0.85, true, null);
    addBrazier(820, 520, 0.85, true, null);
    addBrazier(DW_W - 820, 520, 0.85, true, null);

    // ---- south (front) parapet of the hall: 7 merlon-topped parapet bays per
    //      side flanking the wide exit arch, kept low (~65 px) so the 3/4
    //      camera looking south-to-north never hides the wizard at the exit.
    //      Each stretch stops at x=1000 / x=1400, clear of the exit arch wings
    //      that span 1001..1399.
    const parSpan = 810;
    const parBays = 7;
    const parW = parSpan / parBays;            // 115.71 px per bay
    const parS = parW / 170;                   // parapet model width 170
    for (let i = 0; i < parBays; i++) {
      const zc = 26 * parS;
      addWall(mk.parapet, mk.artLow, x0 + parW * (i + 0.5), y1 + zc, parS, -Math.PI, kc.wallTint, 0.4, Math.PI);
      addWall(mk.parapet, mk.artLow, (x1 - parSpan) + parW * (i + 0.5), y1 + zc, parS, -Math.PI, kc.wallTint, 0.4, Math.PI);
    }

    // ---- exit arch (twin posts at x=±160, low threshold sill across the gap)
    //      at the south gate; the gap matches EXIT_GAP_X0..EXIT_GAP_X1.
    addWall(mk.exit, null, EXIT_X, 1680, 1.0, 0, kc.doorTint, 0, 0);
    this._addCollider({ x: EXIT_X - 160, y: 1680, r: 38 });
    this._addCollider({ x: EXIT_X + 160, y: 1680, r: 38 });
    block(EXIT_X - 160, 1680, 56);
    block(EXIT_X + 160, 1680, 56);
    addBrazier(EXIT_X - 320, 1665, 0.85, true, null);
    addBrazier(EXIT_X + 320, 1665, 0.85, true, null);

    // ---- safe campfire in the hall (rest spot that dungeon foes won't cross).
    this._addFire(mk.campfire, CAMPFIRE_X, CAMPFIRE_Y, 1.1, 'campfire', {
      smoke: true, artKey: mk.artCampfire, artScale: 0.5, r: 50, safeR: 130
    });
    block(CAMPFIRE_X, CAMPFIRE_Y, 70);

    // ---- scatter helpers: keep moss, puddles and pebbles off the walls,
    //      doorway bands, rails, traps, containers, fires, pillars and props.
    function scatterBlocked(x, y, rad) {
      if (x < x0 + 64 + rad || x > x1 - 64 - rad || y < y0 + 70 + rad || y > y1 - 34 - rad) return true;
      for (let d = 0; d < 2; d++) {
        const dy = d === 0 ? DOORWAY1_Y : DOORWAY2_Y;
        const inGap = x > 1046 - rad && x < 1354 + rad;
        if (Math.abs(y - dy) < (inGap ? 36 + rad : 60 + rad)) return true;
      }
      // exit arch footprint and the south parapet line
      if (Math.abs(y - 1680) < 34 + rad && x > 1003 - rad && x < 1397 + rad) return true;
      // mine rail corridor
      if (kind === 'mine' && Math.abs(x - 1200) < 76 + rad) return true;
      for (let i = 0; i < blockers.length; i++) {
        const b = blockers[i];
        const rr = b.r + rad;
        const dx = x - b.x, dy2 = y - b.y;
        if (dx * dx + dy2 * dy2 < rr * rr) return true;
      }
      for (let i = 0; i < decoBlockers.length; i++) {
        const b = decoBlockers[i];
        const rr = b.r + rad;
        const dx = x - b.x, dy2 = y - b.y;
        if (dx * dx + dy2 * dy2 < rr * rr) return true;
      }
      const traps = TRAP_SPOTS;
      for (let i = 0; i < traps.length; i++) {
        const tr = traps[i];
        const rr = tr.r + 18 + rad;
        const dx = x - tr.x, dy2 = y - tr.y;
        if (dx * dx + dy2 * dy2 < rr * rr) return true;
      }
      const loot = RS.DUNGEON_LOOT || [];
      for (let i = 0; i < loot.length; i++) {
        const L = loot[i];
        const rr = 48 + rad;
        const dx = x - L.x, dy2 = y - L.y;
        if (dx * dx + dy2 * dy2 < rr * rr) return true;
      }
      if (Math.hypot(x - SPAWN_X, y - SPAWN_Y) < 70 + rad) return true;
      if (Math.hypot(x - EXIT_X, y - EXIT_Y) < EXIT_R + rad) return true;
      return false;
    }

    function scatterDecor(key, count, minS, maxS, footprint, salt, seedBase) {
      for (let k = 0; k < count; k++) {
        for (let a = 0; a < 36; a++) {
          const h1 = dHash(k * 31 + a, salt, seedBase);
          const h2 = dHash(k * 31 + a + 5, salt + 3, seedBase + 1);
          const px = x0 + 80 + h1 * (x1 - x0 - 160);
          const py = y0 + 84 + h2 * (y1 - y0 - 184);
          const s = minS + dHash(k * 31 + a + 11, salt + 7, seedBase + 2) * (maxS - minS);
          const rot = dHash(k * 31 + a + 17, salt + 11, seedBase + 3) * TAU;
          if (!scatterBlocked(px, py, footprint * s + 4)) {
            self._addProp(key, px, py, s, {
              rot: rot, tint: null, solid: false,
              artKey: null, artScale: 0, artRot: rot
            });
            break;
          }
        }
      }
    }

    const seedBase = (this.seed % 9973) + 17;

    if (kind === 'mine') {
      // ---- mine rails: six bays of twin iron rails on timber sleepers running
      //      from the hall up through the gallery into the sanctum (non-solid,
      //      like the painted rails of old; the player walks over them).
      const railStart = 372, railEnd = 1570;
      const railBays = 6;
      const rSpan = (railEnd - railStart) / railBays;
      const rS = rSpan / 215;
      for (let i = 0; i < railBays; i++) {
        addWall(mk.rail, null, 1200, railStart + rSpan * (i + 0.5), rS, 0, null, 0, 0);
      }
      // Ore carts parked beside the track in each room.
      const carts = [[1312, 1290, 0.6], [1312, 960, -0.5], [1312, 700, 0.4]];
      for (let i = 0; i < carts.length; i++) {
        const cx = carts[i][0], cy = carts[i][1], rot = carts[i][2];
        addDressing(mk.cart, 'props/treasure-chest-open', 0.5, cx, cy, 0.9, rot, 40, 52);
      }
      // Ore heaps and ember crystals piled along the walls.
      const ores = [[330, 700, 0.85], [2070, 930, 0.8], [350, 1310, 0.75], [2050, 1600, 0.8]];
      for (let i = 0; i < ores.length; i++) {
        addDressing(mk.ore, 'props/rocks-mossy-boulders', 0.56, ores[i][0], ores[i][1], ores[i][2],
          dHash(i, 41, seedBase) * TAU, 24, 46 * ores[i][2]);
      }
      const crystals = [[330, 530, 0.85], [2070, 530, 0.85], [1620, 690, 0.8]];
      for (let i = 0; i < crystals.length; i++) {
        addDressing(mk.crystal, 'props/rocks-mossy-boulders', 0.62, crystals[i][0], crystals[i][1], crystals[i][2],
          dHash(i, 43, seedBase) * TAU, 26, 45 * crystals[i][2]);
      }
      scatterDecor(mk.pebbles, 16, 0.35, 0.6, 34, 17, seedBase + 100);
      scatterDecor(mk.moss, 6, 0.35, 0.6, 44, 29, seedBase + 200);
    } else if (kind === 'crypt') {
      // ---- crypt rune rings etched on the floor: doorway thresholds, the boss
      //      dais, the exit gate and both guard camps.
      const rings = [
        [1200, DOORWAY1_Y, 1.2], [1200, DOORWAY2_Y, 1.2],
        [1200, 590, 1.5], [1200, EXIT_Y - 10, 0.6],
        [620, 1360, 1.0], [640, 990, 1.0]
      ];
      for (let i = 0; i < rings.length; i++) {
        const rx = rings[i][0], ry = rings[i][1], rs = rings[i][2];
        const rot = dHash(i, 61, seedBase) * TAU;
        this._addProp(mk.ring, rx, ry, rs, { rot: rot, tint: null, solid: false });
        decoBlockers.push({ x: rx, y: ry, r: 124 * rs + 10 });
      }
      // Arcane sigils: at both doorway thresholds (small, walked over by the
      // hero) and inside the boss dais ring north of the boss spawn.
      const sigils = [[DOORWAY_X, DOORWAY1_Y, 0.62], [DOORWAY_X, DOORWAY2_Y, 0.62], [1200, 470, 0.75]];
      for (let i = 0; i < sigils.length; i++) {
        const sx = sigils[i][0], sy = sigils[i][1], ss = sigils[i][2];
        this._addProp(mk.sigil, sx, sy, ss, { rot: dHash(i, 63, seedBase) * TAU, tint: null, solid: false });
        decoBlockers.push({ x: sx, y: sy, r: 40 * ss + 10 });
      }
      // Crypt tombs flanking the boss dais and pale crystal clusters.
      const tombs = [[330, 620, 0.85], [2060, 640, 0.85]];
      for (let i = 0; i < tombs.length; i++) {
        addDressing(mk.tomb, 'props/treasure-chest-open', 0.5, tombs[i][0], tombs[i][1], tombs[i][2], 0, 30, 48 * tombs[i][2]);
      }
      const crystals = [[330, 520, 0.85], [2070, 520, 0.85], [420, 1000, 0.85]];
      for (let i = 0; i < crystals.length; i++) {
        addDressing(mk.crystal, 'props/rocks-mossy-boulders', 0.62, crystals[i][0], crystals[i][1], crystals[i][2],
          dHash(i, 65, seedBase) * TAU, 26, 45 * crystals[i][2]);
      }
      scatterDecor(mk.pebbles, 14, 0.35, 0.6, 34, 31, seedBase + 300);
      scatterDecor(mk.moss, 8, 0.35, 0.65, 44, 37, seedBase + 400);
    } else {
      // ---- cave crystals, mossy patches, shallow puddles and pebbles.
      const crystals = [[330, 530, 0.85], [2070, 530, 0.85], [640, 470, 0.8]];
      for (let i = 0; i < crystals.length; i++) {
        addDressing(mk.crystal, 'props/rocks-mossy-boulders', 0.62, crystals[i][0], crystals[i][1], crystals[i][2],
          dHash(i, 67, seedBase) * TAU, 26, 45 * crystals[i][2]);
      }
      scatterDecor(mk.moss, 16, 0.4, 0.72, 44, 23, seedBase + 500);
      scatterDecor(mk.puddle, 6, 0.62, 0.95, 46, 27, seedBase + 600);
      scatterDecor(mk.pebbles, 16, 0.35, 0.6, 34, 33, seedBase + 700);
    }

    // Sorting list for the legacy 2D fallback drawing order.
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
    // 3D mode renders the GLB models in js/scene3d.js; this is the legacy 2D
    // fallback path, drawing the art-pack stand-in recorded in artKey.
    const artKey = p.artKey !== undefined ? p.artKey : p.key;
    if (!artKey) return;
    const draw = RS.Assets && RS.Assets.drawAsset ? RS.Assets.drawAsset : null;
    const shaded = RS.Assets && RS.Assets.drawShadedAsset ? RS.Assets.drawShadedAsset : null;
    const artScale = p.artScale !== undefined ? p.artScale : p.scale;
    const artRot = p.artRot !== undefined ? p.artRot : p.rot;
    if (p.tint && shaded) {
      shaded(ctx, artKey, p.tint.color, p.tint.alpha, p.x, p.y, artScale, { flip: p.flip, rot: artRot });
    } else if (draw) {
      draw(ctx, artKey, p.x, p.y, artScale, { flip: p.flip, rot: artRot });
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
  // Paint the dungeon chamber plan on a 400 px sheet (2.5x the 160-unit HUD
  // canvas) using logical-pixel sizing so walls, pillars, traps, fires and the
  // boss sigil read as a warm carved-stone floor plan at any display size.
  DungeonWorld.prototype._buildMinimap = function () {
    const SIZE = 400;
    const S = SIZE / Math.max(DW_W, DW_H);
    const drawW = DW_W * S;
    const drawH = DW_H * S;
    const X0 = (SIZE - drawW) / 2;
    const Y0 = (SIZE - drawH) / 2;
    const cv = document.createElement('canvas');
    cv.width = SIZE;
    cv.height = SIZE;
    const c = cv.getContext('2d');
    const kc = this.kc;
    // World units per logical minimap pixel (15 on the 2400-wide dungeon).
    const UPX = DW_W / 160;
    function px(n) { return n * UPX; }
    function shade(hex, t) {
      const h = parseInt(hex.slice(1), 16);
      const target = t >= 0 ? [255, 242, 200] : [14, 10, 4];
      const k = Math.abs(t);
      const hr = (h >> 16) & 255, hg = (h >> 8) & 255, hb = h & 255;
      return 'rgb(' + Math.round(hr + (target[0] - hr) * k) + ',' +
        Math.round(hg + (target[1] - hg) * k) + ',' +
        Math.round(hb + (target[2] - hb) * k) + ')';
    }

    // Carved-stone void behind the chamber, painted in sheet pixels so the
    // top/bottom bands of the square sheet read as a dark warm backstop.
    c.fillStyle = kc.rim || '#211d14';
    c.fillRect(0, 0, SIZE, SIZE);
    const voidG = c.createRadialGradient(SIZE / 2, SIZE / 2, SIZE * 0.2, SIZE / 2, SIZE / 2, SIZE * 0.72);
    voidG.addColorStop(0, '#2a2116');
    voidG.addColorStop(0.6, '#19130c');
    voidG.addColorStop(1, '#0d0905');
    c.fillStyle = voidG;
    c.fillRect(0, 0, SIZE, SIZE);

    c.setTransform(S, 0, 0, S, X0, Y0);

    // Warm rim glow around the chamber footprint in the void.
    const halo = c.createRadialGradient(DW_W / 2, DW_H / 2, px(34), DW_W / 2, DW_H / 2, px(112));
    halo.addColorStop(0, hexA(kc.accent || '#ffd166', 0.10));
    halo.addColorStop(0.72, hexA(kc.accent || '#ffd166', 0.05));
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    c.fillStyle = halo;
    c.fillRect(0, 0, DW_W, DW_H);

    // Chamber floor: kind-tinted flagstone with a sunlit centre wash, slab
    // checker and grout lines so it reads as carved stone slabs.
    c.save();
    c.beginPath();
    c.rect(FLOOR_X0, FLOOR_Y0, FLOOR_X1 - FLOOR_X0, FLOOR_Y1 - FLOOR_Y0);
    c.clip();
    const cxF = DW_W / 2, cyF = (FLOOR_Y0 + FLOOR_Y1) / 2;
    const fg = c.createRadialGradient(cxF, cyF, px(16), cxF, cyF, px(96));
    fg.addColorStop(0, shade(kc.minimapFloor, 0.17));
    fg.addColorStop(0.5, shade(kc.minimapFloor, 0.04));
    fg.addColorStop(1, shade(kc.minimapFloor, -0.26));
    c.fillStyle = fg;
    c.fillRect(FLOOR_X0, FLOOR_Y0, FLOOR_X1 - FLOOR_X0, FLOOR_Y1 - FLOOR_Y0);
    const cellW = px(3.7), cellH = px(3.1);
    const cols = Math.ceil((FLOOR_X1 - FLOOR_X0) / cellW), rowsN = Math.ceil((FLOOR_Y1 - FLOOR_Y0) / cellH);
    for (let r = 0; r < rowsN; r++) {
      for (let q = 0; q < cols; q++) {
        c.fillStyle = ((r + q) & 1) ? 'rgba(255, 240, 196, 0.06)' : 'rgba(20, 14, 6, 0.11)';
        c.fillRect(FLOOR_X0 + q * cellW + px(0.12), FLOOR_Y0 + r * cellH + px(0.12), cellW - px(0.24), cellH - px(0.24));
      }
    }
    c.strokeStyle = 'rgba(24, 16, 8, 0.26)';
    c.lineWidth = px(0.26);
    c.beginPath();
    for (let x = FLOOR_X0 + cellW; x < FLOOR_X1; x += cellW) { c.moveTo(x, FLOOR_Y0); c.lineTo(x, FLOOR_Y1); }
    for (let y = FLOOR_Y0 + cellH; y < FLOOR_Y1; y += cellH) { c.moveTo(FLOOR_X0, y); c.lineTo(FLOOR_X1, y); }
    c.stroke();
    c.restore();

    // Coursed stone walls: shadow, body, sunlit top, shaded base, dark outline
    // and block seams.
    function wallRect(x, y, w, h) {
      c.fillStyle = 'rgba(8, 5, 2, 0.52)';
      c.fillRect(x - px(0.25), y + px(0.32), w + px(0.5), h + px(0.38));
      c.fillStyle = '#cfc5ab';
      c.fillRect(x, y, w, h);
      c.fillStyle = 'rgba(255, 250, 232, 0.62)';
      c.fillRect(x, y, w, h * 0.42);
      c.fillStyle = 'rgba(30, 22, 10, 0.34)';
      c.fillRect(x, y + h * 0.6, w, h * 0.4);
      c.strokeStyle = 'rgba(36, 26, 12, 0.86)';
      c.lineWidth = px(0.3);
      c.strokeRect(x, y, w, h);
      const seg = px(4.4);
      c.strokeStyle = 'rgba(90, 74, 50, 0.42)';
      c.lineWidth = px(0.2);
      c.beginPath();
      for (let sx = x + seg; sx < x + w - px(0.4); sx += seg) {
        c.moveTo(sx, y + px(0.34));
        c.lineTo(sx, y + h - px(0.34));
      }
      c.stroke();
    }
    function pillarDot(x, y, r, fill) {
      c.fillStyle = 'rgba(8, 5, 2, 0.46)';
      c.beginPath(); c.arc(x + px(0.16), y + px(0.22), r, 0, TAU); c.fill();
      c.fillStyle = fill;
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255, 250, 232, 0.62)';
      c.beginPath(); c.arc(x - r * 0.3, y - r * 0.32, r * 0.48, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(30, 22, 10, 0.82)';
      c.lineWidth = px(0.36);
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
    }

    // North wall.
    wallRect(FLOOR_X0, FLOOR_Y0 - 14, FLOOR_X1 - FLOOR_X0, 44);
    pillarDot(FLOOR_X0 + 10, FLOOR_Y0 - 6, px(1.35), '#e9dec0');
    pillarDot(FLOOR_X1 - 10, FLOOR_Y0 - 6, px(1.35), '#e9dec0');
    // Dividing walls with doorway gaps (1000..1400).
    const divs = [DOORWAY1_Y, DOORWAY2_Y];
    for (let d = 0; d < divs.length; d++) {
      const dy = divs[d];
      wallRect(FLOOR_X0, dy - 14, 1000 - FLOOR_X0, 44);
      wallRect(1400, dy - 14, FLOOR_X1 - 1400, 44);
      pillarDot(FLOOR_X0 + 10, dy - 4, px(1.25), '#e9dec0');
      pillarDot(FLOOR_X1 - 10, dy - 4, px(1.25), '#e9dec0');
      pillarDot(1000, dy, px(1.3), '#f4e8ca');
      pillarDot(1400, dy, px(1.3), '#f4e8ca');
      // warm doorway glow between the posts
      const dg = c.createLinearGradient(DOORWAY_X - 90, dy, DOORWAY_X + 90, dy);
      dg.addColorStop(0, hexA(kc.accent, 0));
      dg.addColorStop(0.5, hexA(kc.accent, 0.42));
      dg.addColorStop(1, hexA(kc.accent, 0));
      c.fillStyle = dg;
      c.fillRect(DOORWAY_X - 100, dy - px(1.0), 200, px(2.0));
    }
    // South parapet flanking the exit gap (1040..1360).
    wallRect(FLOOR_X0, FLOOR_Y1 - 26, EXIT_GAP_X0 - FLOOR_X0, 44);
    wallRect(EXIT_GAP_X1, FLOOR_Y1 - 26, FLOOR_X1 - EXIT_GAP_X1, 44);
    pillarDot(FLOOR_X0 + 10, FLOOR_Y1 - 14, px(1.35), '#e9dec0');
    pillarDot(FLOOR_X1 - 10, FLOOR_Y1 - 14, px(1.35), '#e9dec0');
    pillarDot(EXIT_GAP_X0, FLOOR_Y1 - 12, px(1.3), '#f4e8ca');
    pillarDot(EXIT_GAP_X1, FLOOR_Y1 - 12, px(1.3), '#f4e8ca');
    // Exit threshold: a glowing amber slab across the gap in the parapet.
    const gapW = EXIT_GAP_X1 - EXIT_GAP_X0;
    const th = c.createLinearGradient(EXIT_GAP_X0, 0, EXIT_GAP_X1, 0);
    th.addColorStop(0, 'rgba(255, 209, 102, 0.16)');
    th.addColorStop(0.5, 'rgba(255, 233, 168, 0.78)');
    th.addColorStop(1, 'rgba(255, 209, 102, 0.16)');
    c.fillStyle = th;
    c.fillRect(EXIT_GAP_X0, FLOOR_Y1 - 26, gapW, 44);
    c.strokeStyle = 'rgba(120, 80, 24, 0.7)';
    c.lineWidth = px(0.4);
    c.strokeRect(EXIT_GAP_X0, FLOOR_Y1 - 26, gapW, 44);

    // Side colonnade pillars.
    const pillarYs = [480, 650, 900, 1070, 1300, 1550];
    for (let i = 0; i < pillarYs.length; i++) {
      const py = pillarYs[i];
      pillarDot(225, py, px(1.5), '#d6ccb0');
      pillarDot(DW_W - 225, py, px(1.5), '#d6ccb0');
    }
    // Doorway posts and exit posts.
    for (let d = 0; d < divs.length; d++) {
      pillarDot(DOORWAY_X - 120, divs[d], px(1.4), '#f6ead0');
      pillarDot(DOORWAY_X + 120, divs[d], px(1.4), '#f6ead0');
    }
    pillarDot(EXIT_X - 160, FLOOR_Y1 - 30, px(1.4), '#f6ead0');
    pillarDot(EXIT_X + 160, FLOOR_Y1 - 30, px(1.4), '#f6ead0');

    // Trap plates: warm amber rim, dark recessed disc, glowing core and halo.
    for (let i = 0; i < this.traps.length; i++) {
      const tr = this.traps[i];
      const rr = tr.r * 0.9;
      const halo = c.createRadialGradient(tr.x, tr.y, rr * 0.6, tr.x, tr.y, rr * 2.1);
      halo.addColorStop(0, hexA(tr.color, 0.46));
      halo.addColorStop(1, hexA(tr.color, 0));
      c.fillStyle = halo;
      c.beginPath(); c.arc(tr.x, tr.y, rr * 2.1, 0, TAU); c.fill();
      c.fillStyle = 'rgba(52, 30, 14, 0.92)';
      c.beginPath(); c.arc(tr.x, tr.y, rr, 0, TAU); c.fill();
      c.strokeStyle = hexA(tr.color, 0.95);
      c.lineWidth = px(0.62);
      c.beginPath(); c.arc(tr.x, tr.y, rr * 0.8, 0, TAU); c.stroke();
      c.strokeStyle = 'rgba(255, 240, 200, 0.5)';
      c.lineWidth = px(0.26);
      c.beginPath(); c.arc(tr.x, tr.y, rr * 0.6, 0, TAU); c.stroke();
      c.fillStyle = hexA(tr.color, 0.95);
      c.beginPath(); c.arc(tr.x, tr.y, rr * 0.34, 0, TAU); c.fill();
      c.fillStyle = '#fff4d0';
      c.beginPath(); c.arc(tr.x, tr.y, rr * 0.14, 0, TAU); c.fill();
    }

    // Boss chamber sigil ring in the sanctum: glowing golden rune star.
    const sigX = 1200, sigY = 590, sigR = 152;
    const sg = c.createRadialGradient(sigX, sigY, sigR * 0.4, sigX, sigY, sigR * 2.6);
    sg.addColorStop(0, 'rgba(255, 214, 110, 0.42)');
    sg.addColorStop(0.55, 'rgba(255, 200, 90, 0.14)');
    sg.addColorStop(1, 'rgba(255, 200, 90, 0)');
    c.fillStyle = sg;
    c.beginPath(); c.arc(sigX, sigY, sigR * 2.6, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(60, 38, 10, 0.8)';
    c.lineWidth = px(1.0);
    c.beginPath(); c.arc(sigX, sigY, sigR, 0, TAU); c.stroke();
    c.strokeStyle = '#ffd166';
    c.lineWidth = px(0.72);
    c.beginPath(); c.arc(sigX, sigY, sigR, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(255, 246, 214, 0.62)';
    c.lineWidth = px(0.34);
    c.beginPath(); c.arc(sigX, sigY, sigR * 0.76, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(255, 233, 168, 0.85)';
    c.lineWidth = px(0.42);
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3;
      c.beginPath();
      c.moveTo(sigX + Math.cos(a) * sigR * 0.36, sigY + Math.sin(a) * sigR * 0.36);
      c.lineTo(sigX + Math.cos(a) * sigR * 0.82, sigY + Math.sin(a) * sigR * 0.82);
      c.stroke();
    }
    c.fillStyle = '#fff2c4';
    c.beginPath(); c.arc(sigX, sigY, sigR * 0.4, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(70, 40, 8, 0.8)';
    c.lineWidth = px(0.3);
    c.beginPath(); c.arc(sigX, sigY, sigR * 0.4, 0, TAU); c.stroke();

    // Fires: campfire (big warm orange pool) and braziers (small gold).
    for (let i = 0; i < this.fireProps.length; i++) {
      const f = this.fireProps[i];
      const camp = f.fireType === 'campfire';
      const rr = camp ? 82 : 46;
      const gr = rr * 2.2;
      const fgl = c.createRadialGradient(f.x, f.y, rr * 0.5, f.x, f.y, gr);
      fgl.addColorStop(0, camp ? 'rgba(255, 176, 86, 0.5)' : 'rgba(255, 214, 130, 0.44)');
      fgl.addColorStop(1, camp ? 'rgba(255, 140, 50, 0)' : 'rgba(255, 190, 90, 0)');
      c.fillStyle = fgl;
      c.beginPath(); c.arc(f.x, f.y, gr, 0, TAU); c.fill();
      c.fillStyle = camp ? '#f08a30' : '#e9b858';
      c.beginPath(); c.arc(f.x, f.y, rr, 0, TAU); c.fill();
      c.fillStyle = camp ? '#ff9d44' : '#ffd27a';
      c.beginPath(); c.arc(f.x, f.y, rr * 0.78, 0, TAU); c.fill();
      c.fillStyle = '#fff3c4';
      c.beginPath(); c.arc(f.x, f.y, rr * 0.4, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(70, 36, 8, 0.62)';
      c.lineWidth = px(0.36);
      c.beginPath(); c.arc(f.x, f.y, rr, 0, TAU); c.stroke();
    }

    // Chamber rim: dark trench with a pale bevel highlight just inside.
    c.strokeStyle = 'rgba(16, 11, 6, 0.7)';
    c.lineWidth = px(1.5);
    c.strokeRect(FLOOR_X0 - px(0.6), FLOOR_Y0 - px(0.6), FLOOR_X1 - FLOOR_X0 + px(1.2), FLOOR_Y1 - FLOOR_Y0 + px(1.2));
    c.strokeStyle = 'rgba(255, 232, 180, 0.34)';
    c.lineWidth = px(0.42);
    c.strokeRect(FLOOR_X0 - px(0.2), FLOOR_Y0 - px(0.2), FLOOR_X1 - FLOOR_X0 + px(0.4), FLOOR_Y1 - FLOOR_Y0 + px(0.4));

    // Sheet-space finish: seeded grain, warm candlelight wash, soft vignette
    // and a beveled frame around the chamber sheet.
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    const tile = document.createElement('canvas');
    tile.width = 256; tile.height = 256;
    const tc = tile.getContext('2d');
    let gseed = ((this.seed || 1) ^ 0x9e3779b9) >>> 0;
    function grnd() { gseed = (gseed * 1664525 + 1013904223) >>> 0; return gseed / 4294967296; }
    for (let i = 0; i < 12; i++) {
      const x = grnd() * 256, y = grnd() * 256, r = 16 + grnd() * 40;
      tc.fillStyle = grnd() < 0.5 ? 'rgba(255,240,190,0.03)' : 'rgba(18,12,4,0.05)';
      tc.beginPath(); tc.arc(x, y, r, 0, TAU); tc.fill();
    }
    for (let i = 0; i < 300; i++) {
      const x = grnd() * 256, y = grnd() * 256, r = 0.5 + grnd() * 2.0;
      tc.fillStyle = grnd() < 0.5 ? 'rgba(255,244,200,' + (0.02 + grnd() * 0.05).toFixed(3) + ')' : 'rgba(16,10,4,' + (0.02 + grnd() * 0.06).toFixed(3) + ')';
      tc.beginPath(); tc.arc(x, y, r, 0, TAU); tc.fill();
    }
    const grain = c.createPattern(tile, 'repeat');
    if (grain) {
      c.globalAlpha = 0.9;
      c.fillStyle = grain;
      c.fillRect(0, 0, SIZE, SIZE);
      c.globalAlpha = 1;
    }
    const sun = c.createRadialGradient(SIZE * 0.46, SIZE * 0.4, 0, SIZE * 0.46, SIZE * 0.4, SIZE * 0.72);
    sun.addColorStop(0, 'rgba(255, 238, 190, 0.11)');
    sun.addColorStop(0.55, 'rgba(255, 238, 190, 0.03)');
    sun.addColorStop(1, 'rgba(255, 238, 190, 0)');
    c.fillStyle = sun;
    c.fillRect(0, 0, SIZE, SIZE);
    const vig = c.createRadialGradient(SIZE / 2, SIZE / 2, SIZE * 0.4, SIZE / 2, SIZE / 2, SIZE * 0.76);
    vig.addColorStop(0, 'rgba(8, 5, 2, 0)');
    vig.addColorStop(0.75, 'rgba(8, 5, 2, 0.12)');
    vig.addColorStop(1, 'rgba(8, 5, 2, 0.38)');
    c.fillStyle = vig;
    c.fillRect(0, 0, SIZE, SIZE);
    const fr = Math.max(2, SIZE * 0.008);
    c.strokeStyle = 'rgba(255, 222, 150, 0.5)';
    c.lineWidth = Math.max(1, fr * 0.45);
    c.strokeRect(X0 + fr * 0.5, Y0 + fr * 0.5, drawW - fr, drawH - fr);
    c.strokeStyle = 'rgba(20, 12, 4, 0.8)';
    c.lineWidth = Math.max(1, fr * 0.4);
    c.strokeRect(X0 - fr * 0.4, Y0 - fr * 0.4, drawW + fr * 0.8, drawH + fr * 0.8);
    c.restore();

    this.minimap = cv;
    this.minimapS = 160 / Math.max(DW_W, DW_H);
    this.minimapX0 = X0 * (160 / SIZE);
    this.minimapY0 = Y0 * (160 / SIZE);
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
  function drawStairsArt(ctx, con, time) {
    const down = con && con.portalKind === 'stairs_down';
    const col = (con && con.glow) || (down ? '#ff9a5c' : '#9cc7ff');
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.8);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(0, -12, 4, 0, -12, 62);
    g.addColorStop(0, hexA(col, 0.42 + 0.18 * pulse));
    g.addColorStop(1, hexA(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, -12, 62, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = '#201b16';
    ctx.strokeStyle = hexA(col, 0.85);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.rect(-34, -44, 68, 52);
    ctx.fill();
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const y = -36 + i * 11;
      ctx.fillStyle = down ? 'rgba(255,170,110,' + (0.28 + i * 0.14) + ')' : 'rgba(160,205,255,' + (0.72 - i * 0.14) + ')';
      ctx.fillRect(-26, y, 52, 6);
    }
    ctx.restore();
  }

  function drawHiddenExitArt(ctx, con, time) {
    const sealed = !!(con && con.sealed);
    const col = sealed ? '#667770' : ((con && con.glow) || '#6dffb3');
    const pulse = 0.5 + 0.5 * Math.sin(time * (sealed ? 1.2 : 3.4));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(0, -24, 4, 0, -24, sealed ? 42 : 70);
    g.addColorStop(0, hexA(col, (sealed ? 0.18 : 0.48) + 0.2 * pulse));
    g.addColorStop(1, hexA(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, -24, sealed ? 42 : 70, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = hexA(col, sealed ? 0.5 : 0.92);
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, -34, 34, Math.PI, 0);
    ctx.lineTo(34, 4);
    ctx.lineTo(-34, 4);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // 34adv #17 — Rootbound secret vault: a genuine one-floor interior world
  // behind the rune mechanism's Root Door. Not part of RS.DUNGEONS and never
  // offered as a raid destination; only RS.Dungeons.createSecretWorld builds
  // it, and only from a live Rootbound floor world.
  const SECRET_VAULT_DEF = {
    id: 'verdant_secret_vault', name: 'Rootbound Secret Vault', short: 'Secret Vault',
    kind: 'cave', floors: 1, difficulty: 'mid', glow: '#b78cff', secretVault: true,
    // 34adv #18: the optional risk lane's guardian. The native camp spawner
    // (combat.js) builds `<id>_gallery` from this roster; wiping it unseals
    // the branch cache at the lane's end. No boss, no extra spawn path.
    galleryRoster: [{ type: 'goblin', count: 3 }, { type: 'raider', count: 2 }],
  };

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
    drawStairsArt,
    drawHiddenExitArt,
    createWorld: function (def, overworld, seed, floorIndex) {
      if (!def) return null;
      return new DungeonWorld(def, overworld, seed, floorIndex);
    },
    // 34adv #17: the rune mechanism reveals a true secret entrance. The vault
    // is a real DungeonWorld sharing the parent's region object (native region
    // authority), reachable only through the opened Root Door; its only exit
    // is the secret_return portal buildDungeonLoot places for secretVault defs.
    createSecretWorld: function (world, seed) {
      if (!world || !world.region) return null;
      const w = new DungeonWorld(SECRET_VAULT_DEF, world, ((seed >>> 0) ^ 0x51ec0de) >>> 0 || 7, 1);
      // The vault's way out is the Root Door, not the south Exit Gate arch.
      w.landmarkFx = (w.landmarkFx || []).filter(function (f) { return f.type !== 'exit'; });
      return w;
    },
    worldClass: DungeonWorld,
  };
})();

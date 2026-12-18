// Raidscape — static data tables. Tweak numbers here; systems read from these.
(function () {
  const RS = window.RS = window.RS || {};

  RS.CFG = {
    tile: 64,
    cols: 50,
    rows: 38,
    worldW: 50 * 64,   // 3200
    worldH: 38 * 64,   // 2432
    raidDuration: 600, // 10 minutes
    extractTime: 3.0,  // seconds standing in a zone
    extractDecay: 2.4, // progress lost per second outside
    metersPerPx: 1 / 16,
    player: {
      radius: 15,
      speed: 252,     // px/s
      accel: 2500,    // px/s^2
      friction: 2900,
    },
    // `viewHeight` is the world area (px) visible vertically, so the camera
    // zooms out on short landscape phone screens and the wizard reads about
    // 1/7 of the viewport height (matching the mockup's wide framing).
    camera: { follow: 7.0, lookAhead: 44, viewHeight: 1050 },
  };

  RS.TILE = {
    ASPHALT: 0,
    CONCRETE: 1,
    RUBBLE: 2,
    WALL: 3,
    GRATE: 4,
  };

  // Extraction wards. Coordinates are world pixels (centre of the ward).
  RS.ZONES = [
    { id: 'north', code: 'A', name: 'Moon Gate',     x: 1600, y: 168,  radius: 84 },
    { id: 'east',  code: 'B', name: 'Vesper Shrine', x: 3056, y: 1280, radius: 84 },
    { id: 'south', code: 'C', name: 'Ashen Gate',    x: 896,  y: 2272, radius: 84 },
  ];

  RS.SPAWN = { x: 1632, y: 1600 };

  // Openings cut into the perimeter wall so extraction gates read as exits.
  RS.BORDER_OPENINGS = [
    { side: 'top',    from: 23, to: 26 },
    { side: 'right',  from: 18, to: 21 },
    { side: 'bottom', from: 12, to: 15 },
  ];

  // Ruined yards of the Hollow Crypt. Rectangles in tile coordinates (inclusive).
  // Each yard is a compact landmark: a flagstone pad with a broken back facade
  // of wall fragments and two gate pillars; the front (south edge) is open so
  // chests sit in the yard and players can kite freely through the wall gaps.
  // Yards sit around the isle with wide open lanes between them and the drop
  // point clearing kept clear.
  RS.BUILDINGS = [
    { name: 'THE OSSUARY', x0: 4, y0: 5, x1: 12, y1: 10, floor: RS.TILE.CONCRETE, doors: [] },
    { name: 'EMBER FORGE', x0: 33, y0: 5, x1: 41, y1: 10, floor: RS.TILE.GRATE, doors: [] },
    { name: "WARDEN'S HALL", x0: 5, y0: 16, x1: 13, y1: 21, floor: RS.TILE.CONCRETE, doors: [] },
    { name: 'RELIQUARY', x0: 4, y0: 25, x1: 12, y1: 30, floor: RS.TILE.CONCRETE, doors: [] },
    { name: 'RUINED CATHEDRAL', x0: 35, y0: 25, x1: 43, y1: 30, floor: RS.TILE.CONCRETE, doors: [] },
  ];

  // Hand-placed interior cover: [type, x, y, vertical]
  RS.INTERIOR_PROPS = [
    // Ossuary
    ['container', 520, 480, false],
    ['container', 920, 700, true],
    ['crate', 480, 720, false],
    ['barrel', 660, 470, false],
    ['crate', 940, 460, false],
    ['barrel', 600, 760, false],
    // Ember Forge
    ['tank', 2320, 430, false],
    ['tank', 2790, 470, false],
    ['pipe', 2600, 770, false],
    ['crate', 2250, 760, false],
    ['barrel', 2800, 760, false],
    ['crate', 2760, 660, false],
    // Warden's Hall
    ['crate', 1460, 1090, false],
    ['crate', 1800, 1090, false],
    ['barrel', 1460, 1340, false],
    ['barrel', 1800, 1340, false],
    ['barrel', 1560, 1060, false],
    // Reliquary
    ['container', 520, 1780, true],
    ['container', 880, 2000, true],
    ['crate', 880, 1690, false],
    ['barrel', 480, 2010, false],
    ['crate', 650, 2010, false],
    ['barrel', 700, 1720, false],
    // Ruined Cathedral
    ['wreck', 2580, 1930, false],
    ['crate', 2780, 1730, false],
    ['barrel', 2320, 2100, false],
    ['crate', 2780, 2100, false],
    ['barrel', 2320, 1740, false],
    ['crate', 2350, 1900, false],
  ];

  RS.CONTAINER_COLORS = ['#3a4a6a', '#7a4a2a', '#4a3a6a', '#8a5a2a', '#5a5a3a', '#4a5562'];

  // ------------------------------------------------------------ combat data
  RS.CFG.combat = {
    playerMaxHp: 100,
    hitInvuln: 0.14,     // brief grace window so a burst can't delete the player
    playerHitRadius: 13,
    spawnMinDist: 430,   // enemies never spawn right on top of the drop point
    maxProjectiles: 160,
  };

  // Weapon definitions live with the rest of the item data in js/items.js.

  // Unlockable magic abilities. Unlocked by raising Magic skill; used with
  // number keys 1-4 on desktop and the ability pad on touch.
  RS.ABILITIES = [
    {
      id: 'blink', name: 'Arcane Step', key: '1', unlockLevel: 3, cooldown: 6, mana: 20,
      icon: 'ability_blink',
      desc: 'Blink a short distance toward your aim.',
    },
    {
      id: 'frost_nova', name: 'Frost Nova', key: '2', unlockLevel: 10, cooldown: 8, mana: 30,
      icon: 'ability_frost_nova',
      desc: 'Burst of frost around you that damages and slows nearby foes.',
    },
    {
      id: 'meteor', name: 'Meteor', key: '3', unlockLevel: 20, cooldown: 10, mana: 40,
      icon: 'ability_meteor',
      desc: 'Call a fireball down on your aim point after a short fall.',
    },
    {
      id: 'chain_lightning', name: 'Chain Lightning', key: '4', unlockLevel: 30, cooldown: 12, mana: 50,
      icon: 'ability_chain_lightning',
      desc: 'A lightning bolt that leaps between up to four nearby enemies.',
    },
  ];

  RS.ENEMY_TYPES = {
    skeleton: {
      name: 'Crypt Skeleton', kind: 'skeleton',
      hp: 44, r: 14, speed: 205, accel: 1200, turn: 9,
      sight: 440, fov: 2.4, closeSense: 80, loseTime: 3.2,
      alertRadius: 520, knockResist: 0.55, lootTier: 1,
      attack: {
        kind: 'ranged', range: 320, keepMin: 110, keepMax: 200,
        damage: 5, cooldown: 1.1, burst: 2, burstGap: 0.12, accuracy: 0.8,
        boltSpeed: 760, spread: 0.1, boltR: 3.2, glow: '#e8dcc0',
      },
    },
    zombie: {
      name: 'Hollow Zombie', kind: 'zombie',
      hp: 52, r: 15, speed: 130, accel: 700, turn: 4.5,
      sight: 340, fov: 2.4, closeSense: 96, loseTime: 4.2,
      alertRadius: 440, knockResist: 0.3, lootTier: 1,
      attack: {
        kind: 'melee', range: 78, reach: 64, windup: 0.34, cooldown: 1.4,
        damage: 11, lunge: 16, accuracy: 0.72,
      },
    },
    goblin: {
      name: 'Crypt Goblin', kind: 'goblin',
      hp: 26, r: 12, speed: 215, accel: 1600, turn: 10,
      sight: 380, fov: 2.6, closeSense: 70, loseTime: 2.8,
      alertRadius: 480, knockResist: 0.8, lootTier: 1,
      attack: {
        kind: 'melee', range: 72, reach: 60, windup: 0.2, cooldown: 0.85,
        damage: 6, lunge: 24, accuracy: 0.8,
      },
    },
    spider: {
      name: 'Giant Spider', kind: 'spider',
      hp: 30, r: 13, speed: 245, accel: 2000, turn: 11,
      sight: 340, fov: 2.8, closeSense: 78, loseTime: 2.5,
      alertRadius: 440, knockResist: 0.75, lootTier: 1,
      attack: {
        kind: 'melee', range: 72, reach: 58, windup: 0.12, cooldown: 0.55,
        damage: 4, lunge: 30, accuracy: 0.85,
      },
    },
    raider: {
      name: 'Hostile Scavenger', kind: 'raider',
      hp: 70, r: 15, speed: 192, accel: 1400, turn: 9,
      sight: 480, fov: 2.5, closeSense: 92, loseTime: 3.4,
      alertRadius: 520, knockResist: 0.6, lootTier: 2,
      attack: {
        kind: 'melee', range: 92, reach: 70, windup: 0.28, cooldown: 1.15,
        damage: 13, lunge: 18, accuracy: 0.84,
      },
    },
    wraith: {
      name: 'Hollow Wraith', kind: 'wraith',
      hp: 34, r: 13, speed: 198, accel: 1150, turn: 8,
      sight: 430, fov: 2.5, closeSense: 82, loseTime: 3.0,
      alertRadius: 520, knockResist: 0.7, lootTier: 1,
      attack: {
        kind: 'ranged', range: 380, keepMin: 150, keepMax: 250,
        damage: 6, cooldown: 1.25, burst: 2, burstGap: 0.11, accuracy: 0.82,
        boltSpeed: 690, spread: 0.085, boltR: 4, glow: '#a98cff',
      },
    },
    cultist: {
      name: 'Ash Cultist', kind: 'cultist',
      hp: 58, r: 14, speed: 198, accel: 1500, turn: 9,
      sight: 480, fov: 2.1, closeSense: 70, loseTime: 3.6,
      alertRadius: 560, knockResist: 0.5, lootTier: 2,
      attack: {
        kind: 'ranged', range: 430, keepMin: 190, keepMax: 340,
        damage: 8, cooldown: 1.5, burst: 3, burstGap: 0.13, accuracy: 0.85,
        boltSpeed: 780, spread: 0.075, boltR: 3.5, glow: '#ff6b8e',
      },
    },
    golem: {
      name: 'Stone Golem', kind: 'golem',
      hp: 150, r: 23, speed: 58, accel: 420, turn: 3.2,
      sight: 470, fov: 2.2, closeSense: 110, loseTime: 4.5,
      alertRadius: 620, knockResist: 0.12, lootTier: 3,
      attack: {
        kind: 'heavy', range: 330, windup: 1.15, telegraphLock: 0.62,
        radius: 104, damage: 34, cooldown: 2.6,
      },
    },
    lich: {
      name: 'Lich of the Hollow', kind: 'lich', elite: true, boss: true,
      hp: 320, r: 27, speed: 92, accel: 600, turn: 5,
      sight: 540, fov: 2.4, closeSense: 120, loseTime: 5.0,
      alertRadius: 680, knockResist: 0.25, lootTier: 4,
      attack: {
        kind: 'heavy', range: 360, windup: 1.0, telegraphLock: 0.55,
        radius: 128, damage: 40, cooldown: 3.4,
        secondary: {
          kind: 'ranged', range: 520, damage: 11, cooldown: 2.2,
          burst: 3, burstGap: 0.14, boltSpeed: 720, spread: 0.09, boltR: 4,
          glow: '#b48cff', accuracy: 0.9,
        },
      },
    },
  };

  // Elite / champion promotion used when spawning packs. Elites get a gold name
  // plate; champions carry a rolled affix that tints their name and boosts loot.
  RS.RANK_INFO = {
    normal:    { label: '',         color: '#f1e7cf', hpMul: 1.0, dmgMul: 1.0, scale: 1.00, tierBonus: 0 },
    elite:     { label: 'Elite',    color: '#ffd166', hpMul: 1.7, dmgMul: 1.30, scale: 1.14, tierBonus: 1 },
    champion:  { label: 'Champion', color: '#ffd166', hpMul: 2.5, dmgMul: 1.50, scale: 1.28, tierBonus: 1 },
    boss:      { label: 'Mini-boss', color: '#ffcf40', hpMul: 1.0, dmgMul: 1.0, scale: 1.00, tierBonus: 0 },
  };

  RS.CHAMPION_AFFIXES = [
    { id: 'flame',   title: 'Flamebound',  color: '#ff8a4c', rarity: 'rare',      hpMul: 1.10, dmgMul: 1.12 },
    { id: 'frost',   title: 'Frostborn',   color: '#8fe4ff', rarity: 'rare',      hpMul: 1.10, dmgMul: 1.10 },
    { id: 'venom',   title: 'Venomous',    color: '#8fe4b0', rarity: 'uncommon',  hpMul: 1.05, dmgMul: 1.10 },
    { id: 'storm',   title: 'Stormbound',  color: '#ffe66a', rarity: 'epic',      hpMul: 1.12, dmgMul: 1.15 },
    { id: 'gilded',  title: 'Gilded',      color: '#ffd166', rarity: 'legendary', hpMul: 1.18, dmgMul: 1.15 },
  ];

  // Hand-placed pack camps scattered across the isle in open ground. Packs
  // rotate through these so raids vary while every pack is clustered in a
  // clear camp beside a ruin yard or lane, never jammed against walls.
  RS.PACK_CAMPS = [
    { x: 520,  y: 900  },
    { x: 1300, y: 300  },
    { x: 2650, y: 240  },
    { x: 900,  y: 600  },
    { x: 2700, y: 1700 },
    { x: 1200, y: 2000 },
    { x: 2008, y: 508  },
    { x: 2300, y: 1890 },
    { x: 1250, y: 1000 },
  ];

  // Raid population. Count = how many of each type patrol the crypt; packs
  // spawn clustered together so encounters feel like Diablo monster groups.
  RS.ENEMY_POPULATION = [
    { type: 'skeleton', count: 5 },
    { type: 'goblin',   count: 4 },
    { type: 'zombie',   count: 4 },
    { type: 'spider',   count: 2 },
    { type: 'raider',   count: 1 },
    { type: 'wraith',   count: 1 },
    { type: 'cultist',  count: 1 },
    { type: 'golem',    count: 1 },
    { type: 'lich',     count: 1 },
  ];
})();

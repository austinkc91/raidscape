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
    camera: { follow: 7.0, lookAhead: 44 },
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

  // Ruined halls of the Hollow Crypt. Rectangles in tile coordinates (inclusive).
  RS.BUILDINGS = [
    {
      name: 'THE OSSUARY', x0: 5, y0: 5, x1: 16, y1: 13, floor: RS.TILE.CONCRETE,
      doors: [[10, 13], [11, 13], [16, 8], [16, 9]],
    },
    {
      name: 'EMBER FORGE', x0: 33, y0: 4, x1: 45, y1: 13, floor: RS.TILE.GRATE,
      doors: [[33, 8], [33, 9], [38, 13], [39, 13]],
    },
    {
      name: "WARDEN'S HALL", x0: 21, y0: 15, x1: 29, y1: 22, floor: RS.TILE.CONCRETE,
      doors: [[24, 15], [25, 15], [24, 22], [25, 22], [21, 18], [21, 19], [29, 18], [29, 19]],
    },
    {
      name: 'RELIQUARY', x0: 5, y0: 24, x1: 16, y1: 33, floor: RS.TILE.CONCRETE,
      doors: [[16, 28], [16, 29], [10, 24], [11, 24]],
    },
    {
      name: 'RUINED CATHEDRAL', x0: 34, y0: 25, x1: 45, y1: 34, floor: RS.TILE.CONCRETE,
      doors: [[34, 29], [34, 30], [39, 25], [40, 25]],
    },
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
        damage: 5, cooldown: 1.1, burst: 2, burstGap: 0.12,
        boltSpeed: 760, spread: 0.1, boltR: 3.2, glow: '#e8dcc0',
      },
    },
    wraith: {
      name: 'Hollow Wraith', kind: 'wraith',
      hp: 34, r: 13, speed: 198, accel: 1150, turn: 8,
      sight: 430, fov: 2.5, closeSense: 82, loseTime: 3.0,
      alertRadius: 520, knockResist: 0.7, lootTier: 1,
      attack: {
        kind: 'ranged', range: 380, keepMin: 150, keepMax: 250,
        damage: 6, cooldown: 1.25, burst: 2, burstGap: 0.11,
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
        damage: 8, cooldown: 1.5, burst: 3, burstGap: 0.13,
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
      name: 'Lich of the Hollow', kind: 'lich', elite: true,
      hp: 320, r: 27, speed: 92, accel: 600, turn: 5,
      sight: 540, fov: 2.4, closeSense: 120, loseTime: 5.0,
      alertRadius: 680, knockResist: 0.25, lootTier: 4,
      attack: {
        kind: 'heavy', range: 360, windup: 1.0, telegraphLock: 0.55,
        radius: 128, damage: 40, cooldown: 3.4,
        secondary: {
          kind: 'ranged', range: 520, damage: 11, cooldown: 2.2,
          burst: 3, burstGap: 0.14, boltSpeed: 720, spread: 0.09, boltR: 4,
          glow: '#b48cff',
        },
      },
    },
  };

  // Raid population. Count = how many of each type patrol the crypt.
  RS.ENEMY_POPULATION = [
    { type: 'skeleton', count: 3 },
    { type: 'wraith',   count: 3 },
    { type: 'cultist',  count: 2 },
    { type: 'golem',    count: 2 },
    { type: 'lich',     count: 1 },
  ];
})();

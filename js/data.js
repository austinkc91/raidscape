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

  // Extraction zones. Coordinates are world pixels (centre of the pad).
  RS.ZONES = [
    { id: 'north', code: 'A', name: 'North Gate', x: 1600, y: 168, radius: 84 },
    { id: 'east',  code: 'B', name: 'East Quay',  x: 3056, y: 1280, radius: 84 },
    { id: 'south', code: 'C', name: 'South Gate', x: 896,  y: 2272, radius: 84 },
  ];

  RS.SPAWN = { x: 1632, y: 1600 };

  // Openings cut into the perimeter wall so extraction gates read as exits.
  RS.BORDER_OPENINGS = [
    { side: 'top',    from: 23, to: 26 },
    { side: 'right',  from: 18, to: 21 },
    { side: 'bottom', from: 12, to: 15 },
  ];

  // Structures are rectangles in tile coordinates (inclusive). Perimeter becomes
  // wall tiles except at door tiles; interior gets the building's floor.
  RS.BUILDINGS = [
    {
      name: 'WAREHOUSE 04', x0: 5, y0: 5, x1: 16, y1: 13, floor: RS.TILE.CONCRETE,
      doors: [[10, 13], [11, 13], [16, 8], [16, 9]],
    },
    {
      name: 'FOUNDRY', x0: 33, y0: 4, x1: 45, y1: 13, floor: RS.TILE.GRATE,
      doors: [[33, 8], [33, 9], [38, 13], [39, 13]],
    },
    {
      name: 'OPS // CONTROL', x0: 21, y0: 15, x1: 29, y1: 22, floor: RS.TILE.CONCRETE,
      doors: [[24, 15], [25, 15], [24, 22], [25, 22], [21, 18], [21, 19], [29, 18], [29, 19]],
    },
    {
      name: 'DEPOT 02', x0: 5, y0: 24, x1: 16, y1: 33, floor: RS.TILE.CONCRETE,
      doors: [[16, 28], [16, 29], [10, 24], [11, 24]],
    },
    {
      name: 'MOTOR POOL', x0: 34, y0: 25, x1: 45, y1: 34, floor: RS.TILE.CONCRETE,
      doors: [[34, 29], [34, 30], [39, 25], [40, 25]],
    },
  ];

  // Hand-placed interior cover: [type, x, y, vertical]
  RS.INTERIOR_PROPS = [
    // Warehouse
    ['container', 520, 480, false],
    ['container', 920, 700, true],
    ['crate', 480, 720, false],
    ['barrel', 660, 470, false],
    ['crate', 940, 460, false],
    ['barrel', 600, 760, false],
    // Foundry
    ['tank', 2320, 430, false],
    ['tank', 2790, 470, false],
    ['pipe', 2600, 770, false],
    ['crate', 2250, 760, false],
    ['barrel', 2800, 760, false],
    ['crate', 2760, 660, false],
    // Ops
    ['crate', 1460, 1090, false],
    ['crate', 1800, 1090, false],
    ['barrel', 1460, 1340, false],
    ['barrel', 1800, 1340, false],
    ['barrel', 1560, 1060, false],
    // Depot
    ['container', 520, 1780, true],
    ['container', 880, 2000, true],
    ['crate', 880, 1690, false],
    ['barrel', 480, 2010, false],
    ['crate', 650, 2010, false],
    ['barrel', 700, 1720, false],
    // Motor pool
    ['wreck', 2580, 1930, false],
    ['crate', 2780, 1730, false],
    ['barrel', 2320, 2100, false],
    ['crate', 2780, 2100, false],
    ['barrel', 2320, 1740, false],
    ['crate', 2350, 1900, false],
  ];

  RS.CONTAINER_COLORS = ['#2f5f66', '#8a4527', '#33506e', '#b35a22', '#56633a', '#4a5562'];

  // ------------------------------------------------------------ combat data
  RS.CFG.combat = {
    playerMaxHp: 100,
    hitInvuln: 0.14,     // brief grace window so a burst can't delete the player
    playerHitRadius: 13,
    spawnMinDist: 430,   // enemies never spawn right on top of the drop point
    maxBullets: 160,
  };

  // Starting weapon. The player carries one rifle with a magazine + reserve.
  RS.WEAPONS = {
    rifle: {
      id: 'rifle', name: 'Ranger AR', short: 'AR',
      damage: 17,
      fireRate: 8.5,      // shots per second
      magSize: 24,
      reserve: 96,
      reloadTime: 1.55,
      spread: 0.03,       // radians at rest
      moveSpread: 0.022,  // extra spread while moving
      speed: 1450,        // px/s
      range: 1000,        // px before a round expires
      recoil: 1.0,        // player visual kick
      bulletR: 3,
      tracer: '#ffd28a',
      noise: 560,         // radius enemies hear a shot from
      knock: 95,
    },
  };

  RS.ENEMY_TYPES = {
    drone: {
      name: 'Patrol Drone', kind: 'drone',
      hp: 34, r: 13, speed: 198, accel: 1150, turn: 8,
      sight: 430, fov: 2.5, closeSense: 82, loseTime: 3.0,
      alertRadius: 520, knockResist: 0.7, lootTier: 1,
      attack: {
        kind: 'ranged', range: 380, keepMin: 150, keepMax: 250,
        damage: 6, cooldown: 1.25, burst: 2, burstGap: 0.11,
        bulletSpeed: 690, spread: 0.085, bulletR: 4, tracer: '#ff7a4a',
      },
    },
    sentinel: {
      name: 'Sentinel', kind: 'sentinel',
      hp: 150, r: 23, speed: 58, accel: 420, turn: 3.2,
      sight: 470, fov: 2.2, closeSense: 110, loseTime: 4.5,
      alertRadius: 620, knockResist: 0.12, lootTier: 3,
      attack: {
        kind: 'heavy', range: 330, windup: 1.15, telegraphLock: 0.62,
        radius: 104, damage: 34, cooldown: 2.6,
      },
    },
    scavenger: {
      name: 'Scavenger', kind: 'scavenger',
      hp: 58, r: 14, speed: 198, accel: 1500, turn: 9,
      sight: 480, fov: 2.1, closeSense: 70, loseTime: 3.6,
      alertRadius: 560, knockResist: 0.5, lootTier: 2,
      attack: {
        kind: 'ranged', range: 430, keepMin: 190, keepMax: 340,
        damage: 8, cooldown: 1.5, burst: 3, burstGap: 0.13,
        bulletSpeed: 780, spread: 0.075, bulletR: 3.5, tracer: '#ff4f7a',
      },
    },
  };

  // Raid population. Weight = relative spawn chance per slot.
  RS.ENEMY_POPULATION = [
    { type: 'drone', count: 4 },
    { type: 'scavenger', count: 3 },
    { type: 'sentinel', count: 2 },
  ];
})();

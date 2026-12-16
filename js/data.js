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
})();

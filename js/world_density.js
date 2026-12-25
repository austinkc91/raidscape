// Raidscape — 10f5: World density, landmarks, farms, groves & RuneScape-style biome zones.
// Modular helper invoked by World.prototype._generate after _buildMountains(seed).
// Keeps roads, extraction routes, village gates and combat sightlines clear.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};

  // ---- deterministic hash RNG (no global state mutation) ----
  function hash2(x, y, s) {
    let h = Math.imul((x | 0) ^ 0x9e3779b9, 0x85ebca6b);
    h = Math.imul(h ^ ((y | 0) + (s | 0)), 0xc2b2ae35);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  // ---- Farmsteads (stone-walled & hedged farms with windmills, barns, hay & scarecrows) ----
  const FARMS = [
    {
      id: 'heartland_millstead', name: 'Heartland Millstead',
      x: 12640, y: 8820, rx: 230, ry: 165, rot: 0.08, gate: 'west',
      border: 'stone', crop: 'wheat', northEscape: 90,
      windmill: { dx: 330, dy: -110, rot: 0.55 },
      barn: { dx: -160, dy: -175, rot: 0.08, key: 'props/village-hut-2' },
      scarecrow: { dx: 20, dy: 10, rot: -0.4 },
      hay: [[-110, -110], [115, -95], [140, -125], [-95, 115]],
      trail: [[11720, 8900], [12150, 8860], [12410, 8825]]
    },
    {
      id: 'abbey_meadow_farm', name: 'Abbey Meadow Farm',
      x: 9620, y: 7420, rx: 210, ry: 145, rot: -0.18, gate: 'south',
      border: 'hedge', crop: 'barley',
      windmill: null,
      barn: { dx: -175, dy: -100, rot: -0.18, key: 'props/village-hut-1' },
      scarecrow: { dx: -15, dy: 0, rot: 0.35 },
      hay: [[105, -80], [130, -55], [-100, 95]],
      trail: [[9550, 8010], [9580, 7740], [9610, 7575]]
    },
    {
      id: 'southroad_homestead', name: 'Southroad Homestead',
      x: 10680, y: 10580, rx: 225, ry: 155, rot: 0.22, gate: 'east',
      border: 'stone', crop: 'wheat',
      windmill: { dx: -340, dy: -90, rot: -0.65 },
      barn: { dx: -160, dy: 120, rot: 0.22, key: 'props/village-hut-1' },
      scarecrow: { dx: 10, dy: -15, rot: 0.15 },
      hay: [[-95, -90], [-125, -60], [90, 95]],
      trail: [[11350, 10850], [11080, 10720], [10900, 10630]]
    },
    {
      id: 'eastroad_meadowstead', name: 'Eastroad Meadowstead',
      x: 15260, y: 8580, rx: 215, ry: 150, rot: -0.06, gate: 'north',
      border: 'hedge', crop: 'barley',
      windmill: null,
      barn: { dx: 190, dy: -75, rot: -0.06, key: 'props/village-hut-2' },
      scarecrow: { dx: -10, dy: 10, rot: -0.25 },
      hay: [[115, 70], [140, 40], [-115, -70]],
      trail: [[15220, 7960], [15240, 8240], [15255, 8425]]
    }
  ];

  // ---- Waterfalls & Rapids along creeks where terrain steps down ----
  const WATERFALLS = [
    { name: 'Toll Creek Upper Falls', x: 15500, y: 2400, rot: 2.35, scale: 1.05 },
    { name: 'Toll Creek Lower Rapids', x: 13000, y: 4650, rot: 2.55, scale: 0.95 },
    { name: 'Fen Brook Cascade', x: 5100, y: 12950, rot: -1.15, scale: 0.92 },
    { name: 'Silver Run Falls', x: 21200, y: 12300, rot: 2.30, scale: 0.98 }
  ];

  // ---- Standing Stones / Ancient Stone Circles ----
  const STANDING_CIRCLES = [
    { name: 'Oldwood Standing Stones', x: 7200, y: 4300, rot: 0.3, scale: 1.05, biome: 'pines' },
    { name: 'Frostpeak Rune Circle', x: 17400, y: 3400, rot: 1.1, scale: 1.08, biome: 'highlands' },
    { name: 'Mirebog Whispering Stones', x: 3400, y: 10400, rot: -0.6, scale: 1.0, biome: 'mirebog' },
    { name: 'Heartland Ley Circle', x: 14650, y: 10950, rot: 0.8, scale: 1.02, biome: 'ruins' }
  ];

  // ---- Atmospheric Fenced Graveyards near Haven Crypts & Crossroads Abbey ----
  const GRAVEYARDS = [
    {
      name: 'Haven Crypts Graveyard',
      x: 12540, y: 10260, rx: 210, ry: 165, rot: 0.08, gate: 'east',
      graves: 11
    },
    {
      name: 'Crossroads Abbey Cemetery',
      x: 9420, y: 6580, rx: 185, ry: 145, rot: -0.10, gate: 'west',
      graves: 8
    }
  ];

  // ---- Road Toll Gates (200px wide clear center passage; piers sit at +/-126) ----
  const TOLL_GATES = [
    { name: 'North Road Toll Gate', x: 11765, y: 4700, rot: 0.05 },
    { name: 'West Bridge Toll Gate', x: 9500, y: 8045, rot: 1.48 },
    { name: 'East Highway Toll Gate', x: 16800, y: 8025, rot: 1.54 },
    { name: 'South Highway Toll Gate', x: 11250, y: 11250, rot: 0.28 }
  ];

  // ---- Roadside Shrines ----
  const SHRINES = [
    { x: 12120, y: 6520, rot: -1.4 },
    { x: 6450, y: 6580, rot: 0.8 },
    { x: 14850, y: 7740, rot: 0.1 },
    { x: 10520, y: 13600, rot: -1.2 },
    { x: 19650, y: 12150, rot: 2.2 },
    { x: 4320, y: 3150, rot: 1.2 }
  ];

  // ---- Directional Wooden Signposts at major road forks ----
  const SIGNPOSTS = [
    { x: 12030, y: 7820, rot: 0.25 },   // Spawn crossroads
    { x: 5160, y: 5660, rot: -0.45 },   // West river bridge fork
    { x: 12055, y: 1940, rot: 0.65 },   // North Highstone / Moon Gate fork
    { x: 11470, y: 10720, rot: -0.9 },  // South Stilt / Ashen Gate fork
    { x: 21240, y: 8150, rot: 1.35 },   // East Vesper / Chapel fork
    { x: 8560, y: 7940, rot: -0.2 },    // Abbey / Bridge fork
    { x: 3630, y: 3250, rot: 0.8 },     // Lumber Village south fork
    { x: 18520, y: 12100, rot: -1.1 }   // Silverwater approach fork
  ];

  // ---- Roadside Milestone Stones ----
  const MILESTONES = [
    [11955, 6200, 0.1], [11915, 3600, -0.05], [12065, 1300, 0.08],
    [13800, 7790, 1.5], [15600, 7830, 1.55], [17800, 7860, 1.5], [19800, 7830, 1.52],
    [11560, 9450, 0.2], [11010, 12100, 0.28], [10580, 14450, 0.12],
    [10400, 7880, 1.5], [7680, 7560, 0.8], [4560, 5140, 0.7], [8900, 10080, 1.2]
  ];

  // ---- Roadside Storytelling: Campfires & Broken Wagons ----
  const CAMPFIRES = [
    { x: 12950, y: 7740, rot: 0.4 },
    { x: 10200, y: 8260, rot: -0.5 },
    { x: 11520, y: 3900, rot: 0.9 },
    { x: 17550, y: 8240, rot: 1.2 },
    { x: 10150, y: 12780, rot: -0.8 },
    { x: 4100, y: 4900, rot: 0.3 },
    { x: 19050, y: 13950, rot: -1.1 },
    { x: 6420, y: 12950, rot: 0.6 }
  ];

  const WAGONS = [
    { x: 11610, y: 6150, rot: 0.22 },
    { x: 14650, y: 8160, rot: -0.45 },
    { x: 10940, y: 12050, rot: 0.78 },
    { x: 7540, y: 7310, rot: -0.65 },
    { x: 19950, y: 8190, rot: 0.15 }
  ];

  // ---- Low Stone Walls lining scenic road stretches (offset ~150px off road) ----
  const ROAD_WALL_RUNS = [
    // East road heartland wall stretch (south side)
    { x0: 12450, y0: 8145, x1: 13350, y1: 8120 },
    // North road heartland wall stretch (east side)
    { x0: 11960, y0: 7420, x1: 11900, y1: 6620 },
    // West road Abbey approach (north side)
    { x0: 9850, y0: 7850, x1: 10650, y1: 7855 },
    // South road homestead border (west side)
    { x0: 11400, y0: 9300, x1: 11220, y1: 10150 }
  ];

  // ---- Dense Forest Groves with Secret Clearings across all 5 biomes ----
  const SECRET_GROVES = [
    // Heartland / Ruined Haven oak groves
    { x: 13850, y: 6650, r: 225, trees: 10, biome: 'ruins', center: 'boulder_flowers' },
    { x: 15950, y: 6750, r: 240, trees: 11, biome: 'ruins', center: 'campfire' },
    { x: 14200, y: 9450, r: 220, trees: 10, biome: 'ruins', center: 'flowers' },
    { x: 16450, y: 10250, r: 245, trees: 11, biome: 'ruins', center: 'boulder_flowers' },
    { x: 19200, y: 9650, r: 230, trees: 10, biome: 'ruins', center: 'shrine' },
    { x: 21450, y: 6650, r: 220, trees: 10, biome: 'ruins', center: 'boulder_flowers' },
    { x: 10350, y: 6350, r: 215, trees: 9, biome: 'ruins', center: 'flowers' },
    // Oldwood Pines dense pine valleys & secret clearings
    { x: 2350, y: 1850, r: 240, trees: 12, biome: 'pines', center: 'boulder_flowers' },
    { x: 6450, y: 1750, r: 235, trees: 12, biome: 'pines', center: 'campfire' },
    { x: 8450, y: 2650, r: 245, trees: 12, biome: 'pines', center: 'boulder_flowers' },
    { x: 2150, y: 4150, r: 230, trees: 11, biome: 'pines', center: 'flowers' },
    { x: 6150, y: 4650, r: 235, trees: 11, biome: 'pines', center: 'boulder_flowers' },
    { x: 2650, y: 6950, r: 230, trees: 11, biome: 'pines', center: 'campfire' },
    // Frostpeak Foothills alpine pine & crag clearings
    { x: 13650, y: 1250, r: 235, trees: 10, biome: 'highlands', center: 'crag' },
    { x: 17650, y: 1150, r: 240, trees: 10, biome: 'highlands', center: 'crag' },
    { x: 21650, y: 1750, r: 235, trees: 10, biome: 'highlands', center: 'crag' },
    { x: 21450, y: 4550, r: 230, trees: 10, biome: 'highlands', center: 'campfire' },
    { x: 12450, y: 3950, r: 220, trees: 9, biome: 'highlands', center: 'crag' },
    // Mirebog gnarled bog groves
    { x: 1950, y: 9850, r: 230, trees: 10, biome: 'mirebog', center: 'bog' },
    { x: 4650, y: 9450, r: 235, trees: 10, biome: 'mirebog', center: 'bog' },
    { x: 2850, y: 14150, r: 230, trees: 10, biome: 'mirebog', center: 'bog' },
    { x: 6450, y: 14450, r: 230, trees: 10, biome: 'mirebog', center: 'bog' },
    // Silverwater Shore coastal groves
    { x: 14550, y: 14250, r: 220, trees: 9, biome: 'shore', center: 'shore' },
    { x: 21650, y: 14350, r: 220, trees: 9, biome: 'shore', center: 'shore' }
  ];

  // Expose farm trails so World road/trail clearing includes them automatically.
  const EXTRA_TRAILS = [];
  for (let i = 0; i < FARMS.length; i++) {
    if (FARMS[i].trail) EXTRA_TRAILS.push(FARMS[i].trail);
  }

  function hasColliderNear(world, x, y, r) {
    if (!world.nearColliders) return false;
    const near = world.nearColliders(x, y, r + 40);
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      const dx = x - c.x, dy = y - c.y;
      const cr = c.r !== undefined ? c.r : (c.br || 0);
      const rr = r + cr;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    return false;
  }

  function isClear(world, x, y, pad, minColR) {
    if (x < 240 || y < 240 || x > (world.w || 24000) - 240 || y > (world.h || 16000) - 240) return false;
    if (world._landmarkClear && !world._landmarkClear(x, y, pad)) return false;
    if (minColR && hasColliderNear(world, x, y, minColR)) return false;
    return true;
  }

  function pickBiomeTree(biomeId, r) {
    if (biomeId === 'pines') {
      if (r < 0.52) return { key: 'props/tree-pine', r: 12, s: 0.44, tint: { color: '#123d26', alpha: 0.24 } };
      if (r < 0.90) return { key: 'props/tree-pine-2', r: 15, s: 0.46, tint: { color: '#123d26', alpha: 0.24 } };
      return { key: 'props/tree-oak', r: 22, s: 0.44, tint: { color: '#123d26', alpha: 0.16 } };
    }
    if (biomeId === 'highlands') {
      if (r < 0.48) return { key: 'props/tree-pine-2', r: 15, s: 0.44, tint: { color: '#b8d2ec', alpha: 0.34 } };
      if (r < 0.80) return { key: 'props/tree-pine', r: 12, s: 0.42, tint: { color: '#b8d2ec', alpha: 0.34 } };
      return { key: 'props/tree-dead', r: 13, s: 0.40, tint: { color: '#b8d2ec', alpha: 0.20 } };
    }
    if (biomeId === 'mirebog') {
      if (r < 0.62) return { key: 'props/tree-dead', r: 13, s: 0.42, tint: { color: '#3b4f3a', alpha: 0.24 } };
      return { key: 'props/tree-pine', r: 12, s: 0.40, tint: { color: '#274534', alpha: 0.30 } };
    }
    if (biomeId === 'shore') {
      if (r < 0.60) return { key: 'props/tree-oak', r: 22, s: 0.42, tint: { color: '#589448', alpha: 0.16 } };
      return { key: 'props/tree-pine', r: 12, s: 0.38, tint: { color: '#4c8044', alpha: 0.18 } };
    }
    // Heartland / Ruined Haven: warm sunlit oaks + occasional tall pines
    if (r < 0.72) return { key: 'props/tree-oak', r: 22, s: 0.45, tint: { color: '#4f8f34', alpha: 0.14 } };
    return { key: 'props/tree-pine', r: 12, s: 0.42, tint: { color: '#2d6a32', alpha: 0.16 } };
  }

  function addCropFieldInterior(world, x, y, rx, ry, rot, cropKind, seed) {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const tint = cropKind === 'barley'
      ? { color: '#d8b44c', alpha: 0.56 }
      : { color: '#e6be42', alpha: 0.62 };
    const stepX = 56, stepY = 48;
    for (let lx = -rx + 42; lx <= rx - 42; lx += stepX) {
      for (let ly = -ry + 38; ly <= ry - 38; ly += stepY) {
        const jx = (hash2(lx, ly, seed) - 0.5) * 14;
        const jy = (hash2(ly, lx, seed + 7) - 0.5) * 14;
        const wx = x + (lx + jx) * cs - (ly + jy) * sn;
        const wy = y + (lx + jx) * sn + (ly + jy) * cs;
        world._addProp('props/grass-clump-tall', wx, wy, 0.36 + hash2(wx, wy, seed) * 0.10, {
          rot: rot + (hash2(wx, wy, seed + 3) - 0.5) * 0.4,
          tint: tint,
          shadow: null
        });
      }
    }
  }

  function buildFarmstead(world, f, seed) {
    const rx = f.rx, ry = f.ry, rot = f.rot || 0;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const toW = function (lx, ly) {
      return { x: f.x + lx * cs - ly * sn, y: f.y + lx * sn + ly * cs };
    };
    const gate = f.gate || 'west';
    const gx = gate === 'west' ? -rx : (gate === 'east' ? rx : 0);
    const gy = gate === 'north' ? -ry : (gate === 'south' ? ry : 0);

    // Perimeter border: stone walls or leafy hedges with wide gate opening
    const spacing = f.border === 'stone' ? 115 : 96;
    const addSide = function (sx, sy, dx, dy, len, sideRot, hasGate, cutHalf) {
      const n = Math.max(1, Math.round(len / spacing));
      const piece = len / n;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) * piece;
        const lx = sx + dx * t, ly = sy + dy * t;
        if (hasGate) {
          const ddx = lx - gx, ddy = ly - gy;
          if (ddx * ddx + ddy * ddy < 105 * 105) continue;
        }
        // Explicit extra cut-through on one side only (Millstead north escape):
        // omit low-wall segments whose local x falls inside the cut half-width.
        if (cutHalf && Math.abs(lx) < cutHalf) continue;
        const wp = toW(lx, ly);
        if (hasColliderNear(world, wp.x, wp.y, 26)) continue;
        if (f.border === 'stone') {
          world._addProp('props/ruin-wall-low', wp.x, wp.y, 0.56, {
            rot: sideRot,
            shadow: { rx: 46, ry: 12, ox: 2, oy: 4, alpha: 0.30 }
          });
          world._addCollider({ x: wp.x, y: wp.y - 3, r: 22 });
        } else {
          world._addProp('props/hedge', wp.x, wp.y, piece / 96, {
            rot: sideRot,
            shadow: { rx: 44, ry: 12, ox: 1, oy: 4, alpha: 0.30 }
          });
          world._addCollider({ x: wp.x, y: wp.y - 3, r: 20 });
        }
      }
    };
    // The broad north escape belongs to Millstead's real home region (isle) only;
    // every other region keeps its original untouched farm copy.
    const isleOnly = !f.northEscape || (world.region && world.region.id === 'isle');
    const northCut = (isleOnly && gate !== 'north') ? f.northEscape : 0;
    addSide(-rx, -ry, 1, 0, rx * 2, rot, gate === 'north' || gate === 'south', northCut);
    addSide(-rx, ry, 1, 0, rx * 2, rot, gate === 'north' || gate === 'south');
    addSide(rx, -ry, 0, 1, ry * 2, rot + Math.PI / 2, gate === 'east' || gate === 'west');
    addSide(-rx, -ry, 0, 1, ry * 2, rot + Math.PI / 2, gate === 'east' || gate === 'west');

    // Native ruined arch marking the broad north cut-through (Millstead only).
    // Two side piers only; the centre stays passable for the player body.
    if (northCut) {
      const ap = toW(0, -ry);
      world._addArch(ap.x, ap.y, 1.0, { rot: rot });
    }

    // Golden wheat / barley crop rows inside the plot
    addCropFieldInterior(world, f.x, f.y, rx, ry, rot, f.crop, seed);

    // Scarecrow in the middle of the crop field
    if (f.scarecrow) {
      const sp = toW(f.scarecrow.dx, f.scarecrow.dy);
      world._addProp('landmarks/scarecrow', sp.x, sp.y, 1.0, {
        rot: f.scarecrow.rot || 0,
        shadow: { rx: 24, ry: 10, ox: 2, oy: 4, alpha: 0.30 }
      });
      world._addCollider({ x: sp.x, y: sp.y - 4, r: 16 });
    }

    // Classic stone windmill beside the farmstead
    if (f.windmill) {
      const wp = toW(f.windmill.dx, f.windmill.dy);
      if (!hasColliderNear(world, wp.x, wp.y, 48)) {
        world._addProp('landmarks/windmill', wp.x, wp.y, 1.0, {
          rot: f.windmill.rot || 0,
          shadow: { rx: 108, ry: 34, ox: 8, oy: 10, alpha: 0.40 }
        });
        world._addCollider({ x: wp.x, y: wp.y - 6, r: 86 });
      }
    }

    // Barn / farm shed
    if (f.barn) {
      const bp = toW(f.barn.dx, f.barn.dy);
      if (isClear(world, bp.x, bp.y, 25, 85)) {
        world._addProp(f.barn.key || 'props/village-hut-2', bp.x, bp.y, 0.92, {
          rot: f.barn.rot || 0,
          shadow: { rx: 95, ry: 28, ox: 6, oy: 8, alpha: 0.36 }
        });
        world._addCollider({ x: bp.x, y: bp.y - 6, r: 74 });
      }
    }

    // Hay bales
    const hays = f.hay || [];
    for (let i = 0; i < hays.length; i++) {
      const hp = toW(hays[i][0], hays[i][1]);
      if (hasColliderNear(world, hp.x, hp.y, 28)) continue;
      world._addProp('props/hay-bale', hp.x, hp.y, 0.95, {
        rot: rot + i * 0.65,
        shadow: { rx: 28, ry: 10, ox: 2, oy: 4, alpha: 0.28 }
      });
      world._addCollider({ x: hp.x, y: hp.y - 3, r: 22 });
    }
  }

  function buildGraveyard(world, g, seed) {
    const rx = g.rx, ry = g.ry, rot = g.rot || 0;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const toW = function (lx, ly) {
      return { x: g.x + lx * cs - ly * sn, y: g.y + lx * sn + ly * cs };
    };
    const gate = g.gate || 'east';
    const gx = gate === 'west' ? -rx : (gate === 'east' ? rx : 0);
    const gy = gate === 'north' ? -ry : (gate === 'south' ? ry : 0);

    // Wrought-iron graveyard fence perimeter (140px section length)
    const addSide = function (sx, sy, dx, dy, len, sideRot, hasGate) {
      const n = Math.max(1, Math.round(len / 136));
      const piece = len / n;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) * piece;
        const lx = sx + dx * t, ly = sy + dy * t;
        if (hasGate) {
          const ddx = lx - gx, ddy = ly - gy;
          if (ddx * ddx + ddy * ddy < 110 * 110) continue;
        }
        const wp = toW(lx, ly);
        if (hasColliderNear(world, wp.x, wp.y, 16)) continue;
        world._addProp('landmarks/iron_fence', wp.x, wp.y, piece / 140, {
          rot: sideRot,
          shadow: { rx: 56, ry: 10, ox: 2, oy: 4, alpha: 0.30 }
        });
        world._addCollider({ x: wp.x, y: wp.y - 3, r: 20 });
      }
    };
    addSide(-rx, -ry, 1, 0, rx * 2, rot, gate === 'north' || gate === 'south');
    addSide(-rx, ry, 1, 0, rx * 2, rot, gate === 'north' || gate === 'south');
    addSide(rx, -ry, 0, 1, ry * 2, rot + Math.PI / 2, gate === 'east' || gate === 'west');
    addSide(-rx, -ry, 0, 1, ry * 2, rot + Math.PI / 2, gate === 'east' || gate === 'west');

    // Rows of weathered headstones & leaning crosses inside
    const cols = 4, rows = Math.max(2, Math.ceil((g.graves || 8) / cols));
    let placed = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (placed >= (g.graves || 8)) break;
        const lx = -rx + 78 + (c / Math.max(1, cols - 1)) * (rx * 2 - 156);
        const ly = -ry + 68 + (r / Math.max(1, rows - 1)) * (ry * 2 - 136);
        const jx = (hash2(c, r, seed) - 0.5) * 18;
        const jy = (hash2(r, c, seed + 5) - 0.5) * 18;
        const wp = toW(lx + jx, ly + jy);
        if (hasColliderNear(world, wp.x, wp.y, 16)) continue;
        world._addProp('landmarks/graveyard_headstone', wp.x, wp.y, 0.95 + hash2(c, r, seed + 9) * 0.14, {
          rot: rot + (hash2(c + 3, r, seed) - 0.5) * 0.35,
          shadow: { rx: 32, ry: 12, ox: 2, oy: 4, alpha: 0.32 }
        });
        world._addCollider({ x: wp.x, y: wp.y - 4, r: 22 });
        placed++;
      }
    }

    // Gnarled dead tree in a back corner + eerie flickering brazier at entrance
    const corner = toW(-rx + 48, -ry + 48);
    if (!hasColliderNear(world, corner.x, corner.y, 26)) {
      world._addTree('props/tree-dead', corner.x, corner.y, 0.44, 14, false, {
        tint: { color: '#45544a', alpha: 0.25 }
      });
    }
    const gEnt = toW(gx + (gate === 'east' ? 28 : -28), gy - 58);
    if (world._addFire) {
      world._addFire('props/brazier', gEnt.x, gEnt.y, 0.48, 'brazier', 1, {
        glowMul: 1.5
      });
    }
  }

  function buildSecretGrove(world, g, seed) {
    const r = g.r || 225;
    const n = g.trees || 10;
    const gapIdx = Math.floor(hash2(g.x, g.y, seed) * n);
    // Natural tight ring of biome trees enclosing a secret clearing
    for (let i = 0; i < n; i++) {
      if (i === gapIdx) continue; // natural walkable entrance into the clearing
      const ang = (i / n) * Math.PI * 2 + (hash2(i, g.x, seed) - 0.5) * 0.22;
      const rad = r + (hash2(g.y, i, seed + 3) - 0.5) * 48;
      const tx = g.x + Math.cos(ang) * rad;
      const ty = g.y + Math.sin(ang) * rad;
      if (!isClear(world, tx, ty, 20, 42)) continue;
      const tk = pickBiomeTree(g.biome, hash2(tx, ty, seed + 11));
      const sc = tk.s * (0.94 + hash2(ty, tx, seed + 13) * 0.16);
      world._addTree(tk.key, tx, ty, sc, tk.r, hash2(tx, ty, seed + 17) < 0.5, { tint: tk.tint });
      // Add subtle shrub/fern undergrowth tucked near tree bases
      if (hash2(i, g.y, seed + 23) < 0.65) {
        const ux = tx - Math.cos(ang) * 34;
        const uy = ty - Math.sin(ang) * 34;
        const uKey = g.biome === 'mirebog' ? 'props/grass-clump-tall'
          : (g.biome === 'pines' ? 'props/fern-clump' : 'props/bush-round');
        world._addProp(uKey, ux, uy, 0.36 + hash2(ux, uy, seed) * 0.10, { shadow: null });
      }
    }

    // Center focal point of the secret clearing
    if (!isClear(world, g.x, g.y, 18, 45)) return;
    if (g.center === 'campfire' && world._addFire) {
      world._addFire('props/campfire-stone-ring', g.x, g.y, 0.52, 'campfire', 1, { glowMul: 1.4 });
      world._addFallenLog('props/fallen-log', g.x + 68, g.y + 22, 0.85, 1.3);
    } else if (g.center === 'shrine') {
      world._addProp('landmarks/roadside_shrine', g.x, g.y, 1.0, {
        rot: 0.2,
        shadow: { rx: 46, ry: 16, ox: 3, oy: 6, alpha: 0.34 }
      });
      world._addCollider({ x: g.x, y: g.y - 4, r: 34 });
    } else if (g.center === 'crag') {
      world._addBoulder('props/boulder-large', g.x, g.y, 0.44, false, {
        tint: { color: '#b8d2ec', alpha: 0.26 }
      });
      world._addProp('props/flowers-white-patch', g.x + 58, g.y + 32, 0.40, { shadow: null });
    } else if (g.center === 'bog') {
      world._addBoulder('props/boulder-small', g.x, g.y, 0.42, true, {
        tint: { color: '#3b5a40', alpha: 0.28 }
      });
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        world._addProp('props/grass-clump-tall', g.x + Math.cos(a) * 55, g.y + Math.sin(a) * 55, 0.42, {
          tint: { color: '#456b3a', alpha: 0.30 }, shadow: null
        });
      }
    } else if (g.center === 'shore') {
      world._addFallenLog('props/fallen-log', g.x, g.y, 0.95, 0.45);
      world._addBoulder('props/boulder-small', g.x + 56, g.y - 26, 0.38, false, {
        tint: { color: '#c4ab7a', alpha: 0.22 }
      });
    } else {
      if (g.center === 'boulder_flowers') {
        world._addBoulder('props/boulder-large', g.x, g.y, 0.40, false, {
          tint: { color: '#3d6b38', alpha: 0.22 }
        });
      }
      const flKeys = ['props/flowers-wild-meadow', 'props/flowers-white-patch', 'props/flowers-purple-patch'];
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + 0.4;
        const d = 52 + hash2(k, g.x, seed) * 35;
        world._addProp(flKeys[k % flKeys.length], g.x + Math.cos(a) * d, g.y + Math.sin(a) * d, 0.38, { shadow: null });
      }
    }
  }

  // ---- Biome-specific natural clusters (replaces sparse uniform emptiness) ----
  function buildBiomeClusters(world, seed) {
    const WW = world.w || 24000, WH = world.h || 16000;
    const biomeAt = (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at : function () { return null; };
    const cell = 1150;
    const cols = Math.floor(WW / cell), rows = Math.floor(WH / cell);

    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const r0 = hash2(gx, gy, seed ^ 0x51a7);
        if (r0 > 0.58) continue; // ~58% of cells get a natural biome micro-cluster
        const cx = gx * cell + 220 + hash2(gx + 11, gy, seed) * (cell - 440);
        const cy = gy * cell + 220 + hash2(gx, gy + 17, seed) * (cell - 440);
        if (!isClear(world, cx, cy, 40, 85)) continue;
        const b = biomeAt(cx, cy);
        const bid = b ? b.id : 'ruins';

        if (bid === 'ruins') {
          // Heartland: sunlit oak + wildflower meadow cluster or mossy boulder copse
          const tk = pickBiomeTree('ruins', 0.2);
          world._addTree(tk.key, cx, cy, 0.44, tk.r, r0 < 0.3, { tint: tk.tint });
          for (let k = 0; k < 4; k++) {
            const a = (k / 4) * Math.PI * 2 + r0 * 4;
            const d = 55 + hash2(k, gx, seed) * 55;
            const fx = cx + Math.cos(a) * d, fy = cy + Math.sin(a) * d;
            const key = k % 2 === 0 ? 'props/flowers-wild-meadow' : 'props/flowers-purple-patch';
            world._addProp(key, fx, fy, 0.36 + hash2(fx, fy, seed) * 0.10, { shadow: null });
          }
        } else if (bid === 'pines') {
          // Oldwood Pines: tight 3-4 tall pine copse + ferns + mossy boulder
          for (let k = 0; k < 3; k++) {
            const a = (k / 3) * Math.PI * 2 + r0 * 5;
            const tx = cx + Math.cos(a) * 52, ty = cy + Math.sin(a) * 52;
            if (!isClear(world, tx, ty, 16, 36)) continue;
            const tk = pickBiomeTree('pines', hash2(k, gy, seed));
            world._addTree(tk.key, tx, ty, tk.s, tk.r, k % 2 === 0, { tint: tk.tint });
          }
          world._addProp('props/fern-clump', cx, cy + 28, 0.42, { shadow: null });
        } else if (bid === 'highlands') {
          // Frostpeak Foothills: alpine boulder crag + snow-dusted pine + white flowers
          world._addBoulder('props/boulder-large', cx, cy, 0.40, r0 < 0.3, {
            tint: { color: '#b8d2ec', alpha: 0.28 }
          });
          if (isClear(world, cx + 62, cy - 36, 18, 38)) {
            const tk = pickBiomeTree('highlands', 0.2);
            world._addTree(tk.key, cx + 62, cy - 36, 0.43, tk.r, false, { tint: tk.tint });
          }
          world._addProp('props/flowers-white-patch', cx - 44, cy + 32, 0.36, {
            tint: { color: '#e4f2ff', alpha: 0.22 }, shadow: null
          });
        } else if (bid === 'mirebog') {
          // Mirebog: gnarled dead tree + marsh reed cluster
          const tk = pickBiomeTree('mirebog', 0.2);
          world._addTree(tk.key, cx, cy, 0.42, tk.r, r0 < 0.3, { tint: tk.tint });
          for (let k = 0; k < 4; k++) {
            const a = (k / 4) * Math.PI * 2 + r0 * 3;
            world._addProp('props/grass-clump-tall', cx + Math.cos(a) * 46, cy + Math.sin(a) * 46, 0.42, {
              tint: { color: '#476d3b', alpha: 0.34 }, shadow: null
            });
          }
        } else if (bid === 'shore') {
          // Silverwater Shore: coastal boulder + driftwood log + dune grass
          world._addBoulder('props/boulder-small', cx, cy, 0.38, r0 < 0.3, {
            tint: { color: '#cab07c', alpha: 0.24 }
          });
          world._addProp('props/grass-clump-tall', cx + 38, cy + 20, 0.38, {
            tint: { color: '#c4b468', alpha: 0.32 }, shadow: null
          });
        }
      }
    }
  }

  // ---- Main entry point called by World.prototype._generate ----
  function build(world, seed) {
    seed = (seed | 0) ^ 0x10f5;

    // 1. Enrich existing RS.FIELDS with golden crop rows & scarecrows
    const existingFields = world.fields || RS.FIELDS || [];
    for (let i = 0; i < existingFields.length; i++) {
      const f = existingFields[i];
      const crop = (f.id && f.id.indexOf('barley') !== -1) ? 'barley' : 'wheat';
      addCropFieldInterior(world, f.x, f.y, f.rx, f.ry, f.rot || 0, crop, seed + i * 31);
      world._addProp('landmarks/scarecrow', f.x, f.y, 1.0, {
        rot: (f.rot || 0) + 0.3,
        shadow: { rx: 24, ry: 10, ox: 2, oy: 4, alpha: 0.30 }
      });
      world._addCollider({ x: f.x, y: f.y - 4, r: 16 });
    }

    // 2. New stone-walled & hedged farmsteads with windmills, barns, hay & scarecrows
    for (let i = 0; i < FARMS.length; i++) {
      buildFarmstead(world, FARMS[i], seed + 100 + i * 47);
    }

    // 3. Creek waterfalls & rapids
    for (let i = 0; i < WATERFALLS.length; i++) {
      const wf = WATERFALLS[i];
      world._addProp('landmarks/waterfall_ledge', wf.x, wf.y, wf.scale || 1.0, {
        rot: wf.rot || 0,
        shadow: { rx: 120, ry: 36, ox: 4, oy: 8, alpha: 0.32 }
      });
      // Flanking boulders only on the left/right cliff wings so creek bed reads naturally
      const cs = Math.cos(wf.rot || 0), sn = Math.sin(wf.rot || 0);
      for (let side = -1; side <= 1; side += 2) {
        const bx = wf.x + cs * (86 * side);
        const by = wf.y + sn * (86 * side);
        world._addCollider({ x: bx, y: by - 4, r: 46 });
      }
    }

    // 4. Standing stone circles
    for (let i = 0; i < STANDING_CIRCLES.length; i++) {
      const sc = STANDING_CIRCLES[i];
      if (!isClear(world, sc.x, sc.y, 30, 80)) continue;
      world._addProp('landmarks/standing_stones', sc.x, sc.y, sc.scale || 1.0, {
        rot: sc.rot || 0,
        shadow: { rx: 118, ry: 34, ox: 5, oy: 8, alpha: 0.36 }
      });
      world._addCollider({ x: sc.x, y: sc.y - 4, r: 34 });
      for (let k = 0; k < 5; k++) {
        const a = (sc.rot || 0) + (k / 5) * Math.PI * 2;
        world._addCollider({ x: sc.x + Math.cos(a) * 95, y: sc.y + Math.sin(a) * 95, r: 22 });
      }
    }

    // 5. Atmospheric fenced graveyards near Haven Crypts & Crossroads Abbey
    for (let i = 0; i < GRAVEYARDS.length; i++) {
      buildGraveyard(world, GRAVEYARDS[i], seed + 300 + i * 53);
    }

    // 6. Road Toll Gates (colliders ONLY on flanking piers at +/-126 so center lane stays open!)
    for (let i = 0; i < TOLL_GATES.length; i++) {
      const tg = TOLL_GATES[i];
      const rot = tg.rot || 0;
      const cs = Math.cos(rot), sn = Math.sin(rot);
      world._addProp('landmarks/toll_gate', tg.x, tg.y, 1.0, {
        rot: rot,
        shadow: { rx: 145, ry: 24, ox: 3, oy: 6, alpha: 0.36 }
      });
      for (let side = -1; side <= 1; side += 2) {
        const px = tg.x + cs * (126 * side);
        const py = tg.y + sn * (126 * side);
        world._addCollider({ x: px, y: py - 5, r: 28 });
      }
    }

    // 7. Roadside Shrines
    for (let i = 0; i < SHRINES.length; i++) {
      const sh = SHRINES[i];
      if (hasColliderNear(world, sh.x, sh.y, 34)) continue;
      world._addProp('landmarks/roadside_shrine', sh.x, sh.y, 1.0, {
        rot: sh.rot || 0,
        shadow: { rx: 46, ry: 16, ox: 3, oy: 5, alpha: 0.32 }
      });
      world._addCollider({ x: sh.x, y: sh.y - 4, r: 34 });
    }

    // 8. Directional Signposts at road forks
    for (let i = 0; i < SIGNPOSTS.length; i++) {
      const sp = SIGNPOSTS[i];
      if (hasColliderNear(world, sp.x, sp.y, 26)) continue;
      world._addProp('landmarks/signpost_dir', sp.x, sp.y, 1.0, {
        rot: sp.rot || 0,
        shadow: { rx: 22, ry: 8, ox: 2, oy: 4, alpha: 0.28 }
      });
      world._addCollider({ x: sp.x, y: sp.y - 3, r: 14 });
    }

    // 9. Roadside Milestones
    for (let i = 0; i < MILESTONES.length; i++) {
      const m = MILESTONES[i];
      if (hasColliderNear(world, m[0], m[1], 24)) continue;
      world._addProp('landmarks/milestone', m[0], m[1], 1.0, {
        rot: m[2] || 0,
        shadow: { rx: 22, ry: 8, ox: 2, oy: 4, alpha: 0.26 }
      });
      world._addCollider({ x: m[0], y: m[1] - 3, r: 15 });
    }

    // 10. Roadside Campfires & Broken Wagons
    for (let i = 0; i < CAMPFIRES.length; i++) {
      const cf = CAMPFIRES[i];
      if (!isClear(world, cf.x, cf.y, 16, 48)) continue;
      if (world._addFire) {
        world._addFire('props/campfire-stone-ring', cf.x, cf.y, 0.52, 'campfire', 1, { glowMul: 1.35 });
      }
      world._addFallenLog('props/fallen-log', cf.x + 56, cf.y + 18, 0.80, (cf.rot || 0) + 1.1);
    }
    for (let i = 0; i < WAGONS.length; i++) {
      const wg = WAGONS[i];
      if (hasColliderNear(world, wg.x, wg.y, 44)) continue;
      world._addProp('props/abandoned-cart', wg.x, wg.y, 0.96, {
        rot: wg.rot || 0,
        shadow: { rx: 80, ry: 22, ox: 3, oy: 6, alpha: 0.32 }
      });
      world._addCollider({ x: wg.x, y: wg.y - 6, r: 44 });
    }

    // 11. Low Stone Walls lining scenic Heartland & Abbey road stretches
    for (let i = 0; i < ROAD_WALL_RUNS.length; i++) {
      const rw = ROAD_WALL_RUNS[i];
      const dx = rw.x1 - rw.x0, dy = rw.y1 - rw.y0;
      const len = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const n = Math.max(1, Math.round(len / 128));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const wx = rw.x0 + dx * t, wy = rw.y0 + dy * t;
        if (hasColliderNear(world, wx, wy, 28)) continue;
        world._addProp('props/ruin-wall-low', wx, wy, 0.56, {
          rot: ang,
          shadow: { rx: 46, ry: 12, ox: 2, oy: 4, alpha: 0.28 }
        });
        world._addCollider({ x: wx, y: wy - 3, r: 22 });
      }
    }

    // 12. Dense Forest Groves with Secret Clearings
    for (let i = 0; i < SECRET_GROVES.length; i++) {
      buildSecretGrove(world, SECRET_GROVES[i], seed + 600 + i * 29);
    }

    // 13. Biome-specific natural micro-clustering pass
    buildBiomeClusters(world, seed + 900);
  }

  RS.WorldDensity = {
    FARMS: FARMS,
    WATERFALLS: WATERFALLS,
    STANDING_CIRCLES: STANDING_CIRCLES,
    GRAVEYARDS: GRAVEYARDS,
    TOLL_GATES: TOLL_GATES,
    SHRINES: SHRINES,
    SIGNPOSTS: SIGNPOSTS,
    SECRET_GROVES: SECRET_GROVES,
    EXTRA_TRAILS: EXTRA_TRAILS,
    build: build
  };
})();


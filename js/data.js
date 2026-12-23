// Raidscape — static data tables. Tweak numbers here; systems read from these.
(function () {
  const RS = window.RS = window.RS || {};

  RS.CFG = {
    tile: 64,
    cols: 375,
    rows: 250,
    worldW: 375 * 64,  // 24000 — Whispering Woods, a large open forest region
    worldH: 250 * 64,  // 16000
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
    // `viewHeight` is the 2D fallback's visible world area (px). In 3D mode the
    // camera distance is tuned in scene3d.js (BASE_DIST 640) for the rebalanced
    // 70-px hero and 611-px walled towns; lookAhead is shortened to match so
    // the camera still leads the adventurer without pushing it off-centre.
    camera: { follow: 7.0, lookAhead: 30, viewHeight: 1050 },
  };

  RS.TILE = {
    ASPHALT: 0,
    CONCRETE: 1,
    RUBBLE: 2,
    WALL: 3,
    GRATE: 4,
  };

  // Extraction wards. Coordinates are world pixels (centre of the ward).
  // Eight green portals ring the forest. `opensAfter` (fraction of raid
  // duration) keeps three of them sealed until late in the raid — they show a
  // locked amber ring and a countdown, then open with a warning chime.
  RS.ZONES = [
    { id: 'north',      code: 'A', name: 'Moon Gate',        x: 12000, y: 520,   radius: 84 },
    { id: 'east',       code: 'B', name: 'Vesper Shrine',    x: 23300, y: 8000,  radius: 84 },
    { id: 'south',      code: 'C', name: 'Ashen Gate',       x: 10400, y: 15400, radius: 84 },
    { id: 'west',       code: 'D', name: 'Westwood Gate',    x: 1400,  y: 8000,  radius: 84 },
    { id: 'oldwood',    code: 'E', name: 'Oldwood Gate',     x: 3600,  y: 900,   radius: 84 },
    { id: 'emberwatch', code: 'F', name: 'Emberwatch Gate',  x: 21300, y: 7200,  radius: 84, opensAfter: 0.45 },
    { id: 'duskwood',   code: 'G', name: 'Duskwood Gate',    x: 20500, y: 14000, radius: 84, opensAfter: 0.6 },
    { id: 'mirefen',    code: 'H', name: 'Mirefen Gate',     x: 15600, y: 14800, radius: 84, opensAfter: 0.7 },
    { id: 'wildy_obelisk', code: 'W', name: 'Abyssal Obelisk', x: 18600, y: 1100, radius: 84 },
  ];

  // Boss lairs: three marked clearings in the woods, each home to one of the
  // Whispering Woods bosses. A boss wakes inside its lair ring and fights
  // there; once slain the lair ring dims on the minimap and in the world.
  RS.BOSS_LAIRS = [
    { id: 'goblin_warlord', boss: 'goblin_warlord', name: 'Goblin Warlord',  short: 'Warlord',   x: 8700,  y: 2900, radius: 560, color: '#ff6a4a' },
    { id: 'elder_treant',   boss: 'elder_treant',   name: 'Elder Treant',    short: 'Treant',    x: 10900, y: 6500, radius: 560, color: '#8fe4a0' },
    { id: 'wolf_matriarch', boss: 'wolf_matriarch', name: 'Wolf Matriarch',  short: 'Matriarch', x: 16800, y: 3900, radius: 560, color: '#9cc7ff' },
  ];

  // ------------------------------------------------------------ danger gradient
  // Danger climbs the deeper you push from the drop point. The spawn clearing
  // and its outskirts are SAFE, the woodland belt is MID, and the deep woods
  // are HOT; named hot zones and boss lairs are always hot, while extraction
  // gates sit in safe pockets so an early exit is always reachable.
  // Each tier blends from its shallow values to its `*Deep` values as depth
  // grows, so camp size, elite/champion promotions, enemy toughness, loot
  // tiers, chest rolls and harvest yields all rise smoothly with distance.
  RS.DANGER_GRADIENT = {
    safeRadius: 2800,      // Haven clearing + safe outskirts around the drop point
    midRadius: 6200,       // woodland belt between the spawn and the deep woods
    deepRadius: 8000,      // full-depth hot woods
    gateSafeRadius: 1050,  // calm pocket around every extraction gate (early exits)
    lairPad: 120,          // boss lairs are hot right out to their ward ring
  };

  RS.ZONE_TIERS = {
    safe: {
      rank: 0, label: 'SAFE', color: '#8fe4a0',
      enemyMul: 0.75, enemyMulDeep: 0.95,
      eliteBoost: false,
      champCut: 0.06, champCutDeep: 0.12,
      eliteCut: 0.14, eliteCutDeep: 0.28,
      soloElite: 0.10, soloEliteDeep: 0.22,
      hpMul: 1.00, hpMulDeep: 1.06,
      dmgMul: 1.00, dmgMulDeep: 1.03,
      lootTierBonus: 0, lootTierBonusDeep: 0,
      extraRolls: 0, extraRollsDeep: 0,
      containerBaseTier: 1, containerTierBonus: 0, containerTierBonusDeep: 0,
      chests: 1, shrines: 0, lockers: 0,
      nodeCount: 0, nodeYieldBonus: 0, nodeYieldBonusDeep: 0,
    },
    mid: {
      rank: 1, label: 'MID', color: '#ffd166',
      enemyMul: 1.00, enemyMulDeep: 1.20,
      eliteBoost: false,
      champCut: 0.12, champCutDeep: 0.24,
      eliteCut: 0.28, eliteCutDeep: 0.48,
      soloElite: 0.22, soloEliteDeep: 0.34,
      hpMul: 1.06, hpMulDeep: 1.20,
      dmgMul: 1.03, dmgMulDeep: 1.10,
      lootTierBonus: 0, lootTierBonusDeep: 0,
      extraRolls: 0, extraRollsDeep: 1,
      containerBaseTier: 2, containerTierBonus: 0, containerTierBonusDeep: 1,
      chests: 1, shrines: 1, lockers: 0,
      nodeCount: 2, nodeYieldBonus: 0, nodeYieldBonusDeep: 1,
    },
    hot: {
      rank: 2, label: 'HOT', color: '#ff8a4c',
      enemyMul: 1.20, enemyMulDeep: 1.50,
      eliteBoost: true,
      champCut: 0.24, champCutDeep: 0.40,
      eliteCut: 0.48, eliteCutDeep: 0.68,
      soloElite: 0.34, soloEliteDeep: 0.50,
      hpMul: 1.20, hpMulDeep: 1.42,
      dmgMul: 1.10, dmgMulDeep: 1.22,
      lootTierBonus: 1, lootTierBonusDeep: 1,
      extraRolls: 1, extraRollsDeep: 2,
      containerBaseTier: 2, containerTierBonus: 1, containerTierBonusDeep: 2,
      chests: 2, shrines: 2, lockers: 1,
      nodeCount: 3, nodeYieldBonus: 1, nodeYieldBonusDeep: 2,
    },
  };

  // Named territories still carry their own tier identity: hot territories
  // (and boss lairs) are always hot, the haven clearing caps at safe, and mid
  // territories follow the depth gradient (so the deep Reliquary Fen is hot).
  RS.DANGER_ZONES = [
    // Hot zones: glowing orange rings around the deepest, richest ruin pockets.
    { id: 'emberdeep',  name: 'Emberdeep Hollow',   short: 'Ember',   tier: 'hot',  x: 15040, y: 3500,  radius: 2000 },
    { id: 'bloodfen',   name: 'Bloodfen Barrow',    short: 'Blood',   tier: 'hot',  x: 17120, y: 11600, radius: 2000 },
    { id: 'witchlight', name: 'Witchlight Ossuary', short: 'Witch',   tier: 'hot',  x: 2240,  y: 5340,  radius: 2000 },
    { id: 'reliquary',  name: 'Reliquary Fen',      short: 'Reliq',   tier: 'hot',  x: 4200,  y: 11500, radius: 2200 },
    // Mid zones: woodland belt around the drop point.
    { id: 'mossback',   name: 'Mossback Downs',     short: 'Mossback', tier: 'mid', x: 9800,  y: 3000,  radius: 1800 },
    { id: 'wardens',    name: "Warden's March",     short: 'Wardens', tier: 'mid',  x: 6450,  y: 7600,  radius: 2200 },
    { id: 'mirefen',    name: 'Mirefen Hollow',     short: 'Mire',    tier: 'mid',  x: 10000, y: 13800, radius: 1600 },
    // Safe zone: the drop-point clearing and its outskirts.
    { id: 'haven',      name: "Wayfarer's Rest",    short: 'Haven',   tier: 'safe', x: 11900, y: 8000,  radius: 1500 },
  ];

  // Gradient ring descriptors returned by DangerZones.at() for points outside
  // the named territories (so every point maps to a territory-like record).
  RS.DANGER_RINGS = {
    safe: { id: 'outskirts', name: 'Safe Outskirts', short: 'Outskirts', tier: 'safe' },
    mid:  { id: 'midwoods',  name: 'Mid Woods',      short: 'Mid Woods', tier: 'mid' },
    hot:  { id: 'deepwoods', name: 'Deep Woods',     short: 'Deep Woods', tier: 'hot' },
  };

  function dangerLerp(base, key, t) {
    const a = base[key] !== undefined ? base[key] : 0;
    const b = base[key + 'Deep'] !== undefined ? base[key + 'Deep'] : a;
    return a + (b - a) * t;
  }

  function dangerLerpInt(base, key, t) {
    return Math.round(dangerLerp(base, key, t));
  }

  // Resolve the danger tier and depth progress (0..1) for a point. Order:
  //   1. extraction gate pocket -> safe (early exit outposts)
  //   2. boss lair -> hot (full depth)
  //   3. named hot territory -> hot (full depth)
  //   4. gradient band from the drop point (safe -> mid -> hot)
  //   5. named safe territory caps at safe; mid territories follow the band.
  function resolveDanger(x, y, zones) {
    const grad = RS.DANGER_GRADIENT || {};
    const profile=zones && zones.continentProfile;
    const spawn = profile ? profile.spawn : RS.SPAWN || { x: 0, y: 0 };
    const dist = Math.hypot(x - spawn.x, y - spawn.y);
    const safeR = grad.safeRadius || 2800;
    const midR = grad.midRadius || 6200;
    const deepR = grad.deepRadius || 8000;

    const gateR = grad.gateSafeRadius || 1050;
    const gates = profile ? profile.zones : RS.ZONES || [];
    for (let i = 0; i < gates.length; i++) {
      if (Math.hypot(x - gates[i].x, y - gates[i].y) <= gates[i].radius + gateR) {
        return { name: 'safe', t: 0, dist: dist, source: 'gate' };
      }
    }

    const lairs = profile ? profile.bossLairs : RS.BOSS_LAIRS || [];
    const lairPad = grad.lairPad !== undefined ? grad.lairPad : 120;
    for (let i = 0; i < lairs.length; i++) {
      if (Math.hypot(x - lairs[i].x, y - lairs[i].y) <= lairs[i].radius + lairPad) {
        return { name: 'hot', t: 1, dist: dist, source: 'lair' };
      }
    }

    const list = zones || RS.DANGER_ZONES || [];
    let zone = null, zoneRank = -1, zoneDist = Infinity;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      const d = Math.hypot(x - z.x, y - z.y);
      if (d <= z.radius) {
        const rank = (RS.ZONE_TIERS[z.tier] || RS.ZONE_TIERS.mid).rank;
        if (rank > zoneRank || (rank === zoneRank && d < zoneDist)) {
          zone = z; zoneRank = rank; zoneDist = d;
        }
      }
    }
    if (zone && zone.tier === 'hot') {
      return { name: 'hot', t: 1, dist: dist, source: 'zone', zone: zone };
    }

    let name, t;
    if (dist <= safeR) {
      name = 'safe'; t = safeR > 0 ? dist / safeR : 0;
    } else if (dist <= midR) {
      name = 'mid'; t = (dist - safeR) / (midR - safeR);
    } else {
      name = 'hot'; t = deepR > midR ? Math.min(1, (dist - midR) / (deepR - midR)) : 1;
    }
    if (zone && zone.tier === 'safe') {
      name = 'safe'; t = safeR > 0 ? Math.min(1, dist / safeR) : 0;
    } else if (zone && zone.tier === 'mid' && name === 'safe') {
      name = 'mid'; t = 0;
    }
    t = Math.max(0, Math.min(1, t));
    return { name: name, t: t, dist: dist, source: zone ? 'zone' : 'gradient', zone: zone };
  }

  function buildDangerTier(res) {
    const base = RS.ZONE_TIERS[res.name] || RS.ZONE_TIERS.mid;
    const t = res.t;
    const tier = Object.assign({}, base);
    tier.key = res.name;
    tier.depth = t;
    tier.enemyMul = dangerLerp(base, 'enemyMul', t);
    tier.hpMul = dangerLerp(base, 'hpMul', t);
    tier.dmgMul = dangerLerp(base, 'dmgMul', t);
    tier.champCut = dangerLerp(base, 'champCut', t);
    tier.eliteCut = dangerLerp(base, 'eliteCut', t);
    tier.soloElite = dangerLerp(base, 'soloElite', t);
    tier.lootTierBonus = dangerLerpInt(base, 'lootTierBonus', t);
    tier.extraRolls = dangerLerpInt(base, 'extraRolls', t);
    tier.containerTierBonus = dangerLerpInt(base, 'containerTierBonus', t);
    tier.nodeYieldBonus = dangerLerpInt(base, 'nodeYieldBonus', t);
    return tier;
  }

  RS.DangerZones = {
    tiers: RS.ZONE_TIERS,
    list: RS.DANGER_ZONES,
    rings: RS.DANGER_RINGS,
    gradient: RS.DANGER_GRADIENT,
    // Low-allocation point lookup for per-frame callers (minimap): returns the
    // raw territory (or null) plus resolved tier name and depth progress.
    resolve: function (x, y, zones) { return resolveDanger(x, y, zones); },
    // Clone the base territory layout for a region, applying its zone names.
    forRegion: function (region) {
      const names = region && region.zoneNames;
      if (!names) return RS.DANGER_ZONES;
      return RS.DANGER_ZONES.map(function (z) {
        const copy = Object.assign({}, z);
        const n = names[z.id];
        if (n) {
          if (typeof n === 'string') copy.name = n;
          else {
            copy.name = n.name || copy.name;
            copy.short = n.short || copy.short;
          }
        }
        return copy;
      });
    },
    zoneId: function (zone) { return zone ? zone.id : null; },
    depthAt: function (x, y) {
      const spawn = RS.SPAWN || { x: 0, y: 0 };
      return Math.hypot(x - spawn.x, y - spawn.y);
    },
    tierNameAt: function (x, y, zones) {
      return resolveDanger(x, y, zones).name;
    },
    tierForPoint: function (x, y, zones) {
      return buildDangerTier(resolveDanger(x, y, zones));
    },
    // Danger tier for a territory or resolved zone. Raw territory records
    // resolve the gradient at their centre (cached); wrappers from at() carry
    // the point-specific tier in `_tier`.
    tierOf: function (zone) {
      if (!zone) return RS.ZONE_TIERS.mid;
      if (zone._tier) return zone._tier;
      if (zone.x !== undefined && zone.y !== undefined) {
        if (!zone._gradientTier) {
          zone._gradientTier = buildDangerTier(resolveDanger(zone.x, zone.y, zone.continentZones || RS.DANGER_ZONES));
        }
        return zone._gradientTier;
      }
      return RS.ZONE_TIERS[zone.tier] || RS.ZONE_TIERS.mid;
    },
    // Territory (or gradient ring) at a point, carrying the gradient-resolved
    // tier for that exact spot in `_tier`.
    at: function (zones, x, y) {
      zones = zones || RS.DANGER_ZONES;
      const res = resolveDanger(x, y, zones);
      const base = res.zone;
      let out;
      if (base) {
        out = {
          id: base.id, name: base.name, short: base.short,
          tier: res.name, baseTier: base.tier,
          x: base.x, y: base.y, radius: base.radius,
          gradient: true,
        };
      } else {
        const ring = RS.DANGER_RINGS[res.name] || RS.DANGER_RINGS.mid;
        const spawn = RS.SPAWN || { x: 0, y: 0 };
        const grad = RS.DANGER_GRADIENT || {};
        const rad = res.name === 'safe' ? grad.safeRadius : (res.name === 'mid' ? grad.midRadius : grad.deepRadius);
        out = {
          id: ring.id, name: ring.name, short: ring.short,
          tier: res.name, baseTier: ring.tier,
          x: spawn.x, y: spawn.y, radius: rad || 0,
          gradient: true,
        };
      }
      out._tier = buildDangerTier(res);
      out._depth = res;
      return out;
    },
  };

  // Zone pack roster: one pack group per territory in zone order within each
  // tier. Hot zones field tougher enemy types, larger packs and the mini-boss.
  RS.ZONE_PACKS = {
    safe: [
      [{ type: 'goblin', count: 2 }, { type: 'skeleton', count: 2 }],
    ],
    mid: [
      [{ type: 'skeleton', count: 2 }, { type: 'goblin', count: 2 }],       // Mossback Downs
      [{ type: 'zombie', count: 2 }, { type: 'raider', count: 1 }],         // Warden's March
      [{ type: 'skeleton', count: 2 }, { type: 'wraith', count: 1 }],       // Reliquary Fen
      [{ type: 'spider', count: 2 }, { type: 'goblin', count: 1 }],         // Mirefen Hollow
    ],
    hot: [
      [{ type: 'cultist', count: 2 }, { type: 'raider', count: 1 }, { type: 'skeleton', count: 2 }],        // Emberdeep Hollow
      [{ type: 'cultist', count: 2 }, { type: 'wraith', count: 1 }, { type: 'golem', count: 1 }, { type: 'lich', count: 1 }], // Bloodfen Barrow
      [{ type: 'skeleton', count: 3 }, { type: 'wraith', count: 1 }, { type: 'golem', count: 1 }],           // Witchlight Ossuary
    ],
  };

  // ------------------------------------------------------------ mob camps
  // Enemies live in placed camps, dens, ruin guards and roadside guard posts.
  // Each camp is a fixed place: its roster, headcount and toughness follow the
  // danger tier of the territory it sits in (`RS.DangerZones.at`). Camp foes
  // patrol and idle around their own camp, only notice the player up close,
  // and give up the chase once the player is well away from camp. A cleared
  // camp stays quiet until its own late-raid respawn timer fires.
  RS.CAMP_KINDS = {
    camp:       { label: 'Camp',        radius: 190, leashPad: 640, sizeMul: 1.0,  color: '#ffd166' },
    den:        { label: 'Den',         radius: 155, leashPad: 600, sizeMul: 0.85, color: '#c9a4ff' },
    ruin_guard: { label: 'Ruin Guard',  radius: 170, leashPad: 620, sizeMul: 1.0,  color: '#ffb066' },
    guard_post: { label: 'Guard Post',  radius: 140, leashPad: 580, sizeMul: 0.7,  color: '#8fe4a0' },
    lair:       { label: 'Boss Lair',   radius: 560, leashPad: 360, sizeMul: 1.0,  color: '#ffcf40' },
  };

  // Roster templates per danger tier (base headcount; scaled by the tier's
  // enemyMul, the camp kind's sizeMul and the raid modifier's enemyMul).
  // Regions override these in js/regions.js to keep their monster flavour.
  RS.CAMP_ROSTERS = {
    safe: [{ type: 'goblin', count: 2 }, { type: 'skeleton', count: 2 }],
    mid:  [{ type: 'skeleton', count: 2 }, { type: 'goblin', count: 1 }, { type: 'zombie', count: 1 }],
    hot:  [{ type: 'cultist', count: 2 }, { type: 'raider', count: 1 }, { type: 'skeleton', count: 1 }],
  };

  // Biome camp rosters: every biome region of Whispering Woods fields its own
  // monsters. The roster is picked from the danger tier of the territory the
  // camp sits in (safe / mid / hot) and is still scaled by tier enemyMul, camp
  // kind sizeMul and the raid modifier. Camps with an explicit roster (such as
  // the Lich den) keep their hand-placed roster.
  RS.BIOME_PACKS = {
    pines: {   // Oldwood Pines — goblins and scavengers (wolves once wolf art exists)
      safe: [{ type: 'goblin', count: 2 }, { type: 'raider', count: 1 }],
      mid:  [{ type: 'goblin', count: 2 }, { type: 'raider', count: 2 }],
      hot:  [{ type: 'goblin', count: 3 }, { type: 'raider', count: 2 }],
    },
    mirebog: { // Mirebog swamp — zombies, spiders and wraiths
      safe: [{ type: 'zombie', count: 2 }, { type: 'spider', count: 1 }],
      mid:  [{ type: 'zombie', count: 2 }, { type: 'spider', count: 2 }, { type: 'wraith', count: 1 }],
      hot:  [{ type: 'zombie', count: 2 }, { type: 'spider', count: 2 }, { type: 'wraith', count: 2 }],
    },
    ruins: {   // Ruined Haven — skeletons and cultists
      safe: [{ type: 'skeleton', count: 2 }, { type: 'cultist', count: 1 }],
      mid:  [{ type: 'skeleton', count: 2 }, { type: 'cultist', count: 2 }],
      hot:  [{ type: 'skeleton', count: 3 }, { type: 'cultist', count: 2 }],
    },
    highlands: { // Frostpeak Foothills — golems and cultists
      safe: [{ type: 'golem', count: 1 }, { type: 'cultist', count: 1 }],
      mid:  [{ type: 'golem', count: 1 }, { type: 'cultist', count: 2 }],
      hot:  [{ type: 'golem', count: 2 }, { type: 'cultist', count: 2 }],
    },
    shore: {   // Silverwater Shore — spiders and scavengers
      safe: [{ type: 'spider', count: 2 }, { type: 'raider', count: 1 }],
      mid:  [{ type: 'spider', count: 2 }, { type: 'raider', count: 2 }],
      hot:  [{ type: 'spider', count: 3 }, { type: 'raider', count: 2 }],
    },
  };

  // Hand-placed mob camps across Whispering Woods. Pack camps double as camp
  // grounds; dens sit in the wilds, ruin guards watch the five ruin yards and
  // guard posts stand beside lanes and bridge approaches. Bosses keep their
  // own lairs in RS.BOSS_LAIRS and spawn separately.
  RS.MOB_CAMPS = [
    // Camps (pack grounds)
    // The starter camp is the gentlest first fight: two light foes, no cultist
    // ranged burst, so a brand-new raider can win it with the starter wand.
    { id: 'camp_starter',   kind: 'camp', name: 'Wayfarer Camp',      x: 12360, y: 8460,  radius: 180,
      roster: [{ type: 'goblin', count: 2 }, { type: 'skeleton', count: 1 }] },
    { id: 'camp_mossback',  kind: 'camp', name: 'Mossback Camp',      x: 10100, y: 4700,  radius: 190 },
    { id: 'camp_emberdeep', kind: 'camp', name: 'Emberdeep Camp',     x: 15600, y: 5400,  radius: 190 },
    { id: 'camp_eastroad',  kind: 'camp', name: 'Eastroad Camp',      x: 21000, y: 6300,  radius: 190 },
    { id: 'camp_bloodfen',  kind: 'camp', name: 'Bloodfen Camp',      x: 19800, y: 10800, radius: 190 },
    { id: 'camp_barrow',    kind: 'camp', name: 'Barrow Camp',        x: 16800, y: 13000, radius: 190 },
    // The Lost Camp: a hidden camp tucked in the southern Ruined Haven,
    // hunted by the "Find the Lost Camp" raid contract.
    { id: 'camp_lost',      kind: 'camp', name: 'The Lost Camp',      x: 14500, y: 12650, radius: 180,
      roster: [{ type: 'raider', count: 2 }, { type: 'skeleton', count: 1 }, { type: 'cultist', count: 1 }] },
    { id: 'camp_mirefen',   kind: 'camp', name: 'Mirefen Camp',       x: 10800, y: 12800, radius: 190 },
    { id: 'camp_wardens',   kind: 'camp', name: 'Wardens Camp',       x: 7300,  y: 9000,  radius: 190 },
    { id: 'camp_witchwood', kind: 'camp', name: 'Witchwood Camp',     x: 3800,  y: 4500,  radius: 190 },
    { id: 'camp_westwood',  kind: 'camp', name: 'Westwood Camp',      x: 1900,  y: 6500,  radius: 190 },

    // Dens (wilderness monster lairs)
    { id: 'den_mossback',   kind: 'den', name: 'Mossback Den',        x: 11500, y: 2200,  radius: 150 },
    { id: 'den_westwood',   kind: 'den', name: 'Westwood Den',        x: 3300,  y: 9800,  radius: 150 },
    { id: 'den_witchlight', kind: 'den', name: 'Witchlight Den',      x: 1400,  y: 4200,  radius: 150 },
    { id: 'den_hollow',     kind: 'den', name: 'Hollow Den',          x: 16800, y: 12200, radius: 160,
      roster: [{ type: 'lich', count: 1 }, { type: 'wraith', count: 1 }, { type: 'skeleton', count: 1 }] },

    // Ruin guards (posted in front of each ruin yard)
    { id: 'ruin_ossuary',   kind: 'ruin_guard', name: 'Ossuary Guards',       x: 9152,  y: 12620, radius: 170 },
    { id: 'ruin_wizard',    kind: 'ruin_guard', name: 'Wizard Tower Guards',  x: 2240,  y: 5560,  radius: 170 },
    { id: 'ruin_mill',      kind: 'ruin_guard', name: 'Haunted Mill Guards',  x: 15040, y: 3600,  radius: 170 },
    { id: 'ruin_chapel',    kind: 'ruin_guard', name: 'Ruined Chapel Guards', x: 17152, y: 11880, radius: 170 },
    { id: 'ruin_reliquary', kind: 'ruin_guard', name: 'Reliquary Guards',     x: 19392, y: 5190,  radius: 170 },

    // Roadside guard posts (lanes, bridge approaches and crossroads)
    { id: 'post_bridge_east', kind: 'guard_post', name: 'Bridge Post',      x: 5850,  y: 6200,  radius: 140 },
    { id: 'post_bridge_west', kind: 'guard_post', name: 'West Bridge Post', x: 4950,  y: 5400,  radius: 140 },
    { id: 'post_east',        kind: 'guard_post', name: 'East Road Post',   x: 18800, y: 7980,  radius: 140 },
    { id: 'post_south',       kind: 'guard_post', name: 'South Road Post',  x: 11120, y: 11650, radius: 140 },
    { id: 'post_north',       kind: 'guard_post', name: 'North Road Post',  x: 11850, y: 3100,  radius: 140 },
    { id: 'post_west',           kind: 'guard_post', name: 'West Road Post',        x: 8600,  y: 8190,  radius: 140 },
    { id: 'post_wayfarer',       kind: 'guard_post', name: 'Crossroads Bandits',    x: 15950, y: 8180,  radius: 145 },
    { id: 'post_frostpeak_camp', kind: 'guard_post', name: 'Frostpeak Raiders',     x: 16850, y: 1850,  radius: 150 },
    { id: 'post_mirebog',        kind: 'guard_post', name: 'Mirebog Stalkers',      x: 5150,  y: 11850, radius: 150 },
    { id: 'post_oldwood_fort',   kind: 'guard_post', name: 'Oldwood Border Patrol', x: 7900,  y: 2350,  radius: 150 },
  ];

  RS.SPAWN = { x: 11900, y: 8000 };

  // ------------------------------------------------------------ drop-in spawns
  // Where you drop into a raid. The safe core is the old Haven drop clearing;
  // the edge spawns sit in the calm pockets around extraction gates (early,
  // easy starts with safe camps); the hot-zone spawns drop straight into one
  // of the named hot territories, where camps resolve to HOT immediately and
  // loot rolls at the richer hot tier. `RS.DangerZones.resolve` at each point
  // gives the same SAFE / HOT risk shown in the picker and the world map.
  RS.SPAWN_POINTS = [
    { id: 'haven', name: 'Haven Drop', short: 'Haven', cat: 'haven', catLabel: 'Safe core', tier: 'safe',
      x: 11900, y: 8000,
      desc: 'The old drop clearing · starter camp, cache and safe lanes close by',
      hint: 'Easy start · safe camps and starter loot right beside you' },
    { id: 'north', name: 'Moon Gate Edge', short: 'Moon Gate', cat: 'edge', catLabel: 'Edge · easy', tier: 'safe',
      x: 12000, y: 860,
      desc: 'Calm rim pocket by Moon Gate · safe start with an early exit in reach',
      hint: 'Easy start · safe camps, quick early extraction at Moon Gate' },
    { id: 'south', name: 'Ashen Gate Edge', short: 'Ashen Gate', cat: 'edge', catLabel: 'Edge · easy', tier: 'safe',
      x: 10400, y: 15100,
      desc: 'Quiet south rim by Ashen Gate · safe camps on the fringe of the woods',
      hint: 'Easy start · safe camps, close to Ashen Gate' },
    { id: 'west', name: 'Westwood Gate Edge', short: 'Westwood Gate', cat: 'edge', catLabel: 'Edge · easy', tier: 'safe',
      x: 1700, y: 8000,
      desc: 'Western rim pocket by Westwood Gate · calm start away from the hot zones',
      hint: 'Easy start · safe camps, close to Westwood Gate' },
    { id: 'oldwood', name: 'Oldwood Gate Edge', short: 'Oldwood Gate', cat: 'edge', catLabel: 'Edge · easy', tier: 'safe',
      x: 3600, y: 1200,
      desc: 'Oldwood rim by the north-west gate · safe camps and open lanes',
      hint: 'Easy start · safe camps, close to Oldwood Gate' },
    { id: 'emberdeep', name: 'Emberdeep Drop', short: 'Emberdeep', cat: 'hot', catLabel: 'Hot zone · risky', tier: 'hot',
      x: 14300, y: 2700,
      desc: 'Inside Emberdeep Hollow · hot camps, champions and richer loot right away',
      hint: 'Risky start · HOT camps, champions and richer loot from the first step' },
    { id: 'bloodfen', name: 'Bloodfen Drop', short: 'Bloodfen', cat: 'hot', catLabel: 'Hot zone · risky', tier: 'hot',
      x: 16600, y: 10600,
      desc: 'Inside Bloodfen Barrow · tough hot camps with the richest loot tier',
      hint: 'Risky start · HOT camps, champions and richer loot from the first step' },
    { id: 'witchlight', name: 'Witchlight Drop', short: 'Witchlight', cat: 'hot', catLabel: 'Hot zone · risky', tier: 'hot',
      x: 2600, y: 4000,
      desc: 'Inside Witchlight Ossuary · hot camps and elite guards from the first step',
      hint: 'Risky start · HOT camps, champions and richer loot from the first step' },
    { id: 'wildy_ditch', name: 'Wilderness Ditch', short: 'Wildy Ditch', cat: 'hot', catLabel: 'Wilderness · full-loot', tier: 'hot',
      x: 17400, y: 4860,
      desc: 'Right outside the northern Wilderness Ditch · cross north for Lvl 1–50 full-loot risk and the rarest drops',
      hint: '☠ Wilderness border · cross north for Lvl 1–50 depth scaling & rare loot' },
    { id: 'reliquary', name: 'Reliquary Drop', short: 'Reliquary', cat: 'hot', catLabel: 'Hot zone · risky', tier: 'hot',
      x: 4400, y: 11700,
      desc: 'Deep in Reliquary Fen · the deepest hot pocket, full-depth camps and loot',
      hint: 'Risky start · HOT camps, champions and richer loot from the first step' },
    // Discoverable Waystones: unlocked permanently when you first reach the location.
    { id: 'ws_lumber', name: 'Lumber Village Waystone', short: 'Lumber Waystone', cat: 'waystone', catLabel: 'Waystone · discovered', tier: 'safe', zoneTier: 2,
      x: 3500, y: 3260,
      requiresDiscovery: 'village:lumber', unlockHint: 'Discover Lumber Village to unlock',
      desc: 'Waystone outside Lumber Village · direct access to Oldwood Pines and the west lanes',
      hint: 'Tier 2 Frontier waystone · fast start near Lumber Village & Oldwood' },
    { id: 'ws_stilt', name: 'Stilt Village Waystone', short: 'Stilt Waystone', cat: 'waystone', catLabel: 'Waystone · discovered', tier: 'mid', zoneTier: 2,
      x: 7660, y: 10800,
      requiresDiscovery: 'village:stilt', unlockHint: 'Discover Stilt Village to unlock',
      desc: 'Waystone by Stilt Village · quick push into Mirebog and the southern riverbanks',
      hint: 'Tier 2–3 waystone · direct staging point for Stilt Village & Mirebog' },
    { id: 'ws_lake', name: 'Silverwater Waystone', short: 'Silverwater', cat: 'waystone', catLabel: 'Waystone · discovered', tier: 'mid', zoneTier: 2,
      x: 18500, y: 15180,
      requiresDiscovery: 'landmark:shrine_lake', unlockHint: 'Discover Shrine of the Lake to unlock',
      desc: 'Lakeshore waystone by Shrine of the Lake · fishing banks and southern gates close by',
      hint: 'Tier 2 Frontier waystone · instant access to Silverwater Shore' },
    { id: 'ws_frostpeak', name: 'Frostpeak Pass Waystone', short: 'Frostpeak Pass', cat: 'waystone', catLabel: 'Waystone · discovered', tier: 'hot', zoneTier: 3,
      x: 18610, y: 1480,
      requiresDiscovery: 'pass:frostpeak_pass', unlockHint: 'Discover Frostpeak Pass to unlock',
      desc: 'Highland waystone at the Frostpeak Pass arch · straight into Tier 3 rune ore & Frostpeak Mine',
      hint: 'Tier 3 Perilous waystone · high-tier ore, golems and Frostpeak Mine right ahead' },
    { id: 'ws_mirebog', name: 'Mirebog Shrine Waystone', short: 'Mirebog Shrine', cat: 'waystone', catLabel: 'Waystone · discovered', tier: 'hot', zoneTier: 3,
      x: 7920, y: 10360,
      requiresDiscovery: 'landmark:shrine_marsh', unlockHint: 'Discover Shrine of the Marsh to unlock',
      desc: 'Swamp waystone beside Shrine of the Marsh · deep herbs, cursed shrines and Tier 3 loot',
      hint: 'Tier 3 Perilous waystone · rich swamp herbs and high-tier camps' },
    { id: 'ws_ossuary', name: 'Witchlight Ossuary Waystone', short: 'Ossuary Waystone', cat: 'waystone', catLabel: 'Waystone · quest unlock', tier: 'hot', zoneTier: 3,
      x: 2800, y: 4200,
      requiresDiscovery: 'quest:bones_graveyard', unlockHint: 'Complete quest: Bones of the Graveyard',
      desc: 'Ancient graveyard teleport stone attuned by Slayer Master Vael · drops straight into Witchlight Ossuary',
      hint: 'Quest teleport · direct drop into Witchlight Ossuary' },
    { id: 'ws_reliquary', name: 'Reliquary Sanctum Waystone', short: 'Reliquary Waystone', cat: 'waystone', catLabel: 'Waystone · quest unlock', tier: 'hot', zoneTier: 3,
      x: 4550, y: 11500,
      requiresDiscovery: 'quest:lich_phylactery', unlockHint: "Complete quest: The Lich's Phylactery",
      desc: "Arcane teleport circle attuned by Archivist Elara · fast access to Reliquary Fen and the Lich's domain",
      hint: 'Master quest teleport · direct drop into Reliquary Fen' },
  ];

  RS.SpawnPoints = {
    list: RS.SPAWN_POINTS,
    defaultId: 'haven',
    get: function (id) {
      if (id) {
        for (let i = 0; i < RS.SPAWN_POINTS.length; i++) {
          if (RS.SPAWN_POINTS[i].id === id) return RS.SPAWN_POINTS[i];
        }
      }
      return RS.SPAWN_POINTS[0];
    },
    has: function (id) {
      for (let i = 0; i < RS.SPAWN_POINTS.length; i++) {
        if (RS.SPAWN_POINTS[i].id === id) return true;
      }
      return false;
    },
    isUnlocked: function (spOrId) {
      const sp = typeof spOrId === 'string' ? this.get(spOrId) : spOrId;
      if (!sp || !sp.requiresDiscovery) return true;
      if (RS.Save && RS.Save.isWaystoneUnlocked && RS.Save.isWaystoneUnlocked(sp.id)) return true;
      if (RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered(sp.requiresDiscovery)) return true;
      return false;
    },
    forDiscovery: function (discKey) {
      if (!discKey) return null;
      for (let i = 0; i < RS.SPAWN_POINTS.length; i++) {
        if (RS.SPAWN_POINTS[i].requiresDiscovery === discKey) return RS.SPAWN_POINTS[i];
      }
      return null;
    },
    // Resolve the risk at a drop point exactly as combat and loot do: gate
    // pockets and the Haven clearing are SAFE, hot territories are HOT.
    riskOf: function (sp) {
      const pt = sp || RS.SPAWN_POINTS[0];
      const dz = RS.DangerZones;
      const res = dz && dz.resolve ? dz.resolve(pt.x, pt.y, RS.DANGER_ZONES) : { name: pt.tier || 'safe', t: 0, zone: null };
      const tierKey = res.name || pt.tier || 'safe';
      const base = (RS.ZONE_TIERS && RS.ZONE_TIERS[tierKey]) || RS.ZONE_TIERS.safe;
      const tier = dz && dz.tierForPoint ? dz.tierForPoint(pt.x, pt.y, RS.DANGER_ZONES) : null;
      return {
        tier: tierKey,
        label: base.label || String(tierKey).toUpperCase(),
        color: base.color || '#8fe4a0',
        zone: res.zone || null,
        zoneName: res.zone ? (res.zone.name || '') : '',
        depth: res.t || 0,
        tierInfo: tier,
      };
    },
    riskFor: function (id) { return this.riskOf(this.get(id)); },
    // Normalized spawn chosen for a raid; falls back to the region spawn
    // (RS.SPAWN) when no id is given.
    resolve: function (id, region) {
      if (id) return this.get(id);
      if (region && region.spawn) return { id: 'haven', x: region.spawn.x, y: region.spawn.y, tier: 'safe' };
      return RS.SPAWN_POINTS[0];
    },
  };

  // The starter pack camp sits in a cleared meadow just east of the drop point
  // so every raid opens with a nearby fight and the guaranteed starter cache.
  RS.STARTER_CAMP = { x: 12360, y: 8460 };

  // Whispering Woods river: a winding north-south river splitting the west
  // half of the region. `halfWidth` is the impassable water channel; the wider
  // shore is muddy earth. The stone bridge spans the river where the main west
  // lane crosses it.
  RS.RIVER = {
    halfWidth: 150,
    shoreWidth: 90,
    points: [
      [6100, -40], [6320, 1500], [6420, 3000], [6200, 4300], [5320, 5680],
      [4750, 6950], [4860, 8000], [5360, 9050], [5860, 10150], [6070, 11750],
      [6400, 13400], [6700, 14850], [6820, 16040],
    ],
  };
  RS.BRIDGE = { x: 5320, y: 5680, angle: 0.5, length: 660, width: 112 };

  // Silverwater lake in the south-east lakeshore biome. The ellipse itself is
  // impassable water; the wide pale sand shore around it is walkable.
  RS.LAKE = { x: 18800, y: 14300, rx: 950, ry: 540, shore: 130 };

  // ---- OSRS-style walled towns -------------------------------------------
  // Shared town layout: a square of stone curtain wall (half-side `wallHalf`)
  // with round corner towers, gate piers where the lanes enter, a cobbled
  // market square and a flattening ground pad. Building/stall offsets in each
  // village entry are relative to the town centre; `face` gives the front-door
  // heading ('south' = +Y, 'north' = -Y, 'east' = +X, 'west' = -X).
  RS.TOWN = {
    // Rebalanced town scale (hero 70 px tall): curtain walls 232 px high and
    // 104 px thick on a 611-px half-side, corner towers 310 px tall with 81 px
    // radius, gate piers 243 px tall and 86 px wide with a 104 px footprint,
    // and building footprints at 1.2x the authored GLB dimensions. The hero
    // fits cleanly through the 192/224-px gate openings, doorways and courtyards.
    wallHalf: 611, wallH: 232, wallTh: 104,
    towerR: 81, towerH: 310,
    pierW: 86, pierD: 104, pierH: 242, pierGap: 5,
    paving: { halfX: 338, halfY: 260, cornerR: 100, cell: 38 },
    laneHalf: 74, laneHalfNorth: 64,
    padR: 1000, arrivePad: 38,
    // Collision footprints (local half-width along X, half-depth along Z, or
    // radius for round props). Matches the 1.2x-scaled GLB meshes in scene3d.js.
    footprints: {
      'props/village-hut-thatch': { hw: 201, hd: 135 },
      'props/village-hut-slate':  { hw: 201, hd: 135 },
      'props/village-hut-red':    { hw: 201, hd: 135 },
      'props/village-hut-ruined': { hw: 201, hd: 135 },
      'props/town-inn-saw':       { hw: 204, hd: 155 },
      'props/town-inn-fish':      { hw: 204, hd: 155 },
      'props/town-guardhouse':    { hw: 180, hd: 142 },
      'props/town-chapel':        { hw: 199, hd: 169 },
      'props/town-smithy':        { hw: 199, hd: 166 },
      'props/town-stall-produce': { hw: 77, hd: 56 },
      'props/town-stall-fish':    { hw: 77, hd: 56 },
      'props/town-stall-cloth':   { hw: 77, hd: 56 },
      'props/town-stall-goods':   { hw: 77, hd: 56 },
      'props/town-well':          { r: 62 },
      'props/town-fountain':      { r: 72 },
      'props/landmark-fountain':  { r: 78 },
      'props/town-lamppost':      { r: 12 },
      'props/town-bench':         { hw: 52, hd: 21 },
      'props/castle-keep':        { hw: 215, hd: 185 },
      'props/castle-gatehouse':   { hw: 205, hd: 56 },
      'props/harbor-lighthouse':  { r: 70 },
      'props/harbor-warehouse':   { hw: 172, hd: 118 },
      'props/docked-boat':        { hw: 108, hd: 34 },
      'props/wizard-tower':       { r: 80 },
      'props/grand-abbey':        { hw: 175, hd: 138 },
      'props/harbor-pier':        { hw: 37, hd: 132 },
      'props/stone-quay':         { hw: 340, hd: 46 },
      'props/cloister-arch':      { hw: 80, hd: 22 },
      'props/library-hall':       { hw: 134, hd: 100 },
      'props/town-sawmill':       { hw: 158, hd: 102 },
      'props/roadside-stables':   { hw: 150, hd: 90 },
      'props/stilt-hut':          { hw: 102, hd: 94 },
      'props/drying-rack':        { hw: 58, hd: 26 },
      'props/minehead-frame':     { hw: 106, hd: 86 },
      'props/smelting-furnace':   { hw: 84, hd: 74 },
      'props/wood-fence':         { hw: 56, hd: 12 },
      'props/signpost':           { r: 16 },
      'props/abandoned-cart':     { hw: 44, hd: 26 },
      'props/hay-bale':           { r: 22 },
      'props/trough':             { hw: 30, hd: 14 },
      'props/watchtower':         { r: 68 },
      'props/ruin-wall-long':     { hw: 102, hd: 24 },
      'props/ruin-wall-low':      { hw: 96, hd: 22 },
      'props/ruin-wall-corner':   { hw: 64, hd: 64 },
      'dungeons/mine_cart':       { hw: 34, hd: 24 },
      'dungeons/ore_heap':        { r: 34 },
    },
  };

  // Two memorable OSRS-style settlements: Lumber Village (a timber town with
  // sawmill coin, an inn with a hanging saw sign, a guardhouse, smithy, cottages,
  // market stalls and a stone well) and Stilt Village (a fishing village with a
  // chapel, fish-tavern, smithy, cottages, stalls and a tiered fountain). All
  // offsets are laid out for the 611-px walled square with 1.2x-scaled buildings.
  RS.VILLAGES = [
    {
      id: 'lumber', name: 'Lumber Village', short: 'Lumber',
      kicker: 'THE GOLDEN SAW', labelColor: '#ffd166', labelSide: 'above',
      desc: 'Bustling timber town of sawdust and coin — working sawmill & log yard, tavern, guardhouse, smithy, cottages, fenced gardens and a lively cobbled square.',
      theme: { roof: '#b5523c', accent: '#e9a23b', banner: 'saw' },
      x: 3500, y: 2500,
      wallHalf: 720, wallHalfX: 720, wallHalfY: 700,
      paving: { halfX: 420, halfY: 330, cornerR: 105, cell: 38 },
      gates: [{ dir: 'south', cx: 0, half: 112 }, { dir: 'north', cx: 0, half: 96 }],
      fountain: { key: 'props/town-well', x: 0, y: 0 },
      campfire: { x: 185, y: 175, scale: 0.38 },
      buildings: [
        { key: 'props/town-inn-saw',       x: -430, y: -440, face: 'south' },
        { key: 'props/town-guardhouse',    x: 420,  y: -450, face: 'south' },
        { key: 'props/town-sawmill',       x: -460, y: 30,   face: 'east',  scale: 1.08 },
        { key: 'props/town-smithy',        x: -420, y: 455,  face: 'north' },
        { key: 'props/village-hut-red',    x: 425,  y: 465,  face: 'north' },
        { key: 'props/village-hut-slate',  x: 485,  y: -140, face: 'west' },
        { key: 'props/village-hut-thatch', x: 485,  y: 185,  face: 'west' },
        { key: 'props/village-hut-thatch', x: -165, y: -495, face: 'south', scale: 0.92 },
      ],
      stalls: [
        { key: 'props/town-stall-produce', x: 255,  y: -195, face: 'west' },
        { key: 'props/town-stall-goods',   x: 255,  y: -20,  face: 'west' },
        { key: 'props/town-stall-cloth',   x: 255,  y: 155,  face: 'west' },
        { key: 'props/town-stall-goods',   x: -245, y: 210,  face: 'north' },
      ],
      benches: [
        { x: -115, y: 160,  face: 'north' },
        { x: 95,   y: 160,  face: 'north' },
        { x: -155, y: 0,    face: 'east' },
        { x: 145,  y: -110, face: 'west' },
        { x: -120, y: -165, face: 'south' },
      ],
      lamps: [
        { x: -290, y: -260 }, { x: 290, y: -260 },
        { x: -290, y: 260 },  { x: 290, y: 260 },
        { x: -135, y: -330 }, { x: 135, y: -330 },
        { x: -135, y: 345 },  { x: 135, y: 345 },
      ],
      extras: [
        { key: 'props/signpost',       x: 135,  y: 560,  face: 'south', scale: 0.85 },
        { key: 'props/signpost',       x: -130, y: -560, face: 'north', scale: 0.85 },
        { key: 'props/abandoned-cart', x: -250, y: 40,   face: 'east',  scale: 0.82 },
        { key: 'props/abandoned-cart', x: 225,  y: 525,  face: 'west',  scale: 0.82 },
        { key: 'props/wood-fence',     x: 340,  y: -295, face: 'south', scale: 0.85 },
        { key: 'props/wood-fence',     x: 340,  y: 335,  face: 'south', scale: 0.85 },
        { key: 'props/wood-fence',     x: -265, y: -295, face: 'south', scale: 0.85 },
        { key: 'props/hay-bale',       x: -245, y: -250, face: 'south', scale: 0.8 },
        { key: 'props/trough',         x: -235, y: 540,  face: 'north', scale: 0.85 },
      ],
    },
    {
      id: 'stilt', name: 'Stilt Village', short: 'Stilt',
      kicker: 'THE SILVER CATCH', labelColor: '#9fe3ff',
      desc: 'Lively waterside fishing village of boardwalks, stilt cottages, fish drying racks, moored boats, chapel, fish tavern and a tiered stone fountain.',
      theme: { roof: '#4f8f9e', accent: '#5fc4e8', banner: 'fish' },
      x: 6900, y: 10800,
      wallHalf: 640, wallHalfX: 620, wallHalfY: 640,
      openSides: ['west'],
      paving: { halfX: 360, halfY: 290, cornerR: 100, cell: 38 },
      gates: [{ dir: 'south', cx: 0, half: 112 }],
      fountain: { key: 'props/town-fountain', x: 0, y: 0 },
      campfire: { x: 185, y: 185, scale: 0.38 },
      buildings: [
        { key: 'props/town-chapel',        x: -310, y: -400, face: 'south' },
        { key: 'props/town-inn-fish',      x: 325,  y: -405, face: 'south' },
        { key: 'props/town-smithy',        x: -315, y: 405,  face: 'north' },
        { key: 'props/village-hut-red',    x: 340,  y: 415,  face: 'north' },
        { key: 'props/village-hut-slate',  x: 430,  y: -65,  face: 'west' },
        { key: 'props/village-hut-thatch', x: 430,  y: 205,  face: 'west', scale: 0.96 },
        { key: 'props/stilt-hut',          x: -510, y: -150, face: 'east', scale: 1.05 },
        { key: 'props/stilt-hut',          x: -510, y: 145,  face: 'east', scale: 1.05 },
      ],
      stalls: [
        { key: 'props/town-stall-fish',    x: 245,  y: -170, face: 'west' },
        { key: 'props/town-stall-produce', x: 245,  y: 0,    face: 'west' },
        { key: 'props/town-stall-cloth',   x: 245,  y: 170,  face: 'west' },
        { key: 'props/town-stall-fish',    x: -245, y: -175, face: 'east' },
        { key: 'props/town-stall-goods',   x: -245, y: 170,  face: 'east' },
      ],
      benches: [
        { x: -115, y: 175,  face: 'north' },
        { x: 95,   y: 175,  face: 'north' },
        { x: -145, y: 40,   face: 'east' },
        { x: 140,  y: -95,  face: 'west' },
        { x: -140, y: -120, face: 'south' },
      ],
      lamps: [
        { x: -245, y: -245 }, { x: 254, y: -245 },
        { x: -245, y: 245 },  { x: 254, y: 245 },
        { x: -420, y: -290 }, { x: -420, y: 290 },
        { x: -135, y: 470 },  { x: 135, y: 470 },
      ],
      extras: [
        { key: 'props/harbor-pier',    x: -660, y: -10,  face: 'west',  scale: 0.95, walkable: true },
        { key: 'props/harbor-pier',    x: -660, y: 260,  face: 'west',  scale: 0.9,  walkable: true },
        { key: 'props/docked-boat',    x: -745, y: -115, face: 'north', scale: 0.85 },
        { key: 'props/docked-boat',    x: -745, y: 345,  face: 'south', scale: 0.85 },
        { key: 'props/drying-rack',    x: -365, y: -285, face: 'south', scale: 1.0 },
        { key: 'props/drying-rack',    x: -365, y: 295,  face: 'north', scale: 1.0 },
        { key: 'props/drying-rack',    x: -540, y: 0,    face: 'east',  scale: 1.0 },
        { key: 'props/signpost',       x: 135,  y: 525,  face: 'south', scale: 0.85 },
        { key: 'props/abandoned-cart', x: 230,  y: 495,  face: 'west',  scale: 0.8 },
      ],
    },
    {
      id: 'highstone', name: 'Highstone Keep', short: 'Highstone',
      kicker: 'THE NORTHERN CITADEL', labelColor: '#ffcf6b', labelSide: 'above',
      major: true,
      desc: 'Walled highland citadel of battlements and banners — inner castle keep, grand gatehouse, cobbled market square, blacksmith row and guard barracks.',
      theme: { roof: '#a84436', accent: '#f0b84c', banner: 'crown' },
      x: 13300, y: 3150,
      wallHalf: 820, wallHalfX: 820, wallHalfY: 820,
      paving: { halfX: 520, halfY: 420, cornerR: 110, cell: 38 },
      extraTowers: [
        { x: -820, y: 0, corner: 'W' },
        { x: 820,  y: 0, corner: 'E' },
      ],
      gates: [
        { dir: 'south', cx: 0, half: 120, gatehouse: true },
        { dir: 'north', cx: 0, half: 100 },
      ],
      fountain: { key: 'props/landmark-fountain', x: 0, y: 40 },
      campfire: { x: 180, y: 185, scale: 0.4 },
      buildings: [
        { key: 'props/castle-keep',      x: 0,    y: -500, face: 'south', scale: 1.0 },
        { key: 'props/town-smithy',      x: -560, y: -220, face: 'east' },
        { key: 'props/town-smithy',      x: -560, y: 200,  face: 'east' },
        { key: 'props/town-guardhouse',  x: 560,  y: -250, face: 'west' },
        { key: 'props/town-guardhouse',  x: 560,  y: 170,  face: 'west' },
        { key: 'props/town-inn-saw',     x: -440, y: 560,  face: 'north' },
        { key: 'props/village-hut-red',  x: 440,  y: 560,  face: 'north' },
        { key: 'props/village-hut-slate', x: -540, y: -565, face: 'south' },
        { key: 'props/village-hut-red',  x: 540,  y: -565, face: 'south' },
      ],
      stalls: [
        { key: 'props/town-stall-produce', x: -245, y: -95, face: 'east' },
        { key: 'props/town-stall-goods',   x: -245, y: 95,  face: 'east' },
        { key: 'props/town-stall-cloth',   x: 245,  y: -95, face: 'west' },
        { key: 'props/town-stall-produce', x: 245,  y: 95,  face: 'west' },
      ],
      benches: [
        { x: -120, y: 210, face: 'north' },
        { x: 110,  y: 210, face: 'north' },
        { x: -165, y: 40,  face: 'east' },
        { x: 165,  y: 40,  face: 'west' },
        { x: -130, y: -220, face: 'south' },
        { x: 130,  y: -220, face: 'south' },
      ],
      lamps: [
        { x: -350, y: -310 }, { x: 350, y: -310 },
        { x: -350, y: 310 },  { x: 350, y: 310 },
        { x: -155, y: -150 }, { x: 155, y: -150 },
        { x: -155, y: 330 },  { x: 155, y: 330 },
      ],
      extras: [
        { key: 'props/castle-gatehouse', x: 0, y: 820, face: 'south', scale: 1.0, gatehouse: true },
      ],
    },
    {
      id: 'silverwater', name: 'Port Silverwater', short: 'Silverwater',
      kicker: 'THE HARBOR QUAY', labelColor: '#7be3ff', labelSide: 'above',
      major: true,
      desc: 'Bustling lakeside harbor town — stone quay walls, timber piers with moored boats, waterfront warehouses, fish market stalls and a tall stone lighthouse.',
      theme: { roof: '#3d7d96', accent: '#6cd4f0', banner: 'anchor' },
      x: 18400, y: 13180,
      wallHalf: 640, wallHalfX: 640, wallHalfY: 520,
      openSides: ['south'],
      paving: { halfX: 440, halfY: 320, cornerR: 90, cell: 38 },
      gates: [
        { dir: 'north', cx: 0, half: 112 },
      ],
      fountain: { key: 'props/town-well', x: 0, y: -135 },
      campfire: { x: 165, y: -115, scale: 0.38 },
      buildings: [
        { key: 'props/town-inn-fish',      x: -335, y: -255, face: 'south' },
        { key: 'props/town-smithy',        x: 335,  y: -255, face: 'south' },
        { key: 'props/harbor-warehouse',   x: -340, y: 270,  face: 'south', scale: 1.0 },
        { key: 'props/harbor-warehouse',   x: 170,  y: 270,  face: 'south', scale: 1.0 },
        { key: 'props/harbor-lighthouse',  x: 515,  y: 410,  face: 'south', scale: 1.0, beacon: true },
        { key: 'props/village-hut-slate',  x: -455, y: 10,   face: 'east' },
        { key: 'props/village-hut-thatch', x: 455,  y: -5,   face: 'west' },
      ],
      stalls: [
        { key: 'props/town-stall-fish',  x: -155, y: 35, face: 'south' },
        { key: 'props/town-stall-fish',  x: 0,    y: 35, face: 'south' },
        { key: 'props/town-stall-goods', x: 155,  y: 35, face: 'south' },
      ],
      benches: [
        { x: -130, y: -60, face: 'north' },
        { x: 110,  y: -60, face: 'north' },
        { x: -110, y: 165, face: 'south' },
        { x: 110,  y: 165, face: 'south' },
      ],
      lamps: [
        { x: -270, y: -130 }, { x: 270, y: -130 },
        { x: -270, y: 140 },  { x: 270, y: 140 },
        { x: -440, y: 465 },  { x: 350, y: 465 },
      ],
      extras: [
        { key: 'props/stone-quay',  x: -315, y: 555, face: 'north', scale: 1.0, walkable: true },
        { key: 'props/stone-quay',  x: 315,  y: 555, face: 'north', scale: 1.0, walkable: true },
        { key: 'props/harbor-pier', x: -340, y: 745, face: 'south', scale: 1.0, fixedY: -39, harborPier: true, walkable: true },
        { key: 'props/harbor-pier', x: 0,    y: 715, face: 'south', scale: 1.0, fixedY: -39, harborPier: true, walkable: true },
        { key: 'props/harbor-pier', x: 340,  y: 705, face: 'south', scale: 1.0, fixedY: -39, harborPier: true, walkable: true },
        { key: 'props/docked-boat', x: -195, y: 815, face: 'east',  scale: 1.0, fixedY: -30 },
        { key: 'props/docked-boat', x: 170,  y: 795, face: 'west',  scale: 1.0, fixedY: -30 },
        { key: 'props/docked-boat', x: 470,  y: 780, face: 'west',  scale: 1.0, fixedY: -30 },
      ],
    },
    {
      id: 'abbey', name: "Crossroads Abbey & Wizard's Enclave", short: 'Abbey',
      kicker: 'THE ARCANE SANCTUM', labelColor: '#d4b3ff', labelSide: 'above',
      major: true,
      desc: 'Walled hilltop sanctuary and arcane enclave — grand abbey courtyard, cloister arches, study hall library, alchemy stalls and a towering stone wizard spire.',
      theme: { roof: '#5a5f9e', accent: '#b794ff', banner: 'rune' },
      x: 8450, y: 6620,
      wallHalf: 740, wallHalfX: 740, wallHalfY: 740,
      paving: { halfX: 460, halfY: 380, cornerR: 100, cell: 38 },
      gates: [
        { dir: 'south', cx: 0, half: 112 },
      ],
      fountain: { key: 'props/landmark-fountain', x: 0, y: 45 },
      campfire: { x: -185, y: 120, scale: 0.38 },
      buildings: [
        { key: 'props/grand-abbey',        x: -145, y: -425, face: 'south', scale: 1.0 },
        { key: 'props/wizard-tower',       x: 410,  y: -400, face: 'south', scale: 1.0, arcaneBeacon: true },
        { key: 'props/library-hall',       x: -455, y: 115,  face: 'east',  scale: 1.0 },
        { key: 'props/town-smithy',        x: 475,  y: 145,  face: 'west' },
        { key: 'props/village-hut-slate',  x: -420, y: 465,  face: 'north' },
        { key: 'props/village-hut-thatch', x: 425,  y: 465,  face: 'north' },
      ],
      stalls: [
        { key: 'props/town-stall-cloth',   x: -185, y: 265, face: 'north' },
        { key: 'props/town-stall-goods',   x: 0,    y: 265, face: 'north' },
        { key: 'props/town-stall-produce', x: 185,  y: 265, face: 'north' },
      ],
      benches: [
        { x: -140, y: -35, face: 'south' },
        { x: 140,  y: -35, face: 'south' },
        { x: -135, y: 145, face: 'north' },
        { x: 135,  y: 145, face: 'north' },
      ],
      lamps: [
        { x: -310, y: -230 }, { x: 255, y: -230 },
        { x: -310, y: 295 },  { x: 310, y: 295 },
        { x: -130, y: 495 },  { x: 130, y: 495 },
      ],
      extras: [
        { key: 'props/cloister-arch', x: -255, y: -155, face: 'south', scale: 1.0, arch: true },
        { key: 'props/cloister-arch', x: 25,   y: -155, face: 'south', scale: 1.0, arch: true },
        { key: 'props/cloister-arch', x: 325,  y: -105, face: 'west',  scale: 1.0, arch: true },
        { key: 'props/cloister-arch', x: 325,  y: 115,  face: 'west',  scale: 1.0, arch: true },
      ],
    },
    {
      id: 'wayfarer_inn', name: "Wayfarer's Crossroads Inn", short: 'Wayfarer Inn',
      kicker: 'ROADSIDE TAVERN & STABLES', labelColor: '#ffd98a', labelSide: 'above',
      hamlet: true, unwalled: true,
      desc: 'Cozy timber roadside inn along the East Highway — warm hearth tavern, timber stables, fenced paddock, signpost fork and traveller campfire.',
      theme: { roof: '#b55a3c', accent: '#f0b85a', banner: 'saw' },
      x: 15350, y: 7450,
      wallHalf: 460, wallHalfX: 460, wallHalfY: 380,
      paving: { halfX: 245, halfY: 185, cornerR: 75, cell: 38 },
      gates: [],
      campfire: { x: 10, y: 95, scale: 0.4 },
      trails: [
        [[14500, 7920], [14980, 7740], [15350, 7560], [15740, 7740], [15800, 7980]],
      ],
      buildings: [
        { key: 'props/town-inn-saw',       x: -160, y: -155, face: 'south', scale: 1.12 },
        { key: 'props/roadside-stables',   x: 205,  y: -140, face: 'south', scale: 1.05 },
        { key: 'props/village-hut-thatch', x: -320, y: 120,  face: 'east',  scale: 0.96 },
      ],
      stalls: [
        { key: 'props/town-stall-produce', x: -165, y: 150, face: 'north' },
      ],
      benches: [
        { x: -65, y: 80, face: 'east' },
        { x: 95,  y: 80, face: 'west' },
      ],
      lamps: [
        { x: -200, y: 20 },  { x: 180, y: 20 },
        { x: -115, y: 240 }, { x: 115, y: 240 },
      ],
      extras: [
        { key: 'props/signpost',       x: 0,    y: 315, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',     x: 265,  y: 65,  face: 'south', scale: 0.9 },
        { key: 'props/wood-fence',     x: 375,  y: 65,  face: 'south', scale: 0.9 },
        { key: 'props/wood-fence',     x: 265,  y: 235, face: 'south', scale: 0.9 },
        { key: 'props/wood-fence',     x: 375,  y: 235, face: 'south', scale: 0.9 },
        { key: 'props/wood-fence',     x: 425,  y: 150, face: 'east',  scale: 0.9 },
        { key: 'props/hay-bale',       x: 330,  y: 125, face: 'south', scale: 0.85 },
        { key: 'props/trough',         x: 255,  y: 145, face: 'east',  scale: 0.9 },
        { key: 'props/abandoned-cart', x: -265, y: 265, face: 'east',  scale: 0.82 },
      ],
    },
    {
      id: 'frostpeak_camp', name: 'Frostpeak Mining Camp', short: 'Frostpeak Camp',
      kicker: 'NORTHERN ORE WORKS', labelColor: '#b8e0ff', labelSide: 'below',
      hamlet: true, unwalled: true, noCobbles: true,
      desc: 'Rugged highland mining camp nestled under the Frostpeak cliffs — timber minehead tower, roaring stone smelting furnace, ore carts, smithy and miner shacks.',
      theme: { roof: '#6c8098', accent: '#9cc8f0', banner: 'crown' },
      x: 17200, y: 1280,
      wallHalf: 440, wallHalfX: 440, wallHalfY: 360,
      gates: [],
      campfire: { x: 20, y: 115, scale: 0.4 },
      trails: [
        [[16600, 1680], [16950, 1520], [17200, 1340]],
        [[17200, 1340], [17680, 1560], [18100, 1775]],
      ],
      buildings: [
        { key: 'props/minehead-frame',    x: -175, y: -125, face: 'south', scale: 1.08 },
        { key: 'props/smelting-furnace',  x: 145,  y: -135, face: 'south', scale: 1.06 },
        { key: 'props/town-smithy',       x: -295, y: 135,  face: 'east',  scale: 1.0 },
        { key: 'props/village-hut-slate', x: 295,  y: 125,  face: 'west',  scale: 0.92 },
      ],
      stalls: [
        { key: 'props/town-stall-goods', x: 15, y: -175, face: 'south' },
      ],
      benches: [
        { x: -65, y: 120, face: 'east' },
        { x: 105, y: 120, face: 'west' },
      ],
      lamps: [
        { x: -165, y: 65 },  { x: 165, y: 65 },
        { x: -100, y: 255 }, { x: 100, y: 255 },
      ],
      extras: [
        { key: 'props/brazier',        x: 145,  y: -45, face: 'south', scale: 0.44, fire: 'brazier' },
        { key: 'props/brazier',        x: -175, y: 15,  face: 'south', scale: 0.42, fire: 'brazier' },
        { key: 'dungeons/mine_cart',   x: -55,  y: -10, face: 'east',  scale: 1.0 },
        { key: 'dungeons/mine_cart',   x: 45,   y: -35, face: 'south', scale: 1.0 },
        { key: 'dungeons/ore_heap',    x: -280, y: -25, face: 'south', scale: 1.15 },
        { key: 'dungeons/ore_heap',    x: 280,  y: -55, face: 'south', scale: 1.15 },
        { key: 'props/abandoned-cart', x: 175,  y: 235, face: 'west',  scale: 0.85 },
        { key: 'props/signpost',       x: -15,  y: 295, face: 'south', scale: 0.9 },
      ],
    },
    {
      id: 'mirebog_watchpost', name: 'Mirebog Watchpost', short: 'Mirebog Post',
      kicker: 'THE SWAMP STILTS', labelColor: '#8fe6a8', labelSide: 'above',
      hamlet: true, unwalled: true, noCobbles: true,
      desc: 'Raised timber stilt outpost on the Mirebog swamp edge — torchlit palisade, rickety boardwalk bridge, stilt watch-hut and marsh alchemy shack.',
      theme: { roof: '#467a62', accent: '#7ce0a0', banner: 'fish' },
      x: 4550, y: 11500,
      wallHalf: 420, wallHalfX: 420, wallHalfY: 360,
      gates: [],
      campfire: { x: 0, y: 45, scale: 0.38 },
      trails: [
        [[6000, 13350], [5450, 12650], [4950, 12000], [4550, 11680]],
      ],
      buildings: [
        { key: 'props/stilt-hut',         x: -165, y: -115, face: 'south', scale: 1.06 },
        { key: 'props/village-hut-slate', x: 185,  y: -110, face: 'south', scale: 0.96 },
        { key: 'props/watchtower',        x: -250, y: 130,  face: 'east',  scale: 0.88 },
      ],
      stalls: [
        { key: 'props/town-stall-cloth', x: 195, y: 125, face: 'west' },
      ],
      benches: [
        { x: -70, y: 45, face: 'east' },
      ],
      lamps: [
        { x: -135, y: 175 }, { x: 135, y: 175 },
      ],
      extras: [
        { key: 'props/harbor-pier', x: 0,    y: 265,  face: 'south', scale: 0.95, walkable: true },
        { key: 'props/wood-fence',  x: -260, y: -255, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: -130, y: -255, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: 0,    y: -255, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: 130,  y: -255, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: 260,  y: -255, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: -335, y: -120, face: 'east',  scale: 0.95 },
        { key: 'props/wood-fence',  x: -335, y: 20,   face: 'east',  scale: 0.95 },
        { key: 'props/wood-fence',  x: 335,  y: -120, face: 'west',  scale: 0.95 },
        { key: 'props/wood-fence',  x: 335,  y: 20,   face: 'west',  scale: 0.95 },
        { key: 'props/brazier',     x: -85,  y: 210,  face: 'south', scale: 0.45, fire: 'brazier' },
        { key: 'props/brazier',     x: 85,   y: 210,  face: 'south', scale: 0.45, fire: 'brazier' },
        { key: 'props/brazier',     x: -265, y: -210, face: 'south', scale: 0.42, fire: 'brazier' },
        { key: 'props/brazier',     x: 265,  y: -210, face: 'south', scale: 0.42, fire: 'brazier' },
        { key: 'props/drying-rack', x: 255,  y: 225,  face: 'north', scale: 0.95 },
        { key: 'props/signpost',    x: 105,  y: 295,  face: 'south', scale: 0.88 },
      ],
    },
    {
      id: 'oldwood_fort', name: 'Oldwood Border Fort', short: 'Oldwood Fort',
      kicker: 'THE FOREST PASS WATCH', labelColor: '#e8c488', labelSide: 'above',
      hamlet: true,
      desc: 'Half-ruined stone watch-fort guarding the Oldwood forest pass — broken battlements, tall stone watchtower, guardhouse, ruined barracks and courtyard fire.',
      theme: { roof: '#8a5240', accent: '#d8a65a', banner: 'crown' },
      x: 7300, y: 1900,
      wallHalf: 440, wallHalfX: 440, wallHalfY: 420,
      openSides: ['south', 'east'],
      cornerTowers: ['NW', 'NE', 'SW'],
      paving: { halfX: 250, halfY: 215, cornerR: 70, cell: 38 },
      gates: [],
      campfire: { x: 25, y: 55, scale: 0.42 },
      trails: [
        [[7300, 2320], [7150, 2650], [6900, 2900]],
        [[7740, 1900], [8400, 2350], [8700, 2900]],
      ],
      buildings: [
        { key: 'props/watchtower',         x: -225, y: -210, face: 'south', scale: 1.0 },
        { key: 'props/town-guardhouse',    x: 175,  y: -215, face: 'south', scale: 1.0 },
        { key: 'props/village-hut-ruined', x: -235, y: 165,  face: 'east',  scale: 1.0 },
      ],
      stalls: [],
      benches: [
        { x: -75, y: 55, face: 'east' },
        { x: 115, y: 55, face: 'west' },
      ],
      lamps: [
        { x: -160, y: -120 }, { x: 160, y: -120 },
        { x: -160, y: 185 },  { x: 160, y: 185 },
      ],
      extras: [
        { key: 'props/ruin-wall-long',   x: 420,  y: -155, face: 'east',  scale: 0.95 },
        { key: 'props/ruin-wall-low',    x: 420,  y: 185,  face: 'east',  scale: 0.95 },
        { key: 'props/ruin-wall-low',    x: -230, y: 405,  face: 'south', scale: 0.95 },
        { key: 'props/ruin-wall-corner', x: 395,  y: 385,  face: 'south', scale: 0.95 },
        { key: 'props/brazier',          x: -105, y: 395,  face: 'south', scale: 0.46, fire: 'brazier' },
        { key: 'props/brazier',          x: 115,  y: 395,  face: 'south', scale: 0.46, fire: 'brazier' },
        { key: 'props/brazier',          x: 390,  y: -10,  face: 'east',  scale: 0.44, fire: 'brazier' },
        { key: 'props/abandoned-cart',   x: 245,  y: 235,  face: 'west',  scale: 0.85 },
        { key: 'props/signpost',         x: 145,  y: 455,  face: 'south', scale: 0.9 },
      ],
    },

  ];

  // Ruin yards scattered through Whispering Woods. Rectangles in tile
  // coordinates (inclusive). Each yard is a compact landmark: a flagstone pad
  // with a broken back facade of wall fragments and two gate pillars; the front
  // (south edge) is open so chests sit in the yard and players can kite freely
  // through the wall gaps.
  RS.BUILDINGS = [
    { name: 'THE OSSUARY',  x0: 139, y0: 191, x1: 146, y1: 197, floor: RS.TILE.CONCRETE, doors: [] },
    { name: 'WIZARD TOWER', x0: 31,  y0: 80,  x1: 38,  y1: 86,  floor: RS.TILE.CONCRETE, doors: [] },
    { name: 'HAUNTED MILL', x0: 231, y0: 50,  x1: 238, y1: 56,  floor: RS.TILE.GRATE, doors: [] },
    { name: 'RUINED CHAPEL', x0: 264, y0: 178, x1: 271, y1: 184, floor: RS.TILE.CONCRETE, doors: [] },
    { name: 'RELIQUARY',    x0: 299, y0: 74,  x1: 306, y1: 80,  floor: RS.TILE.CONCRETE, doors: [] },
  ];

  // ------------------------------------- cave / crypt / mine entrances & trails
  // Eight dungeon entrances spread across the biome regions: two mines, two
  // crypts and four caves (matching the world-map dungeon markers: Frostpeak
  // Mine, Stone Mine, Haven Crypts, Stilt Crypt, Spider Den, Gloomfang Cave,
  // Sunken Hollow and Silverwater Grotto). Each entrance is a far-visible
  // landmark reachable by a dirt trail that branches off the lane network, and
  // walking up to it and pressing interact steps into its interior dungeon.
  // `kind` drives the reused, tinted art-pack mouth (mine adit, crypt doorway,
  // cave mouth); `trail` is a polyline starting on an existing lane and ending
  // at the entrance; `difficulty` sets the interior danger tier; `hallRoster`,
  // `galleryRoster` and `sanctumRoster` are the three room camps (guard hall,
  // vault gallery, boss sanctum guards); `boss` is the dungeon boss placed in
  // the final sanctum room (always promoted to boss rank for boss-tier loot).
  // Loot is laid out across the three rooms: the hall holds smashables and
  // crates, the gallery a locked vault locker plus a hidden key stash, and the
  // sanctum two locked vault lockers, a wreck and the boss-room key stash.
  RS.DUNGEON_LOOT = [
    // Guard hall (south room around the exit gate).
    { type: 'crate',    x: 330,  y: 1610 },
    { type: 'barrel',   x: 500,  y: 1640 },
    { type: 'barrel',   x: 2010, y: 1440 },
    { type: 'cratebox', x: 1910, y: 1640 },
    { type: 'crate',    x: 2070, y: 1340 },
    // Vault gallery (middle room behind the first doorway).
    { type: 'locker',   x: 380,  y: 870,  locked: true },
    { type: 'crate',    x: 2010, y: 880  },
    { type: 'wreck',    x: 470,  y: 1080 },
    { type: 'barrel',   x: 1890, y: 1080 },
    { type: 'cratebox', x: 1640, y: 1080 },
    { type: 'keycache', x: 2070, y: 1090 },
    // Boss sanctum (north room behind the second doorway).
    { type: 'locker',   x: 520,  y: 450,  locked: true },
    { type: 'locker',   x: 1880, y: 450,  locked: true },
    { type: 'wreck',    x: 560,  y: 690  },
    { type: 'crate',    x: 1710, y: 690  },
    { type: 'cratebox', x: 1760, y: 500  },
    { type: 'crate',    x: 770,  y: 440  },
    { type: 'keycache', x: 2100, y: 560  },
  ];

  RS.DUNGEONS = [
    {
      id: 'frostpeak_mine', floors: 3, name: 'Frostpeak Mine', short: 'Frostpeak', kind: 'mine', biome: 'highlands',
      difficulty: 'mid', glow: '#ffb066', clearR: 230, x: 20300, y: 3000,
      trail: [[19500, 2500], [19900, 2700], [20300, 3000]],
      hallRoster: [{ type: 'goblin', count: 2 }, { type: 'raider', count: 1 }],
      galleryRoster: [{ type: 'skeleton', count: 1 }, { type: 'goblin', count: 2 }],
      sanctumRoster: [{ type: 'cultist', count: 1 }, { type: 'golem', count: 1 }],
      boss: 'goblin_warlord',
    },
    {
      id: 'haven_crypts', floors: 3, name: 'Haven Crypts', short: 'Haven Crypts', kind: 'crypt', biome: 'ruins',
      difficulty: 'mid', glow: '#d8b8ff', clearR: 230, x: 13300, y: 10100,
      trail: [[10500, 11750], [11700, 11100], [12700, 10600], [13300, 10100]],
      hallRoster: [{ type: 'skeleton', count: 2 }, { type: 'cultist', count: 1 }],
      galleryRoster: [{ type: 'wraith', count: 2 }, { type: 'skeleton', count: 1 }],
      sanctumRoster: [{ type: 'skeleton', count: 1 }, { type: 'wraith', count: 1 }],
      boss: 'lich',
    },
    {
      id: 'sunken_hollow', floors: 3, name: 'Sunken Hollow', short: 'Sunken', kind: 'cave', biome: 'mirebog',
      difficulty: 'hot', glow: '#ffd98a', clearR: 230, x: 2600, y: 12200,
      trail: [[6000, 13350], [4600, 13150], [3400, 12850], [2600, 12200]],
      hallRoster: [{ type: 'zombie', count: 2 }, { type: 'spider', count: 1 }],
      galleryRoster: [{ type: 'spider', count: 2 }, { type: 'wraith', count: 1 }],
      sanctumRoster: [{ type: 'cultist', count: 1 }, { type: 'spider', count: 1 }],
      boss: 'elder_treant',
    },
    {
      id: 'silverwater_grotto', floors: 2, name: 'Silverwater Grotto', short: 'Grotto', kind: 'cave', biome: 'shore',
      difficulty: 'mid', glow: '#7fd4ff', clearR: 230, x: 16000, y: 15350,
      trail: [[15600, 14800], [15800, 15050], [16000, 15350]],
      hallRoster: [{ type: 'spider', count: 2 }, { type: 'raider', count: 1 }],
      galleryRoster: [{ type: 'cultist', count: 1 }, { type: 'wraith', count: 1 }, { type: 'spider', count: 1 }],
      sanctumRoster: [{ type: 'cultist', count: 1 }, { type: 'skeleton', count: 1 }],
      boss: 'wolf_matriarch',
    },
    {
      id: 'stone_mine', floors: 2, name: 'Stone Mine', short: 'Stone Mine', kind: 'mine', biome: 'pines',
      difficulty: 'mid', glow: '#ffb066', clearR: 230, x: 5600, y: 2800,
      trail: [[4620, 5120], [5000, 4300], [5350, 3500], [5600, 2800]],
      hallRoster: [{ type: 'goblin', count: 2 }, { type: 'raider', count: 1 }],
      galleryRoster: [{ type: 'goblin', count: 1 }, { type: 'cultist', count: 1 }, { type: 'skeleton', count: 1 }],
      sanctumRoster: [{ type: 'golem', count: 1 }, { type: 'goblin', count: 1 }],
      boss: 'goblin_warlord',
    },
    {
      id: 'spider_den', floors: 2, name: 'Spider Den', short: 'Spider Den', kind: 'cave', biome: 'pines',
      difficulty: 'mid', glow: '#8fe4b0', clearR: 230, x: 9500, y: 1400,
      trail: [[11930, 1800], [11200, 1600], [10400, 1480], [9800, 1430], [9500, 1400]],
      hallRoster: [{ type: 'spider', count: 2 }, { type: 'goblin', count: 1 }],
      galleryRoster: [{ type: 'spider', count: 2 }, { type: 'wraith', count: 1 }],
      sanctumRoster: [{ type: 'spider', count: 1 }, { type: 'raider', count: 1 }],
      boss: 'lich',
    },
    {
      id: 'stilt_crypt', floors: 3, name: 'Stilt Crypt', short: 'Stilt Crypt', kind: 'crypt', biome: 'mirebog',
      difficulty: 'mid', glow: '#d8b8ff', clearR: 230, x: 7850, y: 11800,
      trail: [[7600, 12250], [7460, 12080], [7650, 11960], [7850, 11800]],
      hallRoster: [{ type: 'zombie', count: 2 }, { type: 'wraith', count: 1 }],
      galleryRoster: [{ type: 'wraith', count: 1 }, { type: 'cultist', count: 1 }, { type: 'zombie', count: 1 }],
      sanctumRoster: [{ type: 'golem', count: 1 }, { type: 'skeleton', count: 1 }],
      boss: 'elder_treant',
    },
    {
      id: 'gloomfang_cave', floors: 3, name: 'Gloomfang Cave', short: 'Gloomfang', kind: 'cave', biome: 'highlands',
      difficulty: 'hot', glow: '#c8a2ff', clearR: 230, x: 15900, y: 4800,
      trail: [[15040, 3600], [15300, 4000], [15650, 4350], [15900, 4800]],
      hallRoster: [{ type: 'raider', count: 2 }, { type: 'goblin', count: 1 }],
      galleryRoster: [{ type: 'goblin', count: 1 }, { type: 'cultist', count: 1 }, { type: 'skeleton', count: 1 }],
      sanctumRoster: [{ type: 'cultist', count: 1 }, { type: 'golem', count: 1 }],
      boss: 'wolf_matriarch',
    },
    // ---- Multi-floor Arcane Towers (same dungeon entrance system)
    {
      id: 'watchspire_tower', floors: 3, name: 'Watchspire Tower', short: 'Watchspire', kind: 'tower', biome: 'highlands',
      difficulty: 'mid', glow: '#b894ff', clearR: 230, x: 14800, y: 4200,
      trail: [[14100, 4600], [14500, 4400], [14800, 4200]],
      hallRoster: [{ type: 'cultist', count: 2 }, { type: 'skeleton', count: 2 }],
      galleryRoster: [{ type: 'wraith', count: 2 }, { type: 'cultist', count: 2 }],
      sanctumRoster: [{ type: 'golem', count: 1 }, { type: 'wraith', count: 2 }],
      boss: 'lich',
    },
    {
      id: 'ashen_spire', floors: 3, name: 'Ashen Spire', short: 'Ashen Spire', kind: 'tower', biome: 'ruins',
      difficulty: 'hot', glow: '#ff9670', clearR: 230, x: 11200, y: 8400,
      trail: [[10600, 8800], [10900, 8600], [11200, 8400]],
      hallRoster: [{ type: 'raider', count: 2 }, { type: 'cultist', count: 2 }],
      galleryRoster: [{ type: 'golem', count: 1 }, { type: 'cultist', count: 2 }, { type: 'wraith', count: 1 }],
      sanctumRoster: [{ type: 'golem', count: 2 }, { type: 'cultist', count: 1 }],
      boss: 'goblin_warlord',
    },
    // ---- Key-Gated Endgame Raid Entrances (OSRS Raids / Diablo Ubers)
    {
      id: 'dread_spire_raid', floors: 2, isRaid: true, raidKey: 'spire_raid_key',
      name: 'Dread Spire Raid', short: 'Dread Spire', kind: 'tower', biome: 'ruins',
      difficulty: 'hot', glow: '#ff4fd8', clearR: 250, x: 17400, y: 7600,
      trail: [[16700, 7900], [17100, 7750], [17400, 7600]],
      hallRoster: [{ type: 'cultist', count: 3 }, { type: 'wraith', count: 2 }],
      galleryRoster: [{ type: 'wraith', count: 3 }, { type: 'golem', count: 1 }],
      sanctumRoster: [{ type: 'cultist', count: 2 }, { type: 'wraith', count: 2 }],
      boss: 'dread_archon',
    },
    {
      id: 'obsidian_forge_raid', floors: 2, isRaid: true, raidKey: 'forge_raid_key',
      name: 'Obsidian Forge Raid', short: 'Obsidian Forge', kind: 'mine', biome: 'highlands',
      difficulty: 'hot', glow: '#ff7b3b', clearR: 250, x: 18600, y: 1800,
      trail: [[18000, 2200], [18300, 2000], [18600, 1800]],
      hallRoster: [{ type: 'goblin', count: 3 }, { type: 'golem', count: 1 }],
      galleryRoster: [{ type: 'golem', count: 2 }, { type: 'cultist', count: 2 }],
      sanctumRoster: [{ type: 'golem', count: 2 }, { type: 'skeleton', count: 2 }],
      boss: 'obsidian_behemoth',
    },
    {
      id: 'sovereign_vault_raid', floors: 2, isRaid: true, raidKey: 'abyssal_seal_key',
      name: "Sovereign's Vault Raid", short: 'Sovereign Vault', kind: 'crypt', biome: 'mirebog',
      difficulty: 'hot', glow: '#6dffb3', clearR: 250, x: 4200, y: 14600,
      trail: [[4800, 14100], [4500, 14350], [4200, 14600]],
      hallRoster: [{ type: 'skeleton', count: 3 }, { type: 'wraith', count: 2 }],
      galleryRoster: [{ type: 'wraith', count: 3 }, { type: 'cultist', count: 2 }],
      sanctumRoster: [{ type: 'golem', count: 1 }, { type: 'wraith', count: 3 }],
      boss: 'abyssal_sovereign',
    },
  ];
  // Existing cave-entrance systems (trails, prop clearing, key stashes, minimap
  // markers) read RS.CAVE_ENTRANCES; the dungeon table now feeds them.
  RS.CAVE_ENTRANCES = RS.DUNGEONS;

  // -------------------------------------------- far-visible landmarks
  // Ruined watchtowers, giant dead trees, lit shrines and smoke-pluming signal
  // fires. Each landmark is assembled from reused art-pack props and has a
  // `trail` that branches off the road network and leads travellers to it.
  RS.LANDMARKS = [
    { id: 'tower_frostpeak', kind: 'tower', name: 'Frostpeak Watchtower', x: 17600, y: 2500, clearR: 230,
      trail: [[16600, 1680], [17100, 2100], [17600, 2500]] },
    { id: 'tower_oldwood', kind: 'tower', name: 'Oldwood Watchtower', x: 4600, y: 1500, clearR: 230,
      trail: [[3400, 1100], [3900, 1300], [4600, 1500]] },
    { id: 'tower_haven', kind: 'tower', name: 'Haven Watchtower', x: 13100, y: 8900, clearR: 230,
      trail: [[13200, 7950], [13200, 8500], [13100, 8900]] },
    { id: 'tree_drowned', kind: 'dead_tree', name: 'The Drowned Titan', x: 4300, y: 12700, clearR: 300,
      trail: [[5200, 13550], [4850, 13150], [4300, 12700]] },
    { id: 'tree_grey', kind: 'dead_tree', name: 'The Grey Titan', x: 16900, y: 15120, clearR: 300,
      trail: [[16400, 14920], [16900, 15120]] },
    { id: 'shrine_dawn', kind: 'shrine', name: 'Shrine of the Dawn', x: 14600, y: 2700, glow: '#ffd98a', clearR: 220,
      trail: [[14200, 1700], [14600, 2200], [14600, 2700]] },
    { id: 'shrine_marsh', kind: 'shrine', name: 'Shrine of the Marsh', x: 7600, y: 10200, glow: '#9fe6b8', clearR: 220,
      trail: [[8000, 10400], [7600, 10200]] },
    { id: 'shrine_lake', kind: 'shrine', name: 'Shrine of the Lake', x: 18500, y: 15500, glow: '#ffe3a0', clearR: 220,
      trail: [[18500, 15180], [18500, 15500]] },
    { id: 'fire_frostpeak', kind: 'signal_fire', name: 'Frostpeak Signal Fire', x: 15930, y: 3570, clearR: 180 },
    { id: 'fire_silverwater', kind: 'signal_fire', name: 'Silverwater Signal Fire', x: 17883, y: 15274, clearR: 180 },
    { id: 'fire_mirefen', kind: 'signal_fire', name: 'Mirefen Signal Fire', x: 7933, y: 13182, clearR: 180 },
    { id: 'windmill_millhill', kind: 'windmill', name: 'Millhill Windmill', x: 11250, y: 7450, clearR: 250,
      trail: [[11750, 7750], [11500, 7600], [11250, 7450]] },
    { id: 'abbey_ruin_dusk', kind: 'abbey_ruin', name: 'Shattered Abbey Arch', x: 18450, y: 10300, clearR: 260,
      trail: [[18950, 10600], [18700, 10450], [18450, 10300]] },
    { id: 'lighthouse_silverwater', kind: 'lighthouse', name: 'Silverwater Point Lighthouse', x: 19980, y: 14450, clearR: 240,
      trail: [[19550, 14950], [19820, 14700], [19980, 14450]] },
  ];

  // Signpost-style crossroads markers where lanes fork. Each is a tinted
  // timber post with two arrow boards, turned so the boards point along the
  // two lanes meeting at the fork. `sign` gives the destination words painted
  // on the boards (first = left/upper board, second = right/lower board).
  RS.CROSSROADS = [
    { name: 'Drop Point', x: 12040, y: 8250, sign: ['Moon Gate', 'River Bridge'] },
    { name: 'East Bridge', x: 5488, y: 5958, sign: ['Westwood', 'Lumber'] },
    { name: 'West Bridge', x: 4784, y: 5960, sign: ['Lumber', 'Wizard Tower'] },
    { name: 'North Fork', x: 11760, y: 1800, sign: ['Haunted Mill', 'Reliquary'] },
    { name: 'East Fork', x: 21520, y: 7870, sign: ['Emberwatch', 'Ruined Chapel'] },
    { name: 'South Fork', x: 11330, y: 11750, sign: ['Ashen Gate', 'Ossuary'] },
    { name: 'Lumber Fork', x: 3690, y: 3500, sign: ['Oldwood Gate', 'Wizard Tower'] },
    { name: 'Mill Fork', x: 14820, y: 3720, sign: ['Haunted Mill', 'Wolf Matriarch'] },
    { name: 'Chapel Fork', x: 19456, y: 11736, sign: ['Duskwood Gate', 'Emberwatch'] },
    { name: 'Stilt Fork', x: 11514, y: 10894, sign: ['Stilt Village', 'Mirefen Gate'] },
  ];

  // Winding tributary creeks feeding the Whispering Woods river and Silverwater
  // lake. Each creek is an impassable stream channel crossed by wooden
  // footbridges where a lane or trail meets it. `halfWidth` is the blocked
  // water channel; `shore` is the muddy bank band. `bridges` carry the crossing
  // point, the lane heading (angle = atan2(dy, dx) along the road) and deck size.
  RS.CREEKS = [
    {
      id: 'toll', name: 'Toll Creek', halfWidth: 52, shore: 26,
      points: [
        [16800, 900], [16300, 1300], [16100, 1600], [16050, 1900],
        [15500, 2400], [14980, 2720], [14450, 3600], [13000, 4650],
        [11750, 5050], [10400, 5400], [9000, 5700], [7600, 5500],
        [6500, 5000], [5800, 5120],
      ],
      bridges: [
        { x: 16086, y: 1684, angle: -0.0083, length: 150, width: 120 }, // Reliquary Road
        { x: 14991, y: 2713, angle: 0.6747,  length: 150, width: 120 }, // Mill Road
        { x: 11750, y: 5050, angle: -1.5247, length: 150, width: 120 }, // North lane
      ],
    },
    {
      id: 'fen', name: 'Fen Brook', halfWidth: 52, shore: 26,
      points: [
        [600, 14000], [2200, 13750], [3800, 13550], [4750, 13500],
        [4900, 13193], [5100, 12950], [5400, 12300], [5550, 11400],
        [5750, 10600], [5860, 10150],
      ],
      bridges: [
        { x: 4900, y: 13193, angle: -2.9987, length: 150, width: 120 }, // Sunken Hollow trail
      ],
    },
    {
      id: 'silver', name: 'Silver Run', halfWidth: 52, shore: 26,
      points: [
        [21900, 11800], [21200, 12300], [20700, 12800], [20350, 13350],
        [19700, 13650], [19050, 13760], [18800, 14000],
      ],
      bridges: [
        { x: 20318.5, y: 13364.6, angle: 1.349, length: 150, width: 120 }, // Duskwood Road
      ],
    },
  ];

  // Roadside points of interest tucked along lanes, clearings and shores.
  // `kind`: cart (abandoned cart), arch (stone arch), pasture (fenced pen
  // with hay and trough), dock (fishing dock), lookout (hilltop lookout ruin).
  // Placement keeps each well clear of lanes so the prop flanks the road and
  // the approach stays walkable.
  RS.POIS = [
    // Abandoned carts beside the lanes.
    { kind: 'cart', name: 'Abandoned Cart', x: 13080, y: 8150, rot: 0.35 },
    { kind: 'cart', name: 'Abandoned Cart', x: 8920, y: 8410, rot: -0.6 },
    { kind: 'cart', name: 'Abandoned Cart', x: 16350, y: 8190, rot: 0.15 },
    { kind: 'cart', name: 'Abandoned Cart', x: 18900, y: 11730, rot: 0.9 },
    { kind: 'cart', name: 'Abandoned Cart', x: 6220, y: 6000, rot: 1.05 },
    // Stone arches spanning the roads (walk-through gateways with stone piers
    // flanking the lane). `rot` turns the span across the road direction.
    { kind: 'arch', name: 'Old Stone Arch', x: 14020, y: 7926, rot: 1.5477 },
    { kind: 'arch', name: 'Old Stone Arch', x: 8100, y: 7966, rot: -1.1468 },
    { kind: 'arch', name: 'Old Stone Arch', x: 11745, y: 5420, rot: 0.0461 },
    { kind: 'arch', name: 'Old Stone Arch', x: 18500, y: 8013, rot: -1.592 },
    // Fenced pasture pens near the towns and lanes, each with a short spur
    // trail to the road network.
    { kind: 'pasture', name: 'Lumber Pasture', x: 4150, y: 3830, rot: 0.1,
      trail: [[3800, 4200], [3900, 3980], [4019, 3817]] },
    { kind: 'pasture', name: 'Stilt Pasture', x: 7400, y: 11680, rot: -0.08,
      trail: [[7150, 12062], [7180, 11700], [7268, 11691]] },
    { kind: 'pasture', name: 'Spawn Pasture', x: 13600, y: 8170, rot: 0.05,
      trail: [[13400, 7945], [13430, 8010], [13445, 8090], [13468, 8163]] },
    // Fishing docks on the lake and river shore. The anchor sits at the water's
    // edge and the pier extends over the water along local -X (so rot points
    // the pier toward the water). Trail ends at the shore landing steps.
    { kind: 'dock', name: 'Silverwater Dock', x: 18500, y: 14830, rot: 1.5708,
      trail: [[18500, 15180], [18500, 14830]] },
    { kind: 'dock', name: 'Riverbank Dock', x: 4690, y: 8000, rot: 3.1416,
      trail: [[5032, 5522], [4750, 5900], [4650, 6400], [4500, 7000], [4600, 7600], [4690, 8000]] },
    // Hilltop lookout ruins with spur trails climbing to them. The trails end
    // just outside the ruin footprint so the approach stays walkable.
    { kind: 'lookout', name: 'Frostpeak Lookout', x: 16600, y: 2400, rot: 0.2,
      trail: [[16086, 1684], [16380, 2050], [16420, 2320]] },
    { kind: 'lookout', name: 'Oldwood Lookout', x: 6900, y: 2900, rot: -0.15,
      trail: [[3500, 1780], [4100, 1650], [4700, 1750], [5600, 2200], [6700, 2860]] },
  ];

  // Hedged farm fields beside the towns and lanes: a thick hedge rings each
  // rectangle with a gate opening on one side facing its spur trail. `rx`/`ry`
  // are half extents along local X/Z; `gate` names the open side.
  RS.FIELDS = [
    { id: 'lumber_wheat', name: 'Lumber Wheat Field', x: 4600, y: 2300,
      rx: 240, ry: 170, rot: 0.05, gate: 'west',
      trail: [[3500, 1780], [4200, 1750], [4250, 2100], [4360, 2290]] },
    { id: 'stilt_barley', name: 'Stilt Barley Field', x: 8030, y: 10940,
      rx: 230, ry: 160, rot: 0.6, gate: 'west',
      trail: [[8000, 10400], [7820, 10480], [7820, 10620], [7845, 10720], [7840, 10810]] },
    { id: 'wayfarer', name: 'Wayfarer Field', x: 12350, y: 9200,
      rx: 220, ry: 150, rot: 0.3, gate: 'west',
      trail: [[11663, 9200], [12140, 9135]] },
  ];

  // Impassable pine thicket walls marking biome borders and corridor edges.
  // Each polyline is walked at a fixed spacing with dense pine colliders; road
  // and trail crossings automatically leave gaps that read as natural passes.
  RS.THICKETS = [
    // Pines / highlands border wall (the Goblin Warlord road cuts a pass through it).
    { id: 'border_highlands', pts: [[9700, 4350], [10000, 3400], [10300, 2300], [10650, 900], [10750, 300]] },
    // Pines / mirebog border wall along the south-west edge of the pines.
    { id: 'border_mirebog', pts: [[5300, 7850], [4300, 8020], [3300, 8180], [2300, 8340], [1500, 8470]] },
    // Pine wall west of Lumber Village and the Oldwood road.
    { id: 'lumber_wall', pts: [[2500, 2600], [2600, 1900], [2800, 1300]] },
    // Pine wall between the Witchwood and Westwood lanes.
    { id: 'witchwood_wall', pts: [[3200, 6300], [2700, 5800]] },
  ];

  // Rocky highland cliff ridges. Each polyline is lined with mossy cliff
  // outcrops at spacing so they read as a continuous rock ridge with passes
  // at the ends (and wherever a lane skirts the ridge).
  RS.RIDGES = [
    { id: 'frostpeak_east', pts: [[17600, 3200], [18050, 4750]] },
    { id: 'highlands_south', pts: [[16900, 5900], [18350, 6080]] },
    { id: 'emberdeep_ridge', pts: [[15500, 4300], [16150, 5050]] },
    { id: 'frostpeak_mine_ridge', pts: [[20500, 3600], [21050, 5200]] },
    { id: 'north_ridge', pts: [[12300, 3000], [12650, 3700]] },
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
      hp: 40, r: 14, speed: 205, accel: 1200, turn: 9,
      sight: 440, fov: 2.4, closeSense: 80, loseTime: 3.2,
      alertRadius: 520, knockResist: 0.55, lootTier: 1,
      attack: {
        kind: 'ranged', range: 320, keepMin: 110, keepMax: 200,
        damage: 4, cooldown: 1.1, burst: 2, burstGap: 0.12, accuracy: 0.8,
        boltSpeed: 760, spread: 0.1, boltR: 3.2, glow: '#e8dcc0',
      },
    },
    zombie: {
      name: 'Hollow Zombie', kind: 'zombie',
      hp: 48, r: 15, speed: 130, accel: 700, turn: 4.5,
      sight: 340, fov: 2.4, closeSense: 96, loseTime: 4.2,
      alertRadius: 440, knockResist: 0.3, lootTier: 1,
      attack: {
        kind: 'melee', range: 78, reach: 64, windup: 0.34, cooldown: 1.4,
        damage: 10, lunge: 16, accuracy: 0.72,
      },
    },
    goblin: {
      name: 'Crypt Goblin', kind: 'goblin',
      hp: 24, r: 12, speed: 215, accel: 1600, turn: 10,
      sight: 380, fov: 2.6, closeSense: 70, loseTime: 2.8,
      alertRadius: 480, knockResist: 0.8, lootTier: 1,
      attack: {
        kind: 'melee', range: 72, reach: 60, windup: 0.2, cooldown: 0.85,
        damage: 5, lunge: 24, accuracy: 0.8,
      },
    },
    spider: {
      name: 'Giant Spider', kind: 'spider',
      hp: 26, r: 13, speed: 245, accel: 2000, turn: 11,
      sight: 340, fov: 2.8, closeSense: 78, loseTime: 2.5,
      alertRadius: 440, knockResist: 0.75, lootTier: 1,
      attack: {
        kind: 'melee', range: 72, reach: 58, windup: 0.12, cooldown: 0.55,
        damage: 4, lunge: 30, accuracy: 0.85,
      },
    },
    raider: {
      name: 'Hostile Scavenger', kind: 'raider',
      hp: 64, r: 15, speed: 192, accel: 1400, turn: 9,
      sight: 480, fov: 2.5, closeSense: 92, loseTime: 3.4,
      alertRadius: 520, knockResist: 0.6, lootTier: 2,
      attack: {
        kind: 'melee', range: 92, reach: 70, windup: 0.28, cooldown: 1.15,
        damage: 12, lunge: 18, accuracy: 0.84,
      },
    },
    wraith: {
      name: 'Hollow Wraith', kind: 'wraith',
      hp: 30, r: 13, speed: 198, accel: 1150, turn: 8,
      sight: 430, fov: 2.5, closeSense: 82, loseTime: 3.0,
      alertRadius: 520, knockResist: 0.7, lootTier: 1,
      attack: {
        kind: 'ranged', range: 380, keepMin: 150, keepMax: 250,
        damage: 5, cooldown: 1.25, burst: 2, burstGap: 0.11, accuracy: 0.82,
        boltSpeed: 690, spread: 0.085, boltR: 4, glow: '#a98cff',
      },
    },
    cultist: {
      name: 'Ash Cultist', kind: 'cultist',
      hp: 52, r: 14, speed: 198, accel: 1500, turn: 9,
      sight: 480, fov: 2.1, closeSense: 70, loseTime: 3.6,
      alertRadius: 560, knockResist: 0.5, lootTier: 2,
      attack: {
        kind: 'ranged', range: 430, keepMin: 190, keepMax: 340,
        damage: 7, cooldown: 1.5, burst: 3, burstGap: 0.13, accuracy: 0.85,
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
      uniqueDrops: ['lich_phylactery'],
      phases: [{ hpRatio: 0.5, label: 'PHASE 2: SOUL RIFT', speedMul: 1.2, cdMul: 0.78, dmgMul: 1.15, novaBolts: 6, novaColor: '#d8b4ff', summons: ['skeleton'] }],
      rankLabel: 'Mini-boss', rankColor: '#d8b4ff',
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
    // Whispering Woods bosses. Each guards a marked lair, telegraphs a heavy
    // ground slam with a long windup, and lobs secondary bolts while closing.
    goblin_warlord: {
      name: 'Goblin Warlord', kind: 'goblin_warlord', elite: true, boss: true,
      uniqueDrops: ['warlord_cleaver'],
      phases: [{ hpRatio: 0.5, label: 'PHASE 2: WARCRY', speedMul: 1.22, cdMul: 0.76, dmgMul: 1.18, novaBolts: 6, novaColor: '#ff8a4c', summons: ['goblin', 'goblin'] }],
      fxColor: '#ff8a4c',
      hp: 360, r: 24, speed: 190, accel: 1400, turn: 8,
      sight: 520, fov: 2.5, closeSense: 110, loseTime: 4.5,
      alertRadius: 620, knockResist: 0.35, lootTier: 4,
      attack: {
        kind: 'heavy', range: 350, windup: 0.95, telegraphLock: 0.62,
        radius: 110, damage: 32, cooldown: 2.5,
        secondary: {
          kind: 'ranged', range: 520, damage: 9, cooldown: 2.0,
          burst: 2, burstGap: 0.14, boltSpeed: 760, spread: 0.08, boltR: 3.8,
          glow: '#ff9a4c', accuracy: 0.88,
        },
      },
    },
    elder_treant: {
      name: 'Elder Treant', kind: 'elder_treant', elite: true, boss: true,
      uniqueDrops: ['treant_heartwood'],
      phases: [{ hpRatio: 0.5, label: 'PHASE 2: ANCIENT ROOTS', speedMul: 1.25, cdMul: 0.78, dmgMul: 1.15, novaBolts: 6, novaColor: '#9be8a4', summons: ['spider'] }],
      fxColor: '#9be8a4',
      hp: 480, r: 30, speed: 70, accel: 480, turn: 4,
      sight: 520, fov: 2.4, closeSense: 130, loseTime: 5.5,
      alertRadius: 660, knockResist: 0.2, lootTier: 4,
      attack: {
        kind: 'heavy', range: 380, windup: 1.3, telegraphLock: 0.66,
        radius: 136, damage: 38, cooldown: 3.2,
        secondary: {
          kind: 'ranged', range: 540, damage: 10, cooldown: 2.4,
          burst: 3, burstGap: 0.15, boltSpeed: 680, spread: 0.10, boltR: 4.2,
          glow: '#9be8a4', accuracy: 0.85,
        },
      },
    },
    wolf_matriarch: {
      name: 'Wolf Matriarch', kind: 'wolf_matriarch', elite: true, boss: true,
      uniqueDrops: ['matriarch_fang'],
      phases: [{ hpRatio: 0.5, label: 'PHASE 2: PACK FRENZY', speedMul: 1.22, cdMul: 0.75, dmgMul: 1.16, novaBolts: 6, novaColor: '#9cc7ff', summons: ['spider', 'spider'] }],
      fxColor: '#9cc7ff',
      hp: 400, r: 25, speed: 245, accel: 1800, turn: 10,
      sight: 560, fov: 2.6, closeSense: 120, loseTime: 4.2,
      alertRadius: 620, knockResist: 0.3, lootTier: 4,
      attack: {
        kind: 'heavy', range: 340, windup: 0.9, telegraphLock: 0.55,
        radius: 96, damage: 30, cooldown: 2.2,
        secondary: {
          kind: 'ranged', range: 480, damage: 8, cooldown: 1.8,
          burst: 2, burstGap: 0.12, boltSpeed: 840, spread: 0.07, boltR: 3.6,
          glow: '#9cc7ff', accuracy: 0.9,
        },
      },
    },
    // ---- Endgame Raid Bosses (multi-phase OSRS Raid / Diablo Uber encounters)
    dread_archon: {
      name: 'Malakor, Dread Archon', kind: 'lich', elite: true, boss: true, raidBoss: true,
      rankLabel: 'Raid Boss', rankColor: '#ff4fd8', fxColor: '#ff4fd8', bossScale: 1.38,
      hp: 980, r: 32, speed: 112, accel: 760, turn: 6.5,
      sight: 620, fov: 2.8, closeSense: 160, loseTime: 8.0,
      alertRadius: 760, knockResist: 0.55, lootTier: 4,
      uniqueDrops: ['archon_staff', 'void_mantle', 'archon_signet'],
      phases: [
        { hpRatio: 0.65, label: 'PHASE 2: VOID SURGE', speedMul: 1.22, cdMul: 0.80, dmgMul: 1.15, novaBolts: 6, novaColor: '#ff4fd8', summons: ['wraith', 'cultist'] },
        { hpRatio: 0.30, label: 'PHASE 3: CATACLYSM', speedMul: 1.40, cdMul: 0.64, dmgMul: 1.32, novaBolts: 10, novaColor: '#ff4fd8', summons: ['wraith', 'wraith'] },
      ],
      attack: {
        kind: 'heavy', range: 420, windup: 0.92, telegraphLock: 0.52,
        radius: 148, damage: 46, cooldown: 2.7,
        secondary: {
          kind: 'ranged', range: 580, damage: 13, cooldown: 1.85,
          burst: 4, burstGap: 0.12, boltSpeed: 790, spread: 0.10, boltR: 4.5,
          glow: '#ff4fd8', accuracy: 0.92,
        },
      },
    },
    obsidian_behemoth: {
      name: 'Vulkath, Obsidian Behemoth', kind: 'golem', elite: true, boss: true, raidBoss: true,
      rankLabel: 'Raid Boss', rankColor: '#ff7b3b', fxColor: '#ff7b3b', bossScale: 1.35,
      hp: 1220, r: 34, speed: 96, accel: 620, turn: 5.5,
      sight: 600, fov: 2.7, closeSense: 160, loseTime: 8.0,
      alertRadius: 760, knockResist: 0.70, lootTier: 4,
      uniqueDrops: ['obsidian_greatsword', 'behemoth_plate', 'molten_amulet'],
      phases: [
        { hpRatio: 0.65, label: 'PHASE 2: MOLTEN CRUST', speedMul: 1.24, cdMul: 0.80, dmgMul: 1.16, novaBolts: 8, novaColor: '#ff7b3b', summons: ['skeleton', 'goblin'] },
        { hpRatio: 0.30, label: 'PHASE 3: ERUPTION', speedMul: 1.42, cdMul: 0.62, dmgMul: 1.35, novaBolts: 12, novaColor: '#ff7b3b', summons: ['skeleton', 'skeleton'] },
      ],
      attack: {
        kind: 'heavy', range: 400, windup: 1.05, telegraphLock: 0.56,
        radius: 162, damage: 52, cooldown: 2.8,
        secondary: {
          kind: 'ranged', range: 540, damage: 14, cooldown: 2.1,
          burst: 3, burstGap: 0.14, boltSpeed: 720, spread: 0.11, boltR: 4.8,
          glow: '#ff7b3b', accuracy: 0.88,
        },
      },
    },
    abyssal_sovereign: {
      name: "Xal'theris, Abyssal Sovereign", kind: 'goblin_warlord', elite: true, boss: true, raidBoss: true,
      rankLabel: 'Raid Boss', rankColor: '#6dffb3', fxColor: '#6dffb3', bossScale: 1.40,
      hp: 1120, r: 30, speed: 205, accel: 1500, turn: 8.5,
      sight: 640, fov: 2.8, closeSense: 160, loseTime: 8.0,
      alertRadius: 780, knockResist: 0.60, lootTier: 4,
      uniqueDrops: ['sovereign_blade', 'sovereign_helm', 'abyssal_ring'],
      phases: [
        { hpRatio: 0.65, label: 'PHASE 2: SOUL HARVEST', speedMul: 1.18, cdMul: 0.78, dmgMul: 1.18, novaBolts: 8, novaColor: '#6dffb3', summons: ['wraith', 'skeleton'] },
        { hpRatio: 0.30, label: "PHASE 3: SOVEREIGN'S WRATH", speedMul: 1.32, cdMul: 0.62, dmgMul: 1.34, novaBolts: 12, novaColor: '#6dffb3', summons: ['wraith', 'wraith'] },
      ],
      attack: {
        kind: 'heavy', range: 400, windup: 0.88, telegraphLock: 0.50,
        radius: 144, damage: 48, cooldown: 2.3,
        secondary: {
          kind: 'ranged', range: 560, damage: 13, cooldown: 1.75,
          burst: 3, burstGap: 0.11, boltSpeed: 840, spread: 0.08, boltR: 4.3,
          glow: '#6dffb3', accuracy: 0.92,
        },
      },
    },
  };


  // Canonical boss registry for Kill Counts & Collection / Drop Log (save.js + home.js).
  RS.BOSS_LOG_DEFS = [
    {
      id: 'dread_archon', name: 'Malakor, Dread Archon', category: 'raid',
      location: 'Dread Spire Raid (Floor 2)', raidKey: 'spire_raid_key',
      color: '#ff4fd8', phases: 3,
      uniques: ['archon_staff', 'void_mantle', 'archon_signet'],
    },
    {
      id: 'obsidian_behemoth', name: 'Vulkath, Obsidian Behemoth', category: 'raid',
      location: 'Obsidian Forge Raid (Floor 2)', raidKey: 'forge_raid_key',
      color: '#ff7b3b', phases: 3,
      uniques: ['obsidian_greatsword', 'behemoth_plate', 'molten_amulet'],
    },
    {
      id: 'abyssal_sovereign', name: "Xal'theris, Abyssal Sovereign", category: 'raid',
      location: "Sovereign's Vault Raid (Floor 2)", raidKey: 'abyssal_seal_key',
      color: '#6dffb3', phases: 3,
      uniques: ['sovereign_blade', 'sovereign_helm', 'abyssal_ring'],
    },
    {
      id: 'goblin_warlord', name: 'Goblin Warlord', category: 'dungeon',
      location: 'Frostpeak / Stone / Cinder Mines, Ashen Spire & Lair',
      color: '#ff8a4c', phases: 2,
      uniques: ['warlord_cleaver'],
    },
    {
      id: 'lich', name: 'Lich of the Hollow', category: 'dungeon',
      location: 'Haven Crypts, Spider Den & Watchspire Tower',
      color: '#d8b4ff', phases: 2,
      uniques: ['lich_phylactery'],
    },
    {
      id: 'elder_treant', name: 'Elder Treant', category: 'dungeon',
      location: 'Sunken Hollow, Stilt Crypt & Ancient Grove Lair',
      color: '#9be8a4', phases: 2,
      uniques: ['treant_heartwood'],
    },
    {
      id: 'wolf_matriarch', name: 'Wolf Matriarch', category: 'dungeon',
      location: 'Silverwater Grotto & Northern Den Lair',
      color: '#9cc7ff', phases: 2,
      uniques: ['matriarch_fang'],
    },
  ];

  // Elite / champion promotion used when spawning packs. Elites get a gold name
  // plate; champions carry a rolled affix that tints their name and boosts loot.
  RS.RANK_INFO = {
    normal:    { label: '',         color: '#f1e7cf', hpMul: 1.0, dmgMul: 1.0, scale: 1.00, tierBonus: 0 },
    elite:     { label: 'Elite',    color: '#ffd166', hpMul: 1.7, dmgMul: 1.30, scale: 1.14, tierBonus: 1 },
    champion:  { label: 'Champion', color: '#ffd166', hpMul: 2.5, dmgMul: 1.50, scale: 1.28, tierBonus: 1 },
    boss:      { label: 'Boss',     color: '#ffcf40', hpMul: 1.0, dmgMul: 1.0, scale: 1.16, tierBonus: 2 },
  };

  RS.CHAMPION_AFFIXES = [
    { id: 'flame',   title: 'Flamebound',  color: '#ff8a4c', rarity: 'rare',      hpMul: 1.10, dmgMul: 1.12 },
    { id: 'frost',   title: 'Frostborn',   color: '#8fe4ff', rarity: 'rare',      hpMul: 1.10, dmgMul: 1.10 },
    { id: 'venom',   title: 'Venomous',    color: '#8fe4b0', rarity: 'uncommon',  hpMul: 1.05, dmgMul: 1.10 },
    { id: 'storm',   title: 'Stormbound',  color: '#ffe66a', rarity: 'epic',      hpMul: 1.12, dmgMul: 1.15 },
    { id: 'gilded',  title: 'Gilded',      color: '#ffd166', rarity: 'legendary', hpMul: 1.18, dmgMul: 1.15 },
  ];

  // Hand-placed pack camps scattered across Whispering Woods in open ground.
  // Index 0 is the starter camp beside the drop point; the rest rotate by seed
  // so raids vary while every pack stays in a cleared meadow, lane or landmark.
  RS.PACK_CAMPS = [
    { x: 12360, y: 8460 },  // starter camp (always pack 0)
    { x: 10100, y: 4700 },
    { x: 15600, y: 5400 },
    { x: 16800, y: 3900 },
    { x: 21000, y: 6300 },
    { x: 19800, y: 10800 },
    { x: 16800, y: 13000 },
    { x: 14000, y: 13000 },
    { x: 10800, y: 12800 },
    { x: 9300,  y: 10900 },
    { x: 7300,  y: 9000 },
    { x: 4000,  y: 7200 },
    { x: 3800,  y: 4500 },
    { x: 4200,  y: 2200 },
    { x: 1900,  y: 6500 },
    { x: 5200,  y: 12000 },
    { x: 5600,  y: 13600 },
    { x: 7600,  y: 14200 },
  ];

  // Raid population. Count = how many of each type patrol the region; packs
  // spawn clustered together so encounters feel like Diablo monster groups.
  RS.ENEMY_POPULATION = [
    { type: 'skeleton', count: 6 },
    { type: 'goblin',   count: 5 },
    { type: 'zombie',   count: 5 },
    { type: 'spider',   count: 3 },
    { type: 'raider',   count: 2 },
    { type: 'wraith',   count: 2 },
    { type: 'cultist',  count: 2 },
    { type: 'golem',    count: 1 },
    { type: 'lich',     count: 1 },
  ];
  // ==========================================================================
  // Mountains — home-grown 3D mountain ranges, craggy peaks, cliff walls,
  // rock faces, ore ledges, cairns and the Frostpeak Pass road. RS.Mountains
  // owns the terraced elevation profile (hump) that both the terrain mesh
  // (js/scene3d.js `computeHeight`/`terrainNode`) and the world layout /
  // colliders (js/world.js `_buildMountains`/`_landmarkClear`) share.
  // ==========================================================================
  RS.Mountains = (function () {
    const FOOT_PAD = 340;        // plateau shelf beyond the ridge GLB footprint
    const STEP1 = 130;           // upper shoulder drop
    const BENCH = 60;            // mid bench shelf
    const STEP2 = 110;           // lower shoulder drop to the foot
    const LOWER = 0.42;          // bench height as a fraction of the range height
    const RIDGE_FOOT_R = 236.0;  // mountain_ridge footprint_r (manifest)
    const PEAK_FOOT_R = 376.7;   // mountain_peak_snow footprint_r (manifest; peak 365.1)
    const PIECE_LEN = 960;       // mountain_ridge authored length
    const ROAD_CUT = 420;        // hump is cut to zero within this of a road
    const ROAD_CUT_FADE = 180;   // ...then eases back up over this band

    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

    // Smooth shoulder: 1 at t=0 easing to 0 at t=1 (cos^2).
    function shoulder(t) {
      if (t <= 0) return 1;
      if (t >= 1) return 0;
      const a = t * Math.PI * 0.5;
      return Math.cos(a) * Math.cos(a);
    }

    // Terraced hump profile: plateau (H) at the foot ring, an upper shoulder
    // dropping to LOWER*H, a flat bench shelf and a lower shoulder to 0.
    function humpProfile(H, foot, d) {
      if (d >= foot + STEP1 + BENCH + STEP2) return 0;
      if (d <= foot) return H;
      if (d <= foot + STEP1) return H * LOWER + (H - H * LOWER) * shoulder((d - foot) / STEP1);
      if (d <= foot + STEP1 + BENCH) return H * LOWER;
      return H * LOWER * shoulder((d - foot - STEP1 - BENCH) / STEP2);
    }

    function segDist(x, y, ax, ay, bx, by) {
      const dx = bx - ax, dy = by - ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const ex = ax + dx * t - x, ey = ay + dy * t - y;
      return Math.sqrt(ex * ex + ey * ey);
    }

    function polySegments(pts) {
      const segs = [];
      let cum = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 1) continue;
        segs.push({
          ax: a[0], ay: a[1], bx: b[0], by: b[1], l: l, start: cum,
          ux: (b[0] - a[0]) / l, uy: (b[1] - a[1]) / l
        });
        cum += l;
      }
      return { segs: segs, total: cum };
    }

    function segAt(segs, t) {
      for (let i = 0; i < segs.length; i++) {
        if (t >= segs[i].start && t < segs[i].start + segs[i].l) return segs[i];
      }
      return segs[segs.length - 1];
    }

    function pointOnPoly(segs, total, t) {
      if (t <= 0) return [segs[0].ax, segs[0].ay];
      if (t >= total) {
        const s = segs[segs.length - 1];
        return [s.bx, s.by];
      }
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (t >= s.start && t < s.start + s.l) {
          const u = (t - s.start) / s.l;
          return [s.ax + (s.bx - s.ax) * u, s.ay + (s.by - s.ay) * u];
        }
      }
      const s = segs[segs.length - 1];
      return [s.bx, s.by];
    }

    // ---- ranges: tall terraced mountain walls framing the world ------------
    // Border ranges ring the north/east/west/south rim of Whispering Woods
    // (snow-dusted across Frostpeak Foothills), with Frostpeak Ridge stepping
    // up through the highlands toward the summit.
    const RANGE_DEFS = [
      { id: 'north_wall', name: 'Frostpeak North Wall', snow: true, H: 300,
        pts: [[10450, 150], [12400, 110], [14600, 145], [16800, 110], [19000, 155], [21200, 120], [23900, 160]] },
      { id: 'east_wall', name: 'Sunward East Wall', snow: true, H: 300,
        pts: [[23900, 160], [23940, 900], [23900, 1800], [23930, 2800], [23900, 3800], [23930, 4700], [23900, 5600], [23940, 6400],
              [23900, 7000], [23930, 8000], [23900, 9000], [23930, 10000], [23900, 11000], [23930, 12000], [23900, 13000],
              [23930, 14000], [23900, 15000], [23930, 15700], [23900, 15990]] },
      { id: 'west_wall', name: 'Westwood Mountain Wall', snow: false, H: 250,
        pts: [[80, 130], [90, 1800], [80, 3600], [90, 5200], [80, 6800], [90, 8500], [80, 10200], [90, 12000], [80, 13800], [90, 15300], [80, 15880]] },
      { id: 'south_wall', name: 'Ashen Mountain Wall', snow: false, H: 240,
        pts: [[80, 15900], [2200, 15985], [4400, 15940], [6600, 15995], [8800, 15950], [11000, 15995], [13200, 15950], [15400, 15995],
              [17600, 15960], [19800, 15990], [22000, 15950], [23900, 15990]] },
      { id: 'frostpeak_west', name: 'Frostpeak Ridge', snow: true, H: 370,
        pts: [[17765, 961], [18494, 661]] },
    ];
    const PEAK_DEFS = [
      { id: 'frostpeak_summit', name: 'Frostpeak Summit', snow: true, H: 490, x: 21400, y: 2050 },
      { id: 'ember_crag', name: 'Emberpeak Crag', snow: false, H: 520, x: 18500, y: 3200 },
    ];

    function prepRange(def) {
      const pp = polySegments(def.pts);
      const len = pp.total;
      const n = Math.max(1, Math.ceil(len / PIECE_LEN));
      const pieceLen = len / n;
      const pieceScale = pieceLen / PIECE_LEN;
      const footprintReach = RIDGE_FOOT_R * pieceScale;
      const foot = footprintReach + FOOT_PAD;
      const reach = foot + STEP1 + BENCH + STEP2;
      const pieces = [];
      for (let k = 0; k < n; k++) {
        const t0 = k * pieceLen, t1 = (k + 1) * pieceLen;
        const p0 = pointOnPoly(pp.segs, len, t0);
        const p1 = pointOnPoly(pp.segs, len, t1);
        const sMid = segAt(pp.segs, Math.max(0, Math.min(len - 1e-6, (t0 + t1) * 0.5)));
        const ang = Math.atan2(sMid.uy, sMid.ux);
        pieces.push({
          k: k, x: (p0[0] + p1[0]) * 0.5, y: (p0[1] + p1[1]) * 0.5,
          sx: p0[0], sy: p0[1], ex: p1[0], ey: p1[1],
          rot: ang, scale: pieceScale
        });
      }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < pp.segs.length; i++) {
        const s = pp.segs[i];
        if (s.ax < x0) x0 = s.ax; if (s.bx < x0) x0 = s.bx;
        if (s.ay < y0) y0 = s.ay; if (s.by < y0) y0 = s.by;
        if (s.ax > x1) x1 = s.ax; if (s.bx > x1) x1 = s.bx;
        if (s.ay > y1) y1 = s.ay; if (s.by > y1) y1 = s.by;
      }
      return {
        id: def.id, name: def.name, snow: !!def.snow, H: def.H,
        pts: def.pts, segs: pp.segs, len: len, n: n,
        pieceLen: pieceLen, pieceScale: pieceScale,
        footprintReach: footprintReach, foot: foot, reach: reach,
        pieces: pieces,
        bbox: { x0: x0 - reach, y0: y0 - reach, x1: x1 + reach, y1: y1 + reach },
        model: def.snow ? 'mountains/mountain_ridge_snow' : 'mountains/mountain_ridge'
      };
    }

    function prepPeak(def) {
      const footprintReach = PEAK_FOOT_R;
      const foot = footprintReach + FOOT_PAD;
      const reach = foot + STEP1 + BENCH + STEP2;
      return {
        id: def.id, name: def.name, snow: !!def.snow, H: def.H,
        x: def.x, y: def.y, scale: 1,
        footprintReach: footprintReach, foot: foot, reach: reach,
        bbox: { x0: def.x - reach, y0: def.y - reach, x1: def.x + reach, y1: def.y + reach },
        model: def.snow ? 'mountains/mountain_peak_snow' : 'mountains/mountain_peak'
      };
    }

    const ranges = RANGE_DEFS.map(prepRange);
    const peaks = PEAK_DEFS.map(prepPeak);

    // ---- pads: humps are cut to zero around every place the world must stay
    // flat and navigable (zones, gates, camps, towns, ruins, caves, fields,
    // creek springs and the mountain pass walls). Attenuation eases from 0 at
    // `core` to 1 at `core + fade`.
    const pads = [];
    function addPad(x, y, core, fade, kind, id) {
      pads.push({ x: x, y: y, core: core, fade: fade, kind: kind, id: id || null });
    }
    (function buildPads() {
      const zones = RS.ZONES || [];
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        addPad(z.x, z.y, (z.radius || 160) + 80, 300, 'zone', z.id);
      }
      addPad(RS.SPAWN.x, RS.SPAWN.y, 520, 360, 'spawn', 'spawn');
      const sps = RS.SPAWN_POINTS || [];
      for (let i = 0; i < sps.length; i++) addPad(sps[i].x, sps[i].y, 420, 360, 'spawn', sps[i].id);
      const camps = RS.MOB_CAMPS || [];
      for (let i = 0; i < camps.length; i++) addPad(camps[i].x, camps[i].y, (camps[i].radius || 160) + 60, 260, 'camp', camps[i].id);
      const lairs = RS.BOSS_LAIRS || [];
      for (let i = 0; i < lairs.length; i++) addPad(lairs[i].x, lairs[i].y, (lairs[i].radius || 160) + 60, 320, 'lair', lairs[i].id);
      const towns = RS.VILLAGES || [];
      const townPadR = (RS.TOWN && RS.TOWN.padR) || 1000;
      for (let i = 0; i < towns.length; i++) {
        const tH = Math.max(towns[i].wallHalfX || towns[i].wallHalf || 611, towns[i].wallHalfY || towns[i].wallHalf || 611);
        addPad(towns[i].x, towns[i].y, Math.max(townPadR, tH + 420) + 60, 400, 'town', towns[i].id);
      }
      const dgs = RS.DUNGEONS || [];
      for (let i = 0; i < dgs.length; i++) addPad(dgs[i].x, dgs[i].y, (dgs[i].clearR || 230) + 120, 320, 'dungeon', dgs[i].id);
      const lms = RS.LANDMARKS || [];
      for (let i = 0; i < lms.length; i++) addPad(lms[i].x, lms[i].y, (lms[i].clearR || 180) + 80, 260, 'landmark', lms[i].id);
      const pois = RS.POIS || [];
      for (let i = 0; i < pois.length; i++) addPad(pois[i].x, pois[i].y, 200, 260, 'poi', pois[i].name);
      const fields = RS.FIELDS || [];
      for (let i = 0; i < fields.length; i++) addPad(fields[i].x, fields[i].y, Math.max(fields[i].rx, fields[i].ry) + 120, 260, 'field', fields[i].id);
      if (RS.STARTER_CAMP) addPad(RS.STARTER_CAMP.x, RS.STARTER_CAMP.y, 220, 260, 'camp', 'starter');
      const blds = RS.BUILDINGS || [];
      const TILE = 64;
      for (let i = 0; i < blds.length; i++) {
        const b = blds[i];
        const x0 = b.x0 * TILE, y0 = b.y0 * TILE, x1 = (b.x1 + 1) * TILE, y1 = (b.y1 + 1) * TILE;
        addPad((x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) * 0.5 + 80, 260, 'ruins', b.name);
      }
      const creeks = RS.CREEKS || [];
      for (let i = 0; i < creeks.length; i++) {
        const pts = creeks[i].points;
        if (pts && pts.length) addPad(pts[0][0], pts[0][1], 100, 200, 'creek', creeks[i].id);
      }
    })();

    function padAtten(x, y) {
      let a = 1;
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        const lim = p.core + p.fade;
        const dx = x - p.x, dy = y - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= lim * lim) continue;
        const d = Math.sqrt(d2);
        if (d <= p.core) return 0;
        const u = (d - p.core) / p.fade;
        const s = u * u * (3 - 2 * u);
        if (s < a) a = s;
      }
      return a;
    }

    // True when no pad's outer fade reaches within `reach` of (x, y).
    function padClear(x, y, reach) {
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        const lim = p.core + p.fade + reach;
        const dx = x - p.x, dy = y - p.y;
        if (dx * dx + dy * dy < lim * lim) return false;
      }
      return true;
    }

    // ---- mountain pass roads, cliff walls, arches, cairns and rock ledges ----
    // Frostpeak Pass leaves the Reliquary Road at the highland's heart and
    // winds north between sheer cliff walls, an arched gateway, lookout cairns
    // with beacon fires, rock faces, ore ledges and mossy plateau shelves up
    // to Frostpeak Mine.
    const PASS_DEFS = [
      {
        id: 'frostpeak_pass', name: 'Frostpeak Pass',
        road: [[18100, 1775], [18340, 1620], [18610, 1480], [18910, 1370], [19230, 1310], [19560, 1320],
               [19870, 1420], [20140, 1620], [20310, 1900], [20360, 2200], [20340, 2480], [20300, 2700], [20300, 3000]],
        walls: [
          // The west wall starts one road point past the Reliquary Road junction
          // so its collider chain stays clear of the lane ribbon, and sits a
          // little further from the pass lane (offset 205) so the talus and
          // blocked-centre zone stay outside the road ribbon at bends.
          { name: 'Frostpeak Pass West Wall', model: 'mountains/cliff_wall', side: 'left', offset: 205, from: 1, to: 5, authLen: 480, footprintR: 145, tint: { color: '#d9d3c3', alpha: 0.16 } },
          { name: 'Frostpeak Summit Wall', model: 'mountains/cliff_wall_tall', side: 'left', offset: 205, from: 7, to: 10, authLen: 540, footprintR: 170, tint: { color: '#d3dbe3', alpha: 0.18 } },
        ],
        arches: [
          { model: 'mountains/pass_arch', x: 18610, y: 1480, scale: 0.9, rot: null, tint: { color: '#ced5db', alpha: 0.14 } },
        ],
        cairns: [
          { model: 'mountains/pass_cairn', x: 19920, y: 1700, scale: 0.9, glowMul: 1.5 },
          { model: 'mountains/pass_cairn', x: 20155.6, y: 2326.2, scale: 0.8, glowMul: 1.3 },
          { model: 'mountains/pass_cairn', x: 21600, y: 2560, scale: 0.85, glowMul: 1.5 },
        ],
        rockFaces: [
          { model: 'mountains/rock_face', x: 19100, y: 1620, scale: 0.8, tint: { color: '#cdd0c6', alpha: 0.12 } },
          { model: 'mountains/rock_face', x: 19990, y: 2000, scale: 0.9, tint: { color: '#c8ccd2', alpha: 0.12 } },
          // Outcrop on the mountain bench east of the upper pass, clear of the
          // Frostpeak Mine trail (the old spot at 20030,2600 crowded that trail).
          { model: 'mountains/rock_face', x: 20650, y: 2450, scale: 0.75, tint: { color: '#c8ccd2', alpha: 0.12 } },
        ],
        oreLedges: [
          { model: 'mountains/ore_ledge', x: 19950, y: 3150, scale: 0.9 },
          { model: 'mountains/ore_ledge', x: 20600, y: 2850, scale: 0.85 },
          { model: 'mountains/ore_ledge', x: 20850, y: 3200, scale: 0.9 },
        ],
        plateauLedges: [
          // Mossy shelf south of the lower pass lane (clear of the Reliquary
          // Road lane, which passes only ~77 px from the old 18466,1875 spot).
          { model: 'mountains/plateau_ledge', x: 19386.5, y: 1594.9, scale: 0.85, tint: { color: '#9cc96e', alpha: 0.1 } },
          { model: 'mountains/plateau_ledge', x: 19679.3, y: 1676.9, scale: 0.85, tint: { color: '#9cc96e', alpha: 0.1 } },
          // Frost-rimed shelves on the flat summit plateau (490 px up).
          { model: 'mountains/plateau_ledge', x: 21650, y: 1700, scale: 0.85, tint: { color: '#d7e3ee', alpha: 0.12 } },
          { model: 'mountains/plateau_ledge', x: 21950, y: 1990, scale: 0.85, tint: { color: '#d7e3ee', alpha: 0.12 } },
        ],
      },
    ];

    // Offset a road polyline sideways by `offset` (miter-joined corners) so a
    // cliff wall runs parallel to the lane. `side` is the compass side of the
    // road: 'left' (uy, -ux) or 'right' (-uy, ux).
    function offsetPolyline(pts, side, offset) {
      const out = [];
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        let nx = 0, ny = 0;
        if (i > 0) {
          const a = pts[i - 1], b = pts[i];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
          nx += side === 'left' ? uy : -uy;
          ny += side === 'left' ? -ux : ux;
        }
        if (i < n - 1) {
          const a = pts[i], b = pts[i + 1];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
          nx += side === 'left' ? uy : -uy;
          ny += side === 'left' ? -ux : ux;
        }
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl; ny /= nl;
        out.push([pts[i][0] + nx * offset, pts[i][1] + ny * offset]);
      }
      return out;
    }

    function nearestOnPoly(pts, x, y) {
      let best = Infinity, bx = 0, by = 0, ang = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0], ay = pts[i][1], cx = pts[i + 1][0], cy = pts[i + 1][1];
        const dx = cx - ax, dy = cy - ay;
        const l2 = dx * dx + dy * dy;
        let t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const px = ax + dx * t, py = ay + dy * t;
        const d = Math.hypot(px - x, py - y);
        if (d < best) { best = d; bx = px; by = py; ang = Math.atan2(dy, dx); }
      }
      return { x: bx, y: by, d: best, ang: ang };
    }

    // Yaw that turns a model's front (local -Z) toward the nearest road point.
    function faceRoadRot(road, x, y) {
      const q = nearestOnPoly(road, x, y);
      const dx = q.x - x, dy = q.y - y;
      const l = Math.hypot(dx, dy) || 1;
      return Math.atan2(dx / l, -dy / l);
    }

    function buildPass(def) {
      const road = def.road;
      const walls = [];
      for (let wi = 0; wi < def.walls.length; wi++) {
        const w = def.walls[wi];
        const sub = road.slice(w.from, w.to);
        const poly = offsetPolyline(sub, w.side, w.offset);
        const pp = polySegments(poly);
        const n = Math.max(1, Math.ceil(pp.total / w.authLen));
        const pieceLen = pp.total / n;
        const scale = pieceLen / w.authLen;
        const pieces = [];
        for (let k = 0; k < n; k++) {
          const t0 = k * pieceLen, t1 = (k + 1) * pieceLen;
          const p0 = pointOnPoly(pp.segs, pp.total, t0);
          const p1 = pointOnPoly(pp.segs, pp.total, t1);
          const sMid = segAt(pp.segs, Math.max(0, Math.min(pp.total - 1e-6, (t0 + t1) * 0.5)));
          const ang = Math.atan2(sMid.uy, sMid.ux);
          // Left-side walls face the road on their compass right, so the
          // model's front (-Z) faces back along the wall heading.
          const rot = w.side === 'left' ? ang + Math.PI : ang;
          const cx = (p0[0] + p1[0]) * 0.5, cy = (p0[1] + p1[1]) * 0.5;
          pieces.push({
            x: cx, y: cy, sx: p0[0], sy: p0[1], ex: p1[0], ey: p1[1],
            rot: rot, scale: scale, ang: ang
          });
          pads.push({
            x: cx, y: cy,
            core: pieceLen / 2 + w.footprintR * scale + 40,
            fade: 130, kind: 'wall', id: w.name
          });
        }
        walls.push({
          name: w.name, model: w.model, side: w.side, poly: poly, pieces: pieces,
          colliderR: w.footprintR * scale, colliderStep: 90, tint: w.tint || null
        });
      }
      const arches = [];
      for (let i = 0; i < def.arches.length; i++) {
        const a = def.arches[i];
        const rot = (a.rot === null || a.rot === undefined) ? nearestOnPoly(road, a.x, a.y).ang : a.rot;
        const cs = Math.cos(rot), sn = Math.sin(rot);
        const piers = [];
        for (let side = -1; side <= 1; side += 2) {
          piers.push({
            x: a.x + side * 170 * a.scale * (-sn),
            y: a.y + side * 170 * a.scale * cs,
            r: 62 * a.scale * 1.05
          });
        }
        arches.push({ model: a.model, x: a.x, y: a.y, scale: a.scale, rot: rot, piers: piers, tint: a.tint || null });
      }
      const cairns = [];
      for (let i = 0; i < def.cairns.length; i++) {
        const c = def.cairns[i];
        cairns.push({
          model: c.model, x: c.x, y: c.y, scale: c.scale,
          rot: faceRoadRot(road, c.x, c.y),
          fireH: 168 * c.scale, glowMul: c.glowMul || 1.4,
          colliderR: 86 * c.scale * 0.85
        });
      }
      const rockFaces = [];
      for (let i = 0; i < def.rockFaces.length; i++) {
        const r = def.rockFaces[i];
        rockFaces.push({
          model: r.model, x: r.x, y: r.y, scale: r.scale,
          rot: faceRoadRot(road, r.x, r.y),
          colliderR: 202.8 * r.scale * 0.9, tint: r.tint || null
        });
      }
      const oreLedges = [];
      for (let i = 0; i < def.oreLedges.length; i++) {
        const o = def.oreLedges[i];
        oreLedges.push({
          model: o.model, x: o.x, y: o.y, scale: o.scale,
          rot: faceRoadRot(road, o.x, o.y),
          colliderR: 133.2 * o.scale * 0.9, tint: o.tint || null
        });
      }
      const plateauLedges = [];
      for (let i = 0; i < def.plateauLedges.length; i++) {
        const p = def.plateauLedges[i];
        plateauLedges.push({
          model: p.model, x: p.x, y: p.y, scale: p.scale,
          rot: 0.35 + i * 1.27,
          colliderR: 144.7 * p.scale * 0.9, tint: p.tint || null
        });
      }
      return {
        id: def.id, name: def.name, road: road,
        walls: walls, arches: arches, cairns: cairns,
        rockFaces: rockFaces, oreLedges: oreLedges, plateauLedges: plateauLedges
      };
    }

    const passes = PASS_DEFS.map(buildPass);

    // ---- elevation queries ---------------------------------------------------
    const _at = {
      raw: 0, atten: 0, h: 0, H: 0, snow: false, fid: null, kind: '',
      dist: 0, foot: 0, footR: 0, reach: 0
    };
    function resetAt() {
      _at.raw = 0; _at.atten = 0; _at.h = 0; _at.H = 0; _at.snow = false;
      _at.fid = null; _at.kind = ''; _at.dist = 0; _at.foot = 0; _at.footR = 0; _at.reach = 0;
      return _at;
    }

    // Dominant mountain hump at (x, y): fills the shared scratch `_at` with
    // `raw` (hump height before pad attenuation), `atten` (pad factor), `h`
    // (raw * atten), `H` (range/peak height), `snow`, `fid`, `dist` to the
    // range axis / peak centre and `footR` (the GLB footprint radius).
    function at(x, y) {
      let bestRaw = 0, best = null, bestDist = 0, bestFoot = 0, bestFootR = 0, bestReach = 0, bestKind = '';
      for (let i = 0; i < ranges.length; i++) {
        const rg = ranges[i];
        const bb = rg.bbox;
        if (x < bb.x0 || x > bb.x1 || y < bb.y0 || y > bb.y1) continue;
        let dmin = Infinity;
        for (let k = 0; k < rg.segs.length; k++) {
          const s = rg.segs[k];
          const d = segDist(x, y, s.ax, s.ay, s.bx, s.by);
          if (d < dmin) dmin = d;
        }
        if (dmin > rg.reach) continue;
        const raw = humpProfile(rg.H, rg.foot, dmin);
        if (raw <= 0) continue;
        if (raw > bestRaw) {
          bestRaw = raw; best = rg; bestDist = dmin; bestFoot = rg.foot;
          bestFootR = rg.footprintReach; bestReach = rg.reach; bestKind = 'range';
        }
      }
      for (let i = 0; i < peaks.length; i++) {
        const pk = peaks[i];
        const bb = pk.bbox;
        if (x < bb.x0 || x > bb.x1 || y < bb.y0 || y > bb.y1) continue;
        const d = Math.hypot(x - pk.x, y - pk.y);
        if (d > pk.reach) continue;
        const raw = humpProfile(pk.H, pk.foot, d);
        if (raw <= 0) continue;
        if (raw > bestRaw) {
          bestRaw = raw; best = pk; bestDist = d; bestFoot = pk.foot;
          bestFootR = pk.footprintReach * pk.scale; bestReach = pk.reach; bestKind = 'peak';
        }
      }
      if (!best) return resetAt();
      const att = padAtten(x, y);
      _at.raw = bestRaw;
      _at.atten = att;
      _at.h = bestRaw * att;
      _at.H = best.H;
      _at.snow = best.snow;
      _at.fid = best.id;
      _at.kind = bestKind;
      _at.dist = bestDist;
      _at.foot = bestFoot;
      _at.footR = bestFootR;
      _at.reach = bestReach;
      return _at;
    }

    // Hump height (0..H) at (x, y), before road-cut damping. Use `at(x, y)`
    // when the road cut and pad attenuation both matter.
    function elevation(x, y) {
      return at(x, y).h;
    }
    function rawElevation(x, y) {
      return at(x, y).raw;
    }

    return {
      FOOT_PAD: FOOT_PAD, STEP1: STEP1, BENCH: BENCH, STEP2: STEP2, LOWER: LOWER,
      ROAD_CUT: ROAD_CUT, ROAD_CUT_FADE: ROAD_CUT_FADE,
      ranges: ranges, peaks: peaks, passes: passes, pads: pads,
      at: at, elevation: elevation, rawElevation: rawElevation,
      padAtten: padAtten, padClear: padClear, humpProfile: humpProfile
    };
  })();

})();

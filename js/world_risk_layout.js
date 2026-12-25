// Raidscape — World Risk Progression, Extraction Shrines, Wilderness Ditch & Loot Corridors.
// Modular world layout pass (RS.WorldRiskLayout):
//  1. Risk Tier Borders (T1->T2 Frontier, T2->T3 Perilous, Wilderness Ditch & Lvl 20/35 lines)
//  2. Extraction Shrines & Escape Beacons (safe village shrines, mid-risk ridge gates, deep Wildy altar)
//  3. High-Value Loot Pockets & Risk-Reward Corridors (enticing horizon destinations)
// Compatible with 2D canvas, Three.js r149 UMD batched FX, and World Map Atlas.
(function () {
  const RS = window.RS = window.RS || {};
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------------ data
  // Risk Tier Border Crossings along biome danger transitions (24000 x 16000).
  const RISK_BORDERS = [
    // T1 Ruined Haven -> T2 Oldwood Pines (NW Frontier)
    { id: 't2_nw_north',  x: 9650,  y: 4850,  rot: -0.35, fromTier: 1, toTier: 2, color: '#ffd166', label: 'TIER 2 · OLDWOOD FRONTIER', sub: '+18% LOOT · RUNE ORE & HERBS', arch: false },
    { id: 't2_nw_mid',    x: 8450,  y: 6850,  rot: -0.78, fromTier: 1, toTier: 2, color: '#ffd166', label: 'TIER 2 · OLDWOOD FRONTIER', sub: '+18% LOOT · FRONTIER CAMPS', arch: true },
    { id: 't2_nw_west',   x: 6450,  y: 7720,  rot: -0.18, fromTier: 1, toTier: 2, color: '#ffd166', label: 'TIER 2 · WESTWOOD BORDER',  sub: '+18% LOOT · TIMBER & ORE', arch: false },

    // T1 Ruined Haven -> T2 Silverwater Shore (SE Frontier)
    { id: 't2_se_west',   x: 13150, y: 13450, rot:  0.20, fromTier: 1, toTier: 2, color: '#ffd166', label: 'TIER 2 · SILVERWATER SHORE', sub: '+18% LOOT · COASTAL CACHES', arch: false },
    { id: 't2_se_mid',    x: 16850, y: 12900, rot:  0.08, fromTier: 1, toTier: 2, color: '#ffd166', label: 'TIER 2 · SILVERWATER SHORE', sub: '+18% LOOT · WRECK TREASURE', arch: true },
    { id: 't2_se_east',   x: 20400, y: 13400, rot: -0.12, fromTier: 1, toTier: 2, color: '#ffd166', label: 'TIER 2 · EAST SHORE REACH',  sub: '+18% LOOT · LATE EXTRACTS', arch: false },

    // T1/T2 -> T3 Mirebog (SW Perilous)
    { id: 't3_sw_north',  x: 7950,  y: 8180,  rot:  0.65, fromTier: 2, toTier: 3, color: '#ff8a4c', label: 'TIER 3 · PERILOUS MIREBOG', sub: '+40% LOOT · SOUL GEMS & HERBS', arch: true },
    { id: 't3_sw_mid',    x: 8960,  y: 10050, rot:  0.05, fromTier: 1, toTier: 3, color: '#ff8a4c', label: 'TIER 3 · PERILOUS MIREBOG', sub: '+40% LOOT · CURSED SHRINES', arch: false },
    { id: 't3_sw_south',  x: 8680,  y: 12850, rot: -0.08, fromTier: 1, toTier: 3, color: '#ff8a4c', label: 'TIER 3 · DEEP MIREFEN',     sub: '+40% LOOT · RELIQUARY VAULTS', arch: true },

    // T1/T2 -> T3 Frostpeak Foothills (NE Perilous)
    { id: 't3_ne_west',   x: 10620, y: 4680,  rot:  0.22, fromTier: 2, toTier: 3, color: '#ff8a4c', label: 'TIER 3 · FROSTPEAK PASS',   sub: '+40% LOOT · RUNE ORE & GOLEMS', arch: true },
    { id: 't3_ne_mid',    x: 12450, y: 5060,  rot:  0.16, fromTier: 1, toTier: 3, color: '#ff8a4c', label: 'TIER 3 · HIGHLAND RIDGE',   sub: '+40% LOOT · SOUL GEMS', arch: false },
    { id: 't3_ne_east',   x: 15850, y: 5660,  rot:  0.12, fromTier: 1, toTier: 3, color: '#ff8a4c', label: 'TIER 3 · ASHEN FOOTHILLS',  sub: '+40% LOOT · WILDERNESS APPROACH', arch: true },
    { id: 't3_ne_far',    x: 19950, y: 6120,  rot:  0.06, fromTier: 1, toTier: 3, color: '#ff8a4c', label: 'TIER 3 · EMBERWATCH RIDGE', sub: '+40% LOOT · HIGH-RISK CORRIDOR', arch: false },
  ];

  // Wilderness Ditch & Border Wall (matches RS.Wilderness.BOUNDS: x 13200..23600, ditchY 4600).
  const WILD_DITCH = {
    minX: 13200,
    maxX: 23600,
    minY: 200,
    ditchY: 4600,
    teleblockY: 2840, // Lvl 20
    abyssY: 1520,     // Lvl 35
    // Three wide open gateways along the southern ditch (220px clear center)
    gateways: [
      { id: 'wild_gate_west',   x: 14800, y: 4600, name: 'WEST DITCH BREACH',    sub: 'WILDERNESS LVL 1 · FULL-LOOT RISK' },
      { id: 'wild_gate_center', x: 17400, y: 4600, name: 'WILDERNESS DITCH GATE', sub: 'CROSS NORTH FOR LVL 1–50 LOOT' },
      // East gate aligned to the existing Emberwatch Gorge road crossing
      // (road x≈21650.27 at y4600) so the advertised gateway is traversable.
      { id: 'wild_gate_east',   x: 21650, y: 4600, name: 'EMBERWATCH DITCH GATE', sub: 'WILDERNESS LVL 1 · PKER TERRITORY' },
    ],
    // Western flank crossing from Frostpeak into Wilderness
    westGate: { id: 'wild_gate_flank', x: 13200, y: 3100, name: 'FROSTPEAK WILDY BREACH', sub: 'WILDERNESS LVL 17 · DANGER' },
    // Depth milestone obelisks
    teleblockMarkers: [
      { x: 15200, y: 2840, label: 'LVL 20 · TELEPORT BLOCK', color: '#ff5c4a' },
      { x: 18400, y: 2840, label: 'LVL 20 · TELEPORT BLOCK', color: '#ff5c4a' },
      { x: 21600, y: 2840, label: 'LVL 20 · TELEPORT BLOCK', color: '#ff5c4a' },
    ],
    abyssMarkers: [
      { x: 16400, y: 1520, label: 'LVL 35 · DEEP ABYSS', color: '#d48cff' },
      { x: 20400, y: 1520, label: 'LVL 35 · DEEP ABYSS', color: '#d48cff' },
    ],
  };

  // Extraction Shrine architectural archetypes by canonical gate id.
  // Tiers: 'safe' (early village/edge loop), 'mid' (frontier/ridge/timed), 'wild' (deep abyssal altar).
  const EXTRACT_STYLES = {
    north:         { kind: 'safe', color: '#8fe4a0', accent: '#d8ffd0', ringR: 136, label: 'SAFE EXTRACT' },
    ash:           { kind: 'safe', color: '#8fe4a0', accent: '#d8ffd0', ringR: 136, label: 'SAFE EXTRACT' },
    bone:          { kind: 'safe', color: '#8fe4a0', accent: '#d8ffd0', ringR: 136, label: 'SAFE EXTRACT' },
    south:         { kind: 'safe', color: '#8fe4a0', accent: '#d8ffd0', ringR: 136, label: 'SAFE EXTRACT' },
    cinder:        { kind: 'safe', color: '#8fe4a0', accent: '#d8ffd0', ringR: 136, label: 'SAFE EXTRACT' },
    sunken:        { kind: 'safe', color: '#8fe4a0', accent: '#d8ffd0', ringR: 136, label: 'SAFE EXTRACT' },
    west:          { kind: 'safe', color: '#8fe4a0', accent: '#d8ffd0', ringR: 136, label: 'SAFE EXTRACT' },
    oldwood:       { kind: 'safe', color: '#8fe4a0', accent: '#d8ffd0', ringR: 136, label: 'SAFE EXTRACT' },
    east:          { kind: 'mid',  color: '#6fe0ff', accent: '#ffe08a', ringR: 142, label: 'FRONTIER SHRINE' },
    bellows:       { kind: 'mid',  color: '#6fe0ff', accent: '#ffe08a', ringR: 142, label: 'FRONTIER SHRINE' },
    silent:        { kind: 'mid',  color: '#6fe0ff', accent: '#ffe08a', ringR: 142, label: 'FRONTIER SHRINE' },
    emberwatch:    { kind: 'mid',  color: '#ffae52', accent: '#ffe4a8', ringR: 148, label: 'RIDGE BEACON' },
    duskwood:      { kind: 'mid',  color: '#ffae52', accent: '#ffe4a8', ringR: 148, label: 'SHORE BEACON' },
    mirefen:       { kind: 'mid',  color: '#ffae52', accent: '#ffe4a8', ringR: 148, label: 'FEN BEACON' },
    wildy_obelisk: { kind: 'wild', color: '#e066ff', accent: '#ff5c5c', ringR: 158, label: 'ABYSSAL ALTAR' },
  };

  // Wayfinder Overlook Beacons placed between drop zones, loot pockets, and extraction gates
  // so players always see an enticing destination glow on the horizon.
  const WAYFINDER_BEACONS = [
    { id: 'wf_north_road',  x: 11850, y: 3150, color: '#ffd166', name: 'Northwatch Signal' },
    { id: 'wf_oldwood',     x: 6100,  y: 4450, color: '#8fe4a0', name: 'Oldwood Cairn Fire' },
    { id: 'wf_west_lane',   x: 5200,  y: 7950, color: '#ffd166', name: 'Westwood Lantern' },
    { id: 'wf_mire_ridge',  x: 7200,  y: 12100, color: '#ff8a4c', name: 'Mirewatch Brazier' },
    { id: 'wf_south_road',  x: 11200, y: 12900, color: '#8fe4a0', name: 'Ashen Way-Fire' },
    { id: 'wf_east_pass',   x: 18600, y: 8400, color: '#6fe0ff', name: 'Vesper Ridge Beacon' },
    { id: 'wf_shore_point', x: 18900, y: 13600, color: '#ffd166', name: 'Silverwater Beacon' },
    { id: 'wf_wildy_trail', x: 17900, y: 3450, color: '#ff5c4a', name: 'Wilderness Pyre' },
  ];

  // Strategic High-Value Loot Pockets across T2, T3, and Deep Wilderness.
  const LOOT_POCKETS = [
    {
      id: 'pocket_oldwood_cache', name: 'Oldwood Timber Cache',
      x: 5420, y: 3180, tier: 2, extraRolls: 1, color: '#ffd166',
      containers: ['crate', 'cratebox'], prop: 'props/abandoned-cart'
    },
    {
      id: 'pocket_crossroads_hollow', name: 'Smuggler\'s Hollow',
      x: 10380, y: 5620, tier: 2, extraRolls: 1, color: '#ffd166',
      containers: ['crate', 'barrel'], prop: 'props/ruin-wall-corner'
    },
    {
      id: 'pocket_silverwater_cove', name: 'Silverwater Wreck Cove',
      x: 17850, y: 14120, tier: 2, extraRolls: 1, color: '#ffd166',
      containers: ['crate', 'cratebox'], prop: 'props/abandoned-cart'
    },
    {
      id: 'pocket_mire_reliquary', name: 'Sunken Mire Reliquary',
      x: 5180, y: 10780, tier: 3, extraRolls: 2, color: '#ff8a4c',
      containers: ['crate', 'cratebox'], prop: 'props/shrine'
    },
    {
      id: 'pocket_witch_vault', name: 'Witch-Cairn Vault',
      x: 2820, y: 13380, tier: 3, extraRolls: 2, color: '#ff8a4c',
      containers: ['crate', 'crate'], prop: 'props/ruin-arch'
    },
    {
      id: 'pocket_frost_treasury', name: 'Frostpeak Ridge Treasury',
      x: 12120, y: 2620, tier: 3, extraRolls: 2, color: '#ff8a4c',
      containers: ['crate', 'cratebox'], prop: 'props/ruin-pillar-tall'
    },
    {
      id: 'pocket_emberwatch_cache', name: 'Emberwatch High-Pass Cache',
      x: 21420, y: 5580, tier: 3, extraRolls: 2, color: '#ff8a4c',
      containers: ['crate', 'cratebox'], prop: 'props/ruin-wall-low'
    },
    {
      id: 'pocket_wildy_raider_vault', name: 'Wildy Lvl-20 Raider Vault',
      x: 16220, y: 2620, tier: 4, extraRolls: 3, color: '#ff5c4a',
      containers: ['crate', 'crate'], prop: 'props/wild-bone-altar'
    },
    {
      id: 'pocket_abyssal_hoard', name: 'Abyssal Bone-Altar Hoard',
      x: 20780, y: 1360, tier: 4, extraRolls: 4, color: '#d48cff',
      containers: ['crate', 'crate'], prop: 'props/wild-ruin-tower'
    },
  ];

  // Adventure-Loop Risk-Reward Corridors (for World Map Atlas cartography & pacing).
  const RISK_CORRIDORS = [
    {
      id: 'loop_nw', name: 'Oldwood Frontier Loop', color: 'rgba(255,209,102,0.42)',
      pts: [[11900, 8000], [8450, 6850], [6100, 4450], [5420, 3180], [3600, 900]]
    },
    {
      id: 'loop_sw', name: 'Mirebog Reliquary Run', color: 'rgba(255,138,76,0.42)',
      pts: [[11900, 8000], [8960, 10050], [5180, 10780], [2820, 13380], [10400, 15400]]
    },
    {
      id: 'loop_se', name: 'Silverwater Coast Loop', color: 'rgba(111,224,255,0.42)',
      pts: [[11900, 8000], [16850, 12900], [17850, 14120], [20500, 14000], [23300, 8000]]
    },
    {
      id: 'loop_ne', name: 'Frostpeak High-Pass Run', color: 'rgba(255,138,76,0.44)',
      pts: [[11900, 8000], [12450, 5060], [12120, 2620], [12000, 520]]
    },
    {
      id: 'loop_wildy', name: 'Wilderness Abyssal Ascent', color: 'rgba(224,102,255,0.52)',
      pts: [[17400, 4860], [17400, 4600], [16220, 2620], [18600, 1100], [20780, 1360]]
    },
  ];

  // --------------------------------------------------------------- helpers
  function hasColliderNear(world, x, y, r) {
    const cols = world && world.colliders;
    if (!cols) return false;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      const cr = c.r || c.br || 24;
      const dx = x - c.x, dy = y - c.y;
      if (dx * dx + dy * dy < (r + cr) * (r + cr)) return true;
    }
    return false;
  }

  function isSafeSpot(world, x, y, riverPad, colPad) {
    if (!world) return false;
    const ww = world.w || 24000, wh = world.h || 16000;
    if (x < 120 || x > ww - 120 || y < 120 || y > wh - 120) return false;
    if (world.riverNear && world.riverNear(x, y, riverPad || 52)) return false;
    if (world.isWater && world.isWater(x, y)) return false;
    if (colPad > 0 && hasColliderNear(world, x, y, colPad)) return false;
    return true;
  }

  function safeAddProp(world, key, x, y, scale, opts) {
    if (world && world._addProp) {
      world._addProp(key, x, y, scale, opts);
    }
  }

  function safeAddFire(world, key, x, y, scale, fireType, artMul, opts) {
    if (world && world._addFire) {
      world._addFire(key, x, y, scale, fireType, artMul, opts);
    }
  }

  function safeAddCollider(world, x, y, r) {
    if (world && world._addCollider) {
      world._addCollider({ x: x, y: y, r: r });
    }
  }

  function styleForZone(z) {
    if (!z) return EXTRACT_STYLES.north;
    if (EXTRACT_STYLES[z.id]) return EXTRACT_STYLES[z.id];
    if (z.opensAfter) return EXTRACT_STYLES.emberwatch;
    return EXTRACT_STYLES.north;
  }

  // ------------------------------------------------------- 1. World Build
  function build(world, seed) {
    if (!world || world.isDungeon) return;

    world.riskBorders = RISK_BORDERS;
    world.wildDitch = WILD_DITCH;
    world.lootPockets = LOOT_POCKETS;
    world.wayfinderBeacons = WAYFINDER_BEACONS;
    world.riskCorridors = RISK_CORRIDORS;

    // --- A. Risk Tier Border Cairns, Arches & Warning Braziers ---
    for (let i = 0; i < RISK_BORDERS.length; i++) {
      const b = RISK_BORDERS[i];
      const cs = Math.cos(b.rot || 0), sn = Math.sin(b.rot || 0);
      const span = b.arch ? 132 : 118;

      if (b.arch && isSafeSpot(world, b.x, b.y, 44, 0)) {
        safeAddProp(world, 'props/road-arch', b.x, b.y, 0.92, {
          rot: b.rot || 0,
          shadow: { rx: 120, ry: 22, ox: 3, oy: 6, alpha: 0.34 }
        });
      }

      // Flanking stone boundary cairns + warning braziers (wide 230px clear lane!)
      for (let side = -1; side <= 1; side += 2) {
        const cx = b.x + cs * (span * side);
        const cy = b.y + sn * (span * side);
        if (isSafeSpot(world, cx, cy, 34, 24)) {
          const pillarKey = b.toTier >= 3 ? 'props/ruin-pillar-tall' : 'props/ruin-pillar-short';
          safeAddProp(world, pillarKey, cx, cy, b.toTier >= 3 ? 0.88 : 0.92, {
            rot: (b.rot || 0) + (side < 0 ? 0.15 : -0.15),
            shadow: { rx: 32, ry: 12, ox: 2, oy: 4, alpha: 0.32 }
          });
          safeAddCollider(world, cx, cy - 4, 22);
        }
        const bx = b.x + cs * ((span + 44) * side);
        const by = b.y + sn * ((span + 44) * side);
        if (isSafeSpot(world, bx, by, 30, 18)) {
          safeAddFire(world, 'props/brazier', bx, by, 0.86, 'brazier', 1.0, {
            glowMul: b.toTier >= 3 ? 1.55 : 1.25,
            smoke: b.toTier >= 3,
          });
          safeAddCollider(world, bx, by - 3, 16);
        }
      }

      // Escalating loot-tier signpost just off the right shoulder
      const sx = b.x + cs * (span + 88) - sn * 24;
      const sy = b.y + sn * (span + 88) + cs * 24;
      if (isSafeSpot(world, sx, sy, 28, 16)) {
        safeAddProp(world, 'landmarks/signpost_dir', sx, sy, 0.96, {
          rot: (b.rot || 0) + 0.1,
          shadow: { rx: 20, ry: 8, ox: 2, oy: 4, alpha: 0.28 }
        });
        safeAddCollider(world, sx, sy - 3, 13);
      }
    }

    // --- B. Wilderness Ditch Wall, Border Pillars & 3 Open Gateways ---
    const wd = WILD_DITCH;
    function nearGateway(x, y) {
      for (let g = 0; g < wd.gateways.length; g++) {
        if (Math.abs(x - wd.gateways[g].x) < 155 && Math.abs(y - wd.gateways[g].y) < 120) return true;
      }
      if (Math.abs(x - wd.westGate.x) < 120 && Math.abs(y - wd.westGate.y) < 155) return true;
      return false;
    }

    // Southern Wilderness Ditch (x = 13200..23600 at y = 4600)
    // Spaced border pillars + low ruined ditch embankments; players can cross
    // cleanly through gaps and the three wide gateways.
    for (let x = wd.minX; x <= wd.maxX; x += 320) {
      if (nearGateway(x, wd.ditchY)) continue;
      if (!isSafeSpot(world, x, wd.ditchY, 46, 26)) continue;
      const isPillar = ((x / 320) | 0) % 2 === 0;
      if (isPillar) {
        safeAddProp(world, 'props/wild-border-pillar', x, wd.ditchY, 0.95, {
          rot: 0,
          shadow: { rx: 30, ry: 12, ox: 2, oy: 5, alpha: 0.36 }
        });
        safeAddCollider(world, x, wd.ditchY - 4, 20);
      } else {
        safeAddProp(world, 'props/ruin-wall-low', x, wd.ditchY, 0.62, {
          rot: 0,
          shadow: { rx: 50, ry: 12, ox: 2, oy: 4, alpha: 0.30 }
        });
        safeAddCollider(world, x, wd.ditchY - 3, 22);
      }
    }

    // Western Wilderness Flank (x = 13200, y = 600..4400)
    for (let y = 760; y <= wd.ditchY - 260; y += 380) {
      if (nearGateway(wd.minX, y)) continue;
      if (!isSafeSpot(world, wd.minX, y, 46, 26)) continue;
      safeAddProp(world, 'props/wild-border-pillar', wd.minX, y, 0.92, {
        rot: Math.PI * 0.5,
        shadow: { rx: 30, ry: 12, ox: 2, oy: 5, alpha: 0.34 }
      });
      safeAddCollider(world, wd.minX, y - 4, 20);
    }

    // Three Southern Wilderness Gateways (wide 240px unobstructed passage)
    for (let g = 0; g < wd.gateways.length; g++) {
      const gw = wd.gateways[g];
      if (isSafeSpot(world, gw.x, gw.y, 40, 0)) {
        safeAddProp(world, 'props/ruin-arch', gw.x, gw.y, 1.05, {
          rot: 0,
          shadow: { rx: 135, ry: 24, ox: 3, oy: 6, alpha: 0.38 }
        });
      }
      for (let side = -1; side <= 1; side += 2) {
        const px = gw.x + side * 138;
        if (isSafeSpot(world, px, gw.y, 32, 22)) {
          safeAddProp(world, 'props/wild-obelisk', px, gw.y, 0.92, {
            rot: side < 0 ? 0.12 : -0.12,
            shadow: { rx: 34, ry: 14, ox: 2, oy: 5, alpha: 0.38 }
          });
          safeAddCollider(world, px, gw.y - 4, 24);
        }
        const fx = gw.x + side * 176;
        if (isSafeSpot(world, fx, gw.y + 28, 28, 16)) {
          safeAddFire(world, 'props/brazier', fx, gw.y + 28, 0.95, 'brazier', 1.1, {
            glowMul: 1.75,
            smoke: true,
          });
          safeAddCollider(world, fx, gw.y + 25, 16);
        }
      }
    }

    // Western Flank Gateway
    {
      const wg = wd.westGate;
      for (let side = -1; side <= 1; side += 2) {
        const py = wg.y + side * 132;
        if (isSafeSpot(world, wg.x, py, 32, 22)) {
          safeAddProp(world, 'props/wild-obelisk', wg.x, py, 0.88, {
            rot: Math.PI * 0.5,
            shadow: { rx: 32, ry: 12, ox: 2, oy: 4, alpha: 0.36 }
          });
          safeAddCollider(world, wg.x, py - 4, 22);
        }
        if (isSafeSpot(world, wg.x - 36, py + side * 26, 26, 16)) {
          safeAddFire(world, 'props/brazier', wg.x - 36, py + side * 26, 0.9, 'brazier', 1.0, {
            glowMul: 1.6,
            smoke: true,
          });
          safeAddCollider(world, wg.x - 36, py + side * 23, 15);
        }
      }
    }

    // Wilderness Level 20 Teleblock Obelisks
    for (let i = 0; i < wd.teleblockMarkers.length; i++) {
      const m = wd.teleblockMarkers[i];
      if (!isSafeSpot(world, m.x, m.y, 40, 26)) continue;
      safeAddProp(world, 'props/wild-obelisk', m.x, m.y, 1.04, {
        rot: 0.2 * i,
        shadow: { rx: 38, ry: 14, ox: 3, oy: 5, alpha: 0.40 }
      });
      safeAddCollider(world, m.x, m.y - 4, 26);
      if (isSafeSpot(world, m.x + 58, m.y + 18, 28, 16)) {
        safeAddFire(world, 'props/brazier', m.x + 58, m.y + 18, 0.9, 'brazier', 1.0, {
          glowMul: 1.65,
          smoke: true,
        });
        safeAddCollider(world, m.x + 58, m.y + 15, 16);
      }
    }

    // Wilderness Level 35 Deep Abyss Altars
    for (let i = 0; i < wd.abyssMarkers.length; i++) {
      const m = wd.abyssMarkers[i];
      if (!isSafeSpot(world, m.x, m.y, 44, 30)) continue;
      safeAddProp(world, 'props/wild-bone-altar', m.x, m.y, 1.0, {
        rot: i * 0.6,
        shadow: { rx: 46, ry: 16, ox: 3, oy: 6, alpha: 0.42 }
      });
      safeAddCollider(world, m.x, m.y - 4, 30);
    }

    // --- C. Extraction Shrines & Escape Beacons around every Extraction Gate ---
    const zones = (world.region && world.region.zones) || RS.ZONES || [];
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const st = styleForZone(z);
      const r = st.ringR;

      if (st.kind === 'wild') {
        // Deep Wilderness Extraction Altar: 4-obelisk ring + bone altar + twin pyres
        for (let k = 0; k < 4; k++) {
          const a = k * (Math.PI / 2) + Math.PI / 4;
          const ox = z.x + Math.cos(a) * r;
          const oy = z.y + Math.sin(a) * r;
          if (isSafeSpot(world, ox, oy, 30, 22)) {
            safeAddProp(world, 'props/wild-obelisk', ox, oy, 1.02, {
              rot: a,
              shadow: { rx: 36, ry: 14, ox: 3, oy: 5, alpha: 0.40 }
            });
            safeAddCollider(world, ox, oy - 4, 24);
          }
        }
        if (isSafeSpot(world, z.x, z.y - r - 24, 30, 24)) {
          safeAddProp(world, 'props/wild-bone-altar', z.x, z.y - r - 24, 0.96, {
            rot: 0,
            shadow: { rx: 44, ry: 16, ox: 3, oy: 5, alpha: 0.38 }
          });
          safeAddCollider(world, z.x, z.y - r - 28, 26);
        }
        for (let side = -1; side <= 1; side += 2) {
          const fx = z.x + side * (r + 18), fy = z.y + 52;
          if (isSafeSpot(world, fx, fy, 26, 16)) {
            safeAddFire(world, 'props/signal-fire', fx, fy, 0.92, 'brazier', 1.15, {
              glowMul: 1.9, smoke: true, smokeBig: true
            });
            safeAddCollider(world, fx, fy - 4, 18);
          }
        }
      } else if (st.kind === 'mid') {
        // Mid-Risk Frontier / Ridge Extraction Shrine: twin tall pillars + signal fire + waystone
        for (let side = -1; side <= 1; side += 2) {
          const px = z.x + side * r;
          const py = z.y - 26;
          if (isSafeSpot(world, px, py, 30, 20)) {
            safeAddProp(world, 'props/ruin-pillar-tall', px, py, 0.96, {
              rot: side * 0.12,
              shadow: { rx: 34, ry: 13, ox: 2, oy: 5, alpha: 0.35 }
            });
            safeAddCollider(world, px, py - 4, 22);
          }
          const fx = z.x + side * (r - 12);
          const fy = z.y + 84;
          if (isSafeSpot(world, fx, fy, 26, 16)) {
            safeAddFire(world, 'props/brazier', fx, fy, 0.92, 'brazier', 1.05, {
              glowMul: 1.65, smoke: true
            });
            safeAddCollider(world, fx, fy - 3, 16);
          }
        }
        if (isSafeSpot(world, z.x, z.y - r - 12, 30, 22)) {
          safeAddProp(world, 'props/waystone-shrine', z.x, z.y - r - 12, 0.92, {
            rot: 0,
            shadow: { rx: 40, ry: 14, ox: 2, oy: 5, alpha: 0.34 }
          });
          safeAddCollider(world, z.x, z.y - r - 16, 24);
        }
      } else {
        // Early Safe-Extract Shrine: welcoming roadside shrine + flanking warm braziers
        const sy = z.y > 14000 ? z.y - r : z.y + r;
        if (isSafeSpot(world, z.x, sy, 30, 22)) {
          safeAddProp(world, 'landmarks/roadside_shrine', z.x, sy, 0.96, {
            rot: 0,
            shadow: { rx: 44, ry: 16, ox: 3, oy: 5, alpha: 0.32 }
          });
          safeAddCollider(world, z.x, sy - 4, 26);
        }
        for (let side = -1; side <= 1; side += 2) {
          const fx = z.x + side * (r - 8);
          const fy = z.y;
          if (isSafeSpot(world, fx, fy, 26, 16)) {
            safeAddFire(world, 'props/brazier', fx, fy, 0.88, 'brazier', 1.0, {
              glowMul: 1.45, smoke: false
            });
            safeAddCollider(world, fx, fy - 3, 15);
          }
        }
      }
    }

    // --- D. Wayfinder Overlook Beacons along Adventure Loops ---
    for (let i = 0; i < WAYFINDER_BEACONS.length; i++) {
      const wf = WAYFINDER_BEACONS[i];
      if (!isSafeSpot(world, wf.x, wf.y, 40, 22)) continue;
      safeAddFire(world, 'props/signal-fire', wf.x, wf.y, 0.88, 'brazier', 1.1, {
        glowMul: 1.6, smoke: true, smokeBig: true
      });
      safeAddCollider(world, wf.x, wf.y - 4, 20);
      if (isSafeSpot(world, wf.x + 54, wf.y + 20, 26, 14)) {
        safeAddProp(world, 'landmarks/signpost_dir', wf.x + 54, wf.y + 20, 0.92, {
          rot: 0.25,
          shadow: { rx: 20, ry: 8, ox: 2, oy: 4, alpha: 0.28 }
        });
        safeAddCollider(world, wf.x + 54, wf.y + 17, 13);
      }
    }

    // --- E. High-Value Loot Pocket Landmarks ---
    for (let i = 0; i < LOOT_POCKETS.length; i++) {
      const lp = LOOT_POCKETS[i];
      if (!isSafeSpot(world, lp.x, lp.y, 44, 0)) continue;
      if (lp.prop && isSafeSpot(world, lp.x - 76, lp.y - 46, 32, 26)) {
        safeAddProp(world, lp.prop, lp.x - 76, lp.y - 46, lp.tier >= 4 ? 0.92 : 0.88, {
          rot: 0.3 * i,
          shadow: { rx: 48, ry: 16, ox: 3, oy: 5, alpha: 0.34 }
        });
        safeAddCollider(world, lp.x - 76, lp.y - 50, 28);
      }
      if (isSafeSpot(world, lp.x + 74, lp.y - 34, 28, 16)) {
        safeAddFire(world, 'props/brazier', lp.x + 74, lp.y - 34, 0.88, 'brazier', 1.0, {
          glowMul: lp.tier >= 3 ? 1.55 : 1.30,
          smoke: lp.tier >= 3,
        });
        safeAddCollider(world, lp.x + 74, lp.y - 37, 16);
      }
    }
  }

  // ------------------------------------------------ 2. High-Value Loot Pockets
  function populateLootPockets(world, list, add, spotOk, rng) {
    if (!world || world.isDungeon || typeof add !== 'function' || typeof spotOk !== 'function') return;
    const pockets = world.lootPockets || LOOT_POCKETS;
    const offsets = [[0, 0], [56, 24], [-54, 30], [32, -52], [-44, -44], [82, -10]];

    for (let i = 0; i < pockets.length; i++) {
      const lp = pockets[i];
      const types = lp.containers || ['crate'];
      for (let k = 0; k < types.length; k++) {
        const type = types[k];
        let placed = false;
        for (let oi = 0; oi < offsets.length && !placed; oi++) {
          const o = offsets[(oi + k * 2) % offsets.length];
          const cx = lp.x + o[0] + (rng ? (rng() - 0.5) * 18 : 0);
          const cy = lp.y + o[1] + (rng ? (rng() - 0.5) * 18 : 0);
          if (!spotOk(cx, cy, type, { pad: 8, spawnPad: 180, gap: 58 })) continue;
          add(type, cx, cy, lp.tier, undefined, { id: lp.id, name: lp.name }, {
            name: lp.name + (type === 'crate' ? ' Coffer' : ' Stash'),
            extraRolls: lp.extraRolls || 1,
          });
          placed = true;
        }
      }
    }
  }

  // ---------------------------------------------------------- 3. 3D Batched FX
  // Uses Scene3D's batched FX helpers (pushGlow, pushRing, pushThinRing, pushHalo, pushBolt)
  // — 100% Three.js r149 UMD safe, zero allocations, distance-culled to camera.
  function draw3D(scene3d, world, opts, time) {
    if (!scene3d || !world || world.isDungeon) return;
    const cam = scene3d._lastCam;
    const camX = cam ? cam.x : 11900;
    const camY = cam ? cam.y : 8000;
    const cullR = 2600;
    const cullR2 = cullR * cullR;
    const t = time || 0;

    // 1. Extraction Shrine Sky-Beacons (visible from far on the horizon!)
    const zones = (opts && opts.zones) || (world.region && world.region.zones) || RS.ZONES || [];
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const dx = z.x - camX, dy = z.y - camY;
      if (dx * dx + dy * dy > 3600 * 3600) continue;
      const st = styleForZone(z);
      const h = scene3d.terrainY ? scene3d.terrainY(z.x, z.y) : 0;
      const open = z.open !== false;
      const pulse = 0.5 + 0.5 * Math.sin(t * (open ? 2.4 : 1.3) + i * 1.1);
      const col = open ? st.color : '#d9a85c';

      // Tall stacked vertical beacon halos so extraction shrines guide players from afar
      const beamSteps = st.kind === 'wild' ? 5 : 4;
      for (let b = 0; b < beamSteps; b++) {
        const by = h + 95 + b * 68 + Math.sin(t * 1.8 + b + i) * 6;
        const rad = (open ? 44 : 26) * (1 - b * 0.14) + pulse * 8;
        const alpha = (open ? 0.42 : 0.18) * (1 - b * 0.16);
        if (scene3d.pushHalo) scene3d.pushHalo(z.x, by, z.y, rad, col, alpha);
      }
      if (open && scene3d.pushThinRing) {
        scene3d.pushThinRing(z.x, h + 3.2, z.y, st.ringR * 0.94, col, 0.34 + 0.18 * pulse, t * 0.32 + i);
      }
      if (open && st.kind === 'wild' && scene3d.pushBolt) {
        scene3d.pushBolt(z.x, h + 150 + Math.sin(t * 2.2) * 10, z.y, 13 + 3 * pulse, '#ffffff', 0.95);
      }
    }

    // Actual continent worlds own their own terrain/props; the legacy Wilderness
    // border/ditch/teleblock/abyss/loot-pocket loops below are global overlays
    // authored only for the legacy isle and must not fire there (native shrine
    // beacons above stay live on every outdoor world).
    if (world.continentProfile) return;

    // 2. Risk Tier Border Glows
    for (let i = 0; i < RISK_BORDERS.length; i++) {
      const b = RISK_BORDERS[i];
      const dx = b.x - camX, dy = b.y - camY;
      if (dx * dx + dy * dy > cullR2) continue;
      const h = scene3d.terrainY ? scene3d.terrainY(b.x, b.y) : 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.9 + i * 0.9);
      if (scene3d.pushGlow) {
        scene3d.pushGlow(b.x, h + 2.0, b.y, 128, b.color, 0.14 + 0.06 * pulse);
      }
      if (scene3d.pushThinRing) {
        scene3d.pushThinRing(b.x, h + 2.5, b.y, 112, b.color, 0.24 + 0.10 * pulse, -t * 0.18 + i);
      }
    }

    // 3. Wilderness Ditch Gateways & Lvl 20/35 Depth Obelisks
    const wd = WILD_DITCH;
    for (let g = 0; g < wd.gateways.length; g++) {
      const gw = wd.gateways[g];
      const dx = gw.x - camX, dy = gw.y - camY;
      if (dx * dx + dy * dy > cullR2) continue;
      const h = scene3d.terrainY ? scene3d.terrainY(gw.x, gw.y) : 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.8 + g * 1.4);
      if (scene3d.pushGlow) scene3d.pushGlow(gw.x, h + 2.2, gw.y, 165, '#ff4d3d', 0.24 + 0.10 * pulse);
      if (scene3d.pushRing) scene3d.pushRing(gw.x, h + 2.6, gw.y, 126, '#ff684a', 0.42 + 0.18 * pulse, t * 0.25);
      if (scene3d.pushHalo) scene3d.pushHalo(gw.x, h + 112, gw.y, 54 + 10 * pulse, '#ff5240', 0.34 + 0.14 * pulse);
    }

    for (let i = 0; i < wd.teleblockMarkers.length; i++) {
      const m = wd.teleblockMarkers[i];
      const dx = m.x - camX, dy = m.y - camY;
      if (dx * dx + dy * dy > cullR2) continue;
      const h = scene3d.terrainY ? scene3d.terrainY(m.x, m.y) : 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.1 + i);
      if (scene3d.pushThinRing) scene3d.pushThinRing(m.x, h + 2.8, m.y, 88, m.color, 0.38 + 0.16 * pulse, t * 0.4);
      if (scene3d.pushHalo) scene3d.pushHalo(m.x, h + 105, m.y, 38 + 8 * pulse, m.color, 0.40 + 0.15 * pulse);
    }

    for (let i = 0; i < wd.abyssMarkers.length; i++) {
      const m = wd.abyssMarkers[i];
      const dx = m.x - camX, dy = m.y - camY;
      if (dx * dx + dy * dy > cullR2) continue;
      const h = scene3d.terrainY ? scene3d.terrainY(m.x, m.y) : 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + i * 1.7);
      if (scene3d.pushRing) scene3d.pushRing(m.x, h + 2.8, m.y, 96, m.color, 0.44 + 0.18 * pulse, -t * 0.35);
      if (scene3d.pushHalo) scene3d.pushHalo(m.x, h + 118, m.y, 46 + 10 * pulse, m.color, 0.46 + 0.16 * pulse);
    }

    // 4. High-Value Loot Pocket Horizon Shimmer
    for (let i = 0; i < LOOT_POCKETS.length; i++) {
      const lp = LOOT_POCKETS[i];
      const dx = lp.x - camX, dy = lp.y - camY;
      if (dx * dx + dy * dy > cullR2) continue;
      const h = scene3d.terrainY ? scene3d.terrainY(lp.x, lp.y) : 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + i * 0.8);
      if (scene3d.pushGlow) scene3d.pushGlow(lp.x, h + 2.0, lp.y, 98, lp.color, 0.16 + 0.08 * pulse);
      if (scene3d.pushHalo) scene3d.pushHalo(lp.x, h + 64 + Math.sin(t * 2.0 + i) * 6, lp.y, 26 + 6 * pulse, lp.color, 0.30 + 0.12 * pulse);
    }
  }

  // ------------------------------------------------------- 4. 2D World Overlay
  function draw2D(ctx, world, cam, time) {
    if (!ctx || !world || world.isDungeon || !cam) return;
    // Legacy 2D risk plaques/trench line belong to the legacy Wilderness only;
    // continent worlds must not show false Wilderness/Frostpeak plaques.
    if (world.continentProfile) return;
    const t = time || 0;
    const cx = cam.x || 0, cy = cam.y || 0;

    // Subtle Wilderness Ditch trench line in world-space when near y = 4600
    const wd = WILD_DITCH;
    if (Math.abs(cy - wd.ditchY) < 1100 && cx >= wd.minX - 900 && cx <= wd.maxX + 900) {
      ctx.save();
      const x0 = Math.max(wd.minX, cx - 1200);
      const x1 = Math.min(wd.maxX, cx + 1200);
      ctx.strokeStyle = 'rgba(255, 76, 56, 0.34)';
      ctx.lineWidth = 6;
      ctx.setLineDash([22, 14]);
      ctx.beginPath();
      ctx.moveTo(x0, wd.ditchY);
      ctx.lineTo(x1, wd.ditchY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Nearby Risk Tier Border & Wilderness Gateway plaques (only within 580px so HUD stays clean)
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < RISK_BORDERS.length; i++) {
      const b = RISK_BORDERS[i];
      const d = Math.hypot(b.x - cx, b.y - cy);
      if (d > 620) continue;
      const alpha = Math.max(0, Math.min(1, 1 - (d - 340) / 280));
      ctx.globalAlpha = alpha * 0.92;
      ctx.fillStyle = 'rgba(14, 12, 10, 0.72)';
      ctx.fillRect(b.x - 118, b.y - 76, 236, 36);
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(b.x - 118, b.y - 76, 236, 36);
      ctx.fillStyle = b.color;
      ctx.font = 'bold 11px Georgia, serif';
      ctx.fillText(b.label, b.x, b.y - 64);
      ctx.fillStyle = '#efe5cf';
      ctx.font = '10px Georgia, serif';
      ctx.fillText(b.sub, b.x, b.y - 49);
    }

    for (let g = 0; g < wd.gateways.length; g++) {
      const gw = wd.gateways[g];
      const d = Math.hypot(gw.x - cx, gw.y - cy);
      if (d > 680) continue;
      const alpha = Math.max(0, Math.min(1, 1 - (d - 380) / 300));
      const pulse = 0.7 + 0.3 * Math.sin(t * 3.2 + g);
      ctx.globalAlpha = alpha * 0.95;
      ctx.fillStyle = 'rgba(26, 8, 8, 0.80)';
      ctx.fillRect(gw.x - 134, gw.y - 84, 268, 40);
      ctx.strokeStyle = 'rgba(255, 86, 64, ' + pulse.toFixed(2) + ')';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(gw.x - 134, gw.y - 84, 268, 40);
      ctx.fillStyle = '#ff6b57';
      ctx.font = 'bold 12px Georgia, serif';
      ctx.fillText('☠ ' + gw.name, gw.x, gw.y - 70);
      ctx.fillStyle = '#ffd9c2';
      ctx.font = '10px Georgia, serif';
      ctx.fillText(gw.sub, gw.x, gw.y - 54);
    }

    ctx.restore();
  }

  // ------------------------------------------------ 5. World Map Atlas Overlay
  function drawMapOverlay(ctx, mapX, mapY, scale, time, isAtlas) {
    if (!ctx || !isAtlas || !scale) return;
    const mx = function (x) { return mapX + x * scale; };
    const my = function (y) { return mapY + y * scale; };
    const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 2.4);

    ctx.save();

    // 1. Subtle Risk-Reward Corridor trails
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 5]);
    for (let i = 0; i < RISK_CORRIDORS.length; i++) {
      const c = RISK_CORRIDORS[i];
      if (!c.pts || c.pts.length < 2) continue;
      ctx.strokeStyle = c.color;
      ctx.beginPath();
      ctx.moveTo(mx(c.pts[0][0]), my(c.pts[0][1]));
      for (let k = 1; k < c.pts.length; k++) {
        ctx.lineTo(mx(c.pts[k][0]), my(c.pts[k][1]));
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 2. Wilderness Ditch Gateways (small red arch diamonds along y = 4600)
    const wd = WILD_DITCH;
    for (let g = 0; g < wd.gateways.length; g++) {
      const gw = wd.gateways[g];
      const gx = mx(gw.x), gy = my(gw.y);
      ctx.fillStyle = '#ff5c4a';
      ctx.strokeStyle = '#240808';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(gx, gy - 4.5);
      ctx.lineTo(gx + 4.5, gy);
      ctx.lineTo(gx, gy + 4.5);
      ctx.lineTo(gx - 4.5, gy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 3. Risk Tier Border Cairn ticks
    for (let i = 0; i < RISK_BORDERS.length; i++) {
      const b = RISK_BORDERS[i];
      const bx = mx(b.x), by = my(b.y);
      ctx.fillStyle = b.color;
      ctx.strokeStyle = 'rgba(20,16,10,0.85)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(bx, by, b.arch ? 3.2 : 2.3, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    // 4. High-Value Loot Pocket glints (subtle golden/orange/violet stars)
    for (let i = 0; i < LOOT_POCKETS.length; i++) {
      const lp = LOOT_POCKETS[i];
      const px = mx(lp.x), py = my(lp.y);
      const r = 3.2 + pulse * 0.9;
      ctx.fillStyle = lp.color;
      ctx.strokeStyle = 'rgba(18,12,6,0.85)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r * 0.35, py - r * 0.35);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px + r * 0.35, py + r * 0.35);
      ctx.lineTo(px, py + r);
      ctx.lineTo(px - r * 0.35, py + r * 0.35);
      ctx.lineTo(px - r, py);
      ctx.lineTo(px - r * 0.35, py - r * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  RS.WorldRiskLayout = {
    RISK_BORDERS: RISK_BORDERS,
    WILD_DITCH: WILD_DITCH,
    EXTRACT_STYLES: EXTRACT_STYLES,
    WAYFINDER_BEACONS: WAYFINDER_BEACONS,
    LOOT_POCKETS: LOOT_POCKETS,
    RISK_CORRIDORS: RISK_CORRIDORS,
    styleForZone: styleForZone,
    build: build,
    populateLootPockets: populateLootPockets,
    draw3D: draw3D,
    draw2D: draw2D,
    drawMapOverlay: drawMapOverlay,
  };
})();


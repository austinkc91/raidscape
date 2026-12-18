// Raidscape — raid regions, raid modifiers and the rotating daily contract.
// A region owns its spawn point, extraction wards, ruin yards, enemy packs,
// loot flavour and world theme, so every map has its own look and roster.
(function () {
  const RS = window.RS = window.RS || {};

  // ------------------------------------------------------------ region data
  // `theme` drives world.js: ground fallback colours, tile patterns, a colour
  // wash baked over the prerendered ground, scatter density, rim/grove tree mix
  // and minimap palette. Everything still draws from the painted art pack.
  const REGIONS = [
    {
      id: 'isle',
      name: 'The Ransacked Isle',
      kicker: 'RUINED KEEP & CRYPTS',
      desc: 'The old keep, its ossuary yards and the cathedral crypts. Open forest lanes, three boss lairs, eight spread-out gates and honest loot.',
      risk: 2,
      riskLabel: 'MODERATE',
      duration: 600,
      rewardMul: 1,
      xpMul: 1,
      tierBonus: 0,
      rewardLine: 'Standard loot · no bonus',
      tags: ['Forest', 'Boss lairs', 'Eight gates'],
      monsters: 'Skeletons · Goblins · Cultists · Woods bosses',
      lootLine: 'Runes, potions, iron & rare gear',
      spawn: RS.SPAWN,
      zones: RS.ZONES,
      buildings: RS.BUILDINGS,
      packCamps: RS.PACK_CAMPS,
      population: RS.ENEMY_POPULATION,
      zonePacks: RS.ZONE_PACKS,
      floorExtras: [
        { x: 1770, y: 1790, rx: 168, ry: 112, rot: 0.12 },
        { x: 1640, y: 1630, rx: 86, ry: 58, rot: 0 },
        { x: 1250, y: 620, rx: 108, ry: 74, rot: 0.4 },
        { x: 2050, y: 1160, rx: 88, ry: 62, rot: -0.3 },
        { x: 760, y: 1420, rx: 96, ry: 68, rot: 0.2 },
        { x: 2740, y: 1250, rx: 92, ry: 64, rot: 0.35 },
        { x: 1500, y: 2080, rx: 102, ry: 70, rot: -0.25 },
        { x: 2380, y: 2180, rx: 90, ry: 64, rot: 0.15 },
      ],
      theme: {
        grassKey: 'tiles/ground-mossy-grass', grassFallback: '#33472a',
        dirtKey: 'tiles/ground-dirt-path', dirtFallback: '#6b5a3c',
        flagKey: 'tiles/ground-flagstone', flagFallback: '#7b7863',
        tint: null,
        decalTotal: 1500,
        tuftCut: 0.44, mixedCut: 0.74,
        coverKeys: null,
        rimKinds: [
          { key: 'props/tree-pine', r: 12, w: 3 },
          { key: 'props/tree-pine-2', r: 15, w: 3 },
          { key: 'props/tree-oak', r: 22, w: 2 },
          { key: 'props/tree-dead', r: 13, w: 1 },
        ],
        groveKeys: null,
        minimap: {
          border: '#111d12', field: '#34462a',
          path: 'rgba(186,158,108,0.78)', patch: 'rgba(146,140,118,0.72)',
          wall: '#c9bda0', pillar: '#b9b09a', boulder: '#8a8978',
          tree: '#26391d', deadTree: '#4b5640',
          zoneFill: 'rgba(150,220,170,0.28)', zone: '#a8e6b4',
          campfire: '#ff9d44', brazier: '#ffd27a',
        },
        preview: { accent: '#8fd47a', glow: 'rgba(143,212,122,.45)' },
      },
      loot: {
        bonus: [{ id: 'ore', chance: 0.10 }, { id: 'soul_gem', chance: 0.06 }],
      },
    },
    {
      id: 'foundry',
      name: 'Ember Foundry',
      kicker: 'ASH-BLOWN FORGE YARDS',
      desc: 'A burnt forge quarter smothered in ember haze. Cultist fire-casters and stone golems guard the slag pits — richer gear and Soul Gems.',
      risk: 3,
      riskLabel: 'HIGH',
      duration: 600,
      rewardMul: 1.2,
      xpMul: 1.1,
      tierBonus: 1,
      rewardLine: '+20% loot value · loot tier +1 · Soul Gems',
      tags: ['Ash waste', 'Cultists & golems', 'Soul Gems'],
      monsters: 'Cultists · Golems · Raiders · Ember packs',
      lootLine: 'Soul Gems, Frost Crystals, Runesteel, epic gear',
      spawn: { x: 1600, y: 1350 },
      zones: [
        { id: 'ash', code: 'A', name: 'Ash Gate', x: 1600, y: 150, radius: 84 },
        { id: 'bellows', code: 'B', name: 'Bellows Gate', x: 3060, y: 1230, radius: 84 },
        { id: 'cinder', code: 'C', name: 'Cinder Stair', x: 880, y: 2260, radius: 84 },
        { id: 'west', code: 'D', name: 'Westwood Gate', x: 220, y: 1260, radius: 84 },
        { id: 'oldwood', code: 'E', name: 'Oldwood Gate', x: 560, y: 160, radius: 84 },
        { id: 'emberwatch', code: 'F', name: 'Emberwatch Gate', x: 2810, y: 1110, radius: 84, opensAfter: 0.45 },
        { id: 'duskwood', code: 'G', name: 'Duskwood Gate', x: 2680, y: 2140, radius: 84, opensAfter: 0.6 },
        { id: 'mirefen', code: 'H', name: 'Mirefen Gate', x: 2090, y: 2230, radius: 84, opensAfter: 0.7 },
      ],
      buildings: [
        { name: 'THE FOUNDRY', x0: 4, y0: 5, x1: 11, y1: 9 },
        { name: 'BELLOWS YARD', x0: 33, y0: 5, x1: 40, y1: 9 },
        { name: 'SLAG PITS', x0: 4, y0: 16, x1: 11, y1: 20 },
        { name: 'EMBER CATHEDRAL', x0: 35, y0: 17, x1: 42, y1: 21 },
        { name: 'ASHEN KEEP', x0: 18, y0: 25, x1: 26, y1: 29 },
      ],
      packCamps: RS.PACK_CAMPS,
      population: [
        { type: 'cultist', count: 3 },
        { type: 'golem', count: 2 },
        { type: 'goblin', count: 4 },
        { type: 'raider', count: 2 },
        { type: 'skeleton', count: 2 },
        { type: 'zombie', count: 2 },
        { type: 'spider', count: 1 },
        { type: 'wraith', count: 1 },
        { type: 'lich', count: 1 },
      ],
      zoneNames: {
        emberdeep: { name: 'Furnace Mouth', short: 'Furnace' },
        bloodfen: { name: 'Smelters Deep', short: 'Smelters' },
        witchlight: { name: 'Ashen Pits', short: 'Ashen' },
        mossback: { name: 'Bellows Flats', short: 'Bellows' },
        wardens: { name: 'Cinder Walk', short: 'Cinder' },
        reliquary: { name: 'Ember Yard', short: 'Ember' },
        mirefen: { name: 'Ashfall Hollow', short: 'Ashfall' },
        haven: { name: 'Slagside Camp', short: 'Slagside' },
      },
      zonePacks: {
        safe: [
          [{ type: 'goblin', count: 2 }, { type: 'skeleton', count: 1 }],
        ],
        mid: [
          [{ type: 'goblin', count: 2 }, { type: 'skeleton', count: 2 }],
          [{ type: 'raider', count: 2 }, { type: 'zombie', count: 1 }],
          [{ type: 'cultist', count: 1 }, { type: 'golem', count: 1 }],
          [{ type: 'spider', count: 2 }, { type: 'raider', count: 1 }],
        ],
        hot: [
          [{ type: 'cultist', count: 2 }, { type: 'golem', count: 1 }, { type: 'raider', count: 2 }],
          [{ type: 'cultist', count: 2 }, { type: 'wraith', count: 1 }, { type: 'golem', count: 1 }, { type: 'lich', count: 1 }],
          [{ type: 'golem', count: 2 }, { type: 'cultist', count: 2 }, { type: 'raider', count: 1 }],
        ],
      },
      floorExtras: [
        { x: 1720, y: 1480, rx: 168, ry: 112, rot: 0.1 },
        { x: 1608, y: 1390, rx: 86, ry: 58, rot: 0 },
        { x: 1200, y: 560, rx: 104, ry: 72, rot: 0.3 },
        { x: 2050, y: 900, rx: 92, ry: 64, rot: -0.3 },
        { x: 900, y: 1300, rx: 96, ry: 68, rot: 0.2 },
        { x: 2600, y: 1550, rx: 92, ry: 64, rot: 0.35 },
        { x: 1550, y: 2050, rx: 102, ry: 70, rot: -0.25 },
        { x: 2350, y: 2150, rx: 90, ry: 64, rot: 0.15 },
      ],
      theme: {
        grassKey: 'tiles/ground-mossy-grass', grassFallback: '#3c3223',
        dirtKey: 'tiles/ground-dirt-path', dirtFallback: '#7a5a38',
        flagKey: 'tiles/ground-flagstone', flagFallback: '#837464',
        tint: 'rgba(92,38,8,0.30)',
        decalTotal: 1050,
        tuftCut: 0.62, mixedCut: 0.86,
        coverKeys: [
          { key: 'fern-clump', weight: 28, minS: 0.30, maxS: 0.44 },
          { key: 'grass-clump-tall', weight: 26, minS: 0.30, maxS: 0.44 },
          { key: 'bush-round', weight: 18, minS: 0.28, maxS: 0.40 },
        ],
        rimKinds: [
          { key: 'props/tree-dead', r: 13, w: 4 },
          { key: 'props/tree-pine', r: 12, w: 3 },
          { key: 'props/tree-pine-2', r: 15, w: 2 },
          { key: 'props/tree-oak', r: 22, w: 1 },
        ],
        groveKeys: ['props/tree-dead', 'props/tree-pine', 'props/tree-dead'],
        minimap: {
          border: '#1d1108', field: '#5a4126',
          path: 'rgba(214,166,100,0.82)', patch: 'rgba(150,118,82,0.72)',
          wall: '#d2b891', pillar: '#c3aa7f', boulder: '#9a8568',
          tree: '#2c2116', deadTree: '#5c4a35',
          zoneFill: 'rgba(255,190,110,0.28)', zone: '#ffb066',
          campfire: '#ff9d44', brazier: '#ffd27a',
        },
        preview: { accent: '#ff9a4c', glow: 'rgba(255,154,76,.48)' },
      },
      loot: {
        bonus: [{ id: 'soul_gem', chance: 0.20 }, { id: 'coolant', chance: 0.10 }],
      },
    },
    {
      id: 'crypts',
      name: 'Sunken Crypts',
      kicker: 'DROWNED NECROPOLIS',
      desc: 'A drowned necropolis under a cold violet night. Wraiths and the restless dead stalk the vaults — Void Hearts and relics lie in the dark.',
      risk: 4,
      riskLabel: 'EXTREME',
      duration: 660,
      rewardMul: 1.35,
      xpMul: 1.2,
      tierBonus: 1,
      rewardLine: '+35% loot value · loot tier +1 · Void Hearts',
      tags: ['Drowned ruins', 'Wraiths & undead', 'Void Hearts'],
      monsters: 'Skeletons · Wraiths · Zombies · Lich packs',
      lootLine: 'Void Hearts, Frost Crystals, Arcane Cores, legendary gear',
      spawn: { x: 1600, y: 1300 },
      zones: [
        { id: 'bone', code: 'A', name: 'Bone Gate', x: 1600, y: 150, radius: 84 },
        { id: 'silent', code: 'B', name: 'Silent Shrine', x: 3050, y: 1240, radius: 84 },
        { id: 'sunken', code: 'C', name: 'Sunken Gate', x: 860, y: 2250, radius: 84 },
        { id: 'west', code: 'D', name: 'Westwood Gate', x: 210, y: 1250, radius: 84 },
        { id: 'oldwood', code: 'E', name: 'Oldwood Gate', x: 550, y: 160, radius: 84 },
        { id: 'emberwatch', code: 'F', name: 'Emberwatch Gate', x: 2800, y: 1110, radius: 84, opensAfter: 0.45 },
        { id: 'duskwood', code: 'G', name: 'Duskwood Gate', x: 2690, y: 2140, radius: 84, opensAfter: 0.6 },
        { id: 'mirefen', code: 'H', name: 'Mirefen Gate', x: 2080, y: 2230, radius: 84, opensAfter: 0.7 },
      ],
      buildings: [
        { name: 'OSSIFIED VAULT', x0: 5, y0: 5, x1: 12, y1: 9 },
        { name: 'GRAVE CHAPTER', x0: 34, y0: 5, x1: 41, y1: 9 },
        { name: 'HOLLOW RELIQUARY', x0: 5, y0: 22, x1: 12, y1: 26 },
        { name: 'CRYPT OF BONES', x0: 34, y0: 22, x1: 41, y1: 26 },
        { name: 'SILENT NAVE', x0: 18, y0: 27, x1: 26, y1: 30 },
      ],
      packCamps: RS.PACK_CAMPS,
      population: [
        { type: 'skeleton', count: 6 },
        { type: 'zombie', count: 4 },
        { type: 'wraith', count: 3 },
        { type: 'spider', count: 2 },
        { type: 'cultist', count: 1 },
        { type: 'golem', count: 1 },
        { type: 'raider', count: 1 },
        { type: 'lich', count: 1 },
      ],
      zoneNames: {
        emberdeep: { name: 'Ossuary Deep', short: 'Ossuary' },
        bloodfen: { name: "Lich's Seat", short: 'Lich' },
        witchlight: { name: 'Vault Mouth', short: 'Vault' },
        mossback: { name: 'Gravewalk', short: 'Gravewalk' },
        wardens: { name: 'Bonefield', short: 'Bonefield' },
        reliquary: { name: 'Silent Steps', short: 'Silent' },
        mirefen: { name: 'Drowned Row', short: 'Drowned' },
        haven: { name: 'Candlewick Landing', short: 'Candle' },
      },
      zonePacks: {
        safe: [
          [{ type: 'skeleton', count: 2 }, { type: 'zombie', count: 1 }],
        ],
        mid: [
          [{ type: 'skeleton', count: 2 }, { type: 'spider', count: 1 }],
          [{ type: 'zombie', count: 2 }, { type: 'skeleton', count: 1 }],
          [{ type: 'wraith', count: 2 }, { type: 'skeleton', count: 1 }],
          [{ type: 'spider', count: 2 }, { type: 'zombie', count: 1 }],
        ],
        hot: [
          [{ type: 'skeleton', count: 3 }, { type: 'wraith', count: 1 }, { type: 'golem', count: 1 }],
          [{ type: 'cultist', count: 2 }, { type: 'wraith', count: 1 }, { type: 'lich', count: 1 }, { type: 'golem', count: 1 }],
          [{ type: 'wraith', count: 2 }, { type: 'skeleton', count: 2 }, { type: 'golem', count: 1 }, { type: 'raider', count: 1 }],
        ],
      },
      floorExtras: [
        { x: 1720, y: 1430, rx: 168, ry: 112, rot: 0.1 },
        { x: 1608, y: 1340, rx: 86, ry: 58, rot: 0 },
        { x: 1180, y: 540, rx: 104, ry: 72, rot: 0.3 },
        { x: 2060, y: 880, rx: 92, ry: 64, rot: -0.3 },
        { x: 900, y: 1320, rx: 96, ry: 68, rot: 0.2 },
        { x: 2620, y: 1560, rx: 92, ry: 64, rot: 0.35 },
        { x: 1520, y: 2060, rx: 102, ry: 70, rot: -0.25 },
        { x: 2380, y: 2160, rx: 90, ry: 64, rot: 0.15 },
      ],
      theme: {
        grassKey: 'tiles/ground-mossy-grass', grassFallback: '#2a3630',
        dirtKey: 'tiles/ground-dirt-path', dirtFallback: '#4e4c56',
        flagKey: 'tiles/ground-flagstone', flagFallback: '#7c7b8c',
        tint: 'rgba(24,22,84,0.38)',
        decalTotal: 1100,
        tuftCut: 0.54, mixedCut: 0.84,
        coverKeys: [
          { key: 'props/flowers-white-patch', weight: 20, minS: 0.28, maxS: 0.42 },
          { key: 'props/fern-clump', weight: 28, minS: 0.30, maxS: 0.44 },
          { key: 'props/grass-clump-tall', weight: 24, minS: 0.30, maxS: 0.44 },
          { key: 'props/bush-round', weight: 16, minS: 0.28, maxS: 0.40 },
        ],
        rimKinds: [
          { key: 'props/tree-dead', r: 13, w: 4 },
          { key: 'props/tree-pine-2', r: 15, w: 2 },
          { key: 'props/tree-oak', r: 22, w: 2 },
          { key: 'props/tree-pine', r: 12, w: 2 },
        ],
        groveKeys: ['props/tree-dead', 'props/tree-oak', 'props/tree-pine-2'],
        minimap: {
          border: '#0d1024', field: '#2d3552',
          path: 'rgba(186,180,210,0.74)', patch: 'rgba(132,130,156,0.72)',
          wall: '#c8c1d6', pillar: '#bcb4cc', boulder: '#8b869a',
          tree: '#1b2036', deadTree: '#4a4d66',
          zoneFill: 'rgba(170,180,255,0.28)', zone: '#b8c4ff',
          campfire: '#ff9d44', brazier: '#ffd27a',
        },
        preview: { accent: '#a0a8ff', glow: 'rgba(160,168,255,.45)' },
      },
      loot: {
        bonus: [{ id: 'soul_gem', chance: 0.12 }, { id: 'void_core', chance: 0.09 }, { id: 'rare_core', chance: 0.10 }],
      },
    },
  ];

  // ------------------------------------------------------------ raid modifiers
  const MODIFIERS = [
    {
      id: 'standard', name: 'Standard Run', short: 'STANDARD',
      desc: 'No extra pressure, no extra bonus. Clean raid at the region’s normal timer.',
      durationMul: 1, enemyMul: 1, rewardMul: 1, eliteBoost: false,
      xpBonus: [],
    },
    {
      id: 'clock', name: 'Against the Clock', short: 'CLOCK',
      desc: '−2 min on the raid timer · +20% loot value · +80 Agility XP.',
      durationMul: 0.8, enemyMul: 1, rewardMul: 1.2, eliteBoost: false,
      xpBonus: [{ skill: 'agility', xp: 80 }],
    },
    {
      id: 'swarm', name: 'Monster Swarm', short: 'SWARM',
      desc: '+40% foes in every pack · +25% loot value · +80 Hitpoints XP.',
      durationMul: 1, enemyMul: 1.4, rewardMul: 1.25, eliteBoost: false,
      xpBonus: [{ skill: 'hitpoints', xp: 80 }],
    },
    {
      id: 'gilded', name: 'Gilded Hunt', short: 'GILDED',
      desc: 'More champions and affixes · +30% loot value · +80 Scavenging XP.',
      durationMul: 1, enemyMul: 1.1, rewardMul: 1.3, eliteBoost: true,
      xpBonus: [{ skill: 'scavenging', xp: 80 }],
    },
  ];

  // ------------------------------------------------------------ daily contract
  // One rotating contract per region. Day-of-year offset by one so the example
  // contract (3 Soul Gems from the Foundry) leads the cycle.
  const CONTRACTS = [
    {
      id: 'foundry_gems', region: 'foundry', item: 'soul_gem', count: 3,
      title: 'Extract with 3 Soul Gems from the Foundry',
      short: '3 Soul Gems · Foundry',
      desc: 'Smelted deep in the Ember Foundry. Carry three Soul Gems out alive.',
      rewardCoins: 1500,
      rewardXp: [{ skill: 'runecrafting', xp: 300 }],
    },
    {
      id: 'crypts_heart', region: 'crypts', item: 'void_core', count: 1,
      title: 'Extract with a Void Heart from the Sunken Crypts',
      short: 'Void Heart · Crypts',
      desc: 'A legendary relic still humming in the drowned vaults. Bring one home.',
      rewardCoins: 1800,
      rewardXp: [{ skill: 'magic', xp: 300 }],
    },
    {
      id: 'isle_ore', region: 'isle', item: 'ore', count: 5,
      title: 'Extract with 5 Rune Ore from the Ransacked Isle',
      short: '5 Rune Ore · Isle',
      desc: 'Mine or loot five Rune Ore from the old keep and carry them out.',
      rewardCoins: 1200,
      rewardXp: [{ skill: 'gathering', xp: 300 }],
    },
  ];

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function dayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function today() {
    const d = new Date();
    const start = new Date(d.getFullYear(), 0, 1);
    const doy = Math.floor((d.getTime() - start.getTime()) / 86400000);
    const idx = ((doy + 1) % CONTRACTS.length + CONTRACTS.length) % CONTRACTS.length;
    return CONTRACTS[idx];
  }

  function isCompletedToday() {
    const save = RS.Save && RS.Save.data;
    const c = save && save.contracts;
    return !!(c && c.day === dayKey() && c.completed === true);
  }

  function contractFor(id) {
    for (let i = 0; i < CONTRACTS.length; i++) if (CONTRACTS[i].id === id) return CONTRACTS[i];
    return null;
  }

  function regionFor(id) {
    for (let i = 0; i < REGIONS.length; i++) if (REGIONS[i].id === id) return REGIONS[i];
    return null;
  }

  function modifierFor(id) {
    for (let i = 0; i < MODIFIERS.length; i++) if (MODIFIERS[i].id === id) return MODIFIERS[i];
    return null;
  }

  function fmtDuration(sec) {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + pad2(r);
  }

  function rewardSummary(region, mod) {
    const base = region.rewardMul * (mod ? mod.rewardMul : 1);
    return Math.round((base - 1) * 100);
  }

  RS.Regions = {
    list: REGIONS,
    get: function (id) { return regionFor(id) || REGIONS[0]; },
    has: function (id) { return !!regionFor(id); },
    riskClass: function (r) {
      if (r.risk <= 2) return 'risk-moderate';
      if (r.risk === 3) return 'risk-high';
      return 'risk-extreme';
    },
  };

  RS.Modifiers = {
    list: MODIFIERS,
    get: function (id) { return modifierFor(id) || MODIFIERS[0]; },
  };

  RS.Contracts = {
    list: CONTRACTS,
    today: today,
    dayKey: dayKey,
    isCompletedToday: isCompletedToday,
    get: contractFor,
    countItem: function (items, id) {
      if (!items) return 0;
      let n = 0;
      for (let i = 0; i < items.length; i++) if (items[i].id === id) n += items[i].count || 0;
      return n;
    },
    meets: function (summary, regionId, contract) {
      if (!summary || !contract) return false;
      if (contract.region && contract.region !== regionId) return false;
      const items = summary.items || [];
      return RS.Contracts.countItem(items, contract.item) >= contract.count;
    },
    fmtDuration: fmtDuration,
    rewardSummary: rewardSummary,
  };
})();

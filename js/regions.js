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
      mobCamps: RS.MOB_CAMPS,
      campRosters: RS.CAMP_ROSTERS,
      population: RS.ENEMY_POPULATION,
      zonePacks: RS.ZONE_PACKS,
      floorExtras: null,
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
      monsters: 'Cultists · Golems · Raiders · Ember camps',
      lootLine: 'Soul Gems, Frost Crystals, Runesteel, epic gear',
      spawn: RS.SPAWN,
      zones: [
        { id: 'ash', code: 'A', name: 'Ash Gate', x: 12000, y: 520, radius: 84 },
        { id: 'bellows', code: 'B', name: 'Bellows Gate', x: 23300, y: 8000, radius: 84 },
        { id: 'cinder', code: 'C', name: 'Cinder Stair', x: 10400, y: 15400, radius: 84 },
        { id: 'west', code: 'D', name: 'Westwood Gate', x: 1400, y: 8000, radius: 84 },
        { id: 'oldwood', code: 'E', name: 'Oldwood Gate', x: 3600, y: 900, radius: 84 },
        { id: 'emberwatch', code: 'F', name: 'Emberwatch Gate', x: 21300, y: 7200, radius: 84, opensAfter: 0.45 },
        { id: 'duskwood', code: 'G', name: 'Duskwood Gate', x: 20500, y: 14000, radius: 84, opensAfter: 0.6 },
        { id: 'mirefen', code: 'H', name: 'Mirefen Gate', x: 15600, y: 14800, radius: 84, opensAfter: 0.7 },
      ],
      buildings: [
        { name: 'THE FOUNDRY', x0: 139, y0: 191, x1: 146, y1: 197 },
        { name: 'BELLOWS YARD', x0: 31, y0: 80, x1: 38, y1: 86 },
        { name: 'SLAG PITS', x0: 231, y0: 50, x1: 238, y1: 56 },
        { name: 'EMBER CATHEDRAL', x0: 264, y0: 178, x1: 271, y1: 184 },
        { name: 'ASHEN KEEP', x0: 299, y0: 74, x1: 306, y1: 80 },
      ],
      packCamps: RS.PACK_CAMPS,
      mobCamps: RS.MOB_CAMPS,
      campRosters: {
        safe: [{ type: 'goblin', count: 2 }, { type: 'skeleton', count: 2 }],
        mid:  [{ type: 'cultist', count: 1 }, { type: 'raider', count: 1 }, { type: 'goblin', count: 2 }],
        hot:  [{ type: 'cultist', count: 2 }, { type: 'golem', count: 1 }, { type: 'raider', count: 1 }],
      },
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
      floorExtras: null,
      theme: {
        grassKey: 'tiles/ground-mossy-grass', grassFallback: '#3c3223',
        dirtKey: 'tiles/ground-dirt-path', dirtFallback: '#7a5a38',
        flagKey: 'tiles/ground-flagstone', flagFallback: '#837464',
        tint: 'rgba(92,38,8,0.30)',
        decalTotal: 1050,
        tuftCut: 0.62, mixedCut: 0.86,
        coverKeys: [
          { key: 'props/fern-clump', weight: 28, minS: 0.30, maxS: 0.44 },
          { key: 'props/grass-clump-tall', weight: 26, minS: 0.30, maxS: 0.44 },
          { key: 'props/bush-round', weight: 18, minS: 0.28, maxS: 0.40 },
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
      monsters: 'Skeletons · Wraiths · Zombies · Lich dens',
      lootLine: 'Void Hearts, Frost Crystals, Arcane Cores, legendary gear',
      spawn: RS.SPAWN,
      zones: [
        { id: 'bone', code: 'A', name: 'Bone Gate', x: 12000, y: 520, radius: 84 },
        { id: 'silent', code: 'B', name: 'Silent Shrine', x: 23300, y: 8000, radius: 84 },
        { id: 'sunken', code: 'C', name: 'Sunken Gate', x: 10400, y: 15400, radius: 84 },
        { id: 'west', code: 'D', name: 'Westwood Gate', x: 1400, y: 8000, radius: 84 },
        { id: 'oldwood', code: 'E', name: 'Oldwood Gate', x: 3600, y: 900, radius: 84 },
        { id: 'emberwatch', code: 'F', name: 'Emberwatch Gate', x: 21300, y: 7200, radius: 84, opensAfter: 0.45 },
        { id: 'duskwood', code: 'G', name: 'Duskwood Gate', x: 20500, y: 14000, radius: 84, opensAfter: 0.6 },
        { id: 'mirefen', code: 'H', name: 'Mirefen Gate', x: 15600, y: 14800, radius: 84, opensAfter: 0.7 },
      ],
      buildings: [
        { name: 'OSSIFIED VAULT', x0: 139, y0: 191, x1: 146, y1: 197 },
        { name: 'GRAVE CHAPTER', x0: 31, y0: 80, x1: 38, y1: 86 },
        { name: 'HOLLOW RELIQUARY', x0: 231, y0: 50, x1: 238, y1: 56 },
        { name: 'CRYPT OF BONES', x0: 264, y0: 178, x1: 271, y1: 184 },
        { name: 'SILENT NAVE', x0: 299, y0: 74, x1: 306, y1: 80 },
      ],
      packCamps: RS.PACK_CAMPS,
      mobCamps: RS.MOB_CAMPS,
      campRosters: {
        safe: [{ type: 'skeleton', count: 2 }, { type: 'zombie', count: 2 }],
        mid:  [{ type: 'skeleton', count: 2 }, { type: 'wraith', count: 1 }, { type: 'zombie', count: 1 }],
        hot:  [{ type: 'wraith', count: 2 }, { type: 'skeleton', count: 1 }, { type: 'golem', count: 1 }],
      },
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
      floorExtras: null,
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

  // ------------------------------------------------------------ biomes
  // Whispering Woods is split into five distinct biomes laid out like the
  // world map: deep pine woods (north-west), Frostpeak rocky highlands
  // (north-east), the murky Mirebog swamp with slow mud (south-west), the
  // ruined Haven belt (centre / east) and the Silverwater lakeshore
  // (south-east). Each biome owns its ground wash, tree / prop mix, ground
  // scatter, minimap palette and walking speed. Polygons are in world pixels
  // and tile the whole 24,000 x 16,000 map without gaps.
  const BIOMES = [
    {
      id: 'pines',
      name: 'Oldwood Pines',
      tier: 2,
      short: 'PINES',
      kicker: 'DEEP PINE WOODS',
      desc: 'Old pines and needle-strewn forest floor around Lumber Village and the Oldwood gate.',
      harvest: 'wood',
      harvestCount: 14,
      campRosters: RS.BIOME_PACKS.pines,
      hint: 'Chop Oldwood pines for logs · goblins and scavengers prowl here',
      poly: [[0, 0], [10800, 0], [9900, 4500], [9200, 6200], [7700, 7500], [0, 8700]],
      label: [4000, 3800],
      labelColor: '#bfe6a0',
      speedMul: 1,
      mud: false,
      theme: {
        grassKey: 'tiles/ground-mossy-grass',
        grassFallback: '#253a26',
        grassTint: 'rgba(10, 48, 28, 0.38)',
        patchDark: '#08180a',
        patchLight: '#6f8c3c',
        dirtKey: 'tiles/ground-dirt-path',
        dirtFallback: '#5d4f36',
        flagKey: 'tiles/ground-flagstone',
        flagFallback: '#737160',
        decalTotal: 1200,
        tuftCut: 0.62, mixedCut: 0.9,
        decalTint: '#9a6a2c', decalTintAlpha: 0.42,
        coverKeys: [
          { key: 'props/fern-clump', weight: 34, minS: 0.30, maxS: 0.44 },
          { key: 'props/grass-clump-tall', weight: 28, minS: 0.30, maxS: 0.44 },
          { key: 'props/bush-round', weight: 20, minS: 0.28, maxS: 0.40 },
          { key: 'props/flowers-white-patch', weight: 8, minS: 0.27, maxS: 0.39 },
          { key: 'props/flowers-wild-meadow', weight: 10, minS: 0.26, maxS: 0.38 },
        ],
        rimKinds: [
          { key: 'props/tree-pine', r: 12, w: 6, tint: '#123d26', tintAlpha: 0.24 },
          { key: 'props/tree-pine-2', r: 15, w: 5, tint: '#123d26', tintAlpha: 0.24 },
          { key: 'props/tree-oak', r: 22, w: 1, tint: '#123d26', tintAlpha: 0.16 },
          { key: 'props/tree-dead', r: 13, w: 1, tint: '#3c4a32', tintAlpha: 0.18 },
        ],
        treeKinds: [
          { key: 'props/tree-pine', r: 12, w: 6, minS: 0.38, maxS: 0.48, tint: '#123d26', tintAlpha: 0.24 },
          { key: 'props/tree-pine-2', r: 15, w: 5, minS: 0.39, maxS: 0.50, tint: '#123d26', tintAlpha: 0.24 },
          { key: 'props/tree-oak', r: 22, w: 1, minS: 0.42, maxS: 0.50, tint: '#123d26', tintAlpha: 0.16 },
          { key: 'props/tree-dead', r: 13, w: 1, minS: 0.38, maxS: 0.46, tint: '#3c4a32', tintAlpha: 0.18 },
        ],
        copseChance: 0.52, copseMin: 4, copseMax: 7,
        loneTreeChance: 0.72,
        boulderChance: 0.34, boulderMinS: 0.24, boulderMaxS: 0.36,
        boulderTint: '#2a4a2a', boulderTintAlpha: 0.22,
        ruinFragments: 0.12,
        groundPatches: [
          { color: 'rgba(112, 76, 36, 0.30)', count: 46, rx: [40, 100], ry: [28, 62], alpha: 0.55 },
        ],
        minimap: {
          field: '#2b4a2a',
          tree: '#1b381a', deadTree: '#516046',
          path: 'rgba(190,162,112,0.76)', patch: 'rgba(148,146,124,0.72)',
          wall: '#c9bda0', pillar: '#b9b09a', boulder: '#8a8f78',
        },
      },
    },
    {
      id: 'highlands',
      name: 'Frostpeak Foothills',
      tier: 3,
      short: 'FROST',
      kicker: 'ROCKY HIGHLANDS',
      desc: 'Cold, stony uplands stepping up toward Frostpeak, dotted with boulders and frost-rimed pines.',
      harvest: 'ore',
      harvestCount: 12,
      campRosters: RS.BIOME_PACKS.highlands,
      hint: 'Mine rune ore veins · stone golems and cultists guard the foothills',
      poly: [[10800, 0], [24000, 0], [24000, 6300], [18400, 6000], [15600, 5600], [13200, 5200], [11500, 4900], [9900, 4500]],
      label: [19600, 1700],
      labelColor: '#d6ecff',
      speedMul: 1,
      mud: false,
      theme: {
        grassKey: 'tiles/ground-mossy-grass',
        grassFallback: '#47525c',
        grassTint: 'rgba(172, 198, 224, 0.30)',
        patchDark: '#263242',
        patchLight: '#c2d8ee',
        dirtKey: 'tiles/ground-dirt-path',
        dirtFallback: '#8c8d8c',
        flagKey: 'tiles/ground-flagstone',
        flagFallback: '#9aa0a8',
        decalTotal: 900,
        tuftCut: 0.5, mixedCut: 0.78,
        decalTint: '#a9c4e0', decalTintAlpha: 0.4,
        coverKeys: [
          { key: 'props/grass-clump-tall', weight: 28, minS: 0.30, maxS: 0.44, tint: '#c2d8ee', tintAlpha: 0.24 },
          { key: 'props/fern-clump', weight: 22, minS: 0.30, maxS: 0.42, tint: '#b8d2ea', tintAlpha: 0.28 },
          { key: 'props/bush-round', weight: 14, minS: 0.28, maxS: 0.40, tint: '#9bb8d2', tintAlpha: 0.24 },
          { key: 'props/flowers-white-patch', weight: 24, minS: 0.28, maxS: 0.42, tint: '#e4f2ff', tintAlpha: 0.22 },
          { key: 'props/flowers-wild-meadow', weight: 8, minS: 0.26, maxS: 0.38 },
        ],
        rimKinds: [
          { key: 'props/tree-pine-2', r: 15, w: 5, tint: '#b8d2ec', tintAlpha: 0.34 },
          { key: 'props/tree-pine', r: 12, w: 4, tint: '#b8d2ec', tintAlpha: 0.34 },
          { key: 'props/tree-dead', r: 13, w: 3, tint: '#b8d2ec', tintAlpha: 0.2 },
          { key: 'props/tree-oak', r: 22, w: 1, tint: '#b8d2ec', tintAlpha: 0.26 },
        ],
        treeKinds: [
          { key: 'props/tree-pine-2', r: 15, w: 4, minS: 0.39, maxS: 0.50, tint: '#b8d2ec', tintAlpha: 0.34 },
          { key: 'props/tree-pine', r: 12, w: 3, minS: 0.38, maxS: 0.48, tint: '#b8d2ec', tintAlpha: 0.34 },
          { key: 'props/tree-dead', r: 13, w: 3, minS: 0.38, maxS: 0.46, tint: '#b8d2ec', tintAlpha: 0.2 },
          { key: 'props/tree-oak', r: 22, w: 1, minS: 0.42, maxS: 0.50, tint: '#b8d2ec', tintAlpha: 0.26 },
        ],
        copseChance: 0.30, copseMin: 2, copseMax: 4,
        loneTreeChance: 0.52,
        boulderChance: 0.82, boulderMinS: 0.3, boulderMaxS: 0.5,
        boulderTint: '#b8d2ec', boulderTintAlpha: 0.24,
        ruinFragments: 0.2,
        groundPatches: [
          { color: 'rgba(214, 230, 246, 0.24)', count: 52, rx: [60, 140], ry: [40, 90], alpha: 0.7 },
        ],
        minimap: {
          field: '#495a63',
          tree: '#2c4b54', deadTree: '#7d8f9c',
          path: 'rgba(212,220,228,0.72)', patch: 'rgba(174,192,206,0.76)',
          wall: '#d6d6cf', pillar: '#c3c3bb', boulder: '#a8bcc9',
        },
      },
    },
    {
      id: 'mirebog',
      name: 'Mirebog',
      tier: 3,
      short: 'MIREBOG',
      kicker: 'MURKY SWAMP',
      desc: 'A sodden bog of dead trees, reeds and slow mud pools that drag at every step.',
      harvest: 'herb',
      harvestCount: 12,
      campRosters: RS.BIOME_PACKS.mirebog,
      hint: 'Pick swamp herbs · mud pools slow you and every monster',
      poly: [[0, 8700], [7700, 7500], [8600, 7900], [9100, 9000], [9000, 10400], [8600, 16000], [0, 16000]],
      label: [4500, 14400],
      labelColor: '#d8e0a0',
      speedMul: 0.58,
      mud: true,
      theme: {
        grassKey: 'tiles/ground-mossy-grass',
        grassFallback: '#3c3a1e',
        grassTint: 'rgba(74, 62, 20, 0.42)',
        patchDark: '#1c1808',
        patchLight: '#86843a',
        dirtKey: 'tiles/ground-dirt-path',
        dirtFallback: '#6d5a2e',
        flagKey: 'tiles/ground-flagstone',
        flagFallback: '#7a755e',
        decalTotal: 1150,
        tuftCut: 0.58, mixedCut: 0.86,
        decalTint: '#8a7a34', decalTintAlpha: 0.46,
        coverKeys: [
          { key: 'props/bush-round', weight: 28, minS: 0.28, maxS: 0.40, tint: '#7d8a3a', tintAlpha: 0.34 },
          { key: 'props/fern-clump', weight: 30, minS: 0.30, maxS: 0.44, tint: '#5f7030', tintAlpha: 0.3 },
          { key: 'props/grass-clump-tall', weight: 22, minS: 0.30, maxS: 0.44, tint: '#8a8a40', tintAlpha: 0.28 },
          { key: 'props/flowers-white-patch', weight: 8, minS: 0.26, maxS: 0.38, tint: '#d8e4b0', tintAlpha: 0.34 },
          { key: 'props/flowers-purple-patch', weight: 4, minS: 0.26, maxS: 0.36, tint: '#b8b0d0', tintAlpha: 0.3 },
        ],
        rimKinds: [
          { key: 'props/tree-dead', r: 13, w: 6, tint: '#8a7a3e', tintAlpha: 0.32 },
          { key: 'props/tree-oak', r: 22, w: 3, tint: '#6b7a3a', tintAlpha: 0.34 },
          { key: 'props/tree-pine', r: 12, w: 1, tint: '#5a6b30', tintAlpha: 0.3 },
          { key: 'props/tree-pine-2', r: 15, w: 1, tint: '#5a6b30', tintAlpha: 0.3 },
        ],
        treeKinds: [
          { key: 'props/tree-dead', r: 13, w: 4, minS: 0.38, maxS: 0.48, tint: '#8a7a3e', tintAlpha: 0.32 },
          { key: 'props/tree-oak', r: 22, w: 4, minS: 0.42, maxS: 0.52, tint: '#6b7a3a', tintAlpha: 0.34 },
          { key: 'props/tree-pine', r: 12, w: 1, minS: 0.38, maxS: 0.46, tint: '#5a6b30', tintAlpha: 0.3 },
          { key: 'props/tree-pine-2', r: 15, w: 1, minS: 0.39, maxS: 0.48, tint: '#5a6b30', tintAlpha: 0.3 },
        ],
        copseChance: 0.28, copseMin: 2, copseMax: 4,
        loneTreeChance: 0.56,
        boulderChance: 0.26, boulderMinS: 0.22, boulderMaxS: 0.34,
        boulderTint: '#6a7a44', boulderTintAlpha: 0.34,
        ruinFragments: 0.1,
        groundPatches: [
          { color: 'rgba(58, 54, 22, 0.30)', count: 40, rx: [60, 140], ry: [40, 90], alpha: 0.7 },
        ],
        minimap: {
          field: '#3f3d24',
          tree: '#262b18', deadTree: '#6a6a44',
          path: 'rgba(168,150,92,0.68)', patch: 'rgba(130,122,86,0.72)',
          wall: '#c9bda0', pillar: '#b9b09a', boulder: '#77755a',
        },
      },
    },
    {
      id: 'ruins',
      name: 'Ruined Haven',
      tier: 1,
      short: 'RUINS',
      kicker: 'OLD RUINS & VILLAGES',
      desc: 'The broken heart of the woods: tumbled walls, pillars and ruined village plots on warm stone-dust ground.',
      harvest: 'scrap',
      harvestCount: 10,
      campRosters: RS.BIOME_PACKS.ruins,
      hint: 'Gather ruined reliquaries · skeletons and cultists hold the ruins',
      poly: [[7700, 7500], [9200, 6200], [9900, 4500], [11500, 4900], [13200, 5200], [15600, 5600], [18400, 6000], [24000, 6300], [24000, 13100], [20000, 13500], [18200, 13100], [16600, 12800], [13200, 13000], [12600, 16000], [8600, 16000], [9000, 10400], [9100, 9000], [8600, 7900]],
      label: [14500, 9800],
      labelColor: '#ffdc9a',
      speedMul: 1,
      mud: false,
      theme: {
        grassKey: 'tiles/ground-mossy-grass',
        grassFallback: '#4a3c24',
        grassTint: 'rgba(156, 108, 54, 0.26)',
        patchDark: '#3c2c18',
        patchLight: '#b09058',
        dirtKey: 'tiles/ground-dirt-path',
        dirtFallback: '#8a6d45',
        flagKey: 'tiles/ground-flagstone',
        flagFallback: '#8f8770',
        decalTotal: 1250,
        tuftCut: 0.48, mixedCut: 0.8,
        decalTint: '#c2a068', decalTintAlpha: 0.26,
        coverKeys: [
          { key: 'props/flowers-white-patch', weight: 18, minS: 0.28, maxS: 0.42 },
          { key: 'props/flowers-purple-patch', weight: 16, minS: 0.28, maxS: 0.42 },
          { key: 'props/flowers-wild-meadow', weight: 18, minS: 0.27, maxS: 0.41 },
          { key: 'props/grass-clump-tall', weight: 24, minS: 0.30, maxS: 0.44 },
          { key: 'props/fern-clump', weight: 20, minS: 0.30, maxS: 0.44 },
          { key: 'props/bush-round', weight: 16, minS: 0.28, maxS: 0.40 },
        ],
        rimKinds: [
          { key: 'props/tree-oak', r: 22, w: 4, tint: '#c8a878', tintAlpha: 0.14 },
          { key: 'props/tree-dead', r: 13, w: 3, tint: '#b89a6a', tintAlpha: 0.18 },
          { key: 'props/tree-pine', r: 12, w: 2, tint: '#c8a878', tintAlpha: 0.14 },
          { key: 'props/tree-pine-2', r: 15, w: 2, tint: '#c8a878', tintAlpha: 0.14 },
        ],
        treeKinds: [
          { key: 'props/tree-oak', r: 22, w: 4, minS: 0.42, maxS: 0.50, tint: '#c8a878', tintAlpha: 0.14 },
          { key: 'props/tree-dead', r: 13, w: 2, minS: 0.38, maxS: 0.46, tint: '#b89a6a', tintAlpha: 0.18 },
          { key: 'props/tree-pine', r: 12, w: 1, minS: 0.38, maxS: 0.46, tint: '#c8a878', tintAlpha: 0.14 },
          { key: 'props/tree-pine-2', r: 15, w: 1, minS: 0.39, maxS: 0.48, tint: '#c8a878', tintAlpha: 0.14 },
        ],
        copseChance: 0.32, copseMin: 2, copseMax: 4,
        loneTreeChance: 0.6,
        boulderChance: 0.42, boulderMinS: 0.26, boulderMaxS: 0.4,
        boulderTint: '#b8a98a', boulderTintAlpha: 0.18,
        ruinFragments: 0.85,
        groundPatches: [
          { color: 'rgba(150, 112, 64, 0.24)', count: 44, rx: [50, 120], ry: [34, 80], alpha: 0.65 },
        ],
        minimap: {
          field: '#405a30',
          tree: '#2c3a22', deadTree: '#6a6446',
          path: 'rgba(206,176,126,0.8)', patch: 'rgba(166,158,130,0.8)',
          wall: '#d2c5a6', pillar: '#c4b79c', boulder: '#9a9480',
        },
      },
    },
    {
      id: 'shore',
      name: 'Silverwater Shore',
      tier: 2,
      short: 'SHORE',
      kicker: 'LAKESHORE & RIVERBANK',
      desc: 'Pale sand and reeds along the Silverwater lake and the winding riverbank.',
      harvest: 'fish',
      harvestCount: 8,
      campRosters: RS.BIOME_PACKS.shore,
      hint: 'Fish the Silverwater shore · spiders and scavengers hunt the bank',
      poly: [[12600, 16000], [13200, 13000], [16600, 12800], [18200, 13100], [20000, 13500], [24000, 13100], [24000, 16000]],
      label: [19000, 15450],
      labelColor: '#d6f0e0',
      speedMul: 1,
      mud: false,
      theme: {
        grassKey: 'tiles/ground-mossy-grass',
        grassFallback: '#42504a',
        grassTint: 'rgba(160, 190, 168, 0.24)',
        patchDark: '#263a30',
        patchLight: '#b0d0b0',
        dirtKey: 'tiles/ground-dirt-path',
        dirtFallback: '#a8946c',
        flagKey: 'tiles/ground-flagstone',
        flagFallback: '#8e8c7c',
        decalTotal: 1000,
        tuftCut: 0.5, mixedCut: 0.76,
        decalTint: '#c8d8a8', decalTintAlpha: 0.32,
        coverKeys: [
          { key: 'props/grass-clump-tall', weight: 30, minS: 0.30, maxS: 0.44, tint: '#c8e0d0', tintAlpha: 0.16 },
          { key: 'props/fern-clump', weight: 20, minS: 0.30, maxS: 0.44, tint: '#a8c8b8', tintAlpha: 0.2 },
          { key: 'props/bush-round', weight: 22, minS: 0.28, maxS: 0.40, tint: '#8ab0a0', tintAlpha: 0.22 },
          { key: 'props/flowers-white-patch', weight: 14, minS: 0.28, maxS: 0.42 },
          { key: 'props/flowers-wild-meadow', weight: 12, minS: 0.27, maxS: 0.41 },
        ],
        rimKinds: [
          { key: 'props/tree-oak', r: 22, w: 4, tint: '#8ab8b0', tintAlpha: 0.25 },
          { key: 'props/tree-pine', r: 12, w: 2, tint: '#8ab8b0', tintAlpha: 0.22 },
          { key: 'props/tree-pine-2', r: 15, w: 2, tint: '#8ab8b0', tintAlpha: 0.22 },
          { key: 'props/tree-dead', r: 13, w: 2, tint: '#8ab8b0', tintAlpha: 0.25 },
        ],
        treeKinds: [
          { key: 'props/tree-oak', r: 22, w: 4, minS: 0.42, maxS: 0.52, tint: '#8ab8b0', tintAlpha: 0.25 },
          { key: 'props/tree-pine', r: 12, w: 2, minS: 0.38, maxS: 0.48, tint: '#8ab8b0', tintAlpha: 0.22 },
          { key: 'props/tree-pine-2', r: 15, w: 2, minS: 0.39, maxS: 0.50, tint: '#8ab8b0', tintAlpha: 0.22 },
          { key: 'props/tree-dead', r: 13, w: 2, minS: 0.38, maxS: 0.46, tint: '#8ab8b0', tintAlpha: 0.25 },
        ],
        copseChance: 0.28, copseMin: 2, copseMax: 4,
        loneTreeChance: 0.56,
        boulderChance: 0.5, boulderMinS: 0.24, boulderMaxS: 0.38,
        boulderTint: '#a8c4b8', boulderTintAlpha: 0.22,
        ruinFragments: 0.15,
        groundPatches: [
          { color: 'rgba(200, 188, 148, 0.22)', count: 38, rx: [50, 120], ry: [34, 80], alpha: 0.6 },
        ],
        minimap: {
          field: '#4a6058',
          tree: '#2c4a3c', deadTree: '#748a7e',
          path: 'rgba(210,190,150,0.78)', patch: 'rgba(176,166,136,0.75)',
          wall: '#d6d0bc', pillar: '#c4beaa', boulder: '#9bb0a4',
        },
      },
    },
  ];

  function inPoly(poly, x, y) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  function polyCenter(poly) {
    let x = 0, y = 0;
    for (let i = 0; i < poly.length; i++) { x += poly[i][0]; y += poly[i][1]; }
    return { x: x / poly.length, y: y / poly.length };
  }

  function biomeAt(x, y) {
    for (let i = 0; i < BIOMES.length; i++) {
      if (inPoly(BIOMES[i].poly, x, y)) return BIOMES[i];
    }
    // Fallback: nearest biome centre (only for points outside the polygons).
    let best = BIOMES[0], bestD = Infinity;
    for (let i = 0; i < BIOMES.length; i++) {
      const c = polyCenter(BIOMES[i].poly);
      const d = (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y);
      if (d < bestD) { bestD = d; best = BIOMES[i]; }
    }
    return best;
  }

  function biomeFor(id) {
    for (let i = 0; i < BIOMES.length; i++) if (BIOMES[i].id === id) return BIOMES[i];
    return null;
  }

  // Distinct Zone Danger & Reward Tiers (Tier 1 Heartland -> Tier 4 Sanctum).
  const ZONE_DANGER_TIERS = {
    1: {
      tier: 1, name: 'Heartland', label: 'TIER 1 · HEARTLAND', short: 'T1',
      color: '#8fe4a0', lootMul: 1.0, xpMul: 1.0,
      rewardNote: 'Standard loot · iron & logs',
      mats: ['scrap_metal', 'wiring'],
    },
    2: {
      tier: 2, name: 'Frontier', label: 'TIER 2 · FRONTIER', short: 'T2',
      color: '#ffd166', lootMul: 1.18, xpMul: 1.15,
      rewardNote: '+18% loot value · rune ore & herbs',
      mats: ['ore', 'herb', 'fish'],
    },
    3: {
      tier: 3, name: 'Perilous', label: 'TIER 3 · PERILOUS', short: 'T3',
      color: '#ff8a4c', lootMul: 1.40, xpMul: 1.30,
      rewardNote: '+40% loot value · soul gems & rune ore',
      mats: ['ore', 'soul_gem', 'herb'],
    },
    4: {
      tier: 4, name: 'Sanctum', label: 'TIER 4 · SANCTUM', short: 'T4',
      color: '#d48cff', lootMul: 1.75, xpMul: 1.50,
      rewardNote: '+75% loot value · epic & legendary relics',
      mats: ['soul_gem', 'void_core', 'ore'],
    },
  };
  RS.ZONE_DANGER_TIERS = ZONE_DANGER_TIERS;

  function tierInfo(tierNum) {
    const n = Math.max(1, Math.min(4, Math.round(tierNum || 1)));
    return ZONE_DANGER_TIERS[n] || ZONE_DANGER_TIERS[1];
  }

  function passAt(x, y) {
    const passes = (RS.Mountains && RS.Mountains.passes) ? RS.Mountains.passes : [];
    for (let i = 0; i < passes.length; i++) {
      const p = passes[i];
      if (!p || !p.road || !p.road.length) continue;
      for (let j = 0; j < p.road.length; j++) {
        const pt = p.road[j];
        const dx = x - pt[0], dy = y - pt[1];
        if (dx * dx + dy * dy <= 280 * 280) return p;
      }
    }
    return null;
  }

  function tierForPoint(x, y, world) {
    if (world && world.isDungeon) return tierInfo(4);
    const lairs = (world && world.bossLairs) || RS.BOSS_LAIRS || [];
    for (let i = 0; i < lairs.length; i++) {
      const l = lairs[i];
      const r = (l.radius || 560) + 40;
      const dx = x - l.x, dy = y - l.y;
      if (dx * dx + dy * dy <= r * r) return tierInfo(4);
    }
    if (!world?.continentProfile && passAt(x, y)) return tierInfo(3);
    const b = world?.biomeAt ? world.biomeAt(x,y) : biomeAt(x, y);
    return tierInfo((b && b.tier) || 1);
  }

  RS.Biomes = {
    list: BIOMES,
    at: biomeAt,
    get: biomeFor,
    has: function (id) { return !!biomeFor(id); },
    inPoly: inPoly,
    passAt: passAt,
    tierInfo: tierInfo,
    tierForPoint: tierForPoint,
    TIERS: ZONE_DANGER_TIERS,
    // Camp roster for a biome's danger tier (safe / mid / hot), or null.
    rosterFor: function (id, tierName) {
      const b = biomeFor(id);
      if (!b || !b.campRosters) return null;
      return b.campRosters[tierName] || null;
    },
    // Harvest resource node type placed in a biome.
    harvestFor: function (id) {
      const b = biomeFor(id);
      return b && b.harvest ? b.harvest : null;
    },
  };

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
      desc: '+40% foes in every camp · Stormfang’s Tempest patrol can watch the road · +25% loot value · +80 Hitpoints XP.',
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

  // ------------------------------------------------------------ contracts
  // Every raid offers three contracts to pick from before deploy: one rotating
  // "daily contract" tied to a region and item (the original three CONTRACTS),
  // plus two rotating objectives that can be chased in any region — a boss
  // hunt, a highland harvest, a lost-camp clear, locked chests or a dungeon.
  // The chosen contract is tracked live on the raid HUD and pays coins and XP
  // only when the raider extracts alive.
  const CONTRACTS = [
    {
      id: 'foundry_gems', kind: 'item', region: 'foundry', item: 'soul_gem', count: 3,
      icon: 'soul_gem', accent: '#ff9a5c',
      title: 'Extract with 3 Soul Gems from the Foundry',
      short: '3 Soul Gems · Foundry',
      desc: 'Smelted deep in the Ember Foundry. Carry three Soul Gems out alive.',
      rewardCoins: 1500,
      rewardXp: [{ skill: 'runecrafting', xp: 300 }],
    },
    {
      id: 'crypts_heart', kind: 'item', region: 'crypts', item: 'void_core', count: 1,
      icon: 'void_core', accent: '#c8a2ff',
      title: 'Extract with a Void Heart from the Sunken Crypts',
      short: 'Void Heart · Crypts',
      desc: 'A legendary relic still humming in the drowned vaults. Bring one home.',
      rewardCoins: 1800,
      rewardXp: [{ skill: 'magic', xp: 300 }],
    },
    {
      id: 'isle_ore', kind: 'item', region: 'isle', item: 'ore', count: 5,
      icon: 'ore', accent: '#ffb066',
      title: 'Extract with 5 Rune Ore from the Ransacked Isle',
      short: '5 Rune Ore · Isle',
      desc: 'Mine or loot five Rune Ore from the old keep and carry them out.',
      rewardCoins: 1200,
      // Real Gathering skill is 'salvaging' (displayed as "Gathering").
      rewardXp: [{ skill: 'salvaging', xp: 300 }],
    },
    {
      // Gated daily: only joins the lead rotation on Verdant market days while
      // the real continent runtime reports the Verdant Marches gate open.
      // Fail closed (never offered) when the runtime or profile is absent.
      // The reward uses the real salvaging skill (displayed as "Gathering").
      id: 'verdant_tribute', kind: 'item', region: 'verdant', item: 'willow_logs', count: 3, gated: true,
      icon: 'logs', accent: '#8fe4a0',
      title: 'Extract with 3 Willow Logs from the Verdant Marches',
      short: '3 Willow Logs · Verdant',
      desc: 'Fresh-cut willow from the tallwood canopy. Carry three logs out of the Verdant Marches.',
      rewardCoins: 1000,
      rewardXp: [{ skill: 'salvaging', xp: 200 }],
    },
    {
      id: 'slay_treant', kind: 'boss', boss: 'elder_treant', bossName: 'Elder Treant', count: 1,
      icon: 'contract_boss', accent: '#8fe4a0',
      title: 'Slay the Elder Treant',
      short: 'Slay Elder Treant',
      desc: 'Hunt down the Elder Treant in its deep-woods lair and cut it down before you extract.',
      rewardCoins: 900,
      rewardXp: [{ skill: 'attack', xp: 200 }],
    },
    {
      // Highland ore veins yield the native upper tiers (mithril/runite), so
      // the harvest counts any ore grade from the accepted list below.
      id: 'ore_highlands', kind: 'harvest', biome: 'highlands', nodeType: 'ore',
      item: 'ore', items: ['ore', 'mithril_ore', 'runite_ore'], itemName: 'Ore', count: 5,
      icon: 'contract_harvest', accent: '#ffb066',
      title: 'Gather 5 Ore in the Highlands',
      short: '5 Ore · Highlands',
      desc: 'Mine mithril or runite ore from the Frostpeak Foothills veins and bring the raid home.',
      rewardCoins: 1100,
      rewardXp: [{ skill: 'salvaging', xp: 250 }],
    },
    {
      id: 'lost_camp', kind: 'camp', campId: 'camp_lost', campName: 'The Lost Camp', count: 1,
      icon: 'contract_camp', accent: '#ffd166',
      title: 'Find the Lost Camp',
      short: 'Find the Lost Camp',
      desc: 'Locate the hidden camp in the Ruined Haven and drive out the raiders dug in there.',
      rewardCoins: 1300,
      rewardXp: [{ skill: 'scavenging', xp: 220 }],
    },
    {
      id: 'unlock_chests', kind: 'unlock', count: 2,
      icon: 'contract_unlock', accent: '#ffb066',
      title: 'Open 2 locked chests',
      short: 'Open 2 Locked Chests',
      desc: 'Find Iron Keys, turn two locked chests or vault lockers, then extract.',
      rewardCoins: 1000,
      rewardXp: [{ skill: 'scavenging', xp: 200 }],
    },
    {
      id: 'clear_dungeon', kind: 'dungeon', count: 1,
      icon: 'contract_dungeon', accent: '#c8a2ff',
      title: 'Clear a dungeon',
      short: 'Clear a Dungeon',
      desc: 'Enter a cave, crypt or mine, cut through its rooms and fell the sanctum boss.',
      rewardCoins: 1400,
      rewardXp: [{ skill: 'magic', xp: 250 }],
    },
    {
      // Gated weekly: joins only the second objective card on day-of-year % 7
      // === 0 while the real continent runtime reports the Storm gate open and
      // the authored Siren's Road transit descriptor is live. Fail closed
      // (never offered) otherwise, and never part of the base objective
      // rotation. The proof is a full physical walk of the resolved route;
      // the reward uses the real agility skill.
      id: 'storm_reconnaissance', kind: 'reconnaissance', region: 'storm',
      routeId: 'storm-siren-salt-lantern-fork',
      destinationPlaceId: 'storm-extract', destinationName: 'Salt Lantern',
      icon: 'contract_dungeon', accent: '#8fe4a0',
      title: 'Walk Siren\u2019s Road to the Salt Lantern',
      short: 'Siren\u2019s Road \u00b7 Storm',
      desc: 'From the Siren\u2019s Teeth fork, walk the whole coastal road \u2014 sheltered cliffs or the exposed shore \u2014 then extract at the Salt Lantern gate.',
      rewardCoins: 900,
      rewardXp: [{ skill: 'agility', xp: 180 }],
    },
    {
      // Gated weekly named boss: joins only the second objective card slot
      // on day-of-year % 7 === 4 while the real continent runtime reports the
      // Tidemarch gate open. Fail closed (never offered) otherwise, and never
      // part of the base objective rotation. The proof is the genuine personal
      // death of the authored Coral Leviathan lair actor; the reward uses the
      // real strength skill.
      id: 'tide_leviathan_bounty', kind: 'boss', region: 'tide', gated: true,
      boss: 'wolf_matriarch', bossPlaceId: 'tide-boss',
      bossName: 'The Coral Leviathan', count: 1,
      icon: 'contract_boss', accent: '#6fd6ff',
      title: 'Slay the Coral Leviathan',
      short: 'Coral Leviathan · Tide',
      desc: 'Track the authored Coral Leviathan to its lair in the Tidemarch Isles, cut it down yourself and extract.',
      rewardCoins: 1200,
      rewardXp: [{ skill: 'strength', xp: 220 }],
    },
  ];
  const ITEM_CONTRACTS = CONTRACTS.filter(function (c) { return c.kind === 'item' && !c.gated; });
  // The gated weekly reconnaissance card is deliberately excluded from the
  // base objective rotation: it only ever replaces the second offered card on
  // its own cadence day (see offered()).
  const OBJECTIVE_CONTRACTS = CONTRACTS.filter(function (c) {
    return !c.gated && c.kind !== 'item' && c.kind !== 'reconnaissance';
  });

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function dayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function dayOfYear() {
    // Compare local calendar components via Date.UTC so a daylight-saving
    // clock shift can never move the day-of-year mid-day: the same local
    // dayKey always maps to the same rotation, and the next local midnight
    // (not the next 00:00 UTC instant) is what rotates the offerings.
    const d = new Date();
    const start = Date.UTC(d.getFullYear(), 0, 1);
    const todayUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.floor((todayUtc - start) / 86400000);
  }

  // Whether the Verdant Marches gate is live right now. Fail closed whenever
  // the continent runtime is not installed, the profile is not registered or
  // the gate itself is not satisfied.
  function verdantGateOpen() {
    try {
      if (!RS.ContinentRuntime || typeof RS.ContinentRuntime.gate !== 'function') return false;
      const g = RS.ContinentRuntime.gate('verdant');
      return !!(g && g.ok === true);
    } catch (err) {
      return false;
    }
  }

  // Verdant market days: one day out of every seven (day-of-year cadence), so
  // the gated tribute keeps the weekly rhythm without disturbing the default
  // rotation on other days.
  function isVerdantMarketDay(doy) {
    return doy % 7 === 2;
  }

  // Whether the Stormfang Coast gate is live right now. Fail closed whenever
  // the continent runtime is not installed, the profile is not registered or
  // the gate itself is not satisfied.
  function stormGateOpen() {
    try {
      if (!RS.ContinentRuntime || typeof RS.ContinentRuntime.gate !== 'function') return false;
      const g = RS.ContinentRuntime.gate('storm');
      return !!(g && g.ok === true);
    } catch (err) {
      return false;
    }
  }

  // Storm reconnaissance days: the other day out of every seven (day-of-year
  // cadence), mirroring the Verdant market rhythm.
  function isStormReconDay(doy) {
    return doy % 7 === 0;
  }

  // Whether the Tidemarch Isles gate is live right now. Fail closed whenever
  // the continent runtime is not installed, the profile is not registered or
  // the gate itself is not satisfied.
  function tideGateOpen() {
    try {
      if (!RS.ContinentRuntime || typeof RS.ContinentRuntime.gate !== 'function') return false;
      const g = RS.ContinentRuntime.gate('tide');
      return !!(g && g.ok === true);
    } catch (err) {
      return false;
    }
  }

  // Tide bounty days: one day out of every seven (day-of-year cadence),
  // distinct from the Verdant (%7 === 2) and Storm (%7 === 0) rhythms.
  function isTideBountyDay(doy) {
    return doy % 7 === 4;
  }

  // The authored Siren's Road transit descriptor must be live in the real
  // storm profile: exact fork id, Salt Lantern destination, a real junction
  // and both authored branch point lists. Fail closed on any missing piece.
  function stormReconDescriptorReady() {
    try {
      if (!RS.ContinentRuntime || typeof RS.ContinentRuntime.getProfile !== 'function') return false;
      const p = RS.ContinentRuntime.getProfile('storm');
      const list = p && p.transitRoutes;
      if (!Array.isArray(list) || list.length !== 1) return false;
      const d = list[0];
      if (!d || d.id !== 'storm-siren-salt-lantern-fork') return false;
      if (d.destinationPlaceId !== 'storm-extract') return false;
      if (!Array.isArray(d.junction) || d.junction.length !== 2) return false;
      if (!Array.isArray(d.nominalPoints) || d.nominalPoints.length < 2) return false;
      if (!Array.isArray(d.shelteredPoints) || d.shelteredPoints.length < 2) return false;
      return true;
    } catch (err) {
      return false;
    }
  }

  // Three contracts offered each day: the rotating regional daily contract
  // plus two consecutive rotating objectives. The pair rotates through the
  // objectives so every goal comes around every few days. On Verdant market
  // days, an open Verdant gate swaps the lead slot for the gated
  // verdant_tribute. On Storm recon days with an open Storm gate and the live
  // Siren's Road descriptor, the gated weekly storm_reconnaissance replaces
  // only the second objective card; the count and the base rotation never
  // change.
  function offered() {
    const doy = dayOfYear();
    let lead;
    if (isVerdantMarketDay(doy) && verdantGateOpen()) {
      lead = contractFor('verdant_tribute') || ITEM_CONTRACTS[0];
    } else {
      const leadIdx = ((doy + 1) % ITEM_CONTRACTS.length + ITEM_CONTRACTS.length) % ITEM_CONTRACTS.length;
      lead = ITEM_CONTRACTS[leadIdx];
    }
    const n = OBJECTIVE_CONTRACTS.length;
    const a = ((doy + 4) % n + n) % n;
    const b = (a + 1) % n;
    const list = [lead, OBJECTIVE_CONTRACTS[a], OBJECTIVE_CONTRACTS[b]];
    if (isStormReconDay(doy) && stormGateOpen() && stormReconDescriptorReady()) {
      const recon = contractFor('storm_reconnaissance');
      if (recon) list[2] = recon;
    }
    if (isTideBountyDay(doy) && tideGateOpen()) {
      const bounty = contractFor('tide_leviathan_bounty');
      if (bounty) list[2] = bounty;
    }
    return list;
  }

  function today() {
    const list = offered();
    return list[0] || null;
  }

  // Whether a contract was already claimed today. Old v12 saves only stored a
  // single `completed` flag for the lead daily contract; keep that behaviour
  // readable while newer saves list every claimed contract id in `ids`.
  function isCompletedToday(contractId) {
    const save = RS.Save && RS.Save.data;
    const c = save && save.contracts;
    if (!c || c.day !== dayKey()) return false;
    const ids = Array.isArray(c.ids) ? c.ids : [];
    if (contractId) {
      if (ids.indexOf(contractId) !== -1) return true;
      if (ids.length === 0 && c.completed === true) {
        const lead = today();
        return !!(lead && lead.id === contractId);
      }
      return false;
    }
    return c.completed === true || ids.length > 0;
  }

  function contractFor(id) {
    for (let i = 0; i < CONTRACTS.length; i++) if (CONTRACTS[i].id === id) return CONTRACTS[i];
    return null;
  }

  function countItems(items, id) {
    if (!items) return 0;
    let n = 0;
    for (let i = 0; i < items.length; i++) if (items[i].id === id) n += items[i].count || 0;
    return n;
  }

  function fmtCoins(n) {
    if (RS.Items && RS.Items.fmtValue) return RS.Items.fmtValue(n || 0);
    return String(n || 0) + ' gp';
  }

  // Live raid-side tracker for the chosen contract. main.js creates one per
  // raid, combat/loot hooks feed it events and updateHud renders its progress.
  function ContractTracker(contract, regionId) {
    this.contract = contract;
    this.regionId = regionId || null;
    this.kind = contract.kind || 'item';
    this.goal = contract.count || 1;
    this.count = 0;
    this.done = false;
    this.detail = '';
    this._bossSlain = false;
    this._dungeonSlain = false;
    this._harvested = 0;
    this._unlocks = 0;
    this._campFound = false;
    this._campCleared = false;
    // Storm reconnaissance witness (kind 'reconnaissance'): a per-frame
    // physical route proof. Never persisted, never timer-driven: only real
    // continuous movement frames observed through update() can advance it.
    this._reconPhase = 'seek';   // seek -> committed -> done
    this._reconBranch = null;    // 'sheltered' | 'exposed' once committed
    this._reconCursor = 0;       // next authored waypoint index to reach
    this._reconLast = null;      // last observed live position {x, y}
    this._reconSawJunction = false; // the real fork was physically stood on
  }

  ContractTracker.prototype.regionOk = function () {
    return !this.contract.region || this.contract.region === this.regionId;
  };

  ContractTracker.prototype.itemName = function () {
    if (this.contract.itemName) return this.contract.itemName;
    const d = RS.ITEMS && RS.ITEMS[this.contract.item];
    return d ? d.name : String(this.contract.item || '');
  };

  ContractTracker.prototype.biomeName = function () {
    const b = RS.Biomes && RS.Biomes.get ? RS.Biomes.get(this.contract.biome) : null;
    return b ? b.name : String(this.contract.biome || '');
  };

  ContractTracker.prototype.contractRegionName = function () {
    const r = regionFor(this.contract.region);
    return r ? r.name : String(this.contract.region || '');
  };

  ContractTracker.prototype.fmtDist = function (px, mpp) {
    return Math.max(0, Math.round(px * mpp)) + ' m';
  };

  ContractTracker.prototype.itemCount = function (inv) {
    const id = this.contract.item;
    let n = 0;
    if (!inv) return 0;
    const lists = [inv.items, inv.consumables];
    for (let l = 0; l < lists.length; l++) {
      const arr = lists[l];
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) if (arr[i].id === id) n += arr[i].count || 0;
    }
    return n;
  };

  ContractTracker.prototype.update = function (dt, ctx) {
    ctx = ctx || {};
    const contract = this.contract;
    const kind = this.kind;
    const player = ctx.player || null;
    const world = ctx.world || null;
    const combat = ctx.combat || null;
    const lootSys = ctx.lootSys || null;
    const mpp = RS.CFG && RS.CFG.metersPerPx ? RS.CFG.metersPerPx : 1 / 16;

    if (kind === 'item') {
      const inv = lootSys && lootSys.inv;
      const n = this.itemCount(inv);
      this.count = Math.min(n, this.goal);
      // Live region authority: extraction pays against the region the raid
      // is actually in now (main.travelRegion swaps world/raid.region without
      // re-creating this tracker), so follow the active world's region. A
      // DungeonWorld carries its parent overworld region, so entering a
      // dungeon preserves the last correct exterior region and exiting
      // restores it. Payout policy itself is unchanged (Contracts.meets).
      const liveRegion = world && world.region && world.region.id;
      if (liveRegion) this.regionId = liveRegion;
      this.done = this.regionOk() && this.count >= this.goal;
      this.detail = this.regionOk() ? 'Carry them out in your pack' : 'Runs in ' + this.contractRegionName();
    } else if (kind === 'harvest') {
      this.count = Math.min(this._harvested, this.goal);
      this.done = this.count >= this.goal;
      this.detail = 'Harvest ' + this.itemName() + ' in ' + this.biomeName();
    } else if (kind === 'unlock') {
      this.count = Math.min(this._unlocks, this.goal);
      this.done = this.count >= this.goal;
      this.detail = 'Turn Iron Keys in locked chests or vaults';
    } else if (kind === 'boss') {
      if (this._bossSlain) { this.count = 1; this.done = true; }
      else { this.count = 0; this.done = false; }
      if (!this.done) {
        let lair = null;
        const lairs = (world && world.bossLairs) || RS.BOSS_LAIRS || [];
        if (contract.bossPlaceId) {
          // Named-lair bounty: resolve the actual authored lair by its own
          // id, never by a shared archetype of the same boss kind.
          for (let i = 0; i < lairs.length; i++) if (lairs[i].id === contract.bossPlaceId) { lair = lairs[i]; break; }
        } else {
          for (let i = 0; i < lairs.length; i++) if (lairs[i].boss === contract.boss) { lair = lairs[i]; break; }
        }
        if (lair && player) {
          const d = Math.hypot(lair.x - player.x, lair.y - player.y);
          this.detail = lair.name + ' lair · ' + this.fmtDist(d, mpp);
        } else {
          this.detail = 'Hunt the ' + (contract.bossName || 'boss') + ' in its lair';
        }
      }
    } else if (kind === 'camp') {
      let camp = null;
      if (combat && combat.camps) {
        for (let i = 0; i < combat.camps.length; i++) {
          if (combat.camps[i].id === contract.campId) { camp = combat.camps[i]; break; }
        }
      }
      if (this._campCleared) {
        this.count = 1; this.done = true;
      } else if (camp) {
        const members = camp.members || [];
        let alive = 0;
        // Personal contract: physical clearance alone is passive world play.
        // Credit only when at least one member of this very camp died to an
        // explicit player-side blow that was not an unassisted NPC kill —
        // combat stamps _playerSideDamage on player hits and stamps
        // _unassistedNpcKill on death, so rival-AI kills and kills in other
        // camps never qualify. One qualifying member is enough (mixed
        // assistance); respawned members start unflagged, so a future genuine
        // personal clear of a respawned camp still counts.
        let personal = 0;
        for (let j = 0; j < members.length; j++) {
          const m = members[j];
          if (m.alive) alive++;
          else if (m._playerSideDamage === true && m._unassistedNpcKill === false) personal++;
        }
        if (camp.cleared || (members.length > 0 && alive === 0)) {
          if (personal > 0) {
            this._campCleared = true; this.count = 1; this.done = true;
          } else {
            // Cleared by NPC hands only: honest text, no passive completion.
            this.count = 0; this.done = false;
            this.detail = 'Cleared by other hands — the contract wants your blade';
          }
        } else {
          this.count = 0; this.done = false;
          const d = player ? Math.hypot(camp.x - player.x, camp.y - player.y) : 0;
          if (player && d <= camp.radius + 70) this._campFound = true;
          this.detail = this._campFound ? 'Camp found — clear its raiders'
            : (camp.name || contract.campName || 'Lost Camp') + ' · ' + this.fmtDist(d, mpp);
        }
      } else {
        this.count = 0; this.done = false;
        this.detail = 'Search for the lost camp in the Ruined Haven';
      }
    } else if (kind === 'dungeon') {
      if (this._dungeonSlain) { this.count = 1; this.done = true; }
      else { this.count = 0; this.done = false; }
      if (!this.done) {
        if (world && world.isDungeon) {
          const dn = world.def && world.def.name ? world.def.name : 'dungeon';
          this.detail = 'Inside ' + dn + ' — clear the sanctum boss';
        } else if (player && world && world.dungeons && world.dungeons.length) {
          // Regional authority: point at the actual nearest entrance in the
          // live world's own dungeon list, never the global RS.DUNGEONS table,
          // which would leak stale cross-region entrances (e.g. Haven crypts).
          const list = world.dungeons;
          let best = null, bd = Infinity;
          for (let i = 0; i < list.length; i++) {
            const d = list[i];
            const dist = Math.hypot(d.x - player.x, d.y - player.y);
            if (dist < bd) { bd = dist; best = d; }
          }
          this.detail = best ? best.name + ' · ' + this.fmtDist(bd, mpp) : 'Clear a dungeon sanctum boss';
        } else {
          this.detail = 'Clear a dungeon sanctum boss';
        }
      }
    } else if (kind === 'reconnaissance') {
      this._updateRecon(dt, ctx, mpp);
    }
    if (this.done) {
      if (isCompletedToday(contract.id)) this.detail = 'Claimed today';
      else if (kind !== 'reconnaissance') this.detail = 'Extract to claim ' + fmtCoins(contract.rewardCoins);
    }
  };

  // ---- Storm reconnaissance witness (kind 'reconnaissance') ------------
  // The route is re-resolved from the LIVE world's resolved transitRoutes
  // every frame — never cached points, never a global table. A missing,
  // replaced or foreign route fails closed. Progress requires real continuous
  // movement: start at the authored junction, commit to the first branch
  // corridor physically entered after leaving the fork, cover every waypoint
  // in order inside that one corridor, and never survive an impossible
  // displacement (teleport), branch mixing or a lost road.

  ContractTracker.RECON_JUNCTION_R = 110;   // fork arrival radius (px)
  ContractTracker.RECON_CORRIDOR_R = 110;   // authored corridor half-width (px)
  ContractTracker.RECON_ADV_R = 150;        // waypoint reach radius (px)

  ContractTracker.prototype._reconReset = function (detail) {
    this._reconPhase = 'seek';
    this._reconBranch = null;
    this._reconCursor = 0;
    this._reconLast = null;
    this._reconSawJunction = false;
    this.count = 0;
    this.done = false;
    if (detail) this.detail = detail;
  };

  ContractTracker.prototype._reconPolylineDist = function (pts, x, y) {
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const ax = pts[i - 1][0], ay = pts[i - 1][1];
      const bx = pts[i][0], by = pts[i][1];
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
      if (d < best) best = d;
    }
    return best;
  };

  ContractTracker.prototype._updateRecon = function (dt, ctx, mpp) {
    const contract = this.contract;
    const player = ctx.player || null;
    const world = ctx.world || null;
    const raid = ctx.raid || null;
    // The raid is the authority for a live run: once the outcome is terminal
    // (extracted / killed / mia) the witness freezes exactly as it was.
    if (raid && raid.state && raid.state !== 'active') return;
    // Live region authority, same rule as the item contract: the raid is
    // only ever in the Storm overworld for this card.
    const liveRegion = world && world.region && world.region.id;
    if (liveRegion) this.regionId = liveRegion;
    let route = null;
    const routes = world && !world.isDungeon && Array.isArray(world.transitRoutes)
      ? world.transitRoutes : null;
    if (routes) {
      for (let i = 0; i < routes.length; i++) {
        if (routes[i] && routes[i].id === contract.routeId) { route = routes[i]; break; }
      }
    }
    const junction = route && Array.isArray(route.junction) ? route.junction : null;
    if (!this.regionOk() || !route || !junction || !player ||
        !Number.isFinite(player.x) || !Number.isFinite(player.y)) {
      this._reconReset('Walk the Siren\u2019s Road fork at Siren\u2019s Teeth');
      return;
    }
    const sheltered = route.sheltered && Array.isArray(route.sheltered.points) ? route.sheltered.points : null;
    const exposed = route.exposed && Array.isArray(route.exposed.points) ? route.exposed.points : null;
    if (!sheltered || sheltered.length < 2 || !exposed || exposed.length < 2) {
      this._reconReset('The fork road is not walkable right now');
      return;
    }
    const destId = route.destinationPlaceId || contract.destinationPlaceId;
    const destName = contract.destinationName || 'the far gate';
    // Continuous-movement plausibility from the existing movement authority:
    // nothing in a real run moves faster than the player's base speed with
    // every authored multiplier stacked; anything beyond that is a teleport
    // and burns the whole witness.
    const baseSpeed = (RS.CFG && RS.CFG.player && RS.CFG.player.speed) || 252;
    // A stationary frame can witness the fork, but cannot skip a stretch of road.
    const maxStep = dt > 0 && Number.isFinite(dt) ? baseSpeed * 4 * dt + 12 : 0;
    if (this._reconLast) {
      const disp = Math.hypot(player.x - this._reconLast.x, player.y - this._reconLast.y);
      if (disp > maxStep) {
        this._reconReset('Too fast to be real feet \u2014 walk from the fork');
        return;
      }
    }
    this._reconLast = { x: player.x, y: player.y };
    const distJunction = Math.hypot(player.x - junction[0], player.y - junction[1]);
    // Standing on the real fork (any frame, even a stationary one) is what
    // licenses a later branch commitment; a run that never touches the fork
    // can never bank.
    if (distJunction <= ContractTracker.RECON_JUNCTION_R) this._reconSawJunction = true;
    if (this._reconPhase === 'seek') {
      if (distJunction <= ContractTracker.RECON_JUNCTION_R) {
        this.goal = Math.max(sheltered.length, exposed.length) - 1;
        this.count = 0;
        this.detail = 'Siren\u2019s Road fork \u2014 choose sheltered cliffs or exposed shore';
        return;
      }
      // Committed only after physically leaving the fork, only having stood
      // on the fork, and only into one real authored corridor; the other
      // branch stays locked out (no branch mixing).
      if (this._reconSawJunction) {
        const dSheltered = this._reconPolylineDist(sheltered, player.x, player.y);
        const dExposed = this._reconPolylineDist(exposed, player.x, player.y);
        let branch = null, pts = null, best = Infinity;
        if (dSheltered <= ContractTracker.RECON_CORRIDOR_R && dSheltered <= best) { best = dSheltered; branch = 'sheltered'; pts = sheltered; }
        if (dExposed <= ContractTracker.RECON_CORRIDOR_R && dExposed < best) { best = dExposed; branch = 'exposed'; pts = exposed; }
        if (branch) {
          this._reconPhase = 'committed';
          this._reconBranch = branch;
          this._reconCursor = 0;
          this.goal = pts.length - 1;
          this.count = 0;
          this.detail = (branch === 'sheltered' ? 'Sheltered cliffs' : 'Exposed shore') +
            ' \u00b7 0 / ' + this.goal + ' \u00b7 extract at ' + destName;
          return;
        }
      }
      this.detail = this._reconSawJunction
        ? 'Leave the fork on the Siren\u2019s Road'
        : 'Reach the Siren\u2019s Road fork \u00b7 ' + this.fmtDist(distJunction, mpp);
      return;
    }
    if (this._reconPhase === 'done') {
      this.detail = 'Extract at ' + destName;
      return;
    }
    // committed: stay inside the chosen corridor, in order, to the end.
    const pts = this._reconBranch === 'sheltered' ? sheltered : exposed;
    const branchName = this._reconBranch === 'sheltered' ? 'Sheltered cliffs' : 'Exposed shore';
    if (this._reconPolylineDist(pts, player.x, player.y) > ContractTracker.RECON_CORRIDOR_R) {
      this._reconReset('Lost the ' + branchName.toLowerCase() + ' road \u2014 start from the fork');
      return;
    }
    while (this._reconCursor < pts.length - 1 &&
           Math.hypot(player.x - pts[this._reconCursor + 1][0],
                      player.y - pts[this._reconCursor + 1][1]) <= ContractTracker.RECON_ADV_R) {
      this._reconCursor++;
    }
    this.count = this._reconCursor;
    this.goal = pts.length - 1;
    if (this._reconCursor >= pts.length - 1) {
      this._reconPhase = 'done';
      this.done = true;
      this.count = this.goal;
      this.detail = 'Route walked \u2014 extract at ' + destName;
      return;
    }
    this.detail = branchName + ' \u00b7 ' + this._reconCursor + ' / ' + this.goal +
      ' \u00b7 extract at ' + destName;
  };

  ContractTracker.prototype.onEnemyDeath = function (enemy) {
    if (!enemy || !enemy.def || !enemy.def.boss) return;
    if (this.kind === 'boss' && enemy.kind === this.contract.boss) {
      if (this.contract.bossPlaceId) {
        // Named-lair bounty: only the genuine personal death of an actor from
        // the exact authored lair, in the contract region, counts. A still-
        // alive callback, an unassisted NPC kill or a shared-archetype kill
        // without the lair can never satisfy it.
        if (enemy.alive !== false) return;
        if (enemy._unassistedNpcKill === true) return;
        if (enemy.regionId !== this.contract.region) return;
        if (!enemy.lair || enemy.lair.id !== this.contract.bossPlaceId) return;
      }
      this._bossSlain = true;
      this.count = 1;
      this.done = true;
    }
    if (this.kind === 'dungeon' && enemy.camp && enemy.camp.isDungeonCamp) {
      this._dungeonSlain = true;
      this.count = 1;
      this.done = true;
    }
  };

  ContractTracker.prototype.onHarvest = function (node, added) {
    if (!node || !added || this.kind !== 'harvest') return;
    if (node.type !== this.contract.nodeType) return;
    const accepted = this.contract.items || [this.contract.item];
    if (accepted.indexOf(node.item) < 0) return;
    if (node.biomeId !== this.contract.biome) return;
    this._harvested = (this._harvested || 0) + added;
    this.count = Math.min(this._harvested, this.goal);
    if (this.count >= this.goal) this.done = true;
  };

  ContractTracker.prototype.onChestUnlocked = function () {
    if (this.kind !== 'unlock') return;
    this._unlocks = (this._unlocks || 0) + 1;
    this.count = Math.min(this._unlocks, this.goal);
    if (this.count >= this.goal) this.done = true;
  };

  ContractTracker.prototype.progressText = function () {
    return this.count + ' / ' + this.goal;
  };

  ContractTracker.prototype.fraction = function () {
    return Math.max(0, Math.min(1, this.count / Math.max(1, this.goal)));
  };

  ContractTracker.prototype.detailText = function () {
    return this.detail || '';
  };

  ContractTracker.prototype.snapshot = function () {
    return { id: this.contract.id, kind: this.kind, count: this.count, goal: this.goal, done: this.done };
  };

  function contractMeets(summary, regionId, contract) {
    if (!summary || !contract) return false;
    const snap = summary.contractProgress;
    if (snap && snap.id === contract.id) {
      if (contract.kind === 'item') {
        if (contract.region && contract.region !== regionId) return false;
        return countItems(summary.items || [], contract.item) >= contract.count;
      }
      // Regional contracts (e.g. the Tidemarch bounty) only pay at the same
      // region's extraction; region-less legacy cards are unaffected.
      if (contract.region && contract.region !== regionId) return false;
      return !!snap.done;
    }
    // Legacy path without a tracker snapshot (item contracts only).
    if (contract.kind && contract.kind !== 'item') return false;
    if (contract.region && contract.region !== regionId) return false;
    return countItems(summary.items || [], contract.item) >= contract.count;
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
    fmtDuration: fmtDuration,
    rewardSummary: rewardSummary,
  };

  RS.Modifiers = {
    list: MODIFIERS,
    get: function (id) { return modifierFor(id) || MODIFIERS[0]; },
  };

  RS.Contracts = {
    list: CONTRACTS,
    offered: offered,
    offeredFor: function (id) {
      const list = offered();
      for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    },
    today: today,
    dayKey: dayKey,
    isCompletedToday: isCompletedToday,
    get: contractFor,
    countItem: countItems,
    meets: contractMeets,
    createTracker: function (contract, regionId) {
      return contract ? new ContractTracker(contract, regionId) : null;
    },
    fmtCoins: fmtCoins,
    fmtDuration: fmtDuration,
    rewardSummary: rewardSummary,
  };
})();

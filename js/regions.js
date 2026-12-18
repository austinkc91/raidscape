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
          field: '#4c4632',
          tree: '#2c3a22', deadTree: '#6a6446',
          path: 'rgba(206,176,126,0.8)', patch: 'rgba(166,158,130,0.8)',
          wall: '#d2c5a6', pillar: '#c4b79c', boulder: '#9a9480',
        },
      },
    },
    {
      id: 'shore',
      name: 'Silverwater Shore',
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

  RS.Biomes = {
    list: BIOMES,
    at: biomeAt,
    get: biomeFor,
    has: function (id) { return !!biomeFor(id); },
    inPoly: inPoly,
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
      desc: '+40% foes in every camp (each camp stays in its own territory) · +25% loot value · +80 Hitpoints XP.',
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
    fmtDuration: fmtDuration,
    rewardSummary: rewardSummary,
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

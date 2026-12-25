// Raidscape — Off-road Adventure POIs: 14 handcrafted wilderness storytelling
// locations across all 5 biomes with lore plaques, rare chest potential,
// bespoke 3D focal geometry, discovery XP, and proximity micro-encounters.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const TAU = Math.PI * 2;

  function hash2(x, y, s) {
    let h = Math.imul((x | 0) ^ 0x9e3779b9, 0x85ebca6b);
    h = Math.imul(h ^ ((y | 0) + (s | 0)), 0xc2b2ae35);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- 14 Handcrafted Adventure POIs (spatially verified across all 5 biomes) ----
  const WORLD_POIS = [
    {
      id: 'druid_stone_circle',
      name: 'Overgrown Druid Stone Circle',
      short: 'Druid Circle',
      biome: 'pines',
      x: 2600, y: 5800,
      clearR: 220,
      xp: 95, coins: 130,
      color: '#7ee8a2',
      theme: 'druid_circle',
      chest: { type: 'crate', name: 'Mossbound Reliquary', dx: 64, dy: 28, tier: 2, extraRolls: 2, locked: false },
      shrine: { dx: -72, dy: -22 },
      plaque: {
        id: 'poi_druid_stone_circle',
        title: 'Oath of the Verdant Ring',
        source: 'Overgrown Druid Stone Circle',
        dx: 12, dy: 96,
        xp: 45,
        text: 'Seven mossy menhirs lean inward over a sunken root-hearth. Carved in faded Oldwood script: "Stand silent where the pines drink deep; those who keep the circle leave with swifter stride."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Druidic Ward Awakens!',
        desc: 'Ancient moss-cloaked guardians stir among the standing stones.',
        enemies: [{ type: 'skeleton', count: 2 }]
      }
    },
    {
      id: 'whispering_obelisk_grove',
      name: 'Whispering Obelisk Grove',
      short: 'Obelisk Grove',
      biome: 'pines',
      x: 5800, y: 1800,
      clearR: 220,
      xp: 100, coins: 140,
      color: '#b896ff',
      theme: 'obelisk_grove',
      chest: { type: 'locker', name: 'Obsidian Vault Coffer', dx: 76, dy: -34, tier: 3, extraRolls: 2, locked: true },
      plaque: {
        id: 'poi_whispering_obelisk_grove',
        title: 'The Humming Spire',
        source: 'Whispering Obelisk Grove',
        dx: -68, dy: 82,
        xp: 45,
        text: 'A cracked ranger slate nailed to a dead pine reads: "Do not camp within bowshot of the black spire. At dusk the stone hums in two voices — and cultists answer from the ridge."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Ritual Interrupted!',
        desc: 'Chanting cultists wheel around from the whispering spire.',
        enemies: [{ type: 'cultist', count: 2 }]
      }
    },
    {
      id: 'blighted_root_hollow',
      name: 'Blighted Root Hollow',
      short: 'Root Hollow',
      biome: 'pines',
      x: 8600, y: 4800,
      clearR: 210,
      xp: 90, coins: 125,
      color: '#a8d96e',
      theme: 'root_hollow',
      chest: { type: 'crate', name: 'Hollowed Stump Cache', dx: -64, dy: 34, tier: 2, extraRolls: 2, locked: false },
      breakables: [
        { type: 'barrel', dx: 72, dy: 42 },
        { type: 'cratebox', dx: 92, dy: 10 }
      ],
      plaque: {
        id: 'poi_blighted_root_hollow',
        title: "Woodcutter's Last Tally",
        source: 'Blighted Root Hollow',
        dx: 38, dy: 88,
        xp: 45,
        text: 'Notched into a fallen timber: "Fourteen cords cut before the sap turned black. The spiders nested in the heartwood overnight — left the lockbox behind the roots."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Brood of the Hollow!',
        desc: 'Venomous spiders drop from the blighted canopy.',
        enemies: [{ type: 'spider', count: 2 }]
      }
    },
    {
      id: 'sunken_watchtower',
      name: 'Sunken Watchtower',
      short: 'Sunken Tower',
      biome: 'mirebog',
      x: 2400, y: 13400,
      clearR: 230,
      xp: 110, coins: 160,
      color: '#87d4c0',
      theme: 'sunken_tower',
      chest: { type: 'locker', name: "Watchman's Lockbox", dx: 82, dy: 36, tier: 3, extraRolls: 2, locked: true },
      plaque: {
        id: 'poi_sunken_watchtower',
        title: "Watchman's Flood Log",
        source: 'Sunken Watchtower',
        dx: -78, dy: 72,
        xp: 50,
        text: 'Waterlogged parchment sealed in wax: "Day 19 of the thaw. The peat swallowed the cellar stair and the signal brazier hissed out. Whoever climbs the parapet next — keep the coffer key dry."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Drowned Garrison!',
        desc: 'Mire-soaked dead rise from the sunken foundation.',
        enemies: [{ type: 'skeleton', count: 2 }, { type: 'wraith', count: 1 }]
      }
    },
    {
      id: 'petrified_giants_ribcage',
      name: "Petrified Giant's Ribcage",
      short: "Giant's Ribcage",
      biome: 'mirebog',
      x: 5800, y: 14600,
      clearR: 240,
      xp: 120, coins: 180,
      color: '#e8dec5',
      theme: 'giant_ribcage',
      chest: { type: 'locker', name: 'Heart-Bone Reliquary', dx: 8, dy: -16, tier: 4, extraRolls: 2, locked: true },
      plaque: {
        id: 'poi_petrified_giants_ribcage',
        title: 'Bones of the First Titan',
        source: "Petrified Giant's Ribcage",
        dx: -96, dy: 84,
        xp: 55,
        text: 'A brass surveyor plaque bolted to a calcified rib: "No mortar shaped these arches. Whatever colossus fell in the Mirebog predates Haven Crossing by ten centuries — and marrow-fire still glows beneath its ribs."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Bone-Cairn Guardians!',
        desc: 'Restless spirits surge out from beneath the colossal ribs.',
        enemies: [{ type: 'wraith', count: 1 }, { type: 'skeleton', count: 2 }]
      }
    },
    {
      id: 'hermits_alchemy_hut',
      name: "Hermit's Alchemy Hut",
      short: "Hermit's Hut",
      biome: 'mirebog',
      x: 2200, y: 8800,
      clearR: 210,
      xp: 95, coins: 135,
      color: '#6ee6b8',
      theme: 'alchemy_hut',
      chest: { type: 'crate', name: "Alchemist's Reagent Chest", dx: 86, dy: 24, tier: 3, extraRolls: 1, locked: false },
      shrine: { dx: -84, dy: 44 },
      breakables: [
        { type: 'barrel', dx: 56, dy: -66 },
        { type: 'cratebox', dx: 88, dy: -46 }
      ],
      plaque: {
        id: 'poi_hermits_alchemy_hut',
        title: "Alchemist's Mire Recipe",
        source: "Hermit's Alchemy Hut",
        dx: -24, dy: 96,
        xp: 45,
        text: 'Chalked onto a crooked signboard: "Two sprigs bog-bloom, one pinch iron filings, simmer till emerald. Help yourself to the cauldron vapour, traveller — the mire takes enough from us already."'
      },
      encounter: {
        kind: 'boon',
        title: "Hermit's Simmering Draught",
        desc: 'Warm herbal steam restores your vitality (+25 HP, +25 Mana).',
        healHp: 25,
        healMana: 25
      }
    },
    {
      id: 'bandits_canyon_stash',
      name: "Bandits' Canyon Stash",
      short: 'Canyon Stash',
      biome: 'highlands',
      x: 11400, y: 1200,
      clearR: 210,
      xp: 105, coins: 155,
      color: '#ffb35c',
      theme: 'bandit_stash',
      chest: { type: 'locker', name: 'Red-Hand Plunder Coffer', dx: 64, dy: -22, tier: 3, extraRolls: 2, locked: false },
      breakables: [
        { type: 'barrel', dx: -70, dy: 48 },
        { type: 'cratebox', dx: -44, dy: 72 }
      ],
      plaque: {
        id: 'poi_bandits_canyon_stash',
        title: 'Red-Hand Cutthroat Ledger',
        source: "Bandits' Canyon Stash",
        dx: 24, dy: 88,
        xp: 50,
        text: 'A grease-smudged tally pinned to a smashed cart wheel: "Three spice wagons off the Highstone road, two ingots of runite, one silver chalice. Hide the cart behind the boulders till the patrols freeze out."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Canyon Ambush!',
        desc: 'Highland cutthroats leap from behind the stolen wagon.',
        enemies: [{ type: 'raider', count: 2 }, { type: 'goblin', count: 1 }]
      }
    },
    {
      id: 'runic_monolith_ring',
      name: 'Runic Monolith Ring',
      short: 'Monolith Ring',
      biome: 'highlands',
      x: 21600, y: 3200,
      clearR: 240,
      xp: 125, coins: 190,
      color: '#78c8ff',
      theme: 'runic_ring',
      chest: { type: 'locker', name: 'Runeforged Vault Coffer', dx: 0, dy: -82, tier: 4, extraRolls: 2, locked: true },
      shrine: { dx: 82, dy: 34 },
      plaque: {
        id: 'poi_runic_monolith_ring',
        title: 'The Five-Fold Seal',
        source: 'Runic Monolith Ring',
        dx: -84, dy: 78,
        xp: 55,
        text: 'Chiseled in glowing blue script: "Five obelisks anchor the Frostpeak ley-line. Break the circle and the mountain wakes; honour the seal and its vault yields runic iron."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Runic Wardens!',
        desc: 'Arcane light flares as a stone golem and cultists close the ring.',
        enemies: [{ type: 'golem', count: 1 }, { type: 'cultist', count: 2 }]
      }
    },
    {
      id: 'frozen_cairn_altar',
      name: 'Frozen Cairn Altar',
      short: 'Frozen Cairn',
      biome: 'highlands',
      x: 19000, y: 4800,
      clearR: 220,
      xp: 115, coins: 170,
      color: '#a6e4ff',
      theme: 'frozen_cairn',
      chest: { type: 'crate', name: 'Frostbound Offering Chest', dx: 74, dy: 28, tier: 3, extraRolls: 2, locked: false },
      plaque: {
        id: 'poi_frozen_cairn_altar',
        title: 'Vigil of the Frostbound',
        source: 'Frozen Cairn Altar',
        dx: -68, dy: 82,
        xp: 50,
        text: 'Carved into rimed granite beside two cold braziers: "Here fell the Seventh Ridge Scouts. We stacked the cairn waist-high so travelers from Frostpeak would find the high trail home."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Frostbound Shades!',
        desc: 'Chill mist coils as fallen ridge scouts defend their cairn.',
        enemies: [{ type: 'skeleton', count: 2 }, { type: 'wraith', count: 1 }]
      }
    },
    {
      id: 'abandoned_siege_camp',
      name: 'Abandoned Siege Camp',
      short: 'Siege Camp',
      biome: 'ruins',
      x: 11600, y: 13200,
      clearR: 230,
      xp: 95, coins: 140,
      color: '#ff8f6b',
      theme: 'siege_camp',
      chest: { type: 'crate', name: "Quartermaster's War Chest", dx: -76, dy: -28, tier: 2, extraRolls: 2, locked: false },
      breakables: [
        { type: 'cratebox', dx: 78, dy: -36 },
        { type: 'barrel', dx: 92, dy: 12 }
      ],
      plaque: {
        id: 'poi_abandoned_siege_camp',
        title: 'Orders of the Third Banner',
        source: 'Abandoned Siege Camp',
        dx: 28, dy: 96,
        xp: 45,
        text: 'A rain-stained dispatch under a rusted helmet: "Hold the southern earthwork until the breach opens. If the horn blows twice, spike the supply wagon and fall back to Haven."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Siege Camp Scavengers!',
        desc: 'Ransackers swarm out from behind the splintered palisade.',
        enemies: [{ type: 'goblin', count: 2 }, { type: 'raider', count: 1 }]
      }
    },
    {
      id: 'sunken_belltower_reliquary',
      name: 'Sunken Belltower Reliquary',
      short: 'Belltower Ruin',
      biome: 'ruins',
      x: 16400, y: 6200,
      clearR: 220,
      xp: 100, coins: 145,
      color: '#ffd98a',
      theme: 'belltower',
      chest: { type: 'locker', name: 'Parish Reliquary Coffer', dx: 76, dy: 34, tier: 3, extraRolls: 1, locked: true },
      plaque: {
        id: 'poi_sunken_belltower_reliquary',
        title: 'The Last Peal of Haven',
        source: 'Sunken Belltower Reliquary',
        dx: -72, dy: 76,
        xp: 45,
        text: 'Inscribed on a cracked bronze tablet: "When the roof timbers gave way, the great bell plunged through the nave and sealed the parish coffer beneath the stones."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Reliquary Watch!',
        desc: 'Skeletal sentries rattle free of the collapsed nave.',
        enemies: [{ type: 'skeleton', count: 2 }]
      }
    },
    {
      id: 'moss_wayfarer_shrine',
      name: 'Moss-Draped Wayfarer Shrine',
      short: 'Wayfarer Shrine',
      biome: 'ruins',
      x: 21800, y: 10400,
      clearR: 210,
      xp: 90, coins: 130,
      color: '#98f0b5',
      theme: 'wayfarer_shrine',
      chest: { type: 'crate', name: "Pilgrim's Offering Box", dx: 74, dy: -20, tier: 2, extraRolls: 1, locked: false },
      shrine: { dx: -70, dy: -16 },
      plaque: {
        id: 'poi_moss_wayfarer_shrine',
        title: 'Blessing of the East Road',
        source: 'Moss-Draped Wayfarer Shrine',
        dx: 6, dy: 88,
        xp: 45,
        text: 'Moss softens the letters on this quiet wayside plinth: "Leave a coin for the lantern, rest your pack a breath, and may the extraction ward stand open when you return."'
      },
      encounter: {
        kind: 'boon',
        title: "Wayfarer's Sanctuary",
        desc: 'A quiet golden warmth steadies your breath (+20 HP, +25 Mana).',
        healHp: 20,
        healMana: 25
      }
    },
    {
      id: 'shipwreck_cove',
      name: 'Shipwreck Cove',
      short: 'Shipwreck Cove',
      biome: 'shore',
      x: 21200, y: 14800,
      clearR: 230,
      xp: 110, coins: 165,
      color: '#6fd3e8',
      theme: 'shipwreck_cove',
      chest: { type: 'locker', name: "Captain's Sea Chest", dx: 84, dy: 34, tier: 3, extraRolls: 2, locked: false },
      breakables: [
        { type: 'barrel', dx: -78, dy: 42 },
        { type: 'barrel', dx: -52, dy: 68 },
        { type: 'cratebox', dx: 54, dy: -62 }
      ],
      plaque: {
        id: 'poi_shipwreck_cove',
        title: 'Log of the Silver Gull',
        source: 'Shipwreck Cove',
        dx: -18, dy: 98,
        xp: 50,
        text: 'Barnacle-crusted captain slate: "Fog rolled off Silverwater Point at midnight. Hull split on the shoal; dragged the sea-chest above the tide-line and lit a driftwood fire. Pray Port Silverwater spots the smoke."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Cove Wreckers!',
        desc: 'Shoreline looters scramble out from the shattered hull.',
        enemies: [{ type: 'raider', count: 2 }, { type: 'goblin', count: 1 }]
      }
    },
    {
      id: 'smugglers_tidepool',
      name: "Smuggler's Tidepool Cavern",
      short: 'Tidepool Stash',
      biome: 'shore',
      x: 15800, y: 14200,
      clearR: 210,
      xp: 100, coins: 150,
      color: '#7de0c8',
      theme: 'tidepool',
      chest: { type: 'crate', name: 'Contraband Cargo Chest', dx: 68, dy: -26, tier: 3, extraRolls: 2, locked: false },
      breakables: [
        { type: 'cratebox', dx: -68, dy: 44 },
        { type: 'barrel', dx: -84, dy: 8 }
      ],
      plaque: {
        id: 'poi_smugglers_tidepool',
        title: 'Tide-Chart of the Blind Shoal',
        source: "Smuggler's Tidepool Cavern",
        dx: 14, dy: 90,
        xp: 45,
        text: 'Scratched on a flat beach stone: "Unload at dead low water when the green brazier burns. Keep the cart axles greased — Mirefen patrols never check south of the shoal."'
      },
      encounter: {
        kind: 'ambush',
        title: 'Tidepool Smugglers!',
        desc: 'Armed smugglers rush to protect their hidden contraband.',
        enemies: [{ type: 'raider', count: 2 }]
      }
    }
  ];

  const BY_ID = {};
  for (let i = 0; i < WORLD_POIS.length; i++) BY_ID[WORLD_POIS[i].id] = WORLD_POIS[i];

  function hasColliderNear(world, x, y, r) {
    const cols = world.colliders || [];
    const r2 = r * r;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (!c) continue;
      const dx = x - c.x, dy = y - c.y;
      if (dx * dx + dy * dy < r2) return true;
    }
    return false;
  }

  function safeProp(world, key, x, y, scale, opts, colR) {
    if (!world || !world._addProp) return;
    world._addProp(key, x, y, scale || 1.0, opts || {});
    if (colR && colR > 0 && world._addCollider) {
      world._addCollider({ x: x, y: y - 4, r: colR });
    }
  }

  function safeFire(world, key, x, y, scale, kind, mul, opts) {
    if (!world || !world._addFire) return;
    world._addFire(key, x, y, scale, kind, mul || 1, opts || {});
  }

  // ---- Build world props & colliders for each handcrafted POI ----
  function buildPoiProps(world, poi, seed) {
    const x = poi.x, y = poi.y;
    const rng = makeRng((seed ^ (x * 73856093) ^ (y * 19349663)) >>> 0);

    if (poi.theme === 'druid_circle') {
      safeProp(world, 'landmarks/standing_stones', x, y, 1.18, { rot: 0.35 }, 38);
      safeProp(world, 'props/waystone-shrine', x - 18, y - 44, 0.88, { rot: 0.1 }, 24);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.2;
        const bx = x + Math.cos(a) * 138, by = y + Math.sin(a) * 124;
        if (!hasColliderNear(world, bx, by, 30)) {
          if (world._addBoulder) world._addBoulder('props/boulder', bx, by, 0.62 + rng() * 0.22, i % 2 === 0);
        }
      }
      if (world._addFallenLog) world._addFallenLog(x + 112, y + 78, 0.78, 0.65);
    } else if (poi.theme === 'obelisk_grove') {
      safeProp(world, 'props/wild-obelisk', x, y, 1.25, { rot: 0.2 }, 32);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + 0.45;
        safeProp(world, 'props/wild-border-pillar', x + Math.cos(a) * 128, y + Math.sin(a) * 114, 0.92, { rot: a }, 20);
      }
      safeProp(world, 'props/wild-dead-tree', x - 146, y - 78, 0.88, { rot: 0.4 }, 22);
      safeProp(world, 'props/wild-dead-tree', x + 150, y + 66, 0.82, { rot: -0.7 }, 22);
      safeFire(world, 'props/brazier', x + 46, y + 48, 0.56, 'brazier', 1.15, { glowMul: 1.4 });
    } else if (poi.theme === 'root_hollow') {
      safeProp(world, 'props/wild-dead-tree', x, y - 16, 1.38, { rot: 0.15 }, 36);
      safeFire(world, 'props/campfire-stone-ring', x + 16, y + 42, 0.54, 'campfire', 1.0, { glowMul: 1.2 });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + 0.3;
        if (world._addFallenLog) world._addFallenLog(x + Math.cos(a) * 118, y + Math.sin(a) * 102, 0.82, a + 1.2);
      }
      if (world._addBoulder) {
        world._addBoulder('props/boulder', x - 122, y - 68, 0.72, false);
        world._addBoulder('props/boulder', x + 128, y - 54, 0.65, true);
      }
    } else if (poi.theme === 'sunken_tower') {
      safeProp(world, 'props/wild-ruin-tower', x, y - 12, 1.16, { rot: -0.25 }, 54);
      safeProp(world, 'props/ruin-wall-low', x - 118, y + 46, 0.56, { rot: 0.4 }, 24);
      safeProp(world, 'props/ruin-wall-low', x + 116, y - 64, 0.54, { rot: -0.5 }, 24);
      safeFire(world, 'props/brazier', x - 52, y + 42, 0.54, 'brazier', 1.1, { glowMul: 1.35 });
      safeProp(world, 'props/wild-dead-tree', x + 138, y + 72, 0.84, { rot: 0.8 }, 20);
    } else if (poi.theme === 'giant_ribcage') {
      safeProp(world, 'props/wild-bone-altar', x, y + 26, 1.18, { rot: 0 }, 34);
      safeFire(world, 'props/brazier', x - 92, y + 18, 0.56, 'brazier', 1.15, { glowMul: 1.4 });
      safeFire(world, 'props/brazier', x + 92, y + 18, 0.56, 'brazier', 1.15, { glowMul: 1.4 });
      safeProp(world, 'props/wild-dead-tree', x - 156, y - 82, 0.86, { rot: 0.5 }, 22);
      safeProp(world, 'props/wild-dead-tree', x + 158, y - 74, 0.82, { rot: -0.4 }, 22);
      if (world._addBoulder) {
        world._addBoulder('props/boulder', x - 134, y + 92, 0.72, false);
        world._addBoulder('props/boulder', x + 136, y + 88, 0.68, true);
      }
    } else if (poi.theme === 'alchemy_hut') {
      safeProp(world, 'props/village-hut-ruined', x - 16, y - 34, 0.96, { rot: 0.12 }, 58);
      // Campfire offset +100 south of the original y+36 spot: physically clears the
      // ruined-hut stone ring and terrain dip while staying inside site clearR (task 31).
      safeFire(world, 'props/campfire-stone-ring', x + 46, y + 136, 0.58, 'campfire', 1.05, { glowMul: 1.45 });
      safeProp(world, 'props/wood-fence', x - 122, y - 14, 0.22, { rot: 1.45 }, 20);
      safeProp(world, 'props/wood-fence', x - 114, y + 54, 0.22, { rot: 1.65 }, 20);
      if (world._addFallenLog) world._addFallenLog(x + 114, y + 72, 0.74, 0.4);
    } else if (poi.theme === 'bandit_stash') {
      safeProp(world, 'props/abandoned-cart', x - 26, y - 18, 1.04, { rot: 0.48 }, 44);
      safeFire(world, 'props/campfire-stone-ring', x + 42, y + 34, 0.54, 'campfire', 1.0, { glowMul: 1.3 });
      safeProp(world, 'props/wood-fence', x - 112, y - 64, 0.22, { rot: -0.3 }, 20);
      safeProp(world, 'props/wood-fence', x + 108, y - 68, 0.22, { rot: 0.35 }, 20);
      if (world._addBoulder) {
        world._addBoulder('props/boulder', x - 134, y + 18, 0.85, false);
        world._addBoulder('props/boulder', x + 132, y + 26, 0.82, true);
        world._addBoulder('props/boulder', x + 4, y - 118, 0.90, false);
      }
    } else if (poi.theme === 'runic_ring') {
      safeProp(world, 'props/waystone-shrine', x, y, 1.06, { rot: 0 }, 28);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU - Math.PI / 2;
        safeProp(world, 'props/wild-obelisk', x + Math.cos(a) * 144, y + Math.sin(a) * 130, 1.02, { rot: a + Math.PI / 2 }, 26);
      }
      safeFire(world, 'props/brazier', x - 72, y + 48, 0.54, 'brazier', 1.1, { glowMul: 1.4 });
    } else if (poi.theme === 'frozen_cairn') {
      safeProp(world, 'props/wild-bone-altar', x, y - 14, 1.08, { rot: 0.15 }, 32);
      safeFire(world, 'props/brazier', x - 76, y + 20, 0.56, 'brazier', 1.15, { glowMul: 1.4 });
      safeFire(world, 'props/brazier', x + 76, y + 20, 0.56, 'brazier', 1.15, { glowMul: 1.4 });
      safeProp(world, 'props/gravestone-osrs', x - 108, y - 52, 0.95, { rot: 0.25 }, 16);
      safeProp(world, 'props/gravestone-osrs', x + 106, y - 48, 0.95, { rot: -0.2 }, 16);
      if (world._addBoulder) {
        world._addBoulder('props/boulder', x - 126, y + 66, 0.78, false);
        world._addBoulder('props/boulder', x + 126, y + 64, 0.74, true);
      }
    } else if (poi.theme === 'siege_camp') {
      safeProp(world, 'props/abandoned-cart', x + 18, y - 34, 1.06, { rot: -0.35 }, 44);
      safeFire(world, 'props/campfire-stone-ring', x - 24, y + 36, 0.56, 'campfire', 1.0, { glowMul: 1.25 });
      safeProp(world, 'props/ruin-wall-low', x - 128, y - 56, 0.58, { rot: 0.2 }, 24);
      safeProp(world, 'props/ruin-wall-low', x + 126, y + 54, 0.58, { rot: -0.25 }, 24);
      safeProp(world, 'props/wood-fence', x - 118, y + 66, 0.22, { rot: -0.5 }, 20);
      safeProp(world, 'props/wood-fence', x + 118, y - 62, 0.22, { rot: 0.45 }, 20);
    } else if (poi.theme === 'belltower') {
      safeProp(world, 'props/lookout-ruin', x, y - 22, 1.06, { rot: 0.18 }, 50);
      safeProp(world, 'props/ruin-arch', x - 96, y + 36, 0.56, { rot: 0.5 }, 28);
      safeProp(world, 'props/ruin-pillar-tall', x + 98, y - 48, 0.54, {}, 20);
      safeProp(world, 'props/ruin-pillar-short', x + 114, y + 58, 0.50, {}, 18);
      safeProp(world, 'props/gravestone-osrs', x - 120, y - 48, 0.92, { rot: 0.1 }, 16);
      safeFire(world, 'props/brazier', x + 38, y + 52, 0.52, 'brazier', 1.05, { glowMul: 1.3 });
    } else if (poi.theme === 'wayfarer_shrine') {
      safeProp(world, 'props/waystone-shrine', x, y - 16, 1.05, { rot: 0 }, 26);
      safeProp(world, 'landmarks/roadside_shrine', x + 96, y + 32, 0.96, { rot: -0.4 }, 22);
      safeProp(world, 'props/ruin-pillar-short', x - 94, y - 56, 0.50, {}, 18);
      safeProp(world, 'props/ruin-pillar-short', x + 94, y - 56, 0.50, {}, 18);
      safeFire(world, 'props/brazier', x - 62, y + 48, 0.52, 'brazier', 1.05, { glowMul: 1.3 });
    } else if (poi.theme === 'shipwreck_cove') {
      safeProp(world, 'props/docked-boat', x - 22, y - 24, 1.15, { rot: 0.62 }, 52);
      safeFire(world, 'props/campfire-stone-ring', x + 46, y + 42, 0.54, 'campfire', 1.0, { glowMul: 1.3 });
      if (world._addBoulder) {
        world._addBoulder('props/boulder', x - 132, y - 58, 0.78, false);
        world._addBoulder('props/boulder', x + 136, y - 48, 0.74, true);
        world._addBoulder('props/boulder', x + 118, y + 86, 0.66, false);
      }
      if (world._addFallenLog) world._addFallenLog(x - 102, y + 82, 0.80, -0.35);
    } else if (poi.theme === 'tidepool') {
      safeProp(world, 'props/abandoned-cart', x - 28, y - 24, 0.96, { rot: -0.55 }, 42);
      safeFire(world, 'props/brazier', x + 42, y + 42, 0.54, 'brazier', 1.1, { glowMul: 1.35 });
      if (world._addBoulder) {
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU + 0.3;
          world._addBoulder('props/boulder', x + Math.cos(a) * 136, y + Math.sin(a) * 116, 0.72 + rng() * 0.2, i % 2 === 0);
        }
      }
    }
  }

  function build(world, seed) {
    if (!world || world.isDungeon) return;
    world.adventurePois = WORLD_POIS;
    world._poiEncTriggered = {};
    for (let i = 0; i < WORLD_POIS.length; i++) {
      buildPoiProps(world, WORLD_POIS[i], (seed || 1) + i * 97);
    }
  }

  // ---- Spawn POI chests, shrines, breakables, and lore plaques ----
  function makePoiContainer(world, opts) {
    const type = opts.type;
    const isJournal = type === 'journal';
    const isBreakable = type === 'barrel' || type === 'cratebox';
    const dims = {
      crate:    { w: 46, h: 38, r: 25, solid: true,  searchTime: 0.9,  icon: 'crate' },
      locker:   { w: 34, h: 40, r: 23, solid: true,  searchTime: 1.15, icon: 'locker' },
      wreck:    { w: 58, h: 44, r: 31, solid: true,  searchTime: 1.5,  icon: 'wreckIco' },
      barrel:   { w: 28, h: 34, r: 20, solid: true,  searchTime: 0,    icon: 'barrel' },
      cratebox: { w: 36, h: 28, r: 22, solid: true,  searchTime: 0,    icon: 'woodcrate' },
      journal:  { w: 26, h: 30, r: 15, solid: false, searchTime: 0,    icon: 'journal' }
    }[type] || { w: 40, h: 36, r: 24, solid: true, searchTime: 1.0, icon: 'crate' };

    const region = world.region || null;
    const regionId = region ? region.id : 'isle';
    const bonus = region && region.loot ? region.loot.bonus : null;
    const loreId = isJournal ? opts.loreId : null;
    const loreNote = isJournal ? opts.loreNote : null;

    const c = {
      type: type,
      name: opts.name || (loreNote ? loreNote.title : 'Reliquary Chest'),
      icon: dims.icon,
      x: opts.x,
      y: opts.y,
      w: dims.w,
      h: dims.h,
      r: dims.r,
      solid: dims.solid,
      seed: (opts.seed >>> 0) || 1,
      tier: Math.max(1, Math.min(4, opts.tier || 2)),
      bonus: bonus,
      regionId: regionId,
      zoneId: opts.poiId || null,
      zoneName: opts.poiName || null,
      extraRolls: opts.extraRolls || 0,
      state: 'closed',
      items: isJournal ? [] : null,
      locked: !!opts.locked,
      vaultBonus: !!opts.locked,
      starterCache: false,
      lockedDenyT: 0,
      searchTime: dims.searchTime,
      searchT: 0,
      popT: 0,
      breakable: isBreakable,
      broken: false,
      keyCache: false,
      journal: isJournal,
      loreId: loreId,
      loreNote: loreNote,
      source: opts.source || (loreNote ? loreNote.source : null),
      read: isJournal ? !!(RS.Save && RS.Save.isLoreRead ? RS.Save.isLoreRead(loreId) : false) : false,
      poiId: opts.poiId || null
    };

    const list = world.containers || (world.containers = []);
    list.push(c);
    if (isBreakable) {
      (world.breakables || (world.breakables = [])).push(c);
    }
    if (c.solid) {
      const col = { x: c.x, y: c.y, w: c.w, h: c.h, br: Math.hypot(c.w, c.h) / 2, container: c };
      if (world._addCollider) world._addCollider(col);
      else if (world.colliders) world.colliders.push(col);
      c._collider = col;
    }
    return c;
  }

  function spawnContainers(world, seed) {
    if (!world || world.isDungeon) return;
    const baseSeed = ((seed || 1) ^ 0x4b1d9c37) >>> 0;
    for (let i = 0; i < WORLD_POIS.length; i++) {
      const p = WORLD_POIS[i];
      const pSeed = (baseSeed + Math.imul(i + 1, 2654435761)) >>> 0;

      if (p.chest) {
        makePoiContainer(world, {
          type: p.chest.type,
          name: p.chest.name,
          x: p.x + p.chest.dx,
          y: p.y + p.chest.dy,
          tier: p.chest.tier,
          extraRolls: p.chest.extraRolls,
          locked: p.chest.locked,
          seed: pSeed ^ 0x11a5,
          poiId: p.id,
          poiName: p.name
        });
      }

      if (p.shrine) {
        makePoiContainer(world, {
          type: 'wreck',
          name: 'Ancient Crystal Shrine',
          x: p.x + p.shrine.dx,
          y: p.y + p.shrine.dy,
          tier: 3,
          extraRolls: 1,
          locked: false,
          seed: pSeed ^ 0x22b6,
          poiId: p.id,
          poiName: p.name
        });
      }

      if (p.breakables) {
        for (let bi = 0; bi < p.breakables.length; bi++) {
          const br = p.breakables[bi];
          makePoiContainer(world, {
            type: br.type,
            name: br.type === 'barrel' ? 'Oak Barrel' : 'Wooden Crate',
            x: p.x + br.dx,
            y: p.y + br.dy,
            tier: 2,
            extraRolls: 0,
            locked: false,
            seed: pSeed ^ (0x33c7 + bi * 31),
            poiId: p.id,
            poiName: p.name
          });
        }
      }

      if (p.plaque) {
        makePoiContainer(world, {
          type: 'journal',
          name: p.plaque.title,
          x: p.x + p.plaque.dx,
          y: p.y + p.plaque.dy,
          tier: 1,
          seed: pSeed ^ 0x44d8,
          loreId: p.plaque.id,
          loreNote: {
            id: p.plaque.id,
            title: p.plaque.title,
            source: p.plaque.source,
            text: p.plaque.text,
            xp: p.plaque.xp || 45
          },
          source: p.plaque.source,
          poiId: p.id,
          poiName: p.name
        });
      }
    }

    // ---- East Haven: lost Belltower expedition (optional first-run clues) ----
    // Legacy Isle Haven drop pocket only. Two world-local clue journals sit
    // beside real landmark props along the East King's Highway toward the
    // existing Sunken Belltower Reliquary. Every slot is preflighted against
    // the fully dressed world BEFORE any mutation; any illegal slot, missing
    // target/coffer or duplicate aborts entirely so the ordinary game, its
    // loot, XP, encounters and discovery stay byte-for-byte intact. The
    // journals are zero-XP lore only: no reward, no fake discovery.
    if (world.spawnId === 'haven' && !world.belltowerTrail &&
        world._addProp && world._addCollider && world.isBlocked) {
      const btTarget = RS.WorldPois && RS.WorldPois.byId ? RS.WorldPois.byId('sunken_belltower_reliquary') : null;
      let btCoffer = null;
      if (btTarget && btTarget.chest) {
        const bcons = world.containers || [];
        for (let ci = 0; ci < bcons.length; ci++) {
          const bc = bcons[ci];
          if (bc && bc.poiId === btTarget.id && bc.name === btTarget.chest.name) { btCoffer = bc; break; }
        }
      }
      if (btTarget && btCoffer) {
        const btClues = [
          {
            id: 'haven_belltower_survey',
            x: 12850, y: 7830,
            propKey: 'landmarks/standing_stones', px: 12850, py: 7770, colR: 38, scale: 1.18, rot: 0.35,
            seedOff: 0x51d7,
            title: 'Surveyor\'s Belltower Notes',
            source: 'East King\'s Highway verge',
            text: 'Field notes of a Haven surveyor, weighted with a flat stone: "The old Belltower above the sunken ruin has been silent for years. From Haven follow the East King\'s Highway east, then turn north at the broken fork and climb toward the toppled tower stones. The parish bell is said to have fallen with them."'
          },
          {
            id: 'haven_belltower_break',
            x: 15860, y: 7340,
            propKey: 'props/wild-ruin-tower', px: 15800, py: 7280, colR: 30, scale: 1.16, rot: -0.25,
            seedOff: 0x62e3,
            title: 'Warning at the Broken Tower',
            source: 'Broken tower footing',
            text: 'A warning nailed to a broken tower stone, written in a hurried hand: "The Parish Reliquary coffer in the sunken ruin to the north is locked fast, and the skeleton watch around it has never rusted away. Go armed, or not at all — the bell pays no one."'
          }
        ];
        const btRoute = [
          [11900, 8000], [12850, 7900], [13200, 7950], [14500, 7920],
          [15800, 7980], [15900, 7350], [16150, 6800], [16300, 6410], [16400, 6200]
        ];
        // Preflight: no duplicate lore, clear journal slots, clear landmark
        // pads, no near containers, and a body-clear authored route.
        let btOk = true;
        for (let di = 0; btOk && di < btClues.length; di++) {
          const d = btClues[di];
          const bcons = world.containers || [];
          if (bcons.some(c => c && c.loreId === d.id)) { btOk = false; break; }
          if (world.isBlocked(d.x, d.y, 25)) { btOk = false; break; }
          if (world.isBlocked(d.px, d.py, d.colR)) { btOk = false; break; }
          if (hasColliderNear(world, d.px, d.py, d.colR + 16)) { btOk = false; break; }
          if (bcons.some(c => c && Math.hypot(c.x - d.x, c.y - d.y) < 70)) { btOk = false; break; }
          const near = Math.hypot(d.x - d.px, d.y - d.py);
          if (near < 20 || near > 100) { btOk = false; break; }
        }
        // Route preflight: every authored waypoint must be body-clear, except
        // the final approach which lawfully reaches the ruin's own landmark
        // footprint inside the target's clearR (interaction happens at its edge).
        for (let ri = 0; btOk && ri < btRoute.length; ri++) {
          const q = btRoute[ri];
          if (world.isBlocked(q[0], q[1], 15)) {
            const dT = Math.hypot(q[0] - btTarget.x, q[1] - btTarget.y);
            if (dT > (btTarget.clearR || 0)) { btOk = false; break; }
          }
        }
        if (btOk) {
          const btProps = [];
          for (let di = 0; di < btClues.length; di++) {
            const d = btClues[di];
            safeProp(world, d.propKey, d.px, d.py, d.scale, { rot: d.rot }, d.colR);
            // Retain the actual native prop object just added.
            const plist = world.props || [];
            let ref = null;
            for (let pi = plist.length - 1; pi >= 0; pi--) {
              if (plist[pi] && plist[pi].key === d.propKey && plist[pi].x === d.px && plist[pi].y === d.py) { ref = plist[pi]; break; }
            }
            if (!ref) { btOk = false; break; }
            btProps.push(ref);
          }
          if (btOk) {
            const btJournals = [];
            for (let di = 0; di < btClues.length; di++) {
              const d = btClues[di];
              btJournals.push(makePoiContainer(world, {
                type: 'journal',
                name: d.title,
                x: d.x,
                y: d.y,
                tier: 1,
                seed: (baseSeed ^ d.seedOff) >>> 0,
                loreId: d.id,
                loreNote: { id: d.id, title: d.title, source: d.source, text: d.text, xp: 0 },
                source: d.source
              }));
            }
            if (btJournals.every(c => c && world.containers.indexOf(c) >= 0)) {
              world.belltowerTrail = {
                target: btTarget,
                coffer: btCoffer,
                clues: btJournals,
                props: btProps,
                route: btRoute
              };
            }
          }
        }
      }
    }
  }

  // ---- Bespoke 3D Storytelling Geometry for Scene3D ----
  function addMesh(scene3d, geo, mat, x, y, z, rx, ry, rz) {
    const THREE = window.THREE;
    if (!THREE) return null;
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    if (ry) m.rotation.y = ry;
    if (rz) m.rotation.z = rz;
    scene3d.worldGroup.add(m);
    scene3d._worldMeshes.push(m);
    return m;
  }

  function buildScene3D(scene3d, world) {
    const THREE = window.THREE;
    if (!THREE || !scene3d || !world || world.isDungeon) return;
    const groundY = function (wx, wy) {
      return (scene3d._hgrid && scene3d.meshHeightRaw) ? scene3d.meshHeightRaw(wx, wy) : 0;
    };

    for (let i = 0; i < WORLD_POIS.length; i++) {
      const p = WORLD_POIS[i];
      const gy = groundY(p.x, p.y);

      if (p.theme === 'giant_ribcage') {
        // Colossal curved ivory fossil ribs arcing over the bone altar
        const boneMat = new THREE.MeshLambertMaterial({ color: 0xd9cfb8 });
        for (let r = 0; r < 4; r++) {
          const zOff = -88 + r * 58;
          for (let side = -1; side <= 1; side += 2) {
            const ribGeo = new THREE.TorusGeometry(92 - Math.abs(r - 1.5) * 10, 9.5, 6, 12, Math.PI * 0.56);
            const m = addMesh(
              scene3d, ribGeo, boneMat.clone(),
              p.x + side * 14, gy - 4, p.y + zOff,
              0, side === 1 ? 0 : Math.PI, side === 1 ? 0.12 : -0.12
            );
            if (m) m.castShadow = true;
          }
        }
        // Subtle glowing bone-pit ring beneath the ribs
        const ringGeo = new THREE.RingGeometry(42, 68, 24);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0xffb366, side: THREE.DoubleSide, transparent: true, opacity: 0.28 });
        addMesh(scene3d, ringGeo, ringMat, p.x, gy + 1.5, p.y + 8, -Math.PI / 2, 0, 0);
      } else if (p.theme === 'runic_ring' || p.theme === 'druid_circle' || p.theme === 'obelisk_grove') {
        const colHex = p.theme === 'runic_ring' ? 0x66ccff : (p.theme === 'druid_circle' ? 0x6ee898 : 0xb388ff);
        const outerR = p.theme === 'runic_ring' ? 124 : 104;
        const ringGeo = new THREE.RingGeometry(outerR - 10, outerR, 32);
        const ringMat = new THREE.MeshBasicMaterial({ color: colHex, side: THREE.DoubleSide, transparent: true, opacity: 0.34 });
        addMesh(scene3d, ringGeo, ringMat, p.x, gy + 1.4, p.y, -Math.PI / 2, 0, 0);

        const innerGeo = new THREE.RingGeometry(36, 44, 24);
        const innerMat = new THREE.MeshBasicMaterial({ color: colHex, side: THREE.DoubleSide, transparent: true, opacity: 0.42 });
        addMesh(scene3d, innerGeo, innerMat, p.x, gy + 1.6, p.y, -Math.PI / 2, 0, 0);

        // Floating crystalline ley shards
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * TAU + 0.4;
          const shardGeo = new THREE.OctahedronGeometry(10, 0);
          const shardMat = new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.78 });
          addMesh(scene3d, shardGeo, shardMat, p.x + Math.cos(a) * 68, gy + 58 + (k % 2) * 14, p.y + Math.sin(a) * 68, 0.3, a, 0.2);
        }
      } else if (p.theme === 'frozen_cairn') {
        // Stacked frosty crystal cairn spire + ice halo
        const iceMat = new THREE.MeshLambertMaterial({ color: 0xbce8ff, emissive: 0x224466, emissiveIntensity: 0.35 });
        const spireGeo = new THREE.ConeGeometry(22, 74, 6);
        addMesh(scene3d, spireGeo, iceMat, p.x, gy + 52, p.y - 14, 0, 0.3, 0);
        const haloGeo = new THREE.RingGeometry(58, 86, 24);
        const haloMat = new THREE.MeshBasicMaterial({ color: 0x99e0ff, side: THREE.DoubleSide, transparent: true, opacity: 0.28 });
        addMesh(scene3d, haloGeo, haloMat, p.x, gy + 1.4, p.y, -Math.PI / 2, 0, 0);
      } else if (p.theme === 'shipwreck_cove') {
        // Snapped ship mast & crossbeam rising beside the beached hull
        const woodMat = new THREE.MeshLambertMaterial({ color: 0x6b4c32 });
        const mastGeo = new THREE.CylinderGeometry(5, 7, 132, 7);
        addMesh(scene3d, mastGeo, woodMat, p.x - 16, gy + 58, p.y - 20, 0.16, 0.3, -0.22);
        const sparGeo = new THREE.CylinderGeometry(3.2, 3.6, 82, 6);
        addMesh(scene3d, sparGeo, woodMat.clone(), p.x - 8, gy + 92, p.y - 14, 0.1, 0.4, 1.38);
      } else if (p.theme === 'siege_camp') {
        // Splintered crimson siege standard poles
        const poleMat = new THREE.MeshLambertMaterial({ color: 0x5c432b });
        const clothMat = new THREE.MeshLambertMaterial({ color: 0x9e2b2b, side: THREE.DoubleSide });
        const offsets = [[-86, -68], [88, 64]];
        for (let s = 0; s < offsets.length; s++) {
          const sx = p.x + offsets[s][0], sz = p.y + offsets[s][1];
          const sy = groundY(sx, sz);
          addMesh(scene3d, new THREE.CylinderGeometry(2.6, 3.2, 108, 6), poleMat.clone(), sx, sy + 52, sz, 0.08, 0, s === 0 ? -0.1 : 0.1);
          addMesh(scene3d, new THREE.PlaneGeometry(34, 48), clothMat.clone(), sx + 16, sy + 76, sz, 0, 0.3, 0);
        }
      } else if (p.theme === 'tidepool') {
        // Shimmering turquoise coastal tidepool disc
        const poolGeo = new THREE.CircleGeometry(64, 24);
        const poolMat = new THREE.MeshBasicMaterial({ color: 0x3ec6b8, side: THREE.DoubleSide, transparent: true, opacity: 0.46 });
        addMesh(scene3d, poolGeo, poolMat, p.x + 18, gy + 1.2, p.y + 10, -Math.PI / 2, 0, 0);
      } else if (p.theme === 'alchemy_hut' || p.theme === 'wayfarer_shrine' || p.theme === 'sunken_tower' || p.theme === 'belltower') {
        // Subtle thematic ground aura ring for visual landmark clarity
        const col = parseInt((p.color || '#ffd98a').replace('#', ''), 16);
        const auraGeo = new THREE.RingGeometry(52, 66, 24);
        const auraMat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.24 });
        addMesh(scene3d, auraGeo, auraMat, p.x, gy + 1.3, p.y, -Math.PI / 2, 0, 0);
      }
    }
  }

  // ---- Ambush spawn legality -------------------------------------------
  // Native POI ambushes must spawn actors whose real archetype collision
  // footprint (RS.ENEMY_TYPES[type].r) fits the terrain at the spawn point,
  // otherwise foes drop inside colliders/rivers and freeze on the first
  // movement tick. Validate the intended authored point at the actual
  // archetype radius; when blocked, fall back to a deterministic bounded
  // ring search around it (never Math.random, never beyond 240 px) and keep
  // placed foes of the same encounter from overlapping. Returns null when no
  // genuinely clear spot exists so the caller can fail honestly instead of
  // materialising a phantom/stuck actor.
  function findClearAmbushSpot(world, ix, iy, type, placed) {
    const def = RS.ENEMY_TYPES && RS.ENEMY_TYPES[type];
    const rad = (def && def.r) || 14;
    const blocked = world && typeof world.isBlocked === 'function'
      ? function (x, y) { return !!world.isBlocked(x, y, rad); }
      : function () { return false; };
    function fits(x, y) {
      if (blocked(x, y)) return false;
      for (let k = 0; k < placed.length; k++) {
        const o = placed[k];
        const min = o.r + rad + 4;
        const ddx = x - o.x, ddy = y - o.y;
        if (ddx * ddx + ddy * ddy < min * min) return false;
      }
      return true;
    }
    if (fits(ix, iy)) return { x: ix, y: iy };
    for (let ring = 16; ring <= 240; ring += 16) {
      const steps = Math.max(12, Math.round(ring / 8));
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2 + ring * 0.37; // deterministic offset
        const x = ix + Math.cos(a) * ring, y = iy + Math.sin(a) * ring;
        if (fits(x, y)) return { x: x, y: y };
      }
    }
    return null;
  }

  // ---- Proximity Micro-Encounters (triggered once per raid per POI) ----
  function updateEncounters(world, player, state) {
    if (!world || world.isDungeon || !player || !player.alive) return;
    const triggered = world._poiEncTriggered || (world._poiEncTriggered = {});
    const game = window.__game || null;
    const combat = game && game.combat ? game.combat : null;

    for (let i = 0; i < WORLD_POIS.length; i++) {
      const p = WORLD_POIS[i];
      if (triggered[p.id]) continue;
      const dx = player.x - p.x, dy = player.y - p.y;
      const trigR = (p.clearR || 220) + 70;
      if (dx * dx + dy * dy > trigR * trigR) continue;

      triggered[p.id] = true;
      const enc = p.encounter;
      if (!enc) continue;

      if (enc.kind === 'boon') {
        if (enc.healHp && player.maxHp) {
          player.hp = Math.min(player.maxHp, (player.hp || 0) + enc.healHp);
        }
        if (enc.healMana && player.manaMax) {
          player.mana = Math.min(player.manaMax, (player.mana || 0) + enc.healMana);
        }
        if (RS.UI && RS.UI.toast) {
          RS.UI.toast(enc.title + ' — ' + enc.desc, p.color || '#98f0b5');
        }
        if (RS.Audio && RS.Audio.shrine) RS.Audio.shrine();
      } else if (enc.kind === 'ambush' && combat && combat.enemies && RS.Enemy) {
        const rng = makeRng(((world.seed || 1) ^ (i * 0x9e3779b1)) >>> 0);
        const roster = enc.enemies || [];
        const placed = []; // collision footprints of foes placed for this ambush
        let spawned = 0;
        let expected = 0;
        for (let r = 0; r < roster.length; r++) expected += (roster[r].count || 1);
        // Exact per-world guardian roster: the actual spawned actor objects,
        // never the mutable poiEncounterId tag nor whatever combat holds now.
        const wards = world._poiWardRosters || (world._poiWardRosters = {});
        const ward = { actors: [], total: expected, done: false };
        wards[p.id] = ward;
        for (let r = 0; r < roster.length; r++) {
          const spec = roster[r];
          for (let c = 0; c < (spec.count || 1); c++) {
            const ang = (spawned * 2.1) + rng() * 0.6;
            const dist = 105 + rng() * 55;
            const ex = p.x + Math.cos(ang) * dist;
            const ey = p.y + Math.sin(ang) * dist;
            // Spawn legal actor collision footprint at the real archetype
            // radius; deterministic bounded fallback keeps the ambush inside
            // its authored pocket instead of freezing inside a collider.
            const spot = findClearAmbushSpot(world, ex, ey, spec.type, placed);
            if (!spot) continue; // honest bounded skip: never a phantom/stuck actor
            try {
              const en = new RS.Enemy(spec.type, spot.x, spot.y, rng, world, null, null, null);
              en.poiEncounterId = p.id;
              combat.enemies.push(en);
              ward.actors.push(en);
              placed.push({ x: spot.x, y: spot.y, r: en.r });
              spawned++;
            } catch (err) {
              /* ignore individual enemy spawn errors */
            }
          }
        }
        if (spawned === 0) delete triggered[p.id]; // nothing spawned: do not falsely consume the encounter
        if (spawned > 0 && RS.UI && RS.UI.toast) {
          RS.UI.toast(enc.title + ' — ' + enc.desc, p.color || '#ffcf6b');
        }
      }
    }

    // ---- Hushed Ancient Wards: aftermath of a fully slain authored ambush ----
    // Resolves only when EVERY authored guardian slot spawned and those exact
    // actor objects are genuinely dead. The cue stays deferred (never remote)
    // until a living player returns nearby, fires once, and is pure atmosphere:
    // no unlock, no loot, no XP/coins/Save, no extra actor.
    // No outdoor ward cues inside real dungeons, foreign continent worlds or
    // terminal (non-active) states; strictly world-local.
    const wards = world._poiWardRosters;
    if (wards && !(state && (state.insideDungeon || state.terminal)) && !world.continentProfile) {
      const containers = world.containers || [];
      for (let i = 0; i < WORLD_POIS.length; i++) {
        const p = WORLD_POIS[i];
        const ward = wards[p.id];
        if (!ward || ward.done) continue;
        // Partial or missing spawns must never falsely resolve the ward.
        if (ward.actors.length !== ward.total || ward.actors.length === 0) continue;
        let allDead = true;
        for (let k = 0; k < ward.actors.length; k++) {
          const a = ward.actors[k];
          if (a && (a.alive || (a.hp || 0) > 0)) { allDead = false; break; }
        }
        if (!allDead) continue;
        const dx = player.x - p.x, dy = player.y - p.y;
        const nearR = (p.clearR || 220) + 70;
        if (dx * dx + dy * dy > nearR * nearR) continue; // wait for the living return
        ward.done = true;
        if (RS.UI && RS.UI.toast) {
          let chestName = null, plaqueName = null;
          for (let c = 0; c < containers.length; c++) {
            const con = containers[c];
            if (con.poiId !== p.id) continue;
            if (!chestName && p.chest && !con.journal && con.name === p.chest.name) chestName = con.name;
            if (!plaqueName && p.plaque && con.loreId === p.plaque.id) plaqueName = con.name;
          }
          let msg = 'HUSHED ANCIENT WARD — ' + p.name;
          if (chestName) msg += ' — ' + chestName;
          if (plaqueName) msg += ' — ' + plaqueName;
          RS.UI.toast(msg, p.color || '#9fe8c9');
        }
      }
    }
  }

  RS.WorldPois = {
    list: WORLD_POIS,
    byId: function (id) { return BY_ID[id] || null; },
    build: build,
    spawnContainers: spawnContainers,
    buildScene3D: buildScene3D,
    updateEncounters: updateEncounters
  };
})();

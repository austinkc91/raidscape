// Raidscape — RuneScape-style skills: XP curve, unlocks, effect getters, XP popups and level-up banners.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;

  const MAX_LEVEL = 99;
  const ORDER = RS.SKILL_ORDER = [
    'attack', 'strength', 'defence', 'hitpoints', 'magic', 'ranged',
    'mining', 'woodcutting', 'fishing', 'herblore',
    'scavenging', 'salvaging', 'crafting', 'smithing', 'runecrafting', 'agility', 'slayer',
  ];

  // Classic RuneScape XP curve: sum of floor(n + 300 * 2^(n/7)) for n=1..level-1, divided by 4.
  // Level 2 = 83 XP, level 10 = 1,154, level 50 = 101,333, level 99 = 13,034,431 — fast early, slow late.
  const XP_TABLE = new Array(MAX_LEVEL + 1);
  XP_TABLE[1] = 0;
  let xpAcc = 0;
  for (let l = 2; l <= MAX_LEVEL; l++) {
    const n = l - 1;
    xpAcc += Math.floor(n + 300 * Math.pow(2, n / 7));
    XP_TABLE[l] = Math.floor(xpAcc / 4);
  }
  RS.XP_TABLE = XP_TABLE;

  // Every unlock carries the absolute effect values that apply from that level on.
  // `entryFor(id, level)` picks the highest unlocked entry, so effects change at
  // exactly the levels listed in the Skills panel.
  RS.SKILLS = {
    attack: {
      name: 'Attack', icon: 'skill_attack', color: '#e06a5a',
      desc: 'XP from melee hits. Raises swing speed and melee accuracy.',
      unlocks: [
        { level: 1,  name: 'Initiate',      text: 'Base melee swings · 82% hit chance',                   swingMul: 1.00, accuracy: 0.82 },
        { level: 5,  name: 'Warrior',       text: 'Swing speed +5% · 84% hit chance',                     swingMul: 1.05, accuracy: 0.84 },
        { level: 10, name: 'Berserker',     text: 'Swing speed +10% · 86% hit chance',                    swingMul: 1.10, accuracy: 0.86 },
        { level: 20, name: 'Warlord',       text: 'Swing speed +16% · 88% hit chance',                    swingMul: 1.16, accuracy: 0.88 },
        { level: 30, name: 'Swordmaster',   text: 'Swing speed +22% · 90% hit chance',                    swingMul: 1.22, accuracy: 0.90 },
        { level: 45, name: 'Battlemaster',  text: 'Swing speed +28% · 91% hit chance',                    swingMul: 1.28, accuracy: 0.91 },
        { level: 60, name: 'Champion',      text: 'Swing speed +34% · 93% hit chance',                    swingMul: 1.34, accuracy: 0.93 },
        { level: 80, name: 'Blademaster',   text: 'Swing speed +40% · 95% hit chance',                    swingMul: 1.40, accuracy: 0.95 },
        { level: 99, name: 'Legend',        text: 'Swing speed +46% · 97% hit chance',                    swingMul: 1.46, accuracy: 0.97 },
      ],
    },
    strength: {
      name: 'Strength', icon: 'skill_strength', color: '#ff8a4c',
      desc: 'XP from melee damage. Raises melee damage.',
      unlocks: [
        { level: 1,  name: 'Initiate',      text: 'Base melee damage',                     damageMul: 1.00 },
        { level: 5,  name: 'Warrior',       text: 'Melee damage +8%',                       damageMul: 1.08 },
        { level: 10, name: 'Berserker',     text: 'Melee damage +16%',                      damageMul: 1.16 },
        { level: 20, name: 'Warlord',       text: 'Melee damage +25%',                      damageMul: 1.25 },
        { level: 30, name: 'Swordmaster',   text: 'Melee damage +35%',                      damageMul: 1.35 },
        { level: 45, name: 'Battlemaster',  text: 'Melee damage +48%',                      damageMul: 1.48 },
        { level: 60, name: 'Champion',      text: 'Melee damage +62%',                      damageMul: 1.62 },
        { level: 80, name: 'Blademaster',   text: 'Melee damage +78%',                      damageMul: 1.78 },
        { level: 99, name: 'Legend',        text: 'Melee damage +100%',                     damageMul: 2.00 },
      ],
    },
    defence: {
      name: 'Defence', icon: 'skill_defence', color: '#8ab8e6',
      desc: 'XP from blows you survive. Raises damage resistance and prayer ward strength.',
      unlocks: [
        { level: 1,  name: 'Initiate',      text: 'Base defence · prayer ward absorbs 5% of blows',        drBonus: 0.00, prayerDR: 0.05 },
        { level: 5,  name: 'Guardian',      text: 'Damage resistance +2% · prayer ward 6%',               drBonus: 0.02, prayerDR: 0.06 },
        { level: 10, name: 'Warder',        text: 'Damage resistance +4% · prayer ward 7%',               drBonus: 0.04, prayerDR: 0.07 },
        { level: 20, name: 'Sentinel',      text: 'Damage resistance +6% · prayer ward 8%',               drBonus: 0.06, prayerDR: 0.08 },
        { level: 30, name: 'Bulwark',       text: 'Damage resistance +8% · prayer ward 9%',               drBonus: 0.08, prayerDR: 0.09 },
        { level: 45, name: 'Knight',        text: 'Damage resistance +10% · prayer ward 10%',             drBonus: 0.10, prayerDR: 0.10 },
        { level: 60, name: 'Paladin',       text: 'Damage resistance +12% · prayer ward 11%',             drBonus: 0.12, prayerDR: 0.11 },
        { level: 80, name: 'Lord Protector',text: 'Damage resistance +15% · prayer ward 12%',             drBonus: 0.15, prayerDR: 0.12 },
        { level: 99, name: 'Legend',        text: 'Damage resistance +18% · prayer ward 14%',             drBonus: 0.18, prayerDR: 0.14 },
      ],
    },
    hitpoints: {
      name: 'Hitpoints', icon: 'skill_hitpoints', color: '#ff6b6b',
      desc: 'XP from damage dealt, kills and extracting. Raises your maximum hitpoints.',
      unlocks: [
        { level: 1,  name: 'Traveller',     text: 'Base hitpoints',                      hpBonus: 0 },
        { level: 5,  name: 'Wayfarer',      text: '+5 hitpoints',                        hpBonus: 5 },
        { level: 10, name: 'Adventurer',    text: '+12 hitpoints',                       hpBonus: 12 },
        { level: 20, name: 'Seasoned',      text: '+24 hitpoints',                       hpBonus: 24 },
        { level: 30, name: 'Veteran',       text: '+36 hitpoints',                       hpBonus: 36 },
        { level: 45, name: 'Champion',      text: '+52 hitpoints',                       hpBonus: 52 },
        { level: 60, name: 'Hero',          text: '+70 hitpoints',                       hpBonus: 70 },
        { level: 80, name: 'Warlord',       text: '+96 hitpoints',                       hpBonus: 96 },
        { level: 99, name: 'Legend',        text: '+135 hitpoints',                      hpBonus: 135 },
      ],
    },
    magic: {
      name: 'Magic', icon: 'skill_magic', color: '#a88cff',
      desc: 'XP from spell damage and kills. Raises mana pool, regen, spell accuracy and spell damage, and unlocks abilities.',
      unlocks: [
        { level: 1,  name: 'Initiate',        text: 'Base mana pool, regen and spell aim', manaBonus: 0, regenMul: 1.00, spreadMul: 1.00, damageMul: 1.00 },
        { level: 3,  name: 'Arcane Adept',    text: 'Arcane Step unlocked · mana pool +5 · regen +5% · spell damage +4%', manaBonus: 5, regenMul: 1.05, spreadMul: 0.95, damageMul: 1.04, ability: 'blink' },
        { level: 10, name: 'Frostbinder',     text: 'Frost Nova unlocked · mana pool +15 · regen +10% · spell damage +8%', manaBonus: 15, regenMul: 1.10, spreadMul: 0.90, damageMul: 1.08, ability: 'frost_nova' },
        { level: 20, name: 'Stormwarden',     text: 'Meteor unlocked · mana pool +30 · regen +15% · spell damage +13%', manaBonus: 30, regenMul: 1.15, spreadMul: 0.85, damageMul: 1.13, ability: 'meteor' },
        { level: 30, name: 'Archmage',        text: 'Chain Lightning unlocked · mana pool +50 · regen +25% · spell damage +20%', manaBonus: 50, regenMul: 1.25, spreadMul: 0.80, damageMul: 1.20, ability: 'chain_lightning' },
        { level: 45, name: 'Sorcerer',        text: 'Spell aim −30% · mana pool +70 · regen +35% · spell damage +27%', manaBonus: 70, regenMul: 1.35, spreadMul: 0.70, damageMul: 1.27 },
        { level: 60, name: 'High Sorcerer',   text: 'Spell aim −40% · mana pool +90 · regen +45% · spell damage +35%', manaBonus: 90, regenMul: 1.45, spreadMul: 0.60, damageMul: 1.35 },
        { level: 80, name: 'Arcane Sovereign',text: 'Spell aim −46% · mana pool +120 · regen +55% · spell damage +45%', manaBonus: 120, regenMul: 1.55, spreadMul: 0.54, damageMul: 1.45 },
        { level: 99, name: 'Legend',          text: 'Spell aim −52% · mana pool +160 · regen +70% · spell damage +55%', manaBonus: 160, regenMul: 1.70, spreadMul: 0.48, damageMul: 1.55 },
      ],
    },
    ranged: {
      name: 'Ranged', icon: 'skill_ranged', color: '#6fe3c1',
      desc: 'XP from bow damage and kills. Raises arrow damage, aim spread and accuracy.',
      unlocks: [
        { level: 1,  name: 'Hunter',        text: 'Base bow aim and arrow damage',              damageMul: 1.00, spreadMul: 1.00, accuracy: 0.85 },
        { level: 5,  name: 'Marksman',      text: 'Arrow damage +6% · aim spread −5% · 87% hit chance', damageMul: 1.06, spreadMul: 0.95, accuracy: 0.87 },
        { level: 10, name: 'Hawkeye',       text: 'Arrow damage +13% · aim spread −10% · 89% hit chance', damageMul: 1.13, spreadMul: 0.90, accuracy: 0.89 },
        { level: 20, name: 'Sharpshooter',  text: 'Arrow damage +21% · aim spread −15% · 91% hit chance', damageMul: 1.21, spreadMul: 0.85, accuracy: 0.91 },
        { level: 30, name: 'Eagle Eye',     text: 'Arrow damage +31% · aim spread −20% · 93% hit chance', damageMul: 1.31, spreadMul: 0.80, accuracy: 0.93 },
        { level: 45, name: 'Deadeye',       text: 'Arrow damage +43% · aim spread −30% · 94% hit chance', damageMul: 1.43, spreadMul: 0.70, accuracy: 0.94 },
        { level: 60, name: 'Master Archer', text: 'Arrow damage +57% · aim spread −38% · 95% hit chance', damageMul: 1.57, spreadMul: 0.62, accuracy: 0.95 },
        { level: 80, name: 'Stormshot',     text: 'Arrow damage +73% · aim spread −45% · 96% hit chance', damageMul: 1.73, spreadMul: 0.55, accuracy: 0.96 },
        { level: 99, name: 'Legend',        text: 'Arrow damage +95% · aim spread −50% · 98% hit chance', damageMul: 1.95, spreadMul: 0.50, accuracy: 0.98 },
      ],
    },
    scavenging: {
      name: 'Scavenging', icon: 'skill_scavenging', color: '#ffd166',
      desc: 'XP from searching chests, coffers and ruined shrines.',
      unlocks: [
        { level: 1,  name: 'Scavenger',       text: 'Search chests and shrines for XP',            searchMul: 1.00, rare: 1.0, epic: 1.0, legendary: 1.0 },
        { level: 5,  name: 'Quick Hands I',   text: 'Search 15% faster',                          searchMul: 0.85, rare: 1.0, epic: 1.0, legendary: 1.0 },
        { level: 10, name: 'Keen Eye I',      text: 'Better rarity rolls',                        searchMul: 0.85, rare: 1.4, epic: 1.5, legendary: 1.6 },
        { level: 20, name: 'Quick Hands II',  text: 'Search 30% faster',                          searchMul: 0.70, rare: 1.4, epic: 1.5, legendary: 1.6 },
        { level: 35, name: 'Keen Eye II',     text: 'Much better rarity rolls',                   searchMul: 0.70, rare: 1.8, epic: 2.0, legendary: 2.2 },
        { level: 50, name: 'Quick Hands III', text: 'Search 45% faster',                          searchMul: 0.55, rare: 1.8, epic: 2.0, legendary: 2.2 },
        { level: 65, name: 'Keen Eye III',    text: 'Elite rarity rolls',                         searchMul: 0.55, rare: 2.2, epic: 2.6, legendary: 3.0 },
        { level: 80, name: 'Quick Hands IV',  text: 'Search 58% faster',                          searchMul: 0.42, rare: 2.2, epic: 2.6, legendary: 3.0 },
        { level: 95, name: 'Master Scavenger',text: 'Top-tier rarity rolls',                      searchMul: 0.42, rare: 2.6, epic: 3.2, legendary: 3.8 },
      ],
    },
    salvaging: {
      name: 'Gathering', icon: 'skill_salvaging', color: '#8fe4b0',
      desc: 'XP from chopping pines, mining ore, picking swamp herbs, fishing the shore and gathering ruin rubble.',
      unlocks: [
        { level: 1,  name: 'Harvester',            text: 'Harvest ore, logs, herbs, fish and rubble', harvestMul: 1.00, yieldBonus: 0 },
        { level: 5,  name: 'Sure Hands',           text: 'Harvest 15% faster',                    harvestMul: 0.85, yieldBonus: 0 },
        { level: 10, name: 'Efficient Gathering',  text: '+1 yield from every node',              harvestMul: 0.85, yieldBonus: 1 },
        { level: 20, name: 'Deep Pick I',          text: 'Harvest 30% faster',                    harvestMul: 0.70, yieldBonus: 1 },
        { level: 30, name: 'Deep Vein',            text: '+2 yield from every node',              harvestMul: 0.70, yieldBonus: 2 },
        { level: 45, name: 'Deep Pick II',         text: 'Harvest 45% faster',                    harvestMul: 0.55, yieldBonus: 2 },
        { level: 60, name: 'Vein Breaker',         text: '+3 yield from every node',              harvestMul: 0.55, yieldBonus: 3 },
        { level: 75, name: 'Deep Pick III',        text: 'Harvest 58% faster',                    harvestMul: 0.42, yieldBonus: 3 },
        { level: 90, name: 'Master Harvester',     text: '+5 yield from every node',              harvestMul: 0.42, yieldBonus: 5 },
      ],
    },
    crafting: {
      name: 'Crafting', icon: 'skill_crafting', color: '#c9a4ff',
      desc: 'XP from every recipe crafted at the camp bench. Gates essences, medicines and remedies.',
      unlocks: [
        { level: 1,  name: 'Apprentice',      text: 'Poultices, salves and runic essence' },
        { level: 5,  name: 'Herbalist',       text: 'Spirit salve and larger remedy batches' },
        { level: 10, name: 'Artisan I',       text: 'Fine essences for every craft' },
        { level: 15, name: 'Apothecary',      text: 'Arcane tonic and advanced remedies' },
        { level: 25, name: 'Artisan II',      text: 'Masterwork preparations' },
        { level: 40, name: 'Master Crafter',  text: 'All remedies and essences at the bench' },
        { level: 60, name: 'Grand Artisan',   text: 'Top-tier alchemy' },
        { level: 80, name: 'Virtuoso',        text: 'Mastered every remedy' },
        { level: 99, name: 'Legend',          text: 'Every alchemical recipe mastered' },
      ],
    },
    smithing: {
      name: 'Smithing', icon: 'skill_smithing', color: '#d8c8a8',
      desc: 'XP from forging armour, weapons and upgrades at the camp forge.',
      unlocks: [
        { level: 1,  name: 'Blacksmith',      text: 'Iron sword, rune scimitar and leather cuirass' },
        { level: 5,  name: 'Metalsmith',      text: 'Ember wand Mk II, war axe, chain hauberk and ashwood bow' },
        { level: 10, name: 'Armoursmith',     text: 'Arcanist staff, glacial wand, orb Mk II and sword Mk II' },
        { level: 15, name: 'Runeforge',       text: 'Rune platebody, runed mace, moonlit longbow and staff Mk II' },
        { level: 25, name: 'Master Smith',    text: 'Arcane aegis, thunder orb, ruin tome and epic upgrades' },
        { level: 40, name: 'Grand Smith',     text: 'Dread platebody, inferno and tempest staves' },
        { level: 60, name: 'High Smith',      text: 'Voidlance staff and legendary upgrades' },
        { level: 80, name: 'Virtuoso',        text: 'Masterwork arms and armour' },
        { level: 99, name: 'Legend',          text: 'Every weapon, armour and upgrade mastered at the forge' },
      ],
    },
    runecrafting: {
      name: 'Runecrafting', icon: 'skill_runecrafting', color: '#b9a4ff',
      desc: 'XP from binding runes and brewing mana draughts at the camp bench.',
      unlocks: [
        { level: 1,  name: 'Apprentice',        text: 'Fire runes and basic bindings' },
        { level: 5,  name: 'Runewright I',      text: 'Frost runes, storm runes and mana draughts' },
        { level: 10, name: 'Runewright II',     text: 'Greater mana draughts and advanced bindings' },
        { level: 15, name: 'Archivist',         text: 'Void runes and rare bindings' },
        { level: 40, name: 'Master Runewright', text: 'All runes mastered at the bench' },
        { level: 99, name: 'Grandmaster',       text: 'Every rune recipe mastered' },
      ],
    },
    mining: {
      name: 'Mining', icon: 'ore', color: '#ff9d5c',
      desc: 'XP from mining ore veins in raids. Unlocks richer veins, better pickaxes and faster swings.',
      unlocks: [
        { level: 1,  name: 'Prospector',     text: 'Rune ore veins · Bronze pickaxe',                     gatherMul: 1.00, yieldBonus: 0 },
        { level: 5,  name: 'Miner',          text: 'Mining speed +8%',                                      gatherMul: 0.92, yieldBonus: 0 },
        { level: 10, name: 'Ironbreaker',    text: 'Unlocks Mithril Ore Veins & Iron Pickaxe',              gatherMul: 0.86, yieldBonus: 0 },
        { level: 20, name: 'Veinfinder',     text: 'Mining speed +18% · +1 bonus ore',                      gatherMul: 0.82, yieldBonus: 1 },
        { level: 25, name: 'Runeminer',      text: 'Unlocks Runite Ore Veins & Mithril Pickaxe',            gatherMul: 0.78, yieldBonus: 1 },
        { level: 40, name: 'Deep Delver',    text: 'Unlocks Rune Pickaxe · Mining speed +28%',              gatherMul: 0.72, yieldBonus: 1 },
        { level: 60, name: 'Master Miner',   text: 'Mining speed +36% · +2 bonus ore',                      gatherMul: 0.64, yieldBonus: 2 },
        { level: 80, name: 'Earthshaker',    text: 'Mining speed +44% · +2 bonus ore',                      gatherMul: 0.56, yieldBonus: 2 },
        { level: 99, name: 'Grand Miner',    text: 'Mining speed +50% · +3 bonus ore',                      gatherMul: 0.50, yieldBonus: 3 },
      ],
    },
    woodcutting: {
      name: 'Woodcutting', icon: 'logs', color: '#d8b674',
      desc: 'XP from felling trees in raids. Unlocks willow & yew timber, better hatchets and faster chops.',
      unlocks: [
        { level: 1,  name: 'Woodsman',       text: 'Oldwood Pine trees · Bronze hatchet',                   gatherMul: 1.00, yieldBonus: 0 },
        { level: 5,  name: 'Forester',       text: 'Woodcutting speed +8%',                                 gatherMul: 0.92, yieldBonus: 0 },
        { level: 10, name: 'Lumberjack',     text: 'Unlocks Willow Trees & Iron Hatchet',                   gatherMul: 0.86, yieldBonus: 0 },
        { level: 20, name: 'Timberwright',   text: 'Woodcutting speed +18% · +1 bonus log',                 gatherMul: 0.82, yieldBonus: 1 },
        { level: 25, name: 'Yew Cutter',     text: 'Unlocks Yew Trees & Mithril Hatchet',                   gatherMul: 0.78, yieldBonus: 1 },
        { level: 40, name: 'High Woodsman',  text: 'Unlocks Rune Hatchet · Woodcutting speed +28%',         gatherMul: 0.72, yieldBonus: 1 },
        { level: 60, name: 'Master Cutter',  text: 'Woodcutting speed +36% · +2 bonus logs',                gatherMul: 0.64, yieldBonus: 2 },
        { level: 80, name: 'Grovewarden',    text: 'Woodcutting speed +44% · +2 bonus logs',                gatherMul: 0.56, yieldBonus: 2 },
        { level: 99, name: 'Grand Forester', text: 'Woodcutting speed +50% · +3 bonus logs',                gatherMul: 0.50, yieldBonus: 3 },
      ],
    },
    fishing: {
      name: 'Fishing', icon: 'fish', color: '#7fd0ff',
      desc: 'XP from fishing shorelines in raids. Unlocks salmon & shark shoals, better rods and faster catches.',
      unlocks: [
        { level: 1,  name: 'Angler',         text: 'Silverwater Trout spots · Wooden rod',                  gatherMul: 1.00, yieldBonus: 0 },
        { level: 5,  name: 'Shorefisher',    text: 'Fishing speed +8%',                                     gatherMul: 0.92, yieldBonus: 0 },
        { level: 10, name: 'Fly Fisher',     text: 'Unlocks Deepwater Salmon & Fly Rod',                    gatherMul: 0.86, yieldBonus: 0 },
        { level: 20, name: 'Netcaster',      text: 'Fishing speed +18% · +1 bonus catch',                   gatherMul: 0.82, yieldBonus: 1 },
        { level: 25, name: 'Harpooner',      text: 'Unlocks Abyssal Shark Shoals & Harpoon Rod',            gatherMul: 0.78, yieldBonus: 1 },
        { level: 40, name: 'Tide Master',    text: 'Unlocks Rune Harpoon · Fishing speed +28%',             gatherMul: 0.72, yieldBonus: 1 },
        { level: 60, name: 'Master Angler',  text: 'Fishing speed +36% · +2 bonus catches',                 gatherMul: 0.64, yieldBonus: 2 },
        { level: 80, name: 'Deepwater King', text: 'Fishing speed +44% · +2 bonus catches',                 gatherMul: 0.56, yieldBonus: 2 },
        { level: 99, name: 'Grand Angler',   text: 'Fishing speed +50% · +3 bonus catches',                 gatherMul: 0.50, yieldBonus: 3 },
      ],
    },
    herblore: {
      name: 'Herblore', icon: 'herb', color: '#8fe3a4',
      desc: 'XP from picking wild herbs in raids and brewing potions at Home Base. Unlocks rare herbs and potent elixirs.',
      unlocks: [
        { level: 1,  name: 'Forager',        text: 'Mirebog herbs · Bronze secateurs · basic poultices',    gatherMul: 1.00, yieldBonus: 0 },
        { level: 5,  name: 'Herbalist',      text: 'Gathering speed +8% · Stamina Draughts',                gatherMul: 0.92, yieldBonus: 0 },
        { level: 10, name: 'Apothecary',     text: 'Unlocks Ranarr Weed, Iron Secateurs & Prayer Potions',  gatherMul: 0.86, yieldBonus: 0 },
        { level: 20, name: 'Botanist',       text: 'Gathering speed +18% · +1 bonus herb',                  gatherMul: 0.82, yieldBonus: 1 },
        { level: 25, name: 'Alchemist',      text: 'Unlocks Torstol Bloom, Magic Secateurs & Super Restore', gatherMul: 0.78, yieldBonus: 1 },
        { level: 40, name: 'High Brewer',    text: 'Gathering speed +28% · potent raid elixirs',            gatherMul: 0.72, yieldBonus: 1 },
        { level: 60, name: 'Master Brewer',  text: 'Gathering speed +36% · +2 bonus herbs',                 gatherMul: 0.64, yieldBonus: 2 },
        { level: 80, name: 'Sage of Roots',  text: 'Gathering speed +44% · +2 bonus herbs',                 gatherMul: 0.56, yieldBonus: 2 },
        { level: 99, name: 'Grand Alchemist', text: 'Gathering speed +50% · +3 bonus herbs',                gatherMul: 0.50, yieldBonus: 3 },
      ],
    },
    slayer: {
      name: 'Slayer', icon: 'skill_slayer', color: '#e07a5f',
      desc: 'XP from killing monsters assigned by Slayer Master Vael. Boosts damage vs task foes and unlocks tougher contracts.',
      unlocks: [
        { level: 1,  name: 'Initiate',      text: 'Base Slayer task damage · unlock Novice tasks',                damageMul: 1.00, pointBonus: 0.00 },
        { level: 5,  name: 'Tracker',       text: '+4% damage vs Slayer tasks · Giant Spider tasks unlocked',     damageMul: 1.04, pointBonus: 0.05 },
        { level: 10, name: 'Hunter',        text: '+8% damage vs Slayer tasks · Wraith & Scavenger tasks',        damageMul: 1.08, pointBonus: 0.10 },
        { level: 15, name: 'Exorcist',      text: '+12% damage vs Slayer tasks · Ash Cultist tasks unlocked',     damageMul: 1.12, pointBonus: 0.15 },
        { level: 20, name: 'Warden',        text: '+16% damage vs Slayer tasks · Stone Golem tasks unlocked',     damageMul: 1.16, pointBonus: 0.20 },
        { level: 25, name: 'Bane',          text: '+20% damage vs Slayer tasks · Boss Slayer tasks unlocked',     damageMul: 1.20, pointBonus: 0.25 },
        { level: 40, name: 'Reaper',        text: '+25% damage vs Slayer tasks · +32% Slayer points',             damageMul: 1.25, pointBonus: 0.32 },
        { level: 65, name: 'Executioner',   text: '+30% damage vs Slayer tasks · +40% Slayer points',             damageMul: 1.30, pointBonus: 0.40 },
        { level: 99, name: 'Slayer Master', text: '+35% damage vs Slayer tasks · +50% Slayer points',             damageMul: 1.35, pointBonus: 0.50 },
      ],
    },
    agility: {
      name: 'Agility', icon: 'skill_agility', color: '#7fc8ff',
      desc: 'XP from distance travelled and extracting. Raises stamina, sprint speed and regeneration.',
      unlocks: [
        { level: 1,  name: 'Runner',        text: 'Hold Shift / SPRINT to sprint (uses stamina)',    maxStamina: 100, regen: 13, sprintMul: 1.45, drain: 16 },
        { level: 10, name: 'Runner I',      text: '+20 stamina · faster regen',                      maxStamina: 120, regen: 15, sprintMul: 1.45, drain: 16 },
        { level: 20, name: 'Sprinter',      text: 'Sprint 7% faster',                                maxStamina: 120, regen: 15, sprintMul: 1.55, drain: 16 },
        { level: 30, name: 'Runner II',     text: '+30 stamina · faster regen',                      maxStamina: 150, regen: 17, sprintMul: 1.55, drain: 16 },
        { level: 45, name: 'Second Wind',   text: 'Stamina drains 20% slower',                       maxStamina: 150, regen: 17, sprintMul: 1.55, drain: 13 },
        { level: 60, name: 'Runner III',    text: '+40 stamina · faster regen',                      maxStamina: 190, regen: 20, sprintMul: 1.55, drain: 13 },
        { level: 75, name: 'Sprint Master', text: 'Sprint 16% faster',                               maxStamina: 190, regen: 20, sprintMul: 1.68, drain: 13 },
        { level: 90, name: 'Iron Lungs',    text: '+50 stamina · faster regen · slower drain',       maxStamina: 240, regen: 24, sprintMul: 1.68, drain: 10 },
        { level: 99, name: 'Tireless',      text: '+40 stamina · fastest sprint · endless wind',    maxStamina: 280, regen: 27, sprintMul: 1.72, drain: 9 },
      ],
    },
  };

  // XP tuning (also handy for tuning / tests).
  const TUNING = {
    damageXp: 2.8,
    killXpPerTier: 30,
    scavengeXpBase: 12,
    scavengeXpPerTier: 8,
    dropXpBase: 8,
    dropXpPerTier: 5,
    salvageXpPerItem: 4,
    gatherXpPerItem: 6,
    agilityXpPerMeter: 0.5,
    agilityExtractXp: 150,
    enduranceXpPerMeter: 0.5,
    enduranceExtractXp: 150,
  };

  // ------------------------------------------------------------ lookups
  function data() {
    return RS.Save && RS.Save.data ? RS.Save.data.skills : null;
  }

  function xpOf(id) {
    const d = data();
    const s = d && d[id];
    return (s && typeof s.xp === 'number' && isFinite(s.xp) && s.xp > 0) ? s.xp : 0;
  }

  function levelFromXp(xp) {
    for (let l = MAX_LEVEL; l >= 1; l--) {
      if (xp >= XP_TABLE[l]) return l;
    }
    return 1;
  }

  function entryFor(id, level) {
    const list = RS.SKILLS[id].unlocks;
    let e = list[0];
    for (let i = 0; i < list.length; i++) {
      if (list[i].level <= level) e = list[i];
      else break;
    }
    return e;
  }

  function unlockForLevel(id, level) {
    const list = RS.SKILLS[id].unlocks;
    for (let i = 0; i < list.length; i++) {
      if (list[i].level === level) return list[i];
    }
    return null;
  }

  function nextUnlockFor(id, level) {
    const list = RS.SKILLS[id].unlocks;
    for (let i = 0; i < list.length; i++) {
      if (list[i].level > level) return list[i];
    }
    return null;
  }

  function levelOf(id) { return levelFromXp(xpOf(id)); }

  function fmtXp(n) {
    const v = Math.max(0, Math.floor(n || 0));
    return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function info(id) {
    const def = RS.SKILLS[id];
    const xp = xpOf(id);
    const level = levelFromXp(xp);
    const maxed = level >= MAX_LEVEL;
    const curBase = XP_TABLE[level];
    const xpForNext = maxed ? curBase : XP_TABLE[level + 1];
    const xpInto = Math.max(0, xp - curBase);
    const xpNeed = maxed ? 0 : xpForNext - curBase;
    const pct = maxed ? 1 : U.clamp(xpInto / Math.max(1, xpNeed), 0, 1);
    return {
      id, name: def.name, icon: def.icon, color: def.color, desc: def.desc,
      level, xp, maxed, xpForNext, xpInto, xpNeed, pct,
      current: entryFor(id, level),
      nextUnlock: nextUnlockFor(id, level),
    };
  }

  function list() {
    const out = [];
    for (let i = 0; i < ORDER.length; i++) out.push(info(ORDER[i]));
    return out;
  }

  function totalLevel() {
    let t = 0;
    for (let i = 0; i < ORDER.length; i++) t += levelOf(ORDER[i]);
    return t;
  }

  // ------------------------------------------------------------ effects
  function magicStats() {
    const e = entryFor('magic', levelOf('magic'));
    const p = RS.Enchanting && RS.Enchanting.getPerks ? RS.Enchanting.getPerks() : null;
    return {
      manaBonus: e.manaBonus,
      regenMul: e.regenMul * (1 + (p && p.manaRegenMul ? p.manaRegenMul : 0)),
      spreadMul: e.spreadMul,
      damageMul: e.damageMul || 1,
    };
  }
  function magicManaBonus() { return magicStats().manaBonus; }
  function magicRegenMul() { return magicStats().regenMul; }
  function magicSpreadMul() { return magicStats().spreadMul; }
  function magicDamageMul() { return magicStats().damageMul; }
  function attackStats() {
    const e = entryFor('attack', levelOf('attack'));
    return { swingMul: e.swingMul, accuracy: e.accuracy };
  }
  function strengthStats() {
    const e = entryFor('strength', levelOf('strength'));
    return { damageMul: e.damageMul };
  }
  function defenceStats() {
    const e = entryFor('defence', levelOf('defence'));
    return { dr: e.drBonus, prayerDR: e.prayerDR };
  }
  function hitpointsStats() {
    const e = entryFor('hitpoints', levelOf('hitpoints'));
    return { hpBonus: e.hpBonus };
  }
  function meleeStats() {
    const a = attackStats();
    const s = strengthStats();
    return { damageMul: s.damageMul, swingMul: a.swingMul, accuracy: a.accuracy };
  }
  function rangedStats() {
    const e = entryFor('ranged', levelOf('ranged'));
    return { damageMul: e.damageMul, spreadMul: e.spreadMul, accuracy: e.accuracy || 0.85 };
  }
  function scavengeSpeedMul() { const base = entryFor('scavenging', levelOf('scavenging')).searchMul; const p = RS.Enchanting && RS.Enchanting.getPerks ? RS.Enchanting.getPerks() : null; return base * (1 + (p && p.searchSpeedMul ? p.searchSpeedMul : 0)); }
  function harvestSpeedMul() { return entryFor('salvaging', levelOf('salvaging')).harvestMul; }
  function harvestYieldBonus() { return entryFor('salvaging', levelOf('salvaging')).yieldBonus; }
  function gatherStats(skillId) {
    if (!skillId || !RS.SKILLS[skillId]) return { gatherMul: 1, yieldBonus: 0 };
    const e = entryFor(skillId, levelOf(skillId));
    const p = RS.Enchanting && RS.Enchanting.getPerks ? RS.Enchanting.getPerks() : null;
    const gMul = e.gatherMul !== undefined ? e.gatherMul : (e.harvestMul !== undefined ? e.harvestMul : 1);
    const extraMul = (p && p.gatherMul && p.gatherMul[skillId]) ? p.gatherMul[skillId] : 0;
    const extraYield = (p && p.yieldBonus && p.yieldBonus[skillId]) ? p.yieldBonus[skillId] : 0;
    return {
      gatherMul: gMul * (1 + extraMul),
      yieldBonus: (e.yieldBonus || 0) + extraYield,
    };
  }
  function gatherSpeedMul(skillId) { return gatherStats(skillId).gatherMul; }
  function gatherYieldBonus(skillId) { return gatherStats(skillId).yieldBonus; }
  function slayerStats() { return entryFor('slayer', levelOf('slayer')); }
  function agilityStats() {
    const e = entryFor('agility', levelOf('agility'));
    const p = RS.Enchanting && RS.Enchanting.getPerks ? RS.Enchanting.getPerks() : null;
    return {
      maxStamina: e.maxStamina,
      regen: e.regen * (1 + (p && p.staminaRegenMul ? p.staminaRegenMul : 0)),
      sprintMul: e.sprintMul,
      drain: e.drain * (1 - (p && p.sprintDrainRed ? p.sprintDrainRed : 0)),
    };
  }
  // Legacy alias kept for modules that still ask for "endurance" numbers.
  function enduranceStats() {
    const a = agilityStats();
    a.hpBonus = hitpointsStats().hpBonus;
    return a;
  }
  function abilityUnlocked(id) {
    for (let i = 0; i < RS.ABILITIES.length; i++) {
      const a = RS.ABILITIES[i];
      if (a.id === id) return levelOf('magic') >= a.unlockLevel;
    }
    return false;
  }

  function rarityWeightMul(itemId) {
    const def = RS.ITEMS && RS.ITEMS[itemId];
    if (!def) return 1;
    const r = def.rarity;
    if (r === 'common') return 1;
    const e = entryFor('scavenging', levelOf('scavenging'));
    if (r === 'uncommon') return 1 + (e.rare - 1) * 0.4;
    if (r === 'rare') return e.rare;
    if (r === 'epic') return e.epic;
    if (r === 'legendary') return e.legendary;
    return 1;
  }

  // ------------------------------------------------------------ runtime state
  const el = {};
  const pending = {};
  let pendingTimer = 0;
  // Swept screen rects of live XP popups (DOM above the canvas), so combat
  // floats can steer clear of them too.
  const popupRects = [];
  const levelQueue = [];
  let bannerActive = false;
  let bannerTimer = 0;
  let bannerOut = false;
  let dirty = false;
  let raidXpMul = 1;

  // Region XP multiplier applied while a raid session is live (reset to 1 when
  // the raid finishes so bonus XP and camp XP are never scaled twice).
  function setRaidXpMul(m) {
    raidXpMul = (typeof m === 'number' && isFinite(m) && m > 0) ? m : 1;
  }
  let saveT = 0;
  let session = { active: false, xp: {}, levels: [] };
  // Bumped on every startSession() so deferred (transactional) grant
  // feedback captured at grant time can prove it still belongs to the same
  // session; a retry/reload that opens a new session drops stale callbacks.
  let sessionSeq = 0;

  function init() {
    el.banner = document.getElementById('levelup-banner');
    el.bannerIco = document.getElementById('lu-ico');
    el.bannerTitle = document.getElementById('lu-title');
    el.bannerSub = document.getElementById('lu-sub');
    el.xpLayer = document.getElementById('xp-layer');
  }

  function addXp(id, amount, opts) {
    if (!RS.SKILLS[id] || !(amount > 0) || !isFinite(amount)) return 0;
    let mult = (opts && typeof opts.xpMul === 'number') ? opts.xpMul : raidXpMul;
    if (RS.Collection && RS.Collection.getDiaryPerks) {
      const _dp = RS.Collection.getDiaryPerks();
      if (_dp.xpMul) mult *= (1 + _dp.xpMul);
      if (_dp.gatherXpMul && (id === 'mining' || id === 'woodcutting' || id === 'fishing' || id === 'herblore')) mult *= (1 + _dp.gatherXpMul);
    }
    if (mult !== 1) amount = amount * mult;
    const d = data();
    if (!d) return 0;
    if (!d[id] || typeof d[id] !== 'object') d[id] = { xp: 0 };
    const before = levelFromXp(d[id].xp);
    const prevXp = d[id].xp;
    const maxXp = XP_TABLE[MAX_LEVEL];
    const nxp = Math.min(maxXp, d[id].xp + amount);
    d[id].xp = Math.round(nxp * 10) / 10;
    // Only the real credited delta (after the cap clamp and the 0.1 rounding
    // actually stored) may ever be reported; an already capped grant credits
    // nothing and must not report a phantom amount.
    const credited = Math.round((d[id].xp - prevXp) * 10) / 10;
    const after = levelFromXp(d[id].xp);

    // Session identity captured at grant time: deferred feedback must attribute
    // only to this exact session, never one started after the grant.
    const grantSeq = sessionSeq;
    const grantInSession = session.active;
    const creditSession = function () {
      if (credited > 0 && grantInSession && session.active && sessionSeq === grantSeq) {
        session.xp[id] = (session.xp[id] || 0) + credited;
      }
    };

    // While a turn-in transaction is open, no user-facing feedback (XP
    // popup, level-up banner/audio) and no session accounting may fire until
    // the commit write actually succeeds: the underlying data mutations roll
    // back on abort, so the matching feedback and session credit are deferred
    // via Save.txDefer and dropped with the aborted profile (a failed commit
    // must not leak raid XP into the result summary). Outside a transaction
    // this is the original immediate path, unchanged.
    const tx = !!(RS.Save && RS.Save.txOpen && RS.Save.txOpen());
    const queuePopup = function () {
      if (credited <= 0) return; // capped/no-op grant: no phantom popup
      pending[id] = (pending[id] || 0) + credited;
      if (pendingTimer <= 0) pendingTimer = 0.26;
    };
    if (tx) { RS.Save.txDefer(creditSession); RS.Save.txDefer(queuePopup); }
    else { creditSession(); queuePopup(); }
    dirty = true;
    if (after > before) {
      // Skillcape/milestone data grants run eagerly inside the transaction
      // (rolled back with the profile on abort, persisted in the single
      // commit write); their user feedback is deferred to commit.
      for (let lv = before + 1; lv <= after; lv++) {
        if (RS.Enchanting && RS.Enchanting.onSkillLevelUp) RS.Enchanting.onSkillLevelUp(id, lv);
      }
      const queueBanner = function () {
        for (let lv = before + 1; lv <= after; lv++) {
          const ev = { id: id, level: lv, unlock: unlockForLevel(id, lv), next: nextUnlockFor(id, lv) };
          levelQueue.push(ev);
          if (session.active && sessionSeq === grantSeq) session.levels.push(ev);
        }
      };
      if (tx) RS.Save.txDefer(queueBanner); else queueBanner();
      if (RS.Save && RS.Save.save) { RS.Save.save(); dirty = false; saveT = 0; }
    }
    return after - before;
  }

  function spawnPopup(id, amount, ctx, idx) {
    if (!el.xpLayer) return;
    const def = RS.SKILLS[id];
    const shown = Math.max(1, Math.round(amount));
    const div = document.createElement('div');
    div.className = 'xp-pop';
    div.style.setProperty('--sc', def.color);
    div.innerHTML = '<span class="xp-ico">' + RS.Icons.svg(def.icon) + '</span><span class="xp-txt">+' + fmtXp(shown) + ' ' + def.name + '</span>';
    el.xpLayer.appendChild(div);

    const rect = { el: div };
    placePopup(rect, ctx, idx, collectPopupObstacles(ctx, true));
    popupRects.push(rect);
    // Keep the layer bounded even if the game runs for a long time.
    while (el.xpLayer.children.length > 14) {
      const first = el.xpLayer.firstChild;
      el.xpLayer.removeChild(first);
      for (let i = popupRects.length - 1; i >= 0; i--) {
        if (popupRects[i].el === first) { popupRects.splice(i, 1); break; }
      }
    }
    setTimeout(function () {
      if (div.parentNode) div.parentNode.removeChild(div);
      for (let i = popupRects.length - 1; i >= 0; i--) {
        if (popupRects[i].el === div) { popupRects.splice(i, 1); break; }
      }
    }, 1450);
  }

  function collectPopupObstacles(ctx, force) {
    if (!RS.UI || !RS.UI.collectObstacles) return 0;
    return RS.UI.collectObstacles(ctx.W || window.innerWidth, ctx.H || window.innerHeight, !!ctx.touch, force);
  }

  // Use the HUD's throttled layout cache between grants. Only move
  // obstructed elements so their CSS rise and original expiry keep running.
  function refreshPopups(ctx) {
    if (!popupRects.length) return;
    const n = collectPopupObstacles(ctx, false);
    if (!n) return;
    for (let i = 0; i < popupRects.length; i++) {
      const rect = popupRects[i];
      for (let k = 0; k < n; k++) {
        const o = RS.UI.obstacles[k];
        if (rect.r > o.l && rect.l < o.r && rect.b > o.t && rect.t < o.b) {
          placePopup(rect, ctx, 0, n);
          break;
        }
      }
    }
  }

  function placePopup(rect, ctx, idx, obsN) {
    const div = rect.el;
    const W = (ctx && ctx.W) || window.innerWidth;
    const H = (ctx && ctx.H) || window.innerHeight;

    // Anchor the popup at the player's projected 3D position (head height) so
    // XP floats rise from the hero, not the screen centre. Legacy 2D mode keeps
    // the camera-space projection.
    let ax = W / 2, ay = H / 2 - 46;
    if (ctx && ctx.player) {
      if (RS.Scene3D && RS.Scene3D.ready && RS.Scene3D.playerScreen) {
        const sp = RS.Scene3D.playerScreen(ctx.player);
        if (sp && sp.ok) { ax = sp.x; ay = sp.headY; }
      } else if (ctx.camera) {
        const zoom = ctx.camera.zoom || 1;
        ax = ctx.W / 2 + (ctx.player.x - ctx.camera.x - ctx.camera.shakeX) * zoom;
        ay = ctx.H / 2 + (ctx.player.y - ctx.camera.y - ctx.camera.shakeY) * zoom - 46;
      }
    }

    // Measure the popup so placement clears HUD panels, hitsplat lanes and
    // other XP popups. The CSS rise animation sweeps the popup from
    // translateY(-20%) to translateY(-235%), so collision uses the whole
    // swept vertical span [y - 2.35*ph, y + 0.8*ph] rather than a centre box.
    const pw = div.offsetWidth || 96, ph = div.offsetHeight || 16;
    const halfW = pw / 2 + 2;
    const riseTop = 2.35 * ph;
    const fallBot = 0.8 * ph;
    const insets = (RS.UI && RS.UI.safeInsets) || { t: 0, r: 0, b: 0, l: 0 };
    const obs = (RS.UI && RS.UI.obstacles) || [];
    // Live screen-space combat overlays drawn on the 2D canvas (hitsplats,
    // floating combat text, loot labels). XP popups are DOM elements above the
    // canvas, so they must not land on top of these.
    const ovRects = [];
    if (ctx && ctx.combat && ctx.combat.getSplatRects) {
      const sr = ctx.combat.getSplatRects();
      for (let i = 0; i < sr.length; i++) ovRects.push(sr[i]);
    }
    if (RS.Render && RS.Render.getFloatRects) {
      const fr = RS.Render.getFloatRects();
      for (let i = 0; i < fr.length; i++) ovRects.push(fr[i]);
    }
    if (RS.LootVis && RS.LootVis.getLootLabelRects) {
      const lr = RS.LootVis.getLootLabelRects();
      for (let i = 0; i < lr.length; i++) ovRects.push(lr[i]);
    }
    const popRects = [];
    for (let i = 0; i < el.xpLayer.children.length; i++) {
      const c = el.xpLayer.children[i];
      if (c === div) continue;
      const l = parseFloat(c.style.left), t = parseFloat(c.style.top);
      if (isNaN(l) || isNaN(t)) continue;
      const w = c.offsetWidth || pw, h = c.offsetHeight || ph;
      popRects.push({ l: l - w / 2, r: l + w / 2, t: t - 2.35 * h, b: t + 0.8 * h });
    }
    const minX = insets.l + 8 + halfW;
    const maxX = Math.max(minX, W - insets.r - 8 - halfW);
    const minY = insets.t + 8 + riseTop;
    const maxY = Math.max(minY, H - insets.b - 8 - fallBot);
    const blocked = function (x, y) {
      // Test the same pixel-rounded position published to the DOM and combat.
      x = Math.round(x);
      y = Math.round(y);
      const x0 = x - halfW, x1 = x + halfW;
      const y0 = y - riseTop, y1 = y + fallBot;
      if (x0 < insets.l + 8 || x1 > W - insets.r - 8) return true;
      if (y0 < insets.t + 8 || y1 > H - insets.b - 8) return true;
      for (let k = 0; k < obsN; k++) {
        const o = obs[k];
        if (x1 + 4 > o.l && x0 - 4 < o.r && y1 + 4 > o.t && y0 - 4 < o.b) return true;
      }
      for (let k = 0; k < popRects.length; k++) {
        const o = popRects[k];
        if (x1 > o.l && x0 < o.r && y1 > o.t && y0 < o.b) return true;
      }
      for (let k = 0; k < ovRects.length; k++) {
        const o = ovRects[k];
        if (x1 > o.l - 2 && x0 < o.r + 2 && y1 > o.t - 2 && y0 < o.b + 2) return true;
      }
      return false;
    };

    // Side slots clear the four hitsplat lanes around the hero; extra popups
    // stack along the side rather than into the top HUD band. Candidates are
    // tried near the head first, then fanned outward/upward/downward.
    const stack = idx * (ph + 8);
    const gap = 60;
    const sideL = ax - halfW - gap;
    const sideR = ax + halfW + gap;
    const cands = [
      [sideL, ay - 18 - stack],
      [sideR, ay - 18 - stack],
      [sideL - 28, ay - 18 - stack],
      [sideR + 28, ay - 18 - stack],
      [sideL, ay - 40 - stack],
      [sideR, ay - 40 - stack],
      [sideL, ay + 4 + stack],
      [sideR, ay + 4 + stack],
      [sideL, ay + 26 + stack],
      [sideR, ay + 26 + stack],
      [sideL - 56, ay - 18 - stack],
      [sideR + 56, ay - 18 - stack],
      [sideL, ay - 62 - stack],
      [sideR, ay - 62 - stack],
      [ax, ay + 72 + stack],
      [ax, ay - 104 - stack],
      [sideL, ay + 48 + stack],
      [sideR, ay + 48 + stack],
    ];
    let sx = null, sy = null;
    for (let i = 0; i < cands.length; i++) {
      if (!blocked(cands[i][0], cands[i][1])) { sx = cands[i][0]; sy = cands[i][1]; break; }
    }
    if (sx === null) {
      // Fallback: scan rows around the hero, alternating sides, and check
      // obstacles, overlays and already-placed popups so stacked XP popups
      // never share a slot when the primary candidates are all blocked.
      const stepY = ph + 8;
      const stepX = halfW * 2 + 12;
      const tx = [ax, ax - stepX, ax + stepX, ax - 2 * stepX, ax + 2 * stepX];
      for (let row = 0; row < 10 && sx === null; row++) {
        const offs = row === 0 ? [ay + 4] : [ay + 4 + row * stepY, ay - 18 - row * stepY];
        for (let ri = 0; ri < offs.length && sx === null; ri++) {
          const ty = U.clamp(offs[ri], minY, maxY);
          for (let ti = 0; ti < tx.length; ti++) {
            const xx = U.clamp(tx[ti], minX, maxX);
            if (!blocked(xx, ty)) { sx = xx; sy = ty; break; }
          }
        }
      }
    }
    if (sx === null) {
      sx = U.clamp(ax, minX, maxX);
      sy = U.clamp(ay + 4 + stack, minY, maxY);
      // Nudge out of any obstacle vertically, like hitsplats.
      for (let pass = 0; pass < 8; pass++) {
        let moved = false;
        const total = obsN + ovRects.length + popRects.length;
        for (let passObs = 0; passObs < total; passObs++) {
          let o;
          if (passObs < obsN) o = obs[passObs];
          else if (passObs < obsN + ovRects.length) o = ovRects[passObs - obsN];
          else o = popRects[passObs - obsN - ovRects.length];
          const x0 = sx - halfW, x1 = sx + halfW;
          const y0 = sy - riseTop, y1 = sy + fallBot;
          if (x1 > o.l - 2 && x0 < o.r + 2 && y1 > o.t - 2 && y0 < o.b + 2) {
            const below = o.b + riseTop, above = o.t - fallBot;
            const canBelow = below >= minY && below <= maxY;
            const canAbove = above >= minY && above <= maxY;
            let ny = sy;
            if (canBelow && (!canAbove || Math.abs(sy - below) <= Math.abs(sy - above))) ny = below;
            else if (canAbove) ny = above;
            if (ny !== sy) { sy = ny; moved = true; }
          }
        }
        if (!moved) break;
      }
    }
    sx = U.clamp(sx, minX, maxX);
    sy = U.clamp(sy, minY, maxY);

    sx = Math.round(sx);
    sy = Math.round(sy);
    div.style.left = sx + 'px';
    div.style.top = sy + 'px';
    rect.l = sx - halfW - 4;
    rect.t = sy - riseTop - 4;
    rect.r = sx + halfW + 4;
    rect.b = sy + fallBot + 4;
  }

  function flushPending(ctx) {
    let idx = 0;
    const canShow = !!(ctx && ctx.canPopup && el.xpLayer && RS.Icons);
    const thresholds = { hitpoints: 14, defence: 12, agility: 18 };
    for (let i = 0; i < ORDER.length; i++) {
      const id = ORDER[i];
      const amt = pending[id];
      // Slow-trickle skills (agility, hitpoints, defence) batch so popups stay readable.
      const threshold = thresholds[id] || 1;
      if (!amt || amt < threshold) continue;
      if (canShow && idx < 3) spawnPopup(id, amt, ctx, idx++);
      pending[id] = 0;
    }
  }

  function hideBanner() {
    if (!el.banner) return;
    el.banner.classList.add('hidden');
    el.banner.classList.remove('out');
    bannerActive = false;
    bannerOut = false;
    if (RS.UI && RS.UI.layoutNotices) RS.UI.layoutNotices();
  }

  function extractingNow() {
    return !!(RS.UI && RS.UI.isExtractChanneling && RS.UI.isExtractChanneling());
  }

  function showNextBanner(ctx) {
    if (!el.banner || !levelQueue.length) return;
    if (extractingNow()) return; // deferred until the extraction channel ends
    // Sequential HUD notifications: hold the level-up until any discovery /
    // region / world-event banner has finished its beat.
    if (RS.UI && RS.UI.noticeFree && !RS.UI.noticeFree('levelup')) return;
    const ev = levelQueue.shift();
    const def = RS.SKILLS[ev.id];
    bannerActive = true;
    bannerTimer = 2.0;
    bannerOut = false;
    el.banner.style.setProperty('--sc', def.color);
    el.bannerIco.innerHTML = RS.Icons.svg(def.icon);
    el.bannerTitle.innerHTML = def.name + ' <em>Level ' + ev.level + '</em>';
    let sub = '';
    if (ev.unlock) sub = ev.unlock.name + ' — ' + ev.unlock.text;
    else if (ev.next) sub = 'Next unlock: ' + ev.next.name + ' at Lv ' + ev.next.level + ' — ' + ev.next.text;
    else sub = 'Skill mastered';
    el.bannerSub.textContent = sub;
    el.banner.classList.remove('hidden', 'out');
    if (RS.UI && RS.UI.layoutNotices) RS.UI.layoutNotices();
    // Restart the entrance animation.
    void el.banner.offsetWidth;
    el.banner.classList.remove('out');
    if (RS.Juice && RS.Juice.onLevelUp) RS.Juice.onLevelUp(ev, def, el);
    else if (RS.Audio && RS.Audio.levelUp) RS.Audio.levelUp();
    if (ctx && ctx.inRaid && ctx.player && ctx.player.alive) {
      if (RS.Render && RS.Render.spawnLevelUpBurst) RS.Render.spawnLevelUpBurst(ctx.player.x, ctx.player.y);
      if (ctx.camera) ctx.camera.addShake(0.22);
    }
  }

  function update(dt, ctx) {
    ctx = ctx || {};
    refreshPopups(ctx);
    if (pendingTimer > 0) {
      pendingTimer -= dt;
      if (pendingTimer <= 0) flushPending(ctx);
    }
    if (bannerActive && extractingNow()) {
      // Hold the level-up banner (hidden via body.extract-channeling) until extraction ends.
    } else if (bannerActive) {
      bannerTimer -= dt;
      if (bannerTimer <= 0.34 && !bannerOut && el.banner) {
        bannerOut = true;
        el.banner.classList.add('out');
      }
      if (bannerTimer <= 0) hideBanner();
    }
    if (!bannerActive && levelQueue.length) showNextBanner(ctx);
    if (dirty) {
      saveT += dt;
      if (saveT >= 1.5) {
        if (RS.Save && RS.Save.save) RS.Save.save();
        dirty = false;
        saveT = 0;
      }
    }
  }

  // ------------------------------------------------------------ raid session summary
  function startSession() {
    session = { active: true, xp: {}, levels: [] };
    sessionSeq++;
    for (let i = 0; i < ORDER.length; i++) { pending[ORDER[i]] = 0; }
    pendingTimer = 0;
    levelQueue.length = 0;
    if (el.banner) hideBanner();
    bannerActive = false;
    bannerOut = false;
  }

  function endSession() {
    session.active = false;
    for (let i = 0; i < ORDER.length; i++) pending[ORDER[i]] = 0;
    pendingTimer = 0;
    // The result card already reports skill level-ups; clear any queued banner
    // so it never overlaps the outcome screen.
    levelQueue.length = 0;
    hideBanner();
    bannerOut = false;
  }

  function sessionSummary() {
    const rows = [];
    let totalXp = 0;
    const leveled = {};
    for (let i = 0; i < session.levels.length; i++) leveled[session.levels[i].id] = true;
    for (let i = 0; i < ORDER.length; i++) {
      const id = ORDER[i];
      const gained = session.xp[id] || 0;
      if (gained < 1) continue;
      const def = RS.SKILLS[id];
      const lv = levelOf(id);
      rows.push({
        id: id, name: def.name, icon: def.icon, color: def.color,
        xp: Math.round(gained), level: lv, leveled: !!leveled[id],
      });
      totalXp += Math.round(gained);
    }
    return { rows: rows, totalXp: totalXp, levels: session.levels.slice() };
  }

  RS.Skills = {
    init,
    update,
    addXp,
    startSession,
    endSession,
    sessionSummary,
    setRaidXpMul,
    level: levelOf,
    xp: xpOf,
    info,
    list,
    totalLevel,
    fmtXp,
    xpForLevel: function (level) { return XP_TABLE[U.clamp(Math.floor(level), 1, MAX_LEVEL)]; },
    magicStats,
    magicManaBonus,
    magicRegenMul,
    magicSpreadMul,
    magicDamageMul,
    attackStats,
    strengthStats,
    defenceStats,
    hitpointsStats,
    meleeStats,
    rangedStats,
    scavengeSpeedMul,
    rarityWeightMul,
    harvestSpeedMul,
    harvestYieldBonus,
    gatherStats,
    gatherSpeedMul,
    gatherYieldBonus,
    slayerStats,
    agilityStats,
    enduranceStats,
    abilityUnlocked,
    getPopupRects: function () { return popupRects; },
    MAX_LEVEL,
    TUNING,
  };
})();

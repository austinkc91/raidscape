// Raidscape — data-driven dark-fantasy item definitions, rarity tiers, affixes and crisp SVG icons.
(function () {
  const RS = window.RS = window.RS || {};

  // ---------------------------------------------------------------- rarity
  RS.RARITY = {
    common:    { name: 'Common',    color: '#9fb0c2', soft: 'rgba(159,176,194,.15)' },
    uncommon:  { name: 'Magic',     color: '#5fe0a0', soft: 'rgba(95,224,160,.15)' },
    rare:      { name: 'Rare',      color: '#4da3ff', soft: 'rgba(77,163,255,.16)' },
    epic:      { name: 'Epic',      color: '#c07bff', soft: 'rgba(192,123,255,.16)' },
    legendary: { name: 'Legendary', color: '#ffb347', soft: 'rgba(255,179,71,.17)' },
  };
  RS.RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

  // ---------------------------------------------------------------- gear tiers
  // OSRS-style metal grades, magic robes and ranged leather. Each tier carries
  // the skill level that unlocks its pieces, a rarity band for loot rolls and
  // a value multiplier for the bank economy.
  RS.TIERS = {
    bronze:     { id: 'bronze',     name: 'Bronze',     family: 'metal',   order: 1, req: 1,  rarity: 'common',    color: '#b8773f', valueMul: 1 },
    iron:       { id: 'iron',       name: 'Iron',       family: 'metal',   order: 2, req: 3,  rarity: 'common',    color: '#9fb0c2', valueMul: 2.2 },
    steel:      { id: 'steel',      name: 'Steel',      family: 'metal',   order: 3, req: 6,  rarity: 'uncommon',  color: '#b8c4d4', valueMul: 4.2 },
    mithril:    { id: 'mithril',    name: 'Mithril',    family: 'metal',   order: 4, req: 12, rarity: 'rare',      color: '#6f9bd1', valueMul: 7.5 },
    adamant:    { id: 'adamant',    name: 'Adamant',    family: 'metal',   order: 5, req: 18, rarity: 'rare',      color: '#5fc47a', valueMul: 12 },
    rune:       { id: 'rune',       name: 'Rune',       family: 'metal',   order: 6, req: 28, rarity: 'epic',      color: '#4da3ff', valueMul: 20 },
    dragon:     { id: 'dragon',     name: 'Dragon',     family: 'metal',   order: 7, req: 40, rarity: 'legendary', color: '#ff5a3c', valueMul: 36 },
    mystic:     { id: 'mystic',     name: 'Mystic',     family: 'robe',    order: 1, req: 1,  rarity: 'common',    color: '#8f7dff', valueMul: 1 },
    arcane:     { id: 'arcane',     name: 'Arcane',     family: 'robe',    order: 2, req: 7,  rarity: 'uncommon',  color: '#6fa3ff', valueMul: 2.2 },
    lunar:      { id: 'lunar',      name: 'Lunar',      family: 'robe',    order: 3, req: 18, rarity: 'rare',      color: '#b8c4ff', valueMul: 4.2 },
    astral:     { id: 'astral',     name: 'Astral',     family: 'robe',    order: 4, req: 28, rarity: 'epic',      color: '#e0c4ff', valueMul: 7.5 },
    void:       { id: 'void',       name: 'Void',       family: 'robe',    order: 5, req: 42, rarity: 'legendary', color: '#c07bff', valueMul: 12 },
    leather:    { id: 'leather',    name: 'Leather',    family: 'leather', order: 1, req: 1,  rarity: 'common',    color: '#b98a5a', valueMul: 1 },
    studded:    { id: 'studded',    name: 'Studded',    family: 'leather', order: 2, req: 7,  rarity: 'uncommon',  color: '#9ab86a', valueMul: 2.2 },
    dragonhide: { id: 'dragonhide', name: 'Dragonhide', family: 'leather', order: 3, req: 18, rarity: 'rare',      color: '#c85a6a', valueMul: 4.2 },
    ranger:     { id: 'ranger',     name: 'Ranger',     family: 'leather', order: 4, req: 28, rarity: 'epic',      color: '#4fc49a', valueMul: 7.5 },
    elite:      { id: 'elite',      name: 'Elite',      family: 'leather', order: 5, req: 42, rarity: 'legendary', color: '#ffb347', valueMul: 12 },
  };
  RS.TIER_FAMILY = {
    metal:   { label: 'Metal',   skill: 'defence', skillLabel: 'Defence', blurb: 'Smithed plate graded bronze through dragon.' },
    robe:    { label: 'Robe',    skill: 'magic',   skillLabel: 'Magic',   blurb: 'Woven spell-robes graded mystic through void.' },
    leather: { label: 'Leather', skill: 'ranged',  skillLabel: 'Ranged',  blurb: 'Cured hides and bows graded leather through elite.' },
  };

  // Named gear sets. Each piece declares `setId`; the Equipment module sums
  // the active bonuses for the number of matching pieces worn.
  RS.SETS = {
    emberforge: {
      id: 'emberforge', name: 'Emberforge', short: 'Emberforge', color: '#ff8a4c', tier: 'adamant',
      desc: 'Smithed plate quenched in Emberdeep magma, made for raiders who hold the line.',
      bonuses: [
        { pieces: 2, label: '+8% melee damage', mods: { meleeDamageMul: 0.08 } },
        { pieces: 3, label: '+25 hitpoints', mods: { bonusHp: 25 } },
        { pieces: 4, label: '+8% damage resistance', mods: { dr: 0.08 } },
        { pieces: 5, label: 'Emberforge Forged — +12% melee damage, +6% critical chance, +8% swing speed', mods: { meleeDamageMul: 0.12, critChance: 0.06, meleeSpeedMul: 0.08 } },
      ],
    },
    astral_concord: {
      id: 'astral_concord', name: 'Astral Concord', short: 'Astral Concord', color: '#c07bff', tier: 'astral',
      desc: 'Star-stitched robes that channel raw aether through every cast.',
      bonuses: [
        { pieces: 2, label: '+12 mana pool', mods: { manaBonus: 12 } },
        { pieces: 3, label: '+12% magic damage', mods: { magicDamageMul: 0.12 } },
        { pieces: 4, label: '+2 mana regen, +10 mana pool', mods: { manaRegenBonus: 2, manaBonus: 10 } },
        { pieces: 5, label: 'Astral Harmony — +18% magic damage, +5% critical chance, +5 mana pool', mods: { magicDamageMul: 0.18, critChance: 0.05, manaBonus: 5 } },
      ],
    },
    silverwood_ranger: {
      id: 'silverwood_ranger', name: 'Silverwood Ranger', short: 'Silverwood', color: '#4fc49a', tier: 'ranger',
      desc: 'Fey-tanned hide cut from silverwood groves, quick and quiet in the deep.',
      bonuses: [
        { pieces: 2, label: '+10% ranged damage', mods: { rangedDamageMul: 0.10 } },
        { pieces: 3, label: '+4% ranged accuracy', mods: { rangedAccuracy: 0.04 } },
        { pieces: 4, label: '+15% ranged damage, +12 hitpoints', mods: { rangedDamageMul: 0.15, bonusHp: 12 } },
        { pieces: 5, label: 'Silverwood Volley — +25% ranged damage, +8% critical chance, +15% critical damage', mods: { rangedDamageMul: 0.25, critChance: 0.08, critMult: 0.15 } },
      ],
    },
    wyrmward: {
      id: 'wyrmward', name: 'Wyrmward', short: 'Wyrmward', color: '#ff5a3c', tier: 'dragon',
      desc: 'Dragonscale plate and warded steel, the last bulwark of the fallen citadel.',
      bonuses: [
        { pieces: 2, label: '+30 hitpoints', mods: { bonusHp: 30 } },
        { pieces: 3, label: '+6% damage resistance', mods: { dr: 0.06 } },
        { pieces: 4, label: '+30 hitpoints, +5% damage resistance', mods: { bonusHp: 30, dr: 0.05 } },
        { pieces: 5, label: 'Wyrmward Oath — +5 prayer, +15% melee damage, +8% critical chance, +10% damage resistance', mods: { prayerBonus: 5, meleeDamageMul: 0.15, critChance: 0.08, dr: 0.10 } },
      ],
    },
  };

  // ---------------------------------------------------------------- spells
  RS.SPELLS = {
    firebolt:       { name: 'Firebolt',        color: '#ffb056' },
    frostshard:     { name: 'Frost Shard',     color: '#8fe4ff' },
    arcanemissile:  { name: 'Arcane Missile',  color: '#c9a4ff' },
    chainlightning: { name: 'Chain Lightning', color: '#ffe66a' },
    firestorm:      { name: 'Firestorm',       color: '#ff7a3c' },
    voidlance:      { name: 'Void Lance',      color: '#b07bff' },
    frostbolt:      { name: 'Glacial Bolt',    color: '#9ae8ff' },
    cinderburst:    { name: 'Cinder Burst',    color: '#ff9a4d' },
    thunderbolt:    { name: 'Thunder Orb',     color: '#ffe27a' },
    tempestbolt:    { name: 'Tempest Bolt',    color: '#8fdcff' },
    arrow:          { name: 'Ashwood Arrow',   color: '#e8d2a0' },
    moonarrow:      { name: 'Moonlit Arrow',   color: '#cfe9ff' },
    stormarrow:     { name: 'Storm Arrow',     color: '#a6e6ff' },
  };

  // ---------------------------------------------------------------- icons
  // Home-grown AAA painted icon atlas (generated by tools/blender/rs_icon_art.py):
  // 16 x 8 cells of 128 px, each a detailed hand-painted emblem on the 24x24 design grid.
  // Icons render as a crisp SVG crop of the atlas cell; names map to [col, row].
  const ICON_ATLAS = 'assets/models/icons/icon_atlas.png';
  const ICON_CELL = 128;
  const ICON_COLS = 16;
  const ICON_ROWS = 8;
  const ICONS = {
    scrap_metal: [0, 0], wiring: [1, 0], ore: [2, 0], circuit: [3, 0], coolant: [4, 0], rare_core: [5, 0], void_core: [6, 0], biogel: [7, 0],
    logs: [8, 0], herb: [9, 0], fish: [10, 0], ether: [11, 0], alloy_plate: [12, 0], soul_gem: [13, 0], rune_fire: [14, 0], rune_frost: [15, 0],
    rune_storm: [0, 1], rune_void: [1, 1], bandage: [2, 1], medkit: [3, 1], stim: [4, 1], mana_potion: [5, 1], greater_mana: [6, 1], wand: [7, 1],
    orb: [8, 1], staff: [9, 1], tome: [10, 1], staff_inferno: [11, 1], staff_void: [12, 1], wand_glacial: [13, 1], sword: [14, 1], scimitar: [15, 1],
    axe: [0, 2], mace: [1, 2], shortbow: [2, 2], longbow: [3, 2], stormbow: [4, 2], vest: [5, 2], rig: [6, 2], plates: [7, 2],
    exo: [8, 2], titan: [9, 2], helm: [10, 2], hood: [11, 2], robe: [12, 2], cape: [13, 2], amulet: [14, 2], ring: [15, 2],
    legs: [0, 3], gloves: [1, 3], boots: [2, 3], arrow: [3, 3], coin: [4, 3], weight: [5, 3], pack: [6, 3], search: [7, 3],
    close: [8, 3], trash: [9, 3], drop: [10, 3], plus: [11, 3], minus: [12, 3], heal: [13, 3], check: [14, 3], arrowR: [15, 3],
    home: [0, 4], crate: [1, 4], locker: [2, 4], wreckIco: [3, 4], pile: [4, 4], lock: [5, 4], barrel: [6, 4], woodcrate: [7, 4],
    key: [8, 4], flame: [9, 4], journal: [10, 4], shield: [11, 4], bolt: [12, 4], mana: [13, 4], ability_blink: [14, 4], ability_frost_nova: [15, 4],
    ability_meteor: [0, 5], ability_chain_lightning: [1, 5], skill_magic: [2, 5], skill_melee: [3, 5], skill_ranged: [4, 5], skill_scavenging: [5, 5], skill_salvaging: [6, 5], skill_runecrafting: [7, 5],
    skill_endurance: [8, 5], skill_attack: [9, 5], skill_strength: [10, 5], skill_defence: [11, 5], skill_hitpoints: [12, 5], skill_crafting: [13, 5], skill_smithing: [14, 5], skill_agility: [15, 5],
    prayer: [0, 6], disc_biome: [1, 6], disc_landmark: [2, 6], disc_village: [3, 6], disc_lair: [4, 6], disc_cave: [5, 6], disc_extraction: [6, 6], disc_spawn: [7, 6],
    disc_hot: [8, 6], disc_map: [9, 6], scroll: [10, 6], contract_boss: [11, 6], contract_harvest: [12, 6], contract_camp: [13, 6], contract_unlock: [14, 6], contract_dungeon: [15, 6],
    skill_slayer: [11, 6],
  };
  RS.ICON_BODIES = ICONS;

  RS.Icons = {
    atlas: ICON_ATLAS,
    cell: ICON_CELL,
    cells: ICONS,
    cols: ICON_COLS,
    rows: ICON_ROWS,
    img: null,
    svg: function (name, cls) {
      const cell = ICONS[name] || ICONS.crate;
      const x = cell[0] * ICON_CELL, y = cell[1] * ICON_CELL;
      return '<svg class="ico-svg' + (cls ? ' ' + cls : '') + '" viewBox="' + x + ' ' + y + ' ' + ICON_CELL + ' ' + ICON_CELL + '" aria-hidden="true"><image href="' + ICON_ATLAS + '" x="0" y="0" width="' + (ICON_COLS * ICON_CELL) + '" height="' + (ICON_ROWS * ICON_CELL) + '" preserveAspectRatio="none"/></svg>';
    },
    has: function (name) { return !!ICONS[name]; },
    ready: function () { const im = RS.Icons.img; return !!(im && im.complete && im.naturalWidth > 0); },
  };

  // Warm the atlas immediately so icons paint without a flash when a screen opens
  // and so canvas overlays (minimap discovery medallions) can draw its cells.
  if (typeof Image !== 'undefined') {
    const warmIconAtlas = new Image();
    warmIconAtlas.src = ICON_ATLAS;
    RS.Icons.img = warmIconAtlas;
  }

  // ---------------------------------------------------------------- affixes
  // Rolled prefixes that enchant looted weapons and armour. Variants are
  // generated below as distinct item ids (`base~affix`) so stash, loadout,
  // crafting and save code can treat them like any other item.
  RS.AFFIXES = {
    weapon: [
      { id: 'blazing', name: 'Blazing', short: 'Blazing', desc: 'Veins of dragonfire strengthen its strikes', mods: { damage: 0.15 } },
      { id: 'swift',   name: 'Swift',   short: 'Swift',   desc: 'Lighter bindings quicken each cast',          mods: { fireRate: 0.12, manaCost: -0.1 } },
      { id: 'prism',   name: 'Prismatic', short: 'Prism', desc: 'A deeper well of mana hums within',          mods: { manaPool: 8, manaRegen: 0.12 } },
      { id: 'piercing', name: 'Piercing', short: 'Pierce', desc: 'Its bolts slip through ward and bone',       mods: { pierce: 1 } },
      { id: 'focused', name: 'Focused', short: 'Focused', desc: 'Tightened focus sharpens every aim',         mods: { spread: -0.25 } },
      { id: 'keen',    name: 'Keen',    short: 'Keen',    desc: 'A razor edge finds the weak point in any foe', mods: { critChance: 0.04, critMult: 0.10 } },
      { id: 'resonant', name: 'Resonant', short: 'Resonant', desc: 'Echoing sigils stretch its mana and steady its bite', mods: { manaCost: -0.15, manaRegen: 0.10, critChance: 0.02 } },
    ],
    armor: [
      { id: 'warded', name: 'Warded', short: 'Warded', desc: 'Ward sigils turn aside hostile magic', mods: { dr: 0.04 } },
      { id: 'vital',  name: 'Vital',  short: 'Vital',  desc: 'Lifespring runes fortify the wearer',   mods: { bonusHp: 18 } },
      { id: 'arcane', name: 'Arcane', short: 'Arcane', desc: 'Aether-charged lining deepens mana',     mods: { manaBonus: 15 } },
      { id: 'focused', name: 'Focused', short: 'Focused', desc: 'A clear head steadies every blow and bolt', mods: { meleeAccuracy: 0.01, magicAccuracy: 0.01, rangedAccuracy: 0.01 } },
      { id: 'ferocious', name: 'Ferocious', short: 'Ferocious', desc: 'Battle-fury sharpens the wearer\'s melee', mods: { meleeDamageMul: 0.04, critChance: 0.01 } },
      { id: 'sage',   name: 'Sage',   short: 'Sage',   desc: 'Runic ink widens the wearer\'s spellcraft', mods: { magicDamageMul: 0.05, manaRegenBonus: 0.5 } },
      { id: 'stalwart', name: 'Stalwart', short: 'Stalwart', desc: 'Reinforced lining hardens the wearer', mods: { bonusHp: 10, dr: 0.02 } },
      { id: 'fortunate', name: 'Fortunate', short: 'Lucky', desc: 'Charms catch the eye of fate in battle', mods: { critChance: 0.03, prayerBonus: 1 } },
      { id: 'marksman', name: 'Marksman', short: 'Marksman', desc: 'Balanced grip steadies ranged fire', mods: { rangedDamageMul: 0.05, rangedAccuracy: 0.01 } },
    ],
  };

  // ---------------------------------------------------------------- items
  // cat: material | consumable | weapon | armor
  // Weapons carry their combat stats directly (combat reads player.weapon.def).
  // kind: magic (spell casting) | melee (blade swing) | ranged (bow shot).
  const ITEMS = RS.ITEMS = {
    // ---- materials
    coins: {
      id: 'coins', name: 'Coins', cat: 'material', rarity: 'common',
      value: 1, weight: 0.01, maxStack: 9999, icon: 'coin',
      desc: 'Stamped gold pieces carried by monsters and sealed in chests. Spend them at the camp bank to fund your next raid.',
    },
    key: {
      id: 'key', name: 'Iron Key', cat: 'material', rarity: 'uncommon',
      value: 90, weight: 0.25, maxStack: 5, icon: 'key',
      desc: 'A warded iron key stamped with old sigils. Opens locked chests and vaults; consumed when turned, and lost if you fall in the raid.',
    },
    spire_raid_key: {
      id: 'spire_raid_key', name: 'Spire Raid Key', cat: 'material', rarity: 'epic',
      value: 650, weight: 0.3, maxStack: 3, icon: 'key', raidKey: true,
      desc: 'A violet-etched sigil key dropped by deep dungeon bosses or forged at Camp. Unlocks the Dread Spire Raid to challenge Malakor, Dread Archon.',
    },
    forge_raid_key: {
      id: 'forge_raid_key', name: 'Abyssal Forge Key', cat: 'material', rarity: 'epic',
      value: 680, weight: 0.3, maxStack: 3, icon: 'key', raidKey: true,
      desc: 'A heat-scarred obsidian key dropped by deep dungeon bosses or forged at Camp. Unlocks the Obsidian Forge Raid to face Vulkath, Obsidian Behemoth.',
    },
    abyssal_seal_key: {
      id: 'abyssal_seal_key', name: 'Abyssal Raid Seal', cat: 'material', rarity: 'epic',
      value: 720, weight: 0.3, maxStack: 3, icon: 'key', raidKey: true,
      desc: 'A sovereign burial seal dropped by deep dungeon bosses or forged at Camp. Unlocks Sovereign\'s Vault Raid to challenge Xal\'theris, Abyssal Sovereign.',
    },
    clue_easy: {
      id: 'clue_easy', name: 'Clue Scroll (Easy)', cat: 'material', rarity: 'uncommon',
      value: 140, weight: 0.1, maxStack: 5, icon: 'scroll', clueTier: 'easy',
      desc: 'A weathered parchment riddle pointing to buried treasure across the isle. Activate it from Camp or follow the golden X in a raid.',
    },
    clue_medium: {
      id: 'clue_medium', name: 'Clue Scroll (Medium)', cat: 'material', rarity: 'rare',
      value: 320, weight: 0.1, maxStack: 5, icon: 'scroll', clueTier: 'medium',
      desc: 'A sealed cartographer\'s trail leading to a 2-step treasure dig. Complete the trail for a Medium Reward Casket.',
    },
    clue_hard: {
      id: 'clue_hard', name: 'Clue Scroll (Hard)', cat: 'material', rarity: 'epic',
      value: 680, weight: 0.1, maxStack: 5, icon: 'scroll', clueTier: 'hard',
      desc: 'A crimson-waxed treasure trail spanning dangerous biomes. Complete all 3 digs for a Hard Reward Casket.',
    },
    clue_elite: {
      id: 'clue_elite', name: 'Clue Scroll (Elite)', cat: 'material', rarity: 'legendary',
      value: 1400, weight: 0.1, maxStack: 5, icon: 'scroll', clueTier: 'elite',
      desc: 'A gilded royal cipher dropped by bosses and raid guardians. Follow its 3 perilous digs for a chance at Third-Age relics.',
    },
    casket_easy: {
      id: 'casket_easy', name: 'Reward Casket (Easy)', cat: 'material', rarity: 'uncommon',
      value: 450, weight: 1.0, maxStack: 10, icon: 'crate', casketTier: 'easy',
      desc: 'A brass-clasped treasure chest unearthed from an Easy Clue Scroll. Open it in Camp (Log → Clues) for coins, supplies and rare uniques.',
    },
    casket_medium: {
      id: 'casket_medium', name: 'Reward Casket (Medium)', cat: 'material', rarity: 'rare',
      value: 1100, weight: 1.2, maxStack: 10, icon: 'crate', casketTier: 'medium',
      desc: 'An ironbound treasure casket from a Medium Clue Scroll. May contain Ranger Boots and high-tier supplies.',
    },
    casket_hard: {
      id: 'casket_hard', name: 'Reward Casket (Hard)', cat: 'material', rarity: 'epic',
      value: 2400, weight: 1.4, maxStack: 10, icon: 'crate', casketTier: 'hard',
      desc: 'A gilded coffer won from a Hard Clue Scroll. Open in Camp for rich gold piles, endgame gear and Gilded uniques.',
    },
    casket_elite: {
      id: 'casket_elite', name: 'Reward Casket (Elite)', cat: 'material', rarity: 'legendary',
      value: 4800, weight: 1.6, maxStack: 10, icon: 'crate', casketTier: 'elite',
      desc: 'A radiant royal casket from an Elite Clue Scroll. Open in Camp for huge coin hoards and a shot at Third-Age relics.',
    },
    scrap_metal: {
      id: 'scrap_metal', name: 'Iron Bar', cat: 'material', rarity: 'common',
      value: 14, weight: 2.0, maxStack: 20,
      desc: 'A smithed iron bar pulled from ruins and fallen armour. The bread and butter of the crypt.',
    },
    wiring: {
      id: 'wiring', name: 'Silver Thread', cat: 'material', rarity: 'common',
      value: 22, weight: 0.8, maxStack: 20,
      desc: 'Fine silver thread stripped from dead constructs and old shrines. Light, common and always worth carrying.',
    },
    ore: {
      id: 'ore', name: 'Rune Ore', cat: 'material', rarity: 'uncommon',
      value: 38, weight: 2.5, maxStack: 20,
      desc: 'Raw ore veined with faintly glowing crystal. Heavy, but prized by smiths and runewrights.',
    },
    mithril_ore: {
      id: 'mithril_ore', name: 'Mithril Ore', cat: 'material', rarity: 'uncommon', icon: 'ore',
      value: 85, weight: 2.6, maxStack: 20,
      desc: 'Gleaming blue-silver ore chipped from Mid Woods veins. Smelts into Mithril Bars at Home Base.',
    },
    runite_ore: {
      id: 'runite_ore', name: 'Runite Ore', cat: 'material', rarity: 'rare', icon: 'ore',
      value: 190, weight: 2.8, maxStack: 20,
      desc: 'Dense cyan-veined ore prized across the realm. Found only in hot-zone veins and smelted into Runite Bars.',
    },
    mithril_bar: {
      id: 'mithril_bar', name: 'Mithril Bar', cat: 'material', rarity: 'uncommon', icon: 'alloy_plate',
      value: 145, weight: 1.4, maxStack: 20,
      desc: 'Refined mithril ingot forged from Mithril Ore and timber. Used for high-tier tools and arms.',
    },
    runite_bar: {
      id: 'runite_bar', name: 'Runite Bar', cat: 'material', rarity: 'rare', icon: 'alloy_plate',
      value: 310, weight: 1.5, maxStack: 20,
      desc: 'Masterwork runite ingot. The pinnacle metal for Rune tools, weapons and heavy armour.',
    },
    circuit: {
      id: 'circuit', name: 'Glyph Tablet', cat: 'material', rarity: 'uncommon',
      value: 60, weight: 0.6, maxStack: 20,
      desc: 'A stone tablet carved with a complete ward glyph. Small, precious and sought by every runewright.',
    },
    coolant: {
      id: 'coolant', name: 'Frost Crystal', cat: 'material', rarity: 'rare',
      value: 130, weight: 1.2, maxStack: 10,
      desc: 'A shard of ever-cold crystal from the deep crypts. Its chill powers frost magic and protective wards.',
    },
    rare_core: {
      id: 'rare_core', name: 'Arcane Core', cat: 'material', rarity: 'epic',
      value: 340, weight: 0.7, maxStack: 5,
      desc: 'The pulsing heart of a stone golem. Shielded by old sigils and worth a small fortune.',
    },
    void_core: {
      id: 'void_core', name: 'Void Heart', cat: 'material', rarity: 'legendary',
      value: 950, weight: 0.5, maxStack: 3,
      desc: 'A relic of the old necromancers that still hums with void energy. One alone pays for a full loadout.',
    },
    voidlance_focus: {
      id: 'voidlance_focus', name: 'Voidlance Focus', cat: 'material', rarity: 'legendary',
      value: 620, weight: 0.4, maxStack: 3,
      desc: 'A resonance lattice tuned to voidlance frequencies. Required to re-forge a Voidlance Staff beyond Mk I.',
    },
    wildy_emblem: {
      id: 'wildy_emblem', name: 'Mysterious Emblem', cat: 'valuable', rarity: 'epic',
      value: 1800, weight: 0.4, maxStack: 5, icon: 'relic',
      desc: 'A dark blood-etched medallion prized in the Wilderness. Drops from PK raiders and ruined coffers.',
    },
    revenant_ether: {
      id: 'revenant_ether', name: 'Revenant Ether', cat: 'material', rarity: 'epic',
      value: 950, weight: 0.2, maxStack: 20, icon: 'essence',
      desc: 'Volatile spectral essence harvested deep in the Wilderness (Lvl 20+).',
    },
    abyssal_relic: {
      id: 'abyssal_relic', name: 'Ancient Wilderness Relic', cat: 'valuable', rarity: 'legendary',
      value: 6500, weight: 0.8, maxStack: 2, icon: 'relic',
      desc: 'Ultra-rare artifact found only in the deepest reaches of the Wilderness (Lvl 30–50).',
    },
    biogel: {
      id: 'biogel', name: 'Healing Sap', cat: 'material', rarity: 'common',
      value: 18, weight: 0.5, maxStack: 20,
      desc: 'Luminous sap drawn from enchanted roots. The base for poultices, salves and tonics.',
    },
    logs: {
      id: 'logs', name: 'Pine Logs', cat: 'material', rarity: 'common',
      value: 14, weight: 1.8, maxStack: 20,
      desc: 'Split from the old pines of Oldwood. Seasoned firewood for cooking, smelting and fletching.',
    },
    willow_logs: {
      id: 'willow_logs', name: 'Willow Logs', cat: 'material', rarity: 'uncommon', icon: 'logs',
      value: 42, weight: 1.8, maxStack: 20,
      desc: 'Supple willow timber felled in Mid Woods. Burns hot for cooking sharks and smelting runite.',
    },
    yew_logs: {
      id: 'yew_logs', name: 'Yew Logs', cat: 'material', rarity: 'rare', icon: 'logs',
      value: 110, weight: 2.0, maxStack: 20,
      desc: 'Dense heartwood from ancient hot-zone yews. Sought by bowyers and master rod-makers.',
    },
    herb: {
      id: 'herb', name: 'Swamp Herb', cat: 'material', rarity: 'uncommon',
      value: 28, weight: 0.4, maxStack: 20,
      desc: 'Bitter bogwort picked from the Mirebog mud. A keen ingredient for poultices and stamina draughts.',
    },
    ranarr_herb: {
      id: 'ranarr_herb', name: 'Ranarr Weed', cat: 'material', rarity: 'uncommon', icon: 'herb',
      value: 75, weight: 0.4, maxStack: 20,
      desc: 'Fragrant Mid Woods herb prized by apothecaries. Brewed into Prayer Potions at Home Base.',
    },
    torstol_herb: {
      id: 'torstol_herb', name: 'Torstol Herb', cat: 'material', rarity: 'rare', icon: 'herb',
      value: 175, weight: 0.4, maxStack: 20,
      desc: 'Rare crimson-veined herb from hot zones. Key ingredient for Super Restore Elixirs.',
    },
    ether: {
      id: 'ether', name: 'Runic Essence', cat: 'material', rarity: 'common',
      value: 26, weight: 0.6, maxStack: 20,
      desc: 'Distilled lunar essence condensed from silver thread and iron bars. Fuels every rune and ward recipe.',
    },
    alloy_plate: {
      id: 'alloy_plate', name: 'Runesteel Plate', cat: 'material', rarity: 'uncommon',
      value: 70, weight: 1.4, maxStack: 20,
      desc: 'Smelted rune ore pressed into a plate and etched with ward sigils. The backbone of armour and weapon crafting.',
    },
    soul_gem: {
      id: 'soul_gem', name: 'Soul Gem', cat: 'material', rarity: 'epic',
      value: 320, weight: 0.4, maxStack: 5,
      desc: 'A trapped ember-soul crystal found in the Ember Foundry and the drowned crypts. Prized by runewrights and worth a fortune in the bank.',
    },
    mount_reins_horse: {
      id: 'mount_reins_horse', name: 'Borderland Reins', cat: 'material', rarity: 'uncommon', icon: 'key',
      value: 140, weight: 0.8, maxStack: 3,
      desc: 'Leather cavalry reins. Bring to Camp Stables to unlock the Borderland Horse mount.',
    },
    mount_whistle_wolf: {
      id: 'mount_whistle_wolf', name: 'Dire Wolf Whistle', cat: 'material', rarity: 'rare', icon: 'key',
      value: 260, weight: 0.4, maxStack: 3,
      desc: 'Bone hound-call carved by frontier trackers. Claim at Camp Stables to unlock the Timber Dire Wolf mount.',
    },
    mount_chitin_spider: {
      id: 'mount_chitin_spider', name: 'Broodmother Harness', cat: 'material', rarity: 'epic', icon: 'key',
      value: 420, weight: 1.0, maxStack: 3,
      desc: 'Silk-bound chitin saddle. Claim at Camp Stables to unlock the Broodmother Spider mount.',
    },
    mount_horn_elk: {
      id: 'mount_horn_elk', name: 'Highland Warhorn', cat: 'material', rarity: 'legendary', icon: 'key',
      value: 680, weight: 1.0, maxStack: 3,
      desc: 'Gilded stag warhorn dropped by mighty bosses. Claim at Camp Stables to unlock the Warhorn Highland Elk mount.',
    },

    // ---- consumables (healing and mana)
    bandage: {
      id: 'bandage', name: 'Herbal Poultice', cat: 'consumable', rarity: 'common',
      value: 30, weight: 0.4, maxStack: 5, heal: 25,
      desc: 'Crushed herbs bound in linen. Restores 25 hitpoints.',
    },
    medkit: {
      id: 'medkit', name: 'Spirit Salve', cat: 'consumable', rarity: 'uncommon',
      value: 80, weight: 1.0, maxStack: 3, heal: 55,
      desc: 'A warded salve kit. Restores 55 hitpoints.',
    },
    stim: {
      id: 'stim', name: 'Arcane Tonic', cat: 'consumable', rarity: 'rare',
      value: 160, weight: 0.6, maxStack: 2, heal: 95,
      desc: 'A fast-acting elixir that mends body and spirit. Restores 95 hitpoints in an instant.',
    },
    mana_potion: {
      id: 'mana_potion', name: 'Magic Potion', cat: 'consumable', rarity: 'common',
      value: 40, weight: 0.4, maxStack: 5, restoreMana: 45,
      desc: 'A silver-hued elixir drawn from moonlit springs. Restores 45 mana.',
    },
    greater_mana: {
      id: 'greater_mana', name: 'Grand Magic Potion', cat: 'consumable', rarity: 'uncommon',
      value: 120, weight: 0.6, maxStack: 3, restoreMana: 110,
      desc: 'Concentrated aether in a stoppered vial. Restores 110 mana.',
    },
    fish: {
      id: 'fish', name: 'Raw Silverwater Trout', cat: 'consumable', rarity: 'common', icon: 'fish',
      value: 45, weight: 0.5, maxStack: 5, heal: 18,
      desc: 'A fresh catch from the Silverwater lake. Restores 18 hitpoints raw, or cook at Home Base for 40 HP.',
    },
    raw_salmon: {
      id: 'raw_salmon', name: 'Raw Salmon', cat: 'consumable', rarity: 'uncommon', icon: 'fish',
      value: 65, weight: 0.6, maxStack: 5, heal: 24,
      desc: 'Plump Mid Woods salmon. Restores 24 hitpoints raw, or cook over timber at Home Base for 70 HP.',
    },
    raw_shark: {
      id: 'raw_shark', name: 'Raw Shark', cat: 'consumable', rarity: 'rare', icon: 'fish',
      value: 145, weight: 0.8, maxStack: 5, heal: 34,
      desc: 'A prized hot-zone catch. Cook at Home Base into a hearty 115 HP raid ration.',
    },
    cooked_trout: {
      id: 'cooked_trout', name: 'Cooked Trout', cat: 'consumable', rarity: 'common', icon: 'fish',
      value: 70, weight: 0.5, maxStack: 5, heal: 40,
      desc: 'Fire-roasted Silverwater trout. Restores 40 hitpoints.',
    },
    cooked_salmon: {
      id: 'cooked_salmon', name: 'Cooked Salmon', cat: 'consumable', rarity: 'uncommon', icon: 'fish',
      value: 120, weight: 0.6, maxStack: 5, heal: 70,
      desc: 'Smoked salmon fillet. Restores 70 hitpoints in a single bite.',
    },
    cooked_shark: {
      id: 'cooked_shark', name: 'Cooked Shark', cat: 'consumable', rarity: 'rare', icon: 'fish',
      value: 230, weight: 0.8, maxStack: 4, heal: 115,
      desc: 'Seared abyssal shark steak — classic high-tier raid food. Restores 115 hitpoints.',
    },
    stamina_potion: {
      id: 'stamina_potion', name: 'Stamina Draught', cat: 'consumable', rarity: 'uncommon', icon: 'stim',
      value: 95, weight: 0.4, maxStack: 4, heal: 35, restoreStamina: 100,
      desc: 'Herbal runner tonic brewed from Swamp Herb. Restores 35 hitpoints and refills stamina.',
    },
    prayer_potion: {
      id: 'prayer_potion', name: 'Prayer Potion', cat: 'consumable', rarity: 'uncommon', icon: 'mana_potion',
      value: 130, weight: 0.4, maxStack: 4, restoreMana: 75, restorePrayer: 55,
      desc: 'Brewed from Ranarr Weed and Runic Essence. Restores 75 mana and 55 prayer.',
    },
    super_restore: {
      id: 'super_restore', name: 'Super Restore Elixir', cat: 'consumable', rarity: 'rare', icon: 'greater_mana',
      value: 260, weight: 0.5, maxStack: 3, heal: 110, restoreMana: 90, restorePrayer: 70,
      desc: 'Masterwork Torstol elixir. Restores 110 hitpoints, 90 mana and 70 prayer at once.',
    },
    veil_draught: {
      id: 'veil_draught', name: 'Verdant Veil Draught', cat: 'consumable', rarity: 'rare', icon: 'stim',
      value: 150, weight: 0.4, maxStack: 3, restoreStamina: 65, restorePrayer: 14,
      desc: 'Sunlit draught distilled beneath The Verdant Crown. Restores 65 stamina and 14 prayer — no hitpoints, no lasting boon.',
    },
    tele_haven: {
      id: 'tele_haven', name: 'Haven Teleport Tab', cat: 'consumable', rarity: 'uncommon', icon: 'scroll',
      value: 145, weight: 0.2, maxStack: 5, teleport: 'tele_haven',
      desc: 'Carved clay tablet of old Haven make, but its last spell anchors to home: break it to return to the safe start of your current region.',
    },
    tele_shrine: {
      id: 'tele_shrine', name: 'Waystone Rune', cat: 'consumable', rarity: 'uncommon', icon: 'rune_storm',
      value: 165, weight: 0.2, maxStack: 5, teleport: 'tele_shrine',
      desc: 'Charged teleport rune attuned to the Waystones of your current region — it flings you to the farthest one you have unlocked.',
    },
    tele_gate: {
      id: 'tele_gate', name: 'Gate Teleport Tab', cat: 'consumable', rarity: 'rare', icon: 'rune_void',
      value: 340, weight: 0.2, maxStack: 3, teleport: 'tele_gate',
      desc: 'Rare runic tablet that warps you close to the nearest open extraction gate.',
    },

    // ---- gathering tools (tiered gear; best usable tool in stash/pack applies automatically)
    bronze_pickaxe: {
      id: 'bronze_pickaxe', name: 'Bronze Pickaxe', cat: 'tool', toolKind: 'pickaxe', toolTier: 1,
      gatherSpeedMul: 0.90, yieldBonus: 0, req: { mining: 1 }, icon: 'skill_salvaging',
      rarity: 'common', value: 45, weight: 1.4, maxStack: 1,
      desc: 'Tier 1 mining tool. Mines Rune Ore veins 10% faster.',
    },
    iron_pickaxe: {
      id: 'iron_pickaxe', name: 'Iron Pickaxe', cat: 'tool', toolKind: 'pickaxe', toolTier: 2,
      gatherSpeedMul: 0.78, yieldBonus: 0, req: { mining: 10 }, icon: 'skill_salvaging',
      rarity: 'uncommon', value: 160, weight: 1.5, maxStack: 1,
      desc: 'Tier 2 mining tool (Mining Lv 10). Unlocks Mithril Ore veins and mines 22% faster.',
    },
    mithril_pickaxe: {
      id: 'mithril_pickaxe', name: 'Mithril Pickaxe', cat: 'tool', toolKind: 'pickaxe', toolTier: 3,
      gatherSpeedMul: 0.66, yieldBonus: 1, req: { mining: 25 }, icon: 'skill_salvaging',
      rarity: 'rare', value: 420, weight: 1.4, maxStack: 1,
      desc: 'Tier 3 mining tool (Mining Lv 25). Unlocks Runite Ore veins, mines 34% faster and adds +1 ore.',
    },
    rune_pickaxe: {
      id: 'rune_pickaxe', name: 'Rune Pickaxe', cat: 'tool', toolKind: 'pickaxe', toolTier: 4,
      gatherSpeedMul: 0.54, yieldBonus: 1, req: { mining: 40 }, icon: 'skill_salvaging',
      rarity: 'epic', value: 980, weight: 1.5, maxStack: 1,
      desc: 'Tier 4 masterwork pickaxe (Mining Lv 40). Mines 46% faster and adds +1 ore.',
    },
    bronze_hatchet: {
      id: 'bronze_hatchet', name: 'Bronze Hatchet', cat: 'tool', toolKind: 'axe', toolTier: 1,
      gatherSpeedMul: 0.90, yieldBonus: 0, req: { woodcutting: 1 }, icon: 'axe',
      rarity: 'common', value: 45, weight: 1.3, maxStack: 1,
      desc: 'Tier 1 woodcutting tool. Chops Oldwood Pines 10% faster.',
    },
    iron_hatchet: {
      id: 'iron_hatchet', name: 'Iron Hatchet', cat: 'tool', toolKind: 'axe', toolTier: 2,
      gatherSpeedMul: 0.78, yieldBonus: 0, req: { woodcutting: 10 }, icon: 'axe',
      rarity: 'uncommon', value: 160, weight: 1.4, maxStack: 1,
      desc: 'Tier 2 woodcutting tool (Woodcutting Lv 10). Unlocks Willow trees and chops 22% faster.',
    },
    mithril_hatchet: {
      id: 'mithril_hatchet', name: 'Mithril Hatchet', cat: 'tool', toolKind: 'axe', toolTier: 3,
      gatherSpeedMul: 0.66, yieldBonus: 1, req: { woodcutting: 25 }, icon: 'axe',
      rarity: 'rare', value: 420, weight: 1.3, maxStack: 1,
      desc: 'Tier 3 woodcutting tool (Woodcutting Lv 25). Unlocks Yew trees, chops 34% faster and adds +1 log.',
    },
    rune_hatchet: {
      id: 'rune_hatchet', name: 'Rune Hatchet', cat: 'tool', toolKind: 'axe', toolTier: 4,
      gatherSpeedMul: 0.54, yieldBonus: 1, req: { woodcutting: 40 }, icon: 'axe',
      rarity: 'epic', value: 980, weight: 1.4, maxStack: 1,
      desc: 'Tier 4 masterwork hatchet (Woodcutting Lv 40). Chops 46% faster and adds +1 log.',
    },
    wooden_rod: {
      id: 'wooden_rod', name: 'Wooden Fishing Rod', cat: 'tool', toolKind: 'rod', toolTier: 1,
      gatherSpeedMul: 0.90, yieldBonus: 0, req: { fishing: 1 }, icon: 'fish',
      rarity: 'common', value: 40, weight: 0.8, maxStack: 1,
      desc: 'Tier 1 fishing rod. Catches Silverwater Trout 10% faster.',
    },
    fly_rod: {
      id: 'fly_rod', name: 'Fly Fishing Rod', cat: 'tool', toolKind: 'rod', toolTier: 2,
      gatherSpeedMul: 0.78, yieldBonus: 0, req: { fishing: 10 }, icon: 'fish',
      rarity: 'uncommon', value: 150, weight: 0.8, maxStack: 1,
      desc: 'Tier 2 fishing rod (Fishing Lv 10). Unlocks Deepwater Salmon spots and fishes 22% faster.',
    },
    harpoon_rod: {
      id: 'harpoon_rod', name: 'Mithril Harpoon', cat: 'tool', toolKind: 'rod', toolTier: 3,
      gatherSpeedMul: 0.66, yieldBonus: 1, req: { fishing: 25 }, icon: 'fish',
      rarity: 'rare', value: 410, weight: 1.1, maxStack: 1,
      desc: 'Tier 3 harpoon (Fishing Lv 25). Unlocks Abyssal Shark shoals, fishes 34% faster and adds +1 catch.',
    },
    rune_harpoon: {
      id: 'rune_harpoon', name: 'Rune Harpoon', cat: 'tool', toolKind: 'rod', toolTier: 4,
      gatherSpeedMul: 0.54, yieldBonus: 1, req: { fishing: 40 }, icon: 'fish',
      rarity: 'epic', value: 960, weight: 1.2, maxStack: 1,
      desc: 'Tier 4 masterwork harpoon (Fishing Lv 40). Fishes 46% faster and adds +1 catch.',
    },
    bronze_secateurs: {
      id: 'bronze_secateurs', name: 'Bronze Secateurs', cat: 'tool', toolKind: 'secateurs', toolTier: 1,
      gatherSpeedMul: 0.90, yieldBonus: 0, req: { herblore: 1 }, icon: 'herb',
      rarity: 'common', value: 40, weight: 0.5, maxStack: 1,
      desc: 'Tier 1 herb shears. Picks Mirebog herbs 10% faster.',
    },
    iron_secateurs: {
      id: 'iron_secateurs', name: 'Iron Secateurs', cat: 'tool', toolKind: 'secateurs', toolTier: 2,
      gatherSpeedMul: 0.78, yieldBonus: 0, req: { herblore: 10 }, icon: 'herb',
      rarity: 'uncommon', value: 155, weight: 0.5, maxStack: 1,
      desc: 'Tier 2 herb shears (Herblore Lv 10). Unlocks Ranarr Weed patches and gathers 22% faster.',
    },
    magic_secateurs: {
      id: 'magic_secateurs', name: 'Magic Secateurs', cat: 'tool', toolKind: 'secateurs', toolTier: 3,
      gatherSpeedMul: 0.64, yieldBonus: 1, req: { herblore: 25 }, icon: 'herb',
      rarity: 'rare', value: 430, weight: 0.5, maxStack: 1,
      desc: 'Tier 3 enchanted shears (Herblore Lv 25). Unlocks Torstol Blooms, gathers 36% faster and adds +1 herb.',
    },
    rune_fire: {
      id: 'rune_fire', name: 'Fire Rune', cat: 'consumable', rarity: 'common',
      value: 30, weight: 0.3, maxStack: 10, restoreMana: 25,
      desc: 'A warm stone etched with flame glyphs. Restores 25 mana and feeds fire-craft recipes.',
    },
    rune_frost: {
      id: 'rune_frost', name: 'Frost Rune', cat: 'consumable', rarity: 'common',
      value: 30, weight: 0.3, maxStack: 10, restoreMana: 25,
      desc: 'A cold stone etched with frost glyphs. Restores 25 mana and feeds frost-craft recipes.',
    },
    rune_storm: {
      id: 'rune_storm', name: 'Storm Rune', cat: 'consumable', rarity: 'uncommon',
      value: 70, weight: 0.4, maxStack: 10, restoreMana: 40,
      desc: 'A crackling stone etched with storm glyphs. Restores 40 mana and anchors storm-craft recipes.',
    },
    rune_void: {
      id: 'rune_void', name: 'Void Rune', cat: 'consumable', rarity: 'rare',
      value: 160, weight: 0.4, maxStack: 5, restoreMana: 60,
      desc: 'A dark stone that drinks the light. Restores 60 mana and unlocks void-craft recipes.',
    },
    rune_nature: {
      id: 'rune_nature', name: 'Nature Rune', cat: 'consumable', rarity: 'uncommon',
      value: 95, weight: 0.2, maxStack: 25, icon: 'rune_nature',
      desc: 'An emerald rune etched with a living tree sigil. Fuels the High Alchemy spell (Magic Lv 15) to transmute items into gold coins.',
    },

    // ---- magic weapons: wands, orbs, staves and tomes
    wand: {
      id: 'wand', name: 'Ember Wand', short: 'WAND', cat: 'weapon', kind: 'magic', rarity: 'common',
      value: 120, weight: 1.6, maxStack: 1, icon: 'wand', spell: 'firebolt',
      damage: 14, fireRate: 7.5, manaCost: 2.4, manaPool: 30, manaRegen: 9,
      spread: 0.035, moveSpread: 0.02, speed: 1300, range: 780,
      kick: 0.7, boltR: 3.2, glow: '#ffb056', noise: 380, knock: 60,
      desc: 'A palm-sized wand that flings quick firebolts. Light, cheap to lose and forgiving for new casters.',
    },
    orb: {
      id: 'orb', name: 'Frost Orb', short: 'ORB', cat: 'weapon', kind: 'magic', rarity: 'uncommon',
      value: 340, weight: 2.4, maxStack: 1, icon: 'orb', spell: 'frostshard',
      damage: 10, fireRate: 13, manaCost: 1.2, manaPool: 36, manaRegen: 9,
      spread: 0.055, moveSpread: 0.03, speed: 1250, range: 720,
      kick: 0.5, boltR: 2.6, glow: '#8fe4ff', noise: 400, knock: 35,
      desc: 'A spinning orb of chill that sprays rapid frost shards. Shreds skeletons and wraiths at close range.',
    },
    staff: {
      id: 'staff', name: 'Arcanist Staff', short: 'STAFF', cat: 'weapon', kind: 'magic', rarity: 'uncommon',
      value: 520, weight: 3.2, maxStack: 1, icon: 'staff', spell: 'arcanemissile',
      damage: 17, fireRate: 8.5, manaCost: 3.0, manaPool: 48, manaRegen: 10,
      spread: 0.03, moveSpread: 0.022, speed: 1450, range: 1000,
      kick: 1.0, boltR: 3.4, glow: '#c9a4ff', noise: 430, knock: 75,
      desc: 'The dependable all-rounder. A well-balanced staff that launches steady arcane missiles at any range.',
    },
    // Veiltrail: a wayfarer's utility re-cut of the Arcanist frame. Same
    // staff model, icon, spell, cast rate and mana economy, but 3 less raw
    // damage per missile — traded for +2% movement and +0.6 mana regen.
    veiltrail_staff: {
      id: 'veiltrail_staff', name: 'Veiltrail Staff', short: 'VEILTRAIL', cat: 'weapon', kind: 'magic', rarity: 'rare',
      value: 374, weight: 3.2, maxStack: 1, icon: 'staff', spell: 'arcanemissile',
      damage: 14, fireRate: 8.5, manaCost: 3.0, manaPool: 48, manaRegen: 10,
      spread: 0.03, moveSpread: 0.022, speed: 1450, range: 1000,
      kick: 1.0, boltR: 3.4, glow: '#c9a4ff', noise: 430, knock: 75,
      moveSpeedMul: 0.02, manaRegenBonus: 0.6,
      desc: 'A wayfarer\'s Arcanist frame re-cut for the trail: each missile lands 3 points weaker, but the veil at your heels quickens your stride (+2% movement) and steadies your focus (+0.6 mana regen).',
    },
    tome: {
      id: 'tome', name: 'Storm Grimoire', short: 'TOME', cat: 'weapon', kind: 'magic', rarity: 'rare',
      value: 880, weight: 3.4, maxStack: 1, icon: 'tome', spell: 'chainlightning',
      damage: 46, fireRate: 3.2, manaCost: 6, manaPool: 40, manaRegen: 7,
      spread: 0.012, moveSpread: 0.03, speed: 2000, range: 1400,
      kick: 1.8, boltR: 3.8, glow: '#ffe66a', noise: 520, knock: 130, pierce: 1,
      desc: 'A lightning-charged grimoire. Two bolts drop a wraith; bolts skewer one target on their way through.',
    },
    staff_inferno: {
      id: 'staff_inferno', name: 'Inferno Staff', short: 'INFERNO', cat: 'weapon', kind: 'magic', rarity: 'epic',
      value: 1450, weight: 5.2, maxStack: 1, icon: 'staff_inferno', spell: 'firestorm',
      damage: 15, fireRate: 11, manaCost: 1.4, manaPool: 60, manaRegen: 10,
      spread: 0.055, moveSpread: 0.035, speed: 1400, range: 1000,
      kick: 0.8, boltR: 3.8, glow: '#ff7a3c', noise: 460, knock: 60,
      desc: 'A roaring furnace-staff that hurls fireballs in rapid salvos. Sweep through entire patrols before the mana runs dry.',
    },
    staff_void: {
      id: 'staff_void', name: 'Voidlance Staff', short: 'VOIDLANCE', cat: 'weapon', kind: 'magic', rarity: 'legendary',
      value: 3200, weight: 4.4, maxStack: 1, icon: 'staff_void', spell: 'voidlance',
      damage: 110, fireRate: 1.5, manaCost: 12, manaPool: 48, manaRegen: 7,
      spread: 0.008, moveSpread: 0.025, speed: 2400, range: 1600,
      kick: 2.4, boltR: 5, glow: '#b07bff', noise: 560, knock: 210, pierce: 2,
      desc: 'A relic staff of the old necromancers. Void lances punch straight through ward, stone and flesh.',
    },
    gilded_scimitar: {
      id: 'gilded_scimitar', name: 'Gilded Scimitar', short: 'GILDED SCIM', cat: 'weapon', kind: 'melee', rarity: 'epic',
      value: 3400, weight: 3.1, maxStack: 1, icon: 'scimitar', unique: true, reqs: { attack: 24 },
      damage: 58, fireRate: 2.5, reach: 102, arc: 1.38, swingTime: 0.20,
      kick: 1.5, glow: '#ffdf6b', noise: 180, knock: 175, cleave: 4,
      critChance: 0.05, meleeDamageMul: 0.06,
      desc: 'A gleaming Treasure Trail scimitar plated in royal gold. Swift, deadly and prized by collectors.',
    },
    third_age_staff: {
      id: 'third_age_staff', name: '3rd Age Staff', short: '3RD AGE', cat: 'weapon', kind: 'magic', rarity: 'legendary',
      value: 7400, weight: 3.6, maxStack: 1, icon: 'staff_void', spell: 'voidlance', unique: true, reqs: { magic: 32 },
      damage: 128, fireRate: 1.85, manaCost: 10, manaPool: 64, manaRegen: 10,
      spread: 0.006, moveSpread: 0.018, speed: 2500, range: 1700,
      kick: 2.1, boltR: 5.2, glow: '#e8f6ff', noise: 520, knock: 220, pierce: 3,
      magicDamageMul: 0.10, critChance: 0.06,
      desc: 'An impossibly rare white-gold staff from the Third Age, unearthed only from Elite Clue Caskets.',
    },

    // ---- craftable magic implements
    wand_glacial: {
      id: 'wand_glacial', name: 'Glacial Wand', short: 'GLACIAL', cat: 'weapon', kind: 'magic', rarity: 'uncommon',
      value: 460, weight: 2.2, maxStack: 1, icon: 'wand_glacial', spell: 'frostbolt',
      damage: 23, fireRate: 5.6, manaCost: 3.0, manaPool: 45, manaRegen: 9,
      spread: 0.016, moveSpread: 0.024, speed: 1800, range: 1150,
      kick: 1.1, boltR: 3.4, glow: '#9ae8ff', noise: 420, knock: 90,
      desc: 'A frost-bound wand. Glacial bolts hit harder and travel truer than a basic Ember Wand.',
    },
    tome_ruin: {
      id: 'tome_ruin', name: 'Cinder Tome', short: 'CINDER', cat: 'weapon', kind: 'magic', rarity: 'rare',
      value: 920, weight: 3.8, maxStack: 1, icon: 'tome', spell: 'cinderburst',
      damage: 9, bolts: 5, fireRate: 4.2, manaCost: 6, manaPool: 48, manaRegen: 9,
      spread: 0.17, moveSpread: 0.05, speed: 1150, range: 520,
      kick: 1.4, boltR: 3.2, glow: '#ff9a4d', noise: 500, knock: 55,
      desc: 'A scorched tome whose pages fan into five cinders at a punishing rate — clear a crypt chamber without pause.',
    },
    orb_thunder: {
      id: 'orb_thunder', name: 'Thunder Orb', short: 'THUNDER', cat: 'weapon', kind: 'magic', rarity: 'epic',
      value: 1500, weight: 3.4, maxStack: 1, icon: 'orb', spell: 'thunderbolt',
      damage: 64, fireRate: 2.0, manaCost: 8, manaPool: 45, manaRegen: 9,
      spread: 0.006, moveSpread: 0.032, speed: 2300, range: 1550,
      kick: 2.1, boltR: 4, glow: '#ffe27a', noise: 540, knock: 170, pierce: 1,
      desc: 'A storm-charged orb. Heavy thunderbolts pierce one target and hit like falling masonry.',
    },
    staff_tempest: {
      id: 'staff_tempest', name: 'Tempest Staff', short: 'TEMPEST', cat: 'weapon', kind: 'magic', rarity: 'epic',
      value: 2400, weight: 4.6, maxStack: 1, icon: 'staff', spell: 'tempestbolt',
      damage: 24, fireRate: 7.6, manaCost: 2.2, manaPool: 60, manaRegen: 10,
      spread: 0.032, moveSpread: 0.028, speed: 1800, range: 1200,
      kick: 0.9, boltR: 3.6, glow: '#8fdcff', noise: 480, knock: 95, pierce: 1,
      desc: 'A storm-forged staff. Twin aether coils drive tempest bolts through one target each.',
    },

    // ---- melee weapons: blades, axes and maces
    sword: {
      id: 'sword', name: 'Iron Sword', short: 'SWORD', cat: 'weapon', kind: 'melee', rarity: 'common',
      value: 140, weight: 2.4, maxStack: 1, icon: 'sword',
      damage: 24, fireRate: 2.4, reach: 92, arc: 0.75,
      manaPool: 40, manaRegen: 9,
      kick: 0.5, glow: '#e6dfd2', noise: 200, knock: 70,
      desc: 'A plain but honest blade. Fast swings and no mana cost — ideal when your pool runs dry.',
    },
    scimitar: {
      id: 'scimitar', name: 'Rune Scimitar', short: 'SCIMITAR', cat: 'weapon', kind: 'melee', rarity: 'uncommon',
      value: 240, weight: 2.2, maxStack: 1, icon: 'scimitar',
      damage: 28, fireRate: 2.6, reach: 96, arc: 0.9,
      manaPool: 40, manaRegen: 9,
      kick: 0.6, glow: '#a8c8ff', noise: 220, knock: 80,
      desc: 'A curved rune-etched blade with a wicked bite. Quick, accurate swings that keep foes at range.',
    },
    axe: {
      id: 'axe', name: 'War Axe', short: 'AXE', cat: 'weapon', kind: 'melee', rarity: 'uncommon',
      value: 420, weight: 3.4, maxStack: 1, icon: 'axe',
      damage: 34, fireRate: 1.8, reach: 100, arc: 0.85,
      manaPool: 40, manaRegen: 9,
      kick: 0.8, glow: '#ff9a5c', noise: 220, knock: 110,
      desc: 'A heavy war axe that cleaves through bone and stone. Slower swings, crushing damage.',
    },
    mace: {
      id: 'mace', name: 'Runed Mace', short: 'MACE', cat: 'weapon', kind: 'melee', rarity: 'rare',
      value: 860, weight: 4.0, maxStack: 1, icon: 'mace',
      damage: 46, fireRate: 1.5, reach: 108, arc: 0.7,
      manaPool: 42, manaRegen: 9.5,
      kick: 1.2, glow: '#ffc37e', noise: 240, knock: 170,
      desc: 'A rune-etched mace. Every swing hammers one foe backward and shatters golem plating.',
    },

    // ---- boss & endgame raid unique weapons
    warlord_cleaver: {
      id: 'warlord_cleaver', name: "Warlord's Cleaver", short: 'CLEAVER', cat: 'weapon', kind: 'melee', rarity: 'epic',
      value: 1950, weight: 4.2, maxStack: 1, icon: 'axe', reqs: { attack: 20 }, bossUnique: 'goblin_warlord',
      damage: 58, fireRate: 1.9, reach: 112, arc: 1.0,
      manaPool: 44, manaRegen: 9.5,
      kick: 1.2, glow: '#ff8a4c', noise: 260, knock: 165,
      desc: 'Torn from the Goblin Warlord. A notched war-cleaver with wide, crushing arcs.',
    },
    matriarch_fang: {
      id: 'matriarch_fang', name: "Matriarch's Fangblade", short: 'FANGBLADE', cat: 'weapon', kind: 'melee', rarity: 'epic',
      value: 2050, weight: 2.3, maxStack: 1, icon: 'scimitar', reqs: { attack: 22 }, bossUnique: 'wolf_matriarch',
      damage: 46, fireRate: 3.1, reach: 102, arc: 0.95,
      manaPool: 44, manaRegen: 10,
      kick: 0.7, glow: '#9cc7ff', noise: 210, knock: 95,
      desc: 'A frost-veined curved blade carved from the Wolf Matriarch\'s alpha fang. Blisteringly fast strikes.',
    },
    archon_staff: {
      id: 'archon_staff', name: "Archon's Voidstaff", short: 'ARCHON', cat: 'weapon', kind: 'magic', rarity: 'legendary',
      value: 4400, weight: 4.2, maxStack: 1, icon: 'staff_void', spell: 'voidlance', reqs: { magic: 35 }, bossUnique: 'dread_archon',
      damage: 132, fireRate: 1.85, manaCost: 11, manaPool: 58, manaRegen: 9,
      spread: 0.006, moveSpread: 0.02, speed: 2550, range: 1700,
      kick: 2.2, boltR: 5.4, glow: '#ff4fd8', noise: 560, knock: 220, pierce: 3,
      desc: 'Claimed from Malakor, Dread Archon. Piercing void lances tear through three foes in a line.',
    },
    obsidian_greatsword: {
      id: 'obsidian_greatsword', name: 'Obsidian Greatsword', short: 'OBSIDIAN', cat: 'weapon', kind: 'melee', rarity: 'legendary',
      value: 4600, weight: 5.2, maxStack: 1, icon: 'sword', reqs: { attack: 35 }, bossUnique: 'obsidian_behemoth',
      damage: 96, fireRate: 1.75, reach: 124, arc: 1.15,
      manaPool: 48, manaRegen: 10,
      kick: 1.6, glow: '#ff7b3b', noise: 300, knock: 230,
      desc: 'Tempered in the Obsidian Forge and pried from Vulkath\'s grip. Shatters entire packs in a single arc.',
    },
    sovereign_blade: {
      id: 'sovereign_blade', name: "Sovereign's Fang", short: 'SOVEREIGN', cat: 'weapon', kind: 'melee', rarity: 'legendary',
      value: 4800, weight: 2.8, maxStack: 1, icon: 'scimitar', reqs: { attack: 38 }, bossUnique: 'abyssal_sovereign',
      damage: 74, fireRate: 3.1, reach: 112, arc: 1.05,
      manaPool: 50, manaRegen: 10.5,
      kick: 1.0, glow: '#6dffb3', noise: 240, knock: 140,
      desc: 'Xal\'theris\'s abyssal sabre. Whispers with necrotic speed, shredding armour on every slash.',
    },

    // ---- ranged weapons: bows
    shortbow: {
      id: 'shortbow', name: 'Ashwood Bow', short: 'ASHBOW', cat: 'weapon', kind: 'ranged', rarity: 'uncommon',
      value: 380, weight: 2.2, maxStack: 1, icon: 'shortbow', spell: 'arrow',
      damage: 16, fireRate: 4.5, manaCost: 1.2, manaPool: 36, manaRegen: 9,
      spread: 0.045, moveSpread: 0.03, speed: 1500, range: 900,
      kick: 0.7, boltR: 2.6, glow: '#e8d2a0', noise: 240, knock: 60,
      desc: 'A quick ashwood bow loosing mana-bound arrows. Steady, cheap and surprisingly nimble.',
    },
    longbow: {
      id: 'longbow', name: 'Moonlit Longbow', short: 'LONGBOW', cat: 'weapon', kind: 'ranged', rarity: 'rare',
      value: 900, weight: 3.6, maxStack: 1, icon: 'longbow', spell: 'moonarrow',
      damage: 38, fireRate: 2.4, manaCost: 2.8, manaPool: 36, manaRegen: 8,
      spread: 0.014, moveSpread: 0.026, speed: 1900, range: 1300,
      kick: 1.6, boltR: 3.2, glow: '#cfe9ff', noise: 260, knock: 130, pierce: 1,
      desc: 'A silver-wood longbow. Moonlit arrows fly far and pierce one target on their way through.',
    },
    stormbow: {
      id: 'stormbow', name: 'Stormcaller Bow', short: 'STORMBOW', cat: 'weapon', kind: 'ranged', rarity: 'epic',
      value: 1600, weight: 4.0, maxStack: 1, icon: 'stormbow', spell: 'stormarrow',
      damage: 26, fireRate: 3.6, manaCost: 2.2, manaPool: 42, manaRegen: 9,
      spread: 0.024, moveSpread: 0.028, speed: 1700, range: 1200,
      kick: 1.1, boltR: 3.4, glow: '#a6e6ff', noise: 300, knock: 100, pierce: 1,
      desc: 'A bow strung with living lightning. Storm arrows crackle through a target and keep flying.',
    },

    // ---- Mk II upgrades (bench only)
    wand_mk2: {
      id: 'wand_mk2', name: 'Ember Wand Mk II', short: 'WAND II', cat: 'weapon', kind: 'magic', rarity: 'uncommon',
      value: 260, weight: 1.7, maxStack: 1, icon: 'wand', spell: 'firebolt', mk: 2,
      damage: 20, fireRate: 8.6, manaCost: 2.2, manaPool: 36, manaRegen: 10.5,
      spread: 0.026, moveSpread: 0.016, speed: 1420, range: 880,
      kick: 0.65, boltR: 3.4, glow: '#ffc36e', noise: 360, knock: 80,
      desc: 'A match-bound Ember Wand with a deeper ember reservoir. Hits like a staff and still fits in a side pouch.',
    },
    orb_mk2: {
      id: 'orb_mk2', name: 'Frost Orb Mk II', short: 'ORB II', cat: 'weapon', kind: 'magic', rarity: 'rare',
      value: 620, weight: 2.5, maxStack: 1, icon: 'orb', spell: 'frostshard', mk: 2,
      damage: 12.5, fireRate: 14, manaCost: 1.15, manaPool: 42, manaRegen: 10,
      spread: 0.044, moveSpread: 0.026, speed: 1320, range: 800,
      kick: 0.45, boltR: 2.8, glow: '#a2ecff', noise: 380, knock: 45,
      desc: 'A tuned Frost Orb with a crystalline lens. Tighter shard streams and a longer reach.',
    },
    staff_mk2: {
      id: 'staff_mk2', name: 'Arcanist Staff Mk II', short: 'STAFF II', cat: 'weapon', kind: 'magic', rarity: 'rare',
      value: 880, weight: 3.3, maxStack: 1, icon: 'staff', spell: 'arcanemissile', mk: 2,
      damage: 22, fireRate: 9.2, manaCost: 2.8, manaPool: 55, manaRegen: 11,
      spread: 0.024, moveSpread: 0.02, speed: 1520, range: 1100,
      kick: 0.9, boltR: 3.6, glow: '#d3b5ff', noise: 420, knock: 95,
      desc: 'A blueprinted staff with an etched focus ring. The dependable all-rounder, upgraded.',
    },
    sword_mk2: {
      id: 'sword_mk2', name: 'Iron Sword Mk II', short: 'SWORD II', cat: 'weapon', kind: 'melee', rarity: 'uncommon',
      value: 300, weight: 2.5, maxStack: 1, icon: 'sword', mk: 2,
      damage: 32, fireRate: 2.7, reach: 96, arc: 0.8,
      manaPool: 42, manaRegen: 9.5,
      kick: 0.6, glow: '#f3ead8', noise: 210, knock: 100,
      desc: 'A whetted Iron Sword with a rune-etched fuller. Quicker swings and a sharper bite.',
    },
    tome_mk2: {
      id: 'tome_mk2', name: 'Storm Grimoire Mk II', short: 'TOME II', cat: 'weapon', kind: 'magic', rarity: 'epic',
      value: 1600, weight: 3.5, maxStack: 1, icon: 'tome', spell: 'chainlightning', mk: 2,
      damage: 58, fireRate: 3.6, manaCost: 6, manaPool: 48, manaRegen: 8,
      spread: 0.009, moveSpread: 0.028, speed: 2150, range: 1500,
      kick: 1.7, boltR: 4, glow: '#fff08a', noise: 500, knock: 160, pierce: 1,
      desc: 'An overcharged Storm Grimoire. Faster follow-up bolts that punch through one target.',
    },
    staff_inferno_mk2: {
      id: 'staff_inferno_mk2', name: 'Inferno Staff Mk II', short: 'INFERNO II', cat: 'weapon', kind: 'magic', rarity: 'legendary',
      value: 2600, weight: 5.3, maxStack: 1, icon: 'staff_inferno', spell: 'firestorm', mk: 2,
      damage: 19, fireRate: 12, manaCost: 1.4, manaPool: 70, manaRegen: 11,
      spread: 0.045, moveSpread: 0.03, speed: 1450, range: 1050,
      kick: 0.75, boltR: 3.9, glow: '#ff8a44', noise: 480, knock: 75,
      desc: 'A cooled Inferno Staff with a wider reservoir. Sustained firestorm salvos that never quit.',
    },
    staff_void_mk2: {
      id: 'staff_void_mk2', name: 'Voidlance Staff Mk II', short: 'VOIDLANCE II', cat: 'weapon', kind: 'magic', rarity: 'legendary',
      value: 5200, weight: 4.5, maxStack: 1, icon: 'staff_void', spell: 'voidlance', mk: 2,
      damage: 135, fireRate: 1.7, manaCost: 12, manaPool: 56, manaRegen: 8,
      spread: 0.006, moveSpread: 0.022, speed: 2500, range: 1700,
      kick: 2.2, boltR: 5.2, glow: '#c48bff', noise: 560, knock: 240, pierce: 3,
      desc: 'An overcharged Voidlance Staff. Lances skewer three targets in a line and hit like falling stars.',
    },

    // ---- armor
    vest: {
      id: 'vest', name: 'Leather Cuirass', cat: 'armor', rarity: 'common',
      value: 180, weight: 3.0, maxStack: 1, bonusHp: 25, dr: 0.10,
      desc: 'Leather cuirass reinforced with linen padding. +25 hitpoints, 10% damage resistance.',
    },
    rig: {
      id: 'rig', name: 'Chain Hauberk', cat: 'armor', rarity: 'uncommon',
      value: 460, weight: 4.5, maxStack: 1, bonusHp: 45, dr: 0.18,
      desc: 'A finely linked chain hauberk with a warded collar. +45 hitpoints, 18% damage resistance.',
    },
    plates: {
      id: 'plates', name: 'Rune Platebody', cat: 'armor', rarity: 'rare',
      value: 980, weight: 6.0, maxStack: 1, bonusHp: 70, dr: 0.25,
      desc: 'Runesteel plate inscribed with protective sigils. +70 hitpoints, 25% damage resistance.',
    },
    exo: {
      id: 'exo', name: 'Aether Aegis', cat: 'armor', rarity: 'epic',
      value: 2100, weight: 8.0, maxStack: 1, bonusHp: 100, dr: 0.32,
      desc: 'An aether-warded aegis woven over runesteel. +100 hitpoints, 32% damage resistance.',
    },
    titan: {
      id: 'titan', name: 'Dread Platebody', cat: 'armor', rarity: 'legendary',
      value: 4200, weight: 9.0, maxStack: 1, bonusHp: 140, dr: 0.40,
      desc: 'A relic platebody from the fallen citadel. +140 hitpoints, 40% damage resistance.',
    },
  };

  // ---- gear metadata on the classic item set
  function markGear(id, tier, reqs, extra) {
    const def = ITEMS[id];
    if (!def) return;
    if (tier) def.tier = tier;
    if (reqs) def.reqs = reqs;
    if (extra) for (const k in extra) def[k] = extra[k];
  }
  markGear('wand', 'mystic', { magic: 1 });
  markGear('orb', 'arcane', { magic: 5 });
  markGear('staff', 'mystic', { magic: 1 });
  markGear('tome', 'lunar', { magic: 20 });
  markGear('staff_inferno', 'astral', { magic: 30 });
  markGear('staff_void', 'void', { magic: 50 });
  markGear('wand_glacial', 'arcane', { magic: 10 });
  markGear('tome_ruin', 'lunar', { magic: 20 });
  markGear('orb_thunder', 'astral', { magic: 30 });
  markGear('staff_tempest', 'astral', { magic: 40 });
  markGear('wand_mk2', 'mystic', { magic: 5 });
  markGear('orb_mk2', 'arcane', { magic: 10 });
  markGear('staff_mk2', 'mystic', { magic: 10 });
  markGear('tome_mk2', 'lunar', { magic: 25 });
  markGear('staff_inferno_mk2', 'astral', { magic: 35 });
  markGear('staff_void_mk2', 'void', { magic: 55 });
  markGear('sword', 'iron', { attack: 1 });
  markGear('scimitar', 'rune', { attack: 28 });
  markGear('axe', 'mithril', { attack: 12 });
  markGear('mace', 'adamant', { attack: 18 });
  markGear('sword_mk2', 'iron', { attack: 10 });
  markGear('shortbow', 'leather', { ranged: 1 });
  markGear('longbow', 'dragonhide', { ranged: 18 });
  markGear('stormbow', 'ranger', { ranged: 28 });
  markGear('vest', 'leather', { defence: 1 });
  markGear('rig', 'steel', { defence: 6 });
  markGear('plates', 'rune', { defence: 28 });
  markGear('exo', 'rune', { defence: 32 });
  markGear('titan', 'dragon', { defence: 40 });
  // Runes sit in the ammo slot for passive bonuses while still restoring mana.
  markGear('rune_fire', 'mystic', { magic: 1 }, { slot: 'ammo', magicDamageMul: 0.02, manaBonus: 4 });
  markGear('rune_frost', 'mystic', { magic: 1 }, { slot: 'ammo', magicDamageMul: 0.02, magicAccuracy: 0.01, manaBonus: 4 });
  markGear('rune_storm', 'arcane', { magic: 10 }, { slot: 'ammo', magicDamageMul: 0.04, manaBonus: 7, manaRegenBonus: 0.4 });
  markGear('rune_void', 'lunar', { magic: 25 }, { slot: 'ammo', magicDamageMul: 0.06, manaBonus: 10, critChance: 0.02 });

  // ---- generated tiered gear (OSRS metal, magic robes, ranged leather)
  function r1(n) { return Math.round(n * 10) / 10; }
  function r2(n) { return Math.round(n * 100) / 100; }
  function r3(n) { return Math.round(n * 1000) / 1000; }
  function pctStr(n) { return (Math.round(n * 1000) / 10) + '%'; }

  function addGear(o) {
    const def = {
      id: o.id, name: o.name, short: o.short || o.name.toUpperCase(),
      cat: o.cat, rarity: o.rarity, value: Math.round(o.value), weight: r1(o.weight),
      maxStack: o.maxStack || 1, icon: o.icon, slot: o.slot,
    };
    if (o.tier) def.tier = o.tier;
    if (o.kind) def.kind = o.kind;
    if (o.reqs) def.reqs = o.reqs;
    if (o.unique) def.unique = true;
    if (o.setId) { def.setId = o.setId; def.setName = RS.SETS[o.setId].name; }
    if (o.desc) def.desc = o.desc;
    const stats = o.stats || {};
    for (const k in stats) def[k] = stats[k];
    ITEMS[def.id] = def;
    return def;
  }

  // --- metal armour: bronze -> iron -> steel -> mithril -> adamant -> rune -> dragon
  const METAL_TIER_IDS = ['bronze', 'iron', 'steel', 'mithril', 'adamant', 'rune', 'dragon'];
  const METAL_PIECES = [
    { suffix: 'helm', noun: 'Helm', slot: 'head', icon: 'helm', short: 'HELM', baseValue: 70, baseWeight: 1.0, wStep: 0.15 },
    { suffix: 'platebody', noun: 'Platebody', slot: 'body', icon: 'plates', short: 'PLATE', baseValue: 130, baseWeight: 4.0, wStep: 0.5 },
    { suffix: 'platelegs', noun: 'Platelegs', slot: 'legs', icon: 'legs', short: 'LEGS', baseValue: 90, baseWeight: 2.5, wStep: 0.35 },
    { suffix: 'shield', noun: 'Shield', slot: 'shield', icon: 'shield', short: 'SHIELD', baseValue: 110, baseWeight: 2.0, wStep: 0.35 },
    { suffix: 'gauntlets', noun: 'Gauntlets', slot: 'gloves', icon: 'gloves', short: 'GLOVES', baseValue: 50, baseWeight: 0.6, wStep: 0.12 },
    { suffix: 'boots', noun: 'Boots', slot: 'boots', icon: 'boots', short: 'BOOTS', baseValue: 55, baseWeight: 0.8, wStep: 0.12 },
  ];
  function metalStats(suffix, o) {
    if (suffix === 'helm') {
      const hp = 8 + o * 4, dr = r2(0.03 + o * 0.01);
      return { stats: { bonusHp: hp, dr: dr }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance' };
    }
    if (suffix === 'platebody') {
      const hp = 30 + o * 12, dr = r2(0.10 + o * 0.025);
      return { stats: { bonusHp: hp, dr: dr }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance' };
    }
    if (suffix === 'platelegs') {
      const hp = 18 + o * 8, dr = r2(0.05 + o * 0.02);
      return { stats: { bonusHp: hp, dr: dr }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance' };
    }
    if (suffix === 'shield') {
      const hp = 10 + o * 5, dr = r2(0.07 + o * 0.03);
      return { stats: { bonusHp: hp, dr: dr }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance' };
    }
    if (suffix === 'gauntlets') {
      const hp = 4 + o * 3, dr = r2(0.01 + o * 0.005), acc = r2(0.005 + o * 0.005), dmg = r2(0.005 * o);
      return { stats: { bonusHp: hp, dr: dr, meleeAccuracy: acc, meleeDamageMul: dmg }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance, +' + pctStr(acc) + ' melee accuracy, +' + pctStr(dmg) + ' melee damage' };
    }
    const hp = 6 + o * 4, dr = r2(0.02 + o * 0.008);
    return { stats: { bonusHp: hp, dr: dr }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance' };
  }
  for (let mi = 0; mi < METAL_TIER_IDS.length; mi++) {
    const tierId = METAL_TIER_IDS[mi];
    const tier = RS.TIERS[tierId];
    const o = tier.order;
    const reqs = { defence: tier.req };
    for (let p = 0; p < METAL_PIECES.length; p++) {
      const pc = METAL_PIECES[p];
      const built = metalStats(pc.suffix, o);
      addGear({
        id: tierId + '_' + pc.suffix, name: tier.name + ' ' + pc.noun,
        short: tier.name.toUpperCase() + ' ' + pc.short, cat: 'armor', slot: pc.slot,
        tier: tierId, rarity: tier.rarity, value: pc.baseValue * tier.valueMul,
        weight: pc.baseWeight + pc.wStep * o, icon: pc.icon, reqs: reqs, stats: built.stats,
        desc: tier.name + ' ' + pc.noun.toLowerCase() + '. ' + built.desc + '. Requires Defence ' + tier.req + '.',
      });
    }
  }

  // --- magic robes: mystic -> arcane -> lunar -> astral -> void
  const ROBE_TIER_IDS = ['mystic', 'arcane', 'lunar', 'astral', 'void'];
  const ROBE_PIECES = [
    { suffix: 'hood', noun: 'Hood', slot: 'head', icon: 'hood', short: 'HOOD', baseValue: 80, baseWeight: 0.8, wStep: 0.1 },
    { suffix: 'robe', noun: 'Robe', slot: 'body', icon: 'robe', short: 'ROBE', baseValue: 140, baseWeight: 2.2, wStep: 0.2 },
    { suffix: 'robelegs', noun: 'Robe Leggings', slot: 'legs', icon: 'legs', short: 'LEGS', baseValue: 100, baseWeight: 1.6, wStep: 0.15 },
    { suffix: 'gloves', noun: 'Gloves', slot: 'gloves', icon: 'gloves', short: 'GLOVES', baseValue: 60, baseWeight: 0.4, wStep: 0.06 },
    { suffix: 'boots', noun: 'Boots', slot: 'boots', icon: 'boots', short: 'BOOTS', baseValue: 60, baseWeight: 0.6, wStep: 0.08 },
  ];
  function robeStats(suffix, o) {
    if (suffix === 'hood') {
      const mana = 8 + o * 4, regen = r2(0.4 + o * 0.2), acc = r2(0.005 + o * 0.005), hp = 4 + o * 2, dr = r2(0.01 + o * 0.005);
      return { stats: { manaBonus: mana, manaRegenBonus: regen, magicAccuracy: acc, bonusHp: hp, dr: dr }, desc: '+' + mana + ' mana pool, +' + regen + ' mana regen, +' + pctStr(acc) + ' magic accuracy, +' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance' };
    }
    if (suffix === 'robe') {
      const mana = 20 + o * 10, regen = r2(0.8 + o * 0.3), dmg = r2(0.02 + o * 0.01), hp = 10 + o * 5, dr = r2(0.02 + o * 0.01);
      return { stats: { manaBonus: mana, manaRegenBonus: regen, magicDamageMul: dmg, bonusHp: hp, dr: dr }, desc: '+' + mana + ' mana pool, +' + regen + ' mana regen, +' + pctStr(dmg) + ' magic damage, +' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance' };
    }
    if (suffix === 'robelegs') {
      const mana = 14 + o * 7, regen = r2(0.5 + o * 0.2), hp = 8 + o * 4, dr = r3(0.015 + o * 0.008);
      return { stats: { manaBonus: mana, manaRegenBonus: regen, bonusHp: hp, dr: dr }, desc: '+' + mana + ' mana pool, +' + regen + ' mana regen, +' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance' };
    }
    if (suffix === 'gloves') {
      const mana = 8 + o * 4, regen = r2(0.3 + o * 0.2), acc = r2(0.01 + o * 0.008), hp = 3 + o * 2;
      return { stats: { manaBonus: mana, manaRegenBonus: regen, magicAccuracy: acc, bonusHp: hp }, desc: '+' + mana + ' mana pool, +' + regen + ' mana regen, +' + pctStr(acc) + ' magic accuracy, +' + hp + ' hitpoints' };
    }
    const mana = 10 + o * 5, regen = r2(0.3 + o * 0.15), hp = 4 + o * 2, dr = r2(0.01 + o * 0.005);
    return { stats: { manaBonus: mana, manaRegenBonus: regen, bonusHp: hp, dr: dr }, desc: '+' + mana + ' mana pool, +' + regen + ' mana regen, +' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance' };
  }
  for (let ri = 0; ri < ROBE_TIER_IDS.length; ri++) {
    const tierId = ROBE_TIER_IDS[ri];
    const tier = RS.TIERS[tierId];
    const o = tier.order;
    const reqs = { magic: tier.req };
    for (let p = 0; p < ROBE_PIECES.length; p++) {
      const pc = ROBE_PIECES[p];
      const built = robeStats(pc.suffix, o);
      addGear({
        id: tierId + '_' + pc.suffix, name: tier.name + ' ' + pc.noun,
        short: tier.name.toUpperCase() + ' ' + pc.short, cat: 'armor', slot: pc.slot,
        tier: tierId, rarity: tier.rarity, value: pc.baseValue * tier.valueMul,
        weight: pc.baseWeight + pc.wStep * o, icon: pc.icon, reqs: reqs, stats: built.stats,
        desc: tier.name + ' ' + pc.noun.toLowerCase() + '. ' + built.desc + '. Requires Magic ' + tier.req + '.',
      });
    }
  }

  // --- ranged leather: leather -> studded -> dragonhide -> ranger -> elite
  const LEATHER_TIER_IDS = ['leather', 'studded', 'dragonhide', 'ranger', 'elite'];
  const LEATHER_PIECES = [
    { suffix: 'coif', noun: 'Coif', slot: 'head', icon: 'helm', short: 'COIF', baseValue: 80, baseWeight: 0.7, wStep: 0.1 },
    { suffix: 'jerkin', noun: 'Jerkin', slot: 'body', icon: 'vest', short: 'JERKIN', baseValue: 140, baseWeight: 2.0, wStep: 0.2 },
    { suffix: 'chaps', noun: 'Chaps', slot: 'legs', icon: 'legs', short: 'CHAPS', baseValue: 100, baseWeight: 1.5, wStep: 0.15 },
    { suffix: 'bracers', noun: 'Bracers', slot: 'gloves', icon: 'gloves', short: 'BRACERS', baseValue: 55, baseWeight: 0.4, wStep: 0.06 },
    { suffix: 'boots', noun: 'Boots', slot: 'boots', icon: 'boots', short: 'BOOTS', baseValue: 55, baseWeight: 0.6, wStep: 0.08 },
  ];
  function leatherStats(suffix, o) {
    if (suffix === 'coif') {
      const hp = 8 + o * 5, dr = r2(0.02 + o * 0.01), acc = r2(0.005 + o * 0.005);
      return { stats: { bonusHp: hp, dr: dr, rangedAccuracy: acc }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance, +' + pctStr(acc) + ' ranged accuracy' };
    }
    if (suffix === 'jerkin') {
      const hp = 20 + o * 9, dr = r2(0.05 + o * 0.02), dmg = r2(0.01 + o * 0.01), acc = r2(0.01 + o * 0.005);
      return { stats: { bonusHp: hp, dr: dr, rangedDamageMul: dmg, rangedAccuracy: acc }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance, +' + pctStr(dmg) + ' ranged damage, +' + pctStr(acc) + ' ranged accuracy' };
    }
    if (suffix === 'chaps') {
      const hp = 12 + o * 6, dr = r2(0.03 + o * 0.012), acc = r2(0.005 + o * 0.005);
      return { stats: { bonusHp: hp, dr: dr, rangedAccuracy: acc }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance, +' + pctStr(acc) + ' ranged accuracy' };
    }
    if (suffix === 'bracers') {
      const hp = 4 + o * 3, dr = r2(0.01 + o * 0.004), dmg = r2(0.01 + o * 0.005), crit = r2(0.005 * o);
      return { stats: { bonusHp: hp, dr: dr, rangedDamageMul: dmg, critChance: crit }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance, +' + pctStr(dmg) + ' ranged damage, +' + pctStr(crit) + ' crit chance' };
    }
    const hp = 6 + o * 3, dr = r2(0.01 + o * 0.005), acc = r2(0.005 + o * 0.004);
    return { stats: { bonusHp: hp, dr: dr, rangedAccuracy: acc }, desc: '+' + hp + ' hitpoints, ' + pctStr(dr) + ' damage resistance, +' + pctStr(acc) + ' ranged accuracy' };
  }
  for (let li = 0; li < LEATHER_TIER_IDS.length; li++) {
    const tierId = LEATHER_TIER_IDS[li];
    const tier = RS.TIERS[tierId];
    const o = tier.order;
    const reqs = { ranged: tier.req };
    for (let p = 0; p < LEATHER_PIECES.length; p++) {
      const pc = LEATHER_PIECES[p];
      const built = leatherStats(pc.suffix, o);
      addGear({
        id: tierId + '_' + pc.suffix, name: tier.name + ' ' + pc.noun,
        short: tier.name.toUpperCase() + ' ' + pc.short, cat: 'armor', slot: pc.slot,
        tier: tierId, rarity: tier.rarity, value: pc.baseValue * tier.valueMul,
        weight: pc.baseWeight + pc.wStep * o, icon: pc.icon, reqs: reqs, stats: built.stats,
        desc: tier.name + ' ' + pc.noun.toLowerCase() + '. ' + built.desc + '. Requires Ranged ' + tier.req + '.',
      });
    }
  }

  // --- tiered magic implements
  const MAGIC_WEAPON_SPECS = [
    { tier: 'mystic', id: 'mystic_staff', name: 'Mystic Staff', icon: 'staff', spell: 'firebolt', damage: 14, fireRate: 8.0, manaCost: 2.4, manaPool: 34, manaRegen: 9, spread: 0.035, moveSpread: 0.02, speed: 1320, range: 820, kick: 0.75, boltR: 3.2, glow: '#ffb056', noise: 380, knock: 60, critChance: 0.01, critMult: 0.05 },
    { tier: 'arcane', id: 'arcane_wand', name: 'Arcane Wand', icon: 'wand', spell: 'frostbolt', damage: 19, fireRate: 7.0, manaCost: 2.4, manaPool: 42, manaRegen: 10, spread: 0.024, moveSpread: 0.02, speed: 1500, range: 900, kick: 0.8, boltR: 3.4, glow: '#9ae8ff', noise: 390, knock: 70, critChance: 0.02, critMult: 0.10 },
    { tier: 'lunar', id: 'lunar_orb', name: 'Lunar Orb', icon: 'orb', spell: 'arcanemissile', damage: 24, fireRate: 8.6, manaCost: 2.2, manaPool: 48, manaRegen: 10.5, spread: 0.03, moveSpread: 0.022, speed: 1420, range: 950, kick: 0.9, boltR: 3.5, glow: '#b8c4ff', noise: 420, knock: 80, critChance: 0.03, critMult: 0.15 },
    { tier: 'astral', id: 'astral_staff', name: 'Astral Staff', icon: 'staff', spell: 'tempestbolt', damage: 31, fireRate: 5.6, manaCost: 4.2, manaPool: 56, manaRegen: 11, spread: 0.02, moveSpread: 0.024, speed: 1650, range: 1100, kick: 1.1, boltR: 3.8, glow: '#e0c4ff', noise: 440, knock: 100, critChance: 0.04, critMult: 0.20 },
    { tier: 'void', id: 'void_orb', name: 'Void Orb', icon: 'orb', spell: 'voidlance', damage: 38, fireRate: 4.6, manaCost: 5.4, manaPool: 64, manaRegen: 11.5, spread: 0.012, moveSpread: 0.026, speed: 1850, range: 1250, kick: 1.4, boltR: 4.0, glow: '#c07bff', noise: 480, knock: 120, critChance: 0.05, critMult: 0.25, pierce: 1 },
  ];
  for (let i = 0; i < MAGIC_WEAPON_SPECS.length; i++) {
    const w = MAGIC_WEAPON_SPECS[i];
    const tier = RS.TIERS[w.tier];
    addGear({
      id: w.id, name: w.name, short: w.name.toUpperCase(), cat: 'weapon', kind: 'magic', slot: 'weapon',
      tier: w.tier, rarity: tier.rarity, value: 180 * tier.valueMul, weight: 2.6 + 0.2 * (tier.order - 1), icon: w.icon,
      reqs: { magic: tier.req },
      stats: { spell: w.spell, damage: w.damage, fireRate: w.fireRate, manaCost: w.manaCost, manaPool: w.manaPool, manaRegen: w.manaRegen, spread: w.spread, moveSpread: w.moveSpread, speed: w.speed, range: w.range, kick: w.kick, boltR: w.boltR, glow: w.glow, noise: w.noise, knock: w.knock, critChance: w.critChance, critMult: w.critMult, pierce: w.pierce || 0 },
      desc: 'A ' + tier.name.toLowerCase() + ' implement. ' + w.damage + ' damage at ' + w.fireRate + '/s, ' + w.manaCost + ' mana per cast, ' + w.manaPool + ' mana pool. Requires Magic ' + tier.req + '.',
    });
  }

  // --- tiered bows
  const BOW_SPECS = [
    { tier: 'leather', id: 'wood_bow', name: 'Woodland Bow', icon: 'shortbow', spell: 'arrow', damage: 15, fireRate: 4.4, manaCost: 1.2, manaPool: 34, manaRegen: 9, spread: 0.045, moveSpread: 0.03, speed: 1500, range: 900, kick: 0.7, boltR: 2.6, glow: '#e8d2a0', noise: 240, knock: 60, critChance: 0.01, critMult: 0.05 },
    { tier: 'studded', id: 'hunter_bow', name: "Hunter's Bow", icon: 'shortbow', spell: 'arrow', damage: 21, fireRate: 4.1, manaCost: 1.4, manaPool: 38, manaRegen: 9, spread: 0.03, moveSpread: 0.03, speed: 1600, range: 1000, kick: 0.9, boltR: 2.8, glow: '#b8d48a', noise: 260, knock: 80, critChance: 0.02, critMult: 0.10 },
    { tier: 'dragonhide', id: 'dragonhide_bow', name: 'Dragonhide Bow', icon: 'longbow', spell: 'moonarrow', damage: 30, fireRate: 2.9, manaCost: 2.0, manaPool: 42, manaRegen: 8.5, spread: 0.018, moveSpread: 0.026, speed: 1800, range: 1200, kick: 1.3, boltR: 3.0, glow: '#ff9a9a', noise: 280, knock: 95, critChance: 0.03, critMult: 0.15, pierce: 1 },
    { tier: 'ranger', id: 'ranger_bow', name: "Ranger's Warbow", icon: 'longbow', spell: 'moonarrow', damage: 36, fireRate: 2.6, manaCost: 2.4, manaPool: 46, manaRegen: 9, spread: 0.014, moveSpread: 0.024, speed: 1950, range: 1300, kick: 1.6, boltR: 3.2, glow: '#4fc49a', noise: 300, knock: 110, critChance: 0.04, critMult: 0.20, pierce: 1 },
    { tier: 'elite', id: 'elite_bow', name: 'Elite Starfall Bow', icon: 'stormbow', spell: 'stormarrow', damage: 44, fireRate: 2.3, manaCost: 2.4, manaPool: 48, manaRegen: 9, spread: 0.01, moveSpread: 0.024, speed: 2100, range: 1400, kick: 1.8, boltR: 3.6, glow: '#ffd166', noise: 320, knock: 125, critChance: 0.05, critMult: 0.25, pierce: 2 },
  ];
  for (let i = 0; i < BOW_SPECS.length; i++) {
    const w = BOW_SPECS[i];
    const tier = RS.TIERS[w.tier];
    addGear({
      id: w.id, name: w.name, short: w.name.toUpperCase(), cat: 'weapon', kind: 'ranged', slot: 'weapon',
      tier: w.tier, rarity: tier.rarity, value: 180 * tier.valueMul, weight: 2.0 + 0.4 * (tier.order - 1), icon: w.icon,
      reqs: { ranged: tier.req },
      stats: { spell: w.spell, damage: w.damage, fireRate: w.fireRate, manaCost: w.manaCost, manaPool: w.manaPool, manaRegen: w.manaRegen, spread: w.spread, moveSpread: w.moveSpread, speed: w.speed, range: w.range, kick: w.kick, boltR: w.boltR, glow: w.glow, noise: w.noise, knock: w.knock, critChance: w.critChance, critMult: w.critMult, pierce: w.pierce || 0 },
      desc: 'A ' + tier.name.toLowerCase() + ' bow. ' + w.damage + ' damage at ' + w.fireRate + '/s, ' + w.manaCost + ' mana per shot, ' + w.manaPool + ' mana pool. Requires Ranged ' + tier.req + '.',
    });
  }

  // --- tiered metal blades
  const BLADE_SPECS = [
    { tier: 'bronze', id: 'bronze_blade', name: 'Bronze Sword', icon: 'sword', damage: 24, fireRate: 2.4 },
    { tier: 'iron', id: 'iron_blade', name: 'Iron Longsword', icon: 'sword', damage: 32, fireRate: 2.3 },
    { tier: 'steel', id: 'steel_blade', name: 'Steel Broadsword', icon: 'sword', damage: 40, fireRate: 2.2 },
    { tier: 'mithril', id: 'mithril_blade', name: 'Mithril Sabre', icon: 'scimitar', damage: 48, fireRate: 2.1 },
    { tier: 'adamant', id: 'adamant_blade', name: 'Adamant Claymore', icon: 'scimitar', damage: 56, fireRate: 2.0 },
    { tier: 'rune', id: 'rune_blade', name: 'Rune Warblade', icon: 'scimitar', damage: 64, fireRate: 1.9 },
    { tier: 'dragon', id: 'dragon_blade', name: 'Dragon Blade', icon: 'sword', damage: 72, fireRate: 1.8 },
  ];
  for (let i = 0; i < BLADE_SPECS.length; i++) {
    const w = BLADE_SPECS[i];
    const tier = RS.TIERS[w.tier];
    const o = tier.order;
    addGear({
      id: w.id, name: w.name, short: w.name.toUpperCase(), cat: 'weapon', kind: 'melee', slot: 'weapon',
      tier: w.tier, rarity: tier.rarity, value: 90 * tier.valueMul, weight: 1.8 + 0.25 * o, icon: w.icon,
      reqs: { attack: tier.req },
      stats: { damage: w.damage, fireRate: w.fireRate, reach: 92 + o * 2, arc: 0.78, manaPool: 40 + o * 3, manaRegen: r1(9 + o * 0.3), kick: r2(0.5 + o * 0.1), glow: tier.color, noise: 220, knock: 60 + o * 10, critChance: r2(0.01 * o), critMult: r2(0.05 * o) },
      desc: 'A ' + tier.name.toLowerCase() + ' blade. ' + w.damage + ' damage at ' + w.fireRate + '/s, ' + (92 + o * 2) + ' reach. Requires Attack ' + tier.req + '.',
    });
  }

  // --- tiered arrows (ammo slot, stackable)
  const ARROW_SPECS = [
    { tier: 'leather', id: 'wood_arrows', name: 'Wooden Arrows', dmg: 0.02, acc: 0.01, crit: 0, cm: 0 },
    { tier: 'iron', id: 'iron_arrows', name: 'Iron Arrows', dmg: 0.04, acc: 0.01, crit: 0, cm: 0 },
    { tier: 'steel', id: 'steel_arrows', name: 'Steel Arrows', dmg: 0.06, acc: 0.02, crit: 0, cm: 0 },
    { tier: 'rune', id: 'rune_arrows', name: 'Rune Arrows', dmg: 0.10, acc: 0.03, crit: 0.01, cm: 0 },
    { tier: 'dragon', id: 'dragon_arrows', name: 'Dragon Arrows', dmg: 0.14, acc: 0.04, crit: 0.02, cm: 0.10 },
  ];
  for (let i = 0; i < ARROW_SPECS.length; i++) {
    const a = ARROW_SPECS[i];
    const tier = RS.TIERS[a.tier];
    const stats = { rangedDamageMul: a.dmg, rangedAccuracy: a.acc };
    if (a.crit) stats.critChance = a.crit;
    if (a.cm) stats.critMult = a.cm;
    const valueMap = { leather: 3, iron: 6, steel: 12, rune: 40, dragon: 90 };
    addGear({
      id: a.id, name: a.name, short: a.name.toUpperCase(), cat: 'ammo', slot: 'ammo', tier: a.tier,
      rarity: tier.rarity, value: valueMap[a.tier], weight: 0.05 + 0.01 * tier.order, maxStack: 99, icon: 'arrow',
      reqs: { ranged: tier.req }, stats: stats,
      desc: 'A bundle of ' + tier.name.toLowerCase() + ' arrows. Equipping them grants +' + pctStr(a.dmg) + ' ranged damage and +' + pctStr(a.acc) + ' ranged accuracy' + (a.crit ? ', +' + pctStr(a.crit) + ' crit chance' : '') + (a.cm ? ', +' + pctStr(a.cm) + ' crit damage' : '') + '. Requires Ranged ' + tier.req + '.',
    });
  }

  // --- accessories: capes, amulets and rings
  addGear({
    id: 'traveler_cape', name: "Traveler's Cape", short: "TRAVELER'S CAPE", cat: 'armor', slot: 'cape', tier: 'bronze',
    rarity: 'common', value: 60, weight: 0.4, icon: 'cape', reqs: { defence: 1 },
    stats: { prayerBonus: 2, manaBonus: 6 },
    desc: 'A weathered traveling cloak. +2 prayer, +6 mana pool. Requires Defence 1.',
  });
  addGear({
    id: 'scout_cape', name: "Scout's Cape", short: "SCOUT'S CAPE", cat: 'armor', slot: 'cape', tier: 'iron',
    rarity: 'uncommon', value: 160, weight: 0.5, icon: 'cape', reqs: { defence: 3 },
    stats: { prayerBonus: 3, rangedAccuracy: 0.01, manaBonus: 6 },
    desc: "A light hunter's cloak. +3 prayer, +1% ranged accuracy, +6 mana pool. Requires Defence 3.",
  });
  addGear({
    id: 'warden_cape', name: "Warden's Cape", short: "WARDEN'S CAPE", cat: 'armor', slot: 'cape', tier: 'steel',
    rarity: 'uncommon', value: 380, weight: 0.7, icon: 'cape', reqs: { defence: 6 },
    stats: { prayerBonus: 4, dr: 0.01, bonusHp: 10 },
    desc: "A sigil-stitched warden's cloak. +4 prayer, +10 hitpoints, 1% damage resistance. Requires Defence 6.",
  });
  addGear({
    id: 'seer_cape', name: "Seer's Cape", short: "SEER'S CAPE", cat: 'armor', slot: 'cape', tier: 'lunar',
    rarity: 'rare', value: 900, weight: 0.7, icon: 'cape', reqs: { magic: 18 },
    stats: { prayerBonus: 4, manaBonus: 15, manaRegenBonus: 0.5, magicAccuracy: 0.01 },
    desc: "A star-woven seer's cloak. +4 prayer, +15 mana pool, +0.5 mana regen, +1% magic accuracy. Requires Magic 18.",
  });
  addGear({
    id: 'dragonscale_cape', name: 'Dragonscale Cape', short: 'DRAGONSCALE CAPE', cat: 'armor', slot: 'cape', tier: 'dragon',
    rarity: 'epic', value: 2400, weight: 0.9, icon: 'cape', reqs: { defence: 40 },
    stats: { prayerBonus: 5, dr: 0.02, bonusHp: 20, magicAccuracy: 0.01 },
    desc: 'A cape woven from dragonhide and warded thread. +5 prayer, +20 hitpoints, 2% damage resistance, +1% magic accuracy. Requires Defence 40.',
  });
  addGear({
    id: 'amulet_power', name: 'Amulet of Power', short: 'AMULET OF POWER', cat: 'armor', slot: 'neck', tier: 'iron',
    rarity: 'uncommon', value: 140, weight: 0.3, icon: 'amulet', reqs: { defence: 3 },
    stats: { prayerBonus: 1, meleeAccuracy: 0.01, magicAccuracy: 0.01, rangedAccuracy: 0.01 },
    desc: 'A brass pendant hung on a warded chain. +1 prayer, +1% melee, magic and ranged accuracy. Requires Defence 3.',
  });
  addGear({
    id: 'amulet_glory', name: 'Amulet of Glory', short: 'AMULET OF GLORY', cat: 'armor', slot: 'neck', tier: 'mithril',
    rarity: 'rare', value: 520, weight: 0.4, icon: 'amulet', reqs: { defence: 12 },
    stats: { prayerBonus: 2, meleeAccuracy: 0.02, magicAccuracy: 0.02, rangedAccuracy: 0.02, bonusHp: 10 },
    desc: 'A mithril pendant that steadies the hand. +2 prayer, +2% melee, magic and ranged accuracy, +10 hitpoints. Requires Defence 12.',
  });
  addGear({
    id: 'amulet_fury', name: 'Amulet of Fury', short: 'AMULET OF FURY', cat: 'armor', slot: 'neck', tier: 'rune',
    rarity: 'epic', value: 1500, weight: 0.4, icon: 'amulet', reqs: { defence: 28 },
    stats: { prayerBonus: 3, meleeAccuracy: 0.03, magicAccuracy: 0.03, rangedAccuracy: 0.03, bonusHp: 18, critChance: 0.02 },
    desc: 'A rune-bound pendant that sharpens every aim. +3 prayer, +3% melee, magic and ranged accuracy, +18 hitpoints, +2% crit chance. Requires Defence 28.',
  });
  addGear({
    id: 'amulet_arcane', name: 'Arcane Amulet', short: 'ARCANE AMULET', cat: 'armor', slot: 'neck', tier: 'lunar',
    rarity: 'rare', value: 900, weight: 0.4, icon: 'amulet', reqs: { magic: 18 },
    stats: { prayerBonus: 2, manaBonus: 12, manaRegenBonus: 0.6, magicAccuracy: 0.02 },
    desc: 'A moonstone pendant that hums with aether. +2 prayer, +12 mana pool, +0.6 mana regen, +2% magic accuracy. Requires Magic 18.',
  });
  addGear({
    id: 'amulet_warden', name: 'Warden Amulet', short: 'WARDEN AMULET', cat: 'armor', slot: 'neck', tier: 'dragon',
    rarity: 'epic', value: 2600, weight: 0.5, icon: 'amulet', reqs: { defence: 40 },
    stats: { prayerBonus: 4, bonusHp: 25, dr: 0.03 },
    desc: 'A dragonscale pendant worn by the old wardens. +4 prayer, +25 hitpoints, 3% damage resistance. Requires Defence 40.',
  });
  addGear({
    id: 'ring_luck', name: 'Ring of Luck', short: 'RING OF LUCK', cat: 'armor', slot: 'ring', tier: 'iron',
    rarity: 'uncommon', value: 180, weight: 0.15, icon: 'ring', reqs: { defence: 3 },
    stats: { critChance: 0.01 },
    desc: 'A simple iron band set with a lucky stone. +1% critical chance. Requires Defence 3.',
  });
  addGear({
    id: 'ring_might', name: 'Ring of Might', short: 'RING OF MIGHT', cat: 'armor', slot: 'ring', tier: 'steel',
    rarity: 'rare', value: 450, weight: 0.2, icon: 'ring', reqs: { attack: 6 },
    stats: { meleeDamageMul: 0.04, critChance: 0.02 },
    desc: 'A steel signet carved with a warrior sigil. +4% melee damage, +2% critical chance. Requires Attack 6.',
  });
  addGear({
    id: 'ring_sage', name: 'Ring of the Sage', short: 'RING OF THE SAGE', cat: 'armor', slot: 'ring', tier: 'arcane',
    rarity: 'rare', value: 500, weight: 0.2, icon: 'ring', reqs: { magic: 7 },
    stats: { magicDamageMul: 0.05, manaBonus: 8 },
    desc: 'An arcane band etched with a glyph of focus. +5% magic damage, +8 mana pool. Requires Magic 7.',
  });
  // ---- boss & endgame raid unique armor & accessories
  addGear({
    id: 'lich_phylactery', name: "Lich's Phylactery", short: 'PHYLACTERY', cat: 'armor', slot: 'neck', tier: 'astral',
    rarity: 'epic', value: 2100, weight: 0.4, icon: 'amulet', reqs: { magic: 22 }, bossUnique: 'lich',
    stats: { prayerBonus: 3, manaBonus: 22, manaRegenBonus: 1.2, magicDamageMul: 0.08, bonusHp: 14 },
    desc: 'A glowing soul-jar taken from the Lich of the Hollow. +22 mana, +1.2 mana regen, +8% magic damage, +14 hitpoints.',
  });
  addGear({
    id: 'treant_heartwood', name: 'Heartwood Buckler', short: 'HEARTWOOD', cat: 'armor', slot: 'shield', tier: 'rune',
    rarity: 'epic', value: 2200, weight: 2.8, icon: 'shield', reqs: { defence: 24 }, bossUnique: 'elder_treant',
    stats: { bonusHp: 42, dr: 0.11, prayerBonus: 2 },
    desc: 'Living bark carved from the Elder Treant. +42 hitpoints, 11% damage resistance, +2 prayer.',
  });
  addGear({
    id: 'void_mantle', name: 'Mantle of the Archon', short: 'ARCHON ROBE', cat: 'armor', slot: 'body', tier: 'void',
    rarity: 'legendary', value: 3900, weight: 2.4, icon: 'robe', reqs: { magic: 35 }, bossUnique: 'dread_archon',
    stats: { manaBonus: 45, manaRegenBonus: 2.2, magicDamageMul: 0.14, bonusHp: 40, dr: 0.10 },
    desc: 'Void-woven vestments of Malakor. +45 mana, +2.2 mana regen, +14% magic damage, +40 hitpoints, 10% damage resistance.',
  });
  addGear({
    id: 'archon_signet', name: "Archon's Signet", short: 'ARCHON RING', cat: 'armor', slot: 'ring', tier: 'void',
    rarity: 'epic', value: 2400, weight: 0.2, icon: 'ring', reqs: { magic: 28 }, bossUnique: 'dread_archon',
    stats: { magicDamageMul: 0.09, manaBonus: 18, critChance: 0.04 },
    desc: 'A violet sigil ring pulsing with spire energy. +9% magic damage, +18 mana, +4% critical chance.',
  });
  addGear({
    id: 'behemoth_plate', name: 'Behemoth Platebody', short: 'BEHEMOTH', cat: 'armor', slot: 'body', tier: 'dragon',
    rarity: 'legendary', value: 4200, weight: 6.4, icon: 'plates', reqs: { defence: 36 }, bossUnique: 'obsidian_behemoth',
    stats: { bonusHp: 115, dr: 0.28, meleeDamageMul: 0.08 },
    desc: 'Slabs of volcanic obsidian hammered into a fortress cuirass. +115 hitpoints, 28% damage resistance, +8% melee damage.',
  });
  addGear({
    id: 'molten_amulet', name: 'Amulet of Embers', short: 'EMBER AMULET', cat: 'armor', slot: 'neck', tier: 'dragon',
    rarity: 'epic', value: 2500, weight: 0.45, icon: 'amulet', reqs: { defence: 28 }, bossUnique: 'obsidian_behemoth',
    stats: { bonusHp: 32, dr: 0.05, meleeDamageMul: 0.07, critChance: 0.03 },
    desc: 'A smouldering heartstone pendant from Vulkath\'s forge. +32 hitpoints, 5% resistance, +7% melee damage, +3% crit.',
  });
  addGear({
    id: 'sovereign_helm', name: 'Crown of the Sovereign', short: 'SOVEREIGN', cat: 'armor', slot: 'head', tier: 'dragon',
    rarity: 'legendary', value: 3800, weight: 1.6, icon: 'helm', reqs: { defence: 36 }, bossUnique: 'abyssal_sovereign',
    stats: { bonusHp: 56, dr: 0.13, critChance: 0.05, prayerBonus: 4 },
    desc: 'The abyssal war-crown of Xal\'theris. +56 hitpoints, 13% damage resistance, +5% crit chance, +4 prayer.',
  });
  addGear({
    id: 'abyssal_ring', name: 'Abyssal Band', short: 'ABYSSAL RING', cat: 'armor', slot: 'ring', tier: 'dragon',
    rarity: 'epic', value: 2600, weight: 0.2, icon: 'ring', reqs: { attack: 30 }, bossUnique: 'abyssal_sovereign',
    stats: { meleeDamageMul: 0.08, magicDamageMul: 0.06, critChance: 0.05, bonusHp: 16 },
    desc: 'A dark-gold signet of the Sovereign\'s court. +8% melee, +6% magic damage, +5% crit chance, +16 hitpoints.',
  });

  addGear({
    id: 'ring_hawk', name: 'Ring of the Hawk', short: 'RING OF THE HAWK', cat: 'armor', slot: 'ring', tier: 'studded',
    rarity: 'rare', value: 500, weight: 0.2, icon: 'ring', reqs: { ranged: 7 },
    stats: { rangedDamageMul: 0.05, rangedAccuracy: 0.01 },
    desc: 'A studded leather band set with a hawk feather. +5% ranged damage, +1% ranged accuracy. Requires Ranged 7.',
  });
  addGear({
    id: 'ring_ward', name: 'Ring of Ward', short: 'RING OF WARD', cat: 'armor', slot: 'ring', tier: 'adamant',
    rarity: 'epic', value: 900, weight: 0.2, icon: 'ring', reqs: { defence: 18 },
    stats: { dr: 0.02, bonusHp: 15, prayerBonus: 1 },
    desc: 'An adamant ring inlaid with a ward stone. +15 hitpoints, 2% damage resistance, +1 prayer. Requires Defence 18.',
  });
  addGear({
    id: 'ranger_boots', name: 'Ranger Boots', short: 'RANGER BOOTS', cat: 'armor', slot: 'boots', tier: 'ranger',
    rarity: 'epic', value: 3200, weight: 0.9, icon: 'boots', reqs: { ranged: 16 },
    unique: true, stats: { rangedDamageMul: 0.09, moveSpeedMul: 0.06, critChance: 0.04, rangedAccuracy: 0.03 },
    desc: 'Iconic emerald-trimmed Treasure Trail boots. +9% ranged damage, +6% move speed, +4% critical chance.',
  });
  addGear({
    id: 'clue_crown', name: 'Crown of the Seeker', short: 'SEEKER CROWN', cat: 'armor', slot: 'head', tier: 'dragon',
    rarity: 'legendary', value: 5800, weight: 1.2, icon: 'helm', reqs: { defence: 24 },
    unique: true, stats: { bonusHp: 38, dr: 0.08, meleeDamageMul: 0.06, magicDamageMul: 0.06, rangedDamageMul: 0.06, critChance: 0.06 },
    desc: 'A legendary golden circlet awarded to master clue hunters. +38 HP, 8% DR, +6% all damage and +6% crit chance.',
  });

  // --- uniques (fixed rolls, no affix variants)
  addGear({
    id: 'dragonfire_amulet', name: 'Dragonfire Amulet', short: 'DRAGONFIRE AMULET', cat: 'armor', slot: 'neck',
    tier: 'dragon', rarity: 'legendary', value: 5200, weight: 0.6, icon: 'amulet', reqs: { defence: 40, magic: 28 },
    unique: true, stats: { prayerBonus: 3, bonusHp: 30, dr: 0.05, meleeDamageMul: 0.05, magicDamageMul: 0.08, critChance: 0.04 },
    desc: 'A relic pendant that hums with draconic flame. +3 prayer, +30 hitpoints, 5% damage resistance, +5% melee damage, +8% magic damage, +4% critical chance. Requires Defence 40, Magic 28.',
  });
  addGear({
    id: 'ring_ashes', name: 'Ring of Ashes', short: 'RING OF ASHES', cat: 'armor', slot: 'ring',
    tier: 'adamant', rarity: 'epic', value: 3800, weight: 0.2, icon: 'ring', reqs: { attack: 18 },
    unique: true, stats: { critChance: 0.06, critMult: 0.20, meleeDamageMul: 0.06, bonusHp: 15 },
    desc: 'A soot-dark band forged in Emberforge. +6% critical chance, +20% critical damage, +6% melee damage, +15 hitpoints. Requires Attack 18.',
  });
  addGear({
    id: 'ring_tide', name: 'Ring of Tides', short: 'RING OF TIDES', cat: 'armor', slot: 'ring',
    tier: 'lunar', rarity: 'epic', value: 3800, weight: 0.2, icon: 'ring', reqs: { magic: 18 },
    unique: true, stats: { manaBonus: 20, manaRegenBonus: 1.2, magicDamageMul: 0.08, manaCostReduction: 0.10 },
    desc: 'A moonwater band that pools mana like the tide. +20 mana pool, +1.2 mana regen, +8% magic damage, -10% mana cost. With prayer off, spend 2 mana per whole HP prevented to absorb up to 30% of incoming damage after damage reduction. If a crystal ward absorbs any part of the hit, Tide Ward does not activate. Requires Magic 18.',
  });
  addGear({
    id: 'ring_hunt', name: 'Ring of the Hunt', short: 'RING OF THE HUNT', cat: 'armor', slot: 'ring',
    tier: 'dragonhide', rarity: 'epic', value: 3800, weight: 0.2, icon: 'ring', reqs: { ranged: 18 },
    unique: true, stats: { rangedDamageMul: 0.08, rangedAccuracy: 0.03, critChance: 0.04 },
    desc: 'A hunter\'s band of dragonhide and bone. +8% ranged damage, +3% ranged accuracy, +4% critical chance. Requires Ranged 18.',
  });
  addGear({
    id: 'helm_warden', name: "Warden's Visage", short: "WARDEN'S VISAGE", cat: 'armor', slot: 'head',
    tier: 'rune', rarity: 'epic', value: 3000, weight: 1.4, icon: 'helm', reqs: { defence: 28 },
    unique: true, stats: { bonusHp: 45, dr: 0.12, prayerBonus: 2, manaBonus: 10 },
    desc: 'A rune-visored helm worn by the keep\'s wardens. +45 hitpoints, 12% damage resistance, +2 prayer, +10 mana pool. Requires Defence 28.',
  });
  addGear({
    id: 'shield_bastion', name: 'Bastion Bulwark', short: 'BASTION BULWARK', cat: 'armor', slot: 'shield',
    tier: 'rune', rarity: 'epic', value: 3200, weight: 3.6, icon: 'shield', reqs: { defence: 28 },
    unique: true, stats: { bonusHp: 55, dr: 0.22, prayerBonus: 2 },
    desc: 'A runesteel tower shield that anchors any line. +55 hitpoints, 22% damage resistance, +2 prayer. Requires Defence 28.',
  });
  addGear({
    id: 'bow_stormeye', name: 'Stormeye Bow', short: 'STORMEYE BOW', cat: 'weapon', kind: 'ranged', slot: 'weapon',
    tier: 'elite', rarity: 'legendary', value: 6200, weight: 3.8, icon: 'stormbow', reqs: { ranged: 42 },
    unique: true, stats: { spell: 'stormarrow', damage: 46, fireRate: 2.5, manaCost: 2.4, manaPool: 50, manaRegen: 9, spread: 0.01, moveSpread: 0.022, speed: 2050, range: 1400, kick: 1.9, boltR: 3.5, glow: '#8fe4ff', noise: 330, knock: 130, critChance: 0.06, critMult: 0.20, pierce: 2 },
    desc: 'A storm-bound bow whose eye never blinks. 46 damage at 2.5/s, pierces two targets. Requires Ranged 42.',
  });
  addGear({
    id: 'staff_archmage', name: "Archmage's Prism", short: "ARCHMAGE'S PRISM", cat: 'weapon', kind: 'magic', slot: 'weapon',
    tier: 'astral', rarity: 'legendary', value: 6400, weight: 4.2, icon: 'staff', reqs: { magic: 36 },
    unique: true, stats: { spell: 'tempestbolt', damage: 34, fireRate: 6.4, manaCost: 3.6, manaPool: 70, manaRegen: 12.5, spread: 0.012, moveSpread: 0.022, speed: 1800, range: 1250, kick: 1.3, boltR: 4.1, glow: '#a8f0ff', noise: 450, knock: 110, critChance: 0.06, critMult: 0.25, pierce: 2 },
    desc: 'A prismatic staff that splits aether into a rain of bolts. 34 damage at 6.4/s, pierces two targets. Requires Magic 36.',
  });
  addGear({
    id: 'blade_oathbreaker', name: 'Oathbreaker', short: 'OATHBREAKER', cat: 'weapon', kind: 'melee', slot: 'weapon',
    tier: 'rune', rarity: 'legendary', value: 6500, weight: 4.0, icon: 'scimitar', reqs: { attack: 36 },
    unique: true, stats: { damage: 68, fireRate: 1.9, reach: 112, arc: 0.9, manaPool: 45, manaRegen: 9.5, kick: 1.4, glow: '#ff7a4d', noise: 260, knock: 160, critChance: 0.07, critMult: 0.20 },
    desc: 'A rune-edged blade that breaks the oaths of old. 68 damage at 1.9/s, 112 reach. Requires Attack 36.',
  });
  // --- quest & slayer rewards (XP lamps + unique gear)
  ITEMS.xp_lamp_small = {
    id: 'xp_lamp_small', name: 'Small XP Lamp', cat: 'consumable', rarity: 'uncommon',
    value: 120, weight: 0.2, maxStack: 20, icon: 'soul_gem', xpLamp: 350,
    desc: 'An antique genie lamp humming with forgotten wisdom. Rub it at Haven Crossing to grant +350 XP to any skill.',
  };
  ITEMS.xp_lamp_medium = {
    id: 'xp_lamp_medium', name: 'Medium XP Lamp', cat: 'consumable', rarity: 'rare',
    value: 320, weight: 0.3, maxStack: 20, icon: 'soul_gem', xpLamp: 900,
    desc: 'A runed brass lamp brimming with ancient knowledge. Rub it at Haven Crossing to grant +900 XP to any skill.',
  };
  ITEMS.xp_lamp_large = {
    id: 'xp_lamp_large', name: 'Large XP Lamp', cat: 'consumable', rarity: 'epic',
    value: 800, weight: 0.4, maxStack: 20, icon: 'soul_gem', xpLamp: 2200,
    desc: 'A gilded elder lamp radiant with arcane insight. Rub it at Haven Crossing to grant +2,200 XP to any skill.',
  };
  addGear({
    id: 'ring_wayfarer', name: "Wayfarer's Signet", short: "WAYFARER'S SIGNET", cat: 'armor', slot: 'ring',
    tier: 'steel', rarity: 'rare', value: 650, weight: 0.2, icon: 'ring', reqs: {},
    unique: true, stats: { bonusHp: 12, moveSpeedMul: 0.05, critChance: 0.02 },
    desc: 'Awarded by Captain Garrick for securing Oldwood. +12 hitpoints, +5% move speed, +2% critical chance.',
  });
  addGear({
    id: 'amulet_slayer', name: "Slayer's Talisman", short: "SLAYER'S TALISMAN", cat: 'armor', slot: 'neck',
    tier: 'mithril', rarity: 'rare', value: 1100, weight: 0.4, icon: 'amulet', reqs: {},
    unique: true, stats: { bonusHp: 16, prayerBonus: 1, meleeDamageMul: 0.05, magicDamageMul: 0.05, rangedDamageMul: 0.05 },
    desc: 'A silver fang pendant blessed by the Order. +16 hitpoints, +1 prayer, +5% melee, magic and ranged damage.',
  });
  addGear({
    id: 'cape_quest', name: "Adventurer's Cloak", short: "ADVENTURER'S CLOAK", cat: 'armor', slot: 'cape',
    tier: 'rune', rarity: 'epic', value: 2600, weight: 0.8, icon: 'cape', reqs: {},
    unique: true, stats: { bonusHp: 26, dr: 0.06, prayerBonus: 2, moveSpeedMul: 0.06 },
    desc: 'Woven with the crest of Haven Crossing for master questers. +26 hitpoints, 6% damage resistance, +2 prayer, +6% move speed.',
  });
  addGear({
    id: 'blade_cryptbane', name: 'Cryptbane Silverblade', short: 'CRYPTBANE', cat: 'weapon', kind: 'melee', slot: 'weapon',
    tier: 'adamant', rarity: 'epic', value: 3200, weight: 3.6, icon: 'scimitar', reqs: { attack: 15 },
    unique: true, stats: { damage: 56, fireRate: 1.85, reach: 106, arc: 0.88, manaPool: 35, manaRegen: 8.5, kick: 1.3, glow: '#9fe6ff', noise: 240, knock: 145, critChance: 0.06, critMult: 0.18 },
    desc: 'A silver-inlaid quest blade forged to cleave warlords and the undead. 56 damage at 1.85/s, 106 reach. Requires Attack 15.',
  });
  addGear({
    id: 'helm_slayer', name: 'Slayer Helm', short: 'SLAYER HELM', cat: 'armor', slot: 'head',
    tier: 'adamant', rarity: 'epic', value: 2400, weight: 1.3, icon: 'helm', reqs: { defence: 10 },
    unique: true, slayerBonus: 0.15, stats: { bonusHp: 32, dr: 0.08, meleeDamageMul: 0.06, magicDamageMul: 0.06, rangedDamageMul: 0.06 },
    desc: 'Forged by Slayer Master Vael. +32 hitpoints, 8% damage resistance, +6% all damage, and +15% bonus damage against your active Slayer task. Requires Defence 10.',
  });
  addGear({
    id: 'boots_sky', name: 'Skystrider Boots', short: 'SKYSTRIDER BOOTS', cat: 'armor', slot: 'boots',
    tier: 'ranger', rarity: 'epic', value: 2400, weight: 0.6, icon: 'boots', reqs: { agility: 15 },
    unique: true, stats: { bonusHp: 18, dr: 0.04, moveSpeedMul: 0.10, prayerBonus: 1 },
    desc: 'Cloud-stitched boots that lighten every stride. +18 hitpoints, 4% damage resistance, +1 prayer, +10% move speed. Requires Agility 15.',
  });

  // --- named set items (fixed rolls, set bonuses unlock as pieces are worn)
  function addSetPiece(spec) {
    addGear({
      id: spec.id, name: spec.name, short: spec.short, cat: 'armor', slot: spec.slot,
      tier: spec.tier, rarity: spec.rarity, value: spec.value, weight: spec.weight,
      icon: spec.icon, reqs: spec.reqs, setId: spec.setId, stats: spec.stats, desc: spec.desc,
    });
  }
  addSetPiece({ id: 'emberforge_helm', name: 'Emberforge Helm', short: 'EMBERFORGE HELM', slot: 'head', tier: 'adamant', rarity: 'epic', value: 1800, weight: 1.8, icon: 'helm', reqs: { defence: 18 }, setId: 'emberforge', stats: { bonusHp: 32, dr: 0.065, meleeAccuracy: 0.02 }, desc: 'Emberforge set piece. +32 hitpoints, 6.5% damage resistance, +2% melee accuracy. Requires Defence 18.' });
  addSetPiece({ id: 'emberforge_platebody', name: 'Emberforge Platebody', short: 'EMBERFORGE PLATE', slot: 'body', tier: 'adamant', rarity: 'epic', value: 3200, weight: 6.4, icon: 'plates', reqs: { defence: 18 }, setId: 'emberforge', stats: { bonusHp: 85, dr: 0.24, meleeDamageMul: 0.03 }, desc: 'Emberforge set piece. +85 hitpoints, 24% damage resistance, +3% melee damage. Requires Defence 18.' });
  addSetPiece({ id: 'emberforge_platelegs', name: 'Emberforge Platelegs', short: 'EMBERFORGE LEGS', slot: 'legs', tier: 'adamant', rarity: 'epic', value: 2400, weight: 4.0, icon: 'legs', reqs: { defence: 18 }, setId: 'emberforge', stats: { bonusHp: 55, dr: 0.12, meleeAccuracy: 0.01 }, desc: 'Emberforge set piece. +55 hitpoints, 12% damage resistance, +1% melee accuracy. Requires Defence 18.' });
  addSetPiece({ id: 'emberforge_gauntlets', name: 'Emberforge Gauntlets', short: 'EMBERFORGE GAUNT', slot: 'gloves', tier: 'adamant', rarity: 'epic', value: 1500, weight: 1.0, icon: 'gloves', reqs: { defence: 18 }, setId: 'emberforge', stats: { bonusHp: 20, dr: 0.04, meleeDamageMul: 0.02, meleeAccuracy: 0.01 }, desc: 'Emberforge set piece. +20 hitpoints, 4% damage resistance, +2% melee damage, +1% melee accuracy. Requires Defence 18.' });
  addSetPiece({ id: 'emberforge_boots', name: 'Emberforge Boots', short: 'EMBERFORGE BOOTS', slot: 'boots', tier: 'adamant', rarity: 'epic', value: 1600, weight: 1.2, icon: 'boots', reqs: { defence: 18 }, setId: 'emberforge', stats: { bonusHp: 24, dr: 0.04 }, desc: 'Emberforge set piece. +24 hitpoints, 4% damage resistance. Requires Defence 18.' });
  addSetPiece({ id: 'astral_concord_hood', name: 'Astral Concord Hood', short: 'CONCORD HOOD', slot: 'head', tier: 'astral', rarity: 'epic', value: 2600, weight: 1.2, icon: 'hood', reqs: { magic: 28 }, setId: 'astral_concord', stats: { manaBonus: 20, manaRegenBonus: 0.8, magicAccuracy: 0.03, bonusHp: 10 }, desc: 'Astral Concord set piece. +20 mana pool, +0.8 mana regen, +3% magic accuracy, +10 hitpoints. Requires Magic 28.' });
  addSetPiece({ id: 'astral_concord_robe', name: 'Astral Concord Robe', short: 'CONCORD ROBE', slot: 'body', tier: 'astral', rarity: 'epic', value: 3600, weight: 3.0, icon: 'robe', reqs: { magic: 28 }, setId: 'astral_concord', stats: { manaBonus: 45, manaRegenBonus: 1.2, magicDamageMul: 0.03, bonusHp: 20 }, desc: 'Astral Concord set piece. +45 mana pool, +1.2 mana regen, +3% magic damage, +20 hitpoints. Requires Magic 28.' });
  addSetPiece({ id: 'astral_concord_legs', name: 'Astral Concord Robe Leggings', short: 'CONCORD LEGS', slot: 'legs', tier: 'astral', rarity: 'epic', value: 2800, weight: 2.2, icon: 'legs', reqs: { magic: 28 }, setId: 'astral_concord', stats: { manaBonus: 30, manaRegenBonus: 0.8, bonusHp: 15, dr: 0.05 }, desc: 'Astral Concord set piece. +30 mana pool, +0.8 mana regen, +15 hitpoints, 5% damage resistance. Requires Magic 28.' });
  addSetPiece({ id: 'astral_concord_gloves', name: 'Astral Concord Gloves', short: 'CONCORD GLOVES', slot: 'gloves', tier: 'astral', rarity: 'epic', value: 1700, weight: 0.8, icon: 'gloves', reqs: { magic: 28 }, setId: 'astral_concord', stats: { manaBonus: 16, manaRegenBonus: 0.6, magicAccuracy: 0.02 }, desc: 'Astral Concord set piece. +16 mana pool, +0.6 mana regen, +2% magic accuracy. Requires Magic 28.' });
  addSetPiece({ id: 'astral_concord_boots', name: 'Astral Concord Boots', short: 'CONCORD BOOTS', slot: 'boots', tier: 'astral', rarity: 'epic', value: 1700, weight: 0.9, icon: 'boots', reqs: { magic: 28 }, setId: 'astral_concord', stats: { manaBonus: 18, manaRegenBonus: 0.6, bonusHp: 8 }, desc: 'Astral Concord set piece. +18 mana pool, +0.6 mana regen, +8 hitpoints. Requires Magic 28.' });
  addSetPiece({ id: 'silverwood_coif', name: 'Silverwood Coif', short: 'SILVERWOOD COIF', slot: 'head', tier: 'ranger', rarity: 'epic', value: 2600, weight: 1.0, icon: 'helm', reqs: { ranged: 28 }, setId: 'silverwood_ranger', stats: { bonusHp: 30, dr: 0.06, rangedAccuracy: 0.03 }, desc: 'Silverwood Ranger set piece. +30 hitpoints, 6% damage resistance, +3% ranged accuracy. Requires Ranged 28.' });
  addSetPiece({ id: 'silverwood_jerkin', name: 'Silverwood Jerkin', short: 'SILVERWOOD JERKIN', slot: 'body', tier: 'ranger', rarity: 'epic', value: 3600, weight: 2.6, icon: 'vest', reqs: { ranged: 28 }, setId: 'silverwood_ranger', stats: { bonusHp: 70, dr: 0.16, rangedDamageMul: 0.04, rangedAccuracy: 0.02 }, desc: 'Silverwood Ranger set piece. +70 hitpoints, 16% damage resistance, +4% ranged damage, +2% ranged accuracy. Requires Ranged 28.' });
  addSetPiece({ id: 'silverwood_chaps', name: 'Silverwood Chaps', short: 'SILVERWOOD CHAPS', slot: 'legs', tier: 'ranger', rarity: 'epic', value: 2800, weight: 2.0, icon: 'legs', reqs: { ranged: 28 }, setId: 'silverwood_ranger', stats: { bonusHp: 45, dr: 0.10, rangedAccuracy: 0.02 }, desc: 'Silverwood Ranger set piece. +45 hitpoints, 10% damage resistance, +2% ranged accuracy. Requires Ranged 28.' });
  addSetPiece({ id: 'silverwood_bracers', name: 'Silverwood Bracers', short: 'SILVERWOOD BRACERS', slot: 'gloves', tier: 'ranger', rarity: 'epic', value: 1700, weight: 0.7, icon: 'gloves', reqs: { ranged: 28 }, setId: 'silverwood_ranger', stats: { bonusHp: 18, dr: 0.03, rangedDamageMul: 0.03, critChance: 0.02 }, desc: 'Silverwood Ranger set piece. +18 hitpoints, 3% damage resistance, +3% ranged damage, +2% crit chance. Requires Ranged 28.' });
  addSetPiece({ id: 'silverwood_boots', name: 'Silverwood Boots', short: 'SILVERWOOD BOOTS', slot: 'boots', tier: 'ranger', rarity: 'epic', value: 1700, weight: 0.8, icon: 'boots', reqs: { ranged: 28 }, setId: 'silverwood_ranger', stats: { bonusHp: 22, dr: 0.04, rangedAccuracy: 0.02 }, desc: 'Silverwood Ranger set piece. +22 hitpoints, 4% damage resistance, +2% ranged accuracy. Requires Ranged 28.' });
  addSetPiece({ id: 'wyrmward_helm', name: 'Wyrmward Helm', short: 'WYRMWARD HELM', slot: 'head', tier: 'dragon', rarity: 'legendary', value: 5200, weight: 2.4, icon: 'helm', reqs: { defence: 40 }, setId: 'wyrmward', stats: { bonusHp: 50, dr: 0.10, meleeAccuracy: 0.02, prayerBonus: 1 }, desc: 'Wyrmward set piece. +50 hitpoints, 10% damage resistance, +2% melee accuracy, +1 prayer. Requires Defence 40.' });
  addSetPiece({ id: 'wyrmward_platebody', name: 'Wyrmward Platebody', short: 'WYRMWARD PLATE', slot: 'body', tier: 'dragon', rarity: 'legendary', value: 9000, weight: 8.0, icon: 'plates', reqs: { defence: 40 }, setId: 'wyrmward', stats: { bonusHp: 130, dr: 0.36, meleeDamageMul: 0.04 }, desc: 'Wyrmward set piece. +130 hitpoints, 36% damage resistance, +4% melee damage. Requires Defence 40.' });
  addSetPiece({ id: 'wyrmward_platelegs', name: 'Wyrmward Platelegs', short: 'WYRMWARD LEGS', slot: 'legs', tier: 'dragon', rarity: 'legendary', value: 6800, weight: 5.2, icon: 'legs', reqs: { defence: 40 }, setId: 'wyrmward', stats: { bonusHp: 85, dr: 0.19, meleeAccuracy: 0.02 }, desc: 'Wyrmward set piece. +85 hitpoints, 19% damage resistance, +2% melee accuracy. Requires Defence 40.' });
  addSetPiece({ id: 'wyrmward_shield', name: 'Wyrmward Shield', short: 'WYRMWARD SHIELD', slot: 'shield', tier: 'dragon', rarity: 'legendary', value: 6200, weight: 4.0, icon: 'shield', reqs: { defence: 40 }, setId: 'wyrmward', stats: { bonusHp: 65, dr: 0.24, prayerBonus: 1 }, desc: 'Wyrmward set piece. +65 hitpoints, 24% damage resistance, +1 prayer. Requires Defence 40.' });
  addSetPiece({ id: 'wyrmward_boots', name: 'Wyrmward Boots', short: 'WYRMWARD BOOTS', slot: 'boots', tier: 'dragon', rarity: 'legendary', value: 4200, weight: 1.6, icon: 'boots', reqs: { defence: 40 }, setId: 'wyrmward', stats: { bonusHp: 38, dr: 0.08 }, desc: 'Wyrmward set piece. +38 hitpoints, 8% damage resistance. Requires Defence 40.' });

  // ---- affix variants: `base~affix` ids for weapons and armor
  const AFFIX_VARIANTS = {};
  const BASE_IDS = Object.keys(ITEMS).slice();
  function round2(n) { return Math.round(n * 100) / 100; }

  for (let b = 0; b < BASE_IDS.length; b++) {
    const base = ITEMS[BASE_IDS[b]];
    if (base.cat !== 'weapon' && base.cat !== 'armor') continue;
    if (base.unique || base.setId) continue;
    const pool = RS.AFFIXES[base.cat];
    if (!pool) continue;
    const ids = [];
    for (let a = 0; a < pool.length; a++) {
      const affix = pool[a];
      const def = {};
      for (const k in base) def[k] = base[k];
      def.id = base.id + '~' + affix.id;
      def.base = base.id;
      def.affix = affix.id;
      def.affixName = affix.name;
      def.affixDesc = affix.desc;
      def.name = affix.name + ' ' + base.name;
      def.short = (affix.short || affix.name) + ' ' + (base.short || base.name);
      def.value = Math.round(base.value * 1.35);
      const m = affix.mods || {};
      for (const key in m) {
        const val = m[key];
        if (!isFinite(val)) continue;
        if (key === 'damage') { if (base.damage) def.damage = Math.round(base.damage * (1 + val) * 10) / 10; }
        else if (key === 'fireRate') { if (base.fireRate) def.fireRate = round2(base.fireRate * (1 + val)); }
        else if (key === 'manaCost') { if (base.manaCost !== undefined) def.manaCost = Math.max(0.4, round2(base.manaCost * (1 + val))); }
        else if (key === 'manaRegen') { if (base.manaRegen) def.manaRegen = round2(base.manaRegen * (1 + val)); }
        else if (key === 'spread') { if (base.spread !== undefined) def.spread = Math.max(0.004, round2(base.spread * (1 + val))); }
        else if (key === 'dr') def.dr = Math.min(0.72, round2((base.dr || 0) + val));
        else if (key === 'critChance') def.critChance = Math.min(0.75, round2((base.critChance || 0) + val));
        else if (key === 'critMult') def.critMult = round2((base.critMult || 0) + val);
        else def[key] = round2((base[key] || 0) + val);
      }
      def.desc = base.desc + ' ' + affix.desc + '.';
      ITEMS[def.id] = def;
      ids.push(def.id);
    }
    AFFIX_VARIANTS[base.id] = ids;
  }

  Object.keys(ITEMS).forEach(function (id) {
    const it = ITEMS[id];
    it.id = id;
    if (!it.icon) it.icon = it.base ? ITEMS[it.base].icon : id;
  });

  // ---- shared gear stat formatting (used by the item sheet and equipment screen)
  const GEAR_STAT_ROWS = [
    ['bonusHp', 'Hitpoints', function (v) { return '+' + v; }],
    ['dr', 'Damage resistance', function (v) { return pctStr(v); }],
    ['manaBonus', 'Mana pool', function (v) { return '+' + v; }],
    ['manaRegenBonus', 'Mana regen', function (v) { return '+' + (Math.round(v * 10) / 10) + ' /s'; }],
    ['prayerBonus', 'Prayer', function (v) { return '+' + v; }],
    ['meleeDamageMul', 'Melee damage', function (v) { return '+' + pctStr(v); }],
    ['magicDamageMul', 'Magic damage', function (v) { return '+' + pctStr(v); }],
    ['rangedDamageMul', 'Ranged damage', function (v) { return '+' + pctStr(v); }],
    ['meleeAccuracy', 'Melee accuracy', function (v) { return '+' + pctStr(v); }],
    ['magicAccuracy', 'Magic accuracy', function (v) { return '+' + pctStr(v); }],
    ['rangedAccuracy', 'Ranged accuracy', function (v) { return '+' + pctStr(v); }],
    ['critChance', 'Critical chance', function (v) { return '+' + pctStr(v); }],
    ['critMult', 'Critical damage', function (v) { return '+' + pctStr(v); }],
    ['meleeSpeedMul', 'Swing speed', function (v) { return '+' + pctStr(v); }],
    ['magicSpeedMul', 'Cast speed', function (v) { return '+' + pctStr(v); }],
    ['rangedSpeedMul', 'Shot speed', function (v) { return '+' + pctStr(v); }],
    ['manaCostReduction', 'Mana cost', function (v) { return '-' + pctStr(v); }],
    ['moveSpeedMul', 'Move speed', function (v) { return '+' + pctStr(v); }],
  ];

  function gearSummary(def) {
    const parts = [];
    for (let i = 0; i < GEAR_STAT_ROWS.length; i++) {
      const row = GEAR_STAT_ROWS[i];
      const v = def[row[0]];
      if (typeof v === 'number' && v > 0) parts.push(row[1].toUpperCase() + ' ' + row[2](v));
    }
    if (!parts.length) return RS.RARITY[def.rarity].name + ' gear';
    return parts.slice(0, 3).join(' · ');
  }

  RS.Items = {
    get: function (id) { return ITEMS[id] || null; },
    all: function () { return ITEMS; },
    baseId: function (id) {
      const it = ITEMS[id];
      return it && it.base ? it.base : id;
    },
    variantsFor: function (baseId) { return AFFIX_VARIANTS[baseId] || []; },
    randomAffixVariant: function (baseId, rng) {
      const list = AFFIX_VARIANTS[baseId];
      if (!list || !list.length) return null;
      return list[Math.floor(rng() * list.length)];
    },
    rarity: function (id) {
      const it = ITEMS[id];
      return RS.RARITY[it ? it.rarity : 'common'] || RS.RARITY.common;
    },
    icon: function (id, cls) {
      const it = ITEMS[id];
      const name = (it && it.icon) || id;
      if (name === 'rune_nature') {
        return '<svg class="ico-svg' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' +
          '<circle cx="12" cy="12" r="9.5" fill="#2c3532" stroke="#6ee7a8" stroke-width="1.6"/>' +
          '<circle cx="12" cy="12" r="7.2" fill="#183d29"/>' +
          '<path d="M12 6.2c-2.5 0-4.2 1.8-4.2 3.9 0 1.8 1.2 3.1 2.8 3.5V17h2.8v-3.4c1.6-.4 2.8-1.7 2.8-3.5 0-2.1-1.7-3.9-4.2-3.9z" fill="#5ff29b"/>' +
          '<rect x="11.1" y="13" width="1.8" height="4.8" rx="0.6" fill="#d8ffdf"/>' +
          '</svg>';
      }
      return RS.Icons.svg(ICONS[name] ? name : 'crate', cls);
    },
    bankCategory: function (def) {
      if (!def) return 'material';
      if (def.cat === 'weapon') return 'weapon';
      if (def.cat === 'armor') return 'armor';
      if (def.cat === 'ammo' || (def.id && def.id.indexOf('rune_') === 0)) return 'magic';
      if (def.cat === 'consumable') return 'consumable';
      if (def.id === 'coins' || def.id === 'key' || def.id === 'soul_gem' || def.id === 'rare_core' || def.id === 'void_core') return 'valuable';
      return 'material';
    },
    catLabel: function (def) {
      switch (def.cat) {
        case 'material': return 'Material';
        case 'consumable': return 'Consumable';
        case 'tool': return 'Gathering Tool';
        case 'weapon': return 'Weapon';
        case 'armor': return 'Armour';
        case 'ammo': return 'Ammo';
      }
      return 'Item';
    },
    kindLabel: function (def) {
      if (def.cat !== 'weapon') return '';
      if (def.kind === 'magic') return 'Spell';
      if (def.kind === 'melee') return 'Melee';
      if (def.kind === 'ranged') return 'Ranged';
      return 'Weapon';
    },
    spellName: function (def) {
      const sp = def && def.spell ? RS.SPELLS[def.spell] : null;
      return sp ? sp.name : '';
    },
    fmtValue: function (n) {
      const v = Math.max(0, Math.round(n || 0));
      return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' gp';
    },
    fmtWeight: function (w) {
      return (Math.round(w * 10) / 10).toFixed(1) + ' kg';
    },
    // Teleport tabs: short list summary + readable destination for the detail sheet.
    teleportSummary: function (tp) {
      if (tp === 'tele_haven') return 'TELEPORT · REGION';
      if (tp === 'tele_shrine') return 'TELEPORT · WAYSTONE';
      if (tp === 'tele_gate') return 'TELEPORT · GATE';
      return 'TELEPORT';
    },
    teleportLabel: function (tp) {
      if (tp === 'tele_haven') return 'Current region safe start';
      if (tp === 'tele_shrine') return 'Farthest local Waystone Shrine';
      if (tp === 'tele_gate') return 'Nearest open extraction gate';
      return 'Waystone';
    },
    // Short stat line used in lists / slots.
    summary: function (def) {
      if (def.cat === 'weapon') {
        const dmg = def.bolts ? def.damage + '×' + def.bolts : String(def.damage);
        if (def.kind === 'melee') return 'DMG ' + dmg + ' · ' + def.fireRate + '/s · MELEE';
        return 'DMG ' + dmg + ' · ' + def.fireRate + '/s' +
          (typeof def.manaPool === 'number' ? ' · MANA ' + def.manaPool : ' · RANGED');
      }
      if (def.cat === 'armor') return gearSummary(def);
      if (def.cat === 'ammo') return gearSummary(def);
      if (def.cat === 'consumable') {
        const parts = [];
        if (def.heal) parts.push('HEALS ' + def.heal);
        if (def.restoreMana) parts.push('+' + def.restoreMana + ' MANA');
        if (def.restorePrayer) parts.push('+' + def.restorePrayer + ' PRAYER');
        if (def.restoreStamina) parts.push('+' + def.restoreStamina + ' STAMINA');
        if (def.teleport) parts.push(RS.Items.teleportSummary(def.teleport));
        if (def.slot) {
          const gs = gearSummary(def);
          if (gs && gs !== RS.RARITY[def.rarity].name + ' gear') parts.push(gs);
        }
        return parts.join(' · ') || 'Consumable';
      }
      if (def.id === 'coins') return 'Currency';
      if (def.id === 'key') return 'Opens locked chests & vaults';
      return RS.RARITY[def.rarity].name + ' material';
    },
    // Detail stat rows for the item sheet.
    stats: function (def) {
      const rows = [];
      if (def.cat === 'weapon') {
        rows.push(['Damage', def.bolts ? def.damage + ' × ' + def.bolts + ' bolts' : String(def.damage)]);
        // Bows are ranged attacks, not spells: match the equipment compare labels.
        const rateLabel = def.kind === 'melee' ? 'Swing rate'
          : (def.kind === 'ranged' ? 'Attack rate' : 'Cast rate');
        rows.push([rateLabel, def.fireRate + ' / s']);
        if (def.kind === 'melee') {
          rows.push(['Reach', (def.reach / 16).toFixed(1) + ' m']);
          rows.push(['Knockback', String(def.knock || 0)]);
        } else {
          // Combat gates every non-melee attack on mana and deducts def.manaCost per
          // shot (updatePlayerWeapon LOW MANA + castPlayerAttack), so bows genuinely
          // spend mana: keep the real rows and only drop the spell-only framing.
          if (def.kind === 'magic') {
            if (typeof def.manaCost === 'number') rows.push(['Mana cost', def.manaCost + ' / cast']);
            if (typeof def.manaPool === 'number') rows.push(['Mana pool', String(def.manaPool)]);
            if (typeof def.manaRegen === 'number') rows.push(['Mana regen', def.manaRegen + ' / s']);
            rows.push(['Spell', RS.Items.spellName(def) || '—']);
          } else {
            if (typeof def.manaCost === 'number') rows.push(['Mana cost', def.manaCost + ' / shot']);
            if (typeof def.manaPool === 'number') rows.push(['Mana pool', String(def.manaPool)]);
            if (typeof def.manaRegen === 'number') rows.push(['Mana regen', def.manaRegen + ' / s']);
            if (def.spell) {
              const proj = RS.Items.spellName(def);
              if (proj) rows.push(['Projectile', proj]);
            }
          }
          rows.push(['Range', def.range >= 1400 ? 'Long' : (def.range >= 900 ? 'Medium' : 'Short')]);
        }
        if (def.pierce) rows.push(['Trait', 'Pierces ' + def.pierce + ' target' + (def.pierce > 1 ? 's' : '')]);
        if (def.mk) rows.push(['Variant', 'Mk ' + def.mk + ' upgrade']);
        if (def.affix) rows.push(['Affix', def.affixName + ' — ' + def.affixDesc]);
        for (let i = 0; i < GEAR_STAT_ROWS.length; i++) {
          const row = GEAR_STAT_ROWS[i];
          const v = def[row[0]];
          if (typeof v === 'number' && v > 0) rows.push([row[1], row[2](v)]);
        }
        if (RS.Accuracy && RS.Accuracy.itemStyleRows) {
          const srows = RS.Accuracy.itemStyleRows(def);
          for (let si = 0; si < srows.length; si++) rows.push(srows[si]);
        }
        if (def.setId && RS.SETS[def.setId]) rows.push(['Set', RS.SETS[def.setId].name]);
        if (def.unique) rows.push(['Unique', 'Relic roll — no affix variant']);
      } else if (def.cat === 'armor' || def.cat === 'ammo') {
        for (let i = 0; i < GEAR_STAT_ROWS.length; i++) {
          const row = GEAR_STAT_ROWS[i];
          const v = def[row[0]];
          if (typeof v === 'number' && v > 0) rows.push([row[1], row[2](v)]);
        }
        if (RS.Accuracy && RS.Accuracy.itemStyleRows) {
          const srows = RS.Accuracy.itemStyleRows(def);
          for (let si = 0; si < srows.length; si++) rows.push(srows[si]);
        }
        if (def.affix) rows.push(['Affix', def.affixName + ' — ' + def.affixDesc]);
        if (def.setId && RS.SETS[def.setId]) rows.push(['Set', RS.SETS[def.setId].name]);
        if (def.unique) rows.push(['Unique', 'Relic roll — no affix variant']);
      } else if (def.cat === 'consumable') {
        if (def.heal) rows.push(['Restores', def.heal + ' hitpoints']);
        if (def.restoreMana) rows.push(['Restores', def.restoreMana + ' mana']);
        if (def.restorePrayer) rows.push(['Restores', def.restorePrayer + ' prayer']);
        if (def.restoreStamina) rows.push(['Restores', def.restoreStamina + ' stamina']);
        if (def.teleport) rows.push(['Teleport', RS.Items.teleportLabel(def.teleport)]);
        for (let i = 0; i < GEAR_STAT_ROWS.length; i++) {
          const row = GEAR_STAT_ROWS[i];
          const v = def[row[0]];
          if (typeof v === 'number' && v > 0) rows.push([row[1], row[2](v)]);
        }
        if (def.teleport) rows.push(['Use', 'In raid: tap Use in your backpack']);
        else if (def.heal) rows.push(['Use', 'In raid: H key / HEAL · or backpack']);
        else rows.push(['Use', 'In raid: tap Use in your backpack']);
      } else if (def.id === 'coins') {
        rows.push(['Type', 'Currency']);
      } else {
        rows.push(['Type', 'Crafting material']);
      }
      if (RS.Alchemy && RS.Alchemy.alchValue) {
        const av = RS.Alchemy.alchValue(def);
        if (av > 0) rows.push(['High Alch', RS.Items.fmtValue(av) + ' (1 Nature Rune)']);
      }
      return rows;
    },
  };
})();

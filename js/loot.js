// Raidscape — loot tables, world containers, search interaction and the raid inventory.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;
  const T = RS.TILE;

  const PACK_SLOTS = 28;
  const PACK_WEIGHT = 72;      // kg
  const INTERACT_REACH = 74;   // px from the player to the edge of a container
  // Area looting reach: an opened corpse/ground pile may be aggregated from up
  // to twice the single-pile interaction distance (edge-to-edge), so one tap on
  // a nearby remains pile covers the looter's immediate surroundings without
  // turning into a cross-map vacuum.
  const AREA_LOOT_RADIUS = INTERACT_REACH * 2;
  const DROP_SEARCH_TIME = 0.5;

  // ------------------------------------------------------------ containers
  const CONTAINER_TYPES = {
    crate:  { name: 'Reliquary Chest',  icon: 'crate',    searchTime: 0.9,  w: 46, h: 38, r: 25, solid: true },
    locker: { name: 'Vault Coffer',     icon: 'locker',   searchTime: 1.15, w: 34, h: 40, r: 23, solid: true },
    wreck:  { name: 'Crystal Shrine',   icon: 'wreckIco', searchTime: 1.5, w: 58, h: 44, r: 31, solid: true },
    drop:   { name: 'Remains Pile',     icon: 'pile',     searchTime: DROP_SEARCH_TIME, w: 30, h: 30, r: 16, solid: false },
    // Smashable props: broken by weapon swings, spells and abilities rather
    // than searched. They stand solid until smashed and sometimes burst loot.
    barrel:   { name: 'Oak Barrel',   icon: 'barrel',   searchTime: 0,    w: 28, h: 34, r: 20, solid: true,  breakable: true, smashHp: 1 },
    cratebox: { name: 'Wooden Crate', icon: 'woodcrate', searchTime: 0,   w: 36, h: 28, r: 22, solid: true,  breakable: true, smashHp: 1 },
    // A hidden key stash found on the map (or dropped when a camp is cleared).
    keycache: { name: 'Hidden Key Stash', icon: 'key',   searchTime: 0.45, w: 24, h: 24, r: 18, solid: false, keyCache: true },
    // Lore journals left in abandoned camps, ruin yards and villages. Reading
    // one shows a short note about the Woods and awards XP the first time.
    journal: { name: 'Tattered Journal', icon: 'journal', searchTime: 0,    w: 26, h: 30, r: 15, solid: false, journal: true },
  };

  // Crystal Shrine buffs. The shrine's seed picks one deterministically, so a
  // given shrine always offers the same boon. Buffs are temporary; the HUD
  // shows the active buff and a countdown bar while it lasts.
  const SHRINE_BUFFS = [
    { id: 'swift',      name: 'Swift Step',      kind: 'speed',  icon: 'bolt',   color: '#ffd166', desc: '+25% movement speed',        dur: 50 },
    { id: 'wrath',      name: 'Crystal Wrath',   kind: 'damage', icon: 'sword',  color: '#ff8a4c', desc: '+25% damage dealt',          dur: 45 },
    { id: 'attunement', name: 'Mana Attunement', kind: 'mana',   icon: 'mana',   color: '#62c6ff', desc: 'Mana regen doubled',         dur: 60 },
    { id: 'ward',       name: 'Crystal Ward',    kind: 'shield', icon: 'shield', color: '#8fe6ff', desc: 'Absorbs 40 damage',          dur: 90, shield: 40 },
  ];

  function shrineBuffFor(con) {
    const idx = ((con.seed >>> 0) % SHRINE_BUFFS.length);
    return SHRINE_BUFFS[idx] || SHRINE_BUFFS[0];
  }

  // Lore journals: short OSRS-style scraps about the Whispering Woods. Each is
  // read once for XP (persisted in the save's `lore` map).
  const LORE_NOTES = [
    { id: 'wayfarer', title: 'The Wayfarer\'s Journal', source: 'Drop Clearing', xp: 20,
      text: 'First night in the Whispering Woods, and already the old road has forgotten my name. The raiders here light stone-ring campfires and swear the flames keep the wild things at bay; I believe them, for nothing crept near the embers. If you find a crystal shrine half-buried in moss, wake it. The old wards still listen.' },
    { id: 'mossback', title: 'Mossback Camp Notes', source: 'Mossback Camp', xp: 24,
      text: 'Three days camped under the grey eaves of Mossback and still no sign of the keep\'s gold. The moss grows thicker with every mile west, swallowing the old flagstones. A word to the wise: rest by the fire before pushing deeper. The woods are quieter than they look, and the quiet is a trap.' },
    { id: 'emberdeep', title: 'Emberdeep Ledger', source: 'Emberdeep Camp', xp: 26,
      text: 'Forty crates of forge-ash hauled out of Emberdeep before the cultists drove us off. The yard fires burn blue at dusk and the earth smells of hot iron. Down here the loot is richer, but so are the guardians. Bring a key, or expect a locked coffer.' },
    { id: 'bloodfen', title: 'Bloodfen Hunter\'s Notes', source: 'Bloodfen Camp', xp: 26,
      text: 'Bloodfen is shallow red pools and broken fences. The beasts patrol in packs and never travel alone, and they lose heart once the trail leaves their own ground. Cut the pack leader first and the rest scatter into the reeds. Do not linger past the gate lights after dusk.' },
    { id: 'mirefen', title: 'Mirefen Herbalist\'s Note', source: 'Mirefen Camp', xp: 24,
      text: 'The mud here drinks a walker\'s strength; even monsters slow to a crawl in the Mirebog. Gather herbs where the water stands still, and keep a campfire between you and the fen. The old folk say the Woods remember every traveller who rests by the flame.' },
    { id: 'ruin_plaque', title: 'A Weathered Yard Plaque', source: 'The Ossuary', xp: 28,
      text: 'Here stood the keep\'s quiet yard, where masons laid every stone by hand and carved old wards into the lintels. The walls fell to moss and rumour, yet the flagstones still hold a little of the keep\'s warmth. Looters who respect the ruins find their coffers open.' },
    { id: 'ruin_tower', title: 'A Wizard\'s Marginalia', source: 'Wizard Tower', xp: 30,
      text: 'From this tower the wardens watched the lanes and the long dark of the Woods. I write this on the last page of my ledger: the crystal shrines are older than the keep itself. Whoever wakes one may borrow its strength, though the loan is brief.' },
    { id: 'ruin_mill', title: 'The Miller\'s Last Entry', source: 'Haunted Mill', xp: 28,
      text: 'The mill wheels turned on the river\'s patience for sixty summers, feeding the hamlets and the keep alike. When the foundations cracked, the river took the grain and the stones sank into moss. I left these notes on the yard\'s sill for whoever comes to rebuild.' },
    { id: 'ruin_chapel', title: 'A Chapel Vow', source: 'Ruined Chapel', xp: 30,
      text: 'We vow to keep a fire lit in this chapel yard, for travellers come weary from the deep Woods and need a place to rest. The campfire beside the broken wall is older than any prayer carved here. Stand near it and you will heal; the wild things will not follow you onto it.' },
    { id: 'ruin_reliquary', title: 'Reliquary Index', source: 'Reliquary', xp: 32,
      text: 'Every relic kept here was bound with the same ward: a pale crystal no larger than a thumb, humming when the wind changes. The keep\'s scholars believed shrines and reliquaries were twin halves of one blessing. Never leave a vault sealed if you can find the key.' },
    { id: 'lumber_village', title: 'Lumber Village Notice', source: 'Lumber Village', xp: 22,
      text: 'Notice to travellers passing Lumber Village: the timber crews have gone west, but the village campfire still burns. Take a moment by the flame before entering the Woods. Barrels and crates are stacked beside the huts, and the old field journal lies near the square.' },
    { id: 'stilt_village', title: 'A Fisherman\'s Note', source: 'Stilt Village', xp: 22,
      text: 'Stilt Village rides the river\'s southern reach, where reeds hold the huts up and fog keeps the fishermen in. The Silverwater lake lies far to the east, but the fishing spots here run full of silver-fin. Leave a note if you pass; the next traveller will thank you.' },
    // Veilbound: Lost Archivist clue. Optional Haven Crypts floor-two page;
    // xp 0 — the note is a clue, never a second XP source.
    { id: 'veil_archivist_page', title: 'Archivist\'s Last Page', source: 'Haven Crypts', xp: 0,
      text: 'If this page finds you, the Archivist\'s vigil is ended and the crypt ledger is closed. I leave it in the gallery alcove where no ward disturbs it. Two wards keep the vault\'s rhythm and you must read them, not fight them: the Echo Ward swells slow and deep — cross only after its full swell passes; the Pulse Ward snaps quick and bright — move the moment its glow fades, never before. Time your steps to the wards and the gallery will carry you through unharmed. Hear me also on the way out: the hidden exit in the sanctum below is sealed until the guardian that guards it falls — no ward timing opens that seal, only victory over the boss. — V., last Archivist of the Veil' },
    // 34adv journal-clue vault chain: the earned Verdant lore journal. Its
    // first eligible read anchors a two-step trail at two exact physical places
    // in Verdant Hollow; the trail's final dig unseals the hidden lantern
    // vault whose single casket must be carried out, never banked remotely.
    { id: 'verdant_lantern_vault_journal', title: 'The Lantern-Keeper\'s Ledger', source: 'Verdant Hollow', xp: 30,
      text: 'They call the deep grove untamed, but every lantern I hung here had a place, and so do I. Two places only. First, the split bough where I lit my very first lantern — the grove has never forgotten it, and neither have I. Second, the sealed coffer at the hollow\'s heart, where I keep the last of the keeper\'s light. No key of iron opens that coffer; only the trail does. Walk it in order — shade, then vault — and dig where the ledger says, and what is sealed will be yours to carry into the sun. — O. Lantern-Keeper, Verdant Hollow' },
  ];
  const LORE_BY_ID = {};
  for (let li = 0; li < LORE_NOTES.length; li++) LORE_BY_ID[LORE_NOTES[li].id] = LORE_NOTES[li];

  // Breakable drop table: coins and potions dominate, with a little tier loot.
  // Empty barrels/crates just burst debris and smoke.
  const BREAKABLE_POTIONS = ['bandage', 'mana_potion', 'bandage', 'mana_potion', 'greater_mana', 'medkit', 'rune_fire', 'rune_frost', 'rune_storm', 'ether'];

  // Weighted tables per tier. Higher tiers hold rarer loot.
  const TABLES = {
    1: [
      ['coins', 24], ['scrap_metal', 28], ['wiring', 20], ['ore', 11], ['biogel', 11],
      ['bandage', 9], ['rune_fire', 8], ['rune_frost', 7], ['rune_nature', 4.5], ['mana_potion', 7],
      ['ether', 8], ['circuit', 4], ['medkit', 3], ['scimitar', 2.5],
      // bronze & starter-grade gear (immediately wearable at Lv 1)
      ['bronze_helm', 2.6], ['bronze_platebody', 2.4], ['bronze_platelegs', 2.4], ['bronze_shield', 2.4],
      ['bronze_gauntlets', 2.2], ['bronze_boots', 2.2], ['bronze_blade', 2.8],
      ['mystic_hood', 2.2], ['mystic_robe', 2.0], ['mystic_boots', 2.0], ['mystic_staff', 2.2],
      ['leather_coif', 2.2], ['leather_jerkin', 2.0], ['leather_chaps', 2.0], ['leather_boots', 2.0],
      ['wood_bow', 2.2], ['wood_arrows', 2.6], ['traveler_cape', 2.0],
      // occasional aspirational Lv 3 iron upgrades in early zones
      ['iron_blade', 0.55], ['iron_helm', 0.45], ['iron_platebody', 0.40], ['iron_shield', 0.45],
      ['scout_cape', 0.40], ['amulet_power', 0.40],
    ],
    2: [
      ['coins', 16], ['wiring', 14], ['ore', 13], ['ether', 12], ['scrap_metal', 9], ['biogel', 7],
      ['circuit', 11], ['coolant', 6], ['rune_storm', 6], ['rune_nature', 5.5], ['mana_potion', 8], ['greater_mana', 4],
      ['bandage', 8], ['medkit', 9], ['stim', 3],
      ['vest', 4], ['rig', 2], ['wand', 3], ['sword', 3], ['scimitar', 2.4], ['shortbow', 2.6], ['orb', 2],
      // iron gear (Lv 3 — core early-mid progression)
      ['iron_helm', 2.6], ['iron_platebody', 2.4], ['iron_platelegs', 2.4], ['iron_shield', 2.4],
      ['iron_gauntlets', 2.1], ['iron_boots', 2.1], ['iron_blade', 2.6], ['iron_arrows', 2.0],
      ['scout_cape', 1.8], ['amulet_power', 2.0], ['ring_luck', 1.8],
      // steel / arcane / studded (Lv 6–7 — aspirational upgrades in tier 2)
      ['steel_helm', 0.9], ['steel_platebody', 0.8], ['steel_blade', 0.9], ['steel_shield', 0.8],
      ['arcane_hood', 1.2], ['arcane_robe', 1.1], ['arcane_robelegs', 1.1], ['arcane_wand', 1.2],
      ['studded_coif', 1.2], ['studded_jerkin', 1.1], ['studded_chaps', 1.1], ['hunter_bow', 1.2],
      ['ring_sage', 0.8], ['ring_hawk', 0.8],
    ],
    3: [
      ['coins', 12], ['circuit', 16], ['coolant', 14], ['rare_core', 12], ['ether', 6],
      ['stim', 9], ['medkit', 8], ['greater_mana', 6], ['rune_void', 4], ['rune_storm', 5], ['rune_nature', 5],
      ['plates', 3], ['exo', 1.5], ['titan', 0.5],
      ['staff', 3.4], ['tome', 2], ['axe', 2], ['mace', 2], ['longbow', 2], ['wand_glacial', 2.0], ['orb_thunder', 1.6], ['bandage', 5],
      // steel (Lv 6) & mithril (Lv 12) core mid-zone gear
      ['steel_helm', 2.1], ['steel_platebody', 1.9], ['steel_platelegs', 1.9], ['steel_shield', 1.9],
      ['steel_gauntlets', 1.6], ['steel_boots', 1.6], ['steel_blade', 2.1],
      ['mithril_helm', 1.6], ['mithril_platebody', 1.4], ['mithril_platelegs', 1.4], ['mithril_shield', 1.4], ['mithril_blade', 1.5],
      // lunar / dragonhide (Lv 18) aspirational mid-late gear
      ['lunar_hood', 1.0], ['lunar_robe', 0.9], ['lunar_robelegs', 0.9], ['lunar_orb', 0.9], ['lunar_gloves', 0.8],
      ['dragonhide_coif', 1.0], ['dragonhide_jerkin', 0.9], ['dragonhide_chaps', 0.9], ['dragonhide_bow', 0.9],
      ['warden_cape', 1.2], ['amulet_glory', 1.0], ['amulet_arcane', 0.8], ['ring_might', 1.1],
      ['ring_sage', 0.9], ['ring_hawk', 0.9], ['ring_ward', 0.6],
      // set pieces start to appear in the deep
      ['emberforge_helm', 0.30], ['emberforge_platebody', 0.30], ['emberforge_gauntlets', 0.25],
      ['astral_concord_hood', 0.20], ['astral_concord_robe', 0.20],
      ['silverwood_coif', 0.25], ['silverwood_bracers', 0.25],
    ],
    4: [
      ['coins', 9], ['rare_core', 14], ['void_core', 6], ['rune_void', 8], ['rune_storm', 6], ['rune_nature', 4.5],
      ['greater_mana', 8], ['stim', 6], ['coolant', 8], ['circuit', 8],
      ['exo', 3], ['titan', 1.6], ['plates', 3],
      ['staff_inferno', 2.4], ['staff_void', 1.5], ['staff_tempest', 1.6], ['tome_ruin', 2], ['stormbow', 2],
      // adamant / rune / astral / ranger gear
      ['adamant_helm', 1.2], ['adamant_platebody', 1.0], ['adamant_platelegs', 1.0], ['adamant_shield', 1.0], ['adamant_blade', 1.1],
      ['rune_helm', 1.1], ['rune_platebody', 0.9], ['rune_platelegs', 0.9], ['rune_shield', 0.9], ['rune_blade', 1.0],
      ['rune_gauntlets', 0.9], ['rune_boots', 0.9], ['rune_arrows', 0.9],
      ['astral_hood', 1.1], ['astral_robe', 0.9], ['astral_robelegs', 0.9], ['astral_staff', 0.8], ['astral_gloves', 0.8], ['astral_boots', 0.8],
      ['ranger_coif', 1.1], ['ranger_jerkin', 0.9], ['ranger_chaps', 0.9], ['ranger_bow', 0.8], ['ranger_bracers', 0.8], ['ranger_boots', 0.8],
      ['seer_cape', 0.9], ['amulet_fury', 0.8], ['amulet_warden', 0.6], ['ring_ward', 0.9], ['dragonscale_cape', 0.6],
      // named set pieces
      ['emberforge_helm', 0.6], ['emberforge_platebody', 0.6], ['emberforge_platelegs', 0.6], ['emberforge_gauntlets', 0.6], ['emberforge_boots', 0.6],
      ['astral_concord_hood', 0.5], ['astral_concord_robe', 0.5], ['astral_concord_legs', 0.5], ['astral_concord_gloves', 0.5], ['astral_concord_boots', 0.5],
      ['silverwood_coif', 0.5], ['silverwood_jerkin', 0.5], ['silverwood_chaps', 0.5], ['silverwood_bracers', 0.5], ['silverwood_boots', 0.5],
      // dragon / elite / void tier gear (rare)
      ['dragon_helm', 0.25], ['dragon_platebody', 0.25], ['dragon_platelegs', 0.25], ['dragon_shield', 0.25], ['dragon_gauntlets', 0.2], ['dragon_boots', 0.2],
      ['dragon_blade', 0.25], ['dragon_arrows', 0.35],
      ['wyrmward_helm', 0.16], ['wyrmward_platebody', 0.18], ['wyrmward_platelegs', 0.16], ['wyrmward_shield', 0.16], ['wyrmward_boots', 0.14],
      ['elite_coif', 0.12], ['elite_jerkin', 0.12], ['elite_chaps', 0.12], ['elite_bow', 0.15], ['elite_boots', 0.12],
      ['void_hood', 0.10], ['void_robe', 0.10], ['void_robelegs', 0.10], ['void_orb', 0.14], ['void_boots', 0.10],
      // uniques (fixed relic rolls)
      ['ring_ashes', 0.25], ['ring_tide', 0.25], ['ring_hunt', 0.25], ['helm_warden', 0.2], ['shield_bastion', 0.2], ['boots_sky', 0.25],
      ['dragonfire_amulet', 0.12], ['bow_stormeye', 0.12], ['staff_archmage', 0.12], ['blade_oathbreaker', 0.12],
    ],
  };

  // Boss spoils: a guaranteed weapon/armour roll and a guaranteed rare core /
  // consumable roll on top of the tier-4 burst. Only boss kills use these.
  const BOSS_GEAR_TABLE = [
    ['staff_void', 3.2], ['titan', 2.8], ['staff_inferno', 3.0], ['staff_tempest', 3.0],
    ['stormbow', 3.0], ['exo', 2.6], ['tome_ruin', 2.2], ['orb_thunder', 1.8],
    ['plates', 2.0], ['wand_glacial', 1.5],
    // dragon / wyrmward / elite tier
    ['wyrmward_helm', 1.2], ['wyrmward_platebody', 1.6], ['wyrmward_platelegs', 1.2], ['wyrmward_shield', 1.2], ['wyrmward_boots', 1.0],
    ['dragon_blade', 1.6], ['dragon_platebody', 1.4], ['dragon_helm', 1.2], ['dragon_shield', 1.2], ['dragon_platelegs', 1.2], ['dragon_gauntlets', 1.0], ['dragon_boots', 1.0],
    ['void_orb', 1.2], ['elite_bow', 1.4], ['astral_staff', 1.6], ['ranger_bow', 1.8],
    ['rune_blade', 1.2], ['rune_platebody', 1.4], ['adamant_blade', 1.2], ['astral_robe', 1.2],
    // uniques
    ['dragonfire_amulet', 1.0], ['ring_ashes', 1.1], ['ring_tide', 1.1], ['ring_hunt', 1.1],
    ['helm_warden', 1.0], ['shield_bastion', 1.0], ['bow_stormeye', 0.9], ['staff_archmage', 0.9],
    ['blade_oathbreaker', 0.9], ['boots_sky', 1.0],
    // named set pieces
    ['emberforge_helm', 0.9], ['emberforge_platebody', 1.0], ['emberforge_platelegs', 0.9], ['emberforge_gauntlets', 0.8], ['emberforge_boots', 0.8],
    ['astral_concord_hood', 0.8], ['astral_concord_robe', 0.9], ['astral_concord_legs', 0.8], ['astral_concord_gloves', 0.7], ['astral_concord_boots', 0.7],
    ['silverwood_coif', 0.8], ['silverwood_jerkin', 0.9], ['silverwood_chaps', 0.8], ['silverwood_bracers', 0.7], ['silverwood_boots', 0.7],
    // ammo bundles
    ['rune_arrows', 0.8], ['dragon_arrows', 0.7],
  ];
  const BOSS_CORE_TABLE = [
    ['void_core', 2.4], ['rare_core', 2.6], ['soul_gem', 1.8], ['rune_void', 1.5],
    ['rune_storm', 1.4], ['greater_mana', 1.4], ['stim', 1.2], ['coolant', 1.2], ['circuit', 1.2],
  ];

  function pickWeighted(table, rng, weightMul) {
    let total = 0;
    for (let i = 0; i < table.length; i++) {
      total += table[i][1] * (weightMul ? weightMul(table[i][0]) : 1);
    }
    let r = rng() * total;
    for (let i = 0; i < table.length; i++) {
      const w = table[i][1] * (weightMul ? weightMul(table[i][0]) : 1);
      r -= w;
      if (r <= 0) return table[i][0];
    }
    return table[table.length - 1][0];
  }

  function mergeStack(list, id, count) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) { list[i].count += count; return; }
    }
    list.push({ id: id, count: count });
  }

  // 34loot-meaningful-rolls: ordinary low-value duplicate gear reduction.
  // A "plain" gear id is a common/uncommon weapon or armor piece with a
  // single-stack catalog entry and no special identity (no unique,
  // boss-unique, skillcape, raid key, quest item, affix '~' variant or
  // socket/unidentified '__' variant). Only plain duplicates are touched.
  function isPlainGearId(id) {
    const def = RS.ITEMS[id] || (RS.Items && RS.Items.get && RS.Items.get(id));
    if (!def) return false;
    if (def.cat !== 'weapon' && def.cat !== 'armor') return false;
    if (def.rarity !== 'common' && def.rarity !== 'uncommon') return false;
    if (def.maxStack !== 1) return false;
    if (def.unique || def.bossUnique || def.isSkillcape || def.raidKey || def.quest) return false;
    return id.indexOf('~') < 0 && id.indexOf('__') < 0;
  }

  // Authored loot pockets can have just a custom name. Encounter guarantees
  // may be appended by the caller after rollContainer returns.
  function isOrdinaryContainer(con, vault) {
    if (con.type !== 'crate' && con.type !== 'locker') return false;
    if (con.name && con.name !== CONTAINER_TYPES[con.type].name) return false;
    if (con.portal || con.isPortal || con.breakable || con.bossDrop || con.indoor || con.dropped) return false;
    if (vault || con.vaultUnlocked || con.verdantJournalVault || con.zoneId === 'verdant_secret_vault') return false;
    if (con.moonlit || con.moonlitIngredient || con.relicRune || con.starterCache || con.keyCache) return false;
    if (con.branchTreasure || con.poiId || con.encounterId || con.caravanChest || con.cursedShrine) return false;
    if (con.special || con.unique || con.quest || con.relic || con.cache || con.vault) return false;
    if (con.guaranteed || con.guaranteedItems) return false;
    return !con.bonus || !con.bonus.some(b => b.chance >= 1);
  }

  // Deterministic dedupe for rollContainer: when an ordinary roll produced a
  // duplicate stack of plain gear (count >= 2), swap exactly ONE surplus unit
  // for one fresh, never-held alternative from the SAME native tier table
  // with the same category and rarity and equal-or-lower catalog value. The
  // first alternative in the table's authored order wins, so no RNG is drawn
  // (draw counts and seed streams stay identical), no value can inflate, and
  // the player always keeps one of each roll. Bounded budget: at most one
  // unit per duplicate stack per container. Materials, runes, coins, keys,
  // relics, cache/quest/boss identity, sockets/affixes, unidentified gear and
  // everything non-plain are never touched.
  function dedupeOrdinaryDuplicates(items, tier) {
    const table = TABLES[tier] || TABLES[1];
    for (let i = 0; i < items.length; i++) {
      const stack = items[i];
      if (!stack || stack.count < 2 || !isPlainGearId(stack.id)) continue;
      const fromDef = RS.ITEMS[stack.id] || (RS.Items && RS.Items.get && RS.Items.get(stack.id));
      if (!fromDef) continue;
      const held = {};
      for (let k = 0; k < items.length; k++) held[items[k].id] = 1;
      let alt = null;
      for (let t = 0; t < table.length; t++) {
        const id = table[t][0];
        if (held[id] || !isPlainGearId(id)) continue;
        const def = RS.ITEMS[id] || (RS.Items && RS.Items.get && RS.Items.get(id));
        if (!def) continue;
        if (def.cat !== fromDef.cat || def.rarity !== fromDef.rarity) continue;
        if (def.value > fromDef.value) continue;
        alt = id;
        break;
      }
      if (!alt) continue;
      stack.count -= 1; // keep the first unit; bounded single-unit substitution
      mergeStack(items, alt, 1);
    }
  }

  // 31personal-boss-pickup-count: canonical base resolver for the per-pile
  // pre-credited provenance tag. Mirrors Collection's canonicalBaseId (strip
  // the unid__ veil prefix, the __sN_ socket suffix and the ~affix variant
  // suffix) so a death-time unique credit matches the physical pile stack
  // even after postProcessLoot re-skins it, without importing the Collection
  // module. Never used for suppression by itself: only tagged units are.
  function _pcBaseId(itemId) {
    let id = String(itemId || '');
    if (id.indexOf('unid__') === 0) id = id.slice(6);
    const sp = id.indexOf('__s');
    if (sp > 0) id = id.slice(0, sp);
    return id.split('~')[0];
  }

  // Higher tiers roll enchanted (`base~affix`) weapons and armour more often.
  const AFFIX_CHANCE = { 1: 0.12, 2: 0.45, 3: 0.70, 4: 0.88 };

  function rollQuantity(def, rng, tier) {
    if (!def) return 1;
    if (def.cat === 'weapon' || def.cat === 'armor') return 1;
    if (def.cat === 'ammo') {
      // Arrows come in bundles; deep chests hold fuller quivers.
      const base = tier >= 3 ? 14 : 8;
      const span = tier >= 3 ? 16 : 10;
      return base + Math.floor(rng() * span);
    }
    if (def.id === 'coins') {
      // OSRS-style coin stacks: a handful on low tiers, a purse on high tiers.
      const base = tier >= 3 ? 15 : 6;
      const span = tier >= 3 ? 70 : 28;
      return base + Math.floor(rng() * span);
    }
    if (def.cat === 'consumable') {
      // Runes and potions occasionally come in pairs.
      if (def.id === 'mana_potion' || def.id.indexOf('rune_') === 0) return 1 + (rng() < 0.35 ? 1 : 0);
      return 1;
    }
    // materials
    const max = tier >= 3 ? 3 : 2;
    return 1 + Math.floor(rng() * max);
  }

  function rollFromTable(tier, rolls, rng, bonus) {
    const table = TABLES[tier] || TABLES[1];
    const items = [];
    const mul = RS.Skills ? RS.Skills.rarityWeightMul : null;
    for (let i = 0; i < rolls; i++) {
      let id = pickWeighted(table, rng, mul);
      const baseDef = RS.ITEMS[id];
      if (baseDef && (baseDef.cat === 'weapon' || baseDef.cat === 'armor') &&
          RS.Items && RS.Items.randomAffixVariant && rng() < (AFFIX_CHANCE[tier] || 0.1)) {
        id = RS.Items.randomAffixVariant(id, rng) || id;
      }
      mergeStack(items, id, rollQuantity(RS.ITEMS[id], rng, tier));
    }
    // Region-specific bonus drops (e.g. Soul Gems in the Foundry).
    if (bonus && bonus.length) {
      for (let i = 0; i < bonus.length; i++) {
        const b = bonus[i];
        if (!RS.ITEMS[b.id] || rng() >= b.chance) continue;
        const def = RS.ITEMS[b.id];
        mergeStack(items, b.id, rollQuantity(def, rng, tier));
      }
    }
    if (RS.Sockets && RS.Sockets.postProcessLoot) RS.Sockets.postProcessLoot(items, tier, rng, false);
    return items;
  }

  // Post-process specific gear stacks that were appended to a pile after its
  // normal socket/veil pass (boss uniques, starter-cache guaranteed gear).
  // Only those stacks are touched, and no extra bonus scroll/gem roll is made.
  function postProcessAddedGear(items, ids, tier, rng, isBoss) {
    if (!RS.Sockets || !RS.Sockets.postProcessLoot || !Array.isArray(ids) || !ids.length) return;
    for (let a = 0; a < ids.length; a++) {
      const id = ids[a];
      let idx = -1;
      for (let k = 0; k < items.length; k++) {
        if (items[k].id === id && items[k].count > 0) { idx = k; break; }
      }
      if (idx < 0) continue;
      items[idx].count -= 1;
      if (items[idx].count <= 0) items.splice(idx, 1);
      const one = [{ id: id, count: 1 }];
      RS.Sockets.postProcessLoot(one, tier, rng, isBoss, { skipBonus: true });
      for (let o = 0; o < one.length; o++) mergeStack(items, one[o].id, one[o].count);
    }
  }

  // Veilbound: Moonlit Veil Cache ingredient policy. The marked ingredient is
  // always a native eligible ORDINARY craft material resolved from the region's
  // existing loot-bonus catalog (e.g. Verdant willow logs): it must exist in
  // the item catalog, be a plain material, never a raid key, boss unique,
  // quest clue/casket, mount unlock or an upgrade item, and stay at common/
  // uncommon rarity so the cache reads as ordinary treasure. Returns null when
  // the region offers no valid ordinary material — then no cache is designated.
  const MOONLIT_ORDINARY_RARITIES = { common: 1, uncommon: 1 };
  function moonlitIngredientFor(region) {
    const bonus = region && region.loot && Array.isArray(region.loot.bonus) ? region.loot.bonus : null;
    if (!bonus) return null;
    const uniques = {};
    const et = RS.ENEMY_TYPES || {};
    for (const k in et) {
      const u = et[k] && et[k].uniqueDrops;
      if (Array.isArray(u)) for (let i = 0; i < u.length; i++) uniques[u[i]] = 1;
    }
    for (let i = 0; i < bonus.length; i++) {
      const id = bonus[i] && bonus[i].id;
      const def = id && RS.ITEMS[id];
      if (!def || def.cat !== 'material' || def.raidKey) continue;
      if (uniques[id] || id === 'key') continue;
      if (/^(clue_|casket_|mount_)/.test(id)) continue;
      if (!MOONLIT_ORDINARY_RARITIES[def.rarity]) continue;
      return id;
    }
    return null;
  }

  // Roll the contents of a map container the first time it is searched.
  function rollContainer(con) {
    if (con.type === 'keycache') return [{ id: 'key', count: 1 }];
    if (con.journal) return [];
    const rng = U.mulberry32((con.seed ^ 0x9e3779b9) >>> 0);
    // Locked vaults hold an extra-tiered purse for whoever brings a key. The
    // bonus is kept on `vaultBonus` so unlocking (clearing `locked`) does not
    // weaken the roll when the chest is finally searched.
    const vault = !!(con.vaultBonus || con.locked);
    const tier = U.clamp((con.tier || 1) + (vault ? 1 : 0), 1, 4);
    let rolls;
    if (con.type === 'crate') rolls = tier >= 2 ? 2 + Math.floor(rng() * 3) : 2 + Math.floor(rng() * 2);
    else if (con.type === 'locker') rolls = 2 + Math.floor(rng() * 2);
    else if (con.type === 'wreck') rolls = 2 + Math.floor(rng() * 3);
    else rolls = 1 + Math.floor(rng() * 2);
    rolls += con.extraRolls || 0;
    if (vault) rolls += 1;
    // Veilbound relic alcove: one existing ordinary roll slot is REPLACED with
    // a single fixed themed rune (fixed quantity 1 — no rollQuantity doubling,
    // no stacked bonus roll). A naturally rolled rune of the same id merges
    // with the guarantee instead of double-granting. Remaining ordinary rolls,
    // key cost, search time and XP are untouched.
    let relicRune = null;
    if (con.relicRune && RS.ITEMS[con.relicRune] && rolls > 0) {
      rolls -= 1;
      relicRune = con.relicRune;
    }
    const items = rollFromTable(tier, rolls, rng, con.bonus);
    if (relicRune) mergeStack(items, relicRune, 1);
    // Veilbound: Moonlit Veil Cache — exactly ONE marked native regional
    // ordinary ingredient merged onto the untouched ordinary roll. Added after
    // every native roll, so it consumes no RNG and no other roll, key cost,
    // search time, XP or research changes.
    if (con.moonlit && con.moonlitIngredient && RS.ITEMS[con.moonlitIngredient]) {
      mergeStack(items, con.moonlitIngredient, 1);
    }
    // Starter cache guarantee: the first raid's cache always holds one rare
    // armour piece, one epic weapon and one magic weapon on top of its normal
    // roll, so a new raider can bank a meaningful upgrade from raid one.
    if (con.starterCache) {
      const starterAdded = [];
      const guaranteed = ['plates', 'orb_thunder', 'wand_glacial'];
      for (let i = 0; i < guaranteed.length; i++) {
        let found = false;
        for (let k = 0; k < items.length; k++) {
          if (items[k].id === guaranteed[i]) { found = true; break; }
        }
        if (!found) { mergeStack(items, guaranteed[i], 1); starterAdded.push(guaranteed[i]); }
      }
      postProcessAddedGear(items, starterAdded, tier, rng, false);
    }
    if (RS.Enchanting && RS.Enchanting.maybeAddBlueprintDrop) {
      RS.Enchanting.maybeAddBlueprintDrop(items, { tier: tier, isVault: vault, rng: rng });
    }
    if (isOrdinaryContainer(con, vault)) dedupeOrdinaryDuplicates(items, tier);
    return items.length ? items : [{ id: 'scrap_metal', count: 1 }];
  }

  // Roll a smashed barrel/crate's burst: coins, potions and occasional tier loot.
  // Deep-area breakables use the danger gradient tier for richer stacks.
  function rollBreakableDrop(con) {
    const tier = U.clamp(con.tier || 1, 1, 4);
    if (Math.random() > (con.type === 'cratebox' ? 0.76 : 0.62)) return [];
    const items = [];
    // Coin purse.
    if (Math.random() < 0.8) {
      const base = tier >= 3 ? 8 : 3;
      const span = tier >= 3 ? 46 : 20;
      mergeStack(items, 'coins', base + Math.floor(Math.random() * span));
    }
    // Potion / poultice / rune.
    if (Math.random() < 0.5) {
      const pool = BREAKABLE_POTIONS;
      const id = pool[Math.floor(Math.random() * Math.min(pool.length, tier >= 3 ? pool.length : 4))];
      if (RS.ITEMS[id]) mergeStack(items, id, 1);
    }
    // Occasional tier loot from the standard table (gear/rarity rolls included).
    if (Math.random() < 0.32) {
      const table = TABLES[tier] || TABLES[1];
      const id = pickWeighted(table, Math.random, RS.Skills ? RS.Skills.rarityWeightMul : null);
      const def = RS.ITEMS[id];
      if (def) {
        let outId = id;
        if ((def.cat === 'weapon' || def.cat === 'armor') && RS.Items && RS.Items.randomAffixVariant && Math.random() < (AFFIX_CHANCE[tier] || 0.1)) {
          outId = RS.Items.randomAffixVariant(id, Math.random) || id;
        }
        const qty = def.id === 'coins' ? 1 : rollQuantity(def, Math.random, tier);
        if (def.id !== 'coins') mergeStack(items, outId, qty);
      }
    }
    if (items.length && RS.Sockets && RS.Sockets.postProcessLoot) RS.Sockets.postProcessLoot(items, tier, Math.random, false);
    return items;
  }

  // Highest rarity tier among a container's (seeded) contents. Deterministic
  // for closed containers, so a glint can tease rare loot before it's opened.
  function ensureGlint(con) {
    if (con.glintRank !== undefined) return con;
    // Smashable props roll their drop only when smashed, so they never carry
    // a closed-container rarity glint.
    if (con.breakable || con.journal) {
      con.glintRank = 0;
      con.glintColor = RS.RARITY.common.color;
      return con;
    }
    const items = con.items || rollContainer(con);
    let rank = 0;
    for (let i = 0; i < items.length; i++) {
      const def = RS.ITEMS[items[i].id];
      if (!def) continue;
      const r = RS.RARITY_ORDER.indexOf(def.rarity);
      if (r > rank) rank = r;
    }
    con.glintRank = rank;
    const rar = RS.RARITY[RS.RARITY_ORDER[rank]] || RS.RARITY.common;
    con.glintColor = rar.color;
    return con;
  }

  function hexA(hex, a) {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  }

  // Art-pack loot geometry: chest art scale + beam/label anchors per type.
  // Chests are 0.34 (98 world px tall, ~0.66 of the wizard's 147.6px height)
  // so they read small next to the wizard like the mockup. Loot beams are
  // compact (about chest height) and labels hug the chest mouth instead of
  // towering into the sky over the wizard.
  const CHEST_SCALE = 0.34;
  function lootGeo(con) {
    if (con.type === 'crate' || con.type === 'locker') {
      return { scale: CHEST_SCALE, beamBase: -38, beamScale: 0.34, labelTop: -38, glintY: -88 };
    }
    if (con.type === 'wreck') return { scale: 0.44, beamBase: -65, beamScale: 0.38, labelTop: -62, glintY: -95 };
    if (con.type === 'keycache') return { scale: 0.24, beamBase: -18, beamScale: 0.28, labelTop: -22, glintY: -36 };
    if (con.type === 'journal') return { scale: 0.18, beamBase: -14, beamScale: 0.26, labelTop: -18, glintY: -42 };
    if (con.type === 'barrel' || con.type === 'cratebox') return { scale: 0.30, beamBase: -18, beamScale: 0.26, labelTop: -22, glintY: -36 };
    if (con.bossDrop) return { scale: 0.48, beamBase: -12, beamScale: 0.36, labelTop: -26, glintY: -32 };
    return { scale: 0.4, beamBase: -8, beamScale: 0.26, labelTop: -20, glintY: -24 };
  }

  function glintStar(ctx, x, y, s, a) {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = U.clamp(a, 0, 1);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const ang = k * Math.PI / 4;
      const rr = (k % 2 === 0) ? s : s * 0.26;
      const px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.24, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Twinkling star glint + halo over closed containers holding rare+ loot.
  function drawLootGlint(ctx, con, time) {
    if (con.state !== 'closed' || (con.glintRank || 0) < 2) return;
    const rar = RS.RARITY[RS.RARITY_ORDER[con.glintRank]] || RS.RARITY.rare;
    const seed = con.seed % 97;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.6 + seed * 0.11);
    const strength = con.glintRank >= 4 ? 1 : (con.glintRank === 3 ? 0.84 : 0.7);
    const hy = lootGeo(con).glintY;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const haloR = 26 + 10 * pulse * strength;
    const hg = ctx.createRadialGradient(0, hy, 1, 0, hy, haloR);
    hg.addColorStop(0, hexA(rar.color, 0.34 * strength * (0.55 + 0.45 * pulse)));
    hg.addColorStop(1, hexA(rar.color, 0));
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(0, hy, haloR, 0, TAU); ctx.fill();

    const stars = con.glintRank >= 4 ? 3 : (con.glintRank === 3 ? 2 : 1);
    for (let i = 0; i < stars; i++) {
      const ph = time * 1.9 + seed * 0.31 + i * 2.1;
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(ph));
      const sx = (i === 0 ? 0 : (i === 1 ? -con.w * 0.36 : con.w * 0.36));
      const sy = hy - (i === 0 ? 3 : 1) + (i === 1 ? 1 : (i === 2 ? -2 : 0));
      glintStar(ctx, sx, sy, (3.2 + 3.2 * tw) * strength, tw * strength);
    }
    ctx.restore();
  }

  // Loot visible in the world (opened chests, enemy drops) gets Diablo-style
  // rarity beams and coloured item labels. Only uncommon+ loot draws beams so
  // common scrap piles stay quiet and high-tier loot reads instantly.
  function lootItemsOf(con) {
    if (!con || con.state === 'empty' || !con.items || !con.items.length) return null;
    if ((con.glintRank || 0) < 1) return null;
    return con.items;
  }

  function rarityRankOf(id) {
    const def = RS.ITEMS[id];
    if (!def) return -1;
    return RS.RARITY_ORDER.indexOf(def.rarity);
  }

  function drawLootBeams(ctx, con, time) {
    if (RS.LootVis && RS.LootVis.shouldDrawBeam && !RS.LootVis.shouldDrawBeam(con)) return;
    const items = lootItemsOf(con);
    if (!items) return;
    const beams = [];
    for (let i = 0; i < items.length; i++) {
      const rank = rarityRankOf(items[i].id);
      if (rank < 1) continue;
      const rar = RS.RARITY[RS.RARITY_ORDER[rank]] || RS.RARITY.uncommon;
      beams.push({ rank: rank, color: rar.color, i: i });
    }
    if (!beams.length) return;
    beams.sort(function (a, b) { return (b.rank - a.rank) || (a.i - b.i); });

    const geo = lootGeo(con);
    const n = Math.min(beams.length, 3);
    const isDrop = con.type === 'drop';
    const seedPh = (con.seed % 29) * 0.13;
    const spread = n === 1 ? 0 : (n === 2 ? 18 : 30);
    const baseY = geo.beamBase;
    const assets = RS.Assets;
    const useArt = !!(assets && assets.hasAnim && assets.hasAnim('fx-lootbeam'));

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const b = beams[i];
      const tx = n === 1 ? 0 : ((i / (n - 1)) - 0.5) * 2;
      const bx = tx * spread;
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.1 + i * 1.3 + seedPh);
      // Compact beams: roughly chest height, with a small boost for rarity.
      const scale = geo.beamScale + b.rank * 0.02 + 0.008 * pulse;
      const beamH = 262 * scale;
      const topY = baseY - beamH;

      // Glowing ground pool at the chest mouth.
      const poolR = (isDrop ? 16 : 26) + b.rank * 5;
      const gp = ctx.createRadialGradient(bx, baseY + 2, 0, bx, baseY + 2, poolR);
      gp.addColorStop(0, hexA(b.color, 0.6 + 0.16 * pulse));
      gp.addColorStop(0.45, hexA(b.color, 0.24));
      gp.addColorStop(1, hexA(b.color, 0));
      ctx.fillStyle = gp;
      ctx.beginPath();
      ctx.ellipse(bx, baseY + 2, poolR, poolR * 0.42, 0, 0, TAU);
      ctx.fill();

      if (useArt) {
        // Raidscape loot-beam strip tinted to the item's rarity colour.
        ctx.save();
        ctx.globalAlpha = 0.82 + 0.12 * pulse;
        assets.drawTintedAnim(ctx, 'fx-lootbeam', b.color, bx, baseY, { scale: scale, t: time + i * 0.11, alpha: 1 });
        ctx.restore();
        // White-gold core of the art strip, a touch smaller.
        ctx.save();
        ctx.globalAlpha = 0.34 + 0.1 * pulse;
        assets.drawAnim(ctx, 'fx-lootbeam', bx, baseY, { scale: scale * 0.88, t: time + i * 0.11, alpha: 1 });
        ctx.restore();
      } else {
        // Fallback pillar if the art pack is unavailable.
        const w = 7 + b.rank * 2.3 + pulse * 1.6;
        const lg = ctx.createLinearGradient(0, baseY, 0, topY);
        lg.addColorStop(0, hexA(b.color, 0.95));
        lg.addColorStop(0.3, hexA(b.color, 0.72));
        lg.addColorStop(0.7, hexA(b.color, 0.32));
        lg.addColorStop(1, hexA(b.color, 0));
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.moveTo(bx - w, baseY + 2);
        ctx.lineTo(bx - w * 0.3, topY);
        ctx.lineTo(bx + w * 0.3, topY);
        ctx.lineTo(bx + w, baseY + 2);
        ctx.closePath();
        ctx.fill();
      }

      // Rising motes drifting up the beam.
      for (let m = 0; m < 5; m++) {
        const tt = (time * (0.46 + m * 0.1) + seedPh + i * 0.31 + m * 0.27) % 1;
        const mx = bx + Math.sin(i * 2.1 + m * 1.7 + tt * 5.4) * (8 + b.rank * 1.6);
        const my = baseY - tt * beamH * 0.92;
        ctx.fillStyle = hexA(b.color, (1 - tt) * 0.9);
        ctx.beginPath();
        ctx.arc(mx, my, 1.1 + (1 - tt) * 1.4, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawLootLabels(ctx, con, time, cam, viewW, viewH, player) {
    if (RS.LootVis && RS.LootVis.drawLootLabels) { RS.LootVis.drawLootLabels(ctx, con, player, cam, viewW, viewH); return; }
    const items = lootItemsOf(con);
    if (!items) return;
    const chosen = [];
    const seen = {};
    for (let i = 0; i < items.length; i++) {
      const def = RS.ITEMS[items[i].id];
      if (!def) continue;
      const rank = RS.RARITY_ORDER.indexOf(def.rarity);
      if (rank < 1) continue;
      if (seen[def.name]) continue;
      seen[def.name] = true;
      chosen.push({ def: def, count: items[i].count, rank: rank });
    }
    if (!chosen.length) return;
    chosen.sort(function (a, b) {
      if (b.rank !== a.rank) return b.rank - a.rank;
      return a.def.name < b.def.name ? -1 : (a.def.name > b.def.name ? 1 : 0);
    });
    const max = Math.min(3, chosen.length);
    const zoom = (cam && cam.zoom) || 1;
    const cs = 1 / zoom;
    const W = viewW || window.innerWidth || 1280;
    const H = viewH || window.innerHeight || 800;
    const camX = cam ? cam.x + (cam.shakeX || 0) : con.x;
    const camY = cam ? cam.y + (cam.shakeY || 0) : con.y;
    const s3d = !!(RS.Scene3D && RS.Scene3D.ready);
    let screenX, screenY;
    if (s3d) {
      // Project the container's top (mouth) from the 3D camera.
      const sp = RS.Scene3D.containerScreen(con);
      if (!sp.ok) return;
      screenX = sp.x;
      screenY = sp.y;
    } else {
      screenX = (con.x - camX) * zoom + W / 2;
      screenY = (con.y - camY) * zoom + H / 2;
    }
    // Only show labels when the container itself sits in the view; a chest
    // just below the bottom edge would otherwise pin its label to the HUD.
    if (screenX < 24 || screenX > W - 24 || screenY < 48 || screenY > H - 20) return;

    const geo = lootGeo(con);
    // Compact plates on phones (where the camera zooms far out), a touch
    // larger on desktop. Counter-scaled by 1/zoom so text stays legible.
    const compact = zoom < 0.55;
    const ph = compact ? 15 : 17;
    const step = compact ? 17 : 19;
    const padX = compact ? 12 : 16;
    const total = max * step - (step - ph);
    // Stacked labels hug the chest mouth and grow upward. In 3D the container
    // mouth projects to screenY, so the stack hangs just above it. Local units
    // are screen pixels in both renderers.
    const t0 = s3d ? -total - 4 : geo.labelTop * zoom - total;

    ctx.save();
    if (s3d) {
      ctx.translate(screenX, screenY);
    } else {
      ctx.translate(con.x, con.y);
      ctx.scale(cs, cs);
    }
    ctx.font = '700 ' + (compact ? 10 : 11) + 'px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Widest plate decides the stack's horizontal footprint.
    let maxPw = 0;
    for (let i = 0; i < max; i++) {
      const it = chosen[i];
      const label = it.def.name + (it.count > 1 ? ' ×' + it.count : '');
      const pw = Math.min(ctx.measureText(label).width + padX, 250);
      if (pw > maxPw) maxPw = pw;
    }

    // Keep the stack inside the safe play area and clear of every HUD panel,
    // touch control and the wizard. If no clear spot exists, skip the labels
    // rather than clipping them at an edge or under a HUD panel.
    const insets = (RS.UI && RS.UI.safeInsets) || { t: 0, r: 0, b: 0, l: 0 };
    const minX = insets.l + 8, maxX = W - insets.r - 8;
    const minY = insets.t + 8, maxY = H - insets.b - 8;
    let obs = [], obsN = 0;
    if (RS.UI && RS.UI.collectObstacles) {
      obsN = RS.UI.collectObstacles(W, H);
      obs = RS.UI.obstacles || [];
    }
    const xLo = minX - screenX + maxPw / 2;
    const xHi = maxX - screenX - maxPw / 2;
    const tLo = minY - screenY;
    const tHi = maxY - total - screenY;
    if (xLo > xHi || tLo > tHi) return;
    const off0 = U.clamp(0, xLo, xHi);
    const top0 = U.clamp(t0, tLo, tHi);

    let playerRect = null;
    if (player) {
      if (s3d) {
        const ps = RS.Scene3D.playerScreen(player);
        if (ps.ok) {
          playerRect = {
            l: ps.x - 34, r: ps.x + 34,
            t: ps.headY - 6, b: ps.feetY + 8,
          };
        }
      } else {
        const px = (player.x - camX) * zoom + W / 2;
        const py = (player.y - camY) * zoom + H / 2;
        const halfW = 44 * zoom;
        playerRect = {
          l: px - halfW, r: px + halfW,
          t: py - 146 * zoom - 6, b: py + 8 * zoom,
        };
      }
    }

    const pad = 6;
    const blocked = function (x0, y0, x1, y1) {
      for (let k = 0; k < obsN; k++) {
        const o = obs[k];
        if (x1 > o.l - pad && x0 < o.r + pad && y1 > o.t - pad && y0 < o.b + pad) return true;
      }
      if (playerRect && x1 > playerRect.l && x0 < playerRect.r && y1 > playerRect.t && y0 < playerRect.b) return true;
      return false;
    };
    let bestOff = off0, bestTop = top0, bestScore = Infinity, found = false;
    const maxShiftX = maxPw * 0.5 + 44;
    const maxShiftY = 80;
    const consider = function (off, top) {
      const x0 = screenX + off - maxPw / 2, x1 = screenX + off + maxPw / 2;
      const y0 = screenY + top, y1 = y0 + total;
      if (x0 < minX || x1 > maxX || y0 < minY || y1 > maxY) return;
      if (blocked(x0, y0, x1, y1)) return;
      // Stay attached to the chest: labels never jump far across the screen.
      if (Math.abs(off - off0) > maxShiftX || Math.abs(top - top0) > maxShiftY) return;
      const sc = Math.abs(top - top0) + Math.abs(off - off0) * 0.6;
      if (sc < bestScore) { bestScore = sc; bestOff = off; bestTop = top; found = true; }
    };

    // Horizontal candidates: centered, a small nudge either side of the chest,
    // and the nearest clear side of the wizard if they stand right on it.
    const sideOff = maxPw * 0.5 + 16;
    const xCands = [off0, off0 - sideOff, off0 + sideOff];
    if (playerRect) {
      const leftOff = playerRect.l - screenX - maxPw / 2 - 10;
      const rightOff = playerRect.r - screenX + maxPw / 2 + 10;
      if (off0 <= (playerRect.l + playerRect.r) / 2 - screenX) xCands.push(leftOff, rightOff);
      else xCands.push(rightOff, leftOff);
    }
    for (let xi = 0; xi < xCands.length; xi++) {
      const off = U.clamp(xCands[xi], xLo, xHi);
      const x0 = screenX + off - maxPw / 2, x1 = screenX + off + maxPw / 2;
      const yCands = [top0, top0 - 12, top0 + 12];
      for (let k = 0; k < obsN; k++) {
        const o = obs[k];
        if (x1 > o.l - pad && x0 < o.r + pad) {
          yCands.push(o.t - pad - screenY - total);
          yCands.push(o.b + pad - screenY);
        }
      }
      if (playerRect && x1 > playerRect.l - pad && x0 < playerRect.r + pad) {
        yCands.push(playerRect.t - pad - screenY - total);
        yCands.push(playerRect.b + pad - screenY);
      }
      for (let yi = 0; yi < yCands.length; yi++) {
        consider(off, U.clamp(yCands[yi], tLo, tHi));
      }
    }
    if (!found) return;
    const stackTop = bestTop;
    const off = bestOff;

    for (let i = 0; i < max; i++) {
      const it = chosen[i];
      const rar = RS.RARITY[it.def.rarity] || RS.RARITY.uncommon;
      const label = it.def.name + (it.count > 1 ? ' ×' + it.count : '');
      const tw = ctx.measureText(label).width;
      const pw = Math.min(tw + padX, 250);
      const py = stackTop + i * step;
      const plateOff = U.clamp(off, minX - screenX + pw / 2, Math.max(minX - screenX + pw / 2, maxX - screenX - pw / 2));
      const plateX = plateOff - pw / 2;

      ctx.save();
      U.roundRect(ctx, plateX, py, pw, ph, 3.5);
      ctx.fillStyle = 'rgba(12, 9, 5, 0.92)';
      ctx.fill();
      ctx.strokeStyle = hexA(rar.color, 0.95);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(8, 5, 2, 0.9)';
      ctx.lineWidth = 2.2;
      ctx.strokeText(label, plateOff, py + ph / 2 + 1);
      ctx.fillStyle = rar.color;
      ctx.fillText(label, plateOff, py + ph / 2 + 1);
      ctx.restore();
    }
    ctx.restore();
  }

  // Boss loot: the best rarity chances in the game. A big tier-4 burst (all
  // rolls have a 96% affix chance), a guaranteed boss-table gear roll, a
  // guaranteed core/consumable roll, and doubled region bonus chances.
  function rollBossDrop(enemy, tierBonus, zoneRolls, bonus, rng) {
    const items = [];
    const mul = RS.Skills ? RS.Skills.rarityWeightMul : null;
    function addRolled(table, count, affixChance) {
      for (let i = 0; i < count; i++) {
        let id = pickWeighted(table, rng, mul);
        const baseDef = RS.ITEMS[id];
        if (baseDef && (baseDef.cat === 'weapon' || baseDef.cat === 'armor') &&
            RS.Items && RS.Items.randomAffixVariant && rng() < affixChance) {
          id = RS.Items.randomAffixVariant(id, rng) || id;
        }
        mergeStack(items, id, rollQuantity(RS.ITEMS[id], rng, 4));
      }
    }
    const burst = 6 + Math.floor(rng() * 3) + zoneRolls + tierBonus;
    addRolled(TABLES[4], burst, 0.96);
    addRolled(BOSS_GEAR_TABLE, 1, 0.95);
    addRolled(BOSS_CORE_TABLE, 1, 1);
    if (bonus && bonus.length) {
      for (let i = 0; i < bonus.length; i++) {
        const b = bonus[i];
        if (!RS.ITEMS[b.id] || rng() >= Math.min(1, b.chance * 2)) continue;
        mergeStack(items, b.id, rollQuantity(RS.ITEMS[b.id], rng, 4));
      }
    }
    if (!items.length) items.push({ id: 'rare_core', count: 2 });
    if (RS.Sockets && RS.Sockets.postProcessLoot) RS.Sockets.postProcessLoot(items, 4, rng, true);
    return items;
  }

  // Roll an enemy's drop. Returns [{id, count}] and never an empty list.
  function rollEnemyDrop(enemy) {
    const region = enemy && enemy.region;
    const tierBonus = (region && region.tierBonus) || 0;
    const zoneTier = enemy && enemy.zoneTier ? enemy.zoneTier : null;
    const zoneRolls = zoneTier ? (zoneTier.extraRolls || 0) : 0;
    let tier = U.clamp((enemy && enemy.lootTier ? enemy.lootTier : 1) + tierBonus, 1, 4);
    const bonus = region && region.loot ? region.loot.bonus : null;
    const rng = Math.random;
    const isBoss = !!(enemy && enemy.def && enemy.def.boss);
    if (isBoss) return rollBossDrop(enemy, tierBonus, zoneRolls, bonus, rng);
    let rolls;
    if (tier === 1) rolls = 1 + (rng() < 0.5 ? 1 : 0);
    else if (tier === 2) rolls = 2 + (rng() < 0.5 ? 1 : 0);
    else if (tier === 3) rolls = 3 + (rng() < 0.55 ? 1 : 0);
    else rolls = 4 + (rng() < 0.6 ? 1 : 0);
    rolls += zoneRolls;
    const wlBonus = (RS.WorldLife && RS.WorldLife.getLootBonus) ? RS.WorldLife.getLootBonus(enemy) : null;
    const wildyBonus = (RS.Wilderness && RS.Wilderness.getLootBonus && enemy) ? RS.Wilderness.getLootBonus(enemy.x, enemy.y, enemy) : null;
    if (wildyBonus) {
      if (wildyBonus.extraRollChance >= 1.0) rolls += Math.floor(wildyBonus.extraRollChance);
      if (rng() < (wildyBonus.extraRollChance % 1)) rolls += 1;
      if (wildyBonus.tierBump >= 1.0) tier = U.clamp(tier + 1, 1, 4);
      else if (wildyBonus.tierBump > 0 && rng() < wildyBonus.tierBump) tier = U.clamp(tier + 1, 1, 4);
    }
    let effTier = tier;
    if (wlBonus) {
      // Whole chances are a guaranteed floor; only the fractional part gets one
      // RNG check, and a zero fraction consumes no RNG at all.
      const wlChance = wlBonus.extraRollChance || 0;
      const wlWhole = Math.floor(wlChance);
      if (wlWhole > 0) rolls += wlWhole;
      const wlFrac = wlChance - wlWhole;
      if (wlFrac > 0 && rng() < wlFrac) rolls += 1;
      if (wlBonus.tierBump > 0 && rng() < wlBonus.tierBump) effTier = U.clamp(effTier + 1, 1, 4);
    }
    const afBonus = (RS.Affixes && RS.Affixes.lootBonusFor) ? RS.Affixes.lootBonusFor(enemy) : null;
    if (afBonus) {
      rolls += afBonus.extraRolls || 0;
      if (afBonus.tierBump > 0 && (afBonus.tierBump >= 1 || rng() < afBonus.tierBump)) {
        effTier = U.clamp(effTier + 1, 1, 4);
      }
    }
    const items = rollFromTable(effTier, rolls, rng, bonus);
    if (afBonus && afBonus.coinBonus > 0 && RS.ITEMS && RS.ITEMS.coins) {
      mergeStack(items, 'coins', Math.round(afBonus.coinBonus * (0.8 + rng() * 0.5)));
    }
    if (wlBonus && wlBonus.teleChance > 0 && rng() < wlBonus.teleChance) {
      const tPick = rng() < 0.25 ? 'tele_gate' : (rng() < 0.55 ? 'tele_shrine' : 'tele_haven');
      if (RS.ITEMS && RS.ITEMS[tPick]) mergeStack(items, tPick, 1);
    }
    if (RS.Wilderness && RS.Wilderness.rollBonusItems && enemy) {
      const wb = RS.Wilderness.rollBonusItems(enemy.x, enemy.y, rng);
      for (let wi = 0; wi < wb.length; wi++) mergeStack(items, wb[wi].id, wb[wi].count);
    }
    if (!items.length) items.push({ id: 'scrap_metal', count: 1 });
    return items;
  }

  // ------------------------------------------------- container placement
  function buildMapContainers(world, seed) {
    const rng = U.mulberry32((seed ^ 0x6c8e9cf5) >>> 0);
    const TILE = CFG.tile;
    const list = [];
    world.containers = list;
    const region = world.region || null;
    const regionId = region ? region.id : 'isle';
    const tierBonus = (region && region.tierBonus) || 0;
    const bonus = region && region.loot ? region.loot.bonus : null;
    const zones = world.zones || RS.ZONES;
    const buildings = world.buildings || RS.BUILDINGS;

    function tooClose(x, y, minD) {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (Math.hypot(c.x - x, c.y - y) < minD) return true;
      }
      return false;
    }

    function spotOk(x, y, type, opts) {
      const d = CONTAINER_TYPES[type];
      if (!d) return false;
      opts = opts || {};
      const pad = opts.pad !== undefined ? opts.pad : 10;
      const r = d.r + pad;
      if (x < r + TILE || y < r + TILE || x > world.w - r - TILE || y > world.h - r - TILE) return false;
      if (world.isBlocked(x, y, r)) return false;
      // Keep loot off the painted lanes, trails and far-visible landmarks.
      if (world.continentProfile ? RS.ContinentRuntime.localDistanceToPath(world.paths,x,y)<110 : RS.World && RS.World.pathNear && RS.World.pathNear(x, y, 110)) return false;
      if (world.nearLandmark && world.nearLandmark(x, y, 90)) return false;
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (Math.hypot(z.x - x, z.y - y) < z.radius + 70) return false;
      }
      const lairs = world.bossLairs || RS.BOSS_LAIRS || [];
      for (let i = 0; i < lairs.length; i++) {
        const l = lairs[i];
        if (Math.hypot(l.x - x, l.y - y) < l.radius + 90) return false;
      }
      const sp = opts.spawnPad !== undefined ? opts.spawnPad : 130;
      if (Math.hypot(world.spawn.x - x, world.spawn.y - y) < sp) return false;
      for (let i = 0; i < world.doors.length; i++) {
        if (Math.hypot(world.doors[i].x - x, world.doors[i].y - y) < 62) return false;
      }
      // Optional open-ground clearance: keeps hidden stashes out of narrow
      // sealed pockets (e.g. the alley behind a town's market stalls).
      if (opts.clearR && world.nearColliders) {
        const clear = opts.clearR;
        const near = world.nearColliders(x, y, clear + 48);
        for (let i = 0; i < near.length; i++) {
          const c = near[i];
          if (c.disabled) continue;
          let dist;
          if (c.r !== undefined) {
            dist = Math.hypot(x - c.x, y - c.y) - c.r;
          } else {
            const cx = Math.max(c.x - c.w / 2, Math.min(x, c.x + c.w / 2));
            const cy = Math.max(c.y - c.h / 2, Math.min(y, c.y + c.h / 2));
            dist = Math.hypot(x - cx, y - cy);
          }
          if (dist < clear) return false;
        }
      }
      if (opts.outdoor && insideBuilding(x, y, 46)) return false;
      if (tooClose(x, y, opts.gap || 96)) return false;
      return true;
    }

    function add(type, x, y, tier, seedOverride, zoneOverride, extra) {
      const d = CONTAINER_TYPES[type];
      extra = extra || {};
      const dz = RS.DangerZones;
      const dangerZones = world.dangerZones || RS.DANGER_ZONES || [];
      // Resolve at the exact spot so the depth gradient drives container tier
      // bonuses and bonus rolls (zoneOverride only when at() is unavailable).
      const zone = (dz && dz.at) ? dz.at(dangerZones, x, y) : zoneOverride;
      const zt = zone && dz && dz.tierOf ? dz.tierOf(zone) : null;
      const zoneTierBonus = zt ? (zt.containerTierBonus || 0) : 0;
      const zoneExtraRolls = zt ? (zt.extraRolls || 0) : 0;
      // Curated strategic loot pockets (WorldRiskLayout.populateLootPockets) pass an
      // explicit authored extra.extraRolls; honor it IN ADDITION to the real risk-zone
      // rolls so authored pocket bonuses are retained. Ordinary containers never pass
      // this field, so zone/region tier rolls stay exactly as before.
      const authoredExtraRolls = (typeof extra.extraRolls === 'number' && isFinite(extra.extraRolls) && extra.extraRolls > 0)
        ? Math.floor(extra.extraRolls) : 0;
      const isKeyCache = type === 'keycache';
      const isJournal = !!d.journal;
      const locked = !!extra.locked && !isKeyCache && !isJournal;
      const loreId = isJournal ? extra.loreId : null;
      const loreNote = loreId ? (LORE_BY_ID[loreId] || null) : null;
      const c = {
        type: type, name: extra.name || (loreNote ? loreNote.title : d.name), icon: d.icon,
        x: x, y: y, w: d.w, h: d.h, r: d.r, solid: d.solid,
        seed: seedOverride !== undefined ? seedOverride : ((Math.floor(rng() * 1e9)) >>> 0),
        tier: U.clamp(tier + tierBonus + zoneTierBonus, 1, 4),
        bonus: bonus, regionId: regionId,
        zoneId: zone ? zone.id : null,
        zoneName: zone ? zone.name : null,
        extraRolls: zoneExtraRolls + authoredExtraRolls,
        state: 'closed',       // closed | opened | empty
        items: isKeyCache ? [{ id: 'key', count: 1 }] : (isJournal ? [] : null),
        locked: locked,
        vaultBonus: locked,
        starterCache: !!extra.starterCache,
        lockedDenyT: 0,
        searchTime: d.searchTime,
        searchT: 0,
        popT: 0,
        breakable: !!d.breakable,
        broken: false,
        keyCache: isKeyCache,
        journal: isJournal,
        loreId: loreId,
        loreNote: loreNote,
        source: extra.source || (loreNote ? loreNote.source : null),
        read: isJournal ? !!(RS.Save && RS.Save.isLoreRead ? RS.Save.isLoreRead(loreId) : false) : false,
      };
      list.push(c);
      if (d.breakable) (world.breakables || (world.breakables = [])).push(c);
      if (c.solid) {
        const col = { x: c.x, y: c.y, w: c.w, h: c.h, br: Math.hypot(c.w, c.h) / 2, container: c };
        if (world._addCollider) world._addCollider(col);
        else world.colliders.push(col);
        c._collider = col;
      }
      return c;
    }

    if(world.continentProfile) {
      const p=world.continentProfile;
      for(const centre of p.places.filter(q=>['town','resource','landmark','dungeon','cave'].includes(q.role))) {
        for(let i=0;i<5;i++){
          const a=i*TAU/5+.35, d=235+i*34;
          const x=centre.x+Math.cos(a)*d,y=centre.y+Math.sin(a)*d;
          const type=i===0?'locker':i===1?'wreck':i===2?'crate':'barrel';
          if(spotOk(x,y,type,{gap:70,spawnPad:130}))add(type,x,y,i===0?2:1);
        }
      }
      for(const d of p.dungeons) {
        list.push({type:'dungeon',name:d.name,icon:'key',portal:true,portalKind:'enter',
          dungeonId:d.id,dungeonKind:d.kind,glow:d.glow,x:d.x,y:d.y+34,w:0,h:0,r:58,solid:false,
          seed:0,tier:1,bonus:null,regionId,zoneId:d.id,zoneName:d.name,extraRolls:0,state:'closed',
          items:[],glintRank:0,glintColor:RS.RARITY.common.color,locked:false,lockedDenyT:0,
          searchTime:0,searchT:0,popT:0,breakable:false,broken:false,keyCache:false,journal:false,isPortal:true,source:null});
      }
      // Veilbound: Moonlit Veil Cache. A sparse deterministic 1-2% of the
      // expansion's eligible ordinary outdoor tier 2-3 lockers become a named
      // moonlit cache. The designation is derived from each locker's own
      // container seed (never the base generator stream), moves/adds no
      // objects or colliders, and is skipped entirely when the region has no
      // valid ordinary material. Key caches, portals, journals, starter
      // caches, locked/vault and dropped/indoor containers are never marked.
      const moonIngredient = moonlitIngredientFor(region);
      if (moonIngredient) {
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          if (c.type !== 'locker' || c.tier < 2 || c.tier > 3) continue;
          if (c.locked || c.vaultBonus || c.starterCache || c.journal || c.keyCache) continue;
          if (c.portal || c.isPortal || c.breakable || c.bossDrop || c.indoor || c.dropped) continue;
          const dr = U.mulberry32((Math.imul(c.seed >>> 0, 2654435761) ^ 0x5c97b3d1) >>> 0);
          if (dr() >= 0.015) continue;
          c.moonlit = true;
          c.moonlitIngredient = moonIngredient;
          c.name = 'Moonlit Veil Cache';
        }
      }
      // 34adv journal-clue vault chain: the Verdant Lantern Vault. A real
      // lore journal out in the grove and, genuinely far from it, a separately
      // sealed vault coffer. The journal's first eligible read starts a
      // two-step regional trail (Collection.startRegionalClue); only that
      // trail's final dig unseals the vault, and the single Reward Casket it
      // holds must be carried to extraction — the bank is never granted it.
      // Durable flags (Save.getRegionalVault) decide the spawn state, so a
      // finished or looted chain never respawns its payload and an unfinished
      // one is never pre-opened.
      if (regionId === 'verdant' && RS.Save && RS.Save.getRegionalVault) {
        const rv = RS.Save.getRegionalVault('verdant');
        const jAnchor = world.spawn || { x: world.w / 2, y: world.h / 2 };
        let jx = -1, jy = -1;
        for (let ring = 0; ring < 30 && jx < 0; ring++) {
          const rr = 430 + ring * 55;
          for (let k = 0; k < 16; k++) {
            const a = (k / 16) * TAU + ring * 0.9;
            const px = Math.round(jAnchor.x + Math.cos(a) * rr);
            const py = Math.round(jAnchor.y + Math.sin(a) * rr);
            if (spotOk(px, py, 'journal', { pad: 8, spawnPad: 260, clearR: 30, gap: 120 })) { jx = px; jy = py; break; }
          }
        }
        if (jx >= 0) {
          add('journal', jx, jy, 1, undefined, undefined, {
            loreId: 'verdant_lantern_vault_journal', name: 'The Lantern-Keeper\'s Ledger',
          });
          let vx = -1, vy = -1;
          for (let ring = 0; ring < 40 && vx < 0; ring++) {
            const rr = 430 + ring * 55;
            for (let k = 0; k < 20; k++) {
              const a = (k / 20) * TAU + ring * 1.3 + 0.4;
              const px = Math.round(jx + Math.cos(a) * rr);
              const py = Math.round(jy + Math.sin(a) * rr);
              if (Math.hypot(px - jx, py - jy) < 380) continue;
              if (spotOk(px, py, 'locker', { pad: 8, spawnPad: 300, clearR: 34, gap: 130 })) { vx = px; vy = py; break; }
            }
          }
          if (vx >= 0) {
            const vault = add('locker', vx, vy, 3, undefined, undefined, { locked: true, name: 'Sealed Lantern Vault' });
            vault.verdantJournalVault = true;
            if (rv && rv.unlocked) { vault.locked = false; vault.vaultUnlocked = true; vault.vaultBonus = false; }
            if (rv && rv.looted) { vault.items = []; vault.state = 'empty'; }
            else vault.items = [{ id: 'casket_easy', count: 1 }];
          }
        }
      }
      return list;
    }

    // Starter cache beside the skeleton pack's camp: a tier-3 vault coffer and
    // crystal shrine on a fixed seed (epic + rare + magic roll) so the first
    // camp teaches loot and the rarity-tinted beams read clearly. Preferred
    // offsets sit at the camp's ruin cache; if the seed's props block them,
    // scan rings around the camp for the nearest open spot.
    function placeStarter(type, tier, camp, preferred, opts, seedOverride, extra) {
      const seedVal = seedOverride === undefined ? 8 : seedOverride;
      for (let i = 0; i < preferred.length; i++) {
        const x = camp.x + preferred[i][0], y = camp.y + preferred[i][1];
        if (spotOk(x, y, type, opts)) return add(type, x, y, tier, seedVal, undefined, extra);
      }
      for (let d = 80; d <= 220; d += 20) {
        for (let a = 0; a < TAU; a += TAU / 16) {
          const x = camp.x + Math.cos(a) * d, y = camp.y + Math.sin(a) * d;
          if (spotOk(x, y, type, opts)) return add(type, x, y, tier, seedVal, undefined, extra);
        }
      }
      return null;
    }
    const camps = world.packCamps || RS.PACK_CAMPS;
    if (camps && camps.length) {
      const camp = RS.STARTER_CAMP || camps[0];
      placeStarter('locker', 3, camp,
        [[188, -18], [-188, -18], [0, -120], [0, 120]],
        { pad: 8, spawnPad: 170, gap: 96 }, 8, { starterCache: true });
      placeStarter('wreck', 3, camp,
        [[-17, 80], [17, 80], [0, -120], [0, 120]],
        { pad: 12, spawnPad: 320, gap: 118 }, 31);
    }

    // A reliquary crate tucked near each of the outlying pack camps so every
    // fight has a reward nearby. Ring-scan around the camp for open ground.
    function placeNear(type, tier, cx, cy, preferred, opts, extra) {
      for (let i = 0; i < preferred.length; i++) {
        const x = cx + preferred[i][0], y = cy + preferred[i][1];
        if (spotOk(x, y, type, opts)) return add(type, x, y, tier, undefined, undefined, extra);
      }
      for (let d = 80; d <= 220; d += 20) {
        for (let a = 0; a < TAU; a += TAU / 16) {
          const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
          if (spotOk(x, y, type, opts)) return add(type, x, y, tier, undefined, undefined, extra);
        }
      }
      return null;
    }
    for (let i = 1; i < camps.length; i++) {
      const c = camps[i];
      placeNear('crate', rng() < 0.35 ? 2 : 1, c.x, c.y,
        [[180, -40], [-180, -40], [0, 150], [0, -150]],
        { pad: 8, spawnPad: 110, gap: 80 });
    }

    // Lore journals in abandoned camps: the drop clearing and the four
    // outlying pack camps each keep a tattered note for anyone who stops.
    const campNotes = ['wayfarer', 'mossback', 'emberdeep', 'bloodfen', 'mirefen'];
    for (let ci = 0; ci < camps.length && ci < campNotes.length; ci++) {
      const c = camps[ci];
      const note = LORE_BY_ID[campNotes[ci]];
      if (!note) continue;
      const zoneAt = RS.DangerZones && RS.DangerZones.at && world.dangerZones ? RS.DangerZones.at(world.dangerZones, c.x, c.y) : null;
      const source = ci === 0 ? 'Drop Clearing' : (zoneAt && zoneAt.name ? zoneAt.name : note.source);
      placeNear('journal', 1, c.x, c.y,
        ci === 0 ? [[-120, 70], [130, 70], [0, 165], [0, -165]] : [[-130, 75], [130, 75], [0, 160], [0, -160]],
        { pad: 10, spawnPad: ci === 0 ? 90 : 110, gap: 86 },
        { loreId: campNotes[ci], source: source });
    }

    // 1. One reliquary chest near the drop point, in the open, so players learn to loot.
    for (let a = 0; a < 90; a++) {
      const ang = rng() * TAU;
      const dist = 200 + rng() * 190;
      const x = world.spawn.x + Math.cos(ang) * dist;
      const y = world.spawn.y + Math.sin(ang) * dist;
      if (!spotOk(x, y, 'crate', { pad: 8, spawnPad: 170, gap: 60 })) continue;
      const mx = world.spawn.x + Math.cos(ang) * dist * 0.55;
      const my = world.spawn.y + Math.sin(ang) * dist * 0.55;
      if (world.isBlocked(mx, my, 20)) continue;
      add('crate', x, y, 1);
      break;
    }

    // 2. Vault coffers inside the five ruins.
    const order = buildings.map(function (_, i) { return i; });
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    for (let oi = 0; oi < order.length; oi++) {
      const b = buildings[order[oi]];
      let placed = false;
      for (let a = 0; a < 80 && !placed; a++) {
        const tx = b.x0 + 1 + Math.floor(rng() * Math.max(1, b.x1 - b.x0 - 1));
        const ty = b.y0 + 1 + Math.floor(rng() * Math.max(1, b.y1 - b.y0 - 1));
        if (world.tileAt(tx, ty) === T.WALL) continue;
        const x = (tx + 0.5) * TILE;
        const y = (ty + 0.5) * TILE;
        // Prefer spots tucked beside a ruined wall (still reachable from open floor).
        if (a < 40) {
          const nearWall = world.isNearRuinWall
            ? world.isNearRuinWall(x, y, 90)
            : (world.tileAt(tx - 1, ty) === T.WALL || world.tileAt(tx + 1, ty) === T.WALL ||
               world.tileAt(tx, ty - 1) === T.WALL || world.tileAt(tx, ty + 1) === T.WALL);
          if (!nearWall) continue;
        }
        if (!spotOk(x, y, 'locker', { pad: 3, gap: 86, spawnPad: 170 })) continue;
        // Ruin-yard vault coffers are locked: bring a key or break in elsewhere.
        add('locker', x, y, rng() < 0.32 ? 3 : 2, undefined, undefined, { locked: true });
        placed = true;
      }
    }

    function insideBuilding(x, y, pad) {
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const x0 = b.x0 * TILE - pad, x1 = (b.x1 + 1) * TILE + pad;
        const y0 = b.y0 * TILE - pad, y1 = (b.y1 + 1) * TILE + pad;
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return true;
      }
      return false;
    }

    // Lore journals in the ruin yards: tucked beside each yard's broken walls
    // and old flagstones. Buildings map to the five ruin notes by name, with
    // a cyclic fallback for other regions' yards.
    const RUIN_NOTE_IDS = ['ruin_plaque', 'ruin_tower', 'ruin_mill', 'ruin_chapel', 'ruin_reliquary'];
    function ruinNoteFor(b, idx) {
      const nm = (b.name || '').toUpperCase();
      if (nm.indexOf('OSS') >= 0 || nm.indexOf('FOUNDRY') >= 0 || nm.indexOf('VAULT') >= 0) return 'ruin_plaque';
      if (nm.indexOf('TOWER') >= 0 || nm.indexOf('CHAPTER') >= 0) return 'ruin_tower';
      if (nm.indexOf('MILL') >= 0 || nm.indexOf('REL') >= 0) return 'ruin_mill';
      if (nm.indexOf('CHAPEL') >= 0 || nm.indexOf('NAVE') >= 0 || nm.indexOf('CATHEDRAL') >= 0) return 'ruin_chapel';
      if (nm.indexOf('KEEP') >= 0 || nm.indexOf('YARD') >= 0) return 'ruin_reliquary';
      return RUIN_NOTE_IDS[idx % RUIN_NOTE_IDS.length];
    }
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      const bcx = ((b.x0 + b.x1 + 1) / 2) * TILE;
      const bcy = ((b.y0 + b.y1 + 1) / 2) * TILE;
      const halfW = ((b.x1 - b.x0 + 1) / 2) * TILE;
      const halfH = ((b.y1 - b.y0 + 1) / 2) * TILE;
      const loreId = ruinNoteFor(b, bi);
      const note = LORE_BY_ID[loreId];
      if (!note) continue;
      placeNear('journal', 1, bcx, bcy,
        [[0, 0], [halfW * 0.45, 0], [-halfW * 0.45, 0], [0, halfH * 0.5], [halfW * 0.3, halfH * 0.5], [-halfW * 0.3, -halfH * 0.4]],
        { pad: 10, spawnPad: 150, gap: 84 },
        { loreId: loreId, source: b.name || note.source });
    }

    // 3. Per-zone loot: hot zones get extra shrines, chests and vault
    // coffers, mid zones a shrine and chest, and the safe clearing a chest.
    // Tiers follow the zone tier table so hot-zone containers roll rarer loot.
    // Hot-zone chests and vault coffers are locked (deep-area secrets); their
    // rolled contents also gain a tier and an extra stack once unlocked.
    const dangerZones = world.dangerZones || RS.DANGER_ZONES || [];
    const dz = RS.DangerZones;
    function placeInZone(zone, type, tier, opts, tries) {
      const cfg = dz ? dz.tierOf(zone) : null;
      if (!cfg) return false;
      const dzList = world.dangerZones || RS.DANGER_ZONES;
      function valid(x, y) {
        if (Math.hypot(x - zone.x, y - zone.y) > zone.radius - 26) return false;
        if (dz && dz.at) {
          const found = dz.at(dzList, x, y);
          if (!found || dz.zoneId(found) !== zone.id) return false;
        }
        if (opts && opts.outdoor && insideBuilding(x, y, 46)) return false;
        return spotOk(x, y, type, opts || {});
      }
      const extra = { locked: !!(opts && opts.locked) };
      for (let a = 0; a < (tries || 140); a++) {
        const ang = rng() * TAU;
        const frac = 0.22 + rng() * 0.66;
        const x = zone.x + Math.cos(ang) * zone.radius * frac;
        const y = zone.y + Math.sin(ang) * zone.radius * frac;
        if (!valid(x, y)) continue;
        add(type, x, y, tier, undefined, undefined, extra);
        return true;
      }
      for (let d = zone.radius * 0.72; d >= 34; d -= 18) {
        for (let a = 0; a < 32; a++) {
          const ang = a * TAU / 32 + rng() * 0.08;
          const x = zone.x + Math.cos(ang) * d;
          const y = zone.y + Math.sin(ang) * d;
          if (!valid(x, y)) continue;
          add(type, x, y, tier, undefined, undefined, extra);
          return true;
        }
      }
      return false;
    }
    for (let zi = 0; zi < dangerZones.length; zi++) {
      const zone = dangerZones[zi];
      const cfg = dz ? dz.tierOf(zone) : null;
      if (!cfg) continue;
      const hotZone = zone.tier === 'hot' || cfg.key === 'hot';
      const chestOpts = { pad: 9, gap: 96, spawnPad: 140, locked: hotZone };
      const shrineOpts = { pad: 12, gap: 118, spawnPad: 150, outdoor: true };
      const lockerOpts = { pad: 4, gap: 100, spawnPad: 140, locked: hotZone };
      for (let k = 0; k < (cfg.chests || 0); k++) placeInZone(zone, 'crate', cfg.containerBaseTier, chestOpts);
      for (let k = 0; k < (cfg.shrines || 0); k++) placeInZone(zone, 'wreck', cfg.containerBaseTier + 1, shrineOpts);
      for (let k = 0; k < (cfg.lockers || 0); k++) placeInZone(zone, 'locker', cfg.containerBaseTier, lockerOpts);
    }

    // 4. Vault coffers beside each village so the riverside hamlets reward a
    // detour, plus a villager's journal left near the square.
    const villages = RS.VILLAGES || [];
    const villageNotes = ['lumber_village', 'stilt_village'];
    for (let vi = 0; vi < villages.length; vi++) {
      const v = villages[vi];
      // Preferred spots sit on the cobbled square, clear of the fountain,
      // benches, stalls and the town campfire (fallback ring-scan covers the rest).
      placeNear('locker', rng() < 0.4 ? 3 : 2, v.x, v.y,
        [[140, 30], [-165, -95], [55, -150], [-40, -110]],
        { pad: 6, spawnPad: 110, gap: 80 });
      const loreId = villageNotes[vi % villageNotes.length];
      const note = LORE_BY_ID[loreId];
      if (!note) continue;
      placeNear('journal', 1, v.x, v.y,
        [[230, 170], [-70, 85], [-30, 190], [-110, -160], [100, 90]],
        { pad: 10, spawnPad: 100, gap: 86 },
        { loreId: loreId, source: v.name || note.source });
    }

    // 5. Crystal shrines and reliquary chests scattered across the big region
    // outside the danger territories so exploration always finds loot.
    for (let i = 0; i < 14; i++) {
      for (let a = 0; a < 140; a++) {
        const x = TILE * 2.6 + rng() * (world.w - TILE * 5.2);
        const y = TILE * 2.6 + rng() * (world.h - TILE * 5.2);
        if (insideBuilding(x, y, 46)) continue;
        if (!spotOk(x, y, 'wreck', { pad: 12, gap: 118, spawnPad: 320 })) continue;
        add('wreck', x, y, rng() < 0.45 ? 3 : 2);
        break;
      }
    }
    for (let i = 0; i < 28; i++) {
      for (let a = 0; a < 160; a++) {
        const x = TILE * 2.2 + rng() * (world.w - TILE * 4.4);
        const y = TILE * 2.2 + rng() * (world.h - TILE * 4.4);
        if (!spotOk(x, y, 'crate', { pad: 9, gap: 92, spawnPad: 120 })) continue;
        add('crate', x, y, rng() < 0.28 ? 2 : 1);
        break;
      }
    }

    // 6. Smashable barrels and wooden crates around camps, villages, ruins
    // and roadsides. They stand solid until smashed by a weapon swing, spell
    // or ability, then burst debris and sometimes coins, potions or loot.
    function placeOpen(type, tier, cx, cy, preferred, opts, maxD) {
      for (let i = 0; i < preferred.length; i++) {
        const x = cx + preferred[i][0], y = cy + preferred[i][1];
        if (spotOk(x, y, type, opts)) return add(type, x, y, tier);
      }
      for (let d = 54; d <= (maxD || 250); d += 18) {
        for (let a = 0; a < 20; a++) {
          const ang = a * TAU / 20 + d * 0.09;
          const x = cx + Math.cos(ang) * d, y = cy + Math.sin(ang) * d;
          if (spotOk(x, y, type, opts)) return add(type, x, y, tier);
        }
      }
      return null;
    }
    const smashOpts = { pad: 6, spawnPad: 130, gap: 62 };

    // Starter camp: two barrels and two crates beside the drop clearing.
    if (camps && camps.length) {
      const sc = RS.STARTER_CAMP || camps[0];
      placeOpen('barrel', 1, sc.x, sc.y, [[210, 70], [-215, 60], [150, 160], [-160, -120]], smashOpts, 280);
      placeOpen('barrel', 1, sc.x, sc.y, [[260, -40], [-250, 100], [60, 210], [-80, -190]], smashOpts, 280);
      placeOpen('cratebox', 2, sc.x, sc.y, [[170, -150], [-190, 140], [230, 110], [-240, -70]], smashOpts, 280);
      placeOpen('cratebox', 2, sc.x, sc.y, [[-100, 190], [80, -200], [270, 40], [-280, 20]], smashOpts, 280);
    }
    // Other pack camps: a barrel and a crate apiece around each camp.
    for (let i = 1; i < camps.length; i++) {
      const c = camps[i];
      placeOpen('barrel', 1, c.x, c.y, [[150, 90], [-150, 80], [130, -140], [-140, -130]], smashOpts, 230);
      placeOpen('cratebox', 2, c.x, c.y, [[-160, 100], [170, 80], [-140, -150], [150, -140]], smashOpts, 230);
    }

    // Village yards: barrels and crates stacked on the cobbled square, clear of
    // the fountain, stalls, benches and the town campfire.
    for (let vi = 0; vi < villages.length; vi++) {
      const v = villages[vi];
      placeOpen('barrel', 1, v.x, v.y, [[-170, 60], [30, 115], [-40, -150], [210, 40]], smashOpts, 300);
      placeOpen('barrel', 1, v.x, v.y, [[-80, -165], [-60, 75], [40, -190], [150, -90]], smashOpts, 300);
      placeOpen('cratebox', 2, v.x, v.y, [[230, -40], [-260, -70], [110, -50], [-30, -170]], smashOpts, 300);
      placeOpen('cratebox', 2, v.x, v.y, [[110, -130], [-60, 100], [70, 70], [-60, -60]], smashOpts, 300);
    }

    // Ruin yards: one barrel and one crate on the yard's fringe.
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      const bcx = ((b.x0 + b.x1 + 1) / 2) * TILE;
      const bcy = ((b.y0 + b.y1 + 1) / 2) * TILE;
      const halfW = ((b.x1 - b.x0 + 1) / 2) * TILE;
      const halfH = ((b.y1 - b.y0 + 1) / 2) * TILE;
      const ruinOpts = { pad: 6, spawnPad: 150, gap: 64 };
      placeOpen('barrel', 1, bcx, bcy,
        [[halfW + 44, halfH + 20], [-halfW - 44, halfH + 20], [halfW + 40, -halfH - 30], [-halfW - 40, -halfH - 30], [0, halfH + 66]],
        ruinOpts, 320);
      placeOpen('cratebox', 2, bcx, bcy,
        [[halfW + 60, -halfH - 10], [-halfW - 60, -halfH - 10], [halfW + 60, halfH + 50], [-halfW - 60, halfH + 50], [0, -halfH - 70]],
        ruinOpts, 320);
    }

    // Roadside clutter: barrels and crates set just off the lanes and trails.
    const paths = world.paths || [];
    let roadsideMade = 0;
    for (let pi = 0; pi < paths.length && roadsideMade < 14; pi++) {
      const pts = paths[pi];
      if (!pts || pts.length < 2) continue;
      for (let si = 0; si < pts.length - 1 && roadsideMade < 14; si++) {
        const ax = pts[si][0], ay = pts[si][1];
        const bx = pts[si + 1][0], by = pts[si + 1][1];
        const dx = bx - ax, dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len < 200) continue;
        const n = Math.max(1, Math.floor(len / 520));
        for (let k = 0; k < n && roadsideMade < 14; k++) {
          const t = (k + 0.5) / n + (rng() - 0.5) * 0.14;
          const px = ax + dx * t, py = ay + dy * t;
          const nx = -dy / len, ny = dx / len;
          const side = rng() < 0.5 ? -1 : 1;
          const off = 134 + rng() * 48;
          const x = px + nx * off * side, y = py + ny * off * side;
          const type = rng() < 0.5 ? 'barrel' : 'cratebox';
          if (!spotOk(x, y, type, { pad: 6, spawnPad: 150, gap: 70 })) continue;
          add(type, x, y, type === 'cratebox' ? 2 : 1);
          roadsideMade++;
        }
      }
    }

    // 7. Hidden key stashes: tucked near cave mouths, shrines and village
    // outskirts. Each holds one Iron Key for a locked chest or vault.
    function placeHiddenKeyCache(cx, cy, minR, maxR, label) {
      for (let d = minR; d <= maxR; d += 24) {
        for (let a = 0; a < 24; a++) {
          const ang = a * TAU / 24 + d * 0.031;
          const x = cx + Math.cos(ang) * d, y = cy + Math.sin(ang) * d;
          if (!spotOk(x, y, 'keycache', { pad: 8, spawnPad: 130, gap: 68, clearR: 62 })) continue;
          return add('keycache', x, y, 1, undefined, undefined, { name: label });
        }
      }
      return null;
    }
    const caves = world.caveEntrances || RS.CAVE_ENTRANCES || [];
    for (let i = 0; i < caves.length; i++) {
      const c = caves[i];
      placeHiddenKeyCache(c.x, c.y, (c.clearR || 230) + 104, (c.clearR || 230) + 360, c.name + ' Key Stash');
    }
    const landmarks = world.landmarks || RS.LANDMARKS || [];
    const shrines = landmarks.filter(function (l) { return l.kind === 'shrine'; });
    for (let i = 0; i < Math.min(2, shrines.length); i++) {
      const l = shrines[i];
      placeHiddenKeyCache(l.x, l.y, (l.clearR || 220) + 104, (l.clearR || 220) + 360, l.name + ' Key Stash');
    }
    for (let vi = 0; vi < villages.length; vi++) {
      const v = villages[vi];
      placeHiddenKeyCache(v.x, v.y, 330, 680, v.name + ' Key Stash');
    }

    // 7b. Strategic High-Value Loot Pockets along Risk-Reward Corridors.
    if (RS.WorldRiskLayout && RS.WorldRiskLayout.populateLootPockets) {
      RS.WorldRiskLayout.populateLootPockets(world, list, add, spotOk, rng);
    }

    // 7b. Rare lake-island treasure chests (reachable via footbridges & shallow fords)
    const wwChests = (RS.WorldWaterways && RS.WorldWaterways.TREASURE_CHESTS) || [];
    for (let i = 0; i < wwChests.length; i++) {
      const wc = wwChests[i];
      if (!world.isBlocked(wc.x, wc.y, 16)) {
        add('crate', wc.x, wc.y, wc.tier || 3, undefined, undefined, { name: wc.name });
      }
    }

    // 8. Dungeon portals: each cave/crypt/mine entrance is a glowing doorway
    // pseudo-container at the mouth. Interacting steps the raider inside.
    const dungeons = RS.DUNGEONS || [];
    for (let di = 0; di < dungeons.length; di++) {
      const d = dungeons[di];
      list.push({
        type: 'dungeon', name: d.name, icon: 'key', portal: true, portalKind: 'enter',
        dungeonId: d.id, dungeonKind: d.kind || 'cave', glow: d.glow || '#7fd4ff',
        isRaid: !!d.isRaid, raidKey: d.raidKey || null, floors: d.floors || 1,
        x: d.x, y: d.y + 34, w: 0, h: 0, r: 58, solid: false,
        seed: 0, tier: 1, bonus: null, regionId: regionId,
        zoneId: d.id, zoneName: d.name, extraRolls: 0,
        state: 'closed', items: [], glintRank: 0,
        glintColor: RS.RARITY.common.color,
        locked: false, lockedDenyT: 0, searchTime: 0, searchT: 0, popT: 0,
        breakable: false, broken: false, keyCache: false, journal: false,
        isPortal: true, source: null,
      });
    }

    // 9. Sealed-pocket guard: a barrel, crate or key stash can sit on open
    // ground that is walled off from the rest of the map (e.g. the yards
    // boxed in by Port Silverwater and Wayfarer Inn buildings). Flood-fill
    // walkable ground from the raid spawn; any such container whose reachable
    // surroundings never touch that area is moved to the nearest open spot
    // that the player can actually walk to.
    (function reseatSealedContainers() {
      if (world.isDungeon || !world.spawn) return;
      const STEP = 6, R = 15;
      const cols = Math.ceil(world.w / STEP) + 1, rows = Math.ceil(world.h / STEP) + 1;
      const free = new Uint8Array(cols * rows);
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) free[gy * cols + gx] = world.isBlocked(gx * STEP, gy * STEP, R) ? 0 : 1;
      }
      const reach = new Uint8Array(cols * rows);
      const sx = Math.round(world.spawn.x / STEP), sy = Math.round(world.spawn.y / STEP);
      let start = -1, sd = Infinity;
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
        const gx = sx + dx, gy = sy + dy;
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
        const i = gy * cols + gx;
        if (!free[i]) continue;
        const d = dx * dx + dy * dy;
        if (d < sd) { sd = d; start = i; }
      }
      if (start < 0) return;
      const qx = [start % cols], qy = [Math.floor(start / cols)];
      reach[start] = 1;
      let h = 0;
      while (h < qx.length) {
        const cx = qx[h], cy = qy[h]; h++;
        for (let k = 0; k < 4; k++) {
          const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
          const ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const j = ny * cols + nx;
          if (reach[j] || !free[j]) continue;
          reach[j] = 1; qx.push(nx); qy.push(ny);
        }
      }
      // Reachable standing spots around a container (outside its own body).
      function reachableAround(c, x, y) {
        const base = (c.r || 20);
        const col = c._collider;
        const wasDisabled = col ? col.disabled : false;
        if (col) col.disabled = true;
        let found = false;
        for (let a = 0; a < 16 && !found; a++) {
          for (let ri = 0; ri < 3 && !found; ri++) {
            const rr = base + 18 + ri * 9;
            const px = x + Math.cos(a * TAU / 16) * rr, py = y + Math.sin(a * TAU / 16) * rr;
            if (world.isBlocked(px, py, R)) continue;
            // The standing spot must be on the same side of any wall as the
            // container (a spot across a thin wall is not reachable from it).
            if (world.segBlocked && world.segBlocked(x, y, px, py, true)) continue;
            // Only trust the grid cell containing the standing spot itself; a
            // neighbouring cell can sit on the far side of a thin wall.
            const gx = Math.round(px / STEP), gy = Math.round(py / STEP);
            if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
            if (reach[gy * cols + gx]) { found = true; break; }
          }
        }
        if (col) col.disabled = wasDisabled;
        return found;
      }
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (!(c.type === 'barrel' || c.type === 'cratebox' || c.type === 'keycache')) continue;
        if (reachableAround(c, c.x, c.y)) continue;
        let moved = false;
        for (let d = 40; d <= 520 && !moved; d += 20) {
          for (let a = 0; a < 24 && !moved; a++) {
            const ang = a * TAU / 24 + d * 0.05;
            const x = c.x + Math.cos(ang) * d, y = c.y + Math.sin(ang) * d;
            if (!spotOk(x, y, c.type, { pad: 6, spawnPad: 130, gap: 60 })) continue;
            if (!reachableAround(c, x, y)) continue;
            if (c._collider) c._collider.disabled = true;
            c.x = x; c.y = y;
            if (c.solid) {
              const col = { x: x, y: y, w: c.w, h: c.h, br: Math.hypot(c.w, c.h) / 2, container: c };
              if (world._addCollider) world._addCollider(col);
              else world.colliders.push(col);
              c._collider = col;
            }
            moved = true;
          }
        }
      }
    })();

    return list;
  }

  // Loot for a dungeon interior: chests, vault coffers, crystal shrines,
  // smashable barrels/crates, a key stash and a guaranteed Iron Key cache laid
  // out per RS.DUNGEON_LOOT. Tiers climb with the dungeon's danger tier
  // (containerTierBonus + extraRolls), so hot dungeons reward deeper pushes.
  function buildDungeonLoot(world, def, tier, seed) {
    const rng = U.mulberry32((seed ^ 0x5d7e2a1b) >>> 0);
    const list = [];
    world.containers = list;
    world.nodes = [];
    world.breakables = world.breakables || [];
    const loot = RS.DUNGEON_LOOT || [];
    const floorIdx = Math.max(1, world.floorIndex || 1);
    const tierBonus = (tier && tier.containerTierBonus ? tier.containerTierBonus : 0) + (floorIdx - 1) + (world.isRaid ? 1 : 0);
    const extraRolls = (tier && tier.extraRolls ? tier.extraRolls : 0) + (floorIdx - 1) + (world.isRaid ? 1 : 0);
    const regionId = (world.region && world.region.id) || 'isle';
    for (let i = 0; i < loot.length; i++) {
      const e = loot[i];
      const d = CONTAINER_TYPES[e.type];
      if (!d) continue;
      const isKeyCache = !!d.keyCache;
      const locked = !!e.locked && !isKeyCache;
      const baseTier = (e.type === 'barrel' || e.type === 'cratebox') ? 1 : 2;
      const c = {
        type: e.type, name: d.name, icon: d.icon,
        x: e.x, y: e.y, w: d.w, h: d.h, r: d.r, solid: d.solid,
        seed: (Math.floor(rng() * 1e9)) >>> 0,
        tier: U.clamp(baseTier + tierBonus, 1, 4),
        bonus: null, regionId: regionId,
        zoneId: def.id, zoneName: def.name,
        extraRolls: extraRolls,
        state: 'closed',
        items: isKeyCache ? [{ id: 'key', count: 1 }] : null,
        locked: locked, vaultBonus: locked, lockedDenyT: 0,
        searchTime: d.searchTime, searchT: 0, popT: 0,
        breakable: !!d.breakable, broken: false,
        keyCache: isKeyCache, journal: false, loreId: null, loreNote: null,
        source: null, read: false,
      };
      // Veilbound: Ancient relic alcove. From Floor 2 down, the vault-gallery
      // locker of Frostpeak Mine and Haven Crypts is an ancient relic coffer:
      // a named alcove. The scoped `relicRune` marker makes rollContainer
      // REPLACE one of this locker's existing ordinary rolls with a single
      // fixed themed rune — never a stacked bonus and never an extra roll — so
      // the roll budget, key cost, search time, chest count and XP stay
      // exactly as the normal locker.
      if (e.type === 'locker' && e.x === 380 && e.y === 870 && floorIdx >= 2 &&
          (def.id === 'frostpeak_mine' || def.id === 'haven_crypts')) {
        const relicFrost = def.id === 'frostpeak_mine';
        c.name = relicFrost ? 'Frostforged Relic Coffer' : 'Moonlit Reliquary';
        c.relicRune = relicFrost ? 'rune_frost' : 'rune_storm';
      }
      ensureGlint(c);
      list.push(c);
      if (d.breakable) world.breakables.push(c);
      if (c.solid) {
        const col = { x: c.x, y: c.y, w: c.w, h: c.h, br: Math.hypot(c.w, c.h) / 2, container: c };
        if (world._addCollider) world._addCollider(col);
        else world.colliders.push(col);
        c._collider = col;
      }
    }
    // Veilbound: Lost Archivist clue. Haven Crypts Floor 2 only — one optional
    // journal, the Archivist's Last Page, tucked into a free west-gallery bay
    // beside the colonnade (native collider probe: standable, clear of loot
    // and rhythm traps). Non-solid, no collider, no reward: reading rides the
    // existing journal path (readJournal -> Save.markLoreRead) and the note's
    // xp is 0.
    if (def.id === 'haven_crypts' && floorIdx === 2) {
      const jd = CONTAINER_TYPES.journal;
      const jc = {
        type: 'journal', name: jd.name, icon: jd.icon,
        x: 350, y: 1065, w: jd.w, h: jd.h, r: jd.r, solid: jd.solid,
        seed: (Math.floor(rng() * 1e9)) >>> 0,
        tier: 1, bonus: null, regionId: regionId,
        zoneId: def.id, zoneName: def.name,
        extraRolls: 0, state: 'closed', items: null,
        locked: false, vaultBonus: false, lockedDenyT: 0,
        searchTime: jd.searchTime, searchT: 0, popT: 0,
        breakable: false, broken: false, keyCache: false,
        journal: true, loreId: 'veil_archivist_page',
        loreNote: LORE_BY_ID['veil_archivist_page'] || null,
        source: 'Haven Crypts', read: false,
      };
      ensureGlint(jc);
      list.push(jc);
    }
    // Floor-aware portals:
    // - Floor 1 south gate: Exit Gate back to the overworld entrance.
    // - Floor 2+ south gate: Stairs Up back to the previous floor (no direct overworld exit).
    // - Non-bottom floors north Sanctum: Stairs Down to the next deeper floor.
    // - Bottom floor Sanctum alcove: Hidden Exit (unseals when the boss dies; extracts out of the raid).
    const exit = world.exit || { x: 1200, y: 1640, r: 70 };
    function makePortal(opts) {
      return Object.assign({
        icon: 'key', portal: true, dungeonId: def.id, dungeonKind: def.kind || 'cave',
        w: 0, h: 0, solid: false, seed: 0, tier: 1, bonus: null, regionId: regionId,
        zoneId: def.id, zoneName: def.name, extraRolls: 0,
        state: 'closed', items: [], glintRank: 0, glintColor: RS.RARITY.common.color,
        locked: false, lockedDenyT: 0, searchTime: 0, searchT: 0, popT: 0,
        breakable: false, broken: false, keyCache: false, journal: false,
        isPortal: true, source: null,
      }, opts);
    }
    if ((world.floorIndex || 1) === 1 && !def.secretVault) {
      list.push(makePortal({
        type: 'exit', name: 'Exit Gate', portalKind: 'exit', glow: '#ffd166',
        x: exit.x, y: exit.y, r: exit.r || 70,
      }));
    } else if (world.stairsUp) {
      list.push(makePortal({
        type: 'stairs_up', name: 'Stairs Up (Floor ' + (world.floorIndex - 1) + ')',
        portalKind: 'stairs_up', glow: '#9cc7ff',
        x: world.stairsUp.x, y: world.stairsUp.y, r: world.stairsUp.r || 70,
        targetFloor: world.floorIndex - 1,
      }));
    }
    if (world.stairsDown) {
      list.push(makePortal({
        type: 'stairs_down', name: 'Stairs Down (Floor ' + (world.floorIndex + 1) + ')',
        portalKind: 'stairs_down', glow: '#ff9a5c',
        x: world.stairsDown.x, y: world.stairsDown.y, r: world.stairsDown.r || 66,
        targetFloor: world.floorIndex + 1,
      }));
    }
    if (world.hiddenExit) {
      list.push(makePortal({
        type: 'hidden_exit', name: 'Hidden Exit', portalKind: 'hidden_exit', glow: '#6dffb3',
        x: world.hiddenExit.x, y: world.hiddenExit.y, r: world.hiddenExit.r || 66,
        sealed: !!world.hiddenExit.sealed,
      }));
    }
    // 34adv #17 — Rootbound Sanctum Floor 1: an optional two-step rune
    // mechanism. The two rune stones must be pressed in order (first stone
    // arms, second stone completes) or the pair gutters out; only a correct
    // sequence unseals the Root Door at the gallery's centre. Both stones and
    // the door sit on native open floor (collider-probed at build time).
    // Purely live interaction state: no Save, inventory or raid-clock writes,
    // and the bottom-floor Hidden Exit stays exactly as the boss sealed it.
    if (def.id === 'verdant-dungeon' && floorIdx === 1) {
      const runeStones = [
        { order: 1, x: 430, y: 1400, name: 'First Rune Stone', glow: '#8fe4b0' },
        { order: 2, x: 1980, y: 640, name: 'Second Rune Stone', glow: '#ffd166' },
      ];
      for (let i = 0; i < runeStones.length; i++) {
        const s = runeStones[i];
        list.push(makePortal({
          type: 'rune_switch', name: s.name, portalKind: 'rune_switch', glow: s.glow,
          x: s.x, y: s.y, r: 34,
          portal: false, isPortal: false,
          runeMechanism: { order: s.order, activated: false },
        }));
      }
      list.push(makePortal({
        type: 'secret_enter', name: 'Sealed Root Door', portalKind: 'secret_enter',
        glow: '#b78cff', x: 1200, y: 990, r: 40, locked: true,
      }));
      world.runePuzzle = { solved: false };
    }
    // The secret vault's only way out is the Root Door standing behind it.
    if (def.secretVault) {
      list.push(makePortal({
        type: 'secret_return', name: 'Root Door', portalKind: 'secret_return',
        glow: '#b78cff', x: 1200, y: 1120, r: 40,
      }));
      // 34adv #18: optional branch offering. Both lanes are pre-authored
      // corridors over the native floor, collider-probed clear of walls and
      // props: the safe lane holds the central corridor straight to the Root
      // Door (clear of every trap), while the risk lane flanks east through
      // the gallery fire trap to a sealed cache guarded by the gallery camp.
      const safe = {
        id: 'verdant_vault_root_lane', name: 'Root Lane',
        path: [{ x: 1200, y: 1455 }, { x: 1200, y: 1300 }, { x: 1200, y: 1120 }],
      };
      const risk = {
        id: 'verdant_vault_bramble_flank', name: 'Bramble Flank',
        path: [{ x: 1200, y: 1455 }, { x: 1490, y: 1385 }, { x: 1250, y: 1175 },
          { x: 1210, y: 1105 }, { x: 1420, y: 1010 }, { x: 1600, y: 920 }],
        treasureId: 'verdant_vault_treasure',
        guardianCampId: def.id + '_gallery',
        shortcutId: 'verdant_vault_spring',
      };
      world.branchRoutes = { safe: safe, risk: risk };
      // Keep the locker roll and search time, but only a full gallery
      // clear can unseal this cache. Iron Keys cannot open it.
      const ld = CONTAINER_TYPES.locker;
      const cache = {
        type: 'locker', name: 'Rootbound Branch Cache', icon: ld.icon,
        x: 1660, y: 950, w: ld.w, h: ld.h, r: ld.r, solid: ld.solid,
        seed: (Math.floor(rng() * 1e9)) >>> 0,
        tier: U.clamp(2 + tierBonus, 1, 4), bonus: null, regionId: regionId,
        zoneId: def.id, zoneName: def.name,
        extraRolls: extraRolls, state: 'closed',
        items: null, locked: true, vaultBonus: true, lockedDenyT: 0,
        searchTime: ld.searchTime, searchT: 0, popT: 0,
        breakable: false, broken: false, keyCache: false, journal: false,
        loreId: null, loreNote: null, source: null, read: false,
        branchTreasure: true, branchTreasureId: risk.treasureId,
        guardianCampId: risk.guardianCampId,
      };
      cache.items = rollContainer(cache);
      ensureGlint(cache);
      list.push(cache);
      if (cache.solid) {
        const col = { x: cache.x, y: cache.y, w: cache.w, h: cache.h, br: Math.hypot(cache.w, cache.h) / 2, container: cache };
        if (world._addCollider) world._addCollider(col);
        else world.colliders.push(col);
        cache._collider = col;
      }
      // Optional shortcut home: a Rootbound Spring at the risk lane's end
      // returns the raider straight to the parent floor beside the Root Door.
      // The vault's own Root Door exit stays exactly as authored.
      list.push(makePortal({
        type: 'branch_spring', name: 'Rootbound Spring', portalKind: 'branch_shortcut',
        glow: '#8fe4b0', x: 1690, y: 890, r: 34,
        branchShortcutId: risk.shortcutId,
      }));
    }
    return list;
  }

  // ------------------------------------------------------------ harvest nodes
  // Each biome has its own harvestable resource:
  //   pines      — Oldwood Pine trees (CHOP)      -> logs
  //   highlands  — Rune Ore Veins (MINE)          -> ore
  //   mirebog    — Mirebog Herbs (PICK)           -> herb
  //   ruins      — Ruined Reliquaries (GATHER)    -> scrap_metal
  //   shore      — Silverwater Fishing Spots (FISH) -> fish
  const NODE_TYPES = {
    ore: {
      name: 'Rune Ore Vein', verb: 'MINE', prog: 'MINING', icon: 'ore', item: 'ore',
      skill: 'mining', toolKind: 'pickaxe', noise: 320,
      yieldMin: 1, yieldMax: 2, harvestTime: 2.3, xp: 28, r: 28, w: 62, h: 50, solid: true, harvest: 'ore',
      tiers: [
        { tier: 1, name: 'Rune Ore Vein',    item: 'ore',         reqLevel: 1,  reqToolTier: 0, reqToolName: '',                harvestTime: 2.3, xp: 28,  noise: 320, yieldMin: 1, yieldMax: 2 },
        { tier: 2, name: 'Mithril Ore Vein', item: 'mithril_ore', reqLevel: 10, reqToolTier: 2, reqToolName: 'Iron Pickaxe',    harvestTime: 2.8, xp: 62,  noise: 400, yieldMin: 1, yieldMax: 2 },
        { tier: 3, name: 'Runite Ore Vein',  item: 'runite_ore',  reqLevel: 25, reqToolTier: 3, reqToolName: 'Mithril Pickaxe', harvestTime: 3.4, xp: 120, noise: 480, yieldMin: 1, yieldMax: 3 },
      ],
    },
    scrap: {
      name: 'Ruined Reliquary', verb: 'GATHER', prog: 'GATHERING', icon: 'scrap_metal', item: 'scrap_metal',
      skill: 'salvaging', toolKind: null, noise: 280,
      yieldMin: 2, yieldMax: 3, harvestTime: 1.7, xp: 18, r: 24, w: 54, h: 42, solid: true, harvest: 'scrap',
    },
    wood: {
      name: 'Oldwood Pine', verb: 'CHOP', prog: 'WOODCUTTING', icon: 'logs', item: 'logs',
      skill: 'woodcutting', toolKind: 'axe', noise: 300,
      yieldMin: 1, yieldMax: 2, harvestTime: 2.5, xp: 26, r: 20, w: 40, h: 90, solid: true, harvest: 'wood',
      tiers: [
        { tier: 1, name: 'Oldwood Pine', item: 'logs',        reqLevel: 1,  reqToolTier: 0, reqToolName: '',                harvestTime: 2.5, xp: 26,  noise: 300, yieldMin: 1, yieldMax: 2 },
        { tier: 2, name: 'Willow Tree',  item: 'willow_logs', reqLevel: 10, reqToolTier: 2, reqToolName: 'Iron Hatchet',    harvestTime: 3.0, xp: 58,  noise: 370, yieldMin: 1, yieldMax: 2 },
        { tier: 3, name: 'Yew Tree',     item: 'yew_logs',    reqLevel: 25, reqToolTier: 3, reqToolName: 'Mithril Hatchet', harvestTime: 3.6, xp: 114, noise: 440, yieldMin: 1, yieldMax: 3 },
      ],
    },
    herb: {
      name: 'Mirebog Herb', verb: 'PICK', prog: 'HERBLORE', icon: 'herb', item: 'herb',
      skill: 'herblore', toolKind: 'secateurs', noise: 180,
      yieldMin: 1, yieldMax: 2, harvestTime: 1.9, xp: 22, r: 18, w: 56, h: 40, solid: false, harvest: 'herb',
      tiers: [
        { tier: 1, name: 'Mirebog Herb',      item: 'herb',         reqLevel: 1,  reqToolTier: 0, reqToolName: '',                harvestTime: 1.9, xp: 22,  noise: 180, yieldMin: 1, yieldMax: 2 },
        { tier: 2, name: 'Ranarr Weed Patch', item: 'ranarr_herb',  reqLevel: 10, reqToolTier: 2, reqToolName: 'Iron Secateurs',  harvestTime: 2.3, xp: 50,  noise: 220, yieldMin: 1, yieldMax: 2 },
        { tier: 3, name: 'Torstol Bloom',     item: 'torstol_herb', reqLevel: 25, reqToolTier: 3, reqToolName: 'Magic Secateurs', harvestTime: 2.8, xp: 102, noise: 270, yieldMin: 1, yieldMax: 3 },
      ],
    },
    fish: {
      name: 'Silverwater Trout Spot', verb: 'FISH', prog: 'FISHING', icon: 'fish', item: 'fish',
      skill: 'fishing', toolKind: 'rod', noise: 210,
      yieldMin: 1, yieldMax: 2, harvestTime: 2.4, xp: 24, r: 18, w: 60, h: 44, solid: false, harvest: 'fish',
      tiers: [
        { tier: 1, name: 'Silverwater Trout Spot', item: 'fish',       reqLevel: 1,  reqToolTier: 0, reqToolName: '',                harvestTime: 2.4, xp: 24,  noise: 210, yieldMin: 1, yieldMax: 2 },
        { tier: 2, name: 'Deepwater Salmon Spot',  item: 'raw_salmon', reqLevel: 10, reqToolTier: 2, reqToolName: 'Fly Fishing Rod', harvestTime: 2.9, xp: 54,  noise: 250, yieldMin: 1, yieldMax: 2 },
        { tier: 3, name: 'Abyssal Shark Shoal',    item: 'raw_shark',  reqLevel: 25, reqToolTier: 3, reqToolName: 'Mithril Harpoon', harvestTime: 3.5, xp: 110, noise: 300, yieldMin: 1, yieldMax: 3 },
      ],
    },
  };
  // Spark / float colours per harvest node kind.
  const NODE_SPARK = { ore: '#ffb066', wood: '#f0d090', herb: '#a8f0b0', fish: '#9fe0ff', scrap: '#a9c8ff' };
  // Minimap diamond colours per harvest node kind.
  const NODE_MAP = { ore: '#ff8a3d', wood: '#e6c47c', herb: '#8fe3b4', fish: '#7fc8ff', scrap: '#9fd0ff' };

  // Physical 48k trail forage / cache pockets. Opt-in only: a continent
  // region that explicitly declares physicalBounds 48000x32000 (the native
  // continent extent resolvePhysicalBounds accepts). Legacy 24k regions and
  // any non-physical world keep byte-identical layouts: this runs strictly
  // AFTER the authored ring/portal generation, appends only, and draws from
  // a separate deterministic per-route RNG stream so the core generator
  // sequence (and every existing prefix hash) is untouched. No profile,
  // region or extent data is mutated; no rare/locked/moonlit/extra-roll
  // variants are ever produced — pockets are ordinary tier-1 harvest nodes
  // and crate/barrel/wreck caches placed along authored trail corridors,
  // 120-800px off-road, >1000px from every named place, hero-reachable via
  // a real isBlocked(…,15) line-of-walk to the nearest route.
  const TRAIL_POCKET_W = 48000, TRAIL_POCKET_H = 32000;
  const TRAIL_NODE_QUOTA = 18, TRAIL_CONTAINER_QUOTA = 6;

  function buildTrailPockets(world, seed) {
    const pb = world.region && world.region.physicalBounds;
    if (!world.continentProfile || !pb) return;
    if (pb.w !== TRAIL_POCKET_W || pb.h !== TRAIL_POCKET_H) return;
    if (world.w !== TRAIL_POCKET_W || world.h !== TRAIL_POCKET_H) return;
    const p = world.continentProfile;
    const routes = p.paths || [];
    if (!routes.length) return;
    const W = world.w, H = world.h;
    const existingN = world.nodes || [], existingC = world.containers || [];
    const zoneList = world.zones || [], lairList = world.bossLairs || [];
    const placed = []; // {x,y,r,li} new pockets this pass

    // Deterministic per-route streams, derived after the core sequence.
    const routeStream = (li) => U.mulberry32(((seed >>> 0) ^ Math.imul(li + 1, 0x9E3779B1) ^ 0x5f37a3d7) >>> 0);
    // Shared pocket seed stream (containers/nodes draws) — separate from
    // every generator rng above.
    const prng = U.mulberry32(((seed >>> 0) ^ 0x2f6e5b13 ^ 0x74a1c0de) >>> 0);

    const nearestRoute = (x, y) => {
      let best = { d: Infinity, x: 0, y: 0, l: 0 };
      for (let l = 0; l < routes.length; l++) {
        const line = routes[l];
        for (let i = 1; i < line.length; i++) {
          const ax = line[i - 1][0], ay = line[i - 1][1], dx = line[i][0] - ax, dy = line[i][1] - ay;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
          const qx = ax + t * dx, qy = ay + t * dy, d = Math.hypot(x - qx, y - qy);
          if (d < best.d) best = { d, x: qx, y: qy, l };
        }
      }
      return best;
    };

    // Sample candidate offsets along each route: 150-710px perpendicular to
    // the authored trail, both sides, with deterministic jitter.
    const pools = routes.map((line, li) => {
      const rng = routeStream(li);
      const segs = [];
      let total = 0;
      for (let i = 1; i < line.length; i++) {
        const dx = line[i][0] - line[i - 1][0], dy = line[i][1] - line[i - 1][1];
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;
        segs.push({ ax: line[i - 1][0], ay: line[i - 1][1], dx, dy, len, start: total });
        total += len;
      }
      const out = [];
      for (let s = 160; s < total && out.length < 44; s += 480 + rng() * 300) {
        let seg = segs[0];
        for (const q of segs) { if (q.start <= s) seg = q; else break; }
        const t = (s - seg.start) / seg.len;
        const bx = seg.ax + seg.dx * t, by = seg.ay + seg.dy * t;
        const nx = -seg.dy / seg.len, ny = seg.dx / seg.len;
        for (const side of [1, -1]) {
          const off = (150 + rng() * 560) * side;
          out.push({ x: bx + nx * off + (rng() - 0.5) * 120, y: by + ny * off + (rng() - 0.5) * 120, li });
        }
      }
      return out;
    });

    const clearOf = (x, y, r, minNew) => {
      for (const o of placed) if (Math.hypot(x - o.x, y - o.y) < minNew) return false;
      for (const o of existingN) if (Math.hypot(x - o.x, y - o.y) < 110) return false;
      for (const o of existingC) if (Math.hypot(x - o.x, y - o.y) < 110) return false;
      return true;
    };

    const eligible = (cand, r) => {
      const x = cand.x, y = cand.y;
      if (!(x > 96 && x < W - 96 && y > 96 && y < H - 96)) return null;
      for (const q of (p.places || [])) if (Math.hypot(q.x - x, q.y - y) <= 1040) return null;
      const nr = nearestRoute(x, y);
      if (!(nr.d >= 140 && nr.d <= 760)) return null;
      for (const z of zoneList) if (Math.hypot(x - z.x, y - z.y) <= z.radius + 90) return null;
      for (const z of lairList) if (Math.hypot(x - z.x, y - z.y) <= z.radius + 110) return null;
      if (world.spawn && Math.hypot(x - world.spawn.x, y - world.spawn.y) < 420) return null;
      if (world.nearLandmark && world.nearLandmark(x, y, 90)) return null;
      if (world.isBlocked(x, y, r + 26)) return null;
      if (!clearOf(x, y, r, 130)) return null;
      return nr;
    };

    // Mirrors the hero walk check: clear 15px-radius line-of-walk from one
    // of 12 ring positions around the pocket to the nearest route point.
    const reachable = (x, y, r, px, py) => {
      const ring = r + 32;
      for (let k = 0; k < 12; k++) {
        const a = k * Math.PI / 6;
        const rx = x + ring * Math.cos(a), ry = y + ring * Math.sin(a);
        const steps = Math.ceil(Math.hypot(rx - px, ry - py) / 25);
        if (steps < 1 || world.isBlocked(rx, ry, 15) || world.isBlocked(px, py, 15)) continue;
        let ok = true;
        for (let i = 1; i < steps; i++) {
          const t = i / steps;
          if (world.isBlocked(rx + (px - rx) * t, ry + (py - ry) * t, 15)) { ok = false; break; }
        }
        if (ok) return true;
      }
      return false;
    };

    // Regional harvest selection: use the continent profile's actual biome
    // harvest when it is a valid stock node type (e.g. Storm ore), always
    // alongside herb. Still exactly one prng draw per node, so the pocket
    // stream shape and quotas are unchanged.
    const trailNodeTypes = (() => {
      const list = [];
      const hv = p.biome && p.biome.harvest;
      if (hv && NODE_TYPES[hv]) list.push(hv);
      if (list.indexOf('herb') < 0) list.push('herb');
      return list;
    })();
    // Clearance and reach are checked at the largest radius this selection
    // can produce, so the actually placed node (e.g. ore r28, scrap r24)
    // remains genuinely clear and hero-reachable, not just a hardcoded 22.
    const trailNodeRadius = trailNodeTypes.reduce((m, t) => Math.max(m, NODE_TYPES[t].r || 22), 22);
    const nodeTypeAt = () => trailNodeTypes[Math.floor(prng() * trailNodeTypes.length) % trailNodeTypes.length];
    const containerTypeAt = () => ['crate', 'barrel', 'wreck'][Math.floor(prng() * 3) % 3];

    const makeNode = (cand, nr) => {
      const type = nodeTypeAt(), d = NODE_TYPES[type];
      if (!d) return null;
      const td = (d.tiers && d.tiers[0]) || null;
      const dz = RS.DangerZones;
      const zone = (dz && dz.at) ? dz.at(world.dangerZones || [], cand.x, cand.y) : null;
      const biome = world.biomeAt ? world.biomeAt(cand.x, cand.y) : null;
      const n = {
        isNode: true, type: type, name: td ? td.name : d.name, verb: d.verb, prog: d.prog,
        icon: d.icon, item: td ? td.item : d.item,
        skill: d.skill || 'salvaging', toolKind: d.toolKind || null,
        nodeTier: td ? td.tier : 1,
        reqLevel: td ? td.reqLevel : 1,
        reqToolTier: td ? td.reqToolTier : 0,
        reqToolName: td ? td.reqToolName : '',
        noise: td ? td.noise : (d.noise || 260),
        x: cand.x, y: cand.y, w: d.w, h: d.h, r: d.r,
        seed: (Math.floor(prng() * 1e9)) >>> 0,
        state: 'ready',
        harvestTime: td ? td.harvestTime : d.harvestTime,
        xp: td ? td.xp : d.xp,
        yieldMin: td ? td.yieldMin : d.yieldMin,
        yieldMax: td ? td.yieldMax : d.yieldMax,
        biomeId: biome ? biome.id : null,
        zoneId: zone ? zone.id : null,
        zoneName: zone ? zone.name : null,
        yieldBonus: 0,
        searchT: 0, popT: 0,
      };
      world.nodes.push(n);
      if (d.solid) {
        const col = { x: n.x, y: n.y, r: d.r };
        if (world._addCollider) world._addCollider(col);
        else world.colliders.push(col);
      }
      placed.push({ x: n.x, y: n.y, r: n.r, li: cand.li });
      return n;
    };

    const makeContainer = (cand, nr) => {
      const type = containerTypeAt(), d = CONTAINER_TYPES[type];
      if (!d) return null;
      const region = world.region || null;
      const regionId = region ? region.id : 'isle';
      const tierBonus = (region && region.tierBonus) || 0;
      const dz = RS.DangerZones;
      const zone = (dz && dz.at) ? dz.at(world.dangerZones || [], cand.x, cand.y) : null;
      const c = {
        type: type, name: d.name, icon: d.icon,
        x: cand.x, y: cand.y, w: d.w, h: d.h, r: d.r, solid: d.solid,
        seed: (Math.floor(prng() * 1e9)) >>> 0,
        tier: U.clamp(1 + tierBonus, 1, 4),
        bonus: null, regionId: regionId,
        zoneId: zone ? zone.id : null,
        zoneName: zone ? zone.name : null,
        extraRolls: 0,
        state: 'closed',
        items: null,
        locked: false,
        vaultBonus: false,
        starterCache: false,
        lockedDenyT: 0,
        searchTime: d.searchTime,
        searchT: 0,
        popT: 0,
        breakable: !!d.breakable,
        broken: false,
        keyCache: false,
        journal: false,
        loreId: null,
        loreNote: null,
        source: 'trail',
        read: false,
      };
      world.containers.push(c);
      if (c.breakable) (world.breakables || (world.breakables = [])).push(c);
      if (c.solid) {
        const col = { x: c.x, y: c.y, w: c.w, h: c.h, br: Math.hypot(c.w, c.h) / 2, container: c };
        if (world._addCollider) world._addCollider(col);
        else world.colliders.push(col);
        c._collider = col;
      }
      placed.push({ x: c.x, y: c.y, r: c.r, li: cand.li });
      return c;
    };

    // Filter pools once per kind (route-tagged), then place with far-area
    // guarantees first and deterministic round-robin route rotation after.
    const nodePool = [], contPool = [];
    for (const pool of pools) {
      for (const cand of pool) {
        const nrN = eligible(cand, trailNodeRadius);
        if (nrN) nodePool.push({ cand, nr: nrN });
        const nrC = eligible(cand, 33);
        if (nrC) contPool.push({ cand, nr: nrC });
      }
    }

    let nLeft = TRAIL_NODE_QUOTA, cLeft = TRAIL_CONTAINER_QUOTA;
    const tryTake = (e, kind) => {
      if (kind === 'node') {
        if (!nLeft) return false;
        if (!reachable(e.cand.x, e.cand.y, trailNodeRadius, e.nr.x, e.nr.y)) return false;
        if (!eligible(e.cand, trailNodeRadius)) return false;
        if (makeNode(e.cand, e.nr)) { nLeft--; return true; }
        return false;
      }
      if (!cLeft) return false;
      if (!reachable(e.cand.x, e.cand.y, 33, e.nr.x, e.nr.y)) return false;
      if (!eligible(e.cand, 33)) return false;
      if (makeContainer(e.cand, e.nr)) { cLeft--; return true; }
      return false;
    };
    const dropFrom = (pool, e) => { const i = pool.indexOf(e); if (i >= 0) pool.splice(i, 1); };
    // Far-area guarantees first: two far-x nodes, two far-y nodes and one
    // far container, preferring distinct route corridors.
    const farNodes = (pred, want) => {
      const used = new Set();
      for (let i = 0; i < want; i++) {
        let list = nodePool.filter(e => pred(e) && !used.has(e.cand.li));
        if (!list.length) list = nodePool.filter(pred);
        let got = false;
        for (const e of list) { if (tryTake(e, 'node')) { used.add(e.cand.li); got = true; break; } dropFrom(nodePool, e); }
        if (!got) break;
      }
    };
    farNodes(e => e.cand.x >= 24000, 2);
    farNodes(e => e.cand.y >= 16000, 2);
    {
      const used = new Set();
      for (let i = 0; i < 1; i++) {
        let list = contPool.filter(e => (e.cand.x >= 24000 || e.cand.y >= 16000) && !used.has(e.cand.li));
        if (!list.length) list = contPool.filter(e => e.cand.x >= 24000 || e.cand.y >= 16000);
        let got = false;
        for (const e of list) { if (tryTake(e, 'container')) { used.add(e.cand.li); got = true; break; } dropFrom(contPool, e); }
        if (!got) break;
      }
    }

    // Deterministic round-robin route rotation fills the remaining quotas,
    // far-biased candidates first on each corridor.
    const farBias = (e, kind) => {
      if (kind === 'node') return (e.cand.x >= 24000 ? 2 : 0) + (e.cand.y >= 16000 ? 1 : 0);
      return (e.cand.x >= 24000 || e.cand.y >= 16000) ? 1 : 0;
    };
    const rot = ((seed >>> 0) % Math.max(1, routes.length));
    let guard = 0;
    while ((nLeft > 0 || cLeft > 0) && guard++ < 4000) {
      let progressed = false;
      for (let k = 0; k < routes.length && (nLeft > 0 || cLeft > 0); k++) {
        const li = (rot + k) % routes.length;
        const pickNode = nodePool
          .filter(e => e.cand.li === li)
          .sort((a, b) => (farBias(b, 'node') - farBias(a, 'node')) || (a.nr.d - b.nr.d))[0];
        const pickCont = contPool
          .filter(e => e.cand.li === li)
          .sort((a, b) => (farBias(b, 'container') - farBias(a, 'container')) || (a.nr.d - b.nr.d))[0];
        if (pickNode && nLeft > 0) {
          if (tryTake(pickNode, 'node')) { dropFrom(nodePool, pickNode); progressed = true; continue; }
          dropFrom(nodePool, pickNode);
        }
        if (pickCont && cLeft > 0) {
          if (tryTake(pickCont, 'container')) { dropFrom(contPool, pickCont); progressed = true; continue; }
          dropFrom(contPool, pickCont);
        }
      }
      if (!progressed) break;
    }

    // Distinct native gathering activity choices (physical 48k worlds only:
    // this pass sits behind every physicalBounds gate above, so legacy 24k
    // regions and non-physical worlds never run it). The first tier-1 wood
    // pair, the first tier-1 herb pair and — roadmap #28 existing-mine
    // activity parity — the first two actual tier-1 ore nodes (only when a
    // real pair exists, never a lone styled node) become named Quick (fast,
    // loud) and Quiet (slow, quieter) variants of the ordinary node — a real
    // timing/noise trade for the player. Pure in-place relabel of
    // already-placed nodes: zero RNG draws, identical coordinates/seed/
    // tier/tool gates/stock/yield/XP/drop tables, and the quick+quiet
    // harvestTime and noise aggregates stay at exactly 2x the ordinary
    // values, so no free value is created. Every other node — including all
    // remaining ore and every higher tier — keeps the ordinary timing and
    // noise it has always had.
    const ACTIVITY_STYLES = [
      { style: 'quick', label: 'Quick', timeMul: 0.75, noiseMul: 1.4 },
      { style: 'quiet', label: 'Quiet', timeMul: 1.25, noiseMul: 0.6 },
    ];
    const activitySeen = { wood: 0, herb: 0 };
    let tier1OreCount = 0;
    for (const n of world.nodes) if (n && n.isNode && n.type === 'ore' && n.nodeTier === 1) tier1OreCount++;
    if (tier1OreCount >= 2) activitySeen.ore = 0;
    for (const n of world.nodes) {
      const slot = (n && n.isNode && n.nodeTier === 1) ? activitySeen[n.type] : -1;
      if (!(slot >= 0) || slot > 1) continue;
      const v = ACTIVITY_STYLES[slot];
      n.gatherStyle = v.style;
      n.name = n.name + ' (' + v.label + ')';
      n.harvestTime = n.harvestTime * v.timeMul;
      n.noise = Math.round(n.noise * v.noiseMul);
      activitySeen[n.type] = slot + 1;
    }
  }

  function buildMapNodes(world, seed) {
    const rng = U.mulberry32((seed ^ 0x3a71c0de) >>> 0);
    const TILE = CFG.tile;
    const list = [];
    world.nodes = list;
    const cons = world.containers || [];
    const zones = world.zones || RS.ZONES;
    const buildings = world.buildings || RS.BUILDINGS;

    function insideBuilding(x, y, pad) {
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const x0 = b.x0 * TILE - pad, x1 = (b.x1 + 1) * TILE + pad;
        const y0 = b.y0 * TILE - pad, y1 = (b.y1 + 1) * TILE + pad;
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return true;
      }
      return false;
    }

    function tooClose(x, y, minD) {
      for (let i = 0; i < list.length; i++) {
        if (Math.hypot(list[i].x - x, list[i].y - y) < minD) return true;
      }
      for (let i = 0; i < cons.length; i++) {
        if (Math.hypot(cons[i].x - x, cons[i].y - y) < minD + 20) return true;
      }
      return false;
    }

    function spotOk(x, y, type, opts) {
      const d = NODE_TYPES[type];
      opts = opts || {};
      const pad = opts.pad !== undefined ? opts.pad : 10;
      const r = d.r + pad;
      if (x < r + TILE || y < r + TILE || x > world.w - r - TILE || y > world.h - r - TILE) return false;
      if (world.isBlocked(x, y, r)) return false;
      // Harvest nodes stay off lanes/trails and landmark courtyards.
      if (world.continentProfile ? RS.ContinentRuntime.localDistanceToPath(world.paths,x,y)<100 : RS.World && RS.World.pathNear && RS.World.pathNear(x, y, 100)) return false;
      if (world.nearLandmark && world.nearLandmark(x, y, 80)) return false;
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (Math.hypot(z.x - x, z.y - y) < z.radius + 70) return false;
      }
      const lairs = world.bossLairs || RS.BOSS_LAIRS || [];
      for (let i = 0; i < lairs.length; i++) {
        const l = lairs[i];
        if (Math.hypot(l.x - x, l.y - y) < l.radius + 90) return false;
      }
      const sp = opts.spawnPad !== undefined ? opts.spawnPad : 140;
      if (Math.hypot(world.spawn.x - x, world.spawn.y - y) < sp) return false;
      for (let i = 0; i < world.doors.length; i++) {
        if (Math.hypot(world.doors[i].x - x, world.doors[i].y - y) < 62) return false;
      }
      if (tooClose(x, y, opts.gap || 110)) return false;
      if (opts.outdoor && insideBuilding(x, y, 36)) return false;
      return true;
    }

    const NODE_OPTS = {
      ore:   { pad: 10, gap: 120, spawnPad: 150 },
      scrap: { pad: 9,  gap: 108, spawnPad: 150 },
      wood:  { pad: 10, gap: 120, spawnPad: 150 },
      herb:  { pad: 8,  gap: 96,  spawnPad: 150 },
      fish:  { pad: 8,  gap: 90,  spawnPad: 180 },
    };

    function add(type, x, y, forceTier) {
      const d = NODE_TYPES[type];
      const dz = RS.DangerZones;
      const dangerZones = world.dangerZones || RS.DANGER_ZONES || [];
      const zone = dz && dz.at ? dz.at(dangerZones, x, y) : null;
      const zt = zone && dz && dz.tierOf ? dz.tierOf(zone) : null;
      const biome = world.biomeAt ? world.biomeAt(x, y) : null;
      let tierIdx = 0;
      if (d.tiers && d.tiers.length) {
        if (forceTier) {
          tierIdx = U.clamp(forceTier - 1, 0, d.tiers.length - 1);
        } else {
          const zKey = (zone && zone.tier) || (zt && (zt.baseTier || zt.tier || zt.id)) || '';
          if (zKey === 'hot' || zKey === 'deepwoods') tierIdx = Math.min(2, d.tiers.length - 1);
          else if (zKey === 'mid' || zKey === 'midwoods') tierIdx = Math.min(1, d.tiers.length - 1);
          else if (!zKey && world.spawn) {
            const dist = Math.hypot(x - world.spawn.x, y - world.spawn.y);
            if (dist > world.w * 0.44) tierIdx = Math.min(2, d.tiers.length - 1);
            else if (dist > world.w * 0.24) tierIdx = Math.min(1, d.tiers.length - 1);
          }
        }
      }
      const td = (d.tiers && d.tiers[tierIdx]) || null;
      const n = {
        isNode: true, type: type, name: td ? td.name : d.name, verb: d.verb, prog: d.prog,
        icon: d.icon, item: td ? td.item : d.item,
        skill: d.skill || 'salvaging', toolKind: d.toolKind || null,
        nodeTier: td ? td.tier : 1,
        reqLevel: td ? td.reqLevel : 1,
        reqToolTier: td ? td.reqToolTier : 0,
        reqToolName: td ? td.reqToolName : '',
        noise: td ? td.noise : (d.noise || 260),
        x: x, y: y, w: d.w, h: d.h, r: d.r,
        seed: (Math.floor(rng() * 1e9)) >>> 0,
        state: 'ready',       // ready | depleted
        harvestTime: td ? td.harvestTime : d.harvestTime,
        xp: td ? td.xp : d.xp,
        yieldMin: td ? td.yieldMin : d.yieldMin,
        yieldMax: td ? td.yieldMax : d.yieldMax,
        biomeId: biome ? biome.id : null,
        zoneId: zone ? zone.id : null,
        zoneName: zone ? zone.name : null,
        yieldBonus: zt ? (zt.nodeYieldBonus || 0) : 0,
        searchT: 0, popT: 0,
      };
      list.push(n);
      if (d.solid) {
        const col = { x: x, y: y, r: d.r };
        if (world._addCollider) world._addCollider(col);
        else world.colliders.push(col);
      }
      return n;
    }

    function nearSpawn(type, minD, maxD) {
      const opts = Object.assign({}, NODE_OPTS[type] || {}, { pad: 8, spawnPad: 140, gap: 56 });
      for (let a = 0; a < 140; a++) {
        const ang = rng() * TAU;
        const dist = minD + rng() * (maxD - minD);
        const x = world.spawn.x + Math.cos(ang) * dist;
        const y = world.spawn.y + Math.sin(ang) * dist;
        if (insideBuilding(x, y, 20)) continue;
        if (!spotOk(x, y, type, opts)) continue;
        const mx = world.spawn.x + Math.cos(ang) * dist * 0.55;
        const my = world.spawn.y + Math.sin(ang) * dist * 0.55;
        if (world.isBlocked(mx, my, 18)) continue;
        add(type, x, y, 1);
        return true;
      }
      return false;
    }

    if(world.continentProfile) {
      const p=world.continentProfile;
      for(const centre of [p.spawn,p.resource,p.town]) {
        for(let i=0;i<9;i++){
          const a=i*TAU/9+.6,d=205+i*46;
          const x=centre.x+Math.cos(a)*d,y=centre.y+Math.sin(a)*d, type=i%5===0?'herb':p.biome.harvest;
          if(!NODE_TYPES[type])continue;
          if(spotOk(x,y,type,{gap:98,spawnPad:150}))add(type,x,y,centre===p.resource?2:1);
        }
      }
      // Append-only physical trail pockets (no-op unless region.physicalBounds
      // opts into the native 48k continent extent); runs after the authored
      // ring generation so every existing prefix entry stays byte-identical.
      buildTrailPockets(world, seed);
      return list;
    }

    // Starter nodes right outside the drop point use the drop point's own
    // biome resource so the clearing teaches that region's gathering.
    const spawnBiome = world.biomeAt ? world.biomeAt(world.spawn.x, world.spawn.y) : null;
    const starterType = (spawnBiome && NODE_TYPES[spawnBiome.harvest] && spawnBiome.harvest !== 'fish')
      ? spawnBiome.harvest : 'scrap';
    nearSpawn(starterType, 170, 330);
    nearSpawn(starterType, 200, 370);

    // Harvest nodes are seeded per danger zone with the biome's own resource.
    // Hot zones carry more nodes and every node there yields a bonus item.
    const dangerZones = world.dangerZones || RS.DANGER_ZONES || [];
    const dz = RS.DangerZones;
    function placeNodeInZone(zone, type, opts, tries) {
      const dzList = world.dangerZones || RS.DANGER_ZONES;
      function valid(x, y) {
        if (Math.hypot(x - zone.x, y - zone.y) > zone.radius - 30) return false;
        if (dz && dz.at) {
          const found = dz.at(dzList, x, y);
          if (!found || dz.zoneId(found) !== zone.id) return false;
        }
        if (opts && opts.biomeId && world.biomeAt) {
          const bAt = world.biomeAt(x, y);
          if (bAt && bAt.id !== opts.biomeId) return false;
        }
        return spotOk(x, y, type, opts || {});
      }
      for (let a = 0; a < (tries || 150); a++) {
        const ang = rng() * TAU;
        const frac = 0.24 + rng() * 0.64;
        const x = zone.x + Math.cos(ang) * zone.radius * frac;
        const y = zone.y + Math.sin(ang) * zone.radius * frac;
        if (!valid(x, y)) continue;
        add(type, x, y);
        return true;
      }
      for (let d = zone.radius * 0.72; d >= 36; d -= 18) {
        for (let a = 0; a < 32; a++) {
          const ang = a * TAU / 32 + rng() * 0.08;
          const x = zone.x + Math.cos(ang) * d;
          const y = zone.y + Math.sin(ang) * d;
          if (!valid(x, y)) continue;
          add(type, x, y);
          return true;
        }
      }
      return false;
    }
    for (let zi = 0; zi < dangerZones.length; zi++) {
      const zone = dangerZones[zi];
      const cfg = dz ? dz.tierOf(zone) : null;
      if (!cfg) continue;
      // Nodes may sit in the open ruin yards (the zone centre is often a
      // yard); solid walls and pillars still block placement via isBlocked.
      const biome = world.biomeAt ? world.biomeAt(zone.x, zone.y) : null;
      const type = (biome && NODE_TYPES[biome.harvest]) ? biome.harvest : 'scrap';
      const count = cfg.nodeCount || 0;
      const opts = Object.assign({ outdoor: false, spawnPad: 150, biomeId: biome ? biome.id : null }, NODE_OPTS[type] || {});
      for (let k = 0; k < count; k++) placeNodeInZone(zone, type, opts);
    }

    // Biome resources scattered across the region: pine trees to chop in the
    // pines, ore rocks in the rocky highlands, herbs in the swamp, ruined
    // reliquaries in the ruins and fishing spots around the Silverwater shore.
    const biomes = RS.Biomes && RS.Biomes.list ? RS.Biomes.list : [];
    function polyBounds(poly) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i];
        if (p[0] < x0) x0 = p[0];
        if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1];
        if (p[1] > y1) y1 = p[1];
      }
      return { x0: x0, y0: y0, x1: x1, y1: y1 };
    }
    function placeLakeFish(biome, count) {
      const LAKE = RS.LAKE;
      if (!LAKE) return 0;
      const opts = Object.assign({}, NODE_OPTS.fish, { spawnPad: 220, outdoor: true });
      let made = 0;
      // First pass: evenly spaced spots around the walkable sand shore band.
      for (let i = 0; i < count * 8 && made < count; i++) {
        const ang = (i / (count * 8)) * TAU + rng() * 0.4;
        const factor = 1.06 + rng() * 0.07;
        const x = LAKE.x + Math.cos(ang) * LAKE.rx * factor;
        const y = LAKE.y + Math.sin(ang) * LAKE.ry * factor;
        if (!RS.Biomes.inPoly(biome.poly, x, y)) continue;
        const bAt = world.biomeAt ? world.biomeAt(x, y) : null;
        if (bAt && bAt.id !== biome.id) continue;
        if (insideBuilding(x, y, 30)) continue;
        if (!spotOk(x, y, 'fish', opts)) continue;
        add('fish', x, y);
        made++;
      }
      // Fallback scan of the shore band in case props crowded out a spot.
      for (let f = 1.06; f <= 1.14 && made < count; f += 0.02) {
        for (let k = 0; k < 36 && made < count; k++) {
          const ang = k * TAU / 36 + rng() * 0.1;
          const x = LAKE.x + Math.cos(ang) * LAKE.rx * f;
          const y = LAKE.y + Math.sin(ang) * LAKE.ry * f;
          if (!RS.Biomes.inPoly(biome.poly, x, y)) continue;
          const bAt = world.biomeAt ? world.biomeAt(x, y) : null;
          if (bAt && bAt.id !== biome.id) continue;
          if (!spotOk(x, y, 'fish', opts)) continue;
          add('fish', x, y);
          made++;
        }
      }
      return made;
    }
    for (let bi = 0; bi < biomes.length; bi++) {
      const biome = biomes[bi];
      const type = biome.harvest;
      if (!type || !NODE_TYPES[type]) continue;
      const count = biome.harvestCount || 10;
      if (type === 'fish') {
        placeLakeFish(biome, count);
        continue;
      }
      const opts = Object.assign({}, NODE_OPTS[type], { spawnPad: 300, outdoor: true });
      const bounds = polyBounds(biome.poly);
      for (let i = 0; i < count; i++) {
        for (let a = 0; a < 240; a++) {
          const x = bounds.x0 + TILE * 1.6 + rng() * (bounds.x1 - bounds.x0 - TILE * 3.2);
          const y = bounds.y0 + TILE * 1.6 + rng() * (bounds.y1 - bounds.y0 - TILE * 3.2);
          if (!RS.Biomes.inPoly(biome.poly, x, y)) continue;
          const bAt = world.biomeAt ? world.biomeAt(x, y) : null;
          if (bAt && bAt.id !== biome.id) continue;
          if (insideBuilding(x, y, 40)) continue;
          if (!spotOk(x, y, type, opts)) continue;
          add(type, x, y);
          break;
        }
      }
    }
    if (RS.WorldVillages && RS.WorldVillages.seedGatherNodes) RS.WorldVillages.seedGatherNodes(world, add, spotOk);

    // Curated waterway fishing hotspots along treasure islands, coastal coves & river bends
    const wwFish = (RS.WorldWaterways && RS.WorldWaterways.FISHING_HOTSPOTS) || [];
    for (let i = 0; i < wwFish.length; i++) {
      const fh = wwFish[i];
      if (!world.isBlocked(fh.x, fh.y, 16)) {
        add('fish', fh.x, fh.y);
      }
    }

    return list;
  }


  function drawLockerArt(ctx, con, time) {
    const w = 34, h = 40;
    const open = con.state !== 'closed';
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.46)';
    U.roundRect(ctx, -w / 2 + 5, -h / 2 + 7, w, h, 7);
    ctx.fill();

    if (open) {
      // door swung open to the left
      ctx.save();
      ctx.translate(-w / 2 - 9, 0);
      ctx.rotate(-0.14);
      U.roundRect(ctx, -5, -h / 2 + 1, 10, h - 2, 3);
      const dg = ctx.createLinearGradient(-5, 0, 5, 0);
      dg.addColorStop(0, '#5c5870');
      dg.addColorStop(1, '#252238');
      ctx.fillStyle = dg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(6,4,10,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    U.roundRect(ctx, -w / 2, -h / 2, w, h, 6);
    if (open) {
      const ig = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      ig.addColorStop(0, '#0c0a1b');
      ig.addColorStop(1, '#241b3a');
      ctx.fillStyle = ig;
    } else {
      const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      g.addColorStop(0, '#6f6780');
      g.addColorStop(0.5, '#413b52');
      g.addColorStop(1, '#211d30');
      ctx.fillStyle = g;
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(6,4,10,0.94)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    if (!open) {
      // arched capstone
      ctx.fillStyle = '#2c2740';
      ctx.beginPath();
      ctx.arc(0, -h / 2 + 6, w / 2 - 2, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(232,188,110,0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // door seam + ring handle
      ctx.strokeStyle = 'rgba(8,6,12,0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -h / 2 + 12);
      ctx.lineTo(0, h / 2 - 5);
      ctx.stroke();
      ctx.strokeStyle = '#e8c07a';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(4.8, -1, 3.4, 0, TAU); ctx.stroke();
      // engraved rune band
      ctx.strokeStyle = 'rgba(190,160,255,0.7)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 3; i++) {
        const yy = -h / 2 + 16 + i * 4.4;
        ctx.beginPath(); ctx.moveTo(-w / 2 + 5, yy); ctx.lineTo(-3, yy); ctx.stroke();
      }
      // brass band + keyhole plate
      ctx.fillStyle = '#b08a4c';
      ctx.fillRect(-w / 2 + 1.6, h / 2 - 8, w - 3.2, 3.2);
      ctx.fillStyle = '#1c1628';
      U.roundRect(ctx, -w / 2 + 5, 9, 9, 8, 1.6);
      ctx.fill();
      const p = 0.5 + 0.5 * Math.sin(time * 3.6 + (con.seed % 40));
      ctx.fillStyle = 'rgba(170,215,255,' + (0.55 + 0.45 * p).toFixed(3) + ')';
      ctx.fillRect(-w / 2 + 7, 11.5, 5, 1.6);
      ctx.fillRect(-w / 2 + 7, 14, 3, 1.2);
      // highlight
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      U.roundRect(ctx, -w / 2 + 3, -h / 2 + 9, w - 6, 3, 1.5);
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(160,140,200,0.24)';
      ctx.lineWidth = 1.2;
      U.roundRect(ctx, -w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 3);
      ctx.stroke();
      if (con.items && con.items.length) {
        const p = 0.5 + 0.5 * Math.sin(time * 4 + (con.seed % 50));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(190,150,255,' + (0.18 + 0.24 * p).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(2, 1, 10 + p * 2, 0, TAU); ctx.fill();
        ctx.restore();
        ctx.fillStyle = 'rgba(225,205,255,' + (0.55 + 0.4 * p).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(2, 1, 2.4, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawWreckArt(ctx, con, time) {
    const w = 58, h = 44;
    const open = con.state !== 'closed';
    const cx = 4, cy = 0;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.46)';
    ctx.beginPath(); ctx.ellipse(cx + 4, 13, 28, 17, 0, 0, TAU); ctx.fill();

    // stone plinth
    const pg = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    pg.addColorStop(0, '#5a5262');
    pg.addColorStop(0.5, '#38333f');
    pg.addColorStop(1, '#1c1826');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 8, -h / 2 + 15);
    ctx.lineTo(w / 2 - 8, -h / 2 + 15);
    ctx.lineTo(w / 2 - 4, h / 2 - 8);
    ctx.lineTo(-w / 2 + 4, h / 2 - 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(6,4,10,0.9)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // cracked stone seams
    ctx.strokeStyle = 'rgba(16,12,24,0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-13, -h / 2 + 18); ctx.lineTo(-9, 2); ctx.lineTo(-12, 12);
    ctx.moveTo(15, -h / 2 + 18); ctx.lineTo(11, 4); ctx.lineTo(14, 13);
    ctx.stroke();
    // step
    ctx.fillStyle = '#252031';
    U.roundRect(ctx, -w / 2 + 1, h / 2 - 8, w - 2, 7, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(6,4,10,0.9)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // rune band
    ctx.strokeStyle = open ? 'rgba(150,130,200,0.35)' : 'rgba(200,170,255,0.78)';
    ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.moveTo(-w / 2 + 10, -h / 2 + 20); ctx.lineTo(w / 2 - 10, -h / 2 + 20); ctx.stroke();

    // crystal cluster
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.8 + (con.seed % 70));
    const shards = [
      { x: cx - 15, y: -2, w: 11, h: 27, rot: -0.3, c1: '#9a7bff', c2: '#4c2d9e' },
      { x: cx + 14, y: -1, w: 10, h: 24, rot: 0.32, c1: '#6fc9ff', c2: '#2a5fa8' },
      { x: cx, y: -6, w: 14, h: 35, rot: 0.02, c1: open ? '#6f5fa0' : '#c7a8ff', c2: '#5a3bb0' },
      { x: cx - 4, y: 5, w: 8, h: 16, rot: -0.62, c1: '#b79fff', c2: '#5236a0' },
    ];
    if (!open) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rg = ctx.createRadialGradient(cx, cy - 4, 3, cx, cy - 4, 38);
      rg.addColorStop(0, 'rgba(170,135,255,' + (0.28 + 0.24 * pulse).toFixed(3) + ')');
      rg.addColorStop(1, 'rgba(110,190,255,0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(cx, cy - 4, 38, 0, TAU); ctx.fill();
      ctx.restore();
    }
    for (let i = 0; i < shards.length; i++) {
      const sh = shards[i];
      ctx.save();
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.rot);
      const sg = ctx.createLinearGradient(-sh.w / 2, -sh.h / 2, sh.w / 2, sh.h / 2);
      sg.addColorStop(0, sh.c1);
      sg.addColorStop(1, sh.c2);
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(0, -sh.h);
      ctx.lineTo(sh.w * 0.58, -sh.h * 0.18);
      ctx.lineTo(sh.w * 0.36, sh.h * 0.45);
      ctx.lineTo(-sh.w * 0.36, sh.h * 0.45);
      ctx.lineTo(-sh.w * 0.58, -sh.h * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,10,46,0.85)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,250,255,' + (open ? 0.16 : 0.32 + 0.4 * pulse).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(0, -sh.h * 0.9);
      ctx.lineTo(sh.w * 0.26, -sh.h * 0.2);
      ctx.lineTo(-sh.w * 0.08, sh.h * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    if (open) {
      ctx.fillStyle = 'rgba(10,8,18,0.45)';
      ctx.beginPath(); ctx.ellipse(cx, -1, 9, 6, 0, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(235,220,255,' + (0.4 + 0.5 * pulse).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(cx, -9, 1.8 + pulse * 1.3, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawDropArt(ctx, con, time) {
    const p = 0.5 + 0.5 * Math.sin(time * 4 + (con.seed % 30));
    ctx.save();
    // ground glow
    const rg = ctx.createRadialGradient(0, 0, 2, 0, 0, 36);
    rg.addColorStop(0, 'rgba(165,140,255,' + (0.2 + 0.14 * p).toFixed(3) + ')');
    rg.addColorStop(0.6, 'rgba(255,150,70,' + (0.1 + 0.07 * p).toFixed(3) + ')');
    rg.addColorStop(1, 'rgba(165,140,255,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(0, 0, 36, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(190,165,255,' + (0.35 + 0.35 * p).toFixed(3) + ')';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.arc(0, 0, 19 + p * 2, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);

    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.44)';
    ctx.beginPath(); ctx.ellipse(2, 5, 15, 10, 0.2, 0, TAU); ctx.fill();

    // bone pile: rib arcs, skull, torn cloth
    ctx.save();
    ctx.rotate(-0.14);
    ctx.strokeStyle = '#d5c8ab';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(-3, -3, 8, 0.2, 2.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(-1, 1, 9.4, 0.1, 2.8); ctx.stroke();
    ctx.strokeStyle = '#9c8f72';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-11, 4); ctx.lineTo(11, 7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-9, -6); ctx.lineTo(10, -4); ctx.stroke();
    // torn crimson-violet banner scrap
    ctx.fillStyle = '#4a2c6b';
    ctx.beginPath();
    ctx.moveTo(-13, -1); ctx.lineTo(-4, 2); ctx.lineTo(-8, 8); ctx.lineTo(-15, 5);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(12,6,20,0.8)';
    ctx.lineWidth = 1.4; ctx.stroke();
    // skull
    ctx.fillStyle = '#e8dcc0';
    ctx.beginPath(); ctx.arc(5, -3, 6.2, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(30,24,14,0.8)';
    ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#17110c';
    ctx.beginPath(); ctx.ellipse(6.4, -4.4, 1.6, 1.9, 0.3, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6.4, -0.8, 1.6, 1.9, -0.3, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,170,90,' + (0.6 + 0.4 * p).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(6.7, -4.2, 0.9, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(6.7, -1.0, 0.9, 0, TAU); ctx.fill();
    ctx.restore();

    // loose bone shards
    ctx.fillStyle = '#bfb295';
    ctx.beginPath(); ctx.arc(-11, 9, 2.4, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(11, -8, 2, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawOreNodeArt(ctx, node, time) {
    const depleted = node.state !== 'ready';
    const t = time + (node.seed % 10);
    ctx.save();
    // ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.46)';
    ctx.beginPath(); ctx.ellipse(4, 10, 32, 20, 0, 0, TAU); ctx.fill();

    if (!depleted) {
      const p = 0.5 + 0.5 * Math.sin(t * 2.6);
      const g = ctx.createRadialGradient(0, -1, 4, 0, 0, 48);
      g.addColorStop(0, 'rgba(160,130,255,' + (0.22 + 0.18 * p).toFixed(3) + ')');
      g.addColorStop(0.55, 'rgba(110,190,255,' + (0.1 + 0.08 * p).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(140,100,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, 48, 0, TAU); ctx.fill();
    }

    // rock cluster
    const rocks = [
      { x: -14, y: 7, w: 30, h: 23, r: 9, rot: -0.22, a: '#4a4458', b: '#1c1828' },
      { x: 13, y: 8, w: 28, h: 22, r: 8, rot: 0.28, a: '#403c50', b: '#191525' },
      { x: 0, y: -2, w: 35, h: 30, r: 11, rot: 0.04, a: '#5c5570', b: '#231e34' },
    ];
    for (let i = 0; i < rocks.length; i++) {
      const rk = rocks[i];
      ctx.save();
      ctx.translate(rk.x, rk.y);
      ctx.rotate(rk.rot);
      const rg = ctx.createLinearGradient(-rk.w / 2, -rk.h / 2, rk.w / 2, rk.h / 2);
      rg.addColorStop(0, depleted ? '#3a3748' : rk.a);
      rg.addColorStop(1, depleted ? '#16131e' : rk.b);
      ctx.fillStyle = rg;
      U.roundRect(ctx, -rk.w / 2, -rk.h / 2, rk.w, rk.h, rk.r);
      ctx.fill();
      ctx.strokeStyle = 'rgba(6,4,10,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    // top facet highlight
    ctx.fillStyle = 'rgba(205,190,245,' + (depleted ? 0.05 : 0.14) + ')';
    ctx.beginPath();
    ctx.moveTo(-13, -13); ctx.lineTo(4, -18); ctx.lineTo(13, -10); ctx.lineTo(-4, -7);
    ctx.closePath(); ctx.fill();

    // cracks
    ctx.strokeStyle = 'rgba(8,6,12,0.55)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-19, 4); ctx.lineTo(-8, 8); ctx.lineTo(-2, 3);
    ctx.moveTo(9, -2); ctx.lineTo(16, 4); ctx.lineTo(23, 3);
    ctx.stroke();

    if (!depleted) {
      const pulse = 0.72 + 0.28 * Math.sin(t * 3.4);
      const shards = [
        { x: -9, y: 4, w: 9, h: 16, rot: -0.35, c1: '#d9bfff', c2: '#6b46c8' },
        { x: 3, y: -1, w: 8, h: 14, rot: 0.2, c1: '#b7e6ff', c2: '#3d6fc0' },
        { x: 11, y: 6, w: 7, h: 12, rot: 0.55, c1: '#e3c8ff', c2: '#7a4fd6' },
        { x: -17, y: 9, w: 6, h: 10, rot: -0.7, c1: '#b2a6ff', c2: '#5340a8' },
      ];
      for (let i = 0; i < shards.length; i++) {
        const s = shards[i];
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        const sg = ctx.createLinearGradient(0, -s.h, 0, s.h * 0.5);
        sg.addColorStop(0, s.c1);
        sg.addColorStop(1, s.c2);
        ctx.fillStyle = sg;
        ctx.globalAlpha = pulse;
        ctx.beginPath();
        ctx.moveTo(0, -s.h);
        ctx.lineTo(s.w * 0.6, -s.h * 0.25);
        ctx.lineTo(s.w * 0.45, s.h * 0.5);
        ctx.lineTo(-s.w * 0.45, s.h * 0.5);
        ctx.lineTo(-s.w * 0.6, -s.h * 0.25);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(26,12,56,0.85)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,250,240,' + (0.45 + 0.4 * pulse).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(0, -s.h * 0.92);
        ctx.lineTo(s.w * 0.28, -s.h * 0.2);
        ctx.lineTo(-s.w * 0.1, s.h * 0.1);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      const sp = 0.5 + 0.5 * Math.sin(t * 4.2);
      ctx.fillStyle = 'rgba(240,232,255,' + (0.35 + 0.55 * sp).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(-4, -10, 1.7 + sp * 1.3, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(8,6,12,0.6)';
      ctx.beginPath(); ctx.ellipse(-9, 5, 6, 4.5, -0.4, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(5, 3, 5.5, 4, 0.3, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(13, 8, 4, 3, 0.5, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawScrapNodeArt(ctx, node, time) {
    const depleted = node.state !== 'ready';
    const t = time + (node.seed % 10);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.46)';
    ctx.beginPath(); ctx.ellipse(4, 9, 30, 18, 0, 0, TAU); ctx.fill();

    if (!depleted) {
      const p = 0.5 + 0.5 * Math.sin(t * 3.1);
      const g = ctx.createRadialGradient(0, 0, 3, 0, 0, 42);
      g.addColorStop(0, 'rgba(150,180,255,' + (0.12 + 0.13 * p).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(110,120,240,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, 42, 0, TAU); ctx.fill();
    }

    function block(x, y, w, h, rot, top) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      U.roundRect(ctx, -w / 2, -h / 2, w, h, 4);
      const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      if (depleted) {
        g.addColorStop(0, '#3d3a4a'); g.addColorStop(1, '#16131f');
      } else if (top) {
        g.addColorStop(0, '#7c7488'); g.addColorStop(0.5, '#524a60'); g.addColorStop(1, '#211c30');
      } else {
        g.addColorStop(0, '#585069'); g.addColorStop(0.5, '#393345'); g.addColorStop(1, '#1c1828');
      }
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(6,4,10,0.92)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // etched rune scratch
      ctx.strokeStyle = 'rgba(190,165,255,' + (depleted ? 0.16 : 0.5) + ')';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(-w * 0.2, -h * 0.16); ctx.lineTo(0, 0); ctx.lineTo(w * 0.2, -h * 0.12); ctx.stroke();
      ctx.fillStyle = 'rgba(8,6,12,0.7)';
      ctx.beginPath(); ctx.arc(-w * 0.34, -h * 0.24, 1.3, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(w * 0.34, -h * 0.24, 1.3, 0, TAU); ctx.fill();
      ctx.restore();
    }

    block(-11, 7, 28, 15, -0.35, false);
    block(12, 8, 24, 14, 0.4, false);
    block(0, 2, 32, 17, 0.08, true);

    if (!depleted) {
      // cracked idol head
      ctx.save();
      ctx.translate(5, -5);
      ctx.rotate(-0.4);
      U.roundRect(ctx, -9, -7, 18, 14, 6);
      const ig = ctx.createLinearGradient(0, -7, 0, 7);
      ig.addColorStop(0, '#8b7f9a');
      ig.addColorStop(0.6, '#57506b');
      ig.addColorStop(1, '#2b263c');
      ctx.fillStyle = ig;
      ctx.fill();
      ctx.strokeStyle = 'rgba(6,4,10,0.9)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#120e1c';
      ctx.beginPath(); ctx.arc(-2.5, -1.5, 2.2, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(3.5, -1.5, 2.2, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(170,215,255,0.75)';
      ctx.beginPath(); ctx.arc(-2.5, -1.5, 1.0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(3.5, -1.5, 1.0, 0, TAU); ctx.fill();
      ctx.restore();
      // silver filament coil
      ctx.save();
      ctx.translate(-12, -3);
      ctx.rotate(0.5);
      ctx.strokeStyle = '#a9a2c4';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, 6, -0.9, 2.6); ctx.stroke();
      ctx.strokeStyle = 'rgba(180,200,255,0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(0, 0, 3.2, 0.2, 1.9); ctx.stroke();
      ctx.restore();
      // glint
      const sp = 0.5 + 0.5 * Math.sin(t * 3.8);
      ctx.fillStyle = 'rgba(200,225,255,' + (0.35 + 0.55 * sp).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(9, -8, 1.5 + sp * 1.1, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(10,8,16,0.45)';
      ctx.beginPath(); ctx.ellipse(-4, 1, 13, 6, 0.1, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawNodeArt(ctx, node, time) {
    switch (node.type) {
      case 'ore': return osrsOreArt(ctx, node, time);
      case 'scrap': return osrsScrapArt(ctx, node, time);
      case 'wood': return drawWoodNodeArt(ctx, node, time);
      case 'herb': return drawHerbNodeArt(ctx, node, time);
      case 'fish': return drawFishNodeArt(ctx, node, time);
      default: return osrsScrapArt(ctx, node, time);
    }
  }

  function drawContainerArt(ctx, con, time) {
    switch (con.type) {
      case 'crate': return drawChestArt(ctx, con, time, CHEST_SCALE, 'gold');
      case 'locker': return drawChestArt(ctx, con, time, CHEST_SCALE, 'steel');
      case 'wreck': return drawShrineArt(ctx, con, time);
      case 'drop': return osrsDropArt(ctx, con, time);
      case 'barrel': return drawBarrelArt(ctx, con, time);
      case 'cratebox': return drawCrateArt(ctx, con, time);
      case 'keycache': return drawKeyCacheArt(ctx, con, time);
      case 'journal': return drawJournalArt(ctx, con, time);
      case 'dungeon': if (RS.Dungeons) RS.Dungeons.drawEntranceArt(ctx, con, time); return;
      case 'exit': if (RS.Dungeons) RS.Dungeons.drawExitArt(ctx, con, time); return;
      case 'stairs_down':
      case 'stairs_up': if (RS.Dungeons && RS.Dungeons.drawStairsArt) RS.Dungeons.drawStairsArt(ctx, con, time); return;
      case 'hidden_exit': if (RS.Dungeons && RS.Dungeons.drawHiddenExitArt) RS.Dungeons.drawHiddenExitArt(ctx, con, time); return;
    }
  }

  // Soft elliptical ground shadow drawn with a smashable prop or key stash so
  // it vanishes along with the entity (no ghost shadow baked into the ground).
  function drawBreakableShadow(ctx, rx, ry, alpha) {
    ctx.save();
    ctx.translate(2, 4);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(8,5,2,' + alpha.toFixed(3) + ')');
    g.addColorStop(0.52, 'rgba(8,5,2,' + (alpha * 0.72).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(8,5,2,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Art-pack stone brazier tinted oak-brown and rebuilt as a wooden barrel with
  // a lid, stave lines, iron hoops and a tap. (No barrel art in the pack.)
  function drawBarrelArt(ctx, con, time) {
    const key = 'props/brazier';
    const ok = RS.Assets && RS.Assets.hasImage && RS.Assets.hasImage(key);
    if (!ok) { osrsChestArt(ctx, con, time); return; }
    drawBreakableShadow(ctx, 26, 12, 0.3);
    const scale = 0.30;
    RS.Assets.drawShadedAsset(ctx, key, '#a5682f', 0.86, 0, 0, scale, { alpha: 1 });
    // The brazier bowl becomes the barrel body; overlay the lid and hoops.
    ctx.save();
    ctx.lineJoin = 'round';
    // Lid dome hiding the flame.
    ctx.fillStyle = '#3c2510';
    ctx.strokeStyle = '#140c05';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, -85, 11.5, 11.5, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // Flat rim ellipse.
    ctx.fillStyle = '#553619';
    ctx.beginPath();
    ctx.ellipse(0, -76.5, 16.2, 4.6, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#140c05';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(225,185,130,0.65)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(0, -76.5, 13.5, 3.1, 0, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();

    // Stave grain down the barrel belly.
    ctx.strokeStyle = 'rgba(40,22,8,0.62)';
    ctx.lineWidth = 1.1;
    for (let k = -2; k <= 2; k++) {
      const bx = k * 5.6;
      ctx.beginPath();
      ctx.moveTo(bx * 0.92, -75);
      ctx.quadraticCurveTo(bx * 1.1, -66, bx * 0.92, -56.5);
      ctx.stroke();
    }
    // Iron hoops wrapping the front of the barrel.
    function hoop(cy, rx, ry) {
      ctx.strokeStyle = '#2a1d10';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI);
      ctx.stroke();
      ctx.strokeStyle = '#b6a17c';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI);
      ctx.stroke();
      ctx.fillStyle = '#171008';
      ctx.beginPath();
      ctx.arc(-rx, cy, 1.6, 0, TAU); ctx.fill();
      ctx.beginPath();
      ctx.arc(rx, cy, 1.6, 0, TAU); ctx.fill();
    }
    hoop(-72.5, 15.6, 3.6);
    hoop(-60.5, 16.0, 3.4);
    // Wooden tap / bung on the barrel front.
    ctx.fillStyle = '#2c1c0c';
    ctx.beginPath(); ctx.ellipse(0, -65.5, 4.4, 4.4, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#0f0a04';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = '#e8c878';
    ctx.beginPath(); ctx.arc(0, -65.5, 1.6, 0, TAU); ctx.fill();
    // Tiny highlight glint so barrels pop from the ground.
    const p = 0.5 + 0.5 * Math.sin(time * 2.1 + (con.seed % 40) * 0.2);
    ctx.fillStyle = 'rgba(255,235,190,' + (0.25 + 0.35 * p).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(-9, -69, 1.1 + p * 0.9, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // Art-pack treasure chest tinted to weathered crate wood, with plank seams,
  // cross-bracing and iron corner straps. (No crate art in the pack.)
  function drawCrateArt(ctx, con, time) {
    const key = 'props/treasure-chest-open';
    const ok = RS.Assets && RS.Assets.hasImage && RS.Assets.hasImage(key);
    if (!ok) { osrsChestArt(ctx, con, time); return; }
    drawBreakableShadow(ctx, 30, 12, 0.3);
    const scale = 0.30;
    RS.Assets.drawShadedAsset(ctx, key, '#b07a3c', 0.84, 0, 0, scale, { alpha: 1 });
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Plank seams across the front and lid.
    ctx.strokeStyle = 'rgba(35,20,8,0.6)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-26, -49); ctx.lineTo(27, -52);
    ctx.moveTo(-27, -24); ctx.lineTo(27, -25);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-16, -80); ctx.lineTo(-12, -49);
    ctx.moveTo(4, -88); ctx.lineTo(6, -53);
    ctx.stroke();
    // Front cross-brace (X-shaped slats).
    ctx.strokeStyle = '#6b4520';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-22, -49); ctx.lineTo(22, -25);
    ctx.moveTo(22, -49); ctx.lineTo(-22, -25);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(20,10,4,0.72)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-22, -48); ctx.lineTo(22, -24);
    ctx.moveTo(22, -48); ctx.lineTo(-22, -24);
    ctx.stroke();
    // Iron corner straps with rivets.
    function strap(x) {
      ctx.fillStyle = '#4a4034';
      ctx.strokeStyle = '#0d0905';
      ctx.lineWidth = 1.2;
      U.roundRect(ctx, x - 3.2, -58, 6.4, 33, 1.6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d8c08a';
      ctx.beginPath(); ctx.arc(x, -52, 1.3, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(x, -32, 1.3, 0, TAU); ctx.fill();
    }
    strap(-22);
    strap(22);
    // Lid board highlight.
    ctx.strokeStyle = 'rgba(235,205,150,0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-20, -80); ctx.lineTo(8, -86);
    ctx.stroke();
    ctx.restore();
  }

  // Hidden key stash: a gold-tinted chest with a floating iron key emblem and a
  // pulsing amber halo so it reads as a secret to open. (No key art in the pack.)
  function drawKeyCacheArt(ctx, con, time) {
    const key = 'props/treasure-chest-open';
    const ok = RS.Assets && RS.Assets.hasImage && RS.Assets.hasImage(key);
    if (!ok) { osrsChestArt(ctx, con, time); return; }
    drawBreakableShadow(ctx, 18, 8, 0.26);
    const scale = 0.24;
    const open = con.state !== 'closed';
    const empty = con.state === 'empty';
    const p = 0.5 + 0.5 * Math.sin(time * 2.8 + (con.seed % 60) * 0.17);
    // Pulsing golden halo behind the stash.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(0, -30, 2, 0, -30, 42 + 8 * p);
    halo.addColorStop(0, 'rgba(255,214,110,' + (open ? 0.18 : (0.34 + 0.16 * p)).toFixed(3) + ')');
    halo.addColorStop(0.55, 'rgba(255,170,60,' + (open ? 0.07 : 0.13).toFixed(3) + ')');
    halo.addColorStop(1, 'rgba(255,150,40,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.ellipse(0, -30, 42 + 8 * p, 30 + 5 * p, 0, 0, TAU); ctx.fill();
    ctx.restore();
    RS.Assets.drawShadedAsset(ctx, key, '#e0b64a', 0.6, 0, 0, scale, { alpha: empty ? 0.55 : 1 });
    if (!open) {
      // Floating iron key emblem above the stash.
      const bob = Math.sin(time * 2.2 + (con.seed % 30) * 0.21) * 2.4;
      ctx.save();
      ctx.translate(0, -56 + bob);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      // Glow behind the key.
      ctx.globalCompositeOperation = 'lighter';
      const kg = ctx.createRadialGradient(0, 0, 1, 0, 0, 20);
      kg.addColorStop(0, 'rgba(255,230,130,' + (0.4 + 0.25 * p).toFixed(3) + ')');
      kg.addColorStop(1, 'rgba(255,190,60,0)');
      ctx.fillStyle = kg;
      ctx.beginPath(); ctx.arc(0, 0, 20, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      // Bow ring + shaft + teeth.
      ctx.strokeStyle = '#3a2a0c';
      ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.arc(-4, -1, 4.4, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(-4, -1, 4.4, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#3a2a0c';
      ctx.lineWidth = 4.4;
      ctx.beginPath(); ctx.moveTo(-0.5, 2.2); ctx.lineTo(9.6, 8.4); ctx.stroke();
      ctx.strokeStyle = '#ffe08a';
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(-0.5, 2.2); ctx.lineTo(9.6, 8.4); ctx.stroke();
      ctx.strokeStyle = '#3a2a0c';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(4.2, 5.2); ctx.lineTo(6.6, 2.4); ctx.moveTo(7.4, 7.3); ctx.lineTo(9.8, 4.5); ctx.stroke();
      ctx.restore();
      // Twinkling glint.
      glintStar(ctx, 9, -48 + bob * 0.4, 3.2 + 2.6 * p, 0.35 + 0.65 * p);
    } else if (!empty) {
      // Warm glint escaping the opened stash.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,224,140,' + (0.25 + 0.15 * p).toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(0, -26, 26, 14, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  // Art-pack treasure chest: used for reliquary chests and vault coffers.
  function drawChestArt(ctx, con, time, scale, lockTint) {
    const key = 'props/treasure-chest-open';
    const ok = RS.Assets && RS.Assets.hasImage && RS.Assets.hasImage(key);
    if (!ok) {
      if (con.type === 'locker') osrsCofferArt(ctx, con, time);
      else osrsChestArt(ctx, con, time);
      return;
    }
    const open = con.state !== 'closed';
    const empty = con.state === 'empty';
    const u = scale / 0.48;
    RS.Assets.drawAsset(ctx, key, 0, 0, scale, { alpha: empty ? 0.52 : 1 });

    if (!open) {
      const locked = !!con.locked;
      if (locked) {
        // Locked chest / vault: pulsing amber ward halo, chain across the lid
        // and a heavy brass padlock. The halo flares when a key-less attempt
        // is made, so the player instantly reads "this needs a key".
        const p = 0.5 + 0.5 * Math.sin(time * 3.2 + (con.seed % 60));
        const deny = con.lockedDenyT > 0 ? con.lockedDenyT : 0;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const haloR = 46 * u + 8 * u * p + deny * 16 * u;
        const hg = ctx.createRadialGradient(0, -34 * u, 2, 0, -34 * u, haloR);
        hg.addColorStop(0, 'rgba(255,200,92,' + (0.28 + 0.18 * p + deny * 0.4).toFixed(3) + ')');
        hg.addColorStop(0.55, 'rgba(255,150,60,' + (0.11 + 0.07 * p).toFixed(3) + ')');
        hg.addColorStop(1, 'rgba(255,140,40,0)');
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.ellipse(0, -34 * u, haloR, haloR * 0.82, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        // Chain sagging across the lid.
        ctx.save();
        ctx.strokeStyle = '#241908';
        ctx.lineWidth = 2.4 * u;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-20 * u, -40 * u);
        ctx.quadraticCurveTo(0, -31 * u, 20 * u, -40 * u);
        ctx.stroke();
        ctx.strokeStyle = deny > 0 ? '#ff8a4a' : '#ffd166';
        ctx.lineWidth = 1.3 * u;
        ctx.beginPath();
        ctx.moveTo(-20 * u, -40 * u);
        ctx.quadraticCurveTo(0, -31 * u, 20 * u, -40 * u);
        ctx.stroke();
        ctx.restore();
      }
      // Brass padlock on the chest front: closed chests are unlooted.
      const py = -26 * u;
      const ls = locked ? 1.28 : 1;
      const deny = con.lockedDenyT > 0 ? con.lockedDenyT : 0;
      ctx.save();
      ctx.translate(0, py);
      ctx.scale(ls, ls);
      ctx.translate(0, -py);
      ctx.lineJoin = 'round';
      ctx.fillStyle = locked ? (deny > 0.5 ? '#ff9a5c' : '#f2c258') : '#d9b45a';
      ctx.strokeStyle = '#1b130b';
      ctx.lineWidth = 1.5;
      U.roundRect(ctx, -7 * u, py - 2 * u, 14 * u, 12 * u, 2.4 * u);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#1b130b';
      ctx.lineWidth = 1.4 * u;
      ctx.beginPath();
      ctx.arc(0, py - 2 * u, 5 * u, Math.PI, 0);
      ctx.stroke();
      ctx.strokeStyle = locked ? '#ffe08a' : '#f0cf7a';
      ctx.lineWidth = 2.2 * u;
      ctx.beginPath();
      ctx.arc(0, py - 2 * u, 4.2 * u, Math.PI, 0);
      ctx.stroke();
      if (locked) {
        // Keyhole ring + slot on the locked padlock.
        ctx.fillStyle = '#2b1e0c';
        ctx.beginPath();
        ctx.arc(0, py + 3.2 * u, 2.1 * u, 0, TAU);
        ctx.fill();
        ctx.fillRect(-0.8 * u, py + 4.6 * u, 1.6 * u, 2.8 * u);
      } else {
        ctx.fillStyle = '#2b1e0c';
        ctx.beginPath();
        ctx.arc(0, py + 4 * u, 1.8 * u, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    } else if (!empty) {
      // Warm glow pouring out of the open chest mouth.
      const p = 0.5 + 0.5 * Math.sin(time * 4 + (con.seed % 50));
      const gy = -52 * u;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(0, gy, 2, 0, gy, 40 * u);
      g.addColorStop(0, 'rgba(255,226,150,' + (0.34 + 0.18 * p).toFixed(3) + ')');
      g.addColorStop(0.5, 'rgba(255,200,90,' + (0.12 + 0.08 * p).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,180,60,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, gy, 40 * u, 22 * u, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      // Clasp accent on the chest front.
      ctx.save();
      ctx.fillStyle = lockTint === 'steel' ? '#b7c0c8' : '#e0b85a';
      ctx.strokeStyle = '#1b130b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, -22 * u, 3.2 * u, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Parse "#rrggbb" to "r,g,b" for rgba gradient strings.
  function hexRgb(hex) {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return r + ',' + g + ',' + b;
  }

  // Art-pack stone brazier repurposed as a crystal shrine. Its aura takes the
  // colour of the boon it grants (Swift Step, Crystal Wrath, Mana Attunement
  // or Crystal Ward) so each shrine reads as its buff at a glance.
  function drawShrineArt(ctx, con, time) {
    const key = 'props/brazier';
    const ok = RS.Assets && RS.Assets.hasImage && RS.Assets.hasImage(key);
    if (!ok) { osrsShrineArt(ctx, con, time); return; }
    const open = con.state !== 'closed';
    const empty = con.state === 'empty';
    const scale = 0.44;
    RS.Assets.drawAsset(ctx, key, 0, 0, scale, { alpha: empty ? 0.55 : 1 });
    const p = 0.5 + 0.5 * Math.sin(time * 2.8 + (con.seed % 70));
    const gy = -86 * (scale / 0.5);
    const bdef = shrineBuffFor(con);
    const rgb = hexRgb(bdef.color || '#7fd4ff');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(0, gy, 2, 0, gy, (36 + 7 * p) * (scale / 0.5));
    g.addColorStop(0, 'rgba(' + rgb + ',' + ((open ? 0.34 : 0.24) + 0.2 * p).toFixed(3) + ')');
    g.addColorStop(0.5, 'rgba(' + rgb + ',' + ((open ? 0.14 : 0.1) + 0.1 * p).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, gy, (36 + 7 * p) * (scale / 0.5), (24 + 4 * p) * (scale / 0.5), 0, 0, TAU);
    ctx.fill();
    if (!empty) {
      // Crystal sparks drifting up from the bowl.
      for (let i = 0; i < 4; i++) {
        const tt = (time * 0.5 + i * 0.27) % 1;
        const mx = Math.sin(i * 1.7 + time * 1.3) * 10 * (scale / 0.5);
        const my = gy - 8 * (scale / 0.5) - tt * 46 * (scale / 0.5);
        ctx.fillStyle = 'rgba(' + rgb + ',' + ((1 - tt) * 0.8).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(mx, my, 1.2 + (1 - tt) * 1.4, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Art-pack journal: a tattered note resting on a mossy boulder, painted as a
  // small open ledger with a wax seal and an amber glow while unread. (No
  // journal/scroll prop exists in the art pack, so the stone base is tinted
  // pack art and the book is drawn on top, following the barrel/crate pattern.)
  function drawJournalArt(ctx, con, time) {
    const read = con.read || con.state !== 'closed';
    const seed = con.seed % 89;
    const p = 0.5 + 0.5 * Math.sin(time * 2.4 + seed * 0.17);
    const key = 'props/rocks-mossy-boulders';
    const hasBase = RS.Assets && RS.Assets.hasImage && RS.Assets.hasImage(key);
    drawBreakableShadow(ctx, 24, 10, 0.28);
    // Warm ochre tint on the pack boulder so it reads as a stone lectern.
    if (hasBase) RS.Assets.drawShadedAsset(ctx, key, '#c9a878', 0.5, 0, 0, 0.17, { alpha: 0.95 });

    // Amber halo: bright while unread, faint once the note has been read.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const hy = -42;
    const hr = 30 + 6 * p;
    const hg = ctx.createRadialGradient(0, hy, 1, 0, hy, hr);
    hg.addColorStop(0, read ? 'rgba(255,222,150,0.18)' : 'rgba(255,214,110,' + (0.36 + 0.22 * p).toFixed(3) + ')');
    hg.addColorStop(0.55, read ? 'rgba(255,190,90,0.06)' : 'rgba(255,180,60,0.14)');
    hg.addColorStop(1, 'rgba(255,160,40,0)');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.ellipse(0, hy, hr, hr * 0.72, 0, 0, TAU); ctx.fill();
    ctx.restore();

    // The journal itself: a small open ledger with a curling page.
    ctx.save();
    ctx.translate(0, -44);
    ctx.rotate(-0.06 + Math.sin(time * 1.1 + seed * 0.1) * 0.015);
    // Back cover.
    ctx.fillStyle = '#5a3d21';
    ctx.strokeStyle = '#24160a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-13, 5); ctx.lineTo(-11, -9); ctx.lineTo(11, -9); ctx.lineTo(13, 5);
    ctx.lineTo(9, 8); ctx.lineTo(-9, 8); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Pages: two facing leaves.
    ctx.fillStyle = read ? '#d9c9a5' : '#f4e7c6';
    ctx.strokeStyle = '#7a5b2f';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-11, -7.5); ctx.lineTo(-1, -8.4); ctx.lineTo(-1, 5.4); ctx.lineTo(-11, 4.5); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(1, -8.4); ctx.lineTo(11, -7.5); ctx.lineTo(11, 4.5); ctx.lineTo(1, 5.4); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Spine crease.
    ctx.strokeStyle = '#8f7248';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, -8.4); ctx.lineTo(0, 5.4); ctx.stroke();
    // Hand-written script lines (3 per page).
    ctx.strokeStyle = read ? 'rgba(70,48,24,0.5)' : 'rgba(56,36,16,0.8)';
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const ly = -5.2 + k * 3.2;
      ctx.beginPath(); ctx.moveTo(-9.2, ly); ctx.lineTo(-2.4, ly - 0.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(2.4, ly - 0.5); ctx.lineTo(9.2, ly); ctx.stroke();
    }
    // Wax seal on the right page.
    ctx.fillStyle = '#b5372e';
    ctx.beginPath(); ctx.arc(7.2, 2.2, 2.2, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#5f1a14';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(7.2, 2.2, 2.2, 0, TAU); ctx.stroke();
    ctx.restore();

    // Floating glints over an unread note.
    if (!read) {
      const bob = Math.sin(time * 2.2 + seed * 0.21) * 2;
      glintStar(ctx, 10, -48 + bob * 0.4, 2.6 + 2.2 * p, 0.4 + 0.6 * p);
    } else {
      // Faint warm mote drifting up once read.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const tt = (time * 0.5) % 1;
      ctx.fillStyle = 'rgba(255,220,150,' + ((1 - tt) * 0.5).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(Math.sin(time * 1.4 + seed) * 6, -46 - tt * 28, 1.2 + (1 - tt), 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  // ------------------------------------------------------------ inventory
  function RaidInventory(opts) {
    opts = opts || {};
    this.slots = PACK_SLOTS;
    this.maxWeight = PACK_WEIGHT;
    this.items = [];            // backpack stacks [{id, count}]
    this.consumables = [];      // brought-in consumables [{id, count}]
    this.gearIds = {};          // worn gear, slot -> item id
    this.ammoCount = (typeof opts.ammoCount === 'number' && opts.ammoCount > 0) ? Math.floor(opts.ammoCount) : 0;
    if (opts.gearIds && typeof opts.gearIds === 'object') {
      for (const slot in opts.gearIds) if (opts.gearIds[slot]) this.gearIds[slot] = opts.gearIds[slot];
    } else {
      if (opts.weaponId) this.gearIds.weapon = opts.weaponId;
      if (opts.armorId) this.gearIds.body = opts.armorId;
    }
    if (!this.gearIds.weapon) this.gearIds.weapon = opts.weaponId || 'wand';
    if (!this.gearIds.body && opts.armorId) this.gearIds.body = opts.armorId;
    // Drop unknown ids and keep ammo stack count consistent.
    for (const slot in this.gearIds) if (!RS.ITEMS[this.gearIds[slot]]) delete this.gearIds[slot];
    if (this.gearIds.ammo && this.ammoCount <= 0) this.ammoCount = 1;
    if (!this.gearIds.ammo) this.ammoCount = 0;
    this.weaponId = this.gearIds.weapon || null;
    this.armorId = this.gearIds.body || null;
    this.atRisk = opts.atRisk || 0;
    const meds = opts.meds || [];
    for (let i = 0; i < meds.length; i++) mergeStack(this.consumables, meds[i], 1);
  }

  // Sum of worn gear values (ammo stacks count by their stack size).
  RaidInventory.prototype.gearValue = function () {
    let v = 0;
    for (const slot in this.gearIds) {
      const d = RS.ITEMS[this.gearIds[slot]];
      if (!d) continue;
      const mult = slot === 'ammo' ? Math.max(0, this.ammoCount || 0) : 1;
      v += d.value * mult;
    }
    return v;
  };

  RaidInventory.prototype._syncGearAliases = function () {
    this.weaponId = this.gearIds.weapon || null;
    this.armorId = this.gearIds.body || null;
  };

  RaidInventory.prototype._applyToPlayer = function () {
    if (this.player && this.player.applyGearDefs) {
      this.player.applyGearDefs(this.gearIds, this.ammoCount);
    }
  };

  // Equip an item from the pack. Handles weapon/armour/accessory/ammo slots,
  // swapping the previously worn piece back into the pack, and validates the
  // slot and skill requirements. Returns { ok, msg, slot, id }.
  RaidInventory.prototype.equipFromPack = function (index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.items.length) return { ok: false, msg: 'EMPTY SLOT' };
    const st = this.items[index];
    const def = RS.ITEMS[st.id];
    if (!def) return { ok: false, msg: 'UNKNOWN ITEM' };
    const EQ = RS.Equipment;
    const slot = EQ ? EQ.slotOf(def) : null;
    if (!slot) return { ok: false, msg: 'CANNOT EQUIP' };
    const lf = function (s) { return RS.Skills ? RS.Skills.level(s) : 1; };
    if (EQ && !EQ.meetsReq(def, lf)) {
      return { ok: false, msg: 'REQUIRES ' + EQ.requirements(def, lf).filter(function (r) { return !r.ok; }).map(function (r) { return r.label.toUpperCase() + ' ' + r.req; }).join(', ') };
    }
    const oldId = this.gearIds[slot] || null;
    if (oldId === def.id && slot !== 'ammo') return { ok: false, msg: 'ALREADY EQUIPPED' };

    if (slot === 'ammo') {
      const oldCount = Math.max(0, Math.floor(this.ammoCount || 0));
      const mergeSame = oldId === def.id;
      const maxStack = Math.max(1, def.maxStack || 1);
      // Resulting worn stack and what must return to the pack: a different old
      // ammo type, or same-type overflow past maxStack — never dropped.
      let gearCount, backId, backCount;
      if (mergeSame) {
        const total = oldCount + st.count;
        gearCount = Math.min(total, maxStack);
        backId = def.id;
        backCount = total - gearCount;
      } else {
        gearCount = st.count;
        backId = oldId || null;
        backCount = oldCount;
      }
      const backDef = backId ? RS.ITEMS[backId] : null;
      // Simulate the pack after the candidate stack leaves, then exact-fit the
      // returning stack (merge into an existing stack first, then whole slots).
      const sim = this.items.map(function (s) { return { id: s.id, count: s.count }; });
      sim.splice(index, 1);
      let needSlots = 0;
      if (backCount > 0 && backDef) {
        const bmax = Math.max(1, backDef.maxStack || 1);
        // 31pack-stack-capacity: sum room across ALL matching stacks, not just
        // the first one, so the preflight matches what _addRawStack actually does.
        let room = 0;
        for (let i = 0; i < sim.length; i++) if (sim[i].id === backId) room += Math.max(0, bmax - sim[i].count);
        needSlots = Math.ceil(Math.max(0, backCount - room) / bmax);
      }
      if (needSlots > this.slots - sim.length) return { ok: false, msg: 'PACK FULL' };
      const backWeight = (backCount > 0 && backDef) ? backDef.weight * backCount : 0;
      const newWeight = this.weight() - def.weight * st.count + backWeight;
      if (newWeight > this.maxWeight + 1e-6) return { ok: false, msg: 'PACK TOO HEAVY' };
      // Apply atomically: the raw add is proven to fit, but verify and roll back
      // instead of ever truncating a returning stack silently. A raw add that
      // throws after mutating must roll back too — never half-apply the swap.
      const snap = this._snapshot();
      try {
        this.items.splice(index, 1);
        if (backCount > 0) {
          const added = this._addRawStack(backId, backCount);
          if (added < backCount) { this._restore(snap); return { ok: false, msg: 'PACK FULL' }; }
        }
      } catch (e) {
        this._restore(snap);
        return { ok: false, msg: 'SWAP FAILED' };
      }
      this.gearIds.ammo = def.id;
      this.ammoCount = gearCount;
      this._syncGearAliases();
      this._applyToPlayer();
      return { ok: true, slot: slot, id: def.id };
    }

    const oldDef = oldId ? RS.ITEMS[oldId] : null;
    if (st.count > 1) {
      // Stack stays in its slot after decrementing; the old piece needs a free
      // slot and the net weight change must fit.
      if (oldDef && this.items.length >= this.slots) return { ok: false, msg: 'PACK FULL' };
      const netWeight = this.weight() - def.weight + (oldDef ? oldDef.weight : 0);
      if (oldDef && netWeight > this.maxWeight + 1e-6) return { ok: false, msg: 'PACK TOO HEAVY' };
    } else if (oldDef) {
      const netWeight = this.weight() - def.weight + oldDef.weight;
      if (netWeight > this.maxWeight + 1e-6) return { ok: false, msg: 'PACK TOO HEAVY' };
    }

    // Apply: consume one from the pack stack, return the old piece, then equip.
    // The debit and the raw add are one atomic swap: a short (no-op) placement
    // or a throw after mutation rolls the pack and worn gear back exactly,
    // before any alias/player apply.
    const snap = this._snapshot();
    try {
      st.count -= 1;
      if (st.count <= 0) this.items.splice(index, 1);
      if (oldId) {
        const added = this._addRawStack(oldId, 1);
        if (added < 1) { this._restore(snap); return { ok: false, msg: 'PACK FULL' }; }
      }
    } catch (e) {
      this._restore(snap);
      return { ok: false, msg: 'SWAP FAILED' };
    }
    this.gearIds[slot] = def.id;
    this._syncGearAliases();
    this._applyToPlayer();
    return { ok: true, slot: slot, id: def.id };
  };

  // Exact snapshot of mutable swap state, for atomic rollback of infeasible swaps.
  RaidInventory.prototype._snapshot = function () {
    return {
      items: this.items.map(function (s) { return { id: s.id, count: s.count }; }),
      gearIds: Object.assign({}, this.gearIds),
      ammoCount: this.ammoCount,
    };
  };
  RaidInventory.prototype._restore = function (s) {
    this.items = s.items.map(function (x) { return { id: x.id, count: x.count }; });
    this.gearIds = Object.assign({}, s.gearIds);
    this.ammoCount = s.ammoCount;
    this._syncGearAliases();
  };

  // Add a stack without capacity checking (used for swap-backs already
  // capacity-checked by the caller). Merges with existing stacks of the same id.
  // Returns how many units were actually placed; callers must treat a short
  // placement as a failure and roll back — never drop the remainder silently.
  RaidInventory.prototype._addRawStack = function (id, count) {
    const def = RS.ITEMS[id];
    if (!def || count <= 0) return 0;
    const wanted = count;
    const maxStack = def.maxStack || 1;
    // 31pack-stack-capacity: fill EVERY existing partial matching stack in
    // slot order before opening new slots — an earlier full stack must not
    // mask later stacks that still have physical room.
    for (let i = 0; i < this.items.length && count > 0; i++) {
      const st = this.items[i];
      if (st.id !== id) continue;
      const room = Math.max(0, maxStack - st.count);
      if (room > 0) { const take = Math.min(room, count); st.count += take; count -= take; }
    }
    while (count > 0 && this.items.length < this.slots) {
      const take = Math.min(count, maxStack);
      this.items.push({ id: id, count: take });
      count -= take;
    }
    return wanted - count;
  };

  // Unequip a worn slot back into the pack. The weapon cannot be unequipped
  // mid-raid (you always carry an implement); every other slot is allowed when
  // the pack has room. Returns { ok, msg, slot, id }.
  RaidInventory.prototype.unequipToPack = function (slot) {
    if (!slot || slot === 'weapon') return { ok: false, msg: 'WEAPON STAYS EQUIPPED' };
    const id = this.gearIds[slot];
    if (!id) return { ok: false, msg: 'NOTHING EQUIPPED' };
    const def = RS.ITEMS[id];
    if (!def) return { ok: false, msg: 'UNKNOWN ITEM' };
    if (slot === 'ammo') {
      const n = Math.max(1, this.ammoCount || 1);
      if (this.maxFit(id, n) < n) return { ok: false, msg: 'PACK FULL' };
      // Move worn gear, not new loot: place directly so no collection credit fires.
      // Atomic: a short placement or a throw after mutation restores exactly.
      const snap = this._snapshot();
      try {
        const added = this._addRawStack(id, n);
        if (added < n) { this._restore(snap); return { ok: false, msg: 'PACK FULL' }; }
        delete this.gearIds.ammo;
        this.ammoCount = 0;
      } catch (e) {
        this._restore(snap);
        return { ok: false, msg: 'SWAP FAILED' };
      }
    } else {
      if (this.maxFit(id, 1) < 1) return { ok: false, msg: 'PACK FULL' };
      // Atomic: a short placement or a throw after mutation restores exactly.
      const snap = this._snapshot();
      try {
        const added = this._addRawStack(id, 1);
        if (added < 1) { this._restore(snap); return { ok: false, msg: 'PACK FULL' }; }
        delete this.gearIds[slot];
      } catch (e) {
        this._restore(snap);
        return { ok: false, msg: 'SWAP FAILED' };
      }
    }
    this._syncGearAliases();
    this._applyToPlayer();
    return { ok: true, slot: slot, id: id };
  };

  RaidInventory.prototype.slotsUsed = function () { return this.items.length; };

  RaidInventory.prototype.weight = function () {
    let w = 0;
    for (let i = 0; i < this.items.length; i++) {
      const d = RS.ITEMS[this.items[i].id];
      if (d) w += d.weight * this.items[i].count;
    }
    return w;
  };

  RaidInventory.prototype.carriedValue = function () {
    let v = 0;
    for (let i = 0; i < this.items.length; i++) {
      const d = RS.ITEMS[this.items[i].id];
      if (d) v += d.value * this.items[i].count;
    }
    return v;
  };

  RaidInventory.prototype.consumablesValue = function () {
    let v = 0;
    for (let i = 0; i < this.consumables.length; i++) {
      const d = RS.ITEMS[this.consumables[i].id];
      if (d) v += d.value * this.consumables[i].count;
    }
    return v;
  };

  RaidInventory.prototype.count = function (list, id) {
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i].count;
    return 0;
  };

  // How many of `count` of item `id` can be squeezed into the backpack right now?
  RaidInventory.prototype.maxFit = function (id, count) {
    const def = RS.ITEMS[id];
    if (!def || count <= 0) return 0;
    let n = count;
    const remW = this.maxWeight - this.weight();
    if (def.weight > 0) n = Math.min(n, Math.floor((remW + 1e-6) / def.weight));
    if (n <= 0) return 0;
    const maxStack = def.maxStack || 1;
    // 31pack-stack-capacity: total the room in EVERY matching partial stack;
    // an earlier full slot must not hide later stacks that can still take units.
    let room = 0;
    for (let i = 0; i < this.items.length; i++) {
      const st = this.items[i];
      if (st.id === id) room += Math.max(0, maxStack - st.count);
    }
    const freeSlots = this.slots - this.items.length;
    if (freeSlots > 0) room += freeSlots * maxStack;
    n = Math.min(n, room);
    return Math.max(0, n);
  };

  RaidInventory.prototype._stack = function (id) {
    for (let i = 0; i < this.items.length; i++) if (this.items[i].id === id) return this.items[i];
    return null;
  };

  // Add up to `count`; returns how many actually fit.
  RaidInventory.prototype.add = function (id, count, opts) {
    const def = RS.ITEMS[id];
    if (!def) return 0;
    let n = this.maxFit(id, count);
    if (n <= 0) return 0;
    const maxStack = def.maxStack || 1;
    const added = n;
    // 31pack-stack-capacity: fill existing partial stacks in slot order (all of
    // them) before creating new slots, matching maxFit's summed capacity.
    for (let i = 0; i < this.items.length && n > 0; i++) {
      const st = this.items[i];
      if (st.id !== id) continue;
      const room = Math.max(0, maxStack - st.count);
      if (room > 0) { const take = Math.min(n, room); st.count += take; n -= take; }
    }
    while (n > 0 && this.items.length < this.slots) {
      const take = Math.min(n, maxStack);
      this.items.push({ id: id, count: take });
      n -= take;
    }
    // opts.noCollectionCredit: crafted-salvage path (Veilbound field reclamation).
    // The material is forged from a sacrifice, not discovered loot — no
    // collection/diary credit fires for it.
    const noCredit = !!(opts && opts.noCollectionCredit);
    // 31personal-boss-pickup-count: opts.preCreditedCount marks units already
    // credited to the collection log at death (personal boss uniques stamped
    // as `_pc` on the pile). They are physically added but must not earn a
    // second discovery credit; only the remaining units are credited here.
    let pre = Math.floor((opts && opts.preCreditedCount) || 0);
    if (!(pre > 0)) pre = 0;
    if (pre > added) pre = added;
    const creditN = added - pre;
    if (creditN > 0 && !noCredit && RS.Collection && RS.Collection.onItemLooted) {
      const b = this.player && this.world?.continentProfile ? this.world.biomeAt(this.player.x,this.player.y) : (this.player && RS.Biomes && RS.Biomes.at) ? RS.Biomes.at(this.player.x, this.player.y) : null;
      RS.Collection.onItemLooted(id, b ? b.id : null, creditN);
    }
    return added;
  };

  // ------------------------------------------------------------- system
  function LootSystem(world, player, raid, camera, opts) {
    this.world = world;
    this.player = player;
    this.raid = raid;
    this.camera = camera;
    this.containers = world.containers || (world.containers = []);
    for (let i = 0; i < this.containers.length; i++) ensureGlint(this.containers[i]);
    this.nodes = world.nodes || (world.nodes = []);
    this.inv = new RaidInventory(opts || {});
    this.inv.player = player;
    this.inv.world = world;
    this.search = null;   // { c, t, time, kind: 'container' | 'node' }
    this.near = null;     // nearest interactable container / harvest node
    this.healCd = 0;
    this.lastError = '';
    // Crown of the Seeker treasure resonance: one coarse cue per raid, ever.
    this._crownResonanceDone = false;
    // Dungeon hooks wired in main.js: stepping through an entrance portal
    // swaps the world to the interior dungeon, and the exit gate swaps back.
    this.onEnterDungeon = null;
    this.onExitDungeon = null;
    this.onDescendDungeon = null;
    this.onAscendDungeon = null;
    this.onHiddenExitDungeon = null;
    // 34adv #17: the Rootbound rune mechanism's secret vault. Entered only
    // through the opened Root Door; left only by the vault's return portal.
    this.onEnterSecretDungeon = null;
    this.onExitSecretDungeon = null;
    // First-raid onboarding hook wired in main.js deploy: fired whenever the
    // raider opens, smashes or harvests loot.
    this.onLoot = null;
    // Raid contract tracker wired in main.js deploy (null in legacy worlds).
    this.contractTracker = null;
    // Noise callback wired in main.js: alerts nearby monsters during gathering.
    this.onNoise = null;
  }

  // Swap the loot system to another world (entering / leaving a dungeon)
  // without losing the carried pack or healing cooldown.
  LootSystem.prototype.setWorld = function (world) {
    this.world = world;
    this.inv.world = world;
    this.containers = world.containers || (world.containers = []);
    for (let i = 0; i < this.containers.length; i++) ensureGlint(this.containers[i]);
    this.nodes = world.nodes || (world.nodes = []);
    if (this.search) {
      this.search.c.searchT = 0;
      this.search = null;
    }
    this.near = null;
  };

  LootSystem.prototype.update = function (dt, input) {
    this.healCd = Math.max(0, this.healCd - dt);
    for (let i = 0; i < this.containers.length; i++) {
      const c = this.containers[i];
      if (c.popT > 0) c.popT = Math.max(0, c.popT - dt * 3);
      if (c.lockedDenyT > 0) c.lockedDenyT = Math.max(0, c.lockedDenyT - dt);
      if (c.state === 'closed') c.searchT = 0;
    }
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.popT > 0) n.popT = Math.max(0, n.popT - dt * 3);
      if (n.state === 'ready' && !(this.search && this.search.c === n)) n.searchT = 0;
    }
    if (!this.player.alive) { this.search = null; this.near = null; return; }

    this.near = this._findNear();
    this._crownResonanceScan();

    if (input.consumeInteract()) this.tryInteract();
    if (input.consumeHeal()) this.tryHeal();
    if (input.consumePack()) RS.LootUI.openBackpack(this);

    if (this.search) {
      const s = this.search;
      const c = s.c;
      const edgeDist = Math.hypot(c.x - this.player.x, c.y - this.player.y) - c.r;
      const valid = s.kind === 'node' ? c.state === 'ready' : c.state === 'closed';
      // Stale progress: a drop pile whose line of sight is broken mid-search
      // (raider slipped behind a divider) loses the search instead of
      // completing through the wall. Drop-type only; nodes/chests unaffected.
      if (edgeDist > INTERACT_REACH + 28 || !valid || this._dropLosBlocked(c)) {
        this.cancelSearch();
      } else {
        s.t += dt;
        c.searchT = s.t;
        if (s.kind === 'node') {
          s.tickT = (s.tickT || 0) - dt;
          if (s.tickT <= 0) {
            s.tickT = 0.42;
            RS.Audio.mineTick();
            RS.Render.spawnSparks(c.x + (Math.random() - 0.5) * 26, c.y + (Math.random() - 0.5) * 14, 2, NODE_SPARK[c.type] || '#ffb066');
          }
          s.noiseT = (s.noiseT !== undefined ? s.noiseT : 0.4) - dt;
          if (s.noiseT <= 0) {
            s.noiseT = 0.85;
            if (this.onNoise && c.noise) {
              const woke = this.onNoise(c.x, c.y, c.noise);
              if (woke > 0 && !s.alerted) {
                s.alerted = true;
                RS.Render.spawnFloat('NOISE DREW MONSTERS!', c.x, c.y - 46, '#ff9c6e', 12);
              }
            }
          }
        }
        if (s.t >= s.time) {
          if (s.kind === 'node') this.completeHarvest(c);
          else this.completeSearch(c);
        }
      }
    }
  };

  // Crown of the Seeker unique treasure resonance (roadmap #24). While a
  // genuine crown (plain or gem-socketed) is actually worn, the first time a
  // concealed closed high-glint cache (rank 3+) lies within 420 units behind
  // solid geometry, the crown hums exactly ONE coarse cardinal hint for the
  // whole raid — a rough direction only, never item names, coordinates,
  // contents, extra loot or any Save mutation. Unequipped, low-glint,
  // already-opened, visible, out-of-range, dead and dungeon cases never
  // resonate, and leaving/re-entering a dungeon cannot repeat the cue.
  LootSystem.prototype._crownResonanceScan = function () {
    if (this._crownResonanceDone) return;
    const world = this.world;
    if (!world || world.isDungeon || typeof world.segBlocked !== 'function') return;
    let headId = (this.inv && this.inv.gearIds) ? this.inv.gearIds.head : null;
    if (!headId && this.player && this.player.gearDefs && this.player.gearDefs.head) {
      headId = this.player.gearDefs.head.id;
    }
    if (!headId || (headId !== 'clue_crown' && headId.indexOf('clue_crown__s') !== 0)) return;
    const p = this.player;
    if (!p || p.alive === false || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    for (let i = 0; i < this.containers.length; i++) {
      const c = this.containers[i];
      if (!c || c.state !== 'closed' || c.portal || c.breakable || c.journal ||
          c.isNode || c.drop || c.type === 'drop') continue;
      if ((c.glintRank || 0) < 3) continue;
      const dx = c.x - p.x, dy = c.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 420 || d < 1) continue;
      // Concealed only: solid geometry between the raider and the cache edge.
      const inset = Math.min(d - 1, (c.r || 0) + 12);
      const ex = c.x - (dx / d) * inset, ey = c.y - (dy / d) * inset;
      // segBlocked dedupes via a _segStamp array plus a _segGen counter. If
      // this world is a prototype-chain view, the inherited stamp array would
      // corrupt the parent's next LOS test; give the view its own zeroed copy
      // so both keep independent, correct results.
      if (!Object.prototype.hasOwnProperty.call(world, '_segStamp')) {
        const inherited = world._segStamp;
        world._segStamp = inherited ? new Int32Array(inherited.length)
          : new Int32Array((world.colliders || []).length + 64);
      }
      if (!world.segBlocked(p.x, p.y, ex, ey, true)) continue;
      let dir;
      if (Math.abs(dx) >= Math.abs(dy)) dir = dx > 0 ? 'east' : 'west';
      else dir = dy > 0 ? 'south' : 'north';
      this._crownResonanceDone = true;
      if (RS.UI && RS.UI.showHint) {
        RS.UI.showHint('SEEKER CROWN RESONANCE — concealed treasure stirs to the ' + dir.toUpperCase() + '.', 5);
      }
      return;
    }
  };

  // Line-of-sight gate for ordinary drop piles: a Remains Pile separated from
  // the raider by solid geometry can never be selected as nearest, begun,
  // progressed or completed through the wall. Reuses the native combat LOS
  // test so search authority matches combat's actual sight rules. Drop-type
  // only: chests, nodes, journals, portals and shrines keep their existing
  // flows, and the area-loot gates keep their own identical checks.
  LootSystem.prototype._dropLosBlocked = function (c) {
    if (!c || c.type !== 'drop') return false;
    const p = this.player;
    if (!p || !p.alive || !this.world) return false;
    return !!(RS.CombatUtil && RS.CombatUtil.losClear &&
      !RS.CombatUtil.losClear(this.world, p.x, p.y, c.x, c.y));
  };

  LootSystem.prototype._isInteractable = function (c) {
    if (c.journal) return true;
    if (c.broken || c.breakable) return false;
    if (c.isNode) return c.state === 'ready';
    if (c.state === 'closed') return true;
    return c.state === 'opened' && c.items && c.items.length > 0;
  };

  LootSystem.prototype._findNear = function () {
    const p = this.player;
    let best = null, bestD = 1e9;
    for (let i = 0; i < this.containers.length; i++) {
      const c = this.containers[i];
      if (!this._isInteractable(c)) continue;
      if (this._dropLosBlocked(c)) continue; // never select an occluded pile
      const edge = Math.hypot(c.x - p.x, c.y - p.y) - c.r;
      if (edge <= INTERACT_REACH && edge < bestD) { bestD = edge; best = c; }
    }
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!this._isInteractable(n)) continue;
      const edge = Math.hypot(n.x - p.x, n.y - p.y) - n.r;
      if (edge <= INTERACT_REACH && edge < bestD) { bestD = edge; best = n; }
    }
    return best;
  };

  LootSystem.prototype.tryInteract = function () {
    if (this.search) { this.cancelSearch(); return; }
    const c = this.near;
    if (!c || !this.player.alive || c.broken || c.breakable) return;
    // Search authority: an occluded ordinary drop pile is never searched
    // through the wall, even if a stale selection somehow reached here.
    if (this._dropLosBlocked(c)) return;
    // Dungeon entrance / exit portals: step inside or leave.
    if (c.portal) {
      if (c.portalKind === 'exit') {
        if (this.onExitDungeon) this.onExitDungeon(c);
      } else if (c.portalKind === 'stairs_down') {
        if (this.onDescendDungeon) this.onDescendDungeon(c);
      } else if (c.portalKind === 'stairs_up') {
        if (this.onAscendDungeon) this.onAscendDungeon(c);
      } else if (c.portalKind === 'hidden_exit') {
        if (this.onHiddenExitDungeon) this.onHiddenExitDungeon(c);
      } else if (c.portalKind === 'secret_enter') {
        // 34adv #17: the Root Door stays shut until the rune order is right;
        // an ordinary key or brute force never bypasses the mechanism.
        if (c.locked) {
          c.lockedDenyT = 1.4;
          RS.Audio.deny();
          RS.Render.spawnFloat('SEALED · PRESS THE RUNES IN ORDER', c.x, c.y - c.r - 20, '#ffb066', 13);
        } else if (this.onEnterSecretDungeon) {
          this.onEnterSecretDungeon(c);
        }
      } else if (c.portalKind === 'secret_return') {
        if (this.onExitSecretDungeon) this.onExitSecretDungeon(c);
      } else if (c.portalKind === 'branch_shortcut') {
        // 34adv #18: the risk lane's shortcut spring rides the vault return.
        if (this.onBranchShortcut) this.onBranchShortcut(c);
      } else if (this.onEnterDungeon) {
        this.onEnterDungeon(c);
      }
      return;
    }
    if (c.runeMechanism) { this._pressRuneSwitch(c); return; }
    if (c.cursedShrine) {
      if (!c.shrineActivated && this.onActivateCursedShrine) this.onActivateCursedShrine(c);
      return;
    }
    if (c.journal) { this.readJournal(c); return; }
    if (c.isNode) {
      if (c.state !== 'ready') return;
      const access = this.checkNodeAccess(c);
      if (!access.ok) {
        RS.Audio.deny();
        RS.Render.spawnFloat(access.reason, c.x, c.y - 34, '#ffb066', 13);
        return;
      }
      const skillMul = RS.Skills && RS.Skills.gatherSpeedMul ? RS.Skills.gatherSpeedMul(c.skill || 'salvaging') : 1;
      const toolMul = access.tool && access.tool.gatherSpeedMul ? access.tool.gatherSpeedMul : 1;
      const time = Math.max(0.55, c.harvestTime * skillMul * toolMul);
      this.search = { c: c, t: 0, time: time, kind: 'node', tickT: 0.1, noiseT: 0.35, alerted: false, tool: access.tool };
      c.searchT = 0;
      RS.Audio.mineStart();
      if (this.onNoise && c.noise) {
        const woke = this.onNoise(c.x, c.y, c.noise * 0.75);
        if (woke > 0) {
          this.search.alerted = true;
          RS.Render.spawnFloat('NOISE DREW MONSTERS!', c.x, c.y - 46, '#ff9c6e', 12);
        }
      }
      return;
    }
    if (c.state === 'opened' && c.items && c.items.length) {
      // Reopen parity: explicitly interacting with an already-opened pile must
      // also complete nearby eligible CLOSED piles through the exact native
      // batch path a fresh search uses — same eligibility scan, same idempotence
      // guard, one XP grant / callback set per genuine source. The reopened
      // pile itself is already opened, so it is never re-searched or re-awarded.
      if (c.type === 'drop') this._searchAreaBatch();
      RS.Audio.uiOpen();
      RS.LootUI.openLoot(this, c);
      return;
    }
    if (c.state !== 'closed') return;
    // Locked chests and vault coffers demand an Iron Key: the key is turned
    // and consumed, then the search proceeds as normal.
    if (c.locked) {
      if (c.branchTreasure) {
        c.lockedDenyT = 1.4;
        RS.Audio.deny();
        RS.Render.spawnFloat('SEALED · DEFEAT ALL GALLERY GUARDIANS', c.x, c.y - c.h * 0.8, '#ffb066', 13);
        return;
      }
      // 34adv journal-clue vault chain: the Lantern Vault stays sealed until
      // its regional trail's final dig genuinely unseals it. No Iron Key —
      // however ordinary — may bypass an unfinished trail: the key is never
      // consumed, the search never starts, and the vault pays nothing. The
      // true dig (Collection) clears `locked` on the live container and the
      // durable flag re-spawns it open in later raids.
      if (c.verdantJournalVault && !c.vaultUnlocked) {
        c.lockedDenyT = 1.4;
        RS.Audio.deny();
        RS.Render.spawnFloat('SEALED · FINISH THE LANTERN TRAIL', c.x, c.y - c.h * 0.8, '#ffb066', 13);
        return;
      }
      // Veilbound caravan coffer: an Iron Key must not bypass a live caravan
      // escort. While any genuine guard of the coffer's raid encounter is
      // still alive the key is preserved, the coffer stays closed and locked
      // and no search, callback or loot happens. Only genuine guard deaths
      // (raid.js clears `locked` there) open the way; afterwards this same
      // branch is unreachable for that coffer and every ordinary locker keeps
      // the normal consume-one-key path untouched.
      if (this._caravanGuardsAlive(c)) {
        c.lockedDenyT = 1.4;
        RS.Audio.deny();
        RS.Render.spawnFloat('GUARDED · DEFEAT THE CARAVAN GUARDS', c.x, c.y - c.h * 0.8, '#ffb066', 13);
        return;
      }
      if (!this.hasKey()) {
        c.lockedDenyT = 1.4;
        RS.Audio.deny();
        RS.Render.spawnFloat('LOCKED · NEED A KEY', c.x, c.y - c.h * 0.8, '#ffb066', 13);
        return;
      }
      this.consumeKey();
      c.locked = false;
      if (this.contractTracker && this.contractTracker.onChestUnlocked) {
        this.contractTracker.onChestUnlocked(c);
      }
      RS.Audio.keyUnlock();
      RS.Render.spawnSparks(c.x, c.y - c.h * 0.35, 10, '#ffd166');
      RS.Render.spawnGlint(c.x, c.y - c.h * 0.6, '#ffd166');
      RS.Render.spawnShockwave(c.x, c.y, 32);
      RS.Render.spawnFloat('UNLOCKED', c.x, c.y - c.h * 0.9, '#ffe08a', 13);
    }
    this.search = { c: c, t: 0, time: c.searchTime * RS.Skills.scavengeSpeedMul(), kind: 'container' };
    const entry = pactCaches.get(c);
    if (entry && localPactCache(this, c, entry)) entry.search = this.search;
    c.searchT = 0;
    RS.Audio.searchStart();
  };

  // 34adv #17 — Rootbound rune stones. Press order matters: the FIRST stone
  // arms the pair, the SECOND completes it and grinds the sealed Root Door
  // open. Any wrong press (second stone first, or a stray press while the
  // pair is unlit) gutters both stones and re-seals the door — there is no
  // bypass, no Save write and no clock change; the state lives only on the
  // live containers of the current raid's floor.
  LootSystem.prototype._pressRuneSwitch = function (c) {
    const world = this.world;
    const list = (world && world.containers) || [];
    let first = null, second = null, secret = null;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o.runeMechanism) {
        if (o.runeMechanism.order === 1) first = o;
        else if (o.runeMechanism.order === 2) second = o;
      } else if (o.portalKind === 'secret_enter') secret = o;
    }
    if (!first || !second) return;
    if (secret && !secret.locked) return; // solved — the open door stays open this raid
    const fxY = c.y - c.r - 22;
    if (c.runeMechanism.order === 1) {
      if (second.runeMechanism.activated) {
        // Second stone lit without the first: the pair cannot chain — reset.
        first.runeMechanism.activated = false;
        second.runeMechanism.activated = false;
        if (secret) secret.locked = true;
        if (world.runePuzzle) world.runePuzzle.solved = false;
        RS.Audio.deny();
        RS.Render.spawnFloat('THE RUNES GUTTER OUT', c.x, fxY, '#ffb066', 13);
        return;
      }
      if (!first.runeMechanism.activated) {
        first.runeMechanism.activated = true;
        RS.Audio.keyUnlock();
        RS.Render.spawnSparks(c.x, c.y - 18, 8, '#8fe4b0');
        RS.Render.spawnFloat('FIRST RUNE LIT — SEEK THE SECOND', c.x, fxY, '#8fe4b0', 13);
      }
      return;
    }
    // Second stone.
    if (first.runeMechanism.activated) {
      second.runeMechanism.activated = true;
      if (secret) {
        secret.locked = false;
        if (world.runePuzzle) world.runePuzzle.solved = true;
      }
      RS.Audio.keyUnlock();
      RS.Render.spawnSparks(c.x, c.y - 18, 10, '#ffd166');
      RS.Render.spawnShockwave(c.x, c.y, 40);
      RS.Render.spawnFloat('THE SEALED ROOT DOOR GRINDS OPEN', c.x, fxY, '#ffe08a', 14);
      if (secret) {
        RS.Render.spawnSparks(secret.x, secret.y - 24, 12, '#b78cff');
        RS.Render.spawnShockwave(secret.x, secret.y, 46);
      }
    } else {
      first.runeMechanism.activated = false;
      second.runeMechanism.activated = false;
      if (secret) secret.locked = true;
      if (world.runePuzzle) world.runePuzzle.solved = false;
      RS.Audio.deny();
      RS.Render.spawnFloat('WRONG ORDER — THE RUNES FADE', c.x, fxY, '#ffb066', 13);
    }
  };

  // Read a lore journal: opens the note modal and awards Scavenging XP only
  // the first time that note is read (persisted across raids).
  LootSystem.prototype.readJournal = function (c) {
    const note = c.loreNote || (c.loreId && LORE_BY_ID[c.loreId]) || null;
    if (!note) return;
    let first = false;
    if (RS.Save && RS.Save.markLoreRead) {
      first = RS.Save.markLoreRead(note.id);
    } else {
      if (!readJournal._seen) readJournal._seen = {};
      if (!readJournal._seen[note.id]) { readJournal._seen[note.id] = true; first = true; }
    }
    const xpAwarded = first ? (note.xp || 0) : 0;
    // The real Scavenging credited delta (after the native region/diary
    // multipliers, the level cap clamp and the stored 0.1 rounding) is the
    // only amount the float and the journal modal may ever report. addXp
    // returns the level delta, not the XP, so measure the stored skill xp
    // before/after the grant instead.
    let creditedXp = 0;
    if (first && xpAwarded > 0 && RS.Skills) {
      if (typeof RS.Skills.xp === 'function') {
        const xpBefore = RS.Skills.xp('scavenging');
        RS.Skills.addXp('scavenging', xpAwarded);
        creditedXp = Math.round((RS.Skills.xp('scavenging') - xpBefore) * 10) / 10;
      } else {
        RS.Skills.addXp('scavenging', xpAwarded);
        creditedXp = xpAwarded; // no observable delta source: keep nominal
      }
    }
    if (first && RS.Collection && RS.Collection.onLootContainer) RS.Collection.onLootContainer();
    // Lore rewards are once per profile. Retry the trail on reread if a
    // previous read was blocked by another clue. startRegionalClue guards
    // both active trails and the durable one-time start.
    if (note.id === 'verdant_lantern_vault_journal' &&
        RS.Collection && RS.Collection.startRegionalClue) {
      let vaultCon = null;
      if (this.containers) {
        for (let vi = 0; vi < this.containers.length; vi++) {
          const vc = this.containers[vi];
          if (vc && vc.verdantJournalVault) { vaultCon = vc; break; }
        }
      }
      RS.Collection.startRegionalClue(this.world, c, vaultCon);
    }
    c.read = true;
    c.state = 'opened';
    c.popT = 1;
    c.searchT = 0;
    RS.Audio.loreRead(first);
    RS.Render.spawnGlint(c.x, c.y - 30, '#ffd166');
    RS.Render.spawnSparks(c.x, c.y - 24, first ? 8 : 4, first ? '#ffe08a' : '#c9b48a');
    if (first && creditedXp > 0) RS.Render.spawnFloat('+' + creditedXp + ' XP', c.x, c.y - 54, '#ffe066', 13);
    // info.xp keeps the nominal note XP (the consumer uses it to tell a
    // genuine clue-only note from a zero-credited XP-bearing note); the
    // third argument is the actual credited delta shown to the player.
    RS.LootUI.openLore({
      id: note.id, title: note.title, text: note.text,
      source: c.source || note.source || '', xp: note.xp || 0,
    }, first, creditedXp);
  };

  // Does the pack hold at least one Iron Key?
  LootSystem.prototype.hasKey = function () {
    return this.inv.count(this.inv.items, 'key') > 0;
  };

  // True only when this container is a caravan coffer whose matching raid
  // encounter is a caravan with at least one genuinely alive guard. Missing
  // raid reference, missing encounter, cleared roster or any non-caravan
  // container returns false so the ordinary key path stays unchanged.
  LootSystem.prototype._caravanGuardsAlive = function (c) {
    if (!c || !c.caravanChest || !this.raid) return false;
    const roster = this.raid.encounters || [];
    for (let i = 0; i < roster.length; i++) {
      const enc = roster[i];
      if (!enc || enc.id !== c.encounterId || enc.kind !== 'caravan') continue;
      const guards = enc.guards || [];
      for (let g = 0; g < guards.length; g++) {
        if (guards[g] && guards[g].alive) return true;
      }
      return false;
    }
    return false;
  };

  // Spend one Iron Key from the pack. Returns false when none is held.
  LootSystem.prototype.consumeKey = function () {
    for (let i = 0; i < this.inv.items.length; i++) {
      const st = this.inv.items[i];
      if (st.id !== 'key') continue;
      st.count -= 1;
      if (st.count <= 0) this.inv.items.splice(i, 1);
      return true;
    }
    return false;
  };

  // Called by combat when a barrel or crate is smashed. Marks it broken,
  // releases its collider, rolls the burst drop (coins, potions, tier loot)
  // and awards a little Scavenging XP.
  LootSystem.prototype.breakContainer = function (c, ix, iy, ang) {
    if (!c || !c.breakable || c.broken) return null;
    c.broken = true;
    c.state = 'empty';
    c.searchT = 0;
    c.popT = 0;
    if (c._collider) c._collider.disabled = true;
    if (this.search && this.search.c === c) this.cancelSearch();
    // Shatter the 3D barrel/crate into tumbling wooden shards and dust.
    if (RS.Scene3D && RS.Scene3D.ready && RS.Scene3D.shatterContainer) {
      RS.Scene3D.shatterContainer(c, ang);
    }
    const items = rollBreakableDrop(c);
    let drop = null;
    if (items.length) {
      drop = this._spawnDrop(c.x + (Math.random() - 0.5) * 12, c.y + (Math.random() - 0.5) * 8, items, c.tier || 1, 'Debris Pile');
      RS.Render.spawnGlint(drop.x, drop.y - 12, drop.glintColor || '#ffcf8a');
    }
    if (RS.Skills) {
      const tn = RS.Skills.TUNING || {};
      const tier = c.tier || 1;
      const xp = Math.max(3, Math.round((tn.dropXpBase || 8) * 0.5 + tier * 2));
      RS.Skills.addXp('scavenging', xp);
    }
    if (this.onLoot) this.onLoot('smash');
    return drop;
  };

  LootSystem.prototype.cancelSearch = function () {
    if (!this.search) return;
    this.search.c.searchT = 0;
    this.search = null;
  };

  LootSystem.prototype.completeSearch = function (c) {
    // Idempotence guard: a pile only completes its native search once. Only
    // closed piles are searchable (update() enforces this), so any repeat
    // completion — reopen, partial pickup, area batch recursion — can never
    // re-award Scavenging XP or re-fire the loot callbacks.
    if (!c || c.state !== 'closed') return;
    if (c.branchTreasure && c.locked) return;
    // Completion authority: an occluded drop pile never completes through the
    // wall. Area batches precheck the same native LOS test, so this only
    // refuses stale/out-of-sight completions; same-side search is unchanged.
    if (this._dropLosBlocked(c)) return;
    const entry = pactCaches.get(c);
    if (entry) {
      const search = this.search;
      // Match the native search drift allowance. Take still requires normal reach.
      entry.searched = !!search && search === entry.search && search.c === c &&
        search.t >= search.time && localPactCache(this, c, entry, 28);
      entry.search = null;
      if (!entry.searched) {
        if (search?.c === c) this.cancelSearch();
        return;
      }
    }
    this.search = null;
    if (!c.items) c.items = rollContainer(c);
    c.state = c.items.length ? 'opened' : 'empty';
    c.popT = 1;
    ensureGlint(c);
    RS.Audio.searchDone(c.glintRank || 0);
    if (c.items && c.items.length && RS.Juice && RS.Juice.onItemDrop) {
      const isChest = c.type === 'chest' || c.type === 'coffer' || c.type === 'vault' || c.type === 'cache' || c.type === 'strongbox' || c.type === 'wreck' || c.bossDrop || (c.tier || 1) >= 2;
      RS.Juice.onItemDrop(c.x, c.y, c.items, { chest: isChest, boss: !!c.bossDrop });
    }
    // Crystal Shrines bestow a temporary buff when searched.
    if (c.type === 'wreck' && this.player && this.player.grantBuff) {
      const bdef = shrineBuffFor(c);
      this.player.grantBuff(bdef);
      RS.Audio.shrineBuff();
      RS.Render.spawnShockwave(c.x, c.y, 46);
      RS.Render.spawnGlint(c.x, c.y - 52, bdef.color);
      RS.Render.spawnFloat(bdef.name.toUpperCase(), c.x, c.y - c.h * 1.1, bdef.color, 14);
    }
    if ((c.glintRank || 0) >= 2) {
      const col = c.glintColor || '#ffb066';
      RS.Render.spawnSparks(c.x, c.y - c.h * 0.35, 8, col);
      for (let i = 0; i < 5; i++) {
        RS.Render.spawnGlint(c.x + (Math.random() - 0.5) * c.w * 0.8, c.y - c.h * 0.4 + (Math.random() - 0.5) * 12, col);
      }
    }
    if (RS.Skills && !c.playerDropped) {
      const tn = RS.Skills.TUNING;
      const tier = c.tier || 1;
      const xp = c.type === 'drop' ? tn.dropXpBase + tier * tn.dropXpPerTier : tn.scavengeXpBase + tier * tn.scavengeXpPerTier;
      RS.Skills.addXp('scavenging', xp);
    }
    // Area loot: finishing a search on a corpse/ground pile also searches the
    // other nearby eligible closed piles through this exact native path — one
    // XP grant, one callback set, one set of effects per genuine source. The
    // closed-state recheck inside the loop also guards against a pile already
    // completed by a nested batch (no double rewards from recursion).
    if (c.type === 'drop') this._searchAreaBatch();
    if (c.items.length) {
      RS.LootUI.openLoot(this, c);
    } else {
      RS.Render.spawnFloat('EMPTY', c.x, c.y - 26, '#9fb0c2', 13);
    }
    if (this.onContainerLooted) this.onContainerLooted(c);
    if (this.onLoot) this.onLoot('search');
  };

  // noXp marks a pile the player dropped from their own pack (a round-trip
  // of the same stack), so re-searching it must not award repeatable
  // Scavenging XP. Genuine remains/discovered loot keep normal XP.
  LootSystem.prototype._spawnDrop = function (x, y, items, tier, name, noXp) {
    const c = {
      type: 'drop', name: name || 'Remains Pile', icon: 'pile',
      x: x, y: y, w: 30, h: 30, r: 16, solid: false,
      seed: (Math.floor(Math.random() * 1e9)) >>> 0,
      tier: tier || 1,
      state: 'closed',
      items: items,
      searchTime: DROP_SEARCH_TIME,
      searchT: 0,
      popT: 1,
      drop: true,
    };
    if (noXp) c.playerDropped = true;
    ensureGlint(c);
    this.containers.push(c);
    if (RS.Juice && RS.Juice.onItemDrop) RS.Juice.onItemDrop(c.x, c.y, items, { boss: false });
    if ((c.glintRank || 0) >= 2) {
      const col = c.glintColor || '#ffb066';
      RS.Render.spawnSparks(c.x, c.y - 6, 8, col);
      RS.Render.spawnGlint(c.x, c.y - 10, col);
    }
    return c;
  };

  // Best usable gathering tool of a given kind from either the player's raid
  // pack or Home Base stash (OSRS toolbelt style — no combat slot lost).
  LootSystem.prototype.bestToolFor = function (kind) {
    if (!kind) return null;
    let best = null;
    function consider(id) {
      const def = RS.ITEMS && RS.ITEMS[id];
      if (!def || def.cat !== 'tool' || def.toolKind !== kind) return;
      if (def.req && RS.Skills) {
        const keys = Object.keys(def.req);
        for (let k = 0; k < keys.length; k++) {
          if (RS.Skills.level(keys[k]) < def.req[keys[k]]) return;
        }
      }
      if (!best || (def.toolTier || 0) > (best.toolTier || 0)) best = def;
    }
    const pack = this.inv && this.inv.items ? this.inv.items : [];
    for (let i = 0; i < pack.length; i++) if (pack[i].count > 0) consider(pack[i].id);
    const stash = RS.Save && RS.Save.data && RS.Save.data.stash ? RS.Save.data.stash : [];
    for (let i = 0; i < stash.length; i++) if (stash[i].count > 0) consider(stash[i].id);
    return best;
  };

  LootSystem.prototype.checkNodeAccess = function (node) {
    if (!node || !node.isNode) return { ok: true, reason: '', shortReason: '', tool: null };
    const skill = node.skill || 'salvaging';
    const skDef = RS.SKILLS && RS.SKILLS[skill];
    const skName = skDef ? skDef.name.toUpperCase() : skill.toUpperCase();
    const lv = RS.Skills ? RS.Skills.level(skill) : 1;
    const reqLv = node.reqLevel || 1;
    const tool = node.toolKind ? this.bestToolFor(node.toolKind) : null;
    if (lv < reqLv) {
      return { ok: false, reason: 'NEED ' + skName + ' LV ' + reqLv, shortReason: skName + ' LV ' + reqLv, tool: tool };
    }
    const reqToolTier = node.reqToolTier || 0;
    if (reqToolTier > 0 && (!tool || (tool.toolTier || 0) < reqToolTier)) {
      const needName = (node.reqToolName || 'BETTER TOOL').toUpperCase();
      return { ok: false, reason: 'NEED ' + needName + '+', shortReason: 'NEED ' + needName, tool: tool };
    }
    return { ok: true, reason: '', shortReason: '', tool: tool };
  };

  // Finish a harvest node: roll yield, add the Salvaging bonus, fill the pack
  // and drop anything that didn't fit as a salvage pile on the ground.
  LootSystem.prototype.completeHarvest = function (node) {
    const activeTool = (this.search && this.search.tool) || (node.toolKind ? this.bestToolFor(node.toolKind) : null);
    this.search = null;
    const skill = node.skill || 'salvaging';
    const skillBonus = RS.Skills && RS.Skills.gatherYieldBonus ? RS.Skills.gatherYieldBonus(skill) : (RS.Skills ? RS.Skills.harvestYieldBonus() : 0);
    const toolBonus = activeTool && activeTool.yieldBonus ? activeTool.yieldBonus : 0;
    const base = node.yieldMin + Math.floor(Math.random() * (node.yieldMax - node.yieldMin + 1));
    const total = base + skillBonus + toolBonus + (node.yieldBonus || 0);
    const fit = this.inv.maxFit(node.item, total);
    if (fit <= 0) {
      node.searchT = 0;
      node.popT = 0.35;
      RS.Render.spawnFloat('PACK FULL', node.x, node.y - 32, '#ff8a8a', 13);
      RS.Audio.empty();
      return;
    }
    const added = this.inv.add(node.item, fit);
    if (added > 0 && this.contractTracker && this.contractTracker.onHarvest) {
      this.contractTracker.onHarvest(node, added);
    }
    node.state = 'depleted';
    node.searchT = 0;
    node.popT = 1;
    const leftover = total - added;
    if (leftover > 0) {
      this._spawnDrop(node.x + 28, node.y + 10, [{ id: node.item, count: leftover }], 1);
    }
    const def = RS.ITEMS[node.item];
    RS.Render.spawnFloat('+' + added + ' ' + (def ? def.name.toUpperCase() : String(node.item).toUpperCase()), node.x, node.y - 32, '#ffd28a', 13);
    RS.Render.spawnSparks(node.x, node.y, 10, NODE_SPARK[node.type] || '#ffb066');
    if (node.type === 'ore' || node.type === 'scrap') RS.Render.spawnSmoke(node.x, node.y, -Math.PI / 2, 26);
    RS.Audio.harvestDone();
    if (this.onNoise && node.noise) this.onNoise(node.x, node.y, node.noise);
    if (RS.Skills) {
      const xpPerItem = (RS.Skills.TUNING && RS.Skills.TUNING.gatherXpPerItem) || RS.Skills.TUNING.salvageXpPerItem;
      RS.Skills.addXp(skill, node.xp + added * xpPerItem);
      if (RS.Collection && RS.Collection.onGather) RS.Collection.onGather(skill);
    }
    if (added > 0 && this.onLoot) this.onLoot('harvest');
  };

  // A small hidden key stash dropped in the world or uncovered at a cleared camp.
  LootSystem.prototype.spawnKeyCache = function (x, y, name) {
    const c = {
      type: 'keycache', name: name || 'Hidden Key Stash', icon: 'key',
      x: x, y: y, w: 24, h: 24, r: 18, solid: false,
      seed: (Math.floor(Math.random() * 1e9)) >>> 0,
      tier: 1, bonus: null,
      regionId: (this.world.region && this.world.region.id) || 'isle',
      zoneId: null, zoneName: null, extraRolls: 0,
      state: 'closed',
      items: [{ id: 'key', count: 1 }],
      locked: false, lockedDenyT: 0,
      searchTime: 0.45, searchT: 0, popT: 1,
      breakable: false, broken: false, keyCache: true,
    };
    ensureGlint(c);
    this.containers.push(c);
    RS.Render.spawnGlint(c.x, c.y - 14, '#ffe066');
    return c;
  };

  // Find open ground within (or beside) a camp clearing for a key stash.
  LootSystem.prototype.spawnKeyCacheNear = function (cx, cy, radius, name) {
    const world = this.world;
    const rad = Math.max(70, radius || 190);
    for (let d = 34; d <= rad; d += 16) {
      for (let a = 0; a < 20; a++) {
        const ang = a * TAU / 20 + d * 0.17;
        const x = cx + Math.cos(ang) * d, y = cy + Math.sin(ang) * d;
        if (world.isBlocked(x, y, 30)) continue;
        if (world.traps) {
          let onTrap = false;
          for (let ti = 0; ti < world.traps.length; ti++) {
            const tr = world.traps[ti];
            if (Math.hypot(x - tr.x, y - tr.y) < tr.r + 26) { onTrap = true; break; }
          }
          if (onTrap) continue;
        }
        if (!world.isDungeon && RS.World && RS.World.pathNear && RS.World.pathNear(x, y, 80)) continue;
        if (world.nearLandmark && world.nearLandmark(x, y, 80)) continue;
        let close = false;
        for (let i = 0; i < this.containers.length; i++) {
          const c = this.containers[i];
          if (Math.hypot(c.x - x, c.y - y) < 52) { close = true; break; }
        }
        if (close) continue;
        return this.spawnKeyCache(x, y, name);
      }
    }
    return this.spawnKeyCache(cx, cy, name);
  };

  LootSystem.prototype.spawnEventChest = function (x, y, name, tier) {
    const t = U.clamp(tier || 3, 1, 4);
    const items = rollFromTable(t, 4, Math.random, null);
    const tPick = Math.random() < 0.45 ? 'tele_gate' : 'tele_shrine';
    if (RS.ITEMS && RS.ITEMS[tPick]) mergeStack(items, tPick, 1);
    if (RS.ITEMS && RS.ITEMS.soul_gem) mergeStack(items, 'soul_gem', 1);
    const c = {
      type: 'chest', name: name || 'Starfall Chest', icon: 'chest',
      x: x, y: y, w: 36, h: 36, r: 22, solid: false,
      seed: (Math.floor(Math.random() * 1e9)) >>> 0,
      tier: t, state: 'closed', items: items,
      searchTime: 0.7, searchT: 0, popT: 1,
    };
    ensureGlint(c);
    this.containers.push(c);
    if (RS.Render) {
      RS.Render.spawnSparks(c.x, c.y - 6, 20, c.glintColor || '#ffd966');
      RS.Render.spawnGlint(c.x, c.y - 16, c.glintColor || '#ffd966');
    }
    return c;
  };

  LootSystem.prototype.onEnemyDeath = function (enemy) {
    if (RS.Wilderness && RS.Wilderness.onEnemyDeath) RS.Wilderness.onEnemyDeath(enemy, this);
    if (enemy && enemy.isRivalRaider) {
      if (enemy._raiderDropSpawned) return;
      if (enemy._raiderDropItems && enemy._raiderDropItems.length) {
        enemy._raiderDropSpawned = true;
        this._spawnDrop(enemy.x, enemy.y, enemy._raiderDropItems, Math.min(4, enemy.gearTier || 2), enemy._raiderDropName || 'Rival Raider Pack');
        return;
      }
    }
    if (!enemy || !enemy.dropLoot) return;
    let items = enemy.dropLoot.items;
    if (!items) items = rollEnemyDrop(enemy);
    const boss = !!(enemy.def && enemy.def.boss);
    const rank = enemy.rank || (boss ? 'boss' : 'normal');
    // Iron Keys: champions and bosses always carry one, elites often do.
    const keyChance = (rank === 'boss' || rank === 'champion') ? 1 : (rank === 'elite' ? 0.45 : 0);
    if (keyChance > 0 && Math.random() < keyChance) {
      mergeStack(items, 'key', 1);
      enemy.dropLoot.keyDropped = true;
    }
    if (RS.Mounts && RS.Mounts.rollMountDrop) {
      const mDrop = RS.Mounts.rollMountDrop(enemy);
      if (mDrop && RS.ITEMS && RS.ITEMS[mDrop]) {
        mergeStack(items, mDrop, 1);
        RS.Render.spawnFloat('MOUNT TOKEN: ' + RS.ITEMS[mDrop].name.toUpperCase(), enemy.x, enemy.y - 64, '#ffd86b', 14);
      }
    }
    // Achievement Diary coin drop bonus + Clue Scroll Treasure Trail drops
    if (RS.Collection) {
      const _dp = RS.Collection.getDiaryPerks ? RS.Collection.getDiaryPerks() : null;
      if (_dp && _dp.coinMul > 0) {
        for (let ci = 0; ci < items.length; ci++) {
          if (items[ci].id === 'coins') items[ci].count = Math.max(1, Math.round(items[ci].count * (1 + _dp.coinMul)));
        }
      }
      if (RS.Collection.rollClueDrop) {
        const _clueId = RS.Collection.rollClueDrop(enemy, this.world);
        if (_clueId && RS.ITEMS && RS.ITEMS[_clueId]) {
          mergeStack(items, _clueId, 1);
          RS.Render.spawnFloat('CLUE SCROLL!', enemy.x, enemy.y - 68, '#ffcf40', 14);
        }
      }
    }
    // Boss unique drops & collection-log recording
    if (boss && enemy.def) {
      const uniques = enemy.def.uniqueDrops || [];
      const uniquesAdded = [];
      // 31personal-boss-pickup-count: per-kill budget of collection-log units
      // already credited at death for genuine personal boss kills. After the
      // physical pile items settle (incl. socket/veil post-processing) each
      // budget unit is stamped onto a matching pile stack as `_pc`, so pickup
      // suppresses the duplicate discovery credit for exactly those units
      // (proportionally, per unit) instead of suppressing the item id broadly.
      // Unassisted NPC kills never fill this budget, keeping PR433's real
      // pickup credit (0 -> 1) untouched.
      let _pcBudget = null;
      const isRaidBoss = !!enemy.def.raidBoss;
      const deepFloor = (this.world && this.world.isDungeon) ? (this.world.floorIndex || 1) : 1;
      if (uniques.length) {
        const dropChance = isRaidBoss ? 1.0 : (deepFloor >= 3 ? 0.65 : 0.42);
        if (Math.random() < dropChance) {
          // 31npc-boss-unique-credit: personal boss-log/collection credit only
          // on genuine player participation. An unassisted NPC-only kill still
          // spawns the physical unique pile, but the durable personal record
          // must not fire on death alone; a real pickup later records global
          // discovery once via RaidInventory.add -> Collection.onItemLooted.
          const _personalBossKill = !enemy._unassistedNpcKill;
          const picked = uniques[Math.floor(Math.random() * uniques.length)];
          if (RS.ITEMS && RS.ITEMS[picked]) {
            mergeStack(items, picked, 1);
            uniquesAdded.push(picked);
            if (_personalBossKill && RS.Save && RS.Save.recordBossDrop) RS.Save.recordBossDrop(enemy.kind, picked, 1);
            if (_personalBossKill && RS.Collection && RS.Collection.recordItem) {
              RS.Collection.recordItem(picked, 'boss_' + enemy.kind, 1);
              if (_personalBossKill) {
                _pcBudget = _pcBudget || Object.create(null);
                const _b = _pcBaseId(picked);
                _pcBudget[_b] = (_pcBudget[_b] || 0) + 1;
              }
            }
            RS.Render.spawnFloat('UNIQUE: ' + RS.ITEMS[picked].name.toUpperCase(), enemy.x, enemy.y - 54, '#ffcf40', 15);
          }
          // Endgame raid bosses have a 25% chance to drop a second distinct unique!
          if (isRaidBoss && uniques.length > 1 && Math.random() < 0.25) {
            const others = uniques.filter(function (u) { return u !== picked; });
            const extra = others[Math.floor(Math.random() * others.length)];
            if (extra && RS.ITEMS && RS.ITEMS[extra]) {
              mergeStack(items, extra, 1);
              uniquesAdded.push(extra);
              if (_personalBossKill && RS.Save && RS.Save.recordBossDrop) RS.Save.recordBossDrop(enemy.kind, extra, 1);
              if (_personalBossKill && RS.Collection && RS.Collection.recordItem) {
                RS.Collection.recordItem(extra, 'boss_' + enemy.kind, 1);
                if (_personalBossKill) {
                  _pcBudget = _pcBudget || Object.create(null);
                  const _b = _pcBaseId(extra);
                  _pcBudget[_b] = (_pcBudget[_b] || 0) + 1;
                }
              }
            }
          }
        }
      }
      // Boss uniques are appended after rollBossDrop's socket/veil pass, so run it on them now.
      postProcessAddedGear(items, uniquesAdded, 4, Math.random, true);
      // Stamp the death-time credited units onto the physical pile stacks,
      // proportionally per unit: a merged/stacked entry holding more units
      // than were credited only tags the credited amount, and any untagged
      // remainder still earns its real discovery credit on pickup.
      if (_pcBudget) {
        for (let pi = 0; pi < items.length; pi++) {
          const _base = _pcBaseId(items[pi].id);
          const _have = _pcBudget[_base] || 0;
          if (_have <= 0) continue;
          const _take = Math.min(_have, items[pi].count);
          items[pi]._pc = (items[pi]._pc || 0) + _take;
          _pcBudget[_base] = _have - _take;
        }
      }
      // Bottom-floor dungeon bosses drop Endgame Raid Keys to unlock Uber Raids
      if (this.world && this.world.isDungeon && !this.world.isRaid && this.world.isBottomFloor) {
        const rkChance = deepFloor >= 3 ? 1.0 : 0.65;
        if (Math.random() < rkChance) {
          const kind = this.world.kind || 'cave';
          const rkId = kind === 'tower' ? 'spire_raid_key'
            : (kind === 'mine' ? 'forge_raid_key'
            : (kind === 'crypt' ? 'abyssal_seal_key'
            : (Math.random() < 0.5 ? 'spire_raid_key' : 'forge_raid_key')));
          if (RS.ITEMS && RS.ITEMS[rkId]) {
            mergeStack(items, rkId, 1);
            RS.Render.spawnFloat('+1 ' + RS.ITEMS[rkId].name.toUpperCase(), enemy.x, enemy.y - 76, '#ff8cff', 14);
          }
        }
      }
    }
    if (RS.Enchanting && RS.Enchanting.maybeAddBlueprintDrop) {
      const bpDrop = RS.Enchanting.maybeAddBlueprintDrop(items, {
        tier: enemy.lootTier || 1,
        isBoss: boss,
        isRaidBoss: !!(enemy.def && enemy.def.raidBoss),
        isChampion: rank === 'champion',
        isElite: rank === 'elite',
      });
      if (bpDrop) {
        RS.Render.spawnFloat('BLUEPRINT: ' + bpDrop.item.name.toUpperCase(), enemy.x, enemy.y - 68, '#7ff0ff', 14);
      }
    }
    const isSuperunique = !!(enemy.isSuperunique && RS.Bosses && RS.Bosses.enhanceRareLoot && RS.Bosses.enhanceRareLoot(enemy, items));
    // Canonical authored regional lair bosses (<regionId>-boss lairs with an
    // authored lair.name) surface their approved identity on the visible
    // opened-spoils badge, matching the combat HUD displayName; every other
    // boss (legacy lairs, dungeon bosses, ordinary mobs) keeps its native
    // base name, so older records and non-regional drops are unchanged.
    const spoilsName = (boss && enemy.lair && enemy.lair.name && typeof enemy.lair.id === 'string' && /-boss$/.test(enemy.lair.id))
      ? enemy.displayName() : enemy.def.name;
    if (items.length) {
      const c = {
        type: 'drop', name: boss ? spoilsName + ' Spoils' : (isSuperunique ? enemy.displayName() + "'s Hoard" : 'Remains Pile'), icon: 'pile',
        x: enemy.x, y: enemy.y, w: 30, h: 30, r: 16, solid: false,
        seed: (Math.floor(Math.random() * 1e9)) >>> 0,
        tier: enemy.lootTier || 1,
        state: 'closed',
        items: items,
        searchTime: DROP_SEARCH_TIME,
        searchT: 0,
        popT: 1,
        drop: true,
        bossDrop: boss || isSuperunique,
      };
      ensureGlint(c);
      this.containers.push(c);
      if (RS.Juice && RS.Juice.onItemDrop) RS.Juice.onItemDrop(c.x, c.y, items, { boss: !!boss });
      if (boss) {
        RS.Render.spawnSparks(c.x, c.y - 4, 22, c.glintColor || '#ffcf40');
        RS.Render.spawnGlint(c.x, c.y - 16, c.glintColor || '#ffcf40');
        RS.Render.spawnGlint(c.x + 14, c.y - 6, c.glintColor || '#ffcf40');
      } else if ((c.glintRank || 0) >= 2) {
        const col = c.glintColor || '#ffb066';
        RS.Render.spawnSparks(c.x, c.y - 4, 10, col);
        RS.Render.spawnGlint(c.x, c.y - 12, col);
      }
    }
    // Clearing a camp (every member down) uncovers a hidden key stash at the
    // camp once per raid. Boss lairs drop their key on the boss instead.
    const camp = enemy.camp;
    if (camp && !camp.isBoss && !camp.keyClaimed && camp.aliveCount() === 0) {
      camp.keyClaimed = true;
      this.spawnKeyCacheNear(camp.x, camp.y, camp.radius, camp.name + ' Key Stash');
    }
    // 34adv #18: the secret vault's branch cache stays sealed until its exact
    // guardian camp (the risk lane's gallery roster) is fully wiped. No key,
    // no brute force — only the guardian's fall opens it.
    const br = this.world && this.world.branchRoutes;
    if (br && br.risk && camp && camp.id === br.risk.guardianCampId && camp.aliveCount() === 0) {
      const cs = this.containers;
      for (let i = 0; i < cs.length; i++) {
        const c = cs[i];
        if (c.branchTreasure && c.guardianCampId === camp.id && c.branchTreasureId === br.risk.treasureId && c.locked) {
          c.locked = false;
          RS.Render.spawnSparks(c.x, c.y - 4, 18, '#ffd166');
          RS.Render.spawnGlint(c.x, c.y - 16, '#ffd166');
          RS.Render.spawnFloat('BRANCH CACHE UNSEALED', c.x, c.y - 40, '#ffd166', 13);
        }
      }
    }
  };

  // --- persistent Wilderness death-pile conservation
  // A pile materialized from Save (c.wildernessPileId) mirrors the persisted
  // profile: every successful player take must commit the exact post-mutation
  // remainder (or the deletion) through the real Save in ONE write and verify
  // the read-back before any success/pickup/collection effect fires. Any
  // failure (stale pile, short pack credit, silent Save no-op, storage
  // refusal) rolls back the full Save profile, raid pack and pile, leaving
  // storage and runtime untouched. A persistent pile NEVER falls back to the
  // ordinary path: a missing Save service, missing saved pile or a runtime
  // container that no longer matches the persisted profile is refused (0)
  // before any mutation, so a stale second object can never re-award or
  // duplicate claimed loot. Collection credit fires inside the transaction
  // (its Save write defers into the single commit and rolls back with the
  // profile on abort); visible pickup feedback stays strictly post-commit.
  // Ordinary (non-persistent) containers keep the plain paths below, unchanged.
  function _pileStackTotal(items, id) {
    let n = 0;
    for (let i = 0; i < items.length; i++) if (items[i].id === id) n += items[i].count;
    return n;
  }

  function _pileItemsEqual(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i].id !== b[i].id || a[i].count !== b[i].count) return false;
    }
    return true;
  }

  LootSystem.prototype._durablePile = function (c) {
    return !!(c && c.wildernessPileId && RS.Save && RS.Save.data &&
      RS.Save.getWildernessPiles && RS.Save.updateWildernessPile &&
      RS.Save.removeWildernessPile && RS.Save.txBegin && RS.Save.txCommit &&
      RS.Save.txAbort);
  };

  LootSystem.prototype._savedPile = function (id) {
    const piles = RS.Save.getWildernessPiles() || [];
    for (let i = 0; i < piles.length; i++) if (piles[i].id === id) return piles[i];
    return null;
  };

  // Persistent-pile validation gate, checked BEFORE any mutation: the pile
  // must resolve through the real Save service and the runtime container must
  // still match the persisted profile exactly (item identity, counts, order).
  // A stale runtime object (another raid already claimed from the same saved
  // pile, or the profile diverged) mismatches and is refused instead of
  // silently re-awarding loot through the ordinary path.
  LootSystem.prototype._durablePileReady = function (c) {
    if (!this._durablePile(c)) return false; // Save services absent: fail closed
    const sp = this._savedPile(c.wildernessPileId);
    if (!sp) return false; // saved pile missing/removed: stale runtime object
    return _pileItemsEqual(c.items, sp.items);
  };

  // Runs ONE durable take operation on a persistent pile inside an actual
  // Save transaction: txBegin snapshots the whole profile and defers every
  // write, the exact post-mutation remainder (or deletion) is applied and
  // read-back verified before txCommit performs the single real write, and
  // txCommit's true success gates all feedback. Any failure (short pack
  // credit, silent Save no-op, storage refusal) txAborts the full profile
  // and rolls back the raid pack and pile, leaving storage untouched.
  // Returns the credited total, or 0 when the operation aborted (nothing
  // persisted, no effects).
  LootSystem.prototype._durableTake = function (c, mutate) {
    const self = this;
    const pileId = c.wildernessPileId;
    if (!this._savedPile(pileId)) return 0; // stale/invalid pile: never durable
    const invBefore = this.inv._snapshot();
    const pileBefore = c.items.map(function (s) { return { id: s.id, count: s.count }; });
    const touched = [];
    // Collection credit fires inside inv.add. The REAL collection recording
    // must run inside the open transaction so its Save write defers into the
    // single commit write (and txAbort rolls the collection data back with
    // the profile). A cue-only failure (e.g. toast DOM unavailable) must not
    // corrupt the durable transaction; recordItem records data before any
    // cue fires, so data integrity is never at risk.
    const realColl = RS.Collection;
    if (realColl && typeof realColl.onItemLooted === 'function') {
      const collProxy = Object.create(realColl);
      collProxy.onItemLooted = function (id, b, n) {
        try { realColl.onItemLooted(id, b, n); } catch (e) { /* cue-only failure */ }
      };
      RS.Collection = collProxy;
    }
    const rollbackRuntime = function () {
      RS.Collection = realColl;
      self.inv._restore(invBefore);
      c.items.length = 0;
      for (let i = 0; i < pileBefore.length; i++) {
        c.items.push({ id: pileBefore[i].id, count: pileBefore[i].count });
      }
    };
    const abort = function () {
      RS.Save.txAbort();
      rollbackRuntime();
    };
    let added = 0;
    RS.Save.txBegin();
    try {
      added = mutate(touched) | 0;
      if (added <= 0) {
        abort();
        if (c.items.length === 0) c.state = 'empty';
        return 0;
      }
      // Exact pack credit: reject short/missing credit injections.
      for (let i = 0; i < touched.length; i++) {
        if (_pileStackTotal(this.inv.items, touched[i].id) -
            _pileStackTotal(invBefore.items, touched[i].id) !== touched[i].added) {
          abort();
          return 0;
        }
      }
      // Exact post-mutation remainder or deletion (writes deferred by tx).
      if (c.items.length === 0) RS.Save.removeWildernessPile(pileId);
      else RS.Save.updateWildernessPile(pileId, c.items);
      // Read-back verification of the profile before the single write: a
      // silent no-op update/remove never reaches the verified remainder.
      const ok = c.items.length === 0
        ? !this._savedPile(pileId)
        : _pileItemsEqual((this._savedPile(pileId) || {}).items, c.items);
      if (!ok) { abort(); return 0; }
      // One real write; txCommit returns true only if storage accepted it.
      if (!RS.Save.txCommit()) { abort(); return 0; }
    } catch (err) {
      try { RS.Save.txAbort(); } catch (e2) { /* tx already closed */ }
      RS.Collection = realColl;
      rollbackRuntime();
      return 0;
    }
    RS.Collection = realColl;
    // Commit succeeded: visible pickup feedback fires exactly once, now.
    if (c.items.length === 0) c.state = 'empty';
    RS.Audio.pickup();
    if (this.onLoot) this.onLoot('take');
    return added;
  };

  LootSystem.prototype._durableSingleTake = function (c, index) {
    const self = this;
    const stack = c.items[index];
    const fit = this.inv.maxFit(stack.id, stack.count);
    if (fit <= 0) return 0; // no fit: no mutation, no write
    return this._durableTake(c, function (touched) {
      const added = self.inv.add(stack.id, fit);
      if (added <= 0) return 0;
      touched.push({ id: stack.id, added: added });
      stack.count -= added;
      if (stack.count <= 0) c.items.splice(index, 1);
      return added;
    });
  };

  LootSystem.prototype._durableTakeAll = function (c) {
    const self = this;
    return this._durableTake(c, function (touched) {
      let sum = 0;
      for (let i = c.items.length - 1; i >= 0; i--) {
        const stack = c.items[i];
        const fit = self.inv.maxFit(stack.id, stack.count);
        if (fit <= 0) continue; // partial stacks stay behind
        const added = self.inv.add(stack.id, fit);
        if (added > 0) {
          touched.push({ id: stack.id, added: added });
          stack.count -= added;
          sum += added;
          if (stack.count <= 0) c.items.splice(i, 1);
        }
      }
      return sum;
    });
  };

  // --- container looting
  // Both pickup actions claim the same single casket. Inventory.add also
  // records collection credit, so run it inside the claim transaction.
  function takeVaultCasket(loot, c) {
    const save = RS.Save;
    const stack = c.items[0];
    if (!save || !save.getRegionalVault || !save.setRegionalVaultFlag ||
        !save.txOpen || !save.txBegin || !save.txCommit || !save.txAbort || save.txOpen()) return 0;
    if (c.locked || c.items.length !== 1 || !stack || stack.id !== 'casket_easy' || stack.count !== 1) return 0;
    const vault = save.getRegionalVault(c.regionId);
    if (!vault || !vault.unlocked || vault.looted || loot.inv.maxFit(stack.id, 1) < 1) return 0;

    const before = loot.inv._snapshot();
    let committed = false;
    save.txBegin();
    try {
      if (loot.inv.add(stack.id, 1) !== 1 ||
          _pileStackTotal(loot.inv.items, stack.id) !== _pileStackTotal(before.items, stack.id) + 1) return 0;
      save.setRegionalVaultFlag(c.regionId, 'looted', true, true);
      const claimed = save.getRegionalVault(c.regionId);
      if (!claimed || !claimed.looted) return 0;
      committed = save.txCommit() === true;
    } catch (err) {
      return 0;
    } finally {
      if (!committed) {
        save.txAbort();
        loot.inv._restore(before);
      }
    }
    if (!committed) return 0;
    c.items.length = 0;
    c.state = 'empty';
    finishContainerTake(loot);
    return 1;
  }

  function finishContainerTake(loot) {
    RS.Audio.pickup();
    if (loot.onLoot) loot.onLoot('take');
  }

  // Only the spawning pact holds the receipt reader. Neither public loot
  // callbacks nor an edited container state can mint a transfer.
  const pactCaches = new WeakMap();
  LootSystem.prototype.bindPactCache = function (c) {
    if (!c || c.state !== 'closed' || pactCaches.has(c)) return null;
    const entry = { loot: this, world: this.world, raid: this.raid, player: this.player,
      inv: this.inv, searched: false, transferred: false };
    pactCaches.set(c, entry);
    return function () {
      if (!entry.transferred) return false;
      entry.transferred = false;
      return true;
    };
  };

  function localPactCache(loot, c, entry, drift = 0) {
    const { world, raid, player, inv } = entry;
    return loot === entry.loot && loot.world === world && loot.raid === raid &&
      loot.player === player && player.alive && loot.inv === inv && inv.player === player &&
      inv.world === world && raid.state === 'active' && !raid.outcome &&
      loot.containers === world.containers && loot.containers.includes(c) &&
      !c.locked && !c.broken && Math.hypot(player.x - c.x, player.y - c.y) <= INTERACT_REACH + drift + c.r &&
      !world.segBlocked?.(player.x, player.y, c.x, c.y);
  }

  function unitsOf(items, id) {
    return items.reduce((sum, stack) => stack.id === id ? sum + stack.count : sum, 0);
  }

  function transferStack(loot, c, stack, fit, pre) {
    const entry = pactCaches.get(c);
    if (entry && (!entry.searched || c.state !== 'opened' || !localPactCache(loot, c, entry))) return 0;
    const id = stack.id;
    const before = entry && unitsOf(loot.inv.items, id);
    const source = entry && unitsOf(c.items, id);
    const added = loot.inv.add(id, fit, pre > 0 ? { preCreditedCount: pre } : undefined);
    if (added <= 0) return 0;
    if (entry && (!Number.isSafeInteger(added) || added > fit ||
        unitsOf(loot.inv.items, id) - before !== added)) return 0;
    if (stack._pc) stack._pc = Math.max(0, stack._pc - Math.min(pre, added));
    stack.count -= added;
    if (entry && source - unitsOf(c.items, id) === added && localPactCache(loot, c, entry)) {
      entry.transferred = true;
    }
    return added;
  }

  LootSystem.prototype.takeFromContainer = function (c, index) {
    if (!c || !c.items || index < 0 || index >= c.items.length) return 0;
    if (c.verdantJournalVault) return index === 0 ? takeVaultCasket(this, c) : 0;
    if (c.wildernessPileId) {
      // Persistent pile: never falls back to the ordinary path. Fail closed
      // on missing services, missing saved pile or profile mismatch.
      if (!this._durablePileReady(c)) return 0;
      return this._durableSingleTake(c, index);
    }
    const stack = c.items[index];
    const fit = this.inv.maxFit(stack.id, stack.count);
    if (fit <= 0) return 0;
    // 31personal-boss-pickup-count: units pre-credited at boss death stay
    // physically looted but never re-counted; the tag decrements with each
    // actual take so partial takes keep the remaining provenance exact.
    // 31self-drop-collection-credit: an explicit self-drop pile (playerDropped)
    // is a round-trip of an already-acquired stack, so every unit re-taken is
    // already counted in the collection log. Suppress ordinary single-take
    // credit for the whole take; physical counts and Scavenging XP stay
    // unchanged and fresh same-ID piles plus per-pile `_pc` provenance are
    // untouched (a dropped pile is a fresh stack object and never carries `_pc`).
    const pre = c.playerDropped ? fit : Math.min(stack._pc || 0, fit);
    const added = transferStack(this, c, stack, fit, pre);
    if (added <= 0) return 0;
    if (stack.count <= 0) c.items.splice(index, 1);
    if (c.items.length === 0) c.state = 'empty';
    finishContainerTake(this);
    return added;
  };

  LootSystem.prototype.takeAllFromContainer = function (c) {
    if (!c || !c.items) return 0;
    if (c.verdantJournalVault) return takeVaultCasket(this, c);
    if (c.wildernessPileId) {
      // Persistent pile: never falls back to the ordinary path. Fail closed
      // on missing services, missing saved pile or profile mismatch.
      if (!this._durablePileReady(c)) return 0;
      return this._durableTakeAll(c);
    }
    let total = 0;
    for (let i = c.items.length - 1; i >= 0; i--) {
      const stack = c.items[i];
      const fit = this.inv.maxFit(stack.id, stack.count);
      if (fit <= 0) continue;
      // 31personal-boss-pickup-count: same per-unit provenance as the single
      // take; take-all suppresses only the pre-credited units of each stack.
      // 31self-drop-collection-credit: same self-drop suppression as the
      // single take — a playerDropped pile re-taken via Take All never re-
      // credits the collection log for units already acquired.
      const pre = c.playerDropped ? fit : Math.min(stack._pc || 0, fit);
      const added = transferStack(this, c, stack, fit, pre);
      if (added > 0) {
        total += added;
        if (stack.count <= 0) c.items.splice(i, 1);
      }
    }
    if (total > 0) finishContainerTake(this);
    if (c.items.length === 0) c.state = 'empty';
    return total;
  };

  // --- area looting (corpse/ground-pile aggregation)
  // One explicit interaction on any opened drop lists every other opened
  // ground pile the player can genuinely reach: active world only, inside
  // AREA_LOOT_RADIUS, line of sight clear (no through-wall looting). Locked
  // chests, nodes, portals, journals and shrines are never 'drop' containers,
  // so they keep their own gated flows. Eligibility is rechecked per source at
  // take time and every take delegates to the exact-count single-pile routines,
  // preserving item identity, counts and the once-per-source search rewards.
  LootSystem.prototype._areaDropEligible = function (c) {
    if (!c || c.type !== 'drop') return false;
    if (c.broken || c.portal || c.isNode || c.journal) return false;
    if (c.state !== 'opened' || !c.items || !c.items.length) return false;
    // Stale source: no longer part of the active world's container list
    // (e.g. dungeon exit swapped the world out from under the sheet).
    if (!this.containers || this.containers.indexOf(c) < 0) return false;
    const p = this.player;
    if (!p || !p.alive) return false;
    const dist = Math.hypot(c.x - p.x, c.y - p.y) - (c.r || 16);
    if (dist > AREA_LOOT_RADIUS) return false;
    // No looting through walls: reuse the combat line-of-sight test.
    if (RS.CombatUtil && RS.CombatUtil.losClear &&
        !RS.CombatUtil.losClear(this.world, p.x, p.y, c.x, c.y)) return false;
    return true;
  };

  LootSystem.prototype.nearbyAreaDrops = function () {
    const p = this.player;
    const out = [];
    if (!p || !this.containers) return out;
    for (let i = 0; i < this.containers.length; i++) {
      const c = this.containers[i];
      if (!this._areaDropEligible(c)) continue;
      out.push({ c: c, d: Math.hypot(c.x - p.x, c.y - p.y) });
    }
    out.sort(function (a, b) { return a.d - b.d; });
    return out.map(function (e) { return e.c; });
  };

  // Area search batch: when a search on a corpse/ground pile completes, every
  // OTHER genuinely nearby closed drop pile is searched through the same native
  // completion path (completeSearch), so one explicit interaction covers the
  // immediate surroundings without a second manual search per pile. Each
  // candidate is rechecked here — drop type only (never chests/nodes/portals/
  // journals/shrines), still closed with contents, inside AREA_LOOT_RADIUS,
  // line of sight clear, player alive and the pile still part of the current
  // world's container list. Opened piles are aggregated by the UI, never
  // re-searched, so Scavenging XP and the loot callbacks fire exactly once per
  // genuine source and never again on reopen or partial pickup.
  LootSystem.prototype._areaSearchTargets = function () {
    const p = this.player;
    const out = [];
    if (!p || !p.alive || !this.containers) return out;
    for (let i = 0; i < this.containers.length; i++) {
      const c = this.containers[i];
      if (!c || c.type !== 'drop') continue;
      if (c.broken || c.portal || c.isNode || c.journal || c.shrine || c.cursedShrine) continue;
      if (c.locked || c.state !== 'closed') continue;
      if (!c.items || !c.items.length) continue;
      const edgeDist = Math.hypot(c.x - p.x, c.y - p.y) - (c.r || 16);
      if (edgeDist > AREA_LOOT_RADIUS) continue;
      // No searching through walls: same LOS test the take-time gate uses.
      if (RS.CombatUtil && RS.CombatUtil.losClear &&
          !RS.CombatUtil.losClear(this.world, p.x, p.y, c.x, c.y)) continue;
      out.push(c);
    }
    return out;
  };

  // Non-recursive area completion helper shared by fresh searches (inside
  // completeSearch) and explicit reopen interactions (tryInteract's opened
  // branch), so both paths use identical eligibility and native completion
  // semantics. Each nested completeSearch re-scans and rechecks closed state,
  // so no pile is ever completed or rewarded twice.
  LootSystem.prototype._searchAreaBatch = function () {
    const batch = this._areaSearchTargets();
    for (let i = 0; i < batch.length; i++) {
      if (batch[i].state === 'closed') this.completeSearch(batch[i]);
    }
  };

  LootSystem.prototype.takeFromAreaDrop = function (c, index) {
    if (!this._areaDropEligible(c)) return 0;
    return this.takeFromContainer(c, index);
  };

  LootSystem.prototype.takeAllFromAreaDrop = function (c) {
    if (!this._areaDropEligible(c)) return 0;
    return this.takeAllFromContainer(c);
  };

  // 31area-loot-visible-priority: ordinary nearby Take All follows the SAME
  // visible global row order the loot sheet shows (rarity > tier > per-unit
  // catalog value, stable source/stack ties) instead of distance then
  // reverse-stack order, so a capacity-limited pack keeps the first eligible
  // high-value visible item and only falls to lower items when a higher one
  // genuinely cannot fit. Every transfer rechecks real native eligibility
  // (range/LOS/stale/alive), captures exact source/stack references, dedupes
  // supplied source identities, re-finds the exact current stack index and
  // delegates to the real inv.add with the same per-unit precredit/self-drop
  // suppression as single take; source arrays are never reordered and the
  // non-area container path is untouched. Durable Wilderness piles keep their
  // original per-source atomic transaction (native persisted deletion and
  // rollback) — they are claimed whole at their visible position, never split.
  LootSystem.prototype.takeAllFromAreaDrops = function (list) {
    let ordinaryTotal = 0, specialTotal = 0;
    const supplied = list || this.nearbyAreaDrops();
    const srcs = [];
    for (let i = 0; i < supplied.length; i++) {
      const c = supplied[i];
      if (c && srcs.indexOf(c) < 0) srcs.push(c);
    }
    const cmp = (RS.LootUI && RS.LootUI.compareLootRows) || null;
    const flat = [];
    for (let s = 0; s < srcs.length; s++) {
      const src = srcs[s];
      if (!src || !src.items) continue;
      for (let i = 0; i < src.items.length; i++) {
        // Unknown item ids never render a row, so they never take either.
        if (RS.ITEMS[src.items[i].id]) flat.push({ src: src, stack: src.items[i], si: s, i: i });
      }
    }
    if (cmp) {
      flat.sort(function (x, y) {
        return cmp(x.stack, y.stack, x.i, y.i, x.si, y.si);
      });
    }
    const specialDone = new Set();
    for (let k = 0; k < flat.length; k++) {
      const src = flat[k].src, stack = flat[k].stack;
      if (src.wildernessPileId || src.verdantJournalVault) {
        // Atomic claims handle their own state and feedback after commit.
        if (specialDone.has(src)) continue;
        specialDone.add(src);
        specialTotal += this.takeAllFromAreaDrop(src);
        continue;
      }
      if (!this._areaDropEligible(src)) continue; // range/LOS/stale/alive/state
      const idx = src.items.indexOf(stack); // exact current index after splices
      if (idx < 0 || src.items[idx] !== stack) continue;
      const fit = this.inv.maxFit(stack.id, stack.count);
      if (fit <= 0) continue; // cannot fit: fall through to lower eligible items
      // 31personal-boss-pickup-count / 31self-drop-collection-credit: same
      // per-unit provenance as single take — suppress only pre-credited units.
      const pre = src.playerDropped ? fit : Math.min(stack._pc || 0, fit);
      const added = this.inv.add(stack.id, fit, pre > 0 ? { preCreditedCount: pre } : undefined);
      if (added <= 0) continue;
      if (stack._pc) stack._pc = Math.max(0, stack._pc - Math.min(pre, added));
      stack.count -= added;
      ordinaryTotal += added;
      if (stack.count <= 0) src.items.splice(idx, 1);
      if (src.items.length === 0) src.state = 'empty';
    }
    if (ordinaryTotal > 0) finishContainerTake(this);
    return ordinaryTotal + specialTotal;
  };

  // --- backpack management
  LootSystem.prototype.dropStack = function (index) {
    if (index < 0 || index >= this.inv.items.length) return null;
    const removed = this.inv.items[index];
    const def = RS.ITEMS[removed.id];
    const p = this.player;
    const world = this.world;
    let x = p.x, y = p.y;
    if (world && world.isBlocked) {
      const base = (typeof p.angle === 'number') ? p.angle : 0;
      // Prefer the ground just behind the player, with side/forward fallbacks.
      // Same native LOS authority as drop recovery (_dropLosBlocked):
      // never place a self-drop where the player could not search it back.
      const losBlocked = function (tx, ty) {
        return !!(RS.CombatUtil && RS.CombatUtil.losClear &&
          !RS.CombatUtil.losClear(world, p.x, p.y, tx, ty));
      };
      const tries = [
        [base + Math.PI, 52],
        [base + Math.PI + 0.55, 52],
        [base + Math.PI - 0.55, 52],
        [base + Math.PI / 2, 48],
        [base - Math.PI / 2, 48],
        [base, 44],
        [base + Math.PI, 34]
      ];
      let placed = false;
      for (let i = 0; i < tries.length; i++) {
        const tx = p.x + Math.cos(tries[i][0]) * tries[i][1];
        const ty = p.y + Math.sin(tries[i][0]) * tries[i][1];
        if (!world.isBlocked(tx, ty, 14) && !losBlocked(tx, ty)) { x = tx; y = ty; placed = true; break; }
      }
      // Last same-side resort: the actor's own point (trivially reachable).
      if (!placed && !losBlocked(p.x, p.y)) { x = p.x; y = p.y; placed = true; }
      // No legal endpoint: decline the drop without touching the pack.
      if (!placed) return null;
    }
    // Atomic self-drop: consume the exact stack only if the pile really
    // lands; roll back any newly inserted container on phantom/no-op/throw.
    const pack = this.inv.items;
    const containersBefore = this.containers.length;
    pack.splice(index, 1);
    let spawned = null;
    try {
      spawned = this._spawnDrop(x, y, [{ id: removed.id, count: removed.count }], 1, 'Dropped ' + ((def && def.name) || removed.id), true);
    } catch (e) {
      spawned = null;
    }
    const landed = !!spawned && this.containers.length === containersBefore + 1 &&
      this.containers[this.containers.length - 1] === spawned &&
      spawned.items && spawned.items.length === 1 &&
      spawned.items[0].id === removed.id && spawned.items[0].count === removed.count;
    if (!landed) {
      // Roll back only actual newly inserted items, restore exact pack slot.
      while (this.containers.length > containersBefore) this.containers.pop();
      pack.splice(index, 0, removed);
      return null;
    }
    if (RS.Render && RS.Render.spawnFloat) RS.Render.spawnFloat('DROPPED', p.x, p.y - 34, '#ffd166', 12);
    RS.Audio.drop();
    return removed;
  };

  LootSystem.prototype._consumeFrom = function (where, index, id) {
    const list = where === 'loadout' ? this.inv.consumables : this.inv.items;
    const st = list[index];
    if (!st || st.id !== id) return false;
    st.count -= 1;
    if (st.count <= 0) list.splice(index, 1);
    return true;
  };

  // Use a consumable (poultice / salve / tonic / mana draught / rune) from
  // the loadout supply or the backpack.
  LootSystem.prototype.useItem = function (where, index) {
    const list = where === 'loadout' ? this.inv.consumables : this.inv.items;
    const st = list[index];
    if (!st) return { ok: false, msg: 'Missing item' };
    const def = RS.ITEMS[st.id];
    if (!def) return { ok: false, msg: 'Unknown item' };
    const p = this.player;
    if (!p.alive) return { ok: false, msg: 'Down' };
    if (def.cat === 'consumable' && def.teleport && RS.WorldLife && RS.WorldLife.useTeleportTab) {
      const res = RS.WorldLife.useTeleportTab(def.teleport);
      if (res && res.ok) this._consumeFrom(where, index, st.id);
      return res || { ok: false, msg: 'Cannot teleport' };
    }
    if (def.cat === 'consumable' && (def.heal || def.restoreMana || def.restorePrayer || def.restoreStamina)) {
      const needHp = !!(def.heal && p.hp < p.maxHp);
      const needMana = !!(def.restoreMana && p.mana < p.manaMax);
      const needPrayer = !!(def.restorePrayer && p.maxPrayer && p.prayer < p.maxPrayer);
      const needStam = !!(def.restoreStamina && p.maxStamina && p.stamina < p.maxStamina);
      if (!needHp && !needMana && !needPrayer && !needStam) {
        return { ok: false, msg: 'Already full' };
      }
      const healPerks = (RS.Enchanting && RS.Enchanting.getPerks) ? RS.Enchanting.getPerks() : null;
      const potency = 1 + ((healPerks && healPerks.healPotency) || 0);
      const healed = def.heal ? p.heal(Math.round(def.heal * potency)) : 0;
      const restoredMana = def.restoreMana ? p.restoreMana(Math.round(def.restoreMana * potency)) : 0;
      let restoredPrayer = 0;
      if (def.restorePrayer && p.maxPrayer) {
        const beforeP = p.prayer;
        p.prayer = Math.min(p.maxPrayer, p.prayer + def.restorePrayer);
        restoredPrayer = Math.round(p.prayer - beforeP);
      }
      let restoredStam = 0;
      if (def.restoreStamina && p.maxStamina) {
        const beforeS = p.stamina;
        p.stamina = Math.min(p.maxStamina, p.stamina + def.restoreStamina);
        p.exhausted = false;
        restoredStam = Math.round(p.stamina - beforeS);
      }
      this._consumeFrom(where, index, st.id);
      this.healCd = 0.45;
      if (healed > 0) {
        RS.Render.spawnFloat('+' + healed, p.x, p.y - 28, '#6fe8ab', 15);
        RS.Audio.heal();
      }
      if (restoredMana > 0) {
        RS.Render.spawnFloat('+' + restoredMana + ' MANA', p.x, p.y - (healed > 0 ? 44 : 28), '#9fd0ff', 14);
        RS.Render.spawnSparks(p.x, p.y - 6, 6, '#9fd0ff');
        if (healed <= 0) RS.Audio.mana();
      }
      if (restoredPrayer > 0) {
        RS.Render.spawnFloat('+' + restoredPrayer + ' PRAYER', p.x, p.y - 44, '#ffe28a', 13);
        if (healed <= 0 && restoredMana <= 0) RS.Audio.mana();
      }
      if (restoredStam > 0 && healed <= 0) {
        RS.Render.spawnFloat('+STAMINA', p.x, p.y - 28, '#7fc8ff', 13);
        RS.Audio.heal();
      }
      return { ok: true, msg: 'Used ' + def.name };
    }
    return { ok: false, msg: 'Cannot use' };
  };

  // ------------------------------------------------------ Veilbound: Field Rune Reclamation
  // Salvage ritual: sacrifice one SPARE ordinary identified weapon/body-gear
  // stack (exactly one item off the stack) plus one Nature Rune from the raid
  // pack and receive exactly one real craft material back — the native metal
  // salvage family output for that gear's tier (order 1-2 scrap metal, order
  // 3+ runesteel plate where the family natively supports it), always worth
  // strictly less than the gear surrendered. No GP, no XP, no collection/diary
  // credit, no Save edits: the material is crafted salvage, never discovered loot.
  //
  // Conservative deny list (any single hit blocks with nothing consumed):
  //   - raid state !== 'active' (extracted / mia / killed are terminal)
  //   - index out of range, or expectedId !== the stack id (stale render /
  //     double tap after the stack moved or vanished)
  //   - unidentified (unid__ veil), affix variant (~), unique / boss-unique /
  //     quest gear, tempered or enchanted (Save state), gem-socketed gear
  //   - non gear (cat not weapon/armor) and ammo
  //   - leather / robe families — only the native metal salvage family refines
  //     into ore/plate, so anything else is refused rather than improvised
  //   - output material missing, or not worth less than the gear given up
  //   - no Nature Rune in the pack, or the pack cannot fit the output
  //     (a silently short add rolls the whole ritual back, stack refs intact)
  // A spare stack duplicating a worn gear id is still spare — the worn piece
  // lives in gearIds, never in items — so it may be reclaimed; the worn stack
  // is untouched.
  const RECLAIM_NATURE_RUNE = 'rune_nature';
  const RECLAIM_RARITY_ORDER = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5 };

  // Mirror of the crafting salvage tier rules (family + order) without touching
  // crafting's private tierInfo: tier meta first, else weapon kind / rarity.
  LootSystem.prototype._reclaimOutput = function (def) {
    if (!def || !RS.ITEMS) return null;
    const t = (def.tier && RS.TIERS && RS.TIERS[def.tier]) ? RS.TIERS[def.tier] : null;
    const family = t ? t.family : (def.kind === 'magic' ? 'robe' : (def.kind === 'ranged' ? 'leather' : 'metal'));
    if (family !== 'metal') return null;
    const order = t ? (t.order || 1) : (RECLAIM_RARITY_ORDER[def.rarity] || 1);
    // Native metal-salvage support for the single-material ritual: order 1-2
    // refines to scrap metal (the sword/iron case), order 3+ to runesteel plate
    // where the family natively yields it (order 4 only for heavy gear, the
    // native alloy_plate gate). Order 6+ natively returns runite-tier output
    // outside the ritual's scrap/plate set — refuse rather than improvise.
    let matId = null;
    if (order <= 2) matId = 'scrap_metal';
    else if (order === 3 || order === 5) matId = 'alloy_plate';
    else if (order === 4) {
      const heavy = def.cat === 'weapon' || def.slot === 'body' || def.slot === 'legs' || def.slot === 'shield';
      if (heavy) matId = 'alloy_plate';
    }
    if (!matId) return null;
    const matDef = RS.ITEMS[matId];
    if (!matDef) return null;
    // Ritual output must be worth strictly less than the sacrifice it replaces.
    if (!(Number(matDef.value) < Number(def.value))) return null;
    return { matId: matId, matDef: matDef, order: order, family: family };
  };

  // Pure preflight for the Pack UI (button state + confirm text). Never mutates.
  LootSystem.prototype.reclaimPackCheck = function (index, expectedId) {
    const deny = (reason) => ({ ok: false, reason: reason });
    const inv = this.inv;
    if (!inv) return deny('No raid pack');
    // Dead or missing player refuses before any mutation, even while the raid
    // object still reports active (death does not always end the raid state).
    if (!this.player || !this.player.alive) return deny('Only the living can reclaim at the veil');
    if (!this.raid || this.raid.state !== 'active') return deny('Reclamation only works mid-raid');
    const i = index;
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= inv.items.length) return deny('No item in that pack slot');
    const st = inv.items[i];
    if (!st || typeof st.id !== 'string' || !(st.count >= 1)) return deny('No item in that pack slot');
    if (typeof expectedId !== 'string' || expectedId !== st.id) return deny('Pack slot changed — reselect the item');
    const def = RS.ITEMS && RS.ITEMS[st.id];
    if (!def) return deny('Unknown item');
    if (st.id.indexOf('unid__') === 0 || def.unidentified) return deny('Unidentified gear cannot be reclaimed');
    if (st.id.indexOf('~') >= 0) return deny('Only ordinary gear can be reclaimed');
    if (def.unique || def.bossUnique) return deny('Unique gear cannot be reclaimed');
    if (/__s\d+_/.test(st.id) || (def.filledSockets || 0) > 0) return deny('Socketed gear cannot be reclaimed');
    if (RS.Sockets && RS.Sockets.parseSocketId) {
      const parsed = RS.Sockets.parseSocketId(st.id);
      if (parsed && parsed.sockets && parsed.sockets.some((g) => g && g !== '0')) return deny('Socketed gear cannot be reclaimed');
    }
    if (def.cat !== 'weapon' && def.cat !== 'armor') return deny('Only weapons and body gear can be reclaimed');
    const slot = (RS.Equipment && RS.Equipment.slotOf) ? RS.Equipment.slotOf(def) : def.slot;
    if (slot === 'ammo') return deny('Ammo cannot be reclaimed');
    if (RS.Save && RS.Save.getTemper && Number(RS.Save.getTemper(st.id)) > 0) return deny('Tempered gear cannot be reclaimed');
    if (RS.Save && RS.Save.getEnchantLevel && Number(RS.Save.getEnchantLevel(st.id)) > 0) return deny('Enchanted gear cannot be reclaimed');
    const out = this._reclaimOutput(def);
    if (!out) {
      const fam = def.tier && RS.TIERS && RS.TIERS[def.tier] ? RS.TIERS[def.tier].family : null;
      return deny(fam && fam !== 'metal' ? 'Only metal gear refines at the veil' : 'Nothing refines from this gear');
    }
    let runes = 0;
    for (let k = 0; k < inv.items.length; k++) {
      if (inv.items[k] && inv.items[k].id === RECLAIM_NATURE_RUNE) runes += inv.items[k].count;
    }
    if (runes < 1) return deny('Need a Nature Rune');
    if (inv.maxFit(out.matId, 1) <= 0) return deny('Pack is full — nothing fits');
    return { ok: true, reason: '', index: i, id: st.id, def: def, matId: out.matId, matDef: out.matDef, order: out.order };
  };

  LootSystem.prototype.reclaimPackItem = function (index, expectedId) {
    const chk = this.reclaimPackCheck(index, expectedId);
    if (!chk.ok) return { ok: false, reason: chk.reason };
    const inv = this.inv;
    // Re-verify liveness/session immediately before the first mutation.
    if (!this.player || !this.player.alive) return { ok: false, reason: 'Only the living can reclaim at the veil' };
    if (!this.raid || this.raid.state !== 'active') return { ok: false, reason: 'Reclamation only works mid-raid' };
    // Reference-preserving snapshot: rollback restores the exact stack objects
    // (and counts) the pack held — never copies, never reordered stacks.
    const snapItems = inv.items.slice();
    const snapCounts = snapItems.map((s) => (s ? s.count : 0));
    const roll = () => {
      inv.items = snapItems;
      for (let k = 0; k < snapItems.length; k++) if (snapItems[k]) snapItems[k].count = snapCounts[k];
      inv._invDirty = true;
    };
    // Grab the gear stack by reference before anything mutates the list.
    const gearSt = inv.items[chk.index];
    if (!gearSt || gearSt.id !== chk.id) return { ok: false, reason: 'Pack slot changed — nothing reclaimed' };
    // 1) Debit exactly one Nature Rune from the pack.
    let runeIdx = -1;
    for (let k = 0; k < inv.items.length; k++) {
      if (inv.items[k] && inv.items[k].id === RECLAIM_NATURE_RUNE) { runeIdx = k; break; }
    }
    if (runeIdx < 0) { roll(); return { ok: false, reason: 'Need a Nature Rune' }; }
    const runeSt = inv.items[runeIdx];
    if (runeSt.count > 1) runeSt.count -= 1; else inv.items.splice(runeIdx, 1);
    // 2) Sacrifice exactly one item off the chosen stack (relocated if the rune
    //    splice shifted the list).
    const gearIdx = inv.items.indexOf(gearSt);
    if (gearIdx < 0) { roll(); return { ok: false, reason: 'Pack slot changed — nothing reclaimed' }; }
    if (gearSt.count > 1) gearSt.count -= 1; else inv.items.splice(gearIdx, 1);
    // 3) Craft the single material back. Any shortfall — silently full pack,
    //    stubbed add, race — rolls the whole ritual back byte-for-byte. A throw
    //    during the insert (even after a genuine native insertion) is caught
    //    and rolls back to the exact original stack objects, counts and order.
    const matCount = () => {
      let n = 0;
      for (let k = 0; k < inv.items.length; k++) {
        if (inv.items[k] && inv.items[k].id === chk.matId) n += inv.items[k].count;
      }
      return n;
    };
    const matBefore = matCount();
    let placed;
    try {
      placed = inv.add(chk.matId, 1, { noCollectionCredit: true });
    } catch (e) {
      roll();
      return { ok: false, reason: 'Reclamation failed — the ritual rolled back' };
    }
    // Verify the ACTUAL pack delta is exactly +1 material — not merely the
    // count the add stub claims (no short, no over, no throw leaked).
    if (!(placed === 1 && matCount() - matBefore === 1)) {
      roll();
      return { ok: false, reason: 'Reclamation failed — the pack could not take the salvage' };
    }
    inv._invDirty = true;
    return { ok: true, id: chk.id, matId: chk.matId, matCount: 1 };
  };

  LootSystem.prototype.canUse = function (where, index) {
    const list = where === 'loadout' ? this.inv.consumables : this.inv.items;
    const st = list[index];
    if (!st) return false;
    const def = RS.ITEMS[st.id];
    if (!def || !this.player.alive) return false;
    if (def.heal && this.player.hp < this.player.maxHp) return true;
    if (def.restoreMana && this.player.mana < this.player.manaMax) return true;
    if (def.restorePrayer && this.player.maxPrayer && this.player.prayer < this.player.maxPrayer) return true;
    if (def.restoreStamina && this.player.maxStamina && this.player.stamina < this.player.maxStamina) return true;
    if (def.teleport && RS.WorldLife && !RS.WorldLife.isTeleporting()) return true;
    return false;
  };

  LootSystem.prototype._healSources = function () {
    const out = [];
    for (let i = 0; i < this.inv.consumables.length; i++) {
      const d = RS.ITEMS[this.inv.consumables[i].id];
      if (d && d.heal) out.push({ where: 'loadout', index: i, def: d });
    }
    for (let i = 0; i < this.inv.items.length; i++) {
      const d = RS.ITEMS[this.inv.items[i].id];
      if (d && d.heal) out.push({ where: 'pack', index: i, def: d });
    }
    return out;
  };

  LootSystem.prototype.canHeal = function () {
    const p = this.player;
    if (!p.alive || p.hp >= p.maxHp) return false;
    return this._healSources().length > 0;
  };

  LootSystem.prototype.healStock = function () {
    const src = this._healSources();
    let n = 0;
    for (let i = 0; i < src.length; i++) {
      const list = src[i].where === 'loadout' ? this.inv.consumables : this.inv.items;
      n += list[src[i].index].count;
    }
    return n;
  };

  // Prefer the smallest sufficient heal, otherwise use the strongest available.
  LootSystem.prototype.tryHeal = function () {
    const p = this.player;
    if (!p.alive || this.healCd > 0) return false;
    if (p.hp >= p.maxHp) return false;
    const src = this._healSources();
    if (!src.length) return false;
    const healPerks = (RS.Enchanting && RS.Enchanting.getPerks) ? RS.Enchanting.getPerks() : null;
    const potency = 1 + ((healPerks && healPerks.healPotency) || 0);
    const diary = (RS.Collection && RS.Collection.getDiaryPerks) ? RS.Collection.getDiaryPerks() : null;
    const diaryMul = 1 + ((diary && diary.healMul) || 0);
    let smallest = null;
    let smallestHeal = Infinity;
    let strongest = null;
    let bestHeal = 0;
    for (const source of src) {
      // useItem rounds potency first. Player.heal keeps fractional HP after the diary bonus.
      const heal = Math.round(source.def.heal * potency) * diaryMul;
      if (p.hp + heal >= p.maxHp && heal < smallestHeal) {
        smallest = source;
        smallestHeal = heal;
      }
      if (!strongest || heal > bestHeal) {
        strongest = source;
        bestHeal = heal;
      }
    }
    const pick = smallest || strongest;
    const res = this.useItem(pick.where, pick.index);
    if (res.ok) this.healCd = 0.45;
    return res.ok;
  };

  // --- raid outcome
  function itemize(stacks) {
    const out = [];
    for (let i = 0; i < stacks.length; i++) {
      const st = stacks[i];
      const d = RS.ITEMS[st.id];
      if (!d) continue;
      out.push({
        id: st.id, name: d.name, count: st.count,
        value: d.value * st.count, rarity: d.rarity || 'common', cat: d.cat || '',
      });
    }
    out.sort(function (a, b) { return b.value - a.value; });
    return out;
  }

  // Worn gear stacks only (no consumables), in slot order.
  function gearPieceStacks(inv) {
    const stacks = [];
    const EQ = RS.Equipment;
    const order = EQ ? EQ.SLOT_ORDER : ['head', 'cape', 'neck', 'weapon', 'shield', 'body', 'legs', 'gloves', 'boots', 'ring', 'ammo'];
    for (let i = 0; i < order.length; i++) {
      const slot = order[i];
      const id = inv.gearIds && inv.gearIds[slot];
      if (!id) continue;
      const count = slot === 'ammo' ? Math.max(0, inv.ammoCount || 0) : 1;
      if (count <= 0) continue;
      stacks.push({ id: id, count: count });
    }
    return stacks;
  }

  function gearStacks(inv) {
    const stacks = [];
    for (let i = 0; i < inv.consumables.length; i++) stacks.push(inv.consumables[i]);
    const gear = gearPieceStacks(inv);
    for (let i = 0; i < gear.length; i++) stacks.push(gear[i]);
    return stacks;
  }

  LootSystem.prototype.extract = function () {
    const items = [];
    for (let i = 0; i < this.inv.items.length; i++) items.push({ id: this.inv.items[i].id, count: this.inv.items[i].count });
    for (let i = 0; i < this.inv.consumables.length; i++) items.push({ id: this.inv.consumables[i].id, count: this.inv.consumables[i].count });
    const gearPieces = gearPieceStacks(this.inv);
    for (let i = 0; i < gearPieces.length; i++) items.push({ id: gearPieces[i].id, count: gearPieces[i].count });
    let value = 0, count = 0;
    for (let i = 0; i < items.length; i++) {
      const d = RS.ITEMS[items[i].id];
      if (!d) continue;
      value += d.value * items[i].count;
      count += items[i].count;
    }
    const gained = itemize(this.inv.items);
    const gear = itemize(gearStacks(this.inv));
    let gearValue = 0;
    for (let i = 0; i < gear.length; i++) gearValue += gear[i].value;
    RS.Save.addToStash(items, true);
    return {
      value: value, count: count, lootValue: this.inv.carriedValue(), items: items,
      gained: gained, gear: gear, gearValue: gearValue,
      contractProgress: this.contractTracker ? this.contractTracker.snapshot() : null,
    };
  };

  LootSystem.prototype.lose = function () {
    if (RS.Enchanting && RS.Enchanting.onRaidLost) RS.Enchanting.onRaidLost();
    const lost = itemize(this.inv.items);
    const gearLost = itemize(gearStacks(this.inv));
    let gearValue = 0;
    for (let i = 0; i < gearLost.length; i++) gearValue += gearLost[i].value;
    const packValue = this.inv.carriedValue();
    const value = gearValue + packValue;
    let count = 0;
    for (let i = 0; i < this.inv.items.length; i++) count += this.inv.items[i].count;
    return {
      value: value, count: count, lootValue: packValue, items: [],
      lost: lost, gearLost: gearLost, gearValue: gearValue, packValue: packValue,
    };
  };

  // --- drawing (world space)
  // Beams are drawn before the actor scene (they are additive light); chests,
  // shrines, drops and nodes are pushed into the shared y-sorted scene list.
  LootSystem.prototype.drawBeams = function (ctx, time, cam, viewW, viewH) {
    const vw = viewW || window.innerWidth || 1280;
    const vh = viewH || window.innerHeight || 800;
    const cx = cam ? cam.x + (cam.shakeX || 0) : 0;
    const cy = cam ? cam.y + (cam.shakeY || 0) : 0;
    const list = this.containers;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.broken || c.state === 'empty') continue;
      if (!(c.x > cx - vw / 2 - 160 && c.x < cx + vw / 2 + 160 && c.y > cy - vh / 2 - 300 && c.y < cy + vh / 2 + 60)) continue;
      ctx.save();
      ctx.translate(c.x, c.y);
      drawLootBeams(ctx, c, time);
      ctx.restore();
    }
  };

  LootSystem.prototype.collectDrawables = function (list, cam, viewW, viewH) {
    const cx = cam ? cam.x + (cam.shakeX || 0) : 0;
    const cy = cam ? cam.y + (cam.shakeY || 0) : 0;
    const left = cx - viewW / 2 - 110, right = cx + viewW / 2 + 110;
    const top = cy - viewH / 2 - 250, bottom = cy + viewH / 2 + 40;
    // The wizard is the focal point of the raid: chests, beams and labels must
    // never cover it. Any container whose base sits in front of (below) the
    // wizard is slotted just behind the wizard in the y-sorted scene, so the
    // wizard's art and the chest/beam art never occlude the wizard's body.
    const py = this.player ? this.player.y : Infinity;
    for (let i = 0; i < this.containers.length; i++) {
      const c = this.containers[i];
      if (c.broken) continue;
      if (c.x > left && c.x < right && c.y > top && c.y < bottom) {
        const chestSort = Math.min(c.y, py - 0.1);
        if (lootItemsOf(c)) {
          if (!c._beam) c._beam = { _draw: 'beam', con: c, _sortY: chestSort + 0.05 };
          c._beam._sortY = Math.min(c.y + 0.5, py - 0.05);
          list.push(c._beam);
        }
        c._draw = 'loot';
        c._sortY = chestSort;
        list.push(c);
      }
    }
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.x > left && n.x < right && n.y > top && n.y < bottom) {
        n._draw = 'loot';
        n._sortY = n.y;
        list.push(n);
      }
    }
  };

  LootSystem.prototype.drawBeamEntity = function (ctx, con, time) {
    if (!lootItemsOf(con)) return;
    ctx.save();
    ctx.translate(con.x, con.y);
    drawLootBeams(ctx, con, time);
    ctx.restore();
  };

  LootSystem.prototype.drawEntity = function (ctx, con, time) {
    ctx.save();
    ctx.translate(con.x, con.y);
    if (con.popT > 0) {
      const k = con.popT;
      ctx.scale(1 + 0.06 * k, 1 + 0.06 * k);
    }
    if (con.isNode) {
      drawNodeArt(ctx, con, time);
    } else if (con.type === 'drop') {
      drawDropArt(ctx, con, time);
      drawLootGlint(ctx, con, time);
    } else {
      drawContainerArt(ctx, con, time);
      drawLootGlint(ctx, con, time);
    }
    ctx.restore();
  };

  LootSystem.prototype.draw = function (ctx, time, cam, viewW, viewH) {
    const vw = viewW || window.innerWidth || 1280;
    const vh = viewH || window.innerHeight || 800;
    this.drawBeams(ctx, time, cam, vw, vh);
    const sorted = [];
    this.collectDrawables(sorted, cam || { x: (this.player ? this.player.x : 0), y: (this.player ? this.player.y : 0), shakeX: 0, shakeY: 0 }, vw, vh);
    sorted.sort(function (a, b) { return a._sortY - b._sortY; });
    for (let i = 0; i < sorted.length; i++) this.drawEntity(ctx, sorted[i], time);
  };

  // Rings / progress drawn above entities.
  LootSystem.prototype.drawOverlay = function (ctx, time) {
    // Nearest interactable highlight
    const c = this.near;
    if (c && !this.search) {
      const p = 0.5 + 0.5 * Math.sin(time * 5);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.strokeStyle = c.isNode
        ? hexA(NODE_SPARK[c.type] || '#8cd2ff', 0.35 + 0.35 * p)
        : 'rgba(255,160,90,' + (0.35 + 0.35 * p).toFixed(3) + ')';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -time * 22;
      ctx.beginPath();
      ctx.ellipse(0, c.h * 0.28, c.r + 14 + p * 2, (c.r + 14 + p * 2) * 0.66, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    // Search / harvest progress ring above the target
    if (this.search) {
      const s = this.search;
      const sc = s.c;
      const frac = U.clamp(s.t / s.time, 0, 1);
      const ry = sc.y - sc.h / 2 - 30;
      const nodeKind = s.kind === 'node';
      ctx.save();
      ctx.translate(sc.x, ry);
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(8,12,17,0.78)';
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(150,180,210,0.28)';
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
      ctx.strokeStyle = nodeKind ? (NODE_SPARK[sc.type] || '#7fc8ff') : '#ff9a4d';
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, 16, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.stroke();
      ctx.font = '800 9px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = nodeKind ? '#e6f6ff' : '#ffe4cc';
      ctx.fillText(Math.round(frac * 100) + '%', 0, 1);
      ctx.restore();
    }
  };

  LootSystem.prototype.drawMinimap = function (c, s) {
    const list = this.containers;
    for (let i = 0; i < list.length; i++) {
      const con = list[i];
      if (con.state === 'empty') continue;
      const px = con.x * s, py = con.y * s;
      if (con.type === 'drop') {
        c.fillStyle = 'rgba(255,176,102,0.95)';
        c.beginPath(); c.arc(px, py, 2, 0, TAU); c.fill();
      } else if (con.state === 'closed') {
        c.fillStyle = 'rgba(140,215,255,0.85)';
        c.fillRect(px - 1.4, py - 1.4, 2.8, 2.8);
      } else {
        c.fillStyle = 'rgba(255,176,102,0.9)';
        c.fillRect(px - 1.4, py - 1.4, 2.8, 2.8);
      }
    }
    // Harvest nodes: small diamonds (amber for ore, steel blue for scrap).
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.state !== 'ready') continue;
      const px = n.x * s, py = n.y * s;
      c.fillStyle = hexA(NODE_MAP[n.type] || '#9fd0ff', 0.95);
      c.beginPath();
      c.moveTo(px, py - 2.6); c.lineTo(px + 2.2, py); c.lineTo(px, py + 2.6); c.lineTo(px - 2.2, py);
      c.closePath();
      c.fill();
    }
  };


  // ------------------------------------------------- OSRS flat-shaded loot art
  const OL = '#1b130b';
  function oShadow(ctx, rx, ry, cx, cy) {
    ctx.fillStyle = 'rgba(10,6,2,0.42)';
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); ctx.fill();
  }
  function oShape(ctx, fill, stroke, lw, build) {
    ctx.beginPath();
    build(ctx);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2.2; ctx.stroke(); }
  }
  function oRR(ctx, x, y, w, h, r, fill, stroke, lw) {
    U.roundRect(ctx, x, y, w, h, r);
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2.2; ctx.stroke(); }
  }

  function osrsChestArt(ctx, con, time) {
    const w = 46, h = 38, open = con.state !== 'closed';
    ctx.save();
    ctx.lineJoin = 'round';
    oShadow(ctx, w * 0.5, h * 0.34, 3, h * 0.22);
    const bodyTop = open ? -h / 2 + 4 : -h / 2;
    oRR(ctx, -w / 2, bodyTop, w, h - (open ? 4 : 0), 3, '#7b5a33', OL, 2.4);
    ctx.fillStyle = '#5c4124';
    ctx.fillRect(-w / 2 + 2, h / 2 - 12, w - 4, 10);
    ctx.fillStyle = '#a57b44';
    ctx.fillRect(-w / 2 + 2, bodyTop + 2, w - 4, 3);
    if (open) {
      ctx.fillStyle = '#332512';
      ctx.fillRect(-w / 2 + 4, bodyTop + 7, w - 8, 13);
      ctx.strokeStyle = OL; ctx.lineWidth = 1.6;
      ctx.strokeRect(-w / 2 + 4, bodyTop + 7, w - 8, 13);
      ctx.save();
      ctx.translate(0, -h / 2 - 4);
      ctx.rotate(-0.22);
      oRR(ctx, -w / 2, -8, w, 15, 3, '#a57b44', OL, 2.2);
      ctx.fillStyle = '#c99b5b';
      ctx.fillRect(-w / 2 + 4, -5, w - 8, 3);
      ctx.fillStyle = '#55575e';
      ctx.fillRect(-w / 2 + 7, -8, 5, 15);
      ctx.fillRect(w / 2 - 12, -8, 5, 15);
      ctx.restore();
      if (con.items && con.items.length) {
        const p = 0.5 + 0.5 * Math.sin(time * 4 + (con.seed % 50));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,215,100,' + (0.22 + 0.26 * p).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(0, bodyTop + 14, 15, 7, 0, 0, TAU); ctx.fill();
        ctx.restore();
        const cs = [[-8, bodyTop + 12], [1, bodyTop + 15], [9, bodyTop + 12]];
        for (let i = 0; i < cs.length; i++) {
          (function (pt, bright) {
            oShape(ctx, bright ? '#ffe066' : '#ffd166', OL, 1.4, function (c) {
              c.ellipse(pt[0], pt[1], 4.4, 3, 0.15, 0, TAU);
            });
          })(cs[i], i === 1);
        }
      }
      oShape(ctx, '#d9b45a', OL, 1.8, function (c) { c.arc(0, 9, 5, 0, TAU); });
      oShape(ctx, '#ffe9a0', null, 0, function (c) { c.arc(0, 9, 1.8, 0, TAU); });
    } else {
      oRR(ctx, -w / 2 + 1, -h / 2 + 1, w - 2, 13, 4, '#a57b44', OL, 2.2);
      ctx.fillStyle = '#c99b5b';
      ctx.fillRect(-w / 2 + 4, -h / 2 + 4, w - 8, 3);
      ctx.fillStyle = '#55575e'; ctx.strokeStyle = OL; ctx.lineWidth = 1.5;
      ctx.fillRect(-w / 2 + 6, -h / 2 + 15, 5, h - 20); ctx.strokeRect(-w / 2 + 6, -h / 2 + 15, 5, h - 20);
      ctx.fillRect(w / 2 - 11, -h / 2 + 15, 5, h - 20); ctx.strokeRect(w / 2 - 11, -h / 2 + 15, 5, h - 20);
      oShape(ctx, '#d9b45a', OL, 1.8, function (c) { c.arc(0, 3, 6, 0, TAU); });
      oShape(ctx, OL, null, 0, function (c) { c.arc(0, 3, 2.4, 0, TAU); });
      const p = 0.5 + 0.5 * Math.sin(time * 3 + (con.seed % 60));
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,205,100,' + (0.08 + 0.1 * p).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 3, 13, 0, TAU); ctx.fill(); ctx.restore();
      ctx.fillStyle = '#3a2c18';
      const pts = [[-w / 2 + 5, -h / 2 + 16], [w / 2 - 5, -h / 2 + 16], [-w / 2 + 5, h / 2 - 6], [w / 2 - 5, h / 2 - 6]];
      for (let i = 0; i < pts.length; i++) { ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1], 1.6, 0, TAU); ctx.fill(); }
    }
    ctx.restore();
  }

  function osrsCofferArt(ctx, con, time) {
    const w = 34, h = 40, open = con.state !== 'closed';
    ctx.save(); ctx.lineJoin = 'round';
    oShadow(ctx, w * 0.52, h * 0.34, 3, h * 0.2);
    oRR(ctx, -w / 2, -h / 2, w, h, 3, '#6d4f2c', OL, 2.4);
    oRR(ctx, -w / 2 + 1, -h / 2 + 1, w - 2, 15, 5, '#8a663c', OL, 2.2);
    ctx.fillStyle = '#a57b44'; ctx.fillRect(-w / 2 + 4, -h / 2 + 4, w - 8, 3);
    ctx.fillStyle = '#b89345'; ctx.strokeStyle = OL; ctx.lineWidth = 1.4;
    ctx.fillRect(-w / 2 + 2, h / 2 - 8, 7, 6); ctx.strokeRect(-w / 2 + 2, h / 2 - 8, 7, 6);
    ctx.fillRect(w / 2 - 9, h / 2 - 8, 7, 6); ctx.strokeRect(w / 2 - 9, h / 2 - 8, 7, 6);
    if (open) {
      ctx.fillStyle = '#2c2013';
      ctx.fillRect(-w / 2 + 4, -h / 2 + 8, w - 8, h - 14);
      ctx.strokeStyle = OL; ctx.lineWidth = 1.5;
      ctx.strokeRect(-w / 2 + 4, -h / 2 + 8, w - 8, h - 14);
      ctx.save(); ctx.translate(-w / 2 - 9, 0);
      oRR(ctx, -1, -h / 2 + 8, 11, h - 14, 2, '#8a663c', OL, 2);
      ctx.fillStyle = '#a57b44'; ctx.fillRect(1, -h / 2 + 11, 7, 3);
      oShape(ctx, '#d9b45a', OL, 1.5, function (c) { c.arc(7, 2, 2.4, 0, TAU); });
      ctx.restore();
      if (con.items && con.items.length) {
        const p = 0.5 + 0.5 * Math.sin(time * 4 + (con.seed % 50));
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,215,100,' + (0.2 + 0.24 * p).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(1, 0, 11, 13, 0, 0, TAU); ctx.fill(); ctx.restore();
        oShape(ctx, '#ffd166', OL, 1.3, function (c) { c.ellipse(2, 2, 4, 2.8, 0.2, 0, TAU); });
      }
    } else {
      oRR(ctx, -w / 2 + 4, -h / 2 + 9, w - 8, h - 15, 2, '#7b5a33', OL, 1.8);
      ctx.fillStyle = '#a57b44'; ctx.fillRect(-w / 2 + 7, -h / 2 + 12, w - 14, 2.4);
      ctx.fillStyle = '#5c4124'; ctx.fillRect(-w / 2 + 7, 2, w - 14, 2);
      oShape(ctx, '#d9b45a', OL, 1.7, function (c) { c.arc(0, -2, 6, 0, TAU); });
      oShape(ctx, OL, null, 0, function (c) { c.arc(0, -2, 2.2, 0, TAU); });
      ctx.strokeStyle = '#d9b45a'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(0, 9, 4, 0.2, Math.PI - 0.2); ctx.stroke();
      const p = 0.5 + 0.5 * Math.sin(time * 3 + (con.seed % 60));
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,205,100,' + (0.06 + 0.09 * p).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, -2, 13, 0, TAU); ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }

  function osrsShrineArt(ctx, con, time) {
    const w = 58, h = 44, open = con.state !== 'closed';
    ctx.save(); ctx.lineJoin = 'round';
    oShadow(ctx, w * 0.5, h * 0.34, 3, h * 0.24);
    oRR(ctx, -26, 6, 52, 16, 3, '#736a5b', OL, 2.4);
    ctx.fillStyle = '#8a8172'; ctx.fillRect(-24, 8, 48, 4);
    oRR(ctx, -20, -8, 40, 18, 2, '#8a8172', OL, 2.2);
    ctx.fillStyle = '#a09680'; ctx.fillRect(-18, -6, 36, 4);
    ctx.fillStyle = open ? '#5b5345' : '#4a3a1f';
    const glyphs = [-12, -4, 4, 12];
    for (let i = 0; i < glyphs.length; i++) {
      ctx.fillRect(glyphs[i], 12, 2, 6);
      ctx.fillRect(glyphs[i] - 1, 12, 4, 1.6);
      ctx.fillRect(glyphs[i] - 1, 16.4, 4, 1.6);
    }
    oRR(ctx, -16, -18, 32, 12, 2, '#a69c88', OL, 2.2);
    ctx.fillStyle = '#b9ae95'; ctx.fillRect(-14, -16, 28, 3);
    const crystals = [
      { x: -9, y: -26, s: 10, c1: '#c9a8ff', c2: '#7c4fd0', rot: -0.15 },
      { x: 0, y: -32, s: 14, c1: '#b8f0ff', c2: '#3a8fd8', rot: 0.02 },
      { x: 9, y: -25, s: 9, c1: '#ffd98a', c2: '#e08a1c', rot: 0.2 },
    ];
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.8 + (con.seed % 70));
    for (let i = 0; i < crystals.length; i++) {
      const cr = crystals[i];
      ctx.save(); ctx.translate(cr.x, cr.y); ctx.rotate(cr.rot);
      const s = cr.s;
      if (open) {
        oShape(ctx, '#6b6558', OL, 2, function (c) {
          c.moveTo(0, -s); c.lineTo(s * 0.48, -s * 0.3); c.lineTo(s * 0.38, s * 0.7); c.lineTo(0, s * 0.92); c.lineTo(-s * 0.38, s * 0.7); c.lineTo(-s * 0.48, -s * 0.3);
        });
      } else {
        oShape(ctx, cr.c1, OL, 2, function (c) {
          c.moveTo(0, -s); c.lineTo(s * 0.48, -s * 0.3); c.lineTo(s * 0.38, s * 0.7); c.lineTo(0, s * 0.92); c.lineTo(-s * 0.38, s * 0.7); c.lineTo(-s * 0.48, -s * 0.3);
        });
        oShape(ctx, cr.c2, null, 0, function (c) {
          c.moveTo(0, -s * 0.7); c.lineTo(s * 0.24, -s * 0.2); c.lineTo(0, s * 0.6); c.lineTo(-s * 0.24, -s * 0.2);
        });
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath(); ctx.moveTo(-s * 0.2, -s * 0.3); ctx.lineTo(0, -s * 0.85); ctx.lineTo(s * 0.1, -s * 0.2); ctx.closePath(); ctx.fill();
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = hexA(cr.c1, 0.16 + 0.16 * pulse);
        ctx.beginPath(); ctx.arc(0, -s * 0.2, s * 1.5, 0, TAU); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
    oShape(ctx, '#4f7a3a', OL, 1.2, function (c) { c.ellipse(-17, 22, 7, 3.4, -0.2, 0, TAU); });
    oShape(ctx, '#5d8b46', OL, 1.2, function (c) { c.ellipse(15, 23, 5.4, 2.6, 0.2, 0, TAU); });
    ctx.restore();
  }

  function osrsDropArt(ctx, con, time) {
    ctx.save(); ctx.lineJoin = 'round';
    oShadow(ctx, 17, 11, 3, 8);
    oShape(ctx, '#a9834c', OL, 2.4, function (c) {
      c.moveTo(-11, 4); c.bezierCurveTo(-15, 12, -10, 17, -2, 17); c.bezierCurveTo(6, 17, 12, 13, 9, 5);
      c.bezierCurveTo(8, 1, 5, -3, 0, -3); c.bezierCurveTo(-5, -3, -9, -1, -11, 4);
    });
    ctx.fillStyle = '#8c6a3c';
    ctx.beginPath(); ctx.moveTo(-10, 8); ctx.bezierCurveTo(-8, 15, -3, 16, 2, 16); ctx.bezierCurveTo(-3, 15, -7, 12, -10, 8); ctx.closePath(); ctx.fill();
    oRR(ctx, -5, -7, 10, 5, 2, '#7d5a30', OL, 1.8);
    ctx.strokeStyle = '#c9a05a'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-5, -3.6); ctx.lineTo(5, -3.6); ctx.stroke();
    ctx.strokeStyle = '#5b3f1d'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-8, 6); ctx.lineTo(-8, 11); ctx.moveTo(6, 5); ctx.lineTo(6, 10); ctx.stroke();
    oShape(ctx, '#efe9d8', OL, 1.6, function (c) { c.moveTo(6, -1); c.lineTo(12, -6); c.lineTo(14, -4); c.lineTo(8, 1); });
    oShape(ctx, '#efe9d8', OL, 1.6, function (c) { c.arc(12.4, -7.2, 2.6, 0, TAU); });
    const p = 0.5 + 0.5 * Math.sin(time * 4 + (con.seed % 40));
    oShape(ctx, '#ffd166', OL, 1.4, function (c) { c.ellipse(-1, 11, 4, 2.6, 0.1, 0, TAU); });
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,215,100,' + (0.14 + 0.18 * p).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(-1, 9, 10 + 3 * p, 0, TAU); ctx.fill(); ctx.restore();
    ctx.restore();
  }

  function osrsOreArt(ctx, node, time) {
    const depleted = node.state !== 'ready';
    ctx.save(); ctx.lineJoin = 'round';
    oShadow(ctx, 30, 16, 3, 16);
    oShape(ctx, depleted ? '#5e5648' : '#6d6454', OL, 2.4, function (c) {
      c.moveTo(-27, 17); c.lineTo(-25, 3); c.lineTo(-17, -8); c.lineTo(-4, -14); c.lineTo(9, -10); c.lineTo(19, -2); c.lineTo(26, 8); c.lineTo(27, 17);
    });
    oShape(ctx, depleted ? '#756d5d' : '#8a8172', OL, 2.2, function (c) {
      c.moveTo(-22, 16); c.lineTo(-19, 4); c.lineTo(-10, -5); c.lineTo(2, -9); c.lineTo(12, -5); c.lineTo(18, 4); c.lineTo(20, 16);
    });
    ctx.fillStyle = depleted ? '#8a8172' : '#a59b85';
    ctx.beginPath(); ctx.moveTo(-18, 3); ctx.lineTo(-9, -4); ctx.lineTo(1, -7); ctx.lineTo(8, -3); ctx.lineTo(-2, 1); ctx.lineTo(-11, 6); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = OL; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-13, 8); ctx.lineTo(-6, 12); ctx.moveTo(4, 9); ctx.lineTo(12, 13); ctx.moveTo(-1, 3); ctx.lineTo(3, 8); ctx.stroke();
    oShape(ctx, depleted ? '#4f483c' : '#5e5648', OL, 2.2, function (c) {
      c.moveTo(-29, 23); c.lineTo(-22, 18); c.lineTo(-9, 17); c.lineTo(4, 19); c.lineTo(17, 17); c.lineTo(27, 20); c.lineTo(30, 25); c.lineTo(27, 26); c.lineTo(-26, 26);
    });
    const glowPulse = 0.5 + 0.5 * Math.sin(time * 2.6 + (node.seed % 60));
    const gems = [
      { x: -13, y: 4, s: 9, rot: -0.3, c1: '#ffd166', c2: '#e08a1c' },
      { x: 2, y: -1, s: 12, rot: 0.1, c1: '#ffb066', c2: '#d65a1c' },
      { x: 14, y: 6, s: 8, rot: 0.4, c1: '#ffe066', c2: '#e0a62a' },
      { x: -3, y: 12, s: 6, rot: 0.2, c1: '#ffd166', c2: '#c98a1c' },
    ];
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i];
      ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.rot);
      const s = g.s;
      if (depleted) {
        oShape(ctx, '#6b6558', OL, 1.8, function (c) {
          c.moveTo(0, -s); c.lineTo(s * 0.5, -s * 0.2); c.lineTo(s * 0.4, s * 0.7); c.lineTo(0, s * 0.9); c.lineTo(-s * 0.4, s * 0.7); c.lineTo(-s * 0.5, -s * 0.2);
        });
      } else {
        oShape(ctx, g.c1, OL, 1.9, function (c) {
          c.moveTo(0, -s); c.lineTo(s * 0.5, -s * 0.2); c.lineTo(s * 0.4, s * 0.7); c.lineTo(0, s * 0.9); c.lineTo(-s * 0.4, s * 0.7); c.lineTo(-s * 0.5, -s * 0.2);
        });
        oShape(ctx, g.c2, null, 0, function (c) {
          c.moveTo(0, -s * 0.7); c.lineTo(s * 0.24, -s * 0.15); c.lineTo(0, s * 0.62); c.lineTo(-s * 0.24, -s * 0.15);
        });
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath(); ctx.moveTo(-s * 0.2, -s * 0.28); ctx.lineTo(0, -s * 0.85); ctx.lineTo(s * 0.1, -s * 0.2); ctx.closePath(); ctx.fill();
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = hexA(g.c1, 0.12 + 0.2 * glowPulse);
        ctx.beginPath(); ctx.arc(0, 0, s * 1.5, 0, TAU); ctx.fill(); ctx.restore();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function osrsScrapArt(ctx, node, time) {
    const depleted = node.state !== 'ready';
    ctx.save(); ctx.lineJoin = 'round';
    oShadow(ctx, 25, 13, 3, 14);
    oRR(ctx, -24, 8, 48, 13, 3, depleted ? '#5b5345' : '#736a5b', OL, 2.4);
    ctx.fillStyle = depleted ? '#6d6454' : '#8a8172'; ctx.fillRect(-22, 10, 44, 3);
    ctx.save(); ctx.translate(-8, 2); ctx.rotate(-0.55);
    oRR(ctx, -5, -13, 11, 26, 3, depleted ? '#6d6454' : '#8a8172', OL, 2.2);
    ctx.fillStyle = depleted ? '#8a8172' : '#a09680';
    ctx.fillRect(-3, -11, 3, 22);
    ctx.restore();
    ctx.save(); ctx.translate(10, -4); ctx.rotate(0.14);
    oRR(ctx, -6, -18, 13, 30, 3, depleted ? '#756d5d' : '#948b7a', OL, 2.2);
    ctx.fillStyle = depleted ? '#948b7a' : '#b0a48b'; ctx.fillRect(-4, -16, 4, 26);
    oShape(ctx, depleted ? '#756d5d' : '#948b7a', OL, 2, function (c) {
      c.moveTo(-6, -18); c.lineTo(-3, -23); c.lineTo(3, -21); c.lineTo(6, -18);
    });
    ctx.restore();
    const bars = [
      { x: 12, y: 12, len: 20, rot: -0.5, c: '#9aa2ab' },
      { x: -14, y: 13, len: 18, rot: 0.62, c: '#8b939c' },
      { x: 0, y: 15, len: 16, rot: 0.12, c: '#a8b0b8' },
    ];
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot);
      oRR(ctx, -b.len * 0.5, -3.4, b.len, 6.8, 2, depleted ? '#7c848c' : b.c, OL, 1.8);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(-b.len * 0.5 + 2, -2.2, b.len - 4, 1.8);
      ctx.restore();
    }
    if (!depleted) {
      const p = 0.5 + 0.5 * Math.sin(time * 3 + (node.seed % 50));
      ctx.strokeStyle = '#e8eef2'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(-2, 5, 6, 0.2, TAU - 0.6); ctx.stroke();
      ctx.strokeStyle = '#c0ccd4'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(-2, 5, 3.4, 1, TAU - 1.2); ctx.stroke();
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(190,225,255,' + (0.06 + 0.12 * p).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 4, 16, 0, TAU); ctx.fill(); ctx.restore();
    }
    oShape(ctx, depleted ? '#3f6230' : '#4f7a3a', OL, 1.2, function (c) { c.ellipse(-19, 19, 5.5, 2.6, -0.15, 0, TAU); });
    ctx.restore();
  }

  // Chop-able pine from the art pack; a felled stump when depleted.
  function drawWoodNodeArt(ctx, node, time) {
    const depleted = node.state !== 'ready';
    ctx.save();
    ctx.lineJoin = 'round';
    oShadow(ctx, 34, 12, 5, 7);
    if (!depleted) {
      const p = 0.5 + 0.5 * Math.sin(time * 2.8 + (node.seed % 60));
      const has = RS.Assets && RS.Assets.hasImage && RS.Assets.hasImage('props/tree-pine');
      // Amber glow pooling at the trunk base marks a choppable pine.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(0, -10, 2, 0, -10, 56);
      g.addColorStop(0, 'rgba(255,214,130,' + (0.22 + 0.14 * p).toFixed(3) + ')');
      g.addColorStop(0.55, 'rgba(255,176,80,' + (0.09 + 0.06 * p).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,160,60,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, -10, 56, 34, 0, 0, TAU); ctx.fill();
      ctx.restore();
      if (has) {
        const key = (node.seed % 3 === 0) ? 'props/tree-pine-2' : 'props/tree-pine';
        RS.Assets.drawAsset(ctx, key, 0, 0, 0.4, {});
      } else {
        // Fallback: OSRS-flavoured pine.
        oRR(ctx, -5, -22, 10, 24, 3, '#6d4f30', OL, 2.2);
        ctx.fillStyle = '#8c6a44'; ctx.fillRect(-3, -20, 3, 20);
        const tiers = [
          { y: -60, w: 44, h: 30, c: '#2f6a3a' },
          { y: -88, w: 36, h: 28, c: '#3a7a44' },
          { y: -112, w: 26, h: 24, c: '#46914e' },
        ];
        for (let i = 0; i < tiers.length; i++) {
          const t = tiers[i];
          oShape(ctx, t.c, OL, 2.2, function (c) {
            c.moveTo(0, t.y - t.h);
            c.lineTo(t.w * 0.5, t.y);
            c.lineTo(t.w * 0.3, t.y);
            c.lineTo(t.w * 0.62, t.y + 12);
            c.lineTo(-t.w * 0.62, t.y + 12);
            c.lineTo(-t.w * 0.3, t.y);
            c.lineTo(-t.w * 0.5, t.y);
          });
        }
        oShape(ctx, '#3a7a44', null, 0, function (c) {
          c.moveTo(0, -100); c.lineTo(13, -84); c.lineTo(-13, -84);
        });
      }
      // Chopping notch / amber mark on the trunk face.
      const mx = 6, my = -8;
      ctx.fillStyle = hexA('#ffe6a0', 0.55 + 0.4 * p);
      ctx.beginPath(); ctx.ellipse(mx, my, 4.6, 2.4, 0.25, 0, TAU); ctx.fill();
      ctx.strokeStyle = OL; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(mx - 4, my + 1); ctx.lineTo(mx + 4, my - 2); ctx.stroke();
      // A couple of drifting wood chips.
      for (let i = 0; i < 3; i++) {
        const ph = time * 1.5 + i * 2.1 + (node.seed % 7);
        const dx = -9 + i * 9 + Math.sin(ph) * 3;
        const dy = -22 - i * 6 + Math.cos(ph * 1.3) * 2;
        ctx.fillStyle = hexA('#f0d090', 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(ph)));
        ctx.beginPath(); ctx.arc(dx, dy, 1.5, 0, TAU); ctx.fill();
      }
    } else {
      // Felled stump with rings and a split notch.
      oRR(ctx, -15, -22, 30, 22, 4, '#6b4d2f', OL, 2.2);
      ctx.fillStyle = '#8a6a45'; ctx.fillRect(-13, -20, 4, 18);
      ctx.fillStyle = '#3f2c18'; ctx.fillRect(-2, -18, 3, 18);
      oShape(ctx, '#a9824e', OL, 2, function (c) { c.ellipse(0, -22, 14, 6.5, 0, 0, TAU); });
      oShape(ctx, '#c8a06b', null, 0, function (c) { c.ellipse(0, -22, 10, 4.4, 0, 0, TAU); });
      ctx.strokeStyle = '#6b4d2f'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(0, -22, 5, 2.2, 0, 0, TAU); ctx.stroke();
      // Fallen split logs beside the stump.
      ctx.save(); ctx.translate(16, 4); ctx.rotate(-0.25);
      oRR(ctx, -9, -5, 18, 9, 3, '#7a5a37', OL, 1.8);
      ctx.fillStyle = '#a9824e'; ctx.fillRect(-7, -3, 14, 2.2);
      ctx.restore();
      ctx.save(); ctx.translate(-18, 2); ctx.rotate(0.35);
      oRR(ctx, -7, -4, 14, 8, 2.5, '#6d4f30', OL, 1.8);
      ctx.fillStyle = '#9a744a'; ctx.fillRect(-5, -2, 10, 2);
      ctx.restore();
    }
    ctx.restore();
  }

  // Mirebog herb patch: pack flowers when ready, picked-over stems when depleted.
  function drawHerbNodeArt(ctx, node, time) {
    const depleted = node.state !== 'ready';
    const has = RS.Assets && RS.Assets.hasImage && RS.Assets.hasImage('props/flowers-purple-patch');
    ctx.save();
    ctx.lineJoin = 'round';
    oShadow(ctx, 28, 9, 2, 4);
    const p = 0.5 + 0.5 * Math.sin(time * 3.1 + (node.seed % 50));
    if (!depleted) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(0, -12, 2, 0, -12, 42);
      g.addColorStop(0, 'rgba(160,255,170,' + (0.18 + 0.12 * p).toFixed(3) + ')');
      g.addColorStop(0.5, 'rgba(110,220,130,' + (0.08 + 0.05 * p).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(80,200,100,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, -12, 42, 28, 0, 0, TAU); ctx.fill();
      ctx.restore();
      if (has) {
        RS.Assets.drawAsset(ctx, 'props/flowers-purple-patch', 0, 0, 0.3, {});
      } else {
        for (let i = 0; i < 5; i++) {
          const sx = -18 + i * 9 + Math.sin(i * 1.7) * 2;
          ctx.strokeStyle = '#3f7a3c'; ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.moveTo(sx, 4); ctx.lineTo(sx + 2, -15); ctx.stroke();
          ctx.fillStyle = i % 2 ? '#c58ce0' : '#9c6cc0';
          ctx.strokeStyle = OL; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(sx + 2, -18, 4.2, 0, TAU); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#ffe6a0';
          ctx.beginPath(); ctx.arc(sx + 2, -18, 1.4, 0, TAU); ctx.fill();
        }
      }
      // Sparkling motes over the patch.
      for (let i = 0; i < 3; i++) {
        const ph = time * 1.8 + i * 2.3 + (node.seed % 9);
        const mx = -12 + i * 12 + Math.sin(ph) * 2;
        const my = -34 + Math.cos(ph * 1.2) * 3;
        ctx.fillStyle = hexA('#c9ffd0', 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(ph)));
        ctx.beginPath(); ctx.arc(mx, my, 1.5, 0, TAU); ctx.fill();
      }
    } else {
      if (has) RS.Assets.drawAsset(ctx, 'props/flowers-white-patch', 0, 0, 0.26, { alpha: 0.4 });
      // Bare picked stems.
      for (let i = 0; i < 4; i++) {
        const sx = -16 + i * 10;
        ctx.strokeStyle = '#4f6a44'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(sx, 4); ctx.lineTo(sx + 1, -10); ctx.stroke();
        ctx.fillStyle = '#5d7a52';
        ctx.beginPath(); ctx.ellipse(sx - 1, -8, 2.4, 1.4, 0.6, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }

  // Silverwater fishing spot: shoreline ripples, bobber and a fish under the
  // water (procedural, since the art pack ships no fishing or water creature art).
  function drawFishNodeArt(ctx, node, time) {
    const depleted = node.state !== 'ready';
    const p = 0.5 + 0.5 * Math.sin(time * 2.6 + (node.seed % 70));
    ctx.save();
    ctx.lineJoin = 'round';
    if (!depleted) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
      g.addColorStop(0, 'rgba(120,220,255,' + (0.2 + 0.14 * p).toFixed(3) + ')');
      g.addColorStop(0.6, 'rgba(70,170,240,' + (0.08 + 0.05 * p).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(40,130,220,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, 0, 34, 20, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    // Ripple rings on the water.
    for (let i = 0; i < 3; i++) {
      const rr = 13 + i * 8 + (depleted ? 0 : (i === 0 ? p * 3 : 0));
      ctx.strokeStyle = depleted
        ? 'rgba(140,160,180,' + (0.5 - i * 0.12).toFixed(3) + ')'
        : 'rgba(160,230,255,' + (0.7 - i * 0.16).toFixed(3) + ')';
      ctx.lineWidth = 2.2 - i * 0.45;
      ctx.beginPath(); ctx.ellipse(0, 3, rr, rr * 0.42, 0, 0, TAU); ctx.stroke();
    }
    if (depleted) {
      ctx.strokeStyle = 'rgba(180,200,215,0.6)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(-12, 2); ctx.lineTo(-6, 6); ctx.moveTo(4, 4); ctx.lineTo(11, 2); ctx.stroke();
      ctx.restore();
      return;
    }
    // Fish silhouette under the surface.
    oShape(ctx, '#86cfea', OL, 1.7, function (c) {
      c.moveTo(-19, 5); c.lineTo(-12, 8);
      c.bezierCurveTo(-7, 1, 5, 1, 11, 6);
      c.bezierCurveTo(7, 11, -2, 14, -12, 10);
      c.lineTo(-19, 13); c.lineTo(-17, 8); c.closePath();
    });
    ctx.fillStyle = '#d8f4ff';
    ctx.beginPath(); ctx.ellipse(-2, 6, 3.4, 2.2, -0.2, 0, TAU); ctx.fill();
    ctx.fillStyle = OL;
    ctx.beginPath(); ctx.arc(4, 6.6, 1.2, 0, TAU); ctx.fill();
    // Bobber floating on the ripple with a short line to the shore.
    ctx.strokeStyle = 'rgba(235,246,255,0.8)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(16, 3); ctx.quadraticCurveTo(24, -8, 28, -20); ctx.stroke();
    const bob = p * 1.6;
    oShape(ctx, '#d8493c', OL, 1.8, function (c) { c.arc(14, -1 + bob, 5.4, 0, TAU); });
    ctx.fillStyle = '#f7e9df';
    ctx.beginPath(); ctx.arc(14, -1 + bob, 3.1, 0.15, Math.PI - 0.4); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.arc(12.6, -2.8 + bob, 1.4, 0, TAU); ctx.fill();
    // Splash glints.
    for (let i = 0; i < 2; i++) {
      const ph = time * 2.1 + i * 2.6 + (node.seed % 8);
      ctx.fillStyle = hexA('#d8f4ff', 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(ph)));
      ctx.beginPath(); ctx.arc(-8 + i * 16, -4 + Math.cos(ph) * 2, 1.3, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // Overlay rings and progress meters sized for the art-pack chests & shrines.
  LootSystem.prototype.drawOverlay = function (ctx, time, cam, viewW, viewH) {
    if (this.search) {
      const s = this.search;
      const sc = s.c;
      const frac = U.clamp(s.t / s.time, 0, 1);
      const nodeKind = s.kind === 'node';
      const zoom = (cam && cam.zoom) || 1;
      let ryOff = 64;
      if (!nodeKind) {
        ryOff = sc.type === 'drop' ? 56 : (sc.type === 'wreck' ? 154 : (sc.type === 'locker' ? 126 : 142));
      }
      ctx.save();
      if (RS.Scene3D && RS.Scene3D.ready) {
        // 3D: the ring floats above the projected container mouth.
        const sp = RS.Scene3D.containerScreen(sc);
        if (sp.ok) {
          ctx.translate(sp.x, sp.y - 8);
        } else {
          const vw2 = viewW || window.innerWidth || 1280;
          const vh2 = viewH || window.innerHeight || 800;
          ctx.translate(vw2 / 2, vh2 / 2);
        }
      } else {
        // Counter-scaled so the ring keeps its size at any camera zoom.
        ctx.translate(sc.x, sc.y);
        ctx.scale(1 / zoom, 1 / zoom);
        ctx.translate(0, -ryOff * zoom);
      }
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(20,14,8,0.85)';
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(143,123,85,0.45)';
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
      ctx.strokeStyle = nodeKind ? (NODE_SPARK[sc.type] || '#9fd8ff') : '#ffd166';
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, 16, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.stroke();
      ctx.font = '800 9px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff3c4';
      ctx.fillText(Math.round(frac * 100) + '%', 0, 1);
      ctx.restore();
    }
    // Coloured item-name labels over loot containers and drops.
    const vw = viewW || window.innerWidth || 1280;
    const vh = viewH || window.innerHeight || 800;
    const list = this.containers;
    if (RS.LootVis && RS.LootVis.beginLootLabelFrame) {
      // Highest-rarity drops claim their label spot first; lower ones move clear.
      RS.LootVis.beginLootLabelFrame();
      const order = [];
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (!c || c.state === 'empty' || !c.items || !c.items.length) continue;
        if (c.type !== 'drop' && c.state !== 'open') continue;
        const sm = RS.LootVis.containerSummary ? RS.LootVis.containerSummary(c) : null;
        order.push({ c: c, rank: sm && sm.pass ? sm.bestRank : -1, val: sm && sm.pass ? sm.totalValue : 0 });
      }
      order.sort(function (a, b) { return (b.rank - a.rank) || (b.val - a.val); });
      for (let i = 0; i < order.length; i++) {
        drawLootLabels(ctx, order[i].c, time, cam || this.camera, vw, vh, this.player);
      }
    } else {
      for (let i = 0; i < list.length; i++) {
        drawLootLabels(ctx, list[i], time, cam || this.camera, vw, vh, this.player);
      }
    }
  };

  // OSRS-coloured minimap markers (gold chests, amber ore, emerald salvage).
  // Locked chests/vaults read as amber padlock dots, hidden key stashes as
  // bright gold diamonds, and smashed barrels/crates disappear.
  LootSystem.prototype.drawMinimap = function (c, s) {
    const showLoot = !(RS.LootVis && RS.LootVis.getFlag && !RS.LootVis.getFlag('mapLoot'));
    const list = this.containers;
    for (let i = 0; i < list.length; i++) {
      if (!showLoot) break;
      const con = list[i];
      if (con.portal) continue;
      if (con.broken || con.state === 'empty') continue;
      const px = con.x * s, py = con.y * s;
      if (con.type === 'drop') {
        const sum = (RS.LootVis && RS.LootVis.containerSummary) ? RS.LootVis.containerSummary(con) : null;
        if (sum && !sum.pass) continue;
        c.fillStyle = (sum && sum.color) || '#ffb347';
        const dr = (sum && sum.bestRank >= 3) ? 2.6 : 1.9;
        c.beginPath(); c.arc(px, py, dr, 0, TAU); c.fill();
      } else if (con.journal) {
        // Tattered journal: pale parchment page when unread, dimmed once read.
        c.fillStyle = con.read ? '#8a7446' : '#f6dfa6';
        c.fillRect(px - 2, py - 2.2, 4, 4.4);
        c.fillStyle = '#3a2c12';
        c.fillRect(px - 0.9, py - 1.1, 1.8, 1);
        c.fillRect(px - 0.9, py + 0.5, 1.8, 1);
      } else if (con.type === 'keycache') {
        c.fillStyle = con.state === 'closed' ? '#ffe066' : '#a8934a';
        c.beginPath();
        c.moveTo(px, py - 3); c.lineTo(px + 2.6, py); c.lineTo(px, py + 3); c.lineTo(px - 2.6, py);
        c.closePath(); c.fill();
      } else if (con.state === 'closed' && con.locked) {
        c.fillStyle = '#e8a02c';
        c.fillRect(px - 2, py - 2, 4, 4);
        c.fillStyle = '#3a2c12';
        c.fillRect(px - 0.8, py - 0.8, 1.6, 1.6);
      } else {
        c.fillStyle = con.state === 'closed' ? '#ffd166' : '#b89a63';
        c.fillRect(px - 1.5, py - 1.5, 3, 3);
      }
    }
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.state !== 'ready') continue;
      const px = n.x * s, py = n.y * s;
      c.fillStyle = NODE_MAP[n.type] || '#8fe3b4';
      c.beginPath();
      c.moveTo(px, py - 2.4); c.lineTo(px + 2.1, py); c.lineTo(px, py + 2.4); c.lineTo(px - 2.1, py);
      c.closePath(); c.fill();
    }
  };

  RS.Loot = {
    TABLES,
    BOSS_GEAR_TABLE,
    BOSS_CORE_TABLE,
    CONTAINER_TYPES,
    NODE_TYPES,
    PACK_SLOTS,
    PACK_WEIGHT,
    INTERACT_REACH,
    AREA_LOOT_RADIUS,
    rollContainer,
    rollEnemyDrop,
    buildMapContainers,
    buildMapNodes,
    buildDungeonLoot,
    SHRINE_BUFFS,
    shrineBuffFor,
    LORE_NOTES,
  };
  RS.Lore = {
    NOTES: LORE_NOTES,
    byId: function (id) { return LORE_BY_ID[id] || null; },
    count: function () { return LORE_NOTES.length; },
  };
  RS.RaidInventory = RaidInventory;
  RS.LootSystem = LootSystem;
})();

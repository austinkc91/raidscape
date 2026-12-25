// Raidscape — Long-term progression: OSRS Collection Log, Rare Cosmetic Boss Pets,
// Biome Achievement Diaries with permanent perks, Grand Exchange dynamic market,
// and Clue Scroll Treasure Trails.
(function () {
  const RS = window.RS = window.RS || {};
  function fmtGp(v) {
    if (RS.Items && typeof RS.Items.formatValue === 'function') return RS.Items.formatValue(v);
    return String(Math.round(v || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' gp';
  }

  // =========================================================================
  // 1. RARE COSMETIC BOSS PETS
  // =========================================================================
  const PETS = [
    {
      id: 'pet_warlord', name: "Lil' Warlord", bossId: 'goblin_warlord', bossName: 'Goblin Warlord',
      chance: 0.025, color: '#ff7849', accent: '#ffd166', style: 'horned',
      desc: 'A miniature battle-scarred goblin chieftain who marches proudly at your heels.',
    },
    {
      id: 'pet_lich', name: 'Tiny Lich', bossId: 'lich', bossName: 'Lich of the Hollow',
      chance: 0.025, color: '#c48bff', accent: '#8ef5ff', style: 'skull',
      desc: 'A floating phylactery skull trailing violet arcane embers.',
    },
    {
      id: 'pet_treant', name: 'Sapling Guardian', bossId: 'elder_treant', bossName: 'Elder Treant',
      chance: 0.025, color: '#6fe89a', accent: '#d6ff8a', style: 'sprout',
      desc: 'A tiny living oakling crowned with glowing emerald leaves.',
    },
    {
      id: 'pet_matriarch', name: 'Frost Pup', bossId: 'wolf_matriarch', bossName: 'Wolf Matriarch',
      chance: 0.025, color: '#8fd0ff', accent: '#e6f7ff', style: 'pup',
      desc: 'A spirited silver-furred wolf pup born of the northern pack.',
    },
    {
      id: 'pet_archon', name: 'Voidling', bossId: 'dread_archon', bossName: 'Malakor, Dread Archon',
      chance: 0.05, color: '#ff52d9', accent: '#b784ff', style: 'orb',
      desc: 'A crackling shard of the Dread Spire that orbits softly behind its master.',
    },
    {
      id: 'pet_behemoth', name: 'Ember Golem', bossId: 'obsidian_behemoth', bossName: 'Vulkath, Obsidian Behemoth',
      chance: 0.05, color: '#ff8a3b', accent: '#ffe16b', style: 'golem',
      desc: 'A pocket-sized volcanic colossus whose magma core glows as it trots.',
    },
    {
      id: 'pet_sovereign', name: 'Abyssal Spawn', bossId: 'abyssal_sovereign', bossName: "Xal'theris, Abyssal Sovereign",
      chance: 0.05, color: '#5effb3', accent: '#9effe0', style: 'crown',
      desc: 'A miniature crowned abyssal spirit pulled from the Sovereign\'s Vault.',
    },
  ];
  const PET_BY_ID = {};
  const PET_BY_BOSS = {};
  for (let i = 0; i < PETS.length; i++) {
    PET_BY_ID[PETS[i].id] = PETS[i];
    PET_BY_BOSS[PETS[i].bossId] = PETS[i];
  }

  // =========================================================================
  // 2. OSRS COLLECTION LOG CATALOG
  // =========================================================================
  const LOG_SECTIONS = [
    {
      group: 'Bosses',
      cats: [
        { id: 'boss_dread_archon', name: 'Dread Archon', items: ['archon_staff', 'void_mantle', 'archon_signet', 'pet_archon'] },
        { id: 'boss_obsidian_behemoth', name: 'Obsidian Behemoth', items: ['obsidian_greatsword', 'behemoth_plate', 'molten_amulet', 'pet_behemoth'] },
        { id: 'boss_abyssal_sovereign', name: 'Abyssal Sovereign', items: ['sovereign_blade', 'sovereign_helm', 'abyssal_ring', 'pet_sovereign'] },
        { id: 'boss_goblin_warlord', name: 'Goblin Warlord', items: ['warlord_cleaver', 'spire_raid_key', 'pet_warlord'] },
        { id: 'boss_lich', name: 'Lich of the Hollow', items: ['lich_phylactery', 'abyssal_seal_key', 'pet_lich'] },
        { id: 'boss_elder_treant', name: 'Elder Treant', items: ['treant_heartwood', 'forge_raid_key', 'pet_treant'] },
        { id: 'boss_wolf_matriarch', name: 'Wolf Matriarch', items: ['matriarch_fang', 'forge_raid_key', 'pet_matriarch'] },
      ],
    },
    {
      group: 'Biomes',
      cats: [
        { id: 'biome_pines', name: 'Oldwood Pines', items: ['logs', 'willow_logs', 'ore', 'bronze_blade', 'iron_blade', 'wood_bow', 'hunter_bow', 'bandage'] },
        { id: 'biome_highlands', name: 'Frostpeak Foothills', items: ['mithril_ore', 'runite_ore', 'mithril_bar', 'runite_bar', 'mithril_blade', 'adamant_blade', 'rune_blade', 'coolant'] },
        { id: 'biome_mirebog', name: 'Mirebog Swamp', items: ['herb', 'ranarr_herb', 'torstol_herb', 'yew_logs', 'biogel', 'soul_gem', 'stamina_potion', 'prayer_potion'] },
        { id: 'biome_ruins', name: 'Ruined Haven', items: ['ether', 'rare_core', 'void_core', 'mystic_staff', 'arcane_wand', 'lunar_orb', 'astral_staff', 'tele_haven'] },
        { id: 'biome_shore', name: 'Silverwater Shore', items: ['fish', 'raw_salmon', 'raw_shark', 'cooked_trout', 'cooked_salmon', 'cooked_shark', 'dragonhide_bow', 'ranger_bow'] },
      ],
    },
    {
      group: 'Activities',
      cats: [
        { id: 'act_clues', name: 'Treasure Trails', items: ['clue_easy', 'clue_medium', 'clue_hard', 'clue_elite', 'casket_easy', 'casket_medium', 'casket_hard', 'casket_elite', 'ranger_boots', 'gilded_scimitar', 'third_age_staff', 'clue_crown'] },
        { id: 'act_raids', name: 'Dungeons & Raids', items: ['key', 'spire_raid_key', 'forge_raid_key', 'abyssal_seal_key', 'dragon_blade', 'void_orb', 'elite_bow', 'staff_archmage', 'blade_oathbreaker', 'bow_stormeye'] },
        { id: 'act_skilling', name: 'Skilling & Tools', items: ['bronze_pickaxe', 'iron_pickaxe', 'mithril_pickaxe', 'rune_pickaxe', 'bronze_hatchet', 'iron_hatchet', 'mithril_hatchet', 'rune_hatchet', 'wooden_rod', 'fly_rod', 'harpoon_rod', 'rune_harpoon', 'bronze_secateurs', 'iron_secateurs', 'magic_secateurs'] },
      ],
    },
  ];

  // Build unique item set for global Collection Log totals
  const ALL_LOG_CATS = [];
  const UNIQUE_LOG_ITEMS = {};
  for (let s = 0; s < LOG_SECTIONS.length; s++) {
    for (let c = 0; c < LOG_SECTIONS[s].cats.length; c++) {
      const cat = LOG_SECTIONS[s].cats[c];
      ALL_LOG_CATS.push(cat);
      for (let k = 0; k < cat.items.length; k++) {
        UNIQUE_LOG_ITEMS[cat.items[k]] = true;
      }
    }
  }
  const UNIQUE_LOG_ITEM_LIST = Object.keys(UNIQUE_LOG_ITEMS);

  // Canonical base item ID for Collection Log / Market lookups: strips the
  // unidentified veil prefix ("unid__"), the socket suffix ("__s2_...") and the
  // "~affix" variant suffix, e.g. "unid__plates~warded__s2_0.0" -> "plates".
  function canonicalBaseId(itemId) {
    let id = String(itemId || '');
    if (id.indexOf('unid__') === 0) id = id.slice(6);
    const sp = id.indexOf('__s');
    if (sp > 0) id = id.slice(0, sp);
    return id.split('~')[0];
  }

  function getItemCountInLog(itemId) {
    if (!RS.Save || !RS.Save.getCollectionLog) return 0;
    const cl = RS.Save.getCollectionLog();
    if (PET_BY_ID[itemId]) {
      const pt = RS.Save.getPets ? RS.Save.getPets() : null;
      return (pt && pt.unlocked && pt.unlocked[itemId]) ? 1 : 0;
    }
    return (cl.discovered && cl.discovered[itemId]) || 0;
  }

  function getCollectionTotals() {
    let found = 0;
    for (let i = 0; i < UNIQUE_LOG_ITEM_LIST.length; i++) {
      if (getItemCountInLog(UNIQUE_LOG_ITEM_LIST[i]) > 0) found++;
    }
    return { found: found, total: UNIQUE_LOG_ITEM_LIST.length };
  }

  function getCatTotals(cat) {
    let found = 0;
    for (let i = 0; i < cat.items.length; i++) {
      if (getItemCountInLog(cat.items[i]) > 0) found++;
    }
    return { found: found, total: cat.items.length };
  }

  function recordItem(itemId, categoryKey, count, opts) {
    if (!itemId || !RS.Save || !RS.Save.recordCollectionItem) return null;
    const base = canonicalBaseId(itemId);
    if (!base || base === 'coins') return null;
    const res = RS.Save.recordCollectionItem(base, categoryKey || null, count || 1, !!(opts && opts.skipSave));
    if (res && res.isNewGlobal && UNIQUE_LOG_ITEMS[base] && !(opts && opts.silent)) {
      const def = (RS.ITEMS && RS.ITEMS[base]) || PET_BY_ID[base];
      const name = def ? def.name : base;
      const toast = function () {
        showToast('COLLECTION LOG', 'New slot unlocked: ' + name, '#ffcf40');
      };
      // Deferred feedback: queued until an open transaction commits for real;
      // runs immediately outside transactions; dropped on abort so a rolled-
      // back unlock can never show a false cue (diary-notice precedent).
      if (RS.Save.txDefer) RS.Save.txDefer(toast);
      else toast();
    }
    if (res && res.isNewGlobal) evaluateDiaries(true);
    return res;
  }

  // =========================================================================
  // 3. BIOME ACHIEVEMENT DIARIES (EASY / MEDIUM / HARD / ELITE)
  // =========================================================================
  const DIARIES = [
    {
      biome: 'pines', name: 'Oldwood Pines', color: '#78d48c',
      tiers: [
        {
          tier: 'easy', label: 'Easy', perkLabel: '+5% Move Speed', perk: { moveMul: 0.05 },
          tasks: [
            { id: 'pines_visit', text: 'Set foot in Oldwood Pines', target: 1, get: function (s) { return s.prog['visit_pines'] || 0; } },
            { id: 'pines_kills_5', text: 'Slay 5 foes in Oldwood Pines', target: 5, get: function (s) { return s.prog['kill_pines'] || 0; } },
          ],
        },
        {
          tier: 'medium', label: 'Medium', perkLabel: '+10% Gathering Yield', perk: { gatherYieldMul: 0.10 },
          tasks: [
            { id: 'pines_gather_10', text: 'Harvest 10 resource nodes', target: 10, get: function (s) { return s.prog['gather_total'] || 0; } },
            { id: 'pines_kills_25', text: 'Slay 25 foes in Oldwood Pines', target: 25, get: function (s) { return s.prog['kill_pines'] || 0; } },
          ],
        },
        {
          tier: 'hard', label: 'Hard', perkLabel: '+8% Max Hitpoints', perk: { maxHpMul: 0.08 },
          tasks: [
            { id: 'pines_warlord_1', text: 'Defeat the Goblin Warlord', target: 1, get: function (s) { return s.bossKc('goblin_warlord'); } },
            { id: 'pines_extract_5', text: 'Successfully extract 5 raids', target: 5, get: function (s) { return s.stats.extractions || 0; } },
          ],
        },
        {
          tier: 'elite', label: 'Elite', perkLabel: '+10% All Skill XP', perk: { xpMul: 0.10 },
          tasks: [
            { id: 'pines_warlord_5', text: 'Defeat the Goblin Warlord 5 times', target: 5, get: function (s) { return s.bossKc('goblin_warlord'); } },
            { id: 'pines_skill_15', text: 'Reach Lv 15 Woodcutting or Mining', target: 15, get: function (s) { return Math.max(s.skillLv('woodcutting'), s.skillLv('mining')); } },
          ],
        },
      ],
    },
    {
      biome: 'highlands', name: 'Frostpeak Foothills', color: '#8fd0ff',
      tiers: [
        {
          tier: 'easy', label: 'Easy', perkLabel: '+5% Melee Damage', perk: { meleeDmgMul: 0.05 },
          tasks: [
            { id: 'high_visit', text: 'Explore Frostpeak Foothills', target: 1, get: function (s) { return s.prog['visit_highlands'] || 0; } },
            { id: 'high_kills_5', text: 'Slay 5 foes in Frostpeak Foothills', target: 5, get: function (s) { return s.prog['kill_highlands'] || 0; } },
          ],
        },
        {
          tier: 'medium', label: 'Medium', perkLabel: '+10% Gathering XP', perk: { gatherXpMul: 0.10 },
          tasks: [
            { id: 'high_mine_10', text: 'Mine 10 ore veins', target: 10, get: function (s) { return s.prog['gather_mining'] || 0; } },
            { id: 'high_kills_25', text: 'Slay 25 foes in Frostpeak Foothills', target: 25, get: function (s) { return s.prog['kill_highlands'] || 0; } },
          ],
        },
        {
          tier: 'hard', label: 'Hard', perkLabel: '+8% Damage Resistance', perk: { drBonus: 0.08 },
          tasks: [
            { id: 'high_log_15', text: 'Unlock 15 Collection Log slots', target: 15, get: function (s) { return s.logFound; } },
            { id: 'high_boss_3', text: 'Record 3 total boss kills', target: 3, get: function (s) { return s.totalBossKc; } },
          ],
        },
        {
          tier: 'elite', label: 'Elite', perkLabel: '+20% Boss Pet Luck', perk: { petLuckMul: 0.20 },
          tasks: [
            { id: 'high_behemoth_1', text: 'Slay Vulkath, Obsidian Behemoth', target: 1, get: function (s) { return s.bossKc('obsidian_behemoth'); } },
            { id: 'high_combat_20', text: 'Reach Lv 20 Attack or Defence', target: 20, get: function (s) { return Math.max(s.skillLv('attack'), s.skillLv('defence')); } },
          ],
        },
      ],
    },
    {
      biome: 'mirebog', name: 'Mirebog Swamp', color: '#78d4a8',
      tiers: [
        {
          tier: 'easy', label: 'Easy', perkLabel: '+15% HP & Mana Regen', perk: { regenMul: 0.15 },
          tasks: [
            { id: 'mire_visit', text: 'Venture into Mirebog Swamp', target: 1, get: function (s) { return s.prog['visit_mirebog'] || 0; } },
            { id: 'mire_kills_5', text: 'Slay 5 foes in Mirebog Swamp', target: 5, get: function (s) { return s.prog['kill_mirebog'] || 0; } },
          ],
        },
        {
          tier: 'medium', label: 'Medium', perkLabel: '+15% Food & Potion Healing', perk: { healMul: 0.15 },
          tasks: [
            { id: 'mire_herb_8', text: 'Forage 8 herb patches', target: 8, get: function (s) { return s.prog['gather_herblore'] || 0; } },
            { id: 'mire_kills_25', text: 'Slay 25 foes in Mirebog Swamp', target: 25, get: function (s) { return s.prog['kill_mirebog'] || 0; } },
          ],
        },
        {
          tier: 'hard', label: 'Hard', perkLabel: '+12% Max Mana', perk: { maxManaMul: 0.12 },
          tasks: [
            { id: 'mire_treant_1', text: 'Defeat the Elder Treant', target: 1, get: function (s) { return s.bossKc('elder_treant'); } },
            { id: 'mire_clue_2', text: 'Complete 2 Clue Scroll trails', target: 2, get: function (s) { return s.cluesDone; } },
          ],
        },
        {
          tier: 'elite', label: 'Elite', perkLabel: '-15% Spell Mana Cost', perk: { manaCostMul: -0.15 },
          tasks: [
            { id: 'mire_sov_1', text: "Slay Xal'theris, Abyssal Sovereign", target: 1, get: function (s) { return s.bossKc('abyssal_sovereign'); } },
            { id: 'mire_magic_15', text: 'Reach Lv 15 Magic or Herblore', target: 15, get: function (s) { return Math.max(s.skillLv('magic'), s.skillLv('herblore')); } },
          ],
        },
      ],
    },
    {
      biome: 'ruins', name: 'Ruined Haven', color: '#c99bff',
      tiers: [
        {
          tier: 'easy', label: 'Easy', perkLabel: '+10% Coin Drops', perk: { coinMul: 0.10 },
          tasks: [
            { id: 'ruins_visit', text: 'Step into Ruined Haven', target: 1, get: function (s) { return s.prog['visit_ruins'] || 0; } },
            { id: 'ruins_loot_10', text: 'Loot 10 chests or containers', target: 10, get: function (s) { return s.prog['loot_containers'] || 0; } },
          ],
        },
        {
          tier: 'medium', label: 'Medium', perkLabel: '+5% Critical Chance', perk: { critBonus: 0.05 },
          tasks: [
            { id: 'ruins_kills_25', text: 'Slay 25 foes in Ruined Haven', target: 25, get: function (s) { return s.prog['kill_ruins'] || 0; } },
            { id: 'ruins_craft_5', text: 'Craft 5 items at the Workbench', target: 5, get: function (s) { return s.stats.crafted || 0; } },
          ],
        },
        {
          tier: 'hard', label: 'Hard', perkLabel: '+10% Magic Damage', perk: { magicDmgMul: 0.10 },
          tasks: [
            { id: 'ruins_lich_1', text: 'Defeat the Lich of the Hollow', target: 1, get: function (s) { return s.bossKc('lich'); } },
            { id: 'ruins_raids_10', text: 'Complete 10 total raids', target: 10, get: function (s) { return s.stats.raids || 0; } },
          ],
        },
        {
          tier: 'elite', label: 'Elite', perkLabel: '+8% All Combat Damage', perk: { meleeDmgMul: 0.08, magicDmgMul: 0.08, rangedDmgMul: 0.08 },
          tasks: [
            { id: 'ruins_archon_1', text: 'Slay Malakor, Dread Archon', target: 1, get: function (s) { return s.bossKc('dread_archon'); } },
            { id: 'ruins_log_30', text: 'Unlock 30 Collection Log slots', target: 30, get: function (s) { return s.logFound; } },
          ],
        },
      ],
    },
    {
      biome: 'shore', name: 'Silverwater Shore', color: '#6fd4ff',
      tiers: [
        {
          tier: 'easy', label: 'Easy', perkLabel: '+5% Ranged Damage', perk: { rangedDmgMul: 0.05 },
          tasks: [
            { id: 'shore_visit', text: 'Visit Silverwater Shore', target: 1, get: function (s) { return s.prog['visit_shore'] || 0; } },
            { id: 'shore_kills_5', text: 'Slay 5 foes along the Shore', target: 5, get: function (s) { return s.prog['kill_shore'] || 0; } },
          ],
        },
        {
          tier: 'medium', label: 'Medium', perkLabel: '+5% Better Grand Exchange Prices', perk: { gePriceBonus: 0.05 },
          tasks: [
            { id: 'shore_fish_8', text: 'Catch 8 fish from water spots', target: 8, get: function (s) { return s.prog['gather_fishing'] || 0; } },
            { id: 'shore_ge_3', text: 'Complete 3 Grand Exchange trades', target: 3, get: function (s) { return s.geTrades; } },
          ],
        },
        {
          tier: 'hard', label: 'Hard', perkLabel: '+20% Clue Scroll Drop Rate', perk: { clueDropMul: 0.20 },
          tasks: [
            { id: 'shore_wolf_1', text: 'Defeat the Wolf Matriarch', target: 1, get: function (s) { return s.bossKc('wolf_matriarch'); } },
            { id: 'shore_clue_3', text: 'Complete 3 Clue Scroll trails', target: 3, get: function (s) { return s.cluesDone; } },
          ],
        },
        {
          tier: 'elite', label: 'Elite', perkLabel: '+15% Coin Drops & +15% Clue Rate', perk: { coinMul: 0.15, clueDropMul: 0.15 },
          tasks: [
            { id: 'shore_kills_150', text: 'Slay 150 total enemies', target: 150, get: function (s) { return s.stats.kills || 0; } },
            { id: 'shore_log_45', text: 'Unlock 45 Collection Log slots', target: 45, get: function (s) { return s.logFound; } },
          ],
        },
      ],
    },
  ];

  let cachedPerks = null;
  // Identity of the Save profile the perk cache was computed from. The cache is
  // only valid while this exact profile object is still live; resetSave/load/
  // txAbort each swap in a brand-new profile object, so a mismatch means the
  // cached perks belong to a profile that no longer exists and must be dropped.
  let cachedPerksProfile = null;

  // Live reference to the current persisted profile object (Save.data is a live
  // getter). Returns null when no Save is present.
  function currentProfile() {
    return (RS.Save && RS.Save.data) ? (typeof RS.Save.data === 'function' ? RS.Save.data() : RS.Save.data) : null;
  }

  // Only perks owned by the transaction-start profile can follow its
  // restored clone after txAbort. Leave a stale cache cold until next use.
  function perksForRollback() {
    const profile = currentProfile();
    return profile && profile === cachedPerksProfile ? cachedPerks : null;
  }

  function buildDiarySnapshot() {
    const raw = currentProfile() || {};
    const d = (RS.Save && RS.Save.getDiaries) ? RS.Save.getDiaries() : { progress: {}, claimed: {} };
    const bl = (RS.Save && RS.Save.getBossLog) ? RS.Save.getBossLog() : {};
    const mk = (RS.Save && RS.Save.getMarket) ? RS.Save.getMarket() : { trades: 0 };
    const cl = (RS.Save && RS.Save.getClues) ? RS.Save.getClues() : { totalCompleted: 0 };
    const logTot = getCollectionTotals();
    return {
      stats: raw.stats || {},
      prog: d.progress || {},
      claimed: d.claimed || {},
      bossKc: function (id) { return (bl[id] && bl[id].kills) || 0; },
      totalBossKc: (RS.Save && RS.Save.totalBossKills) ? RS.Save.totalBossKills() : 0,
      skillLv: function (id) { return (RS.Skills && RS.Skills.level) ? RS.Skills.level(id) : 1; },
      geTrades: mk.trades || 0,
      cluesDone: cl.totalCompleted || 0,
      logFound: logTot.found,
    };
  }

  function evaluateDiaries(notify, skipSave) {
    const snap = buildDiarySnapshot();
    const perks = {
      moveMul: 0, gatherYieldMul: 0, maxHpMul: 0, xpMul: 0,
      meleeDmgMul: 0, gatherXpMul: 0, drBonus: 0, petLuckMul: 0,
      regenMul: 0, healMul: 0, maxManaMul: 0, manaCostMul: 0,
      coinMul: 0, critBonus: 0, magicDmgMul: 0, rangedDmgMul: 0,
      gePriceBonus: 0, clueDropMul: 0,
    };
    let unlockedCount = 0;
    const totalTiers = DIARIES.length * 4;

    for (let b = 0; b < DIARIES.length; b++) {
      const diary = DIARIES[b];
      for (let t = 0; t < diary.tiers.length; t++) {
        const tierObj = diary.tiers[t];
        const key = diary.biome + '_' + tierObj.tier;
        let allDone = true;
        for (let k = 0; k < tierObj.tasks.length; k++) {
          const cur = tierObj.tasks[k].get(snap);
          if (cur < tierObj.tasks[k].target) { allDone = false; break; }
        }
        const isClaimed = !!snap.claimed[key] || allDone;
        if (allDone && !snap.claimed[key] && RS.Save && RS.Save.setDiaryClaimed) {
          // Inside a Grand Exchange transaction the claim must not trigger its
          // own write — the transaction's single commit persists it. Outside a
          // transaction behavior is unchanged (explicit skipSave, immediate).
          const txSave = !skipSave && RS.Save.txOpen && RS.Save.txOpen();
          RS.Save.setDiaryClaimed(key, skipSave || txSave);
          if (notify) {
            const toast = function () {
              showToast(
                'DIARY COMPLETE',
                diary.name + ' (' + tierObj.label + ') — ' + tierObj.perkLabel,
                diary.color || '#ffcf40'
              );
            };
            // Deferred feedback: queued until an open transaction commits for
            // real; runs immediately outside transactions; dropped on abort.
            if (RS.Save.txDefer) RS.Save.txDefer(toast);
            else toast();
          }
        }
        if (isClaimed) {
          unlockedCount++;
          const p = tierObj.perk || {};
          const pks = Object.keys(p);
          for (let j = 0; j < pks.length; j++) {
            perks[pks[j]] = (perks[pks[j]] || 0) + p[pks[j]];
          }
        }
      }
    }
    perks._unlocked = unlockedCount;
    perks._total = totalTiers;
    cachedPerks = perks;
    cachedPerksProfile = currentProfile();
    return perks;
  }

  function getDiaryPerks() {
    // Recompute whenever the backing profile object has been replaced (New Game
    // reset, durable load, or transaction abort) so a stale profile can never
    // leak its perks into a fresh one. Still O(1) per call in the common case —
    // one identity compare, no per-frame aggregate re-derivation.
    if (!cachedPerks || currentProfile() !== cachedPerksProfile) return evaluateDiaries(false);
    return cachedPerks;
  }

  // =========================================================================
  // 4. GRAND EXCHANGE DYNAMIC MARKET
  // =========================================================================
  const MARKET_TICK_MS = 5 * 60 * 1000; // 5 minutes between automatic market waves
  const MARKET_EVENTS = [
    { id: 'ore_shortage', title: 'Runite & Ore Shortage', desc: 'Smithing ores & bars surge +28%', match: ['ore', 'mithril_ore', 'runite_ore', 'mithril_bar', 'runite_bar', 'scrap_metal'], mul: 1.28, color: '#ffcf40' },
    { id: 'herb_glut', title: 'Mirebog Herb Surplus', desc: 'Herbs & potions dip -18%', match: ['herb', 'ranarr_herb', 'torstol_herb', 'stamina_potion', 'prayer_potion', 'super_restore'], mul: 0.82, color: '#6fe89a' },
    { id: 'rune_boom', title: 'Mage Guild Rune Demand', desc: 'Runes & teleports rally +24%', match: ['rune_fire', 'rune_frost', 'rune_storm', 'rune_void', 'tele_haven', 'tele_shrine', 'tele_gate', 'ether'], mul: 1.24, color: '#c48bff' },
    { id: 'fish_bounty', title: 'Silverwater Catch Bounty', desc: 'Fish & cooked rations dip -16%', match: ['fish', 'raw_salmon', 'raw_shark', 'cooked_trout', 'cooked_salmon', 'cooked_shark'], mul: 0.84, color: '#6fd4ff' },
    { id: 'arms_rush', title: 'Raiders Arms Rush', desc: 'Weapons & raid keys climb +22%', match: ['spire_raid_key', 'forge_raid_key', 'abyssal_seal_key', 'key', 'dragon_blade', 'rune_blade', 'staff_inferno', 'stormbow'], mul: 1.22, color: '#ff8a4c' },
    { id: 'calm', title: 'Steady Exchange', desc: 'Normal trading across the Grand Exchange', match: [], mul: 1.0, color: '#d6c69c' },
  ];

  // Curated stock available to BUY at the Grand Exchange (SELL accepts any non-coin item in bank)
  const MARKET_CATALOG = [
    // Materials
    'ore', 'mithril_ore', 'runite_ore', 'mithril_bar', 'runite_bar',
    'logs', 'willow_logs', 'yew_logs', 'herb', 'ranarr_herb', 'torstol_herb',
    'ether', 'scrap_metal', 'alloy_plate', 'coolant', 'soul_gem', 'rare_core',
    // Consumables & Runes
    'bandage', 'medkit', 'stim', 'mana_potion', 'greater_mana',
    'cooked_trout', 'cooked_salmon', 'cooked_shark',
    'stamina_potion', 'prayer_potion', 'super_restore',
    'tele_haven', 'tele_shrine', 'tele_gate',
    'rune_fire', 'rune_frost', 'rune_storm', 'rune_void',
    // Tools & Keys
    'key', 'spire_raid_key', 'forge_raid_key', 'abyssal_seal_key',
    'iron_pickaxe', 'mithril_pickaxe', 'rune_pickaxe',
    'iron_hatchet', 'mithril_hatchet', 'rune_hatchet',
    'fly_rod', 'harpoon_rod', 'rune_harpoon',
    'iron_secateurs', 'magic_secateurs',
    // Weapons & Ammo
    'steel_blade', 'mithril_blade', 'adamant_blade', 'rune_blade', 'dragon_blade',
    'arcane_wand', 'lunar_orb', 'astral_staff', 'staff_inferno',
    'hunter_bow', 'dragonhide_bow', 'ranger_bow', 'stormbow',
    'wood_arrows', 'iron_arrows', 'steel_arrows', 'rune_arrows', 'dragon_arrows',
    // Clue Scrolls
    'clue_easy', 'clue_medium',
  ];

  // Dawn Expedition Kit — one clearly itemized market bundle: 2 bandage,
  // 2 mana_potion, 5 rune_fire. Priced at the exact sum of the native
  // getMarketQuote buy prices at accept time; no discount, no new gear.
  const EXPEDITION_KIT = [
    ['bandage', 2],
    ['mana_potion', 2],
    ['rune_fire', 5],
  ];

  function ensureMarketPrice(mk, itemId) {
    if (!mk.prices[itemId]) {
      // Deterministic-ish initial offset so prices look alive immediately
      let h = 2166136261;
      for (let i = 0; i < itemId.length; i++) {
        h ^= itemId.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      const u = ((h >>> 0) % 1000) / 1000;
      const startMul = +(0.88 + u * 0.24).toFixed(3);
      mk.prices[itemId] = { mul: startMul, prev: startMul, history: [startMul] };
    }
    return mk.prices[itemId];
  }

  function tickMarket(force) {
    if (!RS.Save || !RS.Save.getMarket) return null;
    const mk = RS.Save.getMarket();
    const now = Date.now();
    if (!force && mk.lastTickAt && (now - mk.lastTickAt) < MARKET_TICK_MS) {
      return mk;
    }
    mk.tick = (mk.tick || 0) + 1;
    mk.lastTickAt = now;
    const ev = MARKET_EVENTS[Math.floor(Math.random() * MARKET_EVENTS.length)];
    mk.event = { id: ev.id, title: ev.title, desc: ev.desc, color: ev.color, mul: ev.mul, match: ev.match };

    // Collect all known market item IDs + stash item IDs
    const idSet = {};
    for (let i = 0; i < MARKET_CATALOG.length; i++) idSet[MARKET_CATALOG[i]] = true;
    const _sd = RS.Save ? (typeof RS.Save.data === 'function' ? RS.Save.data() : RS.Save.data) : null;
    const stash = (_sd && _sd.stash) || [];
    for (let i = 0; i < stash.length; i++) {
      const b = canonicalBaseId(stash[i].id);
      if (b && b !== 'coins') idSet[b] = true;
    }
    const keys = Object.keys(idSet);
    for (let i = 0; i < keys.length; i++) {
      const id = keys[i];
      const p = ensureMarketPrice(mk, id);
      p.prev = p.mul;
      const target = (ev.match && ev.match.indexOf(id) !== -1) ? ev.mul : 1.0;
      // Mean-reverting step + random market noise
      const drift = (target - p.mul) * 0.35;
      const noise = (Math.random() - 0.5) * 0.22;
      const next = Math.max(0.68, Math.min(1.48, +(p.mul + drift + noise).toFixed(3)));
      p.mul = next;
      if (!Array.isArray(p.history)) p.history = [];
      p.history.push(next);
      if (p.history.length > 8) p.history.shift();
    }
    if (RS.Save.save) RS.Save.save();
    return mk;
  }

  function getMarketQuote(itemId) {
    if (!RS.ITEMS) return null;
    const baseId = canonicalBaseId(itemId);
    const def = RS.ITEMS[itemId] || RS.ITEMS[baseId];
    if (!def || baseId === 'coins') return null;
    const mk = tickMarket(false) || { prices: {} };
    const p = ensureMarketPrice(mk, baseId);
    const perks = getDiaryPerks();
    const perkBonus = perks.gePriceBonus || 0;
    const baseVal = Math.max(1, Math.round(def.value || 10));
    // Sell gives ~88% * marketMul (+5% with Shore Medium Diary)
    // Buy costs ~108% * marketMul (-5% with Shore Medium Diary)
    const sellPrice = Math.max(1, Math.round(baseVal * p.mul * (0.88 + perkBonus)));
    const buyPrice = Math.max(2, Math.round(baseVal * p.mul * (1.08 - perkBonus)));
    const pct = Math.round((p.mul - 1) * 100);
    const delta = p.mul - (p.prev || p.mul);
    return {
      id: itemId, baseId: baseId, def: def, baseVal: baseVal,
      mul: p.mul, pct: pct, delta: delta,
      history: p.history || [p.mul],
      sellPrice: sellPrice, buyPrice: buyPrice,
    };
  }

  // Grand Exchange quantities must be exact finite positive integers; anything
  // else (fractions, NaN, Infinity, negatives, non-numbers) is rejected, never
  // coerced or floored — a trade only happens at the stated quantity.
  function tradeQty(qty) {
    if (typeof qty !== 'number' || !isFinite(qty) || qty < 1 || Math.floor(qty) !== qty) return null;
    return qty;
  }

  // ---- Grand Exchange trade transaction helpers --------------------------
  // A trade is one atomic unit built on the shipped durable Save API: txBegin
  // snapshots the whole profile and every incidental save (cold market tick,
  // diary claims) is deferred while the transaction is open, txCommit performs
  // the single real write and returns its actual success, and txAbort restores
  // the exact pre-trade profile. Nothing is monkeypatched and an aborted trade
  // is never persisted.
  function geTradeData() {
    return typeof RS.Save.data === 'function' ? RS.Save.data() : RS.Save.data;
  }

  // Capture the stash identity state BEFORE anything side-effectful (quotes,
  // cold market ticks, diary preflight) or txBegin runs: the exact array
  // instance, the retained entry refs and the original counts. Save.txAbort
  // swaps in a deep clone, so re-attaching these on abort is the only way to
  // keep outside references to the stash valid even for pure no-op rejections
  // whose body never registered a mutation. Returns null when the stash is
  // not a real array (malformed state — nothing to re-attach).
  function geCaptureStash() {
    const stash = geTradeData().stash;
    if (!Array.isArray(stash)) return null;
    const refs = stash.slice();
    const counts = refs.map(function (e) { return e && typeof e.count === 'number' ? e.count : 0; });
    return [stash, refs, counts];
  }

  function geRunTransaction(body) {
    // Fail closed when the durable transaction API is unavailable: no
    // mutation, no trade, no feedback.
    if (!RS.Save || !RS.Save.txOpen || !RS.Save.txBegin || !RS.Save.txCommit || !RS.Save.txAbort) {
      return { ok: false, msg: 'Bank unavailable — trade not possible' };
    }
    // Identity state captured before any side-effectful call.
    const pre = geCaptureStash();
    // Never nest: an already-open transaction owns persistence. Reject without
    // writes, mutation or feedback and leave the outer owner's depth/state
    // untouched — no false success riding on the parent's durability.
    if (RS.Save.txOpen()) return { ok: false, msg: 'Bank busy — try again' };
    const perksBefore = perksForRollback();
    let keep = null; // [stash, refs, counts] registered by the trade body
    RS.Save.txBegin();
    let result = null;
    try {
      result = body(function (stash, refs, counts) { keep = [stash, refs, counts]; });
    } catch (err) {
      result = { ok: false, msg: 'Trade failed — Bank restored' };
    }
    const done = !!(result && result.ok);
    const committed = done ? RS.Save.txCommit() : false;
    if (!committed) {
      // Rejected or real write failure: roll the in-memory profile back to the
      // exact pre-trade state. txAbort swaps in a deep clone, so re-attach the
      // retained original stash array/entries/order/counts on top of it —
      // body-registered state when present, otherwise the pre-captured state
      // (covers preflight no-ops that returned before any mutation was
      // registered). No write happens here, so nothing about the aborted
      // attempt persists.
      RS.Save.txAbort();
      const rb = keep || pre;
      if (rb) geRollbackStash(RS.Save.data, rb[0], rb[1], rb[2]);
      cachedPerks = perksBefore;
      cachedPerksProfile = perksBefore ? currentProfile() : null;
      if (done) return { ok: false, msg: 'Storage full — trade not saved, Bank restored' };
      return result;
    }
    return result;
  }

  // Exact rollback: same stash array instance, same entry objects, same order
  // and counts as before the trade attempt (entry counts may have been mutated
  // in place by the removal/credit, so they are restored from the snapshot).
  function geRollbackStash(data, stash, refs, counts) {
    data.stash = stash;
    stash.length = 0;
    for (let i = 0; i < refs.length; i++) {
      refs[i].count = counts[i];
      stash.push(refs[i]);
    }
  }

  function buyItem(itemId, qty) {
    const n = tradeQty(qty);
    if (n === null) return { ok: false, msg: 'Enter a valid quantity' };
    if (!RS.Save) return { ok: false, msg: 'Item unavailable' };
    return geRunTransaction(function (keep) {
      const q = getMarketQuote(itemId);
      if (!q) return { ok: false, msg: 'Item unavailable' };
      const totalCost = q.buyPrice * n;
      const coins = RS.Save.stashCount('coins');
      if (coins < totalCost) return { ok: false, msg: 'Need ' + fmtGp(totalCost) + ' (have ' + fmtGp(coins) + ')' };
      const sd = geTradeData();
      const stash = sd.stash;
      const refs = stash.slice();
      const counts = refs.map(function (e) { return e.count; });
      // Register exact-rollback state before any mutation; the transaction
      // wrapper aborts (profile + stash identity) on any failed step.
      keep(stash, refs, counts);
      const mk = RS.Save.getMarket();
      const goodsBefore = RS.Save.stashCount(q.baseId);
      // Only credit goods once the coin debit actually succeeded.
      if (!RS.Save.removeFromStash('coins', totalCost)) return { ok: false, msg: 'Coin payment failed' };
      // Verify the debit really landed: a true-returning silent no-op, short
      // or over debit must abort the trade instead of paying nothing.
      if (RS.Save.stashCount('coins') !== coins - totalCost) {
        return { ok: false, msg: 'Coin payment failed — trade reversed' };
      }
      // Mutations stay in memory until the transaction's single commit, so
      // goods + trade counter + any diary claim persist as one unit.
      RS.Save.addToStash([{ id: q.baseId, count: n }], true);
      // addToStash is void by design — verify the credit really landed;
      // otherwise the transaction aborts instead of reporting false success.
      if (RS.Save.stashCount(q.baseId) !== goodsBefore + n) {
        return { ok: false, msg: 'Bank credit failed — trade reversed' };
      }
      mk.trades = (mk.trades || 0) + 1;
      try {
        // Claims save nothing of their own; the toast is deferred to commit.
        evaluateDiaries(true, true);
      } catch (eDiary) {
        // Diary evaluation is a bonus; never fail a completed trade on it.
      }
      return { ok: true, msg: 'Bought ' + n + '× ' + q.def.name + ' for ' + fmtGp(totalCost), cost: totalCost };
    });
  }

  // Dawn Expedition Kit checkout: one atomic native trade built on the same
  // geRunTransaction exact-rollback machinery as a single-item buy. Quotes are
  // recalculated live inside the transaction (accept-time pricing); the debit
  // is the exact summed buy cost (verified to land before any credit), every
  // credit is verified to land, the trade counter increments once, and the
  // single durable write happens at commit. No auto-equip, no extra diary
  // rewards beyond the standard trade claim.
  // expectedTotal (optional): the total price shown on the UI confirmation
  // step. When supplied, a live recalculation that no longer matches it
  // refuses the trade (stale:true, zero mutation, no write) instead of
  // silently charging a different price; direct calls without it keep the
  // accept-time pricing default.
  function buyExpeditionKit(expectedTotal) {
    if (!RS.Save) return { ok: false, msg: 'Item unavailable' };
    const wantTotal = (typeof expectedTotal === 'number' && isFinite(expectedTotal)) ? expectedTotal : null;
    return geRunTransaction(function (keep) {
      // Accept-time pricing: exact sum of live buy quotes, no discount.
      const quotes = [];
      let totalCost = 0;
      for (let i = 0; i < EXPEDITION_KIT.length; i++) {
        const id = EXPEDITION_KIT[i][0], n = EXPEDITION_KIT[i][1];
        const q = getMarketQuote(id);
        if (!q) return { ok: false, msg: 'Expedition supplies unavailable' };
        quotes.push(q);
        totalCost += q.buyPrice * n;
      }
      // Stale-confirmation guard: prices moved since the confirmed total was
      // shown. Refuse before any mutation — the wrapper aborts with the exact
      // pre-trade state and no durable write.
      if (wantTotal !== null && totalCost !== wantTotal) {
        return { ok: false, stale: true, msg: 'Prices moved — kit now ' + fmtGp(totalCost) + '. Confirm again.' };
      }
      const coins = RS.Save.stashCount('coins');
      if (coins < totalCost) return { ok: false, msg: 'Need ' + fmtGp(totalCost) + ' (have ' + fmtGp(coins) + ')' };
      const sd = geTradeData();
      const stash = sd.stash;
      const refs = stash.slice();
      const counts = refs.map(function (e) { return e.count; });
      // Register exact-rollback state before any mutation; the wrapper aborts
      // (profile + stash identity) on any failed step or refused commit.
      keep(stash, refs, counts);
      const mk = RS.Save.getMarket();
      const before = EXPEDITION_KIT.map(function (row) { return RS.Save.stashCount(row[0]); });
      // Debit the exact coin balance once; credit goods only after it lands.
      if (!RS.Save.removeFromStash('coins', totalCost)) return { ok: false, msg: 'Coin payment failed' };
      // Verify the debit really landed: a true-returning silent no-op, short
      // or over debit must abort the whole bundle instead of paying nothing.
      if (RS.Save.stashCount('coins') !== coins - totalCost) {
        return { ok: false, msg: 'Coin payment failed — trade reversed' };
      }
      const rows = EXPEDITION_KIT.map(function (row) { return { id: row[0], count: row[1] }; });
      RS.Save.addToStash(rows, true);
      // addToStash is void by design — verify every credit really landed;
      // one missing credit aborts the whole bundle instead of partial success.
      for (let i = 0; i < rows.length; i++) {
        if (RS.Save.stashCount(rows[i].id) !== before[i] + rows[i].count) {
          return { ok: false, msg: 'Bank credit failed — trade reversed' };
        }
      }
      mk.trades = (mk.trades || 0) + 1;
      try {
        // Claims save nothing of their own; the toast is deferred to commit.
        evaluateDiaries(true, true);
      } catch (eDiary) {
        // Diary evaluation is a bonus; never fail a completed trade on it.
      }
      return { ok: true, msg: 'Bought Dawn Expedition Kit for ' + fmtGp(totalCost), cost: totalCost };
    });
  }

  function sellItem(itemId, qty) {
    const n = tradeQty(qty);
    if (n === null) return { ok: false, msg: 'Enter a valid quantity' };
    if (!RS.Save) return { ok: false, msg: 'Cannot sell item' };
    return geRunTransaction(function (keep) {
      const q = getMarketQuote(itemId);
      if (!q) return { ok: false, msg: 'Cannot sell item' };
      // Equipped/loadout copies are reserved: only spares may be sold.
      const spare = RS.Save.spareCount(itemId);
      if (spare <= 0) return { ok: false, msg: 'None sellable in Bank (equipped gear is reserved)' };
      const take = Math.min(spare, n);
      const totalGain = q.sellPrice * take;
      const sd = geTradeData();
      const stash = sd.stash;
      const refs = stash.slice();
      const counts = refs.map(function (e) { return e.count; });
      // Register exact-rollback state before any mutation (see buyItem).
      keep(stash, refs, counts);
      const mk = RS.Save.getMarket();
      const coinsBefore = RS.Save.stashCount('coins');
      // Never credit proceeds unless the removal actually happened.
      if (!RS.Save.removeFromStash(itemId, take)) return { ok: false, msg: 'Could not remove item from Bank' };
      // Mutations stay in memory; the transaction's single commit persists all.
      RS.Save.addToStash([{ id: 'coins', count: totalGain }], true);
      if (RS.Save.stashCount('coins') !== coinsBefore + totalGain) {
        return { ok: false, msg: 'Bank credit failed — trade reversed' };
      }
      mk.trades = (mk.trades || 0) + 1;
      try {
        evaluateDiaries(true, true);
      } catch (eDiary) {
        // Diary evaluation is a bonus; never fail a completed trade on it.
      }
      return { ok: true, msg: 'Sold ' + take + '× ' + q.def.name + ' for ' + fmtGp(totalGain), gain: totalGain };
    });
  }

  // =========================================================================
  // 5. CLUE SCROLL TREASURE TRAILS
  // =========================================================================
  const CLUE_SPOTS = [
    // Oldwood Pines
    { id: 'haven_south', biome: 'pines', name: 'Haven Crossroads', x: 11900, y: 8650, riddle: 'Dig where the southern lantern meets the crossroads of Wayfarer\'s Rest.' },
    { id: 'lumber_mill', biome: 'pines', name: 'Lumber Village', x: 4650, y: 2450, riddle: 'Search beside the golden wheat north of Lumber Village.' },
    { id: 'pines_grove', biome: 'pines', name: 'Oldwood Clearing', x: 9600, y: 5200, riddle: 'An ancient pine stump marks buried silver west of the Warlord\'s trail.' },
    // Silverwater Shore
    { id: 'silverwater_pier', biome: 'shore', name: 'Port Silverwater', x: 18400, y: 12400, riddle: 'Dig where salt air blows across the piers of Port Silverwater.' },
    { id: 'shore_grotto', biome: 'shore', name: 'Silverwater Cove', x: 19600, y: 10900, riddle: 'Seek the crescent sand near Silverwater Grotto.' },
    { id: 'shore_watch', biome: 'shore', name: 'Lakeshore Beacon', x: 16800, y: 12900, riddle: 'Beneath the south-eastern shoreline bluff lies a smuggler\'s cache.' },
    // Mirebog Swamp
    { id: 'stilt_field', biome: 'mirebog', name: 'Stilt Village', x: 8050, y: 10900, riddle: 'Dig near the marsh barley beside Stilt Village.' },
    { id: 'mire_hollow', biome: 'mirebog', name: 'Sunken Hollow', x: 10800, y: 12650, riddle: 'Three drowned willows guard a coffer along the Mirebog causeway.' },
    { id: 'mire_grove', biome: 'mirebog', name: 'Treant Overlook', x: 10500, y: 7100, riddle: 'Search the mossy roots south of the Elder Treant\'s glade.' },
    // Ruined Haven
    { id: 'highstone_gate', biome: 'ruins', name: 'Highstone Keep', x: 14100, y: 12800, riddle: 'Dig beside the weathered outer flagstones of Highstone Keep.' },
    { id: 'ruins_crypt', biome: 'ruins', name: 'Haven Crypts', x: 15500, y: 5600, riddle: 'Where broken pillars cast long shadows near Haven Crypts.' },
    { id: 'ruins_abbey', biome: 'ruins', name: 'Crossroads Ruins', x: 7400, y: 9000, riddle: 'Search the silent courtyard west of the ruined road.' },
    // Frostpeak Foothills
    { id: 'frost_pass', biome: 'highlands', name: 'Frostpeak Pass', x: 16900, y: 4250, riddle: 'Dig beneath the windswept cairn along Frostpeak Pass.' },
    { id: 'frost_ridge', biome: 'highlands', name: 'Frostpeak Foothills', x: 18200, y: 5900, riddle: 'Cold shale hides a prospector\'s chest south of the Frostpeak ridge.' },
    { id: 'frost_mine', biome: 'highlands', name: 'Frostpeak Mine Trail', x: 20600, y: 6300, riddle: 'Follow the iron cart tracks into the Frostpeak foothills and dig.' },
  ];

  const CLUE_TIER_META = {
    easy:   { name: 'Easy',   steps: 1, color: '#5fe0a0', itemId: 'clue_easy',   casketId: 'casket_easy',   coins: [280, 620] },
    medium: { name: 'Medium', steps: 2, color: '#4da3ff', itemId: 'clue_medium', casketId: 'casket_medium', coins: [750, 1550] },
    hard:   { name: 'Hard',   steps: 3, color: '#c07bff', itemId: 'clue_hard',   casketId: 'casket_hard',   coins: [1700, 3400] },
    elite:  { name: 'Elite',  steps: 3, color: '#ffb347', itemId: 'clue_elite',  casketId: 'casket_elite',  coins: [3600, 7200] },
  };

  function rollTrailSteps(tier) {
    const meta = CLUE_TIER_META[tier] || CLUE_TIER_META.easy;
    const pool = CLUE_SPOTS.slice();
    // Shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    return pool.slice(0, meta.steps).map(function (s) {
      return { id: s.id, biome: s.biome, name: s.name, x: s.x, y: s.y, riddle: s.riddle };
    });
  }

  // ---- 34adv journal-clue vault chain -------------------------------------
  // An earned lore journal can anchor a REGIONAL clue: a two-step trail tied
  // to two exact physical places in one continent region, whose finale
  // unseals a real hidden vault. Its single Reward Casket is carried in the
  // pack until extraction — never banked remotely, never re-minted. Legacy
  // Isle scrolls (no regionId) keep the old bank-casket completion untouched.
  const REGIONAL_CLUES = {
    verdant: {
      regionId: 'verdant',
      loreId: 'verdant_lantern_vault_journal',
      tier: 'easy',
      // 34adv: the authored story checkpoint earned when this region's clue
      // finale actually unlocks the vault. Durable via Save's story store so
      // earned narrative survives MIA/KIA; never grants anything itself.
      finaleCheckpoint: 'verdant_lantern_vault_unlocked',
    },
  };

  function regionalClueByLore(loreId) {
    for (const key in REGIONAL_CLUES) {
      if (REGIONAL_CLUES[key] && REGIONAL_CLUES[key].loreId === loreId) return REGIONAL_CLUES[key];
    }
    return null;
  }

  // Deterministic nearby open-ground scan: ring offsets around an anchor that
  // are in bounds and genuinely walkable at the player footprint — the same
  // isBlocked(x, y, 22) predicate the dig postconditions verify.
  function findOpenSpotNear(world, x, y, minR, maxR) {
    if (!world || typeof world.isBlocked !== 'function') return null;
    for (let ring = 0; ring < 26; ring++) {
      const r = minR + ring * 28;
      if (r > maxR) break;
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2 + ring * 0.8;
        const sx = Math.round(x + Math.cos(a) * r);
        const sy = Math.round(y + Math.sin(a) * r);
        if (sx < 48 || sy < 48 || sx > world.w - 48 || sy > world.h - 48) continue;
        if (world.isBlocked(sx, sy, 22)) continue;
        return { x: sx, y: sy };
      }
    }
    return null;
  }

  // First eligible read of a regional journal starts its trail. One durable
  // commit under the same transaction contract as bank activation: the
  // started flag and the complete trail land together or not at all, and an
  // active trail, an already-started or already-looted chain is never
  // overwritten — the chain runs exactly once, ever.
  function startRegionalClue(world, journalCon, vaultCon) {
    const reg = journalCon ? regionalClueByLore(journalCon.loreId) : null;
    if (!reg || !world || !world.region || world.region.id !== reg.regionId) return false;
    if (!RS.Save || !RS.Save.getClues || !RS.Save.getRegionalVault || !RS.Save.setRegionalVaultFlag) return false;
    const clues = RS.Save.getClues();
    if (clues && clues.active) return false; // never displace a legacy or in-progress trail
    const prior = RS.Save.getRegionalVault(reg.regionId);
    // Once, durable — except a genuine orphan: started=true but never
    // unlocked and never looted, with no active trail (an ordinary bank START
    // once replaced it). Such a profile really earned the journal and the
    // vault still waits sealed, so a reread re-anchors a fresh valid
    // two-step trail. It never re-awards lore XP (readJournal owns that,
    // once), never grants the bank casket and never bypasses the vault; an
    // unlocked or looted chain never restarts.
    const orphan = !!(prior && prior.started && !prior.unlocked && !prior.looted);
    if (orphan) {
      if (RS.Save.isLoreRead && !RS.Save.isLoreRead(reg.loreId)) return false;
      if (!vaultCon || typeof vaultCon.x !== 'number') return false; // need the actual sealed vault
    }
    if (!prior || prior.looted || (prior.started && !orphan)) return false; // once, durable
    const anchor = (journalCon && typeof journalCon.x === 'number') ? journalCon : null;
    if (!anchor) return false;
    const s0 = findOpenSpotNear(world, anchor.x, anchor.y, 70, 760);
    const vAnchor = (vaultCon && typeof vaultCon.x === 'number') ? vaultCon : anchor;
    const s1 = findOpenSpotNear(world, vAnchor.x, vAnchor.y, 60, 520);
    if (!s0 || !s1) return false; // no genuine physical spot: the journal stays pure lore
    const intended = {
      tier: reg.tier,
      step: 0,
      totalSteps: 2,
      startedAt: Date.now(),
      regionId: reg.regionId,
      journalLoreId: reg.loreId,
      steps: [
        { id: 'verdant_lantern_shade', biome: 'verdant', regionId: 'verdant', name: 'The Lantern-Keeper\'s Shade', x: s0.x, y: s0.y, riddle: 'Where the keeper first hung the lantern, beneath the split bough.' },
        { id: 'verdant_lantern_vault', biome: 'verdant', regionId: 'verdant', name: 'The Sealed Lantern Vault', x: s1.x, y: s1.y, riddle: 'At the vault\'s foot the ledger ends — dig where lantern light cannot reach.' },
      ],
    };
    const res = clueRunTransaction(function () {
      RS.Save.setRegionalVaultFlag(reg.regionId, 'started', true, true);
      // Keep the expected steps private even if the setter edits its input.
      RS.Save.setActiveClue(deepCopyTrail(intended), true);
      if (!clueTrailCommitted(intended)) return { ok: false, msg: 'Ledger trail failed — profile intact' };
      const after = RS.Save.getRegionalVault(reg.regionId);
      if (!after || !after.started) return { ok: false, msg: 'Ledger trail failed — profile intact' };
      // 34adv durable earned story: legitimately anchoring the trail by the
      // journal is also an authored narrative checkpoint. Same single commit;
      // idempotent, so an orphan re-anchor never duplicates and a failed
      // write aborts the whole attempt with zero persistence.
      if (RS.Save.recordStoryCheckpoint && RS.Save.isStoryCheckpointEarned) {
        RS.Save.recordStoryCheckpoint(reg.regionId, reg.loreId, true);
        if (!RS.Save.isStoryCheckpointEarned(reg.regionId, reg.loreId)) {
          return { ok: false, msg: 'Ledger trail failed — profile intact' };
        }
      }
      RS.Save.txDefer(function () {
        if (RS.Render && journalCon) RS.Render.spawnFloat('THE LEDGER NAMES A VAULT', journalCon.x, journalCon.y - 56, '#5fe0a0', 15);
        showToast('THE LANTERN-KEEPER\'S LEDGER', 'Two digs lie hidden in Verdant Hollow. Follow the marks and unseal what they name.', '#5fe0a0');
      });
      return { ok: true };
    });
    return !!(res && res.ok);
  }

  // Bank-side clue activation / casket opening share the Grand Exchange
  // transaction contract: fail closed when the durable tx API is missing, no
  // nesting (an open transaction owns persistence), one commit that must
  // really reach storage, exact snapshot rollback otherwise, and every piece
  // of player feedback (toasts, runtime loot memory) queued via txDefer so it
  // only fires after the commit succeeds and is dropped with an aborted
  // attempt.
  function clueRunTransaction(body) {
    if (!RS.Save || !RS.Save.txOpen || !RS.Save.txBegin || !RS.Save.txCommit ||
        !RS.Save.txAbort || !RS.Save.txDefer) {
      return { ok: false, msg: 'Bank unavailable — try again' };
    }
    if (RS.Save.txOpen()) return { ok: false, msg: 'Bank busy — try again' };
    const perksBefore = perksForRollback();
    RS.Save.txBegin();
    let result = null;
    try {
      result = body();
    } catch (err) {
      result = { ok: false, msg: 'Bank error — profile restored' };
    }
    const done = !!(result && result.ok);
    const committed = done ? RS.Save.txCommit() : false;
    if (!committed) {
      // Rejected or real write failure: txAbort restores the exact pre-attempt
      // profile (deep snapshot, including stash, clues and collection log) and
      // drops the queued feedback. No write happens here, so nothing of a
      // failed attempt persists; a retry after storage recovery is clean.
      RS.Save.txAbort();
      cachedPerks = perksBefore;
      cachedPerksProfile = perksBefore ? currentProfile() : null;
      if (done) return { ok: false, msg: 'Storage full — not saved, Bank restored' };
      return result;
    }
    return result;
  }

  // Bank-activation postcondition: Save must actually hold the complete
  // intended active trail (tier, step, totalSteps, steps and startedAt) —
  // not a missing, no-op or partial transition. `expected` must be an
  // independent immutable snapshot taken BEFORE the setter ran: Save stores
  // the passed object by reference, so comparing against the live input
  // would compare mutated-vs-mutated and pass an in-place partial change.
  // Also enforces intrinsic consistency of the committed trail itself.
  function deepCopyTrail(t) {
    try { return JSON.parse(JSON.stringify(t)); } catch (e) { return null; }
  }

  function clueTrailCommitted(expected) {
    if (!RS.Save || !RS.Save.getClues) return false;
    if (!expected || typeof expected !== 'object' || !Array.isArray(expected.steps)) return false;
    const clues = RS.Save.getClues();
    const actual = clues && clues.active;
    if (!actual || typeof actual !== 'object') return false;
    // Intrinsic consistency: a committed trail must agree with itself.
    if (!Array.isArray(actual.steps) || actual.totalSteps !== actual.steps.length ||
        !(actual.totalSteps > 0)) return false;
    if (typeof actual.step !== 'number' || actual.step < 0 || actual.step >= actual.totalSteps) return false;
    if (actual.tier !== expected.tier || actual.step !== expected.step ||
        actual.totalSteps !== expected.totalSteps || actual.startedAt !== expected.startedAt) return false;
    if (actual.regionId !== expected.regionId || actual.journalLoreId !== expected.journalLoreId) return false;
    // 35storm: the trail KIND is part of the committed identity — a silent
    // setter that drops or alters trailKind (ordinary vs regional) must fail
    // the readback and roll back, never leave a mislabelled trail behind.
    if ((actual.trailKind || null) !== (expected.trailKind || null)) return false;
    if (actual.steps.length !== expected.steps.length) return false;
    try {
      if (JSON.stringify(actual.steps) !== JSON.stringify(expected.steps)) return false;
    } catch (e) { return false; }
    return true;
  }

  // ---- 35storm optional regional treasure trail ---------------------------
  // Opt-in bank choice beside the ordinary Medium scroll: one scroll starts a
  // two-place trail tied to REAL physical Storm places (Siren's Teeth, then
  // the Salt Lantern). Unlike the 34adv journal vault chain this is an
  // ORDINARY trail — no lore journal, no vault, no story checkpoint, no new
  // reward: the finale is the existing Medium casket machinery. The saved
  // steps carry stable place identity only; dig points, names and riddles
  // resolve LIVE against the entered world's authored places and native
  // roads, so a saved trail can never point at stale coordinates or another
  // world's geography. Fail closed on unknown region, malformed step, missing
  // place or unresolvable ground.
  const OPTIONAL_REGIONAL_TRAILS = {
    storm: {
      regionId: 'storm',
      tier: 'medium',
      label: 'Stormfang',
      roadLabel: 'Storm',
      deployLabel: 'Deploy to Stormfang Coast',
      steps: [
        // Bands mirror the authored-road feasibility proof: 140–620u for the
        // headland; the Salt Lantern dig stays ≥310u so it never lands in the
        // coastal channel (the live contract's floor is 290u).
        { id: 'stormfang_siren_teeth', placeId: 'storm-landmark', minDist: 140, maxDist: 620 },
        { id: 'stormfang_salt_lantern', placeId: 'storm-extract', minDist: 310, maxDist: 620 },
      ],
    },
    // 36fun: the optional Tidemarch Isles trail — same two-native-landmark
    // shape, same live road resolution and save transaction. Both digs keep
    // the honest 140–620u band around the registry anchors; the pier is a
    // real road-side extract, not a channel hazard, so no extra floor.
    tide: {
      regionId: 'tide',
      tier: 'medium',
      label: 'Tidemarch',
      roadLabel: 'Tide',
      deployLabel: 'Deploy to Tidemarch Isles',
      steps: [
        { id: 'tidemarch_smugglers_lantern', placeId: 'tide-landmark', minDist: 140, maxDist: 620 },
        { id: 'tidemarch_wreckwatch_pier', placeId: 'tide-extract', minDist: 140, maxDist: 620 },
      ],
    },
  };

  function optionalRegionalTrail(regionId) {
    return typeof regionId === 'string' && Object.prototype.hasOwnProperty.call(OPTIONAL_REGIONAL_TRAILS, regionId)
      ? OPTIONAL_REGIONAL_TRAILS[regionId] : null;
  }

  function regionalTrailReachable(regionId) {
    const rt = RS.ContinentRuntime;
    try {
      const gate = rt && rt.gate && rt.gate(regionId);
      return !!(gate && gate.ok);
    } catch (e) {
      return false;
    }
  }

  // Check the entire saved route before resolving either dig. Never use
  // persisted coordinates or distance bands as authority for a regional step.
  function validRegionalTrail(clue, def) {
    return def && clue.trailKind === 'ordinary-regional' && clue.tier === def.tier &&
      clue.journalLoreId === undefined && clue.totalSteps === def.steps.length &&
      clue.steps.length === def.steps.length && Number.isInteger(clue.step) &&
      clue.step >= 0 && clue.step < def.steps.length &&
      def.steps.every(function (expected, i) {
        const saved = clue.steps[i];
        return saved && saved.id === expected.id && saved.placeId === expected.placeId;
      });
  }

  // Continuous body-22 clearance along a segment (sampled at ≤5u) — the same
  // predicate shape the dig postconditions and the road proof use.
  function trailSegClear(world, x0, y0, x1, y1, r) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const k = Math.max(1, Math.ceil(d / 5));
    for (let i = 0; i <= k; i++) {
      const t = i / k;
      if (world.isBlocked(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r)) return false;
    }
    return true;
  }

  // Deterministic live resolution: the first sampled native-road point inside
  // the authored distance band that is genuinely open at body-22 clearance
  // AND has a continuous clear approach along its own road (an ≥25u run to
  // the 80u-ahead road point) — the exact feasibility shape proven on the
  // generated Storm worlds. Same seed → same paths → same dig point; no RNG.
  function resolveRegionalStepPoint(world, anchor, sdef) {
    if (typeof world.isBlocked !== 'function' || !Array.isArray(world.paths)) return null;
    if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return null;
    const lo = sdef.minDist, hi = sdef.maxDist;
    for (let pi = 0; pi < world.paths.length; pi++) {
      const path = world.paths[pi];
      if (!Array.isArray(path)) continue;
      for (let i = 1; i < path.length; i++) {
        const u = path[i - 1], v = path[i];
        if (!Array.isArray(u) || !Array.isArray(v) || u.length < 2 || v.length < 2) continue;
        const len = Math.hypot(v[0] - u[0], v[1] - u[1]);
        if (!Number.isFinite(len) || len <= 0) continue;
        const steps = Math.max(1, Math.ceil(len / 20));
        for (let j = 0; j <= steps; j++) {
          const t = j / steps;
          const x = u[0] + (v[0] - u[0]) * t, y = u[1] + (v[1] - u[1]) * t;
          const d = Math.hypot(x - anchor.x, y - anchor.y);
          if (d < lo || d > hi || world.isBlocked(x, y, 22)) continue;
          const t2 = Math.min(1, t + 80 / len);
          const X = u[0] + (v[0] - u[0]) * t2, Y = u[1] + (v[1] - u[1]) * t2;
          if (Math.hypot(x - X, y - Y) < 25 || !trailSegClear(world, x, y, X, Y, 22)) continue;
          return { x: x, y: y };
        }
      }
    }
    return null;
  }

  function activateClue(tier, consumeFromStash, optionalRegionId) {
    if (!RS.Save || !RS.Save.getClues) return { ok: false, msg: 'Save unavailable' };
    const meta = CLUE_TIER_META[tier];
    if (!meta) return { ok: false, msg: 'Invalid clue tier' };
    // 35storm: an explicit optional-region choice is opt-in, bank-only and
    // fail-closed. Unknown/unsupported region, wrong tier, a locked region
    // gate or any missing precondition refuses BEFORE any debit, transaction
    // or feedback — the save stays untouched. The legacy 2-arg call and the
    // raid-pickup autoactivation (no region argument) keep their exact
    // existing behaviour.
    let regionalDef = null;
    if (optionalRegionId !== undefined && optionalRegionId !== null) {
      if (!consumeFromStash) return { ok: false, msg: 'Optional trails start at the bank only' };
      regionalDef = optionalRegionalTrail(optionalRegionId);
      if (!regionalDef) return { ok: false, msg: 'Unknown treasure trail region' };
      if (tier !== regionalDef.tier) {
        return { ok: false, msg: 'That trail needs a ' + CLUE_TIER_META[regionalDef.tier].name + ' Clue Scroll' };
      }
      if (!regionalTrailReachable(regionalDef.regionId)) {
        return { ok: false, msg: regionalDef.label + ' is not yet reachable — Bank intact' };
      }
    }
    if (!consumeFromStash) {
      // Non-bank path (raid pickup auto-activation): no stash debit and the
      // physically picked scroll is never removed. Same durable contract as
      // the bank path — one immutable pre-setter snapshot, exact readback
      // before success, and the success toast queued via txDefer so it only
      // fires after a commit write really reached storage. A silent no-op,
      // partial or refused transition must never announce a clue the profile
      // never kept, and {ok:true} is only ever returned for a verified trail.
      const prior = RS.Save.getClues().active || null;
      if (prior) return { ok: false, msg: 'A trail is already active' };
      const txApi = !!(RS.Save.txOpen && RS.Save.txBegin && RS.Save.txCommit &&
        RS.Save.txAbort && RS.Save.txDefer);
      if (!txApi) return { ok: false, msg: 'Save unavailable' };
      const steps = rollTrailSteps(tier);
      const active = { tier: tier, step: 0, totalSteps: steps.length, steps: steps, startedAt: Date.now() };
      // Independent immutable snapshot of the intended complete trail BEFORE
      // the setter: Save keeps the passed object by reference, so an in-place
      // partial mutation must not be able to redefine the expectation.
      const intended = deepCopyTrail(active);
      const trailToast = function () {
        showToast('TREASURE TRAIL', meta.name + ' Clue active — ' + steps[0].name, meta.color);
      };
      if (RS.Save.txOpen()) {
        // An enclosing loot transaction owns persistence: never nest a
        // commit here. Mutate in memory (skipSave), verify the exact
        // readback, and roll back ONLY this clue mutation on failure — the
        // unrelated pickups sharing the outer transaction stay intact. The
        // toast defers into the outer commit and is dropped with its abort.
        let verified = false;
        try {
          RS.Save.setActiveClue(active, true);
          verified = clueTrailCommitted(intended);
        } catch (err) { verified = false; }
        if (!verified) {
          try { RS.Save.setActiveClue(null, true); } catch (e2) { /* best effort */ }
          return { ok: false, msg: 'Trail activation failed — not saved' };
        }
        RS.Save.txDefer(trailToast);
        return { ok: true, clue: active, deferred: true };
      }
      // No enclosing transaction: run our own single durable one. skipSave
      // keeps the setter off storage so txCommit is the one observable
      // write; abort restores the exact pre-attempt profile (no clue, no
      // writes) and drops the queued feedback.
      RS.Save.txBegin();
      let result;
      try {
        RS.Save.setActiveClue(active, true);
        if (!clueTrailCommitted(intended)) {
          result = { ok: false, msg: 'Trail activation failed — not saved' };
        } else {
          RS.Save.txDefer(trailToast);
          result = { ok: true, clue: active };
        }
      } catch (err) {
        result = { ok: false, msg: 'Trail activation failed — profile restored' };
      }
      const committed = result.ok ? RS.Save.txCommit() : false;
      if (!committed) {
        RS.Save.txAbort();
        if (result.ok) return { ok: false, msg: 'Storage full — clue not saved' };
        return result;
      }
      return result;
    }
    // Bank path: one durable transaction — scroll debit, trail activation and
    // the success toast commit or roll back as a single unit. An existing
    // ordinary trail is replaced exactly as before, only now atomically. An
    // unfinished earned REGIONAL (journal-anchored) trail is protected: a
    // bank scroll can never displace it — refuse before any debit, transaction
    // or feedback, leaving the complete save untouched.
    const guardActive = RS.Save.getClues().active;
    if (guardActive && typeof guardActive.regionId === 'string') {
      return { ok: false, msg: 'Finish the regional trail first — Bank intact' };
    }
    if (regionalDef) {
      // 35storm ordinary regional trail: the SAME single durable transaction
      // shape as the ordinary bank activation (one checked scroll debit, one
      // commit, exact snapshot rollback). What is stored is stable place
      // identity only — never coordinates, lore, vault flags or checkpoints —
      // so the dig points resolve live against whatever world is entered.
      return clueRunTransaction(function () {
        const before = RS.Save.stashCount(meta.itemId);
        if (before <= 0) return { ok: false, msg: 'No ' + meta.name + ' Clue Scroll in Bank' };
        if (!RS.Save.removeFromStash(meta.itemId, 1) || RS.Save.stashCount(meta.itemId) !== before - 1) {
          return { ok: false, msg: 'Scroll debit failed — Bank restored' };
        }
        const active = {
          tier: tier,
          step: 0,
          totalSteps: regionalDef.steps.length,
          startedAt: Date.now(),
          regionId: regionalDef.regionId,
          trailKind: 'ordinary-regional',
          steps: deepCopyTrail(regionalDef.steps)
        };
        // Independent immutable snapshot BEFORE the setter (Save keeps the
        // passed object by reference); a silent setter that strips or alters
        // trailKind fails the readback and rolls the debit back exactly.
        const intended = deepCopyTrail(active);
        RS.Save.setActiveClue(active, true);
        if (!clueTrailCommitted(intended)) {
          return { ok: false, msg: 'Trail activation failed — Bank restored' };
        }
        RS.Save.txDefer(function () {
          showToast('TREASURE TRAIL', regionalDef.label + ' trail active — two ' +
            CLUE_TIER_META[tier].name + ' places marked; the usual Reward Casket ends it.', meta.color);
        });
        return { ok: true, clue: active };
      });
    }
    return clueRunTransaction(function () {
      const before = RS.Save.stashCount(meta.itemId);
      if (before <= 0) return { ok: false, msg: 'No ' + meta.name + ' Clue Scroll in Bank' };
      // Checked debit: the scroll must actually leave the stash.
      if (!RS.Save.removeFromStash(meta.itemId, 1) || RS.Save.stashCount(meta.itemId) !== before - 1) {
        return { ok: false, msg: 'Scroll debit failed — Bank restored' };
      }
      const steps = rollTrailSteps(tier);
      const active = { tier: tier, step: 0, totalSteps: steps.length, steps: steps, startedAt: Date.now() };
      // Independent immutable snapshot of the intended complete trail BEFORE
      // the setter: Save keeps the passed object by reference, so an in-place
      // partial mutation of it must not be able to redefine the expectation.
      const intended = deepCopyTrail(active);
      // skipSave: the transaction's single commit persists the new trail.
      RS.Save.setActiveClue(active, true);
      // Atomic postcondition: verify the profile actually carries the
      // complete intended trail before the commit lands; a missing, no-op or
      // partial transition aborts and rolls back exactly (no writes/toasts).
      if (!clueTrailCommitted(intended)) {
        return { ok: false, msg: 'Trail activation failed — Bank restored' };
      }
      RS.Save.txDefer(function () {
        showToast('TREASURE TRAIL', meta.name + ' Clue active — ' + steps[0].name, meta.color);
      });
      return { ok: true, clue: active };
    });
  }

  // focus === 'supplies' (Wayfarer's Casket Attunement): the regular single
  // gear roll is replaced by two ADDITIONAL supply rolls from the SAME tier
  // pool. Coin range and the independent unique-roll chances are untouched.
  function rollCasketRewards(tier, focus) {
    const meta = CLUE_TIER_META[tier] || CLUE_TIER_META.easy;
    const coinAmt = Math.floor(meta.coins[0] + Math.random() * (meta.coins[1] - meta.coins[0] + 1));
    const rewards = [{ id: 'coins', count: coinAmt }];

    const supplyPools = {
      easy:   ['bandage', 'cooked_trout', 'rune_fire', 'rune_frost', 'ore', 'logs', 'herb'],
      medium: ['medkit', 'cooked_salmon', 'rune_storm', 'mithril_bar', 'willow_logs', 'ranarr_herb', 'tele_haven', 'stamina_potion'],
      hard:   ['stim', 'cooked_shark', 'rune_void', 'runite_bar', 'yew_logs', 'torstol_herb', 'super_restore', 'soul_gem', 'key'],
      elite:  ['super_restore', 'cooked_shark', 'rune_void', 'rare_core', 'void_core', 'spire_raid_key', 'forge_raid_key', 'abyssal_seal_key'],
    };
    const gearPools = {
      easy:   ['iron_blade', 'hunter_bow', 'arcane_wand', 'iron_pickaxe'],
      medium: ['mithril_blade', 'dragonhide_bow', 'lunar_orb', 'mithril_pickaxe', 'ring_hawk'],
      hard:   ['adamant_blade', 'rune_blade', 'ranger_bow', 'astral_staff', 'ring_ward', 'rune_pickaxe'],
      elite:  ['dragon_blade', 'void_orb', 'elite_bow', 'staff_void', 'staff_inferno', 'stormbow'],
    };
    const uniqueRolls = {
      easy:   [{ id: 'ranger_boots', chance: 0.08 }],
      medium: [{ id: 'ranger_boots', chance: 0.18 }, { id: 'gilded_scimitar', chance: 0.08 }],
      hard:   [{ id: 'gilded_scimitar', chance: 0.22 }, { id: 'ranger_boots', chance: 0.15 }, { id: 'clue_crown', chance: 0.10 }],
      elite:  [{ id: 'third_age_staff', chance: 0.18 }, { id: 'clue_crown', chance: 0.24 }, { id: 'gilded_scimitar', chance: 0.20 }],
    };

    const sp = supplyPools[tier] || supplyPools.easy;
    const suppliesFocused = focus === 'supplies';
    let supplyRolls = tier === 'elite' ? 3 : (tier === 'hard' ? 3 : 2);
    if (suppliesFocused) supplyRolls += 2;
    for (let i = 0; i < supplyRolls; i++) {
      const id = sp[Math.floor(Math.random() * sp.length)];
      if (RS.ITEMS && RS.ITEMS[id]) {
        const cnt = id.indexOf('rune_') === 0 ? (6 + Math.floor(Math.random() * 10)) : (id.indexOf('raid_key') !== -1 ? 1 : (2 + Math.floor(Math.random() * 4)));
        rewards.push({ id: id, count: cnt });
      }
    }
    if (!suppliesFocused) {
      const gp = gearPools[tier] || gearPools.easy;
      const gearPick = gp[Math.floor(Math.random() * gp.length)];
      if (RS.ITEMS && RS.ITEMS[gearPick]) rewards.push({ id: gearPick, count: 1 });
    }

    const ulist = uniqueRolls[tier] || [];
    for (let i = 0; i < ulist.length; i++) {
      if (Math.random() < ulist[i].chance && RS.ITEMS && RS.ITEMS[ulist[i].id]) {
        rewards.push({ id: ulist[i].id, count: 1, isUnique: true });
        break;
      }
    }
    return rewards;
  }

  let lastCasketLoot = null;

  function openCasket(tier, consumeFromStash, opts) {
    const meta = CLUE_TIER_META[tier];
    if (!meta || !RS.Save) return { ok: false, msg: 'Invalid casket' };
    // Optional attunement: only {focus:'supplies'} is valid. Anything else
    // (wrong value, unknown/inherited keys, non-object) fails closed BEFORE
    // any debit or mutation. Omitted/null opts stays the Traditional default.
    let focus = null;
    if (opts !== undefined && opts !== null) {
      let keys = [];
      try { keys = Object.keys(opts); } catch (e) { keys = ['<unusable>']; }
      if (typeof opts !== 'object' || Array.isArray(opts) ||
          !Object.prototype.hasOwnProperty.call(opts, 'focus') ||
          opts.focus !== 'supplies' || keys.length !== 1) {
        return { ok: false, msg: 'Invalid attunement — casket untouched' };
      }
      focus = 'supplies';
      // Explicit attunement is a bank-only transaction: it must have a real
      // stash debit (consumeFromStash === true) before any rolling, write or
      // feedback. Any other value fails closed — never a free payout on the
      // legacy non-bank path. Ordinary (no-focus) calls keep legacy behavior.
      if (consumeFromStash !== true) {
        return { ok: false, msg: 'Attunement requires a bank casket debit — casket untouched' };
      }
    }
    if (!consumeFromStash) {
      // Non-bank path: unchanged legacy behavior.
      const rewards = rollCasketRewards(tier, focus);
      RS.Save.addToStash(rewards);
      for (let i = 0; i < rewards.length; i++) {
        if (rewards[i].id !== 'coins') recordItem(rewards[i].id, 'act_clues', rewards[i].count);
      }
      lastCasketLoot = { tier: tier, meta: meta, items: rewards, focus: focus, at: Date.now() };
      const totalGp = rewards.reduce(function (acc, it) {
        const d = RS.ITEMS && RS.ITEMS[it.id];
        return acc + (d ? (d.value || 0) * it.count : 0);
      }, 0);
      showToast('CASKET OPENED', meta.name + ' Reward Casket — ' + fmtGp(totalGp) + ' loot!', meta.color);
      const legacyResult = { ok: true, rewards: rewards, totalGp: totalGp };
      if (focus) legacyResult.focus = focus;
      return legacyResult;
    }
    // Bank path: one durable transaction — casket debit, full reward credit,
    // collection log and all feedback commit or roll back as a single unit.
    return clueRunTransaction(function () {
      const before = RS.Save.stashCount(meta.casketId);
      if (before <= 0) return { ok: false, msg: 'No ' + meta.name + ' Casket in Bank' };
      // Checked debit: the casket must actually leave the stash.
      if (!RS.Save.removeFromStash(meta.casketId, 1) || RS.Save.stashCount(meta.casketId) !== before - 1) {
        return { ok: false, msg: 'Casket debit failed — Bank restored' };
      }
      const rewards = rollCasketRewards(tier, focus);
      // Aggregate repeated reward IDs (supply pools roll with replacement) so
      // the credit verification covers merged stacks exactly.
      const agg = {};
      const beforeCounts = {};
      for (let i = 0; i < rewards.length; i++) {
        const rid = rewards[i].id;
        if (!agg.hasOwnProperty(rid)) { beforeCounts[rid] = RS.Save.stashCount(rid); agg[rid] = 0; }
        agg[rid] += rewards[i].count;
      }
      // Mutations stay in memory until the transaction's single commit; addToStash
      // is verified per aggregated ID — a partial or no-op credit aborts.
      RS.Save.addToStash(rewards, true);
      const ids = Object.keys(agg);
      for (let i = 0; i < ids.length; i++) {
        if (RS.Save.stashCount(ids[i]) !== beforeCounts[ids[i]] + agg[ids[i]]) {
          return { ok: false, msg: 'Bank credit failed — casket restored' };
        }
      }
      // Collection log: record silently; new-slot toasts are deferred until
      // the commit actually lands (diary claims/toasts defer via txDefer too).
      // The transaction also promises the collection record: capture canonical
      // per-item global AND category (act_clues) baselines first, then verify
      // exact aggregate deltas after recording (repeated derived/base IDs
      // merge per real Save collection semantics); a failed or partial record
      // aborts and rolls back exactly.
      const cl = RS.Save.getCollectionLog ? RS.Save.getCollectionLog() : null;
      const recAgg = {}, recBefore = {};
      for (let i = 0; i < rewards.length; i++) {
        const base = canonicalBaseId(rewards[i].id);
        if (!base || base === 'coins') continue;
        if (!recAgg.hasOwnProperty(base)) {
          recBefore[base] = {
            g: (cl && cl.discovered && cl.discovered[base]) || 0,
            c: (cl && cl.cats && cl.cats.act_clues && cl.cats.act_clues[base]) || 0
          };
          recAgg[base] = 0;
        }
        recAgg[base] += rewards[i].count;
      }
      const newSlots = [];
      const seen = {};
      for (let i = 0; i < rewards.length; i++) {
        const rid = rewards[i].id;
        if (rid === 'coins') continue;
        const res = recordItem(rid, 'act_clues', rewards[i].count, { silent: true, skipSave: true });
        if (res && res.isNewGlobal && UNIQUE_LOG_ITEMS[rid] && !seen[rid]) {
          seen[rid] = true;
          newSlots.push(rid);
        }
      }
      if (!cl || !cl.discovered || !cl.cats) {
        return { ok: false, msg: 'Collection record failed — casket restored' };
      }
      const recIds = Object.keys(recAgg);
      for (let i = 0; i < recIds.length; i++) {
        const base = recIds[i];
        const g = cl.discovered[base] || 0;
        const c = (cl.cats.act_clues && cl.cats.act_clues[base]) || 0;
        if (g !== recBefore[base].g + recAgg[base] || c !== recBefore[base].c + recAgg[base]) {
          return { ok: false, msg: 'Collection record failed — casket restored' };
        }
      }
      const totalGp = rewards.reduce(function (acc, it) {
        const d = RS.ITEMS && RS.ITEMS[it.id];
        return acc + (d ? (d.value || 0) * it.count : 0);
      }, 0);
      // All feedback (and the runtime last-loot memory) waits for the commit;
      // an aborted attempt leaves none of it behind.
      RS.Save.txDefer(function () {
        lastCasketLoot = { tier: tier, meta: meta, items: rewards, focus: focus, at: Date.now() };
        for (let i = 0; i < newSlots.length; i++) {
          const def = (RS.ITEMS && RS.ITEMS[newSlots[i]]) || PET_BY_ID[newSlots[i]];
          showToast('COLLECTION LOG', 'New slot unlocked: ' + (def ? def.name : newSlots[i]), '#ffcf40');
        }
        showToast('CASKET OPENED', meta.name + ' Reward Casket' + (focus === 'supplies' ? ' — SUPPLIES ATTUNED' : '') + ' — ' + fmtGp(totalGp) + ' loot!', meta.color);
      });
      const result = { ok: true, rewards: rewards, totalGp: totalGp };
      if (focus) result.focus = focus;
      return result;
    });
  }

  function rollClueDrop(enemy, world) {
    const perks = getDiaryPerks();
    const isBoss = !!(enemy && enemy.def && enemy.def.boss);
    const rank = (enemy && enemy.rank) || (isBoss ? 'boss' : 'normal');
    let baseChance = isBoss ? 0.30 : (rank === 'champion' ? 0.14 : (rank === 'elite' ? 0.08 : 0.025));
    baseChance *= (1 + (perks.clueDropMul || 0));
    if (Math.random() >= baseChance) return null;

    let tier = 'easy';
    if (isBoss && enemy.def && enemy.def.raidBoss) tier = 'elite';
    else if (isBoss) tier = (world && world.isDungeon && (world.floorIndex || 1) >= 3) ? 'elite' : 'hard';
    else if (rank === 'champion' || (enemy && enemy.lootTier >= 3)) tier = 'hard';
    else if (rank === 'elite' || (enemy && enemy.lootTier >= 2)) tier = 'medium';

    const meta = CLUE_TIER_META[tier];
    return meta ? meta.itemId : 'clue_easy';
  }

  // =========================================================================
  // 6. IN-RAID RUNTIME: PET FOLLOWING, CLUE HUD, DIGGING, HOOKS
  // =========================================================================
  const petState = {
    x: 0, y: 0, vx: 0, vy: 0, angle: 0, activeId: null, initialized: false,
    meshGroup: null, meshPetId: null,
  };

  let hudClueEl = null;
  let hudDigBtn = null;
  let toastContainer = null;
  let lastRaidCtx = null;
  let clueLayoutKey = '';

  function ensureToastContainer() {
    if (toastContainer && document.body.contains(toastContainer)) return toastContainer;
    toastContainer = document.createElement('div');
    toastContainer.id = 'rs-prog-toasts';
    toastContainer.className = 'rs-prog-toasts';
    document.body.appendChild(toastContainer);
    return toastContainer;
  }

  function showToast(kicker, message, color) {
    if (typeof document === 'undefined') return;
    const box = ensureToastContainer();
    const el = document.createElement('div');
    el.className = 'rs-prog-toast';
    el.style.setProperty('--tc', color || '#ffcf40');
    el.innerHTML = '<div class="rpt-kicker">' + kicker + '</div><div class="rpt-msg">' + message + '</div>';
    box.appendChild(el);
    if (RS.UI && RS.UI.layoutNotices) RS.UI.layoutNotices();
    setTimeout(function () { el.classList.add('out'); }, 4200);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
      if (RS.UI && RS.UI.layoutNotices) RS.UI.layoutNotices();
    }, 4700);
  }

  function ensureClueHud() {
    if (hudClueEl && document.body.contains(hudClueEl)) return;
    const hud = document.getElementById('hud');
    if (!hud) return;
    hudClueEl = document.createElement('div');
    hudClueEl.id = 'hud-clue-tracker';
    hudClueEl.className = 'hud-clue-tracker hidden';
    hudClueEl.innerHTML =
      '<div class="hct-head"><span class="hct-tier" id="hct-tier">CLUE</span><span class="hct-dist" id="hct-dist">—</span></div>' +
      '<div class="hct-riddle" id="hct-riddle"></div>' +
      '<button type="button" class="hct-dig hidden" id="hct-dig-btn">DIG TREASURE (G)</button>';
    hud.appendChild(hudClueEl);
    hudDigBtn = hudClueEl.querySelector('#hct-dig-btn');
    if (hudDigBtn) {
      hudDigBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        digClue(lastRaidCtx);
      });
    }
  }

  // The main-loop border callback only fires when a raider CROSSES a biome
  // border, and the raid entry pre-seeds the tracked biome with the spawn
  // biome, so the biome the player actually spawns in was never credited to
  // the diary. On a genuine legal alive surface deployment (never indoors),
  // credit exactly the biome at the player's position through the existing
  // idempotent onVisitBiome. This runs once per raid start (no per-frame
  // work, no new reward): repeat deployments, ticks and later border
  // crossings are true no-ops, and indoor/dungeon/dead/legacy contexts are
  // skipped entirely.
  function creditInitialSpawnVisit(ctx) {
    if (!ctx || !ctx.world || !ctx.player) return;
    const w = ctx.world, p = ctx.player;
    if (w.isDungeon) return; // indoor deployment: no surface visit credit
    if (!p.alive) return; // not a legal alive deployment
    if (typeof w.biomeAt !== 'function') return;
    const b = w.biomeAt(p.x, p.y);
    if (b && b.id) onVisitBiome(b.id);
  }

  function startRaid(ctx) {
    lastRaidCtx = ctx || null;
    petState.initialized = false;
    if (ctx && ctx.player) {
      petState.x = ctx.player.x - 46;
      petState.y = ctx.player.y + 34;
      petState.vx = 0;
      petState.vy = 0;
      petState.initialized = true;
    }
    ensureClueHud();
    creditInitialSpawnVisit(ctx);
    evaluateDiaries(false);
  }

  function stopRaid() {
    lastRaidCtx = null;
    if (hudClueEl) hudClueEl.classList.add('hidden');
    if (petState.meshGroup && petState.meshGroup.parent) {
      petState.meshGroup.parent.remove(petState.meshGroup);
    }
    petState.meshGroup = null;
    petState.meshPetId = null;
    tickMarket(true);
  }

  function getActiveClueStep(world) {
    if (!RS.Save || !RS.Save.getClues) return null;
    const c = RS.Save.getClues();
    return resolveClueStep(c && c.active, world);
  }

  function resolveClueStep(clue, world) {
    if (!clue || !Array.isArray(clue.steps)) return null;
    const meta = CLUE_TIER_META[clue.tier] || CLUE_TIER_META.easy;
    const def = optionalRegionalTrail(clue.regionId);
    // A damaged regional marker must never fall through to legacy x/y digs.
    if (!def && clue.trailKind === undefined && !clue.steps.some(s => s && s.placeId !== undefined)) {
      const step = clue.steps[clue.step || 0];
      return step ? { clue, step, meta } : null;
    }
    if (!validRegionalTrail(clue, def)) return null;

    // Haven can show the authored destination without a raid. Only the
    // matching surface can supply a physical dig point.
    const st = def.steps[clue.step];
    const rt = RS.ContinentRuntime;
    const profile = world ? world.continentProfile : rt && rt.getProfile && rt.getProfile(def.regionId);
    if (!profile || profile.id !== def.regionId || !Array.isArray(profile.places) ||
        (world && !clueRegionOk(world, clue))) return null;
    const place = profile.places.find(pl => pl && pl.id === st.placeId);
    if (!place || typeof place.name !== 'string' || !place.name) return null;
    const pt = world && resolveRegionalStepPoint(world, place, st);
    return {
      clue, meta,
      step: {
        id: st.id, placeId: st.placeId, x: pt ? pt.x : NaN, y: pt ? pt.y : NaN,
        name: place.name,
        riddle: 'Follow the old ' + def.roadLabel + ' road to ' + place.name + ' and dig where it stands open.'
      }
    };
  }

  // CLUE_SPOTS are legacy authored Isle (Haven) landmarks. Continental worlds
  // expose world.region.id and their local coordinate spaces overlap the Isle
  // ones, so a legacy step is only genuine on the actual isle region. Saved
  // legacy clues carry no region field — the gate is the live world's region.
  function clueRegionOk(world, clue) {
    if (!world) return true; // legacy callers without world context
    if (world.isDungeon) return false;
    // 34adv: a regional (journal-anchored) trail is genuine only in its own
    // region — the same coordinates in any other world must not advance it.
    if (clue && typeof clue.regionId === 'string') {
      return !!(world.region && world.region.id === clue.regionId);
    }
    if (world.region && world.region.id) return world.region.id === 'isle';
    return true; // World defaults to isle when no region descriptor is set
  }

  function digClue(ctx) {
    const activeInfo = getActiveClueStep(ctx && ctx.world);
    if (!activeInfo || !ctx || !ctx.player) return false;
    if (!clueRegionOk(ctx.world, activeInfo.clue)) return false;
    const p = ctx.player;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
    if (activeInfo.clue.trailKind === 'ordinary-regional' &&
        (p.alive !== true || p.dead || (p.hp !== undefined && (!Number.isFinite(p.hp) || p.hp <= 0)))) return false;
    const st = activeInfo.step;
    // 35storm fail-closed: an unresolvable regional step (wrong world, malformed
    // step, missing place, blocked ground) carries no finite coordinates —
    // never compare NaN distances or debit anything.
    if (!Number.isFinite(st.x) || !Number.isFinite(st.y)) return false;
    const dist = Math.hypot(st.x - p.x, st.y - p.y);
    if (dist > 155) return false;

    const clue = activeInfo.clue;
    const meta = activeInfo.meta;
    const nextStep = (clue.step || 0) + 1;
    const isFinal = nextStep >= clue.steps.length;

    // A dig is ONE durable commit, under the same Grand Exchange transaction
    // contract as bank-side activation/opening: the step advance OR the
    // completion (clue cleared + casket credit + collection record + diary
    // claims) must all reach storage together or not at all. Every mutation
    // uses skipSave — the commit is the single write — every postcondition is
    // checked against immutable expectations captured BEFORE the setters ran,
    // and all feedback (embers, sparks, audio, floats, toasts) is queued via
    // txDefer so nothing fires until the write really lands. A refused or
    // partial commit aborts back to the exact prior profile with zero writes
    // and zero feedback, so a retry after storage recovery is clean and the
    // reward can never be lost between a durable save and the casket credit.
    const res = clueRunTransaction(function () {
      if (!isFinal) {
        // Step advance: build the complete intended next trail as an
        // independent immutable snapshot BEFORE the setter (Save stores the
        // passed object by reference, so an in-place partial mutation must
        // not be able to redefine the expectation).
        const steps = deepCopyTrail(clue.steps);
        if (!steps) return { ok: false, msg: 'Clue advance failed — trail intact' };
        const intended = {
          tier: clue.tier,
          step: nextStep,
          totalSteps: clue.steps.length,
          steps: steps,
          startedAt: clue.startedAt
        };
        // 34adv: regional trails must survive every step advance — the region
        // anchor and journal provenance ride along with the trail.
        if (typeof clue.regionId === 'string') intended.regionId = clue.regionId;
        if (typeof clue.journalLoreId === 'string') intended.journalLoreId = clue.journalLoreId;
        // 35storm: an ordinary regional trail must stay labelled ordinary —
        // a dropped trailKind would misroute the finale into the vault branch.
        if (typeof clue.trailKind === 'string') intended.trailKind = clue.trailKind;
        RS.Save.setActiveClue(intended, true);
        if (!clueTrailCommitted(intended)) {
          return { ok: false, msg: 'Clue advance failed — trail intact' };
        }
      } else if (clue.regionId && clue.trailKind !== 'ordinary-regional') {
        // 34adv regional finale: the reward is the physical vault itself, not
        // a bank credit. No casket stash grant, no completion counters, no
        // collection/diary changes — one durable commit unseals the vault and
        // clears the trail. The live container (when this raid carries it)
        // opens in place; the durable flag re-spawns it open in future raids.
        if (!RS.Save.setRegionalVaultFlag || !RS.Save.getRegionalVault) {
          return { ok: false, msg: 'Vault seal failed — trail intact' };
        }
        const sealBefore = RS.Save.getRegionalVault(clue.regionId);
        if (!sealBefore || !sealBefore.started) {
          return { ok: false, msg: 'Vault seal failed — trail intact' };
        }
        RS.Save.setRegionalVaultFlag(clue.regionId, 'unlocked', true, true);
        RS.Save.setActiveClue(null, true);
        const cluesAfter = RS.Save.getClues();
        if (!cluesAfter || cluesAfter.active !== null) {
          return { ok: false, msg: 'Vault seal failed — trail intact' };
        }
        const sealAfter = RS.Save.getRegionalVault(clue.regionId);
        if (!sealAfter || !sealAfter.unlocked) {
          return { ok: false, msg: 'Vault seal failed — trail intact' };
        }
        // 34adv durable earned story: actually unlocking the vault earns the
        // authored finale checkpoint in the same single commit. Idempotent;
        // a failed write aborts with zero persistence (the flag above rolls
        // back with it).
        const regFinale = regionalClueByLore(clue.journalLoreId);
        if (regFinale && regFinale.finaleCheckpoint &&
            RS.Save.recordStoryCheckpoint && RS.Save.isStoryCheckpointEarned) {
          RS.Save.recordStoryCheckpoint(clue.regionId, regFinale.finaleCheckpoint, true);
          if (!RS.Save.isStoryCheckpointEarned(clue.regionId, regFinale.finaleCheckpoint)) {
            return { ok: false, msg: 'Vault seal failed — trail intact' };
          }
        }
        const ls = ctx.lootSys;
        if (ls && Array.isArray(ls.containers)) {
          for (let vi = 0; vi < ls.containers.length; vi++) {
            const vc = ls.containers[vi];
            if (vc && vc.verdantJournalVault && vc.regionId === clue.regionId) {
              // Save rollback cannot restore a live container. Only grant
              // access once the final dig has reached storage.
              RS.Save.txDefer(function () {
                vc.locked = false;
                vc.vaultUnlocked = true;
              });
            }
          }
        }
      } else {
        // Immutable expectations captured BEFORE any setter runs.
        const cluesBefore = RS.Save.getClues();
        const doneBefore = (cluesBefore.completed && cluesBefore.completed[clue.tier]) || 0;
        const totalBefore = cluesBefore.totalCompleted || 0;
        const casketBefore = RS.Save.stashCount(meta.casketId);
        const claimedBefore = {};
        const snapBefore = buildDiarySnapshot();
        const cbKeys = Object.keys((snapBefore && snapBefore.claimed) || {});
        for (let i = 0; i < cbKeys.length; i++) {
          if (snapBefore.claimed[cbKeys[i]]) claimedBefore[cbKeys[i]] = true;
        }

        RS.Save.recordClueCompleted(clue.tier, true);
        // Award the Reward Casket straight into Bank (safe even if the raid
        // fails!) — the credit stays in memory until the single commit lands.
        RS.Save.addToStash([{ id: meta.casketId, count: 1 }], true);
        // Checked completion postcondition: trail cleared, both counters
        // advanced exactly once.
        const cluesAfter = RS.Save.getClues();
        if (!cluesAfter || cluesAfter.active !== null || !cluesAfter.completed ||
            cluesAfter.completed[clue.tier] !== doneBefore + 1 ||
            cluesAfter.totalCompleted !== totalBefore + 1) {
          return { ok: false, msg: 'Clue completion failed — trail intact' };
        }
        // Checked casket credit.
        if (RS.Save.stashCount(meta.casketId) !== casketBefore + 1) {
          return { ok: false, msg: 'Casket credit failed — trail intact' };
        }
        // Collection log: silent + skipSave record (the commit persists it);
        // verify exact global AND category deltas (openCasket precedent).
        const base = canonicalBaseId(meta.casketId);
        const log = RS.Save.getCollectionLog ? RS.Save.getCollectionLog() : null;
        const logG = (log && log.discovered && log.discovered[base]) || 0;
        const logC = (log && log.cats && log.cats.act_clues && log.cats.act_clues[base]) || 0;
        recordItem(meta.casketId, 'act_clues', 1, { silent: true, skipSave: true });
        if (!log || !log.discovered || !log.cats ||
            log.discovered[base] !== logG + 1 ||
            (log.cats.act_clues[base] || 0) !== logC + 1) {
          return { ok: false, msg: 'Collection record failed — trail intact' };
        }
        // Diary state: evaluateDiaries is tx-aware (claims skip their own
        // write and their toasts defer). Verify no previously claimed diary
        // was lost by the completion pass.
        evaluateDiaries(true);
        const snapAfter = buildDiarySnapshot();
        const nowClaimed = (snapAfter && snapAfter.claimed) || {};
        const claimedKeys = Object.keys(claimedBefore);
        for (let i = 0; i < claimedKeys.length; i++) {
          if (!nowClaimed[claimedKeys[i]]) {
            return { ok: false, msg: 'Diary state failed — trail intact' };
          }
        }
      }
      // Every piece of dig feedback waits for the commit; an aborted attempt
      // leaves none of it behind.
      RS.Save.txDefer(function () {
        if (RS.Render) {
          RS.Render.burstEmbers(st.x, st.y - 10, 24);
          RS.Render.spawnSparks(st.x, st.y - 12, 22, meta.color);
        }
        if (RS.Audio && RS.Audio.discover) RS.Audio.discover();
        if (isFinal && clue.regionId && clue.trailKind !== 'ordinary-regional') {
          if (RS.Render) RS.Render.spawnFloat('THE VAULT IS UNSEALED', p.x, p.y - 64, '#ffe08a', 17);
          showToast('THE LANTERN TRAIL ENDS', 'The Sealed Lantern Vault stands open in Verdant Hollow. Carry its casket out — the bank will not hold it for you.', '#5fe0a0');
        } else if (isFinal) {
          if (RS.Render) RS.Render.spawnFloat('REWARD CASKET FOUND!', p.x, p.y - 64, '#ffcf40', 17);
          showToast('TREASURE TRAIL COMPLETE', meta.name + ' Reward Casket banked! Open in Camp → Log → Clues.', meta.color);
        } else {
          const ns = clue.steps[nextStep];
          let nsName = ns && ns.name;
          // 35storm: regional steps carry no stored name — resolve the next
          // place's live name for the toast (post-commit, so step 1 is current).
          if (!nsName && typeof clue.regionId === 'string' && ctx.world) {
            const nx = getActiveClueStep(ctx.world);
            if (nx && nx.step && nx.step.name) nsName = nx.step.name;
          }
          if (RS.Render) RS.Render.spawnFloat('CLUE STEP ' + (nextStep + 1) + '/' + clue.steps.length + '!', p.x, p.y - 56, meta.color, 15);
          showToast('CLUE SCROLL', 'Next dig: ' + (nsName || 'the next marked place'), meta.color);
        }
      });
      return { ok: true };
    });
    return !!(res && res.ok);
  }

  function update(dt, ctx) {
    lastRaidCtx = ctx || lastRaidCtx;
    if (!ctx || !ctx.player) return;
    const p = ctx.player;

    // 1. Update following Boss Pet
    const pt = (RS.Save && RS.Save.getPets) ? RS.Save.getPets() : null;
    petState.activeId = (pt && pt.active && PET_BY_ID[pt.active]) ? pt.active : null;
    if (petState.activeId) {
      if (!petState.initialized) {
        petState.x = p.x - 46;
        petState.y = p.y + 34;
        petState.initialized = true;
      }
      // Desired point trails behind player's facing angle
      const backAng = (p.angle || 0) + Math.PI * 0.85;
      const tx = p.x + Math.cos(backAng) * 54;
      const ty = p.y + Math.sin(backAng) * 54;
      const dx = tx - petState.x;
      const dy = ty - petState.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 460) {
        // Teleport pet if player blinked/teleported/changed floors
        petState.x = tx;
        petState.y = ty;
        petState.vx = 0;
        petState.vy = 0;
      } else if (dist > 8) {
        const k = Math.min(1, dt * 5.2);
        petState.x += dx * k;
        petState.y += dy * k;
        petState.angle = Math.atan2(dy, dx);
      }
    }

    // 2. Update Clue Scroll HUD tracker
    ensureClueHud();
    if (hudClueEl) {
      const info = getActiveClueStep(ctx.world);
      const inOverworld = clueRegionOk(ctx.world, info && info.clue);
      let layoutKey = '';
      if (!info || !inOverworld || !Number.isFinite(info.step.x) || !Number.isFinite(info.step.y)) {
        // An unresolvable regional step (wrong world, malformed place) hides
        // the tracker instead of showing stale or NaN positions.
        hudClueEl.classList.add('hidden');
      } else {
        hudClueEl.classList.remove('hidden');
        const st = info.step;
        const meta = info.meta;
        const dx = st.x - p.x;
        const dy = st.y - p.y;
        const distPx = Math.hypot(dx, dy);
        const distM = Math.max(0, Math.round(distPx / 16));
        const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
        const dirIdx = Math.round(((Math.atan2(dy, dx) / (Math.PI * 2)) * 8 + 8)) % 8;
        const near = distPx <= 155;

        hudClueEl.style.setProperty('--cc', meta.color);
        const tierEl = hudClueEl.querySelector('#hct-tier');
        const distEl = hudClueEl.querySelector('#hct-dist');
        const ridEl = hudClueEl.querySelector('#hct-riddle');
        const tierTxt = meta.name.toUpperCase() + ' CLUE · ' + ((info.clue.step || 0) + 1) + '/' + info.clue.steps.length;
        if (tierEl) tierEl.textContent = tierTxt;
        if (distEl) distEl.textContent = near ? 'RIGHT HERE!' : (distM + 'm ' + dirs[dirIdx]);
        if (ridEl) ridEl.textContent = st.riddle;
        if (hudDigBtn) hudDigBtn.classList.toggle('hidden', !near);
        layoutKey = tierTxt + '|' + st.riddle + '|' + (near ? '1' : '0');
      }
      if (layoutKey !== clueLayoutKey) {
        clueLayoutKey = layoutKey;
        if (RS.UI && RS.UI.layoutNotices) RS.UI.layoutNotices();
      }
    }
  }

  // Keyboard shortcut 'G' to dig clue when near
  if (typeof window !== 'undefined' && window.addEventListener) {
    const isEditableTarget = function (t) {
      if (!t) return false;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
      return !!t.isContentEditable;
    };
    // Any real modal/pause surface owns input while open: a dig must never
    // bank through the Pause menu or another overlay (same authority set as
    // the main-loop pause gates, each guarded for modules that are absent).
    const anyModalOpen = function () {
      if (RS.Pause && RS.Pause.isOpen && RS.Pause.isOpen()) return true;
      if (RS.LootUI && RS.LootUI.isOpen && RS.LootUI.isOpen()) return true;
      if (RS.Settings && RS.Settings.isOpen && RS.Settings.isOpen()) return true;
      if (RS.Discovery && RS.Discovery.isMapOpen && RS.Discovery.isMapOpen()) return true;
      if (RS.UI && RS.UI.isPortraitLocked && RS.UI.isPortraitLocked()) return true;
      return false;
    };
    window.addEventListener('keydown', function (e) {
      if (e.key !== 'g' && e.key !== 'G') return;
      // Browser/OS shortcuts (Ctrl/Cmd/Alt+G), auto-repeat key downs and
      // events already claimed by another handler must never dig.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.repeat) return;
      if (e.defaultPrevented) return;
      if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
      // Only the genuine live raid deployment may dig: startRaid installs the
      // context, stopRaid clears it (stale G is denied), and a dead player is
      // not a legal digger.
      const ctx = lastRaidCtx;
      if (!ctx || !ctx.player || ctx.player.alive === false) return;
      if (anyModalOpen()) return;
      digClue(ctx);
    });
  }

  // =========================================================================
  // 7. 3D BOSS PET RENDERER (Three.js r149 UMD) + WORLD / MINIMAP CLUE MARKERS
  // =========================================================================
  function buildPetMesh3D(petDef) {
    if (typeof THREE === 'undefined') return null;
    const g = new THREE.Group();
    const col = new THREE.Color(petDef.color || '#ffcf40');
    const acc = new THREE.Color(petDef.accent || '#ffffff');

    const bodyMat = new THREE.MeshStandardMaterial({
      color: col, emissive: col, emissiveIntensity: 0.25, roughness: 0.45, metalness: 0.15,
    });
    const accMat = new THREE.MeshStandardMaterial({
      color: acc, emissive: acc, emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.2,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    // Distinct silhouette per pet style
    let body;
    if (petDef.style === 'golem' || petDef.style === 'horned') {
      body = new THREE.Mesh(new THREE.BoxGeometry(16, 16, 14), bodyMat);
      body.position.y = 14;
      g.add(body);
      // Horns or shoulder plates
      const h1 = new THREE.Mesh(new THREE.ConeGeometry(3.2, 8, 5), accMat);
      h1.position.set(-6, 24, 0); h1.rotation.z = 0.35; g.add(h1);
      const h2 = new THREE.Mesh(new THREE.ConeGeometry(3.2, 8, 5), accMat);
      h2.position.set(6, 24, 0); h2.rotation.z = -0.35; g.add(h2);
    } else if (petDef.style === 'pup') {
      body = new THREE.Mesh(new THREE.BoxGeometry(12, 10, 18), bodyMat);
      body.position.y = 9;
      g.add(body);
      const head = new THREE.Mesh(new THREE.BoxGeometry(10, 9, 10), bodyMat);
      head.position.set(0, 15, 9);
      g.add(head);
      const earL = new THREE.Mesh(new THREE.ConeGeometry(2.2, 5.5, 4), accMat);
      earL.position.set(-3.2, 21, 9); g.add(earL);
      const earR = new THREE.Mesh(new THREE.ConeGeometry(2.2, 5.5, 4), accMat);
      earR.position.set(3.2, 21, 9); g.add(earR);
    } else if (petDef.style === 'sprout') {
      body = new THREE.Mesh(new THREE.CylinderGeometry(5, 8, 16, 7), bodyMat);
      body.position.y = 10;
      g.add(body);
      const leaf = new THREE.Mesh(new THREE.OctahedronGeometry(8, 0), accMat);
      leaf.position.y = 22;
      g.add(leaf);
    } else {
      // Floating arcane orb / skull / crown spirit
      body = new THREE.Mesh(new THREE.OctahedronGeometry(10, 1), bodyMat);
      body.position.y = 20;
      g.add(body);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(13, 1.4, 6, 18), accMat);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = 20;
      ring.name = 'orbitRing';
      g.add(ring);
    }

    // Glowing eyes
    const eyeY = petDef.style === 'pup' ? 16 : (petDef.style === 'golem' || petDef.style === 'horned' ? 16 : 21);
    const eyeZ = petDef.style === 'pup' ? 14.2 : 8.5;
    const eL = new THREE.Mesh(new THREE.SphereGeometry(1.6, 6, 6), eyeMat);
    eL.position.set(-3, eyeY, eyeZ);
    const eR = new THREE.Mesh(new THREE.SphereGeometry(1.6, 6, 6), eyeMat);
    eR.position.set(3, eyeY, eyeZ);
    g.add(eL); g.add(eR);

    // Soft ground shadow disc
    const shad = new THREE.Mesh(
      new THREE.CircleGeometry(11, 12),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
    );
    shad.rotation.x = -Math.PI / 2;
    shad.position.y = 0.8;
    g.add(shad);

    return g;
  }

  function syncPet3D(scene3d, time) {
    if (!scene3d || !scene3d.scene || typeof THREE === 'undefined') return;
    if (!petState.activeId || !petState.initialized) {
      if (petState.meshGroup) petState.meshGroup.visible = false;
      return;
    }
    const petDef = PET_BY_ID[petState.activeId];
    if (!petDef) return;
    if (petState.meshPetId !== petState.activeId || !petState.meshGroup || !petState.meshGroup.parent) {
      if (petState.meshGroup && petState.meshGroup.parent) {
        petState.meshGroup.parent.remove(petState.meshGroup);
      }
      petState.meshGroup = buildPetMesh3D(petDef);
      petState.meshPetId = petState.activeId;
      if (petState.meshGroup) scene3d.scene.add(petState.meshGroup);
    }
    if (!petState.meshGroup) return;
    petState.meshGroup.visible = true;
    const groundY = (typeof scene3d.groundY === 'function') ? scene3d.groundY(petState.x, petState.y) : 0;
    const bob = Math.sin((time || 0) * 4.2) * 3.2;
    petState.meshGroup.position.set(petState.x, groundY + Math.max(0, bob), petState.y);
    petState.meshGroup.rotation.y = Math.PI * 0.5 - (petState.angle || 0);
    const ring = petState.meshGroup.getObjectByName('orbitRing');
    if (ring) ring.rotation.z = (time || 0) * 2.1;
  }

  function drawWorldMarkers(ctx, viewW, viewH, camera, time) {
    const info = getActiveClueStep(lastRaidCtx && lastRaidCtx.world);
    if (!info || !camera || !lastRaidCtx || !clueRegionOk(lastRaidCtx.world, info.clue)) return;
    const st = info.step;
    if (!Number.isFinite(st.x) || !Number.isFinite(st.y)) return;
    const meta = info.meta;
    const p = lastRaidCtx.player;
    if (!p) return;
    const dist = Math.hypot(st.x - p.x, st.y - p.y);
    if (dist > 1400) return;

    // Project world point to screen using Scene3D if available, else 2D camera
    let sx = 0, sy = 0, onScreen = false;
    if (RS.Scene3D && typeof RS.Scene3D.projectWorld === 'function') {
      const pr = RS.Scene3D.projectWorld(st.x, st.y, 18);
      if (pr && pr.visible) { sx = pr.x; sy = pr.y; onScreen = true; }
    } else if (camera) {
      const zoom = camera.zoom || 1;
      sx = viewW * 0.5 + (st.x - camera.x) * zoom;
      sy = viewH * 0.5 + (st.y - camera.y) * zoom;
      onScreen = sx > -60 && sx < viewW + 60 && sy > -60 && sy < viewH + 60;
    }
    if (!onScreen) return;

    const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 4.5);
    ctx.save();
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.65 + 0.35 * pulse;
    ctx.beginPath();
    ctx.arc(sx, sy, 22 + pulse * 10, 0, Math.PI * 2);
    ctx.stroke();

    // Golden X marks the spot
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(sx - 10, sy - 10); ctx.lineTo(sx + 10, sy + 10);
    ctx.moveTo(sx + 10, sy - 10); ctx.lineTo(sx - 10, sy + 10);
    ctx.stroke();

    ctx.font = '700 11px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff3c4';
    ctx.fillText(dist <= 155 ? 'DIG HERE (G)' : 'TREASURE SPOT', sx, sy - 30 - pulse * 4);
    ctx.restore();
  }

  function drawMinimapMarker(ctx, toX, toY, time) {
    const info = getActiveClueStep(lastRaidCtx && lastRaidCtx.world);
    if (!info || !lastRaidCtx || !clueRegionOk(lastRaidCtx.world, info.clue)) return;
    const st = info.step;
    if (!Number.isFinite(st.x) || !Number.isFinite(st.y)) return;
    const meta = info.meta;
    const mx = toX(st.x);
    const my = toY(st.y);
    const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 5);
    ctx.save();
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mx, my, 5 + pulse * 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(mx - 4, my - 4); ctx.lineTo(mx + 4, my + 4);
    ctx.moveTo(mx + 4, my - 4); ctx.lineTo(mx - 4, my + 4);
    ctx.stroke();
    ctx.restore();
  }

  // =========================================================================
  // 8. GAMEPLAY HOOKS (called from combat.js, loot.js, skills.js, main.js)
  // =========================================================================
  function onBossKill(bossId, enemy, world) {
    const petDef = PET_BY_BOSS[bossId];
    if (petDef && RS.Save && RS.Save.getPets) {
      const pt = RS.Save.getPets();
      if (!pt.unlocked[petDef.id]) {
        const perks = getDiaryPerks();
        const chance = petDef.chance * (1 + (perks.petLuckMul || 0));
        if (Math.random() < chance) {
          const kc = (RS.Save.getBossStats && RS.Save.getBossStats(bossId).kills) || 1;
          RS.Save.unlockPet(petDef.id, kc);
          if (enemy && RS.Render) {
            RS.Render.spawnFloat("YOU HAVE A FUNNY FEELING LIKE YOU'RE BEING FOLLOWED...", enemy.x, enemy.y - 96, '#ffcf40', 16);
            RS.Render.burstEmbers(enemy.x, enemy.y - 20, 36);
          }
          showToast('RARE BOSS PET!', 'Unlocked ' + petDef.name + ' (KC ' + kc + ')!', petDef.color);
        }
      }
    }
    evaluateDiaries(true);
  }

  function onEnemyKill(enemy, biomeId) {
    if (RS.Save && RS.Save.incDiaryProgress && biomeId) {
      RS.Save.incDiaryProgress('kill_' + biomeId, 1, true);
    }
    evaluateDiaries(true);
  }

  function onVisitBiome(biomeId) {
    if (!biomeId || !RS.Save || !RS.Save.getDiaries) return;
    const d = RS.Save.getDiaries();
    if (!d.progress['visit_' + biomeId]) {
      RS.Save.incDiaryProgress('visit_' + biomeId, 1);
      evaluateDiaries(true);
    }
  }

  function onGather(skillId) {
    if (!RS.Save || !RS.Save.incDiaryProgress) return;
    RS.Save.incDiaryProgress('gather_total', 1, true);
    if (skillId) RS.Save.incDiaryProgress('gather_' + skillId, 1, true);
    evaluateDiaries(true);
  }

  function onLootContainer() {
    if (!RS.Save || !RS.Save.incDiaryProgress) return;
    RS.Save.incDiaryProgress('loot_containers', 1, true);
    evaluateDiaries(true);
  }

  function onItemLooted(itemId, biomeId, count) {
    if (!itemId) return;
    const base = canonicalBaseId(itemId);
    if (!base || base === 'coins') return;
    const catKey = biomeId ? ('biome_' + biomeId) : null;
    recordItem(base, catKey, count || 1);
    // Auto-activate a picked-up clue scroll if none is active
    const def = RS.ITEMS && RS.ITEMS[base];
    if (def && def.clueTier && RS.Save && RS.Save.getClues) {
      const c = RS.Save.getClues();
      if (!c.active) activateClue(def.clueTier, false);
    }
  }

  // =========================================================================
  // 9. HOME BASE UI: LOG PANEL (Collection Log / Pets / Diaries / Clues)
  //    AND MARKET PANEL (Grand Exchange)
  // =========================================================================
  const uiState = {
    logSubTab: 'collection', // 'collection' | 'pets' | 'diaries' | 'clues' | 'chronicle'
    selectedLogCat: 'boss_dread_archon',
    marketMode: 'sell', // 'sell' | 'buy'
    marketCat: 'all',
    marketSearch: '',
    marketMsg: '',
    marketKitConfirm: false, // explicit two-step confirmation for the kit card
    marketKitShownTotal: 0, // kit total actually shown on the confirm step (stale-price guard)
  };

  // ---------------------------------------------------------------------
  // CHRONICLE — Veilbound Expeditions: four connected lore stories woven
  // from real POI plaques actually discovered in the wilds. Pure read of
  // the existing Save lore flags (RS.Save.isLoreRead): no new Save state,
  // no XP, no items, no currency. Completing a story's exact plaque set
  // only earns a personal distinction (a titled honor) shown here.
  // ---------------------------------------------------------------------
  const CHRONICLE_STORIES = [
    {
      id: 'verdant_whisper',
      name: 'Verdant Whisper',
      titleId: 'lantern_keeper',
      title: 'Lantern Keeper',
      color: '#7ee8a2',
      story: 'The Oldwood druids bound their circle-oath to a humming spire, and a woodcutter’s last tally proved the bind was rotting. Read all three marks and the Whisper walks home with you.',
      hook: 'Something still hums under the Oldwood canopy, but the circle’s oath has gone quiet — the wood keeps what it lost.',
      clues: [
        { note: 'poi_druid_stone_circle', plaque: 'Oath of the Verdant Ring', source: 'Overgrown Druid Stone Circle', hint: 'A mossy menhir oath: those who keep the circle leave with swifter stride.', vague: 'Where old stones still stand in a ring beneath the moss.' },
        { note: 'poi_whispering_obelisk_grove', plaque: 'The Humming Spire', source: 'Whispering Obelisk Grove', hint: 'A spire that hums the circle’s chant back to it.', vague: 'A thin place in the grove where the wind learns an old tune.' },
        { note: 'poi_blighted_root_hollow', plaque: 'Woodcutter’s Last Tally', source: 'Blighted Root Hollow', hint: 'Fourteen cords cut before the sap turned black — and a lockbox left behind the roots.', vague: 'Where the roots have closed around something the forest gave up on.' },
      ],
    },
    {
      id: 'drowned_watch',
      name: 'Drowned Watch',
      titleId: 'marsh_witness',
      title: 'Marsh Witness',
      color: '#6fb7ff',
      story: 'The watchtower drowned mid-log, the titan beneath the mire predates Haven Crossing itself, and a hermit boils vapours from the same black peat. The marsh’s three marks make you its witness.',
      hook: 'The marsh keeps everything it drowns — sunken timber, bones too old for any chart, and a light that never quite went out.',
      clues: [
        { note: 'poi_sunken_watchtower', plaque: 'Watchman’s Flood Log', source: 'Sunken Watchtower', hint: 'A waterlogged log sealed in wax: keep the coffer key dry.', vague: 'Where the water holds its breath over drowned timbers.' },
        { note: 'poi_petrified_giants_ribcage', plaque: 'Bones of the First Titan', source: 'Petrified Giant’s Ribcage', hint: 'A brass surveyor plaque on a calcified rib — marrow-fire still glows below.', vague: 'Where the mire floor arches over bones no living map explains.' },
        { note: 'poi_hermits_alchemy_hut', plaque: 'Alchemist’s Mire Recipe', source: 'Hermit’s Alchemy Hut', hint: 'Chalk on a crooked signboard: bog-bloom, iron filings, simmer till emerald.', vague: 'Where smoke that is not woodsmoke rises past the reeds.' },
      ],
    },
    {
      id: 'frostbound_oath',
      name: 'Frostbound Oath',
      titleId: 'frostbound_witness',
      title: 'Frostbound Witness',
      color: '#a8d8ff',
      story: 'Five monoliths seal the Frostpeak ley-line, and the Scouts who fell keeping the high trail lie stacked under a vigil of cold stone. Honour both marks and the oath is witnessed in your name.',
      hook: 'Above the snowline, cold stone keeps a vigil nobody remembers making — and the mountain keeps its own ledger.',
      clues: [
        { note: 'poi_runic_monolith_ring', plaque: 'The Five-Fold Seal', source: 'Runic Monolith Ring', hint: 'Five obelisks anchor the ley-line; break the circle and the mountain wakes.', vague: 'Where the ridge keeps a ring of patient stone against the wind.' },
        { note: 'poi_frozen_cairn_altar', plaque: 'Vigil of the Frostbound', source: 'Frozen Cairn Altar', hint: 'A cairn stacked waist-high so travellers would find the high trail home.', vague: 'Where the snow piles itself into a marker for the sky.' },
      ],
    },
    {
      id: 'lost_tide',
      name: 'Lost Tide',
      titleId: 'tidebound_chronicler',
      title: 'Tidebound Chronicler',
      color: '#ffd27a',
      story: 'The Silver Gull went down on the Blind Shoal, and smugglers still work the same green-brazier tides over her wreck. Piece both marks together and the lost tide tells its whole story.',
      hook: 'Every tide returns something the sea meant to forget — but one ship has never finished its sentence.',
      clues: [
        { note: 'poi_shipwreck_cove', plaque: 'Log of the Silver Gull', source: 'Shipwreck Cove', hint: 'A barnacle-crusted captain slate: hull split on the shoal, a sea-chest above the tide-line.', vague: 'Where the cove keeps what the sea refused to give back.' },
        { note: 'poi_smugglers_tidepool', plaque: 'Tide-Chart of the Blind Shoal', source: 'Smuggler’s Tidepool Cavern', hint: 'Scratched on a beach stone: unload at dead low water when the green brazier burns.', vague: 'Where the low water draws back further than any chart admits.' },
      ],
    },
  ];

  // Read-only progress rows: { id, discovered, total, completed, titleEarned, title }.
  // Derived solely from the persisted lore flags — never writes, never grants.
  function chronicleProgress() {
    const isRead = (RS.Save && typeof RS.Save.isLoreRead === 'function') ? RS.Save.isLoreRead : null;
    const rows = [];
    for (let s = 0; s < CHRONICLE_STORIES.length; s++) {
      const st = CHRONICLE_STORIES[s];
      let discovered = 0;
      for (let c = 0; c < st.clues.length; c++) {
        if (isRead && isRead(st.clues[c].note)) discovered++;
      }
      const completed = discovered >= st.clues.length;
      rows.push({
        id: st.id,
        discovered: discovered,
        total: st.clues.length,
        completed: completed,
        titleEarned: completed,
        title: st.title,
      });
    }
    return rows;
  }

  // ---- Chronicle: Borrowed Dawn Journey record -----------------------------
  // Read-only chronicle derived SOLELY from the real quest definitions and
  // the persisted quest states (RS.Quests.status + the same definition-level
  // gates startQuest enforces: requiresQuest / requiresQuestAny / fork
  // siblings). Chapter statuses are exactly locked | open | completed —
  // nothing is invented, granted, written or rewarded here.
  const JOURNEY_PREFIX = 'borrowed_dawn_';

  // Mirror of the definition-level start gates, computed from the live
  // definitions — never a second source of truth for progression.
  function journeyGateLocked(q) {
    const Q = RS.Quests;
    if (q.requiresQuest && Q.status(q.requiresQuest) !== 'complete') return true;
    if (Array.isArray(q.requiresQuestAny)) {
      let any = false;
      for (let i = 0; i < q.requiresQuestAny.length; i++) {
        if (Q.status(q.requiresQuestAny[i]) === 'complete') { any = true; break; }
      }
      if (!any) return true;
    }
    if (q.fork) {
      const list = Q.list || [];
      for (let i = 0; i < list.length; i++) {
        const sib = list[i];
        if (sib.id === q.id || sib.fork !== q.fork) continue;
        if (Q.status(sib.id) !== 'not_started') return true; // oath already sworn elsewhere
      }
    }
    return false;
  }

  function journeyStatusOf(q) {
    const Q = RS.Quests;
    if (!Q) return 'locked';
    const st = Q.status(q.id);
    if (st === 'complete') return 'completed';
    if (st === 'in_progress' || st === 'ready') return 'open';
    return journeyGateLocked(q) ? 'locked' : 'open';
  }

  // Compact chapter display names; the full official quest title is always
  // shown alongside, so no naming is hidden.
  const JOURNEY_SHORT_TITLES = {
    borrowed_dawn_break_beacon: 'Break the Beacon',
  };
  const JOURNEY_ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];

  function journeyRows() {
    const Q = RS.Quests;
    const rows = [];
    if (!Q || !Array.isArray(Q.list)) return rows;
    for (let i = 0; i < Q.list.length; i++) {
      const q = Q.list[i];
      if (!q || typeof q.id !== 'string' || q.id.indexOf(JOURNEY_PREFIX) !== 0) continue;
      rows.push({
        id: q.id,
        title: q.title || q.id,
        shortTitle: JOURNEY_SHORT_TITLES[q.id] || q.title || q.id,
        giver: q.giverName || '',
        fork: q.fork || null,
        status: journeyStatusOf(q),
        state: Q.status(q.id),
      });
    }
    return rows;
  }

  function journeyStatusChip(status) {
    const map = {
      completed: { color: '#5fe0a0', label: 'COMPLETED' },
      open: { color: '#ffcf40', label: 'OPEN' },
      locked: { color: '#9aa4b2', label: 'LOCKED' },
    };
    const s = map[status] || map.locked;
    return '<span class="journey-status" style="padding:1px 8px;border:1px solid ' + s.color + ';border-radius:10px;font-size:10px;letter-spacing:0.5px;color:' + s.color + ';">' + s.label + '</span>';
  }

  function journeyHtml() {
    const rows = journeyRows();
    if (!rows.length) return '';
    let html = '<div class="journey-wrap" style="margin-top:10px;">' +
      '<div class="journey-intro" style="margin:2px 2px 6px;font-size:11px;line-height:1.4;opacity:0.85;">JOURNEY — BORROWED DAWN. The expedition chronicle, read straight from the quest log: chapter by chapter, oath by oath. Nothing here is written, spent or granted — the record only remembers.</div>';
    // Group fork siblings (the Lantern Oath) into one chapter row.
    const groups = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.fork) {
        let g = null;
        for (let j = 0; j < groups.length; j++) if (groups[j].fork === r.fork) { g = groups[j]; break; }
        if (!g) { g = { fork: r.fork, members: [] }; groups.push(g); }
        g.members.push(r);
      } else {
        groups.push({ fork: null, members: [r] });
      }
    }
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      const numeral = JOURNEY_ROMAN[gi] || String(gi + 1);
      if (!g.fork) {
        const r = g.members[0];
        html += '<div class="journey-card journey-' + r.status + '" style="border:1px solid rgba(255,255,255,0.14);border-left:3px solid ' + (r.status === 'completed' ? '#5fe0a0' : r.status === 'open' ? '#ffcf40' : '#9aa4b2') + ';border-radius:8px;padding:8px 10px;margin:6px 0;background:rgba(0,0,0,0.22);">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<strong style="font-size:13px;letter-spacing:0.5px;">Chapter ' + numeral + ' — ' + r.shortTitle + '</strong>' + journeyStatusChip(r.status) +
          '</div>' +
          '<div style="font-size:11px;line-height:1.4;opacity:0.8;margin-top:3px;">' + r.title + (r.giver ? ' — ' + r.giver : '') + '</div>' +
        '</div>';
      } else {
        // Lantern Oath fork: show the sworn oath and the sealed-sibling state,
        // both derived from the durable quest states — never a choice UI.
        let chosen = null;
        for (let m = 0; m < g.members.length; m++) if (g.members[m].state !== 'not_started') { chosen = g.members[m]; break; }
        html += '<div class="journey-card journey-fork">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<strong style="font-size:13px;letter-spacing:0.5px;">Chapter ' + numeral + ' — Lantern Oath</strong>' +
            (chosen ? journeyStatusChip(chosen.status) : journeyStatusChip(g.members[0].status)) +
          '</div>';
        for (let m = 0; m < g.members.length; m++) {
          const r = g.members[m];
          const line = r === chosen
            ? '<div style="font-size:11px;line-height:1.4;margin-top:3px;">' + (r.status === 'completed' ? 'Sworn and ' + r.status + ' — ' : 'Sworn — ') + r.shortTitle + ' (' + r.title + ', ' + r.giver + ')</div>'
            : '<div style="font-size:11px;line-height:1.4;opacity:0.65;margin-top:2px;">' + r.shortTitle + ' (' + r.title + ', ' + r.giver + ') — ' + (chosen ? 'the oath is sealed to the other keeper' : journeyStatusChip(r.status).replace(/<[^>]*>/g, '').toLowerCase()) + '</div>';
          html += line;
        }
        html += '</div>';
      }
    }
    html += '<div class="journey-final" style="font-size:10px;letter-spacing:0.5px;opacity:0.7;margin-top:6px;">THE LAST LANTERN closes the journey only when it is genuinely earned — the record never grants it.</div></div>';
    return html;
  }

  // ---- Chronicle: Greenwarden saga record -------------------------------
  // Read-only record derived SOLELY from the real Greenwarden saga quest
  // definitions (the Lorekeeper's Tally plus the chapters chained behind it
  // through the engine's own requiresQuest gate) and the durable quest
  // states. No chapter detail is revealed before the Tally is genuinely
  // paid; a revealed chapter shows its exact next witness label; locked
  // future chapters stay sealed with no titles, steps or ids. Nothing is
  // written, granted, unlocked or saved here.
  const GREENWARDEN_ROOT_QUEST = 'lorekeeper_verdant_tally';

  function greenwardenSagaChapters() {
    const Q = RS.Quests;
    if (!Q || !Array.isArray(Q.list) || typeof Q.get !== 'function') return [];
    const root = Q.get(GREENWARDEN_ROOT_QUEST);
    if (!root) return [];
    const chapters = [];
    const seen = {};
    let next = root.id;
    for (;;) {
      let found = null;
      for (let i = 0; i < Q.list.length; i++) {
        const q = Q.list[i];
        if (q && q.requiresQuest === next && !seen[q.id]) { found = q; break; }
      }
      if (!found || chapters.length >= 12) break; // linear saga chain, bounded
      seen[found.id] = true;
      chapters.push(found);
      next = found.id;
    }
    return chapters;
  }

  // Exact next witness label of a revealed chapter: the first step not yet
  // at goal per the real stepProgress (durable state only — live raid visits
  // never bank), or null when every step is done and only the Lorekeeper's
  // payout remains.
  function greenwardenNextWitness(def) {
    const Q = RS.Quests;
    const raw = (Q.raw && Q.raw(def.id)) || {};
    const steps = def.steps || [];
    for (let i = 0; i < steps.length; i++) {
      if (Q.stepProgress(def, raw, steps[i]) < steps[i].goal) return steps[i].label || '';
    }
    return null;
  }

  const GREENWARDEN_STATE_CHIP = {
    available: { color: '#ffcf40', label: 'AVAILABLE' },
    in_progress: { color: '#7ec8ff', label: 'IN PROGRESS' },
    ready: { color: '#5fe0a0', label: 'READY' },
    complete: { color: '#5fe0a0', label: 'COMPLETE' },
  };

  function greenwardenSagaHtml() {
    const Q = RS.Quests;
    if (!Q || typeof Q.status !== 'function') return '';
    const chapters = greenwardenSagaChapters();
    const tallyPaid = Q.status(GREENWARDEN_ROOT_QUEST) === 'complete';
    // Walk the real chain once: every durable completion stays on the
    // record, then the single revealed chapter (the first not yet complete).
    // Locked future chapters are never emitted.
    let completed = 0;
    const rows = [];
    if (tallyPaid) {
      for (let i = 0; i < chapters.length; i++) {
        const st = Q.status(chapters[i].id);
        if (st === 'complete') {
          completed++;
          rows.push({ def: chapters[i], index: i, state: 'complete' });
          continue;
        }
        // First non-complete chapter of a paid chain is genuinely available
        // (the engine's own requiresQuest gate already opened it); anything
        // after it stays sealed and is never emitted.
        rows.push({ def: chapters[i], index: i, state: st === 'ready' ? 'ready' : st === 'in_progress' ? 'in_progress' : 'available' });
        break;
      }
    }
    let html = '<div class="greenwarden-saga" data-greenwarden-saga data-greenwarden-completed="' + completed + '" style="margin-top:10px;">' +
      '<div class="greenwarden-intro" style="margin:2px 2px 6px;font-size:11px;line-height:1.4;opacity:0.85;">THE GREENWARDEN SAGA. The Lorekeeper\u2019s chronicle, read straight from the quest log. Nothing here is written, spent or granted \u2014 the record only remembers.</div>';
    if (!tallyPaid || !chapters.length) {
      html += '<div class="greenwarden-sealed" style="font-size:11px;opacity:0.7;font-style:italic;">The saga stays sealed until a safe hand has proven the Tally.</div>';
    } else {
      for (let ri = 0; ri < rows.length; ri++) {
        const def = rows[ri].def;
        const state = rows[ri].state;
        const chip = GREENWARDEN_STATE_CHIP[state];
        const witness = state === 'complete' ? null : greenwardenNextWitness(def);
        html += '<div class="greenwarden-card greenwarden-' + state + '" data-greenwarden-chapter="' + def.id + '" data-greenwarden-state="' + state + '" style="border:1px solid rgba(255,255,255,0.14);border-left:3px solid ' + chip.color + ';border-radius:8px;padding:8px 10px;margin:6px 0;background:rgba(0,0,0,0.22);">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<strong style="font-size:13px;letter-spacing:0.5px;">Chapter ' + (rows[ri].index + 1) + ' \u2014 ' + def.title + '</strong>' +
            '<span style="padding:1px 8px;border:1px solid ' + chip.color + ';border-radius:10px;font-size:10px;letter-spacing:0.5px;color:' + chip.color + ';">' + chip.label + '</span>' +
          '</div>' +
          '<div style="font-size:11px;line-height:1.4;opacity:0.85;margin-top:3px;">' + (def.giverName ? def.giverName + ' \u00b7 ' : '') +
            (state === 'complete'
              ? 'Witnessed and paid \u2014 the saga remembers.'
              : witness
                ? 'Next witness: ' + witness
                : 'The witness is complete \u2014 carry it to the ' + (def.giverName || 'Lorekeeper') + '.') +
          '</div>' +
        '</div>';
      }
      if (completed < chapters.length) {
        html += '<div class="greenwarden-sealed" style="font-size:10px;letter-spacing:0.5px;opacity:0.6;margin-top:4px;">Further chapters stay sealed until their witness is genuinely carried home.</div>';
      }
    }
    html += '</div>';
    return html;
  }

  function renderSparkline(history, color) {
    const arr = (history && history.length > 1) ? history : [1, 1];
    const w = 54, h = 18;
    const min = 0.65, max = 1.50;
    const pts = arr.map(function (v, idx) {
      const x = (idx / Math.max(1, arr.length - 1)) * w;
      const y = h - ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * (h - 4) - 2;
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    return '<svg class="ge-spark" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '"><polyline fill="none" stroke="' + (color || '#ffcf40') + '" stroke-width="1.8" points="' + pts + '"/></svg>';
  }

  function renderLogPanel(rootEl, onRefresh) {
    if (!rootEl) return;
    evaluateDiaries(false);
    const tot = getCollectionTotals();
    const pt = (RS.Save && RS.Save.getPets) ? RS.Save.getPets() : { unlocked: {}, active: null };
    const petsOwned = Object.keys(pt.unlocked || {}).length;
    const perks = getDiaryPerks();
    const clues = (RS.Save && RS.Save.getClues) ? RS.Save.getClues() : { active: null, totalCompleted: 0, completed: {} };
    const chronRowsAll = chronicleProgress();
    let chronCompleted = 0;
    for (let ci = 0; ci < chronRowsAll.length; ci++) if (chronRowsAll[ci].completed) chronCompleted++;

    let bodyHtml = '';
    if (uiState.logSubTab === 'collection') {
      let sideHtml = '';
      let activeCat = ALL_LOG_CATS[0];
      for (let s = 0; s < LOG_SECTIONS.length; s++) {
        const sec = LOG_SECTIONS[s];
        sideHtml += '<div class="clog-group-hdr">' + sec.group.toUpperCase() + '</div>';
        for (let c = 0; c < sec.cats.length; c++) {
          const cat = sec.cats[c];
          if (cat.id === uiState.selectedLogCat) activeCat = cat;
          const ct = getCatTotals(cat);
          const done = ct.found >= ct.total && ct.total > 0;
          sideHtml += '<button type="button" class="clog-cat-btn' + (cat.id === uiState.selectedLogCat ? ' active' : '') + (done ? ' complete' : '') + '" data-clog-cat="' + cat.id + '">' +
            '<span class="ccb-name">' + cat.name + '</span>' +
            '<span class="ccb-cnt">' + ct.found + '/' + ct.total + '</span>' +
          '</button>';
        }
      }
      const actTot = getCatTotals(activeCat);
      let gridHtml = '';
      for (let i = 0; i < activeCat.items.length; i++) {
        const iid = activeCat.items[i];
        const cnt = getItemCountInLog(iid);
        const got = cnt > 0;
        const pet = PET_BY_ID[iid];
        const def = RS.ITEMS && RS.ITEMS[iid];
        const name = pet ? pet.name : (def ? def.name : iid);
        const rCol = pet ? pet.color : (def && RS.RARITY && RS.RARITY[def.rarity] ? RS.RARITY[def.rarity].color : '#9fb0c2');
        const ico = pet
          ? '<span class="pet-orb-ico" style="--pc:' + pet.color + '">★</span>'
          : ((def && RS.Icons && RS.Icons.svg) ? RS.Icons.svg(def.icon || 'crate') : '');
        gridHtml += '<div class="clog-slot' + (got ? ' got' : ' missing') + '" style="--rc:' + rCol + '" title="' + name + '">' +
          '<div class="cs-ico">' + ico + '</div>' +
          '<div class="cs-name">' + name + '</div>' +
          '<div class="cs-cnt">' + (got ? ('×' + cnt) : '—') + '</div>' +
        '</div>';
      }
      bodyHtml =
        '<div class="clog-layout">' +
          '<div class="clog-sidebar">' + sideHtml + '</div>' +
          '<div class="clog-main">' +
            '<div class="clog-cat-head"><strong>' + activeCat.name + '</strong><span>Obtained: <em>' + actTot.found + '/' + actTot.total + '</em></span></div>' +
            '<div class="clog-grid">' + gridHtml + '</div>' +
          '</div>' +
        '</div>';
    } else if (uiState.logSubTab === 'pets') {
      let cards = '';
      for (let i = 0; i < PETS.length; i++) {
        const p = PETS[i];
        const owned = pt.unlocked && pt.unlocked[p.id];
        const isActive = pt.active === p.id;
        cards += '<div class="pet-card' + (owned ? ' owned' : ' locked') + (isActive ? ' active' : '') + '" style="--pc:' + p.color + '">' +
          '<div class="pet-badge"><span class="pet-orb-ico" style="--pc:' + p.color + '">★</span></div>' +
          '<div class="pet-info">' +
            '<div class="pet-name">' + p.name + (isActive ? ' <span class="pet-tag">FOLLOWING</span>' : '') + '</div>' +
            '<div class="pet-src">' + p.bossName + ' · 1 in ' + Math.round(1 / p.chance) + ' drop</div>' +
            '<div class="pet-desc">' + p.desc + '</div>' +
            (owned ? '<div class="pet-meta">Obtained at KC ' + (owned.kcAtDrop || 1) + '</div>' : '') +
          '</div>' +
          '<div class="pet-act">' +
            (owned
              ? '<button type="button" class="mini-btn pet-toggle-btn" data-pet-toggle="' + p.id + '">' + (isActive ? 'DISMISS' : 'FOLLOW') + '</button>'
              : '<span class="pet-lock-lbl">LOCKED</span>') +
          '</div>' +
        '</div>';
      }
      bodyHtml = '<div class="pets-list">' + cards + '</div>';
    } else if (uiState.logSubTab === 'diaries') {
      const snap = buildDiarySnapshot();
      let dHtml = '';
      for (let b = 0; b < DIARIES.length; b++) {
        const diary = DIARIES[b];
        let tiersHtml = '';
        for (let t = 0; t < diary.tiers.length; t++) {
          const to = diary.tiers[t];
          const key = diary.biome + '_' + to.tier;
          let tasksHtml = '';
          let doneAll = true;
          let doneN = 0;
          for (let k = 0; k < to.tasks.length; k++) {
            const tk = to.tasks[k];
            const cur = Math.min(tk.target, Math.floor(tk.get(snap)));
            const ok = cur >= tk.target;
            if (!ok) doneAll = false; else doneN++;
            tasksHtml += '<div class="dt-row' + (ok ? ' done' : '') + '">' +
              '<span class="dt-check">' + (ok ? '✓' : '○') + '</span>' +
              '<span class="dt-txt">' + tk.text + '</span>' +
              '<span class="dt-val">' + cur + '/' + tk.target + '</span>' +
            '</div>';
          }
          const unlocked = doneAll || !!snap.claimed[key];
          tiersHtml += '<div class="diary-tier' + (unlocked ? ' done' : '') + '">' +
            '<div class="diary-tier-head"><span class="dth-lbl">' + to.label.toUpperCase() + '</span><span class="dth-perk">' + (unlocked ? '✓ ' : '') + to.perkLabel + '</span></div>' +
            '<div class="diary-tier-prog"><span class="dtp-bar"><i style="width:' + (to.tasks.length ? Math.round(doneN / to.tasks.length * 100) : 0) + '%"></i></span><em class="dtp-badge' + (unlocked ? ' done' : '') + '">' + doneN + '/' + to.tasks.length + '</em></div>' +
            '<div class="diary-tasks">' + tasksHtml + '</div>' +
          '</div>';
        }
        dHtml += '<div class="diary-biome-card" style="--dc:' + diary.color + '">' +
          '<div class="dbc-head"><strong>' + diary.name + '</strong></div>' +
          '<div class="dbc-tiers">' + tiersHtml + '</div>' +
        '</div>';
      }
      bodyHtml = '<div class="diaries-list">' + dHtml + '</div>';
    } else if (uiState.logSubTab === 'clues') {
      const act = clues.active;
      let actHtml = '<div class="clue-active-box empty">No active Treasure Trail. Loot Clue Scrolls from enemies or buy Easy/Medium scrolls on the Grand Exchange.</div>';
      const info = resolveClueStep(act);
      if (act && !info) {
        actHtml = '<div class="clue-active-box empty">Active trail unavailable. No dig location can be verified.</div>';
      } else if (info) {
        const { meta, step: st } = info;
        actHtml = '<div class="clue-active-box" style="--cc:' + meta.color + '">' +
          '<div class="cab-head"><strong>ACTIVE ' + meta.name.toUpperCase() + ' CLUE</strong><span>Step ' + ((act.step || 0) + 1) + ' of ' + act.steps.length + ' · ' + st.name + '</span></div>' +
          '<div class="cab-riddle">"' + st.riddle + '"</div>' +
          '<div class="cab-foot">' +
            (act.trailKind === 'ordinary-regional' && optionalRegionalTrail(act.regionId) && optionalRegionalTrail(act.regionId).deployLabel
              ? optionalRegionalTrail(act.regionId).deployLabel : 'Deploy into a raid') +
            ' and follow the golden X on your minimap, then press DIG (G).</div>' +
        '</div>';
      }

      // An unfinished earned regional trail owns the START: keep the stocked
      // control visible but visibly disabled with a truthful reason, so a tap
      // can never spend a scroll on replacing it.
      let regionalTrailActive = false;
      if (RS.Save && RS.Save.getClues) {
        const guardTrail = RS.Save.getClues().active;
        regionalTrailActive = !!(guardTrail && typeof guardTrail.regionId === 'string');
      }
      const stormReachable = regionalTrailReachable('storm');
      const tideReachable = regionalTrailReachable('tide');
      const tiers = ['easy', 'medium', 'hard', 'elite'];
      let scrollBtns = '', casketBtns = '';
      for (let i = 0; i < tiers.length; i++) {
        const t = tiers[i];
        const m = CLUE_TIER_META[t];
        const sc = RS.Save ? RS.Save.stashCount(m.itemId) : 0;
        const cc = RS.Save ? RS.Save.stashCount(m.casketId) : 0;
        const doneN = (clues.completed && clues.completed[t]) || 0;
        scrollBtns += '<div class="clue-tier-row" style="--cc:' + m.color + '">' +
          '<div><strong>' + m.name + ' Clue</strong> <span>(' + doneN + ' completed)</span></div>' +
          '<div class="ctr-acts">' +
            '<button type="button" class="mini-btn" data-clue-start="' + t + '"' + (sc > 0 && !regionalTrailActive ? '' : ' disabled') + (regionalTrailActive ? ' title="Finish the regional trail first"' : '') + '>START (' + sc + ')</button>' +
            (t === 'medium' ?
              '<button type="button" class="mini-btn" data-clue-start="medium" data-clue-region="storm"' +
              (sc > 0 && !regionalTrailActive && stormReachable ? '' : ' disabled') +
              (!stormReachable ? ' title="Unlock Stormfang Coast first"' :
                regionalTrailActive ? ' title="Finish the regional trail first"' : '') +
              '>STORMFANG TRAIL (' + sc + ')' + (stormReachable ? '' : ' · LOCKED') + '</button>' +
              '<button type="button" class="mini-btn" data-clue-start="medium" data-clue-region="tide"' +
              (sc > 0 && !regionalTrailActive && tideReachable ? '' : ' disabled') +
              (!tideReachable ? ' title="Unlock Tidemarch Isles first"' :
                regionalTrailActive ? ' title="Finish the regional trail first"' : '') +
              '>TIDEMARCH TRAIL (' + sc + ')' + (tideReachable ? '' : ' · LOCKED') + '</button>' : '') +
            '<button type="button" class="mini-btn clue-open-btn" data-casket-open="' + t + '"' + (cc > 0 ? '' : ' disabled') + '>OPEN CASKET (' + cc + ')</button>' +
            '<button type="button" class="mini-btn clue-attune-btn" data-casket-attune="' + t + '"' + (cc > 0 ? '' : ' disabled') + '>ATTUNE: SUPPLIES (' + cc + ')</button>' +
          '</div>' +
        '</div>';
      }

      let lastLootHtml = '';
      if (lastCasketLoot && lastCasketLoot.items) {
        const chips = lastCasketLoot.items.map(function (it) {
          const d = RS.ITEMS && RS.ITEMS[it.id];
          const nm = d ? d.name : it.id;
          return '<span class="casket-loot-chip' + (it.isUnique ? ' unique' : '') + '">' + it.count + '× ' + nm + '</span>';
        }).join('');
        lastLootHtml = '<div class="casket-last-loot"><div class="cll-hdr">LAST CASKET REWARD (' + lastCasketLoot.meta.name.toUpperCase() + (lastCasketLoot.focus === 'supplies' ? ' · SUPPLIES ATTUNED' : '') + ')</div><div class="cll-chips">' + chips + '</div></div>';
      }

      const attuneHint = '<div class="clue-attune-hint" style="margin:6px 2px 0;font-size:11px;line-height:1.35;opacity:0.85;">WAYFARER\'S CASKET ATTUNEMENT — <strong>OPEN CASKET</strong> keeps the Traditional roll (one gear item + supplies). <strong>ATTUNE: SUPPLIES</strong> trades that single gear roll for two EXTRA supply rolls of the same tier. Coin range and unique chance are unchanged either way.</div>';

      bodyHtml = '<div class="clues-wrap">' + actHtml + '<div class="clue-tiers-box">' + scrollBtns + attuneHint + '</div>' + lastLootHtml + '</div>';
    } else if (uiState.logSubTab === 'chronicle') {
      // Chronicle: read-only reconquest of the four Veilbound Expeditions
      // stories. Renders exact found/missing plaque clues from the real lore
      // flags; earning a distinction is purely a label, never a reward.
      const chronRows = chronicleProgress();
      let chronHtml = '<div class="chronicle-intro" style="margin:2px 2px 8px;font-size:11px;line-height:1.4;opacity:0.85;">VEILBOUND EXPEDITIONS — four connected stories stitched from the plaques scattered across the wilds. Find every plaque of a story to earn its distinction. Nothing here is spent, sold or granted — the wilds remember.</div>';
      // Personal distinction selector: wear an earned Chronicle title (or
      // None). Cosmetic only — the real Save.setStoryTitle write, shown on
      // the title-career line. Unearned stories stay visibly locked.
      const activeStoryTitle = (RS.Save && RS.Save.getStoryTitle) ? RS.Save.getStoryTitle() : null;
      const optBase = 'font-size:10px;letter-spacing:0.5px;padding:2px 8px;border-radius:10px;cursor:pointer;background:rgba(0,0,0,0.25);';
      let titleSelHtml = '<div class="chronicle-title-sel" style="margin:6px 0;padding:6px 8px;border:1px dashed rgba(255,255,255,0.22);border-radius:8px;">' +
        '<div style="font-size:10px;letter-spacing:0.5px;opacity:0.8;margin-bottom:5px;">WEAR A DISTINCTION — cosmetic, shown on your title career</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">';
      const noneActive = !activeStoryTitle;
      titleSelHtml += '<button type="button" class="chronicle-title-opt' + (noneActive ? ' active' : '') + '" data-story-title="none" style="' + optBase + (noneActive ? 'border:1px solid #d6c69c;color:#d6c69c;' : 'border:1px solid rgba(255,255,255,0.25);opacity:0.8;color:#d6c69c;') + '">' + (noneActive ? '● ' : '') + 'NONE</button>';
      for (let s = 0; s < CHRONICLE_STORIES.length; s++) {
        const st = CHRONICLE_STORIES[s];
        const row = chronRows[s];
        const active = activeStoryTitle === st.titleId;
        if (row.completed) {
          titleSelHtml += '<button type="button" class="chronicle-title-opt' + (active ? ' active' : '') + '" data-story-title="' + st.titleId + '" style="' + optBase + 'border:1px solid ' + st.color + ';color:' + st.color + ';' + (active ? '' : 'opacity:0.85;') + '">' + (active ? '● ' : '') + st.title.toUpperCase() + '</button>';
        } else {
          titleSelHtml += '<span class="chronicle-title-opt locked" style="' + optBase + 'border:1px solid rgba(255,255,255,0.14);opacity:0.55;cursor:default;color:' + st.color + ';" title="Read every plaque of ' + st.name + ' to earn it">' + st.title.toUpperCase() + ' — LOCKED ' + row.discovered + '/' + row.total + '</span>';
        }
      }
      titleSelHtml += '</div></div>';
      if (RS.ContinentProgression && RS.ContinentProgression.storyProgress) {
        const trail = RS.ContinentProgression.storyProgress('verdant');
        const hint = trail.complete ? 'Vault unsealed.' :
          trail.nextCheckpointId === REGIONAL_CLUES.verdant.loreId ?
            'Read the ledger in Verdant Hollow to start the trail.' :
            'Follow the two dig marks in Verdant Hollow to unseal the vault.';
        chronHtml += '<div class="chronicle-trail" style="margin:6px 0;font-size:12px;line-height:1.4;">' +
          '<strong>The Lantern-Keeper’s Ledger · ' + trail.completedCheckpoints.length + '/' + trail.total +
          '</strong><br>' + hint + '</div>';
      }
      chronHtml += titleSelHtml;
      for (let s = 0; s < CHRONICLE_STORIES.length; s++) {
        const st = CHRONICLE_STORIES[s];
        const row = chronRows[s];
        const doneCls = row.completed ? ' complete' : '';
        let clueHtml = '';
        for (let c = 0; c < st.clues.length; c++) {
          const cl = st.clues[c];
          const found = !!(RS.Save && RS.Save.isLoreRead && RS.Save.isLoreRead(cl.note));
          clueHtml += found
            ? '<div class="chronicle-clue found" style="display:flex;gap:6px;align-items:baseline;margin:3px 0;font-size:11px;line-height:1.35;"><span style="color:#5fe0a0;">&#10003;</span><span><strong>' + cl.plaque + '</strong> — ' + cl.source + '</span></div>'
            : '<div class="chronicle-clue missing" style="display:flex;gap:6px;align-items:baseline;margin:3px 0;font-size:11px;line-height:1.35;opacity:0.72;"><span>&#9675;</span><span>Missing plaque at <strong>' + cl.source + '</strong> — ' + (cl.vague || cl.hint) + '</span></div>';
        }
        const statusHtml = row.completed
          ? '<span class="chronicle-title-chip" style="padding:1px 8px;border:1px solid ' + st.color + ';border-radius:10px;font-size:10px;letter-spacing:0.5px;color:' + st.color + ';">&#9733; ' + st.title.toUpperCase() + ' — EARNED</span>'
          : '<span style="font-size:10px;letter-spacing:0.5px;opacity:0.7;">DISTINCTION: ' + st.title.toUpperCase() + '</span>';
        chronHtml += '<div class="chronicle-card' + doneCls + '" style="border:1px solid rgba(255,255,255,0.14);border-left:3px solid ' + st.color + ';border-radius:8px;padding:8px 10px;margin:6px 0;background:rgba(0,0,0,0.22);">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<strong style="color:' + st.color + ';font-size:13px;letter-spacing:0.5px;">' + st.name + '</strong>' +
            '<span style="font-size:11px;opacity:0.85;">' + row.discovered + '/' + row.total + '</span>' +
          '</div>' +
          // Final synthesis unlocks only on completion; incomplete stories
          // show an evocative unanswered hook instead (no plot spoiler).
          '<div style="font-size:11px;line-height:1.4;opacity:0.9;margin:4px 0 6px;font-style:italic;">' + (row.completed ? st.story : (st.hook || '')) + '</div>' +
          clueHtml +
          '<div style="margin-top:5px;">' + statusHtml + '</div>' +
        '</div>';
      }
      // 34storm — Siren's Tide Chart: a read-only earned checkpoint row. It
      // appears only once the terminal settlement proof is durably banked, and
      // the clue is the exact authored hint — rendering never mutates the save.
      if (RS.Save && RS.Save.isStoryCheckpointEarned &&
          RS.Save.isStoryCheckpointEarned('storm', 'storm_siren_tide_chart')) {
        const sirenClue = "The old cliff road climbs north-east from Siren's Teeth to Galehold Grotto. Follow the winding ridge from Galehold toward the Tomb of the Tempest.";
        chronHtml += '<div class="siren-tide-chart" data-siren-chart-state="earned" data-siren-chart-clue="' +
          sirenClue + '" style="margin:10px 0;padding:12px;border:1px solid var(--gold,#c9a227);border-radius:8px;background:rgba(201,162,39,0.08)">' +
          '<strong>Siren\u2019s Tide Chart</strong> — EARNED' +
          '<div style="margin-top:6px">' + sirenClue + '</div>' +
        '</div>';
      }
      // Journey record: read-only chapter/oath status derived from the real
      // quest definitions and saved quest states (see journeyHtml).
      chronHtml += journeyHtml();
      // Greenwarden saga record: read-only chapter state derived from the real
      // saga quest definitions and durable quest states (see greenwardenSagaHtml).
      chronHtml += greenwardenSagaHtml();
      bodyHtml = '<div class="chronicle-wrap">' + chronHtml + '</div>';
    }

    // Category sidebar scroll memory: rerendering the collection log rebuilds
    // the pane DOM, which would snap the sidebar back to the top and strand the
    // user's selected category off-screen. Remember where the sidebar was so the
    // rerender can restore it (the item pane always starts at the top).
    const keepSidebarTop =
      uiState.logSubTab === 'collection' && typeof rootEl.querySelector === 'function'
        ? (() => {
            const prevSide = rootEl.querySelector('.clog-sidebar');
            return prevSide ? (prevSide.scrollTop || 0) : 0;
          })()
        : 0;

    rootEl.innerHTML =
      '<div class="prog-subtabs">' +
        '<button type="button" class="prog-subtab' + (uiState.logSubTab === 'collection' ? ' active' : '') + '" data-log-sub="collection">COLLECTION <span>' + tot.found + '/' + tot.total + '</span></button>' +
        '<button type="button" class="prog-subtab' + (uiState.logSubTab === 'pets' ? ' active' : '') + '" data-log-sub="pets">BOSS PETS <span>' + petsOwned + '/' + PETS.length + '</span></button>' +
        '<button type="button" class="prog-subtab' + (uiState.logSubTab === 'diaries' ? ' active' : '') + '" data-log-sub="diaries">DIARIES <span>' + (perks._unlocked || 0) + '/' + (perks._total || 20) + '</span></button>' +
        '<button type="button" class="prog-subtab' + (uiState.logSubTab === 'clues' ? ' active' : '') + '" data-log-sub="clues">CLUES <span>' + (clues.totalCompleted || 0) + '</span></button>' +
        '<button type="button" class="prog-subtab' + (uiState.logSubTab === 'chronicle' ? ' active' : '') + '" data-log-sub="chronicle">CHRONICLE <span>' + chronCompleted + '/' + CHRONICLE_STORIES.length + '</span></button>' +
      '</div>' +
      '<div class="prog-subbody">' + bodyHtml + '</div>';

    // Restore sidebar scroll (clamped to the new content) and reset the item
    // pane so the freshly selected category always shows heading + first slot.
    if (uiState.logSubTab === 'collection' && typeof rootEl.querySelector === 'function') {
      const sideEl = rootEl.querySelector('.clog-sidebar');
      if (sideEl) {
        const maxTop = Math.max(0, (sideEl.scrollHeight || 0) - (sideEl.clientHeight || 0));
        sideEl.scrollTop = Math.min(keepSidebarTop, maxTop);
      }
      const mainEl = rootEl.querySelector('.clog-main');
      if (mainEl) mainEl.scrollTop = 0;
    }

    // Wire events
    rootEl.onclick = function (e) {
      const subBtn = e.target.closest('[data-log-sub]');
      if (subBtn) {
        uiState.logSubTab = subBtn.getAttribute('data-log-sub');
        renderLogPanel(rootEl, onRefresh);
        return;
      }
      const catBtn = e.target.closest('[data-clog-cat]');
      if (catBtn) {
        uiState.selectedLogCat = catBtn.getAttribute('data-clog-cat');
        renderLogPanel(rootEl, onRefresh);
        return;
      }
      const titleBtn = e.target.closest('[data-story-title]');
      if (titleBtn && RS.Save && RS.Save.setStoryTitle) {
        const want = titleBtn.getAttribute('data-story-title');
        const ok = RS.Save.setStoryTitle(want === 'none' ? null : want);
        if (ok) {
          renderLogPanel(rootEl, onRefresh);
          if (RS.UI && RS.UI.updateTitleCareer) RS.UI.updateTitleCareer();
          let col = '#d6c69c';
          for (let s = 0; s < CHRONICLE_STORIES.length; s++) if (CHRONICLE_STORIES[s].titleId === want) col = CHRONICLE_STORIES[s].color;
          showToast('CHRONICLE', want === 'none' ? 'Distinction cleared.' : 'Distinction worn: ' + ((RS.Save.storyTitleLabel && RS.Save.storyTitleLabel(want)) || want).toUpperCase() + '.', col);
        } else {
          showToast('CHRONICLE', want === 'none' ? 'Storage refused — the distinction could not be cleared.' : 'Storage refused — the distinction is not worn.', '#ff6b6b');
        }
        return;
      }
      const petBtn = e.target.closest('[data-pet-toggle]');
      if (petBtn && RS.Save && RS.Save.setActivePet) {
        const pid = petBtn.getAttribute('data-pet-toggle');
        const cur = RS.Save.getPets().active;
        RS.Save.setActivePet(cur === pid ? null : pid);
        renderLogPanel(rootEl, onRefresh);
        if (onRefresh) onRefresh();
        return;
      }
      const startBtn = e.target.closest('[data-clue-start]');
      if (startBtn && !startBtn.disabled) {
        // 35storm: the optional Stormfang button carries data-clue-region;
        // plain START buttons carry no region and keep the legacy call shape.
        const regionBtn = typeof startBtn.getAttribute === 'function' ? startBtn.getAttribute('data-clue-region') : null;
        activateClue(startBtn.getAttribute('data-clue-start'), true, regionBtn || undefined);
        renderLogPanel(rootEl, onRefresh);
        if (onRefresh) onRefresh();
        return;
      }
      const openBtn = e.target.closest('[data-casket-open]');
      if (openBtn && !openBtn.disabled) {
        openCasket(openBtn.getAttribute('data-casket-open'), true);
        renderLogPanel(rootEl, onRefresh);
        if (onRefresh) onRefresh();
        return;
      }
      const attuneBtn = e.target.closest('[data-casket-attune]');
      if (attuneBtn && !attuneBtn.disabled) {
        openCasket(attuneBtn.getAttribute('data-casket-attune'), true, { focus: 'supplies' });
        renderLogPanel(rootEl, onRefresh);
        if (onRefresh) onRefresh();
        return;
      }
    };
  }

  function renderMarketPanel(rootEl, onRefresh) {
    if (!rootEl) return;
    const mk = tickMarket(false) || { prices: {}, event: MARKET_EVENTS[MARKET_EVENTS.length - 1], trades: 0 };
    const coins = RS.Save ? RS.Save.stashCount('coins') : 0;
    const perks = getDiaryPerks();
    const ev = mk.event || MARKET_EVENTS[MARKET_EVENTS.length - 1];
    const query = (uiState.marketSearch || '').trim().toLowerCase();

    let rowsHtml = '';
    if (uiState.marketMode === 'sell') {
      const _sd2 = RS.Save ? (typeof RS.Save.data === 'function' ? RS.Save.data() : RS.Save.data) : null;
      const stash = (_sd2 && _sd2.stash) || [];
      let shown = 0;
      for (let i = 0; i < stash.length; i++) {
        const st = stash[i];
        if (!st || !st.id || st.id === 'coins' || st.count <= 0) continue;
        const q = getMarketQuote(st.id);
        if (!q) continue;
        if (query && q.def.name.toLowerCase().indexOf(query) === -1) continue;
        shown++;
        const ico = (RS.Icons && RS.Icons.svg) ? RS.Icons.svg(q.def.icon || 'crate') : '';
        const trendCls = q.pct > 0 ? 'up' : (q.pct < 0 ? 'down' : 'flat');
        const trendTxt = (q.pct > 0 ? '▲ +' : (q.pct < 0 ? '▼ ' : '━ ')) + q.pct + '%';
        const spCol = q.pct > 0 ? '#5fe0a0' : (q.pct < 0 ? '#ff7b8a' : '#d6c69c');
        const spare = RS.Save && RS.Save.spareCount ? RS.Save.spareCount(st.id) : st.count;
        const ownTxt = spare > 0 ? '×' + spare + (spare < st.count ? ' sellable' : '') : 'equipped';
        const actsHtml = spare > 0
          ? '<button type="button" class="mini-btn ge-btn" data-ge-sell="' + st.id + '" data-ge-qty="1">SELL 1</button>' +
            (spare >= 5 ? '<button type="button" class="mini-btn ge-btn" data-ge-sell="' + st.id + '" data-ge-qty="5">×5</button>' : '') +
            '<button type="button" class="mini-btn ge-btn all" data-ge-sell="' + st.id + '" data-ge-qty="' + spare + '">ALL</button>'
          : '<span class="ge-own">Reserved — equipped</span>';
        rowsHtml += '<div class="ge-row">' +
          '<div class="ge-ico">' + ico + '</div>' +
          '<div class="ge-info">' +
            '<div class="ge-name">' + q.def.name + ' <span class="ge-own">' + ownTxt + '</span></div>' +
            '<div class="ge-sub"><span class="ge-price">' + fmtGp(q.sellPrice) + ' ea</span> <span class="ge-trend ' + trendCls + '">' + trendTxt + '</span></div>' +
          '</div>' +
          renderSparkline(q.history, spCol) +
          '<div class="ge-acts">' + actsHtml + '</div>' +
        '</div>';
      }
      if (!shown) rowsHtml = '<div class="ge-empty">No matching items in Bank to sell.</div>';
    } else {
      // Dawn Expedition Kit card — one clearly itemized bundle at the exact
      // sum of live buy quotes (recalculated again at accept time in the API).
      const kitQuotes = [];
      let kitTotal = 0;
      let kitOk = true;
      for (let ki = 0; ki < EXPEDITION_KIT.length; ki++) {
        const kq = getMarketQuote(EXPEDITION_KIT[ki][0]);
        if (!kq) { kitOk = false; break; }
        kitQuotes.push([kq, EXPEDITION_KIT[ki][1]]);
        kitTotal += kq.buyPrice * EXPEDITION_KIT[ki][1];
      }
      if (kitOk) {
        // Remember the exact total this render shows so the confirm step can
        // refuse to trade at a different price if the market refreshed since.
        uiState.marketKitShownTotal = kitTotal;
        const kitCan = coins >= kitTotal;
        const kitIco = (RS.Icons && RS.Icons.svg) ? RS.Icons.svg('crate') : '';
        const kitLines = kitQuotes.map(function (pair) {
          const kq = pair[0], kn = pair[1];
          return kn + '× ' + kq.def.name + ' (' + fmtGp(kq.buyPrice * kn) + ')';
        }).join(' · ');
        rowsHtml += '<div class="ge-row ge-kit-row">' +
          '<div class="ge-ico">' + kitIco + '</div>' +
          '<div class="ge-info">' +
            '<div class="ge-name">Dawn Expedition Kit</div>' +
            '<div class="ge-sub">' + kitLines + '</div>' +
            '<div class="ge-price">' + fmtGp(kitTotal) + ' total</div>' +
          '</div>' +
          '<div class="ge-acts">' +
            (uiState.marketKitConfirm
              ? '<button type="button" class="mini-btn ge-btn buy" data-ge-kit="confirm" data-ge-kit-total="' + kitTotal + '"' + (kitCan ? '' : ' disabled') + '>CONFIRM — ' + fmtGp(kitTotal) + '</button>' +
                '<button type="button" class="mini-btn" data-ge-kit="cancel">CANCEL</button>'
              : '<button type="button" class="mini-btn ge-btn buy" data-ge-kit="buy"' + (kitCan ? '' : ' disabled') + '>BUY KIT — ' + fmtGp(kitTotal) + '</button>') +
          '</div>' +
        '</div>';
      }
      let shown = 0;
      for (let i = 0; i < MARKET_CATALOG.length; i++) {
        const id = MARKET_CATALOG[i];
        const q = getMarketQuote(id);
        if (!q) continue;
        if (uiState.marketCat !== 'all' && q.def.cat !== uiState.marketCat) continue;
        if (query && q.def.name.toLowerCase().indexOf(query) === -1) continue;
        shown++;
        const own = RS.Save ? RS.Save.stashCount(id) : 0;
        const can1 = coins >= q.buyPrice;
        const can5 = coins >= q.buyPrice * 5;
        const ico = (RS.Icons && RS.Icons.svg) ? RS.Icons.svg(q.def.icon || 'crate') : '';
        const trendCls = q.pct > 0 ? 'up' : (q.pct < 0 ? 'down' : 'flat');
        const trendTxt = (q.pct > 0 ? '▲ +' : (q.pct < 0 ? '▼ ' : '━ ')) + q.pct + '%';
        const spCol = q.pct > 0 ? '#5fe0a0' : (q.pct < 0 ? '#ff7b8a' : '#d6c69c');
        rowsHtml += '<div class="ge-row">' +
          '<div class="ge-ico">' + ico + '</div>' +
          '<div class="ge-info">' +
            '<div class="ge-name">' + q.def.name + (own > 0 ? ' <span class="ge-own">In bank: ' + own + '</span>' : '') + '</div>' +
            '<div class="ge-sub"><span class="ge-price">' + fmtGp(q.buyPrice) + '</span> <span class="ge-trend ' + trendCls + '">' + trendTxt + '</span></div>' +
          '</div>' +
          renderSparkline(q.history, spCol) +
          '<div class="ge-acts">' +
            '<button type="button" class="mini-btn ge-btn buy" data-ge-buy="' + id + '" data-ge-qty="1"' + (can1 ? '' : ' disabled') + '>BUY 1</button>' +
            '<button type="button" class="mini-btn ge-btn buy" data-ge-buy="' + id + '" data-ge-qty="5"' + (can5 ? '' : ' disabled') + '>×5</button>' +
          '</div>' +
        '</div>';
      }
      if (!shown) rowsHtml = '<div class="ge-empty">No Grand Exchange offers match your filter.</div>';
    }

    const catsHtml = uiState.marketMode === 'buy'
      ? '<div class="ge-cats">' +
          ['all', 'material', 'consumable', 'tool', 'weapon', 'ammo'].map(function (c) {
            return '<button type="button" class="ge-cat-btn' + (uiState.marketCat === c ? ' active' : '') + '" data-ge-cat="' + c + '">' + c.toUpperCase() + '</button>';
          }).join('') +
        '</div>'
      : '';

    rootEl.innerHTML =
      '<div class="ge-top-bar">' +
        '<div class="ge-pouch"><span>GOLD POUCH</span><strong>' + fmtGp(coins) + '</strong></div>' +
        '<div class="ge-event" style="--ec:' + (ev.color || '#ffcf40') + '"><strong>' + ev.title + '</strong><span>' + ev.desc + (perks.gePriceBonus ? ' · Shore Diary +5% active' : '') + '</span></div>' +
        '<button type="button" class="mini-btn ge-refresh-btn" data-ge-refresh="1" title="Simulate next Grand Exchange price tick">NEW TICK</button>' +
      '</div>' +
      '<div class="ge-controls">' +
        '<div class="ge-mode-btns">' +
          '<button type="button" class="prog-subtab' + (uiState.marketMode === 'sell' ? ' active' : '') + '" data-ge-mode="sell">SELL LOOT</button>' +
          '<button type="button" class="prog-subtab' + (uiState.marketMode === 'buy' ? ' active' : '') + '" data-ge-mode="buy">BUY GEAR &amp; SUPPLIES</button>' +
        '</div>' +
        '<input type="search" class="ge-search" id="ge-search-input" placeholder="Search Grand Exchange…" value="' + String(uiState.marketSearch || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') + '" />' +
      '</div>' +
      catsHtml +
      (uiState.marketMsg ? '<div class="ge-msg">' + uiState.marketMsg + '</div>' : '') +
      '<div class="ge-list">' + rowsHtml + '</div>';

    const searchInp = rootEl.querySelector('#ge-search-input');
    if (searchInp) {
      searchInp.addEventListener('input', function () {
        uiState.marketSearch = searchInp.value || '';
        // Preserve the real caret/selection across the panel re-render so midword
        // typing and literal typed entity text (e.g. "&amp;") survive intact.
        const selStart = typeof searchInp.selectionStart === 'number' ? searchInp.selectionStart : searchInp.value.length;
        const selEnd = typeof searchInp.selectionEnd === 'number' ? searchInp.selectionEnd : selStart;
        const selDir = searchInp.selectionDirection || 'none';
        renderMarketPanel(rootEl, onRefresh);
        const again = rootEl.querySelector('#ge-search-input');
        if (again) {
          again.focus();
          const len = again.value.length;
          const a = Math.max(0, Math.min(selStart, len));
          const b = Math.max(0, Math.min(selEnd, len));
          if (typeof again.setSelectionRange === 'function') again.setSelectionRange(a, b, selDir);
          else { again.selectionStart = a; again.selectionEnd = b; }
        }
      });
    }

    rootEl.onclick = function (e) {
      const mBtn = e.target.closest('[data-ge-mode]');
      if (mBtn) {
        uiState.marketMode = mBtn.getAttribute('data-ge-mode');
        uiState.marketMsg = '';
        uiState.marketKitConfirm = false;
        renderMarketPanel(rootEl, onRefresh);
        return;
      }
      const cBtn = e.target.closest('[data-ge-cat]');
      if (cBtn) {
        uiState.marketCat = cBtn.getAttribute('data-ge-cat');
        renderMarketPanel(rootEl, onRefresh);
        return;
      }
      const rBtn = e.target.closest('[data-ge-refresh]');
      if (rBtn) {
        tickMarket(true);
        uiState.marketMsg = 'Market prices updated!';
        renderMarketPanel(rootEl, onRefresh);
        return;
      }
      const sBtn = e.target.closest('[data-ge-sell]');
      if (sBtn) {
        const res = sellItem(sBtn.getAttribute('data-ge-sell'), Number(sBtn.getAttribute('data-ge-qty')) || 1);
        uiState.marketMsg = res.msg;
        renderMarketPanel(rootEl, onRefresh);
        if (onRefresh) onRefresh();
        return;
      }
      const bBtn = e.target.closest('[data-ge-buy]');
      if (bBtn && !bBtn.disabled) {
        const res = buyItem(bBtn.getAttribute('data-ge-buy'), Number(bBtn.getAttribute('data-ge-qty')) || 1);
        uiState.marketMsg = res.msg;
        renderMarketPanel(rootEl, onRefresh);
        if (onRefresh) onRefresh();
        return;
      }
      const kBtn = e.target.closest('[data-ge-kit]');
      if (kBtn && !kBtn.disabled) {
        const act = kBtn.getAttribute('data-ge-kit');
        if (act === 'cancel') {
          uiState.marketKitConfirm = false;
          renderMarketPanel(rootEl, onRefresh);
          return;
        }
        if (act === 'buy') {
          // Explicit confirmation first; the API recalculates live quotes at accept.
          uiState.marketKitConfirm = true;
          renderMarketPanel(rootEl, onRefresh);
          return;
        }
        if (act === 'confirm') {
          // Pass the total shown on this confirmation step; the API refuses a
          // stale confirm (stale:true, zero mutation) if live quotes moved.
          const shownTotal = uiState.marketKitShownTotal;
          const res = (typeof shownTotal === 'number' && isFinite(shownTotal))
            ? buyExpeditionKit(shownTotal)
            : buyExpeditionKit();
          if (res.stale) {
            // Keep the confirm step up with the recalculated total on screen
            // and ask for a fresh confirm; no goods, coins or trade changed.
            uiState.marketMsg = res.msg;
            renderMarketPanel(rootEl, onRefresh);
            return;
          }
          uiState.marketKitConfirm = false;
          uiState.marketMsg = res.msg;
          renderMarketPanel(rootEl, onRefresh);
          if (onRefresh) onRefresh();
          return;
        }
      }
    };
  }

  RS.Collection = {
    PETS,
    PET_BY_ID,
    PET_BY_BOSS,
    LOG_SECTIONS,
    DIARIES,
    CLUE_SPOTS,
    CLUE_TIER_META,
    MARKET_CATALOG,
    getCollectionTotals,
    recordItem,
    evaluateDiaries,
    getDiaryPerks,
    tickMarket,
    getMarketQuote,
    buyItem,
    buyExpeditionKit,
    EXPEDITION_KIT,
    sellItem,
    activateClue,
    openCasket,
    rollClueDrop,
    digClue,
    getActiveClueStep,
    startRegionalClue,
    startRaid,
    stopRaid,
    update,
    syncPet3D,
    drawWorldMarkers,
    drawMinimapMarker,
    onBossKill,
    onEnemyKill,
    onVisitBiome,
    onGather,
    onLootContainer,
    onItemLooted,
    CHRONICLE_STORIES,
    chronicleProgress,
    showToast,
    renderLogPanel,
    renderMarketPanel,
    petState,
  };
})();

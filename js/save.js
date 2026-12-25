// Raidscape — versioned localStorage save. Never throws on bad/old data.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U || { clamp: function (v, a, b) { return Math.max(a, Math.min(b, v)); } };
  const KEY = 'raidscape.save';
  const VERSION = 15;
  const ONBOARDING_STEPS = ['move', 'attack', 'loot', 'extract'];
  // 34adv journal-clue vault chain: regions whose earned lore journal anchors
  // a hidden regional vault. Whitelisted so unknown/inherited keys in old
  // saves can never enter the profile.
  const REGIONAL_VAULT_REGIONS = ['verdant'];
  // 34adv: regions with authored persistent earned-story chains. Mirrors the
  // regional clue whitelist today; kept separate so story stays its own store.
  const STORY_REGIONS = ['verdant', 'storm'];
  const LEDGER = 'verdant_lantern_vault_journal';
  const VAULT_UNLOCK = 'verdant_lantern_vault_unlocked';
  // 34storm — strict per-region checkpoint whitelist. Only authored IDs
  // survive a load round trip; the storm key is exclusive to the Siren's
  // Tide Chart terminal settlement proof.
  const SIREN_TIDE_CHART = 'storm_siren_tide_chart';
  const STORY_CHECKPOINT_IDS = {
    verdant: [LEDGER, VAULT_UNLOCK],
    storm: [SIREN_TIDE_CHART],
  };
  function freshOnboarding() {
    return { completed: false, steps: { move: false, attack: false, loot: false, extract: false } };
  }
  const SKILL_IDS = (RS.SKILL_ORDER && RS.SKILL_ORDER.length) ? RS.SKILL_ORDER.slice() : ['attack', 'strength', 'defence', 'hitpoints', 'magic', 'ranged', 'mining', 'woodcutting', 'fishing', 'herblore', 'scavenging', 'salvaging', 'crafting', 'smithing', 'runecrafting', 'agility'];

  function emptyGearMap() {
    const g = {};
    const order = RS.Equipment ? RS.Equipment.SLOT_ORDER : ['head', 'cape', 'neck', 'weapon', 'shield', 'body', 'legs', 'gloves', 'boots', 'ring', 'ammo'];
    for (let i = 0; i < order.length; i++) g[order[i]] = null;
    return g;
  }

  function defaultSkills() {
    const out = {};
    for (let i = 0; i < SKILL_IDS.length; i++) out[SKILL_IDS[i]] = { xp: 0 };
    return out;
  }

  // Fresh raiders start with a modest kit so the first descent is a real choice.
  const STARTER_STASH = [
    { id: 'staff', count: 1 },
    { id: 'wand', count: 1 },
    { id: 'scimitar', count: 1 },
    { id: 'sword', count: 1 },
    { id: 'bronze_blade', count: 1 },
    { id: 'wood_bow', count: 1 },
    { id: 'wood_arrows', count: 20 },
    { id: 'vest', count: 1 },
    { id: 'bronze_helm', count: 1 },
    { id: 'bronze_shield', count: 1 },
    { id: 'bronze_platelegs', count: 1 },
    { id: 'bronze_boots', count: 1 },
    { id: 'leather_boots', count: 1 },
    { id: 'traveler_cape', count: 1 },
    { id: 'mana_potion', count: 2 },
    { id: 'bandage', count: 3 },
    { id: 'medkit', count: 1 },
    { id: 'ether', count: 2 },
    { id: 'scrap_metal', count: 4 },
    { id: 'wiring', count: 2 },
    { id: 'ore', count: 1 },
    { id: 'biogel', count: 2 },
    { id: 'bronze_pickaxe', count: 1 },
    { id: 'bronze_hatchet', count: 1 },
    { id: 'wooden_rod', count: 1 },
    { id: 'bronze_secateurs', count: 1 },
    { id: 'coins', count: 50 },
  ];
  const STARTER_LOADOUT = {
    gear: {
      head: 'bronze_helm', cape: 'traveler_cape', neck: null, weapon: 'staff',
      shield: 'bronze_shield', body: 'vest', legs: 'bronze_platelegs', gloves: null,
      boots: 'leather_boots', ring: null, ammo: null,
    },
    ammoCount: 0,
    meds: ['bandage', null],
  };

  // Old industrial-era ids that map cleanly onto a fantasy equivalent. Any
  // firearm/ammo id not listed here is simply dropped by sanitizeStacks, and a
  // rescue kit keeps the player raid-ready.
  const LEGACY_ID_MAP = {
    propellant: 'ether',
    ammo_9mm: 'rune_fire', ammo_45: 'rune_fire', ammo_smg: 'rune_fire', ammo_ar: 'rune_frost',
    ammo_12g: 'rune_storm', ammo_762: 'rune_frost', ammo_50: 'rune_void',
    p9: 'wand', viper: 'orb', ranger: 'staff', breacher: 'tome', longshot: 'longbow',
    bulwark: 'tome_ruin', arclance: 'staff_void', talon: 'wand_glacial', jackal: 'orb_thunder',
    helix: 'staff_tempest', pistol: 'wand', smg: 'wand', ar: 'staff', shotgun: 'orb',
  };

  // Kit granted when a migrated save has no fantasy weapon left (e.g. its only
  // gear was old firearms that no longer exist). Prevents soft-locking.
  const RESCUE_KIT = [
    { id: 'staff', count: 1 },
    { id: 'wand', count: 1 },
    { id: 'sword', count: 1 },
    { id: 'bronze_helm', count: 1 },
    { id: 'bronze_shield', count: 1 },
    { id: 'bronze_platelegs', count: 1 },
    { id: 'bronze_boots', count: 1 },
    { id: 'traveler_cape', count: 1 },
    { id: 'mana_potion', count: 2 },
    { id: 'bandage', count: 2 },
  ];

  function cloneStarter() {
    return STARTER_STASH.map(function (s) { return { id: s.id, count: s.count }; });
  }

  function starterLoadout() {
    const g = emptyGearMap();
    for (const k in STARTER_LOADOUT.gear) g[k] = STARTER_LOADOUT.gear[k];
    return {
      gear: g,
      ammoCount: STARTER_LOADOUT.ammoCount,
      meds: STARTER_LOADOUT.meds.slice(),
      weapon: STARTER_LOADOUT.gear.weapon,
      armor: STARTER_LOADOUT.gear.body,
    };
  }

  function defaults() {
    return {
      version: VERSION,
      stats: { raids: 0, extractions: 0, mia: 0, kia: 0, kills: 0, totalDistanceM: 0, bestTimeLeft: 0, lootExtracted: 0, crafted: 0, salvaged: 0, contracts: 0 },
      settings: { muted: false, volume: 0.7, screenShake: true, sensitivity: 1.0, combatStance: 'balanced' },
      contracts: { day: '', completed: false, ids: [], total: 0 },
      skills: defaultSkills(),
      lore: {},
      storyTitle: null,
      explored: {},
      discoveries: {},
      unlockedWaystones: {},
      unlockedSpawns: {},
      extractedZones: {},
      continentCampaigns: {}, activeContinentCampaign: null,
      unlockedShrines: {},
      quests: {},
      slayer: { task: null, points: 0, completed: 0, streak: 0, unlocks: {} },
      mounts: { unlocked: {}, active: null, hp: {}, spiritTrees: {} },
      onboarding: freshOnboarding(),
      bossLog: {},
      tempered: {},
      bestiary: {},
      collectionLog: { discovered: {}, cats: {} },
      pets: { unlocked: {}, active: null },
      diaries: { progress: {}, claimed: {} },
      market: { tick: 0, lastTickAt: 0, prices: {}, event: null, trades: 0 },
      clues: { active: null, completed: { easy: 0, medium: 0, hard: 0, elite: 0 }, totalCompleted: 0, regional: {} },
      story: { checkpoints: {} },
      enchantments: {},
      blueprints: {},
      followers: { activeId: null, stance: 'follow', roster: {} },
      safePouch: { level: 1, slots: 1, pinned: [] },
      gravestone: null,
      wildernessPiles: [],
      stash: cloneStarter(),
      loadout: starterLoadout(),
    };
  }

  let data = defaults();

  function num(v, fallback) {
    return (typeof v === 'number' && isFinite(v) && v >= 0) ? v : fallback;
  }

  function skillXp(v) {
    const maxXp = (RS.XP_TABLE && RS.XP_TABLE[RS.Skills ? RS.Skills.MAX_LEVEL : 99]) || 13034431;
    const n = num(v, 0);
    return Math.min(n, maxXp);
  }

  function entryXp(entry) {
    if (entry && typeof entry === 'object') return skillXp(entry.xp);
    if (typeof entry === 'number') return skillXp(entry);
    return 0;
  }

  function itemDef(id) {
    if (typeof id !== 'string') return null;
    if (RS.ITEMS && RS.ITEMS[id]) return RS.ITEMS[id];
    if (RS.Sockets && RS.Sockets.ensureItemDef) return RS.Sockets.ensureItemDef(id);
    return null;
  }

  // Keep only valid, positive stacks and merge duplicates. Never trusts the
  // raw save: unknown item ids from older/newer builds are simply dropped.
  const MAX_STASH_STACKS = 500;

  function sanitizeStacks(raw) {
    const out = [];
    const idx = {};
    if (!Array.isArray(raw)) return out;
    // Merge duplicate stacks first, then keep every remaining stack: the
    // stash is never truncated on load, so player gear is never deleted.
    for (let i = 0; i < raw.length; i++) {
      const s = raw[i];
      if (!s || typeof s !== 'object') continue;
      let id = s.id;
      if (typeof id === 'string' && LEGACY_ID_MAP[id]) id = LEGACY_ID_MAP[id];
      const def = itemDef(id);
      if (!def) continue;
      const c = Math.floor(num(s.count, 0));
      if (c <= 0) continue;
      if (idx[id] !== undefined) out[idx[id]].count += c;
      else { idx[id] = out.length; out.push({ id: id, count: c }); }
    }
    return out;
  }

  function stackCount(stash, id) {
    for (let i = 0; i < stash.length; i++) if (stash[i].id === id) return stash[i].count;
    return 0;
  }

  function stackIsBase(stackId, baseId) {
    const def = itemDef(stackId);
    return stackId === baseId || (def && def.base === baseId);
  }

  function stashCountAnyIn(stash, id) {
    let n = 0;
    for (let i = 0; i < stash.length; i++) if (stackIsBase(stash[i].id, id)) n += stash[i].count;
    return n;
  }

  function usableConsumable(def) {
    return !!def && def.cat === 'consumable' &&
      (!!def.heal || !!def.restoreMana || !!def.restorePrayer || !!def.restoreStamina || !!def.teleport);
  }

  function runtimeLevel(id) {
    return RS.Skills && RS.Skills.level ? RS.Skills.level(id) : 1;
  }

  function migrateLevel(out, skill) {
    const tbl = RS.XP_TABLE;
    if (!tbl) return 1;
    const max = RS.Skills ? RS.Skills.MAX_LEVEL : 99;
    let xp = 0;
    if (out.skills && out.skills[skill]) xp = out.skills[skill].xp || 0;
    for (let l = max; l >= 1; l--) if (xp >= tbl[l]) return l;
    return 1;
  }

  function slotOrder() {
    if (RS.Equipment) return RS.Equipment.SLOT_ORDER;
    return ['head', 'cape', 'neck', 'weapon', 'shield', 'body', 'legs', 'gloves', 'boots', 'ring', 'ammo'];
  }

  function ownValue(obj, key) {
    return obj && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
  }

  function selectedGear(lo, slot) {
    const gear = ownValue(lo, 'gear');
    if (gear && Object.prototype.hasOwnProperty.call(gear, slot)) return gear[slot];
    if (slot === 'weapon') return ownValue(lo, 'weapon');
    if (slot === 'body') return ownValue(lo, 'armor');
    return null;
  }

  // Derive a loadout that is actually backed by the stash and satisfies the
  // skill requirements of every piece. Each pick reserves its items so the
  // same stack can't be equipped twice (ammo reserves its stack count).
  function normalizeLoadout(stash, lo, levelFn) {
    const lf = levelFn || runtimeLevel;
    const EQ = RS.Equipment;
    const out = { gear: emptyGearMap(), ammoCount: 0, meds: [null, null], weapon: null, armor: null };
    if (!lo || typeof lo !== 'object') return out;
    const counts = {};
    for (let i = 0; i < stash.length; i++) counts[stash[i].id] = (counts[stash[i].id] || 0) + stash[i].count;
    const used = {};
    function avail(id, need) { return (counts[id] || 0) - (used[id] || 0) >= need; }
    function reserve(id, need) { used[id] = (used[id] || 0) + need; }

    // Explicit empty slots override stale v14 aliases. Only own selections
    // can reserve items, including when callers supply a sparse slot map.
    const meds = ownValue(lo, 'meds');
    const slots = slotOrder();
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const id = selectedGear(lo, slot);
      const def = itemDef(id);
      if (!def) continue;
      if (EQ && EQ.slotOf(def) !== slot) continue;
      if (EQ && !EQ.meetsReq(def, lf)) continue;
      if (slot === 'ammo') {
        let n = Math.floor(num(ownValue(lo, 'ammoCount'), 0));
        if (n <= 0) n = 1;
        const maxStack = def.maxStack || 99;
        const have = (counts[id] || 0) - (used[id] || 0);
        if (have <= 0) continue;
        n = Math.min(n, maxStack, have);
        out.gear[slot] = id;
        out.ammoCount = n;
        reserve(id, n);
      } else {
        if (!avail(id, 1)) continue;
        out.gear[slot] = id;
        reserve(id, 1);
      }
    }
    if (Array.isArray(meds)) {
      for (let i = 0; i < 2; i++) {
        const id = ownValue(meds, i);
        const def = itemDef(id);
        if (usableConsumable(def) && avail(id, 1)) {
          out.meds[i] = id;
          reserve(id, 1);
        }
      }
    }
    out.weapon = out.gear.weapon;
    out.armor = out.gear.body;
    return out;
  }

  function bestWeaponId(stash, levelFn, used) {
    const lf = levelFn || runtimeLevel;
    const EQ = RS.Equipment;
    const order = RS.RARITY_ORDER || [];
    let bestId = null;
    let bestScore = -Infinity;
    for (let i = 0; i < stash.length; i++) {
      const s = stash[i];
      if (!s || s.count <= 0) continue;
      if (used && (used[s.id] || 0) >= s.count) continue;
      const def = itemDef(s.id);
      if (!def || def.cat !== 'weapon') continue;
      if (EQ && !EQ.meetsReq(def, lf)) continue;
      const rank = Math.max(0, order.indexOf(def.rarity));
      const score = rank * 1000000 + (def.value || 0);
      if (score > bestScore) { bestScore = score; bestId = def.id; }
    }
    return bestId;
  }

  // Fill empty loadout slots with the best compatible gear from the stash
  // (weapon first, then head/shield/body/legs/boots/cape/neck/gloves/ring and
  // finally healing supplies). Ammo is never auto-filled.
  function fillLoadoutDefaults(stash, lo, levelFn) {
    const lf = levelFn || runtimeLevel;
    const EQ = RS.Equipment;
    const order = RS.RARITY_ORDER || [];
    if (!lo.gear) lo.gear = emptyGearMap();
    if (typeof lo.ammoCount !== 'number' || !isFinite(lo.ammoCount)) lo.ammoCount = 0;
    if (!lo.meds) lo.meds = [null, null];
    const counts = {};
    for (let i = 0; i < stash.length; i++) counts[stash[i].id] = (counts[stash[i].id] || 0) + stash[i].count;
    const used = {};
    for (const slot in lo.gear) {
      const id = lo.gear[slot];
      if (!id) continue;
      const need = slot === 'ammo' ? Math.max(1, Math.floor(lo.ammoCount || 0)) : 1;
      used[id] = (used[id] || 0) + need;
    }
    for (let i = 0; i < 2; i++) if (lo.meds[i]) used[lo.meds[i]] = (used[lo.meds[i]] || 0) + 1;
    function free(id) { return (counts[id] || 0) - (used[id] || 0) >= 1; }

    function pickBest(slot) {
      let bestId = null, bestScore = -Infinity;
      for (let i = 0; i < stash.length; i++) {
        const s = stash[i];
        if (!s || s.count <= 0 || !free(s.id)) continue;
        const def = itemDef(s.id);
        if (!def) continue;
        if (EQ && EQ.slotOf(def) !== slot) continue;
        if (EQ && !EQ.meetsReq(def, lf)) continue;
        const rank = Math.max(0, order.indexOf(def.rarity));
        const score = rank * 1000000 + (def.value || 0);
        if (score > bestScore) { bestScore = score; bestId = def.id; }
      }
      return bestId;
    }

    if (!lo.gear.weapon) {
      const best = bestWeaponId(stash, lf, used);
      if (best) { lo.gear.weapon = best; used[best] = (used[best] || 0) + 1; }
    }
    const fillSlots = ['head', 'shield', 'body', 'legs', 'boots', 'cape', 'neck', 'gloves', 'ring'];
    for (let i = 0; i < fillSlots.length; i++) {
      const slot = fillSlots[i];
      if (lo.gear[slot]) continue;
      const best = pickBest(slot);
      if (best) { lo.gear[slot] = best; used[best] = (used[best] || 0) + 1; }
    }
    if (!lo.meds[0] || !lo.meds[1]) {
      for (let i = 0; i < 2; i++) {
        if (lo.meds[i]) continue;
        // Prefer healing supplies, then mana supplies, then anything consumable.
        let pick = null;
        for (let pass = 0; pass < 2 && !pick; pass++) {
          for (let k = 0; k < stash.length; k++) {
            const def = itemDef(stash[k].id);
            if (!usableConsumable(def)) continue;
            if (pass === 0 && !def.heal) continue;
            if (free(stash[k].id)) { pick = stash[k].id; break; }
          }
        }
        if (pick) { lo.meds[i] = pick; used[pick] = (used[pick] || 0) + 1; }
      }
    }
    lo.weapon = lo.gear.weapon;
    lo.armor = lo.gear.body;
    return lo;
  }

  // Tolerant migration: accept any object, keep only fields we understand.
  function migrate(raw) {
    const out = defaults();
    if (!raw || typeof raw !== 'object') return out;
    const campaigns = ['aurora-raid','ash-raid','obs-raid','abyss-raid'];
    if (raw.continentCampaigns && typeof raw.continentCampaigns === 'object') {
      for (const id of campaigns) {
        const stage=raw.continentCampaigns[id]?.stage;
        if(Number.isInteger(stage)&&stage>=0&&stage<=4)out.continentCampaigns[id]={stage};
      }
    }
    if(campaigns.includes(raw.activeContinentCampaign)&&out.continentCampaigns[raw.activeContinentCampaign]&&out.continentCampaigns[raw.activeContinentCampaign].stage<4)out.activeContinentCampaign=raw.activeContinentCampaign;
    const st = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
    out.stats.raids = Math.floor(num(st.raids, 0));
    out.stats.extractions = Math.floor(num(st.extractions, 0));
    out.stats.mia = Math.floor(num(st.mia, 0));
    out.stats.kia = Math.floor(num(st.kia, 0));
    out.stats.kills = Math.floor(num(st.kills, 0));
    out.stats.totalDistanceM = num(st.totalDistanceM, 0);
    out.stats.bestTimeLeft = num(st.bestTimeLeft, 0);
    out.stats.lootExtracted = num(st.lootExtracted, 0);
    out.stats.crafted = Math.floor(num(st.crafted, 0));
    out.stats.salvaged = Math.floor(num(st.salvaged, 0));
    out.stats.contracts = Math.floor(num(st.contracts, 0));
    const se = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    // v5 stored a single `sound` boolean; treat sound:false as muted and keep
    // the familiar field name readable for older clients while adding volume.
    out.settings.muted = se.muted === true || se.sound === false;
    let vol = se.volume;
    if (typeof vol !== 'number' || !isFinite(vol)) vol = 0.7;
    out.settings.volume = U.clamp(vol, 0, 1);
    out.settings.screenShake = se.screenShake !== false;
    let sens = se.sensitivity;
    if (typeof sens !== 'number' || !isFinite(sens)) sens = 1.0;
    out.settings.sensitivity = U.clamp(sens, 0.4, 2.0);
    const stance = se.combatStance;
    out.settings.combatStance = (stance === 'attack' || stance === 'defence' || stance === 'balanced') ? stance : 'balanced';
    // Loot Visibility settings (js/lootvis.js) survive reloads.
    const lv = se.lootVis;
    if (lv && typeof lv === 'object' && !Array.isArray(lv)) {
      const lvOut = {};
      if (typeof lv.minRarity === 'string' && lv.minRarity.length > 0 && lv.minRarity.length < 32) lvOut.minRarity = lv.minRarity;
      if (typeof lv.minValue === 'number' && isFinite(lv.minValue) && lv.minValue >= 0) lvOut.minValue = lv.minValue;
      const lvFlags = ['lootBeams', 'groundLabels', 'showValues', 'mapLoot', 'mapThreats', 'mapBosses', 'mapRaiders', 'mapExtraction', 'mapGravestone', 'mapPings'];
      for (let i = 0; i < lvFlags.length; i++) {
        if (typeof lv[lvFlags[i]] === 'boolean') lvOut[lvFlags[i]] = lv[lvFlags[i]];
      }
      out.settings.lootVis = lvOut;
    }
    // Daily contract progress; a missing/mismatched day resets the completion
    // flag so a new contract is offered each day.
    const cs = raw.contracts && typeof raw.contracts === 'object' ? raw.contracts : {};
    out.contracts.day = typeof cs.day === 'string' ? cs.day : '';
    out.contracts.completed = cs.completed === true;
    out.contracts.total = Math.floor(num(cs.total, 0));
    // Per-contract claims for the current day (v13). Old saves only had the
    // single `completed` flag for the lead daily contract; leave `ids` empty
    // so RS.Contracts treats that flag as the lead contract's claim.
    out.contracts.ids = [];
    if (Array.isArray(cs.ids)) {
      for (let i = 0; i < cs.ids.length && out.contracts.ids.length < 8; i++) {
        const id = cs.ids[i];
        if (typeof id === 'string' && id.length > 0 && id.length <= 48 && out.contracts.ids.indexOf(id) === -1) {
          out.contracts.ids.push(id);
        }
      }
    }

    // Skills: read current ids, then fold legacy combat/melee/crafting/endurance
    // XP forward so progress earned before the OSRS skill rework is never lost.
    const sk = raw.skills && typeof raw.skills === 'object' ? raw.skills : null;
    if (sk) {
      for (let i = 0; i < SKILL_IDS.length; i++) {
        const id = SKILL_IDS[i];
        const entry = sk[id];
        if (entry !== undefined) out.skills[id].xp = entryXp(entry);
      }
      const legacyCombat = entryXp(sk.combat);
      if (legacyCombat > 0) {
        const targets = ['attack', 'strength', 'defence', 'magic', 'ranged'];
        for (let i = 0; i < targets.length; i++) {
          if (out.skills[targets[i]].xp === 0) out.skills[targets[i]].xp = skillXp(legacyCombat);
        }
      }
      const legacyMelee = entryXp(sk.melee);
      if (legacyMelee > 0) {
        const targets = ['attack', 'strength', 'defence'];
        for (let i = 0; i < targets.length; i++) {
          if (out.skills[targets[i]].xp === 0) out.skills[targets[i]].xp = skillXp(legacyMelee);
        }
      }
      const legacyCraft = entryXp(sk.crafting);
      if (legacyCraft > 0) {
        if (out.skills.crafting.xp === 0) out.skills.crafting.xp = skillXp(legacyCraft);
        if (out.skills.smithing.xp === 0) out.skills.smithing.xp = skillXp(legacyCraft);
        if (out.skills.runecrafting.xp === 0) out.skills.runecrafting.xp = skillXp(legacyCraft);
      }
      const legacyEndurance = entryXp(sk.endurance);
      if (legacyEndurance > 0) {
        if (out.skills.agility.xp === 0) out.skills.agility.xp = skillXp(legacyEndurance);
        if (out.skills.hitpoints.xp === 0) out.skills.hitpoints.xp = skillXp(legacyEndurance);
      }
    }

    // Stash: v3+ carries one. Older saves (v1/v2) have none — they keep the
    // starter stash so returning players can try the new economy right away.
    const hadStash = Array.isArray(raw.stash);
    if (hadStash) out.stash = sanitizeStacks(raw.stash);

    // Mid-raid reload recovery: prepareDeploy() removed the deployed gear,
    // ammo and meds from the stash and left a pendingRaid snapshot. If the
    // app closed or refreshed before the raid finished, give those stacks
    // back to the stash. pendingRaid is not copied to `out`, so it is
    // cleared here; finishRaid()/clearPendingRaid() clears it normally.
    const pr = raw.pendingRaid && typeof raw.pendingRaid === 'object' ? raw.pendingRaid : null;
    if (pr) {
      const back = sanitizeStacks(pr.stacks);
      for (let i = 0; i < back.length; i++) {
        let found = false;
        for (let j = 0; j < out.stash.length; j++) {
          if (out.stash[j].id === back[i].id) { out.stash[j].count += back[i].count; found = true; break; }
        }
        if (!found) out.stash.push({ id: back[i].id, count: back[i].count });
      }
    }

    // Migrated saves that lost every weapon (old firearms no longer exist)
    // receive a rescue kit so the player can raid immediately.
    if (hadStash) {
      let hasWeapon = false;
      for (let i = 0; i < out.stash.length; i++) {
        const def = itemDef(out.stash[i].id);
        if (def && def.cat === 'weapon' && out.stash[i].count > 0) { hasWeapon = true; break; }
      }
      if (!hasWeapon) {
        for (let i = 0; i < RESCUE_KIT.length; i++) {
          const k = RESCUE_KIT[i];
          let found = false;
          for (let j = 0; j < out.stash.length; j++) {
            if (out.stash[j].id === k.id) { out.stash[j].count += k.count; found = true; break; }
          }
          if (!found) out.stash.push({ id: k.id, count: k.count });
        }
      }
    }

    // Grant starter Tier-1 gathering tools to migrated saves that don't own any yet
    // so returning players have an immediate OSRS toolbelt without losing stash items.
    if (hadStash) {
      const starterTools = [
        { kind: 'pickaxe', id: 'bronze_pickaxe' },
        { kind: 'axe', id: 'bronze_hatchet' },
        { kind: 'rod', id: 'wooden_rod' },
        { kind: 'secateurs', id: 'bronze_secateurs' },
      ];
      for (let t = 0; t < starterTools.length; t++) {
        const stTool = starterTools[t];
        let hasKind = false;
        for (let i = 0; i < out.stash.length; i++) {
          const d = itemDef(out.stash[i].id);
          if (d && d.cat === 'tool' && d.toolKind === stTool.kind && out.stash[i].count > 0) {
            hasKind = true;
            break;
          }
        }
        if (!hasKind && itemDef(stTool.id)) {
          out.stash.push({ id: stTool.id, count: 1 });
        }
      }
    }

    const migLevel = function (skill) { return migrateLevel(out, skill); };
    const lo = raw.loadout && typeof raw.loadout === 'object' ? raw.loadout : null;
    // A saved loadout is a selection, including its empty slots.
    if (lo) out.loadout = normalizeLoadout(out.stash, lo, migLevel);
    else if (hadStash) out.loadout = fillLoadoutDefaults(out.stash, { gear: emptyGearMap(), ammoCount: 0, meds: [null, null] }, migLevel);
    // else: keep starter defaults (valid against starter stash)

    // Lore journals already read (id -> true). Unknown junk is dropped and the
    // map stays empty for older saves so first reads still award XP. Title and
    // trail flags are the strict exception: they require a raw own-key true,
    // so junk values ("false", 1, {}, []) can never normalize into earned
    // lore. All other lore keys keep the classic truthy normalization.
    const lr = raw.lore && typeof raw.lore === 'object' && !Array.isArray(raw.lore) ? raw.lore : null;
    if (lr) {
      const keys = Object.keys(lr);
      for (let i = 0; i < keys.length; i++) {
        const strict = keys[i] === LEDGER || Object.prototype.hasOwnProperty.call(STORY_TITLE_LORE_FLAGS, keys[i]);
        const val = strict ? lr[keys[i]] === true : !!lr[keys[i]];
        if (typeof keys[i] === 'string' && keys[i].length > 0 && keys[i].length < 64 && val) out.lore[keys[i]] = true;
      }
    }

    // Active cosmetic Chronicle distinction: keep only a canonical title id
    // that the current lore flags still prove. Forged, unknown or unearned
    // values are cleared so older or tampered saves stay valid (no error).
    const stt = raw.storyTitle;
    if (typeof stt === 'string' && Object.prototype.hasOwnProperty.call(STORY_TITLES, stt)) {
      const stNotes = STORY_TITLES[stt].lore;
      let stEarned = true;
      for (let i = 0; i < stNotes.length; i++) if (!out.lore[stNotes[i]]) { stEarned = false; break; }
      if (stEarned) out.storyTitle = stt;
    }

    const usp = raw.unlockedSpawns && typeof raw.unlockedSpawns === 'object' && !Array.isArray(raw.unlockedSpawns) ? raw.unlockedSpawns : null;
    if (usp) {
      const ukeys = Object.keys(usp);
      for (let i = 0; i < ukeys.length; i++) {
        if (typeof ukeys[i] === 'string' && ukeys[i].length > 0 && ukeys[i].length < 48 && usp[ukeys[i]]) out.unlockedSpawns[ukeys[i]] = true;
      }
    }
    const ez = raw.extractedZones && typeof raw.extractedZones === 'object' && !Array.isArray(raw.extractedZones) ? raw.extractedZones : null;
    if (ez) {
      const ekeys = Object.keys(ez);
      for (let i = 0; i < ekeys.length; i++) {
        if (typeof ekeys[i] === 'string' && ekeys[i].length > 0 && ekeys[i].length < 64 && ez[ekeys[i]]) out.extractedZones[ekeys[i]] = true;
      }
    }
    const ush = raw.unlockedShrines && typeof raw.unlockedShrines === 'object' && !Array.isArray(raw.unlockedShrines) ? raw.unlockedShrines : null;
    if (ush) {
      const skeys = Object.keys(ush);
      for (let i = 0; i < skeys.length; i++) {
        if (typeof skeys[i] === 'string' && skeys[i].length > 0 && skeys[i].length < 48 && ush[skeys[i]]) out.unlockedShrines[skeys[i]] = true;
      }
    }
    const rm = raw.mounts && typeof raw.mounts === 'object' && !Array.isArray(raw.mounts) ? raw.mounts : null;
    if (rm) {
      if (rm.unlocked && typeof rm.unlocked === 'object') {
        const uk = Object.keys(rm.unlocked);
        for (let i = 0; i < uk.length; i++) {
          if (typeof uk[i] === 'string' && uk[i].length > 0 && uk[i].length < 40 && rm.unlocked[uk[i]]) out.mounts.unlocked[uk[i]] = true;
        }
      }
      if (typeof rm.active === 'string' && rm.active.length > 0 && rm.active.length < 40 && out.mounts.unlocked[rm.active]) {
        out.mounts.active = rm.active;
      }
      if (rm.hp && typeof rm.hp === 'object') {
        const hk = Object.keys(rm.hp);
        for (let i = 0; i < hk.length; i++) {
          if (typeof hk[i] === 'string' && hk[i].length > 0 && hk[i].length < 40 && typeof rm.hp[hk[i]] === 'number' && isFinite(rm.hp[hk[i]])) {
            out.mounts.hp[hk[i]] = U.clamp(Math.round(rm.hp[hk[i]]), 0, 100);
          }
        }
      }
      if (rm.spiritTrees && typeof rm.spiritTrees === 'object') {
        const tk = Object.keys(rm.spiritTrees);
        for (let i = 0; i < tk.length; i++) {
          if (typeof tk[i] === 'string' && tk[i].length > 0 && tk[i].length < 48 && rm.spiritTrees[tk[i]]) out.mounts.spiritTrees[tk[i]] = true;
        }
      }
    }

    // Explored map (fog of war) remembered across raids, keyed by region id.
    // Each value is a packed bitmask string; junk / oversized entries are
    // dropped so bad or old saves never break.
    const ex = raw.explored && typeof raw.explored === 'object' && !Array.isArray(raw.explored) ? raw.explored : null;
    if (ex) {
      const keys = Object.keys(ex);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const v = ex[k];
        if (typeof k !== 'string' || !k || k.length >= 64) continue;
        if (typeof v !== 'string' || v.length > 4096 || !/^[A-Za-z0-9+/=]*$/.test(v)) continue;
        out.explored[k] = v;
      }
    }

    // First-discovery record (place id -> true). Each place pays its Agility
    // XP reward once; junk entries and oversized keys are dropped so old or
    // corrupted saves never break and simply re-award on the next visit.
    const dv = raw.discoveries && typeof raw.discoveries === 'object' && !Array.isArray(raw.discoveries) ? raw.discoveries : null;
    if (dv) {
      const keys = Object.keys(dv);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (typeof k !== 'string' || !k || k.length >= 80) continue;
        if (dv[k]) out.discoveries[k] = true;
      }
    }

    // Unlocked Waystone drop points (id -> true). Missing on older saves;
    // safely initialized and backfilled from any already-discovered places.
    const ws = raw.unlockedWaystones && typeof raw.unlockedWaystones === 'object' && !Array.isArray(raw.unlockedWaystones) ? raw.unlockedWaystones : null;
    if (ws) {
      const wkeys = Object.keys(ws);
      for (let i = 0; i < wkeys.length; i++) {
        const wk = wkeys[i];
        if (typeof wk !== 'string' || !wk || wk.length >= 60) continue;
        if (ws[wk]) out.unlockedWaystones[wk] = true;
      }
    }

    // Quest progress (questId -> { status, steps, startedAt, completedAt }).
    // Missing on older saves; safely initialized empty without touching stash.
    const qs = raw.quests && typeof raw.quests === 'object' && !Array.isArray(raw.quests) ? raw.quests : null;
    if (qs) {
      const qkeys = Object.keys(qs);
      for (let i = 0; i < qkeys.length && i < 64; i++) {
        const qk = qkeys[i];
        const qv = qs[qk];
        if (typeof qk !== 'string' || !qk || qk.length >= 64 || !qv || typeof qv !== 'object') continue;
        const stStr = (qv.status === 'in_progress' || qv.status === 'complete') ? qv.status : 'not_started';
        const steps = {};
        if (qv.steps && typeof qv.steps === 'object') {
          const sks = Object.keys(qv.steps);
          for (let j = 0; j < sks.length && j < 16; j++) {
            const sn = num(qv.steps[sks[j]], 0);
            steps[sks[j]] = Math.floor(sn);
          }
        }
        out.quests[qk] = { status: stStr, steps: steps };
      }
    }

    // Slayer Master state (active task, Slayer points, completed count, streak, permanent unlocks).
    const sl = raw.slayer && typeof raw.slayer === 'object' && !Array.isArray(raw.slayer) ? raw.slayer : null;
    if (sl) {
      out.slayer.points = Math.floor(num(sl.points, 0));
      out.slayer.completed = Math.floor(num(sl.completed, 0));
      out.slayer.streak = Math.floor(num(sl.streak, 0));
      if (sl.unlocks && typeof sl.unlocks === 'object') {
        const uks = Object.keys(sl.unlocks);
        for (let i = 0; i < uks.length && i < 32; i++) {
          if (sl.unlocks[uks[i]]) out.slayer.unlocks[uks[i]] = true;
        }
      }
      if (sl.task && typeof sl.task === 'object' && typeof sl.task.id === 'string' && sl.task.id.length < 64) {
        const goal = Math.max(1, Math.floor(num(sl.task.goal, 10)));
        const prog = Math.min(goal, Math.floor(num(sl.task.progress, 0)));
        out.slayer.task = {
          id: sl.task.id,
          kind: typeof sl.task.kind === 'string' ? sl.task.kind : 'skeleton',
          title: typeof sl.task.title === 'string' ? sl.task.title.slice(0, 96) : 'Slayer Task',
          area: typeof sl.task.area === 'string' ? sl.task.area.slice(0, 64) : '',
          goal: goal,
          progress: prog,
          xpPerKill: Math.max(1, Math.floor(num(sl.task.xpPerKill, 20))),
          bonusXp: Math.max(0, Math.floor(num(sl.task.bonusXp, 200))),
          points: Math.max(1, Math.floor(num(sl.task.points, 10))),
          coins: Math.max(0, Math.floor(num(sl.task.coins, 120))),
        };
      }
    }

    // First-time onboarding progress (v14). Saved so the guided first raid
    // never repeats a step the raider has already done, and never appears
    // again once the tutorial is finished. Legacy saves with prior
    // extractions are treated as completed so veterans aren't interrupted.
    const onb = raw.onboarding && typeof raw.onboarding === 'object' ? raw.onboarding : null;
    if (onb) {
      if (onb.completed === true) out.onboarding.completed = true;
      const st = onb.steps && typeof onb.steps === 'object' ? onb.steps : null;
      if (st) {
        for (let i = 0; i < ONBOARDING_STEPS.length; i++) {
          const k = ONBOARDING_STEPS[i];
          if (st[k] === true) out.onboarding.steps[k] = true;
        }
      }
    }
    if (out.stats.extractions > 0) {
      out.onboarding.completed = true;
      for (let i = 0; i < ONBOARDING_STEPS.length; i++) out.onboarding.steps[ONBOARDING_STEPS[i]] = true;
    } else if (out.stats.raids > 0) {
      // Returning raiders who haven't extracted yet keep only the steps they
      // haven't demonstrated; fresh saves start the full guided raid.
      out.onboarding.steps.move = true;
      if (out.stats.kills > 0) out.onboarding.steps.attack = true;
      if (out.stats.lootExtracted > 0 || out.stats.crafted > 0) out.onboarding.steps.loot = true;
    }

    // Gear enchantments (+1..+10 per item id) & learned crafting blueprints (backwards-compatible).
    const ench = raw.enchantments && typeof raw.enchantments === 'object' && !Array.isArray(raw.enchantments) ? raw.enchantments : null;
    if (ench) {
      const eKeys = Object.keys(ench);
      for (let i = 0; i < eKeys.length; i++) {
        const ek = eKeys[i];
        const lv = Math.floor(Number(ench[ek]) || 0);
        if (typeof ek === 'string' && ek && ek.length < 80 && lv >= 1 && lv <= 10) {
          out.enchantments[ek] = lv;
        }
      }
    }
    const bps = raw.blueprints && typeof raw.blueprints === 'object' && !Array.isArray(raw.blueprints) ? raw.blueprints : null;
    if (bps) {
      const bpKeys = Object.keys(bps);
      for (let i = 0; i < bpKeys.length; i++) {
        const bk = bpKeys[i];
        if (typeof bk === 'string' && bk && bk.length < 80 && bps[bk]) {
          out.blueprints[bk] = true;
        }
      }
    }

    // Per-boss kill counts and unique drop log (backwards-compatible).
    const bl = raw.bossLog && typeof raw.bossLog === 'object' && !Array.isArray(raw.bossLog) ? raw.bossLog : null;
    if (bl) {
      const bKeys = Object.keys(bl);
      for (let i = 0; i < bKeys.length; i++) {
        const bk = bKeys[i];
        const entry = bl[bk];
        if (typeof bk !== 'string' || !bk || bk.length >= 64 || !entry || typeof entry !== 'object') continue;
        const kills = Math.max(0, Math.floor(Number(entry.kills) || 0));
        const drops = {};
        if (entry.drops && typeof entry.drops === 'object' && !Array.isArray(entry.drops)) {
          const dKeys = Object.keys(entry.drops);
          for (let j = 0; j < dKeys.length; j++) {
            const dk = dKeys[j];
            const cnt = Math.max(0, Math.floor(Number(entry.drops[dk]) || 0));
            if (typeof dk === 'string' && dk && dk.length < 64 && cnt > 0) drops[dk] = cnt;
          }
        }
        out.bossLog[bk] = {
          kills: kills,
          firstKillAt: typeof entry.firstKillAt === 'number' && isFinite(entry.firstKillAt) ? entry.firstKillAt : null,
          lastKillAt: typeof entry.lastKillAt === 'number' && isFinite(entry.lastKillAt) ? entry.lastKillAt : null,
          drops: drops,
        };
      }
    }

    const tmp = raw.tempered && typeof raw.tempered === 'object' ? raw.tempered : null;
    if (tmp) {
      for (const k in tmp) {
        if (!Object.prototype.hasOwnProperty.call(tmp, k)) continue;
        let tid = k;
        if (LEGACY_ID_MAP[tid]) tid = LEGACY_ID_MAP[tid];
        const lv = Math.floor(num(tmp[k], 0));
        if (lv >= 1 && lv <= 3 && itemDef(tid)) out.tempered[tid] = lv;
      }
    }

    // Per-monster bestiary kill counts (backwards-compatible; seeds from bossLog).
    const bst = raw.bestiary && typeof raw.bestiary === 'object' && !Array.isArray(raw.bestiary) ? raw.bestiary : null;
    if (bst) {
      const mKeys = Object.keys(bst);
      for (let i = 0; i < mKeys.length; i++) {
        const mk = mKeys[i];
        const entry = bst[mk];
        if (typeof mk !== 'string' || !mk || mk.length >= 64 || !entry || typeof entry !== 'object') continue;
        const kills = Math.max(0, Math.floor(Number(entry.kills) || 0));
        out.bestiary[mk] = {
          kills: kills,
          firstKillAt: typeof entry.firstKillAt === 'number' && isFinite(entry.firstKillAt) ? entry.firstKillAt : null,
          lastKillAt: typeof entry.lastKillAt === 'number' && isFinite(entry.lastKillAt) ? entry.lastKillAt : null,
        };
      }
    }

    // Collection Log (backwards-compatible + backfill from stash & bossLog).
    const cl = raw.collectionLog && typeof raw.collectionLog === 'object' ? raw.collectionLog : null;
    if (cl) {
      if (cl.discovered && typeof cl.discovered === 'object') {
        const dks = Object.keys(cl.discovered);
        for (let i = 0; i < dks.length; i++) {
          const k = dks[i];
          const n = Math.max(0, Math.floor(Number(cl.discovered[k]) || 0));
          if (typeof k === 'string' && k && k.length < 64 && n > 0) out.collectionLog.discovered[k] = n;
        }
      }
      if (cl.cats && typeof cl.cats === 'object') {
        const cks = Object.keys(cl.cats);
        for (let i = 0; i < cks.length; i++) {
          const ck = cks[i];
          const sub = cl.cats[ck];
          if (typeof ck !== 'string' || !ck || !sub || typeof sub !== 'object') continue;
          out.collectionLog.cats[ck] = {};
          const sks = Object.keys(sub);
          for (let j = 0; j < sks.length; j++) {
            const sk = sks[j];
            const n = Math.max(0, Math.floor(Number(sub[sk]) || 0));
            if (typeof sk === 'string' && sk && n > 0) out.collectionLog.cats[ck][sk] = n;
          }
        }
      }
    }
    // Backfill discovered items from existing stash & bossLog so returning players keep credit.
    for (let i = 0; i < out.stash.length; i++) {
      const base = String(out.stash[i].id || '').split('~')[0];
      if (base && base !== 'coins' && !out.collectionLog.discovered[base]) {
        out.collectionLog.discovered[base] = out.stash[i].count || 1;
      }
    }
    const blKeys = Object.keys(out.bossLog);
    for (let i = 0; i < blKeys.length; i++) {
      const bk = blKeys[i];
      const be = out.bossLog[bk];
      if (!be || !be.kills) continue;
      if (!out.bestiary[bk] || out.bestiary[bk].kills < be.kills) {
        out.bestiary[bk] = {
          kills: be.kills,
          firstKillAt: be.firstKillAt || null,
          lastKillAt: be.lastKillAt || null,
        };
      }
      const dr = (out.bossLog[bk] && out.bossLog[bk].drops) || {};
      const dk = Object.keys(dr);
      for (let j = 0; j < dk.length; j++) {
        const base = String(dk[j]).split('~')[0];
        if (!base) continue;
        if (!out.collectionLog.discovered[base]) out.collectionLog.discovered[base] = dr[dk[j]];
        const catKey = 'boss_' + bk;
        if (!out.collectionLog.cats[catKey]) out.collectionLog.cats[catKey] = {};
        if (!out.collectionLog.cats[catKey][base]) out.collectionLog.cats[catKey][base] = dr[dk[j]];
      }
    }

    // Boss Pets (backwards-compatible).
    const pt = raw.pets && typeof raw.pets === 'object' ? raw.pets : null;
    if (pt) {
      if (pt.unlocked && typeof pt.unlocked === 'object') {
        const pks = Object.keys(pt.unlocked);
        for (let i = 0; i < pks.length; i++) {
          const pk = pks[i];
          const pv = pt.unlocked[pk];
          if (typeof pk === 'string' && pk && pk.length < 64 && pv) {
            out.pets.unlocked[pk] = typeof pv === 'object'
              ? { unlockedAt: Number(pv.unlockedAt) || Date.now(), kcAtDrop: Math.max(0, Math.floor(Number(pv.kcAtDrop) || 0)) }
              : { unlockedAt: Date.now(), kcAtDrop: 1 };
          }
        }
      }
      if (typeof pt.active === 'string' && out.pets.unlocked[pt.active]) {
        out.pets.active = pt.active;
      }
    }

    // Achievement Diaries (backwards-compatible).
    const dr = raw.diaries && typeof raw.diaries === 'object' ? raw.diaries : null;
    if (dr) {
      if (dr.progress && typeof dr.progress === 'object') {
        const pks = Object.keys(dr.progress);
        for (let i = 0; i < pks.length; i++) {
          const pk = pks[i];
          const v = Number(dr.progress[pk]);
          if (typeof pk === 'string' && pk && pk.length < 80 && isFinite(v) && v >= 0) out.diaries.progress[pk] = v;
        }
      }
      if (dr.claimed && typeof dr.claimed === 'object') {
        const cks = Object.keys(dr.claimed);
        for (let i = 0; i < cks.length; i++) {
          const ck = cks[i];
          if (typeof ck === 'string' && ck && dr.claimed[ck]) out.diaries.claimed[ck] = true;
        }
      }
    }

    // Grand Exchange Market (backwards-compatible).
    const mk = raw.market && typeof raw.market === 'object' ? raw.market : null;
    if (mk) {
      out.market.tick = Math.max(0, Math.floor(Number(mk.tick) || 0));
      out.market.lastTickAt = Math.max(0, Number(mk.lastTickAt) || 0);
      out.market.trades = Math.max(0, Math.floor(Number(mk.trades) || 0));
      if (mk.event && typeof mk.event === 'object') out.market.event = mk.event;
      if (mk.prices && typeof mk.prices === 'object') {
        const mks = Object.keys(mk.prices);
        for (let i = 0; i < mks.length; i++) {
          const k = mks[i];
          const p = mk.prices[k];
          if (typeof k === 'string' && p && typeof p === 'object' && isFinite(Number(p.mul))) {
            out.market.prices[k] = {
              mul: Math.max(0.55, Math.min(1.65, Number(p.mul))),
              prev: isFinite(Number(p.prev)) ? Number(p.prev) : Number(p.mul),
              history: Array.isArray(p.history) ? p.history.slice(-8).map(Number).filter(isFinite) : [Number(p.mul)],
            };
          }
        }
      }
    }

    // Clue Scroll Treasure Trails (backwards-compatible).
    const clu = raw.clues && typeof raw.clues === 'object' ? raw.clues : null;
    if (clu) {
      if (clu.active && typeof clu.active === 'object' && typeof clu.active.tier === 'string') {
        out.clues.active = clu.active;
      }
      if (clu.completed && typeof clu.completed === 'object') {
        out.clues.completed = {
          easy: Math.max(0, Math.floor(Number(clu.completed.easy) || 0)),
          medium: Math.max(0, Math.floor(Number(clu.completed.medium) || 0)),
          hard: Math.max(0, Math.floor(Number(clu.completed.hard) || 0)),
          elite: Math.max(0, Math.floor(Number(clu.completed.elite) || 0)),
        };
      }
      out.clues.totalCompleted = Math.max(
        Math.floor(Number(clu.totalCompleted) || 0),
        out.clues.completed.easy + out.clues.completed.medium + out.clues.completed.hard + out.clues.completed.elite
      );
      // 34adv regional vault state: whitelisted regions only, strict booleans
      // only. Legacy saves (no regional block) simply start with fresh flags;
      // unknown or non-boolean keys are dropped, never copied.
      const regSrc = clu.regional && typeof clu.regional === 'object' && !Array.isArray(clu.regional) ? clu.regional : null;
      if (regSrc) {
        const reg = {};
        for (let ri = 0; ri < REGIONAL_VAULT_REGIONS.length; ri++) {
          const rid = REGIONAL_VAULT_REGIONS[ri];
          const src = Object.prototype.hasOwnProperty.call(regSrc, rid) ? regSrc[rid] : null;
          reg[rid] = {
            started: !!(src && typeof src === 'object' && src.started === true),
            unlocked: !!(src && typeof src === 'object' && src.unlocked === true),
            looted: !!(src && typeof src === 'object' && src.looted === true),
          };
        }
        out.clues.regional = reg;
      }
    }

    // 34storm — earned story checkpoints persist per region, but only
    // authored IDs survive a round trip: strict per-region whitelist,
    // duplicates collapsed, and a malformed (non-array) container refuses
    // its whole list instead of coercing keys out of it.
    const storySrc = raw.story && typeof raw.story === 'object' && !Array.isArray(raw.story) &&
      raw.story.checkpoints && typeof raw.story.checkpoints === 'object' && !Array.isArray(raw.story.checkpoints)
      ? raw.story.checkpoints : null;
    if (storySrc) {
      for (let sri = 0; sri < STORY_REGIONS.length; sri++) {
        const rid = STORY_REGIONS[sri];
        const list = Object.prototype.hasOwnProperty.call(storySrc, rid) ? storySrc[rid] : null;
        if (!Array.isArray(list)) continue;
        const allow = STORY_CHECKPOINT_IDS[rid] || [];
        const kept = [];
        for (let li = 0; li < list.length; li++) {
          const id = list[li];
          if (typeof id === 'string' && allow.indexOf(id) >= 0 && kept.indexOf(id) < 0) kept.push(id);
        }
        if (kept.length) out.story.checkpoints[rid] = kept;
      }
    }

    // Rebuild the two milestones from native proof, including for saves
    // predating story or saved with an empty checkpoint list. A journal
    // read alone may have been blocked from starting by an active clue.
    const vault = out.clues.regional.verdant;
    if (out.lore[LEDGER] === true && vault && vault.started === true) {
      out.story.checkpoints.verdant = vault.unlocked === true ? [LEDGER, VAULT_UNLOCK] : [LEDGER];
    }

    // Combat followers & pets (18-pets-followers, backwards-compatible).
    const fl = raw.followers && typeof raw.followers === 'object' && !Array.isArray(raw.followers) ? raw.followers : null;
    if (fl) {
      const fOut = { activeId: null, stance: 'follow', roster: {} };
      if (fl.stance === 'follow' || fl.stance === 'attack' || fl.stance === 'guard') fOut.stance = fl.stance;
      const fr = fl.roster && typeof fl.roster === 'object' && !Array.isArray(fl.roster) ? fl.roster : {};
      const fKeys = Object.keys(fr);
      for (let i = 0; i < fKeys.length; i++) {
        const fk = fKeys[i];
        const fe = fr[fk];
        if (typeof fk !== 'string' || !fk || fk.length >= 32 || !fe || typeof fe !== 'object') continue;
        fOut.roster[fk] = {
          unlocked: !!fe.unlocked,
          level: Math.max(1, Math.min(30, Math.floor(Number(fe.level) || 1))),
          xp: Math.max(0, Math.floor(Number(fe.xp) || 0)),
          fallen: !!fe.fallen,
          kills: Math.max(0, Math.floor(Number(fe.kills) || 0)),
          weapon: Math.max(0, Math.min(5, Math.floor(Number(fe.weapon) || 0))),
          armor: Math.max(0, Math.min(5, Math.floor(Number(fe.armor) || 0))),
          relic: Math.max(0, Math.min(5, Math.floor(Number(fe.relic) || 0))),
        };
      }
      if (typeof fl.activeId === 'string' && fOut.roster[fl.activeId] && fOut.roster[fl.activeId].unlocked) {
        fOut.activeId = fl.activeId;
      }
      out.followers = fOut;
    }
    // Safe Pouch (1-3 protected slots) & active death gravestone (backwards-compatible).
    const sp = raw.safePouch && typeof raw.safePouch === 'object' ? raw.safePouch : null;
    if (sp) {
      const lv = Math.max(1, Math.min(3, Math.floor(Number(sp.level) || 1)));
      const pinned = [];
      if (Array.isArray(sp.pinned)) {
        for (let i = 0; i < sp.pinned.length && pinned.length < lv; i++) {
          const pk = sp.pinned[i];
          if (typeof pk === 'string' && pk && pk.length < 32 && pinned.indexOf(pk) < 0) pinned.push(pk);
        }
      }
      out.safePouch = { level: lv, slots: lv, pinned: pinned };
    }
    const gr = raw.gravestone && typeof raw.gravestone === 'object' ? raw.gravestone : null;
    if (gr && typeof gr.expiresAt === 'number' && isFinite(gr.expiresAt) && gr.expiresAt > Date.now()) {
      const gItems = sanitizeStacks(gr.items);
      if (gItems.length) {
        out.gravestone = {
          x: typeof gr.x === 'number' && isFinite(gr.x) ? gr.x : 0,
          y: typeof gr.y === 'number' && isFinite(gr.y) ? gr.y : 0,
          regionId: typeof gr.regionId === 'string' && gr.regionId ? gr.regionId : 'isle',
          regionName: typeof gr.regionName === 'string' ? gr.regionName : '',
          zoneName: typeof gr.zoneName === 'string' ? gr.zoneName : '',
          items: gItems,
          value: num(gr.value, 0),
          createdAt: typeof gr.createdAt === 'number' && isFinite(gr.createdAt) ? gr.createdAt : Date.now(),
          expiresAt: gr.expiresAt,
          lootedCount: Math.max(0, Math.floor(Number(gr.lootedCount) || 0)),
        };
        // Durable physical extent marker (js/gravestone.js legacy extent
        // migration): absent on legacy graves, preserved once stamped so a
        // migrated or natively expanded grave is never rescaled on reload.
        if (typeof gr.extentW === 'number' && isFinite(gr.extentW) && gr.extentW > 0) out.gravestone.extentW = gr.extentW;
        if (typeof gr.extentH === 'number' && isFinite(gr.extentH) && gr.extentH > 0) out.gravestone.extentH = gr.extentH;
      }
    }

    // Wilderness death piles (js/wilderness.js) survive reloads: up to 5 valid piles.
    out.wildernessPiles = [];
    if (Array.isArray(raw.wildernessPiles)) {
      for (let i = 0; i < raw.wildernessPiles.length && out.wildernessPiles.length < 5; i++) {
        const wp = raw.wildernessPiles[i];
        if (!wp || typeof wp !== 'object') continue;
        if (typeof wp.id !== 'string' || !wp.id) continue;
        if (typeof wp.x !== 'number' || !isFinite(wp.x) || typeof wp.y !== 'number' || !isFinite(wp.y)) continue;
        const wpItems = sanitizeStacks(wp.items);
        if (!wpItems.length) continue;
        out.wildernessPiles.push({
          id: wp.id, x: wp.x, y: wp.y,
          level: Math.max(1, Math.floor(num(wp.level, 1))),
          items: wpItems,
          at: typeof wp.at === 'number' && isFinite(wp.at) ? wp.at : 0,
        });
      }
    }

    // Loot Visibility map death markers (js/lootvis.js save.gravestones, a
    // per-region map separate from the recoverable `gravestone`).
    const gsMap = raw.gravestones;
    if (gsMap && typeof gsMap === 'object' && !Array.isArray(gsMap)) {
      const gsOut = {};
      const gsKeys = Object.keys(gsMap);
      for (let i = 0; i < gsKeys.length && i < 64; i++) {
        const k = gsKeys[i];
        const g = gsMap[k];
        if (!k || k.length > 64 || k === '__proto__' || !g || typeof g !== 'object') continue;
        if (typeof g.x !== 'number' || !isFinite(g.x) || typeof g.y !== 'number' || !isFinite(g.y)) continue;
        gsOut[k] = {
          regionId: typeof g.regionId === 'string' && g.regionId ? g.regionId : k,
          x: g.x, y: g.y,
          time: typeof g.time === 'number' && isFinite(g.time) ? g.time : 0,
          lostValue: num(g.lostValue, 0),
          killer: typeof g.killer === 'string' ? g.killer.slice(0, 64) : '',
        };
      }
      out.gravestones = gsOut;
    }

    out.version = VERSION;
    return out;
  }

  // ------------------------------------------------------------ onboarding
  function onboardingState() {
    if (!data.onboarding || typeof data.onboarding !== 'object') data.onboarding = freshOnboarding();
    if (!data.onboarding.steps || typeof data.onboarding.steps !== 'object') data.onboarding.steps = freshOnboarding().steps;
    return data.onboarding;
  }
  function getOnboardingSteps() {
    const ob = onboardingState();
    return {
      move: !!ob.steps.move, attack: !!ob.steps.attack,
      loot: !!ob.steps.loot, extract: !!ob.steps.extract,
    };
  }
  function isOnboardingComplete() {
    const ob = onboardingState();
    return ob.completed === true;
  }
  function markOnboardingStep(key) {
    if (ONBOARDING_STEPS.indexOf(key) === -1) return false;
    const ob = onboardingState();
    if (ob.steps[key]) return false;
    ob.steps[key] = true;
    save();
    return true;
  }
  function completeOnboarding() {
    const ob = onboardingState();
    if (ob.completed) return false;
    ob.completed = true;
    for (let i = 0; i < ONBOARDING_STEPS.length; i++) ob.steps[ONBOARDING_STEPS[i]] = true;
    save();
    return true;
  }
  function resetOnboarding() {
    const ob = onboardingState();
    ob.completed = false;
    ob.steps = freshOnboarding().steps;
    save();
  }

  // Lore journal reads persist across raids. Returns true only the first time
  // a note is read so the XP reward is awarded exactly once.
  function markLoreRead(id) {
    if (typeof id !== 'string' || !id) return false;
    if (data.lore && data.lore[id]) return false;
    if (!data.lore) data.lore = {};
    data.lore[id] = true;
    save();
    return true;
  }

  function isLoreRead(id) {
    return !!(data.lore && data.lore[id]);
  }

  function loreCount() {
    if (!data.lore) return 0;
    let n = 0;
    for (const k in data.lore) if (data.lore[k]) n++;
    return n;
  }

  // ---- Earned cosmetic personal titles (Chronicle distinctions) -----------
  // Canonical title ids mapped to the exact lore plaque flags that prove the
  // story (mirrors Collection CHRONICLE_STORIES). Purely cosmetic: never
  // touches stats, gear, XP or items.
  const STORY_TITLES = {
    lantern_keeper: { label: 'Lantern Keeper', lore: ['poi_druid_stone_circle', 'poi_whispering_obelisk_grove', 'poi_blighted_root_hollow'] },
    marsh_witness: { label: 'Marsh Witness', lore: ['poi_sunken_watchtower', 'poi_petrified_giants_ribcage', 'poi_hermits_alchemy_hut'] },
    frostbound_witness: { label: 'Frostbound Witness', lore: ['poi_runic_monolith_ring', 'poi_frozen_cairn_altar'] },
    tidebound_chronicler: { label: 'Tidebound Chronicler', lore: ['poi_shipwreck_cove', 'poi_smugglers_tidepool'] },
  };

  // Raw-true proof set: the exact lore flags that can prove a title, derived
  // from the canonical map so selection and migration can never drift apart.
  const STORY_TITLE_LORE_FLAGS = (function () {
    const m = {};
    for (const tid in STORY_TITLES) {
      if (!Object.prototype.hasOwnProperty.call(STORY_TITLES, tid)) continue;
      const notes = STORY_TITLES[tid].lore;
      for (let j = 0; j < notes.length; j++) m[notes[j]] = true;
    }
    return m;
  })();

  function isStoryTitleId(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(STORY_TITLES, id);
  }

  // A title is earned only when every proving plaque has actually been read
  // (strict own-key + true check, so inherited/forged keys never count).
  function storyTitleEarned(id) {
    if (!isStoryTitleId(id)) return false;
    const notes = STORY_TITLES[id].lore;
    for (let i = 0; i < notes.length; i++) {
      if (!(data.lore && Object.prototype.hasOwnProperty.call(data.lore, notes[i]) && data.lore[notes[i]] === true)) return false;
    }
    return true;
  }

  function storyTitleLabel(id) {
    return isStoryTitleId(id) ? STORY_TITLES[id].label : null;
  }

  // Read-only list for UI selectors: [{ id, label, earned }].
  function storyTitles() {
    const list = [];
    for (const id in STORY_TITLES) {
      if (Object.prototype.hasOwnProperty.call(STORY_TITLES, id)) {
        list.push({ id: id, label: STORY_TITLES[id].label, earned: storyTitleEarned(id) });
      }
    }
    return list;
  }

  function getStoryTitle() {
    return isStoryTitleId(data.storyTitle) && storyTitleEarned(data.storyTitle) ? data.storyTitle : null;
  }

  // Select or clear (explicit null only) the worn distinction. Cosmetic only,
  // one durable write on a real change: undefined, unknown or unearned
  // requests are refused with zero writes and zero mutation; a refused
  // storage write rolls the in-memory value back exactly so a retry after
  // storage recovery persists it once.
  function setStoryTitle(id) {
    const prev = isStoryTitleId(data.storyTitle) ? data.storyTitle : null;
    let next;
    if (id === null) next = null; // explicit clear only
    else if (isStoryTitleId(id) && storyTitleEarned(id)) next = id;
    else return false; // invalid input: no changes, no writes
    if (next === prev) return true; // true no-op: zero writes
    data.storyTitle = next;
    if (!save()) { data.storyTitle = prev; return false; } // quota/rollback
    return true;
  }

  // First-discovery record. Returns true only the first time a place is
  // reached so the discovery XP reward is paid exactly once.
  function markDiscovered(id) {
    if (typeof id !== 'string' || !id || id.length >= 80) return false;
    if (data.discoveries && data.discoveries[id]) return false;
    if (!data.discoveries) data.discoveries = {};
    data.discoveries[id] = true;
    save();
    return true;
  }

  function isDiscovered(id) {
    return !!(data.discoveries && data.discoveries[id]);
  }

  function discoveredCount() {
    if (!data.discoveries) return 0;
    let n = 0;
    for (const k in data.discoveries) if (data.discoveries[k]) n++;
    return n;
  }

  function unlockSpawn(id) {
    if (typeof id !== 'string' || !id || id.length >= 48) return false;
    if (data.unlockedSpawns && data.unlockedSpawns[id]) return false;
    if (!data.unlockedSpawns) data.unlockedSpawns = {};
    data.unlockedSpawns[id] = true;
    save();
    return true;
  }

  function isSpawnUnlocked(id) {
    return !!(data.unlockedSpawns && data.unlockedSpawns[id]);
  }

  function getUnlockedSpawns() {
    const out = {};
    if (!data.unlockedSpawns) return out;
    for (const k in data.unlockedSpawns) if (data.unlockedSpawns[k]) out[k] = true;
    return out;
  }

  function recordExtractionZone(regionId, zoneId) {
    if (typeof zoneId !== 'string' || !zoneId || zoneId.length >= 48) return false;
    if (!data.extractedZones) data.extractedZones = {};
    const reg = (typeof regionId === 'string' && regionId) ? regionId : 'isle';
    const fullKey = reg + ':' + zoneId;
    const changed = !data.extractedZones[fullKey] || !data.extractedZones[zoneId];
    data.extractedZones[fullKey] = true;
    data.extractedZones[zoneId] = true;
    if (changed) save();
    return changed;
  }

  function hasExtractedZone(regionId, zoneId) {
    if (!data.extractedZones || !zoneId) return false;
    if (regionId && data.extractedZones[regionId + ':' + zoneId]) return true;
    return !!data.extractedZones[zoneId];
  }

  function getExtractedZones() {
    const out = {};
    if (!data.extractedZones) return out;
    for (const k in data.extractedZones) if (data.extractedZones[k]) out[k] = true;
    return out;
  }

  function unlockShrine(id) {
    if (typeof id !== 'string' || !id || id.length >= 48) return false;
    if (data.unlockedShrines && data.unlockedShrines[id]) return false;
    if (!data.unlockedShrines) data.unlockedShrines = {};
    data.unlockedShrines[id] = true;
    save();
    return true;
  }

  function isShrineUnlocked(id) {
    return !!(data.unlockedShrines && data.unlockedShrines[id]);
  }

  function getDiscoveries() {
    const out = {};
    if (!data.discoveries) return out;
    for (const k in data.discoveries) if (data.discoveries[k]) out[k] = true;
    return out;
  }

  function unlockWaystone(id) {
    if (typeof id !== 'string' || !id || id.length >= 60) return false;
    if (!data.unlockedWaystones) data.unlockedWaystones = {};
    if (data.unlockedWaystones[id]) return false;
    data.unlockedWaystones[id] = true;
    save();
    return true;
  }

  function isWaystoneUnlocked(id) {
    return !!(data.unlockedWaystones && data.unlockedWaystones[id]);
  }

  function getUnlockedWaystones() {
    const out = {};
    if (!data.unlockedWaystones) return out;
    for (const k in data.unlockedWaystones) if (data.unlockedWaystones[k]) out[k] = true;
    return out;
  }

  // Explored-map memory (fog of war) per region. Returns the packed bitmask
  // string, or '' when the region has never been explored.
  function getExplored(regionId) {
    if (typeof regionId !== 'string' || !regionId) return '';
    if (!data.explored) return '';
    const v = data.explored[regionId];
    return typeof v === 'string' ? v : '';
  }

  function setExplored(regionId, packed, skipSave) {
    if (typeof regionId !== 'string' || !regionId) return;
    if (!data.explored) data.explored = {};
    data.explored[regionId] = typeof packed === 'string' ? packed : '';
    if (!skipSave) save();
  }

  function load() {
    try {
      const raw = window.localStorage.getItem(KEY);
      if (raw) data = migrate(JSON.parse(raw));
      else data = defaults();
    } catch (e) {
      data = defaults();
    }
    return data;
  }

  function writeNow() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      // private mode / quota — keep playing, but don't fail silently
      try { console.warn('Raidscape: save failed (storage unavailable or full)', e); } catch (e2) { /* ignore */ }
      return false;
    }
  }

  function save() {
    // While a turn-in transaction is open, autosaves are deferred so no
    // half-granted state can reach storage; txCommit performs the single
    // observable write. Ordinary callers are unchanged: save() still never
    // throws (the return value was previously undefined and is ignored).
    if (txOpen()) return false;
    return writeNow();
  }

  // ------------------------------------------------- turn-in transactions
  // Quest turn-in must be atomic with respect to durable storage: txBegin
  // snapshots the whole profile and defers every write, txCommit performs one
  // write whose real success is returned, and txAbort restores the exact
  // pre-turn-in profile (stack identity/order, quests, slayer, waystones,
  // skills) so a retry after storage recovery grants rewards exactly once.
  let txDepth = 0;
  let editingLoadout = false;
  let txSnapshot = null;
  // User-facing feedback (milestone hints, level-up banners/popups) raised
  // while a transaction is open is queued here and only released after the
  // commit write actually succeeds; an abort drops it with the rolled-back
  // profile so no false reward feedback can leak to the player.
  let txFeedback = [];

  function txOpen() {
    return editingLoadout || txDepth > 0;
  }

  function txBegin() {
    if (editingLoadout) return false;
    if (txDepth === 0) txSnapshot = JSON.parse(JSON.stringify(data));
    txDepth++;
  }

  // Defer a feedback callback until the open transaction commits. Outside a
  // transaction (or without an open one) it runs immediately, so ordinary
  // non-transactional callers are unchanged.
  function txDefer(fn) {
    if (editingLoadout || typeof fn !== 'function') return;
    if (txDepth > 0) txFeedback.push(fn);
    else fn();
  }

  // Returns true only when the deferred write actually reached storage. On
  // failure the caller must txAbort() (the snapshot is kept until then).
  function txCommit() {
    if (editingLoadout) return false;
    txDepth = Math.max(0, txDepth - 1);
    // A nested transaction is only provisional: the OUTERMOST commit owns the
    // single durable write. Writing here would land partial state on disk if a
    // later step of the outer transaction fails, and a nested failure-path
    // txAbort would wrongly collapse the outer depth.
    if (txDepth > 0) return true;
    const ok = writeNow();
    if (ok) {
      const fb = txFeedback;
      txFeedback = [];
      txSnapshot = null;
      for (let i = 0; i < fb.length; i++) {
        try { fb[i](); } catch (e) { /* feedback is best-effort */ }
      }
    }
    return ok;
  }

  function txAbort() {
    if (editingLoadout) return;
    txDepth = Math.max(0, txDepth - 1);
    if (txDepth === 0 && txSnapshot) {
      data = txSnapshot;
      txSnapshot = null;
      txFeedback = [];
    }
  }

  // ------------------------------------------------------------ stash api
  function stashCount(id) {
    return stackCount(data.stash, id);
  }

  function stashCountAny(id) {
    return stashCountAnyIn(data.stash, id);
  }

  function stashValue() {
    let v = 0;
    for (let i = 0; i < data.stash.length; i++) {
      const def = itemDef(data.stash[i].id);
      if (!def) continue;
      const eff = (RS.Equipment && RS.Equipment.effectiveDef) ? RS.Equipment.effectiveDef(def) : def;
      v += eff.value * data.stash[i].count;
    }
    return v;
  }

  function getTemper(id) {
    if (!id || !data.tempered || typeof data.tempered !== 'object') return 0;
    const lv = Math.floor(num(data.tempered[id], 0));
    return lv > 3 ? 3 : lv;
  }

  function setTemper(id, level, skipSave) {
    if (!id || !itemDef(id)) return 0;
    if (!data.tempered || typeof data.tempered !== 'object') data.tempered = {};
    const lv = Math.max(0, Math.min(3, Math.floor(num(level, 0))));
    if (lv <= 0) delete data.tempered[id];
    else data.tempered[id] = lv;
    if (!skipSave) save();
    return lv;
  }

  function equippedCounts() {
    const map = {};
    const lo = data.loadout;
    if (!lo) return map;
    const meds = ownValue(lo, 'meds');
    const order = slotOrder();
    for (let i = 0; i < order.length; i++) {
      const s = order[i];
      const id = selectedGear(lo, s);
      if (!id) continue;
      const qty = s === 'ammo' ? Math.max(1, Math.floor(num(ownValue(lo, 'ammoCount'), 1))) : 1;
      map[id] = (map[id] || 0) + qty;
    }
    if (Array.isArray(meds)) {
      for (let i = 0; i < 2; i++) {
        const id = ownValue(meds, i);
        if (id) map[id] = (map[id] || 0) + 1;
      }
    }
    return map;
  }

  function spareCount(id) {
    const eq = equippedCounts();
    return Math.max(0, stashCount(id) - (eq[id] || 0));
  }

  function addToStash(items, skipSave) {
    if (!Array.isArray(items)) return;
    for (let i = 0; i < items.length; i++) {
      const s = items[i];
      const def = itemDef(s && s.id);
      const c = Math.floor(num(s && s.count, 0));
      if (!def || c <= 0) continue;
      let found = false;
      for (let k = 0; k < data.stash.length; k++) {
        if (data.stash[k].id === s.id) { data.stash[k].count += c; found = true; break; }
      }
      if (!found) data.stash.push({ id: s.id, count: c });
    }
    if (!skipSave) save();
  }

  function removeFromStash(id, count) {
    const need = Math.floor(num(count, 0));
    if (need <= 0) return true;
    for (let i = 0; i < data.stash.length; i++) {
      if (data.stash[i].id !== id) continue;
      if (data.stash[i].count < need) return false;
      data.stash[i].count -= need;
      if (data.stash[i].count <= 0) data.stash.splice(i, 1);
      return true;
    }
    return false;
  }

  // Like stashCount/removeFromStash but also matches affix variants of a base
  // item (e.g. a "Blazing Ember Wand" counts toward a wand upgrade recipe).
  function removeAnyFromStash(id, count) {
    let need = Math.floor(num(count, 0));
    if (need <= 0) return true;
    if (stashCountAny(id) < need) return false;
    // Exact id first, then variants in stash order.
    for (let pass = 0; pass < 2 && need > 0; pass++) {
      for (let i = 0; i < data.stash.length && need > 0; i++) {
        const sid = data.stash[i].id;
        const match = pass === 0 ? sid === id : (sid !== id && stackIsBase(sid, id));
        if (!match) continue;
        const take = Math.min(need, data.stash[i].count);
        data.stash[i].count -= take;
        need -= take;
        if (data.stash[i].count <= 0) { data.stash.splice(i, 1); i--; }
      }
    }
    return need === 0;
  }


  function autoStackStash() {
    const merged = {};
    const order = [];
    let mergedCount = 0;
    for (let i = 0; i < data.stash.length; i++) {
      const s = data.stash[i];
      const def = itemDef(s && s.id);
      const c = Math.floor(num(s && s.count, 0));
      if (!def || c <= 0) { mergedCount++; continue; }
      if (merged[s.id]) {
        merged[s.id].count += c;
        mergedCount++;
      } else {
        merged[s.id] = { id: s.id, count: c };
        order.push(s.id);
      }
    }
    const stash = order.map(function (id) { return merged[id]; });
    if (!commitHomeChanges({ stash })) return false;
    return { stacks: stash.length, merged: mergedCount };
  }

  // Stage replacements without touching live references. A storage adapter
  // may silently drop/truncate a write or throw after replacing the value.
  function commitHomeChanges(changes) {
    if (txOpen()) return false;
    let storage, before, next;
    try {
      storage = window.localStorage;
      before = storage.getItem(KEY);
      next = JSON.stringify(Object.assign({}, data, changes));
    } catch (e) { return false; }
    try {
      storage.setItem(KEY, next);
      if (storage.getItem(KEY) !== next) throw new Error('Incomplete save');
    } catch (e) {
      // Even a failed verification read can follow a successful write.
      try { if (storage.getItem(KEY) === before) return false; }
      catch (readError) { /* restore from the snapshot below */ }
      try {
        if (before == null) storage.removeItem(KEY);
        else storage.setItem(KEY, before);
        if (storage.getItem(KEY) !== before) throw new Error('Incomplete restore');
      } catch (restoreError) {
        console.warn('Raidscape: could not restore previous save', restoreError);
      }
      return false;
    }
    Object.assign(data, changes);
    return true;
  }

  // Run Home's synchronous edit on a disposable profile with autosaves
  // and feedback suppressed. Publish only the approved loadout.
  function editLoadout(checkEdit) {
    if (txOpen()) return false;
    const live = data;
    data = JSON.parse(JSON.stringify(live));
    editingLoadout = true;
    let loadout;
    try {
      if (checkEdit() !== true) return false;
      loadout = data.loadout;
    } finally {
      data = live;
      editingLoadout = false;
    }
    return commitHomeChanges({ loadout });
  }

  function depositLoadoutExtras() {
    const cur = validateLoadout(false);
    // The bank owns the stacks already. Release reservations only, keeping
    // the selected weapon as promised by both Home controls.
    let cleared = cur.meds.filter(Boolean).length;
    for (const slot of slotOrder()) {
      if (slot !== 'weapon' && cur.gear[slot]) cleared++;
    }
    if (!cleared) return 0;
    return setLoadout({ gear: { weapon: cur.gear.weapon } }) ? cleared : false;
  }
  // ---------------------------------------------------------- loadout api
  function validateLoadout(commit) {
    const lo = normalizeLoadout(data.stash, data.loadout, runtimeLevel);
    if (commit) data.loadout = lo;
    return lo;
  }

  function setLoadout(lo) {
    const loadout = normalizeLoadout(data.stash, lo, runtimeLevel);
    if (editingLoadout) {
      data.loadout = loadout;
      return loadout;
    }
    return commitHomeChanges({ loadout }) ? loadout : false;
  }

  function loadoutValue(lo) {
    if (!lo) return 0;
    let v = 0;
    for (const slot of slotOrder()) {
      const d = itemDef(selectedGear(lo, slot));
      if (!d) continue;
      const mult = slot === 'ammo' ? Math.max(0, Math.floor(ownValue(lo, 'ammoCount') || 1)) : 1;
      v += d.value * mult;
    }
    const meds = ownValue(lo, 'meds');
    for (let i = 0; i < 2; i++) {
      const d = itemDef(ownValue(meds, i));
      if (d) v += d.value;
    }
    return v;
  }

  function hasAnyWeapon() {
    for (let i = 0; i < data.stash.length; i++) {
      const d = itemDef(data.stash[i].id);
      if (d && d.cat === 'weapon' && data.stash[i].count > 0) return true;
    }
    return false;
  }

  // Free fallback kit when the stash has no weapon at all, so a bad streak
  // can never soft-lock the player out of raiding.
  function claimEmergencyIssue() {
    if (hasAnyWeapon()) return false;
    // Durable grant: the kit must reach storage before we report success. A
    // failed write rolls the profile back exactly (no unsaved kit, no loadout
    // drift) so a retry after storage recovery grants it exactly once.
    txBegin();
    const before = {};
    for (let i = 0; i < data.stash.length; i++) {
      before[data.stash[i].id] = (before[data.stash[i].id] || 0) + data.stash[i].count;
    }
    const kit = [];
    for (let i = 0; i < RESCUE_KIT.length; i++) kit.push({ id: RESCUE_KIT[i].id, count: RESCUE_KIT[i].count });
    addToStash(kit, true);
    // Validate the actual issued kit: every entry must have been credited by
    // exactly its listed count — reject partial/no-op grants, never double.
    let granted = true;
    for (let i = 0; i < kit.length; i++) {
      let after = 0;
      for (let j = 0; j < data.stash.length; j++) {
        if (data.stash[j].id === kit[i].id) after += data.stash[j].count;
      }
      if (after - (before[kit[i].id] || 0) !== kit[i].count) { granted = false; break; }
    }
    if (!granted) { txAbort(); return false; }
    const lo = normalizeLoadout(data.stash, data.loadout, runtimeLevel);
    data.loadout = fillLoadoutDefaults(data.stash, lo, runtimeLevel);
    if (!txCommit()) { txAbort(); return false; }
    return true;
  }

  // Quick-redeploy fallback: if the previous loadout weapon was lost (or was
  // never chosen) but spare weapons remain in the stash, equip the best one so
  // Redeploy / debug deploy can start another raid without a trip through the
  // loadout picker. Never touches a valid equipped weapon.
  function previewAutoEquip() {
    const lo = normalizeLoadout(data.stash, data.loadout, runtimeLevel);
    if (!lo.gear.weapon) {
      const used = {};
      for (const slot in lo.gear) {
        const id = lo.gear[slot];
        if (id) used[id] = (used[id] || 0) + (slot === 'ammo' ? Math.max(1, lo.ammoCount || 1) : 1);
      }
      const best = bestWeaponId(data.stash, runtimeLevel, used);
      if (best) lo.gear.weapon = best;
    }
    return fillLoadoutDefaults(data.stash, lo, runtimeLevel);
  }

  function autoEquip() {
    return setLoadout(previewAutoEquip());
  }

  // Validate the loadout, take it out of the stash and return everything the
  // raid needs. Returns null when there is no weapon to deploy with.
  function prepareDeploy() {
    const lo = normalizeLoadout(data.stash, data.loadout, runtimeLevel);
    const gear = lo.gear;
    if (!gear.weapon) return null;
    const wdef = RS.ITEMS[gear.weapon];
    const armorDef = gear.body ? RS.ITEMS[gear.body] : null;
    const gearIds = {};
    const order = slotOrder();
    for (let i = 0; i < order.length; i++) {
      const slot = order[i];
      if (gear[slot]) gearIds[slot] = gear[slot];
    }
    // Record exactly what leaves the stash so a mid-raid close/refresh can
    // restore it on the next load (see migrate()).
    const removed = [];
    function noteRemoved(id, n) {
      for (let k = 0; k < removed.length; k++) {
        if (removed[k].id === id) { removed[k].count += n; return; }
      }
      removed.push({ id: id, count: n });
    }
    // Durable transaction: the pending snapshot and the exact deployed-gear
    // removal must commit to storage as one write before we hand out a plan.
    // Any partial removal, no-op or failed write aborts and restores the full
    // profile, so callers only ever see a plan backed by a committed write.
    txBegin();
    let partial = false;
    for (let i = 0; i < order.length; i++) {
      const slot = order[i];
      const id = gear[slot];
      if (!id) continue;
      const need = slot === 'ammo' ? Math.max(1, lo.ammoCount || 0) : 1;
      if (removeFromStash(id, need)) noteRemoved(id, need);
      else partial = true;
    }
    const meds = [];
    for (let i = 0; i < 2; i++) {
      if (lo.meds[i]) {
        if (removeFromStash(lo.meds[i], 1)) noteRemoved(lo.meds[i], 1);
        else partial = true;
        meds.push(lo.meds[i]);
      }
    }
    if (partial || removed.length === 0) { txAbort(); return null; }
    data.pendingRaid = {
      stacks: removed,
      loadout: {
        gear: (function () { const g = emptyGearMap(); for (let i = 0; i < order.length; i++) g[order[i]] = gear[order[i]] || null; return g; })(),
        ammoCount: lo.ammoCount || 0,
        meds: [lo.meds[0] || null, lo.meds[1] || null],
      },
      at: Date.now(),
    };
    if (!txCommit()) { txAbort(); return null; }
    const gearDefs = RS.Equipment ? RS.Equipment.gearDefsFromIds(gearIds, lo.ammoCount) : {};
    return {
      weaponId: gear.weapon,
      weaponDef: wdef,
      armorId: gear.body,
      armorDef: armorDef,
      gearIds: gearIds,
      gearDefs: gearDefs,
      ammoCount: lo.ammoCount || 0,
      meds: meds,
      atRisk: loadoutValue(lo),
    };
  }

  // Called when a raid ends (extract or death): the deployed gear has been
  // returned, lost, or turned into a gravestone/pile, so nothing is pending.
  function clearPendingRaid(skipSave) {
    if (!data.pendingRaid) return false;
    delete data.pendingRaid;
    if (!skipSave) save();
    return true;
  }

  // --------------------------------------------------------------- stats
  function recordRaid(outcome, stats, summary) {
    const st = data.stats;
    st.raids += 1;
    if (outcome === 'extracted') {
      st.extractions += 1;
      if (stats && stats.timeLeft > st.bestTimeLeft) st.bestTimeLeft = stats.timeLeft;
      if (summary && isFinite(summary.value)) st.lootExtracted += Math.max(0, summary.value);
    } else if (outcome === 'killed') {
      st.kia += 1;
    } else {
      st.mia += 1;
    }
    if (stats && isFinite(stats.distanceM)) st.totalDistanceM += Math.max(0, stats.distanceM);
    if (stats && isFinite(stats.kills)) st.kills += Math.max(0, Math.floor(stats.kills));
    save();
    return data;
  }

  // --------------------------------------------------------------- crafting
  function recordCraft(count, skipSave) {
    const n = Math.max(0, Math.floor(num(count, 1)));
    data.stats.crafted = Math.max(0, Math.floor(num(data.stats.crafted, 0))) + n;
    if (!skipSave) save();
    return data.stats.crafted;
  }

  function recordSalvage(count, skipSave) {
    const n = Math.max(0, Math.floor(num(count, 1)));
    data.stats.salvaged = Math.max(0, Math.floor(num(data.stats.salvaged, 0))) + n;
    if (!skipSave) save();
    return data.stats.salvaged;
  }

  // Mark a contract claimed for today and count it in career stats. Each
  // offered contract can be claimed once per day; a new day resets the claim
  // list. `contractId` is optional for legacy callers (lead contract only).
  function recordContract(dayKey, contractId) {
    const key = dayKey || '';
    if (!data.contracts || typeof data.contracts !== 'object') {
      data.contracts = { day: '', completed: false, ids: [], total: 0 };
    }
    const c = data.contracts;
    if (c.day !== key) {
      c.day = key;
      c.completed = false;
      c.ids = [];
    }
    if (!Array.isArray(c.ids)) c.ids = [];
    const cid = typeof contractId === 'string' && contractId ? contractId : '';
    if (cid && c.ids.indexOf(cid) !== -1) {
      c.completed = true;
      save();
      return data;
    }
    if (cid) c.ids.push(cid);
    c.completed = true;
    c.total = Math.max(0, Math.floor(num(c.total, 0))) + 1;
    data.stats.contracts = Math.max(0, Math.floor(num(data.stats.contracts, 0))) + 1;
    save();
    return data;
  }

  // Wipe the save back to a fresh raider (confirm-gated in the settings UI).
  function resetSave() {
    data = defaults();
    try { window.localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    save();
    return data;
  }

  function getQuests() {
    if (!data.quests || typeof data.quests !== 'object') data.quests = {};
    return data.quests;
  }

  function setQuestState(id, stateObj) {
    if (!id) return null;
    if (!data.quests || typeof data.quests !== 'object') data.quests = {};
    data.quests[id] = stateObj;
    save();
    return data.quests[id];
  }

  function getSlayer() {
    if (!data.slayer || typeof data.slayer !== 'object') {
      data.slayer = { task: null, points: 0, completed: 0, streak: 0, unlocks: {} };
    }
    if (!data.slayer.unlocks || typeof data.slayer.unlocks !== 'object') data.slayer.unlocks = {};
    return data.slayer;
  }

  function saveSlayer() {
    save();
    return getSlayer();
  }

  function coins() {
    return stashCount('coins');
  }

  function addCoins(n, skipSave) {
    const amt = Math.max(0, Math.floor(num(n, 0)));
    if (amt <= 0) return coins();
    addToStash([{ id: 'coins', count: amt }], skipSave);
    return coins();
  }

  function spendCoins(n, skipSave) {
    const amt = Math.max(0, Math.floor(num(n, 0)));
    if (amt <= 0) return true;
    if (coins() < amt) return false;
    removeFromStash('coins', amt);
    if (!skipSave) save();
    return true;
  }

  function getCombatStance() {
    const s = data && data.settings ? data.settings.combatStance : 'balanced';
    return (s === 'attack' || s === 'defence' || s === 'balanced') ? s : 'balanced';
  }

  function setCombatStance(stance) {
    const next = (stance === 'attack' || stance === 'defence' || stance === 'balanced') ? stance : 'balanced';
    if (!data.settings) data.settings = {};
    data.settings.combatStance = next;
    save();
    return next;
  }

  // ------------------------------------------------------------ boss log
  function ensureBossEntry(bossId) {
    if (!data.bossLog || typeof data.bossLog !== 'object') data.bossLog = {};
    let e = data.bossLog[bossId];
    if (!e || typeof e !== 'object') {
      e = { kills: 0, firstKillAt: null, lastKillAt: null, drops: {} };
      data.bossLog[bossId] = e;
    }
    if (!e.drops || typeof e.drops !== 'object') e.drops = {};
    return e;
  }

  function recordBossKill(bossId) {
    if (typeof bossId !== 'string' || !bossId) return 0;
    const e = ensureBossEntry(bossId);
    e.kills = (e.kills || 0) + 1;
    const now = Date.now();
    if (!e.firstKillAt) e.firstKillAt = now;
    e.lastKillAt = now;
    save();
    return e.kills;
  }

  function recordBossDrop(bossId, itemId, count) {
    if (typeof bossId !== 'string' || !bossId || typeof itemId !== 'string' || !itemId) return 0;
    const n = Math.max(1, Math.floor(count || 1));
    const e = ensureBossEntry(bossId);
    e.drops[itemId] = (e.drops[itemId] || 0) + n;
    save();
    return e.drops[itemId];
  }

  function getBossLog() {
    if (!data.bossLog || typeof data.bossLog !== 'object') data.bossLog = {};
    return data.bossLog;
  }

  function getBossStats(bossId) {
    const bl = getBossLog();
    const e = bl[bossId];
    if (!e) return { kills: 0, firstKillAt: null, lastKillAt: null, drops: {} };
    return {
      kills: e.kills || 0,
      firstKillAt: e.firstKillAt || null,
      lastKillAt: e.lastKillAt || null,
      drops: Object.assign({}, e.drops || {}),
    };
  }

  function totalBossKills() {
    const bl = getBossLog();
    let total = 0;
    const keys = Object.keys(bl);
    for (let i = 0; i < keys.length; i++) {
      total += (bl[keys[i]] && bl[keys[i]].kills) || 0;
    }
    return total;
  }

  function ensureBestiaryEntry(monsterId) {
    if (!data.bestiary || typeof data.bestiary !== 'object') data.bestiary = {};
    let e = data.bestiary[monsterId];
    if (!e || typeof e !== 'object') {
      e = { kills: 0, firstKillAt: null, lastKillAt: null };
      data.bestiary[monsterId] = e;
    }
    return e;
  }

  function recordBestiaryKill(monsterId) {
    if (typeof monsterId !== 'string' || !monsterId) return 0;
    const e = ensureBestiaryEntry(monsterId);
    e.kills = (e.kills || 0) + 1;
    const now = Date.now();
    if (!e.firstKillAt) e.firstKillAt = now;
    e.lastKillAt = now;
    save();
    return e.kills;
  }

  function getBestiary() {
    if (!data.bestiary || typeof data.bestiary !== 'object') data.bestiary = {};
    return data.bestiary;
  }

  function getBestiaryStats(monsterId) {
    const b = getBestiary();
    const e = b[monsterId];
    if (!e) return { kills: 0, firstKillAt: null, lastKillAt: null };
    return { kills: e.kills || 0, firstKillAt: e.firstKillAt || null, lastKillAt: e.lastKillAt || null };
  }

  // --------------------------------------------------- enchantments & blueprints
  function getEnchantLevel(itemId) {
    if (!itemId || !data.enchantments) return 0;
    const lv = Math.floor(Number(data.enchantments[itemId]) || 0);
    return Math.max(0, Math.min(10, lv));
  }

  function setEnchantLevel(itemId, level, skipSave) {
    if (!itemId) return 0;
    if (!data.enchantments || typeof data.enchantments !== 'object') data.enchantments = {};
    const lv = Math.max(0, Math.min(10, Math.floor(Number(level) || 0)));
    if (lv <= 0) delete data.enchantments[itemId];
    else data.enchantments[itemId] = lv;
    if (!skipSave) save();
    return lv;
  }

  function clearUnownedEnchants() {
    if (!data.enchantments) return;
    let changed = false;
    const gear = (data.loadout && data.loadout.gear) || {};
    const keys = Object.keys(data.enchantments);
    for (let i = 0; i < keys.length; i++) {
      const id = keys[i];
      let equipped = false;
      for (const s in gear) if (gear[s] === id) { equipped = true; break; }
      if (!equipped && stashCount(id) <= 0) {
        delete data.enchantments[id];
        changed = true;
      }
    }
    if (changed) save();
  }

  function hasBlueprint(bpId) {
    return !!(bpId && data.blueprints && data.blueprints[bpId]);
  }

  function learnBlueprint(bpId, skipSave) {
    if (typeof bpId !== 'string' || !bpId || bpId.length >= 80) return false;
    if (!data.blueprints || typeof data.blueprints !== 'object') data.blueprints = {};
    if (data.blueprints[bpId]) return false;
    data.blueprints[bpId] = true;
    if (!skipSave) save();
    return true;
  }

  function getBlueprints() {
    const out = {};
    if (!data.blueprints) return out;
    for (const k in data.blueprints) if (data.blueprints[k]) out[k] = true;
    return out;
  }

  // ------------------------------------------------- 16: Wilderness death piles
  function getWildernessPiles() {
    if (!Array.isArray(data.wildernessPiles)) data.wildernessPiles = [];
    return data.wildernessPiles.slice();
  }
  function addWildernessPile(pile) {
    if (!pile || !pile.items || !pile.items.length) return null;
    if (!Array.isArray(data.wildernessPiles)) data.wildernessPiles = [];
    const id = 'wp_' + Date.now() + '_' + Math.floor(Math.random() * 1e5);
    data.wildernessPiles.unshift({
      id: id, x: Math.round(pile.x || 17400), y: Math.round(pile.y || 3600),
      level: Math.max(1, Math.floor(pile.level || 1)),
      items: pile.items.map(function (it) { return { id: it.id, count: it.count }; }),
      at: Date.now(),
    });
    if (data.wildernessPiles.length > 5) data.wildernessPiles.length = 5;
    save();
    return id;
  }
  function updateWildernessPile(id, items) {
    if (!Array.isArray(data.wildernessPiles)) return;
    for (let i = 0; i < data.wildernessPiles.length; i++) {
      if (data.wildernessPiles[i].id === id) {
        data.wildernessPiles[i].items = (items || []).map(function (it) { return { id: it.id, count: it.count }; });
        save(); return;
      }
    }
  }
  function removeWildernessPile(id) {
    if (!Array.isArray(data.wildernessPiles)) return;
    const next = data.wildernessPiles.filter(function (p) { return p.id !== id; });
    if (next.length !== data.wildernessPiles.length) { data.wildernessPiles = next; save(); }
  }
  function ensureMounts() {
    if (!data.mounts || typeof data.mounts !== 'object') {
      data.mounts = { unlocked: {}, active: null, hp: {}, spiritTrees: {} };
    }
    if (!data.mounts.unlocked) data.mounts.unlocked = {};
    if (!data.mounts.hp) data.mounts.hp = {};
    if (!data.mounts.spiritTrees) data.mounts.spiritTrees = {};
    return data.mounts;
  }

  function getMountState() {
    const m = ensureMounts();
    return {
      unlocked: Object.assign({}, m.unlocked),
      active: m.active || null,
      hp: Object.assign({}, m.hp),
      spiritTrees: Object.assign({}, m.spiritTrees),
    };
  }

  function unlockMount(id) {
    if (typeof id !== 'string' || !id) return false;
    const m = ensureMounts();
    m.unlocked[id] = true;
    if (typeof m.hp[id] !== 'number') m.hp[id] = 100;
    save();
    return true;
  }

  // -------------------------------------- collection log / pets / diaries / market / clues
  function getCollectionLog() {
    if (!data.collectionLog || typeof data.collectionLog !== 'object') data.collectionLog = { discovered: {}, cats: {} };
    if (!data.collectionLog.discovered) data.collectionLog.discovered = {};
    if (!data.collectionLog.cats) data.collectionLog.cats = {};
    return data.collectionLog;
  }

  function recordCollectionItem(itemId, categoryKey, count, skipSave) {
    if (typeof itemId !== 'string' || !itemId) return { isNew: false };
    const base = itemId.split('~')[0];
    if (!base || base === 'coins') return { isNew: false };
    const n = Math.max(1, Math.floor(count || 1));
    const cl = getCollectionLog();
    const isNewGlobal = !cl.discovered[base];
    cl.discovered[base] = (cl.discovered[base] || 0) + n;
    let isNewCat = false;
    if (categoryKey && typeof categoryKey === 'string') {
      if (!cl.cats[categoryKey]) cl.cats[categoryKey] = {};
      if (!cl.cats[categoryKey][base]) isNewCat = true;
      cl.cats[categoryKey][base] = (cl.cats[categoryKey][base] || 0) + n;
    }
    if (!skipSave) save();
    return { isNew: isNewGlobal || isNewCat, isNewGlobal: isNewGlobal, baseId: base };
  }

  function getPets() {
    if (!data.pets || typeof data.pets !== 'object') data.pets = { unlocked: {}, active: null };
    if (!data.pets.unlocked) data.pets.unlocked = {};
    return data.pets;
  }

  function unlockPet(petId, kcAtDrop) {
    if (typeof petId !== 'string' || !petId) return false;
    const pt = getPets();
    if (pt.unlocked[petId]) return false;
    pt.unlocked[petId] = { unlockedAt: Date.now(), kcAtDrop: Math.max(0, Math.floor(kcAtDrop || 1)) };
    if (!pt.active) pt.active = petId;
    recordCollectionItem(petId, null, 1, true);
    save();
    return true;
  }

  function setActiveMount(id) {
    const m = ensureMounts();
    if (!id) { m.active = null; save(); return null; }
    if (!m.unlocked[id]) return m.active || null;
    m.active = id;
    save();
    return m.active;
  }

  function damageMount(id, amount) {
    if (typeof id !== 'string' || !id) return 100;
    const m = ensureMounts();
    const cur = typeof m.hp[id] === 'number' ? m.hp[id] : 100;
    const next = U.clamp(Math.round(cur - Math.max(0, amount || 0)), 0, 100);
    m.hp[id] = next;
    save();
    return next;
  }

  function healMount(id, targetHp) {
    if (typeof id !== 'string' || !id) return 100;
    const m = ensureMounts();
    m.hp[id] = U.clamp(Math.round(typeof targetHp === 'number' ? targetHp : 100), 0, 100);
    save();
    return m.hp[id];
  }

  function unlockSpiritTree(id) {
    if (typeof id !== 'string' || !id) return false;
    const m = ensureMounts();
    if (m.spiritTrees[id]) return false;
    m.spiritTrees[id] = true;
    save();
    return true;
  }
  function getSafePouch() {
    if (!data.safePouch || typeof data.safePouch !== 'object') {
      data.safePouch = { level: 1, slots: 1, pinned: [] };
    }
    const lv = Math.max(1, Math.min(3, Math.floor(Number(data.safePouch.level) || 1)));
    data.safePouch.level = lv;
    data.safePouch.slots = lv;
    if (!Array.isArray(data.safePouch.pinned)) data.safePouch.pinned = [];
    return data.safePouch;
  }

  function setSafePouchLevel(level) {
    const p = getSafePouch();
    const lv = Math.max(1, Math.min(3, Math.floor(Number(level) || 1)));
    p.level = lv;
    p.slots = lv;
    if (p.pinned.length > lv) p.pinned = p.pinned.slice(0, lv);
    save();
    return p;
  }

  function setSafePouchPinned(list) {
    const p = getSafePouch();
    const out = [];
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length && out.length < p.slots; i++) {
        if (typeof list[i] === 'string' && list[i] && out.indexOf(list[i]) < 0) out.push(list[i]);
      }
    }
    p.pinned = out;
    save();
    return p;
  }

  function getGravestone() {
    if (!data.gravestone || typeof data.gravestone !== 'object') return null;
    return data.gravestone;
  }

  function setGravestone(grave) {
    data.gravestone = (grave && typeof grave === 'object') ? grave : null;
    save();
    return data.gravestone;
  }

  function clearGravestone() {
    if (!data.gravestone) return;
    data.gravestone = null;
    save();
  }


  function setActivePet(petId) {
    const pt = getPets();
    if (!petId) {
      pt.active = null;
      save();
      return null;
    }
    if (!pt.unlocked[petId]) return pt.active;
    pt.active = petId;
    save();
    return pt.active;
  }

  function getDiaries() {
    if (!data.diaries || typeof data.diaries !== 'object') data.diaries = { progress: {}, claimed: {} };
    if (!data.diaries.progress) data.diaries.progress = {};
    if (!data.diaries.claimed) data.diaries.claimed = {};
    return data.diaries;
  }

  function incDiaryProgress(key, delta, skipSave) {
    if (typeof key !== 'string' || !key) return 0;
    const d = getDiaries();
    const next = (d.progress[key] || 0) + (delta == null ? 1 : delta);
    d.progress[key] = next;
    if (!skipSave) save();
    return next;
  }

  function setDiaryClaimed(tierKey, skipSave) {
    if (typeof tierKey !== 'string' || !tierKey) return false;
    const d = getDiaries();
    if (d.claimed[tierKey]) return false;
    d.claimed[tierKey] = true;
    if (!skipSave) save();
    return true;
  }

  function getMarket() {
    if (!data.market || typeof data.market !== 'object') {
      data.market = { tick: 0, lastTickAt: 0, prices: {}, event: null, trades: 0 };
    }
    if (!data.market.prices) data.market.prices = {};
    return data.market;
  }

  function getClues() {
    if (!data.clues || typeof data.clues !== 'object') {
      data.clues = { active: null, completed: { easy: 0, medium: 0, hard: 0, elite: 0 }, totalCompleted: 0 };
    }
    if (!data.clues.completed) data.clues.completed = { easy: 0, medium: 0, hard: 0, elite: 0 };
    if (!data.clues.regional || typeof data.clues.regional !== 'object' || Array.isArray(data.clues.regional)) {
      data.clues.regional = {};
    }
    return data.clues;
  }

  function setActiveClue(clueObj, skipSave) {
    const c = getClues();
    c.active = clueObj || null;
    if (!skipSave) save();
    return c.active;
  }

  function recordClueCompleted(tier, skipSave) {
    const c = getClues();
    if (tier && c.completed[tier] != null) c.completed[tier] += 1;
    c.totalCompleted = (c.totalCompleted || 0) + 1;
    c.active = null;
    if (!skipSave) save();
    return c.totalCompleted;
  }

  // ---- 34adv regional journal-clue vault state -----------------------------
  // One sealed vault per whitelisted region, tied to its earned lore journal:
  //   started  — the journal genuinely began the local two-step trail;
  //   unlocked — the trail's final native dig unsealed the vault (no bank grant);
  //   looted   — the vault's single casket was genuinely taken into the pack
  //               (carried until extraction; loss keeps it lost, no re-mint).
  function getRegionalVault(regionId) {
    const c = getClues();
    if (REGIONAL_VAULT_REGIONS.indexOf(regionId) < 0) return null;
    let r = c.regional[regionId];
    if (!r || typeof r !== 'object' || Array.isArray(r)) {
      r = { started: false, unlocked: false, looted: false };
      c.regional[regionId] = r;
    }
    if (typeof r.started !== 'boolean') r.started = false;
    if (typeof r.unlocked !== 'boolean') r.unlocked = false;
    if (typeof r.looted !== 'boolean') r.looted = false;
    return r;
  }

  function setRegionalVaultFlag(regionId, flag, value, skipSave) {
    if (REGIONAL_VAULT_REGIONS.indexOf(regionId) < 0) return null;
    if (flag !== 'started' && flag !== 'unlocked' && flag !== 'looted') return null;
    const r = getRegionalVault(regionId);
    if (!r) return null;
    r[flag] = !!value;
    if (!skipSave) save();
    return r;
  }

  // ---- 34adv persistent earned story checkpoints ---------------------------
  // Narrative/discovery milestones genuinely earned by native flows (the
  // journal-anchored trail start, the vault unlock) persist across MIA/KIA
  // and reload: carried gear, cache and rewards are still lost without
  // protection, but earned story never regresses. Writes happen only from
  // the owning native transaction (skipSave; the tx commit is the single
  // write); reads are consumed by the pure ContinentProgression views.
  // Idempotent: a replay or orphan re-anchor can never duplicate a checkpoint.
  function ensureStoryList(regionId) {
    if (!data.story || typeof data.story !== 'object' || Array.isArray(data.story)) {
      data.story = { checkpoints: {} };
    }
    let cps = data.story.checkpoints;
    if (!cps || typeof cps !== 'object' || Array.isArray(cps)) {
      cps = {};
      data.story.checkpoints = cps;
    }
    let list = cps[regionId];
    if (!Array.isArray(list)) {
      list = [];
      cps[regionId] = list;
    }
    return list;
  }

  function getStoryCheckpoints(regionId) {
    if (STORY_REGIONS.indexOf(regionId) < 0) return [];
    const checkpoints = data.story && data.story.checkpoints;
    const list = checkpoints && Object.prototype.hasOwnProperty.call(checkpoints, regionId)
      ? checkpoints[regionId] : null;
    return Array.isArray(list) ? list.slice() : [];
  }

  function recordStoryCheckpoint(regionId, checkpointId, skipSave) {
    if (STORY_REGIONS.indexOf(regionId) < 0) return null;
    if (typeof checkpointId !== 'string' || !checkpointId) return null;
    // 34storm — the storm store is a strict single-key whitelist; nothing
    // else may ever be banked under it.
    if (regionId === 'storm' && STORY_CHECKPOINT_IDS.storm.indexOf(checkpointId) < 0) return null;
    const list = ensureStoryList(regionId);
    if (list.indexOf(checkpointId) === -1) list.push(checkpointId);
    if (!skipSave) save();
    return list.slice();
  }

  function isStoryCheckpointEarned(regionId, checkpointId) {
    if (STORY_REGIONS.indexOf(regionId) < 0) return false;
    if (typeof checkpointId !== 'string' || !checkpointId) return false;
    return getStoryCheckpoints(regionId).indexOf(checkpointId) !== -1;
  }

  RS.Save = {
    getWildernessPiles,
    addWildernessPile,
    updateWildernessPile,
    removeWildernessPile,
    load,
    getEnchantLevel,
    setEnchantLevel,
    clearUnownedEnchants,
    hasBlueprint,
    learnBlueprint,
    getBlueprints,
    getMountState,
    unlockMount,
    setActiveMount,
    damageMount,
    healMount,
    unlockSpiritTree,
    getSafePouch,
    setSafePouchLevel,
    setSafePouchPinned,
    getGravestone,
    setGravestone,
    clearGravestone,
    save,
    txBegin,
    txCommit,
    txAbort,
    txOpen,
    txDefer,
    clearPendingRaid,
    getCollectionLog,
    recordCollectionItem,
    getPets,
    unlockPet,
    setActivePet,
    getDiaries,
    incDiaryProgress,
    setDiaryClaimed,
    getMarket,
    getClues,
    setActiveClue,
    recordClueCompleted,
    getRegionalVault,
    setRegionalVaultFlag,
    getStoryCheckpoints,
    recordStoryCheckpoint,
    isStoryCheckpointEarned,
    SIREN_TIDE_CHART,
    getCombatStance,
    setCombatStance,
    getQuests,
    setQuestState,
    getSlayer,
    saveSlayer,
    coins,
    addCoins,
    spendCoins,
    recordRaid,
    recordCraft,
    recordSalvage,
    recordContract,
    recordBossKill,
    recordBossDrop,
    getBossLog,
    getBossStats,
    totalBossKills,
    MAX_STASH_STACKS,
    getTemper,
    setTemper,
    equippedCounts,
    spareCount,
    markLoreRead,
    isLoreRead,
    loreCount,
    getStoryTitle,
    setStoryTitle,
    storyTitleEarned,
    storyTitleLabel,
    storyTitles,
    markDiscovered,
    isDiscovered,
    discoveredCount,
    getDiscoveries,
    unlockWaystone,
    isWaystoneUnlocked,
    getUnlockedWaystones,
    unlockSpawn,
    isSpawnUnlocked,
    getUnlockedSpawns,
    recordExtractionZone,
    hasExtractedZone,
    getExtractedZones,
    unlockShrine,
    isShrineUnlocked,
    getExplored,
    setExplored,
    isOnboardingComplete,
    getOnboardingSteps,
    markOnboardingStep,
    completeOnboarding,
    resetOnboarding,
    resetSave,
    stashCount,
    stashCountAny,
    stashValue,
    addToStash,
    removeFromStash,
    removeAnyFromStash,
    autoStackStash,
    editLoadout,
    depositLoadoutExtras,
    validateLoadout,
    setLoadout,
    loadoutValue,
    usableConsumable,
    hasAnyWeapon,
    claimEmergencyIssue,
    previewAutoEquip,
    autoEquip,
    prepareDeploy,
    get data() { return data; },
    recordBestiaryKill,
    getBestiary,
    getBestiaryStats,
    STARTER_STASH,
  };
})();

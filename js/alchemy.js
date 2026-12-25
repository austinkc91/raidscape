// Raidscape — High Alchemy spell (OSRS-style) & in-game Monster Bestiary / Item Wiki.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};

  const HIGH_ALCH_LEVEL = 15;
  const HIGH_ALCH_XP = 65;
  const NATURE_RUNE_ID = 'rune_nature';
  const ALCH_RATE = 0.60;
  const STUDY_KILLS = 5;

  const NON_ALCH_IDS = {
    coins: true,
    rune_nature: true,
    key: true,
    spire_raid_key: true,
    forge_raid_key: true,
    abyss_raid_key: true,
  };

  // Biome display names matching RS.BIOME_PACKS keys
  const BIOME_LABELS = {
    pines: 'Oldwood Pines',
    mirebog: 'Mirebog Swamp',
    ruins: 'Ruined Haven',
    highlands: 'Frostpeak Foothills',
    shore: 'Silverwater Shore',
  };

  // OSRS-style tactical metadata for every monster in RS.ENEMY_TYPES
  const MONSTER_META = {
    skeleton: {
      category: 'Undead', combatLv: 22,
      weaknesses: ['Crush', 'Fire'], resistances: ['Pierce', 'Frost'],
      biomes: ['Ruined Haven', 'Heartland Ruins', 'Crypt Dungeons'],
      tip: 'Side-step their twin bone bolts and close distance with a mace or fire spell.',
      lore: 'Risen watchmen of the old keep who still loose bone-tipped bolts at trespassers.',
    },
    zombie: {
      category: 'Undead', combatLv: 24,
      weaknesses: ['Fire', 'Slash'], resistances: ['Poison', 'Frost'],
      biomes: ['Mirebog Swamp', "Warden's March", 'Crypt Dungeons'],
      tip: 'Slow shamblers with a heavy swing — kite them easily with wands or bows.',
      lore: 'Waterlogged corpses bound to the bog by forgotten necromantic wards.',
    },
    goblin: {
      category: 'Goblinoid', combatLv: 12,
      weaknesses: ['Slash', 'Magic'], resistances: [],
      biomes: ['Oldwood Pines', 'Mossback Downs', 'Starter Camps'],
      tip: 'Fragile alone but fast in packs; thin them out before they surround you.',
      lore: 'Scrappy scavengers that pick clean every abandoned camp in the outer woods.',
    },
    spider: {
      category: 'Beast', combatLv: 16,
      weaknesses: ['Fire', 'Slash'], resistances: ['Poison'],
      biomes: ['Mirebog Swamp', 'Silverwater Shore', 'Mirefen Hollow'],
      tip: 'Very fast lunge attacks — keep moving and punish their low hitpoints.',
      lore: 'Venomous broodlings that nest under mossy roots and wrecked shore piers.',
    },
    raider: {
      category: 'Humanoid', combatLv: 34,
      weaknesses: ['Magic', 'Pierce'], resistances: ['Slash'],
      biomes: ['Oldwood Pines', 'Silverwater Shore', 'Emberdeep Hollow'],
      tip: 'Tough melee bruisers; watch their lunging cleave and melt their armour with spells.',
      lore: 'Rival extractors who shoot first and loot the bodies of careless adventurers.',
    },
    wraith: {
      category: 'Undead', combatLv: 38,
      weaknesses: ['Arcane', 'Storm'], resistances: ['Melee', 'Pierce'],
      biomes: ['Mirebog Swamp', 'Reliquary Fen', 'Witchlight Ossuary'],
      tip: 'Floating apparitions with low HP — frost orbs and arcane staves shred them fast.',
      lore: 'Restless spirits tethered to ancient barrows by flickering witchlight.',
    },
    cultist: {
      category: 'Humanoid', combatLv: 42,
      weaknesses: ['Slash', 'Pierce'], resistances: ['Fire', 'Void'],
      biomes: ['Ruined Haven', 'Frostpeak Foothills', 'Emberdeep Hollow'],
      tip: 'Dangerous ranged casters — interrupt their sightlines using pillars and trees.',
      lore: 'Ash-robed zealots who channel forbidden runes in the deeper ruin yards.',
    },
    golem: {
      category: 'Construct', combatLv: 68,
      weaknesses: ['Crush', 'Magic'], resistances: ['Slash', 'Pierce'],
      biomes: ['Frostpeak Foothills', 'Bloodfen Barrow', 'Witchlight Ossuary'],
      tip: 'Huge HP pool and high knockback resistance, but sluggish — kite with magic.',
      lore: 'Animated runestone sentinels carved to guard highland vaults and deep crypts.',
    },
    lich: {
      category: 'Boss', combatLv: 96,
      weaknesses: ['Fire', 'Crush'], resistances: ['Frost', 'Void'],
      biomes: ['Bloodfen Barrow', 'Sunken Catacombs Sanctum'],
      tip: 'Telegraphed multi-phase dark magic — dodge its volley and burst between casts.',
      lore: 'An undying arch-necromancer clutching a phylactery brimming with stolen souls.',
    },
    goblin_warlord: {
      category: 'Boss', combatLv: 88,
      weaknesses: ['Magic', 'Pierce'], resistances: ['Slash'],
      biomes: ['Oldwood Pines Lair', 'Ironhelm Mine Sanctum'],
      tip: 'Hits hard in melee and summons enrages at low HP — stay mobile and use prayer.',
      lore: 'Towering chieftain of the pine tribes, wielding a notched war-cleaver.',
    },
    elder_treant: {
      category: 'Boss', combatLv: 92,
      weaknesses: ['Fire', 'Slash'], resistances: ['Crush', 'Frost'],
      biomes: ['Whispering Grove Lair', 'Deepwood Sanctum'],
      tip: 'Rooted juggernaut weak to fire staves; watch for sweeping branch slams.',
      lore: 'An ancient heartwood guardian awakened by the corruption seeping through the woods.',
    },
    wolf_matriarch: {
      category: 'Boss', combatLv: 84,
      weaknesses: ['Fire', 'Pierce'], resistances: ['Frost'],
      biomes: ['Frostpeak Lair', 'Howling Crag'],
      tip: 'Relentless pounces and pack speed — save Blink or Frost Nova to create space.',
      lore: 'Alpha huntress of the northern crags, feared by every caravan along the ridge.',
    },
    dread_archon: {
      category: 'Raid Boss', combatLv: 138,
      weaknesses: ['Storm', 'Crush'], resistances: ['Void', 'Frost'],
      biomes: ['Dread Spire Raid'],
      tip: 'Endgame raid encounter — bring high-tier gear, prayer, and ample potions.',
      lore: 'Malakor rules the Dread Spire from a throne of shattered void-runes.',
    },
    obsidian_behemoth: {
      category: 'Raid Boss', combatLv: 146,
      weaknesses: ['Frost', 'Magic'], resistances: ['Fire', 'Slash'],
      biomes: ['Abyssal Forge Raid'],
      tip: 'Colossal molten construct — frost magic cracks its obsidian plating.',
      lore: 'Vulkath was tempered in the Abyssal Forge to crush entire raiding companies.',
    },
    abyssal_sovereign: {
      category: 'Raid Boss', combatLv: 160,
      weaknesses: ['Arcane', 'Fire'], resistances: ['Void', 'Pierce'],
      biomes: ['Sovereign Abyss Raid'],
      tip: 'Apex raid boss with escalating phases — master its telegraphs and manage mana.',
      lore: "Xal'theris commands the rift beneath the island, hoarding relics of the First Age.",
    },
  };

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ----------------------------------------------------------- High Alchemy
  function resolveDef(defOrId) {
    if (!defOrId) return null;
    if (typeof defOrId === 'string') return (RS.ITEMS && RS.ITEMS[defOrId]) || null;
    return defOrId;
  }

  function alchValue(defOrId) {
    const def = resolveDef(defOrId);
    if (!def || !def.id) return 0;
    if (NON_ALCH_IDS[def.id] || def.noAlch || def.id.indexOf('_raid_key') !== -1) return 0;
    const baseVal = Number(def.value) || 0;
    if (!Number.isFinite(baseVal) || baseVal <= 0) return 0;
    const v = Math.max(1, Math.round(baseVal * ALCH_RATE));
    return Number.isFinite(v) ? v : 0;
  }

  function canAlchItem(defOrId) {
    return alchValue(defOrId) > 0;
  }

  function magicLevel() {
    return RS.Skills && RS.Skills.level ? RS.Skills.level('magic') : 1;
  }

  function equippedCountInLoadout(itemId) {
    if (!RS.Save || !RS.Save.validateLoadout) return 0;
    const lo = RS.Save.validateLoadout(false);
    if (!lo) return 0;
    let used = 0;
    if (lo.gear) {
      const keys = Object.keys(lo.gear);
      for (let i = 0; i < keys.length; i++) {
        const slot = keys[i];
        if (lo.gear[slot] === itemId) {
          used += (slot === 'ammo' ? Math.max(1, lo.ammoCount || 1) : 1);
        }
      }
    }
    if (lo.meds) {
      for (let i = 0; i < lo.meds.length; i++) {
        if (lo.meds[i] === itemId) used += 1;
      }
    }
    return used;
  }

  function checkAlchHome(itemId) {
    const def = resolveDef(itemId);
    const val = alchValue(def);
    const lv = magicLevel();
    const nats = RS.Save && RS.Save.stashCount ? RS.Save.stashCount(NATURE_RUNE_ID) : 0;
    const total = RS.Save && RS.Save.stashCount ? RS.Save.stashCount(itemId) : 0;
    const eq = equippedCountInLoadout(itemId);
    const free = Math.max(0, total - eq);
    if (!def || val <= 0) {
      return { ok: false, reason: 'Cannot be High Alched', val: 0, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: nats, freeCount: free, maxCasts: 0 };
    }
    if (lv < HIGH_ALCH_LEVEL) {
      return { ok: false, reason: 'Requires Magic Lv ' + HIGH_ALCH_LEVEL + ' (you have ' + lv + ')', val: val, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: nats, freeCount: free, maxCasts: 0 };
    }
    if (nats < 1) {
      return { ok: false, reason: 'Needs 1 Nature Rune', val: val, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: nats, freeCount: free, maxCasts: 0 };
    }
    if (free < 1) {
      return { ok: false, reason: eq > 0 ? 'Unequip first to High Alch' : 'None in bank', val: val, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: nats, freeCount: free, maxCasts: 0 };
    }
    return {
      ok: true, reason: '', val: val, magicLv: lv, reqLv: HIGH_ALCH_LEVEL,
      natureCount: nats, freeCount: free, maxCasts: Math.min(free, nats),
    };
  }

  function castHomeAlch(itemId, times) {
    const chk = checkAlchHome(itemId);
    if (!chk.ok) return { ok: false, msg: chk.reason };
    // Durable transaction (same contract as quest turn-in / enchanting): the
    // Nature Rune + item debits, the coin payout and the Magic XP all stage
    // in memory inside one Save.tx* window, autosaves are deferred, and the
    // single txCommit write is the only observable durable outcome. On any
    // debit refusal, throw or storage failure txAbort() restores the exact
    // pre-cast profile (stack identity/order, coins, XP, level), so a retry
    // after storage recovery grants exactly once — no half-spent runes,
    // no duplicate coin payout, and no ok:true before the durable outcome
    // is known. Success audio is queued via txDefer, so it only plays after
    // the commit actually reaches storage.
    const S = RS.Save;
    if (!S || typeof S.txBegin !== 'function' || typeof S.txCommit !== 'function' || typeof S.txAbort !== 'function') {
      return { ok: false, msg: 'Save unavailable — nothing alched' };
    }
    const def = resolveDef(itemId);
    const n = Math.max(1, Math.min(Math.floor(times || 1), chk.maxCasts));
    const coins = chk.val * n;
    const xp = HIGH_ALCH_XP * n;
    S.txBegin();
    try {
      if (!S.removeFromStash(NATURE_RUNE_ID, n)) throw { reason: 'Missing Nature Runes — nothing alched' };
      if (!S.removeFromStash(itemId, n)) throw { reason: 'Not enough ' + (def ? def.name : itemId) + ' — nothing alched' };
      // Checked payout: addToStash is void, so the transaction does not
      // trust it — verify the ACTUAL coin delta after the credit equals the
      // quoted amount BEFORE any XP is granted or anything is committed.
      // A no-op, short or silently-clamped credit throws and rolls the whole
      // profile back, so a failed payout can never ride along a false ok:true.
      const coinsBefore = S.stashCount('coins');
      S.addToStash([{ id: 'coins', count: coins }], true);
      if (S.stashCount('coins') - coinsBefore !== coins) {
        throw { reason: 'Coin payout failed — nothing alched' };
      }
      if (RS.Skills && RS.Skills.addXp) RS.Skills.addXp('magic', xp);
      if (RS.Audio) {
        S.txDefer(function () {
          if (RS.Audio.pickup) RS.Audio.pickup();
          else if (RS.Audio.click) RS.Audio.click();
        });
      }
    } catch (err) {
      S.txAbort();
      return { ok: false, msg: (err && err.reason) || 'High Alch failed — nothing spent' };
    }
    if (!S.txCommit()) {
      // Storage refused the single commit write: roll the whole profile back
      // (runes, item, coins, XP) and report an explicit failure — never a
      // false ok:true. A retry commits exactly once.
      S.txAbort();
      return { ok: false, msg: 'Storage unavailable — nothing alched. Try again.' };
    }
    return { ok: true, count: n, coins: coins, xp: xp, itemName: def ? def.name : itemId };
  }

  function raidNatureCount(inv) {
    if (!inv) return 0;
    let total = 0;
    const items = inv.items || [];
    for (let i = 0; i < items.length; i++) if (items[i].id === NATURE_RUNE_ID) total += items[i].count;
    const cons = inv.consumables || [];
    for (let i = 0; i < cons.length; i++) if (cons[i].id === NATURE_RUNE_ID) total += cons[i].count;
    return total;
  }

  function checkAlchRaid(lootSys, packIdx) {
    const lv = magicLevel();
    if (!lootSys || !lootSys.inv || !lootSys.inv.items || !lootSys.inv.items[packIdx]) {
      return { ok: false, reason: 'Item not in pack', val: 0, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: 0 };
    }
    const inv = lootSys.inv;
    const st = inv.items[packIdx];
    const def = resolveDef(st.id);
    const val = alchValue(def);
    const nats = raidNatureCount(inv);
    if (!def || val <= 0) {
      return { ok: false, reason: 'Cannot be High Alched', val: 0, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: nats };
    }
    if (lv < HIGH_ALCH_LEVEL) {
      return { ok: false, reason: 'Requires Magic Lv ' + HIGH_ALCH_LEVEL, val: val, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: nats };
    }
    if (nats < 1) {
      return { ok: false, reason: 'Needs 1 Nature Rune in pack', val: val, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: nats };
    }
    // Exact preflight: mirror the removals castRaidAlch will perform (rune stack,
    // then target stack), and verify the FULL coin payout fits via the real
    // inventory API (stack, slot and weight rules) before anything is consumed.
    // Simulated on a detached copy array temporarily swapped in for inv.items:
    // the live stack objects keep their identity, counts and ordering, so UI
    // code that retained a stack reference still sees the true state.
    if (!Number.isFinite(val) || val <= 0) {
      return { ok: false, reason: 'Cannot be High Alched', val: 0, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: nats };
    }
    const liveItems = inv.items;
    const simItems = liveItems.map(s => ({ id: s.id, count: s.count }));
    let fits = false;
    inv.items = simItems;
    try {
      let tIdx = packIdx;
      for (let i = 0; i < simItems.length; i++) {
        if (simItems[i].id === NATURE_RUNE_ID && simItems[i].count > 0) {
          simItems[i].count -= 1;
          if (simItems[i].count <= 0) {
            simItems.splice(i, 1);
            if (i < tIdx) tIdx -= 1;
          }
          break;
        }
      }
      const simSt = simItems[tIdx];
      if (simSt) {
        simSt.count -= 1;
        if (simSt.count <= 0) simItems.splice(tIdx, 1);
      }
      fits = inv.maxFit('coins', val) >= val;
    } finally {
      inv.items = liveItems;
    }
    if (!fits) {
      return { ok: false, reason: 'Pack full — no room for the full coin payout', val: val, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: nats };
    }
    return { ok: true, reason: '', val: val, magicLv: lv, reqLv: HIGH_ALCH_LEVEL, natureCount: nats };
  }

  function castRaidAlch(lootSys, packIdx) {
    const chk = checkAlchRaid(lootSys, packIdx);
    if (!chk.ok) return { ok: false, msg: chk.reason };
    const inv = lootSys.inv;
    let targetIdx = packIdx;
    const targetDef = resolveDef(inv.items[targetIdx].id);
    // Transactional snapshot: if anything below unexpectedly fails, the pack is
    // restored byte-for-byte and no XP is granted (conservation on failure).
    const snapItems = inv.items.map(s => ({ id: s.id, count: s.count }));
    const snapCons = (inv.consumables || []).map(s => ({ id: s.id, count: s.count }));
    function rollback() {
      inv.items.length = 0;
      for (let i = 0; i < snapItems.length; i++) inv.items.push(snapItems[i]);
      if (inv.consumables) {
        inv.consumables.length = 0;
        for (let i = 0; i < snapCons.length; i++) inv.consumables.push(snapCons[i]);
      }
    }

    // 1. Consume 1 Nature Rune (pack first, then brought-in consumables)
    let consumed = false;
    for (let i = 0; i < inv.items.length; i++) {
      if (inv.items[i].id === NATURE_RUNE_ID && inv.items[i].count > 0) {
        inv.items[i].count -= 1;
        if (inv.items[i].count <= 0) {
          inv.items.splice(i, 1);
          if (i < targetIdx) targetIdx -= 1;
        }
        consumed = true;
        break;
      }
    }
    if (!consumed && inv.consumables) {
      for (let i = 0; i < inv.consumables.length; i++) {
        if (inv.consumables[i].id === NATURE_RUNE_ID && inv.consumables[i].count > 0) {
          inv.consumables[i].count -= 1;
          if (inv.consumables[i].count <= 0) inv.consumables.splice(i, 1);
          consumed = true;
          break;
        }
      }
    }
    if (!consumed) { rollback(); return { ok: false, msg: 'Needs 1 Nature Rune' }; }

    // 2. Remove 1 of target item
    const st = inv.items[targetIdx];
    if (!st) { rollback(); return { ok: false, msg: 'Item missing' }; }
    st.count -= 1;
    if (st.count <= 0) inv.items.splice(targetIdx, 1);

    // 3. Add the FULL coin payout through the real inventory API (stack/weight/slot
    // rules). No manual pushes — preflight guaranteed it fits; re-verify right
    // before mutating so a rollback never fires loot-side effects.
    if (inv.maxFit('coins', chk.val) < chk.val) {
      rollback();
      return { ok: false, msg: 'Pack full — no room for the full coin payout' };
    }
    const added = inv.add('coins', chk.val);
    if (added < chk.val) {
      rollback();
      return { ok: false, msg: 'Pack full — no room for the full coin payout' };
    }

    // 4. Award Magic XP & feedback
    if (RS.Skills && RS.Skills.addXp) RS.Skills.addXp('magic', HIGH_ALCH_XP);
    const p = lootSys.player;
    if (p && RS.Render) {
      if (RS.Render.spawnFloat) RS.Render.spawnFloat('+' + chk.val + ' GP (HIGH ALCH)', p.x, p.y - 42, '#ffd166', 14);
      if (RS.Render.spawnSparks) RS.Render.spawnSparks(p.x, p.y - 14, 18, '#ffd166');
    }
    if (RS.Audio) {
      if (RS.Audio.pickup) RS.Audio.pickup();
      else if (RS.Audio.click) RS.Audio.click();
    }
    if (RS.UI && RS.UI.updateInventory) RS.UI.updateInventory(lootSys);
    return { ok: true, coins: chk.val, xp: HIGH_ALCH_XP, itemName: targetDef ? targetDef.name : 'Item' };
  }

  // ----------------------------------------------------------- Bestiary Data
  function enemyIds() {
    if (!RS.ENEMY_TYPES) return [];
    const keys = Object.keys(RS.ENEMY_TYPES);
    keys.sort(function (a, b) {
      const da = RS.ENEMY_TYPES[a], db = RS.ENEMY_TYPES[b];
      const ra = da.raidBoss ? 2 : (da.boss ? 1 : 0);
      const rb = db.raidBoss ? 2 : (db.boss ? 1 : 0);
      if (ra !== rb) return ra - rb;
      return (da.hp || 0) - (db.hp || 0);
    });
    return keys;
  }

  function monsterMeta(id) {
    const def = RS.ENEMY_TYPES && RS.ENEMY_TYPES[id];
    const m = MONSTER_META[id];
    if (m) return m;
    const hp = (def && def.hp) || 40;
    return {
      category: def && def.raidBoss ? 'Raid Boss' : (def && def.boss ? 'Boss' : 'Monster'),
      combatLv: Math.max(5, Math.round(hp * 0.45)),
      weaknesses: ['Magic'],
      resistances: [],
      biomes: ['Whispering Woods'],
      tip: 'Observe its attack pattern and strike during recovery windows.',
      lore: 'A hostile denizen stalking the wilds of Whispering Woods.',
    };
  }

  function getMonsterBiomes(id) {
    const set = {};
    const list = [];
    function add(name) {
      if (!name || set[name]) return;
      set[name] = true;
      list.push(name);
    }
    const meta = monsterMeta(id);
    for (let i = 0; i < meta.biomes.length; i++) add(meta.biomes[i]);

    // Live scan RS.BIOME_PACKS
    if (RS.BIOME_PACKS) {
      const bKeys = Object.keys(RS.BIOME_PACKS);
      for (let i = 0; i < bKeys.length; i++) {
        const bk = bKeys[i];
        const tiers = RS.BIOME_PACKS[bk];
        const tKeys = Object.keys(tiers);
        let found = false;
        for (let j = 0; j < tKeys.length && !found; j++) {
          const pack = tiers[tKeys[j]] || [];
          for (let k = 0; k < pack.length; k++) {
            if (pack[k].type === id) { found = true; break; }
          }
        }
        if (found) add(BIOME_LABELS[bk] || bk);
      }
    }
    // Live scan RS.BOSS_LAIRS
    if (RS.BOSS_LAIRS) {
      for (let i = 0; i < RS.BOSS_LAIRS.length; i++) {
        if (RS.BOSS_LAIRS[i].boss === id) add(RS.BOSS_LAIRS[i].name);
      }
    }
    // Live scan RS.DUNGEONS
    if (RS.DUNGEONS) {
      for (let i = 0; i < RS.DUNGEONS.length; i++) {
        if (RS.DUNGEONS[i].boss === id) add(RS.DUNGEONS[i].name);
      }
    }
    return list;
  }

  function fmtOdds(chance) {
    if (chance >= 0.995) return 'Guaranteed';
    if (chance <= 0) return '—';
    const denom = Math.max(1, Math.round(1 / chance));
    return '1/' + denom;
  }

  function fmtPct(chance) {
    if (chance >= 0.995) return '100%';
    if (chance >= 0.1) return (chance * 100).toFixed(1) + '%';
    if (chance >= 0.01) return (chance * 100).toFixed(2) + '%';
    return (chance * 100).toFixed(2) + '%';
  }

  let _dropCache = null;
  let _sourceCache = null;

  function buildDropCaches() {
    if (_dropCache && _sourceCache) return;
    _dropCache = {};
    _sourceCache = {};
    const Loot = RS.Loot || {};
    const TABLES = Loot.TABLES || {};
    const BOSS_GEAR = Loot.BOSS_GEAR_TABLE || [];
    const BOSS_CORE = Loot.BOSS_CORE_TABLE || [];

    function totalWeight(tbl) {
      let sum = 0;
      for (let i = 0; i < tbl.length; i++) sum += tbl[i][1];
      return sum || 1;
    }

    function addTableProb(map, tbl, rolls, sourceLabel) {
      if (!tbl || !tbl.length) return;
      const tot = totalWeight(tbl);
      for (let i = 0; i < tbl.length; i++) {
        const itemId = tbl[i][0];
        const w = tbl[i][1];
        if (!RS.ITEMS || !RS.ITEMS[itemId]) continue;
        const pOne = Math.min(1, w / tot);
        const pKill = 1 - Math.pow(1 - pOne, rolls);
        if (!map[itemId]) {
          map[itemId] = { chance: pKill, source: sourceLabel, guaranteed: false };
        } else {
          // Combine independent roll probabilities
          map[itemId].chance = 1 - (1 - map[itemId].chance) * (1 - pKill);
        }
      }
    }

    const ids = enemyIds();
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const def = RS.ENEMY_TYPES[id];
      const map = {};
      const isBoss = !!def.boss;

      if (isBoss) {
        // Unique boss drops — project the actual native loot policy (see
        // Loot.rollEnemyDrop/onEnemyDeath): ordinary bosses pick ONE unique
        // from the pool at a 42% group chance in the overworld and floors 1–2
        // (65% on deep floors 3+); raid bosses ALWAYS drop at least one unique
        // plus a 25% chance of a second DISTINCT unique. Per-item marginal
        // chance = group chance / pool size (e.g. raid 1.25/3 = 41.67%).
        const uniques = def.uniqueDrops || [];
        const poolN = uniques.length;
        const isRaid = !!def.raidBoss;
        const groupChance = isRaid ? (1 + (poolN > 1 ? 0.25 : 0)) : 0.42;
        const perItemChance = poolN > 0 ? groupChance / poolN : 0;
        const uniqueOddsText = isRaid
          ? (poolN > 1 ? '1 guaranteed + 25% 2nd distinct' : '1 guaranteed')
          : '42% base · 65% deep (floors 3+)';
        for (let u = 0; u < uniques.length; u++) {
          const uid = uniques[u];
          if (RS.ITEMS && RS.ITEMS[uid]) {
            map[uid] = { chance: perItemChance, source: 'Boss Unique', guaranteed: false, isUnique: true, oddsText: uniqueOddsText };
          }
        }
        addTableProb(map, BOSS_CORE, 1, 'Boss Core');
        addTableProb(map, BOSS_GEAR, 1, 'Boss Gear');
        addTableProb(map, TABLES[4], 7, 'Tier 4 Table');
      } else {
        const tier = Math.max(1, Math.min(4, def.lootTier || 1));
        const avgRolls = tier === 1 ? 1.5 : (tier === 2 ? 2.5 : (tier === 3 ? 3.55 : 4.6));
        addTableProb(map, TABLES[tier], avgRolls, 'Tier ' + tier + ' Table');
      }

      const rows = [];
      const itemKeys = Object.keys(map);
      for (let k = 0; k < itemKeys.length; k++) {
        const itemId = itemKeys[k];
        const itDef = RS.ITEMS[itemId];
        if (!itDef) continue;
        const entry = map[itemId];
        const rar = itDef.rarity || 'common';
        const minStage = (isBoss || entry.guaranteed || rar === 'common' || rar === 'uncommon') ? 1 : 2;
        rows.push({
          id: itemId,
          def: itDef,
          chance: entry.chance,
          oddsText: entry.oddsText || (entry.guaranteed ? 'Guaranteed' : fmtOdds(entry.chance)),
          pctText: fmtPct(entry.chance),
          source: entry.source,
          isUnique: !!entry.isUnique,
          alchVal: alchValue(itDef),
          minStage: minStage,
        });

        // Reverse index for Item Wiki
        if (!_sourceCache[itemId]) _sourceCache[itemId] = [];
        _sourceCache[itemId].push({
          monsterId: id,
          monsterName: def.name || id,
          isBoss: isBoss,
          isRaidBoss: !!def.raidBoss,
          chance: entry.chance,
          oddsText: entry.oddsText || (entry.guaranteed ? 'Guaranteed' : fmtOdds(entry.chance)),
          pctText: fmtPct(entry.chance),
          source: entry.source,
          isUnique: !!entry.isUnique,
        });
      }

      rows.sort(function (a, b) {
        if (a.isUnique !== b.isUnique) return a.isUnique ? -1 : 1;
        return b.chance - a.chance;
      });
      _dropCache[id] = rows;
    }

    // Sort item drop sources by best chance first
    const srcKeys = Object.keys(_sourceCache);
    for (let i = 0; i < srcKeys.length; i++) {
      _sourceCache[srcKeys[i]].sort(function (a, b) {
        if (a.isUnique !== b.isUnique) return a.isUnique ? -1 : 1;
        return b.chance - a.chance;
      });
    }
  }

  function getMonsterDrops(monsterId) {
    buildDropCaches();
    return _dropCache[monsterId] || [];
  }

  function getItemSources(itemId) {
    buildDropCaches();
    const base = RS.Items && RS.Items.baseId ? RS.Items.baseId(itemId) : itemId;
    const monsters = _sourceCache[itemId] || _sourceCache[base] || [];
    const chests = [];
    const TABLES = (RS.Loot && RS.Loot.TABLES) || {};
    for (let t = 1; t <= 4; t++) {
      const tbl = TABLES[t] || [];
      for (let i = 0; i < tbl.length; i++) {
        if (tbl[i][0] === itemId || tbl[i][0] === base) {
          chests.push('Tier ' + t + ' Chests');
          break;
        }
      }
    }
    const recipes = [];
    if (RS.Crafting && typeof RS.Crafting.all === 'function') {
      const list = RS.Crafting.all();
      if (Array.isArray(list)) {
        for (let i = 0; i < list.length; i++) {
          if (list[i].out === itemId || list[i].out === base) recipes.push(list[i]);
        }
      }
    }
    return { monsters: monsters, chests: chests, recipes: recipes, gathering: getGatheringSources(itemId) };
  }

  // ---------------------------------------------------- Native Gathering Sources
  // Truthful "where does this item actually come from" view for the Item Wiki.
  // The ONLY authorities are the live native harvest definitions
  // (RS.Loot.NODE_TYPES), the legacy biome list (RS.Biomes.list) and the
  // currently installed continent profiles (RS.Regions.list +
  // RS.ContinentRuntime.gate). There is deliberately no item registry here:
  // every row is derived from whatever the running build actually defines, so
  // a new gatherable item appears the moment its native definition does.
  // Gate state is re-evaluated on every read — nothing is cached — and no
  // region, gate, save or node is mutated here.
  //
  // Every location is availability:'possible'. Real world generation seeds
  // nodes per run, so a listed source is a place the item CAN be gathered
  // from, never a guarantee and never coordinates. Level/tool requirements
  // are separate from region access: meeting a skill requirement does not
  // open a locked continent, and vice versa.
  function getGatheringSources(itemId) {
    if (typeof itemId !== 'string' || !itemId) return [];
    const NODE_TYPES = (RS.Loot && RS.Loot.NODE_TYPES) || {};
    let row = null;
    // Exact itemId match against every native harvest tier. Affixed/forged
    // variants (e.g. "logs~unknown") never match and correctly get no rows.
    for (const nt of Object.keys(NODE_TYPES)) {
      const d = NODE_TYPES[nt];
      if (!d) continue;
      const tiers = Array.isArray(d.tiers) && d.tiers.length ? d.tiers : [null];
      for (let i = 0; i < tiers.length; i++) {
        const t = tiers[i] || {};
        const item = t.item !== undefined ? t.item : d.item;
        if (item !== itemId) continue;
        row = {
          nodeType: nt,
          itemId: itemId,
          nodeName: t.name !== undefined ? t.name : d.name,
          skill: d.skill || 'salvaging',
          tier: t.tier !== undefined ? t.tier : 1,
          reqLevel: t.reqLevel !== undefined ? t.reqLevel : 1,
          reqToolTier: t.reqToolTier !== undefined ? t.reqToolTier : 0,
          reqToolName: t.reqToolName !== undefined ? t.reqToolName : '',
          locations: [],
        };
        break;
      }
      if (row) break;
    }
    if (!row) return [];

    // Primary legacy habitat: the legacy biome(s) whose native harvest is
    // exactly this node type. Legacy biomes always exist, so this is one row.
    const biomes = (RS.Biomes && RS.Biomes.list) || [];
    for (let i = 0; i < biomes.length; i++) {
      const b = biomes[i];
      if (b && b.harvest === row.nodeType) {
        row.locations.push({ kind: 'legacy-biome', id: b.id, name: b.name, availability: 'possible' });
      }
    }

    // Installed continent profiles that are gate-legal right now. Each
    // contributing region offers tier 1/2 of its profile harvest plus the
    // secondary herb pocket (world-gen trail pockets are always tier 1).
    // Tier 3 harvests and mismatched node types are never listed.
    const regions = (RS.Regions && RS.Regions.list) || [];
    const runtimeOk = RS.ContinentRuntime && typeof RS.ContinentRuntime.gate === 'function';
    for (let i = 0; i < regions.length; i++) {
      const r = regions[i];
      if (!r || !r.id || !r.continentProfile || !runtimeOk) continue;
      const harvest = (r.continentProfile.biome && r.continentProfile.biome.harvest) || null;
      if (!harvest || !NODE_TYPES[harvest]) continue;
      // Every profile region's trail pockets always carry tier-1 herb alongside
      // the profile harvest (loot.js trailNodeTypes), so herb t1 is universal;
      // the profile harvest itself contributes its tier 1/2 items.
      const primary = harvest === row.nodeType;
      const secondaryHerb = row.nodeType === 'herb' && row.tier === 1;
      if (!primary && !secondaryHerb) continue;
      if (primary && row.tier > 2) continue;
      let gate = null;
      try { gate = RS.ContinentRuntime.gate(r.id); } catch (e) { gate = null; }
      if (!gate || !gate.ok) continue;
      row.locations.push({ kind: 'native-region', id: r.id, name: r.name, availability: 'possible' });
    }
    return row.locations.length ? [row] : [];
  }

  // ---------------------------------------------------- Regional Extra Rolls
  // Item Wiki view of the native regional chest bonus rolls
  // (Regions.list loot.bonus). Only regions whose actual progression gate is
  // open right now are listed, strongest chance first. These rows describe an
  // added extra roll on ordinary regional chest loot — never a per-kill total
  // and never a guarantee — and are evaluated live from the current save so a
  // new discovery or a profile reset never leaves a stale claim.
  function fmtChancePct(chance) {
    return String(Math.round(chance * 10000) / 100) + '%';
  }

  function getRegionalBonusSources(itemId) {
    // Regional bonus rolls award the listed ID directly, without rolling affixes.
    const list = (RS.Regions && RS.Regions.list) || [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const bonus = r && r.loot && r.loot.bonus;
      if (!Array.isArray(bonus)) continue;
      let chance = 0;
      for (let j = 0; j < bonus.length; j++) {
        const b = bonus[j];
        if (b && b.id === itemId && b.chance > chance) chance = b.chance;
      }
      if (chance <= 0) continue;
      if (RS.ContinentRuntime && typeof RS.ContinentRuntime.gate === 'function') {
        const g = RS.ContinentRuntime.gate(r.id);
        if (!g || g.ok !== true) continue;
      }
      out.push({ id: r.id, name: (r && r.name) || r.id, chance: chance });
    }
    out.sort(function (a, b) { return b.chance - a.chance; });
    return out;
  }

  // ----------------------------------------------------------- Kill Tracking
  function getKills(monsterId) {
    let kc = 0;
    if (RS.Save && RS.Save.getBestiaryStats) {
      kc = RS.Save.getBestiaryStats(monsterId).kills || 0;
    }
    if (RS.Save && RS.Save.getBossStats) {
      const bkc = RS.Save.getBossStats(monsterId).kills || 0;
      if (bkc > kc) kc = bkc;
    }
    return kc;
  }

  function unlockStage(monsterId) {
    const kc = getKills(monsterId);
    if (kc <= 0) return 0;
    const def = RS.ENEMY_TYPES && RS.ENEMY_TYPES[monsterId];
    if (def && def.boss) return 2;
    return kc >= STUDY_KILLS ? 2 : 1;
  }

  function recordKill(monsterId, enemyObj) {
    if (!monsterId || !RS.Save || !RS.Save.recordBestiaryKill) return 0;
    const prev = getKills(monsterId);
    const kc = RS.Save.recordBestiaryKill(monsterId);
    const def = RS.ENEMY_TYPES && RS.ENEMY_TYPES[monsterId];
    const name = (def && def.name) || monsterId;
    if (prev === 0 && kc === 1) {
      if (enemyObj && RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat('BESTIARY UNLOCKED: ' + name.toUpperCase(), enemyObj.x, enemyObj.y - 54, '#7ff0b8', 13);
      }
      if (RS.UI && RS.UI.showHint) {
        RS.UI.showHint('Bestiary unlocked: ' + name + ' (press B or Pause → Bestiary to view drops & weaknesses).', 4.5);
      }
    } else if (def && !def.boss && prev < STUDY_KILLS && kc >= STUDY_KILLS) {
      if (enemyObj && RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat('BESTIARY STUDIED: ' + name.toUpperCase(), enemyObj.x, enemyObj.y - 54, '#ffd166', 13);
      }
    }
    return kc;
  }

  function summary() {
    const ids = enemyIds();
    let discovered = 0, studied = 0, totalKills = 0;
    for (let i = 0; i < ids.length; i++) {
      const kc = getKills(ids[i]);
      totalKills += kc;
      const st = unlockStage(ids[i]);
      if (st >= 1) discovered++;
      if (st >= 2) studied++;
    }
    return { discovered: discovered, studied: studied, total: ids.length, totalKills: totalKills };
  }

  // ----------------------------------------------------------- Shared UI Renderer
  const uiState = {
    mode: 'monsters',      // 'monsters' | 'items'
    filter: 'all',
    search: '',
    selectedMonster: null,
    selectedItem: null,
    modalOpen: false,
  };

  function allWikiItems() {
    if (!RS.ITEMS) return [];
    const keys = Object.keys(RS.ITEMS);
    const out = [];
    for (let i = 0; i < keys.length; i++) {
      const def = RS.ITEMS[keys[i]];
      if (!def || def.affix) continue; // skip affix variants; base items represent the wiki entry
      out.push(def);
    }
    const rarOrder = { legendary: 5, epic: 4, rare: 3, uncommon: 2, common: 1 };
    out.sort(function (a, b) {
      const ra = rarOrder[a.rarity] || 0, rb = rarOrder[b.rarity] || 0;
      if (rb !== ra) return rb - ra;
      return (b.value || 0) - (a.value || 0);
    });
    return out;
  }

  function attackStyleLabel(def) {
    if (!def || !def.attack) return 'Melee';
    const k = def.attack.kind || 'melee';
    if (k === 'ranged') return 'Ranged / Magic';
    if (k === 'melee') return 'Melee';
    return k.charAt(0).toUpperCase() + k.slice(1);
  }

  function alchBannerHtml() {
    const lv = magicLevel();
    const okLv = lv >= HIGH_ALCH_LEVEL;
    const bankNats = RS.Save && RS.Save.stashCount ? RS.Save.stashCount(NATURE_RUNE_ID) : 0;
    return '<div class="alch-banner">' +
      '<div class="alch-banner-ico">' + (RS.Items ? RS.Items.icon(NATURE_RUNE_ID) : '') + '</div>' +
      '<div class="alch-banner-info">' +
        '<div class="alch-banner-title">HIGH ALCHEMY <span class="alch-req ' + (okLv ? 'ok' : 'lock') + '">Magic Lv ' + lv + '/' + HIGH_ALCH_LEVEL + '</span></div>' +
        '<div class="alch-banner-sub">Turn items into <strong>60% value in coins</strong> (+' + HIGH_ALCH_XP + ' Magic XP) using <strong>1 Nature Rune</strong>. Cast from Bank details or In-Raid Pack.</div>' +
      '</div>' +
      '<div class="alch-banner-nats"><span>Nature Runes</span><strong>×' + bankNats + '</strong></div>' +
    '</div>';
  }

  function renderMonsterDetailHtml(id) {
    const def = RS.ENEMY_TYPES && RS.ENEMY_TYPES[id];
    if (!def) return '';
    const meta = monsterMeta(id);
    const kc = getKills(id);
    const stage = unlockStage(id);
    const biomes = getMonsterBiomes(id);
    const drops = getMonsterDrops(id);
    const atk = def.attack || {};
    const rankCls = def.raidBoss ? 'raid-boss' : (def.boss ? 'boss' : 'mob');

    let h = '<div class="bst-detail">' +
      '<button type="button" class="mini-btn bst-back" data-bst-back="monsters">← All Monsters</button>' +
      '<div class="bst-dhead ' + rankCls + '">' +
        '<div>' +
          '<div class="bst-dkicker">' + escHtml(meta.category.toUpperCase()) + ' · COMBAT LV ' + meta.combatLv + '</div>' +
          '<h4 class="bst-dname">' + escHtml(def.name) + '</h4>' +
          '<div class="bst-dbiomes">' + biomes.map(escHtml).join(' · ') + '</div>' +
        '</div>' +
        '<div class="bst-dkc"><span>KC</span><strong>' + kc + '</strong></div>' +
      '</div>';

    if (stage === 0) {
      h += '<div class="bst-locked-box">' +
        '<div class="bst-locked-title">UNDISCOVERED MONSTER</div>' +
        '<p>Slay <strong>1 ' + escHtml(def.name) + '</strong> in a raid to unlock its combat stats, weaknesses, and drop table.</p>' +
        '<div class="bst-locked-loc">Found in: <strong>' + biomes.map(escHtml).join(', ') + '</strong></div>' +
      '</div></div>';
      return h;
    }

    h += '<p class="bst-lore">' + escHtml(meta.lore) + '</p>';

    // Stats grid
    h += '<div class="bst-stats">' +
      '<div class="bst-stat"><span>Hitpoints</span><strong>' + (def.hp || 0) + '</strong></div>' +
      '<div class="bst-stat"><span>Max Hit</span><strong>' + (atk.damage || 0) + '</strong></div>' +
      '<div class="bst-stat"><span>Style</span><strong>' + escHtml(attackStyleLabel(def)) + '</strong></div>' +
      '<div class="bst-stat"><span>Speed</span><strong>' + (def.speed || 0) + '</strong></div>' +
      '<div class="bst-stat"><span>Loot Tier</span><strong>T' + (def.lootTier || 1) + '</strong></div>' +
      '<div class="bst-stat"><span>Knock Resist</span><strong>' + Math.round((def.knockResist || 0) * 100) + '%</strong></div>' +
    '</div>';

    // Weaknesses & Resistances
    h += '<div class="bst-affinities">';
    if (meta.weaknesses && meta.weaknesses.length) {
      h += '<div class="bst-aff-row"><span class="bst-aff-lbl">WEAK TO</span>' +
        meta.weaknesses.map(function (w) { return '<span class="bst-pill weak">' + escHtml(w) + '</span>'; }).join('') +
      '</div>';
    }
    if (meta.resistances && meta.resistances.length) {
      h += '<div class="bst-aff-row"><span class="bst-aff-lbl">RESISTS</span>' +
        meta.resistances.map(function (r) { return '<span class="bst-pill resist">' + escHtml(r) + '</span>'; }).join('') +
      '</div>';
    }
    h += '</div>';

    h += '<div class="bst-tip"><strong>Tactical Tip:</strong> ' + escHtml(meta.tip) + '</div>';

    // Drop table
    h += '<div class="bst-sec-head">' +
      '<span>DROP TABLE (' + drops.length + ' ITEMS)</span>' +
      '<span>' + (stage >= 2 ? 'FULL ODDS UNLOCKED' : 'SLAY ' + (STUDY_KILLS - kc) + ' MORE FOR RARE ODDS') + '</span>' +
    '</div>';

    h += '<div class="bst-drops">';
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      const locked = stage < d.minStage;
      const rc = (RS.RARITY && RS.RARITY[d.def.rarity]) || { color: '#d8d1bf' };
      if (locked) {
        h += '<div class="bst-drop-row locked">' +
          '<div class="bst-drop-ico">?</div>' +
          '<div class="bst-drop-info"><div class="bst-drop-name">??? (' + escHtml((d.def.rarity || 'rare').toUpperCase()) + ' DROP)</div><div class="bst-drop-sub">Slay ' + STUDY_KILLS + ' total to reveal</div></div>' +
          '<div class="bst-drop-odds">LOCKED</div>' +
        '</div>';
      } else {
        h += '<button type="button" class="bst-drop-row r-' + escHtml(d.def.rarity || 'common') + '" data-bst-item="' + escHtml(d.id) + '">' +
          '<div class="bst-drop-ico">' + RS.Items.icon(d.id) + '</div>' +
          '<div class="bst-drop-info">' +
            '<div class="bst-drop-name" style="color:' + rc.color + '">' + escHtml(d.def.name) + (d.isUnique ? ' <span class="bst-uniq">UNIQUE</span>' : '') + '</div>' +
            '<div class="bst-drop-sub">' + escHtml(d.source) + (d.alchVal > 0 ? ' · Alch ' + RS.Items.fmtValue(d.alchVal) : '') + '</div>' +
          '</div>' +
          '<div class="bst-drop-odds"><strong>' + escHtml(d.oddsText) + '</strong><span>' + escHtml(d.pctText) + '</span></div>' +
        '</button>';
      }
    }
    h += '</div></div>';
    return h;
  }

  function renderItemDetailHtml(itemId) {
    const def = RS.ITEMS && RS.ITEMS[itemId];
    if (!def) return '';
    const rc = (RS.RARITY && RS.RARITY[def.rarity]) || { name: 'Common', color: '#d8d1bf' };
    const alch = alchValue(def);
    const natVal = (RS.ITEMS && RS.ITEMS[NATURE_RUNE_ID] && RS.ITEMS[NATURE_RUNE_ID].value) || 95;
    const net = alch > 0 ? alch - natVal : 0;
    const src = getItemSources(itemId);
    const stats = RS.Items && RS.Items.stats ? RS.Items.stats(def) : [];

    let h = '<div class="bst-detail">' +
      '<button type="button" class="mini-btn bst-back" data-bst-back="items">← All Items</button>' +
      '<div class="bst-ihead r-' + escHtml(def.rarity || 'common') + '">' +
        '<div class="bst-iico">' + RS.Items.icon(def.id) + '</div>' +
        '<div class="bst-iinfo">' +
          '<div class="bst-dkicker" style="color:' + rc.color + '">' + escHtml(rc.name.toUpperCase()) + ' · ' + escHtml(RS.Items.catLabel(def).toUpperCase()) + '</div>' +
          '<h4 class="bst-dname">' + escHtml(def.name) + '</h4>' +
          '<div class="bst-dbiomes">' + escHtml(RS.Items.summary(def)) + '</div>' +
        '</div>' +
      '</div>';

    if (def.desc) h += '<p class="bst-lore">' + escHtml(def.desc) + '</p>';

    // Value & High Alchemy box
    h += '<div class="bst-stats">' +
      '<div class="bst-stat"><span>Base Value</span><strong>' + RS.Items.fmtValue(def.value || 0) + '</strong></div>' +
      '<div class="bst-stat"><span>High Alch</span><strong class="alch-gold">' + (alch > 0 ? RS.Items.fmtValue(alch) : 'Not alchable') + '</strong></div>' +
      '<div class="bst-stat"><span>Weight</span><strong>' + RS.Items.fmtWeight(def.weight || 0) + '</strong></div>' +
      '<div class="bst-stat"><span>Alch vs Rune</span><strong class="' + (alch > 0 ? (net >= 0 ? 'alch-pos' : 'alch-neg') : '') + '">' + (alch > 0 ? ((net >= 0 ? '+' : '') + net + ' gp') : '—') + '</strong></div>' +
    '</div>';

    if (stats.length) {
      h += '<div class="bst-item-stats">';
      for (let i = 0; i < stats.length; i++) {
        h += '<div class="bst-is-row"><span>' + escHtml(stats[i][0]) + '</span><strong>' + escHtml(stats[i][1]) + '</strong></div>';
      }
      h += '</div>';
    }

    // Monster drop sources
    h += '<div class="bst-sec-head"><span>DROPPED BY MONSTERS (' + src.monsters.length + ')</span><span>PER-KILL ODDS</span></div>';
    if (!src.monsters.length) {
      h += '<div class="bst-empty-sub">Not dropped directly by monsters.</div>';
    } else {
      h += '<div class="bst-drops">';
      for (let i = 0; i < src.monsters.length; i++) {
        const m = src.monsters[i];
        const kc = getKills(m.monsterId);
        const st = unlockStage(m.monsterId);
        const tag = m.isRaidBoss ? 'RAID BOSS' : (m.isBoss ? 'BOSS' : 'MONSTER');
        h += '<button type="button" class="bst-drop-row ' + (st > 0 ? '' : 'unseen-src') + '" data-bst-monster="' + escHtml(m.monsterId) + '">' +
          '<div class="bst-drop-info">' +
            '<div class="bst-drop-name">' + escHtml(m.monsterName) + ' <span class="bst-mtag">' + tag + '</span>' + (m.isUnique ? ' <span class="bst-uniq">UNIQUE</span>' : '') + '</div>' +
            '<div class="bst-drop-sub">' + escHtml(m.source) + ' · KC ' + kc + '</div>' +
          '</div>' +
          '<div class="bst-drop-odds"><strong>' + escHtml(m.oddsText) + '</strong><span>' + escHtml(m.pctText) + '</span></div>' +
        '</button>';
      }
      h += '</div>';
    }

    // Regional extra-roll bonus sources (gate-legal only, strongest first)
    const regional = getRegionalBonusSources(itemId);
    if (regional.length) {
      h += '<div class="bst-sec-head"><span>REGIONAL BONUS · EXTRA ROLL</span><span>EXTRA CHEST CHANCE</span></div>';
      h += '<div class="bst-drops">';
      for (let i = 0; i < regional.length; i++) {
        const rg = regional[i];
        h += '<div class="bst-drop-row bst-regional-row" data-regional-source="' + escHtml(rg.id) + '">' +
          '<div class="bst-drop-info">' +
            '<div class="bst-drop-name">' + escHtml(rg.name) + ' <span class="bst-mtag">REGION</span></div>' +
            '<div class="bst-drop-sub">Extra bonus roll on regional chests — added chance on top of normal loot, not a guarantee</div>' +
          '</div>' +
          '<div class="bst-drop-odds"><strong>' + escHtml(fmtChancePct(rg.chance)) + '</strong><span>EXTRA ROLL</span></div>' +
        '</div>';
      }
      h += '</div>';
    }

    // Native gathering sources — derived live from the actual node/biome/
    // region definitions; possible only, never guaranteed, gates re-read now.
    const gathering = src.gathering || [];
    if (gathering.length) {
      for (let gi = 0; gi < gathering.length; gi++) {
        const gs = gathering[gi];
        const skillName = gs.skill ? gs.skill.charAt(0).toUpperCase() + gs.skill.slice(1) : 'Gathering';
        const toolTxt = gs.reqToolName
          ? 'Lv ' + gs.reqLevel + ' · requires ' + gs.reqToolName
          : 'Lv ' + gs.reqLevel + ' · no tool required';
        h += '<div class="bst-sec-head"><span>GATHERING SOURCES</span><span>' + escHtml(skillName) + ' · TIER ' + gs.tier + '</span></div>';
        h += '<div class="bst-drops">';
        h += '<div class="bst-drop-row" data-gathering-source="' + escHtml(gs.itemId) + '">' +
          '<div class="bst-drop-info">' +
            '<div class="bst-drop-name">' + escHtml(gs.nodeName) + ' <span class="bst-mtag">NODE</span></div>' +
            '<div class="bst-drop-sub">' + escHtml(skillName) + ' — ' + escHtml(toolTxt) + '</div>' +
          '</div>' +
          '<div class="bst-drop-odds"><strong>possible</strong><span>AVAILABILITY</span></div>' +
        '</div>';
        h += '<div class="bst-other-srcs">';
        for (let li = 0; li < gs.locations.length; li++) {
          const loc = gs.locations[li];
          h += '<span class="bst-pill" data-gathering-location="' + escHtml(loc.id) + '" data-gathering-availability="' + escHtml(loc.availability) + '">' +
            escHtml(loc.name) + ' · ' + escHtml(loc.availability) + '</span>';
        }
        h += '</div>';
        h += '<div class="bst-empty-sub">Availability varies by world seed and by which continents your save has unlocked — a listed source is a possible place to gather this item, never a guarantee. Skill level and tool requirements are separate from region access; no coordinates are shown.</div>';
        h += '</div>';
      }
    }

    // Chests & Crafting
    if (src.chests.length || src.recipes.length) {
      h += '<div class="bst-sec-head"><span>OTHER SOURCES</span><span>CHESTS &amp; CRAFTING</span></div><div class="bst-other-srcs">';
      for (let i = 0; i < src.chests.length; i++) {
        h += '<span class="bst-pill chest">' + escHtml(src.chests[i]) + '</span>';
      }
      for (let i = 0; i < src.recipes.length; i++) {
        const r = src.recipes[i];
        let reqTxt = '';
        if (typeof r.req === 'number') reqTxt = ' Lv ' + r.req;
        else if (r.req && typeof r.req === 'object') {
          const rk = Object.keys(r.req);
          if (rk.length) reqTxt = ' Lv ' + r.req[rk[0]];
        }
        h += '<span class="bst-pill craft">Craftable (' + escHtml((r.cat || 'Workbench').toUpperCase()) + reqTxt + ')</span>';
      }
      h += '</div>';
    }

    h += '</div>';
    return h;
  }

  function renderMonstersListHtml() {
    const ids = enemyIds();
    const q = uiState.search.trim().toLowerCase();
    const f = uiState.filter;
    let cards = '';
    let shown = 0;

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const def = RS.ENEMY_TYPES[id];
      const meta = monsterMeta(id);
      const kc = getKills(id);
      const stage = unlockStage(id);
      const biomes = getMonsterBiomes(id);

      if (f === 'unlocked' && stage === 0) continue;
      if (f === 'locked' && stage > 0) continue;
      if (f === 'bosses' && !def.boss) continue;
      if (q) {
        const hay = (def.name + ' ' + meta.category + ' ' + biomes.join(' ') + ' ' + (stage > 0 ? meta.weaknesses.join(' ') : '')).toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }

      shown++;
      const cls = 'bst-mcard' + (stage === 0 ? ' locked' : (stage >= 2 ? ' studied' : ' seen')) + (def.raidBoss ? ' raid-boss' : (def.boss ? ' boss' : ''));
      const stageBadge = stage >= 2 ? 'STUDIED' : (stage === 1 ? 'UNLOCKED' : 'UNSEEN');
      cards += '<button type="button" class="' + cls + '" data-bst-monster="' + escHtml(id) + '">' +
        '<div class="bst-mc-top">' +
          '<span class="bst-mc-cat">' + escHtml(meta.category) + ' · Lv ' + meta.combatLv + '</span>' +
          '<span class="bst-mc-badge">' + stageBadge + '</span>' +
        '</div>' +
        '<div class="bst-mc-name">' + escHtml(def.name) + '</div>' +
        '<div class="bst-mc-loc">' + escHtml(biomes.slice(0, 2).join(' · ')) + '</div>' +
        '<div class="bst-mc-foot">' +
          (stage > 0
            ? '<span>HP ' + def.hp + ' · T' + (def.lootTier || 1) + '</span>' +
              '<span class="bst-mc-weak">' + (meta.weaknesses[0] ? 'Weak: ' + escHtml(meta.weaknesses[0]) : '') + '</span>'
            : '<span>Slay 1 to unlock stats &amp; drops</span>') +
          '<strong>KC ' + kc + '</strong>' +
        '</div>' +
      '</button>';
    }

    if (!shown) cards = '<div class="bst-empty-sub">No monsters match your filter.</div>';
    return '<div class="bst-mgrid">' + cards + '</div>';
  }

  function renderItemsListHtml() {
    const items = allWikiItems();
    const q = uiState.search.trim().toLowerCase();
    const f = uiState.filter;
    let rows = '';
    let shown = 0;

    for (let i = 0; i < items.length; i++) {
      const def = items[i];
      const bcat = RS.Items.bankCategory ? RS.Items.bankCategory(def) : def.cat;
      if (f === 'weapon' && bcat !== 'weapon') continue;
      if (f === 'armor' && bcat !== 'armor') continue;
      if (f === 'magic' && bcat !== 'magic') continue;
      if (f === 'consumable' && bcat !== 'consumable') continue;
      if (f === 'material' && bcat !== 'material' && bcat !== 'valuable') continue;
      if (q) {
        const hay = (def.name + ' ' + (def.desc || '') + ' ' + (def.tier || '') + ' ' + def.cat).toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }
      shown++;
      const alch = alchValue(def);
      const src = getItemSources(def.id);
      const rc = (RS.RARITY && RS.RARITY[def.rarity]) || { color: '#d8d1bf' };
      rows += '<button type="button" class="bst-drop-row r-' + escHtml(def.rarity || 'common') + '" data-bst-item="' + escHtml(def.id) + '">' +
        '<div class="bst-drop-ico">' + RS.Items.icon(def.id) + '</div>' +
        '<div class="bst-drop-info">' +
          '<div class="bst-drop-name" style="color:' + rc.color + '">' + escHtml(def.name) + '</div>' +
          '<div class="bst-drop-sub">' + escHtml(RS.Items.catLabel(def)) + ' · ' + src.monsters.length + ' monster source' + (src.monsters.length === 1 ? '' : 's') + '</div>' +
        '</div>' +
        '<div class="bst-drop-odds"><strong>' + (alch > 0 ? RS.Items.fmtValue(alch) : '—') + '</strong><span>' + (alch > 0 ? 'High Alch' : 'No Alch') + '</span></div>' +
      '</button>';
    }

    if (!shown) rows = '<div class="bst-empty-sub">No items match your search.</div>';
    return '<div class="bst-drops">' + rows + '</div>';
  }

  function renderInto(container) {
    if (!container) return;
    const sum = summary();
    const isMonsters = uiState.mode === 'monsters';
    const filters = isMonsters
      ? [['all', 'All (' + sum.total + ')'], ['unlocked', 'Unlocked (' + sum.discovered + ')'], ['locked', 'Unseen'], ['bosses', 'Bosses']]
      : [['all', 'All'], ['weapon', 'Weapons'], ['armor', 'Armour'], ['magic', 'Runes & Ammo'], ['consumable', 'Consumables'], ['material', 'Materials']];

    let h = alchBannerHtml();
    h += '<div class="bst-toolbar">' +
      '<div class="bst-modes">' +
        '<button type="button" class="bst-mode-btn' + (isMonsters ? ' active' : '') + '" data-bst-mode="monsters">MONSTERS <small>' + sum.discovered + '/' + sum.total + '</small></button>' +
        '<button type="button" class="bst-mode-btn' + (!isMonsters ? ' active' : '') + '" data-bst-mode="items">ITEMS WIKI</button>' +
      '</div>' +
      '<input type="search" class="bst-search" data-bst-search placeholder="' + (isMonsters ? 'Search monsters, biomes, weaknesses…' : 'Search items for drop odds & alch…') + '" value="' + escHtml(uiState.search) + '" autocomplete="off" spellcheck="false" />' +
    '</div>';

    if (!uiState.selectedMonster && !uiState.selectedItem) {
      h += '<div class="bst-filters">';
      for (let i = 0; i < filters.length; i++) {
        h += '<button type="button" class="bst-flt' + (uiState.filter === filters[i][0] ? ' active' : '') + '" data-bst-filter="' + filters[i][0] + '">' + filters[i][1] + '</button>';
      }
      h += '</div>';
    }

    if (uiState.selectedMonster) h += renderMonsterDetailHtml(uiState.selectedMonster);
    else if (uiState.selectedItem) h += renderItemDetailHtml(uiState.selectedItem);
    else if (isMonsters) h += renderMonstersListHtml();
    else h += renderItemsListHtml();

    container.innerHTML = h;
  }

  function renderHomePanel() {
    const sum = summary();
    const tabCount = document.getElementById('bestiary-tab-count');
    if (tabCount) tabCount.textContent = sum.discovered + '/' + sum.total;
    const headTag = document.getElementById('bestiary-progress-tag');
    if (headTag) headTag.textContent = sum.discovered + '/' + sum.total + ' UNLOCKED · ' + sum.studied + ' STUDIED';
    const body = document.getElementById('bestiary-body');
    if (body) renderInto(body);
  }

  function renderModal() {
    const body = document.getElementById('bestiary-modal-body');
    if (body) renderInto(body);
  }

  function refreshActiveViews() {
    renderHomePanel();
    if (uiState.modalOpen) renderModal();
  }

  function bindContainer(container) {
    if (!container || container._bstBound) return;
    container._bstBound = true;
    container.addEventListener('click', function (e) {
      const modeBtn = e.target.closest ? e.target.closest('[data-bst-mode]') : null;
      if (modeBtn) {
        uiState.mode = modeBtn.getAttribute('data-bst-mode');
        uiState.filter = 'all';
        uiState.selectedMonster = null;
        uiState.selectedItem = null;
        if (RS.Audio) RS.Audio.click();
        refreshActiveViews();
        return;
      }
      const fltBtn = e.target.closest ? e.target.closest('[data-bst-filter]') : null;
      if (fltBtn) {
        uiState.filter = fltBtn.getAttribute('data-bst-filter');
        if (RS.Audio) RS.Audio.click();
        refreshActiveViews();
        return;
      }
      const backBtn = e.target.closest ? e.target.closest('[data-bst-back]') : null;
      if (backBtn) {
        uiState.mode = backBtn.getAttribute('data-bst-back') || 'monsters';
        uiState.selectedMonster = null;
        uiState.selectedItem = null;
        if (RS.Audio) RS.Audio.click();
        refreshActiveViews();
        return;
      }
      const mBtn = e.target.closest ? e.target.closest('[data-bst-monster]') : null;
      if (mBtn) {
        uiState.mode = 'monsters';
        uiState.selectedMonster = mBtn.getAttribute('data-bst-monster');
        uiState.selectedItem = null;
        if (RS.Audio) RS.Audio.click();
        refreshActiveViews();
        return;
      }
      const iBtn = e.target.closest ? e.target.closest('[data-bst-item]') : null;
      if (iBtn) {
        uiState.mode = 'items';
        uiState.selectedItem = iBtn.getAttribute('data-bst-item');
        uiState.selectedMonster = null;
        if (RS.Audio) RS.Audio.click();
        refreshActiveViews();
        return;
      }
    });
    container.addEventListener('input', function (e) {
      if (e.target && e.target.matches && e.target.matches('[data-bst-search]')) {
        uiState.search = e.target.value || '';
        uiState.selectedMonster = null;
        uiState.selectedItem = null;
        const pos = e.target.selectionStart;
        refreshActiveViews();
        const fresh = container.querySelector('[data-bst-search]');
        if (fresh) {
          fresh.focus();
          if (typeof pos === 'number') fresh.setSelectionRange(pos, pos);
        }
      }
    });
  }

  function openBestiaryModal(opts) {
    opts = opts || {};
    if (opts.mode) uiState.mode = opts.mode;
    if (opts.monsterId) { uiState.mode = 'monsters'; uiState.selectedMonster = opts.monsterId; uiState.selectedItem = null; }
    else if (opts.itemId) { uiState.mode = 'items'; uiState.selectedItem = opts.itemId; uiState.selectedMonster = null; }
    const modal = document.getElementById('bestiary-modal');
    if (!modal) return;
    uiState.modalOpen = true;
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    renderModal();
    if (RS.Audio) RS.Audio.uiOpen();
  }

  function closeBestiaryModal() {
    if (!uiState.modalOpen) return;
    const modal = document.getElementById('bestiary-modal');
    uiState.modalOpen = false;
    if (modal) {
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
    }
    if (RS.Audio) RS.Audio.uiClose();
  }

  function openItemWiki(itemId) {
    if (RS.Home && RS.Home.isOpen && RS.Home.isOpen() && RS.Home.openBestiaryItem) {
      uiState.mode = 'items';
      uiState.selectedItem = itemId;
      uiState.selectedMonster = null;
      RS.Home.openBestiaryItem(itemId);
      renderHomePanel();
      return;
    }
    openBestiaryModal({ itemId: itemId });
  }

  function init() {
    bindContainer(document.getElementById('bestiary-body'));
    bindContainer(document.getElementById('bestiary-modal-body'));
    const closeBtn = document.getElementById('bestiary-modal-close');
    const modal = document.getElementById('bestiary-modal');
    if (closeBtn) closeBtn.addEventListener('click', closeBestiaryModal);
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeBestiaryModal();
      });
    }
    window.addEventListener('keydown', function (e) {
      if (e.code === 'Escape' && uiState.modalOpen) {
        e.preventDefault();
        closeBestiaryModal();
        return;
      }
      if (e.code === 'KeyB' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = document.activeElement && document.activeElement.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (RS.Home && RS.Home.isOpen && RS.Home.isOpen()) return;
        if (RS.Pause && RS.Pause.canOpen && RS.Pause.canOpen()) {
          e.preventDefault();
          if (uiState.modalOpen) closeBestiaryModal();
          else openBestiaryModal();
        }
      }
    });
  }

  RS.Alchemy = {
    HIGH_ALCH_LEVEL: HIGH_ALCH_LEVEL,
    HIGH_ALCH_XP: HIGH_ALCH_XP,
    NATURE_RUNE_ID: NATURE_RUNE_ID,
    ALCH_RATE: ALCH_RATE,
    STUDY_KILLS: STUDY_KILLS,
    alchValue: alchValue,
    canAlchItem: canAlchItem,
    checkAlchHome: checkAlchHome,
    castHomeAlch: castHomeAlch,
    checkAlchRaid: checkAlchRaid,
    castRaidAlch: castRaidAlch,
    recordKill: recordKill,
    getKills: getKills,
    unlockStage: unlockStage,
    summary: summary,
    getMonsterBiomes: getMonsterBiomes,
    getMonsterDrops: getMonsterDrops,
    getItemSources: getItemSources,
    getRegionalBonusSources: getRegionalBonusSources,
    renderHomePanel: renderHomePanel,
    openBestiaryModal: openBestiaryModal,
    closeBestiaryModal: closeBestiaryModal,
    openItemWiki: openItemWiki,
    isModalOpen: function () { return uiState.modalOpen; },
    init: init,
  };
})();


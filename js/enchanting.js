// Raidscape — Step 26: Gear Enchanting (+1 to +10), Arc Raiders-style Crafting Blueprints,
// Skill Milestone Perks (Lv 50 / 75 / 99) and OSRS-style Lv 99 Skillcapes with Emotes.
(function () {
  const RS = window.RS = window.RS || {};
  const ITEMS = RS.ITEMS = RS.ITEMS || {};

  // =========================================================================
  // 1. GEAR ENCHANTING (+1 to +10)
  // =========================================================================
  const MAX_ENCHANT = 10;

  // Each tier defines upgrade from (level-1) -> level.
  const ENCHANT_TIERS = [
    null,
    { level: 1,  chance: 1.00, failPenalty: 'none',      coins: 120,  mats: [{ id: 'ether', n: 2 }, { id: 'scrap_metal', n: 2 }] },
    { level: 2,  chance: 0.95, failPenalty: 'mats',      coins: 260,  mats: [{ id: 'ether', n: 3 }, { id: 'wiring', n: 2 }] },
    { level: 3,  chance: 0.90, failPenalty: 'mats',      coins: 480,  mats: [{ id: 'ether', n: 4 }, { id: 'alloy_plate', n: 1 }] },
    { level: 4,  chance: 0.78, failPenalty: 'mats',      coins: 820,  mats: [{ id: 'ether', n: 5 }, { id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 1 }] },
    { level: 5,  chance: 0.66, failPenalty: 'downgrade', coins: 1300, mats: [{ id: 'ether', n: 6 }, { id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 2 }] },
    { level: 6,  chance: 0.55, failPenalty: 'downgrade', coins: 2000, mats: [{ id: 'ether', n: 7 }, { id: 'alloy_plate', n: 3 }, { id: 'coolant', n: 1 }] },
    { level: 7,  chance: 0.44, failPenalty: 'downgrade', coins: 3000, mats: [{ id: 'soul_gem', n: 1 }, { id: 'alloy_plate', n: 3 }, { id: 'coolant', n: 2 }] },
    { level: 8,  chance: 0.34, failPenalty: 'downgrade', coins: 4400, mats: [{ id: 'soul_gem', n: 1 }, { id: 'rare_core', n: 1 }, { id: 'coolant', n: 2 }] },
    { level: 9,  chance: 0.25, failPenalty: 'downgrade', coins: 6200, mats: [{ id: 'soul_gem', n: 2 }, { id: 'rare_core', n: 1 }, { id: 'circuit', n: 4 }] },
    { level: 10, chance: 0.18, failPenalty: 'downgrade', coins: 9000, mats: [{ id: 'soul_gem', n: 2 }, { id: 'rare_core', n: 2 }, { id: 'coolant', n: 3 }] },
  ];

  function isEnchantable(def) {
    if (typeof def === 'string') def = ITEMS[def];
    if (!def) return false;
    return (def.cat === 'weapon' || def.cat === 'armor') && !def.isBlueprint;
  }

  function getLevel(itemId) {
    if (!itemId || !RS.Save || !RS.Save.getEnchantLevel) return 0;
    return Math.max(0, Math.min(MAX_ENCHANT, RS.Save.getEnchantLevel(itemId) || 0));
  }

  function setLevel(itemId, lv, skipSave) {
    if (!itemId || !RS.Save || !RS.Save.setEnchantLevel) return;
    RS.Save.setEnchantLevel(itemId, Math.max(0, Math.min(MAX_ENCHANT, Math.floor(lv || 0))), skipSave);
  }

  function weaponDamageMul(itemId) {
    const lv = getLevel(itemId);
    return lv > 0 ? 1 + lv * 0.06 : 1;
  }

  function weaponSpeedMul(itemId) {
    const lv = getLevel(itemId);
    return lv > 0 ? 1 + lv * 0.015 : 1;
  }

  function weaponCritBonus(itemId) {
    const lv = getLevel(itemId);
    if (lv >= 10) return 0.04;
    if (lv >= 7) return 0.025;
    if (lv >= 5) return 0.015;
    return 0;
  }

  function valueMul(itemId) {
    const lv = getLevel(itemId);
    return lv > 0 ? 1 + lv * 0.12 : 1;
  }

  function labelWithEnchant(def) {
    if (typeof def === 'string') def = ITEMS[def];
    if (!def) return '';
    const lv = getLevel(def.id);
    return lv > 0 ? def.name + ' +' + lv : def.name;
  }

  // Called by RS.Equipment.aggregate to add worn gear enchant bonuses + skill milestone bonuses.
  function applyGearEnchantStats(stats, pieces) {
    if (!stats || !pieces) return 0;
    let extraValue = 0;
    for (const slot in pieces) {
      const def = pieces[slot];
      if (!def || !isEnchantable(def)) continue;
      const lv = getLevel(def.id);
      if (lv <= 0) continue;
      extraValue += Math.round((def.value || 0) * lv * 0.12);
      if (def.cat === 'weapon') {
        const crit = weaponCritBonus(def.id);
        if (crit > 0) stats.critChance = (stats.critChance || 0) + crit;
        const spd = lv * 0.015;
        if (def.kind === 'melee') stats.meleeSpeedMul = (stats.meleeSpeedMul || 0) + spd;
        else if (def.kind === 'ranged') stats.rangedSpeedMul = (stats.rangedSpeedMul || 0) + spd;
        else stats.magicSpeedMul = (stats.magicSpeedMul || 0) + spd;
      } else if (def.cat === 'armor') {
        const hpBase = def.bonusHp || 0;
        const hpAdd = hpBase > 0 ? Math.max(lv * 3, Math.round(hpBase * lv * 0.07)) : lv * 3;
        stats.bonusHp = (stats.bonusHp || 0) + hpAdd;
        const drAdd = Math.round(lv * 0.005 * 1000) / 1000;
        stats.dr = (stats.dr || 0) + drAdd;
        if (def.manaBonus > 0) {
          stats.manaBonus = (stats.manaBonus || 0) + Math.max(lv * 2, Math.round(def.manaBonus * lv * 0.07));
        }
        if (def.meleeDamageMul > 0) stats.meleeDamageMul = (stats.meleeDamageMul || 0) + def.meleeDamageMul * lv * 0.08;
        if (def.magicDamageMul > 0) stats.magicDamageMul = (stats.magicDamageMul || 0) + def.magicDamageMul * lv * 0.08;
        if (def.rangedDamageMul > 0) stats.rangedDamageMul = (stats.rangedDamageMul || 0) + def.rangedDamageMul * lv * 0.08;
        if (lv >= 5) stats.critChance = (stats.critChance || 0) + (lv >= 10 ? 0.015 : 0.005);
      }
    }
    // Also fold passive skill milestone combat/defence/agility perks into aggregated stats.
    const perks = getPerks();
    if (perks.bonusHp) stats.bonusHp = (stats.bonusHp || 0) + perks.bonusHp;
    if (perks.dr) stats.dr = (stats.dr || 0) + perks.dr;
    if (perks.meleeDamageMul) stats.meleeDamageMul = (stats.meleeDamageMul || 0) + perks.meleeDamageMul;
    if (perks.magicDamageMul) stats.magicDamageMul = (stats.magicDamageMul || 0) + perks.magicDamageMul;
    if (perks.rangedDamageMul) stats.rangedDamageMul = (stats.rangedDamageMul || 0) + perks.rangedDamageMul;
    if (perks.meleeAccuracy) stats.meleeAccuracy = (stats.meleeAccuracy || 0) + perks.meleeAccuracy;
    if (perks.meleeSpeedMul) stats.meleeSpeedMul = (stats.meleeSpeedMul || 0) + perks.meleeSpeedMul;
    if (perks.rangedSpeedMul) stats.rangedSpeedMul = (stats.rangedSpeedMul || 0) + perks.rangedSpeedMul;
    if (perks.critChance) stats.critChance = (stats.critChance || 0) + perks.critChance;
    if (perks.critMult) stats.critMult = (stats.critMult || 0) + perks.critMult;
    // Style-typed mastery crit (Precision Edge / Eagle Eye / Titan's Might) stays
    // in its own fields so combat can credit only the advertised combat style;
    // ordinary gear critChance/critMult above remain fully generic.
    if (perks.meleeCritChance) stats.meleeCritChance = (stats.meleeCritChance || 0) + perks.meleeCritChance;
    if (perks.rangedCritChance) stats.rangedCritChance = (stats.rangedCritChance || 0) + perks.rangedCritChance;
    if (perks.meleeCritMult) stats.meleeCritMult = (stats.meleeCritMult || 0) + perks.meleeCritMult;
    if (perks.manaCostReduction) stats.manaCostReduction = (stats.manaCostReduction || 0) + perks.manaCostReduction;
    if (perks.moveSpeedMul) stats.moveSpeedMul = (stats.moveSpeedMul || 0) + perks.moveSpeedMul;
    return extraValue;
  }

  function getRequirements(itemId, opts) {
    const wantWard = !!(opts && opts.ward);
    const def = ITEMS[itemId];
    if (!def || !isEnchantable(def)) {
      return { ok: false, maxed: false, ward: wantWard, wardEligible: false, reason: 'Item cannot be enchanted' };
    }
    const cur = getLevel(itemId);
    if (cur >= MAX_ENCHANT) {
      return { ok: false, maxed: true, current: cur, next: cur, reason: 'Max enchantment (+10) reached' };
    }
    const next = cur + 1;
    const tier = ENCHANT_TIERS[next];
    const perks = getPerks();
    const smithingBonus = perks.enchantChanceBonus || 0;
    const chance = Math.min(1, Math.round((tier.chance + smithingBonus) * 1000) / 1000);
    // Runic Assurance (Bind Rare Core) is only meaningful where the native
    // failure penalty is a downgrade and the attempt can actually fail.
    const wardEligible = tier.failPenalty === 'downgrade' && chance < 1;
    if (wantWard && !wardEligible) {
      return {
        ok: false, maxed: false, current: cur, next: next,
        ward: true, wardEligible: false,
        reason: 'Runic Ward only binds to risky enchantments that can downgrade',
      };
    }
    const coinMul = 1 - (perks.enchantCoinDiscount || 0);
    const matMul = 1 - (perks.enchantMatDiscount || 0);
    const coins = Math.max(10, Math.round(tier.coins * coinMul));
    const haveCoins = RS.Save ? RS.Save.stashCount('coins') : 0;

    const mats = [];
    let missingMat = null;
    for (let i = 0; i < tier.mats.length; i++) {
      const m = tier.mats[i];
      const need = Math.max(1, Math.round(m.n * matMul));
      const have = RS.Save ? RS.Save.stashCountAny(m.id) : 0;
      const mdef = ITEMS[m.id];
      const ok = have >= need;
      if (!ok && !missingMat) missingMat = { name: mdef ? mdef.name : m.id, short: need - have };
      mats.push({ id: m.id, name: mdef ? mdef.name : m.id, need: need, have: have, ok: ok });
    }

    // Ward core: one combined rare_core row per attempt. The added core is
    // never perk-discounted — it is appended (or +1 onto an existing
    // rare_core recipe row) AFTER any material-discount rounding.
    if (wantWard) {
      let rcRow = null;
      for (let i = 0; i < mats.length; i++) {
        if (mats[i].id === 'rare_core') { rcRow = mats[i]; break; }
      }
      if (rcRow) {
        rcRow.need += 1;
        rcRow.ok = rcRow.have >= rcRow.need;
        if (!rcRow.ok && !missingMat) missingMat = { name: rcRow.name, short: rcRow.need - rcRow.have };
      } else {
        const rcdef = ITEMS['rare_core'];
        const have = RS.Save ? RS.Save.stashCountAny('rare_core') : 0;
        const ok = have >= 1;
        if (!ok && !missingMat) missingMat = { name: rcdef ? rcdef.name : 'Rare Core', short: 1 - have };
        mats.push({ id: 'rare_core', name: rcdef ? rcdef.name : 'Rare Core', need: 1, have: have, ok: ok });
      }
    }

    const coinsOk = haveCoins >= coins;
    const canAfford = coinsOk && !missingMat;
    let reason = '';
    if (!coinsOk) reason = 'Need ' + (coins - haveCoins) + ' more gp';
    else if (missingMat) reason = 'Need ' + missingMat.short + ' more ' + missingMat.name;

    let failLabel = 'Safe — 100% success';
    if (chance < 1) {
      if (tier.failPenalty === 'downgrade') failLabel = 'On fail: loses materials & drops -1 level';
      else failLabel = 'On fail: loses materials (level kept)';
    }

    return {
      ok: canAfford,
      maxed: false,
      current: cur,
      next: next,
      baseChance: tier.chance,
      smithingBonus: smithingBonus,
      chance: chance,
      failPenalty: tier.failPenalty,
      failLabel: failLabel,
      coins: coins,
      haveCoins: haveCoins,
      coinsOk: coinsOk,
      mats: mats,
      canAfford: canAfford,
      reason: reason,
      ward: wantWard,
      wardEligible: wardEligible,
      wardFailLabel: wantWard
        ? 'Warded: on fail — bound Rare Core spent, materials lost, level KEPT (no downgrade)'
        : null,
    };
  }

  function enchant(itemId, opts) {
    const wantWard = !!(opts && opts.ward);
    const req = getRequirements(itemId, wantWard ? { ward: true } : undefined);
    if (!req.ok) return { ok: false, reason: req.reason || 'Cannot enchant' };
    // Durable transaction (same contract as quest turn-in / crafting): the
    // coin + material debits, the success/downgrade roll, the tier mutation
    // and the split skill XP all stage in memory inside one Save.tx* window,
    // autosaves are deferred, and the single txCommit write is the only
    // observable durable outcome. On any debit refusal, throw or storage
    // failure txAbort() restores the exact pre-enchant profile (stack
    // identity/order, coins, mats, tier, XP), so a retry after recovery
    // commits exactly once — no partial spend, no duplicate grant, and no
    // ok:true before the durable outcome is known.
    const S = RS.Save;
    if (!S || typeof S.txBegin !== 'function' || typeof S.txCommit !== 'function' || typeof S.txAbort !== 'function') {
      return { ok: false, reason: 'Save unavailable — cannot enchant' };
    }
    S.txBegin();
    let roll, success, newLv, downgraded, xp;
    try {
      // Immutable expectation captured BEFORE any mutable debit: total
      // rare_core cost this attempt must actually remove from the bank.
      const coresBefore = req.ward ? S.stashCountAny('rare_core') : 0;
      let rcNeed = 0;
      if (req.ward) {
        for (let i = 0; i < req.mats.length; i++) {
          if (req.mats[i].id === 'rare_core') rcNeed += req.mats[i].need;
        }
      }
      if (!S.removeFromStash('coins', req.coins)) throw { reason: 'Not enough coins' };
      for (let i = 0; i < req.mats.length; i++) {
        if (!S.removeAnyFromStash(req.mats[i].id, req.mats[i].need)) {
          throw { reason: 'Missing ' + req.mats[i].name };
        }
      }
      if (req.ward && S.stashCountAny('rare_core') !== coresBefore - rcNeed) {
        // Silent / no-op / short Rare Core debit: refuse before the roll can
        // land; txAbort restores the exact pre-attempt profile.
        throw { reason: 'Rare Core debit not confirmed — nothing spent' };
      }

      roll = Math.random();
      success = roll < req.chance;
      newLv = req.current;
      downgraded = false;
      if (success) {
        newLv = req.next;
      } else if (req.failPenalty === 'downgrade' && req.current > 0) {
        if (req.ward) {
          // Runic Assurance: the bound Rare Core absorbs the downgrade on a
          // FAILED warded attempt only. Everything else (costs, odds, fail
          // XP split) stays exactly as the ordinary path.
          newLv = req.current;
        } else {
          newLv = req.current - 1;
          downgraded = true;
        }
      }
      setLevel(itemId, newLv, true);

      xp = success ? 65 * req.next : 20 * req.next;
      if (RS.Skills) {
        RS.Skills.addXp('runecrafting', Math.round(xp * 0.6));
        RS.Skills.addXp('smithing', Math.round(xp * 0.4));
      }
    } catch (err) {
      S.txAbort();
      return { ok: false, reason: (err && err.reason) || 'Enchantment failed — nothing spent' };
    }
    if (!S.txCommit()) {
      // Storage refused the single commit write: roll the whole profile back
      // (coins, mats, tier, XP) and report an explicit failure — never a
      // false ok:true. A retry re-rolls and commits once.
      S.txAbort();
      return { ok: false, reason: 'Storage unavailable — enchantment not applied. Try again.' };
    }

    const def = ITEMS[itemId];
    const name = def ? def.name : itemId;
    let msg = '';
    if (success) msg = name + ' enchanted to +' + newLv + '!';
    else if (req.ward) msg = 'Runic Ward flared — ' + name + ' holds +' + newLv + ' (bound Rare Core spent).';
    else if (downgraded) msg = 'Enchantment failed — ' + name + ' slipped to +' + newLv + '.';
    else msg = 'Enchantment fizzled — materials lost, ' + name + ' remains +' + newLv + '.';

    return {
      ok: true,
      success: success,
      downgraded: downgraded,
      itemId: itemId,
      item: def,
      from: req.current,
      to: newLv,
      chance: req.chance,
      roll: roll,
      xp: xp,
      ward: !!req.ward,
      message: msg,
    };
  }

  function onRaidLost() {
    if (RS.Save && RS.Save.clearUnownedEnchants) RS.Save.clearUnownedEnchants();
  }

  // =========================================================================
  // 2. ARC RAIDERS-STYLE CRAFTING BLUEPRINTS (11 Masterwork Recipes)
  // =========================================================================
  const BLUEPRINT_DEFS = [
    {
      bpId: 'bp_runeblade_eclipse',
      recipeId: 'runeblade_eclipse',
      outId: 'runeblade_eclipse',
      bpName: 'Blueprint: Eclipse Runeblade',
      bpRarity: 'legendary',
      bpValue: 2400,
      minTier: 3,
      bossWeight: 3,
      sourceHint: 'Tier 3–4 Hot Zones, Vaults & Bosses',
      item: {
        id: 'runeblade_eclipse', name: 'Eclipse Runeblade', short: 'ECLIPSE BLADE',
        cat: 'weapon', kind: 'melee', slot: 'weapon', tier: 'dragon', rarity: 'legendary',
        value: 6800, weight: 3.4, icon: 'sword', unique: true,
        damage: 78, fireRate: 1.55, reach: 68, arc: 1.75, knock: 220,
        reqs: { attack: 30, strength: 25 },
        critChance: 0.10, critMult: 0.25, meleeAccuracy: 0.06,
        desc: 'Masterwork greatsword forged from an extracted raid blueprint. Heavy cleaving arcs with high crit chance.',
      },
      recipe: {
        id: 'runeblade_eclipse', cat: 'smithing', skill: 'smithing', out: 'runeblade_eclipse', count: 1, xp: 3400,
        blueprint: 'bp_runeblade_eclipse',
        req: { smithing: 35, attack: 30 },
        inputs: [{ id: 'alloy_plate', n: 5 }, { id: 'soul_gem', n: 2 }, { id: 'rare_core', n: 2 }, { id: 'ether', n: 4 }],
      },
    },
    {
      bpId: 'bp_aegis_eternal',
      recipeId: 'aegis_eternal',
      outId: 'aegis_eternal',
      bpName: 'Blueprint: Aegis of the Eternal',
      bpRarity: 'legendary',
      bpValue: 2200,
      minTier: 3,
      bossWeight: 3,
      sourceHint: 'Tier 3–4 Vaults & Dungeon Bosses',
      item: {
        id: 'aegis_eternal', name: 'Aegis of the Eternal', short: 'ETERNAL AEGIS',
        cat: 'armor', slot: 'shield', tier: 'dragon', rarity: 'legendary',
        value: 6200, weight: 4.5, icon: 'shield', unique: true,
        reqs: { defence: 30 },
        bonusHp: 75, dr: 0.16, prayerBonus: 5, meleeDamageMul: 0.05,
        desc: 'Bulwark forged from an ancient blueprint. Massive hitpoints, 16% damage resistance, +5 prayer.',
      },
      recipe: {
        id: 'aegis_eternal', cat: 'smithing', skill: 'smithing', out: 'aegis_eternal', count: 1, xp: 3200,
        blueprint: 'bp_aegis_eternal',
        req: { smithing: 35, defence: 30 },
        inputs: [{ id: 'alloy_plate', n: 6 }, { id: 'soul_gem', n: 2 }, { id: 'coolant', n: 2 }],
      },
    },
    {
      bpId: 'bp_staff_celestial',
      recipeId: 'staff_celestial',
      outId: 'staff_celestial',
      bpName: 'Blueprint: Celestial Archstaff',
      bpRarity: 'legendary',
      bpValue: 2600,
      minTier: 3,
      bossWeight: 4,
      sourceHint: 'Tier 4 Hot Zones & Raid Bosses',
      item: {
        id: 'staff_celestial', name: 'Celestial Archstaff', short: 'CELESTIAL STAFF',
        cat: 'weapon', kind: 'magic', slot: 'weapon', tier: 'astral', rarity: 'legendary',
        value: 7400, weight: 2.6, icon: 'staff', unique: true,
        spell: 'void', damage: 64, fireRate: 2.2, range: 1500, spread: 0.014, pierce: 3,
        manaCost: 4.2, manaPool: 130, manaRegen: 9.5,
        reqs: { magic: 35 },
        magicDamageMul: 0.10, critChance: 0.08,
        desc: 'Starlit archstaff crafted from a lost blueprint. Piercing astral lances with huge mana pool.',
      },
      recipe: {
        id: 'staff_celestial', cat: 'runecrafting', skill: 'runecrafting', out: 'staff_celestial', count: 1, xp: 3800,
        blueprint: 'bp_staff_celestial',
        req: { runecrafting: 40, magic: 35 },
        inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'soul_gem', n: 3 }, { id: 'ether', n: 6 }],
      },
    },
    {
      bpId: 'bp_bow_starfall',
      recipeId: 'bow_starfall',
      outId: 'bow_starfall',
      bpName: 'Blueprint: Starfall Longbow',
      bpRarity: 'legendary',
      bpValue: 2300,
      minTier: 3,
      bossWeight: 3,
      sourceHint: 'Tier 3–4 Hot Zones & Bosses',
      item: {
        id: 'bow_starfall', name: 'Starfall Longbow', short: 'STARFALL BOW',
        cat: 'weapon', kind: 'ranged', slot: 'weapon', tier: 'ranger', rarity: 'legendary',
        value: 6600, weight: 2.0, icon: 'bow', unique: true,
        spell: 'stormarrow', damage: 66, fireRate: 2.05, range: 1550, spread: 0.01, pierce: 2,
        manaCost: 2.4, manaPool: 54, manaRegen: 9.5,
        speed: 2150, kick: 1.9, boltR: 3.6, glow: '#b8d4ff', noise: 340, knock: 135,
        reqs: { ranged: 30 },
        rangedAccuracy: 0.08, critChance: 0.10, critMult: 0.25,
        desc: 'Recurve longbow strung with starlight sinew. Pierces foes with deadly precision.',
      },
      recipe: {
        id: 'bow_starfall', cat: 'crafting', skill: 'crafting', out: 'bow_starfall', count: 1, xp: 3400,
        blueprint: 'bp_bow_starfall',
        req: { crafting: 35, ranged: 30 },
        inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'circuit', n: 3 }, { id: 'ether', n: 4 }],
      },
    },
    {
      bpId: 'bp_helm_valkyrie',
      recipeId: 'helm_valkyrie',
      outId: 'helm_valkyrie',
      bpName: 'Blueprint: Valkyrie Greathelm',
      bpRarity: 'epic',
      bpValue: 1600,
      minTier: 2,
      bossWeight: 2,
      sourceHint: 'Tier 2–4 Containers & Elites',
      item: {
        id: 'helm_valkyrie', name: 'Valkyrie Greathelm', short: 'VALKYRIE HELM',
        cat: 'armor', slot: 'head', tier: 'dragon', rarity: 'epic',
        value: 4400, weight: 1.9, icon: 'helm', unique: true,
        reqs: { defence: 25 },
        bonusHp: 50, dr: 0.09, prayerBonus: 4, meleeDamageMul: 0.05, critChance: 0.03,
        desc: 'Winged war-helm crafted from a raid blueprint. +50 HP, 9% DR, +4 prayer, +5% melee damage.',
      },
      recipe: {
        id: 'helm_valkyrie', cat: 'smithing', skill: 'smithing', out: 'helm_valkyrie', count: 1, xp: 2400,
        blueprint: 'bp_helm_valkyrie',
        req: { smithing: 30, defence: 25 },
        inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'soul_gem', n: 1 }, { id: 'circuit', n: 2 }],
      },
    },
    {
      bpId: 'bp_plate_dragonfire',
      recipeId: 'plate_dragonfire',
      outId: 'plate_dragonfire',
      bpName: 'Blueprint: Dragonfire Cuirass',
      bpRarity: 'legendary',
      bpValue: 2800,
      minTier: 3,
      bossWeight: 4,
      sourceHint: 'Tier 4 Vaults & Endgame Raid Bosses',
      item: {
        id: 'plate_dragonfire', name: 'Dragonfire Cuirass', short: 'DRAGONFIRE PLATE',
        cat: 'armor', slot: 'body', tier: 'dragon', rarity: 'legendary',
        value: 7800, weight: 6.0, icon: 'plates', unique: true,
        reqs: { defence: 35 },
        bonusHp: 135, dr: 0.30, prayerBonus: 4, meleeDamageMul: 0.06, magicDamageMul: 0.06, rangedDamageMul: 0.06,
        desc: 'Pinnacle masterwork cuirass from a rare raid blueprint. +135 HP, 30% DR, +6% all damage.',
      },
      recipe: {
        id: 'plate_dragonfire', cat: 'smithing', skill: 'smithing', out: 'plate_dragonfire', count: 1, xp: 4200,
        blueprint: 'bp_plate_dragonfire',
        req: { smithing: 40, defence: 35 },
        inputs: [{ id: 'alloy_plate', n: 7 }, { id: 'rare_core', n: 2 }, { id: 'soul_gem', n: 3 }, { id: 'coolant', n: 3 }],
      },
    },
    {
      bpId: 'bp_ring_sovereign',
      recipeId: 'ring_sovereign',
      outId: 'ring_sovereign',
      bpName: 'Blueprint: Sovereign\'s Signet',
      bpRarity: 'epic',
      bpValue: 1800,
      minTier: 2,
      bossWeight: 3,
      sourceHint: 'Tier 2–4 Vaults & Champions',
      item: {
        id: 'ring_sovereign', name: 'Sovereign\'s Signet', short: 'SOVEREIGN RING',
        cat: 'armor', slot: 'ring', tier: 'dragon', rarity: 'legendary',
        value: 5200, weight: 0.2, icon: 'ring', unique: true,
        reqs: { defence: 40 },
        critChance: 0.07, critMult: 0.25, meleeDamageMul: 0.05, magicDamageMul: 0.05, rangedDamageMul: 0.05,
        desc: 'Royal band forged from an extracted blueprint. +7% crit chance, +25% crit damage, +5% all damage.',
      },
      recipe: {
        id: 'ring_sovereign', cat: 'crafting', skill: 'crafting', out: 'ring_sovereign', count: 1, xp: 2600,
        blueprint: 'bp_ring_sovereign',
        req: { crafting: 30 },
        inputs: [{ id: 'soul_gem', n: 2 }, { id: 'rare_core', n: 1 }, { id: 'ether', n: 4 }],
      },
    },
    {
      bpId: 'bp_amulet_fury',
      recipeId: 'amulet_fury',
      outId: 'amulet_fury',
      bpName: 'Blueprint: Amulet of Fury',
      bpRarity: 'legendary',
      bpValue: 2200,
      minTier: 3,
      bossWeight: 3,
      sourceHint: 'Tier 3–4 Hot Zones & Bosses',
      item: {
        id: 'amulet_fury', name: 'Amulet of Fury', short: 'AMULET OF FURY',
        cat: 'armor', slot: 'neck', tier: 'dragon', rarity: 'legendary',
        value: 5800, weight: 0.3, icon: 'amulet', unique: true,
        reqs: {},
        bonusHp: 35, dr: 0.06, prayerBonus: 5, meleeDamageMul: 0.06, magicDamageMul: 0.06, rangedDamageMul: 0.06,
        meleeAccuracy: 0.04, magicAccuracy: 0.04, rangedAccuracy: 0.04,
        desc: 'Iconic obsidian-set amulet learned from a raid blueprint. Balances offense, defence and prayer.',
      },
      recipe: {
        id: 'amulet_fury', cat: 'crafting', skill: 'crafting', out: 'amulet_fury', count: 1, xp: 3000,
        blueprint: 'bp_amulet_fury',
        req: { crafting: 35 },
        inputs: [{ id: 'soul_gem', n: 3 }, { id: 'rare_core', n: 1 }, { id: 'alloy_plate', n: 2 }],
      },
    },
    {
      bpId: 'bp_elixir_ascension',
      recipeId: 'elixir_ascension',
      outId: 'elixir_ascension',
      bpName: 'Blueprint: Elixir of Ascension',
      bpRarity: 'rare',
      bpValue: 1200,
      minTier: 2,
      bossWeight: 2,
      sourceHint: 'Tier 2–4 Containers & Elites',
      item: {
        id: 'elixir_ascension', name: 'Elixir of Ascension', short: 'ASCENSION ELIXIR',
        cat: 'consumable', rarity: 'epic', value: 420, weight: 0.4, icon: 'potion', maxStack: 6,
        heal: 110, restoreMana: 65, restorePrayer: 45, restoreStamina: 60,
        desc: 'Masterwork draught from a raid blueprint. Restores 110 HP, 65 Mana, 45 Prayer and 60 Stamina.',
      },
      recipe: {
        id: 'elixir_ascension', cat: 'provisions', skill: 'herblore', out: 'elixir_ascension', count: 2, xp: 680, batch: true,
        blueprint: 'bp_elixir_ascension',
        req: { herblore: 30 },
        inputs: [{ id: 'biogel', n: 3 }, { id: 'ether', n: 3 }, { id: 'soul_gem', n: 1 }],
      },
    },
    {
      bpId: 'bp_rune_astral',
      recipeId: 'rune_astral',
      outId: 'rune_astral',
      bpName: 'Blueprint: Astral Surge Rune',
      bpRarity: 'rare',
      bpValue: 1400,
      minTier: 2,
      bossWeight: 2,
      sourceHint: 'Tier 2–4 Hot Zones & Tower Bosses',
      item: {
        id: 'rune_astral', name: 'Astral Surge Rune', short: 'ASTRAL RUNE',
        cat: 'ammo', slot: 'ammo', rarity: 'epic', value: 55, weight: 0.05, icon: 'rune', maxStack: 99,
        magicDamageMul: 0.14, critChance: 0.05, manaCostReduction: 0.10,
        desc: 'High-tier arcane rune stack from an extracted blueprint. +14% magic damage, +5% crit, -10% mana cost.',
      },
      recipe: {
        id: 'rune_astral', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_astral', count: 8, xp: 450, batch: true,
        blueprint: 'bp_rune_astral',
        req: { runecrafting: 35 },
        inputs: [{ id: 'ether', n: 4 }, { id: 'soul_gem', n: 1 }, { id: 'coolant', n: 1 }],
      },
    },
    {
      bpId: 'bp_horizon_lantern',
      recipeId: 'horizon_lantern',
      outId: 'horizon_lantern',
      bpName: 'Blueprint: Horizon Lantern',
      bpRarity: 'rare',
      bpValue: 1000,
      minTier: 3,
      bossWeight: 2,
      sourceHint: 'Tier 3–4 Hot Zones, Vaults & Champions',
      item: {
        id: 'horizon_lantern', name: 'Horizon Lantern', short: 'HORIZON LANTERN',
        cat: 'armor', slot: 'neck', tier: 'dragon', rarity: 'rare',
        value: 900, weight: 0.3, icon: 'amulet', unique: true,
        reqs: {},
        moveSpeedMul: 0.03, manaRegenBonus: 0.4,
        desc: 'Wind-tuned lantern learned from an extracted raid blueprint. +3% movement speed and +0.4 mana regen — pure utility, no combat bonuses.',
      },
      recipe: {
        id: 'horizon_lantern', cat: 'runecrafting', skill: 'runecrafting', out: 'horizon_lantern', count: 1, xp: 120,
        blueprint: 'bp_horizon_lantern',
        req: { runecrafting: 20 },
        inputs: [{ id: 'rare_core', n: 1 }, { id: 'soul_gem', n: 2 }, { id: 'ether', n: 4 }, { id: 'willow_logs', n: 2 }],
      },
    },
  ];

  const BLUEPRINT_BY_ID = {};
  const BLUEPRINT_BY_RECIPE = {};

  function registerBlueprints() {
    const newRecipes = [];
    for (let i = 0; i < BLUEPRINT_DEFS.length; i++) {
      const b = BLUEPRINT_DEFS[i];
      BLUEPRINT_BY_ID[b.bpId] = b;
      BLUEPRINT_BY_RECIPE[b.recipeId] = b;

      // Register the crafted output item
      if (!ITEMS[b.item.id]) {
        ITEMS[b.item.id] = b.item;
      }
      // Register the extractable Blueprint item itself
      if (!ITEMS[b.bpId]) {
        ITEMS[b.bpId] = {
          id: b.bpId,
          name: b.bpName,
          short: 'BLUEPRINT',
          cat: 'material',
          rarity: b.bpRarity,
          value: b.bpValue,
          weight: 0.2,
          icon: 'scroll',
          maxStack: 1,
          isBlueprint: true,
          recipeId: b.recipeId,
          outId: b.outId,
          desc: 'Extract safely to permanently unlock the ' + b.item.name + ' crafting recipe at the Workbench.',
        };
      }
      newRecipes.push(b.recipe);
    }
    if (RS.Crafting && RS.Crafting.registerRecipes) {
      RS.Crafting.registerRecipes(newRecipes);
    }
  }

  function hasBlueprint(bpId) {
    if (!bpId) return true;
    return !!(RS.Save && RS.Save.hasBlueprint && RS.Save.hasBlueprint(bpId));
  }

  function learnBlueprint(bpId, skipSave) {
    if (!bpId || !BLUEPRINT_BY_ID[bpId]) return false;
    if (RS.Save && RS.Save.learnBlueprint) return RS.Save.learnBlueprint(bpId, skipSave);
    return false;
  }

  function learnedCount() {
    let n = 0;
    for (let i = 0; i < BLUEPRINT_DEFS.length; i++) {
      if (hasBlueprint(BLUEPRINT_DEFS[i].bpId)) n++;
    }
    return n;
  }

  // Roll a raid blueprint drop for containers (tier 2-4 / vaults) and enemies (elites / champions / bosses).
  function maybeAddBlueprintDrop(items, opts) {
    if (!Array.isArray(items)) return null;
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const tier = opts.tier || 1;
    let chance = 0;
    if (opts.isRaidBoss) chance = 0.72;
    else if (opts.isBoss) chance = 0.36;
    else if (opts.isChampion) chance = 0.16;
    else if (opts.isElite) chance = 0.08;
    else if (opts.isVault) chance = tier >= 4 ? 0.22 : 0.14;
    else if (tier >= 4) chance = 0.13;
    else if (tier === 3) chance = 0.075;
    else if (tier === 2) chance = 0.032;
    if (chance <= 0 || rng() >= chance) return null;

    // Eligible pool by tier
    const effTier = (opts.isBoss || opts.isRaidBoss || opts.isVault) ? 4 : tier;
    const pool = [];
    const unlearned = [];
    for (let i = 0; i < BLUEPRINT_DEFS.length; i++) {
      const b = BLUEPRINT_DEFS[i];
      if (b.minTier > effTier) continue;
      pool.push(b);
      if (!hasBlueprint(b.bpId)) unlearned.push(b);
    }
    if (!pool.length) return null;
    // Favor unlearned blueprints 78% of the time so players keep unlocking new gear.
    const src = (unlearned.length && rng() < 0.78) ? unlearned : pool;
    const picked = src[Math.floor(rng() * src.length)];
    if (!picked) return null;

    // Avoid duplicating the same blueprint in the same container
    for (let i = 0; i < items.length; i++) {
      if (items[i].id === picked.bpId) return null;
    }
    items.push({ id: picked.bpId, count: 1 });
    return picked;
  }

  // Learn (or convert duplicate) blueprint scrolls found in a list of stacks.
  // Each blueprint scroll is removed from the bank once handled. Returns the
  // duplicate-blueprint coin payout; pushes newly learned defs to the learned list.
  function learnBlueprintsFromStacks(stacks, learned, bonusLines) {
    let dupCoins = 0;
    if (!Array.isArray(stacks) || !RS.Save) return dupCoins;
    for (let i = 0; i < stacks.length; i++) {
      const st = stacks[i];
      if (!st || !st.id) continue;
      const bp = BLUEPRINT_BY_ID[st.id];
      if (!bp) continue;
      if (!(st.count > 0)) continue;
      // Remove the scroll from bank — it's either learned permanently or converted to gold.
      // Payout is bound to verified native removal of the exact bank copies: a
      // delegated refusal (false) or a silent success/no-op claiming true on this
      // first-time merged branch must fail closed — no unlock, XP, lines or coins
      // while the copies remain banked. Verified by the real bank delta, not just
      // the return value.
      const bankBefore = RS.Save.stashCount(st.id);
      const removed = RS.Save.removeFromStash(st.id, st.count);
      const need = Math.floor(st.count);
      if (removed !== true || RS.Save.stashCount(st.id) !== bankBefore - need) continue;
      const isNew = learnBlueprint(bp.bpId, true);
      if (isNew) {
        if (learned) learned.push(bp);
        if (RS.Skills) RS.Skills.addXp('crafting', 250, { xpMul: 1 });
        if (bonusLines) bonusLines.push({
          label: 'Blueprint Learned · ' + bp.item.name,
          value: 'PERMANENT',
          tone: 'accent',
        });
        // Genuine first discovery: exactly one unlock/XP, and every additionally
        // removed duplicate copy (N-1) pays the canonical duplicate value.
        const dups = Math.floor(st.count) - 1;
        if (dups > 0) {
          const gp = bp.bpValue * dups;
          dupCoins += gp;
          if (bonusLines) bonusLines.push({
            label: 'Duplicate Blueprint · ' + bp.item.name,
            value: '+' + RS.Items.fmtValue(gp),
            tone: 'accent',
          });
        }
      } else {
        const gp = bp.bpValue * st.count;
        dupCoins += gp;
        if (bonusLines) bonusLines.push({
          label: 'Duplicate Blueprint · ' + bp.item.name,
          value: '+' + RS.Items.fmtValue(gp),
          tone: 'accent',
        });
      }
    }
    return dupCoins;
  }

  // Called in main.js finishRaid() on successful extraction!
  function onRaidExtracted(summary) {
    if (!summary || !Array.isArray(summary.items) || !RS.Save) return;
    summary.blueprintsLearned = [];
    const bonusLines = summary.bonusLines || (summary.bonusLines = []);
    let dupCoins = learnBlueprintsFromStacks(summary.items, summary.blueprintsLearned, bonusLines);
    // Scavenging Lv 75 milestone: +12% extra coin bonus. Pays only on the
    // authoritative net-new acquired loot value (summary.acquiredLootValue,
    // exposed by finishRaid in main.js): items acquired during the raid count
    // even when equipped; old brought gear never counts, even when moved into
    // the pack. Same value the extraction reward consumes — no second formula.
    const perks = getPerks();
    const newLootValue = (typeof summary.acquiredLootValue === 'number' && isFinite(summary.acquiredLootValue))
      ? summary.acquiredLootValue : 0;
    if (perks.extractLootBonus > 0 && newLootValue > 0) {
      const extra = Math.round(newLootValue * perks.extractLootBonus);
      if (extra > 0) {
        dupCoins += extra;
        bonusLines.push({
          label: 'Scavenging Lv 75 · Treasure Hunter',
          value: '+' + RS.Items.fmtValue(extra),
          tone: 'accent',
        });
      }
    }
    if (dupCoins > 0) {
      RS.Save.addToStash([{ id: 'coins', count: dupCoins }], true);
      summary.bonusCoins = (summary.bonusCoins || 0) + dupCoins;
    }
    RS.Save.save();
  }

  // =========================================================================
  // 3. SKILL MILESTONES (Lv 50 / 75 / 99) & OSRS SKILLCAPES (Lv 99)
  // =========================================================================
  const MILESTONES = {
    attack: {
      50: { name: 'Precision Edge',    desc: '+5% melee crit chance',               mods: { meleeCritChance: 0.05 } },
      75: { name: 'Relentless Flurry', desc: '+10% melee swing speed',              mods: { meleeSpeedMul: 0.10 } },
      99: { name: 'Attack Mastery',    desc: '+12% melee accuracy · Attack Cape',   mods: { meleeAccuracy: 0.12 },
            capeName: 'Attack Skillcape', emoteText: 'ATTACK MASTERY EMOTE',
            capeStats: { bonusHp: 35, dr: 0.06, prayerBonus: 4, meleeAccuracy: 0.06, meleeSpeedMul: 0.05, critChance: 0.03 } },
    },
    strength: {
      50: { name: 'Crushing Blows',    desc: '+10% melee damage',                   mods: { meleeDamageMul: 0.10 } },
      75: { name: 'Titan\'s Might',    desc: '+20% melee critical damage',          mods: { meleeCritMult: 0.20 } },
      99: { name: 'Strength Mastery',  desc: '+18% melee damage · Strength Cape',   mods: { meleeDamageMul: 0.18 },
            capeName: 'Strength Skillcape', emoteText: 'STRENGTH MASTERY EMOTE',
            capeStats: { bonusHp: 40, dr: 0.06, prayerBonus: 4, meleeDamageMul: 0.10, critMult: 0.15 } },
    },
    defence: {
      50: { name: 'Ironclad Ward',     desc: '+4% damage resistance',               mods: { dr: 0.04 } },
      75: { name: 'Unbreakable',       desc: '+6% damage resistance & +25 HP',      mods: { dr: 0.06, bonusHp: 25 } },
      99: { name: 'Defence Mastery',   desc: '+8% damage resistance · Defence Cape', mods: { dr: 0.08 },
            capeName: 'Defence Skillcape', emoteText: 'DEFENCE MASTERY EMOTE',
            capeStats: { bonusHp: 60, dr: 0.12, prayerBonus: 5 } },
    },
    hitpoints: {
      50: { name: 'Second Wind',       desc: '+35 max HP & +10% heal potency',     mods: { bonusHp: 35, healPotency: 0.10 } },
      75: { name: 'Trollblood',        desc: '+65 max HP & +20% heal potency',     mods: { bonusHp: 65, healPotency: 0.20 } },
      99: { name: 'Hitpoints Mastery', desc: '+110 max HP · Hitpoints Cape',       mods: { bonusHp: 110 },
            capeName: 'Hitpoints Skillcape', emoteText: 'HITPOINTS MASTERY EMOTE',
            capeStats: { bonusHp: 85, dr: 0.07, prayerBonus: 4 } },
    },
    magic: {
      50: { name: 'Arcane Conduit',    desc: '-10% spell mana cost',                mods: { manaCostReduction: 0.10 } },
      75: { name: 'Spellsurge',        desc: '+12% magic damage & +15% mana regen', mods: { magicDamageMul: 0.12, manaRegenMul: 0.15 } },
      99: { name: 'Magic Mastery',     desc: '+20% magic damage · Magic Cape',      mods: { magicDamageMul: 0.20 },
            capeName: 'Magic Skillcape', emoteText: 'MAGIC MASTERY EMOTE',
            capeStats: { bonusHp: 30, dr: 0.06, prayerBonus: 5, manaBonus: 35, manaRegenBonus: 1.5, magicDamageMul: 0.09 } },
    },
    ranged: {
      50: { name: 'Eagle Eye',         desc: '+6% ranged crit chance',              mods: { rangedCritChance: 0.06 } },
      75: { name: 'Deadeye Volley',    desc: '+12% ranged damage & +10% shot speed', mods: { rangedDamageMul: 0.12, rangedSpeedMul: 0.10 } },
      99: { name: 'Ranged Mastery',    desc: '+20% ranged damage · Ranged Cape',    mods: { rangedDamageMul: 0.20 },
            capeName: 'Ranged Skillcape', emoteText: 'RANGED MASTERY EMOTE',
            capeStats: { bonusHp: 35, dr: 0.06, prayerBonus: 4, rangedDamageMul: 0.09, rangedAccuracy: 0.06, critChance: 0.03 } },
    },
    mining: {
      50: { name: 'Prospector\'s Swing', desc: '+15% mining speed',                 mods: { gather_mining: 0.15 } },
      75: { name: 'Rich Veins',        desc: '+25% mining speed & +1 bonus ore',    mods: { gather_mining: 0.25, yield_mining: 1 } },
      99: { name: 'Mining Mastery',    desc: '+40% mining speed · Mining Cape',     mods: { gather_mining: 0.40 },
            capeName: 'Mining Skillcape', emoteText: 'MINING MASTERY EMOTE',
            capeStats: { bonusHp: 45, dr: 0.08, prayerBonus: 4, meleeDamageMul: 0.04 } },
    },
    woodcutting: {
      50: { name: 'Lumberjack Rhythm', desc: '+15% woodcutting speed',              mods: { gather_woodcutting: 0.15 } },
      75: { name: 'Heartwood Cleave',  desc: '+25% speed & +1 bonus log',           mods: { gather_woodcutting: 0.25, yield_woodcutting: 1 } },
      99: { name: 'Woodcutting Mastery', desc: '+40% woodcutting speed · WC Cape',  mods: { gather_woodcutting: 0.40 },
            capeName: 'Woodcutting Skillcape', emoteText: 'WOODCUTTING MASTERY EMOTE',
            capeStats: { bonusHp: 40, dr: 0.07, prayerBonus: 4, moveSpeedMul: 0.04 } },
    },
    fishing: {
      50: { name: 'Angler\'s Patience', desc: '+15% fishing speed',                 mods: { gather_fishing: 0.15 } },
      75: { name: 'Big Catch',         desc: '+25% speed & +1 bonus fish',          mods: { gather_fishing: 0.25, yield_fishing: 1 } },
      99: { name: 'Fishing Mastery',   desc: '+40% fishing speed · Fishing Cape',   mods: { gather_fishing: 0.40 },
            capeName: 'Fishing Skillcape', emoteText: 'FISHING MASTERY EMOTE',
            capeStats: { bonusHp: 45, dr: 0.07, prayerBonus: 5 } },
    },
    herblore: {
      50: { name: 'Botanist\'s Touch', desc: '+15% herb speed & 15% brew mat save', mods: { gather_herblore: 0.15, herbloreSaveChance: 0.15 } },
      75: { name: 'Potent Brews',      desc: '+20% potion heal & mana potency',     mods: { healPotency: 0.20 } },
      99: { name: 'Herblore Mastery',  desc: '+35% potion potency · Herblore Cape', mods: { healPotency: 0.35 },
            capeName: 'Herblore Skillcape', emoteText: 'HERBLORE MASTERY EMOTE',
            capeStats: { bonusHp: 40, dr: 0.06, prayerBonus: 5, manaRegenBonus: 1.0 } },
    },
    scavenging: {
      50: { name: 'Keen Eye',          desc: '+15% container search speed',         mods: { searchSpeedMul: 0.15 } },
      75: { name: 'Treasure Hunter',   desc: '+12% bonus coins on raid extraction', mods: { extractLootBonus: 0.12 } },
      99: { name: 'Scavenging Mastery', desc: '+30% search speed · Scavenging Cape', mods: { searchSpeedMul: 0.30 },
            capeName: 'Scavenging Skillcape', emoteText: 'SCAVENGING MASTERY EMOTE',
            capeStats: { bonusHp: 35, dr: 0.06, prayerBonus: 4, moveSpeedMul: 0.06 } },
    },
    salvaging: {
      50: { name: 'Clean Teardown',    desc: '+15% salvage speed',                  mods: { gather_salvaging: 0.15 } },
      75: { name: 'Master Recycler',   desc: '+25% speed & +1 bonus salvage',       mods: { gather_salvaging: 0.25, yield_salvaging: 1 } },
      99: { name: 'Salvaging Mastery', desc: '+40% salvage speed · Salvaging Cape', mods: { gather_salvaging: 0.40 },
            capeName: 'Salvaging Skillcape', emoteText: 'SALVAGING MASTERY EMOTE',
            capeStats: { bonusHp: 40, dr: 0.07, prayerBonus: 4, critChance: 0.03 } },
    },
    crafting: {
      50: { name: 'Frugal Artisan',    desc: '15% chance to save crafting mats',    mods: { craftSaveChance: 0.15 } },
      75: { name: 'Masterwork Hands',  desc: '25% cheaper enchanting coin cost',    mods: { enchantCoinDiscount: 0.25 } },
      99: { name: 'Crafting Mastery',  desc: '30% crafting mat save · Craft Cape',  mods: { craftSaveChance: 0.30 },
            capeName: 'Crafting Skillcape', emoteText: 'CRAFTING MASTERY EMOTE',
            capeStats: { bonusHp: 40, dr: 0.07, prayerBonus: 5, critChance: 0.03 } },
    },
    smithing: {
      50: { name: 'Hot Anvil',         desc: '15% chance to save smithing mats',    mods: { smithSaveChance: 0.15 } },
      75: { name: 'Forge Tempered',    desc: '+5% gear enchanting success odds',    mods: { enchantChanceBonus: 0.05 } },
      99: { name: 'Smithing Mastery',  desc: '+10% enchanting odds · Smith Cape',   mods: { enchantChanceBonus: 0.10 },
            capeName: 'Smithing Skillcape', emoteText: 'SMITHING MASTERY EMOTE',
            capeStats: { bonusHp: 50, dr: 0.09, prayerBonus: 4, meleeDamageMul: 0.05 } },
    },
    runecrafting: {
      50: { name: 'Essence Echo',      desc: '+1 bonus rune/ether when crafting',   mods: { runecraftBonus: 1 } },
      75: { name: 'Arcane Imbuer',     desc: '20% cheaper enchanting mat cost',     mods: { enchantMatDiscount: 0.20 } },
      99: { name: 'Runecraft Mastery', desc: '+2 bonus runes · Runecraft Cape',     mods: { runecraftBonus: 2 },
            capeName: 'Runecrafting Skillcape', emoteText: 'RUNECRAFTING MASTERY EMOTE',
            capeStats: { bonusHp: 35, dr: 0.06, prayerBonus: 5, manaBonus: 30, manaCostReduction: 0.06 } },
    },
    agility: {
      50: { name: 'Fleetfoot',         desc: '+6% move speed & +15% stamina regen', mods: { moveSpeedMul: 0.06, staminaRegenMul: 0.15 } },
      75: { name: 'Boundless Stride',  desc: '+10% move speed & -20% sprint drain', mods: { moveSpeedMul: 0.10, sprintDrainRed: 0.20 } },
      99: { name: 'Agility Mastery',   desc: '+14% move speed · Agility Cape',      mods: { moveSpeedMul: 0.14 },
            capeName: 'Agility Skillcape', emoteText: 'AGILITY MASTERY EMOTE',
            capeStats: { bonusHp: 35, dr: 0.06, prayerBonus: 4, moveSpeedMul: 0.08 } },
    },
    slayer: {
      50: { name: 'Task Slayer',       desc: '+5% damage vs Slayer task foes',        mods: { slayerTaskDamage: 0.05 } },
      75: { name: 'Monster Hunter',    desc: '+8% damage vs Slayer task foes',        mods: { slayerTaskDamage: 0.08 } },
      99: { name: 'Slayer Mastery',    desc: '+12% damage vs Slayer task foes · Slayer Cape', mods: { slayerTaskDamage: 0.12 },
            capeName: 'Slayer Skillcape', emoteText: 'SLAYER MASTERY EMOTE',
            capeStats: { bonusHp: 40, dr: 0.07, prayerBonus: 4, meleeDamageMul: 0.04, rangedDamageMul: 0.04, magicDamageMul: 0.04 } },
    },
  };

  function skillcapeId(skillId) { return 'skillcape_' + skillId; }

  function registerSkillcapes() {
    const order = RS.SKILL_ORDER || Object.keys(MILESTONES);
    for (let i = 0; i < order.length; i++) {
      const sid = order[i];
      const m99 = MILESTONES[sid] && MILESTONES[sid][99];
      const sdef = RS.SKILLS && RS.SKILLS[sid];
      if (!m99) continue;
      const cid = skillcapeId(sid);
      if (ITEMS[cid]) continue;
      const st = m99.capeStats || { bonusHp: 35, dr: 0.06, prayerBonus: 4 };
      const reqs = {};
      reqs[sid] = 99;
      const def = {
        id: cid,
        name: m99.capeName,
        short: (sdef ? sdef.name.toUpperCase() : sid.toUpperCase()) + ' CAPE',
        cat: 'armor',
        slot: 'cape',
        tier: 'dragon',
        rarity: 'legendary',
        value: 9900,
        weight: 0.6,
        icon: 'cape',
        unique: true,
        isSkillcape: true,
        skillId: sid,
        emoteText: m99.emoteText,
        emoteColor: sdef ? sdef.color : '#ffd166',
        reqs: reqs,
        desc: 'OSRS-style Level 99 mastery cape for ' + (sdef ? sdef.name : sid) + '. Press V (or tap EMOTE) in a raid for the Mastery Emote & 15s Mastery Surge (+25% damage & speed).',
      };
      for (const k in st) def[k] = st[k];
      ITEMS[cid] = def;
    }
  }

  function getSkillMilestones(skillId) {
    const m = MILESTONES[skillId];
    if (!m) return [];
    const lv = RS.Skills ? RS.Skills.level(skillId) : 1;
    return [50, 75, 99].map(function (reqLv) {
      const entry = m[reqLv];
      return {
        level: reqLv,
        name: entry.name,
        desc: entry.desc,
        unlocked: lv >= reqLv,
        capeId: reqLv === 99 ? skillcapeId(skillId) : null,
        capeName: reqLv === 99 ? entry.capeName : null,
      };
    });
  }

  // Aggregate all unlocked Lv 50 / 75 / 99 perks across all 16 skills.
  // For each skill, the highest unlocked tier of a given stat key applies (non-stacking within same skill, additive across skills).
  function getPerks() {
    const out = {
      bonusHp: 0, dr: 0, meleeDamageMul: 0, magicDamageMul: 0, rangedDamageMul: 0,
      meleeAccuracy: 0, meleeSpeedMul: 0, rangedSpeedMul: 0, critChance: 0, critMult: 0,
      meleeCritChance: 0, rangedCritChance: 0, meleeCritMult: 0,
      manaCostReduction: 0, manaRegenMul: 0, moveSpeedMul: 0, staminaRegenMul: 0, sprintDrainRed: 0,
      healPotency: 0, slayerTaskDamage: 0, searchSpeedMul: 0, extractLootBonus: 0,
      craftSaveChance: 0, smithSaveChance: 0, herbloreSaveChance: 0, runecraftBonus: 0,
      enchantChanceBonus: 0, enchantCoinDiscount: 0, enchantMatDiscount: 0,
      gatherMul: {}, yieldBonus: {},
    };
    const order = RS.SKILL_ORDER || Object.keys(MILESTONES);
    for (let i = 0; i < order.length; i++) {
      const sid = order[i];
      const m = MILESTONES[sid];
      if (!m) continue;
      const lv = RS.Skills ? RS.Skills.level(sid) : 1;
      if (lv < 50) continue;
      const best = {};
      const tiers = [50, 75, 99];
      for (let t = 0; t < tiers.length; t++) {
        if (lv < tiers[t]) continue;
        const mods = m[tiers[t]].mods || {};
        for (const k in mods) {
          if (best[k] === undefined || mods[k] > best[k]) best[k] = mods[k];
        }
      }
      for (const k in best) {
        if (k.indexOf('gather_') === 0) {
          const gSkill = k.slice(7);
          out.gatherMul[gSkill] = (out.gatherMul[gSkill] || 0) + best[k];
        } else if (k.indexOf('yield_') === 0) {
          const ySkill = k.slice(6);
          out.yieldBonus[ySkill] = (out.yieldBonus[ySkill] || 0) + best[k];
        } else if (typeof out[k] === 'number') {
          out[k] += best[k];
        }
      }
    }
    return out;
  }

  function hasSkillcape(skillId) {
    const cid = skillcapeId(skillId);
    if (!RS.Save) return false;
    if (RS.Save.stashCount(cid) > 0) return true;
    const g = RS.Save.data && RS.Save.data.loadout && RS.Save.data.loadout.gear;
    return !!(g && g.cape === cid);
  }

  // Verified single-cape grant. Stages the addition WITHOUT an autosave and
  // checks the ACTUAL stash delta afterwards: a no-op, short or over-credited
  // add (including a throw after the mutation partially landed) is compensated
  // exactly — every copy that landed is removed — so the profile stays
  // identical to its pre-grant state. Returns true only when exactly one cape
  // is in memory. Nesting-safe: callers own the durable commit (a standalone
  // Save.tx* window, or an already-open outer turn-in transaction).
  function grantSkillcapeOnce(skillId) {
    const S = RS.Save;
    const cid = skillcapeId(skillId);
    const before = S.stashCount(cid);
    try {
      S.addToStash([{ id: cid, count: 1 }], true);
    } catch (e) {
      const landed = S.stashCount(cid) - before;
      if (landed > 0) S.removeFromStash(cid, landed);
      throw e;
    }
    const delta = S.stashCount(cid) - before;
    if (delta !== 1) {
      if (delta > 0) S.removeFromStash(cid, delta);
      return false;
    }
    return true;
  }

  function claimSkillcape(skillId) {
    const lv = RS.Skills ? RS.Skills.level(skillId) : 1;
    if (lv < 99) return { ok: false, reason: 'Reach Level 99 to claim this Skillcape' };
    const cid = skillcapeId(skillId);
    if (!ITEMS[cid]) return { ok: false, reason: 'Unknown Skillcape' };
    if (hasSkillcape(skillId)) return { ok: false, reason: 'You already own this Skillcape' };
    const S = RS.Save;
    if (!S || typeof S.txBegin !== 'function') return { ok: false, reason: 'Save unavailable — nothing granted' };
    // Durable transaction (same contract as High Alch / quest turn-in): the
    // cape stages inside one tx window, the single txCommit write is the only
    // observable durable outcome, and ok:true is returned only once the grant
    // is verified AND durable. A nested claim (outer transaction already open)
    // cannot observe its own durable outcome without committing or aborting
    // the outer tx, so it is refused up front — no stash touch, no false
    // success. The outer transaction owns every durable write.
    if (S.txOpen && S.txOpen()) return { ok: false, reason: 'Bank transaction in progress — Skillcape not granted' };
    S.txBegin();
    let granted;
    try {
      granted = grantSkillcapeOnce(skillId);
    } catch (e) {
      granted = false; // compensation already ran inside grantSkillcapeOnce
      S.txAbort();
      return { ok: false, reason: 'Skillcape grant failed — nothing added to your Bank' };
    }
    if (!granted) {
      S.txAbort();
      return { ok: false, reason: 'Skillcape grant failed — nothing added to your Bank' };
    }
    if (!S.txCommit()) {
      // Storage refused the single commit write: roll back and report an
      // explicit failure — never a false ok:true. A retry grants exactly once.
      S.txAbort();
      return { ok: false, reason: 'Storage unavailable — Skillcape not kept. Try again.' };
    }
    return { ok: true, id: cid, item: ITEMS[cid] };
  }

  function onSkillLevelUp(skillId, newLevel) {
    if (newLevel === 50 || newLevel === 75 || newLevel === 99) {
      const m = MILESTONES[skillId] && MILESTONES[skillId][newLevel];
      if (!m) return;
      let granted = false;
      if (newLevel === 99 && RS.Save && !hasSkillcape(skillId)) {
        const S = RS.Save;
        const nested = !!(S.txOpen && S.txOpen());
        if (!nested && typeof S.txBegin === 'function') {
          // Standalone milestone: one verified, commit-durable grant. On any
          // failure or storage refusal the profile rolls back and nothing is
          // announced as added.
          S.txBegin();
          try {
            granted = grantSkillcapeOnce(skillId);
          } catch (e) { granted = false; }
          if (granted) {
            if (!S.txCommit()) { S.txAbort(); granted = false; }
          } else {
            S.txAbort();
          }
        } else {
          // Inside an open turn-in transaction (nested): stage the verified
          // grant; the outer transaction owns the single durable write, and
          // its abort rolls this grant (compensated on failure) back too.
          try { granted = grantSkillcapeOnce(skillId); } catch (e) { granted = false; }
        }
      }
      if (RS.UI && RS.UI.showHint) {
        // The cape clause may only be emitted when the grant actually landed;
        // Lv 50/75 perks never mention a cape.
        const extra = (newLevel === 99 && granted) ? ' · ' + m.capeName + ' added to Bank!' : '';
        const msg = 'Milestone Lv ' + newLevel + ': ' + m.name + ' (' + m.desc + ')' + extra;
        // Inside a turn-in transaction the hint is deferred until the commit
        // write succeeds; an aborted turn-in must not announce a milestone
        // (or a skillcape) that was rolled back out of the profile.
        if (RS.Save && RS.Save.txOpen && RS.Save.txOpen() && RS.Save.txDefer) {
          RS.Save.txDefer(function () { if (RS.UI && RS.UI.showHint) RS.UI.showHint(msg, 5.5); });
        } else {
          RS.UI.showHint(msg, 5.5);
        }
      }
    }
  }

  // =========================================================================
  // 4. OSRS-STYLE SKILLCAPE EMOTE (In-raid + Home Base preview)
  // =========================================================================
  let emoteCd = 0;

  function equippedSkillcape(player) {
    const def = player && player.gearDefs && player.gearDefs.cape;
    return (def && def.isSkillcape) ? def : null;
  }

  function updateEmote(dt) {
    if (emoteCd > 0) emoteCd = Math.max(0, emoteCd - dt);
  }

  function getEmoteCooldown() { return emoteCd; }

  function triggerSkillcapeEmote(player) {
    const cape = equippedSkillcape(player);
    if (!cape) return { ok: false, reason: 'Equip a Lv 99 Skillcape to perform its emote' };
    if (emoteCd > 0) return { ok: false, reason: 'Emote ready in ' + Math.ceil(emoteCd) + 's' };
    emoteCd = 45;
    const col = cape.emoteColor || '#ffd166';
    if (RS.Render) {
      RS.Render.spawnSparks(player.x, player.y - 12, 34, col);
      RS.Render.spawnGlint(player.x, player.y - 26, col);
      RS.Render.spawnGlint(player.x - 16, player.y - 12, '#ffffff');
      RS.Render.spawnGlint(player.x + 16, player.y - 12, '#ffffff');
      RS.Render.spawnFloat('✦ ' + (cape.emoteText || 'MASTERY EMOTE') + ' ✦', player.x, player.y - 54, col, 15);
    }
    // Grant the advertised timed surge on the player itself (separate from
    // any active shrine buff); Player.update ticks it down natively.
    if (player.grantMasterySurge) player.grantMasterySurge(15);
    if (RS.Audio && RS.Audio.levelUp) RS.Audio.levelUp();
    if (RS.UI && RS.UI.showHint) {
      RS.UI.showHint(cape.name + ' Emote! +25% damage & speed surge for 15s.', 3.8);
    }
    return { ok: true, cape: cape };
  }

  // =========================================================================
  // 5. HOME BASE PANEL UI (Enchant Altar / Blueprints / Milestones & Capes)
  // =========================================================================
  const uiState = {
    subtab: 'altar', // altar | blueprints | milestones
    selectedItem: null,
    wardOn: false, // Bind Rare Core choice; resets on item change / ordinary mode
    toastText: '',
    toastTone: 'ok',
    toastT: 0,
  };

  function ownedEnchantableIds() {
    const out = [];
    const seen = {};
    const d = RS.Save && RS.Save.data;
    if (!d) return out;
    // Equipped gear first
    const gear = (d.loadout && d.loadout.gear) || {};
    const order = (RS.Equipment && RS.Equipment.SLOT_ORDER) || Object.keys(gear);
    for (let i = 0; i < order.length; i++) {
      const id = gear[order[i]];
      if (id && !seen[id] && isEnchantable(id)) {
        seen[id] = true;
        out.push({ id: id, equipped: true, slot: order[i] });
      }
    }
    // Banked gear next
    const stash = d.stash || [];
    for (let i = 0; i < stash.length; i++) {
      const id = stash[i].id;
      if (id && !seen[id] && isEnchantable(id)) {
        seen[id] = true;
        out.push({ id: id, equipped: false, slot: ITEMS[id] ? ITEMS[id].slot : '' });
      }
    }
    return out;
  }

  function showPanelToast(text, tone) {
    uiState.toastText = text;
    uiState.toastTone = tone || 'ok';
    clearTimeout(uiState.toastT);
    const el = document.getElementById('enchant-toast');
    if (el) {
      el.textContent = text;
      el.className = 'enchant-toast ' + uiState.toastTone;
      uiState.toastT = setTimeout(function () {
        el.classList.add('hidden');
      }, 2800);
    }
  }

  function renderAltarHtml() {
    const owned = ownedEnchantableIds();
    if (!owned.length) {
      return '<div class="stash-empty">NO ENCHANTABLE WEAPONS OR ARMOUR IN BANK OR LOADOUT</div>';
    }
    if (!uiState.selectedItem || !owned.some(function (x) { return x.id === uiState.selectedItem; })) {
      uiState.selectedItem = owned[0].id;
    }

    let listHtml = '<div class="ench-gear-list">';
    for (let i = 0; i < owned.length; i++) {
      const entry = owned[i];
      const def = ITEMS[entry.id];
      if (!def) continue;
      const lv = getLevel(entry.id);
      const sel = entry.id === uiState.selectedItem;
      listHtml += '<button type="button" class="ench-gear-row r-' + (def.rarity || 'common') + (sel ? ' active' : '') + '" data-ench-pick="' + entry.id + '">' +
        '<span class="ench-ico">' + RS.Items.icon(entry.id) + '</span>' +
        '<span class="ench-info">' +
          '<strong>' + def.name + ' <em class="ench-lv' + (lv > 0 ? '' : ' ench-lv-zero') + '">+' + lv + '</em>' + '</strong>' +
          '<span>' + (entry.equipped ? 'EQUIPPED · ' : '') + (def.cat === 'weapon' ? 'Weapon' : 'Armour') + '</span>' +
        '</span>' +
      '</button>';
    }
    listHtml += '</div>';

    const selId = uiState.selectedItem;
    const def = ITEMS[selId];
    const req = getRequirements(selId);
    const cur = getLevel(selId);
    const wardOk = !req.maxed && req.failPenalty === 'downgrade' && req.chance < 1;
    if (!wardOk) uiState.wardOn = false; // ordinary / ineligible mode resets the choice
    const shownReq = (wardOk && uiState.wardOn) ? getRequirements(selId, { ward: true }) : req;

    let detailHtml = '<div class="ench-altar-card">';
    detailHtml += '<div class="ench-card-head">' +
      '<div class="ench-card-ico r-' + (def.rarity || 'common') + '">' + RS.Items.icon(selId) + '</div>' +
      '<div>' +
        '<div class="ench-card-title">' + def.name + ' <span class="ench-lv-pill">+' + cur + ' / +10</span></div>' +
        '<div class="ench-card-sub">' + (def.cat === 'weapon'
          ? ('Current bonus: +' + (cur * 6) + '% damage · +' + (cur * 1.5).toFixed(1) + '% speed' + (weaponCritBonus(selId) > 0 ? ' · +' + Math.round(weaponCritBonus(selId) * 1000) / 10 + '% crit' : ''))
          : ('Current bonus: +' + Math.max(cur * 3, Math.round((def.bonusHp || 0) * cur * 0.07)) + ' HP · +' + (cur * 0.5).toFixed(1) + '% DR')) +
        '</div>' +
      '</div>' +
    '</div>';

    if (req.maxed) {
      detailHtml += '<div class="ench-maxed">✦ MASTERWORK +10 — MAXIMUM ENCHANTMENT REACHED ✦</div>';
    } else {
      const pct = Math.round(req.chance * 100);
      const riskCls = req.failPenalty === 'downgrade' ? 'risk-high' : (req.failPenalty === 'mats' ? 'risk-mid' : 'risk-safe');
      const nextPreview = def.cat === 'weapon'
        ? ('Next (+' + req.next + '): +' + (req.next * 6) + '% dmg · +' + (req.next * 1.5).toFixed(1) + '% speed')
        : ('Next (+' + req.next + '): +' + Math.max(req.next * 3, Math.round((def.bonusHp || 0) * req.next * 0.07)) + ' HP · +' + (req.next * 0.5).toFixed(1) + '% DR');

      let costHtml = '<div class="ench-costs">' +
        '<span class="ench-cost-pill ' + (req.coinsOk ? 'ok' : 'short') + '">Coins: ' + RS.Items.fmtValue(req.haveCoins) + ' / ' + RS.Items.fmtValue(req.coins) + '</span>';
      for (let i = 0; i < shownReq.mats.length; i++) {
        const m = shownReq.mats[i];
        costHtml += '<span class="ench-cost-pill ' + (m.ok ? 'ok' : 'short') + '">' + m.name + ': ' + m.have + '/' + m.need + '</span>';
      }
      costHtml += '</div>';

      let wardHtml = '';
      if (wardOk) {
        wardHtml = '<label class="ench-ward-row" style="display:flex;gap:8px;align-items:flex-start;margin:8px 0;padding:8px 10px;border:1px solid rgba(120,180,255,.45);border-radius:8px;cursor:pointer;">' +
          '<input type="checkbox" data-ench-ward="1"' + (uiState.wardOn ? ' checked' : '') + ' style="margin-top:2px;width:18px;height:18px;">' +
          '<span style="font-size:12px;line-height:1.35;"><strong>Bind Rare Core (Runic Ward)</strong> — costs 1 extra Rare Core per attempt, same odds. On a failed attempt the level is KEPT instead of dropping.</span>' +
        '</label>';
      }

      detailHtml += '<div class="ench-next-preview">' + nextPreview + '</div>' +
        '<div class="ench-odds-row">' +
          '<span class="ench-odds-badge ' + riskCls + '">SUCCESS ODDS: <strong>' + pct + '%</strong>' +
            (req.smithingBonus > 0 ? ' (incl. +' + Math.round(req.smithingBonus * 100) + '% Smithing)' : '') +
          '</span>' +
          '<span class="ench-fail-note ' + riskCls + '">' + ((wardOk && uiState.wardOn) ? shownReq.wardFailLabel : req.failLabel) + '</span>' +
        '</div>' +
        wardHtml +
        costHtml +
        '<button type="button" class="btn btn-primary ench-go-btn' + (req.canAfford ? '' : ' disabled') + '" data-ench-do="' + selId + '"' + (req.canAfford ? '' : ' disabled') + '>' +
          (req.canAfford ? ('ENCHANT TO +' + req.next + ' (' + pct + '%)') : req.reason) +
        '</button>';
    }
    detailHtml += '</div>';

    return '<div class="ench-altar-grid">' + listHtml + detailHtml + '</div>';
  }

  function renderBlueprintsHtml() {
    let h = '<div class="bp-intro">Find rare Crafting Blueprints in Tier 2–4 Hot Zones, Locked Vaults &amp; Bosses. <strong>Extract alive</strong> with a blueprint in your pack to unlock its masterwork recipe permanently at the Workbench.</div>';
    h += '<div class="bp-grid">';
    for (let i = 0; i < BLUEPRINT_DEFS.length; i++) {
      const b = BLUEPRINT_DEFS[i];
      const learned = hasBlueprint(b.bpId);
      const it = b.item;
      h += '<div class="bp-card r-' + it.rarity + (learned ? ' learned' : ' locked') + '">' +
        '<div class="bp-card-top">' +
          '<span class="bp-ico">' + RS.Items.icon(it.id) + '</span>' +
          '<div class="bp-meta">' +
            '<div class="bp-name">' + it.name + '</div>' +
            '<div class="bp-stat">' + RS.Items.summary(it) + '</div>' +
          '</div>' +
          '<span class="bp-badge ' + (learned ? 'learned' : 'locked') + '">' + (learned ? 'LEARNED' : 'LOCKED') + '</span>' +
        '</div>' +
        '<div class="bp-foot">' +
          '<span>' + (learned ? 'Unlocked permanently at Workbench' : ('Drop source: ' + b.sourceHint)) + '</span>' +
          (learned ? '<button type="button" class="mini-btn" data-ench-goto-craft="1">CRAFT</button>' : '') +
        '</div>' +
      '</div>';
    }
    h += '</div>';
    return h;
  }

  function renderMilestonesHtml() {
    const order = RS.SKILL_ORDER || Object.keys(MILESTONES);
    let h = '<div class="bp-intro">Every skill unlocks permanent milestone perks at <strong>Lv 50</strong>, <strong>Lv 75</strong>, and <strong>Lv 99</strong> — plus an OSRS-style <strong>Skillcape</strong> with an in-raid Mastery Emote (press <strong>V</strong>).</div>';
    h += '<div class="ms-grid">';
    for (let i = 0; i < order.length; i++) {
      const sid = order[i];
      const sdef = RS.SKILLS && RS.SKILLS[sid];
      if (!sdef || !MILESTONES[sid]) continue;
      const lv = RS.Skills ? RS.Skills.level(sid) : 1;
      const ms = getSkillMilestones(sid);
      const canClaim = lv >= 99 && !hasSkillcape(sid);
      const ownedCape = lv >= 99 && hasSkillcape(sid);
      h += '<div class="ms-card" style="--sc:' + sdef.color + '">' +
        '<div class="ms-head">' +
          '<span class="ms-ico">' + RS.Icons.svg(sdef.icon) + '</span>' +
          '<span class="ms-name">' + sdef.name + '</span>' +
          '<span class="ms-lv">LV ' + lv + '</span>' +
        '</div>' +
        '<div class="ms-tiers">';
      for (let t = 0; t < ms.length; t++) {
        const m = ms[t];
        h += '<div class="ms-tier' + (m.unlocked ? ' unlocked' : '') + '">' +
          '<span class="ms-t-lv">LV ' + m.level + '</span>' +
          '<span class="ms-t-txt"><strong>' + m.name + '</strong> — ' + m.desc + '</span>' +
        '</div>';
      }
      h += '</div>';
      if (canClaim) {
        h += '<button type="button" class="mini-btn ms-claim-btn" data-claim-cape="' + sid + '">CLAIM ' + sdef.name.toUpperCase() + ' SKILLCAPE</button>';
      } else if (ownedCape) {
        h += '<div class="ms-cape-owned">✦ ' + MILESTONES[sid][99].capeName + ' Owned — Equip &amp; press V for Emote</div>';
      }
      h += '</div>';
    }
    h += '</div>';
    return h;
  }

  function renderPanel() {
    const body = document.getElementById('enchant-body');
    const subtabs = document.getElementById('enchant-subtabs');
    const tabCount = document.getElementById('enchant-tab-count');
    if (tabCount) {
      tabCount.textContent = learnedCount() + '/' + BLUEPRINT_DEFS.length;
    }
    if (subtabs) {
      const btns = subtabs.querySelectorAll('[data-ench-sub]');
      for (let i = 0; i < btns.length; i++) {
        btns[i].classList.toggle('active', btns[i].getAttribute('data-ench-sub') === uiState.subtab);
      }
    }
    if (!body) return;
    if (uiState.subtab === 'blueprints') body.innerHTML = renderBlueprintsHtml();
    else if (uiState.subtab === 'milestones') body.innerHTML = renderMilestonesHtml();
    else body.innerHTML = renderAltarHtml();
  }

  function initPanelEvents() {
    const panel = document.getElementById('panel-enchant');
    if (!panel || panel._enchWired) return;
    panel._enchWired = true;
    panel.addEventListener('click', function (e) {
      const sub = e.target.closest('[data-ench-sub]');
      if (sub) {
        uiState.subtab = sub.getAttribute('data-ench-sub');
        if (RS.Audio) RS.Audio.click();
        renderPanel();
        return;
      }
      const pick = e.target.closest('[data-ench-pick]');
      if (pick) {
        uiState.selectedItem = pick.getAttribute('data-ench-pick');
        uiState.wardOn = false; // choice resets on item change
        if (RS.Audio) RS.Audio.click();
        renderPanel();
        return;
      }
      const wardBox = e.target.closest('[data-ench-ward]');
      if (wardBox) {
        uiState.wardOn = !uiState.wardOn;
        if (RS.Audio) RS.Audio.click();
        renderPanel();
        return;
      }
      const go = e.target.closest('[data-ench-do]');
      if (go && !go.disabled) {
        const goId = go.getAttribute('data-ench-do');
        const goWard = uiState.wardOn && getRequirements(goId, { ward: true }).wardEligible === true;
        const res = enchant(goId, goWard ? { ward: true } : undefined);
        if (!res.ok) {
          if (RS.Audio) RS.Audio.deny();
          showPanelToast(res.reason || 'Cannot enchant', 'err');
        } else {
          if (res.success && RS.Audio && RS.Audio.craftDone) RS.Audio.craftDone();
          else if (!res.success && RS.Audio && RS.Audio.deny) RS.Audio.deny();
          showPanelToast(res.message, res.success ? 'ok' : (res.downgraded ? 'err' : 'warn'));
          if (RS.Home && RS.Home.renderAll) RS.Home.renderAll();
          else renderPanel();
        }
        return;
      }
      const claim = e.target.closest('[data-claim-cape]');
      if (claim) {
        const sid = claim.getAttribute('data-claim-cape');
        const res = claimSkillcape(sid);
        if (res.ok) {
          if (RS.Audio && RS.Audio.levelUp) RS.Audio.levelUp();
          showPanelToast(res.item.name + ' added to Bank!', 'ok');
          if (RS.Home && RS.Home.renderAll) RS.Home.renderAll();
          else renderPanel();
        } else {
          if (RS.Audio) RS.Audio.deny();
          showPanelToast(res.reason, 'warn');
        }
        return;
      }
      const gotoCraft = e.target.closest('[data-ench-goto-craft]');
      if (gotoCraft && RS.Home && RS.Home.setTab) {
        RS.Home.setTab('craft');
      }
    });
  }

  // Register blueprint items, recipes and Lv 99 skillcapes immediately on load.
  registerBlueprints();
  registerSkillcapes();

  RS.Enchanting = {
    MAX_ENCHANT: MAX_ENCHANT,
    ENCHANT_TIERS: ENCHANT_TIERS,
    BLUEPRINTS: BLUEPRINT_DEFS,
    MILESTONES: MILESTONES,
    isEnchantable: isEnchantable,
    getLevel: getLevel,
    setLevel: setLevel,
    weaponDamageMul: weaponDamageMul,
    weaponSpeedMul: weaponSpeedMul,
    weaponCritBonus: weaponCritBonus,
    valueMul: valueMul,
    labelWithEnchant: labelWithEnchant,
    applyGearEnchantStats: applyGearEnchantStats,
    getRequirements: getRequirements,
    enchant: enchant,
    onRaidLost: onRaidLost,
    hasBlueprint: hasBlueprint,
    learnBlueprint: learnBlueprint,
    learnedCount: learnedCount,
    blueprintForRecipe: function (recipeId) { return BLUEPRINT_BY_RECIPE[recipeId] || null; },
    blueprintById: function (bpId) { return BLUEPRINT_BY_ID[bpId] || null; },
    maybeAddBlueprintDrop: maybeAddBlueprintDrop,
    learnBlueprintsFromStacks: learnBlueprintsFromStacks,
    onRaidExtracted: onRaidExtracted,
    getSkillMilestones: getSkillMilestones,
    getPerks: getPerks,
    skillcapeId: skillcapeId,
    hasSkillcape: hasSkillcape,
    claimSkillcape: claimSkillcape,
    onSkillLevelUp: onSkillLevelUp,
    equippedSkillcape: equippedSkillcape,
    triggerSkillcapeEmote: triggerSkillcapeEmote,
    updateEmote: updateEmote,
    getEmoteCooldown: getEmoteCooldown,
    renderPanel: renderPanel,
    initPanelEvents: initPanelEvents,
  };
})();


// Raidscape — equipment slots, gear aggregation, set bonuses, level
// requirements and item-comparison math. Classic script on window.RS.
(function () {
  const RS = window.RS = window.RS || {};

  const SLOT_ORDER = ['head', 'cape', 'neck', 'weapon', 'shield', 'body', 'legs', 'gloves', 'boots', 'ring', 'ammo'];
  const SLOTS = {
    head:   { label: 'Head',     short: 'HEAD',   hint: 'Helm, hood or coif',      icon: 'helm' },
    cape:   { label: 'Cape',     short: 'CAPE',   hint: 'Cloak or cape',           icon: 'cape' },
    neck:   { label: 'Neck',     short: 'NECK',   hint: 'Amulet or pendant',       icon: 'amulet' },
    weapon: { label: 'Weapon',   short: 'WEAPON', hint: 'Blade, bow or implement', icon: 'sword' },
    shield: { label: 'Off-hand', short: 'OFF-HAND', hint: 'Shield or bulwark',     icon: 'shield' },
    body:   { label: 'Body',     short: 'BODY',   hint: 'Platebody, robe or jerkin', icon: 'plates' },
    legs:   { label: 'Legs',     short: 'LEGS',   hint: 'Platelegs, robes or chaps', icon: 'legs' },
    gloves: { label: 'Gloves',   short: 'GLOVES', hint: 'Gauntlets, gloves or bracers', icon: 'gloves' },
    boots:  { label: 'Boots',    short: 'BOOTS',  hint: 'Worn on your feet',       icon: 'boots' },
    ring:   { label: 'Ring',     short: 'RING',   hint: 'Ring or band',            icon: 'ring' },
    ammo:   { label: 'Ammo',     short: 'AMMO',   hint: 'Arrows or runes',         icon: 'arrow' },
  };

  // Stats that stack across worn gear. Anything not listed is a weapon/attack
  // field and is read straight off the equipped weapon definition.
  const STAT_DEFS = [
    { key: 'bonusHp',           label: 'Hitpoints',        fmt: function (v) { return '+' + Math.round(v); }, pct: false, dir: 'up' },
    { key: 'dr',                label: 'Damage resistance', fmt: function (v) { return (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'manaBonus',         label: 'Mana pool',        fmt: function (v) { return '+' + Math.round(v); }, pct: false, dir: 'up' },
    { key: 'manaRegenBonus',    label: 'Mana regen',       fmt: function (v) { return '+' + (Math.round(v * 10) / 10) + ' /s'; }, pct: false, dir: 'up' },
    { key: 'prayerBonus',       label: 'Prayer',           fmt: function (v) { return '+' + Math.round(v); }, pct: false, dir: 'up' },
    { key: 'meleeDamageMul',    label: 'Melee damage',     fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'magicDamageMul',    label: 'Magic damage',     fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'rangedDamageMul',   label: 'Ranged damage',    fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'meleeAccuracy',     label: 'Melee accuracy',   fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'magicAccuracy',     label: 'Magic accuracy',   fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'rangedAccuracy',    label: 'Ranged accuracy',  fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'critChance',        label: 'Critical chance',  fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'critMult',          label: 'Critical damage',  fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'meleeSpeedMul',     label: 'Swing speed',      fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'magicSpeedMul',     label: 'Cast speed',       fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'rangedSpeedMul',    label: 'Shot speed',       fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
    { key: 'manaCostReduction', label: 'Mana cost',        fmt: function (v) { return '-' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'down' },
    { key: 'moveSpeedMul',      label: 'Move speed',       fmt: function (v) { return '+' + (Math.round(v * 1000) / 10) + '%'; }, pct: true, dir: 'up' },
  ];
  const STAT_MAP = {};
  for (let i = 0; i < STAT_DEFS.length; i++) STAT_MAP[STAT_DEFS[i].key] = STAT_DEFS[i];

  // Caps keep stacked gear + set bonuses from breaking the combat maths.
  const CAPS = {
    dr: 0.85, critChance: 0.75, critMult: 2.0, manaCostReduction: 0.70,
    moveSpeedMul: 0.35, meleeDamageMul: 0.80, magicDamageMul: 0.80, rangedDamageMul: 0.80,
    meleeAccuracy: 0.60, magicAccuracy: 0.60, rangedAccuracy: 0.60,
    meleeSpeedMul: 0.50, magicSpeedMul: 0.50, rangedSpeedMul: 0.50,
    manaRegenBonus: 12, prayerBonus: 20,
  };

  // Cross-piece gem constellations: specific gem pairs socketed on TWO
  // different currently worn pieces awaken one shared magical resonance.
  // Derived only from the real native `sockets` arrays on the worn
  // definitions — never display names, inventory stock or unidentified gear
  // (unid defs carry no sockets). Each constellation is a single boolean per
  // loadout: repeating a gem across more pieces never stacks it, and the
  // bonus is capped by CAPS like every other aggregate stat.
  const GEM_CONSTELLATIONS = [
    {
      id: 'constellation_emberglass',
      name: 'Emberglass Constellation',
      color: '#ff7a45',
      gems: ['ruby', 'sapphire'],
      bonusLabel: 'Cut Ruby + Cut Sapphire on two worn pieces — +2% critical chance, −3% mana cost',
      desc: 'A Cut Ruby and a Cut Sapphire burning on two different worn pieces fuse emberglass across the gear.',
      mods: { critChance: 0.02, manaCostReduction: 0.03 },
    },
  ];

  function emptyGear() {
    const g = {};
    for (let i = 0; i < SLOT_ORDER.length; i++) g[SLOT_ORDER[i]] = null;
    return g;
  }

  function slotOf(def) {
    if (!def) return null;
    if (def.slot && SLOTS[def.slot]) return def.slot;
    if (def.cat === 'weapon') return 'weapon';
    if (def.cat === 'ammo') return 'ammo';
    if (def.cat === 'armor') return 'body';
    return null;
  }

  function slotLabel(slot) {
    return SLOTS[slot] ? SLOTS[slot].label : slot;
  }

  function slotIcon(slot) {
    return SLOTS[slot] ? SLOTS[slot].icon : 'plus';
  }

  function defaultLevel(id) {
    return RS.Skills && RS.Skills.level ? RS.Skills.level(id) : 1;
  }

  const SKILL_ABBR = {
    attack: 'ATK',
    strength: 'STR',
    defence: 'DEF',
    hitpoints: 'HP',
    magic: 'MAG',
    ranged: 'RNG',
    agility: 'AGI',
    scavenging: 'SCV',
    salvaging: 'SLV',
    crafting: 'CRF',
    smithing: 'SMI',
    runecrafting: 'RC',
  };

  function skillLabel(id) {
    if (RS.SKILLS && RS.SKILLS[id] && RS.SKILLS[id].name) return RS.SKILLS[id].name;
    return id.charAt(0).toUpperCase() + id.slice(1);
  }

  function skillAbbr(id) {
    return SKILL_ABBR[id] || skillLabel(id).slice(0, 3).toUpperCase();
  }

  function requirements(def, levelFn) {
    const rows = [];
    if (!def || !def.reqs) return rows;
    const lf = levelFn || defaultLevel;
    for (const skill in def.reqs) {
      const req = def.reqs[skill];
      const have = lf(skill);
      rows.push({ skill: skill, label: skillLabel(skill), abbr: skillAbbr(skill), req: req, have: have, ok: have >= req });
    }
    return rows;
  }

  function missingReqs(def, levelFn) {
    const rows = requirements(def, levelFn);
    const out = [];
    for (let i = 0; i < rows.length; i++) if (!rows[i].ok) out.push(rows[i]);
    return out;
  }

  function lockBadgeText(def, levelFn) {
    const miss = missingReqs(def, levelFn);
    if (!miss.length) return '';
    return miss[0].abbr + ' ' + miss[0].req;
  }

  function lockReasonText(def, levelFn) {
    const miss = missingReqs(def, levelFn);
    if (!miss.length) return '';
    if (miss.length === 1) {
      return 'Requires ' + miss[0].label + ' Lv ' + miss[0].req + ' (you are Lv ' + miss[0].have + ')';
    }
    return 'Requires ' + miss.map(function (m) { return m.label + ' Lv ' + m.req; }).join(', ');
  }

  function meetsReq(def, levelFn) {
    if (!def || !def.reqs) return true;
    const rows = requirements(def, levelFn);
    for (let i = 0; i < rows.length; i++) if (!rows[i].ok) return false;
    return true;
  }

  function canEquip(slot, def, levelFn) {
    if (!def || !SLOTS[slot]) return false;
    const s = slotOf(def);
    if (s !== slot) return false;
    return meetsReq(def, levelFn);
  }

  // Normalise a gear map (slot -> id) or array of defs/ids into slot -> def.
  function normalize(gearDefs, ammoCount) {
    const out = {};
    if (!gearDefs) return out;
    if (Array.isArray(gearDefs)) {
      for (let i = 0; i < gearDefs.length; i++) {
        const v = gearDefs[i];
        const rawDef = typeof v === 'string' ? RS.Items.get(v) : v;
        if (!rawDef || rawDef.id === undefined) continue;
        const def = (rawDef.temper === undefined) ? effectiveDef(rawDef) : rawDef;
        const slot = slotOf(def);
        if (!slot) continue;
        if (slot === 'ammo' && ammoCount !== undefined && ammoCount <= 0) continue;
        out[slot] = def;
      }
      return out;
    }
    for (const key in gearDefs) {
      let v = gearDefs[key];
      if (!v) continue;
      const rawDef = typeof v === 'string' ? RS.Items.get(v) : v;
      if (!rawDef) continue;
      const def = (rawDef.temper === undefined) ? effectiveDef(rawDef) : rawDef;
      const slot = SLOTS[key] ? key : slotOf(def);
      if (!slot || slotOf(def) !== slot) continue;
      if (slot === 'ammo' && ammoCount !== undefined && ammoCount <= 0) continue;
      out[slot] = def;
    }
    return out;
  }

  const MAX_TEMPER = 3;
  const TEMPER_LABELS = ['', 'Tempered', 'Refined', 'Masterwork'];

  function temperLevel(id) {
    if (!id) return 0;
    const key = typeof id === 'string' ? id : id.id;
    if (!key) return 0;
    if (RS.Save && RS.Save.getTemper) return RS.Save.getTemper(key);
    return 0;
  }

  function effectiveDef(defOrId, temperOverride) {
    const def = typeof defOrId === 'string' ? (RS.Items ? RS.Items.get(defOrId) : RS.ITEMS && RS.ITEMS[defOrId]) : defOrId;
    if (!def) return null;
    const rawLv = temperOverride !== undefined ? temperOverride : (typeof def.temper === 'number' ? def.temper : temperLevel(def.id));
    const lv = Math.max(0, Math.min(MAX_TEMPER, Math.floor(rawLv || 0)));
    if (lv <= 0) return def;
    const base = def._baseDef || def;
    const out = Object.assign({}, base);
    out._baseDef = base;
    out.temper = lv;
    out.baseName = base.name;
    out.name = base.name + ' +' + lv;
    out.value = Math.round((base.value || 0) * (1 + lv * 0.25));
    if (base.cat === 'weapon') {
      out.damage = Math.round((base.damage || 0) * (1 + lv * 0.08) + lv);
      if (base.manaPool) out.manaPool = Math.round(base.manaPool * (1 + lv * 0.06));
      if (base.fireRate) out.fireRate = Math.round(base.fireRate * (1 + lv * 0.03) * 100) / 100;
    } else if (base.cat === 'armor') {
      const slot = slotOf(base);
      if (base.bonusHp) out.bonusHp = Math.round(base.bonusHp * (1 + lv * 0.12) + lv * 3);
      else if (slot && slot !== 'ammo') out.bonusHp = lv * 4;
      if (base.dr) out.dr = Math.min(0.45, Math.round((base.dr + lv * 0.015) * 1000) / 1000);
      if (base.magicDamageMul) out.magicDamageMul = Math.round((base.magicDamageMul + lv * 0.02) * 1000) / 1000;
      if (base.rangedDamageMul) out.rangedDamageMul = Math.round((base.rangedDamageMul + lv * 0.02) * 1000) / 1000;
      if (base.meleeDamageMul) out.meleeDamageMul = Math.round((base.meleeDamageMul + lv * 0.02) * 1000) / 1000;
      if (base.critChance) out.critChance = Math.round((base.critChance + lv * 0.01) * 1000) / 1000;
      if (base.manaCostReduction) out.manaCostReduction = Math.round((base.manaCostReduction + lv * 0.01) * 1000) / 1000;
      if (base.manaBonus) out.manaBonus = Math.round(base.manaBonus * (1 + lv * 0.12) + lv * 2);
      if (base.prayerBonus) out.prayerBonus = Math.round(base.prayerBonus + lv * 2);
      if (base.carryBonus) out.carryBonus = Math.round((base.carryBonus + lv * 1.5) * 10) / 10;
      if (base.moveSpeedMul) out.moveSpeedMul = Math.round((base.moveSpeedMul + lv * 0.01) * 1000) / 1000;
      if (base.lootLuck) out.lootLuck = Math.round((base.lootLuck + lv * 0.02) * 1000) / 1000;
    }
    return out;
  }

  function gearDefsFromIds(gearIds, ammoCount) {
    return normalize(gearIds || {}, ammoCount);
  }

  function clampStat(key, v) {
    if (CAPS[key] !== undefined) return Math.max(0, Math.min(CAPS[key], v));
    return Math.max(0, v);
  }

  // Sum worn gear stats, then apply named-set bonuses for every set whose
  // piece count meets a bonus threshold. Returns:
  // { stats, pieces, pieceCounts, activeSets, totalWeight, gearValue, ammoCount }
  function aggregate(gearDefs, opts) {
    opts = opts || {};
    const ammoCount = (opts.ammoCount === undefined) ? 1 : Math.max(0, Math.floor(opts.ammoCount || 0));
    const pieces = normalize(gearDefs, opts.ammoCount === undefined ? undefined : ammoCount);
    const stats = {};
    for (let i = 0; i < STAT_DEFS.length; i++) stats[STAT_DEFS[i].key] = 0;
    const pieceCounts = {};
    let totalWeight = 0, gearValue = 0, count = 0;
    for (let i = 0; i < SLOT_ORDER.length; i++) {
      const slot = SLOT_ORDER[i];
      const def = pieces[slot];
      if (!def) continue;
      count++;
      const mult = (slot === 'ammo' && opts.ammoCount !== undefined) ? ammoCount : 1;
      if (mult <= 0) continue;
      totalWeight += def.weight * mult;
      gearValue += def.value * mult;
      for (let s = 0; s < STAT_DEFS.length; s++) {
        const k = STAT_DEFS[s].key;
        if (typeof def[k] === 'number' && isFinite(def[k])) stats[k] += def[k];
      }
      if (def.setId) pieceCounts[def.setId] = (pieceCounts[def.setId] || 0) + 1;
    }

    const activeSets = [];
    for (const setId in pieceCounts) {
      const set = RS.SETS && RS.SETS[setId];
      if (!set) continue;
      const pc = pieceCounts[setId];
      const bonuses = [];
      for (let b = 0; b < set.bonuses.length; b++) {
        const bonus = set.bonuses[b];
        const active = pc >= bonus.pieces;
        bonuses.push({ pieces: bonus.pieces, label: bonus.label, active: active, mods: bonus.mods || {} });
        if (active) {
          for (const k in bonus.mods) {
            if (typeof bonus.mods[k] === 'number' && STAT_MAP[k]) stats[k] += bonus.mods[k];
          }
        }
      }
      activeSets.push({
        id: setId, name: set.name, color: set.color, pieces: pc, total: set.bonuses.length,
        bonuses: bonuses, desc: set.desc || '',
      });
    }
    // Gem constellations: one entry per constellation with at least one of
    // its gems worn (active, or a partial one-of-two cue), stats added before
    // the shared CAPS pass so existing caps apply after the bonus.
    for (let ci = 0; ci < GEM_CONSTELLATIONS.length; ci++) {
      const con = GEM_CONSTELLATIONS[ci];
      const holders = [];
      for (let g = 0; g < con.gems.length; g++) {
        const slots = [];
        for (let i = 0; i < SLOT_ORDER.length; i++) {
          const def = pieces[SLOT_ORDER[i]];
          if (def && Array.isArray(def.sockets) && def.sockets.indexOf(con.gems[g]) !== -1) {
            slots.push(SLOT_ORDER[i]);
          }
        }
        holders.push(slots);
      }
      // Active only when two DISTINCT worn pieces carry (different) required
      // gems; one piece socketed with both gems alone is not a resonance.
      let active = false;
      for (let a = 0; a < holders.length && !active; a++) {
        for (let b = a + 1; b < holders.length && !active; b++) {
          for (let x = 0; x < holders[a].length && !active; x++) {
            for (let y = 0; y < holders[b].length; y++) {
              if (holders[a][x] !== holders[b][y]) active = true;
            }
          }
        }
      }
      const involved = {};
      let anyGem = false;
      for (let a = 0; a < holders.length; a++) {
        for (let x = 0; x < holders[a].length; x++) { involved[holders[a][x]] = true; anyGem = true; }
      }
      if (!anyGem) continue;
      activeSets.push({
        id: con.id, name: con.name, color: con.color,
        pieces: Object.keys(involved).length, total: 1,
        bonuses: [{ pieces: 2, label: con.bonusLabel, active: active, mods: active ? con.mods : {} }],
        desc: con.desc,
      });
      if (active) {
        for (const k in con.mods) {
          if (typeof con.mods[k] === 'number' && STAT_MAP[k]) stats[k] += con.mods[k];
        }
      }
    }
    if (RS.Enchanting && RS.Enchanting.applyGearEnchantStats) {
      gearValue += RS.Enchanting.applyGearEnchantStats(stats, pieces) || 0;
    }
    for (const k in CAPS) if (stats[k] > CAPS[k]) stats[k] = CAPS[k];
    return {
      stats: stats, pieces: pieces, pieceCounts: pieceCounts, activeSets: activeSets,
      totalWeight: Math.round(totalWeight * 10) / 10, gearValue: gearValue, count: count, ammoCount: ammoCount,
    };
  }

  // Format a single stat row; skips zero values.
  function wornStatRows(agg, opts) {
    const rows = [];
    if (!agg || !agg.stats) return rows;
    const showZero = opts && opts.showZero;
    for (let i = 0; i < STAT_DEFS.length; i++) {
      const d = STAT_DEFS[i];
      const v = agg.stats[d.key] || 0;
      if (v <= 0 && !showZero) continue;
      rows.push({ key: d.key, label: d.label, value: d.fmt(v), raw: v });
    }
    if (RS.Accuracy && RS.Accuracy.aggregateStyleBonuses) {
      const sb = RS.Accuracy.aggregateStyleBonuses(agg);
      const atkStr = RS.Accuracy.formatBonusMap(sb.atk);
      const defStr = RS.Accuracy.formatBonusMap(sb.def);
      if (atkStr) rows.push({ key: 'styleAtk', label: 'Attack bonuses', value: atkStr, raw: 1 });
      if (defStr) rows.push({ key: 'styleDef', label: 'Defence bonuses', value: defStr, raw: 1 });
    }
    return rows;
  }

  // Display-only enchant accounting: weapon damage shown to the player is the
  // effective (temper-applied) intrinsic damage times the paid enchant
  // multiplier, applied exactly once here. Combat applies the same
  // Enchanting.weaponDamageMul itself and effectiveDef/aggregates stay
  // enchant-free, so nothing double-counts. Nonweapons and unenchanted
  // weapons (multiplier 1) keep their raw values.
  function enchantDamageMul(def) {
    if (!def) return 1;
    return (RS.Enchanting && typeof RS.Enchanting.weaponDamageMul === 'function')
      ? RS.Enchanting.weaponDamageMul(def.id) : 1;
  }
  function displayWeaponDamage(def) {
    if (!def || typeof def.damage !== 'number') return null;
    return def.damage * enchantDamageMul(def);
  }
  function fmtWeaponDamage(v) {
    const n = Math.round(v * 10) / 10;
    return n % 1 === 0 ? String(n) : n.toFixed(1);
  }

  function weaponStatRows(def) {
    const rows = [];
    if (!def || def.cat !== 'weapon') return rows;
    const dmg = displayWeaponDamage(def);
    rows.push({ key: 'damage', label: 'Damage', value: dmg === null ? String(def.damage) : fmtWeaponDamage(dmg) });
    if (def.kind === 'melee') {
      rows.push({ key: 'fireRate', label: 'Swing rate', value: def.fireRate + ' /s' });
      rows.push({ key: 'reach', label: 'Reach', value: (def.reach / 16).toFixed(1) + ' m' });
    } else {
      rows.push({ key: 'fireRate', label: def.kind === 'ranged' ? 'Attack rate' : 'Cast rate', value: def.fireRate + ' /s' });
      if (def.manaCost !== undefined) rows.push({ key: 'manaCost', label: 'Mana cost', value: def.manaCost + ' / cast' });
      if (def.manaPool !== undefined) rows.push({ key: 'manaPool', label: 'Mana pool', value: String(def.manaPool) });
    }
    if (def.pierce) rows.push({ key: 'pierce', label: 'Pierce', value: String(def.pierce) });
    return rows;
  }

  function fmtDelta(d, pct) {
    if (!d) return '0';
    const sign = d > 0 ? '+' : '−';
    if (pct) return sign + (Math.round(Math.abs(d) * 1000) / 10) + '%';
    if (Math.abs(d) < 0.05) return '0';
    const n = Math.round(Math.abs(d) * 10) / 10;
    return sign + n;
  }

  function fmtRawStat(key, v) {
    const d = STAT_MAP[key];
    if (!d) return String(v);
    if (Math.abs(v) < 1e-9) return '0';
    return d.fmt(v);
  }

  function fmtWeaponRaw(key, def) {
    if (!def) return '—';
    switch (key) {
      case 'damage': {
        const d = displayWeaponDamage(def);
        return d === null ? String(def.damage) : fmtWeaponDamage(d);
      }
      case 'fireRate': return def.fireRate + ' /s';
      case 'manaCost': return def.manaCost !== undefined ? def.manaCost + ' / cast' : '—';
      case 'manaPool': return def.manaPool !== undefined ? String(def.manaPool) : '—';
      case 'reach': return def.reach ? (def.reach / 16).toFixed(1) + ' m' : '—';
      case 'pierce': return def.pierce ? String(def.pierce) : '—';
    }
    return '—';
  }

  // Compare equipping `candidateDef` in `slot` against what is currently worn.
  // Returns rows with before/after strings, numeric delta and a tone
  // ('pos' green, 'neg' red, 'flat' neutral), plus set-bonus notes and the
  // candidate's skill requirements.
  function compare(candidateDef, slot, gearDefs, levelFn, opts) {
    opts = opts || {};
    if (candidateDef && candidateDef.temper === undefined) candidateDef = effectiveDef(candidateDef);
    const ammoCount = opts.ammoCount;
    const before = aggregate(gearDefs, { ammoCount: ammoCount });
    const afterMap = {};
    for (const k in before.pieces) afterMap[k] = before.pieces[k];
    if (slot) afterMap[slot] = candidateDef || null;
    // Ammo preview must reflect the candidate's real owned stack, not the
    // currently worn ammoCount: quickEquip clamps the candidate stack by owned
    // stash stock and maxStack. Unowned/no candidate previews zero; comparing
    // unrelated gear keeps the existing ammoCount untouched.
    let candidateAmmo = 0;
    if (slot === 'ammo' && candidateDef) {
      const owned = (RS.Save && typeof RS.Save.stashCount === 'function')
        ? RS.Save.stashCount(candidateDef.id) : 0;
      candidateAmmo = Math.max(0, Math.min(Math.floor(owned || 0), candidateDef.maxStack || 99));
    }
    // Respect a zero-count ammo stack: no bonus if none are carried.
    const afterOpts = { ammoCount: (slot === 'ammo' || ammoCount !== undefined) ? (slot === 'ammo' ? candidateAmmo : ammoCount) : undefined };
    const after = aggregate(afterMap, afterOpts);
    const current = slot ? (before.pieces[slot] || null) : null;
    const rows = [];

    for (let i = 0; i < STAT_DEFS.length; i++) {
      const d = STAT_DEFS[i];
      const b = before.stats[d.key] || 0;
      const a = after.stats[d.key] || 0;
      const delta = a - b;
      if (Math.abs(delta) < 1e-6 && b === 0 && a === 0) continue;
      rows.push({
        key: d.key, label: d.label,
        before: b > 0 ? d.fmt(b) : '—', after: a > 0 ? d.fmt(a) : '—',
        delta: delta, deltaStr: fmtDelta(delta, d.pct),
        tone: delta > 0.0005 ? 'pos' : (delta < -0.0005 ? 'neg' : 'flat'),
        pct: d.pct,
      });
    }

    // Weapon attack fields (read from the item definitions, not the passive
    // aggregate) so damage, speed and mana cost deltas show for blades/bows.
    if (slot === 'weapon' && candidateDef) {
      const rateLabel = candidateDef.kind === 'melee' ? 'Swing rate'
        : (candidateDef.kind === 'ranged' ? 'Attack rate' : 'Cast rate');
      const fields = [['damage', 'Damage'], ['fireRate', rateLabel], ['manaCost', 'Mana cost'], ['manaPool', 'Mana pool'], ['reach', 'Reach']];
      for (let i = 0; i < fields.length; i++) {
        const key = fields[i][0];
        const curV0 = current && typeof current[key] === 'number' ? current[key] : null;
        const newV0 = typeof candidateDef[key] === 'number' ? candidateDef[key] : null;
        // Damage rows show the paid enchant multiplier once on both sides,
        // matching the details panel and actual combat; other stats untouched.
        const curV = (key === 'damage' && curV0 !== null) ? curV0 * enchantDamageMul(current) : curV0;
        const newV = (key === 'damage' && newV0 !== null) ? newV0 * enchantDamageMul(candidateDef) : newV0;
        if (curV === null && newV === null) continue;
        const delta = (newV === null ? 0 : newV) - (curV === null ? 0 : curV);
        // Lower mana cost is better; everything else is "higher is better".
        let tone;
        if (key === 'manaCost') tone = delta < 0 ? 'pos' : (delta > 0 ? 'neg' : 'flat');
        else tone = delta > 0 ? 'pos' : (delta < 0 ? 'neg' : 'flat');
        let deltaStr = '0';
        if (Math.abs(delta) >= 0.05) {
          const sign = delta > 0 ? '+' : '−';
          if (key === 'reach') {
            // Reach is stored in pixels (16 px = 1 m); display metres like the
            // before/after columns, keep the raw pixel delta on the row.
            deltaStr = sign + (Math.abs(delta) / 16).toFixed(1) + ' m';
          } else {
            deltaStr = sign + (Math.round(Math.abs(delta) * 10) / 10);
            if (key === 'fireRate') deltaStr += ' /s';
            else if (key === 'manaCost') deltaStr += ' / cast';
          }
        }
        rows.push({
          key: key, label: fields[i][1],
          before: current ? fmtWeaponRaw(key, current) : '—',
          after: fmtWeaponRaw(key, candidateDef),
          delta: delta, deltaStr: deltaStr, tone: tone, pct: false,
        });
      }
    }

    // Set bonus notes: sets touched by this slot's candidate/current piece, or
    // any set whose active bonus state changes.
    const setNotes = [];
    const touched = {};
    if (candidateDef && candidateDef.setId) touched[candidateDef.setId] = true;
    if (current && current.setId) touched[current.setId] = true;
    const setActive = function (list, id) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].id !== id) continue;
        for (let b = 0; b < list[i].bonuses.length; b++) if (list[i].bonuses[b].active) return true;
      }
      return false;
    };
    // Piece counts for notes: named sets count real pieceCounts; gem
    // constellations are not tracked in pieceCounts, so fall back to the
    // aggregate's own `.pieces` (distinct worn pieces involved). Never report
    // a constellation through pieceCounts (always 0) and never count two gems
    // on one piece as two pieces.
    const entryOf = function (agg, id) {
      for (let i = 0; i < agg.activeSets.length; i++) {
        if (agg.activeSets[i].id === id) return agg.activeSets[i];
      }
      return null;
    };
    const piecesOf = function (agg, id) {
      if (agg.pieceCounts[id] !== undefined) return agg.pieceCounts[id];
      const es = entryOf(agg, id);
      return es ? (es.pieces || 0) : 0;
    };
    // Union of before/after active sets so a set or constellation that exists
    // on only one side — e.g. the last gem-bearing piece removed, or a partial
    // first gem added — still gets an honest note instead of being skipped.
    const unionIds = [];
    const seenUnion = {};
    for (let i = 0; i < after.activeSets.length; i++) {
      const uid = after.activeSets[i].id;
      if (!seenUnion[uid]) { seenUnion[uid] = true; unionIds.push(uid); }
    }
    for (let i = 0; i < before.activeSets.length; i++) {
      const uid = before.activeSets[i].id;
      if (!seenUnion[uid]) { seenUnion[uid] = true; unionIds.push(uid); }
    }
    for (let i = 0; i < unionIds.length; i++) {
      const uid = unionIds[i];
      const as = entryOf(after, uid);
      const bs = entryOf(before, uid);
      const src = as || bs;
      const piecesBefore = piecesOf(before, uid);
      const piecesAfter = piecesOf(after, uid);
      const activeBefore = bs ? setActive(before.activeSets, uid) : false;
      const activeAfter = as ? setActive(after.activeSets, uid) : false;
      if (!touched[uid] && piecesBefore === piecesAfter && activeBefore === activeAfter) continue;
      setNotes.push({
        id: uid, name: src.name, color: src.color,
        piecesBefore: piecesBefore, piecesAfter: piecesAfter,
        bonuses: src.bonuses.map(function (bonus, idx) {
          const wasActive = (bs && bs.bonuses[idx]) ? bs.bonuses[idx].active : false;
          const nowActive = (as && as.bonuses[idx]) ? as.bonuses[idx].active : false;
          return { pieces: bonus.pieces, label: bonus.label, activeBefore: wasActive, activeAfter: nowActive, changed: wasActive !== nowActive };
        }),
      });
    }

    const reqRows = requirements(candidateDef, levelFn);
    const lf = levelFn || defaultLevel;
    return {
      slot: slot, candidate: candidateDef || null, current: current,
      rows: rows, setNotes: setNotes, reqRows: reqRows,
      compatible: candidateDef ? (slotOf(candidateDef) === slot && meetsReq(candidateDef, lf)) : false,
      alreadyEquipped: !!(candidateDef && current && current.id === candidateDef.id),
      before: before, after: after,
    };
  }

  RS.Equipment = {
    SLOT_ORDER: SLOT_ORDER,
    SLOTS: SLOTS,
    STAT_DEFS: STAT_DEFS,
    STAT_MAP: STAT_MAP,
    CAPS: CAPS,
    MAX_TEMPER: MAX_TEMPER,
    TEMPER_LABELS: TEMPER_LABELS,
    temperLevel: temperLevel,
    effectiveDef: effectiveDef,
    emptyGear: emptyGear,
    slotOf: slotOf,
    slotLabel: slotLabel,
    slotIcon: slotIcon,
    SKILL_ABBR: SKILL_ABBR,
    skillLabel: skillLabel,
    skillAbbr: skillAbbr,
    requirements: requirements,
    missingReqs: missingReqs,
    lockBadgeText: lockBadgeText,
    lockReasonText: lockReasonText,
    meetsReq: meetsReq,
    canEquip: canEquip,
    gearDefsFromIds: gearDefsFromIds,
    aggregate: aggregate,
    wornStatRows: wornStatRows,
    weaponStatRows: weaponStatRows,
    compare: compare,
    fmtDelta: fmtDelta,
    fmtRawStat: fmtRawStat,
    fmtWeaponRaw: fmtWeaponRaw,
  };
})();

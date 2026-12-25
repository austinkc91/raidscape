// Raidscape — Diablo-style unidentified rares/uniques, Identify Scrolls,
// Camp Sage NPC identification, and gem/rune socketing system.
// Classic script on window.RS.
(function () {
  const RS = window.RS = window.RS || {};

  // ------------------------------------------------------------------ gem & rune socket definitions
  const SOCKETABLES = {
    ruby: {
      key: 'ruby', itemId: 'gem_ruby', name: 'Cut Ruby', short: 'Ruby',
      color: '#ff4d4d', glow: 'rgba(255,77,77,0.55)', unsocketCost: 100,
      weaponDesc: '+18% Fire damage (burns foes)',
      armorDesc: '+24 Hitpoints, +4% Melee damage',
      weaponMods: { fireDamage: 0.18 },
      armorMods: { bonusHp: 24, meleeDamageMul: 0.04 },
    },
    sapphire: {
      key: 'sapphire', itemId: 'gem_sapphire', name: 'Cut Sapphire', short: 'Sapphire',
      color: '#4da3ff', glow: 'rgba(77,163,255,0.55)', unsocketCost: 100,
      weaponDesc: '+22 Mana pool, +1.4/s Mana regen, +12% Frost damage',
      armorDesc: '+26 Mana pool, +1.2/s Mana regen',
      weaponMods: { manaBonus: 22, manaRegenBonus: 1.4, frostDamage: 0.12 },
      armorMods: { manaBonus: 26, manaRegenBonus: 1.2 },
    },
    emerald: {
      key: 'emerald', itemId: 'gem_emerald', name: 'Cut Emerald', short: 'Emerald',
      color: '#43d986', glow: 'rgba(67,217,134,0.55)', unsocketCost: 110,
      weaponDesc: '+7% Crit chance, +18% Crit damage',
      armorDesc: '+5% Ranged damage, +4% Move speed',
      weaponMods: { critChance: 0.07, critMult: 0.18 },
      armorMods: { rangedDamageMul: 0.05, moveSpeedMul: 0.04 },
    },
    topaz: {
      key: 'topaz', itemId: 'gem_topaz', name: 'Cut Topaz', short: 'Topaz',
      color: '#f5c04f', glow: 'rgba(245,192,79,0.55)', unsocketCost: 110,
      weaponDesc: '+9% Attack/Cast speed, +12% Storm damage',
      armorDesc: '+4% Crit chance, +3 Prayer',
      weaponMods: { meleeSpeedMul: 0.09, magicSpeedMul: 0.09, rangedSpeedMul: 0.09, stormDamage: 0.12 },
      armorMods: { critChance: 0.04, prayerBonus: 3 },
    },
    amethyst: {
      key: 'amethyst', itemId: 'gem_amethyst', name: 'Cut Amethyst', short: 'Amethyst',
      color: '#c07bff', glow: 'rgba(192,123,255,0.55)', unsocketCost: 150,
      weaponDesc: '+6 Life on hit, +10% Magic damage',
      armorDesc: '+7% Magic damage, -6% Mana cost',
      weaponMods: { lifeOnHit: 6, magicDamageMul: 0.10 },
      armorMods: { magicDamageMul: 0.07, manaCostReduction: 0.06 },
    },
    diamond: {
      key: 'diamond', itemId: 'gem_diamond', name: 'Cut Diamond', short: 'Diamond',
      color: '#e8f4ff', glow: 'rgba(232,244,255,0.65)', unsocketCost: 160,
      weaponDesc: '+12% All weapon damage, +4% Accuracy',
      armorDesc: '+5% Damage resistance, +16 Hitpoints',
      weaponMods: { meleeDamageMul: 0.12, magicDamageMul: 0.12, rangedDamageMul: 0.12, meleeAccuracy: 0.04, magicAccuracy: 0.04, rangedAccuracy: 0.04 },
      armorMods: { dr: 0.05, bonusHp: 16 },
    },
    rfire: {
      key: 'rfire', itemId: 'rune_fire', name: 'Fire Rune', short: 'Fire Rune',
      color: '#ff7a3d', glow: 'rgba(255,122,61,0.5)', unsocketCost: 60,
      weaponDesc: '+10% Fire damage (burns foes)',
      armorDesc: '+12 Hitpoints, +2% Melee damage',
      weaponMods: { fireDamage: 0.10 },
      armorMods: { bonusHp: 12, meleeDamageMul: 0.02 },
    },
    rfrost: {
      key: 'rfrost', itemId: 'rune_frost', name: 'Frost Rune', short: 'Frost Rune',
      color: '#72d6ff', glow: 'rgba(114,214,255,0.5)', unsocketCost: 60,
      weaponDesc: '+12 Mana pool, +8% Frost damage',
      armorDesc: '+14 Mana pool, +2% Damage resistance',
      weaponMods: { manaBonus: 12, frostDamage: 0.08 },
      armorMods: { manaBonus: 14, dr: 0.02 },
    },
    rstorm: {
      key: 'rstorm', itemId: 'rune_storm', name: 'Storm Rune', short: 'Storm Rune',
      color: '#ffe066', glow: 'rgba(255,224,102,0.5)', unsocketCost: 75,
      weaponDesc: '+6% Attack/Cast speed, +8% Storm damage',
      armorDesc: '+3% Crit chance, +2% Move speed',
      weaponMods: { meleeSpeedMul: 0.06, magicSpeedMul: 0.06, rangedSpeedMul: 0.06, stormDamage: 0.08 },
      armorMods: { critChance: 0.03, moveSpeedMul: 0.02 },
    },
    rvoid: {
      key: 'rvoid', itemId: 'rune_void', name: 'Void Rune', short: 'Void Rune',
      color: '#a864ff', glow: 'rgba(168,100,255,0.5)', unsocketCost: 90,
      weaponDesc: '+4 Life on hit, +8% Magic damage',
      armorDesc: '+5% Magic damage, -4% Mana cost',
      weaponMods: { lifeOnHit: 4, magicDamageMul: 0.08 },
      armorMods: { magicDamageMul: 0.05, manaCostReduction: 0.04 },
    },
  };

  const ITEM_TO_SOCKET_KEY = {};
  for (const k in SOCKETABLES) ITEM_TO_SOCKET_KEY[SOCKETABLES[k].itemId] = k;

  const GEM_LIST = ['gem_ruby', 'gem_sapphire', 'gem_emerald', 'gem_topaz', 'gem_amethyst', 'gem_diamond'];

  const MAX_SOCKETS_BY_SLOT = {
    weapon: 3, body: 3,
    head: 2, legs: 2, shield: 2,
    gloves: 1, boots: 1, cape: 1, neck: 1, ring: 1,
  };

  const NPC_ID_COST = {
    common: 25,
    uncommon: 30,
    rare: 45,
    epic: 100,
    legendary: 220,
  };

  // ------------------------------------------------------------------ custom SVG gem icons
  const GEM_SVG_COLORS = {
    uncut_gem:    { main: '#7a8799', light: '#b8c4d4', dark: '#3f4a59', raw: true },
    gem_ruby:     { main: '#e63946', light: '#ff9aa2', dark: '#8c1420' },
    gem_sapphire: { main: '#2a7fff', light: '#99ccff', dark: '#113f8c' },
    gem_emerald:  { main: '#2ecc71', light: '#a3f7c4', dark: '#136b38' },
    gem_topaz:    { main: '#f0b429', light: '#fff0a6', dark: '#946208' },
    gem_amethyst: { main: '#a855f7', light: '#e5c2ff', dark: '#581c87' },
    gem_diamond:  { main: '#d8eeff', light: '#ffffff', dark: '#7aa6cc' },
  };

  function gemSvg(iconName, cls) {
    const c = GEM_SVG_COLORS[iconName];
    if (!c) return null;
    const cl = cls ? ' class="' + cls + '"' : '';
    if (c.raw) {
      return '<svg' + cl + ' viewBox="0 0 32 32" aria-hidden="true">' +
        '<polygon points="9,6 21,5 27,13 24,25 13,27 5,19" fill="' + c.main + '" stroke="' + c.dark + '" stroke-width="1.6"/>' +
        '<polygon points="9,6 21,5 17,14 10,13" fill="' + c.light + '" opacity="0.7"/>' +
        '<polygon points="17,14 27,13 24,25 16,21" fill="' + c.dark + '" opacity="0.55"/>' +
        '<polygon points="10,13 17,14 16,21 5,19" fill="' + c.main + '" opacity="0.85"/>' +
        '</svg>';
    }
    return '<svg' + cl + ' viewBox="0 0 32 32" aria-hidden="true">' +
      '<polygon points="16,3 27,12 22,28 10,28 5,12" fill="' + c.main + '" stroke="' + c.dark + '" stroke-width="1.6" stroke-linejoin="round"/>' +
      '<polygon points="16,3 22,12 10,12" fill="' + c.light + '" opacity="0.9"/>' +
      '<polygon points="10,12 22,12 16,24" fill="' + c.main + '"/>' +
      '<polygon points="5,12 10,12 16,24 10,28" fill="' + c.dark + '" opacity="0.45"/>' +
      '<polygon points="27,12 22,12 16,24 22,28" fill="' + c.dark + '" opacity="0.6"/>' +
      '<polygon points="16,3 27,12 22,12" fill="' + c.light + '" opacity="0.45"/>' +
      '<circle cx="14" cy="9" r="1.4" fill="#ffffff" opacity="0.95"/>' +
      '</svg>';
  }

  // ------------------------------------------------------------------ register items & recipes
  function registerItemsAndRecipes() {
    if (!RS.ITEMS) return;
    const NEW_ITEMS = {
      identify_scroll: {
        id: 'identify_scroll', name: 'Scroll of Identify', short: 'ID Scroll',
        cat: 'consumable', rarity: 'uncommon', value: 45, weight: 0.05, maxStack: 20, icon: 'scroll',
        isIdentifyScroll: true,
        desc: "A wax-sealed parchment inscribed with Elder Aldric's revelation sigil. Use in your Pack or Bank to unveil an unidentified item's hidden enchantments and sockets.",
      },
      uncut_gem: {
        id: 'uncut_gem', name: 'Uncut Gem', short: 'Uncut Gem',
        cat: 'material', rarity: 'uncommon', value: 75, weight: 0.15, maxStack: 25, icon: 'uncut_gem',
        desc: 'A rough crystalline stone pried from raid coffers and veins. Cut it at the Crafting Workbench into a socketable Ruby, Sapphire, Emerald, Topaz, Amethyst or Diamond.',
      },
      gem_ruby: {
        id: 'gem_ruby', name: 'Cut Ruby', short: 'Ruby',
        cat: 'material', rarity: 'rare', value: 165, weight: 0.1, maxStack: 20, icon: 'gem_ruby',
        socketable: true, gemKey: 'ruby',
        desc: 'A crimson gem pulsing with dragonfire. Socket into a Weapon (+18% Fire damage & burn) or Armour (+24 HP, +4% Melee damage).',
      },
      gem_sapphire: {
        id: 'gem_sapphire', name: 'Cut Sapphire', short: 'Sapphire',
        cat: 'material', rarity: 'rare', value: 165, weight: 0.1, maxStack: 20, icon: 'gem_sapphire',
        socketable: true, gemKey: 'sapphire',
        desc: 'A deep azure gem brimming with aether. Socket into a Weapon (+22 Mana, +1.4/s Regen, +12% Frost) or Armour (+26 Mana, +1.2/s Regen).',
      },
      gem_emerald: {
        id: 'gem_emerald', name: 'Cut Emerald', short: 'Emerald',
        cat: 'material', rarity: 'rare', value: 185, weight: 0.1, maxStack: 20, icon: 'gem_emerald',
        socketable: true, gemKey: 'emerald',
        desc: 'A keen verdant gem prized by assassins and rangers. Socket into a Weapon (+7% Crit chance, +18% Crit dmg) or Armour (+5% Ranged dmg, +4% Move speed).',
      },
      gem_topaz: {
        id: 'gem_topaz', name: 'Cut Topaz', short: 'Topaz',
        cat: 'material', rarity: 'rare', value: 175, weight: 0.1, maxStack: 20, icon: 'gem_topaz',
        socketable: true, gemKey: 'topaz',
        desc: 'A sun-bright stormstone humming with static. Socket into a Weapon (+9% Speed, +12% Storm dmg) or Armour (+4% Crit chance, +3 Prayer).',
      },
      gem_amethyst: {
        id: 'gem_amethyst', name: 'Cut Amethyst', short: 'Amethyst',
        cat: 'material', rarity: 'epic', value: 260, weight: 0.1, maxStack: 20, icon: 'gem_amethyst',
        socketable: true, gemKey: 'amethyst',
        desc: 'A royal violet crystal that siphons vitality. Socket into a Weapon (+6 Life on hit, +10% Magic dmg) or Armour (+7% Magic dmg, -6% Mana cost).',
      },
      gem_diamond: {
        id: 'gem_diamond', name: 'Cut Diamond', short: 'Diamond',
        cat: 'material', rarity: 'epic', value: 310, weight: 0.1, maxStack: 20, icon: 'gem_diamond',
        socketable: true, gemKey: 'diamond',
        desc: 'A flawless prism of pure radiance. Socket into a Weapon (+12% All dmg, +4% Accuracy) or Armour (+5% Damage resist, +16 HP).',
      },
    };
    for (const id in NEW_ITEMS) {
      if (!RS.ITEMS[id]) RS.ITEMS[id] = NEW_ITEMS[id];
    }

    // Mark existing elemental runes as socketable too (preserving their normal use).
    const runeMarks = [
      ['rune_fire', 'rfire'],
      ['rune_frost', 'rfrost'],
      ['rune_storm', 'rstorm'],
      ['rune_void', 'rvoid'],
    ];
    for (let i = 0; i < runeMarks.length; i++) {
      const def = RS.ITEMS[runeMarks[i][0]];
      if (def) {
        def.socketable = true;
        def.gemKey = runeMarks[i][1];
      }
    }

    // Append crafting recipes for Identify Scrolls and Cut Gems.
    if (Array.isArray(RS.RECIPES)) {
      const existing = {};
      for (let i = 0; i < RS.RECIPES.length; i++) existing[RS.RECIPES[i].id] = true;
      const NEW_RECIPES = [
        {
          id: 'identify_scroll', cat: 'runecrafting', skill: 'runecrafting',
          out: 'identify_scroll', count: 2, xp: 28, batch: true,
          req: { runecrafting: 1 },
          inputs: [{ id: 'ether', n: 2 }, { id: 'herb', n: 1 }],
        },
        {
          id: 'cut_ruby', cat: 'crafting', skill: 'crafting',
          out: 'gem_ruby', count: 1, xp: 95, batch: true,
          req: { crafting: 4 },
          inputs: [{ id: 'uncut_gem', n: 1 }, { id: 'rune_fire', n: 1 }],
        },
        {
          id: 'cut_sapphire', cat: 'crafting', skill: 'crafting',
          out: 'gem_sapphire', count: 1, xp: 95, batch: true,
          req: { crafting: 4 },
          inputs: [{ id: 'uncut_gem', n: 1 }, { id: 'rune_frost', n: 1 }],
        },
        {
          id: 'cut_emerald', cat: 'crafting', skill: 'crafting',
          out: 'gem_emerald', count: 1, xp: 120, batch: true,
          req: { crafting: 7 },
          inputs: [{ id: 'uncut_gem', n: 1 }, { id: 'herb', n: 2 }],
        },
        {
          id: 'cut_topaz', cat: 'crafting', skill: 'crafting',
          out: 'gem_topaz', count: 1, xp: 120, batch: true,
          req: { crafting: 7 },
          inputs: [{ id: 'uncut_gem', n: 1 }, { id: 'rune_storm', n: 1 }],
        },
        {
          id: 'cut_amethyst', cat: 'crafting', skill: 'crafting',
          out: 'gem_amethyst', count: 1, xp: 190, batch: true,
          req: { crafting: 14 },
          inputs: [{ id: 'uncut_gem', n: 1 }, { id: 'soul_gem', n: 1 }],
        },
        {
          id: 'cut_diamond', cat: 'crafting', skill: 'crafting',
          out: 'gem_diamond', count: 1, xp: 240, batch: true,
          req: { crafting: 18 },
          inputs: [{ id: 'uncut_gem', n: 2 }, { id: 'rare_core', n: 1 }],
        },
      ];
      const fresh = NEW_RECIPES.filter(function (r) { return !existing[r.id]; });
      if (RS.Crafting && RS.Crafting.registerRecipes) {
        RS.Crafting.registerRecipes(fresh);
      } else {
        for (let i = 0; i < fresh.length; i++) RS.RECIPES.push(fresh[i]);
      }
    }
  }

  // ------------------------------------------------------------------ dynamic item ID parser & builder
  // Formats:
  //   Unidentified: "unid__<trueId>"
  //   Socketed:     "<baseOrAffixId>__s<count>_<g0>.<g1>.<g2>"  (0 = empty socket)
  const SOCKET_RE = /^(.+)__s([1-3])_([a-z0-9.]+)$/;

  function isUnidentifiedId(id) {
    return typeof id === 'string' && id.indexOf('unid__') === 0;
  }

  function isUnidentified(defOrId) {
    if (!defOrId) return false;
    if (typeof defOrId === 'string') return isUnidentifiedId(defOrId);
    return !!defOrId.unidentified;
  }

  function parseSocketId(id) {
    if (typeof id !== 'string') return null;
    const m = SOCKET_RE.exec(id);
    if (!m) return null;
    const baseId = m[1];
    const count = parseInt(m[2], 10);
    const raw = m[3].split('.');
    if (raw.length !== count) return null;
    const sockets = [];
    for (let i = 0; i < count; i++) {
      const k = raw[i];
      if (k === '0') sockets.push(null);
      else if (SOCKETABLES[k]) sockets.push(k);
      else return null;
    }
    return { baseId: baseId, count: count, sockets: sockets };
  }

  function buildSocketId(baseId, sockets) {
    if (!baseId || !Array.isArray(sockets) || !sockets.length) return baseId;
    const parts = [];
    for (let i = 0; i < sockets.length; i++) parts.push(sockets[i] ? sockets[i] : '0');
    return baseId + '__s' + sockets.length + '_' + parts.join('.');
  }

  // Socket indices arriving from saves, the UI or scripted callers must be real
  // array indices: NaN / fractional / string / null / undefined must never reach
  // the mutation code below — a junk key would rebuild the SAME id and silently
  // eat the gem (socket) or charge the fee and mint a free gem (unsocket).
  function validSocketIndex(socketIndex, count) {
    return Number.isInteger(socketIndex) && socketIndex >= 0 && socketIndex < count;
  }

  function buildUnidId(trueId) {
    if (!trueId) return trueId;
    if (isUnidentifiedId(trueId)) return trueId;
    return 'unid__' + trueId;
  }

  function buildSocketedDef(id, parsed, baseDef) {
    if (!baseDef) return null;
    const out = {};
    for (const k in baseDef) out[k] = baseDef[k];
    out.id = id;
    out.base = baseDef.base || baseDef.id;
    out.socketBaseId = parsed.baseId;
    out.sockets = parsed.sockets.slice();
    out.socketCount = parsed.count;
    out.maxStack = 1;

    const isWeapon = baseDef.cat === 'weapon';
    let extraVal = parsed.count * 35;
    let filled = 0;
    for (let i = 0; i < parsed.sockets.length; i++) {
      const gk = parsed.sockets[i];
      if (!gk) continue;
      const g = SOCKETABLES[gk];
      if (!g) continue;
      filled++;
      const gemDef = RS.ITEMS[g.itemId];
      if (gemDef) extraVal += Math.round((gemDef.value || 80) * 0.65);
      const mods = isWeapon ? g.weaponMods : g.armorMods;
      for (const stat in mods) {
        const cur = typeof out[stat] === 'number' ? out[stat] : 0;
        out[stat] = Math.round((cur + mods[stat]) * 10000) / 10000;
      }
    }
    out.value = Math.round((baseDef.value || 50) + extraVal);
    out.filledSockets = filled;
    return out;
  }

  function buildUnidDef(id) {
    const trueId = id.slice(6);
    const trueDef = ensureItemDef(trueId);
    if (!trueDef) return null;
    const rootDef = (trueDef.base && RS.ITEMS[trueDef.base]) ? RS.ITEMS[trueDef.base] : trueDef;
    const rc = (RS.RARITY && RS.RARITY[trueDef.rarity]) || { name: 'Rare' };
    const slot = RS.Equipment ? RS.Equipment.slotOf(trueDef) : (trueDef.slot || trueDef.cat);
    const slotLabel = (RS.Equipment && slot) ? RS.Equipment.slotLabel(slot) : (trueDef.cat === 'weapon' ? 'Weapon' : 'Armour');
    return {
      id: id,
      base: rootDef.id,
      hiddenId: trueId,
      unidentified: true,
      name: 'Unidentified ' + rootDef.name,
      short: '? ' + (rootDef.short || rootDef.name),
      cat: 'material',
      origCat: trueDef.cat,
      origSlot: slot || null,
      rarity: trueDef.rarity || 'rare',
      tier: trueDef.tier || null,
      icon: trueDef.icon || rootDef.icon || 'crate',
      weight: trueDef.weight || 1,
      value: Math.max(25, Math.round((rootDef.value || trueDef.value || 80) * 0.65)),
      maxStack: 1,
      desc: 'A ' + rc.name.toLowerCase() + ' ' + slotLabel.toLowerCase() + ' veiled in arcane mist. Its true enchantments, stats, and sockets remain hidden until identified with a Scroll of Identify or by Elder Aldric at Camp.',
    };
  }

  function ensureItemDef(id) {
    if (typeof id !== 'string' || !id) return null;
    if (RS.ITEMS && RS.ITEMS[id]) return RS.ITEMS[id];
    if (isUnidentifiedId(id)) {
      const def = buildUnidDef(id);
      if (def && RS.ITEMS) RS.ITEMS[id] = def;
      return def;
    }
    const parsed = parseSocketId(id);
    if (parsed) {
      const def = buildSocketedDef(id, parsed, ensureItemDef(parsed.baseId));
      if (def && RS.ITEMS) RS.ITEMS[id] = def;
      return def;
    }
    return null;
  }

  // ------------------------------------------------------------------ wrap RS.Items helpers cleanly
  function wrapItemHelpers() {
    if (!RS.Items || RS.Items._socketsWrapped) return;
    RS.Items._socketsWrapped = true;

    const origGet = RS.Items.get;
    RS.Items.get = function (id) {
      return origGet(id) || ensureItemDef(id);
    };

    const origIcon = RS.Items.icon;
    RS.Items.icon = function (id, cls) {
      const def = RS.Items.get(id);
      const iconName = (def && def.icon) || id;
      const custom = gemSvg(iconName, cls);
      if (custom) return custom;
      return origIcon(id, cls);
    };

    const origBankCat = RS.Items.bankCategory;
    if (origBankCat) {
      RS.Items.bankCategory = function (def) {
        if (def && def.unidentified) {
          if (def.origCat === 'weapon') return 'weapon';
          if (def.origCat === 'armor') return 'armor';
          return 'valuable';
        }
        if (def && def.isIdentifyScroll) return 'consumable';
        return origBankCat(def);
      };
    }

    const origSummary = RS.Items.summary;
    RS.Items.summary = function (def) {
      if (!def) return '';
      if (def.unidentified) return 'UNIDENTIFIED · Hidden stats & sockets';
      if (def.isIdentifyScroll) return 'Identifies 1 rare/epic/legendary item';
      if (def.socketable && def.gemKey && SOCKETABLES[def.gemKey]) {
        const g = SOCKETABLES[def.gemKey];
        return 'SOCKET GEM · Wpn: ' + g.weaponDesc.split(',')[0];
      }
      let s = origSummary(def);
      if (def.sockets && def.sockets.length) {
        const filled = def.filledSockets || 0;
        s += ' · ' + filled + '/' + def.sockets.length + ' SOCKETS';
      }
      return s;
    };

    const origStats = RS.Items.stats;
    RS.Items.stats = function (def) {
      if (!def) return [];
      if (def.unidentified) {
        return [
          ['Status', 'Unidentified'],
          ['Hidden Stats', '??? (Identify to reveal)'],
          ['Possible Sockets', '???'],
          ['Identify', 'Use Scroll of Identify or Elder Aldric'],
        ];
      }
      if (def.socketable && def.gemKey && SOCKETABLES[def.gemKey]) {
        const g = SOCKETABLES[def.gemKey];
        return [
          ['In Weapon', g.weaponDesc],
          ['In Armour', g.armorDesc],
          ['Removal Cost', g.unsocketCost + ' gp at Camp'],
        ];
      }
      const rows = origStats(def);
      if (def.fireDamage > 0) rows.push(['Fire damage', '+' + Math.round(def.fireDamage * 100) + '% (burns foes)']);
      if (def.frostDamage > 0) rows.push(['Frost damage', '+' + Math.round(def.frostDamage * 100) + '% (chills foes)']);
      if (def.stormDamage > 0) rows.push(['Storm damage', '+' + Math.round(def.stormDamage * 100) + '%']);
      if (def.lifeOnHit > 0) rows.push(['Life on hit', '+' + Math.round(def.lifeOnHit) + ' HP']);
      if (def.sockets && def.sockets.length) {
        const names = [];
        for (let i = 0; i < def.sockets.length; i++) {
          const gk = def.sockets[i];
          names.push(gk && SOCKETABLES[gk] ? SOCKETABLES[gk].short : 'Empty');
        }
        rows.push(['Sockets (' + (def.filledSockets || 0) + '/' + def.sockets.length + ')', names.join(' · ')]);
      }
      return rows;
    };
  }

  // ------------------------------------------------------------------ loot post-processing
  function maxSocketsFor(def) {
    if (!def || (def.cat !== 'weapon' && def.cat !== 'armor')) return 0;
    const slot = RS.Equipment ? RS.Equipment.slotOf(def) : def.slot;
    if (!slot || slot === 'ammo') return 0;
    return MAX_SOCKETS_BY_SLOT[slot] || 1;
  }

  function rollSocketCount(def, rng, isBoss) {
    const maxS = maxSocketsFor(def);
    if (maxS <= 0) return 0;
    const r = def.rarity || 'common';
    let chance = 0;
    if (r === 'uncommon') chance = isBoss ? 0.35 : 0.20;
    else if (r === 'rare') chance = isBoss ? 0.65 : 0.45;
    else if (r === 'epic') chance = isBoss ? 0.85 : 0.70;
    else if (r === 'legendary') chance = 0.92;
    else return 0;
    if (rng() >= chance) return 0;

    let n = 1;
    if (maxS >= 2) {
      const p2 = r === 'legendary' ? 0.85 : (r === 'epic' ? 0.55 : (r === 'rare' ? 0.32 : 0));
      if (rng() < p2) n = 2;
    }
    if (maxS >= 3 && n === 2) {
      const p3 = r === 'legendary' ? 0.50 : (r === 'epic' ? 0.24 : 0);
      if (rng() < p3) n = 3;
    }
    return n;
  }

  function shouldDropUnidentified(def, rng, isBoss) {
    if (!def || def.unidentified) return false;
    if (def.cat !== 'weapon' && def.cat !== 'armor') return false;
    const r = def.rarity || 'common';
    if (def.unique) return rng() < 0.92;
    if (r === 'legendary') return rng() < (isBoss ? 0.92 : 0.85);
    if (r === 'epic') return rng() < (isBoss ? 0.80 : 0.68);
    if (r === 'rare') return rng() < (isBoss ? 0.55 : 0.45);
    return false;
  }

  function addLootStack(items, id, count) {
    if (!RS.Items.get(id) || count <= 0) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].id === id) { items[i].count += count; return; }
    }
    items.push({ id: id, count: count });
  }

  // Roll sockets + unidentified veil for one gear piece. Returns the new ID.
  function rollGearSocketsAndVeil(id, def, rand, isBoss) {
    let curId = id;
    // 1) Roll sockets
    if (!def.sockets) {
      const sc = rollSocketCount(def, rand, isBoss);
      if (sc > 0) {
        const empty = [];
        for (let k = 0; k < sc; k++) empty.push(null);
        curId = buildSocketId(curId, empty);
        def = ensureItemDef(curId) || def;
      }
    }
    // 2) Roll unidentified veil on rare/epic/legendary/unique drops
    if (shouldDropUnidentified(def, rand, isBoss)) {
      curId = buildUnidId(curId);
      ensureItemDef(curId);
    }
    return curId;
  }

  // Called at the end of loot.js rollFromTable & rollBossDrop.
  function postProcessLoot(items, tier, rng, isBoss, opts) {
    if (!Array.isArray(items) || !items.length) return items;
    const rand = typeof rng === 'function' ? rng : Math.random;
    const t = Math.max(1, Math.min(4, tier || 1));

    for (let i = 0; i < items.length; i++) {
      const st = items[i];
      if (!st || !st.id || isUnidentifiedId(st.id)) continue;
      let def = RS.Items.get(st.id);
      if (!def || (def.cat !== 'weapon' && def.cat !== 'armor')) continue;
      const n = Math.max(1, Math.floor(st.count || 1));
      if (n === 1) {
        st.id = rollGearSocketsAndVeil(st.id, def, rand, isBoss);
        continue;
      }
      // Gear stacks of count > 1: roll each piece individually, then merge only
      // pieces whose resulting IDs are identical.
      const rolled = [];
      for (let c = 0; c < n; c++) {
        const rid = rollGearSocketsAndVeil(st.id, def, rand, isBoss);
        let merged = false;
        for (let r = 0; r < rolled.length; r++) {
          if (rolled[r].id === rid) { rolled[r].count += 1; merged = true; break; }
        }
        if (!merged) rolled.push({ id: rid, count: 1 });
      }
      st.id = rolled[0].id;
      st.count = rolled[0].count;
      if (rolled.length > 1) {
        items.splice.apply(items, [i + 1, 0].concat(rolled.slice(1)));
        i += rolled.length - 1;
      }
    }

    // 3) Bonus drops: Identify Scrolls & Gems
    // (opts.skipBonus: used when post-processing a few items appended to a pile
    // that already received its bonus roll.)
    if (opts && opts.skipBonus) return items;
    const scrollChance = isBoss ? 0.85 : (t >= 3 ? 0.24 : (t === 2 ? 0.16 : 0.10));
    if (rand() < scrollChance) {
      addLootStack(items, 'identify_scroll', isBoss ? (1 + (rand() < 0.5 ? 1 : 0)) : 1);
    }

    const uncutChance = isBoss ? 0.70 : (t >= 3 ? 0.22 : (t === 2 ? 0.13 : 0.06));
    if (rand() < uncutChance) {
      addLootStack(items, 'uncut_gem', isBoss ? (1 + (rand() < 0.4 ? 1 : 0)) : 1);
    }

    const cutGemChance = isBoss ? 0.78 : (t >= 4 ? 0.20 : (t === 3 ? 0.11 : (t === 2 ? 0.04 : 0)));
    if (rand() < cutGemChance) {
      const pool = t >= 3 || isBoss ? GEM_LIST : GEM_LIST.slice(0, 4);
      const gid = pool[Math.floor(rand() * pool.length)];
      addLootStack(items, gid, 1);
    }

    return items;
  }

  // ------------------------------------------------------------------ combat on-hit bonuses
  function getCombatBonuses(player) {
    const out = { fireDamage: 0, frostDamage: 0, stormDamage: 0, lifeOnHit: 0 };
    if (!player) return out;
    const seen = {};
    function addDef(def) {
      if (!def) return;
      if (def.fireDamage > 0) out.fireDamage += def.fireDamage;
      if (def.frostDamage > 0) out.frostDamage += def.frostDamage;
      if (def.stormDamage > 0) out.stormDamage += def.stormDamage;
      if (def.lifeOnHit > 0) out.lifeOnHit += def.lifeOnHit;
    }
    if (player.inv && player.inv.gearIds) {
      for (const slot in player.inv.gearIds) {
        const id = player.inv.gearIds[slot];
        if (!id) continue;
        seen[slot] = true;
        addDef(RS.Items.get(id));
      }
    }
    if (!seen.weapon && player.weapon && player.weapon.def) {
      addDef(player.weapon.def);
    }
    return out;
  }

  function onPlayerHit(combat, en, baseDmg, ang, hx, hy) {
    if (!combat || !combat.player || !en) return false;
    const p = combat.player;
    const b = getCombatBonuses(p);
    if (b.fireDamage <= 0 && b.frostDamage <= 0 && b.stormDamage <= 0 && b.lifeOnHit <= 0) return false;

    const fx = hx !== undefined ? hx : en.x;
    const fy = hy !== undefined ? hy : en.y;
    let killed = false;

    if (en.alive && b.fireDamage > 0) {
      const extra = Math.max(1, Math.round(baseDmg * Math.min(0.85, b.fireDamage)));
      if (en.hit(extra, ang, combat, fx, fy)) killed = true;
      const dealt = Math.max(0, en.lastHitDamage || 0);
      if (dealt > 0) {
        if (combat.raid) combat.raid.damageDealt += dealt;
        if (RS.Render && RS.Render.spawnFloat) {
          RS.Render.spawnFloat('+' + dealt + ' FIRE', fx, fy - 24, '#ff6b35', 11);
        }
      }
    }
    if (en.alive && b.frostDamage > 0) {
      const extra = Math.max(1, Math.round(baseDmg * Math.min(0.85, b.frostDamage)));
      if (en.hit(extra, ang, combat, fx, fy)) killed = true;
      const dealt = Math.max(0, en.lastHitDamage || 0);
      if (dealt > 0) {
        if (combat.raid) combat.raid.damageDealt += dealt;
        if (RS.Render && RS.Render.spawnFloat) {
          RS.Render.spawnFloat('+' + dealt + ' FROST', fx, fy - 36, '#6fd8ff', 11);
        }
      }
      if (typeof en.slowT === 'number') en.slowT = Math.max(en.slowT, 1.4);
      else en.slowT = 1.4;
    }
    if (en.alive && b.stormDamage > 0) {
      const extra = Math.max(1, Math.round(baseDmg * Math.min(0.85, b.stormDamage)));
      if (en.hit(extra, ang, combat, fx, fy)) killed = true;
      const dealt = Math.max(0, en.lastHitDamage || 0);
      if (dealt > 0) {
        if (combat.raid) combat.raid.damageDealt += dealt;
        if (RS.Render && RS.Render.spawnFloat) {
          RS.Render.spawnFloat('+' + dealt + ' STORM', fx, fy - 30, '#ffe066', 11);
        }
      }
    }
    if (b.lifeOnHit > 0 && typeof p.maxHp === 'number' && p.hp < p.maxHp) {
      const heal = Math.min(p.maxHp - p.hp, Math.round(b.lifeOnHit));
      if (heal > 0) {
        p.hp = Math.min(p.maxHp, p.hp + heal);
        if (RS.Render && RS.Render.spawnFloat) {
          RS.Render.spawnFloat('+' + heal, p.x, p.y - 30, '#72f59d', 11);
        }
      }
    }
    return killed;
  }

  // ------------------------------------------------------------------ identify actions (raid & camp)
  function countRaidScrolls(inv) {
    if (!inv) return 0;
    let n = 0;
    for (let i = 0; i < inv.items.length; i++) {
      if (inv.items[i].id === 'identify_scroll') n += inv.items[i].count;
    }
    if (Array.isArray(inv.consumables)) {
      for (let i = 0; i < inv.consumables.length; i++) {
        if (inv.consumables[i].id === 'identify_scroll') n += inv.consumables[i].count;
      }
    }
    return n;
  }

  function consumeRaidScroll(inv) {
    if (!inv) return false;
    for (let i = 0; i < inv.items.length; i++) {
      if (inv.items[i].id === 'identify_scroll' && inv.items[i].count > 0) {
        inv.items[i].count -= 1;
        if (inv.items[i].count <= 0) inv.items.splice(i, 1);
        return true;
      }
    }
    if (Array.isArray(inv.consumables)) {
      for (let i = 0; i < inv.consumables.length; i++) {
        if (inv.consumables[i].id === 'identify_scroll' && inv.consumables[i].count > 0) {
          inv.consumables[i].count -= 1;
          if (inv.consumables[i].count <= 0) inv.consumables.splice(i, 1);
          return true;
        }
      }
    }
    return false;
  }

  function identifyInRaid(loot, packIndex) {
    if (!loot || !loot.inv) return { ok: false, msg: 'No pack' };
    const inv = loot.inv;
    const st = inv.items[packIndex];
    if (!st || !isUnidentifiedId(st.id)) return { ok: false, msg: 'Not unidentified' };
    const def = RS.Items.get(st.id);
    if (!def || !def.hiddenId) return { ok: false, msg: 'Invalid item' };
    if (countRaidScrolls(inv) <= 0) return { ok: false, msg: 'Need Scroll of Identify' };

    const trueDef = ensureItemDef(def.hiddenId);
    if (!trueDef) return { ok: false, msg: 'Reveal failed' };

    // Remove one unidentified item & one scroll, then insert revealed item.
    const trueId = trueDef.id;
    st.count -= 1;
    if (st.count <= 0) inv.items.splice(packIndex, 1);
    consumeRaidScroll(inv);
    inv.items.push({ id: trueId, count: 1 });

    if (RS.Audio) {
      if (RS.Audio.shrineBuff) RS.Audio.shrineBuff();
      else if (RS.Audio.craftDone) RS.Audio.craftDone();
    }
    if (RS.Render && RS.Render.spawnFloat && loot.player) {
      const rc = (RS.RARITY && RS.RARITY[trueDef.rarity]) || { color: '#ffd166' };
      RS.Render.spawnFloat('IDENTIFIED: ' + trueDef.name.toUpperCase(), loot.player.x, loot.player.y - 40, rc.color, 13);
    }
    showReveal([trueDef], 'Scroll of Identify');
    return { ok: true, id: trueId, def: trueDef };
  }

  function npcCostFor(def) {
    if (!def) return 45;
    return NPC_ID_COST[def.rarity || 'rare'] || 45;
  }

  function identifyInStash(id, useNpc) {
    if (!RS.Save || !isUnidentifiedId(id)) return { ok: false, msg: 'Not unidentified' };
    if (RS.Save.stashCount(id) <= 0) return { ok: false, msg: 'Not in bank' };
    const def = RS.Items.get(id);
    if (!def || !def.hiddenId) return { ok: false, msg: 'Invalid item' };
    const trueDef = ensureItemDef(def.hiddenId);
    if (!trueDef) return { ok: false, msg: 'Reveal failed' };

    const cost = useNpc ? npcCostFor(def) : 0;
    if (useNpc) {
      if (RS.Save.stashCount('coins') < cost) {
        if (RS.Audio) RS.Audio.deny();
        return { ok: false, msg: 'Need ' + cost + ' gp' };
      }
    } else {
      if (RS.Save.stashCount('identify_scroll') < 1) {
        if (RS.Audio) RS.Audio.deny();
        return { ok: false, msg: 'Need Scroll of Identify' };
      }
    }

    // Durable transaction (same contract as quest turn-in): the charge and the
    // reveal must land in storage together or not at all. txBegin snapshots the
    // profile, every stash debit/credit is checked, and txCommit performs the
    // single observable write. On any failure the exact profile is restored and
    // no reveal/audio/refresh feedback fires, so a retry after storage recovery
    // charges and reveals exactly once — no false success, no lost scrolls.
    const failed = function () {
      if (RS.Audio) RS.Audio.deny();
      return { ok: false, msg: 'Identification failed — try again' };
    };
    RS.Save.txBegin();
    let txOk = true;
    try {
      if (useNpc) {
        if (!RS.Save.removeFromStash('coins', cost)) txOk = false;
      } else {
        if (!RS.Save.removeFromStash('identify_scroll', 1)) txOk = false;
      }
      if (txOk && !RS.Save.removeFromStash(id, 1)) txOk = false;
      if (txOk) {
        // addToStash is a void API that can silently no-op; require the
        // revealed identity's stash count to actually rise by exactly 1, so a
        // no-op/short credit fails the transaction closed instead of faking a
        // successful reveal.
        const beforeCredit = RS.Save.stashCount(trueDef.id);
        RS.Save.addToStash([{ id: trueDef.id, count: 1 }], true);
        if (RS.Save.stashCount(trueDef.id) !== beforeCredit + 1) txOk = false;
      }
    } catch (err) {
      txOk = false;
    }
    if (!txOk || !RS.Save.txCommit()) {
      RS.Save.txAbort();
      return failed();
    }

    if (RS.Audio) {
      if (RS.Audio.shrineBuff) RS.Audio.shrineBuff();
      else if (RS.Audio.craftDone) RS.Audio.craftDone();
    }
    showReveal([trueDef], useNpc ? 'Elder Aldric — Camp Sage' : 'Scroll of Identify');
    if (RS.Home && RS.Home.refresh) RS.Home.refresh();
    if (RS.Home && RS.Home.openDetail) RS.Home.openDetail(trueDef.id);
    return { ok: true, id: trueDef.id, def: trueDef };
  }

  function listUnidentifiedInStash() {
    const out = [];
    if (!RS.Save || !RS.Save.data || !Array.isArray(RS.Save.data.stash)) return out;
    const stash = RS.Save.data.stash;
    for (let i = 0; i < stash.length; i++) {
      if (stash[i].count > 0 && isUnidentifiedId(stash[i].id)) {
        const def = RS.Items.get(stash[i].id);
        if (def) out.push({ id: stash[i].id, count: stash[i].count, def: def });
      }
    }
    return out;
  }

  function identifyAllInStash(useNpc) {
    const list = listUnidentifiedInStash();
    if (!list.length) return { ok: false, count: 0 };
    const revealed = [];
    let scrolls = RS.Save.stashCount('identify_scroll');
    let coins = RS.Save.stashCount('coins');

    // Durable transaction (same contract as identifyInStash / quest turn-in):
    // the whole affordable batch — every charge, item removal and reveal — is
    // one snapshot/commit unit. Legitimate partial affordability is preserved
    // (the loop simply stops when coins/scrolls run out, never consuming more
    // than available), but any unexpected debit/credit failure mid-batch aborts
    // the entire transaction with no loss, no partial credit and no success
    // feedback; the single txCommit write makes real storage success observable.
    const failed = function (msg) {
      if (RS.Audio) RS.Audio.deny();
      return { ok: false, count: 0, msg: msg };
    };
    RS.Save.txBegin();
    let txOk = true;
    try {
      for (let i = 0; i < list.length && txOk; i++) {
        const entry = list[i];
        for (let c = 0; c < entry.count; c++) {
          const trueDef = ensureItemDef(entry.def.hiddenId);
          if (!trueDef) continue;
          if (useNpc) {
            const cost = npcCostFor(entry.def);
            if (coins < cost) break;
            if (!RS.Save.removeFromStash('coins', cost)) { txOk = false; break; }
            coins -= cost;
          } else {
            if (scrolls < 1) break;
            if (!RS.Save.removeFromStash('identify_scroll', 1)) { txOk = false; break; }
            scrolls -= 1;
          }
          if (!RS.Save.removeFromStash(entry.id, 1)) { txOk = false; break; }
          // Same exact-credit check as identifyInStash: a no-op/short credit
          // mid-batch aborts the whole transaction, never a partial reveal.
          const beforeCredit = RS.Save.stashCount(trueDef.id);
          RS.Save.addToStash([{ id: trueDef.id, count: 1 }], true);
          if (RS.Save.stashCount(trueDef.id) !== beforeCredit + 1) { txOk = false; break; }
          revealed.push(trueDef);
        }
      }
    } catch (err) {
      txOk = false;
    }
    if (!txOk) {
      RS.Save.txAbort();
      return failed('Identification failed — try again');
    }
    if (!revealed.length) {
      RS.Save.txAbort();
      return failed(useNpc ? 'Not enough coins' : 'Need Scroll of Identify');
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return failed('Identification failed — try again');
    }
    if (RS.Audio) {
      if (RS.Audio.levelUp) RS.Audio.levelUp();
      else if (RS.Audio.craftDone) RS.Audio.craftDone();
    }
    showReveal(revealed, useNpc ? 'Elder Aldric — Camp Sage' : 'Scroll of Identify');
    if (RS.Home && RS.Home.refresh) RS.Home.refresh();
    return { ok: true, count: revealed.length, revealed: revealed };
  }

  // ------------------------------------------------------------------ socketing & unsocketing
  function swapEquippedGearId(oldId, newId) {
    if (!RS.Save || !RS.Save.data || !RS.Save.data.loadout || !RS.Save.data.loadout.gear) return;
    const gear = RS.Save.data.loadout.gear;
    for (const slot in gear) {
      if (gear[slot] === oldId) {
        gear[slot] = newId;
        if (slot === 'weapon') RS.Save.data.loadout.weapon = newId;
        if (slot === 'body') RS.Save.data.loadout.armor = newId;
        break;
      }
    }
  }

  // Socketing/unsocketing changes the item ID, but enchant (+1..+10) and temper
  // levels are stored per item ID. Carry them over to the new ID. If another
  // copy of oldId is still in the bank, copy instead of moving so that copy
  // keeps its levels.
  function transferGearLevels(oldId, newId) {
    if (!oldId || !newId || oldId === newId || !RS.Save || !RS.Save.data) return;
    const d = RS.Save.data;
    const oldRemains = RS.Save.stashCount ? RS.Save.stashCount(oldId) > 0 : false;
    const maps = ['enchantments', 'tempered'];
    for (let i = 0; i < maps.length; i++) {
      const m = d[maps[i]];
      if (!m || typeof m !== 'object') continue;
      const lv = Math.floor(Number(m[oldId]) || 0);
      if (lv <= 0) continue;
      const cur = Math.floor(Number(m[newId]) || 0);
      m[newId] = Math.max(cur, lv);
      if (!oldRemains) delete m[oldId];
    }
  }

  function socketGem(itemId, socketIndex, gemItemId) {
    if (!RS.Save) return { ok: false, msg: 'Save unavailable' };
    const parsed = parseSocketId(itemId);
    if (!parsed) return { ok: false, msg: 'Item has no sockets' };
    if (!validSocketIndex(socketIndex, parsed.count)) return { ok: false, msg: 'Invalid socket' };
    if (parsed.sockets[socketIndex]) return { ok: false, msg: 'Socket already filled' };
    const gk = ITEM_TO_SOCKET_KEY[gemItemId];
    if (!gk || !SOCKETABLES[gk]) return { ok: false, msg: 'Not socketable' };
    if (RS.Save.stashCount(itemId) < 1) return { ok: false, msg: 'Item not in bank' };
    if (RS.Save.stashCount(gemItemId) < 1) return { ok: false, msg: 'Gem not in bank' };

    const nextSockets = parsed.sockets.slice();
    nextSockets[socketIndex] = gk;
    const newId = buildSocketId(parsed.baseId, nextSockets);
    const newDef = ensureItemDef(newId);
    if (!newDef) return { ok: false, msg: 'Socket failed' };

    // All-or-nothing on the durable Save transaction: exact per-ID debit/credit
    // count deltas (gear out, gem out, socketed copy in), level transfer,
    // equipped-ID swap, loadout normalization and the single commit write all
    // share one tx snapshot. A refused, silent, short or over mutation, a
    // validator that throws, or a failed commit write rolls back to the exact
    // pre-operation profile with zero persistent writes and no success UI/audio.
    if (RS.Save.txOpen && RS.Save.txOpen()) return { ok: false, msg: 'Busy — try again' };
    RS.Save.txBegin();
    try {
      const preGear = RS.Save.stashCount(itemId);
      const preGem = RS.Save.stashCount(gemItemId);
      const preNew = RS.Save.stashCount(newId);
      if (!RS.Save.removeFromStash(itemId, 1) || RS.Save.stashCount(itemId) !== preGear - 1) throw new Error('gear debit failed');
      if (!RS.Save.removeFromStash(gemItemId, 1) || RS.Save.stashCount(gemItemId) !== preGem - 1) throw new Error('gem debit failed');
      RS.Save.addToStash([{ id: newId, count: 1 }], true);
      if (RS.Save.stashCount(newId) !== preNew + 1) throw new Error('socketed credit failed');
      transferGearLevels(itemId, newId);
      swapEquippedGearId(itemId, newId);
      RS.Save.validateLoadout(true);
    } catch (err) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Socket failed — Bank unchanged' };
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Socket failed — storage unchanged' };
    }

    if (RS.Audio) {
      if (RS.Audio.keyUnlock) RS.Audio.keyUnlock();
      else if (RS.Audio.craftDone) RS.Audio.craftDone();
    }
    if (RS.Home && RS.Home.refresh) RS.Home.refresh();
    if (RS.Home && RS.Home.openDetail) RS.Home.openDetail(newId);
    return { ok: true, id: newId, def: newDef };
  }

  function unsocketGem(itemId, socketIndex) {
    if (!RS.Save) return { ok: false, msg: 'Save unavailable' };
    const parsed = parseSocketId(itemId);
    if (!parsed) return { ok: false, msg: 'Item has no sockets' };
    if (!validSocketIndex(socketIndex, parsed.count)) return { ok: false, msg: 'Invalid socket' };
    const gk = parsed.sockets[socketIndex];
    if (!gk || !SOCKETABLES[gk]) return { ok: false, msg: 'Socket is empty' };
    const g = SOCKETABLES[gk];
    const cost = g.unsocketCost || 80;
    if (RS.Save.stashCount(itemId) < 1) return { ok: false, msg: 'Item not in bank' };
    if (RS.Save.stashCount('coins') < cost) {
      if (RS.Audio) RS.Audio.deny();
      return { ok: false, msg: 'Need ' + cost + ' gp to remove ' + g.name };
    }

    const nextSockets = parsed.sockets.slice();
    nextSockets[socketIndex] = null;
    const newId = buildSocketId(parsed.baseId, nextSockets);
    const newDef = ensureItemDef(newId);
    if (!newDef) return { ok: false, msg: 'Unsocket failed' };

    // All-or-nothing on the durable Save transaction: exact per-ID deltas
    // (coin fee + gear out; empty gear and returned gem in), level transfer,
    // equipped swap, normalization and the single commit write share one tx
    // snapshot. Any refused/silent/short/over/throwing mutation or a failed
    // commit write rolls back to the exact pre-operation profile with zero
    // persistent writes and no success UI/audio.
    if (RS.Save.txOpen && RS.Save.txOpen()) return { ok: false, msg: 'Busy — try again' };
    RS.Save.txBegin();
    try {
      const preCoins = RS.Save.stashCount('coins');
      const preGear = RS.Save.stashCount(itemId);
      const preNew = RS.Save.stashCount(newId);
      const preGem = RS.Save.stashCount(g.itemId);
      if (!RS.Save.removeFromStash('coins', cost) || RS.Save.stashCount('coins') !== preCoins - cost) throw new Error('fee debit failed');
      if (!RS.Save.removeFromStash(itemId, 1) || RS.Save.stashCount(itemId) !== preGear - 1) throw new Error('gear debit failed');
      RS.Save.addToStash([{ id: newId, count: 1 }], true);
      if (RS.Save.stashCount(newId) !== preNew + 1) throw new Error('gear credit failed');
      RS.Save.addToStash([{ id: g.itemId, count: 1 }], true);
      if (RS.Save.stashCount(g.itemId) !== preGem + 1) throw new Error('gem credit failed');
      transferGearLevels(itemId, newId);
      swapEquippedGearId(itemId, newId);
      RS.Save.validateLoadout(true);
    } catch (err) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Unsocket failed — Bank unchanged' };
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Unsocket failed — storage unchanged' };
    }

    if (RS.Audio) RS.Audio.click();
    if (RS.Home && RS.Home.refresh) RS.Home.refresh();
    if (RS.Home && RS.Home.openDetail) RS.Home.openDetail(newId);
    return { ok: true, id: newId, def: newDef, returnedGem: g.itemId };
  }

  function availableSocketablesInStash() {
    const out = [];
    if (!RS.Save) return out;
    for (const k in SOCKETABLES) {
      const g = SOCKETABLES[k];
      const count = RS.Save.stashCount(g.itemId);
      if (count > 0) out.push({ key: k, info: g, count: count, def: RS.Items.get(g.itemId) });
    }
    return out;
  }

  // ------------------------------------------------------------------ UI helpers (pips, badges, detail panel, sage banner, reveal modal)
  function socketPipsHtml(def, compact) {
    if (!def) return '';
    if (def.unidentified) {
      return '<span class="rs-unid-pill" title="Unidentified — hidden stats &amp; sockets">?</span>';
    }
    if (!def.sockets || !def.sockets.length) return '';
    let h = '<span class="rs-sock-pips' + (compact ? ' compact' : '') + '" title="Sockets: ' + (def.filledSockets || 0) + '/' + def.sockets.length + '">';
    for (let i = 0; i < def.sockets.length; i++) {
      const gk = def.sockets[i];
      if (gk && SOCKETABLES[gk]) {
        const g = SOCKETABLES[gk];
        h += '<i class="rs-pip filled" style="--pip-c:' + g.color + ';--pip-g:' + g.glow + '" title="' + g.name + '"></i>';
      } else {
        h += '<i class="rs-pip empty" title="Empty socket"></i>';
      }
    }
    h += '</span>';
    return h;
  }

  // Injects/updates the Elder Aldric Camp Sage bar above the Bank grid when unidentified items exist.
  function renderSageBanner(stashGridEl) {
    if (!stashGridEl || !stashGridEl.parentNode) return;
    let bar = document.getElementById('rs-sage-banner');
    const unids = listUnidentifiedInStash();
    if (!unids.length) {
      if (bar) bar.classList.add('hidden');
      return;
    }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'rs-sage-banner';
      bar.className = 'rs-sage-banner';
      stashGridEl.parentNode.insertBefore(bar, stashGridEl);
      bar.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-sage-act]');
        if (!btn || btn.disabled) return;
        const act = btn.getAttribute('data-sage-act');
        if (act === 'id-all-scroll') identifyAllInStash(false);
        else if (act === 'id-all-npc') identifyAllInStash(true);
      });
    }
    let totalItems = 0;
    let totalNpcCost = 0;
    for (let i = 0; i < unids.length; i++) {
      totalItems += unids[i].count;
      totalNpcCost += npcCostFor(unids[i].def) * unids[i].count;
    }
    const scrolls = RS.Save ? RS.Save.stashCount('identify_scroll') : 0;
    const coins = RS.Save ? RS.Save.stashCount('coins') : 0;
    const canScroll = scrolls > 0;
    const canNpc = coins >= npcCostFor(unids[0].def);

    bar.classList.remove('hidden');
    bar.innerHTML =
      '<div class="rs-sage-info">' +
        '<span class="rs-sage-badge">?</span>' +
        '<div>' +
          '<div class="rs-sage-title">Elder Aldric · ' + totalItems + ' Unidentified ' + (totalItems === 1 ? 'Item' : 'Items') + '</div>' +
          '<div class="rs-sage-sub">Scrolls in bank: <strong>' + scrolls + '</strong> · Coins: <strong>' + coins + ' gp</strong></div>' +
        '</div>' +
      '</div>' +
      '<div class="rs-sage-btns">' +
        '<button type="button" class="btn btn-primary btn-sm" data-sage-act="id-all-scroll"' + (canScroll ? '' : ' disabled') + '>Use Scrolls (' + Math.min(scrolls, totalItems) + ')</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-sage-act="id-all-npc"' + (canNpc ? '' : ' disabled') + '>Aldric ID All (' + totalNpcCost + ' gp)</button>' +
      '</div>';
  }

  let activePickerSlot = null;
  // Sage's Omen Lens: broad omen for the currently selected relic only.
  // Cleared whenever the selected item changes; never touches save/RNG/state.
  let omenState = null; // { itemId, text } | null

  // Renders the Identify / Socket panel inside Home Base's item detail sheet.
  // Inline failure feedback inside the sockets detail box (the camp toast API is
  // not exported, and a denied action must be visible where the player clicked).
  function sockNotice(box, msg) {
    if (!box) return;
    const old = box.querySelector('.rs-ds-notice');
    if (old) old.remove();
    const el = document.createElement('div');
    el.className = 'rs-ds-notice';
    el.textContent = msg || 'Socket failed';
    box.appendChild(el);
  }

  // ------------------------------------------------- Sage's Omen Lens (free, read-only)
  // Reveals only a broad lore omen: combat archetype + socket band. Never gems,
  // affixes, true ids, exact socket counts or stats. Pure derivation from the
  // already-hidden definition — no RNG, no currency, no save or state writes.
  function omenArchetypeOf(hiddenDef) {
    if (!hiddenDef) return null;
    const kind = hiddenDef.kind;
    if (kind === 'melee' || kind === 'ranged' || kind === 'magic') return kind;
    const slot = (RS.Equipment && RS.Equipment.slotOf) ? RS.Equipment.slotOf(hiddenDef) : null;
    if (hiddenDef.cat === 'armor' || slot === 'body' || slot === 'shield' || slot === 'head' || slot === 'legs' || slot === 'gloves' || slot === 'boots' || slot === 'cape') return 'armour';
    if (hiddenDef.cat === 'ammo' || slot === 'ammo') return 'ranged';
    if (hiddenDef.cat === 'weapon' || slot === 'weapon') return 'melee';
    return null;
  }

  function omenSocketBand(hiddenDef) {
    const n = (hiddenDef && Array.isArray(hiddenDef.sockets)) ? hiddenDef.sockets.length : 0;
    if (n >= 3) return 'three-plus';
    if (n >= 1) return 'one-or-two';
    return 'none';
  }

  // Public, strictly-scoped omen read: {archetype, socketBand} or null.
  function readOmen(unidentifiedId) {
    if (!isUnidentifiedId(unidentifiedId)) return null;
    // Fail closed BEFORE any definition work: when a bank profile is loaded,
    // an exact id the bank does not hold has nothing to read, and reading it
    // must never materialize arbitrary unowned definitions into RS.ITEMS.
    // stashCount is a pure raw-stash scan (no def lookup), so this is read-only.
    if (RS.Save && RS.Save.data && Array.isArray(RS.Save.data.stash) && RS.Save.stashCount(unidentifiedId) <= 0) return null;
    const def = ensureItemDef(unidentifiedId);
    if (!def || !def.unidentified || !def.hiddenId) return null;
    if (isUnidentifiedId(def.hiddenId)) return null; // never omen a veil-of-a-veil
    const hiddenDef = ensureItemDef(def.hiddenId);
    if (!hiddenDef || hiddenDef.unidentified) return null;
    // A veil the bank no longer holds has been revealed (or lost): nothing
    // left to read. Only enforced when a bank profile is actually loaded so
    // stack siblings (same hidden id, still unidentified) stay readable.
    if (RS.Save && RS.Save.data && Array.isArray(RS.Save.data.stash) && RS.Save.stashCount(unidentifiedId) <= 0) return null;
    const archetype = omenArchetypeOf(hiddenDef);
    if (!archetype) return null;
    return { archetype: archetype, socketBand: omenSocketBand(hiddenDef) };
  }

  // ---- Field omen at a real Wayfarer rest (raid-side, pure & fail-closed) ----
  // The shelter route may glance a sealed relic beside the #657 stone ring, but
  // only where the whole chain is genuine: this raid's own LootSystem stack, a
  // living player standing at an actual storm-region campfire inside an active
  // timed raid. Every guard runs BEFORE any lookup, and the field path never
  // materialises defs (no ensureItemDef, no cache writes) — it reads only the
  // already-registered RS.ITEMS entries, so a forged pack entry can never teach
  // the registry a fake identity. Band text comes from omenSocketBand alone.
  function omenRaidContext(loot, packIndex, expectedVeilId) {
    if (!loot || !loot.inv || !Array.isArray(loot.inv.items)) return null;
    const player = loot.player, world = loot.world, raid = loot.raid;
    if (!player || !world || !raid) return null;
    if (loot.inv.player !== player || loot.inv.world !== world) return null;
    if (!raid.region || raid.region.id !== 'storm') return null;
    if (!world.region || world.region.id !== 'storm') return null;
    if (world.isDungeon) return null;
    if (!Number.isFinite(player.x) || !Number.isFinite(player.y)) return null;
    if (!player.alive) return null;
    if (raid.state !== 'active') return null;
    if (!(raid.timeLeft > 0)) return null;
    if (typeof world.campfireAt !== 'function') return null;
    if (!world.campfireAt(player.x, player.y)) return null;
    if (!Number.isInteger(packIndex) || packIndex < 0 || packIndex >= loot.inv.items.length) return null;
    const stack = loot.inv.items[packIndex];
    if (!stack || typeof stack.id !== 'string') return null;
    if (!Number.isFinite(stack.count) || !(stack.count > 0)) return null;
    if (typeof expectedVeilId !== 'string' || !isUnidentifiedId(expectedVeilId)) return null;
    if (stack.id !== expectedVeilId) return null;
    const def = RS.ITEMS ? RS.ITEMS[stack.id] : null;
    if (!def || !def.unidentified || !def.hiddenId) return null;
    if (isUnidentifiedId(def.hiddenId)) return null;
    const hiddenDef = RS.ITEMS[def.hiddenId];
    if (!hiddenDef || hiddenDef.unidentified) return null;
    return hiddenDef;
  }

  // Offer-side boolean for the pack sheet: true only when a genuine rest makes
  // this exact stack eligible. Never reveals the hidden identity.
  function canReadOmenInRaid(loot, packIndex, expectedVeilId) {
    return !!omenRaidContext(loot, packIndex, expectedVeilId);
  }

  // The glance itself: EXACT { socketBand } or null. Read-only — no archetype,
  // no scroll, no charge, no save, no stats, no RNG.
  function readOmenInRaid(loot, packIndex, expectedVeilId) {
    const hiddenDef = omenRaidContext(loot, packIndex, expectedVeilId);
    if (!hiddenDef) return null;
    return { socketBand: omenSocketBand(hiddenDef) };
  }

  function omenFlavour(omen) {
    const archText = {
      melee: 'A warlike edge hums beneath the veil — this relic hungers for close battle.',
      ranged: 'A distant twang of bowstring and wind clings to this relic — fate favours the hunter.',
      magic: 'Arcane sparks swirl at the veil\u2019s hem — woven for a wielder of spells.',
      armour: 'A sheltering warmth radiates from the veil — wrought to guard its bearer.',
    }[omen.archetype] || 'The veil stirs, but its shape remains unclear.';
    const bandText = {
      'none': 'No socket-hunger stirs within.',
      'one-or-two': 'One or two sockets yearn to be filled.',
      'three-plus': 'Three or more sockets await gems within.',
    }[omen.socketBand] || '';
    return archText + ' ' + bandText;
  }

  // Build a temporary variant and subtract its base stats. Only ensureItemDef
  // should register variants in the catalog shared with the Item Wiki.
  function socketBonusTotalHtml(def, socketIndex, gemKey) {
    const parsed = parseSocketId(def && def.id);
    if (!parsed || !validSocketIndex(socketIndex, parsed.count)) return '';
    if (parsed.sockets[socketIndex]) return '';
    if (!gemKey || !SOCKETABLES[gemKey]) return '';
    const rootDef = RS.ITEMS && RS.ITEMS[parsed.baseId];
    if (!rootDef) return '';
    // parseSocketId returns a fresh array, independent of the owned item.
    parsed.sockets[socketIndex] = gemKey;
    const nextDef = buildSocketedDef(buildSocketId(parsed.baseId, parsed.sockets), parsed, rootDef);
    const delta = function (stat) {
      const a = typeof nextDef[stat] === 'number' ? nextDef[stat] : 0;
      const b = typeof rootDef[stat] === 'number' ? rootDef[stat] : 0;
      return Math.round((a - b) * 10000) / 10000;
    };
    const pctTxt = function (v) {
      const p = v * 100;
      return Math.abs(p - Math.round(p)) < 1e-6 ? String(Math.round(p)) : String(Math.round(p * 10) / 10);
    };
    const firstNonZero = function () {
      for (let i = 0; i < arguments.length; i++) {
        const v = delta(arguments[i]);
        if (v) return v;
      }
      return 0;
    };
    const parts = [];
    const addPct = function (v, label) { if (v) parts.push('+' + pctTxt(v) + '% ' + label); };
    addPct(delta('fireDamage'), 'Fire damage');
    addPct(delta('frostDamage'), 'Frost damage');
    addPct(delta('stormDamage'), 'Storm damage');
    addPct(delta('meleeDamageMul'), 'Melee damage');
    addPct(delta('rangedDamageMul'), 'Ranged damage');
    addPct(delta('magicDamageMul'), 'Magic damage');
    addPct(delta('moveSpeedMul'), 'Move speed');
    // Attack/cast and accuracy trios are parallel per-style stats the gem
    // descriptions present as one bonus — show the bucket once, never thrice.
    addPct(firstNonZero('meleeSpeedMul', 'magicSpeedMul', 'rangedSpeedMul'), 'Attack/Cast speed');
    addPct(firstNonZero('meleeAccuracy', 'magicAccuracy', 'rangedAccuracy'), 'Accuracy');
    addPct(delta('critChance'), 'Crit chance');
    addPct(delta('critMult'), 'Crit damage');
    addPct(delta('dr'), 'Damage resistance');
    addPct(delta('manaCostReduction'), 'Mana cost reduction');
    const hp = delta('bonusHp'); if (hp) parts.push('+' + hp + ' Hitpoints');
    const mana = delta('manaBonus'); if (mana) parts.push('+' + mana + ' Mana');
    const regen = delta('manaRegenBonus'); if (regen) parts.push('+' + (Math.round(regen * 10) / 10) + '/s Mana regen');
    const loh = delta('lifeOnHit'); if (loh) parts.push('+' + loh + ' Life on hit');
    const prayer = delta('prayerBonus'); if (prayer) parts.push('+' + prayer + ' Prayer');
    if (!parts.length) return '';
    return 'Socket Total: ' + parts.join(', ');
  }

  function renderDetailExtra(def, detailEl) {
    if (!detailEl) return;
    let box = document.getElementById('rs-detail-sockets');
    if (!box) {
      box = document.createElement('div');
      box.id = 'rs-detail-sockets';
      box.className = 'rs-detail-sockets hidden';
      // UI Fix #4: sockets / identify sit directly under the item header.
      const head = detailEl.querySelector('.detail-head');
      if (head && head.parentNode === detailEl) detailEl.insertBefore(box, head.nextSibling);
      else {
        const actions = document.getElementById('detail-actions');
        if (actions && actions.parentNode) actions.parentNode.insertBefore(box, actions);
        else detailEl.appendChild(box);
      }
      box.addEventListener('click', function (e) {
        const b = e.target.closest('[data-sock-act]');
        if (!b || b.disabled) return;
        const act = b.getAttribute('data-sock-act');
        const itemId = b.getAttribute('data-item');
        const idx = parseInt(b.getAttribute('data-idx') || '-1', 10);
        if (act === 'id-scroll') identifyInStash(itemId, false);
        else if (act === 'id-npc') identifyInStash(itemId, true);
        else if (act === 'read-omen') {
          const omen = readOmen(itemId);
          omenState = omen ? { itemId: itemId, text: omenFlavour(omen) }
                           : { itemId: itemId, text: 'The arcane mists swirl, but reveal nothing more.' };
          renderDetailExtra(RS.Items.get(itemId), detailEl);
        }
        else if (act === 'pick-gem') {
          activePickerSlot = (activePickerSlot === idx) ? null : idx;
          renderDetailExtra(RS.Items.get(itemId), detailEl);
        } else if (act === 'do-socket') {
          const gemId = b.getAttribute('data-gem');
          activePickerSlot = null;
          const res = socketGem(itemId, idx, gemId);
          if (!res || !res.ok) sockNotice(box, (res && res.msg) || 'Socket failed');
        } else if (act === 'unsocket') {
          activePickerSlot = null;
          const res = unsocketGem(itemId, idx);
          if (!res || !res.ok) sockNotice(box, (res && res.msg) || 'Unsocket failed');
        }
      });
    }

    if (!def) {
      box.classList.add('hidden');
      box.innerHTML = '';
      activePickerSlot = null;
      omenState = null;
      return;
    }

    // The omen belongs to one selected relic: selecting a different item resets it.
    if (!omenState || omenState.itemId !== def.id) omenState = null;

    // Case 1: Unidentified item
    if (def.unidentified) {
      activePickerSlot = null;
      const scrolls = RS.Save ? RS.Save.stashCount('identify_scroll') : 0;
      const coins = RS.Save ? RS.Save.stashCount('coins') : 0;
      const npcCost = npcCostFor(def);
      box.classList.remove('hidden');
      box.innerHTML =
        '<div class="rs-ds-head">UNIDENTIFIED RELIC <span>Reveal hidden enchantments &amp; sockets</span></div>' +
        '<div class="rs-id-row">' +
          '<button type="button" class="btn btn-primary btn-sm" data-sock-act="id-scroll" data-item="' + def.id + '"' + (scrolls > 0 ? '' : ' disabled') + '>Identify (1 Scroll · ' + scrolls + ' owned)</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-sock-act="id-npc" data-item="' + def.id + '"' + (coins >= npcCost ? '' : ' disabled') + '>Elder Aldric (' + npcCost + ' gp)</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-sock-act="read-omen" data-item="' + def.id + '">Sage\'s Omen Lens</button>' +
        '</div>' +
        (omenState ? '<div class="rs-omen-line" role="status">' + omenState.text + '</div>' : '');
      return;
    }

    // Case 2: Socketed gear
    if (def.sockets && def.sockets.length) {
      const isWeapon = def.cat === 'weapon';
      const coins = RS.Save ? RS.Save.stashCount('coins') : 0;
      const availGems = availableSocketablesInStash();
      if (activePickerSlot !== null && (activePickerSlot < 0 || activePickerSlot >= def.sockets.length || def.sockets[activePickerSlot])) {
        activePickerSlot = null;
      }
      let h = '<div class="rs-ds-head">SOCKETS (' + (def.filledSockets || 0) + '/' + def.sockets.length + ') <span>' + (isWeapon ? 'Weapon bonuses' : 'Armour bonuses') + '</span></div>';
      h += '<div class="rs-sock-list">';
      for (let i = 0; i < def.sockets.length; i++) {
        const gk = def.sockets[i];
        if (gk && SOCKETABLES[gk]) {
          const g = SOCKETABLES[gk];
          const bonusTxt = isWeapon ? g.weaponDesc : g.armorDesc;
          const canPay = coins >= g.unsocketCost;
          h += '<div class="rs-sock-slot filled">' +
            '<span class="rs-sock-dot" style="--pip-c:' + g.color + ';--pip-g:' + g.glow + '"></span>' +
            '<div class="rs-sock-txt"><strong>' + g.name + '</strong><span>' + bonusTxt + '</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-sock-act="unsocket" data-item="' + def.id + '" data-idx="' + i + '"' + (canPay ? '' : ' disabled title="Need ' + g.unsocketCost + ' gp"') + '>Remove (' + g.unsocketCost + ' gp)</button>' +
          '</div>';
        } else {
          const open = activePickerSlot === i;
          h += '<div class="rs-sock-slot empty' + (open ? ' picking' : '') + '">' +
            '<span class="rs-sock-dot empty"></span>' +
            '<div class="rs-sock-txt"><strong>Empty Socket</strong><span>Insert a cut gem or rune from Bank</span></div>' +
            '<button type="button" class="btn btn-primary btn-sm" data-sock-act="pick-gem" data-item="' + def.id + '" data-idx="' + i + '"' + (availGems.length ? '' : ' disabled title="No gems or runes in Bank"') + '>' + (open ? 'Cancel' : (availGems.length ? 'Socket Gem' : 'No Gems')) + '</button>' +
          '</div>';
          if (open) {
            h += '<div class="rs-gem-picker">';
            for (let gIdx = 0; gIdx < availGems.length; gIdx++) {
              const av = availGems[gIdx];
              const g = av.info;
              const bonusTxt = isWeapon ? g.weaponDesc : g.armorDesc;
              const totalTxt = socketBonusTotalHtml(def, i, g.key);
              h += '<button type="button" class="rs-gem-choice" data-sock-act="do-socket" data-item="' + def.id + '" data-idx="' + i + '" data-gem="' + g.itemId + '">' +
                '<span class="rs-gc-ico">' + RS.Items.icon(g.itemId) + '</span>' +
                '<span class="rs-gc-info"><strong>' + g.name + ' <em>×' + av.count + '</em></strong><span>' + bonusTxt + '</span>' +
                (totalTxt ? '<span class="rs-gc-total">' + totalTxt + '</span>' : '') + '</span>' +
                '<span class="rs-gc-go">INSERT</span>' +
              '</button>';
            }
            h += '</div>';
          }
        }
      }
      h += '</div>';
      box.classList.remove('hidden');
      box.innerHTML = h;
      return;
    }

    box.classList.add('hidden');
    box.innerHTML = '';
    activePickerSlot = null;
  }

  // ------------------------------------------------------------------ Diablo-style reveal modal
  let revealModal = null;

  function closeReveal() {
    if (!revealModal) return;
    revealModal.classList.add('hidden');
    revealModal.setAttribute('aria-hidden', 'true');
  }

  function ensureRevealModal() {
    if (revealModal) return revealModal;
    const m = document.createElement('div');
    m.id = 'rs-id-reveal-modal';
    m.className = 'rs-reveal-modal hidden';
    m.setAttribute('aria-hidden', 'true');
    m.innerHTML =
      '<div class="rs-reveal-card" role="dialog" aria-modal="true" aria-label="Item Identified">' +
        '<div class="rs-reveal-burst"></div>' +
        '<div class="rs-reveal-kicker" id="rs-reveal-kicker">IDENTIFIED</div>' +
        '<div class="rs-reveal-body" id="rs-reveal-body"></div>' +
        '<button type="button" class="btn btn-primary rs-reveal-claim" id="rs-reveal-claim">CLAIM</button>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) {
      if (e.target === m || e.target.id === 'rs-reveal-claim') {
        if (RS.Audio) RS.Audio.click();
        closeReveal();
      }
    });
    window.addEventListener('keydown', function (e) {
      if (e.code === 'Escape' && revealModal && !revealModal.classList.contains('hidden')) {
        closeReveal();
      }
    });
    revealModal = m;
    return m;
  }

  function showReveal(defs, sourceLabel) {
    if (typeof document === 'undefined' || !Array.isArray(defs) || !defs.length) return;
    const m = ensureRevealModal();
    const kicker = document.getElementById('rs-reveal-kicker');
    const body = document.getElementById('rs-reveal-body');
    const card = m.querySelector('.rs-reveal-card');

    const topDef = defs[0];
    const topRc = (RS.RARITY && RS.RARITY[topDef.rarity]) || { name: 'Rare', color: '#ffd166' };
    card.style.setProperty('--rev-color', topRc.color);
    kicker.textContent = (sourceLabel ? sourceLabel.toUpperCase() + ' · ' : '') + (defs.length > 1 ? defs.length + ' ITEMS REVEALED' : 'ITEM IDENTIFIED');

    let h = '';
    if (defs.length === 1) {
      const def = defs[0];
      const rc = (RS.RARITY && RS.RARITY[def.rarity]) || { name: 'Rare', color: '#ffd166' };
      const rows = RS.Items.stats(def);
      h += '<div class="rs-rev-hero">' +
        '<div class="rs-rev-ico" style="border-color:' + rc.color + '">' + RS.Items.icon(def.id) + '</div>' +
        '<div class="rs-rev-title">' +
          '<div class="rs-rev-rar" style="color:' + rc.color + '">' + rc.name.toUpperCase() + (def.affixName ? ' · ' + def.affixName.toUpperCase() : '') + '</div>' +
          '<div class="rs-rev-name">' + def.name + '</div>' +
          (def.sockets && def.sockets.length ? '<div class="rs-rev-socks">' + socketPipsHtml(def) + '<span>' + def.sockets.length + (def.sockets.length === 1 ? ' Socket Rolled!' : ' Sockets Rolled!') + '</span></div>' : '') +
        '</div>' +
      '</div>';
      h += '<div class="rs-rev-stats">';
      for (let i = 0; i < rows.length && i < 8; i++) {
        h += '<div class="rs-rev-stat"><span>' + rows[i][0] + '</span><strong>' + rows[i][1] + '</strong></div>';
      }
      h += '</div>';
    } else {
      h += '<div class="rs-rev-multi rs-rev-list">';
      for (let i = 0; i < defs.length; i++) {
        const def = defs[i];
        const rc = (RS.RARITY && RS.RARITY[def.rarity]) || { name: 'Rare', color: '#ffd166' };
        h += '<div class="rs-rev-row" style="border-left-color:' + rc.color + '">' +
          '<span class="rs-rev-mico">' + RS.Items.icon(def.id) + '</span>' +
          '<div class="rs-rev-minfo">' +
            '<strong style="color:' + rc.color + '">' + def.name + ' ' + socketPipsHtml(def, true) + '</strong>' +
            '<span>' + RS.Items.summary(def) + '</span>' +
          '</div>' +
        '</div>';
      }
      h += '</div>';
    }
    body.innerHTML = h;
    m.classList.remove('hidden');
    m.setAttribute('aria-hidden', 'false');
    // Restart burst animation cleanly.
    card.classList.remove('pop');
    void card.offsetWidth;
    card.classList.add('pop');
  }

  // ------------------------------------------------------------------ self-contained styles (responsive for iPhone landscape)
  function injectStyles() {
    if (document.getElementById('rs-sockets-style')) return;
    const style = document.createElement('style');
    style.id = 'rs-sockets-style';
    style.textContent = [
      '.rs-sock-pips{display:inline-flex;align-items:center;gap:3px;vertical-align:middle;margin-left:4px}',
      '.rs-sock-pips.compact{gap:2px;margin-left:3px}',
      '.rs-pip{display:inline-block;width:7px;height:7px;border-radius:50%;box-sizing:border-box}',
      '.rs-sock-pips.compact .rs-pip{width:6px;height:6px}',
      '.rs-pip.empty{border:1.5px solid rgba(255,220,150,0.75);background:rgba(12,14,20,0.85)}',
      '.rs-pip.filled{background:var(--pip-c,#ffd166);box-shadow:0 0 5px var(--pip-g,rgba(255,209,102,0.6));border:1px solid rgba(255,255,255,0.65)}',
      '.rs-omen-line{margin-top:6px;padding:6px 8px;border-radius:8px;background:rgba(120,90,220,0.14);border:1px solid rgba(160,130,255,0.55);color:#e6dcff;font-size:12px;line-height:1.35}',
      '.rs-unid-pill{display:inline-flex;align-items:center;justify-content:center;min-width:15px;height:15px;padding:0 3px;border-radius:99px;background:rgba(245,192,79,0.22);border:1px solid rgba(245,192,79,0.8);color:#ffe082;font-size:10px;font-weight:800;line-height:1;margin-left:4px;vertical-align:middle}',
      '.stash-cell .rs-cell-badge{position:absolute;top:4px;left:4px;z-index:2;pointer-events:none}',
      '.rs-sage-banner{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 12px;margin-bottom:8px;border-radius:10px;background:linear-gradient(135deg,rgba(42,30,16,0.92),rgba(24,18,12,0.94));border:1px solid rgba(245,192,79,0.45);box-shadow:0 4px 14px rgba(0,0,0,0.35)}',
      '.rs-sage-info{display:flex;align-items:center;gap:9px;min-width:0}',
      '.rs-sage-badge{width:26px;height:26px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:rgba(245,192,79,0.18);border:1.5px solid #f5c04f;color:#ffe082;font-weight:800;font-size:14px;flex:0 0 auto}',
      '.rs-sage-title{font-size:12px;font-weight:700;color:#ffe49c;letter-spacing:0.03em}',
      '.rs-sage-sub{font-size:11px;color:#c9bba4}',
      '.rs-sage-btns{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.rs-detail-sockets{margin:8px 0;padding:8px 10px;border-radius:9px;background:rgba(16,18,24,0.75);border:1px solid rgba(255,215,130,0.22)}',
      '.rs-ds-head{display:flex;justify-content:space-between;align-items:center;font-size:10px;font-weight:800;letter-spacing:0.08em;color:#f5c04f;margin-bottom:6px}',
      '.rs-ds-head span{font-weight:500;color:#9da7b8;letter-spacing:0}',
      '.rs-ds-notice{margin-top:6px;padding:5px 8px;border-radius:6px;font-size:11px;font-weight:600;color:#ffd9d9;background:rgba(255,77,77,0.14);border:1px solid rgba(255,77,77,0.4)}',
      '.rs-id-row{display:flex;gap:6px;flex-wrap:wrap}',
      '.rs-sock-list{display:flex;flex-direction:column;gap:6px}',
      '.rs-sock-slot{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:7px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08)}',
      '.rs-sock-slot.picking{border-color:rgba(245,192,79,0.55);background:rgba(245,192,79,0.06)}',
      '.rs-sock-dot{width:14px;height:14px;border-radius:50%;flex:0 0 auto;background:var(--pip-c,#ffd166);box-shadow:0 0 8px var(--pip-g,rgba(255,209,102,0.5));border:1.5px solid rgba(255,255,255,0.7)}',
      '.rs-sock-dot.empty{background:rgba(10,12,18,0.9);box-shadow:none;border:2px dashed rgba(245,192,79,0.65)}',
      '.rs-sock-txt{flex:1 1 auto;min-width:0;display:flex;flex-direction:column}',
      '.rs-sock-txt strong{font-size:12px;color:#f2ede2;line-height:1.2}',
      '.rs-sock-txt span{font-size:10.5px;color:#a8b2c2;line-height:1.25}',
      '.rs-gem-picker{display:flex;flex-direction:column;gap:4px;padding:4px 0 2px 18px;max-height:160px;overflow-y:auto}',
      '.rs-gem-choice{display:flex;align-items:center;gap:8px;width:100%;text-align:left;padding:5px 8px;border-radius:7px;background:rgba(24,28,38,0.95);border:1px solid rgba(255,255,255,0.12);color:#eef1f6;cursor:pointer}',
      '.rs-gem-choice:hover{border-color:rgba(245,192,79,0.65);background:rgba(36,40,54,0.98)}',
      '.rs-gc-ico{width:22px;height:22px;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center}',
      '.rs-gc-ico svg{width:22px;height:22px}',
      '.rs-gc-info{flex:1 1 auto;min-width:0;display:flex;flex-direction:column}',
      '.rs-gc-info strong{font-size:11.5px;color:#fff}',
      '.rs-gc-info em{font-style:normal;color:#f5c04f;font-size:10.5px;margin-left:4px}',
      '.rs-gc-info span{font-size:10px;color:#9eb0c9}',
      '.rs-gc-go{font-size:10px;font-weight:800;letter-spacing:0.06em;color:#f5c04f;padding:2px 6px;border-radius:5px;border:1px solid rgba(245,192,79,0.45)}',
      '.rs-reveal-modal{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(6,8,12,0.78);backdrop-filter:blur(4px)}',
      '.rs-reveal-modal.hidden{display:none}',
      '.rs-reveal-card{position:relative;width:min(420px,94vw);max-height:90vh;display:flex;flex-direction:column;overflow:hidden;padding:16px 18px;border-radius:14px;background:linear-gradient(160deg,#1a1714 0%,#10131a 100%);border:1.5px solid var(--rev-color,#ffd166);box-shadow:0 0 36px rgba(0,0,0,0.75),0 0 28px color-mix(in srgb,var(--rev-color,#ffd166) 35%,transparent);text-align:center}',
      '.rs-reveal-card.pop{animation:rsRevPop 0.38s cubic-bezier(0.2,0.9,0.3,1.15)}',
      '@keyframes rsRevPop{0%{transform:scale(0.82);opacity:0}60%{transform:scale(1.03);opacity:1}100%{transform:scale(1);opacity:1}}',
      '.rs-reveal-burst{position:absolute;inset:-20px;pointer-events:none;background:radial-gradient(circle at 50% 22%,color-mix(in srgb,var(--rev-color,#ffd166) 24%,transparent),transparent 62%)}',
      '.rs-reveal-kicker{position:relative;flex:none;font-size:10px;font-weight:800;letter-spacing:0.16em;color:var(--rev-color,#ffd166);margin-bottom:10px}',
      '.rs-reveal-body{position:relative;text-align:left;margin-bottom:12px;flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch}',
      '.rs-rev-list,.rs-rev-multi{overflow-y:auto;min-height:0;max-height:calc(90vh - 110px);-webkit-overflow-scrolling:touch}',
      '.rs-rev-hero{display:flex;align-items:center;gap:12px;margin-bottom:10px}',
      '.rs-rev-ico{width:54px;height:54px;flex:0 0 auto;border-radius:11px;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.45);border:2px solid #ffd166;box-shadow:0 0 18px rgba(255,209,102,0.28)}',
      '.rs-rev-ico svg{width:38px;height:38px}',
      '.rs-rev-title{min-width:0;flex:1}',
      '.rs-rev-rar{font-size:10px;font-weight:800;letter-spacing:0.09em}',
      '.rs-rev-name{font-size:16px;font-weight:800;color:#fff;line-height:1.2;margin-top:2px}',
      '.rs-rev-socks{display:flex;align-items:center;gap:6px;margin-top:4px;font-size:11px;color:#f5c04f;font-weight:700}',
      '.rs-rev-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 10px;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.07)}',
      '.rs-rev-stat{display:flex;justify-content:space-between;gap:6px;font-size:11px}',
      '.rs-rev-stat span{color:#9ca8ba}',
      '.rs-rev-stat strong{color:#f5efe4;text-align:right}',
      '.rs-rev-multi{display:flex;flex-direction:column;gap:6px}',
      '.rs-rev-row{display:flex;align-items:center;gap:9px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.04);border-left:3px solid #ffd166}',
      '.rs-rev-mico{width:28px;height:28px;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center}',
      '.rs-rev-mico svg{width:26px;height:26px}',
      '.rs-rev-minfo{min-width:0;flex:1;display:flex;flex-direction:column}',
      '.rs-rev-minfo strong{font-size:12px;line-height:1.2}',
      '.rs-rev-minfo span{font-size:10.5px;color:#a8b2c2}',
      '.rs-reveal-claim{position:relative;flex:none;align-self:center;min-width:120px}',
      '@media (max-height:460px){.rs-reveal-card{padding:10px 14px;width:min(480px,92vw)}.rs-rev-ico{width:42px;height:42px}.rs-rev-ico svg{width:30px;height:30px}.rs-rev-name{font-size:14px}.rs-sage-banner{padding:6px 9px}}',
    ].join('\n');
    document.head.appendChild(style);
  }

  // Initialize immediately when loaded (after items.js, equipment.js, save.js, crafting.js).
  registerItemsAndRecipes();
  wrapItemHelpers();
  if (typeof document !== 'undefined') {
    if (document.head) injectStyles();
    else window.addEventListener('DOMContentLoaded', injectStyles);
  }

  RS.Sockets = {
    SOCKETABLES: SOCKETABLES,
    ITEM_TO_SOCKET_KEY: ITEM_TO_SOCKET_KEY,
    isUnidentifiedId: isUnidentifiedId,
    isUnidentified: isUnidentified,
    parseSocketId: parseSocketId,
    buildSocketId: buildSocketId,
    buildUnidId: buildUnidId,
    ensureItemDef: ensureItemDef,
    postProcessLoot: postProcessLoot,
    getCombatBonuses: getCombatBonuses,
    onPlayerHit: onPlayerHit,
    countRaidScrolls: countRaidScrolls,
    identifyInRaid: identifyInRaid,
    identifyInStash: identifyInStash,
    identifyAllInStash: identifyAllInStash,
    listUnidentifiedInStash: listUnidentifiedInStash,
    npcCostFor: npcCostFor,
    readOmen: readOmen,
    canReadOmenInRaid: canReadOmenInRaid,
    readOmenInRaid: readOmenInRaid,
    socketGem: socketGem,
    unsocketGem: unsocketGem,
    availableSocketablesInStash: availableSocketablesInStash,
    socketPipsHtml: socketPipsHtml,
    renderSageBanner: renderSageBanner,
    renderDetailExtra: renderDetailExtra,
    showReveal: showReveal,
    closeReveal: closeReveal,
  };
})();

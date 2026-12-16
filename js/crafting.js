// Raidscape — runecrafting bench: data-driven recipes, skill gating, crafting and XP.
(function () {
  const RS = window.RS = window.RS || {};

  // ------------------------------------------------------------ categories
  const CATS = RS.RECIPE_CATS = {
    component: { name: 'ESSENCES',       sub: 'Refined essence and runesteel for every craft' },
    rune:      { name: 'RUNES & POTIONS', sub: 'Runes and magic potions for your pack' },
    medical:   { name: 'REMEDIES',       sub: 'Poultices, salves and tonics' },
    armor:     { name: 'ARMOUR',         sub: 'Protection tiers from cuirass to platebody' },
    weapon:    { name: 'WEAPONS',        sub: 'Forge staves, blades, bows and implements at the bench' },
    upgrade:   { name: 'WEAPON UPGRADES', sub: 'Rebuild a weapon into its Mk II variant' },
  };
  const CAT_ORDER = RS.RECIPE_CAT_ORDER = ['component', 'rune', 'medical', 'armor', 'weapon', 'upgrade'];
  const SKILL_ORDER = ['crafting', 'smithing', 'runecrafting', 'magic', 'ranged', 'attack', 'scavenging', 'salvaging'];

  // --------------------------------------------------------------- recipes
  // Every recipe: id, cat, out (item id), count (default 1), xp, req (skill
  // levels; runecrafting first), inputs ([{id, n}]). Add rows here to add content.
  const RECIPES = RS.RECIPES = [
    // ---- essences (intermediate parts) ----
    { id: 'ether', cat: 'component', out: 'ether', count: 2, xp: 12, req: { runecrafting: 1 },
      inputs: [{ id: 'scrap_metal', n: 2 }, { id: 'wiring', n: 1 }] },
    { id: 'alloy_plate', cat: 'component', out: 'alloy_plate', count: 1, xp: 16, req: { runecrafting: 2 },
      inputs: [{ id: 'ore', n: 1 }, { id: 'scrap_metal', n: 2 }] },

    // ---- runes and mana draughts ----
    { id: 'rune_fire', cat: 'rune', out: 'rune_fire', count: 2, xp: 15, req: { runecrafting: 2 },
      inputs: [{ id: 'ether', n: 1 }, { id: 'scrap_metal', n: 1 }] },
    { id: 'rune_frost', cat: 'rune', out: 'rune_frost', count: 2, xp: 18, req: { runecrafting: 3 },
      inputs: [{ id: 'ether', n: 1 }, { id: 'biogel', n: 1 }] },
    { id: 'mana_potion', cat: 'rune', out: 'mana_potion', count: 2, xp: 20, req: { runecrafting: 4 },
      inputs: [{ id: 'ether', n: 1 }, { id: 'biogel', n: 1 }] },
    { id: 'rune_storm', cat: 'rune', out: 'rune_storm', count: 1, xp: 28, req: { runecrafting: 5 },
      inputs: [{ id: 'ether', n: 2 }, { id: 'wiring', n: 1 }] },
    { id: 'greater_mana', cat: 'rune', out: 'greater_mana', count: 1, xp: 45, req: { runecrafting: 8 },
      inputs: [{ id: 'ether', n: 2 }, { id: 'rune_storm', n: 1 }, { id: 'biogel', n: 2 }] },
    { id: 'rune_void', cat: 'rune', out: 'rune_void', count: 1, xp: 55, req: { runecrafting: 15 },
      inputs: [{ id: 'ether', n: 2 }, { id: 'circuit', n: 2 }, { id: 'coolant', n: 1 }] },

    // ---- medicine ----
    { id: 'bandage', cat: 'medical', out: 'bandage', count: 2, xp: 10, req: { runecrafting: 1 },
      inputs: [{ id: 'biogel', n: 1 }] },
    { id: 'medkit', cat: 'medical', out: 'medkit', count: 1, xp: 35, req: { runecrafting: 4 },
      inputs: [{ id: 'biogel', n: 2 }, { id: 'bandage', n: 1 }, { id: 'wiring', n: 1 }] },
    { id: 'stim', cat: 'medical', out: 'stim', count: 1, xp: 80, req: { runecrafting: 15 },
      inputs: [{ id: 'biogel', n: 3 }, { id: 'coolant', n: 1 }, { id: 'circuit', n: 1 }] },

    // ---- armor (tiers) ----
    { id: 'vest', cat: 'armor', out: 'vest', count: 1, xp: 60, req: { runecrafting: 3 },
      inputs: [{ id: 'scrap_metal', n: 4 }, { id: 'alloy_plate', n: 1 }] },
    { id: 'rig', cat: 'armor', out: 'rig', count: 1, xp: 180, req: { runecrafting: 10 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'scrap_metal', n: 3 }, { id: 'circuit', n: 1 }] },
    { id: 'plates', cat: 'armor', out: 'plates', count: 1, xp: 650, req: { runecrafting: 25 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 3 }, { id: 'coolant', n: 2 }] },
    { id: 'exo', cat: 'armor', out: 'exo', count: 1, xp: 2000, req: { runecrafting: 40, magic: 20 },
      inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 1 }, { id: 'coolant', n: 3 }, { id: 'circuit', n: 4 }] },
    { id: 'titan', cat: 'armor', out: 'titan', count: 1, xp: 5000, req: { runecrafting: 60, magic: 35 },
      inputs: [{ id: 'alloy_plate', n: 5 }, { id: 'rare_core', n: 3 }, { id: 'void_core', n: 1 }, { id: 'coolant', n: 4 }] },

    // ---- magic weapons ----
    { id: 'wand_glacial', cat: 'weapon', out: 'wand_glacial', count: 1, xp: 150, req: { runecrafting: 10, magic: 3 },
      inputs: [{ id: 'alloy_plate', n: 1 }, { id: 'scrap_metal', n: 3 }, { id: 'wiring', n: 2 }] },
    { id: 'orb', cat: 'weapon', out: 'orb', count: 1, xp: 200, req: { runecrafting: 12, magic: 5 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 2 }, { id: 'scrap_metal', n: 2 }] },
    { id: 'staff', cat: 'weapon', out: 'staff', count: 1, xp: 300, req: { runecrafting: 20, magic: 8 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 3 }, { id: 'ether', n: 2 }] },
    { id: 'tome_ruin', cat: 'weapon', out: 'tome_ruin', count: 1, xp: 550, req: { runecrafting: 30, magic: 12 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 3 }, { id: 'coolant', n: 2 }, { id: 'wiring', n: 3 }] },
    { id: 'tome', cat: 'weapon', out: 'tome', count: 1, xp: 750, req: { runecrafting: 32, magic: 14 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 4 }, { id: 'coolant', n: 2 }, { id: 'rare_core', n: 1 }] },
    { id: 'orb_thunder', cat: 'weapon', out: 'orb_thunder', count: 1, xp: 1300, req: { runecrafting: 42, magic: 20, scavenging: 12 },
      inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'circuit', n: 4 }, { id: 'coolant', n: 2 }] },
    { id: 'staff_inferno', cat: 'weapon', out: 'staff_inferno', count: 1, xp: 1700, req: { runecrafting: 44, magic: 24 },
      inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'coolant', n: 3 }, { id: 'circuit', n: 3 }] },
    { id: 'staff_tempest', cat: 'weapon', out: 'staff_tempest', count: 1, xp: 2800, req: { runecrafting: 60, magic: 32, salvaging: 20 },
      inputs: [{ id: 'alloy_plate', n: 5 }, { id: 'rare_core', n: 3 }, { id: 'coolant', n: 4 }, { id: 'circuit', n: 5 }] },
    { id: 'staff_void', cat: 'weapon', out: 'staff_void', count: 1, xp: 4800, req: { runecrafting: 62, magic: 45 },
      inputs: [{ id: 'alloy_plate', n: 5 }, { id: 'rare_core', n: 4 }, { id: 'void_core', n: 2 }, { id: 'circuit', n: 6 }, { id: 'coolant', n: 4 }] },

    // ---- melee weapons ----
    { id: 'sword', cat: 'weapon', out: 'sword', count: 1, xp: 120, req: { runecrafting: 8, melee: 1 },
      inputs: [{ id: 'alloy_plate', n: 1 }, { id: 'scrap_metal', n: 3 }, { id: 'wiring', n: 1 }] },
    { id: 'scimitar', cat: 'weapon', out: 'scimitar', count: 1, xp: 140, req: { runecrafting: 10, melee: 1 },
      inputs: [{ id: 'alloy_plate', n: 1 }, { id: 'scrap_metal', n: 3 }, { id: 'wiring', n: 1 }] },
    { id: 'axe', cat: 'weapon', out: 'axe', count: 1, xp: 220, req: { runecrafting: 15, melee: 5 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'scrap_metal', n: 3 }, { id: 'wiring', n: 2 }] },
    { id: 'mace', cat: 'weapon', out: 'mace', count: 1, xp: 420, req: { runecrafting: 28, melee: 12 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 2 }, { id: 'coolant', n: 1 }] },

    // ---- ranged weapons ----
    { id: 'shortbow', cat: 'weapon', out: 'shortbow', count: 1, xp: 160, req: { runecrafting: 10, ranged: 3 },
      inputs: [{ id: 'alloy_plate', n: 1 }, { id: 'scrap_metal', n: 3 }, { id: 'ether', n: 1 }] },
    { id: 'longbow', cat: 'weapon', out: 'longbow', count: 1, xp: 420, req: { runecrafting: 26, ranged: 12 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 2 }, { id: 'coolant', n: 1 }, { id: 'ether', n: 2 }] },
    { id: 'stormbow', cat: 'weapon', out: 'stormbow', count: 1, xp: 1300, req: { runecrafting: 42, ranged: 20 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'rare_core', n: 1 }, { id: 'coolant', n: 2 }, { id: 'circuit', n: 3 }] },

    // ---- weapon upgrades (base weapon + parts -> Mk II) ----
    { id: 'wand_mk2', cat: 'upgrade', out: 'wand_mk2', count: 1, xp: 240, req: { runecrafting: 10, magic: 5 }, base: 'wand',
      inputs: [{ id: 'wand', n: 1 }, { id: 'alloy_plate', n: 1 }, { id: 'wiring', n: 3 }] },
    { id: 'orb_mk2', cat: 'upgrade', out: 'orb_mk2', count: 1, xp: 500, req: { runecrafting: 25, magic: 10 }, base: 'orb',
      inputs: [{ id: 'orb', n: 1 }, { id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 2 }, { id: 'coolant', n: 1 }] },
    { id: 'staff_mk2', cat: 'upgrade', out: 'staff_mk2', count: 1, xp: 850, req: { runecrafting: 30, magic: 14 }, base: 'staff',
      inputs: [{ id: 'staff', n: 1 }, { id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 3 }, { id: 'coolant', n: 1 }] },
    { id: 'sword_mk2', cat: 'upgrade', out: 'sword_mk2', count: 1, xp: 500, req: { runecrafting: 20, melee: 8 }, base: 'sword',
      inputs: [{ id: 'sword', n: 1 }, { id: 'alloy_plate', n: 2 }, { id: 'wiring', n: 2 }, { id: 'ether', n: 1 }] },
    { id: 'tome_mk2', cat: 'upgrade', out: 'tome_mk2', count: 1, xp: 1800, req: { runecrafting: 40, magic: 22 }, base: 'tome',
      inputs: [{ id: 'tome', n: 1 }, { id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 1 }, { id: 'coolant', n: 2 }] },
    { id: 'staff_inferno_mk2', cat: 'upgrade', out: 'staff_inferno_mk2', count: 1, xp: 3000, req: { runecrafting: 50, magic: 30 }, base: 'staff_inferno',
      inputs: [{ id: 'staff_inferno', n: 1 }, { id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'coolant', n: 3 }] },
    { id: 'staff_void_mk2', cat: 'upgrade', out: 'staff_void_mk2', count: 1, xp: 6500, req: { runecrafting: 65, magic: 48 }, base: 'staff_void',
      inputs: [{ id: 'staff_void', n: 1 }, { id: 'alloy_plate', n: 5 }, { id: 'void_core', n: 1 }, { id: 'rare_core', n: 3 }, { id: 'coolant', n: 4 }] },
  ];

  // OSRS skill gating: essences/remedies use Crafting, runes use Runecrafting,
  // armour/weapons/upgrades use Smithing. Old thematic gates (magic/ranged/melee/
  // scavenging/salvaging) stay attached to the new skill ids.
  function mapReq(r) {
    const req = r.req || {};
    const lvl = req.runecrafting || req.crafting || 1;
    const out = {};
    if (r.cat === 'component' || r.cat === 'medical') out.crafting = lvl;
    else if (r.cat === 'rune') out.runecrafting = lvl;
    else out.smithing = lvl;
    if (req.magic) out.magic = req.magic;
    if (req.ranged) out.ranged = req.ranged;
    if (req.melee) out.attack = req.melee;
    if (req.scavenging) out.scavenging = req.scavenging;
    if (req.salvaging) out.salvaging = req.salvaging;
    return out;
  }
  function primarySkill(r) {
    if (r.cat === 'component' || r.cat === 'medical') return 'crafting';
    if (r.cat === 'rune') return 'runecrafting';
    return 'smithing';
  }

  const BY_ID = {};
  const BY_CAT = {};
  for (let i = 0; i < RECIPES.length; i++) {
    const r = RECIPES[i];
    r.count = r.count || 1;
    r._req = mapReq(r);
    BY_ID[r.id] = r;
    if (!BY_CAT[r.cat]) BY_CAT[r.cat] = [];
    BY_CAT[r.cat].push(r);
  }
  for (let c = 0; c < CAT_ORDER.length; c++) {
    const list = BY_CAT[CAT_ORDER[c]] || [];
    list.sort(function (a, b) {
      const la = (a.req && a.req.runecrafting) || 1;
      const lb = (b.req && b.req.runecrafting) || 1;
      if (la !== lb) return la - lb;
      return RECIPES.indexOf(a) - RECIPES.indexOf(b);
    });
  }

  // --------------------------------------------------------------- lookups
  function recipe(id) { return BY_ID[id] || null; }
  function outDef(r) { return r ? RS.ITEMS[r.out] || null : null; }
  function skillLevel(id) { return RS.Skills ? RS.Skills.level(id) : 1; }
  function have(id) { return RS.Save ? RS.Save.stashCountAny(id) : 0; }

  function grouped() {
    const out = [];
    for (let i = 0; i < CAT_ORDER.length; i++) {
      const cat = CAT_ORDER[i];
      const list = BY_CAT[cat] || [];
      if (!list.length) continue;
      out.push({ id: cat, name: CATS[cat].name, sub: CATS[cat].sub, recipes: list.slice() });
    }
    return out;
  }

  // Requirement + ingredient audit for a recipe. Pure: does not change state.
  function check(r) {
    if (typeof r === 'string') r = recipe(r);
    if (!r) return { ok: false, reason: 'Unknown recipe', reqs: [], ings: [], lacking: [] };
    const reqs = [];
    let firstUnmet = null;
    const req = r._req || mapReq(r);
    for (let i = 0; i < SKILL_ORDER.length; i++) {
      const skill = SKILL_ORDER[i];
      const need = req[skill];
      if (!need) continue;
      const def = RS.SKILLS && RS.SKILLS[skill];
      const lv = skillLevel(skill);
      const ok = lv >= need;
      const entry = {
        skill: skill, need: need, have: lv, ok: ok,
        name: def ? def.name : skill, icon: def ? def.icon : 'skill_runecrafting', color: def ? def.color : '#c9a4ff',
      };
      reqs.push(entry);
      if (!ok && !firstUnmet) firstUnmet = entry;
    }
    const ings = [];
    for (let i = 0; i < r.inputs.length; i++) {
      const inp = r.inputs[i];
      const def = RS.ITEMS[inp.id] || null;
      const h = have(inp.id);
      ings.push({
        id: inp.id, def: def, name: def ? def.name : inp.id,
        have: h, need: inp.n, ok: h >= inp.n, short: Math.max(0, inp.n - h),
      });
    }
    const lacking = ings.filter(function (x) { return !x.ok; });
    let reason = '';
    if (firstUnmet) {
      reason = 'Requires ' + firstUnmet.name + ' Lv ' + firstUnmet.need;
    } else if (lacking.length === 1) {
      reason = 'Need ' + lacking[0].short + ' more ' + lacking[0].name;
    } else if (lacking.length > 1) {
      reason = 'Missing ' + lacking.map(function (x) { return x.short + ' ' + x.name; }).join(', ');
    }
    return { ok: !firstUnmet && lacking.length === 0, reason: reason, reqs: reqs, ings: ings, lacking: lacking };
  }

  function canCraft(id) { return check(id).ok; }

  function countCraftable() {
    let n = 0;
    for (let i = 0; i < RECIPES.length; i++) if (check(RECIPES[i]).ok) n++;
    return n;
  }

  // Consume ingredients, add the output to the stash and award skill XP. The
  // primary skill depends on the recipe category; Crafting also gets a slice
  // of every recipe so the skills panel keeps progressing across all crafts.
  function craft(id) {
    const r = recipe(id);
    if (!r) return { ok: false, reason: 'Unknown recipe' };
    const c = check(r);
    if (!c.ok) return { ok: false, reason: c.reason };
    const def = outDef(r);
    if (!def) return { ok: false, reason: 'Unknown item' };
    for (let i = 0; i < r.inputs.length; i++) {
      if (!RS.Save.removeAnyFromStash(r.inputs[i].id, r.inputs[i].n)) {
        return { ok: false, reason: 'Missing ' + (RS.ITEMS[r.inputs[i].id] ? RS.ITEMS[r.inputs[i].id].name : r.inputs[i].id) };
      }
    }
    RS.Save.addToStash([{ id: r.out, count: r.count }], true);
    if (RS.Save.recordCraft) RS.Save.recordCraft(1, true);
    RS.Save.save();
    const primary = primarySkill(r);
    let leveled = 0;
    if (RS.Skills) {
      leveled += RS.Skills.addXp(primary, r.xp);
      if (primary !== 'crafting') leveled += RS.Skills.addXp('crafting', r.xp * 0.35);
    }
    const skillDef = RS.SKILLS[primary];
    return {
      ok: true, recipe: r, item: def, out: r.out, count: r.count, xp: r.xp, leveled: leveled,
      skill: primary, skillName: skillDef ? skillDef.name : primary,
    };
  }

  // Compact stat chips for the recipe card ("output stats").
  function statChips(def) {
    const out = [];
    if (!def) return out;
    if (def.cat === 'weapon') {
      out.push(['DMG', def.bolts ? def.damage + '×' + def.bolts : String(def.damage)]);
      out.push(['RATE', def.fireRate + '/s']);
      if (def.kind === 'melee') {
        out.push(['REACH', (def.reach / 16).toFixed(1) + 'm']);
        if (def.knock >= 150) out.push(['KNOCK', String(def.knock)]);
      } else {
        out.push(['COST', def.manaCost + '/c']);
        out.push(['MANA', String(def.manaPool)]);
        if (def.pierce) out.push(['PIERCE', String(def.pierce)]);
        else out.push(['RANGE', def.range >= 1400 ? 'Long' : (def.range >= 900 ? 'Med' : 'Short')]);
      }
    } else if (def.cat === 'armor') {
      out.push(['VITALS', '+' + def.bonusHp]);
      out.push(['RESIST', Math.round(def.dr * 100) + '%']);
      out.push(['CLASS', (RS.RARITY[def.rarity] || RS.RARITY.common).name]);
    } else if (def.cat === 'consumable') {
      if (def.heal) out.push(['HEALS', String(def.heal)]);
      if (def.restoreMana) out.push(['MANA', '+' + def.restoreMana]);
      out.push(['SLOTS', '1']);
    } else {
      out.push(['TYPE', 'Material']);
      out.push(['VALUE', RS.Items.fmtValue(def.value)]);
    }
    return out;
  }

  RS.Crafting = {
    all: function () { return RECIPES; },
    get: recipe,
    outDef: outDef,
    check: check,
    canCraft: canCraft,
    craft: craft,
    grouped: grouped,
    countCraftable: countCraftable,
    statChips: statChips,
    CATS: CATS,
    CAT_ORDER: CAT_ORDER,
  };
})();

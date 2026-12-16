// Raidscape — crafting bench: data-driven recipes, skill gating, crafting and XP.
(function () {
  const RS = window.RS = window.RS || {};

  // ------------------------------------------------------------ categories
  const CATS = RS.RECIPE_CATS = {
    component: { name: 'COMPONENTS',      sub: 'Refined parts for ammo, armor and weapons' },
    ammo:      { name: 'AMMO',            sub: 'Rounds and cells for your loadout' },
    medical:   { name: 'MEDICAL',         sub: 'Bandages, medkits and combat stims' },
    armor:     { name: 'ARMOR PLATES',    sub: 'Protection tiers from vest to warframe' },
    weapon:    { name: 'WEAPONS',         sub: 'Build new guns from scratch at the bench' },
    upgrade:   { name: 'WEAPON UPGRADES', sub: 'Rebuild a weapon into its Mk II variant' },
  };
  const CAT_ORDER = RS.RECIPE_CAT_ORDER = ['component', 'ammo', 'medical', 'armor', 'weapon', 'upgrade'];
  const SKILL_ORDER = ['crafting', 'combat', 'scavenging', 'salvaging', 'endurance'];

  // --------------------------------------------------------------- recipes
  // Every recipe: id, cat, out (item id), count (default 1), xp, req (skill
  // levels; crafting first), inputs ([{id, n}]). Add rows here to add content.
  const RECIPES = RS.RECIPES = [
    // ---- components (intermediate parts) ----
    { id: 'propellant', cat: 'component', out: 'propellant', count: 2, xp: 12, req: { crafting: 1 },
      inputs: [{ id: 'scrap_metal', n: 2 }, { id: 'wiring', n: 1 }] },
    { id: 'alloy_plate', cat: 'component', out: 'alloy_plate', count: 1, xp: 16, req: { crafting: 2 },
      inputs: [{ id: 'ore', n: 1 }, { id: 'scrap_metal', n: 2 }] },

    // ---- ammo packs ----
    { id: 'ammo_pistol', cat: 'ammo', out: 'ammo_pistol', count: 1, xp: 15, req: { crafting: 1 },
      inputs: [{ id: 'propellant', n: 1 }, { id: 'scrap_metal', n: 1 }] },
    { id: 'ammo_smg', cat: 'ammo', out: 'ammo_smg', count: 1, xp: 18, req: { crafting: 3 },
      inputs: [{ id: 'propellant', n: 1 }, { id: 'scrap_metal', n: 1 }, { id: 'wiring', n: 1 }] },
    { id: 'ammo_rifle', cat: 'ammo', out: 'ammo_rifle', count: 1, xp: 24, req: { crafting: 5 },
      inputs: [{ id: 'propellant', n: 2 }, { id: 'scrap_metal', n: 1 }] },
    { id: 'ammo_shotgun', cat: 'ammo', out: 'ammo_shotgun', count: 1, xp: 30, req: { crafting: 8 },
      inputs: [{ id: 'propellant', n: 2 }, { id: 'scrap_metal', n: 2 }] },
    { id: 'ammo_dmr', cat: 'ammo', out: 'ammo_dmr', count: 1, xp: 38, req: { crafting: 12 },
      inputs: [{ id: 'propellant', n: 2 }, { id: 'scrap_metal', n: 2 }, { id: 'circuit', n: 1 }] },
    { id: 'ammo_lmg', cat: 'ammo', out: 'ammo_lmg', count: 1, xp: 45, req: { crafting: 18 },
      inputs: [{ id: 'propellant', n: 3 }, { id: 'scrap_metal', n: 2 }, { id: 'wiring', n: 1 }] },
    { id: 'ammo_rail', cat: 'ammo', out: 'ammo_rail', count: 1, xp: 70, req: { crafting: 30 },
      inputs: [{ id: 'circuit', n: 2 }, { id: 'coolant', n: 1 }, { id: 'propellant', n: 2 }] },

    // ---- medical ----
    { id: 'bandage', cat: 'medical', out: 'bandage', count: 2, xp: 10, req: { crafting: 1 },
      inputs: [{ id: 'biogel', n: 1 }] },
    { id: 'medkit', cat: 'medical', out: 'medkit', count: 1, xp: 35, req: { crafting: 4 },
      inputs: [{ id: 'biogel', n: 2 }, { id: 'bandage', n: 1 }, { id: 'wiring', n: 1 }] },
    { id: 'stim', cat: 'medical', out: 'stim', count: 1, xp: 80, req: { crafting: 15 },
      inputs: [{ id: 'biogel', n: 3 }, { id: 'coolant', n: 1 }, { id: 'circuit', n: 1 }] },

    // ---- armor plates (tiers) ----
    { id: 'vest', cat: 'armor', out: 'vest', count: 1, xp: 60, req: { crafting: 3 },
      inputs: [{ id: 'scrap_metal', n: 4 }, { id: 'alloy_plate', n: 1 }] },
    { id: 'rig', cat: 'armor', out: 'rig', count: 1, xp: 180, req: { crafting: 10 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'scrap_metal', n: 3 }, { id: 'circuit', n: 1 }] },
    { id: 'plates', cat: 'armor', out: 'plates', count: 1, xp: 650, req: { crafting: 25 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 3 }, { id: 'coolant', n: 2 }] },
    { id: 'exo', cat: 'armor', out: 'exo', count: 1, xp: 2000, req: { crafting: 40, combat: 20 },
      inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 1 }, { id: 'coolant', n: 3 }, { id: 'circuit', n: 4 }] },
    { id: 'titan', cat: 'armor', out: 'titan', count: 1, xp: 5000, req: { crafting: 60, combat: 35 },
      inputs: [{ id: 'alloy_plate', n: 5 }, { id: 'rare_core', n: 3 }, { id: 'void_core', n: 1 }, { id: 'coolant', n: 4 }] },

    // ---- weapons ----
    { id: 'smg', cat: 'weapon', out: 'smg', count: 1, xp: 150, req: { crafting: 10, combat: 3 },
      inputs: [{ id: 'alloy_plate', n: 1 }, { id: 'scrap_metal', n: 3 }, { id: 'wiring', n: 2 }] },
    { id: 'carbine', cat: 'weapon', out: 'carbine', count: 1, xp: 200, req: { crafting: 12, combat: 5 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 2 }, { id: 'scrap_metal', n: 2 }] },
    { id: 'rifle', cat: 'weapon', out: 'rifle', count: 1, xp: 300, req: { crafting: 25, combat: 8 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 3 }, { id: 'coolant', n: 1 }] },
    { id: 'shotgun', cat: 'weapon', out: 'shotgun', count: 1, xp: 400, req: { crafting: 28, combat: 10 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'scrap_metal', n: 4 }, { id: 'coolant', n: 1 }] },
    { id: 'auto_shotgun', cat: 'weapon', out: 'auto_shotgun', count: 1, xp: 550, req: { crafting: 30, combat: 12 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 3 }, { id: 'coolant', n: 2 }, { id: 'wiring', n: 3 }] },
    { id: 'dmr', cat: 'weapon', out: 'dmr', count: 1, xp: 750, req: { crafting: 32, combat: 14 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 4 }, { id: 'coolant', n: 2 }, { id: 'rare_core', n: 1 }] },
    { id: 'marksman', cat: 'weapon', out: 'marksman', count: 1, xp: 1300, req: { crafting: 42, combat: 20, scavenging: 12 },
      inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'circuit', n: 4 }, { id: 'coolant', n: 2 }] },
    { id: 'lmg', cat: 'weapon', out: 'lmg', count: 1, xp: 1700, req: { crafting: 44, combat: 24 },
      inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'coolant', n: 3 }, { id: 'circuit', n: 3 }] },
    { id: 'helix', cat: 'weapon', out: 'helix', count: 1, xp: 2800, req: { crafting: 60, combat: 32, salvaging: 20 },
      inputs: [{ id: 'alloy_plate', n: 5 }, { id: 'rare_core', n: 3 }, { id: 'coolant', n: 4 }, { id: 'circuit', n: 5 }] },
    { id: 'rail', cat: 'weapon', out: 'rail', count: 1, xp: 4800, req: { crafting: 62, combat: 45 },
      inputs: [{ id: 'alloy_plate', n: 5 }, { id: 'rare_core', n: 4 }, { id: 'void_core', n: 2 }, { id: 'circuit', n: 6 }, { id: 'coolant', n: 4 }] },

    // ---- weapon upgrades (base weapon + parts -> Mk II) ----
    { id: 'pistol_mk2', cat: 'upgrade', out: 'pistol_mk2', count: 1, xp: 240, req: { crafting: 10, combat: 5 }, base: 'pistol',
      inputs: [{ id: 'pistol', n: 1 }, { id: 'alloy_plate', n: 1 }, { id: 'wiring', n: 3 }] },
    { id: 'smg_mk2', cat: 'upgrade', out: 'smg_mk2', count: 1, xp: 500, req: { crafting: 25, combat: 10 }, base: 'smg',
      inputs: [{ id: 'smg', n: 1 }, { id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 2 }, { id: 'coolant', n: 1 }] },
    { id: 'rifle_mk2', cat: 'upgrade', out: 'rifle_mk2', count: 1, xp: 850, req: { crafting: 30, combat: 14 }, base: 'rifle',
      inputs: [{ id: 'rifle', n: 1 }, { id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 3 }, { id: 'coolant', n: 1 }] },
    { id: 'shotgun_mk2', cat: 'upgrade', out: 'shotgun_mk2', count: 1, xp: 1200, req: { crafting: 35, combat: 16 }, base: 'shotgun',
      inputs: [{ id: 'shotgun', n: 1 }, { id: 'alloy_plate', n: 3 }, { id: 'coolant', n: 2 }, { id: 'circuit', n: 2 }] },
    { id: 'dmr_mk2', cat: 'upgrade', out: 'dmr_mk2', count: 1, xp: 1800, req: { crafting: 40, combat: 22 }, base: 'dmr',
      inputs: [{ id: 'dmr', n: 1 }, { id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 1 }, { id: 'coolant', n: 2 }] },
    { id: 'lmg_mk2', cat: 'upgrade', out: 'lmg_mk2', count: 1, xp: 3000, req: { crafting: 50, combat: 30 }, base: 'lmg',
      inputs: [{ id: 'lmg', n: 1 }, { id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'coolant', n: 3 }] },
    { id: 'rail_mk2', cat: 'upgrade', out: 'rail_mk2', count: 1, xp: 6500, req: { crafting: 65, combat: 48 }, base: 'rail',
      inputs: [{ id: 'rail', n: 1 }, { id: 'alloy_plate', n: 5 }, { id: 'void_core', n: 1 }, { id: 'rare_core', n: 3 }, { id: 'coolant', n: 4 }] },
  ];

  const BY_ID = {};
  const BY_CAT = {};
  for (let i = 0; i < RECIPES.length; i++) {
    const r = RECIPES[i];
    r.count = r.count || 1;
    BY_ID[r.id] = r;
    if (!BY_CAT[r.cat]) BY_CAT[r.cat] = [];
    BY_CAT[r.cat].push(r);
  }
  for (let c = 0; c < CAT_ORDER.length; c++) {
    const list = BY_CAT[CAT_ORDER[c]] || [];
    list.sort(function (a, b) {
      const la = (a.req && a.req.crafting) || 1;
      const lb = (b.req && b.req.crafting) || 1;
      if (la !== lb) return la - lb;
      return RECIPES.indexOf(a) - RECIPES.indexOf(b);
    });
  }

  // --------------------------------------------------------------- lookups
  function recipe(id) { return BY_ID[id] || null; }
  function outDef(r) { return r ? RS.ITEMS[r.out] || null : null; }
  function skillLevel(id) { return RS.Skills ? RS.Skills.level(id) : 1; }
  function have(id) { return RS.Save ? RS.Save.stashCount(id) : 0; }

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
    const req = r.req || {};
    for (let i = 0; i < SKILL_ORDER.length; i++) {
      const skill = SKILL_ORDER[i];
      const need = req[skill];
      if (!need) continue;
      const def = RS.SKILLS && RS.SKILLS[skill];
      const lv = skillLevel(skill);
      const ok = lv >= need;
      const entry = {
        skill: skill, need: need, have: lv, ok: ok,
        name: def ? def.name : skill, icon: def ? def.icon : 'skill_crafting', color: def ? def.color : '#c9a4ff',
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

  // Consume ingredients, add the output to the stash and award Crafting XP.
  function craft(id) {
    const r = recipe(id);
    if (!r) return { ok: false, reason: 'Unknown recipe' };
    const c = check(r);
    if (!c.ok) return { ok: false, reason: c.reason };
    const def = outDef(r);
    if (!def) return { ok: false, reason: 'Unknown item' };
    for (let i = 0; i < r.inputs.length; i++) {
      if (!RS.Save.removeFromStash(r.inputs[i].id, r.inputs[i].n)) {
        return { ok: false, reason: 'Missing ' + (RS.ITEMS[r.inputs[i].id] ? RS.ITEMS[r.inputs[i].id].name : r.inputs[i].id) };
      }
    }
    RS.Save.addToStash([{ id: r.out, count: r.count }], true);
    if (RS.Save.recordCraft) RS.Save.recordCraft(1, true);
    RS.Save.save();
    let leveled = 0;
    if (RS.Skills) leveled = RS.Skills.addXp('crafting', r.xp);
    return {
      ok: true, recipe: r, item: def, out: r.out, count: r.count, xp: r.xp, leveled: leveled,
    };
  }

  // Compact stat chips for the recipe card ("output stats").
  function statChips(def) {
    const out = [];
    if (!def) return out;
    if (def.cat === 'weapon') {
      out.push(['DMG', def.pellets ? def.damage + '×' + def.pellets : String(def.damage)]);
      out.push(['RATE', def.fireRate + '/s']);
      out.push(['MAG', String(def.magSize)]);
      out.push(['RANGE', def.range >= 1400 ? 'Long' : (def.range >= 900 ? 'Med' : 'Short')]);
      if (def.pierce) out.push(['PIERCE', String(def.pierce)]);
      else if (def.knock >= 150) out.push(['KNOCK', String(def.knock)]);
    } else if (def.cat === 'armor') {
      out.push(['VITALS', '+' + def.bonusHp]);
      out.push(['RESIST', Math.round(def.dr * 100) + '%']);
      out.push(['CLASS', (RS.RARITY[def.rarity] || RS.RARITY.common).name]);
    } else if (def.cat === 'consumable') {
      out.push(['HEALS', String(def.heal)]);
      out.push(['SLOTS', '1']);
    } else if (def.cat === 'ammo') {
      out.push(['ROUNDS', '+' + def.rounds]);
      const fits = RS.Items.weaponNameForAmmo(def.id);
      if (fits) out.push(['FITS', fits]);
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

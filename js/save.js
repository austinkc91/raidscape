// Raidscape — versioned localStorage save. Never throws on bad/old data.
(function () {
  const RS = window.RS = window.RS || {};
  const KEY = 'raidscape.save';
  const VERSION = 6;
  const SKILL_IDS = (RS.SKILL_ORDER && RS.SKILL_ORDER.length) ? RS.SKILL_ORDER.slice() : ['combat', 'scavenging', 'salvaging', 'crafting', 'endurance'];

  function defaultSkills() {
    const out = {};
    for (let i = 0; i < SKILL_IDS.length; i++) out[SKILL_IDS[i]] = { xp: 0 };
    return out;
  }

  // Fresh operators start with a modest kit so the first raid is a real choice.
  const STARTER_STASH = [
    { id: 'rifle', count: 1 },
    { id: 'pistol', count: 1 },
    { id: 'vest', count: 1 },
    { id: 'ammo_rifle', count: 2 },
    { id: 'ammo_pistol', count: 1 },
    { id: 'bandage', count: 3 },
    { id: 'medkit', count: 1 },
    { id: 'scrap_metal', count: 4 },
    { id: 'wiring', count: 2 },
    { id: 'ore', count: 1 },
    { id: 'biogel', count: 2 },
  ];
  const STARTER_LOADOUT = { weapon: 'rifle', armor: 'vest', meds: ['bandage', null], ammoPacks: 1 };

  function cloneStarter() {
    return STARTER_STASH.map(function (s) { return { id: s.id, count: s.count }; });
  }

  function defaults() {
    return {
      version: VERSION,
      stats: { raids: 0, extractions: 0, mia: 0, kia: 0, kills: 0, totalDistanceM: 0, bestTimeLeft: 0, lootExtracted: 0, crafted: 0 },
      settings: { muted: false, volume: 0.7 },
      skills: defaultSkills(),
      stash: cloneStarter(),
      loadout: { weapon: STARTER_LOADOUT.weapon, armor: STARTER_LOADOUT.armor, meds: STARTER_LOADOUT.meds.slice(), ammoPacks: STARTER_LOADOUT.ammoPacks },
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

  function itemDef(id) {
    return (typeof id === 'string' && RS.ITEMS && RS.ITEMS[id]) ? RS.ITEMS[id] : null;
  }

  // Keep only valid, positive stacks and merge duplicates. Never trusts the
  // raw save: unknown item ids from older/newer builds are simply dropped.
  function sanitizeStacks(raw) {
    const out = [];
    const idx = {};
    if (!Array.isArray(raw)) return out;
    for (let i = 0; i < raw.length && i < 400; i++) {
      const s = raw[i];
      if (!s || typeof s !== 'object') continue;
      const def = itemDef(s.id);
      if (!def) continue;
      const c = Math.floor(num(s.count, 0));
      if (c <= 0) continue;
      if (idx[s.id] !== undefined) out[idx[s.id]].count += c;
      else { idx[s.id] = out.length; out.push({ id: s.id, count: c }); }
    }
    return out;
  }

  function stackCount(stash, id) {
    for (let i = 0; i < stash.length; i++) if (stash[i].id === id) return stash[i].count;
    return 0;
  }

  // Derive a loadout that is actually backed by the stash. Each pick reserves
  // its items so the same stack can't be equipped twice.
  function normalizeLoadout(stash, lo) {
    const out = { weapon: null, armor: null, meds: [null, null], ammoPacks: 0 };
    if (!lo || typeof lo !== 'object') return out;
    const counts = {};
    for (let i = 0; i < stash.length; i++) counts[stash[i].id] = stash[i].count;
    const used = {};
    function canUse(id, cat) {
      const def = itemDef(id);
      if (!def || def.cat !== cat) return false;
      return (counts[id] || 0) - (used[id] || 0) >= 1;
    }
    if (lo.weapon && canUse(lo.weapon, 'weapon')) { out.weapon = lo.weapon; used[lo.weapon] = 1; }
    if (lo.armor && canUse(lo.armor, 'armor')) { out.armor = lo.armor; used[lo.armor] = 1; }
    if (Array.isArray(lo.meds)) {
      for (let i = 0; i < 2; i++) {
        const id = lo.meds[i];
        const def = itemDef(id);
        if (def && def.cat === 'consumable' && def.heal && canUse(id, 'consumable')) {
          out.meds[i] = id;
          used[id] = (used[id] || 0) + 1;
        }
      }
    }
    if (out.weapon) {
      const wdef = RS.ITEMS[out.weapon];
      const ammoId = wdef.ammo;
      const want = Math.max(0, Math.min(3, Math.floor(num(lo.ammoPacks, 0))));
      const avail = (counts[ammoId] || 0) - (used[ammoId] || 0);
      out.ammoPacks = Math.max(0, Math.min(want, avail));
    }
    return out;
  }

  // Tolerant migration: accept any object, keep only fields we understand.
  function migrate(raw) {
    const out = defaults();
    if (!raw || typeof raw !== 'object') return out;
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
    const se = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    // v5 stored a single `sound` boolean; treat sound:false as muted and keep
    // the familiar field name readable for older clients while adding volume.
    out.settings.muted = se.muted === true || se.sound === false;
    let vol = se.volume;
    if (typeof vol !== 'number' || !isFinite(vol)) vol = 0.7;
    out.settings.volume = U.clamp ? U.clamp(vol, 0, 1) : Math.max(0, Math.min(1, vol));

    // Skills (v4+): old saves simply start every skill at level 1 with 0 XP.
    const sk = raw.skills && typeof raw.skills === 'object' ? raw.skills : null;
    if (sk) {
      for (let i = 0; i < SKILL_IDS.length; i++) {
        const id = SKILL_IDS[i];
        const entry = sk[id];
        if (entry && typeof entry === 'object') out.skills[id].xp = skillXp(entry.xp);
        else if (typeof entry === 'number') out.skills[id].xp = skillXp(entry);
      }
    }

    // Stash: v3+ carries one. Older saves (v1/v2) have none — they keep the
    // starter stash so returning players can try the new economy right away.
    if (Array.isArray(raw.stash)) out.stash = sanitizeStacks(raw.stash);

    const lo = raw.loadout && typeof raw.loadout === 'object' ? raw.loadout : null;
    if (lo) out.loadout = normalizeLoadout(out.stash, lo);
    else if (Array.isArray(raw.stash)) out.loadout = normalizeLoadout(out.stash, { weapon: null, armor: null, meds: [null, null], ammoPacks: 0 });

    out.version = VERSION;
    return out;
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

  function save() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) { /* private mode / quota — ignore */ }
  }

  // ------------------------------------------------------------ stash api
  function stashCount(id) {
    return stackCount(data.stash, id);
  }

  function stashValue() {
    let v = 0;
    for (let i = 0; i < data.stash.length; i++) {
      const def = itemDef(data.stash[i].id);
      if (def) v += def.value * data.stash[i].count;
    }
    return v;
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

  // ---------------------------------------------------------- loadout api
  function validateLoadout(commit) {
    const lo = normalizeLoadout(data.stash, data.loadout);
    if (commit) data.loadout = lo;
    return lo;
  }

  function setLoadout(lo) {
    data.loadout = normalizeLoadout(data.stash, lo);
    save();
    return data.loadout;
  }

  function loadoutValue(lo) {
    let v = 0;
    function add(id, n) { const d = itemDef(id); if (d) v += d.value * (n || 1); }
    if (lo.weapon) add(lo.weapon, 1);
    if (lo.armor) add(lo.armor, 1);
    for (let i = 0; i < 2; i++) if (lo.meds[i]) add(lo.meds[i], 1);
    if (lo.weapon && lo.ammoPacks) add(RS.ITEMS[lo.weapon].ammo, lo.ammoPacks);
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
    addToStash([{ id: 'pistol', count: 1 }, { id: 'ammo_pistol', count: 2 }, { id: 'bandage', count: 1 }], true);
    const lo = validateLoadout(false);
    if (!lo.weapon) lo.weapon = 'pistol';
    if (!lo.meds[0]) lo.meds[0] = 'bandage';
    if (!lo.ammoPacks) lo.ammoPacks = 1;
    data.loadout = normalizeLoadout(data.stash, lo);
    save();
    return true;
  }

  // Quick-redeploy fallback: if the previous loadout weapon was lost (or was
  // never chosen) but spare weapons remain in the stash, equip the best one so
  // Redeploy / debug deploy can start another raid without a trip through the
  // loadout picker. Never touches a valid equipped weapon.
  function autoEquip() {
    const lo = normalizeLoadout(data.stash, data.loadout);
    if (!lo.weapon) {
      const order = RS.RARITY_ORDER || [];
      let bestId = null;
      let bestScore = -Infinity;
      for (let i = 0; i < data.stash.length; i++) {
        const s = data.stash[i];
        if (!s || s.count <= 0) continue;
        const def = itemDef(s.id);
        if (!def || def.cat !== 'weapon') continue;
        const rank = Math.max(0, order.indexOf(def.rarity));
        const score = rank * 1000000 + (def.value || 0);
        if (score > bestScore) { bestScore = score; bestId = def.id; }
      }
      if (bestId) lo.weapon = bestId;
    }
    data.loadout = normalizeLoadout(data.stash, lo);
    save();
    return data.loadout;
  }

  // Validate the loadout, take it out of the stash and return everything the
  // raid needs. Returns null when there is no weapon to deploy with.
  function prepareDeploy() {
    const lo = normalizeLoadout(data.stash, data.loadout);
    if (!lo.weapon) return null;
    const wdef = RS.ITEMS[lo.weapon];
    const armorDef = lo.armor ? RS.ITEMS[lo.armor] : null;
    removeFromStash(lo.weapon, 1);
    if (lo.armor) removeFromStash(lo.armor, 1);
    const meds = [];
    for (let i = 0; i < 2; i++) {
      if (lo.meds[i]) { removeFromStash(lo.meds[i], 1); meds.push(lo.meds[i]); }
    }
    if (lo.ammoPacks > 0) removeFromStash(wdef.ammo, lo.ammoPacks);
    save();
    return {
      weaponId: lo.weapon,
      weaponDef: wdef,
      armorId: lo.armor,
      armorDef: armorDef,
      meds: meds,
      ammoPacks: lo.ammoPacks,
      reserveBonus: lo.ammoPacks * (wdef.ammoPerPack || 0),
      atRisk: loadoutValue(lo),
    };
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

  RS.Save = {
    load,
    save,
    recordRaid,
    recordCraft,
    stashCount,
    stashValue,
    addToStash,
    removeFromStash,
    validateLoadout,
    setLoadout,
    loadoutValue,
    hasAnyWeapon,
    claimEmergencyIssue,
    autoEquip,
    prepareDeploy,
    get data() { return data; },
    STARTER_STASH,
  };
})();

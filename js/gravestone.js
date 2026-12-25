// Raidscape — Death gravestone recovery & upgradable Safe Pouch (insurance).
// On raid death outside the Wilderness/Sanctum, unprotected carried items are
// held in a timed gravestone that persists across raid entries. Re-enter the
// same region to race back and reclaim your gear before the timer expires or
// rival AI Grave Raiders plunder it (slay a Grave Raider to recover stolen items).
// Safe Pouch (1-3 upgradable slots) always protects pinned / highest-value items
// and returns them straight to your Home Base bank on any death.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U || {
    clamp: function (v, a, b) { return Math.max(a, Math.min(b, v)); },
  };
  const TAU = Math.PI * 2;

  const GRAVE_DURATION_MS = 10 * 60 * 1000; // 10 minutes real-time countdown
  const RAIDER_LOOT_TIME = 4.5;             // seconds for a rival raider to steal 1 stack
  const RAIDER_LOOT_RANGE = 58;             // px from gravestone to channel looting
  const RAIDER_ATTRACT_RANGE = 380;         // nearby hostile raiders drawn to gravestone
  const RAIDER_PLAYER_AGGRO = 170;          // raiders switch to player if player closes in

  const POUCH_TIERS = [
    { level: 1, slots: 1, name: 'Leather Safe Pouch',     cost: 0,   desc: 'Protects 1 item slot on every death (even in Wilderness).' },
    { level: 2, slots: 2, name: 'Reinforced Safe Pouch',  cost: 250, desc: 'Protects 2 item slots on every death.' },
    { level: 3, slots: 3, name: 'Runed Arcane Pouch',     cost: 900, desc: 'Protects 3 item slots on every death.' },
  ];

  // Runtime state for the active raid session
  const rt = {
    active: false,
    world: null,
    player: null,
    combat: null,
    lootSys: null,
    raid: null,
    regionId: 'isle',
    container: null,
    raiders: [],
    hudEl: null,
    underAttack: false,
    lastAlertT: -99,
    elapsed: 0,
    homeTimer: null,
  };

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Crisp monochrome UI glyphs (no OS emoji characters in the interface).
  function shieldSvg() {
    if (RS.Icons && RS.Icons.svg) return RS.Icons.svg('shield');
    return '<svg class="ico-svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2l8 3v6c0 5-3.4 9.2-8 11-4.6-1.8-8-6-8-11V5l8-3z"/></svg>';
  }
  function graveGlyphSvg() {
    return '<svg class="ico-svg" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path fill="currentColor" fill-rule="evenodd" d="M6 21V10a6 6 0 0 1 12 0v11H6zM11.25 8.5h1.5v2.25H15v1.5h-2.25V16h-1.5v-3.75H9v-1.5h2.25V8.5z"/>' +
      '</svg>';
  }

  function fmtTimer(ms) {
    const s = Math.max(0, Math.ceil((ms || 0) / 1000));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function bearingLabel(dx, dy) {
    const a = Math.atan2(dy, dx);
    const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
    const idx = Math.round(((a / TAU) + 1) * 8) % 8;
    return dirs[idx];
  }

  function fmtVal(gp) {
    if (RS.Items && RS.Items.fmtValue) return RS.Items.fmtValue(gp || 0);
    return Math.round(gp || 0) + ' gp';
  }

  // -------------------------------------------------------------- Safe Pouch
  function getPouchState() {
    if (RS.Save && RS.Save.getSafePouch) return RS.Save.getSafePouch();
    return { level: 1, slots: 1, pinned: [] };
  }

  function getPouchTier(level) {
    const lv = U.clamp(Math.floor(level || getPouchState().level || 1), 1, POUCH_TIERS.length);
    return POUCH_TIERS[lv - 1];
  }

  function getNextPouchTier() {
    const cur = getPouchState();
    const lv = U.clamp(Math.floor(cur.level || 1), 1, POUCH_TIERS.length);
    return lv < POUCH_TIERS.length ? POUCH_TIERS[lv] : null;
  }

  function canUpgradePouch() {
    const next = getNextPouchTier();
    if (!next || !RS.Save) return false;
    const coins = RS.Save.stashCount ? RS.Save.stashCount('coins') : 0;
    return coins >= next.cost;
  }

  function upgradePouch() {
    const next = getNextPouchTier();
    if (!next || !RS.Save) return { ok: false, reason: 'Already at max Safe Pouch tier.' };
    const coins = RS.Save.stashCount ? RS.Save.stashCount('coins') : 0;
    if (coins < next.cost) {
      return { ok: false, reason: 'Need ' + fmtVal(next.cost) + ' (have ' + fmtVal(coins) + ').' };
    }
    // Durable-transaction paid upgrade: coin debit and level-up are staged
    // inside a Save tx, then committed as ONE storage write whose real
    // success is returned. While the tx is open, internal save() calls are
    // deferred, so no half-paid profile can reach storage; on quota failure
    // or throw, txAbort restores the exact prior profile and no success
    // feedback (equip cue / toast) is emitted.
    const hasTx = RS.Save.txBegin && RS.Save.txCommit && RS.Save.txAbort;
    if (hasTx) {
      let paid = false;
      try {
        RS.Save.txBegin();
        paid = RS.Save.removeFromStash ? RS.Save.removeFromStash('coins', next.cost) : true;
        if (!paid) {
          RS.Save.txAbort();
          return { ok: false, reason: 'Need ' + fmtVal(next.cost) + ' (have ' + fmtVal(coins) + ').' };
        }
        if (RS.Save.setSafePouchLevel) RS.Save.setSafePouchLevel(next.level);
      } catch (e) {
        RS.Save.txAbort();
        return { ok: false, reason: 'Safe Pouch upgrade failed — nothing charged, try again.' };
      }
      if (!RS.Save.txCommit()) {
        // Storage full/unavailable: roll back the staged debit + level so a
        // later retry after recovery charges exactly once.
        RS.Save.txAbort();
        return { ok: false, reason: 'Storage full — upgrade not saved, coins kept.' };
      }
    } else {
      if (RS.Save.removeFromStash && !RS.Save.removeFromStash('coins', next.cost)) {
        return { ok: false, reason: 'Need ' + fmtVal(next.cost) + ' (have ' + fmtVal(coins) + ').' };
      }
      if (RS.Save.setSafePouchLevel) RS.Save.setSafePouchLevel(next.level);
    }
    if (RS.Audio && RS.Audio.equip) RS.Audio.equip();
    return { ok: true, tier: next };
  }

  // Stable identity pin key for a brought-in potion. Deploy compaction
  // (prepareDeploy drops empty med slots) and mid-raid consumption splices
  // shift consumable array indices, so index keys like 'med1' can silently
  // protect the wrong consumable — or nothing at all — on the next death.
  function medPinKey(idx, medId) {
    return (medId && RS.ITEMS && RS.ITEMS[medId]) ? 'med:' + medId : 'med' + idx;
  }

  // True when slotKey is pinned, either directly (gear slots, legacy index
  // keys, identity keys) or via the identity form of a med slot.
  function isPinnedSlot(slotKey, lo) {
    if (!slotKey) return false;
    const p = getPouchState();
    if (!Array.isArray(p.pinned)) return false;
    if (p.pinned.indexOf(slotKey) >= 0) return true;
    const m = /^med(\d+)$/.exec(slotKey);
    if (m && lo && Array.isArray(lo.meds) && lo.meds[+m[1]]) {
      if (p.pinned.indexOf('med:' + lo.meds[+m[1]]) >= 0) return true;
    }
    return false;
  }

  // Resolve a med index key to its stable identity using the current loadout.
  // Gear keys and unresolvable med keys (empty slot, unknown id) pass through
  // unchanged, so legacy behaviour is preserved where identity is unknowable.
  function canonicalPinKey(slotKey) {
    if (!slotKey || typeof slotKey !== 'string') return slotKey;
    const m = /^med(\d+)$/.exec(slotKey);
    if (!m || !RS.Save || typeof RS.Save.validateLoadout !== 'function') return slotKey;
    let lo = null;
    try { lo = RS.Save.validateLoadout(false); } catch (e) { return slotKey; }
    const id = lo && Array.isArray(lo.meds) ? lo.meds[+m[1]] : null;
    return (id && RS.ITEMS && RS.ITEMS[id]) ? 'med:' + id : slotKey;
  }

  // True when two persisted keys name the same identity: exact match, or a
  // legacy index key the current loadout resolves to the same med.
  function samePinIdentity(a, b) {
    if (a === b) return true;
    return canonicalPinKey(a) === canonicalPinKey(b);
  }

  function pinListEquals(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  // Persist the intended canonical pin list as one narrow durable
  // transaction. Returns true only when the list both lands in the live
  // profile exactly and the deferred storage commit actually reaches disk.
  // Quota refusal, a setter that silently no-ops, or a throw rolls the
  // profile back to its pre-toggle state and returns false, so callers can
  // report a failure instead of a false success.
  function commitPinList(out) {
    const S = RS.Save;
    const canTx = typeof S.txBegin === 'function' && typeof S.txCommit === 'function' && typeof S.txAbort === 'function';
    const prev = getPouchState();
    const prevPinned = Array.isArray(prev.pinned) ? prev.pinned.slice() : [];
    if (canTx) S.txBegin();
    let landed = false;
    try {
      S.setSafePouchPinned(out);
      landed = pinListEquals(getPouchState().pinned, out);
    } catch (e) {
      landed = false;
    }
    if (canTx) {
      if (!landed || !S.txCommit()) {
        S.txAbort();
        return false;
      }
      return true;
    }
    // Legacy fallback without the transaction API: the setter persists on
    // call, so verify the in-memory application and restore it if ignored.
    if (!landed) {
      try { getPouchState().pinned = prevPinned; } catch (e) { /* keep prior */ }
      return false;
    }
    return true;
  }

  function togglePinSlot(slotKey) {
    if (!slotKey || typeof slotKey !== 'string' || !RS.Save || !RS.Save.setSafePouchPinned) return false;
    // Persist and match the canonical identity form so pin/unpin round-trips
    // regardless of which form (legacy 'med1' vs 'med:brew') is persisted or
    // rendered; otherwise a stale-form toggle re-pins instead of unpinning.
    const key = canonicalPinKey(slotKey);
    const p = getPouchState();
    const cap = U.clamp(p.slots || 1, 1, 3);
    const list = Array.isArray(p.pinned) ? p.pinned.slice() : [];
    let idx = -1;
    for (let i = 0; i < list.length; i++) {
      if (samePinIdentity(list[i], key)) { idx = i; break; }
    }
    if (idx >= 0) {
      // Unpin: drop every entry of this identity — duplicate legacy index
      // pins collapse to one identity and must all be removed together.
      const out = [];
      for (let i = 0; i < list.length; i++) {
        if (!samePinIdentity(list[i], key)) out.push(list[i]);
      }
      // Durable failure returns null (distinct from the successful
      // pin/unpin true/false API) so the handler never claims success.
      if (!commitPinList(out)) return null;
      return false;
    }
    while (list.length >= cap) list.shift();
    list.push(key);
    if (!commitPinList(list)) return null;
    return true;
  }

  // Canonical invested value of one exact item ID for Safe Pouch ranking:
  // native Equipment.effectiveDef temper bump (rounded), then the rounded
  // Enchanting value increment on the tempered value — the same rounding
  // Equipment.aggregate uses, so paid upgrades decide auto-protection.
  // Read-only: no storage writes, base prices untouched, no double counting.
  function canonicalItemValue(id, def) {
    let value = (def && def.value) || 0;
    const eff = (RS.Equipment && RS.Equipment.effectiveDef)
      ? RS.Equipment.effectiveDef(def || id) : null;
    if (eff && typeof eff.value === 'number') value = eff.value;
    const EN = RS.Enchanting;
    if (EN && EN.isEnchantable && EN.getLevel && EN.isEnchantable(def || id)) {
      const lv = EN.getLevel(id);
      if (lv > 0) value += Math.round(value * lv * 0.12);
    }
    return value;
  }

  // Compute which items in a Home Base loadout are currently protected by Safe Pouch.
  function getProtectedLoadoutSummary(lo) {
    const p = getPouchState();
    const cap = U.clamp(p.slots || 1, 1, 3);
    const pinned = Array.isArray(p.pinned) ? p.pinned : [];
    const candidates = [];

    if (lo && lo.gear) {
      const keys = Object.keys(lo.gear);
      for (let i = 0; i < keys.length; i++) {
        const slot = keys[i];
        const id = lo.gear[slot];
        if (!id || !RS.ITEMS || !RS.ITEMS[id]) continue;
        const def = RS.ITEMS[id];
        const count = slot === 'ammo' ? Math.max(1, lo.ammoCount || 1) : 1;
        // Ammo keeps raw base price × count; worn gear ranks by canonical
        // invested value so paid temper/enchant on exact IDs is protected.
        const unit = slot === 'ammo' ? (def.value || 0) : canonicalItemValue(id, def);
        candidates.push({
          slot: slot,
          id: id,
          name: def.name,
          rarity: def.rarity || 'common',
          count: count,
          value: unit * count,
          pinned: pinned.indexOf(slot) >= 0,
          ident: slot,
        });
      }
    }
    if (lo && Array.isArray(lo.meds)) {
      for (let i = 0; i < lo.meds.length; i++) {
        const id = lo.meds[i];
        if (!id || !RS.ITEMS || !RS.ITEMS[id]) continue;
        const def = RS.ITEMS[id];
        const sk = 'med' + i;
        candidates.push({
          slot: sk,
          id: id,
          name: def.name,
          rarity: def.rarity || 'common',
          count: 1,
          value: def.value || 0,
          pinned: isPinnedSlot(sk, lo),
          // Identity key: several loadout slots can hold the same potion, but
          // one identity pin must only ever claim ONE pouch slot.
          ident: 'med:' + id,
          pinKey: medPinKey(i, id),
        });
      }
    }

    const chosen = [];
    const chosenSlots = {};
    const slotPinKeys = {};
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i].slot && /^med\d+$/.test(candidates[i].slot)) {
        slotPinKeys[candidates[i].slot] = candidates[i].pinKey;
      }
    }
    const seenIdent = {};
    // 1. User-pinned slots first — at most one candidate per item identity,
    // so duplicate potions in two slots cannot swallow both pouch slots.
    for (let i = 0; i < candidates.length && chosen.length < cap; i++) {
      const c = candidates[i];
      if (c.pinned && !seenIdent[c.ident]) {
        seenIdent[c.ident] = true;
        chosen.push(c);
        chosenSlots[c.slot] = 'pinned';
      }
    }
    // 2. Remaining capacity auto-protects highest-value items
    if (chosen.length < cap) {
      const rest = candidates.filter(function (c) { return !chosenSlots[c.slot]; });
      rest.sort(function (a, b) { return b.value - a.value; });
      for (let i = 0; i < rest.length && chosen.length < cap; i++) {
        chosen.push(rest[i]);
        chosenSlots[rest[i].slot] = 'auto';
      }
    }

    let totalValue = 0;
    for (let i = 0; i < candidates.length; i++) totalValue += candidates[i].value;
    let protectedValue = 0;
    for (let i = 0; i < chosen.length; i++) protectedValue += chosen[i].value;

    return {
      slots: cap,
      level: p.level || 1,
      tier: getPouchTier(p.level),
      nextTier: getNextPouchTier(),
      pinned: pinned.slice(),
      chosen: chosen,
      chosenSlots: chosenSlots,
      // Effective (identity) pin key per slot, for UI buttons to toggle the
      // key actually persisted instead of a stale deploy index.
      slotPinKeys: slotPinKeys,
      protectedValue: protectedValue,
      totalValue: totalValue,
      riskValue: Math.max(0, totalValue - protectedValue),
    };
  }

  // Partition an active raid inventory into Safe Pouch protected vs unprotected.
  function resolveProtectedOnDeath(inv) {
    const p = getPouchState();
    const cap = U.clamp(p.slots || 1, 1, 3);
    const pinned = Array.isArray(p.pinned) ? p.pinned : [];
    const entries = [];

    if (inv && inv.gearIds) {
      const gKeys = Object.keys(inv.gearIds);
      for (let i = 0; i < gKeys.length; i++) {
        const slot = gKeys[i];
        const id = inv.gearIds[slot];
        if (!id || !RS.ITEMS || !RS.ITEMS[id]) continue;
        const def = RS.ITEMS[id];
        const count = slot === 'ammo' ? Math.max(1, inv.ammoCount || 1) : 1;
        // Ammo stays raw; worn gear ranks by canonical invested value.
        const unit = slot === 'ammo' ? (def.value || 0) : canonicalItemValue(id, def);
        entries.push({
          source: 'gear',
          slot: slot,
          id: id,
          count: count,
          value: unit * count,
          pinned: pinned.indexOf(slot) >= 0,
        });
      }
    }
    if (inv && Array.isArray(inv.consumables)) {
      for (let i = 0; i < inv.consumables.length; i++) {
        const st = inv.consumables[i];
        if (!st || !st.id || st.count <= 0 || !RS.ITEMS || !RS.ITEMS[st.id]) continue;
        const def = RS.ITEMS[st.id];
        const sk = 'med' + i;
        entries.push({
          source: 'consumable',
          slot: sk,
          id: st.id,
          count: st.count,
          value: (def.value || 0) * st.count,
          // Identity pin survives index shifts; legacy index pin still matches.
          pinned: pinned.indexOf(sk) >= 0 || pinned.indexOf('med:' + st.id) >= 0,
          ident: 'med:' + st.id,
        });
      }
      // One pouch slot per consumable identity: if several stacks of the same
      // potion match a pin (duplicate slots or legacy index pins), only the
      // strongest stack keeps the pin and the rest fall through to auto.
      const seenMed = {};
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        if (e.source !== 'consumable' || !e.pinned) continue;
        const prev = seenMed[e.ident];
        if (prev === undefined) { seenMed[e.ident] = i; continue; }
        if (e.value > entries[prev].value) {
          entries[prev].pinned = false;
          seenMed[e.ident] = i;
        } else {
          e.pinned = false;
        }
      }
    }
    if (inv && Array.isArray(inv.items)) {
      for (let i = 0; i < inv.items.length; i++) {
        const st = inv.items[i];
        if (!st || !st.id || st.count <= 0 || !RS.ITEMS || !RS.ITEMS[st.id]) continue;
        const def = RS.ITEMS[st.id];
        // Pack stacks of invested gear keep their canonical per-ID value
        // (e.g. an upgraded staff swapped out of the weapon slot mid-raid).
        entries.push({
          source: 'pack',
          slot: null,
          id: st.id,
          count: st.count,
          value: canonicalItemValue(st.id, def) * st.count,
          pinned: false,
        });
      }
    }

    const picked = new Array(entries.length);
    let keptCount = 0;
    // 1. Pinned loadout slots first
    for (let i = 0; i < entries.length && keptCount < cap; i++) {
      if (entries[i].pinned) {
        picked[i] = true;
        keptCount++;
      }
    }
    // 2. Auto-protect highest-value remaining stacks for any remaining slots
    if (keptCount < cap) {
      const idxs = [];
      for (let i = 0; i < entries.length; i++) if (!picked[i]) idxs.push(i);
      idxs.sort(function (a, b) { return entries[b].value - entries[a].value; });
      for (let k = 0; k < idxs.length && keptCount < cap; k++) {
        picked[idxs[k]] = true;
        keptCount++;
      }
    }

    const protectedStacks = [];
    const unprotectedStacks = [];
    const protectedItemized = [];
    const unprotectedPack = [];
    const unprotectedGear = [];
    let protectedValue = 0;
    let unprotectedValue = 0;

    function mergeInto(list, id, count) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].id === id) { list[i].count += count; return; }
      }
      list.push({ id: id, count: count });
    }

    function toItemized(entry) {
      const def = RS.ITEMS[entry.id];
      return {
        id: entry.id,
        name: def ? def.name : entry.id,
        rarity: def ? def.rarity : 'common',
        count: entry.count,
        value: entry.value,
      };
    }

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (picked[i]) {
        mergeInto(protectedStacks, e.id, e.count);
        protectedItemized.push(toItemized(e));
        protectedValue += e.value;
      } else {
        mergeInto(unprotectedStacks, e.id, e.count);
        unprotectedValue += e.value;
        if (e.source === 'gear') unprotectedGear.push(toItemized(e));
        else unprotectedPack.push(toItemized(e));
      }
    }

    protectedItemized.sort(function (a, b) { return b.value - a.value; });
    unprotectedGear.sort(function (a, b) { return b.value - a.value; });
    unprotectedPack.sort(function (a, b) { return b.value - a.value; });

    return {
      slots: cap,
      protectedStacks: protectedStacks,
      unprotectedStacks: unprotectedStacks,
      protectedItemized: protectedItemized,
      unprotectedPack: unprotectedPack,
      unprotectedGear: unprotectedGear,
      protectedValue: protectedValue,
      unprotectedValue: unprotectedValue,
    };
  }

  // -------------------------------------------------------------- Wilderness
  function isWildernessDeath(ctx) {
    const world = ctx && ctx.world;
    const player = ctx && ctx.player;
    const regionId = (ctx && ctx.regionId) || 'isle';

    if (world && world.isDungeon) {
      return { isWilderness: true, reason: 'Dungeon Sanctum (Wilderness rules) — no gravestone' };
    }
    if (regionId === 'crypts' || /wild/i.test(regionId)) {
      return { isWilderness: true, reason: 'Wilderness Raid (' + (ctx.regionName || 'Sunken Crypts') + ') — no gravestone' };
    }
    if (player && world && RS.Regions) {
      const b = world.biomeAt ? world.biomeAt(player.x, player.y) : null;
      if (b && (/wild/i.test(b.id || '') || /wild/i.test(b.name || ''))) {
        return { isWilderness: true, reason: b.name + ' (Wilderness) — no gravestone' };
      }
      if (RS.Regions.tierForPoint) {
        const ti = RS.Regions.tierForPoint(player.x, player.y, world);
        if (ti && ti.tier >= 4) {
          return { isWilderness: true, reason: 'Tier 4 Sanctum (Wilderness) — no gravestone' };
        }
      }
    }
    return { isWilderness: false, reason: '' };
  }

  // -------------------------------------------------------------- Gravestone data
  function getActiveGravestone() {
    if (!RS.Save || !RS.Save.getGravestone) return null;
    const g = RS.Save.getGravestone();
    if (!g) return null;
    if (!g.items || !g.items.length || !g.expiresAt || g.expiresAt <= Date.now()) {
      RS.Save.clearGravestone();
      return null;
    }
    return g;
  }

  // -------------------------------------------------- Legacy extent migration
  // Pre-expansion regions generate at the default 24000x16000 extent. A
  // continent-profile region that opts into the physical 48000x32000 extent
  // doubles every raw coordinate. A legacy grave saved before that expansion
  // (no extent marker, or a marker stamped with an older/legacy extent) is
  // migrated exactly once — the first time it is opened inside the expanded
  // world: scaled to the normalized 2x space, nudged to the nearest actually-
  // clear spot when the scaled point is blocked, and stamped with the durable
  // physical extent. Only a grave already stamped with the exact extent of
  // this world is treated as migrated. Gear, timer and looted count carry
  // over untouched. The durable write is a single Save transaction commit: on
  // quota failure txAbort restores the exact prior profile in memory AND on
  // disk, and the raid fails closed (no chest at a stale coordinate) so a
  // retry or reload re-migrates cleanly — never a duplicate grave and never a
  // double scale.
  var LEGACY_EXTENT_W = 24000;
  var LEGACY_EXTENT_H = 16000;

  function legacyExtentScale(world) {
    if (!world || !isFinite(world.w) || !isFinite(world.h)) return null;
    if (world.w <= LEGACY_EXTENT_W && world.h <= LEGACY_EXTENT_H) return null;
    return { sx: world.w / LEGACY_EXTENT_W, sy: world.h / LEGACY_EXTENT_H };
  }

  // Deterministic nearest-clear search around (x, y); falls back to the exact
  // scaled point when nothing nearby is walkable.
  function nearestClearSpot(world, x, y) {
    if (!world.isBlocked || !world.isBlocked(x, y, 45)) return { x: x, y: y };
    for (var ring = 1; ring <= 40; ring++) {
      var rad = ring * 48;
      var steps = Math.min(64, 8 + ring * 6);
      for (var i = 0; i < steps; i++) {
        var a = (i / steps) * Math.PI * 2;
        var cx = Math.round(x + Math.cos(a) * rad);
        var cy = Math.round(y + Math.sin(a) * rad);
        if (!world.isBlocked(cx, cy, 45)) return { x: cx, y: cy };
      }
    }
    return { x: x, y: y };
  }

  // Returns the migrated grave when it was committed durably, null when no
  // migration applies (already exact, foreign region, unexpanded world), and
  // false when a migration was needed but the durable write failed — the
  // caller must then fail closed instead of placing a chest at a stale
  // pre-expansion coordinate.
  function migrateLegacyGraveExtent(grave, world, regionId) {
    if (!grave || !world || !RS.Save || !RS.Save.setGravestone) return null;
    if (grave.regionId !== regionId) return null;
    // Compare the stored extent against the actual intended extent of this
    // world: only the exact expanded stamp skips. An older marker (e.g. the
    // legacy 24000x16000) is a grave generated pre-expansion and migrates.
    if (typeof grave.extentW === 'number' && isFinite(grave.extentW) &&
        typeof grave.extentH === 'number' && isFinite(grave.extentH) &&
        grave.extentW === world.w && grave.extentH === world.h) return null;
    var sc = legacyExtentScale(world);
    if (!sc) return null;
    var nx = U.clamp(Math.round(grave.x * sc.sx), 100, world.w - 100);
    var ny = U.clamp(Math.round(grave.y * sc.sy), 100, world.h - 100);
    var spot = nearestClearSpot(world, nx, ny);
    var migrated = {
      x: spot.x,
      y: spot.y,
      regionId: grave.regionId,
      regionName: grave.regionName,
      zoneName: grave.zoneName,
      items: (grave.items || []).map(function (s) { return { id: s.id, count: s.count }; }),
      value: grave.value,
      createdAt: grave.createdAt,
      expiresAt: grave.expiresAt,
      lootedCount: grave.lootedCount,
      extentW: world.w,
      extentH: world.h,
    };
    var prev = grave;
    // Single durable write: txBegin defers every internal save() and
    // snapshots the exact prior profile; txCommit is the one observable
    // storage write and its real result decides. Commit failure or any throw
    // aborts back to the exact legacy grave in memory and on disk (the
    // failed write never landed), so memory and disk can never diverge.
    if (typeof RS.Save.txBegin === 'function' &&
        typeof RS.Save.txCommit === 'function' &&
        typeof RS.Save.txAbort === 'function') {
      var opened = false;
      try {
        RS.Save.txBegin();
        opened = true;
        RS.Save.setGravestone(migrated);
        if (RS.Save.txCommit() === true) return migrated;
        RS.Save.txAbort();
        return false;
      } catch (e) {
        if (opened) { try { RS.Save.txAbort(); } catch (e2) { /* best-effort */ } }
        return false;
      }
    }
    // Defensive fallback for a Save build without transactions: still one
    // logical migration, failing closed on an unverifiable write.
    RS.Save.setGravestone(migrated);
    var ok = true;
    try { ok = RS.Save.save ? RS.Save.save() !== false : true; } catch (e) { ok = false; }
    if (!ok) { RS.Save.setGravestone(prev); return false; }
    return migrated;
  }

  function calcStacksValue(items) {
    let v = 0;
    if (!Array.isArray(items) || !RS.ITEMS) return 0;
    for (let i = 0; i < items.length; i++) {
      const d = RS.ITEMS[items[i].id];
      if (d) v += (d.value || 0) * (items[i].count || 1);
    }
    return v;
  }

  // Called from js/main.js finishRaid() right after lootSys.lose() on KIA/MIA.
  function onRaidLoss(outcome, summary, ctx) {
    if (!summary || !ctx || !ctx.lootSys || !ctx.lootSys.inv) return;
    const res = resolveProtectedOnDeath(ctx.lootSys.inv);

    // 1. Safe Pouch items are always returned immediately to Home Base bank.
    if (res.protectedStacks.length && RS.Save && RS.Save.addToStash) {
      RS.Save.addToStash(res.protectedStacks, true);
      // Blueprints kept by the Safe Pouch are learned (duplicates pay coins),
      // just as they would be on a successful extraction.
      if (RS.Enchanting && RS.Enchanting.learnBlueprintsFromStacks) {
        const learned = [];
        const dupCoins = RS.Enchanting.learnBlueprintsFromStacks(res.protectedStacks, learned, summary.bonusLines || null);
        if (learned.length) summary.blueprintsLearned = (summary.blueprintsLearned || []).concat(learned);
        if (dupCoins > 0) {
          RS.Save.addToStash([{ id: 'coins', count: dupCoins }], true);
          summary.bonusCoins = (summary.bonusCoins || 0) + dupCoins;
        }
        if (RS.Save.save) RS.Save.save();
      }
    }
    summary.protected = res.protectedItemized;
    summary.protectedValue = res.protectedValue;
    summary.pouchSlots = res.slots;
    summary.lost = res.unprotectedPack;
    summary.gearLost = res.unprotectedGear;
    summary.value = res.unprotectedValue;

    // 2. Gravestone creation on KIA death outside Wilderness.
    let wild = isWildernessDeath(ctx);
    // Wilderness deaths drop everything into a world loot pile (summary.wildernessDeath
    // is set by RS.Wilderness.onPlayerDeath before this runs) — never a gravestone.
    if (!wild.isWilderness && summary && summary.wildernessDeath) {
      wild = { isWilderness: true, reason: 'Slain in Wilderness Lvl ' + (summary.wildernessLevel || 1) + ' — drops stay in a world loot pile' };
    }
    const p = ctx.player;
    const world = ctx.world;

    if (outcome === 'killed' && !wild.isWilderness && res.unprotectedStacks.length > 0 && p && world) {
      const biome = world.biomeAt ? world.biomeAt(p.x, p.y) : null;
      const now = Date.now();
      // A second death must not wipe an existing unexpired gravestone: merge
      // the new unprotected stacks into it instead.
      const existing = getActiveGravestone();
      if (existing) {
        const mergedItems = existing.items.map(function (s) { return { id: s.id, count: s.count }; });
        for (let ni = 0; ni < res.unprotectedStacks.length; ni++) {
          const ns = res.unprotectedStacks[ni];
          let found = false;
          for (let mi = 0; mi < mergedItems.length; mi++) {
            if (mergedItems[mi].id === ns.id) { mergedItems[mi].count += ns.count; found = true; break; }
          }
          if (!found) mergedItems.push({ id: ns.id, count: ns.count });
        }
        existing.items = mergedItems;
        existing.value = calcStacksValue(mergedItems);
        existing.expiresAt = Math.max(existing.expiresAt, now + GRAVE_DURATION_MS);
        if (RS.Save && RS.Save.setGravestone) RS.Save.setGravestone(existing);
        summary.gravestone = {
          active: true,
          skippedWilderness: false,
          merged: true,
          x: existing.x,
          y: existing.y,
          regionId: existing.regionId,
          regionName: existing.regionName,
          zoneName: existing.zoneName,
          value: existing.value,
          itemCount: existing.items.length,
          expiresAt: existing.expiresAt,
        };
        return;
      }
      const grave = {
        x: Math.round(U.clamp(p.x, 120, (world.w || 3200) - 120)),
        y: Math.round(U.clamp(p.y, 120, (world.h || 2432) - 120)),
        regionId: ctx.regionId || 'isle',
        regionName: ctx.regionName || 'The Ransacked Isle',
        zoneName: (biome && biome.name) || ctx.regionName || 'Overworld',
        items: res.unprotectedStacks,
        value: res.unprotectedValue,
        createdAt: now,
        expiresAt: now + GRAVE_DURATION_MS,
        lootedCount: 0,
        // Durable physical extent of the world this grave was born in, so a
        // later load never mistakes a native expanded grave for a legacy one.
        extentW: world.w,
        extentH: world.h,
      };
      if (RS.Save && RS.Save.setGravestone) RS.Save.setGravestone(grave);
      summary.gravestone = {
        active: true,
        skippedWilderness: false,
        x: grave.x,
        y: grave.y,
        regionId: grave.regionId,
        regionName: grave.regionName,
        zoneName: grave.zoneName,
        value: grave.value,
        itemCount: grave.items.length,
        expiresAt: grave.expiresAt,
      };
    } else if (outcome === 'killed' && wild.isWilderness) {
      summary.gravestone = {
        active: false,
        skippedWilderness: true,
        reason: wild.reason,
      };
    } else {
      summary.gravestone = {
        active: false,
        skippedWilderness: false,
        reason: outcome === 'mia' ? 'Raid timer expired (MIA) — no gravestone placed' : '',
      };
    }
  }

  // -------------------------------------------------------------- HUD Pill
  function ensureHudEl() {
    if (rt.hudEl && rt.hudEl.parentNode) return rt.hudEl;
    const host = document.getElementById('hud-buffs') || document.getElementById('hud');
    if (!host) return null;
    let el = document.getElementById('hud-gravestone');
    if (!el) {
      el = document.createElement('div');
      el.id = 'hud-gravestone';
      el.className = 'hud-gravestone hidden';
      el.setAttribute('aria-live', 'polite');
      host.insertBefore(el, host.firstChild);
    }
    rt.hudEl = el;
    return el;
  }

  function hideHud() {
    if (rt.hudEl) rt.hudEl.classList.add('hidden');
  }

  // Read-only next legal crossing cue for a remote grave. Uses the actual
  // route planner and the exact generated source gate in the current world;
  // never moves the player, never mutates Save or travel. Fails closed to ''
  // (honest final-region-only fallback) whenever the route is locked,
  // unavailable or the gate is missing, malformed, foreign or off-anchor.
  function nextCrossingCue(grave) {
    const world = rt.world, player = rt.player;
    if (!grave || !grave.regionId || !world || world.isDungeon ||
        !player || !player.alive ||
        !Number.isFinite(player.x) || !Number.isFinite(player.y)) return '';
    const PG = RS.ContinentTravelGraph, D = RS.ContinentData;
    if (!PG || !PG.routePlan || !PG.travelLinks || !D || !D.getRegion) return '';
    const worldId = world.region && world.region.id;
    if (!worldId) return '';
    const plan = PG.routePlan(worldId, grave.regionId);
    if (!plan || !plan.ok || !plan.steps || !plan.steps.length) return '';
    const step = plan.steps[0];
    if (!step || step.source !== worldId || typeof step.routeId !== 'string') return '';
    // The exact generated source gate in this world (not an atlas coordinate,
    // not a remote corpse projection). A closed portal state is the normal
    // usable gateway; real progression refusal is caught below.
    const gate = (world.containers || []).find(function (c) {
      return c && c.continentTravel && c.routeId === step.routeId &&
        c.destination === step.destination && c.regionId === worldId;
    });
    if (!gate || gate.r !== 72 || !Number.isFinite(gate.x) || !Number.isFinite(gate.y)) return '';
    // Mirror the native validate() gate authority without its proximity leg:
    // authored paired edge, anchor tolerance, terrain and real progression.
    const link = PG.travelLinks(worldId).find(function (l) {
      return l && l.routeId === step.routeId && l.destination === step.destination;
    });
    if (!link || !Number.isFinite(link.x) || !Number.isFinite(link.y) ||
        Math.hypot(gate.x - link.x, gate.y - link.y) > 960 ||
        typeof world.isBlocked !== 'function' || world.isBlocked(gate.x, gate.y, 22)) return '';
    const check = PG.travelCheck(worldId, step.destination, step.routeId);
    if (!check || !check.ok) return '';
    const dest = D.getRegion(step.destination === 'isle' ? 'haven' : step.destination);
    if (!dest || typeof dest.name !== 'string' || !dest.name) return '';
    const graveShort = String(grave.regionName || grave.regionId).split(' ')[0];
    if (!graveShort) return '';
    const kind = step.kind === 'ferry' ? 'Ferry' : 'Trail';
    const dx = gate.x - player.x, dy = gate.y - player.y;
    const distM = Math.max(1, Math.round(Math.hypot(dx, dy) / 14));
    return graveShort + ' / ' + kind + ' ' + dest.name.split(' ')[0] +
      ' · ' + distM + 'm ' + bearingLabel(dx, dy);
  }

  function updateHud(grave) {
    const el = ensureHudEl();
    if (!el) return;
    if (!grave) {
      el.classList.add('hidden');
      return;
    }
    const rem = Math.max(0, grave.expiresAt - Date.now());
    const urgent = rem <= 120000;
    const sameRegion = !rt.world || (!rt.world.isDungeon && grave.regionId === rt.regionId);
    let locTxt = '';
    if (sameRegion && rt.player) {
      const dx = grave.x - rt.player.x;
      const dy = grave.y - rt.player.y;
      const distM = Math.max(1, Math.round(Math.hypot(dx, dy) / 14));
      locTxt = distM + 'm ' + bearingLabel(dx, dy);
    } else {
      locTxt = nextCrossingCue(grave) || (grave.regionName || grave.regionId);
    }
    const cnt = grave.items ? grave.items.length : 0;
    el.classList.remove('hidden');
    el.classList.toggle('urgent', urgent);
    el.classList.toggle('attack', !!rt.underAttack);
    el.innerHTML =
      '<span class="hg-ico" aria-hidden="true">' + graveGlyphSvg() + '</span>' +
      '<span class="hg-main">' +
        '<strong>GRAVE ' + fmtTimer(rem) + '</strong>' +
        '<em>' + (rt.underAttack ? 'RAIDER LOOTING! · ' : '') + escHtml(locTxt) + ' · ' + cnt + (cnt === 1 ? ' stack' : ' stacks') + '</em>' +
      '</span>';
  }

  function showBanner(msg, tone) {
    if (RS.WorldLife && RS.WorldLife.showBanner) {
      RS.WorldLife.showBanner(msg, tone || 'warn');
    } else if (RS.Render && rt.player) {
      const col = tone === 'danger' ? '#ff6b5a' : (tone === 'good' ? '#7be3ff' : '#ffd166');
      RS.Render.spawnFloat(msg, rt.player.x, rt.player.y - 44, col, 14);
    }
  }

  // -------------------------------------------------------------- Raid Lifecycle
  function spawnGraveRaiders(grave) {
    rt.raiders = [];
    if (!rt.combat || !rt.combat.spawnSpecialEnemy || !rt.world) return;
    const count = grave.items.length >= 4 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const ang = (i * Math.PI) + Math.random() * 1.4;
      const dist = 360 + Math.random() * 160;
      const rx = U.clamp(grave.x + Math.cos(ang) * dist, 120, (rt.world.w || 3200) - 120);
      const ry = U.clamp(grave.y + Math.sin(ang) * dist, 120, (rt.world.h || 2432) - 120);
      const en = rt.combat.spawnSpecialEnemy('raider', rx, ry, {
        name: 'Grave Raider',
        speedMul: 0.94,
        lootTier: 2,
      });
      if (en) {
        en._isGraveRaider = true;
        en._graveCombatSteered = true;
        en._graveSeeking = true;
        en._graveX = grave.x;
        en._graveY = grave.y;
        en._graveLootT = 0;
        en._graveLooting = false;
        rt.raiders.push(en);
      }
    }
  }

  function removeContainer() {
    if (!rt.container || !rt.lootSys || !rt.lootSys.containers) return;
    const idx = rt.lootSys.containers.indexOf(rt.container);
    if (idx >= 0) rt.lootSys.containers.splice(idx, 1);
    rt.container = null;
  }

  function startRaid(ctx) {
    rt.active = true;
    rt.world = ctx && ctx.world || null;
    rt.player = ctx && ctx.player || null;
    rt.combat = ctx && ctx.combat || null;
    rt.lootSys = ctx && ctx.lootSys || null;
    rt.raid = ctx && ctx.raid || null;
    rt.regionId = (ctx && ctx.raid && ctx.raid.region && ctx.raid.region.id) || (ctx && ctx.regionId) || 'isle';
    rt.container = null;
    rt.raiders = [];
    rt.underAttack = false;
    rt.lastAlertT = -99;
    rt.elapsed = 0;

    const grave = getActiveGravestone();
    if (!grave) {
      hideHud();
      return;
    }

    // One-time legacy 24k -> normalized 2x extent migration for this world.
    // A failed durable commit fails closed: no chest is placed at a stale
    // pre-expansion coordinate and the exact legacy grave stays on disk for a
    // clean retry.
    let runtimeGrave = grave;
    const migrated = migrateLegacyGraveExtent(grave, rt.world, rt.regionId);
    if (migrated === false) {
      rt.container = null;
      hideHud();
      return;
    }
    if (migrated) runtimeGrave = migrated;

    if (rt.world && !rt.world.isDungeon && runtimeGrave.regionId === rt.regionId && rt.lootSys) {
      const gx = U.clamp(runtimeGrave.x, 100, (rt.world.w || 3200) - 100);
      const gy = U.clamp(runtimeGrave.y, 100, (rt.world.h || 2432) - 100);
      const c = {
        type: 'bag',
        isGravestone: true,
        name: 'Your Gravestone',
        icon: 'skull',
        x: gx,
        y: gy,
        w: 38,
        h: 48,
        r: 26,
        solid: false,
        seed: (runtimeGrave.createdAt || 1) >>> 0,
        tier: 4,
        state: 'opened',
        items: runtimeGrave.items.map(function (s) { return { id: s.id, count: s.count }; }),
        searchTime: 0,
        searchT: 0,
        popT: 0,
        glintColor: '#7be3ff',
      };
      rt.lootSys.containers.push(c);
      rt.container = c;
      spawnGraveRaiders(runtimeGrave);
      showBanner('GRAVESTONE ACTIVE (' + fmtTimer(runtimeGrave.expiresAt - Date.now()) + ') — RACE TO RECLAIM YOUR GEAR!', 'good');
    }
    updateHud(runtimeGrave);
  }

  function stopRaid() {
    rt.active = false;
    rt.container = null;
    rt.raiders = [];
    rt.underAttack = false;
    hideHud();
  }

  function syncContainerToSave(grave) {
    if (!rt.container || !grave || !RS.Save) return grave;
    const cItems = rt.container.items || [];
    if (cItems.length === 0) {
      removeContainer();
      RS.Save.clearGravestone();
      rt.underAttack = false;
      hideHud();
      if (RS.Render && rt.player) {
        RS.Render.spawnSparks(rt.player.x, rt.player.y - 16, 20, '#7be3ff');
        RS.Render.spawnFloat('GRAVESTONE RECLAIMED!', rt.player.x, rt.player.y - 44, '#7be3ff', 15);
      }
      if (RS.Audio && RS.Audio.extracted) RS.Audio.extracted();
      showBanner('✦ GRAVESTONE RECLAIMED!', 'good');
      return null;
    }
    // Keep save in sync if player took some items out
    if (cItems.length !== grave.items.length || calcStacksValue(cItems) !== grave.value) {
      grave.items = cItems.map(function (s) { return { id: s.id, count: s.count }; });
      grave.value = calcStacksValue(grave.items);
      RS.Save.setGravestone(grave);
    }
    return grave;
  }

  function raiderStealOne(en, grave) {
    if (!rt.container || !rt.container.items || !rt.container.items.length) return;
    if (!RS.Save || !RS.Save.getGravestone) return;
    // Pick highest-value stack to steal (earliest index wins ties)
    const live = rt.container.items;
    let bestIdx = 0;
    let bestVal = -1;
    for (let i = 0; i < live.length; i++) {
      const st = live[i];
      const d = RS.ITEMS && RS.ITEMS[st.id];
      const v = d ? (d.value || 0) * st.count : 0;
      if (v > bestVal) { bestVal = v; bestIdx = i; }
    }
    const stolen = live[bestIdx];

    // Stage the detached exact remainder + looted count; do NOT touch the live
    // grave container, the enemy drop payload or any success cue until the
    // real Save transaction has committed and been verified.
    const stagedItems = [];
    for (let i = 0; i < live.length; i++) {
      if (i === bestIdx) continue;
      stagedItems.push({ id: live[i].id, count: live[i].count });
    }
    const stagedLooted = (grave.lootedCount || 0) + 1;
    const stagedValue = calcStacksValue(stagedItems);
    const staged = Object.assign({}, grave, {
      items: stagedItems, value: stagedValue, lootedCount: stagedLooted
    });
    const prior = RS.Save.getGravestone();

    // Checked real Save transaction: txBegin snapshots the profile and defers
    // every write, txCommit performs the single observable write and returns
    // true only when it reached storage, txAbort restores the exact prior
    // profile. Validate the exact persisted remainder (or real deletion);
    // refusal, failure or silent no-op leaves profile and runtime untouched
    // so a valid retry remains possible.
    const exact = function (p) {
      return !!p && p.lootedCount === stagedLooted && p.value === stagedValue &&
        Array.isArray(p.items) && p.items.length === stagedItems.length &&
        stagedItems.every(function (s, i) {
          return p.items[i] && p.items[i].id === s.id && p.items[i].count === s.count;
        });
    };
    const stageMutation = function () {
      if (stagedItems.length === 0) {
        if (RS.Save.clearGravestone) {
          RS.Save.clearGravestone();
          return !RS.Save.getGravestone();
        }
        return false;
      }
      if (RS.Save.setGravestone) {
        RS.Save.setGravestone(staged);
        return exact(RS.Save.getGravestone());
      }
      return false;
    };
    let committed = false;
    const useTx = typeof RS.Save.txBegin === 'function' &&
      typeof RS.Save.txCommit === 'function' && typeof RS.Save.txAbort === 'function';
    if (useTx) {
      let opened = false;
      try {
        RS.Save.txBegin();
        opened = true;
        committed = stageMutation();
        if (committed && RS.Save.txCommit() !== true) committed = false;
      } catch (e) {
        committed = false;
      }
      if (!committed) {
        if (opened) { try { RS.Save.txAbort(); } catch (e) { /* snapshot restore best-effort */ } }
        return;
      }
    } else {
      try {
        committed = stageMutation();
      } catch (e) {
        committed = false;
      }
      if (!committed) {
        // No transaction API: restore the exact prior profile if the API
        // mutated it before failing (set/clear assign before persisting).
        const now = RS.Save.getGravestone();
        if (now !== prior) {
          try {
            if (prior) RS.Save.setGravestone(prior);
            else if (RS.Save.clearGravestone) RS.Save.clearGravestone();
          } catch (e) { /* data already restored; nothing further can persist */ }
        }
        return;
      }
    }

    // Commit verified — now perform the actual transfer, payload and cues.
    live.splice(bestIdx, 1);
    if (!en.dropLoot) en.dropLoot = { items: [] };
    if (!Array.isArray(en.dropLoot.items)) en.dropLoot.items = [];
    en.dropLoot.items.push({ id: stolen.id, count: stolen.count });

    grave.lootedCount = stagedLooted;
    grave.items = stagedItems;
    grave.value = stagedValue;

    const def = RS.ITEMS && RS.ITEMS[stolen.id];
    const itemName = def ? def.name : stolen.id;
    if (RS.Render) {
      RS.Render.spawnFloat('RAIDER STOLE ' + itemName.toUpperCase() + '!', rt.container.x, rt.container.y - 42, '#ff6b5a', 13);
      RS.Render.spawnSparks(rt.container.x, rt.container.y - 12, 10, '#ff6b5a');
    }

    if (stagedItems.length === 0) {
      removeContainer();
      rt.underAttack = false;
      hideHud();
      if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
      showBanner('GRAVESTONE PLUNDERED BY RAIDERS — SLAY THEM TO RECOVER!', 'danger');
    } else {
      showBanner('GRAVE RAIDER STOLE ' + itemName.toUpperCase() + '! SLAY THEM TO RECOVER!', 'danger');
    }
  }

  function updateRaiders(dt, grave) {
    rt.underAttack = false;
    if (!rt.container || !rt.combat || !rt.combat.enemies || !rt.player) return;
    const gx = rt.container.x;
    const gy = rt.container.y;
    const enemies = rt.combat.enemies;

    for (let i = 0; i < enemies.length; i++) {
      const en = enemies[i];
      if (!en || !en.alive) continue;
      if (!en._isGraveRaider) continue;

      const distToGrave = Math.hypot(en.x - gx, en.y - gy);
      const distToPlayer = Math.hypot(en.x - rt.player.x, en.y - rt.player.y);


      // If player closes in, raider breaks off looting to fight the player
      if (rt.player.alive && distToPlayer < RAIDER_PLAYER_AGGRO) {
        en._graveSeeking = false;
        en._graveHolding = false;
        en._graveLooting = false;
        en._graveLootT = Math.max(0, (en._graveLootT || 0) - dt * 1.5);
        continue;
      }

      if (distToGrave > RAIDER_LOOT_RANGE) {
        en._graveLooting = false;
        // Hand steering to combat.update so patrol AI can't overwrite it.
        en._graveSeeking = true;
        en._graveHolding = false;
        en._graveX = gx;
        en._graveY = gy;
        if (en._graveCombatSteered) continue;
        // Gently steer toward the gravestone
        const spd = (en.speed || 95) * (en.speedMul || 1) * 0.72;
        const ang = Math.atan2(gy - en.y, gx - en.x);
        const nx = en.x + Math.cos(ang) * spd * dt;
        const ny = en.y + Math.sin(ang) * spd * dt;
        if (!rt.world || !rt.world.isBlocked || !rt.world.isBlocked(nx, ny, en.r || 14)) {
          en.x = nx;
          en.y = ny;
          en.angle = ang;
          en.walkPhase = (en.walkPhase || 0) + dt * 6;
        }
      } else {
        en._graveSeeking = false;
        en._graveHolding = true;
        en._graveLooting = true;
        en._graveLootT = (en._graveLootT || 0) + dt;
        rt.underAttack = true;
        if (rt.elapsed - rt.lastAlertT > 8) {
          rt.lastAlertT = rt.elapsed;
          showBanner('RIVAL RAIDER LOOTING YOUR GRAVESTONE!', 'danger');
        }
        if (en._graveLootT >= RAIDER_LOOT_TIME) {
          en._graveLootT = 0;
          raiderStealOne(en, grave);
          if (!rt.container) return;
        }
      }
    }
  }

  function update(dt, ctx) {
    if (!rt.active) return;
    rt.elapsed += dt;
    if (ctx) {
      if (ctx.world) rt.world = ctx.world;
      if (ctx.player) rt.player = ctx.player;
      if (ctx.combat) rt.combat = ctx.combat;
      if (ctx.lootSys) rt.lootSys = ctx.lootSys;
    }

    const rawGrave = RS.Save && RS.Save.getGravestone ? RS.Save.getGravestone() : null;
    if (!rawGrave) {
      if (rt.container) removeContainer();
      hideHud();
      return;
    }

    // Check expiration
    if (rawGrave.expiresAt <= Date.now()) {
      removeContainer();
      RS.Save.clearGravestone();
      rt.underAttack = false;
      hideHud();
      if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
      showBanner('YOUR GRAVESTONE CRUMBLED — UNCLAIMED ITEMS LOST', 'danger');
      return;
    }

    const grave = syncContainerToSave(rawGrave);
    if (!grave) return;

    if (rt.container && rt.world && !rt.world.isDungeon) {
      updateRaiders(dt, grave);
    }

    updateHud(grave);
  }

  // -------------------------------------------------------------- World & Map Rendering
  function drawWorldMarkers(ctx, W, H, cam, time) {
    if (!rt.active || !rt.container || (rt.world && rt.world.isDungeon)) return;
    const grave = getActiveGravestone();
    if (!grave) return;

    const S3 = RS.Scene3D;
    const use3D = !!(S3 && S3.ready && S3.screenAt);
    const zoom = (cam && cam.zoom) || 1;
    const cx = cam ? cam.x + (cam.shakeX || 0) : 0;
    const cy = cam ? cam.y + (cam.shakeY || 0) : 0;
    const ox = W / 2 - cx * zoom;
    const oy = H / 2 - cy * zoom;

    function proj(wx, wy, hOff) {
      if (use3D) {
        const out = S3.screenAt(wx, wy, hOff || 0);
        if (out && out.ok) return out;
        return null;
      }
      return { x: wx * zoom + ox, y: wy * zoom + oy - (hOff || 0) * zoom };
    }

    const gx = rt.container.x;
    const gy = rt.container.y;
    const pt = proj(gx, gy, 8);
    const rem = Math.max(0, grave.expiresAt - Date.now());
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.8);
    const col = rt.underAttack ? '#ff6b5a' : '#7be3ff';

    ctx.save();
    const onScreen = pt && pt.x >= 24 && pt.x <= W - 24 && pt.y >= 24 && pt.y <= H - 24;
    if (onScreen) {
      // Spectral ground ring
      ctx.strokeStyle = col;
      ctx.lineWidth = rt.underAttack ? 3.2 : 2.4;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y + 6, 26 + pulse * 8, 12 + pulse * 4, 0, 0, TAU);
      ctx.stroke();

      // Rising spectral light pillar
      const grad = ctx.createLinearGradient(pt.x, pt.y + 6, pt.x, pt.y - 120);
      grad.addColorStop(0, rt.underAttack ? 'rgba(255, 107, 90, 0.42)' : 'rgba(123, 227, 255, 0.36)');
      grad.addColorStop(1, 'rgba(123, 227, 255, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(pt.x - 14, pt.y - 120, 28, 126);

      // Stone gravestone obelisk silhouette
      const sx = pt.x;
      const sy = pt.y + 4;
      ctx.fillStyle = '#3b424d';
      ctx.strokeStyle = '#14171c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx - 13, sy);
      ctx.lineTo(sx - 11, sy - 26);
      ctx.quadraticCurveTo(sx, sy - 38, sx + 11, sy - 26);
      ctx.lineTo(sx + 13, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Engraved glowing cross
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 27);
      ctx.lineTo(sx, sy - 10);
      ctx.moveTo(sx - 6, sy - 21);
      ctx.lineTo(sx + 6, sy - 21);
      ctx.stroke();

      // Floating label + countdown
      const top = proj(gx, gy, 62 + Math.sin(time * 2.4) * 4) || { x: sx, y: sy - 46 };
      ctx.font = '700 11px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(8, 10, 14, 0.9)';
      ctx.fillStyle = rt.underAttack ? '#ff9d92' : '#dff7ff';
      const label = 'YOUR GRAVESTONE · ' + fmtTimer(rem);
      ctx.strokeText(label, top.x, top.y - 8);
      ctx.fillText(label, top.x, top.y - 8);

      ctx.font = '600 10px Georgia, serif';
      ctx.fillStyle = '#ffe08a';
      const sub = (rt.underAttack ? 'RAIDER LOOTING · ' : '') + grave.items.length + ' stacks · ' + fmtVal(grave.value);
      ctx.strokeText(sub, top.x, top.y + 6);
      ctx.fillText(sub, top.x, top.y + 6);
    } else if (rt.player) {
      // Off-screen directional indicator along screen edge
      const ang = Math.atan2(gy - rt.player.y, gx - rt.player.x);
      const padX = 56;
      const padY = 58;
      const hw = W / 2 - padX;
      const hh = H / 2 - padY;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const scale = Math.min(
        Math.abs(cos) > 0.001 ? hw / Math.abs(cos) : 1e9,
        Math.abs(sin) > 0.001 ? hh / Math.abs(sin) : 1e9
      );
      const ex = W / 2 + cos * scale;
      const ey = H / 2 + sin * scale;
      const distM = Math.max(1, Math.round(Math.hypot(gx - rt.player.x, gy - rt.player.y) / 14));

      ctx.translate(ex, ey);
      ctx.fillStyle = 'rgba(14, 18, 26, 0.84)';
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, TAU);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(19, 0);
      ctx.lineTo(10, -5);
      ctx.lineTo(10, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(0, 5);
      ctx.moveTo(-4, -1.5);
      ctx.lineTo(4, -1.5);
      ctx.stroke();

      ctx.font = '700 10px Georgia, serif';
      ctx.textBaseline = 'alphabetic';
      ctx.strokeStyle = 'rgba(8, 10, 14, 0.9)';
      ctx.lineWidth = 3;
      ctx.fillStyle = col;
      const tag = distM + 'm · ' + fmtTimer(rem);
      ctx.strokeText(tag, 0, 26);
      ctx.fillText(tag, 0, 26);
    }
    ctx.restore();
  }

  function drawMapOverlay(c, x0, y0, s, time, isFullMap, opts) {
    const grave = getActiveGravestone();
    if (!grave) return;
    if (rt.active && rt.world && rt.world.isDungeon) return;
    if (rt.active && grave.regionId !== rt.regionId) return;

    const gx = x0 + grave.x * s;
    const gy = y0 + grave.y * s;
    const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 4.6);
    const col = rt.underAttack ? '#ff6b5a' : '#7be3ff';

    c.save();
    // Pulsing outer ring
    c.strokeStyle = col;
    c.lineWidth = isFullMap ? 2.4 : 1.8;
    c.beginPath();
    c.arc(gx, gy, (isFullMap ? 12 : 6.5) + pulse * (isFullMap ? 5 : 2.8), 0, TAU);
    c.stroke();

    // Tombstone badge
    c.fillStyle = '#121821';
    c.strokeStyle = col;
    c.lineWidth = isFullMap ? 2 : 1.4;
    c.beginPath();
    c.arc(gx, gy, isFullMap ? 9 : 4.8, 0, TAU);
    c.fill();
    c.stroke();

    // Cross inside
    const cr = isFullMap ? 4.5 : 2.6;
    c.strokeStyle = '#ffffff';
    c.lineWidth = isFullMap ? 2 : 1.3;
    c.beginPath();
    c.moveTo(gx, gy - cr);
    c.lineTo(gx, gy + cr);
    c.moveTo(gx - cr * 0.72, gy - cr * 0.25);
    c.lineTo(gx + cr * 0.72, gy - cr * 0.25);
    c.stroke();

    if (isFullMap) {
      const rem = Math.max(0, grave.expiresAt - Date.now());
      c.font = '700 11px Georgia, serif';
      c.textAlign = 'center';
      c.strokeStyle = 'rgba(8, 10, 14, 0.92)';
      c.lineWidth = 3;
      c.fillStyle = col;
      const lbl = 'GRAVESTONE · ' + fmtTimer(rem) + ' (' + grave.items.length + ')';
      if (opts && opts.placeLabel && opts.occupied && opts.mapRect) {
        opts.placeLabel(c, gx, gy, 11, lbl, col, 10.5, opts.mapRect, opts.occupied, { labelGap: 4.5, labelPadX: 5, labelPadY: 2.4, pillR: 3, pillBg: 'rgba(18,12,6,0.84)', pillStroke: 'rgba(143,123,85,0.55)', pillLine: 1 }, false, 60);
      } else {
        c.strokeText(lbl, gx, gy - 15);
        c.fillText(lbl, gx, gy - 15);
      }
    }
    c.restore();
  }

  // -------------------------------------------------------------- Home Base UI
  function renderSlotPinButton(slotKey, hasItem, summary) {
    if (!hasItem) return '';
    // Potion buttons must toggle the persisted identity key ('med:brew'),
    // not the deploy index ('med1') which compaction/consumption may shift.
    const effKey = (summary && summary.slotPinKeys && summary.slotPinKeys[slotKey]) || slotKey;
    const mode = summary && summary.chosenSlots ? summary.chosenSlots[slotKey] : null;
    const pinned = mode === 'pinned';
    const auto = mode === 'auto';
    const title = pinned
      ? 'Pinned in Safe Pouch (always kept on death) — tap to unpin'
      : (auto ? 'Auto-protected by Safe Pouch — tap to pin this slot' : 'Tap to protect this slot in your Safe Pouch');
    const cls = 'lo-pin' + (pinned ? ' on' : (auto ? ' auto' : ''));
    return '<button class="' + cls + '" type="button" data-pin-slot="' + escHtml(effKey) + '" title="' + escHtml(title) + '" aria-label="' + escHtml(title) + '">' + shieldSvg() + '</button>';
  }

  function renderHomeBannerHtml() {
    const grave = getActiveGravestone();
    if (!grave) return '';
    const rem = Math.max(0, grave.expiresAt - Date.now());
    const urgent = rem <= 120000;
    return '<div class="lo-grave-banner' + (urgent ? ' urgent' : '') + '" id="base-grave-banner">' +
      '<div class="lgb-head">' +
        '<span class="lgb-ico">' + graveGlyphSvg() + '</span>' +
        '<div class="lgb-title">' +
          '<strong>ACTIVE GRAVESTONE · <span id="base-grave-timer">' + fmtTimer(rem) + '</span></strong>' +
          '<span>' + escHtml(grave.regionName || grave.regionId) + ' (' + escHtml(grave.zoneName || 'Overworld') + ')</span>' +
        '</div>' +
        '<strong class="lgb-val">' + fmtVal(grave.value) + '</strong>' +
      '</div>' +
      '<div class="lgb-sub">' + grave.items.length + (grave.items.length === 1 ? ' item stack' : ' item stacks') + ' waiting to be reclaimed. Deploy to ' + escHtml(grave.regionName || grave.regionId) + ' before time runs out or rival raiders loot it.</div>' +
    '</div>';
  }

  function renderHomePouchHtml(cur) {
    // One-time migration of legacy index-based med pins to stable identity
    // pins ('med1' -> 'med:brew') while the loadout is still known. Home
    // always renders before a raid deploys, so by death time pins are stable.
    if (cur && Array.isArray(cur.meds) && RS.Save && RS.Save.getSafePouch) {
      const p0 = RS.Save.getSafePouch();
      if (p0 && Array.isArray(p0.pinned) && p0.pinned.some(function (k) { return typeof k === 'string' && /^med\d+$/.test(k); })) {
        const migrated = [];
        let changed = false;
        for (let i = 0; i < p0.pinned.length; i++) {
          let k = p0.pinned[i];
          const m = /^med(\d+)$/.exec(k);
          if (m) {
            if (cur.meds[+m[1]]) {
              k = medPinKey(+m[1], cur.meds[+m[1]]);
              if (k !== p0.pinned[i]) changed = true;
            } else {
              // Slot is empty: identity unknowable and no pin button exists
              // for it. Drop rather than keep an index pin that would latch
              // onto whatever loot ends up at that index on the next death.
              changed = true;
              continue;
            }
          }
          if (migrated.indexOf(k) < 0) migrated.push(k);
        }
        if (changed && RS.Save.setSafePouchPinned) RS.Save.setSafePouchPinned(migrated);
      }
    }
    const sum = getProtectedLoadoutSummary(cur);
    const coins = RS.Save && RS.Save.stashCount ? RS.Save.stashCount('coins') : 0;
    const next = sum.nextTier;
    const canUp = next ? coins >= next.cost : false;

    let slotsHtml = '';
    for (let i = 0; i < sum.slots; i++) {
      const it = sum.chosen[i];
      if (it) {
        // Tag from the slot's actual mode: duplicate slots of one identity can
        // match a pin but only the one consuming a slot may claim PINNED.
        const tag = (sum.chosenSlots[it.slot] === 'pinned') ? 'PINNED' : 'AUTO';
        slotsHtml += '<div class="sp-chip filled r-' + escHtml(it.rarity) + '">' +
          '<span class="sp-shield">' + shieldSvg() + '</span>' +
          '<span class="sp-name">' + escHtml(it.name) + (it.count > 1 ? ' ×' + it.count : '') + '</span>' +
          '<em class="sp-tag">' + tag + '</em>' +
        '</div>';
      } else {
        slotsHtml += '<div class="sp-chip empty">' +
          '<span class="sp-shield">' + shieldSvg() + '</span>' +
          '<span class="sp-name">Auto-protects top loot</span>' +
        '</div>';
      }
    }

    let upHtml = '';
    if (next) {
      upHtml = '<button id="base-upgrade-pouch" class="mini-btn sp-upgrade' + (canUp ? ' ready' : ' locked') + '" type="button"' + (canUp ? '' : ' disabled') + '>' +
        'UPGRADE TO ' + next.slots + ' SLOTS · ' + fmtVal(next.cost) +
      '</button>';
    } else {
      upHtml = '<span class="sp-max">MAX TIER · 3/3 SLOTS</span>';
    }

    return '<div class="lo-pouch">' +
      '<div class="lo-pouch-head">' +
        '<div><strong><span class="pouch-shield">' + shieldSvg() + '</span>' + escHtml(sum.tier.name.toUpperCase()) + '</strong><span>' + sum.slots + ' protected ' + (sum.slots === 1 ? 'slot' : 'slots') + ' · always kept on death</span></div>' +
        upHtml +
      '</div>' +
      '<div class="sp-chips">' + slotsHtml + '</div>' +
      '<div class="lo-pouch-hint">Tap <span class="pouch-shield-inline">' + shieldSvg() + '</span> on any equipment or potion slot to pin it. Open slots auto-protect your highest-value items on death.</div>' +
    '</div>';
  }

  function handleHomeClick(e, onChanged, showToast) {
    const pinBtn = e.target.closest('[data-pin-slot]');
    if (pinBtn) {
      e.stopPropagation();
      const sk = pinBtn.getAttribute('data-pin-slot');
      const nowPinned = togglePinSlot(sk);
      if (nowPinned === null) {
        // Quota/no-op/throw: the profile was rolled back, so report the
        // failure — never the success toast, refresh or click audio.
        if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
        if (showToast) showToast('Safe Pouch could not save — pin unchanged', 'warn');
        return true;
      }
      if (RS.Audio && RS.Audio.click) RS.Audio.click();
      if (onChanged) onChanged();
      if (showToast) showToast(nowPinned ? 'Pinned to Safe Pouch' : 'Removed from Safe Pouch pins', 'info');
      return true;
    }
    const upBtn = e.target.closest('#base-upgrade-pouch');
    if (upBtn) {
      e.stopPropagation();
      const res = upgradePouch();
      if (res.ok) {
        if (onChanged) onChanged();
        if (showToast) showToast('Upgraded to ' + res.tier.name + ' (' + res.tier.slots + ' protected slots)!', 'good');
      } else {
        if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
        if (showToast) showToast(res.reason || 'Cannot upgrade Safe Pouch', 'warn');
      }
      return true;
    }
    return false;
  }

  function startHomeTimer(onExpired) {
    stopHomeTimer();
    rt.homeTimer = setInterval(function () {
      const el = document.getElementById('base-grave-timer');
      const banner = document.getElementById('base-grave-banner');
      if (!el || !banner) return;
      const grave = getActiveGravestone();
      if (!grave) {
        stopHomeTimer();
        if (onExpired) onExpired();
        return;
      }
      const rem = Math.max(0, grave.expiresAt - Date.now());
      el.textContent = fmtTimer(rem);
      banner.classList.toggle('urgent', rem <= 120000);
    }, 1000);
  }

  function stopHomeTimer() {
    if (rt.homeTimer) {
      clearInterval(rt.homeTimer);
      rt.homeTimer = null;
    }
  }

  // Pack / LootUI helper banner
  function renderPackNoticeHtml() {
    const p = getPouchState();
    const cap = U.clamp(p.slots || 1, 1, 3);
    const tier = getPouchTier(p.level);
    return '<div class="loot-pouch-bar"><span><span class="pouch-shield">' + shieldSvg() + '</span>' + escHtml(tier.name) + '</span><em>' + cap + (cap === 1 ? ' slot' : ' slots') + ' kept on death</em></div>';
  }

  let regionCache=new WeakMap();
  function regionSwap(ctx){
    if(rt.world)regionCache.set(rt.world,Object.assign({},rt));
    const old=regionCache.get(ctx.world);
    if(old){Object.assign(rt,old,{player:ctx.player,combat:ctx.combat,lootSys:ctx.lootSys,raid:ctx.raid});updateHud(getActiveGravestone());}
    else startRaid(ctx);
  }
  function beginRegionRaid(ctx){regionCache=new WeakMap();startRaid(ctx);}
  RS.Gravestone = {
    regionSwap,beginRegionRaid,
    GRAVE_DURATION_MS: GRAVE_DURATION_MS,
    POUCH_TIERS: POUCH_TIERS,
    getPouchState: getPouchState,
    getPouchTier: getPouchTier,
    getNextPouchTier: getNextPouchTier,
    canUpgradePouch: canUpgradePouch,
    upgradePouch: upgradePouch,
    isPinnedSlot: isPinnedSlot,
    togglePinSlot: togglePinSlot,
    getProtectedLoadoutSummary: getProtectedLoadoutSummary,
    resolveProtectedOnDeath: resolveProtectedOnDeath,
    isWildernessDeath: isWildernessDeath,
    getActiveGravestone: getActiveGravestone,
    onRaidLoss: onRaidLoss,
    startRaid: startRaid,
    stopRaid: stopRaid,
    update: update,
    drawWorldMarkers: drawWorldMarkers,
    drawMapOverlay: drawMapOverlay,
    renderSlotPinButton: renderSlotPinButton,
    renderHomeBannerHtml: renderHomeBannerHtml,
    renderHomePouchHtml: renderHomePouchHtml,
    handleHomeClick: handleHomeClick,
    startHomeTimer: startHomeTimer,
    stopHomeTimer: stopHomeTimer,
    renderPackNoticeHtml: renderPackNoticeHtml,
    fmtTimer: fmtTimer,
  };
})();

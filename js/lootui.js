// Raidscape — raid loot window and backpack panel (DOM overlay).
(function () {
  const RS = window.RS = window.RS || {};
  const Items = RS.Items;

  const el = {};
  const state = { loot: null, container: null, tab: 'container', lore: null, area: false, areaRows: null };
  // Transient field-omen selection (Wayfarer rest only): the chosen row's band
  // text, re-validated every render. Never persisted, never an identity.
  let omenSel = null;
  // Per-render map of pack index to the stack and raid context captured
  // at render time, so a click re-checks the exact row it was offered on.
  let omenOffers = null;
  const OMEN_CUE_TEXT = { 'none': 'NO SOCKETS', 'one-or-two': 'ONE OR TWO', 'three-plus': 'THREE OR MORE' };

  function matchesOmenOffer(cap, loot, i) {
    return cap && loot && cap.loot === loot && cap.world === loot.world &&
      cap.seed === loot.world.seed && cap.player === loot.player && cap.raid === loot.raid &&
      loot.inv && loot.inv.items[i] === cap.stack && cap.stack.id === cap.id;
  }

  // Stable key for an area source row: real containers carry no ids, so fall
  // back to the source's position in the freshly-derived eligible list.
  function areaKey(c, idx) {
    return c.id != null ? String(c.id) : String(idx);
  }

  function areaSourceByKey(key) {
    const list = (state.loot && state.loot.nearbyAreaDrops) ? state.loot.nearbyAreaDrops() : [];
    for (let s = 0; s < list.length; s++) {
      if (areaKey(list[s], s) === key) return list[s];
    }
    return null;
  }

  function init() {
    el.modal = document.getElementById('loot-modal');
    el.card = el.modal ? el.modal.querySelector('.loot-card') : null;
    el.headIco = document.getElementById('loot-head-ico');
    el.kicker = document.getElementById('loot-kicker');
    el.title = document.getElementById('loot-title');
    el.closeBtn = document.getElementById('loot-close');
    el.tabs = document.getElementById('loot-tabs');
    el.tabContainer = el.tabs ? el.tabs.querySelector('[data-tab="container"]') : null;
    el.tabPack = el.tabs ? el.tabs.querySelector('[data-tab="pack"]') : null;
    el.packCount = document.getElementById('loot-pack-count');
    el.list = document.getElementById('loot-list');
    el.capSlots = document.getElementById('loot-cap-slots');
    el.capWeight = document.getElementById('loot-cap-weight');
    el.capFill = document.getElementById('loot-cap-fill');
    el.capValue = document.getElementById('loot-cap-value');
    el.takeAll = document.getElementById('loot-take-all');
    el.done = document.getElementById('loot-done');

    // Lore journal modal (read a note, pause, dismiss).
    el.loreModal = document.getElementById('lore-modal');
    el.loreCard = el.loreModal ? el.loreModal.querySelector('.lore-card') : null;
    el.loreIco = document.getElementById('lore-head-ico');
    el.loreKicker = document.getElementById('lore-kicker');
    el.loreTitle = document.getElementById('lore-title');
    el.loreClose = document.getElementById('lore-close');
    el.loreText = document.getElementById('lore-text');
    el.loreSource = document.getElementById('lore-source');
    el.loreXp = document.getElementById('lore-xp');
    el.loreDone = document.getElementById('lore-done');

    if (el.loreModal) {
      if (el.loreClose) el.loreClose.addEventListener('click', closeLore);
      if (el.loreDone) el.loreDone.addEventListener('click', closeLore);
      el.loreModal.addEventListener('click', function (e) {
        if (e.target === el.loreModal) closeLore();
      });
    }

    if (!el.modal) return;

    el.closeBtn.addEventListener('click', closeLoot);
    el.done.addEventListener('click', closeLoot);
    el.modal.addEventListener('click', function (e) {
      if (e.target === el.modal) closeLoot();
    });
    el.takeAll.addEventListener('click', function () {
      if (!state.loot || !state.container) return;
      let got;
      if (state.area && state.loot.takeAllFromAreaDrops) {
        // Area mode: take from every eligible nearby pile, rechecked per source.
        got = state.loot.takeAllFromAreaDrops();
      } else {
        got = state.loot.takeAllFromContainer(state.container);
      }
      if (got <= 0) RS.Audio.deny();
      render();
    });
    el.tabs.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-tab]');
      if (!btn) return;
      const tab = btn.getAttribute('data-tab');
      if (tab === 'container' && !state.container) return;
      state.tab = tab;
      RS.Audio.click();
      render();
    });
    el.list.addEventListener('click', function (e) {
      const act = e.target.closest('[data-act]');
      if (act) {
        handleAction(act);
        return;
      }
      const row = e.target.closest('[data-take]');
      if (row && !row.classList.contains('blocked')) {
        const i = parseInt(row.getAttribute('data-take'), 10);
        if (isFinite(i)) takeOne(i);
        return;
      }
      // Area rows are whole-row pickups: icon/name/background taps route
      // through the same render index captured at render time as the TAKE
      // button (same eligibility recheck, blocked no-op, partial semantics).
      // The [data-act] branch above returns first, so a button tap can never
      // double-fire through this path.
      const arow = e.target.closest('.loot-row[data-ri]');
      if (arow && state.area && !arow.classList.contains('blocked')) {
        const entry = (state.areaRows || [])[parseInt(arow.getAttribute('data-ri'), 10)];
        const got = entry && state.loot.takeFromAreaDrop
          ? state.loot.takeFromAreaDrop(entry.src, entry.i) : 0;
        if (got <= 0) RS.Audio.deny();
        render();
      }
    });
    window.addEventListener('keydown', function (e) {
      if (e.code !== 'Escape') return;
      if (isLoreOpen()) {
        e.preventDefault();
        closeLore();
      } else if (isLootOpen()) {
        e.preventDefault();
        closeLoot();
      }
    });
  }

  function handleAction(act) {
    if (!state.loot) return;
    const a = act.getAttribute('data-act');
    if (a === 'tidy') {
      if (RS.UI && RS.UI.tidyInventory) RS.UI.tidyInventory(state.loot.inv);
      RS.Audio.click();
      render();
      return;
    }
    if (a === 'unequip') {
      // Slot-based action: worn-gear buttons carry data-slot, never data-i,
      // so they must dispatch before the indexed-action guard below.
      const slot = act.getAttribute('data-slot') || '';
      const res = state.loot.inv.unequipToPack(slot);
      if (!res.ok) {
        RS.Audio.deny();
        RS.Render.spawnFloat(res.msg || 'CANNOT UNEQUIP', state.loot.player.x, state.loot.player.y - 34, '#ff8a8a', 12);
      } else {
        RS.Audio.equip();
        render();
      }
      return;
    }
    // Area take buttons carry data-ri (flat render index), not data-i, so they
    // must dispatch before the indexed-action guard below.
    const i = parseInt(act.getAttribute('data-i'), 10);
    if (a === 'take' && state.area) {
      // Area rows route through the flat render index captured at render time;
      // takeFromAreaDrop rechecks range/LOS/alive/world at take moment.
      const ri = act.getAttribute('data-ri');
      const srcKey = act.getAttribute('data-src');
      if (ri != null) {
        const entry = (state.areaRows || [])[parseInt(ri, 10)];
        const got = entry && state.loot.takeFromAreaDrop
          ? state.loot.takeFromAreaDrop(entry.src, entry.i) : 0;
        if (got <= 0) RS.Audio.deny();
      } else if (isFinite(i) && srcKey != null) {
        const src = areaSourceByKey(srcKey);
        const got = src && state.loot.takeFromAreaDrop ? state.loot.takeFromAreaDrop(src, i) : 0;
        if (got <= 0) RS.Audio.deny();
      }
      render();
      return;
    }
    if (!isFinite(i)) return;
    if (a === 'read-omen') {
      // The glance is re-validated at click time against the row captured at
      // render: same LootSystem, world, player and the same stack object at
      // the same index. Anything that moved, identified or dropped simply shows
      // nothing. No hidden identity is read here beyond the coarse band.
      const cap = omenOffers ? omenOffers[i] : null;
      const loot = state.loot;
      let band = null;
      if (matchesOmenOffer(cap, loot, i) && RS.Sockets && RS.Sockets.readOmenInRaid) {
        const res = RS.Sockets.readOmenInRaid(loot, i, cap.id);
        if (res) band = res.socketBand;
      }
      omenSel = band ? { offer: cap, band: band } : null;
      render();
      // Only a deliberate read may scroll the pack. A partially visible
      // button can be tapped even when its result is outside the list.
      const cue = omenSel && el.list.querySelector('.lr-omen-cue');
      if (cue) {
        const view = el.list.getBoundingClientRect();
        const result = cue.getBoundingClientRect();
        const actions = cue.closest('.loot-row').querySelector('.lr-actions').getBoundingClientRect();
        const bottom = Math.max(result.bottom + 3, actions.bottom);
        const top = Math.min(result.top - 3, actions.top);
        if (bottom > view.bottom) el.list.scrollTop += Math.ceil(bottom - view.bottom);
        else if (top < view.top) el.list.scrollTop -= Math.ceil(view.top - top);
      }
      return;
    }
    if (a === 'take') {
      takeOne(i);
      return;
    }
    if (a === 'use') {
      const where = act.getAttribute('data-where') || 'pack';
      // Capture stack identity and teleport kind before useItem: a successful
      // teleport consumes the stack, which can splice and resort the list.
      const list = where === 'loadout' ? state.loot.inv.consumables : state.loot.inv.items;
      const st = list[i];
      const def = st ? RS.ITEMS[st.id] : null;
      const wasTeleport = !!(def && def.cat === 'consumable' && def.teleport &&
        RS.WorldLife && RS.WorldLife.useTeleportTab);
      const res = state.loot.useItem(where, i);
      if (!res.ok) {
        RS.Audio.deny();
        RS.Render.spawnFloat(res.msg || 'CANNOT USE', state.loot.player.x, state.loot.player.y - 34, '#ff8a8a', 12);
        render();
      } else if (wasTeleport && RS.WorldLife.isTeleporting()) {
        // A teleport channel started. While this sheet is open the world is
        // paused (main.js), so the channel would freeze on the spent rune.
        // Dismiss via the normal close path (input reset, back to gameplay).
        closeLoot();
      } else {
        render();
      }
    } else if (a === 'alch') {
      if (RS.Alchemy && RS.Alchemy.castRaidAlch) {
        const res = RS.Alchemy.castRaidAlch(state.loot, i);
        if (!res.ok) {
          RS.Audio.deny();
          RS.Render.spawnFloat(res.msg || 'CANNOT ALCH', state.loot.player.x, state.loot.player.y - 34, '#ff8a8a', 12);
        }
      }
      render();
    } else if (a === 'reclaim') {
      // Bind the actual loot/raid/inv and the selected stack OBJECT before the
      // confirm round-trip. A deferred confirm only commits while that exact
      // stack still sits at index i with the same id and the raid/player are
      // live — a same-ID replacement moved into the slot is refused, never
      // sacrificed. One-shot, so even a double-invoked callback cannot spend.
      const expectId = act.getAttribute('data-id') || '';
      const loot = state.loot;
      const raid = loot && loot.raid;
      const inv = loot && loot.inv;
      const boundStack = isFinite(i) && inv && inv.items[i] ? inv.items[i] : null;
      let spent = false;
      const denyFloat = (msg) => {
        RS.Audio.deny();
        const pl = (loot && loot.player) || (state.loot && state.loot.player);
        if (pl && RS.Render && RS.Render.spawnFloat) {
          RS.Render.spawnFloat(String(msg).toUpperCase(), pl.x, pl.y - 34, '#ff8a8a', 12);
        }
        render();
      };
      const runReclaim = () => {
        if (spent) return; // one-shot even if invoked twice
        spent = true;
        if (!loot || !raid || !inv || state.loot !== loot || loot.raid !== raid ||
            loot.inv !== inv || !loot.player || !loot.player.alive ||
            raid.state !== 'active' || !boundStack || inv.items[i] !== boundStack ||
            boundStack.id !== expectId) {
          denyFloat('Pack changed — nothing reclaimed');
          return;
        }
        const res = loot.reclaimPackItem(i, expectId);
        if (!res.ok) {
          denyFloat(res.reason || 'CANNOT RECLAIM');
          return;
        }
        const mdef = RS.ITEMS && RS.ITEMS[res.matId];
        if (RS.Audio.craftDone) RS.Audio.craftDone(); else RS.Audio.equip();
        RS.Render.spawnFloat('RECLAIMED' + (mdef ? ' \u00b7 ' + mdef.name.toUpperCase() + ' \u00d7' + res.matCount : ''), state.loot.player.x, state.loot.player.y - 34, '#9fe6ff', 13);
        render();
      };
      const rChk = loot && loot.reclaimPackCheck ? loot.reclaimPackCheck(i, expectId) : null;
      if (RS.Front && RS.Front.confirm && rChk && rChk.ok && boundStack) {
        // Real confirmation naming the exact sacrifice and the FULL generated output.
        const gdef = RS.ITEMS && RS.ITEMS[expectId];
        RS.Front.confirm({
          kicker: 'VEILBOUND RECLAMATION',
          title: 'Reclaim ' + (gdef ? gdef.name : expectId) + '?',
          body: 'Sacrifices 1 \u00d7 ' + (gdef ? gdef.name : expectId) + ' and 1 Nature Rune from the pack. Returns ' + rChk.matDef.name + ' \u00d71 (worth ' + Items.fmtValue(rChk.matDef.value) + '). The ritual cannot be undone.',
          okLabel: 'Reclaim',
          cancelLabel: 'Keep it',
          danger: true,
        }, runReclaim);
      } else {
        // Fail closed: without a real confirmation dialog nothing is surrendered.
        denyFloat((rChk && rChk.reason) || 'Reclamation needs confirmation');
      }
    } else if (a === 'identify') {
      if (RS.Sockets && RS.Sockets.identifyInRaid) {
        const res = RS.Sockets.identifyInRaid(state.loot, i);
        if (!res.ok) {
          RS.Audio.deny();
          RS.Render.spawnFloat(res.msg || 'NEED IDENTIFY SCROLL', state.loot.player.x, state.loot.player.y - 34, '#ff8a8a', 12);
        }
      }
      render();
    } else if (a === 'drop') {
      state.loot.dropStack(i);
      render();
    } else if (a === 'equip') {
      const res = state.loot.inv.equipFromPack(i);
      if (!res.ok) {
        RS.Audio.deny();
        RS.Render.spawnFloat(res.msg || 'CANNOT EQUIP', state.loot.player.x, state.loot.player.y - 34, '#ff8a8a', 12);
      } else {
        RS.Audio.equip();
        RS.Render.spawnFloat('EQUIPPED', state.loot.player.x, state.loot.player.y - 34, '#ffd166', 12);
      }
      render();
    }
  }

  function takeOne(i) {
    if (!state.loot || !state.container) return;
    const got = state.loot.takeFromContainer(state.container, i);
    if (got <= 0) RS.Audio.deny();
    render();
  }

  function openLoot(lootSys, container) {
    state.loot = lootSys;
    state.container = container;
    state.tab = 'container';
    // Area looting: opening an opened corpse/ground pile aggregates every other
    // eligible nearby pile (same world, in range, line of sight). The list is
    // re-derived on every render and every take, so emptied, walked-away or
    // stale sources drop out on their own. Chests, nodes, portals, journals and
    // shrines are not 'drop' containers and keep the single-source flow.
    state.area = !!(container && container.type === 'drop' && lootSys &&
      typeof lootSys.nearbyAreaDrops === 'function');
    show();
    render();
  }

  function openBackpack(lootSys) {
    if (isLoreOpen()) closeLore();
    if (isLootOpen()) {
      // Toggle: pressing the pack button while it is already open closes it.
      if (!state.container) { closeLoot(); return; }
    }
    state.loot = lootSys;
    state.container = null;
    state.tab = 'pack';
    state.area = false;
    RS.Audio.uiOpen();
    show();
    render();
  }

  // Pilgrim Eirin's field echoes: short, spoiler-safe magical voice clues
  // appended to the lore text of known landmark journal notes. Display-only
  // (textContent append, no XP/save impact) and unknown or inherited note
  // ids never receive an echo.
  const FIELD_ECHOES = {
    poi_druid_stone_circle: 'Eirin whispers through the ring: "Old roots remember what the stones forgot. Tread gently, little scavenger, and the circle will remember you too."',
    poi_whispering_obelisk_grove: 'Eirin hums beneath the spire: "This stone sings a note older than speech. Stand beneath it and hold still — it hums back to those who listen."',
    poi_sunken_watchtower: 'Eirin calls up from the flooded stair: "Salt has claimed these steps, but the lookout\u2019s lamp still waits for a steady hand and a dry spark."',
    poi_frozen_cairn_altar: 'Eirin breathes frost into the cairn: "Cold keeps more than it takes. What is stacked in ice is only sleeping — wake it with care, not force."',
    poi_shipwreck_cove: 'Eirin murmurs from the hull: "The sea keeps every promise the tide breaks. Listen close beneath the waterline, and the wreck will tell its tale."'
  };

  function fieldEcho(noteId) {
    if (noteId == null) return '';
    const key = String(noteId);
    return Object.prototype.hasOwnProperty.call(FIELD_ECHOES, key) ? FIELD_ECHOES[key] : '';
  }

  // Open the lore journal sheet for a read note. `firstTime` controls the
  // kicker/XP line; `xpAwarded` is the actual Scavenging credited delta the
  // loot system measured (post multipliers/cap/rounding), already awarded.
  function openLore(info, firstTime, xpAwarded) {
    if (!el.loreModal || !info) return;
    state.lore = info;
    if (el.loreIco) el.loreIco.innerHTML = RS.Icons.svg('journal');
    if (el.loreKicker) el.loreKicker.textContent = firstTime ? 'NEW JOURNAL ENTRY' : 'JOURNAL · ALREADY READ';
    if (el.loreTitle) el.loreTitle.textContent = info.title || 'Tattered Journal';
    if (el.loreText) {
      const original = info.text || '';
      const echo = fieldEcho(info.id);
      el.loreText.textContent = echo ? original + '\n\n' + echo : original;
    }
    if (el.loreSource) el.loreSource.textContent = info.source ? 'Found at: ' + info.source : '';
    if (el.loreXp) {
      if (firstTime && xpAwarded > 0) {
        el.loreXp.textContent = '+' + xpAwarded + ' Scavenging XP awarded · saved to your journal log';
        el.loreXp.classList.add('fresh');
        el.loreXp.classList.remove('repeat');
      } else if (firstTime && (info.xp || 0) > 0) {
        // First read of an XP-bearing note that credited zero (e.g. the
        // skill is already capped): truthful new-entry line with no positive
        // claim, and never the clue-only classification.
        el.loreXp.textContent = 'New journal entry — no Scavenging XP credited';
        el.loreXp.classList.remove('fresh');
        el.loreXp.classList.add('repeat');
      } else if (firstTime) {
        // First read of a genuine clue-only note (xp 0): truthful new-entry
        // line, never the false repeat label.
        el.loreXp.textContent = 'New journal entry — clue note, no XP awarded';
        el.loreXp.classList.remove('fresh');
        el.loreXp.classList.add('repeat');
      } else {
        el.loreXp.textContent = 'Already read — no XP awarded';
        el.loreXp.classList.remove('fresh');
        el.loreXp.classList.add('repeat');
      }
    }
    el.loreModal.classList.remove('hidden');
    el.loreModal.setAttribute('aria-hidden', 'false');
    if (el.loreCard) el.loreCard.scrollTop = 0;
  }

  function closeLore() {
    if (!el.loreModal || el.loreModal.classList.contains('hidden')) return;
    el.loreModal.classList.add('hidden');
    el.loreModal.setAttribute('aria-hidden', 'true');
    state.lore = null;
    // Reset held input once the sheet closes, matching the loot window.
    if (!isLootOpen() && RS.LootUI.onClose) RS.LootUI.onClose();
  }

  function show() {
    el.modal.classList.remove('hidden');
    el.modal.setAttribute('aria-hidden', 'false');
    if (el.card) el.card.scrollTop = 0;
  }

  function closeLoot() {
    if (!isLootOpen()) return;
    el.modal.classList.add('hidden');
    el.modal.setAttribute('aria-hidden', 'true');
    state.loot = null;
    state.container = null;
    state.area = false;
    omenSel = null;
    omenOffers = null;
    RS.Audio.uiClose();
    if (RS.LootUI.onClose) RS.LootUI.onClose();
  }

  // Close any open loot or lore sheet (used when leaving the raid).
  function close() {
    closeLore();
    if (isLootOpen()) closeLoot();
  }

  function isLootOpen() {
    return !!(el.modal && !el.modal.classList.contains('hidden'));
  }

  function isLoreOpen() {
    return !!(el.loreModal && !el.loreModal.classList.contains('hidden'));
  }

  function isOpen() {
    return isLootOpen() || isLoreOpen();
  }

  function lockBadgeHtml(def) {
    const EQ = RS.Equipment;
    if (!EQ || !def || !EQ.slotOf(def) || EQ.meetsReq(def, RS.Skills.level)) return '';
    const txt = EQ.lockBadgeText ? EQ.lockBadgeText(def, RS.Skills.level) : 'LOCKED';
    const reason = EQ.lockReasonText ? EQ.lockReasonText(def, RS.Skills.level) : 'Skill requirement not met';
    return ' <span class="lr-lock" title="' + reason + '">' + RS.Icons.svg('lock') + '<span>' + txt + '</span></span>';
  }

  // --- Display-only loot ordering (container + area rows) ----------------
  // Precedence (all descending unless noted):
  //   1. Rarity — RS.RARITY_ORDER index (legendary → common). An unrecognized
  //      rarity ranks 0 (same as common), never above a known rarity.
  //   2. Applicable tier strength — RS.TIERS[def.tier].order when the item's
  //      tier exists in RS.TIERS (metal/robe/leather families each run
  //      order 1..5-7). An absent or unknown tier ranks 0, i.e. weaker than
  //      every real tier — never stronger. Equal order across different
  //      families ties and falls through to value.
  //   3. Per-unit value — def.value (stack value is still shown as before).
  //   4. Area view only: source/pile order ascending (position in the
  //      eligible nearby list), then original stack index ascending —
  //      stable, deterministic global ties across piles.
  //   5. Single-container view: original stack index ascending.
  // Only an index list is sorted: source arrays, pack and persistence are
  // never reordered, and every rendered button keeps the exact original
  // source/index/item identity. Unknown item ids keep the existing skip.
  function lootRarityRank(def) {
    const order = RS.RARITY_ORDER || [];
    const r = def ? order.indexOf(def.rarity) : -1;
    return r < 0 ? 0 : r;
  }
  function lootTierRank(def) {
    const t = (def && def.tier && RS.TIERS) ? RS.TIERS[def.tier] : null;
    return (t && typeof t.order === 'number') ? t.order : 0;
  }
  // sa/sb (optional): source/pile ordinals for the global area sort; compared
  // after value and before the original stack index. Single-container callers
  // omit them, leaving the original index tiebreak untouched.
  function lootRowCompare(a, b, ai, bi, sa, sb) {
    const da = RS.ITEMS[a.id], db = RS.ITEMS[b.id];
    const ra = lootRarityRank(da), rb = lootRarityRank(db);
    if (ra !== rb) return rb - ra;
    const ta = lootTierRank(da), tb = lootTierRank(db);
    if (ta !== tb) return tb - ta;
    const va = (da && da.value) || 0, vb = (db && db.value) || 0;
    if (va !== vb) return vb - va;
    if (sa != null && sa !== sb) return sa - sb;
    return ai - bi;
  }
  function lootSortedIndices(items) {
    const idx = [];
    for (let i = 0; i < items.length; i++) {
      if (RS.ITEMS[items[i].id]) idx.push(i);
    }
    idx.sort(function (x, y) { return lootRowCompare(items[x], items[y], x, y); });
    return idx;
  }

  // ---- Daily contract need marker on real loot rows ----
  // Returns the exact live missing count for the active raid's item contract
  // for the given item id, or 0 when no cue is warranted. Every gate fails
  // closed: no RS.Contracts, no active raid, non-item contract, wrong live
  // extraction region, already claimed today, or an already-satisfied pack
  // all render no marker. The missing count always derives from the REAL pack
  // (tracker.itemCount over the live inventory, with a direct countItem
  // fallback), never the possibly stale tracker.count. Purely informational:
  // it never reorders rows, changes take/source identity or touches rewards.
  function contractNeedFor(loot, itemId) {
    if (!loot || !itemId || !RS.Contracts) return 0;
    const raid = loot.raid;
    if (!raid || raid.state !== 'active') return 0;
    const contract = raid.contract || (loot.contractTracker && loot.contractTracker.contract) || null;
    if (!contract || contract.kind !== 'item' || !contract.item || contract.item !== itemId) return 0;
    const goal = contract.count || 0;
    if (goal <= 0) return 0;
    // Live region gate: the tracker's region can be stale, so compare against
    // the region the raid is actually in right now.
    if (contract.region) {
      const live = loot.world && loot.world.region;
      if (!live || live.id !== contract.region) return 0;
    }
    if (RS.Contracts.isCompletedToday && RS.Contracts.isCompletedToday(contract.id)) return 0;
    const inv = loot.inv;
    let have = 0;
    const tracker = loot.contractTracker;
    if (tracker && tracker.itemCount && tracker.contract === contract) {
      have = tracker.itemCount(inv);
    } else if (inv && RS.Contracts.countItem) {
      have = RS.Contracts.countItem(inv.items, itemId) + RS.Contracts.countItem(inv.consumables, itemId);
    }
    const need = goal - have;
    return need > 0 ? need : 0;
  }

  // Visible companion for the data-contract-needed row attribute; inline
  // styling keeps the cue readable without touching shared CSS.
  function contractNeedBadge(need) {
    return need > 0
      ? '<span class="lr-need" style="font:700 8px/1 var(--mono);letter-spacing:.06em;color:var(--warn);border:1px solid var(--warn);border-radius:3px;padding:2px 4px;margin-left:5px;white-space:nowrap;vertical-align:1px">NEED ' + need + '</span>'
      : '';
  }

  function rowHtml(def, count, opts) {
    opts = opts || {};
    const badge = opts.showLock ? lockBadgeHtml(def) : '';
    let html = '<div class="loot-row r-' + def.rarity + (badge ? ' req-lock' : '') + '">' +
      '<div class="lr-ico">' + Items.icon(def.id) + '</div>' +
      '<div class="lr-info">' +
        '<div class="lr-name">' + def.name + (RS.Sockets ? RS.Sockets.socketPipsHtml(def, true) : '') + badge + '</div>' +
        '<div class="lr-meta">' + opts.meta + '</div>' +
      '</div>';
    if (opts.buttons) html += '<div class="lr-actions">' + opts.buttons + '</div>';
    html += '</div>';
    return html;
  }

  // Vs-worn comparison for loot rows: exactly two signed primary deltas
  // from the real Equipment.compare against the LIVE worn set. Weapons only
  // compare against the same kind (damage + rate); body armor shows HP +
  // damage resistance. Identical, cross-kind, ammo, material/consumable and
  // empty-slot cases never render a marker, and nothing here implies a
  // universal upgrade — a downgrade simply shows negative deltas.
  function wornCompareHtml(def) {
    const EQ = RS.Equipment;
    if (!EQ || !def || !state.loot) return '';
    const slot = EQ.slotOf(def);
    if (slot !== 'weapon' && slot !== 'body') return '';
    const inv = state.loot.inv;
    if (!inv || !inv.gearIds) return '';
    const wornId = inv.gearIds[slot];
    if (!wornId || wornId === def.id) return '';
    const wornDef = RS.ITEMS[wornId];
    if (!wornDef) return '';
    if (slot === 'weapon' && (!def.kind || def.kind !== wornDef.kind)) return '';
    const levelFn = (RS.Skills && RS.Skills.level) ? RS.Skills.level : function () { return 1; };
    const cmp = EQ.compare(def, slot,
      EQ.gearDefsFromIds(inv.gearIds, inv.ammoCount), levelFn, { ammoCount: inv.ammoCount });
    if (!cmp || !cmp.rows) return '';
    const keys = slot === 'weapon' ? ['damage', 'fireRate'] : ['bonusHp', 'dr'];
    const parts = [];
    for (let k = 0; k < keys.length; k++) {
      const row = cmp.rows.find(function (r) { return r.key === keys[k]; });
      if (row && row.tone !== 'flat') parts.push(row.deltaStr + ' ' + row.label);
    }
    if (!parts.length) return '';
    return '<div class="lr-cmp" data-loot-compare="' + slot + '" style="font:700 8px/1.3 var(--mono);letter-spacing:.04em;color:var(--faint);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">vs worn · ' + parts.join(' · ') + '</div>';
  }

  function render() {
    if (!el.modal) return;
    const loot = state.loot;
    if (!loot) return;
    const inv = loot.inv;
    const con = state.container;
    // Field-omen offers are rebuilt fresh every render, so walking off the
    // fire, closing the sheet or any eligibility loss strips them at once.
    omenOffers = {};
    // A stack may move within the pack. Its exact veil and raid must still
    // match, even when another tab is showing or the row no longer renders.
    if (omenSel) {
      const cap = omenSel.offer;
      const i = inv.items.indexOf(cap.stack);
      if (!matchesOmenOffer(cap, loot, i) || !RS.Sockets || !RS.Sockets.canReadOmenInRaid ||
          !RS.Sockets.canReadOmenInRaid(loot, i, cap.id)) omenSel = null;
    }

    // Area mode re-derives its source list fresh on every render, so emptied,
    // walked-away or stale piles drop out of the sheet by themselves.
    const areaList = (state.area && con && state.tab === 'container' && loot.nearbyAreaDrops)
      ? loot.nearbyAreaDrops() : null;

    // Header
    if (con && state.tab !== 'pack') {
      if (areaList) {
        let stacks = 0;
        for (let s = 0; s < areaList.length; s++) stacks += areaList[s].items.length;
        el.kicker.textContent = areaList.length
          ? 'AREA LOOT · ' + areaList.length + (areaList.length === 1 ? ' PILE' : ' PILES')
          : 'AREA LOOT';
        el.headIco.innerHTML = RS.Icons.svg('pile');
        el.title.textContent = stacks > 0 ? 'TAKE WHAT YOU NEED' : 'ALL PILES EMPTY';
      } else {
        el.kicker.textContent = con.name.toUpperCase();
        el.headIco.innerHTML = RS.Icons.svg(con.icon);
        const n = con.items ? con.items.length : 0;
        el.title.textContent = n > 0 ? 'OPENED — ' + n + (n === 1 ? ' STACK' : ' STACKS') : 'EMPTY';
      }
    } else if (con) {
      el.kicker.textContent = con.name.toUpperCase() + ' · PACK';
      el.headIco.innerHTML = RS.Icons.svg('pack');
      el.title.textContent = 'YOUR PACK';
    } else {
      el.kicker.textContent = 'PACK';
      el.headIco.innerHTML = RS.Icons.svg('pack');
      el.title.textContent = 'YOUR PACK';
    }

    // Tabs
    el.tabs.classList.toggle('single', !con);
    el.tabContainer.classList.toggle('hidden', !con);
    el.tabPack.classList.toggle('active', state.tab === 'pack');
    el.tabContainer.classList.toggle('active', state.tab === 'container' && !!con);
    el.packCount.textContent = inv.slotsUsed() + '/' + inv.slots;

    // List
    let html = '';
    if (state.tab === 'container' && con) {
      const items = con.items || [];
      if (areaList) {
        // ---- area loot: every eligible nearby pile, grouped, nearest first.
        // Each source exposes its identity key exactly once (group header);
        // rows carry a flat render index so a tap always routes to the source
        // that was on screen when it was tapped.
        const areaRows = [];
        state.areaRows = areaRows;
        if (!areaList.length) {
          html += '<div class="loot-empty">' +
            '<div class="loot-empty-ico">' + RS.Icons.svg('pile') + '</div>' +
            '<div class="loot-empty-title">NOTHING ELIGIBLE NEARBY</div>' +
            '<div class="loot-empty-sub">Search a remains pile, then stand close to loot the ground.</div>' +
            '</div>';
        }
        // GLOBAL display order: one flat list across every eligible pile,
        // sorted rarity > tier > per-unit value, ties by source position in
        // the eligible list then original stack index. Contiguous per-pile
        // groups would defeat the global top-of-list requirement, so each
        // row instead carries a source badge. Rows keep exact {src, i}
        // identity via areaRows/data-ri, so takes route to the same stack
        // no matter where the row sorts. Source arrays are never touched.
        const flat = [];
        for (let s = 0; s < areaList.length; s++) {
          const srcItems = areaList[s].items || [];
          for (let i = 0; i < srcItems.length; i++) {
            if (RS.ITEMS[srcItems[i].id]) flat.push({ si: s, i: i });
          }
        }
        flat.sort(function (x, y) {
          return lootRowCompare(areaList[x.si].items[x.i], areaList[y.si].items[y.i],
            x.i, y.i, x.si, y.si);
        });
        for (let k = 0; k < flat.length; k++) {
          const si = flat[k].si, i = flat[k].i;
          const src = areaList[si];
          const st = (src.items || [])[i];
          const def = RS.ITEMS[st.id];
          const fit = inv.maxFit(st.id, st.count);
          const blocked = fit <= 0;
          const badge = lockBadgeHtml(def);
          const ri = areaRows.length;
          areaRows.push({ src: src, i: i });
          const srcLabel = (src.name || 'Remains Pile').toUpperCase();
          const need = contractNeedFor(loot, st.id);
          html += '<div class="loot-row r-' + def.rarity + (blocked ? ' blocked' : '') + (badge ? ' req-lock' : '') + '" data-ri="' + ri + '"' + (need > 0 ? ' data-contract-needed="' + need + '"' : '') + '>' +
            '<div class="lr-ico">' + Items.icon(def.id) + '</div>' +
            '<div class="lr-info">' +
              '<div class="lr-name">' + def.name + ' <span class="lr-count">×' + st.count + '</span>' + contractNeedBadge(need) +
                '<span class="lr-src" style="font:700 8px/1 var(--mono);letter-spacing:.06em;color:var(--faint);border:1px solid var(--line-strong);border-radius:3px;padding:2px 4px;margin-left:5px;white-space:nowrap;vertical-align:1px">' + srcLabel + '</span>' + badge + '</div>' +
              '<div class="lr-meta">' + Items.summary(def) + ' · ' + Items.fmtWeight(def.weight * st.count) + ' · ' + Items.fmtValue(def.value * st.count) +
                (blocked ? ' · <span class="lr-warn">NO SPACE</span>' : '') + '</div>' +
              wornCompareHtml(def) +
            '</div>' +
            '<button class="lr-btn" type="button" data-act="take" data-ri="' + ri + '"' + (blocked ? ' disabled' : '') + '>' +
              (blocked ? 'FULL' : (fit < st.count ? 'TAKE ' + fit : 'TAKE')) + '</button>' +
            '</div>';
        }
      } else if (!items.length) {
        html += '<div class="loot-empty">' +
          '<div class="loot-empty-ico">' + RS.Icons.svg(con.icon) + '</div>' +
          '<div class="loot-empty-title">EMPTY</div>' +
          '<div class="loot-empty-sub">Nothing left to take.</div>' +
          '</div>';
      } else {
        // Sorted display order only: data-take/data-i keep the original
        // con.items index, so take/re-render hit the exact same stack.
        const order = lootSortedIndices(items);
        for (let k = 0; k < order.length; k++) {
          const i = order[k];
          const st = items[i];
          const def = RS.ITEMS[st.id];
          if (!def) continue;
          const fit = inv.maxFit(st.id, st.count);
          const blocked = fit <= 0;
          const rc = RS.RARITY[def.rarity] || RS.RARITY.common;
          const btnLabel = blocked ? 'FULL' : (fit < st.count ? 'TAKE ' + fit : 'TAKE');
          const badge = lockBadgeHtml(def);
          const need = contractNeedFor(loot, st.id);
          html += '<div class="loot-row r-' + def.rarity + (blocked ? ' blocked' : '') + (badge ? ' req-lock' : '') + '" data-take="' + i + '"' + (need > 0 ? ' data-contract-needed="' + need + '"' : '') + '>' +
            '<div class="lr-ico">' + Items.icon(def.id) + '</div>' +
            '<div class="lr-info">' +
              '<div class="lr-name">' + def.name + ' <span class="lr-count">×' + st.count + '</span>' + contractNeedBadge(need) + badge + '</div>' +
              '<div class="lr-meta">' + Items.summary(def) + ' · ' + Items.fmtWeight(def.weight * st.count) + ' · ' + Items.fmtValue(def.value * st.count) +
              (blocked ? ' · <span class="lr-warn">NO SPACE</span>' : '') + '</div>' +
              wornCompareHtml(def) +
            '</div>' +
            '<button class="lr-btn" type="button" data-act="take" data-i="' + i + '"' + (blocked ? ' disabled' : '') + '>' + btnLabel + '</button>' +
            '</div>';
        }
      }
    } else {
      // Loadout supply (brought-in consumables)
      const hasLoadout = inv.consumables.length > 0;
      if (hasLoadout) {
        html += '<div class="loot-group-title">BROUGHT-IN POTIONS</div>';
        for (let i = 0; i < inv.consumables.length; i++) {
          const st = inv.consumables[i];
          const def = RS.ITEMS[st.id];
          if (!def) continue;
          const canUse = loot.canUse('loadout', i);
          html += rowHtml(def, st.count, {
            meta: '×' + st.count + ' · ' + Items.fmtWeight(def.weight * st.count) + ' · ' + Items.summary(def),
            buttons: '<button class="lr-btn" type="button" data-act="use" data-where="loadout" data-i="' + i + '"' + (canUse ? '' : ' disabled') + '>USE</button>',
          });
        }
      }
      // Worn gear (paper-doll summary with unequip buttons).
      const EQ = RS.Equipment;
      if (EQ) {
        html += '<div class="loot-group-title">WORN GEAR</div>';
        let wornHtml = '';
        for (let s = 0; s < EQ.SLOT_ORDER.length; s++) {
          const slot = EQ.SLOT_ORDER[s];
          const id = inv.gearIds[slot];
          if (!id) continue;
          const def = RS.ITEMS[id];
          if (!def) continue;
          const slotMeta = EQ.SLOTS[slot];
          const canTakeOff = slot !== 'weapon';
          const countTxt = slot === 'ammo' ? ' ×' + inv.ammoCount : '';
          wornHtml += rowHtml(def, slot === 'ammo' ? inv.ammoCount : 1, {
            meta: '<span class="lr-slot">' + slotMeta.label + '</span> · ' + Items.summary(def) + countTxt,
            buttons: '<button class="lr-btn ghost" type="button" data-act="unequip" data-slot="' + slot + '"' + (canTakeOff ? '' : ' disabled title="Weapon stays equipped during a raid"') + '>UNEQUIP</button>',
          });
        }
        if (!wornHtml) wornHtml = '<div class="loot-empty small"><div class="loot-empty-sub">No gear equipped.</div></div>';
        html += wornHtml;
      }
      html += '<div class="loot-group-title">PACK <span class="loot-group-right"><span>' + inv.slotsUsed() + '/' + inv.slots + ' SLOTS · ' + Items.fmtWeight(inv.weight()) + '</span>' + (inv.items.length > 1 ? '<button class="lr-tidy-btn" type="button" data-act="tidy">TIDY</button>' : '') + '</span></div>';
      if (!inv.items.length) {
        html += '<div class="loot-empty small">' +
          '<div class="loot-empty-title">PACK EMPTY</div>' +
          '<div class="loot-empty-sub">Search chests, coffers and shrines to fill it.</div>' +
          '</div>';
      } else {
        for (let i = 0; i < inv.items.length; i++) {
          const st = inv.items[i];
          const def = RS.ITEMS[st.id];
          if (!def) continue;
          let btns = '';
          if (def.unidentified && RS.Sockets) {
            const hasScroll = RS.Sockets.countRaidScrolls(inv) > 0;
            btns += '<button class="lr-btn gold" type="button" data-act="identify" data-i="' + i + '"' + (hasScroll ? '' : ' disabled title="Need Scroll of Identify"') + '>IDENTIFY</button>';
            // Field omen: only offered at a genuine current Wayfarer rest, and
            // the button carries the pack index only — never the hidden id.
            if (RS.Sockets.canReadOmenInRaid && RS.Sockets.canReadOmenInRaid(loot, i, st.id)) {
              omenOffers[i] = { stack: st, id: st.id, loot: loot, world: loot.world,
                seed: loot.world.seed, player: loot.player, raid: loot.raid };
              btns += '<button class="lr-btn ghost" type="button" data-act="read-omen" data-i="' + i + '" title="Glance the veil\u2019s socket omen beside the Wayfarer fire">READ OMEN</button>';
            }
          }
          if (def.cat === 'consumable' && (def.heal || def.restoreMana || def.restorePrayer || def.restoreStamina || def.teleport)) {
            const canUse = loot.canUse('pack', i);
            btns += '<button class="lr-btn" type="button" data-act="use" data-where="pack" data-i="' + i + '"' + (canUse ? '' : ' disabled') + '>USE</button>';
          }
          const gearSlot = EQ ? EQ.slotOf(def) : null;
          if (gearSlot) {
            const alreadyWorn = gearSlot !== 'ammo' && inv.gearIds && inv.gearIds[gearSlot] === st.id;
            if (alreadyWorn) {
              btns += '<button class="lr-btn locked" type="button" disabled title="Already equipped">EQUIPPED</button>';
            } else {
              const reqOk = EQ.meetsReq(def, RS.Skills.level);
              const badge = !reqOk && EQ.lockBadgeText ? EQ.lockBadgeText(def, RS.Skills.level) : '';
              const reason = !reqOk && EQ.lockReasonText ? EQ.lockReasonText(def, RS.Skills.level) : '';
              const title = reqOk ? '' : ' title="' + reason + '"';
              btns += '<button class="lr-btn ' + (reqOk ? 'gold' : 'locked') + '" type="button" data-act="equip" data-i="' + i + '"' + title + '>' + (reqOk ? 'EQUIP' : (badge || 'LOCKED')) + '</button>';
            }
          }
          const av = (RS.Alchemy && RS.Alchemy.alchValue) ? RS.Alchemy.alchValue(def) : 0;
          if (av > 0 && RS.Alchemy && RS.Alchemy.checkAlchRaid) {
            const aChk = RS.Alchemy.checkAlchRaid(loot, i);
            btns += '<button class="lr-btn ' + (aChk.ok ? 'alch' : 'locked') + '" type="button" data-act="alch" data-i="' + i + '"' + (aChk.ok ? (' title="High Alch for +' + av + ' gp (1 Nature Rune)"') : (' disabled title="' + aChk.reason + '"')) + '>ALCH</button>';
          }
          // Veilbound field reclamation: spare ordinary metal gear refines into
          // one craft material for 1 Nature Rune. Confirmed before any debit.
          if ((def.cat === 'weapon' || def.cat === 'armor') && !def.unidentified && loot.reclaimPackCheck) {
            const rChk = loot.reclaimPackCheck(i, st.id);
            const rTitle = rChk.ok
              ? (' title="Reclaim ' + rChk.matDef.name + ' \u00d71 (1 Nature Rune)"')
              : (' disabled title="' + rChk.reason + '"');
            btns += '<button class="lr-btn ' + (rChk.ok ? 'gold' : 'locked') + '" type="button" data-act="reclaim" data-i="' + i + '" data-id="' + st.id + '"' + rTitle + '>RECLAIM</button>';
          }
          btns += '<button class="lr-btn ghost" type="button" data-act="drop" data-i="' + i + '">DROP</button>';
          let meta = '×' + st.count + ' · ' + Items.fmtWeight(def.weight * st.count) + ' · ' + Items.fmtValue(def.value * st.count) + (av > 0 ? ' · Alch ' + Items.fmtValue(av) : '');
          // Use the hidden-stats summary line for the reading, keeping the
          // ordinary stack details and the action buttons in place.
          if (omenSel && omenSel.offer.stack === st) {
            meta = '<span class="lr-omen-cue" role="status" style="display:block;font-size:10px;line-height:11.7px;color:var(--rs-ui-accent,#ffd166)">SOCKET OMEN · ' + OMEN_CUE_TEXT[omenSel.band] + '</span>' + meta;
          } else {
            meta += ' · ' + Items.summary(def);
          }
          html += rowHtml(def, st.count, {
            meta: meta,
            buttons: btns,
            showLock: true,
          });
        }
      }
    }
    el.list.innerHTML = html;

    // Capacity footer
    const weight = inv.weight();
    const frac = Math.min(1, weight / inv.maxWeight);
    el.capSlots.textContent = inv.slotsUsed() + '/' + inv.slots + ' slots';
    el.capWeight.textContent = Items.fmtWeight(weight) + ' / ' + inv.maxWeight + ' kg';
    el.capFill.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
    el.capFill.classList.toggle('warn', frac >= 0.85);
    el.capFill.classList.toggle('full', frac >= 0.999 || inv.slotsUsed() >= inv.slots);
    el.capValue.textContent = Items.fmtValue(inv.carriedValue());

    // Take-all button
    let taList = null;
    if (con && state.tab === 'container' && !state.area && con.items && con.items.length) taList = [con];
    else if (con && state.tab === 'container' && state.area && areaList && areaList.length) taList = areaList;
    const showTakeAll = !!taList;
    el.takeAll.classList.toggle('hidden', !showTakeAll);
    if (showTakeAll) {
      let any = false;
      for (let t = 0; t < taList.length && !any; t++) {
        const its = taList[t].items || [];
        for (let i = 0; i < its.length; i++) {
          if (inv.maxFit(its[i].id, its[i].count) > 0) { any = true; break; }
        }
      }
      el.takeAll.disabled = !any;
      el.takeAll.classList.toggle('disabled', !any);
      el.takeAll.textContent = (state.area && taList.length > 1)
        ? ('TAKE ALL · ' + taList.length + ' PILES') : 'TAKE ALL';
    }
  }

  RS.LootUI = {
    init,
    openLoot,
    openBackpack,
    openLore,
    closeLore,
    close,
    isOpen,
    isLootOpen,
    isLoreOpen,
    render,
    // 31area-loot-visible-priority: the sheet's exact visible row comparator
    // (rarity > tier > per-unit catalog value, stable source/stack ties) so
    // ordinary area Take All can share the real display order instead of
    // distance/reverse-stack order. Display-only export; rows/takes unchanged.
    compareLootRows: lootRowCompare,
    onClose: null,
    el,
  };
})();

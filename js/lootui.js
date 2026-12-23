// Raidscape — raid loot window and backpack panel (DOM overlay).
(function () {
  const RS = window.RS = window.RS || {};
  const Items = RS.Items;

  const el = {};
  const state = { loot: null, container: null, tab: 'container', lore: null };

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
      const got = state.loot.takeAllFromContainer(state.container);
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
    const i = parseInt(act.getAttribute('data-i'), 10);
    if (!isFinite(i)) return;
    if (a === 'take') takeOne(i);
    else if (a === 'use') {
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
    RS.Audio.uiOpen();
    show();
    render();
  }

  // Open the lore journal sheet for a read note. `firstTime` controls the
  // kicker/XP line; the XP itself was already awarded by the loot system.
  function openLore(info, firstTime, xpAwarded) {
    if (!el.loreModal || !info) return;
    state.lore = info;
    if (el.loreIco) el.loreIco.innerHTML = RS.Icons.svg('journal');
    if (el.loreKicker) el.loreKicker.textContent = firstTime ? 'NEW JOURNAL ENTRY' : 'JOURNAL · ALREADY READ';
    if (el.loreTitle) el.loreTitle.textContent = info.title || 'Tattered Journal';
    if (el.loreText) el.loreText.textContent = info.text || '';
    if (el.loreSource) el.loreSource.textContent = info.source ? 'Found at: ' + info.source : '';
    if (el.loreXp) {
      if (firstTime && xpAwarded > 0) {
        el.loreXp.textContent = '+' + xpAwarded + ' Scavenging XP awarded · saved to your journal log';
        el.loreXp.classList.add('fresh');
        el.loreXp.classList.remove('repeat');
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

  function render() {
    if (!el.modal) return;
    const loot = state.loot;
    if (!loot) return;
    const inv = loot.inv;
    const con = state.container;

    // Header
    if (con && state.tab !== 'pack') {
      el.kicker.textContent = con.name.toUpperCase();
      el.headIco.innerHTML = RS.Icons.svg(con.icon);
      const n = con.items ? con.items.length : 0;
      el.title.textContent = n > 0 ? 'OPENED — ' + n + (n === 1 ? ' STACK' : ' STACKS') : 'EMPTY';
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
      if (!items.length) {
        html += '<div class="loot-empty">' +
          '<div class="loot-empty-ico">' + RS.Icons.svg(con.icon) + '</div>' +
          '<div class="loot-empty-title">EMPTY</div>' +
          '<div class="loot-empty-sub">Nothing left to take.</div>' +
          '</div>';
      } else {
        for (let i = 0; i < items.length; i++) {
          const st = items[i];
          const def = RS.ITEMS[st.id];
          if (!def) continue;
          const fit = inv.maxFit(st.id, st.count);
          const blocked = fit <= 0;
          const rc = RS.RARITY[def.rarity] || RS.RARITY.common;
          const btnLabel = blocked ? 'FULL' : (fit < st.count ? 'TAKE ' + fit : 'TAKE');
          const badge = lockBadgeHtml(def);
          html += '<div class="loot-row r-' + def.rarity + (blocked ? ' blocked' : '') + (badge ? ' req-lock' : '') + '" data-take="' + i + '">' +
            '<div class="lr-ico">' + Items.icon(def.id) + '</div>' +
            '<div class="lr-info">' +
              '<div class="lr-name">' + def.name + ' <span class="lr-count">×' + st.count + '</span>' + badge + '</div>' +
              '<div class="lr-meta">' + Items.summary(def) + ' · ' + Items.fmtWeight(def.weight * st.count) + ' · ' + Items.fmtValue(def.value * st.count) +
              (blocked ? ' · <span class="lr-warn">NO SPACE</span>' : '') + '</div>' +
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
          btns += '<button class="lr-btn ghost" type="button" data-act="drop" data-i="' + i + '">DROP</button>';
          html += rowHtml(def, st.count, {
            meta: '×' + st.count + ' · ' + Items.fmtWeight(def.weight * st.count) + ' · ' + Items.fmtValue(def.value * st.count) + (av > 0 ? ' · Alch ' + Items.fmtValue(av) : '') + ' · ' + Items.summary(def),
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
    const showTakeAll = !!(con && state.tab === 'container' && con.items && con.items.length);
    el.takeAll.classList.toggle('hidden', !showTakeAll);
    if (showTakeAll) {
      let any = false;
      for (let i = 0; i < con.items.length; i++) {
        if (inv.maxFit(con.items[i].id, con.items[i].count) > 0) { any = true; break; }
      }
      el.takeAll.disabled = !any;
      el.takeAll.classList.toggle('disabled', !any);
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
    onClose: null,
    el,
  };
})();

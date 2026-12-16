// Raidscape — raid loot window and backpack panel (DOM overlay).
(function () {
  const RS = window.RS = window.RS || {};
  const Items = RS.Items;

  const el = {};
  const state = { loot: null, container: null, tab: 'container' };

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
    if (!el.modal) return;

    el.closeBtn.addEventListener('click', close);
    el.done.addEventListener('click', close);
    el.modal.addEventListener('click', function (e) {
      if (e.target === el.modal) close();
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
      if (e.code === 'Escape' && isOpen()) {
        e.preventDefault();
        close();
      }
    });
  }

  function handleAction(act) {
    if (!state.loot) return;
    const a = act.getAttribute('data-act');
    const i = parseInt(act.getAttribute('data-i'), 10);
    if (!isFinite(i)) return;
    if (a === 'take') takeOne(i);
    else if (a === 'use') {
      const where = act.getAttribute('data-where') || 'pack';
      const res = state.loot.useItem(where, i);
      if (!res.ok) {
        RS.Audio.deny();
        RS.Render.spawnFloat(res.msg || 'CANNOT USE', state.loot.player.x, state.loot.player.y - 34, '#ff8a8a', 12);
      }
      render();
    } else if (a === 'drop') {
      state.loot.dropStack(i);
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
    if (isOpen()) {
      // Toggle: pressing the pack button while it is already open closes it.
      if (!state.container) { close(); return; }
    }
    state.loot = lootSys;
    state.container = null;
    state.tab = 'pack';
    RS.Audio.uiOpen();
    show();
    render();
  }

  function show() {
    el.modal.classList.remove('hidden');
    el.modal.setAttribute('aria-hidden', 'false');
    if (el.card) el.card.scrollTop = 0;
  }

  function close() {
    if (!isOpen()) return;
    el.modal.classList.add('hidden');
    el.modal.setAttribute('aria-hidden', 'true');
    state.loot = null;
    state.container = null;
    RS.Audio.uiClose();
    if (RS.LootUI.onClose) RS.LootUI.onClose();
  }

  function isOpen() {
    return !!(el.modal && !el.modal.classList.contains('hidden'));
  }

  function rowHtml(def, count, opts) {
    opts = opts || {};
    const rc = RS.RARITY[def.rarity] || RS.RARITY.common;
    let html = '<div class="loot-row r-' + def.rarity + '">' +
      '<div class="lr-ico">' + Items.icon(def.id) + '</div>' +
      '<div class="lr-info">' +
        '<div class="lr-name">' + def.name + '</div>' +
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
    if (con) {
      el.kicker.textContent = con.name.toUpperCase();
      el.headIco.innerHTML = RS.Icons.svg(con.icon);
      const n = con.items ? con.items.length : 0;
      el.title.textContent = n > 0 ? 'SEARCHED — ' + n + (n === 1 ? ' STACK' : ' STACKS') : 'EMPTY';
    } else {
      el.kicker.textContent = 'BACKPACK';
      el.headIco.innerHTML = RS.Icons.svg('pack');
      el.title.textContent = 'CARRIED SUPPLY';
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
          '<div class="loot-empty-title">CONTAINER EMPTY</div>' +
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
          html += '<div class="loot-row r-' + def.rarity + (blocked ? ' blocked' : '') + '" data-take="' + i + '">' +
            '<div class="lr-ico">' + Items.icon(def.id) + '</div>' +
            '<div class="lr-info">' +
              '<div class="lr-name">' + def.name + ' <span class="lr-count">×' + st.count + '</span></div>' +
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
        html += '<div class="loot-group-title">LOADOUT SUPPLY</div>';
        for (let i = 0; i < inv.consumables.length; i++) {
          const st = inv.consumables[i];
          const def = RS.ITEMS[st.id];
          if (!def) continue;
          const canUse = !!(def.heal && loot.player.alive && loot.player.hp < loot.player.maxHp);
          html += rowHtml(def, st.count, {
            meta: '×' + st.count + ' · ' + Items.fmtWeight(def.weight * st.count) + ' · ' + Items.summary(def),
            buttons: '<button class="lr-btn" type="button" data-act="use" data-where="loadout" data-i="' + i + '"' + (canUse ? '' : ' disabled') + '>USE</button>',
          });
        }
      }
      html += '<div class="loot-group-title">BACKPACK <span>' + inv.slotsUsed() + '/' + inv.slots + ' SLOTS · ' + Items.fmtWeight(inv.weight()) + '</span></div>';
      if (!inv.items.length) {
        html += '<div class="loot-empty small">' +
          '<div class="loot-empty-title">BACKPACK EMPTY</div>' +
          '<div class="loot-empty-sub">Search crates, lockers and wrecked machines to fill it.</div>' +
          '</div>';
      } else {
        const weaponAmmo = loot.player.weapon && loot.player.weapon.def ? loot.player.weapon.def.ammo : null;
        for (let i = 0; i < inv.items.length; i++) {
          const st = inv.items[i];
          const def = RS.ITEMS[st.id];
          if (!def) continue;
          let btns = '';
          if (def.cat === 'consumable' && def.heal) {
            const canUse = loot.player.alive && loot.player.hp < loot.player.maxHp;
            btns += '<button class="lr-btn" type="button" data-act="use" data-where="pack" data-i="' + i + '"' + (canUse ? '' : ' disabled') + '>USE</button>';
          } else if (def.cat === 'ammo') {
            const match = def.id === weaponAmmo;
            btns += '<button class="lr-btn" type="button" data-act="use" data-where="pack" data-i="' + i + '"' + (match && loot.player.alive ? '' : ' disabled') + '>' + (match ? 'LOAD' : 'NO FIT') + '</button>';
          }
          btns += '<button class="lr-btn ghost" type="button" data-act="drop" data-i="' + i + '">DISCARD</button>';
          html += rowHtml(def, st.count, {
            meta: '×' + st.count + ' · ' + Items.fmtWeight(def.weight * st.count) + ' · ' + Items.fmtValue(def.value * st.count) + ' · ' + Items.summary(def),
            buttons: btns,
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
    close,
    isOpen,
    render,
    onClose: null,
    el,
  };
})();

// Raidscape — Home Base screen: stash browser, loadout picker and deployment.
(function () {
  const RS = window.RS = window.RS || {};
  const Items = RS.Items;

  const el = {};
  const state = {
    tab: 'loadout',
    filter: 'all',
    picking: null,   // weapon | armor | med0 | med1 | null
    selected: null,  // item id shown in detail sheet
    crafted: null,   // { id, out, count, xp, seq } — flashes the just-crafted recipe
    craftSeq: 0,
  };
  let craftClearT = 0;
  let craftToastT = 0;

  const FILTERS = [
    { id: 'all', label: 'ALL' },
    { id: 'weapon', label: 'WEAPONS' },
    { id: 'armor', label: 'ARMOR' },
    { id: 'consumable', label: 'MEDS' },
    { id: 'ammo', label: 'AMMO' },
    { id: 'material', label: 'MATS' },
  ];
  const CAT_ORDER = { weapon: 0, armor: 1, consumable: 2, ammo: 3, material: 4 };

  function init() {
    el.base = document.getElementById('base');
    el.stashValue = document.getElementById('base-stash-value');
    el.raids = document.getElementById('base-raids');
    el.extractions = document.getElementById('base-extractions');
    el.titleBtn = document.getElementById('base-title-btn');
    el.tabs = document.getElementById('base-tabs');
    el.stashTabCount = document.getElementById('stash-tab-count');
    el.skillsTabCount = document.getElementById('skills-tab-count');
    el.skillsTotal = document.getElementById('skills-total');
    el.skillsList = document.getElementById('skills-list');
    el.dockRisk = document.getElementById('base-dock-risk');
    el.dockGear = document.getElementById('base-dock-gear');
    el.deployBtn = document.getElementById('base-deploy');
    el.deployLabel = document.getElementById('base-deploy-label');
    el.loadoutBody = document.getElementById('loadout-body');
    el.stashSummary = document.getElementById('stash-summary');
    el.filters = document.getElementById('stash-filters');
    el.pickBanner = document.getElementById('pick-banner');
    el.pickText = document.getElementById('pick-banner-text');
    el.pickCancel = document.getElementById('pick-cancel');
    el.stashScroll = document.getElementById('stash-scroll');
    el.stashGrid = document.getElementById('stash-grid');
    el.stashEmpty = document.getElementById('stash-empty');
    el.detail = document.getElementById('item-detail');
    el.detailClose = document.getElementById('detail-close');
    el.detailIco = document.getElementById('detail-ico');
    el.detailRarity = document.getElementById('detail-rarity');
    el.detailName = document.getElementById('detail-name');
    el.detailSub = document.getElementById('detail-sub');
    el.detailDesc = document.getElementById('detail-desc');
    el.detailStats = document.getElementById('detail-stats');
    el.detailMeta = document.getElementById('detail-meta');
    el.detailActions = document.getElementById('detail-actions');
    el.craftTabCount = document.getElementById('craft-tab-count');
    el.craftLvTag = document.getElementById('craft-lv-tag');
    el.craftHead = document.getElementById('craft-head');
    el.craftList = document.getElementById('craft-list');
    el.craftScroll = document.getElementById('craft-scroll');
    el.craftToast = document.getElementById('craft-toast');
    if (!el.base) return;

    // Filter chips
    let fh = '';
    for (let i = 0; i < FILTERS.length; i++) {
      fh += '<button class="filter-chip' + (FILTERS[i].id === 'all' ? ' active' : '') + '" type="button" data-filter="' + FILTERS[i].id + '">' + FILTERS[i].label + '</button>';
    }
    el.filters.innerHTML = fh;

    el.tabs.addEventListener('click', function (e) {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      setTab(b.getAttribute('data-tab'));
    });
    el.titleBtn.addEventListener('click', function () {
      if (RS.Home.onTitle) RS.Home.onTitle();
    });
    if (el.deployBtn) {
      el.deployBtn.addEventListener('click', function () {
        if (el.deployBtn.disabled) return;
        if (RS.Home.onDeploy) RS.Home.onDeploy();
      });
    }
    el.filters.addEventListener('click', function (e) {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      state.filter = b.getAttribute('data-filter');
      RS.Audio.click();
      renderFilters();
      renderStash();
    });
    el.pickCancel.addEventListener('click', function () {
      cancelPicking();
    });
    el.stashGrid.addEventListener('click', function (e) {
      const cell = e.target.closest('[data-item]');
      if (!cell) return;
      const id = cell.getAttribute('data-item');
      if (state.picking) {
        if (isCompatible(state.picking, id)) assignPick(id);
        else RS.Audio.deny();
        return;
      }
      openDetail(id);
    });
    el.loadoutBody.addEventListener('click', function (e) {
      const clear = e.target.closest('[data-clear]');
      if (clear) {
        e.stopPropagation();
        clearSlot(clear.getAttribute('data-clear'));
        return;
      }
      const ammoBtn = e.target.closest('[data-ammo]');
      if (ammoBtn) {
        adjustAmmo(parseInt(ammoBtn.getAttribute('data-ammo'), 10));
        return;
      }
      if (e.target.closest('#base-issue')) {
        claimIssue();
        return;
      }
      const slot = e.target.closest('[data-slot]');
      if (slot) togglePick(slot.getAttribute('data-slot'));
    });
    el.loadoutBody.addEventListener('keydown', function (e) {
      if (e.code !== 'Enter' && e.code !== 'Space') return;
      const slot = e.target.closest('[data-slot]');
      if (!slot) return;
      e.preventDefault();
      togglePick(slot.getAttribute('data-slot'));
    });
    if (el.craftList) {
      el.craftList.addEventListener('click', function (e) {
        const b = e.target.closest('[data-craft]');
        if (!b || b.disabled) return;
        doCraft(b.getAttribute('data-craft'));
      });
    }
    el.detailClose.addEventListener('click', closeDetail);
    el.detailActions.addEventListener('click', function (e) {
      const b = e.target.closest('[data-detail-act]');
      if (!b || b.disabled) return;
      detailAction(b.getAttribute('data-detail-act'), b.getAttribute('data-item'));
    });
    window.addEventListener('keydown', function (e) {
      if (e.code !== 'Escape' || !isOpen()) return;
      if (state.selected) { closeDetail(); return; }
      if (state.picking) cancelPicking();
    });
  }

  function isOpen() {
    return !!(el.base && !el.base.classList.contains('hidden'));
  }

  function setTab(tab) {
    if (tab !== 'loadout' && tab !== 'stash' && tab !== 'craft' && tab !== 'skills') return;
    state.tab = tab;
    RS.Audio.click();
    renderTabs();
  }

  function renderTabs() {
    el.base.setAttribute('data-tab', state.tab);
    const tabs = el.tabs.querySelectorAll('[data-tab]');
    for (let i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === state.tab);
    }
  }

  function renderFilters() {
    const chips = el.filters.querySelectorAll('[data-filter]');
    for (let i = 0; i < chips.length; i++) {
      chips[i].classList.toggle('active', chips[i].getAttribute('data-filter') === state.filter);
    }
  }

  // ---------------------------------------------------------------- loadout
  function lo() {
    return RS.Save.validateLoadout(false);
  }

  function togglePick(slot) {
    if (state.picking === slot) { cancelPicking(); return; }
    state.picking = slot;
    state.selected = null;
    hideDetail();
    RS.Audio.click();
    if (state.tab !== 'stash') { state.tab = 'stash'; renderTabs(); }
    renderAll();
  }

  function cancelPicking() {
    if (!state.picking) return;
    state.picking = null;
    RS.Audio.uiClose();
    renderAll();
  }

  function pickLabel(slot) {
    if (slot === 'weapon') return 'SELECT A WEAPON';
    if (slot === 'armor') return 'SELECT ARMOR';
    return 'SELECT A MEDICAL ITEM';
  }

  function isCompatible(slot, id) {
    const def = RS.ITEMS[id];
    if (!def) return false;
    if (slot === 'weapon') return def.cat === 'weapon';
    if (slot === 'armor') return def.cat === 'armor';
    return def.cat === 'consumable' && !!def.heal;
  }

  function assignPick(id) {
    const cur = lo();
    if (state.picking === 'weapon') cur.weapon = id;
    else if (state.picking === 'armor') cur.armor = id;
    else if (state.picking === 'med0') cur.meds[0] = id;
    else if (state.picking === 'med1') cur.meds[1] = id;
    RS.Save.setLoadout(cur);
    state.picking = null;
    state.selected = null;
    RS.Audio.equip();
    if (state.tab === 'stash') { state.tab = 'loadout'; renderTabs(); }
    renderAll();
  }

  function clearSlot(slot) {
    const cur = lo();
    if (slot === 'armor') cur.armor = null;
    else if (slot === 'med0') cur.meds[0] = null;
    else if (slot === 'med1') cur.meds[1] = null;
    else if (slot === 'weapon') cur.weapon = null;
    RS.Save.setLoadout(cur);
    RS.Audio.click();
    renderAll();
  }

  function adjustAmmo(delta) {
    const cur = lo();
    const wdef = cur.weapon ? RS.ITEMS[cur.weapon] : null;
    if (!wdef) return;
    const avail = RS.Save.stashCount(wdef.ammo);
    let next = cur.ammoPacks + delta;
    next = Math.max(0, Math.min(3, avail, next));
    if (next === cur.ammoPacks) return;
    cur.ammoPacks = next;
    RS.Save.setLoadout(cur);
    RS.Audio.click();
    renderAll();
  }

  function claimIssue() {
    if (!RS.Save.claimEmergencyIssue()) return;
    RS.Audio.equip();
    renderAll();
  }

  function loadoutHtml(cur) {
    const wdef = cur.weapon ? RS.ITEMS[cur.weapon] : null;
    const adef = cur.armor ? RS.ITEMS[cur.armor] : null;
    const risk = RS.Save.loadoutValue(cur);
    const hasWeapon = RS.Save.hasAnyWeapon();
    let h = '';

    // --- weapon slot
    h += '<div class="lo-slot lo-weapon ' + (wdef ? 'filled r-' + wdef.rarity : 'empty') + (state.picking === 'weapon' ? ' picking' : '') + '" data-slot="weapon" role="button" tabindex="0">' +
      '<div class="lo-slot-label">PRIMARY WEAPON</div>' +
      '<div class="lo-slot-main">' +
        '<div class="lo-slot-ico">' + (wdef ? Items.icon(wdef.id) : RS.Icons.svg('plus')) + '</div>' +
        '<div class="lo-slot-txt">' +
          '<div class="lo-slot-name">' + (wdef ? wdef.name : 'NO WEAPON SELECTED') + '</div>' +
          '<div class="lo-slot-sub">' + (wdef ? Items.summary(wdef) : 'Tap to choose from your stash') + '</div>' +
        '</div>' +
        (wdef ? '<div class="lo-slot-val">' + Items.fmtValue(wdef.value) + '</div>' : '') +
      '</div>' +
    '</div>';

    // --- armor slot
    h += '<div class="lo-slot lo-armor ' + (adef ? 'filled r-' + adef.rarity : 'empty') + (state.picking === 'armor' ? ' picking' : '') + '" data-slot="armor" role="button" tabindex="0">' +
      '<div class="lo-slot-label">ARMOR</div>' +
      '<div class="lo-slot-main">' +
        '<div class="lo-slot-ico">' + (adef ? Items.icon(adef.id) : RS.Icons.svg('plus')) + '</div>' +
        '<div class="lo-slot-txt">' +
          '<div class="lo-slot-name">' + (adef ? adef.name : 'NO ARMOR') + '</div>' +
          '<div class="lo-slot-sub">' + (adef ? Items.summary(adef) : 'Tap to equip armor') + '</div>' +
        '</div>' +
        (adef ? '<div class="lo-slot-val">' + Items.fmtValue(adef.value) + '</div>' : '') +
      '</div>' +
      (adef ? '<button class="lo-clear" type="button" data-clear="armor" aria-label="Unequip armor">' + RS.Icons.svg('close') + '</button>' : '') +
    '</div>';

    // --- med slots
    h += '<div class="lo-row-label">CONSUMABLES <span>2 slots · use in raid with HEAL</span></div><div class="lo-meds">';
    for (let i = 0; i < 2; i++) {
      const id = cur.meds[i];
      const def = id ? RS.ITEMS[id] : null;
      const slotKey = 'med' + i;
      h += '<div class="lo-slot lo-med ' + (def ? 'filled r-' + def.rarity : 'empty') + (state.picking === slotKey ? ' picking' : '') + '" data-slot="' + slotKey + '" role="button" tabindex="0">' +
        '<div class="lo-slot-label">MED SLOT ' + (i + 1) + '</div>' +
        '<div class="lo-med-main">' +
          '<div class="lo-slot-ico">' + (def ? Items.icon(def.id) : RS.Icons.svg('plus')) + '</div>' +
          '<div class="lo-slot-txt">' +
            '<div class="lo-slot-name">' + (def ? def.name : 'EMPTY') + '</div>' +
            '<div class="lo-slot-sub">' + (def ? 'Heals ' + def.heal : 'Tap to add') + '</div>' +
          '</div>' +
        '</div>' +
        (def ? '<button class="lo-clear" type="button" data-clear="' + slotKey + '" aria-label="Remove consumable">' + RS.Icons.svg('close') + '</button>' : '') +
      '</div>';
    }
    h += '</div>';

    // --- ammo packs
    const ammoDef = wdef ? RS.ITEMS[wdef.ammo] : null;
    const avail = ammoDef ? RS.Save.stashCount(ammoDef.id) : 0;
    const maxPacks = Math.min(3, avail);
    h += '<div class="lo-row-label">AMMO PACKS <span>' + (wdef ? '+' + wdef.ammoPerPack + ' reserve rounds each' : 'Equip a weapon first') + '</span></div>';
    h += '<div class="lo-ammo ' + (cur.ammoPacks > 0 ? 'has' : '') + '">' +
      '<div class="lo-ammo-ico ' + (ammoDef ? 'r-' + ammoDef.rarity : '') + '">' + (ammoDef ? Items.icon(ammoDef.id) : RS.Icons.svg('coin')) + '</div>' +
      '<div class="lo-ammo-info">' +
        '<div class="lo-ammo-name">' + (ammoDef ? ammoDef.name : 'No ammo type') + '</div>' +
        '<div class="lo-ammo-sub">' + (ammoDef
          ? (avail > 0
            ? cur.ammoPacks + '/' + maxPacks + ' packs · +' + (cur.ammoPacks * wdef.ammoPerPack) + ' rds · ' + avail + ' in stash'
            : 'None in stash — loot or extract')
          : '—') + '</div>' +
      '</div>' +
      '<div class="lo-stepper">' +
        '<button type="button" data-ammo="-1" aria-label="Fewer ammo packs"' + (cur.ammoPacks <= 0 ? ' disabled' : '') + '>' + RS.Icons.svg('minus') + '</button>' +
        '<span>' + cur.ammoPacks + '</span>' +
        '<button type="button" data-ammo="1" aria-label="More ammo packs"' + (cur.ammoPacks >= maxPacks ? ' disabled' : '') + '>' + RS.Icons.svg('plus') + '</button>' +
      '</div>' +
    '</div>';

    // --- risk (the persistent deploy dock holds the launch button)
    h += '<div class="lo-risk">' +
      '<div class="lo-risk-row"><span>GEAR AT RISK</span><strong>' + Items.fmtValue(risk) + '</strong></div>' +
      '<div class="lo-risk-sub">Die or run out the clock and it is all lost. Extract and everything you carry returns to the stash.</div>' +
    '</div>';

    if (!hasWeapon) {
      h += '<div class="lo-actions">' +
        '<button id="base-issue" class="btn btn-ghost btn-issue" type="button"><span>Claim emergency issue</span>' + RS.Icons.svg('plus') + '</button>' +
        '<div class="lo-issue-note">No weapons in stash — claim a free P-9 sidearm, rounds and a bandage.</div>' +
      '</div>';
    }
    return h;
  }

  // ------------------------------------------------------------------ stash
  function itemMatchesFilter(def, filter) {
    if (filter === 'all') return true;
    return def.cat === filter;
  }

  function sortedStash() {
    const list = RS.Save.data.stash.slice();
    list.sort(function (a, b) {
      const da = RS.ITEMS[a.id], db = RS.ITEMS[b.id];
      if (!da || !db) return 0;
      const ra = RS.RARITY_ORDER.indexOf(da.rarity), rb = RS.RARITY_ORDER.indexOf(db.rarity);
      if (ra !== rb) return rb - ra;
      const ca = CAT_ORDER[da.cat], cb = CAT_ORDER[db.cat];
      if (ca !== cb) return ca - cb;
      return da.name.localeCompare(db.name);
    });
    return list;
  }

  function renderStash() {
    const cur = lo();
    const equipped = {};
    if (cur.weapon) equipped[cur.weapon] = (equipped[cur.weapon] || 0) + 1;
    if (cur.armor) equipped[cur.armor] = (equipped[cur.armor] || 0) + 1;
    for (let i = 0; i < 2; i++) if (cur.meds[i]) equipped[cur.meds[i]] = (equipped[cur.meds[i]] || 0) + 1;

    const all = sortedStash();
    let shown = 0;
    let h = '';
    for (let i = 0; i < all.length; i++) {
      const st = all[i];
      const def = RS.ITEMS[st.id];
      if (!def || st.count <= 0) continue;
      if (!itemMatchesFilter(def, state.filter)) continue;
      shown++;
      let cls = 'stash-cell r-' + def.rarity;
      if (state.selected === def.id) cls += ' selected';
      if (equipped[def.id]) cls += ' equipped';
      if (state.picking) {
        cls += isCompatible(state.picking, def.id) ? ' compat' : ' dim';
      }
      const short = def.short || def.name;
      h += '<button class="' + cls + '" type="button" data-item="' + def.id + '" aria-label="' + def.name + '">' +
        '<span class="sc-ico">' + Items.icon(def.id) + '</span>' +
        '<span class="sc-name">' + short + '</span>' +
        '<span class="sc-count">×' + st.count + '</span>' +
        (equipped[def.id] ? '<span class="sc-eq">' + RS.Icons.svg('check') + '</span>' : '') +
      '</button>';
    }
    el.stashGrid.innerHTML = h;
    const none = shown === 0;
    el.stashEmpty.classList.toggle('hidden', !none);
    if (none) {
      el.stashEmpty.textContent = RS.Save.data.stash.length === 0
        ? 'STASH EMPTY — CLAIM AN EMERGENCY ISSUE TO GET BACK OUT THERE'
        : 'NO ITEMS MATCH THIS FILTER';
    }
  }

  // ------------------------------------------------------------ detail sheet
  function openDetail(id) {
    const def = RS.ITEMS[id];
    if (!def) return;
    const count = RS.Save.stashCount(id);
    if (count <= 0) return;
    state.selected = id;
    RS.Audio.click();

    const rc = RS.RARITY[def.rarity] || RS.RARITY.common;
    el.detail.className = 'detail-sheet r-' + def.rarity;
    el.detailIco.innerHTML = Items.icon(def.id);
    el.detailRarity.textContent = rc.name.toUpperCase() + ' · ' + Items.catLabel(def).toUpperCase();
    el.detailRarity.style.color = rc.color;
    el.detailName.textContent = def.name;
    el.detailSub.textContent = Items.summary(def);
    el.detailDesc.textContent = def.desc || '';

    let sh = '';
    const rows = Items.stats(def);
    for (let i = 0; i < rows.length; i++) {
      sh += '<div class="ds-stat"><span>' + rows[i][0] + '</span><strong>' + rows[i][1] + '</strong></div>';
    }
    el.detailStats.innerHTML = sh;

    el.detailMeta.innerHTML =
      '<span>In stash <strong>×' + count + '</strong></span>' +
      '<span>Value <strong>' + Items.fmtValue(def.value) + '</strong> each</span>' +
      '<span>Weight <strong>' + Items.fmtWeight(def.weight) + '</strong> each</span>';

    const cur = lo();
    const wdef = cur.weapon ? RS.ITEMS[cur.weapon] : null;
    let ah = '';
    if (def.cat === 'weapon') {
      const on = cur.weapon === def.id;
      ah += '<button class="btn btn-primary btn-sm" type="button" data-detail-act="' + (on ? 'unequip-weapon' : 'equip-weapon') + '" data-item="' + def.id + '">' + (on ? 'Unequip weapon' : 'Equip weapon') + '</button>';
    } else if (def.cat === 'armor') {
      const on = cur.armor === def.id;
      ah += '<button class="btn btn-primary btn-sm" type="button" data-detail-act="' + (on ? 'unequip-armor' : 'equip-armor') + '" data-item="' + def.id + '">' + (on ? 'Unequip armor' : 'Equip armor') + '</button>';
    } else if (def.cat === 'consumable' && def.heal) {
      const free = !cur.meds[0] || !cur.meds[1];
      const used = cur.meds[0] === def.id || cur.meds[1] === def.id;
      if (free) {
        ah += '<button class="btn btn-primary btn-sm" type="button" data-detail-act="add-med" data-item="' + def.id + '">Add to med slot</button>';
      } else if (used) {
        ah += '<button class="btn btn-ghost btn-sm" type="button" data-detail-act="remove-med" data-item="' + def.id + '">Remove from loadout</button>';
      } else {
        ah += '<button class="btn btn-ghost btn-sm" type="button" disabled>Med slots full</button>';
      }
    } else if (def.cat === 'ammo') {
      if (wdef && wdef.ammo === def.id) {
        const avail = RS.Save.stashCount(def.id);
        const canAdd = cur.ammoPacks < 3 && cur.ammoPacks < avail;
        ah += '<button class="btn btn-primary btn-sm" type="button" data-detail-act="add-ammo" data-item="' + def.id + '"' + (canAdd ? '' : ' disabled') + '>Add pack to loadout</button>';
      }
    }
    ah += '<button class="btn btn-ghost btn-sm" type="button" data-detail-act="close-detail" data-item="' + def.id + '">Close</button>';
    el.detailActions.innerHTML = ah;

    el.detail.classList.remove('hidden');
    renderStash();
  }

  function hideDetail() {
    el.detail.classList.add('hidden');
  }

  function closeDetail() {
    state.selected = null;
    hideDetail();
    RS.Audio.uiClose();
    renderStash();
  }

  function detailAction(act, id) {
    if (act === 'close-detail') { closeDetail(); return; }
    const cur = lo();
    if (act === 'equip-weapon') cur.weapon = id;
    else if (act === 'unequip-weapon') cur.weapon = null;
    else if (act === 'equip-armor') cur.armor = id;
    else if (act === 'unequip-armor') cur.armor = null;
    else if (act === 'add-med') {
      if (!cur.meds[0]) cur.meds[0] = id;
      else if (!cur.meds[1]) cur.meds[1] = id;
    } else if (act === 'remove-med') {
      if (cur.meds[1] === id) cur.meds[1] = null;
      else if (cur.meds[0] === id) cur.meds[0] = null;
    } else if (act === 'add-ammo') {
      if (cur.ammoPacks < 3) cur.ammoPacks += 1;
    } else return;
    RS.Save.setLoadout(cur);
    RS.Audio.equip();
    const keepSelected = id;
    renderAll();
    if (keepSelected && RS.Save.stashCount(keepSelected) > 0) openDetail(keepSelected);
    else closeDetail();
  }

  // ---------------------------------------------------------------- crafting
  function recipeCardHtml(r) {
    const C = RS.Crafting;
    const def = C.outDef(r);
    if (!def) return '';
    const c = C.check(r);
    const rc = RS.RARITY[def.rarity] || RS.RARITY.common;
    const isCrafted = !!(state.crafted && state.crafted.id === r.id);
    const skillLocked = c.reqs.some(function (q) { return !q.ok; });
    let cls = 'recipe-card r-' + def.rarity + (c.ok ? ' ready' : ' locked');
    if (!c.ok && skillLocked) cls += ' skill-locked';
    if (isCrafted) cls += ' crafted';

    const kicker = Items.catLabel(def).toUpperCase() + ' · ' + rc.name.toUpperCase() + (r.base ? ' · MK II UPGRADE' : '');
    let h = '<article class="' + cls + '" data-recipe="' + r.id + '">' +
      '<div class="rc-head">' +
        '<div class="rc-ico">' + Items.icon(def.id) + '</div>' +
        '<div class="rc-title">' +
          '<div class="rc-kicker">' + kicker + '</div>' +
          '<div class="rc-name">' + def.name + (r.count > 1 ? ' <span class="rc-qty">×' + r.count + '</span>' : '') + '</div>' +
          '<div class="rc-desc">' + (r.base && RS.ITEMS[r.base] ? 'Rebuilds your ' + RS.ITEMS[r.base].name + ' into a Mk II variant. ' : '') + (def.desc || '') + '</div>' +
        '</div>' +
        '<div class="rc-val">' + Items.fmtValue(def.value * r.count) + '</div>' +
      '</div>';

    // Output stats
    const chips = C.statChips(def);
    if (chips.length) {
      h += '<div class="rc-stats">';
      for (let i = 0; i < chips.length; i++) {
        h += '<span class="rc-stat"><em>' + chips[i][0] + '</em><strong>' + chips[i][1] + '</strong></span>';
      }
      h += '</div>';
    }

    // Required skill levels
    if (c.reqs.length) {
      h += '<div class="rc-reqs">';
      for (let i = 0; i < c.reqs.length; i++) {
        const q = c.reqs[i];
        h += '<span class="rc-req ' + (q.ok ? 'ok' : 'locked') + '">' +
          RS.Icons.svg(q.ok ? 'check' : 'lock') +
          q.name.toUpperCase() + ' LV ' + q.need + '</span>';
      }
      h += '</div>';
    }

    // Ingredients with have / need counts
    h += '<div class="rc-ings">';
    for (let i = 0; i < c.ings.length; i++) {
      const ing = c.ings[i];
      const rar = ing.def ? ing.def.rarity : 'common';
      h += '<span class="ing r-' + rar + ' ' + (ing.ok ? 'ok' : 'lack') + '" title="' + ing.name + ' — have ' + ing.have + ', need ' + ing.need + '" aria-label="' + ing.name + ': have ' + ing.have + ', need ' + ing.need + '">' +
        '<span class="ing-ico">' + Items.icon(ing.id) + '</span>' +
        '<b>' + ing.name + '</b>' +
        '<span class="ing-count"><b>' + ing.have + '</b><i>/' + ing.need + '</i></span>' +
      '</span>';
    }
    h += '</div>';

    // Craft button + disabled reason
    h += '<div class="rc-foot">' +
      '<span class="rc-xp">+' + r.xp + ' <span>CRAFTING XP</span></span>' +
      '<button class="rc-btn" type="button" data-craft="' + r.id + '"' + (c.ok ? '' : ' disabled aria-disabled="true" data-reason="' + c.reason + '"') + '>CRAFT</button>' +
    '</div>';
    if (!c.ok) {
      h += '<div class="rc-reason">' + RS.Icons.svg('lock') + '<span>' + c.reason + '</span></div>';
    }
    if (isCrafted) {
      h += '<div class="rc-done">' + RS.Icons.svg('check') + '<span>Crafted ' + def.name + ' ×' + r.count + '</span></div>';
    }
    h += '</article>';
    return h;
  }

  function renderCraftHead() {
    if (!el.craftHead || !RS.Skills || !RS.Crafting) return;
    const info = RS.Skills.info('runecrafting');
    const craftable = RS.Crafting.countCraftable();
    const curText = info.maxed
      ? RS.Skills.fmtXp(info.xp) + ' XP · MAX'
      : RS.Skills.fmtXp(info.xp) + ' / ' + RS.Skills.fmtXp(info.xpForNext) + ' XP';
    const nextHtml = info.maxed
      ? '<div class="ch-next maxed">' + RS.Icons.svg('check') + '<span><strong>Mastered</strong> — every recipe unlocked.</span></div>'
      : '<div class="ch-next">' + RS.Icons.svg('lock') + '<span><strong>Next at Lv ' + info.nextUnlock.level + ' · ' + info.nextUnlock.name + '</strong> — ' + info.nextUnlock.text + '</span></div>';
    el.craftHead.innerHTML =
      '<div class="ch-row">' +
        '<div class="ch-ico">' + RS.Icons.svg(info.icon) + '</div>' +
        '<div class="ch-main">' +
          '<div class="ch-title"><span>CRAFTING</span><strong>LV ' + info.level + '</strong><em>' + craftable + ' craftable now</em></div>' +
          '<div class="ch-bar"><div class="ch-fill" style="transform:scaleX(' + info.pct.toFixed(4) + ')"></div></div>' +
          '<div class="ch-xp"><span>' + curText + '</span><span>' + (info.maxed ? 'MAXED' : 'NEXT LV ' + (info.level + 1)) + '</span></div>' +
        '</div>' +
      '</div>' + nextHtml;
    if (el.craftLvTag) el.craftLvTag.innerHTML = 'LV <strong>' + info.level + '</strong>';
    if (el.craftTabCount) el.craftTabCount.textContent = '(' + craftable + ')';
  }

  function renderCraft() {
    if (!el.craftList || !RS.Crafting) return;
    const prevScroll = el.craftScroll ? el.craftScroll.scrollTop : 0;
    renderCraftHead();
    const groups = RS.Crafting.grouped();
    let h = '';
    for (let g = 0; g < groups.length; g++) {
      const grp = groups[g];
      let can = 0;
      let cards = '';
      for (let i = 0; i < grp.recipes.length; i++) {
        if (RS.Crafting.canCraft(grp.recipes[i])) can++;
        cards += recipeCardHtml(grp.recipes[i]);
      }
      h += '<section class="recipe-group" data-cat="' + grp.id + '" aria-label="' + grp.name + '">' +
        '<div class="rg-head"><span class="rg-name">' + grp.name + '</span><span class="rg-sub">' + grp.sub + '</span><span class="rg-count">' + can + '/' + grp.recipes.length + '</span></div>' +
        '<div class="recipe-cards">' + cards + '</div>' +
      '</section>';
    }
    el.craftList.innerHTML = h;
    if (el.craftScroll) el.craftScroll.scrollTop = prevScroll;
  }

  function showCraftToast(res) {
    if (!el.craftToast) return;
    clearTimeout(craftToastT);
    el.craftToast.innerHTML =
      '<span class="ct-ico r-' + res.item.rarity + '">' + Items.icon(res.out) + '</span>' +
      '<div class="ct-txt"><strong>Crafted ' + res.item.name + (res.count > 1 ? ' ×' + res.count : '') + '</strong>' +
      '<span>+' + res.xp + ' Crafting XP · Added to stash</span></div>';
    el.craftToast.classList.remove('hidden', 'out');
    // Restart the entrance animation.
    void el.craftToast.offsetWidth;
    craftToastT = setTimeout(function () {
      el.craftToast.classList.add('out');
      craftToastT = setTimeout(function () {
        el.craftToast.classList.add('hidden');
        el.craftToast.classList.remove('out');
      }, 320);
    }, 1700);
  }

  function doCraft(id) {
    if (!RS.Crafting) return;
    const res = RS.Crafting.craft(id);
    if (!res.ok) { RS.Audio.deny(); return; }
    state.craftSeq += 1;
    const seq = state.craftSeq;
    state.crafted = { id: id, out: res.out, count: res.count, xp: res.xp, seq: seq };
    RS.Audio.craftStart();
    setTimeout(function () {
      if (RS.Audio && RS.Audio.craftDone) RS.Audio.craftDone();
    }, 300);
    // Consuming a base weapon (upgrade recipes) can invalidate the loadout.
    RS.Save.validateLoadout(true);
    RS.Save.save();
    renderAll();
    showCraftToast(res);
    clearTimeout(craftClearT);
    craftClearT = setTimeout(function () {
      if (state.crafted && state.crafted.seq === seq) {
        state.crafted = null;
        if (isOpen()) renderCraft();
      }
    }, 1000);
  }

  // ------------------------------------------------------------------ views
  function renderTop() {
    const d = RS.Save.data;
    el.stashValue.textContent = Items.fmtValue(RS.Save.stashValue());
    el.raids.textContent = String(d.stats.raids);
    el.extractions.textContent = String(d.stats.extractions);
    el.stashTabCount.textContent = '(' + d.stash.length + ')';
    el.stashSummary.textContent = d.stash.length + (d.stash.length === 1 ? ' stack' : ' stacks') + ' · ' + Items.fmtValue(RS.Save.stashValue());
  }

  function renderLoadout() {
    const cur = lo();
    el.loadoutBody.innerHTML = loadoutHtml(cur);
    renderDock(cur);
  }

  function renderDock(cur) {
    const wdef = cur.weapon ? RS.ITEMS[cur.weapon] : null;
    const ready = !!wdef;
    if (el.dockRisk) el.dockRisk.textContent = Items.fmtValue(RS.Save.loadoutValue(cur));
    if (el.dockGear) {
      el.dockGear.textContent = ready ? wdef.name : (RS.Save.hasAnyWeapon() ? 'No weapon selected' : 'No weapon in stash');
      el.dockGear.classList.toggle('none', !ready);
    }
    if (el.deployBtn) {
      el.deployBtn.disabled = !ready;
      el.deployBtn.classList.toggle('disabled', !ready);
      el.deployBtn.setAttribute('aria-label', ready ? 'Deploy to Sector 07' : 'Select a weapon to deploy');
    }
    if (el.deployLabel) el.deployLabel.textContent = ready ? 'Deploy' : 'Select weapon';
  }

  function renderBanner() {
    if (state.picking) {
      el.pickBanner.classList.remove('hidden');
      el.pickText.textContent = pickLabel(state.picking);
    } else {
      el.pickBanner.classList.add('hidden');
    }
  }

  function renderSkills() {
    if (!el.skillsList || !RS.Skills) return;
    const list = RS.Skills.list();
    let h = '';
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const curText = s.maxed
        ? RS.Skills.fmtXp(s.xp) + ' XP · MAX'
        : RS.Skills.fmtXp(s.xp) + ' / ' + RS.Skills.fmtXp(s.xpForNext) + ' XP';
      const nextHtml = s.maxed
        ? '<div class="skill-unlock maxed"><span class="sk-ul-ico">' + RS.Icons.svg('check') + '</span><span><strong>Mastered</strong> — every unlock earned.</span></div>'
        : '<div class="skill-unlock"><span class="sk-ul-ico">' + RS.Icons.svg('lock') + '</span><span><strong>Next at Lv ' + s.nextUnlock.level + ' · ' + s.nextUnlock.name + '</strong> — ' + s.nextUnlock.text + '</span></div>';
      h += '<div class="skill-card' + (s.maxed ? ' maxed' : '') + '" style="--sc:' + s.color + '">' +
        '<div class="skill-ico">' + RS.Icons.svg(s.icon) + '</div>' +
        '<div class="skill-main">' +
          '<div class="skill-head">' +
            '<span class="skill-name">' + s.name + '</span>' +
            '<span class="skill-lvl"><em>LV</em> ' + s.level + '</span>' +
          '</div>' +
          '<div class="skill-bar"><div class="skill-fill" style="transform:scaleX(' + s.pct.toFixed(4) + ')"></div></div>' +
          '<div class="skill-xp"><span>' + curText + '</span><span>' + (s.maxed ? 'MAXED' : 'NEXT LV ' + (s.level + 1)) + '</span></div>' +
          nextHtml +
        '</div>' +
      '</div>';
    }
    el.skillsList.innerHTML = h;
    const total = RS.Skills.totalLevel();
    if (el.skillsTotal) el.skillsTotal.textContent = String(total);
    if (el.skillsTabCount) el.skillsTabCount.textContent = 'LV ' + total;
  }

  function renderAll() {
    renderTop();
    renderFilters();
    renderBanner();
    renderLoadout();
    renderStash();
    renderSkills();
    renderCraft();
    renderTabs();
    if (state.selected) {
      if (RS.Save.stashCount(state.selected) > 0) openDetail(state.selected);
      else { state.selected = null; hideDetail(); }
    }
  }

  function show() {
    state.picking = null;
    state.selected = null;
    state.filter = 'all';
    state.tab = 'loadout';
    state.crafted = null;
    clearTimeout(craftClearT);
    clearTimeout(craftToastT);
    if (el.craftToast) { el.craftToast.classList.add('hidden'); el.craftToast.classList.remove('out'); }
    hideDetail();
    el.base.setAttribute('data-tab', state.tab);
    RS.Save.validateLoadout(true);
    renderAll();
  }

  function hide() {
    hideDetail();
    state.picking = null;
    state.selected = null;
    state.crafted = null;
    clearTimeout(craftClearT);
    clearTimeout(craftToastT);
    if (el.craftToast) { el.craftToast.classList.add('hidden'); el.craftToast.classList.remove('out'); }
  }

  RS.Home = {
    init,
    show,
    hide,
    refresh: renderAll,
    isOpen,
    onDeploy: null,
    onTitle: null,
    state,
  };
})();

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
    { id: 'material', label: 'MATS' },
    { id: 'tool', label: 'TOOLS' },
  ];
  const CAT_ORDER = { weapon: 0, armor: 1, consumable: 2, material: 3, tool: 4 };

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
    el.dockContract = document.getElementById('base-dock-contract');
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
    el.detailCompare = document.getElementById('detail-compare');
    el.compare = document.getElementById('gear-compare');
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
        const info = compatInfo(state.picking, id);
        if (info.compat) assignPick(id);
        else {
          RS.Audio.deny();
          const def = RS.ITEMS[id];
          if (info.locked && def && RS.Equipment && RS.Equipment.lockReasonText) {
            showCampToast(def.name + ': ' + RS.Equipment.lockReasonText(def, RS.Skills.level), 'warn');
          } else if (def) {
            const slotMeta = RS.Equipment && RS.Equipment.SLOTS[state.picking];
            const slotName = slotMeta ? slotMeta.label : 'potion';
            showCampToast(def.name + ' cannot go in the ' + slotName + ' slot', 'info');
          }
        }
        return;
      }
      hideCompare();
      openDetail(id);
    });
    // Hover/focus comparison tooltip (desktop pointers only).
    function canHover() {
      return !(window.matchMedia && window.matchMedia('(hover: none)').matches);
    }
    el.stashGrid.addEventListener('mouseover', function (e) {
      if (!canHover()) return;
      const cell = e.target.closest('[data-item]');
      if (!cell) { hideCompare(); return; }
      showCompare(cell);
    });
    el.stashGrid.addEventListener('mouseleave', hideCompare);
    el.stashGrid.addEventListener('focusin', function (e) {
      if (!canHover()) return;
      const cell = e.target.closest('[data-item]');
      if (cell) showCompare(cell);
    });
    el.stashGrid.addEventListener('focusout', hideCompare);
    if (el.stashScroll) el.stashScroll.addEventListener('scroll', hideCompare);
    window.addEventListener('resize', hideCompare);
    el.loadoutBody.addEventListener('click', function (e) {
      const clear = e.target.closest('[data-clear]');
      if (clear) {
        e.stopPropagation();
        clearSlot(clear.getAttribute('data-clear'));
        return;
      }
      const stanceBtn = e.target.closest('[data-stance]');
      if (stanceBtn) {
        const next = stanceBtn.getAttribute('data-stance');
        if (RS.Save && RS.Save.setCombatStance) RS.Save.setCombatStance(next);
        RS.Audio.click();
        renderLoadout();
        const label = next === 'defence' ? 'Defence XP focus' : (next === 'attack' ? 'Attack / Style XP focus' : 'Balanced XP');
        showCampToast('Combat stance: ' + label, 'info');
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
      const clear = e.target.closest('[data-clear]');
      if (clear) {
        e.preventDefault();
        clearSlot(clear.getAttribute('data-clear'));
        return;
      }
      const slot = e.target.closest('[data-slot]');
      if (!slot || slot !== e.target) return;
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
      detailAction(b.getAttribute('data-detail-act'), b.getAttribute('data-item'), b.getAttribute('data-slot'));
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

  function slotOrder() {
    const EQ = RS.Equipment;
    return EQ ? EQ.SLOT_ORDER : ['head', 'cape', 'neck', 'weapon', 'shield', 'body', 'legs', 'gloves', 'boots', 'ring', 'ammo'];
  }

  function gearDefsOf(cur) {
    const EQ = RS.Equipment;
    return EQ ? EQ.gearDefsFromIds(cur.gear, cur.ammoCount) : {};
  }

  function gearAggOf(cur) {
    const EQ = RS.Equipment;
    return EQ ? EQ.aggregate(cur.gear, { ammoCount: cur.ammoCount }) : null;
  }

  function togglePick(slot) {
    if (state.picking === slot) { cancelPicking(); return; }
    state.picking = slot;
    state.selected = null;
    hideDetail();
    hideCompare();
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
    if (slot === 'med0' || slot === 'med1') return 'SELECT A POTION OR SALVE';
    const EQ = RS.Equipment;
    const meta = EQ && EQ.SLOTS[slot] ? EQ.SLOTS[slot] : null;
    if (!meta) return 'SELECT AN ITEM';
    return 'SELECT ' + meta.label.toUpperCase() + ' — ' + meta.hint.toUpperCase();
  }

  let campToastEl = null;
  let campToastTimer = null;
  function showCampToast(msg, tone) {
    if (!msg) return;
    if (!campToastEl) {
      campToastEl = document.createElement('div');
      campToastEl.id = 'home-toast';
      campToastEl.className = 'home-toast hidden';
      campToastEl.setAttribute('role', 'status');
      campToastEl.setAttribute('aria-live', 'polite');
      const host = el.screen || document.body;
      host.appendChild(campToastEl);
    }
    campToastEl.textContent = msg;
    campToastEl.className = 'home-toast ' + (tone === 'warn' ? 'warn' : 'info');
    if (campToastTimer) clearTimeout(campToastTimer);
    campToastTimer = setTimeout(function () {
      if (campToastEl) campToastEl.classList.add('hidden');
    }, 2800);
  }

  function combatStanceHtml() {
    const cur = (RS.Save && RS.Save.getCombatStance) ? RS.Save.getCombatStance() : 'balanced';
    const desc = cur === 'defence'
      ? 'Focuses XP into Defence to unlock plate & shields faster'
      : (cur === 'attack'
        ? 'Focuses XP into Attack / Magic / Ranged for weapons'
        : 'Splits combat XP across weapon style and Defence');
    const opts = [
      { id: 'balanced', label: 'Balanced' },
      { id: 'attack', label: 'Attack' },
      { id: 'defence', label: 'Defence' },
    ];
    let h = '<div class="lo-stance">' +
      '<div class="lo-row-label">COMBAT XP STANCE <span>' + desc + '</span></div>' +
      '<div class="stance-pills" role="group" aria-label="Combat XP stance">';
    for (let i = 0; i < opts.length; i++) {
      const o = opts[i];
      const on = cur === o.id;
      h += '<button class="stance-btn' + (on ? ' active' : '') + '" type="button" data-stance="' + o.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + o.label + '</button>';
    }
    h += '</div></div>';
    return h;
  }

  function compatInfo(slot, id) {
    const EQ = RS.Equipment;
    const def = RS.ITEMS[id];
    if (!def) return { compat: false, locked: false };
    if (slot === 'med0' || slot === 'med1') {
      return { compat: def.cat === 'consumable' && !!def.heal, locked: false };
    }
    if (!EQ) return { compat: false, locked: false };
    const s = EQ.slotOf(def);
    if (s !== slot) return { compat: false, locked: false };
    if (!EQ.meetsReq(def, RS.Skills.level)) return { compat: false, locked: true };
    return { compat: true, locked: false };
  }

  function isCompatible(slot, id) {
    return compatInfo(slot, id).compat;
  }

  function assignPick(id) {
    const cur = lo();
    const EQ = RS.Equipment;
    const def = RS.ITEMS[id];
    if (state.picking === 'med0' || state.picking === 'med1') {
      cur.meds[state.picking === 'med0' ? 0 : 1] = id;
    } else if (EQ && def) {
      cur.gear[state.picking] = id;
      if (state.picking === 'ammo') {
        cur.ammoCount = Math.min(RS.Save.stashCount(id), def.maxStack || 99);
      }
    }
    RS.Save.setLoadout(cur);
    state.picking = null;
    state.selected = null;
    RS.Audio.equip();
    if (state.tab === 'stash') { state.tab = 'loadout'; renderTabs(); }
    renderAll();
  }

  function clearSlot(slot) {
    const cur = lo();
    if (slot === 'med0') cur.meds[0] = null;
    else if (slot === 'med1') cur.meds[1] = null;
    else if (cur.gear && slot in cur.gear) {
      cur.gear[slot] = null;
      if (slot === 'ammo') cur.ammoCount = 0;
    } else if (slot === 'weapon') cur.gear.weapon = null;
    RS.Save.setLoadout(cur);
    RS.Audio.click();
    renderAll();
  }

  function claimIssue() {
    if (!RS.Save.claimEmergencyIssue()) return;
    RS.Audio.equip();
    renderAll();
  }

  function slotHtml(slot, id, cur) {
    const EQ = RS.Equipment;
    const meta = EQ && EQ.SLOTS[slot] ? EQ.SLOTS[slot] : { label: slot, short: slot.toUpperCase(), hint: '', icon: 'plus' };
    const def = id ? RS.ITEMS[id] : null;
    const picking = state.picking === slot;
    const count = slot === 'ammo' ? Math.max(1, cur.ammoCount || 1) : 1;
    const sub = def ? (slot === 'ammo' ? '×' + count + ' · ' + Items.summary(def) : Items.summary(def)) : meta.hint;
    const clearable = def && slot !== 'weapon';
    const cls = 'lo-slot eq-slot eq-' + slot + ' ' + (def ? 'filled r-' + def.rarity : 'empty') + (picking ? ' picking' : '');
    let h = '<div class="' + cls + '" data-slot="' + slot + '" role="button" tabindex="0" aria-label="' + meta.label + (def ? ': ' + def.name : ' slot empty') + '">' +
      '<div class="lo-slot-label">' + meta.short + '</div>' +
      '<div class="eq-slot-ico">' + (def ? Items.icon(def.id) : RS.Icons.svg(meta.icon)) + '</div>' +
      '<div class="lo-slot-name">' + (def ? def.name : 'EMPTY') + '</div>' +
      '<div class="lo-slot-sub">' + sub + '</div>';
    if (clearable) h += '<button class="lo-clear" type="button" data-clear="' + slot + '" aria-label="Unequip ' + meta.label + '">' + RS.Icons.svg('close') + '</button>';
    h += '</div>';
    return h;
  }

  function statsHtml(cur) {
    const EQ = RS.Equipment;
    if (!EQ) return '';
    const agg = gearAggOf(cur);
    const wdef = cur.gear.weapon ? RS.ITEMS[cur.gear.weapon] : null;
    const wrows = EQ.weaponStatRows(wdef);
    const arows = EQ.wornStatRows(agg);
    let h = '<div class="eq-stats">' +
      '<div class="lo-row-label">COMBAT READOUT <span>' + agg.count + (agg.count === 1 ? ' piece worn' : ' pieces worn') + '</span></div>' +
      '<div class="eq-stat-grid">';
    for (let i = 0; i < wrows.length; i++) {
      h += '<span class="eq-stat w"><em>' + wrows[i].label + '</em><strong>' + wrows[i].value + '</strong></span>';
    }
    for (let i = 0; i < arows.length; i++) {
      h += '<span class="eq-stat"><em>' + arows[i].label + '</em><strong>' + arows[i].value + '</strong></span>';
    }
    if (!wrows.length && !arows.length) {
      h += '<span class="eq-stat empty"><em>No gear worn</em><strong>—</strong></span>';
    }
    h += '</div></div>';
    return h;
  }

  function setsHtml(cur) {
    const EQ = RS.Equipment;
    if (!EQ) return '';
    const agg = gearAggOf(cur);
    if (!agg || !agg.activeSets.length) return '';
    let h = '<div class="eq-sets"><div class="lo-row-label">NAMED SETS</div>';
    for (let i = 0; i < agg.activeSets.length; i++) {
      const s = agg.activeSets[i];
      h += '<div class="eq-set" style="--set:' + s.color + '">' +
        '<div class="eq-set-head"><strong>' + s.name + '</strong><span>' + s.pieces + ' pieces worn</span></div>' +
        '<div class="eq-set-bonuses">';
      for (let b = 0; b < s.bonuses.length; b++) {
        const bonus = s.bonuses[b];
        h += '<span class="eq-set-bonus ' + (bonus.active ? 'on' : 'off') + '">' +
          RS.Icons.svg(bonus.active ? 'check' : 'lock') +
          '<em>' + bonus.pieces + 'pc</em> ' + bonus.label + '</span>';
      }
      h += '</div></div>';
    }
    h += '</div>';
    return h;
  }

  function loadoutHtml(cur) {
    const risk = RS.Save.loadoutValue(cur);
    const hasWeapon = RS.Save.hasAnyWeapon();
    const order = slotOrder();
    let h = '<div class="eq-doll-wrap">' +
      '<div class="lo-row-label">EQUIPMENT <span>Tap a slot, then pick a piece from the bank</span></div>' +
      '<div class="eq-grid">';
    for (let i = 0; i < order.length; i++) {
      const slot = order[i];
      h += slotHtml(slot, cur.gear[slot], cur);
    }
    h += '</div></div>';

    h += statsHtml(cur);
    h += setsHtml(cur);

    h += combatStanceHtml();

    // med slots
    h += '<div class="lo-row-label">POTIONS &amp; SALVES <span>2 slots · tap HEAL in the raid</span></div><div class="lo-meds">';
    for (let i = 0; i < 2; i++) {
      const id = cur.meds[i];
      const def = id ? RS.ITEMS[id] : null;
      const slotKey = 'med' + i;
      h += '<div class="lo-slot lo-med ' + (def ? 'filled r-' + def.rarity : 'empty') + (state.picking === slotKey ? ' picking' : '') + '" data-slot="' + slotKey + '" role="button" tabindex="0">' +
        '<div class="lo-slot-label">POTION SLOT ' + (i + 1) + '</div>' +
        '<div class="lo-med-main">' +
          '<div class="lo-slot-ico">' + (def ? Items.icon(def.id) : RS.Icons.svg('plus')) + '</div>' +
          '<div class="lo-slot-txt">' +
            '<div class="lo-slot-name">' + (def ? def.name : 'EMPTY') + '</div>' +
            '<div class="lo-slot-sub">' + (def ? 'Heals ' + def.heal : 'Tap to add') + '</div>' +
          '</div>' +
        '</div>' +
        (def ? '<button class="lo-clear" type="button" data-clear="' + slotKey + '" aria-label="Remove potion">' + RS.Icons.svg('close') + '</button>' : '') +
      '</div>';
    }
    h += '</div>';

    // risk (the persistent deploy dock holds the launch button)
    h += '<div class="lo-risk">' +
      '<div class="lo-risk-row"><span>GEAR AT RISK</span><strong>' + Items.fmtValue(risk) + '</strong></div>' +
      '<div class="lo-risk-sub">Die or run out the clock and it is all lost. Extract and everything you carry returns to the bank.</div>' +
    '</div>';

    if (!hasWeapon) {
      h += '<div class="lo-actions">' +
        '<button id="base-issue" class="btn btn-ghost btn-issue" type="button"><span>Claim emergency kit</span>' + RS.Icons.svg('plus') + '</button>' +
        '<div class="lo-issue-note">No weapon in the bank — claim a free Ember Wand, 2 Magic Potions and 2 Herbal Poultices.</div>' +
      '</div>';
    }
    return h;
  }

  // ------------------------------------------------------- compare tooltip
  function compareRowsHtml(cmp, compact) {
    const EQ = RS.Equipment;
    const cls = compact ? 'ds-cmp' : 'gc-row';
    let h = '<div class="' + (compact ? 'ds-compare-rows' : 'gc-rows') + '">';
    for (let i = 0; i < cmp.rows.length; i++) {
      const r = cmp.rows[i];
      h += '<div class="' + cls + ' ' + r.tone + '">' +
        '<span class="' + (compact ? 'ds-cmp-lbl' : 'gc-lbl') + '">' + r.label + '</span>' +
        '<span class="' + (compact ? 'ds-cmp-ba' : 'gc-val') + '">' + r.before + ' → ' + r.after + '</span>' +
        '<strong class="' + (compact ? 'ds-cmp-d' : 'gc-delta') + '">' + r.deltaStr + '</strong>' +
      '</div>';
    }
    h += '</div>';
    return h;
  }

  function setNotesHtml(cmp, compact) {
    if (!cmp.setNotes || !cmp.setNotes.length) return '';
    let h = '<div class="' + (compact ? 'ds-set-notes' : 'gc-sets') + '">';
    for (let i = 0; i < cmp.setNotes.length; i++) {
      const sn = cmp.setNotes[i];
      h += '<div class="' + (compact ? 'ds-set-note' : 'gc-set') + '" style="--set:' + sn.color + '">' +
        '<div class="' + (compact ? 'ds-set-head' : 'gc-set-head') + '"><strong>' + sn.name + '</strong><span>' + sn.piecesBefore + ' → ' + sn.piecesAfter + ' pieces</span></div>';
      for (let b = 0; b < sn.bonuses.length; b++) {
        const bonus = sn.bonuses[b];
        let tone = bonus.activeAfter ? (bonus.changed ? 'gain' : 'on') : (bonus.changed ? 'lost' : 'off');
        h += '<span class="gc-set-bonus ' + tone + '">' + bonus.pieces + 'pc · ' + bonus.label + '</span>';
      }
      h += '</div>';
    }
    h += '</div>';
    return h;
  }

  function reqHtml(reqRows, compact) {
    if (!reqRows || !reqRows.length) return '';
    let h = '<div class="' + (compact ? 'ds-reqs' : 'gc-reqs') + '">';
    for (let i = 0; i < reqRows.length; i++) {
      const q = reqRows[i];
      h += '<span class="' + (compact ? 'ds-req' : 'gc-req') + ' ' + (q.ok ? 'ok' : 'no') + '">' +
        (compact ? RS.Icons.svg(q.ok ? 'check' : 'lock') : '') +
        q.label + ' ' + q.req + ' <em>(have ' + q.have + ')</em></span>';
    }
    h += '</div>';
    return h;
  }

  function buildCompareHtml(id) {
    const EQ = RS.Equipment;
    const def = RS.ITEMS[id];
    if (!EQ || !def) return '';
    const slot = EQ.slotOf(def);
    if (!slot) return '';
    const cur = lo();
    const cmp = EQ.compare(def, slot, cur.gear, RS.Skills.level, { ammoCount: cur.ammoCount });
    const rc = RS.RARITY[def.rarity] || RS.RARITY.common;
    const tier = RS.TIERS && RS.TIERS[def.tier] ? RS.TIERS[def.tier].name : '';
    let h = '<div class="gc-head">' +
      '<span class="gc-slot">' + EQ.slotLabel(slot) + '</span>' +
      '<strong class="gc-name" style="color:' + rc.color + '">' + def.name + '</strong>' +
      (tier ? '<span class="gc-tier">' + tier + '</span>' : '') +
    '</div>';
    h += reqHtml(cmp.reqRows, false);
    const curDef = cmp.current;
    h += '<div class="gc-now">' + (curDef ? 'Worn: <em>' + curDef.name + '</em>' : 'Slot is empty') + '</div>';
    h += compareRowsHtml(cmp, false);
    h += setNotesHtml(cmp, false);
    return h;
  }

  function showCompare(cell) {
    if (!el.compare) return;
    const id = cell.getAttribute('data-item');
    const html = buildCompareHtml(id);
    if (!html) { hideCompare(); return; }
    el.compare.innerHTML = html;
    el.compare.classList.remove('hidden');
    el.compare.setAttribute('aria-hidden', 'false');
    const r = cell.getBoundingClientRect();
    const tw = el.compare.offsetWidth;
    const th = el.compare.offsetHeight;
    let x = r.right + 10;
    if (x + tw > window.innerWidth - 8) x = r.left - tw - 10;
    if (x < 8) x = 8;
    let y = r.top;
    if (y + th > window.innerHeight - 8) y = window.innerHeight - th - 8;
    if (y < 8) y = 8;
    el.compare.style.left = x + 'px';
    el.compare.style.top = y + 'px';
  }

  function hideCompare() {
    if (!el.compare || el.compare.classList.contains('hidden')) return;
    el.compare.classList.add('hidden');
    el.compare.setAttribute('aria-hidden', 'true');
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
    hideCompare();
    const cur = lo();
    const equipped = {};
    const gear = cur.gear || {};
    for (const slot in gear) {
      const id = gear[slot];
      if (!id) continue;
      const n = slot === 'ammo' ? Math.max(1, cur.ammoCount || 1) : 1;
      equipped[id] = (equipped[id] || 0) + n;
    }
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
      const EQ = RS.Equipment;
      const reqLocked = !!(EQ && EQ.slotOf(def) && !EQ.meetsReq(def, RS.Skills.level));
      const lockBadge = reqLocked && EQ.lockBadgeText ? EQ.lockBadgeText(def, RS.Skills.level) : '';
      const lockReason = reqLocked && EQ.lockReasonText ? EQ.lockReasonText(def, RS.Skills.level) : '';
      if (reqLocked) cls += ' req-lock';
      if (state.picking) {
        const info = compatInfo(state.picking, def.id);
        cls += info.compat ? ' compat' : ' dim';
      }
      const short = def.short || def.name;
      h += '<button class="' + cls + '" type="button" data-item="' + def.id + '" aria-label="' + def.name + (reqLocked ? ' — ' + lockReason : '') + '"' + (reqLocked ? ' title="' + lockReason + '"' : '') + '>' +
        '<span class="sc-ico">' + Items.icon(def.id) + '</span>' +
        '<span class="sc-name">' + short + '</span>' +
        '<span class="sc-count">×' + st.count + '</span>' +
        (equipped[def.id] ? '<span class="sc-eq">' + RS.Icons.svg('check') + '</span>' : '') +
        (reqLocked ? '<span class="sc-lock">' + RS.Icons.svg('lock') + '<span>' + (lockBadge || 'LOCK') + '</span></span>' : '') +
      '</button>';
    }
    el.stashGrid.innerHTML = h;
    const none = shown === 0;
    el.stashEmpty.classList.toggle('hidden', !none);
    if (none) {
      el.stashEmpty.textContent = RS.Save.data.stash.length === 0
        ? 'BANK EMPTY — CLAIM AN EMERGENCY KIT TO SET OUT'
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
    hideCompare();

    const EQ = RS.Equipment;
    const rc = RS.RARITY[def.rarity] || RS.RARITY.common;
    const tier = RS.TIERS && RS.TIERS[def.tier] ? RS.TIERS[def.tier] : null;
    const slot = EQ ? EQ.slotOf(def) : null;
    const slotMeta = slot && EQ.SLOTS[slot] ? EQ.SLOTS[slot] : null;
    const cur = lo();
    const on = !!(slot && cur.gear[slot] === def.id);
    const reqOk = EQ ? EQ.meetsReq(def, RS.Skills.level) : true;

    el.detail.className = 'detail-sheet r-' + def.rarity;
    el.detailIco.innerHTML = Items.icon(def.id);
    let rarTxt = rc.name.toUpperCase();
    if (tier) rarTxt += ' · ' + tier.name.toUpperCase() + ' TIER';
    if (slotMeta) rarTxt += ' · ' + slotMeta.label.toUpperCase();
    else rarTxt += ' · ' + Items.catLabel(def).toUpperCase();
    el.detailRarity.textContent = rarTxt;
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

    // Comparison against what is worn in this slot (or a note for an empty slot).
    if (el.detailCompare) {
      let ch = '';
      if (slot && EQ) {
        const cmp = EQ.compare(def, slot, cur.gear, RS.Skills.level, { ammoCount: cur.ammoCount });
        ch += '<div class="lo-row-label">COMPARE WITH WORN <span>' + (cmp.current ? cmp.current.name : 'slot empty') + '</span></div>';
        ch += reqHtml(cmp.reqRows, true);
        ch += compareRowsHtml(cmp, true);
        ch += setNotesHtml(cmp, true);
      }
      el.detailCompare.innerHTML = ch;
      el.detailCompare.classList.toggle('hidden', !ch);
    }

    el.detailMeta.innerHTML =
      '<span>In bank <strong>×' + count + '</strong></span>' +
      '<span>Value <strong>' + Items.fmtValue(def.value) + '</strong> each</span>' +
      '<span>Weight <strong>' + Items.fmtWeight(def.weight) + '</strong> each</span>';

    let ah = '';
    if (slot && EQ) {
      const ammoQty = Math.min(count, def.maxStack || 99);
      let label = on ? 'Unequip ' + EQ.slotLabel(slot).toLowerCase() : 'Equip ' + EQ.slotLabel(slot).toLowerCase();
      if (!on && slot === 'ammo') label = 'Equip ammo ×' + ammoQty;
      const lockLbl = (!on && !reqOk && EQ.lockBadgeText) ? EQ.lockBadgeText(def, RS.Skills.level) : '';
      if (!on && !reqOk) label = lockLbl ? ('Requires ' + lockLbl) : 'Requirement not met';
      ah += '<button class="btn ' + (!on && !reqOk ? 'btn-locked' : 'btn-primary') + ' btn-sm" type="button" data-detail-act="' + (on ? 'unequip-gear' : 'equip-gear') + '" data-slot="' + slot + '" data-item="' + def.id + '">' + label + '</button>';
    } else if (def.cat === 'consumable' && def.heal) {
      const free = !cur.meds[0] || !cur.meds[1];
      const used = cur.meds[0] === def.id || cur.meds[1] === def.id;
      if (free) {
        ah += '<button class="btn btn-primary btn-sm" type="button" data-detail-act="add-med" data-item="' + def.id + '">Equip potion</button>';
      } else if (used) {
        ah += '<button class="btn btn-ghost btn-sm" type="button" data-detail-act="remove-med" data-item="' + def.id + '">Remove from loadout</button>';
      } else {
        ah += '<button class="btn btn-ghost btn-sm" type="button" disabled>Potion slots full</button>';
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

  function detailAction(act, id, slot) {
    if (act === 'close-detail') { closeDetail(); return; }
    const cur = lo();
    if (act === 'equip-gear') {
      if (!slot || !RS.Equipment || !RS.ITEMS[id]) return;
      const def = RS.ITEMS[id];
      if (!RS.Equipment.meetsReq(def, RS.Skills.level)) {
        RS.Audio.deny();
        const reason = RS.Equipment.lockReasonText ? RS.Equipment.lockReasonText(def, RS.Skills.level) : 'Skill requirement not met';
        showCampToast(def.name + ': ' + reason, 'warn');
        return;
      }
      cur.gear[slot] = id;
      if (slot === 'ammo') cur.ammoCount = Math.min(RS.Save.stashCount(id), def.maxStack || 99);
    } else if (act === 'unequip-gear') {
      if (!slot) return;
      cur.gear[slot] = null;
      if (slot === 'ammo') cur.ammoCount = 0;
    } else if (act === 'add-med') {
      if (!cur.meds[0]) cur.meds[0] = id;
      else if (!cur.meds[1]) cur.meds[1] = id;
    } else if (act === 'remove-med') {
      if (cur.meds[1] === id) cur.meds[1] = null;
      else if (cur.meds[0] === id) cur.meds[0] = null;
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
    const prim = RS.Crafting && RS.Crafting.primarySkill ? RS.Crafting.primarySkill(r) : (r.cat === 'component' || r.cat === 'medical' ? 'crafting' : (r.cat === 'rune' ? 'runecrafting' : 'smithing'));
    const primName = (RS.SKILLS && RS.SKILLS[prim] ? RS.SKILLS[prim].name : prim).toUpperCase();
    h += '<div class="rc-foot">' +
      '<span class="rc-xp">+' + r.xp + ' <span>' + primName + ' XP</span></span>' +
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
      '<span>+' + res.xp + ' ' + res.skillName + ' XP · Added to bank</span></div>';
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

  function selectedContract() {
    if (!RS.Contracts || !RS.Contracts.offered) return null;
    const list = RS.Contracts.offered();
    if (!list.length) return null;
    const id = RS.Front && RS.Front.state ? RS.Front.state.contractId : null;
    if (id) {
      for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    }
    return list[0];
  }

  function renderDock(cur) {
    const gear = cur.gear || {};
    let pieces = 0;
    for (const s in gear) if (gear[s]) pieces++;
    const wdef = gear.weapon ? RS.ITEMS[gear.weapon] : null;
    const ready = !!wdef;
    if (el.dockRisk) el.dockRisk.textContent = Items.fmtValue(RS.Save.loadoutValue(cur));
    if (el.dockGear) {
      el.dockGear.textContent = ready ? wdef.name + (pieces > 1 ? ' · ' + pieces + ' pieces' : ' · 1 piece') : (RS.Save.hasAnyWeapon() ? 'No weapon selected' : 'No weapon in stash');
      el.dockGear.classList.toggle('none', !ready);
    }
    if (el.dockContract) {
      const c = selectedContract();
      el.dockContract.textContent = c
        ? 'CONTRACT · ' + c.short + ' · +' + Items.fmtValue(c.rewardCoins)
        : 'CONTRACT · —';
    }
    if (el.deployBtn) {
      el.deployBtn.disabled = !ready;
      el.deployBtn.classList.toggle('disabled', !ready);
      el.deployBtn.setAttribute('aria-label', ready ? 'Open raid select' : 'Select a weapon to deploy');
    }
    if (el.deployLabel) el.deployLabel.textContent = ready ? 'Choose Raid' : 'Select weapon';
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
    hideCompare();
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

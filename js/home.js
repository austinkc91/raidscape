// Raidscape — Home Base screen: bank browser, loadout picker, crafting workbench and deployment.
(function () {
  const RS = window.RS = window.RS || {};
  const Items = RS.Items;

  const el = {};
  const state = {
    tab: 'loadout',
    loadoutView: 'gear',   // gear | stables (Camp Stables sub-toggle)
    filter: 'all',
    sort: 'rarity',       // type | rarity | value | name
    search: '',
    picking: null,        // equipment slot | med0 | med1 | null
    selected: null,       // item id shown in detail sheet
    craftStation: 'all',  // all | smithing | crafting | runecrafting | provisions
    craftReadyOnly: false,
    crafted: null,        // { id, out, count, xp, seq } — flashes the just-crafted recipe
    craftSeq: 0,
  };
  let craftClearT = 0;
  let craftToastT = 0;
  let craftDoneTs = [];  // pending completion chime timers from recent Craft successes

  const FILTERS = [
    { id: 'all', label: 'ALL' },
    { id: 'weapon', label: 'WEAPONS' },
    { id: 'armor', label: 'ARMOUR' },
    { id: 'magic', label: 'RUNES & MAGIC' },
    { id: 'consumable', label: 'CONSUMABLES' },
    { id: 'material', label: 'MATERIALS' },
    { id: 'valuable', label: 'VALUABLES' },
    { id: 'tool', label: 'TOOLS' },
  ];
  const TYPE_ORDER = { weapon: 0, armor: 1, magic: 2, consumable: 3, material: 4, valuable: 5, tool: 6 };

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
    el.bossesTabCount = document.getElementById('bosses-tab-count');
    el.bossesTotalKc = document.getElementById('bosses-total-kc');
    el.bossesUniquesCount = document.getElementById('bosses-uniques-count');
    el.bossesList = document.getElementById('bosses-list');
    el.logTabCount = document.getElementById('log-tab-count');
    el.logSummaryTag = document.getElementById('log-summary-tag');
    el.logRoot = document.getElementById('log-root');
    el.marketTabCount = document.getElementById('market-tab-count');
    el.marketSummaryTag = document.getElementById('market-summary-tag');
    el.marketRoot = document.getElementById('market-root');
    el.dockRisk = document.getElementById('base-dock-risk');
    el.dockGear = document.getElementById('base-dock-gear');
    el.dockContract = document.getElementById('base-dock-contract');
    el.deployBtn = document.getElementById('base-deploy');
    el.deployLabel = document.getElementById('base-deploy-label');
    el.loadoutBody = document.getElementById('loadout-body');
    el.stashSummary = document.getElementById('stash-summary');
    el.stashAutoStack = document.getElementById('stash-autostack');
    el.stashDepositAll = document.getElementById('stash-deposit-all');
    el.stashSalvageDupes = document.getElementById('stash-salvage-dupes');
    el.stashSalvageLower = document.getElementById('stash-salvage-lower');
    el.stashDupesN = document.getElementById('stash-dupes-n');
    el.stashLowerN = document.getElementById('stash-lower-n');
    el.filters = document.getElementById('stash-filters');
    el.stashSearch = document.getElementById('stash-search');
    el.stashSearchClear = document.getElementById('stash-search-clear');
    el.stashSort = document.getElementById('stash-sort');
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
    el.detailSalvage = document.getElementById('detail-salvage');
    el.detailActions = document.getElementById('detail-actions');
    el.detailCompare = document.getElementById('detail-compare');
    el.compare = document.getElementById('gear-compare');
    el.craftTabCount = document.getElementById('craft-tab-count');
    el.craftLvTag = document.getElementById('craft-lv-tag');
    el.craftHead = document.getElementById('craft-head');
    el.craftStations = document.getElementById('craft-stations');
    el.craftReadyOnly = document.getElementById('craft-ready-only');
    el.craftReadyCount = document.getElementById('craft-ready-count');
    el.craftList = document.getElementById('craft-list');
    el.craftScroll = document.getElementById('craft-scroll');
    el.craftToast = document.getElementById('craft-toast');
    el.hubBar = document.getElementById('hub-npc-bar');
    el.hubModal = document.getElementById('hub-modal');
    el.hubClose = document.getElementById('hub-close');
    el.hubHeadIco = document.getElementById('hub-head-ico');
    el.hubHeadKicker = document.getElementById('hub-head-kicker');
    el.hubHeadTitle = document.getElementById('hub-head-title');
    el.hubHeadPill = document.getElementById('hub-head-pill');
    el.hubBody = document.getElementById('hub-card-body');
    if (!el.base) return;

    if (RS.Enchanting && RS.Enchanting.initPanelEvents) RS.Enchanting.initPanelEvents();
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
    if (el.stashSort) {
      el.stashSort.addEventListener('change', function () {
        state.sort = el.stashSort.value || 'rarity';
        RS.Audio.click();
        renderStash();
      });
    }
    if (el.stashSearch) {
      el.stashSearch.addEventListener('input', function () {
        state.search = (el.stashSearch.value || '').trim();
        if (el.stashSearchClear) el.stashSearchClear.classList.toggle('hidden', !state.search);
        renderStash();
      });
    }
    if (el.stashSearchClear) {
      el.stashSearchClear.addEventListener('click', function () {
        state.search = '';
        if (el.stashSearch) el.stashSearch.value = '';
        el.stashSearchClear.classList.add('hidden');
        RS.Audio.click();
        renderStash();
      });
    }
    if (el.stashAutoStack) {
      el.stashAutoStack.addEventListener('click', function () {
        if (!RS.Save.autoStackStash) return;
        const r = RS.Save.autoStackStash();
        if (!r) return saveFailed(el.stashAutoStack);
        RS.Audio.click();
        flashBtn(el.stashAutoStack, r.merged > 0 ? 'STACKED (' + r.merged + ')' : 'STACKED');
        renderAll();
      });
    }
    if (el.stashDepositAll) {
      el.stashDepositAll.addEventListener('click', function () {
        depositExtras(el.stashDepositAll);
      });
    }
    if (el.stashSalvageDupes) {
      el.stashSalvageDupes.addEventListener('click', function () {
        doBulkSalvage('duplicates');
      });
    }
    if (el.stashSalvageLower) {
      el.stashSalvageLower.addEventListener('click', function () {
        doBulkSalvage('lower-tier');
      });
    }
    el.pickCancel.addEventListener('click', function () {
      cancelPicking();
    });
    el.stashGrid.addEventListener('click', function (e) {
      const qeq = e.target.closest('[data-quick-equip]');
      if (qeq) {
        e.stopPropagation();
        quickEquipItem(qeq.getAttribute('data-quick-equip'));
        return;
      }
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
          }
        }
        return;
      }
      hideCompare();
      openDetail(id);
    });
    // Keyboard activation for the rendered focusable Bank cells (role=button tabindex=0).
    // Mirrors the pointer click on the same cell; nested interactive targets (e.g. the
    // Quick Equip pill) keep their own native button behavior and are never hijacked here.
    el.stashGrid.addEventListener('keydown', function (e) {
      if (e.code !== 'Enter' && e.code !== 'Space') return;
      const cell = e.target.closest('[data-item]');
      if (!cell || cell !== e.target) return;
      if (cell.getAttribute('role') !== 'button' || cell.getAttribute('tabindex') !== '0') return;
      e.preventDefault();
      const id = cell.getAttribute('data-item');
      if (state.picking) {
        const info = compatInfo(state.picking, id);
        if (info.compat) assignPick(id);
        else {
          RS.Audio.deny();
          const def = RS.ITEMS[id];
          if (info.locked && def && RS.Equipment && RS.Equipment.lockReasonText) {
            showCampToast(def.name + ': ' + RS.Equipment.lockReasonText(def, RS.Skills.level), 'warn');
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
      const lv = e.target.closest('[data-lo-view]');
      if (lv) {
        const v = lv.getAttribute('data-lo-view') === 'stables' ? 'stables' : 'gear';
        if (state.loadoutView !== v) { state.loadoutView = v; if (RS.Audio && RS.Audio.click) RS.Audio.click(); renderLoadout(); }
        return;
      }
      if (RS.Mounts && RS.Mounts.handleStablesClick && RS.Mounts.handleStablesClick(e, renderAll)) return;
      if (RS.Gravestone && RS.Gravestone.handleHomeClick && RS.Gravestone.handleHomeClick(e, renderAll, showCampToast)) {
        return;
      }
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
      if (e.target.closest('#base-auto-equip')) {
        if (!commitSelection(RS.Save.previewAutoEquip(), RS.Save.autoEquip)) return saveFailed();
        RS.Audio.equip();
        renderAll();
        return;
      }
      if (e.target.closest('#base-deposit-loadout')) {
        depositExtras();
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
    if (el.craftStations) {
      el.craftStations.addEventListener('click', function (e) {
        const b = e.target.closest('[data-station]');
        if (!b) return;
        state.craftStation = b.getAttribute('data-station');
        RS.Audio.click();
        if (el.craftScroll) el.craftScroll.scrollTop = 0;
        renderCraft();
      });
    }
    if (el.craftReadyOnly) {
      el.craftReadyOnly.addEventListener('click', function () {
        state.craftReadyOnly = !state.craftReadyOnly;
        RS.Audio.click();
        if (el.craftScroll) el.craftScroll.scrollTop = 0;
        renderCraft();
      });
    }
    if (el.craftList) {
      el.craftList.addEventListener('click', function (e) {
        const tb = e.target.closest('[data-temper]');
        if (tb && !tb.disabled) {
          doTemper(tb.getAttribute('data-temper'));
          return;
        }
        const sb = e.target.closest('[data-craft-source]');
        if (sb) {
          openCraftSource(sb);
          return;
        }
        const b = e.target.closest('[data-craft]');
        if (!b || b.disabled) return;
        const id = b.getAttribute('data-craft');
        const times = parseInt(b.getAttribute('data-times') || '1', 10) || 1;
        doCraft(id, times);
      });
    }
    el.detailClose.addEventListener('click', closeDetail);
    el.detailActions.addEventListener('click', function (e) {
      const b = e.target.closest('[data-detail-act]');
      if (!b || b.disabled) return;
      detailAction(b.getAttribute('data-detail-act'), b.getAttribute('data-item'), b.getAttribute('data-slot'));
    });
    if (el.hubBar) {
      el.hubBar.addEventListener('click', function (e) {
        const b = e.target.closest('[data-npc]');
        if (!b) return;
        openNpc(b.getAttribute('data-npc'));
      });
    }
    if (el.hubClose) {
      el.hubClose.addEventListener('click', function () { closeHubModal(); });
    }
    if (el.hubModal) {
      el.hubModal.addEventListener('click', function (e) {
        if (e.target === el.hubModal) closeHubModal();
      });
    }
    if (el.hubBody) {
      el.hubBody.addEventListener('click', handleHubClick);
    }
    window.addEventListener('keydown', function (e) {
      if (e.code !== 'Escape' || !isOpen()) return;
      if (hubState.open) { closeHubModal(); return; }
      if (state.selected) { closeDetail(); return; }
      if (state.picking) cancelPicking();
    });
  }

  function flashBtn(btn, label) {
    if (!btn) return;
    if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.textContent;
    btn.textContent = label;
    btn.classList.add('flashed');
    clearTimeout(btn._flashT);
    btn._flashT = setTimeout(function () {
      btn.textContent = btn.dataset.origLabel || label;
      btn.classList.remove('flashed');
    }, 1100);
  }

  function isOpen() {
    return !!(el.base && !el.base.classList.contains('hidden'));
  }

  function setTab(tab) {
    if (tab !== 'loadout' && tab !== 'stash' && tab !== 'craft' && tab !== 'skills' && tab !== 'enchant' && tab !== 'bosses' && tab !== 'bestiary' && tab !== 'followers' && tab !== 'log' && tab !== 'market') return;
    const leaving = tab !== state.tab;
    state.tab = tab;
    if (leaving) dismissCrossTabOverlays();
    RS.Audio.click();
    renderTabs();
  }

  // Global overlays (item detail sheet, gear-compare tooltip, armed picker
  // banner) live outside the Haven panel, so actually leaving to a different
  // tab must abandon them; same-tab switches keep their state untouched.
  function dismissCrossTabOverlays() {
    let stashDirty = false;
    if (state.selected) {
      state.selected = null;
      hideDetail();
      stashDirty = true;
    }
    hideCompare();
    if (state.picking) {
      cancelPicking(); // renderAll() re-renders banner/stash; selected already cleared so nothing reopens
    } else if (stashDirty) {
      renderStash();
    }
  }

  function renderTabs() {
    el.base.setAttribute('data-tab', state.tab);
    const tabs = el.tabs.querySelectorAll('[data-tab]');
    for (let i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === state.tab);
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
  let campToastOwner = null;
  function showCampToast(msg, tone, aboveDock, owner) {
    if (!msg) return;
    if (!campToastEl) {
      campToastEl = document.createElement('div');
      campToastEl.id = 'home-toast';
      campToastEl.className = 'home-toast hidden';
      campToastEl.setAttribute('role', 'status');
      campToastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(campToastEl);
    }
    campToastOwner = owner;
    campToastEl.textContent = msg;
    campToastEl.className = 'home-toast ' + (tone === 'warn' ? 'warn' : 'info') + (aboveDock ? ' above-dock' : '');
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

  function isUsableConsumable(def) {
    if (RS.Save && RS.Save.usableConsumable) return RS.Save.usableConsumable(def);
    return !!def && def.cat === 'consumable' &&
      (!!def.heal || !!def.restoreMana || !!def.restorePrayer || !!def.restoreStamina || !!def.teleport);
  }

  function compatInfo(slot, id) {
    const EQ = RS.Equipment;
    const def = RS.ITEMS[id];
    if (!def) return { compat: false, locked: false };
    if (slot === 'med0' || slot === 'med1') {
      return { compat: isUsableConsumable(def), locked: false };
    }
    if (!EQ) return { compat: false, locked: false };
    const s = EQ.slotOf(def);
    if (s !== slot) return { compat: false, locked: false };
    if (!EQ.meetsReq(def, RS.Skills.level)) return { compat: false, locked: true };
    return { compat: true, locked: false };
  }

  function saveFailed(button) {
    if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
    if (button) flashBtn(button, 'SAVE FAILED');
    showCampToast('Could not save changes. Your loadout is unchanged. Try again.', 'warn');
  }

  // Capture the intended result before a delegate can alter its argument.
  // The entire draft must match, including aliases, inventory and Journal.
  function commitSelection(expected, apply) {
    const save = RS.Save;
    try {
      expected.weapon = expected.gear.weapon;
      expected.armor = expected.gear.body;
      const profile = JSON.stringify(Object.assign({}, save.data, { loadout: expected }));
      return save.editLoadout(function () {
        const ok = apply ? apply() : save.setLoadout(expected);
        return !!ok && JSON.stringify(save.data) === profile;
      });
    } catch (e) {
      return false;
    }
  }

  function depositExtras(button) {
    const save = RS.Save;
    let n = 0;
    try {
      // Derive the exact allowed change before calling the mutator. The
      // weapon, bank (including stack order), and all other progress stay put.
      const expected = lo();
      for (const slot of slotOrder()) {
        if (slot !== 'weapon' && expected.gear[slot]) {
          expected.gear[slot] = null;
          n++;
        }
      }
      n += expected.meds.filter(Boolean).length;
      expected.meds = [null, null];
      expected.ammoCount = 0;
      if (n > 0 && !commitSelection(expected, function () {
        return save.depositLoadoutExtras() === n;
      })) return saveFailed(button);
    } catch (e) {
      return saveFailed(button);
    }
    RS.Audio.click();
    if (button) flashBtn(button, n > 0 ? 'DEPOSITED (' + n + ')' : 'ALL IN BANK');
    renderAll();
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
    if (!commitSelection(cur)) return saveFailed();
    state.picking = null;
    state.selected = null;
    RS.Audio.equip();
    if (state.tab === 'stash') { state.tab = 'loadout'; renderTabs(); }
    renderAll();
  }

  function quickEquipItem(id) {
    const def = RS.ITEMS[id];
    if (!def || RS.Save.stashCount(id) <= 0) return;
    const cur = lo();
    const EQ = RS.Equipment;
    const slot = EQ ? EQ.slotOf(def) : null;
    if (slot && EQ) {
      if (!EQ.meetsReq(def, RS.Skills.level)) { RS.Audio.deny(); return; }
      cur.gear[slot] = id;
      if (slot === 'ammo') cur.ammoCount = Math.min(RS.Save.stashCount(id), def.maxStack || 99);
      if (!commitSelection(cur)) return saveFailed();
      RS.Audio.equip();
      renderAll();
      return;
    }
    if (isUsableConsumable(def)) {
      if (!cur.meds[0]) cur.meds[0] = id;
      else if (!cur.meds[1]) cur.meds[1] = id;
      else { RS.Audio.deny(); return; }
      if (!commitSelection(cur)) return saveFailed();
      RS.Audio.equip();
      renderAll();
    }
  }

  function clearSlot(slot) {
    const cur = lo();
    if (slot === 'med0') cur.meds[0] = null;
    else if (slot === 'med1') cur.meds[1] = null;
    else if (slotOrder().includes(slot)) {
      cur.gear[slot] = null;
      if (slot === 'ammo') cur.ammoCount = 0;
    } else return;
    if (!commitSelection(cur)) return saveFailed();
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
    const rawDef = id ? RS.ITEMS[id] : null;
    const def = (rawDef && EQ && EQ.effectiveDef) ? EQ.effectiveDef(rawDef) : rawDef;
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
    if (def && RS.Gravestone && RS.Gravestone.renderSlotPinButton) {
      const pSum = RS.Gravestone.getProtectedLoadoutSummary(cur);
      h += RS.Gravestone.renderSlotPinButton(slot, true, pSum);
    }
    if (clearable) h += '<button class="lo-clear" type="button" data-clear="' + slot + '" aria-label="Unequip ' + meta.label + '">' + RS.Icons.svg('close') + '</button>';
    h += '</div>';
    return h;
  }

  function statsHtml(cur) {
    const EQ = RS.Equipment;
    if (!EQ) return '';
    const agg = gearAggOf(cur);
    const wdef = cur.gear.weapon ? (EQ.effectiveDef ? EQ.effectiveDef(cur.gear.weapon) : RS.ITEMS[cur.gear.weapon]) : null;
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
    const graveBanner = (RS.Gravestone && RS.Gravestone.renderHomeBannerHtml) ? RS.Gravestone.renderHomeBannerHtml() : '';
    const pouchSum = (RS.Gravestone && RS.Gravestone.getProtectedLoadoutSummary) ? RS.Gravestone.getProtectedLoadoutSummary(cur) : null;
    let h = graveBanner + '<div class="lo-quick-bar">' +
      '<button id="base-auto-equip" class="mini-btn lo-quick-btn" type="button" title="Equip best eligible gear from bank">EQUIP BEST</button>' +
      '<button id="base-deposit-loadout" class="mini-btn lo-quick-btn" type="button" title="Return potions and non-weapon gear to bank">STOW EXTRAS</button>' +
    '</div>';
    h += '<div class="eq-doll-wrap">' +
      '<div class="lo-row-label">EQUIPMENT <span>Tap a slot, or tap Equip on any bank item</span></div>' +
      '<div class="eq-grid">';
    for (let i = 0; i < order.length; i++) {
      const slot = order[i];
      h += slotHtml(slot, cur.gear ? cur.gear[slot] : null, cur);
    }
    h += '</div></div>';

    h += statsHtml(cur);
    h += setsHtml(cur);
    h += combatStanceHtml();

    // Potion / food quick-slots
    h += '<div class="lo-row-label">BROUGHT-IN POTIONS <span>Tap to assign from bank</span></div>' +
      '<div class="lo-meds">';
    for (let i = 0; i < 2; i++) {
      const id = cur.meds ? cur.meds[i] : null;
      const def = id ? RS.ITEMS[id] : null;
      const slotKey = 'med' + i;
      const picking = state.picking === slotKey;
      h += '<div class="lo-slot lo-med ' + (def ? 'filled r-' + def.rarity : 'empty') + (picking ? ' picking' : '') + '" data-slot="' + slotKey + '" role="button" tabindex="0">' +
        '<div class="lo-slot-label">POTION SLOT ' + (i + 1) + '</div>' +
        '<div class="lo-med-main">' +
          '<div class="lo-slot-ico">' + (def ? Items.icon(def.id) : RS.Icons.svg('plus')) + '</div>' +
          '<div class="lo-slot-txt">' +
            '<div class="lo-slot-name">' + (def ? def.name : 'EMPTY') + '</div>' +
            '<div class="lo-slot-sub">' + (def ? Items.summary(def) : 'Tap to add') + '</div>' +
          '</div>' +
        '</div>' +
        (def && RS.Gravestone && RS.Gravestone.renderSlotPinButton ? RS.Gravestone.renderSlotPinButton(slotKey, true, pouchSum) : '') +
        (def ? '<button class="lo-clear" type="button" data-clear="' + slotKey + '" aria-label="Remove potion">' + RS.Icons.svg('close') + '</button>' : '') +
      '</div>';
    }
    h += '</div>';

    if (RS.Gravestone && RS.Gravestone.renderHomePouchHtml) {
      h += RS.Gravestone.renderHomePouchHtml(cur);
    }
    const atRiskVal = pouchSum ? pouchSum.riskValue : risk;
    const protVal = pouchSum ? pouchSum.protectedValue : 0;
    h += '<div class="lo-risk">' +
      '<div class="lo-risk-row"><span>GEAR AT RISK</span><strong>' + Items.fmtValue(atRiskVal) + '</strong></div>' +
      (protVal > 0 ? '<div class="lo-risk-row lo-risk-safe"><span><span class="risk-shield">' + RS.Icons.svg('shield') + '</span>SAFE POUCH PROTECTED</span><strong>' + Items.fmtValue(protVal) + '</strong></div>' : '') +
      '<div class="lo-risk-sub">Safe Pouch items return to your bank on death. Unprotected items wait in a 10-minute gravestone (skipped in Wilderness / Dungeons).</div>' +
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
        const tone = bonus.activeAfter ? (bonus.changed ? 'gain' : 'on') : (bonus.changed ? 'lost' : 'off');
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
    if (RS.Alchemy && RS.Alchemy.alchValue) {
      const av = RS.Alchemy.alchValue(def);
      if (av > 0) h += '<div class="gc-alch">High Alch: <strong>' + Items.fmtValue(av) + '</strong> (1 Nature Rune)</div>';
    }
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

  // ------------------------------------------------------------------ bank / stash
  function isMagicOrRune(def) {
    if (!def) return false;
    // Classify by the item's actual category: real gathering tools (cat 'tool', e.g.
    // Rune Pickaxe/Hatchet/Harpoon) and melee weapons are never magic despite a rune_
    // name prefix; only genuine cast runes (rune_ consumables), ammo and mana items are.
    if (def.cat === 'tool') return false;
    if (def.cat === 'ammo') return true;
    if (def.cat === 'weapon' && def.kind === 'magic') return true;
    if (def.cat === 'consumable' && def.id && def.id.indexOf('rune_') === 0) return true;
    if (def.id === 'ether' || def.id === 'mana_potion' || def.id === 'greater_mana') return true;
    return false;
  }

  function isValuable(def) {
    if (!def) return false;
    if (def.id === 'coins' || def.id === 'key' || def.id === 'soul_gem' || def.id === 'rare_core' || def.id === 'void_core') return true;
    if (def.cat === 'material' && def.value >= 120) return true;
    return false;
  }

  function itemMatchesFilter(def, filter) {
    if (!def) return false;
    if (filter === 'all') return true;
    if (filter === 'weapon') return def.cat === 'weapon';
    if (filter === 'armor') return def.cat === 'armor';
    if (filter === 'magic') return isMagicOrRune(def);
    if (filter === 'consumable') return def.cat === 'consumable' && def.slot !== 'ammo';
    if (filter === 'valuable') return isValuable(def);
    if (filter === 'material') return def.cat === 'material' && !isValuable(def);
    return def.cat === filter;
  }

  function itemMatchesSearch(def, q) {
    if (!q) return true;
    const s = q.toLowerCase();
    if (def.name && def.name.toLowerCase().indexOf(s) !== -1) return true;
    if (def.short && def.short.toLowerCase().indexOf(s) !== -1) return true;
    if (def.rarity && def.rarity.toLowerCase().indexOf(s) !== -1) return true;
    if (def.slot && def.slot.toLowerCase().indexOf(s) !== -1) return true;
    if (def.kind && def.kind.toLowerCase().indexOf(s) !== -1) return true;
    if (Items.catLabel(def).toLowerCase().indexOf(s) !== -1) return true;
    return false;
  }

  function filterCounts() {
    const counts = {};
    for (let i = 0; i < FILTERS.length; i++) counts[FILTERS[i].id] = 0;
    const stash = RS.Save.data.stash || [];
    for (let i = 0; i < stash.length; i++) {
      const st = stash[i];
      const def = RS.ITEMS[st.id];
      if (!def || st.count <= 0) continue;
      for (let f = 0; f < FILTERS.length; f++) {
        const fid = FILTERS[f].id;
        if (itemMatchesFilter(def, fid)) counts[fid]++;
      }
    }
    return counts;
  }

  function renderFilters() {
    if (!el.filters) return;
    const counts = filterCounts();
    let fh = '';
    for (let i = 0; i < FILTERS.length; i++) {
      const f = FILTERS[i];
      const active = f.id === state.filter;
      const n = counts[f.id] || 0;
      fh += '<button class="filter-chip' + (active ? ' active' : '') + (n === 0 && f.id !== 'all' ? ' empty' : '') + '" type="button" data-filter="' + f.id + '">' +
        f.label + ' <span class="fc-n">' + n + '</span></button>';
    }
    el.filters.innerHTML = fh;
  }

  function itemTypeRank(def) {
    // Local Home rank from actual item categories (global Items.bankCategory misreads
    // rune_ tool names as magic, interleaving tools with materials in Type sort).
    if (!def) return TYPE_ORDER.material;
    if (def.cat === 'weapon') return TYPE_ORDER.weapon;
    if (def.cat === 'armor') return TYPE_ORDER.armor;
    if (isMagicOrRune(def)) return TYPE_ORDER.magic;
    if (def.cat === 'consumable') return TYPE_ORDER.consumable;
    if (isValuable(def)) return TYPE_ORDER.valuable;
    if (def.cat === 'tool') return TYPE_ORDER.tool;
    return TYPE_ORDER.material;
  }

  function sortedStash() {
    const list = RS.Save.data.stash.slice();
    const mode = state.sort || 'rarity';
    list.sort(function (a, b) {
      const da = RS.ITEMS[a.id], db = RS.ITEMS[b.id];
      if (!da || !db) return 0;
      const ra = RS.RARITY_ORDER.indexOf(da.rarity), rb = RS.RARITY_ORDER.indexOf(db.rarity);
      const ta = itemTypeRank(da), tb = itemTypeRank(db);
      if (mode === 'type') {
        if (ta !== tb) return ta - tb;
        if (ra !== rb) return rb - ra;
        return da.name.localeCompare(db.name);
      }
      if (mode === 'value') {
        const va = (da.value || 0) * (a.count || 1);
        const vb = (db.value || 0) * (b.count || 1);
        if (va !== vb) return vb - va;
        if (ra !== rb) return rb - ra;
        return da.name.localeCompare(db.name);
      }
      if (mode === 'name') {
        return da.name.localeCompare(db.name);
      }
      // default: rarity
      if (ra !== rb) return rb - ra;
      if (ta !== tb) return ta - tb;
      return da.name.localeCompare(db.name);
    });
    return list;
  }

  function renderStash() {
    hideCompare();
    const cur = lo();
    const EQ = RS.Equipment;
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
      if (!itemMatchesSearch(def, state.search)) continue;
      shown++;
      let cls = 'stash-cell r-' + def.rarity;
      if (state.selected === def.id) cls += ' selected';
      if (equipped[def.id]) cls += ' equipped';
      let locked = false;
      let lockBadge = '';
      const gearSlot = EQ ? EQ.slotOf(def) : null;
      if (gearSlot && !EQ.meetsReq(def, RS.Skills.level)) {
        locked = true;
        cls += ' req-lock';
        if (EQ.lockBadgeText) lockBadge = EQ.lockBadgeText(def, RS.Skills.level);
      }
      if (state.picking) {
        const info = compatInfo(state.picking, def.id);
        cls += info.compat ? ' compat' : ' dim';
        if (info.locked) { cls += ' req-lock'; locked = true; }
      }
      // Determine whether a one-tap Quick Equip pill should appear (not in pick mode, not already worn)
      let canQuickEquip = false;
      if (!state.picking && !equipped[def.id]) {
        const slot = EQ ? EQ.slotOf(def) : null;
        if (slot && EQ.meetsReq(def, RS.Skills.level)) canQuickEquip = true;
        else if (isUsableConsumable(def) && (!cur.meds[0] || !cur.meds[1])) canQuickEquip = true;
      }
      const tLv = (EQ && EQ.temperLevel) ? EQ.temperLevel(def.id) : 0;
      const short = def.short || def.name;
      const sockBadge = RS.Sockets ? RS.Sockets.socketPipsHtml(def, true) : '';
      h += '<div class="' + cls + (tLv > 0 ? ' tempered' : '') + '" role="button" tabindex="0" data-item="' + def.id + '" aria-label="' + def.name + (tLv > 0 ? ' +' + tLv : '') + (locked ? ' — skill requirement not met' : '') + '">' +
        (sockBadge ? '<span class="rs-cell-badge">' + sockBadge + '</span>' : '') +
        '<span class="sc-ico">' + Items.icon(def.id) + '</span>' +
        '<span class="sc-name">' + short + '</span>' +
        '<span class="sc-count">×' + st.count + '</span>' +
        (tLv > 0 ? '<span class="sc-temper" title="Tempered +' + tLv + '">+' + tLv + '</span>' : '') +
        (equipped[def.id] ? '<span class="sc-eq" title="Equipped">' + RS.Icons.svg('check') + '</span>' : '') +
        (locked ? '<span class="sc-lock">' + RS.Icons.svg('lock') + (lockBadge ? '<em>' + lockBadge + '</em>' : '') + '</span>' : '') +
        (canQuickEquip ? '<button class="sc-qeq" type="button" data-quick-equip="' + def.id + '" title="Quick equip ' + def.name + '" aria-label="Quick equip ' + def.name + '">EQUIP</button>' : '') +
      '</div>';
    }
    el.stashGrid.innerHTML = h;
    if (RS.Sockets && RS.Sockets.renderSageBanner) RS.Sockets.renderSageBanner(el.stashGrid);
    const none = shown === 0;
    el.stashEmpty.classList.toggle('hidden', !none);
    if (none) {
      el.stashEmpty.textContent = RS.Save.data.stash.length === 0
        ? 'BANK EMPTY — CLAIM AN EMERGENCY KIT TO SET OUT'
        : (state.search ? 'NO ITEMS MATCH "' + state.search.toUpperCase() + '"' : 'NO ITEMS IN THIS CATEGORY');
    }
    renderSalvageBar();
  }

  function renderSalvageBar() {
    if (!RS.Crafting || !RS.Crafting.bulkSalvagePreview) return;
    const dupes = RS.Crafting.bulkSalvagePreview('duplicates');
    const lower = RS.Crafting.bulkSalvagePreview('lower-tier');
    if (el.stashDupesN) el.stashDupesN.textContent = String(dupes.itemCount);
    if (el.stashLowerN) el.stashLowerN.textContent = String(lower.itemCount);
    if (el.stashSalvageDupes) {
      el.stashSalvageDupes.disabled = dupes.itemCount <= 0;
      el.stashSalvageDupes.classList.toggle('has-items', dupes.itemCount > 0);
    }
    if (el.stashSalvageLower) {
      el.stashSalvageLower.disabled = lower.itemCount <= 0;
      el.stashSalvageLower.classList.toggle('has-items', lower.itemCount > 0);
    }
    applySalvageConfirmLabels();
  }

  let salvageConfirmMode = null;
  let salvageConfirmTimer = null;
  let salvageConfirmScope = null; // immutable exact scope acknowledged at arm time
  function salvageBtnFor(mode) {
    return mode === 'duplicates' ? el.stashSalvageDupes : el.stashSalvageLower;
  }
  // Visible confirm label stays SHORT so it is fully readable inside the
  // fixed 844x390 bank buttons; the long payout string clipped mid-word in
  // the actual native capture. Full scope/payout details are exposed
  // accessibly via title + aria-label instead (no CSS change needed).
  function salvageConfirmLabel(prev) {
    return 'CONFIRM ' + prev.itemCount;
  }
  function salvageScopeDetails(mode, prev) {
    const parts = [];
    const mats = prev.materials || [];
    for (let i = 0; i < mats.length; i++) parts.push('+' + mats[i].count + ' ' + mats[i].name);
    if (prev.coins > 0) parts.push('+' + Items.fmtValue(prev.coins));
    return (mode === 'duplicates' ? 'Salvage duplicate gear' : 'Salvage unequipped lower-tier gear') +
      ' (' + prev.itemCount + ' items' + (parts.length ? ': ' + parts.join(', ') : '') + ') — tap again to confirm';
  }
  function applySalvageConfirmLabels() {
    ['duplicates', 'lower-tier'].forEach(function (mode) {
      const btn = salvageBtnFor(mode);
      if (!btn) return;
      const prev = RS.Crafting.bulkSalvagePreview ? RS.Crafting.bulkSalvagePreview(mode) : null;
      const confirming = salvageConfirmMode === mode && validSalvagePreview(prev, mode) && prev.itemCount > 0;
      btn.classList.toggle('confirming', confirming);
      if (confirming) {
        btn.textContent = salvageConfirmLabel(prev);
        if (btn.__salvBaseTitle === undefined) btn.__salvBaseTitle = btn.title || '';
        const details = salvageScopeDetails(mode, prev);
        btn.title = details;
        if (btn.setAttribute) btn.setAttribute('aria-label', details);
      } else {
        if (btn.__salvBaseTitle !== undefined) { btn.title = btn.__salvBaseTitle; delete btn.__salvBaseTitle; }
        if (btn.removeAttribute) btn.removeAttribute('aria-label');
        if (!btn.querySelector('.ssb-n')) {
        const n = validSalvagePreview(prev, mode) ? prev.itemCount : 0;
        btn.innerHTML = (mode === 'duplicates' ? 'SALVAGE DUPLICATES ' : 'SALVAGE LOWER-TIER ') +
          '<span class="ssb-n" id="' + (mode === 'duplicates' ? 'stash-dupes-n' : 'stash-lower-n') + '">' +
          n + '</span>';
        if (mode === 'duplicates') el.stashDupesN = btn.querySelector('.ssb-n');
        else el.stashLowerN = btn.querySelector('.ssb-n');
        }
      }
    });
  }
  // Exact-scope trust gate: a preview only authorizes arming/committing when
  // it carries real, complete identity data. Absent, malformed, incomplete or
  // contradictory previews must fail closed — never arm, never compare two
  // empty scope keys, never fall through to a direct bulkSalvage commit.
  // Complete identity means the provider attests the requested mode, reports
  // success for a nonempty list, and every entry id/count is unique, real,
  // bank-backed by spares, and sums exactly to itemCount. A truncated or
  // fake preview (e.g. entries total < itemCount) yields zero mutation.
  // NOTE: shape-valid but incomplete previews are still caught at commit:
  // Crafting re-computes the real eligible set and requires the acknowledged
  // scope to match it exactly before any removal.
  function validSalvagePreview(prev, mode) {
    if (!prev || typeof prev !== 'object') return false;
    if (typeof mode !== 'string' || prev.mode !== mode) return false;
    if (!Array.isArray(prev.entries)) return false;
    if (typeof prev.itemCount !== 'number' || !Number.isSafeInteger(prev.itemCount) || prev.itemCount < 0) return false;
    if (typeof prev.uniqueCount !== 'number' || !Number.isSafeInteger(prev.uniqueCount) || prev.uniqueCount < 0) return false;
    if (prev.uniqueCount !== prev.entries.length) return false;
    if (prev.itemCount === 0) return prev.entries.length === 0;
    if (prev.ok !== true) return false;
    const seen = Object.create(null);
    let total = 0;
    for (let i = 0; i < prev.entries.length; i++) {
      const e = prev.entries[i];
      if (!e || typeof e !== 'object') return false;
      if (typeof e.id !== 'string' || !e.id) return false;
      if (e.id === '__proto__' || e.id === 'constructor' || e.id === 'prototype') return false;
      if (Object.prototype.hasOwnProperty.call(seen, e.id)) return false;
      seen[e.id] = true;
      if (RS.ITEMS && !Object.prototype.hasOwnProperty.call(RS.ITEMS, e.id)) return false;
      if (typeof e.count !== 'number' || !Number.isSafeInteger(e.count) || e.count < 1) return false;
      if (RS.Save) {
        const have = RS.Save.spareCount ? RS.Save.spareCount(e.id)
          : (RS.Save.stashCount ? RS.Save.stashCount(e.id) : 0);
        if (!Number.isSafeInteger(have) || have < e.count) return false;
      }
      total += e.count;
      if (total > prev.itemCount) return false;
    }
    return total === prev.itemCount;
  }
  // Immutable canonical scope snapshot of an acknowledged preview.
  function salvageScopeFrom(prev, mode) {
    const scope = {
      mode: mode,
      itemCount: prev.itemCount,
      uniqueCount: prev.uniqueCount,
      entries: prev.entries.map(function (e) { return { id: e.id, count: e.count }; }),
    };
    scope.entries.forEach(function (e) { Object.freeze(e); });
    return Object.freeze(scope);
  }
  function salvageScopeKey(scope) {
    const parts = scope.entries.map(function (e) { return e.id + ':' + e.count; }).sort();
    return scope.mode + '|' + scope.itemCount + '|' + scope.uniqueCount + '|' + parts.join(',');
  }
  function clearSalvageConfirm() {
    if (salvageConfirmTimer) { clearTimeout(salvageConfirmTimer); salvageConfirmTimer = null; }
    salvageConfirmMode = null;
    salvageConfirmScope = null;
    applySalvageConfirmLabels();
  }

  function fmtSalvageToast(prefix, res) {
    const parts = [];
    const mats = res.materials || res.items || [];
    for (let i = 0; i < Math.min(mats.length, 4); i++) {
      parts.push('+' + mats[i].count + ' ' + mats[i].name);
    }
    if (mats.length > 4) parts.push('+' + (mats.length - 4) + ' more');
    if (res.coins > 0) parts.push('+' + Items.fmtValue(res.coins));
    if (res.xp > 0) parts.push('+' + res.xp + ' XP');
    return prefix + ': ' + parts.join(', ');
  }

  function doBulkSalvage(mode) {
    if (!RS.Crafting || !RS.Crafting.bulkSalvage) return;
    const preview = RS.Crafting.bulkSalvagePreview ? RS.Crafting.bulkSalvagePreview(mode) : null;
    if (!validSalvagePreview(preview, mode)) {
      // Exact identity unavailable (missing/malformed/incomplete/contradictory
      // preview): fail closed. Disarm any stale confirmation and reannounce a
      // safe unavailable status. Zero mutation — no arm, no compare, no commit.
      clearSalvageConfirm();
      if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
      showCampToast('Salvage unavailable — confirmable scope could not be read.', 'warn');
      return;
    }
    if (preview.itemCount <= 0) {
      clearSalvageConfirm();
      RS.Audio.deny();
      showCampToast(mode === 'duplicates' ? 'No duplicate spare gear to salvage.' : 'No unequipped lower-tier gear to salvage.', 'warn');
      return;
    }
    if (salvageConfirmMode !== mode || !salvageConfirmScope) {
      // First tap: bind the immutable exact acknowledged scope, then arm.
      if (salvageConfirmTimer) clearTimeout(salvageConfirmTimer);
      salvageConfirmMode = mode;
      salvageConfirmScope = salvageScopeFrom(preview, mode);
      applySalvageConfirmLabels();
      RS.Audio.click();
      salvageConfirmTimer = setTimeout(clearSalvageConfirm, 4000);
      return;
    }
    // Second tap: the live scope must still equal the acknowledged one. On
    // any drift, disarm and reannounce — never commit the stale scope.
    // Crafting re-checks the scope against the real eligible set independently.
    if (salvageScopeKey(salvageScopeFrom(preview, mode)) !== salvageScopeKey(salvageConfirmScope)) {
      clearSalvageConfirm();
      RS.Audio.deny();
      showCampToast('Salvage scope changed — confirm again.', 'warn');
      return;
    }
    const confirmedScope = salvageConfirmScope;
    clearSalvageConfirm();
    const res = RS.Crafting.bulkSalvage(mode, confirmedScope);
    if (!res.ok) {
      RS.Audio.deny();
      // The Crafting exact-scope gate denied atomically (drift/forgery raced
      // in since this tap's preview): reannounce instead of claiming emptiness.
      showCampToast(/scope/i.test(res.reason || '')
        ? 'Salvage scope changed — confirm again.'
        : (mode === 'duplicates' ? 'No duplicate spare gear to salvage.' : 'No unequipped lower-tier gear to salvage.'), 'warn');
      return;
    }
    if (RS.Audio.craftDone) RS.Audio.craftDone(); else RS.Audio.click();
    const label = 'Salvaged ' + res.itemCount + (res.itemCount === 1 ? ' item' : ' items');
    showCampToast(fmtSalvageToast(label, res), 'ok', true);
    if (state.selected && RS.Save.stashCount(state.selected) <= 0) closeDetail();
    renderAll();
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
    const eff = (EQ && EQ.effectiveDef) ? EQ.effectiveDef(def) : def;
    const tLv = eff.temper || 0;
    if (tLv > 0 && EQ && EQ.TEMPER_LABELS) rarTxt += ' · ' + EQ.TEMPER_LABELS[tLv].toUpperCase() + ' +' + tLv;
    el.detailRarity.textContent = rarTxt;
    el.detailRarity.style.color = rc.color;
    el.detailName.textContent = eff.name;
    el.detailSub.textContent = Items.summary(eff);
    el.detailDesc.textContent = def.desc || '';

    let sh = '';
    const rows = Items.stats(eff);
    for (let i = 0; i < rows.length; i++) {
      sh += '<div class="ds-stat"><span>' + rows[i][0] + '</span><strong>' + rows[i][1] + '</strong></div>';
    }
    el.detailStats.innerHTML = sh;

    // Side-by-side comparison against what is worn in this slot
    if (el.detailCompare) {
      let ch = '';
      if (slot && EQ) {
        const cmp = EQ.compare(def, slot, cur.gear, RS.Skills.level, { ammoCount: cur.ammoCount });
        ch += '<div class="lo-row-label">VS WORN ' + EQ.slotLabel(slot).toUpperCase() + ' <span>' + (cmp.current ? cmp.current.name : 'slot empty') + '</span></div>';
        ch += reqHtml(cmp.reqRows, true);
        ch += compareRowsHtml(cmp, true);
        ch += setNotesHtml(cmp, true);
      }
      el.detailCompare.innerHTML = ch;
      el.detailCompare.classList.toggle('hidden', !ch);
    }

    const alchVal = (RS.Alchemy && RS.Alchemy.alchValue) ? RS.Alchemy.alchValue(def) : 0;
    el.detailMeta.innerHTML =
      '<span>In bank <strong>×' + count + '</strong></span>' +
      '<span>Value <strong>' + Items.fmtValue(eff.value) + '</strong> each</span>' +
      (alchVal > 0 ? '<span class="dm-alch">High Alch <strong>' + Items.fmtValue(alchVal) + '</strong></span>' : '<span>Total <strong>' + Items.fmtValue(eff.value * count) + '</strong></span>') +
      '<span>Weight <strong>' + Items.fmtWeight(def.weight) + '</strong></span>';

    const salvPrev = (RS.Crafting && RS.Crafting.isSalvageable && RS.Crafting.isSalvageable(def))
      ? RS.Crafting.salvagePreview(def.id, 1)
      : null;
    if (el.detailSalvage) {
      if (salvPrev && salvPrev.ok) {
        let svh = '<div class="dsalv-head"><span>SALVAGE YIELD (PER ITEM)</span><em>+' + salvPrev.salvXp + ' Salvaging · +' + salvPrev.stationXp + ' ' + salvPrev.stationSkillName + ' XP</em></div><div class="dsalv-chips">';
        for (let i = 0; i < salvPrev.items.length; i++) {
          const m = salvPrev.items[i];
          svh += '<span class="dsalv-chip"><span class="dsalv-ico">' + Items.icon(m.id) + '</span>' + m.name + ' <strong>×' + m.count + '</strong></span>';
        }
        if (salvPrev.coins > 0) {
          svh += '<span class="dsalv-chip coin"><span class="dsalv-ico">' + Items.icon('coins') + '</span><strong>' + Items.fmtValue(salvPrev.coins) + '</strong></span>';
        }
        svh += '</div>';
        el.detailSalvage.innerHTML = svh;
        el.detailSalvage.classList.remove('hidden');
      } else {
        el.detailSalvage.innerHTML = '';
        el.detailSalvage.classList.add('hidden');
      }
    }

    let ah = '';
    if (slot && EQ) {
      const ammoQty = Math.min(count, def.maxStack || 99);
      let label = on ? 'Unequip ' + EQ.slotLabel(slot).toLowerCase() : 'Equip ' + EQ.slotLabel(slot).toLowerCase();
      if (!on && slot === 'ammo') label = 'Equip ammo ×' + ammoQty;
      const lockLbl = (!on && !reqOk && EQ.lockBadgeText) ? EQ.lockBadgeText(def, RS.Skills.level) : '';
      if (!on && !reqOk) label = lockLbl ? ('Requires ' + lockLbl) : 'Requirement not met';
      ah += '<button class="btn ' + (!on && !reqOk ? 'btn-locked' : 'btn-primary') + ' btn-sm" type="button" data-detail-act="' + (on ? 'unequip-gear' : 'equip-gear') + '" data-slot="' + slot + '" data-item="' + def.id + '">' + label + '</button>';
    } else if (def.xpLamp) {
      ah += '<button class="btn btn-primary btn-sm" type="button" data-detail-act="rub-lamp" data-item="' + def.id + '">Rub Lamp (+' + def.xpLamp + ' XP)</button>';
    } else if (isUsableConsumable(def)) {
      const free = !cur.meds[0] || !cur.meds[1];
      const reservedN = (cur.meds[0] === def.id ? 1 : 0) + (cur.meds[1] === def.id ? 1 : 0);
      const used = reservedN > 0;
      const spare = count - reservedN;
      if (free && spare > 0) {
        ah += '<button class="btn btn-primary btn-sm" type="button" data-detail-act="add-med" data-item="' + def.id + '">Equip potion</button>';
      }
      if (used) {
        ah += '<button class="btn btn-ghost btn-sm" type="button" data-detail-act="remove-med" data-item="' + def.id + '">Remove from loadout</button>';
      }
      if (!used && !free) {
        ah += '<button class="btn btn-ghost btn-sm" type="button" disabled>Potion slots full</button>';
      } else if (!used && spare <= 0) {
        ah += '<button class="btn btn-ghost btn-sm" type="button" disabled>All potions already reserved</button>';
      }
    }
    if (salvPrev && salvPrev.ok) {
      const spare = RS.Save.spareCount ? RS.Save.spareCount(def.id) : (on ? count - 1 : count);
      if (spare > 0) {
        ah += '<button class="btn btn-salvage btn-sm" type="button" data-detail-act="salvage-one" data-item="' + def.id + '">Salvage ×1</button>';
        if (spare > 1) {
          ah += '<button class="btn btn-salvage btn-sm" type="button" data-detail-act="salvage-spares" data-item="' + def.id + '">Salvage ×' + spare + ' spares</button>';
        }
      } else {
        ah += '<button class="btn btn-ghost btn-sm" type="button" disabled title="Unequip before salvaging">Equipped (protected)</button>';
      }
    }
    if (RS.Crafting && RS.Crafting.isTemperable && RS.Crafting.isTemperable(def) && tLv < 3) {
      ah += '<button class="btn btn-forge btn-sm" type="button" data-detail-act="open-forge" data-item="' + def.id + '">Temper +' + (tLv + 1) + ' at Forge</button>';
    }
    if (RS.Alchemy && RS.Alchemy.checkAlchHome && alchVal > 0) {
      const chk = RS.Alchemy.checkAlchHome(def.id);
      ah += '<button class="btn btn-alch btn-sm" type="button" data-detail-act="high-alch" data-item="' + def.id + '"' + (chk.ok ? '' : ' disabled title="' + chk.reason + '"') + '>High Alch (+' + Items.fmtValue(alchVal) + ')</button>';
      if (chk.ok && chk.maxCasts > 1) {
        const batchN = Math.min(5, chk.maxCasts);
        ah += '<button class="btn btn-ghost btn-sm" type="button" data-detail-act="high-alch-batch" data-item="' + def.id + '">Alch ×' + batchN + '</button>';
      }
    }
    if (RS.Alchemy && RS.Alchemy.openItemWiki) {
      ah += '<button class="btn btn-ghost btn-sm" type="button" data-detail-act="open-wiki" data-item="' + def.id + '">Wiki / Drops</button>';
    }
    ah += '<button class="btn btn-ghost btn-sm" type="button" data-detail-act="close-detail" data-item="' + def.id + '">Close</button>';
    el.detailActions.innerHTML = ah;
    if (RS.Sockets && RS.Sockets.renderDetailExtra) RS.Sockets.renderDetailExtra(def, el.detail);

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
    if (act === 'open-forge') {
      closeDetail();
      state.craftStation = 'forge';
      setTab('craft');
      if (el.craftScroll) el.craftScroll.scrollTop = 0;
      renderCraft();
      return;
    }
    if (act === 'salvage-one' || act === 'salvage-spares') {
      if (!RS.Crafting || !RS.Crafting.salvage) return;
      const qty = act === 'salvage-spares' ? (RS.Save.spareCount ? RS.Save.spareCount(id) : 1) : 1;
      const res = RS.Crafting.salvage(id, qty);
      if (!res.ok) {
        RS.Audio.deny();
        showCampToast(res.reason || 'Cannot salvage item', 'warn');
        return;
      }
      if (RS.Audio.craftDone) RS.Audio.craftDone(); else RS.Audio.click();
      const prefix = 'Salvaged ' + (res.def ? res.def.name : id) + (res.salvagedCount > 1 ? ' ×' + res.salvagedCount : '');
      showCampToast(fmtSalvageToast(prefix, res), 'ok');
      renderAll();
      if (RS.Save.stashCount(id) > 0) openDetail(id);
      else closeDetail();
      return;
    }
    if (act === 'open-wiki') {
      if (RS.Alchemy && RS.Alchemy.openItemWiki) RS.Alchemy.openItemWiki(id);
      return;
    }
    if (act === 'high-alch' || act === 'high-alch-batch') {
      if (!RS.Alchemy || !RS.Alchemy.castHomeAlch) return;
      const res = RS.Alchemy.castHomeAlch(id, act === 'high-alch-batch' ? 5 : 1);
      if (!res.ok) {
        RS.Audio.deny();
        showCampToast(res.msg || 'Cannot High Alch', 'warn');
        return;
      }
      showCampToast('High Alched ' + res.itemName + (res.count > 1 ? ' ×' + res.count : '') + ' → +' + Items.fmtValue(res.coins) + ' (+' + res.xp + ' Magic XP)', 'ok');
      renderAll();
      if (RS.Save.stashCount(id) > 0) openDetail(id);
      else closeDetail();
      return;
    }
    if (act === 'rub-lamp') { closeDetail(); openHubModal('lamp', { lampId: id }); return; }
    const cur = lo();
    if (act === 'equip-gear') {
      if (!slot || !RS.Equipment || !RS.ITEMS[id]) return;
      const def = RS.ITEMS[id];
      if (!RS.Equipment.meetsReq(def, RS.Skills.level)) { RS.Audio.deny(); return; }
      cur.gear[slot] = id;
      if (slot === 'ammo') cur.ammoCount = Math.min(RS.Save.stashCount(id), def.maxStack || 99);
    } else if (act === 'unequip-gear') {
      if (!slot) return;
      cur.gear[slot] = null;
      if (slot === 'ammo') cur.ammoCount = 0;
    } else if (act === 'add-med') {
      const reservedN = (cur.meds[0] === id ? 1 : 0) + (cur.meds[1] === id ? 1 : 0);
      const target = !cur.meds[0] ? 0 : (!cur.meds[1] ? 1 : -1);
      if (target < 0 || RS.Save.stashCount(id) - reservedN <= 0) {
        RS.Audio.deny();
        showCampToast(reservedN > 0 ? 'All of these potions are already reserved' : 'No potions left in the bank', 'warn');
        return;
      }
      cur.meds[target] = id;
    } else if (act === 'remove-med') {
      if (cur.meds[1] === id) cur.meds[1] = null;
      else if (cur.meds[0] === id) cur.meds[0] = null;
    } else return;
    if (!commitSelection(cur)) return saveFailed();
    RS.Audio.equip();
    const keepSelected = id;
    renderAll();
    if (keepSelected && RS.Save.stashCount(keepSelected) > 0) openDetail(keepSelected);
    else closeDetail();
  }

  // ---------------------------------------------------------------- crafting
  // Missing-ingredient source affordance: only when the ingredient already has
  // an item definition and a legitimate existing acquisition path (bestiary
  // drops, chest tables or an existing recipe). Returns the ingredient id or null.
  function craftSourceIngredient(ing) {
    if (!ing || ing.ok || !ing.def || !ing.id) return null;
    const A = RS.Alchemy;
    if (!A || typeof A.getItemSources !== 'function') return null;
    const src = A.getItemSources(ing.id);
    if (!src) return null;
    const n = (src.monsters ? src.monsters.length : 0) +
      (src.chests ? src.chests.length : 0) +
      (src.recipes ? src.recipes.length : 0);
    return n > 0 ? ing.id : null;
  }

  // Delegated source button: recheck the live Home craft context before opening.
  // Opens the existing item-detail modal (bestiary items) in place; it must not
  // switch the Home tab, spend anything or touch Save.
  function openCraftSource(btn) {
    if (!isOpen() || state.tab !== 'craft') return;
    if (!el.craftList || !btn || !el.craftList.contains(btn)) return;
    const parent = btn.closest('[data-recipe]');
    if (!parent || !el.craftList.contains(parent)) return;
    const C = RS.Crafting;
    if (!C || typeof C.get !== 'function' || typeof C.check !== 'function') return;
    const r = C.get(parent.getAttribute('data-recipe'));
    if (!r) return;
    const id = btn.getAttribute('data-craft-source');
    if (!id) return;
    const c = C.check(r);
    let stillShort = false;
    for (let i = 0; i < c.lacking.length; i++) {
      if (c.lacking[i].id === id && c.lacking[i].def) { stillShort = true; break; }
    }
    if (!stillShort) return;
    if (RS.Alchemy && typeof RS.Alchemy.openBestiaryModal === 'function') {
      RS.Audio.click();
      RS.Alchemy.openBestiaryModal({ itemId: id });
    }
  }

  // Mk II effective comparison (read-only presentation only): for an exact
  // ready Mk II recipe whose base copy is worn in the real slot with a native
  // spare available, show what the crafted output will actually do versus the
  // worn effective base, using the real EQ.compare authority. Crafting consumes
  // only the spare copy; the equipped base stays and its paid investment does
  // not transfer (existing investment on the output ID is honored). Never
  // mutates Save or storage.
  function mk2EffectiveCompareHtml(r, c, def) {
    const C = RS.Crafting, EQ = RS.Equipment, S = RS.Save;
    if (!r || !r.base || !c || !c.ok || !def) return '';
    if (!C || !EQ || !S || !RS.Skills) return '';
    if (typeof EQ.slotOf !== 'function' || typeof EQ.compare !== 'function') return '';
    if (typeof S.spareCount !== 'function' || typeof S.validateLoadout !== 'function') return '';
    const slot = EQ.slotOf(def);
    if (!slot) return '';
    if ((S.spareCount(r.base) || 0) < 1) return '';
    const cur = S.validateLoadout(false);
    if (!cur || !cur.gear || cur.gear[slot] !== r.base) return '';
    const cmp = EQ.compare(def, slot, cur.gear, RS.Skills.level, { ammoCount: cur.ammoCount });
    if (!cmp || !cmp.rows) return '';
    const keep = { damage: 1, fireRate: 1, manaCost: 1, manaPool: 1, reach: 1 };
    const rows = [];
    for (let i = 0; i < cmp.rows.length; i++) {
      if (keep[cmp.rows[i].key]) rows.push(cmp.rows[i]);
    }
    if (!rows.length) return '';
    const baseName = (RS.ITEMS[r.base] && RS.ITEMS[r.base].name) || r.base;
    let h = '<section class="rc-mk2" style="grid-area:compare;min-width:0;margin:6px 0" data-mk2-compare="' + r.id + '">';
    h += '<div class="rc-mk2-h" style="font:700 12px/1.3 var(--mono);letter-spacing:.05em;color:#ffe0a1;text-transform:uppercase">Effective output vs worn ' + baseName + '</div>';
    h += '<div class="ds-compare-rows" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:4px">';
    for (let i = 0; i < rows.length; i++) {
      const x = rows[i];
      h += '<div class="ds-cmp ' + x.tone + '" data-mk2-stat="' + x.key + '">' +
        '<span class="ds-cmp-lbl" style="font:600 12px/1.35 var(--sans);color:#ffe0a1;white-space:normal;overflow-wrap:anywhere">' + x.label + '</span>' +
        '<span class="ds-cmp-ba" style="font-size:12px;color:#fff2d6;white-space:normal">' + x.before + ' → ' + x.after + '</span>' +
        '<strong class="ds-cmp-d" style="font-size:12px">' + x.deltaStr + '</strong>' +
      '</div>';
    }
    h += '</div>';
    let t = 0, e = 0;
    if (typeof S.getTemper === 'function') t = S.getTemper(r.out) || 0;
    if (typeof S.getEnchantLevel === 'function') e = S.getEnchantLevel(r.out) || 0;
    let outCtx = '';
    if (t > 0 || e > 0) {
      const parts = [];
      if (t > 0) parts.push('Temper +' + t);
      if (e > 0) parts.push('Enchant +' + e);
      outCtx = ' Output already invested: ' + parts.join(' · ') + ' — honored on the new output.';
    }
    h += '<div class="rc-mk2-note" style="margin-top:4px;font:600 12px/1.4 var(--sans);color:#e1eaf4">Uses a spare copy — the equipped base stays worn and its investment does not transfer.' + outCtx + '</div>';
    h += '</section>';
    return h;
  }

  // Regional expedition identity (#671): a targeted alternative recipe is
  // natively marked by a landmark discovery gate PLUS a truthful regional
  // source hint. Derive the compact "EXPEDITION · <region>" header purely
  // from those native fields (never recipe IDs), so ordinary recipes can
  // never inherit it and no magic IDs are invented. The region name comes
  // from the native discoverHint ("Discover the … landmark in the <Region>
  // to unlock"); if that shape is ever absent we degrade to no header.
  function expeditionRegionLabel(r) {
    if (!r || !r.discovery || !r.discoverHint || !r.lackHint) return '';
    const m = /\blandmark in the (.+?) to unlock\b/i.exec(r.discoverHint);
    return m ? m[1] : '';
  }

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

    const expRegion = expeditionRegionLabel(r);
    const kicker = (expRegion ? 'EXPEDITION · ' + escHub(expRegion) + ' · ' : '') +
      Items.catLabel(def).toUpperCase() + ' · ' + rc.name.toUpperCase() +
      (r.reforge ? ' · SPARE GEAR REFORGE' : (r.base ? ' · MK II UPGRADE' : ''));
    // Landscape assigns the footer to the top right. Give the comparison
    // and action consecutive full-width rows, matching normal block flow.
    const mk2Cmp = mk2EffectiveCompareHtml(r, c, def);
    const layout = mk2Cmp
      ? ` style="grid-template-areas:'head ings ings' 'head reqs reqs' 'head stats stats'
          'compare compare compare' 'foot foot foot' 'reason reason reason' 'done done done'"`
      : '';
    let h = '<article class="' + cls + '" data-recipe="' + r.id + '"' + layout + '>' +
      '<div class="rc-head">' +
        '<div class="rc-ico">' + Items.icon(def.id) + '</div>' +
        '<div class="rc-title">' +
          '<div class="rc-kicker">' + kicker + '</div>' +
          '<div class="rc-name">' + def.name + (r.count > 1 ? ' <span class="rc-qty">×' + r.count + '</span>' : '') + '</div>' +
          '<div class="rc-desc">' + (r.reforge && RS.ITEMS[r.base]
            ? 'Reforge a spare, unmodified ' + RS.ITEMS[r.base].name + ' into a ' + def.name + '. Equipped or affixed copies are never consumed. '
            : (r.base && RS.ITEMS[r.base] ? 'Rebuilds your ' + RS.ITEMS[r.base].name + ' into a Mk II variant. ' : '')) + (def.desc || '') + '</div>' +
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
      // Honest equip gate, scoped to the Runed Mace output only (ordinary
      // and spare-reforge recipes). Crafting stays craft-eligible while the
      // true native gear requirement is higher; the number/label below are
      // read live from Equipment.requirements on the canonical output item
      // (Items markGear), never duplicated here, and stay visible even when
      // the craft button is locked.
      if (def.id === 'mace' && RS.Equipment && RS.Equipment.requirements) {
        const eqRows = RS.Equipment.requirements(def, RS.Skills.level);
        for (let i = 0; i < eqRows.length; i++) {
          h += '<span class="rc-req rc-equip" style="color:#ffd27a;border-color:rgba(255,205,112,.45);background:rgba(255,196,92,.08)"' +
            ' aria-label="Equip requires ' + eqRows[i].label + ' level ' + eqRows[i].req + '">EQUIP: ' +
            eqRows[i].label.toUpperCase() + ' ' + eqRows[i].req + '</span>';
        }
      }
      h += '</div>';
    }

    // Ingredients with have / need counts
    h += '<div class="rc-ings">';
    for (let i = 0; i < c.ings.length; i++) {
      const ing = c.ings[i];
      const rar = ing.def ? ing.def.rarity : 'common';
      const srcId = craftSourceIngredient(ing);
      h += '<span class="ing r-' + rar + ' ' + (ing.ok ? 'ok' : 'lack') + '" title="' + ing.name + ' — have ' + ing.have + ', need ' + ing.need + '" aria-label="' + ing.name + ': have ' + ing.have + ', need ' + ing.need + '">' +
        '<span class="ing-ico">' + Items.icon(ing.id) + '</span>' +
        '<b>' + ing.name + '</b>' +
        '<span class="ing-count"><b>' + ing.have + '</b><i>/' + ing.need + '</i></span>' +
        (srcId ? '<button class="ing-src" type="button" data-craft-source="' + srcId + '" aria-label="Find where to obtain ' + ing.name + '">SOURCE</button>' : '') +
      '</span>';
    }
    h += '</div>';

    h += mk2Cmp;

    // Craft buttons (1x + quick-repeat / batch for consumables, runes, bars)
    const prim = C.primarySkill ? C.primarySkill(r) : (r.skill || 'crafting');
    const primName = (RS.SKILLS && RS.SKILLS[prim] ? RS.SKILLS[prim].name : prim).toUpperCase();
    let btns = '';
    if (c.ok && r.batch && c.maxCount >= 2) {
      if (c.maxCount >= 5) {
        btns += '<button class="rc-btn rc-btn-batch" type="button" data-craft="' + r.id + '" data-times="5" title="Craft 5 batches">×5</button>';
      }
      btns += '<button class="rc-btn rc-btn-batch" type="button" data-craft="' + r.id + '" data-times="' + c.maxCount + '" title="Craft all available (' + c.maxCount + ')">ALL (' + c.maxCount + ')</button>';
    }
    btns += '<button class="rc-btn" type="button" data-craft="' + r.id + '" data-times="1"' + (c.ok ? '' : ' disabled aria-disabled="true" data-reason="' + c.reason + '"') + '>CRAFT</button>';

    h += '<div class="rc-foot">' +
      '<span class="rc-xp">+' + r.xp + ' <span>' + primName + ' XP</span></span>' +
      '<div class="rc-btns">' + btns + '</div>' +
    '</div>';
    if (!c.ok) {
      h += '<div class="rc-reason">' + RS.Icons.svg('lock') + '<span>' + c.reason + '</span></div>';
    } else if (expRegion && r.lackHint) {
      // Ready regional route: keep the truthful native source hint visible
      // at the point of decision. When locked/short the same hint is
      // already carried by c.reason above, so never duplicate it here.
      h += '<div class="rc-reason" style="color:#9ed8a5"><span>SOURCE · ' + escHub(r.lackHint) + '</span></div>';
    }
    if (isCrafted) {
      h += '<div class="rc-done">' + RS.Icons.svg('check') + '<span>Crafted ' + def.name + ' ×' + state.crafted.count + '</span></div>';
    }
    h += '</article>';
    return h;
  }

  function renderCraftStations() {
    if (!el.craftStations || !RS.Crafting) return;
    const totalReady = RS.Crafting.countCraftable('all');
    let h = '<button class="station-tab' + (state.craftStation === 'all' ? ' active' : '') + '" type="button" role="tab" data-station="all">ALL <span class="st-n' + (totalReady > 0 ? ' has' : '') + '">' + totalReady + '</span></button>';
    const order = RS.Crafting.CAT_ORDER || [];
    for (let i = 0; i < order.length; i++) {
      const cid = order[i];
      const cat = RS.Crafting.CATS[cid];
      const cnt = RS.Crafting.countByCat(cid);
      const active = state.craftStation === cid;
      h += '<button class="station-tab' + (active ? ' active' : '') + '" type="button" role="tab" data-station="' + cid + '">' +
        (cat.short || cat.name).toUpperCase() +
        ' <span class="st-n' + (cnt.ready > 0 ? ' has' : '') + '">' + cnt.ready + '</span></button>';
    }
    const forgeReady = RS.Crafting.countTemperable ? RS.Crafting.countTemperable() : 0;
    h += '<button class="station-tab station-forge' + (state.craftStation === 'forge' ? ' active' : '') + '" type="button" role="tab" data-station="forge">FORGE / UPGRADE <span class="st-n' + (forgeReady > 0 ? ' has' : '') + '">' + forgeReady + '</span></button>';
    el.craftStations.innerHTML = h;

    if (el.craftReadyOnly) {
      const stationReady = state.craftStation === 'forge' ? forgeReady : RS.Crafting.countCraftable(state.craftStation);
      el.craftReadyOnly.classList.toggle('active', state.craftReadyOnly);
      el.craftReadyOnly.setAttribute('aria-pressed', state.craftReadyOnly ? 'true' : 'false');
      if (el.craftReadyCount) el.craftReadyCount.textContent = String(stationReady);
    }
  }

  function renderCraftHead() {
    if (!el.craftHead || !RS.Skills || !RS.Crafting) return;
    const craftableAll = RS.Crafting.countCraftable('all');
    const forgeReady = RS.Crafting.countTemperable ? RS.Crafting.countTemperable() : 0;
    if (el.craftTabCount) el.craftTabCount.textContent = '(' + (craftableAll + forgeReady) + ')';

    if (state.craftStation === 'forge') {
      const sSalv = RS.Skills.info('salvaging');
      const sSmith = RS.Skills.info('smithing');
      const sCraft = RS.Skills.info('crafting');
      const sRune = RS.Skills.info('runecrafting');
      const fpills = [sSalv, sSmith, sCraft, sRune];
      let fph = '<div class="ch-multi">';
      for (let i = 0; i < fpills.length; i++) {
        const s = fpills[i];
        fph += '<div class="ch-pill" style="--sc:' + s.color + '">' +
          '<span class="ch-pill-ico">' + RS.Icons.svg(s.icon) + '</span>' +
          '<div class="ch-pill-body">' +
            '<div class="ch-pill-top"><span>' + s.name.toUpperCase() + '</span><strong>LV ' + s.level + '</strong></div>' +
            '<div class="ch-bar"><div class="ch-fill" style="transform:scaleX(' + s.pct.toFixed(4) + ')"></div></div>' +
          '</div>' +
        '</div>';
      }
      fph += '</div>';
      el.craftHead.innerHTML = fph;
      if (el.craftLvTag) el.craftLvTag.innerHTML = 'FORGE <strong>' + forgeReady + '</strong> READY';
      return;
    }

    const cat = state.craftStation !== 'all' ? RS.Crafting.CATS[state.craftStation] : null;
    if (cat) {
      const skId = cat.skill || 'crafting';
      const info = RS.Skills.info(skId);
      const stationReady = RS.Crafting.countCraftable(state.craftStation);
      const curText = info.maxed
        ? RS.Skills.fmtXp(info.xp) + ' XP · MAX'
        : RS.Skills.fmtXp(info.xp) + ' / ' + RS.Skills.fmtXp(info.xpForNext) + ' XP';
      const nextHtml = info.maxed
        ? '<div class="ch-next maxed">' + RS.Icons.svg('check') + '<span><strong>Mastered</strong> — every ' + info.name + ' unlock earned.</span></div>'
        : '<div class="ch-next">' + RS.Icons.svg('lock') + '<span><strong>Next at Lv ' + info.nextUnlock.level + ' · ' + info.nextUnlock.name + '</strong> — ' + info.nextUnlock.text + '</span></div>';
      el.craftHead.innerHTML =
        '<div class="ch-row">' +
          '<div class="ch-ico">' + RS.Icons.svg(info.icon) + '</div>' +
          '<div class="ch-main">' +
            '<div class="ch-title"><span>' + info.name.toUpperCase() + '</span><strong>LV ' + info.level + '</strong><em>' + stationReady + ' craftable now</em></div>' +
            '<div class="ch-bar"><div class="ch-fill" style="transform:scaleX(' + info.pct.toFixed(4) + ')"></div></div>' +
            '<div class="ch-xp"><span>' + curText + '</span><span>' + (info.maxed ? 'MAXED' : 'NEXT LV ' + (info.level + 1)) + '</span></div>' +
          '</div>' +
        '</div>' + nextHtml;
      if (el.craftLvTag) el.craftLvTag.innerHTML = info.name.toUpperCase() + ' <strong>LV ' + info.level + '</strong>';
      return;
    }

    // Overview across all 3 crafting skills
    const sSmith = RS.Skills.info('smithing');
    const sCraft = RS.Skills.info('crafting');
    const sRune = RS.Skills.info('runecrafting');
    const sHerb = RS.Skills.info('herblore');
    const pills = [sSmith, sCraft, sRune, sHerb];
    let ph = '<div class="ch-multi">';
    for (let i = 0; i < pills.length; i++) {
      const s = pills[i];
      ph += '<div class="ch-pill" style="--sc:' + s.color + '">' +
        '<span class="ch-pill-ico">' + RS.Icons.svg(s.icon) + '</span>' +
        '<div class="ch-pill-body">' +
          '<div class="ch-pill-top"><span>' + s.name.toUpperCase() + '</span><strong>LV ' + s.level + '</strong></div>' +
          '<div class="ch-bar"><div class="ch-fill" style="transform:scaleX(' + s.pct.toFixed(4) + ')"></div></div>' +
        '</div>' +
      '</div>';
    }
    ph += '</div>';
    el.craftHead.innerHTML = ph;
    if (el.craftLvTag) el.craftLvTag.innerHTML = '<strong>' + craftableAll + '</strong> READY';
  }

  function forgeCardHtml(entry) {
    const p = entry.preview;
    const def = entry.def;
    const EQ = RS.Equipment;
    const effCur = (EQ && EQ.effectiveDef) ? EQ.effectiveDef(def, p.cur) : def;
    const rc = RS.RARITY[def.rarity] || RS.RARITY.common;
    const isJust = !!(state.crafted && state.crafted.id === 'temper:' + entry.id);
    let cls = 'recipe-card forge-card r-' + def.rarity;
    if (p.maxed) cls += ' maxed';
    else if (p.ok) cls += ' can';
    else cls += ' short';
    if (isJust) cls += ' crafted';

    let pips = '<span class="fc-pips">';
    for (let k = 1; k <= 3; k++) pips += '<i class="fc-pip' + (k <= p.cur ? ' on' : (k === p.next && !p.maxed ? ' next' : '')) + '">+' + k + '</i>';
    pips += '</span>';

    let dh = '';
    if (p.maxed) {
      dh = '<span class="rc-chip fc-max-chip"><strong>MASTERWORK +3</strong> MAXED</span>';
    } else {
      for (let i = 0; i < p.deltas.length; i++) {
        const d = p.deltas[i];
        dh += '<span class="rc-chip fc-delta"><span class="fc-delta-lbl">' + d.label.toUpperCase() + '</span> ' + d.before + ' → <strong>' + d.after + '</strong> <b class="fc-plus">' + d.delta + '</b></span>';
      }
    }

    let ih = '';
    for (let i = 0; i < p.inputs.length; i++) {
      const g = p.inputs[i];
      const qtyTxt = g.id === 'coins' ? (Items.fmtValue(g.have) + ' / ' + Items.fmtValue(g.need)) : (g.have + '/' + g.need);
      ih += '<span class="rc-ing ' + (g.ok ? 'ok' : 'miss') + '">' +
        '<span class="rc-ing-ico">' + Items.icon(g.id) + '</span>' +
        '<span class="rc-ing-name">' + g.name + '</span>' +
        '<span class="rc-ing-qty">' + qtyTxt + '</span>' +
      '</span>';
    }

    let slotKey = entry.slot || (def && EQ && EQ.slotOf ? EQ.slotOf(def) : null);
    if (slotKey === 'feet' || (def && def.slot === 'feet')) slotKey = 'boots';
    const slotLbl = slotKey && EQ ? EQ.slotLabel(slotKey).toUpperCase() : 'GEAR';
    let act = '';
    if (p.maxed) {
      act = '<button class="btn btn-ghost btn-sm rc-btn" type="button" disabled>MAX +3</button>';
    } else {
      act = '<button class="btn ' + (p.ok ? 'btn-primary' : 'btn-ghost') + ' btn-sm rc-btn" type="button" data-temper="' + entry.id + '"' + (p.ok ? '' : ' disabled') + '>' +
        (p.ok ? ('TEMPER +' + p.next) : (p.reason || 'LOCKED')) + '</button>';
    }

    return '<div class="' + cls + '" data-forge-item="' + entry.id + '">' +
      '<div class="rc-ico">' + Items.icon(def.id) + '</div>' +
      '<div class="rc-body">' +
        '<div class="rc-top">' +
          '<span class="rc-name" style="color:' + rc.color + '">' + effCur.name + '</span>' +
          (entry.equipped ? '<span class="fc-eq-tag">EQUIPPED</span>' : '') +
          '<span class="rc-cat">' + slotLbl + '</span>' +
          pips +
          (!p.maxed ? '<span class="rc-xp">+' + p.xp + ' ' + p.skillName + ' XP</span>' : '') +
        '</div>' +
        '<div class="rc-chips fc-deltas">' + dh + '</div>' +
        (ih ? '<div class="rc-ings">' + ih + '</div>' : '') +
      '</div>' +
      '<div class="rc-act">' + act + '</div>' +
    '</div>';
  }

  function clearCraftFeedback() {
    if (campToastOwner === 'craft') {
      clearTimeout(campToastTimer);
      campToastEl.classList.add('hidden');
      campToastOwner = null;
    }
    clearTimeout(craftToastT);
    if (el.craftToast) { el.craftToast.classList.add('hidden'); el.craftToast.classList.remove('out'); }
  }

  function doTemper(id) {
    if (!RS.Crafting || !RS.Crafting.temper) return;
    const res = RS.Crafting.temper(id);
    clearCraftFeedback();
    if (!res.ok) {
      RS.Audio.deny();
      showCampToast('Could not temper — ' + (res.reason || 'the save transaction was refused') + '. Nothing changed; try again.', 'warn', false, 'craft');
      return;
    }
    state.craftSeq += 1;
    const seq = state.craftSeq;
    state.crafted = { id: 'temper:' + id, out: id, count: 1, xp: res.xp, seq: seq };
    RS.Audio.craftStart();
    setTimeout(function () {
      if (RS.Audio && RS.Audio.craftDone) RS.Audio.craftDone();
    }, 280);
    renderAll();
    if (el.craftToast) {
      clearTimeout(craftToastT);
      el.craftToast.innerHTML =
        '<span class="ct-ico r-' + res.item.rarity + '">' + Items.icon(res.out) + '</span>' +
        '<div class="ct-txt"><strong>Tempered ' + res.item.name + ' (' + res.label + ')</strong>' +
        '<span>+' + res.xp + ' ' + res.skillName + ' XP · Stats upgraded</span></div>';
      el.craftToast.classList.remove('hidden', 'out');
      void el.craftToast.offsetWidth;
      craftToastT = setTimeout(function () {
        el.craftToast.classList.add('out');
        craftToastT = setTimeout(function () {
          el.craftToast.classList.add('hidden');
          el.craftToast.classList.remove('out');
        }, 320);
      }, 1800);
    }
    clearTimeout(craftClearT);
    craftClearT = setTimeout(function () {
      if (state.crafted && state.crafted.seq === seq) {
        state.crafted = null;
        if (isOpen()) renderCraft();
      }
    }, 1000);
  }

  function renderCraft() {
    if (!el.craftList || !RS.Crafting) return;
    const prevScroll = el.craftScroll ? el.craftScroll.scrollTop : 0;
    renderCraftHead();
    renderCraftStations();
    if (state.craftStation === 'forge') {
      const allCand = RS.Crafting.temperCandidates ? RS.Crafting.temperCandidates() : [];
      const eqList = [];
      const bankList = [];
      for (let i = 0; i < allCand.length; i++) {
        const c = allCand[i];
        if (state.craftReadyOnly && !c.preview.ok) continue;
        if (c.equipped) eqList.push(c); else bankList.push(c);
      }
      let fh = '';
      if (eqList.length) {
        const eqCan = eqList.filter(function (c) { return c.preview.ok; }).length;
        fh += '<section class="recipe-group" data-cat="forge-equipped" aria-label="Equipped Gear">' +
          '<div class="rg-head"><span class="rg-name">EQUIPPED LOADOUT GEAR</span><span class="rg-sub">Spend salvaged materials &amp; coins to temper gear up to +3</span><span class="rg-count">' + eqCan + '/' + eqList.length + ' ready</span></div>' +
          '<div class="recipe-cards">' + eqList.map(forgeCardHtml).join('') + '</div></section>';
      }
      if (bankList.length) {
        const bCan = bankList.filter(function (c) { return c.preview.ok; }).length;
        fh += '<section class="recipe-group" data-cat="forge-bank" aria-label="Banked Gear">' +
          '<div class="rg-head"><span class="rg-name">BANKED GEAR</span><span class="rg-sub">Upgrade spare weapons, armour &amp; accessories in your bank</span><span class="rg-count">' + bCan + '/' + bankList.length + ' ready</span></div>' +
          '<div class="recipe-cards">' + bankList.map(forgeCardHtml).join('') + '</div></section>';
      }
      if (!fh) {
        fh = '<div class="stash-empty">' + (state.craftReadyOnly ? 'NO GEAR READY TO TEMPER RIGHT NOW — SALVAGE SPARE LOOT IN THE BANK OR TOGGLE "CRAFTABLE NOW" OFF' : 'NO TEMPERABLE GEAR IN BANK') + '</div>';
      }
      el.craftList.innerHTML = fh;
      if (el.craftScroll) el.craftScroll.scrollTop = prevScroll;
      return;
    }
    const groups = RS.Crafting.grouped(state.craftStation);
    let h = '';
    let totalShown = 0;
    for (let g = 0; g < groups.length; g++) {
      const grp = groups[g];
      // Sort ready recipes to the top while preserving level order within ready / locked
      const sorted = grp.recipes.slice().sort(function (a, b) {
        const ca = RS.Crafting.canCraft(a) ? 0 : 1;
        const cb = RS.Crafting.canCraft(b) ? 0 : 1;
        if (ca !== cb) return ca - cb;
        return 0;
      });
      let can = 0;
      let cards = '';
      let grpShown = 0;
      for (let i = 0; i < sorted.length; i++) {
        const ready = RS.Crafting.canCraft(sorted[i]);
        if (ready) can++;
        if (state.craftReadyOnly && !ready) continue;
        grpShown++;
        totalShown++;
        cards += recipeCardHtml(sorted[i]);
      }
      if (state.craftReadyOnly && grpShown === 0) continue;
      h += '<section class="recipe-group" data-cat="' + grp.id + '" aria-label="' + grp.name + '">' +
        '<div class="rg-head"><span class="rg-name">' + grp.name + '</span><span class="rg-sub">' + grp.sub + '</span><span class="rg-count">' + can + '/' + grp.recipes.length + ' ready</span></div>' +
        '<div class="recipe-cards">' + cards + '</div>' +
      '</section>';
    }
    if (totalShown === 0) {
      h = '<div class="stash-empty">NO CRAFTABLE RECIPES RIGHT NOW — GATHER MATERIALS IN A RAID OR TOGGLE "CRAFTABLE NOW" OFF</div>';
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
    void el.craftToast.offsetWidth;
    craftToastT = setTimeout(function () {
      el.craftToast.classList.add('out');
      craftToastT = setTimeout(function () {
        el.craftToast.classList.add('hidden');
        el.craftToast.classList.remove('out');
      }, 320);
    }, 1700);
  }

  function doCraft(id, times) {
    if (!RS.Crafting) return;
    const res = RS.Crafting.craft(id, times || 1);
    clearCraftFeedback();
    if (!res.ok) {
      // Retire superseded prior success feedback: pending completion chime(s)
      // and the inline "Crafted ×N" badge, so a refusal never contradicts them.
      for (let i = 0; i < craftDoneTs.length; i++) clearTimeout(craftDoneTs[i]);
      craftDoneTs.length = 0;
      clearTimeout(craftClearT);
      if (state.crafted) {
        state.crafted = null;
        if (isOpen()) renderCraft();
      }
      RS.Audio.deny();
      showCampToast('Could not craft — ' + (res.reason || 'the bank transaction was refused') + '. Nothing changed; try again.', 'warn', false, 'craft');
      return;
    }
    state.craftSeq += 1;
    const seq = state.craftSeq;
    state.crafted = { id: id, out: res.out, count: res.count, xp: res.xp, seq: seq };
    RS.Audio.craftStart();
    const craftDoneT = setTimeout(function () {
      const idx = craftDoneTs.indexOf(craftDoneT);
      if (idx !== -1) craftDoneTs.splice(idx, 1);
      if (RS.Audio && RS.Audio.craftDone) RS.Audio.craftDone();
    }, 300);
    craftDoneTs.push(craftDoneT);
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
    const cap = RS.Save.MAX_STASH_STACKS || 500;
    el.stashSummary.textContent = d.stash.length + ' / ' + cap + ' slots · ' + Items.fmtValue(RS.Save.stashValue());
  }

  function renderLoadout() {
    const cur = lo();
    const hasStables = !!(RS.Mounts && RS.Mounts.renderStablesHtml);
    const stablesView = hasStables && state.loadoutView === 'stables';
    const subToggle = hasStables
      ? '<div class="lo-subtabs" role="tablist" aria-label="Loadout or Camp Stables">' +
        '<button type="button" class="lo-subtab' + (stablesView ? '' : ' active') + '" data-lo-view="gear" role="tab" aria-selected="' + (!stablesView) + '">GEAR</button>' +
        '<button type="button" class="lo-subtab' + (stablesView ? ' active' : '') + '" data-lo-view="stables" role="tab" aria-selected="' + stablesView + '">STABLES</button>' +
        '</div>'
      : '';
    el.loadoutBody.innerHTML = subToggle + (stablesView ? RS.Mounts.renderStablesHtml() : loadoutHtml(cur));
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
    if (el.dockRisk) {
      const pSum = (RS.Gravestone && RS.Gravestone.getProtectedLoadoutSummary) ? RS.Gravestone.getProtectedLoadoutSummary(cur) : null;
      const riskVal = (pSum && typeof pSum.riskValue === 'number') ? pSum.riskValue : RS.Save.loadoutValue(cur);
      const safeVal = (pSum && pSum.protectedValue) || 0;
      el.dockRisk.innerHTML = Items.fmtValue(riskVal) + (safeVal > 0 ? ' <span class="base-dock-safe" title="Kept by your Safe Pouch on death"><span class="dock-shield">' + RS.Icons.svg('shield') + '</span>' + Items.fmtValue(safeVal) + ' safe</span>' : '');
    }
    if (el.dockGear) {
      el.dockGear.textContent = ready ? wdef.name + (pieces > 1 ? ' · ' + pieces + ' pieces' : ' · 1 piece') : (RS.Save.hasAnyWeapon() ? 'No weapon selected' : 'No weapon in bank');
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
          (RS.Enchanting && RS.Enchanting.getSkillMilestones ? (function () {
            const ms = RS.Enchanting.getSkillMilestones(s.id);
            if (!ms.length) return '';
            let out = '<div class="sk-ms-row">';
            for (let k = 0; k < ms.length; k++) {
              out += '<span class="sk-ms-chip' + (ms[k].unlocked ? ' unlocked' : '') + '" title="' + ms[k].name + ': ' + ms[k].desc + '">Lv' + ms[k].level + ' ' + ms[k].name + '</span>';
            }
            return out + '</div>';
          })() : '') +
        '</div>' +
      '</div>';
    }
    el.skillsList.innerHTML = h;
    const total = RS.Skills.totalLevel();
    if (el.skillsTotal) el.skillsTotal.textContent = String(total);
    if (el.skillsTabCount) el.skillsTabCount.textContent = String(total);
  }

  function renderBossLog() {
    if (!el.bossesList) return;
    const defs = RS.BOSS_LOG_DEFS || [];
    const log = (RS.Save && RS.Save.getBossLog) ? RS.Save.getBossLog() : {};
    let totalKc = 0;
    let uniquesGot = 0;
    let uniquesTotal = 0;

    function buildCards(cat) {
      let out = '';
      for (let i = 0; i < defs.length; i++) {
        const b = defs[i];
        if (b.category !== cat) continue;
        const st = log[b.id] || { kills: 0, drops: {} };
        const kc = st.kills || 0;
        const drops = st.drops || {};
        totalKc += kc;

        let keyHtml = '';
        if (b.raidKey) {
          const kDef = RS.ITEMS && RS.ITEMS[b.raidKey];
          const kName = kDef ? kDef.name : b.raidKey;
          const have = RS.Save && RS.Save.stashCountAny ? RS.Save.stashCountAny(b.raidKey) : 0;
          keyHtml = '<span class="boss-key-tag' + (have > 0 ? ' ready' : '') + '">' +
            (have > 0 ? (kName + ': ' + have + ' in Bank') : ('Requires ' + kName)) + '</span>';
        }

        let dropsHtml = '';
        const uList = b.uniques || [];
        for (let j = 0; j < uList.length; j++) {
          const uid = uList[j];
          uniquesTotal += 1;
          const cnt = drops[uid] || 0;
          if (cnt > 0) uniquesGot += 1;
          const idef = RS.ITEMS && RS.ITEMS[uid];
          const rInfo = idef && RS.RARITY ? (RS.RARITY[idef.rarity] || RS.RARITY.epic) : { color: '#ffcf40' };
          const nm = idef ? idef.name : uid;
          const ico = (idef && RS.Icons && RS.Icons.svg) ? RS.Icons.svg(idef.icon || 'sword') : '';
          dropsHtml += '<span class="boss-drop-chip' + (cnt > 0 ? ' got' : ' missing') + '" style="--rc:' + rInfo.color + '">' +
            '<span class="bdc-ico">' + ico + '</span>' +
            '<span class="bdc-name">' + nm + '</span>' +
            (cnt > 0 ? '<span class="bdc-cnt">×' + cnt + '</span>' : '<span class="bdc-cnt">0</span>') +
          '</span>';
        }

        out += '<div class="boss-card' + (kc > 0 ? ' slain' : '') + '" style="--bc:' + (b.color || '#ffcf40') + '">' +
          '<div class="boss-card-head">' +
            '<div class="boss-card-title">' +
              '<span class="boss-name">' + b.name + '</span>' +
              '<span class="boss-loc">' + b.location + ' · ' + (b.phases || 2) + ' Phases</span>' +
            '</div>' +
            '<div class="boss-kc"><em>KC</em> ' + kc + '</div>' +
          '</div>' +
          (keyHtml ? '<div class="boss-card-meta">' + keyHtml + '</div>' : '') +
          '<div class="boss-drops">' + dropsHtml + '</div>' +
        '</div>';
      }
      return out;
    }

    const raidHtml = buildCards('raid');
    const dgHtml = buildCards('dungeon');
    el.bossesList.innerHTML =
      '<div class="boss-section-head"><span>ENDGAME RAID BOSSES</span><span>KEY-GATED · 3 PHASES</span></div>' +
      raidHtml +
      '<div class="boss-section-head"><span>DUNGEON &amp; WORLD BOSSES</span><span>DROP RAID KEYS ON BOTTOM FLOOR</span></div>' +
      dgHtml;

    if (el.bossesTotalKc) el.bossesTotalKc.textContent = String(totalKc);
    if (el.bossesUniquesCount) el.bossesUniquesCount.textContent = uniquesGot + '/' + uniquesTotal;
    if (el.bossesTabCount) el.bossesTabCount.textContent = totalKc > 0 ? ('KC ' + totalKc) : (uniquesGot + '/' + uniquesTotal);
  }

  // --------------------------------------------------------- Hub Town NPCs, Quests, Slayer & Shops
  const hubState = {
    open: false,
    mode: null,       // 'npc' | 'quests' | 'slayer' | 'shop' | 'lamp'
    npcId: null,
    questId: null,
    shopTab: 'buy',   // 'buy' | 'sell'
    shopCat: 'all',
    lampId: null,
    slayerTab: 'task', // 'task' | 'shop'
    notice: '',
    rumorTopic: null, // contextual Haven whisper shown inside an NPC card
  };

  function escHub(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function findNpc(id) {
    const list = RS.NPCS || [];
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return list[0] || null;
  }

  function renderHubBar() {
    if (!el.hubBar || !RS.NPCS) return;
    const coins = RS.Save && RS.Save.coins ? RS.Save.coins() : 0;
    const readyQ = RS.Quests ? RS.Quests.readyCount() : 0;
    const activeQ = RS.Quests ? RS.Quests.activeQuests().length : 0;
    const sl = RS.Slayer ? RS.Slayer.state() : { task: null, points: 0 };
    const slClaim = RS.Slayer && RS.Slayer.canClaim();
    let unidN = 0;
    if (RS.Sockets && RS.Sockets.listUnidentifiedInStash) {
      const unidList = RS.Sockets.listUnidentifiedInStash();
      for (let u = 0; u < unidList.length; u++) unidN += unidList[u].count;
    }
    const barRoles = { banker: 'Bank', shopkeeper: 'Shop', smith: 'Smith', archivist: 'Quests', captain: 'Watch', slayer: 'Slayer' };
    // Earned Haven service trophies: each native service badge earns a small
    // genuine visual seal only from an actually completed durable quest, read
    // through the existing havenDone() authority. Pure display — no buttons,
    // no save writes, no rewards, no unlocks; fresh/active quests show none.
    const havenTrophyQuest = {
      shopkeeper: 'cooks_provision',
      slayer: 'bones_graveyard',
      banker: 'borrowed_dawn_final_lantern',
      smith: 'borrowed_dawn_final_lantern',
      archivist: 'borrowed_dawn_final_lantern',
      captain: 'warlords_crown',
    };
    const havenTrophySvg = '<svg viewBox="0 0 12 12" style="width:12px;height:12px" aria-hidden="true" focusable="false">' +
      '<circle cx="6" cy="6" r="5.1" fill="#f6c453" stroke="#8a5a12" stroke-width="1"/>' +
      '<path fill="#8a5a12" d="M6 2.3 7 4.6 9.5 4.8 7.6 6.4 8.2 8.9 6 7.6 3.8 8.9 4.4 6.4 2.5 4.8 5 4.6Z"/></svg>';

    let h = '<div class="hub-npc-label">TOWN NPCs</div><div class="hub-npc-list">';
    for (let i = 0; i < RS.NPCS.length; i++) {
      const n = RS.NPCS[i];
      let badge = '';
      if (n.id === 'shopkeeper') {
        badge = '<span class="hub-badge coin">' + coins + ' gp</span>';
      } else if (n.id === 'archivist') {
        if (readyQ > 0) badge = '<span class="hub-badge ready">? ' + readyQ + '</span>';
        else if (activeQ > 0) badge = '<span class="hub-badge active">' + activeQ + ' active</span>';
        else badge = '<span class="hub-badge new">!</span>';
      } else if (n.id === 'banker') {
        if (unidN > 0) badge = '<span class="hub-badge coin hub-badge-sage" title="Unidentified items for Camp Sage Aldric">? ' + unidN + '</span>';
      } else if (n.id === 'slayer') {
        if (slClaim) badge = '<span class="hub-badge ready">CLAIM</span>';
        else if (sl.task) badge = '<span class="hub-badge active">' + sl.task.progress + '/' + sl.task.goal + '</span>';
        else badge = '<span class="hub-badge new">TASK</span>';
      }
      let trophy = '';
      const tq = havenTrophyQuest[n.id];
      if (tq && havenDone(tq)) {
        const tqDef = RS.Quests && RS.Quests.get ? RS.Quests.get(tq) : null;
        const tqTitle = (tqDef && tqDef.title) || tq;
        trophy = '<span class="hub-npc-trophy" data-haven-trophy="' + tq + '"' +
          ' title="Earned service seal — completed quest: ' + escHub(tqTitle) + '"' +
          ' aria-label="Earned ' + escHub(tqTitle) + ' service seal"' +
          ' style="position:absolute;right:0;bottom:0">' +
          havenTrophySvg + '</span>';
      }
      h += '<button class="hub-npc-btn" type="button" data-npc="' + n.id + '" style="--na:' + n.accent + '">' +
        '<span class="hub-npc-ico" style="position:relative">' + RS.Icons.svg(n.icon) + trophy + '</span>' +
        '<span class="hub-npc-txt"><strong>' + escHub(n.short) + '</strong><em>' + escHub(barRoles[n.id] || n.role) + '</em></span>' +
        badge +
      '</button>';
    }
    h += '</div>';
    el.hubBar.innerHTML = h;
  }

  function openNpc(npcId) {
    const npc = findNpc(npcId);
    if (!npc) return;
    RS.Audio.click();
    hubState.notice = '';
    hubState.rumorTopic = null;
    if (npc.modal === 'shop') {
      openHubModal('shop', { npcId: npc.id });
    } else if (npc.modal === 'quests') {
      let pickQ = hubState.questId;
      if (npc.id === 'captain' && RS.Quests) {
        const list = RS.Quests.list;
        for (let i = 0; i < list.length; i++) {
          if (list[i].giverId === 'captain' && RS.Quests.status(list[i].id) !== 'complete') { pickQ = list[i].id; break; }
        }
      }
      openHubModal('quests', { npcId: npc.id, questId: pickQ });
    } else if (npc.modal === 'slayer') {
      openHubModal('slayer', { npcId: npc.id });
    } else {
      openHubModal('npc', { npcId: npc.id });
    }
  }

  function openHubModal(mode, opts) {
    if (!el.hubModal) return;
    hubState.open = true;
    hubState.mode = mode;
    if (opts && opts.npcId) hubState.npcId = opts.npcId;
    if (opts && opts.questId) hubState.questId = opts.questId;
    if (opts && opts.lampId) hubState.lampId = opts.lampId;
    if (mode === 'quests' && !hubState.questId && RS.Quests && RS.Quests.list.length) {
      hubState.questId = RS.Quests.list[0].id;
    }
    el.hubModal.classList.remove('hidden');
    el.hubModal.setAttribute('aria-hidden', 'false');
    renderHubModal();
  }

  function closeHubModal(silent) {
    if (!hubState.open) return;
    hubState.open = false;
    hubState.notice = '';
    if (el.hubModal) {
      el.hubModal.classList.add('hidden');
      el.hubModal.setAttribute('aria-hidden', 'true');
    }
    if (!silent && RS.Audio) RS.Audio.uiClose();
  }

  function setHubHeader(icon, kicker, title, pillText) {
    if (el.hubHeadIco) el.hubHeadIco.innerHTML = RS.Icons.svg(icon);
    if (el.hubHeadKicker) el.hubHeadKicker.textContent = kicker;
    if (el.hubHeadTitle) el.hubHeadTitle.textContent = title;
    if (el.hubHeadPill) {
      if (pillText) {
        el.hubHeadPill.textContent = pillText;
        el.hubHeadPill.classList.remove('hidden');
      } else {
        el.hubHeadPill.classList.add('hidden');
      }
    }
  }

  // Optional contextual whispers: per-NPC rumor topics that deepen existing lore
  // (Druid Circle / Obelisk Grove plaques, Runic Monolith Ring seal) without
  // touching the save or replacing core Bank/Smith actions.
  function havenLoreRead(id) {
    return !!(RS.Save && RS.Save.isLoreRead && RS.Save.isLoreRead(id));
  }

  // Haven Remembers (display-only gratitude): acknowledge real quest
  // completion by reading save state through RS.Quests.status(). Pure reads
  // only — never writes the save, never grants rewards or stat buffs, and
  // never replaces the core Bank/Smith/shop/Slayer/Quest actions.
  function havenDone(questId) {
    return !!(RS.Quests && RS.Quests.status && RS.Quests.status(questId) === 'complete');
  }

  // Which Lantern Oath keeper the save actually records as complete — ''
  // when neither branch is complete (e.g. a final-only ledger state).
  function havenOath() {
    if (havenDone('borrowed_dawn_break_beacon')) return 'beacon';
    if (havenDone('borrowed_dawn_remember_light')) return 'memory';
    return '';
  }

  // Concrete per-NPC lines, each gated on a real completed quest id. Two
  // genuinely distinct Borrowed Dawn profiles: the broken-beacon oath and
  // the remembered-light oath read differently from the save, never invented.
  function havenGratitudeLines(npcId) {
    const lines = [];
    if (npcId === 'banker' && havenDone('borrowed_dawn_final_lantern')) {
      lines.push('Aldric closes the ledger and looks up \u2014 really looks at you \u2014 for the first time in memory. \u201CThe Borrowed Dawn is signed for in full, raider. Every dawn you carried out of the dark and home again, Haven Crossing has entered in its books. The books remember.\u201D');
      const oath = havenOath();
      if (oath === 'beacon') {
        lines.push('\u201CGarrick\u2019s beacon burns on the ridge because you broke the oath\u2019s first seal. The vault doors open a hand\u2019s width wider for the keeper of the beacon \u2014 that is not a discount, it is respect.\u201D');
      } else if (oath === 'memory') {
        lines.push('\u201CThe archive walks the ward-line because you walked it first and kept its light. Aldric slides a warm cup across the counter before you ask. \u201CMemory kept, dawn returned. The bank\u2019s debt is tea and open doors, and it intends to honor both.\u201D');
      } else {
        lines.push('\u201CThe Last Lantern is lit and the ledger\u2019s final column balances. There is no page left for the Borrowed Dawn but the page that honors it.\u201D');
      }
    } else if (npcId === 'smith' && havenDone('borrowed_dawn_final_lantern')) {
      lines.push('Thoren strikes the anvil once \u2014 clean, bright, deliberate \u2014 and the whole Cold Forge rings with it. \u201CYou hear that? That is the dawn you brought home, raider. Frostpeak answers it now, and Haven\u2019s steel remembers your name.\u201D');
      const oath = havenOath();
      if (oath === 'beacon') {
        lines.push('\u201CBeacon-steel tempered the night you broke the seal \u2014 half the mountain heard it ring. Come Frostpeak day the forge itself will greet you.\u201D');
      } else if (oath === 'memory') {
        lines.push('\u201CWard-line runic iron \u2014 you walked that line true and carried the light back. The forge notes such things in hammer-language, and today the hammer is saying thank you.\u201D');
      }
    }
    // (Bramble’s gratitude lives in the shop view — her bar button opens
    // the shop directly, never the dialogue view.)
    return lines;
  }

  const HAVEN_RUMORS = {
    borrowed_dawn_ledger: {
      npc: 'banker',
      label: 'Ask about the Lost Ledger (Rumor)',
      lines: function () {
        if (havenLoreRead('poi_druid_stone_circle') && havenLoreRead('poi_whispering_obelisk_grove')) {
          return [
            'So you have read the Oath of the Verdant Ring and stood beneath the whispering obelisks. Then the ledger\u2019s last page is yours to read: the Borrowed Dawn never lost its road \u2014 it was signed for at a black spire that hums in two voices.',
            'The Humming Spire, raider. The cultists up there wear Haven\u2019s seal and pay in dawns that never rose. Cross the ledger\u2019s final column against the grove\u2019s cult tally \u2014 and mind the ridge at dusk.',
          ];
        }
        return [
          'You ask after the dawn ledger? Aldric lowers his voice. \u201CIt vanished the night the Borrowed Dawn caravan stopped answering its bells. Every page of that book was a delivery Haven paid for twice.\u201D',
          'The last entry was inked in Oldwood script, and only the Druid Circle kept tallies of wagons passing under their pines. Start where the mossy stones drink the rain, raider \u2014 the circle remembers what the ledger forgot.',
        ];
      },
    },
    borrowed_dawn_forge: {
      npc: 'smith',
      label: 'Ask about the Cold Forge (Rumor)',
      lines: function () {
        return [
          'Thoren taps the cold anvil and the whole forge answers. \u201CYou hear it too, then \u2014 the hammer that rings by itself at Frostpeak? That forge was never dead. It was muzzled.\u201D',
          'The Runic Monolith Ring seals the same ley-line my grandfather fed with runic iron, and the Borrowed Dawn ledger pays for steel that never left the mountain. Five stones, one seal, one dawn signed for but never collected. Bring back runic iron and I\u2019ll show you what a true dawn sounds like.',
        ];
      },
    },
  };

  function renderNpcDialogueView() {
    const npc = findNpc(hubState.npcId);
    if (!npc) return '';
    setHubHeader(npc.icon, 'HAVEN CROSSING // ' + npc.role.toUpperCase(), npc.name.toUpperCase(), null);
    let h = '<div class="hub-dialogue-card" style="--na:' + npc.accent + '">' +
      '<div class="hub-dlg-quote">“' + escHub(npc.greeting) + '”</div>';
    for (let i = 0; i < npc.dialogue.length; i++) {
      h += '<p class="hub-dlg-line">' + escHub(npc.dialogue[i]) + '</p>';
    }
    // Haven Remembers: gratitude lines keyed to real completed quests.
    const gratitude = havenGratitudeLines(npc.id);
    for (let i = 0; i < gratitude.length; i++) {
      h += '<p class="hub-dlg-line">' + escHub(gratitude[i]) + '</p>';
    }
    const activeRumor = hubState.rumorTopic ? HAVEN_RUMORS[hubState.rumorTopic] : null;
    if (activeRumor && activeRumor.npc === npc.id && hubState.mode === 'npc') {
      h += '<span class="hub-dlg-stat">HAVEN WHISPERS</span>';
      const wl = activeRumor.lines();
      for (let i = 0; i < wl.length; i++) {
        h += '<p class="hub-dlg-line">' + escHub(wl[i]) + '</p>';
      }
    }
    if (npc.id === 'banker' && hubState.notice) {
      h += '<div class="hub-notice">' + escHub(hubState.notice) + '</div>';
    }
    h += '<div class="hub-dlg-actions">';
    if (npc.actionTab) {
      h += '<button class="btn btn-primary btn-sm" type="button" data-hub-act="goto-tab" data-tab="' + npc.actionTab + '">' + escHub(npc.actionLabel) + '</button>';
    }
    if (npc.id === 'smith') {
      h += '<button class="btn btn-ghost btn-sm" type="button" data-hub-act="open-quest" data-quest="forge_frostpeak">Ask about Frostpeak Forge (Quest)</button>';
      h += '<button class="btn btn-ghost btn-sm" type="button" data-hub-act="ask-rumor" data-topic="borrowed_dawn_forge">' + HAVEN_RUMORS.borrowed_dawn_forge.label + '</button>';
    }
    if (npc.id === 'banker') {
      const val = RS.Save ? RS.Save.stashValue() : 0;
      const gp = RS.Save && RS.Save.coins ? RS.Save.coins() : 0;
      const unids = RS.Sockets && RS.Sockets.listUnidentifiedInStash ? RS.Sockets.listUnidentifiedInStash() : [];
      h += '<button class="btn btn-ghost btn-sm" type="button" data-hub-act="ask-rumor" data-topic="borrowed_dawn_ledger">' + HAVEN_RUMORS.borrowed_dawn_ledger.label + '</button>';
      if (unids.length && RS.Sockets.identifyAllInStash) {
        let unidTotal = 0, unidCost = 0;
        for (let u = 0; u < unids.length; u++) {
          unidTotal += unids[u].count;
          unidCost += (RS.Sockets.npcCostFor ? RS.Sockets.npcCostFor(unids[u].def) : 45) * unids[u].count;
        }
        const scrolls = RS.Save ? RS.Save.stashCount('identify_scroll') : 0;
        h += '<button class="btn btn-primary btn-sm" type="button" data-hub-act="sage-id-npc">Identify All (' + unidCost + ' gp)</button>';
        h += '<button class="btn btn-ghost btn-sm" type="button" data-hub-act="sage-id-scroll"' + (scrolls > 0 ? '' : ' disabled') + '>Use Scrolls (' + Math.min(scrolls, unidTotal) + ')</button>';
        h += '<span class="hub-dlg-stat"><strong>' + unidTotal + '</strong> unidentified · Camp Sage Aldric</span>';
      }
      h += '<span class="hub-dlg-stat">Bank Value: <strong>' + RS.Items.fmtValue(val) + '</strong> · Coins: <strong>' + gp + ' gp</strong></span>';
    }
    h += '</div></div>';
    return h;
  }

  // Lantern Oath fork (display-only): find the twin quest of the same
  // `fork` group. `sworn` is the sibling the player already committed to
  // (in_progress/ready/complete); `twin` is the other keeper regardless of
  // status, used to explain the choice before acceptance. Pure reads — the
  // actual mutual exclusion is enforced atomically by Quests.start.
  function forkTwin(q) {
    if (!q || !q.fork || !RS.Quests) return null;
    const list = RS.Quests.list;
    for (let i = 0; i < list.length; i++) {
      if (list[i].id !== q.id && list[i].fork === q.fork) return list[i];
    }
    return null;
  }
  function forkSiblingSworn(q) {
    const twin = forkTwin(q);
    return (twin && RS.Quests && RS.Quests.status(twin.id) !== 'not_started') ? twin : null;
  }

  // Wayfarer's Camp Rumor: one optional contextual whisper in the journal,
  // read straight from the existing Field Journal of the Echoes. Only a
  // region that is actually enterable right now (native entryCheck) and whose
  // veil echo is still sealed may speak, in deterministic registry order the
  // first eligible wins. Sealed entries expose only their cryptic hint —
  // never a locked region's gate, a revealed name, or any story. Pure view:
  // never marks discovery, never pays, never invents a quest, never writes
  // the save. When no sealed eligible echo remains (all 26 Crown complete)
  // the campfire goes quiet.
  function wayfarerCampRumorHtml() {
    const A = RS.ContinentAtlas, P = RS.ContinentProgression, D = RS.ContinentData;
    if (!A || typeof A.echoJournal !== 'function' ||
        !P || typeof P.entryCheck !== 'function' ||
        !D || typeof D.regionIds !== 'function') return '';
    const ids = D.regionIds();
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (id === 'haven') continue;
      const e = A.echoJournal(id);
      if (!e || e.revealed || typeof e.hint !== 'string') continue;
      if (!P.entryCheck(id).ok) continue;
      return '<div class="hub-dialogue-card wayfarer-rumor">' +
        '<div class="hub-sec-label">WAYFARER\'S CAMP RUMOR</div>' +
        '<div class="hub-dlg-quote compact">\u201C' + escHub(e.hint) + '\u201D</div>' +
        '<p class="hub-dlg-line">A hooded wayfarer stirs the campfire embers and nods toward the wilds: sealed places keep their own names until a raider earns them. This much is free — the rest is walked, not told.</p>' +
      '</div>';
    }
    return '';
  }

  function renderQuestJournalView() {
    const Q = RS.Quests;
    if (!Q) return '';
    const qp = Q.questPoints();
    const maxQp = Q.maxQuestPoints();
    setHubHeader('scroll', 'OSRS QUEST JOURNAL // HAVEN CROSSING', 'QUESTS', 'QUEST POINTS · ' + qp + ' / ' + maxQp);

    const list = Q.list;
    let sel = Q.get(hubState.questId) || list[0];
    hubState.questId = sel.id;

    let left = '<div class="quest-list">';
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      const st = Q.status(q.id);
      const sibSworn = forkSiblingSworn(q);
      const rowLocked = Q.gateLocked(q) || !!sibSworn;
      const cls = st === 'complete' ? 'q-complete' : (st === 'not_started' ? 'q-not-started' : 'q-in-progress');
      const tag = rowLocked ? 'LOCKED' : (st === 'complete' ? 'DONE' : (st === 'ready' ? 'TURN IN' : (st === 'in_progress' ? 'ACTIVE' : 'NEW')));
      left += '<button class="quest-row ' + cls + (q.id === sel.id ? ' selected' : '') + '" type="button" data-hub-act="select-quest" data-quest="' + q.id + '">' +
        '<span class="quest-row-title">' + escHub(q.title) + '</span>' +
        '<span class="quest-row-meta"><em>' + escHub(q.difficulty) + '</em> · ' + tag + '</span>' +
      '</button>';
    }
    left += '</div>';

    const st = Q.status(sel.id);
    const qRaw = Q.raw(sel.id);
    // Veilbound chapters show their actual locked predecessor(s) in the
    // journal instead of an Accept button until the chapter is truly
    // unlocked — single `requiresQuest` or an either-or `requiresQuestAny`
    // branch (the Frost Vigil opens from either Lantern Oath keeper).
    const selLocked = Q.gateLocked(sel);
    const selSibling = forkSiblingSworn(sel);
    const selTwin = forkTwin(sel);
    const gateDefs = Q.gateQuests(sel);
    const prereqTitle = gateDefs.length
      ? gateDefs.map(function (d) { return d.title; }).join(' or ')
      : (sel.requiresQuest || '');
    // Branch-aware dialogue: questDialogue resolves the stored Lantern Oath
    // outcome from save (finale), plain dialogue otherwise — never invented lore.
    const selDlg = (Q.dialogueFor ? Q.dialogueFor(sel) : null) || sel.dialogue;
    const dlgText = st === 'complete' ? selDlg.complete : (st === 'not_started' ? selDlg.intro : selDlg.inProgress);
    const stCls = st === 'complete' ? 'q-complete' : (st === 'not_started' ? 'q-not-started' : 'q-in-progress');
    const stLabel = st === 'complete' ? 'COMPLETE' : (st === 'ready' ? 'READY TO TURN IN' : (st === 'in_progress' ? 'IN PROGRESS' : 'NOT STARTED'));

    let stepsHtml = '<div class="quest-steps">';
    for (let i = 0; i < sel.steps.length; i++) {
      const s = sel.steps[i];
      const prog = Q.stepProgress(sel, qRaw, s);
      const done = prog >= s.goal;
      stepsHtml += '<div class="quest-step' + (done ? ' done' : '') + '">' +
        '<span class="quest-step-mark">' + (done ? '✓' : '○') + '</span>' +
        '<span class="quest-step-txt">' + escHub(s.label) + '</span>' +
        '<span class="quest-step-prog">' + prog + ' / ' + s.goal + '</span>' +
      '</div>';
    }
    stepsHtml += '</div>';

    const rw = sel.rewards || {};
    let rwChips = '<span class="hub-rw-chip qp">' + sel.points + ' Quest Pt' + (sel.points > 1 ? 's' : '') + '</span>';
    if (rw.coins) rwChips += '<span class="hub-rw-chip coin">' + rw.coins + ' gp</span>';
    if (rw.slayerPoints) rwChips += '<span class="hub-rw-chip slayer">+' + rw.slayerPoints + ' Slayer Pts</span>';
    if (Array.isArray(rw.xp)) {
      for (let i = 0; i < rw.xp.length; i++) {
        const sd = RS.SKILLS && RS.SKILLS[rw.xp[i].skill];
        rwChips += '<span class="hub-rw-chip xp">+' + rw.xp[i].amount + ' ' + escHub(sd ? sd.name : rw.xp[i].skill) + ' XP</span>';
      }
    }
    if (Array.isArray(rw.items)) {
      for (let i = 0; i < rw.items.length; i++) {
        const it = RS.ITEMS && RS.ITEMS[rw.items[i].id];
        if (it) rwChips += '<span class="hub-rw-chip item">' + (rw.items[i].count > 1 ? rw.items[i].count + '× ' : '') + escHub(it.name) + '</span>';
      }
    }
    if (rw.waystone) {
      rwChips += '<span class="hub-rw-chip waystone">Teleport: ' + escHub(rw.waystoneName || rw.waystone) + '</span>';
    }

    let actBtn = '';
    if (st === 'not_started' && sel.fork && !selSibling && !selLocked) {
      // Explain the oath before acceptance: one vow, two keepers, and the
      // first acceptance is durable — the twin keeper closes forever.
      actBtn = '<span class="hub-muted-note">The Lantern Oath is one vow with two keepers: accepting binds you to ' + escHub(sel.giverName) + (selTwin ? ' and closes “' + escHub(selTwin.title) + '” forever.' : '.') + '</span>' +
        '<button class="btn btn-primary btn-sm" type="button" data-hub-act="start-quest" data-quest="' + sel.id + '">Accept Quest</button>';
    } else if (st === 'not_started' && selSibling) {
      actBtn = '<span class="hub-muted-note">Locked — the Lantern Oath is already sworn to ' + escHub(selSibling.giverName) + ' (“' + escHub(selSibling.title) + '”). One vow, one keeper; this path is closed.</span>';
    } else if (st === 'not_started' && selLocked) {
      actBtn = '<span class="hub-muted-note">Locked — complete “' + escHub(prereqTitle) + '” before accepting this chapter.</span>';
    } else if (st === 'not_started') {
      actBtn = '<button class="btn btn-primary btn-sm" type="button" data-hub-act="start-quest" data-quest="' + sel.id + '">Accept Quest</button>';
    } else if (st === 'ready') {
      actBtn = '<button class="btn btn-primary btn-sm" type="button" data-hub-act="turnin-quest" data-quest="' + sel.id + '">Complete &amp; Claim Rewards</button>';
    } else if (st === 'in_progress') {
      actBtn = '<span class="hub-muted-note">Complete the objectives inside raids, then return here to claim rewards.</span>';
    } else {
      actBtn = '<span class="hub-done-note">Quest Complete · Rewards Claimed</span>';
    }

    const right = '<div class="quest-detail">' +
      '<div class="quest-detail-head">' +
        '<div><h4 class="' + stCls + '">' + escHub(sel.title) + '</h4><div class="quest-giver">Quest Giver: <strong>' + escHub(sel.giverName) + '</strong> · ' + escHub(sel.difficulty) + '</div>' +
        (selLocked ? '<div class="quest-giver">Requires: <strong>' + escHub(prereqTitle) + '</strong></div>' : '') + '</div>' +
        '<span class="quest-status-pill ' + stCls + '">' + stLabel + '</span>' +
      '</div>' +
      '<div class="hub-dlg-quote compact">“' + escHub(dlgText) + '”</div>' +
      '<div class="hub-sec-label">OBJECTIVES</div>' + stepsHtml +
      '<div class="hub-sec-label">REWARDS</div><div class="hub-rw-row">' + rwChips + '</div>' +
      (hubState.notice ? '<div class="hub-notice">' + escHub(hubState.notice) + '</div>' : '') +
      '<div class="hub-dlg-actions quest-actions">' + actBtn + '</div>' +
    '</div>';

    // Haven Remembers: when the save actually records The Last Lantern
    // complete, Elara\u2019s archived letter joins the journal \u2014 a
    // display-only keepsake read from quest state, never an item or reward.
    // The Watch adds a gated word when the journal is opened from Captain
    // Garrick and his goblin roads are genuinely cleared.
    let archiveHtml = '';
    if (Q.status('borrowed_dawn_final_lantern') === 'complete') {
      archiveHtml += '<div class="hub-dialogue-card haven-remember">' +
        '<div class="hub-sec-label">HAVEN REMEMBERS // ARCHIVED CORRESPONDENCE</div>' +
        '<h4>Letter from Elara</h4>' +
        '<div class="hub-dlg-quote compact">\u201CTo the one who carried the last lantern home \u2014\u201D</div>' +
        '<p class="hub-dlg-line">\u201CBy the time you read this the ward-line will be quiet and the archive will be paper and memory only. I wrote it anyway. The Borrowed Dawn was never lost, raider; it was waiting for someone to sign for it. You did. Every page that mattered now carries your name in the margin, and this old hand no longer shakes at dusk.\u201D</p>' +
        '<p class="hub-dlg-line">\u201CKeep the lamp burning. Haven Crossing remembers \u2014 and so, officially and without shame, do I. \u2014 Elara, Archivist of Haven Crossing\u201D</p>' +
      '</div>';
    }
    if (hubState.npcId === 'captain' &&
        (Q.status('warlords_crown') === 'complete' || Q.status('goblin_diplomacy') === 'complete')) {
      archiveHtml += '<div class="hub-dialogue-card haven-remember">' +
        '<div class="hub-sec-label">HAVEN REMEMBERS // WATCH LEDGER</div>' +
        '<p class="hub-dlg-line">\u201CThe Watch does not shout its thanks, raider \u2014 but the goblin roads are quieter and the beacon question is answered. Garrick salts the edge of his map where your name should be.\u201D \u2014 Captain Garrick, Haven Watch</p>' +
      '</div>';
    }

    return archiveHtml + '<div class="hub-split">' + left + right + '</div>' + wayfarerCampRumorHtml();
  }

  function renderSlayerView() {
    const SL = RS.Slayer;
    if (!SL) return '';
    const st = SL.state();
    const lv = RS.Skills ? RS.Skills.level('slayer') : 1;
    const sStats = RS.Skills && RS.Skills.slayerStats ? RS.Skills.slayerStats() : { damageMul: 1 };
    const dmgPct = Math.round(((sStats.damageMul || 1) - 1) * 100);
    setHubHeader('skill_slayer', 'ORDER OF THE SILVER FANG // SLAYER MASTER', 'SLAYER MASTER VAEL', 'SLAYER LV ' + lv + ' · ' + (st.points || 0) + ' PTS');

    // Haven Remembers: the Order\u2019s ledger acknowledges the graveyard
    // contract only when the save actually records it complete. Display-only
    // \u2014 the Assign/Skip/Claim/shop controls below are untouched.
    let rememberHtml = '';
    if (RS.Quests && RS.Quests.status('bones_graveyard') === 'complete') {
      rememberHtml = '<div class="hub-dialogue-card haven-remember">' +
        '<div class="hub-sec-label">HAVEN REMEMBERS // ORDER LEDGER</div>' +
        '<div class="hub-dlg-quote compact">\u201CBones of the Graveyard \u2014 signed, sealed, and returned to the soil. The Order\u2019s ledger keeps your page, initiate.\u201D</div>' +
        '<p class="hub-dlg-line">Vael looks up from the contract maps, and for once the nod is the whole speech.</p>' +
      '</div>';
    }

    let taskHtml = '';
    if (!st.task) {
      // Vael lays out the next two authentic contracts; the initiate picks a
      // hunt instead of Vael rolling one at random. Offers are a pure read of
      // the level-gated pool + completed ledger, so the same pair survives
      // reopen/reload and a refused assign, and only a finished hunt rotates.
      const offers = typeof SL.offers === 'function' ? SL.offers() : [];
      let offerBtns = '';
      for (let i = 0; i < offers.length; i++) {
        const o = offers[i];
        offerBtns += '<button class="btn btn-primary btn-sm" type="button" data-hub-act="slayer-assign" data-slayer-task="' + o.id + '">' +
          'Accept: ' + escHub(o.title) + '<br><span style="font-size:11.5px;color:inherit">' + o.area + ' · ' + o.goal + ' kills · +' + o.xpPerKill + ' Slayer XP/kill<br>' +
          '+' + o.bonusXp + ' Bonus Slayer XP · +' + o.points + ' pts · +' + o.coins + ' gp</span>' +
        '</button>';
      }
      if (!offerBtns) {
        offerBtns = '<span class="hub-muted-note">No hunts available.</span>';
      }
      taskHtml = '<div class="slayer-task-card empty">' +
        '<div class="hub-dlg-quote compact">“Ready for blood and glory, initiate? Take a Slayer contract and prove your worth in the wilds.”</div>' +
        '<div class="hub-dlg-actions">' +
          offerBtns +
          '<span class="hub-muted-note">Completed: ' + (st.completed || 0) + ' · Streak: ' + (st.streak || 0) + (dmgPct > 0 ? ' · Task Dmg +' + dmgPct + '%' : '') + '</span>' +
        '</div>' +
      '</div>';
    } else {
      const t = st.task;
      const pct = Math.min(1, t.progress / Math.max(1, t.goal));
      const done = t.progress >= t.goal;
      const skipCost = (st.points || 0) >= 10 ? '10 pts' : 'Free';
      taskHtml = '<div class="slayer-task-card' + (done ? ' ready' : '') + '">' +
        '<div class="slayer-task-top">' +
          '<div><div class="hub-sec-label">ACTIVE SLAYER ASSIGNMENT</div><h4>' + escHub(t.title) + '</h4><div class="slayer-task-area">Hunting grounds: ' + escHub(t.area) + ' · +' + t.xpPerKill + ' Slayer XP/kill</div></div>' +
          '<div class="slayer-task-count">' + t.progress + ' / ' + t.goal + '</div>' +
        '</div>' +
        '<div class="slayer-bar"><div class="slayer-bar-fill" style="transform:scaleX(' + pct.toFixed(4) + ')"></div></div>' +
        '<div class="hub-rw-row">' +
          '<span class="hub-rw-chip slayer">+' + t.points + ' Slayer Pts</span>' +
          '<span class="hub-rw-chip xp">+' + t.bonusXp + ' Bonus Slayer XP</span>' +
          '<span class="hub-rw-chip coin">+' + t.coins + ' gp</span>' +
        '</div>' +
        '<div class="hub-dlg-actions">' +
          (done
            ? '<button class="btn btn-primary btn-sm" type="button" data-hub-act="slayer-claim">Claim Task Reward</button>'
            : '<button class="btn btn-ghost btn-sm" type="button" data-hub-act="slayer-skip">Skip Task (' + skipCost + ')</button>') +
          '<span class="hub-muted-note">Streak: ' + (st.streak || 0) + ' (every 5th = 2× pts)</span>' +
        '</div>' +
      '</div>';
    }

    let shopHtml = '<div class="hub-sec-label">SLAYER REWARD SHOP</div><div class="slayer-shop-grid">';
    for (let i = 0; i < SL.shop.length; i++) {
      const it = SL.shop[i];
      const owned = !!(it.unlock && st.unlocks && st.unlocks[it.unlock]);
      const afford = !owned && (st.points || 0) >= it.cost;
      shopHtml += '<div class="slayer-shop-card' + (owned ? ' owned' : '') + '">' +
        '<div class="slayer-shop-ico">' + RS.Icons.svg(it.icon) + '</div>' +
        '<div class="slayer-shop-info"><strong>' + escHub(it.name) + '</strong><p>' + escHub(it.desc) + '</p></div>' +
        '<button class="btn ' + (owned ? 'btn-ghost' : (afford ? 'btn-primary' : 'btn-locked')) + ' btn-sm" type="button" data-hub-act="slayer-buy" data-reward="' + it.id + '"' + (owned ? ' disabled' : '') + '>' +
          (owned ? 'UNLOCKED' : (it.cost + ' PTS')) +
        '</button>' +
      '</div>';
    }
    shopHtml += '</div>';

    const showShop = hubState.slayerTab === 'shop';
    const tabsHtml = '<div class="shop-mode-tabs slayer-mode-tabs">' +
      '<button class="shop-mode-btn' + (!showShop ? ' active' : '') + '" type="button" data-hub-act="slayer-tab" data-slayertab="task">ACTIVE TASK</button>' +
      '<button class="shop-mode-btn' + (showShop ? ' active' : '') + '" type="button" data-hub-act="slayer-tab" data-slayertab="shop">REWARD SHOP (' + (st.points || 0) + ' PTS)</button>' +
    '</div>';

    return '<div class="slayer-wrap">' +
      tabsHtml +
      rememberHtml +
      (hubState.notice ? '<div class="hub-notice">' + escHub(hubState.notice) + '</div>' : '') +
      (showShop ? shopHtml : taskHtml) +
    '</div>';
  }

  function renderShopView() {
    const SH = RS.Shop;
    if (!SH) return '';
    const gp = RS.Save && RS.Save.coins ? RS.Save.coins() : 0;
    setHubHeader('coin', 'HAVEN CROSSING // GENERAL & RUNE STORE', 'SHOPKEEPER BRAMBLE', gp + ' GP');

    const isBuy = hubState.shopTab !== 'sell';
    let top = '<div class="shop-toolbar">' +
      '<div class="shop-mode-tabs">' +
        '<button class="shop-mode-btn' + (isBuy ? ' active' : '') + '" type="button" data-hub-act="shop-tab" data-shoptab="buy">BUY WARES</button>' +
        '<button class="shop-mode-btn' + (!isBuy ? ' active' : '') + '" type="button" data-hub-act="shop-tab" data-shoptab="sell">SELL BANK LOOT</button>' +
      '</div>';
    if (isBuy) {
      const cats = [
        { id: 'all', label: 'All' },
        { id: 'supplies', label: 'Supplies' },
        { id: 'runes', label: 'Runes' },
        { id: 'tools', label: 'Tools' },
        { id: 'gear', label: 'Gear' },
      ];
      top += '<div class="shop-cats">';
      for (let i = 0; i < cats.length; i++) {
        top += '<button class="filter-chip' + (hubState.shopCat === cats[i].id ? ' active' : '') + '" type="button" data-hub-act="shop-cat" data-shopcat="' + cats[i].id + '">' + cats[i].label + '</button>';
      }
      top += '</div>';
    }
    top += '</div>';

    let body = '';
    if (isBuy) {
      const items = SH.catalog(hubState.shopCat);
      body = '<div class="shop-grid">';
      for (let i = 0; i < items.length; i++) {
        const e = items[i];
        const isBarter = Array.isArray(e.materials) && e.materials.length > 0;
        let afford, affordLabel, reqLine;
        if (isBarter) {
          // Afford gate uses spare bank materials, never equipped gear;
          // the row states each requirement with its real bank count —
          // no misleading "0 gp / free" display on a paid-in-materials trade.
          afford = true;
          reqLine = [];
          for (let mi = 0; mi < e.materials.length; mi++) {
            const m = e.materials[mi];
            const spare = SH.spareCount ? SH.spareCount(m.id) : 0;
            if (spare < m.n) afford = false;
            reqLine.push(m.n + '× ' + (RS.ITEMS[m.id] ? RS.ITEMS[m.id].name : m.id) + ' (bank ' + (RS.Save ? RS.Save.stashCount(m.id) : 0) + ')');
          }
          reqLine = reqLine.join(' + ');
          affordLabel = 'BARTER';
        } else {
          afford = gp >= e.price;
          reqLine = escHub(e.note);
          affordLabel = e.price + ' gp';
        }
        const owned = RS.Save ? RS.Save.stashCount(e.itemId) : 0;
        body += '<div class="shop-row">' +
          '<div class="shop-ico">' + RS.Icons.svg(e.def.icon) + '</div>' +
          '<div class="shop-info">' +
            '<strong>' + escHub(e.def.name) + (e.qty > 1 ? ' <em>×' + e.qty + '</em>' : '') + '</strong>' +
            '<span>' + reqLine + ' · In bank: ' + owned + '</span>' +
          '</div>' +
          '<button class="btn ' + (afford ? 'btn-primary' : 'btn-locked') + ' btn-sm" type="button" data-hub-act="shop-buy" data-entry="' + e.id + '">' + affordLabel + '</button>' +
        '</div>';
      }
      body += '</div>';
    } else {
      const rows = SH.sellableStash();
      if (!rows.length) {
        body = '<div class="hub-empty">No spare unequipped items in your Bank to sell right now.</div>';
      } else {
        body = '<div class="shop-grid">';
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          body += '<div class="shop-row">' +
            '<div class="shop-ico">' + RS.Icons.svg(r.def.icon) + '</div>' +
            '<div class="shop-info">' +
              '<strong>' + escHub(r.def.name) + ' <em>×' + r.count + '</em></strong>' +
              '<span>Sells for ' + r.unitPrice + ' gp each</span>' +
            '</div>' +
            '<div class="shop-sell-btns">' +
              '<button class="btn btn-primary btn-sm" type="button" data-hub-act="shop-sell" data-item="' + r.id + '" data-qty="1">Sell 1 (' + r.unitPrice + 'gp)</button>' +
              (r.count >= 5 ? '<button class="btn btn-ghost btn-sm" type="button" data-hub-act="shop-sell" data-item="' + r.id + '" data-qty="5">×5</button>' : '') +
              (r.count > 1 ? '<button class="btn btn-ghost btn-sm" type="button" data-hub-act="shop-sell" data-item="' + r.id + '" data-qty="' + r.count + '">All</button>' : '') +
            '</div>' +
          '</div>';
        }
        body += '</div>';
      }
    }

    // Haven Remembers: the cook’s pot acknowledges the real completed
    // provision run when the shop is opened from Bramble’s bar button.
    // Display-only — every buy/sell/category control is untouched.
    let rememberShop = '';
    if (hubState.npcId === 'shopkeeper' && havenDone('cooks_provision')) {
      rememberShop = '<div class="hub-dialogue-card haven-remember">' +
        '<div class="hub-sec-label">HAVEN REMEMBERS // PROVISIONER’S TABLE</div>' +
        '<p class="hub-dlg-line">Bramble ladles a portion before you ask and presses it into your hands \u2014 hot, trout-thick, free. \u201CThe Cook\u2019s Provision fed the Watch and the ward-line both, and you supplied half the pot. Haven eats first from you, raider \u2014 that is shopkeeper\u2019s honor.\u201D</p>' +
      '</div>';
    }

    return '<div class="shop-wrap">' +
      '<div class="hub-dlg-quote compact shop-quote">“Fair prices for runes, tools, steel, and raid salvage. Everything bought goes straight to your Bank.”</div>' +
      rememberShop +
      (hubState.notice ? '<div class="hub-notice">' + escHub(hubState.notice) + '</div>' : '') +
      top + body +
    '</div>';
  }

  function renderLampView() {
    const def = RS.ITEMS && RS.ITEMS[hubState.lampId];
    if (!def || !def.xpLamp || !RS.Skills) return '<div class="hub-empty">No lamp selected.</div>';
    setHubHeader('soul_gem', 'ANTIQUE XP LAMP // CHOOSE A SKILL', def.name.toUpperCase(), '+' + def.xpLamp + ' XP');
    const skills = RS.Skills.list();
    let h = '<div class="lamp-wrap"><div class="hub-dlg-quote compact">“A genie rises from the lamp. Choose any skill to imbue with +' + def.xpLamp + ' XP.”</div><div class="lamp-grid">';
    for (let i = 0; i < skills.length; i++) {
      const s = skills[i];
      h += '<button class="lamp-skill-btn" type="button" data-hub-act="lamp-use" data-skill="' + s.id + '" style="--sc:' + s.color + '">' +
        '<span class="lamp-sk-ico">' + RS.Icons.svg(s.icon) + '</span>' +
        '<span class="lamp-sk-txt"><strong>' + escHub(s.name) + '</strong><em>LV ' + s.level + '</em></span>' +
      '</button>';
    }
    h += '</div></div>';
    return h;
  }

  function renderHubModal() {
    if (!hubState.open || !el.hubBody) return;
    let html = '';
    if (hubState.mode === 'npc') html = renderNpcDialogueView();
    else if (hubState.mode === 'quests') html = renderQuestJournalView();
    else if (hubState.mode === 'slayer') html = renderSlayerView();
    else if (hubState.mode === 'shop') html = renderShopView();
    else if (hubState.mode === 'lamp') html = renderLampView();
    el.hubBody.innerHTML = html;
  }

  function handleHubClick(e) {
    const b = e.target.closest('[data-hub-act]');
    if (!b) return;
    const act = b.getAttribute('data-hub-act');
    if (act === 'ask-rumor') {
      const topic = b.getAttribute('data-topic');
      const rumor = HAVEN_RUMORS[topic];
      // Wrong NPC, wrong mode or unknown topic: ignore silently, never mutate the save.
      if (!rumor || rumor.npc !== hubState.npcId || hubState.mode !== 'npc') return;
      hubState.rumorTopic = hubState.rumorTopic === topic ? null : topic;
      RS.Audio.click();
      renderHubModal();
      return;
    }
    if (act === 'goto-tab') {
      const tab = b.getAttribute('data-tab');
      closeHubModal(true);
      setTab(tab);
      return;
    }
    if (act === 'open-quest') {
      hubState.questId = b.getAttribute('data-quest');
      hubState.mode = 'quests';
      hubState.notice = '';
      RS.Audio.click();
      renderHubModal();
      return;
    }
    if (act === 'select-quest') {
      hubState.questId = b.getAttribute('data-quest');
      hubState.notice = '';
      RS.Audio.click();
      renderHubModal();
      return;
    }
    if (act === 'start-quest') {
      const res = RS.Quests.start(b.getAttribute('data-quest'));
      if (res.ok) {
        RS.Audio.equip();
        hubState.notice = 'Quest started: ' + res.quest.title + '. Track progress in your HUD during raids!';
        renderAll();
        renderHubModal();
      } else {
        // Locked chapter / refused start: surface the reason, never a false
        // "quest started" success.
        RS.Audio.deny();
        hubState.notice = res.msg || 'Quest not started.';
        renderHubModal();
      }
      return;
    }
    if (act === 'turnin-quest') {
      const res = RS.Quests.turnIn(b.getAttribute('data-quest'));
      if (res.ok) {
        RS.Audio.extracted ? RS.Audio.extracted() : RS.Audio.equip();
        hubState.notice = 'Quest Complete! Received: ' + res.granted.join(' · ');
        renderAll();
        renderHubModal();
      } else {
        RS.Audio.deny();
        hubState.notice = res.msg;
        renderHubModal();
      }
      return;
    }
    if (act === 'slayer-assign') {
      if (hubState.mode !== 'slayer') return;
      // Always pass one argument so Slayer validates the current offer, even
      // when the attribute is missing. Only assign() rolls a random task.
      const res = RS.Slayer.assign(b.getAttribute('data-slayer-task'));
      if (res.ok) {
        RS.Audio.equip();
        hubState.notice = 'Assigned: ' + res.task.title + ' (' + res.task.area + ').';
        renderAll();
        renderHubModal();
      } else {
        // Refusal stays actionable on the board: the same two offers remain
        // (offers are deterministic) and the reason is shown. No success audio.
        RS.Audio.deny();
        hubState.notice = res.msg || 'Could not assign — try again.';
        renderHubModal();
      }
      return;
    }
    if (act === 'slayer-claim') {
      const res = RS.Slayer.claim();
      if (res.ok) {
        RS.Audio.extracted ? RS.Audio.extracted() : RS.Audio.equip();
        hubState.notice = 'Task complete! +' + res.points + ' Slayer Pts, +' + res.xp + ' Slayer XP, +' + res.coins + ' gp' + (res.streakBonus ? ' (5-STREAK 2× BONUS!)' : '') + '.';
        renderAll();
        renderHubModal();
      }
      return;
    }
    if (act === 'slayer-skip') {
      const res = RS.Slayer.skip();
      if (res.ok) {
        RS.Audio.click();
        hubState.notice = res.cost > 0 ? ('Task skipped (-' + res.cost + ' Slayer Pts).') : 'Task skipped.';
        renderAll();
        renderHubModal();
      }
      return;
    }
    if (act === 'slayer-buy') {
      const res = RS.Slayer.buyReward(b.getAttribute('data-reward'));
      if (res.ok) {
        RS.Audio.equip();
        hubState.notice = 'Purchased ' + res.entry.name + '!';
        renderAll();
        renderHubModal();
      } else {
        RS.Audio.deny();
        hubState.notice = res.msg;
        renderHubModal();
      }
      return;
    }
    if (act === 'slayer-tab') {
      hubState.slayerTab = b.getAttribute('data-slayertab') === 'shop' ? 'shop' : 'task';
      hubState.notice = '';
      RS.Audio.click();
      renderHubModal();
      return;
    }
    if (act === 'sage-id-npc' || act === 'sage-id-scroll') {
      if (!RS.Sockets || !RS.Sockets.identifyAllInStash) return;
      const res = RS.Sockets.identifyAllInStash(act === 'sage-id-npc');
      if (!res || !res.ok) {
        RS.Audio.deny();
        hubState.notice = (res && res.msg) || 'Nothing to identify.';
      } else {
        hubState.notice = 'Aldric identified ' + res.count + ' item' + (res.count === 1 ? '' : 's') + '.';
      }
      renderAll();
      renderHubModal();
      return;
    }
    if (act === 'shop-tab') {
      hubState.shopTab = b.getAttribute('data-shoptab');
      hubState.notice = '';
      RS.Audio.click();
      renderHubModal();
      return;
    }
    if (act === 'shop-cat') {
      hubState.shopCat = b.getAttribute('data-shopcat');
      hubState.notice = '';
      RS.Audio.click();
      renderHubModal();
      return;
    }
    if (act === 'shop-buy') {
      const res = RS.Shop.buy(b.getAttribute('data-entry'));
      if (res.ok) {
        RS.Audio.equip();
        hubState.notice = res.entry.materials
          ? 'Bartered ' + (res.entry.qty > 1 ? res.entry.qty + '× ' : '') + res.name + ' at the Elder\'s Commission.'
          : 'Bought ' + (res.entry.qty > 1 ? res.entry.qty + '× ' : '') + res.name + ' for ' + res.entry.price + ' gp.';
        renderAll();
        renderHubModal();
      } else {
        RS.Audio.deny();
        hubState.notice = res.msg;
        renderHubModal();
      }
      return;
    }
    if (act === 'shop-sell') {
      const res = RS.Shop.sell(b.getAttribute('data-item'), Number(b.getAttribute('data-qty') || 1));
      if (res.ok) {
        RS.Audio.equip();
        hubState.notice = 'Sold ' + res.count + '× ' + res.name + ' for +' + res.earned + ' gp.';
        renderAll();
        renderHubModal();
      } else {
        RS.Audio.deny();
        hubState.notice = res.msg;
        renderHubModal();
      }
      return;
    }
    if (act === 'lamp-use') {
      const sk = b.getAttribute('data-skill');
      const res = RS.Quests.useXpLamp(hubState.lampId, sk);
      if (res.ok) {
        RS.Audio.extracted ? RS.Audio.extracted() : RS.Audio.equip();
        closeHubModal(true);
        renderAll();
        showCampToast('Lamp granted +' + res.xp + ' ' + res.skillName + ' XP' + (res.levelsGained > 0 ? ' (LEVEL UP!)' : '') + '!', 'ok');
      } else {
        RS.Audio.deny();
      }
      return;
    }
  }

  function renderLogAndMarket() {
    if (!RS.Collection) return;
    const tot = RS.Collection.getCollectionTotals ? RS.Collection.getCollectionTotals() : { found: 0, total: 0 };
    if (el.logTabCount) el.logTabCount.textContent = tot.found + '/' + tot.total;
    if (el.logSummaryTag) el.logSummaryTag.textContent = tot.found + '/' + tot.total + ' SLOTS';
    if (el.logRoot) RS.Collection.renderLogPanel(el.logRoot, function () { renderTop(); renderStash(); renderLoadout(); renderLogAndMarket(); });
    const coins = (RS.Save && RS.Save.stashCount) ? RS.Save.stashCount('coins') : 0;
    if (el.marketTabCount) el.marketTabCount.textContent = '';
    if (el.marketSummaryTag) el.marketSummaryTag.textContent = (RS.Items && RS.Items.formatValue) ? RS.Items.formatValue(coins) : (coins + ' gp');
    if (el.marketRoot) RS.Collection.renderMarketPanel(el.marketRoot, function () { renderTop(); renderStash(); renderLoadout(); renderCraft(); renderLogAndMarket(); });
  }

  function renderAll() {
    hideCompare();
    renderTop();
    renderHubBar();
    renderFilters();
    renderBanner();
    renderLoadout();
    renderStash();
    renderSkills();
    renderBossLog();
    if (RS.Alchemy && RS.Alchemy.renderHomePanel) RS.Alchemy.renderHomePanel();
    renderLogAndMarket();
    if (RS.Followers && RS.Followers.renderHomePanel) RS.Followers.renderHomePanel();
    renderCraft();
    if (RS.Enchanting && RS.Enchanting.renderPanel) RS.Enchanting.renderPanel();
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
    state.search = '';
    if (el.stashSearch) el.stashSearch.value = '';
    if (el.stashSearchClear) el.stashSearchClear.classList.add('hidden');
    if (el.stashSort) el.stashSort.value = state.sort;
    state.tab = 'loadout';
    state.crafted = null;
    clearTimeout(craftClearT);
    clearCraftFeedback();
    hideDetail();
    el.base.setAttribute('data-tab', state.tab);
    RS.Save.validateLoadout(true);
    renderAll();
    if (RS.Gravestone && RS.Gravestone.startHomeTimer) RS.Gravestone.startHomeTimer(renderLoadout);
  }

  function hide() {
    closeHubModal(true);
    if (RS.Gravestone && RS.Gravestone.stopHomeTimer) RS.Gravestone.stopHomeTimer();
    hideDetail();
    state.picking = null;
    state.selected = null;
    state.crafted = null;
    clearTimeout(craftClearT);
    clearCraftFeedback();
  }

  function openBestiaryItem() {
    state.selected = null;
    hideDetail();
    setTab('bestiary');
  }

  RS.Home = {
    init,
    show,
    hide,
    setTab,
    renderAll,
    refresh: renderAll,
    openDetail,
    isOpen,
    openBestiaryItem: openBestiaryItem,
    onDeploy: null,
    onTitle: null,
    state,
  };
})();


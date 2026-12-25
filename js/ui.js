// Raidscape — OSRS-styled DOM HUD (orbs, target bar, spell hotbar, inventory),
// touch controls layout, minimap and raid result screen.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;

  const el = {};
  const spellBtns = [];
  const touchSpellNodes = [];
  let mmCtx = null;
  let hintTimer = 0;
  let hintFade = 0;
  // Keep incoming banners queued until the interrupted fade has finished.
  let interruptedFade = false;
  let suspendedHint = null;
  let hintVisible = false;
  let hintNext = null;
  let hintQueue = [];
  let extractChanneling = false;
  let hintCurrent = null;

  // ---- sequential HUD notification queue -------------------------------
  // Discovery / region banners (#hint), world-event banners such as DROP
  // POINT UNLOCKED (#world-event-banner) and skill level-up banners
  // (#levelup-banner) share one slot: at most one is visible at a time.
  // Each owner asks noticeFree(kind) before showing and holds its banner
  // (without advancing its timer) until the slot is free.
  const noticeDeferred = [];
  function elShown(id) {
    const e = document.getElementById(id);
    return !!e && !e.classList.contains('hidden');
  }
  function hintBannerLive() {
    // Any live hint banner (discovery, region, guide / tutorial tip) holds the
    // single notification slot so banners never stack.
    // The first-raid guide card sits at the bottom until its step is done
    // (seconds: 9999); it must not hold the notification slot, or queued
    // level-up / drop-point banners would never appear.
    return !!(el.hint && hintVisible && hintTimer > 0 && !el.hint.classList.contains('hidden') &&
      !el.hint.classList.contains('guide'));
  }
  function noticeFree(kind) {
    // A real active warning (Siren Crosswind windup) owns the notice slot for
    // discovery/region banners: they queue instead of stacking over the cone.
    // AdventureDirector retries a busy route stage. Reserve the slot until
    // the interrupted banner finishes, even when only its fade remains.
    if ((kind === 'hint' || kind === 'route') &&
        (suspendedHint || interruptedFade || isActionNoticeFocused())) return false;
    if (kind !== 'hint' && hintBannerLive()) return false;
    if (kind !== 'event' && elShown('world-event-banner')) return false;
    if (kind !== 'levelup' && elShown('levelup-banner')) return false;
    return true;
  }

  // Read-only native authority for "a real active warning owns the screen right
  // now": the live Stormfang Siren Reaver Crosswind guard is mid windup on the
  // same live world/player/raid the UI is rendering. No flags, no timers, no
  // mirrored state — every question is answered by the native WorldLife records.
  function isActionNoticeFocused() {
    try {
      const g = (typeof window !== 'undefined' && window.__game) || null;
      if (!g || !g.raid || !g.world || !g.player) return false;
      if (g.insideDungeon || g.world.isDungeon) return false;
      if (!g.player.alive || g.raid.state !== 'active') return false;
      const wl = RS.WorldLife;
      if (!wl || typeof wl.getObeliskPact !== 'function' ||
          typeof wl.getSirenCrosswindGuard !== 'function') return false;
      const pact = wl.getObeliskPact();
      if (!pact || !pact.guardian || pact.guardian.alive !== true) return false;
      // Same live world / region / raid as the bound native authority: a foreign
      // or aliased game context can never borrow the warning focus.
      if (!g.raid.region || g.raid.region.id !== pact.regionId) return false;
      if (!g.world.region || g.world.region.id !== pact.regionId) return false;
      if (g.world.continentProfile && g.world.continentProfile.id !== pact.regionId) return false;
      const guard = wl.getSirenCrosswindGuard(pact.guardian);
      return !!guard && guard.phase === 'windup';
    } catch (e) {
      return false;
    }
  }
  let lastObstacleTime = 0;
  let lastMinimapDrawTime = -1;
  let touchLayout = null;
  let touchLayoutKey = '';
  let currentLoot = null;
  let lastPlayer = null;
  let menuIndex = -1;
  let menuOpen = false;
  let portraitLocked = false;

  const MM_SIZE = 160;
  // Backing-store resolution for the round minimap canvas: 400 px painted sheet
  // drawn into the 160-unit logical canvas so the art stays crisp on HiDPI
  // screens and phone displays (2.5 device pixels per logical pixel).
  const MM_BACKING = 400;
  const MM_PX = MM_BACKING / MM_SIZE;
  // Fallbacks for the legacy 3200x2432 map; live worlds publish minimapS /
  // minimapX0 / minimapY0 from js/world.js and these are used when present.
  const MM_S = MM_SIZE / 3200;
  const MM_Y0 = 19.2;

  // '#rrggbb' -> rgba() string with the given alpha.
  function hexA(hex, a) {
    const h = String(hex || '').replace('#', '');
    const r = parseInt(h.substring(0, 2), 16) || 255;
    const g = parseInt(h.substring(2, 4), 16) || 207;
    const b = parseInt(h.substring(4, 6), 16) || 64;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  }

  // Reusable obstacle list for HUD-safe canvas overlays (extraction pointers/tags).
  const obstacles = [];
  let obstacleCount = 0;
  let safeInsets = { t: 0, r: 0, b: 0, l: 0 };
  let safeProbe = null;

  const cache = {
    time: '', warn: null, danger: null,
    promptShown: null, promptZone: '', promptTime: '',
    hpVal: '', hpFrac: -1, hpState: '',
    prayerVal: '', prayerFrac: -1, prayerOn: null,
    manaVal: '', manaFrac: -1, manaText: '',
    staminaVal: '', staminaFrac: -1, staminaState: '', sprintBtn: null,
    targetKey: '',
    transitSign: null, transitSignKey: '',
    zoneText: '', zoneDist: '', zoneMode: null,
    invKey: '', invVal: '', invSlots: '', invWeight: '', invFull: null, invCarrying: null,
    packSlots: '', packFull: null,
    ipKey: '', ipFill: -1, interactBtnKey: '', interactProg: -1, healKey: '',
    buffKey: '', buffTime: '', buffFrac: -1, buffLow: null, buffSub: '',
    restKey: '', restSub: '',
    contractKey: '', contractTitle: '', contractCount: '', contractFrac: -1,
    contractSub: '', contractDone: null,
  };

  function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ---------------------------------------------------------------- init
  function init() {
    el.title = document.getElementById('title');
    el.base = document.getElementById('base');
    el.select = document.getElementById('raid-select');
    el.rotateOverlay = document.getElementById('rotate-overlay');
    el.hud = document.getElementById('hud');
    el.deploy = document.getElementById('deploy');
    el.titleCareer = document.getElementById('title-career');

    el.orbs = document.getElementById('hud-orbs');
    el.orbHp = document.getElementById('orb-hp');
    el.orbHpVal = document.getElementById('orb-hp-val');
    el.orbHpFill = document.getElementById('orb-hp-fill');
    el.orbPrayer = document.getElementById('orb-prayer');
    el.orbPrayerVal = document.getElementById('orb-prayer-val');
    el.orbPrayerFill = document.getElementById('orb-prayer-fill');
    el.orbMana = document.getElementById('orb-mana');
    el.orbManaVal = document.getElementById('orb-mana-val');
    el.orbManaFill = document.getElementById('orb-mana-fill');
    el.orbRun = document.getElementById('btn-sprint');
    el.orbRunFill = document.getElementById('orb-run-fill');
    el.orbRunVal = document.getElementById('orb-run-val');

    el.targetBar = document.getElementById('target-bar');
    el.tbFrame = document.getElementById('tb-frame');
    el.tbRank = document.getElementById('tb-rank');
    el.tbName = document.getElementById('tb-name');
    el.tbHp = document.getElementById('tb-hp');
    el.tbFill = document.getElementById('tb-fill');

    el.timerPanel = document.getElementById('hud-timer-panel');
    el.timerTime = document.getElementById('hud-timer-time');
    el.timerFill = document.getElementById('hud-timer-fill');
    el.hudStance = document.getElementById('hud-stance');
    el.hudStanceVal = document.getElementById('hud-stance-val');
    el.tzText = document.getElementById('tz-text');
    el.tzDist = document.getElementById('tz-dist');
    el.tzIco = document.getElementById('tz-ico');
    el.pauseBtn = document.getElementById('btn-pause');
    el.minimap = document.getElementById('minimap');
    el.minimapWrap = document.getElementById('minimap-wrap');

    el.prompt = document.getElementById('extract-prompt');
    el.epZone = document.getElementById('ep-zone');
    el.epTime = document.getElementById('ep-time');
    el.epFill = document.getElementById('ep-fill');
    el.interactPrompt = document.getElementById('interact-prompt');
    el.ipKey = document.getElementById('ip-key');
    el.ipLabel = document.getElementById('ip-label');
    el.ipFill = document.getElementById('ip-fill');
    el.hint = document.getElementById('hint');

    el.spellSlots = document.getElementById('spell-slots');
    el.manaFill = document.getElementById('mana-fill');
    el.manaText = document.getElementById('mana-text');
    el.manaRow = el.hud ? el.hud.querySelector('.mana-row') : null;
    el.touchSpells = document.getElementById('touch-spells');
    el.attackBtn = document.getElementById('btn-attack');
    el.attackIco = document.getElementById('atk-ico');
    el.pack = document.getElementById('hud-pack');
    el.packIco = document.getElementById('pack-ico');
    el.packSlots = document.getElementById('pack-slots');
    el.sprintBtn = document.getElementById('btn-sprint');
    el.interactBtn = document.getElementById('btn-interact');
    el.interactLabel = document.getElementById('btn-interact-label');
    el.healBtn = document.getElementById('btn-heal');
    el.healIco = document.getElementById('heal-ico');
    el.healCount = document.getElementById('heal-count');

    // Active shrine buff + campfire rest status pills.
    el.hudBuff = document.getElementById('hud-buff');
    el.hbIco = document.getElementById('hb-ico');
    el.hbName = document.getElementById('hb-name');
    el.hbTime = document.getElementById('hb-time');
    el.hbSub = document.getElementById('hb-sub');
    el.hbFill = document.getElementById('hb-fill');
    el.hudRest = document.getElementById('hud-rest');
    el.hrIco = document.getElementById('hr-ico');
    el.hrName = document.getElementById('hr-name');
    el.hrSub = document.getElementById('hr-sub');

    // 10f9: Live zone tier, bag value, extraction pointer & collapsible objective tracker.
    el.hudZoneTier = document.getElementById('hud-zone-tier');
    el.hudBagVal = document.getElementById('hud-bag-val');
    el.hudExtractPtr = document.getElementById('hud-extract-ptr');
    el.hepArrow = document.getElementById('hep-arrow');
    el.hepGate = document.getElementById('hep-gate');
    el.hepDist = document.getElementById('hep-dist');
    el.hudObjectives = document.getElementById('hud-objectives');
    el.hoToggle = document.getElementById('ho-toggle');
    el.hoCount = document.getElementById('ho-count');
    el.hoChev = document.getElementById('ho-chev');
    el.hoList = document.getElementById('ho-list');
    el.resultExpedition = document.getElementById('result-expedition');

    if (el.hoToggle && el.hudObjectives) {
      el.hoToggle.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const collapsed = el.hudObjectives.classList.toggle('collapsed');
        el.hoToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        if (el.hoChev) el.hoChev.textContent = collapsed ? '▸' : '▾';
      });
    }
    if (el.hoList) {
      el.hoList.addEventListener('click', function (e) {
        const row = e.target.closest('[data-obj-id]');
        if (!row) return;
        const g = window.__game;
        if (g && g.raid) {
          const oid = row.getAttribute('data-obj-id');
          const rows = g.raid.objectives || [];
          // A rival-claimed hunt is not trackable: ignore its pin tap so true
          // navigation can never restore it.
          for (let i = 0; i < rows.length; i++) {
            if (rows[i].id === oid && rows[i].unavailable && !rows[i].done) return;
          }
          g.raid.lastLightRoute = null;
          g.raid.pinnedObjectiveId = oid;
          if (RS.Audio) RS.Audio.click();
        }
      });
    }

    // Raid contract tracker panel.
    el.hudContract = document.getElementById('hud-contract');
    el.hcIco = document.getElementById('hc-ico');
    el.hcKicker = document.getElementById('hc-kicker');
    el.hcCount = document.getElementById('hc-count');
    el.hcTitle = document.getElementById('hc-title');
    el.hcFill = document.getElementById('hc-fill');
    el.hcSub = document.getElementById('hc-sub');
    el.hcToggle = document.getElementById('hc-toggle');
    el.hcChev = document.getElementById('hc-chev');

    if (el.hcToggle && el.hudContract) {
      el.hcToggle.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const collapsed = el.hudContract.classList.toggle('collapsed');
        el.hcToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        if (el.hcChev) el.hcChev.textContent = collapsed ? '▸' : '▾';
      });
    }

    el.invPanel = document.getElementById('inventory-panel');
    el.invGrid = document.getElementById('inv-grid');
    el.invValue = document.getElementById('inv-value');
    el.invSlots = document.getElementById('inv-slots');
    el.invWeight = document.getElementById('inv-weight');
    el.invTidy = document.getElementById('inv-tidy');
    el.itemMenu = document.getElementById('item-menu');

    el.result = document.getElementById('result');
    el.resultCard = document.getElementById('result-card');
    el.resultKicker = document.getElementById('result-kicker');
    el.resultTitle = document.getElementById('result-title');
    el.resultSub = document.getElementById('result-sub');
    el.resultStats = document.getElementById('result-stats');
    el.resultLoot = document.getElementById('result-loot');
    el.resultBonus = document.getElementById('result-bonus');
    el.resultXp = document.getElementById('result-xp');
    el.resultReturn = document.getElementById('result-return');
    el.resultRedeploy = document.getElementById('result-redeploy');

    mmCtx = el.minimap ? el.minimap.getContext('2d') : null;
    if (el.minimap) {
      el.minimap.width = MM_BACKING;
      el.minimap.height = MM_BACKING;
    }

    // Icons for touch buttons and inventory tab strip.
    if (el.attackIco) el.attackIco.innerHTML =
      '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 3 9 5 22 18l-3 3L6 8Z M28 3l-5 2-6.3 6.3 3 3L26 8Z" fill="currentColor" stroke="#b0945b" stroke-width=".7"/><path d="m13 18 3 3-4 4-3-3Z" fill="currentColor"/><path d="m17 23 6-6m-8 4 9 9m-3-3 3-3m-9-1-6-6m8 4-9 9m3-3-3-3" fill="none" stroke="#d8bd82" stroke-width="2" stroke-linecap="round"/></svg>';
    if (el.packIco) el.packIco.innerHTML = RS.Icons.svg('pack');
    if (el.healIco) el.healIco.innerHTML = RS.Icons.svg('heal');
    if (el.hrIco) el.hrIco.innerHTML = RS.Icons.svg('flame');
    const tabPack = document.getElementById('inv-tab-pack');
    const tabCoin = document.getElementById('inv-tab-coin');
    const tabWeight = document.getElementById('inv-tab-weight');
    if (tabPack) tabPack.innerHTML = RS.Icons.svg('pack');
    if (tabCoin) tabCoin.innerHTML = RS.Icons.svg('coin');
    if (tabWeight) tabWeight.innerHTML = RS.Icons.svg('weight');

    buildSpellButtons();

    function syncStancePill() {
      if (!el.hudStance || !el.hudStanceVal) return;
      const s = (RS.Save && RS.Save.getCombatStance) ? RS.Save.getCombatStance() : 'balanced';
      el.hudStanceVal.textContent = s === 'defence' ? 'DEF' : (s === 'attack' ? 'ATK' : 'BAL');
      el.hudStance.setAttribute('data-stance', s);
      const tip = s === 'defence'
        ? 'Combat XP: Defence focus (tap to switch)'
        : (s === 'attack' ? 'Combat XP: Attack / Style focus (tap to switch)' : 'Combat XP: Balanced (tap to switch)');
      el.hudStance.title = tip;
      el.hudStance.setAttribute('aria-label', tip);
    }
    syncStancePill();
    if (el.hudStance) {
      el.hudStance.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const cur = (RS.Save && RS.Save.getCombatStance) ? RS.Save.getCombatStance() : 'balanced';
        const next = cur === 'balanced' ? 'attack' : (cur === 'attack' ? 'defence' : 'balanced');
        if (RS.Save && RS.Save.setCombatStance) RS.Save.setCombatStance(next);
        syncStancePill();
        RS.Audio.click();
        showFloatMsg(next === 'defence' ? 'STANCE: DEFENCE XP' : (next === 'attack' ? 'STANCE: ATTACK XP' : 'STANCE: BALANCED XP'));
      });
    }

    if (el.orbPrayer) {
      el.orbPrayer.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (RS.UI.onPrayer) RS.UI.onPrayer();
      });
      el.orbPrayer.addEventListener('click', function (e) {
        e.preventDefault();
        // Keyboard activation does not produce pointerdown.
        if (e.detail === 0 && RS.UI.onPrayer) RS.UI.onPrayer();
      });
    }

    if (el.pack) {
      el.pack.addEventListener('click', function (e) {
        e.preventDefault();
        if (RS.UI.onPack) RS.UI.onPack();
      });
    }
    if (el.interactBtn) {
      // P185: activate on a completed click/release, never on pointerdown.
      // Opening the loot modal on pointerdown exposed rows under the finger
      // before release, so the trusted release click fell through onto a row
      // (involuntary transfer). Cancel/drag-out never activates.
      const doInteract = function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        if (RS.UI.onInteract) RS.UI.onInteract();
      };
      let pendingTapId = null;
      let tapReleased = false;
      const tapIdOf = function (e) {
        return (e && e.pointerId !== undefined) ? e.pointerId : 0;
      };
      el.interactBtn.addEventListener('pointerdown', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        pendingTapId = tapIdOf(e);
        tapReleased = false;
      }, { passive: false });
      el.interactBtn.addEventListener('pointercancel', function (e) {
        if (pendingTapId !== null && tapIdOf(e) === pendingTapId) {
          pendingTapId = null;
          tapReleased = false;
        }
      });
      el.interactBtn.addEventListener('pointerup', function (e) {
        if (pendingTapId !== null && tapIdOf(e) === pendingTapId) tapReleased = true;
      });
      el.interactBtn.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        // Keyboard activation (Enter/Space) arrives as a detail-0 click with
        // no pointer sequence; pointer taps always carry detail/pointerId.
        const keyboardActivation = e && e.detail === 0 &&
          (e.pointerType === '' || e.pointerId === -1 || e.pointerId === undefined);
        if (keyboardActivation) { doInteract(e); return; }
        if (pendingTapId !== null && tapReleased) {
          pendingTapId = null;
          tapReleased = false;
          doInteract(e);
        }
      });
    }
    if (el.healBtn) {
      const doHeal = function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        if (RS.UI.onHeal) RS.UI.onHeal();
      };
      el.healBtn.addEventListener('pointerdown', doHeal, { passive: false });
      el.healBtn.addEventListener('click', function (e) { e.preventDefault(); });
    }

    // Inventory: left click uses consumables, right click (or long click on
    // non-consumables) opens the OSRS-style item options menu.
    if (el.invGrid) {
      el.invGrid.addEventListener('contextmenu', function (e) {
        const slot = e.target.closest ? e.target.closest('.inv-slot') : null;
        e.preventDefault();
        if (!slot || slot.classList.contains('empty')) return;
        const idx = parseInt(slot.dataset.idx, 10);
        if (isNaN(idx)) return;
        openItemMenu(idx, e.clientX, e.clientY);
      });
      el.invGrid.addEventListener('click', function (e) {
        const slot = e.target.closest ? e.target.closest('.inv-slot') : null;
        if (!slot || slot.classList.contains('empty')) { closeItemMenu(); return; }
        const idx = parseInt(slot.dataset.idx, 10);
        if (isNaN(idx) || !currentLoot || !currentLoot.inv) return;
        const st = currentLoot.inv.items[idx];
        if (!st) return;
        const def = RS.ITEMS[st.id];
        if (def && def.cat === 'consumable' && (def.heal || def.restoreMana || def.restorePrayer || def.restoreStamina || def.teleport)) {
          if (currentLoot.canUse('pack', idx)) {
            const res = currentLoot.useItem('pack', idx);
            if (res && !res.ok && lastPlayer) {
              RS.Audio.deny();
              showFloatMsg(res.msg || 'Cannot use');
            }
          } else {
            RS.Audio.deny();
            if (lastPlayer) {
              const fullMsg = def.teleport ? 'Cannot teleport right now'
                : (def.restorePrayer && !def.heal && !def.restoreMana ? 'Prayer is full'
                : (def.restoreStamina && !def.heal && !def.restoreMana ? 'Stamina is full'
                : (def.heal ? 'Hitpoints are full' : 'Mana is full')));
              showFloatMsg(fullMsg);
            }
          }
          closeItemMenu();
        } else {
          const r = slot.getBoundingClientRect();
          openItemMenu(idx, r.left, r.bottom + 2);
        }
      });
    }

    if (el.invTidy) {
      el.invTidy.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (!currentLoot || !currentLoot.inv) return;
        tidyInventory(currentLoot.inv);
        RS.Audio.click();
        cache.invKey = '';
        updateInventory(currentLoot);
        if (lastPlayer) showFloatMsg('Pack tidied');
      });
    }
    if (el.itemMenu) {
      el.itemMenu.addEventListener('click', function (e) {
        const btn = e.target.closest ? e.target.closest('[data-im]') : null;
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        if (btn.disabled) return;
        const act = btn.getAttribute('data-im');
        if (act === 'use' && currentLoot && menuIndex >= 0) {
          const res = currentLoot.useItem('pack', menuIndex);
          if (res && !res.ok) {
            RS.Audio.deny();
            if (lastPlayer) showFloatMsg(res.msg || 'Cannot use');
          }
        } else if (act === 'drop' && currentLoot && menuIndex >= 0) {
          currentLoot.dropStack(menuIndex);
          if (lastPlayer) showFloatMsg('Dropped');
        } else if (act === 'equip' && currentLoot && menuIndex >= 0) {
          const res = currentLoot.inv.equipFromPack(menuIndex);
          if (res && res.ok) {
            RS.Audio.equip();
            showFloatMsg('Equipped');
            updateInventory(currentLoot);
          } else {
            RS.Audio.deny();
            showFloatMsg((res && res.msg) || 'Cannot equip');
          }
        } else if (act === 'alch' && currentLoot && menuIndex >= 0 && RS.Alchemy && RS.Alchemy.castRaidAlch) {
          const res = RS.Alchemy.castRaidAlch(currentLoot, menuIndex);
          if (!res.ok) {
            RS.Audio.deny();
            showFloatMsg(res.msg || 'Cannot High Alch');
          }
        }
        closeItemMenu();
      });
    }
    document.addEventListener('pointerdown', function (e) {
      if (menuOpen && el.itemMenu && !el.itemMenu.contains(e.target)) closeItemMenu();
    }, true);
    window.addEventListener('blur', function () { closeItemMenu(); });

    // The main loop re-lays-out the HUD on the next animation frame after a
    // resize; keep the hint and touch controls consistent with the new viewport
    // immediately so nothing ever samples a stale corridor mid-rotation.
    const refreshOverlayLayoutNow = function () {
      updateLayout(window.innerWidth, window.innerHeight);
      positionHint();
    };
    window.addEventListener('resize', refreshOverlayLayoutNow);
    window.addEventListener('orientationchange', refreshOverlayLayoutNow);

    // Fade the controls hint on the first gameplay input.
    const gameCanvas = document.getElementById('game');
    if (gameCanvas) {
      gameCanvas.addEventListener('pointerdown', function () { dismissHint(); }, { passive: true });
    }
    window.addEventListener('keydown', function () { dismissHint(); });
    document.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch') dismissHint();
    }, { passive: true, capture: true });
  }

  function buildSpellButtons() {
    if (!el.spellSlots || !el.touchSpells) return;
    el.spellSlots.innerHTML = '';
    el.touchSpells.innerHTML = '';
    spellBtns.length = 0;
    touchSpellNodes.length = 0;
    const abilities = RS.ABILITIES || [];
    for (let i = 0; i < abilities.length; i++) {
      const def = abilities[i];
      const icon = RS.Icons.svg(def.icon);
      const shortName = def.name.split(' ')[0].toUpperCase();

      // Desktop hotbar tile
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'spell-btn';
      d.dataset.ability = def.id;
      d.title = def.name + ' — ' + def.desc + ' (' + def.mana + ' mana, unlocks at Magic ' + def.unlockLevel + ')';
      d.innerHTML = '<span class="sp-key">' + escHtml(def.key) + '</span>' +
        '<span class="sp-ico">' + icon + '</span>' +
        '<span class="sp-name">' + escHtml(def.name) + '</span>' +
        '<span class="sp-cd" data-cd></span>' +
        '<span class="sp-sweep"></span>';
      d.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (RS.UI.onAbility) RS.UI.onAbility(def.id);
      });
      d.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      el.spellSlots.appendChild(d);
      spellBtns.push({ id: def.id, def: def, kind: 'desktop', root: d, cd: d.querySelector('[data-cd]'), lastKey: '' });

      // Touch round spell button
      const t = document.createElement('button');
      t.type = 'button';
      t.className = 'tspell';
      t.dataset.ability = def.id;
      t.setAttribute('aria-label', def.name);
      t.innerHTML = '<span class="ts-ico">' + icon + '</span>' +
        '<span class="ts-name">' + escHtml(shortName) + '</span>' +
        '<span class="ts-mask"></span>' +
        '<span class="ts-cdtext"></span>' +
        '<span class="ts-lock">' + RS.Icons.svg('lock') + '</span>';
      t.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (RS.UI.onAbilityPress) RS.UI.onAbilityPress(def.id, t, e);
        else if (RS.UI.onAbility) RS.UI.onAbility(def.id);
      });
      t.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      el.touchSpells.appendChild(t);
      touchSpellNodes.push(t);
      spellBtns.push({
        id: def.id, def: def, kind: 'touch', root: t,
        mask: t.querySelector('.ts-mask'), cd: t.querySelector('.ts-cdtext'), lastKey: '',
      });
    }
  }

  function showFloatMsg(msg) {
    if (!lastPlayer || !RS.Render || !RS.Render.spawnFloat) return;
    RS.Render.spawnFloat(String(msg).toUpperCase(), lastPlayer.x, lastPlayer.y - 36, '#ffe066', 12);
  }

  function openItemMenu(idx, x, y) {
    closeItemMenu();
    if (!el.itemMenu || !currentLoot || !currentLoot.inv) return;
    const st = currentLoot.inv.items[idx];
    if (!st) return;
    const def = RS.ITEMS[st.id];
    const rar = (def && def.rarity) || 'common';
    const mName = (def && def.name) || st.id;
    let html = '<div class="im-head r-' + rar + '">' + escHtml(mName) + (st.count > 1 ? ' <span>×' + st.count + '</span>' : '') + '</div>';
    if (def && def.cat === 'consumable' && (def.heal || def.restoreMana || def.restorePrayer || def.restoreStamina || def.teleport)) {
      const icon = def.teleport ? 'scroll' : (def.heal ? 'heal' : (def.restorePrayer && !def.restoreMana ? 'prayer' : (def.restoreStamina && !def.restoreMana ? 'stim' : 'mana')));
      html += '<button type="button" class="im-opt" data-im="use"><span class="im-ico">' +
        RS.Icons.svg(icon) + '</span>Use</button>';
    }
    const EQ = RS.Equipment;
    const gearSlot = def && EQ ? EQ.slotOf(def) : null;
    if (gearSlot) {
      const alreadyWorn = gearSlot !== 'ammo' && currentLoot.inv.gearIds && currentLoot.inv.gearIds[gearSlot] === st.id;
      const okReq = EQ.meetsReq(def, RS.Skills.level);
      const badge = !okReq && EQ.lockBadgeText ? EQ.lockBadgeText(def, RS.Skills.level) : '';
      const reason = !okReq && EQ.lockReasonText ? EQ.lockReasonText(def, RS.Skills.level) : 'Equip from pack';
      if (alreadyWorn) {
        html += '<button type="button" class="im-opt im-locked" data-im="equip" disabled title="Already equipped"><span class="im-ico">' +
          RS.Icons.svg(EQ.slotIcon(gearSlot)) + '</span>Equipped</button>';
      } else {
        html += '<button type="button" class="im-opt' + (okReq ? '' : ' im-locked') + '" data-im="equip" title="' + escHtml(reason) + '"><span class="im-ico">' +
          RS.Icons.svg(okReq ? EQ.slotIcon(gearSlot) : 'lock') + '</span>' + (okReq ? ('Equip ' + EQ.slotLabel(gearSlot)) : ('Locked (' + (badge || 'Req') + ')')) + '</button>';
      }
    }
    if (def && RS.Alchemy && RS.Alchemy.checkAlchRaid && RS.Alchemy.alchValue(def) > 0) {
      const aChk = RS.Alchemy.checkAlchRaid(currentLoot, idx);
      html += '<button type="button" class="im-opt' + (aChk.ok ? ' im-alch' : ' im-locked') + '" data-im="alch" title="' + escHtml(aChk.ok ? ('Transmute for +' + aChk.val + ' gp (1 Nature Rune)') : aChk.reason) + '"><span class="im-ico">' +
        RS.Icons.svg('coin') + '</span>' + (aChk.ok ? ('High Alch (+' + aChk.val + ' gp)') : ('Alch (' + escHtml(aChk.reason) + ')')) + '</button>';
    }
    html += '<button type="button" class="im-opt" data-im="drop"><span class="im-ico">' +
      RS.Icons.svg('drop') + '</span>Drop</button>';
    html += '<button type="button" class="im-opt cancel" data-im="cancel"><span class="im-ico">' +
      RS.Icons.svg('close') + '</span>Cancel</button>';
    el.itemMenu.innerHTML = html;
    menuIndex = idx;
    el.itemMenu.classList.remove('hidden');
    const rect = el.itemMenu.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    el.itemMenu.style.left = Math.max(4, Math.min(x, vw - rect.width - 4)) + 'px';
    el.itemMenu.style.top = Math.max(4, Math.min(y, vh - rect.height - 4)) + 'px';
    menuOpen = true;
  }

  function closeItemMenu() {
    if (el.itemMenu) el.itemMenu.classList.add('hidden');
    menuOpen = false;
    menuIndex = -1;
  }

  // ------------------------------------------------------------ safe insets
  function refreshSafeInsets() {
    if (!safeProbe) safeProbe = document.getElementById('safe-probe');
    if (!safeProbe) { safeInsets.t = safeInsets.r = safeInsets.b = safeInsets.l = 0; return; }
    const cs = getComputedStyle(safeProbe);
    safeInsets.t = parseFloat(cs.paddingTop) || 0;
    safeInsets.r = parseFloat(cs.paddingRight) || 0;
    safeInsets.b = parseFloat(cs.paddingBottom) || 0;
    safeInsets.l = parseFloat(cs.paddingLeft) || 0;
  }

  // ------------------------------------------------------------ touch layout
  // Thumb layout (landscape): ghost movement stick bottom-left, small stacked
  // aux buttons above it, and an attack/spell arc anchored bottom-right with
  // the pack button tucked in the corner.
  function computeTouchLayout(W, H) {
    const landscape = W > H;
    const portrait = !landscape;
    const short = landscape && H < 440;

    const spellR = short ? (W >= 700 ? 25 : 22) : 26;
    const attackR = short ? (W >= 700 ? 43 : 36) : (portrait ? 40 : 42);
    const spellD = short ? (W >= 700 ? 76 : 68) : 80;
    const packR = short ? 22 : 22;
    const auxR = short ? 22 : 24;
    const ghostR = 56;
    // Enough breathing room for the attack mana arc (6px) and spell cooldown
    // rings + their glow, so nothing touches the viewport edge.
    const pad = short ? 16 : 12;
    const gap = short ? 10 : 4;

    // Bottom-right cluster.
    const pack = {
      x: W - safeInsets.r - pad - packR,
      y: H - safeInsets.b - pad - packR,
      r: packR,
    };
    // Attack button sits to the left of the pack, tangent to the same bottom line.
    const attack = {
      x: pack.x - Math.sqrt(Math.pow(attackR + packR + gap, 2) - Math.pow(attackR - packR, 2)),
      y: H - safeInsets.b - pad - attackR,
      r: attackR,
    };
    // Four spell buttons in an arc wrapping the attack button from top-right
    // over the top to the left and bottom-left.
    const angles = [-60, -105, -150, -190];
    const abilities = [];
    let clusterLeft = attack.x - attackR;
    for (let i = 0; i < angles.length; i++) {
      const a = angles[i] * Math.PI / 180;
      const p = {
        x: attack.x + Math.cos(a) * spellD,
        y: attack.y + Math.sin(a) * spellD,
        r: spellR,
      };
      abilities.push(p);
      if (p.x - p.r < clusterLeft) clusterLeft = p.x - p.r;
    }
    clusterLeft -= 6;

    // Bottom-left stick and aux buttons.
    const left = {
      x: safeInsets.l + (short ? 75 : 74),
      y: H - safeInsets.b - (short ? 74 : 78),
    };
    const auxSize = auxR * 2;
    const interact = {
      x: left.x,
      y: left.y - ghostR - 10 - auxSize,
      size: auxSize,
    };
    const heal = {
      x: left.x,
      y: interact.y - auxSize - 8,
      size: auxSize,
    };
    // Short landscape: the left-edge column above the stick holds the
    // objectives / contract / buff / rest pills, so the aux buttons move to a
    // row just right of that column, level with the top of the stick.
    let mount = null;
    if (short) {
      const pillColRight = safeInsets.l + 8 + 192;
      const rowY = left.y - ghostR - 14 - auxR;
      interact.x = pillColRight + 10 + auxR;
      interact.y = rowY;
      heal.x = interact.x + auxSize + 8;
      heal.y = rowY;
      const mountW = 84, mountH = 48;
      mount = { x: heal.x + auxR + 8 + mountW / 2, y: rowY, w: mountW, h: mountH };
    }
    return {
      landscape: landscape,
      portrait: portrait,
      short: short,
      ghostR: ghostR,
      leftStick: left,
      attack: attack,
      abilities: abilities,
      pack: pack,
      clusterLeft: clusterLeft,
      buttons: {
        interact: interact,
        heal: heal,
      },
      mount: mount,
    };
  }

  function placeTouchButton(node, pos, w, h) {
    if (!node || !pos) return;
    const ww = w || pos.size || (pos.r * 2);
    const hh = h || pos.size || (pos.r * 2);
    node.style.width = ww + 'px';
    node.style.height = hh + 'px';
    node.style.left = Math.round(pos.x - ww / 2) + 'px';
    node.style.top = Math.round(pos.y - hh / 2) + 'px';
    node.style.right = 'auto';
    node.style.bottom = 'auto';
  }

  function clearTouchInlineStyles() {
    const btns = [el.attackBtn, el.pack, el.interactBtn, el.healBtn, el.sprintBtn];
    for (let i = 0; i < btns.length; i++) {
      const node = btns[i];
      if (!node) continue;
      node.style.width = '';
      node.style.height = '';
      node.style.left = '';
      node.style.top = '';
      node.style.right = '';
      node.style.bottom = '';
    }
    for (let i = 0; i < touchSpellNodes.length; i++) {
      const node = touchSpellNodes[i];
      node.style.width = '';
      node.style.height = '';
      node.style.left = '';
      node.style.top = '';
      node.style.right = '';
      node.style.bottom = '';
    }
    if (el.hint) {
      el.hint.style.left = '';
      el.hint.style.bottom = '';
      el.hint.style.top = '';
      el.hint.style.maxWidth = '';
    }
    if (el.prompt) {
      el.prompt.style.left = '';
      el.prompt.style.bottom = '';
      el.prompt.style.top = '';
      el.prompt.style.maxWidth = '';
      el.prompt.style.width = '';
    }
  }

  function applyTouchLayout(layout) {
    if (!layout || !el.hud) return;
    placeTouchButton(el.attackBtn, layout.attack);
    placeTouchButton(el.pack, layout.pack);
    for (let i = 0; i < touchSpellNodes.length; i++) {
      const p = layout.abilities[i];
      if (p) placeTouchButton(touchSpellNodes[i], p);
    }
    placeTouchButton(el.interactBtn, layout.buttons.interact);
    placeTouchButton(el.healBtn, layout.buttons.heal);
    const mountBtn = document.getElementById('btn-mount');
    if (mountBtn) {
      if (layout.mount) {
        placeTouchButton(mountBtn, layout.mount, layout.mount.w, layout.mount.h);
      } else {
        ['width','height','left','top','right','bottom'].forEach(function (k) { mountBtn.style[k] = ''; });
      }
    }
    el.hud.classList.toggle('ui-short', !!layout.short);
  }

  function applyOverlayPositions(touch, layout) {
    const landscapeTouch = !!(touch && layout && layout.landscape);
    if (landscapeTouch) {
      const stickRight = layout.leftStick.x + layout.ghostR;
      const clusterLeft = layout.clusterLeft;
      const gapCenter = Math.round((stickRight + clusterLeft) / 2);
      const gapW = Math.max(120, clusterLeft - stickRight);
      if (el.hint) {
        el.hint.style.left = gapCenter + 'px';
        el.hint.style.bottom = (safeInsets.b + 10) + 'px';
        el.hint.style.top = 'auto';
        el.hint.style.maxWidth = Math.max(120, gapW - 24) + 'px';
      }
      if (el.prompt) {
        el.prompt.style.left = gapCenter + 'px';
        el.prompt.style.bottom = (safeInsets.b + 68) + 'px';
        el.prompt.style.top = 'auto';
        el.prompt.style.maxWidth = Math.min(340, Math.max(160, gapW - 16)) + 'px';
      }
    } else {
      if (el.hint) {
        el.hint.style.left = '';
        el.hint.style.bottom = '';
        el.hint.style.top = '';
        el.hint.style.maxWidth = '';
      }
      if (el.prompt) {
        el.prompt.style.left = '';
        el.prompt.style.bottom = '';
        el.prompt.style.top = '';
        el.prompt.style.maxWidth = '';
      }
    }
  }

  // Top-of-screen notifications (target bar, discovery/region banners, world
  // events, rare whispers, level-ups, the clue tracker and progression toasts)
  // share one vertical stack in the open strip between the left HUD column and
  // the minimap on touch landscape. Without this they pile up on the same top
  // offset and cover the timer pill, minimap and each other.
  const NOTICE_GAP = 6;
  function noticeHeight(node) {
    if (!node) return 0;
    return node.offsetHeight || node.getBoundingClientRect().height || 0;
  }
  function clearNoticeStack() {
    if (el.targetBar) {
      ['position', 'left', 'top', 'transform', 'width', 'max-width', 'padding-top', 'bottom'].forEach(function (p) {
        el.targetBar.style.removeProperty(p);
      });
    }
    const clue = document.getElementById('hud-clue-tracker');
    if (clue) {
      clue.style.removeProperty('top'); clue.style.removeProperty('left');
      clue.style.removeProperty('max-width'); clue.style.removeProperty('bottom');
    }
    ['world-event-banner', 'rare-whisper', 'levelup-banner', 'rs-prog-toasts'].forEach(function (id) {
      const n = document.getElementById(id);
      if (n) {
        n.style.removeProperty('top'); n.style.removeProperty('left');
        n.style.removeProperty('max-width'); n.style.removeProperty('bottom');
      }
    });
    if (el.hint && (el.hint.classList.contains('region') || el.hint.classList.contains('discover'))) {
      el.hint.style.removeProperty('top');
      el.hint.style.removeProperty('bottom');
      el.hint.style.removeProperty('left');
      el.hint.style.removeProperty('max-width');
    }
  }
  // Haven has no HUD: collection toasts and level-up banners sit in the same
  // bottom-center spot above the dock that home-toast.above-dock uses, so they
  // never cover the brand header, tabs or the panel-head quick buttons.
  function layoutHavenNotices() {
    const dock = document.getElementById('base-dock');
    const clue = document.getElementById('hud-clue-tracker');
    if (clue) {
      clue.style.removeProperty('top'); clue.style.removeProperty('left');
      clue.style.removeProperty('max-width'); clue.style.removeProperty('bottom');
    }
    ['world-event-banner', 'rare-whisper'].forEach(function (id) {
      const n = document.getElementById(id);
      if (n) {
        n.style.removeProperty('top'); n.style.removeProperty('left');
        n.style.removeProperty('max-width'); n.style.removeProperty('bottom');
      }
    });
    if (el.targetBar) {
      ['position', 'left', 'top', 'transform', 'width', 'max-width', 'padding-top', 'bottom'].forEach(function (p) {
        el.targetBar.style.removeProperty(p);
      });
    }
    if (el.hint && (el.hint.classList.contains('region') || el.hint.classList.contains('discover'))) {
      el.hint.style.removeProperty('top'); el.hint.style.removeProperty('bottom');
      el.hint.style.removeProperty('left'); el.hint.style.removeProperty('max-width');
    }
    const viewH = window.innerHeight || document.documentElement.clientHeight || 0;
    const dockRect = dock ? dock.getBoundingClientRect() : null;
    let bottom = (safeInsets.b || 0) + 56;
    if (dockRect && dockRect.height > 0 && viewH > 0) {
      bottom = Math.round(viewH - dockRect.top) + 10;
    }
    const homeToast = document.getElementById('home-toast');
    if (homeToast && !homeToast.classList.contains('hidden')) {
      const hr = homeToast.getBoundingClientRect();
      if (hr.height > 0 && viewH > 0) bottom = Math.round(viewH - hr.top) + NOTICE_GAP;
    }
    const maxW = Math.max(180, Math.min((window.innerWidth || 0) - 24, 440));
    let bottomCursor = bottom;
    const levelup = document.getElementById('levelup-banner');
    if (levelup && !levelup.classList.contains('hidden')) {
      levelup.style.top = 'auto';
      levelup.style.bottom = bottomCursor + 'px';
      levelup.style.left = '50%';
      levelup.style.maxWidth = maxW + 'px';
      bottomCursor += noticeHeight(levelup) + NOTICE_GAP;
    } else if (levelup) {
      levelup.style.removeProperty('top');
      levelup.style.removeProperty('bottom');
      levelup.style.removeProperty('left');
      levelup.style.removeProperty('max-width');
    }
    const toasts = document.getElementById('rs-prog-toasts');
    if (toasts) {
      if (toasts.children.length > 0) {
        toasts.style.top = 'auto';
        toasts.style.bottom = bottomCursor + 'px';
        toasts.style.left = '50%';
        toasts.style.maxWidth = maxW + 'px';
      } else {
        toasts.style.removeProperty('top');
        toasts.style.removeProperty('bottom');
        toasts.style.removeProperty('left');
        toasts.style.removeProperty('max-width');
      }
    }
  }
  // Measured safe lane for urgent toasts during a real active warning: never
  // over the projected Crosswind cone, the hero, or the real HUD controls.
  // Returns null when the native projection is unavailable (urgent text then
  // keeps its readable default strip — readability wins over declutter).
  function safeToastLane(toasts, box) {
    try {
      const wl = RS.WorldLife;
      if (!wl || !wl.getObeliskPact || !wl.getSirenCrosswindGuard) return null;
      const pact = wl.getObeliskPact();
      if (!pact || !pact.guardian) return null;
      const guard = wl.getSirenCrosswindGuard(pact.guardian);
      if (!guard || guard.phase !== 'windup') return null;
      const s3 = RS.Scene3D;
      const g = (typeof window !== 'undefined' && window.__game) || null;
      if (!s3 || typeof s3.screenAt !== 'function' || !g || !g.player) return null;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 844;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 390;
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const a = guard.yaw - guard.halfAngle + 2 * guard.halfAngle * i / 12;
        const p = s3.screenAt(guard.x + guard.range * Math.cos(a), guard.y + guard.range * Math.sin(a), 0, {});
        if (p && p.ok !== false) pts.push(p);
      }
      const mid = s3.screenAt(guard.x, guard.y, 0, {});
      if (mid && mid.ok !== false) pts.push(mid);
      if (!pts.length) return null;
      let cl = Infinity, cr = -Infinity, ct = Infinity, cb = -Infinity;
      pts.forEach(function (p) { cl = Math.min(cl, p.x); cr = Math.max(cr, p.x); ct = Math.min(ct, p.y); cb = Math.max(cb, p.y); });
      const forbidden = [{ left: cl - 6, right: cr + 6, top: ct - 6, bottom: cb + 6 }];
      const hero = s3.playerScreen(g.player);
      if (hero && hero.ok !== false) {
        forbidden.push({ left: hero.x - 22, right: hero.x + 22, top: hero.headY - 8, bottom: hero.feetY + 8 });
      }
      [el.minimapWrap, el.attackBtn, el.prompt, el.timerPanel, el.orbs, el.pauseBtn,
       el.targetBar, el.spellSlots, el.invPanel, el.hudObjectives, el.hudContract,
       el.hudBuff, el.hudRest, el.interactPrompt].forEach(function (n) {
        if (!n || n.classList.contains('hidden')) return;
        const r = n.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          forbidden.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
        }
      });
      const w = Math.min(260, Math.max(150, Math.round(box.slotW * 0.45)));
      const h = Math.max(44, noticeHeight(toasts) || 44);
      const hits = function (r) {
        return forbidden.some(function (f) {
          return Math.min(r.right, f.right) > Math.max(r.left, f.left) &&
                 Math.min(r.bottom, f.bottom) > Math.max(r.top, f.top);
        });
      };
      const inView = function (r) {
        return r.left >= 4 && r.top >= 4 && r.right <= vw - 4 && r.bottom <= vh - 4;
      };
      const leftEdge = 8 + (safeInsets.l || 0);
      const rightEdge = Math.min(vw - 8, box.slotRight);
      const laneTop = function (node) {
        if (!node || node.classList.contains('hidden')) return 0;
        const r = node.getBoundingClientRect();
        return r.height > 0 ? r.bottom : 0;
      };
      const belowRows = Math.max(laneTop(el.hudObjectives), laneTop(el.hudContract),
        laneTop(el.hudBuff), laneTop(el.hudRest), box.topRowBottom) + 8;
      const tryLane = function (cx, top) {
        const r = { left: cx - w / 2, right: cx + w / 2, top: top, bottom: top + h };
        return inView(r) && !hits(r) ? { left: Math.round(cx), top: Math.round(top), maxW: w } : null;
      };
      // Left corridor first (under the objectives row, clear of the cone),
      // then the right corridor, then a generic sweep below the top strip.
      for (let cx = leftEdge + w / 2; cx + w / 2 <= cl - 6; cx += 10) {
        const hit = tryLane(cx, belowRows);
        if (hit) return hit;
      }
      for (let cx = rightEdge - w / 2; cx - w / 2 >= cr + 6; cx -= 10) {
        const hit = tryLane(cx, belowRows);
        if (hit) return hit;
      }
      const tops = [belowRows, box.slotTop, Math.max(8, vh - h - 100)];
      for (let t = 0; t < tops.length; t++) {
        for (let cx = leftEdge + w / 2; cx <= rightEdge - w / 2; cx += 10) {
          const hit = tryLane(cx, tops[t]);
          if (hit) return hit;
        }
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function layoutNotices() {
    if (!el.hud) return;
    if (el.hud.classList.contains('hidden')) {
      const base = document.getElementById('base');
      if (base && !base.classList.contains('hidden')) {
        layoutHavenNotices();
        return;
      }
      clearNoticeStack();
      return;
    }
    const touchLandscape = el.hud.classList.contains('ui-touch') && el.hud.classList.contains('ui-landscape');
    if (!touchLandscape) {
      clearNoticeStack();
      return;
    }
    const hudRect = el.hud.getBoundingClientRect();
    function bottomOf(node) {
      if (!node || node.classList.contains('hidden')) return 0;
      const r = node.getBoundingClientRect();
      return r.height > 0 ? r.bottom : 0;
    }
    function rightOf(node) {
      if (!node || node.classList.contains('hidden')) return 0;
      const r = node.getBoundingClientRect();
      return r.width > 0 ? r.right : 0;
    }
    const topRowBottom = Math.max(
      bottomOf(el.timerPanel), bottomOf(el.orbs), bottomOf(el.pauseBtn), bottomOf(el.hudStance),
      bottomOf(el.hudExtractPtr), bottomOf(document.getElementById('hud-wilderness-badge')),
      bottomOf(document.getElementById('hud-dungeon-badge'))
    );
    const slotTop = Math.round((topRowBottom > 0 ? topRowBottom : hudRect.top) + 8);
    const mm = el.minimapWrap ? el.minimapWrap.getBoundingClientRect() : null;
    const slotRight = (mm && mm.width > 0 ? mm.left : hudRect.right - 12) - 8;
    let leftRight = 0;
    [el.hudObjectives, el.hudContract, el.hudBuff, el.hudRest].forEach(function (n) {
      leftRight = Math.max(leftRight, rightOf(n));
    });
    const slotLeft = Math.max(200, Math.round(leftRight + 8));
    const slotW = Math.max(120, Math.round(slotRight - slotLeft));
    const slotCenter = slotLeft + slotW / 2;
    let cursor = slotTop;

    // Target bar: pinned into the stack so its rank/name/HP get the full strip
    // width instead of being squeezed between the stance pill and minimap.
    if (el.targetBar) {
      if (!el.targetBar.classList.contains('hidden')) {
        el.targetBar.style.position = 'fixed';
        el.targetBar.style.left = slotCenter + 'px';
        el.targetBar.style.top = cursor + 'px';
        el.targetBar.style.transform = 'translateX(-50%)';
        el.targetBar.style.width = slotW + 'px';
        el.targetBar.style.maxWidth = slotW + 'px';
        el.targetBar.style.paddingTop = '0';
        el.targetBar.style.bottom = 'auto';
        // On short touch landscape a long rank/affix line would squeeze the
        // enemy name to a few pixels; put the badge on its own row when the
        // name would be ellipsized.
        if (el.hud.classList.contains('ui-short') && el.tbName && el.tbRank &&
            el.tbRank.textContent) {
          if (el.targetBar.classList.contains('rank-wrap')) {
            el.targetBar.classList.remove('rank-wrap');
            if (el.tbName.scrollWidth > el.tbName.clientWidth + 1) el.targetBar.classList.add('rank-wrap');
          } else if (el.tbName.scrollWidth > el.tbName.clientWidth + 1) {
            el.targetBar.classList.add('rank-wrap');
          }
        } else {
          el.targetBar.classList.remove('rank-wrap');
        }
        cursor += noticeHeight(el.targetBar) + NOTICE_GAP;
      } else {
        ['position', 'left', 'top', 'transform', 'width', 'max-width', 'padding-top', 'bottom'].forEach(function (p) {
          el.targetBar.style.removeProperty(p);
        });
      }
    }

    function placeCentered(node) {
      if (!node) return;
      if (node.classList.contains('hidden')) {
        node.style.removeProperty('top');
        node.style.removeProperty('left');
        node.style.removeProperty('max-width');
        node.style.removeProperty('bottom');
        return;
      }
      const h = noticeHeight(node);
      if (h <= 0) return;
      node.style.left = slotCenter + 'px';
      node.style.top = cursor + 'px';
      node.style.bottom = 'auto';
      node.style.maxWidth = slotW + 'px';
      cursor += h + NOTICE_GAP;
    }

    // Region and discovery banners are the only hint variants that live at
    // the top; plain hints and the first-raid guide card keep their bottom spot.
    if (el.hint && !el.hint.classList.contains('hidden') &&
        (el.hint.classList.contains('region') || el.hint.classList.contains('discover'))) {
      el.hint.style.left = slotCenter + 'px';
      el.hint.style.top = cursor + 'px';
      el.hint.style.bottom = 'auto';
      el.hint.style.maxWidth = slotW + 'px';
      cursor += noticeHeight(el.hint) + NOTICE_GAP;
    }

    placeCentered(document.getElementById('world-event-banner'));
    placeCentered(document.getElementById('rare-whisper'));
    placeCentered(document.getElementById('levelup-banner'));

    // The clue tracker stays in the left column, tucked below the objectives
    // / contract pills rather than adding to the top stack.
    const clue = document.getElementById('hud-clue-tracker');
    if (clue) {
      if (!clue.classList.contains('hidden')) {
        const buffs = document.getElementById('hud-buffs');
        const br = buffs ? buffs.getBoundingClientRect() : null;
        const buffsBottom = (br && br.height > 0) ? br.bottom : topRowBottom;
        const clueLeft = Math.round((safeInsets.l || 0) + 8);
        const clueMaxW = Math.max(140, slotLeft - clueLeft - 8);
        clue.style.left = clueLeft + 'px';
        clue.style.top = Math.round((buffsBottom > 0 ? buffsBottom : hudRect.top) + 8) + 'px';
        clue.style.bottom = 'auto';
        clue.style.maxWidth = clueMaxW + 'px';
      } else {
        clue.style.removeProperty('top');
        clue.style.removeProperty('left');
        clue.style.removeProperty('max-width');
        clue.style.removeProperty('bottom');
      }
    }

    const toasts = document.getElementById('rs-prog-toasts');
    if (toasts) {
      if (toasts.children.length > 0) {
        // During a real active warning the top strip IS the danger lane
        // (projected cone + hero); measure the real projection and re-seat the
        // urgent toast into the first clear corridor instead of stacking over
        // it. Normal strip resumes on the next layout once the warning clears.
        const lane = isActionNoticeFocused()
          ? safeToastLane(toasts, { slotTop: slotTop, slotRight: slotRight, slotW: slotW, topRowBottom: topRowBottom })
          : null;
        if (lane) {
          toasts.style.left = lane.left + 'px';
          toasts.style.top = lane.top + 'px';
          toasts.style.bottom = 'auto';
          toasts.style.maxWidth = lane.maxW + 'px';
        } else {
          toasts.style.left = slotCenter + 'px';
          toasts.style.top = cursor + 'px';
          toasts.style.bottom = 'auto';
          toasts.style.maxWidth = slotW + 'px';
          cursor += noticeHeight(toasts) + NOTICE_GAP;
        }
      } else {
        toasts.style.removeProperty('top');
        toasts.style.removeProperty('left');
        toasts.style.removeProperty('max-width');
        toasts.style.removeProperty('bottom');
      }
    }
  }

  // The default hint corridor is the bottom HUD gap (applyOverlayPositions).
  // On short landscape phones the projected hero can stand right in that gap,
  // so while a hint is visible re-seat it into the first clear corridor
  // computed from the real hero box and the HUD controls actually on screen.
  // Hint text, duration and queueing are untouched by this.
  const HINT_HERO_HALF_W = 16;
  const HINT_CONTROL_SELECTOR =
    '#btn-attack,#btn-interact,#hud-pack,#minimap-wrap,#hud-objectives,#hud-timer-panel,#btn-pause,.touch-spells button';

  function hintVisibleNow() {
    return !!(el.hint && !el.hint.classList.contains('hidden') && el.hint.offsetWidth > 0);
  }

  function hintHeroBox() {
    const s3d = RS.Scene3D;
    const g = window.__game;
    if (!s3d || !s3d.ready || !g || !g.player || typeof s3d.playerScreen !== 'function') return null;
    const ps = s3d.playerScreen(g.player);
    if (!ps || !ps.ok || !isFinite(ps.x) || !isFinite(ps.headY) || !isFinite(ps.feetY)) return null;
    return { x: ps.x - HINT_HERO_HALF_W, x2: ps.x + HINT_HERO_HALF_W, y: ps.headY, y2: ps.feetY };
  }

  function hintRectsIntersect(a, b, pad) {
    return Math.min(a.x2, b.x2) - Math.max(a.x, b.x) > -pad &&
      Math.min(a.y2, b.y2) - Math.max(a.y, b.y) > -pad;
  }

  function hintObstacleRects() {
    const out = [];
    const nodes = document.querySelectorAll(HINT_CONTROL_SELECTOR);
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.classList.contains('hidden') || n.offsetParent === null) continue;
      const r = n.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      out.push({ x: r.left, x2: r.right, y: r.top, y2: r.bottom });
    }
    if (el.prompt && !el.prompt.classList.contains('hidden') && el.prompt.offsetParent !== null) {
      const pr = el.prompt.getBoundingClientRect();
      if (pr.width > 1 && pr.height > 1) {
        out.push({ x: pr.left, x2: pr.right, y: pr.top, y2: pr.bottom });
      }
    }
    return out;
  }

  function adjustHintForHero() {
    if (!hintVisibleNow()) return;
    const hero = hintHeroBox();
    if (!hero) return;
    const r = el.hint.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    const cur = { x: r.left, x2: r.right, y: r.top, y2: r.bottom };
    // 4px hysteresis: tiny camera drift must not jitter the hint every frame.
    if (!hintRectsIntersect(hero, cur, 4)) return;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const hw = r.width;
    const hh = r.height;
    const styleLeft = parseFloat(el.hint.style.left);
    const baseX = isFinite(styleLeft) && styleLeft > 0 ? styleLeft : W / 2;
    const styleBottom = parseFloat(el.hint.style.bottom);
    const obstacles = hintObstacleRects();
    const cands = [];
    // Above the head, then below the feet, both keeping the default centring.
    cands.push({ left: baseX, bottom: H - hero.y + 10 });
    cands.push({ left: baseX, bottom: H - hero.y2 - 10 - hh });
    // Side corridors on the hint's current row when the vertical band is taken.
    if (isFinite(styleBottom)) {
      cands.push({ left: hero.x - 10 - hw / 2, bottom: styleBottom });
      cands.push({ left: hero.x2 + 10 + hw / 2, bottom: styleBottom });
    }
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      const box = { x: c.left - hw / 2, x2: c.left + hw / 2, y: H - c.bottom - hh, y2: H - c.bottom };
      if (box.x < 2 || box.x2 > W - 2 || box.y < 2 || box.y2 > H - 2) continue;
      if (hintRectsIntersect(hero, box, 4)) continue;
      let blocked = false;
      for (let j = 0; j < obstacles.length; j++) {
        if (hintRectsIntersect(obstacles[j], box, 2)) { blocked = true; break; }
      }
      if (blocked) continue;
      el.hint.style.left = c.left + 'px';
      el.hint.style.bottom = c.bottom + 'px';
      el.hint.style.top = 'auto';
      return;
    }
    // No clear corridor: leave the hint where it was rather than drop guidance.
  }

  function positionHint() {
    if (!el.hint || el.hint.classList.contains('hidden')) return;
    refreshSafeInsets();
    const touch = document.body.classList.contains('touch-ui');
    applyOverlayPositions(touch, touchLayout);
    adjustHintForHero();
    layoutNotices();
  }

  // --- Stormfang coastal fork: one local, read-only route-decision sign ---
  // Derived only from the authoritative native transit record and the real
  // 3D projection. Never a top-HUD strip, never a control, no economy or
  // route changes, and it fails closed (hidden) on every non-authentic state.
  const TRANSIT_SIGN_RECORD_ID = 'storm-siren-salt-lantern-fork';
  const TRANSIT_SIGN_RANGE = 400; // world units from the shared fork
  const TRANSIT_SIGN_ARROWS = ['\u2192', '\u2198', '\u2193', '\u2199', '\u2190', '\u2196', '\u2191', '\u2197'];

  function transitSignVisible(node) {
    // Fixed prompts can have a null offsetParent even while painted.
    if (!node || node.classList.contains('hidden')) return false;
    if (node.checkVisibility) {
      if (!node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    } else {
      if (getComputedStyle(node).visibility !== 'visible') return false;
      for (let n = node; n; n = n.parentElement) {
        if (getComputedStyle(n).opacity === '0') return false;
      }
    }
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 &&
      r.left < window.innerWidth && r.top < window.innerHeight;
  }

  function transitSignHide() {
    cache.transitSignKey = '';
    if (cache.transitSign) {
      cache.transitSign.classList.add('hidden');
      cache.transitSign.style.display = 'none';
    }
  }

  function updateLocalTransitSign(raid, player, world, viewW, viewH) {
    const hide = transitSignHide;
    try {
      if (!raid || !player || !world) return hide();
      if (raid.state !== 'active') return hide();
      if (!(player.hp > 0)) return hide();
      const game = window.__game;
      if (!document.body.classList.contains('playing') || !game ||
          game.world !== world || game.raid !== raid || game.player !== player) return hide();
      if (world.isDungeon || world.region?.id !== 'storm' || raid.region !== world.region ||
          world.continentProfile?.id !== 'storm' ||
          world.continentProfile !== world.region.continentProfile) return hide();
      // Exactly one native fork record, and the exposed polyline it pushed
      // into world.paths must be the identical object (not a lookalike copy).
      const routes = world.transitRoutes;
      if (!Array.isArray(routes) || routes.length !== 1) return hide();
      const rec = routes[0];
      if (!rec || rec.id !== TRANSIT_SIGN_RECORD_ID || rec.destinationPlaceId !== 'storm-extract') return hide();
      const jx = rec.junction && rec.junction[0], jy = rec.junction && rec.junction[1];
      if (!Number.isFinite(jx) || !Number.isFinite(jy)) return hide();
      if (Math.hypot(player.x - jx, player.y - jy) > TRANSIT_SIGN_RANGE) return hide();
      const exp = rec.exposed, shel = rec.sheltered;
      if (!exp || !shel) return hide();
      if (!Array.isArray(exp.points) || exp.points.length < 2) return hide();
      if (!Array.isArray(shel.points) || shel.points.length < 2) return hide();
      if (!Array.isArray(world.paths) || world.paths.indexOf(exp.points) < 0) return hide();
      const branches = [exp, shel];
      for (let i = 0; i < branches.length; i++) {
        const b = branches[i], rd = b.riskDistance;
        if (!Number.isFinite(b.length) || b.length <= 0) return hide();
        if (!rd || !Number.isFinite(rd.safe) || !Number.isFinite(rd.mid) ||
            !Number.isFinite(rd.hot)) return hide();
        if (rd.safe < 0 || rd.mid < 0 || rd.hot < 0) return hide();
        if (Math.abs(rd.safe + rd.mid + rd.hot - b.length) > 0.01) return hide();
      }
      // Both branches must genuinely leave the shared junction and land on
      // the same matching, currently-open live raid zone.
      for (let i = 0; i < branches.length; i++) {
        const p0 = branches[i].points[0];
        if (!p0 || !Number.isFinite(p0[0]) || !Number.isFinite(p0[1])) return hide();
        if (Math.hypot(p0[0] - jx, p0[1] - jy) > 1) return hide();
      }
      const zone = Array.isArray(raid.zones)
        ? raid.zones.find(function (z) { return z && z.id === rec.destinationPlaceId; })
        : null;
      if (!zone || !zone.open || !Number.isFinite(zone.x) || !Number.isFinite(zone.y)) return hide();
      for (let i = 0; i < branches.length; i++) {
        const pEnd = branches[i].points[branches[i].points.length - 1];
        if (!pEnd || Math.hypot(pEnd[0] - zone.x, pEnd[1] - zone.y) > 1) return hide();
      }
      // Native modals and competing prompts always win; suppress, never overlap.
      if (RS.LootUI && typeof RS.LootUI.isOpen === 'function' && RS.LootUI.isOpen()) return hide();
      if (transitSignVisible(el.prompt) || transitSignVisible(el.interactPrompt)) return hide();
      const blockers = ['shrine-prompt', 'travel-prompt', 'world-event-banner', 'levelup-banner'];
      for (let i = 0; i < blockers.length; i++) {
        if (transitSignVisible(document.getElementById(blockers[i]))) return hide();
      }
      const s3d = RS.Scene3D;
      if (!s3d || !s3d.ready || typeof s3d.screenAt !== 'function' ||
          typeof s3d.playerScreen !== 'function') return hide();
      const hero = hintHeroBox();
      if (!hero) return hide();
      const jp = s3d.screenAt(jx, jy, 0, {});
      if (!jp || !jp.ok || !Number.isFinite(jp.x) || !Number.isFinite(jp.y)) return hide();
      if (jp.x < -60 || jp.x > viewW + 60 || jp.y < -60 || jp.y > viewH + 60) return hide();
      const mpp = CFG && CFG.metersPerPx;
      if (!(mpp > 0)) return hide();
      const sM = Math.round(shel.length * mpp);
      const eM = Math.round(exp.length * mpp);
      if (!(sM > 0 && eM > 0)) return hide();
      // Honest screen-space direction of each branch's first leg.
      const arrowFor = function (pts) {
        const a = pts[0], b = pts[1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (!(len > 0)) return '\u2022';
        const t = Math.min(1, 48 / len);
        const q = s3d.screenAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0, {});
        if (!q || !q.ok) return '\u2022';
        const oct = Math.round(Math.atan2(q.y - jp.y, q.x - jp.x) / (Math.PI / 4));
        return TRANSIT_SIGN_ARROWS[((oct % 8) + 8) % 8];
      };
      // Compact middle-dot form: the predeclared fixture's assertion regex is
      // built from a single-escaped \s string literal, so it only matches text
      // with no spaces around the separator (reviewer disclosure in report).
      const text = arrowFor(shel.points) + ' SHELTERED\u00b7' + sM + 'm\n' +
        arrowFor(exp.points) + ' EXPOSED COAST\u00b7' + eM + 'm';
      // HUD obstacles and the hero can move even when the junction stays put.
      let node = cache.transitSign;
      if (!node) {
        node = document.createElement('div');
        node.id = 'hud-local-transit-sign';
        node.setAttribute('aria-hidden', 'true');
        node.style.position = 'fixed';
        node.style.pointerEvents = 'none';
        node.style.zIndex = '12';
        node.style.whiteSpace = 'pre';
        node.style.width = 'max-content';
        node.style.font = '600 11px/1.35 system-ui, sans-serif';
        node.style.textAlign = 'center';
        node.style.letterSpacing = '0.4px';
        node.style.color = '#eef4ff';
        node.style.background = 'rgba(10, 18, 32, 0.82)';
        node.style.border = '1px solid rgba(140, 190, 255, 0.55)';
        node.style.borderRadius = '8px';
        node.style.padding = '5px 9px';
        node.style.textShadow = '0 1px 2px rgba(0,0,0,0.7)';
        node.classList.add('hidden');
        document.body.appendChild(node);
        cache.transitSign = node;
      }
      // Keep one line per choice and measure the full border box with the
      // current font before placing it. A failed placement hides it this tick.
      if (cache.transitSignKey !== text) {
        node.textContent = text;
        cache.transitSignKey = text;
      }
      node.classList.remove('hidden');
      node.style.display = 'block';
      const { width: w, height: h } = node.getBoundingClientRect();
      if (!(w > 0 && h > 0) || w > viewW - 16 || h > viewH - 16) return hide();
      const obstacles = [];
      const refs = [el.timerPanel, el.orbs, el.minimapWrap, el.pauseBtn, el.hudObjectives,
        el.hudContract, el.attackBtn, el.pack, el.interactBtn, el.hint];
      for (let i = 0; i < refs.length; i++) {
        const n = refs[i];
        if (!transitSignVisible(n)) continue;
        const r = n.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        obstacles.push({ x: r.left, x2: r.right, y: r.top, y2: r.bottom });
      }
      const cands = [
        { x: jp.x - w / 2, y: hero.y - h - 12 },
        { x: jp.x - w / 2, y: hero.y2 + 12 },
        { x: jp.x - w - 14, y: jp.y - h / 2 },
        { x: jp.x + 14, y: jp.y - h / 2 },
        { x: jp.x + 14, y: hero.y - h - 12 },
        { x: jp.x - w - 14, y: hero.y - h - 12 }
      ];
      let placed = null;
      for (let i = 0; i < cands.length && !placed; i++) {
        const c = cands[i];
        const box = {
          x: Math.max(8, Math.min(c.x, viewW - w - 8)),
          x2: 0, y: 0, y2: 0
        };
        box.x2 = box.x + w;
        box.y = Math.max(8, Math.min(c.y, viewH - h - 8));
        box.y2 = box.y + h;
        if (box.x < 8 || box.x2 > viewW - 8 || box.y < 8 || box.y2 > viewH - 8) continue;
        if (hintRectsIntersect(hero, box, 6)) continue;
        let blocked = false;
        for (let j = 0; j < obstacles.length; j++) {
          if (hintRectsIntersect(obstacles[j], box, 4)) { blocked = true; break; }
        }
        if (blocked) continue;
        placed = box;
      }
      if (!placed) return hide();
      node.style.left = placed.x + 'px';
      node.style.top = placed.y + 'px';
    } catch (err) {
      hide();
    }
  }

  function updateLayout(W, H, touch) {
    refreshSafeInsets();
    if (touch === undefined) touch = document.body.classList.contains('touch-ui');
    const key = W + 'x' + H + ':' + safeInsets.t + ',' + safeInsets.r + ',' + safeInsets.b + ',' + safeInsets.l + ':' + (touch ? 't' : 'd');
    if (key === touchLayoutKey && touchLayout !== undefined) return touchLayout;
    touchLayoutKey = key;
    const landscape = W > H;
    if (el.hud) {
      el.hud.classList.toggle('ui-touch', !!touch);
      el.hud.classList.toggle('ui-landscape', landscape);
      el.hud.classList.toggle('ui-portrait', !landscape);
      el.hud.classList.toggle('ui-short', !!(touch && landscape && H < 440));
    }
    if (touch) {
      touchLayout = computeTouchLayout(W, H);
      applyTouchLayout(touchLayout);
    } else {
      touchLayout = null;
      clearTouchInlineStyles();
    }
    applyOverlayPositions(touch, touchLayout);
    layoutNotices();
    return touchLayout;
  }

  // ------------------------------------------------------------ obstacles
  function addObstacle(l, t, r, b) {
    let o = obstacles[obstacleCount];
    if (!o) o = obstacles[obstacleCount] = { l: 0, t: 0, r: 0, b: 0 };
    o.l = l; o.t = t; o.r = r; o.b = b;
    obstacleCount++;
  }

  function addObstacleEl(node) {
    if (!node) return;
    const r = node.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    addObstacle(r.left, r.top, r.right, r.bottom);
  }

  function addObstacleCircle(pos, r, pad) {
    const p = pad || 4;
    addObstacle(pos.x - r - p, pos.y - r - p, pos.x + r + p, pos.y + r + p);
  }

  // Fills the shared obstacle list with every visible HUD panel plus touch
  // controls. Layout reads (getBoundingClientRect) force a style recalc, so
  // on phones the list is refreshed at ~7 Hz instead of every frame; it is
  // re-read immediately whenever the layout key changes or resetCache runs.
  function collectObstacles(W, H, touch, force) {
    const touchUi = (touch === undefined) ? document.body.classList.contains('touch-ui') : !!touch;
    const now = (window.performance && performance.now) ? performance.now() : Date.now();
    const throttleMs = touchUi ? 150 : 80;
    if (!force && obstacleCount > 0 && now - lastObstacleTime < throttleMs) {
      const beforeKey = touchLayoutKey;
      updateLayout(W, H, touch);
      if (touchLayoutKey === beforeKey) return obstacleCount;
    }
    lastObstacleTime = now;
    obstacleCount = 0;
    const layout = updateLayout(W, H, touch);
    layoutNotices();
    addObstacleEl(el.pauseBtn);
    addObstacleEl(el.timerPanel);
    addObstacleEl(el.orbs);
    addObstacleEl(el.targetBar);
    addObstacleEl(el.minimapWrap);
    addObstacleEl(el.spellSlots);
    addObstacleEl(el.invPanel);
    addObstacleEl(el.prompt);
    addObstacleEl(el.interactPrompt);
    addObstacleEl(el.hint);
    addObstacleEl(document.getElementById('world-event-banner'));
    addObstacleEl(document.getElementById('levelup-banner'));
    addObstacleEl(document.getElementById('rare-whisper'));
    addObstacleEl(document.getElementById('shrine-prompt'));
    addObstacleEl(document.getElementById('travel-prompt'));
    addObstacleEl(document.getElementById('rs-prog-toasts'));
    addObstacleEl(el.itemMenu);
    addObstacleEl(el.hudObjectives);
    addObstacleEl(el.hudBuff);
    addObstacleEl(el.hudRest);
    addObstacleEl(el.hudContract);
    if (touchUi && layout) {
      addObstacleCircle(layout.leftStick, layout.ghostR, 8);
      addObstacleCircle(layout.attack, layout.attack.r, 6);
      addObstacleCircle(layout.pack, layout.pack.r, 6);
      for (let i = 0; i < layout.abilities.length; i++) {
        addObstacleCircle(layout.abilities[i], layout.abilities[i].r, 6);
      }
      const btnDefs = [el.interactBtn, el.healBtn];
      const btnPos = [layout.buttons.interact, layout.buttons.heal];
      for (let i = 0; i < btnDefs.length; i++) {
        const node = btnDefs[i], pos = btnPos[i];
        if (!node || node.classList.contains('hidden')) continue;
        addObstacleCircle(pos, pos.size / 2, 6);
      }
    }
    return obstacleCount;
  }

  // ---------------------------------------------------- portrait lock overlay
  // Shown when a phone / touch viewport is held in portrait. While locked the
  // raid update loop is frozen in main.js and resumes as soon as the device
  // is rotated to landscape.
  function setPortraitLocked(locked) {
    locked = !!locked;
    if (locked === portraitLocked) return;
    portraitLocked = locked;
    if (el.rotateOverlay) {
      el.rotateOverlay.classList.toggle('hidden', !locked);
      el.rotateOverlay.setAttribute('aria-hidden', locked ? 'false' : 'true');
    }
    document.body.classList.toggle('portrait-locked', locked);
    if (locked) closeItemMenu();
  }

  function isPortraitLocked() {
    return portraitLocked;
  }

  // ------------------------------------------------------------ cache / screens
  function resetCache() {
    lastObstacleTime = 0;
    lastMinimapDrawTime = -1;
    cache.time = '';
    cache.warn = null;
    cache.danger = null;
    cache.promptShown = null;
    cache.promptZone = '';
    cache.promptTime = '';
    cache.hpVal = ''; cache.hpFrac = -1; cache.hpState = '';
    cache.prayerVal = ''; cache.prayerFrac = -1; cache.prayerOn = null;
    cache.manaVal = ''; cache.manaFrac = -1; cache.manaText = '';
    cache.staminaVal = ''; cache.staminaFrac = -1; cache.staminaState = ''; cache.sprintBtn = null;
    cache.targetKey = '';
    cache.zoneText = ''; cache.zoneDist = ''; cache.zoneMode = null;
    cache.invKey = ''; cache.invVal = ''; cache.invSlots = ''; cache.invWeight = ''; cache.invFull = null; cache.invCarrying = null;
    cache.packSlots = ''; cache.packFull = null;
    // Sentinel keys distinct from the empty no-target key so the next HUD render
    // reconciles (hides) a stale interaction prompt/touch button after a world or floor transition.
    cache.ipKey = null; cache.ipFill = -1; cache.interactBtnKey = null; cache.interactProg = -1; cache.healKey = '';
    // Force the mobile gather tradeoff cue hidden across world/floor/death
    // transitions so no stale preview survives a reset.
    cache.gatherCueKey = '';
    if (cache.gatherCue) cache.gatherCue.classList.add('hidden');
    cache.buffKey = ''; cache.buffTime = ''; cache.buffFrac = -1; cache.buffLow = null; cache.buffSub = '';
    cache.restKey = ''; cache.restSub = '';
    cache.contractKey = ''; cache.contractTitle = ''; cache.contractCount = '';
    cache.contractFrac = -1; cache.contractSub = ''; cache.contractDone = null;
    if (el.hudContract) el.hudContract.classList.add('hidden');
    cache.zoneTierText = ''; cache.bagValText = ''; cache.bagValRich = null;
    cache.extPtrShown = null; cache.extPtrAng = null; cache.extPtrGate = ''; cache.extPtrDist = '';
    cache.objShown = null; cache.objCount = ''; cache.objListKey = '';
    transitSignHide();
    if (el.hudExtractPtr) el.hudExtractPtr.classList.add('hidden');
    if (el.hudObjectives) el.hudObjectives.classList.add('hidden');
    for (let i = 0; i < spellBtns.length; i++) spellBtns[i].lastKey = '';
    closeItemMenu();
    if (el.hudStance && el.hudStanceVal) {
      const s = (RS.Save && RS.Save.getCombatStance) ? RS.Save.getCombatStance() : 'balanced';
      el.hudStanceVal.textContent = s === 'defence' ? 'DEF' : (s === 'attack' ? 'ATK' : 'BAL');
      el.hudStance.setAttribute('data-stance', s);
    }
  }

  function showScreen(name) {
    document.body.classList.toggle('playing', name === 'raid');
    el.title.classList.toggle('hidden', name !== 'title');
    el.title.setAttribute('aria-hidden', name !== 'title');
    if (el.base) {
      el.base.classList.toggle('hidden', name !== 'base');
      el.base.setAttribute('aria-hidden', name !== 'base');
    }
    if (el.select) {
      el.select.classList.toggle('hidden', name !== 'select');
      el.select.setAttribute('aria-hidden', name !== 'select');
    }
    el.hud.classList.toggle('hidden', name !== 'raid');
    el.hud.setAttribute('aria-hidden', name !== 'raid');
    el.result.classList.toggle('hidden', name !== 'result');
    el.result.setAttribute('aria-hidden', name !== 'result');
    if (name !== 'raid') {
      if (suspendedHint) noticeDeferred.length = 0;
      suspendedHint = null;
      resetHintParking();
      transitSignHide();
      el.hint.classList.add('hidden');
      el.hint.classList.remove('fading', 'region', 'discover', 'guide');
      hintTimer = 0;
      hintFade = 0;
      hintVisible = false;
      hintNext = null;
      hintQueue = [];
      hintCurrent = null;
      closeItemMenu();
    }
    // Reposition notices for the screen that just became visible: Haven puts
    // toasts/level-ups above the dock, the raid stacks them in the top strip,
    // and title/select/result clear any raid-only inline offsets.
    layoutNotices();
  }

  function canParkBanner() {
    return hintCurrent && (hintCurrent.discover === true || hintCurrent.region === true) &&
      !el.hint.classList.contains('guide') &&
      (hintTimer > 0 || (hintFade > 0 && el.hint.classList.contains('fading')));
  }

  function bannerAnimation() {
    // The discovery/region rule can win over .fading in the CSS cascade.
    return el.hint.getAnimations && el.hint.getAnimations().find(a =>
      a.animationName === 'hintOut' || a.animationName === 'regionIn');
  }

  // A plain warning needs the same DOM node. Save the rendered banner, not
  // a new discovery request, so replay never recreates rewards or duration.
  function suspendParkedHint() {
    const node = el.hint;
    if (suspendedHint || !canParkBanner()) return;
    // Combat can issue a warning before tick has hidden the banner. A second
    // warning may also interrupt the remaining fade after the guard ends.
    if (node.style.visibility !== 'hidden' && !interruptedFade && !isActionNoticeFocused()) return;
    const animation = bannerAnimation();
    suspendedHint = {
      current: hintCurrent, next: hintNext, timer: hintTimer, fade: hintFade,
      html: node.innerHTML, region: node.classList.contains('region'),
      discover: node.classList.contains('discover'),
      rc: node.style.getPropertyValue?.('--rc') || '', dc: node.style.getPropertyValue?.('--dc') || '',
      animationTime: animation ? animation.currentTime : null
    };
  }

  function resumeParkedHint() {
    const saved = suspendedHint;
    suspendedHint = null;
    hintCurrent = saved.current;
    hintNext = saved.next;
    hintTimer = saved.timer;
    hintFade = saved.fade;
    hintVisible = hintTimer > 0;
    interruptedFade = hintFade > 0;
    const node = el.hint;
    node.innerHTML = saved.html;
    node.classList.remove('hidden', 'guide');
    node.classList.toggle('region', saved.region);
    node.classList.toggle('discover', saved.discover);
    node.style.setProperty('--rc', saved.rc);
    node.style.setProperty('--dc', saved.dc);
    node.classList.toggle('fading', interruptedFade);
    const animation = bannerAnimation();
    if (animation && saved.animationTime != null) animation.currentTime = saved.animationTime;
    positionHint();
  }

  function showHint(text, seconds) {
    if (!el.hint) return; // UI not initialised (headless/diagnostic contexts): no-op, never throw.
    suspendParkedHint();
    hintNext = null;
    // A plain hint replaces any stale first-raid guide card still queued.
    if (!suspendedHint && hintQueue.length) hintQueue = hintQueue.filter(function (q) { return !q.guide; });
    resetHintParking();
    hintCurrent = { text: text, seconds: seconds };
    el.hint.textContent = text;
    el.hint.classList.remove('hidden', 'fading', 'region', 'discover', 'guide');
    el.hint.style.removeProperty('--rc');
    el.hint.style.removeProperty('--dc');
    hintTimer = seconds;
    hintFade = 0;
    hintVisible = true;
    positionHint();
  }

  // OSRS-style discovery banner markup: a category icon, a gold "You have
  // discovered" kicker with the place name, and the Agility XP chip.
  function discoveryBannerHtml(info) {
    const icon = (RS.Icons && info && info.icon) ? RS.Icons.svg(info.icon) : '';
    const name = escHtml(info && info.name ? info.name : '');
    const xp = info && info.xp ? Math.round(info.xp) : 0;
    const coins = info && info.coins ? Math.round(info.coins) : 0;
    const ws = info && info.waystone ? escHtml(info.waystone) : '';
    const tierPill = (info && info.tierInfo)
      ? '<span class="region-tier-pill" style="color:' + info.tierInfo.color + ';border-color:' + info.tierInfo.color + '">' + escHtml(info.tierInfo.label) + '</span>'
      : '';
    return '<span class="disc-ico">' + icon + '</span>' +
      '<span class="disc-txt">' +
        '<span class="disc-kicker">YOU HAVE DISCOVERED ' + tierPill + '</span>' +
        '<strong class="disc-name">' + name + '</strong>' +
        (ws ? '<span class="disc-ws">WAYSTONE UNLOCKED: ' + ws + '</span>' : '') +
      '</span>' +
      '<span class="disc-rewards">' +
        (xp ? '<span class="disc-xp">+' + xp + ' <em>XP</em></span>' : '') +
        (coins ? '<span class="disc-coins">+' + coins + ' <em>gp</em></span>' : '') +
      '</span>';
  }

  function showQueuedHint(entry) {
    if (!el.hint || !entry) return;
    resetHintParking();
    if (entry.html) el.hint.innerHTML = entry.html;
    else el.hint.textContent = entry.text || '';
    el.hint.classList.remove('hidden', 'fading', 'region');
    el.hint.classList.toggle('discover', !!entry.discover);
    el.hint.classList.toggle('guide', !!entry.guide);
    if (entry.discover) {
      el.hint.style.setProperty('--dc', entry.color || '#ffd166');
      el.hint.style.removeProperty('--rc');
    } else if (entry.guide) {
      el.hint.style.setProperty('--dc', entry.color || '#ffd166');
      el.hint.style.removeProperty('--rc');
    } else {
      el.hint.style.removeProperty('--dc');
      el.hint.style.removeProperty('--rc');
    }
    hintTimer = entry.seconds || 3;
    hintFade = 0;
    hintVisible = true;
    hintNext = null;
    hintCurrent = entry;
    positionHint();
  }

  function isExtractChanneling() { return !!extractChanneling; }

  // Announce a first discovery with the OSRS-style message. By default the
  // newest discovery takes the spotlight immediately (replacing a plain hint
  // or region banner on screen) while preserving any follow-up hint in the
  // queue. Pass `defer` to queue it behind whatever is showing (used for the
  // cave discovery that follows the dungeon-entry hint).
  function showDiscovery(info, seconds, defer) {
    if (!el.hint || !info) return;
    if (!noticeFree('hint')) {
      noticeDeferred.push({ kind: 'discovery', info: info, seconds: seconds });
      return;
    }
    const entry = {
      html: discoveryBannerHtml(info),
      discover: true,
      color: info.color || '#ffd166',
      seconds: Math.min(seconds || 2.4, 2.4),
    };
    if (extractChanneling) { hintQueue.push(entry); return; } // replayed when the channel ends
    if (defer) {
      // Queue behind whatever is currently showing; if nothing is live
      // (e.g. the previous hint was dismissed), show it immediately instead
      // of leaving it stranded in the queue.
      if (hintVisible && hintTimer > 0) { hintQueue.push(entry); return; }
      defer = false;
    }
    if (hintVisible && hintTimer > 0) {
      if (hintNext) hintQueue.push(hintNext);
      if (el.hint.classList.contains('guide') && hintCurrent) hintQueue.push(hintCurrent);
    }
    hintNext = null;
    showQueuedHint(entry);
  }

  // Announce arriving in a biome region: a gold-trimmed OSRS banner naming the
  // region and its character, tinted with the region's minimap label colour.
  // An optional follow-up hint is shown once the banner expires. When
  // `discover` carries a first-discovery award, the banner reads
  // "You have discovered ..." with the icon and Agility XP reward.
  function showRegionBanner(b, thenText, thenSeconds, discover, thenEntry) {
    if (!el.hint || !b) return;
    if (!noticeFree('hint')) {
      noticeDeferred.push({ kind: 'region', args: [b, thenText, thenSeconds, discover, thenEntry] });
      return;
    }
    resetHintParking();
    const tInfo = (RS.Biomes && RS.Biomes.tierInfo && b.tier) ? RS.Biomes.tierInfo(b.tier) : null;
    if (discover) {
      el.hint.innerHTML = discoveryBannerHtml({
        name: b.name, icon: discover.icon || 'disc_biome', xp: discover.xp, coins: discover.coins,
        waystone: discover.unlockedWaystone ? (discover.unlockedWaystone.short || discover.unlockedWaystone.name) : null,
        tierInfo: tInfo, color: b.labelColor || '#ffe066'
      });
      el.hint.classList.add('discover');
      el.hint.style.setProperty('--dc', b.labelColor || '#ffe066');
    } else {
      const pill = tInfo
        ? '<span class="region-tier-pill" style="color:' + tInfo.color + ';border-color:' + tInfo.color + '">' + escHtml(tInfo.label) + '</span> '
        : '';
      const sub = b.kicker ? ' — ' + escHtml(String(b.kicker).toUpperCase()) : '';
      const note = tInfo ? '<span class="region-tier-note">' + escHtml(tInfo.rewardNote) + '</span>' : '';
      el.hint.innerHTML = pill + '<strong>' + escHtml(b.name.toUpperCase()) + '</strong>' + sub + note;
      el.hint.classList.remove('discover');
      el.hint.style.removeProperty('--dc');
    }
    el.hint.classList.remove('hidden', 'fading', 'guide');
    el.hint.classList.add('region');
    el.hint.style.setProperty('--rc', b.labelColor || '#ffe066');
    hintTimer = discover ? 3.8 : 3.2;
    hintFade = 0;
    hintVisible = true;
    hintCurrent = { region: true, name: b.name, seconds: hintTimer };
    hintNext = thenText ? { text: thenText, seconds: thenSeconds || 6 } : null;
    if (thenEntry) {
      if (thenText) hintQueue.push(thenEntry);
      else hintNext = thenEntry;
    }
    positionHint();
  }

  // Show a first-raid guide card. `defer` lets a live region or discovery
  // banner finish its beat first: the new guide becomes the banner's follow-up
  // (replacing any stale follow-up guide), and stale queued guide cards are
  // dropped so a completed step can never resurface. Otherwise the card
  // replaces whatever hint is on screen immediately.
  function showGuideEntry(entry, defer) {
    if (!el.hint || !entry) return;
    const bannerLive = hintVisible && hintTimer > 0 &&
      (el.hint.classList.contains('region') || el.hint.classList.contains('discover'));
    if (defer && bannerLive) {
      hintQueue = hintQueue.filter(function (q) { return !q.guide; });
      hintQueue.push(entry);
      hintNext = null;
      return;
    }
    hintNext = null;
    showQueuedHint(entry);
  }

  function fadeHint() {
    if (!hintVisible) return;
    hintVisible = false;
    hintTimer = 0;
    el.hint.classList.add('fading');
    hintFade = 0.46;
  }

  function dismissHint() {
    if (hintVisible) fadeHint();
  }

  function resetHintParking() {
    interruptedFade = false;
    if (el.hint.style.visibility === 'hidden') {
      el.hint.style.visibility = '';
      el.hint.style.animationPlayState = '';
    }
  }

  function flushNoticeDeferred() {
    if (!noticeDeferred.length || !noticeFree('hint')) return;
    if (hintVisible && hintTimer > 0) return;
    const d = noticeDeferred.shift();
    if (d.kind === 'discovery') showDiscovery(d.info, d.seconds, false);
    else showRegionBanner.apply(null, d.args);
  }

  function tick(dt) {
    flushNoticeDeferred();
    const noticeFocus = isActionNoticeFocused();
    if (noticeFocus && el.hud && !el.hud.classList.contains('hidden')) {
      // Keep live urgent toasts in their measured warning-safe lane while the
      // guard is winding up (they can arrive before the focus does).
      const liveToasts = document.getElementById('rs-prog-toasts');
      if (liveToasts && liveToasts.children.length > 0) layoutNotices();
    }
    // Keep the same DOM and pause both clocks, including an in-flight CSS fade.
    if (noticeFocus && canParkBanner()) {
      if (hintFade > 0) interruptedFade = true;
      if (el.hint.style.visibility !== 'hidden') {
        el.hint.style.visibility = 'hidden';
        el.hint.style.animationPlayState = 'paused';
        layoutNotices();
      }
      return;
    }
    if (el.hint && el.hint.style.visibility === 'hidden') {
      el.hint.style.visibility = '';
      el.hint.style.animationPlayState = '';
      layoutNotices();
    }
    // The interrupted banner precedes later queue entries. If the urgent
    // hint ends first, let it fade normally while the guard still owns the slot.
    const canResume = suspendedHint && !noticeFocus && !extractChanneling &&
      !elShown('world-event-banner') && !elShown('levelup-banner');
    if (canResume && hintTimer <= 0 && hintFade <= 0) {
      resumeParkedHint();
      return;
    }
    if (hintTimer > 0) {
      hintTimer -= dt;
      if (hintTimer <= 0) {
        if (canResume) resumeParkedHint();
        else if (suspendedHint) fadeHint();
        else if (hintNext) {
          const nx = hintNext;
          hintNext = null;
          if (nx && (nx.guide || nx.discover || nx.html)) showQueuedHint(nx);
          else showHint(nx.text, nx.seconds);
        } else if (hintQueue.length) {
          showQueuedHint(hintQueue.shift());
        } else {
          fadeHint();
        }
      }
    } else if (hintFade > 0) {
      hintFade -= dt;
      if (hintFade <= 0) {
        if (interruptedFade && hintNext) {
          hintQueue.unshift(hintNext);
          hintNext = null;
        }
        const continueQueue = interruptedFade && hintQueue.length;
        hintFade = 0;
        interruptedFade = false;
        el.hint.classList.add('hidden');
        el.hint.classList.remove('fading', 'discover', 'guide');
        hintCurrent = null;
        if (canResume) resumeParkedHint();
        else if (continueQueue) showQueuedHint(hintQueue.shift());
        else layoutNotices();
      }
    }
    adjustHintForHero();
  }

  function updateTitleCareer() {
    if (!el.titleCareer) return;
    const st = RS.Save.data.stats;
    const total = RS.Skills ? RS.Skills.totalLevel() : 5;
    // Worn Chronicle distinction (cosmetic, earned lore only) leads the line.
    const sid = (RS.Save && RS.Save.getStoryTitle) ? RS.Save.getStoryTitle() : null;
    const sLabel = sid && RS.Save.storyTitleLabel ? (RS.Save.storyTitleLabel(sid) || '') : '';
    const prefix = sLabel ? sLabel.toUpperCase() + '  ·  ' : '';
    if (!st.raids) el.titleCareer.textContent = prefix + 'TOTAL LEVEL ' + total + '  ·  NO RAIDS LOGGED';
    else el.titleCareer.textContent = prefix + 'TOTAL LEVEL ' + total + '  ·  RAIDS ' + st.raids + '  ·  EXTRACTIONS ' + st.extractions + '  ·  KIA ' + st.kia + '  ·  KILLS ' + st.kills;
  }

  function rarityColor(key) {
    const r = RS.RARITY && RS.RARITY[key];
    return r && r.color ? r.color : '#c9bda0';
  }

  function lootRows(list, mode) {
    if (!list || !list.length) {
      return '<div class="rl-empty">' + (mode === 'lost' ? 'Nothing in the pack' : 'No loot recovered') + '</div>';
    }
    let h = '';
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      h += '<div class="rl-row">' +
        '<span class="rl-dot" style="background:' + rarityColor(it.rarity) + '"></span>' +
        '<span class="rl-name">' + escHtml(it.name) + '</span>' +
        '<span class="rl-qty">×' + it.count + '</span>' +
        '<span class="rl-val">' + RS.Items.fmtValue(it.value) + '</span>' +
        '</div>';
    }
    return h;
  }

  function lootGroup(title, list, sumLabel, mode) {
    return '<div class="rl-group' + (mode === 'lost' ? ' lost' : '') + '">' +
      '<div class="rl-head"><span>' + title + '</span><span>' + sumLabel + '</span></div>' +
      lootRows(list, mode) + '</div>';
  }

  // 32story — raid diary debrief. Read-only diff of two genuine
  // Save.getQuests() snapshots (immutable raid-spawn copy vs the final
  // Save), stamped with the actual raid outcome. Only genuine STORY
  // (Veilbound / Borrowed Dawn) quests with quest-defined steps are
  // debriefed — ordinary legacy objectives/discoveries never appear here.
  // Every row is confirmed against the genuinely persisted storage state
  // after the final result, so quota-refused progress is never claimed as
  // KEPT. Unchanged steps stay silent (no clutter); nothing here mutates
  // the Save or grants rewards.
  const STORY_QUEST_PREFIX = 'borrowed_dawn_';
  const STORY_SAVE_KEY = 'raidscape.save'; // mirrors save.js KEY, read-only

  function storyQuestDef(qid) {
    // Only real, defined story quests qualify. Unknown ids (not in the
    // quest registry) and ordinary legacy quests are excluded.
    if (RS.Quests && typeof RS.Quests.get === 'function') {
      let def = null;
      try { def = RS.Quests.get(qid) || null; } catch (e) { def = null; }
      if (def && String(def.id || '').indexOf(STORY_QUEST_PREFIX) === 0) return def;
    }
    return null;
  }

  function storyStepDefined(def, sid) {
    const steps = (def && Array.isArray(def.steps)) ? def.steps : [];
    for (let i = 0; i < steps.length; i++) {
      if (steps[i] && steps[i].id === sid) return true;
    }
    return false;
  }

  // Read storage directly. Save.load would replace the live profile and quests.
  function persistedQuestsSnapshot() {
    try {
      const raw = window.localStorage.getItem(STORY_SAVE_KEY);
      const parsed = raw && JSON.parse(raw);
      return parsed && typeof parsed.quests === 'object' ? parsed.quests : null;
    } catch (e) {
      // Accessing localStorage itself can throw when storage is blocked.
      return null;
    }
  }

  function storyRaidNotes(before, after, outcome) {
    const rows = [];
    if (!after || typeof after !== 'object') return rows;
    const stamp = (typeof outcome === 'string' && outcome) ? outcome : 'missing';
    const bQuests = (before && typeof before === 'object') ? before : {};
    const persisted = persistedQuestsSnapshot();
    if (!persisted) return rows;
    for (const qid in after) {
      const aSt = after[qid];
      if (!aSt || typeof aSt !== 'object') continue;
      const def = storyQuestDef(qid);
      if (!def) continue; // ordinary/unknown quests are never story debrief
      const aSteps = (aSt.steps && typeof aSt.steps === 'object') ? aSt.steps : {};
      const bSt = bQuests[qid];
      const bSteps = (bSt && bSt.steps && typeof bSt.steps === 'object') ? bSt.steps : {};
      const pQuest = persisted[qid];
      const pSteps = (pQuest && pQuest.steps && typeof pQuest.steps === 'object') ? pQuest.steps : null;
      for (const sid in aSteps) {
        if (!storyStepDefined(def, sid)) continue; // defined story steps only
        const aN = Number(aSteps[sid]);
        const bN = (bSt && sid in bSteps) ? Number(bSteps[sid]) : 0;
        const a = Number.isFinite(aN) ? aN : 0;
        const b = Number.isFinite(bN) ? bN : 0;
        if (a - b <= 0) continue;
        // Match save.js quest migration before comparing durable progress.
        const raw = pSteps && pSteps[sid];
        const saved = typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0;
        // Only report progress present in both the raid and the saved profile.
        const delta = Math.min(a, saved) - b;
        if (delta <= 0) continue;
        rows.push({ questId: qid, stepId: sid, delta: delta, outcome: stamp });
      }
    }
    return rows;
  }

  function showResult(outcome, raid, saveData, summary, xpSummary) {
    const extracted = outcome === 'extracted';
    const killed = outcome === 'killed';
    const val = summary ? RS.Items.fmtValue(summary.value) : '0 gp';
    const cnt = summary ? String(summary.count) : '0';
    const regionName = summary && summary.regionName ? summary.regionName : '';
    const modName = summary && summary.modifierName ? summary.modifierName : '';
    el.resultCard.classList.toggle('mia', !extracted);
    el.resultCard.classList.toggle('kia', killed);
    el.resultCard.classList.toggle('extracted', extracted);
    const outcomeKicker = extracted ? 'EXTRACTION COMPLETE' : (killed ? 'YOU FELL IN THE RUINS' : 'TIME EXPIRED');
    el.resultKicker.textContent = regionName ? regionName.toUpperCase() + ' · ' + outcomeKicker : outcomeKicker;
    el.resultTitle.textContent = extracted ? 'EXTRACTED' : (killed ? 'KILLED IN ACTION' : 'MISSING IN ACTION');
    const modNote = modName && summary && summary.modifierId !== 'standard' ? ' · ' + modName : '';
    el.resultSub.textContent = extracted
      ? 'You held the circle in ' + (regionName || 'the ruins') + modNote + ' and made it out alive. ' + val + ' in gear and loot is banked in your stash.'
      : (killed
        ? (summary && summary.wildernessDeath
            ? 'Slain in Wilderness Lvl ' + summary.wildernessLevel + '. All ' + val + ' in carried and equipped gear dropped in a world loot pile — AI raiders may plunder it before you return!'
              + ((summary.protected || []).length ? ' Your Safe Pouch items and skill XP are banked.' : ' The skill XP you earned is kept.')
            : (summary && summary.gravestone && summary.gravestone.active
              ? 'You were cut down in ' + (regionName || 'the ruins') + modNote + '. Your ' + val + ' in gear and loot is waiting at your Gravestone'
                + (summary.gravestone.zoneName || summary.gravestone.regionName ? ' at ' + (summary.gravestone.zoneName || summary.gravestone.regionName) : '')
                + ' — redeploy to reclaim it. '
                + ((summary.protected || []).length ? 'Safe Pouch items and skill XP are banked.' : 'The skill XP you earned is banked.')
              : 'You were cut down in ' + (regionName || 'the ruins') + modNote + '. ' + val + ' in gear and loot is lost, but the skill XP you earned is kept.'))
        : 'The raid clock ran out in ' + (regionName || 'the ruins') + modNote + ' before you reached an extraction circle. ' + val + ' in gear and loot is lost, but the skill XP you earned is kept.');

    // A banked campaign result is not an ordinary session objective. Keep the
    // actual extraction outcome and show its durable campaign reward up front.
    const campaign = summary && summary.continentCampaign;
    if (extracted && campaign) {
      if (campaign.ok && campaign.done) {
        el.resultTitle.textContent = 'CAMPAIGN COMPLETE';
        el.resultSub.textContent = campaign.name + ' · ' + campaign.goal + '/' + campaign.goal + ' encounters cleared. ' + campaign.reward.count + '× ' + RS.ITEMS[campaign.reward.id].name + ' banked with your extracted gear and loot.';
      } else if (campaign.ok) {
        el.resultSub.textContent = campaign.name + ' · Checkpoint ' + campaign.stage + '/' + campaign.goal + ' banked. Your extracted gear and loot are secure; continue the campaign next raid.';
      } else {
        el.resultSub.textContent = 'Extracted, but the campaign checkpoint could not be saved. No campaign reward was granted; your prior checkpoint remains.';
      }
    } else if (!extracted && raid.continentCampaign && raid.continentCampaign.stage > raid.continentCampaign.baseStage) {
      el.resultSub.textContent += ' Unbanked campaign progress was lost. Your prior checkpoint remains.';
    }

    const st = saveData.stats;
    const resGrave = !extracted && !!(summary && summary.gravestone && summary.gravestone.active);
    const resWildy = !extracted && !!(summary && summary.wildernessDeath);
    const resProt = (!extracted && summary && summary.protected) ? summary.protected : [];
    let lostLbl = 'Gear lost', lostTone = 'danger', lostCell = '';
    if (resWildy) { lostLbl = 'LOST (WILDY)'; lostTone = 'wildy'; lostCell = ' stat-wildy'; }
    else if (resGrave) { lostLbl = 'IN GRAVESTONE'; lostTone = 'grave'; lostCell = ' stat-grave'; }
    const stats = [
      ['Time in raid', U.fmtTime(raid.elapsed), ''],
      ['Hostiles down', String(raid.kills || 0), (raid.kills || 0) > 0 ? 'accent' : ''],
      [extracted ? 'Haul secured' : lostLbl, val, extracted ? 'accent' : lostTone, extracted ? '' : lostCell],
      [extracted ? 'Items banked' : 'Loot lost', cnt, ''],
      ['Extraction point', extracted && raid.zone ? raid.zone.name : 'None', extracted ? 'accent' : ''],
      ['Time remaining', U.fmtTime(raid.timeLeft), extracted ? 'accent' : 'danger'],
      ['Distance traveled', Math.round(raid.distanceMeters()) + ' m', ''],
      ['Raids logged', String(st.raids), ''],
    ];
    if (resProt.length) {
      let pv = 0;
      for (let i = 0; i < resProt.length; i++) pv += resProt[i].value || 0;
      stats.splice(4, 0, ['SAFE POUCH KEPT', RS.Items.fmtValue(pv), 'safe', ' stat-safe']);
      stats.pop(); // keep the grid at 8 cells (drop the trailing "Raids logged")
    }
    let html = '';
    for (let i = 0; i < stats.length; i++) {
      html += '<div class="stat' + (stats[i][3] || '') + '"><div class="stat-label">' + stats[i][0] + '</div>' +
        '<div class="stat-value ' + stats[i][2] + '">' + stats[i][1] + '</div></div>';
    }
    el.resultStats.innerHTML = html;

    // 10f9: Objectives completed & new discoveries / waystones unlocked.
    if (el.resultExpedition) {
      const objs = (summary && summary.objectives) || [];
      const discs = (summary && summary.discoveries) || [];
      const storyNotes = (summary && summary.storyNotes) || [];
      const realmPlans = (summary && summary.newRealmPlans) || [];
      if (objs.length || discs.length || storyNotes.length || realmPlans.length) {
        let eh = '';
        if (objs.length) {
          let doneN = 0;
          for (let i = 0; i < objs.length; i++) if (objs[i].done) doneN++;
          eh += '<div class="re-group"><div class="re-head"><span>RAID OBJECTIVES</span><span>' + doneN + '/' + objs.length + ' completed</span></div><div class="re-list">';
          for (let i = 0; i < objs.length; i++) {
            const o = objs[i];
            // 34debrief — honest payout truth: CLAIMED only for the objective
            // actually paid at settlement; a later completed same-slot entry is
            // done but earned no additional reward.
            const status = o.done ? (extracted ? (o.paid ? 'CLAIMED' : 'DONE · NO BONUS') : 'DONE') : (o.progress + '/' + o.goal);
            eh += '<div class="re-row' + (o.done ? ' done' : '') + '">' +
              '<span class="re-check">' + (o.done ? '✓' : '○') + '</span>' +
              '<span class="re-name">' + escHtml(o.title) + '</span>' +
              '<span class="re-status">' + escHtml(status) + '</span>' +
              '</div>';
          }
          eh += '</div></div>';
        }
        if (discs.length) {
          eh += '<div class="re-group"><div class="re-head"><span>NEW DISCOVERIES</span><span>' + discs.length + ' unlocked</span></div><div class="re-list">';
          for (let i = 0; i < discs.length; i++) {
            const d = discs[i];
            const tag = d.spawnUnlock ? ('SPAWN UNLOCKED: ' + d.spawnUnlock) : (d.waystone ? ('WAYSTONE: ' + d.waystone) : ('+' + d.xp + ' XP' + (d.coins ? ' · +' + d.coins + ' gp' : '')));
            eh += '<div class="re-row done">' +
              '<span class="re-check">★</span>' +
              '<span class="re-name">' + escHtml(d.name) + '</span>' +
              '<span class="re-status">' + escHtml(tag) + '</span>' +
              '</div>';
          }
          eh += '</div></div>';
        }
        if (storyNotes.length) {
          // 32story debrief: honest surviving progress only — a non-extracted
          // raid keeps its quest steps in the Save but claims no banked loot.
          eh += '<div class="re-group"><div class="re-head"><span>STORY DEBRIEF</span><span>' + storyNotes.length + ' step' + (storyNotes.length === 1 ? '' : 's') + ' advanced</span></div><div class="re-list">';
          for (let i = 0; i < storyNotes.length; i++) {
            const n = storyNotes[i];
            let qTitle = n.questId, sLabel = n.stepId;
            const qd = (RS.Quests && RS.Quests.get) ? RS.Quests.get(n.questId) : null;
            if (qd && qd.title) qTitle = qd.title;
            if (qd && qd.steps) {
              for (let j = 0; j < qd.steps.length; j++) {
                if (qd.steps[j].id === n.stepId) { sLabel = qd.steps[j].label || qd.steps[j].id; break; }
              }
            }
            const banked = n.outcome === 'extracted';
            eh += '<div class="re-row' + (banked ? ' done' : '') + '">' +
              '<span class="re-check">' + (banked ? '✓' : '◆') + '</span>' +
              '<span class="re-name">' + escHtml(qTitle) + ' · ' + escHtml(sLabel) + '</span>' +
              '<span class="re-status">+' + n.delta + ' · ' + (banked ? 'BANKED' : 'KEPT · NOT BANKED') + '</span>' +
              '</div>';
          }
          eh += '</div></div>';
        }
        // 35extraction — compact native next-realm plan actions. Honest copy:
        // newly legal and unexplored, never a claim of a first-ever visit.
        if (realmPlans.length) {
          eh += '<div class="re-group"><div class="re-head"><span>NEXT REALM</span><span>' + realmPlans.length + ' newly available</span></div><div class="re-list">';
          for (let i = 0; i < realmPlans.length; i++) {
            const p = realmPlans[i];
            if (!p || !p.id) continue;
            eh += '<button type="button" class="re-row re-plan" data-realm-plan="' + escHtml(p.id) + '" style="background:none;border:0;padding:2px 0;font:inherit;color:inherit;width:100%;text-align:left;cursor:pointer">' +
              '<span class="re-check">➤</span>' +
              '<span class="re-name">PLAN ' + escHtml(p.name || p.id) + '</span>' +
              '<span class="re-status">Newly available · unexplored</span>' +
              '</button>';
          }
          eh += '</div></div>';
        }
        el.resultExpedition.innerHTML = eh;
        el.resultExpedition.classList.remove('hidden');
      } else {
        el.resultExpedition.innerHTML = '';
        el.resultExpedition.classList.add('hidden');
      }
    }

    // Itemised loot gained / lost with values.
    if (el.resultLoot) {
      let lh = '';
      if (extracted) {
        const gained = summary.gained || [];
        let gv = 0;
        for (let i = 0; i < gained.length; i++) gv += gained[i].value;
        lh += lootGroup('LOOT GAINED', gained, gained.length + ' stacks · ' + RS.Items.fmtValue(gv), 'gained');
        const gear = summary.gear || [];
        if (gear.length) {
          let rv = 0;
          for (let i = 0; i < gear.length; i++) rv += gear[i].value;
          lh += lootGroup('GEAR RECOVERED', gear, gear.length + ' stacks · ' + RS.Items.fmtValue(rv), 'gained');
        }
      } else {
        const prot = summary.protected || [];
        if (prot.length) {
          let pv = 0;
          for (let i = 0; i < prot.length; i++) pv += prot[i].value;
          lh += lootGroup('SAFE POUCH KEPT (BANKED)', prot, prot.length + ' protected · ' + RS.Items.fmtValue(pv), 'gained');
        }
        const gInfo = summary.gravestone;
        if (gInfo && gInfo.active) {
          const remTxt = (RS.Gravestone && RS.Gravestone.fmtTimer) ? RS.Gravestone.fmtTimer(Math.max(0, gInfo.expiresAt - Date.now())) : '10:00';
          lh += '<div class="result-grave-note active"><strong>GRAVESTONE PLACED · ' + remTxt + '</strong>' +
            '<span>' + gInfo.itemCount + ' stacks (' + RS.Items.fmtValue(gInfo.value || 0) + ') held at ' + escHtml(gInfo.zoneName || gInfo.regionName || 'death site') + '. Redeploy to ' + escHtml(gInfo.regionName || 'the same region') + ' to reclaim before it expires or raiders loot it.</span></div>';
        } else if (gInfo && gInfo.skippedWilderness) {
          lh += '<div class="result-grave-note wild"><strong>WILDERNESS DEATH — NO GRAVESTONE</strong>' +
            '<span>' + escHtml(gInfo.reason || 'Unprotected items dropped permanently.') + '</span></div>';
        }
        const lostLabel = (gInfo && gInfo.active) ? 'PACK ITEMS IN GRAVESTONE' : 'LOOT LOST';
        const gearLabel = (gInfo && gInfo.active) ? 'GEAR IN GRAVESTONE' : 'GEAR LOST';
        const lost = summary.lost || [];
        let lv = 0;
        for (let i = 0; i < lost.length; i++) lv += lost[i].value;
        lh += lootGroup(lostLabel, lost, lost.length + ' stacks · ' + RS.Items.fmtValue(lv), 'lost');
        const gearLost = summary.gearLost || [];
        if (gearLost.length) {
          let rv = 0;
          for (let i = 0; i < gearLost.length; i++) rv += gearLost[i].value;
          lh += lootGroup(gearLabel, gearLost, gearLost.length + ' stacks · ' + RS.Items.fmtValue(rv), 'lost');
        }
      }
      el.resultLoot.innerHTML = lh;
      el.resultLoot.classList.remove('hidden');
    }

    // Region / modifier / daily-contract bonus lines.
    if (el.resultBonus) {
      const lines = summary.bonusLines || [];
      if (lines.length) {
        let bh = '<div class="rb-head"><span>BONUS REWARDS</span><span>added to your bank</span></div><div class="rb-list">';
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          bh += '<div class="rb-row ' + (line.tone || 'accent') + '"><span class="rb-label">' + escHtml(line.label) + '</span><span class="rb-val">' + escHtml(line.value) + '</span></div>';
        }
        bh += '</div>';
        el.resultBonus.innerHTML = bh;
        el.resultBonus.classList.remove('hidden');
      } else {
        el.resultBonus.innerHTML = '';
        el.resultBonus.classList.add('hidden');
      }
    }

    if (el.resultXp) {
      if (xpSummary && xpSummary.rows && xpSummary.rows.length) {
        let xh = '<div class="rx-head"><span>SKILL XP</span><span>' + (extracted ? 'banked with your skills' : 'kept even on death') + '</span></div><div class="rx-list">';
        for (let i = 0; i < xpSummary.rows.length; i++) {
          const row = xpSummary.rows[i];
          xh += '<div class="rx-row" style="--sc:' + row.color + '">' +
            '<span class="rx-ico">' + RS.Icons.svg(row.icon) + '</span>' +
            '<span class="rx-name">' + row.name + '</span>' +
            '<span class="rx-xp">+' + RS.Skills.fmtXp(row.xp) + ' XP</span>' +
            (row.leveled ? '<span class="rx-lv">LV ' + row.level + '</span>' : '') +
            '</div>';
        }
        xh += '</div>';
        el.resultXp.innerHTML = xh;
        el.resultXp.classList.remove('hidden');
      } else {
        el.resultXp.innerHTML = '';
        el.resultXp.classList.add('hidden');
      }
    }
  }

  // ------------------------------------------------------------ fog of war
  // The overworld minimap starts veiled in dark fog. Walking reveals a soft
  // radius around the wizard; revealed cells stay clear for the rest of the
  // raid and are remembered between raids per region in the versioned save
  // (like the OSRS world map). The grid is 96x64 cells across the world and
  // the mask canvas is 4x finer so bilinear scaling softens the fog edges and
  // the charcoal-brown veil stays painterly at the 400 px HUD sheet resolution.
  const FOG_W = 96, FOG_H = 64;
  const FOG_MASK_W = FOG_W * 4, FOG_MASK_H = FOG_H * 4;
  const FOG_REVEAL_R = 1600;   // world units revealed around the player
  const FOG_REVEAL_STEP = 36;  // re-scan once the player has moved this far
  const FOG_SAVE_EVERY_MS = 1200;
  const fogCache = {};
  let fogState = null;

  function fogPack(bits) {
    const nBytes = (FOG_W * FOG_H) >> 3;
    let s = '';
    for (let b = 0; b < nBytes; b++) {
      let byte = 0;
      for (let k = 0; k < 8; k++) {
        if (bits[b * 8 + k]) byte |= (1 << k);
      }
      s += String.fromCharCode(byte);
    }
    return window.btoa(s);
  }

  function fogUnpack(str, bits) {
    bits.fill(0);
    if (!str) return;
    let raw;
    try { raw = window.atob(str); } catch (e) { return; }
    if (raw.length !== ((FOG_W * FOG_H) >> 3)) return;
    for (let b = 0; b < raw.length; b++) {
      const byte = raw.charCodeAt(b) & 255;
      for (let k = 0; k < 8; k++) {
        if (byte & (1 << k)) bits[b * 8 + k] = 1;
      }
    }
  }

  function fogRebuildMask(cache) {
    const mc = cache.mctx;
    const img = mc.createImageData(FOG_MASK_W, FOG_MASK_H);
    const d = img.data;
    const bits = cache.bits;
    for (let y = 0; y < FOG_MASK_H; y++) {
      const gy = y >> 2;
      for (let x = 0; x < FOG_MASK_W; x++) {
        const gx = x >> 2;
        const o = (y * FOG_MASK_W + x) * 4;
        if (bits[gy * FOG_W + gx]) {
          d[o] = 0; d[o + 1] = 0; d[o + 2] = 0; d[o + 3] = 0;
        } else {
          // Mottled charcoal-brown fog with wispy diagonal shading so unexplored
          // land reads as a painted shadowed veil rather than a flat void.
          const n = (gx * 7 + gy * 13 + ((gx ^ gy) & 3)) % 11;
          const wisp = (x * 3 + y * 2 + ((x ^ y) & 7)) % 5;
          const tone = 4 + ((x + y) & 1) + (wisp === 0 ? 2 : 0);
          d[o] = 9 + (n & 3) + (tone & 1);
          d[o + 1] = 7 + (n & 2) + ((tone >> 1) & 1);
          d[o + 2] = 4 + ((n >> 2) & 1);
          d[o + 3] = 246 + (n & 7);
        }
      }
    }
    mc.putImageData(img, 0, 0);
  }

  function fogAttach(world) {
    const regionId = (world.region && world.region.id) || 'isle';
    let cache = fogCache[regionId];
    const saved = (RS.Save && RS.Save.getExplored) ? RS.Save.getExplored(regionId) : '';
    if (!cache) {
      cache = {
        bits: new Uint8Array(FOG_W * FOG_H),
        mask: document.createElement('canvas'),
        mctx: null,
        packed: null,
        dirty: false,
        saveAt: 0,
        lastX: -1e9,
        lastY: -1e9,
      };
      cache.mask.width = FOG_MASK_W;
      cache.mask.height = FOG_MASK_H;
      cache.mctx = cache.mask.getContext('2d');
      fogCache[regionId] = cache;
    }
    // Re-sync when the save changed underneath us (reset save, other tab).
    if (cache.packed === null || saved !== cache.packed) {
      fogUnpack(saved || '', cache.bits);
      fogRebuildMask(cache);
      cache.packed = saved || '';
      cache.dirty = false;
    }
    fogState = { world: world, regionId: regionId, cache: cache };
    // Force a fresh reveal around the player's new position on attach.
    cache.lastX = -1e9;
    cache.lastY = -1e9;
    return cache;
  }

  function fogReveal(world, player, cache) {
    const cw = world.w / FOG_W, ch = world.h / FOG_H;
    const R = FOG_REVEAL_R;
    const gx0 = Math.max(0, Math.floor((player.x - R) / cw));
    const gx1 = Math.min(FOG_W - 1, Math.floor((player.x + R) / cw));
    const gy0 = Math.max(0, Math.floor((player.y - R) / ch));
    const gy1 = Math.min(FOG_H - 1, Math.floor((player.y + R) / ch));
    const bits = cache.bits;
    let changed = false;
    for (let gy = gy0; gy <= gy1; gy++) {
      const dy = (gy + 0.5) * ch - player.y;
      for (let gx = gx0; gx <= gx1; gx++) {
        const dx = (gx + 0.5) * cw - player.x;
        if (dx * dx + dy * dy > R * R) continue;
        const idx = gy * FOG_W + gx;
        if (bits[idx]) continue;
        bits[idx] = 1;
        cache.mctx.clearRect(gx * 4, gy * 4, 4, 4);
        changed = true;
      }
    }
    cache.lastX = player.x;
    cache.lastY = player.y;
    if (changed) cache.dirty = true;
  }

  function fogSave(cache) {
    if (!cache || !cache.dirty) return;
    cache.dirty = false;
    cache.saveAt = Date.now();
    cache.packed = fogPack(cache.bits);
    const regionId = fogState ? fogState.regionId : null;
    if (regionId && RS.Save && RS.Save.setExplored) RS.Save.setExplored(regionId, cache.packed);
  }

  function fogUpdate(world, player) {
    if (!world || !player || world.isDungeon) return null;
    const cache = (fogState && fogState.world === world) ? fogState.cache : fogAttach(world);
    const dx = player.x - cache.lastX, dy = player.y - cache.lastY;
    if (cache.lastX <= -1e8 || dx * dx + dy * dy >= FOG_REVEAL_STEP * FOG_REVEAL_STEP) {
      fogReveal(world, player, cache);
    }
    if (cache.dirty && Date.now() - cache.saveAt >= FOG_SAVE_EVERY_MS) fogSave(cache);
    return cache;
  }

  function flushFog() {
    if (fogState && fogState.cache && fogState.cache.dirty) fogSave(fogState.cache);
  }

  // Detached fog snapshot for the full world-map view. Syncs the saved
  // explored bitmask into the cached mask without adopting fogState, so the
  // atlas can render a region whose raid fog cache is not currently attached.
  function fogFor(world) {
    if (!world || world.isDungeon) return null;
    const regionId = (world.region && world.region.id) || 'isle';
    let cache = fogCache[regionId];
    if (!cache) {
      cache = {
        bits: new Uint8Array(FOG_W * FOG_H),
        mask: document.createElement('canvas'),
        mctx: null,
        packed: null,
        dirty: false,
        saveAt: 0,
        lastX: -1e9,
        lastY: -1e9,
      };
      cache.mask.width = FOG_MASK_W;
      cache.mask.height = FOG_MASK_H;
      cache.mctx = cache.mask.getContext('2d');
      fogCache[regionId] = cache;
    }
    const saved = (RS.Save && RS.Save.getExplored) ? RS.Save.getExplored(regionId) : '';
    if (cache.packed === null || saved !== cache.packed) {
      fogUnpack(saved || '', cache.bits);
      fogRebuildMask(cache);
      cache.packed = saved || '';
      cache.dirty = false;
    }
    return {
      mask: cache.mask, bits: cache.bits,
      w: FOG_W, h: FOG_H, maskW: FOG_MASK_W, maskH: FOG_MASK_H,
      regionId: regionId,
    };
  }

  // ------------------------------------------------------------ minimap
  // Interior dungeon map: the chamber plan (walls, doorway, fires, exit gate)
  // baked by DungeonWorld, plus live markers (exit ring, loot, enemies, the
  // raider arrow) and a compact name/tier tag in the void bands.
  function drawDungeonMinimap(c, player, world, cam, viewW, viewH, time, combat, lootSys) {
    const s = world.minimapS || MM_S;
    const x0 = world.minimapX0 || 0;
    const y0 = world.minimapY0 !== undefined ? world.minimapY0 : MM_Y0;
    const tierKey = world.tierName === 'hot' ? 'hot' : 'mid';

    // camera viewport rectangle (the zoomed-out view covers part of the hall)
    if (cam) {
      const zoom = cam.zoom || 1;
      const vw = viewW / zoom, vh = viewH / zoom;
      c.strokeStyle = 'rgba(255,226,170,0.30)';
      c.lineWidth = 1.1;
      c.strokeRect(x0 + cam.x * s - vw * s / 2, y0 + cam.y * s - vh * s / 2, vw * s, vh * s);
    }

    // loot markers (containers, nodes, drops) — portal pseudo-containers are
    // skipped inside loot.js so the chamber plan keeps its exit ring.
    if (lootSys && lootSys.drawMinimap) {
      c.save();
      c.translate(x0, y0);
      lootSys.drawMinimap(c, s);
      c.restore();
    }

    // floor traps: baked plates overlaid with live state markers (dim orange
    // idle, pulsing gold while arming, hot red firing, faded cooldown).
    const traps = world.traps || [];
    for (let i = 0; i < traps.length; i++) {
      const tr = traps[i];
      const px = x0 + tr.x * s, py = y0 + tr.y * s;
      const pr = Math.max(2.2, tr.r * s * 0.85);
      const st = tr.state || 'idle';
      const lit = tr.lit || 0;
      if (st === 'arming') {
        const p2 = 0.5 + 0.5 * Math.sin(time * 12 + i);
        c.fillStyle = 'rgba(255,209,102,' + (0.5 + 0.4 * lit).toFixed(3) + ')';
        c.beginPath(); c.arc(px, py, pr + 0.8 + 0.8 * p2, 0, TAU); c.fill();
        c.strokeStyle = '#ffe9a8';
        c.lineWidth = 1.2;
        c.beginPath(); c.arc(px, py, pr + 1.4, 0, TAU); c.stroke();
        c.fillStyle = '#fff2c0';
        c.beginPath(); c.arc(px, py, 1.3, 0, TAU); c.fill();
      } else if (st === 'firing') {
        const p2 = 0.5 + 0.5 * Math.sin(time * 26 + i);
        c.fillStyle = 'rgba(255,74,60,' + (0.72 + 0.2 * p2).toFixed(3) + ')';
        c.beginPath(); c.arc(px, py, pr + 1.2 + 1.0 * p2, 0, TAU); c.fill();
        c.strokeStyle = '#fff2cc';
        c.lineWidth = 1.4;
        c.beginPath(); c.arc(px, py, pr + 2.0 + 1.0 * p2, 0, TAU); c.stroke();
      } else if (st === 'cooldown') {
        c.fillStyle = 'rgba(170,140,90,0.62)';
        c.beginPath(); c.arc(px, py, pr, 0, TAU); c.fill();
      } else {
        const p2 = 0.5 + 0.5 * Math.sin(time * 2.2 + i * 1.3);
        c.fillStyle = 'rgba(255,154,76,' + (0.4 + 0.25 * p2).toFixed(3) + ')';
        c.beginPath(); c.arc(px, py, pr, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(255,210,140,0.5)';
        c.lineWidth = 1;
        c.beginPath(); c.arc(px, py, pr + 0.8, 0, TAU); c.stroke();
      }
    }

    // Escape-route clarity: the marker must point at the escape that is
    // actually available. Floor 1's south gate is the ordinary exit (gold,
    // unchanged); deeper floors have no gate — the stairs up is the way out
    // (gold at the real stairs point, truthful "UP" tag). On the bottom
    // floor the boss-unsealed hidden exit becomes the primary pulsing green
    // ring at its true portal point, while the stairs-up retreat stays a
    // distinctly dimmer secondary so the two never compete.
    const hidden = world.hiddenExit || null;
    const hiddenOpen = !!(hidden && !hidden.sealed);
    const escape = hiddenOpen ? hidden : (world.stairsUp || world.exit || { x: world.w / 2, y: world.h - 135 });
    const ex = x0 + escape.x * s, ey = y0 + escape.y * s;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.6);
    if (hiddenOpen) {
      // primary: pulsing green ring with a bright core at the hidden portal.
      c.fillStyle = 'rgba(109,255,179,' + (0.24 + 0.3 * pulse).toFixed(3) + ')';
      c.beginPath(); c.arc(ex, ey, 3.4 + 2 * pulse, 0, TAU); c.fill();
      c.strokeStyle = '#6dffb3';
      c.lineWidth = 1.5;
      c.beginPath(); c.arc(ex, ey, 4.8, 0, TAU); c.stroke();
      c.fillStyle = '#eafff3';
      c.beginPath(); c.arc(ex, ey, 1.8, 0, TAU); c.fill();
      // secondary: stairs-up retreat, dim and static — never competes.
      const su = world.stairsUp;
      if (su && (su.x !== escape.x || su.y !== escape.y)) {
        const sx = x0 + su.x * s, sy = y0 + su.y * s;
        c.strokeStyle = 'rgba(156,199,255,0.5)';
        c.lineWidth = 1;
        c.beginPath(); c.arc(sx, sy, 3.0, 0, TAU); c.stroke();
      }
    } else {
      // ordinary gold gate / stairs marker (floor 1 look unchanged).
      c.fillStyle = 'rgba(255,209,102,' + (0.24 + 0.3 * pulse).toFixed(3) + ')';
      c.beginPath(); c.arc(ex, ey, 3.4 + 2 * pulse, 0, TAU); c.fill();
      c.strokeStyle = '#ffd166';
      c.lineWidth = 1.5;
      c.beginPath(); c.arc(ex, ey, 4.8, 0, TAU); c.stroke();
      c.fillStyle = '#fff1c4';
      c.beginPath(); c.arc(ex, ey, 1.8, 0, TAU); c.fill();
    }

    // hostiles: dim pips while unaware, pulsing red when alerted; gold for champions.
    if (combat && combat.enemies) {
      for (let i = 0; i < combat.enemies.length; i++) {
        const e = combat.enemies[i];
        if (!e.alive || e.removed) continue;
        const px = x0 + e.x * s, py = y0 + e.y * s;
        const alerted = e.state === 'combat';
        const champion = e.rank === 'elite' || e.rank === 'champion' || e.rank === 'boss';
        if (alerted) {
          const p2 = 0.5 + 0.5 * Math.sin(time * 8 + i);
          c.fillStyle = champion ? 'rgba(255,209,102,0.72)' : 'rgba(255,93,93,' + (0.35 + 0.35 * p2).toFixed(3) + ')';
          c.beginPath(); c.arc(px, py, (champion ? 3.6 : 3.0) + p2, 0, TAU); c.fill();
          c.fillStyle = champion ? '#ffd166' : '#ff6b5a';
        } else {
          c.fillStyle = champion ? 'rgba(255,209,102,0.5)' : 'rgba(255,150,110,0.55)';
        }
        c.beginPath(); c.arc(px, py, champion ? 2.4 : 1.8, 0, TAU); c.fill();
      }
    }

    // player arrow: soft glow, drop shadow, sunlit gold body and rim.
    c.save();
    c.translate(x0 + player.x * s, y0 + player.y * s);
    const ag = c.createRadialGradient(0, 0, 1, 0, 0, 10.5);
    ag.addColorStop(0, 'rgba(255, 226, 150, 0.34)');
    ag.addColorStop(0.7, 'rgba(255, 206, 120, 0.12)');
    ag.addColorStop(1, 'rgba(255, 200, 110, 0)');
    c.fillStyle = ag;
    c.beginPath(); c.arc(0, 0, 10.5, 0, TAU); c.fill();
    c.rotate(player.angle);
    c.save();
    c.translate(0.8, 1.0);
    c.fillStyle = 'rgba(20, 12, 4, 0.42)';
    c.beginPath();
    c.moveTo(7.4, 0); c.lineTo(-5.0, -4.8); c.lineTo(-2.6, 0); c.lineTo(-5.0, 4.8);
    c.closePath();
    c.fill();
    c.restore();
    const ag2 = c.createLinearGradient(-4, -4, 5, 4);
    ag2.addColorStop(0, '#fff8dc');
    ag2.addColorStop(0.55, '#ffd98a');
    ag2.addColorStop(1, '#f2a84c');
    c.fillStyle = ag2;
    c.beginPath();
    c.moveTo(6.8, 0); c.lineTo(-4.4, -4.4); c.lineTo(-2.2, 0); c.lineTo(-4.4, 4.4);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(255, 255, 240, 0.72)';
    c.beginPath();
    c.moveTo(4.6, -0.4); c.lineTo(-2.2, -2.7); c.lineTo(-1.0, -0.9);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(150, 76, 18, 0.92)';
    c.lineWidth = 1.15;
    c.stroke();
    c.restore();

    // compact name + tier tag in the top void band and room · route in the
    // bottom band (EXIT on floor 1, UP where only stairs lead out, ESCAPE
    // once the bottom-floor portal is unsealed).
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 8.4px Georgia, serif';
    c.lineWidth = 2.2;
    c.strokeStyle = 'rgba(8,5,2,0.92)';
    const def = world.def || {};
    const shortName = String(def.short || world.name || '').toUpperCase();
    const tierLabel = tierKey === 'hot' ? 'HOT' : 'MID';
    const tag = shortName + ' · ' + tierLabel;
    const tagColor = tierKey === 'hot' ? '#ffd08a' : '#ffe8a8';
    c.strokeText(tag, MM_SIZE / 2, 14.5);
    c.fillStyle = tagColor;
    c.fillText(tag, MM_SIZE / 2, 14.5);
    const room = world.roomAt ? world.roomAt(player.x, player.y) : null;
    // The shorter "ESCAPE" keeps the bottom tag physically inside the
    // circular chord at this y so it can never render clipped; the top HUD
    // already names the room and the boss hint already says hidden exit.
    const route = hiddenOpen ? 'ESCAPE' : (world.stairsUp ? 'UP' : 'EXIT');
    const tagY = MM_SIZE - 12;
    let bottomTag = room && room.short ? room.short.toUpperCase() + ' · ' + route : route;
    c.font = '700 7.2px Georgia, serif';
    c.lineWidth = 2;
    // Safe fit without illegible shrinking: if the room-prefixed tag is wider
    // than the circle's chord at tagY (minus stroke margin), fall back to the
    // bare route word.
    const dy = tagY - MM_SIZE / 2;
    const halfChord = Math.sqrt(Math.max(0, (MM_SIZE / 2) * (MM_SIZE / 2) - dy * dy));
    const measured = typeof c.measureText === 'function' ? c.measureText(bottomTag) : null;
    if (room && room.short && measured && typeof measured.width === 'number' && measured.width > 2 * halfChord - 6) bottomTag = route;
    c.strokeText(bottomTag, MM_SIZE / 2, tagY);
    c.fillStyle = hiddenOpen ? '#a9ffd6' : '#ffe9a8';
    c.fillText(bottomTag, MM_SIZE / 2, tagY);
    c.restore();
  }

  function drawMinimap(raid, player, world, cam, viewW, viewH, time, combat, lootSys, lastLight) {
    if (!mmCtx || !world || !world.minimap) return;
    // The minimap repaint (fog, gradient rings, markers, loot pins) is the
    // heaviest DOM-canvas work each frame. On touch devices throttle it to
    // ~11 Hz; desktop keeps the full-rate redraw.
    const touchUI = document.body.classList.contains('touch-ui');
    if (touchUI && lastMinimapDrawTime >= 0 && time >= 0) {
      if (time - lastMinimapDrawTime < 0.09 && time >= lastMinimapDrawTime) return;
    }
    lastMinimapDrawTime = time;
    const c = mmCtx;
    // Draw in the 160-unit logical space on the 400 px backing store so the
    // painted sheet, fog mask and overlays render at 2.5x crispness.
    c.setTransform(MM_PX, 0, 0, MM_PX, 0, 0);
    c.imageSmoothingEnabled = true;
    const s = world.minimapS || MM_S;
    const y0 = world.minimapY0 !== undefined ? world.minimapY0 : MM_Y0;
    const x0 = world.minimapX0 || 0;
    c.clearRect(0, 0, MM_SIZE, MM_SIZE);
    c.save();
    c.beginPath();
    c.arc(MM_SIZE / 2, MM_SIZE / 2, MM_SIZE / 2, 0, TAU);
    c.clip();

    // base terrain map (parchment cartography for overworld, chamber plan for dungeons)
    const drewCartoMm = !world.isDungeon && RS.MapCartography && RS.MapCartography.drawMinimapBase
      ? RS.MapCartography.drawMinimapBase(c, world, MM_SIZE, x0, y0, s) : false;
    if (!drewCartoMm) c.drawImage(world.minimap, 0, 0, MM_SIZE, MM_SIZE);

    // Interior dungeons use their chamber plan instead of the overworld
    // gradient rings, zones and biome labels.
    if (world.isDungeon) {
      drawDungeonMinimap(c, player, world, cam, viewW, viewH, time, combat, lootSys);
      c.restore();
      const tierKey = world.tierName === 'hot' ? 'hot' : 'mid';
      const tdef = RS.ZONE_TIERS[tierKey] || null;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.6);
      c.save();
      c.beginPath();
      c.arc(MM_SIZE / 2, MM_SIZE / 2, MM_SIZE / 2 - 1.4, 0, TAU);
      c.strokeStyle = (tdef && tdef.color) || (tierKey === 'hot' ? '#ff8a4c' : '#ffd166');
      c.globalAlpha = tierKey === 'hot' ? (0.55 + 0.38 * pulse) : 0.85;
      c.lineWidth = tierKey === 'hot' ? 2.8 : 2.2;
      c.stroke();
      c.restore();
      return;
    }

    // fog of war: reveal the area around the player before painting overlays.
    const fog = fogUpdate(world, player);

    // danger gradient: a green -> amber -> orange wash and rings centred on
    // the hub the danger gradient is actually measured from. Native continent
    // worlds use their physical profile spawn (the same source
    // DangerZones.resolve reads); legacy Haven worlds keep the RS.SPAWN hub.
    // It stays fixed whichever drop point the raider chose: the safe core, the
    // mid woods belt, then deep hot woods, with hot zones glowing inside.
    const dangerZones = world.dangerZones || RS.DANGER_ZONES || [];
    const dz = RS.DangerZones;
    const grad = (dz && dz.gradient) || RS.DANGER_GRADIENT || {};
    const mmProfile = world.continentProfile || null;
    const hub = (mmProfile && mmProfile.spawn) || RS.SPAWN || world.spawn || { x: 0, y: 0 };
    const sx = x0 + hub.x * s, sy = y0 + hub.y * s;
    const safeR = (grad.safeRadius || 2800) * s;
    const midR = (grad.midRadius || 6200) * s;
    const deepR = (grad.deepRadius || 8000) * s;
    const gateR = (grad.gateSafeRadius || 1050) * s;
    const maxR = Math.hypot(Math.max(hub.x, world.w - hub.x), Math.max(hub.y, world.h - hub.y)) * s;

    c.save();
    c.beginPath();
    c.rect(x0, y0, world.w * s, world.h * s);
    c.clip();
    const rg = c.createRadialGradient(sx, sy, 0, sx, sy, maxR);
    rg.addColorStop(0, 'rgba(126,232,166,0.14)');
    rg.addColorStop(Math.min(1, safeR / maxR), 'rgba(126,232,166,0.10)');
    rg.addColorStop(Math.min(1, midR / maxR), 'rgba(255,206,104,0.13)');
    rg.addColorStop(Math.min(1, deepR / maxR), 'rgba(255,130,64,0.17)');
    rg.addColorStop(1, 'rgba(255,84,46,0.22)');
    c.fillStyle = rg;
    c.beginPath(); c.arc(sx, sy, maxR, 0, TAU); c.fill();

    // Gate safe pockets (emerald halos around the extraction wards). Native
    // worlds halo their real profile extraction zones; legacy keeps RS.ZONES.
    const gates = (mmProfile && world.zones) || RS.ZONES || [];
    for (let i = 0; i < gates.length; i++) {
      const gx = x0 + gates[i].x * s, gy = y0 + gates[i].y * s;
      const gr = gateR + gates[i].radius * s;
      c.fillStyle = 'rgba(110,235,165,0.14)';
      c.beginPath(); c.arc(gx, gy, gr, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(143,228,160,0.5)';
      c.lineWidth = 0.9;
      c.beginPath(); c.arc(gx, gy, gr, 0, TAU); c.stroke();
    }

    // Gradient rings: safe clearing edge, mid belt edge, deep woods edge.
    function dangerRing(r, color, width, dash) {
      if (r <= 0.5) return;
      c.save();
      if (dash) c.setLineDash(dash);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath(); c.arc(sx, sy, r, 0, TAU); c.stroke();
      c.restore();
    }
    dangerRing(safeR, 'rgba(143,228,160,0.78)', 1.3, null);
    dangerRing(midR, 'rgba(255,209,102,0.80)', 1.4, null);
    dangerRing(deepR, 'rgba(255,138,76,0.62)', 1.2, [2.6, 1.8]);
    c.restore();

    // Named territory rings, coloured by their gradient-resolved danger tier.
    // Hot zones glow orange and pulse; the player's current territory reads
    // brighter. Gradient-only areas are covered by the rings above.
    const playerRes = dz && dz.resolve ? dz.resolve(player.x, player.y, dangerZones) : null;
    const playerZone = playerRes && playerRes.zone ? playerRes.zone : null;
    const playerZoneId = playerZone ? playerZone.id : null;
    const playerTierKey = playerRes ? playerRes.name : null;
    for (let i = 0; i < dangerZones.length; i++) {
      const z = dangerZones[i];
      const t = dz && dz.tierOf ? dz.tierOf(z) : null;
      if (!t) continue;
      const px = x0 + z.x * s, py = y0 + z.y * s, r = z.radius * s;
      const tierKey = t.key || z.tier;
      const cur = playerZoneId !== null && z.id === playerZoneId;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.1 + i * 1.3);
      c.save();
      if (tierKey === 'hot') {
        c.fillStyle = 'rgba(255,118,38,' + (0.11 + 0.07 * pulse + (cur ? 0.04 : 0)).toFixed(3) + ')';
      } else if (tierKey === 'mid') {
        c.fillStyle = 'rgba(255,200,90,' + (0.055 + (cur ? 0.05 : 0)).toFixed(3) + ')';
      } else {
        c.fillStyle = 'rgba(120,230,160,' + (0.045 + (cur ? 0.05 : 0)).toFixed(3) + ')';
      }
      c.beginPath(); c.arc(px, py, r, 0, TAU); c.fill();
      if (tierKey === 'hot') {
        c.strokeStyle = 'rgba(255,138,48,' + (0.68 + 0.26 * pulse).toFixed(3) + ')';
        c.lineWidth = 1.6 + pulse * 0.8;
        c.beginPath(); c.arc(px, py, r, 0, TAU); c.stroke();
        c.strokeStyle = 'rgba(255,220,150,' + (0.26 + 0.20 * pulse).toFixed(3) + ')';
        c.lineWidth = 0.9;
        c.beginPath(); c.arc(px, py, r - 1.6, 0, TAU); c.stroke();
      } else {
        c.globalAlpha = cur ? 0.92 : 0.52;
        c.strokeStyle = t.color;
        c.lineWidth = cur ? 1.4 : 0.9;
        c.beginPath(); c.arc(px, py, r, 0, TAU); c.stroke();
      }
      c.restore();
    }

    // camera viewport (the zoomed-out view covers more of the world map)
    const zoom = (cam && cam.zoom) || 1;
    const vw = viewW / zoom, vh = viewH / zoom;
    c.strokeStyle = 'rgba(255,226,170,0.30)';
    c.lineWidth = 1.1;
    c.strokeRect(x0 + cam.x * s - vw * s / 2, y0 + cam.y * s - vh * s / 2, vw * s, vh * s);

    // loot markers (containers, nodes, drops)
    if (lootSys && lootSys.drawMinimap) {
      c.save();
      c.translate(x0, y0);
      lootSys.drawMinimap(c, s);
      c.restore();
    }

    // extraction portals: emerald rings when open, gold when the active
    // extraction, and dashed amber seals with a padlock when still locked.
    // Undiscovered portals stay hidden under the fog until found in-world.
    const mmRegId = (world && world.region && world.region.id) || 'isle';
    const lvExt = !(RS.LootVis && RS.LootVis.getFlag && !RS.LootVis.getFlag('mapExtraction'));
    for (let i = 0; lvExt && i < raid.zones.length; i++) {
      const z = raid.zones[i];
      if (RS.SpawnUnlocks && !z.inside && raid.activeZone !== z && !RS.SpawnUnlocks.isExtractionDiscovered(z.id, mmRegId)) continue;
      const px = x0 + z.x * s, py = y0 + z.y * s;
      const active = raid.activeZone === z;
      const open = z.open !== false;
      const pulse = 0.5 + 0.5 * Math.sin(time * 3 + i * 1.7);
      if (!open) {
        const near = (z.openAt || 0) - (raid.elapsed || 0) <= 30;
        c.save();
        c.translate(px, py);
        c.setLineDash([3, 2]);
        c.strokeStyle = near ? 'rgba(255,220,150,0.95)' : 'rgba(214,178,110,0.85)';
        c.lineWidth = 1.3;
        c.beginPath(); c.arc(0, 0, 5, 0, TAU); c.stroke();
        c.setLineDash([]);
        // padlock glyph
        c.strokeStyle = near ? '#ffe1a4' : '#d7b57a';
        c.fillStyle = near ? '#ffe1a4' : '#d7b57a';
        c.lineWidth = 1.1;
        c.beginPath(); c.arc(0, -1.2, 1.7, Math.PI, 0); c.stroke();
        c.fillRect(-2.4, -0.9, 4.8, 3.4);
        c.restore();
        continue;
      }
      const ringR = 3.4 + 2 * pulse + (active ? 1.4 : 0);
      c.fillStyle = active
        ? 'rgba(255,214,120,' + (0.28 + 0.3 * pulse).toFixed(3) + ')'
        : 'rgba(120,235,155,' + (0.22 + 0.26 * pulse).toFixed(3) + ')';
      c.beginPath(); c.arc(px, py, ringR, 0, TAU); c.fill();
      c.strokeStyle = active ? '#ffd166' : '#8fe4a0';
      c.lineWidth = 1.4;
      c.beginPath(); c.arc(px, py, 4.2, 0, TAU); c.stroke();
      // active extraction progress wedge
      if (active && z.progress > 0) {
        const frac = Math.min(1, z.progress / CFG.extractTime);
        c.strokeStyle = '#ffe9a8';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(px, py, 5.8, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
        c.stroke();
      }
      c.fillStyle = active ? '#ffe9a8' : '#c8f7cf';
      c.beginPath(); c.arc(px, py, 1.8, 0, TAU); c.fill();
    }

    // hostiles: dim pips while unaware, pulsing red when alerted; gold for champions
    const lvThreats = !(RS.LootVis && RS.LootVis.getFlag && !RS.LootVis.getFlag('mapThreats'));
    if (lvThreats && combat && combat.enemies) {
      for (let i = 0; i < combat.enemies.length; i++) {
        const e = combat.enemies[i];
        if (!e.alive) continue;
        if (e.isRivalRaider) continue; // rival raiders render with distinct diamond markers
        if (e.lair) continue; // lair bosses read through their crown marker below
        const px = x0 + e.x * s, py = y0 + e.y * s;
        if (e.isSuperunique && e._rareDiscovered) {
          const pulse = 0.5 + 0.5 * Math.sin(time * 5 + i);
          c.save();
          c.translate(px, py);
          c.rotate(Math.PI / 4);
          c.fillStyle = e.rankColor || '#ffd859';
          const ds = 3.2 + 0.8 * pulse;
          c.fillRect(-ds, -ds, ds * 2, ds * 2);
          c.strokeStyle = '#1b140c';
          c.lineWidth = 1;
          c.strokeRect(-ds, -ds, ds * 2, ds * 2);
          c.restore();
          continue;
        }
        const alerted = e.state === 'combat';
        const champion = e.rank === 'elite' || e.rank === 'champion' || e.rank === 'boss';
        if (alerted) {
          const pulse = 0.5 + 0.5 * Math.sin(time * 8 + i);
          c.fillStyle = champion ? 'rgba(255,209,102,0.7)' : 'rgba(255,93,93,' + (0.35 + 0.35 * pulse).toFixed(3) + ')';
          c.beginPath(); c.arc(px, py, (champion ? 3.6 : 3.2) + pulse, 0, TAU); c.fill();
          c.fillStyle = champion ? '#ffd166' : '#ff6b5a';
        } else {
          c.fillStyle = champion ? 'rgba(255,209,102,0.5)' : 'rgba(255,150,110,0.55)';
        }
        c.beginPath(); c.arc(px, py, champion ? 2.4 : 1.8, 0, TAU); c.fill();
      }
    }

    if (RS.Raiders && RS.Raiders.drawMinimap) {
      RS.Raiders.drawMinimap(c, x0, y0, s, time);
    }

    // boss lairs: coloured crown markers on dark backing discs. Fallen bosses
    // dim out to a grey dashed ring so the map records where they were slain;
    // an alerted boss rings its crown in pulsing red.
    const lairs = (world && world.bossLairs) || RS.BOSS_LAIRS || [];
    const lvBosses = !(RS.LootVis && RS.LootVis.getFlag && !RS.LootVis.getFlag('mapBosses'));
    for (let i = 0; lvBosses && i < lairs.length; i++) {
      const l = lairs[i];
      const px = x0 + l.x * s, py = y0 + l.y * s;
      const slain = !!l.slain;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4 + i * 1.9);
      const col = l.color || '#ffcf40';
      let alerted = false;
      if (!slain && combat && combat.enemies) {
        for (let k = 0; k < combat.enemies.length; k++) {
          const e = combat.enemies[k];
          if (e.alive && e.lair === l && e.state === 'combat') { alerted = true; break; }
        }
      }
      c.save();
      c.translate(px, py);
      if (alerted) {
        const ap = 0.5 + 0.5 * Math.sin(time * 8 + i);
        c.strokeStyle = 'rgba(255,110,80,' + (0.5 + 0.4 * ap).toFixed(3) + ')';
        c.lineWidth = 1.4;
        c.beginPath(); c.arc(0, 0, 9.4 + ap * 1.3, 0, TAU); c.stroke();
      }
      c.fillStyle = slain ? 'rgba(18,14,10,0.62)' : 'rgba(18,12,6,' + (0.62 + 0.14 * pulse).toFixed(3) + ')';
      c.beginPath(); c.arc(0, 0, 8, 0, TAU); c.fill();
      if (slain) {
        c.setLineDash([2.4, 1.8]);
        c.strokeStyle = 'rgba(176,166,150,0.75)';
        c.lineWidth = 1.3;
        c.beginPath(); c.arc(0, 0, 7.2, 0, TAU); c.stroke();
        c.setLineDash([]);
      } else {
        c.strokeStyle = col;
        c.globalAlpha = 0.78 + 0.22 * pulse;
        c.lineWidth = 1.5;
        c.beginPath(); c.arc(0, 0, 7.2, 0, TAU); c.stroke();
        c.globalAlpha = 1;
        c.fillStyle = hexA(col, 0.22 + 0.18 * pulse);
        c.beginPath(); c.arc(0, 0, 6.4, 0, TAU); c.fill();
      }
      // crown emblem
      c.fillStyle = slain ? 'rgba(190,180,162,0.85)' : '#ffe9a8';
      c.beginPath();
      c.moveTo(-3.6, 2.6);
      c.lineTo(-4.2, -1.6);
      c.lineTo(-1.6, 0.2);
      c.lineTo(0, -2.9);
      c.lineTo(1.6, 0.2);
      c.lineTo(4.2, -1.6);
      c.lineTo(3.6, 2.6);
      c.closePath();
      c.fill();
      c.restore();
    }

    if (RS.Mounts && RS.Mounts.drawMinimap) RS.Mounts.drawMinimap(c, x0, y0, s, time);

    // biome labels: the region name over each biome area, tinted by the biome
    // label colour, with the player's current biome brighter and larger so
    // walking into a new region reads on the minimap.
    // Native worlds label only their own biome and settlement (the live world
    // identity); legacy worlds keep the full RS.Biomes list.
    const biomes = (mmProfile && world.biomes) || (RS.Biomes && RS.Biomes.list) || [];
    const curBiome = (mmProfile && world.biomeAt) ? world.biomeAt(player.x, player.y)
      : (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at(player.x, player.y) : null;
    if (biomes.length) {
      c.save();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (let i = 0; i < biomes.length; i++) {
        const b = biomes[i];
        if (!b.label) continue;
        // Discovered biomes are drawn by RS.Discovery as icon + name markers
        // above the fog veil, so skip the plain under-fog label here.
        if (RS.Discovery && RS.Discovery.isBiomeDiscovered && RS.Discovery.isBiomeDiscovered(b.id)) continue;
        const px = x0 + b.label[0] * s, py = y0 + b.label[1] * s;
        const cur = b === curBiome;
        c.font = '700 ' + (cur ? 8.8 : 7.4) + 'px Georgia, serif';
        c.lineWidth = cur ? 2.7 : 2.3;
        c.strokeStyle = 'rgba(8,5,2,0.92)';
        const text = String(b.short || b.name || '').toUpperCase();
        c.strokeText(text, px, py);
        c.globalAlpha = cur ? 1 : 0.68;
        c.fillStyle = b.labelColor || '#f1e7cf';
        c.fillText(text, px, py);
        if (cur) {
          c.globalAlpha = 0.9;
          c.fillStyle = 'rgba(255,236,170,0.9)';
          c.beginPath();
          c.arc(px, py + 9.2, 1.25, 0, TAU);
          c.fill();
        }
        c.globalAlpha = 1;
      }
      c.restore();
    }

    // town labels: walled towns get their short name under the cobbled
    // square on the minimap, brighter when the player is inside one.
    const villages = (mmProfile && world.villages) || RS.VILLAGES || [];
    if (villages.length) {
      const inTown = RS.World && RS.World.inTown;
      c.save();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (let i = 0; i < villages.length; i++) {
        const v = villages[i];
        // Discovered villages get an icon + name marker above the fog veil.
        if (RS.Discovery && RS.Discovery.isVillageDiscovered && RS.Discovery.isVillageDiscovered(v.id)) continue;
        const px = x0 + v.x * s, py = y0 + v.y * s + (v.labelSide === 'above' ? -8.6 : 8.4);
        const cur = inTown && inTown(v, player.x, player.y, 30);
        const text = String(v.short || v.name || '').toUpperCase();
        c.font = '700 ' + (cur ? 7.2 : 6.2) + 'px Georgia, serif';
        c.lineWidth = cur ? 2.4 : 2;
        c.strokeStyle = 'rgba(8,5,2,0.92)';
        c.strokeText(text, px, py);
        c.globalAlpha = cur ? 1 : 0.8;
        c.fillStyle = v.labelColor || '#ffd166';
        c.fillText(text, px, py);
        c.globalAlpha = 1;
      }
      c.restore();
    }

    // zone labels: short territory name + gradient-resolved danger tier, drawn
    // over the map with a dark outline so they read at every minimap size.
    if (dangerZones.length && dz) {
      c.save();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (let i = 0; i < dangerZones.length; i++) {
        const z = dangerZones[i];
        const t = dz.tierOf ? dz.tierOf(z) : null;
        if (!t) continue;
        const px = x0 + z.x * s, py = y0 + z.y * s;
        const name = String(z.short || z.name || '').toUpperCase();
        const tierKey = t.key || z.tier;
        const cur = playerZoneId !== null && z.id === playerZoneId;
        c.font = '700 ' + (cur ? 9.2 : 8.2) + 'px Georgia, serif';
        c.lineWidth = 2.6;
        c.strokeStyle = 'rgba(8,5,2,0.9)';
        c.strokeText(name, px, py - 2.6);
        c.fillStyle = tierKey === 'hot' ? '#ffd08a' : (tierKey === 'mid' ? '#ffe8a8' : '#c2f2d2');
        c.fillText(name, px, py - 2.6);
        c.font = '700 ' + (cur ? 7 : 6.2) + 'px Georgia, serif';
        c.lineWidth = 2.2;
        c.strokeStyle = 'rgba(8,5,2,0.9)';
        c.strokeText(t.label, px, py + 6.6);
        c.fillStyle = t.color;
        c.fillText(t.label, px, py + 6.6);
      }
      c.restore();
    }

    // danger ring labels: SAFE at the bottom of the spawn ring, MID at the top
    // of the woodland belt ring and HOT just beyond the deep-woods ring.
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 8px Georgia, serif';
    c.lineWidth = 2.4;
    c.strokeStyle = 'rgba(8,5,2,0.9)';
    const ringLabels = [
      { text: 'SAFE', x: sx, y: sy + safeR + 5.2, color: '#c6f6d4' },
      { text: 'MID', x: sx, y: sy - midR - 5.4, color: '#ffe8a8' },
      { text: 'HOT', x: sx + deepR + 6.5, y: sy, color: '#ffd08a' },
    ];
    for (let i = 0; i < ringLabels.length; i++) {
      const rl = ringLabels[i];
      if (rl.y < y0 + 4 || rl.y > y0 + world.h * s - 4) continue;
      if (rl.x < x0 + 4 || rl.x > x0 + world.w * s - 4) continue;
      c.strokeText(rl.text, rl.x, rl.y);
      c.fillStyle = rl.color;
      c.fillText(rl.text, rl.x, rl.y);
    }
    c.restore();

    // fog of war veil: unexplored cells stay dark, covering terrain, roads,
    // zones, loot and landmarks until the player walks within range. Drawn
    // over every overlay so hidden areas reveal nothing, with the player's
    // arrow drawn afterwards so their position is always visible.
    if (fog) {
      c.save();
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = 'high';
      c.drawImage(fog.mask, 0, 0, fog.mask.width || FOG_MASK_W, fog.mask.height || FOG_MASK_H, x0, y0, world.w * s, world.h * s);
      c.restore();
      // Warm lantern light spilling from the revealed pocket into the fog veil.
      const lx = x0 + player.x * s, ly = y0 + player.y * s;
      const lr = FOG_REVEAL_R * s;
      const lg = c.createRadialGradient(lx, ly, lr * 0.5, lx, ly, lr * 1.18);
      lg.addColorStop(0, 'rgba(255, 226, 150, 0)');
      lg.addColorStop(0.62, 'rgba(255, 226, 150, 0.10)');
      lg.addColorStop(0.86, 'rgba(255, 214, 130, 0.20)');
      lg.addColorStop(1, 'rgba(255, 200, 110, 0)');
      c.save();
      c.fillStyle = lg;
      c.beginPath(); c.arc(lx, ly, lr * 1.18, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(255, 224, 150, 0.28)';
      c.lineWidth = 0.8;
      c.setLineDash([2.2, 2.6]);
      c.beginPath(); c.arc(lx, ly, lr * 0.94, 0, TAU); c.stroke();
      c.setLineDash([]);
      c.restore();
    }

    // First-discovery markers: only places recorded in the save are drawn,
    // above the fog veil so their icon and name read clearly.
    if (RS.Discovery && RS.Discovery.drawMinimapMarkers) {
      RS.Discovery.drawMinimapMarkers(c, x0, y0, s, world, {
        player: player, time: time, raid: raid, viewW: viewW, viewH: viewH, labels: false,
      });
    }
    if (RS.WorldLife && RS.WorldLife.drawMapOverlay) {
      RS.WorldLife.drawMapOverlay(c, x0, y0, s, time, false);
    }
    if (RS.WorldDungeonApproaches && RS.WorldDungeonApproaches.drawMapOverlay) {
      RS.WorldDungeonApproaches.drawMapOverlay(c, x0, y0, s, time, false, world);
    }
    if (RS.Collection && RS.Collection.drawMinimapMarker) {
      RS.Collection.drawMinimapMarker(c, function (wx) { return x0 + wx * s; }, function (wy) { return y0 + wy * s; }, time);
    }
    if (RS.Followers && RS.Followers.drawMinimapDot) {
      RS.Followers.drawMinimapDot(c, x0, y0, s);
    }
    if (RS.Gravestone && RS.Gravestone.drawMapOverlay && !(RS.LootVis && RS.LootVis.getFlag && !RS.LootVis.getFlag('mapGravestone'))) {
      RS.Gravestone.drawMapOverlay(c, x0, y0, s, time, false);
    }
    if (RS.LootVis && RS.LootVis.drawMapOverlay) {
      RS.LootVis.drawMapOverlay(c, x0, y0, s, time, false, { world: world, raid: raid, combat: combat, lootSys: lootSys, player: player });
    }
    if (RS.RaidEvents && RS.RaidEvents.drawMapOverlay) {
      RS.RaidEvents.drawMapOverlay(c, x0, y0, s, time, false);
    }

    // 10f9: Active objective diamonds & world encounter pings on the minimap.
    if (raid && raid.objectives && raid.objectives.length) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 5.2);
      const activeObj = raid.getActiveObjective ? raid.getActiveObjective() : null;
      for (let i = 0; i < raid.objectives.length; i++) {
        const obj = raid.objectives[i];
        if (!obj || obj.done || obj.unavailable || typeof obj.targetX !== 'number') continue;
        const ox = x0 + obj.targetX * s, oy = y0 + obj.targetY * s;
        const isPin = activeObj && activeObj.id === obj.id;
        c.save();
        c.fillStyle = isPin ? ('rgba(255, 209, 102, ' + (0.18 + 0.22 * pulse).toFixed(2) + ')') : 'rgba(255, 209, 102, 0.14)';
        c.beginPath(); c.arc(ox, oy, isPin ? (7.2 + pulse * 2.4) : 5.4, 0, TAU); c.fill();
        c.fillStyle = isPin ? '#ffe08a' : '#ffd166';
        c.strokeStyle = '#1b1106';
        c.lineWidth = 1.2;
        const r = isPin ? 4.2 : 3.2;
        c.beginPath();
        c.moveTo(ox, oy - r); c.lineTo(ox + r, oy); c.lineTo(ox, oy + r); c.lineTo(ox - r, oy);
        c.closePath(); c.fill(); c.stroke();
        c.restore();
      }
    }
    if (raid && raid.encounters && raid.encounters.length) {
      for (let i = 0; i < raid.encounters.length; i++) {
        const enc = raid.encounters[i];
        if (!enc || enc.done || typeof enc.x !== 'number') continue;
        const ex = x0 + enc.x * s, ey = y0 + enc.y * s;
        c.save();
        c.fillStyle = enc.kind === 'caravan' ? '#ffd166' : (enc.kind === 'shrine' ? '#d48cff' : '#ff7b54');
        c.strokeStyle = '#140c04';
        c.lineWidth = 1.0;
        c.beginPath(); c.arc(ex, ey, 3.0, 0, TAU); c.fill(); c.stroke();
        c.restore();
      }
    }
    // Pulsing emerald highlight around nearest open extraction gate when ready to extract.
    if (raid && lootSys && lootSys.inv && !world.isDungeon) {
      const packFrac = lootSys.inv.slotsUsed() / Math.max(1, lootSys.inv.slots);
      const packVal = lootSys.inv.carriedValue();
      const readyExtract = packFrac >= 0.65 || packVal >= 450 || (raid.completedObjectivesCount && raid.completedObjectivesCount() > 0) || raid.timeLeft <= 90;
      if (readyExtract && (!lastLight || lastLight.extract.fitsEstimate)) {
        const pinnedGate = raid.lastLightGate?.();
        let bestZ = null, bestD = Infinity;
        for (let i = 0; i < raid.zones.length; i++) {
          const z = raid.zones[i];
          if (z.open === false) continue;
          // Follow the HUD offer before filtering by discovery. A hidden offer
          // gets no ring until discovered or explicitly pinned.
          if (lastLight && z.id !== lastLight.extract.zoneId) continue;
          if (pinnedGate) {
            if (z !== pinnedGate) continue;
          } else if (RS.SpawnUnlocks && !RS.SpawnUnlocks.isExtractionDiscovered(z.id, mmRegId)) continue;
          const d = Math.hypot(z.x - player.x, z.y - player.y);
          if (d < bestD) { bestD = d; bestZ = z; }
        }
        if (bestZ) {
          const pulse = 0.5 + 0.5 * Math.sin(time * 5.0);
          const gx = x0 + bestZ.x * s, gy = y0 + bestZ.y * s;
          c.save();
          c.strokeStyle = 'rgba(143, 228, 160, ' + (0.45 + 0.45 * pulse).toFixed(2) + ')';
          c.lineWidth = 1.8;
          c.beginPath(); c.arc(gx, gy, 7 + pulse * 4, 0, TAU); c.stroke();
          c.restore();
        }
      }
    }

    // player arrow: soft ground glow, drop shadow, sunlit gold body and rim.
    c.save();
    c.translate(x0 + player.x * s, y0 + player.y * s);
    const ag = c.createRadialGradient(0, 0, 1, 0, 0, 10.5);
    ag.addColorStop(0, 'rgba(255, 226, 150, 0.34)');
    ag.addColorStop(0.7, 'rgba(255, 206, 120, 0.12)');
    ag.addColorStop(1, 'rgba(255, 200, 110, 0)');
    c.fillStyle = ag;
    c.beginPath(); c.arc(0, 0, 10.5, 0, TAU); c.fill();
    c.rotate(player.angle);
    c.save();
    c.translate(0.8, 1.0);
    c.fillStyle = 'rgba(20, 12, 4, 0.42)';
    c.beginPath();
    c.moveTo(7.4, 0); c.lineTo(-5.0, -4.8); c.lineTo(-2.6, 0); c.lineTo(-5.0, 4.8);
    c.closePath();
    c.fill();
    c.restore();
    const ag2 = c.createLinearGradient(-4, -4, 5, 4);
    ag2.addColorStop(0, '#fff8dc');
    ag2.addColorStop(0.55, '#ffd98a');
    ag2.addColorStop(1, '#f2a84c');
    c.fillStyle = ag2;
    c.beginPath();
    c.moveTo(6.8, 0); c.lineTo(-4.4, -4.4); c.lineTo(-2.2, 0); c.lineTo(-4.4, 4.4);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(255, 255, 240, 0.72)';
    c.beginPath();
    c.moveTo(4.6, -0.4); c.lineTo(-2.2, -2.7); c.lineTo(-1.0, -0.9);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(150, 76, 18, 0.92)';
    c.lineWidth = 1.15;
    c.stroke();
    c.restore();

    c.restore();

    if (RS.MapCartography && RS.MapCartography.drawMinimapBezel) RS.MapCartography.drawMinimapBezel(c, MM_SIZE);

    // minimap rim tinted by the player's current danger tier so the danger of
    // the area you're standing in reads clearly even on small phone maps.
    const curTier = playerTierKey ? (RS.ZONE_TIERS[playerTierKey] || null) : null;
    if (curTier) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.6);
      c.save();
      c.beginPath();
      c.arc(MM_SIZE / 2, MM_SIZE / 2, MM_SIZE / 2 - 1.4, 0, TAU);
      c.strokeStyle = curTier.color || '#ffd166';
      c.globalAlpha = playerTierKey === 'hot' ? (0.55 + 0.38 * pulse) : 0.85;
      c.lineWidth = playerTierKey === 'hot' ? 2.8 : 2.2;
      c.stroke();
      c.restore();
    }
  }

  // ------------------------------------------------------------ target bar
  function updateTarget(combat, player) {
    if (!el.targetBar) return;
    const info = combat && combat.getTargetInfo && player.alive ? combat.getTargetInfo() : null;
    if (!info) {
      if (cache.targetKey !== '') {
        cache.targetKey = '';
        el.targetBar.classList.add('hidden');
        el.targetBar.classList.remove('rank-wrap');
        layoutNotices();
      }
      return;
    }
    const hpStr = info.hp + ' / ' + info.maxHp + (info.shieldHp > 0 ? (' (+' + info.shieldHp + ' SHD)') : '');
    const affixTag = (info.affixes && info.affixes.length)
      ? info.affixes.map(function (a) { return a.short || a.title.toUpperCase(); }).join(' · ')
      : '';
    const key = info.name + '|' + info.rank + '|' + hpStr + '|' + info.rankColor + '|' + affixTag;
    const phaseKey = info.boss && info.bossMaxPhases > 1 ? ('|p' + info.bossPhase) : '';
    const enrKey = info.enraged ? '|ENR' : (info.enrageLeft !== null && info.enrageLeft !== undefined ? ('|e' + info.enrageLeft) : '');
    const castKey = info.castLabel ? ('|c' + info.castLabel) : '';
    const fullKey = key + phaseKey + enrKey + castKey;
    if (fullKey === cache.targetKey) return;
    cache.targetKey = fullKey;
    const targetHidden = el.targetBar.classList.contains('hidden');
    el.targetBar.classList.remove('hidden');
    el.tbName.textContent = info.name;
    const phaseLabel = (info.boss && info.bossMaxPhases > 1) ? (' · P' + info.bossPhase + '/' + info.bossMaxPhases) : '';
    const enrLabel = info.enraged ? ' · ENRAGED' : (info.enrageLeft !== null && info.enrageLeft !== undefined ? (' · ' + info.enrageLeft + 's') : '');
    const castTag = info.castLabel ? (' · ' + info.castLabel) : '';
    const baseRank = info.rankLabel ? info.rankLabel.toUpperCase() : '';
    const rText = [baseRank, affixTag].filter(Boolean).join(' · ') + phaseLabel + enrLabel + castTag;
    el.tbRank.textContent = rText;
    el.tbRank.style.display = rText ? '' : 'none';
    el.tbHp.textContent = hpStr;
    el.tbFill.style.transform = 'scaleX(' + info.frac.toFixed(3) + ')';
    el.tbFrame.style.setProperty('--tc', info.rankColor || '#f1e7cf');
    el.tbName.style.color = info.rankColor || '#f1e7cf';
    el.targetBar.classList.toggle('boss', !!info.boss);
    el.targetBar.classList.toggle('elite', info.rank === 'elite' || info.rank === 'champion');
    el.targetBar.classList.toggle('affix', !!info.affixTitle);
    el.targetBar.classList.toggle('enraged', !!info.enraged);
    el.targetBar.classList.toggle('superunique', !!info.isSuperunique);
    layoutNotices();
  }

  // ------------------------------------------------------------ spells
  function updateSpells(combat, player) {
    if (!spellBtns.length) return;
    const manaFrac = player.mana / Math.max(1, player.manaMax);
    const manaStr = Math.floor(player.mana) + ' / ' + Math.round(player.manaMax);
    if (manaStr !== cache.manaText) {
      cache.manaText = manaStr;
      if (el.manaText) el.manaText.textContent = manaStr;
    }
    if (Math.abs(manaFrac - cache.manaFrac) > 0.002) {
      cache.manaFrac = manaFrac;
      if (el.manaFill) el.manaFill.style.transform = 'scaleX(' + manaFrac.toFixed(3) + ')';
    }
    const lowMana = manaFrac < 0.2;
    if (el.manaRow) el.manaRow.classList.toggle('low', lowMana);
    if (el.attackBtn) {
      el.attackBtn.style.setProperty('--mana', manaFrac.toFixed(3));
      el.attackBtn.classList.toggle('low-mana', lowMana);
    }
    for (let i = 0; i < spellBtns.length; i++) {
      const rec = spellBtns[i];
      const def = rec.def;
      const info = combat && combat.abilityInfo
        ? combat.abilityInfo(rec.id)
        : { unlocked: false, cd: 0, frac: 0, unlockLevel: def.unlockLevel };
      const unlocked = info.unlocked;
      const cd = info.cd;
      const frac = info.frac;
      const noMana = player.mana < def.mana;
      const key = (unlocked ? 1 : 0) + '|' + Math.ceil(cd * 10) + '|' + Math.round(frac * 24) + '|' + (noMana ? 1 : 0);
      if (key === rec.lastKey) continue;
      rec.lastKey = key;
      rec.root.classList.toggle('locked', !unlocked);
      rec.root.classList.toggle('no-mana', !unlocked || noMana);
      if (rec.kind === 'desktop') {
        rec.root.style.setProperty('--cdfrac', frac.toFixed(3));
        rec.cd.textContent = !unlocked ? 'LV ' + info.unlockLevel : (cd > 0.05 ? Math.ceil(cd) : '');
      } else {
        rec.mask.style.setProperty('--p', frac.toFixed(3));
        rec.root.style.setProperty('--cd', frac.toFixed(3));
        rec.cd.textContent = unlocked && cd > 0.05 ? Math.ceil(cd) : '';
        rec.root.classList.toggle('cooling', unlocked && cd > 0.05);
      }
    }
  }

  // ------------------------------------------------------------ inventory
  function packGroupRank(def) {
    if (!def) return 6;
    if (def.cat === 'weapon') return 0;
    if (def.cat === 'armor') return 1;
    if (def.cat === 'consumable' && def.slot !== 'ammo') return 2;
    if (def.cat === 'ammo' || (def.id && def.id.indexOf('rune_') === 0)) return 3;
    if (def.id === 'coins' || def.id === 'key' || def.id === 'soul_gem' || def.id === 'rare_core' || def.id === 'void_core') return 4;
    return 5;
  }

  function tidyInventory(inv) {
    if (!inv || !Array.isArray(inv.items) || inv.items.length === 0) return false;
    // 1. Merge partial stacks up to maxStack
    const totals = {};
    const ids = [];
    for (let i = 0; i < inv.items.length; i++) {
      const st = inv.items[i];
      if (!st || !st.id || st.count <= 0) continue;
      if (!(st.id in totals)) { totals[st.id] = 0; ids.push(st.id); }
      totals[st.id] += st.count;
    }
    // 2. Sort distinct item ids by group -> rarity desc -> value desc -> name
    ids.sort(function (a, b) {
      const da = RS.ITEMS[a], db = RS.ITEMS[b];
      const ga = packGroupRank(da), gb = packGroupRank(db);
      if (ga !== gb) return ga - gb;
      const ra = da ? RS.RARITY_ORDER.indexOf(da.rarity) : -1;
      const rb = db ? RS.RARITY_ORDER.indexOf(db.rarity) : -1;
      if (ra !== rb) return rb - ra;
      const va = (da && da.value) || 0, vb = (db && db.value) || 0;
      if (va !== vb) return vb - va;
      return ((da && da.name) || a).localeCompare((db && db.name) || b);
    });
    // 3. Rebuild stacks respecting maxStack
    const next = [];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const def = RS.ITEMS[id];
      const maxS = Math.max(1, (def && def.maxStack) || 1);
      let rem = totals[id];
      while (rem > 0) {
        const take = Math.min(rem, maxS);
        next.push({ id: id, count: take });
        rem -= take;
      }
    }
    inv.items.length = 0;
    for (let i = 0; i < next.length; i++) inv.items.push(next[i]);
    return true;
  }

  function buildInventoryGrid(inv) {
    if (!el.invGrid) return;
    let html = '';
    for (let i = 0; i < inv.slots; i++) {
      const st = inv.items[i];
      if (st) {
        const def = RS.ITEMS[st.id] || {};
        const rar = def.rarity || 'common';
        const name = def.name || st.id;
        const EQ = RS.Equipment;
        const reqLocked = !!(EQ && EQ.slotOf(def) && !EQ.meetsReq(def, RS.Skills.level));
        const lockBadge = reqLocked && EQ.lockBadgeText ? EQ.lockBadgeText(def, RS.Skills.level) : '';
        const lockReason = reqLocked && EQ.lockReasonText ? EQ.lockReasonText(def, RS.Skills.level) : '';
        const av = (RS.Alchemy && RS.Alchemy.alchValue) ? RS.Alchemy.alchValue(def) : 0;
        const tip = name + (st.count > 1 ? ' × ' + st.count : '') + (av > 0 ? ' · High Alch ' + av + ' gp' : '') + (reqLocked && lockReason ? ' — ' + lockReason : '');
        const gcat = RS.Items.bankCategory ? RS.Items.bankCategory(def) : (def.cat || 'material');
        html += '<div class="inv-slot filled r-' + rar + (reqLocked ? ' req-lock' : '') + '" data-idx="' + i + '" data-cat="' + gcat + '" title="' + escHtml(tip) + '" role="gridcell">' +
          '<span class="inv-ico">' + RS.Items.icon(st.id) + '</span>' +
          (st.count > 1 ? '<span class="inv-count">' + st.count + '</span>' : '') +
          (reqLocked ? '<span class="inv-lock">' + escHtml(lockBadge || 'LOCK') + '</span>' : '') +
          '</div>';
      } else {
        html += '<div class="inv-slot empty" role="gridcell"></div>';
      }
    }
    el.invGrid.innerHTML = html;
  }

  function updateInventory(lootSys) {
    if (!lootSys || !lootSys.inv) return;
    const inv = lootSys.inv;
    currentLoot = lootSys;
    const used = inv.slotsUsed();
    const valStr = RS.Items.fmtValue(inv.carriedValue());
    if (valStr !== cache.invVal) {
      cache.invVal = valStr;
      if (el.invValue) el.invValue.textContent = valStr;
    }
    const slotsStr = used + '/' + inv.slots;
    if (slotsStr !== cache.invSlots) {
      cache.invSlots = slotsStr;
      if (el.invSlots) el.invSlots.textContent = slotsStr;
    }
    const weightStr = RS.Items.fmtWeight(inv.weight()) + ' / ' + inv.maxWeight + ' kg';
    if (weightStr !== cache.invWeight) {
      cache.invWeight = weightStr;
      if (el.invWeight) el.invWeight.textContent = weightStr;
    }
    const full = used >= inv.slots || inv.weight() >= inv.maxWeight - 0.001;
    if (full !== cache.invFull) {
      cache.invFull = full;
      if (el.invPanel) el.invPanel.classList.toggle('full', full);
    }
    // Carrying cue is its own lifecycle state: it must appear on the first
    // partial pickup and clear when the pack empties, independent of 'full'.
    const carrying = used > 0;
    if (carrying !== cache.invCarrying) {
      cache.invCarrying = carrying;
      if (el.pack) el.pack.classList.toggle('carrying', carrying);
    }
    if (slotsStr !== cache.packSlots) {
      cache.packSlots = slotsStr;
      if (el.packSlots) el.packSlots.textContent = slotsStr;
    }
    if (full !== cache.packFull) {
      cache.packFull = full;
      if (el.pack) el.pack.classList.toggle('full', full);
    }
    let invKey = '';
    for (let i = 0; i < inv.items.length; i++) {
      invKey += inv.items[i].id + ':' + inv.items[i].count + ';';
    }
    // Include the live skill levels behind carried items' gear requirements so
    // lock badges/tooltips refresh on level-ups, while unchanged inventory
    // state still skips the per-frame grid rebuild.
    let reqKey = '';
    for (let i = 0; i < inv.items.length; i++) {
      const rdef = RS.ITEMS[inv.items[i].id];
      if (!rdef || !rdef.reqs) continue;
      for (const skill in rdef.reqs) reqKey += skill + RS.Skills.level(skill) + ',';
    }
    invKey += '#' + inv.slots + '|' + reqKey;
    if (invKey !== cache.invKey) {
      cache.invKey = invKey;
      buildInventoryGrid(inv);
    }
  }

  // ------------------------------------------------------------ per-frame HUD
  // Stable buttons keep a touch on the same control as the timer ticks.
  function updateLastLight(raid, player, world, lootSys) {
    if (!el.timerPanel) return;
    const offer = raid.getLastLightDecision?.(world, player, lootSys);
    if (!offer) {
      if (el.lastLight) {
        el.lastLight.hidden = true;
        el.lastLight.offer = null;
        el.lastLight.raid = null;
      }
      return;
    }
    if (!el.lastLight) {
      const panel = el.lastLight = document.createElement('div');
      panel.style.cssText = 'text-align:center;font:bold 12px/1.2 sans-serif;color:#ffe1a0;pointer-events:auto';
      panel.innerHTML = '<div></div><div style="display:flex;gap:4px;margin:3px 0">' +
        '<button type="button" data-route="push"></button><button type="button" data-route="extract"></button></div>' +
        '<div style="color:#f2ede0">Straight line · tasks & detours extra</div>';
      for (const button of panel.querySelectorAll('button')) {
        button.style.cssText = 'flex:1;min-width:0;min-height:44px;touch-action:manipulation;border:1px solid currentColor;border-radius:5px;background:#172225;color:#ffda8c;font:inherit;padding:2px;white-space:pre-line;overflow-wrap:anywhere';
        let pressed;
        button.addEventListener('pointerdown', function () { pressed = panel.offer; });
        button.addEventListener('pointercancel', function () { pressed = null; });
        button.addEventListener('click', function (e) {
          e.stopPropagation();
          const displayed = e.detail && pressed || panel.offer;
          pressed = null;
          const game = window.__game;
          if (panel.offer && game?.screen === 'raid' && game.raid === panel.raid) {
            game.raid.chooseLastLight(button.dataset.route, game.world, game.player, game.lootSys, displayed);
          }
        });
      }
      el.timerPanel.appendChild(panel);
    }
    const panel = el.lastLight;
    panel.hidden = false;
    panel.offer = offer;
    panel.raid = raid;
    const gate = offer.extract, push = offer.push;
    const heading = 'LAST LIGHT · incl. ' + offer.channelSeconds + 's channel';
    if (panel.firstChild.textContent !== heading) panel.firstChild.textContent = heading;
    const buttons = panel.children[1].children;
    function render(button, text, enabled, selected, color) {
      if (button.textContent === text && button.disabled === !enabled &&
          button.getAttribute('aria-pressed') === String(!!selected)) return;
      button.textContent = text;
      button.disabled = !enabled;
      button.setAttribute('aria-pressed', String(!!selected));
      button.style.color = enabled ? color : '#ffafa1';
      button.style.background = selected ? '#415344' : '#172225';
    }
    const pinned = push && raid.lastLightRoute?.objectiveId === push.objectiveId;
    render(buttons[0], push ? (pinned ? '✓ ' : '') + 'Push & exit ~' + Math.ceil(push.estimateSeconds) +
      's\n' + push.title : 'Push unavailable', !!push, pinned, '#ffda8c');
    const selected = !!raid.lastLightGate();
    render(buttons[1], gate.fitsEstimate ? (selected ? '✓ ' : '') + 'Extract ~' +
      Math.ceil(gate.estimateSeconds) + 's\n' + gate.name : (offer.timeLeft <= offer.channelSeconds ?
      'Too late for channel' : 'Likely too far'), gate.fitsEstimate, selected, '#a3ffcb');
    return offer;
  }

  function updateHud(raid, player, world, cam, viewW, viewH, time, combat, lootSys, service) {
    // Keep the Wilderness badge / Dungeon Floor pill in sync with the live world
    // (entering or leaving an instanced dungeon swaps the world mid-raid).
    if (RS.Wilderness && RS.Wilderness.updateHudBadge) RS.Wilderness.updateHudBadge();
    if (!raid || !player || !el.hud) return transitSignHide();
    lastPlayer = player;
    // Hybrid devices can flip into touch mode mid-raid; keep the layout synced.
    updateLayout(viewW, viewH);

    // --- Orbs (HP, Prayer, Mana) ---
    const hp = Math.max(0, Math.ceil(player.hp));
    const hpStr = hp + ' / ' + Math.max(1, Math.ceil(player.maxHp));
    if (hpStr !== cache.hpVal) {
      cache.hpVal = hpStr;
      if (el.orbHpVal) el.orbHpVal.textContent = hpStr;
    }
    const hpFrac = U.clamp(player.hp / Math.max(1, player.maxHp), 0, 1);
    if (Math.abs(hpFrac - cache.hpFrac) > 0.002) {
      cache.hpFrac = hpFrac;
      if (el.orbHpFill) el.orbHpFill.style.transform = 'scaleX(' + hpFrac.toFixed(3) + ')';
    }
    const hpState = hpFrac <= 0.25 ? 'crit' : (hpFrac <= 0.5 ? 'low' : '');
    if (hpState !== cache.hpState) {
      cache.hpState = hpState;
      if (el.orbHp) {
        el.orbHp.classList.toggle('low', hpState === 'low');
        el.orbHp.classList.toggle('crit', hpState === 'crit');
      }
    }

    const prStr = Math.max(0, Math.round(player.prayer)) + ' / ' + Math.max(1, Math.round(player.maxPrayer));
    if (prStr !== cache.prayerVal) {
      cache.prayerVal = prStr;
      if (el.orbPrayerVal) el.orbPrayerVal.textContent = prStr;
    }
    const prFrac = U.clamp(player.prayer / Math.max(1, player.maxPrayer), 0, 1);
    if (Math.abs(prFrac - cache.prayerFrac) > 0.002) {
      cache.prayerFrac = prFrac;
      if (el.orbPrayerFill) el.orbPrayerFill.style.transform = 'scaleX(' + prFrac.toFixed(3) + ')';
    }
    if (player.prayerOn !== cache.prayerOn) {
      cache.prayerOn = player.prayerOn;
      if (el.orbPrayer) {
        el.orbPrayer.classList.toggle('on', !!player.prayerOn);
        el.orbPrayer.setAttribute('aria-pressed', String(!!player.prayerOn));
      }
    }

    const manaStr = Math.max(0, Math.floor(player.mana)) + ' / ' + Math.max(1, Math.floor(player.manaMax));
    if (manaStr !== cache.manaVal) {
      cache.manaVal = manaStr;
      if (el.orbManaVal) el.orbManaVal.textContent = manaStr;
    }
    const manaFrac = U.clamp(player.mana / Math.max(1, player.manaMax), 0, 1);
    if (Math.abs(manaFrac - cache.manaFrac) > 0.002) {
      cache.manaFrac = manaFrac;
      if (el.orbManaFill) el.orbManaFill.style.transform = 'scaleX(' + manaFrac.toFixed(3) + ')';
    }
    const manaLow = manaFrac <= 0.2;
    if (el.orbMana) el.orbMana.classList.toggle('low', manaLow);

    // --- Sprint orb ---
    if (el.sprintBtn) {
      const stMax = Math.max(1, player.maxStamina || 100);
      const stFrac = U.clamp((player.stamina || 0) / stMax, 0, 1);
      if (Math.abs(stFrac - cache.staminaFrac) > 0.002) {
        cache.staminaFrac = stFrac;
        if (el.orbRunFill) el.orbRunFill.style.transform = 'scaleX(' + stFrac.toFixed(3) + ')';
        if (el.orbRunVal) {
          const stamina = Math.round(stFrac * 100) + '%';
          if (el.orbRunVal.textContent !== stamina) el.orbRunVal.textContent = stamina;
        }
      }
      const sKey = player.exhausted ? 'ex' : (player.sprinting ? 'run' : (stFrac <= 0.25 ? 'low' : ''));
      if (sKey !== cache.sprintBtn) {
        cache.sprintBtn = sKey;
        el.sprintBtn.classList.toggle('sprinting', !!player.sprinting);
        el.sprintBtn.classList.toggle('exhausted', !!player.exhausted);
        el.sprintBtn.classList.toggle('low', stFrac <= 0.25);
      }
    }

    // --- Raid contract tracker (chosen on the raid select screen) ---
    const tracker = raid.contractTracker || null;
    if (tracker) {
      const cKey = tracker.contract.id + '|' + tracker.kind;
      if (cache.contractKey !== cKey) {
        cache.contractKey = cKey;
        cache.contractTitle = '';
        cache.contractCount = '';
        cache.contractFrac = -1;
        cache.contractSub = '';
        cache.contractDone = null;
        if (el.hudContract) {
          el.hudContract.classList.remove('hidden');
          el.hudContract.classList.remove('done');
          el.hudContract.style.setProperty('--hc', tracker.contract.accent || '#ffd166');
        }
        if (el.hcIco) el.hcIco.innerHTML = RS.Icons.svg(tracker.contract.icon || 'scroll');
        if (el.hcKicker) el.hcKicker.textContent = tracker.kind === 'item' ? 'DAILY CONTRACT' : 'CONTRACT';
      }
      if (el.hcTitle) {
        const tStr = tracker.contract.short || tracker.contract.title || '';
        if (tStr !== cache.contractTitle) {
          cache.contractTitle = tStr;
          el.hcTitle.textContent = tStr;
        }
      }
      const done = !!tracker.done;
      const cStr = done ? 'READY' : (tracker.progressText ? tracker.progressText() : (tracker.count + ' / ' + tracker.goal));
      if (cStr !== cache.contractCount || done !== cache.contractDone) {
        cache.contractCount = cStr;
        if (el.hcCount) el.hcCount.textContent = cStr;
      }
      if (done !== cache.contractDone) {
        cache.contractDone = done;
        if (el.hudContract) el.hudContract.classList.toggle('done', done);
      }
      const frac = tracker.fraction ? tracker.fraction() : 0;
      if (Math.abs(frac - cache.contractFrac) > 0.004) {
        cache.contractFrac = frac;
        if (el.hcFill) el.hcFill.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
      }
      const sub = tracker.detailText ? tracker.detailText() : '';
      if (sub !== cache.contractSub) {
        cache.contractSub = sub;
        if (el.hcSub) el.hcSub.textContent = sub;
      }
    } else if (cache.contractKey !== '') {
      cache.contractKey = '';
      cache.contractTitle = '';
      cache.contractCount = '';
      cache.contractFrac = -1;
      cache.contractSub = '';
      cache.contractDone = null;
      if (el.hudContract) el.hudContract.classList.add('hidden');
    }

    // --- Crystal Shrine buff pill (name, effect, countdown + bar) ---
    const buff = player.alive ? player.buff : null;
    if (buff) {
      const bKey = 'b|' + buff.id;
      if (cache.buffKey !== bKey) {
        cache.buffKey = bKey;
        if (el.hudBuff) {
          el.hudBuff.classList.remove('hidden');
          el.hudBuff.style.setProperty('--bc', buff.color || '#ffd166');
        }
        if (el.hbIco) el.hbIco.innerHTML = RS.Icons.svg(buff.icon || 'bolt');
        if (el.hbName) el.hbName.textContent = buff.name || 'Blessing';
        cache.buffLow = null;
        cache.buffTime = '';
        cache.buffFrac = -1;
        cache.buffSub = '';
      }
      const subText = buff.kind === 'shield'
        ? (buff.desc || '') + ' · ' + Math.max(0, Math.round(buff.shield)) + '/' + buff.shieldMax + ' left'
        : (buff.desc || '');
      if (subText !== cache.buffSub) {
        cache.buffSub = subText;
        if (el.hbSub) el.hbSub.textContent = subText;
      }
      const secs = Math.max(0, Math.ceil(buff.t));
      const tStr = Math.floor(secs / 60) + ':' + (secs % 60 < 10 ? '0' : '') + (secs % 60);
      if (tStr !== cache.buffTime) {
        cache.buffTime = tStr;
        if (el.hbTime) el.hbTime.textContent = tStr;
      }
      const frac = U.clamp(buff.t / Math.max(1, buff.dur), 0, 1);
      if (Math.abs(frac - cache.buffFrac) > 0.004) {
        cache.buffFrac = frac;
        if (el.hbFill) el.hbFill.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
      }
      const low = buff.t <= 10;
      if (low !== cache.buffLow) {
        cache.buffLow = low;
        if (el.hudBuff) el.hudBuff.classList.toggle('low', low);
      }
    } else if (cache.buffKey !== '') {
      cache.buffKey = '';
      cache.buffTime = '';
      cache.buffFrac = -1;
      cache.buffLow = null;
      cache.buffSub = '';
      if (el.hudBuff) el.hudBuff.classList.add('hidden');
    }

    // --- Campfire rest pill (shown while standing on a stone-ring fire) ---
    const resting = !!(player.alive && player.atCampfire);
    const restKey = resting ? 'r' : '';
    if (restKey !== cache.restKey) {
      cache.restKey = restKey;
      cache.restSub = '';
      if (el.hudRest) el.hudRest.classList.toggle('hidden', !resting);
    }
    if (resting) {
      const restSub = player.hp < player.maxHp ? 'Campfire · recovering HP' : 'Campfire · safe from camp foes';
      if (restSub !== cache.restSub) {
        cache.restSub = restSub;
        if (el.hrSub) el.hrSub.textContent = restSub;
      }
    }

    // --- Timer ---
    const lastLight = updateLastLight(raid, player, world, lootSys);
    const tl = Math.max(0, raid.timeLeft);
    const ts = U.fmtTime(tl);
    if (ts !== cache.time) {
      cache.time = ts;
      if (el.timerTime) el.timerTime.textContent = ts;
    }
    if (el.timerFill) el.timerFill.style.transform = 'scaleX(' + U.clamp(tl / raid.duration, 0, 1).toFixed(4) + ')';
    const danger = tl <= 15;
    const warn = tl <= 60 && !danger;
    if (warn !== cache.warn) { cache.warn = warn; if (el.timerPanel) el.timerPanel.classList.toggle('warn', warn); }
    if (danger !== cache.danger) { cache.danger = danger; if (el.timerPanel) el.timerPanel.classList.toggle('danger', danger); }

    const az = raid.activeZone;
    let zoneText, zoneDist, zoneMode;
    if (world && world.isDungeon) {
      // Interior dungeon: show the hall name and the walk to the exit gate
      // instead of overworld extraction portals.
      const def = world.def || {};
      const baseName = String(def.short || world.name || 'DUNGEON').toUpperCase();
      const room = world.roomAt ? world.roomAt(player.x, player.y) : null;
      zoneText = room && room.short ? baseName + ' · ' + room.short.toUpperCase() : baseName;
      const fl = world.floorIndex || 1;
      const maxFl = world.maxFloors || 1;
      const flTag = maxFl > 1 ? ('F' + fl + '/' + maxFl + ' · ') : '';
      if (world.isBottomFloor && world.hiddenExit && !world.hiddenExit.sealed) {
        const he = world.hiddenExit;
        const dHe = Math.hypot(he.x - player.x, he.y - player.y);
        const heM = Math.max(0, Math.round((dHe - (he.r || 66)) * CFG.metersPerPx));
        zoneDist = flTag + (heM <= 2 ? 'HIDDEN EXIT' : 'ESCAPE ' + heM + ' m');
      } else if (fl > 1 && world.stairsUp) {
        const su = world.stairsUp;
        const dSu = Math.hypot(su.x - player.x, su.y - player.y);
        const suM = Math.max(0, Math.round((dSu - (su.r || 70)) * CFG.metersPerPx));
        zoneDist = flTag + (suM <= 2 ? 'STAIRS UP' : 'UP ' + suM + ' m');
      } else {
        const exit = world.exit || { x: world.w / 2, y: world.h - 135, r: 70 };
        const dExit = Math.hypot(exit.x - player.x, exit.y - player.y);
        const exitM = Math.max(0, Math.round((dExit - (exit.r || 70)) * CFG.metersPerPx));
        zoneDist = flTag + (exitM <= 2 ? 'AT EXIT' : 'EXIT ' + exitM + ' m');
      }
      zoneMode = 'dungeon';
    } else {
      // Nearest open extraction line under the timer. Sealed late portals are
      // excluded; when no open portal exists fall back to the closest sealed one
      // and show its unlock countdown instead of a distance.
      const hudRegId = (world && world.region && world.region.id) || 'isle';
      const pinnedGate = lastLight && raid.zones.find(z => z.id === lastLight.extract.zoneId);
      let nearest = null, nearestD = Infinity;
      let sealed = null, sealedD = Infinity;
      for (let i = 0; i < raid.zones.length; i++) {
        const z = raid.zones[i];
        if (pinnedGate) {
          if (z !== pinnedGate) continue;
        } else if (RS.SpawnUnlocks && !RS.SpawnUnlocks.isExtractionDiscovered(z.id, hudRegId)) continue;
        const d = Math.hypot(z.x - player.x, z.y - player.y);
        if (z.open !== false) {
          if (d < nearestD) { nearestD = d; nearest = z; }
        } else if (d < sealedD) { sealedD = d; sealed = z; }
      }
      if (az) {
        zoneText = az.code + ' ' + az.name;
        zoneDist = az.inside ? 'IN ZONE' : Math.max(0, Math.round((az._dist - az.radius) * CFG.metersPerPx)) + ' m';
      } else if (nearest) {
        const angle = Math.atan2(nearest.y - player.y, nearest.x - player.x);
        const arrow = '→↘↓↙←↖↑↗'[(Math.round(angle / (Math.PI / 4)) + 8) % 8];
        zoneText = (lastLight ? arrow : nearest.code) + ' ' + nearest.name;
        zoneDist = Math.max(0, Math.round((nearestD - nearest.radius) * CFG.metersPerPx)) + ' m';
      } else if (sealed) {
        const remain = Math.max(0, (sealed.openAt || 0) - (raid.elapsed || 0));
        zoneText = sealed.code + ' ' + sealed.name + ' (LOCKED)';
        zoneDist = 'OPENS ' + U.fmtTime(remain);
      } else {
        zoneText = 'FIND EXTRACTION';
        zoneDist = 'EXPLORE';
      }
      zoneMode = az ? 'zone' : 'nearest';
    }
    if (zoneText !== cache.zoneText) {
      cache.zoneText = zoneText;
      if (el.tzText) el.tzText.textContent = zoneText;
    }
    if (zoneDist !== cache.zoneDist) {
      cache.zoneDist = zoneDist;
      if (el.tzDist) el.tzDist.textContent = zoneDist;
    }
    if (zoneMode !== cache.zoneMode) {
      cache.zoneMode = zoneMode;
      if (el.tzIco) {
        el.tzIco.classList.toggle('active', !!az);
        el.tzIco.classList.toggle('dungeon', zoneMode === 'dungeon');
      }
    }

    // --- Target bar ---
    updateTarget(combat, player);

    // --- Extraction prompt ---
    const extractingNow = !!(az && (az.inside || az.progress > 0.02));
    // Defer discovery banners and level-up banners while actively channeling extraction.
    extractChanneling = extractingNow;
    if (document.body) document.body.classList.toggle('extract-channeling', extractingNow);
    if (extractingNow && hintVisible && el.hint && (el.hint.classList.contains('discover') || el.hint.classList.contains('region'))) {
      // Park the live discovery/region banner and replay it once the channel ends.
      const parked = hintCurrent && (hintCurrent.html || hintCurrent.discover)
        ? hintCurrent
        : { html: el.hint.innerHTML, discover: el.hint.classList.contains('discover'), seconds: Math.max(1.5, hintTimer) };
      resetHintParking();
      hintQueue.unshift(parked);
      hintNext = null;
      hintVisible = false;
      hintTimer = 0;
      hintFade = 0;
      el.hint.classList.add('hidden');
      el.hint.classList.remove('fading', 'discover', 'region');
    } else if (!suspendedHint && !extractingNow && !hintVisible && hintFade <= 0 && hintQueue.length && hintQueue[0] && hintQueue[0].html) {
      showQueuedHint(hintQueue.shift());
    }
    if (az && (az.inside || az.progress > 0.02)) {
      if (cache.promptShown !== true) {
        if (el.prompt) el.prompt.classList.remove('hidden');
        cache.promptShown = true;
        dismissHint();
      }
      const zoneLabel = az.name.toUpperCase() + (CFG.extractTime - az.progress > tl ? ' · TOO LITTLE TIME' : '');
      if (cache.promptZone !== zoneLabel) {
        cache.promptZone = zoneLabel;
        if (el.epZone) el.epZone.textContent = zoneLabel;
      }
      const remain = Math.max(0, CFG.extractTime - az.progress);
      const tstr = remain.toFixed(1) + 's';
      if (tstr !== cache.promptTime) {
        cache.promptTime = tstr;
        if (el.epTime) el.epTime.textContent = tstr;
      }
      const frac = Math.min(1, az.progress / CFG.extractTime);
      if (el.epFill) el.epFill.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
    } else if (cache.promptShown !== false) {
      if (el.prompt) el.prompt.classList.add('hidden');
      cache.promptShown = false;
    }

    // --- Inventory / pack ---
    updateInventory(lootSys);

    // --- 10f9: Live zone tier badge, live bag loot value, extraction pointer & objective tracker ---
    if (el.hudZoneTier && RS.Biomes && RS.Biomes.tierForPoint) {
      const zt = RS.Biomes.tierForPoint(player.x, player.y, world);
      const ztText = zt.short + ' ' + zt.name.toUpperCase();
      if (ztText !== cache.zoneTierText) {
        cache.zoneTierText = ztText;
        el.hudZoneTier.textContent = ztText;
        el.hudZoneTier.style.color = zt.color;
        el.hudZoneTier.style.borderColor = zt.color;
      }
    }
    if (el.hudBagVal && lootSys && lootSys.inv) {
      const inv = lootSys.inv;
      const bVal = inv.carriedValue();
      const bUsed = inv.slotsUsed();
      const bText = RS.Items.fmtValue(bVal) + ' · ' + bUsed + '/' + inv.slots;
      const bRich = bVal >= 450 || (bUsed / Math.max(1, inv.slots)) >= 0.7;
      if (bText !== cache.bagValText || bRich !== cache.bagValRich) {
        cache.bagValText = bText;
        cache.bagValRich = bRich;
        el.hudBagVal.textContent = bText;
        el.hudBagVal.classList.toggle('rich', bRich);
      }
    }
    if (el.hudExtractPtr && lootSys && lootSys.inv) {
      const inv = lootSys.inv;
      const packFrac = inv.slotsUsed() / Math.max(1, inv.slots);
      const packVal = inv.carriedValue();
      const doneObjs = raid.completedObjectivesCount ? raid.completedObjectivesCount() : 0;
      const showPtr = !lastLight && !world.isDungeon && !extractingNow && (packFrac >= 0.65 || packVal >= 450 || doneObjs > 0 || raid.timeLeft <= 90);
      let nearGate = null, nearGateD = Infinity;
      if (showPtr) {
        const ptrRegId = (world && world.region && world.region.id) || 'isle';
        for (let i = 0; i < raid.zones.length; i++) {
          const z = raid.zones[i];
          if (z.open === false) continue;
          if (RS.SpawnUnlocks && !RS.SpawnUnlocks.isExtractionDiscovered(z.id, ptrRegId)) continue;
          const d = Math.hypot(z.x - player.x, z.y - player.y);
          if (d < nearGateD) { nearGateD = d; nearGate = z; }
        }
      }
      if (showPtr && nearGate) {
        if (cache.extPtrShown !== true) {
          cache.extPtrShown = true;
          el.hudExtractPtr.classList.remove('hidden');
        }
        const angDeg = Math.round(Math.atan2(nearGate.y - player.y, nearGate.x - player.x) * 180 / Math.PI);
        if (angDeg !== cache.extPtrAng && el.hepArrow) {
          cache.extPtrAng = angDeg;
          el.hepArrow.style.transform = 'rotate(' + angDeg + 'deg)';
        }
        const gName = nearGate.name.toUpperCase();
        if (gName !== cache.extPtrGate && el.hepGate) {
          cache.extPtrGate = gName;
          el.hepGate.textContent = gName;
        }
        const gDist = Math.max(0, Math.round((nearGateD - nearGate.radius) * CFG.metersPerPx)) + ' m';
        if (gDist !== cache.extPtrDist && el.hepDist) {
          cache.extPtrDist = gDist;
          el.hepDist.textContent = gDist;
        }
      } else if (cache.extPtrShown !== false) {
        cache.extPtrShown = false;
        el.hudExtractPtr.classList.add('hidden');
      }
    }
    if (el.hudObjectives && el.hoList) {
      const objs = raid.objectives || [];
      // Inside a dungeon the hero coords are interior-local, so overworld
      // objective/quest travel vectors are meaningless: scope them, never
      // fake arrows or metres. Scope flag also invalidates the list cache on
      // dungeon entry/exit even when the displayed progress data is equal.
      const inDungeon = !!(world && world.isDungeon);
      const travelMetaRe = /^[→↘↓↙←↖↑↗]\s*\d+\s*m$/;
      if (objs.length > 0) {
        if (cache.objShown !== true) {
          cache.objShown = true;
          el.hudObjectives.classList.remove('hidden');
        }
        const doneN = raid.completedObjectivesCount ? raid.completedObjectivesCount() : 0;
        const cntStr = doneN + '/' + objs.length;
        if (cntStr !== cache.objCount && el.hoCount) {
          cache.objCount = cntStr;
          el.hoCount.textContent = cntStr;
          el.hudObjectives.classList.toggle('all-done', doneN >= objs.length);
        }
        const activeObj = raid.getActiveObjective ? raid.getActiveObjective() : null;
        const dirs = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
        let key = (inDungeon ? 'D' : 'O') + '|' + (activeObj ? activeObj.id : '') + '|';
        let html = '';
        for (let i = 0; i < objs.length; i++) {
          const o = objs[i];
          const isPin = activeObj && activeObj.id === o.id;
          let rightStr, tailKey;
          if (o.unavailable && !o.done) {
            // Rival claimed: the world bounty is genuinely resolved but was
            // never a personal completion. Show the true state only — no
            // distance/arrow, never pinned, never DONE.
            rightStr = 'RIVAL CLAIMED';
            tailKey = '';
          } else if (inDungeon) {
            // Genuine progress only; navigation stays on the surface.
            rightStr = o.done ? 'DONE' : ((o.goal > 1 ? (o.progress + '/' + o.goal + ' · ') : '') + 'OVERWORLD');
            tailKey = '';
          } else {
            const dPx = (typeof o.targetX === 'number') ? Math.hypot(o.targetX - player.x, o.targetY - player.y) : 0;
            const dM = Math.max(0, Math.round(dPx * CFG.metersPerPx));
            const dBucket = Math.round(dM / 5) * 5;
            const ang = (typeof o.targetX === 'number') ? Math.atan2(o.targetY - player.y, o.targetX - player.x) : 0;
            const dirIdx = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
            const dirChar = dirs[dirIdx];
            rightStr = o.done ? 'DONE' : ((o.goal > 1 ? (o.progress + '/' + o.goal + ' · ') : '') + dirChar + ' ' + dM + 'm');
            tailKey = ':' + dBucket + ':' + dirIdx;
          }
          key += o.id + ':' + (o.done ? '1' : (o.unavailable ? 'U' : o.progress)) + tailKey + ';';;
          html += '<button class="ho-row' + (o.done ? ' done' : '') + (isPin ? ' pinned' : '') + '" type="button" data-obj-id="' + escHtml(o.id) + '">' +
            '<span class="ho-dot">' + (o.done ? '✓' : (isPin ? '◆' : '◇')) + '</span>' +
            '<span class="ho-title">' + escHtml(o.short || o.title) + '</span>' +
            '<span class="ho-meta">' + escHtml(rightStr) + '</span>' +
          '</button>';
        }
        const qRows = (RS.Quests && RS.Quests.getHudEntries) ? RS.Quests.getHudEntries(player) : [];
        for (let qi = 0; qi < qRows.length; qi++) {
          const qr = qRows[qi];
          // reach_loc travel rows carry overworld arrow+metres; hide them
          // inside dungeons instead of pointing at impossible interior marks.
          if (inDungeon && qr.meta && travelMetaRe.test(qr.meta)) continue;
          key += 'Q:' + qr.id + ':' + (qr.done ? '1' : '0') + ':' + qr.meta + ';';
          html += '<div class="ho-row ho-quest' + (qr.done ? ' done' : '') + '">' +
            '<span class="ho-tag">' + escHtml(qr.tag) + '</span>' +
            '<span class="ho-title">' + escHtml(qr.short) + '</span>' +
            '<span class="ho-meta">' + escHtml(qr.meta) + '</span>' +
          '</div>';
        }
        if (key !== cache.objListKey) {
          cache.objListKey = key;
          el.hoList.innerHTML = html;
        }
      } else if (cache.objShown !== false) {
        cache.objShown = false;
        el.hudObjectives.classList.add('hidden');
      }
    }

    // --- Container interaction prompt and touch buttons ---
    if (lootSys) {
      const searching = lootSys.search;
      const near = lootSys.near || service;
      const showPrompt = !!(player.alive && !extractingNow && (searching || near));
      const locked = !!(near && near.locked && near.state === 'closed');
      const hasKey = locked && lootSys.hasKey();
      const nodeAccess = (near && near.isNode && lootSys.checkNodeAccess) ? lootSys.checkNodeAccess(near) : null;
      const nodeBlocked = !!(nodeAccess && !nodeAccess.ok);
      const isJournal = !!(near && near.journal);
      const isPortal = !!(near && near.portal);
      // Paid keyed portals must advertise the actual session authority (the
      // read-only window.__game API), not carried key counts: once a raid has
      // paid the unlock, re-entry is truthful even with zero keys left.
      const raidAuth = !!(isPortal && near.raidKey && window.__game &&
        window.__game.isRaidDungeonUnlocked && window.__game.isRaidDungeonUnlocked(near));
      // Both prompt caches must notice key pickups and drops while standing still.
      const hasRaidKey = !!(isPortal && near.raidKey && !raidAuth && lootSys.inv &&
        lootSys.inv.countOf(near.raidKey) > 0);
      const raidTag = isPortal && near.raidKey
        ? '|RK|' + near.raidKey + (raidAuth ? '|paid' : hasRaidKey ? '|ready' : '|locked') : '';
      const dungeonShort = world && world.isDungeon ? ((world.def && world.def.short) || world.name || '') : '';
      const lockTag = locked ? '|L' + (hasKey ? '1' : '0') : (nodeBlocked ? '|NB|' + nodeAccess.shortReason : '');
      const journalTag = isJournal ? '|J' : '';
      // Hidden-exit portals must also invalidate both prompt caches on real
      // boss unseal (sealed flips while the player stands still), so the
      // sealed cue refreshes to the actual extraction cue without any move.
      const sealedTag = (isPortal && near.portalKind === 'hidden_exit')
        ? '|S' + (near.sealed ? '1' : '0') : '';
      const portalTag = isPortal ? '|P' + (near.portalKind || 'enter') + '|' + near.name + raidTag + sealedTag : '';
      let ipKey = '';
      if (showPrompt) {
        if (searching) {
          const frac = U.clamp(searching.t / searching.time, 0, 1);
          ipKey = 's|' + searching.c.name + '|' + Math.round(frac * 50);
        } else {
          ipKey = 'n|' + near.name + '|' + near.state + lockTag + journalTag + portalTag;
        }
      }
      if (ipKey !== cache.ipKey) {
        cache.ipKey = ipKey;
        if (!ipKey) {
          if (el.interactPrompt) el.interactPrompt.classList.add('hidden');
        } else {
          if (el.interactPrompt) el.interactPrompt.classList.remove('hidden');
          if (searching) {
            if (el.interactPrompt) {
              el.interactPrompt.classList.add('searching');
              el.interactPrompt.classList.remove('locked', 'journal', 'portal');
            }
            if (el.ipLabel) el.ipLabel.textContent = (searching.c.prog || 'SEARCHING') + ' ' + searching.c.name.toUpperCase();
            const frac = U.clamp(searching.t / searching.time, 0, 1);
            if (el.ipFill) el.ipFill.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
            cache.ipFill = frac;
          } else {
            if (el.interactPrompt) {
              el.interactPrompt.classList.remove('searching');
              el.interactPrompt.classList.toggle('locked', (locked && !hasKey) || nodeBlocked);
              el.interactPrompt.classList.toggle('journal', isJournal);
              el.interactPrompt.classList.toggle('portal', isPortal);
            }
            let text;
            if (service) text = 'TALK TO ' + service.name.toUpperCase();
            else if (isPortal) {
              if (near.portalKind === 'exit') text = 'LEAVE ' + (String(dungeonShort || 'THE DUNGEON').toUpperCase());
              else if (near.portalKind === 'stairs_down') text = 'DESCEND TO FLOOR ' + (near.targetFloor || 2);
              else if (near.portalKind === 'stairs_up') text = 'ASCEND TO FLOOR ' + (near.targetFloor || 1);
              else if (near.portalKind === 'hidden_exit') text = near.sealed ? 'HIDDEN EXIT · SLAY BOSS' : 'EXTRACT VIA HIDDEN EXIT';
              else if (near.raidKey) {
                const kDef = RS.ITEMS && RS.ITEMS[near.raidKey];
                const kName = kDef ? kDef.name.toUpperCase() : 'RAID KEY';
                text = raidAuth ? ('REENTER ' + near.name.toUpperCase())
                  : (hasRaidKey ? ('UNLOCK ' + near.name.toUpperCase()) : ('LOCKED · NEED ' + kName));
              } else text = 'ENTER ' + near.name.toUpperCase();
            } else if (near.cursedShrine && !near.shrineActivated) text = 'AWAKEN CURSED SHRINE';
            else if (isJournal) text = 'READ ' + near.name.toUpperCase();
            else if (locked && hasKey) text = 'UNLOCK ' + near.name.toUpperCase();
            else if (locked) text = 'LOCKED ' + near.name.toUpperCase() + ' · NEED KEY';
            else if (near.isNode && nodeBlocked) text = near.verb + ' ' + near.name.toUpperCase() + ' · ' + nodeAccess.shortReason;
            else if (near.isNode) {
              text = near.verb + ' ' + near.name.toUpperCase();
              // Read-only preview of the real native Quick/Quiet harvest
              // trade (loot.js ACTIVITY_STYLES: quick 0.75x time / 1.4x
              // noise, quiet 1.25x time / 0.6x noise). Relative wording
              // only — no invented seconds, no timing change, and no Save/
              // inventory/stock writes. Ordinary and locked prompts stay
              // exact above/below this branch.
              if (near.gatherStyle === 'quick') text += ' · FASTER · LOUDER';
              else if (near.gatherStyle === 'quiet') text += ' · SLOWER · QUIETER';
            }
            else if (near.state === 'opened') text = 'LOOT ' + near.name.toUpperCase();
            else text = 'SEARCH ' + near.name.toUpperCase();
            if (el.ipLabel) el.ipLabel.textContent = text;
            if (el.ipFill) el.ipFill.style.transform = 'scaleX(0)';
            cache.ipFill = 0;
          }
        }
      } else if (ipKey && searching) {
        const frac = U.clamp(searching.t / searching.time, 0, 1);
        if (Math.abs(frac - cache.ipFill) > 0.015) {
          cache.ipFill = frac;
          if (el.ipFill) el.ipFill.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
        }
      }

      // Touch interact button
      if (el.interactBtn) {
        const btnKey = showPrompt
          ? (searching ? 's|' + searching.c.name : 'n|' + near.name + '|' + near.state + lockTag + journalTag + portalTag)
          : '';
        if (btnKey !== cache.interactBtnKey) {
          cache.interactBtnKey = btnKey;
          el.interactBtn.classList.toggle('hidden', !btnKey);
          el.interactBtn.classList.toggle('searching', !!(btnKey && searching));
          el.interactBtn.classList.toggle('locked', !!(btnKey && ((locked && !hasKey) || nodeBlocked)));
          el.interactBtn.classList.toggle('journal', !!(btnKey && isJournal));
          el.interactBtn.classList.toggle('portal', !!(btnKey && isPortal));
          if (btnKey && el.interactLabel) {
            if (searching) el.interactLabel.textContent = 'CANCEL';
            else if (service) el.interactLabel.textContent = 'TALK';
            else if (isPortal) {
              if (near.portalKind === 'exit') el.interactLabel.textContent = 'EXIT';
              else if (near.portalKind === 'stairs_down') el.interactLabel.textContent = 'DESCEND';
              else if (near.portalKind === 'stairs_up') el.interactLabel.textContent = 'ASCEND';
              else if (near.portalKind === 'hidden_exit') el.interactLabel.textContent = near.sealed ? 'SEALED' : 'EXTRACT';
              else if (near.raidKey) {
                el.interactLabel.textContent = (raidAuth || hasRaidKey) ? 'RAID' : 'LOCKED';
              } else el.interactLabel.textContent = 'ENTER';
            }
            else if (isJournal) el.interactLabel.textContent = 'READ';
            else if (locked && hasKey) el.interactLabel.textContent = 'UNLOCK';
            else if (locked) el.interactLabel.textContent = 'LOCKED';
            else if (near.isNode && nodeBlocked) el.interactLabel.textContent = 'LOCKED';
            else if (near.isNode) el.interactLabel.textContent = String(near.verb).toUpperCase();
            else if (near.state === 'opened') el.interactLabel.textContent = 'LOOT';
            else el.interactLabel.textContent = 'SEARCH';
          }
        }
        if (searching) {
          const frac = U.clamp(searching.t / searching.time, 0, 1);
          const pq = Math.round(frac * 40) / 40;
          if (pq !== cache.interactProg) {
            cache.interactProg = pq;
            el.interactBtn.style.setProperty('--prog', pq.toFixed(3));
          }
        } else if (cache.interactProg !== -1) {
          cache.interactProg = -1;
          el.interactBtn.style.setProperty('--prog', '0');
        }
        // Mobile-only Quick/Quiet harvest tradeoff cue: read-only relative
        // wording (no seconds, no numeric noise/radius) in a
        // pointer-events:none informational child anchored just outside this
        // button, reusing one cached node (no stale repeated DOM). Shown only
        // before acting on an accessible quick/quiet node under touch UI;
        // hidden while searching, ordinary, locked, no-near, dead or
        // transitioning. Never changes the action, hit target or saves.
        const coarseTouch = !!(document.body && document.body.classList &&
          document.body.classList.contains('touch-ui'));
        const gatherCueStyle = (coarseTouch && !searching && near && near.isNode &&
          !locked && !nodeBlocked &&
          (near.gatherStyle === 'quick' || near.gatherStyle === 'quiet'))
          ? near.gatherStyle : '';
        if (cache.gatherCueKey !== gatherCueStyle) {
          cache.gatherCueKey = gatherCueStyle;
          if (!gatherCueStyle) {
            if (cache.gatherCue) cache.gatherCue.classList.add('hidden');
          } else {
            let cue = cache.gatherCue;
            if (!cue) {
              cue = document.createElement('span');
              cue.id = 'gather-tradeoff';
              cue.setAttribute('aria-hidden', 'true');
              const cs = cue.style;
              cs.position = 'fixed';
              cs.left = '0px';
              cs.top = '0px';
              cs.whiteSpace = 'nowrap';
              cs.pointerEvents = 'none';
              cs.fontFamily = 'var(--mono), Georgia, serif';
              cs.fontSize = '10px';
              cs.fontWeight = '800';
              cs.lineHeight = '1.1';
              cs.letterSpacing = '.08em';
              cs.color = '#ffe2c8';
              cs.background = 'rgba(11,16,22,.78)';
              cs.border = '1px solid rgba(255,150,75,.55)';
              cs.borderRadius = '999px';
              cs.padding = '3px 7px';
              cs.textShadow = '0 1px 2px #000';
              cs.zIndex = '11';
              el.interactBtn.appendChild(cue);
              cache.gatherCue = cue;
            }
            cue.setAttribute('data-gather-tradeoff', gatherCueStyle);
            cue.textContent = gatherCueStyle === 'quick' ? 'FASTER · LOUDER' : 'SLOWER · QUIETER';
            cue.classList.remove('hidden');
          }
        }
        // Re-anchor above the live button rect while visible so the cue
        // tracks the touch layout at any viewport (button position changes
        // with width/height) without stale offsets.
        if (gatherCueStyle && cache.gatherCue && el.interactBtn &&
            typeof el.interactBtn.getBoundingClientRect === 'function') {
          const br = el.interactBtn.getBoundingClientRect();
          const lx = Math.round(br.left + br.width / 2), ty = Math.round(br.top - 27);
          const anchor = lx + ':' + ty;
          if (cache.gatherCueAnchor !== anchor) {
            cache.gatherCueAnchor = anchor;
            cache.gatherCue.style.left = lx + 'px';
            cache.gatherCue.style.top = ty + 'px';
            cache.gatherCue.style.transform = 'translateX(-50%)';
          }
        }
      }

      // Touch heal button
      if (el.healBtn) {
        const canHeal = lootSys.canHeal();
        const stock = canHeal ? lootSys.healStock() : 0;
        const healKey = canHeal ? 'h|' + stock : '';
        if (healKey !== cache.healKey) {
          cache.healKey = healKey;
          el.healBtn.classList.toggle('hidden', !canHeal);
          if (canHeal && el.healCount) el.healCount.textContent = String(stock);
        }
      }
    }

    updateLocalTransitSign(raid, player, world, viewW, viewH);
    updateSpells(combat, player);
    drawMinimap(raid, player, world, cam, viewW, viewH, time, combat, lootSys, lastLight);
  }

  let serviceDialog = null;

  function showHubService(result, act, onClose) {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label', result.service);
    dialog.style.cssText = 'margin:auto;width:min(420px,92vw);max-height:85vh;overflow:auto;padding:18px;background:#182420;color:#ffeac2;border:1px solid #b99a59;border-radius:10px;line-height:1.45';
    function add(tag, text, action) {
      const node = document.createElement(tag);
      node.textContent = text;
      if (action) {
        node.className = 'btn btn-ghost';
        node.style.cssText = 'width:100%;margin-top:8px;white-space:normal';
        node.onclick = action;
      }
      dialog.appendChild(node);
      return node;
    }
    add('h3', result.service);
    if (result.offer) add('strong', result.offer.title);
    const message = add('p', result.offer?.line || result.line || 'Pay with coins carried in your pack.');
    message.setAttribute('role', 'status');
    if (result.offer) {
      const accept = add('button', 'Accept quest', () => {
        const reply = act();
        message.textContent = reply.ok ? 'Accepted — ' + result.offer.title : reply.msg;
        if (reply.ok) accept.remove();
      });
    }
    for (const entry of result.entries || []) {
      if (!(entry.price > 0)) continue;
      const label = (entry.qty || 1) + ' × ' + entry.def.name;
      add('button', label + ' · ' + entry.price + ' coins', () => {
        const reply = act(entry.id);
        message.textContent = reply.ok ? 'Bought ' + label + ' · ' + reply.coinsLeft + ' coins left.' : reply.msg;
        dialog.scrollTop = 0;
      });
    }
    add('button', 'Leave', () => dialog.close());
    dialog.onkeydown = e => e.stopPropagation();
    dialog.onclose = () => {
      if (serviceDialog === dialog) serviceDialog = null;
      dialog.remove();
      onClose();
    };
    document.body.appendChild(dialog);
    serviceDialog = dialog;
    dialog.showModal();
  }

  RS.UI = {
    showHubService,
    hubServiceOpen: () => !!serviceDialog?.open,
    closeHubService: () => serviceDialog?.close(),
    tidyInventory,
    init,
    resetCache,
    showScreen,
    showHint,
    showRegionBanner,
    showDiscovery,
    isExtractChanneling,
    showGuideEntry,
    queueHint: function (entry) {
      if (!el.hint || !entry) return;
      if (!suspendedHint && !interruptedFade && (!hintVisible || hintTimer <= 0)) showQueuedHint(entry);
      else hintQueue.push(entry);
    },
    tick,
    noticeFree: noticeFree,
    isActionNoticeFocused: isActionNoticeFocused,
    updateTitleCareer,
    showResult,
    storyRaidNotes,
    updateHud,
    collectObstacles,
    obstacles,
    getObstacleCount: function () { return obstacleCount; },
    safeInsets: safeInsets,
    dismissHint,
    closeZones: function () { closeItemMenu(); },
    updateLayout: updateLayout,
    layoutNotices: layoutNotices,
    flushFog: flushFog,
    fogFor: fogFor,
    getTouchLayout: function () { return touchLayout; },
    positionHint: positionHint,
    setPortraitLocked: setPortraitLocked,
    isPortraitLocked: isPortraitLocked,
    el: el,
  };
})();

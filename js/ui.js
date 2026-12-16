// Raidscape — DOM screens (title, HUD, result) and minimap.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;

  const el = {};
  const zoneRows = [];
  let mmCtx = null;
  let hintTimer = 0;
  let hintFade = 0;
  let hintVisible = false;
  let zonesExpanded = false;

  // Reusable obstacle list for HUD-safe canvas overlays (extraction pointers/tags).
  const obstacles = [];
  let obstacleCount = 0;
  let safeInsets = { t: 0, r: 0, b: 0, l: 0 };
  let safeProbe = null;
  let touchLayout = null;
  let touchLayoutKey = '';

  const cache = {
    time: '', warn: null, danger: null,
    promptShown: null, promptZone: '', promptTime: '',
    hpVal: '', hpFrac: -1, hpState: '', ammoVal: '', ammoFrac: -1, ammoState: '',
    staminaVal: '', staminaFrac: -1, staminaState: '', sprintBtn: null,
    reloading: null, reloadFrac: -1, reloadBtn: null,
    weaponName: '', packVal: '', packSlots: '', packWeight: '', packFill: -1, packFull: null,
    ipKey: '', ipFill: -1, interactBtnKey: '', interactProg: -1, healKey: '',
    zoneToggle: '',
  };

  function init() {
    el.title = document.getElementById('title');
    el.base = document.getElementById('base');
    el.hud = document.getElementById('hud');
    el.deploy = document.getElementById('deploy');
    el.titleCareer = document.getElementById('title-career');
    el.pack = document.getElementById('hud-pack');
    el.packValue = document.getElementById('pack-value');
    el.packSlots = document.getElementById('pack-slots');
    el.packWeight = document.getElementById('pack-weight');
    el.packFill = document.getElementById('pack-fill');
    el.interactPrompt = document.getElementById('interact-prompt');
    el.ipKey = document.getElementById('ip-key');
    el.ipLabel = document.getElementById('ip-label');
    el.ipFill = document.getElementById('ip-fill');
    el.interactBtn = document.getElementById('btn-interact');
    el.interactLabel = document.getElementById('btn-interact-label');
    el.healBtn = document.getElementById('btn-heal');
    el.healCount = document.getElementById('heal-count');
    el.timerPanel = document.getElementById('hud-timer-panel');
    el.timerTime = document.getElementById('hud-timer-time');
    el.timerFill = document.getElementById('hud-timer-fill');
    el.minimap = document.getElementById('minimap');
    el.minimapWrap = document.getElementById('minimap-wrap');
    el.hudSide = document.querySelector('.hud-side');
    el.zoneToggle = document.getElementById('zone-toggle');
    el.zoneToggleVal = document.getElementById('zone-toggle-val');
    el.zoneList = document.getElementById('zone-list');
    el.pauseBtn = document.getElementById('btn-pause');
    el.chip = document.querySelector('.hud-topbar .chip');
    el.prompt = document.getElementById('extract-prompt');
    el.epZone = document.getElementById('ep-zone');
    el.epTime = document.getElementById('ep-time');
    el.epFill = document.getElementById('ep-fill');
    el.hint = document.getElementById('hint');
    el.hpPanel = document.getElementById('hp-panel');
    el.hpVal = document.getElementById('hp-val');
    el.hpFill = document.getElementById('hp-fill');
    el.ammoPanel = document.getElementById('ammo-panel');
    el.weaponName = document.getElementById('weapon-name');
    el.ammoVal = document.getElementById('ammo-val');
    el.ammoFill = document.getElementById('ammo-fill');
    el.reloadNote = document.getElementById('reload-note');
    el.reloadBtn = document.getElementById('btn-reload');
    el.staminaPanel = document.getElementById('stamina-panel');
    el.staminaVal = document.getElementById('stamina-val');
    el.staminaFill = document.getElementById('stamina-fill');
    el.sprintBtn = document.getElementById('btn-sprint');
    el.result = document.getElementById('result');
    el.resultCard = document.getElementById('result-card');
    el.resultKicker = document.getElementById('result-kicker');
    el.resultTitle = document.getElementById('result-title');
    el.resultSub = document.getElementById('result-sub');
    el.resultStats = document.getElementById('result-stats');
    el.resultXp = document.getElementById('result-xp');
    el.resultReturn = document.getElementById('result-return');
    el.resultRedeploy = document.getElementById('result-redeploy');

    mmCtx = el.minimap ? el.minimap.getContext('2d') : null;

    if (el.reloadBtn) {
      const doReload = function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        if (RS.UI.onReload) RS.UI.onReload();
      };
      el.reloadBtn.addEventListener('pointerdown', doReload, { passive: false });
      el.reloadBtn.addEventListener('click', function (e) { e.preventDefault(); });
    }
    if (el.pack) {
      el.pack.addEventListener('click', function (e) {
        e.preventDefault();
        if (RS.UI.onPack) RS.UI.onPack();
      });
    }
    if (el.interactBtn) {
      const doInteract = function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        if (RS.UI.onInteract) RS.UI.onInteract();
      };
      el.interactBtn.addEventListener('pointerdown', doInteract, { passive: false });
      el.interactBtn.addEventListener('click', function (e) { e.preventDefault(); });
    }
    if (el.healBtn) {
      const doHeal = function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        if (RS.UI.onHeal) RS.UI.onHeal();
      };
      el.healBtn.addEventListener('pointerdown', doHeal, { passive: false });
      el.healBtn.addEventListener('click', function (e) { e.preventDefault(); });
    }

    // Compact extraction list: tap the minimap or the toggle pill to expand/collapse.
    function onZoneToggle(e) {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      if (!isCompactZones()) return;
      setZonesExpanded(!zonesExpanded);
      if (zonesExpanded) dismissHint();
    }
    if (el.minimapWrap) {
      el.minimapWrap.addEventListener('click', onZoneToggle);
      el.minimapWrap.addEventListener('keydown', function (e) {
        if (e.code === 'Enter' || e.code === 'Space') onZoneToggle(e);
      });
    }
    if (el.zoneToggle) el.zoneToggle.addEventListener('click', onZoneToggle);
    document.addEventListener('pointerdown', function (e) {
      if (!zonesExpanded) return;
      if (el.hudSide && el.hudSide.contains(e.target)) return;
      setZonesExpanded(false);
    }, true);
    window.addEventListener('resize', function () {
      if (zonesExpanded && !isCompactZones()) setZonesExpanded(false);
    });

    // Fade the controls hint on the first gameplay input.
    const gameCanvas = document.getElementById('game');
    if (gameCanvas) {
      gameCanvas.addEventListener('pointerdown', function () { dismissHint(); }, { passive: true });
    }
    window.addEventListener('keydown', function () { dismissHint(); });

    // Build extraction zone rows
    if (el.zoneList) {
      el.zoneList.innerHTML = '';
      RS.ZONES.forEach(function (z) {
        const row = document.createElement('div');
        row.className = 'zone-row';
        row.innerHTML =
          '<span class="zone-code">' + z.code + '</span>' +
          '<span class="zone-name">' + z.name + '</span>' +
          '<span class="zone-dist">—</span>' +
          '<svg class="zone-arrow" viewBox="0 0 16 16" aria-hidden="true">' +
          '<path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        el.zoneList.appendChild(row);
        zoneRows.push({
          id: z.id,
          row: row,
          dist: row.querySelector('.zone-dist'),
          arrow: row.querySelector('.zone-arrow'),
          lastDist: '', lastRot: null, lastCls: '',
        });
      });
    }
  }

  function isCompactZones() {
    return !!(window.matchMedia && window.matchMedia('(max-width: 560px), (pointer: coarse) and (max-height: 560px)').matches);
  }

  function setZonesExpanded(open) {
    zonesExpanded = !!open;
    if (el.hudSide) el.hudSide.classList.toggle('zones-open', zonesExpanded);
    if (el.zoneToggle) el.zoneToggle.setAttribute('aria-expanded', zonesExpanded ? 'true' : 'false');
  }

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
  // Ghost sticks sit in the bottom corners clear of the home indicator, and the
  // four action buttons form a row above them (two per side). Everything is
  // computed from the live safe-area insets so nothing collides with the notch,
  // Dynamic Island, home indicator or the top HUD.
  function computeTouchLayout(W, H) {
    const R = RS.INPUT_STICK_RADIUS || 54;
    const ghostR = R + 4;
    const landscape = W > H;
    const short = landscape && H < 360;
    const btnSize = short ? 48 : 56;
    const stickMarginX = landscape ? 80 : 82;
    const stickMarginY = landscape ? (short ? 70 : 76) : 92;
    const left = { x: safeInsets.l + stickMarginX, y: H - safeInsets.b - stickMarginY };
    const right = { x: W - safeInsets.r - stickMarginX, y: H - safeInsets.b - stickMarginY };
    const rowBottom = left.y - ghostR - 10;
    const rowCenterY = rowBottom - btnSize / 2;
    const off = btnSize / 2 + 4;
    return {
      landscape: landscape,
      short: short,
      btnSize: btnSize,
      radius: R,
      ghostR: ghostR,
      leftStick: left,
      rightStick: right,
      rowCenterY: rowCenterY,
      // Extra 12px covers the prompt's slide-in animation so it never clips the
      // action row mid-transition.
      promptBottom: safeInsets.b + stickMarginY + ghostR + 10 + btnSize + 22,
      buttons: {
        heal: { x: left.x - off, y: rowCenterY, size: btnSize },
        sprint: { x: left.x + off, y: rowCenterY, size: btnSize },
        reload: { x: right.x - off, y: rowCenterY, size: btnSize },
        interact: { x: right.x + off, y: rowCenterY, size: btnSize },
      },
    };
  }

  function placeTouchButton(node, pos) {
    if (!node || !pos) return;
    node.style.width = pos.size + 'px';
    node.style.height = pos.size + 'px';
    node.style.left = Math.round(pos.x - pos.size / 2) + 'px';
    node.style.top = Math.round(pos.y - pos.size / 2) + 'px';
    node.style.right = 'auto';
    node.style.bottom = 'auto';
  }

  function clearTouchInlineStyles() {
    const btns = [el.reloadBtn, el.interactBtn, el.healBtn, el.sprintBtn];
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
    if (el.prompt) {
      el.prompt.style.bottom = '';
      el.prompt.style.maxWidth = '';
    }
    if (el.hint) el.hint.style.maxWidth = '';
    if (el.hud) el.hud.style.removeProperty('--touch-btn-size');
  }

  function applyTouchLayout(layout) {
    if (!layout || !el.hud) return;
    el.hud.style.setProperty('--touch-btn-size', layout.btnSize + 'px');
    placeTouchButton(el.reloadBtn, layout.buttons.reload);
    placeTouchButton(el.interactBtn, layout.buttons.interact);
    placeTouchButton(el.healBtn, layout.buttons.heal);
    placeTouchButton(el.sprintBtn, layout.buttons.sprint);
    if (el.prompt) {
      if (layout.landscape) {
        // Keep the extraction card clear of the corner sticks in landscape.
        el.prompt.style.bottom = '';
        const gap = layout.rightStick.x - layout.leftStick.x - 2 * layout.ghostR;
        el.prompt.style.maxWidth = Math.max(160, Math.round(gap - 12)) + 'px';
      } else {
        el.prompt.style.bottom = Math.round(layout.promptBottom) + 'px';
        el.prompt.style.maxWidth = '';
      }
    }
  }

  function positionHint() {
    if (!el.hint || el.hint.classList.contains('hidden')) return;
    refreshSafeInsets();
    const touch = document.body.classList.contains('touch-ui');
    const landscape = window.innerWidth > window.innerHeight;
    if (touch && landscape) {
      el.hint.style.top = 'auto';
      el.hint.style.bottom = Math.round(safeInsets.b + 10) + 'px';
      const gap = touchLayout ? (touchLayout.rightStick.x - touchLayout.leftStick.x - 2 * touchLayout.ghostR) : 0;
      el.hint.style.maxWidth = gap > 0 ? Math.max(140, Math.round(gap - 12)) + 'px' : '';
    } else {
      const hudId = document.querySelector('.hud-id');
      const r = hudId ? hudId.getBoundingClientRect() : null;
      const top = r && r.height > 0 ? r.bottom + 12 : 24;
      el.hint.style.top = Math.round(top) + 'px';
      el.hint.style.bottom = 'auto';
      el.hint.style.maxWidth = '';
    }
  }

  function updateLayout(W, H, touch) {
    refreshSafeInsets();
    if (touch === undefined) touch = document.body.classList.contains('touch-ui');
    const key = W + 'x' + H + ':' + safeInsets.t + ',' + safeInsets.r + ',' + safeInsets.b + ',' + safeInsets.l + ':' + (touch ? 't' : 'd');
    if (key === touchLayoutKey && touchLayout !== undefined) return touchLayout;
    touchLayoutKey = key;
    if (touch) {
      touchLayout = computeTouchLayout(W, H);
      applyTouchLayout(touchLayout);
    } else {
      touchLayout = null;
      clearTouchInlineStyles();
    }
    positionHint();
    return touchLayout;
  }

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

  // Fills the shared obstacle list with every visible HUD panel plus touch controls.
  function collectObstacles(W, H, touch) {
    obstacleCount = 0;
    const layout = updateLayout(W, H, touch);
    addObstacleEl(el.chip);
    addObstacleEl(el.pauseBtn);
    addObstacleEl(el.hpPanel);
    addObstacleEl(el.ammoPanel);
    addObstacleEl(el.staminaPanel);
    addObstacleEl(el.pack);
    addObstacleEl(el.timerPanel);
    addObstacleEl(el.minimapWrap);
    addObstacleEl(el.zoneToggle);
    addObstacleEl(el.zoneList);
    addObstacleEl(el.reloadBtn);
    addObstacleEl(el.healBtn);
    addObstacleEl(el.sprintBtn);
    addObstacleEl(el.interactBtn);
    addObstacleEl(el.interactPrompt);
    addObstacleEl(el.prompt);
    addObstacleEl(el.hint);
    if (touch && layout) {
      const pad = 8;
      addObstacle(
        layout.leftStick.x - layout.ghostR - pad, layout.leftStick.y - layout.ghostR - pad,
        layout.leftStick.x + layout.ghostR + pad, layout.leftStick.y + layout.ghostR + pad
      );
      addObstacle(
        layout.rightStick.x - layout.ghostR - pad, layout.rightStick.y - layout.ghostR - pad,
        layout.rightStick.x + layout.ghostR + pad, layout.rightStick.y + layout.ghostR + pad
      );
      const btnDefs = [
        [el.reloadBtn, layout.buttons.reload],
        [el.interactBtn, layout.buttons.interact],
        [el.healBtn, layout.buttons.heal],
        [el.sprintBtn, layout.buttons.sprint],
      ];
      for (let i = 0; i < btnDefs.length; i++) {
        const node = btnDefs[i][0], pos = btnDefs[i][1];
        if (!node || node.classList.contains('hidden')) continue;
        const p2 = 6;
        addObstacle(pos.x - pos.size / 2 - p2, pos.y - pos.size / 2 - p2, pos.x + pos.size / 2 + p2, pos.y + pos.size / 2 + p2);
      }
    }
    return obstacleCount;
  }

  function resetCache() {
    cache.time = '';
    cache.warn = null;
    cache.danger = null;
    cache.promptShown = null;
    cache.promptZone = '';
    cache.promptTime = '';
    cache.hpVal = ''; cache.hpFrac = -1; cache.hpState = '';
    cache.ammoVal = ''; cache.ammoFrac = -1; cache.ammoState = '';
    cache.staminaVal = ''; cache.staminaFrac = -1; cache.staminaState = ''; cache.sprintBtn = null;
    cache.reloading = null; cache.reloadFrac = -1; cache.reloadBtn = null;
    cache.weaponName = '';
    cache.packVal = ''; cache.packSlots = ''; cache.packWeight = ''; cache.packFill = -1; cache.packFull = null;
    cache.ipKey = ''; cache.ipFill = -1; cache.interactBtnKey = ''; cache.interactProg = -1; cache.healKey = '';
    cache.zoneToggle = '';
    for (let i = 0; i < zoneRows.length; i++) {
      zoneRows[i].lastDist = '';
      zoneRows[i].lastRot = null;
      zoneRows[i].lastCls = '';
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
    el.hud.classList.toggle('hidden', name !== 'raid');
    el.hud.setAttribute('aria-hidden', name !== 'raid');
    el.result.classList.toggle('hidden', name !== 'result');
    el.result.setAttribute('aria-hidden', name !== 'result');
    if (name !== 'raid') {
      el.hint.classList.add('hidden');
      el.hint.classList.remove('fading');
      hintTimer = 0;
      hintFade = 0;
      hintVisible = false;
    }
    if (name !== 'raid') setZonesExpanded(false);
  }

  function showHint(text, seconds) {
    el.hint.textContent = text;
    el.hint.classList.remove('hidden', 'fading');
    hintTimer = seconds;
    hintFade = 0;
    hintVisible = true;
    positionHint();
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

  function tick(dt) {
    if (hintTimer > 0) {
      hintTimer -= dt;
      if (hintTimer <= 0) fadeHint();
    } else if (hintFade > 0) {
      hintFade -= dt;
      if (hintFade <= 0) {
        hintFade = 0;
        el.hint.classList.add('hidden');
        el.hint.classList.remove('fading');
      }
    }
  }

  function updateTitleCareer() {
    if (!el.titleCareer) return;
    const st = RS.Save.data.stats;
    const total = RS.Skills ? RS.Skills.totalLevel() : 5;
    if (!st.raids) el.titleCareer.textContent = 'TOTAL LEVEL ' + total + '  ·  NO RAIDS LOGGED';
    else el.titleCareer.textContent = 'TOTAL LEVEL ' + total + '  ·  RAIDS ' + st.raids + '  ·  EXTRACTIONS ' + st.extractions + '  ·  KIA ' + st.kia + '  ·  KILLS ' + st.kills;
  }

  function showResult(outcome, raid, saveData, summary, xpSummary) {
    const extracted = outcome === 'extracted';
    const killed = outcome === 'killed';
    const val = summary ? RS.Items.fmtValue(summary.value) : '$0';
    const cnt = summary ? String(summary.count) : '0';
    el.resultCard.classList.toggle('mia', !extracted);
    el.resultCard.classList.toggle('kia', killed);
    el.resultCard.classList.toggle('extracted', extracted);
    el.resultKicker.textContent = extracted ? 'EXTRACTION COMPLETE' : (killed ? 'OPERATOR DOWN' : 'SIGNAL LOST');
    el.resultTitle.textContent = extracted ? 'EXTRACTED' : (killed ? 'KILLED IN ACTION' : 'MISSING IN ACTION');
    el.resultSub.textContent = extracted
      ? 'You held the zone and made it out. ' + val + ' in gear and loot is secured in your stash.'
      : (killed
        ? 'You were killed in action. ' + val + ' in gear and loot is lost to Sector 07. Skill XP earned is kept.'
        : 'The raid timer hit zero before you reached an extraction zone. ' + val + ' in gear and loot is lost to Sector 07. Skill XP earned is kept.');

    const st = saveData.stats;
    const stats = [
      ['Time in raid', U.fmtTime(raid.elapsed), ''],
      ['Hostiles down', String(raid.kills || 0), (raid.kills || 0) > 0 ? 'accent' : ''],
      [extracted ? 'Haul secured' : 'Gear lost', val, extracted ? 'accent' : 'danger'],
      [extracted ? 'Items banked' : 'Loot lost', cnt, ''],
      ['Extraction point', extracted && raid.zone ? raid.zone.name : 'None', extracted ? 'accent' : ''],
      ['Time remaining', U.fmtTime(raid.timeLeft), extracted ? 'accent' : 'danger'],
      ['Distance traveled', Math.round(raid.distanceMeters()) + ' m', ''],
      ['Raids logged', String(st.raids), ''],
    ];
    let html = '';
    for (let i = 0; i < stats.length; i++) {
      html += '<div class="stat"><div class="stat-label">' + stats[i][0] + '</div>' +
        '<div class="stat-value ' + stats[i][2] + '">' + stats[i][1] + '</div></div>';
    }
    el.resultStats.innerHTML = html;

    if (el.resultXp) {
      if (xpSummary && xpSummary.rows && xpSummary.rows.length) {
        let xh = '<div class="rx-head"><span>SKILL XP</span><span>' + (extracted ? 'banked for your operator' : 'kept even on death') + '</span></div><div class="rx-list">';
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

  function drawMinimap(raid, player, world, cam, viewW, viewH, time, combat, lootSys) {
    if (!mmCtx || !world || !world.minimap) return;
    const c = mmCtx;
    const s = 1 / 16;
    c.clearRect(0, 0, 200, 152);
    c.drawImage(world.minimap, 0, 0);

    // camera viewport
    c.save();
    c.beginPath();
    c.rect(0, 0, 200, 152);
    c.clip();
    c.strokeStyle = 'rgba(215,232,248,0.20)';
    c.lineWidth = 1;
    c.strokeRect(cam.x * s - viewW * s / 2, cam.y * s - viewH * s / 2, viewW * s, viewH * s);
    c.restore();

    // extraction zones
    for (let i = 0; i < raid.zones.length; i++) {
      const z = raid.zones[i];
      const px = z.x * s, py = z.y * s;
      const pulse = 0.5 + 0.5 * Math.sin(time * 3 + i * 1.7);
      c.fillStyle = 'rgba(255,138,61,' + (0.22 + 0.28 * pulse).toFixed(3) + ')';
      c.beginPath(); c.arc(px, py, 6.5 + 2 * pulse, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(255,180,115,0.95)';
      c.lineWidth = 1.5;
      c.beginPath(); c.arc(px, py, 4.6, 0, TAU); c.stroke();
      c.fillStyle = '#ff9a52';
      c.beginPath(); c.arc(px, py, 2.2, 0, TAU); c.fill();
    }

    // loot containers (blue = unsearched, amber = loot left, orange dot = drop)
    if (lootSys && lootSys.drawMinimap) lootSys.drawMinimap(c, s);

    // hostiles: dim pips while unaware, pulsing red when alerted
    if (combat && combat.enemies) {
      for (let i = 0; i < combat.enemies.length; i++) {
        const e = combat.enemies[i];
        if (!e.alive) continue;
        const px = e.x * s, py = e.y * s;
        const alerted = e.state === 'combat';
        if (alerted) {
          const pulse = 0.5 + 0.5 * Math.sin(time * 8 + i);
          c.fillStyle = 'rgba(255,93,93,' + (0.35 + 0.35 * pulse).toFixed(3) + ')';
          c.beginPath(); c.arc(px, py, 4.5 + pulse, 0, TAU); c.fill();
          c.fillStyle = '#ff6b5a';
        } else {
          c.fillStyle = 'rgba(255,150,110,0.55)';
        }
        c.beginPath(); c.arc(px, py, alerted ? 2.6 : 1.8, 0, TAU); c.fill();
      }
    }

    // player arrow
    c.save();
    c.translate(player.x * s, player.y * s);
    c.rotate(player.angle);
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(6.8, 0); c.lineTo(-4.4, -4.4); c.lineTo(-2.2, 0); c.lineTo(-4.4, 4.4);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(255,138,61,0.95)';
    c.lineWidth = 1.2;
    c.stroke();
    c.restore();
  }

  function updateHud(raid, player, world, cam, viewW, viewH, time, combat, lootSys) {
    // --- Vitals ---
    const hp = Math.max(0, Math.ceil(player.hp));
    const hpStr = String(hp);
    if (hpStr !== cache.hpVal) {
      el.hpVal.textContent = hpStr;
      cache.hpVal = hpStr;
    }
    const hpFrac = U.clamp(player.hp / Math.max(1, player.maxHp), 0, 1);
    if (Math.abs(hpFrac - cache.hpFrac) > 0.002) {
      el.hpFill.style.transform = 'scaleX(' + hpFrac.toFixed(3) + ')';
      cache.hpFrac = hpFrac;
    }
    const hpState = hpFrac <= 0.25 ? 'critical' : (hpFrac <= 0.5 ? 'low' : '');
    if (hpState !== cache.hpState) {
      el.hpPanel.classList.toggle('low', hpState === 'low');
      el.hpPanel.classList.toggle('critical', hpState === 'critical');
      cache.hpState = hpState;
    }

    // --- Stamina / sprint ---
    if (el.staminaPanel && el.staminaVal && el.staminaFill) {
      const stMax = Math.max(1, player.maxStamina || 100);
      const stVal = Math.max(0, Math.round(player.stamina || 0));
      const stStr = String(stVal);
      if (stStr !== cache.staminaVal) {
        el.staminaVal.textContent = stStr;
        cache.staminaVal = stStr;
      }
      const stFrac = U.clamp((player.stamina || 0) / stMax, 0, 1);
      if (Math.abs(stFrac - cache.staminaFrac) > 0.003) {
        el.staminaFill.style.transform = 'scaleX(' + stFrac.toFixed(3) + ')';
        cache.staminaFrac = stFrac;
      }
      const stState = player.exhausted ? 'exhausted' : (player.sprinting ? 'sprinting' : (stFrac <= 0.25 ? 'low' : ''));
      if (stState !== cache.staminaState) {
        el.staminaPanel.classList.toggle('low', stState === 'low');
        el.staminaPanel.classList.toggle('exhausted', stState === 'exhausted');
        el.staminaPanel.classList.toggle('sprinting', stState === 'sprinting');
        cache.staminaState = stState;
      }
    }
    if (el.sprintBtn) {
      const sKey = player.exhausted ? 'ex' : (player.sprinting ? 'run' : (player.stamina < (player.maxStamina || 100) * 0.2 ? 'low' : ''));
      if (sKey !== cache.sprintBtn) {
        el.sprintBtn.classList.toggle('sprinting', !!player.sprinting);
        el.sprintBtn.classList.toggle('exhausted', !!player.exhausted);
        el.sprintBtn.classList.toggle('low', sKey === 'low');
        cache.sprintBtn = sKey;
      }
    }

    // --- Ammo / reload ---
    const w = player.weapon;
    const def = w.def;
    const wname = String(def.name || '').toUpperCase();
    if (wname !== cache.weaponName) {
      el.weaponName.textContent = wname;
      cache.weaponName = wname;
    }
    const ammoStr = w.mag + ' / ' + w.reserve;
    if (ammoStr !== cache.ammoVal) {
      el.ammoVal.textContent = ammoStr;
      cache.ammoVal = ammoStr;
    }
    const ammoFrac = w.mag / Math.max(1, def.magSize);
    if (Math.abs(ammoFrac - cache.ammoFrac) > 0.002) {
      el.ammoFill.style.transform = 'scaleX(' + ammoFrac.toFixed(3) + ')';
      cache.ammoFrac = ammoFrac;
    }
    const ammoState = w.reloading ? 'reloading' : (w.mag === 0 ? 'empty' : (w.mag <= def.magSize * 0.25 ? 'low' : ''));
    if (ammoState !== cache.ammoState) {
      el.ammoPanel.classList.toggle('empty', ammoState === 'empty' || ammoState === 'reloading');
      el.ammoPanel.classList.toggle('low', ammoState === 'low');
      el.ammoPanel.classList.toggle('reloading', w.reloading);
      cache.ammoState = ammoState;
    }
    const reloading = w.reloading;
    if (reloading !== cache.reloading) {
      el.reloadNote.classList.toggle('hidden', !reloading);
      if (el.reloadBtn) el.reloadBtn.classList.toggle('hidden', reloading || w.mag >= def.magSize || w.reserve <= 0);
      cache.reloading = reloading;
    }
    if (el.reloadBtn) {
      const canReload = !w.reloading && w.mag < def.magSize && w.reserve > 0 && player.alive;
      if (canReload !== cache.reloadBtn) {
        el.reloadBtn.classList.toggle('hidden', !canReload);
        cache.reloadBtn = canReload;
      }
    }
    if (reloading) {
      const rf = Math.round(U.clamp(w.reloadT / def.reloadTime, 0, 1) * 50) / 50;
      if (rf !== cache.reloadFrac) {
        el.ammoFill.style.transform = 'scaleX(' + rf.toFixed(3) + ')';
        el.ammoFill.style.opacity = '0.55';
        cache.reloadFrac = rf;
        cache.ammoFrac = -1; // force refresh after reload
      }
    } else if (cache.reloadFrac !== -1) {
      el.ammoFill.style.opacity = '';
      cache.reloadFrac = -1;
      cache.ammoFrac = -1;
    }

    // --- Timer ---
    // Timer
    const tl = Math.max(0, raid.timeLeft);
    const ts = U.fmtTime(tl);
    if (ts !== cache.time) {
      el.timerTime.textContent = ts;
      cache.time = ts;
    }
    el.timerFill.style.transform = 'scaleX(' + U.clamp(tl / raid.duration, 0, 1).toFixed(4) + ')';
    const danger = tl <= 15;
    const warn = tl <= 60 && !danger;
    if (warn !== cache.warn) { el.timerPanel.classList.toggle('warn', warn); cache.warn = warn; }
    if (danger !== cache.danger) { el.timerPanel.classList.toggle('danger', danger); cache.danger = danger; }

    // Zones
    let nearestIdx = 0, nearestD = Infinity;
    for (let i = 0; i < raid.zones.length; i++) {
      const z = raid.zones[i];
      const d = Math.hypot(z.x - player.x, z.y - player.y);
      if (d < nearestD) { nearestD = d; nearestIdx = i; }
    }
    for (let i = 0; i < raid.zones.length; i++) {
      const z = raid.zones[i];
      const r = zoneRows[i];
      if (!r) continue;
      const d = Math.hypot(z.x - player.x, z.y - player.y);
      const dm = Math.max(0, Math.round((d - z.radius) * CFG.metersPerPx));
      const ds = dm + 'm';
      if (ds !== r.lastDist) { r.dist.textContent = ds; r.lastDist = ds; }
      const deg = Math.round(Math.atan2(z.y - player.y, z.x - player.x) * 180 / Math.PI);
      if (deg !== r.lastRot) { r.arrow.style.transform = 'rotate(' + deg + 'deg)'; r.lastRot = deg; }
      const cls = 'zone-row' + (raid.activeZone === z ? ' active' : (i === nearestIdx ? ' nearest' : ''));
      if (cls !== r.lastCls) { r.row.className = cls; r.lastCls = cls; }
    }
    if (el.zoneToggleVal && zoneRows.length) {
      const ni = Math.max(0, Math.min(zoneRows.length - 1, nearestIdx));
      const nr = zoneRows[ni];
      const nz = raid.zones[ni];
      if (nz && nr) {
        const label = nz.code + ' ' + nr.lastDist;
        if (label !== cache.zoneToggle) {
          el.zoneToggleVal.textContent = label;
          cache.zoneToggle = label;
        }
      }
    }

    // Extraction prompt
    const az = raid.activeZone;
    if (az && (az.inside || az.progress > 0.02)) {
      if (cache.promptShown !== true) {
        el.prompt.classList.remove('hidden');
        cache.promptShown = true;
        dismissHint();
      }
      const zoneLabel = az.name.toUpperCase();
      if (cache.promptZone !== zoneLabel) {
        el.epZone.textContent = zoneLabel;
        cache.promptZone = zoneLabel;
      }
      const remain = Math.max(0, CFG.extractTime - az.progress);
      const tstr = remain.toFixed(1) + 's';
      if (tstr !== cache.promptTime) {
        el.epTime.textContent = tstr;
        cache.promptTime = tstr;
      }
      const frac = Math.min(1, az.progress / CFG.extractTime);
      el.epFill.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
    } else if (cache.promptShown !== false) {
      el.prompt.classList.add('hidden');
      cache.promptShown = false;
    }

    const extractingNow = !!(az && (az.inside || az.progress > 0.02));

    // --- Backpack widget ---
    if (lootSys && lootSys.inv && el.pack) {
      const inv = lootSys.inv;
      const valStr = RS.Items.fmtValue(inv.carriedValue());
      if (valStr !== cache.packVal) {
        el.packValue.textContent = valStr;
        cache.packVal = valStr;
        el.pack.classList.toggle('carrying', inv.carriedValue() > 0);
      }
      const slotsStr = inv.slotsUsed() + '/' + inv.slots;
      if (slotsStr !== cache.packSlots) {
        el.packSlots.textContent = slotsStr;
        cache.packSlots = slotsStr;
      }
      const weightStr = RS.Items.fmtWeight(inv.weight()) + ' / ' + inv.maxWeight + ' kg';
      if (weightStr !== cache.packWeight) {
        el.packWeight.textContent = weightStr;
        cache.packWeight = weightStr;
      }
      const frac = U.clamp(inv.weight() / inv.maxWeight, 0, 1);
      const q = Math.round(frac * 100) / 100;
      if (q !== cache.packFill) {
        el.packFill.style.transform = 'scaleX(' + q.toFixed(3) + ')';
        cache.packFill = q;
      }
      const full = inv.slotsUsed() >= inv.slots || inv.weight() >= inv.maxWeight - 0.001;
      if (full !== cache.packFull) {
        el.pack.classList.toggle('full', full);
        cache.packFull = full;
      }
    }

    // --- Container interaction prompt / touch buttons ---
    if (lootSys) {
      const searching = lootSys.search;
      const near = lootSys.near;
      const showPrompt = !!(player.alive && !extractingNow && (searching || near));
      let ipKey = '';
      if (showPrompt) {
        if (searching) {
          const frac = U.clamp(searching.t / searching.time, 0, 1);
          ipKey = 's|' + searching.c.name + '|' + Math.round(frac * 50);
        } else {
          ipKey = 'n|' + near.name + '|' + near.state;
        }
      }
      if (ipKey !== cache.ipKey) {
        cache.ipKey = ipKey;
        if (!ipKey) {
          el.interactPrompt.classList.add('hidden');
        } else {
          el.interactPrompt.classList.remove('hidden');
          if (searching) {
            el.interactPrompt.classList.add('searching');
            el.ipLabel.textContent = (searching.c.prog || 'SEARCHING') + ' ' + searching.c.name.toUpperCase();
            const frac = U.clamp(searching.t / searching.time, 0, 1);
            el.ipFill.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
            cache.ipFill = frac;
          } else {
            el.interactPrompt.classList.remove('searching');
            const nearVerb = near.isNode ? near.verb : (near.state === 'opened' ? 'LOOT' : 'SEARCH');
            el.ipLabel.textContent = nearVerb + ' ' + near.name.toUpperCase();
            el.ipFill.style.transform = 'scaleX(0)';
            cache.ipFill = 0;
          }
        }
      } else if (ipKey && searching) {
        const frac = U.clamp(searching.t / searching.time, 0, 1);
        if (Math.abs(frac - cache.ipFill) > 0.015) {
          el.ipFill.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
          cache.ipFill = frac;
        }
      }

      // Touch interact button
      if (el.interactBtn) {
        const btnKey = showPrompt ? (searching ? 's|' + searching.c.name : 'n|' + near.name + '|' + near.state) : '';
        if (btnKey !== cache.interactBtnKey) {
          cache.interactBtnKey = btnKey;
          el.interactBtn.classList.toggle('hidden', !btnKey);
          el.interactBtn.classList.toggle('searching', !!(btnKey && searching));
          if (btnKey) {
            if (searching) el.interactLabel.textContent = 'CANCEL';
            else if (near.isNode) el.interactLabel.textContent = near.verb;
            else if (near.state === 'opened') el.interactLabel.textContent = 'LOOT';
            else el.interactLabel.textContent = 'SEARCH';
          }
        }
        if (searching) {
          const frac = U.clamp(searching.t / searching.time, 0, 1);
          const pq = Math.round(frac * 40) / 40;
          if (pq !== cache.interactProg) {
            el.interactBtn.style.setProperty('--prog', pq.toFixed(3));
            cache.interactProg = pq;
          }
        } else if (cache.interactProg !== -1) {
          el.interactBtn.style.setProperty('--prog', '0');
          cache.interactProg = -1;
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
          if (canHeal) el.healCount.textContent = String(stock);
        }
      }
    }

    drawMinimap(raid, player, world, cam, viewW, viewH, time, combat, lootSys);
  }

  RS.UI = {
    init,
    resetCache,
    showScreen,
    showHint,
    tick,
    updateTitleCareer,
    showResult,
    updateHud,
    collectObstacles,
    obstacles,
    getObstacleCount: function () { return obstacleCount; },
    safeInsets: safeInsets,
    dismissHint,
    closeZones: function () { setZonesExpanded(false); },
    updateLayout: updateLayout,
    getTouchLayout: function () { return touchLayout; },
    positionHint: positionHint,
    el: el,
  };
})();

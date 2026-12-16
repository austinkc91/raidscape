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
  const cache = {
    time: '', warn: null, danger: null,
    promptShown: null, promptZone: '', promptTime: '',
  };

  function init() {
    el.title = document.getElementById('title');
    el.hud = document.getElementById('hud');
    el.deploy = document.getElementById('deploy');
    el.titleCareer = document.getElementById('title-career');
    el.timerPanel = document.getElementById('hud-timer-panel');
    el.timerTime = document.getElementById('hud-timer-time');
    el.timerFill = document.getElementById('hud-timer-fill');
    el.minimap = document.getElementById('minimap');
    el.zoneList = document.getElementById('zone-list');
    el.prompt = document.getElementById('extract-prompt');
    el.epZone = document.getElementById('ep-zone');
    el.epTime = document.getElementById('ep-time');
    el.epFill = document.getElementById('ep-fill');
    el.hint = document.getElementById('hint');
    el.result = document.getElementById('result');
    el.resultCard = document.getElementById('result-card');
    el.resultKicker = document.getElementById('result-kicker');
    el.resultTitle = document.getElementById('result-title');
    el.resultSub = document.getElementById('result-sub');
    el.resultStats = document.getElementById('result-stats');
    el.resultReturn = document.getElementById('result-return');
    el.resultRedeploy = document.getElementById('result-redeploy');

    mmCtx = el.minimap ? el.minimap.getContext('2d') : null;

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

  function resetCache() {
    cache.time = '';
    cache.warn = null;
    cache.danger = null;
    cache.promptShown = null;
    cache.promptZone = '';
    cache.promptTime = '';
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
    el.hud.classList.toggle('hidden', name !== 'raid');
    el.hud.setAttribute('aria-hidden', name !== 'raid');
    el.result.classList.toggle('hidden', name !== 'result');
    el.result.setAttribute('aria-hidden', name !== 'result');
    if (name !== 'raid') {
      el.hint.classList.add('hidden');
      hintTimer = 0;
    }
  }

  function showHint(text, seconds) {
    el.hint.textContent = text;
    el.hint.classList.remove('hidden');
    hintTimer = seconds;
  }

  function tick(dt) {
    if (hintTimer > 0) {
      hintTimer -= dt;
      if (hintTimer <= 0) el.hint.classList.add('hidden');
    }
  }

  function updateTitleCareer() {
    if (!el.titleCareer) return;
    const st = RS.Save.data.stats;
    if (!st.raids) el.titleCareer.textContent = 'NO RAIDS LOGGED';
    else el.titleCareer.textContent = 'RAIDS ' + st.raids + '  ·  EXTRACTIONS ' + st.extractions + '  ·  MIA ' + st.mia;
  }

  function showResult(outcome, raid, saveData) {
    const extracted = outcome === 'extracted';
    el.resultCard.classList.toggle('mia', !extracted);
    el.resultCard.classList.toggle('extracted', extracted);
    el.resultKicker.textContent = extracted ? 'EXTRACTION COMPLETE' : 'SIGNAL LOST';
    el.resultTitle.textContent = extracted ? 'EXTRACTED' : 'MISSING IN ACTION';
    el.resultSub.textContent = extracted
      ? 'You held the zone and made it out. Your haul is secured in the stash.'
      : 'The raid timer hit zero before you reached an extraction zone. Your gear is lost to Sector 07.';

    const st = saveData.stats;
    const stats = [
      ['Time in raid', U.fmtTime(raid.elapsed), ''],
      ['Time remaining', U.fmtTime(raid.timeLeft), extracted ? 'accent' : 'danger'],
      ['Distance traveled', Math.round(raid.distanceMeters()) + ' m', ''],
      ['Extraction point', extracted && raid.zone ? raid.zone.name : 'None', extracted ? 'accent' : ''],
      ['Raids logged', String(st.raids), ''],
      ['Extractions', String(st.extractions), 'accent'],
    ];
    let html = '';
    for (let i = 0; i < stats.length; i++) {
      html += '<div class="stat"><div class="stat-label">' + stats[i][0] + '</div>' +
        '<div class="stat-value ' + stats[i][2] + '">' + stats[i][1] + '</div></div>';
    }
    el.resultStats.innerHTML = html;
  }

  function drawMinimap(raid, player, world, cam, viewW, viewH, time) {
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

  function updateHud(raid, player, world, cam, viewW, viewH, time) {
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

    // Extraction prompt
    const az = raid.activeZone;
    if (az && (az.inside || az.progress > 0.02)) {
      if (cache.promptShown !== true) {
        el.prompt.classList.remove('hidden');
        cache.promptShown = true;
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

    drawMinimap(raid, player, world, cam, viewW, viewH, time);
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
    el: el,
  };
})();

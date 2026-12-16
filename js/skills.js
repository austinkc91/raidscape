// Raidscape — RuneScape-style skills: XP curve, unlocks, effect getters, XP popups and level-up banners.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;

  const MAX_LEVEL = 99;
  const ORDER = RS.SKILL_ORDER = ['combat', 'scavenging', 'salvaging', 'crafting', 'endurance'];

  // Classic RuneScape XP curve: sum of floor(n + 300 * 2^(n/7)) for n=1..level-1, divided by 4.
  // Level 2 = 83 XP, level 10 = 1,154, level 50 = 101,333, level 99 = 13,034,431 — fast early, slow late.
  const XP_TABLE = new Array(MAX_LEVEL + 1);
  XP_TABLE[1] = 0;
  let xpAcc = 0;
  for (let l = 2; l <= MAX_LEVEL; l++) {
    const n = l - 1;
    xpAcc += Math.floor(n + 300 * Math.pow(2, n / 7));
    XP_TABLE[l] = Math.floor(xpAcc / 4);
  }
  RS.XP_TABLE = XP_TABLE;

  // Every unlock carries the absolute effect values that apply from that level on.
  // `entryFor(id, level)` picks the highest unlocked entry, so effects change at
  // exactly the levels listed in the Skills panel.
  RS.SKILLS = {
    combat: {
      name: 'Combat', icon: 'skill_combat', color: '#ff8a3d',
      desc: 'XP from damage dealt and hostiles killed.',
      unlocks: [
        { level: 1,  name: 'Operator',     text: 'Base aim spread',                     spreadMul: 1.00, hp: 0 },
        { level: 5,  name: 'Marksman I',   text: 'Aim spread −10%',                     spreadMul: 0.90, hp: 0 },
        { level: 10, name: 'Veteran I',    text: '+15 max HP',                          spreadMul: 0.90, hp: 15 },
        { level: 20, name: 'Marksman II',  text: 'Aim spread −20%',                     spreadMul: 0.80, hp: 15 },
        { level: 30, name: 'Veteran II',   text: '+30 max HP',                          spreadMul: 0.80, hp: 30 },
        { level: 45, name: 'Marksman III', text: 'Aim spread −30%',                     spreadMul: 0.70, hp: 30 },
        { level: 60, name: 'Veteran III',  text: '+45 max HP',                          spreadMul: 0.70, hp: 45 },
        { level: 80, name: 'Marksman IV',  text: 'Aim spread −40%',                     spreadMul: 0.60, hp: 45 },
        { level: 99, name: 'Legend',       text: '+75 max HP · aim spread −50%',        spreadMul: 0.50, hp: 75 },
      ],
    },
    scavenging: {
      name: 'Scavenging', icon: 'skill_scavenging', color: '#ffd166',
      desc: 'XP from searching containers and salvage piles.',
      unlocks: [
        { level: 1,  name: 'Scavenger',      text: 'Search containers for XP',        searchMul: 1.00, rare: 1.0, epic: 1.0, legendary: 1.0 },
        { level: 5,  name: 'Quick Hands I',  text: 'Search 15% faster',               searchMul: 0.85, rare: 1.0, epic: 1.0, legendary: 1.0 },
        { level: 10, name: 'Keen Eye I',     text: 'Better rarity rolls',             searchMul: 0.85, rare: 1.4, epic: 1.5, legendary: 1.6 },
        { level: 20, name: 'Quick Hands II', text: 'Search 30% faster',               searchMul: 0.70, rare: 1.4, epic: 1.5, legendary: 1.6 },
        { level: 35, name: 'Keen Eye II',    text: 'Much better rarity rolls',        searchMul: 0.70, rare: 1.8, epic: 2.0, legendary: 2.2 },
        { level: 50, name: 'Quick Hands III',text: 'Search 45% faster',               searchMul: 0.55, rare: 1.8, epic: 2.0, legendary: 2.2 },
        { level: 65, name: 'Keen Eye III',   text: 'Elite rarity rolls',              searchMul: 0.55, rare: 2.2, epic: 2.6, legendary: 3.0 },
        { level: 80, name: 'Quick Hands IV', text: 'Search 58% faster',               searchMul: 0.42, rare: 2.2, epic: 2.6, legendary: 3.0 },
        { level: 95, name: 'Master Scavenger', text: 'Top-tier rarity rolls',         searchMul: 0.42, rare: 2.6, epic: 3.2, legendary: 3.8 },
      ],
    },
    salvaging: {
      name: 'Salvaging', icon: 'skill_salvaging', color: '#6fe3c1',
      desc: 'XP from harvesting ore deposits and scrap heaps.',
      unlocks: [
        { level: 1,  name: 'Salvager',            text: 'Harvest ore and scrap nodes for XP', harvestMul: 1.00, yieldBonus: 0 },
        { level: 5,  name: 'Sharp Tools',         text: 'Harvest 15% faster',                  harvestMul: 0.85, yieldBonus: 0 },
        { level: 10, name: 'Efficient Extraction',text: '+1 yield from every node',            harvestMul: 0.85, yieldBonus: 1 },
        { level: 20, name: 'Power Tools I',       text: 'Harvest 30% faster',                  harvestMul: 0.70, yieldBonus: 1 },
        { level: 30, name: 'Deep Cut',            text: '+2 yield from every node',            harvestMul: 0.70, yieldBonus: 2 },
        { level: 45, name: 'Power Tools II',      text: 'Harvest 45% faster',                  harvestMul: 0.55, yieldBonus: 2 },
        { level: 60, name: 'Industrial Salvage',  text: '+3 yield from every node',            harvestMul: 0.55, yieldBonus: 3 },
        { level: 75, name: 'Power Tools III',     text: 'Harvest 58% faster',                  harvestMul: 0.42, yieldBonus: 3 },
        { level: 90, name: 'Master Salvager',     text: '+5 yield from every node',            harvestMul: 0.42, yieldBonus: 5 },
      ],
    },
    crafting: {
      name: 'Crafting', icon: 'skill_crafting', color: '#c9a4ff',
      desc: 'XP from crafting gear at the base bench.',
      unlocks: [
        { level: 1,  name: 'Apprentice',         text: 'Basic ammo, components, meds and vests' },
        { level: 10, name: 'Tinkerer',           text: 'Early weapons, rigs and sidearm upgrades' },
        { level: 25, name: 'Engineer',           text: 'Advanced weapons, armor plates and upgrades' },
        { level: 40, name: 'Fabricator',         text: 'Epic gear: exo-frames, marksman rifles and Mk II upgrades' },
        { level: 60, name: 'Master Fabricator',  text: 'Legendary gear: warframes, repeaters and arc lances' },
        { level: 99, name: 'Grandmaster',        text: 'Every recipe mastered at the bench' },
      ],
    },
    endurance: {
      name: 'Endurance', icon: 'skill_endurance', color: '#7fc8ff',
      desc: 'XP from distance travelled and extracting.',
      unlocks: [
        { level: 1,  name: 'Runner',        text: 'Hold Shift to sprint (uses stamina)',          maxStamina: 100, regen: 13, sprintMul: 1.45, drain: 16 },
        { level: 10, name: 'Runner I',      text: '+20 stamina',                                   maxStamina: 120, regen: 15, sprintMul: 1.45, drain: 16 },
        { level: 20, name: 'Sprinter',      text: 'Sprint 7% faster',                              maxStamina: 120, regen: 15, sprintMul: 1.55, drain: 16 },
        { level: 30, name: 'Runner II',     text: '+50 stamina',                                   maxStamina: 150, regen: 17, sprintMul: 1.55, drain: 16 },
        { level: 45, name: 'Second Wind',   text: 'Stamina drains 20% slower while sprinting',    maxStamina: 150, regen: 17, sprintMul: 1.55, drain: 13 },
        { level: 60, name: 'Runner III',    text: '+90 stamina · faster regen',                    maxStamina: 190, regen: 20, sprintMul: 1.55, drain: 13 },
        { level: 75, name: 'Sprint Master', text: 'Sprint 16% faster',                             maxStamina: 190, regen: 20, sprintMul: 1.68, drain: 13 },
        { level: 90, name: 'Iron Lungs',    text: '+140 stamina · huge regen · slower drain',      maxStamina: 240, regen: 24, sprintMul: 1.68, drain: 10 },
      ],
    },
  };

  // XP tuning (also handy for tuning / tests).
  const TUNING = {
    combatXpPerDamage: 2,
    combatKillXpPerTier: 20,
    scavengeXpBase: 12,
    scavengeXpPerTier: 8,
    dropXpBase: 8,
    dropXpPerTier: 5,
    salvageXpPerItem: 4,
    enduranceXpPerMeter: 0.5,
    enduranceExtractXp: 150,
  };

  // ------------------------------------------------------------ lookups
  function data() {
    return RS.Save && RS.Save.data ? RS.Save.data.skills : null;
  }

  function xpOf(id) {
    const d = data();
    const s = d && d[id];
    return (s && typeof s.xp === 'number' && isFinite(s.xp) && s.xp > 0) ? s.xp : 0;
  }

  function levelFromXp(xp) {
    for (let l = MAX_LEVEL; l >= 1; l--) {
      if (xp >= XP_TABLE[l]) return l;
    }
    return 1;
  }

  function entryFor(id, level) {
    const list = RS.SKILLS[id].unlocks;
    let e = list[0];
    for (let i = 0; i < list.length; i++) {
      if (list[i].level <= level) e = list[i];
      else break;
    }
    return e;
  }

  function unlockForLevel(id, level) {
    const list = RS.SKILLS[id].unlocks;
    for (let i = 0; i < list.length; i++) {
      if (list[i].level === level) return list[i];
    }
    return null;
  }

  function nextUnlockFor(id, level) {
    const list = RS.SKILLS[id].unlocks;
    for (let i = 0; i < list.length; i++) {
      if (list[i].level > level) return list[i];
    }
    return null;
  }

  function levelOf(id) { return levelFromXp(xpOf(id)); }

  function fmtXp(n) {
    const v = Math.max(0, Math.floor(n || 0));
    return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function info(id) {
    const def = RS.SKILLS[id];
    const xp = xpOf(id);
    const level = levelFromXp(xp);
    const maxed = level >= MAX_LEVEL;
    const curBase = XP_TABLE[level];
    const xpForNext = maxed ? curBase : XP_TABLE[level + 1];
    const xpInto = Math.max(0, xp - curBase);
    const xpNeed = maxed ? 0 : xpForNext - curBase;
    const pct = maxed ? 1 : U.clamp(xpInto / Math.max(1, xpNeed), 0, 1);
    return {
      id, name: def.name, icon: def.icon, color: def.color, desc: def.desc,
      level, xp, maxed, xpForNext, xpInto, xpNeed, pct,
      current: entryFor(id, level),
      nextUnlock: nextUnlockFor(id, level),
    };
  }

  function list() {
    const out = [];
    for (let i = 0; i < ORDER.length; i++) out.push(info(ORDER[i]));
    return out;
  }

  function totalLevel() {
    let t = 0;
    for (let i = 0; i < ORDER.length; i++) t += levelOf(ORDER[i]);
    return t;
  }

  // ------------------------------------------------------------ effects
  function combatHpBonus() { return entryFor('combat', levelOf('combat')).hp; }
  function combatSpreadMul() { return entryFor('combat', levelOf('combat')).spreadMul; }
  function scavengeSpeedMul() { return entryFor('scavenging', levelOf('scavenging')).searchMul; }
  function harvestSpeedMul() { return entryFor('salvaging', levelOf('salvaging')).harvestMul; }
  function harvestYieldBonus() { return entryFor('salvaging', levelOf('salvaging')).yieldBonus; }
  function enduranceStats() {
    const e = entryFor('endurance', levelOf('endurance'));
    return { maxStamina: e.maxStamina, regen: e.regen, sprintMul: e.sprintMul, drain: e.drain };
  }

  function rarityWeightMul(itemId) {
    const def = RS.ITEMS && RS.ITEMS[itemId];
    if (!def) return 1;
    const r = def.rarity;
    if (r === 'common') return 1;
    const e = entryFor('scavenging', levelOf('scavenging'));
    if (r === 'uncommon') return 1 + (e.rare - 1) * 0.4;
    if (r === 'rare') return e.rare;
    if (r === 'epic') return e.epic;
    if (r === 'legendary') return e.legendary;
    return 1;
  }

  // ------------------------------------------------------------ runtime state
  const el = {};
  const pending = {};
  let pendingTimer = 0;
  let pendingSeq = 0;
  const levelQueue = [];
  let bannerActive = false;
  let bannerTimer = 0;
  let bannerOut = false;
  let dirty = false;
  let saveT = 0;
  let session = { active: false, xp: {}, levels: [] };

  function init() {
    el.banner = document.getElementById('levelup-banner');
    el.bannerIco = document.getElementById('lu-ico');
    el.bannerTitle = document.getElementById('lu-title');
    el.bannerSub = document.getElementById('lu-sub');
    el.xpLayer = document.getElementById('xp-layer');
  }

  function addXp(id, amount, opts) {
    if (!RS.SKILLS[id] || !(amount > 0) || !isFinite(amount)) return 0;
    const d = data();
    if (!d) return 0;
    if (!d[id] || typeof d[id] !== 'object') d[id] = { xp: 0 };
    const before = levelFromXp(d[id].xp);
    const maxXp = XP_TABLE[MAX_LEVEL];
    const nxp = Math.min(maxXp, d[id].xp + amount);
    d[id].xp = Math.round(nxp * 10) / 10;
    const after = levelFromXp(d[id].xp);

    pending[id] = (pending[id] || 0) + amount;
    if (pendingTimer <= 0) pendingTimer = 0.26;
    dirty = true;

    if (session.active) {
      session.xp[id] = (session.xp[id] || 0) + amount;
    }
    if (after > before) {
      for (let lv = before + 1; lv <= after; lv++) {
        const ev = { id: id, level: lv, unlock: unlockForLevel(id, lv), next: nextUnlockFor(id, lv) };
        levelQueue.push(ev);
        if (session.active) session.levels.push(ev);
      }
      if (RS.Save && RS.Save.save) { RS.Save.save(); dirty = false; saveT = 0; }
    }
    return after - before;
  }

  function spawnPopup(id, amount, ctx, idx) {
    if (!el.xpLayer) return;
    const def = RS.SKILLS[id];
    const shown = Math.max(1, Math.round(amount));
    let sx = (ctx && ctx.W ? ctx.W : window.innerWidth) / 2;
    let sy = (ctx && ctx.H ? ctx.H : window.innerHeight) / 2;
    if (ctx && ctx.player && ctx.camera) {
      sx = ctx.W / 2 + (ctx.player.x - ctx.camera.x - ctx.camera.shakeX);
      sy = ctx.H / 2 + (ctx.player.y - ctx.camera.y - ctx.camera.shakeY) - 46;
    }
    sx += (Math.random() - 0.5) * 26;
    sy -= idx * 23 + Math.random() * 6;
    const W = (ctx && ctx.W) || window.innerWidth;
    const H = (ctx && ctx.H) || window.innerHeight;
    sx = U.clamp(sx, 78, Math.max(78, W - 78));
    sy = U.clamp(sy, 96, Math.max(96, H - 110));

    const div = document.createElement('div');
    div.className = 'xp-pop';
    div.style.left = Math.round(sx) + 'px';
    div.style.top = Math.round(sy) + 'px';
    div.style.setProperty('--sc', def.color);
    div.innerHTML = '<span class="xp-ico">' + RS.Icons.svg(def.icon) + '</span><span class="xp-txt">+' + fmtXp(shown) + ' ' + def.name + '</span>';
    el.xpLayer.appendChild(div);
    // Keep the layer bounded even if the game runs for a long time.
    while (el.xpLayer.children.length > 14) el.xpLayer.removeChild(el.xpLayer.firstChild);
    setTimeout(function () {
      if (div.parentNode) div.parentNode.removeChild(div);
    }, 1450);
  }

  function flushPending(ctx) {
    let idx = 0;
    const canShow = !!(ctx && ctx.canPopup && el.xpLayer && RS.Icons);
    for (let i = 0; i < ORDER.length; i++) {
      const id = ORDER[i];
      const amt = pending[id];
      // Endurance XP trickles in continuously; batch it so popups stay readable.
      const threshold = id === 'endurance' ? 15 : 1;
      if (!amt || amt < threshold) continue;
      if (canShow) spawnPopup(id, amt, ctx, idx++);
      pending[id] = 0;
    }
  }

  function hideBanner() {
    if (!el.banner) return;
    el.banner.classList.add('hidden');
    el.banner.classList.remove('out');
    bannerActive = false;
    bannerOut = false;
  }

  function showNextBanner(ctx) {
    if (!el.banner || !levelQueue.length) return;
    const ev = levelQueue.shift();
    const def = RS.SKILLS[ev.id];
    bannerActive = true;
    bannerTimer = 2.7;
    bannerOut = false;
    el.banner.style.setProperty('--sc', def.color);
    el.bannerIco.innerHTML = RS.Icons.svg(def.icon);
    el.bannerTitle.innerHTML = def.name + ' <em>Level ' + ev.level + '</em>';
    let sub = '';
    if (ev.unlock) sub = ev.unlock.name + ' — ' + ev.unlock.text;
    else if (ev.next) sub = 'Next unlock: ' + ev.next.name + ' at Lv ' + ev.next.level + ' — ' + ev.next.text;
    else sub = 'Skill mastered';
    el.bannerSub.textContent = sub;
    el.banner.classList.remove('hidden', 'out');
    // Restart the entrance animation.
    void el.banner.offsetWidth;
    el.banner.classList.remove('out');
    if (RS.Audio && RS.Audio.levelUp) RS.Audio.levelUp();
    if (ctx && ctx.inRaid && ctx.player && ctx.player.alive) {
      if (RS.Render && RS.Render.spawnLevelUpBurst) RS.Render.spawnLevelUpBurst(ctx.player.x, ctx.player.y);
      if (ctx.camera) ctx.camera.addShake(0.22);
    }
  }

  function update(dt, ctx) {
    ctx = ctx || {};
    if (pendingTimer > 0) {
      pendingTimer -= dt;
      if (pendingTimer <= 0) flushPending(ctx);
    }
    if (bannerActive) {
      bannerTimer -= dt;
      if (bannerTimer <= 0.34 && !bannerOut && el.banner) {
        bannerOut = true;
        el.banner.classList.add('out');
      }
      if (bannerTimer <= 0) hideBanner();
    }
    if (!bannerActive && levelQueue.length) showNextBanner(ctx);
    if (dirty) {
      saveT += dt;
      if (saveT >= 1.5) {
        if (RS.Save && RS.Save.save) RS.Save.save();
        dirty = false;
        saveT = 0;
      }
    }
  }

  // ------------------------------------------------------------ raid session summary
  function startSession() {
    session = { active: true, xp: {}, levels: [] };
    for (let i = 0; i < ORDER.length; i++) { pending[ORDER[i]] = 0; }
    pendingTimer = 0;
    levelQueue.length = 0;
    if (el.banner) hideBanner();
    bannerActive = false;
    bannerOut = false;
  }

  function endSession() {
    session.active = false;
    for (let i = 0; i < ORDER.length; i++) pending[ORDER[i]] = 0;
    pendingTimer = 0;
  }

  function sessionSummary() {
    const rows = [];
    let totalXp = 0;
    const leveled = {};
    for (let i = 0; i < session.levels.length; i++) leveled[session.levels[i].id] = true;
    for (let i = 0; i < ORDER.length; i++) {
      const id = ORDER[i];
      const gained = session.xp[id] || 0;
      if (gained < 1) continue;
      const def = RS.SKILLS[id];
      const lv = levelOf(id);
      rows.push({
        id: id, name: def.name, icon: def.icon, color: def.color,
        xp: Math.round(gained), level: lv, leveled: !!leveled[id],
      });
      totalXp += Math.round(gained);
    }
    return { rows: rows, totalXp: totalXp, levels: session.levels.slice() };
  }

  RS.Skills = {
    init,
    update,
    addXp,
    startSession,
    endSession,
    sessionSummary,
    level: levelOf,
    xp: xpOf,
    info,
    list,
    totalLevel,
    fmtXp,
    xpForLevel: function (level) { return XP_TABLE[U.clamp(Math.floor(level), 1, MAX_LEVEL)]; },
    combatHpBonus,
    combatSpreadMul,
    scavengeSpeedMul,
    rarityWeightMul,
    harvestSpeedMul,
    harvestYieldBonus,
    enduranceStats,
    MAX_LEVEL,
    TUNING,
  };
})();

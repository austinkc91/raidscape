// Raidscape — RuneScape-style skills: XP curve, unlocks, effect getters, XP popups and level-up banners.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;

  const MAX_LEVEL = 99;
  const ORDER = RS.SKILL_ORDER = ['magic', 'melee', 'ranged', 'scavenging', 'salvaging', 'runecrafting', 'endurance'];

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
    magic: {
      name: 'Magic', icon: 'skill_magic', color: '#a88cff',
      desc: 'XP from spell damage and kills. Raises mana pool, mana regen and accuracy, and unlocks abilities.',
      unlocks: [
        { level: 1,  name: 'Initiate',        text: 'Base mana pool, regen and spell aim', manaBonus: 0, regenMul: 1.00, spreadMul: 1.00 },
        { level: 3,  name: 'Arcane Adept',    text: 'Arcane Step ability unlocked · mana pool +5 · regen +5%', manaBonus: 5, regenMul: 1.05, spreadMul: 0.95, ability: 'blink' },
        { level: 10, name: 'Frostbinder',     text: 'Frost Nova ability unlocked · mana pool +15 · regen +10%', manaBonus: 15, regenMul: 1.10, spreadMul: 0.90, ability: 'frost_nova' },
        { level: 20, name: 'Stormwarden',     text: 'Meteor ability unlocked · mana pool +30 · regen +15%', manaBonus: 30, regenMul: 1.15, spreadMul: 0.85, ability: 'meteor' },
        { level: 30, name: 'Archmage',        text: 'Chain Lightning ability unlocked · mana pool +50 · regen +25%', manaBonus: 50, regenMul: 1.25, spreadMul: 0.80, ability: 'chain_lightning' },
        { level: 45, name: 'Sorcerer',        text: 'Spell aim spread −30% · mana pool +70 · regen +35%', manaBonus: 70, regenMul: 1.35, spreadMul: 0.70 },
        { level: 60, name: 'High Sorcerer',   text: 'Spell aim spread −40% · mana pool +90 · regen +45%', manaBonus: 90, regenMul: 1.45, spreadMul: 0.60 },
        { level: 80, name: 'Arcane Sovereign',text: 'Spell aim spread −46% · mana pool +120 · regen +55%', manaBonus: 120, regenMul: 1.55, spreadMul: 0.54 },
        { level: 99, name: 'Legend',          text: 'Spell aim spread −52% · mana pool +160 · regen +70%', manaBonus: 160, regenMul: 1.70, spreadMul: 0.48 },
      ],
    },
    melee: {
      name: 'Melee', icon: 'skill_melee', color: '#ff9a5c',
      desc: 'XP from blade damage and kills. Raises melee damage and swing speed.',
      unlocks: [
        { level: 1,  name: 'Blade',         text: 'Base melee swings',                          damageMul: 1.00, swingMul: 1.00 },
        { level: 5,  name: 'Warrior',       text: 'Melee damage +8%',                           damageMul: 1.08, swingMul: 1.00 },
        { level: 10, name: 'Berserker',     text: 'Melee damage +16% · swing speed +5%',        damageMul: 1.16, swingMul: 1.05 },
        { level: 20, name: 'Warlord',       text: 'Melee damage +25% · swing speed +10%',       damageMul: 1.25, swingMul: 1.10 },
        { level: 30, name: 'Swordmaster',   text: 'Melee damage +35% · swing speed +15%',       damageMul: 1.35, swingMul: 1.15 },
        { level: 45, name: 'Battlemaster',  text: 'Melee damage +48% · swing speed +20%',       damageMul: 1.48, swingMul: 1.20 },
        { level: 60, name: 'Champion',      text: 'Melee damage +62% · swing speed +26%',       damageMul: 1.62, swingMul: 1.26 },
        { level: 80, name: 'Blademaster',   text: 'Melee damage +78% · swing speed +32%',       damageMul: 1.78, swingMul: 1.32 },
        { level: 99, name: 'Legend',        text: 'Melee damage +100% · swing speed +40%',      damageMul: 2.00, swingMul: 1.40 },
      ],
    },
    ranged: {
      name: 'Ranged', icon: 'skill_ranged', color: '#6fe3c1',
      desc: 'XP from bow damage and kills. Raises arrow damage and aim accuracy.',
      unlocks: [
        { level: 1,  name: 'Hunter',        text: 'Base bow aim and arrow damage',              damageMul: 1.00, spreadMul: 1.00 },
        { level: 5,  name: 'Marksman',      text: 'Arrow damage +6% · aim spread −5%',          damageMul: 1.06, spreadMul: 0.95 },
        { level: 10, name: 'Hawkeye',       text: 'Arrow damage +13% · aim spread −10%',        damageMul: 1.13, spreadMul: 0.90 },
        { level: 20, name: 'Sharpshooter',  text: 'Arrow damage +21% · aim spread −15%',        damageMul: 1.21, spreadMul: 0.85 },
        { level: 30, name: 'Eagle Eye',     text: 'Arrow damage +31% · aim spread −20%',        damageMul: 1.31, spreadMul: 0.80 },
        { level: 45, name: 'Deadeye',       text: 'Arrow damage +43% · aim spread −30%',        damageMul: 1.43, spreadMul: 0.70 },
        { level: 60, name: 'Master Archer', text: 'Arrow damage +57% · aim spread −38%',        damageMul: 1.57, spreadMul: 0.62 },
        { level: 80, name: 'Stormshot',     text: 'Arrow damage +73% · aim spread −45%',        damageMul: 1.73, spreadMul: 0.55 },
        { level: 99, name: 'Legend',        text: 'Arrow damage +95% · aim spread −50%',        damageMul: 1.95, spreadMul: 0.50 },
      ],
    },
    scavenging: {
      name: 'Scavenging', icon: 'skill_scavenging', color: '#ffd166',
      desc: 'XP from searching chests, sarcophagi and ruined shrines.',
      unlocks: [
        { level: 1,  name: 'Scavenger',       text: 'Search reliquaries for XP',                  searchMul: 1.00, rare: 1.0, epic: 1.0, legendary: 1.0 },
        { level: 5,  name: 'Quick Hands I',   text: 'Search 15% faster',                          searchMul: 0.85, rare: 1.0, epic: 1.0, legendary: 1.0 },
        { level: 10, name: 'Keen Eye I',      text: 'Better rarity rolls',                        searchMul: 0.85, rare: 1.4, epic: 1.5, legendary: 1.6 },
        { level: 20, name: 'Quick Hands II',  text: 'Search 30% faster',                          searchMul: 0.70, rare: 1.4, epic: 1.5, legendary: 1.6 },
        { level: 35, name: 'Keen Eye II',     text: 'Much better rarity rolls',                   searchMul: 0.70, rare: 1.8, epic: 2.0, legendary: 2.2 },
        { level: 50, name: 'Quick Hands III', text: 'Search 45% faster',                          searchMul: 0.55, rare: 1.8, epic: 2.0, legendary: 2.2 },
        { level: 65, name: 'Keen Eye III',    text: 'Elite rarity rolls',                         searchMul: 0.55, rare: 2.2, epic: 2.6, legendary: 3.0 },
        { level: 80, name: 'Quick Hands IV',  text: 'Search 58% faster',                          searchMul: 0.42, rare: 2.2, epic: 2.6, legendary: 3.0 },
        { level: 95, name: 'Master Scavenger',text: 'Top-tier rarity rolls',                      searchMul: 0.42, rare: 2.6, epic: 3.2, legendary: 3.8 },
      ],
    },
    salvaging: {
      name: 'Gathering', icon: 'skill_salvaging', color: '#8fe4b0',
      desc: 'XP from harvesting rune ore veins and ruin rubble.',
      unlocks: [
        { level: 1,  name: 'Harvester',            text: 'Harvest ore veins and rubble for XP',   harvestMul: 1.00, yieldBonus: 0 },
        { level: 5,  name: 'Sure Hands',           text: 'Harvest 15% faster',                    harvestMul: 0.85, yieldBonus: 0 },
        { level: 10, name: 'Efficient Extraction', text: '+1 yield from every node',              harvestMul: 0.85, yieldBonus: 1 },
        { level: 20, name: 'Deep Pick I',          text: 'Harvest 30% faster',                    harvestMul: 0.70, yieldBonus: 1 },
        { level: 30, name: 'Deep Vein',            text: '+2 yield from every node',              harvestMul: 0.70, yieldBonus: 2 },
        { level: 45, name: 'Deep Pick II',         text: 'Harvest 45% faster',                    harvestMul: 0.55, yieldBonus: 2 },
        { level: 60, name: 'Vein Breaker',         text: '+3 yield from every node',              harvestMul: 0.55, yieldBonus: 3 },
        { level: 75, name: 'Deep Pick III',        text: 'Harvest 58% faster',                    harvestMul: 0.42, yieldBonus: 3 },
        { level: 90, name: 'Master Harvester',     text: '+5 yield from every node',              harvestMul: 0.42, yieldBonus: 5 },
      ],
    },
    runecrafting: {
      name: 'Runecrafting', icon: 'skill_runecrafting', color: '#c9a4ff',
      desc: 'XP from crafting runes, gear and weapons at the sanctuary bench.',
      unlocks: [
        { level: 1,  name: 'Apprentice',          text: 'Basic ether, runes, poultices and jerkins' },
        { level: 10, name: 'Runewright I',        text: 'Early staves, hauberks and wand upgrades' },
        { level: 25, name: 'Runewright II',       text: 'Advanced implements, plate and Mk II upgrades' },
        { level: 40, name: 'Archivist',           text: 'Epic gear: aegis, thunder orb and epic upgrades' },
        { level: 60, name: 'Master Runewright',   text: 'Legendary gear: warplate, voidlance and inferno upgrades' },
        { level: 99, name: 'Grandmaster',         text: 'Every recipe mastered at the sanctuary bench' },
      ],
    },
    endurance: {
      name: 'Endurance', icon: 'skill_endurance', color: '#7fc8ff',
      desc: 'XP from distance travelled and extracting. Raises stamina and vitals.',
      unlocks: [
        { level: 1,  name: 'Runner',        text: 'Hold Shift / SPRINT to sprint (uses stamina)',   maxStamina: 100, regen: 13, sprintMul: 1.45, drain: 16, hp: 0 },
        { level: 10, name: 'Runner I',      text: '+20 stamina · +10 vitals',                       maxStamina: 120, regen: 15, sprintMul: 1.45, drain: 16, hp: 10 },
        { level: 20, name: 'Sprinter',      text: 'Sprint 7% faster · +15 vitals',                  maxStamina: 120, regen: 15, sprintMul: 1.55, drain: 16, hp: 15 },
        { level: 30, name: 'Runner II',     text: '+50 stamina · +25 vitals',                       maxStamina: 150, regen: 17, sprintMul: 1.55, drain: 16, hp: 25 },
        { level: 45, name: 'Second Wind',   text: 'Stamina drains 20% slower · +35 vitals',         maxStamina: 150, regen: 17, sprintMul: 1.55, drain: 13, hp: 35 },
        { level: 60, name: 'Runner III',    text: '+90 stamina · faster regen · +50 vitals',        maxStamina: 190, regen: 20, sprintMul: 1.55, drain: 13, hp: 50 },
        { level: 75, name: 'Sprint Master', text: 'Sprint 16% faster · +65 vitals',                maxStamina: 190, regen: 20, sprintMul: 1.68, drain: 13, hp: 65 },
        { level: 90, name: 'Iron Lungs',    text: '+140 stamina · huge regen · slower drain · +80 vitals', maxStamina: 240, regen: 24, sprintMul: 1.68, drain: 10, hp: 80 },
        { level: 99, name: 'Tireless',      text: '+180 stamina · endless wind · +95 vitals',      maxStamina: 280, regen: 27, sprintMul: 1.72, drain: 9, hp: 95 },
      ],
    },
  };

  // XP tuning (also handy for tuning / tests).
  const TUNING = {
    damageXp: 2,
    killXpPerTier: 20,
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
  function magicStats() {
    const e = entryFor('magic', levelOf('magic'));
    return { manaBonus: e.manaBonus, regenMul: e.regenMul, spreadMul: e.spreadMul };
  }
  function magicManaBonus() { return magicStats().manaBonus; }
  function magicRegenMul() { return magicStats().regenMul; }
  function magicSpreadMul() { return magicStats().spreadMul; }
  function meleeStats() {
    const e = entryFor('melee', levelOf('melee'));
    return { damageMul: e.damageMul, swingMul: e.swingMul };
  }
  function rangedStats() {
    const e = entryFor('ranged', levelOf('ranged'));
    return { damageMul: e.damageMul, spreadMul: e.spreadMul };
  }
  function scavengeSpeedMul() { return entryFor('scavenging', levelOf('scavenging')).searchMul; }
  function harvestSpeedMul() { return entryFor('salvaging', levelOf('salvaging')).harvestMul; }
  function harvestYieldBonus() { return entryFor('salvaging', levelOf('salvaging')).yieldBonus; }
  function enduranceStats() {
    const e = entryFor('endurance', levelOf('endurance'));
    return { maxStamina: e.maxStamina, regen: e.regen, sprintMul: e.sprintMul, drain: e.drain, hpBonus: e.hp || 0 };
  }
  function abilityUnlocked(id) {
    for (let i = 0; i < RS.ABILITIES.length; i++) {
      const a = RS.ABILITIES[i];
      if (a.id === id) return levelOf('magic') >= a.unlockLevel;
    }
    return false;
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
    magicStats,
    magicManaBonus,
    magicRegenMul,
    magicSpreadMul,
    meleeStats,
    rangedStats,
    scavengeSpeedMul,
    rarityWeightMul,
    harvestSpeedMul,
    harvestYieldBonus,
    enduranceStats,
    abilityUnlocked,
    MAX_LEVEL,
    TUNING,
  };
})();

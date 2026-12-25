// Raidscape — Combat Pets & Hireable Mercenaries (18-pets-followers).
// Self-contained module: roster catalog, save persistence, combat AI, abilities,
// leveling, 3-tier gear upgrades, raid death & Home Base revival, touch/desktop
// stance commands (Follow / Attack / Guard), Three.js r149 3D rigs, and 2D HUD.
(function () {
  const RS = (window.RS = window.RS || {});
  const U = RS.U || {
    clamp: function (v, a, b) { return v < a ? a : (v > b ? b : v); },
    angleDiff: function (a, b) {
      let d = (b - a) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      return d;
    },
    damp: function (a, b, l, dt) { return a + (b - a) * (1 - Math.exp(-l * dt)); },
  };
  const TAU = Math.PI * 2;
  const MAX_LEVEL = 30;
  const MAX_UPGRADE = 5;

  // ------------------------------------------------------------------ catalog
  const ROSTER = [
    // Tameable / Summoned Pets
    {
      id: 'wolf',
      type: 'pet',
      name: 'Timber Wolf',
      title: 'Tameable Beast',
      role: 'Skirmisher',
      style: 'melee',
      cost: 120,
      color: '#9aa4ad',
      accent: '#e8d8b0',
      radius: 13,
      speed: 230,
      range: 46,
      attackCd: 0.92,
      baseHp: 115,
      hpPerLv: 16,
      baseDmg: 14,
      dmgPerLv: 2.6,
      baseDef: 0.12,
      taunt: 1.15,
      ability: {
        id: 'lunge',
        name: 'Savage Lunge',
        cd: 7.5,
        desc: 'Leaps onto prey for 1.8x damage and rallies your stride.',
      },
      gearLabels: ['Fangs', 'Pelt', 'Totem'],
      desc: 'Loyal forest hunter that closes gaps fast and bleeds foes.',
    },
    {
      id: 'imp',
      type: 'pet',
      name: 'Ember Imp',
      title: 'Summoned Familiar',
      role: 'Fire Caster',
      style: 'magic',
      cost: 400,
      color: '#d94d2b',
      accent: '#ffb84d',
      radius: 11,
      speed: 205,
      range: 230,
      attackCd: 1.18,
      baseHp: 88,
      hpPerLv: 11,
      baseDmg: 18,
      dmgPerLv: 3.1,
      baseDef: 0.08,
      taunt: 0.75,
      projColor: '#ff7b2e',
      projSpeed: 420,
      ability: {
        id: 'cinder_volley',
        name: 'Cinder Volley',
        cd: 8.5,
        desc: 'Hurls a 3-bolt fan of searing embers at nearby enemies.',
      },
      gearLabels: ['Pyre Focus', 'Ash Ward', 'Brimstone'],
      desc: 'Mischievous fire sprite lobbing flaming bolts from safety.',
    },
    {
      id: 'golem',
      type: 'pet',
      name: 'Runic Golem',
      title: 'Summoned Construct',
      role: 'Frontline Tank',
      style: 'melee',
      cost: 900,
      color: '#737a84',
      accent: '#5ce1e6',
      radius: 17,
      speed: 158,
      range: 54,
      attackCd: 1.38,
      baseHp: 210,
      hpPerLv: 28,
      baseDmg: 20,
      dmgPerLv: 3.2,
      baseDef: 0.28,
      taunt: 2.1,
      ability: {
        id: 'ground_slam',
        name: 'Runic Slam',
        cd: 9.0,
        desc: 'Crushes the earth in an AoE shockwave, drawing enemy aggro.',
      },
      gearLabels: ['Rune Fists', 'Granite Core', 'Earth Seal'],
      desc: 'Heavy stone colossus etched with glowing runes that soaks hits.',
    },
    {
      id: 'spirit',
      type: 'pet',
      name: 'Mist Spirit',
      title: 'Summoned Wisp',
      role: 'Arcane Support',
      style: 'magic',
      cost: 1200,
      color: '#6ec6ff',
      accent: '#c8f4ff',
      radius: 12,
      speed: 215,
      range: 245,
      attackCd: 1.25,
      baseHp: 105,
      hpPerLv: 13,
      baseDmg: 16,
      dmgPerLv: 2.8,
      baseDef: 0.14,
      taunt: 0.65,
      projColor: '#88e6ff',
      projSpeed: 440,
      ability: {
        id: 'mending_pulse',
        name: 'Mending Pulse',
        cd: 11.0,
        desc: 'Pulses spectral light that heals you and restores mana.',
      },
      gearLabels: ['Soul Orb', 'Aether Veil', 'Moon Charm'],
      desc: 'Floating spectral wisp firing soul bolts and mending your wounds.',
    },
    // Hireable Diablo-style Mercenaries
    {
      id: 'sellsword',
      type: 'merc',
      name: 'Varrock Sellsword',
      title: 'Hired Knight',
      role: 'Shield Bruiser',
      style: 'melee',
      cost: 350,
      color: '#7c8a99',
      accent: '#d8b25c',
      radius: 14,
      speed: 192,
      range: 52,
      attackCd: 1.05,
      baseHp: 160,
      hpPerLv: 22,
      baseDmg: 17,
      dmgPerLv: 3.0,
      baseDef: 0.22,
      taunt: 1.65,
      ability: {
        id: 'shield_bash',
        name: 'Shield Bash',
        cd: 8.0,
        desc: 'Slams his kite shield to stagger and knock back a foe.',
      },
      gearLabels: ['Longsword', 'Plate & Kite', 'Signet'],
      desc: 'Seasoned Varrock guard with steel blade and kite shield.',
    },
    {
      id: 'ranger',
      type: 'merc',
      name: 'Morytania Ranger',
      title: 'Hired Marksman',
      role: 'Longbow Archer',
      style: 'ranged',
      cost: 650,
      color: '#3f6e49',
      accent: '#c7a46b',
      radius: 13,
      speed: 210,
      range: 280,
      attackCd: 1.02,
      baseHp: 118,
      hpPerLv: 15,
      baseDmg: 21,
      dmgPerLv: 3.6,
      baseDef: 0.12,
      taunt: 0.8,
      projColor: '#e6d39c',
      projSpeed: 540,
      ability: {
        id: 'volley_shot',
        name: 'Volley Shot',
        cd: 8.0,
        desc: 'Looses a 3-arrow fan that pierces enemies in front.',
      },
      gearLabels: ['Yew Longbow', 'Dragonhide', 'Quiver'],
      desc: 'Hooded tracker picking off monsters with crisp yew arrows.',
    },
    {
      id: 'battlemage',
      type: 'merc',
      name: 'Lumbridge Battlemage',
      title: 'Hired Wizard',
      role: 'Frost & Arcane',
      style: 'magic',
      cost: 1100,
      color: '#33529c',
      accent: '#7cd4ff',
      radius: 13,
      speed: 196,
      range: 260,
      attackCd: 1.15,
      baseHp: 112,
      hpPerLv: 14,
      baseDmg: 23,
      dmgPerLv: 3.9,
      baseDef: 0.13,
      taunt: 0.85,
      projColor: '#69b8ff',
      projSpeed: 460,
      ability: {
        id: 'frost_nova',
        name: 'Frost Nova',
        cd: 9.5,
        desc: 'Unleashes an icy blast that damages and chills nearby foes.',
      },
      gearLabels: ['Rune Staff', 'Mystic Robes', 'Amulet'],
      desc: 'Robed spellcaster weaving arcane bolts and chilling novas.',
    },
    {
      id: 'berserker',
      type: 'merc',
      name: 'Barrows Berserker',
      title: 'Hired Vanguard',
      role: 'Greataxe Cleaver',
      style: 'melee',
      cost: 1600,
      color: '#7a2c2c',
      accent: '#d9984a',
      radius: 15,
      speed: 204,
      range: 58,
      attackCd: 1.12,
      baseHp: 185,
      hpPerLv: 25,
      baseDmg: 26,
      dmgPerLv: 4.3,
      baseDef: 0.18,
      taunt: 1.5,
      ability: {
        id: 'whirlwind',
        name: 'Whirlwind Cleave',
        cd: 8.5,
        desc: 'Spins his greataxe 360°, cleaving all foes and siphoning HP.',
      },
      gearLabels: ['Greataxe', 'Barrows Plate', 'Blood Relic'],
      desc: 'Relentless warrior who cleaves packs and heals off carnage.',
    },
  ];

  const BY_ID = {};
  for (let i = 0; i < ROSTER.length; i++) BY_ID[ROSTER[i].id] = ROSTER[i];

  function getDef(id) { return BY_ID[id] || null; }

  function xpForLevel(lv) {
    return Math.round(85 * Math.pow(Math.max(1, lv), 1.55));
  }

  function defaultEntry() {
    return {
      unlocked: false,
      level: 1,
      xp: 0,
      fallen: false,
      kills: 0,
      weapon: 0,
      armor: 0,
      relic: 0,
    };
  }

  function defaultState() {
    return {
      activeId: null,
      stance: 'follow',
      roster: {},
    };
  }

  function sanitizeSave(raw) {
    const out = defaultState();
    if (!raw || typeof raw !== 'object') return out;
    if (raw.stance === 'follow' || raw.stance === 'attack' || raw.stance === 'guard') {
      out.stance = raw.stance;
    }
    const r = raw.roster && typeof raw.roster === 'object' ? raw.roster : {};
    for (let i = 0; i < ROSTER.length; i++) {
      const id = ROSTER[i].id;
      const e = r[id];
      if (!e || typeof e !== 'object') continue;
      out.roster[id] = {
        unlocked: !!e.unlocked,
        level: U.clamp(Math.floor(Number(e.level) || 1), 1, MAX_LEVEL),
        xp: Math.max(0, Math.floor(Number(e.xp) || 0)),
        fallen: !!e.fallen,
        kills: Math.max(0, Math.floor(Number(e.kills) || 0)),
        weapon: U.clamp(Math.floor(Number(e.weapon) || 0), 0, MAX_UPGRADE),
        armor: U.clamp(Math.floor(Number(e.armor) || 0), 0, MAX_UPGRADE),
        relic: U.clamp(Math.floor(Number(e.relic) || 0), 0, MAX_UPGRADE),
      };
    }
    if (typeof raw.activeId === 'string' && BY_ID[raw.activeId] && out.roster[raw.activeId] && out.roster[raw.activeId].unlocked) {
      out.activeId = raw.activeId;
    }
    return out;
  }

  function getStore() {
    const d = RS.Save && RS.Save.data;
    if (!d) return defaultState();
    if (!d.followers || typeof d.followers !== 'object') d.followers = defaultState();
    if (!d.followers.roster || typeof d.followers.roster !== 'object') d.followers.roster = {};
    return d.followers;
  }

  function getEntry(id) {
    const st = getStore();
    if (!st.roster[id]) st.roster[id] = defaultEntry();
    return st.roster[id];
  }

  function computeStats(id, entry) {
    const def = getDef(id);
    if (!def) return null;
    const e = entry || getEntry(id);
    const lv = Math.max(1, e.level || 1);
    const wTier = e.weapon || 0;
    const aTier = e.armor || 0;
    const rTier = e.relic || 0;
    const maxHp = Math.round((def.baseHp + (lv - 1) * def.hpPerLv) * (1 + aTier * 0.16));
    const dmg = Math.round((def.baseDmg + (lv - 1) * def.dmgPerLv) * (1 + wTier * 0.14));
    const defPct = U.clamp(def.baseDef + aTier * 0.04 + (lv - 1) * 0.005, 0, 0.65);
    const abCd = Math.max(3.5, def.ability.cd * (1 - rTier * 0.08));
    const abPow = 1 + rTier * 0.12 + (lv - 1) * 0.025;
    return {
      level: lv,
      maxHp: maxHp,
      dmg: dmg,
      defPct: defPct,
      abCd: abCd,
      abPow: abPow,
      speed: def.speed,
      range: def.range,
      attackCd: Math.max(0.55, def.attackCd * (1 - (lv - 1) * 0.006)),
      xpNeed: xpForLevel(lv),
    };
  }

  function upgradeCost(id, slot) {
    const def = getDef(id);
    const e = getEntry(id);
    if (!def) return 9999;
    const cur = e[slot] || 0;
    if (cur >= MAX_UPGRADE) return 0;
    const base = Math.max(70, Math.round(def.cost * 0.28));
    return Math.round(base * (cur + 1) * (1 + cur * 0.25));
  }

  function reviveCost(id) {
    const def = getDef(id);
    const e = getEntry(id);
    if (!def) return 50;
    return Math.round(40 + (e.level || 1) * 12 + def.cost * 0.06);
  }

  function getCoins() {
    return RS.Save && RS.Save.stashCount ? RS.Save.stashCount('coins') : 0;
  }

  function spendCoins(amount) {
    if (amount <= 0) return true;
    if (getCoins() < amount) return false;
    RS.Save.removeFromStash('coins', amount);
    return true;
  }

  // Paid upgrades must trust the actual storage-layer debit result, not the
  // boolean from spendCoins() (which ignores removeFromStash's return).
  // Returns true only when the coins were really removed.
  function debitCoins(amount) {
    if (amount <= 0) return true;
    if (getCoins() < amount) return false;
    return !!(RS.Save && RS.Save.removeFromStash && RS.Save.removeFromStash('coins', amount));
  }

  // ------------------------------------------------------- Home Base actions
  function unlock(id) {
    const def = getDef(id);
    if (!def) return { ok: false, msg: 'Unknown follower' };
    // Non-mutating checks first: getEntry() would create a default roster
    // entry, so the already-unlocked guard reads the raw store instead.
    const stPeek = getStore();
    const peek = stPeek.roster[id];
    if (peek && peek.unlocked) return { ok: false, msg: 'Already unlocked' };
    const S = RS.Save;
    if (!S || !S.txBegin || !S.txCommit || !S.txAbort) {
      // Defensive legacy path for hosts without transaction support; the
      // shipped build always has Save tx, so this never runs there.
      const e = getEntry(id);
      if (!debitCoins(def.cost)) {
        return { ok: false, msg: 'Need ' + def.cost + ' gp (have ' + getCoins() + ' gp)' };
      }
      e.unlocked = true;
      e.fallen = false;
      e.level = 1;
      e.xp = 0;
      const st0 = getStore();
      st0.activeId = id;
      if (S && S.save) S.save();
      if (RS.Audio && RS.Audio.levelUp) RS.Audio.levelUp();
      return { ok: true, msg: (def.type === 'pet' ? 'Tamed ' : 'Hired ') + def.name + '!' };
    }
    // Hiring/taming is a durable transaction: the coin debit and the roster
    // unlock/active-selection become observable only when the storage write
    // succeeds. On a failed commit the exact pre-unlock profile is restored
    // (including no stray roster entry), so a retry charges the quoted cost
    // once and never grants a follower on a lost save.
    if (getCoins() < def.cost) {
      return { ok: false, msg: 'Need ' + def.cost + ' gp (have ' + getCoins() + ' gp)' };
    }
    S.txBegin();
    if (!debitCoins(def.cost)) {
      S.txAbort();
      return { ok: false, msg: 'Need ' + def.cost + ' gp (have ' + getCoins() + ' gp)' };
    }
    const e = getEntry(id);
    e.unlocked = true;
    e.fallen = false;
    e.level = 1;
    e.xp = 0;
    const st = getStore();
    st.activeId = id;
    if (S.txCommit()) {
      if (RS.Audio && RS.Audio.levelUp) RS.Audio.levelUp();
      return { ok: true, msg: (def.type === 'pet' ? 'Tamed ' : 'Hired ') + def.name + '!' };
    }
    S.txAbort();
    return { ok: false, msg: 'Save failed — no coins spent' };
  }

  function setActive(id) {
    // Non-mutating eligibility checks first: getEntry() would create a
    // default roster entry, so unknown/locked/fallen selections must never
    // touch the store (they used to leave unowned entries behind).
    const stPeek = getStore();
    const def = id ? getDef(id) : null;
    if (id) {
      const peek = stPeek.roster[id];
      if (!def || !(peek && peek.unlocked)) return { ok: false, msg: 'Unlock first' };
      if (peek.fallen) return { ok: false, msg: def.name + ' is fallen — revive first' };
    }
    const S = RS.Save;
    if (!S || !S.txBegin || !S.txCommit || !S.txAbort) {
      // Defensive legacy path for hosts without transaction support; the
      // shipped build always has Save tx, so this never runs there.
      const st0 = getStore();
      st0.activeId = id || null;
      if (S && S.save) S.save();
      if (id && RS.Audio && RS.Audio.click) RS.Audio.click();
      return { ok: true, msg: id ? def.name + ' will join your next raid' : 'Follower dismissed to camp' };
    }
    // Refuse to nest inside another open transaction (e.g. a quest turn-in):
    // its snapshot/feedback queue owns the storage write until it commits.
    if (S.txOpen && S.txOpen()) return { ok: false, msg: 'Busy — try again' };
    // Deployment/dismissal is a durable transaction: the new activeId becomes
    // observable only when the single storage write succeeds. On a failed
    // (e.g. quota-refused) commit the exact pre-action profile — including
    // the previous activeId — is restored, no success feedback plays, and a
    // retry after storage recovery commits exactly one write.
    S.txBegin();
    const st = getStore();
    st.activeId = id || null;
    if (S.txCommit()) {
      if (id && RS.Audio && RS.Audio.click) RS.Audio.click();
      return { ok: true, msg: id ? def.name + ' will join your next raid' : 'Follower dismissed to camp' };
    }
    S.txAbort();
    return { ok: false, msg: 'Save failed — follower unchanged' };
  }

  function revive(id) {
    const def = getDef(id);
    // Non-mutating checks first (getEntry() would create a default entry).
    const stPeek = getStore();
    const peek = stPeek.roster[id];
    if (!def || !peek || !peek.unlocked || !peek.fallen) return { ok: false, msg: 'Does not need reviving' };
    const fee = reviveCost(id);
    const coins = getCoins();
    const paid = coins >= fee ? fee : 0; // Emergency free mend if broke so player isn't soft-locked
    const S = RS.Save;
    if (!S || !S.txBegin || !S.txCommit || !S.txAbort) {
      // Defensive legacy path for hosts without transaction support.
      if (paid > 0 && !debitCoins(paid)) {
        return { ok: false, msg: 'Save failed — no coins spent' };
      }
      const e0 = getEntry(id);
      e0.fallen = false;
      const st0 = getStore();
      if (!st0.activeId) st0.activeId = id;
      if (S && S.save) S.save();
      if (RS.Audio && RS.Audio.heal) RS.Audio.heal();
      return { ok: true, msg: def.name + ' revived' + (paid > 0 ? (' (-' + paid + ' gp)') : ' (camp healer aid)') };
    }
    // Revival is a durable transaction: a paid fee debits real coins and the
    // fallen flag (and re-selection) commit in one observable write; the free
    // camp-healer mend is likewise committed durably. Success and audio fire
    // only after the actual commit; on failure the exact pre-revive profile
    // is restored, so a retry charges the quoted fee once.
    S.txBegin();
    if (paid > 0 && !debitCoins(paid)) {
      S.txAbort();
      return { ok: false, msg: 'Save failed — no coins spent' };
    }
    const e = getEntry(id);
    e.fallen = false;
    const st = getStore();
    if (!st.activeId) st.activeId = id;
    if (S.txCommit()) {
      if (RS.Audio && RS.Audio.heal) RS.Audio.heal();
      return { ok: true, msg: def.name + ' revived' + (paid > 0 ? (' (-' + paid + ' gp)') : ' (camp healer aid)') };
    }
    S.txAbort();
    return { ok: false, msg: 'Save failed — no coins spent' };
  }

  function upgrade(id, slot) {
    if (slot !== 'weapon' && slot !== 'armor' && slot !== 'relic') return { ok: false, msg: 'Invalid slot' };
    const def = getDef(id);
    const e = getEntry(id);
    if (!def || !e.unlocked) return { ok: false, msg: 'Unlock first' };
    if ((e[slot] || 0) >= MAX_UPGRADE) return { ok: false, msg: 'Max tier reached' };
    const cost = upgradeCost(id, slot);
    const S = RS.Save;
    if (!S || !S.txBegin || !S.txCommit || !S.txAbort) {
      // Defensive legacy path for hosts without transaction support; the
      // shipped build always has Save tx, so this never runs there.
      if (!debitCoins(cost)) return { ok: false, msg: 'Need ' + cost + ' gp' };
      e[slot] = (e[slot] || 0) + 1;
      if (S && S.save) S.save();
      if (RS.Audio && RS.Audio.craft) RS.Audio.craft();
      return { ok: true, msg: def.name + ' upgraded (+' + e[slot] + ')' };
    }
    // Paid upgrade is a durable transaction: the coin debit and the roster
    // tier bump become observable only when the storage write succeeds. On a
    // failed commit the exact pre-upgrade profile is restored, so a retry
    // charges the quoted cost once and never buys a tier on a lost save.
    if (getCoins() < cost) return { ok: false, msg: 'Need ' + cost + ' gp' };
    S.txBegin();
    if (!debitCoins(cost)) {
      S.txAbort();
      return { ok: false, msg: 'Need ' + cost + ' gp' };
    }
    e[slot] = (e[slot] || 0) + 1;
    if (S.txCommit()) {
      if (RS.Audio && RS.Audio.craft) RS.Audio.craft();
      return { ok: true, msg: def.name + ' upgraded (+' + e[slot] + ')' };
    }
    S.txAbort();
    return { ok: false, msg: 'Save failed — no coins spent' };
  }

  function setStance(stance, silent) {
    if (stance !== 'follow' && stance !== 'attack' && stance !== 'guard') return;
    const st = getStore();
    st.stance = stance;
    if (active) {
      active.stance = stance;
      if (stance === 'guard') {
        active.guardX = active.x;
        active.guardY = active.y;
      }
      if (!silent) {
        const lbl = stance === 'follow' ? 'FOLLOW' : stance === 'attack' ? 'ATTACK' : 'GUARD';
        if (RS.Render && RS.Render.spawnFloat) {
          RS.Render.spawnFloat(lbl, active.x, active.y - 30, '#ffd87a', 13);
        }
        if (RS.Audio && RS.Audio.click) RS.Audio.click();
      }
    }
    if (RS.Save && RS.Save.save) RS.Save.save();
    syncHudButtons();
  }

  // ------------------------------------------------------- Live raid state
  let active = null; // live follower runtime object
  let projectiles = []; // follower projectiles
  let pulses = []; // AoE visual rings
  let lastCtx = null;
  let scentCd = 0; // Timber Wolf scent-watch cue cooldown (seconds)
  let hudEl = null;
  let hudWired = false;
  let homeFilter = 'all';

  function getActive() { return active; }

  function awardXp(amount) {
    if (!active || !active.alive || amount <= 0) return;
    const e = getEntry(active.id);
    if (!e || !e.unlocked || e.level >= MAX_LEVEL) return;
    e.xp += Math.round(amount);
    let leveled = false;
    while (e.level < MAX_LEVEL && e.xp >= xpForLevel(e.level)) {
      e.xp -= xpForLevel(e.level);
      e.level += 1;
      leveled = true;
    }
    if (leveled) {
      const s = computeStats(active.id, e);
      active.stats = s;
      active.maxHp = s.maxHp;
      active.hp = s.maxHp;
      active.level = e.level;
      if (RS.Render) {
        if (RS.Render.burstEmbers) RS.Render.burstEmbers(active.x, active.y - 12, 16);
        if (RS.Render.spawnFloat) RS.Render.spawnFloat(active.def.name.toUpperCase() + ' LV ' + e.level + '!', active.x, active.y - 42, '#ffe07a', 17);
      }
      if (RS.Audio && RS.Audio.levelUp) RS.Audio.levelUp();
      if (RS.Save && RS.Save.save) RS.Save.save();
    }
  }

  function findSpawnNear(world, px, py, r) {
    const offsets = [
      [-46, 36], [46, 36], [-48, -28], [48, -28],
      [0, 52], [0, -52], [-64, 0], [64, 0],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const tx = px + offsets[i][0];
      const ty = py + offsets[i][1];
      if (!world || !world.isBlocked || !world.isBlocked(tx, ty, r)) {
        return { x: tx, y: ty };
      }
    }
    return { x: px, y: py };
  }

  function startRaid(ctx) {
    lastCtx = ctx || null;
    projectiles = [];
    pulses = [];
    active = null;
    scentCd = 0; // fresh raid: no stale scent cue state carries over
    wireHud();

    const st = getStore();
    if (!st.activeId) {
      updateHud();
      return;
    }
    const def = getDef(st.activeId);
    const e = getEntry(st.activeId);
    if (!def || !e.unlocked || e.fallen) {
      updateHud();
      return;
    }
    const s = computeStats(def.id, e);
    const p = ctx && ctx.player;
    const w = ctx && ctx.world;
    const pos = p ? findSpawnNear(w, p.x, p.y, def.radius) : { x: 0, y: 0 };

    active = {
      id: def.id,
      def: def,
      raidWorld: w,
      stats: s,
      level: s.level,
      x: pos.x,
      y: pos.y,
      vx: 0,
      vy: 0,
      r: def.radius,
      angle: p ? (p.angle || 0) : 0,
      hp: s.maxHp,
      maxHp: s.maxHp,
      alive: true,
      fallen: false,
      stance: st.stance || 'follow',
      guardX: pos.x,
      guardY: pos.y,
      attackCd: 0.4,
      abilityCd: s.abCd * 0.45,
      hitFlash: 0,
      attackAnimT: 0,
      abilityFlashT: 0,
      target: null,
      assistTarget: null,
      assistT: 0,
      regenT: 0,
      stride: 0,
      bobPhase: Math.random() * TAU,
      deathT: 0,
    };
    updateHud();
  }

  function onWorldSwap(world, player) {
    scentCd = 0; // world swap clears scent cue state (no leak across regions)
    if (!active || !active.alive || !player) return;
    active.raidWorld = world; // scent watch follows the new native world
    const pos = findSpawnNear(world, player.x, player.y, active.r);
    active.x = pos.x;
    active.y = pos.y;
    active.vx = 0;
    active.vy = 0;
    active.guardX = pos.x;
    active.guardY = pos.y;
    active.target = null;
    active.assistTarget = null;
    projectiles = [];
    pulses = [];
  }

  function stopRaid(outcome) {
    if (active) {
      const e = getEntry(active.id);
      if (e) {
        if (!active.alive || active.fallen || outcome === 'kia' || outcome === 'mia') {
          e.fallen = true;
        }
        if (RS.Save && RS.Save.save) RS.Save.save();
      }
    }
    active = null;
    projectiles = [];
    pulses = [];
    lastCtx = null;
    scentCd = 0; // raid end clears scent cue state
    hide3D();
    updateHud();
  }

  function onPlayerDamage(en, dmg, killed) {
    if (!active || !active.alive || !en) return;
    if (en.alive) {
      active.assistTarget = en;
      active.assistT = 6.0;
    }
    if (killed) {
      const tier = en.lootTier || 1;
      awardXp(14 + tier * 10);
    }
  }

  function takeDamage(dmg, ang, combat) {
    if (!active || !active.alive) return false;
    const guardBonus = active.stance === 'guard' ? 0.15 : 0;
    const mitigated = Math.max(1, Math.round(dmg * (1 - U.clamp(active.stats.defPct + guardBonus, 0, 0.75))));
    active.hp = Math.max(0, active.hp - mitigated);
    active.hitFlash = 0.25;
    if (combat && combat.spawnSplat) {
      combat.spawnSplat(active, String(mitigated), 'hit', false);
    }
    if (RS.Render && RS.Render.spawnSparks) {
      RS.Render.spawnSparks(active.x, active.y - 8, 5, active.def.accent);
    }
    if (active.hp <= 0) {
      active.alive = false;
      active.fallen = true;
      active.deathT = 0;
      const e = getEntry(active.id);
      if (e) {
        e.fallen = true;
        if (RS.Save && RS.Save.save) RS.Save.save();
      }
      if (RS.Render) {
        if (RS.Render.spawnExplosion) RS.Render.spawnExplosion(active.x, active.y, 26, false);
        if (RS.Render.spawnFloat) RS.Render.spawnFloat(active.def.name.toUpperCase() + ' FALLEN!', active.x, active.y - 38, '#ff7a7a', 17);
      }
      if (RS.Audio && RS.Audio.kill) RS.Audio.kill();
      if (RS.UI && RS.UI.showHint) {
        RS.UI.showHint(active.def.name + ' has fallen! Revive them at Home Base.', 4.5);
      }
    }
    updateHud();
    return true;
  }

  // Called from Enemy.prototype.strike in js/combat.js.
  // Returns true if the follower intercepted/took the melee hit instead of the player.
  function interceptEnemyStrike(enemy, combat, atk) {
    if (!active || !active.alive || !enemy || !combat || !combat.player) return false;
    const p = combat.player;
    const dPlayer = Math.hypot(p.x - enemy.x, p.y - enemy.y);
    const dFol = Math.hypot(active.x - enemy.x, active.y - enemy.y);
    const reach = (atk.range || 48) + enemy.r + active.r + 16;
    if (dFol > reach) return false;
    // Native LOS gate: a solid wall between the enemy and the active
    // follower means the swing physically cannot reach them, so no melee
    // intercept or taunt happens regardless of distance or taunt bias.
    // The strike then resolves against the player only if the player is
    // actually visible (combat.js handles that separately).
    const w = combat.world;
    if (w && typeof w.segBlocked === 'function' &&
        w.segBlocked(enemy.x, enemy.y, active.x, active.y)) return false;
    // Follower intercepts if it is closer than player, or tanking/guarding nearby
    const tauntBias = (active.def.taunt || 1) * (active.stance === 'guard' ? 1.35 : 1);
    if (dFol <= dPlayer * tauntBias || dPlayer > reach) {
      const ang = Math.atan2(active.y - enemy.y, active.x - enemy.x);
      const wlMul = RS.WorldLife && RS.WorldLife.getEnemyDamageMul ? RS.WorldLife.getEnemyDamageMul(enemy) : 1;
      const dmg = Math.round((atk.damage || 12) * (enemy.dmgMul || 1) * wlMul * 0.85);
      takeDamage(dmg, ang, combat);
      return true;
    }
    return false;
  }

  // First swept-contact parameter t in [0,1] along segment a->b where the
  // active follower's cover circle (native radius + bolt radius + 3) is
  // physically touched, or -1 when no follower exists or the segment misses.
  // Combat orders this against the player on the same segment parameter so
  // the physically first contact resolves before any damage.
  function projectileContactT(b, ax, ay, bx, by) {
    if (!active || !active.alive || !b) return -1;
    const rr = active.r + (b.r || 4) + 3;
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    if (l2 <= 0) {
      const ex = active.x - ax, ey = active.y - ay;
      return (ex * ex + ey * ey <= rr * rr) ? 0 : -1;
    }
    const fx = ax - active.x, fy = ay - active.y;
    const qc = fx * fx + fy * fy - rr * rr;
    if (qc <= 0) return 0; // segment starts inside the cover circle
    const qb = 2 * (fx * dx + fy * dy);
    const disc = qb * qb - 4 * l2 * qc;
    if (disc < 0) return -1;
    const t = (-qb - Math.sqrt(disc)) / (2 * l2);
    if (t < 0 || t > 1) return -1;
    return t;
  }

  // Native follower projectile intercept damage (85% of the bolt, native
  // mitigation inside takeDamage). Returns false only with no live follower.
  function applyProjectileContact(b, combat) {
    if (!active || !active.alive || !b) return false;
    const ang = Math.atan2(b.vy || 0, b.vx || 1);
    takeDamage(Math.round((b.damage || 10) * 0.85), ang, combat);
    return true;
  }

  // Called from Combat.prototype.updateProjectiles for enemy bolts.
  // Ordinary endpoint interception is preserved; Combat additionally orders
  // this against the player via projectileContactT on the swept segment.
  function interceptEnemyProjectile(b, nx, ny, combat) {
    if (!active || !active.alive || !b) return false;
    const rr = active.r + (b.r || 4) + 3;
    const dx = active.x - nx;
    const dy = active.y - ny;
    if (dx * dx + dy * dy <= rr * rr) {
      return applyProjectileContact(b, combat);
    }
    return false;
  }

  // ------------------------------------------------------- Combat AI & Abilities
  // One consistent native faction/authority predicate for ALL automatic
  // follower targeting and effect application. A genuine native rival is
  // only a legitimate automatic target when it is already genuinely
  // hostile or genuinely explicitly player-provoked (including fleeing
  // rivals, whose provocation is native and persistent). Neutral
  // unprovoked, fleeing unprovoked and active wary-truce rivals are the
  // player's rival combat decision to respect: they must never be
  // auto-chosen, attacked, intercepted-by-AoE, alerted, slowed,
  // knocked back, siphoned or credited by paid companions. Native
  // rival.hit() provokes and ends peace on ANY damage, so this check
  // must run before every en.hit() and every side effect below it.
  // Merely selecting a rival's target/name is not a player attack and
  // never satisfies this predicate. Ordinary monsters always pass.
  function rivalAutoTargetAllowed(en) {
    if (!en || !en.isRivalRaider) return true;
    if (en.provoked === true) return true;
    if (en.attitude === 'hostile') return true;
    return false;
  }

  function dealFollowerDamage(en, rawDmg, ang, combat, skillLabel) {
    if (!en || !en.alive || !combat) return false;
    if (!rivalAutoTargetAllowed(en)) return false;
    const dmg = Math.max(1, Math.round(rawDmg));
    const killed = en.hit(dmg, ang, combat, en.x, en.y);
    const dealt = (en.lastHitDamage != null) ? Math.max(0, en.lastHitDamage) : dmg;
    if (dealt > 0) {
      if (combat.raid) combat.raid.damageDealt += dealt;
      if (combat.spawnSplat) combat.spawnSplat(en, String(dealt), 'hit', false);
      if (RS.Render && RS.Render.spawnSparks) {
        RS.Render.spawnSparks(en.x, en.y - 6, 4, active ? active.def.accent : '#ffd87a');
      }
      if (!killed && RS.Audio && RS.Audio.hit) RS.Audio.hit();
      // Follower earns XP
      const tier = en.lootTier || 1;
      awardXp(dealt * 0.45 + (killed ? (22 + tier * 14) : 0));
    } else {
      // Shielded enemy soaked the follower's blow.
      if (combat.spawnSplat) combat.spawnSplat(en, '0', 'miss', false);
    }
    if (killed && active) {
      const e = getEntry(active.id);
      if (e) e.kills = (e.kills || 0) + 1;
      if (RS.Save && RS.Save.save) RS.Save.save();
    }
    return killed;
  }

  function pickTarget(combat, player) {
    if (!combat || !combat.enemies || !active) return null;
    const stance = active.stance;
    const anchorX = stance === 'guard' ? active.guardX : player.x;
    const anchorY = stance === 'guard' ? active.guardY : player.y;
    const aggroR = stance === 'attack' ? 430 : (stance === 'guard' ? 245 : 275);

    // Prioritize player's active target in Attack or Follow stance if in range
    if (stance !== 'guard') {
      const pref = (active.assistTarget && active.assistTarget.alive && active.assistT > 0)
        ? active.assistTarget
        : (combat.target && combat.target.alive ? combat.target : null);
      if (pref && rivalAutoTargetAllowed(pref)) {
        const dp = Math.hypot(pref.x - anchorX, pref.y - anchorY);
        if (dp <= aggroR + 60) return pref;
      }
    }

    let best = null;
    let bestScore = Infinity;
    for (let i = 0; i < combat.enemies.length; i++) {
      const en = combat.enemies[i];
      if (!en || !en.alive) continue;
      if (!rivalAutoTargetAllowed(en)) continue;
      const dAnchor = Math.hypot(en.x - anchorX, en.y - anchorY);
      if (dAnchor > aggroR) continue;
      const dSelf = Math.hypot(en.x - active.x, en.y - active.y);
      const score = dSelf * 0.7 + dAnchor * 0.3;
      if (score < bestScore) {
        bestScore = score;
        best = en;
      }
    }
    return best;
  }

  // ------------------------------------------------- Timber Wolf scent watch
  // Purely informational exploration cue: an active living Timber Wolf in
  // follow/guard stance sniffs out a genuine live hostile that real cover
  // hides from the player. Never retargets, aggroes, attacks or rewards;
  // only an approximate cardinal direction is revealed (no name, no coords).
  const WOLF_SCENT_RANGE = 320;         // world units from the player
  const WOLF_SCENT_COOLDOWN = 10;       // seconds between cues while threat remains
  const WOLF_SCENT_WOLF_RANGE = 320;    // wolf must be reasonably near the player

  function cardinalDir(dx, dy) {
    const ns = dy > 0 ? 'SOUTH' : dy < 0 ? 'NORTH' : '';
    const ew = dx > 0 ? 'EAST' : dx < 0 ? 'WEST' : '';
    if (ns && ew) {
      const ratio = Math.abs(dy) / Math.abs(dx);
      if (ratio >= 2) return ns;
      if (ratio <= 0.5) return ew;
      return ns + '-' + ew;
    }
    return ns || ew || 'NEARBY';
  }

  function scentWatch(dt, world, player, combat) {
    if (scentCd > 0) scentCd = Math.max(0, scentCd - dt);
    if (!active || active.id !== 'wolf' || !active.alive) return;
    if (active.stance !== 'follow' && active.stance !== 'guard') return;
    if (!player || !player.alive) return;
    // Matching active native world and combat: the raid world, this frame's
    // world and the live combat world must all be the same instance, so a
    // swapped world or foreign combat can never reveal a hostile.
    if (!world || world !== active.raidWorld) { scentCd = 0; return; }
    if (!combat || combat.world !== world) { scentCd = 0; return; }
    if (!combat.enemies || !combat.enemies.length) return;
    const dWolf = Math.hypot(active.x - player.x, active.y - player.y);
    if (dWolf > WOLF_SCENT_WOLF_RANGE) return;
    if (scentCd > 0) return;
    const cu = RS.CombatUtil;
    if (!cu || typeof cu.losClear !== 'function') return;
    for (let i = 0; i < combat.enemies.length; i++) {
      const en = combat.enemies[i];
      if (!en || !en.alive || en.hp <= 0 || en.removed) continue;
      if (en.isRivalRaider && en.attitude !== 'hostile') continue;
      const dP = Math.hypot(en.x - player.x, en.y - player.y);
      if (dP > WOLF_SCENT_RANGE) continue;
      // Visible foes need no scent warning.
      if (cu.losClear(world, player.x, player.y, en.x, en.y)) continue;
      const msg = 'WOLF SCENT — ' + cardinalDir(en.x - player.x, en.y - player.y);
      if (RS.UI && RS.UI.showHint) RS.UI.showHint(msg, 4);
      else if (RS.UI && RS.UI.toast) RS.UI.toast(msg);
      scentCd = WOLF_SCENT_COOLDOWN;
      return;
    }
  }

  function fireFollowerProjectile(tx, ty, dmg, speed, color, pierce, chill) {
    const ang = Math.atan2(ty - active.y, tx - active.x);
    projectiles.push({
      x: active.x + Math.cos(ang) * (active.r + 4),
      y: active.y + Math.sin(ang) * (active.r + 4),
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      dmg: dmg,
      color: color || active.def.projColor || '#ffd87a',
      life: 1.15,
      r: 5,
      pierce: !!pierce,
      chill: !!chill,
      hitIds: [],
    });
  }

  function triggerAbility(target, combat, player) {
    const ab = active.def.ability;
    if (!ab) return false;
    const s = active.stats;

    // Savage Lunge gate: require an actual clear line to the target and a
    // legal swept dash path BEFORE any hit, movement, cooldown or cast flash.
    // A blocked lunge fails without consuming the ability; the follower keeps
    // its normal collision-aware chase instead.
    if (ab.id === 'lunge') {
      if (!target || !target.alive) return false;
      const w = lastCtx && lastCtx.world;
      if (w && w.isBlocked && w.segBlocked) {
        const gd = Math.hypot(target.x - active.x, target.y - active.y);
        const gstep = Math.min(Math.max(0, gd - active.r - (target.r || 14) - 4), 110);
        const ga = Math.atan2(target.y - active.y, target.x - active.x);
        const gnx = active.x + Math.cos(ga) * gstep;
        const gny = active.y + Math.sin(ga) * gstep;
        let clear = !w.isBlocked(active.x, active.y, active.r) &&
          !w.isBlocked(target.x, target.y, target.r || 14) &&
          !w.segBlocked(active.x, active.y, target.x, target.y) &&
          !w.isBlocked(gnx, gny, active.r);
        for (let i = 1; i < 4 && clear; i++) {
          const t = i / 4;
          if (w.isBlocked(active.x + (gnx - active.x) * t, active.y + (gny - active.y) * t, active.r)) clear = false;
        }
        if (!clear) return false;
      }
    }

    // Shield Bash cover gate: a real solid wall between the follower and
    // the target must stop the bash BEFORE any cast flash, attack
    // animation, damage, knockback, stagger or cooldown is spent. A
    // blocked bash fails cleanly and the follower keeps its normal chase.
    if (ab.id === 'shield_bash') {
      if (!target || !target.alive) return false;
      const w = lastCtx && lastCtx.world;
      if (w && w.isBlocked && w.segBlocked) {
        const clear = !w.isBlocked(active.x, active.y, active.r) &&
          !w.isBlocked(target.x, target.y, target.r || 14) &&
          !w.segBlocked(active.x, active.y, target.x, target.y);
        if (!clear) return false;
      }
    }

    // Volley cover gate: Imp Cinder Volley and Ranger Volley Shot are
    // expensive paid casts (cooldown + fan/pierce projectiles). A real
    // solid wall between the follower and the target must stop them
    // BEFORE any cast flash, cooldown or projectile is spent, so they
    // never flash or damage through cover. A blocked volley fails cleanly
    // and the follower keeps its normal collision-aware chase; clear lines
    // cast exactly as before. Only these two named abilities are guarded.
    if (ab.id === 'cinder_volley' || ab.id === 'volley_shot') {
      if (!target || !target.alive) return false;
      const w = lastCtx && lastCtx.world;
      if (w && w.isBlocked && w.segBlocked) {
        const clear = !w.isBlocked(active.x, active.y, active.r) &&
          !w.isBlocked(target.x, target.y, target.r || 14) &&
          !w.segBlocked(active.x, active.y, target.x, target.y);
        if (!clear) return false;
      }
    }

    // Targeted casts refuse an unprovoked non-hostile rival before any
    // cast flash, dash, projectile, knockback or cooldown is spent.
    if (target && !rivalAutoTargetAllowed(target)) return false;

    active.abilityFlashT = 0.55;
    active.attackAnimT = 0.35;

    if (ab.id === 'mending_pulse') {
      // Heal player + follower & restore mana
      const healAmt = Math.round((16 + active.level * 1.4) * s.abPow);
      if (player && player.alive && player.hp < player.maxHp) {
        player.hp = Math.min(player.maxHp, player.hp + healAmt);
        if (combat && combat.spawnSplat) combat.spawnSplat(player, '+' + healAmt, 'heal', false);
      }
      if (player && typeof player.mana === 'number') {
        const manaAmt = Math.round(14 * s.abPow);
        if (typeof player.restoreMana === 'function') {
          player.restoreMana(manaAmt);
        } else if (typeof player.manaMax === 'number') {
          player.mana = Math.min(player.manaMax, player.mana + manaAmt);
        }
      }
      active.hp = Math.min(active.maxHp, active.hp + Math.round(healAmt * 0.8));
      pulses.push({ x: active.x, y: active.y, r: 10, maxR: 135, color: '#8ef5ff', t: 0, dur: 0.55 });
      if (RS.Render && RS.Render.spawnFloat) RS.Render.spawnFloat('MENDING PULSE', active.x, active.y - 34, '#9ef7ff', 13);
      if (RS.Audio && RS.Audio.heal) RS.Audio.heal();
      { active.abilityCd = s.abCd; return true; }
    }

    if (!target || !target.alive) return false;
    const ang = Math.atan2(target.y - active.y, target.x - active.x);
    active.angle = ang;

    if (ab.id === 'lunge') {
      // Dash toward enemy and deal 1.8x (gated above: only reachable when the
      // line to the target and the swept dash path are clear)
      const d = Math.hypot(target.x - active.x, target.y - active.y);
      const step = Math.min(Math.max(0, d - active.r - target.r - 4), 110);
      const nx = active.x + Math.cos(ang) * step;
      const ny = active.y + Math.sin(ang) * step;
      if (!lastCtx || !lastCtx.world || !lastCtx.world.isBlocked(nx, ny, active.r)) {
        active.x = nx; active.y = ny;
      }
      dealFollowerDamage(target, s.dmg * 1.8 * s.abPow, ang, combat, 'melee');
      pulses.push({ x: target.x, y: target.y, r: 8, maxR: 54, color: '#ffe0a3', t: 0, dur: 0.35 });
      if (RS.Render && RS.Render.spawnFloat) RS.Render.spawnFloat('LUNGE!', active.x, active.y - 32, '#ffe0a3', 13);
      { active.abilityCd = s.abCd; return true; }
    }

    if (ab.id === 'cinder_volley' || ab.id === 'volley_shot') {
      const spread = [-0.22, 0, 0.22];
      const baseAng = ang;
      const spd = active.def.projSpeed || 460;
      const pierce = ab.id === 'volley_shot';
      for (let i = 0; i < spread.length; i++) {
        const a = baseAng + spread[i];
        fireFollowerProjectile(
          active.x + Math.cos(a) * 160,
          active.y + Math.sin(a) * 160,
          s.dmg * 0.85 * s.abPow,
          spd,
          active.def.projColor,
          pierce,
          false
        );
      }
      if (RS.Audio && RS.Audio.cast) RS.Audio.cast();
      { active.abilityCd = s.abCd; return true; }
    }

    if (ab.id === 'ground_slam' || ab.id === 'frost_nova' || ab.id === 'whirlwind') {
      const rad = ab.id === 'frost_nova' ? 145 : (ab.id === 'whirlwind' ? 98 : 112);
      const col = ab.id === 'frost_nova' ? '#7cd4ff' : (ab.id === 'whirlwind' ? '#ff965a' : '#5ce1e6');
      const cx = ab.id === 'frost_nova' ? target.x : active.x;
      const cy = ab.id === 'frost_nova' ? target.y : active.y;
      pulses.push({ x: cx, y: cy, r: 12, maxR: rad, color: col, t: 0, dur: 0.45 });
      let siphonCount = 0;
      for (let i = 0; i < combat.enemies.length; i++) {
        const en = combat.enemies[i];
        if (!en || !en.alive) continue;
        if (!rivalAutoTargetAllowed(en)) continue;
        const d = Math.hypot(en.x - cx, en.y - cy);
        if (d <= rad + en.r) {
          const ea = Math.atan2(en.y - cy, en.x - cx);
          const mult = ab.id === 'whirlwind' ? 1.45 : 1.35;
          dealFollowerDamage(en, s.dmg * mult * s.abPow, ea, combat, active.def.style);
          if (ab.id === 'frost_nova') en.slowT = Math.max(en.slowT || 0, 3.2);
          if (ab.id === 'ground_slam' && en.alert) en.alert(combat, active.x, active.y);
          // 31whirlwind-ward-siphon: Whirlwind siphon heals only on actual
          // positive enemy HP loss. A fully warded (arcane shield) hit deals
          // 0 real damage and must never credit a heal; en.hit always refreshes
          // lastHitDamage (post-ward-absorb), so it is safe to read right here.
          if ((en.lastHitDamage || 0) > 0) siphonCount++;
        }
      }
      if (ab.id === 'whirlwind' && siphonCount > 0) {
        active.hp = Math.min(active.maxHp, active.hp + Math.round(siphonCount * (10 + active.level)));
      }
      if (RS.Render && RS.Render.spawnShockwave) RS.Render.spawnShockwave(cx, cy, rad * 0.7);
      if (RS.Audio && RS.Audio.explosion) RS.Audio.explosion();
      { active.abilityCd = s.abCd; return true; }
    }

    if (ab.id === 'shield_bash') {
      const d = Math.hypot(target.x - active.x, target.y - active.y);
      if (d > active.r + target.r + 58) return false;
      dealFollowerDamage(target, s.dmg * 1.55 * s.abPow, ang, combat, 'melee');
      // Knockback + brief stagger
      if (target.alive) {
        const kb = 36;
        const nx = target.x + Math.cos(ang) * kb;
        const ny = target.y + Math.sin(ang) * kb;
        if (!lastCtx || !lastCtx.world || !lastCtx.world.isBlocked(nx, ny, target.r || 14)) {
          target.x = nx; target.y = ny;
        }
        target.attackCd = Math.max(target.attackCd || 0, 1.35);
      }
      pulses.push({ x: target.x, y: target.y, r: 8, maxR: 52, color: '#f0cf7b', t: 0, dur: 0.3 });
      if (RS.Render && RS.Render.spawnFloat) RS.Render.spawnFloat('BASH!', target.x, target.y - 30, '#f0cf7b', 13);
      { active.abilityCd = s.abCd; return true; }
    }

    return false;
  }

  function moveTowards(tx, ty, speed, dt, world) {
    const dx = tx - active.x;
    const dy = ty - active.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 2) {
      active.vx = 0; active.vy = 0;
      return;
    }
    const nx = dx / dist;
    const ny = dy / dist;
    const step = Math.min(dist, speed * dt);
    const mx = nx * step;
    const my = ny * step;
    let movedX = 0, movedY = 0;
    if (!world || !world.isBlocked || !world.isBlocked(active.x + mx, active.y, active.r)) {
      active.x += mx; movedX = mx;
    }
    if (!world || !world.isBlocked || !world.isBlocked(active.x, active.y + my, active.r)) {
      active.y += my; movedY = my;
    }
    active.vx = dt > 0 ? movedX / dt : 0;
    active.vy = dt > 0 ? movedY / dt : 0;
    const desired = Math.atan2(dy, dx);
    active.angle += U.angleDiff(active.angle, desired) * Math.min(1, dt * 12);
  }

  function update(dt, ctx) {
    if (!dt || dt <= 0) return;
    lastCtx = ctx || lastCtx;
    const world = ctx && ctx.world;
    const player = ctx && ctx.player;
    const combat = ctx && ctx.combat;

    // Update AoE pulse rings
    for (let i = pulses.length - 1; i >= 0; i--) {
      const pu = pulses[i];
      pu.t += dt;
      pu.r = (pu.t / pu.dur) * pu.maxR;
      if (pu.t >= pu.dur) pulses.splice(i, 1);
    }

    // Update follower projectiles
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const b = projectiles[i];
      b.life -= dt;
      const nx = b.x + b.vx * dt;
      const ny = b.y + b.vy * dt;
      if (b.life <= 0 || (world && world.isBlocked && world.isBlocked(nx, ny, 3))) {
        if (RS.Render && RS.Render.spawnSparks) RS.Render.spawnSparks(b.x, b.y, 4, b.color);
        projectiles.splice(i, 1);
        continue;
      }
      // Swept nearest contact: resolve against the physical contact
      // parameter along the actual step segment, never array order. The
      // bolt stays in flight (no instant damage) until the swept contact.
      const ox = b.x, oy = b.y;
      b.x = nx; b.y = ny;
      let remove = false;
      if (combat && combat.enemies) {
        const dxs = nx - ox, dys = ny - oy;
        const l2 = dxs * dxs + dys * dys;
        let best = null, bestT = Infinity;
        const pierceHits = [];
        for (let j = 0; j < combat.enemies.length; j++) {
          const en = combat.enemies[j];
          if (!en || !en.alive) continue;
          // An ineligible rival must not consume an aimed projectile:
          // the bolt keeps flying toward its intended ordinary target.
          if (!rivalAutoTargetAllowed(en)) continue;
          if (b.hitIds.indexOf(en) >= 0) continue;
          const rr = (en.r || 14) + b.r;
          const fx = ox - en.x, fy = oy - en.y;
          const qc = fx * fx + fy * fy - rr * rr;
          let t;
          if (qc <= 0) {
            t = 0; // already overlapping at the step start
          } else if (l2 <= 0) {
            continue;
          } else {
            const qb = 2 * (fx * dxs + fy * dys);
            const disc = qb * qb - 4 * l2 * qc;
            if (disc < 0) continue;
            t = (-qb - Math.sqrt(disc)) / (2 * l2);
            if (t < 0 || t > 1) continue;
          }
          if (b.pierce) pierceHits.push({ en: en, t: t });
          else if (t < bestT) { bestT = t; best = en; }
        }
        const ang = Math.atan2(b.vy, b.vx);
        if (b.pierce) {
          pierceHits.sort((p, q) => p.t - q.t);
          for (let h = 0; h < pierceHits.length; h++) {
            dealFollowerDamage(pierceHits[h].en, b.dmg, ang, combat, active ? active.def.style : 'magic');
            b.hitIds.push(pierceHits[h].en);
          }
        } else if (best) {
          dealFollowerDamage(best, b.dmg, ang, combat, active ? active.def.style : 'magic');
          b.hitIds.push(best);
          remove = true;
        }
      }
      if (remove) projectiles.splice(i, 1);
    }

    if (!active || !player) return;

    if (!active.alive) {
      active.deathT = Math.min(2, active.deathT + dt);
      return;
    }

    active.bobPhase += dt * 4.2;
    if (active.hitFlash > 0) active.hitFlash = Math.max(0, active.hitFlash - dt);
    if (active.attackAnimT > 0) active.attackAnimT = Math.max(0, active.attackAnimT - dt);
    if (active.abilityFlashT > 0) active.abilityFlashT = Math.max(0, active.abilityFlashT - dt);
    if (active.attackCd > 0) active.attackCd = Math.max(0, active.attackCd - dt);
    if (active.abilityCd > 0) active.abilityCd = Math.max(0, active.abilityCd - dt);
    if (active.assistT > 0) active.assistT = Math.max(0, active.assistT - dt);

    scentWatch(dt, world, player, combat);

    // Gentle out-of-combat HP regeneration (and faster near campfires)
    active.regenT += dt;
    if (active.regenT >= 1.5) {
      active.regenT = 0;
      const atFire = world && world.campfireAt && world.campfireAt(active.x, active.y);
      if (active.hp < active.maxHp && (!active.target || atFire)) {
        active.hp = Math.min(active.maxHp, active.hp + Math.max(1, Math.round(active.maxHp * (atFire ? 0.08 : 0.025))));
      }
    }

    // Leash snap if player moved super far (e.g. teleport shrine) and not Guarding
    const dPlayer = Math.hypot(player.x - active.x, player.y - active.y);
    if (active.stance !== 'guard' && dPlayer > 680) {
      const pos = findSpawnNear(world, player.x, player.y, active.r);
      active.x = pos.x; active.y = pos.y;
      active.vx = 0; active.vy = 0;
    }

    // Mending Pulse can trigger even without a target if player is hurt
    if (active.def.ability.id === 'mending_pulse' && active.abilityCd <= 0 && player.alive && player.hp < player.maxHp * 0.82) {
      triggerAbility(null, combat, player);
    }

    // Pick combat target
    const target = pickTarget(combat, player);
    active.target = target;

    if (target) {
      const dT = Math.hypot(target.x - active.x, target.y - active.y);
      const wantRange = active.stats.range + (target.r || 14);
      const ang = Math.atan2(target.y - active.y, target.x - active.x);

      if (active.abilityCd <= 0 && dT <= Math.max(wantRange + 85, 165)) {
        triggerAbility(target, combat, player);
      }

      if (dT > wantRange) {
        moveTowards(target.x, target.y, active.stats.speed * 1.08, dt, world);
      } else {
        // Native line-of-sight gate for ORDINARY attacks (distinct from the
        // Savage Lunge ability gate): solid cover between attacker and target
        // must not eat the blow or spend the attack cooldown. The follower
        // keeps its collision-aware chase/detour instead of braking permanently
        // behind the wall. A clear line attacks exactly as before.
        let coverBlocked = false;
        if (world && world.segBlocked) {
          coverBlocked = !!world.segBlocked(active.x, active.y, target.x, target.y);
        }
        active.angle += U.angleDiff(active.angle, ang) * Math.min(1, dt * 14);
        if (coverBlocked) {
          moveTowards(target.x, target.y, active.stats.speed * 1.08, dt, world);
        } else {
          active.vx = 0; active.vy = 0;
          if (active.attackCd <= 0) {
            active.attackCd = active.stats.attackCd;
            active.attackAnimT = 0.28;
            if (active.def.style === 'melee') {
              dealFollowerDamage(target, active.stats.dmg, ang, combat, 'melee');
            } else {
              fireFollowerProjectile(target.x, target.y, active.stats.dmg, active.def.projSpeed || 450, active.def.projColor, false, false);
              if (RS.Audio && RS.Audio.cast) RS.Audio.cast();
            }
          }
        }
      }
    } else {
      // No target: return to player (Follow / Attack) or Guard post
      if (active.stance === 'guard') {
        const dG = Math.hypot(active.guardX - active.x, active.guardY - active.y);
        if (dG > 14) moveTowards(active.guardX, active.guardY, active.stats.speed, dt, world);
        else { active.vx = 0; active.vy = 0; }
      } else {
        // Desired offset behind/beside player
        const behindAng = (player.angle || 0) + Math.PI * 0.72;
        const gx = player.x + Math.cos(behindAng) * 62;
        const gy = player.y + Math.sin(behindAng) * 62;
        const dGoal = Math.hypot(gx - active.x, gy - active.y);
        if (dGoal > 26) {
          const catchUp = dGoal > 180 ? 1.32 : 1.0;
          moveTowards(gx, gy, active.stats.speed * catchUp, dt, world);
        } else {
          active.vx = 0; active.vy = 0;
        }
      }
    }

    const spd = Math.hypot(active.vx, active.vy);
    active.stride = U.damp(active.stride, U.clamp(spd / 200, 0, 1.4), 10, dt);
    updateHud();
  }

  // ------------------------------------------------------- Three.js r149 3D
  let rigRoot = null;
  let rigId = null;
  let rigParts = null;
  let rigScene = null;
  let guardMesh = null;

  // Free GPU resources owned by a rig. Shared ModelLibrary GLB geometry and
  // materials are cached and reused by every rig, so they are never disposed.
  function isSharedGlbResource(res) {
    if (!res) return false;
    if (res.userData && res.userData.shared) return true;
    const lib = RS.ModelLibrary;
    for (const id in FOLLOWER_GLB_IDS) {
      const rec = lib && lib.get ? lib.get(FOLLOWER_GLB_IDS[id]) : null;
      if (!rec) continue;
      if (rec.geometry === res) return true;
      const mats = rec.materials;
      if (mats === res) return true;
      if (Array.isArray(mats) && mats.indexOf(res) >= 0) return true;
    }
    return false;
  }

  function disposeMaterial(m) {
    if (!m || isSharedGlbResource(m)) return;
    if (m.map && m.map.dispose && !(m.map.userData && m.map.userData.shared)) m.map.dispose();
    if (m.dispose) m.dispose();
  }

  function disposeObjectResources(obj) {
    if (!obj || !obj.traverse) return;
    const geos = [];
    obj.traverse(function (o) {
      if (!o.isMesh && !o.isLine && !o.isPoints && !o.isSprite) return;
      if (o.userData && o.userData.sharedGlb) return;
      if (o.geometry && !isSharedGlbResource(o.geometry) && geos.indexOf(o.geometry) < 0) geos.push(o.geometry);
      const m = o.material;
      if (Array.isArray(m)) { for (let i = 0; i < m.length; i++) disposeMaterial(m[i]); }
      else disposeMaterial(m);
    });
    for (let i = 0; i < geos.length; i++) { if (geos[i].dispose) geos[i].dispose(); }
  }

  function disposeRig() {
    if (rigRoot) disposeObjectResources(rigRoot);
    if (rigRoot && rigScene) {
      rigScene.remove(rigRoot);
    }
    if (guardMesh) {
      if (guardMesh.geometry && guardMesh.geometry.dispose) guardMesh.geometry.dispose();
      disposeMaterial(guardMesh.material);
    }
    if (guardMesh && rigScene) {
      rigScene.remove(guardMesh);
    }
    rigRoot = null;
    rigId = null;
    rigParts = null;
    guardMesh = null;
    rigScene = null;
  }

  function hide3D() {
    if (rigRoot) rigRoot.visible = false;
    if (guardMesh) guardMesh.visible = false;
  }

  function makeMat(hex, rough, metal, emissive, emissiveInt) {
    return new THREE.MeshStandardMaterial({
      color: hex,
      roughness: rough !== undefined ? rough : 0.72,
      metalness: metal !== undefined ? metal : 0.12,
      emissive: emissive || 0x000000,
      emissiveIntensity: emissiveInt || 0,
    });
  }

  const FOLLOWER_GLB_IDS = {
    wolf: 'followers/pet_wolf',
    imp: 'followers/pet_imp',
    golem: 'followers/pet_golem',
    spirit: 'followers/pet_spirit',
    sellsword: 'followers/merc_sellsword',
    ranger: 'followers/merc_ranger',
    battlemage: 'followers/merc_mage',
    berserker: 'followers/merc_berserker',
  };

  function makeGlbHolder(rec) {
    const holder = new THREE.Group();
    const mesh = new THREE.Mesh(rec.geometry, rec.materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    holder.add(mesh);
    return { holder: holder, mesh: mesh };
  }

  function tryUpgradeRigToGlb(def, root, parts) {
    const modelId = FOLLOWER_GLB_IDS[def.id];
    const lib = RS.ModelLibrary;
    if (!modelId || !lib || !lib.available || !lib.load) return;
    const apply = function (rec) {
      if (!rec || rec.status !== 'ready' || rec.kind !== 'static' || !rec.geometry) return;
      if (rigRoot !== root || rigId !== def.id) return;
      if (parts.isGlb) return;
      while (root.children.length) {
        const oldChild = root.children[0];
        root.remove(oldChild);
        disposeObjectResources(oldChild);
      }
      const built = makeGlbHolder(rec);
      built.mesh.userData.sharedGlb = true;
      root.add(built.holder);
      parts.isGlb = true;
      parts.glbHolder = built.holder;
      parts.glbMesh = built.mesh;
      parts.legs = [];
      parts.weapon = null;
      parts.aura = null;
    };
    const existing = lib.get ? lib.get(modelId) : null;
    if (existing && existing.status === 'ready') {
      apply(existing);
    } else {
      lib.load(modelId, apply);
    }
  }

  function buildRig(def) {
    const g = new THREE.Group();
    const parts = { body: null, head: null, weapon: null, legs: [], aura: null };
    const mainC = new THREE.Color(def.color);
    const accC = new THREE.Color(def.accent);
    const mMain = makeMat(mainC, 0.72, 0.15);
    const mAcc = makeMat(accC, 0.45, 0.35, accC, def.type === 'pet' && (def.id === 'imp' || def.id === 'spirit' || def.id === 'golem') ? 0.35 : 0.08);
    const mDark = makeMat(0x2a2623, 0.85, 0.1);
    const mSkin = makeMat(0xe5bfa0, 0.75, 0.05);

    if (def.id === 'wolf') {
      // Quadruped wolf
      const body = new THREE.Mesh(new THREE.BoxGeometry(26, 11, 12), mMain);
      body.position.set(0, 12, 0);
      body.castShadow = true;
      g.add(body);
      const head = new THREE.Mesh(new THREE.BoxGeometry(11, 9, 9), mMain);
      head.position.set(14, 16, 0);
      g.add(head);
      const snout = new THREE.Mesh(new THREE.BoxGeometry(6, 5, 5), mAcc);
      snout.position.set(20, 14.5, 0);
      g.add(snout);
      const earL = new THREE.Mesh(new THREE.ConeGeometry(2.2, 5, 4), mMain);
      earL.position.set(13, 22, -3.2); g.add(earL);
      const earR = earL.clone(); earR.position.z = 3.2; g.add(earR);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(10, 3.5, 3.5), mAcc);
      tail.position.set(-15, 14, 0); tail.rotation.z = 0.4; g.add(tail);
      const legPos = [[9, 5, -4], [9, 5, 4], [-9, 5, -4], [-9, 5, 4]];
      for (let i = 0; i < legPos.length; i++) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(3.6, 10, 3.6), mDark);
        leg.position.set(legPos[i][0], legPos[i][1], legPos[i][2]);
        g.add(leg);
        parts.legs.push(leg);
      }
      parts.body = body; parts.head = head;
    } else if (def.id === 'imp') {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(5, 7, 14, 6), mMain);
      body.position.set(0, 18, 0);
      body.castShadow = true;
      g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(5.5, 8, 6), mMain);
      head.position.set(0, 28, 0);
      g.add(head);
      const hornL = new THREE.Mesh(new THREE.ConeGeometry(1.6, 6, 4), mAcc);
      hornL.position.set(1, 34, -3.2); hornL.rotation.x = -0.35; g.add(hornL);
      const hornR = hornL.clone(); hornR.position.z = 3.2; hornR.rotation.x = 0.35; g.add(hornR);
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(2, 10, 10), mAcc);
      wingL.position.set(-6, 22, -7); wingL.rotation.y = 0.5; g.add(wingL);
      const wingR = wingL.clone(); wingR.position.z = 7; wingR.rotation.y = -0.5; g.add(wingR);
      parts.body = body; parts.head = head; parts.weapon = wingL;
    } else if (def.id === 'golem') {
      const torso = new THREE.Mesh(new THREE.BoxGeometry(18, 22, 22), mMain);
      torso.position.set(0, 24, 0); torso.castShadow = true; g.add(torso);
      const core = new THREE.Mesh(new THREE.BoxGeometry(19.2, 7, 7), mAcc);
      core.position.set(0, 25, 0); g.add(core);
      const head = new THREE.Mesh(new THREE.BoxGeometry(11, 9, 11), mMain);
      head.position.set(1, 39, 0); g.add(head);
      const armL = new THREE.Mesh(new THREE.BoxGeometry(8, 22, 8), mMain);
      armL.position.set(2, 20, -15); g.add(armL);
      const armR = armL.clone(); armR.position.z = 15; g.add(armR);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(8, 13, 8), mDark);
      legL.position.set(0, 6.5, -6); g.add(legL);
      const legR = legL.clone(); legR.position.z = 6; g.add(legR);
      parts.body = torso; parts.head = head; parts.weapon = armR; parts.legs.push(legL, legR);
    } else if (def.id === 'spirit') {
      const body = new THREE.Mesh(new THREE.OctahedronGeometry(9, 1), mMain);
      body.position.set(0, 24, 0);
      g.add(body);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(13, 1.4, 6, 16), mAcc);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 24, 0);
      g.add(ring);
      parts.body = body; parts.aura = ring;
    } else {
      // Humanoid mercenary (sellsword, ranger, battlemage, berserker)
      const legL = new THREE.Mesh(new THREE.BoxGeometry(5, 13, 5), mDark);
      legL.position.set(0, 6.5, -3.5); g.add(legL);
      const legR = legL.clone(); legR.position.z = 3.5; g.add(legR);
      parts.legs.push(legL, legR);

      const torso = new THREE.Mesh(new THREE.BoxGeometry(11, 16, 13), mMain);
      torso.position.set(0, 21, 0); torso.castShadow = true; g.add(torso);
      const head = new THREE.Mesh(new THREE.BoxGeometry(8.5, 8.5, 8.5), mSkin);
      head.position.set(0, 33.5, 0); g.add(head);

      // Headgear & weapon by archetype
      if (def.id === 'sellsword') {
        const helm = new THREE.Mesh(new THREE.BoxGeometry(9.5, 6, 9.5), mAcc);
        helm.position.set(0, 36.5, 0); g.add(helm);
        const sword = new THREE.Mesh(new THREE.BoxGeometry(18, 2.2, 2.2), mAcc);
        sword.position.set(11, 22, 8); g.add(sword);
        const shield = new THREE.Mesh(new THREE.BoxGeometry(2.5, 13, 9), mAcc);
        shield.position.set(6, 21, -8); g.add(shield);
        parts.weapon = sword;
      } else if (def.id === 'ranger') {
        const hood = new THREE.Mesh(new THREE.ConeGeometry(6.5, 9, 5), mMain);
        hood.position.set(0, 39, 0); g.add(hood);
        const bow = new THREE.Mesh(new THREE.TorusGeometry(9, 1.3, 5, 10, Math.PI), mAcc);
        bow.rotation.z = -Math.PI / 2;
        bow.position.set(8, 22, 6); g.add(bow);
        parts.weapon = bow;
      } else if (def.id === 'battlemage') {
        const hat = new THREE.Mesh(new THREE.ConeGeometry(7.5, 13, 6), mMain);
        hat.position.set(0, 42, 0); g.add(hat);
        const staff = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 28, 6), mDark);
        staff.position.set(7, 22, 8); g.add(staff);
        const orb = new THREE.Mesh(new THREE.SphereGeometry(3.2, 8, 6), mAcc);
        orb.position.set(7, 36, 8); g.add(orb);
        parts.weapon = staff; parts.aura = orb;
      } else {
        // berserker
        const helm = new THREE.Mesh(new THREE.BoxGeometry(9.6, 5.5, 9.6), mDark);
        helm.position.set(0, 36.5, 0); g.add(helm);
        const axe = new THREE.Mesh(new THREE.BoxGeometry(20, 8, 2.2), mAcc);
        axe.position.set(12, 23, 8); g.add(axe);
        parts.weapon = axe;
      }
      parts.body = torso; parts.head = head;
    }

    return { root: g, parts: parts };
  }

  const _Y = (typeof THREE !== 'undefined') ? new THREE.Vector3(0, 1, 0) : null;

  function sync3D(scene3d, opts) {
    if (typeof THREE === 'undefined' || !scene3d || !scene3d.scene) return;
    const mode = (opts && opts.mode) || 'raid';
    if (mode === 'title' || !active) {
      hide3D();
      return;
    }
    if (rigScene && rigScene !== scene3d.scene) disposeRig();
    if (!rigRoot || rigId !== active.id) {
      disposeRig();
      const built = buildRig(active.def);
      rigRoot = built.root;
      rigParts = built.parts;
      rigId = active.id;
      rigScene = scene3d.scene;
      rigScene.add(rigRoot);
      tryUpgradeRigToGlb(active.def, rigRoot, rigParts);

      guardMesh = new THREE.Mesh(
        new THREE.RingGeometry(18, 23, 24),
        new THREE.MeshBasicMaterial({ color: 0xffd87a, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
      );
      guardMesh.rotation.x = -Math.PI / 2;
      guardMesh.visible = false;
      rigScene.add(guardMesh);
    }

    const h = (scene3d.world && scene3d.world.isDungeon)
      ? 0
      : (scene3d.meshHeightRaw ? scene3d.meshHeightRaw(active.x, active.y) : 0);

    rigRoot.visible = true;
    const time = (opts && opts.time) || 0;
    const floatY = (active.id === 'spirit' || active.id === 'imp') ? Math.sin(time * 4.5) * 3.5 : 0;
    rigRoot.position.set(active.x, h + floatY, active.y);

    if (!active.alive) {
      const fall = U.clamp(active.deathT / 0.5, 0, 1);
      rigRoot.rotation.set(0, -active.angle, fall * (Math.PI / 2));
      rigRoot.position.y = h + Math.max(0, 6 * (1 - fall));
    } else {
      if (_Y) rigRoot.quaternion.setFromAxisAngle(_Y, -active.angle);
      if (rigParts && rigParts.isGlb && rigParts.glbHolder) {
        const stride = active.stride || 0;
        const bob = Math.abs(Math.sin(time * 10)) * 2.4 * stride;
        const sway = Math.sin(time * 10) * 0.06 * stride;
        const lean = -0.07 * stride;
        const atk = active.attackAnimT > 0 ? Math.sin((active.attackAnimT / 0.28) * Math.PI) : 0;
        const breathe = Math.sin(time * 3.2) * 0.015;
        rigParts.glbHolder.position.set(atk * 7.5, bob, 0);
        rigParts.glbHolder.rotation.set(sway, atk * 0.14, lean - atk * 0.22);
        rigParts.glbHolder.scale.set(1, 1 + breathe, 1);
      } else if (rigParts) {
        // Animate legs
        const stride = active.stride || 0;
        for (let i = 0; i < rigParts.legs.length; i++) {
          rigParts.legs[i].rotation.z = Math.sin(time * 12 + i * Math.PI) * 0.45 * stride;
        }
        // Weapon lunge/swing
        if (rigParts.weapon) {
          const sw = active.attackAnimT > 0 ? Math.sin((active.attackAnimT / 0.28) * Math.PI) * 0.85 : 0;
          rigParts.weapon.rotation.z = -sw;
        }
        if (rigParts.aura) {
          rigParts.aura.rotation.z = time * 2.4;
        }
      }
    }

    // Guard ring on terrain
    if (guardMesh) {
      if (active.alive && active.stance === 'guard') {
        const gh = (scene3d.world && scene3d.world.isDungeon)
          ? 0
          : (scene3d.meshHeightRaw ? scene3d.meshHeightRaw(active.guardX, active.guardY) : 0);
        guardMesh.visible = true;
        guardMesh.position.set(active.guardX, gh + 1.2, active.guardY);
        const s = 1 + Math.sin(time * 4) * 0.08;
        guardMesh.scale.set(s, s, 1);
      } else {
        guardMesh.visible = false;
      }
    }
  }

  // ------------------------------------------------------- 2D Overlay & Minimap
  function draw2D(ctx, W, H, cam, time) {
    if (!ctx || !cam) return;
    ctx.save();
    // Apply same world->screen projection as WorldLife/Render
    const zoom = cam.zoom || 1;
    ctx.translate(W * 0.5, H * 0.5);
    ctx.scale(zoom, zoom);
    ctx.translate(-cam.x, -cam.y);

    // AoE pulse rings
    for (let i = 0; i < pulses.length; i++) {
      const pu = pulses[i];
      const alpha = Math.max(0, 1 - pu.t / pu.dur);
      ctx.beginPath();
      ctx.arc(pu.x, pu.y, pu.r, 0, TAU);
      ctx.strokeStyle = pu.color;
      ctx.globalAlpha = alpha * 0.75;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Follower projectiles
    for (let i = 0; i < projectiles.length; i++) {
      const b = projectiles[i];
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.fillStyle = b.color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Active follower world HP bar & guard post indicator
    if (active && active.alive) {
      if (active.stance === 'guard') {
        ctx.beginPath();
        ctx.arc(active.guardX, active.guardY, 22, 0, TAU);
        ctx.strokeStyle = 'rgba(255, 216, 122, 0.55)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Compact HP bar above follower when damaged or in combat
      if (active.hp < active.maxHp || active.target) {
        const bw = 36, bh = 4;
        const bx = active.x - bw * 0.5;
        const by = active.y - 42;
        ctx.fillStyle = 'rgba(12, 10, 8, 0.8)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        const pct = U.clamp(active.hp / Math.max(1, active.maxHp), 0, 1);
        ctx.fillStyle = pct > 0.45 ? '#55d98a' : (pct > 0.2 ? '#f0b84c' : '#e85252');
        ctx.fillRect(bx, by, bw * pct, bh);
      }
    }

    ctx.restore();
  }

  function drawMinimapDot(c, x0, y0, s) {
    if (!c || !active || !active.alive) return;
    const fx = x0 + active.x * s;
    const fy = y0 + active.y * s;
    c.save();
    c.beginPath();
    c.arc(fx, fy, 3.2, 0, TAU);
    c.fillStyle = '#5ee8ff';
    c.fill();
    c.strokeStyle = '#0e1720';
    c.lineWidth = 1.2;
    c.stroke();
    c.restore();
  }

  // ------------------------------------------------------- HUD Command Bar
  function wireHud() {
    if (hudWired) return;
    hudEl = document.getElementById('hud-follower');
    if (!hudEl) return;
    hudWired = true;

    hudEl.addEventListener('click', function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-stance]') : null;
      if (!btn) return;
      ev.stopPropagation();
      setStance(btn.getAttribute('data-stance'));
    });

    // Desktop hotkeys: Z = Follow, X = Attack, C = Guard
    window.addEventListener('keydown', function (ev) {
      if (!active || !active.alive || ev.repeat) return;
      const tag = ev.target && ev.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (RS.Pause && RS.Pause.isOpen && RS.Pause.isOpen()) return;
      if (RS.LootUI && RS.LootUI.isOpen && RS.LootUI.isOpen()) return;
      if (ev.code === 'KeyZ') setStance('follow');
      else if (ev.code === 'KeyX') setStance('attack');
      else if (ev.code === 'KeyC') setStance('guard');
    });
  }

  function syncHudButtons() {
    if (!hudEl) return;
    const stance = active ? active.stance : getStore().stance;
    const btns = hudEl.querySelectorAll('[data-stance]');
    for (let i = 0; i < btns.length; i++) {
      const on = btns[i].getAttribute('data-stance') === stance;
      btns[i].classList.toggle('active', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function updateHud() {
    if (!hudEl) hudEl = document.getElementById('hud-follower');
    if (!hudEl) return;
    if (!active) {
      hudEl.classList.add('hidden');
      return;
    }
    hudEl.classList.remove('hidden');
    hudEl.classList.toggle('is-fallen', !active.alive);

    const nameEl = document.getElementById('hud-fol-name');
    const lvEl = document.getElementById('hud-fol-lv');
    const fillEl = document.getElementById('hud-fol-hp-fill');
    const hpTxtEl = document.getElementById('hud-fol-hp-txt');
    const badgeEl = document.getElementById('hud-fol-dot');

    if (nameEl) nameEl.textContent = active.def.name;
    if (lvEl) lvEl.textContent = 'LV ' + active.level;
    if (badgeEl) badgeEl.style.background = active.def.accent;
    const pct = active.alive ? U.clamp((active.hp / Math.max(1, active.maxHp)) * 100, 0, 100) : 0;
    if (fillEl) fillEl.style.width = pct.toFixed(1) + '%';
    if (hpTxtEl) hpTxtEl.textContent = active.alive ? (Math.ceil(active.hp) + '/' + active.maxHp) : 'FALLEN';
    syncHudButtons();
  }

  // ------------------------------------------------------- Home Base Panel
  let homeWired = false;
  let homeToastT = null;

  function showHomeToast(msg, tone) {
    const t = document.getElementById('followers-toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'followers-toast ' + (tone || 'ok');
    clearTimeout(homeToastT);
    homeToastT = setTimeout(function () {
      t.classList.add('hidden');
    }, 2600);
  }

  function wireHomePanel() {
    if (homeWired) return;
    const panel = document.getElementById('panel-followers');
    if (!panel) return;
    homeWired = true;

    panel.addEventListener('click', function (ev) {
      const fBtn = ev.target.closest('[data-fol-filter]');
      if (fBtn) {
        homeFilter = fBtn.getAttribute('data-fol-filter') || 'all';
        renderHomePanel();
        return;
      }
      const stBtn = ev.target.closest('[data-fol-stance]');
      if (stBtn) {
        setStance(stBtn.getAttribute('data-fol-stance'), true);
        renderHomePanel();
        return;
      }
      const actBtn = ev.target.closest('[data-fol-act]');
      if (!actBtn) return;
      const act = actBtn.getAttribute('data-fol-act');
      const id = actBtn.getAttribute('data-fol-id');
      const slot = actBtn.getAttribute('data-fol-slot');
      let res = null;
      if (act === 'unlock') res = unlock(id);
      else if (act === 'deploy') res = setActive(id);
      else if (act === 'dismiss') res = setActive(null);
      else if (act === 'revive') res = revive(id);
      else if (act === 'upgrade') res = upgrade(id, slot);
      if (res) {
        showHomeToast(res.msg, res.ok ? 'ok' : 'err');
        if (RS.Home && RS.Home.renderAll) RS.Home.renderAll();
        else renderHomePanel();
      }
    });
  }

  function renderHomePanel() {
    wireHomePanel();
    const st = getStore();
    const coins = getCoins();
    let unlockedCount = 0;
    for (let i = 0; i < ROSTER.length; i++) {
      if (getEntry(ROSTER[i].id).unlocked) unlockedCount++;
    }

    const tabCount = document.getElementById('followers-tab-count');
    if (tabCount) {
      const actDef = st.activeId ? getDef(st.activeId) : null;
      tabCount.textContent = actDef ? ('1/' + unlockedCount) : (unlockedCount + '/' + ROSTER.length);
    }

    const tagEl = document.getElementById('followers-coins-tag');
    if (tagEl) tagEl.textContent = coins.toLocaleString() + ' gp';

    const filtersEl = document.getElementById('followers-filters');
    if (filtersEl) {
      const fOpts = [
        { id: 'all', label: 'ALL (' + ROSTER.length + ')' },
        { id: 'pet', label: 'PETS (4)' },
        { id: 'merc', label: 'MERCENARIES (4)' },
      ];
      filtersEl.innerHTML = fOpts.map(function (f) {
        return '<button type="button" class="fol-filter-btn' + (homeFilter === f.id ? ' active' : '') +
          '" data-fol-filter="' + f.id + '">' + f.label + '</button>';
      }).join('') +
        '<div class="fol-stance-pref">' +
        '<span>DEFAULT STANCE:</span>' +
        ['follow', 'attack', 'guard'].map(function (sn) {
          return '<button type="button" class="fol-st-btn' + (st.stance === sn ? ' active' : '') +
            '" data-fol-stance="' + sn + '">' + sn.toUpperCase() + '</button>';
        }).join('') +
        '</div>';
    }

    const listEl = document.getElementById('followers-list');
    if (!listEl) return;

    const cards = [];
    for (let i = 0; i < ROSTER.length; i++) {
      const def = ROSTER[i];
      if (homeFilter !== 'all' && def.type !== homeFilter) continue;
      const e = getEntry(def.id);
      const s = computeStats(def.id, e);
      const isActive = st.activeId === def.id && e.unlocked && !e.fallen;
      const canAfford = coins >= def.cost;
      const xpPct = e.level >= MAX_LEVEL ? 100 : Math.min(100, Math.round((e.xp / Math.max(1, s.xpNeed)) * 100));

      let headBadge = '';
      if (!e.unlocked) headBadge = '<span class="fol-badge locked">' + (def.type === 'pet' ? 'PET' : 'MERC') + '</span>';
      else if (e.fallen) headBadge = '<span class="fol-badge fallen">FALLEN</span>';
      else if (isActive) headBadge = '<span class="fol-badge deployed">ACTIVE</span>';
      else headBadge = '<span class="fol-badge ready">READY</span>';

      let actionsHtml = '';
      if (!e.unlocked) {
        actionsHtml = '<button type="button" class="fol-btn primary' + (canAfford ? '' : ' disabled') +
          '" data-fol-act="unlock" data-fol-id="' + def.id + '">' +
          (def.type === 'pet' ? 'TAME' : 'HIRE') + ' · ' + def.cost + ' gp</button>';
      } else if (e.fallen) {
        const fee = reviveCost(def.id);
        const free = coins < fee;
        actionsHtml = '<button type="button" class="fol-btn revive" data-fol-act="revive" data-fol-id="' + def.id + '">REVIVE · ' +
          (free ? 'FREE AID' : (fee + ' gp')) + '</button>';
      } else if (isActive) {
        actionsHtml = '<button type="button" class="fol-btn secondary" data-fol-act="dismiss" data-fol-id="' + def.id + '">BENCH</button>';
      } else {
        actionsHtml = '<button type="button" class="fol-btn primary" data-fol-act="deploy" data-fol-id="' + def.id + '">DEPLOY</button>';
      }

      let upgradesHtml = '';
      if (e.unlocked) {
        const slots = ['weapon', 'armor', 'relic'];
        upgradesHtml = '<div class="fol-upgrades">' + slots.map(function (sl, idx) {
          const tier = e[sl] || 0;
          const cost = upgradeCost(def.id, sl);
          const maxed = tier >= MAX_UPGRADE;
          const ok = !maxed && coins >= cost;
          return '<button type="button" class="fol-upg-btn' + (maxed ? ' maxed' : (ok ? '' : ' dim')) +
            '" data-fol-act="upgrade" data-fol-id="' + def.id + '" data-fol-slot="' + sl + '"' +
            (maxed ? ' disabled' : '') + '>' +
            '<span class="u-lbl">' + def.gearLabels[idx] + '</span>' +
            '<span class="u-tier">+' + tier + '/' + MAX_UPGRADE + '</span>' +
            '<span class="u-cost">' + (maxed ? 'MAX' : (cost + ' gp')) + '</span>' +
            '</button>';
        }).join('') + '</div>';
      }

      cards.push(
        '<article class="fol-card' + (isActive ? ' active' : '') + (e.fallen ? ' fallen' : '') + (!e.unlocked ? ' locked' : '') + '">' +
          '<div class="fol-card-head">' +
            '<span class="fol-swatch" style="color:' + (def.accent || '#ffd87a') + ';background:color-mix(in srgb,' + (def.color || '#6b5b43') + ' 55%,#120e0a);border-color:' + def.accent + '" aria-hidden="true">' + folIconSvg(def) + '</span>' +
            '<div class="fol-title-col">' +
              '<div class="fol-name-row"><strong>' + def.name + '</strong>' + headBadge + '</div>' +
              '<div class="fol-sub">' + def.title + ' · ' + def.role + (e.unlocked ? (' · LV ' + e.level) : '') + '</div>' +
            '</div>' +
            '<div class="fol-head-act">' + actionsHtml + '</div>' +
          '</div>' +
          '<p class="fol-desc">' + def.desc + '</p>' +
          '<div class="fol-stats">' +
            '<span>HP <b>' + s.maxHp + '</b></span>' +
            '<span>ATK <b>' + s.dmg + '</b></span>' +
            '<span>DEF <b>' + Math.round(s.defPct * 100) + '%</b></span>' +
            '<span>STYLE <b>' + def.style.toUpperCase() + '</b></span>' +
            (e.unlocked ? ('<span>KILLS <b>' + (e.kills || 0) + '</b></span>') : '') +
          '</div>' +
          '<div class="fol-ability"><b>' + def.ability.name + ':</b> ' + def.ability.desc + '</div>' +
          (e.unlocked
            ? '<div class="fol-xp-row"><div class="fol-xp-bar"><span style="width:' + xpPct + '%"></span></div><em>' +
              (e.level >= MAX_LEVEL ? 'MAX LV' : (e.xp + '/' + s.xpNeed + ' XP')) + '</em></div>'
            : '') +
          upgradesHtml +
        '</article>'
      );
    }

    listEl.innerHTML = cards.join('');
  }

  function folIconSvg(def) {
    const open = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    let body;
    if (def.type === 'pet') {
      // paw
      body = '<circle cx="7" cy="9" r="1.8"/><circle cx="12" cy="6.8" r="1.8"/><circle cx="17" cy="9" r="1.8"/><path d="M12 11.5c-3 0-5.2 2.4-5.2 4.6 0 1.6 1.3 2.6 2.8 2.2l2.4-.7 2.4.7c1.5.4 2.8-.6 2.8-2.2 0-2.2-2.2-4.6-5.2-4.6z"/>';
    } else if (def.style === 'ranged') {
      body = '<path d="M6 4c7 3 7 13 0 16"/><path d="M6 4v16"/><path d="M4 12h15"/><path d="M16 9l3 3-3 3"/>';
    } else if (def.style === 'magic') {
      body = '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 16.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>';
    } else if (/tank|bruiser/i.test(def.role || '')) {
      body = '<path d="M12 3l7 2.5v5.2c0 4.6-3 8.3-7 10.3-4-2-7-5.7-7-10.3V5.5z"/><path d="M12 7v9M8.5 10.5h7"/>';
    } else {
      body = '<path d="M5 19l9-9"/><path d="M14 4l6 6-2.5 2.5-6-6z"/><path d="M4 16l4 4"/>';
    }
    return open + body + '</svg>';
  }

  RS.Followers = {
    ROSTER: ROSTER,
    getDef: getDef,
    defaultState: defaultState,
    sanitizeSave: sanitizeSave,
    getActive: getActive,
    startRaid: startRaid,
    stopRaid: stopRaid,
    onWorldSwap: onWorldSwap,
    update: update,
    sync3D: sync3D,
    draw2D: draw2D,
    drawMinimapDot: drawMinimapDot,
    onPlayerDamage: onPlayerDamage,
    interceptEnemyStrike: interceptEnemyStrike,
    interceptEnemyProjectile: interceptEnemyProjectile,
    projectileContactT: projectileContactT,
    applyProjectileContact: applyProjectileContact,
    setStance: setStance,
    unlock: unlock,
    setActive: setActive,
    revive: revive,
    upgrade: upgrade,
    renderHomePanel: renderHomePanel,
  };
})();


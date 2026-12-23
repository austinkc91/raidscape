// Raidscape — OSRS-style Wilderness zone (Step 16).
// Darker, ruined northern badlands with rising Wilderness depth (Lvl 1–50),
// ditch crossing warning modal, skulled full-loot death piles AI raiders can
// plunder, depth-scaled loot & threats, and teleport block past Level 20.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U || {
    clamp: function (v, a, b) { return v < a ? a : (v > b ? b : v); },
    lerp: function (a, b, t) { return a + (b - a) * t; },
  };

  // ---------------------------------------------------------------- geometry
  // Northern-eastern ruined wastes: stays clear of safe edge spawns (Moon Gate
  // at x=12000, Oldwood at x=3600) while encompassing Emberdeep & Frostpeak.
  const BOUNDS = {
    minX: 13200,
    maxX: 23600,
    minY: 200,
    ditchY: 4600,
  };
  const MAX_LEVEL = 50;
  const TELEBLOCK_LEVEL = 20;
  const TELEBLOCK_Y = Math.round(BOUNDS.ditchY - (TELEBLOCK_LEVEL / MAX_LEVEL) * (BOUNDS.ditchY - BOUNDS.minY));
  const DEEP_ABYSS_Y = Math.round(BOUNDS.ditchY - (35 / MAX_LEVEL) * (BOUNDS.ditchY - BOUNDS.minY));

  const RAIDER_NAMES = [
    'PKer: Grimblade',
    'Skullhunter Vex',
    'Wildy Reaver',
    'PKer: Ashveil',
    'Bounty Stalker',
    'Chaos Zealot',
    'Revenant Knight',
    'Abyssal PKer',
  ];

  // Top-tier rare items that can drop in deep Wilderness (filtered against RS.ITEMS at runtime).
  const DEEP_LEGENDARY_POOL = [
    'abyssal_relic', 'wildy_emblem', 'revenant_ether',
    'obsidian_greatsword', 'staff_void', 'sovereign_blade',
    'archon_staff', 'titan', 'void_core',
    'wyrmward_helm', 'wyrmward_platebody',
  ];

  const state = {
    active: false,
    world: null,
    player: null,
    combat: null,
    lootSys: null,
    raid: null,
    level: 0,
    maxLevelReached: 0,
    inWilderness: false,
    skulled: false,
    warningAccepted: false,
    modalOpen: false,
    pendingSide: null, // 'south' | 'west'
    declineCd: 0,
    envBlend: 0,
    lastTeleblockMsgT: -99,
    raiderRespawnT: 0,
    plunderCheckT: 0,
    activePiles: [],
    raiders: [],
    el: null,
  };

  // --------------------------------------------------------------- level math
  function levelAt(x, y) {
    if (x < BOUNDS.minX || x > BOUNDS.maxX || y > BOUNDS.ditchY) return 0;
    const span = Math.max(1, BOUNDS.ditchY - BOUNDS.minY);
    const t = U.clamp((BOUNDS.ditchY - y) / span, 0, 1);
    return U.clamp(1 + Math.floor(t * MAX_LEVEL), 1, MAX_LEVEL);
  }

  function isInside(x, y) {
    return levelAt(x, y) > 0;
  }

  function isTeleportBlocked(x, y) {
    if (x === undefined || y === undefined) {
      if (!state.player) return false;
      x = state.player.x;
      y = state.player.y;
    }
    if (state.world && (state.world.isDungeon||state.world.continentProfile)) return false;
    return levelAt(x, y) > TELEBLOCK_LEVEL;
  }

  function getRiskProfile(lvl) {
    if (lvl <= 0) {
      return { tier: 0, label: 'SAFE', color: '#8fe4a0', extraRollChance: 0, tierBump: 0, rareChance: 0, hpMul: 1, dmgMul: 1 };
    }
    if (lvl <= 10) {
      return { tier: 1, label: 'LOW WILDY', color: '#f0b868', extraRollChance: 0.45, tierBump: 0.35, rareChance: 0.08, hpMul: 1.15, dmgMul: 1.12 };
    }
    if (lvl <= 20) {
      return { tier: 2, label: 'MID WILDY', color: '#f0824a', extraRollChance: 0.90, tierBump: 0.65, rareChance: 0.16, hpMul: 1.32, dmgMul: 1.24 };
    }
    if (lvl <= 35) {
      return { tier: 3, label: 'DEEP WILDY', color: '#e64949', extraRollChance: 1.45, tierBump: 1.0, rareChance: 0.28, hpMul: 1.55, dmgMul: 1.40 };
    }
    return { tier: 4, label: 'ABYSSAL WILDY', color: '#d85cff', extraRollChance: 2.0, tierBump: 1.35, rareChance: 0.42, hpMul: 1.85, dmgMul: 1.58 };
  }

  // ------------------------------------------------------------------ DOM / UI
  function bindDom() {
    if (state.el) return state.el;
    const el = {
      badge: document.getElementById('hud-wilderness-badge'),
      lvl: document.getElementById('hwb-wildy-lvl'),
      risk: document.getElementById('hwb-wildy-risk'),
      tele: document.getElementById('hwb-wildy-tele'),
      modal: document.getElementById('wilderness-warning-modal'),
      atRisk: document.getElementById('ww-at-risk-val'),
      btnCross: document.getElementById('ww-btn-cross'),
      btnBack: document.getElementById('ww-btn-back'),
    };
    if (el.btnCross) {
      el.btnCross.addEventListener('click', function () { acceptDitchCross(); });
    }
    if (el.btnBack) {
      el.btnBack.addEventListener('click', function () { declineDitchCross(); });
    }
    window.addEventListener('keydown', function (e) {
      if (!state.modalOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        declineDitchCross();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        acceptDitchCross();
      }
    });
    state.el = el;
    return el;
  }

  function calcAtRiskValue() {
    if (!state.lootSys || !state.lootSys.inv) return 0;
    const inv = state.lootSys.inv;
    let total = inv.carriedValue ? inv.carriedValue() : 0;
    if (inv.equipped) {
      const slots = Object.keys(inv.equipped);
      for (let i = 0; i < slots.length; i++) {
        const id = inv.equipped[slots[i]];
        const def = id && RS.ITEMS ? RS.ITEMS[id] : null;
        if (def && def.value) total += def.value;
      }
    } else if (inv.weapon && RS.ITEMS && RS.ITEMS[inv.weapon]) {
      total += RS.ITEMS[inv.weapon].value || 0;
    }
    if (inv.consumables) {
      for (let i = 0; i < inv.consumables.length; i++) {
        const s = inv.consumables[i];
        const def = RS.ITEMS && RS.ITEMS[s.id];
        if (def && def.value) total += def.value * (s.count || 1);
      }
    }
    return total;
  }

  function openWarningModal(side) {
    const el = bindDom();
    if (!el.modal) {
      state.warningAccepted = true;
      return;
    }
    state.modalOpen = true;
    state.pendingSide = side || 'south';
    if (el.atRisk) {
      const val = calcAtRiskValue();
      el.atRisk.textContent = RS.Items && RS.Items.fmtValue ? RS.Items.fmtValue(val) : (val + ' gp');
    }
    el.modal.classList.remove('hidden');
    el.modal.setAttribute('aria-hidden', 'false');
    if (RS.Audio && RS.Audio.alert) RS.Audio.alert('wilderness');
  }

  function closeWarningModal() {
    const el = bindDom();
    state.modalOpen = false;
    if (el.modal) {
      el.modal.classList.add('hidden');
      el.modal.setAttribute('aria-hidden', 'true');
    }
  }

  // If a ditch crossing dropped the player inside border rocks/pillars, spiral
  // outward to the nearest clear spot that stays on the intended side.
  function unstickFromDitch(p, sideOk) {
    const world = state.world;
    if (!p || !world || !world.isBlocked || world.isDungeon) return;
    if (!world.isBlocked(p.x, p.y, 15)) return;
    for (let ring = 12; ring <= 480; ring += 12) {
      const steps = Math.max(12, Math.round(ring / 6));
      let best = null, bestD = Infinity;
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2;
        const px = p.x + Math.cos(a) * ring, py = p.y + Math.sin(a) * ring;
        if (!sideOk(px, py)) continue;
        if (world.isBlocked(px, py, 17)) continue;
        const d = Math.hypot(px - p.x, py - p.y);
        if (d < bestD) { bestD = d; best = { x: px, y: py }; }
      }
      if (best) { p.x = best.x; p.y = best.y; return; }
    }
  }

  function acceptDitchCross() {
    closeWarningModal();
    state.warningAccepted = true;
    state.skulled = true;
    const p = state.player;
    if (p) {
      if (state.pendingSide === 'west') {
        p.x = Math.max(p.x, BOUNDS.minX + 46);
      } else {
        p.y = Math.min(p.y, BOUNDS.ditchY - 46);
      }
      if (state.pendingSide === 'west') unstickFromDitch(p, function (x) { return x > BOUNDS.minX; });
      else unstickFromDitch(p, function (x, y) { return y < BOUNDS.ditchY; });
      if (RS.Render) {
        RS.Render.spawnShockwave(p.x, p.y, 72);
        RS.Render.spawnFloat('☠ ENTERED WILDERNESS', p.x, p.y - 40, '#ff5a5a', 15);
      }
    }
    if (RS.UI && RS.UI.toast) {
      RS.UI.toast('☠ You crossed the Wilderness Ditch! Full-loot risk active — teleports blocked past Lvl 20.', 'danger');
    }
    updateHudBadge();
  }

  function declineDitchCross() {
    closeWarningModal();
    state.declineCd = 2.5;
    const p = state.player;
    if (p) {
      if (state.pendingSide === 'west') {
        p.x = Math.min(p.x, BOUNDS.minX - 68);
      } else {
        p.y = Math.max(p.y, BOUNDS.ditchY + 68);
      }
      if (state.pendingSide === 'west') unstickFromDitch(p, function (x) { return x < BOUNDS.minX; });
      else unstickFromDitch(p, function (x, y) { return y > BOUNDS.ditchY; });
      p.vx = 0;
      p.vy = 0;
    }
    if (RS.Audio && RS.Audio.click) RS.Audio.click();
  }

  function updateHudBadge() {
    const el = bindDom();
    const liveWorld = (state.combat && state.combat.world) || state.world;
    const inDungeon = !!(liveWorld && liveWorld.isDungeon);
    updateDungeonBadge(liveWorld, inDungeon);
    if (!el.badge) return;
    const show = state.active && !inDungeon && (state.level > 0 || state.skulled);
    el.badge.classList.toggle('hidden', !show);
    if (!show) return;

    const lvl = state.level;
    const prof = getRiskProfile(lvl);
    // Badge panel styling must follow the SAME tier boundary as the label and
    // colour above (getRiskProfile): deep = tier 3 (21-35), abyss = tier 4
    // (36+, y <= DEEP_ABYSS_Y). The old `lvl >= 35` test tinted the whole
    // Lvl 35 band with the abyssal purple panel while its label still read
    // "DEEP WILDY" in tier-3 red — a two-tone danger cue at one spot.
    el.badge.classList.toggle('deep', prof.tier === 3);
    el.badge.classList.toggle('abyss', prof.tier >= 4);
    if (el.lvl) {
      el.lvl.textContent = lvl > 0 ? ('☠ WILDY LVL ' + lvl) : '☠ SKULLED';
      el.lvl.style.color = lvl > 0 ? prof.color : '#ff7b7b';
    }
    if (el.risk) {
      el.risk.textContent = lvl > 0 ? 'SKULLED · FULL LOOT' : 'BORDER SAFE';
    }
    if (el.tele) {
      const blocked = lvl > TELEBLOCK_LEVEL;
      el.tele.classList.toggle('hidden', !blocked);
      el.tele.textContent = '⛔ NO TELEPORT';
    }
  }

  // Compact Dungeon Floor / Boss Sanctum pill shown in place of the Wilderness
  // badge while the player is inside an instanced dungeon.
  function updateDungeonBadge(world, inDungeon) {
    const badge = document.getElementById('hud-dungeon-badge');
    if (!badge) return;
    const show = !!(state.active && inDungeon && world);
    badge.classList.toggle('hidden', !show);
    if (!show) return;
    const fl = world.floorIndex || 1;
    const maxFl = world.maxFloors || 1;
    const p = state.player;
    const room = (p && world.roomAt) ? world.roomAt(p.x, p.y) : null;
    const sanctum = !!(room && room.id === 'sanctum') || !!(world.isBottomFloor && maxFl > 1 && room && room.id === 'sanctum');
    const floorEl = document.getElementById('hdb-floor');
    const roomEl = document.getElementById('hdb-room');
    const base = String((world.def && world.def.short) || world.name || 'DUNGEON').toUpperCase();
    const floorTxt = sanctum && world.isBottomFloor
      ? '☠ BOSS SANCTUM'
      : (base + ' · FLOOR ' + fl + (maxFl > 1 ? '/' + maxFl : ''));
    if (floorEl && floorEl.textContent !== floorTxt) floorEl.textContent = floorTxt;
    let roomTxt = room && room.short ? String(room.short).toUpperCase() : '';
    if (room && room.name) roomTxt = String(room.name).toUpperCase();
    if (roomEl) {
      if (roomEl.textContent !== roomTxt) roomEl.textContent = roomTxt;
      roomEl.classList.toggle('hidden', !roomTxt);
    }
    badge.classList.toggle('sanctum', sanctum);
  }

  // ------------------------------------------------------------- raid setup
  function findClearSpot(world, tx, ty, radius, rng) {
    if (!world || !world.isBlocked) return { x: tx, y: ty };
    for (let i = 0; i < 24; i++) {
      const ang = (rng ? rng() : Math.random()) * Math.PI * 2;
      const d = i === 0 ? 0 : (40 + i * 28);
      const x = U.clamp(tx + Math.cos(ang) * d, BOUNDS.minX + 140, BOUNDS.maxX - 140);
      const y = U.clamp(ty + Math.sin(ang) * d, BOUNDS.minY + 140, BOUNDS.ditchY - 140);
      if (!world.isBlocked(x, y, radius || 28)) return { x: x, y: y };
    }
    return { x: tx, y: ty };
  }

  function spawnWildernessContent(ctx) {
    const world = ctx.world;
    const combat = ctx.combat;
    const lootSys = ctx.lootSys;
    if (!world || world.isDungeon) return;
    const rng = U.mulberry32 ? U.mulberry32(((ctx.seed || 1337) ^ 0x51a7c3d9) >>> 0) : Math.random;

    // 1. Spawn Wilderness Warchests scaling with depth
    if (lootSys && lootSys.spawnEventChest) {
      const chestSpots = [
        { x: 15100, y: 3900, name: 'Ruined Wildy Coffer', tier: 3 },
        { x: 17600, y: 3150, name: 'Scorched Warchest', tier: 3 },
        { x: 20400, y: 2400, name: 'Brimstone Reliquary', tier: 4 },
        { x: 16200, y: 1550, name: 'Revenant Vault', tier: 4 },
        { x: 19400, y: 780,  name: 'Abyssal Wilderness Chest', tier: 4 },
      ];
      for (let i = 0; i < chestSpots.length; i++) {
        const sp = chestSpots[i];
        const pos = findClearSpot(world, sp.x, sp.y, 34, rng);
        const ch = lootSys.spawnEventChest(pos.x, pos.y, sp.name, sp.tier);
        if (ch) {
          ch.wildernessChest = true;
          ch.wildernessLevel = levelAt(pos.x, pos.y);
        }
      }
    }

    // 2. Restore persisted Wilderness death loot piles (players can recover before AI raiders loot them!)
    state.activePiles = [];
    if (lootSys && lootSys._spawnDrop && RS.Save && RS.Save.getWildernessPiles) {
      const saved = RS.Save.getWildernessPiles();
      for (let i = 0; i < saved.length; i++) {
        const p = saved[i];
        if (!p || !p.items || !p.items.length) continue;
        const pos = findClearSpot(world, p.x, p.y, 20, rng);
        const pile = lootSys._spawnDrop(pos.x, pos.y, p.items.map(function (it) {
          return { id: it.id, count: it.count };
        }), 4, '☠ Fallen Raider Pile (Lvl ' + (p.level || 1) + ')');
        if (pile) {
          pile.wildernessPile = true;
          pile.wildernessPileId = p.id;
          pile.wildernessLevel = p.level || levelAt(pos.x, pos.y);
          state.activePiles.push(pile);
        }
      }
    }

    // 3. Spawn roaming AI PK Raiders & Wilderness Revenants
    state.raiders = [];
    if (combat && combat.spawnSpecialEnemy) {
      const raiderSpots = [
        { x: 14800, y: 4050, kind: 'raider', rank: 'elite' },
        { x: 17400, y: 3600, kind: 'raider', rank: 'elite' },
        { x: 19600, y: 2900, kind: 'raider', rank: 'champion' },
        { x: 15800, y: 2200, kind: 'cultist', rank: 'champion' },
        { x: 18500, y: 1700, kind: 'raider', rank: 'champion' },
        { x: 21200, y: 1350, kind: 'raider', rank: 'champion' },
        { x: 17600, y: 820,  kind: 'golem',  rank: 'champion' },
      ];
      for (let i = 0; i < raiderSpots.length; i++) {
        const rs = raiderSpots[i];
        const pos = findClearSpot(world, rs.x, rs.y, 28, rng);
        const lvl = levelAt(pos.x, pos.y);
        const prof = getRiskProfile(lvl);
        const name = RAIDER_NAMES[i % RAIDER_NAMES.length] + ' [Lvl ' + lvl + ']';
        const en = combat.spawnSpecialEnemy(rs.kind, pos.x, pos.y, {
          rank: rs.rank,
          hpMul: prof.hpMul,
          dmgMul: prof.dmgMul,
          speedMul: 1.06 + (lvl / 50) * 0.14,
          lootTier: lvl > 20 ? 4 : 3,
          name: name,
        });
        if (en) {
          en.isWildyRaider = true;
          en.wildyLevel = lvl;
          en._plunderedItems = [];
          en._plunderT = 0;
          state.raiders.push(en);
        }
      }
    }
  }

  function startRaid(ctx) {
    bindDom();
    closeWarningModal();
    if(ctx.world && ctx.world.continentProfile){
      stopRaid();Object.assign(state,{active:true,world:ctx.world,player:ctx.player,combat:ctx.combat,lootSys:ctx.lootSys,raid:ctx.raid});updateHudBadge();return;
    }
    state.active = true;
    state.world = ctx.world || null;
    state.player = ctx.player || null;
    state.combat = ctx.combat || null;
    state.lootSys = ctx.lootSys || null;
    state.raid = ctx.raid || null;
    state.warningAccepted = false;
    state.modalOpen = false;
    state.declineCd = 0;
    state.envBlend = 0;
    state.maxLevelReached = 0;
    state.raiderRespawnT = 0;
    state.plunderCheckT = 0;

    const p = state.player;
    const startLvl = (p && (!state.world || !state.world.isDungeon)) ? levelAt(p.x, p.y) : 0;
    state.level = startLvl;
    state.inWilderness = startLvl > 0;
    state.skulled = startLvl > 0;
    if (startLvl > 0) {
      state.warningAccepted = true;
      state.maxLevelReached = startLvl;
      state.envBlend = 0.65;
      if (RS.UI && RS.UI.toast) {
        RS.UI.toast('☠ Deployed inside Wilderness Lvl ' + startLvl + '! Full-loot risk active.', 'danger');
      }
    }
    spawnWildernessContent(ctx);
    updateHudBadge();
  }

  function stopRaid() {
    closeWarningModal();
    state.active = false;
    state.level = 0;
    state.inWilderness = false;
    state.skulled = false;
    state.envBlend = 0;
    state.activePiles = [];
    state.raiders = [];
    updateHudBadge();
  }

  // ------------------------------------------------------------------ update
  function update(dt) {
    if (!state.active || !state.player) return;
    if(state.world?.continentProfile){updateHudBadge();return;}
    if (state.world && state.world.isDungeon) {
      if (state.level !== 0) { state.level = 0; updateHudBadge(); }
      return;
    }

    const p = state.player;
    if (state.declineCd > 0) state.declineCd = Math.max(0, state.declineCd - dt);

    // Ditch crossing check before entering Wilderness
    if (!state.warningAccepted && !state.modalOpen && state.declineCd <= 0 && p.alive) {
      const nearSouth = (p.x >= BOUNDS.minX - 10 && p.x <= BOUNDS.maxX + 10 && p.y <= BOUNDS.ditchY + 26 && p.y >= BOUNDS.ditchY - 120);
      const nearWest = (p.y <= BOUNDS.ditchY + 10 && p.x >= BOUNDS.minX - 26 && p.x <= BOUNDS.minX + 120);
      if (nearSouth || nearWest) {
        if (nearSouth) {
          p.y = Math.max(p.y, BOUNDS.ditchY + 28);
          if (p.vy < 0) p.vy = 0;
          openWarningModal('south');
        } else {
          p.x = Math.min(p.x, BOUNDS.minX - 28);
          if (p.vx > 0) p.vx = 0;
          openWarningModal('west');
        }
        return;
      }
    }

    // While modal is open, hold player still at the ditch
    if (state.modalOpen) {
      p.vx = 0;
      p.vy = 0;
      return;
    }

    const prevLvl = state.level;
    const lvl = levelAt(p.x, p.y);
    state.level = lvl;
    state.inWilderness = lvl > 0;
    if (lvl > state.maxLevelReached) state.maxLevelReached = lvl;
    if (lvl > 0 && !state.skulled) state.skulled = true;

    // Crossed Level 20 Teleport Block threshold notification
    if (prevLvl <= TELEBLOCK_LEVEL && lvl > TELEBLOCK_LEVEL) {
      if (RS.Render) RS.Render.spawnFloat('⛔ TELEPORTS BLOCKED (LVL 20+)', p.x, p.y - 44, '#ff6868', 14);
      if (RS.UI && RS.UI.toast) RS.UI.toast('⛔ Past Wilderness Level 20 — teleport runes & shrines are blocked!', 'danger');
    } else if (prevLvl > TELEBLOCK_LEVEL && lvl <= TELEBLOCK_LEVEL && lvl > 0) {
      if (RS.Render) RS.Render.spawnFloat('✦ TELEPORTS RESTORED (< LVL 20)', p.x, p.y - 44, '#8fe4a0', 13);
    } else if (prevLvl > 0 && lvl === 0) {
      if (RS.Render) RS.Render.spawnFloat('CROSSED DITCH — SAFE SIDE', p.x, p.y - 38, '#8fe4a0', 13);
    }

    // Smooth atmosphere blend
    const targetBlend = lvl > 0 ? U.clamp(0.32 + (lvl / MAX_LEVEL) * 0.68, 0, 1) : 0;
    state.envBlend += (targetBlend - state.envBlend) * Math.min(1, dt * 2.2);

    if (prevLvl !== lvl) updateHudBadge();

    // Update AI Raiders plundering active Wilderness loot piles
    updateRaiderPlunder(dt);
  }

  function updateRaiderPlunder(dt) {
    if (!state.lootSys || !state.combat) return;
    const piles = [];
    const cons = state.lootSys.containers || [];
    for (let i = 0; i < cons.length; i++) {
      const c = cons[i];
      if (c && c.wildernessPile && c.state !== 'empty' && c.items && c.items.length > 0) {
        piles.push(c);
      }
    }
    state.activePiles = piles;
    if (!piles.length) return;

    const p = state.player;
    const enemies = state.combat.enemies || [];
    for (let i = 0; i < enemies.length; i++) {
      const en = enemies[i];
      if (!en || !en.alive || !en.isWildyRaider) continue;
      // Don't ignore player if player is right on top of them
      if (p && p.alive && Math.hypot(p.x - en.x, p.y - en.y) < 200) {
        en._plunderT = 0;
        continue;
      }
      // Find nearest unemptied Wilderness loot pile within 560px
      let best = null, bestD = 560;
      for (let j = 0; j < piles.length; j++) {
        const d = Math.hypot(piles[j].x - en.x, piles[j].y - en.y);
        if (d < bestD) { bestD = d; best = piles[j]; }
      }
      if (!best) { en._plunderT = 0; continue; }

      if (bestD > 46) {
        const ang = Math.atan2(best.y - en.y, best.x - en.x);
        const spd = 125;
        en.x += Math.cos(ang) * spd * dt;
        en.y += Math.sin(ang) * spd * dt;
        en._plunderT = 0;
      } else {
        en._plunderT = (en._plunderT || 0) + dt;
        if (en._plunderT >= 2.2) {
          en._plunderT = 0;
          // Plunder is a durable transaction: the saved remainder (or full
          // pile deletion) must be verified in storage BEFORE any live state
          // or feedback changes, so a refused write rolls everything back and
          // the next cycle stays a legitimate single-stack retry.
          if (best.items && best.items.length) {
            const stolen = best.items[0];
            const remaining = best.items.slice(1);
            if (persistPilePlunder(best, remaining)) {
              best.items.splice(0, 1);
              en._plunderedItems = en._plunderedItems || [];
              en._plunderedItems.push(stolen);
              const def = RS.ITEMS && RS.ITEMS[stolen.id];
              const label = def ? def.name : stolen.id;
              if (RS.Render) {
                RS.Render.spawnFloat('☠ RAIDER PLUNDERED ' + label.toUpperCase() + '!', best.x, best.y - 34, '#ff5252', 13);
                RS.Render.spawnSparks(best.x, best.y - 8, 10, '#ff5252');
              }
              if (RS.UI && RS.UI.toast && p && Math.hypot(p.x - best.x, p.y - best.y) < 1600) {
                RS.UI.toast('☠ An AI Raider plundered ' + label + ' from a Wilderness loot pile!', 'danger');
              }
              if (!remaining.length) best.state = 'empty';
            }
            // On refusal the pile stack, carried list and cues are untouched;
            // _plunderT was reset above so exactly one retry can follow.
          }
        }
      }
    }
  }

  // Reads the actual detached saved pile list and confirms the mutation truly
  // landed: deletion must have removed the id, remainder update must have
  // stored the exact item/order/count remainder. A silently no-op Save API
  // must never pass the commit even if txCommit reports success.
  function savedPilePostconditionHolds(id, remaining) {
    const S = RS.Save;
    if (!S || typeof S.getWildernessPiles !== 'function') return false;
    let piles;
    try { piles = S.getWildernessPiles(); } catch (e) { return false; }
    if (!Array.isArray(piles)) return false;
    for (let i = 0; i < piles.length; i++) {
      const p = piles[i];
      if (!p || p.id !== id) continue;
      // Pile still saved: only acceptable if a remainder update truly landed.
      if (!remaining || !remaining.length) return false;
      const items = Array.isArray(p.items) ? p.items : null;
      if (!items || items.length !== remaining.length) return false;
      for (let j = 0; j < remaining.length; j++) {
        if (!items[j] || items[j].id !== remaining[j].id || items[j].count !== remaining[j].count) return false;
      }
      return true;
    }
    // Id absent from storage: only acceptable for a full deletion.
    return !remaining || !remaining.length;
  }

  // Commits one pile mutation (remainder update or full deletion) through the
  // Save transaction API so the durable write is verified before the caller
  // touches live state. Returns true only when storage actually accepted it
  // AND the saved postcondition exactly matches the intended mutation.
  function persistPilePlunder(pile, remaining) {
    if (!pile.wildernessPileId) return true;
    const S = RS.Save;
    if (!S) return false;
    const empty = !remaining || !remaining.length;
    if (empty ? typeof S.removeWildernessPile !== 'function' : typeof S.updateWildernessPile !== 'function') return false;
    if (typeof S.txBegin === 'function' && typeof S.txCommit === 'function' && typeof S.txAbort === 'function') {
      S.txBegin();
      try {
        if (empty) S.removeWildernessPile(pile.wildernessPileId);
        else S.updateWildernessPile(pile.wildernessPileId, remaining);
        // Verify the real detached saved state before committing: a no-op or
        // partial Save mutation must roll everything back instead of writing
        // unchanged bytes while the live pile is emptied.
        if (!savedPilePostconditionHolds(pile.wildernessPileId, empty ? null : remaining)) {
          S.txAbort();
          return false;
        }
      } catch (e) {
        S.txAbort();
        return false;
      }
      const ok = S.txCommit();
      if (!ok) S.txAbort();
      return !!ok;
    }
    // Legacy Save without transactions: apply directly (best effort).
    if (empty) S.removeWildernessPile(pile.wildernessPileId);
    else S.updateWildernessPile(pile.wildernessPileId, remaining);
    return true;
  }

  // ------------------------------------------------ death & loot pile drops
  function collectAllCarriedItems(lootSys) {
    const out = [];
    if (!lootSys || !lootSys.inv) return out;
    const inv = lootSys.inv;
    function pushStack(id, count) {
      if (!id || !count) return;
      for (let i = 0; i < out.length; i++) {
        if (out[i].id === id) { out[i].count += count; return; }
      }
      out.push({ id: id, count: count });
    }
    if (inv.items) {
      for (let i = 0; i < inv.items.length; i++) pushStack(inv.items[i].id, inv.items[i].count);
    }
    if (inv.consumables) {
      for (let i = 0; i < inv.consumables.length; i++) pushStack(inv.consumables[i].id, inv.consumables[i].count);
    }
    if (inv.gearIds && typeof inv.gearIds === 'object') {
      const gslots = Object.keys(inv.gearIds);
      for (let i = 0; i < gslots.length; i++) {
        const gid = inv.gearIds[gslots[i]];
        if (gid) pushStack(gid, gslots[i] === 'ammo' ? Math.max(1, inv.ammoCount || 1) : 1);
      }
    } else if (inv.equipped) {
      const slots = Object.keys(inv.equipped);
      for (let i = 0; i < slots.length; i++) {
        const id = inv.equipped[slots[i]];
        if (id) pushStack(id, 1);
      }
    } else {
      if (inv.weapon) pushStack(inv.weapon, 1);
      if (inv.armor) pushStack(inv.armor, 1);
    }
    // Safe Pouch items are banked on death; don't also drop them in the pile.
    if (RS.Gravestone && RS.Gravestone.resolveProtectedOnDeath) {
      const res = RS.Gravestone.resolveProtectedOnDeath(inv);
      const prot = (res && res.protectedStacks) || [];
      for (let pi = 0; pi < prot.length; pi++) {
        let left = prot[pi].count || 1;
        for (let oi = out.length - 1; oi >= 0 && left > 0; oi--) {
          if (out[oi].id !== prot[pi].id) continue;
          const take = Math.min(left, out[oi].count);
          out[oi].count -= take;
          left -= take;
          if (out[oi].count <= 0) out.splice(oi, 1);
        }
      }
    }
    return out;
  }

  function onPlayerDeath(player, lootSys, summary) {
    if (!player || (state.world && (state.world.isDungeon||state.world.continentProfile))) return null;
    const lvl = levelAt(player.x, player.y);
    if (lvl <= 0) return null;

    const dropped = collectAllCarriedItems(lootSys);
    let pileId = null;
    if (dropped.length > 0 && RS.Save && RS.Save.addWildernessPile) {
      pileId = RS.Save.addWildernessPile({
        x: Math.round(player.x),
        y: Math.round(player.y),
        level: lvl,
        items: dropped,
      });
    }
    if (dropped.length > 0 && lootSys && lootSys._spawnDrop) {
      const pile = lootSys._spawnDrop(player.x, player.y, dropped, 4, '☠ Fallen Raider Pile (Lvl ' + lvl + ')');
      if (pile) {
        pile.wildernessPile = true;
        pile.wildernessPileId = pileId;
        pile.wildernessLevel = lvl;
      }
    }
    if (summary) {
      summary.wildernessDeath = true;
      summary.wildernessLevel = lvl;
      summary.wildernessDroppedCount = dropped.length;
    }
    return { level: lvl, dropped: dropped, pileId: pileId };
  }

  function samePlunderPayload(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!a[i] || !b[i] || a[i].id !== b[i].id || a[i].count !== b[i].count) return false;
    }
    return true;
  }

  // Finds an already-published recovered plunder drop in the real container
  // list by exact source enemy identity only. Payloads are never matched
  // globally: two independent enemies can carry equal payloads and each must
  // keep its own drop.
  function findRecoveredPlunder(cons, enemy) {
    for (let i = 0; i < cons.length; i++) {
      const c = cons[i];
      if (!c || c.name !== '☠ Recovered Plunder') continue;
      if (c._plunderSource === enemy) return c;
    }
    return null;
  }

  function onEnemyDeath(enemy, lootSys) {
    if (!enemy || !lootSys) return;
    // Recovered plunder is only released once exactly one real, accessible
    // correct-world drop is published for this exact source; a no-op or
    // throwing spawn keeps the payload so a retry can neither lose nor
    // duplicate the goods.
    const carried = enemy._plunderedItems;
    if (!carried || !carried.length || typeof lootSys._spawnDrop !== 'function') return;
    const cons = Array.isArray(lootSys.containers) ? lootSys.containers : [];
    let pile = findRecoveredPlunder(cons, enemy);
    if (!pile) {
      // Snapshot the real container identities before invoking the native
      // spawn. A partially published drop is then found by exact new-container
      // identity (never by payload) and validated for item/state/position.
      const before = cons.slice();
      const sx = enemy.x + 14, sy = enemy.y + 10;
      try {
        lootSys._spawnDrop(sx, sy, carried.slice(), 4, '☠ Recovered Plunder');
      } catch (e) {
        // The spawn may have published before throwing; verified below.
      }
      let candidate = null, matches = 0;
      const fresh = [];
      for (let i = 0; i < cons.length; i++) {
        const c = cons[i];
        if (!c || before.indexOf(c) !== -1) continue; // pre-existing, not this publish
        if (c.name !== '☠ Recovered Plunder') continue;
        if (c.x !== sx || c.y !== sy) continue; // same-name orphan elsewhere: keep
        fresh.push(c);
        if (!Array.isArray(c.items) || !samePlunderPayload(c.items, carried)) continue;
        if (c.state !== 'closed') continue;
        candidate = c; matches++;
      }
      // Only a single unambiguous fully published drop may be claimed. Any
      // other newly added source-attributable container (partial subset or
      // ambiguous duplicate) is rolled back from the real container list so
      // it can never be picked up beside the retained payload; unrelated or
      // wrong-name containers are never touched. A no-op or partially
      // invalid publication keeps the payload for a legitimate retry.
      if (matches === 1) {
        pile = candidate;
        for (let i = 0; i < fresh.length; i++) {
          if (fresh[i] === candidate) continue;
          const ix = cons.indexOf(fresh[i]);
          if (ix !== -1) cons.splice(ix, 1);
        }
      } else if (fresh.length) {
        for (let i = 0; i < fresh.length; i++) {
          const ix = cons.indexOf(fresh[i]);
          if (ix !== -1) cons.splice(ix, 1);
        }
      }
    }
    if (!pile) return; // no false success: payload stays for a legitimate retry
    pile.wildernessPile = true;
    pile._plunderSource = enemy;
    enemy._plunderedItems = [];
    if (RS.Render) RS.Render.spawnFloat('✦ RECOVERED PLUNDER!', enemy.x, enemy.y - 36, '#ffd966', 14);
  }

  // ------------------------------------------------ loot & teleport hooks
  function getLootBonus(x, y, enemy) {
    if (state.world && (state.world.isDungeon||state.world.continentProfile)) return null;
    const px = (enemy && enemy.x !== undefined) ? enemy.x : x;
    const py = (enemy && enemy.y !== undefined) ? enemy.y : y;
    const lvl = levelAt(px, py);
    if (lvl <= 0) return null;
    const prof = getRiskProfile(lvl);
    return {
      level: lvl,
      extraRollChance: prof.extraRollChance,
      tierBump: prof.tierBump,
      rareChance: prof.rareChance,
    };
  }

  function rollBonusItems(x, y, rng) {
    if(state.world && (state.world.isDungeon||state.world.continentProfile))return [];
    const lvl = levelAt(x, y);
    if (lvl <= 0) return [];
    const r = rng || Math.random;
    const prof = getRiskProfile(lvl);
    const out = [];
    if (r() < prof.rareChance) {
      if (lvl >= 30 && r() < 0.35 && RS.ITEMS) {
        const pool = DEEP_LEGENDARY_POOL.filter(function (id) { return !!RS.ITEMS[id]; });
        if (pool.length) {
          out.push({ id: pool[Math.floor(r() * pool.length)], count: 1 });
          return out;
        }
      }
      if (lvl >= 20 && RS.ITEMS && RS.ITEMS.revenant_ether && r() < 0.55) {
        out.push({ id: 'revenant_ether', count: 1 + Math.floor(r() * 3) });
      } else if (RS.ITEMS && RS.ITEMS.wildy_emblem) {
        out.push({ id: 'wildy_emblem', count: 1 });
      }
    }
    return out;
  }

  function notifyTeleportBlocked() {
    const now = performance.now() / 1000;
    if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
    if (state.player && RS.Render) {
      RS.Render.spawnFloat('⛔ TELEPORT BLOCKED (LVL 20+ WILDY)', state.player.x, state.player.y - 42, '#ff5555', 14);
    }
    if (now - state.lastTeleblockMsgT > 1.5 && RS.UI && RS.UI.toast) {
      state.lastTeleblockMsgT = now;
      RS.UI.toast('⛔ A dark force blocks your teleport past Wilderness Level 20! Retreat south to Lvl 20 or lower.', 'danger');
    }
  }

  // ------------------------------------------------ 3D atmosphere blending
  function blendHex(a, b, t) {
    const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
    const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
    const r = Math.round(ar + (br - ar) * t);
    const g = Math.round(ag + (bg - ag) * t);
    const bl = Math.round(ab + (bb - ab) * t);
    return (r << 16) | (g << 8) | bl;
  }

  function modifyEnvironment(env) {
    if (!env || !state.active || state.envBlend <= 0.01) return env;
    const t = U.clamp(state.envBlend, 0, 1);
    const out = Object.assign({}, env);
    // Darker, ruined ashen-crimson OSRS Wilderness palette
    out.skyHex = blendHex(env.skyHex || 0x87a7b3, 0x160f14, t * 0.85);
    out.fogHex = blendHex(env.fogHex || 0x8fa8b2, 0x1f1419, t * 0.85);
    out.fogNear = U.lerp(env.fogNear || 520, 320, t * 0.65);
    out.fogFar = U.lerp(env.fogFar || 1850, 1180, t * 0.65);
    out.hemiSkyHex = blendHex(env.hemiSkyHex || 0xbfd8e8, 0x5c3e45, t * 0.78);
    out.hemiGroundHex = blendHex(env.hemiGroundHex || 0x3b4430, 0x1c1416, t * 0.85);
    out.hemiIntensity = U.lerp(env.hemiIntensity || 0.8, 0.48, t * 0.65);
    out.dirHex = blendHex(env.dirHex || 0xfff0d4, 0xd47a5a, t * 0.65);
    out.dirIntensity = U.lerp(env.dirIntensity || 1.0, 0.62, t * 0.55);
    return out;
  }

  // --------------------------------------------------- world & map drawing
  function drawWorldMarkers(ctx, W, H, cam, time) {
    if (!state.active || !cam || (state.world && (state.world.isDungeon||state.world.continentProfile))) return;
    const cx = cam.x + (cam.shakeX || 0);
    const cy = cam.y + (cam.shakeY || 0);
    const zoom = cam.zoom || 1;
    const halfW = (W / 2) / zoom + 160;
    const halfH = (H / 2) / zoom + 160;

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-cx, -cy);

    // 1. Southern Wilderness Ditch (y = BOUNDS.ditchY)
    if (BOUNDS.ditchY >= cy - halfH && BOUNDS.ditchY <= cy + halfH &&
        BOUNDS.maxX >= cx - halfW && BOUNDS.minX <= cx + halfW) {
      const sx = Math.max(BOUNDS.minX, cx - halfW);
      const ex = Math.min(BOUNDS.maxX, cx + halfW);

      // Scorched trench
      ctx.fillStyle = 'rgba(20, 10, 12, 0.78)';
      ctx.fillRect(sx, BOUNDS.ditchY - 10, ex - sx, 20);
      ctx.strokeStyle = 'rgba(255, 86, 64, 0.72)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([16, 10]);
      ctx.beginPath();
      ctx.moveTo(sx, BOUNDS.ditchY);
      ctx.lineTo(ex, BOUNDS.ditchY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Warning stakes / braziers every 320px
      const firstStake = Math.ceil(sx / 320) * 320;
      const pulse = 0.65 + 0.35 * Math.sin(time * 4.5);
      for (let x = firstStake; x <= ex; x += 320) {
        ctx.fillStyle = 'rgba(255, 90, 54, ' + (0.25 * pulse) + ')';
        ctx.beginPath();
        ctx.arc(x, BOUNDS.ditchY, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff7252';
        ctx.beginPath();
        ctx.arc(x, BOUNDS.ditchY, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffb3a3';
        ctx.fillText('☠ WILDERNESS DITCH · LVL 1+', x, BOUNDS.ditchY - 16);
      }
    }

    // 2. Western Wilderness border (x = BOUNDS.minX)
    if (BOUNDS.minX >= cx - halfW && BOUNDS.minX <= cx + halfW &&
        BOUNDS.ditchY >= cy - halfH && BOUNDS.minY <= cy + halfH) {
      const sy = Math.max(BOUNDS.minY, cy - halfH);
      const ey = Math.min(BOUNDS.ditchY, cy + halfH);
      // No dark filled band here: painted straight down the 2D overlay it read
      // as a solid black vertical seam through Highstone Keep (x ~13300).
      // A soft red glow keeps the border readable without the black stripe.
      const wg = ctx.createLinearGradient(BOUNDS.minX - 14, 0, BOUNDS.minX + 14, 0);
      wg.addColorStop(0, 'rgba(255, 86, 64, 0)');
      wg.addColorStop(0.5, 'rgba(255, 86, 64, 0.16)');
      wg.addColorStop(1, 'rgba(255, 86, 64, 0)');
      ctx.fillStyle = wg;
      ctx.fillRect(BOUNDS.minX - 14, sy, 28, ey - sy);
      ctx.strokeStyle = 'rgba(255, 86, 64, 0.68)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.moveTo(BOUNDS.minX, sy);
      ctx.lineTo(BOUNDS.minX, ey);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 3. Level 20 Teleport Block Line
    if (TELEBLOCK_Y >= cy - halfH && TELEBLOCK_Y <= cy + halfH &&
        BOUNDS.maxX >= cx - halfW && BOUNDS.minX <= cx + halfW) {
      const sx = Math.max(BOUNDS.minX, cx - halfW);
      const ex = Math.min(BOUNDS.maxX, cx + halfW);
      ctx.strokeStyle = 'rgba(255, 165, 64, 0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 12]);
      ctx.beginPath();
      ctx.moveTo(sx, TELEBLOCK_Y);
      ctx.lineTo(ex, TELEBLOCK_Y);
      ctx.stroke();
      ctx.setLineDash([]);
      const mid = U.clamp(cx, sx + 120, ex - 120);
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffc97a';
      ctx.fillText('⛔ LVL 20 — NO TELEPORTS NORTH OF THIS LINE', mid, TELEBLOCK_Y - 10);
    }

    // 4. Active Wilderness Loot Piles beacon
    for (let i = 0; i < state.activePiles.length; i++) {
      const pile = state.activePiles[i];
      if (!pile || pile.state === 'empty') continue;
      if (Math.abs(pile.x - cx) > halfW || Math.abs(pile.y - cy) > halfH) continue;
      const pulse = 0.6 + 0.4 * Math.sin(time * 5 + i);
      ctx.strokeStyle = 'rgba(255, 78, 78, ' + (0.75 * pulse) + ')';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pile.x, pile.y, 22 + 5 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd27d';
      ctx.fillText('☠ FALLEN RAIDER LOOT (' + (pile.items ? pile.items.length : 0) + ')', pile.x, pile.y - 26);
    }

    ctx.restore();
  }

  function drawOverlay(ctx, W, H, time) {
    if (!state.active || state.envBlend <= 0.02) return;
    // Subtle dark-crimson vignette scaling with Wilderness depth
    const alpha = U.clamp(state.envBlend * 0.34, 0, 0.36);
    const grad = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.72);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(42, 6, 10, ' + alpha.toFixed(3) + ')');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function drawMapOverlay(ctx, x0, y0, scale, time, isFullMap, opts) {
    const wx = x0 + BOUNDS.minX * scale;
    const wy = y0 + BOUNDS.minY * scale;
    const ww = (BOUNDS.maxX - BOUNDS.minX) * scale;
    const wh = (BOUNDS.ditchY - BOUNDS.minY) * scale;

    ctx.save();
    // Dark crimson-ash tint over Wilderness
    ctx.fillStyle = isFullMap ? 'rgba(62, 14, 18, 0.34)' : 'rgba(72, 16, 20, 0.38)';
    ctx.fillRect(wx, wy, ww, wh);

    // Ditch border line
    ctx.strokeStyle = 'rgba(255, 86, 64, 0.9)';
    ctx.lineWidth = isFullMap ? 2.2 : 1.5;
    ctx.setLineDash(isFullMap ? [6, 4] : [3, 3]);
    ctx.beginPath();
    ctx.moveTo(wx, wy);
    ctx.lineTo(wx, wy + wh);
    ctx.lineTo(wx + ww, wy + wh);
    ctx.stroke();

    // Level 20 Teleblock line
    const ty = y0 + TELEBLOCK_Y * scale;
    ctx.strokeStyle = 'rgba(255, 184, 78, 0.72)';
    ctx.lineWidth = isFullMap ? 1.4 : 1;
    ctx.setLineDash(isFullMap ? [4, 4] : [2, 2]);
    ctx.beginPath();
    ctx.moveTo(wx, ty);
    ctx.lineTo(wx + ww, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    if (isFullMap) {
      // Compact corner badges stacked in the Wilderness' top-right corner so
      // they never sit on top of POI labels inside the zone. When the cover-fit
      // crops the Wilderness top edge, clamp the stack into the visible map
      // rect so the badges stay fully readable on short landscape phones.
      const occ = opts && opts.occupied;
      const clip = opts && opts.mapRect;
      const visible = !clip || !(wx > clip.x + clip.w || wx + ww < clip.x || wy > clip.y + clip.h || wy + wh < clip.y);
      if (visible) {
        const right = Math.min(wx + ww - 6, clip ? clip.x + clip.w - 4 : Infinity);
        const stackH = 16 + 13;
        let top0 = wy + 6;
        if (clip) {
          const lo = clip.y + 4;
          const hi = clip.y + clip.h - 4 - stackH;
          top0 = Math.max(Math.min(lo, hi), Math.min(Math.max(lo, hi), top0));
        }
        function badge(text, top, fg, bg, bd) {
          ctx.font = '700 8.5px Georgia, serif';
          const tw = ctx.measureText(text).width;
          const bw = tw + 10, bh = 13;
          let bx = right - bw;
          if (clip) bx = Math.max(clip.x + 4, Math.min(bx, clip.x + clip.w - 4 - bw));
          ctx.fillStyle = bg;
          ctx.strokeStyle = bd;
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(bx, top, bw, bh, 3); else ctx.rect(bx, top, bw, bh);
          ctx.fill(); ctx.stroke();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = fg;
          ctx.fillText(text, bx + bw / 2, top + bh / 2 + 0.4);
          if (occ) occ.push({ x: bx, y: top, w: bw, h: bh });
        }
        badge('☠ WILDY 1–50', top0, '#ffb0a4', 'rgba(40,8,10,0.86)', 'rgba(255,110,90,0.7)');
        badge('⛔ L20 NO TP', top0 + 16, '#ffd9a0', 'rgba(38,22,6,0.86)', 'rgba(255,184,78,0.7)');
      }
      ctx.textBaseline = 'alphabetic';
    }

    // Active Wilderness death loot piles
    for (let i = 0; i < state.activePiles.length; i++) {
      const pile = state.activePiles[i];
      if (!pile || pile.state === 'empty') continue;
      const px = x0 + pile.x * scale;
      const py = y0 + pile.y * scale;
      ctx.fillStyle = '#ffd966';
      ctx.beginPath();
      ctx.arc(px, py, isFullMap ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ff3b3b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.restore();
  }

  // ----------------------------------------------------------------- exports
  let regionCache=new WeakMap();
  function regionSwap(ctx) {
    if(state.world)regionCache.set(state.world,Object.assign({},state));
    const saved=regionCache.get(ctx.world);
    if(saved)Object.assign(state,saved,{player:ctx.player,combat:ctx.combat,lootSys:ctx.lootSys,raid:ctx.raid});
    else startRaid(ctx);
    updateHudBadge();
  }
  function beginRegionRaid(ctx){regionCache=new WeakMap();startRaid(ctx);}
  RS.Wilderness = {
    regionSwap,beginRegionRaid,
    BOUNDS: BOUNDS,
    MAX_LEVEL: MAX_LEVEL,
    TELEBLOCK_LEVEL: TELEBLOCK_LEVEL,
    TELEBLOCK_Y: TELEBLOCK_Y,
    DEEP_ABYSS_Y: DEEP_ABYSS_Y,
    levelAt: levelAt,
    isInside: isInside,
    isTeleportBlocked: isTeleportBlocked,
    getRiskProfile: getRiskProfile,
    getLevel: function () { return state.level; },
    isSkulled: function () { return state.skulled; },
    isModalOpen: function () { return state.modalOpen; },
    startRaid: startRaid,
    stopRaid: stopRaid,
    update: update,
    updateHudBadge: updateHudBadge,
    onPlayerDeath: onPlayerDeath,
    onEnemyDeath: onEnemyDeath,
    getLootBonus: getLootBonus,
    rollBonusItems: rollBonusItems,
    notifyTeleportBlocked: notifyTeleportBlocked,
    modifyEnvironment: modifyEnvironment,
    drawWorldMarkers: drawWorldMarkers,
    drawOverlay: drawOverlay,
    drawMapOverlay: drawMapOverlay,
  };
})();


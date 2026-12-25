// Raidscape — Mounts (tiered steeds, stamina, cast time, hit knockoff, raid injury & camp healing)
// and OSRS-style faster travel (Spirit Trees, River Canoe stations, mid-raid Field Waypoints).
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U || { clamp: function (v, a, b) { return Math.max(a, Math.min(b, v)); }, TAU: Math.PI * 2 };
  const TAU = U.TAU || Math.PI * 2;

  // ------------------------------------------------------------------ Mounts
  const MOUNTS = [
    {
      id: 'horse',
      name: 'Borderland Horse',
      short: 'Horse',
      tier: 1,
      rarity: 'common',
      color: '#c9884c',
      accent: '#f0cf8c',
      trotMul: 1.36,
      gallopMul: 1.58,
      stamina: 100,
      drain: 14,
      regen: 16,
      castTime: 1.1,
      lockout: 3.8,
      terrainResist: 0.25,
      sightPenalty: 0.14,
      healCost: 15,
      tokenId: 'mount_reins_horse',
      recipe: [
        { id: 'coins', count: 80 },
        { id: 'scrap_metal', count: 3 },
        { id: 'wiring', count: 2 },
      ],
      desc: 'Reliable frontier mare. Swift on roads; spooked by heavy hits.',
    },
    {
      id: 'dire_wolf',
      name: 'Timber Dire Wolf',
      short: 'Dire Wolf',
      tier: 2,
      rarity: 'uncommon',
      color: '#8ca6be',
      accent: '#ffd470',
      trotMul: 1.48,
      gallopMul: 1.74,
      stamina: 135,
      drain: 13,
      regen: 20,
      castTime: 0.95,
      lockout: 3.4,
      terrainResist: 0.65,
      sightPenalty: 0.12,
      healCost: 28,
      tokenId: 'mount_whistle_wolf',
      recipe: [
        { id: 'coins', count: 180 },
        { id: 'alloy_plate', count: 3 },
        { id: 'herb', count: 3 },
      ],
      desc: 'Sure-footed pack hound. Cuts through mud and forest brush with ease.',
    },
    {
      id: 'giant_spider',
      name: 'Broodmother Spider',
      short: 'Giant Spider',
      tier: 3,
      rarity: 'rare',
      color: '#5ce69a',
      accent: '#b6ff8a',
      trotMul: 1.58,
      gallopMul: 1.84,
      stamina: 165,
      drain: 11,
      regen: 22,
      castTime: 0.9,
      lockout: 3.1,
      terrainResist: 1.0,
      sightPenalty: 0.08,
      healCost: 42,
      tokenId: 'mount_chitin_spider',
      recipe: [
        { id: 'coins', count: 320 },
        { id: 'mithril_bar', count: 3 },
        { id: 'ranarr_herb', count: 2 },
        { id: 'ether', count: 3 },
      ],
      desc: 'Eight-legged mire strider. Ignores all swamp, sand and scree drag.',
    },
    {
      id: 'warhorn_elk',
      name: 'Warhorn Highland Elk',
      short: 'Warhorn Elk',
      tier: 4,
      rarity: 'epic',
      color: '#ffd86b',
      accent: '#fff3c4',
      trotMul: 1.70,
      gallopMul: 1.98,
      stamina: 210,
      drain: 10,
      regen: 26,
      castTime: 0.8,
      lockout: 2.5,
      terrainResist: 0.85,
      sightPenalty: 0.16,
      healCost: 60,
      tokenId: 'mount_horn_elk',
      recipe: [
        { id: 'coins', count: 550 },
        { id: 'runite_bar', count: 2 },
        { id: 'rare_core', count: 1 },
        { id: 'yew_logs', count: 2 },
      ],
      desc: 'Crowned highland stag. Blistering gallop, deep wind, fastest remount.',
    },
  ];

  const MOUNT_MAP = {};
  for (let i = 0; i < MOUNTS.length; i++) MOUNT_MAP[MOUNTS[i].id] = MOUNTS[i];

  // --------------------------------------------------------- Travel Networks
  // 1. OSRS-style Spirit Trees (permanent attunement across raids)
  const SPIRIT_TREES = [
    { id: 'tree_haven',   name: 'Haven Spirit Tree',   short: 'Haven Grove',    x: 11460, y: 8340,  color: '#6bf0a8', starter: true },
    { id: 'tree_lumber',  name: 'Whispering Spirit Tree', short: 'Lumber Grove', x: 3920,  y: 3120,  color: '#7ef5b5', starter: false },
    { id: 'tree_oldwood', name: 'Oldwood Heart Tree',  short: 'Oldwood Heart',  x: 6480,  y: 3180,  color: '#98f5c8', starter: false },
    { id: 'tree_mire',    name: 'Mirebog Elder Tree',  short: 'Mirebog Elder',  x: 8340,  y: 10220, color: '#68e2c4', starter: false },
  ];

  // 2. OSRS-style River Canoe Stations (along Whispering River & Silverwater Lake)
  const CANOE_STATIONS = [
    { id: 'canoe_north',  name: 'Northbend Canoe Landing',  short: 'Northbend',    x: 5960,  y: 1920,  color: '#78d8ff' },
    { id: 'canoe_bridge', name: 'Stonebridge Canoe Pier',   short: 'Stonebridge',  x: 5020,  y: 5620,  color: '#78d8ff' },
    { id: 'canoe_mire',   name: 'Mirebank Canoe Landing',   short: 'Mirebank',     x: 5620,  y: 10180, color: '#78d8ff' },
    { id: 'canoe_lake',   name: 'Silverwater Canoe Quay',   short: 'Silverwater',  x: 17720, y: 14320, color: '#78d8ff' },
  ];
  if (RS.WorldWaterways && RS.WorldWaterways.EXTRA_CANOE_STATIONS) {
    for (let i = 0; i < RS.WorldWaterways.EXTRA_CANOE_STATIONS.length; i++) {
      CANOE_STATIONS.push(RS.WorldWaterways.EXTRA_CANOE_STATIONS[i]);
    }
  }

  // 3. Mid-raid Field Waypoints (dormant each raid; ignite mid-raid for tactical hops, locked in final 60s)
  const FIELD_WAYPOINTS = [
    { id: 'wp_north',     name: 'North Pass Brazier',  short: 'North Pass',   x: 11850, y: 2650,  color: '#ffbe66' },
    { id: 'wp_ember',     name: 'Emberdeep Outpost',   short: 'Emberdeep',    x: 14450, y: 4120,  color: '#ffbe66' },
    { id: 'wp_bloodfen',  name: 'Bloodfen Crossing',   short: 'Bloodfen',     x: 15680, y: 10850, color: '#ffbe66' },
    { id: 'wp_witch',     name: 'Witchlight Cairn',    short: 'Witchlight',   x: 3120,  y: 5680,  color: '#ffbe66' },
    { id: 'wp_reliquary', name: 'Reliquary Watch',     short: 'Reliquary',    x: 4680,  y: 11320, color: '#ffbe66' },
  ];

  const EXTRACTION_LOCK_SECS = 60;

  // ------------------------------------------------------------------ State
  const state = {
    active: false,
    world: null,
    player: null,
    raid: null,

    // Active mount runtime
    mountId: null,
    mounted: false,
    galloping: false,
    stamina: 100,
    maxStamina: 100,
    winded: false,
    castT: 0,
    castDur: 0,
    castStartX: 0,
    castStartY: 0,
    lockout: 0,
    dustT: 0,
    dust: [], // { x, y, vx, vy, life, maxLife, r, col }

    // Fast travel runtime
    spiritTrees: [],
    canoes: [],
    waypoints: [],
    litWaypoints: {},      // per-raid activated field waypoints
    lightingWpId: null,
    lightingWpT: 0,
    nearNode: null,        // { kind: 'tree'|'canoe'|'waypoint', node }
    travelCd: 0,
    travelChannel: null,   // { kind, dest, t, dur, startX, startY, label }
    lastPromptKey: '',
    promptBound: false,
    hudBtnBound: false,
  };

  // ------------------------------------------------------------ Save helpers
  // Own-property guard: MOUNT_MAP and saved records are plain objects, so
  // prototype-chain keys (constructor, toString, __proto__, …) must never
  // read as a real catalog entry or an owned unlocked record.
  function hasOwnProp(obj, key) {
    return !!obj && typeof key === 'string' &&
      Object.prototype.hasOwnProperty.call(obj, key);
  }

  function getSaved() {
    if (RS.Save && RS.Save.getMountState) return RS.Save.getMountState();
    return { unlocked: {}, active: null, hp: {}, spiritTrees: {} };
  }

  function isMountUnlocked(id) {
    const ms = getSaved();
    return !!(ms.unlocked && hasOwnProp(ms.unlocked, id) && ms.unlocked[id]);
  }

  function getMountHp(id) {
    const ms = getSaved();
    if (!ms.hp || typeof ms.hp[id] !== 'number') return 100;
    return U.clamp(Math.round(ms.hp[id]), 0, 100);
  }

  function getActiveMountId() {
    const ms = getSaved();
    return (ms.active && hasOwnProp(MOUNT_MAP, ms.active) && isMountUnlocked(ms.active))
      ? ms.active : null;
  }

  function getActiveMountDef() {
    const id = state.active ? state.mountId : getActiveMountId();
    return hasOwnProp(MOUNT_MAP, id) ? MOUNT_MAP[id] || null : null;
  }

  function isSpiritTreeUnlocked(id) {
    for (let i = 0; i < SPIRIT_TREES.length; i++) {
      if (SPIRIT_TREES[i].id === id && SPIRIT_TREES[i].starter) return true;
    }
    const ms = getSaved();
    return !!(ms.spiritTrees && ms.spiritTrees[id]);
  }

  function canoeTierInfo() {
    const wc = (RS.Skills && RS.Skills.level) ? RS.Skills.level('woodcutting') : 1;
    if (wc >= 35) return { name: 'Waka Canoe', channel: 1.35, cd: 16, xp: 34 };
    if (wc >= 20) return { name: 'Stable Dugout', channel: 1.6, cd: 20, xp: 26 };
    if (wc >= 10) return { name: 'Dugout Canoe', channel: 1.85, cd: 23, xp: 20 };
    return { name: 'Log Canoe', channel: 2.1, cd: 26, xp: 14 };
  }

  // Snap a nominal coordinate to a nearby walkable tile if blocked.
  // Returns null when nothing walkable is found so callers can abort safely
  // instead of dropping the player inside blocked terrain.
  function safePos(world, x, y) {
    if (!world || !world.isBlocked) return { x: x, y: y };
    if (!world.isBlocked(x, y, 26)) return { x: x, y: y };
    for (let r = 48; r <= 420; r += 48) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU;
        const tx = x + Math.cos(a) * r;
        const ty = y + Math.sin(a) * r;
        if (!world.isBlocked(tx, ty, 26)) return { x: tx, y: ty };
      }
    }
    return null;
  }

  // Legacy overworld travel network (Spirit Trees, River Canoe stations, Field
  // Waypoints) exists only in the non-continent overworld: authored expansions
  // (continentProfile) and dungeons carry no legacy nodes. Shared by first raid
  // init and first-arrival region swaps so both paths snap identically.
  function initLegacyTravelNodes(w) {
    state.spiritTrees = [];
    state.canoes = [];
    state.waypoints = [];
    if (!w || w.isDungeon || w.continentProfile) return;
    for (let i = 0; i < SPIRIT_TREES.length; i++) {
      const s = SPIRIT_TREES[i];
      const p = safePos(w, s.x, s.y) || { x: s.x, y: s.y };
      state.spiritTrees.push(Object.assign({}, s, { x: p.x, y: p.y }));
    }
    for (let i = 0; i < CANOE_STATIONS.length; i++) {
      const c = CANOE_STATIONS[i];
      const p = safePos(w, c.x, c.y) || { x: c.x, y: c.y };
      state.canoes.push(Object.assign({}, c, { x: p.x, y: p.y }));
    }
    for (let i = 0; i < FIELD_WAYPOINTS.length; i++) {
      const wp = FIELD_WAYPOINTS[i];
      const p = safePos(w, wp.x, wp.y) || { x: wp.x, y: wp.y };
      state.waypoints.push(Object.assign({}, wp, { x: p.x, y: p.y }));
    }
  }

  // ------------------------------------------------------------- Raid lifecycle
  function startRaid(ctx) {
    state.active = true;
    state.world = ctx && ctx.world || null;
    state.player = ctx && ctx.player || null;
    state.raid = ctx && ctx.raid || null;

    state.mountId = getActiveMountId();
    const def = state.mountId ? MOUNT_MAP[state.mountId] : null;
    state.mounted = false;
    state.galloping = false;
    state.maxStamina = def ? def.stamina : 100;
    state.stamina = state.maxStamina;
    state.winded = false;
    state.castT = 0;
    state.castDur = 0;
    state.lockout = 0;
    state.dust = [];
    state.dustT = 0;

    state.litWaypoints = {};
    state.lightingWpId = null;
    state.lightingWpT = 0;
    state.nearNode = null;
    state.travelCd = 0;
    state.travelChannel = null;
    state.lastPromptKey = '';

    // Place overworld travel nodes onto guaranteed walkable ground
    initLegacyTravelNodes(state.world);

    bindHudButton();
    bindPromptEvents();
    updateHudButton();
    hideTravelPrompt();
  }

  function stopRaid(outcome) {
    // Raid failure / KIA severely injures the equipped mount so extraction has real stakes
    if (state.active && state.mountId && outcome && outcome !== 'extracted') {
      const curHp = getMountHp(state.mountId);
      if (curHp > 0 && RS.Save && RS.Save.damageMount) {
        RS.Save.damageMount(state.mountId, 60);
      }
    }
    state.active = false;
    state.mounted = false;
    state.galloping = false;
    state.castT = 0;
    state.travelChannel = null;
    state.nearNode = null;
    state.dust = [];
    hideTravelPrompt();
    const btn = document.getElementById('btn-mount');
    if (btn) btn.classList.add('hidden');
  }

  function setWorld(world) {
    state.world = world;
    if (world && world.isDungeon) {
      if (state.mounted) dismount('Stowed mount indoors', true);
      state.castT = 0;
      state.travelChannel = null;
      state.nearNode = null;
      hideTravelPrompt();
    }
    updateHudButton();
  }

  // --------------------------------------------------------- Mount controls
  function canSummonMount() {
    if (!state.active || !state.player || !state.player.alive) return { ok: false, reason: 'Unavailable' };
    if (state.world && state.world.isDungeon) return { ok: false, reason: 'Mounts cannot enter dungeons' };
    if (!state.mountId || !MOUNT_MAP[state.mountId]) return { ok: false, reason: 'No mount equipped (visit Stables)' };
    const hp = getMountHp(state.mountId);
    if (hp <= 0) return { ok: false, reason: MOUNT_MAP[state.mountId].short + ' is injured — heal at camp' };
    if (state.lockout > 0) return { ok: false, reason: 'Mount spooked (' + Math.ceil(state.lockout) + 's)' };
    if (state.travelChannel) return { ok: false, reason: 'Busy channeling travel' };
    return { ok: true };
  }

  function toggleMount() {
    if (!state.active || !state.player || !state.player.alive) return false;
    if (state.mounted) {
      dismount('Dismounted', false);
      return true;
    }
    if (state.castT > 0) {
      state.castT = 0;
      return false;
    }
    const chk = canSummonMount();
    if (!chk.ok) {
      if (RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat(chk.reason, state.player.x, state.player.y - 44, '#ffcf88', 11);
      }
      return false;
    }
    const def = MOUNT_MAP[state.mountId];
    state.castDur = def.castTime;
    state.castT = def.castTime;
    state.castStartX = state.player.x;
    state.castStartY = state.player.y;
    if (RS.Audio && RS.Audio.click) RS.Audio.click();
    updateHudButton();
    return true;
  }

  function dismount(reason, silent) {
    if (!state.mounted) return;
    state.mounted = false;
    state.galloping = false;
    if (!silent && state.player && RS.Render && RS.Render.spawnFloat && reason) {
      RS.Render.spawnFloat(reason, state.player.x, state.player.y - 40, '#e8d8b0', 11);
    }
    updateHudButton();
  }

  function onPlayerAction() {
    if (!state.active) return;
    if (state.castT > 0) state.castT = 0;
    if (state.mounted) dismount(null, true);
  }

  function onPlayerHit(player, hpDamage) {
    if (!state.active) return;
    // Interrupt mount cast or fast-travel channel on any hit
    if (state.castT > 0) {
      state.castT = 0;
      if (player && RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat('MOUNT INTERRUPTED', player.x, player.y - 46, '#ff9a7a', 11);
      }
    }
    if (state.travelChannel) {
      state.travelChannel = null;
      if (player && RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat('TRAVEL INTERRUPTED', player.x, player.y - 52, '#ff8e7a', 12);
      }
    }
    if (!state.mounted) return;

    const def = MOUNT_MAP[state.mountId];
    state.mounted = false;
    state.galloping = false;
    state.lockout = def ? def.lockout : 3.5;

    // Deal injury wear to the mount based on hit severity
    const wear = Math.round(U.clamp(18 + (hpDamage || 8) * 0.7, 18, 38));
    let newHp = getMountHp(state.mountId);
    if (RS.Save && RS.Save.damageMount) {
      newHp = RS.Save.damageMount(state.mountId, wear);
    }
    if (player && RS.Render) {
      if (RS.Render.spawnSparks) RS.Render.spawnSparks(player.x, player.y, 12, def ? def.color : '#ffd280');
      if (RS.Render.spawnFloat) {
        const msg = newHp <= 0 ? 'KNOCKED OFF! MOUNT INJURED' : 'KNOCKED OFF! (-' + wear + ' MOUNT HP)';
        RS.Render.spawnFloat(msg, player.x, player.y - 48, '#ff7d66', 12);
      }
    }
    updateHudButton();
  }

  // Called by Player.prototype.update to compute mounted speed multiplier
  function getSpeedMul(player, hasInput, wantSprint, dt) {
    if (!state.active) return 1;
    // Slight slow while channeling mount cast
    if (state.castT > 0) return 0.35;
    if (state.travelChannel) return 0.25;
    if (!state.mounted || !state.mountId) return 1;
    const def = MOUNT_MAP[state.mountId];
    if (!def) return 1;

    // Native terrain drag: finite raw movement multiplier 0<raw<1 (mud/mire)
    // makes full gallop cost extra transient stamina, softened by terrainResist.
    // Dry ground (raw 1) keeps the exact original drain and speed.
    let rawMul = 1;
    if (state.world && state.world.moveMulAt) {
      const probe = state.world.moveMulAt(player.x, player.y);
      if (isFinite(probe)) rawMul = probe;
    }
    const wetDrainMul = (rawMul > 0 && rawMul < 1)
      ? 1 + (1 - rawMul) * 1.5 * (1 - U.clamp(def.terrainResist, 0, 1))
      : 1;

    // Manage mount stamina independently of player foot sprint
    let galloping = false;
    if (hasInput && wantSprint && !state.winded && state.stamina > 0) {
      galloping = true;
      state.stamina = Math.max(0, state.stamina - def.drain * wetDrainMul * dt);
      if (state.stamina <= 0) {
        state.winded = true;
        galloping = false;
      }
    } else {
      const regen = def.regen * (hasInput ? 0.75 : 1.35);
      state.stamina = Math.min(state.maxStamina, state.stamina + regen * dt);
      if (state.winded && state.stamina >= state.maxStamina * 0.25) state.winded = false;
    }
    state.galloping = galloping;

    // Compensate for rough terrain drag (e.g. mud/mire) according to terrainResist
    let terrainComp = 1;
    if (def.terrainResist > 0 && rawMul > 0 && rawMul < 1) {
      const effective = rawMul + (1 - rawMul) * def.terrainResist;
      terrainComp = effective / rawMul;
    }

    const baseMul = galloping ? def.gallopMul : def.trotMul;
    // If player foot sprint is already applied by player.js, neutralize double-stacking
    // by returning a clean ratio when galloping vs trotting
    const footSprintActive = !!(player && player.sprinting);
    const agi = RS.Skills ? RS.Skills.agilityStats() : { sprintMul: 1.45 };
    const ratio = footSprintActive ? (baseMul / (agi.sprintMul || 1.45)) : baseMul;
    const mul = ratio * terrainComp;
    // The 1.05 floor must not apply while neutralizing foot sprint, otherwise
    // e.g. winded trot (1.36/1.45 = 0.938) clamps up and the rider's sprint
    // re-stacks (1.05 × 1.45 = 1.52). Neutralization has to stay exact.
    return footSprintActive ? mul : Math.max(1.05, mul);
  }

  function getSightMul() {
    if (!state.active || !state.mounted || !state.mountId) return 1;
    const def = MOUNT_MAP[state.mountId];
    if (!def) return 1;
    return 1 + (state.galloping ? def.sightPenalty : def.sightPenalty * 0.45);
  }

  // --------------------------------------------------------- Fast Travel logic
  function startTravel(kind, dest) {
    if (!state.active || !state.player || !state.player.alive) return false;
    if (state.travelChannel || state.travelCd > 0) return false;
    if (state.world && state.world.isDungeon) return false;
    if (RS.Wilderness && RS.Wilderness.isTeleportBlocked && RS.Wilderness.isTeleportBlocked()) {
      if (RS.Wilderness.notifyTeleportBlocked) RS.Wilderness.notifyTeleportBlocked();
      return false;
    }

    if (kind === 'waypoint' && state.raid && state.raid.timeLeft <= EXTRACTION_LOCK_SECS) {
      if (RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat('WAYPOINTS LOCKED IN FINAL 60s', state.player.x, state.player.y - 48, '#ff9a7a', 12);
      }
      return false;
    }

    if (state.mounted) dismount(null, true);
    state.castT = 0;

    let dur = 2.2;
    let label = 'Channeling ' + dest.short + '...';
    if (kind === 'canoe') {
      const tier = canoeTierInfo();
      dur = tier.channel;
      label = 'Boarding ' + tier.name + ' → ' + dest.short;
    } else if (kind === 'waypoint') {
      dur = 2.4;
      label = 'Attuning Waypoint → ' + dest.short;
    } else if (kind === 'tree') {
      dur = 2.2;
      label = 'Spirit Tree → ' + dest.short;
    }

    state.travelChannel = {
      kind: kind,
      dest: dest,
      t: dur,
      dur: dur,
      startX: state.player.x,
      startY: state.player.y,
      label: label,
    };
    if (RS.Audio && RS.Audio.click) RS.Audio.click();
    hideTravelPrompt();
    return true;
  }

  function completeTravel(ch) {
    const p = state.player;
    const w = state.world;
    if (!p || !ch || !ch.dest) return;
    // Re-enforce the startTravel rules at landing: the final-60s waypoint
    // lock and the Wilderness teleport block can flip mid-channel, and a
    // fully blocked destination has no safe landing spot. Abort cleanly:
    // no jump, no XP, no cooldown.
    if (ch.kind === 'waypoint' && state.raid && state.raid.timeLeft <= EXTRACTION_LOCK_SECS) {
      if (RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat('WAYPOINTS LOCKED IN FINAL 60s', p.x, p.y - 48, '#ff9a7a', 12);
      }
      return;
    }
    if (RS.Wilderness && RS.Wilderness.isTeleportBlocked && RS.Wilderness.isTeleportBlocked()) {
      if (RS.Wilderness.notifyTeleportBlocked) RS.Wilderness.notifyTeleportBlocked();
      return;
    }
    const pos = safePos(w, ch.dest.x, ch.dest.y);
    if (!pos) {
      if (RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat('TRAVEL FAILED: NO SAFE LANDING', p.x, p.y - 46, '#ff9a7a', 11);
      }
      return;
    }
    p.x = pos.x;
    p.y = pos.y;
    p.vx = 0;
    p.vy = 0;
    p.knockVx = 0;
    p.knockVy = 0;

    // Travel distance conservation: a fast-travel jump must not count as
    // walked distance. Re-anchor the Raid position baseline at the legal
    // landing spot, before the next Raid.update, so the raid distance total
    // (and the main.js endurance/agility distance meter fed from it) sees no
    // teleport segment, while ordinary walking still credits real distance.
    if (state.raid) {
      state.raid._px = p.x;
      state.raid._py = p.y;
    }

    let cd = 28;
    let col = '#80f5b8';
    let msg = 'ARRIVED: ' + ch.dest.short.toUpperCase();
    if (ch.kind === 'canoe') {
      const tier = canoeTierInfo();
      cd = tier.cd;
      col = '#78d8ff';
      msg = tier.name.toUpperCase() + ' → ' + ch.dest.short.toUpperCase();
      if (RS.Skills && RS.Skills.addXp) RS.Skills.addXp('woodcutting', tier.xp);
    } else if (ch.kind === 'waypoint') {
      cd = 32;
      col = '#ffcf70';
      if (RS.Skills && RS.Skills.addXp) RS.Skills.addXp('agility', 18);
    } else if (ch.kind === 'tree') {
      cd = 28;
      col = '#7ef5b5';
      if (RS.Skills && RS.Skills.addXp) RS.Skills.addXp('agility', 22);
    }
    state.travelCd = cd;

    if (RS.Render) {
      if (RS.Render.spawnSparks) RS.Render.spawnSparks(p.x, p.y, 18, col);
      if (RS.Render.spawnFloat) RS.Render.spawnFloat(msg, p.x, p.y - 46, col, 13);
    }
    if (RS.Scene3D && RS.Scene3D.ready && typeof RS.Scene3D.spawnFx === 'function') {
      RS.Scene3D.spawnFx(p.x, p.y, {
        color: col, count: 22, speed: 190, spread: 30, height: 42,
        flashColor: col, flashIntensity: 1.4, flashDist: 750, flashLife: 0.35, flashHeight: 48,
      });
    }
    if (RS.Audio && RS.Audio.extractStart) RS.Audio.extractStart();
    if (RS.Followers && RS.Followers.onWorldSwap) RS.Followers.onWorldSwap(state.world, p);
  }

  // ------------------------------------------------------------------ Update
  function update(dt, ctx) {
    if (!state.active) return;
    if (ctx) {
      if (ctx.world && ctx.world !== state.world) setWorld(ctx.world);
      if (ctx.player) state.player = ctx.player;
      if (ctx.raid) state.raid = ctx.raid;
    }
    const p = state.player;
    const w = state.world;
    if (!p || !p.alive) {
      state.mounted = false;
      state.castT = 0;
      state.travelChannel = null;
      hideTravelPrompt();
      return;
    }

    if (state.lockout > 0) state.lockout = Math.max(0, state.lockout - dt);
    if (state.travelCd > 0) state.travelCd = Math.max(0, state.travelCd - dt);

    // Mount cast progress
    if (state.castT > 0) {
      const moved = Math.hypot(p.x - state.castStartX, p.y - state.castStartY);
      if (moved > 36 || (w && w.isDungeon)) {
        state.castT = 0;
      } else {
        state.castT -= dt;
        if (state.castT <= 0) {
          state.castT = 0;
          state.mounted = true;
          const def = MOUNT_MAP[state.mountId];
          state.maxStamina = def ? def.stamina : 100;
          state.stamina = Math.min(state.maxStamina, Math.max(state.stamina, state.maxStamina * 0.5));
          if (RS.Render) {
            if (RS.Render.spawnSparks) RS.Render.spawnSparks(p.x, p.y, 10, def ? def.accent : '#ffe299');
            if (RS.Render.spawnFloat) RS.Render.spawnFloat('MOUNTED: ' + (def ? def.short.toUpperCase() : 'STEED'), p.x, p.y - 44, def ? def.accent : '#ffe299', 12);
          }
          if (RS.Audio && RS.Audio.extractStart) RS.Audio.extractStart();
        }
      }
    }

    // Regenerate mount stamina slowly while dismounted
    if (!state.mounted && state.mountId && MOUNT_MAP[state.mountId]) {
      const def = MOUNT_MAP[state.mountId];
      state.stamina = Math.min(def.stamina, state.stamina + def.regen * 0.8 * dt);
      if (state.winded && state.stamina >= def.stamina * 0.25) state.winded = false;
    }

    // Spawn hoof / stride dust while moving mounted
    if (state.mounted && p.moving) {
      state.dustT -= dt;
      if (state.dustT <= 0) {
        state.dustT = state.galloping ? 0.055 : 0.11;
        const def = MOUNT_MAP[state.mountId];
        state.dust.push({
          x: p.x - Math.cos(p.angle) * 14 + (Math.random() - 0.5) * 10,
          y: p.y - Math.sin(p.angle) * 14 + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 28,
          vy: (Math.random() - 0.5) * 28,
          life: 0.42,
          maxLife: 0.42,
          r: state.galloping ? 5.5 : 3.8,
          col: def ? def.accent : '#e8d8b0',
        });
        if (state.dust.length > 48) state.dust.shift();
      }
    }
    for (let i = state.dust.length - 1; i >= 0; i--) {
      const d = state.dust[i];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.life -= dt;
      if (d.life <= 0) state.dust.splice(i, 1);
    }

    // Fast-travel channel progress
    if (state.travelChannel) {
      const ch = state.travelChannel;
      const moved = Math.hypot(p.x - ch.startX, p.y - ch.startY);
      if (moved > 44 || (w && w.isDungeon)) {
        state.travelChannel = null;
        if (RS.Render && RS.Render.spawnFloat) RS.Render.spawnFloat('TRAVEL CANCELLED', p.x, p.y - 46, '#e8c088', 11);
      } else {
        ch.t -= dt;
        if (ch.t <= 0) {
          state.travelChannel = null;
          completeTravel(ch);
        }
      }
    }

    // Overworld proximity check for Spirit Trees, Canoe Stations, and Field Waypoints
    if (w && !w.isDungeon && !state.travelChannel) {
      let found = null;
      let bestDist = 145;

      for (let i = 0; i < state.spiritTrees.length; i++) {
        const s = state.spiritTrees[i];
        const d = Math.hypot(p.x - s.x, p.y - s.y);
        if (d < bestDist) {
          bestDist = d;
          found = { kind: 'tree', node: s };
          if (!isSpiritTreeUnlocked(s.id)) {
            if (RS.Save && RS.Save.unlockSpiritTree) RS.Save.unlockSpiritTree(s.id);
            if (RS.Skills && RS.Skills.addXp) {
              RS.Skills.addXp('woodcutting', 40);
              RS.Skills.addXp('agility', 30);
            }
            if (RS.Render) {
              if (RS.Render.spawnSparks) RS.Render.spawnSparks(s.x, s.y, 18, s.color);
              if (RS.Render.spawnFloat) RS.Render.spawnFloat('SPIRIT TREE ATTUNED: ' + s.short.toUpperCase(), s.x, s.y - 54, s.color, 13);
            }
          }
        }
      }

      for (let i = 0; i < state.canoes.length; i++) {
        const c = state.canoes[i];
        const d = Math.hypot(p.x - c.x, p.y - c.y);
        if (d < bestDist) {
          bestDist = d;
          found = { kind: 'canoe', node: c };
        }
      }

      for (let i = 0; i < state.waypoints.length; i++) {
        const wp = state.waypoints[i];
        const d = Math.hypot(p.x - wp.x, p.y - wp.y);
        if (d < bestDist) {
          bestDist = d;
          found = { kind: 'waypoint', node: wp };
        }
      }

      state.nearNode = found;

      // Auto-ignite dormant mid-raid Field Waypoints when standing beside them for 1.3s
      if (found && found.kind === 'waypoint' && !state.litWaypoints[found.node.id]) {
        if (state.lightingWpId !== found.node.id) {
          state.lightingWpId = found.node.id;
          state.lightingWpT = 0;
        }
        state.lightingWpT += dt;
        if (state.lightingWpT >= 1.3) {
          state.litWaypoints[found.node.id] = true;
          state.lightingWpId = null;
          state.lightingWpT = 0;
          if (RS.Skills && RS.Skills.addXp) RS.Skills.addXp('agility', 25);
          if (RS.Render) {
            if (RS.Render.spawnSparks) RS.Render.spawnSparks(found.node.x, found.node.y, 16, '#ffcf70');
            if (RS.Render.spawnFloat) RS.Render.spawnFloat('WAYPOINT LIT: ' + found.node.short.toUpperCase(), found.node.x, found.node.y - 52, '#ffcf70', 13);
          }
          if (RS.Audio && RS.Audio.extractStart) RS.Audio.extractStart();
        }
      } else {
        state.lightingWpId = null;
        state.lightingWpT = 0;
      }

      updateTravelPrompt();
    } else {
      state.nearNode = null;
      state.lightingWpId = null;
      state.lightingWpT = 0;
      hideTravelPrompt();
    }

    updateHudButton();
  }

  // ------------------------------------------------------------- HUD & Prompt
  function bindHudButton() {
    if (state.hudBtnBound) return;
    const btn = document.getElementById('btn-mount');
    if (!btn) return;
    state.hudBtnBound = true;
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      toggleMount();
    });
  }

  function updateHudButton() {
    const btn = document.getElementById('btn-mount');
    if (!btn) return;
    const def = state.mountId ? MOUNT_MAP[state.mountId] : null;
    if (!state.active || !def || (state.world && state.world.isDungeon)) {
      btn.classList.add('hidden');
      return;
    }
    btn.classList.remove('hidden');
    const hp = getMountHp(state.mountId);
    const lbl = btn.querySelector('.mt-label');
    const sub = btn.querySelector('.mt-sub');
    const fill = btn.querySelector('.mt-fill');

    btn.classList.toggle('mounted', state.mounted);
    btn.classList.toggle('casting', state.castT > 0);
    btn.classList.toggle('injured', hp <= 0);
    btn.classList.toggle('locked', state.lockout > 0);

    if (lbl) {
      if (state.castT > 0) lbl.textContent = 'MOUNTING…';
      else if (state.mounted) lbl.textContent = def.short.toUpperCase();
      else lbl.textContent = 'MOUNT';
    }
    if (sub) {
      if (hp <= 0) sub.textContent = 'INJURED';
      else if (state.lockout > 0) sub.textContent = Math.ceil(state.lockout) + 's';
      else if (state.mounted) sub.textContent = state.winded ? 'WINDED' : (Math.round((state.stamina / state.maxStamina) * 100) + '%');
      else sub.textContent = 'N · ' + hp + 'HP';
    }
    if (fill) {
      let pct = 100;
      if (state.castT > 0 && state.castDur > 0) pct = Math.round((1 - state.castT / state.castDur) * 100);
      else if (state.mounted) pct = Math.round((state.stamina / state.maxStamina) * 100);
      else pct = hp;
      fill.style.width = U.clamp(pct, 0, 100) + '%';
    }
  }

  function hideTravelPrompt() {
    const el = document.getElementById('travel-prompt');
    if (el && !el.classList.contains('hidden')) {
      el.classList.add('hidden');
      state.lastPromptKey = '';
    }
  }

  function bindPromptEvents() {
    if (state.promptBound) return;
    const el = document.getElementById('travel-prompt');
    if (!el) return;
    state.promptBound = true;
    el.addEventListener('click', function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-travel-dest]') : null;
      if (!btn || btn.disabled) return;
      const kind = btn.getAttribute('data-travel-kind');
      const id = btn.getAttribute('data-travel-dest');
      const list = kind === 'tree' ? state.spiritTrees : (kind === 'canoe' ? state.canoes : state.waypoints);
      for (let i = 0; i < list.length; i++) {
        if (list[i].id === id) {
          startTravel(kind, list[i]);
          break;
        }
      }
    });
  }

  function updateTravelPrompt() {
    const el = document.getElementById('travel-prompt');
    if (!el) return;
    const near = state.nearNode;
    if (!near) { hideTravelPrompt(); return; }

    let title = '';
    let dests = [];
    let lockedMsg = '';
    if (near.kind === 'tree') {
      title = '🌳 ' + near.node.name;
      for (let i = 0; i < state.spiritTrees.length; i++) {
        const s = state.spiritTrees[i];
        if (s.id !== near.node.id && isSpiritTreeUnlocked(s.id)) dests.push(s);
      }
      if (!dests.length) lockedMsg = 'Attune another Spirit Tree to link routes';
    } else if (near.kind === 'canoe') {
      const tier = canoeTierInfo();
      title = '🛶 ' + near.node.short + ' (' + tier.name + ')';
      for (let i = 0; i < state.canoes.length; i++) {
        if (state.canoes[i].id !== near.node.id) dests.push(state.canoes[i]);
      }
    } else if (near.kind === 'waypoint') {
      title = '🔥 ' + near.node.name;
      if (!state.litWaypoints[near.node.id]) {
        lockedMsg = 'Lighting field brazier… (' + Math.min(100, Math.round((state.lightingWpT / 1.3) * 100)) + '%)';
      } else if (state.raid && state.raid.timeLeft <= EXTRACTION_LOCK_SECS) {
        lockedMsg = 'Extraction Lock — waypoints disabled in final 60s';
      } else {
        for (let i = 0; i < state.waypoints.length; i++) {
          const wp = state.waypoints[i];
          if (wp.id !== near.node.id && state.litWaypoints[wp.id]) dests.push(wp);
        }
        if (!dests.length) lockedMsg = 'Ignite another Field Waypoint this raid to link';
      }
    }

    const cdInt = Math.ceil(state.travelCd);
    const key = near.kind + ':' + near.node.id + ':' + dests.map(function (d) { return d.id; }).join(',') + ':' + cdInt + ':' + lockedMsg;
    if (key !== state.lastPromptKey) {
      state.lastPromptKey = key;
      const tEl = el.querySelector('.tp-title');
      const bEl = el.querySelector('.tp-btns');
      if (tEl) tEl.textContent = title + (cdInt > 0 ? ' · ' + cdInt + 's' : '');
      if (bEl) {
        if (lockedMsg) {
          bEl.innerHTML = '<span class="tp-note">' + lockedMsg + '</span>';
        } else {
          bEl.innerHTML = dests.map(function (d) {
            return '<button type="button" class="tp-btn" data-travel-kind="' + near.kind + '" data-travel-dest="' + d.id + '"' +
              (cdInt > 0 ? ' disabled' : '') + '>' + d.short + '</button>';
          }).join('');
        }
      }
    }
    el.classList.remove('hidden');
  }

  // --------------------------------------------------------- Canvas / Markers
  function drawWorldMarkers(ctx, W, H, cam, time) {
    if (!state.active || (state.world && state.world.isDungeon)) return;
    const S3 = RS.Scene3D;
    const use3D = !!(S3 && S3.ready && S3.screenAt);
    const zoom = (cam && cam.zoom) || 1;
    const cx = (cam ? cam.x + (cam.shakeX || 0) : 0);
    const cy = (cam ? cam.y + (cam.shakeY || 0) : 0);
    const ox = W / 2 - cx * zoom, oy = H / 2 - cy * zoom;

    function proj(wx, wy, hOff) {
      if (use3D) {
        const out = S3.screenAt(wx, wy, hOff || 0);
        if (out && out.ok) return out;
        return null;
      }
      return { x: wx * zoom + ox, y: wy * zoom + oy - (hOff || 0) * zoom };
    }

    const p = state.player;
    ctx.save();

    // 1. Mount hoof dust particles
    for (let i = 0; i < state.dust.length; i++) {
      const d = state.dust[i];
      const pt = proj(d.x, d.y, 6);
      if (!pt) continue;
      const a = U.clamp(d.life / d.maxLife, 0, 1);
      ctx.globalAlpha = a * 0.55;
      ctx.fillStyle = d.col;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, d.r * (1.4 - a * 0.4), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 2. Mounted steed aura ring, gallop emblem & stamina bar under player
    if (p && p.alive && state.mounted && state.mountId && MOUNT_MAP[state.mountId]) {
      const def = MOUNT_MAP[state.mountId];
      const base = proj(p.x, p.y, 4);
      if (base) {
        const pulse = 0.65 + 0.35 * Math.sin(time * (state.galloping ? 10 : 4.5));
        ctx.strokeStyle = def.color;
        ctx.lineWidth = state.galloping ? 3.2 : 2.2;
        ctx.beginPath();
        ctx.ellipse(base.x, base.y + 8, 28 + pulse * 4, 13 + pulse * 2, 0, 0, TAU);
        ctx.stroke();

        // Mount stamina mini-bar below rider
        const bw = 46, bh = 4;
        const frac = U.clamp(state.stamina / state.maxStamina, 0, 1);
        ctx.fillStyle = 'rgba(10, 8, 5, 0.78)';
        ctx.fillRect(base.x - bw / 2, base.y + 22, bw, bh);
        ctx.fillStyle = state.winded ? '#ff7a66' : def.accent;
        ctx.fillRect(base.x - bw / 2, base.y + 22, bw * frac, bh);
      }
      const top = proj(p.x, p.y, 76);
      if (top) {
        ctx.font = '700 10px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(8, 6, 4, 0.85)';
        ctx.lineWidth = 3;
        const tag = def.short.toUpperCase() + (state.galloping ? ' ⚡' : '');
        ctx.strokeText(tag, top.x, top.y - 8);
        ctx.fillStyle = def.accent;
        ctx.fillText(tag, top.x, top.y - 8);
      }
    }

    // 3. Mount cast progress bar or Fast-Travel channel bar over player
    if (p && p.alive && (state.castT > 0 || state.travelChannel)) {
      const top = proj(p.x, p.y, 74);
      if (top) {
        const isMount = state.castT > 0;
        const frac = isMount
          ? U.clamp(1 - state.castT / Math.max(0.01, state.castDur), 0, 1)
          : U.clamp(1 - state.travelChannel.t / Math.max(0.01, state.travelChannel.dur), 0, 1);
        const label = isMount ? 'MOUNTING…' : state.travelChannel.label;
        const col = isMount ? '#ffd86b' : '#78f0c8';
        const bw = 96, bh = 7;
        ctx.fillStyle = 'rgba(10, 8, 5, 0.86)';
        ctx.fillRect(top.x - bw / 2 - 1, top.y - 12, bw + 2, bh + 2);
        ctx.fillStyle = col;
        ctx.fillRect(top.x - bw / 2, top.y - 11, bw * frac, bh);
        ctx.font = '700 11px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(8, 6, 4, 0.9)';
        ctx.lineWidth = 3;
        ctx.strokeText(label, top.x, top.y - 18);
        ctx.fillStyle = '#fff5d8';
        ctx.fillText(label, top.x, top.y - 18);
      }
    }

    // 4. Spirit Trees
    for (let i = 0; i < state.spiritTrees.length; i++) {
      const s = state.spiritTrees[i];
      if (p && Math.hypot(p.x - s.x, p.y - s.y) > 1700) continue;
      const pt = proj(s.x, s.y, 10);
      if (!pt || pt.x < -80 || pt.x > W + 80 || pt.y < -80 || pt.y > H + 80) continue;
      const unlocked = isSpiritTreeUnlocked(s.id);
      const pulse = 0.6 + 0.4 * Math.sin(time * 2.8 + i);

      ctx.strokeStyle = unlocked ? s.color : 'rgba(190, 225, 200, 0.55)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y + 8, 32 + pulse * 6, 15 + pulse * 3, 0, 0, TAU);
      ctx.stroke();

      const top = proj(s.x, s.y, 76 + Math.sin(time * 2.2 + i) * 5);
      if (top) {
        // Stylized OSRS Spirit Tree crown & glowing rune eyes
        ctx.fillStyle = unlocked ? '#2b6b46' : '#3a4a42';
        ctx.beginPath();
        ctx.arc(top.x, top.y, 14, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = unlocked ? s.color : '#a4bdb0';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = unlocked ? '#d8ffe8' : '#b8c8c0';
        ctx.fillRect(top.x - 5, top.y - 2, 3, 3);
        ctx.fillRect(top.x + 2, top.y - 2, 3, 3);

        ctx.font = '700 11px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(8, 12, 8, 0.88)';
        ctx.lineWidth = 3;
        const lbl = unlocked ? ('Spirit Tree · ' + s.short) : 'Unattuned Spirit Tree';
        ctx.strokeText(lbl, top.x, top.y - 20);
        ctx.fillStyle = unlocked ? '#ccffe2' : '#d0ddd5';
        ctx.fillText(lbl, top.x, top.y - 20);
      }
    }

    // 5. River Canoe Stations
    for (let i = 0; i < state.canoes.length; i++) {
      const c = state.canoes[i];
      if (p && Math.hypot(p.x - c.x, p.y - c.y) > 1700) continue;
      const pt = proj(c.x, c.y, 8);
      if (!pt || pt.x < -80 || pt.x > W + 80 || pt.y < -80 || pt.y > H + 80) continue;
      const pulse = 0.6 + 0.4 * Math.sin(time * 3.0 + i * 1.4);

      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y + 8, 28 + pulse * 5, 13 + pulse * 2, 0, 0, TAU);
      ctx.stroke();

      const top = proj(c.x, c.y, 58 + Math.sin(time * 2.6 + i) * 4);
      if (top) {
        // Wooden canoe silhouette
        ctx.fillStyle = '#8b5a2b';
        ctx.beginPath();
        ctx.moveTo(top.x - 14, top.y);
        ctx.quadraticCurveTo(top.x, top.y + 9, top.x + 14, top.y);
        ctx.quadraticCurveTo(top.x, top.y - 5, top.x - 14, top.y);
        ctx.fill();
        ctx.strokeStyle = c.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.font = '700 11px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(6, 12, 18, 0.88)';
        ctx.lineWidth = 3;
        const lbl = 'Canoe · ' + c.short;
        ctx.strokeText(lbl, top.x, top.y - 14);
        ctx.fillStyle = '#d4f2ff';
        ctx.fillText(lbl, top.x, top.y - 14);
      }
    }

    // 6. Mid-Raid Field Waypoints
    for (let i = 0; i < state.waypoints.length; i++) {
      const wp = state.waypoints[i];
      if (p && Math.hypot(p.x - wp.x, p.y - wp.y) > 1700) continue;
      const pt = proj(wp.x, wp.y, 10);
      if (!pt || pt.x < -80 || pt.x > W + 80 || pt.y < -80 || pt.y > H + 80) continue;
      const lit = !!state.litWaypoints[wp.id];
      const pulse = 0.55 + 0.45 * Math.sin(time * 3.8 + i);

      ctx.strokeStyle = lit ? wp.color : 'rgba(200, 185, 160, 0.5)';
      ctx.lineWidth = lit ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y + 8, 26 + pulse * 5, 12 + pulse * 2, 0, 0, TAU);
      ctx.stroke();

      const top = proj(wp.x, wp.y, 62 + Math.sin(time * 3 + i) * 4);
      if (top) {
        ctx.fillStyle = lit ? '#ffbe44' : '#6c6458';
        ctx.beginPath();
        ctx.moveTo(top.x, top.y - 11);
        ctx.lineTo(top.x + 8, top.y + 4);
        ctx.lineTo(top.x - 8, top.y + 4);
        ctx.closePath();
        ctx.fill();

        ctx.font = '700 11px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(12, 8, 4, 0.88)';
        ctx.lineWidth = 3;
        const lbl = lit ? ('Waypoint · ' + wp.short) : 'Dormant Waypoint';
        ctx.strokeText(lbl, top.x, top.y - 16);
        ctx.fillStyle = lit ? '#ffe6a8' : '#cfc5b4';
        ctx.fillText(lbl, top.x, top.y - 16);
      }
    }

    ctx.restore();
  }

  // Minimap icons for Spirit Trees (emerald), Canoes (cyan), Field Waypoints (amber)
  function drawMinimap(c, x0, y0, s, time) {
    if (!state.active || (state.world && state.world.isDungeon)) return;
    c.save();
    // Spirit Trees — green diamonds
    for (let i = 0; i < state.spiritTrees.length; i++) {
      const t = state.spiritTrees[i];
      const px = x0 + t.x * s, py = y0 + t.y * s;
      const unlocked = isSpiritTreeUnlocked(t.id);
      c.fillStyle = unlocked ? '#6bf0a8' : 'rgba(150, 200, 170, 0.5)';
      c.beginPath();
      c.moveTo(px, py - 3.6);
      c.lineTo(px + 3.2, py);
      c.lineTo(px, py + 3.6);
      c.lineTo(px - 3.2, py);
      c.closePath();
      c.fill();
    }
    // Canoe Stations — cyan squares
    for (let i = 0; i < state.canoes.length; i++) {
      const cn = state.canoes[i];
      const px = x0 + cn.x * s, py = y0 + cn.y * s;
      c.fillStyle = '#78d8ff';
      c.fillRect(px - 2.4, py - 2.4, 4.8, 4.8);
    }
    // Mid-Raid Field Waypoints — amber triangles (bright when lit)
    for (let i = 0; i < state.waypoints.length; i++) {
      const wp = state.waypoints[i];
      const px = x0 + wp.x * s, py = y0 + wp.y * s;
      const lit = !!state.litWaypoints[wp.id];
      c.fillStyle = lit ? '#ffcf66' : 'rgba(200, 185, 160, 0.45)';
      c.beginPath();
      c.moveTo(px, py - 3.2);
      c.lineTo(px + 3.0, py + 2.4);
      c.lineTo(px - 3.0, py + 2.4);
      c.closePath();
      c.fill();
    }
    c.restore();
  }

  // ------------------------------------------------------- Camp Stables UI
  function canCraftMount(def) {
    if (!RS.Save || !RS.Save.stashCount) return false;
    for (let i = 0; i < def.recipe.length; i++) {
      const r = def.recipe[i];
      if (RS.Save.stashCount(r.id) < r.count) return false;
    }
    return true;
  }

  function hasMountToken(def) {
    return !!(RS.Save && RS.Save.stashCount && def.tokenId && RS.Save.stashCount(def.tokenId) > 0);
  }

  function craftOrClaimMount(id) {
    const def = hasOwnProp(MOUNT_MAP, id) ? MOUNT_MAP[id] : null;
    if (!def || !RS.Save) return false;
    if (isMountUnlocked(id)) return false;

    // Token-over-recipe priority: a held token is consumed instead of the
    // recipe, exactly as before; only the durability contract changes.
    const useToken = hasMountToken(def);
    if (!useToken && !canCraftMount(def)) return false;
    const hasTx = RS.Save.txBegin && RS.Save.txCommit && RS.Save.txAbort;

    if (hasTx) {
      // Durable transaction: the exact token/recipe debit, the unlock and the
      // active selection all stage in memory (internal save() calls defer
      // while the tx is open), and the single txCommit write is the only
      // observable durable change. A failed debit, a missing mutation or a
      // commit-storage failure txAbort()s the exact pre-click profile with no
      // success cue, so a retry after storage recovery grants exactly once.
      // Save.unlockMount keeps any pre-existing numeric HP record (e.g. an
      // orphan hp saved while the mount was still locked, preserved by
      // Save.load); only a missing record defaults to 100. getMountHp matches
      // that contract exactly, so capture the expected HP before staging.
      const expectedHp = getMountHp(id);
      RS.Save.txBegin();
      try {
        if (useToken) {
          if (!RS.Save.removeFromStash(def.tokenId, 1)) throw new Error('stables-claim-abort');
        } else {
          for (let i = 0; i < def.recipe.length; i++) {
            if (!RS.Save.removeFromStash(def.recipe[i].id, def.recipe[i].count)) throw new Error('stables-craft-abort');
          }
        }
        RS.Save.unlockMount(id);
        RS.Save.setActiveMount(id);
        // Verify the staged mutation actually landed before committing.
        const ms = RS.Save.getMountState ? RS.Save.getMountState() : null;
        if (!ms || !ms.unlocked[id] || ms.active !== id || !ms.hp || ms.hp[id] !== expectedHp) {
          throw new Error('stables-mount-abort');
        }
      } catch (e) {
        RS.Save.txAbort();
        return false;
      }
      if (!RS.Save.txCommit()) {
        // Storage full/unavailable: roll back the staged debit + unlock so a
        // later retry after recovery charges exactly once.
        RS.Save.txAbort();
        return false;
      }
    } else {
      if (useToken) {
        RS.Save.removeFromStash(def.tokenId, 1);
      } else {
        for (let i = 0; i < def.recipe.length; i++) {
          RS.Save.removeFromStash(def.recipe[i].id, def.recipe[i].count);
        }
      }
      RS.Save.unlockMount(id);
      RS.Save.setActiveMount(id);
    }
    if (RS.Audio && RS.Audio.extractStart) RS.Audio.extractStart();
    return true;
  }

  function healMountAtCamp(id) {
    const def = hasOwnProp(MOUNT_MAP, id) ? MOUNT_MAP[id] : null;
    if (!def || !RS.Save || !isMountUnlocked(id)) return false;
    const hp = getMountHp(id);
    if (hp >= 100) return false;
    const cost = Math.max(5, Math.round(def.healCost * ((100 - hp) / 100)));
    if (RS.Save.stashCount('coins') < cost) return false;
    const hasTx = RS.Save.txBegin && RS.Save.txCommit && RS.Save.txAbort;

    if (hasTx) {
      // Durable transaction: the exact coin debit and the heal stage in
      // memory; one verified txCommit write is the only durable change. On
      // quota failure or throw the profile rolls back exactly (coins kept,
      // HP kept) with no success cue, so a retry charges exactly once.
      const coinsBefore = RS.Save.stashCount('coins');
      RS.Save.txBegin();
      try {
        if (!RS.Save.removeFromStash('coins', cost)) throw new Error('stables-heal-abort');
        RS.Save.healMount(id, 100);
        if (RS.Save.stashCount('coins') !== coinsBefore - cost) throw new Error('stables-heal-abort');
        if (getMountHp(id) !== 100) throw new Error('stables-heal-abort');
      } catch (e) {
        RS.Save.txAbort();
        return false;
      }
      if (!RS.Save.txCommit()) {
        RS.Save.txAbort();
        return false;
      }
    } else {
      if (!RS.Save.removeFromStash('coins', cost)) return false;
      RS.Save.healMount(id, 100);
    }
    if (RS.Audio && RS.Audio.extractStart) RS.Audio.extractStart();
    return true;
  }

  function renderStablesHtml() {
    const activeId = getActiveMountId();
    const coins = (RS.Save && RS.Save.stashCount) ? RS.Save.stashCount('coins') : 0;
    let cards = '';
    for (let i = 0; i < MOUNTS.length; i++) {
      const m = MOUNTS[i];
      const unlocked = isMountUnlocked(m.id);
      const isAct = unlocked && activeId === m.id;
      const hp = getMountHp(m.id);
      const token = !unlocked && hasMountToken(m);
      const craftable = !unlocked && !token && canCraftMount(m);
      const healCost = Math.max(5, Math.round(m.healCost * ((100 - hp) / 100)));

      let statusText = '';
      let actionHtml = '';
      if (unlocked) {
        if (hp <= 0) statusText = '<span class="mt-cond bad">CRIPPLED · 0% HP</span>';
        else if (hp < 100) statusText = '<span class="mt-cond warn">INJURED · ' + hp + '% HP</span>';
        else statusText = '<span class="mt-cond ok">HEALTHY · 100%</span>';

        if (hp < 100) {
          actionHtml += '<button type="button" class="mt-act heal" data-mt-heal="' + m.id + '"' + (coins < healCost ? ' disabled' : '') + '>HEAL (' + healCost + ' gp)</button>';
        }
        actionHtml += '<button type="button" class="mt-act' + (isAct ? ' active' : '') + '" data-mt-equip="' + m.id + '">' + (isAct ? 'ACTIVE' : 'EQUIP') + '</button>';
      } else if (token) {
        statusText = '<span class="mt-cond ok">TOKEN IN BANK</span>';
        actionHtml = '<button type="button" class="mt-act craft" data-mt-craft="' + m.id + '">CLAIM MOUNT</button>';
      } else {
        const reqs = m.recipe.map(function (r) {
          const have = (RS.Save && RS.Save.stashCount) ? RS.Save.stashCount(r.id) : 0;
          const nm = (RS.ITEMS && RS.ITEMS[r.id]) ? RS.ITEMS[r.id].name : r.id;
          return '<span class="mt-req' + (have >= r.count ? ' ok' : '') + '">' + have + '/' + r.count + ' ' + nm + '</span>';
        }).join(' ');
        statusText = '<div class="mt-reqs">' + reqs + '</div>';
        actionHtml = '<button type="button" class="mt-act craft" data-mt-craft="' + m.id + '"' + (craftable ? '' : ' disabled') + '>UNLOCK</button>';
      }

      cards += '<div class="mt-card' + (isAct ? ' equipped' : '') + (unlocked ? ' owned' : '') + '" style="--mc:' + m.color + '">' +
        '<div class="mt-card-top">' +
          '<span class="mt-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17c0-4 2-6 5-6h4l3-4 1 2 3 1-1 3-3 1v6"/><path d="M9 11 7 20M14 14l1 6M5 14 3 12"/><circle cx="17.5" cy="9.5" r=".6" fill="currentColor"/></svg></span>' +
          '<span class="mt-title"><span class="mt-name">' + m.name + '</span>' +
          '<span class="mt-tier">T' + m.tier + ' · +' + Math.round((m.gallopMul - 1) * 100) + '% SPD · ' + m.stamina + ' STA</span></span>' +
        '</div>' +
        '<div class="mt-bars" aria-hidden="true">' +
          '<span class="mt-bar-lbl">SPD</span><span class="mt-bar"><i style="width:' + Math.round(Math.min(1, Math.max(0, (m.gallopMul - 1) / 1.1)) * 100) + '%"></i></span>' +
          '<span class="mt-bar-lbl">STA</span><span class="mt-bar sta"><i style="width:' + Math.round(Math.min(1, m.stamina / 220) * 100) + '%"></i></span>' +
        '</div>' +
        '<div class="mt-card-mid">' + statusText + '</div>' +
        '<div class="mt-card-acts">' + actionHtml + '</div>' +
      '</div>';
    }

    return '<div class="stables-box" id="stables-box">' +
      '<div class="stables-head">' +
        '<span>CAMP STABLES &amp; MOUNTS</span>' +
        '<span>Tap Mount button in raid (N on desktop) · Knocked off on hit</span>' +
      '</div>' +
      '<div class="stables-grid">' + cards + '</div>' +
    '</div>';
  }

  // Reentrancy guard: a nested stables selection raised from within the
  // refresh callback (or any listener) must never double-apply or double-write.
  let stablesSelectBusy = false;

  function stablesDeny(notify, message) {
    if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
    if (notify) notify(message, 'warn');
  }

  // Equip/unequip as one durable selection transaction: catalog + ownership
  // are validated first, the staged mutation is verified in memory, and the
  // single txCommit write is the only observable durable change. A quota
  // failure, a silent no-op setter or any throw rolls the profile back to the
  // exact pre-click state with deny feedback instead of a success click.
  function equipMountAtCamp(idAttr, onChange, notify) {
    const S = RS.Save;
    const id = typeof idAttr === 'string' ? idAttr : '';
    const def = hasOwnProp(MOUNT_MAP, id) ? MOUNT_MAP[id] : null;
    const ms0 = S.getMountState ? S.getMountState() : null;
    const owned = !!(def && ms0 && ms0.unlocked && hasOwnProp(ms0.unlocked, id) && ms0.unlocked[id]);
    if (!def || !owned) {
      // Unknown or unowned id: consume the click but never fake success.
      stablesDeny(notify, def ? 'That mount is not unlocked yet.' : 'Unknown mount — nothing to equip.');
      return true;
    }
    const cur = getActiveMountId();
    const desired = cur === id ? null : id;
    const hasTx = S.txBegin && S.txCommit && S.txAbort;
    const before = ms0.active || null;
    if (hasTx) {
      S.txBegin();
      try {
        S.setActiveMount(desired);
        const ms = S.getMountState ? S.getMountState() : null;
        if (!ms || (ms.active || null) !== desired) throw new Error('stables-equip-abort');
      } catch (e) {
        S.txAbort();
        stablesDeny(notify, 'Could not change mount — selection rolled back.');
        return true;
      }
      if (!S.txCommit()) {
        // Storage full/unavailable: roll back the staged selection exactly.
        S.txAbort();
        stablesDeny(notify, 'Save unavailable — mount selection not changed.');
        return true;
      }
    } else {
      S.setActiveMount(desired);
      const ms = S.getMountState ? S.getMountState() : null;
      if (!ms || (ms.active || null) !== desired) {
        // Silent no-op / refused setter: restore the exact prior active id.
        if ((ms && (ms.active || null)) !== before) S.setActiveMount(before);
        stablesDeny(notify, 'Could not change mount — selection not applied.');
        return true;
      }
    }
    if (RS.Audio && RS.Audio.click) RS.Audio.click();
    if (onChange) onChange();
    return true;
  }

  function handleStablesClick(ev, onChange, notify) {
    const target = ev && ev.target;
    const eq = target && target.closest ? target.closest('[data-mt-equip]') : null;
    if (eq && RS.Save && RS.Save.setActiveMount) {
      if (stablesSelectBusy) return false;
      stablesSelectBusy = true;
      try {
        return equipMountAtCamp(eq.getAttribute('data-mt-equip'), onChange, notify);
      } finally {
        stablesSelectBusy = false;
      }
    }
    const cr = target && target.closest ? target.closest('[data-mt-craft]') : null;
    if (cr && !cr.disabled) {
      if (craftOrClaimMount(cr.getAttribute('data-mt-craft')) && onChange) onChange();
      return true;
    }
    const hl = target && target.closest ? target.closest('[data-mt-heal]') : null;
    if (hl && !hl.disabled) {
      if (healMountAtCamp(hl.getAttribute('data-mt-heal')) && onChange) onChange();
      return true;
    }
    return false;
  }

  // Rare mount token drop helper for bosses & high-tier foes
  function rollMountDrop(enemy) {
    if (!enemy) return null;
    const rank = enemy.rank || 'normal';
    const r = Math.random();
    if (rank === 'boss') {
      if (r < 0.08) return 'mount_horn_elk';
      if (r < 0.18) return 'mount_chitin_spider';
      if (r < 0.28) return 'mount_whistle_wolf';
    } else if (rank === 'champion' || rank === 'elite') {
      if (r < 0.04) return 'mount_chitin_spider';
      if (r < 0.10) return 'mount_whistle_wolf';
      if (r < 0.16) return 'mount_reins_horse';
    } else if (r < 0.008) {
      return 'mount_reins_horse';
    }
    return null;
  }

  let regionCache=new WeakMap();
  function regionSwap(ctx) {
    if(state.world)regionCache.set(state.world,{spiritTrees:state.spiritTrees,canoes:state.canoes,waypoints:state.waypoints,litWaypoints:state.litWaypoints});
    const old=regionCache.get(ctx.world);
    state.world=ctx.world;state.nearNode=null;state.travelChannel=null;state.castT=0;
    if(old)Object.assign(state,old);
    else {state.litWaypoints={};initLegacyTravelNodes(ctx.world);}
    hideTravelPrompt();updateHudButton();
  }
  function beginRegionRaid(ctx){regionCache=new WeakMap();startRaid(ctx);}
  RS.Mounts = {
    regionSwap,beginRegionRaid,
    MOUNTS: MOUNTS,
    SPIRIT_TREES: SPIRIT_TREES,
    CANOE_STATIONS: CANOE_STATIONS,
    FIELD_WAYPOINTS: FIELD_WAYPOINTS,
    startRaid: startRaid,
    stopRaid: stopRaid,
    setWorld: setWorld,
    update: update,
    toggleMount: toggleMount,
    dismount: dismount,
    onPlayerHit: onPlayerHit,
    onPlayerAction: onPlayerAction,
    getSpeedMul: getSpeedMul,
    getSightMul: getSightMul,
    isMounted: function () { return state.mounted; },
    isGalloping: function () { return !!(state.mounted && state.galloping); },
    getActiveMountId: function () { return state.mountId || getActiveMountId(); },
    getSpiritTrees: function () { return state.spiritTrees && state.spiritTrees.length ? state.spiritTrees : SPIRIT_TREES; },
    getCanoeStations: function () { return state.canoes && state.canoes.length ? state.canoes : CANOE_STATIONS; },
    isChanneling: function () { return state.castT > 0 || !!state.travelChannel; },
    drawWorldMarkers: drawWorldMarkers,
    drawMinimap: drawMinimap,
    renderStablesHtml: renderStablesHtml,
    handleStablesClick: handleStablesClick,
    rollMountDrop: rollMountDrop,
  };
})();

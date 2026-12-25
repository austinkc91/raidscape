// Raidscape — living world: day/night cycle, per-biome weather, mid-raid world
// events, teleport shrines & tabs, unlockable spawn points and hidden rare spawns.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U || {
    clamp: function (v, a, b) { return Math.max(a, Math.min(b, v)); },
    lerp: function (a, b, t) { return a + (b - a) * t; },
    dist: function (ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); },
  };
  const TAU = Math.PI * 2;

  // Additive read-only inventory query used by the raid-key gates (main.js /
  // ui.js) and Veilbound expedition loot checks. RaidInventory lives in
  // loot.js (owned elsewhere), so install only when missing — never replace.
  if (RS.RaidInventory && RS.RaidInventory.prototype && !RS.RaidInventory.prototype.countOf) {
    RS.RaidInventory.prototype.countOf = function (id) {
      let n = 0;
      const items = this.items || [];
      for (let i = 0; i < items.length; i++) if (items[i].id === id) n += items[i].count;
      return n;
    };
  }

  // ------------------------------------------------------- day/night config
  // Full 24h cycle in 260s; raids start at 0.34 (~08:10 bright OSRS morning),
  // reach dusk around 112s, moonlit night 132..212s, and dawn around 222s.
  const CYCLE_SECONDS = 260;
  const START_DAY_TIME = 0.34;

  // Fixed overworld Teleport Shrines (1 per biome/region pocket).
  const SHRINES = [
    { id: 'shrine_haven', name: 'Haven Waystone', short: 'Haven', biome: 'isle', x: 11720, y: 8180, color: '#6fd8ff', starter: true },
    { id: 'shrine_pines', name: 'Oldwood Waystone', short: 'Oldwood', biome: 'pines', x: 5450, y: 4250, color: '#8ef0a8', starter: false },
    { id: 'shrine_frost', name: 'Frostpeak Waystone', short: 'Frostpeak', biome: 'highlands', x: 15550, y: 3850, color: '#9ee8ff', starter: false },
    { id: 'shrine_mire',  name: 'Mirefen Waystone', short: 'Mirefen', biome: 'mirebog', x: 17150, y: 11750, color: '#c09bff', starter: false },
    { id: 'shrine_ruins', name: 'Sunken Waystone', short: 'Sunken', biome: 'ruins', x: 6850, y: 11850, color: '#ffd27d', starter: false },
  ];

  // Weather tables per biome (id -> weighted list of weather states).
  const BIOME_WEATHER = {
    pines:     [{ id: 'clear', w: 8 }, { id: 'rain', w: 1 }, { id: 'wind', w: 2 }],
    highlands: [{ id: 'clear', w: 3 }, { id: 'snow', w: 5 }, { id: 'blizzard', w: 2 }],
    mirebog:   [{ id: 'mist', w: 4 }, { id: 'rain', w: 4 }, { id: 'storm', w: 2 }],
    ruins:     [{ id: 'clear', w: 3 }, { id: 'ash', w: 5 }, { id: 'wind', w: 2 }],
    shore:     [{ id: 'clear', w: 4 }, { id: 'sandstorm', w: 3 }, { id: 'rain', w: 3 }],
    foundry:   [{ id: 'ash', w: 6 }, { id: 'clear', w: 3 }, { id: 'wind', w: 1 }],
    crypts:    [{ id: 'mist', w: 5 }, { id: 'rain', w: 3 }, { id: 'storm', w: 2 }],
    isle:      [{ id: 'clear', w: 5 }, { id: 'rain', w: 3 }, { id: 'wind', w: 2 }],
  };

  const WEATHER_META = {
    clear:     { label: 'Clear',     icon: '☀', fogMul: 1.00, sightMul: 1.00, tint: [0.0, 0.0, 0.0],   tintA: 0.00, density: 0 },
    wind:      { label: 'Breezy',    icon: '〰', fogMul: 0.94, sightMul: 0.96, tint: [0.85, 0.92, 0.85], tintA: 0.04, density: 28 },
    rain:      { label: 'Rain',      icon: '🌧', fogMul: 0.78, sightMul: 0.88, tint: [0.34, 0.48, 0.68], tintA: 0.14, density: 72 },
    storm:     { label: 'Storm',     icon: '⛈', fogMul: 0.64, sightMul: 0.80, tint: [0.22, 0.30, 0.48], tintA: 0.22, density: 105 },
    snow:      { label: 'Snow',      icon: '❄', fogMul: 0.76, sightMul: 0.86, tint: [0.82, 0.90, 1.00], tintA: 0.12, density: 64 },
    blizzard:  { label: 'Blizzard',  icon: '❅', fogMul: 0.58, sightMul: 0.76, tint: [0.76, 0.86, 0.98], tintA: 0.20, density: 110 },
    mist:      { label: 'Bog Mist',  icon: '🌫', fogMul: 0.60, sightMul: 0.80, tint: [0.46, 0.60, 0.54], tintA: 0.18, density: 42 },
    ash:       { label: 'Ashfall',   icon: '✦', fogMul: 0.72, sightMul: 0.84, tint: [0.68, 0.42, 0.28], tintA: 0.14, density: 58 },
    sandstorm: { label: 'Sandstorm', icon: '≋', fogMul: 0.62, sightMul: 0.78, tint: [0.86, 0.68, 0.38], tintA: 0.19, density: 86 },
  };

  // Starter spawn points unlocked immediately; others unlock via exploration or extractions.
  const STARTER_SPAWNS = { haven: true, east: true, west: true };
  const EDGE_SPAWNS = { north: true, south: true, oldwood: true };
  const HOT_SPAWNS = { emberdeep: true, bloodfen: true, witchlight: true, reliquary: true };

  // World Boss archetypes for mid-raid wandering boss event.
  const WORLD_BOSSES = [
    { kind: 'golem',    name: 'Frostbound Colossus',  title: 'WORLD BOSS', col: '#80e5ff', hpMul: 1.55, dmgMul: 1.25 },
    { kind: 'elder_treant', name: 'Blighted Forest Titan', title: 'WORLD BOSS', col: '#78e898', hpMul: 1.50, dmgMul: 1.20 },
    { kind: 'cultist',  name: 'Ashen Dreadknight',    title: 'WORLD BOSS', col: '#ff8a5c', hpMul: 1.45, dmgMul: 1.30 },
  ];

  // ------------------------------------------------------- color helpers
  function lerpColorHex(a, b, t) {
    t = U.clamp(t, 0, 1);
    const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
    const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
    const r = Math.round(ar + (br - ar) * t);
    const g = Math.round(ag + (bg - ag) * t);
    const bl = Math.round(ab + (bb - ab) * t);
    return (r << 16) | (g << 8) | bl;
  }

  function rgbToHex(r, g, b) {
    return ((U.clamp(Math.round(r * 255), 0, 255) << 16) |
            (U.clamp(Math.round(g * 255), 0, 255) << 8) |
            U.clamp(Math.round(b * 255), 0, 255));
  }

  // ------------------------------------------------------- state
  const state = {
    active: false,
    world: null,
    player: null,
    combat: null,
    lootSys: null,
    raid: null,
    rng: Math.random,

    // Day/night
    dayTime: START_DAY_TIME,   // 0..1 (0=midnight, 0.25=dawn, 0.5=noon, 0.75=dusk)
    nightFactor: 0,            // 0=day, 1=deep night
    phase: 'day',              // day | dusk | night | dawn
    prevPhase: 'day',

    // Weather
    biomeId: 'isle',
    biomeWeathers: {},
    weather: 'clear',
    prevWeather: 'clear',
    weatherBlend: 1,
    nextWeatherShiftAt: 65,
    elapsed: 0,

    // Pre-allocated weather particles (zero per-frame allocations)
    wParts: [],
    wInit: false,

    // World events
    activeEvent: null,         // { type, title, x, y, radius, maxRadius, timer, duration, boss, chest, ... }
    nextEventAt: 58,
    eventCount: 0,
    lastEventType: null,

    // Banner state
    banner: null,              // { title, sub, color, t, dur }

    // Teleport shrines & channeling
    shrines: [],               // overworld shrine instances for current raid
    nearShrine: null,          // shrine player is currently standing beside
    shrineCd: 0,               // cooldown between shrine hops
    shrineMenuOpen: false,
    teleChannel: null,         // { kind, label, tx, ty, t, dur, color, onDone }

    // Hidden rare spawns
    rareSpawns: [],            // [{ id, kind, name, x, y, enemy, used, revealed, color }]

    // Roadmap #20: one optional obelisk pact per continent raid
    obeliskPact: null,         // { regionId, name, color, x, y, chosen, guardian, rewarded, revealed }

    // Cursed zone tick
    curseTick: 0,
    inCursedZone: false,

    // Stormfang Sea Squall: 'exposed' | 'windbreak' | null, recomputed each frame
    coastalExposure: null,

    // Cached environment struct (reused each frame)
    env: {
      skyHex: 0x8ad2f7,
      fogHex: 0xcde9ff,
      fogNear: 1050,
      fogFar: 2850,
      hemiSkyHex: 0xcfefff,
      hemiGroundHex: 0xd2b985,
      hemiIntensity: 0.66,
      dirHex: 0xffe9b8,
      dirIntensity: 1.06,
      dirX: 760, dirY: 1500, dirZ: -420,
      nightFactor: 0,
      duskGlow: 0,
      phase: 'day',
      weather: 'clear',
      coastalExposure: null,
      clockText: '08:10',
      lightBoost: 1,
    },
  };

  function ensureWeatherParticles() {
    if (state.wInit) return;
    state.wInit = true;
    state.wParts.length = 0;
    for (let i = 0; i < 120; i++) {
      state.wParts.push({
        x: Math.random(),
        y: Math.random(),
        s: 0.6 + Math.random() * 0.8,
        ph: Math.random() * TAU,
      });
    }
  }

  function pickWeighted(list, rng) {
    let total = 0;
    for (let i = 0; i < list.length; i++) total += list[i].w;
    let r = (rng ? rng() : Math.random()) * total;
    for (let i = 0; i < list.length; i++) {
      r -= list[i].w;
      if (r <= 0) return list[i].id;
    }
    return list[0].id;
  }

  function rollAllBiomeWeathers(regionId, rng) {
    const out = {};
    for (const k in BIOME_WEATHER) {
      out[k] = pickWeighted(BIOME_WEATHER[k], rng);
    }
    if (regionId === 'foundry') out.ruins = 'ash';
    if (regionId === 'crypts') out.mirebog = 'mist';
    return out;
  }

  function biomeAtPlayer(world, player) {
    if (!world || world.isDungeon) return 'isle';
    if (player && RS.Biomes && RS.Biomes.at) {
      const b = world.biomeAt ? world.biomeAt(player.x,player.y) : RS.Biomes.at(player.x, player.y);
      if (b && b.id) return b.legacyBiomeId || b.id;
    }
    return (world.region && world.region.id) || 'isle';
  }

  // ------------------------------------------------------- unlockable spawns
  function isSpawnUnlocked(id) {
    if (!id || STARTER_SPAWNS[id]) return true;
    if (RS.Save && RS.Save.isSpawnUnlocked && RS.Save.isSpawnUnlocked(id)) return true;
    const stats = RS.Save && RS.Save.get ? (RS.Save.get().stats || {}) : {};
    const ex = stats.extractions || 0;
    if (EDGE_SPAWNS[id] && ex >= 1) return true;
    if (HOT_SPAWNS[id] && ex >= 3) return true;
    return false;
  }

  function spawnUnlockHint(id) {
    if (isSpawnUnlocked(id)) return '';
    if (EDGE_SPAWNS[id]) return 'Unlock by visiting this gate or completing 1 extraction';
    if (HOT_SPAWNS[id]) return 'Unlock by reaching this hot zone in a raid or completing 3 extractions';
    return 'Explore the realm to unlock this drop point';
  }

  function checkSpawnUnlocks(player, world) {
    if (!player || !world || world.isDungeon || !RS.SPAWN_POINTS) return;
    // Legacy drop-point proximity only applies on legacy world; expansion
    // continents carry world.continentProfile and never unlock these drops.
    if (world.continentProfile) return;
    if (!RS.Save || !RS.Save.unlockSpawn) return;
    for (let i = 0; i < RS.SPAWN_POINTS.length; i++) {
      const sp = RS.SPAWN_POINTS[i];
      if (isSpawnUnlocked(sp.id)) continue;
      const rad = sp.cat === 'hot' ? 950 : 900;
      if (Math.hypot(player.x - sp.x, player.y - sp.y) <= rad) {
        if (RS.Save.unlockSpawn(sp.id)) {
          showBanner('DROP POINT UNLOCKED', sp.name + ' is now available before raids', '#8fe8a8', 4.5);
          if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
          if (RS.Skills) RS.Skills.addXp('agility', 55);
        }
      }
    }
  }

  // ------------------------------------------------------- shrines
  function isShrineUnlocked(id) {
    for (let i = 0; i < SHRINES.length; i++) {
      if (SHRINES[i].id === id && SHRINES[i].starter) return true;
    }
    return !!(RS.Save && RS.Save.isShrineUnlocked && RS.Save.isShrineUnlocked(id));
  }

  function unlockedShrines() {
    const out = [];
    for (let i = 0; i < state.shrines.length; i++) {
      if (isShrineUnlocked(state.shrines[i].id)) out.push(state.shrines[i]);
    }
    return out;
  }

  function findOpenSpot(world, cx, cy, minR, maxR, rng) {
    rng = rng || Math.random;
    const pad = 340;
    for (let tries = 0; tries < 60; tries++) {
      const a = rng() * TAU;
      const d = minR + rng() * Math.max(10, maxR - minR);
      const x = U.clamp(cx + Math.cos(a) * d, pad, world.w - pad);
      const y = U.clamp(cy + Math.sin(a) * d, pad, world.h - pad);
      if (world.isBlocked && world.isBlocked(x, y, 44)) continue;
      if (world.campfireAt && world.campfireAt(x, y, 160)) continue;
      if (world.spawn && Math.hypot(x - world.spawn.x, y - world.spawn.y) < 600) continue;
      return { x: x, y: y };
    }
    return { x: U.clamp(cx, pad, world.w - pad), y: U.clamp(cy, pad, world.h - pad) };
  }

  // Verdant Veil Lantern Trail: three sequential, deterministic lantern steps
  // strung across clear terrain. Every point is sampled from the raid rng so
  // the same seed always replays the same trail (reviewers/tests rely on it).
  function lanternTrailPoints(world, player, rng) {
    const pts = [];
    let cx = (player && player.x) || world.w / 2;
    let cy = (player && player.y) || world.h / 2;
    for (let i = 0; i < 3; i++) {
      let best = null;
      for (let t = 0; t < 90 && !best; t++) {
        const a = rng() * TAU;
        const d = 280 + rng() * 620;
        const x = U.clamp(cx + Math.cos(a) * d, 340, world.w - 340);
        const y = U.clamp(cy + Math.sin(a) * d, 340, world.h - 340);
        if (world.isBlocked && world.isBlocked(x, y, 40)) continue;
        if (world.campfireAt && world.campfireAt(x, y, 160)) continue;
        if (i > 0 && Math.hypot(x - pts[i - 1].x, y - pts[i - 1].y) < 220) continue;
        best = { x: x, y: y };
      }
      if (!best) {
        // Deterministic fallback: walk a tight ring around the previous point
        // toward the world centre until something opens up.
        const tx = world.w / 2, ty = world.h / 2;
        const baseA = Math.atan2(ty - cy, tx - cx);
        for (let t = 0; t < 40 && !best; t++) {
          const a = baseA + (t % 2 ? 1 : -1) * Math.ceil(t / 2) * 0.35;
          const x = U.clamp(cx + Math.cos(a) * 300, 340, world.w - 340);
          const y = U.clamp(cy + Math.sin(a) * 300, 340, world.h - 340);
          if (world.isBlocked && world.isBlocked(x, y, 22)) continue;
          if (i > 0 && Math.hypot(x - pts[i - 1].x, y - pts[i - 1].y) < 180) continue;
          best = { x: x, y: y };
        }
      }
      if (!best) best = { x: U.clamp(cx + 300, 340, world.w - 340), y: U.clamp(cy, 340, world.h - 340) };
      pts.push(best);
      cx = best.x;
      cy = best.y;
    }
    return pts;
  }

  // Lantern expedition steps: three sequential, deterministic lantern steps
  // strung around a region landmark (Smuggler's Lantern / tide-landmark for
  // Tide, Aurora Monastery / frost-landmark for Frostlight). The same
  // raid seed always replays the same trail; every step is pairwise-separated
  // clear land — never water, rock or another lantern's post — and the whole
  // trail stays within the landmark's vicinity.
  function tideLanternPoints(world, anchor, rng) {
    const ax = anchor && Number.isFinite(anchor.x) ? anchor.x : world.w / 2;
    const ay = anchor && Number.isFinite(anchor.y) ? anchor.y : world.h / 2;
    const pts = [];
    function open(x, y) {
      x = U.clamp(x, 340, world.w - 340);
      y = U.clamp(y, 340, world.h - 340);
      if (Math.hypot(x - ax, y - ay) > 1300) return null;
      if (world.isBlocked && world.isBlocked(x, y, 34)) return null;
      if (world.campfireAt && world.campfireAt(x, y, 150)) return null;
      for (let i = 0; i < pts.length; i++) {
        if (Math.hypot(x - pts[i].x, y - pts[i].y) < 260) return null;
      }
      return { x: x, y: y };
    }
    for (let i = 0; i < 3; i++) {
      const ox = i === 0 ? ax : pts[i - 1].x;
      const oy = i === 0 ? ay : pts[i - 1].y;
      let best = null;
      for (let t = 0; t < 140 && !best; t++) {
        const a = rng() * TAU;
        const d = 260 + rng() * 660;
        best = open(ox + Math.cos(a) * d, oy + Math.sin(a) * d);
      }
      if (!best) {
        // Deterministic golden-angle spiral scan around the anchor: keeps the
        // trail near the landmark even when the coast is mostly reef and water.
        const GA = Math.PI * (3 - Math.sqrt(5));
        for (let t = 1; t <= 560 && !best; t++) {
          const a = t * GA;
          const r = 240 + t * 1.9;
          if (r > 1300) break;
          best = open(ax + Math.cos(a) * r, ay + Math.sin(a) * r);
        }
      }
      if (!best) best = { x: U.clamp(ax + 300, 340, world.w - 340), y: U.clamp(ay, 340, world.h - 340) };
      pts.push(best);
    }
    return pts;
  }

  function buildShrines(world) {
    state.shrines = [];
    if (!world || world.isDungeon) return;
    for (let i = 0; i < SHRINES.length; i++) {
      const s = SHRINES[i];
      let sx = s.x, sy = s.y;
      if (world.isBlocked && world.isBlocked(sx, sy, 36)) {
        const alt = findOpenSpot(world, sx, sy, 60, 260, state.rng);
        sx = alt.x; sy = alt.y;
      }
      state.shrines.push({
        id: s.id, name: s.name, short: s.short, biome: s.biome,
        x: sx, y: sy, color: s.color, starter: !!s.starter,
      });
    }
  }

  // ------------------------------------------------------- hidden rare spawns
  function buildRareSpawns(world, combat, lootSys) {
    state.rareSpawns = [];
    if (!world || world.isDungeon) return;
    const rng = state.rng;
    const anchors = [
      { kind: 'rare_imp',     name: 'Ancient Golden Imp',      color: '#ffd954', bx: 4800,  by: 6200 },
      { kind: 'rare_spirit',  name: 'Gilded Relic Spirit',     color: '#88ffd4', bx: 18400, by: 4800 },
      { kind: 'rare_obelisk', name: 'Forgotten Runic Obelisk', color: '#c89bff', bx: 14600, by: 13200 },
      { kind: 'rare_imp',     name: 'Treasure Sprite',         color: '#ffdf6b', bx: 8600,  by: 13600 },
    ];
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const spot = findOpenSpot(world, a.bx + (rng() - 0.5) * 1800, a.by + (rng() - 0.5) * 1400, 120, 700, rng);
      const entry = {
        id: 'rare_' + i,
        kind: a.kind,
        name: a.name,
        color: a.color,
        x: spot.x,
        y: spot.y,
        used: false,
        revealed: false,
        enemy: null,
      };
      if ((a.kind === 'rare_imp' || a.kind === 'rare_spirit') && combat && combat.spawnSpecialEnemy) {
        const baseType = a.kind === 'rare_imp' ? 'goblin' : 'wraith';
        const en = combat.spawnSpecialEnemy(baseType, spot.x, spot.y, {
          name: a.name,
          rank: 'champion',
          lootTier: 3,
          hpMul: a.kind === 'rare_imp' ? 1.15 : 1.35,
          dmgMul: a.kind === 'rare_imp' ? 0.75 : 1.1,
          speedMul: a.kind === 'rare_imp' ? 1.28 : 1.08,
          isRareSpawn: true,
          rareKind: a.kind,
          fleePlayer: a.kind === 'rare_imp',
        });
        entry.enemy = en;
      }
      state.rareSpawns.push(entry);
    }
  }

  // ------------------------------------------------------- banners & HUD
  const bannerWait = [];
  function eventBannerFree() {
    return !(RS.UI && RS.UI.noticeFree) || RS.UI.noticeFree('event');
  }
  function showBanner(title, sub, color, dur) {
    // Sequential HUD notifications: wait behind a live discovery / region /
    // level-up banner instead of stacking on top of it.
    if (state.banner || !eventBannerFree()) {
      if (state.banner && state.banner.title === String(title || '')) return;
      if (bannerWait.length < 6) bannerWait.push([title, sub, color, dur]);
      return;
    }
    state.banner = {
      title: String(title || ''),
      sub: String(sub || ''),
      color: color || '#ffd966',
      t: 0,
      dur: Math.min(dur || 5.2, 2.6),   // keep event banners short
    };
    const el = document.getElementById('world-event-banner');
    if (el) {
      const tEl = el.querySelector('.web-title');
      const sEl = el.querySelector('.web-sub');
      if (tEl) tEl.textContent = state.banner.title;
      if (sEl) sEl.textContent = state.banner.sub;
      el.style.setProperty('--web-col', state.banner.color);
      el.classList.remove('hidden');
      el.classList.add('show');
      if (RS.UI && RS.UI.layoutNotices) RS.UI.layoutNotices();
    }
  }

  function hideBanner() {
    state.banner = null;
    if (bannerWait.length && eventBannerFree()) {
      const nx = bannerWait.shift();
      showBanner(nx[0], nx[1], nx[2], nx[3]);
      return;
    }
    const el = document.getElementById('world-event-banner');
    if (el) {
      el.classList.remove('show');
      el.classList.add('hidden');
      if (RS.UI && RS.UI.layoutNotices) RS.UI.layoutNotices();
    }
  }

  function updateHudBadge() {
    const badge = document.getElementById('hud-world-badge');
    if (!badge) return;
    if (!state.active || (state.world && state.world.isDungeon)) {
      badge.classList.add('hidden');
      return;
    }
    badge.classList.remove('hidden');
    const env = state.env;
    const wm = WEATHER_META[state.weather] || WEATHER_META.clear;
    const icon = state.phase === 'night' ? '☾' : (state.phase === 'dusk' || state.phase === 'dawn' ? '◐' : '☀');
    const phaseLabel = state.phase === 'night' ? 'NIGHT +LOOT' :
      (state.phase === 'dusk' ? 'DUSK' : (state.phase === 'dawn' ? 'DAWN' : 'DAY'));
    const timeEl = badge.querySelector('.hwb-time');
    const wxEl = badge.querySelector('.hwb-wx');
    if (timeEl) timeEl.textContent = icon + ' ' + env.clockText + ' · ' + phaseLabel;
    const squallLabel = state.coastalExposure === 'windbreak' ? 'Sea Squall · Windbreak'
      : (state.coastalExposure === 'exposed' ? 'Sea Squall · Exposed' : null);
    if (wxEl) wxEl.textContent = wm.icon + ' ' + (squallLabel || wm.label) + (state.inCursedZone ? ' · CURSED' : '');
    badge.classList.toggle('is-night', state.phase === 'night');
    badge.classList.toggle('is-cursed', state.inCursedZone);
  }

  function updateShrinePrompt() {
    const el = document.getElementById('shrine-prompt');
    if (!el) return;
    const pact = nearbyPact();
    if (pact) {
      const title = el.querySelector('.sp-title');
      const buttons = el.querySelector('.sp-btns');
      if (title) title.textContent = pact.name + ' — Choose one';
      if (buttons && buttons.dataset.key !== 'pact') {
        buttons.dataset.key = 'pact';
        buttons.innerHTML =
          '<button type="button" class="sp-btn" data-pact="sanctuary">Sanctuary · 45s blessing + 95 Runecrafting XP</button>' +
          '<button type="button" class="sp-btn" data-pact="relic">Relic · Defeat the guardian for a Runic Cache</button>';
      }
      el.classList.remove('hidden');
      return;
    }
    const sh = state.nearShrine;
    if (!state.active || !sh || (state.world && state.world.isDungeon) || state.teleChannel) {
      el.classList.add('hidden');
      state.shrineMenuOpen = false;
      return;
    }
    const list = unlockedShrines().filter(function (s) { return s.id !== sh.id; });
    el.classList.remove('hidden');
    const titleEl = el.querySelector('.sp-title');
    const btnsEl = el.querySelector('.sp-btns');
    if (titleEl) titleEl.textContent = sh.name + (list.length ? ' — Waystone Travel' : ' — Attuned (find more Waystones)');
    if (btnsEl) {
      const key = sh.id + ':' + list.map(function (s) { return s.id; }).join(',') + ':' + (state.shrineCd > 0 ? 'cd' : 'ok');
      if (btnsEl.dataset.key !== key) {
        btnsEl.dataset.key = key;
        if (!list.length) {
          btnsEl.innerHTML = '<span class="sp-empty">Discover another biome Waystone to teleport between them</span>';
        } else {
          btnsEl.innerHTML = list.map(function (dest) {
            return '<button type="button" class="sp-btn" data-shrine-dest="' + dest.id + '"' +
              (state.shrineCd > 0 ? ' disabled' : '') + '>' + dest.short + '</button>';
          }).join('');
        }
      }
    }
  }

  function bindShrineClicks() {
    const el = document.getElementById('shrine-prompt');
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    // The HUD ignores pointer input by default. Let shrine controls receive taps.
    const buttons = el.querySelector('.sp-btns');
    if (buttons && buttons.style) buttons.style.pointerEvents = 'auto';
    el.addEventListener('click', function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-shrine-dest], [data-pact]') : null;
      if (!btn) return;
      if (btn.hasAttribute('data-pact')) {
        chooseObeliskPact(btn.dataset.pact);
        updateShrinePrompt();
        return;
      }
      const destId = btn.getAttribute('data-shrine-dest');
      teleportToShrine(destId);
    });
  }

  // ------------------------------------------------------- teleportation
  // Spiral outward from (cx, cy) to the nearest spot clear at radius `r`
  // (player clearance) that is not a cramped crack. Returns the original
  // point if it is already clear.
  function findSafeLanding(world, cx, cy, r) {
    r = r || 18;
    if (!world || !world.isBlocked) return { x: cx, y: cy };
    function roomy(x, y) {
      if (world.isBlocked(x, y, r)) return false;
      let free = 0;
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4;
        if (!world.isBlocked(x + Math.cos(a) * 28, y + Math.sin(a) * 28, 15)) free++;
      }
      return free >= 3;
    }
    if (roomy(cx, cy)) return { x: cx, y: cy };
    for (let ring = 14; ring <= 560; ring += 14) {
      const steps = Math.max(12, Math.round(ring / 7));
      let best = null, bestD = Infinity;
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2 + ring * 0.013;
        const x = cx + Math.cos(a) * ring, y = cy + Math.sin(a) * ring;
        if (!roomy(x, y)) continue;
        const d = Math.hypot(x - cx, y - cy);
        if (d < bestD) { bestD = d; best = { x: x, y: y }; }
      }
      if (best) return best;
    }
    if (!world.isBlocked(cx, cy, 15)) return { x: cx, y: cy };
    for (let ring = 14; ring <= 560; ring += 14) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = cx + Math.cos(a) * ring, y = cy + Math.sin(a) * ring;
        if (!world.isBlocked(x, y, 15)) return { x: x, y: y };
      }
    }
    return { x: cx, y: cy };
  }

  // Gate Teleport landing: keep the preferred point if clear, otherwise probe
  // alternate angles and radii around the extraction gate, and finally the
  // gate centre itself, so the player never lands inside a cliff or gate prop.
  function findGateLanding(world, gate, tx, ty) {
    if (!world || !world.isBlocked) return { x: tx, y: ty };
    if (!world.isBlocked(tx, ty, 18)) return { x: tx, y: ty };
    const base = Math.atan2(ty - gate.y, tx - gate.x);
    const radii = [140, 120, 165, 190, 100, 215, 240, 80];
    for (let ri = 0; ri < radii.length; ri++) {
      for (let k = 0; k < 24; k++) {
        const off = Math.ceil(k / 2) * (Math.PI / 12) * (k % 2 ? -1 : 1);
        const a = base + off;
        const x = U.clamp(gate.x + Math.cos(a) * radii[ri], 260, world.w - 260);
        const y = U.clamp(gate.y + Math.sin(a) * radii[ri], 260, world.h - 260);
        if (!world.isBlocked(x, y, 18)) return { x: x, y: y };
      }
    }
    if (!world.isBlocked(gate.x, gate.y, 18)) return { x: gate.x, y: gate.y };
    return findSafeLanding(world, gate.x, gate.y, 18);
  }

  function teleportToShrine(destId) {
    if (!state.active || !state.player || !state.player.alive) return false;
    if (RS.Wilderness && RS.Wilderness.isTeleportBlocked && RS.Wilderness.isTeleportBlocked()) {
      RS.Wilderness.notifyTeleportBlocked();
      return false;
    }
    if (state.world && state.world.isDungeon) return false;
    if (state.teleChannel || state.shrineCd > 0) return false;
    let dest = null;
    for (let i = 0; i < state.shrines.length; i++) {
      if (state.shrines[i].id === destId && isShrineUnlocked(destId)) {
        dest = state.shrines[i];
        break;
      }
    }
    if (!dest) return false;
    const land = findSafeLanding(state.world, dest.x + 36, dest.y + 36, 18);
    startTeleport('shrine', {
      label: dest.name,
      tx: land.x,
      ty: land.y,
      dur: 1.35,
      color: dest.color || '#6fd8ff',
      onDone: function () { state.shrineCd = 4.0; },
    });
    return true;
  }

  function useTeleportTab(itemId) {
    if (!state.active || !state.player || !state.player.alive) return { ok: false, msg: 'Cannot teleport' };
    if (RS.Wilderness && RS.Wilderness.isTeleportBlocked && RS.Wilderness.isTeleportBlocked()) {
      RS.Wilderness.notifyTeleportBlocked();
      return { ok: false, msg: 'Blocked past Wilderness Level 20' };
    }
    if (state.world && state.world.isDungeon) return { ok: false, msg: 'Blocked underground' };
    if (state.teleChannel) return { ok: false, msg: 'Already channeling' };
    const p = state.player;

    if (itemId === 'tele_haven') {
      const sp = (state.world && state.world.spawn) || RS.SPAWN || { x: 12000, y: 8000 };
      // Historical "Haven" tab, but the real anchor is the current region's own
      // start — never advertise a far-off Haven the player is not going to.
      const regionName = (state.world && state.world.region && state.world.region.name) || null;
      startTeleport('tele_haven', {
        label: regionName ? regionName + ' Safe Start' : 'Local Safe Start',
        tx: sp.x, ty: sp.y, dur: 1.6, color: '#78e6ff',
      });
      return { ok: true, msg: regionName ? 'Channeling ' + regionName + ' return...' : 'Channeling local return...' };
    }

    if (itemId === 'tele_gate') {
      const zones = (state.raid && state.raid.zones) || [];
      let best = null, bestD = Infinity;
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (!z || z.open === false) continue;
        const d = Math.hypot(z.x - p.x, z.y - p.y);
        if (d < bestD) { bestD = d; best = z; }
      }
      if (!best) return { ok: false, msg: 'No open gate' };
      const ang = Math.atan2(p.y - best.y, p.x - best.x);
      const tx = U.clamp(best.x + Math.cos(ang) * 140, 260, state.world.w - 260);
      const ty = U.clamp(best.y + Math.sin(ang) * 140, 260, state.world.h - 260);
      const gateLand = findGateLanding(state.world, best, tx, ty);
      startTeleport('tele_gate', {
        label: best.name,
        tx: gateLand.x, ty: gateLand.y, dur: 1.75, color: '#ffd966',
        gate: best,
      });
      return { ok: true, msg: 'Channeling Gate Teleport...' };
    }

    if (itemId === 'tele_shrine') {
      const list = unlockedShrines();
      if (!list.length) return { ok: false, msg: 'No attuned Waystone' };
      // Pick farthest unlocked shrine so it feels genuinely useful as fast travel
      let pick = list[0], bestD = -1;
      for (let i = 0; i < list.length; i++) {
        const d = Math.hypot(list[i].x - p.x, list[i].y - p.y);
        if (d > bestD) { bestD = d; pick = list[i]; }
      }
      const shrineLand = findSafeLanding(state.world, pick.x + 36, pick.y + 36, 18);
      startTeleport('tele_shrine', {
        label: pick.name,
        tx: shrineLand.x, ty: shrineLand.y, dur: 1.5, color: pick.color || '#a58cff',
      });
      return { ok: true, msg: 'Channeling Waystone Rune...' };
    }

    return { ok: false, msg: 'Unknown teleport' };
  }

  function startTeleport(kind, opts) {
    state.teleChannel = {
      kind: kind,
      label: opts.label || 'Destination',
      tx: opts.tx,
      ty: opts.ty,
      t: 0,
      dur: opts.dur || 1.6,
      color: opts.color || '#78e6ff',
      onDone: opts.onDone || null,
      gate: opts.gate || null,
    };
    const p = state.player;
    if (p) {
      RS.Render.spawnFloat('TELEPORTING...', p.x, p.y - 36, state.teleChannel.color, 15);
      RS.Render.spawnShockwave(p.x, p.y, 64);
      RS.Render.spawnSparks(p.x, p.y, 16, state.teleChannel.color);
    }
    if (RS.Audio && RS.Audio.mana) RS.Audio.mana();
  }

  // Fizzle: the only safe outcome when arrival can't be trusted. The player is
  // never moved, gains no XP / invulnerability, and the channel simply ends.
  // (Rune consumption happens at channel start in loot.js; refunding a fizzled
  // rune there is a deliberate follow-up, not this function's job.)
  function teleportFizzle(msg) {
    if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
    if (RS.Render && state.player) {
      RS.Render.spawnFloat('⛔ ' + msg, state.player.x, state.player.y - 42, '#ff5555', 14);
    }
    if (RS.UI && RS.UI.toast) RS.UI.toast('⛔ ' + msg + ' The teleport fizzles — you stay put.', 'danger');
  }

  function finishTeleport() {
    const ch = state.teleChannel;
    state.teleChannel = null;
    if (!ch || !state.player || !state.player.alive) return;
    const p = state.player;
    const lw = state.world;
    // Arrival rules are rechecked at cast-completion, not just at rune tap:
    // the player can walk past Wilderness Lvl 20 during the ~1.5-1.75 s
    // channel, and a gate that sealed mid-channel must not be bypassed.
    if (RS.Wilderness && RS.Wilderness.isTeleportBlocked && RS.Wilderness.isTeleportBlocked()) {
      teleportFizzle('A dark force blocks teleports at this Wilderness depth');
      return;
    }
    if (ch.kind === 'tele_gate' && ch.gate && ch.gate.open === false) {
      teleportFizzle('The extraction gate sealed while you channelled');
      return;
    }
    // Re-validate on arrival: props/containers may have changed mid-channel.
    let lx = ch.tx, ly = ch.ty;
    if (lw && lw.isBlocked && !lw.isDungeon && lw.isBlocked(lx, ly, 15)) {
      const fix = (ch.kind === 'tele_gate' && ch.gate)
        ? findGateLanding(lw, ch.gate, lx, ly)
        : findSafeLanding(lw, lx, ly, 18);
      lx = fix.x; ly = fix.y;
    }
    // The fallback search's last resort can still hand back a blocked point
    // (everything around the target sealed off): never move the player into
    // it — fizzle instead of stranding them inside rock.
    if (lw && lw.isBlocked && !lw.isDungeon && lw.isBlocked(lx, ly, 15)) {
      teleportFizzle('No safe landing here');
      return;
    }
    if (RS.Render) {
      RS.Render.spawnShockwave(p.x, p.y, 78);
      RS.Render.spawnSparks(p.x, p.y, 22, ch.color);
    }
    p.x = lx;
    p.y = ly;
    // Re-anchor the raid distance meter at the landing point, matching the
    // dungeon/region swaps in main.js: the teleport discontinuity must not be
    // charged as walked distance (and so not credited as Agility XP).
    const raid = state.raid;
    if (raid && raid.state === 'active' && raid._px !== null) {
      raid._px = p.x;
      raid._py = p.y;
    }
    p.invulnT = Math.max(p.invulnT || 0, 0.9);
    if (RS.Render) {
      RS.Render.spawnShockwave(p.x, p.y, 90);
      RS.Render.spawnSparks(p.x, p.y, 26, ch.color);
      RS.Render.spawnFloat(ch.label.toUpperCase(), p.x, p.y - 40, ch.color, 17);
    }
    if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
    if (RS.Skills) RS.Skills.addXp('runecrafting', 18);
    if (ch.onDone) ch.onDone();
  }

  // ------------------------------------------------------- mid-raid world events
  const curseWorlds = new WeakMap();

  // 35aurora — Northlight Prism Heist: an optional, visibly-labelled side
  // point for the genuine Aurora meteor cache. Deterministic geometry only
  // (no new RNG draw, no actor spawn): a prism may exist solely on a legal
  // 48k×32k Aurora meteor event, 350–500px from the crater, with a verified
  // clear full-player-radius cache→prism path and at least one originally
  // drawn ordinary patrol actor whose full body-radius route is clear too.
  // A completed uninterrupted 2s proximity channel redirects those eligible
  // drawn actors toward the prism for one bounded 16s window (native
  // movement only). Expiry/chest-end/death/stop/indoor/region departure
  // restore the exact original target objects where this diversion still
  // owns the override, and the opportunity never repeats via re-entry.
  const PRISM_WINDOW = 16;
  const PRISM_CHANNEL = 2;
  let prismDiv = null;

  function prismSpotLegal(w, x, y, rad) {
    return !!(w && typeof w.isBlocked === 'function' && !w.isBlocked(x, y, rad) &&
      (!w.campfireAt || !w.campfireAt(x, y, rad)));
  }
  function prismPathClear(w, x0, y0, x1, y1, rad) {
    if (!w || ![x0, y0, x1, y1, rad].every(Number.isFinite)) return false;
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 16);
    for (let j = 0; j <= n; j++) {
      const t = n ? j / n : 0;
      if (!prismSpotLegal(w, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, rad)) return false;
    }
    return true;
  }
  function prismOwnsTarget(actor, target, roster) {
    return actor.alive && !actor.dead && !actor.removed && !actor._supplyDrop &&
      actor._eventTarget === target && roster && roster.includes(actor);
  }
  function prismEligibleDraw(entry) {
    const a = entry.actor;
    return prismOwnsTarget(a, entry.orig, state.combat.enemies) &&
      a.state === 'patrol' && !(a.def && a.def.boss) && a.rank !== 'boss' &&
      !a.isBoss && !a.isWorldBoss && !a.isRareSpawn && !a.isSuperunique && !a.isRivalRaider;
  }
  function placeAuroraPrism(ev, draws) {
    if (prismDiv) endPrismDiversion();
    const world = state.world, player = state.player;
    if (!ev || ev.type !== 'meteor' || !player || !world || world.isDungeon) return;
    if (!world.region || world.region.id !== 'aurora') return;
    if (!(world.w === 48000 && world.h === 32000)) return;
    if (!ev.chest) return;
    const cand = draws.filter(prismEligibleDraw);
    if (!cand.length) return;
    const pr = player.r || 16;
    // Deterministic bearing perpendicular to the mean draw direction — never
    // consumes the seeded event RNG stream and never spawns anything.
    let ax = 0, ay = 0;
    for (let i = 0; i < cand.length; i++) { ax += cand[i].actor.x; ay += cand[i].actor.y; }
    ax /= cand.length; ay /= cand.length;
    const base = Math.atan2(ay - ev.y, ax - ev.x) - Math.PI / 2;
    const offs = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, Math.PI / 2, -Math.PI / 2, Math.PI, 2.2, -2.2];
    const radii = [450, 410, 380, 360, 350];
    for (let oi = 0; oi < offs.length; oi++) {
      for (let ri = 0; ri < radii.length; ri++) {
        const x = ev.x + Math.cos(base + offs[oi]) * radii[ri];
        const y = ev.y + Math.sin(base + offs[oi]) * radii[ri];
        if (x < 240 || y < 240 || x > world.w - 240 || y > world.h - 240) continue;
        if (!prismSpotLegal(world, x, y, pr)) continue;
        if (!prismPathClear(world, ev.x, ev.y, x, y, pr)) continue;
        let routeOk = false;
        for (let ci = 0; ci < cand.length; ci++) {
          const a = cand[ci].actor;
          if (prismPathClear(world, a.x, a.y, x, y, a.r || pr)) { routeOk = true; break; }
        }
        if (!routeOk) continue;
        ev.prism = { x: x, y: y };
        prismDiv = {
          ev: ev, world: world, combat: state.combat, point: ev.prism, phase: 'offered',
          channelT: 0, windowT: 0,
          entries: cand,
        };
        return;
      }
    }
  }
  function updateAuroraPrism(dt, ev) {
    const pd = prismDiv;
    if (!pd) return;
    if (pd.ev !== ev || ev.prism !== pd.point || ev.type !== 'meteor') { endPrismDiversion(); return; }
    const world = state.world, player = state.player;
    const indoor = !!(world && world.isDungeon);
    const stale = !state.active || !player || !player.alive || indoor ||
      world !== pd.world || state.combat !== pd.combat || !ev.chest ||
      ev.chest.state === 'empty' || ev.timer + dt >= ev.duration ||
      (state.raid && state.raid.state && state.raid.state !== 'active');
    if (stale) { endPrismDiversion(); return; }
    if (pd.phase === 'offered' || pd.phase === 'channeling') {
      if (!pd.entries.some(e => e.orig.until > state.elapsed + dt && prismEligibleDraw(e))) {
        endPrismDiversion();
        return;
      }
      const near = Math.hypot(player.x - ev.prism.x, player.y - ev.prism.y) <= 90;
      if (!near) { pd.channelT = 0; pd.phase = 'offered'; return; }
      pd.channelT += dt;
      pd.phase = 'channeling';
      if (pd.channelT >= PRISM_CHANNEL) completePrismDiversion(ev, dt);
      return;
    }
    if (pd.phase === 'diverting') {
      pd.windowT -= dt;
      if (pd.windowT <= 0) endPrismDiversion();
    }
  }
  function completePrismDiversion(ev, dt) {
    const pd = prismDiv;
    const pr = state.player.r || 16;
    const { x, y } = pd.point;
    // The patrol can move or lose its meteor target during attunement.
    // Check both legs again, individually for every actor we redirect.
    if (!prismPathClear(pd.world, ev.x, ev.y, x, y, pr)) { endPrismDiversion(); return; }
    const live = pd.entries.filter(function (entry) {
      const a = entry.actor;
      return prismEligibleDraw(entry) && entry.orig.until > state.elapsed + dt &&
        prismPathClear(pd.world, a.x, a.y, x, y, a.r || pr);
    });
    pd.channelT = 0;
    if (!live.length) { endPrismDiversion(); return; }
    for (let i = 0; i < live.length; i++) {
      const en = live[i];
      en.div = { x: ev.prism.x, y: ev.prism.y, until: state.elapsed + PRISM_WINDOW };
      en.actor._eventTarget = en.div;
    }
    pd.entries = live;
    pd.phase = 'diverting';
    pd.windowT = PRISM_WINDOW;
    showBanner('NORTHLIGHT PRISM ATUNED',
      'The attuned prism pulls the drawn patrol away from the crater — a bolder route to the cache!',
      '#8dffb0', 4.0);
  }
  function endPrismDiversion() {
    const pd = prismDiv;
    if (!pd) return;
    if (pd.phase === 'diverting' && state.combat === pd.combat) {
      // Dungeon entry parks the live overworld roster on Combat._outer.
      const outer = pd.combat._outer;
      const roster = state.world === pd.world ? pd.combat.enemies :
        (outer && outer.world === pd.world ? outer.enemies : null);
      for (let i = 0; i < pd.entries.length; i++) {
        const en = pd.entries[i], a = en.actor;
        // Restore the exact prior target only while this diversion still owns
        // the override — never clobber a distinct subsequent target.
        if (en.div && prismOwnsTarget(a, en.div, roster)) a._eventTarget = en.orig;
      }
    }
    if (pd.ev.prism === pd.point) pd.ev.prism = null;
    prismDiv = null;
  }

  // Roadmap #13 — Rainveil route window. The curse itself never changes its
  // budget, but when REAL seeded rain falls over the Verdant the spreading
  // curse gains a genuine route choice pinned to the region's own roads: a
  // RISK waypoint inside the full hazard (empowered foes, the existing curse
  // loot bonus) and a SAFE ROAD POINT waypoint on a road completely outside
  // the spreading radius. The point is outside the curse, but no authored
  // connecting detour road is promised or claimed. Waypoints are sampled from world.paths and validated
  // against real terrain blocking — deterministic, storage-free, and never
  // produced by duplicated weather or timer resets.
  function forEachPathSample(world, cb) {
    if (!world || !Array.isArray(world.paths)) return;
    const STEP = 45;
    for (const pts of world.paths) {
      if (!Array.isArray(pts) || pts.length < 2) continue;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (!p || p.length < 2) continue;
        cb(p[0], p[1]);
        if (i + 1 < pts.length) {
          const q = pts[i + 1];
          const dx = q[0] - p[0], dy = q[1] - p[1];
          const n = Math.max(1, Math.floor(Math.hypot(dx, dy) / STEP));
          for (let k = 1; k < n; k++) cb(p[0] + dx * k / n, p[1] + dy * k / n);
        }
      }
    }
  }

  function buildRainveilRoute(world, combat, event) {
    if (!world.continentProfile || typeof world.isBlocked !== 'function' ||
        !combat || combat.world !== world || !Array.isArray(combat.enemies)) return null;
    // Use live overworld patrols, never empty camp descriptors or event spawns.
    const guards = combat.enemies.filter(function (enemy) {
      return enemy && enemy.alive && !enemy.removed && enemy.camp && !enemy.isRivalRaider;
    });
    if (!guards.length) return null;

    const roads = [];
    forEachPathSample(world, function (x, y) {
      if (!world.isBlocked(x, y, 22)) roads.push({ x, y });
    });
    // Try nearby patrols first. Prefer the road closest to each guard so the
    // expanding curse reaches it early, but require a real outside point before committing.
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    guards.sort((a, b) => distance(a, event) - distance(b, event));
    for (const guard of guards) {
      const candidates = roads.filter(p => distance(p, guard) <= event.maxRadius);
      candidates.sort((a, b) => distance(a, guard) - distance(b, guard));
      for (const risk of candidates) {
        let safe = null, safeD = Infinity;
        for (const point of roads) {
          const d = distance(point, risk);
          if (d > event.maxRadius + 80 && d < safeD) { safeD = d; safe = point; }
        }
        if (safe) return rainveilWaypoints(world, risk, safe);
      }
    }
    return null;
  }

  function rainveilWaypoints(world, risk, safe) {
    // Anchor the safe point to a real authored place so the map can name it.
    const places = Array.isArray(world.continentProfile.places) ? world.continentProfile.places : [];
    let place = null, placeD = Infinity;
    for (const pl of places) {
      if (!pl || pl.x == null || pl.y == null) continue;
      const d = Math.hypot(pl.x - safe.x, pl.y - safe.y);
      if (d < placeD) { placeD = d; place = pl; }
    }
    if (!place && places.length) place = places[0];
    return { placeId: place ? place.id : null, risk: risk, safe: safe };
  }

  // P175 — Siren's Road conditional coastal curse fork. When the *existing*
  // native world-life scheduler has already drawn the ordinary spreading
  // curse (same single findOpenSpot draw, no extra RNG), and the real living
  // player is within 450u of the real resolved Storm Siren's Road fork
  // junction in an active outdoor Storm world, deterministically relocate
  // this very event onto a real existing exposed route vertex. Every
  // condition is checked fail-closed: missing/malformed route geometry, a
  // wrong context, an absent player or any disqualified candidate keeps the
  // exact original ordinary event/draw/warning untouched. Never relocates an
  // already-running curse and never spawns anything new.
  function stormCoastalForkSpot(world, player) {
    if (!world || world.isDungeon || !world.region || world.region.id !== 'storm') return null;
    if (!player || !Number.isFinite(player.x) || !Number.isFinite(player.y) || player.alive === false) return null;
    if (typeof player.hp === 'number' && player.hp <= 0) return null;
    const R = typeof RS !== 'undefined' ? RS : null;
    const runtime = R && R.ContinentRuntime;
    if (!runtime || typeof runtime.localDistanceToPath !== 'function' || typeof runtime.getProfile !== 'function' ||
        !R.DangerZones || typeof R.DangerZones.resolve !== 'function') return null;
    const profile = world.continentProfile;
    if (!profile || profile !== runtime.getProfile('storm') || profile !== world.region.continentProfile) return null;
    const unique = (items, id) => {
      const matches = Array.isArray(items) && items.filter(item => item && item.id === id);
      return matches && matches.length === 1 ? matches[0] : null;
    };
    const authored = unique(profile.transitRoutes, 'storm-siren-salt-lantern-fork');
    const fork = authored && unique(world.transitRoutes, authored.id);
    if (!fork || authored.fromLandmarkId !== 'storm-landmark' || authored.destinationPlaceId !== 'storm-extract' ||
        fork.fromLandmarkId !== authored.fromLandmarkId || fork.destinationPlaceId !== authored.destinationPlaceId) return null;

    // Validate whole polylines (including sparse slots) before measuring clearance.
    const point = q => Array.isArray(q) && q.length === 2 && Number.isFinite(q[0]) && Number.isFinite(q[1]);
    const same = (a, b) => point(a) && point(b) && a[0] === b[0] && a[1] === b[1];
    const path = pts => Array.isArray(pts) && pts.length >= 2 && Array.from(pts).every(point);
    if (!same(fork.junction, authored.junction)) return null;
    const [jx, jy] = authored.junction;
    if (Math.hypot(player.x - jx, player.y - jy) > 450) return null;
    const exposed = fork.exposed?.points, sheltered = fork.sheltered?.points;
    const nominal = authored.nominalPoints, inland = authored.shelteredPoints;
    const legs = [exposed, sheltered, nominal, inland];
    if (!legs.every(leg => path(leg) && same(leg[0], authored.junction)) ||
        sheltered.length !== inland.length || !sheltered.every((q, i) => same(q, inland[i]))) return null;

    const zones = world.zones;
    const end = nominal[nominal.length - 1];
    const at = (item, q) => item && item.x === q[0] && item.y === q[1];
    if (!same(exposed[exposed.length - 1], end) || !same(sheltered[sheltered.length - 1], end) ||
        ![profile.places, profile.zones, zones].every(items => at(unique(items, fork.destinationPlaceId), end))) return null;
    const origin = unique(profile.places, fork.fromLandmarkId);
    if (!origin || !point([origin.x, origin.y])) return null;
    const start = [origin.x, origin.y];
    // The builder mounts the resolved coastal array itself. Inland segments
    // and the approach may span several authored roads in either direction.
    if (!Array.isArray(world.paths) || !world.paths.includes(exposed)) return null;
    const approach = [start, ...inland];
    const hasSegment = (roads, a, b) => roads.some(road =>
      road !== exposed && Array.isArray(road) && road.some((q, j) =>
        same(q, a) && (same(road[j - 1], b) || same(road[j + 1], b))));
    for (const source of [profile, world]) {
      if (!at(unique(source.landmarks, fork.fromLandmarkId), start) || !Array.isArray(source.paths)) return null;
      for (let i = 1; i < approach.length; i++) {
        if (!hasSegment(source.paths, approach[i - 1], approach[i])) return null;
      }
    }
    // Reject in-place edits to the shared coastal geometry using the
    // resolver's recorded length and nominal corridor.
    let length = 0;
    for (let i = 1; i < exposed.length; i++) {
      const a = exposed[i - 1], b = exposed[i];
      const segment = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const offset = runtime.localDistanceToPath([nominal], b[0], b[1]);
      if (!Number.isFinite(segment) || !segment || !Number.isFinite(offset) || offset > 330.1) return null;
      length += segment;
    }
    if (!Number.isFinite(length) || length !== fork.exposed.length) return null;

    const portals = Array.isArray(world.containers) ? world.containers.filter(function (c) { return c && c.portal; }) : [];
    let best = null, bestDelta = Infinity;
    for (let i = 0; i < exposed.length; i++) {
      const q = exposed[i];
      const d = Math.hypot(q[0] - player.x, q[1] - player.y);
      if (d < 1500 || d > 3400) continue;
      const clearance = runtime.localDistanceToPath([sheltered], q[0], q[1]);
      if (!Number.isFinite(clearance) || clearance < 1150) continue;
      if (typeof world.isBlocked === 'function' && world.isBlocked(q[0], q[1], 44)) continue;
      if (typeof world.campfireAt === 'function' && world.campfireAt(q[0], q[1], 160)) continue;
      const tier = R.DangerZones.resolve(q[0], q[1], world.dangerZones);
      if (!tier || tier.name !== 'mid') continue;
      let ok = true;
      for (const z of zones) {
        if (!z || !Number.isFinite(z.x) || !Number.isFinite(z.y) || !Number.isFinite(z.radius) ||
            Math.hypot(q[0] - z.x, q[1] - z.y) <= z.radius + 1060) { ok = false; break; }
      }
      if (ok) for (const c of portals) {
        if (Math.hypot(q[0] - c.x, q[1] - c.y) <= 1060) { ok = false; break; }
      }
      if (!ok) continue;
      if (world.spawn && Math.hypot(q[0] - world.spawn.x, q[1] - world.spawn.y) <= 1100) continue;
      const delta = Math.abs(d - 2200);
      if (delta < bestDelta) { bestDelta = delta; best = q; }
    }
    return best;
  }

  function triggerWorldEvent() {
    if (!state.world || state.world.isDungeon || !state.player) return;
    const types = ['meteor', 'world_boss', 'cursed_zone'].filter(function (t) { return t !== state.lastEventType; });
    // Rare 4th choice, Verdant only: the Veilbound lantern procession (~1/4).
    const isVerdant = !!(state.world && state.world.region && state.world.region.id === 'verdant');
    if (isVerdant) types.push('veil_lanterns');
    // Tide Lanterns: the same shared event type with a distinct Tide variant,
    // but it may only kindle over the Tidemarch coast at dusk — the wrong
    // region or the wrong phase never puts it in the draw.
    const isTideDusk = !!(state.world && state.world.region && state.world.region.id === 'tide' && state.phase === 'dusk');
    if (isTideDusk) types.push('veil_lanterns');
    // Frostlight: the same shared event type with a distinct Frost variant,
    // but it may only kindle over Frostveil Crown at dusk under clear or
    // falling snow — the wrong phase, region or weather never draws it.
    const isFrostDusk = !!(state.world && state.world.region && state.world.region.id === 'frost' &&
      state.phase === 'dusk' && (state.weather === 'snow' || state.weather === 'clear'));
    if (isFrostDusk) types.push('veil_lanterns');
    // Noon Mirror: the same shared event type with a distinct Sun variant,
    // but it may only kindle over the Sunscar Barrens in full daylight — the
    // wrong phase or region never puts it in the draw.
    const isSunDay = !!(state.world && state.world.region && state.world.region.id === 'sun' &&
      state.phase === 'day');
    if (isSunDay) types.push('veil_lanterns');
    const pick = types[Math.floor(state.rng() * types.length)] || 'meteor';
    state.lastEventType = pick;
    state.eventCount++;

    const p = state.player;
    const spot = findOpenSpot(state.world, p.x, p.y, 1500, 3400, state.rng);

    if (pick === 'meteor') {
      // Spawn a rich fallen starfall chest + draw nearby existing camp monsters toward it!
      let chest = null;
      if (state.lootSys && state.lootSys.spawnEventChest) {
        chest = state.lootSys.spawnEventChest(spot.x, spot.y, 'Fallen Starfall Cache', 3);
      }
      // Draw nearby camp enemies (never spawn monsters out of thin air around the player!)
      // Record only targets assigned by this strike. Supply crates share
      // _eventTarget and can refresh their own assignments independently.
      const draws = [];
      if (state.combat && state.combat.enemies) {
        const list = state.combat.enemies;
        for (let i = 0; i < list.length; i++) {
          const en = list[i];
          if (!en || !en.alive || en.isWorldBoss || en.isRareSpawn) continue;
          const d = Math.hypot(en.x - spot.x, en.y - spot.y);
          if (d <= 1850) {
            if (en._supplyDrop && state.world.region?.id === 'aurora') continue;
            const ang = Math.atan2(en.y - spot.y, en.x - spot.x);
            en._eventTarget = {
              x: spot.x + Math.cos(ang) * (75 + (i % 5) * 26),
              y: spot.y + Math.sin(ang) * (75 + (i % 5) * 26),
              until: state.elapsed + 85,
            };
            draws.push({ actor: en, orig: en._eventTarget, div: null });
          }
        }
      }
      state.activeEvent = {
        type: 'meteor',
        title: 'Starfall Crater',
        x: spot.x,
        y: spot.y,
        radius: 140,
        timer: 0,
        duration: 95,
        chest: chest,
        color: '#ffbe4d',
        drawn: draws.length,
      };
      // 35aurora: optional Aurora-only side prism for this real cache (never
      // a fake beacon: requires verified geometry plus a legal drawn actor).
      placeAuroraPrism(state.activeEvent, draws);
      if (RS.Render) {
        RS.Render.spawnExplosion(spot.x, spot.y, 130, true);
        RS.Render.burstEmbers(spot.x, spot.y, 28);
      }
      if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
      showBanner('STARFALL METEOR!', 'A radiant cache struck the realm — nearby camp monsters are converging!', '#ffbe4d', 6.0);
      return;
    }

    if (pick === 'world_boss') {
      const spec = WORLD_BOSSES[Math.floor(state.rng() * WORLD_BOSSES.length)];
      let boss = null;
      if (state.combat && state.combat.spawnSpecialEnemy) {
        boss = state.combat.spawnSpecialEnemy(spec.kind, spot.x, spot.y, {
          name: spec.name,
          rank: 'boss',
          lootTier: 4,
          hpMul: spec.hpMul,
          dmgMul: spec.dmgMul,
          speedMul: 0.96,
          isWorldBoss: true,
        });
      }
      const roamTarget = findOpenSpot(state.world, spot.x, spot.y, 1200, 2600, state.rng);
      state.activeEvent = {
        type: 'world_boss',
        title: spec.name,
        x: spot.x,
        y: spot.y,
        roamX: roamTarget.x,
        roamY: roamTarget.y,
        radius: 120,
        timer: 0,
        duration: 130,
        boss: boss,
        color: '#ff5d6c',
      };
      if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
      showBanner('WORLD BOSS ROAMING!', spec.name + ' stalks the wilds — marked on your map!', '#ff6b78', 6.2);
      return;
    }

    if (pick === 'veil_lanterns') {
      if (isFrostDusk) {
        // Frostlight Lanterns (Frostveil Crown, dusk snow/clear): the alpine
        // variant of the shared trail — three frostlight lanterns strung near
        // Aurora Monastery, the same ordered progression and one genuine chest.
        const lm = (state.world.landmarks || []).find(function (l) { return l && l.id === 'frost-landmark'; });
        const pts = tideLanternPoints(state.world, lm || p, state.rng);
        state.activeEvent = {
          type: 'veil_lanterns',
          variant: 'frost',
          title: 'Frostlight Lantern Trail',
          points: pts,
          stage: 0,
          x: pts[0].x,
          y: pts[0].y,
          radius: 90,
          timer: 0,
          bornAt: state.elapsed,
          duration: 120,
          chest: null,
          color: '#9ee8ff',
        };
        if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
        showBanner('FROSTLIGHT LANTERNS LIT!', 'Three frostlight lanterns kindle by Aurora Monastery — follow them before the dusk fades!', '#9ee8ff', 6.0);
        return;
      }
      if (isSunDay) {
        // Noon Mirror Lanterns (Sunscar Barrens, day): the sunlit variant of
        // the shared trail — three noon lanterns strung near the Crown of the
        // Sun, the same ordered progression and one genuine chest at the end.
        const lm = (state.world.landmarks || []).find(function (l) { return l && l.id === 'sun-landmark'; });
        const pts = tideLanternPoints(state.world, lm || p, state.rng);
        state.activeEvent = {
          type: 'veil_lanterns',
          variant: 'sun',
          title: 'Noon Mirror Lantern Trail',
          points: pts,
          stage: 0,
          x: pts[0].x,
          y: pts[0].y,
          radius: 90,
          timer: 0,
          bornAt: state.elapsed,
          duration: 120,
          chest: null,
          color: '#ffce83',
        };
        if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
        showBanner('NOON MIRROR LANTERNS LIT!', 'Three sunlit lanterns glint at the Crown of the Sun — follow them before the noon light shifts!', '#ffce83', 6.0);
        return;
      }
      if (isTideDusk) {
        // Tide Lanterns (Tidemarch, dusk): the coastal variant of the shared
        // trail — three tide lanterns strung near Smuggler's Lantern, the same
        // ordered progression and one genuine chest at the end.
        const lm = (state.world.landmarks || []).find(function (l) { return l && l.id === 'tide-landmark'; });
        const pts = tideLanternPoints(state.world, lm || p, state.rng);
        state.activeEvent = {
          type: 'veil_lanterns',
          variant: 'tide',
          title: 'Tide Lantern Trail',
          points: pts,
          stage: 0,
          x: pts[0].x,
          y: pts[0].y,
          radius: 90,
          timer: 0,
          bornAt: state.elapsed,
          duration: 120,
          chest: null,
          color: '#5fd6e8',
        };
        if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
        showBanner('TIDE LANTERNS LIT!', 'Three tide lanterns kindle along the Tidemarch shore — follow them before the dusk fades!', '#5fd6e8', 6.0);
        return;
      }
      // Verdant Veil Lantern Trail: follow three sequential lantern lights;
      // the last one reveals a genuine loot chest (carried out by extraction).
      const pts = lanternTrailPoints(state.world, p, state.rng);
      state.activeEvent = {
        type: 'veil_lanterns',
        title: 'Verdant Veil Lantern Trail',
        points: pts,
        stage: 0,
        x: pts[0].x,
        y: pts[0].y,
        radius: 90,
        timer: 0,
        bornAt: state.elapsed,
        duration: 120,
        chest: null,
        color: '#8ef0a8',
      };
      if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
      showBanner('VEIL LANTERN TRAIL!', 'Three spectral lanterns kindle across the Verdant — follow them before they fade!', '#8ef0a8', 6.0);
      return;
    }

    // Spreading Cursed Zone
    state.activeEvent = {
      type: 'cursed_zone',
      title: 'Spreading Curse',
      x: spot.x,
      y: spot.y,
      radius: 280,
      maxRadius: 960,
      timer: 0,
      duration: 85,
      color: '#c278ff',
    };
    // Roadmap #13: only REAL seeded rain over the Verdant opens the Rainveil
    // route window; every other weather keeps the unchanged ordinary curse.
    // The blight manifests along the region's own roads (deterministic, no rng
    // drawn) so both waypoints are real walkable route choices.
    if (state.weather === 'rain' && state.world && state.world.region && state.world.region.id === 'verdant') {
      const route = buildRainveilRoute(state.world, state.combat, state.activeEvent);
      if (route) {
        state.activeEvent.x = route.risk.x;
        state.activeEvent.y = route.risk.y;
        state.activeEvent.variant = 'rainveil';
        state.activeEvent.route = route;
      }
    }
    // P175: Siren's Road conditional coastal curse fork. Same already-drawn
    // ordinary curse and same single findOpenSpot draw above — only the
    // deterministic exposed-vertex relocation applies, fail-closed. The event
    // keeps its native type, radius/maxRadius, duration, damage process,
    // expiry, loot logic and object lifecycle; the map ring, full label and
    // 3D marker all render from these runtime coordinates and vanish on
    // expiry like every native event.
    const forkSpot = stormCoastalForkSpot(state.world, state.player);
    if (forkSpot) {
      state.activeEvent.x = forkSpot[0];
      state.activeEvent.y = forkSpot[1];
      state.activeEvent.variant = 'storm_coastal_fork';
      state.activeEvent.title = 'Siren’s Road Curse';
    }
    curseWorlds.set(state.activeEvent, state.world);
    if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
    showBanner('CURSED MIASMA SPREADING!', state.activeEvent.variant === 'rainveil'
      ? 'Rainveil window: the miasma core pays its usual tribute — or read the map: the marked safe point lies outside the curse, though an off-road approach may be needed!'
      : state.activeEvent.variant === 'storm_coastal_fork'
        ? 'The coastal shortcut is cursed — the longer inland road avoids this curse!'
        : 'Eldritch blight empowers foes (+50% loot) — marked on your map!', '#c278ff', 6.0);
  }

  // ------------------------------------------------------- lifecycle
  // ------------------------------------------------- obelisk pact (roadmap #20)
  // One optional, genuine choice per continent raid, anchored beside the
  // region's native landmark place: take the existing runic sanctuary
  // blessing (the legacy obelisk reward — buff + 95 runecrafting XP, no
  // cache) OR bind the region guardian and earn the SAME existing tier-3
  // obelisk cache exactly once, and only when that guardian actually falls.
  // One path per raid, no reward inflation; choices refuse while the player
  // is dead, away from the obelisk, or once the pact is resolved.
  const PACT_OBELISKS = {
    verdant: {
      name: 'Crown Pact Obelisk', color: '#9be8a4',
      guardianKind: 'elder_treant', guardianName: 'Crown Guardian',
      relicBlurb: 'The Crown Guardian stirs from the roots — fell it to claim the cache.',
      revealHint: 'A pact obelisk hums beneath the roots... choose your blessing.',
      rewardTitle: 'CROWN GUARDIAN FELLED',
    },
    // Stormfang "Siren's Teeth" regional pact: identical machinery, but the
    // bound guardian is drawn from the authored Storm nonboss roster.
    storm: {
      name: "Siren's Teeth Pact Obelisk", color: '#7fd4ff',
      guardianKind: 'raider', guardianName: 'Siren-Bound Storm Reaver',
      relicBlurb: 'A siren-bound reaver climbs from the surf — fell it to claim the cache.',
      revealHint: 'A pact obelisk hums above the breakers... choose your blessing.',
      rewardTitle: "SIREN'S GUARDIAN FELLED",
    },
    // Ashfall Dominion "Black Sun Pact": identical machinery at the real
    // Black Sun Monolith, guardian bound to the authored Ash nonboss roster.
    ash: {
      name: 'Black Sun Pact Obelisk', color: '#ff9a5a',
      guardianKind: 'golem', guardianName: 'Cinderbound Golem',
      relicBlurb: 'A Cinderbound Golem hauls itself from the ash — fell it to claim the cache.',
      revealHint: 'A pact obelisk smoulders in the cinder drift... choose your blessing.',
      rewardTitle: 'BLACK SUN GUARDIAN FELLED',
    },
  };
  // Keep one binding across round trips, even when the raid starts elsewhere.
  let pactWorld, pactRaid, pactRng;
  // 35storm — Siren Reaver "Crosswind Guard": ONE optional flank-or-wait
  // positioning choice on the exact Storm Relic pact guardian. A single fixed
  // 2.2s windup from the spawn origin/yaw cone: frontal hits deflect for zero
  // HP/shield/XP/credit, a legal flank or a wait is safe, and at resolve
  // exactly one capped in-cone gust may land — refused by real LOS, range or
  // campfire shelter. Never re-arms; the guardian returns to ordinary AI.
  const CROSSWIND = { range: 360, halfAngle: 35 * Math.PI / 180, warn: 2.2, bodyR: 25, budget: 220 };
  let sirenCrosswind = null; // {guardian,x,y,yaw,startedAt,resolveAt} while winding up
  // 34storm — terminal Siren's Tide Chart proof. Captured while the pact is
  // still live (before stopRaid wipes it) and retained per-raid so a refused
  // settlement can retry the exact same raid; cleared only by a new raid.
  let chartProof = null, chartRun = null;
  function buildObeliskPact(world) {
    if (!world || !world.continentProfile) return null;
    const regionId = world.continentProfile.id;
    const spec = PACT_OBELISKS[regionId];
    if (!spec) return null;
    const lm = world.continentProfile.places && world.continentProfile.places.find(p => p.role === 'landmark');
    const spot = findOpenSpot(world, (lm ? lm.x : world.w / 2) + 170, (lm ? lm.y : world.h / 2) + 110, 120, 260, pactRng);
    if (!Number.isFinite(spot.x) || !Number.isFinite(spot.y) || world.isBlocked?.(spot.x, spot.y, 22)) return null;
    pactWorld = world;
    if (regionId === 'storm') bindChartRun();
    return { regionId: regionId, name: spec.name, color: spec.color, x: spot.x, y: spot.y, chosen: null, guardian: null, rewarded: false, revealed: false,
      guardianKind: spec.guardianKind, guardianName: spec.guardianName, relicBlurb: spec.relicBlurb, revealHint: spec.revealHint, rewardTitle: spec.rewardTitle };
  }
  function getObeliskPact() {
    const pact = state.obeliskPact;
    const { world, raid, player, combat, lootSys } = state;
    if (!pact || !state.active || !raid || raid !== pactRaid || raid.state !== 'active' || raid.outcome ||
        !player || !player.alive || world !== pactWorld || world.isDungeon ||
        world.continentProfile?.id !== pact.regionId || world.region?.id !== pact.regionId ||
        (raid.region && raid.region.id !== pact.regionId) ||
        (combat && combat.world !== world) || (lootSys && lootSys.world !== world)) return null;
    return pact;
  }
  function nearbyPact() {
    const pact = getObeliskPact();
    return pact && !pact.chosen && !state.teleChannel &&
      Math.hypot(state.player.x - pact.x, state.player.y - pact.y) <= 150 ? pact : null;
  }

  // Observe the native channel on this Storm raid only. The public terminal
  // fields alone cannot prove which player advanced the channel.
  function bindChartRun() {
    const { raid, player, lootSys } = state;
    if (!raid || !lootSys || !RS.Raid || raid.update !== RS.Raid.prototype.update) return;
    const update = raid.update;
    const run = { player, lootSys, inv: lootSys.inv, zone: null };
    chartRun = run;
    // Track continuity on the original gates. Travel resets progress to zero.
    const gates = raid.zones.map(zone => ({ zone, progress: 0 }));
    raid.update = function (dt, actor, indoor) {
      const local = this === raid && chartRun === run && actor === player &&
        state.world === pactWorld && !indoor && raid.state === 'active' && !raid.outcome;
      if (local) {
        for (const gate of gates) {
          const current = gate.zone.progress;
          gate.valid = current === 0 || current === gate.progress;
        }
      }
      const result = update.apply(this, arguments);
      if (local) {
        for (const gate of gates) {
          gate.progress = gate.valid ? gate.zone.progress : null;
          if (gate.valid && raid.state === 'extracted' && raid.zone === gate.zone) run.zone = gate.zone;
        }
      }
      return result;
    };
  }

  function captureSirenChartProof(raid) {
    const pact = state.obeliskPact, run = chartRun;
    const { world, player, lootSys } = state;
    if (!run || !run.zone || !pact || !state.active || !raid || raid !== state.raid ||
        raid !== pactRaid || raid.state !== 'extracted' || raid.outcome !== 'extracted' ||
        world !== pactWorld || world.isDungeon || world.region?.id !== 'storm' ||
        world.continentProfile?.id !== 'storm' || raid.region?.id !== 'storm' ||
        player !== run.player || !player.alive || lootSys !== run.lootSys ||
        lootSys.player !== player || lootSys.raid !== raid || lootSys.world !== world ||
        lootSys.inv !== run.inv || lootSys.inv.player !== player || lootSys.inv.world !== world) return null;
    const z = run.zone;
    if (raid.zone !== z || raid.activeZone !== z || !raid.zones.includes(z) ||
        (z.id !== 'storm-extract' && z.id !== 'storm-town-exit') ||
        z.open !== true || z.inside !== true || !(raid.elapsed >= z.openAt) ||
        !(z.progress >= RS.CFG.extractTime - 1e-9) ||
        !(Math.hypot(player.x - z.x, player.y - z.y) <= z.radius - 8)) return null;
    if (run.choice !== pact.chosen || !(run.choice === 'sanctuary' ||
        (run.choice === 'relic' && pact.defeated === true && run.consume?.()))) return null;
    chartProof = { chart: 'storm_siren_tide_chart', via: run.choice, raid, regionId: 'storm' };
    return chartProof;
  }

  function getSirenChartProof(raid) {
    return chartProof && raid && chartProof.raid === raid ? chartProof : null;
  }

  // Combat sets dropLoot immediately before dispatching onEnemyDeath.
  // Clear only this guardian's slot before LootSystem processes it. Forward
  // the normal kill/quest hooks and restore the callback even on failure.
  function bindGuardian(pact, guardian) {
    const die = guardian.die;
    guardian.die = function (combat, angle) {
      if (!this.alive) return;
      // Keep the treant's combat phases, but don't award a boss kill or unique.
      this.def = { ...this.def, boss: false };
      const onDeath = combat.onEnemyDeath;
      combat.onEnemyDeath = function (enemy) {
        if (enemy === guardian) {
          enemy.dropLoot = null;
          // 31unassisted-rival-credit: an unassisted NPC-only kill (zero
          // player/follower damage) never keeps the pact — same suppression
          // as personal kill credit on this exact flag.
          pact.defeated = getObeliskPact() === pact && combat === state.combat &&
            combat.enemies.includes(guardian) && !enemy._unassistedNpcKill;
          if (chartRun && pact.defeated) chartRun.guardian = guardian;
        }
        if (onDeath) return onDeath.call(this, enemy);
      };
      try {
        return die.call(this, combat, angle);
      } finally {
        combat.onEnemyDeath = onDeath;
      }
    };
  }

  // ------------------------------------------------- 35storm Crosswind Guard
  function crosswindWrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  // The authored flank-or-wait feasibility contract: a point within the 220u
  // budget from the player that sits OUTSIDE the visible cone (range 360,
  // half-angle 35°, body 25) and is reachable on body-25-clear ground.
  function crosswindExitLegal(world, e, from, yaw, sign) {
    for (let d = 40; d <= CROSSWIND.budget; d += 20) {
      for (let ang = 55; ang <= 145; ang += 15) {
        const v = yaw + sign * ang * Math.PI / 180;
        const bx = from[0] + d * Math.cos(v), by = from[1] + d * Math.sin(v);
        const dx = bx - e.x, dy = by - e.y, n = Math.hypot(dx, dy);
        const angleDelta = Math.abs(crosswindWrap(Math.atan2(dy, dx) - yaw));
        if (n < CROSSWIND.range + CROSSWIND.bodyR &&
            angleDelta < CROSSWIND.halfAngle + Math.asin(Math.min(1, CROSSWIND.bodyR / Math.max(1, n)))) continue;
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - from[0], by - from[1]) / 5));
        let ok = true;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          if (world.isBlocked(from[0] + (bx - from[0]) * t, from[1] + (by - from[1]) * t, CROSSWIND.bodyR)) { ok = false; break; }
        }
        if (ok) return true;
      }
    }
    return false;
  }

  // Arm the one-shot opening only for the exact storm relic guardian and only
  // when the fixed warning is genuinely survivable: native initial LOS from
  // the spawn origin, player in range, and a legal escape on BOTH flanks.
  function armSirenCrosswind(pact, guardian) {
    sirenCrosswind = null;
    if (!pact || pact.regionId !== 'storm' || !guardian || !guardian.alive) return;
    const world = state.world, player = state.player;
    if (!world || !player || !player.alive) return;
    const from = [player.x, player.y];
    const dx = from[0] - guardian.x, dy = from[1] - guardian.y;
    const dist = Math.hypot(dx, dy);
    if (!(dist > 0) || dist > CROSSWIND.range) return;
    if (!RS.CombatUtil || typeof RS.CombatUtil.losClear !== 'function' ||
        !RS.CombatUtil.losClear(world, guardian.x, guardian.y, player.x, player.y)) return;
    const yaw = Math.atan2(dy, dx);
    if (!crosswindExitLegal(world, guardian, from, yaw, -1) ||
        !crosswindExitLegal(world, guardian, from, yaw, 1)) return;
    sirenCrosswind = { guardian: guardian, x: guardian.x, y: guardian.y, yaw: yaw,
      startedAt: state.elapsed, resolveAt: state.elapsed + CROSSWIND.warn };
  }

  // Resolve/cancel tick, called from update() on the live frame clock.
  function updateSirenCrosswind() {
    const cw = sirenCrosswind;
    if (!cw) return;
    const g = cw.guardian;
    const pact = getObeliskPact();
    // Death, MIA, region transfer, player death or a replaced pact cancels
    // the warning for good — no stale gust, no revival on a return trip.
    if (!pact || pact.guardian !== g || !g || !g.alive) { sirenCrosswind = null; return; }
    if (state.elapsed < cw.resolveAt) return; // still winding up
    sirenCrosswind = null; // consumed once, whether or not the gust lands
    const p = state.player, world = state.world;
    if (!p || !p.alive || !world) return;
    const dx = p.x - cw.x, dy = p.y - cw.y;
    const dist = Math.hypot(dx, dy);
    if (dist > CROSSWIND.range) return; // waited out of range
    if (Math.abs(crosswindWrap(Math.atan2(dy, dx) - cw.yaw)) > CROSSWIND.halfAngle) return; // flanked
    if (!RS.CombatUtil || typeof RS.CombatUtil.losClear !== 'function' ||
        !RS.CombatUtil.losClear(world, cw.x, cw.y, p.x, p.y)) return; // solid cover
    if (world.campfireAt && world.campfireAt(p.x, p.y)) return; // resting shelter
    const atk = g.def && g.def.attack;
    if (!atk) return;
    // Ordinary enemy-strike cap: round(base * dmgMul * world damage mul).
    const dmg = Math.max(1, Math.round(atk.damage * (g.dmgMul || 1) * getEnemyDamageMul(g)));
    const ang = Math.atan2(dy, dx);
    const applied = p.takeDamage(dmg, ang);
    if (applied && RS.Render && p.lastDamage > 0) {
      RS.Render.spawnSparks(p.x, p.y - 8, 10, '#9fe8ff');
      RS.Render.spawnDebris(p.x, p.y, 2, ang, 2);
      RS.Render.hitStop(0.05);
      if (g.flash !== undefined) g.flash = 1;
      if (RS.Camera && RS.Camera.addShake) RS.Camera.addShake(0.18);
    }
  }

  // Read-only live snapshot for the EXACT bound guardian only; null outside
  // the active windup. Spread copies/aliases and undefined are safely null.
  function getSirenCrosswindGuard(enemy) {
    const cw = sirenCrosswind;
    if (!enemy || !cw || cw.guardian !== enemy || !enemy.alive) return null;
    return { phase: 'windup', x: cw.x, y: cw.y, yaw: cw.yaw,
      range: CROSSWIND.range, halfAngle: CROSSWIND.halfAngle,
      startedAt: cw.startedAt, resolveAt: cw.resolveAt };
  }

  function chooseObeliskPact(choice) {
    const pact = nearbyPact();
    if (!pact) return false;
    const player = state.player;
    if (choice === 'sanctuary') {
      pact.chosen = 'sanctuary';
      if (chartRun && player === chartRun.player) chartRun.choice = pact.chosen;
      if (player.grantBuff) {
        player.grantBuff({ kind: 'arcane_blessing', name: 'Runic Blessing', dur: 45, dmgMul: 1.25, speedMul: 1.18 });
      }
      if (RS.Skills) RS.Skills.addXp('runecrafting', 95);
      if (RS.Render) {
        RS.Render.spawnShockwave(pact.x, pact.y, 120);
        RS.Render.spawnSparks(pact.x, pact.y, 28, pact.color);
        RS.Render.spawnFloat('RUNIC BLESSING!', pact.x, pact.y - 36, pact.color, 18);
      }
      if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
      showBanner('PACT: SANCTUARY', 'Runic Blessing granted (+25% dmg, +18% speed). The obelisk sleeps.', pact.color, 4.6);
      return true;
    }
    if (choice === 'relic') {
      const combat = state.combat;
      if (!combat || !combat.spawnSpecialEnemy || !state.lootSys?.spawnEventChest) return false;
      const spot = findOpenSpot(state.world, pact.x + 150, pact.y + 60, 60, 200, pactRng);
      if (state.world.isBlocked?.(spot.x, spot.y, 44)) return false;
      const g = combat.spawnSpecialEnemy(pact.guardianKind, spot.x, spot.y, {
        name: pact.guardianName, rank: 'champion', lootTier: 3, hpMul: 1.15, dmgMul: 0.8,
        rareKind: 'pact_guardian',
      });
      if (!g) return false;
      bindGuardian(pact, g);
      pact.chosen = 'relic';
      if (chartRun && player === chartRun.player) chartRun.choice = pact.chosen;
      pact.guardian = g;
      // 35storm — arm the one-shot Crosswind Guard opening for this exact
      // guardian; silently skipped when the fixed warning is not survivable.
      armSirenCrosswind(pact, g);
      if (RS.Render) RS.Render.spawnShockwave(pact.x, pact.y, 90);
      if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
      showBanner('PACT: RELIC', pact.relicBlurb, pact.color, 4.6);
      return true;
    }
    return false;
  }

  // ------------------------------------------------- pact cache clear placement
  // The earned pact-guardian cache must land on real, clear, reachable
  // ground. The historical (+38,+24) offset is kept verbatim whenever it is
  // genuinely legal: chest body fully clear of native solids AND a near,
  // collision-clear, visible interaction approach from the actual player.
  // Otherwise a bounded deterministic ring around the death spot (same side
  // as the player first) supplies the spot. No RNG, no global scan, no actor
  // relocation; if nothing is legal the caller defers the reward instead of
  // embedding a blocked chest or burning the entitlement.
  function pactCachePathClear(world, ax, ay, bx, by, r) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 8));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (world.isBlocked(ax + (bx - ax) * t, ay + (by - ay) * t, r)) return false;
    }
    return true;
  }
  function pactCacheApproachClear(world, x, y, player) {
    const pr = (player && player.r) || 12;
    for (let rad = 45; rad <= 90; rad += 9) {
      for (let k = 0; k < 24; k++) {
        const a = k * Math.PI / 12;
        const qx = x + Math.cos(a) * rad, qy = y + Math.sin(a) * rad;
        if (world.isBlocked(qx, qy, pr)) continue;
        if (!pactCachePathClear(world, player.x, player.y, qx, qy, pr)) continue;
        if (world.segBlocked(qx, qy, x, y)) continue;
        if (world.segBlocked(player.x, player.y, x, y)) continue;
        return true;
      }
    }
    return false;
  }
  function findPactCacheSpot(world, gx, gy, player) {
    const def = { x: gx + 38, y: gy + 24 };
    if (!world.isBlocked(def.x, def.y, 22) && !world.isBlocked(def.x, def.y, 1) &&
        player && pactCacheApproachClear(world, def.x, def.y, player)) return def;
    if (!player) return null;
    const pdx = player.x - gx, pdy = player.y - gy;
    const cands = [];
    for (let k = 0; k < 32; k++) {
      const a = k * TAU / 32;
      for (let d = 40; d <= 160; d += 20) {
        const x = gx + Math.cos(a) * d, y = gy + Math.sin(a) * d;
        if (world.isBlocked(x, y, 22)) continue;
        cands.push({ x: x, y: y, sameSide: (x - gx) * pdx + (y - gy) * pdy > 0,
          off: Math.hypot(x - def.x, y - def.y), d: d });
      }
    }
    cands.sort((p, q) => (Number(q.sameSide) - Number(p.sameSide)) || p.off - q.off || p.d - q.d);
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      if (pactCacheApproachClear(world, c.x, c.y, player)) return { x: c.x, y: c.y };
    }
    return null;
  }

  function startRaid(opts) {
    endPrismDiversion();
    ensureWeatherParticles();
    state.active = true;
    state.world = opts.world || null;
    state.player = opts.player || null;
    state.combat = opts.combat || null;
    state.lootSys = opts.lootSys || null;
    state.raid = opts.raid || null;
    const seed = (opts.seed || Date.now()) >>> 0;
    state.rng = U.mulberry32 ? U.mulberry32(seed ^ 0x517cc1b7) : Math.random;

    state.dayTime = START_DAY_TIME;
    state.nightFactor = 0;
    state.phase = 'day';
    state.prevPhase = 'day';
    state.elapsed = 0;

    const regionId = (state.world && state.world.region && state.world.region.id) || 'isle';
    state.biomeWeathers = rollAllBiomeWeathers(regionId, state.rng);
    state.biomeId = biomeAtPlayer(state.world, state.player);
    state.weather = state.biomeWeathers[state.biomeId] || 'clear';
    state.prevWeather = state.weather;
    state.weatherBlend = 1;
    state.nextWeatherShiftAt = 58 + state.rng() * 24;

    state.activeEvent = null;
    state.nextEventAt = 52 + state.rng() * 22;
    state.eventCount = 0;
    state.lastEventType = null;
    state.banner = null;
    bannerWait.length = 0;
    hideBanner();

    state.nearShrine = null;
    state.shrineCd = 0;
    state.teleChannel = null;
    state.inCursedZone = false;
    state.curseTick = 0;

    if(!state.world || !state.world.continentProfile){buildShrines(state.world);
      buildRareSpawns(state.world, state.combat, state.lootSys);}
    else {state.shrines=[]; state.rareSpawns=[];}
    // Roadmap #20: fresh per-raid pact (null outside pact continents).
    pactWorld = null;
    pactRaid = state.raid;
    pactRng = U.mulberry32(seed ^ 0x70616374);
    chartRun = null;
    state.obeliskPact = buildObeliskPact(state.world);
    // 34storm — a new raid never inherits a previous raid's chart proof.
    chartProof = null;
    // 35storm — a new raid never inherits a previous Crosswind Guard windup.
    sirenCrosswind = null;
    bindShrineClicks();
    // Roadmap #14: seed the pacing director from the genuine live context so
    // the first frames already label real actor states (pure label, no timers).
    if (RS.AdventureDirector && typeof RS.AdventureDirector.sync === 'function') {
      RS.AdventureDirector.sync(0, { world: state.world, player: state.player, combat: state.combat, raid: state.raid });
    }
    computeEnvironment();
    updateHudBadge();
    updateShrinePrompt();
  }

  function stopRaid() {
    RS.AdventureDirector?.sync?.(0, null);
    endPrismDiversion();
    state.active = false;
    state.activeEvent = null;
    state.teleChannel = null;
    state.nearShrine = null;
    state.obeliskPact = null;
    sirenCrosswind = null;
    chartRun = null;
    pactWorld = pactRaid = pactRng = null;
    state.inCursedZone = false;
    bannerWait.length = 0;
    hideBanner();
    updateHudBadge();
    updateShrinePrompt();
  }

  // The veil lantern trail has a hard deadline that runs on the shared
  // raid/world simulation clock (state.elapsed, advanced exactly once per
  // real update in every realm and underground) instead of a timer that
  // pauses while the player is off-region or indoors. Events built before
  // this anchor existed are re-anchored from their accumulated timer once,
  // preserving their remaining time exactly.
  function lanternTrailElapsed(ev) {
    if (ev.bornAt == null) ev.bornAt = state.elapsed - (ev.timer || 0);
    return state.elapsed - ev.bornAt;
  }
  function expireLanternTrail(ev) {
    ev.timer = ev.duration;
    showBanner('THE LANTERNS FADE', 'The veil closes; the procession is gone… for now.', '#c8a8ff', 3.6);
    state.activeEvent = null;
    state.nextEventAt = state.elapsed + 135;
  }

  // ------------------------------------------------------- Stormfang Sea Squall
  // The native Storm coast inherits the raw shore sandstorm slot untouched;
  // on top of it the live sea squall reads as wind-driven blue rain. The
  // windbreak is genuine geometry, never a town-name label: both eastward
  // upwind body rays (Siren's Teeth, headlands) must hit solid occlusion with
  // breakables skipped, endpoints bounded inside the world.
  const SQUALL_SIGHT_MUL = 0.72;
  const SQUALL_FOG_EXPOSED = 0.72;   // ~2052: clearer than old dust 1767, still squall
  const SQUALL_FOG_WINDBREAK = 0.86; // lee side opens up, still short of clear 2850

  function seaSquallActive() {
    const w = state.world;
    if (!state.active || !w || w.isDungeon) return false;
    if (!w.region || w.region.id !== 'storm') return false;
    if (state.weather !== 'sandstorm') return false;
    const p = state.player;
    return !!(p && p.alive !== false);
  }

  function seaSquallWindbreak() {
    const w = state.world, p = state.player;
    if (!w || !p || typeof w.segBlocked !== 'function') return false;
    if (typeof w.isBlocked !== 'function' || w.isBlocked(p.x, p.y, p.r || RS.CFG.player.radius)) return false;
    const x2 = Math.min(p.x + 180, w.w - 1);
    const yA = U.clamp(p.y - 25, 1, w.h - 1);
    const yB = U.clamp(p.y + 25, 1, w.h - 1);
    return w.segBlocked(p.x, yA, x2, yA, true) && w.segBlocked(p.x, yB, x2, yB, true);
  }

  // One bounded spatial ray pair per native frame/context; no RNG, no scans.
  function computeCoastalExposure() {
    if (!seaSquallActive()) { state.coastalExposure = null; return null; }
    state.coastalExposure = seaSquallWindbreak() ? 'windbreak' : 'exposed';
    return state.coastalExposure;
  }

  // ------------------------------------------------------- environment math
  function computeEnvironment() {
    const t = state.dayTime; // 0=midnight, 0.25=dawn, 0.5=noon, 0.75=dusk
    // Daylight curve: 1 at noon (0.5), 0 at midnight (0 or 1)
    const sunElev = Math.sin((t - 0.25) * TAU); // -1 at midnight, +1 at noon
    const night = U.clamp((-sunElev + 0.12) / 0.92, 0, 1);
    const duskGlow = U.clamp(1 - Math.abs(sunElev) * 3.1, 0, 1);

    state.nightFactor = night;
    if (night >= 0.52) state.phase = 'night';
    else if (duskGlow > 0.35 && t > 0.5) state.phase = 'dusk';
    else if (duskGlow > 0.35 && t < 0.5) state.phase = 'dawn';
    else state.phase = 'day';

    // Base OSRS daylight palette -> warm dusk/dawn -> cool moonlit night
    let skyHex = lerpColorHex(0x8ad2f7, 0x162442, night);
    let fogHex = lerpColorHex(0xcde9ff, 0x1d2b4a, night);
    let hemiSky = lerpColorHex(0xcfefff, 0x4b689c, night);
    let hemiGnd = lerpColorHex(0xd2b985, 0x263042, night);
    let dirHex = lerpColorHex(0xffe9b8, 0x8fb4ff, night);

    if (duskGlow > 0.02) {
      skyHex = lerpColorHex(skyHex, 0xe8995a, duskGlow * 0.58);
      fogHex = lerpColorHex(fogHex, 0xf2b578, duskGlow * 0.52);
      hemiSky = lerpColorHex(hemiSky, 0xffcc8e, duskGlow * 0.34);
      hemiGnd = lerpColorHex(hemiGnd, 0xa8764c, duskGlow * 0.30);
      dirHex = lerpColorHex(dirHex, 0xff9b52, duskGlow * 0.65);
    }

    // Weather tinting & visibility (fog near/far), smoothly blended across transitions
    const wm = WEATHER_META[state.weather] || WEATHER_META.clear;
    const pm = WEATHER_META[state.prevWeather] || wm;
    const wb = U.clamp(state.weatherBlend, 0, 1);
    let fogMul = U.lerp(pm.fogMul, wm.fogMul, wb);
    const squall = computeCoastalExposure();
    if (squall) {
      const squallFog = squall === 'windbreak' ? SQUALL_FOG_WINDBREAK : SQUALL_FOG_EXPOSED;
      fogMul = U.lerp(fogMul, squallFog, wb);
    }
    const nightFogMul = U.lerp(1.0, 0.72, night);
    const totalFogMul = U.clamp(fogMul * nightFogMul, 0.44, 1.0);
    const effTintA = U.lerp(pm.tintA || 0, wm.tintA || 0, wb);

    if (effTintA > 0.001) {
      const tr = U.lerp(pm.tint[0], wm.tint[0], wb);
      const tg = U.lerp(pm.tint[1], wm.tint[1], wb);
      const tb = U.lerp(pm.tint[2], wm.tint[2], wb);
      const wHex = rgbToHex(tr, tg, tb);
      skyHex = lerpColorHex(skyHex, wHex, effTintA * 1.35);
      fogHex = lerpColorHex(fogHex, wHex, effTintA * 1.55);
    }

    // Clock text (00:00 .. 23:59)
    const totalMin = Math.floor(t * 24 * 60) % (24 * 60);
    const hh = Math.floor(totalMin / 60);
    const mm = Math.floor((totalMin % 60) / 5) * 5;
    const clockText = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;

    const env = state.env;
    env.skyHex = skyHex;
    env.fogHex = fogHex;
    env.fogNear = Math.round(1050 * totalFogMul);
    env.fogFar = Math.round(2850 * totalFogMul);
    env.hemiSkyHex = hemiSky;
    env.hemiGroundHex = hemiGnd;
    env.hemiIntensity = U.lerp(0.68, 0.40, night) * Math.max(0.88, U.lerp(1.0, 0.88, effTintA * 2.2));
    env.dirHex = dirHex;
    env.dirIntensity = U.lerp(1.08, 0.56, night) * Math.max(0.88, U.lerp(1.0, 0.82, effTintA * 2.5));
    // Gentle sunlit arc keeping 3/4 readability and clean shadow angles at all hours.
    const arcAng = (t - 0.25) * TAU;
    env.dirX = 520 + Math.cos(arcAng) * 520;
    env.dirY = 1280 + Math.max(0.28, Math.abs(Math.sin(arcAng))) * 460;
    env.dirZ = -340 - Math.sin(arcAng) * 160;
    env.nightFactor = night;
    env.duskGlow = duskGlow;
    env.phase = state.phase;
    env.weather = state.weather;
    env.coastalExposure = state.coastalExposure;
    env.clockText = clockText;
    env.lightBoost = 1 + night * 0.65 + duskGlow * 0.25;
    return env;
  }

  // ------------------------------------------------------- per-frame update
  function update(dt, ctx) {
    if (!state.active) return;
    const world = (ctx && ctx.world) || state.world;
    const player = (ctx && ctx.player) || state.player;
    const combat = (ctx && ctx.combat) || state.combat;
    const lootSys = (ctx && ctx.lootSys) || state.lootSys;
    state.world = world;
    state.player = player;
    state.combat = combat;
    state.lootSys = lootSys;
    if (ctx && 'raid' in ctx) state.raid = ctx.raid;
    // 35aurora: the prism diversion is bound to the live frame even when the
    // overworld event scheduler is paused (indoors/leave) — the channel,
    // bounded window and exact target restore must still run every frame.
    if (prismDiv) updateAuroraPrism(dt, state.activeEvent);
    // Roadmap #14: feed the pacing director the actual live frame context
    // before the event scheduler consults it. This labels what is genuinely
    // happening (real enemies, real raid clock); it changes no timer here.
    if (RS.AdventureDirector && typeof RS.AdventureDirector.sync === 'function') {
      RS.AdventureDirector.sync(dt, { world: world, player: player, combat: combat, raid: (ctx && ctx.raid) || state.raid });
    }

    state.elapsed += dt;
    if (state.shrineCd > 0) state.shrineCd = Math.max(0, state.shrineCd - dt);

    // 35storm — Crosswind Guard: resolve or cancel the one-shot opening on
    // the live frame clock (fixed 2.2s warning, one capped in-cone gust).
    if (sirenCrosswind) updateSirenCrosswind();

    // 1. Advance day/night cycle
    state.dayTime = (state.dayTime + dt / CYCLE_SECONDS) % 1;
    computeEnvironment();

    if (state.phase !== state.prevPhase) {
      if (state.phase === 'night') {
        showBanner('NIGHTFALL', 'Monsters grow fiercer — night kills grant boosted loot!', '#8fb4ff', 4.6);
      } else if (state.phase === 'dawn' && state.prevPhase === 'night') {
        showBanner('DAWN BREAKS', 'Sunlight returns across the realm.', '#ffd98a', 3.4);
      }
      state.prevPhase = state.phase;
    }

    // 2. Per-biome weather transitions
    if (state.weatherBlend < 1) {
      state.weatherBlend = Math.min(1, state.weatherBlend + dt / 5.0);
    }
    const curBiome = biomeAtPlayer(world, player);
    if (curBiome !== state.biomeId) {
      state.biomeId = curBiome;
      const nextW = state.biomeWeathers[curBiome] || 'clear';
      if (nextW !== state.weather) {
        state.prevWeather = state.weather;
        state.weather = nextW;
        state.weatherBlend = 0;
      }
    }
    if (state.elapsed >= state.nextWeatherShiftAt) {
      state.nextWeatherShiftAt = state.elapsed + 58 + state.rng() * 26;
      const regionId = (world && world.region && world.region.id) || 'isle';
      state.biomeWeathers = rollAllBiomeWeathers(regionId, state.rng);
      const nextW = state.biomeWeathers[state.biomeId] || 'clear';
      if (nextW !== state.weather) {
        state.prevWeather = state.weather;
        state.weather = nextW;
        state.weatherBlend = 0;
      }
    }

    // The environment already sampled this frame's player body and cover.
    // Only entering or leaving a squall changes that result after a weather roll.
    if (seaSquallActive() !== !!state.coastalExposure) computeEnvironment();

    // 3. Banner timer
    if (state.banner && RS.UI && RS.UI.isExtractChanneling && RS.UI.isExtractChanneling()) {
      // Hold world-event banners (hidden via body.extract-channeling) until extraction ends.
    } else if (state.banner) {
      state.banner.t += dt;
      if (state.banner.t >= state.banner.dur) hideBanner();
    } else if (bannerWait.length && eventBannerFree()) {
      const nx = bannerWait.shift();
      showBanner(nx[0], nx[1], nx[2], nx[3]);
    }

    const indoor = !!(world && world.isDungeon);

    // 4. Teleport channel progress
    if (state.teleChannel) {
      if (!player || !player.alive || indoor) {
        state.teleChannel = null;
      } else {
        state.teleChannel.t += dt;
        if (Math.random() < dt * 14 && RS.Render) {
          const a = Math.random() * TAU;
          RS.Render.spawnSparks(player.x + Math.cos(a) * 26, player.y + Math.sin(a) * 26, 2, state.teleChannel.color);
        }
        if (state.teleChannel.t >= state.teleChannel.dur) {
          finishTeleport();
        }
      }
    }

    // 5. Overworld-only systems (events, shrines, rare spawns, spawn unlocks)
    state.inCursedZone = false;
    state.nearShrine = null;

    if (!indoor && player && player.alive) {
      // Unlockable spawn points
      checkSpawnUnlocks(player, world);

      // Fixed Teleport Shrines
      for (let i = 0; i < state.shrines.length; i++) {
        const sh = state.shrines[i];
        const d = Math.hypot(player.x - sh.x, player.y - sh.y);
        if (d <= 165 && !isShrineUnlocked(sh.id)) {
          if (RS.Save && RS.Save.unlockShrine && RS.Save.unlockShrine(sh.id)) {
            showBanner('WAYSTONE ATTUNED', sh.name + ' unlocked for fast travel!', sh.color, 4.4);
            if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
            if (RS.Skills) RS.Skills.addXp('runecrafting', 60);
            if (RS.Render) RS.Render.spawnSparks(sh.x, sh.y, 24, sh.color);
          }
        }
        if (d <= 135 && isShrineUnlocked(sh.id)) {
          state.nearShrine = sh;
        }
      }

      // Hidden rare spawns
      for (let i = 0; i < state.rareSpawns.length; i++) {
        const rs = state.rareSpawns[i];
        if (rs.used) continue;
        if (rs.enemy) {
          rs.x = rs.enemy.x;
          rs.y = rs.enemy.y;
          if (!rs.enemy.alive) {
            rs.used = true;
            showBanner('RARE SPAWN SLAIN!', rs.name + ' dropped hidden treasure!', rs.color, 4.0);
            continue;
          }
        }
        const d = Math.hypot(player.x - rs.x, player.y - rs.y);
        if (!rs.revealed && d <= 920) {
          rs.revealed = true;
          if (RS.UI && RS.UI.showHint) RS.UI.showHint('A rare presence shimmers nearby...', 3.2);
        }
        if (rs.kind === 'rare_obelisk' && d <= 86) {
          rs.used = true;
          if (player.grantBuff) {
            player.grantBuff({ kind: 'arcane_blessing', name: 'Runic Blessing', dur: 45, dmgMul: 1.25, speedMul: 1.18 });
          }
          if (RS.Skills) RS.Skills.addXp('runecrafting', 95);
          if (lootSys && lootSys.spawnEventChest) {
            lootSys.spawnEventChest(rs.x + 38, rs.y + 24, 'Runic Obelisk Cache', 3);
          }
          if (RS.Render) {
            RS.Render.spawnShockwave(rs.x, rs.y, 120);
            RS.Render.spawnSparks(rs.x, rs.y, 28, rs.color);
            RS.Render.spawnFloat('RUNIC BLESSING!', rs.x, rs.y - 36, rs.color, 18);
          }
          if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
          showBanner('FORGOTTEN OBELISK!', 'Runic Blessing granted (+25% dmg, +18% speed) + hidden cache!', rs.color, 4.8);
        }
      }

      // Roadmap #20: obelisk pact resolution. The SAME existing tier-3
      // obelisk cache appears exactly once, only when the bound guardian
      // actually falls — no XP, no buff (the sanctuary path already paid).
      const opact = getObeliskPact();
      if (opact && !opact.chosen && !opact.rewarded) {
        if (!opact.revealed && Math.hypot(player.x - opact.x, player.y - opact.y) <= 920) {
          opact.revealed = true;
          if (RS.UI && RS.UI.showHint) RS.UI.showHint(opact.revealHint || 'A pact obelisk hums nearby... choose your blessing.', 3.2);
        }
      } else if (opact && opact.chosen === 'relic' && opact.defeated && !opact.rewarded && lootSys?.spawnEventChest) {
        // Earned cache goes on real clear reachable ground (findPactCacheSpot):
        // the exact (+38,+24) offset is kept only when genuinely legal, else a
        // bounded deterministic same-side fallback. With no legal spot the
        // reward defers to a later frame — the entitlement is never consumed
        // early and a blocked chest is never spawned.
        const gx = opact.guardian.x, gy = opact.guardian.y;
        const spot = findPactCacheSpot(world, gx, gy, player);
        if (spot) {
          opact.rewarded = true;
          const boundCache = lootSys.spawnEventChest(spot.x, spot.y, 'Runic Obelisk Cache', 3);
          if (chartRun && chartRun.guardian && chartRun.guardian === opact.guardian && !chartRun.consume &&
              lootSys === chartRun.lootSys && lootSys.player === chartRun.player &&
              lootSys.inv === chartRun.inv && lootSys.world === pactWorld && lootSys.raid === pactRaid) {
            chartRun.consume = lootSys.bindPactCache?.(boundCache);
          }
          if (RS.Render) {
            RS.Render.spawnShockwave(gx, gy, 120);
            RS.Render.spawnSparks(gx, gy, 28, opact.color);
            RS.Render.spawnFloat('THE PACT IS KEPT!', gx, gy - 36, opact.color, 18);
          }
          if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
          showBanner(opact.rewardTitle || 'PACT GUARDIAN FELLED', 'The Runic Obelisk Cache opens for you alone.', opact.color, 4.6);
        }
      }

      // World events scheduler & update
      if (!state.activeEvent && state.elapsed >= state.nextEventAt) {
        // Roadmap #14: defer creating a *due* native event only while the real
        // director labels genuine engaged combat or its bounded recovery (indoors
        // is already excluded by the enclosing !indoor gate). nextEventAt is left
        // untouched, so the event fires on the first clean frame — no arbitrary
        // pacing delay, no extra events, no reward inflation. Active-event timers
        // below are never affected.
        const pace = (RS.AdventureDirector && typeof RS.AdventureDirector.getPacing === 'function')
          ? RS.AdventureDirector.getPacing(state.raid) : null;
        if (!pace || (pace.phase !== 'combat' && pace.phase !== 'recover')) {
          triggerWorldEvent();
        }
      } else if (state.activeEvent) {
        const ev = state.activeEvent;
        // Lanterns derive their countdown from the shared raid/world clock;
        // state.elapsed already includes this frame's dt, so the dt is never
        // counted twice. Every other event keeps its plain dt timer.
        if (ev.type === 'veil_lanterns') ev.timer = lanternTrailElapsed(ev);
        else ev.timer += dt;
        if (ev.type === 'world_boss') {
          if (!ev.boss || !ev.boss.alive) {
            showBanner('WORLD BOSS VANQUISHED!', ev.title + ' has fallen — claim its spoils!', '#8ef0a8', 5.0);
            state.activeEvent = null;
            state.nextEventAt = state.elapsed + 135;
          } else {
            ev.x = ev.boss.x;
            ev.y = ev.boss.y;
            if (ev.boss.state !== 'combat') {
              const dr = Math.hypot(ev.roamX - ev.x, ev.roamY - ev.y);
              if (dr < 140) {
                const nextPt = findOpenSpot(world, ev.x, ev.y, 1200, 2600, state.rng);
                ev.roamX = nextPt.x;
                ev.roamY = nextPt.y;
              }
              ev.boss._eventTarget = { x: ev.roamX, y: ev.roamY, until: state.elapsed + 6 };
            }
            if (ev.timer >= ev.duration && Math.hypot(player.x - ev.x, player.y - ev.y) > 1500) {
              ev.boss.alive = false;
              state.activeEvent = null;
              state.nextEventAt = state.elapsed + 130;
            }
          }
        } else if (ev.type === 'meteor') {
          if (ev.chest && ev.chest.state === 'empty') {
            endPrismDiversion();
            state.activeEvent = null;
            state.nextEventAt = state.elapsed + 130;
          } else if (ev.timer >= ev.duration) {
            endPrismDiversion();
            state.activeEvent = null;
            state.nextEventAt = state.elapsed + 130;
          }
        } else if (ev.type === 'veil_lanterns') {
          // Expiry is checked FIRST: the trail has a hard duration, so once
          // the lantern time has run out no further step may advance and no
          // reward chest may appear — even if the player reaches the final
          // lantern on the very tick the timer passes the deadline.
          if (ev.timer >= ev.duration) {
            showBanner('THE LANTERNS FADE', 'The veil closes; the procession is gone… for now.', '#c8a8ff', 3.6);
            state.activeEvent = null;
            state.nextEventAt = state.elapsed + 135;
          } else if (!ev.chest) {
            // Ordered proximity only: exactly the current lantern lights up.
            // Skipping ahead, repeating an old point or loitering far away never
            // farms progress, and nothing is granted until the final chest.
            const target = ev.points && ev.points[ev.stage];
            if (target && Math.hypot(player.x - target.x, player.y - target.y) <= 90) {
              ev.stage++;
              if (ev.stage < ev.points.length) {
                ev.x = ev.points[ev.stage].x;
                ev.y = ev.points[ev.stage].y;
                if (RS.Render) {
                  RS.Render.spawnSparks(target.x, target.y - 20, 18, ev.color);
                  RS.Render.spawnShockwave(target.x, target.y, 70);
                  RS.Render.spawnFloat('LANTERN ' + ev.stage + ' OF 3', target.x, target.y - 60, ev.color, 15);
                }
                if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
              } else {
                // Trail complete: the one genuine reward — a native event chest
                // whose contents must still be carried out by extraction.
                if (state.lootSys && state.lootSys.spawnEventChest) {
                  ev.chest = state.lootSys.spawnEventChest(target.x, target.y,
                    ev.variant === 'tide' ? 'Tide Lantern Cache'
                      : (ev.variant === 'frost' ? 'Frostlight Lantern Cache'
                        : (ev.variant === 'sun' ? 'Noon Mirror Lantern Cache' : 'Verdant Lantern Cache')), 3);
                }
                if (ev.variant === 'frost' && ev.chest && ev.chest.items && RS.ITEMS && RS.ITEMS.coolant) {
                  // The frostlight reward always carries exactly one existing
                  // coolant (Frost Crystal) stack — merged, never duplicated.
                  let merged = false;
                  for (let ci = 0; ci < ev.chest.items.length; ci++) {
                    if (ev.chest.items[ci].id === 'coolant') { ev.chest.items[ci].count += 2; merged = true; }
                  }
                  if (!merged) ev.chest.items.push({ id: 'coolant', count: 2 });
                }
                if ((!ev.variant || ev.variant === 'verdant') && ev.chest &&
                    ev.chest.items && RS.ITEMS && RS.ITEMS.ranarr_herb) {
                  // The Verdant reward carries exactly one Ranarr Weed stack
                  // (count 1) funded strictly within the native roll's
                  // count/stack/value budget: either one ordinary roll already
                  // worth at least the ingredient is replaced, or enough
                  // low-value ordinary quantities are debited (whole, cheapest
                  // first). Never the guaranteed soul gem or teleport, never
                  // gear; when no adequate ordinary aggregate exists the chest
                  // fails closed and keeps the native roll untouched. The
                  // ingredient is still carried out by extraction.
                  const vItems = ev.chest.items;
                  let ran = -1;
                  for (let i = 0; i < vItems.length; i++) {
                    if (vItems[i].id !== 'ranarr_herb') continue;
                    if (ran >= 0) { vItems[ran].count += vItems[i].count; vItems.splice(i, 1); i--; }
                    else ran = i;
                  }
                  if (ran >= 0) {
                    vItems[ran].count = 1; // trim a native multi-stack to the single ingredient
                  } else {
                    const need = RS.ITEMS.ranarr_herb.value || 0;
                    const ordinary = [];
                    for (let i = 0; i < vItems.length; i++) {
                      const def = RS.ITEMS[vItems[i].id];
                      if (!def) continue;
                      if (vItems[i].id === 'soul_gem' || vItems[i].id === 'tele_gate' ||
                          vItems[i].id === 'tele_shrine') continue;
                      if (def.cat === 'weapon' || def.cat === 'armor') continue;
                      ordinary.push(i);
                    }
                    // Pass 1: replace one ordinary stack whose own stack value
                    // already covers the ingredient (deterministic: highest
                    // value, then lowest index) — stack count stays equal.
                    let best = -1, bestVal = -1;
                    for (let k = 0; k < ordinary.length; k++) {
                      const i = ordinary[k];
                      const v = (RS.ITEMS[vItems[i].id].value || 0) * vItems[i].count;
                      if (v >= need && v > bestVal) { bestVal = v; best = i; }
                    }
                    if (best >= 0) {
                      vItems[best] = { id: 'ranarr_herb', count: 1 };
                    } else {
                      // Pass 2: deterministically debit the lowest-value
                      // ordinary stacks (whole, cheapest first) until funded.
                      // Every ordinary stack is below the ingredient value
                      // here, so funding always removes whole stacks and the
                      // added stack keeps chest stacks <= native stacks.
                      const order = ordinary.slice().sort(function (a, b) {
                        const da = RS.ITEMS[vItems[a].id], db = RS.ITEMS[vItems[b].id];
                        const va = da.value || 0, vb = db.value || 0;
                        if (va !== vb) return va - vb;
                        if (da.id !== db.id) return da.id < db.id ? -1 : 1;
                        return a - b;
                      });
                      let funded = 0;
                      const remove = [];
                      for (let k = 0; k < order.length && funded < need; k++) {
                        const i = order[k];
                        funded += (RS.ITEMS[vItems[i].id].value || 0) * vItems[i].count;
                        remove.push(vItems[i]);
                      }
                      // Mutate only once fully funded; otherwise fail closed
                      // and leave the native roll exactly as rolled. Debits
                      // are applied by exact stack identity (the removal list
                      // is in unit-price order, never index order), so no
                      // guaranteed soul gem, teleport or gear stack can ever
                      // be shifted out by an earlier splice.
                      if (need > 0 && funded >= need && remove.length >= 1) {
                        for (let i = vItems.length - 1; i >= 0; i--) {
                          if (remove.indexOf(vItems[i]) >= 0) vItems.splice(i, 1);
                        }
                        vItems.push({ id: 'ranarr_herb', count: 1 });
                      }
                    }
                  }
                  // Truthful glint for the substituted pile (spawn glint is stale).
                  let vRank = 0;
                  for (let i = 0; i < vItems.length; i++) {
                    const def = RS.ITEMS[vItems[i].id];
                    if (!def) continue;
                    const r = RS.RARITY_ORDER.indexOf(def.rarity);
                    if (r > vRank) vRank = r;
                  }
                  ev.chest.glintRank = vRank;
                  ev.chest.glintColor = (RS.RARITY[RS.RARITY_ORDER[vRank]] || RS.RARITY.common).color;
                }
                if (RS.Render && ev.chest) {
                  RS.Render.spawnSparks(ev.chest.x, ev.chest.y - 16, 26, '#ffd966');
                  RS.Render.spawnShockwave(ev.chest.x, ev.chest.y, 110);
                }
                if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
                showBanner('THE TRAIL ENDS HERE',
                  ev.variant === 'tide'
                    ? 'A Tide Lantern Cache gleams on the dry shore — claim it and extract!'
                    : (ev.variant === 'frost'
                      ? 'A Frostlight Lantern Cache gleams in the snow — claim it and extract!'
                      : (ev.variant === 'sun'
                        ? 'A Noon Mirror Lantern Cache gleams in the sand — claim it and extract!'
                        : 'A Verdant Lantern Cache gleams among the roots — claim it and extract!')),
                  ev.color, 5.2);
              }
            }
          } else if (ev.chest.state === 'empty') {
            state.activeEvent = null;
            state.nextEventAt = state.elapsed + 130;
          }
        } else if (ev.type === 'cursed_zone') {
          const frac = U.clamp(ev.timer / (ev.duration * 0.78), 0, 1);
          ev.radius = U.lerp(280, ev.maxRadius, frac);
          const pd = Math.hypot(player.x - ev.x, player.y - ev.y);
          if (pd <= ev.radius) {
            state.inCursedZone = true;
            state.curseTick += dt;
            if (state.curseTick >= 1.25) {
              state.curseTick = 0;
              const dmg = player.prayerOn ? 1.5 : 3.0;
              if (player.hp > 6) {
                const ang = Math.atan2(player.y - ev.y, player.x - ev.x);
                const applied = player.takeDamage(dmg, ang);
                if (applied && combat) {
                  const dealt = (player.lastDamage > 0) ? player.lastDamage : 0;
                  if (dealt > 0) {
                    if (combat.spawnSplat) combat.spawnSplat(player, String(dealt), 'hit', !player.alive);
                    if (RS.Render) {
                      RS.Render.spawnBlood(player.x, player.y, ang, 4);
                      RS.Render.spawnDebris(player.x, player.y, 1, ang + Math.PI, 1);
                      RS.Render.hitStop(player.alive ? 0.04 : 0.14);
                    }
                    if (combat.camera) combat.camera.addShake(player.alive ? 0.26 : 0.5);
                    if (combat.onPlayerHit) combat.onPlayerHit(dealt, ev.x, ev.y);
                  } else {
                    if (combat.spawnSplat) combat.spawnSplat(player, '0', 'miss');
                    if (RS.Render) RS.Render.spawnSparks(player.x, player.y - 10, 6, '#8fe6ff');
                  }
                }
              }
            }
          }
          if (ev.timer >= ev.duration) {
            showBanner('CURSE DISSIPATED', 'The eldritch miasma recedes from the realm.', '#c8a8ff', 3.5);
            state.activeEvent = null;
            state.nextEventAt = state.elapsed + 135;
          }
        }
      }
    }

    // The lantern hard deadline keeps burning off the overworld too: a stale,
    // uncompleted trail expires on the shared clock even while the player is
    // underground. Expiry only — stage and reward progression never happen
    // off the overworld, and other event types keep their indoor-paused dt.
    if (state.activeEvent && state.activeEvent.type === 'veil_lanterns' &&
        lanternTrailElapsed(state.activeEvent) >= state.activeEvent.duration) {
      expireLanternTrail(state.activeEvent);
    }

    updateHudBadge();
    updateShrinePrompt();
  }

  // ------------------------------------------------------- gameplay modifiers
  function isEnemyInCursedZone(enemy) {
    const ev = state.activeEvent;
    if (!ev || ev.type !== 'cursed_zone' || !enemy) return false;
    // Combat switches worlds at the portal, before WorldLife's next tick.
    // Only the overworld that spawned this ring shares its coordinates.
    const world = state.combat ? state.combat.world : state.world;
    if (!world || world.isDungeon || world !== curseWorlds.get(ev)) return false;
    return Math.hypot(enemy.x - ev.x, enemy.y - ev.y) <= ev.radius;
  }

  function getEnemyDamageMul(enemy) {
    let mul = 1 + state.nightFactor * 0.16;
    if (isEnemyInCursedZone(enemy)) mul *= 1.25;
    return mul;
  }

  function getEnemySpeedMul(enemy) {
    let mul = 1 + state.nightFactor * 0.08;
    if (isEnemyInCursedZone(enemy)) mul *= 1.12;
    return mul;
  }

  function getEnemySightMul() {
    const wm = WEATHER_META[state.weather] || WEATHER_META.clear;
    const nightBoost = 1 + state.nightFactor * 0.10;
    // Sea squall dims enemy sight identically exposed and behind the windbreak:
    // cover buys visibility, never a damage shield or a protected zone.
    const baseSight = seaSquallActive() ? SQUALL_SIGHT_MUL : wm.sightMul;
    return U.clamp(baseSight * nightBoost, 0.72, 1.15);
  }

  function getLootBonus(enemy) {
    let extraRollChance = state.nightFactor * 0.42;
    let tierBump = state.nightFactor >= 0.55 ? 0.35 : 0;
    let teleChance = state.nightFactor >= 0.55 ? 0.14 : 0.05;
    if (isEnemyInCursedZone(enemy)) {
      extraRollChance += 0.50;
      tierBump += 0.45;
      teleChance += 0.18;
    }
    if (enemy && (enemy.isWorldBoss || enemy.isRareSpawn)) {
      extraRollChance += 1.0;
      tierBump += 1.0;
      teleChance = 0.85;
    }
    return { extraRollChance: extraRollChance, tierBump: tierBump, teleChance: teleChance, isNight: state.phase === 'night' };
  }

  function pickWeatherEnemySwap(baseType, biomeId, rng) {
    rng = rng || Math.random;
    if (state.nightFactor >= 0.5 && rng() < 0.36) {
      const nightPool = ['wraith', 'skeleton', 'spider', 'cultist'];
      return nightPool[Math.floor(rng() * nightPool.length)];
    }
    const w = state.biomeWeathers[biomeId] || state.weather;
    if ((w === 'mist' || w === 'storm') && rng() < 0.28) return 'wraith';
    if ((w === 'ash' || w === 'sandstorm') && rng() < 0.26) return rng() < 0.5 ? 'cultist' : 'golem';
    if ((w === 'snow' || w === 'blizzard') && rng() < 0.25) return 'skeleton';
    return baseType;
  }

  // ------------------------------------------------------- rendering overlays
  function drawWeatherOverlay(ctx, W, H, time) {
    if (!state.active || (state.world && state.world.isDungeon)) return;
    ensureWeatherParticles();

    // Subtle moonlit night wash (keeps OSRS world crisp and readable)
    if (state.nightFactor > 0.04) {
      ctx.save();
      ctx.fillStyle = 'rgba(12, 22, 52, ' + (state.nightFactor * 0.22).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // Cursed zone edge vignette when player stands inside
    if (state.inCursedZone) {
      ctx.save();
      const pulse = 0.16 + 0.08 * Math.sin(time * 4.2);
      const g = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.24, W * 0.5, H * 0.5, Math.max(W, H) * 0.68);
      g.addColorStop(0, 'rgba(155, 70, 255, 0)');
      g.addColorStop(1, 'rgba(145, 58, 240, ' + pulse.toFixed(3) + ')');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // Weather particles
    const w = state.weather;
    const wm = WEATHER_META[w] || WEATHER_META.clear;
    const count = Math.round(wm.density * state.weatherBlend);
    if (count <= 0) return;

    ctx.save();
    if (state.coastalExposure) {
      // Sea squall: wind-driven blue rain slanting east→west with a steep
      // fall. The windbreak genuinely thins the squall behind solid cover.
      const squallCount = Math.round((wm.density + 10) * state.weatherBlend *
        (state.coastalExposure === 'windbreak' ? 0.45 : 1));
      if (squallCount > 0) {
        ctx.strokeStyle = 'rgba(150, 200, 255, 0.40)';
        ctx.lineWidth = 1.3;
        const spdY = 1.3, spdX = -0.35;
        ctx.beginPath();
        for (let i = 0; i < squallCount; i++) {
          const p = state.wParts[i];
          const px = ((p.x + time * spdX * p.s) % 1 + 1) % 1 * W;
          const py = ((p.y + time * spdY * p.s) % 1 + 1) % 1 * H;
          const len = 20 * p.s;
          ctx.moveTo(px, py);
          ctx.lineTo(px + spdX * len * 0.4, py + len);
        }
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (w === 'rain' || w === 'storm') {
      ctx.strokeStyle = w === 'storm' ? 'rgba(185, 215, 255, 0.42)' : 'rgba(175, 210, 255, 0.30)';
      ctx.lineWidth = w === 'storm' ? 1.4 : 1.1;
      const spdY = w === 'storm' ? 1.45 : 1.12;
      const spdX = w === 'storm' ? -0.36 : -0.18;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const p = state.wParts[i];
        const px = ((p.x + time * spdX * p.s) % 1 + 1) % 1 * W;
        const py = ((p.y + time * spdY * p.s) % 1 + 1) % 1 * H;
        const len = (w === 'storm' ? 22 : 16) * p.s;
        ctx.moveTo(px, py);
        ctx.lineTo(px + spdX * len * 1.4, py + len);
      }
      ctx.stroke();
    } else if (w === 'snow' || w === 'blizzard') {
      ctx.fillStyle = w === 'blizzard' ? 'rgba(235, 245, 255, 0.72)' : 'rgba(235, 245, 255, 0.56)';
      const spdY = w === 'blizzard' ? 0.36 : 0.16;
      const spdX = w === 'blizzard' ? -0.45 : -0.08;
      for (let i = 0; i < count; i++) {
        const p = state.wParts[i];
        const px = ((p.x + time * spdX * p.s + Math.sin(time * 1.4 + p.ph) * 0.02) % 1 + 1) % 1 * W;
        const py = ((p.y + time * spdY * p.s) % 1 + 1) % 1 * H;
        ctx.beginPath();
        ctx.arc(px, py, (w === 'blizzard' ? 2.4 : 2.0) * p.s, 0, TAU);
        ctx.fill();
      }
    } else if (w === 'ash') {
      for (let i = 0; i < count; i++) {
        const p = state.wParts[i];
        const px = ((p.x + time * -0.07 * p.s + Math.sin(time * 1.6 + p.ph) * 0.025) % 1 + 1) % 1 * W;
        const py = ((p.y + time * 0.10 * p.s) % 1 + 1) % 1 * H;
        ctx.fillStyle = (i % 4 === 0) ? 'rgba(255, 165, 82, 0.65)' : 'rgba(185, 170, 160, 0.42)';
        ctx.fillRect(px, py, 2.2 * p.s, 2.2 * p.s);
      }
    } else if (w === 'sandstorm' || w === 'wind') {
      ctx.strokeStyle = w === 'sandstorm' ? 'rgba(236, 194, 122, 0.34)' : 'rgba(220, 238, 215, 0.20)';
      ctx.lineWidth = w === 'sandstorm' ? 2.0 : 1.2;
      const spdX = w === 'sandstorm' ? -0.95 : -0.45;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const p = state.wParts[i];
        const px = ((p.x + time * spdX * p.s) % 1 + 1) % 1 * W;
        const py = ((p.y + Math.sin(time * 2.2 + p.ph) * 0.015) % 1 + 1) % 1 * H;
        const len = (w === 'sandstorm' ? 38 : 26) * p.s;
        ctx.moveTo(px, py);
        ctx.lineTo(px + len, py + 3);
      }
      ctx.stroke();
    } else if (w === 'mist') {
      ctx.fillStyle = 'rgba(176, 206, 194, 0.10)';
      for (let i = 0; i < count; i++) {
        const p = state.wParts[i];
        const px = ((p.x + time * -0.025 * p.s) % 1 + 1) % 1 * W;
        const py = p.y * H;
        const rx = 90 * p.s, ry = 32 * p.s;
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, 0, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Screen-space world markers for shrines, rare obelisks, cursed zone ring & meteor ring
  // HUD occluder boxes for the lantern-compass edge label: the world overlay
  // canvas draws above the 3D scene but BELOW the DOM HUD, so a bearing label
  // pinned under the ability dock / timer panel / minimap would be invisible.
  // Share one snapshot per draw. Arrival hints can appear between frames.
  let hudBoxCache = null;
  let W2D = 0, H2D = 0;
  function hudOccluderBoxes() {
    if (hudBoxCache) return hudBoxCache;
    const boxes = [];
    try {
      if (typeof document !== 'undefined' && document.querySelectorAll) {
        const els = document.querySelectorAll(
          '#hint,#world-event-banner,#levelup-banner,#rare-whisper,#target-bar,#hud-world-badge,' +
          '#hud-objectives,#hud-contract,#interact-prompt,#extract-prompt,#travel-prompt,#shrine-prompt,' +
          '#hud button,#hud .orbs,#hud .hud-bag-row,#hud-timer-panel,#minimap-wrap,#touch-spells .tspell,#spell-slots .spell-btn,#btn-attack,#hud-pack');
        for (let i = 0; i < els.length; i++) {
          const r = els[i].getBoundingClientRect();
          if (r.width > 0 && r.height > 0) boxes.push({ x: r.left, y: r.top, w: r.width, h: r.height });
        }
      }
    } catch (e) { /* no DOM probing available: fall back to plain clamping */ }
    hudBoxCache = boxes;
    return boxes;
  }

  // Pick the first candidate slot (centered at px,py) whose text box stays in
  // the viewport and clear of the cached DOM HUD occluders; falls back to the
  // first clamped candidate when every slot is covered.
  function labelSlot(px, py, halfW, alts, padX) {
    const boxes = hudOccluderBoxes();
    const bx = U.clamp(px, padX, W2D - padX);
    const by = U.clamp(py, 16, H2D - 8);
    for (let i = 0; i < alts.length; i++) {
      const cx = U.clamp(alts[i][0], padX, W2D - padX);
      const cy = U.clamp(alts[i][1], 16, H2D - 8);
      let hit = false;
      for (let bi = 0; bi < boxes.length; bi++) {
        const b = boxes[bi];
        if (cx + halfW > b.x && cx - halfW < b.x + b.w &&
            cy + 5 > b.y && cy - 15 < b.y + b.h) { hit = true; break; }
      }
      if (!hit) return [cx, cy];
    }
    return [bx, by];
  }

  function drawWorldMarkers(ctx, W, H, cam, time) {
    W2D = W; H2D = H;
    hudBoxCache = null;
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

    ctx.save();
    // 1. Fixed Teleport Shrines
    for (let i = 0; i < state.shrines.length; i++) {
      const sh = state.shrines[i];
      if (state.player && Math.hypot(state.player.x - sh.x, state.player.y - sh.y) > 1600) continue;
      const pt = proj(sh.x, sh.y, 12);
      if (!pt || pt.x < -80 || pt.x > W + 80 || pt.y < -80 || pt.y > H + 80) continue;
      const unlocked = isShrineUnlocked(sh.id);
      const pulse = 0.65 + 0.35 * Math.sin(time * 3.1 + i);
      ctx.strokeStyle = unlocked ? sh.color : 'rgba(200, 215, 235, 0.55)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y + 8, 28 + pulse * 6, 13 + pulse * 3, 0, 0, TAU);
      ctx.stroke();

      // Floating diamond rune
      const top = proj(sh.x, sh.y, 68 + Math.sin(time * 2.5 + i) * 6);
      if (top) {
        ctx.fillStyle = unlocked ? sh.color : '#c8d4e0';
        ctx.beginPath();
        ctx.moveTo(top.x, top.y - 10);
        ctx.lineTo(top.x + 7, top.y);
        ctx.lineTo(top.x, top.y + 10);
        ctx.lineTo(top.x - 7, top.y);
        ctx.closePath();
        ctx.fill();
        ctx.font = '700 11px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff6dc';
        ctx.strokeStyle = 'rgba(10, 8, 4, 0.85)';
        ctx.lineWidth = 3;
        const lbl = unlocked ? sh.short + ' Waystone' : 'Unattuned Waystone';
        ctx.strokeText(lbl, top.x, top.y - 16);
        ctx.fillText(lbl, top.x, top.y - 16);
      }
    }

    // 2. Hidden Rare Obelisks
    for (let i = 0; i < state.rareSpawns.length; i++) {
      const rs = state.rareSpawns[i];
      if (rs.used || rs.kind !== 'rare_obelisk') continue;
      if (state.player && Math.hypot(state.player.x - rs.x, state.player.y - rs.y) > 1400) continue;
      const pt = proj(rs.x, rs.y, 20);
      if (!pt || pt.x < -80 || pt.x > W + 80 || pt.y < -80 || pt.y > H + 80) continue;
      const pulse = 0.5 + 0.5 * Math.sin(time * 4.0);
      ctx.strokeStyle = rs.color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y + 10, 32 + pulse * 8, 15 + pulse * 4, 0, 0, TAU);
      ctx.stroke();
      ctx.font = '700 11px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f2dcff';
      ctx.strokeStyle = 'rgba(12, 6, 20, 0.85)';
      ctx.lineWidth = 3;
      ctx.strokeText('✦ ' + rs.name, pt.x, pt.y - 26);
      ctx.fillText('✦ ' + rs.name, pt.x, pt.y - 26);
    }

    // 2b. Pact obelisk (roadmap #20): the one optional choice per raid.
    const pk = getObeliskPact();
    if (pk && !pk.chosen) {
      const pt = proj(pk.x, pk.y, 20);
      if (pt && pt.x >= -80 && pt.x <= W + 80 && pt.y >= -80 && pt.y <= H + 80) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
        ctx.strokeStyle = pk.color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(pt.x, pt.y + 10, 28 + pulse * 7, 13 + pulse * 4, 0, 0, TAU);
        ctx.stroke();
        ctx.font = '700 11px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#eafff0';
        ctx.strokeStyle = 'rgba(6, 20, 10, 0.85)';
        ctx.lineWidth = 3;
        ctx.strokeText('✦ ' + pk.name, pt.x, pt.y - 24);
        ctx.fillText('✦ ' + pk.name, pt.x, pt.y - 24);
      }
    }

    // 2c. Project the locked cast onto the ground, even if its label is offscreen.
    const cwGuard = sirenCrosswind;
    if (cwGuard && cwGuard.guardian && cwGuard.guardian.alive) {
      const cwpulse = 0.5 + 0.5 * Math.sin(time * 6.4);
      const origin = proj(cwGuard.x, cwGuard.y, 0);
      if (origin) {
        ctx.beginPath();
        ctx.moveTo(origin.x, origin.y);
        // Sample both flanks as well as the arc to follow terrain in 3D.
        // Consume each projection immediately because screenAt reuses its output.
        const left = cwGuard.yaw - CROSSWIND.halfAngle;
        const right = cwGuard.yaw + CROSSWIND.halfAngle;
        function edgePoint(angle, radius) {
          const pt = proj(cwGuard.x + Math.cos(angle) * radius,
                          cwGuard.y + Math.sin(angle) * radius, 0);
          if (!pt) return false;
          ctx.lineTo(pt.x, pt.y);
          return true;
        }
        const steps = use3D ? 12 : 1;
        let valid = true;
        for (let i = 1; valid && i <= steps; i++) valid = edgePoint(left, CROSSWIND.range * i / steps);
        for (let i = 1; valid && i <= 24; i++) valid = edgePoint(left + (right - left) * i / 24, CROSSWIND.range);
        for (let i = steps - 1; valid && i > 0; i--) valid = edgePoint(right, CROSSWIND.range * i / steps);
        if (valid) {
          ctx.closePath();
          ctx.save();
          ctx.lineJoin = 'round';
          ctx.fillStyle = 'rgba(41, 177, 255, ' + (0.22 + cwpulse * 0.1).toFixed(3) + ')';
          ctx.fill();
          ctx.strokeStyle = 'rgba(4, 25, 48, 0.9)';
          ctx.lineWidth = 5;
          ctx.stroke();
          ctx.strokeStyle = '#a5f5ff';
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.restore();
        }
      }
      const cwp = proj(cwGuard.x, cwGuard.y, 46);
      if (cwp && cwp.x >= -80 && cwp.x <= W + 80 && cwp.y >= -80 && cwp.y <= H + 80) {
        ctx.font = '700 11px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#eaffff';
        ctx.strokeStyle = 'rgba(6, 16, 26, 0.9)';
        ctx.lineWidth = 3;
        const cwSlot1 = labelSlot(cwp.x, cwp.y - 26, 56,
          [[cwp.x, cwp.y - 46], [W / 2, 34], [W / 2, H - 26]], 8);
        ctx.strokeText('CROSSWIND GUARD', cwSlot1[0], cwSlot1[1]);
        ctx.fillText('CROSSWIND GUARD', cwSlot1[0], cwSlot1[1]);
        const cwSlot2 = labelSlot(cwp.x, cwp.y - 13, 46,
          [[cwp.x, cwp.y - 33], [W / 2, 47], [W / 2, H - 13]], 8);
        ctx.strokeText('FLANK OR WAIT', cwSlot2[0], cwSlot2[1]);
        ctx.fillText('FLANK OR WAIT', cwSlot2[0], cwSlot2[1]);
      }
    }

    // 3a. Star-chart lantern compass: ONLY the current lantern is revealed in
    // the world — future procession steps stay hidden until the trail reaches
    // them. When the current step lies off-screen, a readable arrow with a
    // bearing/step label pins the view edge so the hunt keeps direction
    // without spoiling the route.
    const ev0 = state.activeEvent;
    if (ev0 && ev0.type === 'veil_lanterns' && ev0.points) {
      const lc = ev0.variant === 'tide' ? '95, 214, 232' : (ev0.variant === 'frost' ? '158, 232, 255' : (ev0.variant === 'sun' ? '255, 206, 131' : '142, 240, 168'));
      const lcHot = ev0.variant === 'tide' ? 'rgba(214, 248, 255, 0.9)' : (ev0.variant === 'frost' ? 'rgba(226, 248, 255, 0.9)' : (ev0.variant === 'sun' ? 'rgba(255, 240, 200, 0.9)' : 'rgba(200, 255, 214, 0.9)'));
      const li = ev0.chest ? ev0.points.length - 1 : ev0.stage;
      const lp = li >= 0 && li < ev0.points.length ? ev0.points[li] : null;
      if (lp) {
        const isChest = !!ev0.chest;
        const sp = proj(lp.x, lp.y, 30);
        const pulse = 0.6 + 0.4 * Math.sin(time * 3.4 + li * 1.7);
        // Viewport-safe test for the CURRENT lantern step only (review rework):
        // the inherited ±80 culling slack let fully off-screen projections pass
        // as "on screen", so an invisible world label replaced the edge arrow.
        // Require the whole marker disc — plus, for numbered steps, the measured
        // label box — to sit inside the real viewport; anything partially or
        // fully outside falls through to the edge-pinned arrow + bearing label.
        const lStepLbl = '🏮 ' + (ev0.stage + 1);
        const lMkR = isChest ? 9 : 16 + pulse * 6;
        let onScreen = !!sp;
        if (onScreen) {
          const lInset = 4;
          onScreen = sp.x - lMkR >= lInset && sp.x + lMkR <= W - lInset &&
            sp.y - lMkR >= lInset && sp.y + lMkR <= H - lInset;
          if (onScreen && !isChest) {
            ctx.font = '700 12px Georgia, serif';
            const lMetrics = ctx.measureText ? ctx.measureText(lStepLbl) : null;
            const lW = (lMetrics && typeof lMetrics.width === 'number' ? lMetrics.width : 0) + 4; // + outline slack
            const lTop = sp.y - 26 - 12; // 12px ascent above the baseline
            const lBot = sp.y - 26 + 4;  // 12px descent below the baseline
            onScreen = sp.x - lW / 2 >= lInset && sp.x + lW / 2 <= W - lInset &&
              lTop >= lInset && lBot <= H - lInset;
          }
        }
        if (onScreen) {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, isChest ? 9 : 16 + pulse * 6, 0, TAU);
          ctx.fillStyle = isChest ? 'rgba(255, 217, 102, 0.9)'
            : 'rgba(' + lc + ', ' + (0.16 + pulse * 0.12).toFixed(3) + ')';
          ctx.fill();
          if (!isChest) {
            ctx.strokeStyle = lcHot;
            ctx.lineWidth = 2.4;
            ctx.stroke();
            ctx.font = '700 12px Georgia, serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#d8ffe4';
            ctx.strokeStyle = 'rgba(8, 20, 12, 0.85)';
            ctx.lineWidth = 3;
            const wLbl = '🏮 ' + (ev0.stage + 1);
            const wMet = ctx.measureText ? ctx.measureText(wLbl) : null;
            const wHalf = (wMet && typeof wMet.width === 'number' ? wMet.width : 24) / 2 + 4;
            const wSlot = labelSlot(sp.x, sp.y - 26, wHalf, [
              [sp.x, sp.y - 26], [sp.x, sp.y + 40], [sp.x, sp.y - 48], [sp.x, sp.y + 58],
              [sp.x - lMkR - wHalf - 4, sp.y + 5], [sp.x + lMkR + wHalf + 4, sp.y + 5],
            ], 40);
            ctx.strokeText(wLbl, wSlot[0], wSlot[1]);
            ctx.fillText(wLbl, wSlot[0], wSlot[1]);
          }
        } else {
          // Off-screen current step: edge-pinned arrow + bearing/step label.
          const px = state.player ? state.player.x : (cam ? cam.x : lp.x);
          const py = state.player ? state.player.y : (cam ? cam.y : lp.y);
          const ang = Math.atan2(lp.y - py, lp.x - px);
          const dist = Math.round(Math.hypot(lp.x - px, lp.y - py));
          const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
          const bearing = dirs[Math.round((((ang % TAU) + TAU) % TAU) / (TAU / 8)) % 8];
          let dirX, dirY;
          if (sp) {
            const cdx = sp.x - W / 2, cdy = sp.y - H / 2;
            const mlen = Math.hypot(cdx, cdy) || 1;
            dirX = cdx / mlen; dirY = cdy / mlen;
          } else { dirX = Math.cos(ang); dirY = Math.sin(ang); }
          const mX = 56, mY = 52;
          const scale = Math.max(Math.abs(dirX) / (W / 2 - mX), Math.abs(dirY) / (H / 2 - mY)) || 1;
          const ix0 = U.clamp(W / 2 + dirX / scale, mX, W - mX);
          const iy0 = U.clamp(H / 2 + dirY / scale, mY, H - mY);
          // Keep the pinned arrow visible too: slide along the same edge band
          // until no DOM HUD button/panel covers it (dock sits bottom-right).
          let ix = ix0, iy = iy0;
          {
            const abox = hudOccluderBoxes();
            const acands = [
              [ix0, iy0],
              [ix0, iy0 + (dirY >= 0 ? -26 : 30)],
              [U.clamp(ix0 - 150, 20, W - 20), iy0],
              [U.clamp(ix0 + 150, 20, W - 20), iy0],
              [ix0, U.clamp(iy0 + (dirY >= 0 ? 40 : -40), 12, H - 10)],
              [W / 2, iy0], [ix0, iy0],
            ];
            for (let ci = 0; ci < acands.length; ci++) {
              const cx = U.clamp(acands[ci][0], 20, W - 20);
              const cy = U.clamp(acands[ci][1], 12, H - 10);
              let hit = false;
              for (let bi = 0; bi < abox.length; bi++) {
                const b = abox[bi];
                if (cx + 8 > b.x && cx - 8 < b.x + b.w && cy + 8 > b.y && cy - 8 < b.y + b.h) { hit = true; break; }
              }
              if (!hit) { ix = cx; iy = cy; break; }
            }
          }
          ctx.save();
          ctx.translate(ix, iy);
          ctx.rotate(Math.atan2(dirY, dirX));
          ctx.beginPath();
          ctx.moveTo(15, 0); ctx.lineTo(-7, -9); ctx.lineTo(-7, 9); ctx.closePath();
          ctx.fillStyle = isChest ? 'rgba(255, 217, 102, 0.95)' : 'rgba(' + lc + ', 0.92)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(8, 20, 12, 0.85)';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
          const lbl = '🏮 ' + (isChest ? 'Cache' : (ev0.stage + 1)) + ' · ' + bearing + ' ' + dist + 'm';
          ctx.font = '700 12px Georgia, serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#d8ffe4';
          ctx.strokeStyle = 'rgba(8, 20, 12, 0.85)';
          ctx.lineWidth = 3;
          // Readable slot: prefer the pinned side, flip away from the anchor or
          // slide to a free viewport band when the DOM HUD would cover it.
          const lMet = ctx.measureText ? ctx.measureText(lbl) : null;
          const halfW = (lMet && typeof lMet.width === 'number' ? lMet.width : 90) / 2 + 4;
          const aSlot = labelSlot(ix, iy + (dirY >= 0 ? 24 : -16), halfW, [
            [ix, iy + (dirY >= 0 ? 24 : -16)],
            [ix, iy + (dirY >= 0 ? -22 : 30)],
            [ix, H - 12], [ix, 24],
            [W / 2, H - 12], [W / 2, 24],
          ], 70);
          const lx = aSlot[0], ly = aSlot[1];
          ctx.strokeText(lbl, lx, ly);
          ctx.fillText(lbl, lx, ly);
        }
      }
    }

    // 3. Active World Event ring (Cursed Zone or Meteor)
    const ev = state.activeEvent;
    if (ev && (ev.type === 'cursed_zone' || ev.type === 'meteor')) {
      const pt = proj(ev.x, ev.y, 8);
      if (pt) {
        // screenAt reuses its output when projecting the edge.
        const centerX = pt.x, centerY = pt.y;
        const edge = proj(ev.x + ev.radius, ev.y, 8);
        const rx = edge ? Math.max(24, Math.abs(edge.x - centerX)) : ev.radius * zoom;
        const ry = rx * 0.48;
        ctx.strokeStyle = ev.type === 'cursed_zone' ? 'rgba(194, 120, 255, 0.72)' : 'rgba(255, 190, 77, 0.78)';
        ctx.lineWidth = 3;
        ctx.setLineDash(ev.type === 'cursed_zone' ? [10, 8] : []);
        ctx.beginPath();
        ctx.ellipse(centerX, centerY, rx, ry, 0, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // 3b. Aurora Northlight Prism — optional side marker of the real meteor
    // cache. Shown only for the genuine, verified prism point of the live
    // event; never a fake beacon (placement requires legal geometry plus a
    // clear route for at least one originally-drawn ordinary patrol actor).
    const pev = state.activeEvent;
    if (pev && pev.type === 'meteor' && pev.prism && state.world && !state.world.isDungeon) {
      const pp = proj(pev.prism.x, pev.prism.y, 10);
      if (pp && pp.x > -80 && pp.x < W + 80 && pp.y > -80 && pp.y < H + 80) {
        const pulse = 0.6 + 0.4 * Math.sin(time * 3.4);
        ctx.strokeStyle = 'rgba(141, 255, 176, ' + (0.55 + 0.3 * pulse).toFixed(3) + ')';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(pp.x, pp.y + 6, 20 + pulse * 5, 9 + pulse * 2.4, 0, 0, TAU);
        ctx.stroke();
        const top = proj(pev.prism.x, pev.prism.y, 58 + Math.sin(time * 2.2) * 5);
        if (top) {
          ctx.fillStyle = '#8dffb0';
          ctx.beginPath();
          ctx.moveTo(top.x, top.y - 11);
          ctx.lineTo(top.x + 7, top.y);
          ctx.lineTo(top.x, top.y + 11);
          ctx.lineTo(top.x - 7, top.y);
          ctx.closePath();
          ctx.fill();
          ctx.font = '700 11px Georgia, serif';
          ctx.textAlign = 'center';
          ctx.strokeStyle = 'rgba(8, 14, 10, 0.9)';
          ctx.lineWidth = 3;
          ctx.strokeText('◆ Northlight Prism', top.x, top.y - 17);
          ctx.fillText('◆ Northlight Prism', top.x, top.y - 17);
        }
        if (prismDiv && prismDiv.ev === pev) {
          if (prismDiv.phase === 'channeling') {
            const frac = U.clamp(prismDiv.channelT / PRISM_CHANNEL, 0, 1);
            const rem = Math.max(0, PRISM_CHANNEL - prismDiv.channelT);
            ctx.strokeStyle = 'rgba(12, 16, 28, 0.7)';
            ctx.lineWidth = 5;
            ctx.beginPath(); ctx.arc(pp.x, pp.y, 26, 0, TAU); ctx.stroke();
            ctx.strokeStyle = '#8dffb0';
            ctx.lineWidth = 3.2;
            ctx.beginPath(); ctx.arc(pp.x, pp.y, 26, -Math.PI / 2, -Math.PI / 2 + frac * TAU); ctx.stroke();
            ctx.font = '700 12px Georgia, serif';
            ctx.textAlign = 'center';
            ctx.strokeStyle = 'rgba(8, 14, 10, 0.9)';
            ctx.lineWidth = 3;
            const msg = 'Attuning Northlight Prism… ' + rem.toFixed(1) + 's';
            ctx.strokeText(msg, pp.x, pp.y - 36);
            ctx.fillText(msg, pp.x, pp.y - 36);
          } else if (prismDiv.phase === 'diverting') {
            ctx.font = '700 11px Georgia, serif';
            ctx.textAlign = 'center';
            ctx.strokeStyle = 'rgba(8, 14, 10, 0.9)';
            ctx.lineWidth = 3;
            const msg = 'Prism attuned — patrol diverted ' + Math.max(0, Math.ceil(prismDiv.windowT)) + 's';
            ctx.strokeText(msg, pp.x, pp.y - 36);
            ctx.fillText(msg, pp.x, pp.y - 36);
          }
        }
      }
    }

    // 4. Teleport channel progress ring on player
    if (state.teleChannel && state.player) {
      const ch = state.teleChannel;
      const pt = proj(state.player.x, state.player.y, 44);
      if (pt) {
        const frac = U.clamp(ch.t / ch.dur, 0, 1);
        ctx.strokeStyle = 'rgba(12, 16, 28, 0.7)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 24, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = ch.color;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 24, -Math.PI / 2, -Math.PI / 2 + frac * TAU);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Minimap & Full World Map overlay (events, shrines, nearby rare spawns)
  function drawMapOverlay(c, x0, y0, s, time, isFullMap, opts) {
    if (!state.active || (state.world && state.world.isDungeon)) return;
    const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 4.2);
    c.save();

    // 1. Fixed Teleport Shrines (cyan diamonds)
    for (let i = 0; i < state.shrines.length; i++) {
      const sh = state.shrines[i];
      const unlocked = isShrineUnlocked(sh.id);
      if (!unlocked && !isFullMap) continue;
      const sx = x0 + sh.x * s;
      const sy = y0 + sh.y * s;
      const r = isFullMap ? 6.5 : 4.2;
      c.fillStyle = unlocked ? sh.color : 'rgba(170, 185, 200, 0.65)';
      c.strokeStyle = 'rgba(8, 12, 22, 0.9)';
      c.lineWidth = 1.3;
      c.beginPath();
      c.moveTo(sx, sy - r);
      c.lineTo(sx + r * 0.85, sy);
      c.lineTo(sx, sy + r);
      c.lineTo(sx - r * 0.85, sy);
      c.closePath();
      c.fill();
      c.stroke();
      if (isFullMap && unlocked) {
        c.font = '700 10px Georgia, serif';
        c.textAlign = 'center';
        c.fillStyle = '#dff6ff';
        c.strokeStyle = 'rgba(8, 10, 16, 0.88)';
        c.lineWidth = 2.6;
        if (opts && opts.placeLabel && opts.occupied && opts.mapRect) {
          opts.placeLabel(c, sx, sy, r, sh.short + ' Waystone', '#dff6ff', 10, opts.mapRect, opts.occupied, { labelGap: 4.5, labelPadX: 5, labelPadY: 2.4, pillR: 3, pillBg: 'rgba(18,12,6,0.84)', pillStroke: 'rgba(143,123,85,0.55)', pillLine: 1 }, false, 24);
        } else {
          c.strokeText(sh.short + ' Waystone', sx, sy - r - 4);
          c.fillText(sh.short + ' Waystone', sx, sy - r - 4);
        }
      }
    }

    // 2. Nearby discovered rare spawns (golden sparkle, only once close)
    for (let i = 0; i < state.rareSpawns.length; i++) {
      const rs = state.rareSpawns[i];
      if (rs.used || !rs.revealed) continue;
      const sx = x0 + rs.x * s;
      const sy = y0 + rs.y * s;
      const r = (isFullMap ? 6 : 4) + pulse * 1.4;
      c.fillStyle = rs.color;
      c.strokeStyle = 'rgba(20, 10, 0, 0.9)';
      c.lineWidth = 1.2;
      c.beginPath();
      c.arc(sx, sy, r * 0.72, 0, TAU);
      c.fill();
      c.stroke();
    }

    // 3. Active World Event (always visible on minimap & world map!)
    const ev = state.activeEvent;
    if (ev) {
      const ex = x0 + ev.x * s;
      const ey = y0 + ev.y * s;
      if (ev.type === 'cursed_zone') {
        const er = Math.max(8, ev.radius * s);
        c.fillStyle = 'rgba(170, 72, 255, ' + (0.18 + pulse * 0.10).toFixed(3) + ')';
        c.strokeStyle = '#d494ff';
        c.lineWidth = isFullMap ? 2.4 : 1.6;
        c.beginPath();
        c.arc(ex, ey, er, 0, TAU);
        c.fill();
        c.stroke();
      } else {
        if (ev.type === 'veil_lanterns' && ev.points && !ev.chest && ev.stage < ev.points.length) {
          // Star-chart lantern compass: the map reveals ONLY the current
          // lantern step — past and future procession points stay hidden so
          // the route keeps its suspense (the stage ring already pins here).
          const mx = x0 + ev.points[ev.stage].x * s;
          const my = y0 + ev.points[ev.stage].y * s;
          c.beginPath();
          c.arc(mx, my, (isFullMap ? 6 : 4) + pulse * 2, 0, TAU);
          c.fillStyle = ev.color;
          c.fill();
        }
        const er = (isFullMap ? 10 : 6.5) + pulse * 3;
        c.strokeStyle = ev.color;
        c.lineWidth = isFullMap ? 2.4 : 1.8;
        c.beginPath();
        c.arc(ex, ey, er, 0, TAU);
        c.stroke();
        c.fillStyle = ev.color;
        c.beginPath();
        c.arc(ex, ey, isFullMap ? 5.5 : 3.6, 0, TAU);
        c.fill();
      }
      if (isFullMap) {
        c.font = '700 11px Georgia, serif';
        c.textAlign = 'center';
        c.fillStyle = ev.color;
        c.strokeStyle = 'rgba(8, 5, 12, 0.92)';
        c.lineWidth = 3;
        const tag = ev.type === 'meteor' ? '★ ' + ev.title : (ev.type === 'world_boss' ? '☠ ' + ev.title : (ev.type === 'veil_lanterns' ? '🏮 ' + ev.title : (ev.variant === 'rainveil' ? '☣ Rainveil Curse' : '☣ ' + ev.title)));
        if (opts && opts.placeLabel && opts.occupied && opts.mapRect) {
          opts.placeLabel(c, ex, ey, 10, tag, ev.color, 10.5, opts.mapRect, opts.occupied, { labelGap: 4.5, labelPadX: 5, labelPadY: 2.4, pillR: 3, pillBg: 'rgba(18,12,6,0.84)', pillStroke: 'rgba(143,123,85,0.55)', pillLine: 1 }, false, 40);
        } else {
          c.strokeText(tag, ex, ey - 14);
          c.fillText(tag, ex, ey - 14);
        }
        // Roadmap #13: name BOTH real route choices of a Rainveil window —
        // the risk core inside the hazard and the safe road point beyond it.
        // Point-only truth: no authored detour road is claimed between them.
        if (ev.variant === 'rainveil' && ev.route && ev.route.risk && ev.route.safe &&
            curseWorlds.get(ev) === state.world) {
          const rwx = x0 + ev.route.risk.x * s, rwy = y0 + ev.route.risk.y * s;
          const swx = x0 + ev.route.safe.x * s, swy = y0 + ev.route.safe.y * s;
          c.font = '700 10px Georgia, serif';
          c.textAlign = 'center';
          c.strokeStyle = 'rgba(8, 5, 12, 0.92)';
          c.lineWidth = 3;
          c.fillStyle = '#ffb3c6';
          c.strokeText('☠ RISK', rwx, rwy - 12);
          c.fillText('☠ RISK', rwx, rwy - 12);
          c.fillStyle = '#9dffc4';
          c.strokeText('SAFE ROAD POINT', swx, swy - 12);
          c.fillText('SAFE ROAD POINT', swx, swy - 12);
        }
      }
      // 35aurora: the optional Northlight Prism side point of a real meteor
      // cache — shown only while the verified prism exists. The dashed spur
      // is the actual verified clear route between cache and prism.
      if (ev.prism) {
        const px = x0 + ev.prism.x * s;
        const py = y0 + ev.prism.y * s;
        c.strokeStyle = 'rgba(141, 255, 176, 0.5)';
        c.lineWidth = 1.4;
        c.setLineDash([5, 5]);
        c.beginPath();
        c.moveTo(ex, ey);
        c.lineTo(px, py);
        c.stroke();
        c.setLineDash([]);
        const pr = (isFullMap ? 6 : 4.5);
        c.fillStyle = '#8dffb0';
        c.strokeStyle = 'rgba(10, 20, 12, 0.9)';
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(px, py - pr);
        c.lineTo(px + pr, py);
        c.lineTo(px, py + pr);
        c.lineTo(px - pr, py);
        c.closePath();
        c.fill();
        c.stroke();
        if (isFullMap) {
          const tag = '◆ Northlight Prism';
          c.font = '700 11px Georgia, serif';
          c.textAlign = 'center';
          c.fillStyle = '#8dffb0';
          c.strokeStyle = 'rgba(8, 5, 12, 0.92)';
          c.lineWidth = 3;
          if (opts && opts.placeLabel && opts.occupied && opts.mapRect) {
            opts.placeLabel(c, px, py, 10, tag, '#8dffb0', 10.5, opts.mapRect, opts.occupied, { labelGap: 4.5, labelPadX: 5, labelPadY: 2.4, pillR: 3, pillBg: 'rgba(6,18,10,0.84)', pillStroke: 'rgba(123,205,145,0.55)', pillLine: 1 }, false, 40);
          } else {
            c.strokeText(tag, px, py - 12);
            c.fillText(tag, px, py - 12);
          }
        }
      }
    }

    c.restore();
  }

  // Expose public API
  let regionCache=new WeakMap();
  function regionSwap(ctx){
    // 35aurora: a prism diversion belongs to its own realm — leaving restores
    // the exact original patrol targets and retires the one-shot opportunity.
    if (prismDiv && ctx && ctx.world !== prismDiv.world) endPrismDiversion();
    if(state.world)regionCache.set(state.world,{shrines:state.shrines,rareSpawns:state.rareSpawns,activeEvent:state.activeEvent});
    const old=regionCache.get(ctx.world);
    Object.assign(state,{world:ctx.world,player:ctx.player,combat:ctx.combat,lootSys:ctx.lootSys,raid:ctx.raid,
      nearShrine:null,teleChannel:null,inCursedZone:false,curseTick:0});
    if (state.active && ctx.raid === pactRaid && !state.obeliskPact) {
      state.obeliskPact = buildObeliskPact(ctx.world);
    }
    if(old)Object.assign(state,old);
    else {state.shrines=[];state.rareSpawns=[];state.activeEvent=null;
      if(!ctx.world.continentProfile){buildShrines(ctx.world);buildRareSpawns(ctx.world,ctx.combat,ctx.lootSys);}
    }
    // A cached lantern trail is re-bound to the shared raid clock on re-entry:
    // a short round trip keeps its identity and stage but shows the true
    // remaining time, and a stale uncompleted trail expires before any marker
    // is exposed or accepted again. Published chests/rewards are untouched.
    if (state.activeEvent && state.activeEvent.type === 'veil_lanterns') {
      if (lanternTrailElapsed(state.activeEvent) >= state.activeEvent.duration) {
        expireLanternTrail(state.activeEvent);
      } else {
        state.activeEvent.timer = lanternTrailElapsed(state.activeEvent);
      }
    }
    // Time, weather schedule and event count are raid-global, not reset.
    state.biomeId=biomeAtPlayer(state.world,state.player);
    state.prevWeather=state.weather;
    state.weather=state.biomeWeathers[state.biomeId]||'clear';state.weatherBlend=0;
    updateShrinePrompt();computeEnvironment();updateHudBadge();
  }
  function beginRegionRaid(ctx){regionCache=new WeakMap();startRaid(ctx);}
  RS.WorldLife = {
    regionSwap,beginRegionRaid,
    SHRINES: SHRINES,
    startRaid: startRaid,
    stopRaid: stopRaid,
    update: update,
    getEnvironment: function () { return state.env; },
    getNightFactor: function () { return state.nightFactor; },
    getPhase: function () { return state.phase; },
    getWeather: function () { return state.weather; },
    isNight: function () { return state.phase === 'night'; },
    getActiveEvent: function () { return state.activeEvent; },
    getShrines: function () { return state.shrines; },
    getObeliskPact: getObeliskPact,
    chooseObeliskPact: chooseObeliskPact,
    getSirenCrosswindGuard: getSirenCrosswindGuard,
    captureSirenChartProof: captureSirenChartProof,
    getSirenChartProof: getSirenChartProof,
    isShrineUnlocked: isShrineUnlocked,
    isSpawnUnlocked: isSpawnUnlocked,
    spawnUnlockHint: spawnUnlockHint,
    useTeleportTab: useTeleportTab,
    teleportToShrine: teleportToShrine,
    isTeleporting: function () { return !!state.teleChannel; },
    getEnemyDamageMul: getEnemyDamageMul,
    getEnemySpeedMul: getEnemySpeedMul,
    getEnemySightMul: getEnemySightMul,
    getLootBonus: getLootBonus,
    pickWeatherEnemySwap: pickWeatherEnemySwap,
    drawWeatherOverlay: drawWeatherOverlay,
    drawWorldMarkers: drawWorldMarkers,
    drawMapOverlay: drawMapOverlay,
    showBanner: showBanner,
    triggerEventNow: triggerWorldEvent, // useful for testing/debugging
  };
})();

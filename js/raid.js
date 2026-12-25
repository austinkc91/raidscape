// Raidscape — raid session state: timer, extraction progress, objectives,
// dynamic world encounters and outcome.
(function () {
  const RS = window.RS = window.RS || {};
  const CFG = RS.CFG;
  // The deployment's loot system follows setWorld on regional crossings.
  // Keep the back-reference out of the raid ledger.
  const expeditionLoot = new WeakMap();
  const U = RS.U || {
    mulberry32: function (a) {
      return function () {
        a |= 0; a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
  };

  // Original bounty roll determines the relic everywhere and the persona
  // in regions without a director pattern.
  const BOUNTY_NAMES = [
    { name: 'Vex the Ashblade', kind: 'raider', title: 'Ashblade', relic: { id: 'rune_fire', count: 2 } },
    { name: 'Grimjaw Ironhide', kind: 'goblin', title: 'Ironhide', relic: { id: 'ore', count: 1 } },
    { name: 'Morvath the Fen-Stalker', kind: 'wraith', title: 'Fen-Stalker', relic: { id: 'herb', count: 2 } },
    { name: 'Kaelen Frostbane', kind: 'cultist', title: 'Frostbane', relic: { id: 'rune_frost', count: 2 } },
    { name: 'Sable the Reaver', kind: 'skeleton', title: 'Reaver', relic: { id: 'ether', count: 2 } },
  ];

  // ---- Roadmap #12: seeded rotation of real regional encounters ----
  // Staged continent regions rotate caravan guardian composition and bounty
  // identity per run seed through the standalone Adventure Director module
  // (index.html loads it before this file), drawing every roaming actor from
  // the region's own authored native catalog. Native legacy regions have no
  // catalog entry and keep the original generic encounters untouched.
  // Selection is a pure function of (regionId, seed): no placement RNG is
  // consumed, so fixed seeds always reproduce exact encounters and the
  // encounter counts / reward budgets never change. The fallback below
  // mirrors RS.AdventureDirector.patternFor exactly for contexts where the
  // module is not loaded; parity is asserted by the task fixtures.
  const REGIONAL_PATTERNS = [
    { id: 'packed-pair', slots: [0, 0, 1] },
    { id: 'mixed-patrol', slots: [0, 1, 2] },
    { id: 'heavy-flank', slots: [1, 1, 2] },
    { id: 'vanguard-pair', slots: [2, 2, 0] },
  ];
  const REGIONAL_EXTRA_PERSONAS = {
    spider: { name: 'Selka the Web-Mother', title: 'Web-Mother' },
    golem: { name: 'Torvak the Stone-Breaker', title: 'Stone-Breaker' },
    zombie: { name: 'Mourn the Grave-Tiller', title: 'Grave-Tiller' },
  };
  function fallbackRegionalPattern(regionId, seed) {
    let roster = null;
    if (regionId && RS.ContinentProgression && typeof RS.ContinentProgression.encounterDefs === 'function') {
      try {
        const defs = RS.ContinentProgression.encounterDefs(regionId);
        roster = defs && Array.isArray(defs.roster) ? defs.roster : null;
      } catch (e) { roster = null; }
    }
    if (!roster || roster.length < 2) return null;
    const s = ((seed >>> 0) || 1) >>> 0;
    const pat = REGIONAL_PATTERNS[s % REGIONAL_PATTERNS.length];
    const guardKinds = pat.slots.map((i) => roster[i % roster.length]);
    const bountyKind = roster[(s + 1) % roster.length];
    return {
      regionId: String(regionId), seed: s, patternId: pat.id,
      guardKinds: guardKinds, bountyKind: bountyKind,
      bountyPersona: REGIONAL_EXTRA_PERSONAS[bountyKind] || null,
    };
  }
  function encounterPatternFor(regionId, seed) {
    if (!regionId) return null;
    if (RS.AdventureDirector && typeof RS.AdventureDirector.patternFor === 'function') {
      const p = RS.AdventureDirector.patternFor(regionId, seed);
      if (p) return p;
    }
    return fallbackRegionalPattern(regionId, seed);
  }
  function bountyPersonaFor(pattern) {
    for (let i = 0; i < BOUNTY_NAMES.length; i++) {
      if (BOUNTY_NAMES[i].kind === pattern.bountyKind) return BOUNTY_NAMES[i];
    }
    if (pattern.bountyPersona) {
      return Object.assign({ kind: pattern.bountyKind }, pattern.bountyPersona);
    }
    return { kind: pattern.bountyKind, name: 'Wandering ' + pattern.bountyKind + ' Champion', title: 'Champion' };
  }

  // Elemental shrine trials: a Cursed Shrine takes on the identity of the
  // land it stands in — Cinder in the ash/ember Foundry, Rime in the
  // frost/crypt depths, Briar in the verdant mire. Where the land holds no
  // matching element (open Isle, shore, ruin), the original curse stands.
  // kinds is the wave-1 roster; finalKinds is the authored final-wave
  // roster (one elite + two natives of the same theme). The Cursed Shrine
  // keeps its original final trio unchanged.
  const SHRINE_THEMES = {
    cinder: { name: 'Cinder Shrine', kinds: ['goblin', 'cultist', 'golem'], finalKinds: ['golem', 'cultist', 'goblin'] },
    rime: { name: 'Rime Shrine', kinds: ['skeleton', 'wraith', 'cultist'], finalKinds: ['wraith', 'cultist', 'skeleton'] },
    briar: { name: 'Briar Shrine', kinds: ['spider', 'zombie', 'cultist'], finalKinds: ['spider', 'cultist', 'zombie'] },
    cursed: { name: 'Cursed Shrine', kinds: ['skeleton', 'cultist', 'wraith'], finalKinds: ['cultist', 'wraith', 'golem'] },
  };

  function shrineThemeFor(world, x, y) {
    const rid = (world && world.region && world.region.id) || 'isle';
    // Continent worlds register their profile under the region id (e.g.
    // 'frost'/'ash'/'verdant'/'sable'), so honour both the region id and the
    // compiled continent profile id for the exact elemental mapping.
    const pid = (world && world.continentProfile && world.continentProfile.id) || rid;
    if (rid === 'foundry' || pid === 'ash') return SHRINE_THEMES.cinder; // ash & ember
    if (rid === 'crypts' || pid === 'frost') return SHRINE_THEMES.rime;    // frost & crypt
    let bid = null;
    try {
      if (world && typeof world.biomeAt === 'function') {
        const b = world.biomeAt(x, y);
        bid = b ? (b.id || b) : null;
      }
    } catch (e) { /* biome lookup is best-effort */ }
    if (!bid && RS.Biomes && typeof RS.Biomes.at === 'function') {
      try {
        const b = RS.Biomes.at(x, y);
        bid = b ? (b.id || b) : null;
      } catch (e) { /* best-effort */ }
    }
    if (pid === 'verdant' || pid === 'sable' || bid === 'mirebog' || bid === 'pines') {
      return SHRINE_THEMES.briar; // verdant woodland / Sablefen mire / marsh / forest
    }
    return SHRINE_THEMES.cursed; // ordinary fallback (Isle and unmapped worlds)
  }

  function findOpenSpotNear(world, cx, cy, minR, maxR, rng) {
    const TAU = Math.PI * 2;
    for (let tries = 0; tries < 90; tries++) {
      const r = minR + rng() * Math.max(40, maxR - minR);
      const a = rng() * TAU;
      const x = Math.max(420, Math.min((world.w || 24000) - 420, cx + Math.cos(a) * r));
      const y = Math.max(420, Math.min((world.h || 16000) - 420, cy + Math.sin(a) * r));
      if (world.isBlocked && world.isBlocked(x, y, 48)) continue;
      if (world.campfireAt && world.campfireAt(x, y, 160)) continue;
      return { x: x, y: y };
    }
    return {
      x: Math.max(420, Math.min((world.w || 24000) - 420, cx)),
      y: Math.max(420, Math.min((world.h || 16000) - 420, cy)),
    };
  }

  function makeEncounterContainer(world, opts) {
    const c = {
      id: opts.id,
      type: opts.type || 'locker',
      name: opts.name || 'Vault Coffer',
      icon: opts.icon || 'locker',
      x: opts.x, y: opts.y,
      w: opts.w || 38, h: opts.h || 42, r: opts.r || 24,
      solid: opts.solid !== false,
      seed: opts.seed || ((Math.floor(Math.random() * 1e9)) >>> 0),
      tier: opts.tier || 3,
      bonus: opts.bonus || null,
      regionId: (world.region && world.region.id) || 'isle',
      zoneId: null, zoneName: null, extraRolls: opts.extraRolls || 2,
      state: 'closed',
      items: opts.items || null,
      locked: !!opts.locked, lockedDenyT: 0,
      searchTime: opts.searchTime || 1.0, searchT: 0, popT: 1,
      breakable: false, broken: false,
      encounterId: opts.encounterId || null,
      cursedShrine: !!opts.cursedShrine,
      shrineActivated: false,
      caravanChest: !!opts.caravanChest,
      verb: opts.verb || null,
    };
    if (!c.items && !c.cursedShrine && RS.Loot && RS.Loot.rollContainer) {
      c.items = RS.Loot.rollContainer(c);
    }
    if (opts.guaranteedItems && opts.guaranteedItems.length) {
      c.items = c.items || [];
      for (let i = 0; i < opts.guaranteedItems.length; i++) {
        c.items.push({ id: opts.guaranteedItems[i].id, count: opts.guaranteedItems[i].count });
      }
    }
    return c;
  }

  // ---- P-STORMFANG: optional coastal Cursed Shrine side venue ----
  // Deterministic, RNG-free venue search for real outdoor Storm worlds that
  // hold the exact registered 'storm-siren-salt-lantern-fork' transit route.
  // Fail-closed everywhere: missing geometry, wrong context, any disqualified
  // candidate or theme/tier drift keeps the original ordinary shrine spot,
  // every native draw, stat, reward and objective byte-identical. No new RNG
  // streams, actors or loot are ever introduced.

  // Mirrors the fixture-style corridor probe: sample the segment at <=10u
  // steps and require body clearance r the whole way.
  function segClearR(world, ax, ay, bx, by, r) {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 10);
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(1, n);
      if (world.isBlocked(ax + (bx - ax) * t, ay + (by - ay) * t, r)) return false;
    }
    return true;
  }

  // Resolve the *existing* authored fork exactly: unique registered record in
  // both the profile and the resolved world, exact junction/leg geometry and
  // both legs mounted as real roads. Never edits shared route geometry.
  function stormForkLegs(world) {
    if (!world || world.isDungeon || !world.region || world.region.id !== 'storm') return null;
    const R = typeof RS !== 'undefined' ? RS : null;
    const runtime = R && R.ContinentRuntime;
    if (!runtime || typeof runtime.localDistanceToPath !== 'function' || typeof runtime.getProfile !== 'function') return null;
    const profile = world.continentProfile;
    if (!profile || profile !== runtime.getProfile('storm') || profile !== world.region.continentProfile) return null;
    const unique = (items, id) => {
      const m = Array.isArray(items) && items.filter(it => it && it.id === id);
      return m && m.length === 1 ? m[0] : null;
    };
    const authored = unique(profile.transitRoutes, 'storm-siren-salt-lantern-fork');
    const fork = authored && unique(world.transitRoutes, authored.id);
    if (!fork || authored.fromLandmarkId !== 'storm-landmark' || authored.destinationPlaceId !== 'storm-extract' ||
        fork.fromLandmarkId !== authored.fromLandmarkId || fork.destinationPlaceId !== authored.destinationPlaceId) return null;
    const point = q => Array.isArray(q) && q.length === 2 && Number.isFinite(q[0]) && Number.isFinite(q[1]);
    const same = (a, b) => point(a) && point(b) && a[0] === b[0] && a[1] === b[1];
    const path = pts => Array.isArray(pts) && pts.length >= 2 && Array.from(pts).every(point);
    if (!same(fork.junction, authored.junction)) return null;
    const exposed = fork.exposed && fork.exposed.points;
    const sheltered = fork.sheltered && fork.sheltered.points;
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

    return { runtime, exposed, sheltered };
  }

  // First deterministic legal coastal side venue along the exposed leg:
  // 3500-6500u from the junction, 220-470u off the exposed road, >=1000u from
  // the sheltered leg, radius-170 body clear, no campfire, connected approach,
  // and the *same* shrine theme/tier identity as the original spot.
  function stormCoastalShrineVenue(world, combat, lootSys, enc, others) {
    const geo = stormForkLegs(world);
    if (!geo) return null;
    const dExposed = (x, y) => geo.runtime.localDistanceToPath([geo.exposed], x, y);
    const dShelter = (x, y) => geo.runtime.localDistanceToPath([geo.sheltered], x, y);
    // Already-near ordinary spots stay untouched (protected control path).
    if (dExposed(enc.x, enc.y) <= 550) return null;
    const origTheme = shrineThemeFor(world, enc.x, enc.y);
    const pts = geo.exposed;
    const dists = [300, 260, 340, 230, 400, 460];
    for (let i = 1; i < pts.length - 1; i++) {
      const v = pts[i];
      if (Math.hypot(v[0] - pts[0][0], v[1] - pts[0][1]) < 3500 || Math.hypot(v[0] - pts[0][0], v[1] - pts[0][1]) > 6500) continue;
      const a = pts[i - 1], b = pts[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (!len) continue;
      const nx = -dy / len, ny = dx / len;
      for (let s = 0; s < 2; s++) {
        const side = s === 0 ? 1 : -1;
        for (let k = 0; k < dists.length; k++) {
          const d = dists[k];
          const cx = v[0] + nx * d * side, cy = v[1] + ny * d * side;
          if (cx < 400 || cy < 400 || cx > (world.w || 24000) - 400 || cy > (world.h || 16000) - 400) continue;
          const ex = dExposed(cx, cy);
          if (ex < 220 || ex > 470) continue;
          if (dShelter(cx, cy) < 1000) continue;
          if (world.isBlocked(cx, cy, 170)) continue;
          if (world.campfireAt && world.campfireAt(cx, cy, 180)) continue;
          if (!segClearR(world, v[0], v[1], cx, cy, 25)) continue;
          if (Math.hypot(cx - v[0], cy - v[1]) > 550) continue;
          let clash = false;
          for (let o = 0; o < others.length && !clash; o++) {
            if (others[o] && Math.hypot(cx - others[o].x, cy - others[o].y) < 850) clash = true;
          }
          if (clash) continue;
          if (lootSys && Array.isArray(lootSys.containers)) {
            for (let c = 0; c < lootSys.containers.length; c++) {
              const cc = lootSys.containers[c];
              if (cc && Math.hypot(cx - cc.x, cy - cc.y) < 300) { clash = true; break; }
            }
          }
          if (clash) continue;
          if (combat && Array.isArray(combat.camps)) {
            for (let m = 0; m < combat.camps.length; m++) {
              const cp = combat.camps[m];
              if (cp && Math.hypot(cx - cp.x, cy - cp.y) < (cp.radius || 120) + 260) { clash = true; break; }
            }
          }
          if (clash) continue;
          // Identity preservation: the relocated stop must keep the exact
          // native theme name and tier, or the venue is disqualified.
          if (shrineThemeFor(world, cx, cy).name !== origTheme.name) continue;
          const t = Math.max(2, (RS.Biomes && RS.Biomes.tierForPoint) ? RS.Biomes.tierForPoint(cx, cy, world).tier : 2);
          if (t !== enc.tier) continue;
          return { x: cx, y: cy };
        }
      }
    }
    return null;
  }

  // Keep the original roll, then try nearby offsets without drawing again.
  // Check the live terrain even inside the initially clear shrine footprint.
  function shrineSpot(world, enc, spot, radius) {
    const dx = spot.x - enc._originX, dy = spot.y - enc._originY;
    const clear = (x, y) => !world.isBlocked(x, y, Math.max(48, radius)) &&
      !(world.campfireAt && world.campfireAt(x, y, 160)) &&
      segClearR(world, enc.x, enc.y, x, y, radius);
    const x = enc.x + dx, y = enc.y + dy;
    if (clear(x, y)) return { x, y };
    const start = Math.atan2(dy, dx);
    for (const distance of [72, 96, 56]) {
      for (let i = 0; i < 16; i++) {
        const angle = start + i * Math.PI / 8;
        const px = enc.x + distance * Math.cos(angle), py = enc.y + distance * Math.sin(angle);
        if (clear(px, py)) return { x: px, y: py };
      }
    }
    // Only use the shrine center if it still passes the same live checks.
    return clear(enc.x, enc.y) ? { x: enc.x, y: enc.y } : null;
  }

  function relocateShrineFoe(world, enc, en) {
    const r = en.r || 24;
    const home = shrineSpot(world, enc, en, r + 12);
    if (!home) return false;
    en.x = en.homeX = en.lastSeenX = en.windupX = home.x;
    en.y = en.homeY = en.lastSeenY = en.windupY = home.y;
    for (const wp of en.waypoints || []) {
      let x = enc.x + (wp.x - enc._originX), y = enc.y + (wp.y - enc._originY);
      // Home is already clear at patrol radius, including the segment start.
      wp.x = home.x;
      wp.y = home.y;
      for (let i = 0; i < 24; i++) {
        if (!(world.campfireAt && world.campfireAt(x, y, r + 20)) &&
            segClearR(world, home.x, home.y, x, y, r + 12)) {
          wp.x = x;
          wp.y = y;
          break;
        }
        x += (home.x - x) * 0.25;
        y += (home.y - y) * 0.25;
      }
    }
    return true;
  }

  function spawnEncounterEnemy(world, combat, kind, x, y, rng, rank, extra) {
    if (!RS.Enemy || !combat || !combat.enemies) return null;
    const spot = findOpenSpotNear(world, x, y, 24, 110, rng);
    // Waypoint retries depend on enemy radius and terrain. Resolve the original
    // slot on the expedition stream so even obstructed routes keep their rolls.
    // Only the live actor is registered, with the slot's original loot tier.
    function build(actorKind, stream) {
      const actor = new RS.Enemy(actorKind, spot.x, spot.y, stream, world, null, null, null);
      if (rank && actor.promote) actor.promote(rank, null);
      return actor;
    }
    let en = build(kind, rng);
    if (extra && extra.regionalKind && extra.regionalKind !== kind) {
      const local = build(extra.regionalKind, U.mulberry32(extra.actorSeed));
      local.lootTier = en.lootTier;
      en = local;
    }
    if (extra) {
      if (extra.encounterId) en.encounterId = extra.encounterId;
      if (extra.wave) en.encounterWave = extra.wave;
      if (extra.bountyName) {
        en.bountyName = extra.bountyName;
        en.customName = extra.bountyName;
      }
      if (extra.hpMul && extra.hpMul > 1) {
        en.maxHp = Math.round(en.maxHp * extra.hpMul);
        en.hp = en.maxHp;
      }
    }
    if (extra?.shrine?._originX != null && !relocateShrineFoe(world, extra.shrine, en)) return null;
    combat.enemies.push(en);
    return en;
  }

  function Raid(region, modifier) {
    region = region || (RS.Regions ? RS.Regions.get('isle') : null);
    modifier = modifier || (RS.Modifiers ? RS.Modifiers.get('standard') : null);
    this.region = region || null;
    this.modifier = modifier || null;
    const baseDur = region && region.duration ? region.duration : CFG.raidDuration;
    this.duration = Math.round(baseDur * (modifier ? modifier.durationMul : 1));
    this.timeLeft = this.duration;
    this.elapsed = 0;
    this.state = 'active'; // active | extracted | mia | killed
    this.kills = 0;
    this.damageDealt = 0;
    this.outcome = null;
    const zoneSrc = (region && region.zones) || RS.ZONES;
    const duration = this.duration;
    this.zones = zoneSrc.map(function (z) {
      const opensAfter = z.opensAfter || 0;
      const openAt = opensAfter > 0 ? opensAfter * duration : 0;
      return {
        id: z.id, code: z.code, name: z.name,
        x: z.x, y: z.y, radius: z.radius,
        progress: 0, inside: false, _dist: 0, _wasInside: false,
        opensAfter: opensAfter, openAt: openAt, open: openAt <= 0,
      };
    });
    this.activeZone = null; // zone currently extracting (highest progress)
    this.zone = null;       // zone used for a successful extraction
    this._lastLightShown = false;
    this.lastLightRoute = null; // roadmap #21: pinned late-raid push/extract intent
    this.distance = 0;      // world px travelled
    this._px = null;
    this._py = null;

    // 10f9: Purposeful raid objectives, dynamic world encounters & session discoveries.
    this.objectives = [];
    this.objectiveRewards = new Map();
    this.encounters = [];
    this.sessionDiscoveries = [];
    this.pinnedObjectiveId = null;
    this._encRng = U.mulberry32(0x10f9a5);

    // 32: Sovereign Oath — opt-in optional challenge core for the keyed
    // Sovereign Vault raid. Lazily armed by startSovereignOath; the oath is a
    // pure participation ledger and never mints coins, XP, loot or titles.
    this._oath = null;
  }

  // Spawn 3 dynamic overworld encounters (guarded caravan, cursed shrine,
  // roaming elite bounty) and generate 3 trackable raid objectives.
  // Shared generator: target is the live raid for departures, or a fresh
  // regional ledger target (initRegionalExpedition) for staged regions.
  function generateExpedition(target, world, combat, lootSys, seed, regionId, regional) {
    const rng = U.mulberry32((((seed || 1) ^ 0x51f9c23b) >>> 0) || 1);
    target._encRng = rng;
    const sx = (world.spawn && world.spawn.x) || 11900;
    const sy = (world.spawn && world.spawn.y) || 8000;

    // ---- 1. Guarded Treasure Caravan (mid-range from spawn) ----
    const carAngle = rng() * Math.PI * 2;
    const carDist = 2400 + rng() * 2000;
    const carSpot = findOpenSpotNear(
      world,
      Math.max(1200, Math.min((world.w || 24000) - 1200, sx + Math.cos(carAngle) * carDist)),
      Math.max(1200, Math.min((world.h || 16000) - 1200, sy + Math.sin(carAngle) * carDist)),
      60, 260, rng
    );
    // Veilbound cargo choice: the raid seed's own parity selects exactly one
    // of two truthful caravan cargo profiles. Selection consumes no placement
    // RNG, so placement for a given seed is identical across profiles and
    // seed424/seed425 show opposite real cargo. Each cargo stack is a single
    // unit, keeping the guaranteed cargo value bounded by the original 2x ore
    // (76gp): Lantern 58gp, Rune 68gp — an equivalent, never-inflated swap.
    const cargoLantern = (((seed || 1) >>> 0) % 2) === 0;
    const cargo = cargoLantern
      ? {
          encName: 'Guarded Lantern Caravan',
          short: 'Lantern Caravan',
          chestName: 'Lantern Caravan Coffer',
          items: [{ id: 'bandage', count: 1 }, { id: 'herb', count: 1 }],
        }
      : {
          encName: 'Guarded Rune Caravan',
          short: 'Rune Caravan',
          chestName: 'Rune Caravan Coffer',
          items: [{ id: 'ore', count: 1 }, { id: 'rune_fire', count: 1 }],
        };
    const carEnc = {
      id: 'enc_caravan',
      kind: 'caravan',
      name: cargo.encName,
      short: cargo.short,
      x: carSpot.x, y: carSpot.y,
      tier: (RS.Biomes && RS.Biomes.tierForPoint) ? RS.Biomes.tierForPoint(carSpot.x, carSpot.y, world).tier : 2,
      guards: [],
      chest: null,
      guardsCleared: false,
      done: false,
    };
    const regionalPattern = encounterPatternFor(regionId, seed);
    const carKinds = ['raider', 'goblin', 'skeleton'];
    for (let i = 0; i < 3; i++) {
      const k = carKinds[i % carKinds.length];
      const en = spawnEncounterEnemy(world, combat, k, carSpot.x, carSpot.y, rng, i === 0 ? 'elite' : null, {
        encounterId: carEnc.id,
        regionalKind: regionalPattern && regionalPattern.guardKinds[i],
        actorSeed: (seed || 1) ^ (0xca710000 + i),
      });
      if (en) carEnc.guards.push(en);
    }
    if (lootSys && lootSys.containers) {
      const chest = makeEncounterContainer(world, {
        id: 'caravan_coffer_' + ((seed || 1) >>> 0),
        type: 'locker',
        name: cargo.chestName,
        icon: 'locker',
        x: carSpot.x, y: carSpot.y,
        tier: Math.max(3, carEnc.tier + 1),
        extraRolls: 2,
        locked: true,
        encounterId: carEnc.id,
        caravanChest: true,
        guaranteedItems: [
          { id: 'coins', count: 140 + Math.floor(rng() * 120) },
          { id: cargo.items[0].id, count: cargo.items[0].count },
          { id: cargo.items[1].id, count: cargo.items[1].count },
        ],
      });
      lootSys.containers.push(chest);
      carEnc.chest = chest;
    }
    target.encounters.push(carEnc);

    // ---- 2. Cursed Shrine (interactable 2-wave ambush -> guaranteed rare chest) ----
    const shrAngle = carAngle + 2.1 + rng() * 0.6;
    const shrDist = 2800 + rng() * 2400;
    const shrSpot = findOpenSpotNear(
      world,
      Math.max(1200, Math.min((world.w || 24000) - 1200, sx + Math.cos(shrAngle) * shrDist)),
      Math.max(1200, Math.min((world.h || 16000) - 1200, sy + Math.sin(shrAngle) * shrDist)),
      60, 260, rng
    );
    const shrTheme = shrineThemeFor(world, shrSpot.x, shrSpot.y);
    const shrEnc = {
      id: 'enc_shrine',
      kind: 'shrine',
      name: shrTheme.name,
      short: shrTheme.name,
      x: shrSpot.x, y: shrSpot.y,
      tier: Math.max(2, (RS.Biomes && RS.Biomes.tierForPoint) ? RS.Biomes.tierForPoint(shrSpot.x, shrSpot.y, world).tier : 2),
      shrine: null,
      wave: 0, // 0 idle, 1 wave1, 2 wave2, 3 cleared
      waveEnemies: [],
      rewardChest: null,
      done: false,
    };
    if (lootSys && lootSys.containers) {
      const shrineCon = makeEncounterContainer(world, {
        id: 'cursed_shrine_' + ((seed || 1) >>> 0),
        type: 'wreck',
        name: shrTheme.name,
        icon: 'wreckIco',
        x: shrSpot.x, y: shrSpot.y,
        w: 58, h: 44, r: 31,
        tier: 3,
        locked: false,
        encounterId: shrEnc.id,
        cursedShrine: true,
        verb: 'AWAKEN',
      });
      lootSys.containers.push(shrineCon);
      shrEnc.shrine = shrineCon;
    }
    target.encounters.push(shrEnc);

    // ---- 3. Roaming Elite Bounty (Tier 2-3 named Champion) ----
    const bntAngle = shrAngle + 2.1 + rng() * 0.6;
    const bntDist = 3400 + rng() * 2800;
    const bntSpot = findOpenSpotNear(
      world,
      Math.max(1200, Math.min((world.w || 24000) - 1200, sx + Math.cos(bntAngle) * bntDist)),
      Math.max(1200, Math.min((world.h || 16000) - 1200, sy + Math.sin(bntAngle) * bntDist)),
      80, 280, rng
    );
    // Keep the original reward roll in sequence even when the persona rotates.
    const bountyRoll = BOUNTY_NAMES[Math.floor(rng() * BOUNTY_NAMES.length)];
    const bDef = regionalPattern ? bountyPersonaFor(regionalPattern) : bountyRoll;
    const bntEnc = {
      id: 'enc_bounty',
      kind: 'bounty',
      name: bDef.name,
      short: bDef.title + ' Bounty',
      x: bntSpot.x, y: bntSpot.y,
      tier: Math.max(2, (RS.Biomes && RS.Biomes.tierForPoint) ? RS.Biomes.tierForPoint(bntSpot.x, bntSpot.y, world).tier : 3),
      enemy: null,
      done: false,
      relic: bountyRoll.relic || null,
    };
    const bEnemy = spawnEncounterEnemy(world, combat, bountyRoll.kind, bntSpot.x, bntSpot.y, rng, 'champion', {
      encounterId: bntEnc.id,
      regionalKind: bDef.kind,
      actorSeed: (seed || 1) ^ 0xb0170000,
      bountyName: bDef.name,
      hpMul: 1.25,
    });
    if (bEnemy) {
      bntEnc.enemy = bEnemy;
      bntEnc.x = bEnemy.x;
      bntEnc.y = bEnemy.y;
    }
    target.encounters.push(bntEnc);

    // ---- P-STORMFANG: optional coastal shrine relocation ----
    // Deterministic and RNG-free (all native draws above already happened);
    // runs before objectives are built so the objective pins the real venue.
    // Fail-closed: any miss keeps the original spot untouched.
    const coastalVenue = stormCoastalShrineVenue(world, combat, lootSys, shrEnc, target.encounters.filter(q => q !== shrEnc));
    if (coastalVenue) {
      shrEnc._originX = shrSpot.x;
      shrEnc._originY = shrSpot.y;
      shrEnc.x = coastalVenue.x;
      shrEnc.y = coastalVenue.y;
      if (shrEnc.shrine) { shrEnc.shrine.x = coastalVenue.x; shrEnc.shrine.y = coastalVenue.y; }
    }

    // ---- Build 3 Trackable Raid Objectives ----
    // Obj 1: Clear a real hostile camp at an approachable expedition distance.
    let bestCamp = null;
    let bestScore = Infinity;
    const camps = (combat && combat.camps) ? combat.camps : [];
    for (let i = 0; i < camps.length; i++) {
      const cp = camps[i];
      if (!cp || cp.isBoss || !cp.members || cp.members.length < 2) continue;
      const d = Math.hypot(cp.x - sx, cp.y - sy);
      if (d < 900 || d > 8500) continue;
      const score = Math.abs(d - 2800);
      if (score < bestScore) { bestScore = score; bestCamp = cp; }
    }
    if (!bestCamp && regional) {
      // Staged destination regions keep every authored outpost eligible: the
      // 900–8500 window is departure spawn-relative tuning, but a crosser
      // arrives at a gate, so fall back to the nearest genuine multi-member
      // camp. Departure generation never uses this fallback.
      let nearD = Infinity;
      for (let i = 0; i < camps.length; i++) {
        const cp = camps[i];
        if (!cp || cp.isBoss || !cp.members || cp.members.length < 2) continue;
        const d = Math.hypot(cp.x - sx, cp.y - sy);
        if (d < nearD) { nearD = d; bestCamp = cp; }
      }
    }
    if (bestCamp) {
      const cBiome = (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at(bestCamp.x, bestCamp.y) : null;
      const areaLabel = bestCamp.name || (cBiome ? cBiome.name : 'the Woods');
      const cTier = (RS.Biomes && RS.Biomes.tierForPoint) ? RS.Biomes.tierForPoint(bestCamp.x, bestCamp.y, world).tier : 1;
      const goal = Math.max(2, bestCamp.members.length);
      target.objectives.push({
        id: 'obj_camp',
        rewardSlot: 'camp',
        kind: 'camp',
        title: 'Clear the camp at ' + areaLabel,
        short: 'Clear ' + areaLabel,
        targetX: bestCamp.x, targetY: bestCamp.y,
        campRef: bestCamp,
        // Explicit unique list of the ORIGINAL authored members. Camp rosters
        // are swapped out on respawn (_respawnCamp) and grown by summons, so
        // the objective must key off this snapshot, not live proximity.
        campRoster: bestCamp.members.slice(),
        campSlain: [],
        progress: 0, goal: goal, done: false,
        tier: cTier,
        rewardCoins: 160 + cTier * 55,
        rewardXp: { skill: 'attack', xp: 75 + cTier * 25 },
        rewardMat: { id: cTier >= 3 ? 'ore' : 'scrap_metal', count: 2 + cTier },
      });
    }

    // Obj 2: World encounter objective (Treasure Caravan or Cursed Shrine)
    const pickShrine = rng() < 0.5;
    // Ashfall one-reward-slot fork: generateExpedition already created BOTH
    // native encounters for every seed, so the single seeded encounter
    // objective may accept either exact one as the player's choice. No second
    // objective, no new reward slot, no reroll: the default encounter keeps
    // its exact id, waypoint, rewards and the untouched seed RNG stream, and
    // the pinned waypoint stays on the default so its distance stays truthful.
    const forkRid = regionId || (world && world.region && world.region.id) || 'isle';
    const ashFork = forkRid === 'ash' ||
      ((world && world.continentProfile && world.continentProfile.id) || '') === 'ash';
    if (pickShrine) {
      target.objectives.push({
        id: 'obj_shrine',
        rewardSlot: 'encounter',
        kind: 'encounter',
        encounterId: shrEnc.id,
        title: ashFork ? shrEnc.name + ' or ' + carEnc.name + ' — either qualifies'
                       : 'Purify the ' + shrTheme.name,
        short: ashFork ? 'Caravan or Shrine · ' + shrEnc.short + ' pin' : shrTheme.name,
        targetX: shrEnc.x, targetY: shrEnc.y,
        progress: 0, goal: 1, done: false,
        tier: shrEnc.tier,
        rewardCoins: 240 + shrEnc.tier * 50,
        rewardXp: { skill: 'magic', xp: 110 + shrEnc.tier * 20 },
        rewardMat: { id: 'soul_gem', count: 1 },
      });
    } else {
      target.objectives.push({
        id: 'obj_caravan',
        rewardSlot: 'encounter',
        kind: 'encounter',
        encounterId: carEnc.id,
        title: ashFork ? carEnc.name + ' or ' + shrEnc.name + ' — either qualifies'
                       : 'Plunder the ' + cargo.short,
        short: ashFork ? 'Caravan or Shrine · ' + carEnc.short + ' pin' : cargo.short,
        targetX: carEnc.x, targetY: carEnc.y,
        progress: 0, goal: 1, done: false,
        tier: carEnc.tier,
        rewardCoins: 220 + carEnc.tier * 50,
        rewardXp: { skill: 'scavenging', xp: 100 + carEnc.tier * 20 },
        rewardMat: { id: 'ore', count: 3 },
      });
    }
    if (ashFork) {
      // Explicit Ashfall alternate marker: the exact two native encounter ids
      // this seed already generated. Consumed only by _onEncounterComplete.
      target.objectives[target.objectives.length - 1].encounterIds = [carEnc.id, shrEnc.id];
    }

    // Obj 3: Discover an undiscovered named place OR hunt the Roaming Elite Bounty
    let undisc = null;
    if (RS.Discovery && RS.Discovery.placesFor && RS.Save && RS.Save.isDiscovered) {
      const places = RS.Discovery.placesFor(world);
      let bestD = Infinity;
      for (let i = 0; i < places.length; i++) {
        const pl = places[i];
        if (!pl || pl.kind === 'biome' || pl.kind === 'extraction') continue;
        if (RS.Save.isDiscovered(pl.key)) continue;
        const d = Math.hypot(pl.x - sx, pl.y - sy);
        if (d < 600) continue;
        if (d < bestD) { bestD = d; undisc = pl; }
      }
    }
    if (undisc) {
      target.objectives.push({
        id: 'obj_discover',
        rewardSlot: 'exploration',
        kind: 'discover',
        placeKey: undisc.key,
        title: 'Discover ' + undisc.name,
        short: 'Find ' + (undisc.short || undisc.name),
        targetX: undisc.x, targetY: undisc.y,
        progress: 0, goal: 1, done: false,
        tier: 2,
        rewardCoins: 200,
        rewardXp: { skill: 'agility', xp: 120 },
        rewardMat: { id: 'herb', count: 3 },
      });
    } else {
      target.objectives.push({
        id: 'obj_bounty',
        rewardSlot: 'exploration',
        kind: 'encounter',
        encounterId: bntEnc.id,
        title: 'Hunt ' + bntEnc.name,
        short: 'Hunt ' + bDef.title,
        targetX: bntEnc.x, targetY: bntEnc.y,
        progress: 0, goal: 1, done: false,
        tier: bntEnc.tier,
        rewardCoins: 280 + bntEnc.tier * 60,
        rewardXp: { skill: 'defence', xp: 130 },
        rewardMat: { id: 'soul_gem', count: 1 },
      });
    }

    if (target.objectives.length) target.pinnedObjectiveId = target.objectives[0].id;
    // #9 per-world stable identity: every ledger slot records its home region.
    const rid = regionId || (world.region && world.region.id) || 'isle';
    for (let i = 0; i < target.objectives.length; i++) target.objectives[i].regionId = rid;
  }

  // #9 one-raid objective reward ledger: generate a region's genuine local
  // encounter/objective content once from its own stable seed. The live raid
  // timer, deployment and pack are untouched; travelRegion caches the returned
  // arrays into the destination region session, so reentry restores the exact
  // same actors, packs and timers.
  Raid.prototype.initRegionalExpedition = function (world, combat, lootSys, seed, regionId) {
    const target = { objectives: [], encounters: [], pinnedObjectiveId: null, _encRng: null };
    if (world && !world.isDungeon) generateExpedition(target, world, combat, lootSys, seed, regionId || null, true);
    return target;
  };

  Raid.prototype.initExpedition = function (world, combat, lootSys, seed) {
    this.objectives = [];
    this.encounters = [];
    this.sessionDiscoveries = [];
    this.pinnedObjectiveId = null;
    this.objectiveRewards.clear();
    this.lastLightRoute = null;
    expeditionLoot.set(this, lootSys);
    if (!world || world.isDungeon) return;
    generateExpedition(this, world, combat, lootSys, seed, this.region ? this.region.id : null);
    // Only deployment opens slots. Regional variants compete for the same
    // slots even when their tracking kinds differ (discovery vs bounty).
    for (const obj of this.objectives) this.objectiveRewards.set(obj.rewardSlot, null);
  };

  Raid.prototype._completeObjective = function (obj, player) {
    if (!obj || obj.done) return;
    const wonSlot = this.objectiveRewards.get(obj.rewardSlot) === null;
    if (wonSlot) this.objectiveRewards.set(obj.rewardSlot, obj);
    obj.done = true;
    obj.progress = obj.goal;
    if (RS.Audio && RS.Audio.discover) RS.Audio.discover();
    if (RS.Render && player) {
      RS.Render.spawnFloat('OBJECTIVE COMPLETE: ' + (obj.short || obj.title).toUpperCase(), player.x, player.y - 72, '#ffd166', 16);
      RS.Render.burstEmbers(player.x, player.y - 12, 14);
    }
    if (RS.UI && RS.UI.showHint) {
      const doneN = this.completedObjectivesCount();
      RS.UI.showHint('Objective complete (' + doneN + '/' + this.objectives.length + ')' +
        (wonSlot ? ' — extract to claim bonus XP, coins & materials' : ' — no additional raid bonus'), 4.5);
    }
    if (this.pinnedObjectiveId === obj.id) {
      this.pinnedObjectiveId = null;
      for (let i = 0; i < this.objectives.length; i++) {
        if (!this.objectives[i].done && !this.objectives[i].unavailable) { this.pinnedObjectiveId = this.objectives[i].id; break; }
      }
    }
  };

  // 34: a rival's unassisted kill genuinely resolves the world bounty (the
  // encounter completes and exactly one physical pile exists) but never earns
  // personal credit. Mark the exact tracked objective unavailable — not done,
  // progress, reward budget and drops untouched — and retire its navigation
  // immediately. Idempotent for duplicate/stale callbacks; never fabricates a
  // completion, credit or extra world drop.
  Raid.prototype._markBountyUnavailable = function (enc) {
    for (let i = 0; i < this.objectives.length; i++) {
      const obj = this.objectives[i];
      if (obj.kind !== 'encounter' || obj.encounterId !== enc.id) continue;
      if (obj.done || obj.unavailable) continue;
      obj.unavailable = true;
      this._retireUnavailablePin(obj);
    }
  };

  // Retire only the stale pin of an unavailable target, and only while it is
  // the pinned one; every other available pin is preserved. Advances to the
  // first genuinely eligible local outstanding objective, or leaves no pin.
  Raid.prototype._retireUnavailablePin = function (obj) {
    if (this.pinnedObjectiveId !== obj.id) return;
    this.pinnedObjectiveId = null;
    for (let i = 0; i < this.objectives.length; i++) {
      const o = this.objectives[i];
      if (!o.done && !o.unavailable) { this.pinnedObjectiveId = o.id; break; }
    }
  };

  Raid.prototype.completedObjectivesCount = function () {
    let n = 0;
    for (let i = 0; i < this.objectives.length; i++) if (this.objectives[i].done) n++;
    return n;
  };

  Raid.prototype.allObjectivesDone = function () {
    return this.objectives.length > 0 && this.completedObjectivesCount() >= this.objectives.length;
  };

  Raid.prototype.getActiveObjective = function () {
    if (this.lastLightGate()) return null;
    if (this.pinnedObjectiveId) {
      for (let i = 0; i < this.objectives.length; i++) {
        const o = this.objectives[i];
        if (o.id !== this.pinnedObjectiveId) continue;
        if (o.unavailable && !o.done) {
          // A stale row repinning a rival-claimed target must not navigate:
          // retire it and track a genuinely eligible objective instead.
          this._retireUnavailablePin(o);
        } else if (!o.done) return o;
        break;
      }
    }
    for (let i = 0; i < this.objectives.length; i++) {
      const o = this.objectives[i];
      if (!o.done && !o.unavailable) return o;
    }
    return null;
  };

  Raid.prototype.activateCursedShrine = function (con, world, combat, lootSys, player) {
    if (!con || !con.cursedShrine || con.shrineActivated) return false;
    let enc = null;
    for (let i = 0; i < this.encounters.length; i++) {
      if (this.encounters[i].id === con.encounterId) { enc = this.encounters[i]; break; }
    }
    if (!enc || enc.done) return false;
    con.shrineActivated = true;
    con.state = 'opened';
    enc.wave = 1;
    enc.waveEnemies = [];
    const rng = this._encRng || U.mulberry32(0x10f9);
    // Relocated venues keep the *original* logical origin for every native
    // wave/reward draw; only the physical bodies are translated afterwards.
    const nativeX = enc._originX != null ? enc._originX : con.x;
    const nativeY = enc._originY != null ? enc._originY : con.y;
    const shrineTheme = shrineThemeFor(world, nativeX, nativeY);
    const wave1Kinds = shrineTheme.kinds;
    for (let i = 0; i < 3; i++) {
      const en = spawnEncounterEnemy(world, combat, wave1Kinds[i % wave1Kinds.length], nativeX, nativeY, rng, null, { encounterId: enc.id, wave: 1, shrine: enc });
      if (en) {
        en.state = 'combat';
        if (player) { en.lastSeenX = player.x; en.lastSeenY = player.y; }
        enc.waveEnemies.push(en);
      }
    }
    if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
    if (RS.Render) {
      RS.Render.spawnShockwave(con.x, con.y, 120);
      RS.Render.burstEmbers(con.x, con.y, 20);
      RS.Render.spawnFloat(shrineTheme.name.toUpperCase() + ' AWAKENED — WAVE 1/2', con.x, con.y - 54, '#d48cff', 17);
    }
    if (RS.UI && RS.UI.showHint) RS.UI.showHint(shrineTheme.name + ' awakened! Survive 2 waves to claim a guaranteed rare chest', 4.5);
    return true;
  };

  Raid.prototype.onEnemyDeath = function (enemy, world, combat, lootSys, player) {
    if (!enemy) return;
    // 32: Sovereign Oath participation credit (first-floor guard roster and
    // the true final boss). Pure ledger: no rewards are paid out here.
    this._oathOnEnemyDeath(enemy, world);
    for (let i = 0; i < this.objectives.length; i++) {
      const obj = this.objectives[i];
      if (obj.done || obj.kind !== 'camp' || !obj.campRef) continue;
      // A camp kill only counts while the raid is still active and the
      // enemy is actually dead (Enemy.die sets alive=false before the
      // callback). A late/incorrect event for a still-alive foe, or any
      // callback arriving after a terminal raid (mia/killed/extracted),
      // must not mutate the objective.
      if (this.state !== 'active' || enemy.alive !== false) continue;
      // Only genuine deaths of this exact camp's original authored members
      // count. Proximity never confers membership (a loose goblin near the
      // camp, or a foe at the same local coords in another world, does not
      // advance progress), and each member counts once even if it respawns
      // or its death callback repeats.
      const roster = obj.campRoster;
      if (!roster || roster.indexOf(enemy) < 0) continue;
      if (!obj.campSlain) obj.campSlain = [];
      if (obj.campSlain.indexOf(enemy) >= 0) continue;
      obj.campSlain.push(enemy);
      obj.progress = Math.min(obj.goal, obj.progress + 1);
      if (obj.progress >= obj.goal) this._completeObjective(obj, player);
    }

    if (enemy.encounterId) {
      for (let i = 0; i < this.encounters.length; i++) {
        const enc = this.encounters[i];
        if (enc.id !== enemy.encounterId || enc.done) continue;

        if (enc.kind === 'bounty') {
          // Bounty of the lost order: only the raid's actual tracked bounty
          // enemy, genuinely dead (alive === false), while the raid is still
          // active, earns the bounty. A repeated death callback, a loose foe
          // merely sharing the encounter id (or one from another world), or a
          // callback arriving after a terminal raid (mia/killed/extracted)
          // must not mark the bounty done, credit the objective or spawn a
          // second pile.
          if (this.state !== 'active' || enemy.alive !== false || enemy !== enc.enemy) continue;
          // Wrong-world invariant: bounty credit requires the true active
          // overworld and the dead actor's current world identity. The
          // combat system must not be wrapped around a dungeon session
          // (Combat.enterDungeonWorld swaps the roster/world), and the
          // exact tracked actor must be a member of that world's CURRENT
          // enemy roster. A stale or delayed callback from another world
          // never credits, mutates the objective or spawns a pile
          // underground; the same genuine overworld callback still pays
          // out exactly once.
          if (!combat || combat._outer || !combat.enemies || combat.enemies.indexOf(enemy) < 0) continue;
          enc.done = true;
          if (RS.Render) {
            RS.Render.burstEmbers(enemy.x, enemy.y, 18);
            RS.Render.spawnFloat('BOUNTY SLAIN: ' + enc.name.toUpperCase(), enemy.x, enemy.y - 56, '#ffd166', 17);
          }
          if (lootSys && lootSys._spawnDrop) {
            // Part of the fixed 220gp coin reward is replaced by the seeded
            // bounty relic.
            // The original soul gem is unchanged, and the pile's catalog
            // value never exceeds the original total (220 + gem) + 40gp.
            const items = [{ id: 'soul_gem', count: 1 }];
            let coins = 220;
            const relicDef = enc.relic && RS.ITEMS && RS.ITEMS[enc.relic.id];
            if (relicDef) {
              const perUnit = relicDef.value || 0;
              let count = Math.max(1, Math.floor(enc.relic.count) || 1);
              if (perUnit > 0) {
                count = Math.min(count, Math.max(0, Math.floor(220 / perUnit)));
                coins = Math.max(0, coins - perUnit * count);
                if (count > 0) items.push({ id: enc.relic.id, count: count });
              }
            }
            items.unshift({ id: 'coins', count: coins });
            lootSys._spawnDrop(enemy.x, enemy.y, items, 3, enc.name + "'s Bounty");
          }
          // The world bounty drops for everyone. Only player-side participation earns the objective;
          // an unassisted rival kill instead marks the exact tracked hunt unavailable and retires it.
          if (!enemy._unassistedNpcKill) this._onEncounterComplete(enc, player);
          else this._markBountyUnavailable(enc);
        } else if (enc.kind === 'caravan') {
          // Only genuine deaths of this raid's actual current guard roster
          // unlock the coffer: the raid must be active, the foe must really
          // be dead and it must be a member of the CURRENT guard roster. A
          // loose foe merely sharing the encounter id or a callback after a
          // terminal raid never clears the guards early.
          const guardRoster = enc.guards || [];
          const genuineMember = this.state === 'active'
            && enemy.alive === false
            && guardRoster.indexOf(enemy) >= 0;
          if (!genuineMember) continue;
          let alive = 0;
          for (let g = 0; g < guardRoster.length; g++) {
            if (guardRoster[g] && guardRoster[g].alive) alive++;
          }
          if (alive === 0 && guardRoster.length > 0 && !enc.guardsCleared) {
            enc.guardsCleared = true;
            if (enc.chest) enc.chest.locked = false;
            if (RS.Render) {
              RS.Render.spawnShockwave(enc.x, enc.y, 80);
              RS.Render.spawnFloat('CARAVAN COFFER UNLOCKED', enc.x, enc.y - 50, '#ffd166', 16);
            }
            if (RS.UI && RS.UI.showHint) RS.UI.showHint('Caravan guards defeated — loot the ' + ((enc.chest && enc.chest.name) || 'coffer') + '!', 4);
          }
        } else if (enc.kind === 'shrine' && (enc.wave === 1 || enc.wave === 2)) {
          // Only genuine deaths of this raid's actual current wave roster
          // count: the raid must be active, the foe must really be dead and
          // it must be a member of the CURRENT waveEnemies list. A loose foe
          // that merely shares the encounter id, a stale duplicate for a foe
          // already superseded by the next wave, or a still-alive callback
          // can never advance the trial or award the chest (one chest only).
          const shrineRoster = enc.waveEnemies || [];
          const genuineMember = this.state === 'active'
            && enemy.alive === false
            && shrineRoster.indexOf(enemy) >= 0;
          if (!genuineMember) continue;
          let alive = 0;
          for (let w = 0; w < shrineRoster.length; w++) {
            if (shrineRoster[w] && shrineRoster[w].alive) alive++;
          }
          if (alive === 0) {
            const rng = this._encRng || U.mulberry32(0x10f9);
            if (enc.wave === 1) {
              enc.wave = 2;
              enc.waveEnemies = [];
              const wave2NativeX = enc._originX != null ? enc._originX : enc.x;
              const wave2NativeY = enc._originY != null ? enc._originY : enc.y;
              const wave2Theme = shrineThemeFor(world, wave2NativeX, wave2NativeY);
              const wave2Kinds = wave2Theme.finalKinds;
              for (let k = 0; k < 3; k++) {
                const en = spawnEncounterEnemy(world, combat, wave2Kinds[k % wave2Kinds.length], wave2NativeX, wave2NativeY, rng, k === 0 ? 'elite' : null, { encounterId: enc.id, wave: 2, shrine: enc });
                if (en) {
                  en.state = 'combat';
                  if (player) { en.lastSeenX = player.x; en.lastSeenY = player.y; }
                  enc.waveEnemies.push(en);
                }
              }
              if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
              if (RS.Render) {
                RS.Render.spawnShockwave(enc.x, enc.y, 100);
                RS.Render.spawnFloat(wave2Theme.name.toUpperCase() + ' — FINAL WAVE 2/2', enc.x, enc.y - 54, '#ff8a4c', 17);
              }
            } else {
              enc.wave = 3;
              enc.done = true;
              if (lootSys && lootSys.containers) {
                const chestNativeX = enc._originX != null ? enc._originX : enc.x;
                const chestNativeY = enc._originY != null ? enc._originY : enc.y;
                const spot = findOpenSpotNear(world, chestNativeX, chestNativeY, 44, 96, rng);
                const chest = makeEncounterContainer(world, {
                  id: 'shrine_reward_' + Date.now(),
                  type: 'locker',
                  name: 'Sanctified Shrine Chest',
                  icon: 'locker',
                  x: spot.x, y: spot.y,
                  tier: 4,
                  extraRolls: 3,
                  locked: false,
                  encounterId: enc.id,
                  guaranteedItems: [
                    { id: 'coins', count: 240 },
                    { id: 'soul_gem', count: 1 },
                    { id: 'ore', count: 2 },
                  ],
                });
                // Roll contents at the native origin before moving the reward.
                const venue = enc._originX != null ? shrineSpot(world, enc, spot, 25) : spot;
                if (venue) {
                  chest.x = venue.x;
                  chest.y = venue.y;
                  lootSys.containers.push(chest);
                  enc.rewardChest = chest;
                }
              }
              if (RS.Render) {
                RS.Render.burstEmbers(enc.x, enc.y, 24);
                RS.Render.spawnFloat('SHRINE PURIFIED — RARE CHEST SPAWNED!', enc.x, enc.y - 58, '#8fe4a0', 17);
              }
              this._onEncounterComplete(enc, player);
            }
          }
        }
      }
    }
  };

  Raid.prototype.onContainerLooted = function (con, player) {
    if (!con) return;
    if (con.caravanChest && con.encounterId) {
      // Objective on actual loot: the caravan objective completes only for
      // the real active raid's exact coffer, after every genuine guard of
      // the current roster is dead, the coffer is unlocked and its native
      // search has actually completed (opened/emptied via completeSearch).
      // A premature, wrong-reference, duplicate or post-terminal callback
      // never marks the encounter or credits the objective.
      for (let i = 0; i < this.encounters.length; i++) {
        const enc = this.encounters[i];
        if (enc.id !== con.encounterId || enc.done) continue;
        if (this.state !== 'active') continue;
        if (con !== enc.chest) continue;
        if (con.locked) continue;
        if (con.state !== 'opened' && con.state !== 'empty') continue;
        const roster = enc.guards || [];
        let alive = 0;
        for (let g = 0; g < roster.length; g++) {
          if (roster[g] && roster[g].alive) alive++;
        }
        if (roster.length === 0 || alive > 0 || !enc.guardsCleared) continue;
        enc.done = true;
        this._onEncounterComplete(enc, player);
      }
    }
  };

  Raid.prototype.onPlaceDiscovered = function (entry, player) {
    if (!entry) return;
    this.sessionDiscoveries.push({
      key: entry.key,
      name: entry.name,
      kind: entry.kind,
      xp: entry.xp || 0,
      coins: entry.coins || 0,
      waystone: entry.unlockedWaystone ? (entry.unlockedWaystone.name || entry.unlockedWaystone.short) : null,
    });
    for (let i = 0; i < this.objectives.length; i++) {
      const obj = this.objectives[i];
      if (!obj.done && obj.kind === 'discover' && obj.placeKey === entry.key) {
        this._completeObjective(obj, player);
      }
    }
  };

  Raid.prototype._onEncounterComplete = function (enc, player) {
    for (let i = 0; i < this.objectives.length; i++) {
      const obj = this.objectives[i];
      if (obj.done || obj.kind !== 'encounter') continue;
      if (obj.encounterId === enc.id) {
        this._completeObjective(obj, player);
        continue;
      }
      // Ashfall one-reward-slot fork: the single encounter objective carries
      // an explicit `encounterIds` list of BOTH native encounters. Only a
      // genuine, already-completed encounter object from THIS raid (active
      // state, exact identity in this.encounters, real kind/id, enc.done)
      // may claim the slot through that marker. The default encounterId path
      // above is unchanged; fakes, live-incomplete foes, terminal raids and
      // duplicate callbacks never re-credit, and the existing objectiveRewards
      // slot (including a prior regional winner) is the only payout path.
      if (this._ashForkAcceptsAlternate(enc, obj)) {
        this._completeObjective(obj, player);
      }
    }
  };

  // Strict gate for the Ashfall alternate: never a foreign/fabricated
  // same-id object, never a live incomplete encounter, never a terminal raid,
  // never anything outside the explicit two-native-id Ashfall marker.
  Raid.prototype._ashForkAcceptsAlternate = function (enc, obj) {
    if (!enc || !obj || this.state !== 'active') return false;
    if (!Array.isArray(obj.encounterIds) || obj.encounterIds.length !== 2) return false;
    if (obj.encounterIds.indexOf(enc.id) < 0) return false;
    if (enc.id !== 'enc_caravan' && enc.id !== 'enc_shrine') return false;
    if (enc.kind !== 'caravan' && enc.kind !== 'shrine') return false;
    if (this.encounters.indexOf(enc) < 0) return false;
    if (enc.done !== true) return false;
    return true;
  };

  // indoor is true while the raider is inside a dungeon interior: the
  // overworld extraction portals are not reachable, so progress decays and
  // no zone counts as active. Late portals still open on schedule (the timer
  // keeps running) and the raid can still end by death, timeout or extraction
  // once back outside.
  Raid.prototype.update = function (dt, player, indoor) {
    if (this.state !== 'active') return;
    // #611: capture the clock before this frame advances it, so channel
    // credit can be bounded to the slice of the frame that was actually
    // inside the raid's hard deadline (no post-deadline grace).
    const timeBefore = this.timeLeft;
    this.elapsed += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);

    // 32: Sovereign Oath — resting at a campfire mid-challenge voids it for
    // good. player.atCampfire is the real rest state (the indoor flag only
    // marks being underground), so this also fires on the overworld.
    if (this._oath && this._oath.started && !this._oath.broken &&
        player && player.atCampfire) {
      this._oath.broken = true;
      this._oath.brokenReason = 'camp_rest';
      if (RS.UI && RS.UI.showHint) {
        RS.UI.showHint("SOVEREIGN OATH BROKEN — resting at the campfire voids the Sovereign's challenge.", 5);
      }
    }

    if (this._px !== null) {
      this.distance += Math.hypot(player.x - this._px, player.y - this._py);
    }
    this._px = player.x;
    this._py = player.y;

    for (let i = 0; i < this.encounters.length; i++) {
      const enc = this.encounters[i];
      if (enc.kind === 'bounty' && !enc.done && enc.enemy && enc.enemy.alive) {
        enc.x = enc.enemy.x;
        enc.y = enc.enemy.y;
        for (let oi = 0; oi < this.objectives.length; oi++) {
          const o = this.objectives[oi];
          if (o.encounterId === enc.id) { o.targetX = enc.x; o.targetY = enc.y; }
        }
      }
    }

    let top = null;
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      if (z.openAt > 0 && !z.open && this.elapsed >= z.openAt) z.open = true;
      z._wasInside = z.inside;
      if (indoor) {
        z._dist = 0;
        z.inside = false;
        z.progress = Math.max(0, z.progress - dt * CFG.extractDecay);
      } else {
        const d = Math.hypot(player.x - z.x, player.y - z.y);
        z._dist = d;
        z.inside = z.open && d <= z.radius - 8;
        if (z.inside) {
          // #611: credit only the overlapping portion of the advancing
          // frame — time before the gate actually opened and before the
          // hard deadline run out. Closed/post-deadline time never counts;
          // an ordinary fully-open, in-deadline frame still accrues full dt.
          const openFrac = z.openAt > 0
              ? Math.min(dt, Math.max(0, this.elapsed - z.openAt))
              : dt;
          const deadlineFrac = Math.max(0, Math.min(dt, timeBefore));
          z.progress = Math.min(CFG.extractTime,
              z.progress + Math.min(openFrac, deadlineFrac));
        } else z.progress = Math.max(0, z.progress - dt * CFG.extractDecay);
      }
      if (z.progress > 0 && (!top || z.progress > top.progress)) top = z;
    }
    this.activeZone = top;

    if (!player.alive) {
      this.state = 'killed';
      this.outcome = 'killed';
      return;
    }
    // 1e-9 is roundoff-only tie tolerance (matching the repo's existing
    // epsilon convention), not a grace period: an exact-deadline tie still
    // completes, anything meaningfully short stays MIA.
    if (top && top.progress >= CFG.extractTime - 1e-9) {
      this.state = 'extracted';
      this.outcome = 'extracted';
      this.zone = top;
      return;
    }
    // The HUD shows the live choices as soon as a gate opens.
    if (!this._lastLightShown && this.timeLeft > 0 && this.timeLeft <= 60 &&
        !indoor && !this.activeZone) {
      this._lastLightShown = true;
      if (!this.zones.some(z => z.open)) {
        RS.UI?.showHint?.('LAST LIGHT — all extraction gates are still sealed.', 5);
      }
    }

    // Drop obsolete intent on travel
    // or completion, without touching the destination's objective pin.
    const route = this.lastLightRoute;
    if (route && (route.regionId !== this.region.id ||
        (route.kind === 'push' && route.objectiveId !== this.pinnedObjectiveId) ||
        (route.kind === 'extract' && !this.lastLightGate()))) this.lastLightRoute = null;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.state = 'mia';
      this.outcome = 'mia';
    }
  };

  // -------------------------------------------------- 21: push-or-extract choice
  Raid.prototype.lastLightGate = function () {
    const route = this.lastLightRoute;
    if (!route || route.kind !== 'extract' || route.regionId !== this.region.id) return null;
    return this.zones.find(z => z.open && z.id === route.zoneId) || null;
  };

  // Straight-line planning only. Budget a full uninterrupted channel, even
  // for a push that begins near a gate. Terrain, fights and searches cost extra.
  Raid.prototype.getLastLightDecision = function (world, player, lootSys) {
    if (this.state !== 'active' || !(this.timeLeft > 0 && this.timeLeft <= 60) ||
        this.activeZone || !world || world.isDungeon || !player || !player.alive ||
        !lootSys || lootSys !== expeditionLoot.get(this) || lootSys.raid !== this ||
        lootSys.world !== world || lootSys.player !== player ||
        !this.region || world.region?.id !== this.region.id) return null;
    const game = window.__game;
    if (game && game.raid && (game.raid !== this || game.world !== world ||
        game.player !== player || game.lootSys !== lootSys || game.insideDungeon)) return null;

    const pinned = this.lastLightGate();
    const speed = CFG.player.speed;
    let gate = pinned, gateD = Infinity;
    let retired = false;
    if (pinned) {
      // Honor the explicit pin while its native estimate still fits. Retire a
      // stale pin only when the pinned gate can no longer make it and another
      // real open gate does fit under the same authoritative straight-line
      // estimate (full channel included). Retiring clears only the obsolete
      // pin and offers the nearest genuinely feasible alternative; nothing is
      // auto-selected and no channel, clock, zone or reward state changes.
      const pinnedEst = Math.hypot(player.x - pinned.x, player.y - pinned.y) / speed + CFG.extractTime;
      if (!(pinnedEst < this.timeLeft)) {
        let alt = null, altD = Infinity;
        for (const z of this.zones) {
          if (!z.open || z === pinned) continue;
          const d = Math.hypot(player.x - z.x, player.y - z.y);
          if (d / speed + CFG.extractTime < this.timeLeft && d < altD) { altD = d; alt = z; }
        }
        if (alt) {
          this.lastLightRoute = null; // retire only the obsolete explicit pin
          retired = true;
          gate = alt; gateD = altD;
        }
      }
    }
    if (!retired) {
      for (const z of this.zones) {
        if (!z.open || (pinned && z !== pinned)) continue;
        const d = Math.hypot(player.x - z.x, player.y - z.y);
        if (d < gateD) { gateD = d; gate = z; }
      }
    }
    if (!gate) return null;
    const direct = gateD / speed + CFG.extractTime;
    let push = null;
    for (const o of this.objectives) {
      if (o.done || o.unavailable || o.regionId !== this.region.id ||
          (o.kind !== 'camp' && o.kind !== 'encounter')) continue;
      const toObj = Math.hypot(player.x - o.targetX, player.y - o.targetY);
      const objToGate = Math.hypot(o.targetX - gate.x, o.targetY - gate.y);
      const est = (toObj + objToGate) / speed + CFG.extractTime;
      if (!(est < this.timeLeft)) continue;
      const selected = this.lastLightRoute?.kind === 'push' &&
        this.lastLightRoute.objectiveId === o.id && this.lastLightRoute.regionId === this.region.id;
      if (selected || !push || est < push.estimateSeconds) {
        push = { objectiveId: o.id, title: o.short || o.title, distance: toObj,
          returnDistance: objToGate, estimateSeconds: est };
        if (selected) break;
      }
    }
    return {
      timeLeft: this.timeLeft, channelSeconds: CFG.extractTime,
      extract: { zoneId: gate.id, name: gate.name, distance: gateD,
        estimateSeconds: direct, fitsEstimate: direct < this.timeLeft },
      push: push, carriedValue: lootSys.inv.carriedValue(),
    };
  };

  // Recheck the displayed target on release. Neither choice starts a
  // channel, completes an objective, changes inventory or grants a reward.
  Raid.prototype.chooseLastLight = function (choice, world, player, lootSys, displayed) {
    const offer = this.getLastLightDecision(world, player, lootSys);
    if (!offer || (displayed && displayed.extract.zoneId !== offer.extract.zoneId)) return null;
    const regionId = this.region.id;
    if (choice === 'push') {
      if (!offer.push || (displayed && displayed.push?.objectiveId !== offer.push.objectiveId)) return null;
      this.pinnedObjectiveId = offer.push.objectiveId;
      this.lastLightRoute = { kind: 'push', regionId, objectiveId: offer.push.objectiveId,
        estimateSeconds: offer.push.estimateSeconds, at: this.timeLeft };
    } else if (choice === 'extract') {
      if (!offer.extract.fitsEstimate) return null;
      this.pinnedObjectiveId = null;
      this.lastLightRoute = { kind: 'extract', regionId, zoneId: offer.extract.zoneId,
        distance: offer.extract.distance, at: this.timeLeft };
    } else return null;
    return this.lastLightRoute;
  };

  Raid.prototype.fail = function (reason) {
    if (this.state !== 'active') return;
    this.state = reason === 'killed' ? 'killed' : 'mia';
    this.outcome = this.state;
  };

  // ------------------------------------------------- 32: Sovereign Oath core
  // Opt-in optional challenge for the native keyed Sovereign Vault raid
  // (abyssal_seal_key). The oath is armed only by an explicit opt-in modifier
  // (id 'sovereign_oath' or a sovereignOath flag); a plain 'standard' raid
  // modifier never opts in. Rules enforced here:
  //   * the roster is the FIRST floor's authored hall + gallery foes, held as
  //     exact enemy object references (never proximity or loose kind matches);
  //   * only genuine personal/follower kills count — Enemy.die marks an
  //     NPC-only kill via _unassistedNpcKill (zero positive player-side
  //     damage), which never earns oath credit;
  //   * the true final boss (abyssal_sovereign, bottom-floor sanctum) must
  //     fall to the player side too, and the result stays PENDING until the
  //     raid actually extracts;
  //   * camp rest, abandoning the first floor, skipping any guard, an
  //     NPC-only kill, death (killed) or timeout (mia) fail the challenge;
  //   * success yields exactly one eligible prestige VIEW — no coin, XP,
  //     loot, inventory or title mutation happens in this module.
  Raid.prototype._oathOptIn = function () {
    const m = this.modifier;
    return !!(m && (m.id === 'sovereign_oath' || m.sovereignOath === true));
  };

  Raid.prototype._oathVaultDef = function (session) {
    const w = (session && (session.world || session)) || null;
    const def = (session && session.def) || (w && w.def) || null;
    if (!def || def.raidKey !== 'abyssal_seal_key' || def.id !== 'sovereign_vault_raid') return null;
    if (w.def !== def || !w.isRaid || !Number.isInteger(w.seed) || !w.seed) return null;
    if (session.floorIndex != null && session.floorIndex !== w.floorIndex) return null;
    const root = session.root || null;
    if (root && root.floors && root.floors[w.floorIndex] !== session) return null;
    return { world: w, def: def, root: root };
  };

  // DungeonWorld mixes the floor number into a shared base seed and maps
  // zero to one. Standalone worlds lack main.js's dungeon session root.
  function oathFloorSeed(base, floor) {
    return ((base ^ Math.imul(floor, 0x9e3779b1)) >>> 0) || 1;
  }

  // Arm the oath on the first floor of the keyed vault. Returns true only for
  // a genuine opt-in raid whose authored hall/gallery roster actually exists.
  // Once broken (rest / early leave) it can never be re-armed for this raid.
  Raid.prototype.startSovereignOath = function (session, combat) {
    if (!this._oathOptIn()) return false;
    const o = this._oath || (this._oath = {
      started: false, broken: false, brokenReason: null,
      roster: [], guardSlain: [], guardHintShown: false,
      boss: null, bossSlain: false, floorWorld: null,
    });
    if (o.broken) return false;
    const v = this._oathVaultDef(session);
    if (!v || !v.world || v.world.floorIndex !== 1) return false;
    if (o.started) return v.world === o.floorWorld && v.root === o.root;
    const base = v.root && v.root.baseSeed;
    if (base != null && oathFloorSeed(base, 1) !== v.world.seed) return false;
    const src = (session && session.camps) || (v.world.camps) ||
      (combat && combat.camps) || [];
    const roster = [];
    for (let i = 0; i < src.length; i++) {
      const camp = src[i];
      if (!camp || !camp.id || !/_hall$|_gallery$/.test(camp.id) || !camp.members) continue;
      for (let j = 0; j < camp.members.length; j++) {
        const m = camp.members[j];
        if (m && m.zone !== v.world.zone) return false;
        if (m && roster.indexOf(m) < 0) roster.push(m);
      }
    }
    if (!roster.length) return false;
    o.started = true;
    o.roster = roster;
    o.floorWorld = v.world;
    o.root = v.root;
    o.baseSeed = base;
    o.firstSeed = v.world.seed;
    if (RS.UI && RS.UI.showHint) {
      RS.UI.showHint('SOVEREIGN OATH — the keyed vault takes its toll personally: clear every hall & gallery foe, slay the Abyssal Sovereign below, and extract alive.', 5.5);
    }
    return true;
  };

  // Record the true final boss of the bottom floor (abyssal_sovereign). Pure
  // reference tracking — the boss only earns credit through a genuine
  // player-side death in onEnemyDeath, and only extraction finalizes it.
  Raid.prototype.advanceSovereignOath = function (session, combat) {
    const o = this._oath;
    if (!o || !o.started || o.broken || !this._oathOptIn()) return false;
    const v = this._oathVaultDef(session);
    if (!v || v.root !== o.root || v.def !== o.floorWorld.def ||
        !v.world.isBottomFloor || v.world.floorIndex !== v.def.floors ||
        v.world === o.floorWorld || o.floorWorld.seed !== o.firstSeed) return false;
    if (o.root && o.root.floors && (!o.root.floors[1] || o.root.floors[1].world !== o.floorWorld)) return false;
    const floor = v.world.floorIndex;
    if (o.baseSeed != null) {
      if (v.root.baseSeed !== o.baseSeed || v.world.seed !== oathFloorSeed(o.baseSeed, floor)) return false;
    } else {
      // Undo floor one's XOR. A stored seed of one has two possible inputs.
      const base = o.firstSeed ^ 0x9e3779b1;
      if (v.world.seed !== oathFloorSeed(base, floor) &&
          !(o.firstSeed === 1 && v.world.seed === oathFloorSeed(base ^ 1, floor))) return false;
    }
    const src = (session && session.enemies) || (v.world && v.world.enemies) ||
      (combat && combat.enemies) || [];
    let boss = null;
    for (let i = 0; i < src.length; i++) {
      if (src[i] && src[i].kind === v.def.boss) { boss = src[i]; break; }
    }
    if (!boss || boss.zone !== v.world.zone || !boss.camp ||
        boss.camp.id !== v.def.id + '_sanctum' || !boss.camp.members || !boss.camp.members.includes(boss)) return false;
    if (o.boss) return o.boss === boss && o.bossWorld === v.world;
    o.bossWorld = v.world;
    o.boss = boss;
    return true;
  };

  // Leaving the first floor's level abandons the challenge permanently; the
  // bottom floor may still be left (e.g. heading for the Hidden Exit) without
  // voiding an otherwise-earned oath.
  Raid.prototype.leaveSovereignOath = function (session) {
    const o = this._oath;
    if (!o || !o.started || o.broken) return false;
    const w = (session && (session.world || session)) || null;
    if (w === o.floorWorld) {
      o.broken = true;
      o.brokenReason = 'abandoned_first_floor';
      if (RS.UI && RS.UI.showHint) {
        RS.UI.showHint('SOVEREIGN OATH BROKEN — leaving the hall & gallery level voids the Sovereign\'s challenge.', 5.5);
      }
      return true;
    }
    return false;
  };

  // Oath credit hook (called from onEnemyDeath). Only exact roster/boss
  // references that genuinely died on the player side while the raid is
  // active count; repeats and NPC-only kills are ignored.
  Raid.prototype._oathOnEnemyDeath = function (enemy, world) {
    const o = this._oath;
    if (!o || !o.started || o.broken) return;
    if (this.state !== 'active' || !enemy || enemy.alive !== false) return;
    if (enemy._unassistedNpcKill || enemy._playerSideDamage !== true) return;
    if (o.roster.indexOf(enemy) >= 0) {
      if ((world && world !== o.floorWorld) || o.guardSlain.indexOf(enemy) >= 0) return;
      o.guardSlain.push(enemy);
      if (!o.guardHintShown && o.guardSlain.length === o.roster.length) {
        o.guardHintShown = true;
        if (RS.UI && RS.UI.showHint) {
          RS.UI.showHint('SOVEREIGN OATH — the hall and gallery stand cleared. Break the Abyssal Sovereign below, then extract alive.', 5);
        }
      }
      return;
    }
    if (o.boss && enemy === o.boss && !o.bossSlain && (!world || world === o.bossWorld)) {
      o.bossSlain = true;
      if (RS.UI && RS.UI.showHint) {
        RS.UI.showHint('SOVEREIGN OATH — the Abyssal Sovereign has fallen! The prestige is only yours once you extract safely.', 5);
      }
      if (RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat('SOVEREIGN OATH: BOSS DOWN — EXTRACT!', enemy.x, (enemy.y || 0) - 60, '#6dffb3', 16);
      }
    }
  };

  // The single prestige view. 'inactive' (never opted in / not armed),
  // 'active' (challenge underway), 'pending' (boss down, awaiting a safe
  // extraction), 'complete' + eligible (real extraction with every guard and
  // the boss genuinely player-credited) or 'failed' (rest, early leave,
  // skipped/NPC-only kills, KIA or MIA). Read-only: grants nothing itself.
  Raid.prototype.getSovereignOathResult = function () {
    const o = this._oath;
    if (!o || !o.started || !this._oathOptIn()) {
      return { status: 'inactive', eligible: false, reason: 'not_opted_in' };
    }
    if (o.broken) return { status: 'failed', eligible: false, reason: o.brokenReason };
    if (this.state === 'extracted') {
      const guardsCleared = o.roster.length > 0 && o.guardSlain.length >= o.roster.length;
      if (guardsCleared && o.bossSlain) {
        return {
          status: 'complete', eligible: true, reason: 'sovereign_oath',
          guards: o.guardSlain.length, roster: o.roster.length,
        };
      }
      return { status: 'failed', eligible: false, reason: 'challenge_incomplete' };
    }
    if (this.state === 'killed') return { status: 'failed', eligible: false, reason: 'kia' };
    if (this.state === 'mia') return { status: 'failed', eligible: false, reason: 'mia' };
    if (o.bossSlain) return { status: 'pending', eligible: false, reason: 'awaiting_safe_extraction' };
    return {
      status: 'active', eligible: false, reason: 'challenge_underway',
      guards: o.guardSlain.length, roster: o.roster.length,
    };
  };

  Raid.prototype.distanceMeters = function () {
    return this.distance * CFG.metersPerPx;
  };

  RS.Raid = Raid;
})();

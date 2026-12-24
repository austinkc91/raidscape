// Raidscape — Adventure Director: roadmap #12 seeded rotation of real
// regional encounters over runs. Standalone module (loaded from index.html
// before raid.js). For staged continent regions it rotates the caravan
// guardian composition and bounty identity per run seed, drawing every actor
// exclusively from the region's own authored native encounter catalog
// (ContinentProgression.encounterDefs). Native legacy regions have no
// catalog entry and deliberately return null so raid.js keeps its original
// generic encounters untouched. Selection is a pure function of
// (regionId, seed): it consumes no placement RNG, so a fixed seed on fixed
// terrain always reproduces the exact same encounter, actor, cargo and
// payout descriptors, and total encounter counts/reward budgets never move.
(function () {
  const RS = window.RS = window.RS || {};

  // Curated rotation patterns over a region's three-kind roster. Slots are
  // roster indices, never hard-coded kinds, so every staged region maps them
  // onto its own real catalog — genuine route/combat variation, not name-only.
  // Four patterns guarantee consecutive run seeds always land on distinct
  // guardian compositions.
  const PATTERNS = Object.freeze([
    Object.freeze({ id: 'packed-pair', slots: Object.freeze([0, 0, 1]) }), // twin pack + flanker
    Object.freeze({ id: 'mixed-patrol', slots: Object.freeze([0, 1, 2]) }), // full trio mix
    Object.freeze({ id: 'heavy-flank', slots: Object.freeze([1, 1, 2]) }), // heavy pair + trailing scout
    Object.freeze({ id: 'vanguard-pair', slots: Object.freeze([2, 2, 0]) }), // rear pair + lead vanguard
  ]);

  // Bounty personas for roster kinds with no legacy bounty name in raid.js.
  // Rewards are rolled separately by raid.js.
  const EXTRA_PERSONAS = Object.freeze({
    spider: Object.freeze({ name: 'Selka the Web-Mother', title: 'Web-Mother' }),
    golem: Object.freeze({ name: 'Torvak the Stone-Breaker', title: 'Stone-Breaker' }),
    zombie: Object.freeze({ name: 'Mourn the Grave-Tiller', title: 'Grave-Tiller' }),
  });

  function defsFor(regionId) {
    if (!regionId || !RS.ContinentProgression || typeof RS.ContinentProgression.encounterDefs !== 'function') return null;
    try {
      return RS.ContinentProgression.encounterDefs(regionId) || null;
    } catch (e) {
      return null;
    }
  }

  // Deterministic curated pattern for a staged region, or null for legacy
  // regions / missing catalogs (caller keeps its original behavior).
  function patternFor(regionId, seed) {
    const defs = defsFor(regionId);
    const roster = defs && Array.isArray(defs.roster) ? defs.roster : null;
    if (!roster || roster.length < 2) return null;
    const s = (((seed >>> 0) || 1) >>> 0);
    const pat = PATTERNS[s % PATTERNS.length];
    const guardKinds = pat.slots.map((i) => roster[i % roster.length]);
    const bountyKind = roster[(s + 1) % roster.length];
    return Object.freeze({
      regionId: String(regionId),
      seed: s,
      patternId: pat.id,
      guardKinds: Object.freeze(guardKinds),
      bountyKind: bountyKind,
      bountyPersona: EXTRA_PERSONAS[bountyKind] || null,
    });
  }

  // ---- Roadmap #11: seeded opening rumor & opportunity ----------------
  // The caravan always spawns, but terrain-dependent rolls can put the
  // shrine on the objective list instead. Never predict a marker or route.
  function describeOpening(encounter) {
    if (!encounter || typeof RS.ContinentData?.getRegion !== 'function' || !RS.ENEMY_TYPES || !RS.ITEMS) return null;
    const { regionId, seed, guardKinds } = encounter;
    const region = RS.ContinentData.getRegion(regionId);
    if (!region || !region.name) return null;

    // Match generateExpedition in raid.js without consuming placement RNG.
    const lantern = seed % 2 === 0;
    const caravan = lantern ? 'Lantern Caravan' : 'Rune Caravan';
    const cargo = (lantern ? ['bandage', 'herb'] : ['ore', 'rune_fire']).map(id => RS.ITEMS[id]);
    const guards = guardKinds.map(kind => RS.ENEMY_TYPES[kind]);
    if (cargo.concat(guards).some(def => !def || !def.name)) return null;
    const escort = guards.map((guard, i) => (i === 0 ? 'Elite ' : '') + guard.name);
    return Object.freeze({
      regionId, seed,
      title: 'Word from ' + region.name + ' — the ' + caravan + ' carries ' +
        cargo[0].name + ' and ' + cargo[1].name + '.',
      opportunity: escort.join(' · ') + ' — defeat all three guards to unlock the coffer.',
    });
  }

  function openingFor(regionId, seed) {
    return describeOpening(patternFor(regionId, seed));
  }

  // Full director plan for one launch seed: the opening rumor/opportunity
  // plus the existing seeded encounter rotation. Pure and storage-free.
  function plan(regionId, seed) {
    const s = ((seed >>> 0) || 1) >>> 0;
    const encounter = patternFor(regionId, s);
    return Object.freeze({
      regionId: String(regionId),
      seed: s,
      opening: describeOpening(encounter),
      encounter,
    });
  }

  // ---- Roadmap #14: explore → tension → combat → recovery pacing --------
  // The phase is a pure label over the genuine live context (the real player,
  // the real native enemy actors and their real states) plus one bounded
  // post-combat recovery timer. It adds no delay of its own, never spawns or
  // speeds events, and never touches rewards; WorldLife only uses it to defer
  // creation of a *due* scheduled world event during actual engaged combat or
  // the bounded recovery afterwards.
  const RECOVER_SECONDS = 6;    // bounded breather after the last real fight
  const TENSION_RADIUS = 1200;  // unengaged nearby hostile raises tension
  const ENGAGE_RADIUS = 1600;   // combat-state hostile this close counts engaged

  let pacingCtx = null;   // latest real {player, combat, raid} context
  let pacingRaid = null;
  let pacingPhase = 'explore';
  let pacingRecover = 0;
  let pacingAnchor = null;               // the foe that actually engaged us
  const pacingLastState = new WeakMap(); // enemy → last observed native state

  // Called once per real simulation frame (and once at raid start) by the
  // native world-life loop with its actual context. dt is the same frame dt.
  // Engagement is anchored on enemies that *newly* enter the native combat
  // state (real alerts, real transitions). A fight therefore ends when its
  // anchored foe dies or genuinely disengages — a pre-existing camp commotion
  // that never freshly alerted cannot hold the director in combat forever.
  function sync(dt, ctx) {
    const live = ctx && ctx.player && ctx.combat && Array.isArray(ctx.combat.enemies);
    pacingCtx = live ? ctx : null;
    pacingRaid = live ? (ctx.raid || null) : null;
    if (!live) { pacingPhase = 'explore'; pacingRecover = 0; pacingAnchor = null; return; }
    const raid = pacingRaid;
    if (raid && raid.state !== 'active') {
      pacingPhase = 'explore'; pacingRecover = 0; pacingAnchor = null; return;
    }
    const p = pacingCtx.player;
    const list = pacingCtx.combat.enemies;
    let engaged = false, tension = false, freshAlert = null;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive) continue;
      const prev = pacingLastState.get(e);
      pacingLastState.set(e, e.state);
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (e.state === 'combat') {
        if (prev !== 'combat' && !freshAlert && d <= ENGAGE_RADIUS) freshAlert = e;
        if (pacingAnchor === e && d <= ENGAGE_RADIUS) engaged = true;
      } else if (d <= TENSION_RADIUS) {
        tension = true;
      }
    }
    if (freshAlert) { pacingAnchor = freshAlert; pacingRecover = 0; }
    else if (pacingAnchor && (!pacingAnchor.alive || pacingAnchor.state !== 'combat'
      || Math.hypot(pacingAnchor.x - p.x, pacingAnchor.y - p.y) > ENGAGE_RADIUS)) {
      pacingAnchor = null;
      pacingRecover = RECOVER_SECONDS;
    }
    if (pacingAnchor && engaged) {
      pacingPhase = 'combat';
      return;
    }
    if (pacingRecover > 0) pacingRecover = Math.max(0, pacingRecover - (dt || 0));
    pacingPhase = pacingRecover > 0 ? 'recover' : (tension ? 'tension' : 'explore');
  }

  // Current pacing label for a raid. Foreign raids (not the synced live one)
  // always read the neutral explore label.
  function getPacing(raid) {
    if (raid && pacingRaid && raid !== pacingRaid) return Object.freeze({ phase: 'explore', raid: null });
    return Object.freeze({ phase: pacingPhase, raid: pacingRaid });
  }

  RS.AdventureDirector = Object.freeze({ patternFor: patternFor, openingFor: openingFor, plan: plan, PATTERNS: PATTERNS, sync: sync, getPacing: getPacing });
})();
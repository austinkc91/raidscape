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
  // One rumor per (regionId, seed): pick a genuine authored place from the
  // region's own continent profile and pair it with a deterministic opener
  // plus a role-specific opportunity hint. Pure function of (regionId, seed):
  // consumes no RNG, writes nothing, and legacy regions without a staged
  // profile deliberately yield null so callers keep their original briefs.
  const OPENING_OPENERS = Object.freeze([
    'A hooded scout swears',
    'Wardens keep muttering',
    'Old trail-tales insist',
    'A dusty manifest claims',
  ]);

  const OPENING_LEADS = Object.freeze({
    town: 'strangers keep offering coin for discreet work at {name}',
    spawn: 'caravans now slip through {name} only under cover of dawn',
    dungeon: 'a cracked seal beneath {name} keeps leaking strange light',
    boss: 'something huge has been circling {name} of late',
    resource: 'the marked trees near {name} point toward a hidden cache',
    landmark: 'the standing stones at {name} hum on windless nights',
    cave: 'fresh footprints keep echoing out of {name}',
    extract: 'a lantern at {name} has burned three nights without a keeper',
  });

  const OPENING_OPPORTUNITIES = Object.freeze({
    town: 'Locals pay for discreet help — ask around before you commit.',
    spawn: 'Trade convoys move at first light; early eyes see farthest.',
    dungeon: 'The old seal is failing. Whatever leaked out is still down there.',
    boss: 'Track the circling before it circles back.',
    resource: 'Follow the markings — that cache was hidden for a reason.',
    landmark: 'Stone-singers gather at dusk. So does everything else.',
    cave: 'The echoes are recent. Someone — or something — just left.',
    extract: 'An unattended lantern marks a ready way out. Use it well.',
  });

  const OPENING_FALLBACK_LEAD = 'whispers keep gathering around {name}';
  const OPENING_FALLBACK_OPPORTUNITY = 'Read the land before you read anything else.';

  function openingFor(regionId, seed) {
    if (!regionId || !RS.ContinentData || typeof RS.ContinentData.getRegion !== 'function') return null;
    let profile = null;
    try { profile = RS.ContinentData.getRegion(regionId) || null; } catch (e) { profile = null; }
    const places = profile && Array.isArray(profile.places) ? profile.places : null;
    if (!places || !places.length) return null;
    const s = ((seed >>> 0) || 1) >>> 0;
    const place = places[s % places.length];
    const opener = OPENING_OPENERS[(s >>> 2) % OPENING_OPENERS.length];
    const lead = (OPENING_LEADS[place.role] || OPENING_FALLBACK_LEAD).replace('{name}', place.name);
    return Object.freeze({
      regionId: String(regionId),
      seed: s,
      placeId: place.id,
      placeName: place.name,
      title: opener + ' ' + lead,
      opportunity: OPENING_OPPORTUNITIES[place.role] || OPENING_FALLBACK_OPPORTUNITY,
    });
  }

  // Full director plan for one launch seed: the opening rumor/opportunity
  // plus the existing seeded encounter rotation. Pure and storage-free.
  function plan(regionId, seed) {
    const s = ((seed >>> 0) || 1) >>> 0;
    return Object.freeze({
      regionId: String(regionId),
      seed: s,
      opening: openingFor(regionId, s),
      encounter: patternFor(regionId, s),
    });
  }

  RS.AdventureDirector = Object.freeze({ patternFor: patternFor, openingFor: openingFor, plan: plan, PATTERNS: PATTERNS });
})();
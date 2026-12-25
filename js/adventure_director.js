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

  // ---- Roadmap #10/#10: functional hub characters & services -----------
  // Physical Greenwarden service points authored on the pilot continent
  // profile (world_continent_profiles.js `hubServices`) plus the Starwatch
  // Scout relay authored on the physical Aurora profile
  // (world_physical_aurora.js `hubServices`). Every interaction
  // here is real state, not flavor text: the Lorekeeper offers and accepts a
  // genuinely registered optional quest through RS.Quests; the Quartermaster
  // barter runs on the native Camp supplies catalog priced in coins CARRIED
  // IN THE RAID PACK (never the bank/save — no silent debit, exact rollback
  // on any failed or partial supply credit); the Trail Guide and the Starwatch
  // Scout point at a real currently-open extraction zone from the live raid.
  // No dependency on the #29 travel graph — the guides read raid.zones
  // directly. Aurora's Archivist and Provisioner pads are authored markers
  // only and stay inert until their services actually exist.
  const HUB_SERVICE_REACH = 240; // px — standing at an authored approach point
  const LOREKEEPER_QUEST_ID = 'lorekeeper_verdant_tally';

  // Display and acceptance both resolve the first unpaid chapter. A ready
  // quest still belongs to the player until the journal payout commits.
  function lorekeeperQuest() {
    let def = RS.Quests.get(LOREKEEPER_QUEST_ID);
    while (def && RS.Quests.status(def.id) === 'complete') {
      const next = RS.Quests.list.find(q => q.giverId === 'verdant:quest' && q.requiresQuest === def.id);
      if (!next) break;
      def = next;
    }
    return def;
  }

  // Roles with a real implementation per region. Aurora's Starwatch Archivist
  // (quest) and Starwatch Provisioner (provision) pads are authored walk-up
  // markers with no functional quest or shop yet, so only the Scout relay is
  // live there; those pads must stay inert — never a foreign quest giver or
  // shop. Verdant keeps all three genuine Greenwarden services.
  const HUB_SERVICE_ROLES = Object.freeze({
    verdant: Object.freeze(['quest', 'provision', 'relay']),
    aurora: Object.freeze(['relay'])
  });

  function implementedHubService(regionId, svc) {
    const roles = HUB_SERVICE_ROLES[regionId];
    return !!(svc && svc.regionId === regionId && Array.isArray(roles) && roles.indexOf(svc.role) >= 0);
  }

  // Same genuine live-context predicates for every region: this exact game
  // object on the raid screen, not in a dungeon, the live world/player/raid/
  // pack identities, a living healthy player, an active outcome-free raid and
  // the profile actually bound to the live region. Region-agnostic, but the
  // profile id must still agree with the live region id.
  function hubServicesFor(args) {
    const game = window.__game;
    const { world, player, raid, lootSys } = args || {};
    if (!game || game.screen !== 'raid' || game.state.screen !== 'raid' ||
        game.insideDungeon || game.state.insideDungeon || !world || world.isDungeon ||
        world !== game.world || player !== game.player || raid !== game.raid ||
        !player?.alive || !(player.hp > 0) || raid?.state !== 'active' || raid.outcome ||
        raid.region !== world.region ||
        (lootSys && lootSys !== game.lootSys)) return null;
    const profile = world.continentProfile;
    if (!profile || profile.id !== world.region?.id || profile !== raid.region.continentProfile) return null;
    return Array.isArray(profile.hubServices) ? profile.hubServices : null;
  }

  function nearbyHubService(args) {
    const services = hubServicesFor(args);
    const regionId = args && args.world && args.world.region && args.world.region.id;
    return services?.find(svc => implementedHubService(regionId, svc) && serviceInReach(args.player, svc)) || null;
  }

  function hubServiceAt(args, serviceId) {
    const services = hubServicesFor(args);
    if (!services) return null;
    const regionId = args && args.world && args.world.region && args.world.region.id;
    for (let i = 0; i < services.length; i++) {
      if (implementedHubService(regionId, services[i]) && services[i].id === serviceId) return services[i];
    }
    return null;
  }

  function serviceInReach(player, svc) {
    if (!player || !svc || typeof svc.x !== 'number' || typeof svc.y !== 'number') return false;
    const px = typeof player.x === 'number' ? player.x : NaN;
    const py = typeof player.y === 'number' ? player.y : NaN;
    return Math.hypot(px - svc.x, py - svc.y) <= HUB_SERVICE_REACH;
  }

  // Nearest genuinely open extraction zone from the player's physical spot.
  function guideRouteFor(player, raid) {
    const zones = raid && Array.isArray(raid.zones) ? raid.zones : null;
    if (!zones || !player) return null;
    let best = null;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (!z || !z.open || typeof z.x !== 'number' || typeof z.y !== 'number') continue;
      const distance = Math.max(1, Math.round(Math.hypot(player.x - z.x, player.y - z.y)));
      if (!best || distance < best.distance) {
        best = { zoneId: z.id, name: z.name || z.id, code: z.code || null, distance: distance };
      }
    }
    return best;
  }

  function interactHubService(serviceId, args) {
    const player = args && args.player;
    const svc = hubServiceAt(args, serviceId);
    if (!svc) return { ok: false, msg: 'No such hub service.' };
    if (!serviceInReach(player, svc)) {
      return { ok: false, serviceId: svc.id, msg: 'Walk closer to the ' + svc.name + ' first.' };
    }
    if (svc.role === 'quest') {
      if (!RS.Quests || typeof RS.Quests.get !== 'function') return { ok: false, msg: 'The journal is shut.' };
      const def = lorekeeperQuest();
      if (!def) return { ok: false, msg: 'The Lorekeeper has no words for you today.' };
      const status = typeof RS.Quests.status === 'function' ? RS.Quests.status(def.id) : 'not_started';
      const line = status === 'ready' ? 'Turn in ' + def.title + ' in your quest journal to collect your reward.' :
        def.dialogue && (status === 'in_progress' ? def.dialogue.inProgress : status === 'complete' ? def.dialogue.complete : def.dialogue.intro);
      if (status !== 'not_started') {
        return { ok: true, serviceId: svc.id, service: svc.name, status: status, offer: null, line: line || def.summary };
      }
      return { ok: true, serviceId: svc.id, service: svc.name, status: status,
        offer: { questId: def.id, title: def.title, summary: def.summary, line: line || def.summary } };
    }
    if (svc.role === 'provision') {
      if (!RS.Shop || typeof RS.Shop.catalog !== 'function') return { ok: false, msg: 'The Quartermaster\u2019s crates are sealed.' };
      return { ok: true, serviceId: svc.id, service: svc.name, shop: 'supplies', entries: RS.Shop.catalog('supplies') || [] };
    }
    if (svc.role === 'relay') {
      const route = guideRouteFor(player, args && args.raid);
      if (!route) return { ok: false, serviceId: svc.id, msg: 'No open trail from here yet.' };
      return { ok: true, serviceId: svc.id, service: svc.name, route: route,
        line: 'The ' + (route.name || route.zoneId) + ' road is open — ' + route.distance + ' px from where you stand.' };
    }
    return { ok: false, serviceId: svc.id, msg: 'The ' + svc.name + ' keeps silent.' };
  }

  function acceptHubQuest(serviceId, questId, args) {
    const svc = hubServiceAt(args, serviceId);
    if (!svc || svc.role !== 'quest') return { ok: false, msg: 'Not a quest giver.' };
    if (!serviceInReach(args && args.player, svc)) return { ok: false, msg: 'Walk closer first.' };
    if (!RS.Quests || typeof RS.Quests.start !== 'function') return { ok: false, msg: 'The journal is shut.' };
    if (!questId || questId !== lorekeeperQuest()?.id || RS.Quests.status(questId) !== 'not_started') {
      return { ok: false, msg: 'The Lorekeeper does not offer that.' };
    }
    const res = RS.Quests.start(questId);
    if (!res || !res.ok) return { ok: false, msg: (res && res.msg) || 'The offer slipped away.' };
    return { ok: true, serviceId: svc.id, questId: questId, status: RS.Quests.status(questId) };
  }

  // RaidInventory.count returns only the first stack. Barter checks the whole pack.
  function packTotal(items, id) {
    return items.reduce((total, stack) => stack.id === id ? total + stack.count : total, 0);
  }

  // Debit exactly n carried coins from the raid pack stacks. Pure pack
  // mutation — the bank/save is never consulted. Returns false (untouched)
  // when the carried coins cannot cover n.
  function takeCarriedCoins(inv, n) {
    let need = n;
    for (let i = 0; i < inv.items.length && need > 0; i++) {
      const st = inv.items[i];
      if (!st || st.id !== 'coins') continue;
      const t = Math.min(need, st.count);
      st.count -= t;
      need -= t;
    }
    if (need > 0) return false;
    for (let i = inv.items.length - 1; i >= 0; i--) {
      if (inv.items[i].id === 'coins' && inv.items[i].count <= 0) inv.items.splice(i, 1);
    }
    return true;
  }

  function buyHubSupply(serviceId, entryId, args) {
    const svc = hubServiceAt(args, serviceId);
    if (!svc || svc.role !== 'provision') return { ok: false, msg: 'Not a trading post.' };
    if (!serviceInReach(args && args.player, svc)) return { ok: false, msg: 'Walk closer first.' };
    if (!RS.Shop || typeof RS.Shop.catalog !== 'function') return { ok: false, msg: 'The crates are sealed.' };
    const inv = args && args.lootSys && args.lootSys.inv;
    if (!inv || !Array.isArray(inv.items)) {
      return { ok: false, msg: 'Your pack is empty-handed.' };
    }
    const entry = (RS.Shop.catalog('supplies') || []).find(e => e && e.id === entryId);
    if (!entry || !entry.itemId || !(entry.price > 0)) {
      return { ok: false, msg: 'The Quartermaster does not barter that.' };
    }
    const qty = entry.qty || 1;
    const carried = packTotal(inv.items, 'coins');
    if (carried < entry.price) {
      return { ok: false, msg: 'Carry ' + entry.price + ' coin for that \u2014 you have ' + carried + '.' };
    }
    // Genuine carried-coin barter: debit only raid-pack coins FIRST, then run
    // the native capacity check against the post-debit pack — spending the
    // carried coins can remove the coin stack and free exactly that slot. Any
    // failed/insufficient capacity, refusal, short or silent credit restores
    // the exact pre-debit snapshot — true atomic rollback even against a
    // mocked add — and nothing here writes a save.
    const snapshot = inv.items.map(st => ({ ...st }));
    if (!takeCarriedCoins(inv, entry.price)) {
      inv.items = snapshot;
      return { ok: false, msg: 'The coin purse slipped.' };
    }
    if (typeof inv.maxFit === 'function' && inv.maxFit(entry.itemId, qty) < qty) {
      inv.items = snapshot;
      return { ok: false, msg: 'No room in your pack for ' + qty + ' \u00d7 ' + entry.itemId + '.' };
    }
    // Credit verification uses the ACTUAL inventory delta, never the return
    // value alone: a delegated add that reports qty without crediting anything
    // (or under-credits) must roll the coins back too.
    const before = packTotal(inv.items, entry.itemId);
    let reported = 0;
    try { reported = inv.add(entry.itemId, qty, { noCollectionCredit: true }) || 0; } catch (e) { reported = 0; }
    const added = packTotal(inv.items, entry.itemId) - before;
    const coinsLeft = packTotal(inv.items, 'coins');
    if (reported !== qty || added !== qty || carried - coinsLeft !== entry.price) {
      inv.items = snapshot;
      return { ok: false, msg: 'The Quartermaster\u2019s count slipped \u2014 your coin is back.' };
    }
    return { ok: true, serviceId: svc.id, entryId: entry.id, itemId: entry.itemId, qty: qty,
      coinsSpent: entry.price, coinsLeft };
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

  let pacingWorld = null;
  let pacingRaid = null;
  let pacingPhase = 'explore';
  let pacingRecover = 0;

  function sync(dt, ctx) {
    const list = ctx?.combat?.enemies;
    const raid = ctx?.raid || null;
    const world = ctx?.world || ctx?.combat?.world || null;
    const live = ctx?.player && Array.isArray(list) && (!raid || raid.state === 'active');
    if (!live || raid !== pacingRaid || world !== pacingWorld) {
      // A legal same-raid overworld gate crossing preserves the genuine
      // remaining recovery breather instead of resetting it; the new world's
      // real roster still takes precedence below (immediate destination
      // engagement starts fresh combat/recovery as intended). Every other
      // identity change (new/foreign raid, stop, dungeon world) clears the
      // stale label and timer exactly as before.
      const sameRaidOverworldCrossing = live && raid === pacingRaid &&
        pacingWorld && !pacingWorld.isDungeon && world && !world.isDungeon &&
        pacingPhase === 'recover' && pacingRecover > 0;
      if (!sameRaidOverworldCrossing) {
        pacingPhase = 'explore';
        pacingRecover = 0;
      }
      pacingRaid = live ? raid : null;
      pacingWorld = live ? world : null;
      if (!live) return;
    }

    // A single alert can engage a whole camp in the same combat update.
    // Use the current roster so neither ordering nor a fallen caller matters.
    const p = ctx.player;
    let tension = false;
    for (const e of list) {
      if (!e || !e.alive || e.removed) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      // Rival AI also uses the combat animation when fighting monsters.
      const fighting = e.isRivalRaider ? e.aiState === 'fight_player' : e.state === 'combat';
      if (fighting && d <= ENGAGE_RADIUS) {
        pacingPhase = 'combat';
        pacingRecover = 0;
        return;
      }
      if (d <= TENSION_RADIUS) tension = true;
    }

    if (pacingPhase === 'combat') pacingRecover = RECOVER_SECONDS;
    if (pacingRecover > 0) pacingRecover = Math.max(0, pacingRecover - (dt || 0));
    pacingPhase = pacingRecover > 0 ? 'recover' : (tension ? 'tension' : 'explore');
  }

  // Current pacing label for a raid. Foreign raids (not the synced live one)
  // always read the neutral explore label.
  function getPacing(raid) {
    if (raid && raid !== pacingRaid) return Object.freeze({ phase: 'explore', raid: null });
    return Object.freeze({ phase: pacingPhase, raid: pacingRaid });
  }

  RS.AdventureDirector = Object.freeze({ patternFor: patternFor, openingFor: openingFor, plan: plan, PATTERNS: PATTERNS,
    nearbyHubService, interactHubService: interactHubService, acceptHubQuest: acceptHubQuest, buyHubSupply: buyHubSupply,
    HUB_SERVICE_REACH: HUB_SERVICE_REACH, LOREKEEPER_QUEST_ID: LOREKEEPER_QUEST_ID, sync: sync, getPacing: getPacing });
})();
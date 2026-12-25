// Raidscape — first-discovery XP, place registry, minimap markers and the full
// world-map atlas. A place pays Agility XP once (recorded in the versioned save
// by js/save.js); discovered places are marked with their icon and name on the
// minimap and in the atlas, while undiscovered ones stay hidden under the fog.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U || { clamp: function (v, a, b) { return Math.max(a, Math.min(b, v)); } };
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------- categories
  const CATS = {
    biome:      { label: 'Biome',         icon: 'disc_biome',      xp: 60,  coins: 80,  color: '#9fdc8a' },
    landmark:   { label: 'Landmark',      icon: 'disc_landmark',   xp: 75,  coins: 100, color: '#ffcf6b' },
    poi:        { label: 'Adventure POI', icon: 'disc_landmark',   xp: 100, coins: 150, color: '#ffd98a' },
    pass:       { label: 'Mountain Pass', icon: 'disc_landmark',   xp: 90,  coins: 150, color: '#d6ecff' },
    village:    { label: 'Village',       icon: 'disc_village',    xp: 110, coins: 150, color: '#ffd166' },
    lair:       { label: 'Boss Lair',     icon: 'disc_lair',       xp: 100, coins: 180, color: '#ff8a5c' },
    cave:       { label: 'Cave Entrance', icon: 'disc_cave',       xp: 70,  coins: 120, color: '#b9a0ff' },
    extraction: { label: 'Extraction',    icon: 'disc_extraction', xp: 50,  coins: 75,  color: '#8fe4a0' },
  };
  const CAT_ORDER = ['biome', 'village', 'pass', 'landmark', 'poi', 'cave', 'lair', 'extraction'];

  // Compact labels used on the tiny minimap. The full atlas shows full names.
  const LANDMARK_SHORT = {
    tower_frostpeak: 'Frostpeak', tower_oldwood: 'Oldwood', tower_haven: 'Haven',
    tree_drowned: 'Drowned', tree_grey: 'Grey Titan',
    shrine_dawn: 'Dawn', shrine_marsh: 'Marsh', shrine_lake: 'Lake',
    fire_frostpeak: 'Frost Fire', fire_silverwater: 'Silver Fire', fire_mirefen: 'Mire Fire',
  };
  const LANDMARK_COLOR = {
    tower: '#e9d7ae', dead_tree: '#c3ddbd', shrine: '#ffd98a', signal_fire: '#ff9a4c',
  };

  const MM_LABEL_CFG = {
    labelGap: 1.2, labelPadX: 1.7, labelPadY: 0.9, pillR: 1.6,
    pillBg: 'rgba(10,7,3,0.78)', pillStroke: null, pillLine: 0.6,
  };
  const MAP_LABEL_CFG = {
    labelGap: 4.5, labelPadX: 5, labelPadY: 2.4, pillR: 3,
    pillBg: 'rgba(18,12,6,0.84)', pillStroke: 'rgba(143,123,85,0.55)', pillLine: 1,
    far: true,
  };

  function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function zoneShort(name) {
    return String(name || '').replace(/\s+(Gate|Shrine|Stair)$/i, '');
  }

  // --------------------------------------------------------------- registry
  function buildPlaces(world) {
    const out = [];
    const regionId = (world.region && world.region.id) || 'isle';

    const biomes = world.continentProfile ? world.biomes : (RS.Biomes && RS.Biomes.list) ? RS.Biomes.list : [];
    for (let i = 0; i < biomes.length; i++) {
      const b = biomes[i];
      if (!b || !b.id || !b.label) continue;
      out.push({
        key: 'biome:' + b.id, kind: 'biome', id: b.id, regionId: regionId,
        name: b.name || b.id, short: String(b.short || b.name || b.id),
        x: b.label[0], y: b.label[1], r: 0, icon: CATS.biome.icon,
        color: b.labelColor || CATS.biome.color, xp: CATS.biome.xp,
        detect: 'biome', biomeId: b.id, ref: b,
      });
    }

    const villages = world.villages || RS.VILLAGES || [];
    for (let i = 0; i < villages.length; i++) {
      const v = villages[i];
      if (!v || !v.id) continue;
      out.push({
        key: 'village:' + v.id, kind: 'village', id: v.id, regionId: regionId,
        name: v.name || v.id, short: v.short || v.name || v.id,
        x: v.x, y: v.y, r: 0, icon: CATS.village.icon,
        color: v.labelColor || CATS.village.color, xp: CATS.village.xp,
        detect: 'village', ref: v,
      });
    }

    const passes = !world.continentProfile && (RS.Mountains && RS.Mountains.passes) ? RS.Mountains.passes : [];
    for (let i = 0; i < passes.length; i++) {
      const p = passes[i];
      if (!p || !p.id) continue;
      const anchor = (p.arches && p.arches[0]) ? p.arches[0]
        : (p.road && p.road.length ? { x: p.road[Math.floor(p.road.length / 2)][0], y: p.road[Math.floor(p.road.length / 2)][1] } : null);
      if (!anchor) continue;
      out.push({
        key: 'pass:' + p.id, kind: 'pass', id: p.id, regionId: regionId,
        name: p.name || p.id, short: p.short || p.name || p.id,
        x: anchor.x, y: anchor.y, r: 340, icon: CATS.pass.icon,
        color: CATS.pass.color, xp: CATS.pass.xp, coins: CATS.pass.coins,
        detect: 'circle', ref: p,
      });
    }

    const waterPois = !world.continentProfile && (RS.WorldWaterways && RS.WorldWaterways.WATER_POIS) || [];
    for (let i = 0; i < waterPois.length; i++) {
      const wp = waterPois[i];
      out.push({
        key: 'landmark:' + wp.id, kind: 'landmark', id: wp.id, regionId: regionId,
        name: wp.name, short: wp.short || wp.name,
        x: wp.x, y: wp.y, r: wp.r || 320, icon: CATS.landmark.icon,
        color: wp.color || '#78e6ff', xp: CATS.landmark.xp, detect: 'circle', ref: wp,
      });
    }
    const landmarks = world.landmarks || RS.LANDMARKS || [];
    for (let i = 0; i < landmarks.length; i++) {
      const l = landmarks[i];
      if (!l || !l.id) continue;
      out.push({
        key: 'landmark:' + l.id, kind: 'landmark', id: l.id, regionId: regionId,
        name: l.name || l.id, short: LANDMARK_SHORT[l.id] || l.name || l.id,
        x: l.x, y: l.y, r: Math.max(120, l.clearR || 220), icon: CATS.landmark.icon,
        color: l.glow || LANDMARK_COLOR[l.kind] || CATS.landmark.color,
        xp: CATS.landmark.xp, detect: 'circle', ref: l,
      });
    }

    const advPois = !world.continentProfile && (RS.WorldPois && RS.WorldPois.list) ? RS.WorldPois.list : [];
    for (let i = 0; i < advPois.length; i++) {
      const ap = advPois[i];
      if (!ap || !ap.id) continue;
      out.push({
        key: 'poi:' + ap.id, kind: 'poi', id: ap.id, regionId: regionId,
        name: ap.name || ap.id, short: ap.short || ap.name || ap.id,
        x: ap.x, y: ap.y, r: Math.max(150, ap.clearR || 220), icon: CATS.poi.icon,
        color: ap.color || CATS.poi.color,
        xp: ap.xp || CATS.poi.xp, coins: ap.coins || CATS.poi.coins,
        detect: 'circle', ref: ap,
      });
    }

    const lairs = world.bossLairs || RS.BOSS_LAIRS || [];
    for (let i = 0; i < lairs.length; i++) {
      const l = lairs[i];
      if (!l || !l.id) continue;
      out.push({
        key: 'lair:' + l.id, kind: 'lair', id: l.id, regionId: regionId,
        name: l.name || l.id, short: l.short || l.name || l.id,
        x: l.x, y: l.y, r: (l.radius || 560) + 12, icon: CATS.lair.icon,
        color: l.color || CATS.lair.color, xp: CATS.lair.xp, detect: 'circle', ref: l,
      });
    }

    const caves = world.caveEntrances || RS.CAVE_ENTRANCES || RS.DUNGEONS || [];
    for (let i = 0; i < caves.length; i++) {
      const d = caves[i];
      if (!d || !d.id) continue;
      out.push({
        key: 'cave:' + d.id, kind: 'cave', id: d.id, regionId: regionId,
        name: d.name || d.id, short: d.short || d.name || d.id,
        x: d.x, y: d.y, r: Math.max(140, d.clearR || 230), icon: CATS.cave.icon,
        color: d.glow || CATS.cave.color, xp: CATS.cave.xp, detect: 'circle', ref: d,
      });
    }

    const travel=(world.containers||[]).find(c=>c.continentTravel);
    if(travel)out.push({key:'landmark:continent-trail-'+regionId,kind:'landmark',id:'continent-trail-'+regionId,regionId,
      name:travel.name,short:travel.name,x:travel.x,y:travel.y,r:220,icon:CATS.landmark.icon,color:'#c5e6a0',
      xp:CATS.landmark.xp,detect:'circle',ref:travel});
    for(const portal of (world.containers||[]).filter(c=>c.continentCampaign)){
      out.push({key:'landmark:'+portal.continentCampaign,kind:'landmark',id:portal.continentCampaign,regionId,
        name:portal.name,short:portal.name,x:portal.x,y:portal.y,r:220,icon:CATS.landmark.icon,color:'#d6aaff',
        xp:CATS.landmark.xp,detect:'circle',ref:portal});
    }
    const zones = world.zones || RS.ZONES || [];
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (!z || !z.id) continue;
      out.push({
        key: 'zone:' + regionId + ':' + z.id, kind: 'extraction', id: z.id, regionId: regionId,
        name: z.name || z.id, short: zoneShort(z.name || z.id),
        x: z.x, y: z.y, r: Math.max((z.radius || 84) + 10, (RS.SpawnUnlocks && RS.SpawnUnlocks.EXTRACTION_DISCOVER_R) || 380), icon: CATS.extraction.icon,
        color: CATS.extraction.color, xp: CATS.extraction.xp, detect: 'circle', ref: z,
      });
    }
    for (let i = 0; i < out.length; i++) {
      out[i].shortUpper = String(out[i].short || out[i].name || '').toUpperCase();
    }
    return out;
  }

  function placesFor(world) {
    if (!world || world.isDungeon) return [];
    if (world._discPlaces) return world._discPlaces;
    const places = buildPlaces(world);
    world._discPlaces = places;
    return places;
  }

  function findPlace(world, key) {
    const places = placesFor(world);
    for (let i = 0; i < places.length; i++) if (places[i].key === key) return places[i];
    return null;
  }

  function isBiomeDiscovered(id) {
    return !!(RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered('biome:' + id));
  }
  function isVillageDiscovered(id) {
    return !!(RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered('village:' + id));
  }

  // ------------------------------------------------------------- detection
  function reaches(place, world, player) {
    if (!place || !player) return false;
    if (place.kind === 'biome') {
      const b = world.biomeAt ? world.biomeAt(player.x,player.y) : (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at(player.x, player.y) : null;
      return !!(b && b.id === place.biomeId);
    }
    if (place.kind === 'village') {
      if (!RS.World || !RS.World.inTown || !place.ref) return false;
      const pad = (RS.TOWN && RS.TOWN.arrivePad) || 30;
      return RS.World.inTown(place.ref, player.x, player.y, pad);
    }
    const dx = player.x - place.x, dy = player.y - place.y;
    return dx * dx + dy * dy <= place.r * place.r;
  }

  // Bounded retry bookkeeping for per-frame discovery attempts: the proximity
  // update runs every frame, so a repeated storage (quota) denial must not be
  // retried at frame rate forever. Each denied commit for a place key backs
  // off exponentially (2s doubling to 64s) and gives up after 10 tries; the
  // place stays undiscovered so a later session/reload can still award it.
  const RETRY_BASE_MS = 2000;
  const RETRY_MAX_MS = 64000;
  const RETRY_MAX_TRIES = 10;
  const awardRetry = Object.create(null); // key -> { tries, nextAt }

  function retryAllowed(key) {
    const st = awardRetry[key];
    if (!st) return true;
    if (st.tries >= RETRY_MAX_TRIES) return false;
    return Date.now() >= st.nextAt;
  }

  function noteAwardFailure(key) {
    const st = awardRetry[key] || (awardRetry[key] = { tries: 0, nextAt: 0 });
    st.tries++;
    const backoff = Math.min(RETRY_BASE_MS * Math.pow(2, st.tries - 1), RETRY_MAX_MS);
    st.nextAt = Date.now() + backoff;
  }

  // ---- Frontier Route Passport (P110) -------------------------------------
  // Observational charting of the ACTUAL generated, same-world, directed
  // continent gates. Status is read-only and derived from world.containers
  // matched against the authored travel graph — forged, foreign-region,
  // unknown-route or anchor-displaced entries are excluded, with no default
  // fallback list. Charting writes exactly one Save mark per distinct side
  // (route-survey:<regionId>:<routeId>:<destination>) through the same
  // transactional commit + bounded retry contract used for places; it never
  // pays XP, coins, Waystones, quests or the onAward hook, and the legacy
  // continent-trail landmark award is untouched.
  function routeSurveyKey(regionId, routeId, destination) {
    return 'route-survey:' + regionId + ':' + routeId + ':' + destination;
  }

  function travelGraph() {
    return (RS.ContinentTravelGraph && typeof RS.ContinentTravelGraph.travelLinks === 'function')
      ? RS.ContinentTravelGraph : null;
  }

  // Real generated gates of this world that match an authored link for this
  // region, deduped by distinct side. Mirrors the gate validation identity
  // (portal enter gate, exact region, finite coords, r 72, link anchor).
  function routeGates(world, observer) {
    const out = [];
    if (!world || world.isDungeon || !Array.isArray(world.containers)) return out;
    const regionId = world.region && world.region.id;
    if (typeof regionId !== 'string' || !regionId || typeof world.isBlocked !== 'function') return out;
    const G = travelGraph();
    if (!G) return out;
    const links = G.travelLinks(regionId) || [];
    const seen = Object.create(null);
    for (let i = 0; i < world.containers.length; i++) {
      const g = world.containers[i];
      if (!g || g.continentTravel !== true || g.portal !== true || g.portalKind !== 'enter') continue;
      if (g.regionId !== regionId) continue; // foreign or missing side
      if (typeof g.routeId !== 'string' || typeof g.destination !== 'string') continue;
      if (!Number.isFinite(g.x) || !Number.isFinite(g.y) || g.r !== 72) continue;
      if (g.zoneId !== 'continent-gate:' + g.routeId + ':' + regionId) continue;
      // Per-frame charting only needs nearby gates. Status checks every side.
      if (observer && Math.hypot(observer.x - g.x, observer.y - g.y) > g.r + 45) continue;
      let link = null;
      for (let j = 0; j < links.length; j++) {
        if (links[j].source === regionId && links[j].routeId === g.routeId && links[j].destination === g.destination) { link = links[j]; break; }
      }
      if (!link) continue; // forged or unknown route — not part of the passport
      if (!Number.isFinite(link.x) || !Number.isFinite(link.y)) continue;
      if (Math.hypot(g.x - link.x, g.y - link.y) > 960) continue; // displaced fake
      // Match ContinentTravel.validate's physical clearance independently of locks.
      if (world.isBlocked(g.x, g.y, 22)) continue;
      const side = g.routeId + '>' + g.destination;
      if (seen[side]) continue;
      seen[side] = true;
      out.push({ gate: g, link: link, regionId: regionId, key: routeSurveyKey(regionId, g.routeId, g.destination) });
    }
    return out;
  }

  // Read-only passport status for the live world. `open` reflects the real
  // travelCheck (locked gates may legitimately be charted — observational).
  function routePassportStatus(world) {
    const regionId = (world && world.region && world.region.id) || '';
    const gates = routeGates(world);
    const G = travelGraph();
    let charted = 0;
    const list = [];
    for (let i = 0; i < gates.length; i++) {
      const e = gates[i];
      const ch = !!(RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered(e.key));
      if (ch) charted++;
      let open = false;
      if (G) {
        const check = G.travelCheck(regionId, e.gate.destination, e.gate.routeId);
        open = !!(check && check.ok);
      }
      list.push({
        key: e.key, routeId: e.gate.routeId, destination: e.gate.destination,
        name: e.gate.name || (e.link && e.link.name) || e.gate.routeId,
        charted: ch, open: open,
      });
    }
    return { regionId: regionId, total: list.length, charted: charted, gates: list };
  }

  // Chart one passport side as a single durable transactional Save mark with
  // zero reward side effects. An outer Save transaction owns storage: never
  // touch it. Denied commits roll back exactly and reuse the existing
  // per-key bounded retry (2s doubling to 64s, max 10 tries).
  function chartRouteSide(key) {
    const S = RS.Save;
    if (typeof S.txBegin !== 'function' || typeof S.txCommit !== 'function' || typeof S.txAbort !== 'function') return false;
    S.txBegin();
    try {
      // false means already charted or invalid key — a no-op, not a storage
      // failure, so it must not poison the retry state.
      if (!S.markDiscovered(key)) { S.txAbort(); return false; }
      if (typeof S.isDiscovered === 'function' && !S.isDiscovered(key)) throw { mismatch: true };
      if (S.txCommit() === false) throw { commit: true };
    } catch (err) {
      try { S.txAbort(); } catch (e2) { /* snapshot already restored */ }
      noteAwardFailure(key);
      return false;
    }
    return true;
  }

  // Per-frame passport proximity check for the actual living raider in this
  // overworld: normal gate reach (same r+45 band as gate validation), legal
  // position, never inside a dungeon. No awards, no announcements.
  function chartRoutePassport(world, player) {
    if (!world || !player || player.alive === false) return;
    if (!Number.isFinite(player.x) || !Number.isFinite(player.y)) return;
    if (!RS.Save || !RS.Save.markDiscovered || !RS.Save.isDiscovered) return;
    if (typeof RS.Save.txOpen === 'function' && RS.Save.txOpen()) return; // outer tx owns storage
    if (typeof world.segBlocked !== 'function') return;
    const radius = player.r == null ? RS.CFG.player.radius : player.r;
    if (!Number.isFinite(radius) || radius <= 0) return;
    const entries = routeGates(world, player);
    if (!entries.length) return;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i], g = e.gate;
      if (RS.Save.isDiscovered(e.key)) continue;
      if (!retryAllowed(e.key)) continue; // bounded backoff after denied commits
      if (world.isBlocked(player.x, player.y, radius)) continue;
      if (world.segBlocked(player.x, player.y, g.x, g.y)) continue;
      chartRouteSide(e.key);
    }
  }

  // ------------------------------------------------------ Chartmaker's Ridge
  // Pure, read-only projection of the earned Siren Tide Chart story checkpoint
  // into an optional local-map route trace. No writes of any kind (no save,
  // no world.paths, no place flags): the trace is chart ink — a remembered
  // sketch — and every step must sit on real generated world.paths edges.

  const CHARTMAKER_CHART_ID = 'storm_siren_tide_chart';
  const CHARTMAKER_TRAIL_ID = 'storm-galehold-tempest-ridge-trail';

  function chartPtEq(a, b) {
    return Array.isArray(a) && Array.isArray(b) && a.length === 2 && b.length === 2 &&
      a[0] === b[0] && a[1] === b[1];
  }

  function chartPtsEq(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!chartPtEq(a[i], b[i])) return false;
    return true;
  }

  // Undirected adjacency set of every authored road edge, both orientations.
  function chartEdgeSet(paths) {
    const edges = new Set();
    for (let i = 0; i < paths.length; i++) {
      const r = paths[i];
      if (!Array.isArray(r)) continue;
      for (let j = 0; j + 1 < r.length; j++) {
        const a = r[j], b = r[j + 1];
        if (!Array.isArray(a) || !Array.isArray(b)) continue;
        if (!Number.isFinite(a[0]) || !Number.isFinite(a[1])) continue;
        if (!Number.isFinite(b[0]) || !Number.isFinite(b[1])) continue;
        edges.add(a[0] + '|' + a[1] + '>' + b[0] + '|' + b[1]);
        edges.add(b[0] + '|' + b[1] + '>' + a[0] + '|' + a[1]);
      }
    }
    return edges;
  }

  // Every consecutive pair of the chain must be a real road edge (either
  // direction); duplicate hops and gaps fail closed.
  function chartChainVerified(edges, pts) {
    if (!Array.isArray(pts) || pts.length < 2) return false;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      if (chartPtEq(a, b)) return false; // duplicate hop
      if (!edges.has(a[0] + '|' + a[1] + '>' + b[0] + '|' + b[1])) return false;
    }
    return true;
  }

  function chartPlaceDiscovered(key) {
    return !!(RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered(key));
  }

  function chartmakerEligible(world) {
    if (!world || world.isDungeon) return false;
    if (!world.region || world.region.id !== 'storm') return false;
    if (!world.continentProfile) return false; // native profile only
    if (!RS.Save || typeof RS.Save.isStoryCheckpointEarned !== 'function') return false;
    return !!RS.Save.isStoryCheckpointEarned('storm', CHARTMAKER_CHART_ID);
  }

  // Returns {choice,fromKey,toKey,points,discovered,recommended} or null.
  // scout: Siren's Teeth road straight into Galehold Grotto.
  // push:  that road + the Grotto terrace spur + the native ridge trail +
  //        the reversed summit spur into the Tomb — every junction on real
  //        generated paths; unknown shape, missing road or tampered endpoint
  //        fails closed to null. Pure read.
  function chartmakerRoute(world, choice) {
    if (choice !== 'scout' && choice !== 'push') return null;
    if (!chartmakerEligible(world)) return null;
    const paths = world.paths;
    if (!Array.isArray(paths) || !paths.length) return null;
    const start = findPlace(world, 'landmark:storm-landmark');
    const grotto = findPlace(world, 'cave:storm-cave');
    const tomb = findPlace(world, 'cave:storm-dungeon');
    if (!start || !grotto || !tomb) return null;
    const startPt = [start.x, start.y];
    const grottoPt = [grotto.x, grotto.y];
    const tombPt = [tomb.x, tomb.y];
    if (!Number.isFinite(startPt[0]) || !Number.isFinite(startPt[1])) return null;
    if (!Number.isFinite(grottoPt[0]) || !Number.isFinite(grottoPt[1])) return null;
    if (!Number.isFinite(tombPt[0]) || !Number.isFinite(tombPt[1])) return null;

    const scout = paths.find(function (r) {
      return Array.isArray(r) && r.length >= 2 &&
        chartPtEq(r[0], startPt) && chartPtEq(r[r.length - 1], grottoPt);
    });
    if (!scout) return null;
    const edges = chartEdgeSet(paths);
    if (!chartChainVerified(edges, scout)) return null;
    const grottoKnown = chartPlaceDiscovered(grotto.key);

    if (choice === 'scout') {
      return {
        choice: 'scout', fromKey: start.key, toKey: grotto.key,
        points: scout.slice(),
        discovered: grottoKnown,
        recommended: !grottoKnown,
      };
    }

    // push — the ridge trail itself must be an actually generated path.
    const scenic = Array.isArray(world.continentProfile.localScenicRoutes)
      ? world.continentProfile.localScenicRoutes.find(function (r) {
          return r && r.id === CHARTMAKER_TRAIL_ID;
        })
      : null;
    if (!scenic || !Array.isArray(scenic.points) || scenic.points.length < 2) return null;
    if (!paths.some(function (r) { return Array.isArray(r) && chartPtsEq(r, scenic.points); })) return null;
    const scenicStart = scenic.points[0];
    const scenicEnd = scenic.points[scenic.points.length - 1];
    const spurFrom = paths.find(function (r) {
      return Array.isArray(r) && r.length >= 1 &&
        chartPtEq(r[0], grottoPt) && r.some(function (q) { return chartPtEq(q, scenicStart); });
    });
    const spurTo = paths.find(function (r) {
      return Array.isArray(r) && r.length >= 1 &&
        chartPtEq(r[0], tombPt) && r.some(function (q) { return chartPtEq(q, scenicEnd); });
    });
    if (!spurFrom || !spurTo) return null;
    const iFrom = spurFrom.findIndex(function (q) { return chartPtEq(q, scenicStart); });
    const iTo = spurTo.findIndex(function (q) { return chartPtEq(q, scenicEnd); });
    if (iFrom < 0 || iTo < 0) return null;
    const points = scout.slice()
      .concat(spurFrom.slice(1, iFrom + 1))
      .concat(scenic.points.slice(1))
      .concat(spurTo.slice(0, iTo).reverse());
    if (points.length < 3) return null;
    if (!chartPtEq(points[0], startPt) || !chartPtEq(points[points.length - 1], tombPt)) return null;
    if (!chartChainVerified(edges, points)) return null;
    const tombKnown = chartPlaceDiscovered(tomb.key);
    return {
      choice: 'push', fromKey: start.key, toKey: tomb.key,
      points: points,
      discovered: tombKnown,
      recommended: grottoKnown && !tombKnown,
    };
  }

  // Mark a place in the save and pay its Agility XP + first-discovery coins,
  // and unlock any Waystone drop point tied to that location.
  //
  // Durable transaction (same contract as quest turn-in / enchanting): the
  // discovery mark, XP, exact checked coin credit and Waystone unlock all
  // stage in memory inside one Save.tx* window; autosaves are deferred and
  // the single txCommit write is the only observable durable outcome. Every
  // staged effect is verified against the ACTUAL stored state before commit
  // (exact coin delta, real Agility XP delta under the native skill multiplier
  // contract, waystone really unlocked), so a silent no-op or mismatch can
  // never pass as a paid award. On any throw, mismatch or storage failure
  // txAbort() restores the exact pre-award profile, no entry is returned, no
  // onAward hook or announcement fires, and the place stays undiscovered so a
  // retry after recovery grants the reward exactly once — no lost legitimate
  // reward, no duplicate.
  function award(place) {
    if (!place || !RS.Save || !RS.Save.markDiscovered) return null;
    const S = RS.Save;
    if (typeof S.txBegin !== 'function' || typeof S.txCommit !== 'function' || typeof S.txAbort !== 'function') {
      return null; // no transaction support — refuse rather than risk a partial award
    }
    const cat = CATS[place.kind] || {};
    const xp = Math.round(place.xp || cat.xp || 0);
    const coins = Math.round(place.coins != null ? place.coins : (cat.coins || 0));
    const canXp = xp > 0 && RS.Skills && typeof RS.Skills.addXp === 'function';
    const canCoins = coins > 0 && typeof S.addToStash === 'function';
    const canWaystone = !!RS.SpawnPoints && typeof RS.SpawnPoints.forDiscovery === 'function' &&
      typeof S.unlockWaystone === 'function';
    S.txBegin();
    let unlockedWaystone = null;
    try {
      // Mark first: false means already discovered (or invalid key) — a plain
      // no-op, not a storage failure, so it must not poison the retry state.
      if (!S.markDiscovered(place.key)) throw { already: true };
      if (typeof S.isDiscovered === 'function' && !S.isDiscovered(place.key)) {
        throw { mismatch: true }; // mark reported success but did not land
      }
      // XP: verify the ACTUAL stored delta against the exact delta the native
      // skill contract must produce — addXp's return is levels gained, and the
      // native path scales the amount by opts.xpMul (we pin 1) times any diary
      // xpMul perk (gatherXpMul never applies to agility), caps at the level-99
      // table max and stores the result rounded to a tenth. A silent no-op,
      // partial or over-credit must abort the whole transaction.
      if (canXp) {
        const xpBefore = (typeof RS.Skills.xp === 'function') ? RS.Skills.xp('agility') : null;
        RS.Skills.addXp('agility', xp, { xpMul: 1 });
        if (xpBefore !== null && typeof RS.Skills.xp === 'function') {
          let mult = 1;
          if (RS.Collection && typeof RS.Collection.getDiaryPerks === 'function') {
            const dp = RS.Collection.getDiaryPerks() || {};
            if (dp.xpMul) mult *= (1 + dp.xpMul);
          }
          const amount = (mult !== 1) ? xp * mult : xp;
          const maxXp = (typeof RS.Skills.xpForLevel === 'function') ? RS.Skills.xpForLevel(99) : Infinity;
          const expected = Math.round(Math.min(maxXp, xpBefore + amount) * 10) / 10 - xpBefore;
          const delta = RS.Skills.xp('agility') - xpBefore;
          if (!(Math.abs(delta - expected) < 1e-6)) throw { mismatch: true };
        }
      }
      // Coins: verify the exact stored delta (an itemless/no-op stash write
      // must not pass as a paid reward).
      if (canCoins) {
        const coinsBefore = (typeof S.stashCount === 'function') ? S.stashCount('coins') : null;
        S.addToStash([{ id: 'coins', count: coins }], true);
        if (coinsBefore !== null && typeof S.stashCount === 'function' &&
            S.stashCount('coins') - coinsBefore !== coins) {
          throw { mismatch: true };
        }
      }
      if (canWaystone) {
        const ws = RS.SpawnPoints.forDiscovery(place.key);
        if (ws) {
          const ownedBefore = (typeof S.isWaystoneUnlocked === 'function') ? !!S.isWaystoneUnlocked(ws.id) : false;
          S.unlockWaystone(ws.id);
          // Already-owned is valid (unlockWaystone returns false then), but
          // the state must actually read unlocked — a false no-op aborts.
          if (typeof S.isWaystoneUnlocked !== 'function' || !S.isWaystoneUnlocked(ws.id)) {
            throw { mismatch: true };
          }
          // Only claim a NEW unlock when this award actually unlocked it; an
          // already-owned waystone must not re-announce WAYSTONE UNLOCKED.
          if (!ownedBefore) unlockedWaystone = ws;
        }
      }
    } catch (err) {
      S.txAbort();
      if (err && err.already) return null;
      noteAwardFailure(place.key);
      return null;
    }
    if (!S.txCommit()) {
      // Storage refused the single commit write: roll the whole profile back
      // (mark, XP, coins, waystone) so the reward is not lost and can be
      // re-awarded exactly once after recovery.
      S.txAbort();
      noteAwardFailure(place.key);
      return null;
    }
    delete awardRetry[place.key];
    const entry = {
      first: true, place: place, key: place.key, kind: place.kind,
      name: place.name, xp: xp, coins: coins, icon: place.icon, color: place.color,
      unlockedWaystone: unlockedWaystone,
    };
    if (RS.Discovery && typeof RS.Discovery.onAward === 'function') {
      try { RS.Discovery.onAward(entry); } catch (err) { /* ignore hook errors */ }
    }
    // A durable Save change while the atlas is open must drop the discovered
    // option from the cartographer bearing row immediately (read-only refresh).
    if (mapOpen && mapMode === 'raid') {
      try { refreshPanel(); } catch (err) { /* panel refresh is best-effort */ }
    }
    return entry;
  }

  function announce(entry, player, defer) {
    if (!entry) return;
    const p = entry.place;
    if (RS.Render && RS.Render.spawnFloat && player) {
      RS.Render.spawnFloat(p.name.toUpperCase(), player.x, player.y - 56, p.color || '#ffe066', 17);
      if (entry.unlockedWaystone) {
        RS.Render.spawnFloat('WAYSTONE UNLOCKED: ' + (entry.unlockedWaystone.short || entry.unlockedWaystone.name).toUpperCase(), player.x, player.y - 82, '#8fe6ff', 14);
      }
    }
    if (RS.Render && RS.Render.burstEmbers && player) RS.Render.burstEmbers(player.x, player.y - 10, 10);
    if (RS.Audio && RS.Audio.discover) RS.Audio.discover();
    if (RS.UI && RS.UI.showDiscovery) {
      RS.UI.showDiscovery({
        name: p.name, icon: p.icon, xp: entry.xp, coins: entry.coins,
        color: p.color, waystone: entry.unlockedWaystone ? (entry.unlockedWaystone.short || entry.unlockedWaystone.name) : null,
      }, 4.0, !!defer);
    }
  }

  function discoverPass(world, pass) {
    if (!pass || !pass.id) return null;
    return award(findPlace(world, 'pass:' + pass.id));
  }

  // Used by main.js for the merged biome/town arrival banners so the
  // "You have discovered ..." message replaces the normal region banner.
  function discoverBiome(world, biome) {
    if (!biome || !biome.id) return null;
    return award(findPlace(world, 'biome:' + biome.id));
  }
  function discoverVillage(world, village) {
    if (!village || !village.id) return null;
    return award(findPlace(world, 'village:' + village.id));
  }
  function markCave(world, caveId) {
    if (!caveId) return null;
    return award(findPlace(world, 'cave:' + caveId));
  }

  // Per-frame proximity check for landmark, lair, cave, extraction (plus a
  // fallback for biome/village when main.js did not announce them). Returns
  // the entries awarded this frame (a shared empty array when nothing new).
  const NO_UPDATES = [];
  function update(world, player, state, deferFirst) {
    if (!world || !player || world.isDungeon) return NO_UPDATES;
    if (state && state.insideDungeon) return NO_UPDATES;
    if (RS.UI && RS.UI.isPortraitLocked && RS.UI.isPortraitLocked()) return NO_UPDATES;
    if (!RS.Save || !RS.Save.isDiscovered) return NO_UPDATES;
    const places = placesFor(world);
    let out = null;
    for (let i = 0; i < places.length; i++) {
      const p = places[i];
      if (RS.Save.isDiscovered(p.key)) continue;
      if (!retryAllowed(p.key)) continue; // bounded backoff after denied commits
      if (!reaches(p, world, player)) continue;
      const entry = award(p);
      if (entry) {
        if (!out) out = [];
        out.push(entry);
        // Defer behind a biome/town arrival banner shown this frame so the
        // landmark discovery does not clobber it; later discoveries in the
        // same frame queue behind the first.
        announce(entry, player, !!deferFirst || out.length > 1);
      }
    }
    chartRoutePassport(world, player); // zero-reward observational charting
    if (!world.continentProfile && RS.WorldPois && RS.WorldPois.updateEncounters) RS.WorldPois.updateEncounters(world, player, state);
    return out || NO_UPDATES;
  }

  // ------------------------------------------------------------ fog snapshot
  function fogSnapshot(world) {
    if (RS.UI && RS.UI.fogFor) return RS.UI.fogFor(world);
    return null;
  }

  // ------------------------------------------------------- canvas glyph art
  function drawGlyph(ctx, kind, cx, cy, size, color) {
    const k = size / 12;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    ctx.translate(-12, -12);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.0;

    if (kind === 'biome') {
      ctx.beginPath();
      ctx.moveTo(2.8, 19.8); ctx.lineTo(8.8, 7.6); ctx.lineTo(13, 14);
      ctx.lineTo(15.4, 11.2); ctx.lineTo(21.2, 19.8); ctx.closePath();
      ctx.globalAlpha = 0.32; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      ctx.beginPath(); ctx.arc(18.6, 5.4, 2.1, 0, TAU); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(7, 19.8); ctx.lineTo(8.8, 15.9); ctx.lineTo(10.6, 18.4);
      ctx.stroke();
    } else if (kind === 'landmark') {
      ctx.beginPath();
      ctx.moveTo(7.6, 21); ctx.lineTo(7.6, 6.6); ctx.lineTo(16.4, 6.6); ctx.lineTo(16.4, 21);
      ctx.moveTo(7.6, 6.6); ctx.lineTo(7.6, 3.2); ctx.lineTo(10.1, 3.2); ctx.lineTo(10.1, 4.9);
      ctx.lineTo(13.9, 4.9); ctx.lineTo(13.9, 3.2); ctx.lineTo(16.4, 3.2); ctx.lineTo(16.4, 6.6);
      ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.fillRect(10.8, 9.6, 2.4, 2.4);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(10.2, 21); ctx.lineTo(10.2, 17.4); ctx.lineTo(13.8, 17.4); ctx.lineTo(13.8, 21);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(16.4, 3.2); ctx.lineTo(21, 3.2); ctx.lineTo(19.7, 4.7); ctx.lineTo(21, 6.2);
      ctx.lineTo(16.4, 6.2);
      ctx.stroke();
    } else if (kind === 'village') {
      ctx.beginPath();
      ctx.moveTo(3.6, 11.6); ctx.lineTo(12, 4); ctx.lineTo(20.4, 11.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(6.2, 10.2); ctx.lineTo(6.2, 20.4); ctx.lineTo(17.8, 20.4); ctx.lineTo(17.8, 10.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(10, 20.4); ctx.lineTo(10, 15.2); ctx.lineTo(14, 15.2); ctx.lineTo(14, 20.4);
      ctx.stroke();
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(9, 12.6); ctx.lineTo(10.5, 12.6);
      ctx.moveTo(13.5, 12.6); ctx.lineTo(15, 12.6);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (kind === 'lair') {
      ctx.beginPath();
      ctx.moveTo(4.2, 19.4); ctx.lineTo(5.6, 8.4); ctx.lineTo(9.6, 12); ctx.lineTo(12, 6);
      ctx.lineTo(14.4, 12); ctx.lineTo(18.4, 8.4); ctx.lineTo(19.8, 19.4); ctx.closePath();
      ctx.globalAlpha = 0.42; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(4.8, 16); ctx.lineTo(19.2, 16); ctx.stroke();
      ctx.beginPath(); ctx.arc(12, 12.7, 1.3, 0, TAU); ctx.fill();
    } else if (kind === 'cave') {
      ctx.beginPath();
      ctx.moveTo(3.8, 20.6); ctx.lineTo(3.8, 12);
      ctx.bezierCurveTo(3.8, 7.5, 7.3, 4.2, 12, 4.2);
      ctx.bezierCurveTo(16.7, 4.2, 20.2, 7.5, 20.2, 12);
      ctx.lineTo(20.2, 20.6); ctx.closePath();
      ctx.globalAlpha = 0.3; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(8.4, 20.6); ctx.lineTo(8.4, 14.4);
      ctx.bezierCurveTo(8.4, 11.9, 9.9, 10.3, 12, 10.3);
      ctx.bezierCurveTo(14.1, 10.3, 15.6, 11.9, 15.6, 14.4);
      ctx.lineTo(15.6, 20.6); ctx.closePath();
      ctx.globalAlpha = 0.55; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
    } else if (kind === 'spawn') {
      // drop-in arrow: a bold downward arrow over a landing line
      ctx.beginPath();
      ctx.moveTo(12, 2.8); ctx.lineTo(12, 15.8);
      ctx.moveTo(6.4, 11); ctx.lineTo(12, 16.6); ctx.lineTo(17.6, 11);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(4.4, 20.6); ctx.lineTo(19.6, 20.6);
      ctx.stroke();
    } else if (kind === 'padlock') {
      ctx.beginPath();
      ctx.moveTo(8.2, 11.4); ctx.lineTo(8.2, 8.2);
      ctx.bezierCurveTo(8.2, 5.9, 9.8, 4.4, 12, 4.4);
      ctx.bezierCurveTo(14.2, 4.4, 15.8, 5.9, 15.8, 8.2);
      ctx.lineTo(15.8, 11.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(5.6, 11.4); ctx.lineTo(18.4, 11.4);
      ctx.lineTo(18.4, 19.6); ctx.lineTo(5.6, 19.6); ctx.closePath();
      ctx.globalAlpha = 0.35; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      ctx.beginPath(); ctx.arc(12, 15.4, 1.5, 0, TAU); ctx.fill();
    } else if (kind === 'poi') {
      // compass star / ruin relic
      ctx.beginPath();
      ctx.moveTo(12, 3.2); ctx.lineTo(14.6, 9.4); ctx.lineTo(20.8, 12);
      ctx.lineTo(14.6, 14.6); ctx.lineTo(12, 20.8); ctx.lineTo(9.4, 14.6);
      ctx.lineTo(3.2, 12); ctx.lineTo(9.4, 9.4); ctx.closePath();
      ctx.globalAlpha = 0.35; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      ctx.beginPath(); ctx.arc(12, 12, 2.2, 0, TAU); ctx.fill();
    } else {
      // extraction portal
      ctx.beginPath(); ctx.arc(12, 12, 5.3, 0, TAU); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(12, 2.8); ctx.lineTo(12, 6.4);
      ctx.moveTo(12, 17.6); ctx.lineTo(12, 21.2);
      ctx.moveTo(2.8, 12); ctx.lineTo(6.4, 12);
      ctx.moveTo(17.6, 12); ctx.lineTo(21.2, 12);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(12, 8.6); ctx.lineTo(15, 12); ctx.lineTo(12, 15.4); ctx.lineTo(9, 12);
      ctx.closePath();
      ctx.globalAlpha = 0.75; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
    }
    ctx.restore();
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r || 0, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  // Draw a painted medallion from the home-grown icon atlas (disc_* cells,
  // 128 px art cells) at the given badge radius. Returns false while the atlas
  // image is still loading so callers fall back to the hand-drawn glyph.
  function drawAtlasDisc(ctx, px, py, r, name) {
    const I = RS.Icons;
    if (!I || !I.img || !I.ready || !I.ready()) return false;
    const cell = I.cells && I.cells[name];
    if (!cell) return false;
    const cs = I.cell || 128;
    const size = r * 2.34;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(I.img, cell[0] * cs, cell[1] * cs, cs, cs, px - size / 2, py - size / 2, size, size);
    ctx.restore();
    return true;
  }

  function drawBadge(ctx, px, py, r, color, kind, opts) {
    opts = opts || {};
    const discName = kind === 'biome' ? 'disc_biome'
      : kind === 'landmark' ? 'disc_landmark'
      : kind === 'village' ? 'disc_village'
      : kind === 'cave' ? 'disc_cave' : null;
    ctx.save();
    // soft halo
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(px, py, r + 3.4, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    const drawn = discName && drawAtlasDisc(ctx, px, py, r, discName);
    if (!drawn) {
      // dark backing disc
      ctx.fillStyle = 'rgba(16,10,4,0.9)';
      ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = opts.badgeLine || 1.5;
      ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = 'rgba(255,240,200,0.65)';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.arc(px, py, Math.max(1, r - 1.2), 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
      drawGlyph(ctx, kind, px, py, r * 0.65, opts.glyphColor || '#fff6dc');
    }
    if (opts.selected) {
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(px, py, r + 3.6, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.45;
      ctx.beginPath(); ctx.arc(px, py, r + 6, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ------------------------------------------------------- map marker art
  // Boss crowns, hot-zone rings, extraction rings and spawn pins. The full
  // atlas draws every one of these regardless of fog/discovery (they are fixed
  // world objectives); discovered biome/village/landmark/cave badges stay
  // hidden until explored.
  function drawHotZoneRing(ctx, px, py, r, opts) {
    opts = opts || {};
    ctx.save();
    // warm orange wash, hotter toward the rim
    const g = ctx.createRadialGradient(px, py, Math.max(1, r * 0.18), px, py, r);
    g.addColorStop(0, 'rgba(255,120,40,0.02)');
    g.addColorStop(0.66, 'rgba(255,100,34,0.09)');
    g.addColorStop(0.9, 'rgba(255,86,26,0.20)');
    g.addColorStop(1, 'rgba(255,70,20,0.05)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
    // soft outer glow
    ctx.globalAlpha = 0.38;
    ctx.strokeStyle = '#ff8a3c';
    ctx.lineWidth = Math.max(3.4, r * 0.16);
    ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 1;
    // crisp rim + inner pale highlight
    ctx.strokeStyle = '#ff943e';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,232,170,0.82)';
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.arc(px, py, Math.max(2, r - 2.4), 0, TAU); ctx.stroke();
    // inner dashed ward ring
    ctx.setLineDash([Math.max(3, r * 0.12), Math.max(2, r * 0.08)]);
    ctx.strokeStyle = 'rgba(255,178,100,0.62)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(px, py, r * 0.74, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    if (opts.selected) {
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(px, py, r + 4.6, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  function drawBossMarker(ctx, px, py, r, opts) {
    opts = opts || {};
    const slain = !!opts.slain;
    const col = opts.color || '#ff6a4a';
    ctx.save();
    if (!slain) {
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = '#ff5a44';
      ctx.beginPath(); ctx.arc(px, py, r + 4.4, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = 'rgba(255,120,96,0.6)';
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.arc(px, py, r + 2.2, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const drawn = drawAtlasDisc(ctx, px, py, r, 'disc_lair');
    if (drawn) {
      if (slain) {
        ctx.save();
        ctx.globalAlpha = 0.62;
        ctx.fillStyle = 'rgba(20, 15, 10, 0.9)';
        ctx.beginPath(); ctx.arc(px, py, r * 1.06, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.setLineDash([2.6, 2.0]);
        ctx.strokeStyle = 'rgba(180,170,152,0.9)';
        ctx.lineWidth = 1.9;
        ctx.beginPath(); ctx.arc(px, py, r * 1.1, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.85;
        drawGlyph(ctx, 'lair', px, py, r * 0.6, '#cfc8b6');
        ctx.restore();
      }
    } else {
      ctx.fillStyle = slain ? 'rgba(22,16,12,0.72)' : 'rgba(46,10,6,0.9)';
      ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
      if (slain) ctx.setLineDash([2.6, 2.0]);
      ctx.strokeStyle = slain ? 'rgba(180,170,152,0.85)' : col;
      ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = 'rgba(255,230,180,0.7)';
      ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.arc(px, py, Math.max(1, r - 1.7), 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
      drawGlyph(ctx, 'lair', px, py, r * 0.66, slain ? '#c8c0ae' : '#ffe9a8');
    }
    if (opts.alerted && !slain) {
      ctx.strokeStyle = 'rgba(255,70,54,0.9)';
      ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.arc(px, py, r + 5.6, 0, TAU); ctx.stroke();
    }
    if (opts.selected) {
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.arc(px, py, r + 4.6, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.45;
      ctx.beginPath(); ctx.arc(px, py, r + 7.2, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawExtractionMarker(ctx, px, py, r, opts) {
    opts = opts || {};
    const sealed = !!opts.sealed;
    const active = !!opts.active;
    const col = sealed ? '#e6b478' : (active ? '#ffd166' : '#8fe4a0');
    ctx.save();
    ctx.globalAlpha = sealed ? 0.24 : (active ? 0.5 : 0.36);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(px, py, r + 3.8, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    const drawn = !sealed && drawAtlasDisc(ctx, px, py, r, 'disc_extraction');
    if (drawn) {
      if (active) {
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.arc(px, py, r * 1.1, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = 'rgba(255, 233, 168, 0.8)';
        ctx.lineWidth = 1.0;
        ctx.beginPath(); ctx.arc(px, py, r * 1.24, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    } else {
      ctx.fillStyle = sealed ? 'rgba(26,18,8,0.86)' : 'rgba(10,24,16,0.86)';
      ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
      if (sealed) ctx.setLineDash([2.6, 2.0]);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = 'rgba(230,255,240,0.6)';
      ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.arc(px, py, Math.max(1, r - 1.7), 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
      drawGlyph(ctx, sealed ? 'padlock' : 'extraction', px, py, r * 0.62, sealed ? '#f4ddb0' : (active ? '#fff3c8' : '#eaffee'));
    }
    if (opts.selected) {
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.arc(px, py, r + 4.4, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.45;
      ctx.beginPath(); ctx.arc(px, py, r + 6.8, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawSpawnMarker(ctx, px, py, r, opts) {
    opts = opts || {};
    const sel = !!opts.selected;
    const cur = !!opts.current;
    const hot = !!opts.hot;
    const locked = !!opts.locked;
    ctx.save();
    if (locked) {
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = 'rgba(20,24,30,0.9)';
      ctx.beginPath(); ctx.arc(px, py, r * 0.92, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(155,168,184,0.65)';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(px, py, r * 0.92, 0, TAU); ctx.stroke();
      const s = Math.max(2.2, r * 0.38);
      ctx.strokeStyle = '#c4ccd6'; ctx.fillStyle = '#c4ccd6'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.arc(px, py - s * 0.35, s * 0.55, Math.PI, 0); ctx.stroke();
      ctx.fillRect(px - s * 0.78, py - s * 0.25, s * 1.56, s * 1.15);
      ctx.restore();
      return;
    }
    ctx.globalAlpha = sel || cur ? 0.5 : 0.3;
    ctx.fillStyle = hot ? '#ff9a5c' : '#6cc4ff';
    ctx.beginPath(); ctx.arc(px, py, r + 3.8, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    const drawn = drawAtlasDisc(ctx, px, py, r, hot ? 'disc_hot' : 'disc_spawn');
    if (!drawn) {
      ctx.fillStyle = 'rgba(8,18,34,0.92)';
      ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = sel ? '#ffe066' : '#6cc4ff';
      ctx.lineWidth = sel ? 2.1 : 1.6;
      ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = sel ? 'rgba(255,240,190,0.75)' : 'rgba(200,235,255,0.6)';
      ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.arc(px, py, Math.max(1, r - 1.7), 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
      drawGlyph(ctx, 'spawn', px, py, r * 0.64, sel ? '#fff3c4' : '#e4f6ff');
    }
    if (sel || cur) {
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.arc(px, py, r + 4.6, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.4;
      ctx.beginPath(); ctx.arc(px, py, r + 7.0, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawPlayerArrow(ctx, px, py, angle, r) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#ffe066';
    ctx.beginPath(); ctx.arc(px, py, r + 2.6, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,209,102,0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(px, py, r + 4.2, 0, TAU); ctx.stroke();
    ctx.translate(px, py);
    ctx.rotate(angle || 0);
    ctx.fillStyle = '#fff8dc';
    ctx.beginPath();
    ctx.moveTo(r * 1.5, 0);
    ctx.lineTo(-r * 1.0, -r * 1.0);
    ctx.lineTo(-r * 0.48, 0);
    ctx.lineTo(-r * 1.0, r * 1.0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,160,60,0.95)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  function rectOverlap(a, b) {
    const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
    return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  }

  // Place a name pill for a marker, picking the candidate around the marker
  // that overlaps existing markers/labels the least. When `skipIfOverlap` is
  // set and the marker is not the current biome/village, the label is skipped
  // instead of overlapping (the icon badge is still drawn), keeping the tiny
  // minimap readable as more places are discovered.
  function placeLabel(ctx, mx, my, iconR, text, color, fontPx, mapRect, occupied, cfg, cur, skipIfOverlap) {
    // Callers that do not state a threshold (bridge plates, world-life and
    // gravestone overlays) get the standard place threshold instead of
    // "never skip", so an unattended overlay can never print over a POI pill.
    if (skipIfOverlap === undefined) skipIfOverlap = 30;
    ctx.save();
    ctx.font = '700 ' + fontPx + 'px Georgia, serif';
    const textW = ctx.measureText(text).width;
    const padX = cfg.labelPadX, padY = cfg.labelPadY;
    const w = textW + padX * 2, h = fontPx + padY * 2;
    const gap = cfg.labelGap;
    const cands = [
      { x: mx - w / 2, y: my + iconR + gap },
      { x: mx - w / 2, y: my - iconR - gap - h },
      { x: mx + iconR + gap, y: my - h / 2 },
      { x: mx - iconR - gap - w, y: my - h / 2 },
      { x: mx - w / 2, y: my + iconR + gap + h * 0.4 },
      { x: mx - w / 2, y: my - iconR - gap - h * 1.4 },
      { x: mx + iconR * 0.7, y: my + iconR * 0.7 },
      { x: mx - iconR * 0.7 - w, y: my + iconR * 0.7 },
      { x: mx + iconR * 0.7, y: my - iconR * 0.7 - h },
      { x: mx - iconR * 0.7 - w, y: my - iconR * 0.7 - h },
    ];
    // On the full world map the top band can be crowded with gates, lairs,
    // spawn pins and biome banners. Give placeLabel a few farther below/right
    // fallbacks so important labels (e.g. EMBERDEEP HOLLOW) still land fully
    // inside the safe rect instead of being skipped.
    const nearCount = cands.length;
    if (cfg.far) {
      cands.push(
        { x: mx + iconR * 0.7, y: my + iconR + gap + h * 1.6 },
        { x: mx - iconR * 0.7 - w, y: my + iconR + gap + h * 1.6 },
        { x: mx + iconR * 0.7, y: my + iconR + gap + h * 2.4 },
        { x: mx - iconR * 0.7 - w, y: my + iconR + gap + h * 2.4 },
        { x: mx + iconR * 0.9, y: my + iconR + gap + h * 3.2 },
        { x: mx - iconR * 0.9 - w, y: my + iconR + gap + h * 3.2 }
      );
    }
    const minX = mapRect.x + 2, maxX = mapRect.x + mapRect.w - 2 - w;
    const minY = mapRect.y + 2, maxY = mapRect.y + mapRect.h - 2 - h;
    let bestNear = null, bestNearScore = Infinity, bestNearOverlap = Infinity;
    let bestFar = null, bestFarScore = Infinity, bestFarOverlap = Infinity;
    let bestClean = null, bestCleanScore = Infinity;
    for (let i = 0; i < cands.length; i++) {
      const cnd = cands[i];
      const rect = {
        x: U.clamp(cnd.x, Math.min(minX, maxX), Math.max(minX, maxX)),
        y: U.clamp(cnd.y, Math.min(minY, maxY), Math.max(minY, maxY)),
        w: w, h: h,
      };
      let overlap = 0;
      for (let k = 0; k < occupied.length; k++) overlap += rectOverlap(rect, occupied[k]);
      // Prefer earlier candidates slightly on ties so below/above win.
      const score = overlap + i * 0.01;
      if (i < nearCount) {
        if (score < bestNearScore) { bestNearScore = score; bestNear = rect; bestNearOverlap = overlap; }
      } else if (score < bestFarScore) {
        bestFarScore = score; bestFar = rect; bestFarOverlap = overlap;
      }
      if (overlap <= 8 && score < bestCleanScore) { bestCleanScore = score; bestClean = rect; }
    }
    // Keep labels next to their marker unless every near candidate would be
    // skipped by the overlap threshold; only then fall back to a farther spot.
    // The selected drop-point label opts into `farIfOverlap` so it can still
    // land in a clear spot when the top band is crowded with markers/banners.
    const useFar = cfg.far && bestFar &&
      ((cfg.farIfOverlap && bestNearOverlap > 0 && bestFarOverlap < bestNearOverlap) ||
       (!cur && typeof skipIfOverlap === 'number' && bestNearOverlap > skipIfOverlap));
    let best = useFar ? bestFar : bestNear;
    let bestOverlap = useFar ? bestFarOverlap : bestNearOverlap;
    if (!best) {
      best = {
        x: U.clamp(mx - w / 2, Math.min(minX, maxX), Math.max(minX, maxX)),
        y: U.clamp(my + iconR + gap, Math.min(minY, maxY), Math.max(minY, maxY)),
        w: w, h: h,
      };
      bestOverlap = 0;
    }
    // A threshold-bearing name that cannot keep its spot must not print on
    // top of a neighbour: if any candidate is clear (≤ 8 px²), take it instead
    // of overpainting or vanishing. Current/selected labels keep their HEAD
    // placement (they are mandatory and never skipped); relocating them would
    // evict neighbours that had the only clean spot left.
    if (!cur && typeof skipIfOverlap === 'number' && bestOverlap > 8 && bestClean) {
      best = bestClean; bestOverlap = 0;
    }
    ctx.restore();
    // `skipIfOverlap`: true skips labels with even a small overlap; a number
    // skips labels whose overlap area exceeds that threshold (px²). Callers
    // that omit the argument (e.g. world-map bridge plates) get a default
    // threshold so crowded layouts can never overpaint them silently.
    if (typeof skipIfOverlap === 'number') {
      if (!cur && bestOverlap > skipIfOverlap) return null;
    } else if (skipIfOverlap && !cur && bestOverlap > 0.5) {
      return null;
    }

    ctx.save();
    roundRectPath(ctx, best.x, best.y, best.w, best.h, cfg.pillR);
    ctx.fillStyle = cfg.pillBg;
    ctx.fill();
    if (cur) {
      ctx.strokeStyle = 'rgba(255,224,102,0.82)';
      ctx.lineWidth = cfg.pillLine || 0.8;
      ctx.stroke();
    } else if (cfg.pillStroke) {
      ctx.strokeStyle = cfg.pillStroke;
      ctx.lineWidth = cfg.pillLine || 0.8;
      ctx.stroke();
    }
    ctx.font = '700 ' + fontPx + 'px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, best.x + best.w / 2, best.y + best.h / 2 + 0.4);
    ctx.restore();
    occupied.push(best);
    return best;
  }

  function findZoneById(zones, id) {
    if (!zones) return null;
    for (let i = 0; i < zones.length; i++) if (zones[i].id === id) return zones[i];
    return null;
  }

  // ------------------------------------------------------- minimap markers
  // Drawn above the fog veil in ui.js drawMinimap. Only places recorded in the
  // save appear; undiscovered ones are never drawn. Biomes and villages use a
  // badge + short label (the plain under-fog labels are skipped by ui.js);
  // landmarks and caves get badges; lairs keep their crown and gain a label;
  // extraction rings gain a portal glyph when open and a label below.
  function drawMinimapMarkers(c, x0, y0, s, world, opts) {
    if (!c || !world || !RS.Save || !RS.Save.isDiscovered) return;
    const places = placesFor(world);
    if (!places.length) return;
    const player = opts && opts.player;
    const raid = opts && opts.raid;
    const curBiome = player && world.biomeAt ? world.biomeAt(player.x,player.y) : (player && RS.Biomes && RS.Biomes.at) ? RS.Biomes.at(player.x, player.y) : null;
    let curTownId = null;
    if (player && RS.World && RS.World.inTown) {
      const villages = world.villages || RS.VILLAGES || [];
      const pad = (RS.TOWN && RS.TOWN.arrivePad) || 30;
      for (let i = 0; i < villages.length; i++) {
        if (RS.World.inTown(villages[i], player.x, player.y, pad)) { curTownId = villages[i].id; break; }
      }
    }
    const discovered = [];
    for (let i = 0; i < places.length; i++) {
      const p = places[i];
      if (RS.Save.isDiscovered(p.key)) discovered.push(p);
    }
    if (!discovered.length) return;
    function isCurrent(p) {
      if (p.kind === 'biome') return !!(curBiome && curBiome.id === p.biomeId);
      if (p.kind === 'village') return !!(curTownId && curTownId === p.id);
      return false;
    }
    discovered.sort(function (a, b) {
      const ca = isCurrent(a), cb = isCurrent(b);
      if (ca !== cb) return ca ? -1 : 1;
      return CAT_ORDER.indexOf(a.kind) - CAT_ORDER.indexOf(b.kind);
    });

    const mapRect = { x: x0, y: y0, w: world.w * s, h: world.h * s };
    const occupied = [];
    const specs = [];

    for (let i = 0; i < discovered.length; i++) {
      const p = discovered[i];
      const px = x0 + p.x * s, py = y0 + p.y * s;
      const cur = p.kind === 'biome' ? (curBiome && curBiome.id === p.biomeId) : (p.kind === 'village' && curTownId === p.id);
      if (p.kind === 'biome' || p.kind === 'village' || p.kind === 'landmark' || p.kind === 'poi' || p.kind === 'cave') {
        const r = p.kind === 'biome' ? 5.6 : (p.kind === 'village' ? 5.3 : 4.7);
        drawBadge(c, px, py, r, p.color, p.kind, { badgeLine: 1.25, glyphColor: '#fff6dc' });
        occupied.push({ x: px - r - 0.6, y: py - r - 0.6, w: r * 2 + 1.2, h: r * 2 + 1.2 });
        specs.push({
          px: px, py: py, r: r,
          text: p.shortUpper,
          color: cur ? '#fff7dc' : (p.kind === 'biome' || p.kind === 'village' ? p.color : '#fff3d2'),
          font: p.kind === 'biome' ? (cur ? 7.7 : 6.9) : (p.kind === 'village' ? (cur ? 7.2 : 6.4) : 6.0),
          cur: cur,
        });
      } else if (p.kind === 'lair') {
        const r = 8;
        occupied.push({ x: px - r, y: py - r, w: r * 2, h: r * 2 });
        specs.push({
          px: px, py: py, r: r,
          text: p.shortUpper,
          color: '#ffe9a8', font: 6.5, cur: false,
        });
      } else if (p.kind === 'extraction') {
        const r = 6.4;
        const z = raid ? findZoneById(raid.zones, p.id) : null;
        const sealed = z && z.open === false;
        const drawn = !sealed && drawAtlasDisc(c, px, py, 4.7, 'disc_extraction');
        if (!drawn) drawGlyph(c, 'extraction', px, py, 4.0, sealed ? '#d9b678' : '#eaffee');
        occupied.push({ x: px - r, y: py - r, w: r * 2, h: r * 2 });
        specs.push({
          px: px, py: py, r: r,
          text: p.shortUpper,
          color: sealed ? '#e6cf9d' : '#bff2c8', font: 6.1, cur: false,
        });
      }
    }

    // The small in-raid dial stays icon-first; the open atlas retains place labels.
    if (opts && opts.labels === false) return;
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      placeLabel(c, sp.px, sp.py, sp.r, sp.text, sp.color, sp.font, mapRect, occupied, MM_LABEL_CFG, sp.cur, true);
    }
  }

  // ------------------------------------------------------------- world map
  let modal = null, stage = null, canvas = null, closeBtn = null, listEl = null;
  let countEl = null, fillEl = null, xpEl = null, titleEl = null, kickerEl = null, headIcoEl = null;
  let mapOpen = false;
  let currentWorld = null;
  let currentPlayer = null;
  let currentRaid = null;
  let selectedKey = null;
  let mapLayout = null;
  let mapMode = 'raid';
  let mapSpawnId = null;
  let mapOnPick = null;
  let mapHitTargets = [];
  let legendEl = null;
  let footEl = null;
  let atlasViewport = null;
  let lastError = null;
  let chartChoice = 'off';      // 'off' | 'scout' | 'push' — Chartmaker's chart ink
  let chartWorldId = null;      // region id the current chart selection belongs to

  function legendRectCss() {
    if (!legendEl || !stage) return null;
    if (legendEl.classList.contains('legend-collapsed')) {
      const tb = stage.querySelector('#map-legend-toggle');
      if (!tb) return null;
      const tr = tb.getBoundingClientRect();
      const sr = stage.getBoundingClientRect();
      if (!tr.width || !tr.height) return null;
      return { x: tr.left - sr.left, y: tr.top - sr.top, w: tr.width, h: tr.height };
    }
    const lr = legendEl.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    if (!lr.width || !lr.height) return null;
    return { x: lr.left - sr.left, y: lr.top - sr.top, w: lr.width, h: lr.height };
  }

  function hitMapSpawn(x, y) {
    let best = null, bestD = Infinity;
    for (let i = 0; i < mapHitTargets.length; i++) {
      const t = mapHitTargets[i];
      if (!t.spawn) continue;
      const d = Math.hypot(x - t.x, y - t.y);
      const hitR = Math.max(18, t.r * 1.9);
      if (d <= hitR && d < bestD) { bestD = d; best = t.id; }
    }
    return best;
  }

  function mapFootHtml() {
    if (mapMode === 'select') {
      const sp = RS.SpawnPoints ? RS.SpawnPoints.get(mapSpawnId) : null;
      const risk = sp && RS.SpawnPoints ? RS.SpawnPoints.riskOf(sp) : null;
      const sel = sp ? (escHtml(sp.name) + ' · ' + escHtml(risk ? risk.label : 'SAFE') + ' — ' + escHtml(sp.hint || sp.desc || '')) : '';
      return (sel ? '<strong class="map-foot-sel">' + sel + '</strong> · ' : '') +
        'Tap a spawn pin or a drop point to choose · <kbd>Esc</kbd> closes';
    }
    return 'Click the minimap or press <kbd>M</kbd> to open this atlas · <kbd>Esc</kbd> closes · undiscovered places stay hidden under the fog';
  }

  function layoutMap() {
    if (!stage || !canvas) return null;
    const cssW = Math.max(120, stage.clientWidth);
    const cssH = Math.max(100, stage.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    mapLayout = { cssW: cssW, cssH: cssH, dpr: dpr };
    return mapLayout;
  }

  function fmtCountdown(sec) {
    sec = Math.max(0, Math.ceil(sec || 0));
    const m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  // Compact one-line "Nearest Extract" pill at the top of .map-side (in-raid only).
  function updateNearestExtractPill(info, raid) {
    const side = modal ? modal.querySelector('.map-side') : null;
    if (!side) return;
    let pill = side.querySelector('#map-nearest-extract');
    if (!info || !raid) {
      if (pill) pill.classList.add('hidden');
      return;
    }
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'map-nearest-extract';
      pill.className = 'map-nearest-extract';
      side.insertBefore(pill, side.firstChild);
    }
    pill.classList.remove('hidden');
    const z = info.z;
    let status, cls;
    if (info.open) { status = 'OPEN'; cls = 'open'; }
    else {
      const left = info.rz && typeof info.rz.openAt === 'number' ? info.rz.openAt - (raid.elapsed || 0) : 0;
      status = left > 0 ? 'SEALED ' + fmtCountdown(left) : 'SEALED';
      cls = 'sealed';
    }
    const dist = Math.round(info.d / 24) + ' m';
    const name = escHtml(String(z.name || z.short || z.id));
    pill.innerHTML = '<span class="mne-kicker">NEAREST EXTRACT</span><span class="mne-name">' + name + '</span>' +
      '<span class="mne-status ' + cls + '">' + status + '</span><span class="mne-dist">' + dist + '</span>';
  }

  let atlasFillPending = false;

  function drawMap() {
    if (!mapOpen || !canvas || !currentWorld) return;
    const world = currentWorld;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const lay = mapLayout || layoutMap();
    if (!lay) return;
    const W = lay.cssW, H = lay.cssH, dpr = lay.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    mapHitTargets = [];

    // Dark parchment stage with a subtle diagonal hatch.
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#20170d');
    bg.addColorStop(0.5, '#15100a');
    bg.addColorStop(1, '#0d0905');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.globalAlpha = 0.055;
    ctx.strokeStyle = '#e0c8a0';
    ctx.lineWidth = 1;
    for (let i = -H; i < W + H; i += 22) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + H, H); ctx.stroke();
    }
    ctx.restore();

    // Fit the 3:2 world map inside the stage, applying interactive zoom & pan.
    const pad = Math.max(6, Math.min(16, Math.min(W, H) * 0.035));
    // Cover fit: the sheet fills the whole stage (full width and height left
    // after the header and side panel). Zooming out shows the whole sheet;
    // dragging pans to the cropped edges.
    const availW = W - pad * 2, availH = H - pad * 2;
    const aspect = world.w / world.h;
    let baseW = availW;
    let baseH = baseW / aspect;
    if (baseH < availH) { baseH = availH; baseW = baseH * aspect; }
    const containScale = Math.min(availW / baseW, availH / baseH);
    const baseX = (W - baseW) / 2;
    const baseY = (H - baseH) / 2;
    if (atlasViewport) {
      atlasViewport.setBaseRect(baseX, baseY, baseW, baseH, W, H, containScale);
      if (atlasFillPending) {
        atlasFillPending = false;
        if (currentPlayer && containScale < 0.999) {
          atlasViewport.centerOn(baseX + (currentPlayer.x / world.w) * baseW, baseY + (currentPlayer.y / world.h) * baseH);
        }
      }
      atlasViewport.updateReadout();
    }
    const vpRect = atlasViewport ? atlasViewport.getMapRect() : { x: baseX, y: baseY, w: baseW, h: baseH };
    const mapX = vpRect.x, mapY = vpRect.y, mapW = vpRect.w, mapH = vpRect.h;
    const clipX = Math.max(pad, mapX), clipY = Math.max(pad, mapY);
    const clipR = Math.min(W - pad, mapX + mapW), clipB = Math.min(H - pad, mapY + mapH);
    const mapRect = { x: clipX, y: clipY, w: Math.max(10, clipR - clipX), h: Math.max(10, clipB - clipY) };
    // Safe inner rect for pills, banners and badges. Keeping labels clear of
    // the golden map frame stops edge labels (MOON GATE, PINES, WILDY) from
    // being cut off when cover-fit crops the sheet on short landscape phones.
    const labelInset = Math.max(4, Math.min(10, Math.min(W, H) * 0.03));
    const labelRect = {
      x: mapRect.x + labelInset,
      y: mapRect.y + labelInset,
      w: Math.max(10, mapRect.w - labelInset * 2),
      h: Math.max(10, mapRect.h - labelInset * 2),
    };
    const markerMargin = Math.max(3, Math.min(6, labelInset * 0.75));
    // Pull markers that sit just outside the cropped viewport back inside the
    // visible map so their icons and name pills stay fully readable. When the
    // atlas is zoomed/panned a marker whose whole icon falls outside the
    // viewport is flagged `off` instead: callers cull it rather than clamping
    // it to a coincident corner that implies a false position and swallows
    // clicks meant for whatever is actually drawn there.
    const vpZoomed = atlasViewport && (
      atlasViewport.state.zoom > 1.001 ||
      Math.abs(atlasViewport.state.panX) > 0.5 || Math.abs(atlasViewport.state.panY) > 0.5);
    function clampMarker(px, py, r) {
      const m = r + markerMargin;
      const x0 = mapRect.x + m, x1 = mapRect.x + mapRect.w - m;
      const y0 = mapRect.y + m, y1 = mapRect.y + mapRect.h - m;
      // Only cull once the player has zoomed/panned: at rest the cover-fit
      // sheet is cropped at the sides and edge pins stay pulled inside (above).
      const off = !!vpZoomed && (px < mapRect.x - m || px > mapRect.x + mapRect.w + m ||
        py < mapRect.y - m || py > mapRect.y + mapRect.h + m);
      return {
        x: U.clamp(px, Math.min(x0, x1), Math.max(x0, x1)),
        y: U.clamp(py, Math.min(y0, y1), Math.max(y0, y1)),
        off: off,
      };
    }
    // Corner badges avoid the compass rose reserved at the stage top-right.
    const badgeRect = {
      x: labelRect.x,
      y: labelRect.y,
      w: Math.max(10, labelRect.w - 44),
      h: labelRect.h,
    };
    const mapScale = mapW / world.w;
    const regionId = (world.region && world.region.id) || 'isle';
    function mx(x) { return mapX + (x / world.w) * mapW; }
    function my(y) { return mapY + (y / world.h) * mapH; }

    // Shadowed frame behind the map sheet.
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    roundRectPath(ctx, mapRect.x - 4, mapRect.y - 4, mapRect.w + 8, mapRect.h + 8, 7);
    ctx.fill();
    ctx.restore();

    // Base terrain sheet: painted OSRS/fantasy parchment cartography.
    const cartoSheet = RS.MapCartography && RS.MapCartography.getParchmentSheet
      ? RS.MapCartography.getParchmentSheet(world, mapW, mapH) : null;
    const sheet = world.atlasSheet ? world.atlasSheet() : {
      canvas: world.minimap,
      S: world.minimapS || (160 / world.w),
      X0: world.minimapX0 || 0,
      Y0: world.minimapY0 !== undefined ? world.minimapY0 : 0,
    };
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    roundRectPath(ctx, mapRect.x, mapRect.y, mapRect.w, mapRect.h, 2);
    ctx.clip();
    if (cartoSheet) {
      ctx.drawImage(cartoSheet, 0, 0, cartoSheet.width, cartoSheet.height, mapX, mapY, mapW, mapH);
    } else {
      ctx.drawImage(sheet.canvas, sheet.X0, sheet.Y0, world.w * sheet.S, world.h * sheet.S, mapX, mapY, mapW, mapH);
    }

    // Fog of war: same explored mask as the minimap. Undiscovered areas stay
    // dark; markers are drawn on top afterwards.
    const fog = fogSnapshot(world);
    if (fog && fog.mask) {
      ctx.imageSmoothingEnabled = true;
      // Slightly translucent fog so unexplored terrain stays faintly legible
      // as parchment while explored areas read in full colour.
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.drawImage(fog.mask, 0, 0, fog.maskW, fog.maskH, mapX, mapY, mapW, mapH);
      ctx.restore();
    }

    // Danger gradient wash + rings centred on the Haven hub (RS.SPAWN), the
    // same hub combat and loot use. Safe core -> mid belt -> hot deep woods.
    const hub = world.continentProfile ? world.continentProfile.spawn : RS.SPAWN || { x: 11900, y: 8000 };
    const grad = RS.DANGER_GRADIENT || {};
    const hpx = mx(hub.x), hpy = my(hub.y);
    const safeR = (grad.safeRadius || 2800) * mapScale;
    const midR = (grad.midRadius || 6200) * mapScale;
    const deepR = (grad.deepRadius || 8000) * mapScale;
    const maxR = Math.hypot(Math.max(hub.x, world.w - hub.x), Math.max(hub.y, world.h - hub.y)) * mapScale;
    if (maxR > 0) {
      const rg = ctx.createRadialGradient(hpx, hpy, 0, hpx, hpy, maxR);
      rg.addColorStop(0, 'rgba(126,232,166,0.03)');
      rg.addColorStop(Math.min(1, safeR / maxR), 'rgba(126,232,166,0.04)');
      rg.addColorStop(Math.min(1, midR / maxR), 'rgba(255,206,104,0.04)');
      rg.addColorStop(Math.min(1, deepR / maxR), 'rgba(255,130,64,0.06)');
      rg.addColorStop(1, 'rgba(255,84,46,0.09)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(hpx, hpy, maxR, 0, TAU); ctx.fill();
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(143,228,160,0.42)';
      ctx.beginPath(); ctx.arc(hpx, hpy, safeR, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,209,102,0.4)';
      ctx.beginPath(); ctx.arc(hpx, hpy, midR, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,138,76,0.42)';
      ctx.beginPath(); ctx.arc(hpx, hpy, deepR, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    if (!world.continentProfile && RS.WorldRoads && RS.WorldRoads.drawAtlasOverlay) {
      // Roads + signpost dots only; bridge name plates are placed after the
      // name-pill pass via drawAtlasBridgeLabels so they can't be covered.
      RS.WorldRoads.drawAtlasOverlay(ctx, mx, my, mapScale, { deferLabels: true });
    }

    // Chartmaker's chart ink: an earned, remembered route sketch only. Drawn
    // over fog and roads without revealing or clearing anything, and never
    // before the durable storm_siren_tide_chart checkpoint is earned.
    const chartTrace = chartActiveTrace(world);
    if (chartTrace && Array.isArray(chartTrace.points) && chartTrace.points.length >= 2) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(mx(chartTrace.points[0][0]), my(chartTrace.points[0][1]));
      for (let i = 1; i < chartTrace.points.length; i++) {
        ctx.lineTo(mx(chartTrace.points[i][0]), my(chartTrace.points[i][1]));
      }
      ctx.setLineDash([7, 5]);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(38,26,8,0.55)';
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(255,209,102,0.88)';
      ctx.stroke();
      ctx.restore();
    }

    // Faint atlas grid lines (every 3000 world units) for a cartographic feel.
    ctx.globalAlpha = 0.13;
    ctx.strokeStyle = '#f5deb4';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let gx = 3000; gx < world.w; gx += 3000) {
      const px = mx(gx);
      ctx.moveTo(px, mapY); ctx.lineTo(px, mapY + mapH);
    }
    for (let gy = 3000; gy < world.h; gy += 3000) {
      const py = my(gy);
      ctx.moveTo(mapX, py); ctx.lineTo(mapX + mapW, py);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();

    // Hot-zone rings: drawn under the markers inside the sheet clip so they
    // never spill past the map border. Every hot territory is shown (the map
    // is a strategic overview, independent of fog/discovery).
    const dangerZones = world.dangerZones || RS.DANGER_ZONES || [];
    const iconR = Math.max(7.5, Math.min(12.5, mapW / 68));
    const fontPx = Math.max(9.5, Math.min(12.5, mapW / 76 + 5));
    const zoneFont = Math.max(8.5, fontPx - 0.5);
    const bossR = Math.max(8, iconR - 0.4);
    const extR = Math.max(7, iconR - 1.0);
    const spawnR = Math.max(7.5, iconR - 0.8);
    const occupied = [];
    const specs = [];
    const hitSpecs = [];

    const lr = legendRectCss();
    if (lr) occupied.push(lr);
    // Reserve the player arrow so name banners (e.g. HAVEN CROSSING) don't sit under it.
    if (currentPlayer) {
      const pax = mx(currentPlayer.x), pay = my(currentPlayer.y), par = iconR * 1.9;
      occupied.push({ x: pax - par, y: pay - par, w: par * 2, h: par * 2 });
    }
    occupied.push({ x: W - pad - 48, y: pad, w: 48, h: 48 });
    occupied.push({ x: W - pad - 118, y: H - pad - 34, w: 118, h: 34 });
    // Pre-reserve boss lair markers before placing biome banners so banners
    // (e.g. FROST near the Wolf Matriarch) never sit underneath a boss icon.
    const lairs = world.bossLairs || RS.BOSS_LAIRS || [];
    const bossMarks = [];
    for (let i = 0; i < lairs.length; i++) {
      const l = lairs[i];
      const cm = clampMarker(mx(l.x), my(l.y), bossR);
      if (cm.off) continue; // culled: no corner clamp, no reserved rect, no hit target
      bossMarks.push({ l: l, px: cm.x, py: cm.y });
      occupied.push({ x: cm.x - bossR - 1.5, y: cm.y - bossR - 1.5, w: bossR * 2 + 3, h: bossR * 2 + 3 });
    }
    // Pre-reserve drop-point spawn pins too: on a short landscape phone the
    // hot Emberdeep Drop pin clamps to the top edge and its glow overlaps the
    // FROST banner if banners are placed first. Compute the clamped pins once
    // and draw them after the cartography overlay with their rects reserved.
    const spawnList = world.continentProfile ? [world.region.spawn] : RS.SPAWN_POINTS || [];
    const raidSpawnIdPre = mapMode === 'raid' ? (world.spawnId || null) : null;
    const spawnMarks = [];
    for (let i = 0; i < spawnList.length; i++) {
      const sp = spawnList[i];
      const unlocked = !!world.continentProfile || !RS.SpawnPoints || !RS.SpawnPoints.isUnlocked || RS.SpawnPoints.isUnlocked(sp);
      const cur = mapMode === 'raid' && sp.id === raidSpawnIdPre;
      if (mapMode === 'raid' && !unlocked && !cur) continue;
      const cm = clampMarker(mx(sp.x), my(sp.y), spawnR);
      if (cm.off) continue; // offscreen pins stay unclickable instead of piling into corners
      spawnMarks.push({ sp: sp, unlocked: unlocked, cur: cur, px: cm.x, py: cm.y });
      const pr = spawnR + 3.8;
      occupied.push({ x: cm.x - pr, y: cm.y - pr, w: pr * 2, h: pr * 2 });
    }
    // Dungeon and boss-lair approach rings sit underneath the cartography
    // banners and name pills. They used to draw late, which let the purple
    // Watchspire ring cover the FROST banner at the top of the map.
    if (RS.WorldDungeonApproaches && RS.WorldDungeonApproaches.drawMapOverlay && world && world.w && !world.continentProfile) {
      ctx.save();
      roundRectPath(ctx, mapRect.x, mapRect.y, mapRect.w, mapRect.h, 2);
      ctx.clip();
      RS.WorldDungeonApproaches.drawMapOverlay(ctx, mapX, mapY, mapW / world.w, performance.now() / 1000, true, world);
      ctx.restore();
    }
    if (RS.MapCartography && RS.MapCartography.drawAtlasCartographyOverlays) {
      ctx.save();
      roundRectPath(ctx, mapRect.x, mapRect.y, mapRect.w, mapRect.h, 2);
      ctx.clip();
      const cartoPlacer = RS.MapCartography.drawAtlasCartographyOverlays(ctx, world, mx, my, mapRect, {
        isFullMap: true,
        zoom: atlasViewport ? atlasViewport.state.zoom : 1,
        occupied: occupied,
        labelRect: labelRect,
      });
      // The placer works on a copy of the occupied list. Copy its placed biome
      // banners back so name pills avoid them, but let small decorative carto
      // icons sit underneath pills: in the crowded top band their reserved
      // boxes would otherwise push important labels (EMBERDEEP HOLLOW, MOON
      // GATE) off the map entirely.
      if (cartoPlacer && cartoPlacer.occupied) {
        for (let ci = occupied.length; ci < cartoPlacer.occupied.length; ci++) {
          const cr = cartoPlacer.occupied[ci];
          if (cr && cr.w > cr.h * 2.5) occupied.push(cr);
        }
      }
      ctx.restore();
    }

    ctx.save();
    roundRectPath(ctx, mapRect.x, mapRect.y, mapRect.w, mapRect.h, 2);
    ctx.clip();
    // 23a1: hot-zone center squares are reserved AFTER loot diamonds are drawn
    // (see the deferred push below drawAtlasContainers); collect them here.
    const zoneCenterSquares = [];
    for (let i = 0; i < dangerZones.length; i++) {
      const z = dangerZones[i];
      const tier = RS.DangerZones && RS.DangerZones.tierOf ? RS.DangerZones.tierOf(z) : null;
      const tierKey = tier ? tier.key : z.tier;
      if (tierKey !== 'hot') continue;
      const px = mx(z.x), py = my(z.y);
      const r = Math.max(10, z.radius * mapScale);
      const selZone = selectedKey === 'zone:' + regionId + ':' + z.id;
      drawHotZoneRing(ctx, px, py, r, { selected: selZone });
      // The ring is a hollow annulus: rim + dashed ward ring, transparent wash
      // inside, so nothing opaque sits at the zone center. This square used to
      // be pushed here — before loot diamonds are drawn — and lootvis hides any
      // diamond whose center falls in an occupied rect, which swallowed the
      // eligible Bloodfen Barrow diamond (23a1). Defer the reservation instead:
      // diamonds see a clear center, while name-pill placement keeps the exact
      // pre-fix layout because the square is occupied again by pill time.
      zoneCenterSquares.push({ x: px - r * 0.35, y: py - r * 0.35, w: r * 0.7, h: r * 0.7 });
      const ax = U.clamp(px, mapRect.x + 6, Math.max(mapRect.x + 6, mapRect.x + mapRect.w - 6));
      const ay = U.clamp(py, mapRect.y + 6, Math.max(mapRect.y + 6, mapRect.y + mapRect.h - 6));
      specs.push({
        px: ax, py: ay, r: Math.min(r * 0.55, 38),
        text: String(z.name || z.short || '').toUpperCase(),
        color: '#ffdba8', font: zoneFont, cur: false, priority: 2, skipIfOverlap: 40,
      });
    }
    ctx.restore();

    // Boss lairs: crimson crown markers. Slain bosses dim to a grey dashed ring.
    const combat = currentRaid ? (window.__game ? window.__game.combat : null) : null;
    for (let i = 0; i < bossMarks.length; i++) {
      const bm = bossMarks[i];
      const l = bm.l;
      const px = bm.px, py = bm.py;
      let alerted = false;
      if (!l.slain && combat && combat.enemies) {
        for (let j = 0; j < combat.enemies.length; j++) {
          const e = combat.enemies[j];
          if (e.alive && e.lair === l && e.state === 'combat') { alerted = true; break; }
        }
      }
      const key = 'lair:' + l.id;
      const selected = selectedKey === key;
      drawBossMarker(ctx, px, py, bossR, {
        color: l.color, slain: !!l.slain, alerted: alerted, selected: selected,
      });
      specs.push({
        px: px, py: py, r: bossR,
        text: String(l.name || l.short || '').toUpperCase(),
        color: l.slain ? '#cfc6b2' : '#ffe9a8', font: fontPx, cur: selected,
        priority: 1, skipIfOverlap: selected ? false : 60,
      });
      hitSpecs.push({ id: key, x: px, y: py, r: bossR });
    }

    // Extraction portals: start undiscovered under the fog until found in-world.
    const zones = world.zones || RS.ZONES || [];
    const raidZones = currentRaid && currentRaid.zones ? currentRaid.zones : null;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const rz = findZoneById(raidZones, z.id);
      const active = !!(rz && rz.inside);
      const extDisc = active || (RS.SpawnUnlocks ? RS.SpawnUnlocks.isExtractionDiscovered(z.id, regionId) : true);
      if (!extDisc) continue;
      const cm = clampMarker(mx(z.x), my(z.y), extR);
      if (cm.off) continue;
      const px = cm.x, py = cm.y;
      const sealed = rz ? (rz.open === false) : (z.opensAfter !== undefined);
      const key = 'zone:' + regionId + ':' + z.id;
      const selected = selectedKey === key;
      drawExtractionMarker(ctx, px, py, extR, {
        sealed: sealed, active: active, selected: selected,
      });
      occupied.push({ x: px - extR - 1.5, y: py - extR - 1.5, w: extR * 2 + 3, h: extR * 2 + 3 });
      specs.push({
        px: px, py: py, r: extR,
        text: String(z.name || z.short || z.id).toUpperCase(),
        color: active ? '#ffe9a8' : (sealed ? '#f0d9a8' : '#bff2c8'),
        font: fontPx, cur: selected, priority: 3, skipIfOverlap: selected ? false : 40,
      });
    }

    // Crossings are not extractions. Draw actual generated gates in a distinct
    // cyan diamond with destination and lock state, without awarding discovery
    // XP or pretending that a planned crossing is an exit.
    if(mapMode!=='select' && RS.ContinentTravelGraph){
      for(const {gate:g,key} of routeGates(world)){
        const check=RS.ContinentTravelGraph.travelCheck(regionId,g.destination,g.routeId);
        const size=Math.max(6,extR*.76),cm=clampMarker(mx(g.x),my(g.y),size);
        if(cm.off)continue;
        const color=check.ok?'#95eaff':'#8a9aa4';
        ctx.save();ctx.fillStyle='rgba(15,26,35,.9)';ctx.strokeStyle=color;ctx.lineWidth=1.5;
        ctx.beginPath();ctx.moveTo(cm.x,cm.y-size);ctx.lineTo(cm.x+size,cm.y);
        ctx.lineTo(cm.x,cm.y+size);ctx.lineTo(cm.x-size,cm.y);ctx.closePath();ctx.fill();ctx.stroke();
        ctx.fillStyle=color;ctx.font='bold '+Math.round(size*1.1)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(check.ok?'↔':'×',cm.x,cm.y);ctx.restore();
        occupied.push({x:cm.x-size-1,y:cm.y-size-1,w:size*2+2,h:size*2+2});
        const surveyed=!!(RS.Save&&RS.Save.isDiscovered&&RS.Save.isDiscovered(key));
        specs.push({px:cm.x,py:cm.y,r:size,text:String(g.name+(check.ok?'':' · LOCKED')+(surveyed?' · CHARTED':'')).toUpperCase(),color,font:fontPx,cur:false,priority:2,skipIfOverlap:40});
      }
    }

    // Early-raid extraction guidance: always reveal the nearest open gate
    // (even if undiscovered) and mark other undiscovered gates with dim '?'
    // rim beacons.
    const guideRaid = mapMode !== 'select' && currentPlayer && currentRaid && currentRaid.zones ? currentRaid : null;
    let nearestExt = null;
    if (guideRaid) {
      let bestOpen = null, bestOpenD = Infinity, bestAny = null, bestAnyD = Infinity;
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        const rz = findZoneById(guideRaid.zones, z.id);
        const open = rz ? rz.open !== false : !(z.opensAfter > 0);
        const d = Math.hypot(z.x - currentPlayer.x, z.y - currentPlayer.y);
        const disc = !!(rz && rz.inside) || (RS.SpawnUnlocks ? RS.SpawnUnlocks.isExtractionDiscovered(z.id, regionId) : true);
        const info = { z: z, rz: rz, open: open, d: d, disc: disc };
        if (d < bestAnyD) { bestAnyD = d; bestAny = info; }
        if (open && d < bestOpenD) { bestOpenD = d; bestOpen = info; }
      }
      nearestExt = bestOpen || bestAny;
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        const rz = findZoneById(guideRaid.zones, z.id);
        const disc = !!(rz && rz.inside) || (RS.SpawnUnlocks ? RS.SpawnUnlocks.isExtractionDiscovered(z.id, regionId) : true);
        if (disc) continue;
        const cm = clampMarker(mx(z.x), my(z.y), extR);
        if (cm.off) continue;
        const px = cm.x, py = cm.y;
        const isNearest = nearestExt && nearestExt.z === z;
        if (isNearest) {
          const sealed = rz ? rz.open === false : (z.opensAfter > 0);
          drawExtractionMarker(ctx, px, py, extR, { sealed: sealed, active: false, selected: false });
          specs.push({
            px: px, py: py, r: extR,
            text: String(z.name || z.short || z.id).toUpperCase(),
            color: sealed ? '#f0d9a8' : '#bff2c8', font: fontPx, cur: false, priority: 3, skipIfOverlap: false,
          });
        } else {
          ctx.save();
          ctx.globalAlpha = 0.42;
          ctx.setLineDash([2.4, 2.2]);
          ctx.strokeStyle = '#cfe8d4';
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(px, py, extR * 0.78, 0, TAU); ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = '700 ' + Math.round(extR * 1.05) + 'px Georgia, serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#e6f4e8';
          ctx.fillText('?', px, py + 0.5);
          ctx.restore();
        }
        occupied.push({ x: px - extR - 1.5, y: py - extR - 1.5, w: extR * 2 + 3, h: extR * 2 + 3 });
      }
    }

    // Drop-in spawn pins. In raid mode only unlocked spawns (plus the raid's
    // drop point) are shown; in select mode locked spawns show a lock pin.
    // Positions and occupied rects were pre-reserved before the cartography
    // banners so the pins never draw on top of a banner (e.g. FROST).
    for (let i = 0; i < spawnMarks.length; i++) {
      const sm = spawnMarks[i];
      const sp = sm.sp;
      const unlocked = sm.unlocked;
      const cur = sm.cur;
      const px = sm.px, py = sm.py;
      const sel = mapMode === 'select' && unlocked && sp.id === mapSpawnId;
      drawSpawnMarker(ctx, px, py, spawnR, { selected: sel, current: cur, hot: sp.tier === 'hot', locked: !unlocked });
      const isPick = sel || cur;
      if (unlocked || isPick) {
        specs.push({
          px: px, py: py, r: spawnR,
          text: String(sp.short || sp.name || '').toUpperCase(),
          color: isPick ? '#fff3c4' : '#cfe9ff', font: fontPx,
          cur: isPick, priority: isPick ? 0 : 4,
          skipIfOverlap: isPick ? false : 28,
        });
      }
      hitSpecs.push({ id: sp.id, x: px, y: py, r: spawnR, spawn: true });
    }
    mapHitTargets = hitSpecs;

    // Discovered places (biome/village/landmark/cave): icon badge + full name
    // pill. Undiscovered places stay hidden under the fog. Lair and extraction
    // entries are excluded here because their dedicated markers above already
    // show them; those places still count toward discovery progress.
    const places = placesFor(world);
    for (let i = 0; i < places.length; i++) {
      const p = places[i];
      if (p.kind === 'lair' || p.kind === 'extraction') continue;
      if (!RS.Save || !RS.Save.isDiscovered || !RS.Save.isDiscovered(p.key)) continue;
      const cm = clampMarker(mx(p.x), my(p.y), iconR);
      if (cm.off) continue;
      const px = cm.x, py = cm.y;
      const selected = selectedKey === p.key;
      drawBadge(ctx, px, py, iconR, p.color, p.kind, {
        badgeLine: 1.8, glyphColor: '#fff6dc', selected: selected,
      });
      occupied.push({ x: px - iconR - 1.5, y: py - iconR - 1.5, w: iconR * 2 + 3, h: iconR * 2 + 3 });
      specs.push({
        px: px, py: py, r: iconR, text: p.name, color: p.color, font: fontPx,
        cur: selected, priority: selected ? 1 : 5,
        skipIfOverlap: selected ? false : 30,
      });
    }

    // Loot container diamonds and Wilderness corner badges go under the name
    // pills so POI text always renders cleanly on top.
    if (RS.Wilderness && RS.Wilderness.drawMapOverlay && world && world.w && !world.continentProfile) {
      ctx.save();
      roundRectPath(ctx, mapRect.x, mapRect.y, mapRect.w, mapRect.h, 2);
      ctx.clip();
      RS.Wilderness.drawMapOverlay(ctx, mapX, mapY, mapW / world.w, performance.now() / 1000, true, { occupied: occupied, mapRect: badgeRect });
      ctx.restore();
    }
    if (RS.LootVis && RS.LootVis.drawAtlasContainers && world && world.w && mapMode !== 'select') {
      RS.LootVis.drawAtlasContainers(ctx, mapX, mapY, mapW / world.w, performance.now() / 1000, {
        world: world, player: currentPlayer, occupied: occupied, labelRect: labelRect,
      });
    }
    // 23a1: now that diamond suppression has run, restore the hot-zone center
    // reservations so name-pill placement is byte-identical to pre-fix.
    for (let i = 0; i < zoneCenterSquares.length; i++) occupied.push(zoneCenterSquares[i]);

    // Active raid objective diamonds & world encounter dots draw BEFORE the
    // name pills and reserve their rects in `occupied`, so live markers never
    // land on top of label glyphs (the same "markers under the name pills"
    // rule the loot container diamonds follow). Objective labels are placed
    // after the main pill pass so they still dodge every placed label.
    const liveGame = window.__game;
    const liveRaid = liveGame && liveGame.screen === 'raid' ? liveGame.raid : null;
    const liveObjMarks = [];
    if (liveRaid && liveRaid.objectives && liveRaid.objectives.length) {
      for (let i = 0; i < liveRaid.objectives.length; i++) {
        const obj = liveRaid.objectives[i];
        if (!obj || obj.done || typeof obj.targetX !== 'number') continue;
        const ocm = clampMarker(mx(obj.targetX), my(obj.targetY), iconR);
        if (ocm.off) continue;
        const ox = ocm.x, oy = ocm.y;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 209, 102, 0.22)';
        ctx.beginPath(); ctx.arc(ox, oy, iconR * 1.45, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffd166';
        ctx.strokeStyle = '#241709';
        ctx.lineWidth = 1.6;
        const r = iconR * 0.78;
        ctx.beginPath();
        ctx.moveTo(ox, oy - r); ctx.lineTo(ox + r, oy); ctx.lineTo(ox, oy + r); ctx.lineTo(ox - r, oy);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
        occupied.push({ x: ox - r - 1.5, y: oy - r - 1.5, w: r * 2 + 3, h: r * 2 + 3 });
        liveObjMarks.push({ obj: obj, ox: ox, oy: oy });
      }
    }
    if (liveRaid && liveRaid.encounters && liveRaid.encounters.length) {
      for (let i = 0; i < liveRaid.encounters.length; i++) {
        const enc = liveRaid.encounters[i];
        if (!enc || enc.done || typeof enc.x !== 'number') continue;
        const ecm = clampMarker(mx(enc.x), my(enc.y), iconR);
        if (ecm.off) continue;
        const ex = ecm.x, ey = ecm.y;
        const col = enc.kind === 'caravan' ? '#ffd166' : (enc.kind === 'shrine' ? '#c98aff' : '#ff7b54');
        ctx.save();
        ctx.fillStyle = col;
        ctx.strokeStyle = '#1d1208';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(ex, ey, iconR * 0.58, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.restore();
        const er = iconR * 0.58 + 1.5;
        occupied.push({ x: ex - er, y: ey - er, w: er * 2, h: er * 2 });
      }
    }

    // Name pills: higher-priority markers (selected spawn, bosses, hot zones,
    // extraction gates) are placed first so they get the clearest spots.
    specs.sort(function (a, b) { return (a.priority || 0) - (b.priority || 0); });
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      placeLabel(ctx, sp.px, sp.py, sp.r, sp.text, sp.color, sp.font, labelRect, occupied, MAP_LABEL_CFG, sp.cur, sp.skipIfOverlap);
    }
    // Raid objective labels go after the POI pills so they dodge everything.
    for (let i = 0; i < liveObjMarks.length; i++) {
      const m = liveObjMarks[i];
      placeLabel(ctx, m.ox, m.oy, iconR, '★ ' + (m.obj.short || m.obj.title), '#ffe08a', fontPx, labelRect, occupied, MAP_LABEL_CFG, false, 40);
    }
    // Bridge name plates (world_roads.js) join the same collision-aware pass
    // instead of painting under the biome/POI pills.
    if (!world.continentProfile && RS.WorldRoads && RS.WorldRoads.drawAtlasBridgeLabels) {
      RS.WorldRoads.drawAtlasBridgeLabels(ctx, mx, my, {
        placeLabel: placeLabel, occupied: occupied, mapRect: labelRect, fontPx: zoneFont,
      });
    }
    if (RS.WorldWaterways && RS.WorldWaterways.drawMapOverlay && world && world.w && !world.continentProfile) {
      RS.WorldWaterways.drawMapOverlay(ctx, mapX, mapY, mapW / world.w, performance.now() / 1000, true);
    }
    if (RS.WorldLife && RS.WorldLife.drawMapOverlay && world && world.w) {
      RS.WorldLife.drawMapOverlay(ctx, mapX, mapY, mapW / world.w, performance.now() / 1000, true, { occupied: occupied, mapRect: labelRect, placeLabel: placeLabel });
    }
    if (RS.WorldRiskLayout && RS.WorldRiskLayout.drawMapOverlay && world && world.w && !world.continentProfile) {
      RS.WorldRiskLayout.drawMapOverlay(ctx, mapX, mapY, mapW / world.w, performance.now() / 1000, true);
    }
    if (RS.Gravestone && RS.Gravestone.drawMapOverlay && world && world.w && !(RS.LootVis && RS.LootVis.getFlag && !RS.LootVis.getFlag('mapGravestone'))) {
      RS.Gravestone.drawMapOverlay(ctx, mapX, mapY, mapW / world.w, performance.now() / 1000, true, { occupied: occupied, mapRect: labelRect, placeLabel: placeLabel });
    }
    if (RS.LootVis && RS.LootVis.setAtlasRect && world && world.w) {
      RS.LootVis.setAtlasRect(mapX, mapY, mapW, mapH, world);
    }
    if (RS.LootVis && RS.LootVis.drawMapOverlay && world && world.w) {
      RS.LootVis.drawMapOverlay(ctx, mapX, mapY, mapW / world.w, performance.now() / 1000, true, {
        world: world, player: currentPlayer, skipContainers: mapMode !== 'select',
        occupied: occupied, labelRect: labelRect,
      });
    }
    if (RS.RaidEvents && RS.RaidEvents.drawMapOverlay && world && world.w) {
      RS.RaidEvents.drawMapOverlay(ctx, mapX, mapY, mapW / world.w, performance.now() / 1000, true);
    }

    // Player position arrow when the atlas is opened during a raid. Drawn last
    // so the raider's position always reads on top of every marker/label.
    if (currentPlayer) {
      drawPlayerArrow(ctx, mx(currentPlayer.x), my(currentPlayer.y), currentPlayer.angle || 0, iconR0(mapW));
    }
    if (guideRaid && nearestExt && currentPlayer) {
      const ax = mx(currentPlayer.x), ay = my(currentPlayer.y);
      const bx = mx(nearestExt.z.x), by = my(nearestExt.z.y);
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      const startPad = iconR + 4, endPad = extR + 4;
      if (len > startPad + endPad + 2) {
        ctx.save();
        roundRectPath(ctx, mapRect.x, mapRect.y, mapRect.w, mapRect.h, 2);
        ctx.clip();
        ctx.globalAlpha = 0.7;
        ctx.strokeStyle = nearestExt.open ? '#9ff0b0' : '#f0d9a8';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(ax + ux * startPad, ay + uy * startPad);
        ctx.lineTo(bx - ux * endPad, by - uy * endPad);
        ctx.stroke();
        ctx.restore();
      }
    }
    updateNearestExtractPill(guideRaid ? nearestExt : null, guideRaid);

    // Golden frame around the visible sheet.
    ctx.save();
    ctx.strokeStyle = '#b6964c';
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, mapRect.x, mapRect.y, mapRect.w, mapRect.h, 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,238,190,0.55)';
    ctx.lineWidth = 0.9;
    roundRectPath(ctx, mapRect.x + 2, mapRect.y + 2, mapRect.w - 4, mapRect.h - 4, 1.5);
    ctx.stroke();
    ctx.restore();

    // Corner compass rose (top-right of the stage, below the legend).
    drawCompass(ctx, W - pad - 22, pad + 22, Math.max(12, Math.min(20, Math.min(W, H) * 0.045)));
  }

  function iconR0(mapW) {
    return Math.max(7.5, Math.min(12.5, mapW / 68));
  }

  function drawCompass(ctx, cx, cy, r) {
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#b6964c';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,238,190,0.4)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.7, 0, TAU); ctx.stroke();
    // Four-point star
    ctx.fillStyle = '#ffd166';
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      const len = i === 0 ? r * 0.86 : r * 0.62;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.lineTo(cx + Math.cos(a + 0.55) * r * 0.22, cy + Math.sin(a + 0.55) * r * 0.22);
      ctx.lineTo(cx, cy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#fff3c8';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.11, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // --------------------------------------------------- drop point preview map
  // Compact 3:2 world preview drawn on the raid-select drop-point picker.
  // Shows danger gradient, hot zones, boss lairs, extraction gates and every
  // drop pin; tapping a pin selects that spawn. Also records hit targets so
  // front.js can map pointer clicks to a spawn id.
  function drawDropMap(canvasEl, opts) {
    if (!canvasEl || !opts || !opts.world) return;
    const world = opts.world;
    const cssW = Math.max(140, canvasEl.clientWidth || 360);
    const cssH = Math.max(90, canvasEl.clientHeight || Math.round(cssW * 2 / 3));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasEl.width = Math.round(cssW * dpr);
    canvasEl.height = Math.round(cssH * dpr);
    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.imageSmoothingEnabled = true;

    const s = Math.min(cssW / world.w, cssH / world.h);
    const mapW = world.w * s, mapH = world.h * s;
    const mapX = (cssW - mapW) / 2, mapY = (cssH - mapH) / 2;
    const mx = function (x) { return mapX + x * s; };
    const my = function (y) { return mapY + y * s; };
    const mapRect = { x: mapX, y: mapY, w: mapW, h: mapH };
    // Safe inner rect for the drop-map pills and biome banners so nothing sits
    // on top of the golden preview frame.
    const labelInset = Math.max(4, Math.min(10, Math.min(cssW, cssH) * 0.03));
    const labelRect = {
      x: mapX + labelInset,
      y: mapY + labelInset,
      w: Math.max(10, mapW - labelInset * 2),
      h: Math.max(10, mapH - labelInset * 2),
    };
    const markerMargin = Math.max(3, Math.min(6, labelInset * 0.75));
    function clampMarker(px, py, r) {
      const m = r + markerMargin;
      const x0 = mapRect.x + m, x1 = mapRect.x + mapRect.w - m;
      const y0 = mapRect.y + m, y1 = mapRect.y + mapRect.h - m;
      return {
        x: U.clamp(px, Math.min(x0, x1), Math.max(x0, x1)),
        y: U.clamp(py, Math.min(y0, y1), Math.max(y0, y1)),
      };
    }

    // Underlay: painted parchment cartography (or legacy atlasSheet fallback).
    const cartoDrop = RS.MapCartography && RS.MapCartography.getParchmentSheet
      ? RS.MapCartography.getParchmentSheet(world, mapW, mapH) : null;
    const sheet = world.atlasSheet ? world.atlasSheet() : {
      canvas: world.minimap, S: world.minimapS, X0: world.minimapX0, Y0: world.minimapY0,
    };
    if (cartoDrop) {
      ctx.save();
      ctx.beginPath();
      roundRectPath(ctx, mapX, mapY, mapW, mapH, 2);
      ctx.clip();
      ctx.drawImage(cartoDrop, 0, 0, cartoDrop.width, cartoDrop.height, mapX, mapY, mapW, mapH);
      ctx.restore();
    } else if (sheet && sheet.canvas) {
      ctx.save();
      ctx.beginPath();
      roundRectPath(ctx, mapX, mapY, mapW, mapH, 2);
      ctx.clip();
      ctx.drawImage(sheet.canvas, sheet.X0, sheet.Y0, world.w * sheet.S, world.h * sheet.S, mapX, mapY, mapW, mapH);
      ctx.restore();
    } else {
      ctx.fillStyle = '#d9c394';
      ctx.fillRect(mapX, mapY, mapW, mapH);
    }

    // Danger gradient wash centred on the Haven hub (RS.SPAWN).
    const dz = RS.DangerZones;
    const grad = (dz && dz.gradient) || RS.DANGER_GRADIENT || {};
    const hub = world.continentProfile ? world.continentProfile.spawn : RS.SPAWN || world.spawn || { x: world.w / 2, y: world.h / 2 };
    const sx = mx(hub.x), sy = my(hub.y);
    const safeR = (grad.safeRadius || 2800) * s;
    const midR = (grad.midRadius || 6200) * s;
    const deepR = (grad.deepRadius || 8000) * s;
    const gateR = (grad.gateSafeRadius || 1050) * s;
    const maxR = Math.hypot(Math.max(hub.x, world.w - hub.x), Math.max(hub.y, world.h - hub.y)) * s;

    ctx.save();
    ctx.beginPath();
    roundRectPath(ctx, mapX, mapY, mapW, mapH, 2);
    ctx.clip();

    const rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, maxR);
    rg.addColorStop(0, 'rgba(126,232,166,0.18)');
    rg.addColorStop(Math.min(1, safeR / maxR), 'rgba(126,232,166,0.11)');
    rg.addColorStop(Math.min(1, midR / maxR), 'rgba(255,206,104,0.16)');
    rg.addColorStop(Math.min(1, deepR / maxR), 'rgba(255,130,64,0.21)');
    rg.addColorStop(1, 'rgba(255,84,46,0.28)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(sx, sy, maxR, 0, TAU); ctx.fill();

    // Gate safe pockets (only revealed for discovered extraction gates).
    const dropRegId = (world.region && world.region.id) || 'isle';
    // Gate wash must come from the selected world's own zones (e.g. Crypts
    // bone/silent/sunken), not the global isle RS.ZONES list.
    const gates = (world.zones && world.zones.length) ? world.zones : (RS.ZONES || []);
    for (let i = 0; i < gates.length; i++) {
      if (RS.SpawnUnlocks && !RS.SpawnUnlocks.isExtractionDiscovered(gates[i].id, dropRegId)) continue;
      const gx = mx(gates[i].x), gy = my(gates[i].y);
      const gr = Math.max(2.5, (gateR + gates[i].radius) * s);
      ctx.fillStyle = 'rgba(110,235,165,0.16)';
      ctx.beginPath(); ctx.arc(gx, gy, gr, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(143,228,160,0.55)';
      ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.arc(gx, gy, gr, 0, TAU); ctx.stroke();
    }

    // Gradient rings.
    function ring(r, color, width, dash) {
      if (r <= 0.5) return;
      ctx.save();
      if (dash) ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    ring(safeR, 'rgba(143,228,160,0.7)', 1.2, null);
    ring(midR, 'rgba(255,209,102,0.75)', 1.3, null);
    ring(deepR, 'rgba(255,138,76,0.6)', 1.1, [2.4, 1.6]);
    ctx.restore();

    const occupied = [];
    const markerR = Math.max(6, Math.min(11, Math.min(cssW, cssH) * 0.042));
    const spawnR = Math.max(5.2, Math.min(8.4, markerR * 0.72));
    const bossR = Math.max(4.8, Math.min(7.2, markerR * 0.64));
    const extR = Math.max(4.6, Math.min(6.6, markerR * 0.58));
    const hitSpecs = [];

    // Reserve the DOM "WORLD MAP" button overlay so biome banners and labels
    // never sit underneath it.
    const dropBtn = canvasEl.parentElement ? canvasEl.parentElement.querySelector('.select-drop-map-btn') : null;
    if (dropBtn) {
      const cr = canvasEl.getBoundingClientRect();
      const br = dropBtn.getBoundingClientRect();
      if (cr.width > 0 && cr.height > 0 && br.width > 0 && br.height > 0) {
        const sx = cssW / cr.width, sy = cssH / cr.height;
        const bx = (br.left - cr.left) * sx;
        const by = (br.top - cr.top) * sy;
        const bw = br.width * sx;
        const bh = br.height * sy;
        // Only reserve a rect when the button actually overlaps the canvas
        // (on short touch landscape it is a toolbar strip above the map).
        if (bx < cssW && by < cssH && bx + bw > 0 && by + bh > 0) {
          occupied.push({ x: bx, y: by, w: bw, h: bh });
        }
      }
    }

    // Hot zone rings: background cartography clipped to the map frame so the
    // rings never spill past the border and biome banners draw over them.
    const dangerZones = world.dangerZones || RS.DANGER_ZONES || [];
    ctx.save();
    roundRectPath(ctx, mapX, mapY, mapW, mapH, 2);
    ctx.clip();
    for (let i = 0; i < dangerZones.length; i++) {
      const z = dangerZones[i];
      const tier = dz && dz.tierOf ? dz.tierOf(z) : null;
      if ((tier ? tier.key : z.tier) !== 'hot') continue;
      const px = mx(z.x), py = my(z.y);
      const r = Math.max(7, z.radius * s);
      drawHotZoneRing(ctx, px, py, r, { selected: false });
      occupied.push({ x: px - r * 0.35, y: py - r * 0.35, w: r * 0.7, h: r * 0.7 });
    }
    ctx.restore();

    // Pre-reserve boss lair, extraction portal, and drop pin marker rects
    // BEFORE the cartography pass so biome banners (MIREBOG, RUINS, SHORE...)
    // never get placed under an icon — markers draw after the banners and
    // would otherwise cover their first letters.
    const lairs = world.bossLairs || RS.BOSS_LAIRS || [];
    const bossMarks = [];
    for (let i = 0; i < lairs.length; i++) {
      const cm = clampMarker(mx(lairs[i].x), my(lairs[i].y), bossR);
      bossMarks.push({ l: lairs[i], px: cm.x, py: cm.y });
      occupied.push({ x: cm.x - bossR - 1.5, y: cm.y - bossR - 1.5, w: bossR * 2 + 3, h: bossR * 2 + 3 });
    }

    // Extraction portals (only revealed once discovered in-world).
    const zones = world.zones || RS.ZONES || [];
    const extMarks = [];
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (RS.SpawnUnlocks && !RS.SpawnUnlocks.isExtractionDiscovered(z.id, dropRegId)) continue;
      const cm = clampMarker(mx(z.x), my(z.y), extR);
      extMarks.push({ z: z, px: cm.x, py: cm.y });
      occupied.push({ x: cm.x - extR - 1.5, y: cm.y - extR - 1.5, w: extR * 2 + 3, h: extR * 2 + 3 });
    }

    // Drop pins. The selected pin is drawn last so it sits on top.
    const spawns = (opts.spawns || RS.SPAWN_POINTS || []).slice();
    spawns.sort(function (a, b) {
      const sa = a.id === opts.selectedId ? 1 : 0;
      const sb = b.id === opts.selectedId ? 1 : 0;
      return sa - sb;
    });
    let selSpec = null;
    const spawnMarks = [];
    for (let i = 0; i < spawns.length; i++) {
      const sp = spawns[i];
      const unlocked = !RS.SpawnPoints || !RS.SpawnPoints.isUnlocked || RS.SpawnPoints.isUnlocked(sp);
      const cm = clampMarker(mx(sp.x), my(sp.y), spawnR);
      const sel = unlocked && sp.id === opts.selectedId;
      spawnMarks.push({ sp: sp, px: cm.x, py: cm.y, sel: sel, unlocked: unlocked });
      occupied.push({ x: cm.x - spawnR - 1.5, y: cm.y - spawnR - 1.5, w: spawnR * 2 + 3, h: spawnR * 2 + 3 });
      hitSpecs.push({ id: sp.id, x: cm.x, y: cm.y, r: spawnR });
      if (sel) {
        selSpec = {
          px: cm.x, py: cm.y, r: spawnR,
          text: String(sp.short || sp.name || '').toUpperCase(),
          color: sp.tier === 'hot' ? '#ffe1b6' : '#fff3c4',
          font: Math.max(8.5, Math.min(11, cssW * 0.034)),
        };
      }
    }

    if (RS.MapCartography && RS.MapCartography.drawAtlasCartographyOverlays) {
      ctx.save();
      roundRectPath(ctx, mapX, mapY, mapW, mapH, 2);
      ctx.clip();
      const cartoPlacer = RS.MapCartography.drawAtlasCartographyOverlays(ctx, world, mx, my, mapRect, {
        isFullMap: false, zoom: 1, occupied: occupied, labelRect: labelRect,
      });
      if (cartoPlacer && cartoPlacer.occupied) {
        for (let ci = occupied.length; ci < cartoPlacer.occupied.length; ci++) {
          const cr = cartoPlacer.occupied[ci];
          if (cr && cr.w > cr.h * 2.5) occupied.push(cr);
        }
      }
      ctx.restore();
    }

    // Boss lairs.
    for (let i = 0; i < bossMarks.length; i++) {
      const m = bossMarks[i];
      drawBossMarker(ctx, m.px, m.py, bossR, { color: m.l.color, slain: !!m.l.slain, alerted: false });
    }

    // Extraction portals.
    for (let i = 0; i < extMarks.length; i++) {
      const m = extMarks[i];
      drawExtractionMarker(ctx, m.px, m.py, extR, { sealed: m.z.opensAfter !== undefined, active: false });
    }

    // Drop pin markers (selected drawn last, on top).
    for (let i = 0; i < spawnMarks.length; i++) {
      const m = spawnMarks[i];
      drawSpawnMarker(ctx, m.px, m.py, spawnR, { selected: m.sel, current: false, hot: m.sp.tier === 'hot', locked: !m.unlocked });
    }

    if (selSpec) {
      placeLabel(ctx, selSpec.px, selSpec.py, selSpec.r, selSpec.text, selSpec.color, selSpec.font,
        labelRect, occupied, {
          labelPadX: 4, labelPadY: 2, labelGap: 3, pillR: 2.4, far: true, farIfOverlap: true,
          pillBg: 'rgba(20,14,8,0.9)', pillStroke: 'rgba(255,209,102,0.65)', pillLine: 0.9,
        }, true, false);
    }

    // Frame.
    ctx.save();
    ctx.strokeStyle = '#b6964c';
    ctx.lineWidth = 2;
    roundRectPath(ctx, mapX, mapY, mapW, mapH, 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,238,190,0.5)';
    ctx.lineWidth = 0.8;
    roundRectPath(ctx, mapX + 2, mapY + 2, mapW - 4, mapH - 4, 1.4);
    ctx.stroke();
    ctx.restore();

    canvasEl._dropLayout = { cssW: cssW, cssH: cssH, markers: hitSpecs };
  }

  function hitDropMap(canvasEl, clientX, clientY) {
    if (!canvasEl) return null;
    const layout = canvasEl._dropLayout;
    const rect = canvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const scaleX = layout ? layout.cssW / rect.width : 1;
    const scaleY = layout ? layout.cssH / rect.height : 1;
    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;
    const markers = layout ? layout.markers : null;
    if (!markers || !markers.length) return null;
    let best = null, bestD = Infinity;
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const d = Math.hypot(x - m.x, y - m.y);
      const hitR = Math.max(20, m.r * 2.4);
      if (d <= hitR && d < bestD) { bestD = d; best = m.id; }
    }
    return best;
  }

  // ------------------------------------------------------------- list panel
  // Read-only active world event status row for the live raid atlas. Only the
  // real current-raid exterior world event; never select/drop preview, dungeon,
  // camp (no active raid), missing event or stopped raid. Map labels/canvas and
  // collision-aware suppression are untouched — this row is the always-visible
  // title + distance cue when the on-map label is suppressed.
  function activeEventStatusHtml(world) {
    if (!world || world.isDungeon || !currentRaid) return '';
    if (!RS.WorldLife || typeof RS.WorldLife.getActiveEvent !== 'function') return '';
    const ev = RS.WorldLife.getActiveEvent();
    if (!ev || !ev.title) return '';
    let cue = '#ff5d6c';
    if (typeof ev.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(ev.color)) cue = ev.color;
    let dist = '';
    if (currentPlayer && typeof ev.x === 'number' && typeof ev.y === 'number' &&
        typeof currentPlayer.x === 'number' && typeof currentPlayer.y === 'number') {
      const d = Math.round(Math.hypot(ev.x - currentPlayer.x, ev.y - currentPlayer.y) / 24);
      if (isFinite(d)) dist = '<span style="margin-left:auto;flex:0 0 auto;color:#ffd9de;font-weight:700;white-space:nowrap">' + d + ' m</span>';
    }
    return '<div class="map-event-status" data-world-event-status="' + escHtml(String(ev.type || 'event')) + '" role="status" aria-label="Active world event" ' +
      'style="display:flex;align-items:center;gap:8px;margin:0 0 10px;padding:8px 10px;border:1px solid ' + cue + '88;border-left:4px solid ' + cue + ';border-radius:10px;' +
      'background:linear-gradient(90deg,' + cue + '2e,' + cue + '14);color:#fff3f4;font-size:13px;font-weight:700;letter-spacing:.02em">' +
      '<span aria-hidden="true" style="flex:0 0 auto;width:10px;height:10px;border-radius:50%;background:' + cue + ';box-shadow:0 0 7px ' + cue + '"></span>' +
      '<span style="flex:1 1 auto;min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:1.25">' + escHtml(String(ev.title)) + '</span>' + dist + '</div>';
  }

  // Veil Cartographer's Bearings — read-only exploration assistance. While the
  // full raid atlas is genuinely open for an active living raid in the CURRENT
  // world/region, show one compact approximate 8-way heading + distance
  // rounded to 25 m buckets (native CFG.metersPerPx) to the nearest finite,
  // still-unknown physical landmark from the actual placesFor registry.
  // Never POI/cave/extraction, locked continent-travel/campaign gates, foreign
  // regions or missing coordinates. Deliberately NO name, key, exact position,
  // marker, geometry, fog, route or reward — and no Save/XP side effects.
  // Recomputed from the live player pose on every panel refresh, so real Save
  // discovery changes drop the option on the next refresh (and an award that
  // lands while the atlas is open refreshes it immediately).
  var BEARING_HEADINGS = ['EAST', 'SOUTHEAST', 'SOUTH', 'SOUTHWEST', 'WEST', 'NORTHWEST', 'NORTH', 'NORTHEAST'];
  function cartographerBearingHtml(world) {
    if (!mapOpen || mapMode !== 'raid') return '';
    if (!world || world.isDungeon) return '';
    const p = currentPlayer;
    if (!p || p.alive === false) return '';
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return '';
    const raid = currentRaid;
    if (!raid || raid.state !== 'active') return '';
    const regionId = (world.region && world.region.id) || 'isle';
    if (raid.region && raid.region.id !== regionId) return '';
    const places = placesFor(world);
    let best = null, bestD = Infinity;
    for (let i = 0; i < places.length; i++) {
      const pl = places[i];
      if (!pl || pl.kind !== 'landmark') continue;
      if (pl.regionId !== regionId) continue; // foreign region place
      if (!Number.isFinite(pl.x) || !Number.isFinite(pl.y)) continue; // missing coords
      const ref = pl.ref;
      if (ref && (ref.continentTravel || ref.continentCampaign)) continue; // locked travel gate, not a physical landmark
      if (RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered(pl.key)) continue; // already known
      const d = Math.hypot(pl.x - p.x, pl.y - p.y);
      if (d < bestD) { bestD = d; best = pl; }
    }
    if (!best) return '';
    const idx = ((Math.round(Math.atan2(best.y - p.y, best.x - p.x) / (Math.PI / 4)) % 8) + 8) % 8;
    const mpp = (RS.CFG && RS.CFG.metersPerPx) || 1 / 16;
    const bucket = Math.max(25, Math.round(bestD * mpp / 25) * 25);
    return '<div class="map-bearing-row" data-cartographer-bearing="approx" role="status" ' +
      'aria-label="Cartographer approximate bearing" ' +
      'style="display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;margin:0 0 10px;padding:7px 10px;' +
      'border:1px solid #8f7b5588;border-left:4px solid #ffcf6b;border-radius:10px;' +
      'background:rgba(18,12,6,0.84);color:#f4e8c8;font-size:12px;line-height:1.35">' +
      '<span aria-hidden="true" style="flex:0 0 auto">🧭</span>' +
      '<span style="flex:1 1 auto;min-width:0;white-space:normal;overflow-wrap:anywhere;font-weight:700">' +
      'Cartographer: approx ' + BEARING_HEADINGS[idx] + ' · ~' + bucket + ' m</span>' +
      '<span style="flex:1 1 100%;min-width:0;color:#cbb98d;font-size:11px">Approximate bearing only — no name, key, coordinate or route guaranteed.</span></div>';
  }

  // Compact read-only Frontier Route Passport status row for the live world
  // atlas (raid/camp modes only — the drop-point select preview is untouched).
  function routePassportHtml(world) {
    if (!world || world.isDungeon) return '';
    let st = null;
    try { st = routePassportStatus(world); } catch (err) { return ''; }
    if (!st || !st.total) return '';
    return '<div class="map-passport-row" data-route-passport="charted" role="status" ' +
      'aria-label="Frontier route passport" ' +
      'style="display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;margin:0 0 10px;padding:7px 10px;' +
      'border:1px solid #3f6f7f88;border-left:4px solid #95eaff;border-radius:10px;' +
      'background:rgba(8,18,24,0.84);color:#d8f4ff;font-size:12px;line-height:1.35">' +
      '<span aria-hidden="true" style="flex:0 0 auto">🧾</span>' +
      '<span style="flex:1 1 auto;min-width:0;white-space:normal;overflow-wrap:anywhere;font-weight:700">' +
      'Route passport — charted ' + st.charted + ' / ' + st.total + ' local gates</span>' +
      '<span style="flex:1 1 100%;min-width:0;color:#9fc9d8;font-size:11px">Observational survey only — no rewards, locked gates included.</span></div>';
  }

  // ------------------------------------------------ Chartmaker's chart panel
  function chartRouteUnits(points) {
    let u = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      u += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
    }
    return u;
  }

  function resetChartmaker(world) {
    chartChoice = 'off';
    chartWorldId = (world && world.region && world.region.id) || null;
  }

  // Current chart trace for the open map, or null. Recomputed live so the
  // honest discovered/recommended state always matches the saved place flags.
  function chartActiveTrace(world) {
    if (!mapOpen || chartChoice === 'off' || !world) return null;
    if (chartWorldId && chartWorldId !== ((world.region && world.region.id) || null)) return null;
    return chartmakerRoute(world, chartChoice);
  }

  function chartmakerPanelHtml(world) {
    if (!world || world.isDungeon || !mapOpen) return '';
    if (!chartmakerEligible(world)) return '';
    const scout = chartmakerRoute(world, 'scout');
    const push = chartmakerRoute(world, 'push');
    if (!scout && !push) return ''; // no real generated roads — show nothing
    const start = findPlace(world, 'landmark:storm-landmark');
    const grotto = findPlace(world, 'cave:storm-cave');
    const tomb = findPlace(world, 'cave:storm-dungeon');
    const grottoKnown = chartPlaceDiscovered('cave:storm-cave');
    const tombKnown = chartPlaceDiscovered('cave:storm-dungeon');
    const speed = (RS.CFG && RS.CFG.player && RS.CFG.player.speed) || 252;
    const activeRoute = chartChoice === 'scout' ? scout : (chartChoice === 'push' ? push : null);
    const active = activeRoute ? chartChoice : 'off';
    function opt(id, label) {
      if (!routes_have(id)) return '';
      const on = active === id;
      return '<button type="button" data-chart-choice="' + id + '" aria-pressed="' + on + '" ' +
        'style="flex:0 0 auto;min-height:30px;padding:4px 10px;border-radius:8px;cursor:pointer;' +
        'font:inherit;font-size:11px;font-weight:700;letter-spacing:0.04em;' +
        (on ? 'border:1px solid #ffd166;background:rgba(255,209,102,0.18);color:#ffe9b3' :
              'border:1px solid #3f6f7f88;background:rgba(8,18,24,0.7);color:#9fc9d8') + '">' +
        escHtml(label) + '</button>';
    }
    function routes_have(id) { return id === 'off' || (id === 'scout' ? scout : push); }
    let detail = 'Chart ink from the Siren Tide chart — a remembered sketch, not revealed ground, a safe path or a travel guarantee.';
    let lead = '';
    const tr = active === 'off' ? null : (active === 'scout' ? scout : push);
    if (tr) {
      const u = chartRouteUnits(tr.points);
      const target = tr.toKey === (tomb && tomb.key) ? tomb : grotto;
      detail = escHtml((start && start.name) || 'Siren’s Teeth') + ' → ' +
        escHtml((target && target.name) || 'the ridge') + ' · ≈' + Math.round(u / 16) + ' m · ~' +
        Math.round(u / speed) + ' s on foot · chart ink only — not revealed, safe or guaranteed.';
      if (tr.recommended) lead = 'First-discovery lead — ' +
        escHtml((target && target.name) || 'the destination') + ' is not charted yet.';
    }
    return '<div class="map-chart-row" data-chart-panel="storm" role="group" aria-label="Chartmaker’s chart" ' +
      'style="display:flex;flex-direction:column;gap:6px;margin:0 0 10px;padding:8px 10px;' +
      'border:1px solid #8a6d2f88;border-left:4px solid #ffd166;border-radius:10px;' +
      'background:rgba(24,18,8,0.84);color:#f3e6c2;font-size:12px;line-height:1.35">' +
      '<div style="display:flex;align-items:center;gap:6px;font-weight:700">' +
      '<span aria-hidden="true">🗺️</span>Chartmaker’s chart' +
      '<span style="flex:1 1 auto;min-width:0;color:#c9b98a;font-size:10.5px;font-weight:400;text-align:right">' +
      'Grotto ' + (grottoKnown ? 'charted' : 'not charted') + ' · Tomb ' + (tombKnown ? 'charted' : 'not charted') +
      '</span></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:6px">' +
      opt('off', 'Off') + opt('scout', 'Scout Grotto') + opt('push', 'Push to Tomb') +
      '</div>' +
      '<span style="min-width:0;overflow-wrap:anywhere;color:#e8d9a8;font-size:11px">' + detail + '</span>' +
      (lead ? '<span style="min-width:0;color:#ffd166;font-size:11px;font-weight:700">' + lead + '</span>' : '') +
      '</div>';
  }

  function refreshPanel() {
    if (!currentWorld || !countEl) return;
    const world = currentWorld;
    const region = world.region || {};
    const regionName = String(region.name || 'The Whispering Woods').toUpperCase();
    const selectMode = mapMode === 'select';

    if (selectMode) {
      if (titleEl) titleEl.textContent = 'DROP POINT MAP';
      if (kickerEl) kickerEl.textContent = 'PICK YOUR DROP POINT · ' + regionName;
      const spawns = RS.SPAWN_POINTS || [];
      let unlockedCount = 0;
      for (let i = 0; i < spawns.length; i++) {
        if (!RS.SpawnPoints || !RS.SpawnPoints.isUnlocked || RS.SpawnPoints.isUnlocked(spawns[i])) unlockedCount++;
      }
      countEl.textContent = unlockedCount + ' / ' + spawns.length + ' unlocked';
      if (fillEl) fillEl.style.width = (spawns.length ? (unlockedCount / spawns.length) * 100 : 100) + '%';
      if (xpEl) xpEl.textContent = 'SAFE / HOT RISK';
      if (footEl) footEl.innerHTML = mapFootHtml();
      if (!listEl) return;
      const groups = [
        { key: 'haven', label: 'SAFE CORE', icon: 'disc_spawn' },
        { key: 'waystone', label: 'WAYSTONES · DISCOVERED', icon: 'disc_spawn' },
        { key: 'edge', label: 'EDGE · FRONTIER', icon: 'disc_spawn' },
        { key: 'hot', label: 'HOT ZONE · RISKY', icon: 'disc_hot' },
      ];
      let html = '';
      for (let gi = 0; gi < groups.length; gi++) {
        const g = groups[gi];
        let groupHtml = '';
        let count = 0, gUnlocked = 0;
        for (let i = 0; i < spawns.length; i++) {
          const sp = spawns[i];
          if (sp.cat !== g.key) continue;
          count++;
          const unlocked = !RS.SpawnPoints || !RS.SpawnPoints.isUnlocked || RS.SpawnPoints.isUnlocked(sp);
          if (unlocked) gUnlocked++;
          const risk = RS.SpawnPoints.riskOf(sp);
          const sel = unlocked && sp.id === mapSpawnId;
          const tip = unlocked
            ? (sp.name + ' — ' + risk.label + ': ' + (sp.hint || sp.desc || ''))
            : (sp.name + ' — ' + (sp.unlockHint || 'Discover & extract here to unlock'));
          groupHtml += '<button class="map-row drop-row' + (sel ? ' selected' : '') + (!unlocked ? ' locked' : '') + '" type="button" data-spawn-id="' + escHtml(sp.id) + '" aria-pressed="' + (sel ? 'true' : 'false') + '" aria-disabled="' + (!unlocked ? 'true' : 'false') + '" title="' + escHtml(tip) + '">' +
            '<span class="map-row-ico" style="color:' + escHtml(unlocked ? risk.color : '#8b95a3') + '">' + (RS.Icons ? RS.Icons.svg('disc_spawn') : '') + '</span>' +
            '<span class="map-row-name">' + (unlocked ? '' : '🔒 ') + escHtml(sp.name) + '</span>' +
            '<span class="drop-risk ' + (unlocked ? risk.tier : 'locked') + '">' + escHtml(unlocked ? risk.label : 'LOCKED') + '</span>' +
          '</button>';
        }
        if (!groupHtml) continue;
        html += '<div class="map-group">' +
          '<div class="map-group-head drop-group-head ' + g.key + '">' +
            '<span class="map-group-ico">' + (RS.Icons ? RS.Icons.svg(g.icon) : '') + '</span>' +
            '<span class="map-group-name">' + escHtml(g.label) + '</span>' +
            '<span class="map-group-count">' + gUnlocked + '/' + count + '</span>' +
          '</div>' + groupHtml + '</div>';
      }
      listEl.innerHTML = html;
      const rows = listEl.querySelectorAll('.drop-row');
      for (let i = 0; i < rows.length; i++) {
        rows[i].addEventListener('click', function () {
          const id = this.getAttribute('data-spawn-id');
          if (!id) return;
          const sp = RS.SpawnPoints ? RS.SpawnPoints.get(id) : null;
          if (sp && RS.SpawnPoints.isUnlocked && !RS.SpawnPoints.isUnlocked(sp)) {
            if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
            if (footEl) footEl.innerHTML = '<strong class="map-foot-sel">🔒 ' + escHtml(sp.name) + '</strong> — ' + escHtml(sp.unlockHint || 'Discover & extract at its gate to unlock');
            return;
          }
          mapSpawnId = id;
          if (mapOnPick) mapOnPick(id);
          refreshPanel();
          drawMap();
        });
      }
      return;
    }

    // Raid / camp atlas: discovered places and progress.
    const places = placesFor(world);
    if (titleEl) titleEl.textContent = 'WORLD MAP';
    if (kickerEl) kickerEl.textContent = 'ATLAS OF ' + regionName;

    let discovered = 0, xpTotal = 0;
    for (let i = 0; i < places.length; i++) {
      if (RS.Save.isDiscovered(places[i].key)) {
        discovered++;
        xpTotal += places[i].xp || 0;
      }
    }
    countEl.textContent = discovered + ' / ' + places.length;
    if (fillEl) fillEl.style.width = (places.length ? (discovered / places.length) * 100 : 0) + '%';
    if (xpEl) xpEl.textContent = '+' + xpTotal + ' XP';
    if (footEl) footEl.innerHTML = mapFootHtml();

    if (!listEl) return;
    let html = chartmakerPanelHtml(world) + activeEventStatusHtml(world) + cartographerBearingHtml(world) + routePassportHtml(world) +
      ((RS.SpawnUnlocks && RS.SpawnUnlocks.renderBiomeProgressHtml) ? RS.SpawnUnlocks.renderBiomeProgressHtml(world) : '');
    for (let c = 0; c < CAT_ORDER.length; c++) {
      const kind = CAT_ORDER[c];
      const cat = CATS[kind];
      const catPlaces = [];
      for (let i = 0; i < places.length; i++) {
        if (places[i].kind === kind && RS.Save.isDiscovered(places[i].key)) catPlaces.push(places[i]);
      }
      const totalOfKind = places.filter(function (p) { return p.kind === kind; }).length;
      if (!catPlaces.length) continue;
      catPlaces.sort(function (a, b) { return a.name.localeCompare(b.name); });
      html += '<div class="map-group">' +
        '<div class="map-group-head">' +
          '<span class="map-group-ico">' + (RS.Icons ? RS.Icons.svg(cat.icon) : '') + '</span>' +
          '<span class="map-group-name">' + escHtml(cat.label) + '</span>' +
          '<span class="map-group-count">' + catPlaces.length + ' / ' + totalOfKind + '</span>' +
        '</div>';
      for (let j = 0; j < catPlaces.length; j++) {
        const p = catPlaces[j];
        const sel = selectedKey === p.key ? ' selected' : '';
        html += '<button class="map-row' + sel + '" type="button" data-key="' + escHtml(p.key) + '">' +
          '<span class="map-row-ico" style="color:' + escHtml(p.color) + '">' + (RS.Icons ? RS.Icons.svg(p.icon) : '') + '</span>' +
          '<span class="map-row-name">' + escHtml(p.name) + '</span>' +
          '<span class="map-row-xp">+' + (p.xp || 0) + ' XP</span>' +
          '</button>';
      }
      html += '</div>';
    }
    if (!html) {
      html = '<div class="map-empty">No places discovered yet in this region.<br>Reach a landmark, village, biome, boss lair, cave entrance or extraction to mark it on the map.</div>';
    }
    listEl.innerHTML = html;
    const rows = listEl.querySelectorAll('.map-row');
    for (let i = 0; i < rows.length; i++) {
      rows[i].addEventListener('click', function () {
        const k = this.getAttribute('data-key');
        selectedKey = (selectedKey === k) ? null : k;
        refreshPanel();
        drawMap();
      });
    }
    const chartBtns = listEl.querySelectorAll('[data-chart-choice]');
    for (let i = 0; i < chartBtns.length; i++) {
      chartBtns[i].addEventListener('click', function () {
        const c = this.getAttribute('data-chart-choice');
        chartChoice = (c === 'off' || chartChoice === c) ? 'off' : c;
        if (chartChoice !== 'off' && !chartmakerRoute(currentWorld, chartChoice)) chartChoice = 'off';
        refreshPanel();
        drawMap();
      });
    }
  }

  // ------------------------------------------------------------- open/close
  function openMap(worldArg, playerArg, opts) {
    if (mapOpen) return true;
    const game = window.__game;
    const scr = game ? game.screen : null;
    const selectMode = !!(opts && opts.mode === 'select');
    if (selectMode) {
      if (scr !== 'select' && !worldArg) return false;
    } else if (!worldArg && scr !== 'raid' && scr !== 'base') {
      return false;
    }
    const world = worldArg || (game && game.world) || (game && game.titleWorld);
    const raidScreen = !selectMode && (worldArg || scr === 'raid');
    const player = playerArg || (raidScreen && game ? game.player : null);
    if (!world || world.isDungeon || !world.minimap) return false;
    if (RS.UI && RS.UI.isPortraitLocked && RS.UI.isPortraitLocked()) return false;
    if (RS.LootUI && RS.LootUI.isOpen && RS.LootUI.isOpen()) return false;
    if (RS.Pause && RS.Pause.isOpen && RS.Pause.isOpen()) return false;
    if (RS.Settings && RS.Settings.isOpen && RS.Settings.isOpen()) return false;
    if (!modal) return false;
    if (RS.UI && RS.UI.closeZones) RS.UI.closeZones();
    if (RS.UI && RS.UI.flushFog) RS.UI.flushFog();
    if (game && game.input && game.input.reset) game.input.reset();
    mapOpen = true;
    if (atlasViewport) atlasViewport.reset();
    atlasFillPending = true;
    currentWorld = world;
    currentPlayer = player || null;
    currentRaid = raidScreen && game ? game.raid : null;
    mapMode = selectMode ? 'select' : 'raid';
    mapSpawnId = selectMode ? ((opts && opts.spawnId) || (RS.SpawnPoints ? RS.SpawnPoints.defaultId : null)) : null;
    mapOnPick = selectMode && opts && opts.onPick ? opts.onPick : null;
    mapHitTargets = [];
    selectedKey = null;
    resetChartmaker(world);
    if (modal) modal.classList.toggle('map-select-mode', selectMode);
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    layoutMap();
    refreshPanel();
    drawMap();
    if (RS.Audio && RS.Audio.uiOpen) RS.Audio.uiOpen();
    return true;
  }

  function closeMap() {
    if (!mapOpen) return;
    RS.ContinentAtlas?.close?.('local-map');
    mapOpen = false;
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('map-select-mode');
      modal.setAttribute('aria-hidden', 'true');
    }
    currentWorld = null;
    currentPlayer = null;
    currentRaid = null;
    mapMode = 'raid';
    mapSpawnId = null;
    mapOnPick = null;
    mapHitTargets = [];
    selectedKey = null;
    resetChartmaker(null);
    if (RS.Audio && RS.Audio.uiClose) RS.Audio.uiClose();
    const game = window.__game;
    if (game && game.input && game.input.reset) game.input.reset();
  }

  function toggleMap() {
    if (mapOpen) { closeMap(); return false; }
    const game = window.__game;
    const scr = game ? game.screen : null;
    if (scr === 'select') {
      if (RS.Front && RS.Front.isConfirmOpen && RS.Front.isConfirmOpen()) return false;
      const st = RS.Front && RS.Front.state ? RS.Front.state : null;
      if(st && RS.ContinentRuntime?.getProfile(st.regionId))return RS.Front.toggleContinentAtlas();
      // Route through Front so the full map shows the selected region's own
      // world (isle title world or generated legacy preview), not always isle.
      if (RS.Front && RS.Front.openDropMap) {
        RS.Front.openDropMap();
        return mapOpen;
      }
      const w = (game && game.titleWorld) || null;
      return openMap(w, null, {
        mode: 'select',
        spawnId: st ? st.spawnId : null,
        onPick: function (id) { if (RS.Front && RS.Front.selectSpawn) RS.Front.selectSpawn(id); },
      });
    }
    if (scr && scr !== 'raid' && scr !== 'base') return false;
    return openMap();
  }

  function isMapOpen() { return mapOpen; }

  function init() {
    modal = document.getElementById('world-map-modal');
    stage = document.getElementById('map-stage');
    canvas = document.getElementById('world-map-canvas');
    closeBtn = document.getElementById('map-close');
    const continentBtn=document.getElementById('map-continent-atlas');
    continentBtn?.addEventListener('click',()=>{
      if(!mapOpen||!RS.ContinentAtlas)return;
      const localId=currentWorld?.region?.id||'isle';
      RS.ContinentAtlas.open({owner:'local-map',selectedId:localId==='isle'?'haven':localId,readOnly:true,
        canEnter:id=>RS.ContinentRuntime.gate(id)});
    });
    listEl = document.getElementById('map-list');
    countEl = document.getElementById('map-count');
    fillEl = document.getElementById('map-progress-fill');
    xpEl = document.getElementById('map-xp-val');
    titleEl = document.getElementById('map-title');
    kickerEl = document.getElementById('map-kicker');
    headIcoEl = document.getElementById('map-head-ico');
    legendEl = document.getElementById('map-legend');
    footEl = modal ? modal.querySelector('.map-foot') : null;
    if (headIcoEl && RS.Icons && !headIcoEl.firstChild) headIcoEl.innerHTML = RS.Icons.svg('disc_map');
    if (RS.Icons && modal) {
      const badges = modal.querySelectorAll('[data-lg-ico]');
      for (let i = 0; i < badges.length; i++) {
        const name = badges[i].getAttribute('data-lg-ico');
        if (name && !badges[i].firstChild) badges[i].innerHTML = RS.Icons.svg(name);
      }
    }
    if (closeBtn) closeBtn.addEventListener('click', function (e) { e.preventDefault(); closeMap(); });
    if (modal) modal.addEventListener('click', function (e) {
      if (e.target === modal) closeMap();
    });
    if (RS.MapCartography && RS.MapCartography.createAtlasViewport) {
      atlasViewport = RS.MapCartography.createAtlasViewport({ onChange: drawMap });
      atlasViewport.bind(canvas, stage, function () { return mapOpen; });
    }
    if (RS.MapCartography && RS.MapCartography.initToggleableLegend) {
      RS.MapCartography.initToggleableLegend(stage, legendEl, function () { if (mapOpen) drawMap(); });
    }
    if (canvas) canvas.addEventListener('click', function (e) {
      if (!mapOpen) return;
      if (atlasViewport && atlasViewport.wasDragged()) { atlasViewport.clearDragged(); return; }
      const cr = canvas.getBoundingClientRect();
      const x = e.clientX - cr.left;
      const y = e.clientY - cr.top;
      const lr = legendRectCss();
      if (lr && x >= lr.x && x <= lr.x + lr.w && y >= lr.y && y <= lr.y + lr.h) return;
      if (mapMode !== 'select') {
        if (RS.LootVis && RS.LootVis.onAtlasClick && RS.LootVis.onAtlasClick(x, y, false)) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const id = hitMapSpawn(x, y);
      if (!id) return;
      const sp = RS.SpawnPoints ? RS.SpawnPoints.get(id) : null;
      if (sp && RS.SpawnPoints.isUnlocked && !RS.SpawnPoints.isUnlocked(sp)) {
        if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
        if (footEl) footEl.innerHTML = '<strong class="map-foot-sel">🔒 ' + escHtml(sp.name) + '</strong> — ' + escHtml(sp.unlockHint || 'Discover & extract at its gate to unlock');
        return;
      }
      mapSpawnId = id;
      if (mapOnPick) mapOnPick(id);
      refreshPanel();
      drawMap();
    });
    if (canvas) canvas.addEventListener('contextmenu', function (e) {
      if (!mapOpen || mapMode === 'select') return;
      const cr = canvas.getBoundingClientRect();
      const x = e.clientX - cr.left;
      const y = e.clientY - cr.top;
      if (RS.LootVis && RS.LootVis.onAtlasClick && RS.LootVis.onAtlasClick(x, y, true)) {
        e.preventDefault();
        e.stopPropagation();
      }
    });

    // Underground the world atlas intentionally cannot open (openMap refuses
    // the interior world), so say so explicitly instead of silently no-op'ing.
    // Returns true when the tap/keypress was consumed with honest feedback.
    function dungeonMapUnavailable() {
      const game = window.__game;
      // Only a live active raid can actually be underground. After exiting,
      // the scene flags can stay stale while the screen has moved on to the
      // title/select flow, so never deny the map there on a prior dungeon.
      if (!game || game.screen !== 'raid') return false;
      const underground = !!(game.insideDungeon || (game.world && game.world.isDungeon === true));
      if (!underground) return false;
      if (RS.UI && RS.UI.showHint) {
        RS.UI.showHint('World map unavailable underground — the floor minimap still tracks you here. Follow the EXIT to return to the surface.', 6);
      }
      return true;
    }

    // Click / tap the minimap to open the atlas; 'M' toggles it, Esc closes.
    const mmWrap = document.getElementById('minimap-wrap');
    if (mmWrap) {
      mmWrap.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (dungeonMapUnavailable()) return;
        toggleMap();
      });
      // Global aim listens on window for mousemove/pointermove. Synthetic
      // mouse events from a tap on this HUD button must never reach them and
      // swing the camera toward the screen corner; keep those events local to
      // the control. The click itself is untouched, so real taps still work.
      ['mousemove', 'mouseover', 'mouseenter', 'pointermove', 'pointerover', 'pointerenter']
        .forEach(function (type) {
          mmWrap.addEventListener(type, function (e) { e.stopPropagation(); });
        });
    }
    const baseMapBtn = document.getElementById('base-map-btn');
    if (baseMapBtn) {
      baseMapBtn.addEventListener('click', function (e) {
        e.preventDefault();
        if (RS.Audio && RS.Audio.unlock) RS.Audio.unlock();
        openMap();
      });
    }

    window.addEventListener('keydown', function (e) {
      if (e.defaultPrevented) return;
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const isM = e.key === 'm' || e.key === 'M';
      const isEsc = e.key === 'Escape';
      if (mapOpen) {
        if (isEsc || isM) {
          e.preventDefault();
          e.stopPropagation();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          closeMap();
          return;
        }
        // Swallow gameplay keys while the atlas is up so the paused raid's
        // input bindings never queue moves, abilities or actions. Keep native
        // keyboard navigation for the discovered-place list (Tab / Enter /
        // Space / arrows / paging) working inside the modal.
        const key = e.key;
        const allowNative = key === 'Tab' || key === 'Enter' || key === ' ' ||
          key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight' ||
          key === 'Home' || key === 'End' || key === 'PageUp' || key === 'PageDown';
        if (!allowNative) e.preventDefault();
        e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        return;
      }
      if (isM) {
        const game = window.__game;
        const scr = game ? game.screen : null;
        if (scr === 'raid' || scr === 'base' || scr === 'select') {
          e.preventDefault();
          e.stopPropagation();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          if (dungeonMapUnavailable()) return;
          toggleMap();
        }
      }
    }, true);

    window.addEventListener('resize', function () {
      if (!mapOpen) return;
      layoutMap();
      drawMap();
    });
    if (typeof ResizeObserver === 'function' && stage) {
      try {
        const ro = new ResizeObserver(function () {
          if (!mapOpen) return;
          layoutMap();
          drawMap();
        });
        ro.observe(stage);
      } catch (err) { /* resize listener covers it */ }
    }
  }

  RS.Discovery = {
    CATS: CATS,
    CAT_ORDER: CAT_ORDER,
    init: init,
    placesFor: placesFor,
    routePassportStatus: routePassportStatus,
    chartmakerRoute: chartmakerRoute,
    update: update,
    discoverBiome: discoverBiome,
    discoverVillage: discoverVillage,
    discoverPass: discoverPass,
    markCave: markCave,
    onAward: null,
    announce: announce,
    isBiomeDiscovered: isBiomeDiscovered,
    isVillageDiscovered: isVillageDiscovered,
    drawMinimapMarkers: drawMinimapMarkers,
    redrawMap: drawMap,
    fogFor: fogSnapshot,
    openMap: openMap,
    closeMap: closeMap,
    toggleMap: toggleMap,
    isMapOpen: isMapOpen,
    drawMap: drawMap,
    drawDropMap: drawDropMap,
    hitDropMap: hitDropMap,
    getProgress: function (world) {
      const places = placesFor(world || currentWorld);
      let n = 0, total = 0, xp = 0;
      for (let i = 0; i < places.length; i++) {
        total++;
        if (RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered(places[i].key)) { n++; xp += places[i].xp || 0; }
      }
      return { discovered: n, total: total, xp: xp };
    },
    get lastError() { return lastError; },
  };
})();

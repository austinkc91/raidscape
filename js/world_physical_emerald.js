// Emerald Canopy — staged physical layout factory (opt-in, never activated).
// Pure authoring module. RS.PhysicalRegionLayouts.emerald() derives a detached
// linked {region, profile, gates, districts} candidate from the compiled
// native emerald profile at the supported 48000 x 32000 physical extent. Every
// native anchor doubles exactly; radii, rosters, danger tiers, loot, rewards,
// place ids, the three boundary identities (route-12 Verdant trunk /
// route-19 Sable trunk / route-20 Tide ferry) and the authored route-78..85
// circuit all stay untouched. Nothing live is registered or mutated: the
// shipped 24k atlas, profile cache, travel graph, saves and index wiring are
// never touched, and no global scaling is applied anywhere. Live gate
// creation/activation is a distinct later audited integration; this module
// only describes the staged candidate so it can be validated against real
// generated worlds.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const W = 48000, H = 32000;

  // Future physical boundary gate specs: the exact native travel identities
  // and opposite-side crossings, doubled onto the physical extent. Staged
  // descriptions only — they create no live travel links.
  const GATES = [
    { routeId: 'route-12', destination: 'verdant', kind: 'trunk', x: 31458, y: 400, name: 'Trail · Verdant Marches' },
    { routeId: 'route-19', destination: 'sable', kind: 'trunk', x: 47600, y: 22284, name: 'Trail · Sablefen Mire' },
    { routeId: 'route-20', destination: 'tide', kind: 'ferry', x: 27334, y: 31600, name: 'Ferry · Tidemarch Isles' }
  ];

  // Purposeful distinct woodland districts of the staged geography (anchors
  // only; no gameplay effect). Each sits at a doubled native anchor or on a
  // radial staged road, so every district reads as a place within the world.
  const DISTRICTS = [
    { id: 'emerald-district-mosscrown', name: 'Mosscrown Hollow', x: 8230, y: 15156 },
    { id: 'emerald-district-sunspear', name: 'Sunspire Clearing', x: 22600, y: 3600 },
    { id: 'emerald-district-ferngate', name: 'Ferngate Verge', x: 30200, y: 6600 },
    { id: 'emerald-district-briarwatch', name: 'Briarwatch East Ridge', x: 40400, y: 12600 },
    { id: 'emerald-district-hydrabloom', name: 'Hydrabloom Fen', x: 33272, y: 19120 },
    { id: 'emerald-district-mistmire', name: 'Mistmire Southeast', x: 35400, y: 25600 },
    { id: 'emerald-district-emberroot', name: 'Emberroot Landing', x: 27000, y: 27800 },
    { id: 'emerald-district-greenveil', name: 'Greenveil South Glade', x: 13800, y: 27600 }
  ];

  // Authored physical roads beyond the doubled native circuit: three boundary
  // gate approaches ending at the exact doubled travel anchors, plus five
  // woodland district runs and the Serpent Root cave approach. The gate and
  // district roads branch from native circuit vertices well clear of the
  // blocked temple/quarry/boss site caps; every anchor is a doubled native
  // place or an authored roadside point, all vertices stay inside the
  // 100..47900 / 100..31900 authored band, and gate endpoints are exact.
  // Authored route ids/count stay native, so the verge dressing recipe still
  // reads exactly the native eight routes.
  const DISTRICT_ROADS = [
    { id: 'emerald-road-verdant-gate', name: 'Verdant Gate Road', points: [[28906, 10104], [30200, 6600], [31458, 400]] },
    { id: 'emerald-road-sable-gate', name: 'Sable Gate Road', points: [[36706, 17302], [40400, 12600], [44800, 17400], [47600, 22284]] },
    { id: 'emerald-road-tide-ferry', name: 'Tidewatch Ferry Road', points: [[27828, 24218], [27000, 27800], [27334, 31600]] },
    { id: 'emerald-road-serpent-root', name: 'Serpent Root Approach', points: [[19854, 7736], [17200, 6800], [13418, 5798]] },
    { id: 'emerald-road-sunspear', name: 'Sunspire Ridge Road', points: [[19854, 7736], [22600, 3600]] },
    { id: 'emerald-road-briarwatch', name: 'Briarwatch Ridge Road', points: [[33804, 13016], [40400, 12600], [44800, 12900]] },
    { id: 'emerald-road-mistmire', name: 'Mistmire South Road', points: [[30980, 22404], [35400, 25600], [39000, 27800]] },
    { id: 'emerald-road-greenveil', name: 'Greenveil South Road', points: [[17180, 23976], [13800, 27600], [11200, 30200]] }
  ];

  // Meaningful expanded settlement composition using only existing prop
  // types: smithy, a second goods stall, fish stall and lamppost. Offsets keep
  // every addition clear of the native five and the radial roads leaving
  // Jadewood (native circuit heads west along route-84, route-85 spur heads
  // east to the Return Gate).
  const EXTRA_TOWN_PROPS = [
    { key: 'props/town-smithy', dx: -450, dy: 60, scale: 0.85, radius: 88 },
    { key: 'props/town-stall-goods', dx: 60, dy: -340, scale: 0.7, radius: 45 },
    { key: 'props/town-stall-fish', dx: 60, dy: 340, scale: 0.7, radius: 45 },
    { key: 'props/town-lamppost', dx: 340, dy: -60, scale: 0.9, radius: 24 }
  ];

  // Detached deep copy of every enumerable value. Non-enumerable metadata
  // links (native dangerZones.continentProfile / zone.continentZones, set by
  // the native runtime) are intentionally not copied; the staged build
  // re-links them to its own profile and zone list below. The explicit copy
  // also drops any lazy _gradientTier cache so staged tiers are recomputed
  // fresh from staged coordinates — never a copied stale cache.
  const detach = v => Array.isArray(v) ? v.map(detach)
    : (v && typeof v === 'object')
      ? Object.keys(v).reduce((o, k) => (o[k] = detach(v[k]), o), {})
      : v;

  const anchor2 = q => { const c = detach(q); c.x *= 2; c.y *= 2;
    if (c.localX !== undefined) { c.localX *= 2; c.localY *= 2; }
    return c; };
  const anchorXY = q => { const c = detach(q); c.x *= 2; c.y *= 2; return c; };
  const trail2 = t => (t || []).map(pt => [pt[0] * 2, pt[1] * 2]);

  function emerald() {
    const native = RS.ContinentRuntime && RS.ContinentRuntime.getProfile
      ? RS.ContinentRuntime.getProfile('emerald') : null;
    const nativeRegion = RS.Regions && RS.Regions.get ? RS.Regions.get('emerald') : null;
    if (!native || !nativeRegion) return null;

    const places = native.places.map(anchor2);
    const town = anchor2(native.town);
    const spawn = anchor2(native.spawn);
    const resource = anchor2(native.resource);
    // Extraction zones keep native ids and radii; only the anchors double.
    const zones = native.zones.map(anchorXY);
    const dungeons = native.dungeons.map(d => { const c = anchorXY(d); c.trail = trail2(d.trail); return c; });
    const bossLairs = native.bossLairs.map(anchorXY);
    const camps = native.camps.map(anchorXY);
    const dangerZones = native.dangerZones.map(q => {
      const c = anchorXY(q); delete c._gradientTier; return c;
    });
    const landmarks = native.landmarks.map(anchorXY);
    const paths = native.paths
      .map(road => road.map(pt => [pt[0] * 2, pt[1] * 2]))
      .concat(DISTRICT_ROADS.map(road => road.points.map(pt => [pt[0], pt[1]])));
    const visual = detach(native.visual);
    visual.townProps = (visual.townProps || []).concat(EXTRA_TOWN_PROPS.map(detach));

    const profile = {
      ...native,
      places, town, spawn, resource, zones, paths, camps, dangerZones, landmarks, dungeons, bossLairs,
      biome: detach(native.biome),
      localBounds: [W, H],
      authoredRouteIds: (native.authoredRouteIds || []).slice(),
      authoredRouteCount: native.authoredRouteCount,
      additionalSpurs: detach(native.additionalSpurs || []),
      terrain: detach(native.terrain),
      visual,
      objectives: detach(native.objectives),
      status: detach(native.status)
    };
    // Full physical rainforest extent and the town-anchored material label.
    profile.biome.poly = [[0, 0], [W, 0], [W, H], [0, H]];
    profile.biome.label = [profile.town.x, profile.town.y];

    // Mirror the native runtime danger metadata (world_continent_runtime.js):
    // non-enumerable links so tier resolution sees the staged profile and the
    // staged danger-zone list, without altering serialization.
    Object.defineProperty(profile.dangerZones, 'continentProfile', { value: profile });
    for (const z of profile.dangerZones) Object.defineProperty(z, 'continentZones', { value: profile.dangerZones });

    const region = detach(nativeRegion);
    region.continentProfile = profile;
    region.physicalBounds = { w: W, h: H };
    region.spawn = anchor2(nativeRegion.spawn || native.spawn);
    region.zones = zones;
    region.mobCamps = camps;
    region.bossLairs = bossLairs;
    region.paths = paths;

    return { region, profile, gates: GATES.map(g => ({ ...g })), districts: DISTRICTS.map(d => ({ ...d })) };
  }

  RS.PhysicalRegionLayouts = RS.PhysicalRegionLayouts || {};
  RS.PhysicalRegionLayouts.emerald = emerald;
})();
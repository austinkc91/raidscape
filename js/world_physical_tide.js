// Tidemarch Isles — staged physical layout factory (opt-in, never activated).
// Pure authoring module. RS.PhysicalRegionLayouts.tide() derives a detached
// linked {region, profile, gates, districts} candidate from the compiled
// native tide profile at the supported 48000 x 32000 physical extent. Every
// native anchor doubles exactly; radii, rosters, danger tiers, loot, rewards,
// place ids, the two ferry gate identities (route-20 Emerald / route-22
// Sable) and the authored route-110..117 circuit all stay untouched. Nothing
// live is registered or mutated: the shipped 24k atlas, profile cache,
// travel graph, saves and index wiring are never touched, and no global
// scaling is applied anywhere. Live gate creation/activation is a distinct
// later audited integration; this module only describes the staged candidate
// so it can be validated against real generated worlds.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const W = 48000, H = 32000;

  // Future physical boundary gate specs: the exact native ferry identities
  // and opposite-side crossings, doubled onto the physical extent. Staged
  // descriptions only — they create no live travel links.
  const GATES = [
    { routeId: 'route-20', destination: 'emerald', kind: 'ferry', x: 19518, y: 400, name: 'Ferry · Emerald Canopy' },
    { routeId: 'route-22', destination: 'sable', kind: 'ferry', x: 39332, y: 400, name: 'Ferry · Sablefen Mire' }
  ];

  // Purposeful distinct coastal districts of the staged geography (anchors
  // only; no gameplay effect). Each sits at a doubled native anchor or on a
  // radial staged road, so every district reads as a place within the world.
  const DISTRICTS = [
    { id: 'tide-district-pearlharbor', name: 'Pearlharbor Market Quarter', x: 24000, y: 16000 },
    { id: 'tide-district-saltglass', name: 'Saltglass Shore Approach', x: 15600, y: 2600 },
    { id: 'tide-district-sunkenfleet', name: 'Sunken Fleet Shoals', x: 31200, y: 6100 },
    { id: 'tide-district-lantern', name: 'Smuggler’s Lantern West', x: 4600, y: 14000 },
    { id: 'tide-district-gullhaven', name: 'Gullhaven South Fields', x: 11000, y: 20800 },
    { id: 'tide-district-wreckwatch', name: 'Wreckwatch South Bank', x: 18500, y: 27200 },
    { id: 'tide-district-pearlreef', name: 'Pearlreef Southeast Banks', x: 32000, y: 26400 },
    { id: 'tide-district-leviathan', name: 'Leviathan East Ridge', x: 41000, y: 16100 }
  ];

  // Authored physical roads beyond the doubled native circuit: two ferry
  // approaches to the north gates, four coastal district runs, one Leviathan
  // east run and the Pearlharbor → Wreckwatch town link. The ferry roads
  // branch from verified open native circuit vertices (the exact cave and
  // dungeon anchor cells sit inside blocked site caps, so branching there
  // would strand the corridors); every anchor is a doubled native place or
  // an authored roadside point, all vertices stay inside the
  // 100..47900 / 100..31900 authored band, and gate endpoints are exact.
  // Authored route ids/count stay native, so the verge dressing recipe still
  // reads exactly the native eight routes.
  const DISTRICT_ROADS = [
    { id: 'tide-road-saltglass-ferry', name: 'Saltglass Ferry Road', points: [[11386, 7556], [15600, 2600], [19518, 400]] },
    { id: 'tide-road-fleet-ferry', name: 'Sunken Fleet Ferry Road', points: [[20050, 10398], [31200, 6100], [35400, 3200], [39332, 400]] },
    { id: 'tide-road-lantern-west', name: 'Lantern West Headland Walk', points: [[8230, 15156], [4600, 14000], [2800, 11700]] },
    { id: 'tide-road-gullhaven-south', name: 'Gullhaven South Road', points: [[15314, 18102], [11000, 20800], [6200, 24000]] },
    { id: 'tide-road-wreckwatch-south', name: 'Wreckwatch South Road', points: [[19262, 23890], [18500, 27200], [15500, 29200]] },
    { id: 'tide-road-pearlreef-south', name: 'Pearlreef South Haulage', points: [[27828, 24218], [32000, 26400], [38000, 28100]] },
    { id: 'tide-road-leviathan-east', name: 'Leviathan East Ridge Road', points: [[36706, 17302], [41000, 16100], [44900, 14500]] },
    { id: 'tide-road-town-wreckwatch', name: 'Pearlharbor–Wreckwatch Road', points: [[24000, 16000], [21000, 18100], [19200, 21300], [19262, 23890]] }
  ];

  // Meaningful expanded settlement composition using only existing prop
  // types: dock, smithy, goods stall, a second fish stall and a lamppost.
  // Offsets keep every addition clear of the native five and the radial
  // roads leaving Pearlharbor (native circuit heads east/north; the new
  // town road heads south-west).
  const EXTRA_TOWN_PROPS = [
    { key: 'props/docked-boat', dx: 430, dy: 150, scale: 0.9, radius: 80 },
    { key: 'props/town-smithy', dx: -430, dy: 40, scale: 0.85, radius: 88 },
    { key: 'props/town-stall-goods', dx: 60, dy: -330, scale: 0.7, radius: 46 },
    { key: 'props/town-stall-fish', dx: -60, dy: 330, scale: 0.7, radius: 45 },
    { key: 'props/town-lamppost', dx: 330, dy: -40, scale: 0.9, radius: 24 }
  ];

  // Detached deep copy of every enumerable value. Non-enumerable metadata
  // links (native dangerZones.continentProfile / zone.continentZones, set by
  // the native runtime) are intentionally not copied; the staged build
  // re-links them to its own profile and zone list below. The JSON round
  // trip also drops any lazy _gradientTier cache so staged tiers are
  // recomputed fresh from staged coordinates — never a copied stale cache.
  const detach = v => Array.isArray(v) ? v.map(detach)
    : (v && typeof v === 'object')
      ? Object.keys(v).reduce((o, k) => (o[k] = detach(v[k]), o), {})
      : v;

  const anchor2 = q => { const c = detach(q); c.x *= 2; c.y *= 2;
    if (c.localX !== undefined) { c.localX *= 2; c.localY *= 2; }
    return c; };
  const anchorXY = q => { const c = detach(q); c.x *= 2; c.y *= 2; return c; };
  const trail2 = t => (t || []).map(pt => [pt[0] * 2, pt[1] * 2]);

  function tide() {
    const native = RS.ContinentRuntime && RS.ContinentRuntime.getProfile
      ? RS.ContinentRuntime.getProfile('tide') : null;
    const nativeRegion = RS.Regions && RS.Regions.get ? RS.Regions.get('tide') : null;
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
    // Full physical shore extent and the town-anchored material label.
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
  RS.PhysicalRegionLayouts.tide = tide;
})();
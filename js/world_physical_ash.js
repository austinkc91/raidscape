// Ashfall Dominion — staged physical layout factory (opt-in, never activated).
// Pure clone of the native compiled ash region/profile at the supported
// 48000x32000 physical extent. Every native anchor doubles; radii, rosters,
// loot, rewards, IDs and authored route IDs 69-77 are preserved exactly. The
// native 24k atlas, profile cache, registry and saves are never touched, and
// no global scaling is applied anywhere. Activation (registry/SW/graph wiring)
// is a distinct later audited integration; this module only describes the
// staged candidate so it can be validated against real generated worlds.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const W = 48000, H = 32000;

  // Boundary gate specs for the physical extent. IDs, destinations and the
  // opposite-side crossings mirror the authored native trunk-route links at
  // twice their native atlas positions; kind/name mirror the live travel
  // graph descriptors for those stable route IDs exactly. Staged descriptions
  // only, they create no live travel links.
  const GATES = [
    { routeId: 'route-8', destination: 'aurora', x: 14184, y: 400, kind: 'trunk', name: 'Trail · Aurora Wilds' },
    { routeId: 'route-9', destination: 'star', x: 33512, y: 400, kind: 'trunk', name: 'Trail · Starfall Expanse' },
    { routeId: 'route-14', destination: 'isle', x: 400, y: 18656, kind: 'trunk', name: 'Trail · Haven Kingdom' },
    { routeId: 'route-17', destination: 'sun', x: 12358, y: 31600, kind: 'trunk', name: 'Trail · Sunscar Barrens' },
    { routeId: 'route-18', destination: 'dread', x: 34394, y: 31600, kind: 'trunk', name: 'Trail · Dreadmoor Reach' }
  ];

  // Coherent named districts of the staged geography (anchors only; no
  // gameplay effect). Each sits at a real doubled native anchor or on a
  // radial road, so every district reads as a place within the physical world.
  const DISTRICTS = [
    { id: 'ash-district-emberhold', name: 'Emberhold Central', x: 24000, y: 16000 },
    { id: 'ash-district-cindergate', name: 'Cindergate Approach', x: 15440, y: 18362 },
    { id: 'ash-district-monolith', name: 'Black Sun Monolith West', x: 8230, y: 15156 },
    { id: 'ash-district-cindervein', name: 'Cinder Vein Hollow North', x: 13418, y: 5798 },
    { id: 'ash-district-furnace', name: 'Fallen Furnace Rise', x: 25970, y: 5420 },
    { id: 'ash-district-titan', name: 'Ash Titan Basin East', x: 36706, y: 17302 },
    { id: 'ash-district-emberstone', name: 'Emberstone Quarry South', x: 27828, y: 24218 },
    { id: 'ash-district-ashwatch', name: 'Ashwatch Signal South', x: 17180, y: 23976 },
    { id: 'ash-district-citadel', name: 'Citadel Approach', x: 27998, y: 16370 }
  ];

  // Additional authored physical roads beyond the doubled native circuit:
  // five boundary approach roads (one per stable trunk gate) plus five radial
  // link roads through the interior, connecting every district and entrance.
  // All vertices stay inside the 100..47900 / 100..31900 authored band.
  const EXTRA_ROADS = [
    { id: 'route-81', name: 'Cinder Vein — Northlight Gate Road', points: [[13418, 5798], [13900, 3200], [14184, 400]] },
    { id: 'route-82', name: 'Furnace — Starfall Gate Road', points: [[25970, 5420], [29100, 4200], [32100, 1600], [33512, 400]] },
    { id: 'route-83', name: 'Monolith — Haven Gate Road', points: [[8230, 15156], [5150, 16600], [2100, 18100], [400, 18656]] },
    { id: 'route-84', name: 'Ashwatch — Sun Gate Road', points: [[17180, 23976], [14500, 27300], [12358, 31600]] },
    { id: 'route-85', name: 'Emberstone — Dread Gate Road', points: [[27828, 24218], [31200, 28000], [34394, 31600]] },
    { id: 'route-86', name: 'Emberhold — Citadel — Titan Road', points: [[24000, 16000], [27998, 16370], [36706, 17302]] },
    { id: 'route-87', name: 'Cindergate — Cinder Vein Road', points: [[24000, 16000], [20700, 12000], [16600, 9000], [13418, 5798]] },
    { id: 'route-88', name: 'Emberhold — Emberstone Switchback', points: [[24000, 16000], [25500, 20000], [27828, 24218]] },
    { id: 'route-89', name: 'Monolith — Emberhold Pilgrim Road', points: [[8230, 15156], [15000, 14950], [24000, 16000]] },
    { id: 'route-90', name: 'Cinder Vein — Furnace Link', points: [[13418, 5798], [19000, 5200], [25970, 5420]] }
  ];

  // Meaningful expanded settlement composition using only existing props:
  // a brazier, a lookout ruin, a short ruin pillar and an extra slate hut.
  // Offsets keep every addition clear of the radial roads through Emberhold.
  const EXTRA_TOWN_PROPS = [
    { key: 'props/brazier', dx: 0, dy: 340, scale: .55, radius: 18 },
    { key: 'props/lookout-ruin', dx: -360, dy: 260, scale: .6, radius: 40 },
    { key: 'props/ruin-pillar-short', dx: 340, dy: -300, scale: .7, radius: 35 },
    { key: 'props/village-hut-slate', dx: 430, dy: 300, scale: .8, radius: 85 }
  ];

  function ash() {
    const nativeProfile = RS.ContinentRuntime && RS.ContinentRuntime.getProfile
      ? RS.ContinentRuntime.getProfile('ash') : null;
    const nativeRegion = RS.Regions && RS.Regions.get ? RS.Regions.get('ash') : null;
    if (!nativeProfile || !nativeRegion) return null;

    // Deep-copy the whole compiled profile first (JSON round trip severs every
    // nested reference), then double anchors IN PLACE on the copy. No shallow
    // Object.assign from native entries: nested roster/loot/encounter arrays
    // and their entries stay exclusive to this clone, so mutating a clone can
    // never reach the registered native profile or another clone.
    const copy = o => JSON.parse(JSON.stringify(o));
    const profile = copy(nativeProfile);
    profile.localBounds = [W, H];
    const doubleAnchored = list => (list || []).forEach(q => {
      q.x *= 2; q.y *= 2;
      // Native atlas marker projection reads localX/localY first, so the
      // staged physical coordinate aliases must double with the anchors
      // (native entries always carry localX === x). Only places carry these;
      // the guard keeps zones/camps/landmarks/danger zones untouched.
      if (q.localX !== undefined) { q.localX *= 2; q.localY *= 2; }
    });
    doubleAnchored(profile.places);
    const role = r => profile.places.find(p => p.role === r);
    profile.town = role('town');
    profile.spawn = role('spawn');
    profile.resource = role('resource');
    // Extraction zones keep native ids and radii; only the anchors double.
    doubleAnchored(profile.zones);
    doubleAnchored(profile.camps);
    (profile.dungeons || []).forEach(d => {
      d.x *= 2; d.y *= 2;
      (d.trail || []).forEach(t => { t[0] *= 2; t[1] *= 2; });
    });
    doubleAnchored(profile.bossLairs);
    doubleAnchored(profile.landmarks);
    doubleAnchored(profile.dangerZones);
    // Danger zones carry the same non-enumerable back-references as compiled
    // profiles: continentProfile on the array and continentZones on each
    // zone, so native tier resolution keeps working on the clone's own zones.
    // The JSON round trip drops these (non-enumerable on native) and would
    // otherwise inherit any stale lazy _gradientTier cache value, so it is
    // cleared per zone and the physical tier is recalculated fresh.
    Object.defineProperty(profile.dangerZones, 'continentProfile', { value: profile });
    for (const z of profile.dangerZones) {
      Object.defineProperty(z, 'continentZones', { value: profile.dangerZones });
      delete z._gradientTier;
    }
    if (profile.biome) {
      profile.biome.label = [profile.town.x, profile.town.y];
      profile.biome.poly = [[0, 0], [W, 0], [W, H], [0, H]];
    }
    // Doubled native circuit plus the native town-exit spur, then the new
    // authored physical roads. Authored route IDs/count stay untouched so the
    // verge dressing recipe still reads exactly the native routes 69-77.
    (profile.paths || []).forEach(line => line.forEach(pt => { pt[0] *= 2; pt[1] *= 2; }));
    for (const road of EXTRA_ROADS) profile.paths.push(road.points.map(pt => pt.slice()));
    profile.visual = Object.assign({}, profile.visual, {
      townProps: (profile.visual && profile.visual.townProps || []).concat(copy(EXTRA_TOWN_PROPS))
    });

    const region = copy(nativeRegion);
    region.physicalBounds = { w: W, h: H };
    region.continentProfile = profile;
    region.zones = profile.zones;
    region.mobCamps = profile.camps;
    region.bossLairs = profile.bossLairs;
    region.paths = profile.paths;
    region.spawn = Object.assign({}, region.spawn, {
      x: profile.spawn.x, y: profile.spawn.y,
      localX: profile.spawn.x, localY: profile.spawn.y
    });

    return { region, profile, gates: copy(GATES), districts: copy(DISTRICTS) };
  }

  RS.PhysicalRegionLayouts = RS.PhysicalRegionLayouts || {};
  RS.PhysicalRegionLayouts.ash = ash;
})();
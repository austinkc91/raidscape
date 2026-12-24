// Abyssal Throne — staged physical layout factory (opt-in, never activated).
// Pure clone of the native compiled abyss region/profile at the supported
// 48000x32000 physical extent. Every native anchor doubles; radii, rosters,
// loot, rewards, IDs and authored route IDs 127-135 are preserved exactly. The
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
  function gateSpecs() {
    const links = (RS.ContinentTravelGraph && RS.ContinentTravelGraph.travelLinks)
      ? RS.ContinentTravelGraph.travelLinks('abyss') : [];
    return links.map(l => ({
      routeId: l.routeId, destination: l.destination,
      x: l.x * 2, y: l.y * 2, kind: l.kind, name: l.name
    }));
  }

  // Coherent named districts of the staged geography (anchors only; no
  // gameplay effect). Each sits at a real doubled native anchor, so every
  // district reads as a place within the physical world.
  const DISTRICTS = [
    { id: 'abyss-district-nightsend', name: 'Night’s Edge Central', x: 24000, y: 16000 },
    { id: 'abyss-district-finalwatch', name: 'Final Watch Approach', x: 15440, y: 18362 },
    { id: 'abyss-district-rupturedmoon', name: 'Ruptured Moon West', x: 8230, y: 15156 },
    { id: 'abyss-district-palace', name: 'Palace of the Rift North', x: 25970, y: 5420 },
    { id: 'abyss-district-voidglass', name: 'Voidglass Hollow', x: 27828, y: 24218 },
    { id: 'abyss-district-emperor', name: 'Emperor’s Terrace East', x: 36706, y: 17302 },
    { id: 'abyss-district-whispers', name: 'Whispering Cave Reach', x: 13418, y: 5798 },
    { id: 'abyss-district-sanctum', name: 'Last Sanctum South', x: 17180, y: 23976 }
  ];

  // Additional authored physical roads beyond the doubled native circuit
  // (nine authored routes 127-135 plus the native town-exit spur): two
  // boundary approach roads landing exactly on the future physical trunk
  // gates (the northern one joining the doubled circuit at its Palace→
  // Emperor vertex, clear of the entrance facade) and three interior radial
  // links joining the town and spawn to the east, south and cave anchors. All vertices stay inside the 100..47900 /
  // 100..31900 authored band.
  const EXTRA_ROADS = [
    { id: 'route-136', name: 'Ruptured Moon — Obsidian Gate Road', points: [[8230, 15156], [5600, 14200], [2600, 13000], [400, 11738]] },
    { id: 'route-137', name: 'Palace — Dreadmoor Gate Road', points: [[28906, 10104], [29900, 6800], [30400, 3200], [30462, 400]] },
    { id: 'route-138', name: 'Night’s Edge — Voidglass Road', points: [[24000, 16000], [26800, 18800], [27828, 24218]] },
    { id: 'route-139', name: 'Night’s Edge — Emperor’s Terrace Road', points: [[24000, 16000], [27796, 14662]] },
    { id: 'route-140', name: 'Final Watch — Whispering Cave Road', points: [[15440, 18362], [14600, 12000], [13418, 5798]] }
  ];

  // Meaningful expanded settlement composition using only existing props:
  // a brazier, a lookout ruin, a short ruin pillar and an extra slate hut.
  // Offsets keep every addition clear of the doubled native circuit and the
  // staged radial roads through Night’s Edge.
  const EXTRA_TOWN_PROPS = [
    { key: 'props/brazier', dx: 0, dy: -360, scale: .55, radius: 18 },
    { key: 'props/lookout-ruin', dx: -360, dy: -280, scale: .6, radius: 40 },
    { key: 'props/ruin-pillar-short', dx: 520, dy: 180, scale: .7, radius: 35 },
    { key: 'props/village-hut-slate', dx: -420, dy: 340, scale: .8, radius: 85 }
  ];

  function abyss() {
    const nativeProfile = RS.ContinentRuntime && RS.ContinentRuntime.getProfile
      ? RS.ContinentRuntime.getProfile('abyss') : null;
    const nativeRegion = RS.Regions && RS.Regions.get ? RS.Regions.get('abyss') : null;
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
    // verge dressing recipe still reads exactly the native routes 127-135.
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

    return { region, profile, gates: copy(gateSpecs()), districts: copy(DISTRICTS) };
  }

  RS.PhysicalRegionLayouts = RS.PhysicalRegionLayouts || {};
  RS.PhysicalRegionLayouts.abyss = abyss;
})();
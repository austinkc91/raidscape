// Staged physical layout authoring: Sablefen Mire linked clone (48,000 x 32,000).
// Pure authoring module. It derives the physical layout from the compiled
// native sable profile with exact doubled local anchors and never registers,
// unlocks or mutates anything live: the shipped 24,000 x 16,000 world, place
// ids, zone radii, dungeon floors, boss identity, camp rosters, loot tables,
// region multipliers and the 600s raid timer all stay untouched. Live gate
// creation and graph activation are a separate audited integration step.
(function(){
  'use strict';
  const RS = window.RS = window.RS || {};
  const W = 48000, H = 32000;

  // Future physical boundary approaches, same route ids, names and sides as
  // the native 24k atlas links (exactly doubled): north to the Verdant
  // Marches and the Haven Kingdom, west to the Emerald Canopy, east to the
  // Sunscar Barrens and the Obsidian Crucible, south by ferry to the
  // Tidemarch Isles.
  const gates = [
    { routeId: 'route-13', destination: 'verdant', x: 16202, y: 400,   name: 'Trail · Verdant Marches' },
    { routeId: 'route-15', destination: 'isle',    x: 45196, y: 400,   name: 'Trail · Haven Kingdom' },
    { routeId: 'route-19', destination: 'emerald', x: 400,   y: 10696, name: 'Trail · Emerald Canopy' },
    { routeId: 'route-21', destination: 'sun',     x: 47600, y: 19236, name: 'Trail · Sunscar Barrens' },
    { routeId: 'route-22', destination: 'tide',    x: 7672,  y: 31600, name: 'Ferry · Tidemarch Isles', kind: 'ferry' },
    { routeId: 'route-23', destination: 'obs',     x: 47600, y: 31298, name: 'Trail · Obsidian Crucible' }
  ];

  // Authored district roads for the staged physical geography. Every anchor
  // is either a doubled native place or a point lying exactly on a doubled
  // native route, so each new road meets the native circuit and reaches its
  // future gate approach. Cistern terraces -> north causeway -> Reedhaven
  // market axis -> spawn causeway -> venomreed bench -> Obsidian Gate mire.
  const districtRoads = [
    // Branch off the Cistern trail before the solid cave entrance and pass through Verdant Gate Approach.
    [[11336,8558],[14600,3200],[15000,1800],[16202,400]],
    [[33804,13016],[39600,8200],[45196,400]],                // Cathedral causeway -> Haven Strand crossing
    [[8230,15156],[4400,12800],[400,10696]],                 // Titan's Marsh Tomb -> Emerald Reach trailhead
    [[36706,17302],[42000,18200],[47600,19236]],             // Crooked Mire King's lair -> Sunscar Ridge approach
    [[10392,16506],[9200,24000],[7672,31600]],               // west mire lane -> Tidemarch Ferry landing
    [[27828,24218],[38000,28000],[47600,31298]],             // Venomreed Beds -> Obsidian Gate mire
    [[25300,16000],[30000,16000]],                           // Reedhaven Return Gate market east-west axis
    [[24000,16000],[26800,13200],[28906,10104]],             // Reedhaven -> drowned cathedral causeway
    [[15440,18362],[19800,21400],[24222,23496]],             // Mireward Camp -> Venomreed Beds causeway
    [[8230,15156],[5400,14200],[2800,12600]],                // Titan's Marsh Tomb west shelf
    [[25970,5420],[27400,2600],[29800,1200]],                // Cathedral north terrace shelf
    [[13418,5798],[10800,4200],[8200,3000]],                 // Cistern terrace shelf
    [[27828,24218],[31000,26400],[34200,27600]],             // Venomreed herb bench spur
    [[36706,17302],[40200,16600],[43600,15900]],             // lair -> east mire watch ridge
    [[15440,18362],[18200,19800],[20946,16288]],             // Mireward Camp -> town road junction
    [[24000,16000],[22000,12000],[19854,7736]]               // Reedhaven -> north fen landmark road
  ];

  // Staged geography only: named districts inside the physical extent.
  const districts = [
    { name: 'Reedhaven Market Cross',      x: 24000, y: 16000 },
    { name: 'Verdant Gate Approach',       x: 15000, y: 1800  },
    { name: 'Haven Strand Crossing',       x: 42000, y: 2600  },
    { name: 'Emerald Reach Trailhead',     x: 2600,  y: 11400 },
    { name: 'Sunscar Ridge Approach',      x: 44000, y: 19200 },
    { name: 'Tidemarch Ferry Landing',     x: 7672,  y: 30600 },
    { name: 'Obsidian Gate Mire',          x: 45200, y: 30200 },
    { name: "Crooked Mire King's Lair",    x: 36706, y: 17302 },
    { name: 'Venomreed Herb Bench',        x: 27828, y: 24218 },
    { name: "Titan's Marsh Tomb Shelf",    x: 5400,  y: 14200 }
  ];

  // Meaningful expanded settlement composition; native five kept verbatim.
  const extraTownProps = [
    { key: 'props/town-smithy',        dx: 430,  dy: 30,  scale: 0.85, radius: 88 },
    { key: 'props/town-stall-produce', dx: -430, dy: 40,  scale: 0.7,  radius: 46 },
    { key: 'props/town-stall-goods',   dx: 60,   dy: -330, scale: 0.7, radius: 46 },
    { key: 'props/town-lamppost',      dx: -60,  dy: 330, scale: 0.9,  radius: 24 }
  ];

  // Detached deep copy of every enumerable value. Non-enumerable metadata
  // links (native dangerZones.continentProfile / zone.continentZones, set by
  // the native runtime) are intentionally not copied; the staged build
  // re-links them to its own profile and zone list below.
  const detach = v => Array.isArray(v) ? v.map(detach)
    : (v && typeof v === 'object')
      ? Object.keys(v).reduce((o, k) => (o[k] = detach(v[k]), o), {})
      : v;

  const anchor2 = q => { const c = detach(q); c.x *= 2; c.y *= 2;
    if (c.localX !== undefined) { c.localX *= 2; c.localY *= 2; }
    return c; };
  const anchorXY = q => { const c = detach(q); c.x *= 2; c.y *= 2; return c; };
  const trail2 = t => (t || []).map(pt => [pt[0] * 2, pt[1] * 2]);

  function buildSable() {
    const native = RS.ContinentRuntime && RS.ContinentRuntime.getProfile('sable');
    const nativeRegion = RS.Regions.get('sable');
    if (!native || !nativeRegion) throw new Error('Physical sable layout needs the compiled native sable profile.');

    const places = native.places.map(anchor2);
    const town = anchor2(native.town);
    const spawn = anchor2(native.spawn);
    const resource = anchor2(native.resource);
    const zones = native.zones.map(anchorXY);
    const dungeons = native.dungeons.map(d => { const c = anchorXY(d); c.trail = trail2(d.trail); return c; });
    const bossLairs = native.bossLairs.map(anchorXY);
    const camps = native.camps.map(anchorXY);
    // _gradientTier is a derived cache native tierOf() lazily writes onto raw
    // zones; drop it on staged clones so tierOf recomputes from staged coords.
    const dangerZones = native.dangerZones.map(q => {
      const c = anchorXY(q); delete c._gradientTier; return c;
    });
    const landmarks = native.landmarks.map(anchorXY);
    const paths = native.paths
      .map(road => road.map(pt => [pt[0] * 2, pt[1] * 2]))
      .concat(districtRoads.map(road => road.map(pt => [pt[0], pt[1]])));
    const visual = detach(native.visual);
    visual.townProps = (visual.townProps || []).concat(extraTownProps.map(detach));
    const biome = detach(native.biome);
    biome.poly = [[0, 0], [W, 0], [W, H], [0, H]];
    biome.label = [town.x, town.y];

    const profile = {
      ...native,
      places, town, spawn, resource, zones, paths, camps, dangerZones, landmarks, dungeons, bossLairs,
      biome,
      localBounds: [W, H],
      authoredRouteIds: (native.authoredRouteIds || []).slice(),
      authoredRouteCount: native.authoredRouteCount,
      additionalSpurs: detach(native.additionalSpurs || []),
      terrain: detach(native.terrain),
      visual,
      objectives: detach(native.objectives),
      status: detach(native.status)
    };

    // Mirror the native runtime danger metadata (world_continent_runtime.js):
    // non-enumerable links so resolveDanger/_gradientTier see the staged
    // profile and the staged danger-zone list, without altering serialization.
    Object.defineProperty(dangerZones, 'continentProfile', { value: profile });
    for (const z of dangerZones) Object.defineProperty(z, 'continentZones', { value: dangerZones });

    const region = detach(nativeRegion);
    region.continentProfile = profile;
    region.physicalBounds = { w: W, h: H };
    region.spawn = anchor2(nativeRegion.spawn || native.spawn);
    region.zones = zones;
    region.mobCamps = camps;
    region.bossLairs = bossLairs;
    region.paths = paths;

    return { region, profile, gates: gates.map(g => ({ ...g, kind: g.kind || 'trunk' })),
      districts: districts.map(d => ({ ...d })) };
  }

  RS.PhysicalRegionLayouts = RS.PhysicalRegionLayouts || {};
  RS.PhysicalRegionLayouts.sable = buildSable;
})();
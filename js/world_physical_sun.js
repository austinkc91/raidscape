// Staged physical layout authoring: Sunscar Barrens linked clone (48,000 x 32,000).
// Pure authoring module. It derives the physical layout from the compiled
// native sun profile with exact doubled local anchors and never registers,
// unlocks or mutates anything live: the shipped 24,000 x 16,000 world, place
// ids, zone radii, dungeon floors, boss identity, camp rosters, loot tables,
// region multipliers and the 600s raid timer all stay untouched. Live gate
// creation and graph activation are a separate audited integration step.
(function(){
  'use strict';
  const RS = window.RS = window.RS || {};
  const W = 48000, H = 32000;

  // Future physical boundary approaches: same route ids, same trunk names and
  // same opposite sides as the native 24k atlas links (exactly doubled).
  // North-west to the Haven Kingdom, north to Ashfall Dominion, west ferry to
  // Sablefen Mire, east to Dreadmoor Reach and south to the Obsidian Crucible.
  const gates = [
    { routeId: 'route-16', destination: 'isle',  x: 400,   y: 756,   kind: 'trunk', name: 'Trail · Haven Kingdom' },
    { routeId: 'route-17', destination: 'ash',   x: 34714, y: 400,   kind: 'trunk', name: 'Trail · Ashfall Dominion' },
    { routeId: 'route-21', destination: 'sable', x: 400,   y: 13602, kind: 'trunk', name: 'Trail · Sablefen Mire' },
    { routeId: 'route-24', destination: 'dread', x: 47600, y: 16402, kind: 'trunk', name: 'Trail · Dreadmoor Reach' },
    { routeId: 'route-25', destination: 'obs',   x: 3466,  y: 31600, kind: 'trunk', name: 'Trail · Obsidian Crucible' }
  ];

  // Authored district roads for the staged physical geography. Every anchor is
  // a doubled native place, so each new road meets the native circuit exactly.
  // Crown processional to the Haven road, Buried Kingdom terrace to Ashfall,
  // the Sablefen ferry landing, the Scarab ridge road to Dreadmoor, the Duskward
  // caravan track to the Obsidian approach, plus the Goldglass mesa benches,
  // the Sandmouth shelf climb and the long southern sand caravan road.
  const districtRoads = [
    [[8230,15156],[4600,8800],[400,756]],                   // Crown of the Sun -> Haven approach
    [[27200,6600],[30200,2400],[34714,400]],                 // Buried Kingdom terrace -> Ashfall approach
    [[13418,5798],[17600,1700],[22800,4300],[27200,6600]],    // Sandmouth shelf -> Buried Kingdom terrace
    [[8230,15156],[4200,14400],[400,13602]],                // Crown -> Sablefen ferry landing
    [[36706,17302],[42200,16900],[47600,16402]],            // Scarab Sovereign ridge -> Dreadmoor approach
    [[17180,23976],[9800,28400],[3466,31600]],              // Duskward Well -> Obsidian approach
    [[27828,24218],[25800,20200],[24000,16000]],            // Goldglass Mesa -> Sunspire market road
    [[36706,17302],[32400,20800],[27828,24218]],            // Scarab ridge -> Goldglass benches
    [[13418,5798],[18600,10800],[24000,16000]],             // Sandmouth shelf -> Sunspire Oasis
    [[27828,24218],[33000,28000],[39000,30600]],            // Southern sand caravan track
    [[36706,17302],[33000,12000],[28600,7900]]              // Eastern ridge road
  ];

  // Staged geography only: named districts inside the physical extent.
  const districts = [
    { name: 'Sunspire Oasis Market',        x: 24000, y: 16000 },
    { name: 'Dune Gate Approach',           x: 15440, y: 18362 },
    { name: 'Crown Processional',           x: 8230,  y: 15156 },
    { name: 'Goldglass Mesa Bench',         x: 27828, y: 24218 },
    { name: 'Scarab Ridge Watch',           x: 36706, y: 17302 },
    { name: 'Buried Kingdom Terrace',       x: 25970, y: 5420  },
    { name: 'Sandmouth Shelf',              x: 13418, y: 5798  },
    { name: 'Duskward Well Caravan',        x: 17180, y: 23976 }
  ];

  // Meaningful expanded settlement composition; native five kept verbatim.
  const extraTownProps = [
    { key: 'props/town-smithy',        dx: 430,  dy: 30,  scale: 0.85, radius: 88 },
    { key: 'props/town-stall-produce', dx: -430, dy: 40,  scale: 0.7,  radius: 46 },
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

  function buildSun() {
    const native = RS.ContinentRuntime && RS.ContinentRuntime.getProfile('sun');
    const nativeRegion = RS.Regions.get('sun');
    if (!native || !nativeRegion) throw new Error('Physical sun layout needs the compiled native sun profile.');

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
    // Doubled native circuit (authored route-94..101 plus any compiled spur)
    // plus the five boundary approaches and district roads.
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

    return { region, profile, gates: gates.map(g => ({ ...g })), districts: districts.map(d => ({ ...d })) };
  }

  RS.PhysicalRegionLayouts = RS.PhysicalRegionLayouts || {};
  RS.PhysicalRegionLayouts.sun = buildSun;
})();
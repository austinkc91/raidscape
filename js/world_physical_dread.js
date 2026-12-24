// Staged physical layout authoring: Dreadmoor Reach linked clone (48,000 x 32,000).
// Pure authoring module. It derives the physical layout from the compiled
// native dread profile with exact doubled local anchors and never registers,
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
  // North to Starfall Expanse and Ashfall Dominion, west to Sunscar Barrens,
  // south to the Abyssal Throne.
  const gates = [
    { routeId: 'route-10', destination: 'star',  x: 24966, y: 400,   kind: 'trunk', name: 'Trail · Starfall Expanse' },
    { routeId: 'route-18', destination: 'ash',   x: 11990, y: 400,   kind: 'trunk', name: 'Trail · Ashfall Dominion' },
    { routeId: 'route-24', destination: 'sun',   x: 400,   y: 16714, kind: 'trunk', name: 'Trail · Sunscar Barrens' },
    { routeId: 'route-26', destination: 'abyss', x: 16772, y: 31600, kind: 'trunk', name: 'Trail · Abyssal Throne' }
  ];

  // Authored district roads for the staged physical geography. Every anchor is
  // a doubled native place, so each new road meets the native circuit exactly.
  // Gravewatch market axis, bone-arch processional to Wraithwell, basilica
  // pilgrimage, catacomb terraces, graveiron benches and the mourning marsh.
  const districtRoads = [
    [[24000,16000],[24520,10600],[24800,4800],[24966,400]],     // Gravewatch -> Starfall approach
    [[15440,18362],[14360,11800],[13120,5200],[11990,400]],     // Dread Gate -> Ashfall approach
    [[8230,15156],[5400,15960],[2400,16520],[400,16714]],       // Pale Basilica -> Sunscar approach
    [[17180,23976],[17040,26800],[16880,29400],[16772,31600]],  // Last Light Bastion -> Abyss approach
    [[24000,16000],[20400,12400],[16800,8800],[13418,5798]],    // Bone Arch Processional: Gravewatch -> Wraithwell
    [[8230,15156],[10400,14200],[12600,13400],[14844,12910]],   // Basilica Pilgrim Circuit
    [[27828,24218],[31200,23000],[34200,21000],[36706,17302]],  // Graveiron benches -> Hollow King ridge
    [[13418,5798],[10800,4200],[8600,3000]],                    // Wraithwell hidden shelf
    [[25970,5420],[29600,3600],[33200,2600]],                   // Catacomb necropolis terraces
    [[19600,16000],[24000,16000],[28400,16000]],                // Gravewatch market east-west axis
    [[27828,24218],[24000,27600],[20200,30200],[16772,31600]]   // Mourning Marsh road -> Abyss
  ];

  // Staged geography only: named districts inside the physical extent.
  const districts = [
    { name: 'Gravewatch Market',              x: 24000, y: 16000 },
    { name: 'Bone Arch Processional',         x: 20400, y: 12400 },
    { name: 'Pale Basilica Pilgrimage',       x: 10400, y: 14200 },
    { name: 'Wraithwell Hollow Shelf',        x: 10800, y: 4200  },
    { name: 'Catacomb Necropolis Terraces',   x: 29600, y: 3600  },
    { name: 'Graveiron Mining Bench',         x: 31200, y: 23000 },
    { name: "Hollow King's Bone Ridge",       x: 34200, y: 21000 },
    { name: 'Mourning Marsh Road',            x: 20200, y: 30200 }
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

  function buildDread() {
    const native = RS.ContinentRuntime && RS.ContinentRuntime.getProfile('dread');
    const nativeRegion = RS.Regions.get('dread');
    if (!native || !nativeRegion) throw new Error('Physical dread layout needs the compiled native dread profile.');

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
    // Doubled native circuit (authored route-102..109 plus the compiled
    // town-exit spur) plus the four boundary approaches and district roads.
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
  RS.PhysicalRegionLayouts.dread = buildDread;
})();
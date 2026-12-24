// Staged physical layout authoring: Obsidian Crucible linked clone (48,000 x 32,000).
// Pure authoring module. It derives the physical layout from the compiled
// native obs profile with exact doubled local anchors and never registers,
// unlocks or mutates anything live: the shipped 24,000 x 16,000 world, place
// ids, zone radii, dungeon floors, boss identity, camp rosters, loot tables,
// region multipliers and the 600s raid timer all stay untouched. Live gate
// creation and graph activation are a separate audited integration step.
(function(){
  'use strict';
  const RS = window.RS = window.RS || {};
  const W = 48000, H = 32000;

  // Future physical boundary approaches: the three actual native obs trunk
  // route identities (Sablefen, Sunscar, Abyssal), coordinates exactly
  // doubled from the native 24k atlas projections. Derived at build time from
  // the live graph so ids, sides and trail names can never drift.
  function trunkGates() {
    const links = RS.ContinentTravelGraph ? RS.ContinentTravelGraph.travelLinks('obs') : [];
    if (links.length !== 3) throw new Error('Physical obs layout needs the three native obs trunk links.');
    return links.map(l => ({
      routeId: l.routeId, destination: l.destination,
      x: l.x * 2, y: l.y * 2, name: l.name, kind: 'trunk'
    }));
  }

  // Authored district roads for the staged physical geography. Every anchor is
  // a doubled native place, so each new road meets the native circuit exactly;
  // the three approach roads end precisely on the doubled trunk gate anchors.
  const districtRoads = [
    [[8230,15156],[5800,11400],[3200,6600],[400,1708]],        // Iron Crown -> Sablefen approach
    [[36706,17302],[39200,12400],[41400,6600],[43314,400]],    // Dragon Roost -> Sunscar approach
    [[36706,17302],[40400,18800],[44000,20100],[47600,21120]], // Dragon Roost -> Abyssal approach
    [[24000,16000],[29000,16600],[33000,17000],[36706,17302]], // Blackforge market -> Dragon Roost
    [[27828,24218],[31400,26400],[35200,28600]],               // Mythril Caldera -> Caldera Bench
    [[17180,23976],[13400,25600],[9600,27200]],                // Last Ember Gate -> Emberfall Gatelands
    [[15440,18362],[15200,22200],[15000,26000]],               // Cinderwatch -> South Fields
    [[13418,5798],[9800,4200],[6200,3200]],                    // Obsidian Rift -> Rift Terrace
    [[26230,12660],[29400,11000],[32600,9400]]                 // Ascension -> Roost foothills
  ];

  // Staged geography only: named districts inside the physical extent.
  const districts = [
    { name: 'Iron Crown Reach',            x: 6200,  y: 13200 },
    { name: 'Cinderwatch South Fields',    x: 15000, y: 23000 },
    { name: 'Mythril Caldera Bench',       x: 31600, y: 26600 },
    { name: 'Worldforge Dragon Roost',     x: 38200, y: 13600 },
    { name: 'Obsidian Rift Terrace',       x: 9600,  y: 4200  },
    { name: 'Emberfall Gatelands',         x: 12400, y: 26200 },
    { name: 'Sablefen Approach Flats',     x: 2600,  y: 6200  }
  ];

  // Meaningful expanded settlement composition; native five kept verbatim.
  // All keys are existing catalog town props (js/data.js prop colliders).
  const extraTownProps = [
    { key: 'props/town-stall-produce', dx: 420,  dy: 20,   scale: 0.7, radius: 45 },
    { key: 'props/town-stall-cloth',   dx: -420, dy: -20,  scale: 0.7, radius: 45 },
    { key: 'props/town-lamppost',      dx: -80,  dy: 330,  scale: 0.9, radius: 24 },
    { key: 'props/town-bench',         dx: 90,   dy: -340, scale: 0.8, radius: 30 }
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

  function buildObs() {
    const native = RS.ContinentRuntime && RS.ContinentRuntime.getProfile('obs');
    const nativeRegion = RS.Regions.get('obs');
    if (!native || !nativeRegion) throw new Error('Physical obs layout needs the compiled native obs profile.');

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
    // The staged biome is the actual full physical caldera: doubled polygon
    // extent and its own label at the doubled town anchor. Material, harvest
    // type, rosters and theme stay exactly native.
    const biome = detach(native.biome);
    biome.poly = biome.poly.map(pt => [pt[0] * 2, pt[1] * 2]);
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
    region.spawn = spawn;
    region.zones = zones;
    region.bossLairs = bossLairs;
    region.paths = paths;
    region.mobCamps = camps;

    return { region, profile, gates: trunkGates(), districts: districts.map(d => ({ ...d })) };
  }

  RS.PhysicalRegionLayouts = RS.PhysicalRegionLayouts || {};
  RS.PhysicalRegionLayouts.obs = buildObs;
})();
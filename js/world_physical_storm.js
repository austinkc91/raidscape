// Storm linked physical layout (48,000 x 32,000), activated atomically.
// Pure authoring module: it derives the physical layout from the immutable
// native storm compile (runtime snapshot) with exact doubled local anchors.
// The shipped 24,000 x 16,000 logical atlas world, place ids, zone radii,
// dungeon floors, boss identity, camp rosters, loot tables, region
// multipliers and the 600s raid timer all stay untouched. The factory itself
// never registers or unlocks; publication happens exactly once through
// RS.ContinentRuntime.activatePhysical below (idempotent, validate-first).
// Graph gate anchors live in continent_travel_graph.js PHYSICAL_GATES.
(function(){
  'use strict';
  const RS = window.RS = window.RS || {};
  const W = 48000, H = 32000;

  // Future physical boundary approaches, same route ids and same sides as the
  // native 24k atlas links (exactly doubled): east to Frostveil, south to the
  // Verdant Marches.
  const gates = [
    { routeId: 'route-1', destination: 'frost',   x: 47600, y: 15498, name: 'Trail · Frostveil Crown' },
    { routeId: 'route-2', destination: 'verdant', x: 29784, y: 31600, name: 'Trail · Verdant Marches' }
  ];

  // Authored district roads for the staged physical geography. Every anchor is
  // a doubled native place, so each new road meets the native circuit exactly.
  // West sea stacks -> north summit -> east ridge -> quarry -> salt -> spawn.
  const districtRoads = [
    [[36706,17302],[40200,16600],[43600,15900],[47600,15498]], // Stormwing Roc headland -> Frost approach
    [[17180,23976],[20600,26800],[25200,29400],[29784,31600]], // Salt Lantern -> Verdant approach
    [[24000,16000],[20000,12800],[16800,9400],[13418,5798]],   // Galehaven -> Galehold Grotto terraces
    [[8230,15156],[5400,14200],[2800,12600]],                  // Siren's Teeth west headland
    [[25970,5420],[27400,2600],[29800,1200]],                  // Tomb of the Tempest summit approach
    [[13418,5798],[10800,4200],[8200,3000]],                   // Grotto terrace shelf
    [[15440,18362],[19800,21400],[24000,22800],[27828,24218]], // Thunder Gate -> Stormglass Quarry
    [[24000,16000],[21600,19200],[19200,21800],[17180,23976]], // Galehaven -> Salt Lantern
    [[19600,16000],[24000,16000],[28400,16000]],               // Galehaven market east-west axis
    [[25970,5420],[30000,7000],[33600,11000],[36706,17302]]    // North ridge -> Roc headland
  ];

  // Staged geography only: named districts inside the physical extent.
  const districts = [
    { name: "Siren's Teeth Headland",      x: 4600,  y: 13800 },
    { name: 'Galehold Grotto Terraces',    x: 9800,  y: 4200  },
    { name: 'Tomb of the Tempest Summit',  x: 28200, y: 2200  },
    { name: 'Galehaven Market',            x: 24000, y: 16000 },
    { name: 'Stormwing Roc Headland',      x: 41600, y: 16200 },
    { name: 'Stormglass Quarry Bench',     x: 28600, y: 24800 },
    { name: 'Salt Lantern Shore',          x: 16400, y: 24600 }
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

  function buildStorm() {
    // Immutable native source: the runtime snapshot stays on the pristine
    // 24k compiled profile/region even after physical activation, so repeated
    // builds can never double-scale an already physical live profile.
    const source = RS.ContinentRuntime && RS.ContinentRuntime.nativeSource
      ? RS.ContinentRuntime.nativeSource('storm') : null;
    const native = source && source.profile;
    const nativeRegion = source && source.region;
    if (!native || !nativeRegion) throw new Error('Physical storm layout needs the compiled native storm profile.');

    const places = native.places.map(anchor2);
    // Physical local coords equal the physical anchor exactly (place objects
    // carry localX/localY at 48k scale, matching the verdant pilot contract).
    for (const c of places) { c.localX = c.x; c.localY = c.y; }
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

    const profile = {
      ...native,
      places, town, spawn, resource, zones, paths, camps, dangerZones, landmarks, dungeons, bossLairs,
      biome: Object.assign(detach(native.biome), {
        poly: [[0, 0], [W, 0], [W, H], [0, H]],
        label: [town.x, town.y]
      }),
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
    region.spawn.localX = region.spawn.x;
    region.spawn.localY = region.spawn.y;
    region.zones = zones;
    region.bossLairs = bossLairs;
    region.paths = paths;
    region.mobCamps = camps;

    return { region, profile, gates: gates.map(g => ({ ...g })), districts: districts.map(d => ({ ...d })) };
  }

  RS.PhysicalRegionLayouts = RS.PhysicalRegionLayouts || {};
  RS.PhysicalRegionLayouts.storm = buildStorm;
  // Reviewed integration step: atomically publish the staged physical layout
  // through the native runtime. Idempotent; refuses to publish on any
  // validation gap, and the factory above stays pure and repeatable.
  if (RS.ContinentRuntime && RS.ContinentRuntime.activatePhysical) RS.ContinentRuntime.activatePhysical('storm', buildStorm());
})();
// Aurora Wilds — physical layout factory (48000x32000), activated atomically
// with Starfall Expanse through the native runtime. Pure clone of the
// immutable native compiled aurora region/profile: every native anchor
// doubles; place ids, zone radii, dungeon floors/encounters, boss identity,
// camp rosters, loot tables, region multipliers and the 600s Vault raid stay
// untouched. Publication happens exactly once via
// RS.ContinentRuntime.activatePhysical below (idempotent, validate-first);
// graph gate anchors live in continent_travel_graph.js.
(function(){
  'use strict';
  const RS = window.RS = window.RS || {};
  const W = 48000, H = 32000;

  // Future physical boundary approaches, same route ids, kinds and sides as
  // the native 24k atlas links (exactly doubled). Names match the exact native
  // ContinentTravelGraph.travelLinks descriptors: 'Trail · ' + canonical
  // destination region name (Frostveil Crown, Starfall Expanse, Haven
  // Kingdom, Ashfall Dominion).
  const gates = [
    { routeId: 'route-3', destination: 'frost', x: 400,   y: 15090, kind: 'trunk', name: 'Trail · Frostveil Crown' },
    { routeId: 'route-6', destination: 'star',  x: 47600, y: 19758, kind: 'trunk', name: 'Trail · Starfall Expanse' },
    { routeId: 'route-7', destination: 'isle',  x: 14594, y: 31600, kind: 'trunk', name: 'Trail · Haven Kingdom' },
    { routeId: 'route-8', destination: 'ash',   x: 33068, y: 31600, kind: 'trunk', name: 'Trail · Ashfall Dominion' }
  ];

  // Authored district roads for the staged physical geography. Every anchor is
  // a doubled native place or a point already on the doubled native circuit,
  // so each new road meets the native roads exactly. West spire shelf ->
  // Glassroot terraces -> Astral north rim -> Moonfang east -> Star approach;
  // Moonfall -> Haven approach, Dawnward south trail, Starwatch -> Vault side,
  // Singing Crystal bench -> Ash approach.
  const districtRoads = [
    [[10392,16506],[6200,16900],[2600,15600],[400,15090]],    // Spire west ridge -> Frost approach
    [[11336,8558],[13418,5798],[8800,4600],[4200,2600]],      // Glassroot Deep -> northwest shelf
    [[19854,7736],[25970,5420],[22800,3400],[27700,2000]],    // Astral Hollows -> north rim
    [[33804,13016],[36706,17302],[40000,16000],[44200,18500],[47600,19758]], // Moonfang -> Star approach
    [[15440,18362],[15744,20236],[12200,25800],[14594,31600]],// Moonfall Gate -> Haven approach
    [[17180,23976],[18000,27500],[20500,29000]],              // Dawnward Obelisk -> south trail
    [[24000,16000],[26000,17100],[27024,18620]],              // Starwatch -> Vault side
    [[24222,23496],[27828,24218],[28700,27300],[33068,31600]] // Singing Crystal -> Ash approach
  ];

  // Staged geography only: named districts inside the physical extent.
  const districts = [
    { name: 'Northlight West Ridge',           x: 6200,  y: 16900 },
    { name: 'Glassroot Northwest Shelf',       x: 8800,  y: 4600  },
    { name: 'Astral Hollows Northern Verge',   x: 24300, y: 3800  },
    { name: 'Moonfang Eastern Marches',        x: 40000, y: 16000 },
    { name: 'Moonfall Southern Highlands',     x: 12200, y: 25800 },
    { name: 'Dawnward South Trail',            x: 18000, y: 27500 },
    { name: 'Singing Crystal Bench',           x: 28700, y: 27300 },
    { name: 'Starwatch Central Reach',         x: 24000, y: 16000 }
  ];

  // Starwatch central expedition hub plan. The original nine model identities
  // are kept, but every building is re-planted off the civic corridors (the
  // octagonal ring, the north-south and east-west plaza axes, the two
  // diagonal lanes, the three legacy approach trails and the service
  // approach pads) and outside the central plaza, so each street, the plaza
  // and the quest/provision/relay pads stay genuinely walkable. Additional
  // props add cloth/produce/goods stalls, lantern streets, benches,
  // wayfinding, roadside stables, the wizard tower and the archive hall.
  // Collision radii derive from the canonical visible footprint
  // (RS.TOWN.footprints) with a small bounded margin, never below the body.
  const civicRadius = q => {
    if (q.key === 'props/ruin-pillar-tall') return 40;
    if (q.key === 'props/ruin-pillar-short') return 38;
    const f = RS.TOWN && RS.TOWN.footprints[q.key];
    const base = f ? (f.r ?? Math.hypot(f.hw, f.hd)) : 40;
    return Math.ceil(base * q.scale / 1.2) + 2;
  };
  const TOWN_PLACEMENT = {
    'props/town-guardhouse':    { dx: -1150, dy: -450,  scale: 0.8,  rot: 0 },
    'props/village-hut-slate':  { dx: 700,   dy: 950,   scale: 0.85, rot: Math.PI / 2 },
    'props/town-chapel':        { dx: 1200,  dy: -400,  scale: 0.8,  rot: Math.PI },
    'props/town-stall-goods':   { dx: -430,  dy: 430,   scale: 0.7,  rot: Math.PI / 2 },
    'props/town-well':          { dx: 230,   dy: 230,   scale: 0.75, rot: 0 }
  };
  const extraTownProps = [
    { key: 'props/town-smithy',        dx: -950,  dy: 750,   scale: 0.85, rot: 0 },
    { key: 'props/ruin-pillar-tall',   dx: 500,   dy: -250,  scale: 0.8,  rot: Math.PI / 2 },
    { key: 'props/ruin-pillar-short',  dx: -230,  dy: -430,  scale: 0.75, rot: 0 },
    { key: 'props/town-stall-cloth',   dx: 430,   dy: 430,   scale: 0.7,  rot: Math.PI },
    { key: 'props/town-stall-produce', dx: -640,  dy: -260,  scale: 0.7,  rot: 3 * Math.PI / 2 },
    { key: 'props/town-lamppost',      dx: 350,   dy: -250,  scale: 0.9,  rot: Math.PI / 2 },
    { key: 'props/town-lamppost',      dx: -480,  dy: 120,   scale: 0.9,  rot: 0 },
    { key: 'props/town-lamppost',      dx: 120,   dy: -480,  scale: 0.9,  rot: 3 * Math.PI / 2 },
    { key: 'props/town-bench',         dx: 250,   dy: 320,   scale: 0.8,  rot: 3 * Math.PI / 2 },
    { key: 'props/town-bench',         dx: -292,  dy: -130,  scale: 0.8,  rot: Math.PI / 2 },
    { key: 'props/signpost',           dx: -380,  dy: -60,   scale: 1,    rot: 0 },
    { key: 'props/roadside-stables',   dx: 1150,  dy: 450,   scale: 0.85, rot: 0 },
    { key: 'props/wizard-tower',       dx: -1300, dy: 350,   scale: 1,    rot: Math.PI / 2 },
    { key: 'props/library-hall',       dx: -480,  dy: -1120, scale: 0.9,  rot: 0 },
    // Return-gate approach lantern just past the ring's east corner. Its
    // collision envelope also keeps the runtime's town-exit zone-brazier
    // dressing from being planted on the immutable Starwatch east trail.
    { key: 'props/town-lamppost',      dx: 1158,  dy: 45,    scale: 1,    rot: 0 }
  ];

  // Authored civic streets of the Starwatch expedition hub: an octagonal
  // market loop around the plaza plus the north-south, east-west and two
  // diagonal plaza access roads. Appended after every native and district
  // route so the original eighteen route geometries keep their exact
  // indices and coordinates.
  const civicRoadsFor = town => {
    const cx = town.x, cy = town.y;
    const ring = [[0, -850], [600, -600], [900, 0], [600, 600], [0, 850],
      [-600, 600], [-900, 0], [-600, -600], [0, -850]].map(([a, b]) => [cx + a, cy + b]);
    return [ring,
      [[cx, cy - 850], [cx, cy], [cx, cy + 850]],
      [[cx - 900, cy], [cx, cy], [cx + 900, cy]],
      [[cx - 600, cy - 600], [cx, cy], [cx + 600, cy - 600]]];
  };

  // Region-scoped service placement anchors for the hub (no functional shop
  // behaviour; the runtime only reads these as stable walk-up pads): the
  // Archivist on the southwest diagonal lane, the Provisioner on the
  // east-west axis and the Scout on the northeast diagonal lane.
  const hubServices = town => {
    const cx = town.x, cy = town.y;
    return [
      { id: 'aurora:quest',     role: 'quest',     name: 'Starwatch Archivist',  regionId: 'aurora', x: cx - 300, y: cy - 250, approach: { x: cx - 300, y: cy - 285 } },
      { id: 'aurora:provision', role: 'provision', name: 'Starwatch Provisioner', regionId: 'aurora', x: cx + 450, y: cy + 110, approach: { x: cx + 450, y: cy + 35 } },
      { id: 'aurora:relay',     role: 'relay',     name: 'Starwatch Scout',      regionId: 'aurora', x: cx + 300, y: cy - 350, approach: { x: cx + 300, y: cy - 315 } }
    ];
  };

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

  function buildAurora() {
    // Immutable native source: the runtime snapshot stays on the pristine
    // 24k compiled profile/region even after physical activation, so repeated
    // builds can never double-scale an already physical live profile.
    const source = RS.ContinentRuntime && RS.ContinentRuntime.nativeSource
      ? RS.ContinentRuntime.nativeSource('aurora') : null;
    const native = source && source.profile;
    const nativeRegion = source && source.region;
    if (!native || !nativeRegion) return null;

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
      .concat(districtRoads.map(road => road.map(pt => [pt[0], pt[1]])))
      .concat(civicRoadsFor(town));
    const visual = detach(native.visual);
    visual.townProps = (visual.townProps || []).concat(extraTownProps)
      .map(q => Object.assign(detach(q), TOWN_PLACEMENT[q.key] || {}, { radius: civicRadius(q) }));
    visual.townClearance = 1400;

    // Full-extent crystal biome: doubled polygon, label on the staged town.
    const biome = detach(native.biome);
    biome.poly = (biome.poly || []).map(pt => [pt[0] * 2, pt[1] * 2]);
    biome.label = [town.x, town.y];

    const profile = {
      ...detach(native),
      places, town, spawn, resource, zones, paths, camps, dangerZones, landmarks, dungeons, bossLairs,
      biome,
      localBounds: [W, H],
      authoredRouteIds: (native.authoredRouteIds || []).slice(),
      authoredRouteCount: native.authoredRouteCount,
      additionalSpurs: detach(native.additionalSpurs || []),
      terrain: detach(native.terrain),
      visual,
      objectives: detach(native.objectives),
      status: detach(native.status),
      hubServices: hubServices(town)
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
    // World.generate reads region.mobCamps (world.js:801, consumed by
    // combat.js:1629); the deep-copied native region would otherwise keep the
    // unscaled 24k camp coordinates. Link the staged doubled camps, same
    // detached profile-linked pattern as Frost/Tide; rosters/radii unchanged.
    region.mobCamps = camps;
    region.bossLairs = bossLairs;
    region.paths = paths;

    return { region, profile, gates: gates.map(g => ({ ...g })), districts: districts.map(d => ({ ...d })) };
  }

  RS.PhysicalRegionLayouts = RS.PhysicalRegionLayouts || {};
  RS.PhysicalRegionLayouts.aurora = buildAurora;
  // Atomic aurora+star group activation: idempotent, validate-first, any load
  // order. Both regions stay native 24k unless both factories are present.
  RS.ContinentRuntime?.activatePhysical?.('aurora');
})();
// Starfall Expanse — physical layout factory (48000x32000), activated
// atomically with Aurora Wilds through the native runtime. Pure clone of the
// immutable native compiled star region/profile: every native anchor doubles;
// place ids, zone radii, dungeon floors, boss identity, camp rosters, loot
// tables and the 600s raid timer stay untouched. Publication happens exactly
// once via RS.ContinentRuntime.activatePhysical below (idempotent,
// validate-first); graph gate anchors live in continent_travel_graph.js.
(function(){
  'use strict';
  const RS = window.RS = window.RS || {};
  const W = 48000, H = 32000;

  // Future physical boundary approaches: the same route ids, destinations and
  // sides as the native 24k atlas trunk links (exactly doubled anchors).
  const gates = [
    { routeId: 'route-6',  destination: 'aurora', x: 400,   y: 13496, name: 'Trail · Aurora Wilds' },
    { routeId: 'route-9',  destination: 'ash',    x: 13512, y: 31600, name: 'Trail · Ashfall Dominion' },
    { routeId: 'route-10', destination: 'dread',  x: 22484, y: 31600, name: 'Trail · Dreadmoor Reach' }
  ];

  // Authored district roads for the staged physical geography. Every anchor is
  // a doubled native place or authored gate, so each new road meets the native
  // circuit or a future boundary approach exactly.
  const districtRoads = [
    [[24000,16000],[18600,15400],[12800,14700],[6800,14100],[400,13496]],    // Bastion -> Aurora west gate
    [[24000,16000],[20800,19800],[17600,25400],[13512,31600]],               // Bastion -> Ashfall south gate
    [[25300,16000],[25000,20800],[23900,26200],[22484,31600]],               // Return Gate -> Dreadmoor south gate
    [[24000,16000],[26400,19800],[27828,24218]],                             // Bastion -> Starfall Orefield
    [[15440,18362],[19700,17300],[24000,16000]],                             // Skybridge Camp -> Bastion axis
    [[36706,17302],[31800,22400],[26800,27800],[22484,31600]],               // Sentinel Crags -> Dreadmoor gate
    [[25970,5420],[30200,7200],[33800,11400],[36706,17302]],                 // Astral Crypt -> Sentinel ridge
    [[15440,18362],[12400,17200],[8230,15156]]                               // Skybridge -> Constellation shrine
  ];

  // Staged geography only: named districts inside the physical extent.
  const districts = [
    { name: 'Astral Bastion Market',          x: 24000, y: 16000 },
    { name: 'Skybridge Camp Approach',        x: 15440, y: 18362 },
    { name: 'Shattered Constellation Shrine', x: 8230,  y: 15156 },
    { name: 'Celestial Beacon Shore',         x: 17180, y: 23976 },
    { name: 'Astral Sentinel Crags',          x: 36706, y: 17302 },
    { name: 'Emberfall South Pass',           x: 13512, y: 31600 },
    { name: 'Dreadmoor South Gate',           x: 22484, y: 31600 }
  ];

  // Meaningful expanded settlement composition; the native five Astral
  // Bastion props are kept verbatim ahead of these extras.
  const extraTownProps = [
    { key: 'props/wizard-tower',      dx: 60,  dy: -330,  scale: 0.9, radius: 80 },
    { key: 'props/ruin-pillar-short', dx: -60, dy: 330,   scale: 0.8, radius: 34 },
    // Lookout nudged south off the Skybridge axis road while keeping its
    // exact model, scale and solid radius.
    { key: 'props/lookout-ruin',      dx: -430, dy: -160, scale: 0.8, radius: 60 },
    { key: 'props/brazier',           dx: 430, dy: 60,    scale: 0.9, radius: 24 },
    // Off-road gate lantern for the Return Gate approach: the same existing
    // brazier model the runtime auto-places for zone gates (.55 scale/r18),
    // sited beside the gate road instead of on it. Its r18 collider covers
    // the runtime's misplaced west gate brazier point (25158,16025), so the
    // native free() check in buildProps skips that on-road duplicate through
    // normal collision — no runtime change and no gate move.
    { key: 'props/brazier',           dx: 1158, dy: 60,   scale: 0.55, radius: 18 }
  ];

  // Narrow road-clearance relocations for two inherited native civic props:
  // identical key/model/scale/orientation, only shifted off the physical road
  // centerlines through the town's Return Gate approach. Applied to the
  // detached staged copy only; the immutable native 24k snapshot is untouched.
  // The chapel additionally carries the conservative full-visible-geometry
  // solid radius 177 (render-normalized mesh radial 170.022 at this scale, +6
  // margin) so its real visible mesh no longer clips body25 along the Orefield
  // road; the runtime place() feeds q.radius straight into the native collider.
  const roadClearRelocations = {
    'props/town-chapel':      { dx: 550,  dy: 300, radius: 177 },
    'props/town-stall-goods': { dx: -225, dy: 155 }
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

  function buildStar() {
    // Immutable native source: the runtime snapshot stays on the pristine
    // 24k compiled profile/region even after physical activation, so repeated
    // builds can never double-scale an already physical live profile.
    const source = RS.ContinentRuntime && RS.ContinentRuntime.nativeSource
      ? RS.ContinentRuntime.nativeSource('star') : null;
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
      .concat(districtRoads.map(road => road.map(pt => [pt[0], pt[1]])));
    const visual = detach(native.visual);
    // One physical-only geological focal at the Skybridge Camp arrival:
    // the owner-approved fallen astral crystal, staged on the detached
    // profile only. The native 48k source keeps no scenicSites, and the
    // continent_landmarks profile-site gate renders it through the existing
    // native world dressing (one prop + one conservative collider).
    visual.scenicSites = (visual.scenicSites || []).concat([{
      id: 'star-spawn',
      anchor: [15440, 18362],
      props: [['dungeons/crystal_cluster', 14960, 18422, 2.2, 128, 205, 0]]
    }]);
    for (const q of visual.townProps || []) {
      const shift = roadClearRelocations[q.key];
      if (shift) {
        q.dx = shift.dx; q.dy = shift.dy;
        if (Number.isFinite(shift.radius)) q.radius = shift.radius;
      }
    }
    visual.townProps = (visual.townProps || []).concat(extraTownProps.map(detach));
    const biome = detach(native.biome);
    biome.poly = [[0,0],[W,0],[W,H],[0,H]];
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
    region.bossLairs = bossLairs;
    region.paths = paths;
    region.mobCamps = camps;

    return { region, profile, gates: gates.map(g => ({ ...g })), districts: districts.map(d => ({ ...d })) };
  }

  RS.PhysicalRegionLayouts = RS.PhysicalRegionLayouts || {};
  RS.PhysicalRegionLayouts.star = buildStar;
  // Atomic aurora+star group activation: idempotent, validate-first, any load
  // order. Both regions stay native 24k unless both factories are present.
  RS.ContinentRuntime?.activatePhysical?.('star');
})();
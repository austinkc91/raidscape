// Frostveil Crown — physical layout factory (48000x32000), activated
// atomically once through the native runtime. Pure clone of the immutable
// native compiled frost region/profile: every native anchor doubles; radii,
// rosters, loot, rewards, IDs and authored route IDs are preserved exactly.
// The native 24k logical atlas, profile cache, registry and saves are never
// touched, and no global scaling is applied anywhere. Publication happens
// exactly once via RS.ContinentRuntime.activatePhysical below (idempotent,
// validate-first); graph gate anchors live in continent_travel_graph.js.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const W = 48000, H = 32000;

  // Boundary gate specs for the physical extent. IDs, destinations and the
  // opposite-side crossings mirror the authored native trunk routes; they are
  // staged descriptions only and create no live travel links.
  const GATES = [
    { routeId: 'route-1', destination: 'storm', x: 400, y: 17688 },
    { routeId: 'route-3', destination: 'aurora', x: 47600, y: 18116 },
    { routeId: 'route-4', destination: 'verdant', x: 6558, y: 31600 },
    { routeId: 'route-5', destination: 'isle', x: 30638, y: 31600 }
  ];

  // Coherent named districts of the staged geography (anchors only; no
  // gameplay effect). Each sits at a real doubled native anchor or on a
  // radial road, so every district reads as a place within the physical world.
  const DISTRICTS = [
    { id: 'frost-district-winterhold', name: 'Winterhold Central', x: 24000, y: 16000 },
    { id: 'frost-district-icegate', name: 'Icegate Approach', x: 15440, y: 18362 },
    { id: 'frost-district-monastery', name: 'Aurora Monastery West', x: 8230, y: 15156 },
    { id: 'frost-district-glacier-maw', name: 'Glacier Maw North', x: 13418, y: 5798 },
    { id: 'frost-district-labyrinth', name: 'Frozen Labyrinth Rise', x: 25970, y: 5420 },
    { id: 'frost-district-warden', name: 'Rime Warden Reach', x: 36706, y: 17302 },
    { id: 'frost-district-frostsilver', name: 'Frostsilver Veins', x: 27828, y: 24218 },
    { id: 'frost-district-snowwatch', name: 'Snowwatch Signal South', x: 17180, y: 23976 }
  ];

  // Additional authored physical roads beyond the doubled native circuit:
  // four boundary approach roads (one per stable trunk gate) and four radial
  // link roads out of Winterhold, connecting every district and entrance.
  // All vertices stay inside the 100..47900 / 100..31900 authored band.
  const EXTRA_ROADS = [
    { id: 'route-44', name: 'Frostgate Road — Stormfang approach', points: [[24000, 16000], [18200, 17050], [11300, 17500], [400, 17688]] },
    { id: 'route-45', name: 'Aurora Traverse — Aurora Wilds approach', points: [[36706, 17302], [41000, 17800], [47600, 18116]] },
    { id: 'route-46', name: 'Verdant Caravan Road — Marches approach', points: [[17180, 23976], [12000, 28000], [6558, 31600]] },
    { id: 'route-47', name: 'Southlake Road — Haven Kingdom approach', points: [[27828, 24218], [29500, 28000], [30638, 31600]] },
    { id: 'route-48', name: 'Frostsilver Switchback', points: [[24000, 16000], [25600, 19800], [27828, 24218]] },
    { id: 'route-49', name: 'Rime Pilgrim Road', points: [[24000, 16000], [30300, 16600], [36706, 17302]] },
    { id: 'route-50', name: 'Aurora Cloister Walk', points: [[24000, 16000], [16100, 15500], [8230, 15156]] },
    { id: 'route-51', name: 'Glacier Maw–Labyrinth Link', points: [[13418, 5798], [19700, 5600], [25970, 5420]] }
  ];

  // Task #7 route geometry (physical 48k coordinates). The sheltered route
  // follows the doubled native route-42 town exit plus reversed route-40 up
  // to Snowwatch Signal; the shortcut is the exposed direct slope.
  const SNOWWATCH_SHELTERED = [
    [24000, 16000], [20946, 16288], [18284, 17990], [15440, 18362],
    [15744, 20236], [16924, 21962], [17180, 23976]
  ];
  const SNOWWATCH_SHORTCUT = [
    [23400, 16056.581532416503], [22400, 18100], [19400, 21100], [17180, 23976]
  ];

  // Meaningful expanded settlement composition using only existing props.
  // Offsets keep every hut clear of the radial roads through Winterhold.
  const EXTRA_TOWN_PROPS = [
    { key: 'props/town-chapel', dx: 0, dy: -320, scale: .75, radius: 60 },
    { key: 'props/lookout-ruin', dx: -380, dy: -240, scale: .6, radius: 40 },
    { key: 'props/village-hut-slate', dx: 380, dy: 300, scale: .8, radius: 85 },
    // Return Road waymarker: a slender off-road signpost just north of the
    // straight town-center→Return Gate road. Its r25 collider covers the
    // zone brazier spawn point (25158,16025), so the runtime's free() check
    // in buildProps skips the misplaced west gate brazier instead of letting
    // its r18 collider eat the road; the post itself stays ≥25u clear of
    // both the road (y=16000) and the Rime Pilgrim Road beside it.
    { key: 'props/signpost', dx: 1158, dy: 55, scale: 1, radius: 25 }
  ];



  function frost() {
    // Immutable native source: the runtime snapshot stays on the pristine
    // 24k compiled profile/region even after physical activation, so repeated
    // builds can never double-scale an already physical live profile.
    const source = RS.ContinentRuntime && RS.ContinentRuntime.nativeSource
      ? RS.ContinentRuntime.nativeSource('frost') : null;
    const nativeProfile = source && source.profile;
    const nativeRegion = source && source.region;
    if (!nativeProfile || !nativeRegion) return null;

    // Deep-copy the whole compiled profile first (JSON round trip severs every
    // nested reference), then double anchors IN PLACE on the copy. No shallow
    // Object.assign from native entries: nested roster/loot/encounter arrays
    // and their entries stay exclusive to this clone, so mutating a clone can
    // never reach the registered native profile or another clone.
    const copy = o => JSON.parse(JSON.stringify(o));
    const profile = copy(nativeProfile);
    profile.localBounds = [W, H];
    const doubleAnchored = list => (list || []).forEach(q => { q.x *= 2; q.y *= 2; });
    doubleAnchored(profile.places);
    // Physical local coords equal the physical anchor exactly (place objects
    // carry localX/localY at 48k scale, matching the verdant pilot contract).
    profile.places.forEach(q => { q.localX = q.x; q.localY = q.y; });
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
    // verge dressing recipe still reads exactly the native eight routes.
    (profile.paths || []).forEach(line => line.forEach(pt => { pt[0] *= 2; pt[1] *= 2; }));
    for (const road of EXTRA_ROADS) profile.paths.push(road.points.map(pt => pt.slice()));
    // Task #7 — Winterhold ↔ Snowwatch Signal loop. The risky shortcut
    // branches off the middle of the doubled route-42 town-exit segment:
    // [23400, 16056.581532416503] lies exactly on [24000,16000] →
    // [20946,16288], so the junction is genuinely connected, then it cuts
    // straight down the exposed slope to Snowwatch. It is appended AFTER the
    // seventeen authored paths (the pinned slice stays byte-identical) so
    // world generation's 195u path clearance naturally carves a walkable
    // corridor through the seeded pine scatter, and the sheltered native
    // circuit stays the longer, safer alternative.
    profile.paths.push(SNOWWATCH_SHORTCUT.map(pt => pt.slice()));
    // Truthful local route metadata for map/hub integration: one sheltered
    // circuit route and one exposed shortcut between the same two places.
    profile.localRouteChoices = [
      {
        id: 'frost-winterhold-snowwatch-sheltered',
        name: 'Winterhold–Snowwatch Sheltered Circuit',
        kind: 'sheltered',
        fromPlaceId: 'frost-town',
        toPlaceId: 'frost-extract',
        points: SNOWWATCH_SHELTERED.map(pt => pt.slice())
      },
      {
        id: 'frost-winterhold-snowwatch-shortcut',
        name: 'Winterhold–Snowwatch Frostcut Shortcut',
        kind: 'shortcut',
        fromPlaceId: 'frost-town',
        toPlaceId: 'frost-extract',
        points: [[24000, 16000], ...SNOWWATCH_SHORTCUT.map(pt => pt.slice())]
      }
    ];
    // P175 — Frostveil Frozen Labyrinth glacial mouth. One detached profile
    // site composes the named approach as three arranged ice-cliff flanks
    // (north high ice face, staggered lower southwest counterface, stronger
    // southeast mouth cheek). Rows reuse the existing props/cliff-outcrop
    // key, which the frost dress swap already renders as the actual
    // props/cliff-outcrop-ice / nature/cliff_outcrop_ice.glb mesh; blocker
    // radii 142/110/142 are ceil(mesh radial envelope 199.5261549 * scale)
    // + 6u, not arbitrary colliders. Anchor tracks the physical frost-dungeon
    // place exactly so the shipped scenic hook accepts it, and the rows are
    // rebuilt fresh on every factory call so repeated builds stay detached
    // from the registered profile and the immutable native source.
    const labyrinth = profile.places.find(q => q.id === 'frost-dungeon');
    const scenicSites = (profile.visual && profile.visual.scenicSites || []).slice();
    if (labyrinth) {
      scenicSites.push({
        id: 'frost-dungeon',
        anchor: [labyrinth.x, labyrinth.y],
        props: [
          ['props/cliff-outcrop', 25575, 5161, 0.68, 142, 218, 0.12],
          ['props/cliff-outcrop', 25450, 5830, 0.52, 110, 186, -0.22],
          ['props/cliff-outcrop', 25750, 5746, 0.68, 142, 218, 0.38]
        ]
      });
    }
    profile.visual = Object.assign({}, profile.visual, {
      townProps: (profile.visual && profile.visual.townProps || []).concat(copy(EXTRA_TOWN_PROPS)),
      scenicSites
    });
    // Replant the town well off the radial roads and the 200×200 central
    // plaza: the native (0,-100) offset put its r30 collider at (24000,15900),
    // inside the plaza clearance and on the straight center→Return Gate
    // approach. (-550,-700) is deep in the town's southwest open ground,
    // ≥360u from every path within 1250u of the plaza and verified clear of
    // scattered trees on 12 seeds (424/31/1207/7/99/1234/555/31337/2024/888/
    // 101/77777), while keeping the original well identity.
    profile.visual.townProps = (profile.visual.townProps || []).map(q =>
      q.key === 'props/town-well' ? Object.assign(copy(q), { dx: -550, dy: -700 }) : q);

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
  RS.PhysicalRegionLayouts.frost = frost;
  RS.ContinentRuntime?.activatePhysical?.('frost');
})();
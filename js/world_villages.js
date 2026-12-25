// Raidscape — Handcrafted OSRS-style frontier villages, hamlets & wayfarer camps.
// Loaded right after js/data.js and before js/world.js so new RS.VILLAGES and
// RS.FIELDS specs automatically participate in road generation, terrain pads,
// town squares, minimap labels, discovery, and 3D crop rendering.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};

  // ---- 1. New Frontier Hamlets (registered into RS.VILLAGES) ---------------
  const NEW_VILLAGES = [
    {
      id: 'millbrook',
      name: 'Millbrook',
      short: 'Millbrook',
      kicker: 'CREEKSIDE MILL HAMLET',
      labelColor: '#f5d782',
      labelSide: 'above',
      hamlet: true,
      unwalled: true,
      desc: 'Peaceful creekside mill hamlet north of Toll Creek — creaking grain mill, fenced golden wheat plot, timber fishing pier, cobbled well square and woodcutters yard.',
      theme: { roof: '#b5673b', accent: '#f0c45a', banner: 'saw' },
      x: 11220,
      y: 4540,
      wallHalf: 540,
      wallHalfX: 540,
      wallHalfY: 440,
      paving: { halfX: 255, halfY: 185, cornerR: 76, cell: 38 },
      gates: [],
      fountain: { key: 'props/town-well', x: 0, y: -15 },
      campfire: { x: 120, y: 95, scale: 0.38 },
      trails: [
        [[11770, 4612], [11540, 4580], [11220, 4540]],
        [[11220, 4540], [10920, 4580], [10680, 4630]],
        [[11220, 4540], [11220, 4800], [11220, 4980]],
      ],
      buildings: [
        { key: 'props/town-sawmill',       x: -290, y: -245, face: 'south', scale: 1.05 },
        { key: 'props/village-hut-thatch', x: 295,  y: -255, face: 'south', scale: 0.96 },
        { key: 'props/village-hut-red',    x: -335, y: 205,  face: 'east',  scale: 0.95 },
      ],
      stalls: [
        { key: 'props/town-stall-produce', x: 295, y: 155, face: 'west' },
      ],
      benches: [
        { x: -105, y: 105, face: 'north' },
        { x: 15,   y: 185, face: 'north' },
      ],
      lamps: [
        { x: -155, y: -85 }, { x: 165, y: -85 },
        { x: -135, y: 235 }, { x: 165, y: 235 },
      ],
      extras: [
        { key: 'props/signpost',       x: 420, y: 20,   face: 'east',  scale: 0.92 },
        { key: 'props/hay-bale',       x: -35, y: -285, face: 'south', scale: 0.85 },
        { key: 'props/hay-bale',       x: 35,  y: -285, face: 'south', scale: 0.85 },
        { key: 'props/abandoned-cart', x: 405, y: -70,  face: 'west',  scale: 0.82 },
        { key: 'props/trough',         x: 345, y: 285,  face: 'west',  scale: 0.88 },
      ],
    },
    {
      id: 'redrock_outpost',
      name: 'Redrock Outpost',
      short: 'Redrock',
      kicker: 'HIGHLAND SMELTING YARD',
      labelColor: '#ffaa6b',
      labelSide: 'above',
      hamlet: true,
      unwalled: true,
      noCobbles: true,
      desc: 'Rugged highland smelting outpost along the eastern Frostpeak road — roaring stone furnaces, blacksmith anvil, watchtower, ore heaps, mine carts and prospector bunkhouse.',
      theme: { roof: '#9a4732', accent: '#f2994a', banner: 'crown' },
      x: 18680,
      y: 5520,
      wallHalf: 560,
      wallHalfX: 560,
      wallHalfY: 460,
      gates: [],
      campfire: { x: 0, y: 95, scale: 0.40 },
      trails: [
        [[19392, 5190], [19060, 5360], [18680, 5520]],
        [[18680, 5520], [18420, 5420], [18180, 5340]],
      ],
      buildings: [
        { key: 'props/smelting-furnace',  x: -285, y: -255, face: 'south', scale: 1.08 },
        { key: 'props/town-smithy',       x: 285,  y: -255, face: 'south', scale: 1.02 },
        { key: 'props/watchtower',        x: -355, y: 205,  face: 'east',  scale: 0.92 },
        { key: 'props/village-hut-slate', x: 325,  y: 245,  face: 'west',  scale: 0.94 },
      ],
      stalls: [
        { key: 'props/town-stall-goods', x: -35, y: -275, face: 'south' },
      ],
      benches: [
        { x: -115, y: 95, face: 'east' },
        { x: 115,  y: 95, face: 'west' },
      ],
      lamps: [
        { x: -165, y: -45 }, { x: 165, y: -45 },
        { x: -145, y: 255 }, { x: 145, y: 255 },
      ],
      extras: [
        { key: 'dungeons/ore_heap',    x: -395, y: -65,  face: 'south', scale: 1.12 },
        { key: 'dungeons/ore_heap',    x: -10,  y: -115, face: 'south', scale: 1.05 },
        { key: 'dungeons/mine_cart',   x: -115, y: -15,  face: 'east',  scale: 1.0 },
        { key: 'dungeons/mine_cart',   x: 115,  y: -15,  face: 'west',  scale: 1.0 },
        { key: 'props/brazier',        x: -285, y: -115, face: 'south', scale: 0.44, fire: 'brazier' },
        { key: 'props/brazier',        x: 345,  y: -30,  face: 'south', scale: 0.44, fire: 'brazier' },
        { key: 'props/abandoned-cart', x: 5,    y: 285,  face: 'south', scale: 0.84 },
        { key: 'props/signpost',       x: 435,  y: -25,  face: 'east',  scale: 0.92 },
      ],
    },
    {
      id: 'mirefen_landing',
      name: 'Mirefen Landing',
      short: 'Mirefen',
      kicker: 'LAKESIDE PIER HAMLET',
      labelColor: '#7be8c6',
      labelSide: 'above',
      hamlet: true,
      unwalled: true,
      noCobbles: true,
      desc: 'Weathered timber pier hamlet on Silverwater Lake western cove — twin fishing jetties, moored skiffs, net drying racks, marsh herb garden and the Reed & Lantern fish-house.',
      theme: { roof: '#3d7d76', accent: '#6ce0b8', banner: 'fish' },
      x: 17120,
      y: 14180,
      wallHalf: 520,
      wallHalfX: 520,
      wallHalfY: 440,
      gates: [],
      campfire: { x: 45, y: 55, scale: 0.38 },
      trails: [
        [[17120, 15020], [17120, 14640], [17120, 14320]],
        [[17120, 14180], [16820, 14120], [16600, 14060]],
      ],
      buildings: [
        { key: 'props/stilt-hut',         x: -265, y: -215, face: 'south', scale: 1.04 },
        { key: 'props/village-hut-slate', x: 245,  y: -245, face: 'south', scale: 0.94 },
        { key: 'props/town-inn-fish',     x: -315, y: 215,  face: 'east',  scale: 0.98 },
      ],
      stalls: [
        { key: 'props/town-stall-fish', x: 215, y: 155, face: 'west' },
      ],
      benches: [
        { x: -65, y: 55,  face: 'east' },
        { x: 45,  y: 185, face: 'north' },
      ],
      lamps: [
        { x: -125, y: -65 }, { x: 145, y: -65 },
        { x: -65,  y: 275 }, { x: 145, y: 275 },
      ],
      extras: [
        { key: 'props/harbor-pier',  x: 525, y: -35,  face: 'east',  scale: 0.95, walkable: true },
        { key: 'props/harbor-pier',  x: 525, y: 185,  face: 'east',  scale: 0.92, walkable: true },
        { key: 'props/docked-boat',  x: 615, y: -155, face: 'north', scale: 0.85 },
        { key: 'props/docked-boat',  x: 615, y: 295,  face: 'south', scale: 0.85 },
        { key: 'props/drying-rack',  x: 365, y: 10,   face: 'west',  scale: 0.96 },
        { key: 'props/drying-rack',  x: 365, y: 235,  face: 'west',  scale: 0.96 },
        { key: 'props/brazier',      x: 415, y: -80,  face: 'south', scale: 0.42, fire: 'brazier' },
        { key: 'props/brazier',      x: 415, y: 120,  face: 'south', scale: 0.42, fire: 'brazier' },
        { key: 'props/signpost',     x: 25,  y: 345,  face: 'south', scale: 0.88 },
      ],
    },
  ];

  // ---- 2. Clean Spacing Upgrades for Existing Hamlets ----------------------
  // Keeps existing Frostpeak Camp and Mirebog Watchpost at their exact map
  // coordinates while giving every building, furnace, stall and palisade fence
  // clean, collision-free walking lanes.
  const HAMLET_UPGRADES = {
    frostpeak_camp: {
      wallHalf: 540, wallHalfX: 540, wallHalfY: 450,
      campfire: { x: 10, y: 115, scale: 0.4 },
      buildings: [
        { key: 'props/minehead-frame',    x: -255, y: -235, face: 'south', scale: 1.08 },
        { key: 'props/smelting-furnace',  x: 245,  y: -245, face: 'south', scale: 1.06 },
        { key: 'props/town-smithy',       x: -355, y: 185,  face: 'east',  scale: 1.0 },
        { key: 'props/village-hut-slate', x: 355,  y: 185,  face: 'west',  scale: 0.92 },
      ],
      stalls: [
        { key: 'props/town-stall-goods', x: 0, y: -255, face: 'south' },
      ],
      benches: [
        { x: -105, y: 115, face: 'east' },
        { x: 125,  y: 115, face: 'west' },
      ],
      lamps: [
        { x: -165, y: 15 },  { x: 165, y: 15 },
        { x: -115, y: 275 }, { x: 115, y: 275 },
      ],
      extras: [
        { key: 'props/brazier',        x: 245,  y: -115, face: 'south', scale: 0.44, fire: 'brazier' },
        { key: 'props/brazier',        x: -255, y: -95,  face: 'south', scale: 0.42, fire: 'brazier' },
        { key: 'dungeons/mine_cart',   x: -95,  y: -65,  face: 'east',  scale: 1.0 },
        { key: 'dungeons/mine_cart',   x: 95,   y: -65,  face: 'south', scale: 1.0 },
        { key: 'dungeons/ore_heap',    x: -415, y: -95,  face: 'south', scale: 1.15 },
        { key: 'dungeons/ore_heap',    x: 415,  y: -95,  face: 'south', scale: 1.15 },
        { key: 'props/abandoned-cart', x: 155,  y: 325,  face: 'west',  scale: 0.85 },
        { key: 'props/signpost',       x: -15,  y: 345,  face: 'south', scale: 0.9 },
      ],
    },
    mirebog_watchpost: {
      wallHalf: 520, wallHalfX: 520, wallHalfY: 440,
      campfire: { x: 0, y: 85, scale: 0.38 },
      buildings: [
        { key: 'props/stilt-hut',         x: -235, y: -185, face: 'south', scale: 1.06 },
        { key: 'props/village-hut-slate', x: 225,  y: -195, face: 'south', scale: 0.96 },
        { key: 'props/watchtower',        x: -315, y: 175,  face: 'east',  scale: 0.88 },
      ],
      stalls: [
        { key: 'props/town-stall-cloth', x: 245, y: 155, face: 'west' },
      ],
      benches: [
        { x: -105, y: 85, face: 'east' },
      ],
      lamps: [
        { x: -145, y: 225 }, { x: 145, y: 225 },
      ],
      extras: [
        { key: 'props/harbor-pier', x: 0,    y: 345,  face: 'south', scale: 0.95, walkable: true },
        { key: 'props/wood-fence',  x: -340, y: -385, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: -205, y: -385, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: -70,  y: -385, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: 70,   y: -385, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: 205,  y: -385, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: 340,  y: -385, face: 'south', scale: 0.95 },
        { key: 'props/wood-fence',  x: -465, y: -235, face: 'east',  scale: 0.95 },
        { key: 'props/wood-fence',  x: -465, y: -95,  face: 'east',  scale: 0.95 },
        { key: 'props/wood-fence',  x: 465,  y: -235, face: 'west',  scale: 0.95 },
        { key: 'props/wood-fence',  x: 465,  y: -95,  face: 'west',  scale: 0.95 },
        { key: 'props/brazier',     x: -105, y: 285,  face: 'south', scale: 0.45, fire: 'brazier' },
        { key: 'props/brazier',     x: 105,  y: 285,  face: 'south', scale: 0.45, fire: 'brazier' },
        { key: 'props/brazier',     x: -395, y: -335, face: 'south', scale: 0.42, fire: 'brazier' },
        { key: 'props/brazier',     x: 445,  y: -355, face: 'south', scale: 0.42, fire: 'brazier' },
        { key: 'props/drying-rack', x: 315,  y: 285,  face: 'north', scale: 0.95 },
        { key: 'props/signpost',    x: 115,  y: 365,  face: 'south', scale: 0.88 },
      ],
    },
  };

  // ---- 3. Fenced Wheat & Herb Plots (registered into RS.FIELDS) ------------
  const FENCED_PLOTS = [
    {
      id: 'millbrook_wheat', name: 'Millbrook Wheat Plot',
      x: 10480, y: 4640, rx: 175, ry: 125, rot: 0.06, gate: 'east',
      border: 'fence', crop: 'wheat',
      trail: [[10920, 4580], [10680, 4635]]
    },
    {
      id: 'lumber_herb_plot', name: 'Lumber Herb Garden',
      x: 4540, y: 2780, rx: 140, ry: 100, rot: -0.08, gate: 'west',
      border: 'fence', crop: 'herb',
      trail: [[4220, 2680], [4390, 2765]]
    },
    {
      id: 'stilt_herb_plot', name: 'Stilt Coastal Herb Plot',
      x: 7860, y: 10220, rx: 135, ry: 95, rot: 0.08, gate: 'south',
      border: 'fence', crop: 'herb',
      trail: [[7860, 10440], [7860, 10325]]
    },
    {
      id: 'redrock_herb_plot', name: 'Redrock Supply Garden',
      x: 18340, y: 6040, rx: 130, ry: 90, rot: -0.1, gate: 'north',
      border: 'fence', crop: 'herb',
      trail: [[18500, 5780], [18360, 5940]]
    },
    {
      id: 'mirefen_herb_plot', name: 'Mirefen Marsh Herb Plot',
      x: 16420, y: 14060, rx: 140, ry: 100, rot: 0.05, gate: 'east',
      border: 'fence', crop: 'herb',
      trail: [[16820, 14120], [16575, 14070]]
    },
    {
      id: 'mirebog_herb_plot', name: 'Mirebog Apothecary Plot',
      x: 3820, y: 11380, rx: 125, ry: 88, rot: -0.12, gate: 'east',
      border: 'fence', crop: 'herb',
      trail: [[4080, 11440], [3955, 11395]]
    },
    {
      id: 'eastmarch_camp_plot', name: 'Eastmarch Camp Herb Patch',
      x: 20050, y: 8510, rx: 95, ry: 72, rot: 0.08, gate: 'west',
      border: 'fence', crop: 'herb'
    },
    {
      id: 'southroad_camp_plot', name: 'Southroad Camp Wheat Patch',
      x: 11170, y: 13440, rx: 98, ry: 74, rot: -0.06, gate: 'west',
      border: 'fence', crop: 'wheat'
    },
    {
      id: 'oldwood_camp_plot', name: 'Oldwood Camp Herb Patch',
      x: 4195, y: 6990, rx: 92, ry: 70, rot: 0.12, gate: 'west',
      border: 'fence', crop: 'herb'
    },
  ];

  // ---- 4. Frontier Roadside Wayfarer Camps ---------------------------------
  const WAYFARER_CAMPS = [
    {
      id: 'eastmarch_camp',
      name: 'Eastmarch Wayfarer Camp',
      x: 19800, y: 8500,
      rot: 0,
      trail: [[19790, 7984], [19795, 8260], [19800, 8410]],
      stallKey: 'props/town-stall-goods',
      stallDx: -115, stallDy: -95, stallFace: 'south',
      cartDx: 95, cartDy: -105, cartRot: 0.35,
      woodpileDx: -145, woodpileDy: 75,
      signDx: 15, signDy: -165,
      lampDx: -45, lampDy: -135,
    },
    {
      id: 'southroad_camp',
      name: 'Southroad Wayfarer Camp',
      x: 10920, y: 13400,
      rot: 0,
      trail: [[10586, 13353], [10750, 13375], [10845, 13395]],
      stallKey: 'props/town-stall-produce',
      stallDx: 10, stallDy: -125, stallFace: 'south',
      cartDx: -125, cartDy: 85, cartRot: -0.4,
      woodpileDx: 115, woodpileDy: 95,
      signDx: -135, signDy: -75,
      lampDx: 85, lampDy: -85,
    },
    {
      id: 'oldwood_camp',
      name: 'Oldwood Wayfarer Camp',
      x: 3950, y: 6950,
      rot: 0,
      trail: [[3608, 6562], [3770, 6740], [3890, 6880]],
      stallKey: 'props/town-stall-cloth',
      stallDx: 105, stallDy: -110, stallFace: 'south',
      cartDx: -125, cartDy: -95, cartRot: 0.55,
      woodpileDx: -135, woodpileDy: 90,
      dryingRackDx: 115, dryingRackDy: 105,
      signDx: -115, signDy: -165,
      lampDx: 55, lampDy: -135,
    },
  ];

  // ---- 5. Village Outskirts Upgrades (woodpiles, piers, smelting yards) ----
  const VILLAGE_OUTSKIRTS = [
    {
      villageId: 'lumber',
      woodpiles: [
        { x: 3120, y: 1620, rot: 0.12 },
        { x: 2960, y: 3340, rot: -0.25 },
      ],
      campfires: [
        { x: 3160, y: 3340, safeR: 120 },
      ],
      props: [
        { key: 'props/abandoned-cart', x: 3280, y: 1640, scale: 0.85, rot: 0.2, hw: 44, hd: 26 },
        { key: 'props/hay-bale',       x: 4380, y: 2640, scale: 0.85, rot: 0, r: 22 },
      ],
    },
    {
      villageId: 'stilt',
      woodpiles: [
        { x: 6460, y: 11590, rot: 0.18 },
      ],
      campfires: [
        { x: 6260, y: 11580, safeR: 118 },
      ],
      piers: [
        { x: 6040, y: 11320, rot: Math.PI / 2, scale: 0.92 },
      ],
      props: [
        { key: 'props/docked-boat', x: 5980, y: 11485, scale: 0.85, rot: 0, hw: 108, hd: 34 },
        { key: 'props/drying-rack', x: 6160, y: 11260, scale: 0.95, rot: Math.PI / 2, hw: 26, hd: 58 },
      ],
    },
    {
      villageId: 'millbrook',
      woodpiles: [
        { x: 10880, y: 4180, rot: -0.15 },
      ],
      piers: [
        { x: 11220, y: 5025, rot: 0, scale: 0.92 },
      ],
      props: [
        { key: 'landmarks/windmill', x: 10680, y: 4280, scale: 0.95, rot: 0.45, r: 78 },
        { key: 'props/docked-boat',  x: 11350, y: 5075, scale: 0.82, rot: Math.PI / 2, hw: 34, hd: 108 },
        { key: 'props/drying-rack',  x: 11065, y: 4960, scale: 0.92, rot: 0, hw: 58, hd: 26 },
      ],
    },
    {
      villageId: 'redrock_outpost',
      woodpiles: [
        { x: 18120, y: 5220, rot: 0.25 },
      ],
      props: [
        { key: 'props/smelting-furnace', x: 18120, y: 5440, scale: 1.0, rot: -Math.PI / 2, hw: 74, hd: 84 },
        { key: 'dungeons/ore_heap',      x: 18020, y: 5615, scale: 1.1, rot: 0, r: 34 },
        { key: 'dungeons/mine_cart',     x: 18265, y: 5520, scale: 1.0, rot: 0.3, hw: 34, hd: 24 },
      ],
      braziers: [
        { x: 18230, y: 5360, scale: 0.42 },
      ],
    },
    {
      villageId: 'frostpeak_camp',
      woodpiles: [
        { x: 17840, y: 1040, rot: -0.2 },
      ],
      props: [
        { key: 'props/smelting-furnace', x: 17860, y: 1260, scale: 1.02, rot: Math.PI / 2, hw: 74, hd: 84 },
        { key: 'dungeons/ore_heap',      x: 18015, y: 1220, scale: 1.12, rot: 0, r: 34 },
        { key: 'dungeons/mine_cart',     x: 17735, y: 1415, scale: 1.0, rot: -0.2, hw: 34, hd: 24 },
        { key: 'props/wood-fence',       x: 17880, y: 1505, scale: 0.9, rot: 0, hw: 56, hd: 12 },
        { key: 'props/wood-fence',       x: 18015, y: 1505, scale: 0.9, rot: 0, hw: 56, hd: 12 },
      ],
      braziers: [
        { x: 17745, y: 1185, scale: 0.42 },
      ],
    },
    {
      villageId: 'mirefen_landing',
      woodpiles: [
        { x: 16660, y: 14560, rot: 0.14 },
      ],
      props: [
        { key: 'props/abandoned-cart', x: 16825, y: 14565, scale: 0.82, rot: -0.25, hw: 44, hd: 26 },
      ],
    },
    {
      villageId: 'mirebog_watchpost',
      woodpiles: [
        { x: 4160, y: 11880, rot: -0.22 },
      ],
      piers: [
        { x: 4550, y: 12060, rot: 0, scale: 0.90 },
      ],
      props: [
        { key: 'props/docked-boat', x: 4695, y: 12115, scale: 0.82, rot: Math.PI / 2, hw: 34, hd: 108 },
      ],
    },
  ];

  // ---- 6. Curated Nearby Gathering Nodes -----------------------------------
  const GATHER_CLUSTERS = [
    // Lumber Village outskirts
    { type: 'wood', x: 2640, y: 2150, tier: 1 },
    { type: 'wood', x: 2680, y: 2850, tier: 2 },
    { type: 'wood', x: 4320, y: 1860, tier: 2 },
    { type: 'herb', x: 4340, y: 2960, tier: 1 },
    { type: 'herb', x: 4740, y: 2940, tier: 1 },
    // Stilt Village outskirts
    { type: 'fish', x: 6140, y: 10520, tier: 1 },
    { type: 'fish', x: 6080, y: 11080, tier: 2 },
    { type: 'herb', x: 7660, y: 11840, tier: 1 },
    { type: 'herb', x: 8010, y: 11800, tier: 2 },
    { type: 'wood', x: 7660, y: 10220, tier: 2 },
    // Millbrook outskirts
    { type: 'fish', x: 11020, y: 5080, tier: 1 },
    { type: 'fish', x: 11460, y: 5060, tier: 2 },
    { type: 'wood', x: 10760, y: 4080, tier: 1 },
    { type: 'wood', x: 11640, y: 4120, tier: 2 },
    { type: 'herb', x: 10300, y: 4860, tier: 1 },
    { type: 'herb', x: 10680, y: 4880, tier: 2 },
    // Redrock Outpost outskirts
    { type: 'ore',  x: 17940, y: 5260, tier: 2 },
    { type: 'ore',  x: 17920, y: 5720, tier: 3 },
    { type: 'ore',  x: 19160, y: 5980, tier: 2 },
    { type: 'wood', x: 19120, y: 4940, tier: 2 },
    { type: 'herb', x: 18180, y: 6180, tier: 2 },
    // Frostpeak Camp outskirts
    { type: 'ore',  x: 18120, y: 1040, tier: 2 },
    { type: 'ore',  x: 18160, y: 1520, tier: 3 },
    { type: 'ore',  x: 16580, y: 1120, tier: 2 },
    { type: 'wood', x: 16620, y: 1680, tier: 2 },
    // Mirefen Landing outskirts
    { type: 'fish', x: 17720, y: 14020, tier: 1 },
    { type: 'fish', x: 17740, y: 14420, tier: 2 },
    { type: 'fish', x: 17620, y: 14720, tier: 3 },
    { type: 'herb', x: 16220, y: 13960, tier: 2 },
    { type: 'herb', x: 16260, y: 14260, tier: 2 },
    { type: 'wood', x: 16680, y: 13640, tier: 2 },
    // Mirebog Watchpost outskirts
    { type: 'herb', x: 3640, y: 11280, tier: 2 },
    { type: 'herb', x: 3680, y: 11580, tier: 2 },
    { type: 'fish', x: 4420, y: 12160, tier: 2 },
    // Roadside Wayfarer Camps
    { type: 'wood', x: 19540, y: 8620, tier: 2 },
    { type: 'herb', x: 20220, y: 8580, tier: 2 },
    { type: 'ore',  x: 19980, y: 8280, tier: 2 },
    { type: 'wood', x: 10720, y: 13640, tier: 1 },
    { type: 'herb', x: 11320, y: 13560, tier: 1 },
    { type: 'wood', x: 3720, y: 7160, tier: 1 },
    { type: 'herb', x: 4360, y: 7060, tier: 1 },
  ];

  // ---- Register new specs & hamlet upgrades at load time -------------------
  const EXTRA_TRAILS = [];
  for (let i = 0; i < WAYFARER_CAMPS.length; i++) {
    if (WAYFARER_CAMPS[i].trail) EXTRA_TRAILS.push(WAYFARER_CAMPS[i].trail);
  }

  function registerSpecs() {
    RS.VILLAGES = RS.VILLAGES || [];
    for (let i = 0; i < RS.VILLAGES.length; i++) {
      const up = HAMLET_UPGRADES[RS.VILLAGES[i].id];
      if (up) Object.assign(RS.VILLAGES[i], up);
    }
    for (let i = 0; i < NEW_VILLAGES.length; i++) {
      const nv = NEW_VILLAGES[i];
      if (!RS.VILLAGES.some(function (v) { return v.id === nv.id; })) {
        RS.VILLAGES.push(nv);
      }
    }
    RS.FIELDS = RS.FIELDS || [];
    for (let i = 0; i < FENCED_PLOTS.length; i++) {
      const fp = FENCED_PLOTS[i];
      if (!RS.FIELDS.some(function (f) { return f.id === fp.id; })) {
        RS.FIELDS.push(fp);
      }
    }
  }
  registerSpecs();

  // ---- Collision-safe placement helpers ------------------------------------
  function collidersOverlap(a, b, pad) {
    const p = pad || 0;
    const aCircle = a.r !== undefined;
    const bCircle = b.r !== undefined;
    if (aCircle && bCircle) {
      const dx = a.x - b.x, dy = a.y - b.y;
      const rr = a.r + b.r + p;
      return (dx * dx + dy * dy) < rr * rr;
    }
    if (!aCircle && !bCircle) {
      const ahw = (a.w || 0) * 0.5, ahh = (a.h || 0) * 0.5;
      const bhw = (b.w || 0) * 0.5, bhh = (b.h || 0) * 0.5;
      return Math.abs(a.x - b.x) < (ahw + bhw + p) && Math.abs(a.y - b.y) < (ahh + bhh + p);
    }
    const c = aCircle ? a : b;
    const box = aCircle ? b : a;
    const hw = (box.w || 0) * 0.5, hh = (box.h || 0) * 0.5;
    const cx = Math.max(box.x - hw, Math.min(c.x, box.x + hw));
    const cy = Math.max(box.y - hh, Math.min(c.y, box.y + hh));
    const dx = c.x - cx, dy = c.y - cy;
    const rr = c.r + p;
    return (dx * dx + dy * dy) < rr * rr;
  }

  function canPlaceCollider(world, cand, pad) {
    const p = pad !== undefined ? pad : 6;
    const br = cand.r !== undefined ? cand.r : (cand.br || Math.hypot(cand.w || 0, cand.h || 0) * 0.5);
    const near = world.nearColliders ? world.nearColliders(cand.x, cand.y, br + 260 + p) : (world.colliders || []);
    for (let i = 0; i < near.length; i++) {
      if (collidersOverlap(cand, near[i], p)) return false;
    }
    return true;
  }

  function safeAddPropWithCollider(world, key, x, y, scale, opts, cand, pad) {
    if (cand && !canPlaceCollider(world, cand, pad)) return false;
    world._addProp(key, x, y, scale, opts || {});
    if (cand) world._addCollider(cand);
    return true;
  }

  function buildWoodpile(world, x, y, rot) {
    const cs = Math.cos(rot || 0), sn = Math.sin(rot || 0);
    const cand = { x: x, y: y, r: 44 };
    if (!canPlaceCollider(world, cand, 8)) return false;
    const offsets = [
      { lx: -16, ly: -12, sc: 0.72, dr: 0.06 },
      { lx: 12,  ly: 14,  sc: 0.70, dr: -0.08 },
      { lx: 0,   ly: 2,   sc: 0.64, dr: 0.14 },
    ];
    for (let i = 0; i < offsets.length; i++) {
      const o = offsets[i];
      const wx = x + o.lx * cs - o.ly * sn;
      const wy = y + o.lx * sn + o.ly * cs;
      world._addProp('props/fallen-log', wx, wy, o.sc, {
        rot: (rot || 0) + o.dr,
        shadow: { rx: 42 * o.sc, ry: 12 * o.sc, ox: 2, oy: 4, alpha: 0.28 },
      });
    }
    world._addCollider(cand);
    return true;
  }

  function buildFencedPlot(world, f) {
    const rx = f.rx, ry = f.ry, rot = f.rot || 0;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const gate = f.gate || 'west';
    let gx = 0, gy = 0;
    if (gate === 'west') gx = -rx;
    else if (gate === 'east') gx = rx;
    else if (gate === 'north') gy = -ry;
    else if (gate === 'south') gy = ry;
    const toW = function (lx, ly) {
      return { x: f.x + lx * cs - ly * sn, y: f.y + lx * sn + ly * cs };
    };
    const FENCE_SPAN = 114;
    // Redrock Supply Garden: a deliberate second southwest field gateway gives
    // the garden a second walkable direction - a short forage detour toward
    // the nearby Ranarr patch and a retreat line if chased. Only the exact
    // intended southwest fence segment is omitted; every other fence side, the
    // existing north opening and the southeast block stay untouched.
    const extraOpenings = f.id === 'redrock_herb_plot'
      ? [{ x: -65, y: ry, r: 62 }]
      : [];
    function addFenceSide(sx, sy, dx, dy, len, sideRot, hasGate) {
      const n = Math.max(1, Math.round(len / FENCE_SPAN));
      const step = len / n;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) * step;
        const lx = sx + dx * t, ly = sy + dy * t;
        if (hasGate) {
          const ddx = lx - gx, ddy = ly - gy;
          if (ddx * ddx + ddy * ddy < 86 * 86) continue;
        }
        let skip = false;
        for (let g = 0; g < extraOpenings.length && !skip; g++) {
          const odx = lx - extraOpenings[g].x, ody = ly - extraOpenings[g].y;
          if (odx * odx + ody * ody < extraOpenings[g].r * extraOpenings[g].r) skip = true;
        }
        if (skip) continue;
        const wp = toW(lx, ly);
        const fcs = Math.abs(Math.cos(sideRot)), fsn = Math.abs(Math.sin(sideRot));
        const hw = 48 * fcs + 11 * fsn;
        const hd = 48 * fsn + 11 * fcs;
        const cand = { x: wp.x, y: wp.y, w: hw * 2, h: hd * 2, br: Math.hypot(hw * 2, hd * 2) / 2 };
        if (!canPlaceCollider(world, cand, 3)) continue;
        world._addProp('props/wood-fence', wp.x, wp.y, 0.86, {
          rot: sideRot,
          shadow: { rx: 48, ry: 11, ox: 2, oy: 4, alpha: 0.26 },
        });
        world._addCollider(cand);
      }
    }
    addFenceSide(-rx, -ry, 1, 0, rx * 2, rot, gate === 'north' || gate === 'south');
    addFenceSide(-rx,  ry, 1, 0, rx * 2, rot, gate === 'north' || gate === 'south');
    addFenceSide( rx, -ry, 0, 1, ry * 2, rot + Math.PI / 2, gate === 'east' || gate === 'west');
    addFenceSide(-rx, -ry, 0, 1, ry * 2, rot + Math.PI / 2, gate === 'east' || gate === 'west');
    if (extraOpenings.length) {
      // Modest native gateway marker beside the new southwest opening, set
      // well clear of the lane so it never obstructs the route.
      const mp = toW(-108, ry + 18);
      safeAddPropWithCollider(world, 'props/town-lamppost', mp.x, mp.y, 1.0, {
        rot: 0,
        shadow: { rx: 16, ry: 9, ox: 2, oy: 4, alpha: 0.26 },
      }, { x: mp.x, y: mp.y, r: 12 }, 6);
    }
  }

  function faceToRot(face) {
    switch (face) {
      case 'north': return Math.PI;
      case 'east':  return -Math.PI / 2;
      case 'west':  return Math.PI / 2;
      default:      return 0;
    }
  }

  function buildWayfarerCamp(world, camp) {
    const cx = camp.x, cy = camp.y;
    if (canPlaceCollider(world, { x: cx, y: cy, r: 34 }, 8) && world._addFire) {
      world._addFire('props/campfire-stone-ring', cx, cy, 0.48, 'campfire', 1.0, {
        smoke: true, safeR: 132, glowMul: 1.35,
      });
    }
    const benches = [
      { dx: -82, dy: 12, face: 'east' },
      { dx: 82,  dy: 12, face: 'west' },
    ];
    for (let i = 0; i < benches.length; i++) {
      const b = benches[i];
      const rot = faceToRot(b.face);
      const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
      const bScale = 1.2 * 0.48, bFit = bScale / 1.05;
      const hw = (46 * cs + 18 * sn) * bFit, hd = (46 * sn + 18 * cs) * bFit;
      safeAddPropWithCollider(world, 'props/town-bench', cx + b.dx, cy + b.dy, bScale, {
        rot: rot,
        shadow: { rx: 38 * bFit, ry: 12 * bFit, ox: 2, oy: 4, alpha: 0.28 },
      }, { x: cx + b.dx, y: cy + b.dy, w: hw * 2, h: hd * 2, br: Math.hypot(hw * 2, hd * 2) / 2 }, 6);
    }
    if (camp.stallKey) {
      const rot = faceToRot(camp.stallFace || 'south');
      const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
      const hw = 74 * cs + 52 * sn, hd = 74 * sn + 52 * cs;
      safeAddPropWithCollider(world, camp.stallKey, cx + camp.stallDx, cy + camp.stallDy, 1.12, {
        rot: rot,
        shadow: { rx: 60, ry: 16, ox: 2, oy: 5, alpha: 0.3 },
      }, { x: cx + camp.stallDx, y: cy + camp.stallDy, w: hw * 2, h: hd * 2, br: Math.hypot(hw * 2, hd * 2) / 2 }, 8);
    }
    if (camp.cartDx !== undefined) {
      const rot = camp.cartRot || 0;
      const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
      const hw = 42 * cs + 24 * sn, hd = 42 * sn + 24 * cs;
      safeAddPropWithCollider(world, 'props/abandoned-cart', cx + camp.cartDx, cy + camp.cartDy, 0.86, {
        rot: rot,
        shadow: { rx: 66, ry: 18, ox: 3, oy: 5, alpha: 0.3 },
      }, { x: cx + camp.cartDx, y: cy + camp.cartDy, w: hw * 2, h: hd * 2, br: Math.hypot(hw * 2, hd * 2) / 2 }, 8);
    }
    if (camp.dryingRackDx !== undefined) {
      safeAddPropWithCollider(world, 'props/drying-rack', cx + camp.dryingRackDx, cy + camp.dryingRackDy, 0.94, {
        rot: 0,
        shadow: { rx: 46, ry: 14, ox: 2, oy: 4, alpha: 0.28 },
      }, { x: cx + camp.dryingRackDx, y: cy + camp.dryingRackDy, w: 112, h: 48, br: 62 }, 8);
    }
    if (camp.woodpileDx !== undefined) {
      buildWoodpile(world, cx + camp.woodpileDx, cy + camp.woodpileDy, 0.22);
    }
    if (camp.signDx !== undefined) {
      safeAddPropWithCollider(world, 'props/signpost', cx + camp.signDx, cy + camp.signDy, 0.92, {
        rot: 0,
        shadow: { rx: 18, ry: 8, ox: 2, oy: 4, alpha: 0.26 },
      }, { x: cx + camp.signDx, y: cy + camp.signDy, r: 16 }, 6);
    }
    if (camp.lampDx !== undefined) {
      const lx = cx + camp.lampDx, ly = cy + camp.lampDy;
      if (safeAddPropWithCollider(world, 'props/town-lamppost', lx, ly, 1.1, {
        rot: 0,
        shadow: { rx: 16, ry: 9, ox: 2, oy: 4, alpha: 0.26 },
      }, { x: lx, y: ly, r: 12 }, 6)) {
        if (world.townLights) {
          world.townLights.push({
            x: lx, y: ly, h: 110, r: 105, color: '#ffd98a', kind: 'lantern', ph: (cx + cy) * 0.01,
          });
        }
      }
    }
  }

  function build(world, seed) {
    for (let i = 0; i < FENCED_PLOTS.length; i++) {
      buildFencedPlot(world, FENCED_PLOTS[i]);
    }

    for (let i = 0; i < VILLAGE_OUTSKIRTS.length; i++) {
      const out = VILLAGE_OUTSKIRTS[i];
      const wps = out.woodpiles || [];
      for (let j = 0; j < wps.length; j++) {
        buildWoodpile(world, wps[j].x, wps[j].y, wps[j].rot || 0);
      }
      const cfs = out.campfires || [];
      for (let j = 0; j < cfs.length; j++) {
        const cf = cfs[j];
        if (canPlaceCollider(world, { x: cf.x, y: cf.y, r: 34 }, 8) && world._addFire) {
          world._addFire('props/campfire-stone-ring', cf.x, cf.y, cf.scale || 0.44, 'campfire', 1.0, {
            smoke: true, safeR: cf.safeR || 120,
          });
        }
      }
      const brs = out.braziers || [];
      for (let j = 0; j < brs.length; j++) {
        const br = brs[j];
        if (canPlaceCollider(world, { x: br.x, y: br.y, r: 22 }, 6) && world._addFire) {
          world._addFire('props/brazier', br.x, br.y, br.scale || 0.42, 'brazier');
        }
      }
      const piers = out.piers || [];
      for (let j = 0; j < piers.length; j++) {
        const p = piers[j];
        world._addProp('props/harbor-pier', p.x, p.y, p.scale || 0.92, {
          rot: p.rot || 0,
          shadow: null,
        });
      }
      const props = out.props || [];
      for (let j = 0; j < props.length; j++) {
        const pr = props[j];
        let cand = null;
        if (pr.r !== undefined) {
          cand = { x: pr.x, y: pr.y, r: pr.r };
        } else if (pr.hw !== undefined && pr.hd !== undefined) {
          cand = { x: pr.x, y: pr.y, w: pr.hw * 2, h: pr.hd * 2, br: Math.hypot(pr.hw * 2, pr.hd * 2) / 2 };
        }
        safeAddPropWithCollider(world, pr.key, pr.x, pr.y, pr.scale || 1.0, {
          rot: pr.rot || 0,
          shadow: { rx: 85 * (pr.scale || 1), ry: 20 * (pr.scale || 1), ox: 3, oy: 6, alpha: 0.3 },
        }, cand, 8);
      }
    }

    for (let i = 0; i < WAYFARER_CAMPS.length; i++) {
      buildWayfarerCamp(world, WAYFARER_CAMPS[i]);
    }
  }

  function seedGatherNodes(world, addFn, spotOkFn) {
    if (!addFn || !spotOkFn) return 0;
    let placed = 0;
    for (let i = 0; i < GATHER_CLUSTERS.length; i++) {
      const g = GATHER_CLUSTERS[i];
      const opts = { pad: 10, gap: 82, spawnPad: 150 };
      let ok = false;
      if (spotOkFn(g.x, g.y, g.type, opts)) {
        addFn(g.type, g.x, g.y, g.tier || 1);
        placed++;
        ok = true;
      } else {
        for (let r = 36; r <= 180 && !ok; r += 36) {
          for (let a = 0; a < 8 && !ok; a++) {
            const ang = (a / 8) * Math.PI * 2;
            const nx = Math.round(g.x + Math.cos(ang) * r);
            const ny = Math.round(g.y + Math.sin(ang) * r);
            if (spotOkFn(nx, ny, g.type, opts)) {
              addFn(g.type, nx, ny, g.tier || 1);
              placed++;
              ok = true;
            }
          }
        }
      }
    }
    return placed;
  }

  RS.WorldVillages = {
    NEW_VILLAGES: NEW_VILLAGES,
    HAMLET_UPGRADES: HAMLET_UPGRADES,
    FENCED_PLOTS: FENCED_PLOTS,
    WAYFARER_CAMPS: WAYFARER_CAMPS,
    VILLAGE_OUTSKIRTS: VILLAGE_OUTSKIRTS,
    GATHER_CLUSTERS: GATHER_CLUSTERS,
    EXTRA_TRAILS: EXTRA_TRAILS,
    registerSpecs: registerSpecs,
    build: build,
    seedGatherNodes: seedGatherNodes,
  };
})();

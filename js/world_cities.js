// Raidscape — Major Cities & Haven Crossing Architectural Layouts
// Elevates Haven Crossing (central four-way crossroads hub) and all major
// cities (Highstone Keep, Port Silverwater, Crossroads Abbey & Wizard's
// Enclave, Lumber Village, Stilt Village) with distinct OSRS-style plazas,
// market districts, fortified gatehouses, harbor quays/piers, raised citadel
// & arcane stone terraces, 3D guild banner standards, courtyard braziers,
// and wide, zero-overlap player walkways.
(function () {
  const RS = window.RS = window.RS || {};

  function faceRot(face) {
    switch (face) {
      case 'north': return Math.PI;
      case 'east': return -Math.PI / 2;
      case 'west': return Math.PI / 2;
      default: return 0;
    }
  }

  function hash2(x, z, salt) {
    let h = Math.imul((x | 0) ^ (salt | 0), 374761393) ^ Math.imul(z | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // ---- Haven Crossing: Central Four-Way Crossroads Hub (11900, 8000) ----
  // Unwalled, open-plan fantasy crossroads sanctuary right around RS.SPAWN.
  // Preserves wide N/S/E/W cobbled highways (width >= 220px) and keeps the
  // central spawn clearing (0,0) and existing campfire (-152, -80) completely
  // clear while framing four distinct corner quarters:
  //   NW: Wayfarer's Hearth Tavern     NE: Haven Crossing Forge & Smithy
  //   SW: Crossroads Merchant Bazaar   SE: Crossing Guardhouse & Post
  const HAVEN_CROSSING = {
    id: 'haven_crossing',
    name: 'Haven Crossing',
    kicker: 'THE HEARTLAND CROSSROADS',
    x: (RS.SPAWN && RS.SPAWN.x) || 11900,
    y: (RS.SPAWN && RS.SPAWN.y) || 8000,
    padR: 720,
    theme: { primary: '#b93b2e', secondary: '#e8b84b', trim: '#ffd97d' },
    paving: { halfX: 520, halfY: 470, cornerR: 110, cell: 40 },
    avenues: [
      { dir: 'north', cx: 0, half: 96, from: -660, to: -470 },
      { dir: 'south', cx: 0, half: 96, from: 470, to: 660 },
      { dir: 'west',  cy: 0, half: 96, from: -680, to: -520 },
      { dir: 'east',  cy: 0, half: 96, from: 520, to: 680 },
    ],
    centerRing: { rInner: 135, rOuter: 158, color: '#d8ccb0', rim: '#9c927a' },
    buildings: [
      { key: 'props/town-inn-saw',    x: -355, y: -345, face: 'south' },
      { key: 'props/town-smithy',     x: 395,  y: -365, face: 'south' },
      { key: 'props/town-guardhouse', x: 395,  y: 365,  face: 'north' },
    ],
    stalls: [
      { key: 'props/town-stall-produce', x: -410, y: 235, face: 'east' },
      { key: 'props/town-stall-goods',   x: -410, y: 415, face: 'east' },
      { key: 'props/town-stall-cloth',   x: -245, y: 420, face: 'north' },
    ],
    benches: [
      { x: -195, y: -145, face: 'south' },
      { x: 215,  y: -145, face: 'south' },
      { x: -185, y: 165,  face: 'north' },
      { x: 185,  y: 165,  face: 'north' },
    ],
    lamps: [
      { x: -125, y: -245 }, { x: 125, y: -245 },
      { x: -125, y: 195 },  { x: 125, y: 195 },
      { x: -295, y: -125 }, { x: 295, y: -125 },
      { x: -275, y: 125 },  { x: 275, y: 125 },
    ],
    braziers: [
      { x: -135, y: -535 }, { x: 135, y: -535 },
      { x: -135, y: 535 },  { x: 135, y: 535 },
      { x: -575, y: -140 }, { x: -575, y: 140 },
      { x: 575,  y: -140 }, { x: 575,  y: 140 },
    ],
    banners: [
      { x: -140, y: -455, rot: 0 },
      { x: 140,  y: -455, rot: 0 },
      { x: -140, y: 455,  rot: Math.PI },
      { x: 140,  y: 455,  rot: Math.PI },
      { x: -515, y: -145, rot: Math.PI / 2 },
      { x: -515, y: 145,  rot: Math.PI / 2 },
      { x: 515,  y: -145, rot: -Math.PI / 2 },
      { x: 515,  y: 145,  rot: -Math.PI / 2 },
    ],
    extras: [
      { key: 'props/signpost',       x: -135, y: 315,  face: 'south', scale: 0.9 },
      { key: 'props/abandoned-cart', x: -530, y: 235,  face: 'east',  scale: 0.85 },
      { key: 'props/trough',         x: 635,  y: -270, face: 'west',  scale: 0.85 },
      { key: 'props/hay-bale',       x: -645, y: -270, face: 'south', scale: 0.85 },
    ],
  };

  // ---- Major City Architectural Upgrades (applied to RS.VILLAGES) ----
  // Every building, stall, bench, lamp, banner, brazier, and extra is verified
  // for zero collider overlaps and wide unobstructed player walkways.
  const CITY_SPECS = {
    // 1. HIGHSTONE KEEP — The Northern Citadel
    highstone: {
      desc: 'Fortified highland citadel of battlements, banners and dressed stone — raised Citadel Terrace beneath the inner Castle Keep, grand portcullis gatehouse, Royal Parade Avenue, market plaza, smithy row and garrison barracks.',
      wallHalf: 880, wallHalfX: 880, wallHalfY: 820,
      paving: { halfX: 560, halfY: 460, cornerR: 110, cell: 38 },
      extraTowers: [
        // West bastion pushed outboard of the wall face: at x -880 its r79
        // collider reached x -801 and pinched the west street to a 25u seam
        // against the smithy row, sealing the alley between the gates (P-w12).
        { x: -925, y: 0, corner: 'W' },
        { x: 880,  y: 0, corner: 'E' },
      ],
      gates: [
        { dir: 'south', cx: 0, half: 124, gatehouse: true },
        { dir: 'north', cx: 0, half: 104 },
      ],
      fountain: { key: 'props/landmark-fountain', x: 0, y: 55 },
      campfire: { x: 185, y: 205, scale: 0.4 },
      buildings: [
        { key: 'props/castle-keep',       x: 0,    y: -515, face: 'south', scale: 1.0 },
        // Smithy row stood 50u west (x -610), leaving only a 51u seam between
        // it and the west curtain wall — too tight for the r25 walkability
        // bar. Row shifted east; buildings stay solid, alley is now ~101u.
        { key: 'props/town-smithy',       x: -560, y: -195, face: 'east' },
        { key: 'props/town-smithy',       x: -560, y: 225,  face: 'east' },
        { key: 'props/town-guardhouse',   x: 610,  y: -215, face: 'west' },
        { key: 'props/town-guardhouse',   x: 610,  y: 205,  face: 'west' },
        { key: 'props/town-inn-saw',      x: -480, y: 585,  face: 'north' },
        { key: 'props/village-hut-red',   x: 480,  y: 585,  face: 'north' },
        // Slate hut shifted east so the widened west street stays clear of it.
        { key: 'props/village-hut-slate', x: -500, y: -585, face: 'south' },
        { key: 'props/village-hut-red',   x: 575,  y: -585, face: 'south' },
      ],
      stalls: [
        // Produce stall stood at x -290: only a 52u seam to the market locker
        // left a 2u r25 centre span and 0u buffered r30 span at y 3055 —
        // technically passable but not a comfortable wide-body corridor.
        // Shifted 24u west (x -314); gap is now 76u with a 26u r25 span.
        { key: 'props/town-stall-produce', x: -314, y: -95, face: 'east' },
        { key: 'props/town-stall-goods',   x: -290, y: 115, face: 'east' },
        { key: 'props/town-stall-cloth',   x: 290,  y: -95, face: 'west' },
        { key: 'props/town-stall-produce', x: 290,  y: 115, face: 'west' },
      ],
      benches: [
        { x: -135, y: 235,  face: 'north' },
        { x: 115,  y: 235,  face: 'north' },
        { x: -175, y: 55,   face: 'east' },
        { x: 175,  y: 55,   face: 'west' },
        { x: -145, y: -205, face: 'south' },
        { x: 145,  y: -205, face: 'south' },
      ],
      lamps: [
        { x: -380, y: -320 }, { x: 380, y: -320 },
        { x: -380, y: 340 },  { x: 380, y: 340 },
        { x: -155, y: -135 }, { x: 155, y: -135 },
        { x: -155, y: 365 },  { x: 155, y: 365 },
      ],
      extras: [
        { key: 'props/castle-gatehouse', x: 0, y: 820, face: 'south', scale: 1.0, gatehouse: true },
        { key: 'props/signpost',         x: -165, y: 605, face: 'south', scale: 0.9 },
        { key: 'props/trough',           x: -350, y: 395, face: 'east',  scale: 0.85 },
        { key: 'props/abandoned-cart',   x: 415,  y: 395, face: 'west',  scale: 0.85 },
      ],
      cityMeta: {
        bannerColors: { primary: '#a83228', secondary: '#f0b84c', trim: '#ffe494' },
        terraces: [
          { x: 0, y: -495, halfX: 295, halfY: 225, height: 10, color: '#cbc2ad', rim: '#8f8672', stairsDir: 'south', stairsHalf: 110 },
        ],
        promenades: [
          { x0: -480, y0: -52, x1: 480, y1: 52 },
        ],
        banners: [
          { x: -165, y: 690,  rot: Math.PI },
          { x: 165,  y: 690,  rot: Math.PI },
          { x: -170, y: -255, rot: 0 },
          { x: 170,  y: -255, rot: 0 },
          // Standards moved 60u south of the hut line: at y -420 their posts
          // sat inside the 56u hut/smithy street band and split it into
          // sub-radius detours.
          { x: -315, y: -360, rot: Math.PI / 2 },
          { x: 315,  y: -360, rot: -Math.PI / 2 },
          // Gate-approach standards stand clear of the north-gate walking
          // lanes: the ±145 pair pinched the gate corridor against the Keep
          // and sealed both lateral walk-arounds (P109 owner report).
          { x: -300, y: -735, rot: 0 },
          { x: 300,  y: -735, rot: 0 },
        ],
        braziers: [
          { x: -140, y: -265 }, { x: 140, y: -265 },
          { x: -145, y: 475 },  { x: 145, y: 475 },
          { x: -355, y: 10 },   { x: 390, y: 10 },
        ],
      },
    },

    // 2. PORT SILVERWATER — The Harbor Quay
    silverwater: {
      desc: 'Grand lakeside harbor city — continuous stone seawall quays, three timber piers with moored merchant boats, waterfront warehouses, bustling fish & spice market promenade and a towering coastal lighthouse.',
      wallHalf: 860, wallHalfX: 860, wallHalfY: 520,
      openSides: ['south'],
      paving: { halfX: 540, halfY: 330, cornerR: 85, cell: 38 },
      gates: [
        { dir: 'north', cx: 0, half: 118 },
      ],
      fountain: { key: 'props/town-well', x: 0, y: -155 },
      campfire: { x: 120, y: -155, scale: 0.38 },
      buildings: [
        { key: 'props/town-inn-fish',      x: -365, y: -295, face: 'south' },
        { key: 'props/town-smithy',        x: 365,  y: -295, face: 'south' },
        { key: 'props/harbor-warehouse',   x: -235, y: 325,  face: 'south', scale: 1.0 },
        { key: 'props/harbor-warehouse',   x: 205,  y: 325,  face: 'south', scale: 1.0 },
        { key: 'props/harbor-lighthouse',  x: 645,  y: 410,  face: 'south', scale: 1.0, beacon: true },
        // Face the huts into the market. Their 135-unit half-width leaves
        // 133 units beside the stalls and 72 beside the curtain walls.
        { key: 'props/village-hut-slate',  x: -600, y: 80,   face: 'east' },
        { key: 'props/village-hut-thatch', x: 600,  y: 80,   face: 'west' },
      ],
      stalls: [
        { key: 'props/town-stall-fish',    x: -255, y: 12, face: 'south' },
        { key: 'props/town-stall-fish',    x: -85,  y: 12, face: 'south' },
        { key: 'props/town-stall-produce', x: 85,   y: 12, face: 'south' },
        { key: 'props/town-stall-goods',   x: 255,  y: 12, face: 'south' },
      ],
      benches: [
        { x: -145, y: -70, face: 'north' },
        { x: 120,  y: -70, face: 'north' },
        { x: -130, y: 135, face: 'south' },
        { x: 130,  y: 135, face: 'south' },
      ],
      lamps: [
        { x: -295, y: -95 }, { x: 295, y: -95 },
        { x: -300, y: 145 }, { x: 300, y: 145 },
        { x: -535, y: 460 }, { x: 430, y: 460 },
      ],
      extras: [
        { key: 'props/stone-quay',  x: -360, y: 555, face: 'north', scale: 1.0, walkable: true },
        { key: 'props/stone-quay',  x: 340,  y: 555, face: 'north', scale: 1.0, walkable: true },
        { key: 'props/harbor-pier', x: -380, y: 745, face: 'south', scale: 1.0, fixedY: -39, harborPier: true, walkable: true },
        { key: 'props/harbor-pier', x: -15,  y: 715, face: 'south', scale: 1.0, fixedY: -39, harborPier: true, walkable: true },
        { key: 'props/harbor-pier', x: 365,  y: 705, face: 'south', scale: 1.0, fixedY: -39, harborPier: true, walkable: true },
        { key: 'props/docked-boat', x: -225, y: 815, face: 'east',  scale: 1.0, fixedY: -30 },
        { key: 'props/docked-boat', x: 175,  y: 795, face: 'west',  scale: 1.0, fixedY: -30 },
        { key: 'props/docked-boat', x: 515,  y: 780, face: 'west',  scale: 1.0, fixedY: -30 },
        { key: 'props/drying-rack', x: -645, y: 400, face: 'east',  scale: 0.95 },
        { key: 'props/signpost',    x: 135,  y: -385, face: 'north', scale: 0.85 },
      ],
      cityMeta: {
        bannerColors: { primary: '#2d7a94', secondary: '#7be3ff', trim: '#f2d072' },
        promenades: [
          { x0: -680, y0: 425, x1: 520, y1: 515 },
        ],
        banners: [
          { x: -140, y: -440, rot: 0 },
          { x: 140,  y: -440, rot: 0 },
          { x: -460, y: 465,  rot: Math.PI },
          { x: -105, y: 465,  rot: Math.PI },
          { x: 105,  y: 465,  rot: Math.PI },
          { x: 485,  y: 465,  rot: Math.PI },
        ],
        braziers: [
          { x: -290, y: 475 }, { x: -115, y: 475 },
          { x: 85,   y: 475 }, { x: 265, y: 475 },
          { x: -120, y: -335 }, { x: 120, y: -335 },
        ],
      },
    },

    // 3. CROSSROADS ABBEY & WIZARD'S ENCLAVE — The Arcane Sanctum
    abbey: {
      desc: 'Walled hilltop sanctuary and arcane university — raised sanctum terrace under the Grand Abbey and Wizard Spire, walkable cloister colonnade, study hall library, alchemy & rune bazaar and luminous arcane braziers.',
      wallHalf: 800, wallHalfX: 800, wallHalfY: 740,
      paving: { halfX: 500, halfY: 400, cornerR: 105, cell: 38 },
      extraTowers: [
        { x: -800, y: 0, corner: 'W' },
        { x: 800,  y: 0, corner: 'E' },
      ],
      gates: [
        { dir: 'south', cx: 0, half: 118 },
      ],
      fountain: { key: 'props/landmark-fountain', x: 0, y: 45 },
      campfire: { x: -205, y: 120, scale: 0.38 },
      buildings: [
        { key: 'props/grand-abbey',        x: -165, y: -445, face: 'south', scale: 1.0 },
        { key: 'props/wizard-tower',       x: 435,  y: -420, face: 'south', scale: 1.0, arcaneBeacon: true },
        { key: 'props/library-hall',       x: -515, y: 95,   face: 'east',  scale: 1.0 },
        { key: 'props/town-smithy',        x: 555,  y: 125,  face: 'west' },
        { key: 'props/village-hut-slate',  x: -465, y: 495,  face: 'north' },
        { key: 'props/village-hut-thatch', x: 465,  y: 495,  face: 'north' },
      ],
      stalls: [
        { key: 'props/town-stall-cloth',   x: -245, y: 290, face: 'north' },
        { key: 'props/town-stall-goods',   x: -82,  y: 290, face: 'north' },
        { key: 'props/town-stall-produce', x: 82,   y: 290, face: 'north' },
        { key: 'props/town-stall-cloth',   x: 245,  y: 290, face: 'north' },
      ],
      benches: [
        { x: -155, y: -35, face: 'south' },
        { x: 155,  y: -35, face: 'south' },
        { x: -145, y: 165, face: 'north' },
        { x: 145,  y: 165, face: 'north' },
      ],
      lamps: [
        { x: -340, y: -235 }, { x: 265, y: -235 },
        { x: -340, y: 315 },  { x: 340, y: 315 },
        { x: -145, y: 515 },  { x: 145, y: 515 },
      ],
      extras: [
        { key: 'props/cloister-arch', x: -275, y: -155, face: 'south', scale: 1.0, arch: true },
        { key: 'props/cloister-arch', x: 15,   y: -155, face: 'south', scale: 1.0, arch: true },
        { key: 'props/cloister-arch', x: 345,  y: -135, face: 'west',  scale: 1.0, arch: true },
        { key: 'props/cloister-arch', x: 345,  y: 135,  face: 'west',  scale: 1.0, arch: true },
        { key: 'props/signpost',      x: 155,  y: 560,  face: 'south', scale: 0.85 },
      ],
      cityMeta: {
        bannerColors: { primary: '#564296', secondary: '#b794ff', trim: '#f0d884' },
        terraces: [
          { x: -165, y: -430, halfX: 230, halfY: 185, height: 9, color: '#cbc4d6', rim: '#7b7294', stairsDir: 'south', stairsHalf: 95 },
          { x: 435,  y: -420, halfX: 145, halfY: 145, height: 9, color: '#cbc4d6', rim: '#7b7294', stairsDir: 'south', stairsHalf: 70 },
        ],
        banners: [
          { x: -160, y: 615,  rot: Math.PI },
          { x: 160,  y: 615,  rot: Math.PI },
          { x: -375, y: -265, rot: 0 },
          { x: 115,  y: -265, rot: 0 },
          { x: 300,  y: -305, rot: 0 },
          { x: 565,  y: -305, rot: 0 },
        ],
        braziers: [
          { x: -135, y: 440 },  { x: 135, y: 440 },
          { x: -165, y: -215 }, { x: 435, y: -245 },
        ],
      },
    },

    // 4. LUMBER VILLAGE — The Golden Saw (zero-overlap timber hub + banners & braziers)
    lumber: {
      wallHalf: 780, wallHalfX: 780, wallHalfY: 700,
      paving: { halfX: 440, halfY: 340, cornerR: 105, cell: 38 },
      gates: [{ dir: 'south', cx: 0, half: 112 }, { dir: 'north', cx: 0, half: 96 }],
      fountain: { key: 'props/town-well', x: 0, y: 0 },
      campfire: { x: 155, y: 215, scale: 0.38 },
      buildings: [
        { key: 'props/town-inn-saw',       x: -450, y: -455, face: 'south' },
        { key: 'props/town-guardhouse',    x: 455,  y: -465, face: 'south' },
        { key: 'props/town-sawmill',       x: -540, y: 15,   face: 'east',  scale: 1.08 },
        { key: 'props/town-smithy',        x: -440, y: 455,  face: 'north' },
        { key: 'props/village-hut-red',    x: 450,  y: 480,  face: 'north' },
        { key: 'props/village-hut-slate',  x: 575,  y: -10,  face: 'west' },
      ],
      stalls: [
        { key: 'props/town-stall-produce', x: 275,  y: -185, face: 'west' },
        { key: 'props/town-stall-goods',   x: 275,  y: 0,    face: 'west' },
        { key: 'props/town-stall-cloth',   x: 275,  y: 185,  face: 'west' },
        { key: 'props/town-stall-goods',   x: -245, y: 205,  face: 'north' },
      ],
      benches: [
        { x: -115, y: 155,  face: 'north' },
        { x: 95,   y: 155,  face: 'north' },
        { x: -155, y: 0,    face: 'east' },
        { x: 145,  y: -110, face: 'west' },
        { x: -120, y: -165, face: 'south' },
      ],
      lamps: [
        { x: -345, y: -255 }, { x: 360, y: -275 },
        { x: -355, y: 255 },  { x: 360, y: 280 },
        { x: -145, y: -335 }, { x: 145, y: -335 },
        { x: -145, y: 345 },  { x: 145, y: 345 },
      ],
      extras: [
        { key: 'props/signpost',       x: 135,  y: 525,  face: 'south', scale: 0.85 },
        { key: 'props/signpost',       x: -135, y: -525, face: 'north', scale: 0.85 },
        { key: 'props/abandoned-cart', x: -275, y: 35,   face: 'east',  scale: 0.82 },
        { key: 'props/abandoned-cart', x: 195,  y: 495,  face: 'west',  scale: 0.82 },
        { key: 'props/hay-bale',       x: -285, y: -240, face: 'south', scale: 0.8 },
        { key: 'props/trough',         x: -185, y: 545,  face: 'north', scale: 0.85 },
      ],
      cityMeta: {
        bannerColors: { primary: '#b5523c', secondary: '#e9a23b', trim: '#ffe08a' },
        banners: [
          { x: -155, y: 585,  rot: Math.PI },
          { x: 155,  y: 585,  rot: Math.PI },
          { x: -155, y: -585, rot: 0 },
          { x: 155,  y: -585, rot: 0 },
        ],
        braziers: [
          { x: -145, y: 265 }, { x: 145, y: 265 },
        ],
      },
    },

    // 5. STILT VILLAGE — The Silver Catch (zero-overlap lakeside hub + banners & braziers)
    stilt: {
      wallHalf: 640, wallHalfX: 575, wallHalfY: 640,
      openSides: ['west'],
      paving: { halfX: 350, halfY: 290, cornerR: 95, cell: 38 },
      gates: [{ dir: 'south', cx: 0, half: 112 }],
      fountain: { key: 'props/town-fountain', x: 0, y: 0 },
      campfire: { x: 110, y: 180, scale: 0.38 },
      buildings: [
        { key: 'props/town-chapel',        x: -320, y: -410, face: 'south' },
        { key: 'props/town-inn-fish',      x: 280,  y: -432, face: 'south' },
        { key: 'props/town-smithy',        x: -335, y: 405,  face: 'north' },
        { key: 'props/village-hut-slate',  x: 305,  y: 435,  face: 'north' },
        { key: 'props/village-hut-thatch', x: 385,  y: 0,    face: 'west' },
        { key: 'props/stilt-hut',          x: -765, y: -610, face: 'east', scale: 1.0 },
        { key: 'props/stilt-hut',          x: -600, y: 130,  face: 'east', scale: 1.0 },
      ],
      stalls: [
        { key: 'props/town-stall-fish',    x: 140,  y: -144, face: 'west' },
        { key: 'props/town-stall-goods',   x: 162,  y: 11,   face: 'west' },
        { key: 'props/town-stall-produce', x: -283, y: -140, face: 'east' },
        { key: 'props/town-stall-cloth',   x: -283, y: 155,  face: 'east' },
      ],
      benches: [
        { x: -125, y: -115, face: 'south' },
        { x: -125, y: 115,  face: 'north' },
        { x: 40,   y: -190, face: 'south' },
        { x: 0,    y: 155,  face: 'north' },
      ],
      lamps: [
        { x: -175, y: -215 }, { x: 450, y: -240 },
        { x: -175, y: 215 },  { x: 175, y: 215 },
        { x: -435, y: -215 }, { x: -435, y: 215 },
        { x: -125, y: 470 },  { x: 82, y: 470 },
      ],
      extras: [
        { key: 'props/drying-rack',    x: -445, y: 0,    face: 'east',  scale: 0.9 },
        { key: 'props/drying-rack',    x: -635, y: -335, face: 'south', scale: 0.9 },
        { key: 'props/drying-rack',    x: -635, y: 335,  face: 'north', scale: 0.9 },
        { key: 'props/signpost',       x: 78,   y: 530,  face: 'south', scale: 0.85 },
      ],
      cityMeta: {
        bannerColors: { primary: '#3d7d96', secondary: '#5fc4e8', trim: '#e8d48c' },
        banners: [
          { x: -125, y: 550,  rot: Math.PI },
          { x: 82,   y: 575,  rot: Math.PI },
          { x: -435, y: -135, rot: Math.PI / 2 },
          { x: -435, y: 135,  rot: Math.PI / 2 },
        ],
        braziers: [
          { x: -102, y: 265 }, { x: 102, y: 265 },
        ],
      },
    },
  };

  // Apply upgraded city specs to RS.VILLAGES before World builds townLayouts.
  let _specsApplied = false;
  function applyVillageSpecs() {
    if (_specsApplied) return;
    _specsApplied = true;
    const villages = RS.VILLAGES || [];
    for (let i = 0; i < villages.length; i++) {
      const v = villages[i];
      const spec = CITY_SPECS[v.id];
      if (!spec) continue;
      for (const k in spec) {
        if (Object.prototype.hasOwnProperty.call(spec, k)) {
          v[k] = spec[k];
        }
      }
    }
  }

  // True when (x, y) lies inside Haven Crossing's crossroads plaza footprint.
  function inHavenCrossing(x, y, pad) {
    const p = pad || 0;
    const hx = (HAVEN_CROSSING.paving.halfX || 520) + 180 + p;
    const hy = (HAVEN_CROSSING.paving.halfY || 470) + 180 + p;
    return Math.abs(x - HAVEN_CROSSING.x) <= hx && Math.abs(y - HAVEN_CROSSING.y) <= hy;
  }

  // Build Haven Crossing's props/colliders/lights AND attach city banners,
  // courtyard braziers, and terraces for all major cities into the world.
  function build(world) {
    if (!world || world.isDungeon) return;
    const T = RS.TOWN || {};
    const fp = T.footprints || {};
    const TS = 1.2;

    world.cityPlazas = world.cityPlazas || [];
    world.cityTerraces = world.cityTerraces || [];
    world.cityBanners = world.cityBanners || [];
    world.cityPromenades = world.cityPromenades || [];

    // 1. Register major city terraces, promenades, banners, and courtyard braziers.
    const layouts = world.townLayouts || [];
    for (let ti = 0; ti < layouts.length; ti++) {
      const layout = layouts[ti];
      const v = layout.v;
      const meta = v.cityMeta;
      if (!meta) continue;
      const vx = v.x, vy = v.y;

      if (meta.terraces) {
        for (let i = 0; i < meta.terraces.length; i++) {
          const tr = meta.terraces[i];
          world.cityTerraces.push({
            vx: vx, vy: vy,
            x: vx + tr.x, y: vy + tr.y,
            halfX: tr.halfX, halfY: tr.halfY,
            height: tr.height || 9,
            color: tr.color || '#cbc2ad',
            rim: tr.rim || '#8f8672',
            stairsDir: tr.stairsDir || 'south',
            stairsHalf: tr.stairsHalf || 95,
          });
        }
      }

      if (meta.promenades) {
        for (let i = 0; i < meta.promenades.length; i++) {
          const pr = meta.promenades[i];
          world.cityPromenades.push({
            vx: vx, vy: vy,
            x0: vx + pr.x0, y0: vy + pr.y0,
            x1: vx + pr.x1, y1: vy + pr.y1,
          });
        }
      }

      if (meta.banners) {
        const bc = meta.bannerColors || { primary: '#b5523c', secondary: '#e9a23b', trim: '#ffe08a' };
        for (let i = 0; i < meta.banners.length; i++) {
          const bn = meta.banners[i];
          const bx = vx + bn.x, by = vy + bn.y;
          world.cityBanners.push({
            x: bx, y: by, rot: bn.rot || 0,
            primary: bc.primary, secondary: bc.secondary, trim: bc.trim,
            seed: ti * 31 + i * 7,
          });
          world._addCollider({ x: bx, y: by, r: 10 });
        }
      }

      if (meta.braziers) {
        for (let i = 0; i < meta.braziers.length; i++) {
          const br = meta.braziers[i];
          world._addFire('props/brazier', vx + br.x, vy + br.y, 0.44, 'brazier');
        }
      }
    }

    // 2. Build Haven Crossing four-way crossroads plaza at RS.SPAWN (11900, 8000).
    const hc = HAVEN_CROSSING;
    const hx = hc.x, hy = hc.y;
    world.cityPlazas.push(hc);

    const buildings = hc.buildings || [];
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      const rot = faceRot(b.face || 'south');
      const bx = hx + b.x, by = hy + b.y;
      const bScale = b.scale !== undefined ? b.scale : TS;
      const fpt = fp[b.key] || { hw: 150, hd: 115 };
      world._addProp(b.key, bx, by, bScale, {
        rot: rot,
        shadow: { rx: 190, ry: 31, ox: 6, oy: 11, alpha: 0.34 },
      });
      if (fpt.r !== undefined) {
        world._addCollider({ x: bx, y: by, r: fpt.r });
      } else {
        const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
        const halfW = fpt.hw * cs + fpt.hd * sn;
        const halfD = fpt.hw * sn + fpt.hd * cs;
        world._addCollider({
          x: bx, y: by, w: halfW * 2, h: halfD * 2,
          br: Math.hypot(halfW * 2, halfD * 2) / 2,
        });
      }
      if (b.key === 'props/town-smithy') {
        const lx = -82 * TS, lz = 88 * TS;
        const fx = bx + lx * Math.cos(rot) - lz * Math.sin(rot);
        const fy = by + lx * Math.sin(rot) + lz * Math.cos(rot);
        world._addFire('props/brazier', fx, fy, 0.7 * TS, 'brazier', 1, {
          fireOnly: true, noCollider: true, fireH: 47 * TS, glowMul: 1.6,
        });
      } else if (b.key === 'props/town-inn-saw') {
        const lx = 54 * TS, lz = 126 * TS;
        const fx = bx + lx * Math.cos(rot) - lz * Math.sin(rot);
        const fy = by + lx * Math.sin(rot) + lz * Math.cos(rot);
        world.townLights.push({
          x: fx, y: fy, h: 110 * TS, r: 74 * TS, color: '#ffd98a', kind: 'lantern', ph: 0.7,
        });
      }
    }

    const stalls = hc.stalls || [];
    for (let si = 0; si < stalls.length; si++) {
      const s = stalls[si];
      const rot = faceRot(s.face || 'north');
      const sx = hx + s.x, sy = hy + s.y;
      const fpt = fp[s.key] || { hw: 77, hd: 56 };
      world._addProp(s.key, sx, sy, TS, {
        rot: rot,
        shadow: { rx: 65, ry: 18, ox: 2.4, oy: 6, alpha: 0.3 },
      });
      const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
      const halfW = fpt.hw * cs + fpt.hd * sn;
      const halfD = fpt.hw * sn + fpt.hd * cs;
      world._addCollider({
        x: sx, y: sy, w: halfW * 2, h: halfD * 2,
        br: Math.hypot(halfW * 2, halfD * 2) / 2,
      });
    }

    const benches = hc.benches || [];
    for (let bi = 0; bi < benches.length; bi++) {
      const b = benches[bi];
      const rot = faceRot(b.face || 'north');
      const bx = hx + b.x, by = hy + b.y;
      const fpt = fp['props/town-bench'] || { hw: 52, hd: 21 };
      // Hero-proportional bench (92.7 px authored tall -> ~53 px at TS*0.48).
      const bScale = TS * 0.48, bFit = bScale / TS;
      world._addProp('props/town-bench', bx, by, bScale, {
        rot: rot,
        shadow: { rx: 41 * bFit, ry: 13 * bFit, ox: 2.4, oy: 4.8, alpha: 0.3 },
      });
      const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
      const halfW = (fpt.hw * cs + fpt.hd * sn) * bFit;
      const halfD = (fpt.hw * sn + fpt.hd * cs) * bFit;
      world._addCollider({
        x: bx, y: by, w: halfW * 2, h: halfD * 2,
        br: Math.hypot(halfW * 2, halfD * 2) / 2,
      });
    }

    const lamps = hc.lamps || [];
    for (let li = 0; li < lamps.length; li++) {
      const l = lamps[li];
      const lx = hx + l.x, ly = hy + l.y;
      world._addProp('props/town-lamppost', lx, ly, TS, {
        rot: (li % 2) ? Math.PI / 2 : -Math.PI / 2,
        shadow: { rx: 18, ry: 11, ox: 2.4, oy: 4.8, alpha: 0.28 },
      });
      world._addCollider({ x: lx, y: ly, r: 12 });
      world.townLights.push({
        x: lx, y: ly, h: 100.4 * TS, r: 96 * TS, color: '#ffd98a', kind: 'lantern',
        ph: 4.1 + li * 1.3,
      });
    }

    const braziers = hc.braziers || [];
    for (let i = 0; i < braziers.length; i++) {
      const br = braziers[i];
      world._addFire('props/brazier', hx + br.x, hy + br.y, 0.46, 'brazier');
    }

    const banners = hc.banners || [];
    for (let i = 0; i < banners.length; i++) {
      const bn = banners[i];
      const bx = hx + bn.x, by = hy + bn.y;
      world.cityBanners.push({
        x: bx, y: by, rot: bn.rot || 0,
        primary: hc.theme.primary, secondary: hc.theme.secondary, trim: hc.theme.trim,
        seed: 500 + i * 11,
      });
      world._addCollider({ x: bx, y: by, r: 10 });
    }

    const extras = hc.extras || [];
    for (let ei = 0; ei < extras.length; ei++) {
      const ex = extras[ei];
      const rot = faceRot(ex.face || 'south');
      const exX = hx + ex.x, exY = hy + ex.y;
      const exScale = ex.scale !== undefined ? ex.scale : 1.0;
      world._addProp(ex.key, exX, exY, exScale, {
        rot: rot,
        shadow: { rx: 55 * exScale, ry: 16 * exScale, ox: 3, oy: 6, alpha: 0.3 },
      });
      const efpt = fp[ex.key];
      if (efpt) {
        if (efpt.r !== undefined) {
          world._addCollider({ x: exX, y: exY, r: efpt.r });
        } else {
          const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
          const hw = efpt.hw * cs + efpt.hd * sn;
          const hd = efpt.hw * sn + efpt.hd * cs;
          world._addCollider({ x: exX, y: exY, w: hw * 2, h: hd * 2, br: Math.hypot(hw * 2, hd * 2) / 2 });
        }
      }
    }
  }

  // ---- 3D Mesh Builder (called from scene3d.js) ----
  function buildScene3D(world, scene3d, ctx) {
    if (!world || !scene3d || world.isDungeon || typeof THREE === 'undefined') return;
    const TILE = (ctx && ctx.TILE) || { cobble: 2 };
    const UV_TILE = (ctx && ctx.UV_TILE) || 256;

    const positions = [];
    const normals = [];
    const colors = [];
    const uvs = [];
    const tiles = [];
    const _tc = new THREE.Color();

    function tri(ax, az, bx, bz, cx, cz, yy, colHex) {
      const cross = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (cross < 0) {
        const tx = bx, tz = bz;
        bx = cx; bz = cz; cx = tx; cz = tz;
      }
      _tc.setStyle(colHex);
      const r = _tc.r, g = _tc.g, b = _tc.b;
      positions.push(ax, yy, az, bx, yy, bz, cx, yy, cz);
      normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      colors.push(r, g, b, r, g, b, r, g, b);
      uvs.push(ax / UV_TILE, az / UV_TILE, bx / UV_TILE, bz / UV_TILE, cx / UV_TILE, cz / UV_TILE);
      tiles.push(TILE.cobble, TILE.cobble, TILE.cobble);
    }
    function quad(ax, az, bx, bz, cx, cz, dx, dz, yy, colHex) {
      tri(ax, az, bx, bz, cx, cz, yy, colHex);
      tri(ax, az, cx, cz, dx, dz, yy, colHex);
    }
    function rect(x0, z0, x1, z1, yy, colHex) {
      quad(x0, z0, x1, z0, x1, z1, x0, z1, yy, colHex);
    }
    function sideWall(x0, z0, x1, z1, y0, y1, nx, nz, colHex) {
      _tc.setStyle(colHex);
      const r = _tc.r, g = _tc.g, b = _tc.b;
      positions.push(
        x0, y0, z0, x1, y0, z1, x1, y1, z1,
        x0, y0, z0, x1, y1, z1, x0, y1, z0
      );
      for (let k = 0; k < 6; k++) {
        normals.push(nx, 0, nz);
        colors.push(r, g, b);
        tiles.push(TILE.cobble);
      }
      uvs.push(0, 0, 1, 0, 1, 0.25, 0, 0, 1, 0.25, 0, 0.25);
    }

    function insideRound(x, z, halfX, halfY, r) {
      const ax = Math.abs(x), az = Math.abs(z);
      if (ax > halfX || az > halfY) return false;
      if (ax <= halfX - r || az <= halfY - r) return true;
      const cx = ax - (halfX - r), cz = az - (halfY - r);
      return cx * cx + cz * cz <= r * r;
    }

    const cobblePal = ['#cfc4ac', '#c2b69c', '#d7ccb2', '#b5aa91', '#c7bca1', '#aea48b'];
    const mortar = '#877e6b';
    const curbLight = '#d8ccb2';
    const curbDark = '#a69c82';

    const plazas = world.cityPlazas || [];
    for (let pi = 0; pi < plazas.length; pi++) {
      const pl = plazas[pi];
      const vx = pl.x, vy = pl.y;
      const padH = scene3d.meshHeightRaw(vx, vy);
      const baseY = padH + 2.4;
      const cobY = padH + 2.6;
      const curbY = padH + 2.85;
      const pav = pl.paving;
      const halfX = pav.halfX, halfY = pav.halfY, cornerR = pav.cornerR;
      const cols = Math.max(4, Math.round((halfX * 2) / pav.cell));
      const rows = Math.max(4, Math.round((halfY * 2) / pav.cell));
      const cellW = (halfX * 2) / cols, cellH = (halfY * 2) / rows;

      for (let ry = 0; ry < rows; ry++) {
        const z0 = -halfY + ry * cellH, z1 = z0 + cellH;
        for (let rx = 0; rx < cols; rx++) {
          const x0 = -halfX + rx * cellW, x1 = x0 + cellW;
          const cIn = [
            insideRound(x0, z0, halfX, halfY, cornerR),
            insideRound(x1, z0, halfX, halfY, cornerR),
            insideRound(x1, z1, halfX, halfY, cornerR),
            insideRound(x0, z1, halfX, halfY, cornerR),
          ];
          if (!(cIn[0] || cIn[1] || cIn[2] || cIn[3])) continue;
          rect(vx + x0, vy + z0, vx + x1, vy + z1, baseY, mortar);
          if (!(cIn[0] && cIn[1] && cIn[2] && cIn[3])) continue;
          const ins = 3.2;
          const hs = hash2(vx + rx, vy + ry, 41 + pi * 7);
          let col = cobblePal[Math.floor(hs * cobblePal.length) % cobblePal.length];
          if (hs > 0.96) col = '#9ba67f';
          rect(vx + x0 + ins, vy + z0 + ins, vx + x1 - ins, vy + z1 - ins, cobY, col);
        }
      }

      const aves = pl.avenues || [];
      const rimW = 16, lightW = 10;
      for (let ai = 0; ai < aves.length; ai++) {
        const av = aves[ai];
        if (av.dir === 'north' || av.dir === 'south') {
          const lx0 = av.cx - av.half, lx1 = av.cx + av.half;
          rect(vx + lx0, vy + av.from, vx + lx1, vy + av.to, baseY, mortar);
          const lRows = Math.max(2, Math.round((av.to - av.from) / 34));
          const lCols = 4;
          const lcw = (lx1 - lx0) / lCols, lch = (av.to - av.from) / lRows;
          for (let ry = 0; ry < lRows; ry++) {
            const z0 = av.from + ry * lch, z1 = z0 + lch;
            for (let rx = 0; rx < lCols; rx++) {
              const x0 = lx0 + rx * lcw, x1 = x0 + lcw;
              const hs = hash2(vx + x0, vy + z0, 73 + ai * 9);
              const col = cobblePal[Math.floor(hs * cobblePal.length) % cobblePal.length];
              rect(vx + x0 + 2.6, vy + z0 + 2.6, vx + x1 - 2.6, vy + z1 - 2.6, cobY, col);
            }
          }
          rect(vx + lx0 - rimW, vy + av.from, vx + lx0 - lightW, vy + av.to, curbY, curbDark);
          rect(vx + lx0 - lightW, vy + av.from, vx + lx0, vy + av.to, curbY, curbLight);
          rect(vx + lx1 + lightW, vy + av.from, vx + lx1 + rimW, vy + av.to, curbY, curbDark);
          rect(vx + lx1, vy + av.from, vx + lx1 + lightW, vy + av.to, curbY, curbLight);
        } else {
          const lz0 = av.cy - av.half, lz1 = av.cy + av.half;
          rect(vx + av.from, vy + lz0, vx + av.to, vy + lz1, baseY, mortar);
          const lCols = Math.max(2, Math.round((av.to - av.from) / 34));
          const lRows = 4;
          const lcw = (av.to - av.from) / lCols, lch = (lz1 - lz0) / lRows;
          for (let rx = 0; rx < lCols; rx++) {
            const x0 = av.from + rx * lcw, x1 = x0 + lcw;
            for (let ry = 0; ry < lRows; ry++) {
              const z0 = lz0 + ry * lch, z1 = z0 + lch;
              const hs = hash2(vx + x0, vy + z0, 89 + ai * 9);
              const col = cobblePal[Math.floor(hs * cobblePal.length) % cobblePal.length];
              rect(vx + x0 + 2.6, vy + z0 + 2.6, vx + x1 - 2.6, vy + z1 - 2.6, cobY, col);
            }
          }
          rect(vx + av.from, vy + lz0 - rimW, vx + av.to, vy + lz0 - lightW, curbY, curbDark);
          rect(vx + av.from, vy + lz0 - lightW, vx + av.to, vy + lz0, curbY, curbLight);
          rect(vx + av.from, vy + lz1 + lightW, vx + av.to, vy + lz1 + rimW, curbY, curbDark);
          rect(vx + av.from, vy + lz1, vx + av.to, vy + lz1 + lightW, curbY, curbLight);
        }
      }

      if (pl.centerRing) {
        const cr = pl.centerRing;
        const segs = 28;
        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * Math.PI * 2;
          const a1 = ((s + 1) / segs) * Math.PI * 2;
          const c0 = Math.cos(a0), s0 = Math.sin(a0);
          const c1 = Math.cos(a1), s1 = Math.sin(a1);
          const col = (s % 2 === 0) ? cr.color : cr.rim;
          quad(
            vx + cr.rInner * c0, vy + cr.rInner * s0,
            vx + cr.rOuter * c0, vy + cr.rOuter * s0,
            vx + cr.rOuter * c1, vy + cr.rOuter * s1,
            vx + cr.rInner * c1, vy + cr.rInner * s1,
            curbY + 0.08, col
          );
        }
      }
    }

    const promenades = world.cityPromenades || [];
    for (let i = 0; i < promenades.length; i++) {
      const pr = promenades[i];
      const padH = scene3d.meshHeightRaw(pr.vx, pr.vy);
      const baseY = padH + 2.55;
      const cobY = padH + 2.75;
      rect(pr.x0, pr.y0, pr.x1, pr.y1, baseY, mortar);
      const cols = Math.max(3, Math.round((pr.x1 - pr.x0) / 42));
      const rows = Math.max(2, Math.round((pr.y1 - pr.y0) / 38));
      const cw = (pr.x1 - pr.x0) / cols, ch = (pr.y1 - pr.y0) / rows;
      for (let ry = 0; ry < rows; ry++) {
        const z0 = pr.y0 + ry * ch, z1 = z0 + ch;
        for (let rx = 0; rx < cols; rx++) {
          const x0 = pr.x0 + rx * cw, x1 = x0 + cw;
          const hs = hash2(x0, z0, 131 + i * 17);
          const col = cobblePal[Math.floor(hs * cobblePal.length) % cobblePal.length];
          rect(x0 + 2.5, z0 + 2.5, x1 - 2.5, z1 - 2.5, cobY, col);
        }
      }
    }

    const terraces = world.cityTerraces || [];
    for (let i = 0; i < terraces.length; i++) {
      const tr = terraces[i];
      const padH = scene3d.meshHeightRaw(tr.vx, tr.vy);
      const y0 = padH + 2.6;
      const y1 = y0 + (tr.height || 9);
      const x0 = tr.x - tr.halfX, x1 = tr.x + tr.halfX;
      const z0 = tr.y - tr.halfY, z1 = tr.y + tr.halfY;
      rect(x0, z0, x1, z1, y1, tr.rim);
      rect(x0 + 16, z0 + 16, x1 - 16, z1 - 16, y1 + 0.15, tr.color);
      sideWall(x0, z1, x1, z1, y0, y1, 0, 1, tr.rim);
      sideWall(x1, z0, x0, z0, y0, y1, 0, -1, tr.rim);
      sideWall(x0, z0, x0, z1, y0, y1, -1, 0, tr.rim);
      sideWall(x1, z1, x1, z0, y0, y1, 1, 0, tr.rim);
      if (tr.stairsDir === 'south') {
        const sh = tr.stairsHalf || 95;
        const steps = 3;
        const stepD = 16;
        for (let s = 0; s < steps; s++) {
          const sy = y1 - (s + 1) * ((y1 - y0) / (steps + 0.5));
          const sz0 = z1 + s * stepD;
          const sz1 = sz0 + stepD;
          rect(tr.x - sh, sz0, tr.x + sh, sz1, sy, (s % 2 === 0) ? tr.color : tr.rim);
          sideWall(tr.x - sh, sz1, tr.x + sh, sz1, y0, sy, 0, 1, tr.rim);
        }
      }
    }

    if (positions.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
      geo.setAttribute('aTile', new THREE.BufferAttribute(new Float32Array(tiles), 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, scene3d._atlasMat);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      scene3d.worldGroup.add(mesh);
      scene3d._worldMeshes.push(mesh);
    }

    const banners = world.cityBanners || [];
    if (banners.length) {
      const bPos = [], bNorm = [], bCol = [];
      const _bc = new THREE.Color();

      function pushBox(cx, cy, cz, sx, sy, sz, rotY, colHex) {
        _bc.setStyle(colHex);
        const r = _bc.r, g = _bc.g, b = _bc.b;
        const hx = sx / 2, hy = sy / 2, hz = sz / 2;
        const cs = Math.cos(rotY), sn = Math.sin(rotY);
        function xf(lx, ly, lz) {
          return [cx + lx * cs - lz * sn, cy + ly, cz + lx * sn + lz * cs];
        }
        function xfN(nx, ny, nz) {
          return [nx * cs - nz * sn, ny, nx * sn + nz * cs];
        }
        const faces = [
          { n: [0, 0, 1],  v: [[-hx,-hy,hz],[hx,-hy,hz],[hx,hy,hz],[-hx,hy,hz]] },
          { n: [0, 0, -1], v: [[hx,-hy,-hz],[-hx,-hy,-hz],[-hx,hy,-hz],[hx,hy,-hz]] },
          { n: [1, 0, 0],  v: [[hx,-hy,hz],[hx,-hy,-hz],[hx,hy,-hz],[hx,hy,hz]] },
          { n: [-1, 0, 0], v: [[-hx,-hy,-hz],[-hx,-hy,hz],[-hx,hy,hz],[-hx,hy,-hz]] },
          { n: [0, 1, 0],  v: [[-hx,hy,hz],[hx,hy,hz],[hx,hy,-hz],[-hx,hy,-hz]] },
          { n: [0, -1, 0], v: [[-hx,-hy,-hz],[hx,-hy,-hz],[hx,-hy,hz],[-hx,-hy,hz]] },
        ];
        for (let f = 0; f < faces.length; f++) {
          const fc = faces[f];
          const n = xfN(fc.n[0], fc.n[1], fc.n[2]);
          const p0 = xf(fc.v[0][0], fc.v[0][1], fc.v[0][2]);
          const p1 = xf(fc.v[1][0], fc.v[1][1], fc.v[1][2]);
          const p2 = xf(fc.v[2][0], fc.v[2][1], fc.v[2][2]);
          const p3 = xf(fc.v[3][0], fc.v[3][1], fc.v[3][2]);
          bPos.push(
            p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2],
            p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]
          );
          for (let k = 0; k < 6; k++) {
            bNorm.push(n[0], n[1], n[2]);
            bCol.push(r, g, b);
          }
        }
      }

      for (let i = 0; i < banners.length; i++) {
        const bn = banners[i];
        const baseH = scene3d.meshHeightRaw(bn.x, bn.y);
        const rot = bn.rot || 0;
        pushBox(bn.x, baseH + 8, bn.y, 22, 16, 22, rot, '#8d8470');
        pushBox(bn.x, baseH + 105, bn.y, 7, 190, 7, rot, '#5c3c22');
        pushBox(bn.x, baseH + 206, bn.y, 11, 14, 11, rot, bn.trim || '#ffd97d');
        pushBox(bn.x, baseH + 186, bn.y, 52, 5, 5, rot, '#686058');
        const offZ = 5;
        const cs = Math.cos(rot), sn = Math.sin(rot);
        const cx = bn.x - offZ * sn, cz = bn.y + offZ * cs;
        pushBox(cx, baseH + 138, cz, 40, 88, 3, rot, bn.primary);
        pushBox(cx, baseH + 146, cz, 20, 26, 4.2, rot, bn.secondary);
        pushBox(cx, baseH + 96,  cz, 40, 8,  3.8, rot, bn.trim || '#ffd97d');
      }

      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bPos), 3));
      bGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bNorm), 3));
      bGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(bCol), 3));
      bGeo.computeBoundingSphere();
      const bMat = new THREE.MeshLambertMaterial({ vertexColors: true });
      const bMesh = new THREE.Mesh(bGeo, bMat);
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      bMesh.matrixAutoUpdate = false;
      bMesh.updateMatrix();
      scene3d.worldGroup.add(bMesh);
      scene3d._worldMeshes.push(bMesh);
    }
  }

  RS.WorldCities = {
    HAVEN_CROSSING: HAVEN_CROSSING,
    CITY_SPECS: CITY_SPECS,
    applyVillageSpecs: applyVillageSpecs,
    inHavenCrossing: inHavenCrossing,
    build: build,
    buildScene3D: buildScene3D,
  };
})();

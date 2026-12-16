// Raidscape — data-driven item definitions, rarity tiers and crisp SVG icons.
(function () {
  const RS = window.RS = window.RS || {};

  // ---------------------------------------------------------------- rarity
  RS.RARITY = {
    common:    { name: 'Common',    color: '#9fb0c2', soft: 'rgba(159,176,194,.15)' },
    uncommon:  { name: 'Uncommon',  color: '#5fe0a0', soft: 'rgba(95,224,160,.15)' },
    rare:      { name: 'Rare',      color: '#4da3ff', soft: 'rgba(77,163,255,.16)' },
    epic:      { name: 'Epic',      color: '#c07bff', soft: 'rgba(192,123,255,.16)' },
    legendary: { name: 'Legendary', color: '#ffb347', soft: 'rgba(255,179,71,.17)' },
  };
  RS.RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

  // ---------------------------------------------------------------- icons
  // Inline SVG bodies (24x24 viewBox). Stroke/fill colours come from CSS.
  const ICONS = {
    // materials
    scrap_metal: '<path d="M3.5 8.5 9 5l4.5 1.8L18 5l2.5 1.8v9.4L16 19l-4.6-1.6L6 19l-2.5-1.6z"/><path d="M7.5 10.5l3 1M12.5 14l4-1.4"/><circle cx="16.6" cy="9.2" r=".9" fill="currentColor" stroke="none"/>',
    wiring: '<path d="M5.5 6v2.6c0 2.6 2.8 3 6.5 3s6.5.4 6.5 3V18"/><path d="M5.5 11.4c0 1.8 2 2.2 4 2.2"/><rect x="3" y="3" width="5" height="3" rx="1"/><rect x="16" y="18" width="5" height="3" rx="1"/><path d="M12 11.6V8.4M12 12.4v3.2"/>',
    ore: '<path d="M4.5 15.5 6.5 8 11 4.5l6 2.5 2.5 7-4 5H8.5z"/><path d="M8.5 10.5l4 2 4.5-3.2M12.5 12.5l1 5.5"/><path d="M15.5 6.5l1 4"/>',
    circuit: '<rect x="7" y="7" width="10" height="10" rx="1.6"/><rect x="10" y="10" width="4" height="4" rx=".6" fill="currentColor" stroke="none" opacity=".55"/><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5"/>',
    coolant: '<rect x="8" y="6.5" width="8" height="13.5" rx="2.6"/><path d="M10 6.5V3.5h4v3M12 9.6v7.4M9.2 11.6l5.6 3.4M14.8 11.6l-5.6 3.4"/>',
    rare_core: '<path d="M12 2.5 20 7v10l-8 4.5L4 17V7z"/><path d="M12 7l4.2 2.5v5L12 17l-4.2-2.5v-5z" fill="currentColor" stroke="none" opacity=".32"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/>',
    void_core: '<path d="M12 2.2l2.8 6.2 6.8 1-5 4.7 1.4 6.8L12 17.6 6 20.9l1.4-6.8-5-4.7 6.8-1z"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>',
    biogel: '<path d="M12 3.2 19.5 7.5v9L12 20.8 4.5 16.5v-9z"/><path d="M12 7.4c1.9 2.3 3.1 3.9 3.1 5.6a3.1 3.1 0 0 1-6.2 0c0-1.7 1.2-3.3 3.1-5.6z" fill="currentColor" stroke="none" opacity=".42"/><path d="M12 7.4c1.9 2.3 3.1 3.9 3.1 5.6a3.1 3.1 0 0 1-6.2 0c0-1.7 1.2-3.3 3.1-5.6z"/><circle cx="10.9" cy="13.4" r=".8" fill="currentColor" stroke="none"/>',
    propellant: '<path d="M8.2 9.4h7.6l1.7 2.6v6.4a2.4 2.4 0 0 1-2.4 2.4H8.9a2.4 2.4 0 0 1-2.4-2.4V12z"/><path d="M9.4 9.4V6.4a2.6 2.6 0 0 1 5.2 0v3M8.2 13.2h7.6M8.2 16.2h7.6"/><path d="M12.6 2.2v2M15.6 3l-1 1.8"/>',
    alloy_plate: '<path d="M3.6 9.2 12 4.6l8.4 4.6v5.4L12 19.2l-8.4-4.6z"/><path d="M3.6 9.2 12 13.8l8.4-4.6M12 13.8v5.4"/><path d="M7.2 7.2l8.4 4.6M9.6 6l8.2 4.5" opacity=".55"/>',
    // consumables
    bandage: '<rect x="3.5" y="8" width="17" height="8.5" rx="4.25"/><circle cx="8" cy="12.25" r="2.1"/><path d="M12 10.5h5.5M12 14h4.5"/>',
    medkit: '<rect x="3.5" y="7" width="17" height="12.5" rx="2.6"/><path d="M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7M12 10.2v6M9 13.2h6"/>',
    stim: '<path d="M15.5 3.5 20.5 8.5M17.8 6.2l-9 9-2.3 2.3-1.5-1.5-1-1 2.3-2.3 9-9M11.5 8.5l4 4M9 11l4 4M4.5 19.5l2-2"/>',
    // ammo
    ammo_pistol: '<path d="M9 20.5V11c0-3.6 1.2-6.4 3-7.6 1.8 1.2 3 4 3 7.6v9.5z"/><path d="M9 14.5h6M9 17.8h6"/>',
    ammo_smg: '<path d="M5.5 20.5V12c0-2.6 1-4.6 2.3-5.6 1.3 1 2.2 3 2.2 5.6v8.5zM14 20.5V12c0-2.6 1-4.6 2.2-5.6 1.3 1 2.3 3 2.3 5.6v8.5z"/><path d="M5.5 15.2h4.5M14 15.2h4.5"/>',
    ammo_rifle: '<path d="M4 20.5V11l1.6-4 1.6 4v9.5zM9.8 20.5V10.5L11.6 5l1.8 5.5v10zM15.6 20.5V11l1.6-4 1.6 4v9.5z"/><path d="M4 15.5h3.2M9.8 15.5h3.6M15.6 15.5H19"/>',
    ammo_shotgun: '<path d="M5.5 20.5V9.5h5v11zM13.5 20.5V9.5h5v11z"/><path d="M5.5 9.5V6.8C5.5 5 6.6 3.5 8 3.5s2.5 1.5 2.5 3.3v2.7M13.5 9.5V6.8c0-1.8 1.1-3.3 2.5-3.3S18.5 5 18.5 6.8v2.7"/><path d="M5.5 13.5h5M13.5 13.5h5"/>',
    ammo_dmr: '<path d="M9.5 20.5V12L11 3.5h2L14.5 12v8.5z"/><path d="M9.5 15h5M9.5 18h5"/>',
    ammo_lmg: '<path d="M3.5 18.5V10h4.6v8.5zM9.7 16V7.5h4.6V16zM15.9 18.5V10h4.6v8.5z"/><path d="M8.1 12.5l1.6-1.5M14.3 10l1.6-1.5"/>',
    ammo_rail: '<rect x="7.5" y="5.5" width="9" height="14" rx="2.4"/><path d="M12.5 8.5l-2.4 3.6h3.8l-2.4 3.8M12 3v2.5M12 18.5V21"/>',
    // weapons
    pistol: '<path d="M3.5 6.5h17v4.2h-5.5l-.9 2H9.5l-1.5 6.3H4.3l1.1-8.3H3.5z"/><path d="M9.5 12.7h3.2"/><path d="M11.7 14.4l-1.2 2.6"/>',
    smg: '<path d="M3 7.5h16.5v5.3h-4.3l-.8 1.9H9.6l-.8-1.9H3z"/><path d="M10.4 14.7h3.2v4.8h-3.2zM19.5 9h1.8v2.2h-1.8M6.5 7.5V5.3h4.8v2.2M5 12.8h4"/>',
    rifle: '<path d="M2.2 10.2h8.6l1.8-1.8h9.2v3.4h-6.6l-1.8 1.8H9.2l-2 5H4l1.4-5H2.2z"/><path d="M13.4 13.6l-1 4.2h3l1-4.2M18.2 8.4V6h3.2v2.4"/>',
    shotgun: '<path d="M2.5 11.5 6 8.8h16v3H10.2l-1 1.8h5.2v3H8.2l-1-1.6H2.5z"/><path d="M15.5 16.6v2.6M6 8.8v3.4"/>',
    dmr: '<path d="M2.2 11.6h7.4l1.4-1.6h3.4v1.6h7.4v3h-6.6l-1.8 1.8H9.4l-2 4.8H4.6l1.2-4.8H2.2z"/><rect x="10.4" y="5" width="7" height="2.6" rx="1.3"/><path d="M12.4 7.6v2.4M16.4 7.6v2.4"/>',
    lmg: '<path d="M2.5 9.2h19.5v3.6h-4.2l-1.8 2.2H9.4V9.2M6.8 15h5.2v4.8H6.8z"/><circle cx="12.4" cy="16.6" r="2.4"/><path d="M18.5 9.2V6.6h3v2.6M2.5 11.4v3.2"/>',
    rail: '<path d="M2 11.6 6 9.4h6.4l2-2.8h7.4v3.2h-3l-2 2v1.8h-7.6l-2.8 4.6H4l2-4.6H2z"/><path d="M15 9.4h6M8.5 12.6h5"/><circle cx="19.2" cy="10.8" r=".9" fill="currentColor" stroke="none"/>',
    carbine: '<path d="M2.4 10.8h6.2l1.5-1.7h9.4v3.1h-4.7l-1.6 1.8H8.7l-1.9 4.6H4.2l1.4-4.6H2.4z"/><path d="M14.6 9.1V6.6h3.5v2.5M10.2 14l-.8 3.5h2.7l.8-3.5"/><circle cx="6.6" cy="12" r=".9" fill="currentColor" stroke="none"/>',
    auto_shotgun: '<path d="M2.5 11.4 5.8 8.8h16.4v3.2H10l-1 1.8h5v3H8l-1-1.6H2.5z"/><rect x="12.2" y="14.4" width="5" height="5.4" rx="1.3"/><path d="M14.7 16.2v2M5.8 8.8v3.2M18.4 8.8V6.4h3v2.4"/>',
    marksman: '<path d="M2 11.6h7.3l1.4-1.6h3.7v1.6h7.6v3h-6.5l-1.8 1.8H9.5l-2.2 4.9H4.4l1.4-4.9H2z"/><rect x="9.4" y="4.2" width="9.6" height="2.8" rx="1.4"/><path d="M11.7 7v2.8M16.7 7v2.8M12.5 12.8l-.8 4h3.2l.8-4"/><circle cx="19.2" cy="12.4" r=".8" fill="currentColor" stroke="none"/>',
    helix: '<path d="M2.4 11.2 5.6 9h7.2l2-2.4h7v3.1h-3.3l-1.8 2v1.8H9.4l-2.6 4.4H4l2-4.4H2.4z"/><path d="M14.8 9h6.4M10.2 12.5h4.4M8.4 5.2c1.7 1.2 1.7 2.7 0 3.9M11.3 4.6c1.7 1.4 1.7 3.4 0 4.8"/><circle cx="19" cy="10.5" r=".8" fill="currentColor" stroke="none"/>',
    // armor
    vest: '<path d="M8 3.2 12 5l4-1.8 4.2 2.8-1.8 3.6v9.6H5.6v-9.6L3.8 6z"/><path d="M12 5v14M8.2 11h7.6"/>',
    rig: '<path d="M8 3.2 12 5l4-1.8 4.2 2.8-1.8 3.6v9.6H5.6v-9.6L3.8 6z"/><path d="M8.4 11h7.2v4.4H8.4zM9.4 3.4V6M14.6 3.4V6M10.2 15.4v2.4M13.8 15.4v2.4"/>',
    plates: '<path d="M8 3.2 12 5l4-1.8 4.2 2.8-1.8 3.6v9.6H5.6v-9.6L3.8 6z"/><rect x="8.6" y="10.4" width="6.8" height="3" rx=".8"/><rect x="8.6" y="14.6" width="6.8" height="3" rx=".8"/>',
    exo: '<path d="M7 4 12 6l5-2 5 3.8-2 3v8.8H4v-8.8l-2-3z"/><path d="M12 8.4l3.2 2.6v4.6L12 18.2l-3.2-2.6V11z"/><circle cx="12" cy="13.2" r="1.4"/><path d="M2.6 9.4 5 10.6M21.4 9.4 19 10.6"/>',
    titan: '<path d="M12 2.8l3.2 2 5.2-1.2 2 4-2.2 3v9.2H3.8v-9.2L1.6 7.6l2-4 5.2 1.2z"/><path d="M12 7.2l4.4 3.2v4.8L12 18.4l-4.4-3.2v-4.8z"/><path d="M12 9.6v6.4M9.4 12.8h5.2"/>',
    // ui
    coin: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.8l4 4.2-4 4.2-4-4.2z" fill="currentColor" stroke="none" opacity=".5"/><path d="M12 5.5v1.2M12 17.3v1.2"/>',
    weight: '<path d="M6.5 9.4h11l1.8 10.1H4.7z"/><circle cx="12" cy="5.8" r="2.3"/><path d="M9.6 9.4 12 5.8l2.4 3.6"/>',
    pack: '<path d="M7 8V6.6A2.6 2.6 0 0 1 9.6 4h4.8A2.6 2.6 0 0 1 17 6.6V8"/><rect x="4.5" y="8" width="15" height="12" rx="3.2"/><path d="M9 8v12M4.5 12.5h15"/><rect x="9.8" y="12.5" width="4.4" height="3.4" rx="1" fill="currentColor" stroke="none" opacity=".45"/>',
    search: '<circle cx="10.6" cy="10.6" r="6.4"/><path d="M15.4 15.4 20.5 20.5"/>',
    close: '<path d="M5.5 5.5l13 13M18.5 5.5l-13 13"/>',
    trash: '<path d="M4.5 7h15M9.2 7V4.8h5.6V7M6.5 7l.9 12.2h9.2L17.5 7M10 10.6v5.6M14 10.6v5.6"/>',
    drop: '<path d="M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    heal: '<path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z"/>',
    check: '<path d="M4.5 12.5 9.5 17.5 19.5 6.5"/>',
    arrowR: '<path d="M4 12h15M13 6l6 6-6 6"/>',
    home: '<path d="M3.5 11.5 12 4l8.5 7.5M5.8 10v9.5h12.4V10M10 19.5v-5.5h4v5.5"/>',
    crate: '<path d="M3.5 7.5 12 4l8.5 3.5v9L12 20l-8.5-3.5z"/><path d="M3.5 7.5 12 11l8.5-3.5M12 11v9M8 5.8l8.5 3.5"/>',
    locker: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M12 3v18M7.5 11h2M14.5 11h2M9.5 7h1M13.5 7h1"/>',
    wreckIco: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3.2v3M12 17.8v3M3.2 12h3M17.8 12h3M5.8 5.8l2.1 2.1M16.1 16.1l2.1 2.1M18.2 5.8l-2.1 2.1M7.9 16.1l-2.1 2.1"/>',
    pile: '<path d="M3.5 16.5c2-3.5 5-5.5 8.5-5.5s6.5 2 8.5 5.5z"/><path d="M7.5 11c.5-2.5 2.4-4 4.5-4s4 1.5 4.5 4"/><path d="M8 19.5h8"/>',
    lock: '<rect x="5.2" y="10.4" width="13.6" height="9.6" rx="2"/><path d="M8.2 10.4V8a3.8 3.8 0 0 1 7.6 0v2.4"/><circle cx="12" cy="15.2" r="1.4" fill="currentColor" stroke="none"/>',
    bolt: '<path d="M13.4 2.6 5.2 13.6h5.1L8.6 21.4l8.2-11.2h-5l1.6-7.6z" fill="currentColor" stroke="none" opacity=".35"/><path d="M13.4 2.6 5.2 13.6h5.1L8.6 21.4l8.2-11.2h-5l1.6-7.6z"/>',
    // skill glyphs
    skill_combat: '<circle cx="12" cy="12" r="6.6"/><path d="M12 2.6v5.2M12 16.2v5.2M2.6 12h5.2M16.2 12h5.2"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>',
    skill_scavenging: '<circle cx="10.4" cy="10.4" r="6.1"/><path d="M14.9 14.9 20.6 20.6"/><path d="M10.4 7.3l3.1 3.1-3.1 3.1-3.1-3.1z" fill="currentColor" stroke="none" opacity=".55"/>',
    skill_salvaging: '<path d="M4.4 19.6 15.6 8.4"/><path d="M7.6 6.4c4.4-1.2 8.6.4 11.6 4.2l-2.9 2.9c-2.1-2.7-4.9-3.8-7.9-3.2z"/><path d="M14.4 15.4l2.8 2.8M16.6 13.2l2.8 2.8"/>',
    skill_crafting: '<path d="M5 19.4 13.6 10.8"/><path d="M11.4 4.2l2.3-1.3 7.4 7.4-1.3 2.3-2.5.4-3-3-3-3z"/><path d="M4.2 16.4l3.4 3.4"/>',
    skill_endurance: '<path d="M13.4 2.6 5.2 13.6h5.1L8.6 21.4l8.2-11.2h-5l1.6-7.6z" fill="currentColor" stroke="none" opacity=".35"/><path d="M13.4 2.6 5.2 13.6h5.1L8.6 21.4l8.2-11.2h-5l1.6-7.6z"/>',
  };
  RS.ICON_BODIES = ICONS;

  RS.Icons = {
    svg: function (name, cls) {
      const body = ICONS[name] || ICONS.crate;
      return '<svg class="ico-svg' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
    },
    has: function (name) { return !!ICONS[name]; },
  };

  // ---------------------------------------------------------------- items
  // cat: material | consumable | weapon | armor | ammo
  // Weapons carry their combat stats directly (combat reads player.weapon.def).
  RS.ITEMS = {
    // ---- materials
    scrap_metal: {
      id: 'scrap_metal', name: 'Scrap Metal', cat: 'material', rarity: 'common',
      value: 14, weight: 2.0, maxStack: 20,
      desc: 'Bent plating and bar stock stripped from wrecked machinery. The bread and butter of the sector.',
    },
    wiring: {
      id: 'wiring', name: 'Wiring Bundle', cat: 'material', rarity: 'common',
      value: 22, weight: 0.8, maxStack: 20,
      desc: 'Copper harness pulled from dead machines. Light, common and always worth carrying.',
    },
    ore: {
      id: 'ore', name: 'Ferrous Ore', cat: 'material', rarity: 'uncommon',
      value: 38, weight: 2.5, maxStack: 20,
      desc: 'Dense unrefined ore. Heavy, but valuable for anyone building better gear.',
    },
    circuit: {
      id: 'circuit', name: 'Control Circuit', cat: 'material', rarity: 'uncommon',
      value: 60, weight: 0.6, maxStack: 20,
      desc: 'An intact logic board. Small enough to slip into any pack, worth a solid haul.',
    },
    coolant: {
      id: 'coolant', name: 'Coolant Cell', cat: 'material', rarity: 'rare',
      value: 130, weight: 1.2, maxStack: 10,
      desc: 'A pressurised cell of military coolant. Unstable if punctured, valuable if extracted.',
    },
    rare_core: {
      id: 'rare_core', name: 'Rare Core', cat: 'material', rarity: 'epic',
      value: 340, weight: 0.7, maxStack: 5,
      desc: 'The power core of a Sentinel walker. Heavily shielded, extremely valuable.',
    },
    void_core: {
      id: 'void_core', name: 'Prototype Core', cat: 'material', rarity: 'legendary',
      value: 950, weight: 0.5, maxStack: 3,
      desc: 'A pre-collapse prototype core that still hums with power. A single one pays for a full loadout.',
    },
    biogel: {
      id: 'biogel', name: 'Bio Gel', cat: 'material', rarity: 'common',
      value: 18, weight: 0.5, maxStack: 20,
      desc: 'Sterile clotting gel from med lockers. The raw stock for bandages, medkits and combat stims.',
    },
    propellant: {
      id: 'propellant', name: 'Propellant', cat: 'material', rarity: 'common',
      value: 26, weight: 0.6, maxStack: 20,
      desc: 'Stabilised propellant grain cooked down from scrap and wiring. Feeds every ammo recipe.',
    },
    alloy_plate: {
      id: 'alloy_plate', name: 'Alloy Plate', cat: 'material', rarity: 'uncommon',
      value: 70, weight: 1.4, maxStack: 20,
      desc: 'Smelted ferrous alloy pressed into a plate. The structural backbone of armor and weapon builds.',
    },

    // ---- consumables
    bandage: {
      id: 'bandage', name: 'Bandage', cat: 'consumable', rarity: 'common',
      value: 30, weight: 0.4, maxStack: 5, heal: 25,
      desc: 'Field dressing. Restores 25 vitals.',
    },
    medkit: {
      id: 'medkit', name: 'Medkit', cat: 'consumable', rarity: 'uncommon',
      value: 80, weight: 1.0, maxStack: 3, heal: 55,
      desc: 'Pressurised trauma kit. Restores 55 vitals.',
    },
    stim: {
      id: 'stim', name: 'Combat Stim', cat: 'consumable', rarity: 'rare',
      value: 160, weight: 0.6, maxStack: 2, heal: 95,
      desc: 'Fast-acting combat stimulant. Restores 95 vitals in an instant.',
    },

    // ---- ammo packs (each loads rounds of its type into reserve)
    ammo_pistol: {
      id: 'ammo_pistol', name: '9mm Rounds', cat: 'ammo', rarity: 'common',
      value: 10, weight: 0.4, maxStack: 10, rounds: 24, ammoFor: 'pistol',
      desc: 'A box of 9mm rounds. Loads 24 rounds for the P-9 Sidearm.',
    },
    ammo_smg: {
      id: 'ammo_smg', name: 'SMG Rounds', cat: 'ammo', rarity: 'common',
      value: 12, weight: 0.4, maxStack: 10, rounds: 45, ammoFor: 'smg',
      desc: 'Compact high-rate rounds. Loads 45 rounds for the Viper SMG.',
    },
    ammo_rifle: {
      id: 'ammo_rifle', name: 'AR Rounds', cat: 'ammo', rarity: 'common',
      value: 15, weight: 0.5, maxStack: 10, rounds: 48, ammoFor: 'rifle',
      desc: 'Standard rifle ammunition. Loads 48 rounds for the Ranger AR.',
    },
    ammo_shotgun: {
      id: 'ammo_shotgun', name: '12g Shells', cat: 'ammo', rarity: 'uncommon',
      value: 24, weight: 0.6, maxStack: 10, rounds: 8, ammoFor: 'shotgun',
      desc: 'Heavy buckshot shells. Loads 8 shells for the Breacher 12.',
    },
    ammo_dmr: {
      id: 'ammo_dmr', name: 'DMR Rounds', cat: 'ammo', rarity: 'uncommon',
      value: 30, weight: 0.5, maxStack: 10, rounds: 10, ammoFor: 'dmr',
      desc: 'High-calibre match rounds. Loads 10 rounds for the Longshot DMR.',
    },
    ammo_lmg: {
      id: 'ammo_lmg', name: 'LMG Belt', cat: 'ammo', rarity: 'uncommon',
      value: 36, weight: 1.1, maxStack: 10, rounds: 60, ammoFor: 'lmg',
      desc: 'A linked belt of rifle-calibre rounds. Loads 60 rounds for the Bulwark LMG.',
    },
    ammo_rail: {
      id: 'ammo_rail', name: 'Rail Cells', cat: 'ammo', rarity: 'rare',
      value: 65, weight: 0.5, maxStack: 10, rounds: 6, ammoFor: 'rail',
      desc: 'Charged capacitor cells. Loads 6 shots for the Arc Lance.',
    },

    // ---- weapons
    pistol: {
      id: 'pistol', name: 'P-9 Sidearm', short: 'P-9', cat: 'weapon', rarity: 'common',
      value: 120, weight: 2.0, maxStack: 1, icon: 'pistol',
      damage: 14, fireRate: 7.5, magSize: 12, reserve: 36, reloadTime: 1.15,
      spread: 0.035, moveSpread: 0.02, speed: 1300, range: 780,
      recoil: 0.8, bulletR: 2.8, tracer: '#ffe0a0', noise: 460, knock: 70,
      ammo: 'ammo_pistol', ammoPerPack: 24,
      desc: 'Reliable service sidearm. Light, quick to reload, and cheap to lose.',
    },
    smg: {
      id: 'smg', name: 'Viper SMG', short: 'SMG', cat: 'weapon', rarity: 'uncommon',
      value: 340, weight: 3.0, maxStack: 1, icon: 'smg',
      damage: 10, fireRate: 13, magSize: 30, reserve: 60, reloadTime: 1.35,
      spread: 0.055, moveSpread: 0.03, speed: 1250, range: 720,
      recoil: 0.55, bulletR: 2.6, tracer: '#ffd28a', noise: 520, knock: 45,
      ammo: 'ammo_smg', ammoPerPack: 45,
      desc: 'High-rate close-quarters SMG. Shreds drones and scavengers at short range.',
    },
    rifle: {
      id: 'rifle', name: 'Ranger AR', short: 'AR', cat: 'weapon', rarity: 'uncommon',
      value: 520, weight: 3.6, maxStack: 1, icon: 'rifle',
      damage: 17, fireRate: 8.5, magSize: 24, reserve: 72, reloadTime: 1.55,
      spread: 0.03, moveSpread: 0.022, speed: 1450, range: 1000,
      recoil: 1.0, bulletR: 3, tracer: '#ffd28a', noise: 560, knock: 95,
      ammo: 'ammo_rifle', ammoPerPack: 48,
      desc: 'The dependable all-rounder. Accurate, punchy and effective at any range.',
    },
    shotgun: {
      id: 'shotgun', name: 'Breacher 12', short: 'SG', cat: 'weapon', rarity: 'rare',
      value: 760, weight: 4.0, maxStack: 1, icon: 'shotgun',
      damage: 9, pellets: 7, fireRate: 1.7, magSize: 6, reserve: 12, reloadTime: 1.9,
      spread: 0.2, moveSpread: 0.04, speed: 1150, range: 520,
      recoil: 2.2, bulletR: 3.2, tracer: '#ffcf8a', noise: 640, knock: 140,
      ammo: 'ammo_shotgun', ammoPerPack: 8,
      desc: 'Seven-pellet pump shotgun. Devastating in a doorway, useless at range.',
    },
    dmr: {
      id: 'dmr', name: 'Longshot DMR', short: 'DMR', cat: 'weapon', rarity: 'rare',
      value: 880, weight: 4.2, maxStack: 1, icon: 'dmr',
      damage: 46, fireRate: 3.2, magSize: 8, reserve: 16, reloadTime: 1.75,
      spread: 0.012, moveSpread: 0.03, speed: 2000, range: 1400,
      recoil: 1.8, bulletR: 3.2, tracer: '#9fe0ff', noise: 640, knock: 160,
      ammo: 'ammo_dmr', ammoPerPack: 10,
      desc: 'Semi-auto marksman rifle. Two shots drop a Sentinel; slow if enemies close in.',
    },
    lmg: {
      id: 'lmg', name: 'Bulwark LMG', short: 'LMG', cat: 'weapon', rarity: 'epic',
      value: 1450, weight: 6.0, maxStack: 1, icon: 'lmg',
      damage: 15, fireRate: 11, magSize: 60, reserve: 90, reloadTime: 2.9,
      spread: 0.055, moveSpread: 0.035, speed: 1400, range: 1000,
      recoil: 0.8, bulletR: 3.2, tracer: '#ffb066', noise: 620, knock: 85,
      ammo: 'ammo_lmg', ammoPerPack: 60,
      desc: 'Sixty-round belt-fed suppression weapon. Tear through entire patrols without reloading.',
    },
    rail: {
      id: 'rail', name: 'Arc Lance', short: 'RAIL', cat: 'weapon', rarity: 'legendary',
      value: 3200, weight: 5.0, maxStack: 1, icon: 'rail',
      damage: 110, fireRate: 1.5, magSize: 5, reserve: 10, reloadTime: 2.2,
      spread: 0.008, moveSpread: 0.025, speed: 2400, range: 1600,
      recoil: 2.6, bulletR: 5, tracer: '#c9a4ff', noise: 700, knock: 240,
      pierce: 2,
      ammo: 'ammo_rail', ammoPerPack: 6,
      desc: 'Prototype magnetic lance. Hyper-velocity slugs punch straight through armour and targets.',
    },

    // ---- craftable weapons (bench builds) ----
    carbine: {
      id: 'carbine', name: 'Talon Carbine', short: 'CARB', cat: 'weapon', rarity: 'uncommon',
      value: 460, weight: 3.2, maxStack: 1, icon: 'carbine',
      damage: 23, fireRate: 5.6, magSize: 18, reserve: 54, reloadTime: 1.35,
      spread: 0.016, moveSpread: 0.024, speed: 1800, range: 1150,
      recoil: 1.15, bulletR: 3, tracer: '#ffd28a', noise: 540, knock: 110,
      ammo: 'ammo_rifle', ammoPerPack: 48,
      desc: 'Precision semi-auto carbine. Hits harder and tighter than the AR, with a smaller magazine.',
    },
    auto_shotgun: {
      id: 'auto_shotgun', name: 'Jackal Auto-Shotgun', short: 'JACKAL', cat: 'weapon', rarity: 'rare',
      value: 920, weight: 4.4, maxStack: 1, icon: 'auto_shotgun',
      damage: 7, pellets: 5, fireRate: 4.2, magSize: 10, reserve: 20, reloadTime: 2.1,
      spread: 0.17, moveSpread: 0.05, speed: 1150, range: 480,
      recoil: 1.5, bulletR: 3, tracer: '#ffcf8a', noise: 600, knock: 55,
      ammo: 'ammo_shotgun', ammoPerPack: 8,
      desc: 'Full-auto shotgun. Five-pellet blasts at a punishing rate — clear a room without pumping.',
    },
    marksman: {
      id: 'marksman', name: 'Longbow Marksman', short: 'LONG', cat: 'weapon', rarity: 'epic',
      value: 1500, weight: 4.6, maxStack: 1, icon: 'marksman',
      damage: 64, fireRate: 2.0, magSize: 6, reserve: 18, reloadTime: 1.9,
      spread: 0.006, moveSpread: 0.032, speed: 2300, range: 1550,
      recoil: 2.3, bulletR: 3.6, tracer: '#9fe8ff', noise: 720, knock: 210,
      pierce: 1,
      ammo: 'ammo_dmr', ammoPerPack: 10,
      desc: 'Heavy piercing marksman rifle. Every shot punches through one target; make each count.',
    },
    helix: {
      id: 'helix', name: 'Helix Repeater', short: 'HELIX', cat: 'weapon', rarity: 'epic',
      value: 2400, weight: 5.4, maxStack: 1, icon: 'helix',
      damage: 24, fireRate: 7.6, magSize: 30, reserve: 60, reloadTime: 2.35,
      spread: 0.032, moveSpread: 0.028, speed: 1800, range: 1200,
      recoil: 0.9, bulletR: 3.3, tracer: '#8fe8ff', noise: 600, knock: 110,
      pierce: 1,
      ammo: 'ammo_lmg', ammoPerPack: 60,
      desc: 'Prototype piercing repeater. Twin magnetic coils drive rounds through one target each.',
    },

    // ---- Mk II weapon upgrades (bench only) ----
    pistol_mk2: {
      id: 'pistol_mk2', name: 'P-9 Sidearm Mk II', short: 'P-9 II', cat: 'weapon', rarity: 'uncommon',
      value: 260, weight: 2.1, maxStack: 1, icon: 'pistol', mk: 2,
      damage: 20, fireRate: 8.6, magSize: 14, reserve: 42, reloadTime: 1.0,
      spread: 0.026, moveSpread: 0.016, speed: 1420, range: 880,
      recoil: 0.7, bulletR: 3, tracer: '#ffe0a0', noise: 440, knock: 95,
      ammo: 'ammo_pistol', ammoPerPack: 24,
      desc: 'Match-grade P-9 with a ported barrel. Hits like a carbine and still fits in a side holster.',
    },
    smg_mk2: {
      id: 'smg_mk2', name: 'Viper SMG Mk II', short: 'SMG II', cat: 'weapon', rarity: 'rare',
      value: 620, weight: 3.1, maxStack: 1, icon: 'smg', mk: 2,
      damage: 12.5, fireRate: 14, magSize: 36, reserve: 72, reloadTime: 1.2,
      spread: 0.044, moveSpread: 0.026, speed: 1320, range: 800,
      recoil: 0.48, bulletR: 2.8, tracer: '#ffd28a', noise: 500, knock: 55,
      ammo: 'ammo_smg', ammoPerPack: 45,
      desc: 'Tuned Viper with a heavier bolt and extended mag. Tighter bursts, longer reach.',
    },
    rifle_mk2: {
      id: 'rifle_mk2', name: 'Ranger AR Mk II', short: 'AR II', cat: 'weapon', rarity: 'rare',
      value: 880, weight: 3.7, maxStack: 1, icon: 'rifle', mk: 2,
      damage: 22, fireRate: 9.2, magSize: 28, reserve: 84, reloadTime: 1.45,
      spread: 0.024, moveSpread: 0.02, speed: 1520, range: 1100,
      recoil: 0.9, bulletR: 3.2, tracer: '#ffd28a', noise: 540, knock: 120,
      ammo: 'ammo_rifle', ammoPerPack: 48,
      desc: 'Blueprinted Ranger with a stabilised barrel and larger mag. The dependable all-rounder, upgraded.',
    },
    shotgun_mk2: {
      id: 'shotgun_mk2', name: 'Breacher 12 Mk II', short: 'SG II', cat: 'weapon', rarity: 'epic',
      value: 1300, weight: 4.1, maxStack: 1, icon: 'shotgun', mk: 2,
      damage: 10, pellets: 8, fireRate: 2.0, magSize: 7, reserve: 14, reloadTime: 1.75,
      spread: 0.17, moveSpread: 0.035, speed: 1200, range: 560,
      recoil: 2.0, bulletR: 3.4, tracer: '#ffcf8a', noise: 640, knock: 175,
      ammo: 'ammo_shotgun', ammoPerPack: 8,
      desc: 'Eight-pellet Breacher with a tightened choke and one extra shell. Still rules the doorway.',
    },
    dmr_mk2: {
      id: 'dmr_mk2', name: 'Longshot DMR Mk II', short: 'DMR II', cat: 'weapon', rarity: 'epic',
      value: 1600, weight: 4.3, maxStack: 1, icon: 'dmr', mk: 2,
      damage: 58, fireRate: 3.6, magSize: 9, reserve: 18, reloadTime: 1.6,
      spread: 0.009, moveSpread: 0.028, speed: 2150, range: 1500,
      recoil: 1.7, bulletR: 3.4, tracer: '#9fe0ff', noise: 620, knock: 190,
      pierce: 1,
      ammo: 'ammo_dmr', ammoPerPack: 10,
      desc: 'Overbored Longshot with match rounds that punch through one target. Faster follow-up shots.',
    },
    lmg_mk2: {
      id: 'lmg_mk2', name: 'Bulwark LMG Mk II', short: 'LMG II', cat: 'weapon', rarity: 'legendary',
      value: 2600, weight: 6.2, maxStack: 1, icon: 'lmg', mk: 2,
      damage: 19, fireRate: 12, magSize: 70, reserve: 105, reloadTime: 2.6,
      spread: 0.045, moveSpread: 0.03, speed: 1450, range: 1050,
      recoil: 0.75, bulletR: 3.4, tracer: '#ffb066', noise: 620, knock: 100,
      ammo: 'ammo_lmg', ammoPerPack: 60,
      desc: 'Belt-fed Bulwark with a cooled barrel and a seventy-round box. Sustained fire that never quits.',
    },
    rail_mk2: {
      id: 'rail_mk2', name: 'Arc Lance Mk II', short: 'RAIL II', cat: 'weapon', rarity: 'legendary',
      value: 5200, weight: 5.2, maxStack: 1, icon: 'rail', mk: 2,
      damage: 135, fireRate: 1.7, magSize: 6, reserve: 12, reloadTime: 2.0,
      spread: 0.006, moveSpread: 0.022, speed: 2500, range: 1700,
      recoil: 2.4, bulletR: 5.2, tracer: '#d8b8ff', noise: 700, knock: 280,
      pierce: 3,
      ammo: 'ammo_rail', ammoPerPack: 6,
      desc: 'Overcharged Arc Lance. Slugs skewer three targets in a line and hit like orbital debris.',
    },

    // ---- armor
    vest: {
      id: 'vest', name: 'Padded Vest', cat: 'armor', rarity: 'common',
      value: 180, weight: 3.0, maxStack: 1, bonusHp: 25, dr: 0.10,
      desc: 'Kevlar pads and ceramic inserts. +25 vitals, 10% damage resistance.',
    },
    rig: {
      id: 'rig', name: 'Combat Rig', cat: 'armor', rarity: 'uncommon',
      value: 460, weight: 4.5, maxStack: 1, bonusHp: 45, dr: 0.18,
      desc: 'Plated chest rig with trauma padding. +45 vitals, 18% damage resistance.',
    },
    plates: {
      id: 'plates', name: 'Reactive Plates', cat: 'armor', rarity: 'rare',
      value: 980, weight: 6.0, maxStack: 1, bonusHp: 70, dr: 0.25,
      desc: 'Layered reactive plating. +70 vitals, 25% damage resistance.',
    },
    exo: {
      id: 'exo', name: 'Aegis Exo-Frame', cat: 'armor', rarity: 'epic',
      value: 2100, weight: 8.0, maxStack: 1, bonusHp: 100, dr: 0.32,
      desc: 'Powered exo-frame with ablative shell. +100 vitals, 32% damage resistance.',
    },
    titan: {
      id: 'titan', name: 'Titan Warframe', cat: 'armor', rarity: 'legendary',
      value: 4200, weight: 9.0, maxStack: 1, bonusHp: 140, dr: 0.40,
      desc: 'Pre-collapse heavy warframe. +140 vitals, 40% damage resistance.',
    },
  };

  // Resolve a few ids up-front for fast access.
  Object.keys(RS.ITEMS).forEach(function (id) {
    const it = RS.ITEMS[id];
    it.id = id;
    if (!it.icon) it.icon = id;
  });

  RS.Items = {
    get: function (id) { return RS.ITEMS[id] || null; },
    all: function () { return RS.ITEMS; },
    rarity: function (id) {
      const it = RS.ITEMS[id];
      return RS.RARITY[it ? it.rarity : 'common'] || RS.RARITY.common;
    },
    icon: function (id, cls) {
      const it = RS.ITEMS[id];
      const name = (it && it.icon) || id;
      return RS.Icons.svg(ICONS[name] ? name : 'crate', cls);
    },
    catLabel: function (def) {
      switch (def.cat) {
        case 'material': return 'Material';
        case 'consumable': return 'Consumable';
        case 'weapon': return 'Weapon';
        case 'armor': return 'Armor';
        case 'ammo': return 'Ammo';
      }
      return 'Item';
    },
    weaponNameForAmmo: function (ammoId) {
      const ids = Object.keys(RS.ITEMS);
      for (let i = 0; i < ids.length; i++) {
        const d = RS.ITEMS[ids[i]];
        if (d.cat === 'weapon' && d.ammo === ammoId) return d.name;
      }
      return '';
    },
    fmtValue: function (n) {
      const v = Math.max(0, Math.round(n || 0));
      return '$' + String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    },
    fmtWeight: function (w) {
      return (Math.round(w * 10) / 10).toFixed(1) + ' kg';
    },
    // Short stat line used in lists / slots.
    summary: function (def) {
      if (def.cat === 'weapon') {
        const dmg = def.pellets ? def.damage + '×' + def.pellets : String(def.damage);
        return 'DMG ' + dmg + ' · ' + def.fireRate + '/s · MAG ' + def.magSize;
      }
      if (def.cat === 'armor') return '+' + def.bonusHp + ' HP · ' + Math.round(def.dr * 100) + '% RES';
      if (def.cat === 'consumable') return 'HEALS ' + def.heal;
      if (def.cat === 'ammo') return '+' + def.rounds + ' rounds';
      return RS.RARITY[def.rarity].name + ' material';
    },
    // Detail stat rows for the item sheet.
    stats: function (def) {
      const rows = [];
      if (def.cat === 'weapon') {
        rows.push(['Damage', def.pellets ? def.damage + ' × ' + def.pellets + ' pellets' : String(def.damage)]);
        rows.push(['Fire rate', def.fireRate + ' / s']);
        rows.push(['Magazine', String(def.magSize)]);
        rows.push(['Reload', def.reloadTime.toFixed(2) + ' s']);
        rows.push(['Range', def.range >= 1200 ? 'Long' : (def.range >= 900 ? 'Medium' : 'Short')]);
        const ammoDef = RS.ITEMS[def.ammo];
        rows.push(['Ammo', ammoDef ? ammoDef.name : '—']);
        if (def.pierce) rows.push(['Trait', 'Pierces ' + def.pierce + ' targets']);
        if (def.mk) rows.push(['Variant', 'Mk ' + def.mk + ' upgrade']);
      } else if (def.cat === 'armor') {
        rows.push(['Vitals', '+' + def.bonusHp]);
        rows.push(['Resistance', Math.round(def.dr * 100) + '%']);
      } else if (def.cat === 'consumable') {
        rows.push(['Restores', def.heal + ' vitals']);
        rows.push(['Use', 'In raid: H key / HEAL button']);
      } else if (def.cat === 'ammo') {
        rows.push(['Rounds', '+' + def.rounds]);
        rows.push(['Fits', RS.Items.weaponNameForAmmo(def.id) || '—']);
      } else {
        rows.push(['Type', 'Crafting material']);
      }
      return rows;
    },
  };
})();

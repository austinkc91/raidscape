// Raidscape — data-driven dark-fantasy item definitions, rarity tiers, affixes and crisp SVG icons.
(function () {
  const RS = window.RS = window.RS || {};

  // ---------------------------------------------------------------- rarity
  RS.RARITY = {
    common:    { name: 'Common',    color: '#9fb0c2', soft: 'rgba(159,176,194,.15)' },
    uncommon:  { name: 'Magic',     color: '#5fe0a0', soft: 'rgba(95,224,160,.15)' },
    rare:      { name: 'Rare',      color: '#4da3ff', soft: 'rgba(77,163,255,.16)' },
    epic:      { name: 'Epic',      color: '#c07bff', soft: 'rgba(192,123,255,.16)' },
    legendary: { name: 'Legendary', color: '#ffb347', soft: 'rgba(255,179,71,.17)' },
  };
  RS.RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

  // ---------------------------------------------------------------- spells
  RS.SPELLS = {
    firebolt:       { name: 'Firebolt',        color: '#ffb056' },
    frostshard:     { name: 'Frost Shard',     color: '#8fe4ff' },
    arcanemissile:  { name: 'Arcane Missile',  color: '#c9a4ff' },
    chainlightning: { name: 'Chain Lightning', color: '#ffe66a' },
    firestorm:      { name: 'Firestorm',       color: '#ff7a3c' },
    voidlance:      { name: 'Void Lance',      color: '#b07bff' },
    frostbolt:      { name: 'Glacial Bolt',    color: '#9ae8ff' },
    cinderburst:    { name: 'Cinder Burst',    color: '#ff9a4d' },
    thunderbolt:    { name: 'Thunder Orb',     color: '#ffe27a' },
    tempestbolt:    { name: 'Tempest Bolt',    color: '#8fdcff' },
    arrow:          { name: 'Ashwood Arrow',   color: '#e8d2a0' },
    moonarrow:      { name: 'Moonlit Arrow',   color: '#cfe9ff' },
    stormarrow:     { name: 'Storm Arrow',     color: '#a6e6ff' },
  };

  // ---------------------------------------------------------------- icons
  // Inline SVG bodies (24x24 viewBox). Stroke/fill colours come from CSS.
  const ICONS = {
    // materials
    scrap_metal: '<path d="M3.5 8.5 9 5l4.5 1.8L18 5l2.5 1.8v9.4L16 19l-4.6-1.6L6 19l-2.5-1.6z"/><path d="M7.5 10.5l3 1M12.5 14l4-1.4"/><circle cx="16.6" cy="9.2" r=".9" fill="currentColor" stroke="none"/>',
    wiring: '<path d="M5.5 6v2.6c0 2.6 2.8 3 6.5 3s6.5.4 6.5 3V18"/><path d="M5.5 11.4c0 1.8 2 2.2 4 2.2"/><rect x="3" y="3" width="5" height="3" rx="1"/><rect x="16" y="18" width="5" height="3" rx="1"/><path d="M12 11.6V8.4M12 12.4v3.2"/>',
    ore: '<path d="M4.5 15.5 6.5 8 11 4.5l6 2.5 2.5 7-4 5H8.5z"/><path d="M8.5 10.5l4 2 4.5-3.2M12.5 12.5l1 5.5"/><path d="M15.5 6.5l1 4"/>',
    circuit: '<rect x="6" y="3.5" width="12" height="17" rx="2"/><path d="M12 6.8l1.4 3.1 3.1 1.4-3.1 1.4L12 15.8l-1.4-3.1-3.1-1.4 3.1-1.4z" fill="currentColor" stroke="none" opacity=".5"/><path d="M12 6.8l1.4 3.1 3.1 1.4-3.1 1.4L12 15.8l-1.4-3.1-3.1-1.4 3.1-1.4z"/><path d="M9 17.6h6" opacity=".6"/>',
    coolant: '<path d="M12 2.8v18.4M3.8 7.2l16.4 9.6M20.2 7.2 3.8 16.8"/><path d="M12 7.2 9.2 4.4M12 7.2l2.8-2.8M12 16.8l-2.8 2.8M12 16.8l2.8 2.8"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    rare_core: '<path d="M12 2.5 20 7v10l-8 4.5L4 17V7z"/><path d="M12 7l4.2 2.5v5L12 17l-4.2-2.5v-5z" fill="currentColor" stroke="none" opacity=".32"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/>',
    void_core: '<path d="M12 20.5S4 15.5 4 9.5A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 8 2.5c0 6-8 11-8 11z"/><path d="M12 8.5v8M9 11.5l3 2 3-2" opacity=".7"/>',
    biogel: '<path d="M12 3.5c3.4 4.2 6.4 6.9 6.4 10.6a6.4 6.4 0 0 1-12.8 0C5.6 10.4 8.6 7.7 12 3.5z"/><path d="M12 9.5v8.5M9.4 13.2l2.6-2.2 2.6 2.2" opacity=".7"/>',
    logs: '<ellipse cx="6" cy="14" rx="2.4" ry="3"/><path d="M6 11h12v6H6z"/><ellipse cx="18" cy="14" rx="2.4" ry="3"/><ellipse cx="6" cy="14" rx="1" ry="1.5"/><ellipse cx="9" cy="7" rx="2.4" ry="3"/><path d="M9 4h9v6H9z"/><ellipse cx="18" cy="7" rx="2.4" ry="3"/><ellipse cx="9" cy="7" rx="1" ry="1.5"/>',
    herb: '<path d="M12 21V8.6"/><path d="M12 12.4c-3.6 0-6.2-2.2-6.8-5.8 3.6-.4 6.4 1.4 6.8 5.8z"/><path d="M12 16.2c3.6 0 6.2-2.2 6.8-5.8-3.6-.4-6.4 1.4-6.8 5.8z"/><path d="M12 8.4c.2-3 1.7-4.8 4.2-5.6" opacity=".6"/>',
    fish: '<path d="M3.5 12c3-4.8 7.6-6 11-5 2.8.8 4.6 2.8 5.6 5-1 2.2-2.8 4.2-5.6 5-3.4 1-8-.2-11-5z"/><circle cx="15.8" cy="10.8" r="1.1" fill="currentColor" stroke="none"/><path d="M8.4 8.6c1.2 1.1 1.2 5.8 0 6.8" opacity=".7"/><path d="M20.5 12l1.8-2.8v5.6z" fill="currentColor" stroke="none" opacity=".6"/>',
    ether: '<path d="M9.5 3.5h5M10.5 3.5v4.2L6 17.2a2.2 2.2 0 0 0 2 3h8a2.2 2.2 0 0 0 2-3l-4.5-9.5V3.5"/><path d="M8.2 14.5c2.4-1.6 4.2 1.4 6.4 0 .8-.5 1.4-.4 2-.2" opacity=".7"/>',
    alloy_plate: '<path d="M3.6 9.2 12 4.6l8.4 4.6v5.4L12 19.2l-8.4-4.6z"/><path d="M3.6 9.2 12 13.8l8.4-4.6M12 13.8v5.4"/><path d="M12 7l1.3 2.2 2.4.4-1.8 1.5.5 2.5L12 12.4l-2.4 1.2.5-2.5-1.8-1.5 2.4-.4z" fill="currentColor" stroke="none" opacity=".5"/>',
    soul_gem: '<path d="M12 2.6 19.4 8 16.3 20h-8.6L4.6 8z"/><path d="M12 6.6 15.9 9.4 14.4 16h-4.8L8.1 9.4z" fill="currentColor" stroke="none" opacity=".4"/><circle cx="12" cy="11.4" r="2.1" fill="currentColor" stroke="none"/><path d="M12 2.6v3.4M7.2 11.2l3.5-1.8" opacity=".55"/>',
    rune_fire: '<path d="M12 2.8 20 8v8l-8 5.2L4 16V8z"/><path d="M12 8.2c1.2 1.4 2.2 2.5 2.2 4a2.2 2.2 0 0 1-4.4 0c0-1.5 1-2.6 2.2-4z" fill="currentColor" stroke="none" opacity=".6"/>',
    rune_frost: '<path d="M12 2.8 20 8v8l-8 5.2L4 16V8z"/><path d="M12 7.6v8.8M8.4 9.6l7.2 6.8M15.6 9.6l-7.2 6.8" opacity=".7"/>',
    rune_storm: '<path d="M12 2.8 20 8v8l-8 5.2L4 16V8z"/><path d="M12.8 7.2 9.6 12h2.6l-.9 4 3.6-5.2h-2.6z" fill="currentColor" stroke="none" opacity=".7"/>',
    rune_void: '<path d="M12 2.8 20 8v8l-8 5.2L4 16V8z"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" opacity=".55"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
    // consumables
    bandage: '<path d="M4 15.5c2-3.5 5-5.5 8-5.5s6 2 8 5.5c-2 1.5-4.5 2.5-8 2.5s-6-1-8-2.5z"/><path d="M8 10.5c1-2 2.4-3.2 4-3.2s3 1.2 4 3.2"/><path d="M9.5 14h5M12 12v4" opacity=".7"/>',
    medkit: '<path d="M9.5 3.5h5M10.5 3.5v3.4L7 13.8A2.2 2.2 0 0 0 8.8 17h6.4a2.2 2.2 0 0 0 1.8-3.2L13.5 6.9V3.5"/><path d="M12 10v4M10 12h4" opacity=".8"/>',
    stim: '<path d="M10 3.5h4M10.5 3.5v3.8L7 15.2A2 2 0 0 0 8.8 18h6.4a2 2 0 0 0 1.8-2.8L13.5 7.3V3.5"/><path d="M8.2 13.5h7.6"/>',
    mana_potion: '<path d="M9.5 3.5h5M10.5 3.5v4.2L6 17.2a2.2 2.2 0 0 0 2 3h8a2.2 2.2 0 0 0 2-3l-4.5-9.5V3.5"/><path d="M8.2 14.5c2.4-1.6 4.2 1.4 6.4 0 .8-.5 1.4-.4 2-.2"/>',
    greater_mana: '<path d="M9.5 3.5h5M10.5 3.5v3.4L7 13.8A2.4 2.4 0 0 0 9 17.5h6a2.4 2.4 0 0 0 2-3.7l-3.5-6.9V3.5"/><path d="M12 10.2l1 2.1 2.3.3-1.7 1.5.5 2.1L12 15l-2.1 1.2.5-2.1-1.7-1.5 2.3-.3z" fill="currentColor" stroke="none" opacity=".55"/>',
    // weapons
    wand: '<path d="M4 20l11.5-11.5"/><path d="M15.5 8.5l3-3"/><path d="M18.5 2.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="currentColor" stroke="none"/><path d="M5 15.5l3.5 3.5" opacity=".5"/>',
    orb: '<circle cx="12" cy="11.5" r="7"/><path d="M8.2 9.6a5.6 5.6 0 0 1 4.2-3" opacity=".7"/><circle cx="12" cy="11.5" r="2.4" fill="currentColor" stroke="none" opacity=".6"/><path d="M6 20.5h12"/>',
    staff: '<path d="M7.5 21.5 14.5 5"/><circle cx="15.8" cy="3.4" r="2.1"/><circle cx="15.8" cy="3.4" r=".9" fill="currentColor" stroke="none"/><path d="M10.5 12.5l3.6 1.6" opacity=".6"/><path d="M8.5 21.5h3"/>',
    tome: '<path d="M4 5.5c2.6-1.2 5.3-1.2 8 0 2.7-1.2 5.4-1.2 8 0v13c-2.6-1.2-5.3-1.2-8 0-2.7-1.2-5.4-1.2-8 0z"/><path d="M12 5.5v13"/><path d="M12 8.5l1 2 2 .3-1.5 1.4.4 2-1.9-1-1.9 1 .4-2L10 9l2-.3z" fill="currentColor" stroke="none" opacity=".5"/>',
    staff_inferno: '<path d="M7.5 21.5 14.5 5"/><path d="M15.5 2.2c1.6 2 2.8 3.4 2.8 5.3a2.8 2.8 0 0 1-5.6 0c0-1.9 1.2-3.3 2.8-5.3z" fill="currentColor" stroke="none" opacity=".55"/><path d="M15.5 2.2c1.6 2 2.8 3.4 2.8 5.3a2.8 2.8 0 0 1-5.6 0c0-1.9 1.2-3.3 2.8-5.3z"/><path d="M8.5 21.5h3"/>',
    staff_void: '<path d="M7.5 21.5 14.5 5"/><path d="M15.5 1.8l3.4 2.1v4.2l-3.4 2.1-3.4-2.1V3.9z"/><circle cx="15.5" cy="5" r="1.4" fill="currentColor" stroke="none"/><path d="M8.5 21.5h3"/>',
    wand_glacial: '<path d="M4 20l9.5-9.5"/><path d="M17.5 3.5v6M14.5 4.7l6 4.2M20.5 4.7l-6 4.2"/><circle cx="17.5" cy="6.5" r="1.3" fill="currentColor" stroke="none"/>',
    sword: '<path d="M19.5 3.5l.9 2.6-2.6.9L7.5 17.5l-2-2L15.5 5z"/><path d="M4.5 14.5l5 5M3 21l3.5-3.5"/>',
    scimitar: '<path d="M18.5 3.2c.6 2.4-.2 4.7-1.9 6.7-1.9 2.2-5.4 3.9-9.6 4.6"/><path d="M5 11.5c2.9 1.4 5.7 1.4 8.3.5"/><path d="M4.2 13.4l3.2 3.8 2.6-2.1-2.1-3.4z"/><path d="M6.6 17.6l-2 3.4"/>',
    axe: '<path d="M4 20L17 7"/><path d="M14 4l4.5-1.5L20 7l-1.5 4.5L13 9z" fill="currentColor" stroke="none" opacity=".35"/><path d="M14 4l4.5-1.5L20 7l-1.5 4.5L13 9z"/><path d="M4 20l3-3"/>',
    mace: '<path d="M4 20l8-8"/><circle cx="16" cy="8" r="4.6"/><path d="M16 2v2.4M16 11.6V14M10 8h2.4M19.6 8H22M12 4l1.6 1.6M20 12l1.6 1.6M20 4l-1.6 1.6M12 12l-1.6-1.6" opacity=".7"/>',
    shortbow: '<path d="M7 3.5c4.5 2.6 4.5 14.4 0 17"/><path d="M9 12h10M15.5 8.5 19 12l-3.5 3.5"/><path d="M7 5.5l2 .8M7 18.5l2-.8" opacity=".5"/>',
    longbow: '<path d="M7 2.5c5 3 5 15.5 0 19"/><path d="M9 12h12M16 8.5 19.5 12 16 15.5"/><path d="M7 5.5l2 .8M7 18.5l2-.8" opacity=".5"/>',
    stormbow: '<path d="M6.5 3c4.5 2.7 4.5 14.3 0 17"/><path d="M8.5 12h11M15 8.5 18.5 12 15 15.5"/><path d="M12.8 3.6l-2 4.2h2.4l-1.2 4.4 3.4-5.2h-2.4l1.2-3.4z" fill="currentColor" stroke="none" opacity=".6"/>',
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
    crate: '<path d="M3.5 7.5 12 4l8.5 3.5v9L12 20l-8.5-3.5z"/><path d="M3.5 7.5 12 11l8.5-3.5M12 11v9"/><path d="M12 7.4l1.5 2.6 3 .5-2.2 2 .5 3-2.8-1.5-2.8 1.5.5-3-2.2-2 3-.5z" fill="currentColor" stroke="none" opacity=".55"/>',
    locker: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M12 3v18M7.5 11h2M14.5 11h2M9.5 7h1M13.5 7h1"/>',
    wreckIco: '<path d="M12 2.5 14.5 7h4.8l-3.4 4.2 1.3 5.4L12 13.8l-5.2 2.8 1.3-5.4L4.7 7h4.8z"/><path d="M12 13.8V21M8.5 21h7"/>',
    pile: '<path d="M3.5 16.5c2-3.5 5-5.5 8.5-5.5s6.5 2 8.5 5.5z"/><path d="M7.5 11c.5-2.5 2.4-4 4.5-4s4 1.5 4.5 4"/><path d="M8 19.5h8"/>',
    lock: '<rect x="5.2" y="10.4" width="13.6" height="9.6" rx="2"/><path d="M8.2 10.4V8a3.8 3.8 0 0 1 7.6 0v2.4"/><circle cx="12" cy="15.2" r="1.4" fill="currentColor" stroke="none"/>',
    barrel: '<path d="M7.2 4.5h9.6c1.5 0 2.7 3.4 2.7 7.5s-1.2 7.5-2.7 7.5H7.2C5.7 19.5 4.5 16.1 4.5 12s1.2-7.5 2.7-7.5z"/><path d="M5.2 8.6h13.6M5.2 15.4h13.6"/><path d="M9.2 5v14M14.8 5v14" opacity=".55"/>',
    woodcrate: '<rect x="4" y="5" width="16" height="14" rx="1.2"/><path d="M4 9.4h16M4 14.6h16"/><path d="M8.4 5v14M15.6 5v14" opacity=".55"/><path d="M6.2 7.2 9 5.2h6l2.8 2M6.2 16.8 9 18.8h6l2.8-2" opacity=".6"/>',
    key: '<circle cx="8" cy="8" r="3.6"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none" opacity=".6"/><path d="M10.6 10.6 20 20"/><path d="M15.8 15.8l2.3-2.3M18.2 18.2l2.3-2.3"/>',
    flame: '<path d="M12 2.6c1.2 2.6 4.6 4.4 4.6 8.3a4.6 4.6 0 0 1-9.2 0c0-1.6.8-2.8 1.6-3.6.3 1.3 1 2 1.8 2.4C10.6 7.3 11 4.7 12 2.6z" fill="currentColor" stroke="none" opacity=".35"/><path d="M12 2.6c1.2 2.6 4.6 4.4 4.6 8.3a4.6 4.6 0 0 1-9.2 0c0-1.6.8-2.8 1.6-3.6.3 1.3 1 2 1.8 2.4C10.6 7.3 11 4.7 12 2.6z"/><path d="M9 20.4h6M10.6 22h2.8" opacity=".6"/>',
    journal: '<path d="M5.5 4.2c2-.7 4-.7 6.5.4 2.5-1.1 4.5-1.1 6.5-.4v15.2c-2-.7-4-.7-6.5.4-2.5-1.1-4.5-1.1-6.5-.4z"/><path d="M12 4.6v15.2"/><path d="M7.8 8.2h2M7.8 11.4h2M14.2 8.2h2M14.2 11.4h2M7.8 14.6h2M14.2 14.6h2" opacity=".6"/>',
    shield: '<path d="M12 2.8 19.4 5.6v5.7c0 4.4-2.9 8.2-7.4 9.9-4.5-1.7-7.4-5.5-7.4-9.9V5.6z"/><path d="M12 6.4v11.4M8 9.6h8" opacity=".55"/>',
    bolt: '<path d="M13.4 2.6 5.2 13.6h5.1L8.6 21.4l8.2-11.2h-5l1.6-7.6z" fill="currentColor" stroke="none" opacity=".35"/><path d="M13.4 2.6 5.2 13.6h5.1L8.6 21.4l8.2-11.2h-5l1.6-7.6z"/>',
    mana: '<path d="M12 3.2c3.1 3.9 5.8 6.4 5.8 9.7a5.8 5.8 0 0 1-11.6 0c0-3.3 2.7-5.8 5.8-9.7z"/><path d="M9.5 12.5a2.5 2.5 0 0 0 2.5 2.5" opacity=".7"/>',
    // ability glyphs
    ability_blink: '<path d="M12 3a9 9 0 1 0 9 9"/><path d="M12 7.5l4.5 4.5-4.5 4.5"/><path d="M3.5 4.5l4 1-1 4" opacity=".7"/>',
    ability_frost_nova: '<path d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4M18.7 5.3 5.3 18.7"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" opacity=".5"/>',
    ability_meteor: '<path d="M14 2.5 8 11h4l-1 5 6-8h-4l1-5.5z" fill="currentColor" stroke="none" opacity=".6"/><path d="M14 2.5 8 11h4l-1 5 6-8h-4l1-5.5z"/><circle cx="6" cy="18" r="3.4"/><circle cx="12" cy="20.5" r="2"/>',
    ability_chain_lightning: '<path d="M12 2.5 6.5 11h4l-1.2 5 6.2-8.5h-4L12 2.5z" fill="currentColor" stroke="none" opacity=".4"/><path d="M12 2.5 6.5 11h4l-1.2 5 6.2-8.5h-4L12 2.5z"/><path d="M4 19h3M17 19h3M10.5 17l1.5 3 1.5-3" opacity=".6"/>',
    // skill glyphs
    skill_magic: '<path d="M4 20 14.5 9.5"/><path d="M18 3l1.3 3.2L22.5 7.5l-3.2 1.3L18 12l-1.3-3.2L13.5 7.5l3.2-1.3z" fill="currentColor" stroke="none"/><path d="M6.5 17.5l2 2" opacity=".5"/>',
    skill_melee: '<path d="M5 19l1.8-1.8"/><path d="M7 16.5 18.5 5l1-2.5-2.5 1L5.5 15z"/><path d="M4.5 14.5l4.5 4.5"/>',
    skill_ranged: '<path d="M5 3c4.5 2.8 4.5 15.2 0 18"/><path d="M8 12h13M17 8.5 20.5 12 17 15.5"/><path d="M5 5l2 .9M5 19l2-.9" opacity=".5"/>',
    skill_scavenging: '<circle cx="10.4" cy="10.4" r="6.1"/><path d="M14.9 14.9 20.6 20.6"/><path d="M10.4 7.3l3.1 3.1-3.1 3.1-3.1-3.1z" fill="currentColor" stroke="none" opacity=".55"/>',
    skill_salvaging: '<path d="M4.4 19.6 15.6 8.4"/><path d="M7.6 6.4c4.4-1.2 8.6.4 11.6 4.2l-2.9 2.9c-2.1-2.7-4.9-3.8-7.9-3.2z"/><path d="M14.4 15.4l2.8 2.8M16.6 13.2l2.8 2.8"/>',
    skill_runecrafting: '<path d="M5 19.4 13.6 10.8"/><path d="M11.4 4.2l2.3-1.3 7.4 7.4-1.3 2.3-2.5.4-3-3-3-3z"/><path d="M4.2 16.4l3.4 3.4"/>',
    skill_endurance: '<path d="M13.4 2.6 5.2 13.6h5.1L8.6 21.4l8.2-11.2h-5l1.6-7.6z" fill="currentColor" stroke="none" opacity=".35"/><path d="M13.4 2.6 5.2 13.6h5.1L8.6 21.4l8.2-11.2h-5l1.6-7.6z"/>',
    skill_attack: '<path d="M5 19l1.8-1.8"/><path d="M7 16.5 18.5 5l1-2.5-2.5 1L5.5 15z"/><path d="M4.5 14.5l4.5 4.5"/><path d="M16.5 3.2l3.8 3.8" opacity=".55"/>',
    skill_strength: '<path d="M12 2.6v18.8M4.4 8.6h15.2M4.4 15.4h15.2"/><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" opacity=".45"/><path d="M8.4 4.4h7.2M8.4 19.6h7.2"/>',
    skill_defence: '<path d="M12 3 20 5.8v6.4c0 4.4-3.2 7.6-8 8.8-4.8-1.2-8-4.4-8-8.8V5.8z"/><path d="M12 7.6l2.6 2.7-2.6 3.3-2.6-3.3z" fill="currentColor" stroke="none" opacity=".55"/>',
    skill_hitpoints: '<path d="M12 20.5S4 15.4 4 9.4A4.1 4.1 0 0 1 12 6.9a4.1 4.1 0 0 1 8 2.5c0 6-8 11.1-8 11.1z"/><path d="M7 11.4h2.4l1.2-2.6 1.5 5 1.3-2.4H17" opacity=".7"/>',
    skill_crafting: '<path d="M4.5 19.5l3-3M8.5 15.5l7-7"/><path d="M12.6 4.4l2.2-2.2 6.9 6.9-2.2 2.2z"/><path d="M9.8 7.2l3.8 3.8-2.2 2.2-3.8-3.8z" fill="currentColor" stroke="none" opacity=".5"/>',
    skill_smithing: '<path d="M3.6 13.4c2.6-2.8 5.6-4.2 9-4.2 2 0 3.4.8 4 2.2 2.4 0 4.2 1.4 4.6 3.4H4.4c-.6-1-.8-1.4-.8-1.4z"/><path d="M11 5.4l2.2-2.6 2 1.6-2 2.8z"/><path d="M5 19.8h14"/>',
    skill_agility: '<path d="M5 19.4c2.6-4.8 5.4-7.6 9-10.4 1.5-1.2 2.6-2.6 3.4-4.6"/><path d="M15.2 3.4l4 1.6-1.8 3.6z"/><path d="M6.8 8.2l4.8 1.8M10.6 13.6l5.2 1.2" opacity=".65"/>',
    prayer: '<path d="M12 2.6l1.5 4.2 4.3.2-3.3 2.7 1.1 4.1L12 11.1 8.4 13.8l1.1-4.1L6.2 7l4.3-.2z"/><path d="M8.6 15.2c0 1.8 1.5 3.4 3.4 4.8 1.9-1.4 3.4-3 3.4-4.8"/>',
    // discovery / atlas glyphs
    disc_biome: '<path d="M2.8 19.8 8.8 7.6l4.2 6.4 2.4-3.4 6.4 9.2z"/><circle cx="18.6" cy="5.4" r="2.1"/><path d="M7 19.8l1.8-3.9 1.8 2.5" opacity=".6"/>',
    disc_landmark: '<path d="M7.6 21V6.6h8.8V21"/><path d="M7.6 6.6V3.2h2.5v1.7h3.8V3.2h2.5v3.4"/><path d="M10.8 9.6h2.4v2.4h-2.4zM10.2 21v-3.6h3.6V21"/><path d="M17.8 2.6h3.6l-1.2 1.5 1.2 1.5h-3.6"/>',
    disc_village: '<path d="M3.6 11.6 12 4l8.4 7.6"/><path d="M6.2 10.2V20.4h11.6V10.2"/><path d="M10 20.4v-5.2h4v5.2"/><path d="M9 12.6h1.5M13.5 12.6H15" opacity=".7"/>',
    disc_lair: '<path d="M4.2 19.4 5.6 8.4l4 3.6L12 6l2.4 6 4-3.6 1.4 11z"/><path d="M4.8 16h14.4"/><circle cx="12" cy="12.6" r="1.2" fill="currentColor" stroke="none"/>',
    disc_cave: '<path d="M3.8 20.6V12c0-4.5 3.5-7.8 8.2-7.8s8.2 3.3 8.2 7.8v8.6z"/><path d="M8.4 20.6v-6.2c0-2.5 1.5-4.1 3.6-4.1s3.6 1.6 3.6 4.1v6.2" fill="currentColor" stroke="none" opacity=".35"/>',
    disc_extraction: '<path d="M12 2.8v3.6M12 17.6v3.6M2.8 12h3.6M17.6 12h3.6"/><circle cx="12" cy="12" r="5.3"/><path d="M12 8.6 15 12l-3 3.4L9 12z" fill="currentColor" stroke="none" opacity=".6"/>',
    disc_spawn: '<path d="M12 2.8v13.6M7.2 11.4 12 16.2l4.8-4.8"/><path d="M4.2 20.6h15.6"/>',
    disc_hot: '<circle cx="12" cy="12" r="8.4" stroke-dasharray="3 2.4"/><path d="M12 6.4c1.4 2 3 3.5 3 5.8a3 3 0 0 1-6 0c0-2.3 1.6-3.8 3-5.8z" fill="currentColor" stroke="none" opacity=".6"/>',
    disc_map: '<path d="M3.6 5.8 9 4l6 1.8L20.4 4v14.2L15 20l-6-1.8L3.6 20z"/><path d="M9 4v14.2M15 5.8V20"/><circle cx="12" cy="11.2" r="2.1" fill="currentColor" stroke="none" opacity=".5"/>',
    // contract / objective glyphs
    scroll: '<path d="M6.4 3.6h9.2a2.4 2.4 0 0 1 2.4 2.4v13.2a2.2 2.2 0 0 1-2.2 2.2H7.2a2.4 2.4 0 0 1-2.4-2.4V5.6"/><path d="M6.4 3.6a2 2 0 0 1 2 2v.9"/><path d="M8.4 8.2h6.8M8.4 11.2h6.8M8.4 14.2h4.4"/>',
    contract_boss: '<path d="M4.4 19.4V9.6l4 2.8L12 5.4l3.6 7 4-2.8v9.8z"/><path d="M4.4 16.2h15.2"/><circle cx="12" cy="13.2" r="1.5" fill="currentColor" stroke="none" opacity=".7"/><path d="M8 19.4v2M16 19.4v2"/>',
    contract_harvest: '<path d="M4.6 19.4 13.8 10.2"/><path d="M12.4 7.4c2.2-1.2 4.8-1.6 7.2-1.2.4 2.4 0 5-1.2 7.2-.5.9-1.2 1.6-2.1 2.1l-2-2c.4-1 .7-2 1.1-2.8l-3.4-1.2z"/><path d="M9.4 14.6l-2.8 2.8a1.6 1.6 0 1 1-2.3-2.3l2.8-2.8"/>',
    contract_camp: '<path d="M12 3.2 21 19.4H3z"/><path d="M12 8.2v6.8"/><path d="M9.2 15.4 12 19.4l2.8-4z" fill="currentColor" stroke="none" opacity=".45"/>',
    contract_unlock: '<rect x="4.6" y="10.6" width="14.8" height="9.4" rx="1.8"/><path d="M8.2 10.6V7.8a3.8 3.8 0 0 1 7.6 0v1.2"/><path d="M9.2 7.6a3.8 3.8 0 0 1 6.6-2.3"/><circle cx="12" cy="15.3" r="1.5"/><path d="M12 16.8v1.6"/>',
    contract_dungeon: '<path d="M3.8 20.4V12.2C3.8 7.6 7.4 4.2 12 4.2s8.2 3.4 8.2 8v8.2z"/><path d="M8.6 20.4v-6.2c0-2.4 1.5-4 3.4-4s3.4 1.6 3.4 4v6.2"/><path d="M12 14.2v3.6" opacity=".6"/>',
  };
  RS.ICON_BODIES = ICONS;

  RS.Icons = {
    svg: function (name, cls) {
      const body = ICONS[name] || ICONS.crate;
      return '<svg class="ico-svg' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
    },
    has: function (name) { return !!ICONS[name]; },
  };

  // ---------------------------------------------------------------- affixes
  // Rolled prefixes that enchant looted weapons and armour. Variants are
  // generated below as distinct item ids (`base~affix`) so stash, loadout,
  // crafting and save code can treat them like any other item.
  RS.AFFIXES = {
    weapon: [
      { id: 'blazing', name: 'Blazing', short: 'Blazing', desc: 'Veins of dragonfire strengthen its strikes', mods: { damage: 0.15 } },
      { id: 'swift',   name: 'Swift',   short: 'Swift',   desc: 'Lighter bindings quicken each cast',          mods: { fireRate: 0.12, manaCost: -0.1 } },
      { id: 'prism',   name: 'Prismatic', short: 'Prism', desc: 'A deeper well of mana hums within',          mods: { manaPool: 8, manaRegen: 0.12 } },
      { id: 'piercing', name: 'Piercing', short: 'Pierce', desc: 'Its bolts slip through ward and bone',       mods: { pierce: 1 } },
      { id: 'focused', name: 'Focused', short: 'Focused', desc: 'Tightened focus sharpens every aim',         mods: { spread: -0.25 } },
    ],
    armor: [
      { id: 'warded', name: 'Warded', short: 'Warded', desc: 'Ward sigils turn aside hostile magic', mods: { dr: 0.04 } },
      { id: 'vital',  name: 'Vital',  short: 'Vital',  desc: 'Lifespring runes fortify the wearer',   mods: { bonusHp: 18 } },
      { id: 'arcane', name: 'Arcane', short: 'Arcane', desc: 'Aether-charged lining deepens mana',     mods: { manaBonus: 15 } },
    ],
  };

  // ---------------------------------------------------------------- items
  // cat: material | consumable | weapon | armor
  // Weapons carry their combat stats directly (combat reads player.weapon.def).
  // kind: magic (spell casting) | melee (blade swing) | ranged (bow shot).
  const ITEMS = RS.ITEMS = {
    // ---- materials
    coins: {
      id: 'coins', name: 'Coins', cat: 'material', rarity: 'common',
      value: 1, weight: 0.01, maxStack: 9999, icon: 'coin',
      desc: 'Stamped gold pieces carried by monsters and sealed in chests. Spend them at the camp bank to fund your next raid.',
    },
    key: {
      id: 'key', name: 'Iron Key', cat: 'material', rarity: 'uncommon',
      value: 90, weight: 0.25, maxStack: 5, icon: 'key',
      desc: 'A warded iron key stamped with old sigils. Opens locked chests and vaults; consumed when turned, and lost if you fall in the raid.',
    },
    scrap_metal: {
      id: 'scrap_metal', name: 'Iron Bar', cat: 'material', rarity: 'common',
      value: 14, weight: 2.0, maxStack: 20,
      desc: 'A smithed iron bar pulled from ruins and fallen armour. The bread and butter of the crypt.',
    },
    wiring: {
      id: 'wiring', name: 'Silver Thread', cat: 'material', rarity: 'common',
      value: 22, weight: 0.8, maxStack: 20,
      desc: 'Fine silver thread stripped from dead constructs and old shrines. Light, common and always worth carrying.',
    },
    ore: {
      id: 'ore', name: 'Rune Ore', cat: 'material', rarity: 'uncommon',
      value: 38, weight: 2.5, maxStack: 20,
      desc: 'Raw ore veined with faintly glowing crystal. Heavy, but prized by smiths and runewrights.',
    },
    circuit: {
      id: 'circuit', name: 'Glyph Tablet', cat: 'material', rarity: 'uncommon',
      value: 60, weight: 0.6, maxStack: 20,
      desc: 'A stone tablet carved with a complete ward glyph. Small, precious and sought by every runewright.',
    },
    coolant: {
      id: 'coolant', name: 'Frost Crystal', cat: 'material', rarity: 'rare',
      value: 130, weight: 1.2, maxStack: 10,
      desc: 'A shard of ever-cold crystal from the deep crypts. Its chill powers frost magic and protective wards.',
    },
    rare_core: {
      id: 'rare_core', name: 'Arcane Core', cat: 'material', rarity: 'epic',
      value: 340, weight: 0.7, maxStack: 5,
      desc: 'The pulsing heart of a stone golem. Shielded by old sigils and worth a small fortune.',
    },
    void_core: {
      id: 'void_core', name: 'Void Heart', cat: 'material', rarity: 'legendary',
      value: 950, weight: 0.5, maxStack: 3,
      desc: 'A relic of the old necromancers that still hums with void energy. One alone pays for a full loadout.',
    },
    biogel: {
      id: 'biogel', name: 'Healing Sap', cat: 'material', rarity: 'common',
      value: 18, weight: 0.5, maxStack: 20,
      desc: 'Luminous sap drawn from enchanted roots. The base for poultices, salves and tonics.',
    },
    logs: {
      id: 'logs', name: 'Pine Logs', cat: 'material', rarity: 'common',
      value: 14, weight: 1.8, maxStack: 20,
      desc: 'Split from the old pines of Oldwood. Seasoned firewood prized by camp craftsmen.',
    },
    herb: {
      id: 'herb', name: 'Swamp Herb', cat: 'material', rarity: 'uncommon',
      value: 28, weight: 0.4, maxStack: 20,
      desc: 'Bitter bogwort picked from the Mirebog mud. A keen ingredient for salves and poultices.',
    },
    ether: {
      id: 'ether', name: 'Runic Essence', cat: 'material', rarity: 'common',
      value: 26, weight: 0.6, maxStack: 20,
      desc: 'Distilled lunar essence condensed from silver thread and iron bars. Fuels every rune and ward recipe.',
    },
    alloy_plate: {
      id: 'alloy_plate', name: 'Runesteel Plate', cat: 'material', rarity: 'uncommon',
      value: 70, weight: 1.4, maxStack: 20,
      desc: 'Smelted rune ore pressed into a plate and etched with ward sigils. The backbone of armour and weapon crafting.',
    },
    soul_gem: {
      id: 'soul_gem', name: 'Soul Gem', cat: 'material', rarity: 'epic',
      value: 320, weight: 0.4, maxStack: 5,
      desc: 'A trapped ember-soul crystal found in the Ember Foundry and the drowned crypts. Prized by runewrights and worth a fortune in the bank.',
    },

    // ---- consumables (healing and mana)
    bandage: {
      id: 'bandage', name: 'Herbal Poultice', cat: 'consumable', rarity: 'common',
      value: 30, weight: 0.4, maxStack: 5, heal: 25,
      desc: 'Crushed herbs bound in linen. Restores 25 hitpoints.',
    },
    medkit: {
      id: 'medkit', name: 'Spirit Salve', cat: 'consumable', rarity: 'uncommon',
      value: 80, weight: 1.0, maxStack: 3, heal: 55,
      desc: 'A warded salve kit. Restores 55 hitpoints.',
    },
    stim: {
      id: 'stim', name: 'Arcane Tonic', cat: 'consumable', rarity: 'rare',
      value: 160, weight: 0.6, maxStack: 2, heal: 95,
      desc: 'A fast-acting elixir that mends body and spirit. Restores 95 hitpoints in an instant.',
    },
    mana_potion: {
      id: 'mana_potion', name: 'Magic Potion', cat: 'consumable', rarity: 'common',
      value: 40, weight: 0.4, maxStack: 5, restoreMana: 45,
      desc: 'A silver-hued elixir drawn from moonlit springs. Restores 45 mana.',
    },
    greater_mana: {
      id: 'greater_mana', name: 'Grand Magic Potion', cat: 'consumable', rarity: 'uncommon',
      value: 120, weight: 0.6, maxStack: 3, restoreMana: 110,
      desc: 'Concentrated aether in a stoppered vial. Restores 110 mana.',
    },
    fish: {
      id: 'fish', name: 'Silverwater Fish', cat: 'consumable', rarity: 'common',
      value: 45, weight: 0.5, maxStack: 5, heal: 18,
      desc: 'A fresh catch from the Silverwater lake. Restores 18 hitpoints.',
    },
    rune_fire: {
      id: 'rune_fire', name: 'Fire Rune', cat: 'consumable', rarity: 'common',
      value: 30, weight: 0.3, maxStack: 10, restoreMana: 25,
      desc: 'A warm stone etched with flame glyphs. Restores 25 mana and feeds fire-craft recipes.',
    },
    rune_frost: {
      id: 'rune_frost', name: 'Frost Rune', cat: 'consumable', rarity: 'common',
      value: 30, weight: 0.3, maxStack: 10, restoreMana: 25,
      desc: 'A cold stone etched with frost glyphs. Restores 25 mana and feeds frost-craft recipes.',
    },
    rune_storm: {
      id: 'rune_storm', name: 'Storm Rune', cat: 'consumable', rarity: 'uncommon',
      value: 70, weight: 0.4, maxStack: 10, restoreMana: 40,
      desc: 'A crackling stone etched with storm glyphs. Restores 40 mana and anchors storm-craft recipes.',
    },
    rune_void: {
      id: 'rune_void', name: 'Void Rune', cat: 'consumable', rarity: 'rare',
      value: 160, weight: 0.4, maxStack: 5, restoreMana: 60,
      desc: 'A dark stone that drinks the light. Restores 60 mana and unlocks void-craft recipes.',
    },

    // ---- magic weapons: wands, orbs, staves and tomes
    wand: {
      id: 'wand', name: 'Ember Wand', short: 'WAND', cat: 'weapon', kind: 'magic', rarity: 'common',
      value: 120, weight: 1.6, maxStack: 1, icon: 'wand', spell: 'firebolt',
      damage: 14, fireRate: 7.5, manaCost: 2.4, manaPool: 30, manaRegen: 9,
      spread: 0.035, moveSpread: 0.02, speed: 1300, range: 780,
      kick: 0.7, boltR: 3.2, glow: '#ffb056', noise: 380, knock: 60,
      desc: 'A palm-sized wand that flings quick firebolts. Light, cheap to lose and forgiving for new casters.',
    },
    orb: {
      id: 'orb', name: 'Frost Orb', short: 'ORB', cat: 'weapon', kind: 'magic', rarity: 'uncommon',
      value: 340, weight: 2.4, maxStack: 1, icon: 'orb', spell: 'frostshard',
      damage: 10, fireRate: 13, manaCost: 1.2, manaPool: 36, manaRegen: 9,
      spread: 0.055, moveSpread: 0.03, speed: 1250, range: 720,
      kick: 0.5, boltR: 2.6, glow: '#8fe4ff', noise: 400, knock: 35,
      desc: 'A spinning orb of chill that sprays rapid frost shards. Shreds skeletons and wraiths at close range.',
    },
    staff: {
      id: 'staff', name: 'Arcanist Staff', short: 'STAFF', cat: 'weapon', kind: 'magic', rarity: 'uncommon',
      value: 520, weight: 3.2, maxStack: 1, icon: 'staff', spell: 'arcanemissile',
      damage: 17, fireRate: 8.5, manaCost: 3.0, manaPool: 48, manaRegen: 10,
      spread: 0.03, moveSpread: 0.022, speed: 1450, range: 1000,
      kick: 1.0, boltR: 3.4, glow: '#c9a4ff', noise: 430, knock: 75,
      desc: 'The dependable all-rounder. A well-balanced staff that launches steady arcane missiles at any range.',
    },
    tome: {
      id: 'tome', name: 'Storm Grimoire', short: 'TOME', cat: 'weapon', kind: 'magic', rarity: 'rare',
      value: 880, weight: 3.4, maxStack: 1, icon: 'tome', spell: 'chainlightning',
      damage: 46, fireRate: 3.2, manaCost: 6, manaPool: 40, manaRegen: 7,
      spread: 0.012, moveSpread: 0.03, speed: 2000, range: 1400,
      kick: 1.8, boltR: 3.8, glow: '#ffe66a', noise: 520, knock: 130, pierce: 1,
      desc: 'A lightning-charged grimoire. Two bolts drop a wraith; bolts skewer one target on their way through.',
    },
    staff_inferno: {
      id: 'staff_inferno', name: 'Inferno Staff', short: 'INFERNO', cat: 'weapon', kind: 'magic', rarity: 'epic',
      value: 1450, weight: 5.2, maxStack: 1, icon: 'staff_inferno', spell: 'firestorm',
      damage: 15, fireRate: 11, manaCost: 1.4, manaPool: 60, manaRegen: 10,
      spread: 0.055, moveSpread: 0.035, speed: 1400, range: 1000,
      kick: 0.8, boltR: 3.8, glow: '#ff7a3c', noise: 460, knock: 60,
      desc: 'A roaring furnace-staff that hurls fireballs in rapid salvos. Sweep through entire patrols before the mana runs dry.',
    },
    staff_void: {
      id: 'staff_void', name: 'Voidlance Staff', short: 'VOIDLANCE', cat: 'weapon', kind: 'magic', rarity: 'legendary',
      value: 3200, weight: 4.4, maxStack: 1, icon: 'staff_void', spell: 'voidlance',
      damage: 110, fireRate: 1.5, manaCost: 12, manaPool: 48, manaRegen: 7,
      spread: 0.008, moveSpread: 0.025, speed: 2400, range: 1600,
      kick: 2.4, boltR: 5, glow: '#b07bff', noise: 560, knock: 210, pierce: 2,
      desc: 'A relic staff of the old necromancers. Void lances punch straight through ward, stone and flesh.',
    },

    // ---- craftable magic implements
    wand_glacial: {
      id: 'wand_glacial', name: 'Glacial Wand', short: 'GLACIAL', cat: 'weapon', kind: 'magic', rarity: 'uncommon',
      value: 460, weight: 2.2, maxStack: 1, icon: 'wand_glacial', spell: 'frostbolt',
      damage: 23, fireRate: 5.6, manaCost: 3.0, manaPool: 45, manaRegen: 9,
      spread: 0.016, moveSpread: 0.024, speed: 1800, range: 1150,
      kick: 1.1, boltR: 3.4, glow: '#9ae8ff', noise: 420, knock: 90,
      desc: 'A frost-bound wand. Glacial bolts hit harder and travel truer than a basic Ember Wand.',
    },
    tome_ruin: {
      id: 'tome_ruin', name: 'Cinder Tome', short: 'CINDER', cat: 'weapon', kind: 'magic', rarity: 'rare',
      value: 920, weight: 3.8, maxStack: 1, icon: 'tome', spell: 'cinderburst',
      damage: 9, bolts: 5, fireRate: 4.2, manaCost: 6, manaPool: 48, manaRegen: 9,
      spread: 0.17, moveSpread: 0.05, speed: 1150, range: 520,
      kick: 1.4, boltR: 3.2, glow: '#ff9a4d', noise: 500, knock: 55,
      desc: 'A scorched tome whose pages fan into five cinders at a punishing rate — clear a crypt chamber without pause.',
    },
    orb_thunder: {
      id: 'orb_thunder', name: 'Thunder Orb', short: 'THUNDER', cat: 'weapon', kind: 'magic', rarity: 'epic',
      value: 1500, weight: 3.4, maxStack: 1, icon: 'orb', spell: 'thunderbolt',
      damage: 64, fireRate: 2.0, manaCost: 8, manaPool: 45, manaRegen: 9,
      spread: 0.006, moveSpread: 0.032, speed: 2300, range: 1550,
      kick: 2.1, boltR: 4, glow: '#ffe27a', noise: 540, knock: 170, pierce: 1,
      desc: 'A storm-charged orb. Heavy thunderbolts pierce one target and hit like falling masonry.',
    },
    staff_tempest: {
      id: 'staff_tempest', name: 'Tempest Staff', short: 'TEMPEST', cat: 'weapon', kind: 'magic', rarity: 'epic',
      value: 2400, weight: 4.6, maxStack: 1, icon: 'staff', spell: 'tempestbolt',
      damage: 24, fireRate: 7.6, manaCost: 2.2, manaPool: 60, manaRegen: 10,
      spread: 0.032, moveSpread: 0.028, speed: 1800, range: 1200,
      kick: 0.9, boltR: 3.6, glow: '#8fdcff', noise: 480, knock: 95, pierce: 1,
      desc: 'A storm-forged staff. Twin aether coils drive tempest bolts through one target each.',
    },

    // ---- melee weapons: blades, axes and maces
    sword: {
      id: 'sword', name: 'Iron Sword', short: 'SWORD', cat: 'weapon', kind: 'melee', rarity: 'common',
      value: 140, weight: 2.4, maxStack: 1, icon: 'sword',
      damage: 24, fireRate: 2.4, reach: 92, arc: 0.75,
      manaPool: 40, manaRegen: 9,
      kick: 0.5, glow: '#e6dfd2', noise: 200, knock: 70,
      desc: 'A plain but honest blade. Fast swings and no mana cost — ideal when your pool runs dry.',
    },
    scimitar: {
      id: 'scimitar', name: 'Rune Scimitar', short: 'SCIMITAR', cat: 'weapon', kind: 'melee', rarity: 'uncommon',
      value: 240, weight: 2.2, maxStack: 1, icon: 'scimitar',
      damage: 28, fireRate: 2.6, reach: 96, arc: 0.9,
      manaPool: 40, manaRegen: 9,
      kick: 0.6, glow: '#a8c8ff', noise: 220, knock: 80,
      desc: 'A curved rune-etched blade with a wicked bite. Quick, accurate swings that keep foes at range.',
    },
    axe: {
      id: 'axe', name: 'War Axe', short: 'AXE', cat: 'weapon', kind: 'melee', rarity: 'uncommon',
      value: 420, weight: 3.4, maxStack: 1, icon: 'axe',
      damage: 34, fireRate: 1.8, reach: 100, arc: 0.85,
      manaPool: 40, manaRegen: 9,
      kick: 0.8, glow: '#ff9a5c', noise: 220, knock: 110,
      desc: 'A heavy war axe that cleaves through bone and stone. Slower swings, crushing damage.',
    },
    mace: {
      id: 'mace', name: 'Runed Mace', short: 'MACE', cat: 'weapon', kind: 'melee', rarity: 'rare',
      value: 860, weight: 4.0, maxStack: 1, icon: 'mace',
      damage: 46, fireRate: 1.5, reach: 108, arc: 0.7,
      manaPool: 42, manaRegen: 9.5,
      kick: 1.2, glow: '#ffc37e', noise: 240, knock: 170,
      desc: 'A rune-etched mace. Every swing hammers one foe backward and shatters golem plating.',
    },

    // ---- ranged weapons: bows
    shortbow: {
      id: 'shortbow', name: 'Ashwood Bow', short: 'ASHBOW', cat: 'weapon', kind: 'ranged', rarity: 'uncommon',
      value: 380, weight: 2.2, maxStack: 1, icon: 'shortbow', spell: 'arrow',
      damage: 16, fireRate: 4.5, manaCost: 1.2, manaPool: 36, manaRegen: 9,
      spread: 0.045, moveSpread: 0.03, speed: 1500, range: 900,
      kick: 0.7, boltR: 2.6, glow: '#e8d2a0', noise: 240, knock: 60,
      desc: 'A quick ashwood bow loosing mana-bound arrows. Steady, cheap and surprisingly nimble.',
    },
    longbow: {
      id: 'longbow', name: 'Moonlit Longbow', short: 'LONGBOW', cat: 'weapon', kind: 'ranged', rarity: 'rare',
      value: 900, weight: 3.6, maxStack: 1, icon: 'longbow', spell: 'moonarrow',
      damage: 38, fireRate: 2.4, manaCost: 2.8, manaPool: 36, manaRegen: 8,
      spread: 0.014, moveSpread: 0.026, speed: 1900, range: 1300,
      kick: 1.6, boltR: 3.2, glow: '#cfe9ff', noise: 260, knock: 130, pierce: 1,
      desc: 'A silver-wood longbow. Moonlit arrows fly far and pierce one target on their way through.',
    },
    stormbow: {
      id: 'stormbow', name: 'Stormcaller Bow', short: 'STORMBOW', cat: 'weapon', kind: 'ranged', rarity: 'epic',
      value: 1600, weight: 4.0, maxStack: 1, icon: 'stormbow', spell: 'stormarrow',
      damage: 26, fireRate: 3.6, manaCost: 2.2, manaPool: 42, manaRegen: 9,
      spread: 0.024, moveSpread: 0.028, speed: 1700, range: 1200,
      kick: 1.1, boltR: 3.4, glow: '#a6e6ff', noise: 300, knock: 100, pierce: 1,
      desc: 'A bow strung with living lightning. Storm arrows crackle through a target and keep flying.',
    },

    // ---- Mk II upgrades (bench only)
    wand_mk2: {
      id: 'wand_mk2', name: 'Ember Wand Mk II', short: 'WAND II', cat: 'weapon', kind: 'magic', rarity: 'uncommon',
      value: 260, weight: 1.7, maxStack: 1, icon: 'wand', spell: 'firebolt', mk: 2,
      damage: 20, fireRate: 8.6, manaCost: 2.2, manaPool: 36, manaRegen: 10.5,
      spread: 0.026, moveSpread: 0.016, speed: 1420, range: 880,
      kick: 0.65, boltR: 3.4, glow: '#ffc36e', noise: 360, knock: 80,
      desc: 'A match-bound Ember Wand with a deeper ember reservoir. Hits like a staff and still fits in a side pouch.',
    },
    orb_mk2: {
      id: 'orb_mk2', name: 'Frost Orb Mk II', short: 'ORB II', cat: 'weapon', kind: 'magic', rarity: 'rare',
      value: 620, weight: 2.5, maxStack: 1, icon: 'orb', spell: 'frostshard', mk: 2,
      damage: 12.5, fireRate: 14, manaCost: 1.15, manaPool: 42, manaRegen: 10,
      spread: 0.044, moveSpread: 0.026, speed: 1320, range: 800,
      kick: 0.45, boltR: 2.8, glow: '#a2ecff', noise: 380, knock: 45,
      desc: 'A tuned Frost Orb with a crystalline lens. Tighter shard streams and a longer reach.',
    },
    staff_mk2: {
      id: 'staff_mk2', name: 'Arcanist Staff Mk II', short: 'STAFF II', cat: 'weapon', kind: 'magic', rarity: 'rare',
      value: 880, weight: 3.3, maxStack: 1, icon: 'staff', spell: 'arcanemissile', mk: 2,
      damage: 22, fireRate: 9.2, manaCost: 2.8, manaPool: 55, manaRegen: 11,
      spread: 0.024, moveSpread: 0.02, speed: 1520, range: 1100,
      kick: 0.9, boltR: 3.6, glow: '#d3b5ff', noise: 420, knock: 95,
      desc: 'A blueprinted staff with an etched focus ring. The dependable all-rounder, upgraded.',
    },
    sword_mk2: {
      id: 'sword_mk2', name: 'Iron Sword Mk II', short: 'SWORD II', cat: 'weapon', kind: 'melee', rarity: 'uncommon',
      value: 300, weight: 2.5, maxStack: 1, icon: 'sword', mk: 2,
      damage: 32, fireRate: 2.7, reach: 96, arc: 0.8,
      manaPool: 42, manaRegen: 9.5,
      kick: 0.6, glow: '#f3ead8', noise: 210, knock: 100,
      desc: 'A whetted Iron Sword with a rune-etched fuller. Quicker swings and a sharper bite.',
    },
    tome_mk2: {
      id: 'tome_mk2', name: 'Storm Grimoire Mk II', short: 'TOME II', cat: 'weapon', kind: 'magic', rarity: 'epic',
      value: 1600, weight: 3.5, maxStack: 1, icon: 'tome', spell: 'chainlightning', mk: 2,
      damage: 58, fireRate: 3.6, manaCost: 6, manaPool: 48, manaRegen: 8,
      spread: 0.009, moveSpread: 0.028, speed: 2150, range: 1500,
      kick: 1.7, boltR: 4, glow: '#fff08a', noise: 500, knock: 160, pierce: 1,
      desc: 'An overcharged Storm Grimoire. Faster follow-up bolts that punch through one target.',
    },
    staff_inferno_mk2: {
      id: 'staff_inferno_mk2', name: 'Inferno Staff Mk II', short: 'INFERNO II', cat: 'weapon', kind: 'magic', rarity: 'legendary',
      value: 2600, weight: 5.3, maxStack: 1, icon: 'staff_inferno', spell: 'firestorm', mk: 2,
      damage: 19, fireRate: 12, manaCost: 1.4, manaPool: 70, manaRegen: 11,
      spread: 0.045, moveSpread: 0.03, speed: 1450, range: 1050,
      kick: 0.75, boltR: 3.9, glow: '#ff8a44', noise: 480, knock: 75,
      desc: 'A cooled Inferno Staff with a wider reservoir. Sustained firestorm salvos that never quit.',
    },
    staff_void_mk2: {
      id: 'staff_void_mk2', name: 'Voidlance Staff Mk II', short: 'VOIDLANCE II', cat: 'weapon', kind: 'magic', rarity: 'legendary',
      value: 5200, weight: 4.5, maxStack: 1, icon: 'staff_void', spell: 'voidlance', mk: 2,
      damage: 135, fireRate: 1.7, manaCost: 12, manaPool: 56, manaRegen: 8,
      spread: 0.006, moveSpread: 0.022, speed: 2500, range: 1700,
      kick: 2.2, boltR: 5.2, glow: '#c48bff', noise: 560, knock: 240, pierce: 3,
      desc: 'An overcharged Voidlance Staff. Lances skewer three targets in a line and hit like falling stars.',
    },

    // ---- armor
    vest: {
      id: 'vest', name: 'Leather Cuirass', cat: 'armor', rarity: 'common',
      value: 180, weight: 3.0, maxStack: 1, bonusHp: 25, dr: 0.10,
      desc: 'Leather cuirass reinforced with linen padding. +25 hitpoints, 10% damage resistance.',
    },
    rig: {
      id: 'rig', name: 'Chain Hauberk', cat: 'armor', rarity: 'uncommon',
      value: 460, weight: 4.5, maxStack: 1, bonusHp: 45, dr: 0.18,
      desc: 'A finely linked chain hauberk with a warded collar. +45 hitpoints, 18% damage resistance.',
    },
    plates: {
      id: 'plates', name: 'Rune Platebody', cat: 'armor', rarity: 'rare',
      value: 980, weight: 6.0, maxStack: 1, bonusHp: 70, dr: 0.25,
      desc: 'Runesteel plate inscribed with protective sigils. +70 hitpoints, 25% damage resistance.',
    },
    exo: {
      id: 'exo', name: 'Aether Aegis', cat: 'armor', rarity: 'epic',
      value: 2100, weight: 8.0, maxStack: 1, bonusHp: 100, dr: 0.32,
      desc: 'An aether-warded aegis woven over runesteel. +100 hitpoints, 32% damage resistance.',
    },
    titan: {
      id: 'titan', name: 'Dread Platebody', cat: 'armor', rarity: 'legendary',
      value: 4200, weight: 9.0, maxStack: 1, bonusHp: 140, dr: 0.40,
      desc: 'A relic platebody from the fallen citadel. +140 hitpoints, 40% damage resistance.',
    },
  };

  // ---- affix variants: `base~affix` ids for weapons and armor
  const AFFIX_VARIANTS = {};
  const BASE_IDS = Object.keys(ITEMS).slice();
  function round2(n) { return Math.round(n * 100) / 100; }

  for (let b = 0; b < BASE_IDS.length; b++) {
    const base = ITEMS[BASE_IDS[b]];
    if (base.cat !== 'weapon' && base.cat !== 'armor') continue;
    const pool = RS.AFFIXES[base.cat];
    const ids = [];
    for (let a = 0; a < pool.length; a++) {
      const affix = pool[a];
      const def = {};
      for (const k in base) def[k] = base[k];
      def.id = base.id + '~' + affix.id;
      def.base = base.id;
      def.affix = affix.id;
      def.affixName = affix.name;
      def.affixDesc = affix.desc;
      def.name = affix.name + ' ' + base.name;
      def.short = (affix.short || affix.name) + ' ' + (base.short || base.name);
      def.value = Math.round(base.value * 1.35);
      const m = affix.mods || {};
      if (base.cat === 'weapon') {
        if (m.damage) def.damage = Math.round(base.damage * (1 + m.damage) * 10) / 10;
        if (m.fireRate) def.fireRate = round2(base.fireRate * (1 + m.fireRate));
        if (m.manaCost) def.manaCost = Math.max(0.4, round2((base.manaCost || 0) * (1 + m.manaCost)));
        if (m.manaPool) def.manaPool = (base.manaPool || 0) + m.manaPool;
        if (m.manaRegen) def.manaRegen = round2((base.manaRegen || 0) * (1 + m.manaRegen));
        if (m.pierce) def.pierce = (base.pierce || 0) + m.pierce;
        if (m.spread) def.spread = Math.max(0.004, round2(base.spread * (1 + m.spread)));
      } else {
        if (m.bonusHp) def.bonusHp = (base.bonusHp || 0) + m.bonusHp;
        if (m.dr) def.dr = Math.min(0.72, round2((base.dr || 0) + m.dr));
        if (m.manaBonus) def.manaBonus = (base.manaBonus || 0) + m.manaBonus;
      }
      def.desc = base.desc + ' ' + affix.desc + '.';
      ITEMS[def.id] = def;
      ids.push(def.id);
    }
    AFFIX_VARIANTS[base.id] = ids;
  }

  Object.keys(ITEMS).forEach(function (id) {
    const it = ITEMS[id];
    it.id = id;
    if (!it.icon) it.icon = it.base ? ITEMS[it.base].icon : id;
  });

  RS.Items = {
    get: function (id) { return ITEMS[id] || null; },
    all: function () { return ITEMS; },
    baseId: function (id) {
      const it = ITEMS[id];
      return it && it.base ? it.base : id;
    },
    variantsFor: function (baseId) { return AFFIX_VARIANTS[baseId] || []; },
    randomAffixVariant: function (baseId, rng) {
      const list = AFFIX_VARIANTS[baseId];
      if (!list || !list.length) return null;
      return list[Math.floor(rng() * list.length)];
    },
    rarity: function (id) {
      const it = ITEMS[id];
      return RS.RARITY[it ? it.rarity : 'common'] || RS.RARITY.common;
    },
    icon: function (id, cls) {
      const it = ITEMS[id];
      const name = (it && it.icon) || id;
      return RS.Icons.svg(ICONS[name] ? name : 'crate', cls);
    },
    catLabel: function (def) {
      switch (def.cat) {
        case 'material': return 'Material';
        case 'consumable': return 'Consumable';
        case 'weapon': return 'Weapon';
        case 'armor': return 'Armor';
      }
      return 'Item';
    },
    kindLabel: function (def) {
      if (def.cat !== 'weapon') return '';
      if (def.kind === 'magic') return 'Spell';
      if (def.kind === 'melee') return 'Melee';
      if (def.kind === 'ranged') return 'Ranged';
      return 'Weapon';
    },
    spellName: function (def) {
      const sp = def && def.spell ? RS.SPELLS[def.spell] : null;
      return sp ? sp.name : '';
    },
    fmtValue: function (n) {
      const v = Math.max(0, Math.round(n || 0));
      return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' gp';
    },
    fmtWeight: function (w) {
      return (Math.round(w * 10) / 10).toFixed(1) + ' kg';
    },
    // Short stat line used in lists / slots.
    summary: function (def) {
      if (def.cat === 'weapon') {
        const dmg = def.bolts ? def.damage + '×' + def.bolts : String(def.damage);
        if (def.kind === 'melee') return 'DMG ' + dmg + ' · ' + def.fireRate + '/s · MELEE';
        return 'DMG ' + dmg + ' · ' + def.fireRate + '/s · MANA ' + def.manaPool;
      }
      if (def.cat === 'armor') return '+' + def.bonusHp + ' HP · ' + Math.round(def.dr * 100) + '% RES';
      if (def.cat === 'consumable') {
        const parts = [];
        if (def.heal) parts.push('HEALS ' + def.heal);
        if (def.restoreMana) parts.push('+' + def.restoreMana + ' MANA');
        return parts.join(' · ') || 'Consumable';
      }
      if (def.id === 'coins') return 'Currency';
      if (def.id === 'key') return 'Opens locked chests & vaults';
      return RS.RARITY[def.rarity].name + ' material';
    },
    // Detail stat rows for the item sheet.
    stats: function (def) {
      const rows = [];
      if (def.cat === 'weapon') {
        rows.push(['Damage', def.bolts ? def.damage + ' × ' + def.bolts + ' bolts' : String(def.damage)]);
        rows.push([def.kind === 'melee' ? 'Swing rate' : 'Cast rate', def.fireRate + ' / s']);
        if (def.kind === 'melee') {
          rows.push(['Reach', (def.reach / 16).toFixed(1) + ' m']);
          rows.push(['Knockback', String(def.knock || 0)]);
        } else {
          rows.push(['Mana cost', String(def.manaCost) + ' / cast']);
          rows.push(['Mana pool', String(def.manaPool)]);
          rows.push(['Mana regen', def.manaRegen + ' / s']);
          rows.push(['Spell', RS.Items.spellName(def) || '—']);
          rows.push(['Range', def.range >= 1400 ? 'Long' : (def.range >= 900 ? 'Medium' : 'Short')]);
        }
        if (def.pierce) rows.push(['Trait', 'Pierces ' + def.pierce + ' target' + (def.pierce > 1 ? 's' : '')]);
        if (def.mk) rows.push(['Variant', 'Mk ' + def.mk + ' upgrade']);
        if (def.affix) rows.push(['Affix', def.affixName + ' — ' + def.affixDesc]);
      } else if (def.cat === 'armor') {
        rows.push(['Hitpoints', '+' + def.bonusHp]);
        rows.push(['Defence', Math.round(def.dr * 100) + '%']);
        if (def.manaBonus) rows.push(['Mana pool', '+' + def.manaBonus]);
        if (def.affix) rows.push(['Affix', def.affixName + ' — ' + def.affixDesc]);
      } else if (def.cat === 'consumable') {
        if (def.heal) rows.push(['Restores', def.heal + ' hitpoints']);
        if (def.restoreMana) rows.push(['Restores', def.restoreMana + ' mana']);
        rows.push(['Use', 'In raid: H key / HEAL · or backpack']);
      } else if (def.id === 'coins') {
        rows.push(['Type', 'Currency']);
      } else {
        rows.push(['Type', 'Crafting material']);
      }
      return rows;
    },
  };
})();

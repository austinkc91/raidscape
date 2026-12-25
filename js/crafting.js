// Raidscape — OSRS-styled crafting stations: Smithing, Crafting, Runecrafting & Herblore.
(function () {
  const RS = window.RS = window.RS || {};

  // ------------------------------------------------------------ stations / categories
  const CATS = RS.RECIPE_CATS = {
    smithing: {
      name: 'SMITHING',
      short: 'Smithing',
      skill: 'smithing',
      icon: 'skill_smithing',
      sub: 'Smelted bars, melee blades, plate armour, tools & weapon upgrades',
    },
    crafting: {
      name: 'CRAFTING',
      short: 'Crafting',
      skill: 'crafting',
      icon: 'skill_crafting',
      sub: 'Leather armour, bows, arrows & stitched gear',
    },
    runecrafting: {
      name: 'RUNECRAFTING',
      short: 'Runecrafting',
      skill: 'runecrafting',
      icon: 'skill_runecrafting',
      sub: 'Essences, runes, wands, orbs, staves, grimoires & arcane wards',
    },
    provisions: {
      name: 'HERBLORE & PROVISIONS',
      short: 'Herblore',
      skill: 'herblore',
      icon: 'skill_herblore',
      sub: 'Healing food, herbal potions, mana brews, poultices & elixirs',
    },
  };
  const CAT_ORDER = RS.RECIPE_CAT_ORDER = ['smithing', 'crafting', 'runecrafting', 'provisions'];
  const SKILL_ORDER = ['smithing', 'crafting', 'runecrafting', 'herblore', 'mining', 'woodcutting', 'fishing', 'attack', 'defence', 'ranged', 'magic', 'scavenging', 'salvaging'];

  // --------------------------------------------------------------- recipes
  // Every recipe: id, cat (station), skill (primary XP skill), out (item id),
  // count (default 1), xp, req (actual skill levels), inputs ([{id, n}]),
  // optional batch (true for consumables/runes/bars), base (for Mk II upgrades
  // and one-way spare reforges) and reforge/masteryExempt exact-cost flags.
  const RECIPES = RS.RECIPES = [
    // ==================== SMITHING ====================
    { id: 'alloy_plate', cat: 'smithing', skill: 'smithing', out: 'alloy_plate', count: 1, xp: 18, batch: true,
      req: { smithing: 1 },
      inputs: [{ id: 'ore', n: 1 }, { id: 'scrap_metal', n: 2 }] },
    { id: 'sword', cat: 'smithing', skill: 'smithing', out: 'sword', count: 1, xp: 150,
      req: { smithing: 1, attack: 1 },
      inputs: [{ id: 'alloy_plate', n: 1 }, { id: 'scrap_metal', n: 1 }, { id: 'wiring', n: 1 }] },
    { id: 'scimitar', cat: 'smithing', skill: 'smithing', out: 'scimitar', count: 1, xp: 170,
      req: { smithing: 3, attack: 1 },
      inputs: [{ id: 'alloy_plate', n: 1 }, { id: 'scrap_metal', n: 1 }, { id: 'wiring', n: 1 }] },
    { id: 'rig', cat: 'smithing', skill: 'smithing', out: 'rig', count: 1, xp: 200,
      req: { smithing: 5 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'scrap_metal', n: 3 }, { id: 'circuit', n: 1 }] },
    { id: 'axe', cat: 'smithing', skill: 'smithing', out: 'axe', count: 1, xp: 240,
      req: { smithing: 5, attack: 5 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'scrap_metal', n: 2 }, { id: 'wiring', n: 1 }] },
    { id: 'iron_pickaxe', cat: 'smithing', skill: 'smithing', out: 'iron_pickaxe', count: 1, xp: 85,
      req: { smithing: 5, mining: 10 },
      inputs: [{ id: 'ore', n: 3 }, { id: 'logs', n: 2 }] },
    { id: 'iron_hatchet', cat: 'smithing', skill: 'smithing', out: 'iron_hatchet', count: 1, xp: 85,
      req: { smithing: 5, woodcutting: 10 },
      inputs: [{ id: 'ore', n: 3 }, { id: 'logs', n: 2 }] },
    { id: 'iron_secateurs', cat: 'smithing', skill: 'smithing', out: 'iron_secateurs', count: 1, xp: 80,
      req: { smithing: 5, herblore: 10 },
      inputs: [{ id: 'ore', n: 2 }, { id: 'herb', n: 2 }] },
    { id: 'mithril_bar', cat: 'smithing', skill: 'smithing', out: 'mithril_bar', count: 1, xp: 48, batch: true,
      req: { smithing: 10 },
      inputs: [{ id: 'mithril_ore', n: 2 }, { id: 'logs', n: 1 }] },
    { id: 'sword_mk2', cat: 'smithing', skill: 'smithing', out: 'sword_mk2', count: 1, xp: 520, base: 'sword',
      req: { smithing: 10, attack: 8 },
      inputs: [{ id: 'sword', n: 1 }, { id: 'alloy_plate', n: 2 }, { id: 'wiring', n: 2 }, { id: 'ether', n: 1 }] },
    { id: 'mace', cat: 'smithing', skill: 'smithing', out: 'mace', count: 1, xp: 420,
      req: { smithing: 15, attack: 12 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 2 }, { id: 'coolant', n: 1 }] },
    // One-way spare-gear reforge: consumes exactly one spare unmodified War
    // Axe (native `base` spare authority — equipped or affixed copies are
    // never touched) into the actual ordinary Runed Mace. masteryExempt keeps
    // the 870gp debit exact so native smith mastery can never discount it.
    { id: 'reforge_axe_mace', cat: 'smithing', skill: 'smithing', out: 'mace', count: 1, xp: 150, base: 'axe', reforge: true, masteryExempt: true,
      req: { smithing: 15, attack: 12 },
      inputs: [{ id: 'axe', n: 1 }, { id: 'alloy_plate', n: 1 }, { id: 'circuit', n: 2 }, { id: 'coolant', n: 2 }] },
    { id: 'plates', cat: 'smithing', skill: 'smithing', out: 'plates', count: 1, xp: 650,
      req: { smithing: 15 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 3 }, { id: 'coolant', n: 2 }] },
    { id: 'mithril_pickaxe', cat: 'smithing', skill: 'smithing', out: 'mithril_pickaxe', count: 1, xp: 220,
      req: { smithing: 15, mining: 25 },
      inputs: [{ id: 'mithril_bar', n: 3 }, { id: 'willow_logs', n: 2 }] },
    { id: 'mithril_hatchet', cat: 'smithing', skill: 'smithing', out: 'mithril_hatchet', count: 1, xp: 220,
      req: { smithing: 15, woodcutting: 25 },
      inputs: [{ id: 'mithril_bar', n: 3 }, { id: 'willow_logs', n: 2 }] },
    { id: 'harpoon_rod', cat: 'smithing', skill: 'smithing', out: 'harpoon_rod', count: 1, xp: 215,
      req: { smithing: 15, fishing: 25 },
      inputs: [{ id: 'mithril_bar', n: 2 }, { id: 'willow_logs', n: 2 }] },
    { id: 'magic_secateurs', cat: 'smithing', skill: 'smithing', out: 'magic_secateurs', count: 1, xp: 230,
      req: { smithing: 15, herblore: 25 },
      inputs: [{ id: 'mithril_bar', n: 2 }, { id: 'ranarr_herb', n: 2 }, { id: 'ether', n: 2 }] },
    { id: 'runite_bar', cat: 'smithing', skill: 'smithing', out: 'runite_bar', count: 1, xp: 110, batch: true,
      req: { smithing: 25 },
      inputs: [{ id: 'runite_ore', n: 2 }, { id: 'willow_logs', n: 1 }] },
    { id: 'rune_pickaxe', cat: 'smithing', skill: 'smithing', out: 'rune_pickaxe', count: 1, xp: 520,
      req: { smithing: 30, mining: 40 },
      inputs: [{ id: 'runite_bar', n: 3 }, { id: 'yew_logs', n: 2 }] },
    { id: 'rune_hatchet', cat: 'smithing', skill: 'smithing', out: 'rune_hatchet', count: 1, xp: 520,
      req: { smithing: 30, woodcutting: 40 },
      inputs: [{ id: 'runite_bar', n: 3 }, { id: 'yew_logs', n: 2 }] },
    { id: 'rune_harpoon', cat: 'smithing', skill: 'smithing', out: 'rune_harpoon', count: 1, xp: 510,
      req: { smithing: 30, fishing: 40 },
      inputs: [{ id: 'runite_bar', n: 2 }, { id: 'yew_logs', n: 2 }] },
    { id: 'titan', cat: 'smithing', skill: 'smithing', out: 'titan', count: 1, xp: 5000,
      req: { smithing: 40, defence: 30 },
      inputs: [{ id: 'alloy_plate', n: 5 }, { id: 'rare_core', n: 3 }, { id: 'void_core', n: 1 }, { id: 'coolant', n: 4 }] },

    // ==================== CRAFTING ====================
    { id: 'fletch_arrows', cat: 'crafting', skill: 'crafting', out: 'wood_arrows', count: 20, xp: 24, batch: true,
      req: { crafting: 1 },
      inputs: [{ id: 'logs', n: 2 }, { id: 'scrap_metal', n: 1 }] },
    { id: 'vest', cat: 'crafting', skill: 'crafting', out: 'vest', count: 1, xp: 90,
      req: { crafting: 1 },
      inputs: [{ id: 'scrap_metal', n: 4 }, { id: 'alloy_plate', n: 1 }] },
    { id: 'shortbow', cat: 'crafting', skill: 'crafting', out: 'shortbow', count: 1, xp: 180,
      req: { crafting: 5, ranged: 3 },
      inputs: [{ id: 'alloy_plate', n: 1 }, { id: 'scrap_metal', n: 3 }, { id: 'ether', n: 1 }] },
    // 35verdant-hushed-hunter — deliberate buildcraft alternative: the
    // Hunter's Bow is the quiet counterpart to the shortbow/longbow line,
    // tier XP between them and gated on the persisted Verdant Crown landmark
    // discovery. One durable craft through the shared txCommit path (exact
    // debit, single write, full rollback on refusal/short/throw/quota; stash
    // only, equipped items never touched). Native item def, loot tables and
    // existing rune_nature recipes stay unchanged.
    { id: 'hunter_bow', cat: 'crafting', skill: 'crafting', out: 'hunter_bow', count: 1, xp: 300,
      req: { crafting: 12, ranged: 7 }, discovery: 'landmark:verdant-landmark',
      discoverHint: 'Discover The Verdant Crown in the Verdant Marches to unlock',
      inputs: [{ id: 'willow_logs', n: 3 }, { id: 'rune_nature', n: 2 }, { id: 'wiring', n: 1 }] },
    { id: 'fly_rod', cat: 'crafting', skill: 'crafting', out: 'fly_rod', count: 1, xp: 80,
      req: { crafting: 5, fishing: 10 },
      inputs: [{ id: 'willow_logs', n: 3 }, { id: 'wiring', n: 2 }] },
    { id: 'longbow', cat: 'crafting', skill: 'crafting', out: 'longbow', count: 1, xp: 420,
      req: { crafting: 15, ranged: 12 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 2 }, { id: 'coolant', n: 1 }, { id: 'ether', n: 2 }] },
    { id: 'stormbow', cat: 'crafting', skill: 'crafting', out: 'stormbow', count: 1, xp: 1300,
      req: { crafting: 25, ranged: 20 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'rare_core', n: 1 }, { id: 'coolant', n: 2 }, { id: 'circuit', n: 3 }] },

    // ==================== RUNECRAFTING ====================
    { id: 'ether', cat: 'runecrafting', skill: 'runecrafting', out: 'ether', count: 2, xp: 12, batch: true,
      req: { runecrafting: 1 },
      inputs: [{ id: 'scrap_metal', n: 2 }, { id: 'wiring', n: 1 }] },
    { id: 'tele_haven', cat: 'runecrafting', skill: 'runecrafting', out: 'tele_haven', count: 2, xp: 42, batch: true,
      req: { runecrafting: 3 },
      inputs: [{ id: 'ether', n: 2 }, { id: 'rune_frost', n: 1 }] },
    { id: 'tele_shrine', cat: 'runecrafting', skill: 'runecrafting', out: 'tele_shrine', count: 2, xp: 64, batch: true,
      req: { runecrafting: 8 },
      inputs: [{ id: 'ether', n: 2 }, { id: 'rune_storm', n: 1 }] },
    { id: 'tele_gate', cat: 'runecrafting', skill: 'runecrafting', out: 'tele_gate', count: 1, xp: 120, batch: true,
      req: { runecrafting: 15 },
      inputs: [{ id: 'ether', n: 3 }, { id: 'rune_void', n: 1 }, { id: 'soul_gem', n: 1 }] },
    // One-way Black Sun escape conversion: after truly discovering the native
    // Black Sun Monolith in the Ashfall Dominion, two broader escape tools are
    // committed into one focused gate-proximity tab (same output as the
    // ordinary Gate Teleport Tab, net-negative 362gp -> 340gp value). Not
    // automatic extraction: the tab still channels WorldLife's nearest open
    // gate. masteryExempt keeps the exact lossy cost with no random saving.
    { id: 'ashfall_gate_conversion', cat: 'runecrafting', skill: 'runecrafting', out: 'tele_gate', count: 1, xp: 40,
      req: { runecrafting: 15 }, masteryExempt: true,
      discovery: 'landmark:ash-landmark',
      discoverHint: 'Discover the Black Sun Monolith landmark in the Ashfall Dominion to unlock',
      lackHint: 'Haven Teleport Tabs, Waystone Runes and Runic Essence can all be crafted at existing Runecrafting workbenches',
      inputs: [{ id: 'tele_haven', n: 1 }, { id: 'tele_shrine', n: 1 }, { id: 'ether', n: 2 }] },
    { id: 'rune_fire', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_fire', count: 2, xp: 30, batch: true,
      req: { runecrafting: 1 },
      inputs: [{ id: 'ether', n: 1 }, { id: 'scrap_metal', n: 1 }] },
    { id: 'rune_frost', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_frost', count: 2, xp: 35, batch: true,
      req: { runecrafting: 2 },
      inputs: [{ id: 'ether', n: 1 }, { id: 'biogel', n: 1 }] },
    { id: 'rune_storm', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_storm', count: 1, xp: 50, batch: true,
      req: { runecrafting: 5 },
      inputs: [{ id: 'ether', n: 2 }, { id: 'wiring', n: 1 }] },
    { id: 'rune_nature', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_nature', count: 2, xp: 45, batch: true,
      req: { runecrafting: 5 },
      inputs: [{ id: 'ether', n: 2 }, { id: 'biogel', n: 1 }] },
    { id: 'wand_mk2', cat: 'runecrafting', skill: 'runecrafting', out: 'wand_mk2', count: 1, xp: 260, base: 'wand',
      req: { runecrafting: 5, magic: 5 },
      inputs: [{ id: 'wand', n: 1 }, { id: 'alloy_plate', n: 1 }, { id: 'wiring', n: 2 }] },
    { id: 'wand_glacial', cat: 'runecrafting', skill: 'runecrafting', out: 'wand_glacial', count: 1, xp: 170,
      req: { runecrafting: 10, magic: 3 },
      inputs: [{ id: 'alloy_plate', n: 1 }, { id: 'scrap_metal', n: 3 }, { id: 'wiring', n: 2 }] },
    { id: 'orb', cat: 'runecrafting', skill: 'runecrafting', out: 'orb', count: 1, xp: 200,
      req: { runecrafting: 10, magic: 5 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 2 }, { id: 'scrap_metal', n: 2 }] },
    { id: 'staff', cat: 'runecrafting', skill: 'runecrafting', out: 'staff', count: 1, xp: 320,
      req: { runecrafting: 10, magic: 8 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 3 }, { id: 'ether', n: 2 }] },
    { id: 'orb_mk2', cat: 'runecrafting', skill: 'runecrafting', out: 'orb_mk2', count: 1, xp: 550, base: 'orb',
      req: { runecrafting: 10, magic: 10 },
      inputs: [{ id: 'orb', n: 1 }, { id: 'alloy_plate', n: 2 }, { id: 'circuit', n: 2 }, { id: 'coolant', n: 1 }] },
    { id: 'rune_void', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_void', count: 1, xp: 90, batch: true,
      req: { runecrafting: 15 },
      inputs: [{ id: 'ether', n: 2 }, { id: 'circuit', n: 2 }, { id: 'coolant', n: 1 }] },
    { id: 'staff_mk2', cat: 'runecrafting', skill: 'runecrafting', out: 'staff_mk2', count: 1, xp: 900, base: 'staff',
      req: { runecrafting: 15, magic: 14 },
      inputs: [{ id: 'staff', n: 1 }, { id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 3 }, { id: 'coolant', n: 1 }] },
    { id: 'tome_ruin', cat: 'runecrafting', skill: 'runecrafting', out: 'tome_ruin', count: 1, xp: 550,
      req: { runecrafting: 25, magic: 12 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 3 }, { id: 'coolant', n: 2 }, { id: 'wiring', n: 3 }] },
    { id: 'tome', cat: 'runecrafting', skill: 'runecrafting', out: 'tome', count: 1, xp: 750,
      req: { runecrafting: 25, magic: 14 },
      inputs: [{ id: 'alloy_plate', n: 3 }, { id: 'circuit', n: 4 }, { id: 'coolant', n: 2 }, { id: 'rare_core', n: 1 }] },
    { id: 'exo', cat: 'runecrafting', skill: 'runecrafting', out: 'exo', count: 1, xp: 2000,
      req: { runecrafting: 25, magic: 20 },
      inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 1 }, { id: 'coolant', n: 3 }, { id: 'circuit', n: 4 }] },
    { id: 'orb_thunder', cat: 'runecrafting', skill: 'runecrafting', out: 'orb_thunder', count: 1, xp: 1300,
      req: { runecrafting: 25, magic: 20, scavenging: 12 },
      inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'circuit', n: 4 }, { id: 'coolant', n: 2 }] },
    { id: 'tome_mk2', cat: 'runecrafting', skill: 'runecrafting', out: 'tome_mk2', count: 1, xp: 1900, base: 'tome',
      req: { runecrafting: 25, magic: 22 },
      inputs: [{ id: 'tome', n: 1 }, { id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 1 }, { id: 'coolant', n: 2 }] },
    { id: 'staff_inferno', cat: 'runecrafting', skill: 'runecrafting', out: 'staff_inferno', count: 1, xp: 1700,
      req: { runecrafting: 40, magic: 24 },
      inputs: [{ id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'coolant', n: 3 }, { id: 'circuit', n: 3 }] },
    { id: 'staff_inferno_mk2', cat: 'runecrafting', skill: 'runecrafting', out: 'staff_inferno_mk2', count: 1, xp: 3100, base: 'staff_inferno',
      req: { runecrafting: 40, magic: 30 },
      inputs: [{ id: 'staff_inferno', n: 1 }, { id: 'alloy_plate', n: 4 }, { id: 'rare_core', n: 2 }, { id: 'coolant', n: 3 }] },
    { id: 'staff_tempest', cat: 'runecrafting', skill: 'runecrafting', out: 'staff_tempest', count: 1, xp: 2800,
      req: { runecrafting: 40, magic: 32, salvaging: 20 },
      inputs: [{ id: 'alloy_plate', n: 5 }, { id: 'rare_core', n: 3 }, { id: 'coolant', n: 4 }, { id: 'circuit', n: 5 }] },
    { id: 'staff_void', cat: 'runecrafting', skill: 'runecrafting', out: 'staff_void', count: 1, xp: 4800,
      req: { runecrafting: 60, magic: 45 },
      inputs: [{ id: 'alloy_plate', n: 5 }, { id: 'rare_core', n: 4 }, { id: 'void_core', n: 2 }, { id: 'circuit', n: 6 }, { id: 'coolant', n: 4 }] },
    { id: 'voidlance_focus', cat: 'runecrafting', skill: 'runecrafting', out: 'voidlance_focus', count: 1, xp: 2500,
      req: { runecrafting: 60, magic: 48 },
      inputs: [{ id: 'alloy_plate', n: 2 }, { id: 'void_core', n: 1 }, { id: 'rare_core', n: 2 }, { id: 'coolant', n: 2 }] },
    { id: 'staff_void_mk2', cat: 'runecrafting', skill: 'runecrafting', out: 'staff_void_mk2', count: 1, xp: 4000, base: 'staff_void',
      req: { runecrafting: 60, magic: 48 },
      inputs: [{ id: 'staff_void', n: 1 }, { id: 'voidlance_focus', n: 1 }, { id: 'alloy_plate', n: 3 }, { id: 'rare_core', n: 1 }, { id: 'coolant', n: 2 }] },

    // ---- endgame raid keys (can also drop from bottom-floor dungeon bosses)
    { id: 'spire_raid_key', cat: 'runecrafting', skill: 'runecrafting', out: 'spire_raid_key', count: 1, xp: 140,
      req: { runecrafting: 12 },
      inputs: [{ id: 'key', n: 1 }, { id: 'rare_core', n: 1 }, { id: 'soul_gem', n: 1 }] },
    { id: 'forge_raid_key', cat: 'runecrafting', skill: 'runecrafting', out: 'forge_raid_key', count: 1, xp: 150,
      req: { runecrafting: 14 },
      inputs: [{ id: 'key', n: 1 }, { id: 'runite_bar', n: 2 }, { id: 'soul_gem', n: 1 }] },
    { id: 'abyssal_seal_key', cat: 'runecrafting', skill: 'runecrafting', out: 'abyssal_seal_key', count: 1, xp: 160,
      req: { runecrafting: 16 },
      inputs: [{ id: 'key', n: 1 }, { id: 'void_core', n: 1 }, { id: 'soul_gem', n: 1 }] },

    // ==================== HERBLORE & PROVISIONS ====================
    { id: 'bandage', cat: 'provisions', skill: 'herblore', out: 'bandage', count: 2, xp: 10, batch: true,
      req: { herblore: 1 },
      inputs: [{ id: 'biogel', n: 1 }] },
    { id: 'herb_poultice', cat: 'provisions', skill: 'herblore', out: 'bandage', count: 2, xp: 26, batch: true,
      req: { herblore: 1 },
      inputs: [{ id: 'herb', n: 1 }] },
    { id: 'cooked_trout', cat: 'provisions', skill: 'crafting', out: 'cooked_trout', count: 1, xp: 30, batch: true,
      req: { crafting: 1 },
      inputs: [{ id: 'fish', n: 1 }, { id: 'logs', n: 1 }] },
    { id: 'mana_potion', cat: 'provisions', skill: 'herblore', out: 'mana_potion', count: 2, xp: 40, batch: true,
      req: { herblore: 3 },
      inputs: [{ id: 'ether', n: 1 }, { id: 'biogel', n: 1 }] },
    { id: 'medkit', cat: 'provisions', skill: 'herblore', out: 'medkit', count: 1, xp: 35, batch: true,
      req: { herblore: 4 },
      inputs: [{ id: 'biogel', n: 2 }, { id: 'bandage', n: 1 }, { id: 'wiring', n: 1 }] },
    { id: 'stamina_potion', cat: 'provisions', skill: 'herblore', out: 'stamina_potion', count: 1, xp: 48, batch: true,
      req: { herblore: 5 },
      inputs: [{ id: 'herb', n: 2 }, { id: 'logs', n: 1 }] },
    { id: 'greater_mana', cat: 'provisions', skill: 'herblore', out: 'greater_mana', count: 1, xp: 70, batch: true,
      req: { herblore: 8 },
      inputs: [{ id: 'ether', n: 2 }, { id: 'rune_storm', n: 1 }, { id: 'biogel', n: 2 }] },
    { id: 'prayer_potion', cat: 'provisions', skill: 'herblore', out: 'prayer_potion', count: 1, xp: 88, batch: true,
      req: { herblore: 10 },
      inputs: [{ id: 'ranarr_herb', n: 2 }, { id: 'ether', n: 1 }] },
    { id: 'cooked_salmon', cat: 'provisions', skill: 'crafting', out: 'cooked_salmon', count: 1, xp: 68, batch: true,
      req: { crafting: 10 },
      inputs: [{ id: 'raw_salmon', n: 1 }, { id: 'logs', n: 1 }] },
    { id: 'stim', cat: 'provisions', skill: 'herblore', out: 'stim', count: 1, xp: 80, batch: true,
      req: { herblore: 15 },
      inputs: [{ id: 'biogel', n: 3 }, { id: 'coolant', n: 1 }, { id: 'circuit', n: 1 }] },
    { id: 'super_restore', cat: 'provisions', skill: 'herblore', out: 'super_restore', count: 1, xp: 175, batch: true,
      req: { herblore: 25 },
      inputs: [{ id: 'torstol_herb', n: 2 }, { id: 'ranarr_herb', n: 1 }, { id: 'ether', n: 2 }] },
    // Northlight field triage: one-slot expedition supply compression. Gated
    // on the real earned discovery of The Northlight Spire (aurora-landmark)
    // and Herblore 25, this deliberately lossy exchange packs TWO spare
    // ordinary Spirit Salves + TWO spare ordinary Prayer Potions + ONE Torstol
    // Herb (595gp of real supply value) into a single Super Restore (260gp
    // value) so all three restorative categories fit one existing loadout med
    // slot and one native use. It intentionally loses item value AND raw
    // resource capacity for that logistical gain: no yield, value or XP
    // inflation, no reverse recipe, no new item or stat. The ordinary Super
    // Restore recipe above is untouched.
    // spareInputs: medkit and prayer_potion are opt-in and only ever draw from
    // actual Save.spareCount — never the total bank count or affix variants —
    // so reserved selected loadout medicine can never be consumed. Debits go
    // through the exact native Save.removeFromStash inside the existing
    // checked txBegin/txCommit transaction with the same no-op/short/throw/
    // failed-write rollback. masteryExempt: the 595gp→260gp lossy exchange is
    // defined exactly; no herblore mastery saving may ever shrink the cost.
    { id: 'northlight_triage_compression', cat: 'provisions', skill: 'herblore', out: 'super_restore', count: 1, xp: 60, batch: true, masteryExempt: true,
      req: { herblore: 25 },
      discovery: 'landmark:aurora-landmark',
      discoverHint: 'Discover the Northlight Spire landmark in the Aurora Wilds to unlock',
      lackHint: 'Spare Spirit Salves, Prayer Potions and Torstol Herb are costly field supplies — compression trades 595gp of stock to free one loadout slot',
      inputs: [{ id: 'medkit', n: 2 }, { id: 'prayer_potion', n: 2 }, { id: 'torstol_herb', n: 1 }],
      spareInputs: ['medkit', 'prayer_potion'] },
    // Discovery-gated provision: unlocks only after the Verdant Marches icon
    // landmark (The Verdant Crown) is actually discovered in the field.
    { id: 'veil_draught', cat: 'provisions', skill: 'herblore', out: 'veil_draught', count: 1, xp: 55, batch: true,
      req: { herblore: 10 }, discovery: 'landmark:verdant-landmark',
      discoverHint: 'Discover The Verdant Crown in the Verdant Marches to unlock',
      inputs: [{ id: 'herb', n: 2 }, { id: 'ranarr_herb', n: 1 }, { id: 'rune_frost', n: 1 }] },
    // Discovery-gated Runecrafting transmutation: the Veil Rune Prism refines
    // a surplus element batch (3 runes + 1 runic essence) into 2 of the
    // opposite element. Deliberately net-negative in item value (116 in vs
    // 60 out) — the value is element flexibility, not profit — and both
    // directions stay locked behind Runecrafting 10 plus the same persisted
    // Verdant Crown landmark discovery as the veil draught. Craft runs
    // through the existing durable txCommit path: one write with XP, full
    // rollback on no-op/short/throw/quota, stash-only debits (equipped runes
    // are never touched).
    // masteryExempt: the transmutation economy is defined as an exact lossy
    // 3+1→2 exchange; the generic Runecraft Mastery perk (and any material
    // saving) must never inflate its output or shrink its cost.
    { id: 'veil_prism_frost', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_frost', count: 2, xp: 8, batch: true, masteryExempt: true,
      req: { runecrafting: 10 }, discovery: 'landmark:verdant-landmark',
      discoverHint: 'Discover The Verdant Crown in the Verdant Marches to unlock',
      inputs: [{ id: 'rune_fire', n: 3 }, { id: 'ether', n: 1 }] },
    { id: 'veil_prism_fire', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_fire', count: 2, xp: 8, batch: true, masteryExempt: true,
      req: { runecrafting: 10 }, discovery: 'landmark:verdant-landmark',
      discoverHint: 'Discover The Verdant Crown in the Verdant Marches to unlock',
      inputs: [{ id: 'rune_frost', n: 3 }, { id: 'ether', n: 1 }] },
    // Discovery-gated Verdant travel utility: the Veiltrail staff keeps the
    // Arcanist staff frame, spell, cast rate and mana economy but gives up
    // 3 raw damage per missile (17 -> 14) for +2% movement and +0.6 mana
    // regen. Input value 374 caps the output value; one durable craft via
    // the shared txCommit path (exact debit/credit, one write, full rollback
    // on refusal/short/throw/quota). Runecrafting 20 + Verdant Crown.
    { id: 'veiltrail_staff', cat: 'runecrafting', skill: 'runecrafting', out: 'veiltrail_staff', count: 1, xp: 75,
      req: { runecrafting: 20 }, discovery: 'landmark:verdant-landmark',
      discoverHint: 'Discover The Verdant Crown in the Verdant Marches to unlock',
      inputs: [{ id: 'willow_logs', n: 3 }, { id: 'ether', n: 3 }, { id: 'rune_frost', n: 1 }, { id: 'alloy_plate', n: 2 }] },
    { id: 'cooked_shark', cat: 'provisions', skill: 'crafting', out: 'cooked_shark', count: 1, xp: 145, batch: true,
      req: { crafting: 25 },
      inputs: [{ id: 'raw_shark', n: 1 }, { id: 'willow_logs', n: 1 }] },
    // 35experience-targeted-crafting-expedition — real regional expedition
    // alternatives: each recipe is a targeted route gated on the persisted
    // native landmark discovery (Save.isDiscovered only, no manual grants).
    // frostveil_rune_pickaxe turns a Frostveil Crown expedition into the tier
    // 4 rune pickaxe via local Mithril Ore + native Frost Crystal (coolant)
    // hauls instead of the scarce two-Runite-bar ordinary route; the existing
    // 4 ore + 2 logs -> 2 mithril bar intermediary is unchanged. Both are
    // masteryExempt so random smith material saving can never erode the exact
    // earned input value / resource conservation. Same txBegin/txCommit path,
    // same rollback guards; no new loot, prices, persistence or skill gates.
    { id: 'frostveil_rune_pickaxe', cat: 'smithing', skill: 'smithing', out: 'rune_pickaxe', count: 1, xp: 520,
      req: { smithing: 30, mining: 40 }, masteryExempt: true,
      discovery: 'landmark:frost-landmark',
      discoverHint: 'Discover the Aurora Monastery landmark in the Frostveil Crown to unlock',
      lackHint: 'Frost Crystals can drop from Frostveil Crown creatures and containers, and Mithril Ore veins run through the Crown',
      inputs: [{ id: 'mithril_bar', n: 2 }, { id: 'coolant', n: 2 }, { id: 'runite_bar', n: 1 }, { id: 'yew_logs', n: 2 }] },
    // tidemarch_rune_harpoon lets a Tidemarch Isles fisher trade an abundant
    // native Raw Salmon catch for the tier 4 rune harpoon instead of a second
    // scarce Runite Bar plus extra yew timber; ordinary route untouched.
    { id: 'tidemarch_rune_harpoon', cat: 'smithing', skill: 'smithing', out: 'rune_harpoon', count: 1, xp: 510,
      req: { smithing: 30, fishing: 40 }, masteryExempt: true,
      discovery: 'landmark:tide-landmark',
      discoverHint: 'Discover the Smuggler’s Lantern landmark in the Tidemarch Isles to unlock',
      lackHint: 'Raw Salmon are caught at Tidemarch Isles fishing spots',
      inputs: [{ id: 'runite_bar', n: 1 }, { id: 'yew_logs', n: 1 }, { id: 'raw_salmon', n: 9 }] },
  ];

  function primarySkill(r) {
    if (!r) return 'crafting';
    if (r.skill) return r.skill;
    const cat = CATS[r.cat];
    return (cat && cat.skill) || 'crafting';
  }

  function primaryLevelReq(r) {
    const req = (r && r.req) || {};
    const sk = primarySkill(r);
    return req[sk] || 1;
  }

  const BY_ID = {};
  const BY_CAT = {};
  for (let i = 0; i < RECIPES.length; i++) {
    const r = RECIPES[i];
    r.count = r.count || 1;
    r.skill = primarySkill(r);
    r._req = r.req || {};
    BY_ID[r.id] = r;
    if (!BY_CAT[r.cat]) BY_CAT[r.cat] = [];
    BY_CAT[r.cat].push(r);
  }
  for (let c = 0; c < CAT_ORDER.length; c++) {
    const list = BY_CAT[CAT_ORDER[c]] || [];
    list.sort(function (a, b) {
      const la = primaryLevelReq(a);
      const lb = primaryLevelReq(b);
      if (la !== lb) return la - lb;
      return RECIPES.indexOf(a) - RECIPES.indexOf(b);
    });
  }

  // --------------------------------------------------------------- lookups
  function recipe(id) { return BY_ID[id] || null; }
  function outDef(r) { return r ? RS.ITEMS[r.out] || null : null; }
  function skillLevel(id) { return RS.Skills ? RS.Skills.level(id) : 1; }
  function have(id) { return RS.Save ? RS.Save.stashCountAny(id) : 0; }
  // Gear base inputs of Mk II upgrade and spare reforge recipes only consume
  // spare, non-affixed copies so equipped or affixed gear is never eaten.
  function isBaseGearInput(r, inp) { return !!(r && r.base && inp && inp.id === r.base); }
  // Opt-in spare-only inputs (e.g. Northlight triage supplies): only actual
  // Save.spareCount qualifies, with no fallback to the total bank count or to
  // affix variants, so reserved selected loadout items are never consumed.
  function isSpareInput(r, inp) {
    return !!(r && Array.isArray(r.spareInputs) && inp && r.spareInputs.indexOf(inp.id) !== -1);
  }
  function haveFor(r, inp) {
    if (isBaseGearInput(r, inp) && RS.Save && RS.Save.spareCount) return RS.Save.spareCount(inp.id);
    if (isSpareInput(r, inp)) return RS.Save && RS.Save.spareCount ? RS.Save.spareCount(inp.id) : 0;
    return have(inp.id);
  }

  function grouped(catFilter) {
    const out = [];
    for (let i = 0; i < CAT_ORDER.length; i++) {
      const cat = CAT_ORDER[i];
      if (catFilter && catFilter !== 'all' && catFilter !== cat) continue;
      const list = BY_CAT[cat] || [];
      if (!list.length) continue;
      out.push({
        id: cat,
        name: CATS[cat].name,
        short: CATS[cat].short,
        skill: CATS[cat].skill,
        icon: CATS[cat].icon,
        sub: CATS[cat].sub,
        recipes: list.slice(),
      });
    }
    return out;
  }

  function check(r) {
    if (typeof r === 'string') r = recipe(r);
    if (!r) return { ok: false, reason: 'Unknown recipe', reqs: [], ings: [], lacking: [], maxCount: 0 };
    const reqs = [];
    let firstUnmet = null;
    const req = r.req || {};
    for (let i = 0; i < SKILL_ORDER.length; i++) {
      const skill = SKILL_ORDER[i];
      const need = req[skill];
      if (!need) continue;
      const def = RS.SKILLS && RS.SKILLS[skill];
      const lv = skillLevel(skill);
      const ok = lv >= need;
      const entry = {
        skill: skill, need: need, have: lv, ok: ok,
        name: def ? def.name : skill,
        icon: def ? def.icon : 'skill_crafting',
        color: def ? def.color : '#c9a4ff',
      };
      reqs.push(entry);
      if (!ok && !firstUnmet) firstUnmet = entry;
    }
    const ings = [];
    let maxByIngs = Infinity;
    for (let i = 0; i < r.inputs.length; i++) {
      const inp = r.inputs[i];
      const def = RS.ITEMS[inp.id] || null;
      const h = haveFor(r, inp);
      const possible = inp.n > 0 ? Math.floor(h / inp.n) : 0;
      if (possible < maxByIngs) maxByIngs = possible;
      ings.push({
        id: inp.id, def: def, name: def ? def.name : inp.id,
        have: h, need: inp.n, ok: h >= inp.n, short: Math.max(0, inp.n - h),
      });
    }
    if (!isFinite(maxByIngs)) maxByIngs = 0;
    const lacking = ings.filter(function (x) { return !x.ok; });
    const bpMissing = !!(r.blueprint && RS.Enchanting && !RS.Enchanting.hasBlueprint(r.blueprint));
    // Discovery-gated recipes stay visibly locked — native requirements and
    // ingredient hints still render, but no craftable count and no craft —
    // until the matching place is truly discovered. Save.isDiscovered is the
    // only unlock state; no new storage schema.
    const discLocked = !!r.discovery &&
      !(RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered(r.discovery));
    let reason = '';
    if (discLocked) {
      reason = r.discoverHint || 'Discover the hidden realm to unlock';
    } else if (bpMissing) {
      const bpDef = RS.ITEMS && RS.ITEMS[r.blueprint];
      reason = 'Requires ' + (bpDef ? bpDef.name : 'Raid Blueprint');
    } else if (firstUnmet) {
      reason = 'Requires ' + firstUnmet.name + ' Lv ' + firstUnmet.need;
    } else if (lacking.length === 1) {
      reason = 'Need ' + lacking[0].short + ' more ' + lacking[0].name;
    } else if (lacking.length > 1) {
      reason = 'Missing ' + lacking.map(function (x) { return x.short + ' ' + x.name; }).join(', ');
    }
    // Discovered recipes may carry a truthful native source hint so a short
    // resource points the player at the real regional target (only recipes
    // that define lackHint are affected; never a guaranteed-loot claim).
    if (lacking.length && r.lackHint) reason += ' — ' + r.lackHint;
    const ok = !discLocked && !bpMissing && !firstUnmet && lacking.length === 0;
    return {
      ok: ok,
      bpMissing: bpMissing,
      reason: reason,
      reqs: reqs,
      ings: ings,
      lacking: lacking,
      maxCount: ok ? maxByIngs : 0,
    };
  }

  function canCraft(id) { return check(id).ok; }
  function maxCraftable(id) { return check(id).maxCount; }

  function countCraftable(catFilter) {
    let n = 0;
    for (let i = 0; i < RECIPES.length; i++) {
      if (catFilter && catFilter !== 'all' && RECIPES[i].cat !== catFilter) continue;
      if (check(RECIPES[i]).ok) n++;
    }
    return n;
  }

  function countByCat(catId) {
    const list = BY_CAT[catId] || [];
    let ready = 0;
    for (let i = 0; i < list.length; i++) if (check(list[i]).ok) ready++;
    return { ready: ready, total: list.length };
  }

  // Explicit batch quantities must be real numbers. Coercing garbage
  // ('abc', true, {}, [2], NaN, Symbol, BigInt) used to silently craft and
  // spend real materials/XP, so malformed explicit counts are rejected here,
  // before any mutation. Omitted input keeps the legacy default of 1;
  // Infinity caps at maxCount in craft().
  function batchRequest(times) {
    if (times === undefined || times === null || times === '') return 1;
    if (typeof times !== 'number' || times !== times) return null; // wrong type or NaN
    return times;
  }

  function craft(id, times) {
    const r = recipe(id);
    if (!r) return { ok: false, reason: 'Unknown recipe' };
    if (!RS.Save) return { ok: false, reason: 'Bank unavailable' };
    const c = check(r);
    if (!c.ok) return { ok: false, reason: c.reason };
    const def = outDef(r);
    if (!def) return { ok: false, reason: 'Unknown item' };

    const reqTimes = batchRequest(times);
    if (reqTimes === null) return { ok: false, reason: 'Invalid craft count' };
    if (reqTimes < 1) return { ok: false, reason: 'Craft at least 1 at a time' };
    const nTimes = Math.min(Math.floor(reqTimes), Math.max(1, c.maxCount));
    if (!(nTimes >= 1)) return { ok: false, reason: c.reason || 'Cannot craft' };

    const perks = (RS.Enchanting && RS.Enchanting.getPerks) ? RS.Enchanting.getPerks() : null;
    const primarySk = primarySkill(r);
    const saveChance = perks
      ? (primarySk === 'smithing' ? (perks.smithSaveChance || 0)
        : (primarySk === 'herblore' ? (perks.herbloreSaveChance || 0)
        : (primarySk === 'crafting' ? (perks.craftSaveChance || 0) : 0)))
      : 0;
    // masteryExempt recipes keep their exact ingredient cost: no material
    // saving may ever reduce 3+1 below the stated debit (runecrafting has no
    // save chance today, but the invariant must not depend on that).
    const savedMats = !r.masteryExempt && saveChance > 0 && Math.random() < saveChance;
    if (typeof RS.Save.txBegin !== 'function' || typeof RS.Save.txCommit !== 'function' || typeof RS.Save.txAbort !== 'function') {
      // The durable transaction API is a hard dependency; refuse rather than
      // risk a non-durable half craft (spend without XP, or XP that vanishes
      // on reload while the bank write already landed).
      return { ok: false, reason: 'Bank unavailable' };
    }
    // Snapshot the whole stash (stack object refs + counts) before touching
    // anything. The entire craft — input debits, output grant, craft record
    // and XP — is staged in memory inside ONE Save transaction and the
    // single txCommit write is the only observable durable change, so XP can
    // never disappear on reload while the bank write already landed. On ANY
    // failure — refusal, no-op/short/over grant, throw or quota — txAbort
    // rolls the profile back and the retained original stash array (same
    // object, same stack refs, order and counts) is reattached, because
    // txAbort swaps the profile for a deep snapshot clone. A rejected craft
    // must never eat materials, mint output, grant XP or reorder the bank,
    // and a retry can then succeed exactly once.
    const stash = (RS.Save.data && RS.Save.data.stash) || RS.Save.stash;
    const stashSnap = [];
    for (let i = 0; i < stash.length; i++) {
      stashSnap.push({ ref: stash[i], n: stash[i].count });
    }
    function restoreStash() {
      stash.length = 0;
      for (let i = 0; i < stashSnap.length; i++) {
        stashSnap[i].ref.count = stashSnap[i].n;
        stash.push(stashSnap[i].ref);
      }
    }
    function rollback(reason) {
      RS.Save.txAbort();
      if (RS.Save.data) RS.Save.data.stash = stash;
      restoreStash();
      return { ok: false, reason: reason };
    }
    // Exact aggregate real per-input deltas, including affix variants that
    // removeAnyFromStash may consume. Duplicate input ids in one recipe are
    // summed so the check stays exact.
    const inBefore = [];
    const inSeen = {};
    for (let i = 0; i < r.inputs.length; i++) {
      const iid = r.inputs[i].id;
      if (inSeen[iid] === undefined) { inSeen[iid] = inBefore.length; inBefore.push({ id: iid, n: have(iid), cost: 0 }); }
    }
    function tallyCost(iid, cost) {
      const k = inSeen[iid];
      if (k !== undefined) inBefore[k].cost += cost;
    }
    function inputsVerified() {
      for (let i = 0; i < inBefore.length; i++) {
        if (have(inBefore[i].id) !== inBefore[i].n - inBefore[i].cost) return false;
      }
      return true;
    }
    RS.Save.txBegin();
    try {
      for (let i = 0; i < r.inputs.length; i++) {
        const inp = r.inputs[i];
        let cost = inp.n * nTimes;
        if (savedMats && cost > 1) cost = Math.max(1, cost - 1);
        const removed = isBaseGearInput(r, inp)
          ? (RS.Save.spareCount(inp.id) >= cost && RS.Save.removeFromStash(inp.id, cost))
          : (isSpareInput(r, inp)
            ? (RS.Save.spareCount && RS.Save.spareCount(inp.id) >= cost && RS.Save.removeFromStash(inp.id, cost))
            : RS.Save.removeAnyFromStash(inp.id, cost));
        if (!removed) {
          return rollback('Missing ' + (RS.ITEMS[inp.id] ? RS.ITEMS[inp.id].name : inp.id));
        }
        tallyCost(inp.id, cost);
      }
      // A remover that lies (returns true without debiting, or debits only
      // part) must never mint output: verify the real aggregate deltas now.
      if (!inputsVerified()) {
        return rollback('Bank error — crafting cancelled');
      }
    } catch (err) {
      return rollback('Bank error — crafting cancelled');
    }
    // Generic Runecraft Mastery bonus stays for genuine rune crafting, but
    // masteryExempt transmutations are an exact lossy exchange: output must
    // never exceed count * nTimes or the net-negative value invariant breaks.
    // "Genuine rune crafting" means actual rune/ether outputs only — the
    // blueprint rune_astral included. Batch runecrafting recipes whose output
    // is not a rune (teleport tablets, Identify Scrolls, …) never earn the
    // bonus; their authored count stays exact.
    const outId = r.out;
    const genuineRuneOut = typeof outId === 'string' && (outId === 'ether' || outId.indexOf('rune_') === 0);
    const rcBonus = (perks && !r.masteryExempt && primarySk === 'runecrafting' && r.batch && genuineRuneOut && perks.runecraftBonus > 0) ? perks.runecraftBonus * nTimes : 0;
    const totalOut = r.count * nTimes + rcBonus;
    const totalXp = r.xp * nTimes;
    // Output grant, craft record and XP all stage in the same open
    // transaction; addToStash is void by design, so its return value says
    // nothing: verify the ACTUAL stash delta for the output item (a no-op,
    // short or over grant all roll the whole craft back). The single
    // txCommit write — which must be the only durable write — then persists
    // inputs, output, record and XP together, so a reload can never lose
    // the XP while keeping the bank spend.
    function liveStash() {
      return (RS.Save.data && RS.Save.data.stash) || RS.Save.stash || [];
    }
    function outStackCount() {
      let c = 0;
      const st = liveStash();
      for (let i = 0; i < st.length; i++) if (st[i].id === r.out) c += st[i].count;
      return c;
    }
    const outBefore = outStackCount();
    const craftedBefore = (RS.Save.data && RS.Save.data.stats && RS.Save.data.stats.crafted) || 0;
    try {
      RS.Save.addToStash([{ id: r.out, count: totalOut }], true);
      if (outStackCount() !== outBefore + totalOut) {
        return rollback('Bank error — crafting cancelled');
      }
      if (RS.Save.recordCraft) RS.Save.recordCraft(nTimes, true);
      const craftedAfter = (RS.Save.data && RS.Save.data.stats && RS.Save.data.stats.crafted) || 0;
      if (RS.Save.recordCraft && craftedAfter !== craftedBefore + nTimes) {
        return rollback('Bank error — crafting cancelled');
      }
      const primary = primarySkill(r);
      let leveled = 0;
      // Expected credited XP: Camp craft only runs from home.js with the raid
      // multiplier reset to 1 (main.js), so only the diary perk can scale it;
      // raidXpMul has no getter and none may be invented. Mirror the exact
      // Skills.addXp arithmetic — diary multiplier, level-99 cap clamp and
      // 0.1 rounding — so the ACTUAL stored delta can be verified before the
      // single durable write. Legitimate capped-zero and fractional bonuses
      // therefore still match exactly.
      const xpCap = (RS.Skills && typeof RS.Skills.xpForLevel === 'function')
        ? RS.Skills.xpForLevel(99) : Infinity;
      let xpMult = 1;
      if (RS.Collection && RS.Collection.getDiaryPerks) {
        const _dp = RS.Collection.getDiaryPerks();
        if (_dp && _dp.xpMul) xpMult *= (1 + _dp.xpMul);
        if (_dp && _dp.gatherXpMul &&
            (primary === 'mining' || primary === 'woodcutting' || primary === 'fishing' || primary === 'herblore')) {
          xpMult *= (1 + _dp.gatherXpMul);
        }
      }
      let xpEff = totalXp;
      if (xpMult !== 1) xpEff = totalXp * xpMult;
      function curXp() {
        const v = (RS.Skills && typeof RS.Skills.xp === 'function') ? RS.Skills.xp(primary) : 0;
        return (typeof v === 'number' && isFinite(v)) ? v : 0;
      }
      const xpPrev = curXp();
      const xpStored = Math.round(Math.min(xpCap, xpPrev + xpEff) * 10) / 10;
      const xpExpected = Math.round((xpStored - xpPrev) * 10) / 10;
      let xpCredited = totalXp;
      if (RS.Skills) {
        // XP is credited BEFORE the single commit write so it is part of the
        // same durable snapshot as the bank changes; level-up/milestone user
        // feedback is deferred by Skills via Save.txDefer and dropped with
        // the rolled-back profile if the commit fails.
        leveled += RS.Skills.addXp(primary, totalXp);
        // A silent no-op, short or over credit must never reach storage: the
        // exact expected delta must actually be stored (including a legit
        // capped zero and fractional diary bonus). Any mismatch rolls the
        // whole craft back — milestone data grants and deferred feedback
        // drop with the aborted profile, so a retry succeeds exactly once.
        xpCredited = Math.round((curXp() - xpPrev) * 10) / 10;
        if (xpCredited !== xpExpected) {
          return rollback('Bank error — crafting cancelled');
        }
      }
      if (!RS.Save.txCommit()) {
        return rollback('Bank error — crafting cancelled');
      }
      const skillDef = RS.SKILLS && RS.SKILLS[primary];
      return {
        ok: true,
        recipe: r,
        item: def,
        out: r.out,
        count: totalOut,
        times: nTimes,
        // Report the ACTUAL credited delta (never the requested amount): a
        // legitimately capped grant must not show phantom XP feedback.
        xp: xpCredited > 0 ? xpCredited : 0,
        leveled: leveled,
        skill: primary,
        skillName: skillDef ? skillDef.name : primary,
      };
    } catch (err) {
      return rollback('Bank error — crafting cancelled');
    }
  }

  function statChips(def) {
    const out = [];
    if (!def) return out;
    if (def.cat === 'weapon') {
      out.push(['DMG', def.bolts ? def.damage + '×' + def.bolts : String(def.damage)]);
      out.push(['RATE', def.fireRate + '/s']);
      if (def.kind === 'melee') {
        out.push(['REACH', (def.reach / 16).toFixed(1) + 'm']);
        if (def.knock >= 150) out.push(['KNOCK', String(def.knock)]);
      } else if (def.kind === 'ranged') {
        out.push(['RANGE', def.range >= 1400 ? 'Long' : (def.range >= 900 ? 'Med' : 'Short')]);
        if (def.pierce) out.push(['PIERCE', String(def.pierce)]);
      } else {
        out.push(['COST', def.manaCost + '/c']);
        out.push(['MANA', String(def.manaPool)]);
        if (def.pierce) out.push(['PIERCE', String(def.pierce)]);
        else out.push(['RANGE', def.range >= 1400 ? 'Long' : (def.range >= 900 ? 'Med' : 'Short')]);
      }
    } else if (def.cat === 'armor') {
      if (def.bonusHp) out.push(['HP', '+' + def.bonusHp]);
      if (def.dr) out.push(['DEF', Math.round(def.dr * 100) + '%']);
      if (def.defBonus) out.push(['ARMOUR', '+' + def.defBonus]);
      out.push(['TIER', (RS.RARITY[def.rarity] || RS.RARITY.common).name]);
    } else if (def.cat === 'consumable') {
      if (def.heal) out.push(['HEALS', '+' + def.heal + ' HP']);
      if (def.restoreMana) out.push(['MANA', '+' + def.restoreMana]);
      if (def.restorePrayer) out.push(['PRAYER', '+' + def.restorePrayer]);
      if (def.restoreRun) out.push(['RUN', '+' + def.restoreRun]);
      if (def.slot === 'ammo') out.push(['SLOT', 'Ammo / Rune']);
      out.push(['STACK', String(def.maxStack || 1)]);
    } else if (def.cat === 'tool') {
      if (def.gatherSpeed) out.push(['SPEED', Math.round(def.gatherSpeed * 100) + '%']);
      if (def.toolKind) out.push(['TOOL', def.toolKind.toUpperCase()]);
      out.push(['VALUE', RS.Items.fmtValue(def.value)]);
    } else {
      out.push(['TYPE', 'Material']);
      out.push(['VALUE', RS.Items.fmtValue(def.value)]);
    }
    return out;
  }

  // --------------------------------------------------- salvage & forge engines
  const RARITY_ORDER = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5 };

  function baseItemId(id) {
    if (typeof id !== 'string') return '';
    const idx = id.indexOf('~');
    return idx >= 0 ? id.slice(0, idx) : id;
  }

  function isSalvageable(defOrId) {
    const def = typeof defOrId === 'string' ? (RS.ITEMS && RS.ITEMS[defOrId]) : defOrId;
    if (!def) return false;
    if (def.cat === 'weapon' || def.cat === 'tool') return true;
    if (def.cat === 'armor') {
      const slot = RS.Equipment ? RS.Equipment.slotOf(def) : def.slot;
      return slot !== 'ammo';
    }
    return false;
  }

  function isTemperable(defOrId) {
    const def = typeof defOrId === 'string' ? (RS.ITEMS && RS.ITEMS[defOrId]) : defOrId;
    if (!def) return false;
    if (def.cat === 'weapon') return true;
    if (def.cat === 'armor') {
      const slot = RS.Equipment ? RS.Equipment.slotOf(def) : def.slot;
      return slot !== 'ammo';
    }
    return false;
  }

  function tierInfo(def) {
    const t = (def && def.tier && RS.TIERS && RS.TIERS[def.tier]) ? RS.TIERS[def.tier] : null;
    if (t) {
      const sk = t.family === 'leather' ? 'crafting' : (t.family === 'robe' ? 'runecrafting' : 'smithing');
      return { family: t.family, order: t.order || 1, tierMeta: t, stationSkill: sk };
    }
    if (def && def.cat === 'tool') {
      return { family: 'metal', order: Math.max(1, def.toolTier || 1), tierMeta: null, stationSkill: 'smithing' };
    }
    const family = def && def.kind === 'magic' ? 'robe' : (def && def.kind === 'ranged' ? 'leather' : 'metal');
    const order = (def && RARITY_ORDER[def.rarity]) || 1;
    const sk = family === 'leather' ? 'crafting' : (family === 'robe' ? 'runecrafting' : 'smithing');
    return { family: family, order: order, tierMeta: null, stationSkill: sk };
  }

  // Scimitar-specific salvage authority: the low-cost Smithing 3 recipe
  // (alloy_plate + scrap_metal + wiring, 106 value) must not mint high-tier
  // rune salvage (~900 value + 4 rare mats per craft). Provenance cannot be
  // distinguished at the same base id, so ALL scimitar salvage (plain and
  // `scimitar~affix` variants) follows the low-recipe authority — identical
  // to its twin low-recipe sword. tierInfo itself is untouched: temper and
  // gear-tier heuristics must keep the real rune tier.
  const SCIMITAR_SALVAGE_ORDER = 1;
  function salvageAuthority(def) {
    const ti = tierInfo(def);
    if (def && baseItemId(def.id) === 'scimitar' && ti.family === 'metal') {
      return { family: ti.family, order: SCIMITAR_SALVAGE_ORDER, tierMeta: null, stationSkill: ti.stationSkill };
    }
    return ti;
  }

  function addMat(map, id, n) {
    if (!id || !(n > 0) || !RS.ITEMS || !RS.ITEMS[id]) return;
    map[id] = (map[id] || 0) + Math.floor(n);
  }

  function salvagePreview(id, qty) {
    const def = typeof id === 'string' ? (RS.ITEMS && RS.ITEMS[id]) : id;
    const n = Math.max(1, Math.floor(qty || 1));
    if (!def || !isSalvageable(def)) return { ok: false, reason: 'Cannot salvage this item', items: [], coins: 0, xp: 0, skillXp: {} };
    const ti = salvageAuthority(def);
    const order = ti.order;
    const fam = ti.family;
    const isAffix = def.id.indexOf('~') !== -1;
    const isHeavy = def.cat === 'weapon' || def.slot === 'body' || def.slot === 'legs' || def.slot === 'shield';
    const mats = {};

    if (def.cat === 'tool') {
      if (order <= 1) { addMat(mats, 'scrap_metal', 1 * n); addMat(mats, 'logs', 1 * n); }
      else if (order === 2) { addMat(mats, 'ore', 2 * n); addMat(mats, 'logs', 1 * n); }
      else if (order === 3) { addMat(mats, 'mithril_bar', 1 * n); addMat(mats, 'willow_logs', 1 * n); }
      else { addMat(mats, 'runite_bar', 1 * n); addMat(mats, 'yew_logs', 1 * n); }
    } else if (fam === 'metal') {
      if (order <= 1) { addMat(mats, 'scrap_metal', (isHeavy ? 2 : 1) * n); addMat(mats, 'ore', 1 * n); }
      else if (order === 2) { addMat(mats, 'scrap_metal', 2 * n); addMat(mats, 'ore', (isHeavy ? 2 : 1) * n); }
      else if (order === 3) { addMat(mats, 'alloy_plate', 1 * n); addMat(mats, 'scrap_metal', 2 * n); }
      else if (order === 4) { addMat(mats, 'mithril_bar', 1 * n); addMat(mats, 'mithril_ore', 1 * n); if (isHeavy) addMat(mats, 'alloy_plate', 1 * n); }
      else if (order === 5) { addMat(mats, 'mithril_bar', 2 * n); addMat(mats, 'alloy_plate', 1 * n); if (isHeavy) addMat(mats, 'coolant', 1 * n); }
      else if (order === 6) { addMat(mats, 'runite_bar', 1 * n); addMat(mats, 'runite_ore', 1 * n); addMat(mats, 'circuit', 1 * n); if (isHeavy) addMat(mats, 'rare_core', 1 * n); }
      else { addMat(mats, 'runite_bar', 2 * n); addMat(mats, 'rare_core', 1 * n); addMat(mats, 'soul_gem', 1 * n); if (isHeavy) addMat(mats, 'void_core', 1 * n); }
    } else if (fam === 'leather') {
      if (order <= 1) { addMat(mats, 'wiring', (isHeavy ? 2 : 1) * n); addMat(mats, 'logs', 1 * n); }
      else if (order === 2) { addMat(mats, 'wiring', 2 * n); addMat(mats, 'scrap_metal', 1 * n); addMat(mats, 'willow_logs', 1 * n); }
      else if (order === 3) { addMat(mats, 'wiring', 2 * n); addMat(mats, 'alloy_plate', 1 * n); addMat(mats, 'willow_logs', (isHeavy ? 2 : 1) * n); }
      else if (order === 4) { addMat(mats, 'alloy_plate', (isHeavy ? 2 : 1) * n); addMat(mats, 'yew_logs', 2 * n); addMat(mats, 'coolant', 1 * n); }
      else { addMat(mats, 'alloy_plate', 2 * n); addMat(mats, 'yew_logs', 2 * n); addMat(mats, 'rare_core', 1 * n); addMat(mats, 'soul_gem', 1 * n); }
    } else {
      // robe / magic
      if (order <= 1) { addMat(mats, 'ether', (isHeavy ? 2 : 1) * n); addMat(mats, 'wiring', 1 * n); }
      else if (order === 2) { addMat(mats, 'ether', 2 * n); addMat(mats, 'circuit', 1 * n); addMat(mats, 'wiring', 1 * n); }
      else if (order === 3) { addMat(mats, 'ether', 3 * n); addMat(mats, 'circuit', (isHeavy ? 2 : 1) * n); addMat(mats, 'coolant', 1 * n); }
      else if (order === 4) { addMat(mats, 'ether', 3 * n); addMat(mats, 'circuit', 2 * n); addMat(mats, 'rare_core', 1 * n); }
      else { addMat(mats, 'ether', 4 * n); addMat(mats, 'rare_core', 1 * n); addMat(mats, 'soul_gem', 1 * n); if (isHeavy) addMat(mats, 'void_core', 1 * n); }
    }

    if (isAffix) {
      addMat(mats, order >= 3 ? 'circuit' : 'ether', 1 * n);
    }

    const coins = Math.max(10, Math.round((def.value || 40) * 0.25)) * n;
    const salvXp = Math.round(14 + order * 14 + (isAffix ? 10 : 0)) * n;
    const stXp = Math.round(10 + order * 10) * n;
    const skillXp = { salvaging: salvXp };
    skillXp[ti.stationSkill] = stXp;
    const items = [];
    for (const k in mats) {
      const md = RS.ITEMS[k];
      items.push({ id: k, name: md ? md.name : k, count: mats[k], def: md || null });
    }
    const stDef = RS.SKILLS && RS.SKILLS[ti.stationSkill];
    const spare = RS.Save && RS.Save.spareCount ? RS.Save.spareCount(def.id) : 0;
    return {
      ok: true,
      canRun: spare >= n,
      spare: spare,
      id: def.id,
      def: def,
      qty: n,
      items: items,
      coins: coins,
      xp: salvXp + stXp,
      salvXp: salvXp,
      stationXp: stXp,
      skillXp: skillXp,
      stationSkill: ti.stationSkill,
      stationSkillName: stDef ? stDef.name : ti.stationSkill,
    };
  }

  // ------------------------------------------------ single-action durability
  // Single salvage/temper is a one-write transaction. Every stash/temper/
  // stat mutation is verified against the real stash readers before any XP is
  // granted, and XP is staged inside an open save transaction so the single
  // commit write carries costs, rewards, stats and XP together (previously the
  // profile was saved before addXp, so live skill XP was lost on reload).
  // Any refusal — silent no-op, short or partial debit, unapplied temper
  // level, or storage failure — restores the exact pre-action profile in
  // place: the stash array and every element keep their identity (no
  // Save.txAbort rebind), nothing reaches storage and no deferred feedback is
  // released, so one retry grants costs/rewards/XP exactly once.

  function singleTxSnapshot() {
    const d = RS.Save.data;
    const els = d.stash.slice();
    return {
      content: JSON.parse(JSON.stringify(d)),
      els: els,
      counts: els.map(function (s) { return s.count; }),
      arr: d.stash,
    };
  }

  // In-place content restore: every touched object keeps its identity; the
  // stash array and its elements keep theirs too — only counts/order are
  // rebuilt from the captured references, and keys the action created are
  // removed again (exact float skill XP, deleted temper levels, stats).
  function singleTxRestore(snap) {
    const d = RS.Save.data;
    restoreDeepInto(d, snap.content, 'stash');
    const arr = snap.arr || d.stash;
    arr.length = 0;
    for (let i = 0; i < snap.els.length; i++) {
      snap.els[i].count = snap.counts[i];
      arr.push(snap.els[i]);
    }
  }

  // Close the transaction this action owns — still open, or one whose commit
  // write failed (Save keeps its snapshot and queued feedback until the caller
  // aborts) — so no feedback from a failed action can leak into the next
  // action's commit, then restore the exact pre-action profile in place with
  // the original stash array and element identities. txAbort may rebind
  // Save.data to its internal snapshot; reattaching the captured stash array
  // before the in-place restore undoes that for the bank.
  function singleTxFail(snap) {
    if (RS.Save.txAbort) {
      try { RS.Save.txAbort(); } catch (e) { /* best-effort close */ }
    }
    if (RS.Save.data && snap.arr) RS.Save.data.stash = snap.arr;
    singleTxRestore(snap);
  }

  // Mirror the exact Skills.addXp arithmetic so the ACTUAL credited delta can
  // be verified before the single durable write: Camp actions run with the
  // raid multiplier at 1 (main.js), only the diary xpMul can scale, the level
  // 99 cap clamps and 0.1 rounding applies to the stored value. Legitimate
  // capped-zero and fractional bonuses therefore still match exactly; a
  // silent no-op, short or over credit does not.
  function xpGrantExpected(skill, base, amount) {
    let mult = 1;
    if (RS.Collection && RS.Collection.getDiaryPerks) {
      const _dp = RS.Collection.getDiaryPerks();
      if (_dp && _dp.xpMul) mult *= (1 + _dp.xpMul);
    }
    const cap = (RS.Skills && typeof RS.Skills.xpForLevel === 'function')
      ? RS.Skills.xpForLevel(99) : Infinity;
    let eff = amount;
    if (mult !== 1) eff = amount * mult;
    const stored = Math.round(Math.min(cap, base + eff) * 10) / 10;
    return Math.round((stored - base) * 10) / 10;
  }

  function skillXpNow(skill) {
    const v = (RS.Skills && typeof RS.Skills.xp === 'function') ? RS.Skills.xp(skill) : 0;
    return (typeof v === 'number' && isFinite(v)) ? v : 0;
  }

  function restoreDeepInto(dst, src, skipKey) {
    for (const k in dst) {
      if (k === skipKey) continue;
      if (!Object.prototype.hasOwnProperty.call(src, k)) delete dst[k];
    }
    for (const k in src) {
      if (k === skipKey) continue;
      if (!Object.prototype.hasOwnProperty.call(dst, k)) { dst[k] = src[k]; continue; }
      const sv = src[k], dv = dst[k];
      const sObj = sv !== null && typeof sv === 'object';
      const dObj = dv !== null && typeof dv === 'object';
      if (sObj && dObj && Array.isArray(sv) === Array.isArray(dv)) {
        if (Array.isArray(sv)) {
          dv.length = 0;
          for (let i = 0; i < sv.length; i++) dv.push(sv[i]);
        } else restoreDeepInto(dv, sv);
      } else dst[k] = sv;
    }
  }

  function salvageFail(reason) {
    return { ok: false, reason: reason, itemCount: 0, materials: [], coins: 0, xp: 0, skillXp: {} };
  }

  function salvage(id, qty) {
    const n = Math.max(1, Math.floor(qty || 1));
    const prev = salvagePreview(id, n);
    if (!prev.ok) return prev;
    if (!RS.Save) return { ok: false, reason: 'No save' };
    const spare = RS.Save.spareCount ? RS.Save.spareCount(id) : RS.Save.stashCount(id);
    if (spare < n) return { ok: false, reason: 'Item is equipped — unequip first' };
    // An unrelated transaction already owns the profile: refuse without
    // touching anything rather than nesting inside someone else's snapshot.
    if (RS.Save.txOpen && RS.Save.txOpen()) {
      return salvageFail('Busy — try again in a moment');
    }
    const snap = singleTxSnapshot();
    const gearBefore = RS.Save.stashCount(id);
    const temperBefore = RS.Save.getTemper ? RS.Save.getTemper(id) : 0;
    const toAdd = prev.items.map(function (m) { return { id: m.id, count: m.count }; });
    const rewardBefore = {};
    for (let i = 0; i < toAdd.length; i++) rewardBefore[toAdd[i].id] = RS.Save.stashCount(toAdd[i].id);
    if (prev.coins > 0 && RS.ITEMS.coins) {
      rewardBefore.coins = RS.Save.stashCount('coins');
      toAdd.push({ id: 'coins', count: prev.coins });
    }
    const salvSnap = (snap.content.stats && snap.content.stats.salvaged) || 0;
    let leveled = 0;
    try {
      // Gear debit: exact-id stack, last spare removed item-level.
      if (!RS.Save.removeFromStash(id, n)) throw new Error('salvage-refused');
      if (RS.Save.stashCount(id) !== gearBefore - n) throw new Error('salvage-verify');
      const lastSpare = RS.Save.stashCount(id) <= 0;
      if (lastSpare && RS.Save.setTemper) RS.Save.setTemper(id, 0, true);
      if (RS.Save.getTemper) {
        const wantTemper = lastSpare && RS.Save.setTemper ? 0 : temperBefore;
        if (RS.Save.getTemper(id) !== wantTemper) throw new Error('salvage-verify');
      }
      // Material + coin credits: every stack must land on its exact count.
      RS.Save.addToStash(toAdd, true);
      for (let i = 0; i < toAdd.length; i++) {
        if (RS.Save.stashCount(toAdd[i].id) !== rewardBefore[toAdd[i].id] + toAdd[i].count) throw new Error('salvage-verify');
      }
      if (RS.Save.recordSalvage) {
        RS.Save.recordSalvage(n, true);
        if (((RS.Save.data.stats && RS.Save.data.stats.salvaged) || 0) !== salvSnap + n) throw new Error('salvage-verify');
      }
      RS.Save.validateLoadout(true);
      // One durable write: XP (and any level-up feedback/autosave) is staged
      // inside the open transaction, then committed atomically with the rest.
      // The ACTUAL credited delta per skill must match the mirrored expected
      // delta (cap/diary included); a silent no-op, short or over credit
      // rolls the whole salvage back.
      if (RS.Save.txBegin) RS.Save.txBegin();
      if (RS.Skills) {
        for (const sk in prev.skillXp) {
          if (prev.skillXp[sk] > 0) {
            const xpPrev = skillXpNow(sk);
            const xpWant = xpGrantExpected(sk, xpPrev, prev.skillXp[sk]);
            leveled += RS.Skills.addXp(sk, prev.skillXp[sk]);
            const xpGot = Math.round((skillXpNow(sk) - xpPrev) * 10) / 10;
            if (xpGot !== xpWant) throw new Error('salvage-xp');
          }
        }
      }
      const committed = RS.Save.txCommit ? RS.Save.txCommit() : (RS.Save.save ? RS.Save.save() : true);
      if (!committed) throw new Error('salvage-storage');
    } catch (err) {
      singleTxFail(snap);
      return salvageFail(err && err.message === 'salvage-storage'
        ? 'Save failed — nothing was lost, try again'
        : 'Salvage failed — nothing was lost');
    }
    return Object.assign({}, prev, { ok: true, salvagedCount: n, leveled: leveled });
  }

  function bulkSalvageCandidates(mode) {
    const entries = [];
    if (!RS.Save || !RS.Save.data) return entries;
    const stash = RS.Save.data.stash || [];
    const eqMap = RS.Save.equippedCounts ? RS.Save.equippedCounts() : {};
    const lo = RS.Save.data.loadout || { gear: {} };

    if (mode === 'duplicates') {
      const groups = {};
      for (let i = 0; i < stash.length; i++) {
        const s = stash[i];
        const def = RS.ITEMS[s.id];
        if (!def || !isSalvageable(def) || s.count <= 0) continue;
        const bid = baseItemId(s.id);
        if (!groups[bid]) groups[bid] = [];
        groups[bid].push({ id: s.id, count: s.count, def: def, eq: eqMap[s.id] || 0, temper: RS.Save.getTemper ? RS.Save.getTemper(s.id) : 0, enchant: RS.Save.getEnchantLevel ? RS.Save.getEnchantLevel(s.id) : 0 });
      }
      for (const bid in groups) {
        const g = groups[bid];
        g.sort(function (a, b) {
          if (a.eq !== b.eq) return b.eq - a.eq;
          if (a.temper !== b.temper) return b.temper - a.temper;
          return (b.def.value || 0) - (a.def.value || 0);
        });
        // Keep best copy (index 0): keep max(1, eq) copies, salvage any extras
        const best = g[0];
        const keepBest = Math.max(1, best.eq);
        // Paid enchanted gear (real native enchant levels, incl. socketed
        // variants) is never an automatic bulk salvage candidate, same as
        // tempered gear. Manual deliberate salvage stays available.
        if (best.count > keepBest && best.enchant === 0) {
          entries.push({ id: best.id, count: best.count - keepBest, def: best.def });
        }
        // Other variants of same base item: keep any equipped copies, salvage spares
        for (let k = 1; k < g.length; k++) {
          const item = g[k];
          if (item.temper > 0) continue; // never auto-salvage tempered gear
          if (item.enchant > 0) continue; // never auto-salvage paid enchanted gear
          const spare = Math.max(0, item.count - item.eq);
          if (spare > 0) entries.push({ id: item.id, count: spare, def: item.def });
        }
      }
    } else if (mode === 'lower-tier') {
      const eqTierBySlot = {};
      const g = lo.gear || {};
      for (const slot in g) {
        if (!g[slot] || slot === 'ammo') continue;
        const edef = RS.ITEMS[g[slot]];
        if (!edef) continue;
        eqTierBySlot[slot] = tierInfo(edef).order;
      }
      for (let i = 0; i < stash.length; i++) {
        const s = stash[i];
        const def = RS.ITEMS[s.id];
        if (!def || !isSalvageable(def) || def.cat === 'tool') continue;
        const slot = RS.Equipment ? RS.Equipment.slotOf(def) : def.slot;
        if (!slot || eqTierBySlot[slot] === undefined) continue;
        if (RS.Save.getTemper && RS.Save.getTemper(s.id) > 0) continue;
        // Paid enchanted gear (incl. paid socketed enchanted variants) is
        // never an automatic lower-tier candidate; manual salvage still works.
        if (RS.Save.getEnchantLevel && RS.Save.getEnchantLevel(s.id) > 0) continue;
        const spare = Math.max(0, s.count - (eqMap[s.id] || 0));
        if (spare <= 0) continue;
        const ti = tierInfo(def);
        if (ti.order < eqTierBySlot[slot]) {
          entries.push({ id: s.id, count: spare, def: def });
        }
      }
    }
    return entries;
  }

  function bulkSalvagePreview(mode) {
    const entries = bulkSalvageCandidates(mode);
    const matMap = {};
    const skillXp = {};
    let itemCount = 0, coins = 0, totalXp = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const p = salvagePreview(e.id, e.count);
      if (!p.ok) continue;
      itemCount += e.count;
      coins += p.coins;
      totalXp += p.xp;
      for (let m = 0; m < p.items.length; m++) {
        matMap[p.items[m].id] = (matMap[p.items[m].id] || 0) + p.items[m].count;
      }
      for (const sk in p.skillXp) {
        skillXp[sk] = (skillXp[sk] || 0) + p.skillXp[sk];
      }
    }
    const materials = [];
    for (const k in matMap) {
      const md = RS.ITEMS[k];
      materials.push({ id: k, name: md ? md.name : k, count: matMap[k], def: md || null });
    }
    materials.sort(function (a, b) { return b.count - a.count; });
    return {
      mode: mode,
      ok: itemCount > 0,
      itemCount: itemCount,
      uniqueCount: entries.length,
      entries: entries,
      materials: materials,
      coins: coins,
      xp: totalXp,
      skillXp: skillXp,
    };
  }

  // ------------------------------------------------ bulk salvage transaction
  // Exact-scope contract (27d2): a confirmed commit must remove exactly the
  // identity/count scope the player acknowledged. The scope is canonical
  // {mode, itemCount, uniqueCount, entries:[{id,count}]} over real stack ids
  // (affix variants are distinct `base~affix` ids). bulkSalvage independently
  // recomputes the real eligible set and requires an exact canonical match
  // BEFORE txBegin, so a missing, malformed, forged, truncated, contradictory
  // or drifted scope denies atomically with zero removals, payout, XP,
  // feedback or save — never a fresh unrestricted bulk mutation.
  function salvageScopeKeyOf(mode, itemCount, uniqueCount, entries) {
    const parts = entries.map(function (e) { return e.id + ':' + e.count; }).sort();
    return mode + '|' + itemCount + '|' + uniqueCount + '|' + parts.join(',');
  }
  function validateSalvageScope(mode, scope) {
    if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return 'Salvage scope missing or invalid';
    if (typeof mode !== 'string' || scope.mode !== mode) return 'Salvage scope mode mismatch';
    if (typeof scope.itemCount !== 'number' || !Number.isSafeInteger(scope.itemCount) || scope.itemCount < 1) return 'Salvage scope invalid';
    if (typeof scope.uniqueCount !== 'number' || !Number.isSafeInteger(scope.uniqueCount) || scope.uniqueCount < 1) return 'Salvage scope invalid';
    if (!Array.isArray(scope.entries) || scope.entries.length !== scope.uniqueCount) return 'Salvage scope invalid';
    const seen = Object.create(null);
    let total = 0;
    for (let i = 0; i < scope.entries.length; i++) {
      const e = scope.entries[i];
      if (!e || typeof e !== 'object') return 'Salvage scope invalid';
      if (typeof e.id !== 'string' || !e.id) return 'Salvage scope invalid';
      if (e.id === '__proto__' || e.id === 'constructor' || e.id === 'prototype') return 'Salvage scope invalid';
      if (Object.prototype.hasOwnProperty.call(seen, e.id)) return 'Salvage scope duplicate entry';
      seen[e.id] = true;
      if (!RS.ITEMS || !Object.prototype.hasOwnProperty.call(RS.ITEMS, e.id)) return 'Salvage scope unknown item';
      if (typeof e.count !== 'number' || !Number.isSafeInteger(e.count) || e.count < 1) return 'Salvage scope invalid';
      const have = RS.Save && RS.Save.stashCount ? RS.Save.stashCount(e.id) : 0;
      if (!Number.isSafeInteger(have) || have < e.count) return 'Salvage scope exceeds bank';
      total += e.count;
      if (total > scope.itemCount) return 'Salvage scope invalid';
    }
    if (total !== scope.itemCount) return 'Salvage scope total mismatch';
    return null;
  }
  function bulkSalvageScopeGate(mode, expectedScope) {
    const reason = validateSalvageScope(mode, expectedScope);
    if (reason) return reason;
    // Independent recomputation of the real eligible set through the private
    // candidate path: the acknowledged scope must match it exactly (identity
    // and counts), so count/affix/eligible-set drift denies the commit.
    const actual = bulkSalvageCandidates(mode);
    const actualKey = salvageScopeKeyOf(
      mode,
      actual.reduce(function (s, e) { return s + e.count; }, 0),
      actual.length,
      actual.map(function (e) { return { id: e.id, count: e.count }; })
    );
    const givenKey = salvageScopeKeyOf(
      expectedScope.mode, expectedScope.itemCount, expectedScope.uniqueCount, expectedScope.entries
    );
    if (actualKey !== givenKey) return 'Salvage scope changed — confirm again';
    return null;
  }

  // bulkSalvage commits as one all-or-nothing unit through the durable Save
  // transaction contract (shipped 23d): txBegin snapshots the whole profile
  // and defers every write (including the Skills.addXp level-up autosave and
  // its popup/banner feedback), the confirmed removals + exact proportionate
  // payout + XP all stage in memory, and the single txCommit write is the
  // only observable durable change. A failed removal, a silently missing
  // output add, a throw, or a commit-storage failure txAbort()s the exact
  // pre-salvage profile (stack order/ids/counts/affixes/temper/loadout,
  // salvage counter, coins, materials, XP) with no feedback released and no
  // success reported, so a retry after storage recovery grants once.
  function bulkSalvageFail(reason) {
    return { ok: false, reason: reason, itemCount: 0, materials: [], coins: 0, xp: 0, skillXp: {} };
  }

  function bulkSalvage(mode, expectedScope) {
    // Exact-scope gate first: deny before any transaction, removal or payout.
    const gate = bulkSalvageScopeGate(mode, expectedScope);
    if (gate) return bulkSalvageFail(gate);
    const prev = bulkSalvagePreview(mode);
    if (!prev.ok || !RS.Save) return bulkSalvageFail('Nothing to salvage');
    if (typeof RS.Save.txBegin !== 'function' || typeof RS.Save.txCommit !== 'function' || typeof RS.Save.txAbort !== 'function') {
      // The durable transaction API is a hard dependency; refuse rather than
      // risk a non-durable half salvage.
      return bulkSalvageFail('Save transaction unavailable');
    }

    // Exact all-or-nothing removals: memory-only while the tx is open. Any
    // failed or throwing removal aborts the entire confirmed set.
    const taken = [];
    let removed = 0;
    RS.Save.txBegin();
    try {
      for (let i = 0; i < prev.entries.length; i++) {
        const e = prev.entries[i];
        const spare = RS.Save.spareCount ? RS.Save.spareCount(e.id) : 0;
        const take = Math.min(e.count, spare);
        if (take <= 0) continue;
        if (!RS.Save.removeFromStash(e.id, take)) throw new Error('salvage-abort');
        taken.push({ id: e.id, count: take });
        removed += take;
        if (RS.Save.stashCount(e.id) <= 0 && RS.Save.setTemper) RS.Save.setTemper(e.id, 0, true);
      }
      if (removed <= 0) throw new Error('salvage-nothing');

      // Exact payout for the actually removed subset only (salvagePreview is
      // linear in qty, so proportionate materials/coins/XP come out exact).
      const matMap = {};
      const skillXp = {};
      let coins = 0, totalXp = 0;
      for (let i = 0; i < taken.length; i++) {
        const p = salvagePreview(taken[i].id, taken[i].count);
        if (!p.ok) throw new Error('salvage-abort');
        coins += p.coins;
        totalXp += p.xp;
        for (let m = 0; m < p.items.length; m++) {
          matMap[p.items[m].id] = (matMap[p.items[m].id] || 0) + p.items[m].count;
        }
        for (const sk in p.skillXp) {
          skillXp[sk] = (skillXp[sk] || 0) + p.skillXp[sk];
        }
      }
      const materials = [];
      for (const k in matMap) {
        const md = RS.ITEMS[k];
        materials.push({ id: k, name: md ? md.name : k, count: matMap[k], def: md || null });
      }
      materials.sort(function (a, b) { return b.count - a.count; });

      // Stage rewards in memory. Every staging path skips its own save here,
      // and any nested save() defers while the tx is open, so nothing reaches
      // storage until the single commit write below.
      const toAdd = materials.map(function (m) { return { id: m.id, count: m.count }; });
      if (coins > 0 && RS.ITEMS.coins) toAdd.push({ id: 'coins', count: coins });
      const baseCounts = toAdd.map(function (t) { return RS.Save.stashCount(t.id); });
      RS.Save.addToStash(toAdd, true);
      // A silently missing or partial output add must never report success:
      // verify every promised stack landed exactly (no-op / mutate-throw safe).
      for (let i = 0; i < toAdd.length; i++) {
        if (RS.Save.stashCount(toAdd[i].id) !== baseCounts[i] + toAdd[i].count) throw new Error('salvage-abort');
      }
      if (RS.Save.recordSalvage) RS.Save.recordSalvage(removed, true);
      RS.Save.validateLoadout(true);

      // XP through the real Skills.addXp: inside the open tx its level-up
      // autosave defers and popup/banner feedback queues on the transaction
      // (released only by a successful commit, dropped with the aborted
      // profile), so no false level effects can fire before durability.
      let leveled = 0;
      if (RS.Skills) {
        for (const sk in skillXp) {
          if (skillXp[sk] > 0) leveled += RS.Skills.addXp(sk, skillXp[sk]);
        }
      }

      // Single durable write. Success is reported only when the commit write
      // actually reached storage; there is no intermediate persistence.
      if (!RS.Save.txCommit()) throw new Error('salvage-storage');

      return {
        ok: true,
        mode: mode,
        itemCount: removed,
        uniqueCount: taken.length,
        entries: taken.map(function (t) { return { id: t.id, count: t.count }; }),
        materials: materials,
        coins: coins,
        xp: totalXp,
        skillXp: skillXp,
        leveled: leveled,
        salvagedCount: removed,
      };
    } catch (err) {
      // Restore the exact pre-salvage profile and drop queued feedback; no
      // write of ours ever landed (the tx defers every save until commit).
      RS.Save.txAbort();
      const storage = err && err.message === 'salvage-storage';
      return bulkSalvageFail(err && err.message === 'salvage-nothing'
        ? 'Nothing to salvage'
        : (storage ? 'Save failed — nothing was salvaged' : 'Salvage interrupted — nothing changed'));
    }
  }

  // ------------------------------------------------ Forge / Gear Tempering
  function temperDeltas(def, curLv, nextLv) {
    const EQ = RS.Equipment;
    if (!EQ || !EQ.effectiveDef) return [];
    const b = EQ.effectiveDef(def, curLv);
    const a = EQ.effectiveDef(def, nextLv);
    const out = [];
    if (def.cat === 'weapon') {
      if (a.damage !== b.damage) out.push({ label: 'Damage', before: String(b.damage), after: String(a.damage), delta: '+' + (a.damage - b.damage) });
      if (a.manaPool && a.manaPool !== b.manaPool) out.push({ label: 'Mana Pool', before: String(b.manaPool), after: String(a.manaPool), delta: '+' + (a.manaPool - b.manaPool) });
      if (a.fireRate && a.fireRate !== b.fireRate) out.push({ label: 'Rate', before: b.fireRate + '/s', after: a.fireRate + '/s', delta: '+' + Math.round((a.fireRate - b.fireRate) * 100) / 100 });
    } else if (def.cat === 'armor') {
      const keys = [
        ['bonusHp', 'Hitpoints', false],
        ['dr', 'Damage Resist', true],
        ['meleeDamageMul', 'Melee Damage', true],
        ['rangedDamageMul', 'Ranged Damage', true],
        ['magicDamageMul', 'Magic Damage', true],
        ['manaBonus', 'Mana Pool', false],
        ['prayerBonus', 'Prayer', false],
        ['critChance', 'Crit Chance', true],
        ['manaCostReduction', 'Mana Saved', true],
        ['carryBonus', 'Carry Weight', false],
        ['moveSpeedMul', 'Move Speed', true],
        ['lootLuck', 'Loot Luck', true],
      ];
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i][0], lbl = keys[i][1], pct = keys[i][2];
        const bv = b[k] || 0, av = a[k] || 0;
        if (Math.abs(av - bv) < 1e-6) continue;
        const fmt = function (v) { return pct ? Math.round(v * 1000) / 10 + '%' : '+' + (Math.round(v * 10) / 10); };
        const d = av - bv;
        const dStr = pct ? ('+' + Math.round(d * 1000) / 10 + '%') : ('+' + (Math.round(d * 10) / 10));
        out.push({ label: lbl, before: bv > 0 ? fmt(bv) : '0', after: fmt(av), delta: dStr });
      }
    }
    return out;
  }

  function temperPreview(id) {
    const def = typeof id === 'string' ? (RS.ITEMS && RS.ITEMS[id]) : id;
    if (!def || !isTemperable(def)) return { ok: false, reason: 'Cannot temper this item', maxed: false, inputs: [], deltas: [] };
    const maxLv = (RS.Equipment && RS.Equipment.MAX_TEMPER) || 3;
    const cur = RS.Save && RS.Save.getTemper ? RS.Save.getTemper(def.id) : 0;
    const labels = (RS.Equipment && RS.Equipment.TEMPER_LABELS) || ['', 'Tempered', 'Refined', 'Masterwork'];
    if (cur >= maxLv) {
      return { ok: false, maxed: true, cur: cur, next: cur, id: def.id, def: def, label: labels[cur] || 'Masterwork', inputs: [], deltas: [], coins: 0, xp: 0, reason: 'Max temper (+3)' };
    }
    const next = cur + 1;
    const ti = tierInfo(def);
    const order = ti.order;
    const fam = ti.family;
    const mats = {};
    if (fam === 'metal') {
      if (order <= 2) { addMat(mats, 'scrap_metal', 2 * next); addMat(mats, 'ore', next); }
      else if (order === 3) { addMat(mats, 'alloy_plate', next); addMat(mats, 'scrap_metal', 2 * next); }
      else if (order <= 5) { addMat(mats, 'mithril_bar', next); addMat(mats, 'alloy_plate', next); }
      else { addMat(mats, 'runite_bar', next); addMat(mats, 'alloy_plate', next); }
    } else if (fam === 'leather') {
      if (order <= 2) { addMat(mats, 'wiring', 2 * next); addMat(mats, 'logs', next); }
      else if (order === 3) { addMat(mats, 'wiring', 2 * next); addMat(mats, 'willow_logs', next); addMat(mats, 'alloy_plate', 1); }
      else { addMat(mats, 'alloy_plate', next); addMat(mats, 'yew_logs', 2 * next); }
    } else {
      if (order <= 2) { addMat(mats, 'ether', 2 * next); addMat(mats, 'wiring', next); }
      else if (order === 3) { addMat(mats, 'ether', 2 * next); addMat(mats, 'circuit', next); }
      else { addMat(mats, 'ether', 3 * next); addMat(mats, 'circuit', next); addMat(mats, 'coolant', next); }
    }
    if (next === 2) {
      addMat(mats, order >= 3 ? 'coolant' : 'ether', order >= 3 ? 1 : 2);
    } else if (next >= 3) {
      if (order >= 5) addMat(mats, 'soul_gem', 1);
      else if (order >= 4) addMat(mats, 'rare_core', 1);
      else addMat(mats, 'circuit', 2);
    }
    const coins = Math.round(Math.max(40, (def.value || 100) * (0.25 * next)));
    if (coins > 0 && RS.ITEMS.coins) addMat(mats, 'coins', coins);

    const inputs = [];
    let allHave = true;
    let firstShort = null;
    for (const k in mats) {
      const md = RS.ITEMS[k] || null;
      const h = have(k);
      const need = mats[k];
      const ok = h >= need;
      if (!ok) { allHave = false; if (!firstShort) firstShort = (md ? md.name : k); }
      inputs.push({ id: k, def: md, name: md ? md.name : k, have: h, need: need, ok: ok, short: Math.max(0, need - h) });
    }
    const owned = RS.Save ? RS.Save.stashCount(def.id) > 0 : false;
    const ok = owned && allHave;
    const xp = Math.round((45 + order * 35) * next);
    const stDef = RS.SKILLS && RS.SKILLS[ti.stationSkill];
    return {
      ok: ok,
      maxed: false,
      id: def.id,
      def: def,
      cur: cur,
      next: next,
      label: labels[next] || ('+' + next),
      curLabel: labels[cur] || 'Base',
      inputs: inputs,
      deltas: temperDeltas(def, cur, next),
      coins: coins,
      xp: xp,
      skill: ti.stationSkill,
      skillName: stDef ? stDef.name : ti.stationSkill,
      reason: !owned ? 'Not in bank' : (!allHave ? ('Need ' + firstShort) : ''),
    };
  }

  function canTemper(id) { return temperPreview(id).ok; }

  function temper(id) {
    const prev = temperPreview(id);
    if (!prev.ok || !RS.Save) return { ok: false, reason: prev.reason || 'Cannot temper' };
    // An unrelated transaction already owns the profile: refuse without
    // touching anything rather than nesting inside someone else's snapshot.
    if (RS.Save.txOpen && RS.Save.txOpen()) {
      return salvageFail('Busy — try again in a moment');
    }
    const snap = singleTxSnapshot();
    // removeAnyFromStash debits exact stacks first, then affix variants, so
    // verify with the matching any-count reader.
    const cntOf = RS.Save.stashCountAny ? RS.Save.stashCountAny : RS.Save.stashCount;
    const matBefore = [];
    for (let i = 0; i < prev.inputs.length; i++) matBefore.push(cntOf(prev.inputs[i].id));
    const craftSnap = (snap.content.stats && snap.content.stats.crafted) || 0;
    let leveled = 0;
    // Actual credited XP, overwritten by the verified stored delta below.
    let xpGot = prev.xp;
    try {
      // Every input must actually leave the stash — a silent no-op or short
      // debit is refused and the earlier real debits roll back with it.
      for (let i = 0; i < prev.inputs.length; i++) {
        const inp = prev.inputs[i];
        if (!RS.Save.removeAnyFromStash(inp.id, inp.need)) throw new Error('temper-refused');
        if (cntOf(inp.id) !== matBefore[i] - inp.need) throw new Error('temper-verify');
      }
      RS.Save.setTemper(prev.id, prev.next, true);
      if (RS.Save.getTemper && RS.Save.getTemper(prev.id) !== prev.next) throw new Error('temper-verify');
      if (RS.Save.recordCraft) {
        RS.Save.recordCraft(1, true);
        if (((RS.Save.data.stats && RS.Save.data.stats.crafted) || 0) !== craftSnap + 1) throw new Error('temper-verify');
      }
      RS.Save.validateLoadout(true);
      // Stage XP inside the open transaction and verify the ACTUAL credited
      // delta against the mirrored expected delta (cap/diary included) before
      // the single commit write; a silent no-op, short or over credit rolls
      // the whole temper back.
      if (RS.Save.txBegin) RS.Save.txBegin();
      if (RS.Skills) {
        const xpPrev = skillXpNow(prev.skill);
        const xpWant = xpGrantExpected(prev.skill, xpPrev, prev.xp);
        leveled += RS.Skills.addXp(prev.skill, prev.xp);
        xpGot = Math.round((skillXpNow(prev.skill) - xpPrev) * 10) / 10;
        if (xpGot !== xpWant) throw new Error('temper-xp');
      }
      const committed = RS.Save.txCommit ? RS.Save.txCommit() : (RS.Save.save ? RS.Save.save() : true);
      if (!committed) throw new Error('temper-storage');
    } catch (err) {
      singleTxFail(snap);
      return salvageFail(err && err.message === 'temper-storage'
        ? 'Save failed — nothing was lost, try again'
        : 'Temper failed — nothing was lost');
    }
    const eff = RS.Equipment && RS.Equipment.effectiveDef ? RS.Equipment.effectiveDef(prev.def, prev.next) : prev.def;
    return {
      ok: true,
      id: prev.id,
      out: prev.id,
      item: eff,
      cur: prev.cur,
      next: prev.next,
      label: prev.label,
      // Report the ACTUAL credited delta (never the nominal preview amount):
      // a legitimately capped grant must not show phantom XP feedback.
      xp: xpGot > 0 ? xpGot : 0,
      skill: prev.skill,
      skillName: prev.skillName,
      leveled: leveled,
    };
  }

  function temperCandidates() {
    const out = [];
    if (!RS.Save || !RS.Save.data) return out;
    const seen = {};
    const lo = RS.Save.data.loadout || { gear: {} };
    const order = RS.Equipment ? RS.Equipment.SLOT_ORDER : ['weapon', 'body', 'head', 'legs', 'shield', 'gloves', 'boots', 'cape', 'neck', 'ring'];
    for (let i = 0; i < order.length; i++) {
      const slot = order[i];
      if (slot === 'ammo') continue;
      const id = lo.gear && lo.gear[slot];
      if (!id || seen[id]) continue;
      const def = RS.ITEMS[id];
      if (!def || !isTemperable(def) || RS.Save.stashCount(id) <= 0) continue;
      seen[id] = true;
      out.push({ id: id, def: def, slot: slot, equipped: true, preview: temperPreview(id) });
    }
    const bankList = [];
    const stash = RS.Save.data.stash || [];
    for (let i = 0; i < stash.length; i++) {
      const id = stash[i].id;
      if (seen[id]) continue;
      const def = RS.ITEMS[id];
      if (!def || !isTemperable(def)) continue;
      seen[id] = true;
      const slot = RS.Equipment ? RS.Equipment.slotOf(def) : def.slot;
      bankList.push({ id: id, def: def, slot: slot, equipped: false, preview: temperPreview(id) });
    }
    bankList.sort(function (a, b) {
      if (a.preview.ok !== b.preview.ok) return a.preview.ok ? -1 : 1;
      if (a.preview.cur !== b.preview.cur) return b.preview.cur - a.preview.cur;
      const ra = RARITY_ORDER[a.def.rarity] || 0;
      const rb = RARITY_ORDER[b.def.rarity] || 0;
      if (ra !== rb) return rb - ra;
      return (b.def.value || 0) - (a.def.value || 0);
    });
    return out.concat(bankList);
  }

  function countTemperable() {
    const list = temperCandidates();
    let n = 0;
    for (let i = 0; i < list.length; i++) if (list[i].preview.ok) n++;
    return n;
  }

  function registerRecipes(list) {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r || !r.id || BY_ID[r.id]) continue;
      RECIPES.push(r);
      BY_ID[r.id] = r;
      if (!BY_CAT[r.cat]) BY_CAT[r.cat] = [];
      BY_CAT[r.cat].push(r);
    }
    for (let c = 0; c < CAT_ORDER.length; c++) {
      const cat = CAT_ORDER[c];
      if (BY_CAT[cat]) {
        BY_CAT[cat].sort(function (a, b) {
          const la = primaryLevelReq(a);
          const lb = primaryLevelReq(b);
          if (la !== lb) return la - lb;
          return RECIPES.indexOf(a) - RECIPES.indexOf(b);
        });
      }
    }
  }

  RS.Crafting = {
    all: function () { return RECIPES; },
    registerRecipes: registerRecipes,
    get: recipe,
    outDef: outDef,
    primarySkill: primarySkill,
    check: check,
    canCraft: canCraft,
    maxCraftable: maxCraftable,
    craft: craft,
    grouped: grouped,
    countCraftable: countCraftable,
    countByCat: countByCat,
    statChips: statChips,
    CATS: CATS,
    CAT_ORDER: CAT_ORDER,
    isSalvageable: isSalvageable,
    isTemperable: isTemperable,
    salvagePreview: salvagePreview,
    salvage: salvage,
    bulkSalvagePreview: bulkSalvagePreview,
    bulkSalvage: bulkSalvage,
    temperPreview: temperPreview,
    canTemper: canTemper,
    temper: temper,
    temperCandidates: temperCandidates,
    countTemperable: countTemperable,
  };
})();


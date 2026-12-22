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
  // optional batch (true for consumables/runes/bars) and base (for Mk II upgrades).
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
    { id: 'rune_fire', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_fire', count: 2, xp: 30, batch: true,
      req: { runecrafting: 1 },
      inputs: [{ id: 'ether', n: 1 }, { id: 'scrap_metal', n: 1 }] },
    { id: 'rune_frost', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_frost', count: 2, xp: 35, batch: true,
      req: { runecrafting: 2 },
      inputs: [{ id: 'ether', n: 1 }, { id: 'biogel', n: 1 }] },
    { id: 'rune_storm', cat: 'runecrafting', skill: 'runecrafting', out: 'rune_storm', count: 1, xp: 50, batch: true,
      req: { runecrafting: 5 },
      inputs: [{ id: 'ether', n: 2 }, { id: 'wiring', n: 1 }] },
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
    { id: 'staff_void_mk2', cat: 'runecrafting', skill: 'runecrafting', out: 'staff_void_mk2', count: 1, xp: 6500, base: 'staff_void',
      req: { runecrafting: 60, magic: 48 },
      inputs: [{ id: 'staff_void', n: 1 }, { id: 'alloy_plate', n: 5 }, { id: 'void_core', n: 1 }, { id: 'rare_core', n: 3 }, { id: 'coolant', n: 4 }] },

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
    { id: 'cooked_shark', cat: 'provisions', skill: 'crafting', out: 'cooked_shark', count: 1, xp: 145, batch: true,
      req: { crafting: 25 },
      inputs: [{ id: 'raw_shark', n: 1 }, { id: 'willow_logs', n: 1 }] },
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
      const h = have(inp.id);
      const possible = inp.n > 0 ? Math.floor(h / inp.n) : 0;
      if (possible < maxByIngs) maxByIngs = possible;
      ings.push({
        id: inp.id, def: def, name: def ? def.name : inp.id,
        have: h, need: inp.n, ok: h >= inp.n, short: Math.max(0, inp.n - h),
      });
    }
    if (!isFinite(maxByIngs)) maxByIngs = 0;
    const lacking = ings.filter(function (x) { return !x.ok; });
    let reason = '';
    if (firstUnmet) {
      reason = 'Requires ' + firstUnmet.name + ' Lv ' + firstUnmet.need;
    } else if (lacking.length === 1) {
      reason = 'Need ' + lacking[0].short + ' more ' + lacking[0].name;
    } else if (lacking.length > 1) {
      reason = 'Missing ' + lacking.map(function (x) { return x.short + ' ' + x.name; }).join(', ');
    }
    const ok = !firstUnmet && lacking.length === 0;
    return {
      ok: ok,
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

  function craft(id, times) {
    const r = recipe(id);
    if (!r) return { ok: false, reason: 'Unknown recipe' };
    const c = check(r);
    if (!c.ok) return { ok: false, reason: c.reason };
    const def = outDef(r);
    if (!def) return { ok: false, reason: 'Unknown item' };

    const reqTimes = Math.max(1, Math.floor(times || 1));
    const nTimes = Math.min(reqTimes, Math.max(1, c.maxCount));
    if (nTimes <= 0) return { ok: false, reason: c.reason || 'Cannot craft' };

    for (let i = 0; i < r.inputs.length; i++) {
      if (!RS.Save.removeAnyFromStash(r.inputs[i].id, r.inputs[i].n * nTimes)) {
        return { ok: false, reason: 'Missing ' + (RS.ITEMS[r.inputs[i].id] ? RS.ITEMS[r.inputs[i].id].name : r.inputs[i].id) };
      }
    }
    const totalOut = r.count * nTimes;
    const totalXp = r.xp * nTimes;
    RS.Save.addToStash([{ id: r.out, count: totalOut }], true);
    if (RS.Save.recordCraft) RS.Save.recordCraft(nTimes, true);
    RS.Save.save();
    const primary = primarySkill(r);
    let leveled = 0;
    if (RS.Skills) {
      leveled += RS.Skills.addXp(primary, totalXp);
    }
    const skillDef = RS.SKILLS && RS.SKILLS[primary];
    return {
      ok: true,
      recipe: r,
      item: def,
      out: r.out,
      count: totalOut,
      times: nTimes,
      xp: totalXp,
      leveled: leveled,
      skill: primary,
      skillName: skillDef ? skillDef.name : primary,
    };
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

  RS.Crafting = {
    all: function () { return RECIPES; },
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
  };
})();


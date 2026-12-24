// Raidscape — service worker: offline play + always-fresh deploys.
// Strategy: network-first (cache: 'no-store', bypassing the HTTP cache) for every
// same-origin GET, cache fallback only when offline. HTML responses get the
// auto-update checker (js/pwa-update.js) injected, so new deploys show up on
// open without anyone bumping a version. update.html is a self-contained
// escape hatch page and is served untouched.
(function () {
  const CACHE_VERSION = 'v45';
  const CACHE_NAME = 'raidscape-' + CACHE_VERSION;
  const UPDATE_SRC = 'js/pwa-update.js';

  const PRECACHE = [
    'index.html',
    'manifest.webmanifest',
    'css/style.css',
    'icons/icon.svg',
    'icons/icon-180.png',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-maskable-512.png',
    'vendor/three.min.js',
    'vendor/GLTFLoader.js',
    'vendor/SkeletonUtils.js',
    'assets/models/nature/tree_pine.glb',
    'assets/models/nature/tree_pine2.glb',
    'assets/models/nature/tree_oak.glb',
    'assets/models/nature/tree_willow.glb',
    'assets/models/nature/tree_yew.glb',
    'assets/models/nature/tree_magic.glb',
    'assets/models/nature/ore_iron.glb',
    'assets/models/nature/ore_mithril.glb',
    'assets/models/nature/ore_runite.glb',
    'assets/models/nature/herb_patch.glb',
    'assets/models/nature/fishing_pier.glb',
    'assets/models/nature/fishing_spot.glb',
    'assets/models/nature/tree_dead.glb',
    'assets/models/nature/tree_dead_giant.glb',
    'assets/models/nature/boulder.glb',
    'assets/models/nature/rock_small.glb',
    'assets/models/nature/shore_rock.glb',
    'assets/models/nature/cliff_outcrop.glb',
    'assets/models/nature/fallen_log.glb',
    'assets/models/nature/bush.glb',
    'assets/models/nature/flower_bush.glb',
    'assets/models/nature/flower_patch.glb',
    'assets/models/nature/flower_sprig.glb',
    'assets/models/nature/fern.glb',
    'assets/models/nature/mushroom.glb',
    'assets/models/nature/reed.glb',
    'assets/models/nature/grass_tuft.glb',
    'assets/models/nature/grass_clump.glb',
    'assets/models/nature/nature_atlas.png',
    'assets/models/nature/nature_normal.png',
    'assets/models/nature/oak_pine_atlas.png',
    'assets/models/nature/oak_pine_normal.png',
    'assets/models/buildings/buildings_atlas.png',
    'assets/models/buildings/buildings_normal.png',
    'assets/models/buildings/cottage_thatch.glb',
    'assets/models/buildings/cottage_slate.glb',
    'assets/models/buildings/cottage_red.glb',
    'assets/models/buildings/cottage_ruined.glb',
    'assets/models/buildings/tavern_saw.glb',
    'assets/models/buildings/tavern_fish.glb',
    'assets/models/buildings/smithy.glb',
    'assets/models/buildings/guardhouse.glb',
    'assets/models/buildings/chapel.glb',
    'assets/models/buildings/stall_produce.glb',
    'assets/models/buildings/stall_fish.glb',
    'assets/models/buildings/stall_cloth.glb',
    'assets/models/buildings/stall_goods.glb',
    'assets/models/buildings/town_well.glb',
    'assets/models/buildings/town_fountain.glb',
    'assets/models/buildings/lamppost.glb',
    'assets/models/buildings/town_bench.glb',
    'assets/models/buildings/watchtower.glb',
    'assets/models/buildings/wall_long.glb',
    'assets/models/buildings/wall_low.glb',
    'assets/models/buildings/wall_corner.glb',
    'assets/models/buildings/pillar_tall.glb',
    'assets/models/buildings/pillar_short.glb',
    'assets/models/buildings/ruin_arch.glb',
    'assets/models/buildings/rs_ruin_atlas.jpg',
    'assets/models/buildings/rs_ruin_mr.jpg',
    'assets/models/buildings/road_arch.glb',
    'assets/models/buildings/lookout_ruin.glb',
    'assets/models/buildings/bridge_river.glb',
    'assets/models/buildings/footbridge.glb',
    'assets/models/buildings/town_wall.glb',
    'assets/models/buildings/town_tower_red.glb',
    'assets/models/buildings/town_tower_teal.glb',
    'assets/models/buildings/gate_pier.glb',
    'assets/models/buildings/gate_leaf.glb',
    'assets/models/buildings/gate_threshold.glb',
    'assets/models/buildings/castle_keep.glb',
    'assets/models/buildings/castle_gatehouse.glb',
    'assets/models/architecture/architecture-albedo.jpg',
    'assets/models/architecture/architecture-emissive.png',
    'assets/models/architecture/architecture-normal.jpg',
    'assets/models/buildings/lighthouse.glb',
    'assets/models/buildings/harbor_warehouse.glb',
    'assets/models/buildings/docked_boat.glb',
    'assets/models/buildings/wizard_tower.glb',
    'assets/models/buildings/abbey.glb',
    'assets/models/buildings/harbor_pier.glb',
    'assets/models/buildings/stone_quay.glb',
    'assets/models/buildings/cloister_arch.glb',
    'assets/models/buildings/library_hall.glb',
    'assets/models/buildings/sawmill.glb',
    'assets/models/buildings/stables.glb',
    'assets/models/buildings/stilt_hut.glb',
    'assets/models/buildings/drying_rack.glb',
    'assets/models/buildings/minehead.glb',
    'assets/models/buildings/smelter.glb',
    'assets/models/buildings/landmark_windmill.glb',
    'assets/models/buildings/landmark_stone_bridge.glb',
    'assets/models/buildings/landmark_abbey_ruin.glb',
    'assets/models/buildings/landmark_lighthouse.glb',
    'assets/models/buildings/landmark_fountain.glb',
    'assets/models/props/props_atlas.png',
    'assets/models/props/props_normal.png',
    'assets/models/props/wood_fence.glb',
    'assets/models/props/signpost.glb',
    'assets/models/props/hedge.glb',
    'assets/models/props/abandoned_cart.glb',
    'assets/models/props/hay_bale.glb',
    'assets/models/props/trough.glb',
    'assets/models/props/fishing_dock.glb',
    'assets/models/props/shrine.glb',
    'assets/models/props/signal_fire.glb',
    'assets/models/props/campfire.glb',
    'assets/models/props/brazier.glb',
    'assets/models/props/cave_mouth.glb',
    'assets/models/props/crypt_entrance.glb',
    'assets/models/props/mine_entrance.glb',
    'assets/models/props/chest.glb',
    'assets/models/props/chest_lid.glb',
    'assets/models/props/rs_chest_atlas.jpg',
    'assets/models/props/rs_chest_mr.jpg',
    'assets/models/props/chest_chain.glb',
    'assets/models/props/barrel.glb',
    'assets/models/props/crate.glb',
    'assets/models/props/keycache_base.glb',
    'assets/models/props/keycache_lid.glb',
    'assets/models/props/key_emblem.glb',
    'assets/models/props/journal_base.glb',
    'assets/models/props/journal_book.glb',
    'assets/models/props/crystal_shrine_base.glb',
    'assets/models/props/crystal_cluster.glb',
    'assets/models/props/haven_bank_booth.glb',
    'assets/models/props/haven_market_stall.glb',
    'assets/models/props/haven_smithy_forge.glb',
    'assets/models/props/haven_slayer_post.glb',
    'assets/models/props/haven_quest_board.glb',
    'assets/models/props/haven_fountain.glb',
    'assets/models/props/wild_ruin_tower.glb',
    'assets/models/props/wild_bone_altar.glb',
    'assets/models/props/wild_obelisk.glb',
    'assets/models/landmarks/poi_verdant_crown.glb',
    'assets/models/landmarks/poi_rootbound_sanctum.glb',
    'assets/models/props/verdant_root_forest_floor.glb',
    'assets/models/nature/boulder_verdant.glb',
    'assets/models/landmarks/poi_siren_teeth.glb',
    'assets/models/landmarks/poi_tomb_of_tempest.glb',
    'assets/models/landmarks/poi_aurora_monastery.glb',
    'assets/models/nature/tree_pine2_snow.glb',
    'assets/models/nature/cliff_outcrop_ice.glb',
    'assets/models/landmarks/poi_crown_of_sun.glb',
    'assets/models/landmarks/poi_black_sun_monolith.glb',
    'assets/models/landmarks/poi_ruptured_moon.glb',
    'assets/models/landmarks/poi_hanging_gardens.glb',
    'assets/models/landmarks/poi_titans_marsh_tomb.glb',
    'assets/models/landmarks/poi_pale_basilica.glb',
    'assets/models/landmarks/poi_smugglers_lantern.glb',
    'assets/models/landmarks/poi_northlight_spire.glb',
    'assets/models/landmarks/poi_shattered_constellation.glb',
    'assets/models/landmarks/poi_iron_crown.glb',
    'assets/models/props/wild_dead_tree.glb',
    'assets/models/props/wild_border_pillar.glb',
    'assets/models/props/chest_iron.glb',
    'assets/models/props/chest_legendary.glb',
    'assets/models/props/portal_extract.glb',
    'assets/models/props/waystone_shrine.glb',
    'assets/models/props/gravestone_osrs.glb',
    'assets/models/props/campfire_stone.glb',
    'assets/models/characters/mage.glb',
    'assets/models/characters/knight.glb',
    'assets/models/characters/rogue.glb',
    'assets/models/enemies/enemy_atlas.png',
    'assets/models/enemies/enemy_normal.png',
    'assets/models/enemies/skeleton.glb',
    'assets/models/enemies/zombie.glb',
    'assets/models/enemies/goblin.glb',
    'assets/models/enemies/spider.glb',
    'assets/models/enemies/raider.glb',
    'assets/models/enemies/wraith.glb',
    'assets/models/enemies/cultist.glb',
    'assets/models/enemies/golem.glb',
    'assets/models/enemies/lich.glb',
    'assets/models/enemies/goblin_warlord.glb',
    'assets/models/enemies/elder_treant.glb',
    'assets/models/enemies/wolf_matriarch.glb',
    'assets/models/enemies/dread_archon.glb',
    'assets/models/enemies/obsidian_behemoth.glb',
    'assets/models/enemies/abyssal_sovereign.glb',
    'assets/models/enemies/mob_grain.png',
    'assets/models/enemies/mob_goblin.glb',
    'assets/models/enemies/mob_skeleton.glb',
    'assets/models/enemies/mob_bandit.glb',
    'assets/models/enemies/mob_wolf.glb',
    'assets/models/enemies/mob_troll.glb',
    'assets/models/enemies/mob_frost_giant.glb',
    'assets/models/enemies/mob_wraith.glb',
    'assets/models/enemies/mob_dark_knight.glb',
    'assets/models/enemies/manifest.json',
    'assets/models/fx/fx_atlas.png',
    'assets/models/fx/fx_normal.png',
    'assets/models/fx/loot_pile.glb',
    'assets/models/fx/item_coins.glb',
    'assets/models/fx/item_gem.glb',
    'assets/models/fx/item_potion.glb',
    'assets/models/fx/item_rune.glb',
    'assets/models/fx/item_scroll.glb',
    'assets/models/fx/item_sword.glb',
    'assets/models/fx/item_scimitar.glb',
    'assets/models/fx/item_axe.glb',
    'assets/models/fx/item_mace.glb',
    'assets/models/fx/item_staff.glb',
    'assets/models/fx/item_wand.glb',
    'assets/models/fx/item_orb.glb',
    'assets/models/fx/item_tome.glb',
    'assets/models/fx/item_bow.glb',
    'assets/models/fx/item_shield.glb',
    'assets/models/fx/item_helm.glb',
    'assets/models/fx/item_cuirass.glb',
    'assets/models/fx/item_greaves.glb',
    'assets/models/fx/item_boots.glb',
    'assets/models/fx/item_gloves.glb',
    'assets/models/fx/item_ring.glb',
    'assets/models/fx/item_amulet.glb',
    'assets/models/fx/item_cape.glb',
    'assets/models/fx/item_ingot.glb',
    'assets/models/fx/item_logs.glb',
    'assets/models/fx/item_herb.glb',
    'assets/models/fx/item_fish.glb',
    'assets/models/fx/item_key.glb',
    'assets/models/fx/item_arrows.glb',
    'assets/models/fx/item_ore.glb',
    'assets/models/fx/node_ore.glb',
    'assets/models/fx/node_scrap.glb',
    'assets/models/fx/node_wood.glb',
    'assets/models/fx/node_herb.glb',
    'assets/models/fx/node_fish.glb',
    'assets/models/fx/slash.glb',
    'assets/models/fx/comet.glb',
    'assets/models/fx/arrow.glb',
    'assets/models/fx/spark.glb',
    'assets/models/fx/glint.glb',
    'assets/models/fx/burst.glb',
    'assets/models/fx/flame.glb',
    'assets/models/fx/meteor.glb',
    'assets/models/fx/debris.glb',
    'assets/models/fx/mote.glb',
    'assets/models/fx/manifest.json',
    'assets/models/hero/adventurer.glb',
    'assets/models/hero/hero_atlas.png',
    'assets/models/hero/hero_normal.png',
    'assets/models/hero/manifest.json',
    'assets/models/manifest.json',
    'assets/models/buildings/manifest.json',
    'assets/models/props/manifest.json',
    'assets/models/nature/manifest.json',
    'assets/models/ground/ground_atlas.png',
    'assets/models/ground/ground_normal.png',
    'assets/models/ground/ground_rough.png',
    'assets/models/ground/manifest.json',
    'assets/models/dungeon-kit/dungeon-kit-albedo.jpg',
    'assets/models/dungeon-kit/dungeon-kit-normal.jpg',
    'assets/models/dungeons/dungeon_atlas.png',
    'assets/models/dungeons/dungeon_normal.png',
    'assets/models/dungeons/dungeon_rough.png',
    'assets/models/dungeons/atlas.json',
    'assets/models/dungeons/manifest.json',
    'assets/models/dungeons/arch_doorway_cave.glb',
    'assets/models/dungeons/arch_doorway_crypt.glb',
    'assets/models/dungeons/arch_doorway_mine.glb',
    'assets/models/dungeons/arch_exit_cave.glb',
    'assets/models/dungeons/arch_exit_crypt.glb',
    'assets/models/dungeons/arch_exit_mine.glb',
    'assets/models/dungeons/brazier_dungeon.glb',
    'assets/models/dungeons/campfire_dungeon.glb',
    'assets/models/dungeon-props-kit/dungeon-props-albedo.jpg',
    'assets/models/dungeon-props-kit/dungeon-props-normal.jpg',
    'assets/models/dungeons/corner_cave.glb',
    'assets/models/dungeons/corner_crypt.glb',
    'assets/models/dungeons/corner_mine.glb',
    'assets/models/dungeons/crypt_tomb.glb',
    'assets/models/dungeons/crystal_cluster.glb',
    'assets/models/dungeons/mine_cart.glb',
    'assets/models/dungeons/mine_rail.glb',
    'assets/models/dungeons/moss_clump.glb',
    'assets/models/dungeons/ore_heap.glb',
    'assets/models/dungeons/pebble_cluster.glb',
    'assets/models/dungeons/pillar_cave.glb',
    'assets/models/dungeons/pillar_crypt.glb',
    'assets/models/dungeons/pillar_mine.glb',
    'assets/models/dungeons/puddle.glb',
    'assets/models/dungeons/rune_ring.glb',
    'assets/models/dungeons/rune_sigil.glb',
    'assets/models/dungeons/trap_plate.glb',
    'assets/models/dungeons/trap_spikes.glb',
    'assets/models/dungeons/wall_cave.glb',
    'assets/models/dungeons/wall_crypt.glb',
    'assets/models/dungeons/wall_low_cave.glb',
    'assets/models/dungeons/wall_low_crypt.glb',
    'assets/models/dungeons/wall_low_mine.glb',
    'assets/models/dungeons/wall_mine.glb',
    'assets/models/dungeons/wall_parapet_cave.glb',
    'assets/models/dungeons/wall_parapet_crypt.glb',
    'assets/models/dungeons/wall_parapet_mine.glb',
    'assets/models/mountains/mountain_atlas.png',
    'assets/models/mountains/mountain_normal.png',
    'assets/models/mountains/manifest.json',
    'assets/models/mountains/mountain_ridge.glb',
    'assets/models/mountains/mountain_ridge_snow.glb',
    'assets/models/mountains/mountain_peak.glb',
    'assets/models/mountains/mountain_peak_snow.glb',
    'assets/models/mountains/cliff_wall.glb',
    'assets/models/mountains/cliff_wall_tall.glb',
    'assets/models/mountains/rock_face.glb',
    'assets/models/mountains/pass_arch.glb',
    'assets/models/mountains/pass_cairn.glb',
    'assets/models/mountains/ore_ledge.glb',
    'assets/models/mountains/plateau_ledge.glb',
    'assets/models/weapons/manifest.json',
    'assets/models/weapons/sword_long.glb',
    'assets/models/weapons/scimitar.glb',
    'assets/models/weapons/battleaxe.glb',
    'assets/models/weapons/warhammer.glb',
    'assets/models/weapons/staff_arcane.glb',
    'assets/models/weapons/bow_long.glb',
    'assets/models/weapons/shield_kite.glb',
    'assets/models/landmarks/landmark_atlas.png',
    'assets/models/landmarks/landmark_normal.png',
    'assets/models/landmarks/manifest.json',
    'assets/models/landmarks/windmill.glb',
    'assets/models/landmarks/standing_stones.glb',
    'assets/models/landmarks/toll_gate.glb',
    'assets/models/landmarks/graveyard_headstone.glb',
    'assets/models/landmarks/iron_fence.glb',
    'assets/models/landmarks/waterfall_ledge.glb',
    'assets/models/landmarks/signpost_dir.glb',
    'assets/models/landmarks/scarecrow.glb',
    'assets/models/landmarks/milestone.glb',
    'assets/models/landmarks/roadside_shrine.glb',
    'assets/models/followers/manifest.json',
    'assets/models/followers/pet_wolf.glb',
    'assets/models/followers/pet_imp.glb',
    'assets/models/followers/pet_golem.glb',
    'assets/models/followers/pet_spirit.glb',
    'assets/models/followers/merc_sellsword.glb',
    'assets/models/followers/merc_ranger.glb',
    'assets/models/followers/merc_mage.glb',
    'assets/models/followers/merc_berserker.glb',
    'assets/models/mounts/mounts_atlas.png',
    'assets/models/mounts/mounts_normal.png',
    'assets/models/mounts/manifest.json',
    'assets/models/mounts/mount_horse.glb',
    'assets/models/mounts/mount_dire_wolf.glb',
    'assets/models/mounts/mount_spider.glb',
    'assets/models/mounts/mount_elk.glb',
    'assets/models/mounts/spirit_tree.glb',
    'assets/models/mounts/canoe_station.glb',
    'assets/models/CREDITS.md',
    'assets/models/icons/icon_atlas.png',
    'assets/models/icons/manifest.json',
    'js/utils.js',
    'js/items.js',
    'js/equipment.js',
    'js/data.js',
    'js/world_mountains.js',
    'js/affixes.js',
    'js/regions.js',
    'js/assets.js',
    'js/skills.js',
    'js/save.js',
    'js/quests.js',
    'js/collection.js',
    'js/crafting.js',
    'js/enchanting.js',
    'js/audio.js',
    'js/input.js',
    'js/camera.js',
    'js/loot.js',
    'js/world_density.js',
    'js/world_biomes.js',
    'js/world_risk_layout.js',
    'js/world_pois.js',
    'js/world_villages.js',
    'js/world_roads.js',
    'js/world_dungeon_approaches.js',
    'js/world_waterways.js',
    'js/world_cities.js',
    'js/world.js',
    'js/world_continent_data.js',
    'js/world_continent_runtime.js',
    'js/world_physical_storm.js',
    'js/world_physical_frost.js',
    'js/world_physical_aurora.js',
    'js/world_physical_star.js',
    'js/continent_progression.js',
    'js/world_continent_profiles.js',
    'js/continent_travel_graph.js',
    'js/continent_travel.js',
    'js/continent_campaigns.js',
    'js/continent_landmarks.js',
    'js/continent_atlas.js',
    'assets/art/continent-atlas.jpg',
    'js/dungeons.js',
    'js/player.js',
    'js/adventure_director.js',
    'js/raid.js',
    'js/combat.js',
  'js/bosses.js',
    'js/render.js',
    'js/scene3d.js',
    'js/map_cartography.js',
    'js/ui.js',
    'js/discovery.js',
    'js/onboarding.js',
    'js/lootui.js',
    'js/pause.js',
    'js/settings.js',
    'js/alchemy.js',
    'js/home.js',
    'js/worldlife.js',
    'js/juice.js',
  'js/wilderness.js',
    'js/raiders.js',
    'js/followers.js',
  'js/mounts.js',
    'js/gravestone.js',
    'js/raidevents.js',
    'js/front.js',
    'js/spawnunlocks.js',
    'js/sockets.js',
    'js/lootvis.js',
    'js/main.js',
    UPDATE_SRC,
    'assets/art/anims/fx-fireball-impact.png',
    'assets/art/anims/fx-fireball-loop.png',
    'assets/art/anims/fx-levelup.png',
    'assets/art/anims/fx-lightning.png',
    'assets/art/anims/fx-lootbeam.png',
    'assets/art/anims/goblin-attack.png',
    'assets/art/anims/goblin-death.png',
    'assets/art/anims/goblin-hit.png',
    'assets/art/anims/goblin-walk-front.png',
    'assets/art/anims/goblin-walk-left.png',
    'assets/art/anims/goblin-walk-right.png',
    'assets/art/anims/skeleton-champion-attack.png',
    'assets/art/anims/skeleton-champion-death.png',
    'assets/art/anims/skeleton-champion-hit.png',
    'assets/art/anims/skeleton-champion-walk-front.png',
    'assets/art/anims/skeleton-champion-walk-left.png',
    'assets/art/anims/skeleton-champion-walk-right.png',
    'assets/art/anims/skeleton-warrior-attack.png',
    'assets/art/anims/skeleton-warrior-death.png',
    'assets/art/anims/skeleton-warrior-hit.png',
    'assets/art/anims/skeleton-warrior-walk-front.png',
    'assets/art/anims/skeleton-warrior-walk-left.png',
    'assets/art/anims/skeleton-warrior-walk-right.png',
    'assets/art/anims/wizard-cast.png',
    'assets/art/anims/wizard-death.png',
    'assets/art/anims/wizard-hit.png',
    'assets/art/anims/wizard-idle.png',
    'assets/art/anims/wizard-melee.png',
    'assets/art/anims/wizard-walk-back.png',
    'assets/art/anims/wizard-walk-front.png',
    'assets/art/anims/wizard-walk-left.png',
    'assets/art/anims/wizard-walk-right.png',
    'assets/art/anims/zombie-attack.png',
    'assets/art/anims/zombie-death.png',
    'assets/art/anims/zombie-hit.png',
    'assets/art/anims/zombie-walk-front.png',
    'assets/art/anims/zombie-walk-left.png',
    'assets/art/anims/zombie-walk-right.png',
    'assets/art/chars/goblin-idle.png',
    'assets/art/chars/skeleton-champion-idle.png',
    'assets/art/chars/skeleton-warrior-idle.png',
    'assets/art/chars/wizard-idle.png',
    'assets/art/chars/zombie-idle.png',
    'assets/art/manifest.json',
    'assets/art/props/brazier.png',
    'assets/art/props/bush-round.png',
    'assets/art/props/campfire-stone-ring.png',
    'assets/art/props/decals/decal-flowers-mixed-01.png',
    'assets/art/props/decals/decal-flowers-mixed-02.png',
    'assets/art/props/decals/decal-flowers-mixed-03.png',
    'assets/art/props/decals/decal-flowers-mixed-04.png',
    'assets/art/props/decals/decal-flowers-mixed-05.png',
    'assets/art/props/decals/decal-flowers-mixed-06.png',
    'assets/art/props/decals/decal-flowers-mixed-07.png',
    'assets/art/props/decals/decal-flowers-mixed-08.png',
    'assets/art/props/decals/decal-flowers-mixed-09.png',
    'assets/art/props/decals/decal-flowers-mixed-10.png',
    'assets/art/props/decals/decal-flowers-mixed-11.png',
    'assets/art/props/decals/decal-flowers-mixed-12.png',
    'assets/art/props/decals/decal-flowers-white-01.png',
    'assets/art/props/decals/decal-flowers-white-02.png',
    'assets/art/props/decals/decal-flowers-white-03.png',
    'assets/art/props/decals/decal-flowers-white-04.png',
    'assets/art/props/decals/decal-flowers-white-05.png',
    'assets/art/props/decals/decal-flowers-white-06.png',
    'assets/art/props/decals/decal-flowers-white-07.png',
    'assets/art/props/decals/decal-flowers-white-08.png',
    'assets/art/props/decals/decal-flowers-white-09.png',
    'assets/art/props/decals/decal-flowers-white-10.png',
    'assets/art/props/decals/decal-flowers-white-11.png',
    'assets/art/props/decals/decal-flowers-white-12.png',
    'assets/art/props/decals/decal-grass-tuft-01.png',
    'assets/art/props/decals/decal-grass-tuft-02.png',
    'assets/art/props/decals/decal-grass-tuft-03.png',
    'assets/art/props/decals/decal-grass-tuft-04.png',
    'assets/art/props/decals/decal-grass-tuft-05.png',
    'assets/art/props/decals/decal-grass-tuft-06.png',
    'assets/art/props/decals/decal-grass-tuft-07.png',
    'assets/art/props/decals/decal-grass-tuft-08.png',
    'assets/art/props/decals/decal-grass-tuft-09.png',
    'assets/art/props/decals/decal-grass-tuft-10.png',
    'assets/art/props/decals/decal-grass-tuft-11.png',
    'assets/art/props/decals/decal-grass-tuft-12.png',
    'assets/art/props/fern-clump.png',
    'assets/art/props/flowers-purple-patch.png',
    'assets/art/props/flowers-white-patch.png',
    'assets/art/props/flowers-wild-meadow.png',
    'assets/art/props/grass-clump-tall.png',
    'assets/art/props/rocks-mossy-boulders.png',
    'assets/art/props/ruin-pillar-short.png',
    'assets/art/props/ruin-pillar-tall.png',
    'assets/art/props/ruin-wall-corner.png',
    'assets/art/props/ruin-wall-long.png',
    'assets/art/props/ruin-wall-low.png',
    'assets/art/props/treasure-chest-loot-beams.png',
    'assets/art/props/treasure-chest-open.png',
    'assets/art/props/tree-dead.png',
    'assets/art/props/tree-oak.png',
    'assets/art/props/tree-pine-2.png',
    'assets/art/props/tree-pine.png',
    'assets/art/tiles/ground-dirt-path.png',
    'assets/art/tiles/ground-flagstone.png',
    'assets/art/tiles/ground-mossy-grass.png',
    'css/raidscape-theme.css',
    'css/premium-hud.css',
    'css/premium-journal.css',
    'css/premium-inventory.css',
    'css/premium-home.css',
  ];

  function absolute(path) {
    return new URL(path, self.location).href;
  }

  function indexUrl() {
    return absolute('index.html');
  }

  self.addEventListener('install', function (event) {
    event.waitUntil(
      caches.open(CACHE_NAME).then(function (cache) {
        // Don't abort the whole install if one file fails; reload bypasses the HTTP cache.
        return Promise.all(
          PRECACHE.map(function (path) {
            return cache.add(new Request(absolute(path), { cache: 'reload' })).catch(function () {});
          })
        );
      }).then(function () {
        return self.skipWaiting();
      })
    );
  });

  self.addEventListener('activate', function (event) {
    event.waitUntil(
      caches.keys().then(function (keys) {
        return Promise.all(
          keys.map(function (key) {
            if (key.indexOf('raidscape-') === 0 && key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return undefined;
          })
        );
      }).then(function () {
        return self.clients.claim();
      })
    );
  });

  self.addEventListener('message', function (event) {
    if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
  });

  self.addEventListener('fetch', function (event) {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    const scopePath = new URL('./', self.location).pathname;
    if (url.pathname.indexOf(scopePath) !== 0) return;
    // The SW script itself is always fetched by the browser's update check.
    if (url.pathname === scopePath + 'sw.js') return;

    event.respondWith(networkFirst(request, event, url, scopePath));
  });

  function isDocument(request, url, scopePath) {
    if (request.mode === 'navigate' || request.destination === 'document') return true;
    return url.pathname === scopePath || /\/index\.html$/.test(url.pathname);
  }

  // Code files (HTML/JS/CSS/JSON/manifest) get a unique query so GitHub Pages'
  // CDN (max-age=600) can't hand back a stale copy right after a deploy.
  // Images/audio keep normal fetching. The cache key stays the plain URL.
  function isCode(url) {
    return url.pathname.endsWith('/') || /\.(html|js|css|json|webmanifest)$/.test(url.pathname);
  }
  function safeFetch(request) {
    const url = new URL(request.url);
    if (isCode(url)) {
      url.searchParams.set('__cb', Date.now().toString(36));
      return fetch(url.href, { cache: 'no-store', credentials: 'same-origin' }).catch(function () {
        return fetch(request);
      });
    }
    return fetch(request, { cache: 'no-store' }).catch(function () {
      return fetch(request);
    });
  }

  // Adds <script src="js/pwa-update.js"> before </body> unless the page already loads it.
  function injectUpdater(response) {
    const ct = response.headers.get('content-type') || '';
    if (!response.ok || ct.indexOf('text/html') === -1) return Promise.resolve(response);
    return response.clone().text().then(function (html) {
      if (html.indexOf(UPDATE_SRC) !== -1 || !/<\/body>/i.test(html)) return response;
      const tag = '<script src="' + UPDATE_SRC + '"></script>\n</body>';
      const out = html.replace(/<\/body>/i, tag);
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      headers.delete('content-encoding');
      headers.delete('etag');
      return new Response(out, { status: response.status, statusText: response.statusText, headers: headers });
    }).catch(function () {
      return response;
    });
  }

  function networkFirst(request, event, url, scopePath) {
    const doc = isDocument(request, url, scopePath) && url.pathname.indexOf('update.html') === -1;
    return caches.open(CACHE_NAME).then(function (cache) {
      return safeFetch(request).then(function (response) {
        if (response && response.status >= 500) {
          return cache.match(request, { ignoreSearch: true }).then(function (hit) {
            hit = hit || (doc ? null : undefined);
            return hit || response;
          }).then(function (r) { return doc ? injectUpdater(r) : r; });
        }
        if (response && response.status === 200 && response.type === 'basic') {
          // Keep the write alive: iOS may stop the SW before the put lands.
          event.waitUntil(cache.put(request.url, response.clone()).catch(function () {}));
        }
        return doc && response ? injectUpdater(response) : response;
      }).catch(function () {
        return cache.match(request, { ignoreSearch: true }).then(function (cached) {
          if (cached) return doc ? injectUpdater(cached) : cached;
          if (doc) {
            return cache.match(indexUrl()).then(function (index) {
              if (index) return injectUpdater(index);
              return new Response('Offline', { status: 503, statusText: 'Offline' });
            });
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        });
      });
    });
  }
})();

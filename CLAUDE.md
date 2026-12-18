# Raidscape — guide for the coding agent

You are building **Raidscape**, a polished browser game. You own the code; make your own design and engineering decisions. This file is the vision, the quality bar and a **code map**. Each task you get names one feature to build or improve — build it completely and well, integrated with what already exists.

## The game
**OSRS look, Diablo play, Arc Raiders loop.**
- **OSRS look:** chunky, flat-shaded, low-detail medieval fantasy art in an earthy palette — greens, browns and stone greys. OSRS-style ground (mossy grass, dirt paths, flagstone ruin floors), simple props (trees, bushes, boulders, chests, shrines, campfires, braziers), crumbling mossy ruin walls and pillars, and dense edge forest. The UI is brown/stone beveled panels with Georgia serif type and yellow/orange OSRS text: HP/prayer/mana orbs, a 28-slot inventory grid, skills tab, right-click/long-press item options, floating XP drops, hitsplats and a round stone minimap. Items read as fantasy gear — runes, staves, wands, orbs, tomes, swords, scimitars, axes, bows, armour, potions, ores and coins. No guns, bullets, ammo packs or firearm art anywhere.
- **Diablo play:** fast real-time action combat with aimed spells and melee swings, mana and cooldowns, and abilities on hotkeys (1–4) and round touch buttons. Weapon families are magic (wands, orbs, staves, tomes), melee (swords, scimitars, axes, maces) and ranged (bows). Packs of fantasy enemies (skeletons, zombies, goblins, spiders, scavengers, wraiths, cultists, golems), promoted elites and champions, and a mini-boss. Loot bursts out of enemies and containers with rarity colours and rolled affixes. Hits pop OSRS hitsplats (red damage splats, blue `0` splats on misses, stacked), small health bars over damaged enemies, a gold elite/champion nameplate, and a Diablo-style target bar at the top showing the target/hover enemy's name (coloured by rank/affix) and health.
- **Arc Raiders loop:** raid → loot → extract → bank/craft/upgrade. Loadout gear is at risk: die or time out and you lose everything you brought and found; extract and it all goes to the bank. The Camp (OSRS-style home base) holds the bank (stash, 28-slot pack feel), loadout, workbench and skills panel. Choosing what to risk bringing into a raid is a real decision.
- **RuneScape-style progression:** OSRS skills that level 1–99 on the classic XP curve — Attack, Strength, Defence, Hitpoints, Magic, Ranged, Scavenging, Gathering, Crafting, Smithing, Runecrafting and Agility. XP from doing the skill, level-up celebrations, and unlocks that matter (better loot rolls, new recipes, more HP, faster harvesting, new abilities, more stamina). Raid XP is kept even if you die.
- **Persistence:** everything (bank, skills, XP, unlocks, settings) saves to localStorage with a versioned save format that never crashes on old saves; legacy gun-era saves migrate to fantasy equivalents or reset safely.

## Art direction
- **World and character art comes from the painted image art pack in `assets/art/`** (tiles, props, decals, character sprites, animation strips, FX strips), loaded by `js/assets.js`. The code renders, places, animates and layers those images; it does not draw new world or character art procedurally.
- The locked look is an **angled 3/4 forest clearing**: painted ground, upright props and characters with feet on the ground, y-sorted so actors pass behind trees and walls, loot beams over drops.
- Animations (walk, cast, melee, hit, death, FX) must look smooth and good; movement and collisions must feel right.

## Platforms
- **Landscape-only on phones.** The game is played in horizontal mode; in portrait on a phone it shows a rotate-device overlay instead of the game.
- **iPhone Safari (primary) and Mac browsers.** Touch: twin-stick (left thumb moves, right thumb aims, big Attack button casts/attacks) plus big tap targets for interact/loot, heal, sprint and a pack button that opens the inventory. Desktop: WASD + mouse aim/click to cast or swing, keyboard shortcuts (1–4 abilities, E interact, H heal, P prayer, I pack, Shift sprint).
- Respect safe areas (notch / Dynamic Island / home indicator) with env(safe-area-inset-*). No page scrolling, zooming or text selection during play. Handle resize and orientation. Touch HUD compresses on phones (compact timer pill, orbs, slim target bar, small round minimap, spell buttons with cooldown rings, no permanent inventory panel).
- **Installable PWA:** manifest, icons (SVG/PNG), service worker for offline play. Keep the service worker cache-busting sane so new deploys show up (new files must be added to the `sw.js` precache list).
- Runs smoothly (60 fps target) on a phone: fixed-timestep or delta-time game loop, pooled objects, pre-rendered world canvas, no per-frame garbage storms.

## Quality bar
- Must look **polished and professional** with one cohesive art direction: OSRS-style earthy medieval fantasy built from the art pack, stone/gold beveled UI panels, Georgia serif text. No placeholder rectangles in the final look.
- **Never use OS emoji characters anywhere in the UI.** Use crisp monochrome SVG icons.
- Clean, readable UI: no overlapping or clipped elements on landscape phones or at desktop sizes. Clear HUD (hitpoints, prayer, mana, raid timer, extraction direction, carried loot value, target bar, abilities with cooldowns).
- Game feel matters: hit feedback, hitsplats, particles, screen shake, hit-stop, sounds (WebAudio, synthesized — no external audio files needed), smooth camera.
- Zero console errors. The game must load and be playable from `index.html` with no build step. Plain scripts sharing `window.RS` (no ES modules); no external CDNs.

## Code map
All game code is classic scripts on `window.RS` (`const RS = window.RS`), loaded in this order by `index.html`:
utils → items → data → regions → assets → skills → save → crafting → audio → input → camera → loot → world → player → raid → combat → render → ui → lootui → pause → settings → home → front → main.
Line numbers are approximate and shift as code changes. **Big files: combat.js (~3.5k), loot.js (~2.5k), world.js (~1.6k), render.js (~1.5k), ui.js (~1.3k), player.js (~1.0k) — grep for the function/section name below and read only that range; do not read these files whole.**

| File | Lines | Purpose |
|---|---|---|
| js/utils.js | 77 | `RS.U` math helpers (clamp, lerp, dist, rng) |
| js/items.js | 639 | `RS.RARITY` 5, `RS.SPELLS` 16, SVG `RS.Icons` 122, `RS.AFFIXES` 134, item table 149, affix variants 488, `RS.Items` API 537 |
| js/data.js | 560 | Static tables: `RS.CFG` 5 (tile 64, world 24000×16000 / 375×250 tiles, raid 600 s, camera follow/lookAhead/viewHeight), `RS.TILE` 27, `RS.ZONES` 39 (8 green extraction portals spread across the big map, three with `opensAfter` late-open fractions), `RS.BOSS_LAIRS` 53 (Goblin Warlord, Elder Treant, Wolf Matriarch), `RS.ZONE_TIERS` 67, `RS.DANGER_ZONES` 97 (8 named territory circles across the big map), `RS.DangerZones` 111 (region clone + `at`/`tierOf` lookup), `RS.ZONE_PACKS` 164, `RS.CAMP_KINDS` 188 (camp/den/ruin_guard/guard_post/lair radius, leash pad, size mul, colour), `RS.CAMP_ROSTERS` 199 (safe/mid/hot roster templates), `RS.MOB_CAMPS` 209 (25 placed camps, dens, ruin guards and guard posts with coords/radius/optional roster), `RS.SPAWN` 245, `RS.STARTER_CAMP` 249, `RS.RIVER` 255, `RS.BRIDGE` 264, `RS.LAKE` (Silverwater lake ellipse in the south-east shore biome), `RS.VILLAGES` 268, `RS.BUILDINGS` (ruin yards) 284, `RS.ABILITIES` 345, `RS.ENEMY_TYPES` 368 (includes boss defs with telegraphed heavy attacks + secondary bolts, plus `sight`/`closeSense`/`alertRadius`), `RS.RANK_INFO` 522 (incl. `boss`), `RS.CHAMPION_AFFIXES` 529, `RS.PACK_CAMPS` 540, `RS.ENEMY_POPULATION` 563 |
| js/regions.js | 430 | `RS.Regions` (three raid regions: `isle`, `foundry`, `crypts` — spawn, 8 zones, ruin yards, pack camps, mob camps, per-region camp rosters, population, zone packs/names, loot bonus, theme), `RS.Biomes` (5 Whispering Woods biome polygons + per-biome ground/prop/scatter/minimap themes: `pines`, `highlands`, `mirebog`, `ruins`, `shore`, with `at`/`get`/`inPoly` helpers), `RS.Modifiers` (standard, clock, swarm, gilded), `RS.Contracts` (rotating daily contract, `today`/`meets`/`recordContract` helpers) |
| js/front.js | 609 | Front end: title New Game confirm, Raid Select screen (painted region previews, risk, modifiers, brief, dock, daily contract), `RS.Front` API (`init`/`open`/`close`/`confirm`/`afterReset`) |
| js/assets.js | 309 | Art pack loader: `ASSET_LIST` (image keys, sizes, anchors) 8, animation strips 76, `load()` 142, `get`/`getAnim`, `drawAsset` 198, `drawAnim` 217, `drawTintedAnim` 254 (tinted FX like loot beams), `drawIdleStill` 277, `RS.Assets` 294 |
| js/skills.js | 602 | `RS.SKILLS` data 27, XP curve/levels 222–300, skill effects 303–370, addXp 391, XP popups 420, level-up banners 466 |
| js/save.js | 515 | Versioned save (v8): defaults 60, migrate 209, load/save 300, stash API 317, loadout API 385, recordRaid 468 |
| js/crafting.js | 302 | Runecrafting bench recipes 17, `check` 177, `craft` 230 |
| js/audio.js | 738 | Synthesized WebAudio: unlock 117, volume 124–156, UI 158, spell sounds 222, hits/kills 358, abilities 465, loot/inventory 517, skills/harvest 576, crafting 606, ambient 628 |
| js/input.js | 340 | `Input`: key/mouse/touch binding 42, twin sticks, consumeInteract/Heal/Pack/Ability/Prayer 249–277, `wantFire` 285, `getMove` 294, `getAim` 314, `wantSprint` 334 |
| js/camera.js | 97 | `Camera`: snap 17, clampTo 27, addShake 34, kick 40, follow `update` 45 (uses `CFG.camera`), title drift 75; `zoom` field 14, computed by `zoomFor` 29 from `CFG.camera.viewHeight` and applied as a scale in `main.js` `renderRaid` |
| js/loot.js | 2531 | Loot tables/containers/inventory — see below |
| js/world.js | 1567 | Raid world from the art pack — see below |
| js/player.js | 1035 | Player wizard — see below |
| js/raid.js | 93 | `Raid` session: timer, extraction progress `update` 37 (late portals stay sealed until `elapsed >= openAt`, cannot accumulate progress while locked), `fail` 82 |
| js/combat.js | 3738 | Combat, enemies, projectiles, enemy art — see below |
| js/render.js | 1471 | Effects, zones, screen-space overlays — see below |
| js/ui.js | 1281 | DOM HUD, touch layout, minimap, screens — see below |
| js/lootui.js | 282 | Loot window / backpack DOM panel: openLoot 96, openBackpack 104, render 151 |
| js/pause.js | 113 | Raid pause menu |
| js/settings.js | 133 | Sound settings panel |
| js/home.js | 753 | Home Base screen: loadout 179, stash 315, detail sheet 375, crafting UI 464, skills tab 672 |
| js/main.js | 583 | Bootstrap/loop — see below |
| js/pwa-update.js | 110 | Deploy checker injected by sw.js (reloads when a new build is live, never mid-raid) |
| index.html | 472 | All DOM: screens `#title`, `#base`, `#hud`, `#pause-menu`, `#result`, `#loot-modal`, `#settings-modal`; HUD ids `#target-bar`, `#orb-*`, `#btn-sprint` (touch-only RUN orb), `#minimap`, `#spellbar`, `#hud-pack`; touch buttons `#btn-attack`, `#btn-interact`, `#btn-heal`, `#touch-spells` |
| css/style.css | ~3k | All styling; touch/landscape media queries around 1274–1700 and 2650–2900 (`#hud.ui-portrait` rules) |
| sw.js | 265 | Service worker + precache list (js files and art assets) |
| assets/art/ | — | `tiles/`, `props/` (+ `props/decals/`), `chars/`, `anims/` (sprite strips), `manifest.json` |

### js/main.js (766) — bootstrap, loop, screens
- `window.__game` debug handle 33; `setScreen` 35; `resize` 41 (canvas size, `RS.UI.updateLayout`).
- Flow: `goHome` 118, `goTitle` 131, `deploy` 145 (resolves region/modifier from `RS.Regions`/`RS.Modifiers`, sets raid XP multiplier, builds `RS.World.generate(seed, region, modifier)` and `RS.Raid(region, modifier)`, player at `world.spawn`, combat, loot), `finishRaid` 264 (enriches summary with region/modifier names, awards loot-value bonus coins, modifier/contract XP, daily-contract coins + XP, resets raid XP multiplier, records the raid).
- `updateRaid` 367 (late-portal opening feedback: `RS.Audio.portalOpen()`, ember burst, float, hint); `renderTitle` 427; **`renderRaid` 451** = camera zoom (scale) + translate → `world.drawGround` → hot zones + `RS.Render.drawLairs` → zones → telegraphs → particles → y-sorted scene (`world.beginScene`, `lootSys.collectDrawables`, `combat.collectEnemies`, player; sorted by `_sortY`) → projectiles/effects/overlays → fog/fire glows/atmosphere/vignette → `RS.Render.drawHudOverlay`.
- `frame` 542 loop; `init` 622 wires `RS.Front.init({ goHome, deploy })` and `RS.Home.onDeploy` → Raid Select screen; loads art via `RS.Assets.load()`, then starts the loop.

### js/world.js (1760) — raid world from art pack (Whispering Woods, 24000×16000, region themes)
- `World(seed, region, modifier)` 343; spawn, zones, buildings, pack camps, mob camps (`mobCamps`/`campRosters` from `RS.Regions` or `RS.MOB_CAMPS`/`RS.CAMP_ROSTERS`), population, zone packs, danger zones and boss lairs come from the selected `RS.Regions` region; `paths` = shared big-map `PATH_LINES`; tile queries; river/bridge geometry `riverNear`/`onBridge`; **biomes** `biomes` = `RS.Biomes.list`, `biomeAt(x,y)`; **lake** `lakeNear(x,y,margin)` (impassable water ellipse `RS.LAKE`, walkable shore band); **Mirebog mud** `_buildMud(seed)`/`mudPools`, `mudAt(x,y)` (rotated ellipse pools) and `moveMulAt(x,y)` (0.58 walking speed inside mud, 1 elsewhere); `biomePatches` from `_buildBiomeDetails(seed)`; `ruinFragments` scattered old wall/pillar fragments in the `ruins` biome; **collision** `isBlocked` 477 (also blocks lake water) and `segBlocked` 518 use a spatial hash grid (`_addCollider`, `nearColliders`); `onFlagstone` (ellipse pads + bridge deck); `_landmarkClear` 769 (zones, boss lairs, spawn, pack camps, mob camps/dens/ruin guards/guard posts, villages, ruin yards, lanes, pads, lake shore, mud, ruin fragments).
- Prop builders 673–760 (`_addProp`, `_addWall`, `_addPillar`, `_addTree`, `_addBoulder`, `_addFire`); **layout** `_buildProps` 822 (ruin yards from `this.buildings`, village huts/campfires/braziers, spawn ruins, per-biome `rimKinds` rim forest, scattered ruin fragments in `ruins`, per-biome `treeKinds`/`copseChance` interior copses, per-biome scattered trees/boulders with tints + highlands boulder clusters, campfires, braziers for all 8 gates, villages, bridge ends and boss-lair thresholds); `_buildFloorPatches` 1047 (yard pads, 8 ward pads, boss lair pads, spawn/starter camp pads, village pads, bridge deck, biome-weighted outcrops); `_buildMoss` 653; `_buildShadowIndex` 1103.
- Ground: live tile-pattern base in `_drawBaseGround` 1376: per-biome clipped pattern fills with `grassTint` wash + moss/biome patches, Mirebog mud pools (dirt pattern + dark rim + wet sheen), Silverwater lake shore band and tinted water basin, biome border seams (dark band + pale rim), then river + lanes + pads + bridge; scatter chunks `_renderScatter` 1129, `_ensureChunk`, `_drawScatterChunks` (1024 px chunks at half-res, LRU 16, deterministic per-cell decals/cover/shadows/fire glows; biome-zone + biome-flavoured cover keys/cuts/tints/density, lake shore/mud excluded); `drawGround` 1588 (adds region `theme.tint` wash over the visible rect), `beginScene`/`drawProp` (tint-aware via `RS.Assets.drawShadedAsset`)/`drawProps`.
- Minimap `_buildMinimap` 1615 (per-biome field fills + dark border seams, river, lake shore/water, mud pools, biome-coloured trees/pads/walls/pillars/boulders, lanes, bridge, zones; theme minimap palette; publishes `minimapS`/`minimapX0`/`minimapY0`).

### js/combat.js (3475) — combat and enemies
- Geometry/line of sight 18–78; enemy spawn spots `findFreeSpot` 80.
- `Enemy` 141: promote to elite/champion 209, AI `update` 323; behaviours: patrol 410, skirmish orbit 437, heavy slam 481, chargers 586/`strike` 628, cultists 662; `castBolt` 768, `hit` 783, `die` 821.
- `Camp` 233 (kind/name/x/y/radius/leash/tier, `members`, `spawnPlan`, `cleared`, `respawnAt`, `respawned`; `aliveCount`, `alert` wakes only own members within `alertRadius` inside the leash). `Enemy` 293 takes a camp: `sees` adds the camp leash check, `alert` propagates to `this.camp.alert`, `update` handles `'returning'` via `giveUpAndReturn`/`updateReturn` (give up when the player or the foe strays beyond the camp leash, walk home, then resume camp patrol), `waypoints` come from camp-aware `buildWaypoints`. `Combat` 1195 owns `camps`/`campRng`; **camp spawning** `_spawnEnemies` 1241 places every `RS.MOB_CAMPS` camp from `world.mobCamps` (snapping to free ground), resolves its danger tier via `RS.DangerZones.at`/`tierOf`, scales the roster by tier `enemyMul` × camp `sizeMul` × modifier `enemyMul` via `scaleCampRoster` (Monster Swarm grows camps without cloning bosses), promotes camp leaders to Elite and other members to Elite/Champion, records `spawnPlan`, and spawns bosses as `isBoss` lair camps in `spawnBosses` (lair bosses keep `RS.BOSS_LAIRS`, `en.lair`, `lair.slain`). `makeNoise` 1693 wakes only the nearest camp (`campAt` 1682); `updateCamps` 1730 marks cleared camps and arms each camp's late-raid respawn timer, `_respawnCamp` 1765 restores the spawn plan only when `_campOnScreen` says the clearing is off-screen. Target; **hitsplats** (`drawSplats`, clamped clear of HUD obstacles). Boss heavy AI shares `updateHeavy` (`def.attack.secondary` bursts), boss-coloured telegraphs (`telegraphPalette`), and boss death/`lair.slain` marking.
- Projectiles `spawnProjectile` 1262; **damage** `_applyDamage` 1291; player attack `castPlayerAttack` 1323, `performMelee` 1362; abilities /`tryAbility` 1437; `updateProjectiles` 1564; `update` 1715.
- Drawing: procedural enemy art 1850–2600 (wraith, skeleton, cultist, golem, lich), `drawTelegraphs` 2605, `drawProjectiles` 2626 (fireball art), `drawEffects` 2710 (impacts, lightning art), `osrsEnemyArt` 2902.
- **Art-pack enemies** ~3449: `enemyArtStyle` (skeleton, goblin, zombie use pack strips; bosses use tinted goblin/champion/zombie bodies; others fall back to procedural art), `drawArtEnemy`; **health bars** `osrsHealthPlate` (small HP bar only; bosses get a wider 88px bar); `drawEnemyEntity`, `collectEnemies` (y-sort), `drawEnemyOverlays`.

### js/loot.js (2768) — loot, containers, pack
- Loot tables/rolls 49–138 (`TABLES`, `BOSS_GEAR_TABLE`/`BOSS_CORE_TABLE` 51, `rollBossDrop` 510 — tier-4 burst with 96% affix chance + guaranteed gear/core rolls, `rollEnemyDrop` routes boss defs there); glints 173; **loot beams** `drawLootBeams` 219 (uses `fx-lootbeam` strip; `bossDrop` containers get a larger beam/glint/label geo); loot labels `drawLootLabels` 306 (clamped clear of HUD obstacles). Boss spoils piles are named `<BOSS> Spoils` in `onEnemyDeath`.
- Container placement `buildMapContainers` 485 (starter cache + ruin coffers at the spawn/starter camp, per-zone chests/shrines/coffers tagged with zone tier, village vault coffers, scattered wreck shrines and crates); harvest nodes `buildMapNodes` 624 (starter nodes near spawn, per-zone ore veins/reliquaries with hot-zone yield bonus, scattered ore veins and scrap reliquaries).- Container art 735–1415 (`drawChestArt` 1315 and `drawShrineArt` 1383 use pack images); `RaidInventory` (28 slots, weight).
- `LootSystem` 1510: `update` 1528, interact/search, `_spawnDrop`, harvest, `onEnemyDeath`, take/drop/use, heal, `extract`, `lose`.
- Drawing: `drawBeams` 1912, `collectDrawables` 1929, `drawBeamEntity` 1963, `drawEntity` 1971; overlays/minimap defined twice (later ones win).

### js/render.js (1471) — effects and overlays
- Fog/lantern 16–86, vignette 87, atmosphere 102; hit-stop 225; particles pool, `updateParticles` 512, `drawParticles` 584; floating text.
- Extraction zones `drawZones` ~957 (emerald open portals; sealed late portals draw dormant amber dashed rings, padlock emblem, countdown arc/banner, no progress beam); boss lairs `drawLairs` ~872 (coloured ward ring, crown emblem, `BOSS LAIR`/`SLAIN` banner, dim dashed ring when slain; exported on `RS.Render`); glowing orange-ring hot zones `drawHotZones` ~1261 (called from `main.js` `renderRaid`/`renderTitle`); subtle off-screen edge chevrons `drawEdgeArrow` (open portals only); touch sticks drawing; `drawHudOverlay` (skips sealed portals); damage overlay; fire glows.

### js/ui.js (1281) — DOM HUD
- `init` 53, spell buttons 257, item menu 320; safe insets 352; **touch layout** `computeTouchLayout` 366, `applyTouchLayout` 492, `updateLayout` 547; HUD obstacle rects `collectObstacles` 603; `showScreen` 656; hints 678; `showResult` 721.
- `drawMinimap` ~888 (danger-zone rings + short zone name/danger labels, hot rings pulse orange, current zone highlighted; extraction portals as emerald rings / gold active ring with progress wedge / dashed amber padlock when sealed; boss lairs as coloured crown discs, grey dashed when slain, pulsing red ring when alerted); target bar `updateTarget`; spells; inventory grid; per-frame `updateHud` (timer zone line prefers nearest open portal, falls back to sealed portal + `OPENS` countdown; includes RUN orb `#btn-sprint`).

### js/player.js (1035) — player wizard
- `Player` 8; heal/mana/prayer/damage 77–138; `playAnim` 139; movement/collision `update` 145 (multiplies `maxSpeed` by `world.moveMulAt` so Mirebog mud slows walking); older implement art 302; **`draw` 912** draws the wizard from pack strips (`wizard-idle/walk-*/cast/melee/hit/death`) — the earlier `draw` at 467 and the older implement art 302 and 738–911 are overridden.


### Art pack contents (`assets/art/`)
- Tiles: `tiles/ground-mossy-grass`, `ground-dirt-path`, `ground-flagstone`.
- Props: ruin walls (long/corner/low), pillars (tall/short), trees (pine, pine-2, oak, dead), bush-round, grass-clump-tall, fern-clump, flower patches, rocks-mossy-boulders, campfire-stone-ring, brazier, treasure-chest-open, treasure-chest-loot-beams.
- Decals: `props/decals/decal-grass-tuft-01..12`, `decal-flowers-white-01..12`, `decal-flowers-mixed-01..12` (scattered on the ground).
- Characters: `chars/wizard-idle`, `skeleton-warrior-idle`, `skeleton-champion-idle`, `goblin-idle`, `zombie-idle`.
- Animation strips (`anims/`): wizard idle/walk (4 directions)/cast/melee/hit/death; skeleton-warrior, skeleton-champion, goblin, zombie walk (front/left/right)/attack/hit/death; FX `fx-fireball-loop`, `fx-fireball-impact`, `fx-lightning`, `fx-levelup`, `fx-lootbeam`.
- Keys and anchors are listed in `js/assets.js` `ASSET_LIST` (images) and the strip table (~76).

### Enemy kinds (`data.js` `RS.ENEMY_TYPES` 304)
skeleton (ranged shards), zombie, goblin, spider, raider (hostile scavenger) — melee chargers; wraith, cultist — ranged casters; golem, lich (mini-boss) — heavy telegraphed slams; boss lairs field the Goblin Warlord, Elder Treant and Wolf Matriarch (telegraphed heavy slams + secondary bolts). Ranks/affixes: `RS.RANK_INFO` 458 (incl. `boss`), `RS.CHAMPION_AFFIXES` 465. Zone packs: `RS.ZONE_PACKS` 164 and per-region overrides in `js/regions.js`. Mob camps: `RS.MOB_CAMPS` 209, `RS.CAMP_KINDS` 188, `RS.CAMP_ROSTERS` 199 and per-region `campRosters`/`mobCamps` in `js/regions.js`; starting packs: `RS.ENEMY_POPULATION` 563 (skeletons, goblins, zombies).

## Where to look for common tasks
- **Camera / zoom:** `js/camera.js` (follow, shake, `zoom` 14, `zoomFor` 29); camera zoom + translate applied in `main.js` `renderRaid` 451; camera numbers in `data.js` `CFG.camera` (`viewHeight`).
- **HUD (DOM):** `js/ui.js` (`updateHud`, target bar, orbs, spells, inventory) + ids in `index.html` + `css/style.css`. **Canvas HUD overlays** (sticks, zone pointers, damage flash): `render.js` `drawHudOverlay`.
- **Nameplates / health bars over enemies:** `combat.js` `osrsHealthPlate` via `drawEnemyOverlays`; hitsplats `drawSplats`; target bar `ui.js` `updateTarget`.
- **Loot beams / drops:** `loot.js` `drawLootBeams` 219, `drawLootLabels` 306, `LootSystem.drawBeams` 1912, `drawBeamEntity` 1963, called from `main.js` `renderRaid`; beam strip `fx-lootbeam` in `assets.js`.
- **Player spawn:** `data.js` `RS.SPAWN` 181 → `world.spawn` (world.js 343) → `main.js` `deploy` 145. **Enemy spawn:** `combat.js` `_spawnEnemies` + `world.mobCamps` / `world.dangerZones` / `world.bossLairs` (`data.js` `RS.MOB_CAMPS`, `RS.CAMP_ROSTERS`, `RS.DANGER_ZONES`, `RS.BOSS_LAIRS`; `regions.js` `mobCamps` / `campRosters`). Camp respawn: `updateCamps`/`_respawnCamp` (late-raid timers, only while off-screen). **Containers/nodes:** `loot.js` 485 / 624 (starter cache/coffers + per-zone loot; hot zones get more and higher-tier chests/nodes, plus village vault coffers and scattered wrecks/crates/ore veins).
- **Enemies / sprites:** stats `data.js` `RS.ENEMY_TYPES`; AI and art `combat.js` (art-pack enemies 3184+, procedural 1850+); strips in `assets/art/anims/`, idles in `assets/art/chars/`.
- **Player sprite / animation:** `player.js` `draw` 912, `playAnim` 139.
- **Input / buttons:** `input.js` (binding, sticks, consume* actions, `wantSprint` 334); touch button placement `ui.js` `computeTouchLayout` 366; button elements in `index.html` (RUN orb `#btn-sprint` 230, `css/style.css` `#hud .orb-run` 2390).
- **Asset loading:** `assets.js` `ASSET_LIST` + `load()`; started in `main.js` `init`; add new files to `sw.js` precache. **Regions / front end:** `regions.js` (region data, `RS.Biomes`, modifiers, contracts), `front.js` (`RS.Front` select screen and confirm dialogs), wired in `main.js` `init`/`deploy`/`finishRaid`.
- **World layout / props / collision:** `world.js` `_buildProps` 822, `_drawBaseGround` 1376, `_renderScatter` 1129, `isBlocked` 477, `segBlocked` 518.
- **Biome regions / mud / lake:** `regions.js` `RS.Biomes` (biome polygons + themes, `at`/`get`/`inPoly`), `data.js` `RS.LAKE`; `world.js` `biomeAt`, `lakeNear`, `mudAt`/`moveMulAt`, `_buildMud`/`_buildBiomeDetails`; `ui.js` `showRegionBanner` + minimap biome labels; `main.js` `updateRaid` detects biome changes and announces the region with banner/float/chime.
- **Screens / raid flow / results:** `main.js` flow 118–364, `ui.js` `showScreen`/`showResult`, `home.js`, `front.js` (Raid Select, modifiers, daily contract, confirm dialogs).
- **Orientation / landscape:** `css/style.css` media queries; `ui.js` `computeTouchLayout` checks `W > H`; `main.js` `resize`.

## Codebase conventions
- `index.html` entry, `css/` styles, `js/` modules as mapped above. Restructure freely as the game grows, and keep this code map accurate when files or major functions move.
- Keep data (items, recipes, enemies, skills, maps) in data-driven tables so content is easy to add.

## Workflow rules
- **You can see images: open PNG/JPG screenshots and mockups with the Read tool and look at them to check your work against the locked mockup (`~/raidscape-loop/design/mobile-gameplay.jpg`). Look, don't measure: never inspect images with Python, PIL, sips or bash scripts, and never run `gate.sh` or `smoke.js` yourself. Read only the relevant JS/HTML/CSS files from the code map below, edit the code directly, and finish — the loop's gate runs tests and screenshots automatically after you finish.**
- **Do not run git commit, git push, or change branches.** The loop around you commits and publishes your work after an automated check (page loads in headless Chrome on desktop and iPhone sizes with zero console errors, all JS parses).
- Don't delete the work of earlier tasks unless you are replacing it with something better.
- Update README.md's feature list when you add something players would notice.

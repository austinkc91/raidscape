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
utils → items → data → assets → skills → save → crafting → audio → input → camera → loot → world → player → raid → combat → render → ui → lootui → pause → settings → home → main.
Line numbers are approximate and shift as code changes. **Big files: combat.js (~3.4k), loot.js (~2.4k), render.js (~1.5k), ui.js (~1.2k), player.js (~1.1k) — grep for the function/section name below and read only that range; do not read these files whole.**

| File | Lines | Purpose |
|---|---|---|
| js/utils.js | 77 | `RS.U` math helpers (clamp, lerp, dist, rng) |
| js/items.js | 639 | `RS.RARITY` 5, `RS.SPELLS` 16, SVG `RS.Icons` 122, `RS.AFFIXES` 134, item table 149, affix variants 488, `RS.Items` API 537 |
| js/data.js | 279 | Static tables: `RS.CFG` 5 (tile 64, world 3200×2432, raid 600 s, camera follow/lookAhead), `RS.TILE` 24, `RS.ZONES` (extraction) 33, `RS.SPAWN` 39, `RS.ABILITIES` 125, `RS.ENEMY_TYPES` 148, `RS.RANK_INFO` 251, `RS.CHAMPION_AFFIXES` 258, `RS.ENEMY_POPULATION` 268 |
| js/assets.js | 309 | Art pack loader: `ASSET_LIST` (image keys, sizes, anchors) 8, animation strips 76, `load()` 142, `get`/`getAnim`, `drawAsset` 198, `drawAnim` 217, `drawTintedAnim` 254 (tinted FX like loot beams), `drawIdleStill` 277, `RS.Assets` 294 |
| js/skills.js | 602 | `RS.SKILLS` data 27, XP curve/levels 222–300, skill effects 303–370, addXp 391, XP popups 420, level-up banners 466 |
| js/save.js | 515 | Versioned save (v8): defaults 60, migrate 209, load/save 300, stash API 317, loadout API 385, recordRaid 468 |
| js/crafting.js | 302 | Runecrafting bench recipes 17, `check` 177, `craft` 230 |
| js/audio.js | 738 | Synthesized WebAudio: unlock 117, volume 124–156, UI 158, spell sounds 222, hits/kills 358, abilities 465, loot/inventory 517, skills/harvest 576, crafting 606, ambient 628 |
| js/input.js | 330 | `Input`: key/mouse/touch binding 42, twin sticks, consumeInteract/Heal/Pack/Ability/Prayer 240–274, `wantFire` 276, `getMove` 285, `getAim` 305, `wantSprint` 324 |
| js/camera.js | 88 | `Camera`: snap 17, clampTo 27, addShake 34, kick 40, follow `update` 45 (uses `CFG.camera`), title drift 75; `zoom` field 14 (currently 1, not applied in main.js) |
| js/loot.js | 2351 | Loot tables/containers/inventory — see below |
| js/world.js | 935 | Raid world from the art pack — see below |
| js/player.js | 1053 | Player wizard — see below |
| js/raid.js | 81 | `Raid` session: timer, extraction progress `update` 28, `fail` 70 |
| js/combat.js | 3378 | Combat, enemies, projectiles, enemy art — see below |
| js/render.js | 1489 | Effects, zones, screen-space overlays — see below |
| js/ui.js | 1243 | DOM HUD, touch layout, minimap, screens — see below |
| js/lootui.js | 282 | Loot window / backpack DOM panel: openLoot 96, openBackpack 104, render 151 |
| js/pause.js | 113 | Raid pause menu |
| js/settings.js | 133 | Sound settings panel |
| js/home.js | 753 | Home Base screen: loadout 179, stash 315, detail sheet 375, crafting UI 464, skills tab 672 |
| js/main.js | 569 | Bootstrap/loop — see below |
| js/pwa-update.js | 110 | Deploy checker injected by sw.js (reloads when a new build is live, never mid-raid) |
| index.html | 465 | All DOM: screens `#title`, `#base`, `#hud`, `#pause-menu`, `#result`, `#loot-modal`, `#settings-modal`; HUD ids `#target-bar`, `#orb-*`, `#minimap`, `#spellbar`, `#hud-pack`; touch buttons `#btn-attack`, `#btn-interact`, `#btn-heal`, `#touch-spells` |
| css/style.css | ~3k | All styling; touch/landscape media queries around 1274–1700 and 2650–2900 (`#hud.ui-portrait` rules) |
| sw.js | 265 | Service worker + precache list (js files and art assets) |
| assets/art/ | — | `tiles/`, `props/` (+ `props/decals/`), `chars/`, `anims/` (sprite strips), `manifest.json` |

### js/main.js (569) — bootstrap, loop, screens
- `window.__game` debug handle 33; `setScreen` 35; `resize` 41 (canvas size, `RS.UI.updateLayout`).
- Flow: `goHome` 54, `goTitle` 66, `deploy` 79 (builds world, player at `world.spawn`, combat, loot), `finishRaid` 191.
- `updateRaid` 235; `renderTitle` 288; **`renderRaid` 306** = camera translate → `world.drawGround` → zones → particles → y-sorted scene (`world.beginScene`, `lootSys.collectDrawables`, `combat.collectEnemies`, player; sorted by `_sortY`) → `lootSys.drawBeams` → overlays → fog/fire glows/atmosphere/vignette → `RS.Render.drawHudOverlay`.
- `frame` 372 loop; `init` 452 (loads art via `RS.Assets.load()` ~561, then starts the loop).

### js/world.js (935) — raid world from art pack
- `World` 171, spawn from `RS.SPAWN` 182; tile queries 201–245; **collision** `isBlocked` 212 over `this.colliders`.
- Prop builders 260–353 (`_addProp`, `_addWall`, `_addPillar`, `_addTree`, `_addBoulder`, `_addFire`); **layout** `_buildProps` 378; floor patches 539; colliders 570.
- Ground pre-render: `_prerender` 575, `_paintGround` 588, `_paintScatter` 668 (decals), shadows 739, lights 763.
- Scene: `beginScene` 792, `drawProp` 807, `drawGround` 828; minimap image 843.

### js/combat.js (3378) — combat and enemies
- Geometry/line of sight 18–78; enemy spawn spots `findFreeSpot` 80.
- `Enemy` 141: promote to elite/champion 209, AI `update` 323; behaviours: patrol 410, skirmish orbit 437, heavy slam 481, chargers 586/`strike` 628, cultists 662; `castBolt` 768, `hit` 783, `die` 821.
- `Combat` 890; **enemy spawning** `_spawnEnemies` 931 (from `RS.ENEMY_POPULATION`); target 1007–1033; **hitsplats** 1035–1147.
- Projectiles `spawnProjectile` 1190; **damage** `_applyDamage` 1219; player attack `castPlayerAttack` 1251, `performMelee` 1290, weapon timers 1332; abilities 1355/`tryAbility` 1365; `updateProjectiles` 1492; `update` 1643.
- Drawing: telegraphs 1710, procedural enemy art 1788–2550 (wraith, skeleton, cultist, golem, lich), `drawProjectiles` 2571 (fireball art), `drawEffects` 2655 (impacts, lightning art), `osrsEnemyArt` 2853.
- **Art-pack enemies** 3132: `enemyArtStyle` 3135 (skeleton, goblin, zombie use pack strips; others fall back to procedural art), `drawArtEnemy` 3152; **health bars/nameplates** `osrsHealthPlate` 3223; `drawEnemyEntity` 3290; `collectEnemies` 3344 (y-sort), `drawEnemyOverlays` 3361.

### js/loot.js (2351) — loot, containers, pack
- Loot tables/rolls 49–138; glints 173; **loot beams** `drawLootBeams` 215 (uses `fx-lootbeam` strip ~235); loot labels 302; enemy drops `rollEnemyDrop` 371.
- Container placement `buildMapContainers` 385; harvest nodes `buildMapNodes` 524.
- Container art 636–1316 (`drawChestArt` 1215 and `drawShrineArt` 1283 use pack images); `RaidInventory` 1318 (28 slots, weight).
- `LootSystem` 1412: `update` 1427, interact/search 1479–1577, `_spawnDrop` 1553, harvest 1578, `onEnemyDeath` 1609, take/drop/use 1636–1780, heal 1742–1782, `extract` 1784, `lose` 1801.
- Drawing: `drawBeams` 1811, `collectDrawables` 1828, `drawEntity` 1851; overlays/minimap defined twice (1881/1927 and 2255/2313 — the later ones win); older procedural loot art 1958–2254.

### js/render.js (1489) — effects and overlays
- Fog/lantern 16–86, vignette 87, atmosphere 102; hit-stop 225; particles pool 240–533, `updateParticles` 534, `drawParticles` 606; floating text 435/452.
- Extraction zones `drawZones` 787; zone tags/off-screen pointers 965–1175; touch sticks drawing 1176; `drawHudOverlay` 1241; damage overlay 1351; fire glows 1428.

### js/ui.js (1243) — DOM HUD
- `init` 53, spell buttons 254, item menu 317; safe insets 349; **touch layout** `computeTouchLayout` 363, `applyTouchLayout` 489, `updateLayout` 544; HUD obstacle rects 579–631; `showScreen` 653; hints 675; `showResult` 718.
- `drawMinimap` 775; target bar `updateTarget` 857; spells 885; inventory grid 931/952; per-frame `updateHud` 1000.

### js/player.js (1053) — player wizard
- `Player` 8; heal/mana/prayer/damage 77–138; `playAnim` 139; movement/collision `update` 145; older implement art 302; **`draw` 912** draws the wizard from pack strips (`wizard-idle/walk-*/cast/melee/hit/death`) — the earlier `draw` at 467 and the older implement art 302 and 738–911 are overridden.


### Art pack contents (`assets/art/`)
- Tiles: `tiles/ground-mossy-grass`, `ground-dirt-path`, `ground-flagstone`.
- Props: ruin walls (long/corner/low), pillars (tall/short), trees (pine, pine-2, oak, dead), bush-round, grass-clump-tall, fern-clump, flower patches, rocks-mossy-boulders, campfire-stone-ring, brazier, treasure-chest-open, treasure-chest-loot-beams.
- Decals: `props/decals/decal-grass-tuft-01..12`, `decal-flowers-white-01..12`, `decal-flowers-mixed-01..12` (scattered on the ground).
- Characters: `chars/wizard-idle`, `skeleton-warrior-idle`, `skeleton-champion-idle`, `goblin-idle`, `zombie-idle`.
- Animation strips (`anims/`): wizard idle/walk (4 directions)/cast/melee/hit/death; skeleton-warrior, skeleton-champion, goblin, zombie walk (front/left/right)/attack/hit/death; FX `fx-fireball-loop`, `fx-fireball-impact`, `fx-lightning`, `fx-levelup`, `fx-lootbeam`.
- Keys and anchors are listed in `js/assets.js` `ASSET_LIST` (images) and the strip table (~76).

### Enemy kinds (`data.js` `RS.ENEMY_TYPES` 148)
skeleton (ranged shards), zombie, goblin, spider, raider (hostile scavenger) — melee chargers; wraith, cultist — ranged casters; golem, lich (mini-boss) — heavy telegraphed slams. Ranks/affixes: `RS.RANK_INFO` 251, `RS.CHAMPION_AFFIXES` 258. Starting packs: `RS.ENEMY_POPULATION` 268 (skeletons, goblins, zombies).

## Where to look for common tasks
- **Camera / zoom:** `js/camera.js` (follow, shake, `zoom`); camera applied in `main.js` `renderRaid` ~306 (`ctx.translate` by camera); camera numbers in `data.js` `CFG.camera`.
- **HUD (DOM):** `js/ui.js` (`updateHud`, target bar, orbs, spells, inventory) + ids in `index.html` + `css/style.css`. **Canvas HUD overlays** (sticks, zone pointers, damage flash): `render.js` `drawHudOverlay`.
- **Nameplates / health bars over enemies:** `combat.js` `osrsHealthPlate` ~3223 via `drawEnemyOverlays`; hitsplats ~1035; target bar `ui.js` `updateTarget` 857.
- **Loot beams / drops:** `loot.js` `drawLootBeams` 215, `LootSystem.drawBeams` 1811, called from `main.js` `renderRaid`; beam strip `fx-lootbeam` in `assets.js`.
- **Player spawn:** `data.js` `RS.SPAWN` 39 → `world.spawn` (world.js 182) → `main.js` `deploy` ~103. **Enemy spawn:** `combat.js` `_spawnEnemies` 931 + `data.js` `RS.ENEMY_POPULATION`. **Containers/nodes:** `loot.js` 385 / 524.
- **Enemies / sprites:** stats `data.js` `RS.ENEMY_TYPES`; AI and art `combat.js` (art-pack enemies 3132+, procedural 1788+); strips in `assets/art/anims/`, idles in `assets/art/chars/`.
- **Player sprite / animation:** `player.js` `draw` 912, `playAnim` 139.
- **Input / buttons:** `input.js` (binding, sticks, consume* actions); touch button placement `ui.js` `computeTouchLayout` 363; button elements in `index.html`.
- **Asset loading:** `assets.js` `ASSET_LIST` + `load()`; started in `main.js` `init`; add new files to `sw.js` precache.
- **World layout / props / collision:** `world.js` `_buildProps` 378, `_paintGround` 588, `isBlocked` 212.
- **Screens / raid flow / results:** `main.js` flow 54–223, `ui.js` `showScreen`/`showResult`, `home.js`.
- **Orientation / landscape:** `css/style.css` media queries; `ui.js` `computeTouchLayout` checks `W > H`; `main.js` `resize`.

## Codebase conventions
- `index.html` entry, `css/` styles, `js/` modules as mapped above. Restructure freely as the game grows, and keep this code map accurate when files or major functions move.
- Keep data (items, recipes, enemies, skills, maps) in data-driven tables so content is easy to add.

## Workflow rules
- **Do not run git commit, git push, or change branches.** The loop around you commits and publishes your work after an automated check (page loads in headless Chrome on desktop and iPhone sizes with zero console errors, all JS parses).
- Don't delete the work of earlier tasks unless you are replacing it with something better.
- Update README.md's feature list when you add something players would notice.

# Raidscape — guide for the coding agent

You are building **Raidscape**, a polished browser game. You own the code; make your own design and engineering decisions. This file is the vision and the quality bar. Each task you get names one feature to build or improve — build it completely and well, integrated with what already exists.

## The game
**OSRS look, Diablo play, Arc Raiders loop.**
- **OSRS look:** chunky, flat-shaded, low-detail medieval fantasy art in an earthy palette — greens, browns and stone greys. OSRS-style tiles (grass, dirt paths, stone dungeon floors, forge floors, rubble), simple props (chests, coffers, shrines, crates, barrels, barricades), stone-block walls with brick courses, moss and carved runes, and torches. The UI is brown/stone beveled panels with Georgia serif type and yellow/orange OSRS text: HP/prayer/mana orbs, a 28-slot inventory grid, skills tab, right-click/long-press item options, floating XP drops, hitsplats and a round stone minimap. Items read as fantasy gear — runes, staves, wands, orbs, tomes, swords, scimitars, axes, bows, armour, potions, ores and coins. No guns, bullets, ammo packs or firearm art anywhere.
- **Diablo play:** fast real-time action combat with aimed spells and melee swings, mana and cooldowns, and abilities on hotkeys (1–4) and round touch buttons. Weapon families are magic (wands, orbs, staves, tomes), melee (swords, scimitars, axes, maces) and ranged (bows). Packs of fantasy enemies (skeletons, zombies, goblins, spiders, scavengers, wraiths, cultists, golems), promoted elites and champions, and a mini-boss. Loot bursts out of enemies and containers with rarity colours and rolled affixes. Hits pop OSRS hitsplats (red damage splats, blue `0` splats on misses, stacked), small health bars over damaged enemies, a gold elite/champion nameplate, and a Diablo-style target bar at the top showing the target/hover enemy's name (coloured by rank/affix) and health.
- **Arc Raiders loop:** raid → loot → extract → bank/craft/upgrade. Loadout gear is at risk: die or time out and you lose everything you brought and found; extract and it all goes to the bank. The Camp (OSRS-style home base) holds the bank (stash, 28-slot pack feel), loadout, workbench and skills panel. Choosing what to risk bringing into a raid is a real decision.
- **RuneScape-style progression:** OSRS skills that level 1–99 on the classic XP curve — Attack, Strength, Defence, Hitpoints, Magic, Ranged, Scavenging, Gathering, Crafting, Smithing, Runecrafting and Agility. XP from doing the skill, level-up celebrations, and unlocks that matter (better loot rolls, new recipes, more HP, faster harvesting, new abilities, more stamina). Raid XP is kept even if you die.
- **Persistence:** everything (bank, skills, XP, unlocks, settings) saves to localStorage with a versioned save format that never crashes on old saves; legacy gun-era saves migrate to fantasy equivalents or reset safely.

## Platforms
- **iPhone Safari (primary) and Mac browsers.** Touch: twin-stick (left thumb moves, right thumb aims, big Attack button casts/attacks) plus big tap targets for interact/loot, heal, sprint and a pack button that opens the inventory. Desktop: WASD + mouse aim/click to cast or swing, keyboard shortcuts (1–4 abilities, E interact, H heal, P prayer, I pack, Shift sprint).
- Respect safe areas (notch / Dynamic Island / home indicator) with env(safe-area-inset-*). No page scrolling, zooming or text selection during play. Handle resize and orientation. Touch HUD compresses on phones (compact timer pill, orbs, slim target bar, small round minimap, spell buttons with cooldown rings, no permanent inventory panel).
- **Installable PWA:** manifest, icons (SVG/PNG), service worker for offline play. Keep the service worker cache-busting sane so new deploys show up.
- Runs smoothly (60 fps target) on a phone: fixed-timestep or delta-time game loop, pooled objects, pre-rendered world canvas, no per-frame garbage storms.

## Quality bar
- Must look **polished and professional** with one cohesive art direction: OSRS-style earthy medieval fantasy, flat-shaded chunky canvas art, stone/gold beveled UI panels, Georgia serif text. Procedural canvas art and inline SVG are great; no placeholder rectangles in the final look.
- **Never use OS emoji characters anywhere in the UI.** Use crisp monochrome SVG icons.
- Clean, readable UI: no overlapping or clipped elements at 375–430 px wide phones or at desktop sizes. Clear HUD (hitpoints, prayer, mana, raid timer, extraction direction, carried loot value, target bar, abilities with cooldowns).
- Game feel matters: hit feedback, hitsplats, particles, screen shake, hit-stop, sounds (WebAudio, synthesized — no external audio files needed), smooth camera.
- Zero console errors. The game must load and be playable from `index.html` with no build step. ES modules or plain scripts are both fine; no external CDNs required (vendoring a small library is OK).

## Codebase conventions
- `index.html` entry, `css/` styles, `js/` game code split into sensible modules (e.g. engine/loop, input, world/map, entities, combat, loot/items, inventory/stash, skills, crafting, ui, audio, save). Restructure freely as the game grows.
- Keep data (items, recipes, enemies, skills, maps) in data-driven tables so content is easy to add.
- Expose a small debug handle `window.__game` (state, current screen) — handy for automated checks.

## Workflow rules
- **Do not run git commit, git push, or change branches.** The loop around you commits and publishes your work after an automated check (page loads in headless Chrome on desktop and iPhone sizes with zero console errors, all JS parses).
- Don't delete the work of earlier tasks unless you are replacing it with something better.
- Update README.md's feature list when you add something players would notice.

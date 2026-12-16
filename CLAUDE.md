# Raidscape — guide for the coding agent

You are building **Raidscape**, a polished browser game. You own the code; make your own design and engineering decisions. This file is the vision and the quality bar. Each task you get names one feature to build or improve — build it completely and well, integrated with what already exists.

## The game
- **Extraction shooter core (think Arc Raiders, top-down 2D):** the player drops into a raid map, explores, loots containers and fallen enemies, fights AI enemies (machines/drones and hostile scavengers), and must reach an extraction zone before the raid timer ends. Die or time out and you lose everything you brought in and found. Extract and it all goes to your stash. Risk vs reward is the heart of it.
- **RuneScape-style progression:** skills that level up by doing them — at least Combat (or Ranged/Melee), Scavenging (looting), Mining/Salvaging (harvesting resource nodes in raids), Crafting, and Agility/Endurance are good candidates. Classic XP curve (fast early, slow later, level 1–99 feel), level-up celebrations, skill unlocks that matter (better loot rolls, new recipes, more HP, faster harvesting).
- **Home base between raids:** stash (grid or slot inventory), loadout selection, crafting bench that turns raid materials into weapons, armor, meds and upgrades, and a skills panel. Choosing what to risk bringing into a raid is a real decision.
- **Persistence:** everything (stash, skills, XP, unlocks, settings) saves to localStorage with a versioned save format that never crashes on old saves.

## Platforms
- **iPhone Safari (primary) and Mac browsers.** Touch: twin-stick (left thumb move, right thumb aim/fire) plus big tap targets for interact/loot/reload. Desktop: WASD + mouse aim/click to fire, keyboard shortcuts.
- Respect safe areas (notch / Dynamic Island / home indicator) with env(safe-area-inset-*). No page scrolling, zooming or text selection during play. Handle resize and orientation.
- **Installable PWA:** manifest, icons (SVG/PNG), service worker for offline play. Keep the service worker cache-busting sane so new deploys show up.
- Runs smoothly (60 fps target) on a phone: fixed-timestep or delta-time game loop, pooled objects, no per-frame garbage storms.

## Quality bar
- Must look **polished and professional** with one cohesive art direction (e.g. dark industrial sci-fi with a strong accent color). Procedural canvas art and inline SVG are great; no placeholder rectangles in the final look.
- **Never use OS emoji characters anywhere in the UI.** Use crisp monochrome SVG icons.
- Clean, readable UI: no overlapping or clipped elements at 375–430 px wide phones or at desktop sizes. Clear HUD (health, ammo, raid timer, extraction direction, carried loot value).
- Game feel matters: hit feedback, particles, screen shake, sounds (WebAudio, synthesized — no external audio files needed), smooth camera.
- Zero console errors. The game must load and be playable from `index.html` with no build step. ES modules or plain scripts are both fine; no external CDNs required (vendoring a small library is OK).

## Codebase conventions
- `index.html` entry, `css/` styles, `js/` game code split into sensible modules (e.g. engine/loop, input, world/map, entities, combat, loot/items, inventory/stash, skills, crafting, ui, audio, save). Restructure freely as the game grows.
- Keep data (items, recipes, enemies, skills, maps) in data-driven tables so content is easy to add.
- Expose a small debug handle `window.__game` (state, current screen) — handy for automated checks.

## Workflow rules
- **Do not run git commit, git push, or change branches.** The loop around you commits and publishes your work after an automated check (page loads in headless Chrome on desktop and iPhone sizes with zero console errors, all JS parses).
- Don't delete the work of earlier tasks unless you are replacing it with something better.
- Update README.md's feature list when you add something players would notice.

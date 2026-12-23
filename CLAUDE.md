# Raidscape project primer

This is a short orientation, not a task queue or automation policy. The current
assigned task and its explicit ownership scope control the work. Locate relevant
symbols in the actual source; do not load entire large files or rely on outdated
line numbers.

## Game and quality

Raidscape is a mobile-first, bright, colorful Old School RuneScape-inspired
fantasy RPG: Diablo-style real-time combat with an extraction loop. Enter a raid,
fight and explore, loot, extract, bank/craft/upgrade, then repeat. Gear and raid
loot are at risk; earned skill XP survives death. Preserve the existing rules,
progression, saves and controls unless a task explicitly changes them.

The world is real 3D (Three.js r149, using the vendored UMD global `THREE`).
Aim for readable, organic high-quality original art: lush natural terrain,
detailed models, clear hero and enemy silhouettes, smooth materials, sunlit
color and polished game feedback. Avoid blocky primitives and dark Diablo
visuals. The 2D canvas overlays the 3D world and provides a non-WebGL fallback.
Preserve the fallback, but validate visual improvements in actual 3D.

Phones are **landscape-only**; portrait intentionally shows a rotate-device
overlay. Primary mobile test viewport is 844 × 390 CSS pixels. Keep tap targets,
HUD, text, camera framing and the hero readable during actual play.

## Code map

- `index.html`, `css/style.css`: entry point, screens, responsive UI.
- `js/main.js`, `js/input.js`, `js/camera.js`: game loop, input, camera.
- `js/scene3d.js`, `js/render.js`, `js/assets.js`: Three.js renderer,
  effects, canvas fallback and asset references. Original GLBs and painted
  textures live under `assets/models/`; their generators are in
  `tools/blender/`.
- `js/world.js`, `js/regions.js`, `js/world_*.js`, `js/worldlife.js`,
  `js/wilderness.js`, `js/dungeons.js`: world, terrain, biomes and traversal.
- `js/combat.js`, `js/loot.js`, `js/lootvis.js`, `js/raid.js`,
  `js/raidevents.js`: combat, inventory, drops, raid and extraction.
- `js/ui.js`, `js/discovery.js`, `js/map_cartography.js`: HUD and maps.
- `js/save.js`, `js/items.js`, `js/skills.js`, `js/crafting.js`,
  `js/quests.js`, `js/gravestone.js`: progression, economy and persistence.
- `js/onboarding.js`, `js/audio.js`, `js/pwa-update.js`, `sw.js`:
  tutorial, audio and update behavior.

## Scoped work and verification

1. Use targeted searches and bounded reads; investigate a concrete hypothesis
   and reproduce the actual problem before changing behavior.
2. Edit only the files explicitly owned by the assignment, in its isolated
   worktree. Preserve unrelated features. Report dependencies outside scope
   instead of editing them.
3. Run focused regression checks against real behavior, including edge cases
   and unaffected paths. Check changed JavaScript syntax. For visual tasks,
   inspect actual 844 × 390 screenshots or game captures, not just source.
   Test title → base → raid when relevant. Do not invent passes or hide
   failures. Report a verified no-change audit if the issue is already fixed.
4. Provide reproducible commands, observed results, and evidence. Keep
   screenshots and temporary test artifacts in the designated evidence
   directory, outside tracked source unless explicitly requested.
5. The coding worker does not commit, push, merge, deploy, change branches,
   edit another task's worktree or automate external actions. Independent
   review and approved integration are separate responsibilities.

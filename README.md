# Raidscape

A top-down extraction-raider with RuneScape-style skills. Drop into a raid, loot what you can, fight off the drones and scavengers, and reach an extraction point before the timer runs out — or lose everything you carried in. Bank your haul at home base, level up skills by using them, and craft better gear for the next run.

**Play:** https://austinkc91.github.io/raidscape/ (works on iPhone and Mac; add to Home Screen to install)

## Features

- **Core raid loop** — tap **Deploy** to drop into Sector 07, a ruined industrial zone roughly 8 phone-screens wide. A 10-minute raid timer counts down in the HUD; reach an extraction zone before it hits zero.
- **Hand-built, seeded raid map** — five walled structures (Warehouse 04, Foundry, Ops // Control, Depot 02, Motor Pool) with doorways and interior cover, plus open yards scattered with shipping containers, wrecks, storage tanks, pipes, crates, barrels and hazard barriers. Walls and props collide with the player; map dressing re-rolls each raid.
- **Movement & aiming** — WASD / arrow keys to move and mouse to aim on desktop; twin-stick touch controls (left thumb moves, right thumb aims and fires) on iPhone, with ghost joystick guides. The operator is drawn procedurally with a walk cycle, rotating torso/rifle and footstep dust.
- **Gunplay** — you drop in with a Ranger AR: click/hold to fire toward the mouse (or push the right stick on touch), with glowing tracers, muzzle flash, recoil, sparks and screen shake. 24-round magazine with limited reserve ammo (96); reload with **R** on desktop or the round touch button. Auto-reloads on empty; reload progress shows in the HUD.
- **Enemies** — three hostile types defined in `RS.ENEMY_TYPES` (Patrol Drone: fast, orbits and fires quick bursts; Sentinel: slow armored walker whose ground slam is telegraphed by a growing danger ring; Scavenger: humanoid raider that fires bursts, ducks behind cover and falls back when hurt). Each is drawn procedurally and has patrol waypoints, a sight cone, hearing (gunfire draws them in), chase/attack, last-known-position search and lose-interest behavior. Health bars, hit flash/knockback/stagger, death explosions, and a loot-drop hook (`dropLoot` + `RS.Loot.rollEnemyDrop`) ready for the loot system.
- **Player health & KIA** — vitals bar in the HUD, red damage vignette, directional hit arc, hit markers and floating damage numbers. Taking fatal damage ends the raid as **Killed in Action** (carried gear lost); enemies also show as blips on the minimap (red when alerted).
- **Smooth follow camera** — look-ahead in the aim direction, clamped to the map edges, with a vision fog-of-war pool and filmic vignette.
- **Extraction zones** — three extraction gates: North Gate (A), East Quay (B) and South Gate (C). Each is marked on the minimap and HUD list with live distance and direction arrow; off-screen zones show pulsing edge arrows, and on-screen zones carry floating tags. Hold inside a zone for 3 seconds to extract (progress decays if you leave).
- **Raid outcomes** — extracting shows an **Extracted** summary; running out the timer shows **Missing in Action**; dying shows **Killed in Action**. All list time in raid, hostiles down, distance traveled, extraction point, time remaining and career totals, and offer Return to Base or Redeploy.
- **Raid timer HUD** — countdown with a drain bar that shifts to amber under 60 s and pulses red under 15 s.
- **Career save** — raids, extractions, MIA, KIA, total kills, total distance and best remaining time persist in `localStorage` under a versioned save that tolerates corrupt or older data (v1 saves migrate cleanly).
- **Synthesized audio** — WebAudio deploy thump, footsteps, rifle shots, reload clicks, impacts, explosions, sentinel charge/blast, hit/hurt stingers, extraction beeps, success/failure/KIA stingers and a low industrial ambience; no audio files needed. (Silent automatically in headless/automated browsers.)
- **Debug handle** — `window.__game` exposes `screen` (`title` / `raid` / `result`), `raid`, `player`, `world`, `camera`, `input`, `combat`, `lastOutcome` and `deploy()`.

## Development

- Plain HTML/CSS/JS, no build step. Open `index.html` through any static server.
- Code layout: `js/data.js` (tuning tables, weapons, enemy stats, buildings, zones, props), `js/world.js` (map generation, collision, pre-rendered art, minimap), `js/player.js`, `js/raid.js` (timer + extraction), `js/combat.js` (bullets, enemy AI, enemy art, telegraphs), `js/render.js` (zones, fog, particles, floating text, hit markers, HUD overlay), `js/ui.js` (DOM screens, vitals/ammo HUD, minimap), `js/input.js`, `js/camera.js`, `js/audio.js`, `js/save.js`, `js/main.js`.
- Built and continuously improved overnight by a local AI coding loop (DeepSeek V4.1 Flash on Apple silicon).

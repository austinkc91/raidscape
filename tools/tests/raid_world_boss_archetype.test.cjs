'use strict';
// Permanent behavioural regression: world-boss archetype correction.
//
// Exercises the REAL seeded production pipeline only: WorldLife.startRaid ->
// triggerEventNow -> Combat.spawnSpecialEnemy over a genuinely generated
// continent world. Verifies all three named world bosses keep their distinct
// archetypes (kind / title / rank / tier-4 loot / 130s window / map marker /
// no Save write), that meteor + cursed_zone remain working event controls,
// and that the run is seed-deterministic.
//
// The suite reads js/ relative to process.cwd() and uses only node builtins,
// so it runs identically from the repo root and from any copied tree.
// Prints RAID_WORLD_BOSS_REGRESSION_GREEN only when every check passes.

const fs = require('fs');
const vm = require('node:vm');

const ROOT = process.cwd();
const failures = [];
let checks = 0;
function ck(ok, msg) {
  checks++;
  if (!ok) failures.push(msg);
}
function eq(actual, expected, msg) {
  ck(Object.is(actual, expected),
    msg + ' (got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected) + ')');
}

// ------------------------------------------------------------- module sandbox
const noop = () => {};
const grad = () => ({ addColorStop: noop });
const labels = [];
const canvasStub = new Proxy({
  measureText: () => ({ width: 10 }),
  createLinearGradient: grad,
  createRadialGradient: grad,
  createPattern: () => null,
  fillText: (t, x, y) => labels.push({ t: String(t), x, y }),
}, {
  get: (o, k) => (k in o ? o[k] : noop),
  set: (o, k, v) => (o[k] = v, true),
});
const disk = new Map();
const ctx = vm.createContext({
  console,
  document: {
    getElementById: () => null,
    createElement: () => ({ getContext: () => canvasStub }),
    addEventListener: noop,
  },
  localStorage: {
    getItem: (k) => (disk.has(k) ? disk.get(k) : null),
    setItem: (k, v) => disk.set(k, v),
    removeItem: (k) => disk.delete(k),
  },
  performance: { now: () => 0 },
  setTimeout: noop,
  clearTimeout: noop,
});
ctx.window = ctx;

const MODULES = [
  'utils', 'data', 'regions', 'items', 'equipment', 'skills', 'save', 'loot',
  'world_mountains', 'world_density', 'world_biomes', 'world_risk_layout',
  'world_pois', 'world_villages', 'world_roads', 'world_dungeon_approaches',
  'world_waterways', 'world_cities', 'world', 'world_continent_data',
  'continent_progression', 'world_continent_profiles', 'continent_landmarks',
  'world_continent_runtime', 'player', 'raid', 'affixes', 'combat', 'worldlife',
];
for (const f of MODULES) {
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f + '.js', 'utf8'), ctx, { filename: f + '.js' });
}
const R = ctx.RS;
R.Audio = new Proxy({}, { get: () => noop });
R.Render = new Proxy({}, { get: () => noop });
R.UI = {};
R.Save.resetSave();

// ------------------------------------------------------- real seeded world
// Continent profile generates fast (sub-second) and supports the full event
// pipeline; the legacy isle world is deliberately NOT used here.
const region = R.Regions.get('verdant');
const world = R.World.generate(424, region);
ck(!!world && world.region && world.region.id === 'verdant', 'verdant world generated');
ck(!!world.continentProfile, 'world uses the continent profile pipeline');

const BOSSES = [
  { name: 'Frostbound Colossus', kind: 'golem' },
  { name: 'Blighted Forest Titan', kind: 'elder_treant' },
  { name: 'Ashen Dreadknight', kind: 'cultist' },
];

function freshRig(seed) {
  const player = new R.Player(world.spawn.x, world.spawn.y, { gearDefs: { weapon: 'wand' } });
  const raid = new R.Raid(region);
  const lootSys = new R.LootSystem(world, player, raid, null, { weaponId: 'wand' });
  const combat = Object.assign(Object.create(R.Combat.prototype), {
    world: world, player: player, raid: raid,
    rng: R.U.mulberry32(seed + 77), enemies: [],
  });
  return { player: player, raid: raid, lootSys: lootSys, combat: combat };
}

// One seeded raid: startRaid -> triggerEventNow -> map overlay. Returns the
// active event (or null) plus proof that nothing touched the save.
function runSeededEvent(seed) {
  const rig = freshRig(seed);
  const saveBefore = JSON.stringify(R.Save.data);
  labels.length = 0;
  R.WorldLife.startRaid({
    world: world, player: rig.player, combat: rig.combat,
    lootSys: rig.lootSys, raid: rig.raid, seed: seed,
  });
  R.WorldLife.triggerEventNow();
  const ev = R.WorldLife.getActiveEvent();
  let marker = null;
  if (ev && ev.type === 'world_boss') {
    // labels is a shared buffer cleared per run: snapshot the tag now.
    R.WorldLife.drawMapOverlay(canvasStub, 0, 0, 0.01, 1, true);
    marker = labels.find((q) => q.t.indexOf(ev.title) !== -1) || null;
  }
  const noSave = JSON.stringify(R.Save.data) === saveBefore;
  R.WorldLife.stopRaid();
  return { ev: ev, noSave: noSave, combat: rig.combat, marker: marker };
}

function signature(ev) {
  return JSON.stringify({
    type: ev.type, title: ev.title || null,
    kind: ev.boss ? ev.boss.kind : null,
    x: ev.x, y: ev.y, duration: ev.duration,
  });
}

// ------------------------------------------------- seeded scan for coverage
const MAX_SEED = 80;
const bosses = new Map();     // title -> { ev, noSave, combat, seed }
const controls = new Set();   // non-boss event types seen
const runErrors = [];
const runLog = [];            // full event sequence for determinism proof

function scan() {
  const seen = new Map();
  const log = [];
  for (let seed = 1; seed <= MAX_SEED; seed++) {
    let out = null;
    try {
      out = runSeededEvent(seed);
    } catch (err) {
      runErrors.push({ seed: seed, error: String(err && err.message || err) });
      continue;
    } finally {
      // stopRaid already ran inside runSeededEvent on the happy path.
    }
    const ev = out && out.ev;
    if (!ev) continue;
    log.push({ seed: seed, sig: signature(ev) });
    if (ev.type === 'world_boss' && !seen.has(ev.title)) {
      seen.set(ev.title, { ev: ev, noSave: out.noSave, combat: out.combat, marker: out.marker, seed: seed });
    } else if (ev.type !== 'world_boss') {
      seen.set('ctrl:' + ev.type, true);
    }
    if (seen.size >= 6 && log.length >= 5) break; // 3 bosses + 2 controls + slack
  }
  return { seen: seen, log: log };
}

const first = scan();
for (const [k, v] of first.seen) {
  if (k.startsWith('ctrl:')) controls.add(k.slice(5));
  else bosses.set(k, v);
}
const second = scan();

ck(runErrors.length === 0, 'no seeded raid raised (errors: ' + JSON.stringify(runErrors.slice(0, 3)) + ')');
ck(JSON.stringify(first.log) === JSON.stringify(second.log),
  'seeded event sequence is deterministic across replays');

// ------------------------------------------------- per-boss archetype checks
for (const spec of BOSSES) {
  const got = bosses.get(spec.name);
  ck(!!got, 'world boss appeared in seeded scan: ' + spec.name);
  if (!got) continue;
  const ev = got.ev;
  const b = ev.boss;
  ck(!!b, spec.name + ' event carries a real boss actor');
  if (!b) continue;
  // Distinct archetype: the corrected kind, never a generic fallback.
  eq(b.kind, spec.kind, spec.name + ' keeps archetype kind');
  ck(b.kind !== 'treant', spec.name + ' is not the generic treant archetype');
  // Identity + presentation.
  eq(b.displayName(), spec.name, spec.name + ' display name');
  eq(b.customName, spec.name, spec.name + ' custom name');
  eq(ev.title, spec.name, spec.name + ' event title');
  // Rank boss, tier-4 loot, untouched full-health hp after hpMul.
  eq(b.rank, 'boss', spec.name + ' rank');
  eq(b.lootTier, 4, spec.name + ' loot tier');
  ck(b.hp > 0 && Object.is(b.hp, b.maxHp), spec.name + ' spawns at full boosted health');
  // The correction itself: genuine world-boss flag on the real actor.
  ck(Object.is(b.isWorldBoss, true), spec.name + ' is flagged isWorldBoss');
  // 130s window and arena radius.
  eq(ev.duration, 130, spec.name + ' event duration');
  eq(ev.radius, 120, spec.name + ' event radius');
  // Actor really spawned through Combat at the event coordinates.
  ck(Array.isArray(got.combat.enemies) && got.combat.enemies.length === 1 &&
    got.combat.enemies[0] === b, spec.name + ' spawned through Combat.spawnSpecialEnemy');
  eq(b.x, ev.x, spec.name + ' boss x matches event spot');
  eq(b.y, ev.y, spec.name + ' boss y matches event spot');
  // Full-map marker: skull tag at the event's map coordinates (s = 0.01).
  const tagged = got.marker;
  ck(!!tagged, spec.name + ' tagged on the full map');
  if (tagged) {
    ck(Math.abs(tagged.x - ev.x * 0.01) < 0.01 && Math.abs(tagged.y - (ev.y * 0.01 - 14)) < 0.01,
      spec.name + ' map marker sits at the event coordinates');
  }
  // Read-only raid: no Save mutation anywhere in the cycle.
  ck(got.noSave, spec.name + ' raid wrote nothing to Save');
}

// ------------------------------------------------------- control event checks
ck(controls.has('meteor'), 'meteor event control still fires');
ck(controls.has('cursed_zone'), 'cursed_zone event control still fires');
ck(bosses.size === 3, 'exactly the three named bosses observed (got ' +
  JSON.stringify([...bosses.keys()]) + ')');

// ------------------------------------------------------------------- verdict
if (failures.length === 0) {
  console.log('RAID_WORLD_BOSS_REGRESSION_GREEN', checks);
} else {
  console.log('RAID_WORLD_BOSS_REGRESSION_RED', failures.length,
    JSON.stringify(failures.slice(0, 8)));
  process.exitCode = 1;
}
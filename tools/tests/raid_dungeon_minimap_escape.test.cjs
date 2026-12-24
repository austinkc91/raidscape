'use strict';
// Permanent native behavioral regression: dungeon minimap escape-route clarity
// (established by dependency 31dungeon-escape-minimap-clarity).
//
// Executes ACTUAL production JS only: real modules from js/ loaded in a bare
// VM context (real Save storage round-trip, real World/DungeonWorld, real
// Combat boss-death unseal path, real Loot portal containers) plus the real
// drawDungeonMinimap function sliced verbatim from js/ui.js. The 2D context is
// a recording harness; Audio/Render/UI shims stand in for browser-only
// peripherals, never for the consumers under test. No gameplay source edits,
// no private paths, no fixtures outside js/.
//
// Invariants (independent of any single implementation detail):
//  1. Floor 1 south gate: gold ring at the real exit point, truthful
//     "GALLERY · EXIT" tag, no green hidden-exit ring.
//  2. Sealed bottom floor: gold ring at the REAL stairs-up point, truthful
//     "UP" tag, and NO green ring at the sealed hidden exit.
//  3. Real native boss death (Enemy.die through the real Combat callback):
//     world.bossSlain, hiddenExit unsealed, real portal container unsealed,
//     and the kill persisted through the real Save into localStorage and
//     back via Save.load(). The minimap then prioritizes the unsealed hidden
//     exit with a green ring at its exact true point, labels it ESCAPE (never
//     a generic EXIT), and a too-wide room-prefixed tag falls back to a bare
//     legible "ESCAPE".
//
// Mutations of the escape-point selection or the route label in js/ui.js must
// fail this suite on real behavior, never on import/syntax errors.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test, after } = require('node:test');

const MARKER = 'RAID_DUNGEON_MINIMAP_REGRESSION_GREEN';
const ROOT = path.resolve(__dirname, '..', '..');
const readJs = (f) => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');

// ---------------------------------------------------------------- environment
const storage = new Map();
const measureStub = new Proxy(
  { measureText: () => ({ width: 10 }), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), createPattern: () => null },
  { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => ((o[k] = v), true) }
);
const ctx = vm.createContext({
  console,
  document: { getElementById: () => null, createElement: () => ({ getContext: () => measureStub }) },
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  },
  performance: { now: () => 0 },
  setTimeout: () => {},
});
ctx.window = ctx;

// Actual production modules, real dependency order.
for (const f of ['utils', 'items', 'data', 'regions', 'dungeons', 'world', 'equipment', 'skills', 'save', 'player', 'loot', 'combat', 'affixes', 'bosses', 'raid']) {
  vm.runInContext(readJs(f + '.js'), ctx, { filename: f + '.js' });
}
vm.runInContext('Math.random=()=>.37', ctx);
const R = ctx.RS;
assert.ok(R && R.Dungeons && R.World && R.Combat && R.Save && R.Enemy && R.LootSystem, 'actual production modules registered');

// Browser-only peripherals (not the consumers under test): audio, render FX,
// HUD hint channel. Every other module stays real.
const cues = [];
R.Audio = new Proxy({}, { get: () => () => {} });
R.Render = new Proxy({ spawnFloat: (s) => cues.push(String(s)) }, { get: (o, k) => o[k] || (() => {}) });
R.UI = { showHint: (s) => cues.push(String(s)) };

// ------------------------------------------------- real minimap draw function
const uiSrc = readJs('ui.js');
const a = uiSrc.indexOf('function drawDungeonMinimap(');
const z = uiSrc.indexOf('\n  function drawMinimap(', a);
assert.ok(a >= 0 && z > a, 'actual drawDungeonMinimap located in js/ui.js');
const draw = vm.runInContext(
  '(function(){const RS=window.RS,U=RS.U,TAU=U.TAU,MM_SIZE=160,MM_S=160/3200,MM_Y0=19.2;' +
    uiSrc.slice(a, z) + ';return drawDungeonMinimap;})()',
  ctx,
  { filename: 'actual-js/ui.js-dungeon-minimap' }
);
assert.equal(typeof draw, 'function');

// ------------------------------------------------------------- real fixtures
function overworld(regionId) {
  return Object.assign(Object.create(R.World.prototype), {
    w: 24000, h: 16000, spawn: { x: 12000, y: 8000 },
    region: R.Regions.get(regionId), continentProfile: {},
    colliders: [], _grid: [], dangerZones: [], campfires: [],
  });
}
function dungeon(id, floor, seed) {
  const def = R.Dungeons.list.find((d) => d.id === id);
  assert.ok(def, 'real dungeon def exists: ' + id);
  const w = R.Dungeons.createWorld(def, overworld('isle'), seed, floor);
  assert.ok(w && w.isDungeon, 'real DungeonWorld built');
  return w;
}

// Recording 2D context: captures arcs/fills/strokes/text exactly as the real
// minimap emits them (same command surface ui.js uses).
function record(labelWidth) {
  const rec = { rows: [], strokes: [], fills: [] };
  const c = new Proxy(
    {
      measureText: () => ({ width: labelWidth || 10 }),
      arc: (x, y, r) => { rec.pa = { x, y, r }; },
      beginPath: () => { rec.pa = null; },
      stroke() { if (rec.pa) rec.strokes.push({ ...rec.pa, color: c.strokeStyle }); },
      fill() { if (rec.pa) rec.fills.push({ ...rec.pa, color: c.fillStyle }); },
      fillText: (txt, x, y) => rec.rows.push({ txt: String(txt), x, y }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
    },
    { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => ((o[k] = v), true) }
  );
  return { c, rec };
}
const PLAYER = { x: 1200, y: 980, angle: -Math.PI / 2 }; // gallery floor point
function drawMinimap(w, labelWidth) {
  const { c, rec } = record(labelWidth);
  assert.equal(w.roomAt(PLAYER.x, PLAYER.y)?.id, 'gallery', 'player stands in the real gallery room');
  draw(c, PLAYER, w, null, 844, 390, 1, null, null);
  return rec;
}
function atPoint(w, s, pt) {
  return Math.hypot(s.x - (w.minimapX0 + pt.x * w.minimapS), s.y - (w.minimapY0 + pt.y * w.minimapS)) < 0.1;
}
function ringAt(w, rec, pt, color) {
  return [...rec.strokes, ...rec.fills].some((s) => atPoint(w, s, pt) && s.color === color);
}
function bottomTag(rec, re) {
  return rec.rows.some((r) => r.y > 140 && re.test(r.txt));
}

// --------------------------------------------------------------- the suite
test('CONTROL floor 1: gold ring at the real south exit, truthful GALLERY · EXIT, no green ring', () => {
  const w = dungeon('spider_den', 1, 424);
  assert.ok(w.exit && !w.hiddenExit && !w.stairsUp, 'floor 1 has the ordinary gate only');
  const rec = drawMinimap(w);
  assert.ok(ringAt(w, rec, w.exit, '#ffd166'), 'gold escape ring drawn at the real exit point');
  assert.ok(bottomTag(rec, /GALLERY.*EXIT/i), 'bottom tag truthfully names the gallery exit');
  assert.ok(!ringAt(w, rec, w.exit, '#6dffb3'), 'no green hidden-exit ring on floor 1');
});

for (const seed of [424, 425]) {
  test('CONTROL sealed bottom floor ' + seed + ': gold ring at real stairs up, UP tag, no green ring at sealed portal', () => {
    const w = dungeon('spider_den', 2, seed);
    assert.ok(w.isBottomFloor && w.stairsUp && w.hiddenExit && w.hiddenExit.sealed, 'sealed bottom-floor state');
    const rec = drawMinimap(w);
    assert.ok(ringAt(w, rec, w.stairsUp, '#ffd166'), 'gold marker at the real stairs-up point');
    assert.ok(bottomTag(rec, /GALLERY.*(?:STAIRS UP|UP)/i), 'truthful UP tag while sealed');
    assert.ok(!ringAt(w, rec, w.hiddenExit, '#6dffb3'), 'no green ring while the hidden exit is sealed');
  });

  test('seed ' + seed + ': native boss death unseals via real Combat+Save, minimap prioritizes the true hidden exit', () => {
    const w = dungeon('spider_den', 2, seed);
    // Real enemy + real Combat death callback path (no synthetic unseal).
    const boss = new R.Enemy(w.def.boss, w.sanctumCamp.x, w.sanctumCamp.y, () => 0.5, w, null, null, null);
    const co = { world: w, player: { alive: true }, kills: 0, onKill() {}, enemies: [boss], onEnemyDeath() {} };
    boss.die(co, 0);

    // Real world-state effect.
    assert.ok(w.bossSlain && w.hiddenExit && !w.hiddenExit.sealed, 'native death unsealed the hidden exit');
    const portal = w.containers.find((x) => x.portalKind === 'hidden_exit');
    assert.ok(portal && !portal.sealed && !portal.locked, 'real loot portal container unsealed');

    // Real Save round-trip: kill persisted to localStorage and reloaded.
    const raw = storage.get('raidscape.save');
    assert.ok(raw, 'real Save wrote to storage');
    const persisted = JSON.parse(raw);
    assert.ok((persisted.bossLog && persisted.bossLog[boss.kind] && persisted.bossLog[boss.kind].kills) >= 1,
      'real Save recorded the boss kill');
    R.Save.load();
    const reloaded = R.Save.getBossLog()[boss.kind];
    assert.ok(reloaded && reloaded.kills >= 1, 'boss kill survives a real Save reload');

    // Minimap behavior on the unsealed floor.
    const rec = drawMinimap(w);
    assert.ok(ringAt(w, rec, w.hiddenExit, '#6dffb3'), 'green ring at the exact real hidden-exit point');
    assert.ok(bottomTag(rec, /GALLERY.*(?:ESCAPE|HIDDEN EXIT)/i), 'bottom tag names the escape');
    assert.ok(!bottomTag(rec, /GALLERY\s*·\s*EXIT\s*$/i), 'no generic EXIT label on the unsealed floor');

    // Wide measured tag must fall back to a legible bare ESCAPE (real chord-fit logic).
    const wide = drawMinimap(w, 200);
    assert.ok(bottomTag(wide, /^ESCAPE$/i), 'wide tag falls back to bare ESCAPE');
    assert.ok(!bottomTag(wide, /GALLERY/i), 'fallback drops the room prefix instead of clipping');
  });
}

after(() => { console.log(MARKER); });
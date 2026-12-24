'use strict';
/*
 * 31test-loot-area-conservation — permanent behavioral regression suite.
 * Real production modules in a VM (loot.js + real combat.js CombatUtil LOS).
 *
 * Positive: one explicit interaction on a fresh openable area opens every
 * genuinely eligible closed drop pile (fresh3 open/closed area), Scavenging
 * XP is granted exactly once per source, and searching never auto-transfers.
 * Negatives: range, LOS wall, stale/other-world source and dead-player takes
 * are all denied; duplicate / partial / full / aggregated takes conserve item
 * identity and counts exactly; full-pack take fails closed; reopened and
 * already-completed sources never re-award.
 *
 * Mutations this suite must reject (independent, behavior-level):
 *  - _areaDropEligible out-of-range returning true  (range deny + list)
 *  - takeFromAreaDrop returning 999 instead of the real transfer (conservation)
 */
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = process.cwd();
console.log('ACTUAL CURRENT ROOT', fs.realpathSync(ROOT),
  'loot.js SHA256', crypto.createHash('sha256').update(fs.readFileSync(ROOT + '/js/loot.js')).digest('hex'));

let checks = 0, failures = 0;
function ok(cond, name) {
  checks++;
  if (cond) { console.log('ok  ' + name); return true; }
  failures++; console.log('FAIL ' + name); return false;
}
function eq(a, b, name) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  checks++;
  if (ja === jb) { console.log('ok  ' + name); return true; }
  failures++; console.log('FAIL ' + name + '  expected ' + jb + '  got ' + ja); return false;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2D79F5 | 0);
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeEl(id) {
  const _listeners = {};
  const el = {
    id: id, _cls: new Set(), innerHTML: '', textContent: '', scrollTop: 0, style: {},
    dispatch: function (type, ev) { (_listeners[type] || []).forEach(function (fn) { fn(ev || {}); }); },
    classList: {
      add: function (c) { el._cls.add(c); }, remove: function (c) { el._cls.delete(c); },
      contains: function (c) { return el._cls.has(c); },
      toggle: function (c, f) { if (f === undefined) f = !el._cls.has(c); f ? el._cls.add(c) : el._cls.delete(c); }
    },
    addEventListener: function (t, fn) { (_listeners[t] = _listeners[t] || []).push(fn); },
    removeEventListener: function () {},
    querySelectorAll: function () { return []; },
    querySelector: function (sel) { return makeEl('q:' + sel); },
    setAttribute: function () {},
    getBoundingClientRect: function () { return { left: 0, top: 0, width: 100, height: 40 }; },
    setPointerCapture: function () {}, click: function () {}
  };
  return el;
}
const store = new Map();
const els = new Map();
const documentStub = {
  getElementById: function (id) { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); },
  addEventListener: function () {}, createElement: function () { return makeEl('tmp'); }
};
const sandbox = {
  console: console,
  localStorage: {
    getItem: function (k) { return store.has(k) ? store.get(k) : null; },
    setItem: function (k, v) { store.set(k, String(v)); },
    removeItem: function (k) { store.delete(k); }
  },
  document: documentStub,
  navigator: { userAgent: 'vm-test', maxTouchPoints: 0 },
  performance: { now: function () { return Date.now(); } },
  requestAnimationFrame: function () { return 0; }, cancelAnimationFrame: function () {},
  setTimeout: function () { return 0; }, clearTimeout: function () {},
  setInterval: function () { return 0; }, clearInterval: function () {}
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.addEventListener = function () {}; sandbox.removeEventListener = function () {};
sandbox.matchMedia = function () { return { matches: false, addEventListener: function () {} }; };
vm.createContext(sandbox);
sandbox.__mulberry = mulberry32;
vm.runInContext('Math.random = __mulberry(0x10C7A);', sandbox);
function load(rel) { vm.runInContext(fs.readFileSync(ROOT + '/' + rel, 'utf8'), sandbox, { filename: rel }); }
load('js/utils.js'); load('js/data.js'); load('js/items.js'); load('js/save.js');
load('js/skills.js'); load('js/loot.js'); load('js/combat.js'); load('js/lootui.js');
const RS = sandbox.RS;
ok(!!RS && !!RS.LootSystem && !!RS.CombatUtil && typeof RS.CombatUtil.losClear === 'function',
  'real modules loaded incl. production CombatUtil LOS');
if (failures) { console.log('RAID_LOOT_AREA_REGRESSION_RED', checks, failures); process.exitCode = 1; }
RS.LootUI.init();
function envProxy() {
  return new Proxy({}, { get: function () { return function () { return 0; }; } });
}
RS.Audio = envProxy(); RS.Render = envProxy(); RS.Juice = envProxy();

function makeWorld() {
  return {
    w: 2400, h: 2400, containers: [], nodes: [], breakables: [], props: [], colliders: [],
    zones: [], spawn: { x: 1200, y: 1200 },
    tileAt: function () { return 0; }, isBlocked: function () { return false; }
  };
}
const NO_INPUT = { consumeInteract: function () { return false; }, consumeHeal: function () { return false; }, consumePack: function () { return false; } };
function oneShotInput() {
  let fired = false;
  return {
    consumeInteract: function () { if (fired) return false; fired = true; return true; },
    consumeHeal: function () { return false; }, consumePack: function () { return false; }
  };
}
function runUpdate(loot, seconds) {
  const n = Math.ceil(seconds / 0.05);
  for (let i = 0; i < n; i++) loot.update(0.05, NO_INPUT);
}
function srcCounts(c) {
  const m = {}; (c.items || []).forEach(function (st) { m[st.id] = (m[st.id] || 0) + st.count; }); return m;
}
function invCounts(loot) {
  const m = {}; loot.inv.items.forEach(function (st) { m[st.id] = (m[st.id] || 0) + st.count; }); return m;
}
function totalAcross(loot, piles) {
  const m = {};
  piles.forEach(function (c) { srcCounts(c); const s = srcCounts(c); Object.keys(s).forEach(function (k) { m[k] = (m[k] || 0) + s[k]; }); });
  const inv = invCounts(loot); Object.keys(inv).forEach(function (k) { m[k] = (m[k] || 0) + inv[k]; });
  return m;
}

// ---------------------------------------------------------------- calibration
// Measure genuine per-tier Scavenging XP on a quiet fresh world so the batch
// expectation is derived from real native grants, not a hardcoded constant.
const calWorld = makeWorld();
const calPlayer = { x: 2000, y: 2050, alive: true, angle: 0, applyGearDefs: function () {} };
const calLoot = new RS.LootSystem(calWorld, calPlayer, null, null, {});
function calSearch(x, y, tier, noXp) {
  const xp0 = RS.Skills.xp('scavenging');
  calLoot._spawnDrop(x, y, [{ id: 'coins', count: 1 }], tier, 'CAL', !!noXp);
  calLoot.update(0.05, oneShotInput());
  runUpdate(calLoot, 5);
  return RS.Skills.xp('scavenging') - xp0;
}
const xpTier2 = calSearch(2000, 2000, 2, false);
const xpTier1 = calSearch(2050, 2000, 1, false);
const xpOwnDrop = calSearch(2000, 2100, 1, true);
ok(xpTier2 > 0 && xpTier1 > 0, 'calibration: real per-tier search XP is positive');
eq(xpOwnDrop, 0, 'calibration: player-dropped pile grants no repeatable XP');

// ------------------------------------------------------------ fresh3 area
const world = makeWorld();
const player = { x: 1200, y: 1200, alive: true, angle: 0, applyGearDefs: function () {} };
const loot = new RS.LootSystem(world, player, null, null, {});
const lootCalls = [], lootedCalls = [];
loot.onLoot = function (kind) { lootCalls.push(kind); };
loot.onContainerLooted = function () { lootedCalls.push(1); };

const A = loot._spawnDrop(1250, 1200, [{ id: 'coins', count: 10 }], 2, 'AREA RED'); A.id = 'A';
const B = loot._spawnDrop(1130, 1270, [{ id: 'tele_haven', count: 1 }, { id: 'coins', count: 7 }], 1, 'AREA BLUE'); B.id = 'B';
const C = loot._spawnDrop(1270, 1140, [{ id: 'key', count: 2 }], 1, 'AREA GREEN'); C.id = 'C';
const FAR = loot._spawnDrop(1600, 1200, [{ id: 'coins', count: 12 }], 1, 'AREA FAR'); FAR.id = 'FAR'; FAR.state = 'opened';
const WALL = loot._spawnDrop(1200, 1060, [{ id: 'coins', count: 8 }], 1, 'AREA WALL'); WALL.id = 'WALL'; WALL.state = 'opened';
world.colliders.push({ x: 1200, y: 1130, r: 25 }); // genuine wall between player and WALL

// Real CombatUtil LOS is what the area gates reuse — prove the geometry.
ok(RS.CombatUtil.losClear(world, player.x, player.y, A.x, A.y) &&
   RS.CombatUtil.losClear(world, player.x, player.y, B.x, B.y) &&
   RS.CombatUtil.losClear(world, player.x, player.y, C.x, C.y),
  'production LOS: fresh3 area is sight-clear');
ok(!RS.CombatUtil.losClear(world, player.x, player.y, WALL.x, WALL.y),
  'production LOS: wall collider blocks the WALL pile');

const initialTotals = totalAcross(loot, [A, B, C, FAR, WALL]);
const invBefore = JSON.stringify(loot.inv.items);
const xp0 = RS.Skills.xp('scavenging');

// ONE explicit interaction on the opened-capable area: native timed search on
// the reachable pile, then the area batch completes every other eligible
// closed pile through the same native path.
loot.update(0.05, oneShotInput());
runUpdate(loot, 12);
eq([A.state, B.state, C.state], ['opened', 'opened', 'opened'],
  'fresh3: one interaction opens all three eligible closed area piles');
eq(RS.Skills.xp('scavenging') - xp0, xpTier2 + 2 * xpTier1,
  'XP once: batch grants exactly one per-source Scavenging grant');
eq(JSON.stringify(loot.inv.items), invBefore, 'no auto-transfer on any search');
eq(lootedCalls.length, 3, 'exactly one looted callback per genuine source');
eq(lootCalls.filter(function (k) { return k === 'search'; }).length, 3, 'exactly one search callback per source');

// Reopen must never re-search, re-award or re-transfer.
loot.update(0.05, oneShotInput());
runUpdate(loot, 6);
eq(RS.Skills.xp('scavenging'), xp0 + xpTier2 + 2 * xpTier1, 'reopen: no repeat XP');
eq(JSON.stringify(loot.inv.items), invBefore, 'reopen: no auto-transfer');
eq(lootedCalls.length, 3, 'reopen: no repeat looted callback');

// Aggregation list: only genuinely eligible opened piles (range + LOS deny).
eq(loot.nearbyAreaDrops().map(function (c) { return c.id; }).sort(), ['A', 'B', 'C'],
  'nearbyAreaDrops excludes out-of-range FAR and through-wall WALL');

// ------------------------------------------------------------- take denies
eq(loot.takeFromAreaDrop(FAR, 0), 0, 'range deny: out-of-range opened pile take returns 0');
eq(srcCounts(FAR), { coins: 12 }, 'range deny: FAR source untouched');
eq(loot.takeFromAreaDrop(WALL, 0), 0, 'LOS deny: through-wall opened pile take returns 0');
eq(srcCounts(WALL), { coins: 8 }, 'LOS deny: WALL source untouched');

player.alive = false;
eq(loot.takeFromAreaDrop(B, 0), 0, 'alive deny: dead player take returns 0');
eq(loot.nearbyAreaDrops().length, 0, 'alive deny: dead player sees no area list');
player.alive = true;

const bIdx = world.containers.indexOf(B);
world.containers.splice(bIdx, 1); // stale / swapped-world source
eq(loot.takeFromAreaDrop(B, 0), 0, 'world deny: stale source removed from world take returns 0');
eq(srcCounts(B), { tele_haven: 1, coins: 7 }, 'world deny: stale source untouched');
world.containers.splice(bIdx, 0, B);

const CLOSED_DENY = loot._spawnDrop(1160, 1160, [{ id: 'coins', count: 5 }], 1, 'AREA CLOSED'); CLOSED_DENY.id = 'CLOSED';
eq(loot.takeFromAreaDrop(CLOSED_DENY, 0), 0, 'closed deny: unsearched pile take returns 0');
eq(CLOSED_DENY.state, 'closed', 'closed deny: pile remains closed');

// ------------------------------------------------- duplicate/partial/full
const gotA = loot.takeFromAreaDrop(A, 0);
eq(gotA, 10, 'exact take: returns the real stack count, not a sentinel');
eq(loot.takeFromAreaDrop(A, 0), 0, 'duplicate take: emptied pile yields 0 again');
eq(A.state, 'empty', 'duplicate take: emptied source marked empty');
eq(invCounts(loot).coins, 10, 'partial: inventory coins exactly 10 after single take');
eq(srcCounts(B), { tele_haven: 1, coins: 7 }, 'duplicate take: other source untouched');

const gotB1 = loot.takeFromAreaDrop(B, 0);
eq(gotB1, 1, 'partial take: first stack transfers whole (teleport tab)');
eq(srcCounts(B), { coins: 7 }, 'partial take: remaining stack preserved in source');
const gotB2 = loot.takeFromAreaDrop(B, 0);
eq(gotB2, 7, 'partial take: second stack transfers whole');

const gotC = loot.takeAllFromAreaDrop(C);
eq(gotC, 2, 'full take: takeAllFromAreaDrop transfers every unit');
eq(C.state, 'empty', 'full take: source emptied');
eq(loot.takeAllFromAreaDrop(C), 0, 'full take: repeat takeAll yields 0');
eq(invCounts(loot).key, 2, 'full take: keys conserved in pack');

// Aggregated batch take over an explicit list conserves every unit once.
const P1 = loot._spawnDrop(1240, 1240, [{ id: 'coins', count: 4 }], 1, 'AREA P1'); P1.state = 'opened';
const P2 = loot._spawnDrop(1170, 1200, [{ id: 'key', count: 1 }, { id: 'coins', count: 3 }], 1, 'AREA P2'); P2.state = 'opened';
const aggTotal = loot.takeAllFromAreaDrops([P1, P2]);
eq(aggTotal, 8, 'aggregated takeAll sums exact per-source totals');
eq(P1.state, 'empty', 'aggregated takeAll empties P1');
eq(P2.state, 'empty', 'aggregated takeAll empties P2');
eq(loot.takeAllFromAreaDrops([P1, P2]), 0, 'aggregated takeAll repeat yields 0');

// Global conservation: pack + every source equals the initial totals exactly.
eq(totalAcross(loot, [A, B, C, P1, P2]), { coins: 24, tele_haven: 1, key: 3 },
  'conservation: identity+counts preserved across packs and sources');
eq(RS.Skills.xp('scavenging'), xp0 + xpTier2 + 2 * xpTier1, 'XP once: takes never award XP');

// ------------------------------------------------------- full-pack fail closed
let fillerAdded = 0;
const itemIds = Object.keys(RS.ITEMS);
for (let i = 0; i < itemIds.length && loot.inv.items.length < loot.inv.slots; i++) {
  const id = itemIds[i];
  const def = RS.ITEMS[id];
  if (!def || def.weight > 0.6 || id === 'coins' || id === 'tele_haven' || id === 'key') continue;
  if (loot.inv.add(id, 1) > 0) fillerAdded++;
}
eq(loot.inv.items.length, loot.inv.slots, 'full pack: filler reaches slot capacity');
// Deny payload must be an id with NO pack space: not a free slot, not an
// existing stack (coins would merge). Pick a real item absent from the pack.
const haveIds = {};
loot.inv.items.forEach(function (st) { haveIds[st.id] = 1; });
let denyId = null;
for (let i = 0; i < itemIds.length && !denyId; i++) {
  const id = itemIds[i], def = RS.ITEMS[id];
  if (!def || haveIds[id] || id === 'coins') continue;
  if (loot.inv.maxFit(id, 99) === 0) denyId = id;
}
ok(!!denyId, 'full pack: an item id exists with zero pack capacity');
const FULL = loot._spawnDrop(1230, 1170, [{ id: denyId, count: 50 }], 1, 'AREA FULL'); FULL.id = 'FULL'; FULL.state = 'opened';
const invFull = JSON.stringify(loot.inv.items);
eq(loot.takeFromAreaDrop(FULL, 0), 0, 'full pack: exact take fails closed');
eq(loot.takeAllFromAreaDrop(FULL), 0, 'full pack: takeAll fails closed');
eq(JSON.stringify(loot.inv.items), invFull, 'full pack: pack state unchanged on denial');
eq(srcCounts(FULL), (function () { const m = {}; m[denyId] = 50; return m; })(), 'full pack: source conserved on denial');
ok(fillerAdded > 0, 'full pack: filler stacks actually added');

console.log(failures ? 'RAID_LOOT_AREA_REGRESSION_RED' : 'RAID_LOOT_AREA_REGRESSION_GREEN', checks, failures);
process.exitCode = failures ? 1 : 0;
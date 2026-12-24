'use strict';
const test = require('node:test');
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('node:assert/strict');
const no = () => {};
const root = path.resolve(__dirname, '../..');
const nc = new Proxy({ measureText: () => ({ width: 10 }), createLinearGradient: () => ({ addColorStop: no }), createRadialGradient: () => ({ addColorStop: no }), createPattern: () => null }, { get: (o, k) => k in o ? o[k] : no, set: (o, k, v) => (o[k] = v, true) });
const disk = new Map();
const ctx = vm.createContext({ console, document: { getElementById: () => null, createElement: () => ({ getContext: () => nc }) }, localStorage: { getItem: k => disk.get(k) || null, setItem: (k, v) => disk.set(k, v), removeItem: k => disk.delete(k) } });
ctx.window = ctx;
for (const f of ['utils', 'data', 'world_mountains', 'regions', 'items', 'equipment', 'skills', 'save', 'loot', 'world_density', 'world_biomes', 'world_risk_layout', 'world_pois', 'world_villages', 'world_roads', 'world_dungeon_approaches', 'world_waterways', 'world_cities', 'world', 'world_continent_data', 'continent_progression', 'world_continent_profiles', 'continent_landmarks', 'world_continent_runtime', 'continent_travel_graph', 'continent_travel', 'dungeons', 'raid', 'player', 'camera', 'combat', 'worldlife', 'discovery'])
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
const R = ctx.RS;
R.Save.resetSave(); R.Save.load();
R.Render = new Proxy({}, { get: () => no }); R.Audio = new Proxy({}, { get: () => no }); R.UI = new Proxy({}, { get: () => no });
const m = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
const clear = vm.runInContext('(' + m.slice(m.indexOf('function findClearSpawn('), m.indexOf('  function deploy(', m.indexOf('function findClearSpawn('))).trim() + ')', ctx);

const world = R.World.generate(424, R.Regions.get('isle'));
const gates = R.ContinentTravel.createGates(world, clear);
const status = () => R.Discovery.routePassportStatus(world);
assert.equal(status().total, 6);
const gate = gates.find(g => !R.ContinentTravelGraph.travelCheck('isle', g.destination, g.routeId).ok &&
  !world.isBlocked(g.x + 117, g.y, 15) && !world.segBlocked(g.x, g.y, g.x + 117, g.y));
assert.ok(gate, 'locked gate with a clear approach');
const player = new R.Player(gate.x + 117, gate.y);
assert.equal(player.r, 15);
const key = 'route-survey:isle:' + gate.routeId + ':' + gate.destination;
// Isolate passport writes from ordinary place awards.
world._discPlaces = [];
function observe() {
  R.Discovery.update(world, player, {});
  return R.Save.isDiscovered(key);
}

test.beforeEach(() => R.Save.resetSave());

function reject(label, object, patch, total) {
  test(label, () => {
    const original = {};
    for (const k of Object.keys(patch)) original[k] = object[k];
    Object.assign(object, patch);
    try {
      assert.equal(status().total, total);
      assert.equal(observe(), false);
    } finally {
      Object.assign(object, original);
    }
  });
}
reject('missing region', world, { region: null }, 0);
reject('wrong zone', gate, { zoneId: gates.find(g => g !== gate).zoneId }, 5);
reject('wrong destination', gate, { destination: 'isle' }, 5);
reject('outside reach', player, { x: gate.x + 118 }, 6);
reject('no line of sight authority', world, { segBlocked: null }, 6);
reject('no collision authority', world, { isBlocked: null }, 0);
reject('dead player', player, { alive: false }, 6);

function obstruction(label, dx, dy, total) {
  test(label, () => {
    const solid = { x: gate.x + dx, y: gate.y + dy, r: 4 };
    world._addCollider(solid);
    try {
      assert.equal(world.isBlocked(player.x, player.y, 0), false);
      assert.equal(status().total, total);
      assert.equal(observe(), false);
    } finally {
      solid.disabled = true;
    }
  });
}
obstruction('gate lacks native 22-unit clearance', 0, 20, 5);
obstruction('intervening solid', 55, 0, 6);
obstruction('player body overlaps despite clear center', 117, 13, 6);

test('clear locked side charts exactly once at maximum reach without rewards', () => {
  let awards = 0;
  R.Discovery.onAward = () => awards++;
  const expected = JSON.parse(JSON.stringify(R.Save.data));
  expected.discoveries[key] = true;
  assert.equal(observe(), true);
  const after = JSON.stringify(R.Save.data);
  assert.equal(status().charted, 1);
  assert.equal(status().gates.find(g => g.key === key).open, false);
  assert.equal(observe(), true);
  assert.equal(JSON.stringify(R.Save.data), after);
  assert.equal(awards, 0);
  assert.deepEqual(JSON.parse(after), expected);
  R.Save.load();
  assert.equal(R.Save.isDiscovered(key), true);
});

test('each generated side gets only its directed key', () => {
  for (const g of gates) {
    player.x = g.x;
    player.y = g.y;
    observe();
    assert.ok(R.Save.isDiscovered('route-survey:isle:' + g.routeId + ':' + g.destination));
    assert.equal(R.Save.isDiscovered('route-survey:' + g.destination + ':' + g.routeId + ':isle'), false);
  }
  assert.equal(status().charted, gates.length);
});

test('the original continent trail still awards XP and coins once', () => {
  delete world._discPlaces;
  const trail = R.Discovery.placesFor(world).find(p => p.key === 'landmark:continent-trail-isle');
  world._discPlaces = [trail];
  player.x = trail.x;
  player.y = trail.y;
  const xp = R.Skills.xp('agility');
  const coins = R.Save.stashCount('coins');
  const awards = [];
  R.Discovery.onAward = e => awards.push(e.key);
  observe();
  observe();
  assert.deepEqual(awards, [trail.key]);
  assert.equal(R.Skills.xp('agility') - xp, trail.xp);
  assert.equal(R.Save.stashCount('coins') - coins, R.Discovery.CATS.landmark.coins);
  assert.equal(status().charted, 1);
});

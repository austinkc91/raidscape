'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const context = vm.createContext({ window: {}, console });
for (const name of ['utils', 'data', 'items', 'world', 'combat', 'loot', 'raiders']) {
  const filename = 'js/' + name + '.js';
  vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
}
const RS = context.window.RS;
RS.Render = { spawnSparks() {} };

function check(drop, dx, dy) {
  const world = Object.assign(Object.create(RS.World.prototype), {
    w: 6000, h: 6000, gridCols: 100, gridRows: 100, _grid: [], colliders: [],
    bossLairs: [], isBlocked: () => false, campfireAt: () => false,
  });
  const con = {
    x: 1000, y: 1000, state: 'closed', locked: false, drop, supplyDrop: drop,
    items: [{ id: 'coins', count: 7 }],
  };
  if (!drop) {
    Object.assign(con, RS.Loot.CONTAINER_TYPES.locker, { type: 'locker' });
    con._collider = { container: con, x: con.x, y: con.y, w: con.w, h: con.h };
    world._addCollider(con._collider);
  }
  const lootSys = { containers: [con] };
  const combat = { world, enemies: [], player: { alive: false } };
  RS.Raiders.startRaid({ world, lootSys, combat, player: combat.player, seed: 42 });
  const r = RS.Raiders.getActive().at(-1);
  Object.assign(r, { x: con.x + dx, y: con.y + dy, bag: [], aiState: 'loot',
    targetContainer: con, lootProgress: 0, lootDuration: 0.25 });
  const tick = () => r.update(0.125, combat);
  tick();
  assert.equal(r.lootProgress, 0.125, 'clear search must advance');
  const wall = { x: con.x + dx / 2, y: con.y + dy / 2, w: 4, h: 4 };
  world._addCollider(wall);
  tick();
  tick();
  assert.equal(r.lootProgress, 0.125);
  assert.equal(r.bag.length, 0);
  assert.equal(con.items[0].count, 7);
  assert.equal(con.__arcaneThief, undefined);
  wall.disabled = true;
  tick();
  assert.equal(con.state, 'open');
  assert.equal(con.items.length, 0);
  assert.equal(r.bag.length, 1);
  assert.equal(r.bag[0].id, 'coins');
  assert.equal(r.bag[0].count, 7);
  assert.equal(con.__arcaneThief, drop ? r : undefined);
  assert.equal(lootSys.containers.includes(con), !drop);
  if (!drop) assert.equal(world.segBlocked(r.x, r.y, con.x, con.y), true);
}

check(false, -62, 0);
check(false, 0, 62);
check(false, 44, -44);
check(true, -62, 0);
console.log('Rival coffer and supply drop cover checks passed');

'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = vm.createContext({ console });
ctx.window = ctx;
for (const name of ['utils', 'data', 'items', 'equipment', 'player', 'dungeons', 'combat']) {
  vm.runInContext(fs.readFileSync('js/' + name + '.js', 'utf8'), ctx, { filename: name });
}
const R = ctx.RS;
const cues = [];
const noop = () => {};
R.Render = { spawnFloat: text => cues.push(text), spawnCastFlash: noop, spawnWallImpact: noop, spawnSparks: noop };
R.Audio = { cast: noop };
// Skip canvas drawing while retaining generated rooms, props and collision grids.
const Dungeon = R.Dungeons.worldClass;
Dungeon.prototype._buildFloor = Dungeon.prototype._buildMinimap = noop;
const world = new Dungeon(R.DUNGEONS[0], null, 42, 1);
const p = new R.Player(1200, 1200, { weapon: R.ITEMS.shortbow });
const combat = new R.Combat({ mobCamps: [], bossLairs: [], segBlocked: () => false }, p, null, null, 42);
const input = { getAim: () => 0, getMove: () => ({ x: 0.056, y: 0 }), wantFire: () => false };
p.angle = p.targetAngle = 0;
for (let i = 0; i < 60; i++) {
  p.update(1 / 60, input, world);
  combat.updatePlayerWeapon(1 / 60, input);
}
assert.ok(Math.abs(p.x - 1200 - 14.112) < 1e-8);
assert.equal(p.moving, false);
assert.equal(combat.aimT, 0, 'slow movement');
const charge = () => combat.updatePlayerWeapon(0.9, input);
const fire = () => combat.updatePlayerWeapon(0, { wantFire: () => true });
p.vx = p.speed = 0;
charge();
assert.ok(combat._aimReady());
const session = { world, spawned: true };
combat.enterDungeonWorld(session);
assert.equal(combat.aimT, 0, 'dungeon entry');

// Shoot from the Hall toward the Gallery, first through a wall, then the doorway.
p.x = 800;
p.y = 1300;
p.angle = -Math.PI / 2;
const enemy = { x: p.x, y: 1000, r: 15, alive: true };
combat.enemies.push(enemy);
assert.equal(world.roomAt(enemy.x, enemy.y).id, 'gallery');
assert.ok(world.segBlocked(p.x, p.y, enemy.x, enemy.y));
combat.updatePlayerWeapon(1 / 60, input);
charge();
assert.equal(combat.aimT, 0, 'covered target');
fire();
assert.deepEqual(cues, []);
const bolt = combat.projectiles[combat.pcur];
assert.equal(bolt.aimed, false);
assert.ok(bolt.active);
for (let i = 0; i < 15; i++) combat.updateProjectiles(1 / 60);
assert.equal(bolt.active, false);

// A nearer enemy in front of the same wall should allow a shot. Losing
// that clear line on the release frame must cancel an already full charge.
const near = { x: p.x, y: 1230, r: 15, alive: true };
combat.enemies.push(near);
charge();
assert.ok(combat._aimReady());
near.alive = false;
p.weapon.cooldown = 0;
fire();
assert.equal(combat.aimT, 0);
assert.equal(combat.projectiles[combat.pcur].aimed, false);
assert.deepEqual(cues, []);

p.x = enemy.x = 1200;
assert.ok(!world.segBlocked(p.x, p.y, enemy.x, enemy.y));
combat.updatePlayerWeapon(1 / 60, input);
charge();
assert.ok(combat._aimReady());
p.weapon.cooldown = 0;
fire();
assert.equal(combat.projectiles[combat.pcur].aimed, true);
assert.deepEqual(cues, ['AIMED SHOT!']);
assert.equal(combat.aimT, 0);
charge();
assert.ok(combat._aimReady());
session.enemies.length = 0;
combat.exitDungeonWorld(session);
assert.equal(combat.aimT, 0, 'dungeon exit');

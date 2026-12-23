'use strict';
// Task 29f rework fixture v2: capture the TRUE open chest (hollow interior +
// hinge) with the loot modal closed by an actual touchscreen tap, from a
// controlled, combat-free angle. Fixes two attempt4 defects:
//  (1) race: modal visibility checked at the state flip before it opened, so
//      the close tap was skipped and the opaque modal stayed in the shot;
//  (2) camera hijack: enemies aggro during capture, so a re-teleport +
//      camera settle immediately precedes every screenshot.
// Same seed / teleport distance / facing logic as attempt4 closeup so the
// baseline and candidate pair at the identical controlled angle.
module.exports = async ({ page, tap, shot, waitFor, assert, record, delay, warmFrames }) => {
  // Close the loot modal with REAL touchscreen taps. The modal entrance anim
  // can swallow the first tap (observed flake), so verify-hidden with a short
  // timeout and retry with further genuine taps; never a DOM-forced close.
  const closeLootModal = async () => {
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => new Promise(r => setTimeout(r, 300))); // entrance anim
      const vis = await page.evaluate(() => { const el = document.getElementById('loot-modal'); return !!el && !el.classList.contains('hidden'); });
      if (!vis) return i;
      await tap('#loot-close');
      const ok = await page.waitForFunction(() => {
        const el = document.getElementById('loot-modal');
        return el && el.classList.contains('hidden');
      }, { timeout: 4000 }).then(() => true).catch(() => false);
      if (ok) return i + 1;
    }
    throw Error('loot modal would not close by real taps');
  };
  const settle = () => page.evaluate(() => new Promise(res => {
    let n = 0; const f = () => (++n >= 10 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f);
  }));
  const project = () => page.evaluate(() => {
    const ls = __game.lootSys || __game.loot, c = ls.containers[window.__ci];
    const cam = window.RS.Scene3D.camera;
    const v = new THREE.Vector3(c.x, 23, c.y).project(cam);
    return { sx: Math.round((v.x * 0.5 + 0.5) * innerWidth), sy: Math.round((-v.y * 0.5 + 0.5) * innerHeight),
      cam: cam.position.toArray().map(n => +n.toFixed(2)) };
  });
  const frame = async t => {
    let last = null;
    for (let i = 0; i < 4; i++) {
      await page.evaluate((tt, i) => {
        let a;
        if (i === 0) a = Math.atan2(tt.y - __game.player.y, tt.x - __game.player.x);
        else {
          const cam = window.RS.Scene3D.camera;
          const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
          const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
          right.y = 0; up.y = 0; right.normalize(); up.normalize();
          const u = up.clone().sub(right.clone().multiplyScalar(up.dot(right))).normalize();
          const ua = Math.atan2(u.z, u.x); // world z = game y; screen-up approach
          a = i === 1 ? ua : ua + Math.PI;
        }
        __game.debugTeleport(tt.x - Math.cos(a) * 30, tt.y - Math.sin(a) * 30, a);
      }, t, i);
      await settle();
      last = await project();
      if (Math.abs(last.sx - 422) < 90 && Math.abs(last.sy - 195) < 90) { last.tries = i + 1; return last; }
    }
    last.tries = 4; return last;
  };

  await waitFor(() => window.__game && __game.screen === 'raid' && __game.player && __game.player.alive);
  const target = await page.evaluate(() => {
    const ls = __game.lootSys || __game.loot;
    const foes = (__game.combat && __game.combat.enemies || []).filter(e => e.alive);
    const clear = c => foes.every(e => Math.hypot(e.x - c.x, e.y - c.y) >= 90);
    const idx = ls.containers.findIndex(c => c.type === 'crate' && !c.locked && c.state === 'closed'
      && (c.glintRank || 0) < 3 && c.rarity !== 'legendary' && c.rarity !== 'epic' && !c.bossChest && clear(c));
    if (idx < 0) return null;
    const c = ls.containers[idx];
    window.__ci = idx;
    const nearest = foes.reduce((m, e) => Math.min(m, Math.hypot(e.x - c.x, e.y - c.y)), 1e9);
    return { x: c.x, y: c.y, rot: c.rot || 0, nearestFoe: +nearest.toFixed(1) };
  });
  assert.ok(target, 'seed 424 spawns a combat-free closed chest');
  record('target', target);

  // Resource-timing proof the loader fetched chest GLBs + shared atlas textures.
  const res = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter(e => /chest/i.test(e.name))
    .map(e => ({ name: e.name.split('/').slice(-2).join('/'), bytes: e.transferSize, decoded: e.decodedBodySize })));
  record('chestResourceFetches', res);

  const proj = await frame(target);
  await waitFor(() => { const ls = __game.lootSys || __game.loot; return ls.near === ls.containers[window.__ci]; });
  await waitFor(() => { const b = document.getElementById('btn-interact'); return b && !b.classList.contains('hidden'); });
  record('projection', proj);
  assert.ok(Math.abs(proj.sx - 422) < 90 && Math.abs(proj.sy - 195) < 90, 'chest near screen center for a readable closeup');

  const before = await page.evaluate(() => ({
    xp: RS.Skills.xp('scavenging'),
    inv: (__game.lootSys || __game.loot).inv.items.length,
  }));
  record('lootBefore', before);

  const projClosed = await frame(target);
  record('projectionClosed', projClosed);
  await shot('chest-closed-fixed');
  const sClosed = await warmFrames('closed', { count: 120, warmup: 20 });
  record('warmClosed', sClosed);

  await tap('#btn-interact');
  await waitFor(() => { const c = (__game.lootSys || __game.loot).containers[window.__ci]; return c.state !== 'closed'; });
  // Reproduce attempt4 race: at this instant the modal may or may not be up yet.
  const race = await page.evaluate(() => {
    const el = document.getElementById('loot-modal');
    return { visibleNow: !!el && !el.classList.contains('hidden') };
  });
  record('modalRaceAtStateFlip', race);

  // Deterministic: wait for the modal to actually be visible, then real tap to close.
  await waitFor(() => { const el = document.getElementById('loot-modal'); return el && !el.classList.contains('hidden'); });
  record('modalOpened', true);
  record('closeTapsUsed', await closeLootModal());

  await waitFor(() => { const c = (__game.lootSys || __game.loot).containers[window.__ci]; return (c._lidK || 0) > 0.985; });
  // Let the transient level-up banner clear on its own (no forced DOM edits).
  await waitFor(() => { const b = document.getElementById('levelup-banner'); return !b || b.classList.contains('hidden'); });
  const projOpen = await frame(target);
  record('projectionOpen', projOpen);

  // Negative asserts right before the shot: nothing opaque over the chest.
  const guard = await page.evaluate(() => {
    const el = document.getElementById('loot-modal');
    const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    const foes = (__game.combat && __game.combat.enemies || []).filter(e => e.alive);
    const p = __game.player;
    return {
      modalHidden: el.classList.contains('hidden'),
      centerHit: at ? at.tagName : null,
      lidK: +((__game.lootSys || __game.loot).containers[window.__ci]._lidK || 0).toFixed(3),
      nearestFoe: +foes.reduce((m, e) => Math.min(m, Math.hypot(e.x - p.x, e.y - p.y)), 1e9).toFixed(1),
    };
  });
  record('preShotGuard', guard);
  assert.ok(guard.modalHidden, 'loot modal must be hidden before open shot');
  assert.equal(guard.centerHit, 'CANVAS', 'chest view center must hit the 3D canvas, not an overlay');
  assert.ok(guard.lidK > 0.985, 'lid articulation settled open');
  assert.ok(guard.nearestFoe > 40, 'no combat hijack at open-shot time');

  await shot('chest-open-fixed');
  const sOpen = await warmFrames('open', { count: 120, warmup: 20 });
  record('warmOpen', sOpen);

  const after = await page.evaluate(() => ({
    xp: RS.Skills.xp('scavenging'),
    inv: (__game.lootSys || __game.loot).inv.items.length,
    state: (__game.lootSys || __game.loot).containers[window.__ci].state,
    citems: ((__game.lootSys || __game.loot).containers[window.__ci].items || []).length,
  }));
  await delay(1500);
  const after2 = await page.evaluate(() => ({
    xp: RS.Skills.xp('scavenging'),
    inv: (__game.lootSys || __game.loot).inv.items.length,
  }));
  record('lootAfter', after);
  record('lootAfterSettled', after2);
  assert.equal(after.state, 'opened', 'container opened');
  assert.equal(after2.xp, after.xp, 'no repeat Scavenging XP grant');
  assert.equal(after2.inv, after.inv, 'no duplicate inventory items');
  assert.ok(after.inv - before.inv === 0 || after.inv - before.inv === after.citems,
    'inventory gained exactly the container stacks once');

  record('gl', await page.evaluate(() => { const i = RS.Scene3D.renderer.info; return { geo: i.memory.geometries, tex: i.memory.textures }; }));
  record('done', true);
};
'use strict';
// Attempt7 rework: matched native visual views of the three Haven service props.
// Fixes over attempt6: deterministic single zoom step with polling (no _lastCam
// race), one bounded quiet gate per view (visualShot retry loop self-heals HUD
// lag/transients), clock-bucket gates for genuine cross-run env match, target
// re-projection retry. No facade writes, no DOM hiding, real input only.
const CAND = process.env.CANDIDATE === '1';
const EXP_TRIS = CAND ? [1020, 1037, 1180] : [5634, 4220, 3572];
const IDS = ['props/haven_bank_booth', 'props/haven_market_stall', 'props/haven_smithy_forge'];

const PROPS = [
  ['bank', 'props/haven_bank_booth', 'bank booth · actual placed instance', '10:00'],
  ['market', 'props/haven_market_stall', 'market stall · actual placed instance', '11:40'],
  ['forge', 'props/haven_smithy_forge', 'smithy forge · actual placed instance', '13:20'],
];

// Locate real placed instances; return exact world point + world-space bbox.
const FIND = `
function findProps() {
  const s3d = window.RS.Scene3D, lib = window.RS.ModelLibrary;
  const root = s3d.scene || s3d.worldGroup;
  const sp = window.RS.SPAWN;
  const out = {};
  const cornersOf = (bb, mm) => {
    const corners = [];
    for (const cx of [bb.min.x, bb.max.x]) for (const cy of [bb.min.y, bb.max.y]) for (const cz of [bb.min.z, bb.max.z]) {
      corners.push(new THREE.Vector3(cx, cy, cz).applyMatrix4(mm));
    }
    let min = null, max = null;
    for (const c of corners) {
      if (!min) { min = c.clone(); max = c.clone(); } else { min.min(c); max.max(c); }
    }
    return [min.toArray(), max.toArray()];
  };
  for (const id of ${JSON.stringify(IDS)}) {
    const rec = lib.get(id);
    let best = null;
    if (root && rec && rec.geometry) {
      const pa = rec.geometry.attributes && rec.geometry.attributes.position;
      let bb = null;
      if (pa && pa.count) {
        bb = { min: { x: Infinity, y: Infinity, z: Infinity }, max: { x: -Infinity, y: -Infinity, z: -Infinity } };
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
          if (x < bb.min.x) bb.min.x = x; if (x > bb.max.x) bb.max.x = x;
          if (y < bb.min.y) bb.min.y = y; if (y > bb.max.y) bb.max.y = y;
          if (z < bb.min.z) bb.min.z = z; if (z > bb.max.z) bb.max.z = z;
        }
      }
      out[id + ':bboxSpan'] = bb ? [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z] : null;
      root.traverse(o => {
        if (o.geometry !== rec.geometry || !bb) return;
        let pts = [];
        if (o.isInstancedMesh) {
          const m = new THREE.Matrix4(), p = new THREE.Vector3();
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, m);
            const mm = new THREE.Matrix4().multiplyMatrices(o.matrixWorld, m);
            p.setFromMatrixPosition(mm);
            const d = Math.hypot(p.x - sp.x, p.z - sp.y);
            pts.push([p.x, p.y, p.z]);
            if (!best || d < best.d) {
              const [min, max] = cornersOf(bb, mm);
              best = { d, pos: [p.x, p.y, p.z], min, max };
            }
          }
        } else {
          o.updateWorldMatrix(true, false);
          const mm = o.matrixWorld, p = new THREE.Vector3();
          p.setFromMatrixPosition(mm);
          pts.push([p.x, p.y, p.z]);
          const d = Math.hypot(p.x - sp.x, p.z - sp.y);
          if (!best || d < best.d) {
            const [min, max] = cornersOf(bb, mm);
            best = { d, pos: [p.x, p.y, p.z], min, max };
          }
        }
        out[id + ':instances'] = pts.length;
      });
    }
    out[id] = best;
  }
  return out;
}`;

const QUIET_FN = `(() => {
  const vis = el => { if (!el) return false; const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && !el.closest('.hidden,[aria-hidden="true"]') && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.01; };
  const which = ['#hint', '#world-event-banner', '#rare-whisper', '#levelup-banner'].filter(s => vis(document.querySelector(s)));
  const floats = (window.RS.Render && window.RS.Render.getFloatRects ? window.RS.Render.getFloatRects() : []).length;
  return { quiet: which.length === 0 && floats === 0, which, floats };
})()`;

module.exports = async ({ page, shot, waitFor, teleport, assert, record, delay, visualShot, warmFrames }) => {
  // 0. Model identity (remodel vs original) — cheap structural re-assert.
  const tris = await page.evaluate(ids => ids.map(id => {
    const r = window.RS?.ModelLibrary?.get(id); const g = r && r.geometry;
    return { status: r && r.status, tris: g ? (g.index ? g.index.count / 3 : g.attributes.position.count / 3) : -1, mats: r && r.materials ? r.materials.length : -1 };
  }), IDS);
  record('identity', tris);
  tris.forEach((t, i) => {
    assert.equal(t.status, 'ready', IDS[i] + ' ready');
    assert.equal(t.tris, EXP_TRIS[i], IDS[i] + ' tris');
    assert.equal(t.mats, 1, IDS[i] + ' single material');
  });

  // 1. Real placement + hub collider parity (50/50, structural evidence retained).
  const place = await page.evaluate(FIND + '; findProps()');
  record('placement', place);
  const hubCols = await page.evaluate(() => (window.__game.world.colliders || [])
    .filter(c => c.havenHub).map(c => [Math.round(c.x), Math.round(c.y), c.r]));
  record('hubColliderCount', hubCols.length);
  assert.equal(hubCols.length, 50, 'hub colliders 50');
  for (const [name, id] of PROPS.map(p => [p[0], p[1]])) {
    assert.ok(place[id] && place[id].pos, name + ' instance found');
    assert.ok(place[id + ':instances'] >= 1, name + ' instance count');
  }

  // 2. Viewpoint: deterministic search (fixed angles x 3 distances), player
  //    unblocked, line-of-sight to the prop clear of other static colliders.
  const views = await page.evaluate(placed => {
    const w = window.__game.world;
    const out = {};
    for (const [name, id] of placed) {
      const b = placed.find(p => p[1] === id)[2];
      const [x, , z] = b.pos;
      let chosen = null;
      outer:
      for (const d of [150, 185, 220]) {
        for (const k of [4, 3, 5, 2, 6]) { // prop must be NORTH of player (fixed-facing cam)
          const a = k * Math.PI / 8;
          const sinA = Math.sin(a);
          if (sinA < 0.5) continue;
          const px = x + Math.cos(a) * d, pz = z + sinA * d;
          if (px < 40 || pz < 40 || px > w.w - 40 || pz > w.h - 40) continue;
          if (w.isBlocked(px, pz, 15)) continue;
          let los = true;
          for (let t = 0.08; t <= 0.55; t += 0.07) {
            const qx = px + (x - px) * t, qz = pz + (z - pz) * t;
            if (w.isBlocked(qx, qz, 0)) { los = false; break; }
          }
          if (!los) continue;
          chosen = { x: px, z: pz, angle: Math.atan2(z - pz, x - px), dist: d, dirK: k };
          break outer;
        }
      }
      out[id] = chosen;
    }
    return out;
  }, PROPS.map(p => [p[0], p[1], place[p[1]]]));
  record('viewpoints', views);

  // 3. One genuine user-zoom step via the real Camera.zoomBy control (0.7–1.85).
  //    Poll instead of racing _lastCam; at most two single-factor calls, never
  //    direct assignment. Both runs converge to the same finite value.
  const zoomState = async () => page.evaluate(() => {
    const c = window.RS?.Scene3D?._lastCam;
    return { hasCam: !!c, userZoom: c && Number.isFinite(c.userZoom) ? c.userZoom : null };
  });
  let zs = await zoomState();
  if (!zs.hasCam || zs.userZoom == null || zs.userZoom < 1.4) {
    await page.evaluate(() => window.RS.Scene3D.zoomBy(1.5));
    const t0 = Date.now();
    while (Date.now() - t0 < 3000) {
      await delay(100);
      zs = await zoomState();
      if (zs.userZoom != null && zs.userZoom >= 1.4) break;
    }
    if (zs.userZoom == null || zs.userZoom < 1.0) {
      await page.evaluate(() => window.RS.Scene3D.zoomBy(1.5));
      const t1 = Date.now();
      while (Date.now() - t1 < 3000) {
        await delay(100);
        zs = await zoomState();
        if (zs.userZoom != null && zs.userZoom >= 1.0) break;
      }
    }
  }
  record('userZoom', zs);
  assert.ok(zs.hasCam && Number.isFinite(zs.userZoom) && zs.userZoom >= 0.7 && zs.userZoom <= 1.85,
    'real supported user zoom: ' + JSON.stringify(zs));

  // 4. Tour-wide quiet pre-gate (arrival guide card etc.), bounded; game input
  //    dismissal only (keydown → dismissHint). No DOM/state faking.
  const settleQuiet = async (tag, maxMs) => {
    const t0 = Date.now();
    let q = await page.evaluate(QUIET_FN);
    while (!q.quiet && Date.now() - t0 < maxMs) {
      await page.keyboard.press('ShiftLeft');
      await delay(350);
      q = await page.evaluate(QUIET_FN);
    }
    record('quiet-' + tag, q);
    return q;
  };
  await settleQuiet('tour', 12000);

  // 5. Per view: teleport, converge, bounded quiet, genuine 5-min clock bucket,
  //    target height inside safe band, contract visualShot (self-retrying);
  //    one retry with re-projected target if framing/quiet fails once.
  const pickTarget = (b) => page.evaluate(bb => {
    const cam = window.RS.Scene3D.camera, T = window.THREE;
    const cx = (bb.min[0] + bb.max[0]) / 2, cz = (bb.min[2] + bb.max[2]) / 2;
    const span = bb.max[1] - bb.min[1];
    let best = null;
    for (let f = 0.05; f <= 0.95; f += 0.05) {
      const h = bb.min[1] + span * f;
      const v = new T.Vector3(cx, h, cz).project(cam);
      if (v.z < -1 || v.z > 1) continue;
      const sx = (v.x + 1) * innerWidth / 2, sy = (1 - v.y) * innerHeight / 2;
      if (sy < innerHeight * 0.15 || sy > innerHeight * 0.65) continue;
      if (sx < innerWidth * 0.12 || sx > innerWidth * 0.88) continue;
      const score = Math.abs(sy - innerHeight * 0.42);
      if (!best || score < best.score) best = { world: [cx, h, cz], f, screen: [sx, sy], score };
    }
    return best || { world: [cx, bb.min[1] + span * 0.3, cz], f: 0.3, fallback: true };
  }, { min: b.min, max: b.max });

  for (const [name, id, label, clock] of PROPS) {
    const v = views[id];
    assert.ok(v, name + ' viewpoint found');
    const b = place[id];
    const t = await teleport(v.x, v.z, v.angle);
    record('cam-' + name, { camera: t.camera, rig: t.rig, px: t.x, py: t.y, angle: t.angle });
    assert.ok(t.camera && t.rig, 'camera+rig at ' + name);
    await delay(1300); // camera rig convergence (identical in both runs)
    const q = await settleQuiet(name, 12000);
    assert.ok(q.quiet, name + ' quiet before clock gate: ' + JSON.stringify(q));
    const t0 = Date.now();
    let env = null;
    while (Date.now() - t0 < 85000) {
      env = await page.evaluate(() => {
        const e = window.RS.WorldLife.getEnvironment();
        return { clockText: e.clockText, weather: e.weather, phase: e.phase };
      });
      if (env.clockText === clock) break;
      assert.ok(env.clockText < clock, 'Missed daylight bucket ' + clock + ' at ' + env.clockText);
      await delay(35);
    }
    record('env-' + name, env);
    assert.equal(env.clockText, clock, name + ' clock bucket');
    assert.equal(env.phase, 'day', name + ' day phase (pre-shift, deterministic)');
    let target = await pickTarget(b);
    record('target-' + name, target);
    assert.ok(!target.fallback, name + ' target inside safe band');
    try {
      await visualShot(name, { label, world: target.world }, { timeoutMs: 20000 });
    } catch (e) {
      if(!/banner|hint|whisper|float|transient/i.test(e.message)) throw e;
      console.log('VIEW RETRY ' + name + ': ' + e.message);
      await settleQuiet(name + '-retry', 10000);
      target = await pickTarget(b);
      record('target-' + name + '-retry', target);
      await visualShot(name + '-retry', { label, world: target.world }, { timeoutMs: 20000 });
    }
    const sample = await warmFrames(name, {count:120,warmup:20});
    assert.ok(sample.frame_ms.p95 > 0, 'No real warm timing');
    console.log('VIEW OK ' + name + ' clock=' + env.clockText + ' weather=' + env.weather + ' zoom=' + (await zoomState()).userZoom);
  }
  record('done',true);
  console.log('VISUAL TOUR ok');
};
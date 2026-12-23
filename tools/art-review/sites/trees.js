// Shared 844x390 native scenario for baseline (original assets) and candidate
// (remeshed assets) runs — attempt6 rework. Identical code path both runs;
// seed 424 fixed by harness. Attempt6 fixes vs attempt5 (sendback-2):
//  * NO facade-state writes: matched env comes from real closure-backed
//    RS.WorldLife getters via the shared visualShot() contract (freeze only)
//  * matched paired views at exact mesh-instance world points incl. the
//    reviewer-selected oak near (2338,8565); walk sequence keeps real input
//  * behind-tree test uses REAL directional keyboard movement (no teleport for
//    movement), with collision-into-trunk, walk-around, behind, and walk-out legs
module.exports = async ({ page, shot, waitFor, teleport, assert, record, delay, warmFrames, visualShot }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e.message).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });

  assert.equal(await page.evaluate(() => window.__game && __game.screen), 'raid');

  const renderer = await page.evaluate(() => {
    const g = window.RS && RS.Scene3D && RS.Scene3D.renderer;
    const ctx = g && g.getContext && g.getContext();
    if (!ctx) return null;
    const e = ctx.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: e ? ctx.getParameter(e.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER),
      vendor: e ? ctx.getParameter(e.UNMASKED_VENDOR_WEBGL) : ctx.getParameter(ctx.VENDOR),
      isWebGL2: ctx instanceof WebGL2RenderingContext
    };
  });
  record('renderer', renderer);
  assert(!!renderer && !/SwiftShader|Software|llvmpipe/i.test(renderer.renderer || ''), 'native GPU renderer, not software');

  // ---- identical env both runs (sendback-2 fix): do NOT write facade props ----
  // worldlife.js getters read closure `state`; attempt5 facade writes were false evidence.
  // Instead freeze native WorldLife.update AFTER identical initialized raid state
  // (startRaid deterministic: START_DAY_TIME=0.34 + seeded biome weather), reviewer-
  // sanctioned; then record real getters at every shot and wait out transients.
  const envNow = () => page.evaluate(() => {
    const w = RS.WorldLife;
    const vis = (id) => { const el = document.getElementById(id); return !!el && !el.classList.contains('hidden'); };
    const c = __game.combat; let near = 1e9;
    if (c && c.enemies) { const p = __game.player; for (const en of c.enemies) { if (en.hp > 0) near = Math.min(near, Math.hypot(en.x - p.x, en.y - p.y)); } }
    return { env: JSON.parse(JSON.stringify(w.getEnvironment())), weather: w.getWeather(), phase: w.getPhase(),
      nightFactor: w.getNightFactor(), banners: { hint: vis('hint'), event: vis('world-event-banner'), levelup: vis('levelup-banner'), whisper: vis('rare-whisper'),
        modal: [...document.querySelectorAll('.modal-backdrop,.rs-ca-modal')].some(el=>el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'&&!el.closest('.hidden')) }, enemyNear: Math.round(near) };
  });
  const envShots = [];
  const waitSettled = async () => {
    for (let i = 0; i < 20; i++) {
      const e = await envNow();
      if (!Object.values(e.banners).some(Boolean) && e.enemyNear > 240) break;
      await delay(400);
    }
    await delay(700);
  };
  const shotAt = async (name) => { await waitSettled(); const e = await envNow(); envShots.push(Object.assign({ name }, e)); await shot(name); };
  // visualShot contract helper: banners queue sequentially, so a single quiet
  // sample can land in a gap. Require 3s of CONTINUOUS quiet (banners+enemies),
  // then capture; retry the whole capture twice if a queued banner fires in the
  // capture window. No records are written by a failed capture.
  const drainHints = async () => {
    let quietMs = 0, last = Date.now();
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      const e = await envNow();
      const busy = Object.values(e.banners).some(Boolean) || e.enemyNear <= 240;
      const now = Date.now();
      quietMs = busy ? 0 : quietMs + (now - last);
      last = now;
      if (quietMs >= 3000) return;
      await delay(250);
    }
    throw Error('No continuous quiet interval at tree viewpoint');
  };
  const vsShot = async (name, target) => {
    let err;
    for (let i = 0; i < 3; i++) {
      await drainHints();
      try { return await visualShot(name, target); } catch (e) { if(!/banner|hint|whisper|float|transient/i.test(e.message)) throw e; err = e; await delay(1500); }
    }
    throw err;
  };

  // Warm resources + shaders before any timing.
  await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n >= 120 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  record('envFrozen', await page.evaluate(() => {
    const w = RS.WorldLife;
    const snap = { weather: w.getWeather(), phase: w.getPhase(), nightFactor: w.getNightFactor(), env: JSON.parse(JSON.stringify(w.getEnvironment())) };
    const orig = w.update;
    w.update = function (dt, ctx) { return orig.call(w, 0, ctx); }; // dt=0: state frozen, HUD badge/env stay synced every frame
    return snap;
  }));

  // ---- real-input walking helper (keyboard codes the game input already binds) ----
  const KEYS = (dx, dy) => {
    const k = [];
    if (dx > 16) k.push('KeyD'); else if (dx < -16) k.push('KeyA');
    if (dy > 16) k.push('KeyS'); else if (dy < -16) k.push('KeyW');
    return k;
  };
  const walk = async (tx, ty, opts) => {
    const o = opts || {};
    const arrive = o.arrive == null ? 16 : o.arrive;
    const timeout = o.timeout || 16000;
    const held = new Set();
    const trace = [];
    const t0 = Date.now();
    let last = null;
    const setKeys = async (want) => {
      for (const k of held) if (!want.includes(k)) { await page.keyboard.up(k); held.delete(k); }
      for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
    };
    let stuckMs = 0, lastX = null, lastY = null, unstick = 0;
    while (Date.now() - t0 < timeout) {
      const p = await page.evaluate(() => ({ x: __game.player.x, y: __game.player.y }));
      trace.push({ x: Math.round(p.x), y: Math.round(p.y), ms: Date.now() - t0 });
      last = p;
      const dx = tx - p.x, dy = ty - p.y;
      if (Math.hypot(dx, dy) <= arrive) break;
      if (lastX !== null && Math.hypot(p.x - lastX, p.y - lastY) < 1.5) stuckMs += 110; else stuckMs = 0;
      lastX = p.x; lastY = p.y;
      if (stuckMs > 1200 && unstick < 6) {
        // blocked by a trunk: strafe perpendicular briefly, then re-approach
        unstick++;
        const px = -dy / (Math.hypot(dx, dy) || 1), py = dx / (Math.hypot(dx, dy) || 1);
        const side = unstick % 2 ? 1 : -1;
        await setKeys(KEYS(px * side * 60, py * side * 60));
        await delay(650);
        stuckMs = 0;
        continue;
      }
      await setKeys(KEYS(dx, dy));
      await delay(110);
    }
    for (const k of held) await page.keyboard.up(k);
    held.clear();
    const start = trace[0];
    const moved = start ? Math.hypot(last.x - start.x, last.y - start.y) : 0;
    return { start, end: last, trace, moved: Math.round(moved), ms: Date.now() - t0,
      endDist: Math.round(Math.hypot(tx - last.x, ty - last.y)) };
  };

  // ---- locate dense oak/pine cluster in real world props ----
  const cluster = await page.evaluate(() => {
    const P = __game.world.props.filter((p) => p.key === 'props/tree-oak' || p.key === 'props/tree-pine');
    let best = null;
    for (const p of P) {
      let c = 0;
      for (const q of P) if (q !== p && Math.hypot(q.x - p.x, q.y - p.y) < 280) c++;
      if (!best || c > best.neighbors) best = { x: Math.round(p.x), y: Math.round(p.y), key: p.key, neighbors: c };
    }
    return { total: P.length, best };
  });
  record('cluster', cluster);
  assert(cluster.best && cluster.best.neighbors >= 6, 'dense oak/pine cluster found');

  // ---- reviewer-selected oak at (2338,8565): genuine tree-oak prop nearest it ----
  const selOak = await page.evaluate((T) => {
    let best = null;
    for (const p of __game.world.props) {
      if (p.key !== 'props/tree-oak') continue;
      const d = Math.hypot(p.x - T.x, p.y - T.y);
      if (!best || d < best.d) best = { x: Math.round(p.x), y: Math.round(p.y), key: p.key, d: Math.round(d) };
    }
    return best;
  }, { x: 2338, y: 8565 });
  record('selectedOak', selOak);
  assert(selOak && selOak.d <= 250, 'genuine tree-oak near reviewer coord (2338,8565), d=' + (selOak ? selOak.d : 'none'));

  // ---- per-type instance-weighted triangle accounting from live scene ----
  const sceneStats = await page.evaluate(() => {
    const s3d = RS.Scene3D;
    const keyOfGeo = new Map();
    for (const k of Object.keys(s3d._fadeMeshes || {})) {
      const fm = s3d._fadeMeshes[k];
      if (fm && fm.geometry) keyOfGeo.set(fm.geometry.uuid, k);
    }
    const perType = {};
    s3d.propGroup.traverse((o) => {
      if (!o.isInstancedMesh || o.count <= 0) return;
      const k = keyOfGeo.get(o.geometry.uuid) || ('geo-' + o.geometry.uuid.slice(0, 8));
      const tri = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      if (!perType[k]) perType[k] = { instances: 0, trisPer: tri, totalTris: 0 };
      perType[k].instances += o.count;
      perType[k].totalTris += o.count * tri;
    });
    const info = s3d.renderer.info;
    return { perType, render: { calls: info.render.calls, triangles: info.render.triangles },
      memory: { geometries: info.memory.geometries, textures: info.memory.textures } };
  });
  record('sceneStats', sceneStats);
  const oak = sceneStats.perType['props/tree-oak'] || { instances: 0, totalTris: 0 };
  const pine = sceneStats.perType['props/tree-pine'] || { instances: 0, totalTris: 0 };
  record('oakPineWeighted', { oak, pine, sum: oak.totalTris + pine.totalTris });
  assert(oak.instances > 0 && pine.instances > 0, 'both tree_oak and tree_pine live in scene');
  // forest-center vantage: keep >=60 from any trunk so the hero is not blocked at the tour shot
  const vc = await page.evaluate((c) => {
    const TREES = new Set(['props/tree-oak', 'props/tree-pine']);
    let best = { x: c.x, y: c.y, d: 0 };
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, r = i === 0 ? 0 : 70;
      const x = c.x + Math.cos(a) * r, y = c.y + Math.sin(a) * r;
      let d = 1e9;
      for (const q of __game.world.props) if (TREES.has(q.key)) d = Math.min(d, Math.hypot(q.x - x, q.y - y));
      if (d > best.d) best = { x: Math.round(x), y: Math.round(y), d: Math.round(d) };
      if (d >= 90) break;
    }
    return best;
  }, cluster.best);
  record('forestVantage', vc);
  const cp = await teleport(vc.x, vc.y, 0);
  record('teleport-cluster', cp);
  await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n >= 30 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  await shotAt('forest-center');

  // ---- behind-tree test with REAL walking on an OPEN path: pick a tree whose
  // surroundings are clear (sendback: avoid unrelated trunks blocking the route) ----
  const plan0 = await page.evaluate((SEL) => {
    const TREES = new Set(['props/tree-oak', 'props/tree-pine']);
    const isTree = (q) => TREES.has(q.key);
    const p = __game.player;
    const cand = [];
    // reviewer-selected oak first; distance-from-player filter does not apply (we teleport to its approach)
    const sel = __game.world.props.find((q) => q.key === 'props/tree-oak' && Math.hypot(q.x - SEL.x, q.y - SEL.y) <= 250);
    if (sel) cand.push({ q: sel, d: 0, selected: true });
    for (const q of __game.world.props) {
      if (!isTree(q) || q === sel) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d > 250 && d < 800) cand.push({ q, d });
    }
    // ALL props block movement (trees, rocks, docks…): open-route checks use every prop
    const segClear = (T, ax, ay, bx, by) => {
      for (let i = 1; i < 12; i++) {
        const mx = ax + (bx - ax) * i / 12, my = ay + (by - ay) * i / 12;
        for (const q of __game.world.props) {
          if (q === T) continue;
          if (Math.hypot(q.x - mx, q.y - my) < 45) return false;
        }
      }
      return true;
    };
    const pointClear = (T, x, y) => {
      if (__game.world.isWater && __game.world.isWater(x, y)) return false;
      for (const q of __game.world.props) {
        if (q === T) continue;
        if (Math.hypot(q.x - x, q.y - y) < 40) return false;
      }
      return true;
    };
    const plans = [];
    for (const { q, d, selected } of cand.slice(0, 60)) {
      let nb = 0;
      for (const r of __game.world.props) if (isTree(r) && r !== q && Math.hypot(r.x - q.x, r.y - q.y) < 150) nb++;
      if (nb > 2 && !selected) continue; // want open/sparse tree; selected oak kept even if busier (corridor still checked)
      const Tx = q.x, Ty = q.y;
      let a = null, c = null, b = null;
      for (let i = 0; i < 16 && !a; i++) {
        const ang = i * Math.PI / 8;
        const ax = Tx + Math.cos(ang) * 150, ay = Ty + Math.sin(ang) * 150;
        if (ay >= Ty + 60 && pointClear(q, ax, ay) && segClear(q, ax, ay, Tx, Ty)) a = { x: Math.round(ax), y: Math.round(ay) };
      }
      for (let i = 0; i < 16 && !c; i++) {
        const ang = Math.PI / 2 + (i * Math.PI) / 8;
        const cx = Tx + Math.cos(ang) * 90, cy = Ty + Math.sin(ang) * 90;
        if (cy <= Ty - 45 && Math.abs(cx - Tx) <= 60 && pointClear(q, cx, cy) && segClear(q, Tx, Ty, cx, cy)) c = { x: Math.round(cx), y: Math.round(cy) };
      }
      if (!a || !c) continue;
      for (let i = 0; i < 16 && !b; i++) {
        const ang = i * Math.PI / 8;
        const bx = Tx + Math.cos(ang) * 100, by = Ty + Math.sin(ang) * 100;
        if (pointClear(q, bx, by) && segClear(q, Tx, Ty, bx, by) && segClear(q, bx, by, c.x, c.y)) b = { x: Math.round(bx), y: Math.round(by) };
      }
      if (!b) continue;
    plans.push({ tree: { x: Math.round(q.x), y: Math.round(q.y), key: q.key }, selected: !!selected, A: a, B: b, C: c, distAT: Math.round(d) });
      if (plans.length >= 3) break;
    }
    if (!plans.length) return null;
    return { plans };
  }, selOak);
  record('walkPlan', plan0);
  assert(plan0 && plan0.plans && plan0.plans.length, 'found an open traversal plan to a sparse tree');
  // probe each plan until the hero can actually move (rejects water/void teleports)
  let plan = null;
  const downKeys = new Set();
  const press = async (want) => {
    for (const k of downKeys) if (!want.includes(k)) { await page.keyboard.up(k); downKeys.delete(k); }
    for (const k of want) if (!downKeys.has(k)) { await page.keyboard.down(k); downKeys.add(k); }
  };
  for (const cand of plan0.plans) {
    await teleport(cand.A.x, cand.A.y, 0);
    await delay(300);
    const p0 = await page.evaluate(() => ({ x: __game.player.x, y: __game.player.y }));
    await press(KEYS(cand.tree.x - p0.x, cand.tree.y - p0.y));
    await delay(700);
    await press([]);
    const p1 = await page.evaluate(() => ({ x: __game.player.x, y: __game.player.y }));
    if (Math.hypot(p1.x - p0.x, p1.y - p0.y) > 3) { plan = cand; break; }
  }
  record('walkPlanPicked', plan);
  assert(plan && plan.A, 'behind-tree walk plan with clear corridor found');
  if (plan) {
    // position at approach point (setup only); all legs below are real keyboard walking
    const ap = await teleport(plan.A.x, plan.A.y, 0);
    record('walkStart', ap);
    await delay(300);

    // leg 1: walk INTO the trunk — expect movement then collision stop short of center
    let leg1 = await walk(plan.tree.x, plan.tree.y, { arrive: 8, timeout: 12000 });
    if (leg1.moved < 60) {
      // pinned (e.g. terrain pocket): back off away from the tree, retry once
      const cur = leg1.end || { x: plan.A.x, y: plan.A.y };
      const away = { x: Math.round(cur.x + (cur.x - plan.tree.x) * 0.5), y: Math.round(cur.y + (cur.y - plan.tree.y) * 0.5) };
      const back = await walk(away.x, away.y, { arrive: 20, timeout: 8000 });
      leg1 = await walk(plan.tree.x, plan.tree.y, { arrive: 8, timeout: 12000 });
      record('leg1-retry', { backMoved: back.moved, moved: leg1.moved });
    }
    const minDist = Math.min(...leg1.trace.map((t) => Math.hypot(t.x - plan.tree.x, t.y - plan.tree.y)));
    record('leg1-into-trunk', { moved: leg1.moved, minDist: Math.round(minDist), endDist: leg1.endDist, ms: leg1.ms });
    assert(leg1.moved > 60, 'player really moved under input (moved=' + leg1.moved + ')');
    assert(minDist > 12, 'trunk collision blocks player (minDist=' + Math.round(minDist) + ', no tunneling)');
    await shotAt('walk-into-trunk');

    // leg 2: walk around the side to B (corridor checked clear)
    const leg2 = await walk(plan.B.x, plan.B.y, { arrive: 24, timeout: 22000 });
    record('leg2-around', { moved: leg2.moved, endDist: leg2.endDist });
    await shotAt('side-of-tree');
    // leg 3: walk behind the tree to C (strictly south: tree between camera and hero)
    const leg3 = await walk(plan.C.x, plan.C.y, { arrive: 26, timeout: 22000 });
    record('legs2-3-around-behind', { leg2EndDist: leg2.endDist, leg3EndDist: leg3.endDist, leg3Moved: leg3.moved });
    assert(leg3.endDist <= 30, 'walked behind tree (endDist=' + leg3.endDist + ')');
    await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n >= 30 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    const fadeBehind = await page.evaluate((k, T) => {
      const fm = RS.Scene3D._fadeMeshes[k];
      if (!fm) return { count: -1 };
      // decode actual ghost instance positions; the target tree must be ghosted
      const m = fm.instanceMatrix.array; let atTree = 0;
      for (let i = 0; i < fm.count; i++) {
        const ix = m[i * 16 + 12], iz = m[i * 16 + 14];
        if (Math.hypot(ix - T.x, iz - T.y) < 45) atTree++;
      }
      const p = __game.player, cam = RS.Scene3D.camera.position;
      return { count: fm.count, atTargetTree: atTree, opacity: fm.material.opacity, transparent: fm.material.transparent,
        playerY: Math.round(p.y), camY: Math.round(cam.y), camNorth: Math.round(cam.z), treeY: Math.round(T.y) };
    }, plan.tree.key, plan.tree);
    record('fadeBehind', fadeBehind);
    await shotAt('behind-tree-walked');

    // leg 4: walk back out via B (straight C->A would cross the trunk), canopy must return opaque
    const leg4a = await walk(plan.B.x, plan.B.y, { arrive: 26, timeout: 22000 });
    const leg4 = await walk(plan.A.x, plan.A.y, { arrive: 24, timeout: 22000 });
    await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n >= 30 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    const fadeExit = await page.evaluate((k, T) => {
      const fm = RS.Scene3D._fadeMeshes[k];
      if (!fm) return { count: -1 };
      const m = fm.instanceMatrix.array; let atTree = 0;
      for (let i = 0; i < fm.count; i++) {
        const ix = m[i * 16 + 12], iz = m[i * 16 + 14];
        if (Math.hypot(ix - T.x, iz - T.y) < 45) atTree++;
      }
      return { count: fm.count, atTargetTree: atTree, opacity: fm.material.opacity, transparent: fm.material.transparent };
    }, plan.tree.key, plan.tree);
    record('fadeExit', fadeExit);
    record('leg4-exit', { moved: leg4a.moved + leg4.moved, leg4aEndDist: leg4a.endDist, endDist: leg4.endDist });
    assert(leg4a.moved + leg4.moved > 60 && leg4.endDist < 45, 'walked out from behind tree (moved=' + (leg4a.moved + leg4.moved) + ', endDist=' + leg4.endDist + ')');
    await shotAt('exit-from-behind-walked');
  }

  // ---- perf: harness warmFrames — two matched samples, identical scene/camera/seed ----
  const wfIdle = await warmFrames('idle', { count: 120, warmup: 20 });
  await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n >= 45 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  const wfRepeat = await warmFrames('idle-repeat', { count: 120, warmup: 20 });
  record('perf', { A: wfIdle, B: wfRepeat });

  // ---- matched native visual views via shared harness visualShot contract ----
  // Real closure-backed WorldLife getters + HUD/lighting, no facade writes,
  // transient/float quiet enforced by the helper. Hero genuinely positioned
  // beside each target; projection is framing only — images inspected by hand.
  const VS_HEIGHT = { 'props/tree-pine': 8, 'props/tree-pine-2': 8, 'props/tree-yew': 8, 'props/tree-willow': 7, 'props/tree-magic': 8,
    'props/grass-clump-tall': 1.5, 'props/rocks-mossy-boulders': 3, 'props/cliff-outcrop': 4,
    'props/fallen-log': 1.5, 'props/fishing-dock': 1.5, 'ore-node': 2 };
  const vsName = { 'props/tree-pine': 'vs-pine', 'props/tree-pine-2': 'vs-pine2', 'props/tree-yew': 'vs-yew', 'props/tree-willow': 'vs-willow',
    'props/tree-magic': 'vs-magic', 'props/grass-clump-tall': 'vs-grass', 'props/rocks-mossy-boulders': 'vs-boulders',
    'props/cliff-outcrop': 'vs-outcrop', 'props/fallen-log': 'vs-log', 'props/fishing-dock': 'vs-dock', 'ore-node': 'vs-ore' };
  const vsViews = [];
  // reviewer-selected oak (2338,8565): matched views, hero genuinely beside trunk.
  // Native camera is fixed at hero+(0,+285,+295) looking -y, so the target must
  // sit in front of the hero (tree.y < hero.y). Behind/occlusion is covered by
  // the real walked behind-tree sequence above (generic shots, both runs).
  const so = selOak;
  // Candidate vantage offsets relative to the target (hero SOUTH of tree, since
  // native camera sits north/above hero looking -y). First candidate is the
  // intended framing; the rest are deterministic fallbacks so the shared
  // 16px safe-margin projection contract is satisfiable at 844x390.
  const vsOak = [
    { name: 'vs-oak-front', cands: [[0, 55], [0, 80], [12, 68], [-12, 68], [0, 105], [0, 130]], label: 'selected oak trunk near (2338,8565), front view' },
    { name: 'vs-oak-side', cands: [[85, 30], [70, 55], [95, 60], [110, 80], [60, 45], [85, 95]], label: 'selected oak trunk near (2338,8565), side view' },
    { name: 'vs-oak-exit', cands: [[-45, 95], [-60, 75], [-30, 115], [-70, 100], [-45, 135], [-25, 90]], label: 'selected oak trunk near (2338,8565), exit view' },
  ];
  const settleFrames = (n) => page.evaluate((k) => new Promise((r) => { let i = 0; const f = () => (++i >= k ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n || 25);
  // Replicates visual-proof's inside() projection test for the CURRENT settled
  // camera: target world point AND hero rig must be inside the 16px safe margin.
  const projOk = (tw) => page.evaluate((w) => {
    const cam = RS.Scene3D.camera; if (!cam || !window.THREE) return false;
    const v = new THREE.Vector3();
    const inside = (q) => { v.set(q[0], q[1], q[2]).project(cam); const sx = (v.x + 1) * innerWidth / 2, sy = (1 - v.y) * innerHeight / 2; return sx >= 16 && sx <= innerWidth - 16 && sy >= 16 && sy <= innerHeight - 16 && v.z >= -1 && v.z <= 1; };
    const rig = RS.Scene3D.playerRig && RS.Scene3D.playerRig.root;
    const hw = rig && rig.getWorldPosition ? rig.getWorldPosition(new THREE.Vector3()).toArray() : null;
    return inside(w) && (!hw || inside(hw));
  }, tw);
  const arrive = async (tx, ty, cands, tw) => {
    // deterministic: for each candidate vantage, teleport facing the target,
    // verify the player actually landed AND the shared projection contract holds
    for (const [dx, dy] of cands) {
      const px = tx + dx, py = ty + dy;
      await teleport(px, py, Math.atan2(ty - py, tx - px));
      await settleFrames(25);
      const pp = await page.evaluate(() => ({ x: __game.player.x, y: __game.player.y }));
      if (Math.hypot(pp.x - px, pp.y - py) > 6) continue;
      if (await projOk(tw)) return { x: Math.round(px), y: Math.round(py) };
    }
    return null;
  };
  const vsOakUsed = [];
  for (const v of vsOak) {
    const alt = await page.evaluate((t) => RS.Scene3D.terrainY(t.x, t.y), { x: so.x, y: so.y });
    // try trunk-frame heights top-down; keep the highest that projects in-margin
    let placed = null, usedWorld = null;
    for (const h of [7, 5, 3.5]) {
      placed = await arrive(so.x, so.y, v.cands, [so.x, alt + h, so.y]);
      if (placed) { usedWorld = [so.x, alt + h, so.y]; break; }
    }
    assert(placed, 'visual view reachable: ' + v.name);
    await vsShot(v.name, { label: v.label, world: usedWorld });
    vsOakUsed.push({ name: v.name, hero: placed, world: usedWorld });
    vsViews.push(v.name);
  }
  record('vsOakViews', vsOakUsed);
  // representative unchanged atlas consumers at gameplay scale
  const tour = await page.evaluate(() => {
    const keys = ['props/tree-pine', 'props/tree-pine-2', 'props/tree-yew', 'props/tree-willow', 'props/tree-magic',
      'props/grass-clump-tall', 'props/rocks-mossy-boulders', 'props/cliff-outcrop',
      'props/fallen-log', 'props/fishing-dock'];
    const found = {};
    for (const k of keys) {
      const p = __game.world.props.find((q) => q.key === k);
      if (p) found[k] = { x: Math.round(p.x), y: Math.round(p.y) };
    }
    const ore = (__game.world.mountainProps || []).find((n) => n.kind === 'ore');
    if (ore) found['ore-node'] = { x: Math.round(ore.x), y: Math.round(ore.y) };
    return found;
  });
  record('tourPositions', tour);
  const tourCands = [[38, 38], [55, 55], [30, 60], [60, 30], [75, 75], [0, 65], [65, 0], [45, 90], [25, 85]];
  for (const k of Object.keys(tour)) {
    const name = vsName[k];
    if (!name) continue;
    const t = tour[k];
    const alt = await page.evaluate((q) => RS.Scene3D.terrainY(q.x, q.y), t);
    const hFull = VS_HEIGHT[k] || 2;
    let placed = null, tw = null;
    for (const h of [hFull, hFull * 0.6, 3]) {
      tw = [t.x, alt + h, t.y];
      placed = await arrive(t.x, t.y, tourCands, tw); // hero faces prop, projection-verified
      if (placed) break;
    }
    assert(placed, 'visual view reachable: ' + name);
    await vsShot(name, { label: k + ' shared nature atlas instance', world: tw });
    vsViews.push(name);
  }
  record('visualViews', vsViews);
  assert(vsViews.includes('vs-pine') && vsViews.length >= 13, 'matched visual view set captured (' + vsViews.length + ')');

  // ---- runtime byte identity of served nature assets ----
  const split=process.env.CANDIDATE==='1'
  const served = await page.evaluate(async split => {
    const urls = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('nature/'));
    const hashOf = async (u) => {
      const r = await fetch(u, { cache: 'no-store' });
      if(!r.ok)throw Error(u+' HTTP '+r.status)
      const buf = await r.arrayBuffer();
      const d = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
    };
    const base = location.origin + '/assets/models/';
    const wanted = ['nature/tree_oak.glb', 'nature/tree_pine.glb', 'nature/tree_pine2.glb',
      'nature/tree_yew.glb', 'nature/tree_willow.glb', 'nature/tree_magic.glb', 'nature/boulder.glb',
      'nature/nature_atlas.png', 'nature/nature_normal.png'];
    if(split)wanted.push('nature/oak_pine_atlas.png','nature/oak_pine_normal.png')
    const hashes = {};
    for (const w of wanted) {
      try { hashes[w] = await hashOf(base + w); } catch (e) { hashes[w] = 'ERR:' + e.message; }
    }
    return { resourceUrls: urls.slice(0, 40), resourceCount: urls.length, hashes };
  },split);
  record('served', served);
  record('decodedTreeMaps', await require('./tree-binding.js')(page,split));

  // ---- material/texture binding sanity on live tree meshes ----
  const binding = await page.evaluate(() => {
    const s3d = RS.Scene3D;
    const fm = s3d._fadeMeshes['props/tree-oak'];
    const mat = fm && fm.material;
    const out = { hasFadeMat: !!mat, swayUniforms: !!(mat && mat.userData && mat.userData.sway) };
    let found = null;
    const check = (m) => {
      if (found || !m || !m.map || !m.map.image || m.map.image.width !== 1024 || m.map.image.height !== 1024) return;
      found = { mapW: m.map.image.width, mapH: m.map.image.height, hasNormal: !!m.normalMap,
        normalColorSpace: m.normalMap ? (m.normalMap.colorSpace || ('enc:' + m.normalMap.encoding)) : null,
        mapColorSpace: m.map.colorSpace || ('enc:' + m.map.encoding),
        transparent: !!m.transparent, alphaTest: m.alphaTest, side: m.side };
    };
    s3d.propGroup.traverse((o) => {
      if (found) return;
      if (o.isMesh || o.isInstancedMesh) check(Array.isArray(o.material) ? o.material[0] : o.material);
    });
    out.atlasMesh = found;
    return out;
  });
  record('binding', binding);
  record('envShots', envShots);

  record('errors', errors);
  assert(errors.length === 0, 'no page/console errors during full run (' + errors.length + ')');
  record('done', true);
};
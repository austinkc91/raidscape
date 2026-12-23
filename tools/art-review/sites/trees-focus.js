'use strict'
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

  const overlays=()=>['hint','levelup-banner','world-event-banner','rare-whisper','rs-prog-toasts'].filter(id=>{
    const el=document.getElementById(id);
    if(!el||(id==='rs-prog-toasts'&&!el.children.length))return false;
    for(let p=el;p;p=p.parentElement){
      const cs=getComputedStyle(p);
      if(cs.display==='none'||cs.visibility==='hidden'||Number(cs.opacity)===0)return false;
    }
    return !!el.getClientRects().length;
  });
  const quiet=async name=>{
    const start=wall.now();let clear=0,active=[];const keys=[];let previous=null;
    while(wall.now()-start<30000){
      active=await page.evaluate(overlays);
      if(active.includes('hint')){
        const hint=await page.evaluate(()=>{
          const el=document.getElementById('hint');
          if(!el||el.classList.contains('hidden')||el.classList.contains('fading'))return null;
          const text=el.textContent.trim().slice(0,180);
          return (el.classList.contains('guide')||/FIRST RAID|TUTORIAL/i.test(text))?{text,classes:el.className,clock:RS.WorldLife.getEnvironment().clockText}:null;
        })
        if(hint&&hint.text!==previous&&keys.length<3){
          // UI.init registers a keydown listener for dismissHint, including KeyU.
          await page.keyboard.press('KeyU');
          keys.push(hint);previous=hint.text
          record('tutorialKeyU:'+name+':'+keys.length,hint)
        }
      }
      const floats=await page.evaluate(()=>RS.Render.getFloatRects().length)
      clear=active.length||floats?0:clear+1;
      if(clear>=4){record('quiet:'+name,{keys,elapsed:wall.now()-start,clear,active,floats});return;}
      await delay(220);
    }
    record('overlays:'+name,active);
    throw Error('Transient overlay did not settle at '+name+': '+active.join(','));
  };
  const wall=require('node:perf_hooks').performance
  const {waitClock}=require('./tree-clock.js')
  await waitFor(()=>['nature/tree_oak','nature/tree_pine','nature/tree_pine2','nature/boulder'].every(k=>RS.ModelLibrary.isReady(k)),45000)
  const specs=await page.evaluate(require('./subjects.js'))
  const slots=['10:05','11:00','11:55','12:50']
  record('subjects',specs)
  const shotAt=async name=>{await quiet(name);await shot(name)}
  const warm={view:'warm',x:2444,y:8671}
  await teleport(warm.x,warm.y,0)
  await quiet('warm')
  const edge=async(spec,slot)=>page.evaluate(waitClock,{slot,stage:'edge',spec})
  record('warmEdge',await edge(warm,'09:20'))
  for(const name of ['idle','idle-repeat'])await warmFrames(name,{count:120,warmup:20})
  await page.mouse.move(422,195)
  await page.mouse.wheel({deltaY:260})
  await waitFor(()=>__game.camera.userZoom===.7,5000)
  const names=[]
  for(const [i,spec] of specs.entries()){
    const name='vs-'+spec.name
    spec.view=name;spec.zoom=.7
    const slot=slots[i]
    await teleport(spec.x,spec.y,spec.a)
    await quiet(name)
    const details=await page.evaluate(q=>{
      const g=__game,s=RS.Scene3D,l=RS.ModelLibrary
      if(g.world.isBlocked(q.x,q.y,g.player.r)||!l.isReady(q.id))throw Error(q.name+' blocked or missing')
      const mesh=l.get(q.id).geometry
      const mat=new THREE.Matrix4(),matches=[]
      s.scene.traverseVisible(o=>{
        if(!o.isInstancedMesh||o.geometry!==mesh)return
        for(let j=0;j<o.count;j++){
          o.getMatrixAt(j,mat);mat.premultiply(o.matrixWorld)
          if(Math.abs(mat.determinant())<1e-9||Math.hypot(mat.elements[12]-q.target[0],mat.elements[14]-q.target[2])>1)continue
          const box=mesh.boundingBox||(mesh.computeBoundingBox(),mesh.boundingBox)
          const b=box.clone().applyMatrix4(mat)
          matches.push({matrix:mat.toArray(),bounds:[b.min.toArray(),b.max.toArray()],triangles:(mesh.index||mesh.attributes.position).count/3})
        }
      })
      return {matches,hero:s.playerScreen(g.player),cam:s.camera.position.toArray()}
    },spec)
    assert.equal(details.matches.length,1,name+' requires one live instance')
    record('instance:'+name,details)
    const clk=await edge(spec,slot)
    const snap=await visualShot(name,{label:spec.id+' placed instance',world:spec.target},{timeoutMs:20000})
    record('edge:'+name,clk)
    assert.equal(snap.after.env.clockText,slot)
    names.push(name)
  }
  record('visualViews',names)
  const restoredZoom=await page.evaluate(()=>RS.Scene3D.zoomBy(1/__game.camera.userZoom))
  assert(Math.abs(restoredZoom-1)<.00001)
  record('walkZoom',restoredZoom)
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
    const fadeBehind = await page.evaluate(([k, T]) => {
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
    }, [plan.tree.key, plan.tree]);
    record('fadeBehind', fadeBehind);
    assert(fadeBehind.atTargetTree>0&&fadeBehind.transparent&&fadeBehind.opacity>0&&fadeBehind.opacity<1,'No translucent canopy at the walked tree');
    await shotAt('behind-tree-walked');

    // leg 4: walk back out via B (straight C->A would cross the trunk), canopy must return opaque
    const leg4a = await walk(plan.B.x, plan.B.y, { arrive: 26, timeout: 22000 });
    const leg4 = await walk(plan.A.x, plan.A.y, { arrive: 24, timeout: 22000 });
    await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n >= 30 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    const fadeExit = await page.evaluate(([k, T]) => {
      const fm = RS.Scene3D._fadeMeshes[k];
      if (!fm) return { count: -1 };
      const m = fm.instanceMatrix.array; let atTree = 0;
      for (let i = 0; i < fm.count; i++) {
        const ix = m[i * 16 + 12], iz = m[i * 16 + 14];
        if (Math.hypot(ix - T.x, iz - T.y) < 45) atTree++;
      }
      return { count: fm.count, atTargetTree: atTree, opacity: fm.material.opacity, transparent: fm.material.transparent };
    }, [plan.tree.key, plan.tree]);
    record('fadeExit', fadeExit);
    assert.equal(fadeExit.atTargetTree,0,'Canopy still translucent after exit');
    const restored=await page.evaluate(t=>{
      const e=RS.Scene3D._treeEntries.find(q=>q.geoKey===t.key&&Math.hypot(q.x-t.x,q.z-t.y)<1)
      if(!e||RS.Scene3D._faded.includes(e))return false
      const m=new THREE.Matrix4();e.mesh.getMatrixAt(e.idx,m)
      return Math.abs(m.determinant())>1e-8&&e.mesh.visible
    },plan.tree)
    record('restored',restored);assert(restored,'Original tree did not return')
    record('leg4-exit', { moved: leg4a.moved + leg4.moved, leg4aEndDist: leg4a.endDist, endDist: leg4.endDist });
    assert(leg4a.moved + leg4.moved > 60 && leg4.endDist < 45, 'walked out from behind tree (moved=' + (leg4a.moved + leg4.moved) + ', endDist=' + leg4.endDist + ')');
    await shotAt('exit-from-behind-walked');
  }

  assert.equal(errors.length,0)
  record('done',true)
}

'use strict';
// Corrected-cliff matched native scenario: E5 attempt5 scenario + visualShot views.
// Env: EXP_LABEL, EXP_VERTS (cliff_wall position count), EXP_SHA, EXP_ATLAS_SHA, EXP_NORMAL_SHA, EXP_GLB_BYTES
module.exports = async ({ page, shot, waitFor, teleport, assert, record, delay, seed, warmFrames, visualShot }) => {
  const E = process.env;
  const {waitClock,slots}=require('./shutter.js');
  const {performance:wall}=require('node:perf_hooks');
  record('clockPlan',slots);
  const probe=require('./cliff-probe.js'),plan=require('./plan.json');
  const index=E.EXP_LABEL==='corrected'?1:0, pin=plan.files[index];
  assert.equal(pin.file,E.EXP_SHA,'plan input identity');
  // Wait for the game's own transient UI lifecycle. Never modify the DOM.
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
  const expVerts = Number(E.EXP_VERTS), expBytes = Number(E.EXP_GLB_BYTES);

  await waitFor(() => window.__game && window.__game.screen === 'raid', 60000);
  record('seed', seed);
  assert.equal(Number(seed),424,'seed mismatch');
  await waitFor(()=>window.RS.ModelLibrary.isReady('mountains/cliff_wall'),30000);

  // --- Facts: renderer, resources (URLs + byte identity), scene bindings, density ---
  const facts = await page.evaluate(async () => {
    const RS = window.RS, S = RS.Scene3D;
    const gl = S.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
    // network resources for mountains
    const res = performance.getEntriesByType('resource').filter(r => r.name.includes('/mountains/'))
      .map(r => ({ url: r.name.split('/assets/')[1] || r.name, bytes: r.transferSize }));
    const sha = async (url) => {
      const r = await fetch(url, { cache: 'no-store' }); if(r.status!==200) throw Error(url+' failed'); const b=await r.arrayBuffer();
      const h = await crypto.subtle.digest('SHA-256', b);
      return Array.from(new Uint8Array(h)).map(x => x.toString(16).padStart(2, '0')).join('') + ':' + b.byteLength;
    };
    const dl = await sha('assets/models/mountains/cliff_wall.glb');
    const da = await sha('assets/models/mountains/mountain_atlas.png');
    const dn = await sha('assets/models/mountains/mountain_normal.png');
    // scene geometry survey (static models merge; instances share geometry uuid)
    const seen = new Map(), meshes = [];
    S.scene.traverse(o => { if (o.isMesh && o.geometry && o.geometry.isBufferGeometry) meshes.push(o); });
    for (const m of meshes) {
      if (!seen.has(m.geometry.uuid)) {
        const bb = m.geometry.boundingBox || new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position);
        seen.set(m.geometry.uuid, {
          pos: m.geometry.attributes.position.count,
          idx: m.geometry.index ? m.geometry.index.count : 0,
          size: [+(bb.max.x - bb.min.x).toFixed(2), +(bb.max.y - bb.min.y).toFixed(2), +(bb.max.z - bb.min.z).toFixed(2)],
          min: [+bb.min.x.toFixed(2), +bb.min.y.toFixed(2), +bb.min.z.toFixed(2)],
          uses: 0, mat: null,
        });
      }
      const g = seen.get(m.geometry.uuid); g.uses++;
      if (!g.mat && m.material) {
        const mt = Array.isArray(m.material) ? m.material[0] : m.material;
        g.mat = {
          rough: mt.roughness, metal: mt.metalness,
          mapEnc: mt.map ? mt.map.encoding : null,
          nrmEnc: mt.normalMap ? mt.normalMap.encoding : null,
          nrmScale: mt.normalScale ? [mt.normalScale.x, mt.normalScale.y] : null,
        };
      }
    }
    const geoms = Array.from(seen.entries()).map(([uuid, g]) => ({ uuid: uuid.slice(0, 8), ...g }));
    const cliff = geoms.filter(g => g.uuid===RS.ModelLibrary.get('mountains/cliff_wall').geometry.uuid.slice(0,8) && Math.abs(g.size[0] - 511.73) < 3 && Math.abs(g.size[1] - 564.48) < 3 && Math.abs(g.size[2] - 344.94) < 3);
    const tall = geoms.filter(g => g.size[0] > 525 && g.size[0] < 600);
    const info = S.renderer.info;
    return {
      rendererStr, resources: res, dl, da, dn,
      cliffGeoms: cliff, tallCount: tall.length, geomCount: geoms.length, meshCount: meshes.length,
      render: { calls: info.render.calls, tris: info.render.triangles },
      memory: { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs.length },
      fallback: !S.renderer || !gl,
    };
  });
  assert(/Metal/i.test(facts.rendererStr)&&!/SwiftShader|Software|llvmpipe/i.test(facts.rendererStr),'requires native Metal');
  record('renderer', facts.rendererStr);
  record('fallback', facts.fallback);
  record('mountainResources', facts.resources); // resource buffer may overflow; fetch identity below is authoritative
  record('cliffWall', facts.dl); record('atlas', facts.da); record('normalMap', facts.dn);
  record('cliffGeoms', facts.cliffGeoms); record('tallGeoms', facts.tallCount);
  record('sceneDensity', { geoms: facts.geomCount, meshes: facts.meshCount, calls: facts.render.calls, tris: facts.render.tris, mem: facts.memory });
  assert.equal(facts.fallback, false, 'fallback renderer refused');
  assert.equal(facts.dl, `${E.EXP_SHA}:${expBytes}`, 'served cliff_wall.glb byte identity');
  assert.equal(facts.da.split(':')[0], E.EXP_ATLAS_SHA, 'served atlas byte identity');
  assert.equal(facts.dn.split(':')[0], E.EXP_NORMAL_SHA, 'served normal byte identity');
  assert(facts.cliffGeoms.length >= 1, 'no cliff_wall geometry in scene');
  assert.equal(facts.cliffGeoms[0].pos, expVerts, `cliff_wall scene position count != ${expVerts} (loader de-indexes: tris*3)`);
  assert(facts.cliffGeoms.every(g => g.uses >= 2), 'cliff_wall not repeated across joins');
  assert.equal(facts.cliffGeoms[0].mat.nrmEnc, 3000, 'normal map not LinearEncoding (3000)');
  assert.equal(facts.cliffGeoms[0].mat.mapEnc, 3001, 'atlas not sRGB (3001)');
  assert.equal(facts.cliffGeoms[0].mat.metal, 0, 'metalness not zeroed');
  assert(Math.abs(Math.abs(facts.cliffGeoms[0].mat.nrmScale[0]) - Number(E.EXP_NRMS)) < 0.01, 'normal scale != authored value');

  // --- Pinecrest Gap: real cliff_wall south wall, arch/cairn/ore-ledge/tall-wall context ---
  const P = [[10560, 2890, 1.5708, 'pinecrest-southwall'], [10240, 2830, 0.4, 'pinecrest-arch-joins'],
             [10880, 2940, -1.2, 'pinecrest-eastwall'], [10560, 3150, 3.1416, 'pinecrest-wall-backside']];
  for (const [x, y, a, name] of P) {
    const ok = await teleport(x, y, a);
    assert(ok, 'teleport failed ' + name);
    await delay(350); await quiet(name); await shot(name);
    if (name === 'pinecrest-southwall' || name === 'pinecrest-arch-joins') {
      const spec=plan.poses.find(p=>p.view===name);
      assert(spec&&spec.x===x&&spec.y===y&&spec.angle===a,'pose missing');
      const slot=slots[name];
      const preparation=await page.evaluate(waitClock,{slot,stage:'prepare',spec});
      record('preparation:'+name,preparation);
      const before=await page.evaluate(probe,{spec,pin,index});
      record('cliffBefore:'+name,before);
      assert.equal((await page.evaluate(overlays)).length,0,name+' overlay before shutter');
      // Do all expensive raycasts BEFORE waiting on the edge. No round-trip
      // between successful edge detection and the broker's original visualShot.
      const edge=await page.evaluate(waitClock,{slot,stage:'edge',spec});
      const start=wall.now();let visual
      try{
        visual=await visualShot(name+'-vis',{label:'Pinecrest Gap cliff_wall face '+before.face+' at '+name,world:before.world},{timeoutMs:20000});
      }finally{
        record('clockEdge:'+name,edge);
        record('shutterWallMs:'+name,wall.now()-start);
      }
      // Some broker builds return only file/after. The canonical full
      // visual-proof record is independently mandatory in check-pair.js.
      assert.equal(visual.after.env.clockText,slot,'broker ended outside slot');
      if(visual.before)assert.equal(visual.before.env.clockText,slot,'broker began outside slot');
      record('coherent:'+name,{slot,file:visual.file});

      assert.equal((await page.evaluate(overlays)).length,0,name+' overlay after shutter');
      const after=await page.evaluate(probe,{spec,pin,index});
      record('cliffAfter:'+name,after);
      assert.equal(after.face,before.face,'triangle changed');
      assert.equal(after.instance,before.instance,'instance changed');
      assert(after.cam.every((v,i)=>Math.abs(v-before.cam[i])<1),'camera moved during capture');
    }
  }
  // --- Frostpeak Pass: west cliff_wall + joins + tall summit wall beyond ---
  const F = [[18910, 1370, -1.5708, 'frostpeak-westwall'], [19230, 1310, 0.2, 'frostpeak-joins'], [18610, 1480, 2.6, 'frostpeak-backside']];
  for (const [x, y, a, name] of F) {
    const ok = await teleport(x, y, a);
    assert(ok, 'teleport failed ' + name);
    await delay(350); await quiet(name); await shot(name);
  }

  // --- Real input traversal along the pass (no teleports): walk east through Pinecrest ---
  // Movement is screen-relative (input.js: D=+x), aim angle only affects facing.
  assert(await teleport(9950,2770,.24),'walk approach failed');
  await delay(300)
  const observe=()=>page.evaluate(()=>{
    const g=window.__game,p=g.player;
    return {x:p.x,y:p.y,screen:g.screen,alive:p.alive,keyD:g.input.keys.has('KeyD'),
      at:performance.now(),clock:RS.WorldLife.getEnvironment().clockText,
      blocked:g.world.isBlocked(p.x,p.y,p.r),facingActive:g.camera.facingActive}
  })
  const before=await observe()
  assert(before.alive&&!before.keyD&&before.screen==='raid','invalid traversal origin')
  const samples=[]
  const down=wall.now()
  try{
    await page.keyboard.down('KeyD')
    const deadline=wall.now()+1600
    do{
      const row=await observe()
      samples.push(row)
      const left=deadline-wall.now()
      if(left<=0)break
      await delay(Math.min(130,left))
    }while(wall.now()<deadline)
  }finally{
    await page.keyboard.up('KeyD')
  }
  const heldMs=wall.now()-down
  await delay(200)
  const after=await observe()
  const walked=Math.hypot(after.x-before.x,after.y-before.y)
  record('walk',{before,after,walked,heldMs,samples})
  assert(samples.length>=2&&samples.every(s=>s.keyD&&s.alive&&s.screen==='raid'),'KeyD or raid lost during walk')
  assert(after.alive&&!after.keyD&&after.screen==='raid','walk left raid or key did not release')
  assert(samples.some(s=>s.x-before.x>0)&&after.x>before.x&&walked>90,'genuine KeyD east traversal stalled: '+walked)
  await quiet('pinecrest-walked'); await shot('pinecrest-walked');

  // --- Timing: shared warmFrames native-raf-v1 sampler, matched scene/camera ---
  await teleport(10560, 2890, 1.5708);
  // Resource-timing buffer overflows in this dense scene; warm on scene geometry presence instead.
  await waitFor(() => {
    const S = window.RS && window.RS.Scene3D; if (!S || !S.scene) return false;
    let found = false;
    S.scene.traverse(o => { if (!found && o.isMesh && o.visible && o.geometry===window.RS.ModelLibrary.get('mountains/cliff_wall').geometry && o.geometry.isBufferGeometry) { const b = o.geometry.boundingBox || new THREE.Box3().setFromBufferAttribute(o.geometry.attributes.position); if (Math.abs((b.max.x - b.min.x) - 511.73) < 3) found = true; } });
    return found;
  }, 20000);
  await delay(1500); // warm shaders/uploads
  const summary = await warmFrames('idle', { count: 120, warmup: 20 });
  record('warmSummary', summary);
  // Stall floor only (host load ~9 during attempt4 makes absolute p50 machine-state-dominated;
  // asset regression is judged by matched pair ratios + renderer counters, not this floor).
  assert(summary.frame_ms.p50 < 400, `p50 frame time ${summary.frame_ms.p50}ms indicates real stall (<2.5fps)`);
  // Matched repeat control after longer settle (guards against transient low-density windows)
  await delay(2500);
  const liveInfo = await page.evaluate(() => {
    const i = window.RS.Scene3D.renderer.info;
    return { calls: i.render.calls, tris: i.render.triangles };
  });
  record('liveInfoPreIdle2', liveInfo);
  const summary2 = await warmFrames('idle2', { count: 120, warmup: 20 });
  record('warmSummary2', summary2);
  assert(summary2.calls.p50 > 100, `idle2 scene density too low (calls p50 ${summary2.calls.p50})`);
  record('label', E.EXP_LABEL);
};
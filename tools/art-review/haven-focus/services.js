'use strict'
// Actual placements and fixed game-camera poses found by seed 424 survey.
const poses=require('./poses.json'), inspect=require('./check'), {verify}=require('./guards')
const hud=require('./hud')
const CAND = process.env.CANDIDATE === '1';
const EXP_TRIS = CAND ? [1020, 1037, 1180] : [5634, 4220, 3572];
const IDS = ['props/haven_bank_booth', 'props/haven_market_stall', 'props/haven_smithy_forge'];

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
  const hubCols = await page.evaluate(() => (window.__game.world.colliders || [])
    .filter(c => c.havenHub).map(c => [Math.round(c.x), Math.round(c.y), c.r]));
  record('hubColliderCount', hubCols.length);
  assert.equal(hubCols.length, 50, 'hub colliders 50');

  await page.mouse.move(422,195)
  await page.mouse.wheel({deltaY:260})
  await waitFor(()=>__game.camera.userZoom===.7,5000)
  const zoom=await page.evaluate(()=>__game.camera.userZoom)
  record('userZoom',zoom)
  assert.equal(zoom,.7,'Production zoom')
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


  for (const v of poses) {
    const {name,id,clock,target,dx,dy,angle}=v
    const label=name+' · actual '+id
    const t=await teleport(target[0]+dx,target[2]+dy,angle)
    record('cam-' + name, { camera: t.camera, rig: t.rig, px: t.x, py: t.y, angle: t.angle });
    assert.ok(t.camera && t.rig, 'camera+rig at ' + name);
    await delay(1300); // camera rig convergence (identical in both runs)
    const q = await settleQuiet(name, 12000);
    assert.ok(q.quiet, name + ' quiet before clock gate: ' + JSON.stringify(q));

    const settled=await page.evaluate(inspect,v)
    record('settled-'+name,settled)
    verify(v,settled)
    const guardHud=async(tag,bounds)=>{
      const visible=await page.evaluate(hud,bounds)
      record('hud-'+name+'-'+tag,visible)
      assert.ok(visible.some(x=>x.id==='hud-timer-panel'),'visible raid HUD')
      assert.ok(!visible.some(x=>x.overlap),name+' occluded by HUD '+JSON.stringify(visible.filter(x=>x.overlap)))
    }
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

    await guardHud('before',settled.bounds)
    record('target-'+name,{world:settled.aim,screen:settled.pixel})
    await visualShot(name,{label,world:settled.aim},{timeoutMs:20000})
    const proof=await page.evaluate(inspect,v)
    record('frame-'+name,proof)
    verify(v,proof)
    await guardHud('after',proof.bounds)
    assert.ok(proof.camera.every((x,i)=>Math.abs(x-settled.camera[i])<.25),name+' stationary camera')
    const sample = await warmFrames(name, {count:120,warmup:20});
    assert.ok(sample.frame_ms.p95 > 0, 'No real warm timing');
    console.log('VIEW OK ' + name + ' clock=' + env.clockText + ' weather=' + env.weather + ' zoom=' + zoom);
  }
  record('done',true);
  console.log('VISUAL TOUR ok');
};
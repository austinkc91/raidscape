'use strict';
// Task 30a–d native 844x390 evidence, adapted from the frozen attempt6.
// The hard candidate run tests the new assets. The baseline records the same
// probes and enforces the independent renderer, warm-frame and ray-hit checks
// in run-metal.sh. The two trees are measured at corresponding positions.
const HARD = false;
const P95_MAX = 260; // attempt6: attempt5 baseline observed p50 199.9/p95 200.1ms under 5Hz lease throttle; 260 = baseline p95 +30% headroom; paired gate is warm-frame-proof.js baseline-vs-candidate

const KINDS = [
  { id: 'sunken_hollow', kind: 'cave', wallKey: 'dungeons/wall_cave', glb: 'wall_cave.glb' },
  { id: 'haven_crypts', kind: 'crypt', wallKey: 'dungeons/wall_crypt', glb: 'wall_crypt.glb' },
  { id: 'stone_mine', kind: 'mine', wallKey: 'dungeons/wall_mine', glb: 'wall_mine.glb' },
];
// Safe poses (world 2D; 3D z == y). Dungeon world 2400x1860; at 844x390 the
// follow cam clamps to x∈[1136,1264], y∈[525,1335] (viewport 2272x1050), so
// poses must sit inside that band or the pitched frustum throws the hero
// off-screen (attempt4 root cause). Views face the wall runs head-on.
const POSES = {
  north: [1200, 640, -Math.PI / 2], // sanctum centre: 8-bay north run head-on
  side: [1160, 1000, -Math.PI / 2 - 0.45], // Prior side pose documents hero visibility only. Perimeter sides are outside the 844x390 frustum.
  ghost: [1040, 1540, -Math.PI / 2], // single exit post at supported 1.5x zoom
  restore: [1200, 1455, 0], // hall spawn: perf sample spot, no blocker on ray
};

module.exports = async function (ctx) {
  const { page, teleport, shot, waitFor, record, delay, assert, warmFrames } = ctx;
  const chk = (cond, msg, extra) => {
    if (HARD) assert(cond, msg + (extra !== undefined ? ' | ' + JSON.stringify(extra) : ''));
    else record('soft', { msg, pass: !!cond, extra: extra === undefined ? null : extra });
  };

  // Deterministic follow-camera placement on the game's LIVE cam object
  // (window.__game.camera, the instance Camera.update eases and syncCamera
  // reads each frame). Snapping Scene3D._lastCam alone is overwritten the
  // next frame by the game's own camera object (attempt4 baseline lesson).
  const snapCam = async () => page.evaluate(() => {
    const S = window.RS.Scene3D, g = window.__game, p = g.player;
    const cam = g.camera || S._lastCam;
    if (!cam) return { ok: false };
    cam.x = p.x + Math.cos(p.angle) * 30;
    cam.y = p.y + Math.sin(p.angle) * 30;
    if ('shakeX' in cam) { cam.shakeX = 0; cam.shakeY = 0; }
    if ('kickX' in cam) { cam.kickX = 0; cam.kickY = 0; }
    if ('trauma' in cam) cam.trauma = 0;
    cam.clampTo(g.world, S._w, S._h);
    S.syncCamera(cam);
    return { ok: true, cam: [Math.round(cam.x), Math.round(cam.y)] };
  });
  // Settled = hero genuinely inside the rendered frustum (playerScreen projects
  // through the live _vp; ok + in-bounds fractions) AND camera+projection stable
  // 6 frames. No analytic constants (attempt4's were wrong for the clamped rig).
  const settle = () => page.waitForFunction(() => {
    const S = window.RS.Scene3D, g = window.__game;
    const pr = S.playerScreen ? S.playerScreen(g.player) : null;
    const heroOk = !!(pr && pr.ok && pr.x > S._w * 0.12 && pr.x < S._w * 0.88 &&
      pr.headY > S._h * 0.06 && pr.headY < S._h * 0.8);
    const c = S.camera.position;
    const key = [pr ? pr.x : -1, pr ? pr.headY : -1, c.x, c.y, c.z].map(v => Math.round(v)).join(',');
    window.__set = window.__set || { key: '', n: 0 };
    if (key === window.__set.key) window.__set.n++;
    else { window.__set.key = key; window.__set.n = 0; }
    return heroOk && window.__set.n >= 6;
  }, { timeout: 40000 }).then(() => true).catch(async () => {
    // attempt6: same criteria, longer timeout (shared 5Hz-throttled lease machine;
    // receipt b052e1d5 timed out at 15s on the cave ghost pose) + diagnostics.
    try {
      const dbg = await page.evaluate(() => {
        const S = window.RS.Scene3D, g = window.__game;
        const pr = S.playerScreen ? S.playerScreen(g.player) : null;
        const c = S.camera.position;
        return { pr, cam: [c.x, c.y, c.z], set: window.__set, w: S._w, h: S._h };
      });
      record('settle-fail', dbg);
    } catch (e) { record('settle-fail', { error: String(e) }); }
    return false;
  });

  // Combat-free capture: record nearest foe; clear live foes if too close.
  const foes = () => page.evaluate(() => {
    const g = window.__game, p = g.player;
    const es = (g.combat && g.combat.enemies) || [];
    let min = -1, n = 0;
    for (const e of es) {
      const ex = e && (e.x !== undefined ? e.x : (e.pos && e.pos.x));
      const ey = e && (e.y !== undefined ? e.y : (e.pos && e.pos.y));
      if (typeof ex !== 'number' || typeof ey !== 'number') continue;
      if (e.hp !== undefined && e.hp <= 0) continue;
      n++;
      const d = Math.hypot(ex - p.x, ey - p.y);
      if (min < 0 || d < min) min = d;
    }
    return { n, min: min < 0 ? -1 : Math.round(min) };
  });
  const clearFoes = () => page.evaluate(() => {
    const g = window.__game;
    const es = (g.combat && g.combat.enemies) || [];
    const n = es.length;
    es.length = 0;
    return n;
  });

  const waitToastsClear = async () => page.waitForFunction(() => {
    const vis = el => !!el && el.offsetParent !== null && el.children.length > 0;
    return !vis(document.getElementById('rs-prog-toasts')) &&
           !vis(document.getElementById('world-event-banner')) &&
           !vis(document.getElementById('levelup-banner')) &&
           !vis(document.getElementById('rare-whisper'));
  }, { timeout: 6000 }).catch(() => {});

  // Transient toast/banner DOM is presentation noise for a wall-review frame;
  // hide for the shutter and restore after (identical in baseline + candidate).
  const hideOverlays = () => page.evaluate(() => {
    window.__ov = window.__ov || {};
    for (const id of ['rs-prog-toasts', 'world-event-banner', 'levelup-banner', 'rare-whisper']) {
      const el = document.getElementById(id);
      if (el && window.__ov[id] === undefined) { window.__ov[id] = el.style.display; el.style.display = 'none'; }
    }
  });
  const showOverlays = () => page.evaluate(() => {
    for (const id of Object.keys(window.__ov || {})) {
      const el = document.getElementById(id);
      if (el) el.style.display = window.__ov[id];
    }
    window.__ov = {};
  });

  // Game-identical visibility probe: ray from camera to hero head; every hit
  // mesh must be in Scene3D._occlFaded (ghosted) for the hero to be readable.
  const probeHero = () => page.evaluate(() => {
    const S = window.RS.Scene3D, g = window.__game, THREE = window.THREE;
    const root = S.playerRig && S.playerRig.root;
    const pr = S.playerScreen ? S.playerScreen(g.player) : null;
    const out = { heroOk: !!(pr && pr.ok), x: pr ? Math.round(pr.x) : -1, headY: pr ? Math.round(pr.headY) : -1,
      hits: [], fadedCount: (S._occlFaded || []).length, cam: null };
    if (!root || !S.camera) return out;
    out.rig = root.position.toArray().map(v => Math.round(v));
    out.rigVis = root.visible;
    out.cam = [Math.round(S.camera.position.x), Math.round(S.camera.position.y), Math.round(S.camera.position.z)];
    out.w = S._w; out.h = S._h;
    const ray = new THREE.Ray(), pt = new THREE.Vector3();
    ray.origin.copy(S.camera.position);
    pt.set(root.position.x, root.position.y + 34, root.position.z);
    ray.direction.copy(pt).sub(ray.origin);
    const dist = ray.direction.length();
    ray.direction.normalize();
    const rc = new THREE.Raycaster();
    rc.set(ray.origin, ray.direction);
    rc.near = 1; rc.far = Math.max(1, dist - 55);
    const faded = new Set(S._occlFaded || []);
    for (const arr of [S._propMeshes || [], S._structMeshes || []]) {
      for (const m of arr) {
        if (!m.visible || !m.material) continue;
        if (rc.intersectObject(m, false).length) {
          out.hits.push({ name: m.name || '(anon)', instanced: !!m.isInstancedMesh, count: m.count || 1, faded: faded.has(m) });
        }
      }
    }
    return out;
  });

  // teleport + deterministic camera + combat-free settle
  const pose = async (name, label) => {
    const [x, y, a] = POSES[name];
    const zoom = name === 'ghost' ? 1.5 : 1;
    const zoomed = await page.evaluate(z => {
      const cam = window.__game.camera;
      return cam.zoomBy(z / cam.userZoom);
    }, zoom);
    chk(Math.abs(zoomed-zoom)<1e-6, name+' supported camera zoom', zoomed);
    const tp = await teleport(x, y, a);
    await delay(200);
    const occupied = await page.evaluate(()=>window.__game.world.isBlocked(window.__game.player.x,window.__game.player.y,window.__game.player.r));
    chk(!occupied, name+' standing position clear', tp);
    const f0 = await foes();
    const cleared = await clearFoes(); // always clear: camps are lasting-loot only,
    await snapCam();                   // capture must be combat-free deterministically
    const settled = await settle();
    await waitToastsClear();
    let f1 = await foes();
    if (f1.min >= 0 && f1.min < 250) { await clearFoes(); await delay(120); f1 = await foes(); }
    chk(settled, (label || name) + ': 3D camera settled on analytic follow rig (no mid-ease capture)');
    return { tp, foesBefore: f0, foesAfter: f1, cleared, settled };
  };

  for (const k of KINDS) {
    const entered = await page.evaluate(id => {
      const g = window.__game;
      if (g.insideDungeon && g.debugExitDungeon) g.debugExitDungeon();
      return g.enterDungeon({ dungeonId: id });
    }, k.id);
    chk(entered === true, 'entered dungeon ' + k.id, entered);
    await waitFor(() => window.__game.insideDungeon === true && window.__game.world && window.__game.world.isDungeon === true);
    await page.waitForFunction(key => {
      const rec = window.RS.ModelLibrary && window.RS.ModelLibrary.get(key);
      return rec && (rec.status === 'ready' || rec.status === 'error');
    }, { timeout: 30000 }, k.wallKey);
    const status = await page.evaluate(key => {
      const rec = window.RS.ModelLibrary.get(key);
      return { status: rec.status, file: rec.file, error: rec.error || null };
    }, k.wallKey);
    chk(status.status === 'ready', k.kind + ' wall model ready', status);
    chk(status.file === 'dungeons/' + k.glb, k.kind + ' wall loaded from ' + status.file, status);

    // kit wall batch must appear (prop chunks rebuild a frame after model settle)
    if (HARD) {
      await page.waitForFunction(() => {
        const S = window.RS.Scene3D;
        let found = false;
        S.scene.traverse(o => {
          if (found || !o.isMesh) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const mm of mats) if (mm && mm.name === 'RS_Dungeon_Kit') { found = true; break; }
        });
        return found;
      }, { timeout: 20000 }).catch(() => {});
    }

    // ---- material identity + per-instance world AABBs + legacy preservation
    await page.waitForFunction(kind => {
      const lib=window.RS.ModelLibrary,scene=window.RS.Scene3D.scene;
      return ['wall','arch_doorway','arch_exit','pillar'].every((part,i)=>{
        const rec=lib.get('dungeons/'+part+'_'+kind);
        if(!rec||rec.status!=='ready'||!rec.geometry)return false;
        let count=0;
        scene.traverse(o=>{if(o.geometry===rec.geometry)count+=o.count||1});
        return count===[18,2,1,12][i];
      });
    },{timeout:30000}, k.kind);
    const clearance = await page.evaluate(kind => {
      const g=window.__game,w=g.world,L=window.RS.ModelLibrary;
      const keys=['wall','arch_doorway','arch_exit','pillar'].map(n=>'dungeons/'+n+'_'+kind);
      const ready=keys.map(key=>L.get(key)?.status);
      const slots=keys.map(key=>{const a=L.get(key);if(!a)return null;let rows=0;
        window.RS.Scene3D.scene.traverse(o=>{if(o.geometry===a.geometry)rows+=o.count||1});
        return {key,rows,materials:a.materials.map(m=>[m.name,m.map?.image?.width,m.normalMap?.image?.width,m.uuid])}
      });
      const blocked=(x,y)=>w.isBlocked(x,y,g.player.r);
      const centers=[820,1160,1640].map(c=>Array.from({length:81},(_,i)=>c-40+i).filter(y=>blocked(1200,y)));
      const posts=[[1080,820],[1320,820],[1080,1160],[1320,1160],[1040,1680],[1360,1680],[235,650],[2165,650]].map(([x,y])=>blocked(x,y));
      return {ready,slots,centers,posts};
    }, k.kind);
    record(k.kind+'.collision-and-placement',clearance);
    chk(clearance.ready.every(v=>v==='ready')&&clearance.centers.every(v=>!v.length)&&clearance.posts.every(Boolean),'loaded kit with clear centerlines and blocked posts',clearance);
    chk(new Set(clearance.slots.flatMap(s=>s.materials.map(m=>m[3]))).size === 1,'all four architecture slots share one material');
    chk(clearance.slots.every((v,i)=>v&&v.rows===[18,2,1,12][i]&&v.materials.length===1&&v.materials[0][0]==='RS_Dungeon_Kit'&&v.materials[0][1]===1536&&v.materials[0][2]===1024),'each kit model has the expected multiplicity and maps',clearance);
    const inv = await page.evaluate(key => {
      const S = window.RS.Scene3D, THREE = window.THREE;
      const out = { mats: [], meshes: [], legacyMeshes: 0, legacySrc: null };
      const seenMat = new Set();
      const imgInfo = t => {
        const img = t && t.image;
        // GLTFLoader (vendor/GLTFLoader.js:2903) decodes GLB-embedded textures
        // via ImageBitmapLoader in Chromium: image is an ImageBitmap with
        // width/height but NO src/currentSrc/url. Identity is therefore proven
        // by (a) exact decoded dimensions asserted below, (b) the static
        // asset-test GLB URI->file mapping, and (c) the served-URL SHA-256 pin
        // fetch at the end of this scenario. Legacy props use plain
        // TextureLoader and keep a real src (asserted separately).
        const bitmap = !!(img && ((typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) || (typeof img.close === 'function' && !img.src)));
        return img ? { w: img.width, h: img.height, bitmap, src: String(img.currentSrc || img.src || img.url || '') } : null;
      };
      S.scene.traverse(o => {
        if (!o.isMesh || !o.geometry) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const isKit = mats.some(mm => mm && mm.name === 'RS_Dungeon_Kit');
        if (isKit && o.geometry !== window.RS.ModelLibrary.get(key).geometry) return;
        if (!isKit) {
          for (const mm of mats) {
            const src = mm && mm.map ? String((mm.map.image && (mm.map.image.currentSrc || mm.map.image.src)) || '') : '';
            if (/dungeon_atlas\.png/.test(src)) {
              out.legacyMeshes++;
              if (!out.legacySrc) out.legacySrc = src;
            }
          }
          return;
        }
        for (const mm of mats) {
          if (!mm || seenMat.has(mm.uuid)) continue;
          seenMat.add(mm.uuid);
          out.mats.push({ name: mm.name, opacity: mm.opacity, transparent: !!mm.transparent,
            map: imgInfo(mm.map), normalMap: imgInfo(mm.normalMap) });
        }
        const g = o.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        const bb = g.boundingBox;
        const m4 = new THREE.Matrix4(), v = new THREE.Vector3();
        o.updateWorldMatrix(true, false);
        const n = o.isInstancedMesh ? o.count : 1;
        const insts = [];
        for (let i = 0; i < n; i++) {
          if (o.isInstancedMesh) { o.getMatrixAt(i, m4); m4.premultiply(o.matrixWorld); }
          else m4.copy(o.matrixWorld);
          const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
          for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) {
            v.set(a ? bb.max.x : bb.min.x, b ? bb.max.y : bb.min.y, c ? bb.max.z : bb.min.z).applyMatrix4(m4);
            min[0] = Math.min(min[0], v.x); max[0] = Math.max(max[0], v.x);
            min[1] = Math.min(min[1], v.y); max[1] = Math.max(max[1], v.y);
            min[2] = Math.min(min[2], v.z); max[2] = Math.max(max[2], v.z);
          }
          insts.push({ min: min.map(n2 => Math.round(n2 * 10) / 10), max: max.map(n2 => Math.round(n2 * 10) / 10) });
        }
        out.meshes.push({ name: o.name || '(anon)', instanced: !!o.isInstancedMesh, count: n, insts });
      });
      return out;
    }, k.wallKey);
    record(k.kind + '.inventory', { mats: inv.mats, meshNames: inv.meshes.map(m => m.name + '×' + m.count),
      legacyMeshes: inv.legacyMeshes, legacySrc: inv.legacySrc });

    chk(inv.mats.length === 1 && inv.mats[0].name === 'RS_Dungeon_Kit',
      k.kind + ': exactly one kit material RS_Dungeon_Kit', inv.mats.map(m => m.name));
    const km = inv.mats[0] || {};
    chk(km.map && km.map.w === 1536 && km.map.h === 1536 && (km.map.bitmap || /dungeon-kit-albedo\.jpg$/.test(km.map.src || '')),
      k.kind + ': albedo map 1536x1536 dungeon-kit-albedo (ImageBitmap or src-matched)', km.map);
    chk(km.normalMap && km.normalMap.w === 1024 && km.normalMap.h === 1024 && (km.normalMap.bitmap || /dungeon-kit-normal\.jpg$/.test(km.normalMap.src || '')),
      k.kind + ': normal map 1024x1024 dungeon-kit-normal (ImageBitmap or src-matched)', km.normalMap);
    chk(km.opacity === 1 && !km.transparent, k.kind + ': kit material opaque by default', { o: km.opacity, t: km.transparent });
    chk(inv.legacyMeshes > 0 && /dungeon_atlas\.png/.test(inv.legacySrc || ''),
      k.kind + ': legacy RS_Dungeon atlas props still present (not swept)', { n: inv.legacyMeshes, src: inv.legacySrc });

    // ---- bay layout + mating seams from per-instance world AABBs
    const all = [];
    for (const m of inv.meshes) for (const it of m.insts) all.push(it);
    // attempt6 diagnostic: full per-instance AABB dump + finite guard (west seam
    // overlap came back NaN on run c83cfa11; insts were not recorded before).
    record('insts', { meshes: inv.meshes.map(m => ({ name: m.name, instanced: m.instanced, count: m.count })),
      insts: all.map((it, i) => ({ i, min: it.min, max: it.max,
        finite: it.min.every(Number.isFinite) && it.max.every(Number.isFinite) })) });
    const bad = all.map((it, i) => ({ i, it })).filter(o => !(o.it.min.every(Number.isFinite) && o.it.max.every(Number.isFinite)));
    chk(bad.length === 0, 'all wall-instance world AABBs finite', bad.map(o => o.i));
    const cx = it => (it.min[0] + it.max[0]) / 2, cz = it => (it.min[2] + it.max[2]) / 2;
    const north = all.filter(it => Math.abs(cz(it) - 330) < 60).sort((a, b) => a.min[0] - b.min[0]);
    const west = all.filter(it => Math.abs(cx(it) - 160) < 60).sort((a, b) => a.min[2] - b.min[2]);
    const east = all.filter(it => Math.abs(cx(it) - 2240) < 60).sort((a, b) => a.min[2] - b.min[2]);
    record(k.kind + '.rows', { north: north.length, west: west.length, east: east.length, total: all.length,
      northSpan: north.length ? [Math.round(north[0].min[0]), Math.round(north[north.length - 1].max[0])] : null });
    chk(all.length === 18 && north.length === 8 && west.length === 5 && east.length === 5,
      k.kind + ': 18 wall instances = 8 north + 5 west + 5 east bays', { total: all.length, north: north.length, west: west.length, east: east.length });
    const seamCheck = (row, axis, name) => {
      // axis 0 = x-run (north), axis 2 = z-run (sides); mating: slight overlap or <=3px gap
      for (let i = 1; i < row.length; i++) {
        const gap = row[i].min[axis] - row[i - 1].max[axis];
        chk(gap > -30 && gap < 3, k.kind + ' ' + name + ' seam ' + i + ': mating (gap ' + gap.toFixed(1) + ' in [-30,3))', { gap: +gap.toFixed(1) });
        // attempt6 fix: v5 wrote `1 - axis`, which is -1 for side rows (axis=2)
        // -> undefined -> NaN overlap (receipt 6fce4f72). North (axis 0) keeps the
        // height axis; side rows (axis 2) use x = wall depth as cross axis.
        const crossA = axis === 0 ? 1 : 0, d0 = row[i - 1].max[crossA] - row[i - 1].min[crossA], d1 = row[i].max[crossA] - row[i].min[crossA];
        const overlap = Math.min(row[i - 1].max[crossA], row[i].max[crossA]) - Math.max(row[i - 1].min[crossA], row[i].min[crossA]);
        chk(overlap >= 0.7 * Math.min(d0, d1), k.kind + ' ' + name + ' seam ' + i + ': cross-axis overlap >= 70%',
          { overlap: Number.isFinite(overlap) ? Math.round(overlap) : 'NaN', a: row[i - 1], b: row[i] });
      }
      for (const it of row) {
        chk(it.max[1] - it.min[1] > 150, k.kind + ' ' + name + ' bay full height (>150)', { h: Math.round(it.max[1] - it.min[1]) });
      }
    };
    seamCheck(north, 0, 'north');
    seamCheck(west, 2, 'west');
    seamCheck(east, 2, 'east');
    if (north.length === 8) {
      const span = north[7].max[0] - north[0].min[0];
      chk(span > 1900, k.kind + ': north run spans floor width (no missing bays)', { span: Math.round(span) });
    }

    // ---- capture A: north wall run (central bays head-on, combat-free)
    let pv = await pose('north', k.kind + ' north');
    record(k.kind + '.pose-north', pv);
    let vis = await probeHero();
    record(k.kind + '.north-visibility', { vis, foes: pv.foesAfter, tp: pv.tp });
    chk(vis.heroOk && vis.x > vis.w * 0.12 && vis.x < vis.w * 0.88 && vis.headY > 60 && vis.headY < vis.h * 0.72,
      k.kind + ' north: hero genuinely on-screen mid-frame (not just projected)', vis);
    chk(vis.hits.every(h => h.faded), k.kind + ' north: zero non-faded blockers camera->hero', vis.hits);
    chk(pv.foesAfter.min < 0 || pv.foesAfter.min > 250, k.kind + ' north: no foe within 250 (combat-free capture)', pv.foesAfter);
    await hideOverlays();
    await shot('wall-' + k.kind + '-north');
    await showOverlays();

    // ---- capture B: same side pose for historic comparison, no visible side wall
    pv = await pose('side', k.kind + ' side');
    record(k.kind + '.pose-side', pv);
    vis = await probeHero();
    record(k.kind + '.side-visibility', { vis, foes: pv.foesAfter, tp: pv.tp });
    chk(vis.heroOk && vis.x > vis.w * 0.12 && vis.x < vis.w * 0.88 && vis.headY > 60 && vis.headY < vis.h * 0.72,
      k.kind + ' side: hero genuinely on-screen mid-frame (not just projected)', vis);
    chk(vis.hits.every(h => h.faded), k.kind + ' side: zero non-faded blockers camera->hero', vis.hits);
    chk(pv.foesAfter.min < 0 || pv.foesAfter.min > 250, k.kind + ' side: no foe within 250 (combat-free capture)', pv.foesAfter);
    await hideOverlays();
    await shot('wall-' + k.kind + '-side');
    await showOverlays();

    // ---- occlusion ghost: single-instance blocker fades; distant kit batch stays opaque
    pv = await pose('ghost', k.kind + ' ghost');
    await snapCam();
    const ghost = await page.evaluate(key => {
      const S = window.RS.Scene3D;
      const faded = (S._occlFaded || []).map(m => ({
        name: m.name || '(anon)', instanced: !!m.isInstancedMesh, count: m.count || 1,
        origSaved: !!m.userData._occlOrigMat,
        ghosts: (m.userData._occlGhostMats ? (Array.isArray(m.userData._occlGhostMats) ? m.userData._occlGhostMats : [m.userData._occlGhostMats]) : [])
          .map(g => ({ opacity: g.opacity, transparent: !!g.transparent, depthWrite: !!g.depthWrite })),
      }));
      let kit = null;
      S.scene.traverse(o => {
        if (kit || !o.isMesh || o.geometry !== window.RS.ModelLibrary.get(key).geometry) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        if (mats.some(mm => mm && mm.name === 'RS_Dungeon_Kit')) {
          kit = { name: o.name || '(anon)', instanced: !!o.isInstancedMesh, count: o.count || 1,
            opacity: o.material.opacity, transparent: !!o.material.transparent,
            faded: (S._occlFaded || []).indexOf(o) >= 0 };
        }
      });
      return { faded, kit, occlActive: !!S._occlActive };
    }, k.wallKey);
    vis = await probeHero();
    record(k.kind + '.ghost', { ghost, vis });
    chk(ghost.faded.length >= 1, k.kind + ': near occluder ghosted (>=1 faded mesh at gate pose)', ghost.faded);
    chk(ghost.faded.every(f => f.ghosts.length >= 1 && f.ghosts.every(g => g.opacity === 0.10 && g.transparent && !g.depthWrite) && f.origSaved),
      k.kind + ': ghosts at opacity 0.10, transparent, no depth-write, originals saved', ghost.faded);
    chk(ghost.faded.every(f => !(f.instanced && f.count > 1)),
      k.kind + ': multi-instance batches never ghosted wholesale (batch guard)', ghost.faded);
    chk(ghost.kit && !ghost.kit.faded && ghost.kit.opacity === 1 && !ghost.kit.transparent,
      k.kind + ': distant kit wall batch stays fully opaque', ghost.kit);
    chk(vis.heroOk && vis.x>vis.w*.12 && vis.x<vis.w*.88 && vis.headY>60 && vis.headY<vis.h*.72 && vis.hits.length > 0 && vis.hits.every(h => h.faded),
      k.kind + ': hero readable THROUGH ghost at gate pose', vis);
    await hideOverlays();
    await shot('wall-' + k.kind + '-ghost');
    await showOverlays();

    // ---- restore on departure
    pv = await pose('restore', k.kind + ' restore');
    await delay(300);
    const restored = await page.evaluate(() => {
      const S = window.RS.Scene3D;
      return { fadedCount: (S._occlFaded || []).length,
        leftovers: (S._occlFaded || []).filter(m => m.userData && m.userData._occlOrigMat).length };
    });
    record(k.kind + '.restore', restored);
    chk(restored.fadedCount === 0 && restored.leftovers === 0, k.kind + ': fade fully restored after departure', restored);

    // ---- warm perf (canonical harness protocol; same sample names as baseline)
    const perf = await warmFrames(k.kind + '-idle', { count: 120, warmup: 20 });
    record(k.kind + '.perf', perf);
    const pf = perf || {};
    const ms = pf.frame_ms || {};
    chk((pf.count || 0) >= 120 && ms.p95 > 0, k.kind + ': warm sample recorded', pf);
    chk((ms.p95 || 1e9) < P95_MAX, k.kind + ' warm p95 < ' + P95_MAX + 'ms (shared-machine load gate)', ms);

    await page.evaluate(() => window.__game.debugExitDungeon());
    await waitFor(() => window.__game.insideDungeon === false);
    await delay(400);
  }

  // ---- network identity: owned files served 200, byte-identical to pins
  // (candidate-only: baseline tree has no kit files by design; fetching them
  //  there logs 404 console errors which the harness treats as runtime errors)
  const need = HARD ? [
    { u: '/assets/models/dungeons/wall_cave.glb', bytes: 124516, sha: '1356a26a71d1b084feeda0ad7abce2f43eefbafc54134b9bf8941bf54c074fea' },
    { u: '/assets/models/dungeons/wall_crypt.glb', bytes: 138820, sha: '827d3f556419a6da9aecf22c177f25d80a5ca3eeeded69bbdc84bb3f993dcc2a' },
    { u: '/assets/models/dungeons/wall_mine.glb', bytes: 151824, sha: 'b6847249b896f9422d2f208e2645a025ef7130cff3d8308a12b1f092275c488c' },
    { u: '/assets/models/dungeon-kit/dungeon-kit-albedo.jpg', bytes: 337518, sha: 'c881cdf34be67b636ceff4bc11ca0c5b2fc8782a120ba0e67ef433b60f2fd6bc' },
    { u: '/assets/models/dungeon-kit/dungeon-kit-normal.jpg', bytes: 254071, sha: '263d4b01ea63535d354a6b6f0097969785db653f351acad4d5af8070c5ff2cb6' },
    { u: '/assets/models/dungeons/arch_doorway_cave.glb', bytes: 113620, sha: '19d5f9247c8fe9681bbec10c90e81796dca8eeaf8d7ff0ce14259bc33950a643' },
    { u: '/assets/models/dungeons/arch_doorway_crypt.glb', bytes: 113620, sha: '6e5233f34e27d33f67b0114f3d70505425ec6a71f3fc05a88fda4f143c45b408' },
    { u: '/assets/models/dungeons/arch_doorway_mine.glb', bytes: 101856, sha: '1448b54dfb8e438a3d1276254c6cdc63d32ff7f0d2cb69311feb712a1038a0eb' },
    { u: '/assets/models/dungeons/arch_exit_cave.glb', bytes: 80140, sha: 'e7f6bc4b7cf05eb4a7f982dee27914bf53a48c3d113c314eccf08e1bfac6e2b1' },
    { u: '/assets/models/dungeons/arch_exit_crypt.glb', bytes: 51292, sha: '87f12cd72c0bc07238002bd35195a48769789b69bfbc660da51c375982ea5f0e' },
    { u: '/assets/models/dungeons/arch_exit_mine.glb', bytes: 62524, sha: 'd626261914b5f78ce42ce912397e18851ff85dda7271e0fccce063100ceb56f7' },
    { u: '/assets/models/dungeons/pillar_cave.glb', bytes: 25276, sha: '4713b2e51e6072c268616ea5086d4f9788ef00a0795e91b31656af0d5fc0184c' },
    { u: '/assets/models/dungeons/pillar_crypt.glb', bytes: 26172, sha: '545fc05a18927a38e89ead38816bffb52dd35e6e6695bcb8337ee5e2ec2e6500' },
    { u: '/assets/models/dungeons/pillar_mine.glb', bytes: 41968, sha: 'd106adc592451a4063d432827953edbce1bb1be912d9d7939d86c2e33007f6d1' },
  ] : [];
  for (const n of need) {
    const st = await page.evaluate(async url => {
      try {
        const r = await fetch(url, { method: 'GET', cache: 'no-store' });
        const buf = new Uint8Array(await r.arrayBuffer());
        const digest = await crypto.subtle.digest('SHA-256', buf);
        const hex = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
        return { ok: r.ok, status: r.status, bytes: buf.byteLength, sha: hex };
      } catch (e) { return { ok: false, status: 0, error: String(e && e.message || e) }; }
    }, n.u);
    chk(st.ok && st.status === 200 && st.bytes === n.bytes && st.sha === n.sha,
      'served ' + n.u + ' byte-identical to pinned asset', st);
  }
};
#!/usr/bin/env node
// Raidscape asset performance harness (29d).
//
// Standalone, read-only Node harness that measures the ACTUAL game at the
// native 844x390 mobile-landscape viewport through the shared broker fixture
// (~/raidscape-swarm/bin/browser-harness.js): fixed-seed title -> Haven/base
// -> raid deploy, then bounded warm steady-state sampling.
//
// Compares a baseline root against an optional candidate root (each measured
// in its own fresh browser run; candidate roots may carry user-provided
// runtime assets). Runs the baseline root repeatedly as a same-root control
// and fails when the repeat disagrees beyond tolerance.
//
// Measured per run (only real runtime objects, no production hooks):
//   - renderer identity (unmasked WebGL renderer/vendor via RS.Scene3D.renderer)
//   - frame intervals p50/p95 over warm-skipped bounded rAF sampling
//   - JS error count (broker page listeners + in-page error counter delta)
//   - GLB resources fetched / bytes (performance resource entries) plus
//     RS.ModelLibrary per-model status snapshot taken AFTER warm/sample
//     (ready/loading/error/unrequested with failure details; async
//     loading->error transitions are gated even when they land late)
//   - per-frame render totals across ALL engine passes (main scene +
//     occlusion silhouette): max frame calls / triangles, frame and pass
//     counts, measured by a scoped, finally-restored instrument around the
//     real Scene3D.render frame boundary and renderer.render outcomes
//
// Hard errors (exit 1): missing renderer, 2D fallback, zero GLB assets,
// zero meaningful render counts, runtime JS errors, root mutated during run,
// same-root control outside tolerance.
// Warning thresholds (configurable) produce JSON warnings; exit 2 with
// --strict when any warning fired.
//
// This is desktop headless Chrome through the shared broker. It is NOT a
// benchmark claim for real iPhone hardware.
//
// Usage:
//   node rs_asset_performance_harness.js --baseline <root> [--candidate <root>]
//        [--out <dir>] [--seed 424] [--repeat 2] [--warm-frames 90]
//        [--sample-frames 120] [--control-fps-pct 20] [--control-tail-pct 250]
//        [--control-count-pct 5]
//        [--warn-fps-pct 15] [--warn-bytes-pct 10] [--warn-count-pct 10]
//        [--warn-errors 0] [--allow-model-errors] [--native-gpu] [--strict]
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const BROKER = process.env.RAIDSCAPE_BROWSER_HARNESS ||
  path.join(os.homedir(), 'raidscape-swarm', 'bin', 'browser-harness.js');

// --------------------------------------------------------------- in-page probe
// Serialized into the real page by page.evaluate. Must not close over outer
// scope. Reads only existing public runtime objects: window.__game,
// window.RS.Scene3D, window.RS.ModelLibrary.
async function measureInPage(opts) {
  const g = window.__game;
  const RS = window.RS;
  if (!g || typeof g !== 'object') throw new Error('__game debug API missing');
  if (g.screen !== 'raid') throw new Error('expected raid screen, got: ' + g.screen);
  if (!g.player) throw new Error('__game.player missing in raid');
  const s3d = RS && RS.Scene3D;
  if (!s3d || !s3d.ready) throw new Error('RS.Scene3D not ready (2D fallback?)');
  if (!s3d.renderer || !s3d.renderer.info || typeof s3d.renderer.getContext !== 'function') {
    throw new Error('RS.Scene3D.renderer missing or not a WebGL renderer');
  }
  const gl = s3d.renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = {
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    version: gl.getParameter(gl.VERSION),
  };
  // JS errors observed during sampling (runtime listeners only).
  const errBefore = window.__rsPerfErrors || 0;

  // ---- test-only frame instrumentation (restored in finally below) ----
  // The production loop renders the main scene and then (only while the
  // occlusion cue is active) the player silhouette in the SAME frame, and
  // renderer.info.autoReset=true makes info.render hold only the LAST pass.
  // So: scope autoReset=false, wrap renderer.render to accumulate each
  // pass's delta exactly once (nested calls fold into the outermost pass),
  // and wrap Scene3D.render as the genuine per-frame boundary that resets the
  // real WebGLInfo once per frame (bundled reset() is what advances
  // info.render.frame, which the actual renderer gates skeleton pose and
  // geometry uploads on, so the measured animation workload stays live).
  // No production behavior changes, no persistent globals.
  const rend = s3d.renderer;
  const info = rend.info;
  const prevAutoReset = info.autoReset;
  const origRendererRender = rend.render;
  const hadOwnRendererRender = Object.prototype.hasOwnProperty.call(rend, 'render');
  const hadOwnS3dRender = Object.prototype.hasOwnProperty.call(s3d, 'render');
  const origS3dRender = s3d.render;
  let renderDepth = 0;      // nesting depth of renderer.render calls
  let frameOpen = false;    // inside a Scene3D.render boundary
  let frameCalls = 0, frameTris = 0, framePasses = 0;
  let sampledFrames = 0, sampledWithRenders = 0;
  let maxFrameCalls = 0, maxFrameTris = 0, maxFramePasses = 0;
  let sumFrameCalls = 0, sumFrameTris = 0;
  let noFrameTicks = 0;     // sample ticks with no new frame boundary
  let samplingPhase = false;
  const pendingFrames = [];
  const drainFrames = () => {
    // Cap at the requested sample count: extra frames beyond sampleFrames
    // are not part of the measurement (keeps frames === sampleFrames exact).
    while (pendingFrames.length && sampledFrames < sampleFrames) {
      const f = pendingFrames.shift();
      sampledFrames++;
      if (f.passes > 0) sampledWithRenders++;
      if (f.calls > maxFrameCalls) maxFrameCalls = f.calls;
      if (f.triangles > maxFrameTris) maxFrameTris = f.triangles;
      if (f.passes > maxFramePasses) maxFramePasses = f.passes;
      sumFrameCalls += f.calls;
      sumFrameTris += f.triangles;
    }
  };
  rend.render = function (scene, camera) {
    const c0 = info.render.calls, t0 = info.render.triangles;
    renderDepth++;
    let result;
    try {
      result = origRendererRender.call(rend, scene, camera);
    } finally {
      renderDepth--;
      // Attribute a pass only at the outermost depth: nested draws are
      // already inside the outer pass's delta (counted exactly once).
      if (renderDepth === 0 && frameOpen) {
        frameCalls += info.render.calls - c0;
        frameTris += info.render.triangles - t0;
        framePasses++;
      }
    }
    return result;
  };
  s3d.render = function (o) {
    if (frameOpen) return origS3dRender.call(s3d, o); // reentry: same frame
    frameOpen = true;
    // Advance the native frame counter exactly once per true outer frame,
    // before the first pass: bundled WebGLInfo.reset() increments
    // info.render.frame (and zeroes the per-frame counters this wrapper
    // re-accumulates from the passes below). autoReset stays false for the
    // scoped sum; reentrant s3d.render calls above never reach this line, so
    // nested passes can never reset mid-frame or double-increment.
    info.reset();
    frameCalls = 0; frameTris = 0; framePasses = 0;
    let result;
    try {
      result = origS3dRender.call(s3d, o);
    } finally {
      frameOpen = false;
      if (samplingPhase) pendingFrames.push({ calls: frameCalls, triangles: frameTris, passes: framePasses });
    }
    return result;
  };

  // Bounded warm steady sampling: skip warm frames, then collect rAF deltas.
  // Sampled-frame completion is driven by observed Scene3D.render frame
  // boundaries (not arbitrary rAF ticks), so every counted frame carries the
  // complete per-frame render totals; ticks without a frame are counted as
  // no-frame samples and the bounded guard fails a stalled engine.
  const warmFrames = opts.warmFrames | 0;
  const sampleFrames = opts.sampleFrames | 0;
  if (warmFrames <= 0) samplingPhase = true; // no warm phase: sample from the start
  const deltas = [];
  let guard = 0;
  try {
    info.autoReset = false; // scoped accumulation; restored in finally
    await new Promise((resolve, reject) => {
      let prev = 0, warmLeft = warmFrames;
      const tick = (ts) => {
        try {
          if (++guard > warmFrames + sampleFrames + 1200) { reject(new Error('frame sampling stalled (rAF stopped)')); return; }
          if (prev > 0) {
            const d = ts - prev;
            if (warmLeft > 0) {
              warmLeft--;
              if (warmLeft === 0) samplingPhase = true;
            } else {
              deltas.push(d);
              const before = sampledFrames;
              drainFrames();
              if (sampledFrames === before) noFrameTicks++;
              if (sampledFrames >= sampleFrames) { resolve(); return; }
            }
          }
          prev = ts;
          requestAnimationFrame(tick);
        } catch (e) { reject(e); }
      };
      requestAnimationFrame(tick);
    });
  } finally {
    // Restore hooks and info.autoReset on success AND on every error path.
    if (hadOwnS3dRender) s3d.render = origS3dRender; else delete s3d.render;
    if (hadOwnRendererRender) rend.render = origRendererRender; else delete rend.render;
    info.autoReset = prevAutoReset;
  }
  drainFrames(); // any frame finalized after the last tick still counts
  const sorted = deltas.slice().sort((a, b) => a - b);
  const q = (p) => {
    const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  };
  const sum = (arr, f) => arr.reduce((a, e) => a + f(e), 0);
  const glbEntries = performance.getEntriesByType('resource').filter((e) => /\.glb(?:\?|$)/.test(e.name));
  const glbNames = Array.from(new Set(glbEntries.map((e) => e.name.split('/').pop().split('?')[0])));
  // Authoritative FINAL model status snapshot: taken after warm+sample
  // complete, because ModelLibrary records transition asynchronously and the
  // loader catches failures internally. catalog = ready+loading+error+
  // unrequested always holds; the default error gate fails on late errors.
  const lib = RS.ModelLibrary;
  const models = { catalog: 0, ready: 0, loading: 0, error: 0, unrequested: 0, details: [] };
  if (lib && lib.assets) {
    for (const id of Object.keys(lib.assets)) {
      models.catalog++;
      const rec = typeof lib.get === 'function' ? lib.get(id) : null;
      if (!rec) { models.unrequested++; continue; } // cataloged, never requested this session
      if (rec.status === 'ready') models.ready++;
      else if (rec.status === 'loading') models.loading++;
      else { models.error++; if (models.details.length < 10) models.details.push(id + ': ' + (rec.error || 'load failed')); }
    }
  }
  const frames = {
    samples: sorted.length,
    p50Ms: q(0.5), p95Ms: q(0.95),
    minMs: sorted[0], maxMs: sorted[sorted.length - 1],
    meanMs: sum(sorted, (x) => x) / sorted.length,
    fpsP50: 1000 / q(0.5), fpsP95: 1000 / q(0.95),
    longFramesOver500ms: sorted.filter((x) => x > 500).length,
  };
  return {
    renderer,
    screen: g.screen,
    seed: g.seed === undefined ? null : g.seed,
    camera: s3d.camera && s3d.camera.position ? s3d.camera.position.toArray().map((n) => Math.round(n * 100) / 100) : null,
    player: { x: Math.round(g.player.x), y: Math.round(g.player.y) },
    frames,
    render: {
      // maxCalls/maxTriangles keep their report keys but are now the true
      // max per-frame totals across ALL engine passes (main + silhouette),
      // not the last-pass peak of one renderer.render.
      maxCalls: maxFrameCalls,
      maxTriangles: maxFrameTris,
      frames: sampledFrames,
      framesWithRenders: sampledWithRenders,
      maxPassesPerFrame: maxFramePasses,
      meanCallsPerFrame: sampledFrames ? sumFrameCalls / sampledFrames : 0,
      meanTrianglesPerFrame: sampledFrames ? sumFrameTris / sampledFrames : 0,
      noFrameTicks,
    },
    memory: {
      textures: s3d.renderer.info.memory.textures,
      geometries: s3d.renderer.info.memory.geometries,
    },
    glb: {
      requests: glbEntries.length,
      uniqueFiles: glbNames.length,
      bytes: sum(glbEntries, (e) => e.encodedBodySize || e.transferSize || 0),
      decodedBytes: sum(glbEntries, (e) => e.decodedBodySize || 0),
    },
    models,
    jsErrorsDuringSample: (window.__rsPerfErrors || 0) - errBefore,
  };
}

function brokerScenario(warmFrames, sampleFrames) {
  // Runs in Node inside the shared browser harness after title -> base -> raid.
  return async ({ page, record, assert: nodeAssert }) => {
    await page.evaluate(() => {
      window.__rsPerfErrors = 0;
      window.addEventListener('error', () => { window.__rsPerfErrors++; });
      window.addEventListener('unhandledrejection', () => { window.__rsPerfErrors++; });
    });
    const m = await page.evaluate(measureInPage, { warmFrames, sampleFrames });
    record('perf', m);
    // Independent in-scenario assertions (fail the run, not just the report).
    nodeAssert(m.frames.samples >= 1, 'no frame samples collected');
    nodeAssert(m.glb.requests > 0 && m.glb.bytes > 0, 'no GLB assets loaded (0 requests/bytes)');
    nodeAssert(m.models.ready > 0, 'no GLB model records reached ready state');
    nodeAssert(m.models.ready + m.models.loading + m.models.error + m.models.unrequested === m.models.catalog,
      'model status accounting inconsistent: ' + JSON.stringify({
        catalog: m.models.catalog, ready: m.models.ready, loading: m.models.loading,
        error: m.models.error, unrequested: m.models.unrequested }));
    nodeAssert(m.render.frames > 0 && m.render.framesWithRenders > 0,
      'no Scene3D frame boundaries / render passes observed while sampling');
    nodeAssert(m.render.maxCalls > 0 && m.render.maxTriangles > 0, 'renderer.info draw counts are zero');
    nodeAssert(m.memory.textures > 0 && m.memory.geometries > 0, 'renderer memory counts are zero');
    return m;
  };
}

// --------------------------------------------------------------- root helpers
// Resolve a write path through any existing symlinks (final alias or symlinked
// ancestor) BEFORE anything is written, so containment checks cannot be
// bypassed by an alias that resolves inside a game root. Dangling tails are
// kept lexical (mkdir will then fail loudly instead of writing into a root).
function resolveRealOut(p) {
  const abs = path.resolve(p);
  let cur = abs;
  const tail = [];
  for (;;) {
    let st = null;
    try { st = fs.lstatSync(cur); } catch { st = null; }
    if (st !== null) break;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  let real = cur;
  try { real = fs.realpathSync(cur); } catch { /* dangling: keep lexical */ }
  return path.join(real, ...tail);
}

function fingerprintRoot(root) {
  const files = [];
  const skip = new Set(['.git', 'node_modules']);
  // Exact per-file content digest: path+size alone cannot detect a same-size
  // replacement. Streaming keeps overhead manageable; this runs around the
  // measured frames (before/after each browser run), never inside them.
  const contentDigest = (p) => {
    const h = crypto.createHash('sha256');
    const fd = fs.openSync(p, 'r');
    try {
      const buf = new Uint8Array(1 << 16);
      let n;
      while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
    } finally { fs.closeSync(fd); }
    return h.digest('hex');
  };
  const walk = (dir, rel) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(ent.name)) continue;
      const r = rel ? rel + '/' + ent.name : ent.name;
      const p = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) {
        // Explicit symlink policy (integrity must cover linked asset bytes):
        //  - file targets are resolved and content-hashed exactly like regular
        //    files, whether the target lives inside or outside the root, so a
        //    linked model cannot change undetected;
        //  - broken links are recorded by their raw target string (a retarget
        //    changes the digest);
        //  - directory links are followed once per unique realpath (visited
        //    set = explicit cycle / repeated-target guard).
        // Record format keeps size at split(':')[1] like file records.
        const raw = fs.readlinkSync(p);
        let real = null;
        try { real = fs.realpathSync(p); } catch { real = null; }
        if (real === null) {
          files.push(r + ':-1:- link-broken->' + raw);
        } else {
          const tst = fs.statSync(real);
          if (tst.isDirectory()) {
            if (dirVisited.has(real)) {
              files.push(r + ':-2:- link-cycle->' + real);
            } else {
              dirVisited.add(real);
              files.push(r + ':-2:- link-dir->' + real);
              walk(real, r);
            }
          } else {
            files.push(r + ':' + tst.size + ':' + contentDigest(real) + ' link->' + real);
          }
        }
      } else if (ent.isDirectory()) walk(p, r);
      else if (ent.isFile()) {
        const size = fs.statSync(p).size;
        files.push(r + ':' + size + ':' + contentDigest(p));
      }
    }
  };
  const dirVisited = new Set();
  walk(root, '');
  files.sort();
  return {
    fileCount: files.length,
    totalBytes: files.reduce((a, s) => a + Number(s.split(':')[1]), 0),
    digest: crypto.createHash('sha256').update(files.join('\n')).digest('hex'),
  };
}

// Fail-closed guard: the measured/browsed game root must not contain any
// symlink that could serve assets (only .git / node_modules excluded, same
// skip set as fingerprintRoot). Fingerprinting still hashes linked targets
// for direct callers, but run()/measureRoot refuse symlinked roots outright
// BEFORE the broker launches.
function assertNoAssetSymlinks(root) {
  const skip = new Set(['.git', 'node_modules']);
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(ent.name)) continue;
      const p = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) {
        throw new Error('root contains symlink (fail closed, refusing to measure/browse): ' + p);
      }
      if (ent.isDirectory()) walk(p);
    }
  };
  walk(root);
}

function pctChange(base, cand) {
  if (base === 0) return cand === 0 ? 0 : Infinity;
  return ((cand - base) / Math.abs(base)) * 100;
}

async function measureRoot(cfg, root, label, runIndex, outRoot) {
  root = fs.realpathSync(path.resolve(root));
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error(label + ': no index.html in root ' + root);
  assertNoAssetSymlinks(root); // fail closed before broker launch
  const runOut = path.join(outRoot, label + '-run' + runIndex);
  // Exclusive create: EEXIST covers a pre-existing real dir AND a symlinked
  // alias (including one pointing into a game root); never recursive-through.
  try {
    fs.mkdirSync(runOut);
  } catch (e) {
    if (e && e.code === 'EEXIST') throw new Error(label + ': run output dir already exists or is a symlink alias (refusing): ' + runOut);
    throw e;
  }
  const lst = fs.lstatSync(runOut);
  if (!lst.isDirectory() || lst.isSymbolicLink()) throw new Error(label + ': run output dir is not a real directory: ' + runOut);
  // Real containment: the created dir must not resolve inside any game root.
  const rr = fs.realpathSync(runOut);
  for (const r0 of [cfg.baselineRoot, cfg.candidateRoot]) {
    if (!r0) continue;
    const pr = fs.realpathSync(path.resolve(r0));
    if (rr === pr || rr.startsWith(pr + path.sep)) throw new Error(label + ': run output resolves inside game root: ' + rr);
  }
  const before = fingerprintRoot(root);
  const { run } = require(BROKER);
  let result;
  try {
    result = await run({
      root, out: runOut, seed: cfg.seed, raid: true,
      nativeGPU: !!cfg.nativeGPU,
      scenario: brokerScenario(cfg.warmFrames, cfg.sampleFrames),
    });
  } finally {
    const after = fingerprintRoot(root);
    if (after.digest !== before.digest || after.fileCount !== before.fileCount) {
      throw new Error(label + ': root changed during measurement (harness must stay read-only)');
    }
  }
  const rec = (result.records || []).find((r) => r.name === 'perf');
  if (!rec || !rec.value) throw new Error(label + ': scenario produced no perf record');
  const m = rec.value;
  // Node-side meaningfulness gates (never invent data on zeros).
  const fails = [];
  if (!result.renderer || !result.renderer.renderer) fails.push('broker recorded no renderer identity');
  if (!m.renderer || !m.renderer.renderer) fails.push('page recorded no renderer identity');
  if (!(m.frames.p50Ms > 0)) fails.push('frame p50 not positive');
  if (!(m.frames.fpsP50 >= 2 && m.frames.fpsP50 <= 1000)) fails.push('fpsP50 outside meaningful range: ' + m.frames.fpsP50);
  if (!(m.glb.bytes > 0 && m.glb.requests > 0)) fails.push('no GLB bytes measured');
  if (!(m.models.ready > 0)) fails.push('no ready GLB models');
  if (!cfg.allowModelErrors && m.models.error > 0) fails.push('GLB model load errors: ' + m.models.details.join('; '));
  // Final-snapshot accounting: catalog must split exactly into the four
  // buckets, and the render report must come from observed frames (never a
  // vacuous zero-frame or silhouette-only sample).
  if (m.models.ready + m.models.loading + m.models.error + (m.models.unrequested || 0) !== m.models.catalog) {
    fails.push('model status accounting inconsistent: ' + JSON.stringify(m.models));
  }
  if (!(m.render.frames > 0)) fails.push('no Scene3D frame boundaries observed during sampling');
  if (!(m.render.framesWithRenders > 0)) fails.push('no renderer.render passes observed during sampled frames');
  if (!(m.render.maxCalls > 0 && m.render.maxTriangles > 0)) fails.push('zero render calls/triangles');
  if (!(m.memory.textures > 0 && m.memory.geometries > 0)) fails.push('zero textures/geometries');
  if ((result.errors || []).length > 0) fails.push('broker runtime errors: ' + result.errors.slice(0, 5).join(' | '));
  if (fails.length) throw new Error(label + ' run ' + runIndex + ' invalid measurement:\n  - ' + fails.join('\n  - '));
  return {
    label, runIndex, root, seed: cfg.seed,
    browserRenderer: result.renderer,
    leaseWaitMs: result.leaseWaitMs,
    screenshots: result.screens || [],
    brokerErrors: (result.errors || []).length,
    integrity: { digest: before.digest, fileCount: before.fileCount, unchanged: true },
    metrics: m,
  };
}

function checkControl(runs, cfg) {
  const list = Array.isArray(runs) ? runs : [];
  const problems = [];
  if (list.length < 2) {
    // Never report a false control success when the repeats are missing.
    problems.push('same-root control needs >= 2 identical-root runs, got ' + list.length);
    return { ok: false, runs: list.length, problems };
  }
  const near = (name, x, y, tolPct) => {
    const c = Math.abs(pctChange(x, y));
    if (c > tolPct) problems.push(name + ' differs ' + c.toFixed(1) + '% (> ' + tolPct + '%) between same-root runs');
  };
  // Validate EVERY repeat against the first run, not just the first pair:
  // a divergent 3rd+ run must invalidate the control.
  for (let i = 1; i < list.length; i++) {
    const a = list[0], b = list[i];
    const tag = 'run' + (i + 1) + '-vs-run1 ';
    near(tag + 'frame p50', a.metrics.frames.p50Ms, b.metrics.frames.p50Ms, cfg.controlFpsPct);
    // Tail percentiles at bounded sample sizes are quantized to vsync steps
    // (e.g. 4 vs 5 dropped frames of 90 flips p95 between 16.7 and 33.3 ms),
    // so the same-root tail tolerance is deliberately loose; real regressions
    // still surface via the strict p50 band and the comparison warnings.
    near(tag + 'frame p95', a.metrics.frames.p95Ms, b.metrics.frames.p95Ms, cfg.controlTailPct);
    near(tag + 'draw calls', a.metrics.render.maxCalls, b.metrics.render.maxCalls, cfg.controlCountPct);
    near(tag + 'triangles', a.metrics.render.maxTriangles, b.metrics.render.maxTriangles, cfg.controlCountPct);
    near(tag + 'textures', a.metrics.memory.textures, b.metrics.memory.textures, cfg.controlCountPct);
    near(tag + 'geometries', a.metrics.memory.geometries, b.metrics.memory.geometries, cfg.controlCountPct);
    near(tag + 'glb requests', a.metrics.glb.requests, b.metrics.glb.requests, cfg.controlCountPct);
    if (a.metrics.glb.bytes !== b.metrics.glb.bytes) problems.push(tag + 'GLB bytes differ between identical-root runs (' + a.metrics.glb.bytes + ' vs ' + b.metrics.glb.bytes + ')');
    if (a.metrics.models.ready !== b.metrics.models.ready) problems.push(tag + 'ready model count differs between identical-root runs');
  }
  return { ok: problems.length === 0, runs: list.length, problems };
}

function compare(primary, candidateRun, cfg) {
  const warnings = [];
  const rows = [];
  const base = primary.metrics, cand = candidateRun.metrics;
  const add = (name, b, c, tolPct, unit) => {
    const ch = pctChange(b, c);
    const row = {
      metric: name, baseline: b, candidate: c,
      changePct: Number.isFinite(ch) ? Math.round(ch * 10) / 10 : null,
      warnOverPct: tolPct,
    };
    if (Number.isFinite(ch) && Math.abs(ch) > tolPct) {
      row.warning = true;
      warnings.push(name + ': ' + (ch > 0 ? '+' : '') + row.changePct + '% (threshold ' + tolPct + '%' + (unit ? ', ' + unit : '') + ')');
    }
    rows.push(row);
  };
  add('frameP50Ms', base.frames.p50Ms, cand.frames.p50Ms, cfg.warnFpsPct, 'frame interval');
  add('frameP95Ms', base.frames.p95Ms, cand.frames.p95Ms, cfg.warnFpsPct, 'frame interval');
  add('glbBytes', base.glb.bytes, cand.glb.bytes, cfg.warnBytesPct, 'asset weight');
  add('glbUniqueFiles', base.glb.uniqueFiles, cand.glb.uniqueFiles, cfg.warnCountPct);
  add('drawCalls', base.render.maxCalls, cand.render.maxCalls, cfg.warnCountPct, 'renderer.info');
  add('triangles', base.render.maxTriangles, cand.render.maxTriangles, cfg.warnCountPct, 'renderer.info');
  add('textures', base.memory.textures, cand.memory.textures, cfg.warnCountPct);
  add('geometries', base.memory.geometries, cand.memory.geometries, cfg.warnCountPct);
  add('readyModels', base.models.ready, cand.models.ready, cfg.warnCountPct);
  const errDelta = (cand.jsErrorsDuringSample + candidateRun.brokerErrors) - (base.jsErrorsDuringSample + primary.brokerErrors);
  if (errDelta > cfg.warnErrors) warnings.push('JS errors increased by ' + errDelta);
  return { rows, warnings };
}

// ------------------------------------------------------------------ main run
async function run(cfgIn) {
  const cfg = Object.assign({
    seed: 424, repeat: 2, warmFrames: 90, sampleFrames: 120,
    controlFpsPct: 20, controlTailPct: 250, controlCountPct: 5,
    warnFpsPct: 15, warnBytesPct: 10, warnCountPct: 10, warnErrors: 0,
    allowModelErrors: false, nativeGPU: false, strict: false,
  }, cfgIn);
  if (!cfg.baselineRoot) throw new Error('--baseline <root> is required (any user-provided game root)');
  // Bounded positive integers only: fractional repeats would silently skip
  // the control, and unbounded frame counts defeat the bounded-sampling rule.
  const boundedInt = (name, v, lo, hi) => {
    if (!Number.isInteger(v) || v < lo || v > hi) {
      throw new Error('--' + name + ' must be an integer between ' + lo + ' and ' + hi + ', got ' + JSON.stringify(v));
    }
  };
  boundedInt('repeat', cfg.repeat, 2, 8);
  boundedInt('warm-frames', cfg.warmFrames, 10, 3600);
  boundedInt('sample-frames', cfg.sampleFrames, 20, 20000);
  const roots = [cfg.baselineRoot];
  if (cfg.candidateRoot) roots.push(cfg.candidateRoot);
  for (const r of roots) {
    if (!fs.existsSync(path.join(path.resolve(r), 'index.html'))) throw new Error('root has no index.html: ' + r);
    assertNoAssetSymlinks(fs.realpathSync(path.resolve(r))); // fail closed before any write/browser
  }
  // Resolve symlink aliases before the containment check and before any write.
  let out = resolveRealOut(cfg.out || path.join(os.tmpdir(), 'rs-asset-perf-' + Date.now()));
  for (const r of roots) {
    const rr = fs.realpathSync(path.resolve(r));
    if (out === rr || out.startsWith(rr + path.sep)) throw new Error('--out must live outside the game roots (read-only requirement); resolved to ' + out);
  }
  // Output integrity gate (before ANY write): --out must be brand-new and
  // exclusive. Pre-existing non-empty dirs are refused (never overwrite prior
  // results); --out itself must be a real directory; and no symlink may exist
  // anywhere inside it (a symlinked comparison.json or baseline-runN dir could
  // alias writes into a game root).
  let stOut = null;
  try { stOut = fs.lstatSync(out); } catch { stOut = null; }
  if (stOut !== null) {
    if (stOut.isSymbolicLink() || !stOut.isDirectory()) throw new Error('--out exists and is not a real directory (refusing): ' + out);
    if (fs.readdirSync(out).length > 0) throw new Error('--out exists and is non-empty (refusing to overwrite pre-existing results; use a fresh dir): ' + out);
  }
  fs.mkdirSync(out, { recursive: true });
  const scanOut = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) throw new Error('--out contains symlink (refusing; could alias writes into a game root): ' + p);
      if (ent.isDirectory()) scanOut(p);
    }
  };
  scanOut(out);
  const report = {
    outDir: out,
    tool: 'rs_asset_performance_harness', version: 1,
    generatedAt: new Date().toISOString(),
    environment: {
      fixture: 'shared broker browser-harness.js (fresh profile, isolated loopback)',
      viewport: '844x390 CSS px, isMobile+touch landscape',
      seed: cfg.seed, sampling: { warmFrames: cfg.warmFrames, sampleFrames: cfg.sampleFrames },
      disclaimer: 'Desktop headless Chrome via shared broker; not a benchmark claim for real iPhone hardware.',
    },
    thresholds: {
      controlFpsPct: cfg.controlFpsPct, controlTailPct: cfg.controlTailPct, controlCountPct: cfg.controlCountPct,
      warnFpsPct: cfg.warnFpsPct, warnBytesPct: cfg.warnBytesPct,
      warnCountPct: cfg.warnCountPct, warnErrors: cfg.warnErrors,
    },
    baseline: [], candidate: [], control: null, comparison: null, warnings: [], failures: [],
  };
  for (let i = 1; i <= cfg.repeat; i++) {
    try {
      report.baseline.push(await measureRoot(cfg, cfg.baselineRoot, 'baseline', i, out));
    } catch (e) { report.failures.push('baseline run ' + i + ': ' + String(e.message || e)); break; }
  }
  if (report.baseline.length === cfg.repeat) {
    report.control = checkControl(report.baseline, cfg);
    if (!report.control.ok) report.failures.push('same-root control: ' + report.control.problems.join('; '));
  }
  if (cfg.candidateRoot && report.baseline.length) {
    try {
      report.candidate.push(await measureRoot(cfg, cfg.candidateRoot, 'candidate', 1, out));
      report.comparison = compare(report.baseline[0], report.candidate[0], cfg);
      report.warnings.push(...report.comparison.warnings);
    } catch (e) { report.failures.push('candidate: ' + String(e.message || e)); }
  }
  // Exclusive create ('wx' = O_CREAT|O_EXCL): never follows or replaces an
  // existing file/symlink, even one that appeared during the run.
  fs.writeFileSync(path.join(out, 'comparison.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
  return report;
}

// ------------------------------------------------------------------------ CLI
function parseArgs(argv) {
  const cfg = {};
  const num = (k, v) => { const n = Number(v); if (!Number.isFinite(n)) throw new Error('--' + k + ' needs a number'); cfg[k] = n; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '--baseline': cfg.baselineRoot = argv[++i]; break;
      case '--candidate': cfg.candidateRoot = argv[++i]; break;
      case '--out': cfg.out = argv[++i]; break;
      case '--seed': num('seed', argv[++i]); break;
      case '--repeat': num('repeat', argv[++i]); break;
      case '--warm-frames': num('warmFrames', argv[++i]); break;
      case '--sample-frames': num('sampleFrames', argv[++i]); break;
      case '--control-fps-pct': num('controlFpsPct', argv[++i]); break;
      case '--control-tail-pct': num('controlTailPct', argv[++i]); break;
      case '--control-count-pct': num('controlCountPct', argv[++i]); break;
      case '--warn-fps-pct': num('warnFpsPct', argv[++i]); break;
      case '--warn-bytes-pct': num('warnBytesPct', argv[++i]); break;
      case '--warn-count-pct': num('warnCountPct', argv[++i]); break;
      case '--warn-errors': num('warnErrors', argv[++i]); break;
      case '--allow-model-errors': cfg.allowModelErrors = true; break;
      case '--native-gpu': cfg.nativeGPU = true; break;
      case '--strict': cfg.strict = true; break;
      case '--help': case '-h':
        console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 33).filter((l) => l.startsWith('//')).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
        process.exit(0);
        break;
      default: throw new Error('unknown argument: ' + a);
    }
  }
  if (!cfg.baselineRoot) throw new Error('--baseline <root> is required');
  return cfg;
}

async function main() {
  const cfg = parseArgs(process.argv.slice(2));
  const report = await run(cfg);
  const brief = (r) => r.metrics ? {
    fpsP50: Math.round(r.metrics.frames.fpsP50 * 10) / 10,
    p95Ms: Math.round(r.metrics.frames.p95Ms * 100) / 100,
    calls: r.metrics.render.maxCalls, tris: r.metrics.render.maxTriangles,
    tex: r.metrics.memory.textures, geo: r.metrics.memory.geometries,
    glb: r.metrics.glb.uniqueFiles + '/' + r.metrics.glb.requests,
    glbMB: Math.round(r.metrics.glb.bytes / 104857.6) / 10,
    models: r.metrics.models.ready + 'r/' + r.metrics.models.error + 'e',
    renderer: String(r.metrics.renderer.renderer).slice(0, 60),
  } : null;
  for (const r of report.baseline) console.log('baseline run' + r.runIndex + ': ' + JSON.stringify(brief(r)));
  for (const r of report.candidate) console.log('candidate run' + r.runIndex + ': ' + JSON.stringify(brief(r)));
  if (report.control) console.log('control: ' + (report.control.ok ? 'OK' : 'FAIL ' + report.control.problems.join('; ')));
  if (report.comparison) for (const row of report.comparison.rows) {
    console.log('cmp ' + row.metric + ': ' + row.baseline + ' -> ' + row.candidate + ' (' + row.changePct + '%)' + (row.warning ? ' WARN' : ''));
  }
  for (const w of report.warnings) console.log('WARNING: ' + w);
  for (const f of report.failures) console.log('FAILURE: ' + f);
  console.log('report: ' + path.join(report.outDir || '(see --out)', 'comparison.json'));
  if (report.failures.length) process.exit(1);
  if (cfg.strict && report.warnings.length) process.exit(2);
  process.exit(0);
}

module.exports = { run, measureRoot, brokerScenario, measureInPage, fingerprintRoot, pctChange, checkControl, resolveRealOut };

if (require.main === module) {
  main().catch((e) => { console.error('FATAL: ' + String(e && e.message || e)); process.exit(1); });
}
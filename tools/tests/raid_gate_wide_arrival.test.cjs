'use strict';
// Permanent P180 wide gate arrival regression.
//
// Runs the ACTUAL checked-in production source: the real js/*.js boot order,
// the checked-in vendor/three.min.js, and the real scene3d.js
// syncCamera/_projectWorld projection plus main.js findClearSpawn. For every
// Haven (isle) gate side x every supported wide userZoom (.7/.5/.35,
// preserving the existing band) x all four aim directions, the native
// ContinentTravel.arrival landing must be unblocked, in-world, near the gate,
// and keep foot+head inside the real 844x390 projection and the 2D fallback
// framing. Invalid gates, same-world reuse, gate identity idempotency and
// zero Save mutation are controlled. Real legacy-null discards or raw unsafe
// fallback returns in js/continent_travel.js must fail on real behavior and
// print RAID_GATE_WIDE_ARRIVAL_REGRESSION_RED with a nonzero exit.
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('node:assert/strict');
const root = process.cwd();
const GREEN = 'RAID_GATE_WIDE_ARRIVAL_REGRESSION_GREEN', RED = 'RAID_GATE_WIDE_ARRIVAL_REGRESSION_RED';
const no = () => {};
let n = 0, fail = 0;
const ck = (ok, label, v) => { n++; if (!ok) fail++; console.log(ok ? 'PASS' : 'FAIL', label, JSON.stringify(v)); };
const r1 = v => Math.round(v * 10) / 10;
try {
  // --- actual production module boot (canvas/localStorage stubs only) ---
  const nc = new Proxy({ measureText: () => ({ width: 10 }), createLinearGradient: () => ({ addColorStop: no }), createRadialGradient: () => ({ addColorStop: no }), createPattern: () => null }, { get: (o, k) => k in o ? o[k] : no, set: (o, k, v) => (o[k] = v, true) });
  const disk = new Map();
  const ctx = vm.createContext({ console, document: { getElementById: () => null, createElement: () => ({ getContext: () => nc }) }, localStorage: { getItem: k => disk.get(k) || null, setItem: (k, v) => disk.set(k, v), removeItem: k => disk.delete(k) } });
  ctx.window = ctx;
  for (const f of ['utils', 'data', 'world_mountains', 'regions', 'items', 'equipment', 'skills', 'save', 'loot', 'world_density', 'world_biomes', 'world_risk_layout', 'world_pois', 'world_villages', 'world_roads', 'world_dungeon_approaches', 'world_waterways', 'world_cities', 'world', 'world_continent_data', 'continent_progression', 'world_continent_profiles', 'continent_landmarks', 'world_continent_runtime', 'continent_travel_graph', 'continent_travel', 'dungeons', 'raid', 'player', 'camera', 'combat', 'worldlife'])
    vm.runInContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
  const R = ctx.RS;
  R.Save.resetSave(); R.Save.load();
  R.Render = new Proxy({}, { get: () => no }); R.Audio = new Proxy({}, { get: () => no }); R.UI = new Proxy({}, { get: () => no });
  // --- actual checked-in vendor three.js and actual scene3d projection code ---
  const THREE = require(path.join(root, 'vendor/three.min.js'));
  const src = fs.readFileSync(path.join(root, 'js/scene3d.js'), 'utf8');
  const constants = ['FOV', 'BASE_DIST', 'PITCH', 'LOOK_AHEAD'].map(k => src.match(new RegExp('const ' + k + ' = [^;]+;'))[0]).join('');
  const funcs = ['syncCamera', '_projectWorld'].map(k => { const i = src.indexOf('Scene3D.prototype.' + k + ' = function'); assert(i >= 0, k); return src.slice(i, src.indexOf('\n  };', i) + 5); }).join('\n');
  const { Scene3D, FOV } = Function('function Scene3D(){}' + constants + funcs + ';return {Scene3D,FOV}')();
  const m = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  const clear = vm.runInContext('(' + m.slice(m.indexOf('function findClearSpawn('), m.indexOf('  function deploy(', m.indexOf('function findClearSpawn('))).trim() + ')', ctx);
  const T = R.ContinentTravel, W = 844, H = 390;
  const safeScreen = p => !!p && p.ok && p.x >= 16 && p.x <= W - 16 && p.y >= 16 && p.y <= H - 16;
  // Real rig: native Camera update + real syncCamera/_projectWorld at 844x390.
  function project(w, q, uz, aim) {
    const cam = new R.Camera({ defaultZoom: uz });
    cam.snap(q.x, q.y);
    const rig = Object.assign(new Scene3D(), { ready: true, world: w, _w: W, _h: H, _hgrid: true, meshHeightRaw: (x, y) => w.continentProfile ? R.ContinentRuntime.sampleHeight(x, y, w.continentProfile) : 0, camera: new THREE.PerspectiveCamera(FOV, W / H, 20, 6000), _vp: new THREE.Matrix4() });
    R.Scene3D = rig;
    cam.update(30, { x: q.x, y: q.y, vx: 0, vy: 0 }, aim, R.CFG.camera.lookAhead, w, W, H);
    rig.syncCamera(cam);
    const y = rig.meshHeightRaw(q.x, q.y);
    return { foot: rig._projectWorld(q.x, y, q.y, {}), head: rig._projectWorld(q.x, y + 65, q.y, {}), fallback: [W / 2 + (q.x - cam.x) * cam.zoom, H / 2 + (q.y - cam.y) * cam.zoom], yaw: cam.yaw };
  }
  const before = JSON.stringify(R.Save.data);
  let sides = 0;
  for (const reg of R.Regions.list) {
    if (reg.id !== 'isle') continue;
    const w = R.World.generate(424, reg);
    const links = T.linksFor(w);
    const gates = T.createGates(w, clear);
    ck(gates.length === links.length && gates.length === 6, 'isle actual gate links all present', { gates: gates.length, links: links.length });
    // Same world reused: native gate identity must stay idempotent, no dupes.
    const again = T.createGates(w, clear);
    ck(again.every((g, i) => g === gates[i]) && w.containers.filter(c => c.continentTravel).length === gates.length, 'CONTROL native gate identity remains idempotent', { again: again.length });
    for (const gate of gates) {
      sides++;
      for (const uz of [.7, .5, .35]) {
        const q = T.arrival(w, gate, clear, W, H, new R.Camera().zoomFor(W, H), uz);
        const label = 'isle/' + gate.routeId + ' zoom' + uz;
        const projections = q ? [0, Math.PI / 2, Math.PI, -Math.PI / 2].map(a => project(w, q, uz, a)) : [];
        const ok = !!q && Number.isFinite(q.x) && Number.isFinite(q.y)
          && q.x >= 0 && q.x <= w.w && q.y >= 0 && q.y <= w.h // same-world bounds
          && !w.isBlocked(q.x, q.y, 22)
          && Math.hypot(q.x - gate.x, q.y - gate.y) <= 3000
          && projections.every(v => safeScreen(v.foot) && safeScreen(v.head) && v.yaw === -Math.PI / 2
            && v.fallback[0] >= 16 && v.fallback[0] <= W - 16 && v.fallback[1] >= 16 && v.fallback[1] <= H - 16);
        ck(ok, label, { gate: [r1(gate.x), r1(gate.y)], arrival: q ? [r1(q.x), r1(q.y)] : null, dist: q ? Math.round(Math.hypot(q.x - gate.x, q.y - gate.y)) : null, projection: projections.map(p => ({ foot: [r1(p.foot.x), r1(p.foot.y)], head: [r1(p.head.x), r1(p.head.y)], fallback: [r1(p.fallback[0]), r1(p.fallback[1])] })) });
      }
    }
    // Invalid gates must be rejected on real behavior, not syntax.
    ck(T.arrival(w, { ...gates[0], routeId: 'not-a-real-route' }, clear, W, H, new R.Camera().zoomFor(W, H), .35) === null, 'CONTROL bogus route rejected', {});
    ck(T.arrival(w, { ...gates[0], destination: 'not-a-real-destination' }, clear, W, H, new R.Camera().zoomFor(W, H), .35) === null, 'CONTROL bogus destination rejected', {});
    ck(gates.some(g => g.routeId === 'route-14') && gates.some(g => g.routeId === 'route-15'), 'CONTROL prior failing actual east/south route IDs are present', {});
  }
  ck(sides === 6, 'CONTROL all 6 Haven gate sides exercised', { sides });
  ck(sides > 0 && JSON.stringify(R.Save.data) === before, 'CONTROL actual gate landings do not change Save', { sides });
} catch (err) {
  ck(false, 'setup/harness integrity', { error: String(err && err.message || err) });
}
console.log(fail ? RED + ' ' + fail + '/' + n + ' checks failed' : GREEN + ' ' + n + ' checks, 0 failed');
process.exitCode = fail ? 1 : 0;
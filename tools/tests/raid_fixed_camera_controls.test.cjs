'use strict';
// Permanent native behavioral regression suite: fixed north-up raid camera
// rig + owner-approved fixed-controls zoom range.
//
// Established by dependencies 31camera-fixed-view-restore and
// 31camera-wide-default: the rendered camera orientation is permanently the
// legacy fixed north yaw (-PI/2) regardless of actor movement or aim, while
// screen-relative straight held input still drives the hero in the held
// direction, and the camera zoom range keeps the owner-approved 0.35
// widest / 0.7 closest limits with a fresh raid deploying 0.35.
//
// This suite executes the actual production modules (js/utils.js, js/items.js,
// js/equipment.js, js/data.js, js/camera.js, js/input.js, js/player.js), the
// actual Scene3D.prototype.syncCamera body sliced verbatim from js/scene3d.js,
// and the actual per-frame body of js/main.js (camera.update -> syncCamera ->
// player.update). Only startup init is replaced in memory to bind the
// synthetic isolated actor/input/camera; no gameplay logic is substituted and
// no external evidence path is read.
//
// Regression proof (must FAIL, never error, on silent production mutation):
//  1. js/scene3d.js syncCamera `const yaw = -Math.PI / 2;` -> `const yaw = 0;`
//     (fixed rendered north silently rotated to east).
//  2. js/camera.js `const ZOOM_MIN = 0.35;` -> `const ZOOM_MIN = 0.5;`
//     (owner-approved widest zoom silently narrowed).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const MARKER = 'RAID_FIXED_CAMERA_REGRESSION_GREEN';
const root = path.resolve(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// ---------------------------------------------------------------------------
// Synthetic minimal DOM surface sized to the primary mobile landscape test
// viewport (844 x 390 CSS px). Only event plumbing the real Input module
// actually consumes; no game module is replaced.
// ---------------------------------------------------------------------------
const makeTarget = () => ({
  ls: new Map(),
  addEventListener(t, f) { if (!this.ls.has(t)) this.ls.set(t, []); this.ls.get(t).push(f); },
  removeEventListener() {},
  dispatch(t, e) { for (const f of this.ls.get(t) || []) f(e); },
  classList: { add() {}, remove() {}, toggle() {} },
  setPointerCapture() {}, releasePointerCapture() {},
  getBoundingClientRect() { return { left: 0, top: 0, width: 844, height: 390 }; },
  getContext() { return {}; },
});
const canvas = makeTarget(), doc = makeTarget(), win = makeTarget();
doc.body = makeTarget();
doc.getElementById = id => (id === 'game' ? canvas : null);
doc.hidden = false;
win.innerWidth = 844; win.innerHeight = 390;
win.matchMedia = () => ({ matches: true });
win.requestAnimationFrame = () => 0;

const s = {
  window: win, document: doc, console, Date, Math,
  performance: { now: () => 0 }, requestAnimationFrame: () => 0,
};
s.globalThis = s;
vm.createContext(s);
for (const f of ['js/utils.js', 'js/items.js', 'js/equipment.js', 'js/data.js', 'js/camera.js', 'js/input.js', 'js/player.js']) {
  vm.runInContext(read(f), s, { filename: f });
}

const RS = win.RS;
assert.ok(RS && RS.Input && RS.Camera && RS.Player, 'real production Input/Camera/Player modules loaded');
// Audio/Render are inert here (no sound device / GPU in a native suite); the
// real Scene3D syncCamera body and the real main frame body below are used.
RS.Audio = new Proxy({}, { get: () => () => {} });
RS.Render = new Proxy({}, { get: () => () => {} });

// --- Actual rendered lookAt transform: real Scene3D.prototype.syncCamera ---
let eye = null, look = null;
const scsrc = read('js/scene3d.js');
const syncStart = scsrc.indexOf('Scene3D.prototype.syncCamera = function (cam) {');
const syncEnd = scsrc.indexOf('\n  };', syncStart);
assert.ok(syncStart >= 0 && syncEnd > syncStart, 'real renderer syncCamera source absent');
const defs = ['PITCH', 'FOV', 'BASE_DIST', 'LOOK_AHEAD']
  .map(x => scsrc.match(new RegExp('const ' + x + ' = [^;]+;'))[0]).join('\n');
const sync = vm.runInContext(
  '(function(){' + defs + ';const Scene3D={prototype:{}};' +
  scsrc.slice(syncStart, syncEnd + 5) + ';return Scene3D.prototype.syncCamera;})()',
  s, { filename: 'actual-scene3d-sync' });

const scene3d = {
  ready: true, _renderMode: 'raid', _w: 844, _h: 390,
  _vp: { multiplyMatrices() {} },
  camera: {
    position: { set(x, y, z) { eye = { x, y, z }; } },
    lookAt(x, y, z) { look = { x, y, z }; },
    updateProjectionMatrix() {}, updateMatrixWorld() {},
    matrixWorldInverse: { copy() { return this; }, invert() { return this; } },
  },
  syncCamera: sync,
};
RS.Scene3D = scene3d;

const input = new RS.Input(canvas);
const camera = new RS.Camera({ defaultZoom: 0.7 });
const player = new RS.Player(10000, 10000);
const world = { w: 50000, h: 50000, isBlocked() { return false; } };

// --- Actual main.js per-frame binding: camera.update -> syncCamera ->
// player.update, sliced verbatim; only startup init() is replaced in memory. ---
const source = read('js/main.js');
const initMarker = /\n  init\(\);\s*\n}\)\(\);\s*$/;
const frameStart = source.indexOf('if (!frozen) {');
const frameEnd = source.indexOf('// danger gradient / biome announcements', frameStart);
assert.ok(initMarker.test(source) && frameStart >= 0 && frameEnd > frameStart,
  'real main frame binding absent');
const body = source.slice(frameStart + 'if (!frozen) {'.length, frameEnd);
const wrapped = source.replace(initMarker,
  '\nwindow.__fixedProof={bind(c,p,i,w){camera=c;player=p;input=i;world=w;W=844;H=390},' +
  'reset(x,y,a){if(typeof resetCameraFacing==="function")resetCameraFacing(x,y,a);else camera.snap(x,y)},' +
  'tick(dt){' + body + '}};\n})();');
vm.runInContext(wrapped, s, { filename: 'js/main.js' });
const p = win.__fixedProof;
p.bind(camera, player, input, world);

// --- helpers -----------------------------------------------------------------
const deg = x => x * 180 / Math.PI;
const ad = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const absd = (a, b) => Math.abs(deg(ad(a, b)));
const tick = (n = 1) => { for (let j = 0; j < n; j++) p.tick(1 / 60); };
const NORTH = -Math.PI / 2;
const ev = (x, y, id = 1) => ({ pointerType: 'touch', pointerId: id, clientX: x, clientY: y, target: canvas, preventDefault() {}, type: 'pointermove' });
const down = (x, y, id = 1) => { const e = { ...ev(x, y, id), type: 'pointerdown' }; win.dispatch('pointerdown', e); canvas.dispatch('pointerdown', e); };
const move = (x, y, id = 1) => win.dispatch('pointermove', ev(x, y, id));
const up = (x, y, id = 1) => win.dispatch('pointerup', { ...ev(x, y, id), type: 'pointerup' });
// joystick ring: radius 54 px around the touch origin (120, 300)
const at = a => [120 + 54 * Math.cos(a * Math.PI / 180), 300 + 54 * Math.sin(a * Math.PI / 180)];
const yawNow = () => Math.atan2(look.z - eye.z, look.x - eye.x);
const velAng = () => Math.atan2(player.vy, player.vx);

// ---------------------------------------------------------------------------
// 1. Fixed north-up rendered rig + screen-relative held movement, every
//    held input angle, from a real pointerdown/move/up sequence through the
//    real Input stick and the real main frame loop.
// ---------------------------------------------------------------------------
test('fixed rendered north yaw and screen-relative straight held input', () => {
  for (const raw of [-90, -45, 0, 45, 90, 135, 180, -135]) {
    input.reset();
    p.reset(player.x, player.y, NORTH);
    tick(3);
    down(120, 300);
    move(...at(raw));
    tick(90);
    const x0 = player.x, y0 = player.y;
    let worst = 0;
    for (let i = 0; i < 90; i++) { tick(); worst = Math.max(worst, absd(yawNow(), NORTH)); }
    const expect = raw * Math.PI / 180;
    const dis = Math.atan2(player.y - y0, player.x - x0);
    assert.ok(player.speed > 100, 'hero actually moves at raw ' + raw);
    assert.ok(absd(velAng(), expect) < 5, 'velocity direction matches held input at raw ' + raw);
    assert.ok(absd(dis, expect) < 5, 'displacement direction matches held input at raw ' + raw);
    assert.ok(worst < 0.5 && absd(yawNow(), NORTH) < 0.5,
      'rendered yaw stays fixed north while moving at raw ' + raw + ' (worst ' + deg(worst) + ' deg)');
    assert.ok(absd(player.angle, expect) < 5, 'actor faces movement direction at raw ' + raw);
    up(...at(raw));
    tick(60);
    assert.ok(!input.left.active && player.speed < 1, 'release stops the hero at raw ' + raw);
  }
  console.log('PASS actual production frame: fixed north rig + screen-relative held input, 8 angles');
});

// ---------------------------------------------------------------------------
// 2. Owner-approved zoom limits on the real camera module (31camera-wide-
// default): 0.7 closest, 0.35 widest, clamped both ways.
// ---------------------------------------------------------------------------
test('camera zoom retains owner-approved widest 0.35 and closest 0.7 limits', () => {
  assert.equal(camera.userZoom, 0.7, 'closest zoom retained');
  camera.zoomBy(0.1);
  assert.equal(camera.userZoom, 0.35, 'owner-approved further min zoom retained');
  camera.zoomBy(10);
  assert.equal(camera.userZoom, 0.7, 'max zoom retained');
  console.log('PASS actual production Camera clamps to owner-approved [0.35, 0.7]');
});

// ---------------------------------------------------------------------------
// 3. A fresh raid deployment constructs the camera with the owner-approved
//    0.35 default (31camera-wide-default), asserted against real main.js.
// ---------------------------------------------------------------------------
test('fresh deployment uses owner-approved defaultZoom 0.35', () => {
  assert.ok(source.includes('new RS.Camera({ defaultZoom: 0.35 })'),
    'actual main production frame deploys defaultZoom 0.35');
  console.log('PASS actual main.js deploys new RS.Camera({ defaultZoom: 0.35 })');
});

after(() => {
  // Emitted only after the whole suite has run; gate checks status + marker.
  console.log(MARKER);
});
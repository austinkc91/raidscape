'use strict';
// Permanent behavioral regression suite for the P185 loot/interact touch
// activation contract in js/ui.js (Interact + Heal HUD buttons).
//
// Contract under test (actual production registration block, executed here
// through node:vm — no proxy reimplementation of the handler):
//   1. A physical pointerdown must NEVER open/search the loot modal before
//      release (no click-through of rows under the finger).
//   2. A completed tap (pointerdown -> pointerup -> click) activates exactly
//      once; repeated taps each activate exactly once; a stray click with no
//      pointer sequence activates nothing.
//   3. pointercancel (drag-out / gesture takeover) never activates, and a
//      pointerup with a mismatched pointerId never arms the release click.
//   4. Genuine mouse taps and focused keyboard activation (detail-0 click
//      with no pointer sequence) still activate exactly once.
//   5. The unrelated Heal button keeps its immediate pointerdown heal with
//      click dedup, untouched by Interact gating.
//
// The suite is self-contained (node builtins only), resolves js/ui.js relative
// to this file so it executes the real production source of whatever checkout
// it lives in, and fails on real behavioral regressions (e.g. an injected
// doInteract on pointerdown or pointercancel) rather than on missing imports
// or syntax. Run with: node --test tools/tests/raid_loot_touch_activation.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test, after } = require('node:test');

const MARKER = 'RAID_LOOT_TOUCH_REGRESSION_GREEN';
const UI_JS = path.resolve(__dirname, '..', '..', 'js', 'ui.js');

// Extract the actual Interact/Heal registration block from production source
// using stable anchors, exactly as shipped.
function loadActivationBlock() {
  const source = fs.readFileSync(UI_JS, 'utf8');
  const a = source.indexOf('    if (el.interactBtn) {');
  const z = source.indexOf('    if (el.healBtn) {', a);
  const end = source.indexOf('    // Inventory:', z);
  assert(a >= 0 && z > a && end > z,
    'actual production Interact/Heal registration blocks missing in js/ui.js');
  return source.slice(a, end);
}

// Minimal native-event target shim: records listeners and fires synthetic
// pointer/click events with the same shape a browser delivers.
function makeTarget() {
  const map = new Map();
  const t = {
    disabled: false,
    addEventListener(k, f) { if (!map.has(k)) map.set(k, []); map.get(k).push(f); },
    contains(x) { return x === t; },
    setPointerCapture() {}, releasePointerCapture() {},
    hasPointerCapture() { return false; },
    getBoundingClientRect() {
      return { left: 200, top: 200, right: 260, bottom: 260, width: 60, height: 60 };
    },
    fire(k, o = {}) {
      const e = {
        type: k, target: t, currentTarget: t,
        pointerId: 7, pointerType: 'touch', button: 0, isPrimary: true,
        detail: k === 'click' ? 1 : 0, clientX: 230, clientY: 230,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...o
      };
      for (const f of map.get(k) || []) f(e);
      return e;
    }
  };
  return t;
}

// Fresh isolated run of the actual production block per test.
function makeHarness() {
  const block = loadActivationBlock();
  const interact = makeTarget();
  const heal = makeTarget();
  const state = { interacts: 0, heals: 0 };
  const RS = { UI: { onInteract() { state.interacts++; }, onHeal() { state.heals++; } } };
  const context = vm.createContext({
    el: { interactBtn: interact, healBtn: heal },
    RS,
    document: { elementFromPoint: () => interact },
    window: {},
    performance: { now: () => 1 },
    setTimeout: (f) => f(),
    clearTimeout() {}
  });
  vm.runInContext(block, context, { filename: 'actual-js/ui.js-activation-block' });
  return { interact, heal, state };
}

let checks = 0;
const failures = [];
function ck(cond, msg, details) {
  checks++;
  if (!cond) {
    failures.push(msg);
    throw new assert.AssertionError({
      message: 'LOOT_TOUCH_REGRESSION: ' + msg + ' ' + JSON.stringify(details || {}),
      operator: 'behavioral'
    });
  }
}

test('P185 touch tap: pointerdown never exposes modal; completed release activates exactly once', () => {
  const h = makeHarness();
  const down = h.interact.fire('pointerdown');
  ck(h.state.interacts === 0, 'physical first down must not activate before release', { interacts: h.state.interacts });
  ck(down.defaultPrevented === true, 'pointerdown must preventDefault to block synthetic mouse/click-through', {});
  h.interact.fire('pointerup');
  h.interact.fire('click');
  ck(h.state.interacts === 1, 'completed physical tap must activate exactly once', { interacts: h.state.interacts });
  ck(h.state.heals === 0, 'interact tap must not touch heal control', { heals: h.state.heals });
});

test('P185 pointercancel and drag-out never activate', () => {
  const h = makeHarness();
  // Gesture taken over mid-press: cancel with the same pointer id, then a
  // late up/click for that id must do nothing.
  h.interact.fire('pointerdown', { pointerId: 8 });
  h.interact.fire('pointercancel', { pointerId: 8 });
  h.interact.fire('pointerup', { pointerId: 8 });
  h.interact.fire('click', { pointerId: 8 });
  ck(h.state.interacts === 0, 'canceled pointer must never open/search', { interacts: h.state.interacts });
  // Drag-out: press then release with a different pointer id (finger slid
  // off the button); the stray click must not fall through onto rows.
  h.interact.fire('pointerdown', { pointerId: 9 });
  h.interact.fire('pointerup', { pointerId: 10 });
  h.interact.fire('click', { pointerId: 9 });
  ck(h.state.interacts === 0, 'mismatched release (drag-out) must not arm activation', { interacts: h.state.interacts });
  // A fresh completed tap still works after the canceled/dragged sequences.
  h.interact.fire('pointerdown', { pointerId: 11 });
  h.interact.fire('pointerup', { pointerId: 11 });
  h.interact.fire('click', { pointerId: 11 });
  ck(h.state.interacts === 1, 'valid tap after cancel/drag-out must still activate once', { interacts: h.state.interacts });
});

test('P185 stray click without press does nothing; consecutive taps each activate once', () => {
  const h = makeHarness();
  h.interact.fire('click');
  ck(h.state.interacts === 0, 'click with no pointerdown must not activate', { interacts: h.state.interacts });
  h.interact.fire('pointerdown'); h.interact.fire('pointerup'); h.interact.fire('click');
  ck(h.state.interacts === 1, 'first completed tap activates once', { interacts: h.state.interacts });
  h.interact.fire('pointerdown'); h.interact.fire('pointerup'); h.interact.fire('click');
  ck(h.state.interacts === 2, 'second completed tap activates once more (no dedup leak)', { interacts: h.state.interacts });
  // After release consumption a duplicate trailing click must not double-fire.
  h.interact.fire('click');
  ck(h.state.interacts === 2, 'consumed tap must not re-activate on stray click', { interacts: h.state.interacts });
});

test('P185 mouse tap and focused keyboard activation still work', () => {
  const h = makeHarness();
  h.interact.fire('pointerdown', { pointerType: 'mouse', pointerId: 1 });
  h.interact.fire('pointerup', { pointerType: 'mouse', pointerId: 1 });
  h.interact.fire('click', { pointerType: 'mouse', pointerId: 1 });
  ck(h.state.interacts === 1, 'genuine mouse tap must open once', { interacts: h.state.interacts });
  // Keyboard Enter/Space: detail-0 click, no pointer sequence.
  h.interact.fire('click', { detail: 0, pointerType: '', pointerId: -1 });
  ck(h.state.interacts === 2, 'keyboard activation must open exactly once', { interacts: h.state.interacts });
  // Non-matching detail-0-looking events after a real tap must not double-fire.
  h.interact.fire('click', { detail: 2 });
  ck(h.state.interacts === 2, 'ordinary detail>0 click must not activate without armed tap', { interacts: h.state.interacts });
});

test('P185 heal control: immediate pointerdown heal with click dedup, untouched by interact gating', () => {
  const h = makeHarness();
  h.heal.fire('pointerdown');
  ck(h.state.heals === 1, 'heal must fire immediately on pointerdown', { heals: h.state.heals });
  h.heal.fire('click');
  ck(h.state.heals === 1, 'heal follow-up click must be deduped', { heals: h.state.heals });
  ck(h.state.interacts === 0, 'heal interaction must never trigger loot interact', { interacts: h.state.interacts });
});

after(() => {
  if (failures.length === 0 && checks >= 14) {
    console.log(MARKER, checks, 0);
  } else {
    console.log('RAID_LOOT_TOUCH_REGRESSION_RED', checks, failures.length, JSON.stringify(failures));
  }
});
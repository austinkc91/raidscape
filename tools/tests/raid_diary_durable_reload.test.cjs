'use strict';
// Permanent behavioral regression suite: raid diary durable reload
// (Borrowed Dawn story debrief). Runs the ACTUAL production js/ modules in
// an isolated VM realm (Save + Quests + UI, same realm) with a real
// read-only localStorage adapter stub. Everything resolves relative to
// process.cwd(); no private paths, no tools, no network.
//
// Known regressions this suite must reject (independent mutants):
//  (a) malformed persisted numeric coercion — storyRaidNotes accepting a
//      persisted string/boolean/fraction as durable progress instead of
//      only genuine non-negative finite integers;
//  (b) ordinary quest leak — the story-only debrief filter admitting any
//      defined quest instead of borrowed_dawn_* story quests only.
//
// Coverage: typed malformed/valid persisted values incl. a real Save.load()
// reload, quota refusal and recovered write, fail-closed storage states
// (absent key / throwing getItem / corrupt JSON / handle-less realm),
// ordinary/unknown/undefined-step honesty, MIA vs extracted result markup,
// and strict no-mutation of live Save state, storage and autosaves.
const fs = require('fs'), vm = require('vm'), path = require('path');

let bad = 0;
function ck(label, ok, info) {
  console.log(ok ? 'PASS' : 'FAIL', label, info === undefined ? '' : JSON.stringify(info));
  if (!ok) bad++;
}

const STORY = 'borrowed_dawn_lanterns';
const KEY = 'raidscape.save';
const CIRCLE = { x: 2600, y: 5800, alive: true };   // real Druid Circle site
const OBELISK = { x: 5800, y: 1800, alive: true };  // real Whispering Obelisk site
const OLDWOOD = { x: 4600, y: 1500, alive: true };  // ordinary quest site
const MODULES = ['utils', 'data', 'items', 'skills', 'save', 'sockets',
  'followers', 'collection', 'alchemy', 'quests', 'enchanting', 'discovery'];

function src(name) {
  return fs.readFileSync(path.join(process.cwd(), 'js', name + '.js'), 'utf8');
}

// Isolated browser-like realm: real production modules, genuine Save/Quests/
// UI wiring, stub localStorage that records writes and can fail on demand.
function env() {
  let writes = 0, fail = false;
  const store = new Map();
  const w = {
    localStorage: {
      getItem: k => store.get(k) || null,
      setItem(k, v) { if (fail) throw Error('QuotaExceededError'); writes++; store.set(k, String(v)); },
      removeItem: k => store.delete(k),
    },
    addEventListener() {},
  };
  const el = () => ({
    textContent: '', innerHTML: '',
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    style: { setProperty() {}, removeProperty() {} },
    contains() { return true; }, appendChild() {}, setAttribute() {},
    querySelector() { return el(); }, addEventListener() {},
  });
  const c = vm.createContext({
    window: w,
    document: { body: el(), createElement: el, getElementById: el, addEventListener() {} },
    console: { warn() {}, log() {}, error() {} },
    Math, JSON, Date, setTimeout() { return 0; }, clearTimeout() {},
  });
  for (const f of MODULES) vm.runInContext(src(f), c, { filename: f + '.js' });
  vm.runInContext(src('ui'), c, { filename: 'ui.js' });
  const R = w.RS, S = R.Save;
  S.load();
  R.Audio = { click() {}, levelUp() {}, extracted() {}, kia() {} };
  S.save();
  let loads = 0;
  const origLoad = S.load;
  Object.defineProperty(S, 'load', {
    value: function () { loads++; return origLoad.apply(this, arguments); },
    writable: true, configurable: true,
  });
  return {
    R, S, U: R.UI, win: w, store,
    n: () => writes, fail: v => { fail = v; }, loads: () => loads,
    persisted: () => { const raw = store.get(KEY); return raw ? JSON.parse(raw).quests : null; },
  };
}

const sum = rows => rows.reduce((t, r) => t + r.delta, 0);

// ---------------------------------------------------------------------------
// (1) Typed durability + ACTUAL reload. Only a genuine non-negative finite
// integer persisted in storage may be claimed; a string/boolean/fraction is
// not reload-durable and must report nothing — both in the direct read-only
// debrief path and after a real Save.load() of the same bytes.
// ---------------------------------------------------------------------------
const TYPED = [
  ['valid integer', 1, 1],
  ['malformed string', '1', 0],
  ['malformed boolean', true, 0],
  ['fractional not durable', 0.5, 0],
];
for (const [label, raw, expect] of TYPED) {
  const e = env(), S = e.S, U = e.U, Q = e.R.Quests;
  Q.start(STORY);
  const before = JSON.parse(JSON.stringify(S.getQuests()));
  Q.onLocationCheck(CIRCLE);
  const after = JSON.parse(JSON.stringify(S.getQuests()));
  // Forge the persisted bytes to the malformed/valid type under test.
  const saved = JSON.parse(e.store.get(KEY));
  saved.quests[STORY].steps.visit_circle = raw;
  e.store.set(KEY, JSON.stringify(saved));
  const ident = S.data, questRef = S.getQuests();
  const writes = e.n(), loads = e.loads(), disk = e.store.get(KEY), bytes = JSON.stringify(S.data);
  const rows = U.storyRaidNotes(before, after, 'missing');
  ck('typed ' + label + ': debrief claims only genuine durable integers',
    sum(rows) === expect && rows.every(r => r.questId === STORY && r.stepId === 'visit_circle') &&
    rows.every(r => r.outcome === 'missing'), { raw, rows });
  ck('typed ' + label + ': debrief is net-neutral (no load/write/mutation)',
    S.data === ident && S.getQuests() === questRef && e.n() === writes &&
    e.loads() === loads && e.store.get(KEY) === disk && JSON.stringify(S.data) === bytes);
  S.load(); // genuine reload of the same forged bytes
  const reloaded = Number(S.getQuests()[STORY].steps.visit_circle) || 0;
  ck('typed ' + label + ': actual Save.load() normalizes to ' + expect, reloaded === expect, { reloaded });
}

// ---------------------------------------------------------------------------
// (2) Quota refusal and recovered write: a refused save is never claimed as
// KEPT; after storage recovers and a genuine save persists the profile, the
// truly stored steps report with the extracted stamp.
// ---------------------------------------------------------------------------
{
  const e = env(), S = e.S, U = e.U, Q = e.R.Quests;
  Q.start(STORY);
  S.setQuestState(STORY, { status: 'in_progress', steps: { visit_circle: 0, visit_obelisk: 0, extract_alive: 0 } });
  const before = JSON.parse(JSON.stringify(S.getQuests()));
  e.fail(true); // durable storage refuses every write
  Q.onLocationCheck(CIRCLE);
  const afterRefused = JSON.parse(JSON.stringify(S.getQuests()));
  const rowsRefused = U.storyRaidNotes(before, afterRefused, 'missing');
  ck('quota refused: in-memory-only progress never claimed',
    rowsRefused.length === 0 && afterRefused[STORY].steps.visit_circle === 1, { rowsRefused });
  e.fail(false); // storage recovers; genuine saves persist again
  Q.onLocationCheck(OBELISK);
  Q.onExtract([]);
  const afterRecovered = JSON.parse(JSON.stringify(S.getQuests()));
  const rowsRecovered = U.storyRaidNotes(before, afterRecovered, 'extracted');
  ck('quota recovered: exactly the persisted steps report, extracted stamp',
    rowsRecovered.length === 3 &&
    rowsRecovered.map(r => r.stepId).join(',') === 'visit_circle,visit_obelisk,extract_alive' &&
    rowsRecovered.every(r => r.delta === 1 && r.outcome === 'extracted' && r.questId === STORY), { rowsRecovered });
}

// ---------------------------------------------------------------------------
// (3) Fail-closed durable storage: absent key, throwing getItem (blocked
// storage), corrupt JSON, and the handle-less embedded realm all suppress
// the debrief and never fall back to Save.load or mutate anything.
// ---------------------------------------------------------------------------
{
  const e = env(), S = e.S, U = e.U, Q = e.R.Quests;
  Q.start(STORY);
  S.setQuestState(STORY, { status: 'in_progress', steps: { visit_circle: 0, visit_obelisk: 0, extract_alive: 0 } });
  const before = JSON.parse(JSON.stringify(S.getQuests()));
  e.fail(true);
  Q.onLocationCheck(CIRCLE); // memory-only progress; storage untouched
  const live = S.getQuests();
  const dataMid = JSON.stringify(S.data), writes = e.n(), loads = e.loads();
  const stGood = e.store.get(KEY), giReal = e.win.localStorage.getItem;

  e.store.delete(KEY);
  const rowsAbsent = U.storyRaidNotes(before, live, 'missing');
  ck('absent key fails closed', rowsAbsent.length === 0 && e.loads() === loads &&
    e.n() === writes && JSON.stringify(S.data) === dataMid, { rowsAbsent });

  e.store.set(KEY, stGood);
  e.win.localStorage.getItem = () => { throw Error('SecurityError'); };
  const rowsDenied = U.storyRaidNotes(before, live, 'missing');
  ck('getter-denied storage fails closed without Save.load', rowsDenied.length === 0 &&
    e.loads() === loads && e.n() === writes && JSON.stringify(S.data) === dataMid, { rowsDenied });

  e.win.localStorage.getItem = giReal;
  e.store.set(KEY, '{{{ not json');
  const rowsCorrupt = U.storyRaidNotes(before, live, 'missing');
  ck('corrupt save JSON fails closed without Save.load', rowsCorrupt.length === 0 &&
    e.loads() === loads && e.n() === writes && JSON.stringify(S.data) === dataMid, { rowsCorrupt });
  e.store.set(KEY, stGood);

  // Handle-less embedded realm: ui.js with no localStorage adapter at all.
  const hw = { RS: e.R, addEventListener() {} };
  const cc = vm.createContext({
    window: hw, console: { warn() {}, log() {}, error() {} },
    document: { getElementById() { return null; } },
    Date, Math, setTimeout() { return 0; }, clearTimeout() {},
  });
  vm.runInContext(src('ui'), cc, { filename: 'ui-headless.js' });
  const rowsHandleless = e.R.UI.storyRaidNotes(before, live, 'missing');
  ck('handle-less realm fails closed, net-neutral', rowsHandleless.length === 0 &&
    JSON.stringify(S.data) === dataMid && e.n() === writes && e.store.get(KEY) === stGood,
    { rowsHandleless });
}

// ---------------------------------------------------------------------------
// (4) Honesty filters: ordinary quests never leak into the story debrief
// (while still advancing normally), unknown quest ids and undefined story
// steps are excluded, and unchanged steps stay silent.
// ---------------------------------------------------------------------------
{
  const e = env(), S = e.S, U = e.U, Q = e.R.Quests;
  Q.start('goblin_diplomacy'); // ordinary legacy quest, real steps
  const before = JSON.parse(JSON.stringify(S.getQuests()));
  Q.onLocationCheck(OLDWOOD);
  const after = JSON.parse(JSON.stringify(S.getQuests()));
  const rows = U.storyRaidNotes(before, after, 'extracted');
  ck('ordinary quest never leaks into story debrief (but still advances)',
    rows.length === 0 && after.goblin_diplomacy.steps.reach_oldwood === 1 &&
    Q.status('goblin_diplomacy') === 'in_progress', { rows });

  Q.start(STORY);
  S.setQuestState(STORY, { status: 'in_progress', steps: { visit_circle: 2, bogus_step: 5 } });
  S.setQuestState('not_a_real_quest', { status: 'in_progress', steps: { x: 1 } });
  const a6 = JSON.parse(JSON.stringify(S.getQuests()));
  S.setQuestState(STORY, { status: 'in_progress', steps: { visit_circle: 2, bogus_step: 6 } });
  S.setQuestState('not_a_real_quest', { status: 'in_progress', steps: { x: 2 } });
  const b6 = JSON.parse(JSON.stringify(S.getQuests()));
  const rows6 = U.storyRaidNotes(a6, b6, 'extracted');
  ck('unknown quest id + undefined step excluded', rows6.length === 0, { rows6 });

  const rows7 = U.storyRaidNotes(b6, JSON.parse(JSON.stringify(S.getQuests())), 'missing');
  ck('unchanged steps stay silent (no clutter)', rows7.length === 0, { rows7 });
  ck('malformed inputs tolerated (null after / non-string outcome never throw)',
    U.storyRaidNotes(null, null, 'missing').length === 0 &&
    Array.isArray(U.storyRaidNotes({}, null, 42)) &&
    U.storyRaidNotes({}, null, 42).length === 0);
}

// ---------------------------------------------------------------------------
// (5) Result markup: MIA keeps honest "KEPT · NOT BANKED" rows with no banked
// checkmark; extracted shows the BANKED stamp; ordinary results with no story
// notes (or no storyNotes key at all) render nothing and stay hidden.
// ---------------------------------------------------------------------------
function resultEls() {
  const rec = { calls: [] };
  const mk = () => ({
    textContent: '', innerHTML: '',
    classList: {
      add: c => rec.calls.push('add:' + c), remove: c => rec.calls.push('remove:' + c),
      contains: () => false, toggle: () => {},
    },
    style: { setProperty() {}, removeProperty() {} },
  });
  return { rec, els: { card: mk(), kicker: mk(), title: mk(), sub: mk(), stats: mk(), expedition: mk() } };
}
{
  const e = env(), S = e.S, U = e.U, Q = e.R.Quests;
  Q.start(STORY);
  const before = JSON.parse(JSON.stringify(S.getQuests()));
  Q.onLocationCheck(CIRCLE);
  const after = JSON.parse(JSON.stringify(S.getQuests()));
  const miaRows = U.storyRaidNotes(before, after, 'missing');
  ck('MIA diff produced one genuine row', miaRows.length === 1 && miaRows[0].delta === 1);

  const fakeRaid = { elapsed: 61, kills: 2, timeLeft: 120, distanceMeters: () => 432, zone: { name: 'Druid Circle' } };
  const fakeSave = { stats: { raids: 3 } };

  let r = resultEls();
  U.el.resultCard = r.els.card; U.el.resultKicker = r.els.kicker; U.el.resultTitle = r.els.title;
  U.el.resultSub = r.els.sub; U.el.resultStats = r.els.stats; U.el.resultExpedition = r.els.expedition;
  U.showResult('missing', fakeRaid, fakeSave, { value: 0, count: 0, objectives: [], discoveries: [], storyNotes: miaRows }, null);
  const miaHtml = r.els.expedition.innerHTML;
  ck('MIA renders STORY DEBRIEF with KEPT · NOT BANKED, no banked claim',
    miaHtml.includes('STORY DEBRIEF') && miaHtml.includes('Lanterns Beneath the Pines') &&
    miaHtml.includes('Reach the Druid Circle') && miaHtml.includes('KEPT · NOT BANKED') &&
    !miaHtml.includes('✓') && r.els.expedition.textContent !== undefined &&
    r.rec.calls.includes('remove:hidden') && U.el.resultTitle.textContent === 'MISSING IN ACTION',
    { html: miaHtml.slice(0, 140) });

  Q.onLocationCheck(OBELISK);
  Q.onExtract([]);
  const a3 = JSON.parse(JSON.stringify(S.getQuests()));
  const bankRows = U.storyRaidNotes(after, a3, 'extracted');
  r = resultEls();
  U.el.resultCard = r.els.card; U.el.resultKicker = r.els.kicker; U.el.resultTitle = r.els.title;
  U.el.resultSub = r.els.sub; U.el.resultStats = r.els.stats; U.el.resultExpedition = r.els.expedition;
  U.showResult('extracted', fakeRaid, fakeSave, { value: 0, count: 0, objectives: [], discoveries: [], storyNotes: bankRows }, null);
  const bankHtml = r.els.expedition.innerHTML;
  ck('extracted renders ✓ BANKED stamp for persisted steps',
    bankHtml.includes('STORY DEBRIEF') && bankHtml.includes('✓') && bankHtml.includes('· BANKED') &&
    bankHtml.includes('Reach the Whispering Obelisk') && U.el.resultTitle.textContent === 'EXTRACTED',
    { html: bankHtml.slice(0, 140) });

  r = resultEls();
  U.el.resultCard = r.els.card; U.el.resultKicker = r.els.kicker; U.el.resultTitle = r.els.title;
  U.el.resultSub = r.els.sub; U.el.resultStats = r.els.stats; U.el.resultExpedition = r.els.expedition;
  U.showResult('extracted', fakeRaid, fakeSave, { value: 0, count: 0, objectives: [], discoveries: [], storyNotes: [] }, null);
  ck('ordinary unchanged result: no clutter, panel hidden',
    r.els.expedition.innerHTML === '' && r.rec.calls.includes('add:hidden'));
  r = resultEls();
  U.el.resultCard = r.els.card; U.el.resultKicker = r.els.kicker; U.el.resultTitle = r.els.title;
  U.el.resultSub = r.els.sub; U.el.resultStats = r.els.stats; U.el.resultExpedition = r.els.expedition;
  U.showResult('killed', fakeRaid, fakeSave, { value: 0, count: 0 }, null);
  ck('legacy summary without storyNotes key: unchanged hidden path',
    r.els.expedition.innerHTML === '' && r.rec.calls.includes('add:hidden') &&
    U.el.resultTitle.textContent === 'KILLED IN ACTION');

  // Strict net-neutrality: rendering the debrief mutates no Save state,
  // writes nothing to durable storage and never falls back to Save.load.
  const dataNN = JSON.stringify(S.data), writesNN = e.n(), loadsNN = e.loads();
  r = resultEls();
  U.el.resultCard = r.els.card; U.el.resultKicker = r.els.kicker; U.el.resultTitle = r.els.title;
  U.el.resultSub = r.els.sub; U.el.resultStats = r.els.stats; U.el.resultExpedition = r.els.expedition;
  U.showResult('missing', fakeRaid, fakeSave, { value: 0, count: 0, objectives: [], discoveries: [], storyNotes: [] }, null);
  ck('showResult is net-neutral (no Save mutation, no storage writes, no Save.load)',
    JSON.stringify(S.data) === dataNN && e.n() === writesNN && e.loads() === loadsNN);
}

// ---------------------------------------------------------------------------
// (6) Production wiring intact: raid spawn captures the quest snapshot,
// finishRaid computes the debrief after recordRaid and before showResult.
// ---------------------------------------------------------------------------
{
  const mainSrc = src('main');
  const spawn = mainSrc.indexOf('raid.storySpawnQuests = (RS.Save && RS.Save.getQuests)');
  const rec = mainSrc.indexOf('RS.Save.recordRaid(outcome, stats, summary);');
  const calc = mainSrc.indexOf('summary.storyNotes = RS.UI.storyRaidNotes(raid.storySpawnQuests, RS.Save.getQuests(), outcome)');
  const shown = mainSrc.indexOf('RS.UI.showResult(outcome, raid, RS.Save.data, summary, xpSummary);');
  ck('main.js wiring intact (capture → recordRaid → diff → showResult)',
    spawn > -1 && rec > -1 && calc > -1 && shown > -1 && rec < calc && calc < shown);
}

if (bad) {
  console.log('RAID_DIARY_DURABILITY_REGRESSION_RED', bad, 'checks failed');
  process.exitCode = 1;
} else {
  console.log('RAID_DIARY_DURABILITY_REGRESSION_GREEN');
  process.exitCode = 0;
}
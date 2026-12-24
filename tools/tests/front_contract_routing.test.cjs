const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup(id) {
  let click;
  const brief = { addEventListener(type, handler) { if (type === 'click') click = handler; } };
  const disk = new Map();
  const localStorage = {
    getItem: key => disk.get(key) || null,
    setItem: (key, value) => disk.set(key, value),
    removeItem: key => disk.delete(key)
  };
  const context = vm.createContext({
    window: { localStorage, addEventListener() {} },
    document: { getElementById: key => key === 'select-brief' ? brief : null }
  });
  for (const file of ['utils', 'data', 'regions', 'items', 'equipment', 'skills', 'save', 'front']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../../js', file + '.js'), 'utf8'), context, { filename: file });
  }
  const { Front, Contracts, Regions, Save } = context.window.RS;
  const contract = Contracts.get(id);
  Contracts.offered = () => [contract];
  const [host, away] = Regions.list;
  away.mobCamps = [];
  away.bossLairs = [];
  Save.load();
  function claim(contractId) {
    Save.recordContract(Contracts.dayKey(), contractId);
    Save.load();
    assert.ok(Contracts.isCompletedToday(contractId));
  }
  Front.init();
  Front.state.regionId = away.id;
  Front.refresh();
  assert.ok(brief.innerHTML.includes('data-objective-route-go="' + host.id + '"'));
  const button = { getAttribute: key => key === 'data-objective-route-go' ? host.id : id };
  return { Front, claim, brief, host, away,
    route: () => click({ preventDefault() {}, target: { closest: () => button } }) };
}

for (const id of ['lost_camp', 'slay_treant']) {
  test(id + ' shows claimed status even away from the target', () => {
    const { Front, claim, brief } = setup(id);
    claim(id);
    Front.refresh();
    assert.match(brief.innerHTML, /claimed today/);
    assert.doesNotMatch(brief.innerHTML, /data-objective-route-go|target not in|pursue it/);
  });

  test(id + ' rejects a stale route after claim', () => {
    const { Front, claim, away, route, brief } = setup(id);
    claim(id);
    route();
    assert.equal(Front.state.regionId, away.id);
    assert.doesNotMatch(brief.innerHTML, /data-objective-route-go/);
  });

  test(id + ' still routes after a different contract is claimed', () => {
    const { Front, claim, host, route, brief } = setup(id);
    claim('other');
    route();
    assert.equal(Front.state.regionId, host.id);
    assert.match(brief.innerHTML, /extract alive/);
  });
}

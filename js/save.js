// Raidscape — versioned localStorage save. Never throws on bad/old data.
(function () {
  const RS = window.RS = window.RS || {};
  const KEY = 'raidscape.save';
  const VERSION = 2;

  function defaults() {
    return {
      version: VERSION,
      stats: { raids: 0, extractions: 0, mia: 0, kia: 0, kills: 0, totalDistanceM: 0, bestTimeLeft: 0 },
      settings: { sound: true },
    };
  }

  let data = defaults();

  function num(v, fallback) {
    return (typeof v === 'number' && isFinite(v) && v >= 0) ? v : fallback;
  }

  // Tolerant migration: accept any object, keep only fields we understand.
  function migrate(raw) {
    const out = defaults();
    if (!raw || typeof raw !== 'object') return out;
    const st = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
    out.stats.raids = Math.floor(num(st.raids, 0));
    out.stats.extractions = Math.floor(num(st.extractions, 0));
    out.stats.mia = Math.floor(num(st.mia, 0));
    out.stats.kia = Math.floor(num(st.kia, 0));
    out.stats.kills = Math.floor(num(st.kills, 0));
    out.stats.totalDistanceM = num(st.totalDistanceM, 0);
    out.stats.bestTimeLeft = num(st.bestTimeLeft, 0);
    const se = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    out.settings.sound = se.sound !== false;
    return out;
  }

  function load() {
    try {
      const raw = window.localStorage.getItem(KEY);
      if (raw) data = migrate(JSON.parse(raw));
      else data = defaults();
    } catch (e) {
      data = defaults();
    }
    return data;
  }

  function save() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) { /* private mode / quota — ignore */ }
  }

  function recordRaid(outcome, stats) {
    const st = data.stats;
    st.raids += 1;
    if (outcome === 'extracted') {
      st.extractions += 1;
      if (stats && stats.timeLeft > st.bestTimeLeft) st.bestTimeLeft = stats.timeLeft;
    } else if (outcome === 'killed') {
      st.kia += 1;
    } else {
      st.mia += 1;
    }
    if (stats && isFinite(stats.distanceM)) st.totalDistanceM += Math.max(0, stats.distanceM);
    if (stats && isFinite(stats.kills)) st.kills += Math.max(0, Math.floor(stats.kills));
    save();
    return data;
  }

  RS.Save = {
    load,
    save,
    recordRaid,
    get data() { return data; },
  };
})();

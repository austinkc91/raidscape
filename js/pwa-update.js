// Raidscape — auto-update checker (injected into index.html by sw.js).
// GitHub Pages serves every file with Cache-Control: max-age=600 and an ETag
// whose prefix is the deploy time, so the ETag of index.html identifies the
// deployed build. On open, on returning to the app (visibilitychange/pageshow/
// focus) and every minute while visible, compare the live ETag with the one
// this page loaded; if a newer deploy is live, reload (never mid-raid: it
// waits until the raid ends). Also asks the service worker to update itself.
(function () {
  'use strict';
  if (window.__rsUpdateCheck) return;
  window.__rsUpdateCheck = true;

  var KEY_LOADED = 'rs.deploy.loaded';
  var KEY_TARGET = 'rs.deploy.reloadedFor';
  var loadedEtag = null;
  var pendingReload = false;
  var checking = false;
  var baselineUnknown = false;
  var lastCheck = 0;

  function ss(fn, fallback) {
    try { return fn(window.sessionStorage); } catch (e) { return fallback; }
  }

  function indexHref() {
    return new URL('index.html', document.baseURI).href;
  }

  function fetchEtag() {
    // Unique query so the CDN edge can't answer with the previous deploy's ETag.
    var u = indexHref() + '?__cb=' + Date.now().toString(36);
    return fetch(u, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
      if (r && r.ok) showBuild(r.headers.get('last-modified'));
      return r && r.ok ? r.headers.get('etag') : null;
    }).catch(function () { return null; });
  }

  // Small build stamp (deploy time) in the bottom-left corner, hidden mid-raid.
  var buildEl = null, buildShown = null;
  function showBuild(lm) {
    try {
      if (!buildShown && lm) {
        var d = new Date(lm);
        if (!isNaN(d)) buildShown = 'Build ' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' +
          d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      }
      if (!buildShown || !document.body) return;
      if (!buildEl) {
        buildEl = document.createElement('div');
        buildEl.id = 'rs-build';
        buildEl.style.cssText = 'position:fixed;left:calc(6px + env(safe-area-inset-left));bottom:calc(4px + env(safe-area-inset-bottom));' +
          'font:11px/1.2 sans-serif;color:rgba(255,240,200,.55);pointer-events:none;z-index:9999;';
        document.body.appendChild(buildEl);
      }
      buildEl.textContent = buildShown;
      buildEl.style.display = inRaid() ? 'none' : 'block';
    } catch (e) {}
  }
  setInterval(function () { if (buildEl) buildEl.style.display = inRaid() ? 'none' : 'block'; }, 1000);

  function inRaid() {
    try { return !!(window.__game && window.__game.screen === 'raid'); } catch (e) { return false; }
  }

  function updateSW() {
    try {
      if (!('serviceWorker' in navigator)) return;
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg) reg.update().catch(function () {});
      }).catch(function () {});
    } catch (e) {}
  }

  // Loop guard: a flapping CDN edge must never reload-loop the phone (a stale
  // build is the safe outcome). Each target ETag gets its own budget — at most
  // MAX_RELOADS_PER_ETAG reloads, and no two within RELOAD_WINDOW_MS.
  // Remembering only the immediately-prior target let an alternating edge
  // (real ETag <-> stale edge) bypass the guard entirely: alternating pairs
  // produced 5+ reload cycles in 30 s on real Chrome. Per-ETag budgets make
  // the storm terminate regardless of document speed; a genuinely new deploy
  // (etag never reloaded) still applies at once, so later stable deployments
  // are never permanently blocked.
  var MAX_RELOADS_PER_ETAG = 2;
  var RELOAD_WINDOW_MS = 30000;
  var LEDGER_MAX = 8;
  function reloadLedger() {
    var raw = ss(function (s) { return s.getItem(KEY_TARGET); }, null);
    if (!raw) return [];
    try {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(function (e) {
          return Array.isArray(e) && typeof e[0] === 'string';
        });
      }
    } catch (e) {}
    var parts = String(raw).split('|'); // legacy "etag|ts" single entry
    return [[parts[0], 1, Number(parts[1]) || 0]];
  }
  function reloadFor(etag) {
    if (inRaid()) { pendingReload = true; return; }
    var ts = Date.now();
    var ledger = reloadLedger();
    var entry = null;
    for (var i = 0; i < ledger.length; i++) {
      if (ledger[i][0] === etag) entry = ledger[i];
    }
    if (entry && (entry[1] >= MAX_RELOADS_PER_ETAG ||
        ts - (Number(entry[2]) || 0) < RELOAD_WINDOW_MS)) return; // flapping edge
    if (!entry) {
      entry = [etag, 0, 0];
      ledger.push(entry);
      while (ledger.length > LEDGER_MAX) ledger.shift();
    }
    entry[1] += 1;
    entry[2] = ts;
    ss(function (s) { s.setItem(KEY_TARGET, JSON.stringify(ledger)); });
    location.reload();
  }

  function check(force) {
    var now = Date.now();
    if (checking || (!force && now - lastCheck < 15000)) return;
    if (!navigator.onLine) return;
    checking = true;
    lastCheck = now;
    updateSW();
    fetchEtag().then(function (etag) {
      checking = false;
      if (!etag) return;
      if (baselineUnknown) {
        // The page itself loaded offline (from cache): reload once online to get the live build.
        // Never commit the baseline while a raid is running: reloadFor() would defer it,
        // and storing loadedEtag now would make every post-raid check compare against the
        // new etag and consider the page already up to date — the deferred update would
        // never apply. Keep the baseline unknown and re-run this logic once out of raid.
        if (inRaid()) { pendingReload = true; return; }
        baselineUnknown = false;
        loadedEtag = etag;
        reloadFor(etag);
        return;
      }
      if (!loadedEtag) {
        loadedEtag = etag;
        ss(function (s) { s.setItem(KEY_LOADED, etag); });
        return;
      }
      if (etag !== loadedEtag) reloadFor(etag);
    }, function () { checking = false; });
  }

  // The ETag this page was served with: read it right away, before anything changes.
  fetchEtag().then(function (etag) {
    if (!etag) { baselineUnknown = true; return; }
    // After our own reload, the stored target is the deploy we reloaded for.
    loadedEtag = etag;
    ss(function (s) { s.setItem(KEY_LOADED, etag); });
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') check(true);
  });
  window.addEventListener('pageshow', function () { check(true); });
  window.addEventListener('focus', function () { check(false); });
  window.addEventListener('online', function () { check(true); });

  setInterval(function () {
    if (pendingReload && !inRaid()) { pendingReload = false; check(true); return; }
    if (document.visibilityState === 'visible') check(true);
  }, 60000);

  // A new service worker taking over never forces a reload by itself; the
  // ETag check decides, so a mid-raid session is never interrupted.
  window.__rsUpdate = { check: function () { check(true); } };
})();

// Raidscape — service worker: offline play + always-fresh deploys.
// Strategy: network-first (cache: 'no-store', bypassing the HTTP cache) for every
// same-origin GET, cache fallback only when offline. HTML responses get the
// auto-update checker (js/pwa-update.js) injected, so new deploys show up on
// open without anyone bumping a version. update.html is a self-contained
// escape hatch page and is served untouched.
(function () {
  const CACHE_VERSION = 'v3';
  const CACHE_NAME = 'raidscape-' + CACHE_VERSION;
  const UPDATE_SRC = 'js/pwa-update.js';

  const PRECACHE = [
    'index.html',
    'manifest.webmanifest',
    'css/style.css',
    'icons/icon.svg',
    'icons/icon-180.png',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-maskable-512.png',
    'js/utils.js',
    'js/items.js',
    'js/data.js',
    'js/skills.js',
    'js/save.js',
    'js/crafting.js',
    'js/audio.js',
    'js/input.js',
    'js/camera.js',
    'js/loot.js',
    'js/world.js',
    'js/player.js',
    'js/raid.js',
    'js/combat.js',
    'js/render.js',
    'js/ui.js',
    'js/lootui.js',
    'js/pause.js',
    'js/settings.js',
    'js/home.js',
    'js/main.js',
    UPDATE_SRC,
  ];

  function absolute(path) {
    return new URL(path, self.location).href;
  }

  function indexUrl() {
    return absolute('index.html');
  }

  self.addEventListener('install', function (event) {
    event.waitUntil(
      caches.open(CACHE_NAME).then(function (cache) {
        // Don't abort the whole install if one file fails; reload bypasses the HTTP cache.
        return Promise.all(
          PRECACHE.map(function (path) {
            return cache.add(new Request(absolute(path), { cache: 'reload' })).catch(function () {});
          })
        );
      }).then(function () {
        return self.skipWaiting();
      })
    );
  });

  self.addEventListener('activate', function (event) {
    event.waitUntil(
      caches.keys().then(function (keys) {
        return Promise.all(
          keys.map(function (key) {
            if (key.indexOf('raidscape-') === 0 && key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return undefined;
          })
        );
      }).then(function () {
        return self.clients.claim();
      })
    );
  });

  self.addEventListener('message', function (event) {
    if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
  });

  self.addEventListener('fetch', function (event) {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    const scopePath = new URL('./', self.location).pathname;
    if (url.pathname.indexOf(scopePath) !== 0) return;
    // The SW script itself is always fetched by the browser's update check.
    if (url.pathname === scopePath + 'sw.js') return;

    event.respondWith(networkFirst(request, event, url, scopePath));
  });

  function isDocument(request, url, scopePath) {
    if (request.mode === 'navigate' || request.destination === 'document') return true;
    return url.pathname === scopePath || /\/index\.html$/.test(url.pathname);
  }

  function safeFetch(request) {
    return fetch(request, { cache: 'no-store' }).catch(function () {
      return fetch(request);
    });
  }

  // Adds <script src="js/pwa-update.js"> before </body> unless the page already loads it.
  function injectUpdater(response) {
    const ct = response.headers.get('content-type') || '';
    if (!response.ok || ct.indexOf('text/html') === -1) return Promise.resolve(response);
    return response.clone().text().then(function (html) {
      if (html.indexOf(UPDATE_SRC) !== -1 || !/<\/body>/i.test(html)) return response;
      const tag = '<script src="' + UPDATE_SRC + '"></script>\n</body>';
      const out = html.replace(/<\/body>/i, tag);
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      headers.delete('content-encoding');
      headers.delete('etag');
      return new Response(out, { status: response.status, statusText: response.statusText, headers: headers });
    }).catch(function () {
      return response;
    });
  }

  function networkFirst(request, event, url, scopePath) {
    const doc = isDocument(request, url, scopePath) && url.pathname.indexOf('update.html') === -1;
    return caches.open(CACHE_NAME).then(function (cache) {
      return safeFetch(request).then(function (response) {
        if (response && response.status >= 500) {
          return cache.match(request, { ignoreSearch: true }).then(function (hit) {
            hit = hit || (doc ? null : undefined);
            return hit || response;
          }).then(function (r) { return doc ? injectUpdater(r) : r; });
        }
        if (response && response.status === 200 && response.type === 'basic') {
          // Keep the write alive: iOS may stop the SW before the put lands.
          event.waitUntil(cache.put(request.url, response.clone()).catch(function () {}));
        }
        return doc && response ? injectUpdater(response) : response;
      }).catch(function () {
        return cache.match(request, { ignoreSearch: true }).then(function (cached) {
          if (cached) return doc ? injectUpdater(cached) : cached;
          if (doc) {
            return cache.match(indexUrl()).then(function (index) {
              if (index) return injectUpdater(index);
              return new Response('Offline', { status: 503, statusText: 'Offline' });
            });
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        });
      });
    });
  }
})();

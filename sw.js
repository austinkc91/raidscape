// Raidscape — service worker: offline play + versioned cache.
// Strategy: network-first for every same-origin GET, cache fallback when offline.
// That means a reload always picks up the newest deployed files while online,
// and the precached shell keeps the game fully playable offline.
// Bump CACHE_VERSION whenever the asset list or caching rules change.
(function () {
  const CACHE_VERSION = 'v3';
  const CACHE_NAME = 'raidscape-' + CACHE_VERSION;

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
        // Reload bypasses the HTTP cache so the precache gets the deploy's files.
        return Promise.all(
          PRECACHE.map(function (path) {
            const url = absolute(path);
            return cache.add(new Request(url, { cache: 'reload' }));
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

  self.addEventListener('fetch', function (event) {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname.indexOf(new URL('./', self.location).pathname) !== 0) return;

    event.respondWith(networkFirst(request));
  });

  function networkFirst(request) {
    const cacheName = CACHE_NAME;
    const requestUrl = request.url;

    return caches.open(cacheName).then(function (cache) {
      return fetch(request, { cache: 'no-cache' }).then(function (response) {
        if (response && response.status === 200 && response.type === 'basic') {
          cache.put(requestUrl, response.clone());
        }
        return response;
      }).catch(function () {
        return cache.match(request, { ignoreSearch: true }).then(function (cached) {
          if (cached) return cached;
          if (request.mode === 'navigate' || request.destination === 'document') {
            return cache.match(indexUrl()).then(function (index) {
              if (index) return index;
              return new Response('Offline', { status: 503, statusText: 'Offline' });
            });
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        });
      });
    });
  }
})();

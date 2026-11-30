// Service worker: makes the home-screen app load instantly and work offline.
// BUMP VERSION ON EVERY RELEASE so phones pick up the new files.
const VERSION = 'v8';
const CACHE = `lastlight-${VERSION}`;

const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/main.js',
  './js/core/save.js',
  './js/core/audio.js',
  './js/core/tap.js',
  './js/lib/three.bundle.js',
  './js/base/base.js',
  './js/base/builder.js',
  './js/base/thumbs.js',
  './js/base/ui.js',
  './js/meta/map.js',
  './js/meta/modal.js',
  './js/meta/progress.js',
  './js/puzzle/engine.js',
  './js/puzzle/puzzle.js',
  './js/puzzle/renderer.js',
  './js/puzzle/sprites.js',
  './assets/levels/batch-01.json',
  './js/base/catalog.js',
  './js/base/controls.js',
  './js/base/models.js',
  './js/base/terrain.js',
  './js/base/view.js',
  './js/base/world.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first for code (so updates land fast), cache-first for assets (images/audio).
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;

  const isAsset = /\/assets\//.test(req.url);

  if (isAsset) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }))
    );
  } else {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
  }
});

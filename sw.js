// Service worker: makes the home-screen app load instantly and work offline.
// BUMP VERSION ON EVERY RELEASE so phones pick up the new files.
const VERSION = 'city-4';
const CACHE = `opencity-${VERSION}`;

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
  './js/city/assets.js',
  './js/city/cars.js',
  './js/city/config.js',
  './js/city/economy.js',
  './js/city/fx.js',
  './js/city/gfx.js',
  './js/city/input.js',
  './js/city/jobs.js',
  './js/city/markers.js',
  './js/city/people.js',
  './js/city/wanted.js',
  './js/city/world.js',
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

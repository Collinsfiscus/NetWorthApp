/*
 * Service worker: makes the app open instantly and work with no signal.
 *
 * Strategy is network-first, cache-fallback. The network wins when it's
 * available, so a change to the app shows up on the next load rather than
 * being stuck behind a stale cache; the cache is there for when you open the
 * app on a plane or in a basement.
 *
 * Bump CACHE_NAME whenever the file list changes, so old caches get cleared.
 */

const CACHE_NAME = 'networth-v1';

const FILES = [
  './',
  'index.html',
  'styles.css',
  'seed.js',
  'store.js',
  'calc.js',
  'csv.js',
  'render.js',
  'ui.js',
  'app.js',
  'manifest.json',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // addAll fails the whole install if any single file 404s, so each file
      // is added individually and a miss is tolerated
      .then((cache) => Promise.all(
        FILES.map((f) => cache.add(f).catch(() => null))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  // Only GETs are cacheable, and only our own origin is ours to serve
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).origin !== location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request).then((hit) => hit || caches.match('index.html')))
  );
});

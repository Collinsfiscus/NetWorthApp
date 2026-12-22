/*
 * Service worker: makes the app open instantly and work with no signal.
 *
 * Strategy is network-first, cache-fallback. The network wins when it's
 * available, so a change to the app shows up on the next load rather than
 * being stuck behind a stale cache; the cache is there for when you open the
 * app on a plane or in a basement.
 *
 * THE VERSION QUERY STRING MATTERS. Without it, network-first caches each
 * file independently: on a flaky phone connection you can get a new
 * index.html and a cached old render.js, which throws and leaves the page
 * broken. Because index.html asks for 'render.js?v=6', an old cached entry
 * for 'render.js?v=5' can never answer it. You get all-new or all-old, never
 * a mixture of the two.
 *
 * On release, bump APP_VERSION here AND the ?v= on every tag in index.html.
 * They must match.
 */

const APP_VERSION = '6';
const CACHE_NAME = `networth-v${APP_VERSION}`;

const v = (file) => `${file}?v=${APP_VERSION}`;

const FILES = [
  './',
  'index.html',
  v('styles.css'),
  v('seed.js'),
  v('store.js'),
  v('calc.js'),
  v('csv.js'),
  v('render.js'),
  v('ui.js'),
  v('app.js'),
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

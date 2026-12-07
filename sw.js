// Pocket Brain service worker: makes the app work offline.
//
// Each release is one consistent set of files in one cache. On every release:
// bump CACHE_VERSION here and APP_VERSION in js/app.js (the smoke test checks
// they match), and list any new file in APP_FILES.

const CACHE_PREFIX = 'pb-';
const CACHE_VERSION = `${CACHE_PREFIX}v0.2.0`;

const APP_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/settings.js',
  './js/lib/alphabet.js',
  './js/lib/ciphers.js',
  './js/lib/coords.js',
  './js/lib/formula.js',
  './js/lib/language.js',
  './js/lib/morse.js',
  './js/lib/numbers.js',
  './js/lib/numberwords.js',
  './js/lib/solver.js',
  './js/lib/store.js',
  './js/tools/registry.js',
  './js/ui/caches.js',
  './js/ui/dom.js',
  './js/ui/map.js',
  './js/ui/solve.js',
  './js/ui/tools.js',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/leaflet.css',
  './vendor/leaflet/LICENSE.txt',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './fonts/inter-latin-400-normal.woff2',
  './fonts/inter-latin-500-normal.woff2',
  './fonts/inter-latin-600-normal.woff2',
  './fonts/inter-latin-700-normal.woff2',
  './fonts/bitter-latin-600-normal.woff2',
  './fonts/bitter-latin-700-normal.woff2',
  './fonts/ibm-plex-mono-latin-500-normal.woff2',
  './fonts/ibm-plex-mono-latin-600-normal.woff2',
  './fonts/LICENSE-Bitter.txt',
  './fonts/LICENSE-Inter.txt',
  './fonts/LICENSE-IBM-Plex-Mono.txt',
];

const SCOPE_PATH = new URL('./', self.location).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      // Bypass the browser's HTTP cache so a release never stores old files.
      .then((cache) => cache.addAll(APP_FILES.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Only remove this app's own old caches; other apps may share the host.
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_VERSION).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // The app page itself: always from this release's cache, so page, styles and
  // scripts belong together and the app starts at once even on weak signal.
  const isAppPage = request.mode === 'navigate'
    && (url.pathname === SCOPE_PATH || url.pathname === `${SCOPE_PATH}index.html`);
  if (isAppPage) {
    event.respondWith(
      caches.match('./index.html', { cacheName: CACHE_VERSION }).then((cached) => cached || fetch(request))
    );
    return;
  }

  // Everything else: cache first, then network (keeping a copy for offline).
  event.respondWith(
    caches.match(request, { cacheName: CACHE_VERSION }).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
      }
      return response;
    }))
  );
});

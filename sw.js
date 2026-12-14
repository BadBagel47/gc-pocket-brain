// Pocket Brain service worker: makes the app work offline.
//
// Each release is one consistent set of files in one cache. On every release:
// bump CACHE_VERSION here and APP_VERSION in js/app.js (the smoke test checks
// they match), and list any new file in APP_FILES.

const CACHE_PREFIX = 'pb-';
const CACHE_VERSION = `${CACHE_PREFIX}v0.16.0`;
// Files shared to the app (Android share sheet) wait here until the app reads them.
// Not under CACHE_PREFIX, so a release never removes them.
const SHARE_CACHE = 'pocket-brain-shared';

const APP_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/boot.js',
  './js/i18n.js',
  './js/i18n/sv.js',
  './js/settings.js',
  './js/lib/claude.js',
  './js/lib/gpx.js',
  './js/lib/fieldnotes.js',
  './js/lib/vilse.js',
  './js/lib/clues.js',
  './js/lib/pqapi.js',
  './js/lib/qr.js',
  './js/lib/logsheet.js',
  './js/lib/sudoku.js',
  './js/lib/route.js',
  './js/lib/unzip.js',
  './js/lib/xml.js',
  './js/lib/alphabet.js',
  './js/lib/ciphers.js',
  './js/lib/esolang.js',
  './js/lib/incomplete.js',
  './js/lib/classic.js',
  './js/lib/colours.js',
  './js/lib/coords.js',
  './js/lib/elements.js',
  './js/lib/gccode.js',
  './js/lib/formula.js',
  './js/lib/keyboard.js',
  './js/lib/language.js',
  './js/lib/hardciphers.js',
  './js/lib/ngrams.js',
  './js/lib/ngramtext.js',
  './js/lib/subsolver.js',
  './js/lib/vigcrack.js',
  './js/lib/mathtools.js',
  './js/lib/morse.js',
  './js/lib/numbers.js',
  './js/lib/numberwords.js',
  './js/lib/resistor.js',
  './js/lib/solver.js',
  './js/lib/store.js',
  './js/lib/symboldata.js',
  './js/lib/symbolextra.js',
  './js/lib/symbols.js',
  './js/lib/wordlist.js',
  './js/lib/words.js',
  './js/lib/barcode.js',
  './js/lib/dtmf.js',
  './js/lib/exif.js',
  './js/lib/imagefx.js',
  './js/lib/morseaudio.js',
  './js/lib/spectrum.js',
  './js/tools/registry.js',
  './js/ui/ask.js',
  './js/ui/caches.js',
  './js/ui/dom.js',
  './js/ui/events.js',
  './js/ui/extras.js',
  './js/ui/imported.js',
  './js/ui/listing.js',
  './js/ui/map.js',
  './js/ui/mapgestures.js',
  './js/ui/nav.js',
  './js/ui/fieldnotes.js',
  './js/ui/solve.js',
  './js/ui/subsolve.js',
  './js/ui/symbols.js',
  './js/ui/tools.js',
  './js/ui/visuals.js',
  './js/ui/recent.js',
  './js/ui/audiotools.js',
  './js/ui/imagetools.js',
  './js/ui/media.js',
  './js/ui/mediabase.js',
  './js/ui/picturescan.js',
  './js/ui/pqmail.js',
  './vendor/geo-kit/accuracy.js',
  './vendor/geo-kit/diagnostics.js',
  './vendor/geo-kit/guidance.js',
  './vendor/geo-kit/heading.js',
  './vendor/geo-kit/index.js',
  './vendor/geo-kit/kit.js',
  './vendor/geo-kit/location.js',
  './vendor/geo-kit/math.js',
  './vendor/geo-kit/orientation.js',
  './vendor/geo-kit/texts.js',
  './vendor/geo-kit/ui.js',
  './vendor/geo-kit/version.js',
  './vendor/geo-kit/wmm.js',
  './vendor/geo-kit/zone.js',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/leaflet.css',
  './vendor/leaflet/LICENSE.txt',
  './vendor/jsqr/jsQR.js',
  './vendor/jsqr/LICENSE.txt',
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
// Paths of the app's own files (cache first); everything else is fetched fresh.
const APP_PATHS = new Set(APP_FILES.map((f) => new URL(f, self.location).pathname));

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

// A GPX or zip shared to the installed app: keep the files and open the import.
async function receiveShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll('files').filter((f) => f && typeof f === 'object' && 'size' in f);
    const cache = await caches.open(SHARE_CACHE);
    for (const key of await cache.keys()) await cache.delete(key);
    let n = 0;
    for (const file of files.slice(0, 10)) {
      n += 1;
      await cache.put(new Request(`${SCOPE_PATH}shared/${n}`), new Response(file, {
        headers: { 'x-file-name': encodeURIComponent(file.name || `file-${n}`) },
      }));
    }
  } catch {
    // Nothing usable was shared: the app opens the import page anyway.
  }
  return Response.redirect(`${SCOPE_PATH}#/imported?shared=1`, 303);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === 'POST' && url.pathname === `${SCOPE_PATH}share-target`) {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== 'GET') return;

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

  // The app's own files: cache first, so a release is always complete offline.
  if (APP_PATHS.has(url.pathname)) {
    event.respondWith(
      caches.match(request, { cacheName: CACHE_VERSION }).then((cached) => cached || fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      }))
    );
    return;
  }

  // Everything else on the site (e.g. pages in docs/): the network first, so a change
  // shows at once; a copy is kept only for when there is no connection (B-005).
  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request, { cacheName: CACHE_VERSION }).then((cached) => cached || Response.error()))
  );
});

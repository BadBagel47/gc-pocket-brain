// Pocket Brain – app shell: routing, settings, tools overview, install and offline support.

import { getSettings, updateSettings, reloadSettings } from './settings.js';
import { t, getLang, translateDom } from './i18n.js';
import { initSolve } from './ui/solve.js';
import { initTools, showTool, showToolsTab } from './ui/tools.js';
import { initCaches, renderList, showCache, flushCache, leaveCache } from './ui/caches.js';
import { initMap, showMap } from './ui/map.js';
import { initImported, renderImported, showImported, importFiles } from './ui/imported.js';
import { initAsk, openAsk } from './ui/ask.js';
import { initNav, showNav, stopNav } from './ui/nav.js';
import { setPendingPicture } from './ui/mediabase.js';
import { initFieldNotes } from './ui/fieldnotes.js';
import { initEvents, renderEvents } from './ui/events.js';
import { renderRecent } from './ui/recent.js';
import { initPqMail, renderPqCard } from './ui/pqmail.js';

// Keep in step with CACHE_VERSION in sw.js (checked by tests/smoke_test.py).
export const APP_VERSION = '0.16.0';

const ROUTES = ['solve', 'tools', 'map', 'caches', 'imported', 'events', 'nav', 'more'];
// Sub-pages and the tab they belong to.
const PARENT = { tool: 'tools', cache: 'caches', imported: 'caches', gc: 'caches', events: 'caches', nav: 'map' };
const DEFAULT_ROUTE = 'tools';

const TITLES = {
  solve: 'Brain',
  tools: 'Tools',
  tool: 'Tool',
  map: 'Map',
  caches: 'My caches',
  cache: 'Cache',
  imported: 'Imported caches',
  gc: 'Cache',
  events: 'Events',
  nav: 'Navigate',
  more: 'Settings',
};

// Browser bar colours per theme; the same values as --paper in css/app.css.
const THEME_COLORS = { light: '#F3EEE2', dark: '#161B17' };

// ---------- Helpers ----------

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// The toast stays in the page at all times (as a live region) and is only
// shown or hidden with a class, so screen readers announce new messages.
// A message belongs to the tab it was shown on and goes away when another tab
// opens (UI-18); messages that wait for an answer (duration 0) stay.
let toastTimer;
let toastTab = null;
function hideToast() {
  clearTimeout(toastTimer);
  $('#toast').classList.remove('is-visible');
  $('#toast-text').textContent = '';
  $('#toast-action').hidden = true;
}
function showToast(message, { actionLabel = '', onAction = null, duration = 5000 } = {}) {
  toastTab = duration ? currentTab() : null;
  const toast = $('#toast');
  const text = $('#toast-text');
  const action = $('#toast-action');
  text.textContent = t(message);
  action.hidden = !actionLabel;
  action.textContent = t(actionLabel);
  action.onclick = onAction;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  if (duration) {
    toastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
      text.textContent = '';
    }, duration);
  }
}

const toast = (message) => showToast(message);

function comingSoon(what) {
  showToast(t('{what}: coming soon', { what: t(what) }));
}

// ---------- Routing ----------

/**
 * The main tab a page belongs to. Navigation keeps the tab you came from lit (UI-07):
 * from a cache it is Caches, from the map it is Map.
 */
function tabOf(route, params) {
  if (route === 'nav' && /^#\/(gc|caches|imported|events)\b/.test(params?.get('back') || '')) return 'caches';
  return PARENT[route] || route;
}

/** The main tab of the page that is open now. */
function currentTab() {
  const { route, params } = parseHash();
  return tabOf(route, params);
}

/** Parse "#/tools/caesar?text=x" into { route, id, params }. */
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const [name, rawId] = path.split('/');
  let id = null;
  let params = new URLSearchParams();
  try {
    id = rawId ? decodeURIComponent(rawId) : null;
    params = new URLSearchParams(query);
  } catch {
    id = null; // a broken link: show the tab instead
  }
  if (name === 'tools' && id) return { route: 'tool', id, params };
  if (name === 'caches' && id) return { route: 'cache', id, params };
  if (name === 'gc' && id) return { route: 'gc', id: id.toUpperCase(), params };
  return { route: ROUTES.includes(name) ? name : DEFAULT_ROUTE, id: null, params };
}

async function showRoute({ focus = false } = {}) {
  let { route, id, params } = parseHash();
  try {
    if (route !== 'cache') await leaveCache();
    if (route !== 'nav') stopNav();
    if (route === 'nav' && !showNav(params)) { route = 'map'; }
    if (route === 'events') await renderEvents();
    if (route === 'tool' && !showTool(id, params)) { route = 'tools'; }
    if (route === 'tools') showToolsTab(params);
    if (route === 'cache' && !(await showCache(id))) { toast('That cache folder was not found'); route = 'caches'; }
    if (route === 'gc' && !(await showImported(id))) { toast('That cache is not imported'); route = 'imported'; }
    if (route === 'caches') await renderList();
    if (route === 'imported') {
      if (params.get('shared') === '1') {
        await receiveShared();
        // A shared picture moved on to the image tools: that route draws itself, so stop here.
        if (!location.hash.startsWith('#/imported')) return;
      }
      await renderImported();
      renderPqCard();
    }
  } catch (e) {
    toast(/newer version/.test(e?.message || '') ? e.message : 'Something went wrong opening this page.');
  }

  const tab = tabOf(route, params);
  if (toastTab && toastTab !== tab) hideToast();
  // Sub-pages have one row with a back arrow and the title instead of the logo bar (UI-02).
  document.body.dataset.page = PARENT[route] && route !== 'imported' ? 'sub' : 'main';
  document.body.dataset.route = route; // the map fills the screen (UI-08)
  renderRecent();
  for (const view of $$('.view')) view.hidden = view.dataset.view !== route;
  for (const link of $$('.navlink')) {
    if (link.dataset.route === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  placeNavMarker();
  const heading = $(`#view-${route} h1`);
  const title = ['tool', 'cache', 'gc', 'nav'].includes(route) ? heading.textContent : t(TITLES[route]);
  for (const link of $$('[data-switch]')) {
    if (link.dataset.switch === route) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  }
  document.title = route === DEFAULT_ROUTE ? 'Pocket Brain' : `${title} · Pocket Brain`;
  if (route === 'map') showMap(params);
  if (focus) {
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
    window.scrollTo(0, 0);
  }
}

/** Files shared to the installed app (Android share sheet) wait in a cache: import them. */
async function receiveShared() {
  history.replaceState(null, '', '#/imported');
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open('pocket-brain-shared');
    const keys = await cache.keys();
    const files = [];
    for (const key of keys) {
      const res = await cache.match(key);
      if (!res) continue;
      const name = decodeURIComponent(res.headers.get('x-file-name') || 'shared.gpx');
      const blob = await res.blob();
      files.push(new File([blob], name, { type: blob.type }));
      await cache.delete(key);
    }
    // A shared picture opens in the image tools (F-037); GPX and zip files are imported.
    const picture = files.find((f) => /^image\//.test(f.type) || /\.(jpe?g|png|gif|webp)$/i.test(f.name));
    if (picture) {
      setPendingPicture(picture, 'exif');
      toast('The shared picture is open. Choose another image tool to look at it in other ways.');
      return;
    }
    if (files.length) await importFiles(files);
    else toast('Nothing was shared. Pick the file with "Import GPX or zip".');
  } catch {
    toast('Could not read the shared file. Pick it with "Import GPX or zip".');
  }
}

// Page changes (F-039 M1): a sub-page slides in from the side and back out, tabs cross-fade,
// with the browser's View Transitions where it has them; never when less motion is asked for.
let shownKey = '';
let shownDepth = 0;
function routeShape() {
  const { route, id } = parseHash();
  return { key: `${route}/${id || ''}`, depth: PARENT[route] && route !== 'imported' ? 1 : 0 };
}
function navigate() {
  const { key, depth } = routeShape();
  const kind = depth > shownDepth ? 'forward' : depth < shownDepth ? 'back' : 'tab';
  const animate = shownKey && key !== shownKey && typeof document.startViewTransition === 'function'
    && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  shownKey = key; shownDepth = depth;
  if (!animate) return showRoute({ focus: true });
  document.documentElement.dataset.nav = kind;
  const transition = document.startViewTransition(() => showRoute({ focus: true }));
  transition.finished.finally(() => { delete document.documentElement.dataset.nav; });
}

/** The orange marker in the bottom bar glides to the active tab (F-039 M2). */
function placeNavMarker() {
  const marker = $('#nav-marker');
  const link = $('.navlink[aria-current="page"]');
  if (!marker || !link) return;
  const nav = marker.parentElement.getBoundingClientRect();
  const box = link.getBoundingClientRect();
  marker.style.transform = `translateX(${Math.round(box.left - nav.left + box.width / 2)}px)`;
  // The first placement jumps; only later moves glide.
  if (!marker.classList.contains('is-placed')) requestAnimationFrame(() => marker.classList.add('is-placed'));
}

function initRouting() {
  window.addEventListener('hashchange', () => {
    // Only "#/route" hashes are routes; anything else (e.g. in-page anchors) is ignored.
    if (location.hash && !location.hash.startsWith('#/')) return;
    navigate();
  });
  window.addEventListener('resize', placeNavMarker);
  ({ key: shownKey, depth: shownDepth } = routeShape());
  showRoute();

  // Skip link: move focus to the content without touching the route.
  $('.skip-link').addEventListener('click', (event) => {
    event.preventDefault();
    $('#main').focus();
  });
  // Keep unsaved cache edits when the app is hidden or closed.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushCache(); });
  window.addEventListener('pagehide', () => { flushCache(); });
}

// ---------- Settings ----------

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  for (const meta of $$('meta[name="theme-color"]')) {
    const forMedia = meta.media.includes('dark') ? THEME_COLORS.dark : THEME_COLORS.light;
    meta.setAttribute('content', theme === 'auto' ? forMedia : THEME_COLORS[theme]);
  }
}

function renderSettings(settings) {
  $('#set-spoiler').checked = settings.spoilerGuard;
  $('#set-vilse').checked = settings.vilse;
  $('#set-lang-en').checked = settings.languages.includes('en');
  $('#set-lang-sv').checked = settings.languages.includes('sv');
  $('#set-theme').value = settings.theme;
  applyTheme(settings.theme);

  $('#spoiler-state').textContent = t(settings.spoilerGuard ? 'Spoiler guard on' : 'Spoiler guard off');
  $('#set-ui-lang').value = settings.uiLang;
  document.dispatchEvent(new CustomEvent('settingschange'));
}

function initSettings() {
  const spoiler = $('#set-spoiler');
  const langEn = $('#set-lang-en');
  const langSv = $('#set-lang-sv');
  const theme = $('#set-theme');

  renderSettings(getSettings());

  spoiler.addEventListener('change', () => {
    renderSettings(updateSettings({ spoilerGuard: spoiler.checked }));
  });
  const vilse = $('#set-vilse');
  vilse.addEventListener('change', () => renderSettings(updateSettings({ vilse: vilse.checked })));

  const onLangChange = (event) => {
    const langs = [langEn, langSv].filter((box) => box.checked).map((box) => box.value);
    if (langs.length === 0) {
      // At least one language is needed to score results.
      event.target.checked = true;
      showToast('Keep at least one language');
      return;
    }
    renderSettings(updateSettings({ languages: langs }));
  };
  langEn.addEventListener('change', onLangChange);
  langSv.addEventListener('change', onLangChange);

  theme.addEventListener('change', () => {
    renderSettings(updateSettings({ theme: theme.value }));
  });

  // The app language is set when the app starts, so a change reloads the page.
  const uiLang = $('#set-ui-lang');
  uiLang.addEventListener('change', () => {
    updateSettings({ uiLang: uiLang.value });
    flushCache();
    window.location.reload();
  });

  // Settings changed in another open tab.
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === 'pb.settings') renderSettings(reloadSettings());
  });
}

// ---------- "Coming soon" buttons ----------

function initComingSoon() {
  for (const button of $$('[data-soon]')) {
    button.addEventListener('click', () => comingSoon(button.dataset.soon));
  }
}

// ---------- Install ----------

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function initInstall() {
  let deferredPrompt = null;
  const row = $('#install-row');
  const button = $('#install-btn');
  const hint = $('#install-hint');

  if (isStandalone()) return;

  // iPhone and iPad never offer an install prompt: explain the manual way.
  if (isIOS()) {
    hint.textContent = t('Tap Share, then Add to Home Screen.');
    button.hidden = true;
    row.hidden = false;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    button.hidden = false;
    row.hidden = false;
  });

  button.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => null);
    deferredPrompt = null;
    row.hidden = true;
  });

  window.addEventListener('appinstalled', () => { row.hidden = true; });
}

// ---------- Offline and updates ----------

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  // A new release took over: offer a reload (only if an older version was running).
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    showToast('A new version is ready.', {
      actionLabel: 'Reload',
      onAction: () => window.location.reload(),
      duration: 0,
    });
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((registration) => {
      // Installed apps are rarely fully reloaded, so look for updates when reopened.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update().catch(() => {});
      });
    }).catch(() => {
      // Offline support is a bonus; the app still works online without it.
    });
  });
}

// ---------- Start ----------

document.documentElement.lang = getLang();
translateDom(document.body);
$('#app-version').textContent = APP_VERSION;
initSettings();
initSolve({ toast: showToast });
initTools({ toast: showToast });
initCaches({ toast: showToast });
initImported({ toast: showToast, askClaude: openAsk });
initAsk({ toast: showToast });
initNav({ toast: showToast });
initFieldNotes({ toast: showToast });
initEvents({ toast: showToast });
initPqMail({ toast: showToast });
window.addEventListener('pb-db-blocked', () => showToast('Close other Pocket Brain tabs or windows to finish the update.', { duration: 0 }));
$('#solve-ask').addEventListener('click', () => openAsk({ text: $('#clue').value }));
initMap({ toast: showToast });
initComingSoon();
initRouting();
initInstall();
registerServiceWorker();

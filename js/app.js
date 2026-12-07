// Pocket Brain – app shell: routing, settings, tools overview, install and offline support.

import { getSettings, updateSettings, reloadSettings } from './settings.js';
import { initSolve } from './ui/solve.js';
import { initTools, showTool } from './ui/tools.js';
import { initCaches, renderList, showCache, flushCache, leaveCache } from './ui/caches.js';
import { initMap, showMap } from './ui/map.js';

// Keep in step with CACHE_VERSION in sw.js (checked by tests/smoke_test.py).
export const APP_VERSION = '0.2.0';

const ROUTES = ['solve', 'tools', 'map', 'caches', 'more'];
// Sub-pages and the tab they belong to.
const PARENT = { tool: 'tools', cache: 'caches' };
const DEFAULT_ROUTE = 'solve';

const TITLES = {
  solve: 'Solve',
  tools: 'Tools',
  tool: 'Tool',
  map: 'Map',
  caches: 'My caches',
  cache: 'Cache',
  more: 'Settings',
};

// Browser bar colours per theme; the same values as --paper in css/app.css.
const THEME_COLORS = { light: '#F3EEE2', dark: '#161B17' };

// ---------- Helpers ----------

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// The toast stays in the page at all times (as a live region) and is only
// shown or hidden with a class, so screen readers announce new messages.
let toastTimer;
function showToast(message, { actionLabel = '', onAction = null, duration = 5000 } = {}) {
  const toast = $('#toast');
  const text = $('#toast-text');
  const action = $('#toast-action');
  text.textContent = message;
  action.hidden = !actionLabel;
  action.textContent = actionLabel;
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
  showToast(`${what}: coming soon`);
}

// ---------- Routing ----------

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
  return { route: ROUTES.includes(name) ? name : DEFAULT_ROUTE, id: null, params };
}

async function showRoute({ focus = false } = {}) {
  let { route, id, params } = parseHash();
  try {
    if (route !== 'cache') await leaveCache();
    if (route === 'tool' && !showTool(id, params)) { route = 'tools'; }
    if (route === 'cache' && !(await showCache(id))) { toast('That cache folder was not found'); route = 'caches'; }
    if (route === 'caches') await renderList();
  } catch {
    toast('Something went wrong opening this page.');
  }

  const tab = PARENT[route] || route;
  for (const view of $$('.view')) view.hidden = view.dataset.view !== route;
  for (const link of $$('.navlink')) {
    if (link.dataset.route === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const heading = $(`#view-${route} h1`);
  const title = route === 'tool' || route === 'cache' ? heading.textContent : TITLES[route];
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

function initRouting() {
  window.addEventListener('hashchange', () => {
    // Only "#/route" hashes are routes; anything else (e.g. in-page anchors) is ignored.
    if (location.hash && !location.hash.startsWith('#/')) return;
    showRoute({ focus: true });
  });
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
  $('#set-lang-en').checked = settings.languages.includes('en');
  $('#set-lang-sv').checked = settings.languages.includes('sv');
  $('#set-theme').value = settings.theme;
  applyTheme(settings.theme);

  const langs = settings.languages.map((l) => l.toUpperCase()).join(' + ');
  const names = settings.languages.map((l) => (l === 'en' ? 'English' : 'Swedish')).join(' and ');
  const chip = $('#lang-chip');
  chip.textContent = langs;
  chip.setAttribute('aria-label', `Decode languages: ${names}. Change in settings.`);
  $('#spoiler-state').textContent = settings.spoilerGuard ? 'Spoiler guard on' : 'Spoiler guard off';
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
    hint.textContent = 'Tap Share, then Add to Home Screen.';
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

$('#app-version').textContent = APP_VERSION;
initSettings();
initSolve({ toast: showToast });
initTools({ toast: showToast });
initCaches({ toast: showToast });
initMap({ toast: showToast });
initComingSoon();
initRouting();
initInstall();
registerServiceWorker();

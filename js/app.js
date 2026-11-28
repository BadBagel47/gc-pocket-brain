// Pocket Brain – app shell: routing, settings, tools overview, install and offline support.

import { getSettings, updateSettings, reloadSettings } from './settings.js';

// Keep in step with CACHE_VERSION in sw.js (checked by tests/smoke_test.py).
export const APP_VERSION = '0.1.0';

const ROUTES = ['solve', 'tools', 'map', 'caches', 'more'];
const DEFAULT_ROUTE = 'solve';

const TITLES = {
  solve: 'Solve',
  tools: 'Tools',
  map: 'Map',
  caches: 'My caches',
  more: 'Settings',
};

// Browser bar colours per theme; the same values as --paper in css/app.css.
const THEME_COLORS = { light: '#F3EEE2', dark: '#161B17' };

// Tool groups, by what the user has in front of them (docs/PROJECT.md section 6).
const TOOL_GROUPS = [
  { id: 'text', glyph: 'Aa', title: 'Text', desc: 'Caesar, Vigenère, Atbash, Playfair…',
    keywords: 'caesar rot13 rot47 atbash vigenere vigenère playfair affine bacon rail fence substitution reverse cipher' },
  { id: 'numbers', glyph: '12', title: 'Numbers', desc: 'A=1, binary, hex, Roman, T9…',
    keywords: 'a=1 a1z26 ascii binary hex octal base roman prime digit sum digital root t9 phone keypad vanity number words pi' },
  { id: 'symbols', glyph: '·–', title: 'Symbols', desc: 'Morse, Braille, pigpen, flags…',
    keywords: 'morse braille pigpen semaphore signal flags nato runes hexahue segment resistor colour color keyboard dvorak' },
  { id: 'media', glyph: '◐', title: 'Image & audio', desc: 'EXIF, colour layers, QR, tones…',
    keywords: 'image audio exif steganography qr barcode spectrogram dtmf tones photo' },
  { id: 'coords', glyph: 'N°', title: 'Coordinates', desc: 'Convert, project, midpoint…', accent: true,
    keywords: 'coordinates convert projection project distance bearing midpoint antipode intersection utm sweref rt90 gc code' },
  { id: 'words', glyph: 'S?', title: 'Words', desc: 'Pattern S?L??, anagrams, word value', accent: true,
    keywords: 'word value pattern wildcard anagram dictionary' },
];

const CHEAT_SHEETS = [
  { name: 'Morse', keywords: 'morse dots dashes' },
  { name: 'NATO', keywords: 'nato phonetic alfa bravo' },
  { name: 'Roman numerals', keywords: 'roman numerals' },
  { name: 'Phone keypad', keywords: 'phone keypad t9 vanity' },
];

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

function comingSoon(what) {
  showToast(`${what}: coming soon`);
}

// ---------- Routing ----------

function currentRoute() {
  const name = location.hash.replace(/^#\/?/, '').split('/')[0];
  return ROUTES.includes(name) ? name : DEFAULT_ROUTE;
}

function showRoute(route, { focus = false } = {}) {
  for (const view of $$('.view')) view.hidden = view.dataset.view !== route;
  for (const link of $$('.navlink')) {
    if (link.dataset.route === route) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = route === DEFAULT_ROUTE ? 'Pocket Brain' : `${TITLES[route]} · Pocket Brain`;
  if (focus) {
    const heading = $(`#view-${route} h1`);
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
    showRoute(currentRoute(), { focus: true });
  });
  showRoute(currentRoute());

  // Skip link: move focus to the content without touching the route.
  $('.skip-link').addEventListener('click', (event) => {
    event.preventDefault();
    $('#main').focus();
  });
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

// ---------- Solve ----------

function initSolve() {
  const clue = $('#clue');

  $('#paste-btn').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        showToast('The clipboard is empty');
        return;
      }
      // Add to what is already there instead of replacing it.
      clue.value = clue.value.trim() ? `${clue.value.replace(/\s+$/, '')}\n${text}` : text;
      clue.focus();
    } catch {
      showToast('Paste is blocked here. Long-press the box and choose Paste.');
      clue.focus();
    }
  });

  $('#solve-btn').addEventListener('click', () => {
    if (!clue.value.trim()) {
      showToast('Type or paste a clue first');
      clue.focus();
      return;
    }
    comingSoon('The auto-solver');
  });
}

// ---------- Tools ----------

function renderTools() {
  const grid = $('#group-grid');
  grid.replaceChildren(...TOOL_GROUPS.map((group) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'group';
    button.dataset.group = group.id;

    const title = document.createElement('span');
    title.className = 'group__title';
    const glyph = document.createElement('span');
    glyph.className = group.accent ? 'group__glyph group__glyph--accent' : 'group__glyph';
    glyph.setAttribute('aria-hidden', 'true');
    glyph.textContent = group.glyph;
    title.append(glyph, group.title);

    const desc = document.createElement('span');
    desc.className = 'group__desc';
    desc.textContent = group.desc;

    button.append(title, desc);
    button.addEventListener('click', () => comingSoon(`${group.title} tools`));
    return button;
  }));

  const row = $('#cheat-row');
  row.replaceChildren(...CHEAT_SHEETS.map((sheet) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = sheet.name;
    chip.dataset.sheet = sheet.name;
    chip.addEventListener('click', () => comingSoon(`${sheet.name} cheat sheet`));
    return chip;
  }));

  const search = $('#tool-search');
  search.addEventListener('input', () => {
    const query = search.value.trim().toLowerCase();
    let shownGroups = 0;
    let shownSheets = 0;
    for (const group of TOOL_GROUPS) {
      const match = !query || `${group.title} ${group.desc} ${group.keywords}`.toLowerCase().includes(query);
      $(`[data-group="${group.id}"]`, grid).hidden = !match;
      if (match) shownGroups += 1;
    }
    for (const sheet of CHEAT_SHEETS) {
      const match = !query || `${sheet.name} ${sheet.keywords}`.toLowerCase().includes(query);
      $(`[data-sheet="${sheet.name}"]`, row).hidden = !match;
      if (match) shownSheets += 1;
    }
    $('#cheat-title').hidden = shownSheets === 0;
    $('#tools-none').textContent = shownGroups + shownSheets === 0 ? 'No tools match your search yet.' : '';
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
initRouting();
initSolve();
renderTools();
initComingSoon();
initInstall();
registerServiceWorker();

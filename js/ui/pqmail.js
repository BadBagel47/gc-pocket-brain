// Pocket Queries by e-mail (F-020, decision Q20): the key in Settings, a look for new
// Pocket Query notices when the app opens (with a key) or on "Check now", and a card on
// the import page. geocaching.com e-mails only a download link that needs the owner's
// login, so the app never downloads anything itself: "Download" opens the link in the
// browser, where the owner is logged in, and the import sits right beside it (share the
// file to Pocket Brain on Android, or "Import GPX or zip"). Only links that are exactly
// geocaching.com's download address with a GUID are shown (checked in js/lib/pqapi.js).
// Notices marked Done are remembered on this device.

import { getPqKey, setPqKey } from '../settings.js';
import { listPocketQueries, pqDownloadLink, apiErrorText } from '../lib/pqapi.js';
import { h, raw } from './dom.js';
import { t, tn, locale } from '../i18n.js';

const DONE_KEY = 'pb.pqDone'; // notices marked Done (device only, not in backups)
const KEY_FORMAT = /^[A-Za-z0-9_\-+/=.~]{32,256}$/;

let toast = () => {};
const state = { items: null, checkedAt: 0, error: null, busy: false };

// A notice is one run of a Pocket Query: the same link may come again for a later run.
const doneId = (item) => `${item.id}@${item.received}`;

function readDone() {
  try {
    const list = JSON.parse(localStorage.getItem(DONE_KEY) || '[]');
    return new Set(Array.isArray(list) ? list.map(String).slice(-100) : []);
  } catch {
    return new Set();
  }
}

function markDone(item) {
  const done = readDone();
  done.add(doneId(item));
  try { localStorage.setItem(DONE_KEY, JSON.stringify([...done].slice(-100))); } catch { /* storage blocked */ }
}

/** Notices not marked Done on this device, each with a link checked once more. */
const fresh = () => {
  const done = readDone();
  return (state.items || []).filter((i) => !done.has(doneId(i)) && i.link && i.link === pqDownloadLink(i.id));
};

const when = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/** True on Android with the app installed: then a downloaded file can be shared to it. */
function canShareToApp() {
  const android = /Android/i.test(globalThis.navigator?.userAgent || '');
  const installed = Boolean(globalThis.matchMedia?.('(display-mode: standalone)').matches);
  return android && installed;
}

/** Open a download link in the browser (a new tab, no opener). */
function openLink(item) {
  const link = pqDownloadLink(item.id);
  if (link && link === item.link) window.open(link, '_blank', 'noopener');
}

// ---------- Settings ----------

export function initPqMail(opts) {
  toast = opts.toast;
  const input = document.getElementById('set-pq-key');
  const save = () => {
    const value = input.value.trim();
    if (!value) return;
    if (!KEY_FORMAT.test(value)) {
      toast('That does not look like the key. It is at least 32 characters long.');
      return;
    }
    const kept = setPqKey(value);
    input.value = '';
    Object.assign(state, { items: null, error: null, checkedAt: 0 });
    renderKeyState();
    toast(kept ? 'Key saved on this device' : 'Key kept until the app is closed (this browser does not allow saving)');
    checkPocketQueries({ manual: true });
  };
  input.addEventListener('change', save);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  document.getElementById('pq-remove').addEventListener('click', () => {
    setPqKey('');
    Object.assign(state, { items: null, error: null, checkedAt: 0 });
    renderKeyState();
    renderPqCard();
    toast('Key removed from this device');
  });
  document.getElementById('pq-check').addEventListener('click', () => checkPocketQueries({ manual: true }));
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === 'pb.pqKey' || e.key === DONE_KEY) { renderKeyState(); renderPqCard(); }
  });
  renderKeyState();
  // With a key, look for new Pocket Queries when the app opens (after the first page is drawn).
  if (getPqKey()) setTimeout(() => checkPocketQueries({ manual: false }), 800);
}

function renderKeyState() {
  const key = getPqKey();
  document.getElementById('pq-key-state').textContent = key
    ? t('A key is saved on this device (ends in …{end}).', { end: key.slice(-4) })
    : t('No key saved. Pocket Queries by e-mail is off.');
  document.getElementById('pq-remove').hidden = !key;
  document.getElementById('pq-check').hidden = !key;
  document.getElementById('set-pq-key').placeholder = key ? t('Paste a new key to replace it') : t('Paste your key');
  renderStatus();
}

function renderStatus() {
  const el = document.getElementById('pq-status');
  if (!el) return;
  if (!getPqKey()) { el.textContent = ''; return; }
  if (state.busy) { el.textContent = t('Checking…'); return; }
  if (state.error) { el.textContent = t(apiErrorText(state.error)); return; }
  if (!state.checkedAt) { el.textContent = ''; return; }
  const n = fresh().length;
  const time = new Date(state.checkedAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  el.textContent = `${t('Checked at {time}.', { time })} ${n ? tn('{n} new Pocket Query.', '{n} new Pocket Queries.', n) : t('No new Pocket Queries.')}`;
}

// ---------- Looking for new Pocket Queries ----------

/**
 * Ask the Worker for its stored notices. A new one shows "New Pocket Query: <name>" with
 * Download; errors on app start only show in Settings, except a key that is not accepted.
 */
export async function checkPocketQueries({ manual = false } = {}) {
  const key = getPqKey();
  if (!key || state.busy) return;
  state.busy = true;
  renderStatus();
  try {
    state.items = await listPocketQueries(key);
    state.error = null;
    state.checkedAt = Date.now();
  } catch (e) {
    state.error = e;
    if (manual || e?.code === 'unauthorized') toast(apiErrorText(e));
  } finally {
    state.busy = false;
  }
  renderStatus();
  renderPqCard();
  if (state.error) return;
  const list = fresh();
  if (list.length === 1) {
    const item = list[0];
    toast(t('New Pocket Query: {name}', { name: item.name }), {
      actionLabel: 'Download',
      // The link opens in the browser; the app goes to the card, where the import waits.
      onAction: () => { openLink(item); showCard(); },
      duration: 15000,
    });
  } else if (list.length > 1) {
    toast(tn('{n} new Pocket Query', '{n} new Pocket Queries', list.length), { actionLabel: 'Show', onAction: showCard, duration: 15000 });
  } else if (manual) {
    toast('No new Pocket Queries.');
  }
}

function showCard() {
  document.querySelector('#toast')?.classList.remove('is-visible');
  if (!location.hash.startsWith('#/imported')) {
    location.hash = '#/imported';
    setTimeout(showCard, 300);
    return;
  }
  const card = document.getElementById('imp-pqmail');
  card?.scrollIntoView({ block: 'center' });
  card?.querySelector('a, button, label')?.focus();
}

// ---------- The card on the import page ----------

/** New Pocket Query notices at the top of Imported caches: Download, the import beside it, Done. */
export function renderPqCard() {
  const card = document.getElementById('imp-pqmail');
  if (!card) return;
  const list = getPqKey() ? fresh() : [];
  card.hidden = !list.length;
  if (!list.length) { card.replaceChildren(); return; }
  const share = canShareToApp();
  card.replaceChildren(
    h('h2', { class: 'label', id: 'h-pqmail' }, 'Pocket Queries by e-mail'),
    h('ul', { class: 'plain-list pqmail-list' }, list.map((item) => h('li', { class: 'pqmail-item' },
      h('div', { class: 'pqmail-item__text' },
        h('strong', {}, raw(t('New Pocket Query: {name}', { name: item.name }))),
        item.received ? h('span', { class: 'muted small block' }, raw(t('Came {when}', { when: when(item.received) }))) : null),
      h('div', { class: 'button-row pqmail-item__actions' },
        h('a', {
          class: 'button button--small button--accent pqmail-download', href: item.link, target: '_blank', rel: 'noopener', referrerpolicy: 'no-referrer',
          'aria-label': t('Download {name} on geocaching.com', { name: item.name }),
        }, 'Download'),
        share
          ? null
          : h('label', { class: 'button button--small pqmail-import', for: 'gpx-input' }, 'Import GPX or zip'),
        h('button', {
          type: 'button', class: 'link-button', 'aria-label': t('Done: {name}', { name: item.name }),
          onclick: () => { markDone(item); renderStatus(); renderPqCard(); },
        }, 'Done')),
      h('p', { class: 'muted small pqmail-item__how' }, share
        ? 'Download opens geocaching.com in the browser, where you are logged in. Then share the downloaded file to Pocket Brain.'
        : 'Download opens geocaching.com in the browser, where you are logged in. Then import the downloaded file here.')))),
  );
}

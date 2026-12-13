// Pocket Queries by e-mail (F-020): the key in Settings, a look for new Pocket Queries when
// the app opens (with a key) or on "Check now", and the import, which waits for a tap
// (decision Q17). A Pocket Query that only came as a link gets a notice to download it
// by hand. The ids of Pocket Queries already imported are remembered on this device.

import { getPqKey, setPqKey } from '../settings.js';
import { listPocketQueries, downloadPocketQuery, apiErrorText } from '../lib/pqapi.js';
import { importFiles } from './imported.js';
import { h, raw } from './dom.js';
import { formatBytes } from './mediabase.js';
import { t, tn, locale } from '../i18n.js';

const SEEN_KEY = 'pb.pqSeen'; // ids imported or acknowledged (device only, not in backups)
const PQ_PAGE = 'https://www.geocaching.com/pocket/';
const KEY_FORMAT = /^[A-Za-z0-9_\-+/=.~]{32,256}$/;

let toast = () => {};
const state = { items: null, checkedAt: 0, error: null, busy: false, importing: '' };

function readSeen() {
  try {
    const list = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
    return new Set(Array.isArray(list) ? list.map(String).slice(-200) : []);
  } catch {
    return new Set();
  }
}

function markSeen(id) {
  const seen = readSeen();
  seen.add(id);
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-200))); } catch { /* storage blocked */ }
}

/** Stored Pocket Queries not imported (or acknowledged) on this device yet. */
const fresh = () => (state.items || []).filter((i) => !readSeen().has(i.id));

const when = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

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
  window.addEventListener('storage', (e) => { if (e.key === null || e.key === 'pb.pqKey') { renderKeyState(); renderPqCard(); } });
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
 * Ask the Worker for its stored Pocket Queries. On app start (manual false) a new one
 * shows a message with Import; errors then only show in Settings and on the import page,
 * except a key that is not accepted.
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
  const zips = list.filter((i) => i.kind === 'zip');
  if (zips.length === 1) {
    toast(t('New Pocket Query: {name}', { name: zips[0].name }), { actionLabel: 'Import', onAction: () => importPocketQuery(zips[0]), duration: 15000 });
  } else if (zips.length > 1) {
    toast(tn('{n} new Pocket Query', '{n} new Pocket Queries', zips.length), { actionLabel: 'Show', onAction: showCard, duration: 15000 });
  } else if (list.length) {
    toast('A Pocket Query was too large to e-mail. Download it on geocaching.com.', { actionLabel: 'Show', onAction: showCard, duration: 15000 });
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
  card?.querySelector('button')?.focus();
}

/** Fetch one Pocket Query zip and hand it to the importer (which asks before saving). */
async function importPocketQuery(item) {
  if (state.importing) return;
  state.importing = item.id;
  renderPqCard();
  document.querySelector('#toast')?.classList.remove('is-visible');
  toast('Fetching the Pocket Query…', { duration: 0 });
  let blob;
  try {
    blob = await downloadPocketQuery(getPqKey(), item.id);
  } catch (e) {
    state.importing = '';
    // Gone from the service (kept 7 days): stop offering it.
    if (e?.code === 'not_found' || e?.code === 'link_only') markSeen(item.id);
    renderPqCard();
    toast(apiErrorText(e));
    return;
  }
  state.importing = '';
  renderPqCard();
  const name = `${item.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Pocket Query'}.zip`;
  await importFiles([new File([blob], name, { type: 'application/zip' })], {
    onImported: () => { markSeen(item.id); renderStatus(); renderPqCard(); },
  });
}

// ---------- The card on the import page ----------

/** New Pocket Queries (and link-only notices) at the top of Imported caches. */
export function renderPqCard() {
  const card = document.getElementById('imp-pqmail');
  if (!card) return;
  const list = getPqKey() ? fresh() : [];
  card.hidden = !list.length;
  if (!list.length) { card.replaceChildren(); return; }
  card.replaceChildren(
    h('h2', { class: 'label', id: 'h-pqmail' }, 'Pocket Queries by e-mail'),
    h('ul', { class: 'plain-list pqmail-list' }, list.map((item) => h('li', { class: 'pqmail-item' },
      h('div', { class: 'pqmail-item__text' },
        h('strong', {}, raw(item.name)),
        h('span', { class: 'muted small block' }, raw([item.received ? t('Came {when}', { when: when(item.received) }) : '', item.kind === 'zip' && item.size ? formatBytes(item.size) : ''].filter(Boolean).join(' · ')))),
      item.kind === 'zip'
        ? h('button', {
          type: 'button', class: 'button button--small button--accent', disabled: Boolean(state.importing),
          'aria-label': t('Import {name}', { name: item.name }), onclick: () => importPocketQuery(item),
        }, state.importing === item.id ? 'Fetching…' : 'Import')
        : h('div', { class: 'pqmail-item__link' },
          h('p', { class: 'small' }, 'Too large to e-mail. Download it by hand on geocaching.com and import the zip here.'),
          h('div', { class: 'button-row' },
            h('a', { class: 'extlink', href: PQ_PAGE, target: '_blank', rel: 'noopener' }, 'Pocket Queries on geocaching.com'),
            h('button', { type: 'button', class: 'link-button', 'aria-label': t('Got it: {name}', { name: item.name }), onclick: () => { markSeen(item.id); renderStatus(); renderPqCard(); } }, 'Got it')))))),
  );
}

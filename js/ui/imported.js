// Imported caches from geocaching.com GPX files (F-018): import, the list with
// search and filters, and one cache page with description, hint, waypoints and logs.

import { readImport, findOwnFinderIds, isEventType, compareNewest } from '../lib/gpx.js';
import { listImported, getImported, saveImported, setImportedMark, clearImported, listCaches, saveCache, newCache } from '../lib/store.js';
import { formatDMM, inverse, formatDistance, parseCoordinate } from '../lib/coords.js';
import { orderedWaypoints, moveWaypoint } from '../lib/route.js';
import { getSettings, getClaudeKey, getPqKey } from '../settings.js';
import { h, icon, ICONS, copyText, openSheet, raw, vilseLink, emptyState, statusMark, buzz } from './dom.js';
import { draftCounts } from './fieldnotes.js';
import { rememberCache, forgetCaches } from './recent.js';
import { vilseUrl, eventArrival } from '../lib/vilse.js';
import { t as tr, tn, locale } from '../i18n.js';
import { renderListing, plainText } from './listing.js';
import { findClues } from '../lib/clues.js';
import { sendTextToTool } from './tools.js';
import { solveText } from './solve.js';
import { splitEvents, eventStart } from './events.js';
import { picturesOf, loadPicture, examinePicture, openInImageTools } from './picturescan.js';
import { apiErrorText } from '../lib/pqapi.js';

const META_KEY = 'pb.gc';
const PAGE = 50;
const FOLDER_TYPES = ['Traditional', 'Multi', 'Mystery', 'Letterbox', 'Wherigo', 'Earthcache', 'Virtual'];
const STATUS_LABEL = { none: 'Not started', 'in-progress': 'In progress', solved: 'Solved', found: 'Found', dnf: 'Did not find' };

/** Link to the navigation page for a point. */
export function navHref(point, name, back = '') {
  const q = new URLSearchParams({ to: `${point.lat.toFixed(6)},${point.lon.toFixed(6)}`, name: name || '' });
  if (back) q.set('back', back);
  return `#/nav?${q}`;
}
const TYPE_FILTERS = [['all', 'All'], ['Mystery', 'Mystery'], ['Multi', 'Multi'], ['Traditional', 'Traditional'], ['event', 'Events'], ['other', 'Other']];

let toast = () => {};
let askClaude = null;
const state = { query: '', type: 'all', status: 'all', sort: 'name', shown: PAGE, position: null };

// ---------- Meta (finder id, last import) ----------

function readMeta() {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) || '{}');
    return {
      finderIds: Array.isArray(m.finderIds) ? m.finderIds.map(String).slice(0, 2) : [],
      lastImport: Number(m.lastImport) || 0,
      lastSource: typeof m.lastSource === 'string' ? m.lastSource.slice(0, 200) : '',
    };
  } catch {
    return { finderIds: [], lastImport: 0, lastSource: '' };
  }
}

function writeMeta(patch) {
  try { localStorage.setItem(META_KEY, JSON.stringify({ ...readMeta(), ...patch })); } catch { /* storage blocked */ }
}

// ---------- Status ----------

/** What the list shows: found / solved / in-progress / none. */
export function statusOf(cache, folder) {
  const mark = cache.user?.status || '';
  if (mark === 'found' || mark === 'solved' || mark === 'dnf') return mark;
  if (!mark && cache.foundInFile) return 'found';
  if (folder) return folder.status === 'found' || folder.status === 'solved' ? folder.status : 'in-progress';
  return 'none';
}

async function foldersByCode() {
  const map = new Map();
  for (const f of await listCaches()) if (f.code && !map.has(f.code)) map.set(f.code, f);
  return map;
}

// ---------- Init and import ----------

export function initImported(opts) {
  toast = opts.toast;
  askClaude = opts.askClaude || null;
  const input = document.getElementById('gpx-input');
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    if (files.length) await importFiles(files);
  });

  const search = document.getElementById('imp-search');
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.query = search.value.trim(); state.shown = PAGE; renderImported(); }, 150);
  });
  const status = document.getElementById('imp-status');
  status.addEventListener('change', () => { state.status = status.value; state.shown = PAGE; renderImported(); });
  const sort = document.getElementById('imp-sort');
  sort.addEventListener('change', () => {
    state.sort = sort.value;
    state.shown = PAGE;
    if (state.sort === 'near' && !state.position) locate(); else renderImported();
  });
  document.getElementById('imp-more').addEventListener('click', () => { state.shown += PAGE; renderImported(); });
  document.getElementById('imp-filter-btn').addEventListener('click', openFilters);
  document.addEventListener('pb-drafts-changed', () => { if (location.hash.split('?')[0] === '#/imported') renderImported(); });
  // The cache page uses two columns on a wide screen (UI-24): move its parts when the width changes.
  WIDE.addEventListener('change', () => { if (lastParts && document.getElementById('gc-page').isConnected) assemble(lastParts); });

  const clearBtn = document.getElementById('imp-clear');
  clearBtn.addEventListener('click', async () => {
    if (clearBtn.dataset.armed !== 'yes') {
      clearBtn.dataset.armed = 'yes';
      clearBtn.textContent = tr('Tap again to remove all imported caches');
      document.getElementById('imp-clear-live').textContent = tr('Tap again to remove all imported caches.');
      setTimeout(() => { clearBtn.dataset.armed = ''; clearBtn.textContent = tr('Remove imported caches'); }, 4000);
      return;
    }
    clearBtn.dataset.armed = '';
    clearBtn.textContent = tr('Remove imported caches');
    try {
      await clearImported();
      forgetCaches((e) => e.kind === 'gc');
      toast('Imported caches removed. Your solved and found marks are kept.');
    } catch {
      toast('Could not remove the imported caches.');
    }
    renderImported();
  });
}

function locate() {
  if (!navigator.geolocation) { toast('Your position is not available here.'); state.sort = 'name'; document.getElementById('imp-sort').value = 'name'; return; }
  toast('Finding your position…');
  navigator.geolocation.getCurrentPosition((pos) => {
    state.position = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    renderImported();
  }, () => {
    toast('Could not get your position. Sorted by name instead.');
    state.sort = 'name';
    document.getElementById('imp-sort').value = 'name';
    renderImported();
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 120000 });
}

async function filesToBytes(files) {
  const out = [];
  for (const f of files) out.push({ name: f.name || 'file', bytes: new Uint8Array(await f.arrayBuffer()) });
  return out;
}

/**
 * Read the picked or shared files and ask how to import them. onImported() runs once the
 * user has tapped Import and the caches are saved (a Pocket Query by e-mail, F-020).
 */
export async function importFiles(files, { onImported = null } = {}) {
  let parsed;
  try {
    const total = files.reduce((n, f) => n + (f.size || 0), 0);
    if (total > 150 * 1024 * 1024) throw new Error('These files are too large to import.');
    toast('Reading the file…', { duration: 0 });
    parsed = await readImport(await filesToBytes(files));
  } catch (e) {
    toast(e.message || 'Could not read that file.');
    return;
  }
  if (!parsed.caches.length) {
    if (!parsed.orphans.length) { toast('No geocaches found in this file.'); return; }
    // A waypoints file on its own: add the waypoints to caches imported before.
    try {
      const r = await saveImported([], { orphans: parsed.orphans });
      toast(r.waypoints ? tn('{n} waypoint added to caches you imported before', '{n} waypoints added to caches you imported before', r.waypoints) : 'These waypoints belong to caches that are not imported. Import the whole zip.');
      renderImported();
    } catch {
      toast('Could not save the waypoints on this device.');
    }
    return;
  }
  toast('', { duration: 1 });
  const title = parsed.titles.find((t) => !/^waypoints for|^cache listing generated/i.test(t)) || files.map((f) => f.name).join(', ');
  // Offer "solved" only for names like "PB_Solved" or "Lösta" – not "Unsolved", "Olösta" or "Lost".
  const looksSolved = /(^|[^\p{L}])(solved|lösta?)([^\p{L}]|$)/iu.test(`${title} ${files.map((f) => f.name).join(' ')}`);
  const waypoints = parsed.caches.reduce((n, c) => n + c.summary.waypoints.length, 0);

  const box = h('input', { type: 'checkbox', id: 'imp-mark-solved', checked: looksSolved });
  const sheet = openSheet({
    title: 'Import caches',
    content: [
      h('p', {}, h('strong', {}, tn('{n} cache', '{n} caches', parsed.caches.length)),
        waypoints ? ` ${tn('and {n} waypoint', 'and {n} waypoints', waypoints)}` : '', ` ${tr('from "{title}".', { title })}`),
      parsed.unmatched ? h('p', { class: 'muted small' }, tn('{n} waypoint belongs to a cache that is not in the file. It is added to that cache if you imported it before.', '{n} waypoints belong to caches that are not in the file. They are added to those caches if you imported them before.', parsed.unmatched)) : null,
      h('p', { class: 'muted small' }, 'Caches you imported before are updated. Everything stays on this device.'),
      h('label', { class: 'check check--top', for: 'imp-mark-solved' }, box,
        h('span', {}, h('strong', {}, 'These are caches I have solved'),
          h('span', { class: 'muted small block' }, 'Marks every cache in this file as solved, with its coordinates as your corrected final. Use it for your "solved" list from geocaching.com.'))),
      h('div', { class: 'button-row' },
        h('button', {
          type: 'button', class: 'button button--primary',
          onclick: async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            try {
              const r = await saveImported(parsed.caches, { markSolved: box.checked, source: title, orphans: parsed.orphans });
              const ids = findOwnFinderIds(parsed.caches);
              writeMeta({ lastImport: Date.now(), lastSource: title, ...(ids.length ? { finderIds: ids } : {}) });
              sheet.close();
              try { onImported?.(); } catch { /* the import itself is done */ }
              // Plain words (UI-18): "10 caches imported", and the updated ones only when there are some.
              const total = r.added + r.updated;
              toast([tn('{n} cache imported', '{n} caches imported', total), r.updated && r.added ? tn('{n} of them updated', '{n} of them updated', r.updated) : '',
                r.updated && !r.added ? tr('all updated') : '', box.checked ? tr('marked as solved') : ''].filter(Boolean).join(', '),
              { actionLabel: 'Show', onAction: showList });
              state.shown = PAGE;
              if (location.hash !== '#/imported') location.hash = '#/imported'; else renderImported();
            } catch (err) {
              btn.disabled = false;
              toast(err?.name === 'QuotaExceededError' ? 'The device is out of space for these caches.' : 'Could not save the caches on this device.');
            }
          },
        }, 'Import'),
        h('button', { type: 'button', class: 'button', onclick: () => sheet.close() }, 'Cancel')),
    ],
  });
}

// ---------- List ----------

/** "Show" in the message after an import: the list, with focus on the first cache. */
function showList() {
  document.querySelector('#toast')?.classList.remove('is-visible');
  // Opened a cache meanwhile: go back to the list first (it is drawn on the way there).
  if (!location.hash.startsWith('#/imported')) {
    location.hash = '#/imported';
    setTimeout(showList, 300);
    return;
  }
  const first = document.querySelector('#imp-list .cache-card');
  (first || document.getElementById('imp-list'))?.scrollIntoView({ block: 'center' });
  first?.focus();
}

function matchesType(c, type = state.type) {
  if (type === 'all') return true;
  if (type === 'event') return isEventType(c.type);
  if (type === 'other') return !['Mystery', 'Multi', 'Traditional'].includes(c.type) && !isEventType(c.type);
  return c.type === type;
}

function matchesStatus(s) {
  if (state.status === 'all') return true;
  if (state.status === 'not-found') return s !== 'found';
  return s === state.status;
}

const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// The filters sit in a sheet behind the Filter button (UI-05); the active ones show as chips.
let filterSheet = null;
let lastCount = 0;

function activeFilters() {
  const out = [];
  if (state.type !== 'all') {
    const label = TYPE_FILTERS.find(([id]) => id === state.type)?.[1] || state.type;
    out.push({ id: 'type', label: tr(label), clear: () => { state.type = 'all'; } });
  }
  if (state.status !== 'all') {
    const sel = document.getElementById('imp-status');
    out.push({ id: 'status', label: sel.selectedOptions[0]?.textContent || state.status, clear: () => { state.status = 'all'; sel.value = 'all'; } });
  }
  if (state.sort === 'near') {
    const sel = document.getElementById('imp-sort');
    out.push({ id: 'sort', label: sel.selectedOptions[0]?.textContent || '', clear: () => { state.sort = 'name'; sel.value = 'name'; } });
  }
  return out;
}

function clearFilters() {
  for (const f of activeFilters()) f.clear();
  state.shown = PAGE;
}

function openFilters() {
  const panel = document.getElementById('imp-filter-panel');
  const home = document.getElementById('imp-filter-home');
  const done = h('button', { type: 'button', class: 'button button--primary', id: 'imp-filter-done' });
  const clear = h('button', { type: 'button', class: 'link-button', id: 'imp-filter-clear', onclick: () => { clearFilters(); renderImported(); } }, 'Clear filters');
  filterSheet = openSheet({
    title: 'Filter',
    content: [panel, h('div', { class: 'button-row imp-filter__actions' }, done, clear)],
    onClose: () => { home.append(panel); filterSheet = null; },
  });
  done.addEventListener('click', () => filterSheet?.close());
  updateFilterSheet();
}

function updateFilterSheet() {
  if (!filterSheet) return;
  const done = document.getElementById('imp-filter-done');
  if (done) done.textContent = tn('Show {n} cache', 'Show {n} caches', lastCount);
  const clear = document.getElementById('imp-filter-clear');
  if (clear) clear.hidden = !activeFilters().length;
}

function renderActiveFilters() {
  const active = activeFilters();
  const box = document.getElementById('imp-active');
  box.hidden = !active.length;
  box.replaceChildren(...active.map((f) => h('button', {
    type: 'button', class: 'chip chip--active', 'aria-label': tr('Remove filter: {name}', { name: f.label }),
    onclick: () => {
      f.clear();
      state.shown = PAGE;
      renderImported().then(() => (document.querySelector('#imp-active .chip') || document.getElementById('imp-filter-btn'))?.focus());
    },
  }, raw(f.label), icon(ICONS.close, { size: 14, strokeWidth: 2.2 }))));
  document.getElementById('imp-filter-count').textContent = active.length ? ` (${active.length})` : '';
}

let renderSeq = 0;

export async function renderImported() {
  const seq = ++renderSeq;
  const [caches, folders] = await Promise.all([listImported(), foldersByCode()]);
  const drafts = await draftCounts(caches).catch(() => ({ total: 0, fresh: 0 }));
  if (seq !== renderSeq) return; // a newer render has started (e.g. fast typing)
  const meta = readMeta();
  const summary = document.getElementById('imp-summary');
  const tools = document.getElementById('imp-tools');
  const list = document.getElementById('imp-list');
  const more = document.getElementById('imp-more');
  const danger = document.getElementById('imp-danger');
  const card = document.getElementById('imp-card');

  // With caches, the import card shrinks to one row (UI-05); without, it is the empty state (UI-15).
  const has = caches.length > 0;
  card.classList.toggle('import-card--compact', has);
  card.classList.toggle('import-card--empty', !has);
  document.getElementById('imp-intro').hidden = has;
  document.getElementById('imp-pq').hidden = has;
  document.getElementById('imp-btn-text').textContent = tr(has ? 'Import more' : 'Import GPX or zip');

  // Events, log drafts (UI-23: only when there are logs, also without imports) and Pocket Queries.
  const evLink = document.getElementById('imp-events-link');
  const events = splitEvents(caches);
  evLink.hidden = !(events.upcoming.length + events.past.length);
  evLink.querySelector('span').textContent = events.upcoming.length ? tr('Events ({n} upcoming)', { n: events.upcoming.length }) : tr('Events');
  const fn = document.getElementById('imp-fieldnotes');
  fn.hidden = !drafts.total;
  fn.querySelector('span').textContent = drafts.fresh ? tr('Log drafts ({n} new)', { n: drafts.fresh }) : tr('Log drafts');
  document.getElementById('imp-pq-small').hidden = !has;
  document.getElementById('imp-links').hidden = evLink.hidden && fn.hidden && !has;

  if (!has) {
    summary.textContent = '';
    tools.hidden = true;
    danger.hidden = true;
    more.hidden = true;
    list.replaceChildren();
    return;
  }
  tools.hidden = false;
  danger.hidden = false;
  summary.textContent = tn('{n} cache', '{n} caches', caches.length) + (meta.lastImport ? ` · ${new Date(meta.lastImport).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}` : '');

  const counts = {};
  for (const c of caches) for (const [id] of TYPE_FILTERS) if (matchesType(c, id)) counts[id] = (counts[id] || 0) + 1;
  document.getElementById('imp-types').replaceChildren(...TYPE_FILTERS.filter(([id]) => id === 'all' || counts[id]).map(([id, label]) => h('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(state.type === id), dataset: { type: id },
    onclick: () => {
      state.type = id; state.shown = PAGE;
      renderImported().then(() => document.querySelector(`#imp-types [data-type="${id}"]`)?.focus());
    },
  }, `${tr(label)} ${counts[id] || 0}`)));
  renderActiveFilters();

  const q = fold(state.query);
  const shown = caches.map((c) => ({ c, s: statusOf(c, folders.get(c.code)) }))
    .filter(({ c, s }) => matchesType(c) && matchesStatus(s) && (!q || fold(`${c.code} ${c.name} ${c.owner}`).includes(q)));

  const pos = state.position;
  for (const x of shown) x.d = pos && x.c.lat != null ? inverse(pos, { lat: x.c.lat, lon: x.c.lon }).distance : Infinity;
  if (pos && state.sort === 'near') shown.sort((a, b) => a.d - b.d);
  else if (state.sort === 'new') shown.sort((a, b) => compareNewest(a.c, b.c));
  else shown.sort((a, b) => a.c.name.localeCompare(b.c.name, 'sv'));
  lastCount = shown.length;
  updateFilterSheet();

  if (!shown.length) {
    list.replaceChildren(emptyState({
      title: 'No caches match.',
      text: 'Try another search, or show every cache again.',
      actions: h('button', {
        type: 'button', class: 'button',
        onclick: () => {
          clearFilters();
          state.query = '';
          document.getElementById('imp-search').value = '';
          renderImported().then(() => document.getElementById('imp-search').focus());
        },
      }, 'Show all caches'),
    }));
    more.hidden = true;
    return;
  }
  // Cards that were not in the list before come in softly (F-039 M7); the rest stay put.
  const before = new Set([...list.querySelectorAll('.cache-card')].map((el) => el.getAttribute('href')));
  let fresh = 0;
  list.replaceChildren(...shown.slice(0, state.shown).map(({ c, s, d }) => h('a', { class: `cache-card cache-card--${s}${before.has(`#/gc/${encodeURIComponent(c.code)}`) ? '' : ` card-in card-in--${Math.min(fresh++, 8)}`}`, href: `#/gc/${encodeURIComponent(c.code)}` },
    h('div', { class: 'cache-card__top' },
      h('span', { class: 'cache-card__code' }, raw([c.code, c.type, c.difficulty ? `D${c.difficulty}/T${c.terrain ?? '?'}` : ''].filter(Boolean).join(' · '))),
      freshStamp(statusMark(s), c.code, s)),
    h('div', { class: 'cache-card__row' },
      h('span', { class: 'cache-card__name' }, raw(c.name)),
      Number.isFinite(d) ? h('span', { class: 'cache-card__dist' }, formatDistance(d)) : null),
    h('div', { class: 'cache-card__meta' },
      isEventType(c.type) && c.placed ? h('span', {}, eventDate(c.placed)) : null,
      c.archived ? h('span', { class: 'warning' }, 'Archived') : !c.available ? h('span', { class: 'warning' }, 'Disabled') : null,
      c.user?.corrected ? h('span', {}, 'Corrected coordinates') : null))));
  more.hidden = shown.length <= state.shown;
  more.textContent = tr('Show more ({n} left)', { n: shown.length - state.shown });
}

function eventDate(placed) {
  // Same reading as the events overview: the file's time is local time.
  const d = eventStart(placed);
  if (!d) return String(placed || '').slice(0, 10);
  const hasTime = d.getHours() || d.getMinutes();
  return d.toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', ...(hasTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
}

// ---------- One cache ----------

let selectedText = '';
document.addEventListener('selectionchange', () => {
  const sel = document.getSelection();
  const desc = document.getElementById('gc-desc');
  if (!sel || !desc || sel.isCollapsed) return;
  if (desc.contains(sel.anchorNode) && desc.contains(sel.focusNode)) selectedText = sel.toString().trim();
});

/** Show one imported cache. Returns false if it is not there. */
export async function showImported(code) {
  const cache = await getImported(code);
  if (!cache) return false;
  const folders = await foldersByCode();
  const folder = folders.get(cache.code) || null;
  selectedText = '';
  pageUi.code = null; // a new visit starts closed (the hint stays behind the spoiler guard)
  renderPage(cache, folder);
  rememberCache({ kind: 'gc', id: cache.code, name: cache.name, code: cache.code, status: statusOf(cache, folder) });
  return true;
}

// The picture part of the hidden-clue search (F-038): findings, a note when it is done, the
// progress line and a run number (a new run or another cache stops the one before).
const PIC_UI = () => ({ picClues: null, picNote: '', picProgress: '', picShare: 0, picBusy: false, picRun: 0 });

// What the user opened on a cache page (B-003): a change redraws the page, which must
// not close a shown hint, a whole log, an opened section or the log choice again.
// The cache just marked found: its FOUND stamp lands on the card the next time the list shows (F-039 M9).
let freshFound = '';
function freshStamp(mark, code, status) {
  if (mark && status === 'found' && code === freshFound) { mark.classList.add('stamp--new'); freshFound = ''; }
  return mark;
}

const pageUi = { code: null, hint: false, logs: new Set(), details: new Set(), logOpen: false, clues: null, clueShown: new Set(), ...PIC_UI() };

// A wide screen shows the cache page in two columns (UI-24): what you read on the left,
// the coordinate, tools and your log on the right. On a phone it is one column in the
// order you need it (UI-04). The DOM order always follows the order on screen.
const WIDE = matchMedia('(min-width: 1100px)');
let lastParts = null;

function assemble(parts) {
  const page = document.getElementById('gc-page');
  const focused = document.activeElement;
  const { top, coord, hint, desc, wpts, tools, log, attrs, logs } = parts;
  page.classList.toggle('gc-page--wide', WIDE.matches);
  if (WIDE.matches) {
    page.replaceChildren(top,
      h('div', { class: 'gc-cols' },
        h('div', { class: 'gc-col gc-col--main' }, [hint, desc, wpts, attrs, logs].filter(Boolean)),
        h('div', { class: 'gc-col gc-col--side' }, [coord, tools, log].filter(Boolean))));
  } else {
    page.replaceChildren(...[top, coord, hint, desc, wpts, tools, log, attrs, logs].filter(Boolean));
  }
  if (focused && focused !== document.activeElement && page.contains(focused)) focused.focus({ preventScroll: true });
}

const STATUS_CHIPS = [['none', 'Not started'], ['solved', 'Solved'], ['found', 'Found'], ['dnf', 'Did not find']];

function renderPage(cache, folder) {
  if (pageUi.code !== cache.code) Object.assign(pageUi, { code: cache.code, hint: false, logs: new Set(), details: new Set(), logOpen: false, clues: null, clueShown: new Set(), ...PIC_UI(), picRun: pageUi.picRun + 1 });
  const guard = getSettings().spoilerGuard;
  const d = cache.detail || {};
  const meta = readMeta();
  document.getElementById('h-gc').textContent = cache.name;
  document.getElementById('gc-sub').textContent = [cache.code, cache.type].join(' · ');

  const status = statusOf(cache, folder);
  const coord = cache.lat != null ? { lat: cache.lat, lon: cache.lon } : null;
  const coordText = coord ? formatDMM(coord) : '';
  const event = isEventType(cache.type);

  const shortL = renderListing(d.shortDesc, d.shortHtml, { guard });
  const longL = renderListing(d.longDesc, d.longHtml, { guard });
  const descNode = h('div', { id: 'gc-desc', class: 'listing-wrap' }, shortL.node, longL.node);
  const images = [...shortL.images, ...longL.images];
  const comments = [...shortL.comments, ...longL.comments];
  const hiddenCount = shortL.hiddenCount + longL.hiddenCount;
  const fullText = () => [plainText(shortL.node), plainText(longL.node)].filter(Boolean).join('\n\n');

  const back = `#/gc/${encodeURIComponent(cache.code)}`;
  const save = async (changes, focusSel, fallbackSel) => {
    const before = cache.user;
    try {
      // The note box may hold text not saved yet: save it together with the change.
      cache.user = await setImportedMark(cache.code, { note: noteBox.value, cacheType: cache.type || '', ...changes });
    } catch {
      toast('Could not save on this device.');
      return;
    }
    // A log that went out in a field notes file and is now taken back still has a draft there.
    const takenBack = (before?.logType && !cache.user?.logType) || (before?.nm && !cache.user?.nm);
    if (before?.exportedSig && takenBack) {
      toast('This cache was in earlier log drafts: delete its draft on geocaching.com if you no longer want to log it.');
    }
    if ('status' in changes) rememberCache({ kind: 'gc', id: cache.code, name: cache.name, code: cache.code, status: statusOf(cache, folder) });
    // The answer can come late (e.g. GPS): only redraw if this cache is still shown.
    if (location.hash.split('?')[0] !== back) return;
    renderPage(cache, folder);
    const target = [focusSel, fallbackSel].filter(Boolean).map((sel) => document.querySelector(sel)).find((el) => el && !el.disabled);
    target?.focus();
  };

  // ---- Top: a short line of facts (UI-04) ----
  const year = /^\d{4}/.test(cache.placed || '') ? cache.placed.slice(0, 4) : '';
  const facts = [
    cache.difficulty != null ? h('span', {}, h('span', { 'aria-hidden': 'true' }, raw(`D${cache.difficulty}`)), h('span', { class: 'visually-hidden' }, tr('Difficulty {n}', { n: cache.difficulty }))) : null,
    cache.terrain != null ? h('span', {}, h('span', { 'aria-hidden': 'true' }, raw(`T${cache.terrain}`)), h('span', { class: 'visually-hidden' }, tr('Terrain {n}', { n: cache.terrain }))) : null,
    cache.container ? h('span', {}, cache.container) : null,
    cache.owner ? h('span', {}, raw(tr('by {name}', { name: cache.owner }))) : null,
    event && cache.placed ? h('span', {}, raw(eventDate(cache.placed))) : year ? h('span', {}, raw(tr('since {year}', { year }))) : null,
  ].filter(Boolean);
  const top = h('div', { class: 'gc-top' },
    facts.length ? h('p', { class: 'gc-facts' }, facts.flatMap((f, i) => (i ? [h('span', { class: 'gc-facts__dot', 'aria-hidden': 'true' }, '·'), f] : [f]))) : null,
    cache.archived ? h('p', { class: 'warning small' }, 'Archived on geocaching.com.') : !cache.available ? h('p', { class: 'warning small' }, 'Temporarily disabled on geocaching.com.') : null);

  // ---- The coordinate with Navigate, the one green button (UI-04, UI-12) ----
  const corrected = h('input', { type: 'checkbox', id: 'gc-corrected', checked: Boolean(cache.user?.corrected) });
  corrected.addEventListener('change', () => save({ corrected: corrected.checked }, '#gc-corrected'));
  // For a corrected cache the file only has the final: the listed coordinate can be typed in.
  const listedInput = h('input', { class: 'input input--mono', type: 'text', id: 'gc-listed', placeholder: 'N 59° 51.000 E 017° 38.000', spellcheck: 'false', autocapitalize: 'off' });
  listedInput.value = cache.user?.listed || '';
  listedInput.addEventListener('change', () => {
    const v = listedInput.value.trim();
    if (v && !parseCoordinate(v)) { toast('Could not read that coordinate.'); return; }
    save({ listed: v }, '#gc-listed');
  });
  const coordCard = h('div', { class: 'card card--raised gc-coord' },
    h('span', { class: 'label' }, cache.user?.corrected ? 'Your corrected coordinates' : 'Coordinates'),
    h('p', { class: 'gc-coord__text' }, coordText ? raw(coordText) : 'No coordinates'),
    coord ? h('div', { class: 'button-row' },
      h('a', { class: 'button button--small button--primary', href: navHref(coord, cache.name, back) }, icon(ICONS.arrow, { size: 16 }), 'Navigate'),
      h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(coordText, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy'),
      h('a', { class: 'button button--small', href: `#/map?gc=${encodeURIComponent(cache.code)}`, 'aria-label': 'Show on map' }, icon(ICONS.pin, { size: 16 }), 'Map'),
      vilseLink(() => vilseUrl(coord, cache.name, event ? eventArrival(cache.placed) : ''))) : null,
    h('label', { class: 'check check--top check--small', for: 'gc-corrected' }, corrected,
      h('span', {}, 'I have corrected coordinates',
        h('span', { class: 'muted block' }, 'Corrected coordinates set on geocaching.com replace the listed ones in the file.'))),
    cache.user?.corrected ? h('div', { class: 'field' },
      h('label', { class: 'label', for: 'gc-listed' }, 'Listed coordinates (optional)'),
      listedInput,
      h('p', { class: 'muted small field__hint' }, 'From the cache page on geocaching.com. Draws a dashed line from there to your final on the map.')) : null);

  // ---- Hint, with a soft reveal (UI-25) ----
  const hintBox = h('div', { class: 'hint-area' });
  const showHint = (soft) => {
    pageUi.hint = true;
    hintBox.replaceChildren(h('p', { class: `hint-box hint-box--hint${soft ? ' reveal-in' : ''}` }, raw(d.hint)));
  };
  if (d.hint) {
    if (guard && !pageUi.hint) {
      hintBox.append(h('button', {
        type: 'button', class: 'button button--dashed',
        onclick: () => { showHint(true); const box = hintBox.querySelector('.hint-box'); box?.setAttribute('tabindex', '-1'); box?.focus(); },
      }, icon(ICONS.eye, { size: 18 }), 'Show the hint'));
    } else showHint(false);
  }
  const hintSec = d.hint ? h('section', { class: 'cache-section', 'aria-labelledby': 'h-gc-hint' }, h('h2', { id: 'h-gc-hint' }, 'Hint'), hintBox) : null;

  // ---- Description ----
  const descSec = h('section', { class: 'cache-section', 'aria-labelledby': 'h-gc-desc' },
    h('h2', { id: 'h-gc-desc' }, 'Description'),
    hiddenCount ? h('p', { class: 'note-box small' }, tn('The owner hid some text in this listing.', 'The owner hid text in {n} places in this listing.', hiddenCount), ' ', guard ? 'It is marked with a dashed line – tap to show it.' : 'It is marked with a dashed line.') : null,
    descNode.textContent.trim() ? descNode : h('p', { class: 'muted' }, 'No description in the file.'),
    longL.images.length || shortL.images.length ? h('p', { class: 'muted small' }, 'Pictures are not loaded here. Tap one to open it (needs a connection).') : null,
    comments.length ? h('details', { class: 'gc-details', dataset: { ui: 'comments' } }, h('summary', {}, tr('Comments hidden in the page source ({n})', { n: comments.length })),
      h('ul', { class: 'plain-list' }, comments.map((t) => h('li', { class: 'mono small' }, raw(t))))) : null,
    h('div', { class: 'button-row' },
      h('button', {
        type: 'button', class: 'button button--small',
        onclick: () => {
          if (!selectedText) { toast('Select some text in the description first, then tap here.'); return; }
          solveText(selectedText.slice(0, 4000), toast);
          location.hash = '#/solve';
        },
      }, 'Solve selected text'),
      h('button', {
        type: 'button', class: 'button button--small',
        onclick: () => {
          if (!selectedText) { toast('Select some text in the description first, then tap here.'); return; }
          sendTextToTool(selectedText.slice(0, 4000), back);
        },
      }, 'Send selected text to a tool')),
    clueSearch(cache, descNode, comments, guard, back, images));
  if (getPqKey()) addExamineLinks(descNode, images, cache.code, back);

  // ---- Waypoints ----
  const wpts = orderedWaypoints(cache);
  const wptCoord = (w) => (w.lat != null && w.lon != null ? { lat: w.lat, lon: w.lon } : null);
  const addName = h('input', { class: 'input', type: 'text', id: 'gc-add-name', maxlength: '100', placeholder: 'e.g. Stage 3' });
  const addCoord = h('input', { class: 'input input--mono', type: 'text', id: 'gc-add-coord', placeholder: 'N 59° 51.000 E 017° 38.000', spellcheck: 'false', autocapitalize: 'off' });
  const addWaypoint = (point) => {
    const id = `x${Date.now().toString(36)}`;
    const extra = [...(cache.user?.extra || []), { id, name: addName.value.trim() || tr('My waypoint'), lat: point.lat, lon: point.lon }];
    save({ extra }, '#gc-add-name').then(() => toast('Waypoint added'));
  };
  const wptSec = h('section', { class: 'cache-section', 'aria-labelledby': 'h-gc-wpts' },
    h('h2', { id: 'h-gc-wpts' }, tr('Waypoints ({n})', { n: wpts.length })),
    wpts.length ? h('p', { class: 'muted small' }, 'In route order. Change the order with the arrows; numbered waypoints are joined by a line on the map.') : null,
    h('ol', { class: 'wpt-list' }, wpts.map((w, i) => {
      const c = wptCoord(w);
      const text = c ? formatDMM(c) : '';
      return h('li', { class: `wpt${w.source === 'extra' ? ' wpt--mine' : ''}` },
        h('div', { class: 'wpt__top' },
          h('span', { class: 'wpt__prefix mono' }, raw(w.prefix || '+')),
          h('span', { class: 'wpt__name' }, raw(w.name)),
          h('span', { class: 'muted small' }, w.source === 'extra' ? 'Added by you' : w.type),
          h('span', { class: 'wpt__move' },
            h('button', { type: 'button', class: 'icon-button', 'aria-label': tr('Move {name} up', { name: w.name }), disabled: i === 0, dataset: { key: `up-${w.id}` }, onclick: () => save({ order: moveWaypoint(cache, w.id, -1) }, keySel(`up-${w.id}`), keySel(`down-${w.id}`)) }, icon(ICONS.up, { size: 18 })),
            h('button', { type: 'button', class: 'icon-button', 'aria-label': tr('Move {name} down', { name: w.name }), disabled: i === wpts.length - 1, dataset: { key: `down-${w.id}` }, onclick: () => save({ order: moveWaypoint(cache, w.id, 1) }, keySel(`down-${w.id}`), keySel(`up-${w.id}`)) }, icon(ICONS.down, { size: 18 })))),
        c
          ? h('div', { class: 'wpt__coord' },
            h('span', { class: 'mono' }, raw(text)),
            h('a', { class: 'button button--small', 'aria-label': tr('Navigate to {name}', { name: w.name }), href: navHref(c, w.name, back) }, icon(ICONS.arrow, { size: 16 })),
            h('button', { type: 'button', class: 'button button--small', 'aria-label': tr('Copy coordinates of {name}', { name: w.name }), onclick: () => copyText(text, toast) }, icon(ICONS.copy, { size: 16 })),
            h('a', { class: 'button button--small', 'aria-label': tr('Show {name} on the map', { name: w.name }), href: `#/map?gc=${encodeURIComponent(cache.code)}&p=${c.lat.toFixed(6)},${c.lon.toFixed(6)}` }, icon(ICONS.pin, { size: 16 })))
          : h('p', { class: 'muted small' }, 'No coordinates – the owner hid them'),
        w.note ? h('p', { class: 'wpt__note' }, raw(w.note)) : null,
        w.source === 'extra' ? h('button', {
          type: 'button', class: 'link-button',
          onclick: () => save({ extra: (cache.user?.extra || []).filter((x) => x.id !== w.id) }, '#gc-add-name'),
        }, 'Remove this waypoint') : null);
    })),
    h('details', { class: 'gc-details gc-add', dataset: { ui: 'add' } },
      h('summary', {}, 'Add a waypoint'),
      h('div', { class: 'field' }, h('label', { class: 'label', for: 'gc-add-name' }, 'Name'), addName),
      h('div', { class: 'field' }, h('label', { class: 'label', for: 'gc-add-coord' }, 'Coordinate'), addCoord),
      h('div', { class: 'button-row' },
        h('button', {
          type: 'button', class: 'button button--small',
          onclick: () => {
            const point = parseCoordinate(addCoord.value);
            if (!point) { toast('Could not read that coordinate.'); addCoord.focus(); return; }
            addWaypoint(point);
          },
        }, icon(ICONS.plus, { size: 16 }), 'Add'),
        h('button', {
          type: 'button', class: 'button button--small',
          onclick: () => {
            if (!navigator.geolocation) { toast('Your position is not available here.'); return; }
            toast('Finding your position…');
            navigator.geolocation.getCurrentPosition((pos) => addWaypoint({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
              () => toast('Could not find your position.'), { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
          },
        }, icon(ICONS.pin, { size: 16 }), 'Add my position'))));

  // ---- Tools: a folder, Ask Claude, geocaching.com ----
  const tools = h('div', { class: 'button-row gc-actions' },
    h('button', { type: 'button', class: 'button', onclick: () => openFolder(cache, folder, fullText) },
      folder ? 'Open my folder' : 'Solve in a folder'),
    askClaude && getClaudeKey() ? h('button', { type: 'button', class: 'button', onclick: () => askClaude({ text: fullText(), cache: { code: cache.code, name: cache.name } }) }, 'Ask Claude') : null,
    // Links that leave the app are text links with an arrow (UI-12).
    h('a', { class: 'extlink', href: `https://coord.info/${encodeURIComponent(cache.code)}`, target: '_blank', rel: 'noopener' }, 'Open on geocaching.com'));

  // ---- My log (UI-04): status, the field note, the log type and Needs maintenance together ----
  const noteBox = h('textarea', { class: 'textarea', id: 'gc-note', rows: 3, maxlength: '5000', placeholder: 'e.g. Found it after a long search, log signed' });
  noteBox.value = cache.user?.note || '';
  let noteTimer;
  noteBox.addEventListener('input', () => {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => setImportedMark(cache.code, { note: noteBox.value }).then((u) => { cache.user = u; }).catch(() => toast('Could not save on this device.')), 600);
  });
  noteBox.addEventListener('blur', () => { clearTimeout(noteTimer); setImportedMark(cache.code, { note: noteBox.value }).then((u) => { cache.user = u; }).catch(() => {}); });

  const statusRow = h('div', { class: 'chip-row gc-status', role: 'group', 'aria-labelledby': 'gc-status-label' },
    STATUS_CHIPS.map(([id, label]) => h('button', {
      type: 'button', class: 'chip',
      'aria-pressed': String(status === id || (id === 'none' && status === 'in-progress')),
      // "Not started" on a cache the file says is found is kept as a choice; otherwise it clears the mark.
      onclick: () => {
        if (id === 'found' && status !== 'found') { buzz(); freshFound = cache.code; }
        save({ status: id === 'none' && !cache.foundInFile ? '' : id }, `#gc-page [data-status="${id}"]`);
      },
      dataset: { status: id },
    }, label)));

  // Field notes (F-019): the log this cache gets in the next file. It shows once there is
  // something to log (found or not found, or a log chosen before), or on request.
  const logType = cache.user?.logType || '';
  const showLog = status === 'found' || status === 'dnf' || Boolean(logType) || Boolean(cache.user?.nm) || pageUi.logOpen;
  const logBar = h('div', { class: 'segmented segmented--wrap', role: 'group', 'aria-label': 'Log as' },
    [['', 'No log yet'], ['found', event ? 'Attended' : 'Found it'], ['dnf', "Didn't find it"], ['note', 'Write note']].map(([id, label]) => h('button', {
      type: 'button',
      'aria-pressed': String(logType === id),
      onclick: () => save({ logType: id, logManual: true }, `#gc-page [data-log="${id || 'none'}"]`),
      dataset: { log: id || 'none' },
    }, label)));
  const nm = h('input', { type: 'checkbox', id: 'gc-nm', checked: Boolean(cache.user?.nm) });
  nm.addEventListener('change', () => save({ nm: nm.checked }, nm.checked ? '#gc-nm-text' : '#gc-nm'));
  const nmText = h('input', { class: 'input', type: 'text', id: 'gc-nm-text', maxlength: '2000', placeholder: 'e.g. The container is cracked and the log is wet' });
  nmText.value = cache.user?.nmText || '';
  nmText.addEventListener('change', () => setImportedMark(cache.code, { nmText: nmText.value }).then((u) => { cache.user = u; }).catch(() => toast('Could not save on this device.')));

  const logCard = h('section', { class: 'card gc-log', 'aria-labelledby': 'h-gc-log' },
    h('h2', { id: 'h-gc-log' }, 'My log'),
    h('div', { class: 'field' }, h('span', { class: 'label', id: 'gc-status-label' }, 'Status'), statusRow),
    h('div', { class: 'field' },
      h('label', { class: 'label', for: 'gc-note' }, 'My note'),
      noteBox,
      h('p', { class: 'muted small field__hint' }, 'Saved on this device. Handy when you log the cache later.')),
    showLog ? [
      h('div', { class: 'field gc-logas' }, h('span', { class: 'label' }, 'Log as'), logBar,
        h('p', { class: 'muted small field__hint' }, 'Goes into your next log drafts (Imported caches), with your note as the log text.')),
      h('label', { class: 'check check--top', for: 'gc-nm' }, nm,
        h('span', {}, 'Needs maintenance', h('span', { class: 'muted small block' }, 'Adds a Needs maintenance log for the owner to the file.'))),
      cache.user?.nm ? h('div', { class: 'field' }, h('label', { class: 'label', for: 'gc-nm-text' }, 'What needs fixing'), nmText) : null,
    ] : h('button', {
      type: 'button', class: 'link-button gc-log__more', id: 'gc-log-more',
      onclick: () => { pageUi.logOpen = true; renderPage(cache, folder); document.querySelector('#gc-page [data-log="none"]')?.focus(); },
    }, 'Write a note or report a problem'));

  // ---- Attributes and logs ----
  const myLog = (l) => meta.finderIds.includes(l.finderId);
  const attrSec = d.attributes?.length ? h('section', { class: 'cache-section', 'aria-labelledby': 'h-gc-attr' },
    h('h2', { id: 'h-gc-attr' }, 'Attributes'),
    h('div', { class: 'chip-row' }, d.attributes.map((a) => h('span', { class: `info-chip${a.yes ? '' : ' info-chip--no'}` }, raw(a.yes ? a.name : `${tr('No:')} ${a.name}`))))) : null;
  const logsSec = d.logs?.length ? h('section', { class: 'cache-section', 'aria-labelledby': 'h-gc-logs' },
    h('h2', { id: 'h-gc-logs' }, 'Logs'),
    h('ul', { class: 'log-list' }, [...d.logs].sort((a, b) => b.date.localeCompare(a.date)).map((l) => h('li', { class: `log${myLog(l) ? ' log--mine' : ''}` },
      h('div', { class: 'log__top' },
        h('span', { class: `log__type log__type--${logKind(l.type)}` }, l.type),
        h('span', { class: 'log__who' }, myLog(l) ? 'You' : raw(l.finder)),
        h('span', { class: 'muted small' }, l.date.slice(0, 10))),
      logText(l.text, `${l.date}|${l.finder}`))))) : null;

  lastParts = { top, coord: coordCard, hint: hintSec, desc: descSec, wpts: wptSec, tools, log: logCard, attrs: attrSec, logs: logsSec };
  assemble(lastParts);
  // Opened sections stay open after a redraw.
  for (const el of document.querySelectorAll('#gc-page details[data-ui]')) {
    if (pageUi.details.has(el.dataset.ui)) el.open = true;
    el.addEventListener('toggle', () => { if (el.open) pageUi.details.add(el.dataset.ui); else pageUi.details.delete(el.dataset.ui); });
  }
}

/** A selector for a data-key that is safe for any waypoint name. */
const keySel = (key) => `#gc-page [data-key="${CSS.escape(key)}"]`;

function logKind(type) {
  if (/found it|attended|webcam photo/i.test(type)) return 'found';
  if (/didn't find|did not find/i.test(type)) return 'dnf';
  if (/disable|archive|needs|maintenance/i.test(type)) return 'warn';
  return 'note';
}

// ---------- Search for hidden clues (F-036, pictures F-038) ----------

const CLUE_SOURCE = { desc: 'Description', hidden: 'Hidden text', hint: 'Hint', comment: 'Page source', waypoint: 'Waypoint note' };

// Draws the clue results in the page that is shown now; the picture search, which can
// outlive a redraw of the page, calls it whenever it has something new.
let redrawClues = null;

/** "Examine the picture" next to each picture of the listing (with the key): opens it in the image tools. */
function addExamineLinks(descNode, images, code, back) {
  const names = new Map(picturesOf(images).map((p) => [p.url, p.name]));
  descNode.querySelectorAll('.listing__img').forEach((a, i) => {
    const img = images[i];
    if (!img) return;
    // Only the first MAX_PICTURES pictures (picturesOf) are kept on the device (Q19); a
    // picture further down is fetched for the image tools but not kept.
    const keep = names.has(img.url);
    const pic = { url: img.url, name: names.get(img.url) || tr('Picture {n}', { n: i + 1 }) };
    const btn = h('button', {
      type: 'button', class: 'link-button listing__examine', 'aria-label': tr('Examine the picture: {name}', { name: pic.name }),
      onclick: async () => {
        if (btn.getAttribute('aria-busy') === 'true') return;
        btn.setAttribute('aria-busy', 'true');
        toast('Fetching the picture…', { duration: 0 });
        try {
          const { blob } = await loadPicture(code, pic, { keep });
          toast('', { duration: 1 });
          openInImageTools(blob, pic.name, 'exif', back);
        } catch (e) {
          toast(tr('Could not fetch the picture: {reason}', { reason: tr(apiErrorText(e)) }));
        } finally {
          btn.removeAttribute('aria-busy');
        }
      },
    }, 'Examine the picture');
    // The link and its button stay together on one row.
    const row = h('span', { class: 'listing__picrow' });
    a.replaceWith(row);
    row.append(a, btn);
  });
}

/**
 * Fetch (or take the kept copy of) each picture and check it on the device. Findings go to
 * pageUi.picClues as they come; stops when another search starts or another cache opens.
 */
async function searchPictures(code, pics, back) {
  const run = ++pageUi.picRun;
  const live = () => pageUi.picRun === run && pageUi.code === code;
  Object.assign(pageUi, { picClues: [], picNote: '', picBusy: true });
  let checked = 0;
  let failed = 0;
  let stop = null;
  for (let i = 0; i < pics.length && live(); i += 1) {
    const pic = pics[i];
    pageUi.picProgress = tr('Fetching picture {i} of {n}', { i: i + 1, n: pics.length });
    pageUi.picShare = (i + 1) / pics.length / 2; // fetching is the first half of the bar
    redrawClues?.();
    let blob;
    try {
      ({ blob } = await loadPicture(code, pic));
    } catch (e) {
      failed += 1;
      // No connection, a key that is not accepted or a service out of reach: the rest would fail too.
      if (['offline', 'unreachable', 'unauthorized', 'blocked', 'not_configured', 'no_key'].includes(e?.code)) { stop = e; break; }
      continue;
    }
    if (!live()) return;
    pageUi.picProgress = tr('Checking picture {i} of {n}', { i: i + 1, n: pics.length });
    pageUi.picShare = 0.5 + (i + 1) / pics.length / 2;
    redrawClues?.();
    try {
      for (const f of await examinePicture(blob)) pageUi.picClues.push({ ...f, picture: pic.name, url: pic.url });
      checked += 1;
    } catch {
      failed += 1;
    }
  }
  if (!live()) return;
  const notes = [tn('{n} picture checked.', '{n} pictures checked.', checked)];
  if (stop) notes.push(tr('Stopped: {reason}', { reason: tr(apiErrorText(stop)) }));
  else if (failed) notes.push(tn('{n} picture could not be fetched or read.', '{n} pictures could not be fetched or read.', failed));
  Object.assign(pageUi, { picNote: notes.join(' '), picProgress: '', picBusy: false });
  redrawClues?.();
}

/** The button and its results. It runs only on a tap, on the device; results survive redraws. */
function clueSearch(cache, descNode, comments, guard, back, images = []) {
  const box = h('div', { class: 'clue-search' });
  const visible = descNode.cloneNode(true);
  for (const el of visible.querySelectorAll('.listing__hidden')) el.remove();
  const sources = [
    { source: 'desc', text: plainText(visible) },
    ...[...descNode.querySelectorAll('.listing__hidden')].map((el) => ({ source: 'hidden', text: el.textContent })),
    { source: 'hint', text: cache.detail?.hint || '' },
    ...comments.map((text) => ({ source: 'comment', text })),
    ...(cache.waypoints || []).filter((w) => w.note).map((w) => ({ source: 'waypoint', text: w.note })),
  ];
  const pics = picturesOf(images);
  const withPictures = Boolean(getPqKey()) && pics.length > 0;
  const buttons = (text, extra) => h('div', { class: 'button-row' },
    h('button', { type: 'button', class: 'button button--small', onclick: () => { solveText(text, toast); location.hash = '#/solve'; } }, 'Solve this'),
    h('button', { type: 'button', class: 'button button--small', onclick: () => sendTextToTool(text, back) }, 'Send to a tool'),
    extra);
  const shown = (key, items) => h('button', { type: 'button', class: 'link-button', onclick: () => { pageUi.clueShown.add(key); draw(); } }, items);

  const draw = () => {
    const clues = pageUi.clues || [];
    const found = pageUi.picClues || [];
    const parts = [];
    if (pageUi.clues) {
      parts.push(clues.length
        ? h('p', { class: 'label', role: 'status' }, tn('{n} piece looks coded', '{n} pieces look coded', clues.length))
        : h('p', { class: 'muted small', role: 'status' }, pics.length ? 'Nothing in the text looks coded.' : 'Nothing here looks coded. Clues can also hide in pictures, the cache name or the waypoints.'));
    }
    const items = clues.map((c, i) => {
      // Hint and hidden text stay behind the spoiler guard until tapped.
      const conceal = guard && (c.source === 'hint' || c.source === 'hidden') && !pageUi.clueShown.has(i);
      const meta = [tr(CLUE_SOURCE[c.source]), c.kind ? tr(c.kind) : '', c.method ? tr('fits: {method}', { method: c.method }) : tr('no simple method fits')].filter(Boolean).join(' · ');
      return h('li', { class: 'gc-clue' },
        h('p', { class: 'muted small' }, raw(meta)),
        conceal ? shown(i, 'Show the text') : h('p', { class: 'mono gc-clue__text' }, raw(c.text.length > 200 ? `${c.text.slice(0, 200)}…` : c.text)),
        buttons(c.text));
    });
    // Findings in pictures (F-038) always stay behind the spoiler guard until tapped (Q18).
    items.push(...found.map((f, i) => {
      const key = `p${i}`;
      const conceal = guard && !pageUi.clueShown.has(key);
      const meta = [tr('Picture: {name}', { name: f.picture }), tr(f.what), f.detail].filter(Boolean).join(' · ');
      const open = h('button', {
        type: 'button', class: 'button button--small',
        onclick: async () => {
          try {
            const { blob } = await loadPicture(cache.code, { url: f.url, name: f.picture });
            openInImageTools(blob, f.picture, f.tool, back);
          } catch (e) {
            toast(tr('Could not fetch the picture: {reason}', { reason: tr(apiErrorText(e)) }));
          }
        },
      }, 'Open in the image tools');
      return h('li', { class: 'gc-clue gc-clue--picture' },
        h('p', { class: 'muted small' }, raw(meta)),
        conceal ? shown(key, 'Show the finding') : h('p', { class: 'mono gc-clue__text' }, raw(f.text.length > 200 ? `${f.text.slice(0, 200)}…` : f.text)),
        buttons(f.text, open));
    }));
    if (items.length) parts.push(h('ul', { class: 'clue-list' }, items));
    if (pageUi.picProgress) {
      // A bar that fills (F-039 M11) under the line that says what is going on.
      const fill = h('i', { class: 'progress-bar__fill' });
      fill.style.width = `${Math.round(pageUi.picShare * 100)}%`;
      parts.push(h('p', { class: 'muted small clue-progress', role: 'status' }, raw(pageUi.picProgress)),
        h('span', { class: 'progress-bar', 'aria-hidden': 'true' }, fill));
    }
    if (pageUi.picClues && !pageUi.picBusy) {
      parts.push(h('p', { class: 'muted small clue-progress', role: 'status' },
        raw([found.length ? tn('{n} finding in the pictures.', '{n} findings in the pictures.', found.length) : tr('Nothing found in the pictures.'), pageUi.picNote].filter(Boolean).join(' '))));
    }
    // Without the key the pictures are not checked: point to sharing a picture to the app (F-037).
    if (pageUi.clues && pics.length && !withPictures) {
      parts.push(h('p', { class: 'muted small' }, tn('This listing has {n} picture. Clues can hide in it: open it, then share it to Pocket Brain (Android) or save it and pick it in Picture information.',
        'This listing has {n} pictures. Clues can hide in them: open one, then share it to Pocket Brain (Android) or save it and pick it in Picture information.', pics.length)));
    }
    box.replaceChildren(...parts);
    run.disabled = pageUi.picBusy;
  };
  const run = h('button', {
    type: 'button', class: 'button button--small',
    onclick: () => {
      if (pageUi.picBusy) return;
      run.disabled = true;
      run.textContent = tr('Searching…');
      // Let the button show its state before the work starts.
      setTimeout(() => {
        pageUi.clues = findClues(sources, { languages: getSettings().languages });
        pageUi.clueShown = new Set();
        pageUi.picClues = null;
        pageUi.picNote = '';
        run.disabled = false;
        run.textContent = tr('Search again');
        draw();
        const status = box.querySelector('[role="status"]');
        status?.setAttribute('tabindex', '-1');
        status?.focus();
        if (withPictures) searchPictures(cache.code, pics, back);
      }, 30);
    },
  }, pageUi.clues ? 'Search again' : 'Search for hidden clues');
  redrawClues = () => { if (box.isConnected) draw(); };
  if (pageUi.clues) draw();
  return h('div', { class: 'clue-wrap' },
    h('p', { class: 'muted small' }, withPictures
      ? raw(tn('Looks through the description, hidden text, hint, page source and waypoint notes on this device for parts that look coded, and checks the listing\'s picture: it is fetched through your Pocket Query service and kept on this device.',
        'Looks through the description, hidden text, hint, page source and waypoint notes on this device for parts that look coded, and checks the listing\'s {n} pictures: they are fetched through your Pocket Query service and kept on this device.', pics.length))
      : 'Looks through the description, hidden text, hint, page source and waypoint notes on this device for parts that look coded.'),
    run, box);
}

function logText(text, key) {
  const t = String(text || '').trim();
  if (t.length <= 400 || pageUi.logs.has(key)) return h('p', { class: 'log__text' }, raw(t));
  const p = h('p', { class: 'log__text' }, raw(`${t.slice(0, 400).trimEnd()}…`));
  const more = h('button', { type: 'button', class: 'link-button', onclick: () => { pageUi.logs.add(key); p.textContent = t; more.remove(); } }, 'Show the whole log');
  return h('div', {}, p, more);
}

/** Open the cache's folder, or make one with the listing text ready in "Paste text". */
async function openFolder(cache, folder, fullText) {
  if (folder) { location.hash = `#/caches/${encodeURIComponent(folder.id)}`; return; }
  const wpts = (cache.waypoints || []).filter((w) => w.note).map((w) => `${w.prefix} ${w.name}: ${w.note}`).join('\n');
  try {
    const created = await saveCache(newCache({
      code: cache.code,
      name: cache.name,
      type: FOLDER_TYPES.includes(cache.type) ? cache.type : 'Other',
      listed: cache.lat != null && !cache.user?.corrected ? formatDMM({ lat: cache.lat, lon: cache.lon }) : '',
      final: cache.lat != null && cache.user?.corrected ? formatDMM({ lat: cache.lat, lon: cache.lon }) : '',
      status: cache.user?.status === 'found' || (!cache.user?.status && cache.foundInFile) ? 'found' : cache.user?.status === 'solved' ? 'solved' : 'in-progress',
      pasteText: [fullText(), wpts].filter(Boolean).join('\n\n').slice(0, 20000),
    }));
    location.hash = `#/caches/${encodeURIComponent(created.id)}`;
  } catch {
    toast('Could not make the folder on this device.');
  }
}

// Imported caches from geocaching.com GPX files (F-018): import, the list with
// search and filters, and one cache page with description, hint, waypoints and logs.

import { readImport, findOwnFinderIds, isEventType } from '../lib/gpx.js';
import { listImported, getImported, saveImported, setImportedMark, clearImported, listCaches, saveCache, newCache } from '../lib/store.js';
import { formatDMM, inverse, formatDistance } from '../lib/coords.js';
import { getSettings } from '../settings.js';
import { h, icon, ICONS, copyText, openSheet } from './dom.js';
import { renderListing, plainText } from './listing.js';
import { solveText } from './solve.js';

const META_KEY = 'pb.gc';
const PAGE = 50;
const FOLDER_TYPES = ['Traditional', 'Multi', 'Mystery', 'Letterbox', 'Wherigo', 'Earthcache', 'Virtual'];
const STATUS_LABEL = { none: 'Not started', 'in-progress': 'In progress', solved: 'Solved', found: 'Found' };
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
  if (mark === 'found' || mark === 'solved') return mark;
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

  const clearBtn = document.getElementById('imp-clear');
  clearBtn.addEventListener('click', async () => {
    if (clearBtn.dataset.armed !== 'yes') {
      clearBtn.dataset.armed = 'yes';
      clearBtn.textContent = 'Tap again to remove all imported caches';
      document.getElementById('imp-clear-live').textContent = 'Tap again to remove all imported caches.';
      setTimeout(() => { clearBtn.dataset.armed = ''; clearBtn.textContent = 'Remove imported caches'; }, 4000);
      return;
    }
    clearBtn.dataset.armed = '';
    clearBtn.textContent = 'Remove imported caches';
    try {
      await clearImported();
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

/** Read the picked or shared files and ask how to import them. */
export async function importFiles(files) {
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
      toast(r.waypoints ? `${r.waypoints} waypoint${r.waypoints === 1 ? '' : 's'} added to caches you imported before` : 'These waypoints belong to caches that are not imported. Import the whole zip.');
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
      h('p', {}, h('strong', {}, `${parsed.caches.length} cache${parsed.caches.length === 1 ? '' : 's'}`),
        waypoints ? ` and ${waypoints} waypoint${waypoints === 1 ? '' : 's'}` : '', ` from "${title}".`),
      parsed.unmatched ? h('p', { class: 'muted small' }, `${parsed.unmatched} waypoint${parsed.unmatched === 1 ? '' : 's'} belong to caches that are not in the file. They are added to those caches if you imported them before.`) : null,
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
              toast(`${r.added} new, ${r.updated} updated${box.checked ? ' · marked as solved' : ''}`);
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

function matchesType(c) {
  if (state.type === 'all') return true;
  if (state.type === 'event') return isEventType(c.type);
  if (state.type === 'other') return !['Mystery', 'Multi', 'Traditional'].includes(c.type) && !isEventType(c.type);
  return c.type === state.type;
}

function matchesStatus(s) {
  if (state.status === 'all') return true;
  if (state.status === 'not-found') return s !== 'found';
  return s === state.status;
}

const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

let renderSeq = 0;

export async function renderImported() {
  const seq = ++renderSeq;
  const [caches, folders] = await Promise.all([listImported(), foldersByCode()]);
  if (seq !== renderSeq) return; // a newer render has started (e.g. fast typing)
  const meta = readMeta();
  const summary = document.getElementById('imp-summary');
  const tools = document.getElementById('imp-tools');
  const list = document.getElementById('imp-list');
  const more = document.getElementById('imp-more');
  const danger = document.getElementById('imp-danger');

  if (!caches.length) {
    summary.textContent = '';
    tools.hidden = true;
    danger.hidden = true;
    more.hidden = true;
    list.replaceChildren(h('div', { class: 'empty card' },
      h('p', {}, h('strong', {}, 'No imported caches yet.')),
      h('p', { class: 'muted small' }, 'On geocaching.com, run a Pocket Query or open a list and download it as GPX. Then import the zip or GPX file here.')));
    return;
  }
  tools.hidden = false;
  danger.hidden = false;
  summary.textContent = `${caches.length} cache${caches.length === 1 ? '' : 's'}${meta.lastImport ? ` · last import ${new Date(meta.lastImport).toLocaleDateString()}` : ''}`;

  const counts = {};
  for (const c of caches) {
    for (const [id] of TYPE_FILTERS) {
      const save = state.type;
      state.type = id;
      if (matchesType(c)) counts[id] = (counts[id] || 0) + 1;
      state.type = save;
    }
  }
  document.getElementById('imp-types').replaceChildren(...TYPE_FILTERS.filter(([id]) => id === 'all' || counts[id]).map(([id, label]) => h('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(state.type === id),
    onclick: () => { state.type = id; state.shown = PAGE; renderImported(); },
  }, `${label} ${counts[id] || 0}`)));

  const q = fold(state.query);
  let shown = caches.map((c) => ({ c, s: statusOf(c, folders.get(c.code)) }))
    .filter(({ c, s }) => matchesType(c) && matchesStatus(s) && (!q || fold(`${c.code} ${c.name} ${c.owner}`).includes(q)));

  const pos = state.sort === 'near' ? state.position : null;
  const dist = (c) => (pos && c.lat != null ? inverse(pos, { lat: c.lat, lon: c.lon }).distance : Infinity);
  if (pos) {
    for (const x of shown) x.d = dist(x.c);
    shown.sort((a, b) => a.d - b.d);
  } else {
    shown.sort((a, b) => a.c.name.localeCompare(b.c.name, 'sv'));
  }

  if (!shown.length) {
    list.replaceChildren(h('div', { class: 'empty card' }, h('p', {}, 'No caches match.')));
    more.hidden = true;
    return;
  }
  list.replaceChildren(...shown.slice(0, state.shown).map(({ c, s, d }) => h('a', { class: 'cache-card', href: `#/gc/${encodeURIComponent(c.code)}` },
    h('div', { class: 'cache-card__top' },
      h('span', { class: 'cache-card__code' }, [c.code, c.type, c.difficulty ? `D${c.difficulty}/T${c.terrain ?? '?'}` : ''].filter(Boolean).join(' · ')),
      h('span', { class: `status status--${s}` }, STATUS_LABEL[s])),
    h('div', { class: 'cache-card__name' }, c.name),
    h('div', { class: 'cache-card__meta' },
      d != null && Number.isFinite(d) ? h('span', {}, formatDistance(d)) : null,
      isEventType(c.type) && c.placed ? h('span', {}, eventDate(c.placed)) : null,
      c.archived ? h('span', { class: 'warning' }, 'Archived') : !c.available ? h('span', { class: 'warning' }, 'Disabled') : null,
      c.user?.corrected ? h('span', {}, 'Corrected coordinates') : null))));
  more.hidden = shown.length <= state.shown;
  more.textContent = `Show more (${shown.length - state.shown} left)`;
}

function eventDate(placed) {
  const d = new Date(placed);
  if (Number.isNaN(d.getTime())) return placed.slice(0, 10);
  const hasTime = !/T00:00:00/.test(placed);
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', ...(hasTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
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
  renderPage(cache, folder);
  return true;
}

function renderPage(cache, folder) {
  const guard = getSettings().spoilerGuard;
  const d = cache.detail || {};
  const meta = readMeta();
  document.getElementById('h-gc').textContent = cache.name;
  document.getElementById('gc-sub').textContent = [cache.code, cache.type].join(' · ');

  const status = statusOf(cache, folder);
  const coord = cache.lat != null ? { lat: cache.lat, lon: cache.lon } : null;
  const coordText = coord ? formatDMM(coord) : '';

  const shortL = renderListing(d.shortDesc, d.shortHtml, { guard });
  const longL = renderListing(d.longDesc, d.longHtml, { guard });
  const descNode = h('div', { id: 'gc-desc', class: 'listing-wrap' }, shortL.node, longL.node);
  const comments = [...shortL.comments, ...longL.comments];
  const hiddenCount = shortL.hiddenCount + longL.hiddenCount;
  const fullText = () => [plainText(shortL.node), plainText(longL.node)].filter(Boolean).join('\n\n');

  const statusBar = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Status' },
    [['none', 'Not started'], ['solved', 'Solved'], ['found', 'Found']].map(([id, label]) => h('button', {
      type: 'button',
      'aria-pressed': String(status === id || (id === 'none' && status === 'in-progress')),
      onclick: async () => {
        try {
          // "Not started" on a cache the file says is found is kept as a choice; otherwise it clears the mark.
          cache.user = await setImportedMark(cache.code, { status: id === 'none' && !cache.foundInFile ? '' : id });
          renderPage(cache, folder);
          document.querySelector(`#gc-page [data-status="${id}"]`)?.focus();
        } catch {
          toast('Could not save on this device.');
        }
      },
      dataset: { status: id },
    }, label)));

  const corrected = h('input', { type: 'checkbox', id: 'gc-corrected', checked: Boolean(cache.user?.corrected) });
  corrected.addEventListener('change', async () => {
    try { cache.user = await setImportedMark(cache.code, { corrected: corrected.checked }); renderPage(cache, folder); document.getElementById('gc-corrected')?.focus(); } catch { toast('Could not save on this device.'); }
  });

  const myLog = (l) => meta.finderIds.includes(l.finderId);
  const hintBox = h('div', { class: 'hint-area' });
  const showHint = () => hintBox.replaceChildren(h('p', { class: 'hint-box hint-box--hint' }, d.hint));
  if (d.hint) {
    if (guard) hintBox.append(h('button', { type: 'button', class: 'button', onclick: () => { showHint(); hintBox.querySelector('.hint-box')?.setAttribute('tabindex', '-1'); hintBox.querySelector('.hint-box')?.focus(); } }, icon(ICONS.eye, { size: 18 }), 'Show the hint'));
    else showHint();
  }

  document.getElementById('gc-page').replaceChildren(...[
    h('div', { class: 'card' },
      h('dl', { class: 'facts' },
        fact('Placed by', cache.owner || '–'),
        fact('Difficulty / terrain', `${cache.difficulty ?? '?'} / ${cache.terrain ?? '?'}`),
        cache.container ? fact('Size', cache.container) : null,
        isEventType(cache.type) && cache.placed ? fact('Event', eventDate(cache.placed)) : cache.placed ? fact('Hidden', cache.placed.slice(0, 10)) : null),
      cache.archived ? h('p', { class: 'warning small' }, 'Archived on geocaching.com.') : !cache.available ? h('p', { class: 'warning small' }, 'Temporarily disabled on geocaching.com.') : null,
      h('div', { class: 'gc-coord' },
        h('span', { class: 'label' }, cache.user?.corrected ? 'Your corrected coordinates' : 'Coordinates'),
        h('p', { class: 'gc-coord__text' }, coordText || 'No coordinates')),
      coord ? h('div', { class: 'button-row' },
        h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(coordText, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy'),
        h('a', { class: 'button button--small', href: `#/map?p=${coord.lat.toFixed(6)},${coord.lon.toFixed(6)}` }, icon(ICONS.pin, { size: 16 }), 'Show on map')) : null,
      h('label', { class: 'check check--top', for: 'gc-corrected' }, corrected,
        h('span', {}, 'These are my corrected coordinates',
          h('span', { class: 'muted small block' }, 'Corrected coordinates set on geocaching.com replace the listed ones in the file.'))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Status'), statusBar)),

    h('div', { class: 'button-row gc-actions' },
      h('button', { type: 'button', class: 'button button--primary', onclick: () => openFolder(cache, folder, fullText) },
        folder ? 'Open my folder' : 'Solve in a folder'),
      askClaude ? h('button', { type: 'button', class: 'button', onclick: () => askClaude({ text: fullText(), cache: { code: cache.code, name: cache.name } }) }, 'Ask Claude') : null,
      h('a', { class: 'button', href: `https://coord.info/${encodeURIComponent(cache.code)}`, target: '_blank', rel: 'noopener' }, icon(ICONS.link, { size: 18 }), 'geocaching.com')),

    d.hint ? h('section', { class: 'cache-section', 'aria-labelledby': 'h-gc-hint' }, h('h2', { id: 'h-gc-hint' }, 'Hint'), hintBox) : null,

    h('section', { class: 'cache-section', 'aria-labelledby': 'h-gc-desc' },
      h('h2', { id: 'h-gc-desc' }, 'Description'),
      hiddenCount ? h('p', { class: 'note-box small' }, `The owner hid ${hiddenCount === 1 ? 'some text' : `text in ${hiddenCount} places`} in this listing. It is marked with a dashed line${guard ? ' – tap to show it' : ''}.`) : null,
      descNode.textContent.trim() ? descNode : h('p', { class: 'muted' }, 'No description in the file.'),
      longL.images.length || shortL.images.length ? h('p', { class: 'muted small' }, 'Pictures are not loaded here. Tap one to open it (needs a connection).') : null,
      comments.length ? h('details', { class: 'gc-details' }, h('summary', {}, `Comments hidden in the page source (${comments.length})`),
        h('ul', { class: 'plain-list' }, comments.map((t) => h('li', { class: 'mono small' }, t)))) : null,
      h('div', { class: 'button-row' },
        h('button', {
          type: 'button', class: 'button button--small',
          onclick: () => {
            if (!selectedText) { toast('Select some text in the description first, then tap here.'); return; }
            solveText(selectedText.slice(0, 4000), toast);
            location.hash = '#/solve';
          },
        }, 'Solve selected text'))),

    cache.waypoints?.length ? h('section', { class: 'cache-section', 'aria-labelledby': 'h-gc-wpts' },
      h('h2', { id: 'h-gc-wpts' }, `Waypoints (${cache.waypoints.length})`),
      h('ol', { class: 'wpt-list' }, cache.waypoints.map((w) => h('li', { class: 'wpt' },
        h('div', { class: 'wpt__top' }, h('span', { class: 'wpt__prefix mono' }, w.prefix), h('span', { class: 'wpt__name' }, w.name), h('span', { class: 'muted small' }, w.type)),
        w.lat != null
          ? h('div', { class: 'wpt__coord' },
            h('span', { class: 'mono' }, formatDMM({ lat: w.lat, lon: w.lon })),
            h('button', { type: 'button', class: 'button button--small', 'aria-label': `Copy coordinates of ${w.name}`, onclick: () => copyText(formatDMM({ lat: w.lat, lon: w.lon }), toast) }, icon(ICONS.copy, { size: 16 })),
            h('a', { class: 'button button--small', 'aria-label': `Show ${w.name} on the map`, href: `#/map?p=${w.lat.toFixed(6)},${w.lon.toFixed(6)}` }, icon(ICONS.pin, { size: 16 })))
          : h('p', { class: 'muted small' }, 'No coordinates'),
        w.note ? h('p', { class: 'wpt__note' }, w.note) : null)))) : null,

    d.attributes?.length ? h('section', { class: 'cache-section', 'aria-labelledby': 'h-gc-attr' },
      h('h2', { id: 'h-gc-attr' }, 'Attributes'),
      h('div', { class: 'chip-row' }, d.attributes.map((a) => h('span', { class: `info-chip${a.yes ? '' : ' info-chip--no'}` }, a.yes ? a.name : `No: ${a.name}`)))) : null,

    d.logs?.length ? h('section', { class: 'cache-section', 'aria-labelledby': 'h-gc-logs' },
      h('h2', { id: 'h-gc-logs' }, 'Logs'),
      h('ul', { class: 'log-list' }, [...d.logs].sort((a, b) => b.date.localeCompare(a.date)).map((l) => h('li', { class: `log${myLog(l) ? ' log--mine' : ''}` },
        h('div', { class: 'log__top' },
          h('span', { class: `log__type log__type--${logKind(l.type)}` }, l.type),
          h('span', { class: 'log__who' }, myLog(l) ? 'You' : l.finder),
          h('span', { class: 'muted small' }, l.date.slice(0, 10))),
        logText(l.text))))) : null,
  ].filter(Boolean));
}

function fact(label, value) {
  return h('div', { class: 'facts__row' }, h('dt', {}, label), h('dd', {}, value));
}

function logKind(type) {
  if (/found it|attended|webcam photo/i.test(type)) return 'found';
  if (/didn't find|did not find/i.test(type)) return 'dnf';
  if (/disable|archive|needs|maintenance/i.test(type)) return 'warn';
  return 'note';
}

function logText(text) {
  const t = String(text || '').trim();
  if (t.length <= 400) return h('p', { class: 'log__text' }, t);
  const p = h('p', { class: 'log__text' }, `${t.slice(0, 400).trimEnd()}…`);
  const more = h('button', { type: 'button', class: 'link-button', onclick: () => { p.textContent = t; more.remove(); } }, 'Show the whole log');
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

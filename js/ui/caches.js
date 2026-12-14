// Caches tab: the list of cache folders, one folder page, the formula workspace and backup.

import { listCaches, getCache, saveCache, deleteCache, newCache, exportBackup, importBackup, isMemoryOnly, isPersisted, isEmptyCache, hasImported } from '../lib/store.js';
import { computeFormula, readNotes, variablesIn, splitFormula } from '../lib/formula.js';
import { parseCoordinate, inverse, formatDistance } from '../lib/coords.js';
import { h, icon, ICONS, copyText, field, raw, emptyState, statusMark } from './dom.js';
import { rememberCache, forgetCaches } from './recent.js';
import { t as tr, tn } from '../i18n.js';

const TYPES = ['Traditional', 'Multi', 'Mystery', 'Letterbox', 'Wherigo', 'Earthcache', 'Virtual', 'Other'];
const STATUSES = [['in-progress', 'In progress'], ['solved', 'Solved'], ['found', 'Found']];
const STATUS_LABEL = Object.fromEntries(STATUSES);

let toast = () => {};
let filter = 'all';

export function initCaches(opts) {
  toast = opts.toast;
  document.getElementById('new-cache').addEventListener('click', async () => {
    const cache = await saveCache(newCache());
    location.hash = `#/caches/${cache.id}`;
  });
  // The pencil next to a folder's title opens its details (UI-06).
  document.getElementById('cache-edit').addEventListener('click', () => {
    const box = document.getElementById('folder-details');
    if (!box) return;
    box.open = true;
    detailsOpen = true;
    // While the section is still opening (F-039 M6) its fields cannot take focus yet: try again after.
    const input = box.querySelector('input');
    input?.focus();
    if (input && document.activeElement !== input) setTimeout(() => input.focus(), 260);
  });
  document.getElementById('backup-export').addEventListener('click', async () => {
    try {
      const text = await exportBackup();
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: `pocket-brain-backup-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      toast('Could not make the backup file.');
    }
  });
  document.getElementById('backup-import').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const r = await importBackup(await file.text());
      const parts = [];
      if (r.added) parts.push(tn('{n} added', '{n} added', r.added));
      if (r.replaced) parts.push(tn('{n} updated', '{n} updated', r.replaced));
      if (r.keptNewer) parts.push(tr('{n} kept because yours were newer', { n: r.keptNewer }));
      if (r.marks) parts.push(tn('{n} solved/found mark', '{n} solved/found marks', r.marks));
      toast(parts.length ? tr('Backup restored: {list}', { list: parts.join(', ') }) : 'The backup was empty');
    } catch (e) {
      toast(e.message || 'Could not read that file.');
    }
    renderList();
  });
}

// ---------- List ----------

export async function renderList() {
  const caches = await listCaches();
  const counts = { all: caches.length };
  for (const c of caches) counts[c.status] = (counts[c.status] || 0) + 1;
  const filters = document.getElementById('cache-filters');
  filters.hidden = !caches.length;
  filters.replaceChildren(...[['all', 'All'], ...STATUSES].map(([id, label]) => h('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(filter === id),
    onclick: () => { filter = id; renderList(); },
  }, id === 'all' ? `${tr('All')} ${counts.all}` : `${tr(label)}${counts[id] ? ` ${counts[id]}` : ''}`)));

  const shown = caches.filter((c) => filter === 'all' || c.status === filter);
  const list = document.getElementById('cache-list');
  // Empty states with the way on inside the box (UI-15): "New cache" moves into it.
  const newBtn = document.getElementById('new-cache');
  const actions = document.getElementById('caches-actions');
  if (!caches.length) {
    list.replaceChildren(emptyState({
      title: 'No folders yet',
      text: 'A folder keeps the values, notes and final of one multi or mystery.',
      actions: newBtn,
    }));
  } else if (!shown.length) {
    actions.append(newBtn);
    list.replaceChildren(emptyState({
      title: 'No caches with this status.',
      art: false,
      actions: h('button', { type: 'button', class: 'button', onclick: () => { filter = 'all'; renderList().then(() => document.querySelector('#cache-filters .chip')?.focus()); } }, 'Show all folders'),
    }));
  } else {
    actions.append(newBtn);
    list.replaceChildren(...shown.map((c) => h('a', { class: `cache-card cache-card--${c.status}`, href: `#/caches/${encodeURIComponent(c.id)}` },
      h('div', { class: 'cache-card__top' },
        h('span', { class: 'cache-card__code' }, raw([c.code || tr('No GC code'), c.type].filter(Boolean).join(' · '))),
        statusMark(c.status)),
      h('div', { class: 'cache-card__name' }, c.name ? raw(c.name) : 'Unnamed cache'),
      c.final ? h('div', { class: 'cache-card__final' }, raw(c.final)) : null)));
  }
  actions.hidden = !caches.length;
  const note = document.getElementById('storage-note');
  if (await isMemoryOnly()) {
    note.textContent = tr('This browser does not allow saving here – your caches are kept only until the app is closed. Save a backup file.');
  } else if (caches.length && !(await isPersisted())) {
    note.lastChild.textContent = tr(' Saved on this device · the browser may clear it if space runs low, so keep a backup file');
  }
}

// ---------- One cache ----------

let current = null;
let saveTimer = null;
let dirty = false;
let saving = Promise.resolve();
let photoUrls = [];
let mode = 'fill';
let importedCode = ''; // set when this folder's cache is also imported
let detailsOpen = false; // the folded "Cache details" (UI-06)
let finalDone = null; // UI-25: whether the final was complete when last drawn (null: not drawn yet)

const remember = (cache) => rememberCache({ kind: 'folder', id: cache.id, name: cache.name, code: cache.code, status: cache.status });

// The folder object stays the same while saving: IndexedDB stores a copy of it
// as it is when the save starts, so typing during a save is never lost.
function scheduleSave() {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushCache, 300);
}

/** Save now if there are unsaved edits. Never throws. */
export function flushCache() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!dirty || !current) return saving;
  dirty = false;
  const cache = current;
  saving = saving.then(() => saveCache(cache)).catch(() => {
    dirty = true;
    toast('Could not save this folder on the device. Save a backup file to be safe.');
  });
  return saving;
}

/** Leaving a folder: save it, or remove it if nothing was ever typed into it. */
async function leaveCurrent() {
  if (!current) return;
  const cache = current;
  if (isEmptyCache(cache)) {
    clearTimeout(saveTimer);
    dirty = false;
    await saving;
    try { await deleteCache(cache.id); } catch { /* keep it */ }
    forgetCaches((e) => e.kind === 'folder' && e.id === cache.id);
  } else {
    await flushCache();
    remember(cache);
  }
  current = null;
}

export async function leaveCache() {
  await leaveCurrent();
}

export async function showCache(id) {
  if (current && current.id !== id) await leaveCurrent();
  else await flushCache();
  const cache = await getCache(id);
  if (!cache) return false;
  current = cache;
  // A folder made from an imported listing opens with the listing text ready to read.
  mode = !(cache.formula || '').trim() && (cache.pasteText || '').trim() ? 'paste' : 'fill';
  importedCode = /^GC[0-9A-Z]+$/.test(cache.code) && (await hasImported(cache.code)) ? cache.code : '';
  // The cache details are folded away (UI-06), open from the start only in a new, empty folder.
  detailsOpen = isEmptyCache(cache);
  finalDone = null;
  renderCache();
  if (!isEmptyCache(cache)) remember(cache);
  return true;
}

/** Re-render the page and put keyboard focus back on the same control. */
function rerender() {
  const key = document.activeElement?.dataset?.key;
  renderCache();
  if (key) {
    const el = document.querySelector(`#cache-page [data-key="${key}"]`);
    if (el && !el.disabled) el.focus(); else document.getElementById('h-cache')?.focus();
  }
}

function updateTitle() {
  document.getElementById('h-cache').textContent = current.name || current.code || tr('New cache');
  // One short line under the title (UI-06): code, type and status; the pencil opens the details.
  document.getElementById('cache-sub').textContent = [current.code, current.type, STATUS_LABEL[current.status] ? tr(STATUS_LABEL[current.status]) : ''].filter(Boolean).join(' · ');
}

function input(value, attrs, onInput) {
  const el = h('input', { class: 'input', type: 'text', ...attrs });
  el.value = value || '';
  el.addEventListener('input', () => onInput(el.value));
  return el;
}

function renderCache() {
  const page = document.getElementById('cache-page');
  photoUrls.forEach((u) => URL.revokeObjectURL(u));
  photoUrls = [];
  updateTitle();

  const typeSelect = h('select', { class: 'select' }, TYPES.map((t) => h('option', { value: t }, t)));
  typeSelect.value = current.type || 'Mystery';
  typeSelect.addEventListener('change', () => { current.type = typeSelect.value; updateTitle(); scheduleSave(); refreshResult(); });

  const statusBar = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Status' }, STATUSES.map(([id, label]) => h('button', {
    type: 'button', 'aria-pressed': String(current.status === id),
    onclick: (e) => {
      current.status = id;
      for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      updateTitle();
      scheduleSave();
    },
  }, label)));

  // The folder's own details: filled in once, so folded away below the work (UI-06).
  const details = h('details', { class: 'folder-details', id: 'folder-details' },
    h('summary', {}, h('span', {}, 'Cache details'), h('span', { class: 'folder-details__chev', 'aria-hidden': 'true' })),
    h('div', { class: 'folder-details__body' },
      h('div', { class: 'grid-2' },
        field('GC code', input(current.code, { class: 'input input--mono', placeholder: 'GC…', autocapitalize: 'characters', spellcheck: 'false' }, (v) => { current.code = v.trim().toUpperCase(); updateTitle(); scheduleSave(); })),
        field('Type', typeSelect)),
      field('Name', input(current.name, { placeholder: 'e.g. The Old Mill' }, (v) => { current.name = v; updateTitle(); scheduleSave(); })),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Status'), statusBar),
      field('Listed coordinates', input(current.listed, { class: 'input input--mono', placeholder: 'N 59° 51.000 E 017° 38.000', spellcheck: 'false', autocapitalize: 'off' }, (v) => { current.listed = v; scheduleSave(); refreshResult(); }),
        'The coordinates on the cache page. Used to check that the final looks plausible.')));
  details.open = detailsOpen;
  details.addEventListener('toggle', () => { detailsOpen = details.open; });

  page.replaceChildren(...[
    h('section', { class: 'cache-section cache-section--first', 'aria-labelledby': 'h-formula' },
      h('h2', { id: 'h-formula' }, 'Final formula'),
      h('div', { class: 'segmented', role: 'group', 'aria-label': 'Input mode' },
        h('button', { type: 'button', 'aria-pressed': String(mode === 'fill'), dataset: { key: 'mode-fill' }, onclick: () => { mode = 'fill'; rerender(); } }, 'Fill in'),
        h('button', { type: 'button', 'aria-pressed': String(mode === 'paste'), dataset: { key: 'mode-paste' }, onclick: () => { mode = 'paste'; rerender(); } }, 'Paste text')),
      h('div', { id: 'formula-area' })),
    h('div', { id: 'final-area', 'aria-live': 'polite' }),
    h('section', { class: 'cache-section', 'aria-labelledby': 'h-notes' },
      h('h2', { id: 'h-notes' }, 'Notes'),
      (() => {
        const t = h('textarea', { class: 'textarea', rows: 4, placeholder: 'Anything you want to remember', 'aria-labelledby': 'h-notes' });
        t.value = current.notes || '';
        t.addEventListener('input', () => { current.notes = t.value; scheduleSave(); });
        return t;
      })()),
    h('section', { class: 'cache-section', 'aria-labelledby': 'h-photos' },
      h('h2', { id: 'h-photos' }, 'Photos'),
      h('div', { class: 'photos', id: 'photos' }),
      h('div', { class: 'button-row' },
        h('label', { class: 'button', for: 'photo-input' }, icon(ICONS.camera, { size: 18 }), 'Add photo'),
        (() => {
          const fileInput = h('input', { type: 'file', id: 'photo-input', accept: 'image/*', class: 'visually-hidden' });
          fileInput.addEventListener('change', async () => {
            const file = fileInput.files[0];
            fileInput.value = '';
            if (!file) return;
            try {
              const blob = await shrinkImage(file);
              current.photos = [...(current.photos || []), { id: `p${Date.now()}`, blob, type: blob.type, takenAt: Date.now() }];
              renderPhotos();
              scheduleSave();
            } catch {
              toast('Could not read that picture.');
            }
          });
          return fileInput;
        })())),
    /^GC[0-9A-Z]+$/.test(current.code) ? h('p', { class: 'small folder-links' },
      importedCode === current.code ? h('a', { class: 'textlink', href: `#/gc/${encodeURIComponent(current.code)}` }, 'Open the imported listing') : null,
      h('a', { class: 'extlink', href: `https://coord.info/${current.code}`, target: '_blank', rel: 'noopener' }, 'Open the cache page on geocaching.com')) : null,
    details,
    h('div', { class: 'danger-zone' }, deleteButton()),
  ].filter(Boolean)); // null parts must not show as the word "null" (UI-01)
  renderFormulaArea();
  renderPhotos();
  refreshResult();
}

function deleteButton() {
  const btn = h('button', {
    type: 'button', class: 'button button--danger',
    onclick: async () => {
      if (btn.dataset.armed !== 'yes') {
        btn.dataset.armed = 'yes';
        btn.textContent = tr('Tap again to delete this folder');
        setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = ''; btn.replaceChildren(icon(ICONS.trash, { size: 18 }), tr('Delete this folder')); } }, 4000);
        return;
      }
      clearTimeout(saveTimer);
      dirty = false;
      await saving;
      try {
        await deleteCache(current.id);
      } catch {
        toast('Could not delete the folder.');
        return;
      }
      const gone = current.id;
      forgetCaches((e) => e.kind === 'folder' && e.id === gone);
      current = null;
      toast('Folder deleted');
      location.hash = '#/caches';
    },
  }, icon(ICONS.trash, { size: 18 }), 'Delete this folder');
  return btn;
}

// ---------- Formula workspace ----------

function formulaVariables() {
  let vars = [];
  try {
    const parts = splitFormula(current.formula || '');
    vars = [...new Set([...variablesIn(parts.lat), ...variablesIn(parts.lon)])];
  } catch { /* no formula yet */ }
  for (const v of current.values || []) if (!vars.includes(v.letter)) vars.push(v.letter);
  return vars;
}

function valueFor(letter) {
  let v = (current.values || []).find((x) => x.letter === letter);
  if (!v) {
    v = { letter, label: '', value: '', stage: '' };
    current.values = [...(current.values || []), v];
  }
  return v;
}

function renderFormulaArea() {
  const area = document.getElementById('formula-area');
  if (mode === 'paste') { renderPaste(area); return; }

  const formulaInput = h('textarea', {
    class: 'textarea textarea--mono textarea--formula', rows: 2, placeholder: 'N 59° 51.(A+B)(C)(D-2) E 017° 38.(E)(F)(A)', spellcheck: 'false', autocapitalize: 'characters',
  });
  formulaInput.value = current.formula || '';
  formulaInput.addEventListener('input', () => { current.formula = formulaInput.value.replace(/\s*\n\s*/g, ' '); scheduleSave(); renderValues(); refreshResult(); });

  area.replaceChildren(
    field('Formula', formulaInput, 'Letters are values. Put sums in brackets: (A+B) or [A+B].'),
    h('div', { id: 'values' }),
    h('div', { class: 'button-row' },
      h('button', {
        type: 'button', class: 'button button--small',
        onclick: () => {
          const stages = current.stages || [];
          current.stages = [...stages, { id: `s${Date.now()}`, name: tr('Stage {n}', { n: stages.length + 1 }) }];
          scheduleSave();
          renderValues();
        },
      }, icon(ICONS.plus, { size: 16 }), 'Add stage'),
      h('button', {
        type: 'button', class: 'button button--small',
        onclick: () => {
          const used = formulaVariables();
          const letter = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !used.includes(l));
          if (!letter) return;
          valueFor(letter);
          scheduleSave();
          renderValues();
        },
      }, icon(ICONS.plus, { size: 16 }), 'Add value')),
  );
  renderValues();
}

function renderValues() {
  const box = document.getElementById('values');
  if (!box) return;
  const vars = formulaVariables();
  if (!vars.length) {
    box.replaceChildren(h('p', { class: 'muted small', style: 'margin-top:10px' }, 'Values show up here when the formula has letters in it.'));
    return;
  }
  // Rows that were not there before slide in (F-039 M8); the first drawing does not move.
  const before = new Set([...box.querySelectorAll('[data-key]')].map((el) => el.dataset.key));
  const stages = current.stages || [];
  const groups = [{ id: '', name: stages.length ? 'Not in a stage' : '' }, ...stages];
  const byStage = (stageId) => vars.filter((l) => (valueFor(l).stage || '') === stageId || (stageId === '' && !stages.some((s) => s.id === valueFor(l).stage)));

  box.replaceChildren(...groups.map((g) => {
    const letters = byStage(g.id);
    if (g.id === '' && !letters.length && stages.length) return null;
    const head = g.id
      ? h('div', { class: 'stage__head' },
        (() => {
          const nameInput = h('input', { class: 'input', type: 'text', 'aria-label': 'Stage name' });
          nameInput.value = g.name;
          nameInput.addEventListener('input', () => { g.name = nameInput.value; scheduleSave(); });
          return nameInput;
        })(),
        h('button', {
          type: 'button', class: 'icon-button', 'aria-label': tr('Remove {name}', { name: g.name }),
          onclick: () => {
            current.stages = stages.filter((s) => s.id !== g.id);
            for (const v of current.values || []) if (v.stage === g.id) v.stage = '';
            scheduleSave(); renderValues();
          },
        }, icon(ICONS.trash, { size: 18 })))
      : g.name ? h('div', { class: 'stage__head' }, h('span', { class: 'stage__name muted' }, g.name)) : null;
    return h('div', { class: 'stage', dataset: { key: `s:${g.id}` } }, head, letters.map((letter) => valueRow(letter, stages)));
  }).filter(Boolean));
  if (before.size) for (const el of box.querySelectorAll('[data-key]')) if (!before.has(el.dataset.key)) el.classList.add('row-in');
}

function valueRow(letter, stages) {
  const v = valueFor(letter);
  const label = h('input', { class: 'input', type: 'text', placeholder: 'What it is', 'aria-label': tr('What {letter} is', { letter }) });
  label.value = v.label || '';
  label.addEventListener('input', () => { v.label = label.value; scheduleSave(); });
  const value = h('input', { class: 'input value-row__value', type: 'text', inputmode: 'numeric', placeholder: '?', 'aria-label': tr('Value of {letter}', { letter }) });
  value.value = v.value ?? '';
  const row = h('div', { class: `value-row${v.value === '' ? ' value-row--missing' : ''}`, dataset: { key: `v:${letter}` } },
    h('span', { class: 'value-row__letter', 'aria-hidden': 'true' }, letter), label, value);
  value.addEventListener('input', () => {
    v.value = value.value.trim();
    row.classList.toggle('value-row--missing', v.value === '');
    scheduleSave();
    refreshResult();
  });
  if (stages.length) {
    const sel = h('select', { class: 'select value-row__stage', 'aria-label': tr('Stage for {letter}', { letter }) },
      h('option', { value: '' }, 'No stage'), stages.map((s) => h('option', { value: s.id }, raw(s.name))));
    sel.value = stages.some((s) => s.id === v.stage) ? v.stage : '';
    sel.addEventListener('change', () => { v.stage = sel.value; scheduleSave(); renderValues(); });
    row.append(sel);
  }
  return row;
}

const confirmReplace = { armed: false };

function renderPaste(area) {
  const text = h('textarea', { class: 'textarea', rows: 6, placeholder: 'Paste or type your notes, e.g.\nFinal: N 59° 5A.BCD E 017° 3E.(A+C)(D-1)0\nA = 4, B: 1, C is 3', 'aria-label': 'Your notes', spellcheck: 'false' });
  text.value = current.pasteText || '';
  const preview = h('div', { 'aria-live': 'polite' });
  const update = () => {
    current.pasteText = text.value;
    scheduleSave();
    const read = readNotes(text.value);
    if (!text.value.trim()) { preview.replaceChildren(); return; }
    const parts = [];
    let at = 0;
    for (const f of read.found) {
      if (f.start < at) continue;
      parts.push(raw(text.value.slice(at, f.start)), h('mark', { class: f.kind === 'formula' ? 'mark-formula' : 'mark-value' }, raw(text.value.slice(f.start, f.end))));
      at = f.end;
    }
    parts.push(raw(text.value.slice(at)));
    const values = Object.entries(read.values);
    preview.replaceChildren(
      h('div', { class: 'notes-preview' }, parts),
      h('p', { class: 'small', style: 'margin-top:10px' }, read.formula ? 'Formula found.' : 'No formula found yet – it should start with N or S.',
        values.length ? ` ${tn('{n} value found.', '{n} values found.', values.length)}` : ''),
      values.length ? h('div', { class: 'found-chips' }, values.map(([k, val]) => h('span', { class: 'found-chip' }, raw(`${k} = ${val}`)))) : '',
      h('div', { class: 'button-row' }, h('button', {
        type: 'button', class: 'button button--primary', disabled: !read.formula && !values.length, dataset: { key: 'use-these' },
        onclick: () => {
          const replacing = (read.formula && current.formula && current.formula !== read.formula)
            || values.some(([k, val]) => (current.values || []).some((v) => v.letter === k && v.value && v.value !== val));
          if (replacing && !confirmReplace.armed) {
            confirmReplace.armed = true;
            toast('This replaces your formula or values. Tap "Use these" again to go ahead.');
            setTimeout(() => { confirmReplace.armed = false; }, 5000);
            return;
          }
          confirmReplace.armed = false;
          if (read.formula) current.formula = read.formula;
          for (const [k, val] of values) valueFor(k).value = val;
          scheduleSave();
          mode = 'fill';
          rerender();
          document.querySelector('[data-key="mode-fill"]')?.focus();
          toast('Formula and values added');
        },
      }, 'Use these')),
    );
  };
  text.addEventListener('input', update);
  area.replaceChildren(h('div', { class: 'field' }, text), preview);
  update();
}

// ---------- Result ----------

function currentValues() {
  return Object.fromEntries((current.values || []).filter((v) => v.value !== '').map((v) => [v.letter, v.value]));
}

function refreshResult() {
  const area = document.getElementById('final-area');
  if (!area || !current) return;
  try {
    drawResult(area);
  } catch {
    finalDone = false;
    area.replaceChildren(h('div', { class: 'final-card final-card--pending' }, h('p', { class: 'warning' }, 'The formula could not be worked out. Check the brackets and signs.')));
  }
}

function drawResult(area) {
  if (!(current.formula || '').trim()) { area.replaceChildren(); finalDone = false; return; }
  const r = computeFormula(current.formula, currentValues());
  if (!r.ok || r.invalid) finalDone = false;
  const listed = parseCoordinate(current.listed);

  if (r.error && !r.missing?.length) {
    area.replaceChildren(h('div', { class: 'final-card final-card--pending' }, h('p', { class: 'warning' }, r.error)));
    return;
  }
  if (!r.ok) {
    const cand = r.candidates || [];
    area.replaceChildren(h('div', { class: 'final-card final-card--pending' },
      h('span', { class: 'label' }, 'Final coordinate'),
      h('p', { style: 'margin-top:4px' }, tr('Missing: {list}.', { list: r.missing.join(', ') }),
        cand.length ? ` ${tn('{n} possible point.', '{n} possible points.', cand.length)}` : r.missing.length > 2 ? ` ${tr('Fill in more values to see possible points.')}` : ''),
      cand.length ? h('details', {}, h('summary', {}, 'Show possible points'),
        h('ol', { class: 'candidates' }, cand.slice(0, 100).map((c) => h('li', {},
          raw(`${Object.entries(c.values).map(([k, v]) => `${k}=${v}`).join(' ')}: ${c.text}`),
          listed ? ` · ${formatDistance(inverse(listed, c.coordinate).distance)}` : '')))) : null));
    return;
  }
  if (r.invalid) {
    area.replaceChildren(h('div', { class: 'final-card final-card--pending' },
      h('span', { class: 'label' }, 'Final coordinate'),
      h('p', { class: 'final-card__coord' }, raw(r.raw)),
      r.warnings.map((w) => h('p', { class: 'warning small' }, w))));
    return;
  }

  const notes = [];
  if (listed) {
    const d = inverse(listed, r.coordinate).distance;
    const far = d > 3219 && /Mystery/.test(current.type);
    notes.push(h('div', { class: 'final-card__note' }, icon(far ? ICONS.info : ICONS.check, { size: 16, strokeWidth: 2.2 }),
      h('span', {}, far ? tr('{d} from the listed coordinates – a mystery final is normally within 2 miles (3.2 km), so check the values.', { d: formatDistance(d) }) : tr('{d} from the listed coordinates.', { d: formatDistance(d) }))));
  }
  for (const w of r.warnings) notes.push(h('div', { class: 'final-card__note' }, icon(ICONS.info, { size: 16, strokeWidth: 2.2 }), h('span', { class: 'warning' }, w)));
  const saved = current.final === r.text;
  // A stamp once every letter has a value (UI-25); pressed in when it has just been completed.
  const fresh = finalDone === false;
  finalDone = true;
  area.replaceChildren(h('div', { class: 'final-card final-card--done' },
    h('span', { class: `final-stamp${fresh ? ' final-stamp--new' : ''}`, 'aria-hidden': 'true' }, 'Final ✓'),
    h('span', { class: 'label' }, 'Final coordinate'),
    h('p', { class: 'final-card__coord' }, r.text.replace(/ ([EW] )/, '\n$1')),
    notes,
    r.steps.length ? h('details', {}, h('summary', {}, 'Show working'), h('ul', {}, r.steps.map((s) => h('li', {}, raw(s))))) : null,
    h('div', { class: 'button-row' },
      h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(r.text, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy'),
      h('a', { class: 'button button--small', href: `#/map?p=${r.coordinate.lat.toFixed(6)},${r.coordinate.lon.toFixed(6)}` }, icon(ICONS.pin, { size: 16 }), 'Show on map'),
      h('button', {
        type: 'button', class: 'button button--small', disabled: saved, dataset: { key: 'save-final' },
        onclick: () => {
          current.final = r.text;
          if (current.status === 'in-progress') current.status = 'solved';
          scheduleSave();
          rerender();
          toast('Saved as the final');
        },
      }, saved ? 'Saved as final' : 'Save as final'))));
}

// ---------- Photos ----------

function renderPhotos() {
  const box = document.getElementById('photos');
  if (!box) return;
  photoUrls.forEach((u) => URL.revokeObjectURL(u));
  photoUrls = [];
  box.replaceChildren(...(current.photos || []).map((p, i) => {
    const url = p.blob ? URL.createObjectURL(p.blob) : '';
    if (url) photoUrls.push(url);
    return h('div', { class: 'photo' },
      h('button', { type: 'button', class: 'photo__open', 'aria-label': tr('Show photo {n}', { n: i + 1 }), onclick: () => openViewer(url, i + 1) }, h('img', { src: url, alt: '' })),
      h('button', {
        type: 'button', 'aria-label': tr('Delete photo {n}', { n: i + 1 }),
        onclick: () => { current.photos = current.photos.filter((x) => x.id !== p.id); scheduleSave(); renderPhotos(); },
      }, icon(ICONS.trash, { size: 16 })));
  }));
}

/** Show a photo full screen inside the app. */
function openViewer(url, n) {
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); opener?.focus(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const opener = document.activeElement;
  const closeBtn = h('button', { type: 'button', class: 'button viewer__close', onclick: close }, 'Close');
  const overlay = h('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('Photo {n}', { n }), onclick: (e) => { if (e.target === overlay) close(); } },
    h('img', { src: url, alt: tr('Photo {n}', { n }) }), closeBtn);
  document.body.append(overlay);
  document.addEventListener('keydown', onKey);
  closeBtn.focus();
}

/** Scale a photo down to at most 1600 px and save it as JPEG to keep storage small. */
async function shrinkImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no blob'))), 'image/jpeg', 0.85));
}

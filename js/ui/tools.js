// Tools tab: groups, search, the tool pages and cheat sheets.

import { GROUPS, GROUP_SECTIONS, TOOLS, SHEETS, findTool, searchTools } from '../tools/registry.js';
import { getSettings } from '../settings.js';
import { h, icon, ICONS, copyText, field, raw, openSheet } from './dom.js';
import { t } from '../i18n.js';
import { renderQrMaker, renderLogSheet, renderSudoku } from './extras.js';
import { renderKeypad, renderSymbolText, renderSymbolSearch, renderSymbolSheet, renderSegmentPicker } from './symbols.js';
import { renderVisual, renderPad } from './visuals.js';
import { renderSubSolver } from './subsolve.js';
import { renderMedia } from './media.js';
import { solveText } from './solve.js';

/** Link to a tool with prefilled inputs: #/tools/caesar?text=…&shift=13 */
export function toolHref(id, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));
  const qs = q.toString();
  return `#/tools/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`;
}

let currentGroup = null;
let toastFn = () => {};

// ---------- Recently used (UI-09) ----------

const RECENT_KEY = 'pb.recentTools';
const RECENT_MAX = 5;

function recentTools() {
  try {
    const ids = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(ids) ? ids.map((id) => findTool(String(id))).filter(Boolean).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function rememberTool(id) {
  try {
    const ids = [id, ...recentTools().map((tool) => tool.id).filter((x) => x !== id)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(ids));
  } catch {
    // Private mode or full storage: the list is a convenience only.
  }
}

function renderRecent() {
  const tools = recentTools();
  const wrap = document.getElementById('tools-recent');
  // Hidden while a search or a group is shown (only the start view lists them).
  wrap.hidden = !tools.length || Boolean(currentGroup || document.getElementById('tool-search').value.trim());
  document.getElementById('tools-recent-row').replaceChildren(...tools.map((tool) => h('a', { class: 'chip chip--link', href: toolHref(tool.id) }, tool.title)));
}

/** The first sentence of a description, for lists (UI-09). The whole text is on the tool page. */
export function firstSentence(text) {
  const s = String(text || '');
  const re = /[.!?](?=\s+[A-ZÅÄÖ"'(“])/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const before = s.slice(0, m.index + 1);
    if (/(?:\be\.g|\bi\.e|\bt\.ex|\bbl\.a|\bd\.v\.s|\bca|\bnr|\betc)\.$/i.test(before)) continue;
    return before;
  }
  return s;
}

export function initTools({ toast }) {
  toastFn = toast;
  renderGroups();
  renderSheets(SHEETS);
  renderRecent();
  const search = document.getElementById('tool-search');
  search.addEventListener('input', () => applySearch(search.value));
  document.getElementById('tools-show-all').addEventListener('click', () => {
    currentGroup = null;
    search.value = '';
    if (location.hash.startsWith('#/tools?')) history.replaceState(history.state, '', '#/tools');
    applySearch('');
    document.getElementById('h-tools').focus?.();
  });
}

/** The Tools tab: "#/tools?group=numbers" opens a group (used by the Solve tab's suggestions, UI-13). */
export function showToolsTab(params) {
  const group = params.get('group');
  if (group && GROUPS.some((g) => g.id === group && !g.soon)) {
    currentGroup = group;
    document.getElementById('tool-search').value = '';
    applySearch('');
  }
  renderRecent();
}

function renderGroups() {
  const grid = document.getElementById('group-grid');
  grid.replaceChildren(...GROUPS.map((g) => h('button', {
    type: 'button', class: 'group', dataset: { group: g.id }, 'aria-disabled': g.soon ? 'true' : null,
    onclick: () => {
      if (g.soon) { toastFn(t('{group} tools: coming in a later version', { group: t(g.title) })); return; }
      currentGroup = g.id;
      document.getElementById('tool-search').value = '';
      applySearch('');
      document.getElementById('tools-list-title').focus?.();
    },
  },
  h('span', { class: 'group__title' }, h('span', { class: `group__glyph${g.accent ? ' group__glyph--accent' : ''}`, 'aria-hidden': 'true' }, g.glyph), g.title),
  h('span', { class: 'group__desc' }, g.desc))));
}

function renderSheets(sheets) {
  document.getElementById('cheat-row').replaceChildren(...sheets.map((s) => h('a', { class: 'chip chip--link', href: toolHref(s.id) }, s.title)));
  document.getElementById('cheat-title').hidden = sheets.length === 0;
}

/** One tool in a list: its name and the first sentence of its description. */
const toolRow = (tool) => h('li', {}, h('a', { class: 'tool-row', href: toolHref(tool.id) },
  h('span', { class: 'tool-row__main' },
    h('span', { class: 'tool-row__title' }, tool.title),
    tool.desc ? h('span', { class: 'tool-row__desc' }, raw(firstSentence(t(tool.desc)))) : null),
  h('span', { class: 'tool-row__chev', 'aria-hidden': 'true' })));

/** A group's tools under sub-headings (UI-09); long sections fold away. */
function groupSections(groupId) {
  const tools = TOOLS.filter((tool) => tool.group === groupId);
  const sections = GROUP_SECTIONS[groupId];
  if (!sections) return [h('ul', { class: 'tool-rows' }, tools.map(toolRow))];
  const used = new Set(sections.flatMap((sec) => sec.tools || []));
  return sections.map((sec) => {
    const list = sec.rest ? tools.filter((tool) => !used.has(tool.id)) : (sec.tools || []).map(findTool).filter(Boolean);
    if (!list.length) return null;
    const rows = h('ul', { class: 'tool-rows' }, list.map(toolRow));
    if (sec.collapsed) {
      return h('details', { class: 'tool-section tool-section--fold' },
        h('summary', {}, h('span', {}, t('{title} ({n})', { title: t(sec.title), n: list.length })), h('span', { class: 'tool-row__chev', 'aria-hidden': 'true' })),
        rows);
    }
    return h('section', { class: 'tool-section' }, h('h3', { class: 'tool-section__title' }, sec.title), rows);
  }).filter(Boolean);
}

// ---------- Search with no hit (UI-13): close matches ----------

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 3) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let before = prev;
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      // Two letters swapped ("ceasar") count as one edit.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], before[j - 2] + 1);
    }
    before = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** Tools whose words are spelt nearly like the query (typos, other spellings). */
function closeMatches(query) {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}=]+/u).filter((w) => w.length >= 3);
  if (!words.length) return [];
  const scored = [];
  for (const tool of [...TOOLS, ...SHEETS]) {
    const own = `${tool.title} ${tool.keywords || ''} ${t(tool.title)}`.toLowerCase().split(/[^\p{L}\p{N}=]+/u).filter((w) => w.length >= 3);
    let best = 9;
    for (const q of words) {
      for (const w of own) {
        const d = w.startsWith(q.slice(0, 4)) && q.length >= 4 ? 1 : distance(q, w);
        if (d < best) best = d;
      }
    }
    const limit = words.some((q) => q.length >= 7) ? 2 : 1;
    if (best <= limit) scored.push({ tool, best });
  }
  return scored.sort((a, b) => a.best - b.best).slice(0, 4).map((x) => x.tool);
}

function noHit(query) {
  const close = closeMatches(query);
  const tryInSolve = h('button', {
    type: 'button', class: 'chip',
    onclick: () => {
      solveText(query, toastFn);
      location.hash = '#/solve';
    },
  }, 'Try it in Solve');
  return [
    h('p', {}, h('strong', {}, t('No tool called “{q}”.', { q: query }))),
    h('p', { class: 'muted small' }, close.length ? 'Close matches:' : 'If it is a clue, the Brain tab tries every method at once.'),
    h('div', { class: 'chip-row' }, close.map((tool) => h('a', { class: 'chip chip--link', href: toolHref(tool.id) }, tool.title)), tryInSolve),
  ];
}

function applySearch(query) {
  const q = query.trim();
  const wrap = document.getElementById('tools-list-wrap');
  const groupsWrap = document.getElementById('tools-groups');
  const list = document.getElementById('tools-list');
  const none = document.getElementById('tools-none');
  let tools = [];
  let sheets = SHEETS;
  if (q) {
    ({ tools, sheets } = searchTools(q));
    currentGroup = null;
    document.getElementById('tools-list-title').textContent = t('Matching tools');
    list.replaceChildren(h('ul', { class: 'tool-rows' }, tools.map(toolRow)));
  } else if (currentGroup) {
    tools = TOOLS.filter((tool) => tool.group === currentGroup);
    document.getElementById('tools-list-title').textContent = t('{group} tools', { group: t(GROUPS.find((g) => g.id === currentGroup).title) });
    list.replaceChildren(...groupSections(currentGroup));
  }
  const showList = Boolean(q || currentGroup);
  wrap.hidden = !showList || tools.length === 0;
  groupsWrap.hidden = showList;
  document.getElementById('tools-recent').hidden = showList || !recentTools().length;
  renderSheets(sheets);
  const nothing = showList && tools.length === 0 && sheets.length === 0;
  // The live region stays in the page (a region that appears with its text is often not read out).
  none.replaceChildren(...(nothing ? noHit(q) : []));
  none.classList.toggle('is-empty', !nothing);
}

// ---------- One tool ----------

/**
 * The description (UI-10): at most two lines, and "More about this tool" opens the rest,
 * so the input is close to the top. The whole text is in the page for screen readers.
 */
let aboutObserver = null;
let aboutMeasure = null;

function showAbout(tool) {
  const desc = document.getElementById('tool-desc');
  const more = document.getElementById('tool-more');
  desc.textContent = t(tool.desc || '');
  desc.classList.add('is-short');
  more.setAttribute('aria-expanded', 'false');
  more.hidden = true;
  more.onclick = () => {
    const open = desc.classList.toggle('is-short') === false;
    more.setAttribute('aria-expanded', String(open));
    more.textContent = t(open ? 'Less about this tool' : 'More about this tool');
  };
  more.textContent = t('More about this tool');
  // The button only appears when the text is cut; measured again when the width changes.
  const measure = () => { if (desc.classList.contains('is-short')) more.hidden = desc.scrollHeight <= desc.clientHeight + 1; };
  requestAnimationFrame(measure);
  aboutObserver ??= new ResizeObserver(() => aboutMeasure?.());
  aboutMeasure = measure;
  aboutObserver.observe(desc);
}

/** Show the tool page for "#/tools/<id>?params". Returns false if the tool does not exist. */
export function showTool(id, params) {
  const tool = findTool(id);
  if (!tool) return false;
  const group = GROUPS.find((g) => g.id === tool.group);
  document.getElementById('h-tool').textContent = t(tool.title);
  // A result sent here from another tool (F-011): the back button returns to that tool.
  // The parameter is "_from" because "from" is a real input of some tools.
  const from = params.get(FROM) || '';
  const fromId = from.match(/^#\/tools\/([\w-]+)(?:\?|$)/);
  const fromTool = fromId ? findTool(fromId[1]) : null;
  const back = document.getElementById('tool-back');
  // Sent from a cache page (F-036): back goes to that cache.
  const fromCache = !fromTool && /^#\/gc\/[A-Z0-9]{3,12}$/.test(from);
  back.href = fromTool || fromCache ? from : '#/tools';
  back.setAttribute('aria-label', fromTool ? t('Back to {tool}', { tool: t(fromTool.title) }) : fromCache ? t('Back to the cache') : t('Back to tools'));
  const groupText = t(tool.table || tool.symbolSheet ? 'Cheat sheet' : group ? group.title : '');
  document.getElementById('tool-group').textContent = fromTool ? t('{group} · from {tool}', { group: groupText, tool: t(fromTool.title) })
    : fromCache ? t('{group} · from the cache', { group: groupText }) : groupText;
  showAbout(tool);
  rememberTool(tool.id);
  const form = document.getElementById('tool-form');
  const output = document.getElementById('tool-output');

  if (tool.table) {
    form.hidden = true;
    output.replaceChildren(renderOutput({ table: tool.table }));
    return true;
  }
  if (tool.symbolSheet) {
    form.hidden = true;
    output.replaceChildren(renderSymbolSheet((alphabetId) => toolHref(alphabetId, { [FROM]: toolHref(tool.id) })));
    return true;
  }
  form.hidden = false;
  form.onsubmit = (event) => event.preventDefault();
  // Extras (F-017): pages that draw themselves; the log sheet keeps its settings in the address.
  const extra = { qrcode: renderQrMaker, logsheet: renderLogSheet, sudoku: renderSudoku }[tool.custom];
  if (extra) {
    form.oninput = null;
    form.onchange = null;
    // The settings go into the address; a back link from another tool (F-011) stays in it.
    const onState = (values) => {
      if (!location.hash.startsWith(toolHref(tool.id))) return;
      history.replaceState(history.state, '', toolHref(tool.id, from ? { ...values, [FROM]: from } : values));
    };
    extra(form, output, { tool, params, toast: toastFn, onState });
    return true;
  }
  if (tool.custom === 'symbolsearch') {
    // Search by appearance (F-009): the chosen traits stay in the address, so Back returns to them.
    let tags = (params.get('tags') || '').split(',').filter(Boolean);
    const here = () => toolHref(tool.id, { tags: tags.join(',') });
    form.oninput = null;
    form.onchange = null;
    renderSymbolSearch(form, output, {
      tags,
      hrefFor: (alphabetId, letter) => toolHref(alphabetId, { text: letter, [FROM]: here() }),
      onState: (next) => { tags = next; history.replaceState(history.state, '', here()); },
    });
    return true;
  }
  if (tool.custom === 'subsolve') {
    // The substitution solver (F-016) runs in slices and draws its own page.
    form.oninput = null;
    form.onchange = null;
    renderSubSolver(form, output, { params, toast: toastFn, route: () => location.hash.startsWith(toolHref(tool.id)) });
    return true;
  }
  if (tool.media) {
    // Image and audio tools (F-015) draw their own pages.
    form.oninput = null;
    form.onchange = null;
    renderMedia(tool, form, output, { toast: toastFn, renderOutput });
    return true;
  }
  const controls = {};
  const defaultAlphabet = getSettings().languages.includes('sv') && !getSettings().languages.includes('en') ? 'sv' : 'en';
  form.replaceChildren(...tool.inputs.map((input) => {
    let control;
    const initial = params.get(input.id) ?? (input.id === 'alphabet' ? defaultAlphabet : input.default ?? '');
    if (input.type === 'select') {
      control = h('select', { class: 'select' }, input.options.map(([v, label]) => h('option', { value: v }, label)));
      control.value = initial;
      if (control.value !== initial) control.value = input.default ?? input.options[0][0];
    } else if (input.type === 'textarea') {
      control = h('textarea', { class: 'textarea textarea--mono', rows: 3, placeholder: input.placeholder || '', spellcheck: 'false', autocapitalize: 'off' });
      control.value = initial;
    } else {
      control = h('input', { class: 'input input--mono', type: 'text', placeholder: input.placeholder || '', inputmode: input.inputmode || null, spellcheck: 'false', autocapitalize: 'off' });
      control.value = initial;
    }
    controls[input.id] = control;
    return field(input.label, control);
  }));

  let shown = null; // the inputs the current result was made from
  const update = () => {
    const values = Object.fromEntries(Object.entries(controls).map(([k, c]) => [k, c.value]));
    // A text field's change event fires when it loses focus, e.g. when a result button is
    // tapped: redrawing then would remove the button mid-tap. Only redraw for new input.
    const key = JSON.stringify(values);
    if (key === shown) return;
    shown = key;
    let result;
    try {
      result = tool.run(values, { languages: getSettings().languages });
    } catch (e) {
      result = { error: 'Something went wrong with this input.' };
    }
    const chain = { tool, values, from: fromTool ? from : '' };
    output.replaceChildren(result ? renderOutput(result, chain) : h('p', { class: 'muted' }, 'The result shows up here as you type.'));
  };
  // A short pause before working, so heavy tools do not run on every key press.
  let timer;
  form.oninput = () => { clearTimeout(timer); timer = setTimeout(update, 150); };
  form.onchange = update;
  // Symbol alphabets (F-009): a keypad of symbols that writes into the text field.
  const refresh = () => { clearTimeout(timer); update(); };
  if (tool.pad === 'segments') form.append(renderSegmentPicker(controls.text, refresh));
  else if (tool.pad) form.append(renderPad(tool.pad, controls.text, refresh));
  if (tool.symbols) form.append(renderKeypad(tool.symbols, controls.text, refresh));
  update();
  return true;
}

/** "looks like English" next to the row that reads as real language (UI-16). */
const likelyBadge = (lang) => h('span', { class: 'likely-badge' }, { en: 'looks like English', sv: 'looks like Swedish' }[lang] || 'looks like real words');

function renderOutput(result, chain = null) {
  const box = h('div', { class: 'output' });
  if (result.error) {
    box.append(h('p', { class: 'output__error' }, result.error));
    return box;
  }
  let copyValue = '';
  if (result.visual) box.append(renderVisual(result.visual));
  if (result.text !== undefined) {
    box.append(h('p', { class: 'output__text' }, raw(result.text)));
    copyValue = result.text;
  }
  if (result.rows) {
    box.append(h('dl', { class: 'rows' }, result.rows.map(([k, v], i) => [h('div', { class: result.likely?.row === i ? 'rows__item is-likely' : 'rows__item' },
      h('dt', {}, k, result.likely?.row === i ? likelyBadge(result.likely.lang) : null), h('dd', {}, raw(v)))])));
    copyValue = result.rows.map(([k, v]) => `${t(k)}: ${v}`).join('\n');
  }
  if (result.table) {
    box.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, result.table.head.map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, result.table.rows.map((row, i) => {
        const likely = result.table.likely?.row === i;
        return h('tr', { class: likely ? 'is-likely' : null },
          row.map((c, j) => h('td', {}, raw(c), likely && j === row.length - 1 ? likelyBadge(result.table.likely.lang) : null)));
      })))));
    copyValue = result.table.rows.map((r) => r.join('\t')).join('\n');
  }
  if (result.symbols) box.append(renderSymbolText(result.symbols.alphabet, result.symbols.text));
  if (result.note) box.append(h('p', { class: 'muted small output__note' }, raw(result.note)));
  const actions = h('div', { class: 'output__actions' },
    copyValue ? h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(result.rows && !result.table ? result.rows[0][1] : copyValue, toastFn) }, icon(ICONS.copy, { size: 16 }), result.rows && !result.table ? 'Copy first line' : 'Copy') : null,
    result.point ? h('a', { class: 'button button--small', href: `#/map?p=${result.point.lat.toFixed(6)},${result.point.lon.toFixed(6)}` }, icon(ICONS.pin, { size: 16 }), 'Show on map') : null,
    result.points?.length ? h('a', { class: 'button button--small', href: `#/map?pts=${result.points.slice(0, 200).map((p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(';')}` }, icon(ICONS.pin, { size: 16 }), 'Show all on the map') : null,
    chain && chainValues(result).length ? h('button', { type: 'button', class: 'button button--small', onclick: () => openChain(result, chain) }, icon(ICONS.arrow, { size: 16 }), 'Send to a tool') : null);
  if (actions.childNodes.length) box.append(actions);
  return box;
}

// ---------- Chains (F-011): send a result into the next tool ----------

const MAX_FROM = 2000; // longer back links (long chains of long texts) are dropped
export const FROM = '_from'; // URL parameter with the previous tool; no tool input may use it

/** The values a result offers to send on: [{ label, value }]. */
export function chainValues(result) {
  const out = [];
  const add = (label, value) => {
    const v = String(value ?? '').trim();
    if (v && !out.some((o) => o.value === v)) out.push({ label, value: v });
  };
  if (result.text !== undefined) add(t('Result'), result.text);
  for (const [k, v] of result.rows || []) add(t(k), v);
  // Tables: every cell can be sent, the answer columns first (e.g. the text for each
  // Caesar shift, both Fibonacci and Lucas numbers), then the first column.
  const table = result.table;
  if (table) {
    const cols = table.head.map((_, i) => i);
    for (const i of [...cols.slice(1), 0]) {
      for (const row of table.rows) add(i === 0 ? t(table.head[0]) : `${t(table.head[i])} (${row[0]})`, row[i]);
    }
  }
  return out.slice(0, 80);
}

/** The input a sent value goes into: the tool's chainInput, else its first text field. */
function textInput(tool) {
  const texts = (tool.inputs || []).filter((i) => i.type === 'textarea' || i.type === 'text');
  return texts.find((i) => i.id === tool.chainInput) || texts[0] || null;
}

/** "Send to a tool" for a piece of text from elsewhere (F-036); back returns to `back`. */
export function sendTextToTool(text, back = '') {
  openChain({ text: String(text) }, { back });
}

function openChain(result, chain) {
  const values = chainValues(result);
  const tools = TOOLS.filter((tl) => textInput(tl));
  let chosen = values[0].value;

  const valueField = values.length > 1
    ? field('Value to send', h('select', { class: 'select', onchange: (e) => { chosen = values[Number(e.target.value)].value; } },
      values.map((v, i) => h('option', { value: String(i) }, raw(`${v.label}: ${v.value.length > 60 ? `${v.value.slice(0, 60)}…` : v.value}`)))))
    : h('p', { class: 'mono chain-value' }, raw(values[0].value.length > 200 ? `${values[0].value.slice(0, 200)}…` : values[0].value));
  const search = h('input', { class: 'input', type: 'search', placeholder: 'e.g. morse, numbers, caesar', spellcheck: 'false', autocapitalize: 'off' });
  const list = h('ul', { class: 'tool-list chain-list' });
  let sheet;
  const send = (tool) => {
    if (!chain.tool) { // from a cache page (F-036): the back link goes to that page
      sheet.close();
      location.hash = toolHref(tool.id, { [textInput(tool).id]: chosen, [FROM]: chain.back || '' });
      return;
    }
    // Keep what was typed in this tool, so going back shows it again.
    let here = toolHref(chain.tool.id, { ...chain.values, [FROM]: chain.from.length <= MAX_FROM ? chain.from : '' });
    history.replaceState(history.state, '', here);
    // A long chain drops the older steps from the back link rather than the whole link.
    if (here.length > MAX_FROM) here = toolHref(chain.tool.id, chain.values);
    sheet.close();
    location.hash = toolHref(tool.id, { [textInput(tool).id]: chosen, [FROM]: here.length <= MAX_FROM ? here : '' });
  };
  const renderList = () => {
    const q = search.value.trim();
    const shown = q ? searchTools(q).tools.filter((tl) => textInput(tl)) : tools;
    list.replaceChildren(...shown.map((tl) => h('li', {}, h('button', { type: 'button', class: 'tool-link', onclick: () => send(tl) },
      h('span', { class: 'tool-link__title' }, tl.title),
      h('span', { class: 'tool-link__desc' }, GROUPS.find((g) => g.id === tl.group)?.title || '')))));
    if (!shown.length) list.append(h('li', { class: 'muted' }, 'No tools match your search yet.'));
  };
  search.addEventListener('input', renderList);
  renderList();
  sheet = openSheet({ title: 'Send to a tool', content: [valueField, field('Find a tool', search), list] });
}

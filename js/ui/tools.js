// Tools tab: groups, search, the tool pages and cheat sheets.

import { GROUPS, TOOLS, SHEETS, findTool, searchTools } from '../tools/registry.js';
import { getSettings } from '../settings.js';
import { h, icon, ICONS, copyText, field, raw, openSheet } from './dom.js';
import { t } from '../i18n.js';
import { renderQrMaker, renderLogSheet, renderSudoku } from './extras.js';
import { renderKeypad, renderSymbolText, renderSymbolSearch, renderSymbolSheet, renderSegmentPicker } from './symbols.js';
import { renderVisual, renderPad } from './visuals.js';
import { renderSubSolver } from './subsolve.js';
import { renderMedia } from './media.js';

/** Link to a tool with prefilled inputs: #/tools/caesar?text=…&shift=13 */
export function toolHref(id, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));
  const qs = q.toString();
  return `#/tools/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`;
}

let currentGroup = null;
let toastFn = () => {};

export function initTools({ toast }) {
  toastFn = toast;
  renderGroups();
  renderSheets(SHEETS);
  const search = document.getElementById('tool-search');
  search.addEventListener('input', () => applySearch(search.value));
  document.getElementById('tools-show-all').addEventListener('click', () => {
    currentGroup = null;
    search.value = '';
    applySearch('');
  });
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

function applySearch(query) {
  const q = query.trim();
  const wrap = document.getElementById('tools-list-wrap');
  const groupsWrap = document.getElementById('tools-groups');
  const list = document.getElementById('tools-list');
  const none = document.getElementById('tools-none');
  let tools;
  let sheets = SHEETS;
  if (q) {
    ({ tools, sheets } = searchTools(q));
    currentGroup = null;
    document.getElementById('tools-list-title').textContent = t('Matching tools');
  } else if (currentGroup) {
    tools = TOOLS.filter((t) => t.group === currentGroup);
    document.getElementById('tools-list-title').textContent = t('{group} tools', { group: t(GROUPS.find((g) => g.id === currentGroup).title) });
  }
  const showList = Boolean(q || currentGroup);
  wrap.hidden = !showList;
  groupsWrap.hidden = showList;
  if (showList) {
    list.replaceChildren(...tools.map((t) => h('li', {}, h('a', { class: 'tool-link', href: toolHref(t.id) },
      h('span', { class: 'tool-link__title' }, t.title),
      h('span', { class: 'tool-link__desc' }, t.desc)))));
  }
  renderSheets(sheets);
  none.textContent = showList && tools.length === 0 && sheets.length === 0 ? t('No tools match your search yet.') : '';
}

// ---------- One tool ----------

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
  back.href = fromTool ? from : '#/tools';
  back.setAttribute('aria-label', fromTool ? t('Back to {tool}', { tool: t(fromTool.title) }) : t('Back to tools'));
  const groupText = t(tool.table || tool.symbolSheet ? 'Cheat sheet' : group ? group.title : '');
  document.getElementById('tool-group').textContent = fromTool ? t('{group} · from {tool}', { group: groupText, tool: t(fromTool.title) }) : groupText;
  document.getElementById('tool-desc').textContent = t(tool.desc || '');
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
    box.append(h('dl', { class: 'rows' }, result.rows.map(([k, v]) => [h('div', {}, h('dt', {}, k), h('dd', {}, raw(v)))])));
    copyValue = result.rows.map(([k, v]) => `${t(k)}: ${v}`).join('\n');
  }
  if (result.table) {
    box.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, result.table.head.map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, result.table.rows.map((row) => h('tr', {}, row.map((c) => h('td', {}, raw(c)))))))));
    copyValue = result.table.rows.map((r) => r.join('\t')).join('\n');
  }
  if (result.symbols) box.append(renderSymbolText(result.symbols.alphabet, result.symbols.text));
  if (result.note) box.append(h('p', { class: 'muted small output__note' }, raw(result.note)));
  const actions = h('div', { class: 'output__actions' },
    copyValue ? h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(result.rows ? result.rows[0][1] : copyValue, toastFn) }, icon(ICONS.copy, { size: 16 }), result.rows ? 'Copy first line' : 'Copy') : null,
    result.point ? h('a', { class: 'button button--small', href: `#/map?p=${result.point.lat.toFixed(6)},${result.point.lon.toFixed(6)}` }, icon(ICONS.pin, { size: 16 }), 'Show on map') : null,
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

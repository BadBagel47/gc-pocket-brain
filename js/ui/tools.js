// Tools tab: groups, search, the tool pages and cheat sheets.

import { GROUPS, TOOLS, SHEETS, findTool, searchTools } from '../tools/registry.js';
import { getSettings } from '../settings.js';
import { h, icon, ICONS, copyText, field, raw } from './dom.js';
import { t } from '../i18n.js';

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
  document.getElementById('tool-group').textContent = t(tool.table ? 'Cheat sheet' : group ? group.title : '');
  document.getElementById('tool-desc').textContent = t(tool.desc || '');
  const form = document.getElementById('tool-form');
  const output = document.getElementById('tool-output');

  if (tool.table) {
    form.hidden = true;
    output.replaceChildren(renderOutput({ table: tool.table }));
    return true;
  }
  form.hidden = false;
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
  form.onsubmit = (event) => event.preventDefault();

  const update = () => {
    const values = Object.fromEntries(Object.entries(controls).map(([k, c]) => [k, c.value]));
    let result;
    try {
      result = tool.run(values, { languages: getSettings().languages });
    } catch (e) {
      result = { error: 'Something went wrong with this input.' };
    }
    output.replaceChildren(result ? renderOutput(result) : h('p', { class: 'muted' }, 'The result shows up here as you type.'));
  };
  // A short pause before working, so heavy tools do not run on every key press.
  let timer;
  form.oninput = () => { clearTimeout(timer); timer = setTimeout(update, 150); };
  form.onchange = update;
  update();
  return true;
}

function renderOutput(result) {
  const box = h('div', { class: 'output' });
  if (result.error) {
    box.append(h('p', { class: 'output__error' }, result.error));
    return box;
  }
  let copyValue = '';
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
  const actions = h('div', { class: 'output__actions' },
    copyValue ? h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(result.rows ? result.rows[0][1] : copyValue, toastFn) }, icon(ICONS.copy, { size: 16 }), result.rows ? 'Copy first line' : 'Copy') : null,
    result.point ? h('a', { class: 'button button--small', href: `#/map?p=${result.point.lat.toFixed(6)},${result.point.lon.toFixed(6)}` }, icon(ICONS.pin, { size: 16 }), 'Show on map') : null);
  if (actions.childNodes.length) box.append(actions);
  return box;
}

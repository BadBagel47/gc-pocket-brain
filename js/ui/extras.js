// Tool pages for the extras (F-017): QR code generator, log sheet generator and
// sudoku solver. The logic lives in js/lib/qr.js, logsheet.js and sudoku.js.

import { encodeQR, qrPath, qrSvg } from '../lib/qr.js';
import { buildLogSheet, logSheetSvg, PAGES, MAX_NAME, MAX_OWNER } from '../lib/logsheet.js';
import { parseSudoku, solveSudoku, formatSudoku, findConflicts } from '../lib/sudoku.js';
import { gcCodeToId } from '../lib/gccode.js';
import { h, raw, field, icon, ICONS, copyText } from './dom.js';
import { t, getLang } from '../i18n.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
const DOWNLOAD = ['M12 4v11', 'M7 10l5 5 5-5', 'M5 20h14'];
const PRINT = ['M7 9V4h10v5', 'M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2', 'M7 14h10v6H7z'];

/** Save a Blob as a file. */
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** A form control for a registry input definition (text, textarea, select or checkbox). */
function control(input, initial) {
  let el;
  if (input.type === 'select') {
    el = h('select', { class: 'select' }, input.options.map(([v, label]) => h('option', { value: v }, label)));
    el.value = initial;
    if (el.value !== initial) el.value = input.default ?? input.options[0][0];
  } else if (input.type === 'textarea') {
    el = h('textarea', { class: 'textarea', rows: 3, placeholder: input.placeholder || '', spellcheck: 'false', autocapitalize: 'off' });
    el.value = initial;
  } else if (input.type === 'checkbox') {
    el = h('input', { type: 'checkbox', checked: initial === '1' });
  } else {
    el = h('input', { class: 'input', type: 'text', placeholder: input.placeholder || '', spellcheck: 'false', autocapitalize: 'off' });
    el.value = initial;
  }
  return el;
}
const valueOf = (el) => (el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value);

/** Controls for all inputs of a tool, from the address or the defaults. */
function controlsFor(tool, params, defaults = {}) {
  const controls = {};
  for (const input of tool.inputs) controls[input.id] = control(input, params.get(input.id) ?? defaults[input.id] ?? input.default ?? '');
  const fieldOf = (id) => {
    const input = tool.inputs.find((i) => i.id === id);
    if (input.type === 'checkbox') return h('label', { class: 'check check--top' }, controls[id], h('span', {}, input.label));
    return field(input.label, controls[id]);
  };
  return { controls, fieldOf, values: () => Object.fromEntries(Object.entries(controls).map(([k, c]) => [k, valueOf(c)])) };
}

/** Run fn a moment after the last change, so typing stays smooth. */
function debounce(fn, ms = 150) {
  let timer;
  const run = () => { clearTimeout(timer); timer = setTimeout(fn, ms); };
  run.now = () => { clearTimeout(timer); fn(); };
  return run;
}

// ---------- QR code generator ----------

const PNG_TARGET = 1024; // about this many pixels wide

export function renderQrMaker(form, output, { tool, params, toast }) {
  const { controls, fieldOf } = controlsFor(tool, params);
  controls.text.classList.add('textarea--mono');
  form.replaceChildren(fieldOf('text'), fieldOf('ecc'));

  let current = null;
  const update = () => {
    const text = controls.text.value;
    if (!text) {
      current = null;
      output.replaceChildren(h('p', { class: 'muted' }, 'The result shows up here as you type.'));
      return;
    }
    const r = encodeQR(text, { ecc: controls.ecc.value });
    if (r.error) {
      current = null;
      output.replaceChildren(h('div', { class: 'output' }, h('p', { class: 'output__error' },
        raw(t('Too long for a QR code: {n} bytes, at most {max} with this error correction.', { n: r.bytes, max: r.max })))));
      return;
    }
    current = { ...r, text };
    const quiet = 4;
    const n = r.size + quiet * 2;
    const shown = text.length > 80 ? `${text.slice(0, 80)}…` : text;
    const svg = svgEl('svg', { viewBox: `0 0 ${n} ${n}`, class: 'qr-svg', role: 'img', 'shape-rendering': 'crispEdges', 'aria-label': t('QR code for: {text}', { text: shown }) });
    svg.append(svgEl('rect', { width: n, height: n, fill: '#ffffff' }), svgEl('path', { d: qrPath(r.modules, quiet), fill: '#000000' }));
    output.replaceChildren(h('div', { class: 'output' },
      h('div', { class: 'qr-box' }, svg),
      h('dl', { class: 'rows' },
        h('div', {}, h('dt', {}, 'Version'), h('dd', {}, raw(t('{v} ({n} × {n} modules)', { v: r.version, n: r.size })))),
        h('div', {}, h('dt', {}, 'Error correction'), h('dd', {}, tool.inputs[1].options.find(([v]) => v === r.ecc)[1])),
        h('div', {}, h('dt', {}, 'Size'), h('dd', {}, raw(r.bytes === 1 ? t('1 byte') : t('{n} bytes', { n: r.bytes }))))),
      h('div', { class: 'output__actions' },
        h('button', { type: 'button', class: 'button button--small', onclick: saveSvg }, icon(DOWNLOAD, { size: 16 }), 'Save as SVG'),
        h('button', { type: 'button', class: 'button button--small', onclick: savePng }, icon(DOWNLOAD, { size: 16 }), 'Save as PNG'))));
  };
  const saveSvg = () => {
    if (!current) return;
    download(new Blob([qrSvg(current.modules, { title: current.text.slice(0, 200) })], { type: 'image/svg+xml' }), 'qr-code.svg');
  };
  const savePng = () => {
    if (!current) return;
    const n = current.size + 8;
    const scale = Math.max(4, Math.round(PNG_TARGET / n));
    const canvas = h('canvas', { width: n * scale, height: n * scale });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000000';
    current.modules.forEach((row, y) => row.forEach((dark, x) => { if (dark) ctx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale); }));
    canvas.toBlob((blob) => (blob ? download(blob, 'qr-code.png') : toast('Could not make the picture.')), 'image/png');
  };
  const later = debounce(update);
  form.oninput = later;
  form.onchange = later.now;
  update();
}

// ---------- Log sheet generator ----------

let printCleanup = null;

/** The sheet for printing: a copy outside the app, shown only by the print stylesheet. */
function setPrintSheet(svg, page) {
  let area = document.getElementById('print-area');
  if (!area) {
    area = h('div', { id: 'print-area', class: 'print-area', 'aria-hidden': 'true' });
    document.body.append(area);
  }
  const copy = svg.cloneNode(true);
  copy.removeAttribute('id');
  copy.removeAttribute('class');
  copy.setAttribute('width', `${page.width}mm`);
  // A hair shorter than the page, so rounding never pushes it onto a second page.
  copy.setAttribute('height', `${page.height - 0.5}mm`);
  area.replaceChildren(copy);
  let style = document.getElementById('print-page-style');
  if (!style) {
    style = h('style', { id: 'print-page-style' });
    document.head.append(style);
  }
  style.textContent = `@page { size: ${page.width}mm ${page.height}mm; margin: 0; }`;
  document.body.classList.add('has-print-sheet');
  if (!printCleanup) {
    const onRoute = () => { if (!location.hash.startsWith('#/tools/logsheet')) printCleanup(); };
    printCleanup = () => {
      document.getElementById('print-area')?.remove();
      document.getElementById('print-page-style')?.remove();
      document.body.classList.remove('has-print-sheet');
      window.removeEventListener('hashchange', onRoute);
      printCleanup = null;
    };
    window.addEventListener('hashchange', onRoute);
  }
}

export function renderLogSheet(form, output, { tool, params, toast, onState }) {
  const { controls, fieldOf, values } = controlsFor(tool, params, { lang: getLang() });
  controls.code.classList.add('input--mono');
  controls.code.setAttribute('autocapitalize', 'characters');
  // Longer text would never fit on the sheet (and the name can come from a link).
  for (const [id, max] of [['name', MAX_NAME], ['owner', MAX_OWNER], ['code', 40]]) {
    controls[id].maxLength = max;
    if (controls[id].value.length > max) controls[id].value = [...controls[id].value].slice(0, max).join('');
  }
  form.replaceChildren(
    fieldOf('name'), fieldOf('code'), fieldOf('owner'), fieldOf('qr'),
    fieldOf('layout'),
    h('div', { class: 'grid-2 field' }, fieldOf('columns'), fieldOf('rows')),
    h('div', { class: 'grid-2 field' }, fieldOf('page'), fieldOf('lang')));

  const preview = h('div', { class: 'logsheet-preview' });
  const note = h('p', { class: 'muted small output__note' });
  const printBtn = h('button', { type: 'button', class: 'button button--primary' }, icon(PRINT, { size: 18 }), 'Print');
  const saveBtn = h('button', { type: 'button', class: 'button' }, icon(DOWNLOAD, { size: 18 }), 'Save as SVG');
  output.replaceChildren(h('div', { class: 'output' }, preview, h('div', { class: 'output__actions' }, printBtn, saveBtn), note,
    h('p', { class: 'muted small output__note' }, 'For the best result, print at 100 % size with the margins set to none.')));

  let sheet = null;
  let svg = null;
  const update = () => {
    const v = values();
    const code = v.code.trim().toUpperCase();
    const validCode = gcCodeToId(code) !== null;
    const qr = v.qr === '1' && validCode ? encodeQR(`https://coord.info/${code}`, { ecc: 'M' }).modules : null;
    sheet = buildLogSheet({ ...v, columns: Number(v.columns), rows: Number(v.rows), qr });
    svg = svgEl('svg', { viewBox: `0 0 ${sheet.width} ${sheet.height}`, class: 'logsheet-svg', role: 'img',
      'aria-label': t('Log sheet preview: {layout}, {page}', { layout: t(tool.inputs.find((i) => i.id === 'layout').options.find(([id]) => id === sheet.layout)[1]), page: PAGES[v.page]?.name || 'A4' }) });
    for (const item of sheet.items) {
      const el = svgEl(item.tag, item.attrs);
      if (item.text !== undefined) el.textContent = item.text;
      svg.append(el);
    }
    preview.replaceChildren(svg);
    const notes = [];
    if (v.qr === '1' && code && !validCode) notes.push(t('The QR code needs a valid GC code.'));
    if (Number(v.rows) > sheet.rows) notes.push(t('Only {n} rows fit on this page.', { n: sheet.rows }));
    note.textContent = notes.join(' ');
    note.hidden = !notes.length;
    setPrintSheet(svg, PAGES[v.page] || PAGES.a4);
    onState?.(v);
  };
  printBtn.onclick = () => {
    update();
    try { window.print(); } catch { toast('Printing is not available here.'); }
  };
  saveBtn.onclick = () => {
    if (!sheet) return;
    const code = values().code.trim().toUpperCase();
    const name = `log-sheet${/^GC[0-9A-Z]+$/.test(code) ? `-${code}` : ''}.svg`;
    download(new Blob([logSheetSvg(sheet, values().name.trim() || t('Log sheet'))], { type: 'image/svg+xml' }), name);
  };
  const later = debounce(update, 200);
  form.oninput = later;
  form.onchange = later.now;
  update();
}

// ---------- Sudoku solver ----------

const cellName = (i) => t('Row {r}, column {c}', { r: Math.floor(i / 9) + 1, c: (i % 9) + 1 });

export function renderSudoku(form, output, { tool, params, toast }) {
  const cells = new Array(81).fill(0);
  const inputs = [];
  let focusIndex = 0;
  const grid = h('div', { class: 'sudoku', role: 'group', 'aria-labelledby': 'sudoku-grid-label' });
  for (let i = 0; i < 81; i++) {
    const r = Math.floor(i / 9);
    const c = i % 9;
    const cls = ['sudoku__cell', c % 3 === 2 && c < 8 ? 'sudoku__cell--right' : '', r % 3 === 2 && r < 8 ? 'sudoku__cell--bottom' : ''].filter(Boolean).join(' ');
    const el = h('input', { class: cls, type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 2, tabindex: i === 0 ? '0' : '-1', dataset: { i: String(i) } });
    el.setAttribute('aria-label', cellName(i)); // already translated
    inputs.push(el);
  }
  grid.append(...inputs);
  const text = h('textarea', { class: 'textarea textarea--mono sudoku__text', rows: 3, placeholder: tool.inputs[0].placeholder, spellcheck: 'false', autocapitalize: 'off', 'aria-describedby': 'sudoku-text-hint' });
  const textHint = h('p', { class: 'muted small field__hint', id: 'sudoku-text-hint' });
  const solveBtn = h('button', { type: 'button', class: 'button button--primary', id: 'sudoku-solve' }, 'Solve');
  const clearBtn = h('button', { type: 'button', class: 'button' }, 'Clear the grid');
  form.replaceChildren(
    h('p', { class: 'label', id: 'sudoku-grid-label' }, 'Grid'),
    grid,
    h('p', { class: 'muted small field__hint' }, 'Type a digit to fill a cell and move on; 0, a dot or a space leaves it blank. The arrow keys move around.'),
    h('div', { class: 'field' }, h('label', { class: 'label', for: 'sudoku-text' }, 'Or type or paste all 81 digits'), text, textHint),
    h('div', { class: 'output__actions' }, solveBtn, clearBtn));
  text.id = 'sudoku-text';
  form.oninput = null;
  form.onchange = null;

  // Only the verdict is a live region; the solution table and buttons sit beside it.
  const status = h('div', { role: 'status' });
  const result = h('div', { class: 'sudoku-result' });
  output.replaceChildren(h('div', { class: 'output' }, status, result));

  const showPrompt = () => {
    const givens = cells.filter(Boolean).length;
    status.replaceChildren(h('p', { class: 'muted' }, givens ? raw(t('{n} digits given. Press Solve when the grid is ready.', { n: givens })) : 'Fill in the grid, then press Solve.'));
    result.replaceChildren();
  };
  const markConflicts = () => {
    const bad = new Set(findConflicts(cells).flatMap((cf) => cf.cells));
    inputs.forEach((el, i) => { if (bad.has(i)) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); });
  };
  const syncText = () => {
    text.value = cells.some(Boolean) ? formatSudoku(cells, '.') : '';
    textHint.textContent = '';
  };
  const setCell = (i, v) => {
    cells[i] = v;
    inputs[i].value = v ? String(v) : '';
  };
  const changed = () => {
    markConflicts();
    syncText();
    showPrompt();
  };
  const focusCell = (i) => {
    const k = Math.max(0, Math.min(80, i));
    inputs[focusIndex].tabIndex = -1;
    focusIndex = k;
    inputs[k].tabIndex = 0;
    inputs[k].focus();
    inputs[k].select?.();
  };

  grid.addEventListener('focusin', (e) => {
    const i = Number(e.target.dataset.i);
    if (Number.isInteger(i) && i !== focusIndex) { inputs[focusIndex].tabIndex = -1; focusIndex = i; e.target.tabIndex = 0; }
    e.target.select?.();
  });
  grid.addEventListener('input', (e) => {
    const i = Number(e.target.dataset.i);
    // The typed character itself (e.data); the value's last character is wrong when
    // the caret was not at the end. Pasted or autofilled text has no e.data.
    const typed = (typeof e.data === 'string' && e.data ? e.data : e.target.value).replace(/\s/g, ' ').slice(-1);
    if (/[1-9]/.test(typed)) { setCell(i, Number(typed)); changed(); if (i < 80) focusCell(i + 1); }
    else if (/[0. ]/.test(typed)) { setCell(i, 0); changed(); if (i < 80) focusCell(i + 1); }
    else { setCell(i, cells[i] && e.target.value ? cells[i] : 0); changed(); }
  });
  grid.addEventListener('keydown', (e) => {
    const i = Number(e.target.dataset.i);
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 };
    if (moves[e.key] !== undefined) {
      const next = i + moves[e.key];
      if (next >= 0 && next <= 80) focusCell(next);
      e.preventDefault();
    } else if (e.key === 'Home' || e.key === 'End') {
      focusCell(e.key === 'Home' ? i - (i % 9) : i - (i % 9) + 8);
      e.preventDefault();
    } else if (e.key === 'Backspace' && !cells[i] && i > 0) {
      focusCell(i - 1);
      setCell(i - 1, 0);
      changed();
      e.preventDefault();
    } else if (e.key === 'Enter') {
      solve();
      e.preventDefault();
    }
  });
  text.addEventListener('input', () => {
    const p = parseSudoku(text.value);
    if (p.cells) {
      p.cells.forEach((v, i) => setCell(i, v));
      markConflicts();
      textHint.textContent = '';
      showPrompt();
    } else {
      textHint.textContent = p.error === 'chars'
        ? t('Use only the digits 0–9 and dots.')
        : t('{n} of 81 digits.', { n: p.count });
    }
  });

  const solutionTable = (sol) => h('table', { class: 'sudoku-solution', 'aria-label': 'Solution' },
    h('tbody', {}, Array.from({ length: 9 }, (_, r) => h('tr', {}, Array.from({ length: 9 }, (_, c) => {
      const i = r * 9 + c;
      const cls = ['sudoku-solution__cell', cells[i] ? 'sudoku-solution__cell--given' : '', c % 3 === 2 && c < 8 ? 'sudoku__cell--right' : '', r % 3 === 2 && r < 8 ? 'sudoku__cell--bottom' : ''].filter(Boolean).join(' ');
      return h('td', { class: cls }, raw(String(sol[i])));
    })))));

  const UNIT_TEXT = { row: '{digit} appears more than once in row {n}.', column: '{digit} appears more than once in column {n}.', box: '{digit} appears more than once in box {n}.' };
  function solve() {
    const r = solveSudoku(cells);
    const parts = [];
    const extra = [];
    if (r.status === 'conflict') {
      parts.push(h('p', { class: 'output__error' }, 'No solution: the grid breaks the rules.'));
      extra.push(h('ul', { class: 'sudoku-problems' }, r.conflicts.map((cf) => h('li', {}, raw(t(UNIT_TEXT[cf.unit], { digit: cf.digit, n: cf.index + 1 }))))));
    } else if (r.status === 'none') {
      parts.push(h('p', { class: 'output__error' }, 'No solution: these digits cannot all be right. Check what you typed.'));
    } else if (r.status === 'gave-up') {
      parts.push(h('p', { class: 'output__error' }, 'This grid takes too long to work out. Check the digits you typed.'));
    } else {
      parts.push(h('p', { class: 'sudoku-verdict' }, r.status === 'unique' ? 'One solution.' : 'More than one solution – here is one of them. A real sudoku has only one, so check the digits you typed.'));
      extra.push(solutionTable(r.solution));
      const digits = r.solution.join('');
      extra.push(h('div', { class: 'output__actions' },
        h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(digits, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy the 81 digits')));
    }
    status.replaceChildren(...parts);
    result.replaceChildren(...extra);
  }
  solveBtn.onclick = solve;
  clearBtn.onclick = () => {
    for (let i = 0; i < 81; i++) setCell(i, 0);
    changed();
    focusCell(0);
  };

  const start = parseSudoku(params.get('text') || '');
  if (start.cells) {
    start.cells.forEach((v, i) => setCell(i, v));
    markConflicts();
    syncText();
    solve();
  } else {
    if (params.get('text')) { text.value = params.get('text'); text.dispatchEvent(new Event('input')); }
    showPrompt();
  }
}

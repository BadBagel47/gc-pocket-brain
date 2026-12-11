// Symbol alphabets (F-009): drawing symbols, the tap keypad, text shown in symbols,
// search by appearance and the cheat sheet.

import {
  ALPHABETS, TAGS, TAG_GROUPS, FLAG_COLOURS, getAlphabet, tokenize, appendSymbol, removeLast, findSymbols, tagCounts,
} from '../lib/symbols.js';
import { h, raw, icon } from './dom.js';
import { t, tn } from '../i18n.js';
import { SEGMENT_PATHS, SEGMENT_IDS, charsForSegments } from '../lib/symbolextra.js';

const NS = 'http://www.w3.org/2000/svg';
const GAP = 2.4; // width of the thin gap around limbs and bodies

/** Height in px of a symbol on a key; the width follows the alphabet's viewBox. */
const KEY_HEIGHT = { braille: 30, runes: 34, signalflags: 27, hexahue: 36, sevensegment: 40, semaphore: 44, dancingmen: 44, fingeralphabet: 46 };
const keyHeight = (alphabet) => KEY_HEIGHT[alphabet.id] || 30;

function svgEl(tag, attrs) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  return el;
}

function drawSteps(parent, steps, alphabet) {
  for (const step of steps) {
    const [kind] = step;
    if (kind === 's') parent.append(svgEl('path', { d: step[1], fill: 'none', stroke: 'currentColor', 'stroke-width': alphabet.stroke }));
    else if (kind === 'o') parent.append(svgEl('circle', { cx: step[1], cy: step[2], r: step[3], fill: 'none', stroke: 'currentColor', 'stroke-width': alphabet.stroke }));
    else if (kind === 'd') parent.append(svgEl('circle', { cx: step[1], cy: step[2], r: step[3], fill: 'currentColor' }));
    else if (kind === 'g') parent.append(svgEl('circle', { cx: step[1], cy: step[2], r: step[3], fill: 'none', stroke: 'currentColor', 'stroke-width': 0.8, class: 'sym-faint' }));
    else if (kind === 'f') parent.append(svgEl('path', { d: step[1], fill: 'currentColor' }));
    else if (kind === 'u') parent.append(svgEl('path', { d: step[1], fill: 'currentColor', class: 'sym-unlit' }));
    else if (kind === 'l') {
      parent.append(svgEl('path', { d: step[1], fill: 'none', class: 'sym-gap', 'stroke-width': step[2] + GAP }));
      parent.append(svgEl('path', { d: step[1], fill: 'none', stroke: 'currentColor', 'stroke-width': step[2] }));
    } else if (kind === 'b') {
      parent.append(svgEl('path', { d: step[1], fill: 'none', class: 'sym-gap', 'stroke-width': GAP }));
      parent.append(svgEl('path', { d: step[1], fill: 'currentColor' }));
    } else if (kind === 'h') parent.append(svgEl('path', { d: step[1], class: 'sym-hole' }));
    else if (kind === 'k') parent.append(svgEl('path', { d: step[1], fill: FLAG_COLOURS[step[2]] || step[2] }));
    else if (kind === 'e') parent.append(svgEl('path', { d: step[1], fill: 'none', stroke: 'currentColor', 'stroke-width': alphabet.stroke }));
    else if (kind === 'm') parent.append(svgEl('path', { d: step[1], fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3, 'stroke-dasharray': '2.2 1.8' }));
    else if (kind === 'G') {
      const g = svgEl('g', { transform: step[1] });
      drawSteps(g, step[2], alphabet);
      parent.append(g);
    }
  }
}

/** An <svg> of one symbol (decorative: the button or tile around it has the accessible name). */
export function symbolSvg(alphabet, symbol, height = keyHeight(alphabet)) {
  const [w, hh] = alphabet.box;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${w} ${hh}`, width: +(height * w / hh).toFixed(1), height, 'aria-hidden': 'true', focusable: 'false',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'sym',
  });
  drawSteps(svg, symbol.shape, alphabet);
  return svg;
}

/** "Pigpen: A" – the accessible name of a symbol. */
export function symbolName(alphabet, symbol) {
  return t('{alphabet}: {letter}', { alphabet: t(alphabet.name), letter: symbol.ch });
}

// ---------- The tap keypad ----------

/** Arrow keys move between the keys of a grid of buttons (one tab stop for the whole grid). */
function rovingGrid(grid) {
  const keys = () => [...grid.querySelectorAll('.symkey')];
  grid.addEventListener('keydown', (e) => {
    const list = keys();
    const i = list.indexOf(document.activeElement);
    if (i < 0) return;
    const cols = list.filter((k) => k.offsetTop === list[0].offsetTop).length || 1;
    let next = null;
    if (e.key === 'ArrowRight') next = i + 1;
    else if (e.key === 'ArrowLeft') next = i - 1;
    else if (e.key === 'ArrowDown') next = i + cols;
    else if (e.key === 'ArrowUp') next = i - cols;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    if (next === null) return;
    e.preventDefault();
    next = Math.max(0, Math.min(list.length - 1, next));
    list[i].tabIndex = -1;
    list[next].tabIndex = 0;
    list[next].focus();
  });
  grid.addEventListener('focusin', (e) => {
    if (!e.target.classList.contains('symkey')) return;
    for (const k of keys()) k.tabIndex = k === e.target ? 0 : -1;
  });
}

/**
 * The keypad for an alphabet, writing into a text control.
 * onChange() is called after every change of the text.
 */
export function renderKeypad(alphabetId, control, onChange) {
  const alphabet = getAlphabet(alphabetId);
  const set = (value) => { control.value = value; onChange(); };
  const grid = h('div', { class: `symkeys symkeys--${alphabet.id}`, role: 'group', 'aria-label': t('Symbols of {alphabet}', { alphabet: t(alphabet.name) }) },
    alphabet.symbols.map((symbol, i) => h('button', {
      type: 'button', class: 'symkey', tabindex: i === 0 ? '0' : '-1', dataset: { ch: symbol.ch },
      onclick: () => set(appendSymbol(control.value, symbol, alphabet)),
    }, symbolSvg(alphabet, symbol), h('span', { class: 'symkey__label', 'aria-hidden': 'true' }, raw(symbol.ch)))));
  // aria-label is set here (not through h()) so the letter is never translated.
  grid.querySelectorAll('.symkey').forEach((b, i) => b.setAttribute('aria-label', symbolName(alphabet, alphabet.symbols[i])));
  rovingGrid(grid);
  const edit = h('div', { class: 'symedit' },
    alphabet.numeric ? null : h('button', { type: 'button', class: 'button button--small', onclick: () => set(`${control.value} `) }, 'Space'),
    h('button', { type: 'button', class: 'button button--small', 'aria-label': 'Delete the last symbol', onclick: () => set(removeLast(control.value, alphabet)) },
      icon(['M9 5h11v14H9l-6-7z', 'M12.5 9.5l5 5M17.5 9.5l-5 5'], { size: 18 }), 'Delete'),
    h('button', { type: 'button', class: 'button button--small', onclick: () => set('') }, 'Clear'));
  return h('div', { class: 'symkeypad' },
    h('p', { class: 'label symkeypad__title' }, alphabet.numeric ? 'Tap the numbers you see' : 'Tap the symbols you see'),
    edit, grid);
}

// ---------- Text shown in symbols ----------

/** The text drawn in an alphabet's symbols; characters it does not have are shown as they are. */
export function renderSymbolText(alphabetId, text) {
  const alphabet = getAlphabet(alphabetId);
  const strip = h('div', { class: 'symstrip', 'aria-hidden': 'true' });
  let word = h('span', { class: 'symstrip__word' });
  const flush = () => { if (word.childNodes.length) strip.append(word); word = h('span', { class: 'symstrip__word' }); };
  for (const tok of tokenize(text, alphabet)) {
    if (tok.type === 'space') flush();
    else if (tok.type === 'break') { flush(); strip.append(h('span', { class: 'symstrip__break' })); }
    else if (tok.type === 'sym') word.append(h('span', { class: 'symstrip__sym' }, symbolSvg(alphabet, tok.sym)));
    else if (tok.type === 'stack') word.append(h('span', { class: 'symstrip__sym symstrip__stack' }, tok.syms.map((s) => symbolSvg(alphabet, s))));
    else word.append(h('span', { class: 'symstrip__other' }, raw(tok.raw)));
  }
  flush();
  return h('div', { class: 'symout' }, h('p', { class: 'label' }, 'In symbols'), strip);
}

// ---------- Search by appearance ----------

/**
 * The "Find a symbol by its look" tool: trait chips in the form, matches in the output.
 * hrefFor(alphabetId, letter) links a match to its alphabet's tool; onState(tags) keeps the choice in the address.
 */
export function renderSymbolSearch(form, output, { tags: initial = [], hrefFor, onState }) {
  const chosen = new Set(initial.filter((id) => TAGS.some((tg) => tg.id === id)));
  const chips = new Map();
  const groups = TAG_GROUPS.map((g) => {
    const row = h('div', { class: 'chip-row symtags' }, TAGS.filter((tg) => tg.group === g.id).map((tg) => {
      const chip = h('button', { type: 'button', class: 'chip symtag', 'aria-pressed': chosen.has(tg.id) ? 'true' : 'false', onclick: () => toggle(tg.id) }, tg.label);
      chips.set(tg.id, chip);
      return chip;
    }));
    if (g.more) {
      const open = TAGS.some((tg) => tg.group === g.id && chosen.has(tg.id));
      return h('details', { class: 'symgroup', open }, h('summary', { class: 'label' }, icon(['M9 6l6 6-6 6'], { size: 16 }), g.label), row);
    }
    return h('fieldset', { class: 'symgroup' }, h('legend', { class: 'label' }, g.label), row);
  });
  const clear = h('button', { type: 'button', class: 'link-button', onclick: () => { chosen.clear(); refresh(); } }, 'Clear the traits');
  // One lasting live region, so screen readers announce the count after each pick.
  const live = h('p', { class: 'visually-hidden', role: 'status' });
  // On a phone the matches are below the traits: one tap takes you there.
  const see = h('button', { type: 'button', class: 'button button--small', onclick: () => output.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) });
  form.replaceChildren(h('p', { class: 'muted small symsearch__help' }, 'Pick what you see in the symbol. Every trait you pick narrows the list.'), ...groups,
    h('div', { class: 'symsearch__foot' }, see, clear), live);

  function toggle(id) {
    if (chosen.has(id)) chosen.delete(id); else chosen.add(id);
    refresh();
  }

  function refresh() {
    const counts = tagCounts([...chosen]);
    for (const [id, chip] of chips) {
      chip.setAttribute('aria-pressed', chosen.has(id) ? 'true' : 'false');
      chip.classList.toggle('symtag--none', !chosen.has(id) && counts.get(id) === 0);
    }
    clear.hidden = chosen.size === 0;
    see.hidden = chosen.size === 0;
    onState?.([...chosen]);
    if (!chosen.size) {
      live.textContent = '';
      output.replaceChildren(h('div', { class: 'output' }, h('p', { class: 'muted' }, 'Matching symbols from all alphabets show up here.')));
      return;
    }
    const found = findSymbols([...chosen]);
    see.textContent = tn('See {n} match', 'See {n} matches', found.length);
    const box = h('div', { class: 'output symresults' });
    const countText = found.length
      ? tn('{n} symbol has these traits', '{n} symbols have these traits', found.length)
      : t('No symbol has all these traits. Try removing one.');
    live.textContent = countText;
    box.append(h('p', { class: 'symresults__count' }, countText));
    for (const alphabet of ALPHABETS) {
      const mine = found.filter((f) => f.alphabet === alphabet);
      if (!mine.length) continue;
      box.append(h('h3', { class: 'symresults__title' }, alphabet.name, h('span', { class: 'muted' }, raw(` · ${mine.length}`))));
      const grid = h('div', { class: `symkeys symkeys--${alphabet.id}` }, mine.map(({ symbol }) => {
        const a = h('a', { class: 'symkey', href: hrefFor(alphabet.id, symbol.ch) }, symbolSvg(alphabet, symbol), h('span', { class: 'symkey__label', 'aria-hidden': 'true' }, raw(symbol.ch)));
        a.setAttribute('aria-label', symbolName(alphabet, symbol));
        return a;
      }));
      box.append(grid);
    }
    output.replaceChildren(box);
  }
  refresh();
}

// ---------- Cheat sheet ----------

/** All alphabets with their symbols and letters, with buttons to jump to each one. */
export function renderSymbolSheet(hrefFor) {
  const sections = ALPHABETS.map((alphabet) => h('section', { class: 'symsheet__part', 'aria-labelledby': `symsheet-${alphabet.id}` },
    h('div', { class: 'symsheet__head' },
      h('h2', { id: `symsheet-${alphabet.id}`, tabindex: '-1' }, alphabet.name),
      h('a', { class: 'link-button', href: hrefFor(alphabet.id) }, 'Open the tool')),
    h('div', { class: `symkeys symkeys--sheet symkeys--${alphabet.id}`, role: 'list' }, alphabet.symbols.map((symbol) => {
      const tile = h('div', { class: 'symkey symkey--static', role: 'listitem' }, symbolSvg(alphabet, symbol), h('span', { class: 'symkey__label', 'aria-hidden': 'true' }, raw(symbol.ch)));
      tile.setAttribute('aria-label', symbolName(alphabet, symbol));
      return tile;
    }))));
  const jump = h('div', { class: 'chip-row symsheet__jump' }, ALPHABETS.map((alphabet) => h('button', {
    type: 'button', class: 'chip',
    onclick: () => { const head = document.getElementById(`symsheet-${alphabet.id}`); head.scrollIntoView({ block: 'start' }); head.focus({ preventScroll: true }); },
  }, alphabet.name)));
  return h('div', { class: 'symsheet' }, jump, ...sections);
}

// ---------- Seven-segment picker ----------

const SEGMENT_NAMES = { a: 'top', b: 'upper right', c: 'lower right', d: 'bottom', e: 'lower left', f: 'upper left', g: 'middle' };

/** A big display: tap the segments that are lit, see which character they make and add it to the text. */
export function renderSegmentPicker(control, onChange) {
  const lit = new Set();
  const svg = svgEl('svg', { viewBox: '-2 -2 24 38', width: 120, height: 190, class: 'segpick__svg', role: 'group', 'aria-label': t('Seven-segment display') });
  const status = h('p', { class: 'segpick__status', role: 'status' });
  const add = h('button', { type: 'button', class: 'button button--small', onclick: () => {
    const [ch] = charsForSegments(lit);
    if (!ch) return;
    control.value += ch;
    lit.clear();
    refresh();
    onChange();
  } });
  const reset = h('button', { type: 'button', class: 'button button--small', onclick: () => { lit.clear(); refresh(); } }, 'Reset the segments');
  const segs = [...SEGMENT_IDS].map((id) => {
    const g = svgEl('g', { class: 'segpick__seg', role: 'switch', tabindex: 0, 'aria-checked': 'false', 'aria-label': t('Segment {id} ({where})', { id, where: t(SEGMENT_NAMES[id]) }) });
    g.append(svgEl('path', { d: SEGMENT_PATHS[id], class: 'segpick__hit', fill: 'none', stroke: 'transparent', 'stroke-width': 7, 'stroke-linejoin': 'round' }));
    g.append(svgEl('path', { d: SEGMENT_PATHS[id], class: 'segpick__shape', fill: 'currentColor' }));
    const toggle = () => { if (lit.has(id)) lit.delete(id); else lit.add(id); refresh(); };
    g.addEventListener('click', toggle);
    g.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } });
    svg.append(g);
    return [id, g];
  });
  function refresh() {
    for (const [id, g] of segs) g.setAttribute('aria-checked', lit.has(id) ? 'true' : 'false');
    const chars = charsForSegments(lit);
    add.disabled = chars.length === 0;
    add.replaceChildren(chars.length ? t('Add {ch}', { ch: chars[0] }) : t('Add'));
    status.textContent = !lit.size ? t('Tap the segments that are lit.')
      : chars.length ? t('This shows {ch}.', { ch: chars.join(' ') }) : t('No character looks like this.');
  }
  refresh();
  return h('div', { class: 'symkeypad segpick' },
    h('p', { class: 'label symkeypad__title' }, 'Tap the segments that are lit'),
    h('div', { class: 'segpick__row' }, svg, h('div', { class: 'segpick__side' }, status, add, reset)));
}

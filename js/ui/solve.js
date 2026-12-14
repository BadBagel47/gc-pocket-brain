// Solve tab: runs the auto-solver and shows the results behind the spoiler guard.
// The best guess gets a big card; the others are short rows that open on a tap (UI-03).

import { solve } from '../lib/solver.js';
import { getSettings } from '../settings.js';
import { h, icon, ICONS, copyText, raw } from './dom.js';
import { t, tn, getLang } from '../i18n.js';
import { toolHref } from './tools.js';
import { findTool } from '../tools/registry.js';

let lastInput = '';
const SHOWN = 8; // results shown before "Show more"

// When nothing fits (UI-13): tools that often help with what the clue looks like.
const SUGGEST = {
  binary: { lead: 'It looks like binary. These tools often help:', tools: ['bases', 'ascii', 'bacon'], group: 'numbers', all: 'All number tools' },
  morse: { lead: 'It looks like Morse code. These tools often help:', tools: ['morse', 'sheet-morse', 'morseaudio'], group: 'symbols', all: 'All symbol tools' },
  hex: { lead: 'It looks like hexadecimal. These tools often help:', tools: ['bases', 'ascii'], group: 'numbers', all: 'All number tools' },
  numbers: { lead: 'It looks like numbers. These tools often help:', tools: ['a1z26', 'ascii', 'bases', 'roman'], group: 'numbers', all: 'All number tools' },
  roman: { lead: 'It looks like Roman numerals. These tools often help:', tools: ['roman', 'a1z26'], group: 'numbers', all: 'All number tools' },
  letters: { lead: 'It looks like letters. These tools often help:', tools: ['caesar', 'vigenere', 'subsolve', 'frequency'], group: 'text', all: 'All text tools' },
  mixed: { lead: 'It mixes letters and numbers. These tools often help:', tools: ['bases', 'a1z26', 'caesar', 'keyshift'], group: 'text', all: 'All text tools' },
  other: { lead: 'If it is made of symbols, these tools often help:', tools: ['symbolsearch', 'sheet-symbols', 'frequency'], group: 'symbols', all: 'All symbol tools' },
};

export function initSolve({ toast }) {
  const clue = document.getElementById('clue');
  const run = () => {
    if (!clue.value.trim()) {
      toast('Type or paste a clue first');
      clue.focus();
      return;
    }
    render(clue.value, toast);
  };

  document.getElementById('solve-btn').addEventListener('click', run);
  clue.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); run(); }
  });

  document.getElementById('paste-btn').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) { toast('The clipboard is empty'); return; }
      clue.value = clue.value.trim() ? `${clue.value.replace(/\s+$/, '')}\n${text}` : text;
      clue.focus();
      run();
    } catch {
      toast('Paste is blocked here. Long-press the box and choose Paste.');
      clue.focus();
    }
  });

  // Re-render when the spoiler setting changes elsewhere.
  document.addEventListener('settingschange', () => { if (lastInput) render(lastInput, toast); });
}

/** Fill the Solve box from elsewhere in the app and run it. */
export function solveText(text, toast) {
  const clue = document.getElementById('clue');
  clue.value = text;
  render(text, toast);
}

function render(input, toast) {
  lastInput = input;
  const settings = getSettings();
  const { description, results } = solve(input, { languages: settings.languages });
  // Language names are written in lower case inside a Swedish sentence ("Engelska + svenska").
  const names = settings.languages.map((l) => t(l === 'en' ? 'English' : 'Swedish'));
  const lower = (n) => (getLang() === 'sv' ? n.toLowerCase() : n);
  document.getElementById('solve-chips').replaceChildren(
    ...description.chips.map((c) => h('span', { class: 'info-chip' }, c)),
    // The decode languages are changed in Settings (UI-02, UI-20).
    // The accessible name starts with the visible text, so voice control can find it.
    (() => {
      const visible = t('Language: {langs}', { langs: names.map((n, i) => (i ? lower(n) : n)).join(' + ') });
      return h('a', { class: 'info-chip info-chip--link', href: '#/more', 'aria-label': `${visible}. ${t('Change in settings.')}` }, raw(visible));
    })());

  const box = document.getElementById('solve-results');
  if (!results.length) {
    box.replaceChildren(noResult(description.kinds));
    return;
  }
  const list = h('div', { class: 'result-rows' });
  const addRows = (from, to) => {
    for (let i = from; i < to; i += 1) list.append(resultRow(results[i], i, settings.spoilerGuard, toast));
  };
  addRows(1, Math.min(SHOWN, results.length));
  const rest = results.length - SHOWN;
  const more = rest > 0 ? h('button', {
    type: 'button', class: 'link-button result-more',
    onclick: () => {
      const first = list.children.length;
      addRows(SHOWN, results.length);
      more.remove();
      list.children[first]?.querySelector('.result-row__head')?.focus();
    },
  }, tn('Show {n} more', 'Show {n} more', rest)) : null;
  box.replaceChildren(...[resultCard(results[0], settings.spoilerGuard, toast), list.children.length ? list : null, more].filter(Boolean));
}

/** Help when no method fits (UI-13): tools for what the clue looks like and a link to the group. */
function noResult(kinds) {
  const kind = ['binary', 'morse', 'hex', 'numbers', 'roman', 'letters', 'mixed'].find((k) => kinds.includes(k)) || 'other';
  const s = SUGGEST[kind];
  const tools = s.tools.map(findTool).filter(Boolean);
  return h('div', { class: 'empty empty--help' },
    h('p', {}, h('strong', {}, 'Nothing fits on its own yet.')),
    h('p', { class: 'muted small' }, s.lead),
    h('div', { class: 'chip-row chip-row--center' }, tools.map((tool) => h('a', { class: 'chip chip--link', href: toolHref(tool.id, { text: lastInput.slice(0, 2000) }) }, tool.title))),
    h('p', {}, h('a', { class: 'textlink', href: `#/tools?group=${s.group}` }, s.all)));
}

function resultActions(result, toast) {
  return h('div', { class: 'result__actions' },
    h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(result.output, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy'),
    result.tool ? h('a', { class: 'button button--small', href: toolHref(result.tool.id, { text: lastInput, ...(result.tool.params || {}) }) }, 'Open in tool') : null,
    h('button', { type: 'button', class: 'button button--small', onclick: () => solveText(result.output, toast) }, 'Solve this again'));
}

const coordTag = (result) => (result.coordinate
  ? h('span', { class: 'tag' }, icon(ICONS.pin, { size: 12, strokeWidth: 2.2 }), 'Looks like a coordinate') : null);

/**
 * The answer area of a result: the answer itself, or (spoiler guard on) a blurred
 * preview with "Show", and "Just a hint" for the best guess.
 */
function answerArea(result, { guard, best, toast }) {
  const body = h('div', { class: 'result__body' });
  const showAnswer = (focus) => {
    // A tapped answer sharpens up instead of jumping in (UI-25).
    const out = h('p', { class: `result__output${focus ? ' reveal-in' : ''}`, tabindex: '-1' }, raw(result.output));
    body.replaceChildren(out, resultActions(result, toast));
    if (focus) out.focus();
  };
  if (!guard) {
    showAnswer(false);
    return body;
  }
  const actions = h('div', { class: 'result__actions' });
  if (best && result.hint) {
    const hintBtn = h('button', {
      type: 'button', class: 'button button--small button--dashed',
      onclick: () => {
        const hint = h('p', { class: 'hint-box reveal-in', tabindex: '-1' }, result.hint);
        hintBtn.replaceWith(hint);
        hint.focus();
      },
    }, 'Just a hint');
    actions.append(hintBtn);
  }
  actions.append(h('button', {
    type: 'button', class: 'button button--small result__show', 'aria-label': t('Show the answer from {name}', { name: t(result.name) }),
    onclick: () => showAnswer(true),
  }, icon(ICONS.eye, { size: 16 }), 'Show'));
  body.replaceChildren(
    h('p', { class: 'result__output spoiler__text', 'aria-hidden': 'true' }, raw(result.output.slice(0, 80))),
    actions);
  return body;
}

/** The best guess: a big card. */
function resultCard(result, guard, toast) {
  return h('article', { class: 'result result--best', 'aria-label': t('{name}, {pct} percent', { name: t(result.name), pct: result.percent }) },
    h('div', { class: 'result__head' },
      h('span', { class: 'result__rank', 'aria-hidden': 'true' }, '1'),
      h('span', { class: 'result__name' }, result.name),
      h('span', { class: 'result__pct' }, `${result.percent}%`)),
    h('div', { class: 'result__bar', 'aria-hidden': 'true' }, h('span', { style: `width:${result.percent}%` })),
    coordTag(result),
    answerArea(result, { guard, best: true, toast }));
}

/** The other guesses: a short row that opens on a tap. The answer stays hidden until "Show". */
function resultRow(result, index, guard, toast) {
  const id = `result-${index}-${Math.random().toString(36).slice(2, 7)}`;
  const panel = h('div', { class: 'result-row__panel', id, hidden: true });
  const head = h('button', {
    type: 'button', class: 'result-row__head', 'aria-expanded': 'false', 'aria-controls': id,
    onclick: () => {
      const open = head.getAttribute('aria-expanded') !== 'true';
      head.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
      if (open) panel.classList.add('open-in');
      if (open && !panel.childNodes.length) panel.append(...[coordTag(result), answerArea(result, { guard, best: false, toast })].filter(Boolean));
    },
  },
  h('span', { class: 'result__rank', 'aria-hidden': 'true' }, String(index + 1)),
  h('span', { class: 'result__name' }, result.name),
  result.coordinate ? h('span', { class: 'result-row__pin', title: 'Looks like a coordinate' }, icon(ICONS.pin, { size: 16, strokeWidth: 2.2 }), h('span', { class: 'visually-hidden' }, 'Looks like a coordinate')) : null,
  h('span', { class: 'result__pct' }, `${result.percent}%`),
  h('span', { class: 'result-row__chev', 'aria-hidden': 'true' }));
  return h('div', { class: 'result-row' }, head, panel);
}

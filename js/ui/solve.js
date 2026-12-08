// Solve tab: runs the auto-solver and shows the results behind the spoiler guard.

import { solve } from '../lib/solver.js';
import { getSettings } from '../settings.js';
import { h, icon, ICONS, copyText, raw } from './dom.js';
import { t, tn } from '../i18n.js';
import { toolHref } from './tools.js';

let lastInput = '';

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
  const chips = document.getElementById('solve-chips');
  chips.replaceChildren(...description.chips.map((c) => h('span', { class: 'info-chip' }, c)),
    h('span', { class: 'info-chip' }, t('Language: {langs}', { langs: settings.languages.map((l) => l.toUpperCase()).join(' + ') })));

  const box = document.getElementById('solve-results');
  if (!results.length) {
    box.replaceChildren(h('div', { class: 'empty' },
      h('p', {}, 'No method fits this clue yet.'),
      h('p', { class: 'muted small' }, 'Try the tools for this kind of clue, or ask Claude for help.')));
    return;
  }
  const shown = results.slice(0, 8);
  box.replaceChildren(
    ...shown.map((r, i) => resultCard(r, i, settings.spoilerGuard, toast)),
    results.length > shown.length ? h('p', { class: 'muted small' }, tn('{n} more method scored lower.', '{n} more methods scored lower.', results.length - shown.length)) : null,
  );
}

function resultCard(result, index, guard, toast) {
  const best = index === 0;
  const card = h('article', { class: `result${best ? ' result--best' : ''}`, 'aria-label': t('{name}, {pct} percent', { name: t(result.name), pct: result.percent }) });
  const body = h('div', { class: 'result__body' });

  const showAnswer = () => {
    body.replaceChildren(
      h('p', { class: 'result__output' }, raw(result.output)),
      h('div', { class: 'result__actions' },
        h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(result.output, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy'),
        result.tool ? h('a', { class: 'button button--small', href: toolHref(result.tool.id, { text: lastInput, ...(result.tool.params || {}) }) }, 'Open in tool') : null,
        h('button', { type: 'button', class: 'button button--small', onclick: () => solveText(result.output, toast) }, 'Solve this again')),
    );
  };

  const showHidden = () => {
    const reveal = h('button', { type: 'button', class: 'spoiler', 'aria-label': t('Show the answer from {name}', { name: t(result.name) }), onclick: showAnswer },
      h('span', { class: 'result__output spoiler__text', 'aria-hidden': 'true' }, raw(result.output.slice(0, 80))),
      h('span', { class: 'spoiler__label' }, h('span', {}, 'Tap to show')));
    const hintBtn = best && result.hint ? h('button', {
      type: 'button', class: 'button button--small',
      onclick: () => {
        hintBtn.replaceWith(h('p', { class: 'hint-box' }, result.hint));
      },
    }, 'Just a hint') : null;
    body.replaceChildren(reveal, hintBtn ? h('div', { class: 'result__actions' }, hintBtn) : null);
  };

  card.append(
    h('div', { class: 'result__head' },
      h('span', { class: 'result__rank', 'aria-hidden': 'true' }, String(index + 1)),
      h('span', { class: 'result__name' }, result.name),
      h('span', { class: 'result__pct' }, `${result.percent}%`)),
    h('div', { class: 'result__bar', 'aria-hidden': 'true' }, h('span', { style: `width:${result.percent}%` })),
    result.coordinate ? h('span', { class: 'tag' }, icon(ICONS.pin, { size: 12, strokeWidth: 2.2 }), 'Looks like a coordinate') : null,
    body,
  );
  if (guard) showHidden(); else showAnswer();
  return card;
}

// The substitution solver's tool page (F-016): runs the solver in short slices so
// the page stays responsive, shows the best key so far, and lets the user fix
// letters by hand and continue.

import { createSubstitutionSolver, keyToPairs } from '../lib/subsolver.js';
import { parseMapping } from '../lib/classic.js';
import { scoreText } from '../lib/language.js';
import { getAlphabet } from '../lib/alphabet.js';
import { getSettings } from '../settings.js';
import { h, raw, field, icon, ICONS, copyText } from './dom.js';
import { t, tn, locale } from '../i18n.js';

const SLICE_MS = 40; // work per slice; the browser handles taps in between
const QUIET_MS = 5000; // stop when the best key has not improved for this long
const MAX_MS = 30000; // and never run longer than this
const SHORT = 100; // fewer letters than this give uncertain answers

let generation = 0; // a newer page (or another tool) stops older runs

/**
 * Draw the solver into the tool form and output. params: URLSearchParams with
 * optional text, fixed, alphabet and key (a key to start from, "A=T B=H …").
 */
export function renderSubSolver(form, output, { params, toast, route }) {
  generation += 1;
  const mine = generation;
  const settings = getSettings();
  const defaultAlphabet = settings.languages.includes('sv') && !settings.languages.includes('en') ? 'sv' : 'en';

  const text = h('textarea', { class: 'textarea textarea--mono', rows: 4, placeholder: 'Type or paste here', spellcheck: 'false', autocapitalize: 'off' });
  text.value = params.get('text') || '';
  const fixed = h('input', { class: 'input input--mono', type: 'text', placeholder: 'e.g. X=E Q=T', spellcheck: 'false', autocapitalize: 'off' });
  fixed.value = params.get('fixed') || '';
  const alphabet = h('select', { class: 'select' }, h('option', { value: 'en' }, 'English (A–Z)'), h('option', { value: 'sv' }, 'Swedish (A–Ö)'));
  alphabet.value = params.get('alphabet') === 'sv' || params.get('alphabet') === 'en' ? params.get('alphabet') : defaultAlphabet;

  const solveBtn = h('button', { type: 'button', class: 'button button--primary' }, 'Solve');
  const continueBtn = h('button', { type: 'button', class: 'button', disabled: true }, 'Continue');
  const stopBtn = h('button', { type: 'button', class: 'button', hidden: true }, 'Stop');
  form.replaceChildren(
    field('Text', text),
    field('Fixed letters', fixed, 'Cipher letter = plain letter. These stay as given when you solve or continue.'),
    field('Alphabet', alphabet),
    h('div', { class: 'output__actions' }, solveBtn, continueBtn, stopBtn),
  );

  const status = h('p', { class: 'muted small', role: 'status' });
  const progress = h('p', { class: 'muted small' });
  const result = h('div');
  output.replaceChildren(h('div', { class: 'output' }, status, progress, result));
  status.textContent = t('Press Solve to start.');

  let job = null;
  let best = null; // { key, text, lang, sourceText }

  const showBest = () => {
    if (!best) { result.replaceChildren(); return; }
    const pct = Math.round(scoreText(best.text.slice(0, 1500), [best.lang]).score * 100);
    const pairs = keyToPairs(best.key);
    result.replaceChildren(
      h('p', { class: 'output__text' }, raw(best.text)),
      h('dl', { class: 'rows' },
        h('div', {}, h('dt', {}, 'Key (cipher = plain)'), h('dd', { class: 'mono' }, raw(pairs))),
        h('div', {}, h('dt', {}, 'Looks like the language'), h('dd', {}, raw(`${pct} %`)))),
      h('div', { class: 'output__actions' },
        h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(best.text, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy'),
        h('button', {
          type: 'button', class: 'button button--small',
          onclick: () => { fixed.value = pairs; fixed.focus(); toast(t('Remove the wrong pairs, then press Continue')); },
        }, 'Put the key in Fixed letters')),
    );
  };

  const setRunning = (running) => {
    const hadFocus = document.activeElement === solveBtn || document.activeElement === continueBtn;
    solveBtn.hidden = running;
    continueBtn.hidden = running;
    stopBtn.hidden = !running;
    continueBtn.disabled = !best;
    if (!running && document.activeElement === stopBtn) (best ? continueBtn : solveBtn).focus();
    if (running && hadFocus) stopBtn.focus(); // the pressed button is hidden: keep focus on the page
  };

  const finish = (message) => {
    if (job) clearTimeout(job.timer);
    job = null;
    setRunning(false);
    if (message) status.textContent = message;
  };

  const tick = () => {
    if (!job) return;
    // Stop when the user has left this page (another tool, another tab or a newer copy of it).
    if (mine !== generation || !output.isConnected || !route()) { finish(''); return; }
    const better = job.solver.run({ ms: SLICE_MS });
    const now = Date.now();
    if (better) {
      job.lastBetter = now;
      const b = job.solver.best;
      best = { key: b.key, text: b.text, lang: job.lang };
      showBest();
    }
    progress.textContent = tn('{n} key tried', '{n} keys tried', job.solver.climbs, { n: job.solver.climbs.toLocaleString(locale()) });
    if (now - job.lastBetter > QUIET_MS || now - job.started > MAX_MS) {
      finish(t('Done: no better key turned up for a while. Fix letters and press Continue to try more.'));
      return;
    }
    job.timer = setTimeout(tick, 0);
  };

  const start = (fromBest) => {
    finish('');
    const lang = alphabet.value === 'sv' ? 'sv' : 'en';
    const letters = [...text.value.toUpperCase()].filter((c) => getAlphabet(lang).includes(c)).length;
    if (letters < 20) { status.textContent = t('Type at least 20 letters (about 100 or more work best).'); return; }
    const parsed = parseMapping(fixed.value, lang);
    if (parsed.error) { status.textContent = t('Write the fixed letters as pairs: X=E Q=T.'); return; }
    let startKey = null;
    if (fromBest && best && best.lang === lang) startKey = best.key;
    else if (!fromBest && params.get('key') && !job && !best) startKey = parseMapping(params.get('key'), lang).map || null;
    const solver = createSubstitutionSolver(text.value, { lang, fixed: parsed.map, start: startKey });
    const notes = [t('Working…')];
    if (letters < SHORT) notes.push(t('Short texts give uncertain answers.'));
    if (solver.fixedError) notes.push(t('The plain letter {letter} is fixed twice; the second pair is ignored.', { letter: solver.fixedError }));
    status.textContent = notes.join(' ');
    job = { solver, lang, started: Date.now(), lastBetter: Date.now(), timer: 0 };
    if (!fromBest) { best = null; showBest(); }
    setRunning(true);
    job.timer = setTimeout(tick, 0);
  };

  solveBtn.addEventListener('click', () => start(false));
  continueBtn.addEventListener('click', () => start(true));
  stopBtn.addEventListener('click', () => finish(t('Stopped. Fix letters and press Continue, or Solve to start again.')));
  // A clue sent here (from the Solve tab or another tool) starts at once.
  if (text.value.trim()) start(false);
}

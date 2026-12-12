// The auto-solver: looks at the characters, tries every simple method at once,
// scores the results as English/Swedish and ranks them.

import { allCaesar, rot47, atbash, reverse, reverseWords } from './ciphers.js';
import { decodeMorse, looksLikeMorse, decodeNato } from './morse.js';
import { numbersToLetters, codesToText, extractNumbers, baseToText, multiTapDecode, fromRoman } from './numbers.js';
import { replaceNumberWords } from './numberwords.js';
import { scoreText, looksLikeCoordinate } from './language.js';
import { crackVigenere } from './vigcrack.js';
import { createSubstitutionSolver, keyToPairs } from './subsolver.js';
import { t, tn } from '../i18n.js';

/** Describe the input: what kind of characters it holds. */
export function describeInput(input) {
  const s = String(input).trim();
  const letters = (s.match(/\p{L}/gu) || []).length;
  const digits = (s.match(/\d/g) || []).length;
  const words = s ? s.split(/\s+/).length : 0;
  const kinds = [];
  if (!s) return { kinds, letters, digits, words, chips: [] };
  if (/^[01\s]+$/.test(s) && s.replace(/\s/g, '').length >= 5) kinds.push('binary');
  if (looksLikeMorse(s)) kinds.push('morse');
  if (/^[0-9a-f\s]+$/i.test(s) && /[a-f]/i.test(s) && /\d/.test(s)) kinds.push('hex');
  if (/^[\d\s,;./\-|]+$/.test(s) && digits) kinds.push('numbers');
  if (/^[MDCLXVI\s]+$/i.test(s)) kinds.push('roman');
  if (letters && !digits && !kinds.includes('morse')) kinds.push('letters');
  if (letters && digits) kinds.push('mixed');

  const chips = [];
  if (kinds.includes('binary')) chips.push('Only 0 and 1');
  else if (kinds.includes('morse')) chips.push('Dots and dashes');
  else if (kinds.includes('hex')) chips.push('Looks like hex');
  else if (kinds.includes('numbers')) chips.push('Numbers only');
  else if (kinds.includes('letters')) chips.push('Letters only');
  else if (kinds.includes('mixed')) chips.push('Letters and numbers');
  if (letters) chips.push(`${tn('{n} letter', '{n} letters', letters)} · ${tn('{n} word', '{n} words', words)}`);
  else if (digits) chips.push(tn('{n} number', '{n} numbers', extractNumbers(s).length));
  return { kinds, letters, digits, words, chips };
}

/**
 * Each method: id, name, family (for the hint), applies(kinds), run(input, ctx) → string or list.
 * ctx = { languages, alphabets }.
 */
const METHODS = [
  {
    id: 'caesar', family: 'caesar',
    applies: (k) => k.includes('letters') || k.includes('mixed'),
    runMany: (input, ctx) => ctx.alphabets.flatMap((alphabetId) => allCaesar(input, alphabetId).map(({ shift, text }) => ({
      id: `caesar-${alphabetId}-${shift}`,
      name: shift === 13 && alphabetId === 'en' ? t('Caesar shift 13 · ROT13') : `${t('Caesar shift {n}', { n: shift })}${alphabetId === 'sv' ? ' (A–Ö)' : ''}`,
      hint: alphabetId === 'sv'
        ? tn('Every letter is shifted {n} step in the alphabet (with Å, Ä, Ö).', 'Every letter is shifted {n} steps in the alphabet (with Å, Ä, Ö).', shift)
        : tn('Every letter is shifted {n} step in the alphabet.', 'Every letter is shifted {n} steps in the alphabet.', shift),
      output: text,
      tool: { id: 'caesar', params: { shift, alphabet: alphabetId } },
    }))),
  },
  {
    id: 'atbash', applies: (k) => k.includes('letters') || k.includes('mixed'),
    runMany: (input, ctx) => ctx.alphabets.map((alphabetId) => ({
      id: `atbash-${alphabetId}`,
      name: `Atbash${alphabetId === 'sv' ? ' (A–Ö)' : ''}`,
      hint: 'The alphabet is mirrored: A becomes the last letter, B the second last, and so on.',
      output: atbash(input, alphabetId),
      tool: { id: 'atbash', params: { alphabet: alphabetId } },
    })),
  },
  {
    id: 'reverse', applies: (k) => k.includes('letters') || k.includes('mixed'),
    runMany: (input) => [
      { id: 'reverse', name: 'Reversed', hint: 'Try reading it from the end.', output: reverse(input), tool: { id: 'reverse' } },
      { id: 'reverse-words', name: 'Each word reversed', hint: 'The word order is right, but each word is written backwards.', output: reverseWords(input), tool: { id: 'reverse' } },
    ],
  },
  {
    id: 'rot47', applies: (k) => k.includes('mixed') || k.includes('letters'),
    runMany: (input) => [{ id: 'rot47', name: 'ROT47', hint: 'Letters, digits and symbols are all rotated – it often hides digits too.', output: rot47(input), tool: { id: 'rot47' } }],
  },
  {
    id: 'morse', applies: (k) => k.includes('morse'),
    runMany: (input) => [{ id: 'morse', name: 'Morse code', hint: 'Dots and dashes: Morse code.', output: decodeMorse(input), tool: { id: 'morse' }, prior: 0.6 }],
  },
  {
    id: 'binary', applies: (k) => k.includes('binary'),
    runMany: (input) => [{ id: 'binary', name: 'Binary → text', hint: 'Groups of ones and zeros are binary numbers – try them as character codes.', output: baseToText(input, 2), tool: { id: 'bases' }, prior: 0.55 }],
  },
  {
    id: 'hex', applies: (k) => k.includes('hex'),
    runMany: (input) => [{ id: 'hex', name: 'Hex → text', hint: 'The digits 0–9 and letters A–F are hexadecimal – try them as character codes.', output: baseToText(input, 16), tool: { id: 'bases' }, prior: 0.45 }],
  },
  {
    id: 'a1z26', applies: (k) => k.includes('numbers'),
    runMany: (input, ctx) => {
      const nums = extractNumbers(input);
      return ctx.alphabets
        .filter((alphabetId) => nums.length && nums.every((n) => n >= 1 && n <= (alphabetId === 'sv' ? 29 : 26)))
        .map((alphabetId) => ({
          id: `a1z26-${alphabetId}`,
          name: `${t('Numbers → letters (A=1)')}${alphabetId === 'sv' ? ' A–Ö' : ''}`,
          hint: 'Each number is a letter\'s place in the alphabet: 1 = A, 2 = B …',
          output: numbersToLetters(input, alphabetId),
          tool: { id: 'a1z26', params: { alphabet: alphabetId } },
          prior: 0.3,
        }));
    },
  },
  {
    id: 'ascii', applies: (k) => k.includes('numbers'),
    runMany: (input) => {
      const nums = extractNumbers(input);
      if (!nums.length || !nums.every((n) => n >= 32 && n <= 255)) return [];
      return [{ id: 'ascii', name: 'Character codes (ASCII)', hint: 'Numbers between 32 and 126 are often character codes: 65 = A, 97 = a.', output: codesToText(nums), tool: { id: 'ascii' }, prior: 0.3 }];
    },
  },
  {
    id: 'multitap', applies: (k) => k.includes('numbers'),
    runMany: (input) => {
      const groups = String(input).trim().split(/\s+/);
      if (!groups.every((g) => /^([2-9])\1{0,3}$/.test(g))) return [];
      return [{ id: 'multitap', name: 'Phone keypad (multi-tap)', hint: 'Repeated digits like 44 33 are taps on an old phone keypad: 44 = H.', output: multiTapDecode(input), tool: { id: 'keypad' }, prior: 0.6 }];
    },
  },
  {
    id: 'roman', applies: (k) => k.includes('roman'),
    runMany: (input) => {
      const parts = String(input).trim().split(/\s+/).map(fromRoman);
      if (parts.some((p) => p === null)) return [];
      return [{ id: 'roman', name: 'Roman numerals', hint: 'Only the letters I, V, X, L, C, D and M: Roman numerals.', output: parts.join(' '), tool: { id: 'roman' }, isNumber: true }];
    },
  },
  {
    id: 'nato', applies: (k) => k.includes('letters'),
    runMany: (input) => {
      const out = decodeNato(input);
      if (out.includes('[')) return [];
      return [{ id: 'nato', name: 'NATO alphabet', hint: 'Words like Alfa, Bravo, Charlie stand for their first letter.', output: out, tool: { id: 'nato' }, prior: 0.6 }];
    },
  },
  {
    id: 'numberwords', applies: (k) => k.includes('letters') || k.includes('mixed'),
    runMany: (input, ctx) => {
      const { text, count } = replaceNumberWords(input, ctx.languages);
      if (!count) return [];
      return [{ id: 'numberwords', name: 'Number words → digits', hint: 'The text spells out numbers – write them as digits.', output: text, tool: { id: 'numberwords' }, isNumber: true }];
    },
  },
];

/**
 * Solve: returns { description, results } with results sorted best first.
 * Each result: { id, name, hint, output, percent, lang, coordinate, tool }.
 */
// Long pastes are cut so the page stays quick; clues are short.
const MAX_INPUT = 4000;
const MAX_SCORED = 1500;

export function solve(input, { languages = ['en', 'sv'], keyless = true } = {}) {
  const s = String(input).trim().slice(0, MAX_INPUT);
  const description = describeInput(s);
  if (!s) return { description, results: [] };
  const alphabets = languages.includes('sv') ? ['en', 'sv'] : ['en'];
  const ctx = { languages, alphabets };

  const candidates = [];
  for (const method of METHODS) {
    if (!method.applies(description.kinds)) continue;
    for (const c of method.runMany(s, ctx)) {
      if (!c.output || c.output === s && c.id !== 'numberwords') continue;
      candidates.push(c);
    }
  }

  const seen = new Set();
  const results = [];
  const score = (c) => {
    const key = c.output.toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    const sample = c.output.slice(0, MAX_SCORED);
    const { score, lang } = scoreText(sample, languages);
    const coordinate = looksLikeCoordinate(sample, languages);
    let value = score;
    // Number results (Roman numerals, number words) are answers even without words.
    if (c.isNumber) value = Math.max(value, 0.55);
    // Methods whose input pattern is very specific (Morse, multi-tap …) are likely right.
    if (c.prior) value = Math.max(value, c.prior + value * 0.4);
    if (coordinate) value = Math.min(1, value + 0.2);
    // Unknown characters ("?") mean the method did not fit.
    const unknown = (c.output.match(/\?/g) || []).length / Math.max(1, c.output.length);
    value *= 1 - Math.min(1, unknown * 3);
    return { ...c, lang, coordinate, percent: Math.round(Math.min(0.99, value) * 100) };
  };
  for (const c of candidates) {
    const r = score(c);
    if (r) results.push(r);
  }
  results.sort((a, b) => b.percent - a.percent);

  // Keyless solvers (F-016) are slower and less certain, so they run only when no
  // simple method fits well, and their results rank below any likely simple decode.
  const bestSimple = results.length ? results[0].percent : 0;
  // keyless: false skips the slow solvers (e.g. when many pieces are checked at once).
  if (keyless && bestSimple < KEYLESS.skipAbove && (description.kinds.includes('letters') || description.kinds.includes('mixed'))) {
    // A keyless guess ranks first only when it is clearly better than every simple decode
    // (owner's decision: it never outranks a simple decode that may be right).
    const capFor = (percent) => (bestSimple < KEYLESS.likelySimple && percent >= bestSimple + KEYLESS.margin ? KEYLESS.cap : bestSimple - 1);
    const add = (list) => {
      let top = 0;
      for (const c of list) {
        if (mostlyUnchanged(s, c.output)) continue; // the clue itself (almost) is no answer
        const r = score(c);
        if (!r) continue;
        top = Math.max(top, r.percent);
        if (r.percent < KEYLESS.minPercent) continue; // a weak guess is only noise
        results.push({ ...r, percent: Math.max(0, Math.min(capFor(r.percent), Math.round(r.percent * 0.9))) });
      }
      return top;
    };
    // A good Vigenère answer makes the (slower) substitution solver needless.
    if (add(vigenereCandidates(s, ctx)) < KEYLESS.goodEnough) add(substitutionCandidates(s, ctx));
    results.sort((a, b) => b.percent - a.percent);
  }
  return { description, results };
}

const KEYLESS = {
  skipAbove: 70, // a simple result this good is the answer: do not run the slow solvers
  likelySimple: 50, // a simple result this good may be right: keyless results rank below it
  margin: 25, // below that, a keyless result must score this much higher to rank first
  minPercent: 40, // keyless results scoring lower (before the cap) are not shown
  cap: 85, // the highest percent a keyless result can get
  goodEnough: 60, // a Vigenère answer this good skips the substitution solver
  vigenereLetters: 40, // fewest letters for Vigenère without a key
  substitutionLetters: 80, // fewest letters for the substitution solver
  substitutionMs: 200, // time for the substitution solver, shared by the languages
  maxLetters: 600, // letters used for solving
};

/** True if at least 80 % of the letters are the same in both texts (same length). */
function mostlyUnchanged(a, b) {
  const x = [...a.toLowerCase()]; const y = [...b.toLowerCase()];
  if (x.length !== y.length) return false;
  let letters = 0; let same = 0;
  x.forEach((ch, i) => { if (/\p{L}/u.test(ch)) { letters += 1; if (ch === y[i]) same += 1; } });
  return letters > 0 && same / letters >= 0.8;
}

function countLetters(text, alphabetId) {
  const alphabet = alphabetId === 'sv' ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let n = 0;
  for (const ch of text.toUpperCase()) if (alphabet.includes(ch)) n += 1;
  return n;
}

/** Vigenère without a key: the best key for each alphabet (a few milliseconds). */
function vigenereCandidates(input, ctx) {
  const out = [];
  for (const alphabetId of ctx.alphabets) {
    if (countLetters(input, alphabetId) < KEYLESS.vigenereLetters) continue;
    const r = crackVigenere(input, { alphabetId, minLength: 2, maxLength: 12, top: 1, refineCount: 3, maxLetters: KEYLESS.maxLetters });
    const best = r.results?.[0];
    if (!best || best.key.length < 2) continue; // one letter is a Caesar shift, tried above
    out.push({
      id: `vigenere-auto-${alphabetId}`,
      name: `${t('Vigenère without a key')}${alphabetId === 'sv' ? ' (A–Ö)' : ''}`,
      hint: 'A key word shifts each letter by a different amount (Vigenère). Letter statistics can find the key.',
      output: best.text,
      tool: { id: 'vigenere', params: { key: best.key, mode: 'decode', alphabet: alphabetId } },
    });
  }
  return out;
}

/** The substitution solver for each language, within a strict time budget. */
function substitutionCandidates(input, ctx) {
  const out = [];
  const langs = ctx.alphabets.filter((a) => countLetters(input, a) >= KEYLESS.substitutionLetters);
  for (const lang of langs) {
    // A fixed seed: the same clue gives the same answer every time.
    const solver = createSubstitutionSolver(input, { lang, seed: 1 });
    solver.run({ ms: KEYLESS.substitutionMs / langs.length });
    if (!solver.best) continue;
    out.push({
      id: `substitution-auto-${lang}`,
      name: `${t('Substitution solved automatically')}${lang === 'sv' ? ' (A–Ö)' : ''}`,
      hint: 'Each letter always stands for the same other letter (a substitution cipher). Start with the most common letters.',
      output: solver.best.text,
      tool: { id: 'subsolve', params: { key: keyToPairs(solver.best.key), alphabet: lang } },
    });
  }
  return out;
}

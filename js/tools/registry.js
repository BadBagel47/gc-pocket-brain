// All tools, described as data: inputs and a run() that returns the output.
// Output shapes: { text } | { rows: [[label, value], …] } | { table: { head, rows } } | { error }
// A result may also carry { point: { lat, lon } } to offer "Show on map",
// or { points: [{ lat, lon, label }] } (at most 200) to offer "Show all on the map".

import { caesar, allCaesar, rot13, rot47, atbash, vigenere, reverse, reverseWords, letterFrequency, textStats } from '../lib/ciphers.js';
import { decodeMorse, encodeMorse, looksLikeMorse, decodeNato, NATO, MORSE } from '../lib/morse.js';
import {
  lettersToNumbers, numbersToLetters, wordValue, textToCodes, codesToText, extractNumbers, convertBaseList, baseToText,
  toRoman, fromRoman, digitSum, digitalRoot, multiTapDecode, multiTapEncode, lettersToKeys, isPrime, nthPrime, primeIndex, primeFactors, KEYPAD,
} from '../lib/numbers.js';
import { replaceNumberWords, numberToEnglish, numberToSwedish } from '../lib/numberwords.js';
import {
  affine, affineAll, affineMultipliers, baconEncode, baconDecode, looksLikeBacon, railFenceEncode, railFenceDecode,
  playfairEncode, playfairDecode, playfairSquare, gronsfeld, parsePairs, kamasutra, parseMapping, applyMapping,
  kennyEncode, kennyDecode, looksLikeKenny,
} from '../lib/classic.js';
import {
  parseAngle, convertAngle, degreesToDMS, constantDigits, digitAt, findDigits, MAX_DIGITS, fibonacci, lucas, fibonacciIndex, lucasIndex, MAX_FIB_INDEX,
  parseDate, dateInfo, daysBetween,
} from '../lib/mathtools.js';
import { gcCodeToId, gcIdToCode } from '../lib/gccode.js';
import { runBrainfuck, ookToBrainfuck, looksLikeOok } from '../lib/esolang.js';
import { findIncomplete, MAX_CANDIDATES, MAX_ROWS } from '../lib/incomplete.js';
import { findPattern, findAnagrams } from '../lib/words.js';
import { scoreText, letterOrder } from '../lib/language.js';
import { crackVigenere, parseKeyLengths, MAX_KEY_LENGTH } from '../lib/vigcrack.js';
import {
  adfgvxEncode, adfgvxDecode, adfgvxSquare, squareRows, bifid, bifidSquare, trifid, trifidAlphabet, fourSquare, fourSquareSquares,
  oneTimePad, bwtEncode, bwtDecode, parsePeriod,
} from '../lib/hardciphers.js';
import {
  parseCoordinate, formatDMM, formatDMS, formatDD, inverse, project, midpoint, formatDistance,
  toGrid, fromGrid, GRIDS, toUTM, parseGrid, antipode, intersectLines, intersectCircles, toRD, fromRD, isRD, inRDArea,
} from '../lib/coords.js';
import { getAlphabet, tokenize, tokensToText, mayaValue } from '../lib/symbols.js';
import { parseColour, describeColour } from '../lib/colours.js';
import { parseBands, decodeBands, encodeValue, formatOhms, TOLERANCES, TEMPCOS } from '../lib/resistor.js';
import { LAYOUTS, LAYOUT_IDS, convertLayout, shiftKeys } from '../lib/keyboard.js';
import { ELEMENTS, elementByNumber, elementBySymbol, formatMass, splitIntoElements } from '../lib/elements.js';
import { t as tr, getLang } from '../i18n.js';

const ALPHABET_INPUT = { id: 'alphabet', label: 'Alphabet', type: 'select', options: [['en', 'English (A–Z)'], ['sv', 'Swedish (A–Ö)']], default: 'en' };
const TEXT_INPUT = { id: 'text', label: 'Text', type: 'textarea', placeholder: 'Type or paste here' };

export const GROUPS = [
  { id: 'text', glyph: 'Aa', title: 'Text', desc: 'Caesar, Vigenère, Playfair, ADFGVX, automatic solvers…' },
  { id: 'numbers', glyph: '12', title: 'Numbers', desc: 'A=1, ASCII, bases, Roman, π digits, dates, resistors, colours, elements…' },
  { id: 'symbols', glyph: '·–', title: 'Symbols', desc: 'Morse, NATO, pigpen, braille, runes, flags, hexahue, keyboards…' },
  { id: 'coords', glyph: 'N°', title: 'Coordinates', desc: 'Convert, project, distance, intersections, GC code…', accent: true },
  { id: 'words', glyph: 'S?', title: 'Words', desc: 'Word value, pattern search, anagrams…', accent: true },
  { id: 'media', glyph: '◐', title: 'Image & audio', desc: 'EXIF, colour layers, QR and barcodes, spectrogram, DTMF, Morse from audio…' },
  { id: 'other', glyph: 'QR', title: 'Make and print', desc: 'QR codes, log sheets for cache owners…' },
];

// Sub-headings inside the larger groups (UI-09). Tools not listed go under the section with rest: true.
export const GROUP_SECTIONS = {
  text: [
    { title: 'Most used', tools: ['caesar', 'rot13', 'vigenere', 'atbash', 'reverse', 'frequency'] },
    { title: 'Automatic solvers', tools: ['vigenerecrack', 'subsolve'] },
    { title: 'More ciphers', rest: true, collapsed: true },
  ],
  numbers: [
    { title: 'Most used', tools: ['a1z26', 'ascii', 'bases', 'roman', 'digitsum', 'keypad'] },
    { title: 'Numbers and words', tools: ['numberwords', 'digitswords', 'primes', 'constants', 'fibonacci'] },
    { title: 'Dates and units', tools: ['dates', 'angles'] },
    { title: 'Colours, resistors and elements', tools: ['colour', 'resistor', 'elements'] },
    { title: 'Puzzles', rest: true },
  ],
  symbols: [
    { title: 'Most used', tools: ['morse', 'nato', 'pigpen', 'symbolsearch'] },
    { title: 'Symbol alphabets', rest: true },
    { title: 'Keyboards', tools: ['keyboard', 'keyshift'] },
  ],
  coords: [
    { title: 'Most used', tools: ['convert', 'projection', 'distance', 'midpoint'] },
    { title: 'More coordinate tools', rest: true },
  ],
};

/**
 * The row of an "all variants" list that reads as real language (UI-16): { row, lang } or null.
 * lang is 'en', 'sv' or '' (reads as words, but it is unclear which language).
 * Only a clear winner is marked; nothing is shown that is not already in the list.
 */
export function likelyRow(texts, languages = ['en', 'sv']) {
  const langs = languages.length ? languages : ['en', 'sv'];
  const scores = texts.map((text) => scoreText(text, langs).score);
  let best = -1;
  scores.forEach((sc, i) => { if (best < 0 || sc > scores[best]) best = i; });
  if (best < 0 || scores[best] < 0.3) return null;
  const second = Math.max(0, ...scores.filter((_, i) => i !== best));
  if (scores[best] - second < 0.1) return null;
  if (langs.length === 1) return { row: best, lang: langs[0] };
  const en = scoreText(texts[best], ['en']).score;
  const sv = scoreText(texts[best], ['sv']).score;
  return { row: best, lang: en - sv >= 0.1 ? 'en' : sv - en >= 0.1 ? 'sv' : '' };
}

export const TOOLS = [
  // ----- Text -----
  {
    id: 'caesar', group: 'text', title: 'Caesar shift', keywords: 'caesar rot shift rotate cipher',
    desc: 'Shifts every letter a number of steps. "All shifts" lists every possibility.',
    inputs: [TEXT_INPUT, { id: 'shift', label: 'Shift', type: 'select', options: [['all', 'All shifts'], ...Array.from({ length: 28 }, (_, i) => [String(i + 1), `${i + 1}`])], default: 'all' }, ALPHABET_INPUT],
    run: ({ text, shift, alphabet }, ctx = {}) => {
      if (!text) return null;
      if (shift === 'all') {
        const rows = allCaesar(text, alphabet).map((r) => [String(r.shift), r.text]);
        return { table: { head: ['Shift', 'Result'], rows, likely: likelyRow(rows.map((r) => r[1]), ctx.languages) } };
      }
      const n = Number(shift);
      return { rows: [['Shifted back', caesar(text, -n, alphabet)], ['Shifted forward', caesar(text, n, alphabet)]] };
    },
  },
  {
    id: 'rot13', group: 'text', title: 'ROT13', keywords: 'rot13 hint decode geocaching hint',
    desc: 'The classic geocaching hint code: every letter moves 13 steps. Doing it twice gives the original.',
    inputs: [TEXT_INPUT], run: ({ text }) => (text ? { text: rot13(text) } : null),
  },
  {
    id: 'rot47', group: 'text', title: 'ROT47', keywords: 'rot47 symbols digits',
    desc: 'Like ROT13, but also turns digits and symbols.',
    inputs: [TEXT_INPUT], run: ({ text }) => (text ? { text: rot47(text) } : null),
  },
  {
    id: 'atbash', group: 'text', title: 'Atbash', keywords: 'atbash mirror reverse alphabet',
    desc: 'Mirrors the alphabet: A ↔ Z, B ↔ Y …',
    inputs: [TEXT_INPUT, ALPHABET_INPUT], run: ({ text, alphabet }) => (text ? { text: atbash(text, alphabet) } : null),
  },
  {
    id: 'vigenere', group: 'text', title: 'Vigenère', keywords: 'vigenere vigenère key keyword polyalphabetic',
    desc: 'Each letter is shifted by the matching letter of a key word.',
    inputs: [TEXT_INPUT, { id: 'key', label: 'Key', type: 'text', placeholder: 'e.g. GEOCACHE' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Decode'], ['encode', 'Encode']], default: 'decode' }, ALPHABET_INPUT],
    run: ({ text, key, mode, alphabet }) => {
      if (!text) return null;
      if (!key) return { error: 'Type a key word.' };
      return { text: vigenere(text, key, { decode: mode === 'decode', alphabetId: alphabet }) };
    },
  },
  {
    id: 'reverse', group: 'text', title: 'Reverse text', keywords: 'reverse backwards mirror',
    desc: 'Reads the text backwards, whole or word by word.',
    inputs: [TEXT_INPUT], run: ({ text }) => (text ? { rows: [['Whole text', reverse(text)], ['Each word', reverseWords(text)]] } : null),
  },
  {
    id: 'frequency', group: 'text', title: 'Letter frequency and text analysis', keywords: 'frequency analysis count letters text analysis characters words vowels consonants digits sum statistics',
    desc: 'Counts characters, words, vowels and the sum of the letter values, then each letter – useful for spotting a substitution cipher.',
    inputs: [TEXT_INPUT, ALPHABET_INPUT],
    run: ({ text, alphabet }) => {
      if (!text) return null;
      const rows = letterFrequency(text, alphabet).filter((r) => r.count).sort((a, b) => b.count - a.count)
        .map((r) => [r.letter, String(r.count), `${r.percent.toFixed(1)} %`]);
      const s = textStats(text);
      const summary = [['Characters', s.characters], ['Characters without spaces', s.noSpaces], ['Letters', s.letters], ['Digits', s.digits], ['Words', s.words],
        ['Vowels', s.vowels], ['Consonants', s.consonants], ['Sum of letter values (A=1)', s.letterSum], ['Sum of digits', s.digitSum]].map(([k, v]) => [k, String(v)]);
      return { rows: summary, table: { head: ['Letter', 'Count', 'Share'], rows } };
    },
  },

  {
    id: 'affine', group: 'text', title: 'Affine cipher', keywords: 'affine cipher multiply add a b key linear',
    desc: 'Each letter number x becomes a·x + b. "Try all keys" lists the likeliest readings when the key is unknown.',
    inputs: [TEXT_INPUT,
      { id: 'a', label: 'a (multiplier)', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 5', default: '5' },
      { id: 'b', label: 'b (shift)', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 8', default: '8' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Decode'], ['encode', 'Encode'], ['all', 'Try all keys']], default: 'decode' }, ALPHABET_INPUT],
    run: ({ text, a, b, mode, alphabet }) => {
      if (!text) return null;
      if (mode === 'all') {
        const langs = alphabet === 'sv' ? ['sv'] : ['en'];
        const ranked = affineAll(text, alphabet).map((r) => ({ ...r, score: scoreText(r.text, langs).score }))
          .sort((x, y) => y.score - x.score).slice(0, 12);
        const rows = ranked.map((r) => [String(r.a), String(r.b), r.text]);
        return { table: { head: ['a', 'b', 'Result'], rows, likely: likelyRow(rows.map((r) => r[2]), langs) } };
      }
      const an = Number(a); const bn = Number(b);
      if (a === '' || b === '' || !Number.isInteger(an) || !Number.isInteger(bn)) return { error: 'a and b must be whole numbers.' };
      const out = affine(text, an, bn, { decode: mode === 'decode', alphabetId: alphabet });
      if (out === null) return { error: tr('a = {a} cannot be undone for this alphabet. Valid values: {list}.', { a: an, list: affineMultipliers(alphabet).join(', ') }) };
      return { text: out };
    },
  },
  {
    id: 'bacon', group: 'text', title: 'Bacon cipher', keywords: 'bacon baconian ab binary five letters',
    desc: 'Groups of five A/B (or 0/1) are letters. Both the 26-letter and the 24-letter version (I = J, U = V) are shown. Type text to encode it.',
    inputs: [{ ...TEXT_INPUT, label: 'A/B groups or text', placeholder: 'e.g. AABBB ABAAA' }],
    run: ({ text }) => {
      if (!text) return null;
      if (looksLikeBacon(text)) return { rows: [['26 letters', baconDecode(text, '26')], ['24 letters (I = J, U = V)', baconDecode(text, '24')]] };
      const e26 = baconEncode(text, '26');
      if (!e26) return { error: 'Type groups of A and B (five at a time), or text to encode.' };
      return { rows: [['26 letters', e26], ['24 letters (I = J, U = V)', baconEncode(text, '24')]] };
    },
  },
  {
    id: 'railfence', group: 'text', title: 'Rail fence', keywords: 'rail fence zigzag transposition',
    desc: 'The text is written in a zigzag over a number of rails and read off row by row. Spaces count as characters. "All" tries every number of rails.',
    inputs: [TEXT_INPUT,
      { id: 'rails', label: 'Rails', type: 'select', options: [['all', 'All'], ...Array.from({ length: 11 }, (_, i) => [String(i + 2), String(i + 2)])], default: 'all' },
      { id: 'offset', label: 'Start offset', type: 'text', inputmode: 'numeric', placeholder: '0', default: '0' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Decode'], ['encode', 'Encode']], default: 'decode' }],
    run: ({ text, rails, offset, mode }, ctx = {}) => {
      if (!text) return null;
      const off = offset === '' ? 0 : Number(offset);
      if (!Number.isInteger(off)) return { error: 'The offset must be a whole number.' };
      const fn = mode === 'decode' ? railFenceDecode : railFenceEncode;
      if (rails === 'all') {
        const max = Math.min(12, Math.max(2, [...text].length - 1));
        const rows = [];
        for (let n = 2; n <= max; n += 1) rows.push([String(n), fn(text, n, off)]);
        return { table: { head: ['Rails', 'Result'], rows, likely: mode === 'decode' ? likelyRow(rows.map((r) => r[1]), ctx.languages) : null } };
      }
      return { text: fn(text, Number(rails), off) };
    },
  },
  {
    id: 'playfair', group: 'text', title: 'Playfair', keywords: 'playfair digraph square key',
    desc: 'Letters in pairs on a 5×5 square built from a key word (J counts as I). The result is letters only, in capitals.',
    inputs: [TEXT_INPUT, { id: 'key', label: 'Key', type: 'text', placeholder: 'e.g. PLAYFAIR EXAMPLE' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Decode'], ['encode', 'Encode']], default: 'decode' }],
    run: ({ text, key, mode }) => {
      if (!text) return null;
      if (!/[A-Za-z]/.test(text)) return { error: 'Playfair uses the letters A–Z.' };
      const out = mode === 'decode' ? playfairDecode(text, key) : playfairEncode(text, key);
      const rows = [['Result', out], ['Key square', playfairSquare(key).match(/.{5}/g).join(' ')]];
      return { rows };
    },
  },
  {
    id: 'gronsfeld', group: 'text', title: 'Gronsfeld', keywords: 'gronsfeld vigenere number key digits',
    desc: 'A repeating number as the key: each digit shifts one letter.',
    inputs: [TEXT_INPUT, { id: 'key', label: 'Key (digits)', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 31415' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Decode'], ['encode', 'Encode']], default: 'decode' }, ALPHABET_INPUT],
    run: ({ text, key, mode, alphabet }) => {
      if (!text) return null;
      if (!/\d/.test(key)) return { error: 'Type a key made of digits.' };
      return { text: gronsfeld(text, key, { decode: mode === 'decode', alphabetId: alphabet }) };
    },
  },
  {
    id: 'kamasutra', group: 'text', title: 'Kamasutra cipher', keywords: 'kamasutra kama sutra pairs swap letters',
    desc: 'The alphabet is split into pairs and each letter is swapped with its partner. The same pairs both encode and decode.',
    inputs: [TEXT_INPUT, { id: 'pairs', label: 'Letter pairs', type: 'text', placeholder: 'e.g. AM BN CO DP EQ' }, ALPHABET_INPUT],
    run: ({ text, pairs, alphabet }) => {
      if (!text) return null;
      const parsed = parsePairs(pairs, alphabet);
      if (parsed.error === 'pair') return { error: 'Write the pairs as two letters each, separated by spaces: AM BN CO.' };
      if (parsed.error === 'twice') return { error: 'Each letter may be in only one pair.' };
      if (!parsed.map.size) return { error: 'Type the letter pairs.' };
      return { text: kamasutra(text, parsed.map) };
    },
  },
  {
    id: 'kenny', group: 'text', title: 'Kenny code', keywords: 'kenny south park mmm mpf muffled',
    desc: 'The South Park code: every letter is three of m, p and f (A = mmm, B = mmp). Use / between words.',
    inputs: [{ ...TEXT_INPUT, label: 'Kenny code or text', placeholder: 'e.g. mfp mff' }],
    run: ({ text }) => {
      if (!text) return null;
      if (looksLikeKenny(text)) return { text: kennyDecode(text) };
      const out = kennyEncode(text);
      return out ? { text: out } : { error: 'Type m, p and f in groups of three, or text to encode.' };
    },
  },
  {
    id: 'brainfuck', group: 'text', title: 'Brainfuck and Ook!', keywords: 'brainfuck ook orangutan esoteric programming language interpreter bf',
    desc: 'Runs a Brainfuck or Ook! program and shows what it prints. It tells the two apart by itself. A program that never ends is stopped after 5 000 000 steps.',
    inputs: [{ ...TEXT_INPUT, label: 'Program', placeholder: 'e.g. ++++++++[>++++++++<-]>+.' },
      { id: 'input', label: 'Input for the program (optional)', type: 'text', placeholder: 'Read by the , command' }],
    run: ({ text, input }) => {
      if (!text.trim()) return null;
      let program = text;
      if (looksLikeOok(text)) {
        try { program = ookToBrainfuck(text); } catch { return { error: 'The Ook! signs must come in pairs.' }; }
      }
      let r;
      try { r = runBrainfuck(program, input || ''); } catch { return { error: 'The brackets do not match: every [ needs a ] and the other way round.' }; }
      const note = r.stopped === 'steps' ? tr('Stopped after {n} steps – the program may loop forever.', { n: r.steps.toLocaleString('en').replace(/,/g, ' ') })
        : r.stopped === 'output' ? tr('Stopped after {n} characters of output.', { n: r.output.length.toLocaleString('en').replace(/,/g, ' ') }) : '';
      return { text: r.output || tr('(the program printed nothing)'), note };
    },
  },
  {
    id: 'substitution', group: 'text', title: 'Substitution helper', keywords: 'substitution monoalphabetic cryptogram frequency solve manual',
    desc: 'Work out a simple substitution cipher by hand. Give the guesses as pairs (X=E means cipher letter X is E); solved letters turn small, the rest stay capitals. Frequency hints included.',
    inputs: [TEXT_INPUT, { id: 'map', label: 'Your guesses', type: 'text', placeholder: 'e.g. X=E Q=T' }, ALPHABET_INPUT],
    run: ({ text, map, alphabet }) => {
      if (!text) return null;
      const parsed = parseMapping(map, alphabet);
      if (parsed.error) return { error: 'Write the guesses as two letters each: X=E Q=T.' };
      const freq = letterFrequency(text, alphabet).filter((r) => r.count).sort((a, b) => b.count - a.count || a.letter.localeCompare(b.letter));
      const lang = alphabet === 'sv' ? 'sv' : 'en';
      const left = freq.filter((r) => !parsed.map.has(r.letter));
      const used = new Set(parsed.map.values());
      const rows = [['Result', applyMapping(text, parsed.map, alphabet)],
        ['Cipher letters, most common first', freq.map((r) => `${r.letter} ${r.count}`).join(' · ')],
        ['Common letters in the language', letterOrder(lang).split('').join(' ')]];
      if (left.length) rows.push(['Cipher letters not yet guessed', left.map((r) => r.letter).join(' ')]);
      const free = letterOrder(lang).split('').filter((c) => !used.has(c));
      if (used.size) rows.push(['Plain letters not yet used', free.join(' ')]);
      return { rows };
    },
  },
  // Hard ciphers and automatic solvers (F-016)
  {
    id: 'vigenerecrack', group: 'text', title: 'Vigenère without a key', keywords: 'vigenere vigenère crack break solve unknown key length kasiski friedman index of coincidence automatic',
    desc: 'Finds the key of a Vigenère text by letter statistics: first the likely key lengths (Index of Coincidence), then each key letter. Shows the best keys, ranked by how much the result looks like the language. Works best with about 100 letters or more; a long key needs more text. To try one key length, type just that number.',
    inputs: [TEXT_INPUT, { id: 'length', label: 'Key length', type: 'text', placeholder: 'e.g. 5 or 3-12', default: '1-20' }, ALPHABET_INPUT],
    run: ({ text, length, alphabet }) => {
      if (!text) return null;
      const range = parseKeyLengths(length || '1-20');
      if (!range) return { error: tr('Write a key length such as 5, or a range such as 3-12 (at most {max}).', { max: MAX_KEY_LENGTH }) };
      const r = crackVigenere(text, { alphabetId: alphabet, minLength: range.min, maxLength: range.max, top: 6 });
      if (r.error) return { error: 'Too few letters for these key lengths. Use more text or a shorter key.' };
      const iocs = r.lengths.slice(0, 5).map((l) => `${l.length} (${l.ioc.toFixed(3)})`).join(', ');
      let note = tr('Likely key lengths by Index of Coincidence (the language is about {ioc}): {list}', { ioc: r.expectedIoc.toFixed(3), list: iocs });
      if (r.letters < 60) note = `${tr('Short texts give uncertain keys.')} ${note}`;
      return { table: { head: ['Key', 'Result'], rows: r.results.map((x) => [x.key, x.text]) }, note };
    },
  },
  {
    id: 'subsolve', group: 'text', title: 'Substitution solver', custom: 'subsolve',
    keywords: 'substitution monoalphabetic cryptogram automatic solve break crack hill climbing aristocrat',
    desc: 'Solves a simple substitution cipher (each letter always stands for the same other letter) by trying keys and keeping those that make the text look more like the language. It needs a fairly long text, about 100 letters or more; short texts give several equally likely answers. Wrong letters can be fixed by hand before you continue.',
    inputs: [TEXT_INPUT, { id: 'fixed', label: 'Fixed letters', type: 'text', placeholder: 'e.g. X=E Q=T' }, ALPHABET_INPUT],
    run: () => null,
  },
  {
    id: 'adfgvx', group: 'text', title: 'ADFGX / ADFGVX', keywords: 'adfgx adfgvx german war cipher polybius square transposition fractionation',
    desc: 'Each letter becomes two of the letters A, D, F, G, (V,) X from a key square, then the columns are mixed by a transposition key. ADFGVX uses a 6×6 square with digits, ADFGX a 5×5 square where J counts as I. The square is built from its key word (or give all signs of the square in order).',
    inputs: [TEXT_INPUT,
      { id: 'variant', label: 'Cipher', type: 'select', options: [['adfgvx', 'ADFGVX (6×6, with digits)'], ['adfgx', 'ADFGX (5×5, J = I)']], default: 'adfgvx' },
      { id: 'square', label: 'Square key', type: 'text', placeholder: 'e.g. a key word, or the whole square' },
      { id: 'key', label: 'Transposition key', type: 'text', placeholder: 'e.g. PRIVACY' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Decode'], ['encode', 'Encode']], default: 'decode' }],
    run: ({ text, variant, square, key, mode }) => {
      if (!text) return null;
      const fn = mode === 'encode' ? adfgvxEncode : adfgvxDecode;
      const r = fn(text, square, key, variant);
      if (r.error === 'key') return { error: 'Type a transposition key.' };
      if (r.error === 'empty') return { error: mode === 'encode' ? 'Nothing here can be encoded.' : tr('The cipher text uses only the letters {letters}.', { letters: variant === 'adfgx' ? 'A D F G X' : 'A D F G V X' }) };
      if (r.error === 'odd') return { error: 'The number of cipher letters must be even: one is missing or extra.' };
      const size = variant === 'adfgx' ? 5 : 6;
      return { rows: [['Result', r.text], ['Key square', squareRows(adfgvxSquare(square, variant), size).join(' ')]] };
    },
  },
  {
    id: 'bifid', group: 'text', title: 'Bifid', keywords: 'bifid delastelle polybius square fractionation period',
    desc: 'Delastelle\'s Bifid: each letter is written as row and column of a 5×5 key square (J counts as I); the rows and columns are mixed and read back in pairs. With a period the text is handled in blocks of that many letters. The result is capital letters without spaces.',
    inputs: [TEXT_INPUT, { id: 'key', label: 'Key', type: 'text', placeholder: 'e.g. a key word' },
      { id: 'period', label: 'Period (empty = whole text)', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 5' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Decode'], ['encode', 'Encode']], default: 'decode' }],
    run: ({ text, key, period, mode }) => {
      if (!text) return null;
      const p = parsePeriod(period);
      if (p === null) return { error: 'The period must be a whole number.' };
      const out = bifid(text, key, { decode: mode === 'decode', period: p });
      if (!out) return { error: 'Bifid uses the letters A–Z.' };
      return { rows: [['Result', out], ['Key square', squareRows(bifidSquare(key), 5).join(' ')]] };
    },
  },
  {
    id: 'trifid', group: 'text', title: 'Trifid', keywords: 'trifid delastelle three squares cube fractionation period',
    desc: 'Delastelle\'s Trifid: 27 signs (A–Z and +) in three 3×3 squares from a key; each letter becomes square, row and column, which are mixed in blocks of the period (often 5). The result is capital letters without spaces.',
    inputs: [TEXT_INPUT, { id: 'key', label: 'Key', type: 'text', placeholder: 'e.g. a key word' },
      { id: 'period', label: 'Period (empty = whole text)', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 5', default: '5' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Decode'], ['encode', 'Encode']], default: 'decode' }],
    run: ({ text, key, period, mode }) => {
      if (!text) return null;
      const p = parsePeriod(period);
      if (p === null) return { error: 'The period must be a whole number.' };
      const out = trifid(text, key, { decode: mode === 'decode', period: p });
      if (!out) return { error: 'Trifid uses the letters A–Z and +.' };
      return { rows: [['Result', out], ['Key squares', squareRows(trifidAlphabet(key), 3).join(' ')]] };
    },
  },
  {
    id: 'foursquare', group: 'text', title: 'Four-square', keywords: 'four square foursquare delastelle digraph two keys',
    desc: 'Letters in pairs on four 5×5 squares: two plain alphabets and two squares built from key words (top right and bottom left). Odd texts get an X at the end. The result is capital letters without spaces.',
    inputs: [TEXT_INPUT, { id: 'key1', label: 'Key 1 (top right)', type: 'text', placeholder: 'e.g. EXAMPLE' },
      { id: 'key2', label: 'Key 2 (bottom left)', type: 'text', placeholder: 'e.g. KEYWORD' },
      { id: 'variant', label: 'Squares', type: 'select', options: [['ij', '25 letters, J counts as I'], ['noq', '25 letters, without Q']], default: 'ij' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Decode'], ['encode', 'Encode']], default: 'decode' }],
    run: ({ text, key1, key2, variant, mode }) => {
      if (!text) return null;
      const out = fourSquare(text, key1, key2, { decode: mode === 'decode', variant });
      if (!out) return { error: 'Four-square needs at least two letters A–Z.' };
      const sq = fourSquareSquares(key1, key2, variant);
      return { rows: [['Result', out], ['Top right square', squareRows(sq.topRight, 5).join(' ')], ['Bottom left square', squareRows(sq.bottomLeft, 5).join(' ')]] };
    },
  },
  {
    id: 'onetimepad', group: 'text', title: 'One-time pad', keywords: 'one-time pad otp vernam random key letters modulo',
    desc: 'Each letter is shifted by the matching letter of the pad (A = 0, B = 1 …), counted round the alphabet (26 letters, or 29 with Å, Ä, Ö). Like Vigenère, but the pad is as long as the text and never repeats. Spaces and digits are kept and use no pad letters.',
    inputs: [TEXT_INPUT, { id: 'pad', label: 'Pad', type: 'textarea', placeholder: 'e.g. XMCKL' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Decode'], ['encode', 'Encode']], default: 'decode' }, ALPHABET_INPUT],
    run: ({ text, pad, mode, alphabet }) => {
      if (!text) return null;
      if (!pad) return { error: 'Type the pad letters.' };
      const r = oneTimePad(text, pad, { decode: mode === 'decode', alphabetId: alphabet });
      if (!r.used && !r.short) return { error: 'The text has no letters of this alphabet.' };
      let note = '';
      if (r.short === 1) note = tr('The pad is 1 letter too short: the last letter is left as it is.');
      else if (r.short) note = tr('The pad is {n} letters too short: the last {n} letters are left as they are.', { n: r.short });
      return { text: r.text, note };
    },
  },
  {
    id: 'bwt', group: 'text', title: 'Burrows–Wheeler transform', keywords: 'burrows wheeler transform bwt rotation sort end marker inverse',
    desc: 'The transform adds an end marker, sorts every rotation of the text and keeps the last letter of each, which groups equal letters together. The inverse turns such a text back; it must hold the end marker exactly once. Sorting is by character code (capitals before small letters).',
    inputs: [TEXT_INPUT, { id: 'marker', label: 'End marker', type: 'text', placeholder: 'e.g. $', default: '$' },
      { id: 'mode', label: 'Direction', type: 'select', options: [['decode', 'Undo (inverse)'], ['encode', 'Transform']], default: 'decode' }],
    run: ({ text, marker, mode }) => {
      if (!text) return null;
      // The transform compares whole rotations: long texts would freeze the page.
      if ([...text].length > 5000) return { error: 'The text is too long for this tool (at most 5 000 characters).' };
      const m = marker || '$';
      if ([...m].length !== 1) return { error: 'The end marker must be one character.' };
      const r = mode === 'encode' ? bwtEncode(text, m) : bwtDecode(text, m);
      if (r.error) return { error: mode === 'encode' ? 'The text already holds the end marker. Choose another marker.' : 'The text must hold the end marker exactly once.' };
      return { text: r.text };
    },
  },

  // ----- Numbers -----
  {
    id: 'a1z26', group: 'numbers', title: 'Letters ↔ numbers (A=1)', keywords: 'a=1 a1z26 alphabet position letter number',
    desc: 'A = 1, B = 2 … Numbers to letters, or letters to numbers with word sums.',
    inputs: [{ ...TEXT_INPUT, label: 'Letters or numbers' }, ALPHABET_INPUT],
    run: ({ text, alphabet }) => {
      if (!text) return null;
      if (/^[\d\s,;./-]+$/.test(text.trim())) return { text: numbersToLetters(text, alphabet) };
      const words = lettersToNumbers(text, alphabet);
      const rows = words.map((w) => [w.join(' '), `sum ${w.reduce((a, b) => a + b, 0)}`]);
      rows.push(['Total', String(wordValue(text, alphabet))]);
      return { table: { head: ['Numbers', 'Sum'], rows } };
    },
  },
  {
    id: 'ascii', group: 'numbers', title: 'Character codes (ASCII)', keywords: 'ascii unicode char code',
    desc: 'Text to character codes, or codes back to text (65 = A, 97 = a).',
    inputs: [{ ...TEXT_INPUT, label: 'Text or codes' }],
    run: ({ text }) => {
      if (!text) return null;
      if (/^[\d\s,;]+$/.test(text.trim())) return { text: codesToText(extractNumbers(text)) };
      const codes = textToCodes(text);
      return { rows: [['Decimal', codes.join(' ')], ['Hex', codes.map((c) => c.toString(16).toUpperCase()).join(' ')], ['Binary', codes.map((c) => c.toString(2).padStart(8, '0')).join(' ')]] };
    },
  },
  {
    id: 'bases', group: 'numbers', title: 'Number bases', keywords: 'binary hex hexadecimal octal base convert',
    desc: 'Binary, octal, decimal, hex and any base 2–36. Also tries the result as text.',
    inputs: [{ id: 'text', label: 'Numbers', type: 'textarea', placeholder: 'e.g. 01001110 01001111' },
      { id: 'from', label: 'From base', type: 'select', options: [['2', 'Binary (2)'], ['8', 'Octal (8)'], ['10', 'Decimal (10)'], ['16', 'Hex (16)'], ...[3, 4, 5, 6, 7, 9, 12, 20, 36].map((b) => [String(b), `Base ${b}`])], default: '2' }],
    run: ({ text, from }) => {
      if (!text) return null;
      const f = Number(from);
      const rows = [['Decimal', convertBaseList(text, f, 10)], ['Binary', convertBaseList(text, f, 2)], ['Octal', convertBaseList(text, f, 8)], ['Hex', convertBaseList(text, f, 16)]];
      const asText = baseToText(text, f);
      if (asText && !/^\?+$/.test(asText)) rows.push(['As text', asText]);
      return { rows };
    },
  },
  {
    id: 'roman', group: 'numbers', title: 'Roman numerals', keywords: 'roman numerals mcmxc',
    desc: 'Both ways: MCMXC ↔ 1990.',
    inputs: [{ id: 'text', label: 'Roman numeral or number', type: 'text', placeholder: 'e.g. MCMXC or 1990' }],
    run: ({ text }) => {
      if (!text) return null;
      const parts = text.trim().split(/\s+/);
      const out = parts.map((p) => (/^\d+$/.test(p) ? toRoman(Number(p)) ?? '?' : String(fromRoman(p) ?? '?')));
      if (out.every((o) => o === '?')) return { error: 'Not a Roman numeral or a number between 1 and 3999.' };
      return { text: out.join(' ') };
    },
  },
  {
    id: 'digitsum', group: 'numbers', title: 'Digit sum', keywords: 'digit sum cross sum digital root quersumme',
    desc: 'Adds the digits together, and repeats down to one digit (digital root).',
    inputs: [{ id: 'text', label: 'Number', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 1873' }],
    run: ({ text }) => (text && /\d/.test(text) ? { rows: [['Digit sum', String(digitSum(text))], ['Digital root', String(digitalRoot(text))]] } : null),
  },
  {
    id: 'keypad', group: 'numbers', title: 'Phone keypad', keywords: 't9 phone keypad multitap multi-tap vanity sms',
    desc: 'Old phone keys: multi-tap (44 33 = HE) or one key per letter (HELLO = 43556).',
    inputs: [{ ...TEXT_INPUT, label: 'Text or key presses' }],
    run: ({ text }) => {
      if (!text) return null;
      if (/^[\d\s]+$/.test(text.trim())) return { rows: [['Multi-tap', multiTapDecode(text)]] };
      return { rows: [['One key per letter', lettersToKeys(text)], ['Multi-tap', multiTapEncode(text.replace(/\s+/g, ''))]] };
    },
  },
  {
    id: 'primes', group: 'numbers', title: 'Prime numbers', keywords: 'prime primes nth factor factors',
    desc: 'Is it a prime? Which prime is number n? Prime factors.',
    inputs: [{ id: 'text', label: 'Number', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 71' }],
    run: ({ text }) => {
      const n = Number(String(text).trim());
      if (!text || !Number.isInteger(n) || n < 1) return text ? { error: 'Type a whole number.' } : null;
      const rows = [['Is prime', tr(isPrime(n) ? 'Yes' : 'No')]];
      if (isPrime(n) && n <= 10_000_000) rows.push(['Prime number', tr('the {n}', { n: ordinal(primeIndex(n)) })]);
      const nth = nthPrime(n);
      if (nth) rows.push([tr('The {n} prime', { n: ordinal(n) }), String(nth)]);
      if (n > 1) rows.push(['Prime factors', primeFactors(n).join(' × ')]);
      return { rows };
    },
  },
  {
    id: 'numberwords', group: 'numbers', title: 'Number words → digits', keywords: 'number words spelled forty two fyrtiotvå',
    desc: 'English and Swedish: "fifty nine" and "femtionio" → 59.',
    inputs: [TEXT_INPUT],
    run: ({ text }, ctx) => (text ? { text: replaceNumberWords(text, ctx.languages).text } : null),
  },

  {
    id: 'digitswords', group: 'numbers', title: 'Digits → number words', keywords: 'number words spell out digits to words forty two fyrtiotvå',
    desc: 'Writes numbers in words, English and Swedish: 42 → "forty-two", "fyrtiotvå". Swedish is written together ("tvåhundrafemtiosju"), 100 is "hundra" and 1000 "tusen". English is shown with and without "and". Up to 999999999. Several numbers at once are fine: separate them with spaces and write each without spaces (1000, not 1 000).',
    inputs: [{ id: 'text', label: 'Numbers', type: 'textarea', placeholder: 'e.g. 42 257 1000' }],
    run: ({ text }) => {
      if (!text) return null;
      const found = text.match(/-?\d+/g);
      if (!found) return { error: 'Type a whole number.' };
      const rows = found.slice(0, 30).map((s) => {
        const n = Number(s);
        const en = numberToEnglish(n);
        if (en === null) return [s, tr('Too large (the limit is 999 999 999)'), ''];
        const enAnd = numberToEnglish(n, { withAnd: true });
        return [s, enAnd === en ? en : `${en} / ${enAnd}`, numberToSwedish(n)];
      });
      return { table: { head: ['Number', 'English', 'Swedish'], rows } };
    },
  },
  {
    id: 'angles', group: 'numbers', title: 'Angle units', keywords: 'angle degrees radians gradians mils turns arcminutes arcseconds convert',
    desc: 'Degrees, radians (write π as "pi", e.g. pi/4), gradians, turns, NATO mils, arcminutes and arcseconds. Degrees can be typed as 12°30\'15" or 12 30 15.',
    inputs: [{ id: 'value', label: 'Angle', type: 'text', placeholder: 'e.g. 45 or 12°30\'15"' },
      { id: 'unit', label: 'Unit', type: 'select', options: [['deg', 'Degrees'], ['rad', 'Radians'], ['grad', 'Gradians'], ['turn', 'Turns'], ['mil', 'Mils (NATO, 6400)'], ['arcmin', 'Arcminutes'], ['arcsec', 'Arcseconds']], default: 'deg' }],
    run: ({ value, unit }) => {
      if (!value) return null;
      const v = parseAngle(value, unit);
      if (v === null) return { error: 'Could not read that angle.' };
      const fmt = (x) => String(Number(x.toPrecision(12)));
      const deg = convertAngle(v, unit, 'deg');
      const rows = [['Degrees', fmt(deg)], ['Degrees, minutes, seconds', degreesToDMS(deg)],
        ['Radians', fmt(convertAngle(v, unit, 'rad'))], ['Radians (× π)', `${fmt(deg / 180)} π`], ['Gradians', fmt(convertAngle(v, unit, 'grad'))],
        ['Turns', fmt(convertAngle(v, unit, 'turn'))], ['Mils (NATO, 6400)', fmt(convertAngle(v, unit, 'mil'))],
        ['Arcminutes', fmt(convertAngle(v, unit, 'arcmin'))], ['Arcseconds', fmt(convertAngle(v, unit, 'arcsec'))]];
      if (deg < 0 || deg >= 360) rows.splice(2, 0, ['Within one turn (0–360°)', fmt(((deg % 360) + 360) % 360)]);
      return { rows };
    },
  },
  {
    id: 'constants', chainInput: 'find', group: 'numbers', title: 'Digits of π, e, φ, γ', keywords: 'pi e phi golden ratio euler mascheroni gamma digits decimals constant',
    desc: 'The first 1000 decimals of π, e, the golden ratio φ and Euler\'s γ, worked out on the device. Position 1 is the first digit after the decimal point (π: 3.14159…, so position 1 is 1). Look up a position, or search for a digit sequence.',
    inputs: [{ id: 'constant', label: 'Constant', type: 'select', options: [['pi', 'π (pi)'], ['e', 'e (Euler\'s number)'], ['phi', 'φ (golden ratio)'], ['gamma', 'γ (Euler–Mascheroni)']], default: 'pi' },
      { id: 'position', label: 'Digit at position', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 100' },
      { id: 'find', label: 'Find the digits', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 1999' }],
    run: ({ constant, position, find }) => {
      const rows = [];
      if (position !== '') {
        const p = Number(position);
        if (!/^\d+$/.test(position.trim()) || p > MAX_DIGITS) return { error: tr('The position must be a whole number from 0 to {max}.', { max: MAX_DIGITS }) };
        rows.push(['Digit', digitAt(constant, p)]);
        if (p >= 1) {
          const { decimals } = constantDigits(constant);
          const from = Math.max(1, p - 5);
          rows.push(['Digits around it', `${decimals.slice(from - 1, p - 1)}[${decimals[p - 1]}]${decimals.slice(p, p + 5)}`]);
        }
      }
      if (find !== '') {
        const seq = find.replace(/[\s.,]/g, '');
        if (!/^\d+$/.test(seq)) return { error: 'Search for digits only.' };
        const hits = findDigits(constant, seq);
        rows.push(['Found at position', hits.length ? hits.join(', ') : tr('Not in the first {max} decimals', { max: MAX_DIGITS })]);
      }
      if (!rows.length) {
        const { whole, decimals } = constantDigits(constant, 100);
        rows.push(['First 100 decimals', `${whole}.${decimals}`]);
      }
      return { rows };
    },
  },
  {
    id: 'fibonacci', group: 'numbers', title: 'Fibonacci and Lucas', keywords: 'fibonacci lucas sequence golden numbers',
    desc: 'Fibonacci (0, 1, 1, 2, 3, 5…) and Lucas (2, 1, 3, 4, 7…) numbers: the number at a position, the position of a number, or a list. Positions up to 5000 (the first one is 0).',
    inputs: [{ id: 'mode', label: 'What to find', type: 'select', options: [['at', 'Number at a position'], ['of', 'Position of a number'], ['list', 'List the first numbers']], default: 'at' },
      { id: 'n', label: 'Number', type: 'text', inputmode: 'numeric', placeholder: 'e.g. 20' }],
    run: ({ mode, n }) => {
      if (n === '') return null;
      const s = n.trim();
      if (!/^\d+$/.test(s)) return { error: 'Type a whole number, zero or more.' };
      if (mode === 'of') {
        if (s.length > 1000) return { error: 'That number is too long.' };
        const f = fibonacciIndex(BigInt(s)); const l = lucasIndex(BigInt(s));
        return { rows: [['Position in the Fibonacci sequence', f === null ? tr('Not a Fibonacci number') : String(f)], ['Position in the Lucas sequence', l === null ? tr('Not a Lucas number') : String(l)]] };
      }
      const k = Number(s);
      if (mode === 'list') {
        if (k < 1 || k > 60) return { error: 'Ask for between 1 and 60 numbers.' };
        return { table: { head: ['Position', 'Fibonacci', 'Lucas'], rows: Array.from({ length: k }, (_, i) => [String(i), String(fibonacci(i)), String(lucas(i))]) } };
      }
      if (k > MAX_FIB_INDEX) return { error: tr('The position can be at most {max}.', { max: MAX_FIB_INDEX }) };
      const f = String(fibonacci(k)); const l = String(lucas(k));
      return { rows: [['Fibonacci number', f], ['Lucas number', l], ['Digits (Fibonacci / Lucas)', `${f.length} / ${l.length}`]] };
    },
  },
  {
    id: 'dates', group: 'numbers', title: 'Dates', keywords: 'date day of year weekday julian day number week calendar days between',
    desc: 'Day of the year, weekday, week number and Julian date for a date (2026-12-08, 8.12.2026 or 20261208, day first with dots or slashes). Add a second date to count the days between. Dates before 15 October 1582 are counted in the Gregorian calendar extended backwards, not the Julian calendar used then.',
    inputs: [{ id: 'date', label: 'Date', type: 'text', placeholder: 'e.g. 2026-12-08' },
      { id: 'other', label: 'Second date (optional)', type: 'text', placeholder: 'e.g. 2027-06-21' }],
    run: ({ date, other }) => {
      if (!date) return null;
      const d = parseDate(date);
      if (!d) return { error: 'Could not read the date. Use 2026-12-08 or 8.12.2026.' };
      const i = dateInfo(d);
      const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
      const rows = [['Weekday', tr(days[i.weekday])], ['Day of the year', `${i.dayOfYear} / ${i.daysInYear}`],
        ['Week number (ISO)', `${i.isoYear}-W${String(i.isoWeek).padStart(2, '0')}`], ['Leap year', tr(i.leap ? 'Yes' : 'No')],
        ['Julian date (00:00 UT)', String(i.julianDate)], ['Julian day number (noon)', String(i.julianDayNumber)], ['Modified Julian date', String(i.modifiedJulianDate)]];
      if (other) {
        const o = parseDate(other);
        if (!o) return { error: 'Could not read the second date.' };
        const diff = daysBetween(d, o);
        const abs = Math.abs(diff);
        rows.push(['Days to the second date', String(diff)], ['Weeks and days', `${Math.floor(abs / 7)} + ${abs % 7}`]);
      }
      return { rows };
    },
  },
  // ----- Resistors, colours and elements (F-030) -----
  {
    id: 'resistor', group: 'numbers', title: 'Resistor colour code', pad: 'resistor', chainInput: 'text',
    keywords: 'resistor colour color code bands ohm tolerance electronics e series',
    desc: 'Colour bands to ohms with tolerance (3 to 6 bands), or a value like 4.7k to its bands. Read from the end where the bands sit closest together; gold or silver is last. Colour names in English or Swedish.',
    inputs: [
      { id: 'text', label: 'Colours or value', type: 'textarea', placeholder: 'e.g. brown black red gold, or 4.7k' },
      { id: 'bands', label: 'Bands (for a value)', type: 'select', options: [['auto', 'Automatic'], ['4', '4 bands'], ['5', '5 bands'], ['6', '6 bands']], default: 'auto' },
      { id: 'tolerance', label: 'Tolerance (for a value)', type: 'select', options: TOLERANCES.map((v) => [String(v), `±${v} %`]), default: '5' },
      { id: 'tempco', label: 'Temperature coefficient in ppm/K (6 bands)', type: 'select', options: TEMPCOS.map((v) => [String(v), String(v)]), default: '100' },
    ],
    run: ({ text, bands, tolerance, tempco }) => {
      if (!text.trim()) return null;
      const dec = getLang() === 'sv' ? ',' : '.';
      const pct = (v) => `${String(v).replace('.', dec)} %`;
      const parsed = parseBands(text);
      if (parsed.ids.length && !parsed.unknown.length) {
        const r = decodeBands(parsed.ids);
        if (r.error) return { error: r.error };
        const rows = [['Value', formatOhms(r.ohms, dec)], ['Tolerance', `±${pct(r.tolerance)}`],
          ['Range', `${formatOhms(r.min, dec)} – ${formatOhms(r.max, dec)}`]];
        if (r.tempco !== null) rows.push(['Temperature coefficient', `${r.tempco} ppm/K`]);
        rows.push(['Colours', r.bands.map((b) => tr(b)).join(' ')]);
        return { rows, visual: { type: 'resistor', bands: r.bands }, note: r.reversed ? tr('The bands were read from the other end, because gold or silver cannot be the first band.') : '' };
      }
      const counts = bands === 'auto' ? [4, 5] : [Number(bands)];
      const rows = []; let first = null; let lastError = null;
      for (const n of counts) {
        const r = encodeValue(text, n, Number(tolerance), Number(tempco));
        if (r.error) { lastError = r.error; continue; }
        first = first || r.bands;
        // ±20 % has no colour, so a "4-band" value then has 3 bands.
        rows.push([`${r.bands.length} bands`, r.bands.map((b) => tr(b)).join(' ')]);
      }
      if (!rows.length) return { error: parsed.ids.length ? tr('Unknown colour: {list}', { list: parsed.unknown.join(' ') }) : lastError };
      return { rows, visual: { type: 'resistor', bands: first } };
    },
  },
  {
    id: 'colour', group: 'numbers', title: 'Colour converter', pad: 'colour', chainInput: 'text',
    keywords: 'colour color hex rgb hsl css name convert nearest swatch html',
    desc: 'Hex, RGB, HSL and the 148 CSS colour names, with a swatch and the nearest named colour. The names are the English CSS names; there are no Swedish colour names here.',
    inputs: [{ id: 'text', label: 'Colour', type: 'text', placeholder: 'e.g. #ff8800, rgb(255, 136, 0), hsl(32, 100%, 50%) or tomato' }],
    run: ({ text }) => {
      if (!text.trim()) return null;
      const p = parseColour(text);
      if (p.error) return { error: p.error };
      const d = describeColour(p.rgb);
      const near = d.nearest.map((c) => `${c.name} (${c.hex})`);
      const rows = [['Hex', d.hex], ['RGB', d.rgbText], ['HSL', d.hslText]];
      if (d.names.length) rows.push(['CSS name', d.names.join(' = ')]);
      else rows.push(['Nearest CSS name', near[0]], ['Next closest', near.slice(1).join(', ')]);
      return { rows, visual: { type: 'swatch', hex: d.hex, hex2: d.names.length ? null : d.nearest[0].hex, label: d.hex, label2: d.nearest[0].name } };
    },
  },
  {
    id: 'elements', group: 'numbers', title: 'Elements ↔ numbers', chainInput: 'text',
    keywords: 'periodic table elements chemistry atomic number symbol element spelling words',
    desc: 'Element numbers to symbols (6 8 → C O) and words to element numbers (CO → 6 8, or 27 for cobalt). Several ways are shown when a word can be split in more than one way.',
    inputs: [{ id: 'text', label: 'Numbers or symbols', type: 'textarea', placeholder: 'e.g. 6 8, or CO' }],
    run: ({ text }) => {
      const s = text.trim();
      if (!s) return null;
      if (/^[\d\s,;.-]+$/.test(s)) {
        const nums = s.split(/[\s,;.-]+/).filter(Boolean).map(Number);
        if (nums.some((n) => n < 1 || n > 118)) return { error: 'Element numbers go from 1 to 118.' };
        const els = nums.map((n) => elementByNumber(n));
        return { rows: [['Symbols', els.map((e) => e.symbol).join(' ')], ['Symbols joined', els.map((e) => e.symbol).join('')],
          ['Names', els.map((e) => e.en).join(', ')], ['Swedish names', els.map((e) => e.sv).join(', ')]] };
      }
      const rows = []; const missing = [];
      for (const word of s.split(/[\s,;]+/).filter(Boolean)) {
        const letters = word.replace(/[^A-Za-z]/g, '');
        if (/\d/.test(word) || !letters) { missing.push(word); continue; }
        const ways = splitIntoElements(letters, 8);
        if (!ways.length) { missing.push(word); continue; }
        for (const way of ways) rows.push([way.join(' '), way.map((sym) => elementBySymbol(sym).number).join(' ')]);
      }
      if (!rows.length) return { error: 'This cannot be written with element symbols.' };
      // A table, not rows: row labels are translated, and a symbol like "No" must stay as it is.
      return { table: { head: ['Symbols', 'Numbers'], rows }, note: missing.length ? tr('Not possible with element symbols: {list}', { list: missing.join(' ') }) : '' };
    },
  },

  // ----- Extras (F-017): sudoku, QR code generator, log sheet. Their pages are drawn by js/ui/extras.js. -----
  {
    id: 'sudoku', group: 'numbers', title: 'Sudoku solver', custom: 'sudoku', chainInput: 'text',
    keywords: 'sudoku solver grid 9x9 puzzle number place',
    desc: 'Type the given digits into the grid, or paste all 81 at once (0 or . for blanks). The solver says when there is no solution or more than one.',
    inputs: [{ id: 'text', label: '81 digits', type: 'textarea', placeholder: 'e.g. 003020600900305001…' }],
  },
  {
    id: 'qrcode', group: 'other', title: 'QR code generator', custom: 'qrcode', chainInput: 'text',
    keywords: 'qr code generator make create 2d barcode link',
    desc: 'Turns a text or a link into a QR code. More error correction gives a bigger code that can still be read when it is dirty or partly damaged. Save it as SVG or PNG.',
    inputs: [{ id: 'text', label: 'Text or link', type: 'textarea', placeholder: 'e.g. https://coord.info/GC1A2B3' },
      { id: 'ecc', label: 'Error correction', type: 'select', options: [['L', 'Low (7 %)'], ['M', 'Medium (15 %)'], ['Q', 'Quartile (25 %)'], ['H', 'High (30 %)']], default: 'M' }],
  },
  {
    id: 'logsheet', group: 'other', title: 'Log sheet generator', custom: 'logsheet', chainInput: 'name',
    keywords: 'log sheet logbook log strip print cache owner hide container',
    desc: 'A printable log for your own cache: its name, GC code, a note, and lines, a table, boxes or strips to roll up for a small container.',
    inputs: [
      { id: 'name', label: 'Cache name', type: 'text', placeholder: 'e.g. The old oak' },
      { id: 'code', label: 'GC code', type: 'text', placeholder: 'e.g. GC1A2B3' },
      { id: 'owner', label: 'Note on the sheet (optional)', type: 'textarea', placeholder: 'e.g. Well found! Please put the cache back as you found it.' },
      { id: 'qr', label: 'QR code with a link to the cache page', type: 'checkbox', default: '1' },
      { id: 'layout', label: 'Layout', type: 'select', options: [['lines', 'Lines'], ['table', 'Table: date, name, comment'], ['boxes', 'Boxes for stamps'], ['strips', 'Strips to cut out and roll up']], default: 'lines' },
      { id: 'columns', label: 'Columns', type: 'select', options: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']], default: '1' },
      { id: 'rows', label: 'Rows per column', type: 'select', options: [['0', 'Fill the page'], ...['5', '8', '10', '12', '15', '20', '25', '30', '40'].map((n) => [n, n])], default: '0' },
      { id: 'page', label: 'Page size', type: 'select', options: [['a4', 'A4'], ['letter', 'US Letter'], ['a5', 'A5']], default: 'a4' },
      { id: 'lang', label: 'Sheet language', type: 'select', options: [['en', 'English'], ['sv', 'Swedish']], default: 'en' },
    ],
  },

  // ----- Symbols -----
  {
    id: 'morse', group: 'symbols', title: 'Morse code', keywords: 'morse dots dashes',
    desc: 'Both ways. Separate letters with spaces and words with / .',
    inputs: [{ ...TEXT_INPUT, label: 'Morse or text', placeholder: 'e.g. ... --- ...' }],
    run: ({ text }) => (text ? { text: looksLikeMorse(text) ? decodeMorse(text) : encodeMorse(text) } : null),
  },
  {
    id: 'nato', group: 'symbols', title: 'NATO alphabet', keywords: 'nato phonetic alfa bravo spelling',
    desc: 'Alfa Bravo Charlie ↔ ABC.',
    inputs: [{ ...TEXT_INPUT, label: 'Words or letters' }],
    run: ({ text }) => {
      if (!text) return null;
      const words = text.trim().split(/\s+/);
      if (words.length > 1 || words[0].length > 3) {
        const decoded = decodeNato(text);
        if (!decoded.includes('[')) return { text: decoded };
      }
      const map = new Map(NATO);
      return { text: [...text.toUpperCase()].filter((c) => /\S/.test(c)).map((c) => map.get(c) ?? c).join(' ') };
    },
  },

  // Symbol alphabets (F-009): tap the symbols to decode, or type text to see it in symbols.
  ...[
    ['pigpen', 'Pigpen cipher', 'pigpen freemason masonic grid tic-tac-toe cipher symbols',
      'The freemasons\' cipher: letters in grids and X shapes; the second grid and the second X have dots. Å, Ä and Ö are not part of it.'],
    ['templar', 'Templar cipher', 'templar knights maltese cross cipher symbols',
      'Angles, triangles and points from the Maltese cross, some with a dot. J is written as I. Some charts swap K and L or E and H. Å, Ä and Ö are not part of it.'],
    ['braille', 'Braille', 'braille blind six dots raised',
      'Raised dots in a cell of six. Letters A–Z only (no digits or contractions); Å, Ä and Ö are not included.'],
    ['moon', 'Moon type', 'moon type embossed blind raised letters',
      'William Moon\'s raised letters for the blind, simplified from the Latin letters. Å, Ä and Ö are not part of it.'],
    ['semaphore', 'Semaphore', 'semaphore flags arms signalling',
      'Two flags held in different directions, seen from the front. Å, Ä and Ö are not part of it.'],
    ['signalflags', 'Signal flags', 'maritime signal flags ics international code nautical sea boat flag',
      'The flags of the International Code of Signals, one for each letter. Å, Ä and Ö are not part of it.'],
    ['runes', 'Runes (Elder Futhark)', 'runes rune futhark viking norse',
      'The 24 runes of the elder futhark. TH, NG and Ï have runes of their own; C, Q, V, X, Y, Å, Ä and Ö have none (puzzles often use K for C and Q, and W for V).'],
    ['dancingmen', 'Dancing men', 'dancing men sherlock holmes conan doyle stick figures',
      'From the Sherlock Holmes story. F, J, K, Q, U, W, X and Z are not in the story and follow the set most puzzles use. In the story a figure holding a flag ends a word. Å, Ä and Ö are not part of it.'],
    ['fingeralphabet', 'Finger alphabet (ASL)', 'finger alphabet sign language fingerspelling asl hand signs',
      'The American one-hand finger alphabet, the one most puzzles use, drawn simply. J and Z move (shown with an arrow). The Swedish hand alphabet is different. Å, Ä and Ö are not included.'],
    ['maya', 'Maya numerals', 'maya mayan numerals numbers dots bars base 20 vigesimal',
      'A dot is 1, a bar is 5 and the shell is 0, from 0 to 19. Bigger numbers are stacked: each step up is worth 20 times more. Type numbers to see them as Maya numerals.'],
    ['hexahue', 'Hexahue', 'hexahue colour colours blocks squares six cells 2x3 color code',
      'Each letter is a block of six coloured squares, two wide and three tall, read row by row. Digits use white, grey and black. Å, Ä and Ö are not part of it.'],
    ['sevensegment', 'Seven-segment display', 'seven segment display lcd led digits calculator 7 segment',
      'The lit segments of a digital display: digits and the letters a display can show. Tap segments to find the character. O, I, S and Z are shown like the digits 0, 1, 5 and 2. Å, Ä and Ö are not part of it.'],
  ].map(([id, title, keywords, desc]) => ({
    id, group: 'symbols', title, keywords, desc, symbols: id, ...(id === 'sevensegment' ? { pad: 'segments' } : {}),
    inputs: [id === 'maya'
      ? { id: 'text', label: 'Numbers', type: 'textarea', placeholder: 'Tap the numbers below, or type e.g. 365' }
      : { id: 'text', label: 'Text', type: 'textarea', placeholder: id === 'sevensegment' ? 'Tap the segments or characters below, or type text' : 'Tap the symbols below, or type text' }],
    run: ({ text }) => symbolResult(id, text),
  })),
  {
    id: 'symbolsearch', group: 'symbols', title: 'Find a symbol by its look', custom: 'symbolsearch', inputs: [],
    keywords: 'symbol identify unknown alphabet appearance look shape search which cipher',
    desc: 'Pick what an unknown symbol looks like – dots, lines, a flag, a figure – to see which alphabet it belongs to and what it means.',
    run: () => null,
  },

  {
    id: 'keyboard', group: 'symbols', title: 'Keyboard layouts', chainInput: 'text',
    keywords: 'keyboard layout dvorak colemak qwerty swedish typed wrong layout',
    desc: 'Text typed with one keyboard layout and read as another: every key keeps its place, only its letter changes. Handles QWERTY (US), Dvorak, Colemak and Swedish QWERTY.',
    inputs: [{ id: 'text', label: 'Text', type: 'textarea', placeholder: 'Type or paste here' },
      { id: 'from', label: 'Typed on', type: 'select', options: LAYOUT_IDS.map((id) => [id, LAYOUTS[id].name]), default: 'qwerty' },
      { id: 'to', label: 'Read as', type: 'select', options: [...LAYOUT_IDS.map((id) => [id, LAYOUTS[id].name]), ['all', 'All other layouts']], default: 'dvorak' }],
    run: ({ text, from, to }, ctx = {}) => {
      if (!text) return null;
      if (to === 'all') {
        const rows = LAYOUT_IDS.filter((id) => id !== from).map((id) => [LAYOUTS[id].name, convertLayout(text, from, id)]);
        return { rows, likely: likelyRow(rows.map((r) => r[1]), ctx.languages) };
      }
      if (from === to) return { error: 'Pick two different layouts.' };
      return { text: convertLayout(text, from, to) };
    },
  },
  {
    id: 'keyshift', group: 'symbols', title: 'Shifted keys (QWERTY)', chainInput: 'text',
    keywords: 'keyboard shift one key left right up down neighbour neighbor qwerty typed offset',
    desc: 'A common puzzle trick: every letter is the key next to the intended one on a QWERTY keyboard. Shows the text with each key replaced by its neighbour; a key without a neighbour stays as typed.',
    inputs: [{ id: 'text', label: 'Text', type: 'textarea', placeholder: 'Type or paste here' },
      { id: 'direction', label: 'Take the key', type: 'select', options: [['all', 'In all four directions'], ['left', 'To the left'], ['right', 'To the right'], ['up', 'Above'], ['down', 'Below']], default: 'all' }],
    run: ({ text, direction }, ctx = {}) => {
      if (!text) return null;
      const names = { left: 'Key to the left', right: 'Key to the right', up: 'Key above', down: 'Key below' };
      if (direction === 'all') {
        const rows = Object.entries(names).map(([d, label]) => [label, shiftKeys(text, d)]);
        return { rows, likely: likelyRow(rows.map((r) => r[1]), ctx.languages) };
      }
      return { text: shiftKeys(text, direction) };
    },
  },

  // ----- Image & audio (F-015): pages of their own in js/ui/media.js; files, camera and
  // microphone are used only on the device and only after a tap. -----
  ...[
    ['exif', 'Picture information (EXIF)', 'exif metadata picture photo image gps position camera date comment xmp hidden text strings file',
      'Reads what a picture file says about itself: camera, date, GPS position, comments and other text (EXIF, XMP, PNG and GIF text). Also lists the readable text in the whole file and any data glued on after the picture. The file stays on this device.'],
    ['imagelayers', 'Colour layers and hidden text', 'steganography stego hidden text colour color channel red green blue bit plane lsb invert contrast levels picture image',
      'Shows a picture one colour channel or bit plane at a time, inverted, with stronger contrast or in false colours – text drawn in almost the same colour as the background shows up. Also looks for text hidden in the lowest bits. The picture stays on this device.'],
    ['qrscan', 'QR and barcode reader', 'qr code barcode scan scanner camera ean upc code 128 code 39 read picture',
      'Reads QR codes and barcodes (EAN, UPC, Code 128, Code 39) from a picture or with the camera. The camera is used only while you scan; nothing is saved or sent.'],
    ['spectrogram', 'Spectrogram', 'spectrogram spectrum audio sound frequency hidden picture text fft wav mp3',
      'Draws a sound file as frequencies over time. Text and pictures hidden in a sound show up as shapes; zoom in to read them. The sound stays on this device.'],
    ['dtmf', 'DTMF tones', 'dtmf phone keypad tones touch tone dial beeps audio microphone decode play',
      'Phone keypad tones: decodes them from a sound file or the microphone, and plays the tones for keys you type. The microphone is used only while you listen; nothing is recorded or sent.'],
    ['morseaudio', 'Morse from audio', 'morse audio sound beeps microphone listen decode cw radio tone',
      'Turns Morse beeps into text, from a sound file or the microphone. The speed and the tone are found by themselves. The microphone is used only while you listen; nothing is recorded or sent.'],
  ].map(([id, title, keywords, desc]) => ({ id, group: 'media', title, keywords, desc, media: id, inputs: [], run: () => null })),

  // ----- Words -----
  {
    id: 'wordvalue', group: 'words', title: 'Word value', keywords: 'word value sum a=1 letters',
    desc: 'Adds up A = 1, B = 2 … for each word and the whole text.',
    inputs: [TEXT_INPUT, ALPHABET_INPUT],
    run: ({ text, alphabet }) => {
      if (!text) return null;
      const rows = text.trim().split(/\s+/).map((w) => [w, String(wordValue(w, alphabet))]);
      const total = wordValue(text, alphabet);
      rows.push(['Total', String(total)], ['Digit sum of total', String(digitSum(total))]);
      return { table: { head: ['Word', 'Value'], rows } };
    },
  },

  {
    id: 'wordpattern', group: 'words', title: 'Pattern search', keywords: 'pattern search wildcard crossword missing letters repeat ABCCA find word',
    desc: 'Finds words that fit a pattern, e.g. ?A??E (? is any letter, * any run of letters). Or switch to repeat patterns like ABCCA, where equal letters stand for equal letters. Uses our own list of about 1 700 English and 1 200 Swedish common words, so rare words and names are missing. At most 300 are shown.',
    inputs: [{ id: 'pattern', label: 'Pattern', type: 'text', placeholder: 'e.g. ?A??E' },
      { id: 'language', label: 'Language', type: 'select', options: [['en', 'English'], ['sv', 'Swedish']], default: 'en' },
      { id: 'mode', label: 'Letters in the pattern', type: 'select', options: [['fixed', 'Mean themselves (? = any)'], ['repeat', 'Stand for any letter (ABCCA)']], default: 'fixed' }],
    run: ({ pattern, language, mode }) => {
      if (!pattern) return null;
      const r = findPattern(pattern, { language, mode });
      if (r.error) return { error: 'Use letters, ? and * in the pattern.' };
      if (!r.total) return { error: 'No word in the built-in list fits.' };
      // Words first, so "Copy first line" copies them.
      const rows = [['Words', r.words.join(' ')], ['Matches', String(r.total)]];
      if (r.total > r.words.length) rows.push(['Shown', tr('the first {n}', { n: r.words.length })]);
      return { rows };
    },
  },
  {
    id: 'anagram', group: 'words', title: 'Anagrams', keywords: 'anagram scrambled letters rearrange words from letters blank',
    desc: 'Words made from the given letters. Type ? for a blank (any letter). "Use all letters" finds true anagrams; "Use some letters" also finds shorter words. Uses our own list of about 1 700 English and 1 200 Swedish common words, so rare words are missing. At most 300 are shown.',
    inputs: [{ id: 'letters', label: 'Letters', type: 'text', placeholder: 'e.g. LISTEN' },
      { id: 'language', label: 'Language', type: 'select', options: [['en', 'English'], ['sv', 'Swedish']], default: 'en' },
      { id: 'mode', label: 'Words that', type: 'select', options: [['exact', 'Use all letters'], ['sub', 'Use some letters']], default: 'exact' }],
    run: ({ letters, language, mode }) => {
      if (!letters) return null;
      const r = findAnagrams(letters, { language, mode });
      if (r.error === 'long') return { error: 'Too many letters (the limit is 30).' };
      if (r.error) return { error: 'Use only letters and ? for blanks.' };
      if (!r.total) return { error: 'No word in the built-in list fits.' };
      // Words first, so "Copy first line" copies them.
      const rows = [];
      if (mode === 'sub') {
        const byLength = new Map();
        for (const w of r.words) byLength.set(w.length, [...(byLength.get(w.length) || []), w]);
        for (const [len, words] of byLength) rows.push([tr('{n} letters', { n: len }), words.join(' ')]);
      } else rows.push(['Words', r.words.join(' ')]);
      rows.push(['Matches', String(r.total)]);
      if (r.total > r.words.length) rows.push(['Shown', tr('the first {n}', { n: r.words.length })]);
      return { rows };
    },
  },
  // ----- Coordinates -----
  {
    id: 'convert', group: 'coords', title: 'Convert coordinates', keywords: 'convert coordinates dmm dms decimal sweref rt90 utm format rd rijksdriehoek dutch grid netherlands amersfoort',
    desc: 'Type a coordinate in any common way, or grid numbers for SWEREF 99 TM, RT90 or the Dutch RD grid.',
    inputs: [{ id: 'text', label: 'Coordinate', type: 'text', placeholder: 'e.g. N 59° 51.787 E 017° 38.164' },
      { id: 'system', label: 'Written as', type: 'select', options: [['auto', 'Latitude/longitude'], ['sweref99tm', 'SWEREF 99 TM (north east)'], ['rt90', 'RT90 2.5 gon V (X Y)'], ['rd', 'RD, Dutch grid (X Y)']], default: 'auto' }],
    run: ({ text, system }) => {
      if (!text) return null;
      let p;
      if (system === 'auto') p = parseCoordinate(text);
      else if (system === 'rd') {
        // RD (F-017): X (east) is always the smaller number in the Netherlands.
        const g = parseGrid(text);
        const rd = g && { x: g.east, y: g.north };
        if (!rd || !isRD(rd)) return { error: 'RD is two numbers for the Netherlands: X (about 0–300 000) and Y (about 300 000–620 000).' };
        p = fromRD(rd);
      } else {
        const g = parseGrid(text);
        // Grid numbers must fall inside Sweden's grid, or the conversion means nothing.
        const okN = g && g.north > 6100000 && g.north < 7700000;
        const okE = g && (system === 'rt90' ? g.east > 1200000 && g.east < 1900000 : g.east > 200000 && g.east < 1000000);
        if (!okN || !okE) return { error: system === 'rt90' ? 'RT90 is two numbers for Sweden: X (about 6 100 000–7 700 000) and Y (about 1 200 000–1 900 000).' : 'SWEREF 99 TM is two numbers for Sweden: north (about 6 100 000–7 700 000) and east (about 200 000–1 000 000).' };
        p = fromGrid(g, GRIDS[system]);
      }
      if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return { error: 'Could not read that coordinate.' };
      const rows = [['Degrees and minutes', formatDMM(p)], ['Degrees, minutes, seconds', formatDMS(p)], ['Decimal degrees', formatDD(p)]];
      // The Swedish grids only make sense in and around Sweden.
      if (p.lat > 54 && p.lat < 70 && p.lon > 9 && p.lon < 26) {
        const s = toGrid(p, GRIDS.sweref99tm);
        const r = toGrid(p, GRIDS.rt90);
        rows.push(['SWEREF 99 TM', `N ${Math.round(s.north)} E ${Math.round(s.east)}`], ['RT90 2.5 gon V', `X ${Math.round(r.north)} Y ${Math.round(r.east)}`]);
      }
      if (inRDArea(p)) {
        const rd = toRD(p);
        rows.push(['RD (Dutch grid)', `X ${Math.round(rd.x)} Y ${Math.round(rd.y)}`]);
      }
      if (p.lat >= -80 && p.lat <= 84) {
        const u = toUTM(p);
        if (Number.isFinite(u.north) && Number.isFinite(u.east)) rows.push(['UTM', `${u.zone}${u.band} ${Math.round(u.east)} ${Math.round(u.north)}`]);
      }
      return { point: p, rows };
    },
  },
  {
    id: 'projection', group: 'coords', title: 'Projection', keywords: 'projection project bearing distance waypoint',
    desc: 'The point a distance away in a direction from a start point.',
    inputs: [{ id: 'from', label: 'From', type: 'text', placeholder: 'e.g. N 59° 51.787 E 017° 38.164' },
      { id: 'bearing', label: 'Bearing (degrees)', type: 'text', inputmode: 'decimal', placeholder: 'e.g. 245' },
      { id: 'distance', label: 'Distance', type: 'text', inputmode: 'decimal', placeholder: 'e.g. 120' },
      { id: 'unit', label: 'Unit', type: 'select', options: [['m', 'metres'], ['km', 'kilometres'], ['ft', 'feet'], ['mi', 'miles']], default: 'm' }],
    run: ({ from, bearing, distance, unit }) => {
      if (!from || bearing === '' || distance === '') return null;
      const p = parseCoordinate(from);
      const b = Number(String(bearing).replace(',', '.'));
      const d = Number(String(distance).replace(',', '.')) * ({ m: 1, km: 1000, ft: 0.3048, mi: 1609.344 }[unit] || 1);
      if (!p) return { error: 'Could not read the start coordinate.' };
      if (!Number.isFinite(b) || !Number.isFinite(d)) return { error: 'Bearing and distance must be numbers.' };
      const q = project(p, b, d);
      return { point: q, rows: [['Result', formatDMM(q)], ['Decimal', formatDD(q)]] };
    },
  },
  {
    id: 'distance', group: 'coords', title: 'Distance and bearing', keywords: 'distance bearing azimuth between two points',
    desc: 'How far, and in which direction, between two points.',
    inputs: [{ id: 'a', label: 'From', type: 'text', placeholder: 'First coordinate' }, { id: 'b', label: 'To', type: 'text', placeholder: 'Second coordinate' }],
    run: ({ a, b }) => {
      if (!a || !b) return null;
      const p = parseCoordinate(a); const q = parseCoordinate(b);
      if (!p || !q) return { error: tr(!p ? 'Could not read the first coordinate.' : 'Could not read the second coordinate.') };
      const r = inverse(p, q);
      return { rows: [['Distance', `${formatDistance(r.distance)} (${r.distance.toFixed(1)} m)`], ['Bearing there', `${r.initialBearing.toFixed(1)}°`], ['Bearing back', `${((r.finalBearing + 180) % 360).toFixed(1)}°`]] };
    },
  },
  {
    id: 'midpoint', group: 'coords', title: 'Midpoint', keywords: 'midpoint middle halfway between',
    desc: 'The point halfway between two coordinates.',
    inputs: [{ id: 'a', label: 'First', type: 'text', placeholder: 'First coordinate' }, { id: 'b', label: 'Second', type: 'text', placeholder: 'Second coordinate' }],
    run: ({ a, b }) => {
      if (!a || !b) return null;
      const p = parseCoordinate(a); const q = parseCoordinate(b);
      if (!p || !q) return { error: tr(!p ? 'Could not read the first coordinate.' : 'Could not read the second coordinate.') };
      const m = midpoint(p, q);
      return { point: m, rows: [['Midpoint', formatDMM(m)], ['Distance to each', formatDistance(inverse(p, m).distance)]] };
    },
  },
  {
    id: 'antipode', group: 'coords', title: 'Antipode', keywords: 'antipode opposite side of the earth',
    desc: 'The point on the exact opposite side of the Earth.',
    inputs: [{ id: 'text', label: 'Coordinate', type: 'text', placeholder: 'e.g. N 59° 51.787 E 017° 38.164' }],
    run: ({ text }) => {
      if (!text) return null;
      const p = parseCoordinate(text);
      if (!p) return { error: 'Could not read that coordinate.' };
      const q = antipode(p);
      return { point: q, rows: [['Antipode', formatDMM(q)], ['Decimal', formatDD(q)]] };
    },
  },
  {
    id: 'lineintersect', group: 'coords', title: 'Intersection of lines', keywords: 'intersection lines bearing cross two points triangulate',
    desc: 'Where two lines cross. Describe each line by a point and a bearing, or by two points: write a number (degrees) or a second coordinate in the second box. The crossing nearest the points is given.',
    inputs: [{ id: 'p1', label: 'Line 1: point', type: 'text', placeholder: 'e.g. N 59° 51.787 E 017° 38.164' },
      { id: 'd1', label: 'Line 1: bearing or second point', type: 'text', placeholder: 'e.g. 245 or a coordinate' },
      { id: 'p2', label: 'Line 2: point', type: 'text', placeholder: 'e.g. N 59° 52.100 E 017° 38.900' },
      { id: 'd2', label: 'Line 2: bearing or second point', type: 'text', placeholder: 'e.g. 310 or a coordinate' }],
    run: ({ p1, d1, p2, d2 }) => {
      if (!p1 || !d1 || !p2 || !d2) return null;
      const l1 = readLine(p1, d1); const l2 = readLine(p2, d2);
      for (const l of [l1, l2]) if (l.error) return { error: l.error };
      const r = intersectLines(l1, l2);
      if (r.error) return { error: 'The lines are parallel, the same line, or cross only very far away.' };
      const side = (s) => `${formatDistance(Math.abs(s))} ${tr(s < 0 ? 'behind the start' : 'ahead')}`;
      return { point: r.point, rows: [['Crossing', formatDMM(r.point)], ['Decimal', formatDD(r.point)],
        ['From the start of line 1', side(r.along[0])], ['From the start of line 2', side(r.along[1])]] };
    },
  },
  {
    id: 'circleintersect', group: 'coords', title: 'Intersection of circles', keywords: 'intersection circles radius distance two points trilateration',
    desc: 'Where two circles cross: the points that are exactly the first distance from the first centre and the second distance from the second. "Show on map" shows the first point.',
    inputs: [{ id: 'c1', label: 'Circle 1: centre', type: 'text', placeholder: 'e.g. N 59° 51.787 E 017° 38.164' },
      { id: 'r1', label: 'Circle 1: radius', type: 'text', inputmode: 'decimal', placeholder: 'e.g. 500' },
      { id: 'c2', label: 'Circle 2: centre', type: 'text', placeholder: 'e.g. N 59° 52.100 E 017° 38.900' },
      { id: 'r2', label: 'Circle 2: radius', type: 'text', inputmode: 'decimal', placeholder: 'e.g. 650' },
      { id: 'unit', label: 'Unit', type: 'select', options: [['m', 'metres'], ['km', 'kilometres'], ['ft', 'feet'], ['mi', 'miles']], default: 'm' }],
    run: ({ c1, r1, c2, r2, unit }) => {
      if (!c1 || !c2 || r1 === '' || r2 === '') return null;
      const a = parseCoordinate(c1); const b = parseCoordinate(c2);
      if (!a || !b) return { error: tr(!a ? 'Could not read the first coordinate.' : 'Could not read the second coordinate.') };
      const k = { m: 1, km: 1000, ft: 0.3048, mi: 1609.344 }[unit] || 1;
      const ra = Number(String(r1).replace(',', '.')) * k; const rb = Number(String(r2).replace(',', '.')) * k;
      if (!Number.isFinite(ra) || !Number.isFinite(rb) || ra <= 0 || rb <= 0) return { error: 'The radii must be numbers above zero.' };
      const r = intersectCircles(a, ra, b, rb);
      const errors = { same: 'The circles have the same centre.', apart: 'The circles do not meet: they are too far apart.', inside: 'The circles do not meet: one lies inside the other.', radius: 'The radii must be numbers above zero.', nosolve: 'Could not work out where the circles meet.' };
      if (r.error) return { error: errors[r.error] };
      const rows = [];
      r.points.forEach((p, i) => rows.push([r.points.length === 1 ? 'Point (the circles touch)' : (i ? 'Second point' : 'First point'), formatDMM(p)], ['Decimal', formatDD(p)]));
      return { point: r.points[0], rows };
    },
  },
  {
    id: 'incomplete', group: 'coords', title: 'Incomplete coordinates', keywords: 'incomplete coordinates unknown digits question mark missing letters mystery candidates',
    desc: 'Lists every coordinate that fits when some digits are unknown. Write each unknown digit as ? or as a letter (the same letter is the same digit everywhere). Give a reference point and a distance to keep only the nearby ones.',
    inputs: [{ id: 'text', label: 'Coordinate with unknown digits', type: 'text', placeholder: 'e.g. N 59° 5?.4?2 E 017° 3?.?17' },
      { id: 'ref', label: 'Reference coordinate (optional)', type: 'text', placeholder: 'e.g. N 59° 51.787 E 017° 38.164' },
      { id: 'max', label: 'Largest distance in metres (optional)', type: 'text', inputmode: 'decimal', placeholder: 'e.g. 5000' }],
    run: ({ text, ref, max }) => {
      if (!text.trim()) return null;
      let reference = null; let maxDistance = null;
      if (ref.trim()) {
        reference = parseCoordinate(ref);
        if (!reference) return { error: 'Could not read the reference coordinate.' };
      }
      if (max.trim()) {
        maxDistance = Number(max.replace(',', '.').replace(/\s/g, ''));
        if (!Number.isFinite(maxDistance) || maxDistance < 0) return { error: 'The distance must be a number of metres.' };
      }
      const r = findIncomplete(text, { reference, maxDistance: reference ? maxDistance : null });
      if (!r.list.length) return { error: tr(r.truncated ? 'No valid coordinate among the first {n} tried.' : 'No valid coordinate fits.', { n: r.generated }) };
      const shown = r.list.slice(0, MAX_ROWS);
      const rows = shown.map((c) => [formatDMM(c), ...(reference ? [formatDistance(c.distance)] : [])]);
      const notes = [tr('{shown} of {n} coordinates shown.', { shown: shown.length, n: r.list.length })];
      if (r.truncated) notes.push(tr('There are {total} ways to fill in the digits. Only the first {n} were tried, so the list is incomplete. Write more of the digits to narrow it down.', { total: r.total.toLocaleString('en').replace(/,/g, ' '), n: MAX_CANDIDATES }));
      if (r.list.length > MAX_ROWS) notes.push(tr('Only the first {n} are listed.', { n: MAX_ROWS }));
      return {
        table: { head: reference ? ['Coordinate', 'Distance'] : ['Coordinate'], rows },
        points: shown.map((c) => ({ lat: c.lat, lon: c.lon, label: formatDMM(c) })),
        note: notes.join(' '),
      };
    },
  },
  {
    id: 'gccode', group: 'coords', title: 'GC code ↔ GC ID', keywords: 'gc code id number geocaching reference gccode convert',
    desc: 'Turns a cache code such as GC1A2B3 into its number (GC ID) and back. Type a code, or just the number.',
    inputs: [{ id: 'text', label: 'GC code or GC ID', type: 'text', placeholder: 'e.g. GC1A2B3 or 812577' }],
    run: ({ text }) => {
      if (!text) return null;
      const s = text.trim();
      if (/^\d+$/.test(s)) {
        const code = gcIdToCode(s);
        return code ? { rows: [['GC code', code], ['GC ID', String(Number(s))]] } : { error: 'Type a whole number above zero.' };
      }
      const id = gcCodeToId(s);
      if (id === null) return { error: 'Not a GC code. Codes use the digits and the letters A–Z except I, L, O, S and U.' };
      return { rows: [['GC code', gcIdToCode(id)], ['GC ID', String(id)]] };
    },
  },
];

export const SHEETS = [
  { id: 'sheet-morse', title: 'Morse', keywords: 'morse cheat sheet table', table: { head: ['Sign', 'Morse'], rows: Object.entries(MORSE).map(([k, v]) => [k, v.replace(/\./g, '·').replace(/-/g, '–')]) } },
  { id: 'sheet-nato', title: 'NATO', keywords: 'nato alfa bravo table', table: { head: ['Letter', 'Word'], rows: NATO.map(([a, b]) => [a, b]) } },
  { id: 'sheet-roman', title: 'Roman numerals', keywords: 'roman table', table: { head: ['Roman', 'Value'], rows: [['I', '1'], ['V', '5'], ['X', '10'], ['L', '50'], ['C', '100'], ['D', '500'], ['M', '1000'], ['IV', '4'], ['IX', '9'], ['XL', '40'], ['XC', '90'], ['CD', '400'], ['CM', '900']] } },
  { id: 'sheet-keypad', title: 'Phone keypad', keywords: 'phone keypad t9 table', table: { head: ['Button', 'Letters'], rows: Object.entries(KEYPAD).filter(([k]) => k !== '0').map(([k, v]) => [k, v]) } },
  { id: 'sheet-symbols', title: 'Symbol alphabets', keywords: 'symbols pigpen templar braille moon semaphore signal flags runes dancing men finger alphabet maya table', symbolSheet: true },
  { id: 'sheet-elements', title: 'Periodic table', keywords: 'periodic table elements chemistry atomic number mass symbol grundämne periodiska systemet',
    // Four columns fit a phone: the name in the app's language (the page reloads when it changes).
    get table() { return { head: ['No.', 'Symbol', 'Name', 'Atomic mass'], rows: ELEMENTS.map((e) => [String(e.number), e.symbol, getLang() === 'sv' ? e.sv : e.en, formatMass(e)]) }; } },
  { id: 'sheet-alphabet', title: 'A=1 table', keywords: 'alphabet a=1 numbers table', table: { head: ['Letter', 'Number', 'Reverse (Z=1)'], rows: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ'].map((c, i) => [c, String(i + 1), i < 26 ? String(26 - i) : '–']) } },
];

/** A symbol alphabet tool's result: the text (for Copy and chains) and the same text in symbols. */
function symbolResult(alphabetId, text) {
  if (!text || !text.trim()) return null;
  const alphabet = getAlphabet(alphabetId);
  const tokens = tokenize(text, alphabet);
  const plain = tokensToText(tokens).trim();
  const symbols = { alphabet: alphabetId, text };
  const missing = [...new Set(tokens.filter((tk) => tk.type === 'other').map((tk) => tk.raw.toUpperCase()))];
  const note = missing.length ? tr('Not in this alphabet, shown as typed: {list}', { list: missing.join(' ') }) : '';
  const digits = tokens.filter((tk) => tk.type !== 'space');
  if (alphabet.numeric && digits.length >= 2 && digits.length <= 10 && digits.every((tk) => tk.type === 'sym')) {
    const value = mayaValue(digits.map((tk) => Number(tk.sym.ch)));
    return { rows: [['Numbers', plain], ['Read as one stacked number (top digit first)', String(value)]], symbols, note };
  }
  return { text: plain, symbols, note };
}

export function findTool(id) {
  return TOOLS.find((t) => t.id === id) || SHEETS.find((s) => s.id === id) || null;
}

/** A line from "point" + "bearing or second point". Returns { point, bearing } or { error }. */
function readLine(pointText, directionText) {
  const point = parseCoordinate(pointText);
  if (!point) return { error: 'Could not read a start coordinate.' };
  const dir = String(directionText).trim();
  if (/^-?\d+(?:[.,]\d+)?\s*°?$/.test(dir)) return { point, bearing: Number(dir.replace(',', '.').replace('°', '')) };
  const other = parseCoordinate(dir);
  if (!other) return { error: 'Write a bearing in degrees or a second coordinate for each line.' };
  const r = inverse(point, other);
  if (r.distance < 0.01) return { error: 'The two points of a line must be different.' };
  return { point, bearing: r.initialBearing };
}

function ordinal(n) {
  if (getLang() === 'sv') {
    const last = n % 10;
    return `${n}:${(last === 1 || last === 2) && n % 100 !== 11 && n % 100 !== 12 ? 'a' : 'e'}`;
  }
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

/** Search across tools and cheat sheets. */
export function searchTools(query) {
  const q = String(query).trim().toLowerCase();
  // Matches the English and the translated title and description (F-026).
  const match = (t) => !q || `${t.title} ${t.desc || ''} ${t.keywords || ''} ${tr(t.title)} ${tr(t.desc || '')}`.toLowerCase().includes(q);
  return { tools: TOOLS.filter(match), sheets: SHEETS.filter(match) };
}

export { rot13 };

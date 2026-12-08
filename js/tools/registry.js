// All tools, described as data: inputs and a run() that returns the output.
// Output shapes: { text } | { rows: [[label, value], …] } | { table: { head, rows } } | { error }
// A result may also carry { point: { lat, lon } } to offer "Show on map".

import { caesar, allCaesar, rot13, rot47, atbash, vigenere, reverse, reverseWords, letterFrequency } from '../lib/ciphers.js';
import { decodeMorse, encodeMorse, looksLikeMorse, decodeNato, NATO, MORSE } from '../lib/morse.js';
import {
  lettersToNumbers, numbersToLetters, wordValue, textToCodes, codesToText, extractNumbers, convertBaseList, baseToText,
  toRoman, fromRoman, digitSum, digitalRoot, multiTapDecode, multiTapEncode, lettersToKeys, isPrime, nthPrime, primeIndex, primeFactors, KEYPAD,
} from '../lib/numbers.js';
import { replaceNumberWords } from '../lib/numberwords.js';
import {
  parseCoordinate, formatDMM, formatDMS, formatDD, inverse, project, midpoint, formatDistance,
  toGrid, fromGrid, GRIDS, toUTM, parseGrid,
} from '../lib/coords.js';
import { t as tr, getLang } from '../i18n.js';

const ALPHABET_INPUT = { id: 'alphabet', label: 'Alphabet', type: 'select', options: [['en', 'English (A–Z)'], ['sv', 'Swedish (A–Ö)']], default: 'en' };
const TEXT_INPUT = { id: 'text', label: 'Text', type: 'textarea', placeholder: 'Type or paste here' };

export const GROUPS = [
  { id: 'text', glyph: 'Aa', title: 'Text', desc: 'Caesar, Vigenère, Atbash, ROT13…' },
  { id: 'numbers', glyph: '12', title: 'Numbers', desc: 'A=1, ASCII, bases, Roman, keypad…' },
  { id: 'symbols', glyph: '·–', title: 'Symbols', desc: 'Morse, NATO alphabet…' },
  { id: 'coords', glyph: 'N°', title: 'Coordinates', desc: 'Convert, project, distance, midpoint…', accent: true },
  { id: 'words', glyph: 'S?', title: 'Words', desc: 'Word value…', accent: true },
  { id: 'media', glyph: '◐', title: 'Image & audio', desc: 'EXIF, colour layers, QR, tones – later', soon: true },
];

export const TOOLS = [
  // ----- Text -----
  {
    id: 'caesar', group: 'text', title: 'Caesar shift', keywords: 'caesar rot shift rotate cipher',
    desc: 'Shifts every letter a number of steps. "All shifts" lists every possibility.',
    inputs: [TEXT_INPUT, { id: 'shift', label: 'Shift', type: 'select', options: [['all', 'All shifts'], ...Array.from({ length: 28 }, (_, i) => [String(i + 1), `${i + 1}`])], default: 'all' }, ALPHABET_INPUT],
    run: ({ text, shift, alphabet }) => {
      if (!text) return null;
      if (shift === 'all') return { table: { head: ['Back', 'Result'], rows: allCaesar(text, alphabet).map((r) => [String(r.shift), r.text]) } };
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
    id: 'frequency', group: 'text', title: 'Letter frequency', keywords: 'frequency analysis count letters text analysis',
    desc: 'Counts each letter – useful for spotting a substitution cipher.',
    inputs: [TEXT_INPUT, ALPHABET_INPUT],
    run: ({ text, alphabet }) => {
      if (!text) return null;
      const rows = letterFrequency(text, alphabet).filter((r) => r.count).sort((a, b) => b.count - a.count)
        .map((r) => [r.letter, String(r.count), `${r.percent.toFixed(1)} %`]);
      return { table: { head: ['Letter', 'Count', 'Share'], rows } };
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

  // ----- Coordinates -----
  {
    id: 'convert', group: 'coords', title: 'Convert coordinates', keywords: 'convert coordinates dmm dms decimal sweref rt90 utm format',
    desc: 'Type a coordinate in any common way, or grid numbers for SWEREF 99 TM or RT90.',
    inputs: [{ id: 'text', label: 'Coordinate', type: 'text', placeholder: 'e.g. N 59° 51.787 E 017° 38.164' },
      { id: 'system', label: 'Written as', type: 'select', options: [['auto', 'Latitude/longitude'], ['sweref99tm', 'SWEREF 99 TM (north east)'], ['rt90', 'RT90 2.5 gon V (X Y)']], default: 'auto' }],
    run: ({ text, system }) => {
      if (!text) return null;
      let p;
      if (system === 'auto') p = parseCoordinate(text);
      else {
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
];

export const SHEETS = [
  { id: 'sheet-morse', title: 'Morse', keywords: 'morse cheat sheet table', table: { head: ['Sign', 'Morse'], rows: Object.entries(MORSE).map(([k, v]) => [k, v.replace(/\./g, '·').replace(/-/g, '–')]) } },
  { id: 'sheet-nato', title: 'NATO', keywords: 'nato alfa bravo table', table: { head: ['Letter', 'Word'], rows: NATO.map(([a, b]) => [a, b]) } },
  { id: 'sheet-roman', title: 'Roman numerals', keywords: 'roman table', table: { head: ['Roman', 'Value'], rows: [['I', '1'], ['V', '5'], ['X', '10'], ['L', '50'], ['C', '100'], ['D', '500'], ['M', '1000'], ['IV', '4'], ['IX', '9'], ['XL', '40'], ['XC', '90'], ['CD', '400'], ['CM', '900']] } },
  { id: 'sheet-keypad', title: 'Phone keypad', keywords: 'phone keypad t9 table', table: { head: ['Button', 'Letters'], rows: Object.entries(KEYPAD).filter(([k]) => k !== '0').map(([k, v]) => [k, v]) } },
  { id: 'sheet-alphabet', title: 'A=1 table', keywords: 'alphabet a=1 numbers table', table: { head: ['Letter', 'Number', 'Reverse (Z=1)'], rows: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ'].map((c, i) => [c, String(i + 1), i < 26 ? String(26 - i) : '–']) } },
];

export function findTool(id) {
  return TOOLS.find((t) => t.id === id) || SHEETS.find((s) => s.id === id) || null;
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

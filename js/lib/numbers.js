// Number tools: A=1, ASCII, bases, Roman numerals, digit sums, phone keypad, primes.

import { getAlphabet } from './alphabet.js';

/** All whole numbers in a text, in order. */
export function extractNumbers(text) {
  return (String(text).match(/\d+/g) || []).map(Number);
}

// ---------- A=1 ----------

/** "AB C" → [[1,2],[3]] per word (letters outside the alphabet are skipped). */
export function lettersToNumbers(text, alphabetId = 'en') {
  const alphabet = getAlphabet(alphabetId);
  return String(text)
    .split(/\s+/)
    .map((word) => [...word.toUpperCase()].map((ch) => alphabet.indexOf(ch) + 1).filter((n) => n > 0))
    .filter((word) => word.length);
}

/** Sum of A=1 values; a "word value". */
export function wordValue(text, alphabetId = 'en') {
  return lettersToNumbers(text, alphabetId).flat().reduce((a, b) => a + b, 0);
}

/** "1 2 3" → "ABC"; numbers outside 1..size become "?". */
export function numbersToLetters(text, alphabetId = 'en') {
  const alphabet = getAlphabet(alphabetId);
  // Keep word breaks: groups separated by "/" or two+ spaces or newlines.
  return String(text)
    .split(/\s*\/\s*|\s{2,}|\n+/)
    .map((group) => extractNumbers(group).map((n) => alphabet[n - 1] ?? '?').join(''))
    .filter(Boolean)
    .join(' ');
}

// ---------- ASCII / Unicode ----------

export function textToCodes(text) {
  return [...String(text)].map((ch) => ch.codePointAt(0));
}

export function codesToText(codes) {
  // Surrogate halves (0xD800–0xDFFF) are not characters on their own.
  return codes.map((n) => (Number.isInteger(n) && n >= 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '?')).join('');
}

// ---------- Bases ----------

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Convert one whole number written in base `from` to base `to` (2..36). Returns null if invalid. */
export function convertBase(value, from, to) {
  const s = String(value).trim().toUpperCase();
  if (!s || s.length > 400 || from < 2 || from > 36 || to < 2 || to > 36) return null;
  let n = 0n;
  const bigFrom = BigInt(from);
  for (const ch of s) {
    const d = DIGITS.indexOf(ch);
    if (d === -1 || d >= from) return null;
    n = n * bigFrom + BigInt(d);
  }
  return n.toString(to).toUpperCase();
}

/** Convert every group of digits in a text (separated by spaces/commas). */
export function convertBaseList(text, from, to) {
  return String(text)
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((group) => convertBase(group, from, to) ?? '?')
    .join(' ');
}

/**
 * Decode groups of digits in a base to text via character codes, e.g.
 * "01001000 01101001" (base 2) → "Hi". A run without spaces is split into
 * groups of `width` (8 for binary, 2 for hex).
 */
export function baseToText(text, base) {
  let groups = String(text).trim().split(/[\s,;]+/).filter(Boolean);
  if (groups.length === 1) {
    const width = base === 2 ? 8 : base === 16 ? 2 : base === 8 ? 3 : 0;
    if (width && groups[0].length % width === 0 && groups[0].length > width) {
      groups = groups[0].match(new RegExp(`.{${width}}`, 'g'));
    }
  }
  return codesToText(groups.map((g) => {
    const dec = convertBase(g, base, 10);
    return dec === null ? NaN : Number(dec);
  }));
}

export function textToBase(text, base) {
  const width = base === 2 ? 8 : base === 16 ? 2 : 0;
  return textToCodes(text).map((n) => n.toString(base).toUpperCase().padStart(width, '0')).join(' ');
}

// ---------- Roman numerals ----------

const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];

export function toRoman(n) {
  let value = Number(n);
  if (!Number.isInteger(value) || value < 1 || value > 3999) return null;
  let out = '';
  for (const [v, sym] of ROMAN) {
    while (value >= v) { out += sym; value -= v; }
  }
  return out;
}

/** Returns the number, or null if the text is not a valid Roman numeral. */
export function fromRoman(text) {
  const s = String(text).trim().toUpperCase();
  if (!/^[MDCLXVI]+$/.test(s)) return null;
  const val = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < s.length; i += 1) {
    const cur = val[s[i]];
    const next = val[s[i + 1]] || 0;
    total += cur < next ? -cur : cur;
  }
  return toRoman(total) === s ? total : null;
}

// ---------- Digit sums ----------

export function digitSum(value) {
  return [...String(value)].filter((c) => c >= '0' && c <= '9').reduce((a, c) => a + Number(c), 0);
}

/** Repeated digit sum down to one digit (0 stays 0). */
export function digitalRoot(value) {
  let n = digitSum(value);
  while (n > 9) n = digitSum(n);
  return n;
}

// ---------- Phone keypad ----------

export const KEYPAD = Object.freeze({ 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ', 0: ' ' });

/** "HELLO" → "43556" (one key per letter). */
export function lettersToKeys(text) {
  return [...String(text).toUpperCase()].map((ch) => {
    for (const [key, letters] of Object.entries(KEYPAD)) if (letters.includes(ch)) return key;
    return /\d/.test(ch) ? ch : '';
  }).join('');
}

/** Multi-tap: "44 33 555 555 666" → "HELLO". Groups separated by spaces. */
export function multiTapDecode(text) {
  return String(text)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((group) => {
      if (!/^(\d)\1*$/.test(group)) return '?';
      const letters = KEYPAD[group[0]];
      if (!letters) return '?';
      return letters[(group.length - 1) % letters.length];
    })
    .join('');
}

export function multiTapEncode(text) {
  return [...String(text).toUpperCase()].map((ch) => {
    for (const [key, letters] of Object.entries(KEYPAD)) {
      const i = letters.indexOf(ch);
      if (i !== -1) return key.repeat(i + 1);
    }
    return '?';
  }).join(' ');
}

// ---------- Primes ----------

export function isPrime(n) {
  const v = Number(n);
  if (!Number.isInteger(v) || v < 2) return false;
  if (v % 2 === 0) return v === 2;
  for (let i = 3; i * i <= v; i += 2) if (v % i === 0) return false;
  return true;
}

/** The nth prime (1 → 2). Limited to n ≤ 1 000 000 to stay fast. */
export function nthPrime(n) {
  const k = Number(n);
  if (!Number.isInteger(k) || k < 1 || k > 1_000_000) return null;
  if (k < 6) return [2, 3, 5, 7, 11][k - 1];
  const limit = Math.ceil(k * (Math.log(k) + Math.log(Math.log(k)))) + 10;
  const sieve = new Uint8Array(limit + 1);
  let count = 0;
  for (let i = 2; i <= limit; i += 1) {
    if (sieve[i]) continue;
    count += 1;
    if (count === k) return i;
    for (let j = i * i; j <= limit; j += i) sieve[j] = 1;
  }
  return null;
}

/** Position of a prime in the sequence (2 → 1), or null if not prime (limit 10 000 000). */
export function primeIndex(p) {
  const v = Number(p);
  if (!isPrime(v) || v > 10_000_000) return null;
  const sieve = new Uint8Array(v + 1);
  let count = 0;
  for (let i = 2; i <= v; i += 1) {
    if (sieve[i]) continue;
    count += 1;
    for (let j = i * i; j <= v; j += i) sieve[j] = 1;
  }
  return count;
}

export function primeFactors(n) {
  let v = Number(n);
  if (!Number.isInteger(v) || v < 2 || v > Number.MAX_SAFE_INTEGER) return [];
  const out = [];
  for (let f = 2; f * f <= v; f += f === 2 ? 1 : 2) {
    while (v % f === 0) { out.push(f); v /= f; }
  }
  if (v > 1) out.push(v);
  return out;
}

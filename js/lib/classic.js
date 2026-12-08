// More classic ciphers: affine, Bacon, rail fence, Playfair, Gronsfeld,
// Kamasutra, Kenny code and a manual substitution helper. No DOM.

import { getAlphabet, mapLetters, mod, lettersOnly } from './alphabet.js';

// ---------- Affine ----------

function gcd(a, b) { return b ? gcd(b, a % b) : Math.abs(a); }

/** The multipliers that can be undone for an alphabet size (coprime to it). */
export function affineMultipliers(alphabetId = 'en') {
  const size = getAlphabet(alphabetId).length;
  const out = [];
  for (let a = 1; a < size; a += 1) if (gcd(a, size) === 1) out.push(a);
  return out;
}

function inverseMod(a, m) {
  for (let x = 1; x < m; x += 1) if (mod(a * x, m) === 1) return x;
  return null;
}

/** Affine cipher: encode x → a·x + b, decode x → a⁻¹·(x − b). Returns null if a has no inverse. */
export function affine(text, a, b, { decode = false, alphabetId = 'en' } = {}) {
  const alphabet = getAlphabet(alphabetId);
  const size = alphabet.length;
  if (!Number.isInteger(a) || !Number.isInteger(b) || gcd(a, size) !== 1) return null;
  if (!decode) return mapLetters(text, alphabet, (i) => a * i + b);
  const inv = inverseMod(mod(a, size), size);
  return mapLetters(text, alphabet, (i) => inv * (i - b));
}

/** Every valid key, decoding: [{ a, b, text }]. */
export function affineAll(text, alphabetId = 'en') {
  const size = getAlphabet(alphabetId).length;
  const out = [];
  for (const a of affineMultipliers(alphabetId)) {
    for (let b = 0; b < size; b += 1) out.push({ a, b, text: affine(text, a, b, { decode: true, alphabetId }) });
  }
  return out;
}

// ---------- Bacon ----------

const BACON_26 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const BACON_24 = 'ABCDEFGHIKLMNOPQRSTUWXYZ'; // I = J, U = V

function baconAlphabet(variant) { return variant === '24' ? BACON_24 : BACON_26; }

/** Text → groups of five A/B. variant: '26' (every letter) or '24' (I = J, U = V). */
export function baconEncode(text, variant = '26') {
  const alpha = baconAlphabet(variant);
  const out = [];
  for (let ch of String(text).toUpperCase()) {
    if (variant === '24') ch = ch === 'J' ? 'I' : ch === 'V' ? 'U' : ch;
    const i = alpha.indexOf(ch);
    if (i === -1 || ch.length !== 1) continue;
    out.push(i.toString(2).padStart(5, '0').replace(/0/g, 'A').replace(/1/g, 'B'));
  }
  return out.join(' ');
}

/** True if the text is only A/B (or 0/1) in groups that make whole fives. */
export function looksLikeBacon(text) {
  const s = String(text).replace(/[\s.,/_-]/g, '');
  return s.length >= 5 && s.length % 5 === 0 && /^[ABab01]+$/.test(s);
}

/** Groups of five A/B (or 0/1) → text. Codes with no letter become "?". */
export function baconDecode(text, variant = '26') {
  const alpha = baconAlphabet(variant);
  const bits = String(text).replace(/[\s.,/_-]/g, '').toUpperCase().replace(/A/g, '0').replace(/B/g, '1');
  if (/[^01]/.test(bits)) return '';
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) {
    const n = parseInt(bits.slice(i, i + 5), 2);
    out += alpha[n] ?? '?';
  }
  return out;
}

// ---------- Rail fence ----------

function railOrder(length, rails, offset) {
  const period = 2 * (rails - 1);
  const pattern = Array.from({ length }, (_, i) => {
    const p = mod(i + offset, period);
    return p < rails ? p : period - p;
  });
  return Array.from({ length }, (_, i) => i).sort((a, b) => pattern[a] - pattern[b] || a - b);
}

/** Rail fence (zigzag) encode. Every character counts, spaces too. Returns null for fewer than 2 rails. */
export function railFenceEncode(text, rails, offset = 0) {
  const chars = [...String(text)];
  if (!Number.isInteger(rails) || rails < 2) return null;
  if (rails >= chars.length) return chars.join('');
  return railOrder(chars.length, rails, offset).map((i) => chars[i]).join('');
}

export function railFenceDecode(text, rails, offset = 0) {
  const chars = [...String(text)];
  if (!Number.isInteger(rails) || rails < 2) return null;
  if (rails >= chars.length) return chars.join('');
  const out = new Array(chars.length);
  railOrder(chars.length, rails, offset).forEach((target, k) => { out[target] = chars[k]; });
  return out.join('');
}

// ---------- Playfair ----------

/** 5×5 square from a key (J counts as I). Returns a string of 25 letters. */
export function playfairSquare(key = '') {
  const seen = new Set();
  let sq = '';
  for (const ch of `${String(key).toUpperCase()}ABCDEFGHIKLMNOPQRSTUVWXYZ`.replace(/J/g, 'I')) {
    if (/[A-Z]/.test(ch) && !seen.has(ch)) { seen.add(ch); sq += ch; }
  }
  return sq;
}

function playfair(text, key, encode) {
  const sq = playfairSquare(key);
  const letters = [...String(text).toUpperCase().replace(/J/g, 'I').replace(/[^A-Z]/g, '')];
  let pairs = letters;
  if (encode) {
    // Split double letters with X and pad an odd end with X.
    pairs = [];
    for (let i = 0; i < letters.length; i += 1) {
      pairs.push(letters[i]);
      if (letters[i + 1] === letters[i] && pairs.length % 2 === 1) pairs.push('X');
    }
    if (pairs.length % 2) pairs.push('X');
  } else if (pairs.length % 2) {
    pairs = pairs.slice(0, -1); // a stray last letter cannot be decoded
  }
  const dir = encode ? 1 : -1;
  let out = '';
  for (let i = 0; i < pairs.length; i += 2) {
    const p = sq.indexOf(pairs[i]); const q = sq.indexOf(pairs[i + 1]);
    const [r1, c1, r2, c2] = [Math.floor(p / 5), p % 5, Math.floor(q / 5), q % 5];
    if (r1 === r2) out += sq[r1 * 5 + mod(c1 + dir, 5)] + sq[r2 * 5 + mod(c2 + dir, 5)];
    else if (c1 === c2) out += sq[mod(r1 + dir, 5) * 5 + c1] + sq[mod(r2 + dir, 5) * 5 + c2];
    else out += sq[r1 * 5 + c2] + sq[r2 * 5 + c1];
  }
  return out;
}

/** Playfair on A–Z with J = I. Output is upper case, letters only. */
export function playfairEncode(text, key) { return playfair(text, key, true); }
export function playfairDecode(text, key) { return playfair(text, key, false); }

// ---------- Gronsfeld ----------

/** Vigenère with a number key: each digit is a shift. Returns the text unchanged if the key has no digits. */
export function gronsfeld(text, key, { decode = false, alphabetId = 'en' } = {}) {
  const alphabet = getAlphabet(alphabetId);
  const shifts = [...String(key)].filter((c) => /\d/.test(c)).map(Number);
  if (!shifts.length) return String(text);
  const sign = decode ? -1 : 1;
  return mapLetters(text, alphabet, (i, size, n) => i + sign * shifts[n % shifts.length]);
}

// ---------- Kamasutra and manual substitution ----------

function pairTokens(text, alphabetId) {
  const alphabet = getAlphabet(alphabetId);
  const pairs = [];
  for (const tok of String(text).toUpperCase().split(/[\s,;]+/).filter(Boolean)) {
    const letters = [...tok.replace(/[^A-ZÅÄÖ]/g, '')];
    if (letters.length !== 2 || letters.some((c) => !alphabet.includes(c))) return null;
    pairs.push(letters);
  }
  return pairs;
}

/**
 * Parse Kamasutra pairs such as "AM BN CO". Returns { map } or { error }:
 * 'pair' for a token that is not two letters, 'twice' for a letter used twice.
 */
export function parsePairs(text, alphabetId = 'en') {
  const pairs = pairTokens(text, alphabetId);
  if (!pairs) return { error: 'pair' };
  const map = new Map();
  for (const [a, b] of pairs) {
    if (a === b || map.has(a) || map.has(b)) return { error: 'twice' };
    map.set(a, b); map.set(b, a);
  }
  return { map };
}

/** Kamasutra: swaps each letter with its partner. The same call encodes and decodes. */
export function kamasutra(text, map) {
  let out = '';
  for (const ch of String(text)) {
    const up = ch.toUpperCase();
    const m = up.length === 1 ? map.get(up) : undefined;
    out += m === undefined ? ch : (ch === up ? m : m.toLowerCase());
  }
  return out;
}

/**
 * Parse a manual mapping from cipher letters to plain letters ("X=E Q=T",
 * "XE QT"). Returns { map } (upper-case letters) or { error: 'pair' }.
 */
export function parseMapping(text, alphabetId = 'en') {
  const pairs = pairTokens(text, alphabetId);
  if (!pairs) return { error: 'pair' };
  return { map: new Map(pairs.map(([c, p]) => [c, p])) };
}

/**
 * Apply a mapping. Mapped letters come out in lower case and letters not yet
 * mapped stay upper case, so progress is easy to see.
 */
export function applyMapping(text, map, alphabetId = 'en') {
  const alphabet = getAlphabet(alphabetId);
  let out = '';
  for (const ch of String(text)) {
    const up = ch.toUpperCase();
    if (up.length === 1 && alphabet.includes(up)) out += map.has(up) ? map.get(up).toLowerCase() : up;
    else out += ch;
  }
  return out;
}

// ---------- Kenny code (South Park): m, p, f as base 3 ----------

const KENNY_DIGITS = 'mpf';

export function kennyEncode(text) {
  return String(text).toUpperCase().split(/\s+/).map((w) => (
    [...w].filter((c) => c >= 'A' && c <= 'Z').map((c) => {
      const n = c.charCodeAt(0) - 65;
      return KENNY_DIGITS[Math.floor(n / 9)] + KENNY_DIGITS[Math.floor(n / 3) % 3] + KENNY_DIGITS[n % 3];
    }).join(' ')
  )).filter(Boolean).join(' / ');
}

export function looksLikeKenny(text) {
  const s = String(text).toLowerCase().replace(/[\s/]/g, '');
  return s.length >= 3 && /^[mpf]+$/.test(s);
}

/** Kenny code → text. "/" separates words; groups can be written with or without spaces. */
export function kennyDecode(text) {
  return String(text).toLowerCase().split(/\//).map((word) => {
    const s = word.replace(/[^mpf]/g, '');
    let out = '';
    for (let i = 0; i + 3 <= s.length; i += 3) {
      const n = KENNY_DIGITS.indexOf(s[i]) * 9 + KENNY_DIGITS.indexOf(s[i + 1]) * 3 + KENNY_DIGITS.indexOf(s[i + 2]);
      out += n < 26 ? String.fromCharCode(65 + n) : '?';
    }
    return out;
  }).filter(Boolean).join(' ');
}

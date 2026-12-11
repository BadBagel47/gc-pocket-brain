// Harder classic ciphers (F-016): ADFGX/ADFGVX, Bifid, Trifid, Four-square,
// one-time pad and the Burrows–Wheeler transform. No DOM.
// The square ciphers work on A–Z (J counts as I unless said otherwise) and give
// capital letters without spaces, like the printed examples.

import { getAlphabet, mod } from './alphabet.js';

const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const AZ_NO_J = 'ABCDEFGHIKLMNOPQRSTUVWXYZ';
const AZ_NO_Q = 'ABCDEFGHIJKLMNOPRSTUVWXYZ';
const AZ09 = `${AZ}0123456789`;

/** Upper case and only the characters of `set` (after optional J→I). */
function clean(text, set, { jToI = false } = {}) {
  let s = String(text).toUpperCase();
  if (jToI) s = s.replace(/J/g, 'I');
  let out = '';
  for (const ch of s) if (set.includes(ch)) out += ch;
  return out;
}

/**
 * A keyed square: the key's characters (those in `set`, first time only), then
 * the rest of `set` in order. A key that already holds every character of the
 * set is used as it is.
 */
export function keyedSquare(key, set, { jToI = false } = {}) {
  const seen = new Set();
  let sq = '';
  for (const ch of clean(key, set, { jToI }) + set) {
    if (!seen.has(ch)) { seen.add(ch); sq += ch; }
  }
  return sq;
}

/** Rows of a square for display: "ABCDE FGHIK …". */
export function squareRows(square, size) {
  const rows = [];
  for (let i = 0; i < square.length; i += size) rows.push(square.slice(i, i + size));
  return rows;
}

// ---------- Columnar transposition (used by ADFGX/ADFGVX) ----------

/** Column read order for a key: columns sorted by key letter, ties left to right. */
function columnOrder(key) {
  const k = [...key];
  // Swedish order for Å, Ä, Ö (after Z, in that order); otherwise by character code.
  const rank = (ch) => { const i = 'ÅÄÖ'.indexOf(ch.toUpperCase()); return i >= 0 ? `Z${i}` : ch.toUpperCase(); };
  return k.map((ch, i) => i).sort((a, b) => (rank(k[a]) < rank(k[b]) ? -1 : rank(k[a]) > rank(k[b]) ? 1 : a - b));
}

function transpose(text, key) {
  const cols = key.length;
  const order = columnOrder(key);
  let out = '';
  for (const c of order) for (let i = c; i < text.length; i += cols) out += text[i];
  return out;
}

function untranspose(text, key) {
  const cols = key.length;
  const rows = Math.ceil(text.length / cols);
  const long = text.length % cols || cols; // columns 0 … long-1 have a full last row
  const order = columnOrder(key);
  const grid = new Array(text.length);
  let pos = 0;
  for (const c of order) {
    const len = c < long ? rows : rows - 1;
    for (let r = 0; r < len; r += 1) grid[r * cols + c] = text[pos++];
  }
  return grid.join('');
}

// ---------- ADFGX / ADFGVX ----------

const ADFGX = { labels: 'ADFGX', size: 5, set: AZ_NO_J, jToI: true };
const ADFGVX = { labels: 'ADFGVX', size: 6, set: AZ09, jToI: false };

/** The key square for ADFGX (25 letters, J = I) or ADFGVX (A–Z and 0–9). */
export function adfgvxSquare(squareKey, variant = 'adfgvx') {
  const v = variant === 'adfgx' ? ADFGX : ADFGVX;
  return keyedSquare(squareKey, v.set, { jToI: v.jToI });
}

function transpositionKey(key) {
  return clean(key, `${AZ}0123456789ÅÄÖ`);
}

/**
 * Encode with ADFGX or ADFGVX. Returns { text } (groups of five) or { error }:
 * 'key' when the transposition key has no letters or digits, 'empty' when
 * nothing in the text can be encoded.
 */
export function adfgvxEncode(text, squareKey, transKey, variant = 'adfgvx') {
  const v = variant === 'adfgx' ? ADFGX : ADFGVX;
  const sq = adfgvxSquare(squareKey, variant);
  const key = transpositionKey(transKey);
  if (!key) return { error: 'key' };
  const plain = clean(text, v.set, { jToI: v.jToI });
  if (!plain) return { error: 'empty' };
  let frac = '';
  for (const ch of plain) {
    const i = sq.indexOf(ch);
    frac += v.labels[Math.floor(i / v.size)] + v.labels[i % v.size];
  }
  return { text: transpose(frac, key).match(/.{1,5}/g).join(' ') };
}

/**
 * Decode ADFGX or ADFGVX. Returns { text } or { error }: 'key', 'empty', or
 * 'odd' when the number of cipher letters is odd (one is missing or extra).
 */
export function adfgvxDecode(text, squareKey, transKey, variant = 'adfgvx') {
  const v = variant === 'adfgx' ? ADFGX : ADFGVX;
  const sq = adfgvxSquare(squareKey, variant);
  const key = transpositionKey(transKey);
  if (!key) return { error: 'key' };
  const cipher = clean(text, v.labels);
  if (!cipher) return { error: 'empty' };
  if (cipher.length % 2) return { error: 'odd' };
  const frac = untranspose(cipher, key);
  let out = '';
  for (let i = 0; i < frac.length; i += 2) {
    out += sq[v.labels.indexOf(frac[i]) * v.size + v.labels.indexOf(frac[i + 1])];
  }
  return { text: out };
}

/** A period field: empty = 0 (the whole text), else a whole number; null if unreadable. */
export function parsePeriod(text) {
  const s = String(text ?? '').trim();
  if (!s) return 0;
  return /^\d{1,4}$/.test(s) ? Number(s) : null;
}

// ---------- Bifid ----------

/** The Bifid square: 25 letters from a key, J counts as I. */
export function bifidSquare(key) {
  return keyedSquare(key, AZ_NO_J, { jToI: true });
}

/** Bifid. period 0 (or more than the text) means the whole text is one block. */
export function bifid(text, key, { decode = false, period = 0 } = {}) {
  const sq = bifidSquare(key);
  const letters = clean(text, AZ_NO_J, { jToI: true });
  const p = period > 0 ? period : letters.length;
  let out = '';
  for (let start = 0; start < letters.length; start += p) {
    const block = letters.slice(start, start + p);
    const coords = [...block].map((ch) => sq.indexOf(ch)).map((i) => [Math.floor(i / 5), i % 5]);
    const len = block.length;
    if (!decode) {
      const line = [...coords.map((c) => c[0]), ...coords.map((c) => c[1])];
      for (let i = 0; i < line.length; i += 2) out += sq[line[i] * 5 + line[i + 1]];
    } else {
      const line = coords.flat();
      for (let i = 0; i < len; i += 1) out += sq[line[i] * 5 + line[len + i]];
    }
  }
  return out;
}

// ---------- Trifid ----------

/** The Trifid alphabet: 27 symbols (A–Z and the extra symbol) from a key. */
export function trifidAlphabet(key, extra = '+') {
  return keyedSquare(key, AZ + extra);
}

/** Trifid with three 3×3 squares. period 0 means the whole text is one block. */
export function trifid(text, key, { decode = false, period = 5, extra = '+' } = {}) {
  const set = trifidAlphabet(key, extra);
  const letters = clean(text, AZ + extra);
  const p = period > 0 ? period : letters.length;
  let out = '';
  for (let start = 0; start < letters.length; start += p) {
    const block = letters.slice(start, start + p);
    const coords = [...block].map((ch) => set.indexOf(ch)).map((i) => [Math.floor(i / 9), Math.floor(i / 3) % 3, i % 3]);
    const len = block.length;
    const at = (t) => set[t[0] * 9 + t[1] * 3 + t[2]];
    if (!decode) {
      const line = [0, 1, 2].flatMap((k) => coords.map((c) => c[k]));
      for (let i = 0; i < line.length; i += 3) out += at(line.slice(i, i + 3));
    } else {
      const line = coords.flat();
      for (let i = 0; i < len; i += 1) out += at([line[i], line[len + i], line[2 * len + i]]);
    }
  }
  return out;
}

// ---------- Four-square ----------

/**
 * Four-square with two keys (top right and bottom left squares). variant 'ij'
 * puts I and J together; 'noq' leaves out Q (as in some printed examples).
 * An odd number of letters is padded with X when encoding.
 */
export function fourSquare(text, key1, key2, { decode = false, variant = 'ij' } = {}) {
  const set = variant === 'noq' ? AZ_NO_Q : AZ_NO_J;
  const jToI = variant !== 'noq';
  const plainSq = set;
  const k1 = keyedSquare(key1, set, { jToI });
  const k2 = keyedSquare(key2, set, { jToI });
  let letters = clean(text, set, { jToI });
  if (letters.length % 2) letters = decode ? letters.slice(0, -1) : `${letters}X`;
  const [first, second] = decode ? [k1, k2] : [plainSq, plainSq];
  const [outFirst, outSecond] = decode ? [plainSq, plainSq] : [k1, k2];
  let out = '';
  for (let i = 0; i < letters.length; i += 2) {
    const a = first.indexOf(letters[i]); const b = second.indexOf(letters[i + 1]);
    const [r1, c1, r2, c2] = [Math.floor(a / 5), a % 5, Math.floor(b / 5), b % 5];
    out += outFirst[r1 * 5 + c2] + outSecond[r2 * 5 + c1];
  }
  return out;
}

export function fourSquareSquares(key1, key2, variant = 'ij') {
  const set = variant === 'noq' ? AZ_NO_Q : AZ_NO_J;
  const jToI = variant !== 'noq';
  return { plain: set, topRight: keyedSquare(key1, set, { jToI }), bottomLeft: keyedSquare(key2, set, { jToI }) };
}

// ---------- One-time pad ----------

/**
 * One-time pad on letters: each letter is shifted by the matching pad letter
 * (A = 0, B = 1 …), mod 26 or 29 for the Swedish alphabet. Non-letters pass
 * through and do not use pad letters. Returns { text, used, short }, where
 * short is the number of letters left unchanged because the pad ran out.
 */
export function oneTimePad(text, pad, { decode = false, alphabetId = 'en' } = {}) {
  const alphabet = getAlphabet(alphabetId);
  const shifts = [];
  for (const ch of String(pad).toUpperCase()) {
    const i = alphabet.indexOf(ch);
    if (i !== -1 && ch.length === 1) shifts.push(i);
  }
  const size = alphabet.length;
  let n = 0;
  let short = 0;
  let out = '';
  for (const ch of String(text)) {
    const up = ch.toUpperCase();
    const i = up.length === 1 ? alphabet.indexOf(up) : -1;
    if (i === -1) { out += ch; continue; }
    if (n >= shifts.length) { out += ch; short += 1; continue; }
    const mapped = alphabet[mod(i + (decode ? -shifts[n] : shifts[n]), size)];
    n += 1;
    out += ch === up ? mapped : mapped.toLowerCase();
  }
  return { text: out, used: n, short };
}

// ---------- Burrows–Wheeler transform ----------

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Burrows–Wheeler transform: the end marker is added, all rotations are sorted
 * (by character code) and the last column is returned. Returns { text } or
 * { error: 'marker' } when the text already holds the marker.
 */
export function bwtEncode(text, marker = '$') {
  const chars = [...String(text)];
  const m = [...String(marker)];
  if (m.length !== 1) return { error: 'marker' };
  if (chars.includes(m[0])) return { error: 'marker' };
  const s = [...chars, m[0]];
  const n = s.length;
  // Sort rotation start positions by comparing the rotations character by character.
  const idx = Array.from({ length: n }, (_, i) => i);
  idx.sort((a, b) => {
    for (let k = 0; k < n; k += 1) {
      const c = cmp(s[(a + k) % n], s[(b + k) % n]);
      if (c) return c;
    }
    return 0;
  });
  return { text: idx.map((i) => s[(i + n - 1) % n]).join('') };
}

/**
 * Inverse Burrows–Wheeler transform. The text must hold the end marker exactly
 * once; it is removed from the result. Returns { text } or { error: 'marker' }.
 */
export function bwtDecode(text, marker = '$') {
  const last = [...String(text)];
  const m = [...String(marker)];
  if (m.length !== 1 || last.filter((c) => c === m[0]).length !== 1) return { error: 'marker' };
  const n = last.length;
  // first[k] = position in `last` of the k-th character in sorted order (stable).
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => cmp(last[a], last[b]) || a - b);
  // Follow the rows forward from the row that starts with the marker.
  let row = order.indexOf(last.indexOf(m[0]));
  const out = [];
  for (let k = 0; k < n - 1; k += 1) {
    const pos = order[row];
    row = pos;
    out.push(last[order[row]]);
  }
  return { text: out.join('') };
}

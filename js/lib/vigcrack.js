// Vigenère without a key (F-016). No DOM.
//
// 1. Key length: for each length L the letters are split into L columns (every
//    L-th letter). With the right length each column is a plain Caesar shift of
//    the language, so its Index of Coincidence is high (about 0.066 in English).
// 2. Key letters: each column's shift is chosen by chi-squared against the
//    language's letter frequencies, then improved column by column with the
//    letter n-gram model (this rescues short texts where a column has only a few
//    letters).
// 3. The candidates are ranked by how much the plain text looks like the
//    language, with a small cost per key letter so that long keys, which can fit
//    any text, do not win just by having more freedom.

import { getAlphabet } from './alphabet.js';
import { vigenere } from './ciphers.js';
import { getModel, toIndices } from './ngrams.js';

/** Index of Coincidence of a list of letter indices (0 for fewer than 2 letters). */
export function indexOfCoincidence(seq, n) {
  if (seq.length < 2) return 0;
  const counts = new Array(n).fill(0);
  for (const x of seq) counts[x] += 1;
  let sum = 0;
  for (const c of counts) sum += c * (c - 1);
  return sum / (seq.length * (seq.length - 1));
}

function columns(seq, length) {
  const cols = Array.from({ length }, () => []);
  seq.forEach((x, i) => cols[i % length].push(x));
  return cols;
}

/** Average column Index of Coincidence for each key length in [min, max]. */
export function keyLengthIoC(seq, n, min, max) {
  const out = [];
  for (let L = min; L <= max; L += 1) {
    const cols = columns(seq, L);
    out.push({ length: L, ioc: cols.reduce((s, c) => s + indexOfCoincidence(c, n), 0) / L });
  }
  return out;
}

/** The shift (0 … n-1) that makes a column's letters fit the language best (chi-squared). */
function bestShift(col, p1) {
  const n = p1.length;
  const counts = new Array(n).fill(0);
  for (const x of col) counts[x] += 1;
  let best = 0;
  let bestChi = Infinity;
  for (let s = 0; s < n; s += 1) {
    let chi = 0;
    for (let p = 0; p < n; p += 1) {
      const e = col.length * p1[p];
      const o = counts[(p + s) % n];
      chi += ((o - e) * (o - e)) / e;
    }
    if (chi < bestChi) { bestChi = chi; best = s; }
  }
  return best;
}

/** Total log probability of the text decoded with the shifts (letters 4 onwards). */
function totalScore(seq, shifts, model) {
  const { n, table } = model;
  const L = shifts.length;
  const len = seq.length;
  if (len < 4) return 0;
  const dec = (i) => (seq[i] - shifts[i % L] + n) % n;
  let ctx = (dec(0) * n + dec(1)) * n + dec(2);
  const mod3 = n * n * n;
  let sum = 0;
  for (let i = 3; i < len; i += 1) {
    const idx = ctx * n + dec(i);
    sum += table[idx];
    ctx = idx % mod3;
  }
  return sum;
}

/** Improve the shifts one column at a time with the n-gram model, until nothing changes. */
function refine(seq, shifts, model, maxRounds = 3) {
  const n = model.n;
  let score = totalScore(seq, shifts, model);
  for (let round = 0; round < maxRounds; round += 1) {
    let changed = false;
    for (let c = 0; c < shifts.length; c += 1) {
      const keep = shifts[c];
      let best = keep;
      for (let s = 0; s < n; s += 1) {
        if (s === keep) continue;
        shifts[c] = s;
        const sc = totalScore(seq, shifts, model);
        if (sc > score + 1e-9) { score = sc; best = s; changed = true; }
      }
      shifts[c] = best;
    }
    if (!changed) break;
  }
  return score;
}

/** The shortest repeating unit of a key ("ABCABC" → "ABC"). */
function shortestPeriod(shifts) {
  const L = shifts.length;
  for (let p = 1; p < L; p += 1) {
    if (L % p === 0 && shifts.every((s, i) => s === shifts[i % p])) return shifts.slice(0, p);
  }
  return shifts;
}

// Long texts are solved on their first letters only (plenty for statistics, and quick).
const MAX_LETTERS = 2000;
export const MAX_KEY_LENGTH = 40;

/**
 * Read a key length or a range: "5" → { min: 5, max: 5 }, "3-12" → { min: 3, max: 12 }.
 * Returns null for anything else, or for lengths outside 1 … MAX_KEY_LENGTH.
 */
export function parseKeyLengths(text) {
  const m = String(text).trim().match(/^(\d{1,3})(?:\s*(?:-|–|\.\.)\s*(\d{1,3}))?$/);
  if (!m) return null;
  const a = Number(m[1]); const b = m[2] === undefined ? a : Number(m[2]);
  const min = Math.min(a, b); const max = Math.max(a, b);
  if (min < 1 || max > MAX_KEY_LENGTH) return null;
  return { min, max };
}

/**
 * Find likely Vigenère keys for a text. Options: alphabetId ('en' | 'sv', also
 * picks the language model), minLength, maxLength (key length range), top
 * (number of results), refineCount (how many key lengths get the n-gram
 * refinement), maxLetters (letters used for solving). Returns { letters, lengths: [{ length, ioc }] (best first),
 * expectedIoc, results: [{ key, text, score }] (best first) } or { error }:
 * 'short' when there are too few letters for the asked key lengths.
 */
export function crackVigenere(text, { alphabetId = 'en', minLength = 1, maxLength = 20, top = 5, refineCount = 6, maxLetters = MAX_LETTERS } = {}) {
  const alphabet = getAlphabet(alphabetId);
  const model = getModel(alphabetId === 'sv' ? 'sv' : 'en');
  const n = alphabet.length;
  const all = toIndices(text, alphabet);
  const seq = all.slice(0, maxLetters);
  // Each column needs a few letters to say anything.
  const max = Math.min(maxLength, Math.floor(seq.length / 3));
  const min = Math.max(1, minLength);
  if (seq.length < 6 || max < min) return { error: 'short', letters: all.length };

  const lengths = keyLengthIoC(seq, n, min, max);
  const expectedIoc = model.p1.reduce((s, p) => s + p * p, 0);
  const penalty = Math.log(n) * 1.5; // cost of one more key letter, in log probability

  const cands = lengths.map(({ length }) => {
    const shifts = columns(seq, length).map((col) => bestShift(col, model.p1));
    return { length, shifts, score: totalScore(seq, shifts, model) };
  });
  // Refine the most promising lengths: best n-gram fit and best Index of Coincidence.
  const byScore = [...cands].sort((a, b) => b.score - a.score).slice(0, refineCount);
  const byIoc = [...lengths].sort((a, b) => b.ioc - a.ioc).slice(0, refineCount).map((l) => cands.find((c) => c.length === l.length));
  for (const c of new Set([...byScore, ...byIoc])) c.score = refine(seq, c.shifts, model);

  const seen = new Set();
  const results = [];
  const ranked = cands.map((c) => {
    const key = shortestPeriod(c.shifts);
    return { key, rank: c.score - penalty * key.length };
  }).sort((a, b) => b.rank - a.rank);
  for (const r of ranked) {
    const key = r.key.map((s) => alphabet[s]).join('');
    if (seen.has(key)) continue;
    seen.add(key);
    const plain = vigenere(text, key, { decode: true, alphabetId });
    results.push({ key, text: plain, score: r.rank / Math.max(1, seq.length - 3) });
    if (results.length >= top) break;
  }
  return { letters: all.length, lengths: [...lengths].sort((a, b) => b.ioc - a.ioc), expectedIoc, results };
}

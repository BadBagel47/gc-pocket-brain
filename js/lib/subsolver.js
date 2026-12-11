// Automatic solver for simple substitution ciphers (F-016). No DOM.
//
// A key maps every cipher letter to a plain letter. The solver climbs: it swaps
// two letters of the key and keeps the swap when the plain text looks more like
// the language (letter n-gram model, ngrams.js). When no swap helps it starts
// again, alternating between a fresh random key and a shaken copy of the best
// key so far, and remembers the best key over all climbs.
//
// It works in steps (run({ ms }) or run({ climbs })), so the page can let it
// run in short slices and stay responsive. It needs a fair amount of text:
// about 100 letters or more; with less, many keys look equally good.

import { getModel, toIndices } from './ngrams.js';

/** Small seeded random number generator (mulberry32), so tests can repeat a run. */
export function seededRandom(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Only the first letters are used for climbing (quick, and plenty for the statistics).
const MAX_LETTERS = 600;

/**
 * Create a solver for a cipher text. Options:
 *   lang: 'en' | 'sv' (the language and its alphabet)
 *   fixed: Map of cipher letter → plain letter that must stay as given
 *   start: Map of cipher letter → plain letter to start from (e.g. an earlier best key)
 *   seed: number for the random choices (default: random)
 * Returns { run, best, climbs, letters, fixedError }. best is
 * { key: Map cipher → plain (letters in the text), text, score } or null.
 * fixedError is a plain letter given to two cipher letters (the later is ignored).
 */
export function createSubstitutionSolver(text, { lang = 'en', fixed = new Map(), start = null, seed } = {}) {
  const model = getModel(lang);
  const { alphabet, n, table } = model;
  const random = seededRandom(seed ?? Math.floor(Math.random() * 2 ** 31));
  const all = toIndices(text, alphabet);
  const seq = Int32Array.from(all.slice(0, MAX_LETTERS));
  const len = seq.length;

  const present = new Array(n).fill(false);
  for (const x of all) present[x] = true;

  // Locked letters: lockedTo[c] = plain index, or -1.
  const lockedTo = new Array(n).fill(-1);
  const plainTaken = new Array(n).fill(false);
  let fixedError = null;
  for (const [c, p] of fixed) {
    const ci = alphabet.indexOf(String(c).toUpperCase());
    const pi = alphabet.indexOf(String(p).toUpperCase());
    if (ci === -1 || pi === -1) continue;
    if (plainTaken[pi] && lockedTo[ci] !== pi) { fixedError = alphabet[pi]; continue; }
    if (lockedTo[ci] !== -1) plainTaken[lockedTo[ci]] = false;
    lockedTo[ci] = pi;
    plainTaken[pi] = true;
  }
  const movable = [];
  for (let c = 0; c < n; c += 1) if (lockedTo[c] === -1) movable.push(c);
  const freePlain = [];
  for (let p = 0; p < n; p += 1) if (!plainTaken[p]) freePlain.push(p);
  const movablePresent = movable.filter((c) => present[c]);

  const key = new Int32Array(n);
  const plain = new Int32Array(len);
  const mod3 = n * n * n;

  function score(k) {
    if (len < 4) return 0;
    for (let i = 0; i < len; i += 1) plain[i] = k[seq[i]];
    let ctx = (plain[0] * n + plain[1]) * n + plain[2];
    let sum = 0;
    for (let i = 3; i < len; i += 1) {
      const idx = ctx * n + plain[i];
      sum += table[idx];
      ctx = idx % mod3;
    }
    return sum;
  }

  function lockedKey(k) {
    for (let c = 0; c < n; c += 1) if (lockedTo[c] !== -1) k[c] = lockedTo[c];
  }

  function randomKey(k) {
    const pool = freePlain.slice();
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    movable.forEach((c, i) => { k[c] = pool[i]; });
    lockedKey(k);
  }

  /** First guess: the most common cipher letters get the most common plain letters. */
  function frequencyKey(k) {
    const counts = new Array(n).fill(0);
    for (const x of all) counts[x] += 1;
    const cipherOrder = movable.slice().sort((a, b) => counts[b] - counts[a] || a - b);
    const plainOrder = freePlain.slice().sort((a, b) => model.p1[b] - model.p1[a] || a - b);
    cipherOrder.forEach((c, i) => { k[c] = plainOrder[i]; });
    lockedKey(k);
  }

  /** A key from a Map (cipher → plain letter), fitted around the locked letters. */
  function keyFromMap(map, k) {
    const used = new Array(n).fill(false);
    const set = new Array(n).fill(-1);
    for (let c = 0; c < n; c += 1) if (lockedTo[c] !== -1) { set[c] = lockedTo[c]; used[lockedTo[c]] = true; }
    for (const [cl, pl] of map) {
      const c = alphabet.indexOf(cl); const p = alphabet.indexOf(pl);
      if (c === -1 || p === -1 || set[c] !== -1 || used[p]) continue;
      set[c] = p; used[p] = true;
    }
    const rest = [];
    for (let p = 0; p < n; p += 1) if (!used[p]) rest.push(p);
    for (let c = 0; c < n; c += 1) k[c] = set[c] !== -1 ? set[c] : rest.shift();
  }

  /** Climb from the key in `key` until no single swap helps. Returns its score. */
  function climb() {
    let s = score(key);
    let improved = true;
    while (improved) {
      improved = false;
      for (const a of movablePresent) {
        for (const b of movable) {
          if (a === b || (present[b] && b < a)) continue;
          const ka = key[a];
          key[a] = key[b]; key[b] = ka;
          const t = score(key);
          if (t > s + 1e-9) { s = t; improved = true; } else { key[b] = key[a]; key[a] = ka; }
        }
      }
    }
    return s;
  }

  const bestKey = new Int32Array(n);
  let bestScore = -Infinity;
  const state = { best: null, climbs: 0, letters: all.length, fixedError };

  function keep(s) {
    if (s <= bestScore) return false;
    bestScore = s;
    bestKey.set(key);
    const map = new Map();
    for (let c = 0; c < n; c += 1) if (present[c]) map.set(alphabet[c], alphabet[key[c]]);
    state.best = { key: map, text: applyKey(text, map, alphabet), score: len > 3 ? s / (len - 3) : 0 };
    return true;
  }

  function nextStart() {
    const k = state.climbs;
    if (k === 0) { if (start) keyFromMap(start, key); else frequencyKey(key); return; }
    if (k % 2 === 1 || bestScore === -Infinity || movable.length < 2) { randomKey(key); return; }
    // Shake the best key: a few random swaps.
    key.set(bestKey);
    const swaps = 2 + Math.floor(random() * 4);
    for (let i = 0; i < swaps; i += 1) {
      const a = movablePresent[Math.floor(random() * movablePresent.length)];
      const b = movable[Math.floor(random() * movable.length)];
      if (a === undefined) break;
      [key[a], key[b]] = [key[b], key[a]];
    }
  }

  /**
   * Climb again from new starting keys, for `climbs` climbs or about `ms`
   * milliseconds (whichever is given; at least one climb). Returns true if the
   * best key improved.
   */
  state.run = ({ ms, climbs } = {}) => {
    const until = ms !== undefined ? Date.now() + ms : Infinity;
    const count = climbs ?? (ms !== undefined ? Infinity : 1);
    let better = false;
    for (let i = 0; i < count; i += 1) {
      if (i > 0 && Date.now() >= until) break;
      nextStart();
      if (keep(climb())) better = true;
      state.climbs += 1;
      if (!movablePresent.length) break;
    }
    return better;
  };
  return state;
}

/** Apply a key (Map cipher → plain letter, upper case) to a text, keeping case and other characters. */
export function applyKey(text, map, alphabet) {
  let out = '';
  for (const ch of String(text)) {
    const up = ch.toUpperCase();
    const m = up.length === 1 && alphabet.includes(up) ? map.get(up) : undefined;
    out += m === undefined ? ch : (ch === up ? m : m.toLowerCase());
  }
  return out;
}

/** A key as text for the fixed-letters field: "A=T B=H …" (cipher letter = plain letter). */
export function keyToPairs(map) {
  return [...map].sort((a, b) => a[0].localeCompare(b[0], 'sv')).map(([c, p]) => `${c}=${p}`).join(' ');
}

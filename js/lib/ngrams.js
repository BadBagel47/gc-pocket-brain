// Letter n-gram models for English and Swedish (F-016), used to score how much a
// candidate plain text looks like the language. Built when first needed from the
// project's own training text (ngramtext.js) and word lists (wordlist.js).
//
// The model gives log P(letter | three letters before it). Counts are smoothed by
// backing off to shorter contexts (quadgram → trigram → bigram → single letter),
// so letter groups that never occur in the small training text still get a
// sensible, lower score. Spaces and punctuation are ignored.

import { EN_TEXT, SV_TEXT } from './ngramtext.js';
import { EN_WORDS, SV_WORDS } from './wordlist.js';
import { getAlphabet } from './alphabet.js';

const TEXTS = { en: EN_TEXT, sv: SV_TEXT };
const WORDS = { en: EN_WORDS, sv: SV_WORDS };
// Each word of the word lists counts this much (the prose counts 1 per letter group).
const WORD_WEIGHT = 1;
// How strongly the longer contexts lean on the shorter ones (tried on test texts:
// strong smoothing suits the small training text).
const SMOOTHING = 15;
// Shuffled copies of the training text (see getModel) and how much each counts.
const SHUFFLES = 8;
const SHUFFLE_WEIGHT = 0.25;
const models = {};

/** Letter indices of a text in the alphabet; other characters are skipped. */
export function toIndices(text, alphabet) {
  const out = [];
  for (const ch of String(text).toUpperCase()) {
    const i = alphabet.indexOf(ch);
    if (i !== -1 && ch.length === 1) out.push(i);
  }
  return out;
}

function count(seqs, n) {
  const c1 = new Float64Array(n);
  const c2 = new Float64Array(n * n);
  const c3 = new Float64Array(n * n * n);
  const c4 = new Float64Array(n * n * n * n);
  for (const [s, w] of seqs) {
    for (let i = 0; i < s.length; i += 1) {
      c1[s[i]] += w;
      if (i >= 1) c2[s[i - 1] * n + s[i]] += w;
      if (i >= 2) c3[(s[i - 2] * n + s[i - 1]) * n + s[i]] += w;
      if (i >= 3) c4[((s[i - 3] * n + s[i - 2]) * n + s[i - 1]) * n + s[i]] += w;
    }
  }
  return { c1, c2, c3, c4 };
}

/**
 * The model of a language ('en' or 'sv'): { lang, alphabet, n, table, p1 }, where
 * table[((a·n + b)·n + c)·n + d] is log P(d | a b c) and p1[a] is the share of
 * letter a. Cached after the first call.
 */
export function getModel(lang = 'en') {
  const id = lang === 'sv' ? 'sv' : 'en';
  if (models[id]) return models[id];
  const alphabet = getAlphabet(id);
  const n = alphabet.length;
  const seqs = [[toIndices(TEXTS[id], alphabet), 1]];
  // The same words in shuffled orders: the training text alone has few examples of
  // how one word ends and the next begins (e.g. "…ing c…"), which ciphers need.
  const words = TEXTS[id].split(/\s+/).filter(Boolean);
  let seed = 7;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let k = 0; k < SHUFFLES; k += 1) {
    const w = words.slice();
    for (let i = w.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [w[i], w[j]] = [w[j], w[i]];
    }
    seqs.push([toIndices(w.join(' '), alphabet), SHUFFLE_WEIGHT]);
  }
  for (const w of WORDS[id].split(/\s+/)) if (w.length > 1) seqs.push([toIndices(w, alphabet), WORD_WEIGHT]);
  const { c1, c2, c3, c4 } = count(seqs, n);

  // Smoothed conditional probabilities, each backing off to the shorter context.
  let total = 0;
  for (let a = 0; a < n; a += 1) total += c1[a];
  const p1 = new Float64Array(n);
  for (let a = 0; a < n; a += 1) p1[a] = (c1[a] + 0.5) / (total + 0.5 * n);
  const backoff = (counts, ctxSize, lower, strength) => {
    // counts has ctxSize·n entries; lower(ctx, d) is the shorter-context probability.
    const p = new Float64Array(ctxSize * n);
    for (let ctx = 0; ctx < ctxSize; ctx += 1) {
      let sum = 0;
      for (let d = 0; d < n; d += 1) sum += counts[ctx * n + d];
      for (let d = 0; d < n; d += 1) p[ctx * n + d] = (counts[ctx * n + d] + strength * lower(ctx, d)) / (sum + strength);
    }
    return p;
  };
  const p2 = backoff(c2, n, (a, d) => p1[d], 2);
  const p3 = backoff(c3, n * n, (ab, d) => p2[(ab % n) * n + d], SMOOTHING);
  const p4 = backoff(c4, n * n * n, (abc, d) => p3[(abc % (n * n)) * n + d], SMOOTHING);
  const table = new Float32Array(p4.length);
  for (let i = 0; i < p4.length; i += 1) table[i] = Math.log(p4[i]);
  models[id] = { lang: id, alphabet, n, table, p1 };
  return models[id];
}

/**
 * Average log probability per letter of a sequence of letter indices under the
 * model (higher is more like the language; real text is about −2.3 in English).
 * The first three letters, which have no full context, are not counted.
 */
export function scoreIndices(seq, model) {
  const { n, table } = model;
  if (seq.length < 4) return -Infinity;
  let sum = 0;
  let ctx = (seq[0] * n + seq[1]) * n + seq[2];
  const mod3 = n * n * n;
  for (let i = 3; i < seq.length; i += 1) {
    const idx = ctx * n + seq[i];
    sum += table[idx];
    ctx = idx % mod3;
  }
  return sum / (seq.length - 3);
}

/** Average log probability per letter of a text in a language (see scoreIndices). */
export function ngramScore(text, lang = 'en') {
  const model = getModel(lang);
  return scoreIndices(toIndices(text, model.alphabet), model);
}

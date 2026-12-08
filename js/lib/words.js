// Word tools (F-013): pattern search and anagrams over the small built-in
// word lists (see wordlist.js and the common words in language.js). No DOM.

import { EN_WORDS, SV_WORDS } from './wordlist.js';
import { commonWords } from './language.js';

const LETTERS = { en: /^[A-Z]+$/, sv: /^[A-ZÅÄÖ]+$/ };
const lists = {};

/** All words of a language, upper case, without duplicates, sorted. */
export function wordList(language = 'en') {
  const lang = language === 'sv' ? 'sv' : 'en';
  if (!lists[lang]) {
    const raw = `${lang === 'sv' ? SV_WORDS : EN_WORDS} ${commonWords(lang).join(' ')}`;
    const set = new Set(raw.toUpperCase().split(/\s+/).filter((w) => w.length > 0 && LETTERS[lang].test(w)));
    lists[lang] = [...set].sort((a, b) => a.localeCompare(b, lang));
  }
  return lists[lang];
}

const DEFAULT_LIMIT = 300;

function cleanPattern(text, lang) {
  const letter = lang === 'sv' ? /[A-ZÅÄÖ]/ : /[A-Z]/;
  const s = String(text).trim().toUpperCase().replace(/\s+/g, '');
  const chars = [...s];
  if (chars.some((c) => c !== '?' && c !== '*' && !letter.test(c))) return null;
  return chars;
}

/**
 * Search the word list. mode 'fixed': letters stand for themselves, ? is any
 * one letter and * any number of letters (also none). mode 'repeat': each
 * different letter in the pattern is a different letter in the word and equal
 * letters mean equal letters (ABCCA); ? is any letter.
 * Returns { words, total } (words is cut at `limit`), or { error: 'letters' }.
 */
export function findPattern(pattern, { language = 'en', mode = 'fixed', limit = DEFAULT_LIMIT } = {}) {
  const lang = language === 'sv' ? 'sv' : 'en';
  const chars = cleanPattern(pattern, lang);
  if (!chars) return { error: 'letters' };
  if (!chars.length) return { words: [], total: 0 };
  const list = wordList(lang);
  let test;
  if (mode === 'repeat') {
    const n = chars.length;
    test = (w) => {
      if (w.length !== n) return false;
      const forward = new Map(); // pattern letter → word letter
      const used = new Map(); // word letter → pattern letter
      for (let i = 0; i < n; i += 1) {
        const p = chars[i];
        if (p === '?' || p === '*') continue;
        if (forward.has(p)) { if (forward.get(p) !== w[i]) return false; } else {
          if (used.has(w[i])) return false;
          forward.set(p, w[i]); used.set(w[i], p);
        }
      }
      return true;
    };
  } else {
    const source = chars.map((c) => (c === '?' ? '.' : c === '*' ? '.*' : c)).join('');
    const re = new RegExp(`^${source}$`, 'u');
    test = (w) => re.test(w);
  }
  const all = list.filter(test);
  return { words: all.slice(0, limit), total: all.length };
}

const MAX_LETTERS = 30;

/**
 * Anagrams of a set of letters. A ? stands for any one letter (a blank).
 * mode 'exact': words that use all the letters. mode 'sub': any word that can
 * be made from some of them. Returns { words, total } (longest first, cut at
 * `limit`), or { error: 'letters' | 'long' }.
 */
export function findAnagrams(letters, { language = 'en', mode = 'exact', limit = DEFAULT_LIMIT } = {}) {
  const lang = language === 'sv' ? 'sv' : 'en';
  const chars = cleanPattern(letters, lang);
  if (!chars || chars.includes('*')) return { error: 'letters' };
  if (!chars.length) return { words: [], total: 0 };
  if (chars.length > MAX_LETTERS) return { error: 'long' };
  const blanks = chars.filter((c) => c === '?').length;
  const have = new Map();
  for (const c of chars) if (c !== '?') have.set(c, (have.get(c) || 0) + 1);
  const n = chars.length;
  const fits = (w) => {
    if (mode === 'sub' ? w.length > n : w.length !== n) return false;
    let missing = 0;
    const left = new Map(have);
    for (const c of w) {
      const k = left.get(c) || 0;
      if (k > 0) left.set(c, k - 1); else missing += 1;
      if (missing > blanks) return false;
    }
    // Exact mode must also use every given letter, i.e. as many blanks as are missing.
    return mode === 'sub' || missing === blanks;
  };
  const all = wordList(lang).filter(fits);
  if (mode === 'sub') all.sort((a, b) => b.length - a.length || a.localeCompare(b, lang));
  return { words: all.slice(0, limit), total: all.length };
}

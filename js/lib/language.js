// Scores how much a text looks like English or Swedish.
// The letter frequencies and word lists are small, hand-made lists for this project.

import { replaceNumberWords } from './numberwords.js';

const FREQ = {
  en: {
    E: 12.7, T: 9.1, A: 8.2, O: 7.5, I: 7.0, N: 6.7, S: 6.3, H: 6.1, R: 6.0, D: 4.3, L: 4.0, C: 2.8, U: 2.8,
    M: 2.4, W: 2.4, F: 2.2, G: 2.0, Y: 2.0, P: 1.9, B: 1.5, V: 1.0, K: 0.8, J: 0.15, X: 0.15, Q: 0.1, Z: 0.07,
  },
  sv: {
    E: 10.1, A: 9.4, N: 8.5, R: 8.4, T: 7.7, S: 6.6, I: 5.8, L: 5.3, D: 4.7, O: 4.5, M: 3.5, K: 3.1, G: 2.9,
    V: 2.4, H: 2.1, F: 2.0, U: 1.9, P: 1.8, Ä: 1.8, B: 1.5, C: 1.5, Å: 1.3, Ö: 1.3, Y: 0.7, J: 0.6, X: 0.16,
    W: 0.14, Z: 0.07, Q: 0.02,
  },
};

const WORDS = {
  en: `the of and to in is it you that he was for on are as with his they at be this have from or one had by
    but not what all were we when your can said there use an each which she do how their if will up other about
    out many then them these so some her would make like him into time has look two more write go see number no
    way could people my than first water been call who its now find long down day did get come made may part
    over new after under back behind tree stone rock left right walk steps meter meters metres north south east
    west degrees minutes coordinates cache final stage look find here near next road bridge path church sign
    count letters word answer point zero three four five six seven eight nine ten twenty thirty forty fifty
    sixty seventy eighty ninety hundred thousand puzzle solve key code secret hidden top bottom under above
    below inside outside wall fence post bench lamp old big small red green blue black white`,
  sv: `och i att det som en på är av för med till den har de inte om ett han men var jag sig från vi så kan man
    när år säger hon under också efter eller nu sin där vid mot ska skulle kommer ut får finns vara hade alla
    andra mycket än här då sedan över bara in blir upp även vad få två vill ha många hur mer går sverige kronor
    detta nya procent skriver hans utan sina något svensk allt första fick måste mellan blev bli dag någon några
    sitt stora varit dem bland bra tre ta genom del hela annat fram gör ingen stockholm göra enligt mig redan
    inom kom du helt ner hos gå norr nord söder syd öster öst väster väst grader minuter koordinater cachen
    finalen steg meter träd sten bakom vid bron vägen kyrkan skylten räkna bokstäver ordet svaret fyra fem sex
    sju åtta nio tio tjugo trettio fyrtio femtio sextio sjuttio åttio nittio hundra tusen gåta lös nyckel kod
    hemlig gömd under ovanför nedanför inne ute vägg staket stolpe bänk lampa gammal stor liten röd grön blå
    svart vit titta hitta här nära nästa`,
};

/** Letters of a language from most to least common, as a string ("ETAOIN…"). */
export function letterOrder(lang) {
  return Object.entries(FREQ[lang] || FREQ.en).sort((a, b) => b[1] - a[1]).map(([ch]) => ch).join('');
}

/** The small built-in list of common words of a language (lower case). */
export function commonWords(lang) {
  return [...(WORD_SETS[lang] || [])];
}

const WORD_SETS =Object.fromEntries(Object.entries(WORDS).map(([lang, list]) => [lang, new Set(list.split(/\s+/).filter(Boolean))]));

function letters(text, lang) {
  const allowed = lang === 'sv' ? /[A-ZÅÄÖ]/ : /[A-Z]/;
  return [...String(text).toUpperCase()].filter((ch) => allowed.test(ch));
}

/** 0..1: how close the letter frequencies are to the language. */
function frequencyFit(text, lang) {
  const ls = letters(text, lang);
  if (ls.length < 4) return 0;
  const counts = {};
  for (const ch of ls) counts[ch] = (counts[ch] || 0) + 1;
  // Overlap of the two distributions (1 = identical).
  let overlap = 0;
  for (const [ch, pct] of Object.entries(FREQ[lang])) overlap += Math.min(pct / 100, (counts[ch] || 0) / ls.length);
  // Short texts cannot match well; scale the expectation down for them.
  const expected = Math.min(0.85, 0.45 + ls.length / 100);
  return Math.max(0, Math.min(1, (overlap - 0.35) / (expected - 0.35)));
}

/** 0..1: share of the letters that belong to known words. Handles texts without spaces. */
function wordCoverage(text, lang) {
  const set = WORD_SETS[lang];
  const clean = String(text).toLowerCase().replace(/[^a-zåäöé\s]/g, ' ');
  const total = clean.replace(/\s/g, '').length;
  if (!total) return 0;
  let covered = 0;
  for (const chunk of clean.split(/\s+/).filter(Boolean)) {
    if (set.has(chunk) && chunk.length > 1) { covered += chunk.length; continue; }
    covered += segmentCoverage(chunk, set);
  }
  return covered / total;
}

/** Best number of letters in a chunk covered by known words of length ≥ 3 (dynamic programming). */
function segmentCoverage(chunk, set) {
  if (chunk.length < 6) return 0;
  const n = chunk.length;
  const best = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i += 1) {
    best[i] = best[i - 1];
    for (let len = 3; len <= Math.min(12, i); len += 1) {
      if (set.has(chunk.slice(i - len, i))) best[i] = Math.max(best[i], best[i - len] + len);
    }
  }
  return best[n] * 0.9;
}

/** Share of characters that are letters, digits or spaces (gibberish has many symbols). */
function cleanliness(text) {
  const s = String(text);
  if (!s.length) return 0;
  const good = (s.match(/[\p{L}\p{N}\s.,:°'-]/gu) || []).length;
  return good / s.length;
}

/**
 * Score a text for the given languages. Returns { score: 0..1, lang }.
 * Number words count as words, since geocaching answers are often numbers.
 */
export function scoreText(text, languages = ['en', 'sv']) {
  let best = { score: 0, lang: languages[0] || 'en' };
  const clean = cleanliness(text);
  for (const lang of languages) {
    if (!FREQ[lang]) continue;
    const words = wordCoverage(text, lang);
    const freq = frequencyFit(text, lang);
    const score = Math.max(0, Math.min(1, (0.62 * words + 0.38 * freq) * (0.4 + 0.6 * clean)));
    if (score > best.score) best = { score, lang };
  }
  return best;
}

const COORD_WORDS = /\b(north|south|east|west|norr|nord|söder|syd|öster|öst|väster|väst|degrees?|grader|minutes?|minuter)\b/i;
const COORD_PATTERN = /\b[NS]\s?\d{1,2}\s*°?\s*\d{1,2}[.,]\d{1,3}\b|\b[EWÖV]\s?0?\d{1,3}\s*°?\s*\d{1,2}[.,]\d{1,3}\b|\b[NS]\s?\d{2}\b/;

/** True if the text looks like it holds a coordinate or coordinate words. */
export function looksLikeCoordinate(text, languages = ['en', 'sv']) {
  const s = String(text);
  if (COORD_PATTERN.test(s)) return true;
  if (!COORD_WORDS.test(s)) return false;
  return replaceNumberWords(s, languages).count > 0 || /\d/.test(s);
}

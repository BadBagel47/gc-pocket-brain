// Classic text ciphers. All functions keep spaces, digits and punctuation.

import { getAlphabet, mapLetters, mod, lettersOnly } from './alphabet.js';

/** Shift every letter by `shift` steps (negative = back). */
export function caesar(text, shift, alphabetId = 'en') {
  const alphabet = getAlphabet(alphabetId);
  return mapLetters(text, alphabet, (i) => i + shift);
}

/** Every possible shift, 1 .. size-1, decoding direction (back by n). */
export function allCaesar(text, alphabetId = 'en') {
  const size = getAlphabet(alphabetId).length;
  const out = [];
  for (let shift = 1; shift < size; shift += 1) {
    out.push({ shift, text: caesar(text, -shift, alphabetId) });
  }
  return out;
}

export function rot13(text) {
  return caesar(text, 13, 'en');
}

/** ROT47: rotates the printable ASCII characters ! to ~ by 47. */
export function rot47(text) {
  let out = '';
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    out += code >= 33 && code <= 126 ? String.fromCharCode(33 + ((code - 33 + 47) % 94)) : ch;
  }
  return out;
}

/** Atbash: A↔Z, B↔Y … within the chosen alphabet. */
export function atbash(text, alphabetId = 'en') {
  const alphabet = getAlphabet(alphabetId);
  return mapLetters(text, alphabet, (i, size) => size - 1 - i);
}

/**
 * Vigenère with a letter key. Non-letters pass through and do not use up a
 * key letter. decode=true reverses the cipher.
 */
export function vigenere(text, key, { decode = false, alphabetId = 'en' } = {}) {
  const alphabet = getAlphabet(alphabetId);
  const shifts = [...lettersOnly(key, alphabet)].map((ch) => alphabet.indexOf(ch));
  if (shifts.length === 0) return String(text);
  const sign = decode ? -1 : 1;
  return mapLetters(text, alphabet, (i, size, n) => i + sign * shifts[n % shifts.length]);
}

/** Reverse the whole text, character by character (keeps å, ä, ö and emoji whole). */
export function reverse(text) {
  return [...String(text)].reverse().join('');
}

/** Reverse each word but keep the word order. */
export function reverseWords(text) {
  return String(text).replace(/\S+/gu, (word) => reverse(word));
}

/** Count letters of the alphabet. Returns [{ letter, count, percent }] in alphabet order. */
export function letterFrequency(text, alphabetId = 'en') {
  const alphabet = getAlphabet(alphabetId);
  const letters = lettersOnly(text, alphabet);
  const counts = new Map([...alphabet].map((ch) => [ch, 0]));
  for (const ch of letters) counts.set(ch, counts.get(ch) + 1);
  const total = letters.length || 1;
  return [...counts].map(([letter, count]) => ({ letter, count, percent: (count / total) * 100 }));
}

const SV_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ';

/** Counts and sums for the text analysis: A=1 … Z=26, Å=27 Ä=28 Ö=29; vowels are AEIOUYÅÄÖ. */
export function textStats(text) {
  const chars = [...String(text)];
  const stats = { characters: chars.length, noSpaces: 0, letters: 0, digits: 0, words: 0, vowels: 0, consonants: 0, letterSum: 0, digitSum: 0 };
  for (const ch of chars) {
    if (!/\s/.test(ch)) stats.noSpaces += 1;
    const n = SV_LETTERS.indexOf(ch.toUpperCase()) + 1;
    if (n) {
      stats.letters += 1;
      stats.letterSum += n;
      if ('AEIOUYÅÄÖ'.includes(ch.toUpperCase())) stats.vowels += 1; else stats.consonants += 1;
    } else if (ch >= '0' && ch <= '9') {
      stats.digits += 1;
      stats.digitSum += Number(ch);
    }
  }
  // A word is a run of non-space characters that holds a letter or a digit (not a lone dash).
  stats.words = String(text).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return stats;
}

export { mod };

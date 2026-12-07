// Alphabets used by letter-based tools. Swedish adds Å, Ä, Ö after Z (29 letters).

export const ALPHABETS = Object.freeze({
  en: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  sv: 'ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ',
});

export const ALPHABET_NAMES = Object.freeze({
  en: 'English (A–Z)',
  sv: 'Swedish (A–Ö)',
});

export function getAlphabet(id = 'en') {
  return ALPHABETS[id] || ALPHABETS.en;
}

/**
 * Apply fn to every letter of text that is in the alphabet, keeping case and
 * leaving all other characters untouched. fn(index, size, letterCount) returns
 * the new index; letterCount counts alphabet letters seen so far (for keys).
 */
export function mapLetters(text, alphabet, fn) {
  const size = alphabet.length;
  let count = 0;
  let out = '';
  for (const ch of String(text)) {
    const upper = ch.toUpperCase();
    const index = alphabet.indexOf(upper);
    if (index === -1 || upper.length !== 1) {
      out += ch;
      continue;
    }
    const next = mod(fn(index, size, count), size);
    count += 1;
    const mapped = alphabet[next];
    out += ch === upper ? mapped : mapped.toLowerCase();
  }
  return out;
}

export function mod(n, m) {
  return ((n % m) + m) % m;
}

/** Letters of text that belong to the alphabet, upper case. */
export function lettersOnly(text, alphabet) {
  let out = '';
  for (const ch of String(text).toUpperCase()) if (alphabet.includes(ch)) out += ch;
  return out;
}

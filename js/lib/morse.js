// Morse code and the NATO phonetic alphabet.

export const MORSE = Object.freeze({
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
  K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
  U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  Å: '.--.-', Ä: '.-.-', Ö: '---.', É: '..-..', Ü: '..--',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-',
  '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '"': '.-..-.', '@': '.--.-.',
});

const FROM_MORSE = new Map(Object.entries(MORSE).map(([ch, code]) => [code, ch]));

/** Normalise the many ways people write dots and dashes. */
export function normaliseMorse(input) {
  return String(input)
    .replace(/[·•∙⋅*]/g, '.')
    .replace(/[–—−_]/g, '-')
    .replace(/\s*[/|]\s*/g, ' / ')
    .trim();
}

/** True if the input only holds dots, dashes and separators. */
export function looksLikeMorse(input) {
  const s = normaliseMorse(input);
  return s.length > 0 && /^[.\-\s/]+$/.test(s) && /[.-]/.test(s);
}

/**
 * Decode Morse. Letters are separated by spaces; words by "/", "|" or two or
 * more spaces. Unknown codes become "?".
 */
export function decodeMorse(input) {
  const s = normaliseMorse(input).replace(/ {2,}/g, ' / ');
  return s
    .split(' / ')
    .map((word) => word.trim().split(/\s+/).filter(Boolean).map((code) => FROM_MORSE.get(code) ?? '?').join(''))
    .filter((word) => word.length)
    .join(' ');
}

export function encodeMorse(text) {
  return String(text)
    .toUpperCase()
    .trim()
    .split(/\s+/)
    .map((word) => [...word].map((ch) => MORSE[ch] ?? '?').join(' '))
    .join(' / ');
}

export const NATO = Object.freeze([
  ['A', 'Alfa'], ['B', 'Bravo'], ['C', 'Charlie'], ['D', 'Delta'], ['E', 'Echo'], ['F', 'Foxtrot'],
  ['G', 'Golf'], ['H', 'Hotel'], ['I', 'India'], ['J', 'Juliett'], ['K', 'Kilo'], ['L', 'Lima'],
  ['M', 'Mike'], ['N', 'November'], ['O', 'Oscar'], ['P', 'Papa'], ['Q', 'Quebec'], ['R', 'Romeo'],
  ['S', 'Sierra'], ['T', 'Tango'], ['U', 'Uniform'], ['V', 'Victor'], ['W', 'Whiskey'], ['X', 'X-ray'],
  ['Y', 'Yankee'], ['Z', 'Zulu'],
]);

/** "Alfa Bravo" → "AB"; unknown words are kept in brackets. */
export function decodeNato(text) {
  const lookup = new Map(NATO.map(([letter, word]) => [word.toLowerCase().replace('-', ''), letter]));
  lookup.set('alpha', 'A');
  lookup.set('juliet', 'J');
  lookup.set('whisky', 'W');
  return String(text)
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((word) => lookup.get(word.toLowerCase().replace('-', '')) ?? `[${word}]`)
    .join('');
}

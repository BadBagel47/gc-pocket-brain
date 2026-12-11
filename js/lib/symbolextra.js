// More symbol alphabets (F-030): Hexahue and the seven-segment display. Same drawing steps as
// symboldata.js. Hexahue colours are literal hex values (the 'k' step accepts those).
// The seven-segment shapes use 'f' for a lit segment and 'u' for an unlit one (drawn faintly).

// ---------- Hexahue ----------

// The six colours of the letters (each letter uses every colour once) and the three greys of the digits.
export const HEXAHUE_COLOURS = {
  R: '#E8202A', G: '#1FB04A', B: '#2740E0', Y: '#F7E017', C: '#14C8E6', M: '#E81EB4',
  W: '#FFFFFF', K: '#101010', X: '#808080',
};

// Each letter lists its cells row by row, left to right (2 wide, 3 tall). A is the first
// arrangement; each next letter moves one colour one place (the usual Hexahue table).
const HEXAHUE_LETTERS = [
  'MRGYBC', 'RMGYBC', 'RGMYBC', 'RGYMBC', 'RGYBMC', 'RGYBCM', 'GRYBCM', 'GYRBCM', 'GYBRCM', 'GYBCRM', 'GYBCMR', 'YGBCMR', 'YBGCMR',
  'YBCGMR', 'YBCMGR', 'YBCMRG', 'BYCMRG', 'BCYMRG', 'BCMYRG', 'BCMRYG', 'BCMRGY', 'CBMRGY', 'CMBRGY', 'CMRBGY', 'CMRGBY', 'CMRGYB',
];
const HEXAHUE_OTHER = {
  0: 'KXWKXW', 1: 'XKWKXW', 2: 'XWKKXW', 3: 'XWKXKW', 4: 'XWKXWK', 5: 'WXKXWK', 6: 'WKXXWK', 7: 'WKXWXK', 8: 'WKXWKX', 9: 'KWXWKX',
  '.': 'KWWKKW', ',': 'WKKWWK',
};

export const HEXAHUE_CELLS = Object.freeze({
  ...Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((ch, i) => [ch, HEXAHUE_LETTERS[i]])),
  ...Object.fromEntries(Object.entries(HEXAHUE_OTHER).map(([k, v]) => [String(k), v])),
});

function hexahue() {
  const symbols = Object.entries(HEXAHUE_CELLS).map(([ch, cells]) => {
    const shape = [];
    [...cells].forEach((c, i) => {
      const x = (i % 2) * 10; const y = Math.floor(i / 2) * 10;
      shape.push(['k', `M${x} ${y}h10v10h-10z`, HEXAHUE_COLOURS[c]]);
    });
    shape.push(['e', 'M0 0h20v30h-20z']);
    const names = { R: 'red', G: 'green', B: 'blue', Y: 'yellow', C: 'cyan', M: 'magenta', W: 'white', K: 'black', X: 'grey' };
    const tags = ['colour', ...new Set([...cells].map((c) => names[c]))];
    return { ch, shape, tags };
  });
  return { id: 'hexahue', name: 'Hexahue', box: [20, 30], stroke: 1, symbols, aliases: {} };
}

// ---------- Seven-segment display ----------

// Segments a–g: top, upper right, lower right, bottom, lower left, upper left, middle.
export const SEGMENT_PATHS = {
  a: 'M4.5 3L6.5 1H13.5L15.5 3L13.5 5H6.5Z',
  b: 'M17 4.5L19 6.5V14.5L17 16.5L15 14.5V6.5Z',
  c: 'M17 18.5L19 20.5V28.5L17 30.5L15 28.5V20.5Z',
  d: 'M4.5 31L6.5 29H13.5L15.5 31L13.5 33H6.5Z',
  e: 'M3 18.5L5 20.5V28.5L3 30.5L1 28.5V20.5Z',
  f: 'M3 4.5L5 6.5V14.5L3 16.5L1 14.5V6.5Z',
  g: 'M4.5 17L6.5 15H13.5L15.5 17L13.5 19H6.5Z',
};
export const SEGMENT_IDS = 'abcdefg';

// Which segments light up for each character (the usual forms; a few letters are lower case on real displays).
export const SEGMENT_CHARS = Object.freeze({
  0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
  A: 'abcefg', B: 'cdefg', C: 'adef', D: 'bcdeg', E: 'adefg', F: 'aefg', G: 'acdef', H: 'bcefg', J: 'bcde', L: 'def',
  N: 'ceg', P: 'abefg', R: 'eg', T: 'defg', U: 'bcdef', Y: 'bcdfg', '-': 'g',
});
// Letters that look like a digit on a display.
export const SEGMENT_ALIASES = Object.freeze({ O: '0', I: '1', S: '5', Z: '2' });

/** The characters whose lit segments are exactly the given ones (a string such as "abg" or an iterable). */
export function charsForSegments(lit) {
  const want = [...new Set(lit)].sort().join('');
  return Object.entries(SEGMENT_CHARS).filter(([, segs]) => [...segs].sort().join('') === want).map(([ch]) => ch);
}

function sevenSegment() {
  const symbols = Object.entries(SEGMENT_CHARS).map(([ch, lit]) => ({
    ch,
    shape: [...SEGMENT_IDS].map((s) => [lit.includes(s) ? 'f' : 'u', SEGMENT_PATHS[s]]),
    tags: ['bars'],
  }));
  return { id: 'sevensegment', name: 'Seven-segment display', box: [20, 34], stroke: 1, symbols, aliases: { ...SEGMENT_ALIASES } };
}

export function extraAlphabets() {
  return [hexahue(), sevenSegment()];
}

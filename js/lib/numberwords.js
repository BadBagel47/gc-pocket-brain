// Number words in English and Swedish → digits.
// English: "forty-two", "one hundred and five", "fifty nine".
// Swedish (written together): "fyrtiotvå", "etthundrafem", "femtionio", "tvåtusentjugofem".

const EN_UNITS = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const EN_TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const EN_SCALES = { hundred: 100, thousand: 1000, million: 1_000_000 };

// Swedish morphemes, longest first so greedy matching works ("sjutton" before "sju").
const SV_PARTS = [
  ['miljoner', 1_000_000, 'scale'], ['miljon', 1_000_000, 'scale'], ['ettusen', 1000, 'scale1'],
  ['tusen', 1000, 'scale'], ['hundra', 100, 'scale'],
  ['sjuttio', 70, 'tens'], ['nittio', 90, 'tens'], ['åttio', 80, 'tens'], ['sextio', 60, 'tens'],
  ['femtio', 50, 'tens'], ['fyrtio', 40, 'tens'], ['förtio', 40, 'tens'], ['trettio', 30, 'tens'], ['tjugo', 20, 'tens'], ['tjugu', 20, 'tens'],
  ['aderton', 18, 'unit'], ['sjutton', 17, 'unit'], ['fjorton', 14, 'unit'], ['nitton', 19, 'unit'], ['tretton', 13, 'unit'],
  ['sexton', 16, 'unit'], ['femton', 15, 'unit'], ['arton', 18, 'unit'],
  ['elva', 11, 'unit'], ['tolv', 12, 'unit'],
  ['noll', 0, 'unit'], ['fyra', 4, 'unit'], ['åtta', 8, 'unit'],
  ['ett', 1, 'unit'], ['två', 2, 'unit'], ['tre', 3, 'unit'], ['fem', 5, 'unit'], ['sex', 6, 'unit'],
  ['sju', 7, 'unit'], ['nio', 9, 'unit'], ['tio', 10, 'unit'], ['en', 1, 'unit'],
];

/** Combine tokens of {value, kind} into a number using scale words. */
function combine(tokens) {
  if (!tokens.length) return null;
  let total = 0;
  let current = 0;
  let any = false;
  for (const { value, kind } of tokens) {
    any = true;
    if (kind === 'scale') {
      if (value === 100) current = (current || 1) * 100;
      else { total += (current || 1) * value; current = 0; }
    } else {
      current += value;
    }
  }
  return any ? total + current : null;
}

/**
 * True if the parts form a real number: between scale words, at most one tens
 * word followed by one unit 1–9, or a single unit/teen ("femnio" and "tretre"
 * are not numbers). The same scale word may not follow itself.
 */
function validSwedish(tokens) {
  let group = [];
  let lastScale = null;
  const groupOk = () => {
    if (group.length === 0) return true;
    if (group.length === 1) return true;
    return group.length === 2 && group[0].kind === 'tens' && group[1].kind === 'unit' && group[1].value >= 1 && group[1].value <= 9;
  };
  for (const t of tokens) {
    if (t.kind === 'scale') {
      if (!groupOk() || (lastScale === t.value && !group.length)) return false;
      if (t.value === 100 && group.length && group[0].value >= 10) return false; // "tiohundra" is not used for 1000
      lastScale = t.value;
      group = [];
    } else {
      group.push(t);
    }
  }
  return groupOk();
}

/** Swedish word (written together) → number, or null. */
export function swedishWordToNumber(word) {
  const s = String(word).toLowerCase();
  // "en" and "ett" alone are ordinary words far more often than numbers.
  if (!s || s === 'en' || s === 'ett') return null;
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const part = SV_PARTS.find(([p]) => s.startsWith(p, i));
    if (!part) return null;
    // "ettusen" is "ett" + "tusen" written with one t.
    tokens.push(part[2] === 'scale1' ? { value: 1000, kind: 'scale' } : { value: part[1], kind: part[2] });
    i += part[0].length;
  }
  if (!validSwedish(tokens)) return null;
  return combine(tokens);
}

/**
 * English phrase → list of numbers. A run like "fifty nine fifty one" holds two
 * numbers (59 and 51), so a new number starts whenever a word cannot continue
 * the current one.
 */
export function englishWordsToNumbers(phrase) {
  const words = String(phrase).toLowerCase().split(/[\s-]+/).filter(Boolean);
  if (!words.length) return null;
  const groups = [];
  let group = [];
  let last = null; // kind of the previous word: 'unit' (0-9), 'teen' (10-19), 'tens', 'scale'
  for (const w of words) {
    // "and" only joins after hundred/thousand ("one hundred and five"); otherwise it separates.
    if (w === 'and') {
      if (last !== 'scale' && group.length) { groups.push(group); group = []; last = null; }
      continue;
    }
    let token;
    if (Object.hasOwn(EN_UNITS, w)) token = { value: EN_UNITS[w], kind: EN_UNITS[w] < 10 ? 'unit' : 'teen' };
    else if (Object.hasOwn(EN_TENS, w)) token = { value: EN_TENS[w], kind: 'tens' };
    else if (Object.hasOwn(EN_SCALES, w)) token = { value: EN_SCALES[w], kind: 'scale' };
    else return null;
    const continues = last === null
      || token.kind === 'scale'
      || (last === 'tens' && token.kind === 'unit')
      || (last === 'scale' && token.kind !== 'scale');
    if (!continues) { groups.push(group); group = []; }
    group.push({ value: token.value, kind: token.kind === 'scale' ? 'scale' : 'unit' });
    last = token.kind;
  }
  if (group.length) groups.push(group);
  return groups.length ? groups.map(combine) : null;
}

/** English phrase → a single number (null if it holds more than one). */
export function englishWordsToNumber(phrase) {
  const list = englishWordsToNumbers(phrase);
  return list && list.length === 1 ? list[0] : null;
}

const EN_WORD = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|fou?rty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million)';
const EN_RUN = new RegExp(`\\b${EN_WORD}(?:(?:[\\s-]+|\\s+and\\s+)${EN_WORD})*\\b`, 'gi');

/**
 * Replace number words in a text with digits, in English and/or Swedish.
 * Returns { text, count } where count is how many numbers were replaced.
 */
export function replaceNumberWords(text, languages = ['en', 'sv']) {
  let count = 0;
  let out = String(text);
  if (languages.includes('en')) {
    out = out.replace(EN_RUN, (match) => {
      // A lone "one" or "oh" in ordinary text is usually a word, not a number.
      if (/^(one|oh)$/i.test(match.trim())) return match;
      const list = englishWordsToNumbers(match);
      if (!list) return match;
      count += list.length;
      return list.join(' ');
    });
  }
  if (languages.includes('sv')) {
    out = out.replace(/[A-Za-zÅÄÖåäö]+/g, (word) => {
      if (word.length < 3) return word;
      const n = swedishWordToNumber(word);
      if (n === null) return word;
      count += 1;
      return String(n);
    });
  }
  return { text: out, count };
}

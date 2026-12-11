// Resistor colour code (F-030): colour bands → value, tolerance and range, and value → bands. No DOM.

// id (English name), Swedish name, abbreviation, digit, multiplier exponent, tolerance %, temperature coefficient ppm/K, drawn colour
const BANDS = [
  ['black', 'svart', 'BK', 0, 0, null, 250, '#161616'],
  ['brown', 'brun', 'BN', 1, 1, 1, 100, '#7A4A2A'],
  ['red', 'röd', 'RD', 2, 2, 2, 50, '#D32F2F'],
  ['orange', 'orange', 'OG', 3, 3, null, 15, '#F57C00'],
  ['yellow', 'gul', 'YE', 4, 4, null, 25, '#FBC02D'],
  ['green', 'grön', 'GN', 5, 5, 0.5, 20, '#2E9A4A'],
  ['blue', 'blå', 'BU', 6, 6, 0.25, 10, '#1E6FD0'],
  ['violet', 'violett', 'VT', 7, 7, 0.1, 5, '#8E24AA'],
  ['grey', 'grå', 'GY', 8, 8, 0.05, 1, '#8D8D8D'],
  ['white', 'vit', 'WH', 9, 9, null, null, '#F5F5F5'],
  ['gold', 'guld', 'GD', null, -1, 5, null, '#C9A227'],
  ['silver', 'silver', 'SR', null, -2, 10, null, '#C0C0C0'],
];

export const RESISTOR_COLOURS = Object.freeze(BANDS.map(([id, sv, abbr, digit, mult, tol, tempco, hex]) => Object.freeze({ id, sv, abbr, digit, mult, tol, tempco, hex })));
const BY_ID = new Map(RESISTOR_COLOURS.map((c) => [c.id, c]));
const ALIASES = { gray: 'grey', purple: 'violet', lila: 'violet', lilla: 'violet', violett: 'violet' };

/** One word → colour id, or null. English and Swedish names and the usual two-letter codes. */
export function colourId(word) {
  const w = String(word).trim().toLowerCase();
  if (BY_ID.has(w)) return w;
  if (ALIASES[w]) return ALIASES[w];
  const c = RESISTOR_COLOURS.find((x) => x.sv === w || x.abbr.toLowerCase() === w);
  return c ? c.id : null;
}

/** "brown black red gold" → ['brown', …]; unknown words are returned in `unknown`. */
export function parseBands(text) {
  const words = String(text ?? '').split(/[\s,;/+-]+/).filter(Boolean);
  const ids = []; const unknown = [];
  for (const w of words) {
    const id = colourId(w);
    if (id) ids.push(id); else unknown.push(w);
  }
  return { ids, unknown };
}

const ohm = (digits, exp) => (exp >= 0 ? digits * 10 ** exp : digits / 10 ** -exp);

/**
 * Reads 3 to 6 bands. 3: 2 digits + multiplier (±20 %); 4: + tolerance; 5: 3 digits + multiplier + tolerance;
 * 6: as 5 + temperature coefficient.
 * Returns { ohms, tolerance, tempco, min, max, bands, reversed } or { error }.
 */
export function decodeBands(ids) {
  let list = [...ids];
  let reversed = false;
  if (list.length < 3 || list.length > 6) return { error: 'A resistor has 3 to 6 colour bands.' };
  // The first band is never gold or silver: then the resistor was read from the wrong end.
  if (['gold', 'silver'].includes(list[0]) && !['gold', 'silver'].includes(list[list.length - 1]) && list.length <= 5) { list = list.reverse(); reversed = true; }
  const n = list.length;
  const nDigits = n >= 5 ? 3 : 2;
  const digits = list.slice(0, nDigits).map((id) => BY_ID.get(id).digit);
  if (digits.some((d) => d === null)) return { error: 'Gold and silver cannot be a digit band. Check the order of the bands.' };
  const mult = BY_ID.get(list[nDigits]).mult;
  if (mult === null) return { error: 'This colour cannot be the multiplier band.' };
  let tolerance = 20;
  if (n >= 4) {
    const t = BY_ID.get(list[nDigits + 1]).tol;
    if (t === null) return { error: 'This colour cannot be the tolerance band.' };
    tolerance = t;
  }
  let tempco = null;
  if (n === 6) {
    tempco = BY_ID.get(list[5]).tempco;
    if (tempco === null) return { error: 'This colour cannot be the temperature coefficient band.' };
  }
  const digitValue = digits.reduce((a, d) => a * 10 + d, 0);
  const ohms = ohm(digitValue, mult);
  return { ohms, tolerance, tempco, min: ohms * (1 - tolerance / 100), max: ohms * (1 + tolerance / 100), bands: list, reversed };
}

const trimZeros = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);

/** 4700 → "4.7 kΩ"; at most 4 significant digits. */
export function formatOhms(v, decimal = '.') {
  if (!(v > 0)) return '0 Ω';
  const units = ['Ω', 'kΩ', 'MΩ', 'GΩ'];
  let u = Math.max(0, Math.min(3, Math.floor(Math.log10(v) / 3 + 1e-9)));
  let s = trimZeros((v / 1000 ** u).toPrecision(4));
  if (Number(s) >= 1000 && u < 3) { u += 1; s = trimZeros((v / 1000 ** u).toPrecision(4)); }
  return `${Number(s).toString().replace('.', decimal)} ${units[u]}`;
}

/**
 * Reads a value such as "4.7k", "4k7", "2R2", "220", "1M", "0,47", "10 kohm" into { digits, exp } (value = digits × 10^exp),
 * with the digits as a string without leading or trailing zeros. Returns { error } for anything else.
 */
export function parseValue(text) {
  const s = String(text ?? '').trim().toLowerCase().replace(/ω|ohms?|ohm/g, '').replace(/\s+/g, '');
  if (!s) return { error: 'Type a value, e.g. 4.7k.' };
  const unit = { r: 0, k: 3, m: 6, g: 9 };
  let m = s.match(/^(\d*)([rkmg])(\d+)$/);
  let mant; let shift;
  if (m) { mant = `${m[1] || '0'}.${m[3]}`; shift = unit[m[2]]; } else {
    m = s.match(/^(\d+(?:[.,]\d+)?|[.,]\d+)([rkmg]?)$/);
    if (!m) return { error: 'Could not read the value. Try 4.7k, 4k7, 220 or 1M.' };
    mant = m[1].replace(',', '.'); shift = unit[m[2] || 'r'];
  }
  const [ip, fp = ''] = mant.split('.');
  let digits = (ip + fp).replace(/^0+/, '');
  if (!digits) return { digits: '0', exp: 0 };
  let exp = shift - fp.length;
  const trailing = digits.match(/0*$/)[0].length;
  digits = digits.slice(0, digits.length - trailing);
  exp += trailing;
  return { digits, exp };
}

export const TOLERANCES = [1, 2, 5, 10, 0.5, 0.25, 0.1, 0.05, 20];
export const TEMPCOS = [100, 50, 15, 25, 10, 5, 20, 1, 250];

const byTol = (t) => RESISTOR_COLOURS.find((c) => c.tol === t)?.id;
const byTempco = (t) => RESISTOR_COLOURS.find((c) => c.tempco === t)?.id;

/**
 * Bands for a value. nBands is 4, 5 or 6 (6 adds the temperature coefficient); tolerance in percent.
 * Returns { bands: [ids] } or { error }.
 */
export function encodeValue(text, nBands, tolerance = 5, tempco = 100) {
  const v = parseValue(text);
  if (v.error) return v;
  if (v.digits === '0') return { bands: ['black'] };
  const nd = nBands >= 5 ? 3 : 2;
  if (v.digits.length > nd) return { error: nBands >= 5 ? 'A resistor value has at most 3 significant digits.' : 'This value needs 5 bands (it has more than 2 significant digits).' };
  const digits = v.digits.padEnd(nd, '0');
  const exp = v.exp - (nd - v.digits.length);
  const multColour = RESISTOR_COLOURS.find((c) => c.mult === exp);
  if (!multColour) return { error: 'This value is outside what the colour bands can show (0.01 Ω to 10 GΩ with 2 digits).' };
  const bands = [...digits].map((d) => RESISTOR_COLOURS.find((c) => c.digit === Number(d)).id);
  bands.push(multColour.id);
  if (tolerance !== 20 || nBands >= 5) {
    const tc = byTol(tolerance);
    if (!tc) return { error: 'This tolerance has no colour.' };
    bands.push(tc);
  }
  if (nBands === 6) {
    const pc = byTempco(tempco);
    if (!pc) return { error: 'This temperature coefficient has no colour.' };
    bands.push(pc);
  }
  return { bands };
}

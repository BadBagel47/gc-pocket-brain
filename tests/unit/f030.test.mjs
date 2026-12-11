// Unit tests for F-030: Hexahue, seven-segment display, resistors, colours, keyboard layouts, elements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getAlphabet, tokenize, tokensToText } from '../../js/lib/symbols.js';
import { HEXAHUE_CELLS, SEGMENT_CHARS, charsForSegments } from '../../js/lib/symbolextra.js';
import { CSS_COLOURS, parseColour, rgbToHex, rgbToHsl, hslToRgb, exactNames, nearestColours, describeColour } from '../../js/lib/colours.js';
import { parseBands, decodeBands, encodeValue, parseValue, formatOhms, RESISTOR_COLOURS } from '../../js/lib/resistor.js';
import { LAYOUTS, LAYOUT_IDS, convertLayout, shiftKeys } from '../../js/lib/keyboard.js';
import { ELEMENTS, elementByNumber, elementBySymbol, splitIntoElements } from '../../js/lib/elements.js';
import { findTool, SHEETS } from '../../js/tools/registry.js';

test('hexahue: every letter uses all six colours once, no two symbols alike, text round trip', () => {
  const a = getAlphabet('hexahue');
  assert.equal(a.symbols.length, 26 + 10 + 2);
  const cells = Object.values(HEXAHUE_CELLS);
  assert.equal(new Set(cells).size, cells.length);
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') assert.equal([...new Set(HEXAHUE_CELLS[ch])].length, 6, ch);
  for (const d of '0123456789') assert.deepEqual([...HEXAHUE_CELLS[d]].sort().join(''), 'KKWWXX', d);
  assert.equal(HEXAHUE_CELLS.A, 'MRGYBC');
  assert.equal(HEXAHUE_CELLS.Z, 'CMRGYB');
  assert.equal(tokensToText(tokenize('geo 42', a)), 'GEO 42');
});

test('seven-segment: unique patterns, aliases and the reverse look-up', () => {
  const patterns = Object.values(SEGMENT_CHARS).map((s) => [...s].sort().join(''));
  assert.equal(new Set(patterns).size, patterns.length);
  assert.deepEqual(charsForSegments('bc'), ['1']);
  assert.deepEqual(charsForSegments(new Set(['g', 'a', 'b', 'c', 'd', 'e', 'f'])), ['8']);
  assert.deepEqual(charsForSegments('ag'), []);
  const a = getAlphabet('sevensegment');
  assert.equal(tokensToText(tokenize('Hello 2025', a)), 'HELL0 2025');
  assert.equal(tokensToText(tokenize('SOS', a)), '505');
  for (const s of a.symbols) assert.equal(s.shape.filter((x) => x[0] === 'f').length, SEGMENT_CHARS[s.ch].length);
});

test('resistor: examples from the colour code', () => {
  const read = (text) => decodeBands(parseBands(text).ids);
  let r = read('brown black red gold');
  assert.equal(r.ohms, 1000); assert.equal(r.tolerance, 5);
  r = read('yellow violet orange silver');
  assert.equal(r.ohms, 47000); assert.equal(r.tolerance, 10);
  r = read('red red black brown brown'); // 5 bands: 220 × 10 ±1 %
  assert.equal(r.ohms, 2200); assert.equal(r.tolerance, 1);
  r = read('brown black black gold gold'); // 100 × 0.1
  assert.equal(r.ohms, 10); assert.equal(r.tolerance, 5);
  r = read('green blue black black brown red'); // 6 bands: 560 Ω ±1 % 50 ppm
  assert.equal(r.ohms, 560); assert.equal(r.tolerance, 1); assert.equal(r.tempco, 50);
  r = read('orange orange gold gold'); // 3.3 Ω
  assert.ok(Math.abs(r.ohms - 3.3) < 1e-9);
  r = read('orange orange black'); // 3 bands: ±20 %
  assert.equal(r.ohms, 33); assert.equal(r.tolerance, 20);
  assert.equal(read('gold red red brown').reversed, true);
  assert.equal(read('gold red red brown').ohms, 1200);
  assert.ok(read('gold silver red gold').error);
  assert.ok(read('brown black').error);
  assert.deepEqual(parseBands('Brun svart RD gd').ids, ['brown', 'black', 'red', 'gold']);
  assert.deepEqual(parseBands('brown pink').unknown, ['pink']);
});

test('resistor: value to bands and back', () => {
  assert.deepEqual(encodeValue('4.7k', 4, 5).bands, ['yellow', 'violet', 'red', 'gold']);
  assert.deepEqual(encodeValue('4k7', 4, 5).bands, ['yellow', 'violet', 'red', 'gold']);
  assert.deepEqual(encodeValue('220', 4, 5).bands, ['red', 'red', 'brown', 'gold']);
  assert.deepEqual(encodeValue('1M', 4, 10).bands, ['brown', 'black', 'green', 'silver']);
  assert.deepEqual(encodeValue('0.47', 4, 5).bands, ['yellow', 'violet', 'silver', 'gold']);
  assert.deepEqual(encodeValue('2R2', 4, 5).bands, ['red', 'red', 'gold', 'gold']);
  assert.deepEqual(encodeValue('4.7k', 5, 1).bands, ['yellow', 'violet', 'black', 'brown', 'brown']);
  assert.deepEqual(encodeValue('4.7k', 6, 1, 50).bands, ['yellow', 'violet', 'black', 'brown', 'brown', 'red']);
  assert.ok(encodeValue('4.75k', 4, 5).error);
  assert.deepEqual(encodeValue('4.75k', 5, 5).bands, ['yellow', 'violet', 'green', 'brown', 'gold']);
  assert.ok(encodeValue('abc', 4, 5).error);
  assert.deepEqual(parseValue('10 kohm'), { digits: '1', exp: 4 });
  for (const v of ['1', '4.7', '10', '47', '330', '1k', '2.2k', '47k', '100k', '1M', '4.7M', '10M', '0.1', '0.22']) {
    for (const n of [4, 5]) {
      const enc = encodeValue(v, n, 5);
      if (enc.error) { assert.ok(n === 5 && v.startsWith('0.'), `${v} with ${n} bands`); continue; }
      const dec = decodeBands(enc.bands);
      const want = parseValue(v);
      assert.ok(Math.abs(dec.ohms - Number(want.digits) * 10 ** want.exp) < 1e-9 * dec.ohms, `${v} with ${n} bands`);
    }
  }
  assert.equal(formatOhms(4700), '4.7 kΩ');
  assert.equal(formatOhms(4700, ','), '4,7 kΩ');
  assert.equal(formatOhms(999.99), '1 kΩ');
  assert.equal(formatOhms(0.47), '0.47 Ω');
  assert.equal(formatOhms(2.2e6), '2.2 MΩ');
  assert.equal(RESISTOR_COLOURS.length, 12);
});

test('colours: 148 CSS names, conversions and the nearest name', () => {
  assert.equal(CSS_COLOURS.length, 148);
  assert.equal(new Set(CSS_COLOURS.map((c) => c.name)).size, 148);
  assert.deepEqual(parseColour('tomato').rgb, [255, 99, 71]);
  assert.deepEqual(parseColour('Rebecca Purple').rgb, [102, 51, 153]);
  assert.deepEqual(parseColour('#f80').rgb, [255, 136, 0]);
  assert.deepEqual(parseColour('ff8800').rgb, [255, 136, 0]);
  assert.deepEqual(parseColour('rgb(255, 136, 0)').rgb, [255, 136, 0]);
  assert.deepEqual(parseColour('255 136 0').rgb, [255, 136, 0]);
  assert.deepEqual(parseColour('rgb(100%, 0%, 0%)').rgb, [255, 0, 0]);
  assert.deepEqual(parseColour('hsl(120, 100%, 25%)').rgb, [0, 128, 0]);
  assert.deepEqual(parseColour('hsl(0 100% 50%)').rgb, [255, 0, 0]);
  assert.ok(parseColour('rgb(300, 0, 0)').error);
  assert.ok(parseColour('nonsense').error);
  assert.deepEqual(exactNames([0, 255, 255]), ['aqua', 'cyan']);
  assert.equal(nearestColours([250, 100, 70], 1)[0].name, 'tomato');
  assert.equal(nearestColours([0, 128, 1], 1)[0].name, 'green');
  assert.equal(describeColour([255, 99, 71]).hslText, 'hsl(9, 100%, 64%)');
  // Round trips: hex ↔ RGB exactly, RGB ↔ HSL without rounding.
  for (const c of CSS_COLOURS) {
    assert.equal(rgbToHex(parseColour(c.hex).rgb), c.hex);
    const back = hslToRgb(rgbToHsl(c.rgb));
    back.forEach((v, i) => assert.ok(Math.abs(v - c.rgb[i]) < 1e-6, `${c.name} via HSL`));
  }
  for (let i = 0; i < 2000; i += 1) {
    const rgb = [(i * 37) % 256, (i * 91 + 13) % 256, (i * 173 + 7) % 256];
    hslToRgb(rgbToHsl(rgb)).forEach((v, k) => assert.ok(Math.abs(v - rgb[k]) < 1e-6));
    // Whole-number HSL, as shown, stays within a couple of steps of the original.
    const [hh, ss, ll] = rgbToHsl(rgb).map(Math.round);
    hslToRgb([hh, ss, ll]).forEach((v, k) => assert.ok(Math.abs(v - rgb[k]) <= 6, `${rgb} via whole HSL`));
  }
});

test('keyboard layouts: mapping, round trips and shifted keys', () => {
  for (const id of LAYOUT_IDS) {
    const l = LAYOUTS[id];
    assert.deepEqual(l.plain.map((r) => r.length), l.shift.map((r) => r.length), `${id}: shift rows as long as plain rows`);
    assert.equal(l.plain.map((r) => r.length).join(), LAYOUTS.qwerty.plain.map((r) => r.length).join(), `${id}: same shape as US`);
    assert.equal(new Set(l.plain.join('')).size, l.plain.join('').length, `${id}: no key twice`);
  }
  assert.equal(convertLayout('Hello, World!', 'qwerty', 'dvorak'), 'D.nnrw <rpne!');
  assert.equal(convertLayout('d.nnr', 'dvorak', 'qwerty'), 'hello');
  assert.equal(convertLayout('asdf jkl;', 'qwerty', 'colemak'), 'arst neio');
  assert.equal(convertLayout('qwerty åäö', 'swedish', 'qwerty'), 'qwerty [\';');
  assert.equal(convertLayout('Hej å hå', 'qwerty', 'qwerty'), 'Hej å hå');
  const sample = 'The quick brown fox jumps over the lazy dog! 0123456789 ;,./';
  for (const a of LAYOUT_IDS) for (const b of LAYOUT_IDS) {
    assert.equal(convertLayout(convertLayout(sample, a, b), b, a), sample, `${a} → ${b} → ${a}`);
  }
  assert.equal(shiftKeys('hello', 'left'), 'gwkki');
  assert.equal(shiftKeys('GWKKI', 'right'), 'HELLO');
  assert.equal(shiftKeys('Hello', 'right'), 'Jr;;p');
  assert.equal(shiftKeys('q', 'left'), 'q');
  assert.equal(shiftKeys('w', 'up'), '2');
  assert.equal(shiftKeys('s', 'down'), 'x');
  assert.equal(shiftKeys('x y', 'left'), 'z t');
});

test('periodic table: 118 elements, look-ups and splitting words', () => {
  assert.equal(ELEMENTS.length, 118);
  ELEMENTS.forEach((e, i) => assert.equal(e.number, i + 1));
  assert.equal(new Set(ELEMENTS.map((e) => e.symbol)).size, 118);
  assert.equal(new Set(ELEMENTS.map((e) => e.en)).size, 118);
  assert.equal(new Set(ELEMENTS.map((e) => e.sv)).size, 118);
  for (const e of ELEMENTS) assert.ok(/^[A-Z][a-z]?$/.test(e.symbol) && Number(e.mass) > 0 && e.sv, e.symbol);
  assert.equal(elementByNumber(79).symbol, 'Au');
  assert.equal(elementByNumber(79).sv, 'Guld');
  assert.equal(elementBySymbol('fe').number, 26);
  assert.equal(elementByNumber(119), null);
  assert.deepEqual(splitIntoElements('CO'), [['C', 'O'], ['Co']]);
  assert.deepEqual(splitIntoElements('XYZ'), []);
  assert.deepEqual(splitIntoElements('NaCl')[0], ['Na', 'Cl']);
});

test('tools: the new tools give the expected results', () => {
  const run = (id, v) => findTool(id).run(v);
  assert.deepEqual(run('elements', { text: '6 8' }).rows[0], ['Symbols', 'C O']);
  assert.deepEqual(run('elements', { text: 'CO' }).table.rows, [['C O', '6 8'], ['Co', '27']]);
  assert.ok(run('elements', { text: '119' }).error);
  assert.ok(run('elements', { text: 'xyz' }).error);
  assert.equal(run('keyboard', { text: 'hello', from: 'qwerty', to: 'dvorak' }).text, 'd.nnr');
  assert.equal(run('keyboard', { text: 'hello', from: 'qwerty', to: 'all' }).rows.length, 3);
  assert.ok(run('keyboard', { text: 'a', from: 'qwerty', to: 'qwerty' }).error);
  assert.equal(run('keyshift', { text: 'gwkki', direction: 'right' }).text, 'hello');
  assert.equal(run('keyshift', { text: 'x', direction: 'all' }).rows.length, 4);
  const colour = run('colour', { text: '#123456' });
  assert.equal(colour.rows[0][1], '#123456');
  assert.equal(colour.visual.type, 'swatch');
  assert.equal(run('colour', { text: 'tomato' }).rows[3][1], 'tomato');
  assert.ok(run('colour', { text: 'zzz' }).error);
  const res = run('resistor', { text: 'brown black red gold', bands: 'auto', tolerance: '5', tempco: '100' });
  assert.equal(res.rows[0][1], '1 kΩ');
  assert.equal(res.visual.bands.length, 4);
  assert.equal(run('resistor', { text: '4.7k', bands: 'auto', tolerance: '5', tempco: '100' }).rows.length, 2);
  assert.ok(run('resistor', { text: 'brown pink', bands: 'auto', tolerance: '5', tempco: '100' }).error);
  assert.equal(run('hexahue', { text: 'A' }).text, 'A');
  assert.equal(run('sevensegment', { text: 'O' }).text, '0');
  const sheet = SHEETS.find((s) => s.id === 'sheet-elements');
  assert.equal(sheet.table.rows.length, 118);
  assert.equal(sheet.table.rows[5].join('|'), '6|C|Carbon|12.011'); // the name in the app's language (English in tests)
});

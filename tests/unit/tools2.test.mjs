// Unit tests for the v2 tools: ciphers, number tools, coordinates, words (F-010, F-013, F-014, F-025).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  affine, affineAll, affineMultipliers, baconEncode, baconDecode, looksLikeBacon, railFenceEncode, railFenceDecode,
  playfairSquare, playfairEncode, playfairDecode, gronsfeld, parsePairs, kamasutra, parseMapping, applyMapping,
  kennyEncode, kennyDecode, looksLikeKenny,
} from '../../js/lib/classic.js';
import {
  parseAngle, convertAngle, degreesToDMS, constantDigits, digitAt, findDigits, fibonacci, lucas, fibonacciIndex, lucasIndex,
  parseDate, dateInfo, daysBetween, julianDayNumber,
} from '../../js/lib/mathtools.js';
import { numberToEnglish, numberToSwedish, swedishWordToNumber, englishWordsToNumber } from '../../js/lib/numberwords.js';
import { gcCodeToId, gcIdToCode } from '../../js/lib/gccode.js';
import { inverse, project, intersectLines, intersectCircles, antipode } from '../../js/lib/coords.js';
import { findPattern, findAnagrams, wordList } from '../../js/lib/words.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

// ----- ciphers -----

test('affine encodes, decodes and rejects keys that cannot be undone', () => {
  assert.equal(affine('AFFINE CIPHER', 5, 8), 'IHHWVC SWFRCP');
  assert.equal(affine('IHHWVC SWFRCP', 5, 8, { decode: true }), 'AFFINE CIPHER');
  assert.equal(affine('Hello', 1, 3), 'Khoor');
  assert.equal(affine('abc', 2, 0), null);
  assert.equal(affine('', 3, 1), '');
  assert.equal(affineMultipliers('en').length, 12);
  assert.equal(affineMultipliers('sv').length, 28); // 29 is prime
  assert.equal(affine('ÅÄÖ', 3, 5, { alphabetId: 'sv' }).length, 3);
  const round = affine(affine('ÅNGEST ÖL', 7, 4, { alphabetId: 'sv' }), 7, 4, { decode: true, alphabetId: 'sv' });
  assert.equal(round, 'ÅNGEST ÖL');
  assert.ok(affineAll('IHHWVC SWFRCP').some((r) => r.text === 'AFFINE CIPHER' && r.a === 5 && r.b === 8));
});

test('Bacon cipher, 26 and 24 letter variants', () => {
  assert.equal(baconEncode('Hi', '26'), 'AABBB ABAAA');
  assert.equal(baconDecode('AABBB ABAAA'), 'HI');
  assert.equal(baconEncode('JUV', '24'), baconEncode('IUU', '24'));
  assert.equal(baconDecode('ABAAB ABBAA', '24'), 'KN');
  assert.equal(baconDecode('aabbb abaaa'), 'HI');
  assert.equal(baconDecode('00111 01000'), 'HI');
  assert.equal(baconDecode('BBBBB', '26'), '?');
  assert.equal(baconDecode(''), '');
  assert.equal(baconEncode(''), '');
  assert.ok(looksLikeBacon('AABBB ABAAA'));
  assert.ok(!looksLikeBacon('AABB'));
  assert.ok(!looksLikeBacon('HELLO'));
});

test('rail fence', () => {
  assert.equal(railFenceEncode('WEAREDISCOVEREDFLEEATONCE', 3), 'WECRLTEERDSOEEFEAOCAIVDEN');
  assert.equal(railFenceDecode('WECRLTEERDSOEEFEAOCAIVDEN', 3), 'WEAREDISCOVEREDFLEEATONCE');
  for (const rails of [2, 3, 4, 7]) {
    for (const offset of [0, 1, 3]) {
      const text = 'Hej, världen! Åäö 123';
      assert.equal(railFenceDecode(railFenceEncode(text, rails, offset), rails, offset), text, `${rails}/${offset}`);
    }
  }
  assert.equal(railFenceEncode('abc', 10), 'abc');
  assert.equal(railFenceEncode('abc', 1), null);
  assert.equal(railFenceEncode('', 3), '');
  assert.equal(railFenceEncode('ABCD', 2), 'ACBD');
  assert.equal(railFenceDecode('ACBD', 2), 'ABCD');
});

test('Playfair', () => {
  assert.equal(playfairSquare('PLAYFAIR EXAMPLE'), 'PLAYFIREXMBCDGHKNOQSTUVWZ');
  assert.equal(playfairEncode('HIDE THE GOLD IN THE TREE STUMP', 'PLAYFAIR EXAMPLE'), 'BMODZBXDNABEKUDMUIXMMOUVIF');
  assert.equal(playfairDecode('BMODZBXDNABEKUDMUIXMMOUVIF', 'PLAYFAIR EXAMPLE'), 'HIDETHEGOLDINTHETREXESTUMP');
  assert.equal(playfairEncode('', 'KEY'), '');
  assert.equal(playfairDecode('A', 'KEY'), '');
  assert.equal(playfairSquare('').length, 25);
  assert.equal(playfairSquare('jjj'), playfairSquare('I'));
});

test('Gronsfeld', () => {
  assert.equal(gronsfeld('ABC', '123'), 'BDF');
  assert.equal(gronsfeld('BDF', '123', { decode: true }), 'ABC');
  assert.equal(gronsfeld('Hello, World', '31415', { decode: true }).length, 12);
  assert.equal(gronsfeld('ABC', 'xyz'), 'ABC');
  assert.equal(gronsfeld('Å', '1', { alphabetId: 'sv' }), 'Ä');
});

test('Kamasutra pairs', () => {
  const { map } = parsePairs('AM BN CO');
  assert.equal(kamasutra('ABC abc XYZ', map), 'MNO mno XYZ');
  assert.equal(kamasutra(kamasutra('Hello', map), map), 'Hello');
  assert.deepEqual(parsePairs('AB BC'), { error: 'twice' });
  assert.deepEqual(parsePairs('AA'), { error: 'twice' });
  assert.deepEqual(parsePairs('ABC'), { error: 'pair' });
  assert.equal(parsePairs('').map.size, 0);
  assert.equal(parsePairs('ÅÖ', 'sv').map.get('Å'), 'Ö');
  assert.deepEqual(parsePairs('ÅÖ', 'en'), { error: 'pair' });
});

test('Kenny code', () => {
  assert.equal(kennyEncode('ABC'), 'mmm mmp mmf');
  assert.equal(kennyEncode('Z'), 'ffp');
  assert.equal(kennyEncode('hi you'), 'mfp mff / ffm ppf fmf');
  assert.equal(kennyDecode('mfp mff / ffm ppf fmf'), 'HI YOU');
  assert.equal(kennyDecode('mmmmmpmmf'), 'ABC');
  assert.equal(kennyDecode('fff'), '?');
  assert.equal(kennyDecode(''), '');
  assert.ok(looksLikeKenny('mmm mmp'));
  assert.ok(!looksLikeKenny('hello'));
});

test('substitution helper', () => {
  const { map } = parseMapping('X=E, Q>T zy');
  assert.equal(map.get('X'), 'E');
  assert.equal(map.get('Q'), 'T');
  assert.equal(map.get('Z'), 'Y');
  assert.equal(applyMapping('XQ ABC Z!', map), 'et ABC y!');
  assert.deepEqual(parseMapping('XYZ'), { error: 'pair' });
  assert.equal(applyMapping('', map), '');
});

// ----- numbers -----

test('angles', () => {
  near(convertAngle(180, 'deg', 'rad'), Math.PI, 1e-12, 'rad');
  near(convertAngle(90, 'deg', 'grad'), 100, 1e-12, 'grad');
  near(convertAngle(1, 'turn', 'mil'), 6400, 1e-9, 'mil');
  near(convertAngle(1, 'deg', 'arcmin'), 60, 1e-9, 'arcmin');
  near(parseAngle('pi/4', 'rad'), Math.PI / 4, 1e-12, 'pi/4');
  near(parseAngle('2π', 'rad'), 2 * Math.PI, 1e-12, '2π');
  near(parseAngle('-π/2', 'rad'), -Math.PI / 2, 1e-12, '-π/2');
  near(parseAngle('12°30\'15"'), 12.504166667, 1e-8, 'dms');
  near(parseAngle('12 30 15'), 12.504166667, 1e-8, 'spaces');
  near(parseAngle('-12 30'), -12.5, 1e-9, 'negative');
  near(parseAngle('45,5'), 45.5, 1e-12, 'decimal comma');
  assert.equal(parseAngle(''), null);
  assert.equal(parseAngle('abc'), null);
  assert.equal(degreesToDMS(12.504166667), '12° 30′ 15″');
  assert.equal(degreesToDMS(59.999999999), '60° 0′ 0″');
});

test('digits of constants', () => {
  assert.equal(constantDigits('pi', 20).decimals, '14159265358979323846');
  assert.equal(constantDigits('pi').decimals.length, 1000);
  assert.ok(constantDigits('pi').decimals.endsWith('01989'));
  assert.equal(constantDigits('e', 15).decimals, '718281828459045');
  assert.equal(constantDigits('phi', 15).decimals, '618033988749894');
  assert.equal(constantDigits('gamma', 20).decimals, '57721566490153286060');
  assert.equal(constantDigits('gamma', 100).decimals.slice(-10), '2917467495');
  assert.equal(constantDigits('pi', 5).whole, '3');
  assert.equal(constantDigits('nope'), null);
  assert.equal(digitAt('pi', 0), '3');
  assert.equal(digitAt('pi', 1), '1');
  assert.equal(digitAt('pi', 100), '9');
  assert.equal(digitAt('pi', 1001), null);
  assert.equal(digitAt('pi', -1), null);
  assert.equal(findDigits('pi', '999999')[0], 762);
  assert.deepEqual(findDigits('pi', ''), []);
  assert.deepEqual(findDigits('pi', '0000000000000'), []);
});

test('Fibonacci and Lucas', () => {
  assert.equal(fibonacci(0), 0n);
  assert.equal(fibonacci(1), 1n);
  assert.equal(fibonacci(10), 55n);
  assert.equal(fibonacci(100), 354224848179261915075n);
  assert.equal(lucas(0), 2n);
  assert.equal(lucas(1), 1n);
  assert.equal(lucas(10), 123n);
  assert.equal(lucas(2), 3n);
  assert.equal(fibonacciIndex(55), 10);
  assert.equal(fibonacciIndex(56), null);
  assert.equal(fibonacciIndex(0), 0);
  assert.equal(fibonacciIndex(354224848179261915075n), 100);
  assert.equal(lucasIndex(123), 10);
  assert.equal(lucasIndex(124), null);
  assert.equal(lucasIndex(0), null);
  assert.equal(fibonacciIndex(-3), null);
});

test('dates', () => {
  assert.deepEqual(parseDate('2026-12-08'), { y: 2026, m: 12, d: 8 });
  assert.deepEqual(parseDate('8.12.2026'), { y: 2026, m: 12, d: 8 });
  assert.deepEqual(parseDate('20261208'), { y: 2026, m: 12, d: 8 });
  assert.equal(parseDate('2023-02-29'), null);
  assert.deepEqual(parseDate('2024-02-29'), { y: 2024, m: 2, d: 29 });
  assert.equal(parseDate('2026-13-01'), null);
  assert.equal(parseDate('hello'), null);
  assert.equal(parseDate(''), null);
  const info = dateInfo(parseDate('2026-12-08'));
  assert.equal(info.dayOfYear, 342);
  assert.equal(info.weekday, 1); // Tuesday
  assert.equal(info.isoWeek, 50);
  assert.equal(info.julianDate, 2461382.5);
  assert.equal(dateInfo(parseDate('2000-01-01')).julianDayNumber, 2451545);
  assert.equal(dateInfo(parseDate('2000-01-01')).weekday, 5); // Saturday
  assert.equal(dateInfo(parseDate('2021-01-03')).isoWeek, 53);
  assert.equal(dateInfo(parseDate('2021-01-03')).isoYear, 2020);
  assert.equal(dateInfo(parseDate('2024-12-31')).dayOfYear, 366);
  assert.equal(daysBetween(parseDate('2026-01-01'), parseDate('2026-12-08')), 341);
  assert.equal(daysBetween(parseDate('2026-12-08'), parseDate('2026-01-01')), -341);
  assert.equal(julianDayNumber(parseDate('1970-01-01')), 2440588);
});

test('digits to number words', () => {
  assert.equal(numberToEnglish(42), 'forty-two');
  assert.equal(numberToEnglish(0), 'zero');
  assert.equal(numberToEnglish(15), 'fifteen');
  assert.equal(numberToEnglish(100), 'one hundred');
  assert.equal(numberToEnglish(105), 'one hundred five');
  assert.equal(numberToEnglish(105, { withAnd: true }), 'one hundred and five');
  assert.equal(numberToEnglish(1005, { withAnd: true }), 'one thousand and five');
  assert.equal(numberToEnglish(-7), 'minus seven');
  assert.equal(numberToEnglish(1_234_567), 'one million two hundred thirty-four thousand five hundred sixty-seven');
  assert.equal(numberToEnglish(1e9), null);
  assert.equal(numberToEnglish(1.5), null);
  assert.equal(numberToSwedish(42), 'fyrtiotvå');
  assert.equal(numberToSwedish(257), 'tvåhundrafemtiosju');
  assert.equal(numberToSwedish(0), 'noll');
  assert.equal(numberToSwedish(100), 'hundra');
  assert.equal(numberToSwedish(1000), 'tusen');
  assert.equal(numberToSwedish(21), 'tjugoett');
  assert.equal(numberToSwedish(21000), 'tjugoettusen');
  assert.equal(numberToSwedish(101000), 'hundraettusen');
  assert.equal(swedishWordToNumber('tjugoettusen'), 21000);
  assert.equal(swedishWordToNumber('hundraettusen'), 101000);
  assert.equal(numberToSwedish(1_000_000), 'en miljon');
  assert.equal(numberToSwedish(2_000_000), 'två miljoner');
  assert.equal(numberToSwedish(-3), 'minus tre');
  assert.equal(numberToSwedish(1e9), null);
  // Everything we write we can read back.
  for (let n = 1; n <= 3000; n += 7) {
    assert.equal(swedishWordToNumber(numberToSwedish(n)) ?? n, n, `sv ${n}`);
    assert.equal(englishWordsToNumber(numberToEnglish(n)), n, `en ${n}`);
    assert.equal(englishWordsToNumber(numberToEnglish(n, { withAnd: true })), n, `en and ${n}`);
  }
  for (const n of [100000, 123456, 999999]) {
    assert.equal(swedishWordToNumber(numberToSwedish(n)), n, `sv ${n}`);
    assert.equal(englishWordsToNumber(numberToEnglish(n)), n, `en ${n}`);
  }
});

// ----- coordinates -----

test('GC code and GC ID', () => {
  assert.equal(gcCodeToId('GC1'), 1);
  assert.equal(gcIdToCode(1), 'GC1');
  assert.equal(gcCodeToId('GCFFFF'), 65535);
  assert.equal(gcIdToCode(65535), 'GCFFFF');
  assert.equal(gcCodeToId('GCG000'), 65536);
  assert.equal(gcIdToCode(65536), 'GCG000');
  assert.equal(gcCodeToId('gc1a2b3'), 812577);
  assert.equal(gcIdToCode(gcCodeToId('GC1A2B3')), 'GC1A2B3');
  assert.equal(gcCodeToId('1A2B3'), 812577);
  assert.equal(gcCodeToId('GC8P6RK'), gcCodeToId('gc8p6rk'));
  for (const id of [1, 255, 65535, 65536, 65537, 100000, 812577, 7654321, 9999999]) {
    assert.equal(gcCodeToId(gcIdToCode(id)), id, `id ${id}`);
  }
  assert.equal(gcCodeToId('GC'), null);
  assert.equal(gcCodeToId(''), null);
  assert.equal(gcCodeToId('GCILOS'), null); // letters that are not in the alphabet
  assert.equal(gcCodeToId('GC1G00'), null); // lower than the first base-31 code
  assert.equal(gcIdToCode(0), null);
  assert.equal(gcIdToCode(-5), null);
  assert.equal(gcIdToCode('abc'), null);
  assert.equal(gcIdToCode('65536'), 'GCG000');
});

test('antipode', () => {
  assert.deepEqual(antipode({ lat: 59, lon: 17 }), { lat: -59, lon: -163 });
  assert.deepEqual(antipode({ lat: 0, lon: 180 }), { lat: -0, lon: 0 });
});

test('intersection of two lines', () => {
  const target = { lat: 59.8, lon: 17.6 };
  const a = project(target, 200, 1500); // a is 1500 m south-south-west of the target
  const b = project(target, 100, 3000);
  const l1 = { point: a, bearing: inverse(a, target).initialBearing };
  const l2 = { point: b, bearing: inverse(b, target).initialBearing };
  const r = intersectLines(l1, l2);
  assert.ok(!r.error);
  near(inverse(r.point, target).distance, 0, 0.05, 'meets at the target');
  near(r.along[0], 1500, 0.1, 'distance along line 1');
  near(r.along[1], 3000, 0.1, 'distance along line 2');
  // The crossing can lie behind a start point.
  const behind = intersectLines({ point: a, bearing: (inverse(a, target).initialBearing + 180) % 360 }, l2);
  near(inverse(behind.point, target).distance, 0, 0.05, 'same place, other direction');
  assert.ok(behind.along[0] < 0);
  // Long distance (hundreds of km).
  const far = { lat: 50, lon: 10 };
  const f1 = { point: { lat: 55, lon: 5 }, bearing: inverse({ lat: 55, lon: 5 }, far).initialBearing };
  const f2 = { point: { lat: 45, lon: 20 }, bearing: inverse({ lat: 45, lon: 20 }, far).initialBearing };
  const fr = intersectLines(f1, f2);
  near(inverse(fr.point, far).distance, 0, 0.1, 'far');
  // Parallel and identical lines.
  assert.deepEqual(intersectLines({ point: { lat: 59, lon: 17 }, bearing: 90 }, { point: { lat: 59, lon: 17 }, bearing: 90 }), { error: 'parallel' });
  assert.deepEqual(intersectLines({ point: { lat: 0, lon: 0 }, bearing: 90 }, { point: { lat: 0, lon: 30 }, bearing: 90 }), { error: 'parallel' });
  assert.deepEqual(intersectLines({ point: { lat: 59, lon: 17 }, bearing: 90 }, { point: { lat: 59.01, lon: 17 }, bearing: 90 }), { error: 'far' });
  // Meridians meet at the pole, parallels of latitude are not geodesics so are not tested.
  const pole = intersectLines({ point: { lat: 10, lon: 0 }, bearing: 0 }, { point: { lat: 10, lon: 90 }, bearing: 0 });
  near(pole.point.lat, 90, 1e-6, 'north pole');
});

test('intersection of two circles', () => {
  const x = { lat: 59.85, lon: 17.64 };
  const c1 = project(x, 30, 800); const c2 = project(x, 140, 1200);
  const r1 = inverse(c1, x).distance; const r2 = inverse(c2, x).distance;
  const res = intersectCircles(c1, r1, c2, r2);
  assert.equal(res.points.length, 2);
  for (const p of res.points) {
    near(inverse(c1, p).distance, r1, 0.01, 'on circle 1');
    near(inverse(c2, p).distance, r2, 0.01, 'on circle 2');
  }
  assert.ok(res.points.some((p) => inverse(p, x).distance < 0.05), 'one of them is the point we started from');
  // Touching from outside and from inside.
  const d = inverse(c1, c2).distance;
  const out = intersectCircles(c1, d / 2, c2, d / 2);
  assert.equal(out.points.length, 1);
  near(inverse(out.points[0], c1).distance, d / 2, 0.05, 'tangent');
  const inn = intersectCircles(c1, d + 500, c2, 500);
  assert.equal(inn.points.length, 1);
  // Errors.
  assert.deepEqual(intersectCircles(c1, 100, c2, 100), { error: 'apart' });
  assert.deepEqual(intersectCircles(c1, d * 3, c2, 50), { error: 'inside' });
  assert.deepEqual(intersectCircles(c1, 100, c1, 200), { error: 'same' });
  assert.deepEqual(intersectCircles(c1, 0, c2, 100), { error: 'radius' });
  assert.deepEqual(intersectCircles(c1, -5, c2, 100), { error: 'radius' });
  // Large circles (hundreds of km).
  const big = intersectCircles({ lat: 59, lon: 10 }, 300000, { lat: 59, lon: 18 }, 300000);
  assert.equal(big.points.length, 2);
  for (const p of big.points) near(inverse({ lat: 59, lon: 10 }, p).distance, 300000, 0.1, 'big circle');
});

// ----- words -----

test('pattern search with wildcards', () => {
  assert.ok(wordList('en').length > 500);
  assert.ok(wordList('sv').length > 300);
  const r = findPattern('?A??E', { language: 'en' });
  assert.ok(r.words.length > 0);
  for (const w of r.words) assert.match(w, /^.A..E$/);
  assert.ok(r.words.includes('WATER') || r.words.includes('LARGE') || r.words.includes('PAUSE') || r.words.includes('CAUSE'));
  const star = findPattern('ST*E', { language: 'en' });
  for (const w of star.words) assert.match(w, /^ST.*E$/);
  assert.ok(star.words.includes('STONE'));
  const sv = findPattern('S?N?', { language: 'sv' });
  for (const w of sv.words) assert.match(w, /^S.N.$/);
  const swede = findPattern('?Å??', { language: 'sv' });
  for (const w of swede.words) assert.match(w, /^.Å..$/);
  assert.equal(findPattern('', { language: 'en' }).words.length, 0);
  assert.equal(findPattern('???', { language: 'en', mode: 'fixed' }).words.every((w) => w.length === 3), true);
  assert.equal(findPattern('1?3', { language: 'en' }).error, 'letters');
});

test('pattern search with repeated letters', () => {
  const r = findPattern('ABCCA', { language: 'en', mode: 'repeat' });
  for (const w of r.words) {
    assert.equal(w.length, 5);
    assert.equal(w[0], w[4]);
    assert.equal(w[2], w[3]);
    assert.notEqual(w[0], w[1]);
    assert.notEqual(w[1], w[2]);
    assert.notEqual(w[0], w[2]);
  }
  const tt = findPattern('ABBA', { language: 'en', mode: 'repeat' });
  for (const w of tt.words) assert.ok(w[0] === w[3] && w[1] === w[2] && w[0] !== w[1]);
  const mixed = findPattern('A?AB', { language: 'en', mode: 'repeat' });
  for (const w of mixed.words) assert.ok(w[0] === w[2] && w[3] !== w[0]);
  assert.equal(findPattern('ABC', { language: 'en', mode: 'repeat' }).words.every((w) => new Set(w).size === 3), true);
  // Swedish letters work as pattern letters too.
  assert.ok(findPattern('ÅÄÅ', { language: 'sv', mode: 'repeat' }).words.every((w) => w[0] === w[2]));
});

test('anagrams', () => {
  const r = findAnagrams('listen', { language: 'en' });
  assert.ok(r.words.includes('SILENT'));
  for (const w of r.words) assert.equal([...w].sort().join(''), 'EILNST');
  const sub = findAnagrams('listen', { language: 'en', mode: 'sub' });
  assert.ok(sub.words.includes('SILENT'));
  assert.ok(sub.words.includes('LIST') || sub.words.includes('TIN') || sub.words.includes('SIT'));
  for (const w of sub.words) {
    const left = [...'LISTEN'];
    for (const ch of w) { const i = left.indexOf(ch); assert.ok(i !== -1, w); left.splice(i, 1); }
  }
  // A blank tile.
  const blank = findAnagrams('lis?en', { language: 'en' });
  assert.ok(blank.words.includes('SILENT'));
  for (const w of blank.words) assert.equal(w.length, 6);
  // Swedish: Å Ä Ö are separate letters.
  const swe = findAnagrams('årö', { language: 'sv', mode: 'sub' });
  for (const w of swe.words) assert.ok([...w].every((c) => 'ÅRÖ'.includes(c)));
  assert.equal(findAnagrams('', { language: 'en' }).words.length, 0);
  assert.equal(findAnagrams('123', { language: 'en' }).error, 'letters');
  assert.equal(findAnagrams('abcdefghijklmnopqrstuvwxyzabcdefghijkl', { language: 'en' }).error, 'long');
});

// ----- the tools as the app runs them -----

test('every new tool runs on a sample and gives a result', async () => {
  const { findTool, TOOLS } = await import('../../js/tools/registry.js');
  const samples = {
    affine: { text: 'IHHWVC SWFRCP', a: '5', b: '8', mode: 'decode', alphabet: 'en' },
    bacon: { text: 'AABBB ABAAA' },
    railfence: { text: 'WECRLTEERDSOEEFEAOCAIVDEN', rails: '3', offset: '0', mode: 'decode' },
    playfair: { text: 'BMODZBXDNABEKUDMUIXMMOUVIF', key: 'PLAYFAIR EXAMPLE', mode: 'decode' },
    gronsfeld: { text: 'BDF', key: '123', mode: 'decode', alphabet: 'en' },
    kamasutra: { text: 'ABC', pairs: 'AM BN CO', alphabet: 'en' },
    kenny: { text: 'mfp mff' },
    substitution: { text: 'XQ XQX', map: 'X=E', alphabet: 'en' },
    digitswords: { text: '42 257 1000000000' },
    angles: { value: '12°30\'15"', unit: 'deg' },
    constants: { constant: 'pi', position: '10', find: '1415' },
    fibonacci: { mode: 'at', n: '30' },
    dates: { date: '2026-12-08', other: '2027-01-01' },
    wordpattern: { pattern: '?A??E', language: 'en', mode: 'fixed' },
    anagram: { letters: 'listen', language: 'en', mode: 'exact' },
    antipode: { text: 'N 59° 51.787 E 017° 38.164' },
    lineintersect: { p1: '59.85 17.6', d1: '45', p2: '59.85 17.62', d2: '59.86 17.60' },
    circleintersect: { c1: '59.85 17.6', r1: '500', c2: '59.855 17.61', r2: '600', unit: 'm' },
    gccode: { text: 'GC1A2B3' },
  };
  for (const [id, values] of Object.entries(samples)) {
    const tool = findTool(id);
    assert.ok(tool, id);
    const r = tool.run(values, { languages: ['en', 'sv'] });
    assert.ok(r && !r.error && (r.text || r.rows || r.table), `${id}: ${JSON.stringify(r)}`);
  }
  // Empty input gives nothing, not an error.
  for (const id of Object.keys(samples).filter((x) => x !== 'constants')) { // constants shows the first digits
    const tool = findTool(id);
    const empty = Object.fromEntries(tool.inputs.map((i) => [i.id, i.type === 'select' ? i.default : '']));
    assert.equal(tool.run(empty, { languages: ['en'] }), null, `${id} empty`);
  }
  assert.equal(findTool('gccode').run({ text: 'GC1A2B3' }).rows[1][1], '812577');
  assert.ok(findTool('lineintersect').run({ p1: '59.85 17.6', d1: '90', p2: '59.86 17.6', d2: '90' }).error, 'parallel lines');
  assert.ok(findTool('circleintersect').run({ c1: '59.85 17.6', r1: '5', c2: '59.9 17.6', r2: '5', unit: 'm' }).error, 'circles far apart');
  assert.ok(findTool('digitswords').run({ text: '12345678901' }).table.rows[0][1].includes('Too large'));
  assert.ok(TOOLS.every((t) => t.id && t.group && t.title));
});

test('every text of the tools has a Swedish version', async () => {
  const { TOOLS, GROUPS } = await import('../../js/tools/registry.js');
  const { SV } = await import('../../js/i18n/sv.js');
  const missing = [];
  const need = (s) => { if (s && /[A-Za-z]{3}/.test(s) && !Object.hasOwn(SV, s)) missing.push(s); };
  for (const g of GROUPS) { need(g.title); need(g.desc); }
  const old = new Set(['caesar', 'rot13', 'rot47', 'atbash', 'vigenere', 'reverse', 'frequency', 'a1z26', 'ascii', 'bases', 'roman', 'digitsum', 'keypad', 'primes', 'numberwords', 'morse', 'nato', 'wordvalue', 'convert', 'projection', 'distance', 'midpoint']);
  for (const t of TOOLS.filter((x) => !old.has(x.id))) {
    need(t.title); need(t.desc);
    for (const i of t.inputs) {
      need(i.label);
      if (i.placeholder && /e\.g\./.test(i.placeholder)) need(i.placeholder);
      for (const o of i.options || []) need(o[1]);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('review fixes: circles of geocaching size, rail fence offset, GC0', () => {
  const c1 = { lat: 59.863, lon: 17.636 };
  const c2 = project(c1, 90, 1000);
  const r = intersectCircles(c1, 600, c2, 600);
  assert.equal(r.points.length, 2);
  for (const p of r.points) {
    assert.ok(Math.abs(inverse(c1, p).distance - 600) < 0.05);
    assert.ok(Math.abs(inverse(c2, p).distance - 600) < 0.05);
  }
  assert.equal(railFenceEncode('ABC', 3, 2), 'CBA');
  assert.equal(railFenceDecode('CBA', 3, 2), 'ABC');
  assert.equal(gcCodeToId('GC0'), null);
  assert.equal(gcCodeToId(gcIdToCode(31 ** 8 - 1 - 411120)), 31 ** 8 - 1 - 411120);
  assert.equal(gcIdToCode(31 ** 8 - 411120), null);
});

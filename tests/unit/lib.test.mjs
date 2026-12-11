// Unit tests for the solving logic. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caesar, rot13, rot47, atbash, vigenere, reverse, letterFrequency } from '../../js/lib/ciphers.js';
import { decodeMorse, encodeMorse, decodeNato } from '../../js/lib/morse.js';
import { numbersToLetters, lettersToNumbers, wordValue, baseToText, textToBase, convertBase, toRoman, fromRoman, digitSum, digitalRoot, multiTapDecode, multiTapEncode, lettersToKeys, isPrime, nthPrime, primeIndex, primeFactors } from '../../js/lib/numbers.js';
import { replaceNumberWords, swedishWordToNumber, englishWordsToNumbers } from '../../js/lib/numberwords.js';
import { scoreText, looksLikeCoordinate } from '../../js/lib/language.js';
import { solve, describeInput } from '../../js/lib/solver.js';

test('caesar and rot13 keep case and punctuation', () => {
  assert.equal(rot13('Hello, World!'), 'Uryyb, Jbeyq!');
  assert.equal(caesar('abc xyz', 3), 'def abc');
  assert.equal(caesar('ÅÄÖ', 1, 'sv'), 'ÄÖA');
  assert.equal(caesar('A', -1, 'sv'), 'Ö');
});

test('rot47, atbash, vigenère, reverse', () => {
  assert.equal(rot47(rot47('N 59° 51.787')), 'N 59° 51.787');
  assert.equal(rot47('Hello'), 'w6==@');
  assert.equal(atbash('ABC'), 'ZYX');
  assert.equal(atbash('AÅÖ', 'sv'), 'ÖCA');
  const enc = vigenere('Attack at dawn', 'LEMON');
  assert.equal(enc, 'Lxfopv ef rnhr');
  assert.equal(vigenere(enc, 'lemon', { decode: true }), 'Attack at dawn');
  assert.equal(reverse('råd'), 'dår');
  const freq = letterFrequency('aab', 'en');
  assert.equal(freq.find((f) => f.letter === 'A').count, 2);
});

test('morse and NATO', () => {
  assert.equal(decodeMorse('... --- ...'), 'SOS');
  assert.equal(decodeMorse('•••• ·  / ·-·-'), 'HE Ä');
  assert.equal(decodeMorse(encodeMorse('Norr 59')), 'NORR 59');
  assert.equal(decodeNato('Alfa bravo Charlie'), 'ABC');
});

test('numbers', () => {
  assert.equal(numbersToLetters('14 15 18 20 8'), 'NORTH');
  assert.equal(numbersToLetters('27 28 29', 'sv'), 'ÅÄÖ');
  assert.deepEqual(lettersToNumbers('ab c'), [[1, 2], [3]]);
  assert.equal(wordValue('GEOCACHE'), 7 + 5 + 15 + 3 + 1 + 3 + 8 + 5);
  assert.equal(baseToText('01001000 01101001', 2), 'Hi');
  assert.equal(baseToText('0100100001101001', 2), 'Hi');
  assert.equal(baseToText('48 69', 16), 'Hi');
  assert.equal(textToBase('Hi', 2), '01001000 01101001');
  assert.equal(convertBase('ff', 16, 10), '255');
  assert.equal(convertBase('102', 2, 10), null);
  assert.equal(toRoman(1987), 'MCMLXXXVII');
  assert.equal(fromRoman('mcmlxxxvii'), 1987);
  assert.equal(fromRoman('IIII'), null);
  assert.equal(digitSum('1873'), 19);
  assert.equal(digitalRoot(1873), 1);
  assert.equal(multiTapDecode('44 33 555 555 666'), 'HELLO');
  assert.equal(multiTapEncode('hi'), '44 444');
  assert.equal(lettersToKeys('HELLO'), '43556');
  assert.ok(isPrime(97) && !isPrime(91));
  assert.equal(nthPrime(20), 71);
  assert.equal(nthPrime(1000), 7919);
  assert.equal(primeIndex(71), 20);
  assert.deepEqual(primeFactors(360), [2, 2, 2, 3, 3, 5]);
});

test('number words', () => {
  assert.equal(swedishWordToNumber('fyrtiotvå'), 42);
  assert.equal(swedishWordToNumber('femtionio'), 59);
  assert.equal(swedishWordToNumber('etthundrafemtio'), 150);
  assert.equal(swedishWordToNumber('tvåtusentjugofem'), 2025);
  assert.equal(swedishWordToNumber('sjutton'), 17);
  assert.equal(swedishWordToNumber('sjuk'), null);
  assert.equal(swedishWordToNumber('en'), null);
  assert.deepEqual(englishWordsToNumbers('fifty nine fifty one'), [59, 51]);
  assert.deepEqual(englishWordsToNumbers('one hundred and five'), [105]);
  assert.deepEqual(englishWordsToNumbers('nineteen eighty four'), [19, 84]);
  assert.equal(replaceNumberWords('north fifty nine').text, 'north 59');
  assert.equal(replaceNumberWords('Norr femtionio grader').text, 'Norr 59 grader');
  assert.equal(replaceNumberWords('one of the best', ['en']).text, 'one of the best');
});

test('language scoring separates text from gibberish', () => {
  const good = scoreText('look under the big stone behind the old church').score;
  const bad = scoreText('ybbx haqre gur ovt fgbar oruvaq gur byq puhepu').score;
  assert.ok(good > 0.6, `good ${good}`);
  assert.ok(bad < 0.3, `bad ${bad}`);
  const sv = scoreText('titta under den stora stenen bakom kyrkan', ['en', 'sv']);
  assert.equal(sv.lang, 'sv');
  assert.ok(looksLikeCoordinate('NORTH FIFTY NINE'));
  assert.ok(looksLikeCoordinate('N 59° 51.787 E 017° 38.164'));
  assert.ok(!looksLikeCoordinate('hello there'));
});

test('describeInput', () => {
  assert.ok(describeInput('... --- ...').kinds.includes('morse'));
  assert.ok(describeInput('01001000 01101001').kinds.includes('binary'));
  assert.ok(describeInput('ABEGU SVSGL AVAR').kinds.includes('letters'));
  assert.deepEqual(describeInput('ABEGU SVSGL AVAR').chips, ['Letters only', '14 letters · 3 words']);
});

test('solve finds the right method first', () => {
  const top = (input, langs) => solve(input, { languages: langs || ['en', 'sv'] }).results[0];
  let r = top('ABEGU SVSGL AVAR');
  assert.equal(r.output, 'NORTH FIFTY NINE');
  assert.match(r.name, /ROT13/);
  assert.ok(r.coordinate && r.percent >= 80, `percent ${r.percent}`);
  r = top('... --- ...');
  assert.equal(r.output, 'SOS');
  r = top('14 15 18 20 8');
  assert.equal(r.output, 'NORTH');
  r = top(caesar('titta under stenen vid bron', 5, 'sv'));
  assert.equal(r.output, 'titta under stenen vid bron');
  r = top(atbash('look behind the tree'));
  assert.equal(r.output, 'look behind the tree');
  r = top('44 33 555 555 666');
  assert.equal(r.output, 'HELLO');
  r = top('MCMLXXXVII');
  assert.equal(r.output, '1987');
  r = top(reverse('the final is under the bridge'));
  assert.equal(r.output, 'the final is under the bridge');
  assert.deepEqual(solve('').results, []);
});

test('review fixes: number words, primes, NATO, parsing', () => {
  assert.equal(swedishWordToNumber('ettusen'), 1000);
  assert.equal(swedishWordToNumber('ettusenetthundra'), 1100);
  assert.equal(swedishWordToNumber('femnio'), null);
  assert.equal(swedishWordToNumber('tretre'), null);
  assert.equal(swedishWordToNumber('hundrahundra'), null);
  assert.equal(swedishWordToNumber('ett'), null);
  assert.equal(swedishWordToNumber('tvåhundratrettiofem'), 235);
  assert.deepEqual(englishWordsToNumbers('three and four'), [3, 4]);
  assert.deepEqual(englishWordsToNumbers('one hundred and five'), [105]);
  assert.equal(primeIndex(9999991), 664579);
  assert.equal(solve('Alfa Bravo Charlie').results[0].output, 'ABC');
  const st = solve('Det står ett träd bakom kyrkan', { languages: ['en', 'sv'] }).results;
  assert.ok(!st.length || st[0].id !== 'numberwords');
});

test('Vilse links (F-029)', async () => {
  const { vilseUrl, eventArrival } = await import('../../js/lib/vilse.js');
  assert.equal(vilseUrl({ lat: 59.8581, lon: 17.6443 }, 'Kyrkan & bron', '2026-12-14T10:00'),
    'https://badbagel47.github.io/vilse/#till=59.858100,17.644300&namn=Kyrkan%20%26%20bron&framme=2026-12-14T10:00');
  assert.equal(vilseUrl({ lat: 59.8581, lon: 17.6443 }), 'https://badbagel47.github.io/vilse/#till=59.858100,17.644300');
  assert.equal(vilseUrl({ lat: 95, lon: 17 }), '');
  assert.equal(vilseUrl({ lat: 59, lon: 17 }, 'x'.repeat(100)).length, 'https://badbagel47.github.io/vilse/#till=59.000000,17.000000&namn='.length + 80);
  // An emoji at the cut must not be split (encodeURIComponent would throw).
  assert.ok(vilseUrl({ lat: 59, lon: 17 }, `${'x'.repeat(79)}😀 tail`).endsWith(encodeURIComponent(`${'x'.repeat(79)}😀`)));
  assert.equal(eventArrival('2026-12-14T18:30:00'), '2026-12-14T18:30');
  assert.equal(eventArrival('2026-12-14T00:00:00'), '');
  assert.equal(eventArrival('2026-12-14'), '');
});

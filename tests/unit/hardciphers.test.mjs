// Unit tests for the hard ciphers and the automatic solvers (F-016).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  adfgvxEncode, adfgvxDecode, adfgvxSquare, bifid, trifid, fourSquare, oneTimePad, bwtEncode, bwtDecode, parsePeriod, keyedSquare,
} from '../../js/lib/hardciphers.js';
import { crackVigenere, parseKeyLengths, indexOfCoincidence } from '../../js/lib/vigcrack.js';
import { createSubstitutionSolver, applyKey, keyToPairs, seededRandom } from '../../js/lib/subsolver.js';
import { ngramScore, getModel } from '../../js/lib/ngrams.js';
import { EN_TEXT, SV_TEXT } from '../../js/lib/ngramtext.js';
import { vigenere, caesar } from '../../js/lib/ciphers.js';
import { getAlphabet } from '../../js/lib/alphabet.js';
import { solve } from '../../js/lib/solver.js';
import { findTool } from '../../js/tools/registry.js';

// Test texts written for these tests; they are not part of the training text.
const EN = 'Behind the old school there is a narrow lane that leads down to the river. Walk along the water until you reach a wooden pier with a green railing. Count the posts on the left side and multiply the number by four. The box is hidden under a flat stone near the third willow tree, so please be careful when you lift it and remember to put everything back the way you found it. Good luck and enjoy the view of the harbour.';
const SV = 'Bakom den gamla skolan finns en smal gränd som leder ner till ån. Gå längs vattnet tills du kommer fram till en brygga av trä med ett grönt räcke. Räkna stolparna på vänster sida och multiplicera antalet med fyra. Lådan är gömd under en platt sten nära det tredje pilträdet, så var försiktig när du lyfter den och kom ihåg att lägga tillbaka allt precis som du hittade det. Lycka till och njut av utsikten över hamnen.';

const letters = (s) => s.replace(/[^\p{L}]/gu, '');

test('the test texts are not in the training text', () => {
  for (const [text, corpus] of [[EN, EN_TEXT], [SV, SV_TEXT]]) {
    const words = text.split(/\s+/);
    for (let i = 0; i + 6 <= words.length; i += 3) {
      assert.ok(!corpus.includes(words.slice(i, i + 6).join(' ')), words.slice(i, i + 6).join(' '));
    }
  }
});

// ----- ADFGX / ADFGVX -----

test('ADFGVX and ADFGX: the printed examples', () => {
  // The well-known ADFGVX example: square NA1C3H8TB2OME5WRPD4F6G7I9J0KLQSUVXYZ, key PRIVACY.
  const sq = 'NA1C3H8TB2OME5WRPD4F6G7I9J0KLQSUVXYZ';
  const enc = adfgvxEncode('ATTACK AT 1200AM', sq, 'PRIVACY');
  assert.equal(enc.text.replace(/ /g, ''), 'DGDDDAGDDGAFADDFDADVDVFAADVX');
  assert.equal(adfgvxDecode('DGDD DAGD DGAF ADDF DADV DVFA ADVX', sq, 'PRIVACY').text, 'ATTACKAT1200AM');
  // ADFGX with the square BTALP DHOZK QFVSN GICUX MREWY and key CARGO.
  const sq5 = 'BTALPDHOZKQFVSNGICUXMREWY';
  assert.equal(adfgvxEncode('Attack at once', sq5, 'CARGO', 'adfgx').text.replace(/ /g, ''), 'FAXDFADDDGDGFFFAFAXAFAFX');
  assert.equal(adfgvxDecode('FAXDF ADDDG DGFFF AFAX AFAFX', sq5, 'CARGO', 'adfgx').text, 'ATTACKATONCE');
});

test('ADFGVX: keyed squares, round trips and errors', () => {
  assert.equal(adfgvxSquare('GEOCACHE', 'adfgvx'), 'GEOCAHBDFIJKLMNPQRSTUVWXYZ0123456789');
  assert.equal(adfgvxSquare('JUMP', 'adfgx'), 'IUMPABCDEFGHKLNOQRSTVWXYZ');
  for (const variant of ['adfgx', 'adfgvx']) {
    for (const key of ['K', 'KEY', 'GEOCACHING', 'ABCDEFGHIJKLMNOP']) {
      const plain = variant === 'adfgx' ? 'NORTHFIFTYNINEDEGREES' : 'NORTH59DEGREES51POINT787';
      const enc = adfgvxEncode(plain, 'SECRET', key, variant).text;
      assert.equal(adfgvxDecode(enc, 'SECRET', key, variant).text, plain, `${variant} ${key}`);
    }
  }
  assert.equal(adfgvxEncode('abc', 'x', '').error, 'key');
  assert.equal(adfgvxDecode('ADF', '', 'KEY').error, 'odd');
  assert.equal(adfgvxDecode('hello', '', 'KEY').error, 'empty');
});

// ----- Bifid, Trifid, Four-square -----

test('Bifid: the printed example and periods', () => {
  const sq = 'BGWKZQPNDSIOAXEFCLUMTHYVR';
  assert.equal(bifid('FLEE AT ONCE', sq), 'UAEOLWRINS');
  assert.equal(bifid('UAEOLWRINS', sq, { decode: true }), 'FLEEATONCE');
  assert.equal(keyedSquare(sq, 'ABCDEFGHIKLMNOPQRSTUVWXYZ'), sq);
  for (const period of [0, 1, 3, 5, 7]) {
    const enc = bifid('Jump over the lazy dog quickly', 'KEYWORD', { period });
    assert.equal(bifid(enc, 'KEYWORD', { period, decode: true }), 'IUMPOVERTHELAZYDOGQUICKLY');
  }
  assert.equal(parsePeriod(''), 0);
  assert.equal(parsePeriod(' 5 '), 5);
  assert.equal(parsePeriod('x'), null);
});

test('Trifid: the printed example (period 5) and round trips', () => {
  const key = 'FELIX MARIE DELASTELLE';
  assert.equal(trifid("Aide-toi, le ciel t'aidera", key, { period: 5 }), 'FMJFVOISSUFTFPUFEQQC');
  assert.equal(trifid('FMJFVOISSUFTFPUFEQQC', key, { period: 5, decode: true }), 'AIDETOILECIELTAIDERA');
  for (const period of [0, 2, 5, 9]) {
    const enc = trifid('The quick brown fox+', 'GEOCACHE', { period });
    assert.equal(trifid(enc, 'GEOCACHE', { period, decode: true }), 'THEQUICKBROWNFOX+');
  }
});

test('Four-square: the printed example (without Q) and the I = J squares', () => {
  assert.equal(fourSquare('help me obi wan kenobi', 'EXAMPLE', 'KEYWORD', { variant: 'noq' }), 'FYGMKYHOBXMFKKKIMD');
  assert.equal(fourSquare('FYGMKYHOBXMFKKKIMD', 'EXAMPLE', 'KEYWORD', { variant: 'noq', decode: true }), 'HELPMEOBIWANKENOBI');
  const enc = fourSquare('Jolly good', 'GEOCACHE', 'TREASURE');
  assert.equal(enc.length, 10); // nine letters padded with X
  assert.equal(fourSquare(enc, 'GEOCACHE', 'TREASURE', { decode: true }), 'IOLLYGOODX');
});

// ----- One-time pad -----

test('one-time pad: both ways, 26 and 29 letters, a short pad', () => {
  assert.equal(oneTimePad('HELLO', 'XMCKL').text, 'EQNVZ');
  assert.equal(oneTimePad('EQNVZ', 'XMCKL', { decode: true }).text, 'HELLO');
  assert.equal(oneTimePad('Hej, då!', 'BÖÅ AA', { alphabetId: 'sv' }).text, 'Idg, då!');
  assert.equal(oneTimePad('Idg, då!', 'BÖÅAA', { alphabetId: 'sv', decode: true }).text, 'Hej, då!');
  assert.equal(oneTimePad('ÖY', 'BC', { alphabetId: 'sv' }).text, 'AÅ'); // counted round 29 letters
  const short = oneTimePad('ABCDE', 'BB');
  assert.equal(short.text, 'BCCDE');
  assert.equal(short.short, 3);
});

// ----- Burrows–Wheeler -----

test('Burrows–Wheeler transform: the printed examples and round trips', () => {
  assert.equal(bwtEncode('^BANANA', '|').text, 'BNN^AA|A');
  assert.equal(bwtDecode('BNN^AA|A', '|').text, '^BANANA');
  assert.equal(bwtEncode('banana').text, 'annb$aa');
  assert.equal(bwtDecode('annb$aa').text, 'banana');
  for (const s of ['GEOCACHING IS FUN', 'åäö öäå', 'aaaa', 'a']) {
    assert.equal(bwtDecode(bwtEncode(s, '#').text, '#').text, s);
  }
  assert.equal(bwtEncode('a$b').error, 'marker');
  assert.equal(bwtDecode('abc').error, 'marker');
  assert.equal(bwtDecode('a$b$').error, 'marker');
});

// ----- language model -----

test('the n-gram models tell English from Swedish and text from noise', () => {
  assert.ok(ngramScore(EN, 'en') > ngramScore(EN, 'sv') + 1);
  assert.ok(ngramScore(SV, 'sv') > ngramScore(SV, 'en') + 1);
  assert.ok(ngramScore(EN, 'en') > ngramScore('XQZJKWPVTRBNMLKQZZXVPQJWKTRSVBNM', 'en') + 2);
  assert.equal(getModel('sv').n, 29);
});

// ----- Vigenère without a key -----

test('Vigenère without a key finds the key of English and Swedish texts', () => {
  for (const key of ['GEOCACHE', 'KEY', 'LIGHTHOUSE']) {
    const r = crackVigenere(vigenere(EN, key), { alphabetId: 'en' });
    assert.equal(r.results[0].key, key, `en ${key}`);
    assert.equal(r.results[0].text, EN);
  }
  for (const key of ['SKÄRGÅRD', 'NYCKEL', 'Ö']) {
    const r = crackVigenere(vigenere(SV, key, { alphabetId: 'sv' }), { alphabetId: 'sv' });
    assert.equal(r.results[0].key, key, `sv ${key}`);
    assert.equal(r.results[0].text, SV);
  }
  // A shorter text (about 100 letters) still works for a short key.
  const short = EN.slice(0, 130);
  assert.equal(crackVigenere(vigenere(short, 'CACHE')).results[0].key, 'CACHE');
});

test('Vigenère without a key: key lengths, a given length and too short texts', () => {
  const cipher = vigenere(EN, 'GEOCACHE');
  const r = crackVigenere(cipher, { minLength: 8, maxLength: 8 });
  assert.equal(r.results[0].key, 'GEOCACHE');
  assert.ok(r.lengths[0].length % 8 === 0, 'the best Index of Coincidence is at 8 or a multiple');
  assert.ok(Math.abs(r.expectedIoc - 0.066) < 0.008);
  const plainIoc = indexOfCoincidence([...letters(EN).toUpperCase()].map((c) => c.charCodeAt(0) - 65), 26);
  assert.ok(plainIoc > 0.055, `plain text IoC ${plainIoc}`);
  assert.equal(crackVigenere('ABCDE').error, 'short');
  assert.equal(crackVigenere('ABCDEFGHIJ', { minLength: 5, maxLength: 9 }).error, 'short');
  assert.deepEqual(parseKeyLengths('5'), { min: 5, max: 5 });
  assert.deepEqual(parseKeyLengths('12 - 3'), { min: 3, max: 12 });
  assert.deepEqual(parseKeyLengths('2–9'), { min: 2, max: 9 });
  assert.equal(parseKeyLengths('0'), null);
  assert.equal(parseKeyLengths('99'), null);
  assert.equal(parseKeyLengths('abc'), null);
});

// ----- substitution solver -----

function substitute(text, alphabetId, seed) {
  const alphabet = getAlphabet(alphabetId);
  const random = seededRandom(seed);
  const p = [...alphabet];
  for (let i = p.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return applyKey(text, new Map([...alphabet].map((c, i) => [c, p[i]])), alphabet);
}

test('the substitution solver recovers a text of about 300 letters (fixed seed)', () => {
  const plain = EN.slice(0, 380);
  assert.ok(letters(plain).length >= 290);
  const solver = createSubstitutionSolver(substitute(plain, 'en', 11), { lang: 'en', seed: 1 });
  solver.run({ climbs: 40 });
  assert.equal(solver.best.text, plain);
  const sv = SV.slice(0, 380);
  const svSolver = createSubstitutionSolver(substitute(sv, 'sv', 5), { lang: 'sv', seed: 1 });
  svSolver.run({ climbs: 40 });
  assert.equal(svSolver.best.text, sv);
});

test('the substitution solver keeps fixed letters and can continue from a key', () => {
  const cipher = substitute(EN, 'en', 3);
  const fixed = new Map([['A', 'Q'], ['B', 'Z']]); // deliberately wrong guesses stay as given
  const solver = createSubstitutionSolver(cipher, { lang: 'en', fixed, seed: 2 });
  solver.run({ climbs: 5 });
  assert.equal(solver.best.key.get('A') ?? 'Q', 'Q');
  assert.equal(solver.best.key.get('B') ?? 'Z', 'Z');
  const free = createSubstitutionSolver(cipher, { lang: 'en', seed: 2 });
  free.run({ climbs: 30 });
  const again = createSubstitutionSolver(cipher, { lang: 'en', start: free.best.key, seed: 3 });
  again.run({ climbs: 1 });
  assert.equal(again.best.text, free.best.text, 'continuing from the best key starts there');
  assert.match(keyToPairs(new Map([['B', 'Y'], ['A', 'X']])), /^A=X B=Y$/);
  assert.equal(createSubstitutionSolver('abc', { fixed: new Map([['A', 'E'], ['B', 'E']]) }).fixedError, 'E');
});

// ----- the Solve tab -----

test('the auto-solver tries Vigenère without a key and the substitution solver', () => {
  const vig = solve(vigenere(EN, 'GEOCACHE'), { languages: ['en'] });
  assert.equal(vig.results[0].id, 'vigenere-auto-en');
  assert.equal(vig.results[0].output, EN);
  assert.equal(vig.results[0].tool.params.key, 'GEOCACHE');
  assert.ok(vig.results[0].percent <= 85);
  const sub = solve(substitute(EN, 'en', 9), { languages: ['en', 'sv'] });
  assert.equal(sub.results[0].id, 'substitution-auto-en');
  assert.ok(sub.results[0].output.startsWith('Behind the old school'));
  assert.ok(sub.results[0].hint && !sub.results[0].name.toLowerCase().includes('behind'), 'the name does not give the answer away');
});

test('the keyless solvers never outrank a simple decode and skip short texts', () => {
  // A Caesar text: the simple decode wins and the slow solvers do not run.
  const r = solve(caesar(EN, 7), { languages: ['en', 'sv'] });
  assert.ok(r.results[0].id.startsWith('caesar-en-7'));
  assert.ok(!r.results.some((x) => x.id.includes('-auto-')));
  // Short texts are left to the simple methods.
  const short = solve(vigenere('Meet me at the bridge', 'KEY'), { languages: ['en'] });
  assert.ok(!short.results.some((x) => x.id.includes('-auto-')));
  // Plain text is not offered back as a "solution".
  const plain = solve(EN, { languages: ['en'] });
  assert.ok(!plain.results.some((x) => x.id.includes('substitution-auto') && x.output.startsWith('Behind the old')));
  // They stay within a strict time budget.
  const t0 = Date.now();
  solve(substitute(EN, 'en', 4), { languages: ['en', 'sv'] });
  assert.ok(Date.now() - t0 < 1500, 'the auto-solver stays quick');
});

// ----- the tools as the app runs them -----

test('every F-016 tool runs on a sample', () => {
  const samples = {
    vigenerecrack: [{ text: vigenere(EN, 'KEY'), length: '1-20', alphabet: 'en' }, (r) => r.table.rows[0][0] === 'KEY' && r.note],
    adfgvx: [{ text: 'DGDD DAGD DGAF ADDF DADV DVFA ADVX', variant: 'adfgvx', square: 'NA1C3H8TB2OME5WRPD4F6G7I9J0KLQSUVXYZ', key: 'PRIVACY', mode: 'decode' }, (r) => r.rows[0][1] === 'ATTACKAT1200AM'],
    bifid: [{ text: 'UAEOLWRINS', key: 'BGWKZQPNDSIOAXEFCLUMTHYVR', period: '', mode: 'decode' }, (r) => r.rows[0][1] === 'FLEEATONCE'],
    trifid: [{ text: 'FMJFVOISSUFTFPUFEQQC', key: 'FELIX MARIE DELASTELLE', period: '5', mode: 'decode' }, (r) => r.rows[0][1] === 'AIDETOILECIELTAIDERA'],
    foursquare: [{ text: 'FYGMKYHOBXMFKKKIMD', key1: 'EXAMPLE', key2: 'KEYWORD', variant: 'noq', mode: 'decode' }, (r) => r.rows[0][1] === 'HELPMEOBIWANKENOBI'],
    onetimepad: [{ text: 'EQNVZ', pad: 'XMCKL', mode: 'decode', alphabet: 'en' }, (r) => r.text === 'HELLO' && !r.note],
    bwt: [{ text: 'annb$aa', marker: '$', mode: 'decode' }, (r) => r.text === 'banana'],
  };
  for (const [id, [values, check]] of Object.entries(samples)) {
    const tool = findTool(id);
    const r = tool.run(values, { languages: ['en'] });
    assert.ok(r && !r.error && check(r), `${id}: ${JSON.stringify(r)}`);
    const empty = Object.fromEntries(tool.inputs.map((i) => [i.id, i.type === 'select' ? i.default : '']));
    assert.equal(tool.run(empty, { languages: ['en'] }), null, `${id} empty`);
  }
  assert.ok(findTool('vigenerecrack').run({ text: 'abc', length: '0', alphabet: 'en' }).error);
  assert.ok(findTool('onetimepad').run({ text: 'ABCDE', pad: 'B', mode: 'encode', alphabet: 'en' }).note.includes('4'));
  assert.ok(findTool('bwt').run({ text: 'a$', marker: '$', mode: 'encode' }).error);
  assert.ok(findTool('adfgvx').run({ text: 'ADF', variant: 'adfgvx', square: '', key: 'K', mode: 'decode' }).error);
  assert.equal(findTool('subsolve').custom, 'subsolve');
});

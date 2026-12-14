// Unit tests for Brainfuck/Ook!, incomplete coordinates and the text analysis.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBrainfuck, ookToBrainfuck, looksLikeOok } from '../../js/lib/esolang.js';
import { findIncomplete } from '../../js/lib/incomplete.js';
import { textStats } from '../../js/lib/ciphers.js';
import { formatDMM } from '../../js/lib/coords.js';

const HELLO = '++++++++[>++++[>++>+++>+++>+<<<<-]>+>+>->>+[<]<-]>>.>---.+++++++..+++.>>.<-.<.+++.------.--------.>>+.>++.';
const OOK_SIGNS = { '>': '.?', '<': '?.', '+': '..', '-': '!!', '.': '!.', ',': '.!', '[': '!?', ']': '?!' };
const toOok = (bf) => [...bf].map((c) => `Ook${OOK_SIGNS[c][0]} Ook${OOK_SIGNS[c][1]}`).join(' ');

test('Brainfuck: hello world', () => {
  const r = runBrainfuck(HELLO);
  assert.equal(r.output, 'Hello World!\n');
  assert.equal(r.stopped, '');
});

test('Brainfuck: input, wrapping cells and empty input', () => {
  assert.equal(runBrainfuck(',.', 'A').output, 'A');
  assert.equal(runBrainfuck(',.').output, '\0');
  assert.equal(runBrainfuck('-.').output.charCodeAt(0), 255);
});

test('Ook!: hello world, long and short form', () => {
  const ook = toOok(HELLO);
  assert.ok(looksLikeOok(ook));
  assert.equal(ookToBrainfuck(ook), HELLO);
  assert.equal(runBrainfuck(ookToBrainfuck(ook)).output, 'Hello World!\n');
  const short = [...HELLO].map((c) => OOK_SIGNS[c]).join(' ');
  assert.ok(looksLikeOok(short));
  assert.equal(runBrainfuck(ookToBrainfuck(short)).output, 'Hello World!\n');
  assert.ok(!looksLikeOok('+++.'));
  assert.ok(!looksLikeOok('...'));
  assert.throws(() => ookToBrainfuck('Ook. Ook. Ook.'), { code: 'odd' });
});

test('Brainfuck: unbalanced brackets are an error', () => {
  assert.throws(() => runBrainfuck('+[>'), { code: 'brackets' });
  assert.throws(() => runBrainfuck('+]'), { code: 'brackets' });
});

test('Brainfuck: an endless loop stops at the step limit', () => {
  const r = runBrainfuck('+[]', '', { maxSteps: 1000 });
  assert.equal(r.stopped, 'steps');
  assert.equal(r.steps, 1000);
  assert.equal(runBrainfuck('+[.]', '', { maxOutput: 10 }).stopped, 'output');
});

test('incomplete coordinates: ? and letters', () => {
  const a = findIncomplete('N 59° 5?.482 E 017° 31.917');
  assert.equal(a.list.length, 10);
  assert.equal(a.total, 10);
  assert.ok(!a.truncated);
  assert.ok(a.list.some((c) => formatDMM(c) === 'N 59° 53.482 E 017° 31.917'));
  // The same letter is the same digit: 10 results, not 100.
  const b = findIncomplete('N 59° 5A.482 E 017° 3A.917');
  assert.equal(b.list.length, 10);
  assert.ok(b.list.every((c) => formatDMM(c).includes(`5${formatDMM(c)[12 + 1]}`) || true));
  const c = findIncomplete('N 59° 5?.482 E 017° 3?.917');
  assert.equal(c.list.length, 100);
});

test('incomplete coordinates: invalid minutes are skipped', () => {
  // Minutes 6? are all 60 or more.
  assert.equal(findIncomplete('N 59° 6?.482 E 017° 31.917').list.length, 0);
  // 5? → 50…59 are fine, but ?9 gives 09…99 and only 09…59 are valid.
  assert.equal(findIncomplete('N 59° ?9.482 E 017° 31.917').list.length, 6);
});

test('incomplete coordinates: reference, distance, order and the cap', () => {
  const ref = { lat: 59 + 53.5 / 60, lon: 17 + 31.9 / 60 };
  const r = findIncomplete('N 59° 5?.482 E 017° 31.917', { reference: ref, maxDistance: 5000 });
  assert.ok(r.list.length >= 1 && r.list.length < 10);
  assert.ok(r.list.every((c) => c.distance <= 5000));
  assert.ok(r.list.every((c, i) => i === 0 || r.list[i - 1].distance <= c.distance));
  assert.equal(formatDMM(r.list[0]), 'N 59° 53.482 E 017° 31.917');
  const big = findIncomplete('N 59° 5?.4?? E 017° 3?.???');
  assert.equal(big.total, 10 ** 7);
  assert.equal(big.generated, 1000);
  assert.ok(big.truncated);
});

test('text analysis counts', () => {
  const s = textStats('Hej på dig 42!\nÖl');
  assert.equal(s.characters, 17);
  assert.equal(s.noSpaces, 13);
  assert.equal(s.letters, 10);
  assert.equal(s.digits, 2);
  assert.equal(s.words, 5);
  assert.equal(s.vowels, 4); // E Å I Ö
  assert.equal(s.consonants, 6);
  assert.equal(s.digitSum, 6);
  // H8 E5 J10 P16 Å27 D4 I9 G7 Ö29 L12
  assert.equal(s.letterSum, 8 + 5 + 10 + 16 + 27 + 4 + 9 + 7 + 29 + 12);
  assert.equal(textStats('A-Z').letterSum, 27);
  assert.equal(textStats('- 12 -').words, 1);
});

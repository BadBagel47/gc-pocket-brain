import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findClues, piecesOf } from '../../js/lib/clues.js';

const LISTING = [
  'Från toppen av backen ser man flera kyrktorn. Räkna dem: det är X.',
  'Avkoda sedan: TSFVH HPJZC BKNG',
  'Norr: .... ..--- / -.... ....-',
  '14 15 18 20 8',
  'Uryyb jbeyq naq jrypbzr gb gur pnpur.',
  'Välkommen till en fin promenad längs ån.',
].join('\n');

test('hidden clue search finds coded pieces and skips plain text (F-036)', () => {
  const r = findClues([{ source: 'desc', text: LISTING }], { languages: ['en', 'sv'] });
  const texts = r.map((x) => x.text);
  assert.ok(texts.includes('.... ..--- / -.... ....-'));
  assert.ok(texts.includes('14 15 18 20 8'));
  assert.ok(texts.includes('Uryyb jbeyq naq jrypbzr gb gur pnpur.'));
  assert.ok(texts.includes('TSFVH HPJZC BKNG'));
  assert.ok(!texts.some((t) => t.startsWith('Välkommen') || t.startsWith('Från toppen')));
  assert.ok(!texts.includes('14 15 18 20'), 'a piece inside a longer one is left out');
  // No answers: only the kind and the method name.
  for (const x of r) assert.deepEqual(Object.keys(x).sort(), ['kind', 'method', 'percent', 'source', 'text']);
  assert.equal(r.find((x) => x.text.startsWith('....')).method, 'Morse code');
});

test('pieces: long lines give their coded runs, duplicates once', () => {
  const p = piecesOf([{ source: 'desc', text: `${'Lorem ipsum dolor sit amet. '.repeat(8)} Koden är 3 1 4 1 5 9 2 6 och sedan inget mer.` }, { source: 'hint', text: 'ABCD ABCD' }, { source: 'comment', text: 'ABCD ABCD' }]);
  assert.ok(p.some((x) => x.text === '3 1 4 1 5 9 2 6'));
  assert.equal(p.filter((x) => x.text === 'ABCD ABCD').length, 1);
});

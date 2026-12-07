import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, computeFormula, readNotes, splitFormula, variablesIn } from '../../js/lib/formula.js';

test('evaluate expressions', () => {
  assert.equal(evaluate('A+B', { A: 4, B: 3 }), 7);
  assert.equal(evaluate('2A - (B x 2)', { A: 4, B: 1 }), 6);
  assert.equal(evaluate('A × B : 2', { A: 4, B: 3 }), 6);
  assert.equal(evaluate('a*b+1', { A: 2, B: 3 }), 7);
  assert.throws(() => evaluate('A+', { A: 1 }));
  assert.throws(() => evaluate('A+B', { A: 1 }), /B has no value/);
});

test('split formula and find variables', () => {
  const p = splitFormula('N 59° 51.(A+B)(C)(D-2) E 017° 38.(E)(F)(A)');
  assert.equal(p.latHemi, 'N'); assert.equal(p.lonHemi, 'E');
  assert.equal(p.lon, '017° 38.(E)(F)(A)');
  assert.deepEqual(variablesIn(p.lat), ['A', 'B', 'C', 'D']);
  const q = splitFormula('N 59° 5E.ABC E 017° 3E.(A+C)(D-1)0');
  assert.equal(q.lat, '59° 5E.ABC');
});

test('compute a full formula with working', () => {
  const r = computeFormula('N 59° 51.(A+B)(C)(D-2) E 017° 38.(E)(F)(A)', { A: 4, B: 3, C: 8, D: 9, E: 1, F: 6 });
  assert.ok(r.ok);
  assert.equal(r.text, 'N 59° 51.787 E 017° 38.164');
  assert.ok(r.steps.includes('(A+B) = 4+3 = 7'));
  assert.deepEqual(r.warnings, []);
});

test('missing values give candidates', () => {
  const r = computeFormula('N 59° 51.(A+B)(C)(D-2) E 017° 38.(E)(F)(A)', { A: 4, B: 3, C: 8, D: 9, E: 1 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, ['F']);
  assert.equal(r.candidates.length, 10);
  assert.equal(r.candidates[6].text, 'N 59° 51.787 E 017° 38.164');
  const many = computeFormula('N 59° 5A.BCD E 017° 3E.FGH', {});
  assert.equal(many.candidates, undefined);
});

test('warns about two-digit results and bad shapes', () => {
  const r = computeFormula('N 59° 5A.BCD E 017° 3E.(A+C)(D-1)0', { A: 4, B: 1, C: 9, D: 7, E: 3 });
  assert.ok(r.warnings.some((w) => /two or more digits/.test(w)));
  assert.ok(r.warnings.some((w) => /3 decimals/.test(w)));
  const ok = computeFormula('N 59° 5A.BCD E 017° 3E.(A+C)(D-1)0', { A: 4, B: 1, C: 3, D: 7, E: 3 });
  assert.equal(ok.text, 'N 59° 54.137 E 017° 33.760');
  assert.deepEqual(ok.warnings, []);
  assert.match(computeFormula('hello', {}).error, /starts with N or S/);
});

test('read formula and values from notes', () => {
  const notes = 'Final is at N 59° 5A.BCD E 017° 3E.(A+C)(D-1)0\nA = 4 windows on the mill\nbridge sign: B: 1\nC is 3, D=7 and E är 3';
  const r = readNotes(notes);
  assert.equal(r.formula, 'N 59° 5A.BCD E 017° 3E.(A+C)(D-1)0');
  assert.deepEqual(r.values, { A: '4', B: '1', C: '3', D: '7', E: '3' });
  assert.equal(r.found.filter((f) => f.kind === 'value').length, 5);
  const lower = readNotes('final: n 59 5a.bcd e 017 3e.(a+c)(d-1)0 good luck');
  assert.equal(lower.formula, 'n 59 5a.bcd e 017 3e.(a+c)(d-1)0');
});

test('review fixes: operators, errors, candidates, notes', () => {
  assert.equal(evaluate('2^3^2'), 512);
  assert.equal(evaluate('-A^2', { A: 1 }), -1);
  assert.equal(evaluate('(+A)', { A: 3 }), 3);
  const bad = computeFormula('N 59 51.(1%2)23 E 17 38.999', {});
  assert.equal(bad.ok, false);
  assert.ok(bad.error);
  const two = computeFormula('N 59° 51.(A+B)CD E 017° 38.000', { C: 2, D: 3 });
  const texts = two.candidates.map((c) => c.text);
  assert.equal(new Set(texts).size, texts.length);
  assert.equal(texts.length, 10);
  const r1 = readNotes('N 59° 51.ABC\nE 017° 38.DEF');
  assert.equal(r1.formula, 'N 59° 51.ABC E 017° 38.DEF');
  const r2 = readNotes('N 59° 51.ABC E 017° 38.DEF A=1 B=2 C=3');
  assert.equal(r2.formula, 'N 59° 51.ABC E 017° 38.DEF');
  assert.deepEqual(r2.values, { A: '1', B: '2', C: '3' });
  const r3 = readNotes('Gå där 5 meter, his 4 friends, D/T: 2. A is 7');
  assert.deepEqual(r3.values, { A: '7' });
});

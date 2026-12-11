// Unit tests for the symbol alphabets (F-009): data, text ↔ symbols and search by appearance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALPHABETS, TAGS, TAG_GROUPS, getAlphabet, tokenize, tokensToText, appendSymbol, removeLast, findSymbols, tagCounts, mayaValue,
} from '../../js/lib/symbols.js';
import { FLAG_COLOURS } from '../../js/lib/symboldata.js';
import { findTool, TOOLS, SHEETS } from '../../js/tools/registry.js';
import { SV } from '../../js/i18n/sv.js';

const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const KINDS = new Set(['s', 'o', 'd', 'g', 'f', 'l', 'b', 'h', 'k', 'e', 'm', 'G', 'u']);

function checkSteps(steps, where) {
  assert.ok(Array.isArray(steps) && steps.length, `${where}: has a shape`);
  for (const step of steps) {
    assert.ok(KINDS.has(step[0]), `${where}: known drawing step ${step[0]}`);
    if (step[0] === 'G') checkSteps(step[2], where);
    if (step[0] === 'k') assert.ok(FLAG_COLOURS[step[2]] || /^#[0-9A-F]{6}$/i.test(step[2]), `${where}: known colour ${step[2]}`);
    if (typeof step[1] === 'string' && step[0] !== 'G') assert.match(step[1], /^M[\d\s.,MLHVZQCAhvlaz-]+$/i, `${where}: a path`);
  }
}

test('about ten alphabets, each letter with a shape and appearance tags, no duplicates', () => {
  assert.equal(ALPHABETS.length, 12);
  assert.deepEqual(ALPHABETS.map((a) => a.id), ['pigpen', 'templar', 'braille', 'moon', 'semaphore', 'signalflags', 'runes', 'dancingmen', 'fingeralphabet', 'maya', 'hexahue', 'sevensegment']);
  const tagIds = new Set(TAGS.map((t) => t.id));
  for (const a of ALPHABETS) {
    assert.ok(a.name && a.box.length === 2 && a.stroke > 0, `${a.id}: name, viewBox and stroke`);
    const chs = a.symbols.map((s) => s.ch);
    assert.equal(new Set(chs).size, chs.length, `${a.id}: no letter twice`);
    const shapes = a.symbols.map((s) => JSON.stringify(s.shape));
    assert.equal(new Set(shapes).size, shapes.length, `${a.id}: no two letters drawn alike`);
    for (const s of a.symbols) {
      checkSteps(s.shape, `${a.id} ${s.ch}`);
      assert.ok(s.tags.length >= 1, `${a.id} ${s.ch}: has tags`);
      for (const t of s.tags) assert.ok(tagIds.has(t), `${a.id} ${s.ch}: known tag ${t}`);
    }
  }
});

test('letter sets: Latin A–Z, with the gaps each alphabet really has', () => {
  const letters = (id) => getAlphabet(id).symbols.map((s) => s.ch).sort().join('');
  for (const id of ['pigpen', 'braille', 'moon', 'semaphore', 'signalflags', 'dancingmen', 'fingeralphabet']) assert.equal(letters(id), LATIN, id);
  assert.equal(letters('templar'), LATIN.replace('J', ''));
  assert.deepEqual(getAlphabet('runes').symbols.map((s) => s.ch).sort(), [...'ABDEFGHIJKLMNOPRSTUWZ', 'NG', 'TH', 'Ï'].sort());
  assert.deepEqual(getAlphabet('maya').symbols.map((s) => s.ch), Array.from({ length: 20 }, (_, i) => String(i)));
  for (const a of ALPHABETS) assert.ok(!a.symbols.some((s) => /[ÅÄÖ]/.test(s.ch)), `${a.id}: no Å, Ä or Ö`);
});

test('tags: every tag is used, and the tags work out from the drawings', () => {
  const counts = tagCounts([]);
  for (const t of TAGS) assert.ok(counts.get(t.id) > 0, `tag ${t.id} is used`);
  for (const g of TAG_GROUPS) assert.ok(TAGS.some((t) => t.group === g.id), `group ${g.id} has tags`);
  const tags = (id, ch) => getAlphabet(id).byKey.get(ch).tags;
  assert.deepEqual(tags('pigpen', 'E').filter((t) => ['closed', 'square', 'lines4', 'symmetric'].includes(t)).length, 4);
  assert.ok(tags('pigpen', 'K').includes('dots1') && tags('pigpen', 'K').includes('lines3'));
  assert.ok(tags('templar', 'E').includes('triangle') && !tags('templar', 'E').includes('symmetric'));
  assert.ok(tags('templar', 'N').includes('cross'));
  assert.ok(tags('runes', 'G').includes('cross') && tags('runes', 'I').includes('lines1'));
  assert.ok(tags('moon', 'C').includes('curves') && !tags('moon', 'C').includes('lines'));
  assert.ok(tags('braille', 'Q').includes('dots5') && tags('braille', 'A').includes('onecolumn'));
  assert.ok(tags('semaphore', 'R').includes('symmetric') && tags('semaphore', 'R').includes('armlevel'));
  assert.ok(tags('dancingmen', 'T').includes('headdown'));
  assert.ok(tags('fingeralphabet', 'L').includes('thumbout') && tags('fingeralphabet', 'S').includes('fist'));
  assert.ok(tags('signalflags', 'I').includes('circle') && tags('signalflags', 'I').includes('black'));
  assert.ok(tags('maya', '7').includes('bars') && tags('maya', '7').includes('dots2'));
});

test('text ↔ symbols round trip for every alphabet', () => {
  for (const a of ALPHABETS) {
    if (a.numeric) continue;
    const text = a.symbols.map((s) => s.ch).join('') + ' ' + a.symbols.slice(0, 5).map((s) => s.ch.toLowerCase()).join('');
    const tokens = tokenize(text, a);
    assert.ok(tokens.every((t) => t.type === 'sym' || t.type === 'space'), `${a.id}: every letter has a symbol`);
    assert.equal(tokensToText(tokens), text.toUpperCase(), a.id);
    // Building the text by tapping each symbol gives the same text back.
    let tapped = '';
    for (const t of tokens) tapped = t.type === 'sym' ? appendSymbol(tapped, t.sym, a) : `${tapped} `;
    assert.equal(tokensToText(tokenize(tapped, a)), text.toUpperCase(), `${a.id} by tapping`);
  }
  const maya = getAlphabet('maya');
  const tok = tokenize('365 7 20', maya);
  assert.deepEqual(tok.map((t) => t.type), ['stack', 'space', 'sym', 'space', 'stack']);
  assert.deepEqual(tok[0].syms.map((s) => s.ch), ['18', '5']);
  assert.equal(tokensToText(tok), '365 7 20');
  assert.equal(mayaValue([18, 5]), 365);
  assert.equal(appendSymbol(appendSymbol('', maya.byKey.get('18'), maya), maya.byKey.get('5'), maya), '18 5');
});

test('characters an alphabet lacks, aliases and the delete key', () => {
  const runes = getAlphabet('runes');
  assert.deepEqual(tokenize('thing', runes).map((t) => t.sym?.ch), ['TH', 'I', 'NG']);
  assert.deepEqual(tokenize('Cå', runes).map((t) => t.type), ['other', 'other']);
  const templar = getAlphabet('templar');
  assert.equal(tokensToText(tokenize('JAM', templar)), 'IAM');
  assert.equal(removeLast('hello', getAlphabet('pigpen')), 'hell');
  assert.equal(removeLast('ATH', runes), 'A');
  assert.equal(removeLast('18 365', getAlphabet('maya')), '18 ');
  assert.equal(removeLast('', runes), '');
});

test('search by appearance finds a known symbol across alphabets', () => {
  const found = findSymbols(['flag', 'circle']);
  assert.deepEqual(found.map((f) => `${f.alphabet.id}:${f.symbol.ch}`), ['signalflags:I']);
  const five = findSymbols(['dots5']).map((f) => `${f.alphabet.id}:${f.symbol.ch}`);
  assert.deepEqual(five, ['braille:Q', 'braille:Y']);
  const dotted = findSymbols(['dots1', 'triangle']).map((f) => f.alphabet.id);
  assert.deepEqual([...new Set(dotted)], ['templar']);
  assert.deepEqual(findSymbols([]), []);
  assert.deepEqual(findSymbols(['hand', 'flag']), []);
  // The tags tell symbols apart well: no more than a handful share all their tags.
  // Hexahue and the seven-segment display are found by their keypad, not by traits: their symbols look alike in the search.
  for (const a of ALPHABETS.filter((x) => !['hexahue', 'sevensegment'].includes(x.id))) for (const s of a.symbols) assert.ok(findSymbols(s.tags).length <= 7, `${a.id} ${s.ch}: ${findSymbols(s.tags).length} share its tags`);
});

test('tools: one per alphabet with text results for Copy and chains, a search tool and a cheat sheet', () => {
  for (const a of ALPHABETS) {
    const tool = findTool(a.id);
    assert.ok(tool && tool.group === 'symbols' && tool.symbols === a.id, `${a.id} tool`);
    assert.equal(tool.run({ text: '' }), null);
  }
  const r = findTool('pigpen').run({ text: 'Geo cache' });
  assert.equal(r.text, 'GEO CACHE');
  assert.deepEqual(r.symbols, { alphabet: 'pigpen', text: 'Geo cache' });
  assert.equal(r.note, '');
  assert.match(findTool('braille').run({ text: 'Åsa' }).note, /Å/);
  const m = findTool('maya').run({ text: '18 5' });
  assert.deepEqual(m.rows, [['Numbers', '18 5'], ['Read as one stacked number (top digit first)', '365']]);
  assert.equal(findTool('maya').run({ text: '12' }).text, '12');
  assert.ok(findTool('symbolsearch') && TOOLS.some((t) => t.custom === 'symbolsearch'));
  assert.ok(SHEETS.some((s) => s.symbolSheet));
});

test('every text of the symbol screens has a Swedish version', () => {
  const missing = [];
  const need = (s) => { if (!Object.hasOwn(SV, s)) missing.push(s); };
  for (const a of ALPHABETS) need(a.name);
  for (const g of TAG_GROUPS) need(g.label);
  for (const t of TAGS) need(t.label);
  for (const t of TOOLS.filter((x) => x.group === 'symbols' && x.id !== 'morse' && x.id !== 'nato')) {
    need(t.title); need(t.desc);
    for (const i of t.inputs) { need(i.label); if (i.placeholder) need(i.placeholder); }
  }
  need(SHEETS.find((s) => s.symbolSheet).title);
  assert.deepEqual(missing, []);
});

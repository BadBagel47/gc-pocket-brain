// Unit tests for the extras (F-017): QR code generator, log sheet, Dutch grid (RD), sudoku solver.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  encodeQR, byteCapacity, rsRemainder, formatBits, versionBits, alignmentPositions, penalty, qrSvg, qrPath, chooseVersion,
} from '../../js/lib/qr.js';
import { buildLogSheet, logSheetSvg, wrapText, fitText, textWidth, PAGES } from '../../js/lib/logsheet.js';
import { toRD, fromRD, isRD, inRDArea, inverse } from '../../js/lib/coords.js';
import { parseSudoku, solveSudoku, formatSudoku, findConflicts } from '../../js/lib/sudoku.js';

// ---------- QR code ----------

const fixtures = JSON.parse(readFileSync(new URL('./qr-fixtures.json', import.meta.url), 'utf8'));
const toBits = (modules) => modules.map((row) => row.map((b) => (b ? '1' : '0')).join(''));
const hexRow = (hex, n) => [...hex].map((h) => parseInt(h, 16).toString(2).padStart(4, '0')).join('').slice(0, n);

test('QR: Reed–Solomon, format and version bits match the standard', () => {
  // ISO/IEC 18004 Annex I: "01234567" as 1-M, data and error correction codewords.
  assert.deepEqual(rsRemainder([16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17], 10), [165, 36, 212, 193, 237, 54, 199, 135, 44, 85]);
  assert.equal(formatBits('M', 0), 0b101010000010010);
  assert.equal(formatBits('L', 4), 0b110011000101111);
  assert.equal(formatBits('H', 7), 0b000100000111011);
  assert.equal(versionBits(7), 0b000111110010010100);
  assert.equal(versionBits(40), 0b101000110001101001);
  assert.deepEqual(alignmentPositions(1), []);
  assert.deepEqual(alignmentPositions(7), [6, 22, 38]);
  assert.deepEqual(alignmentPositions(32), [6, 34, 60, 86, 112, 138]);
});

test('QR: byte capacities and version choice', () => {
  assert.deepEqual(['L', 'M', 'Q', 'H'].map((e) => byteCapacity(1, e)), [17, 14, 11, 7]);
  assert.deepEqual(['L', 'M', 'Q', 'H'].map((e) => byteCapacity(10, e)), [271, 213, 151, 119]);
  assert.equal(byteCapacity(40, 'L'), 2953);
  assert.equal(byteCapacity(40, 'H'), 1273);
  assert.equal(chooseVersion(14, 'M'), 1);
  assert.equal(chooseVersion(15, 'M'), 2);
  assert.equal(chooseVersion(3000, 'L'), 0);
});

test('QR: matrices are the same as an independent encoder makes (fixed mask)', () => {
  for (const f of fixtures) {
    const r = encodeQR(f.text, { ecc: f.ecc, mask: f.mask });
    assert.equal(r.version, f.version, `version for ${f.ecc} ${f.text.slice(0, 20)}`);
    assert.equal(r.size, 17 + 4 * f.version);
    assert.deepEqual(toBits(r.modules), f.rows.map((h) => hexRow(h, r.size)), `modules for version ${f.version}-${f.ecc} mask ${f.mask}`);
    assert.equal(penalty(r.modules), f.penalty, `penalty for version ${f.version}-${f.ecc}`);
  }
});

test('QR: the mask with the lowest penalty is chosen; errors for empty and too long text', () => {
  const text = 'https://coord.info/GC1A2B3';
  const auto = encodeQR(text, { ecc: 'Q' });
  const scores = Array.from({ length: 8 }, (_, k) => penalty(encodeQR(text, { ecc: 'Q', mask: k }).modules));
  assert.equal(scores[auto.mask], Math.min(...scores));
  assert.equal(scores.indexOf(Math.min(...scores)), auto.mask, 'the first of equal scores');
  assert.deepEqual(encodeQR('', { ecc: 'M' }), { error: 'empty', bytes: 0, max: byteCapacity(40, 'M') });
  const long = encodeQR('x'.repeat(2400), { ecc: 'H' });
  assert.equal(long.error, 'too-long');
  assert.equal(long.bytes, 2400);
  assert.equal(encodeQR('åäö').bytes, 6, 'UTF-8 bytes');
  assert.throws(() => encodeQR('x', { ecc: 'X' }));
});

test('QR: SVG output has a quiet zone and escapes the title', () => {
  const r = encodeQR('A', { ecc: 'L', mask: 5 });
  const svg = qrSvg(r.modules, { title: 'a <b> & "c"' });
  assert.match(svg, /viewBox="0 0 29 29"/);
  assert.match(svg, /<title>a &lt;b&gt; &amp; &quot;c&quot;<\/title>/);
  assert.ok(qrPath(r.modules, 4).startsWith('M4 4h7v1h-7z'), 'the top-left finder starts at the quiet zone');
});

// ---------- Log sheet ----------

test('log sheet: page sizes, rows that fit, and text that is cut to fit', () => {
  const a4 = buildLogSheet({ name: 'The old oak', code: 'gc1a2b3', layout: 'lines', columns: 2, page: 'a4' });
  assert.equal(a4.width, 210);
  assert.equal(a4.height, 297);
  assert.ok(a4.rows > 20 && a4.rows < 35, `rows ${a4.rows}`);
  const texts = a4.items.filter((i) => i.tag === 'text').map((i) => i.text);
  assert.ok(texts.includes('The old oak') && texts.includes('GC1A2B3'));
  const letter = buildLogSheet({ page: 'letter', layout: 'table', rows: 500 });
  assert.equal(letter.width, PAGES.letter.width);
  assert.ok(letter.rows < 60, 'never more rows than fit');
  for (const it of letter.items) {
    for (const k of ['x', 'y', 'x1', 'x2', 'y1', 'y2']) if (k in it.attrs) assert.ok(it.attrs[k] >= 0 && it.attrs[k] <= letter.width + letter.height, `${k} in page`);
  }
  const sv = buildLogSheet({ layout: 'table', columns: 1, lang: 'sv' });
  assert.ok(sv.items.some((i) => i.text === 'Datum') && sv.items.some((i) => i.text === 'Kommentar'));
  for (const layout of ['lines', 'table', 'boxes', 'strips']) {
    for (const page of ['a4', 'letter', 'a5']) {
      const s = buildLogSheet({ name: 'x'.repeat(200), owner: 'word '.repeat(300), layout, page, columns: 4, rows: 10 });
      const ys = s.items.flatMap((i) => [i.attrs.y, i.attrs.y1, i.attrs.y2].filter((v) => v !== undefined));
      assert.ok(Math.max(...ys) <= s.height, `${layout} ${page} stays on the page`);
    }
  }
  assert.equal(fitText('Short', 4, 100), 'Short');
  assert.ok(fitText('A very long cache name indeed', 4, 20).endsWith('…'));
  const wrapped = wrapText('one two three four five six seven eight nine ten', 4, 20, 2);
  assert.equal(wrapped.length, 2);
  assert.ok(wrapped[1].endsWith('…'));
});

test('log sheet: QR code on the sheet and safe SVG text', () => {
  const qr = encodeQR('https://coord.info/GC1A2B3', { ecc: 'M' }).modules;
  const s = buildLogSheet({ name: 'Tom & Jerry <3', code: 'GC1A2B3', qr });
  assert.ok(s.items.some((i) => i.tag === 'path'));
  const svg = logSheetSvg(s, 'Log sheet');
  assert.match(svg, /width="210mm" height="297mm"/);
  assert.ok(svg.includes('Tom &amp; Jerry &lt;3'));
  assert.ok(!svg.includes('<3'));
});

// ---------- Dutch grid (RD) ----------

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const metres = (p, q) => inverse(p, q).distance;

test('RD: Amersfoort and other known points both ways', () => {
  const amersfoort = fromRD({ x: 155000, y: 463000 });
  near(amersfoort.lat, 52.15517, 0.00001, 'lat'); near(amersfoort.lon, 5.38720, 0.00001, 'lon');
  const back = toRD({ lat: 52.15517440, lon: 5.38720621 });
  near(back.x, 155000, 0.01, 'x'); near(back.y, 463000, 0.01, 'y');
  // Reference values from PROJ (EPSG:28992 → EPSG:4326); the approximation is good to about a metre.
  const known = [
    [121000, 487000, 52.3698262, 4.8879708], // Amsterdam
    [92000, 437000, 51.9179153, 4.4714576], // Rotterdam
    [233000, 582000, 53.218925, 6.5549629], // Groningen
    [176000, 317000, 50.8424602, 5.6853336], // Maastricht
    [13000, 375000, 51.3463639, 3.348867], // Zeeland coast
  ];
  for (const [x, y, lat, lon] of known) {
    assert.ok(metres(fromRD({ x, y }), { lat, lon }) < 1.5, `RD ${x} ${y} → WGS84`);
    const rd = toRD({ lat, lon });
    assert.ok(Math.hypot(rd.x - x, rd.y - y) < 1.5, `WGS84 ${lat} ${lon} → RD (${rd.x}, ${rd.y})`);
  }
  // There and back again stays within a few decimetres.
  for (const p of [{ lat: 52.37, lon: 4.89 }, { lat: 51.44, lon: 5.48 }, { lat: 53.2, lon: 6.56 }]) {
    assert.ok(metres(fromRD(toRD(p)), p) < 0.5, 'round trip');
  }
  assert.ok(isRD({ x: 155000, y: 463000 }));
  assert.ok(!isRD({ x: 649290, y: 6638580 }));
  assert.ok(inRDArea({ lat: 52.1, lon: 5.1 }) && !inRDArea({ lat: 59.86, lon: 17.64 }));
});

test('the convert tool reads and writes RD', async () => {
  const { findTool } = await import('../../js/tools/registry.js');
  const tool = findTool('convert');
  const r = tool.run({ text: '155000 463000', system: 'rd' });
  assert.ok(r.point && Math.abs(r.point.lat - 52.15517) < 0.0001);
  assert.ok(r.rows.some(([k, v]) => k === 'RD (Dutch grid)' && v === 'X 155000 Y 463000'));
  const ll = tool.run({ text: 'N 52° 22.190 E 004° 53.278', system: 'auto' });
  assert.ok(ll.rows.some(([k]) => k === 'RD (Dutch grid)'));
  assert.ok(!tool.run({ text: 'N 59° 51.787 E 017° 38.164', system: 'auto' }).rows.some(([k]) => k === 'RD (Dutch grid)'), 'only in and around the Netherlands');
  assert.ok(tool.run({ text: '6638580 649290', system: 'rd' }).error);
});

// ---------- Sudoku ----------

const EASY = '003020600900305001001806400008102900700000008006708200002609500800203009005010300';
const EASY_SOLVED = '483921657967345821251876493548132976729564138136798245372689514814253769695417382';
const HARD = '8..........36......7..9.2...5...7.......457.....1...3...1....68..85...1..9....4..';
const HARD_SOLVED = '812753649943682175675491283154237896369845721287169534521974368438526917796318452';
// Has no solution, but no digit is repeated: the solver has to search to find out.
const IMPOSSIBLE = '.....5.8....6.1.43..........1.5........1.6...3.......553.....61........4.........';

const isValid = (cells) => findConflicts(cells).length === 0 && cells.every((v) => v >= 1 && v <= 9);

test('sudoku: reads 81 digits with 0 or . for blanks', () => {
  assert.deepEqual(parseSudoku(EASY).cells.slice(0, 4), [0, 0, 3, 0]);
  const pretty = `${EASY.slice(0, 27).replace(/(.{9})/g, '$1\n')}| ${EASY.slice(27).replace(/0/g, '.')}`;
  assert.deepEqual(parseSudoku(pretty).cells, parseSudoku(EASY).cells);
  assert.deepEqual(parseSudoku('123'), { error: 'count', count: 3 });
  assert.equal(parseSudoku(`${EASY.slice(0, 80)}a`).error, 'chars');
  assert.equal(formatSudoku(parseSudoku(EASY).cells).slice(0, 4), '..3.');
});

test('sudoku: solves easy and hard puzzles with one solution', () => {
  for (const [p, s] of [[EASY, EASY_SOLVED], [HARD, HARD_SOLVED]]) {
    const r = solveSudoku(parseSudoku(p).cells);
    assert.equal(r.status, 'unique');
    assert.equal(r.solution.join(''), s);
    assert.ok(isValid(r.solution));
  }
});

test('sudoku: no solution, repeated digits and more than one solution', () => {
  const none = solveSudoku(parseSudoku(IMPOSSIBLE).cells);
  assert.equal(none.status, 'none');
  assert.equal(none.solution, null);
  const twice = parseSudoku(EASY).cells;
  twice[0] = 3; // a second 3 in the first row
  const conflict = solveSudoku(twice);
  assert.equal(conflict.status, 'conflict');
  assert.deepEqual(conflict.conflicts[0], { digit: 3, unit: 'row', index: 0, cells: [0, 2] });
  const empty = solveSudoku(new Array(81).fill(0));
  assert.equal(empty.status, 'multiple');
  assert.ok(isValid(empty.solution));
  // A solved grid with a swappable rectangle of two digits taken away has exactly two solutions.
  const cells = parseSudoku(EASY_SOLVED).cells;
  const multi = parseSudoku(EASY_SOLVED).cells;
  let found = false;
  for (let a = 0; a < 81 && !found; a++) {
    for (let b = a + 1; b < 81 && !found; b++) {
      const [ra, ca, rb, cb] = [Math.floor(a / 9), a % 9, Math.floor(b / 9), b % 9];
      if (ra !== rb || Math.floor(ca / 3) === Math.floor(cb / 3)) continue;
      // Rows ra and r2 in the same band with the same pair swapped in columns ca and cb.
      for (let r2 = Math.floor(ra / 3) * 3; r2 < Math.floor(ra / 3) * 3 + 3 && !found; r2++) {
        if (r2 === ra) continue;
        const p = cells[ra * 9 + ca]; const q = cells[ra * 9 + cb];
        if (cells[r2 * 9 + ca] === q && cells[r2 * 9 + cb] === p) {
          for (const i of [ra * 9 + ca, ra * 9 + cb, r2 * 9 + ca, r2 * 9 + cb]) multi[i] = 0;
          found = true;
        }
      }
    }
  }
  assert.ok(found, 'a swappable rectangle exists in the test grid');
  const two = solveSudoku(multi);
  assert.equal(two.status, 'multiple');
  assert.equal(two.count, 2);
});

test('sudoku: the node limit gives up rather than freezing', () => {
  const r = solveSudoku(parseSudoku(IMPOSSIBLE).cells, { maxNodes: 50 });
  assert.equal(r.status, 'gave-up');
});

test('sudoku and extras tools are in the registry with Swedish texts', async () => {
  const { findTool } = await import('../../js/tools/registry.js');
  for (const id of ['sudoku', 'qrcode', 'logsheet']) assert.ok(findTool(id), id);
});

test('review fixes: long log sheet text is cut fast, Make and print is the last group', async () => {
  const { MAX_NAME, MAX_OWNER } = await import('../../js/lib/logsheet.js');
  const { GROUPS } = await import('../../js/tools/registry.js');
  const huge = 'W'.repeat(200000);
  const t0 = performance.now();
  const cut = fitText(huge, 4, 50);
  assert.ok(performance.now() - t0 < 500, 'fitText uses a binary search');
  assert.ok(cut.endsWith('…') && textFits(cut, 4, 50));
  // The longest text that fits is chosen (same answer as dropping one character at a time).
  for (const s of ['A very long cache name indeed', 'Räksmörgås med extra allt', 'iiiiiiiiiiiiiiiiiiiiiiiiiiiiiWWW']) {
    for (const w of [5, 12, 20, 33]) {
      const chars = [...s];
      while (chars.length && textWidth(`${chars.join('')}…`, 4) > w) chars.pop();
      const slow = textWidth(s, 4) <= w ? s : `${chars.join('').trimEnd()}…`;
      assert.equal(fitText(s, 4, w), slow, `${s} at ${w}`);
    }
  }
  const sheet = buildLogSheet({ name: huge, owner: 'word '.repeat(100000), layout: 'strips', columns: 4 });
  const texts = sheet.items.filter((i) => i.tag === 'text').map((i) => i.text);
  assert.ok(texts.every((x) => x.length <= MAX_OWNER) && MAX_NAME === 200);
  assert.equal(GROUPS[GROUPS.length - 1].id, 'other');
});

function textFits(s, size, w) { return textWidth(s, size) <= w; }

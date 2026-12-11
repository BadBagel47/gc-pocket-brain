import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logTypeName, formatLogTime, cleanLogText, logsFor, logSignature, pickForExport, buildFieldNotes, encodeUtf16le } from '../../js/lib/fieldnotes.js';

const at = Date.UTC(2026, 11, 11, 9, 41, 37);

test('log type names follow the cache type', () => {
  assert.equal(logTypeName('found', 'Traditional Cache'), 'Found it');
  assert.equal(logTypeName('found', 'Event Cache'), 'Attended');
  assert.equal(logTypeName('found', 'Cache In Trash Out Event'), 'Attended');
  assert.equal(logTypeName('found', 'Webcam Cache'), 'Webcam Photo Taken');
  assert.equal(logTypeName('dnf'), "Didn't find it");
  assert.equal(logTypeName('note'), 'Write note');
  assert.equal(logTypeName('nm'), 'Needs Maintenance');
  assert.equal(logTypeName(''), null);
});

test('time and text are safe for the file', () => {
  assert.equal(formatLogTime(at), '2026-12-11T09:41Z');
  assert.equal(cleanLogText('Said "hi"\r\nthen left  \n\n TFTC'), "Said 'hi' then left TFTC");
  assert.equal(cleanLogText(undefined), '');
});

test('a mark gives a log line and an extra Needs maintenance line', () => {
  const mark = { code: 'GC12345', logType: 'found', note: 'TFTC', nm: true, nmText: 'Wet log', logAt: at };
  assert.deepEqual(logsFor(mark, 'Multi-cache').map((l) => [l.type, l.text]), [['Found it', 'TFTC'], ['Needs Maintenance', 'Wet log']]);
  assert.deepEqual(logsFor({ ...mark, nmText: '' }).map((l) => l.text), ['TFTC', '']); // the find note is not the problem
  // The cache type kept on the mark is used once the import is gone; found online gives no Found it line.
  assert.equal(logsFor({ code: 'GCE1', logType: 'found', cacheType: 'Event Cache', logAt: at })[0].type, 'Attended');
  assert.deepEqual(logsFor(mark, 'Multi-cache', { foundOnline: true }).map((l) => l.type), ['Needs Maintenance']);
  // The type name does not count as a change: the signature uses the log kind.
  assert.equal(logSignature({ code: 'GCE1', logType: 'found', logAt: at }, 'Event Cache'), logSignature({ code: 'GCE1', logType: 'found', logAt: at }, ''));
  assert.deepEqual(logsFor({ code: 'GC12345', logType: '', nm: false }), []);
  assert.deepEqual(logsFor({ code: 'bad', logType: 'found' }), []);
});

test('only new and changed logs are picked', () => {
  const a = { code: 'GCA', logType: 'found', note: 'x', logAt: at };
  const b = { code: 'GCB', logType: 'dnf', note: 'y', logAt: at };
  const c = { code: 'GCC', logType: 'note', note: 'z', logAt: at };
  const d = { code: 'GCD', logType: '', note: 'no log' };
  b.exportedSig = logSignature(b);
  c.exportedSig = logSignature({ ...c, note: 'old text' });
  const r = pickForExport([a, b, c, d].map((mark) => ({ mark, cacheType: '' })));
  assert.deepEqual(r.fresh.map((i) => i.mark.code), ['GCA']);
  assert.deepEqual(r.changed.map((i) => i.mark.code), ['GCC']);
  assert.deepEqual(r.unchanged.map((i) => i.mark.code), ['GCB']);
});

test('the file has one line per log, oldest first, in UTF-16 LE with a BOM', () => {
  const items = [
    { mark: { code: 'GCB', logType: 'dnf', note: 'Muggles', logAt: at + 60000 }, cacheType: '' },
    { mark: { code: 'GCA', logType: 'found', note: 'Åtta, "nice"', logAt: at }, cacheType: 'Event Cache' },
  ];
  const text = buildFieldNotes(items);
  assert.equal(text, "GCA,2026-12-11T09:41Z,Attended,\"Åtta, 'nice'\"\r\nGCB,2026-12-11T09:42Z,Didn't find it,\"Muggles\"\r\n");
  const bytes = encodeUtf16le('GÅ');
  assert.deepEqual([...bytes], [0xff, 0xfe, 0x47, 0x00, 0xc5, 0x00]);
  assert.equal(buildFieldNotes([]), '');
});

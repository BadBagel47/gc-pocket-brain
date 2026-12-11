// Unit tests for imported caches in the store (F-018). Node has no IndexedDB,
// so the store's in-memory fallback is used – same logic as on the device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveImported, listImported, getImported, setImportedMark, clearImported, listMarks, markExported, exportBackup, importBackup } from '../../js/lib/store.js';

const cache = (code, extra = {}) => ({
  summary: { code, name: code, type: 'Multi', lat: 59.8, lon: 17.6, foundInFile: false, waypoints: [], ...extra },
  detail: { code, longDesc: 'x', longHtml: false, hint: '', logs: [], attributes: [] },
});
const wpt = (prefix, parent) => ({ id: `${prefix}${parent.slice(2)}`, prefix, parent, name: prefix, type: 'Physical Stage', lat: 59.8, lon: 17.6, note: '' });

test('re-import keeps waypoints, marks and adds stray waypoints', async () => {
  await clearImported();
  let r = await saveImported([cache('GCA1', { waypoints: [wpt('S1', 'GCA1')] }), cache('GCA2')]);
  assert.deepEqual([r.added, r.updated], [2, 0]);
  await setImportedMark('GCA2', { status: 'solved' });

  // Caches file again without its waypoints file: waypoints stay.
  r = await saveImported([cache('GCA1'), cache('GCA2', { foundInFile: true })]);
  assert.deepEqual([r.added, r.updated], [0, 2]);
  assert.equal((await getImported('GCA1')).waypoints.length, 1);
  // Found on geocaching.com since it was marked solved.
  assert.equal((await getImported('GCA2')).user.status, 'found');

  // A waypoints file on its own attaches to caches imported before.
  r = await saveImported([], { orphans: [wpt('S2', 'GCA1'), wpt('S1', 'GCZZ')] });
  assert.equal(r.waypoints, 1);
  assert.deepEqual((await getImported('GCA1')).waypoints.map((w) => w.prefix), ['S1', 'S2']);
});

test('a solved list marks caches solved with corrected coordinates; marks outlive removal', async () => {
  await clearImported();
  await saveImported([cache('GCB1'), cache('GCB2', { foundInFile: true })], { markSolved: true });
  const b1 = await getImported('GCB1');
  assert.deepEqual([b1.user.status, b1.user.corrected], ['solved', true]);
  assert.equal((await getImported('GCB2')).user.status, 'found');
  await clearImported();
  assert.equal((await listImported()).length, 0);
  await saveImported([cache('GCB1')]);
  assert.equal((await getImported('GCB1')).user.status, 'solved');
});

test('a solved list keeps notes and own waypoints; quick changes do not overwrite each other', async () => {
  await clearImported();
  await saveImported([cache('GCC1')]);
  await Promise.all([
    setImportedMark('GCC1', { note: 'Under the bridge' }),
    setImportedMark('GCC1', { extra: [{ id: 'x1', name: 'Mine', lat: 59.9, lon: 17.7 }] }),
    setImportedMark('GCC1', { status: 'dnf' }),
  ]);
  let u = (await getImported('GCC1')).user;
  assert.deepEqual([u.note, u.extra.length, u.status], ['Under the bridge', 1, 'dnf']);
  await saveImported([cache('GCC1')], { markSolved: true });
  u = (await getImported('GCC1')).user;
  assert.deepEqual([u.note, u.extra.length, u.status, u.corrected], ['Under the bridge', 1, 'solved', true]);
});

test('field notes: a status picks the log type unless one was chosen; exports are remembered (F-019)', async () => {
  await clearImported();
  await saveImported([cache('GCF1')]);
  let u = await setImportedMark('GCF1', { status: 'found' });
  assert.equal(u.logType, 'found');
  assert.ok(u.logAt > 0);
  u = await setImportedMark('GCF1', { status: 'dnf' });
  assert.equal(u.logType, 'dnf'); // followed the status
  u = await setImportedMark('GCF1', { logType: 'note' });
  u = await setImportedMark('GCF1', { status: 'found' });
  assert.equal(u.logType, 'note'); // chosen by hand: kept
  u = await setImportedMark('GCF1', { logType: 'found', logManual: true });
  const visit = u.logAt;
  await new Promise((r) => setTimeout(r, 5));
  u = await setImportedMark('GCF1', { nm: true, nmText: 'Wet' });
  assert.equal(u.logAt, visit); // a later Needs maintenance tick keeps the visit's time
  assert.ok(u.nmAt > visit);
  u = await setImportedMark('GCF1', { status: 'dnf' });
  assert.equal(u.logType, 'found'); // chosen by hand: a status tap leaves it
  u = await setImportedMark('GCF1', { status: 'found' });
  await markExported([{ code: 'GCF1', sig: 'sig-1' }]);
  const [mark] = (await listMarks()).filter((m) => m.code === 'GCF1');
  assert.equal(mark.exportedSig, 'sig-1');
  assert.ok(mark.exportedAt > 0);
  assert.equal(mark.nmText, 'Wet');
  // Clearing the status clears a log type that came from it (not one chosen by hand).
  await setImportedMark('GCF2', { status: 'found' });
  u = await setImportedMark('GCF2', { status: '' });
  assert.equal(u.logType, '');
});

test('restoring a backup keeps the latest field notes export (F-019)', async () => {
  await clearImported();
  await saveImported([cache('GCR1')]);
  await setImportedMark('GCR1', { status: 'found', note: 'TFTC' });
  const backup = await exportBackup(); // not exported yet
  await markExported([{ code: 'GCR1', sig: 'sig-now' }]);
  await importBackup(backup);
  let [m] = (await listMarks()).filter((x) => x.code === 'GCR1');
  assert.equal(m.exportedSig, 'sig-now'); // an older backup does not make the log new again
  // A backup made after an export, restored where the export is unknown, brings it along.
  const later = await exportBackup();
  await importBackup(JSON.stringify({ ...JSON.parse(later), marks: JSON.parse(later).marks.map((x) => ({ ...x, exportedSig: '', exportedAt: 0, updatedAt: x.updatedAt + 1000 })) }));
  [m] = (await listMarks()).filter((x) => x.code === 'GCR1');
  assert.equal(m.exportedSig, 'sig-now');
});

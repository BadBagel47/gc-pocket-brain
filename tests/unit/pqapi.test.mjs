// Unit tests for the app's side of the e-mail Worker (F-020, F-038): API calls and errors in
// plain words, and the pictures kept on the device (store, in-memory fallback in Node).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listPocketQueries, downloadPocketQuery, fetchListingPicture, apiErrorText, ApiError, API_BASE, ERROR_TEXT,
} from '../../js/lib/pqapi.js';
import { savePicture, getPicture, listPictures, clearImported, saveImported, exportBackup } from '../../js/lib/store.js';

const KEY = 'test-key-0123456789abcdefghijklmnopqrstuv';
const answer = (body, status = 200, type = 'application/json') => new Response(typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body), { status, headers: { 'Content-Type': type } });

test('the list call sends the key and keeps only well-formed entries', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return answer({ items: [
      { id: 'abc12345ff', kind: 'zip', name: 'Uppsala', received: '2026-12-10T08:00:00.000Z', size: 1234 },
      { id: 'abc12346ff', kind: 'link', name: 'Big\u0000one', received: '2026-12-12T08:00:00.000Z' },
      { id: '../evil', kind: 'zip', name: 'x' },
      { id: 'abc12347ff', kind: 'other', name: 'x' },
    ] });
  };
  const items = await listPocketQueries(KEY, { fetchImpl, online: true });
  assert.equal(seen.url, `${API_BASE}/pq`);
  assert.equal(seen.init.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(seen.init.credentials, 'omit');
  assert.deepEqual(items.map((i) => [i.id, i.kind, i.name]), [['abc12346ff', 'link', 'Big one'], ['abc12345ff', 'zip', 'Uppsala']]);
});

test('errors become plain words, never crashes', async () => {
  const fail = (fetchImpl, opts = {}) => listPocketQueries(KEY, { fetchImpl, online: true, ...opts }).then(() => null, (e) => e);
  let e = await fail(async () => answer({ error: 'unauthorized' }, 401));
  assert.ok(e instanceof ApiError);
  assert.equal(e.code, 'unauthorized');
  assert.match(apiErrorText(e), /key was not accepted/);
  e = await fail(async () => { throw new TypeError('Failed to fetch'); });
  assert.equal(e.code, 'unreachable');
  assert.match(apiErrorText(e), /only answers in Sweden/);
  e = await fail(async () => answer('<html>blocked</html>', 403, 'text/html'));
  assert.equal(e.code, 'blocked');
  e = await fail(async () => answer('oops', 500, 'text/plain'));
  assert.equal(e.code, 'server');
  e = await fail(async () => answer('not json', 200, 'text/plain'));
  assert.equal(e.code, 'bad_answer');
  e = await fail(async () => { throw new Error('never called'); }, { online: false });
  assert.equal(e.code, 'offline');
  e = await listPocketQueries('', { fetchImpl: async () => answer({ items: [] }) }).catch((x) => x);
  assert.equal(e.code, 'no_key');
  const timeout = Object.assign(new Error('t'), { name: 'TimeoutError' });
  e = await fail(async () => { throw timeout; });
  assert.equal(e.code, 'timeout');
  assert.equal(apiErrorText(new Error('anything')), ERROR_TEXT.unreachable);
});

test('download a zip and fetch a picture through the Worker', async () => {
  const zip = new Uint8Array([0x50, 0x4b, 3, 4, 1, 2]);
  let url = '';
  const blob = await downloadPocketQuery(KEY, 'abc12345ff', { online: true, fetchImpl: async (u) => { url = u; return answer(zip, 200, 'application/zip'); } });
  assert.equal(url, `${API_BASE}/pq/abc12345ff`);
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [...zip]);
  await assert.rejects(downloadPocketQuery(KEY, '../x', { online: true, fetchImpl: async () => answer(zip) }), { code: 'not_found' });
  const gone = await downloadPocketQuery(KEY, 'abc12345ff', { online: true, fetchImpl: async () => answer({ error: 'link_only' }, 404) }).catch((e) => e);
  assert.equal(gone.code, 'link_only');

  const pic = await fetchListingPicture(KEY, 'https://img.example.org/a b.jpg', {
    online: true,
    fetchImpl: async (u) => { url = u; return answer(new Uint8Array([0xff, 0xd8]), 200, 'image/jpeg'); },
  });
  assert.equal(url, `${API_BASE}/picture?url=${encodeURIComponent('https://img.example.org/a b.jpg')}`);
  assert.equal(pic.type, 'image/jpeg');
  await assert.rejects(fetchListingPicture(KEY, 'javascript:alert(1)', { online: true }), { code: 'bad_url' });
  await assert.rejects(fetchListingPicture(KEY, 'https://x.example/a', { online: true, fetchImpl: async () => answer('<html>', 200, 'text/html') }), { code: 'not_an_image' });
  await assert.rejects(fetchListingPicture(KEY, 'https://x.example/a', { online: true, fetchImpl: async () => answer({ error: 'too_large' }, 413) }), { code: 'too_large' });
  await assert.rejects(fetchListingPicture(KEY, 'https://x.example/a', { online: true, fetchImpl: async () => answer({ error: 'url_not_allowed' }, 400) }), { code: 'bad_url' });
});

test('pictures are kept per cache, at most 200 MB with the oldest removed first, gone with the imports, never in backups', async () => {
  await clearImported();
  const blob = (n) => new Blob([new Uint8Array(n)], { type: 'image/png' });
  await saveImported([{ summary: { code: 'GCP1', name: 'P', type: 'Mystery', lat: 59.8, lon: 17.6, waypoints: [] }, detail: { code: 'GCP1' } }]);
  await savePicture({ code: 'GCP1', url: 'https://x.example/1.png', name: '1', blob: blob(400) }, { maxBytes: 1000 });
  await new Promise((r) => setTimeout(r, 5));
  await savePicture({ code: 'GCP1', url: 'https://x.example/2.png', name: '2', blob: blob(400) }, { maxBytes: 1000 });
  await new Promise((r) => setTimeout(r, 5));
  await savePicture({ code: 'GCP2', url: 'https://x.example/3.png', name: '3', blob: blob(400) }, { maxBytes: 1000 });
  // 1200 bytes > 1000: the oldest picture went.
  assert.equal(await getPicture('GCP1', 'https://x.example/1.png'), null);
  const kept = await getPicture('GCP1', 'https://x.example/2.png');
  assert.equal(kept.size, 400);
  assert.equal(kept.type, 'image/png');
  assert.deepEqual((await listPictures('GCP1')).map((p) => p.name), ['2']);
  const backup = await exportBackup();
  assert.ok(!backup.includes('x.example'), 'pictures are not in backups');
  await clearImported();
  assert.deepEqual(await listPictures('GCP1'), []);
  assert.deepEqual(await listPictures('GCP2'), []);
});

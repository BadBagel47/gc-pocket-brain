// Unit tests for the app's side of the e-mail Worker (F-020, F-038): API calls and errors in
// plain words, only exact geocaching.com download links, and the pictures kept on the device
// (store, in-memory fallback in Node).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listPocketQueries, fetchListingPicture, apiErrorText, ApiError, API_BASE, ERROR_TEXT, pqDownloadLink, timeoutSignal,
} from '../../js/lib/pqapi.js';
import { savePicture, getPicture, listPictures, clearImported, saveImported, exportBackup } from '../../js/lib/store.js';

const KEY = 'test-key-0123456789abcdefghijklmnopqrstuv';
const answer = (body, status = 200, type = 'application/json') => new Response(typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body), { status, headers: { 'Content-Type': type } });

const G1 = '0f5a2b3c-1d2e-4f60-8a9b-0c1d2e3f4a5b';
const G2 = 'a1b2c3d4-0000-4000-8000-000000000000';
const link = (g) => `https://www.geocaching.com/pocket/downloadpq.ashx?g=${g}`;

test('the list call sends the key and keeps only exact geocaching.com download links', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return answer({ items: [
      { id: G1, name: 'Uppsala', received: '2026-12-10T08:00:00.000Z', link: link(G1) },
      { id: G2, name: 'Big\u0000one', received: '2026-12-12T08:00:00.000Z', link: link(G2) },
      // Forged or broken entries: never shown.
      { id: G1.replace('0f', 'ff'), name: 'Fake sign-in', link: 'https://evil.example/signin' },
      { id: G1.replace('0f', 'fe'), name: 'Wrong host', link: `https://www.geocaching.com.evil.example/pocket/downloadpq.ashx?g=${G1.replace('0f', 'fe')}` },
      { id: G1.replace('0f', 'fd'), name: 'Other GUID', link: link(G2) },
      { id: G1.replace('0f', 'fc'), name: 'Extra', link: `${link(G1.replace('0f', 'fc'))}&next=https://evil.example` },
      { id: G1.replace('0f', 'fb'), name: 'No link' },
      { id: 'javascript:alert(1)', name: 'x', link: 'javascript:alert(1)' },
      { id: G1.toUpperCase(), name: 'Upper', link: link(G1.toUpperCase()) },
      { id: '../evil', name: 'x', link: link('../evil') },
    ] });
  };
  const items = await listPocketQueries(` ${KEY} `, { fetchImpl, online: true });
  assert.equal(seen.url, `${API_BASE}/pq`);
  assert.equal(seen.init.headers.Authorization, `Bearer ${KEY}`, 'the key is trimmed');
  assert.equal(seen.init.credentials, 'omit');
  assert.ok(seen.init.signal, 'every call has a time limit');
  assert.deepEqual(items.map((i) => [i.id, i.name, i.link]), [[G2, 'Big one', link(G2)], [G1, 'Uppsala', link(G1)]]);
  assert.equal(pqDownloadLink(G1), link(G1));
  assert.equal(pqDownloadLink('x'), '');
});

test('the time limit works without AbortSignal.timeout (iOS before 16)', async () => {
  const orig = AbortSignal.timeout;
  try {
    AbortSignal.timeout = undefined;
    const limit = timeoutSignal(20);
    assert.equal(limit.timedOut(), false);
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(limit.signal.aborted && limit.timedOut());
    // A fetch that never answers ends as "timeout".
    const e = await listPocketQueries(KEY, {
      online: true, timeout: 20,
      fetchImpl: (u, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    }).catch((x) => x);
    assert.equal(e.code, 'timeout');
    const quick = timeoutSignal(10);
    quick.clear();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(quick.signal.aborted, false, 'cleared when the answer came');
  } finally {
    AbortSignal.timeout = orig;
  }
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

test('fetch a picture through the Worker', async () => {
  let url = '';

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

test('at most 30 pictures are kept per cache, the oldest of that cache removed first', async () => {
  await clearImported();
  const blob = new Blob([new Uint8Array(10)], { type: 'image/png' });
  for (let i = 0; i < 33; i += 1) {
    await savePicture({ code: 'GCP3', url: `https://x.example/${i}.png`, name: String(i), blob });
    await new Promise((r) => setTimeout(r, 2));
  }
  await savePicture({ code: 'GCP4', url: 'https://x.example/other.png', name: 'other', blob });
  const kept = (await listPictures('GCP3')).map((p) => Number(p.name)).sort((a, b) => a - b);
  assert.equal(kept.length, 30);
  assert.deepEqual(kept.slice(0, 2), [3, 4], 'the three oldest went');
  assert.equal((await listPictures('GCP4')).length, 1, 'other caches are not touched');
  await savePicture({ code: 'GCP5', url: 'https://x.example/a.png', name: 'a', blob }, { maxPerCache: 1 });
  await savePicture({ code: 'GCP5', url: 'https://x.example/b.png', name: 'b', blob }, { maxPerCache: 1 });
  assert.deepEqual((await listPictures('GCP5')).map((p) => p.name), ['b']);
  await clearImported();
});

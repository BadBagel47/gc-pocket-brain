// Unit tests for the e-mail Worker (F-020) and its picture fetch (F-038), with the mail
// message, KV and the outgoing fetch mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  parseAuthResults, dkimPassForGeocaching, isGeocachingDomain, classifyGeocachingMail, decodeEncodedWords,
  parseParams, pqName, zipNames, mimeParts, decodeBase64,
} from '../../worker/src/mail.js';
import {
  handleEmail, handleFetch, keyMatches, checkPictureUrl, fetchPicture, firstOfJoined, PQ_TTL, ALLOWED_ORIGIN, PICTURE_MAX,
} from '../../worker/src/index.js';
import worker from '../../worker/src/index.js';

// ---------- Helpers ----------

/** A small zip (stored, one or more files) built by hand. */
function makeZip(files) {
  const enc = new TextEncoder();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of files) {
    const nameB = enc.encode(name);
    const data = deflateRawSync(enc.encode(text));
    const local = new Uint8Array(30 + nameB.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, 8, true);
    lv.setUint32(18, data.length, true); lv.setUint32(22, text.length, true);
    lv.setUint16(26, nameB.length, true);
    local.set(nameB, 30); local.set(data, 30 + nameB.length);
    const central = new Uint8Array(46 + nameB.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 8, true);
    cv.setUint32(20, data.length, true); cv.setUint32(24, text.length, true);
    cv.setUint16(28, nameB.length, true); cv.setUint32(42, offset, true);
    central.set(nameB, 46);
    locals.push(local); centrals.push(central);
    offset += local.length;
  }
  const cdSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  const all = [...locals, ...centrals, end];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of all) { out.set(a, at); at += a.length; }
  return out;
}

const b64 = (bytes) => Buffer.from(bytes).toString('base64').replace(/.{76}/g, '$&\r\n');
const PQ_ZIP = makeZip([['12345_Uppsala.gpx', '<gpx></gpx>'], ['12345_Uppsala-wpts.gpx', '<gpx></gpx>']]);

function mail({ auth = 'mx.cloudflare.net; dkim=pass header.d=geocaching.com header.s=s1; spf=pass', extraTop = '', subject = '[GEO] Pocket Query: Uppsala', zip = PQ_ZIP, text = 'Your Pocket Query is attached.', zipName = '12345.zip' } = {}) {
  const lines = [
    ...(extraTop ? [extraTop] : []),
    ...(auth === null ? [] : [`Authentication-Results: ${auth}`]),
    'From: "Geocaching" <noreply@geocaching.com>',
    'To: pocketbrain-pq@trythis.one',
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="==b1=="',
    '',
    'preamble',
    '--==b1==',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    text,
  ];
  if (zip) {
    lines.push('--==b1==', `Content-Type: application/zip; name="${zipName}"`, `Content-Disposition: attachment; filename="${zipName}"`,
      'Content-Transfer-Encoding: base64', '', b64(zip));
  }
  lines.push('--==b1==--', 'epilogue', '');
  return lines.join('\r\n');
}

function message(raw, extra = {}) {
  const bytes = typeof raw === 'string' ? Buffer.from(raw, 'latin1') : raw;
  const forwarded = [];
  const rejected = [];
  return {
    from: 'noreply@geocaching.com',
    to: 'pocketbrain-pq@trythis.one',
    rawSize: bytes.length,
    raw: new ReadableStream({ start(c) { c.enqueue(new Uint8Array(bytes)); c.close(); } }),
    headers: new Headers(extra.headers || {}),
    forward: extra.forward || (async (to) => { forwarded.push(to); }),
    setReject: (r) => { rejected.push(r); },
    forwarded,
    rejected,
  };
}

function kv() {
  const data = new Map();
  return {
    data,
    async put(key, value, opts) { data.set(key, { value: typeof value === 'string' ? value : new Uint8Array(value), ...opts }); },
    async list({ prefix }) {
      return { keys: [...data].filter(([k]) => k.startsWith(prefix)).map(([name, v]) => ({ name, metadata: v.metadata, expiration: 1800000000 })), list_complete: true };
    },
    async getWithMetadata(key) {
      const v = data.get(key);
      if (!v) return { value: null, metadata: null };
      return { value: typeof v.value === 'string' ? new TextEncoder().encode(v.value).buffer : v.value.buffer, metadata: v.metadata };
    },
  };
}

const KEY = 'k'.repeat(20) + 'A1b2C3d4E5f6G7h8I9j0K1l2'; // 44 characters, made up for the tests
const env = (extra = {}) => ({ PQ: kv(), API_KEY: KEY, FORWARD_TO: 'owner@example.org', AUTHSERV_ID: 'mx.cloudflare.net', ...extra });
const req = (path, { origin = ALLOWED_ORIGIN, auth = `Bearer ${KEY}`, method = 'GET' } = {}) => new Request(`https://pocketbrain-api.trythis.one${path}`, {
  method, headers: { ...(origin ? { Origin: origin } : {}), ...(auth ? { Authorization: auth } : {}) },
});

// ---------- DKIM ----------

test('the DKIM domain must be geocaching.com or a subdomain of it, exactly', () => {
  assert.ok(isGeocachingDomain('geocaching.com'));
  assert.ok(isGeocachingDomain('GeoCaching.COM'));
  assert.ok(isGeocachingDomain('mail.geocaching.com'));
  assert.ok(isGeocachingDomain('a.b.geocaching.com.'));
  for (const bad of ['evilgeocaching.com', 'geocaching.com.evil.example', 'geocaching.co', 'xgeocaching.com', '', '.geocaching.com.evil', 'geocaching.com/x', 'geocaching.com;']) {
    assert.ok(!isGeocachingDomain(bad), bad);
  }
});

test('Authentication-Results is parsed properly, not by a text search', () => {
  const ok = parseAuthResults('mx.cloudflare.net;\r\n dkim=pass (2048-bit key; unprotected) header.d=geocaching.com header.i=@geocaching.com header.s=s1 header.b="AbC;D=";\r\n spf=pass smtp.mailfrom=bounce.geocaching.com; dmarc=pass header.from=geocaching.com');
  assert.equal(ok.authservId, 'mx.cloudflare.net');
  assert.deepEqual(ok.results.map((r) => r.method), ['dkim', 'spf', 'dmarc']);
  assert.equal(ok.results[0].props['header.d'], 'geocaching.com');
  assert.ok(dkimPassForGeocaching(ok));
  assert.ok(dkimPassForGeocaching(parseAuthResults('mx.cloudflare.net; dkim=pass header.d=mail.geocaching.com')));

  const no = (v) => assert.ok(!dkimPassForGeocaching(parseAuthResults(v)), v);
  no('mx.cloudflare.net; dkim=pass header.d=evilgeocaching.com');
  no('mx.cloudflare.net; dkim=pass header.d=geocaching.com.evil.example');
  no('mx.cloudflare.net; dkim=fail header.d=geocaching.com');
  no('mx.cloudflare.net; dkim=neutral (header.d=geocaching.com) header.d=evil.example');
  no('mx.cloudflare.net; dkim=pass header.d=evil.example (header.d=geocaching.com)');
  no('mx.cloudflare.net; dkim=pass header.d=evil.example; spf=pass smtp.mailfrom=geocaching.com');
  no('mx.cloudflare.net; dkim=pass header.d="evil.example" reason="header.d=geocaching.com"');
  no('mx.cloudflare.net; spf=pass header.d=geocaching.com');
  no('mx.cloudflare.net; none');
  no('');
});

test('a joined header value keeps only the first header', () => {
  assert.equal(firstOfJoined('a; dkim=fail (x, y) header.d=geocaching.com, b; dkim=pass header.d=geocaching.com'), 'a; dkim=fail (x, y) header.d=geocaching.com');
});

// ---------- MIME and zip ----------

test('MIME parts, encoded words, RFC 2231 names and the zip directory', () => {
  assert.equal(decodeEncodedWords('=?utf-8?Q?Pocket_Query:_G=C3=A4vle?= =?utf-8?B?IG5vcnI=?='), 'Pocket Query: Gävle norr');
  assert.equal(parseParams("attachment; filename*=utf-8''G%C3%A4vle.zip").params.filename, 'Gävle.zip');
  assert.equal(parseParams('attachment; filename*0="ab"; filename*1="c.zip"').params.filename, 'abc.zip');
  assert.equal(pqName('[GEO] Pocket Query: Uppsala <b>'), 'Uppsala b');
  assert.equal(pqName('Hello', '987.zip'), '987');
  assert.deepEqual(zipNames(PQ_ZIP), ['12345_Uppsala.gpx', '12345_Uppsala-wpts.gpx']);
  assert.equal(zipNames(new Uint8Array([1, 2, 3])), null);
  const parts = mimeParts(mail());
  assert.deepEqual(parts.map((p) => p.type), ['text/plain', 'application/zip']);
  assert.deepEqual([...parts[1].bytes()], [...PQ_ZIP]);
  assert.deepEqual([...decodeBase64('SGVq\r\nIQ==')], [...Buffer.from('Hej!')]);
});

test('a Pocket Query is a zip with GPX inside; without a zip it is link-only; else other mail', () => {
  const pq = classifyGeocachingMail(mail(), '[GEO] Pocket Query: Uppsala');
  assert.equal(pq.kind, 'zip');
  assert.equal(pq.name, 'Uppsala');
  const notGpx = makeZip([['readme.txt', 'hi']]);
  assert.equal(classifyGeocachingMail(mail({ zip: notGpx, subject: 'Hello' }), 'Hello').kind, 'other');
  const link = mail({ zip: null, text: 'Your query is too large. Download it from https://www.geocaching.com/pocket/' });
  assert.deepEqual(classifyGeocachingMail(link, '[GEO] Pocket Query: Big one'), { kind: 'link', name: 'Big one' });
  const confirm = mail({ zip: null, subject: 'Please confirm your e-mail address', text: 'Click to confirm: https://www.geocaching.com/account/confirm' });
  assert.equal(classifyGeocachingMail(confirm, 'Please confirm your e-mail address').kind, 'other');
});

// ---------- email() ----------

test('a DKIM-verified Pocket Query is kept in KV for 7 days with metadata only', async () => {
  const e = env();
  const m = message(mail());
  assert.deepEqual(await handleEmail(m, e), { outcome: 'kept', reason: 'zip' });
  const [[key, stored]] = [...e.PQ.data];
  assert.match(key, /^pq:[a-z0-9]{8,40}$/);
  assert.equal(stored.expirationTtl, PQ_TTL);
  assert.equal(PQ_TTL, 604800);
  assert.deepEqual([...stored.value], [...PQ_ZIP]);
  assert.deepEqual(Object.keys(stored.metadata).sort(), ['kind', 'name', 'received', 'size']);
  assert.equal(stored.metadata.name, 'Uppsala');
  assert.equal(stored.metadata.size, PQ_ZIP.length);
  assert.deepEqual(m.forwarded, []);
  assert.deepEqual(m.rejected, []);
});

test('a Pocket Query that came only as a link gets a small record without the link', async () => {
  const e = env();
  const m = message(mail({ zip: null, text: 'Too large to attach. Download: https://www.geocaching.com/pocket/downloadpq.ashx?g=secret' }));
  assert.deepEqual(await handleEmail(m, e), { outcome: 'kept', reason: 'link' });
  const [[, stored]] = [...e.PQ.data];
  assert.equal(stored.metadata.kind, 'link');
  assert.ok(!JSON.stringify(stored).includes('downloadpq'), 'the link is not stored');
});

test('other geocaching.com mail is forwarded to the owner', async () => {
  const e = env();
  const m = message(mail({ zip: null, subject: 'Confirm your address', text: 'Click here' }));
  assert.deepEqual(await handleEmail(m, e), { outcome: 'forwarded' });
  assert.deepEqual(m.forwarded, ['owner@example.org']);
  assert.equal(e.PQ.data.size, 0);
  // Subdomains count too.
  const m2 = message(mail({ auth: 'mx.cloudflare.net; dkim=pass header.d=news.geocaching.com', zip: null, subject: 'News' }));
  assert.equal((await handleEmail(m2, e)).outcome, 'forwarded');
});

test('everything else is dropped silently: no reject, no forward, nothing stored', async () => {
  const cases = [
    mail({ auth: 'mx.cloudflare.net; dkim=pass header.d=evilgeocaching.com' }),
    mail({ auth: 'mx.cloudflare.net; dkim=fail header.d=geocaching.com' }),
    mail({ auth: 'mx.cloudflare.net; dkim=pass header.d=geocaching.com.evil.example' }),
    mail({ auth: null }),
    mail({ auth: 'evil.example; dkim=pass header.d=geocaching.com' }), // not the receiving server
    // The sender's own header below the receiving server's one does not count.
    mail({ auth: 'mx.cloudflare.net; dkim=fail header.d=geocaching.com', extraTop: '' }).replace('From:', 'Authentication-Results: mx.cloudflare.net; dkim=pass header.d=geocaching.com\r\nFrom:'),
  ];
  for (const raw of cases) {
    const e = env();
    const m = message(raw);
    assert.equal((await handleEmail(m, e)).outcome, 'dropped');
    assert.deepEqual(m.forwarded, []);
    assert.deepEqual(m.rejected, []);
    assert.equal(e.PQ.data.size, 0);
  }
  // No forwarding address configured, or forwarding fails: dropped, never thrown.
  const m = message(mail({ zip: null, subject: 'Hi' }));
  assert.equal((await handleEmail(m, env({ FORWARD_TO: '' }))).outcome, 'dropped');
  const m2 = message(mail({ zip: null, subject: 'Hi' }), { forward: async () => { throw new Error('unverified'); } });
  assert.deepEqual(await handleEmail(m2, env()), { outcome: 'dropped', reason: 'forward_failed' });
});

test('the email handler logs the outcome only, never sender or subject', async () => {
  const logs = [];
  const orig = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    await worker.email(message(mail({ subject: '[GEO] Pocket Query: Secret place' })), env());
    await worker.email(message(mail({ auth: 'mx.cloudflare.net; dkim=pass header.d=spam.example' })), env());
  } finally {
    console.log = orig;
  }
  assert.equal(logs.length, 2);
  assert.match(logs[0], /"mail":"kept"/);
  assert.match(logs[1], /"mail":"dropped"/);
  for (const l of logs) assert.ok(!/geocaching|Secret|Pocket Query|owner@|spam\.example|trythis/i.test(l), l);
});

// ---------- fetch(): CORS and the key ----------

test('the key is compared in constant time and must be exact', async () => {
  assert.ok(await keyMatches(`Bearer ${KEY}`, KEY));
  assert.ok(!(await keyMatches(`Bearer ${KEY}x`, KEY)));
  assert.ok(!(await keyMatches(`Bearer ${KEY.slice(0, -1)}`, KEY)));
  assert.ok(!(await keyMatches(KEY, KEY)));
  assert.ok(!(await keyMatches('', KEY)));
  assert.ok(!(await keyMatches('Bearer ', '')));
});

test('CORS only for the app, preflight allowed, every request needs the key', async () => {
  const e = env();
  let r = await handleFetch(req('/pq', { origin: 'https://evil.example' }), e);
  assert.equal(r.status, 403);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
  r = await handleFetch(req('/pq', { origin: null }), e);
  assert.equal(r.status, 403);
  r = await handleFetch(req('/pq', { method: 'OPTIONS', auth: null }), e);
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
  assert.match(r.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  r = await handleFetch(req('/pq', { auth: null }), e);
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN, 'errors carry CORS so the app can read them');
  assert.deepEqual(await r.json(), { error: 'unauthorized' });
  r = await handleFetch(req('/pq', { auth: 'Bearer wrong-key-wrong-key-wrong-key-wrong' }), e);
  assert.equal(r.status, 401);
  r = await handleFetch(req('/pq', { method: 'POST' }), e);
  assert.equal(r.status, 405);
  // A missing or too short key on the server lets nobody in.
  r = await handleFetch(req('/pq', { auth: 'Bearer short' }), env({ API_KEY: 'short' }));
  assert.equal(r.status, 500);
  r = await handleFetch(req('/pq', { auth: 'Bearer undefined' }), env({ API_KEY: undefined }));
  assert.equal(r.status, 500);
  r = await handleFetch(req('/nothing'), e);
  assert.equal(r.status, 404);
});

test('list stored Pocket Queries and download one zip', async () => {
  const e = env();
  await handleEmail(message(mail()), e);
  await handleEmail(message(mail({ zip: null, subject: '[GEO] Pocket Query: Huge', text: 'https://www.geocaching.com/pocket/' })), e);
  let r = await handleFetch(req('/pq'), e);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  const { items } = await r.json();
  assert.equal(items.length, 2);
  const zip = items.find((i) => i.kind === 'zip');
  const link = items.find((i) => i.kind === 'link');
  assert.equal(zip.name, 'Uppsala');
  assert.equal(link.name, 'Huge');
  r = await handleFetch(req(`/pq/${zip.id}`), e);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Content-Type'), 'application/zip');
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [...PQ_ZIP]);
  r = await handleFetch(req(`/pq/${link.id}`), e);
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'link_only' });
  r = await handleFetch(req('/pq/zzzzzzzzzz'), e);
  assert.deepEqual([r.status, (await r.json()).error], [404, 'not_found']);
  r = await handleFetch(req('/pq/..%2F..'), e);
  assert.equal(r.status, 400);
});

// ---------- Pictures ----------

test('picture addresses: only public http(s), no private or local hosts', () => {
  for (const ok of ['https://img.geocaching.com/cache/large/abc.jpg', 'http://example.org/a.png?x=1', 'https://8.8.8.8/a.png']) {
    assert.ok(checkPictureUrl(ok).url, ok);
  }
  for (const bad of ['ftp://example.org/a.jpg', 'file:///etc/passwd', 'javascript:alert(1)', 'data:image/png;base64,AAAA',
    'http://localhost/a.png', 'http://127.0.0.1/a.png', 'http://2130706433/a.png', 'http://0x7f.1/a.png', 'http://10.1.2.3/',
    'http://192.168.1.1/', 'http://172.20.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://100.64.0.1/',
    'http://[::1]/a.png', 'http://[fd00::1]/', 'http://intranet/a.png', 'http://printer.local/a.png', 'http://x.internal/',
    'https://user:pw@example.org/a.png', 'https://example.org:8443/a.png', 'http://0.0.0.0/', '', 'not a url']) {
    assert.ok(checkPictureUrl(bad).error, bad);
  }
});

const imageResponse = (bytes, type = 'image/jpeg', extra = {}) => new Response(bytes, { status: 200, headers: { 'Content-Type': type, ...extra } });

test('a picture is fetched with the key, only as an image, at most 5 MB, no redirects to private addresses', async () => {
  const e = env();
  const calls = [];
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const fake = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/ok.jpg')) return imageResponse(jpeg);
    if (url.endsWith('/page.html')) return new Response('<html>', { headers: { 'Content-Type': 'text/html' } });
    if (url.endsWith('/big.jpg')) return imageResponse(new Uint8Array(PICTURE_MAX + 1));
    if (url.endsWith('/biglen.jpg')) return imageResponse(jpeg, 'image/jpeg', { 'Content-Length': String(PICTURE_MAX + 10) });
    if (url.endsWith('/to-private')) return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/latest' } });
    if (url.endsWith('/to-ok')) return new Response(null, { status: 301, headers: { Location: '/ok.jpg' } });
    if (url.endsWith('/loop')) return new Response(null, { status: 302, headers: { Location: '/loop' } });
    if (url.endsWith('/gone.jpg')) return new Response('no', { status: 404 });
    if (url.endsWith('/down.jpg')) throw new TypeError('network');
    throw new Error(`unexpected ${url}`);
  };
  const pic = (u, opts) => handleFetch(req(`/picture?url=${encodeURIComponent(u)}`, opts), e, fake);

  let r = await pic('https://pics.example.org/ok.jpg', { auth: null });
  assert.equal(r.status, 401);
  assert.equal(calls.length, 0, 'never fetched without the key: not an open proxy');

  r = await pic('https://pics.example.org/ok.jpg');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [...jpeg]);
  assert.equal(calls[0].init.redirect, 'manual');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.ok(!JSON.stringify(calls[0].init.headers).includes(KEY), 'the key is not passed on');

  const err = async (u, status, code) => {
    const res = await pic(u);
    assert.equal(res.status, status, u);
    assert.equal((await res.json()).error, code, u);
  };
  await err('https://pics.example.org/page.html', 415, 'not_an_image');
  await err('https://pics.example.org/big.jpg', 413, 'too_large');
  await err('https://pics.example.org/biglen.jpg', 413, 'too_large');
  await err('https://pics.example.org/to-private', 400, 'url_not_allowed');
  await err('https://pics.example.org/loop', 502, 'too_many_redirects');
  await err('https://pics.example.org/gone.jpg', 502, 'upstream_status');
  await err('https://pics.example.org/down.jpg', 502, 'upstream_unreachable');
  await err('http://127.0.0.1/a.jpg', 400, 'url_not_allowed');
  await err('ftp://pics.example.org/a.jpg', 400, 'bad_url');
  r = await pic('https://pics.example.org/to-ok');
  assert.equal(r.status, 200, 'a redirect to a public address is followed');
});

test('a slow picture server times out', async () => {
  const slow = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });
  const r = await fetchPicture('https://slow.example.org/a.jpg', slow, { timeout: 30 });
  assert.equal(r.error, 'timeout');
});

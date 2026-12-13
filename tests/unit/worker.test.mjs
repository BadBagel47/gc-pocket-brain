// Unit tests for the e-mail Worker (F-020) and its picture fetch (F-038), with the mail
// message, KV and the outgoing fetch mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAuthResults, stripComments, dkimPassForGeocaching, isGeocachingDomain, classifyGeocachingMail, decodeEncodedWords,
  pqName, pqLinkGuid, pqLinksIn, pqDownloadLink, addressesOf, addressedToUs, parseHeaders, textParts,
} from '../../worker/src/mail.js';
import {
  handleEmail, handleFetch, keyMatches, checkPictureUrl, fetchPicture, firstOfJoined, PQ_TTL, ALLOWED_ORIGIN, PICTURE_MAX,
  MAX_ENTRIES, FORWARD_LIMIT, READ_MAX,
} from '../../worker/src/index.js';
import worker from '../../worker/src/index.js';

// ---------- Helpers ----------

const GUID = '0f5a2b3c-1d2e-4f60-8a9b-0c1d2e3f4a5b';
const LINK = `https://www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}&src=mail`;
const qp = (s) => s.replace(/=/g, '=3D');

/** A Pocket Query notice as geocaching.com sends it: a text and an HTML part with the link. */
function mail({
  auth = 'mx.cloudflare.net; dkim=pass header.d=geocaching.com header.s=s1; spf=pass smtp.mailfrom=bounce.geocaching.com',
  to = 'pocketbrain-pq@trythis.one', subject = '[GEO] Pocket Query: Uppsala', link = LINK, extraTop = '', extraHeaders = [],
  text = null, html = null,
} = {}) {
  const plain = text ?? `Your Pocket Query "Uppsala" has been generated.\r\nDownload it here: ${link}\r\n`;
  const rich = html ?? `<p>Your Pocket Query has been generated. <a href="${link.replace(/&/g, '&amp;')}">Download</a></p>`;
  return [
    ...(extraTop ? [extraTop] : []),
    ...(auth === null ? [] : [`Authentication-Results: ${auth}`]),
    'From: "Geocaching" <noreply@geocaching.com>',
    ...(to === null ? [] : [`To: ${to}`]),
    ...extraHeaders,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="==b1=="',
    '',
    '--==b1==',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    qp(plain),
    '--==b1==',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    qp(rich),
    '--==b1==--',
    '',
  ].join('\r\n');
}

function message(raw, extra = {}) {
  const bytes = typeof raw === 'string' ? Buffer.from(raw, 'latin1') : raw;
  const forwarded = [];
  const rejected = [];
  return {
    from: 'noreply@geocaching.com',
    to: extra.to ?? 'pocketbrain-pq@trythis.one',
    rawSize: extra.rawSize ?? bytes.length,
    raw: extra.raw || new ReadableStream({ start(c) { c.enqueue(new Uint8Array(bytes)); c.close(); } }),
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
    async get(key) { return data.get(key)?.value ?? null; },
    async put(key, value, opts = {}) { data.set(key, { value, ...opts }); },
    async delete(key) { data.delete(key); },
    async list({ prefix }) {
      return { keys: [...data].filter(([k]) => k.startsWith(prefix)).map(([name, v]) => ({ name, metadata: v.metadata, expiration: 1800000000 })), list_complete: true };
    },
    async getWithMetadata(key) {
      const v = data.get(key);
      return v ? { value: v.value, metadata: v.metadata ?? null } : { value: null, metadata: null };
    },
  };
}

const KEY = 'k'.repeat(20) + 'A1b2C3d4E5f6G7h8I9j0K1l2'; // 44 characters, made up for the tests
const env = (extra = {}) => ({ PQ: kv(), API_KEY: KEY, FORWARD_TO: 'owner@example.org', AUTHSERV_ID: 'mx.cloudflare.net', ...extra });
const req = (path, { origin = ALLOWED_ORIGIN, auth = `Bearer ${KEY}`, method = 'GET' } = {}) => new Request(`https://pocketbrain-api.trythis.one${path}`, {
  method, headers: { ...(origin ? { Origin: origin } : {}), ...(auth ? { Authorization: auth } : {}) },
});
const notices = (e) => [...e.PQ.data.keys()].filter((k) => k.startsWith('pq:'));

// ---------- Authentication-Results ----------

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
  const ok = parseAuthResults('mx.cloudflare.net;\r\n dkim=pass (2048-bit key; unprotected) header.d=geocaching.com header.i=@geocaching.com header.s=s1 header.b="AbC;D=";\r\n spf=pass (mx.cloudflare.net: domain of bounce@bounce.geocaching.com designates 1.2.3.4 as permitted sender) smtp.mailfrom=bounce.geocaching.com; dmarc=pass header.from=geocaching.com policy.dmarc=reject; arc=none');
  assert.equal(ok.authservId, 'mx.cloudflare.net');
  assert.deepEqual(ok.results.map((r) => r.method), ['dkim', 'spf', 'dmarc', 'arc']);
  assert.equal(ok.results[0].props['header.d'], 'geocaching.com');
  assert.ok(dkimPassForGeocaching(ok));
  assert.ok(dkimPassForGeocaching(parseAuthResults('mx.cloudflare.net; dkim=pass header.d=mail.geocaching.com')));
  // Nested comments are fine as long as they hold no quote mark or backslash.
  assert.ok(dkimPassForGeocaching(parseAuthResults('mx.cloudflare.net; dkim=pass (good (nested) sig) header.d=geocaching.com')));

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

// The review's attack: the sender's envelope address sits in the SPF comment and uses a
// quoted-pair (or a bare bracket) to end the comment early for a naive parser.
const FORGED_ESCAPED = 'mx.cloudflare.net; dkim=none; spf=fail (mx.cloudflare.net: domain of "x\\); dkim=pass header.d=geocaching.com; y=\\("@evil.example does not designate 1.2.3.4 as permitted sender) smtp.mailfrom="x\\); dkim=pass header.d=geocaching.com; y=\\("@evil.example';
const FORGED_BARE = 'mx.cloudflare.net; dkim=none; spf=fail (mx.cloudflare.net: domain of "x); dkim=pass header.d=geocaching.com; y=("@evil.example does not designate 1.2.3.4 as permitted sender) smtp.mailfrom="x); dkim=pass header.d=geocaching.com; y=("@evil.example';

test('comments are read as RFC 5322 says and anything doubtful fails closed', () => {
  assert.equal(parseAuthResults(FORGED_ESCAPED), null, 'quoted-pair \\) inside a comment');
  assert.equal(parseAuthResults(FORGED_BARE), null, 'a quote mark inside a comment');
  assert.ok(!dkimPassForGeocaching(parseAuthResults(FORGED_ESCAPED)));
  assert.ok(!dkimPassForGeocaching(parseAuthResults(FORGED_BARE)));
  assert.equal(stripComments('a (b (c) d) e'), 'a   e');
  for (const bad of ['a (b \\) c) d', 'a (b " c) d', 'a (b c', 'a b) c', 'a "b c', 'a \\ b', `a ${'('.repeat(9)}x${')'.repeat(9)}`]) {
    assert.equal(stripComments(bad), null, bad);
  }
  // Inside a quoted string a backslash is a quoted-pair and brackets are plain text.
  assert.equal(stripComments('a "b\\"(c)" d'), 'a "b\\"(c)" d');
  // A property given twice, or a word that is not name=value: not trusted.
  assert.equal(parseAuthResults('mx.cloudflare.net; dkim=pass header.d=evil.example header.d=geocaching.com'), null);
  assert.equal(parseAuthResults('mx.cloudflare.net; dkim=pass header.d=geocaching.com stray'), null);
});

test('a forged Authentication-Results with a comment trick is dropped', async () => {
  for (const auth of [FORGED_ESCAPED, FORGED_BARE]) {
    const e = env();
    const m = message(mail({ auth }));
    assert.deepEqual(await handleEmail(m, e), { outcome: 'dropped', reason: 'ambiguous' });
    assert.equal(e.PQ.data.size, 0);
    assert.deepEqual(m.forwarded, []);
  }
});

test('a joined header value keeps only the first header', () => {
  assert.equal(firstOfJoined('a; dkim=fail (x, y) header.d=geocaching.com, b; dkim=pass header.d=geocaching.com'), 'a; dkim=fail (x, y) header.d=geocaching.com');
});

// ---------- The download link ----------

test('only the exact geocaching.com download link with a GUID is accepted, and it is rebuilt', () => {
  assert.equal(pqLinkGuid(LINK), GUID);
  assert.equal(pqLinkGuid(`https://www.geocaching.com/pocket/downloadpq.ashx?g=${GUID.toUpperCase()}`), GUID);
  assert.equal(pqLinkGuid(`https://WWW.Geocaching.com/pocket/downloadpq.ashx?src=mail&g=${GUID}`), GUID);
  assert.equal(pqDownloadLink(GUID), `https://www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}`);
  for (const bad of [
    `http://www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}`,
    `https://geocaching.com/pocket/downloadpq.ashx?g=${GUID}`,
    `https://www.geocaching.com.evil.example/pocket/downloadpq.ashx?g=${GUID}`,
    `https://evil.example/www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}`,
    `https://user@www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}`,
    `https://www.geocaching.com@evil.example/pocket/downloadpq.ashx?g=${GUID}`,
    `https://www.geocaching.com:8443/pocket/downloadpq.ashx?g=${GUID}`,
    `https://www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}#x`,
    `https://www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}&g=${GUID}`,
    `https://www.geocaching.com/pocket/../account/signin?g=${GUID}`,
    `https://www.geocaching.com/pocket/downloadpq.ashx/x?g=${GUID}`,
    `https://www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}&returnUrl=https%3A%2F%2Fevil.example`,
    `https://www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}&next=https://evil.example`,
    'https://www.geocaching.com/pocket/downloadpq.ashx?g=not-a-guid',
    'https://www.geocaching.com/pocket/downloadpq.ashx?g=0f5a2b3c1d2e4f608a9b0c1d2e3f4a5b',
    'https://www.geocaching.com/pocket/downloadpq.ashx',
    `https://www.geocaching.com/pocket/downloadpq.ashx?x=1`,
    `javascript:alert(1)//https://www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}`,
    '',
  ]) {
    assert.equal(pqLinkGuid(bad), null, bad);
  }
  // In text and HTML (with &amp;), ends of sentences trimmed; fakes are ignored.
  assert.deepEqual([...pqLinksIn(`Download: ${LINK}.`)], [GUID]);
  assert.deepEqual([...pqLinksIn(`<a href="${LINK.replace('&', '&amp;')}">x</a>`)], [GUID]);
  assert.deepEqual([...pqLinksIn(`https://evil.example/pocket/downloadpq.ashx?g=${GUID}`)], []);
});

test('a notice is recognised by its one link; two different links are not trusted', () => {
  assert.deepEqual(classifyGeocachingMail(mail(), '[GEO] Pocket Query: Uppsala'), { kind: 'notice', guid: GUID, name: 'Uppsala' });
  assert.equal(pqName('[GEO] Pocket Query: Uppsala <b>'), 'Uppsala b');
  assert.equal(pqName('Hello'), 'Pocket Query');
  assert.equal(decodeEncodedWords('=?utf-8?Q?Pocket_Query:_G=C3=A4vle?= =?utf-8?B?IG5vcnI=?='), 'Pocket Query: Gävle norr');
  assert.deepEqual(textParts(mail()).length, 2);
  const other = 'a1b2c3d4-0000-4000-8000-000000000000';
  const two = mail({ html: `<a href="https://www.geocaching.com/pocket/downloadpq.ashx?g=${other}">x</a>` });
  assert.deepEqual(classifyGeocachingMail(two, 'x'), { kind: 'ambiguous' });
  const fake = mail({ link: `https://evil.example/pocket/downloadpq.ashx?g=${GUID}` });
  assert.deepEqual(classifyGeocachingMail(fake, 'x'), { kind: 'other' });
  const confirm = mail({ subject: 'Please confirm your e-mail address', text: 'Click: https://www.geocaching.com/account/confirm', html: '<p>Confirm</p>' });
  assert.equal(classifyGeocachingMail(confirm, 'x').kind, 'other');
});

test('the To header must name the Pocket Query address and nobody else', () => {
  const ok = (v) => addressedToUs(parseHeaders(v));
  assert.ok(ok('To: pocketbrain-pq@trythis.one'));
  assert.ok(ok('To: "Pocket Brain" <PocketBrain-PQ@trythis.one>'));
  assert.ok(!ok('To: someone@example.org'));
  assert.ok(!ok('To: pocketbrain-pq@trythis.one, someone@example.org'));
  assert.ok(!ok('To: pocketbrain-pq@trythis.one\r\nTo: someone@example.org'));
  assert.ok(!ok('Delivered-To: pocketbrain-pq@trythis.one'));
  assert.ok(!ok('To: undisclosed:;'));
  assert.ok(!ok('To: "a (b" <x@y>'.replace('x@y', 'pocketbrain-pq@trythis.one') + ' (c \\) d)'));
  assert.deepEqual(addressesOf('"A, B" <a@b.c>, d@e.f'), ['a@b.c', 'd@e.f']);
  assert.equal(addressesOf('<a@b.c> <d@e.f>'), null);
});

// ---------- email() ----------

test('a DKIM-verified Pocket Query notice keeps the name, the date and the GUID for 7 days', async () => {
  const e = env();
  const m = message(mail());
  const now = Date.parse('2026-12-13T08:00:00Z');
  assert.deepEqual(await handleEmail(m, e, now), { outcome: 'kept', reason: 'notice' });
  const [[key, stored]] = [...e.PQ.data];
  assert.equal(key, `pq:${GUID}`);
  assert.equal(stored.expirationTtl, PQ_TTL);
  assert.equal(PQ_TTL, 604800);
  assert.deepEqual(stored.metadata, { name: 'Uppsala', received: '2026-12-13T08:00:00.000Z' });
  assert.equal(stored.value, '1', 'no file and no mail text is stored');
  assert.deepEqual(m.forwarded, []);
  assert.deepEqual(m.rejected, []);
});

test('the same link again is a duplicate; much later it moves the date; at most 20 are kept', async () => {
  const e = env();
  const t0 = Date.parse('2026-12-13T08:00:00Z');
  assert.equal((await handleEmail(message(mail()), e, t0)).reason, 'notice');
  assert.deepEqual(await handleEmail(message(mail()), e, t0 + 60000), { outcome: 'dropped', reason: 'duplicate' });
  assert.deepEqual(await handleEmail(message(mail()), e, t0 + 13 * 3600000), { outcome: 'kept', reason: 'refreshed' });
  assert.equal(notices(e).length, 1);
  assert.equal(e.PQ.data.get(`pq:${GUID}`).metadata.received, new Date(t0 + 13 * 3600000).toISOString());

  const f = env();
  for (let i = 0; i < 25; i += 1) {
    const g = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const link = `https://www.geocaching.com/pocket/downloadpq.ashx?g=${g}`;
    assert.equal((await handleEmail(message(mail({ link, subject: `[GEO] Pocket Query: PQ ${i}` })), f, t0 + i * 1000)).outcome, 'kept');
  }
  assert.equal(notices(f).length, MAX_ENTRIES);
  assert.ok(!f.PQ.data.has('pq:00000000-0000-4000-8000-000000000000'), 'the oldest went first');
  assert.ok(f.PQ.data.has('pq:00000000-0000-4000-8000-000000000024'), 'the newest is kept');
});

test('a mail over 1 MB is dropped unread; at most 256 KB of a mail is read', async () => {
  let pulled = false;
  const untouched = new ReadableStream({ pull() { pulled = true; } }, { highWaterMark: 0 });
  const e = env();
  assert.deepEqual(await handleEmail(message('', { rawSize: 1024 * 1024 + 1, raw: untouched }), e), { outcome: 'dropped', reason: 'too_large' });
  assert.equal(pulled, false);
  assert.deepEqual(await handleEmail(message('', { rawSize: Number.NaN, raw: untouched }), e), { outcome: 'dropped', reason: 'too_large' });

  // A mail whose link stands after the first 256 KB: only the start is read, so no notice.
  let read = 0;
  const big = Buffer.from(mail({ text: `${'x'.repeat(300 * 1024)}\r\n${LINK}`, html: '<p>x</p>' }), 'latin1');
  const chunked = new ReadableStream({
    pull(c) {
      if (read >= big.length) { c.close(); return; }
      const piece = big.subarray(read, read + 16384);
      read += piece.length;
      c.enqueue(new Uint8Array(piece));
    },
  }, { highWaterMark: 0 });
  const r = await handleEmail(message('', { rawSize: big.length, raw: chunked }), e);
  assert.ok(read <= READ_MAX + 16384, `read ${read} bytes`);
  assert.equal(r.outcome, 'forwarded', 'no link in the part that was read: other geocaching.com mail');
  assert.equal(notices(e).length, 0);
});

test('a real notice sent to someone else (replayed here) is dropped', async () => {
  for (const [raw, extra] of [
    [mail({ to: 'victim@example.org' }), {}],
    [mail({ to: 'pocketbrain-pq@trythis.one, victim@example.org' }), {}],
    [mail({ extraHeaders: ['To: victim@example.org'] }), {}],
    [mail({ to: null, extraHeaders: ['Delivered-To: pocketbrain-pq@trythis.one'] }), {}],
    [mail(), { to: 'other@trythis.one' }],
  ]) {
    const e = env();
    const m = message(raw, extra);
    assert.deepEqual(await handleEmail(m, e), { outcome: 'dropped', reason: 'recipient' });
    assert.equal(e.PQ.data.size, 0);
    assert.deepEqual(m.forwarded, []);
  }
});

test('other geocaching.com mail is forwarded to the owner, at most 5 per 24 hours', async () => {
  const e = env();
  const t0 = Date.parse('2026-12-13T08:00:00Z');
  const other = () => message(mail({ subject: 'Confirm your address', text: 'Click here', html: '<p>Click</p>' }));
  for (let i = 0; i < FORWARD_LIMIT; i += 1) {
    const m = other();
    assert.deepEqual(await handleEmail(m, e, t0 + i), { outcome: 'forwarded', reason: 'geocaching' });
    assert.deepEqual(m.forwarded, ['owner@example.org']);
  }
  const m = other();
  assert.deepEqual(await handleEmail(m, e, t0 + 1000), { outcome: 'dropped', reason: 'rate' });
  assert.deepEqual(m.forwarded, []);
  assert.equal((await handleEmail(other(), e, t0 + 24 * 3600000 + 1)).outcome, 'forwarded', 'a new window after 24 hours');
  assert.equal(notices(e).length, 0);
  // Subdomains count too.
  const f = env();
  const m2 = message(mail({ auth: 'mx.cloudflare.net; dkim=pass header.d=news.geocaching.com', subject: 'News', text: 'Hi', html: '<p>Hi</p>' }));
  assert.equal((await handleEmail(m2, f)).outcome, 'forwarded');
});

test('everything else is dropped silently: no reject, no forward, nothing stored', async () => {
  const cases = [
    [mail({ auth: 'mx.cloudflare.net; dkim=pass header.d=evilgeocaching.com' }), 'not_verified'],
    [mail({ auth: 'mx.cloudflare.net; dkim=fail header.d=geocaching.com' }), 'not_verified'],
    [mail({ auth: 'mx.cloudflare.net; dkim=pass header.d=geocaching.com.evil.example' }), 'not_verified'],
    [mail({ auth: null }), 'authserv'],
    [mail({ auth: 'evil.example; dkim=pass header.d=geocaching.com' }), 'authserv'], // not the receiving server
    // The sender's own header below the receiving server's one does not count.
    [mail({ auth: 'mx.cloudflare.net; dkim=fail header.d=geocaching.com', extraHeaders: ['Authentication-Results: mx.cloudflare.net; dkim=pass header.d=geocaching.com'] }), 'not_verified'],
    [mail({ html: `<a href="https://www.geocaching.com/pocket/downloadpq.ashx?g=a1b2c3d4-0000-4000-8000-000000000000">x</a>` }), 'ambiguous_link'],
  ];
  for (const [raw, reason] of cases) {
    const e = env();
    const m = message(raw);
    assert.deepEqual(await handleEmail(m, e), { outcome: 'dropped', reason });
    assert.deepEqual(m.forwarded, []);
    assert.deepEqual(m.rejected, []);
    assert.equal(e.PQ.data.size, 0);
  }
  // No trusted server configured: nothing is trusted.
  assert.equal((await handleEmail(message(mail()), env({ AUTHSERV_ID: '' }))).reason, 'authserv');
  // No forwarding address configured, or forwarding fails: dropped, never thrown.
  const plain = () => message(mail({ subject: 'Hi', text: 'Hi', html: '<p>Hi</p>' }));
  assert.deepEqual(await handleEmail(plain(), env({ FORWARD_TO: '' })), { outcome: 'dropped', reason: 'no_forward_address' });
  const m2 = message(mail({ subject: 'Hi', text: 'Hi', html: '<p>Hi</p>' }), { forward: async () => { throw new Error('unverified'); } });
  assert.deepEqual(await handleEmail(m2, env()), { outcome: 'dropped', reason: 'forward_failed' });
  assert.deepEqual(await handleEmail(message(mail()), env({ PQ: undefined })), { outcome: 'dropped', reason: 'no_storage' });
});

test('the email handler logs the outcome and reason only, never sender, subject or link', async () => {
  const logs = [];
  const orig = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    await worker.email(message(mail({ subject: '[GEO] Pocket Query: Secret place' })), env());
    await worker.email(message(mail({ auth: 'mx.cloudflare.net; dkim=pass header.d=spam.example' })), env());
    await worker.email(message(mail({ auth: FORGED_ESCAPED })), env());
  } finally {
    console.log = orig;
  }
  assert.deepEqual(logs.map((l) => JSON.parse(l)), [
    { mail: 'kept', reason: 'notice' }, { mail: 'dropped', reason: 'not_verified' }, { mail: 'dropped', reason: 'ambiguous' },
  ]);
  for (const l of logs) assert.ok(!/geocaching|Secret|Pocket Query|owner@|spam\.example|trythis|downloadpq|0f5a/i.test(l), l);
});

// ---------- fetch(): CORS and the key ----------

test('the key is compared in constant time, trimmed, and must be exact', async () => {
  assert.ok(await keyMatches(`Bearer ${KEY}`, KEY));
  assert.ok(await keyMatches(`Bearer ${KEY}  `, `${KEY}\n`), 'spaces and a line break around either key are ignored');
  assert.ok(await keyMatches(`Bearer ${KEY}`, `  ${KEY}\r\n`));
  assert.ok(!(await keyMatches(`Bearer ${KEY}x`, KEY)));
  assert.ok(!(await keyMatches(`Bearer ${KEY.slice(0, -1)}`, KEY)));
  assert.ok(!(await keyMatches(KEY, KEY)));
  assert.ok(!(await keyMatches('', KEY)));
  assert.ok(!(await keyMatches('Bearer ', '')));
  assert.ok(!(await keyMatches('Bearer x', '   ')));
  // A server key that is 32 characters only with its spaces is too short.
  const r = await handleFetch(req('/pq'), env({ API_KEY: ` ${'a'.repeat(30)} ` }));
  assert.equal(r.status, 500);
  const ok = await handleFetch(req('/pq'), env({ API_KEY: `${KEY}\n` }));
  assert.equal(ok.status, 200);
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

test('the list gives name, date and the rebuilt link; no file can be fetched', async () => {
  const e = env();
  await handleEmail(message(mail()), e, Date.parse('2026-12-13T08:00:00Z'));
  e.PQ.data.set('pq:../evil', { value: '1', metadata: { name: 'x', received: '2026-12-14T00:00:00Z' } });
  let r = await handleFetch(req('/pq'), e);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  const { items } = await r.json();
  assert.equal(items.length, 1, 'keys that are not a GUID are left out');
  assert.equal(items[0].id, GUID);
  assert.equal(items[0].name, 'Uppsala');
  assert.equal(items[0].received, '2026-12-13T08:00:00.000Z');
  assert.equal(items[0].link, `https://www.geocaching.com/pocket/downloadpq.ashx?g=${GUID}`);
  r = await handleFetch(req(`/pq/${GUID}`), e);
  assert.equal(r.status, 404);
});

// ---------- Pictures ----------

test('picture addresses: only public http(s), no private, local or own hosts', () => {
  for (const ok of ['https://img.geocaching.com/cache/large/abc.jpg', 'http://example.org/a.png?x=1', 'https://8.8.8.8/a.png', 'https://nottrythis.one/a.png']) {
    assert.ok(checkPictureUrl(ok).url, ok);
  }
  for (const bad of ['ftp://example.org/a.jpg', 'file:///etc/passwd', 'javascript:alert(1)', 'data:image/png;base64,AAAA',
    'http://localhost/a.png', 'http://a.localhost/a.png', 'http://127.0.0.1/a.png', 'http://2130706433/a.png', 'http://0x7f.1/a.png', 'http://10.1.2.3/',
    'http://192.168.1.1/', 'http://172.20.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://100.64.0.1/',
    'http://[::1]/a.png', 'http://[fd00::1]/', 'http://intranet/a.png', 'http://printer.local/a.png', 'http://x.internal/',
    'https://trythis.one/a.png', 'https://pocketbrain-api.trythis.one/pq', 'https://pocketbrain.trythis.one/icons/a.png', 'https://TryThis.One./a.png',
    'http://127.0.0.1.nip.io/a.png', 'http://10-0-0-1.sslip.io/a.png', 'http://nip.io/', 'http://a.b.xip.io/',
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
    if (url.endsWith('/to-localhost')) return new Response(null, { status: 302, headers: { Location: 'http://localhost:8080/admin' } });
    if (url.endsWith('/to-localhost2')) return new Response(null, { status: 307, headers: { Location: 'http://api.localhost/a.jpg' } });
    if (url.endsWith('/to-internal')) return new Response(null, { status: 301, headers: { Location: 'https://metadata.google.internal/computeMetadata/v1/' } });
    if (url.endsWith('/to-own')) return new Response(null, { status: 302, headers: { Location: 'https://pocketbrain-api.trythis.one/pq' } });
    if (url.endsWith('/to-nip')) return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254.nip.io/latest' } });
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
  const before = calls.length;
  for (const to of ['to-private', 'to-localhost', 'to-localhost2', 'to-internal', 'to-own', 'to-nip']) {
    await err(`https://pics.example.org/${to}`, 400, 'url_not_allowed');
  }
  assert.equal(calls.length - before, 6, 'the redirect targets are never fetched');
  await err('https://pics.example.org/loop', 502, 'too_many_redirects');
  await err('https://pics.example.org/gone.jpg', 502, 'upstream_status');
  await err('https://pics.example.org/down.jpg', 502, 'upstream_unreachable');
  await err('http://127.0.0.1/a.jpg', 400, 'url_not_allowed');
  await err('https://pocketbrain-api.trythis.one/pq', 400, 'url_not_allowed');
  await err('ftp://pics.example.org/a.jpg', 400, 'bad_url');
  r = await pic('https://pics.example.org/to-ok');
  assert.equal(r.status, 200, 'a redirect to a public address is followed');
});

test('a chunked picture without a length stops at 5 MB', async () => {
  let sent = 0;
  const chunk = new Uint8Array(256 * 1024);
  const endless = () => new Response(new ReadableStream({
    pull(c) { sent += chunk.length; c.enqueue(chunk); },
  }, { highWaterMark: 0 }), { status: 200, headers: { 'Content-Type': 'image/png' } });
  const r = await fetchPicture('https://pics.example.org/endless.png', async () => endless());
  assert.equal(r.error, 'too_large');
  assert.ok(sent <= PICTURE_MAX + 2 * chunk.length, `read ${sent} bytes`);
});

test('a slow picture server times out, also while sending the body', async () => {
  const slow = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });
  let r = await fetchPicture('https://slow.example.org/a.jpg', slow, { timeout: 30 });
  assert.equal(r.error, 'timeout');
  // Headers at once, then a body that never ends (and ignores the abort signal).
  let cancelled = false;
  const stalls = async () => new Response(new ReadableStream({
    start(c) { c.enqueue(new Uint8Array([0xff, 0xd8])); },
    cancel() { cancelled = true; },
  }), { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
  const started = Date.now();
  r = await fetchPicture('https://slow.example.org/b.jpg', stalls, { timeout: 50 });
  assert.equal(r.error, 'timeout');
  assert.ok(Date.now() - started < 2000);
  assert.ok(cancelled, 'the body is cancelled');
});

test('review 2: folded first line, ARC disagreement, long headers, trailing dots, SVG, bidi names', async () => {
  const { checkPictureUrl } = await import('../../worker/src/index.js');
  assert.equal(checkPictureUrl('http://trythis.one../x.png').error, 'url_not_allowed');
  assert.equal(checkPictureUrl('http://pocketbrain-api.trythis.one../x.png').error, 'url_not_allowed');
  const { pqName } = await import('../../worker/src/mail.js');
  assert.ok(!/[‮⁦]/.test(pqName('[GEO] Pocket Query: Ab‮ba⁦c')));
});

test('review 2: a folded first line, a disagreeing ARC result and a huge header block are dropped', async () => {
  // Folded-line injection: a first line that starts with white space is never trusted.
  let e = env();
  assert.deepEqual(await handleEmail(message(mail({ extraTop: '\t; dkim=pass header.d=geocaching.com' })), e), { outcome: 'dropped', reason: 'ambiguous' });
  // The receiving server's ARC result must agree with its Authentication-Results.
  e = env();
  const arcBad = 'ARC-Authentication-Results: i=1; mx.cloudflare.net; dkim=none';
  assert.equal((await handleEmail(message(mail({ extraHeaders: [arcBad] })), e)).outcome, 'dropped');
  e = env();
  const arcGood = 'ARC-Authentication-Results: i=1; mx.cloudflare.net; dkim=pass header.d=geocaching.com header.s=s1';
  assert.equal((await handleEmail(message(mail({ extraHeaders: [arcGood] })), e)).outcome, 'kept');
  // Over 64 KB of headers.
  e = env();
  assert.deepEqual(await handleEmail(message(mail({ extraHeaders: [`X-Pad: ${'a'.repeat(70000)}`] })), e), { outcome: 'dropped', reason: 'too_large' });
});

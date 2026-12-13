# pocketbrain – the e-mail Worker (F-020, F-038)

A Cloudflare Worker for the owner of Pocket Brain only. It is deployed by Cloudflare Workers Builds from this folder (root directory `worker/`); it is not part of the web app and is not served with it.

geocaching.com has e-mailed only a notice with a download link since 2014 (no zip attached), and the link needs the owner's login. The Worker therefore stores **no files** and never downloads anything (logging in automatically is against geocaching.com's terms). It keeps the notice's name, date and download link; the app shows them with "Download" (opens the link in the owner's browser) and the import beside it (decision Q20).

## What it does

- **Mail to pocketbrain-pq@trythis.one** (Email Routing → `email()`), checked in this order; the first failing check drops the mail silently (no reject):
  1. `message.rawSize` at most 1 MB (`too_large`; the mail is not read). At most the first 256 KB are read, as bytes, once.
  2. The envelope recipient is pocketbrain-pq@trythis.one (`recipient`).
  3. The **top** `Authentication-Results` header (written by Cloudflare above anything the sender wrote) is parsed strictly: RFC 5322 comments (nesting, quoted-pairs) and quoted strings. It **fails closed** (`ambiguous`): a comment with a `"` or `\` in it, unbalanced brackets or quotes, a stray `)` or `\`, comments nested deeper than 8, a property given twice, or a word that is not `name=value`. Its authserv-id must be `AUTHSERV_ID` (`authserv`), and it must hold `dkim=pass` with `header.d` exactly `geocaching.com` or ending in `.geocaching.com` (`not_verified`; `evilgeocaching.com` fails).
  4. Exactly one `To` header with exactly one address, pocketbrain-pq@trythis.one (`recipient`). A real notice geocaching.com sent to someone else names that person in its signed To header, so replaying it here does not work. `Delivered-To` is not used (the sender can write it).
  5. **Pocket Query notice**: the text and HTML parts hold exactly one download link that is exactly `https://www.geocaching.com/pocket/downloadpq.ashx?g=<GUID>` (https, host exactly `www.geocaching.com`, that path, a GUID-shaped `g`, no user name, password, port or fragment; other parameters such as `src=mail` must be plain words and are dropped). Links to two different Pocket Queries: `ambiguous_link`. Kept in KV (`PQ` binding) as `pq:<GUID>` for 7 days with metadata `{ name, received }`; the link itself is rebuilt from the GUID, never copied from the mail. The same GUID again within 12 hours is a `duplicate`; later it moves the date (`refreshed`, a new run of the same Pocket Query). At most 20 notices are kept; the oldest goes first.
  6. **Other DKIM-verified geocaching.com mail** (e.g. the confirmation when the address is added): `message.forward(FORWARD_TO)`, at most 5 per 24 hours (a counter in KV, key `fwd:window`); beyond that `rate`.
  - Logged: one line per mail, `{"mail":"kept|forwarded|dropped","reason":"…"}` – never sender, subject, addresses, link or content.
- **API on https://pocketbrain-api.trythis.one** (`fetch()`), only for the origin `https://pocketbrain.trythis.one` (OPTIONS preflight allowed) and only with `Authorization: Bearer <API_KEY>` (both keys trimmed, hashed and compared in constant time, never logged; a server key shorter than 32 characters lets nobody in):
  - `GET /pq` – the stored notices: `{ items: [{ id: <GUID>, name, received, link, expires }] }`, newest first, at most 20. The app accepts an entry only when `link` is exactly the download address rebuilt from `id`, so even a broken or forged entry can only ever show a real geocaching.com download link – never a fake sign-in page.
  - `GET /picture?url=<address>` – a listing picture for the hidden-clue search (F-038): http/https on the normal ports only, no user name or password, no private, local or own hosts (localhost and `*.localhost`, names without a dot, `.local`, `.internal` and similar, `trythis.one` and every `*.trythis.one`, wildcard-DNS services `*.nip.io`, `*.sslip.io`, `*.xip.io`, `localtest.me`, `lvh.me`, private/shared/reserved IPv4 ranges, IPv6 written as numbers), at most three redirects, each checked again; the answer must be `image/*`, at most 5 MB (also when sent in chunks without a length), within 15 seconds for the whole answer, body included; never cached (`no-store`).
  - **Relies on Cloudflare's edge** for public names that resolve to private addresses (DNS rebinding, a made-up name pointing at 10.0.0.1): a Worker cannot see the resolved address, and Cloudflare does not connect from Workers to private or internal addresses. The name checks above are a second line.
  - Errors are JSON `{ "error": code }`: `400 bad_request | bad_url | url_not_allowed`, `401 unauthorized`, `403 origin_not_allowed`, `404 not_found`, `405 method_not_allowed`, `413 too_large`, `415 not_an_image`, `500 not_configured | server_error`, `502 upstream_unreachable | upstream_status | too_many_redirects`, `504 timeout`.

## Configuration

- `wrangler.toml`: `workers_dev = false`, `preview_urls = false`, no routes (trythis-infra connects the address and the e-mail rule).
- KV binding `PQ`: namespace `pocketbrain-pq` (id in wrangler.toml, not a secret; created with jurisdiction EU, which needs no extra binding config). It holds at most 20 tiny notices and one counter – no size concerns.
- Variable `AUTHSERV_ID` = `mx.cloudflare.net`: only an `Authentication-Results` header from this server is trusted; empty drops all mail. If real notices are logged as `dropped` / `authserv` or `ambiguous`, look at the headers of a real notice (ask geocaching.com to send one to your own address, or see the live test below) and adjust. Never set it to an id that Cloudflare itself does not write: a sender can write any id, so only Cloudflare's own makes the check mean anything. Also: a first header line that starts with white space is dropped (folded-line injection), headers over 64 KB are dropped, and when Cloudflare also writes an `ARC-Authentication-Results: i=1; mx.cloudflare.net …` line it must agree (dkim=pass for geocaching.com). After the live test, narrow the accepted `header.d` from "geocaching.com or any subdomain" to the exact domain seen in the real notice.
- Secrets (Worker → Settings → Variables and Secrets, type Secret): `API_KEY` (32+ random bytes, the same key is pasted in the app's Settings) and `FORWARD_TO` (the owner's address; must be a verified destination address in Email Routing for trythis.one).
- Observability: on, but with Cloudflare's automatic request logs (`invocation_logs`) and traces off. The one outcome line per mail is the only way to see whether notices arrive (trythis-infra noted that logs need observability on). API requests are never logged, so no key or picture address is stored.

Make a key (any of these; never commit or send it in chat):

```sh
openssl rand -base64 32 | tr '+/' '-_' | tr -d '='
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

The one-time steps for the owner and the live test that must pass before the Worker is trusted are in [HANDOFF.md](../HANDOFF.md), section "E-mail Worker (F-020)".

## Tests

`npm test` in the repository root runs `tests/unit/worker.test.mjs` (Authentication-Results parsing incl. the comment tricks, the download link rule, the recipient, size limits, dedupe, the cap of 20, the forward rate, logging, the key, CORS and the picture limits incl. redirects to private names, chunked oversize bodies and a stalled body, with the mail message, KV and fetch mocked). Check the config without deploying: `npx wrangler deploy --dry-run` in this folder.

# pocketbrain – the e-mail Worker (F-020, F-038)

A Cloudflare Worker for the owner of Pocket Brain only. It is deployed by Cloudflare Workers Builds from this folder (root directory `worker/`); it is not part of the web app and is not served with it.

## What it does

- **Mail to pocketbrain-pq@trythis.one** (Email Routing → `email()`):
  - Only mail whose top `Authentication-Results` header (written by Cloudflare, authserv-id `mx.cloudflare.net`, see `AUTHSERV_ID`) says `dkim=pass` with `header.d` exactly `geocaching.com` or ending in `.geocaching.com` counts. The header is parsed (comments, quoted strings, one result per method), not searched as text, so `evilgeocaching.com` fails.
  - **Pocket Query**: an attached zip (by file name `.zip` or a zip content type) whose central directory lists at least one `.gpx` file. The zip is stored as it came in KV (`PQ` binding) for 7 days, with metadata `{ kind: 'zip', name, received, size }`. The name comes from the subject `[GEO] Pocket Query: <name>`. The rest of the mail is not kept.
  - **Link-only Pocket Query** (too large to attach): no zip, a subject with "Pocket Query", and text that links to `geocaching.com/pocket`. A small record `{ kind: 'link', name, received }` is stored for 7 days – not the link.
  - **Other DKIM-verified geocaching.com mail** (e.g. the confirmation when the address is added): `message.forward(FORWARD_TO)`.
  - **Everything else**: dropped silently (no reject).
  - Logged: one line per mail, `{"mail":"kept|forwarded|dropped","reason":"…"}` – never sender, subject, addresses or content.
- **API on https://pocketbrain-api.trythis.one** (`fetch()`), only for the origin `https://pocketbrain.trythis.one` (OPTIONS preflight allowed) and only with `Authorization: Bearer <API_KEY>` (hashed and compared in constant time, never logged):
  - `GET /pq` – the stored Pocket Queries: `{ items: [{ id, kind, name, received, size, expires }] }`.
  - `GET /pq/<id>` – one zip (`application/zip`); `404 link_only` for a link-only record.
  - `GET /picture?url=<address>` – a listing picture for the hidden-clue search: http/https on the normal ports only, no user name or password, no private or local hosts (localhost, names without a dot, `.local` and similar, private/shared/reserved IPv4 ranges, IPv6 written as numbers), at most three redirects, each checked again; the answer must be `image/*`, at most 5 MB, within 15 seconds; never cached (`no-store`).
  - Errors are JSON `{ "error": code }`: `400 bad_request | bad_url | url_not_allowed`, `401 unauthorized`, `403 origin_not_allowed`, `404 not_found | link_only`, `405 method_not_allowed`, `413 too_large`, `415 not_an_image`, `500 not_configured | server_error`, `502 upstream_unreachable | upstream_status | too_many_redirects`, `504 timeout`.

## Configuration

- `wrangler.toml`: `workers_dev = false`, `preview_urls = false`, no routes (trythis-infra connects the address and the e-mail rule).
- KV binding `PQ`: the namespace id goes in place of `REPLACE_WITH_KV_NAMESPACE_ID` (not a secret).
- Variable `AUTHSERV_ID` = `mx.cloudflare.net`: only an `Authentication-Results` header from this server is trusted. If real Pocket Queries are logged as `dropped` / `authserv`, look at the headers of a forwarded mail and adjust it.
- Secrets (Worker → Settings → Variables and Secrets, type Secret): `API_KEY` (32+ random bytes, the same key is pasted in the app's Settings) and `FORWARD_TO` (the owner's address; must be a verified destination address in Email Routing for trythis.one).
- Observability: on, but with Cloudflare's automatic request logs (`invocation_logs`) off. Vilse keeps logs off completely; here the one outcome line per mail is the only way to see whether Pocket Queries arrive (trythis-infra noted that logs need observability on). API requests are never logged, so no key or picture address is stored.

Make a key (any of these; never commit or send it in chat):

```sh
openssl rand -base64 32 | tr '+/' '-_' | tr -d '='
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

The one-time steps for the owner are in [HANDOFF.md](../HANDOFF.md), section "E-mail Worker (F-020)".

## Tests

`npm test` in the repository root runs `tests/unit/worker.test.mjs` (DKIM parsing, Pocket Query detection, keeping, forwarding, dropping, logging, the key, CORS and the picture limits, with the mail message, KV and fetch mocked). Check the config without deploying: `npx wrangler deploy --dry-run` in this folder.

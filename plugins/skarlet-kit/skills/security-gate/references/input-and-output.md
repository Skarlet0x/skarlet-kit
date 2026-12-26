# Input handling, output encoding, uploads, SSRF, abuse and race exploits

Principle: validate at the boundary for shape; neutralise at the sink for meaning. Validation never replaces sink-side defence.

## 1. Input validation

- Server-side always; client checks are UX. Validate every trust boundary, including queue messages, webhooks, partner APIs, stored data re-read later, and LLM output.
- Schema validation (types, lengths, enums, nesting depth, array size, numeric ranges) before business logic; reject, don't repair. Unknown fields: reject or strip, never bind.
- Allowlist formats; denylists (`<script`, `' OR`) are bypass-prone. Free text: allow broad charset, cap length, encode at output.
- Syntactic then semantic (end > start, quantity > 0, amount ≤ balance, currency known).
- Size limits before parsing: body bytes, JSON depth, multipart parts, header size, decompressed size. Parser DoS (billion-laughs XML, deep JSON, huge arrays) hits before your validator runs.
- Regex: anchor, bound length first, no nested quantifiers; use a linear-time engine or match timeout; timeout = reject.
- Unicode: one normalisation policy (e.g. NFKC for identifiers/usernames) applied before comparison *and* uniqueness; homoglyph/confusable usernames and email local-part case; reject malformed encodings; strip control, bidi-override, zero-width characters from names and filenames.
- Numbers: parse to integer minor units for money; reject NaN/Infinity/negative where nonsensical; watch int overflow and float equality.
- Email: library-validate; format never proves ownership, send a confirmation. Phone: normalise to E.164.
- Content-type must match what you parse; don't let `Accept`/`Content-Type` flip parsers (e.g. XML on a JSON endpoint enabling XXE).
- HTTP parameter pollution: decide first-wins/last-wins/reject duplicates; test with duplicate keys and arrays-where-strings-expected (type confusion: `{"id": {"$ne": null}}` in NoSQL, `["a","b"]` in a string field).

## 2. Injection sinks: fix per sink

| Sink | Fix | Not a fix |
|---|---|---|
| SQL | parameterised/prepared; allowlist identifiers (column/order-by/table) mapped from enum; ORM raw fragments parameterised | escaping quotes, "sanitising" |
| NoSQL operators | validate types; reject object where scalar expected | — |
| OS command | no shell: exec array (`execFile`/`subprocess` list, `shell=False`); no user-controlled argv[0]; `--` before user args to stop option injection | quoting |
| Filesystem path | generate names server-side; resolve then verify the canonical path is under the root; reject `..`, absolute, drive letters, colons (NTFS streams), symlinks escaping root | blocking `../` substrings |
| HTML/DOM | context-aware encoding via template auto-escape; text sinks (`textContent`); sanitiser for user HTML, no mutation after | global input filter |
| URL (redirect) | allowlist destinations or relative-path only; reject `//host`, `\`, `javascript:` | prefix check |
| Header/CRLF | framework header API; reject CR/LF | — |
| Template (SSTI) | never render user string as template; sandboxed engine | — |
| Deserialisation | data-only formats (JSON) with schema; never pickle/native serialisation/YAML full-load on untrusted input | type-name allowlists alone |
| XML | disable DTD/external entities | — |
| Log | structured logging; encode newlines | — |
| LLM prompt / model output | see llm.md | — |
| SSRF | section 4 | — |

Second-order injection: stored value is safe on write, dangerous when later concatenated by a report, email template, admin page or job. Treat DB contents as untrusted at the sink.

## 3. Output: XSS and browser hardening

- Default framework escaping is the control; the bug is the escape hatch: `dangerouslySetInnerHTML`, `innerHTML`, `v-html`, `bypassSecurityTrust*`, `unsafeHTML`, `document.write`, `eval`/`new Function`/string timers, jQuery `.html()`, `javascript:` hrefs, `target=_blank` without `noopener` on user links.
- Rich text from users: sanitise with a maintained sanitiser at render, allowlist tags/attrs, strip `on*`, `style`, `javascript:`/`data:` URLs; keep patched; no post-sanitise string edits. Markdown renders to HTML then sanitises.
- User URLs placed in `href/src`: allowlist schemes (`https:`, `mailto:`).
- JSON in HTML (`<script>` bootstrap): serialise with `<` escaped, or use a data attribute/`application/json` script tag.
- Serve user-supplied content from a separate registrable origin (sandbox domain) when it must render (HTML, SVG, PDFs).
- CSP as defence in depth: nonce/hash-based `script-src`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors`; avoid `unsafe-inline`/`unsafe-eval` and wildcard hosts; roll out report-only first. Trusted Types where the framework allows. CSP does not replace encoding.
- Headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy`, HSTS (after confirming HTTPS everywhere), clickjacking via `frame-ancestors`, `Permissions-Policy` minimal, `Cache-Control: no-store` on authenticated/sensitive responses.
- Errors: no stack traces, SQL, paths or versions to clients; correlation id instead. Same for validation errors that echo secrets.
- Client storage: no secrets/PII in localStorage/IndexedDB beyond need; service workers must not cache authenticated API responses across users on shared devices *(derived)*.

## 4. SSRF and outbound requests

Any server fetch of a user-influenced URL (webhooks, link previews, image import, "fetch from URL", PDF/HTML renderers, OAuth discovery, avatar URLs) is a vector for cloud metadata credentials and internal services.
**Defence order:**
1. Don't fetch user URLs. Accept uploads or provider-hosted ids instead.
2. Known destinations: exact-match allowlist on normalised host; rebuild scheme/host/port/path in code; disable redirects (or re-validate each hop).
3. Arbitrary destinations (webhooks): resolve DNS, block loopback, private, link-local (incl. metadata address), multicast, unique-local, IPv4-mapped/NAT64 IPv6 after normalising; then **connect to the validated IP** (pin) with original Host/SNI to defeat DNS rebinding; apply same check on every retry/fallback; cap response size, time, content-type; http/https only, ports allowlisted.
4. Network egress controls so the app host can't reach metadata/internal ranges even if code fails; enforce metadata-service session-token mode.
5. Never return raw fetched body/errors to the requester (blind vs full SSRF).
**Verify:** point at `http://127.0.0.1`, metadata IP, decimal/octal/hex IP forms, `[::ffff:127.0.0.1]`, a host resolving to private IP, and a redirect to internal; assert all fail with no body.
Same pattern for headless-browser/PDF renderers (file://, internal pages) and image processors (SVG/ImageMagick-style external refs). For unauthenticated emailing functions: destination links come from config, not the body.

## 5. File uploads

Risks: stored XSS (SVG/HTML), code execution via web-served paths, path traversal, zip bombs/decompression, image-parser exploits, malware distribution, storage-cost abuse, content-sniffing, data exposure via public buckets, EXIF location leaks.
**How:**
1. Authz first: who may upload, to which owner/path; server decides the key (random id), user filename kept only as metadata, sanitised, length-capped.
2. Allowlist extension *and* sniff magic bytes *and* treat declared Content-Type as a hint only. Disallow types you don't need (html, svg unless sanitised, office macros, executables, archives).
3. Size cap enforced at the edge/bucket policy and in the handler; per-user quota; archive: cap entries, ratio, total decompressed bytes, reject nested archives and path-bearing entries.
4. Images: decode and re-encode to a known format, strip metadata (GPS), cap pixel dimensions (decompression bombs). Documents: scan / content-disarm if redistributed; PDFs can embed JS.
5. Store private by default, outside any executable/web root, no execute permission; serve through authz-checked, short-lived signed URLs with `Content-Disposition: attachment` for untrusted types, correct fixed `Content-Type`, `nosniff`, and a cookieless/sandbox origin for any inline render.
6. Direct-to-storage presigned uploads: bind the signature to key, max size, content-type; scope to caller; verify post-upload (the client can lie): re-check size and sniff in a processing step before marking the object usable (quarantine bucket/state).
7. Delete orphaned objects when rows are deleted; lifecycle policy for abandoned uploads.
**Pitfalls:** extension check only; double extensions; trust of `Content-Type`; client-only validation; public bucket; SVG served inline same-origin; user-supplied filename in path or `Content-Disposition` header; storage key from user input allowing overwrite of another user's object; presigned URL with no size cap; image resize service reachable with arbitrary URL (SSRF).
**Verify:** upload `.html` renamed `.png`; svg with script; 10 GB stream; zip with `../`; polyglot image; two users overwriting same filename; fetch another user's object URL anonymously.

## 6. Abuse, rate limiting, and resource exhaustion

Layers (details in the kit's `references/abuse-defense.md`): identity-based limits -> per-expensive-operation budgets -> fingerprint/behaviour scoring -> challenge before block -> network blocking -> progressive penalties -> edge/WAF. Cost-bearing endpoints get a hard cap, not just a rate.

### Rate limiter design
| Algorithm | Behaviour | Use for | Pitfall |
|---|---|---|---|
| Fixed window | simple, burst at boundary (2x) | coarse quotas | boundary double-burst |
| Sliding window log/counter | smooth, more memory | login, OTP | store cost at scale |
| Token bucket | allows bursts, steady refill | API calls | choose burst size deliberately |
| Concurrency limit | caps in-flight | expensive/slow jobs, LLM calls | leaked slots on crash: add TTL |
| Quota/budget (daily/monthly) | durable cost cap | paid APIs, AI, SMS/email | must be atomic (below) |
Key choice: user/api-key/account first, then device/fingerprint, then IP as floor; separate keys per action class; limiter state in shared store (per-instance counters multiply by instance count and reset on cold start; serverless needs external store); fail closed for cost-bearing and auth endpoints, fail open only for low-risk reads *(derived)*; return 429 + `Retry-After`; never trust `X-Forwarded-For` unless set by your own proxy (take the rightmost trusted hop; spoofed header = unlimited keys).
Targets that always need limits: login, signup, reset, OTP send/verify, email/SMS send, search/autocomplete, export/report, upload, AI/LLM calls, webhook intake, anything unauthenticated holding a privileged client, GraphQL (depth/complexity/alias/batch limits; introspection off in prod where not public), pagination `limit` cap, bulk endpoints.
A limiter written into the app stays small: one kind of counter. Counts per account are stored with the account, where no flood of other keys can push them out; counts per address, or per address and name, go into a fixed array of numbers, cleared every window. The cell is a hash of the key with a secret made at start-up. Such an array is never full, so there is nothing to evict and no counter that everybody shares: a flood raises cells a little at a time. Size it for the flood: simulated with a limit of 10 and 65,536 two-byte cells (128 KB), 50,000 failures in a window blocked no other visitor and 500,000 blocked about a quarter, so a public service takes a million cells (2 MB). A map with a maximum size has no good answer when it is full: dropping entries resets a limit, refusing new ones or counting them together locks everybody out. Only failed attempts count towards a sign-in limit, while attempts still running are capped per account and address and wait for their turn, so parallel guesses cannot slip past the count and parallel correct sign-ins are not refused. Count an IPv6 visitor by the first 64 bits, because one machine can use every address behind them. Leave distributed attacks to the edge.

Every shared cap (hashing jobs, imports, open uploads, queue places) is also something an attacker can use up. Give each client a share so small that a handful of them cannot fill it, take the place only after the request body has arrived, and serve waiting clients in turn rather than in order of arrival. A quota counts entries, names and text as well as file bytes, and covers what one account can create in total: empty files and new teams are free otherwise.
Enumeration defences: uniform errors; opaque ids; limit lookups of email/phone/username existence.

### Race conditions are abuse vectors (Kleppmann ch8; the same patterns are in `database-design` → `references/transactions-and-concurrency.md`)
Attackers fire parallel requests to beat check-then-act: double-redeem coupon/gift code, withdraw twice, exceed quota, claim one-per-user bonus repeatedly, vote twice, bypass limit counters, reuse single-use token/OTP, over-book inventory. Per-IP limiting does not help; one connection pool burst is enough.
Defence in order:
1. **Atomic conditional write**: `update … set remaining = remaining - n where id = $1 and remaining >= n` and check affected rows = 1; the check and the decrement are one statement. Same for credits, stock, rate budgets, redemption (`update codes set used_at = now() where code=$1 and used_at is null`).
2. Unique constraint for one-per-user/once-only facts (`unique(user_id, promo_id)`); insert, catch violation.
3. `select … for update` on rows that exist when logic needs multi-row reasoning.
4. Idempotency key (unique) on any money/side-effect request so retries and replays collapse.
5. Serializable + bounded retry for write skew/phantoms; retry only on serialization failure/deadlock.
6. Side effects (email, charge, webhook) after commit, outbox style; single-use tokens consumed *before* the effect inside the same atomic statement.
**Verify:** fire 20–50 concurrent identical requests in a test (barrier-synchronised); assert exactly the permitted count succeeds and the invariant holds (balance ≥ 0, one redemption). Add to CI for every credit/redeem/quota path.
**Pitfall:** read balance in app, compare, then write; ORM read-modify-write; limiter counter "get then set"; using cache `GET`+`SET` instead of atomic increment with expiry; trusting a front-end disabled button.

### Denial of wallet
Pay-per-use backends (functions, AI, SMS, email, image processing, storage egress): per-user daily budget enforced atomically; global kill switch and provider-side spend cap and alert; reject oversized inputs before the expensive call; async queue with concurrency cap; auth required for anything that costs money; CAPTCHA/PoW for anonymous.

## Pitfalls (failure stories)
- Unauthenticated function accepted a `redirect_url` and sent branded email with attacker link: DKIM-signed phishing relay.
- Webhook "test URL" feature fetched `169.254…` and returned the credentials.
- Avatar upload accepted SVG, served inline from the app origin: stored XSS on every profile view.
- Coupon endpoint read-then-wrote; 200 parallel requests redeemed it 140 times.
- Rate limit keyed on `X-Forwarded-For` taken from the client; attacker rotated header values.
- Limiter in per-instance memory: effective limit = N instances x limit; reset on every deploy.
- Validator allowed `../` after URL-decoding once; server decoded twice.
- Regex on a 1 MB field froze the event loop.

## Detect (symptom -> check -> cause -> fix)
| Symptom | Check | Cause -> Fix |
|---|---|---|
| SQL string built with `+`, template literal, f-string, `format` | grep query calls for interpolation near `select|insert|update|delete|where|order by` | injection -> parameterise; identifiers via allowlist |
| `exec(`, `shell=True`, `os.system`, backticks with variables | grep | command injection -> argv array, no shell |
| `innerHTML`, `dangerouslySetInnerHTML`, `v-html`, `|safe`, `{{{ }}}`, `bypassSecurityTrust` with non-constant | grep; trace source of value | XSS -> text sink or sanitiser |
| `path.join/open(` with request-derived value, no canonical-root check | grep file APIs; trace input | traversal -> resolve + prefix check, server-generated names |
| `fetch/requests.get/axios` with user-influenced URL | grep outbound HTTP; trace URL | SSRF -> allowlist/pin IP/disable redirects |
| Upload handler checks only extension or `file.type` | read handler; grep bucket policy for mime/size | bypass -> sniff + size + quarantine |
| Bucket/prefix public or `getPublicUrl` for private data | storage config / policies | exposure -> private + signed URLs |
| `Access-Control-Allow-Origin` reflects request origin | curl with foreign Origin | cross-site read -> allowlist |
| Read-then-write on balance/stock/quota/code | grep `select` followed by `update` in same handler without lock/conditional | race -> atomic conditional update |
| Missing unique constraint on "once per X" | schema review | duplicates under concurrency -> add constraint |
| Endpoint with paid call / email / SMS and no auth, no limit | list routes; grep for provider SDK calls | denial of wallet -> auth + limits + budget |
| Limiter keyed only on IP; XFF read raw | grep limiter key function; header handling | bypass -> identity key, trusted proxy hop |
| Counter in process memory in serverless/multi-instance | grep limiter store | ineffective -> shared atomic store |
| Open redirect param (`next=`, `returnTo`) unvalidated | grep redirect with request value | phishing/OAuth leakage -> relative-only/allowlist |
| `eval`, `Function(`, pickle/yaml.load/`unserialize` on request data | grep | RCE -> data-only parsers |
| Regex with nested or overlapping quantifiers (`(a+)+`, `(.*a){n}`, `(\w+\s?)*`) applied to user input | grep patterns used on request data; check the engine: Python `re`, JS `RegExp`, Java, PCRE and .NET backtrack, while RE2, Go `regexp` and Rust `regex` run in linear time | ReDoS: one crafted string blocks a worker or the event loop -> bound input length first, rewrite the pattern, or use a linear-time engine or match timeout (Contieri 25.x) |
| Verbose errors with stack/SQL in responses | trigger a 500; read body | info leak -> generic message + correlation id |
| GraphQL with introspection/unbounded depth in prod | query `__schema`, nested query | DoS/recon -> limits, disable introspection |

## Further depth
OWASP Cheat Sheets: Input Validation, SQL Injection Prevention, XSS Prevention, SSRF Prevention, File Upload, CSRF, Mass Assignment (cheatsheetseries.owasp.org); ASVS V1–V5 (encoding, validation, files) and V11 business logic (asvs.owasp.org); Top 10 2025 A05, A06, A10. Kleppmann ch8 (races, write skew); Wilson ch7–8 (output handling, denial of wallet).

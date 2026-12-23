# Data protection, tenant isolation, audit logging, failure handling, threat modelling

Legal specifics (GDPR/CCPA/sector rules) belong to `privacy-consent`; this file covers the engineering controls and how to recognise gaps.

## 1. Classify before protecting
Per field/table, record: category (public / internal / personal / sensitive personal / credential / financial / biometric / child), owner, purpose, retention, who reads it, where copies live (replicas, backups, logs, analytics, search index, vector index, caches, exports, support tools, LLM prompts/memory). Controls follow the class; unclassified data is treated as personal.
Special handling: biometrics and voiceprints (speaker-verification embeddings are biometric data: store minimal template, encrypt, delete on request, never log raw audio by default, on-device where possible); health, precise location, government ids, payment data (never store card numbers/CVV: use the processor's tokens; scope reduces compliance burden); children's data; credentials (hash, don't encrypt, unless you must replay).

## 2. Minimise and shape data exposure
- Collect only what a named feature needs; derive instead of store (age band vs birthdate). Every extra field is breach liability.
- API responses: explicit response DTO/column list. `select *` or serialising the ORM model leaks `password_hash`, `email`, flags, internal ids, other tenants' fields. Excessive data exposure is a recurring finding even with correct authz.
- Public profile views and `anon`-readable views expose only public columns; separate private table from public projection rather than hiding columns *(derived)*.
- Pseudonymise for analytics; don't ship raw PII to third-party analytics, error trackers, session replay, LLM providers. Session replay masks inputs by default and never records password/payment/health fields.
- Search/vector indexes and embeddings carry source sensitivity and must honour deletion and access filters (llm.md).
- Test and staging use synthetic or irreversibly masked data; production dumps never go to laptops.

## 3. Hash, encrypt or plain text
Three questions, in order: does it need storing at all? Must anyone read the original again? What happens if the table leaks?

| The value | Store it | Why |
|---|---|---|
| Password, PIN, access code | slow salted hash (Argon2id), plus a server-side pepper and few attempts when it is short | only compared, never read; people choose guessable ones, and four digits fall in seconds to any hash alone |
| API key, session token, reset or invite link you issue | SHA-256 of a random value of at least 128 bits; keep a short visible prefix to recognise it | only compared; random enough that a fast hash is safe |
| One-time code (6 digits) | HMAC with a server key, minutes of validity, few attempts | a plain hash of a million possibilities is reversible |
| Third-party key or refresh token you must send again | encrypted with a key from the secrets store | a hash cannot be sent |
| Government id, health note, bank account, voiceprint | encrypted per field, or not stored | must be read back; serious harm when leaked |
| The same, but you must find or deduplicate by it | encrypted, plus an HMAC of the normalised value for equality search | a plain hash of an email or phone number can be guessed from a list |
| Card number | never: the payment provider's token | compliance scope |
| Name, email, address, messages, order history | plain text, behind access rules and disk encryption | the product reads and searches them; protection is who may query |
| Prices, settings, public content, ids, feature flags | plain text | not secret; encrypting costs search and adds failure |
| File integrity, cache key, duplicate check | SHA-256, or a fast non-crypto hash inside one process | nothing to hide |
| Signed link, webhook, cookie | HMAC over the exact bytes, compared in constant time | proves origin; does not hide content |

- Hashing is one-way and encryption is reversible; Base64 is neither. A hashed email or phone number is still personal data, because it can be guessed and matched.
- Never write your own scheme, use a fast hash for passwords, reuse a nonce, or use MD5 or SHA-1 where someone could forge the input. Use the platform's authenticated encryption (AES-GCM, XChaCha20-Poly1305) and random generator.
- In transit everything is TLS. In logs, URLs, analytics and error reports secrets do not appear in any form.
- Changing the scheme: store algorithm and version with the value, rehash at the next sign-in, re-encrypt in batches, keep the old key until the last row has moved.

## 3b. Encryption: choose layers by threat

| Layer | Protects against | Doesn't protect against | Use |
|---|---|---|---|
| TLS everywhere (incl. internal hops, DB connections) | network eavesdrop/MITM | endpoint compromise | always |
| Disk/volume/storage encryption at rest (provider-managed) | lost media, stolen disks, some backup leakage | SQL access by compromised app/credential | default, usually already on |
| Application-level field encryption (envelope, per-tenant or per-record keys) | DB read access, backup theft, insider/DBA, SQL injection reads | app compromise with key access; breaks search/sort/index | high-value fields (gov ids, tokens, health notes) |
| End-to-end / client-side encryption | the operator itself | key loss = data loss; no server search | when you must not be able to read it |
| Hashing (slow KDF / HMAC) | verifier theft | — | passwords, API keys, reset tokens |
Decision: encrypt a field at app-level only when you can name an attacker with DB read but no app key. Searchable encryption/blind index (HMAC of normalised value) for equality lookups. Store `key_id` + `nonce` with ciphertext; plan key rotation (re-wrap data keys, not data). Backups encrypted, key stored apart from backup. Mobile/desktop local DBs: platform keystore-held key, OS file protection; sensitive caches cleared at logout; screenshots/app-switcher snapshots masked for sensitive screens; clipboard avoided.

## 4. Tenant isolation (multi-tenant data)
Models: row-level tenant id + policy (cheapest, highest discipline) < schema-per-tenant < database-per-tenant (strongest isolation, ops cost). Default solo SaaS: shared tables + `tenant_id` + RLS/repository scoping + tests.
Rules: tenant id comes from the verified session, never the request; every query scoped (default scope in the data layer, plus RLS as a net); composite uniqueness includes tenant; foreign keys can't cross tenants (composite FK `(tenant_id, parent_id)`); caches, queues, search indexes, object-storage prefixes, background jobs, file URLs, realtime channels and webhooks are tenant-keyed; admin/support impersonation is audited and time-boxed; per-tenant export/delete works; noisy-neighbour limits.
Verify: two-tenant fixture across every endpoint and job; list every cache key / channel / storage path pattern and confirm tenant component; try subscribing to another tenant's realtime topic; try guessing object-storage paths.

## 5. Retention, deletion, backups
- Retention set per table/class; scheduled purge job with dry-run counts; soft-delete flags don't satisfy deletion if reads still return them; soft-deleted rows must be excluded by policies.
- Account deletion: enumerate every copy (DB, storage objects, search/vector, caches, analytics, logs, third-party processors, backups); backups expire by rotation and the restore process re-applies deletions (tombstone list) *(derived)*.
- Export (access request): full representation, authenticated recently, delivered through signed time-limited link, itself logged.
- Backups: encrypted, access-restricted, tested restore, retention matching policy; backup access is production access.
- Logs: retention shorter than data they might hold; redaction at source.

## 6. Audit logging and detection (Top 10 A09)
Log security-relevant events: login success/fail, MFA enroll/disable, password/email change, reset requests, role/permission changes, access to sensitive records (admin reads), exports, API key creation/revocation, authorization denials, rate-limit blocks, webhook signature failures, config/secret changes, deletion. Fields: who (user/service id), what (action, object id), when (UTC), where (ip/device/session id hash), outcome, correlation id. Never log secrets, tokens, full card/ID numbers, raw passwords on failed login (users type passwords into username field), full request bodies by default.
- Append-only/tamper-resistant sink separate from app privilege (app can write, not delete/alter); alert on log-pipeline failure; retention set.
- Alerts that matter: spike in 401/403/429, failed logins per account, impossible travel/new device on admin, mass export, new admin granted, service-role usage from unexpected origin, spend anomaly, auth-provider signups surge. Each alert has an owner and a one-page response (observability skill).
- Detection needs baselines; log injection prevented by structured logs.

## 7. Failure handling (Top 10 A10: exceptional conditions)
- Fail closed: authorization/validation/crypto/verification errors deny. `try { check } catch { allow }`, default-allow on timeout of the policy service, ignoring a failed signature verification are findings.
- Catch at the right level; don't swallow exceptions; no partial writes: transactions around multi-step state; on error roll back and release resources.
- Error responses generic with correlation id; details only in logs. Distinguish client (4xx) from server (5xx) faults; no stack traces/SQL/paths.
- Resource exhaustion paths: timeouts on every outbound call, bounded queues/retries/memory, circuit breakers; an error loop must not amplify load or cost.
- Race/TOCTOU on files and permissions: operate on handles, create with exclusive flags, use atomic rename; temp files in private dirs with random names.

## 8. Threat modelling (when and how, solo-sized)
Trigger: new auth, payments, uploads, messaging, admin actions, external integrations, new data class, new trust boundary, LLM tool.
Method (30–60 min, written to THREAT_MODEL per docs matrix): 
1. Draw data-flow: actors, processes, stores, trust boundaries, entry points.
2. Per boundary crossing ask STRIDE-style: spoof who? tamper what? repudiate which action? disclose which data? exhaust which resource? elevate how? 
3. List assets (what's worth stealing: tokens, PII, money, compute, reputation) and the cheapest path to each.
4. Rank by likelihood x impact; pick mitigations; mark accepted risks with an owner and review date.
5. Convert each mitigation to a test or a check in CI/review.
Abuse-case thinking: for every feature ask "how would someone use this to cost me money, harm another user, or scrape everything"; business-logic flaws (price tampering, coupon stacking, negative quantities, referral loops, free-trial resets, race on redemption) pass scanners and need explicit tests.
Insecure design (A06) = a missing control no code fix patches: no per-user quota, no recovery design, no tenant boundary. Fix in the design doc first.

## 9. Platform notes
- Web: HTTPS only, HSTS, cookies hardened, CSP, no secrets in client; cache headers on private data; service worker doesn't cache authenticated responses cross-user.
- Mobile (Capacitor/native): secure storage for tokens; no sensitive data in logs/backups (exclude from cloud backup where needed); certificate validation on; deep links validated; WebView `allowNavigation`/CORS restricted; debug flags off; root/jailbreak detection is not a control; embedded keys are public.
- Desktop frozen builds: no secrets in the bundle; per-user config dirs with user-only permissions; update channel signed; local DB sensitive fields encrypted with OS keystore key; avoid loading plugins/DLLs from writable search paths; logs without PII.
- Voice/biometric: wake-word and speaker-verification models are inference-only locally; retain templates not recordings; spoofing/replay is out of scope for a convenience feature but never use voice alone to authorise payments or account recovery.
- Edge/serverless functions: each function has its own least-privilege key; validate JWT inside the function (platform "verify JWT" toggles off = public); CORS allowlist; per-invocation budget; no long-lived global state mixing tenants.

## Pitfalls (failure stories)
- "Anonymised" analytics export joined with another dataset re-identified users.
- Error tracker captured request bodies including passwords and tokens; vendor breach became yours.
- Soft-deleted users still returned by a list endpoint and a search index after "deletion".
- Backup bucket public; production dump emailed around for debugging.
- API returned the full user row including a password hash and an `is_admin` flag; the UI just hid them.
- Tenant id taken from a header the client set; support tool bypassed tenant scope.
- Audit log writable by the same role the attacker obtained; trail altered.
- Fail-open: authorization microservice timeout treated as "allowed".
- Threat model done once at launch, never updated when uploads and webhooks were added.

## Detect (symptom -> check -> cause -> fix)
| Symptom | Check | Cause -> Fix |
|---|---|---|
| Password, token or code readable in the table | look at one row; grep the write path for the hash call | stored as is -> hash (table in section 3), force a reset or rotate |
| Short code or phone number "protected" by a plain hash | key space against hash speed | guessable -> HMAC with a server key, attempt limit |
| Response contains fields UI doesn't show | call endpoints as low-priv user, diff keys vs UI needs; grep `select *`, `.toJSON()`, model serialisation | over-exposure -> explicit response schema |
| Sensitive data in logs/analytics/error tracker | grep logger calls with objects (`req`, `user`, `body`); sample real logs for emails, tokens, `Bearer` | leakage -> redact at source, allowlist fields |
| No `tenant_id` predicate on a query/cache key/storage path | grep queries on tenant tables; list cache key builders and storage paths | cross-tenant leak -> default scope + RLS + keyed caches |
| Tenant id from request | grep for tenant read from params/header/body | forged tenant -> from session |
| Deleted-flag rows visible | query endpoints after soft-delete; check policies | residual data -> filter in policy, purge job |
| No retention/purge job for logs, uploads, tokens, sessions | grep schedulers; inspect table growth and oldest row | unbounded retention -> scheduled purge with counts |
| Backup/export without encryption or restore test | read OPERATIONS; last restore date | unrecoverable/exposed -> encrypt + test restore |
| `catch {}` / `except: pass` / default-allow in auth path | grep around authz, verify, decrypt | fail-open -> deny on error |
| Stack trace in HTTP 500 body | induce error | disclosure -> generic response |
| Outbound calls without timeout | grep HTTP clients for missing timeout config | hang/exhaustion -> explicit timeouts |
| Audit table updatable by app role | check grants on audit table | tamperable -> insert-only role / external sink |
| No alert on 401/403/429/failed-login spikes | read alert config | blind -> add alerts with owners |
| Voice/biometric templates or raw audio stored plaintext, long-lived | inspect storage paths and retention | biometric exposure -> encrypt, minimise, expire |
| Mobile tokens in WebView storage; app cloud-backed-up | inspect storage use, backup flags | token theft -> secure storage, exclude from backup |
| Edge function public with JWT verification off | check function config and handler start | unauth access -> verify in function or require auth |
| Threat model/data inventory older than last major feature | compare doc date vs changelog | stale -> refresh at feature kickoff |

## Further depth
OWASP Top 10 2025 A01, A02, A06, A09, A10; ASVS V8 (data protection), V14/V16 logging and error handling at asvs.owasp.org; OWASP Cheat Sheets: Logging, Cryptographic Storage, Threat Modeling, Multi-Tenant Security, Error Handling. Kleppmann ch14 (privacy and data ethics), ch12 (derived data copies); Wilson ch5, ch11 (data leakage paths).

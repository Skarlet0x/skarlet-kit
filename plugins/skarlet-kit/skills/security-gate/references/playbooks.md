# Security playbooks (application security, non-LLM)

Execute in order. Option detail lives in `authn-authz.md`, `input-and-output.md`, `secrets-and-supply-chain.md`, `data-protection.md`. LLM-feature playbooks: `playbooks-llm-security.md`. Report format and gates: SKILL.md.

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

---
## P1. Add authentication to an app
**Goal:** users sign in safely; sessions, recovery and abuse limits are correct from day one.
**Inputs first:** user types; data sensitivity (money/PII/admin?); platforms (web, mobile, desktop); existing provider or BaaS; email delivery set up; recovery policy.
1. **Pick the mechanism.** Default: managed provider/BaaS auth; passkeys or password + second factor if data is sensitive. Roll your own only with a written reason. *Check:* decision recorded in DECISIONS.
2. **Lock signup config.** Email confirmation required; disable unused providers; restrict redirect URLs to exact origins; disable open signup if invite-only. *Check:* create an account with an unconfirmed email and try to use the API.
3. **Password policy** (if passwords): min 15 solo-factor (8 with MFA), allow 64+, no composition rules, breach/common blocklist, paste allowed, no rotation, Argon2id (or provider default). *Check:* submit `Password1!`, a breached password, a 100-char passphrase.
4. **Sessions.** Cookie `HttpOnly; Secure; SameSite; __Host-` for web; secure storage on mobile; idle + absolute timeouts chosen and written down; rotate id on login; server-side logout. *Check:* session id differs before/after login; old token rejected after logout.
5. **Recovery flows.** Reset: random ≥128-bit single-use hashed token, 15–60 min expiry, uniform response, base URL from config, invalidate sessions after reset, notify. Email change confirms both addresses. Magic links: confirmation page with POST so scanners don't consume them. *Check:* token reuse, expiry, two tokens, host-header injection attempt.
6. **Uniform responses and timing** for login, signup, reset, resend. *Check:* diff body/status/latency for existing vs non-existing email.
7. **Throttle.** Per account (escalating delay/challenge) + per IP/fingerprint floor; OTP attempts ≤5; reset-request rate per account; 429 + `Retry-After`. *Check:* 20 rapid wrong logins trigger limits; legit user can still reset.
8. **CSRF/CORS** for cookie auth (framework token or SameSite+custom header; exact origin allowlist). *Check:* cross-origin form POST and credentialed fetch fail.
9. **Second factor** for sensitive apps: enrol/disable require recent re-auth; recovery codes hashed, single-use; recovery path no weaker than login.
10. **Audit events** for login, failures, reset, MFA/email/password changes; alert on failed-login spike.
11. **Authorization hook-up**: every handler resolves the caller from the verified session only (go to P2).
**Common mistakes:** trusting `user_metadata` for roles; unconfirmed-email account linking; JWT in localStorage with rich-text input; reset link from Host header; lockout DoS; tokens in URLs.
**Done when:** negative tests above pass in CI; config checklist (step 2) recorded; ARCHITECTURE/THREAT_MODEL names the auth boundary.
**Sources:** OWASP Authentication, Session Management, Forgot Password, Password Storage cheat sheets; NIST SP 800-63B-4; ASVS V6–V7.

---
## P2. Design authorization and row-level rules, and test them
**Goal:** every record and action is reachable only by those entitled; proven by negative tests.
**Inputs first:** resource list (tables, files, functions, jobs); actors/roles; tenant model; sharing requirements; who connects to the data store directly.
1. **Build the matrix:** resource x verb (read/create/update/delete/list/export) x actor. Default deny; empty cells stay denied. Write to ARCHITECTURE.
2. **Choose model** (ownership -> tenant+roles -> ABAC -> ReBAC; take the simplest that fits).
3. **Enforce at data layer.** If clients reach the DB (BaaS): RLS on all exposed tables, one policy per verb per role, `WITH CHECK` on writes, identity function in every predicate, index policy columns. Otherwise: repository methods that require a caller context; no raw queries in handlers.
4. **Harden helpers.** `SECURITY DEFINER` functions: pin `search_path`, revoke from public, grant specific roles. Views `security_invoker`. Column grants for narrow updates. Storage policies + private buckets.
5. **Protect fields:** allowlist DTOs per operation; server-set owner/tenant/role/status/price.
6. **Admin and service paths:** separate endpoints and credentials; service-role/god keys only in server code; user identity carried into queries when acting on behalf of a user.
7. **Write the fixture:** users A, B (same tenant), C (other tenant), admin, anon. Generate tests: for each table and verb, A on A's row allowed; B/C/anon denied; update cannot change `user_id`/`tenant_id`; list returns only own; mass-assignment fields ignored. Run against a real database, not mocks.
8. **Inspect the live state:** query catalog for RLS flags, policies, definer functions, grants; run provider advisor. Reconcile migrations to net state.
9. **Test role changes:** demote user; verify access lost within the intended window.
**Checks:** every denial test fails if you delete the policy (mutation check).
**Common mistakes:** `using (true)`; policy on identity-less role check; INSERT without check; testing only the happy path; asserting 403 on a route while the table is open to the REST API; stale JWT role claims.
**Done when:** matrix committed; negative test suite in CI; catalog audit output attached; no `anon` grants without written justification.
**Sources:** OWASP Authorization, Mass Assignment cheat sheets; ASVS V8; Top 10 A01.

---
## P3. Handle file uploads safely
**Goal:** users upload files without enabling XSS, traversal, exhaustion, or data exposure.
**Inputs first:** accepted types and why; max size; who can read each file; whether files render inline; retention.
1. **Minimise types.** Allowlist only needed ones; exclude html/svg/archives/executables unless essential.
2. **Authorize upload** (who, to which owner/path) and issue server-generated keys. Presigned direct uploads: bind to key, size, content-type, short expiry.
3. **Validate** extension + magic bytes + size at edge/bucket policy and in processing; archive limits (entries, ratio, total size, no path entries).
4. **Quarantine -> process -> release.** Object unusable until processing passes: sniff, re-encode images (strip EXIF, cap pixel dimensions), scan/disarm documents if shared onward.
5. **Store private**, no execute, outside web root; per-user quota; lifecycle rule for abandoned uploads.
6. **Serve** via authz-checked short-lived signed URLs; `nosniff`, fixed content-type, `attachment` for untrusted types, sandbox origin for inline render.
7. **Delete** objects with their rows; test cascade.
8. **Cost guard:** per-user rate and byte budget; reject before reading body when possible.
**Checks:** `.html` named `.png`; SVG with script; zip with `../`; 5 GB body; two users same filename; anonymous GET of another user's URL; expired URL.
**Common mistakes:** client-only validation; public bucket; trusting Content-Type; user filename in path or header; inline SVG on app origin.
**Done when:** the above attack uploads are automated tests; bucket policy reviewed live; serving headers confirmed with curl.
**Sources:** OWASP File Upload cheat sheet; ASVS V12.

---
## P4. Manage secrets across environments
**Goal:** each secret is classified, scoped, stored once, rotatable, absent from repo/client/logs.
1. **Inventory** every secret: name, class (public/server/user/build), scope, environments, owner, location(s), rotation procedure. Grep repo, CI, host config, function config, mobile/desktop build configs.
2. **Reclassify:** anything in a client-exposed prefix or shipped binary is public; replace server secrets with server-side proxy or scoped short-lived tokens.
3. **Separate per environment** (distinct keys/projects); no prod secrets in PR previews, forks, or dev machines.
4. **Store:** local `.env` (ignored) + `.env.example` placeholders; platform/CI secret stores; OIDC federation instead of static cloud keys; one config module with startup validation.
5. **Least privilege:** one key per service/purpose; read-only roles where possible; token expiry; repo-scoped tokens.
6. **Scan:** pre-commit/`git-guard`, CI history scan, bundle/image scan; test with a canary string.
7. **Rotation design:** dual-key overlap, runbook, owner, interval; rehearse once; record date.
8. **Redaction:** logging/error tracker scrub Authorization, cookies, tokens, env dumps.
9. **Agents/IDE:** deny reading env/secret paths; never paste secrets into prompts.
**Checks:** grep built output for key names and values; run scan on full history; rotate one secret end-to-end with zero downtime.
**Common mistakes:** rotating one copy of several; `.env.example` with real values; same key in dev and prod; secret echoed in CI logs; source maps shipped.
**Done when:** inventory in OPERATIONS; scanner green on history and bundle; one rotation rehearsed.
**Sources:** OWASP Secrets Management cheat sheet; ASVS V13.

---
## P5. Add rate limiting and abuse defence
**Goal:** bounded cost and abuse per identity; no race-based bypass.
**Inputs first:** endpoint list with cost per call (money, CPU, email/SMS, third-party quota); anonymous vs authenticated; deployment topology (instances, serverless, edge).
1. **Rank endpoints** by cost and abuse value: auth, OTP/email/SMS send, AI/LLM, export, upload, search, signup, webhook intake.
2. **Pick keys:** account/api-key > device/fingerprint > IP (floor). Derive client IP only from your own trusted proxy hop.
3. **Pick algorithm** per class (token bucket for APIs, sliding window for login/OTP, concurrency cap for slow/expensive, durable quota for paid calls) with numbers from expected legitimate peak x 2–3 *(derived)*.
4. **Shared atomic store** (not per-instance memory); atomic increment+expiry, never get-then-set. Decide fail-open/closed per class (closed for auth and cost).
5. **Budgets for cost-bearing ops:** atomic conditional decrement (`remaining = remaining - n where remaining >= n`) or insert under unique constraint; daily/monthly cap; global kill switch; provider-side spend cap and alert.
6. **Response:** 429 + `Retry-After`; progressive delay for suspicious; challenge (invisible CAPTCHA/PoW) before block for anonymous traffic.
7. **Edge:** WAF/CDN rules for volumetric and ASN/range blocks; origin only accepts edge traffic where feasible.
8. **Instrument:** 429 rate, failed logins, spend per operation, signups/hour; alert with owner.
9. **Race test:** 50 concurrent requests on every redeem/credit/quota path; assert invariant.
**Checks:** distributed test with rotated IPs against a single account; header spoof (`X-Forwarded-For`) test; cold-start/instance-scaling test; legitimate-user burst passes.
**Common mistakes:** IP-only limits; per-instance counters; trusting XFF; read-then-write quotas; no limit on unauthenticated functions with privileged clients; limiter returning 500 and failing open on cost endpoints.
**Done when:** limits table committed (endpoint, key, algorithm, number, failure mode); race tests in CI; dashboards/alerts live.
**Sources:** kit `references/abuse-defense.md`; Kleppmann ch8; Wilson ch8; OWASP Authentication CS (throttling); ASVS V11.

---
## P6. Security-review a PR or branch
**Goal:** findings with exploit paths, severity-ranked, with stated scope.
1. **Scope:** `git diff base...HEAD --stat`; classify changed files: auth/session, data access/migrations, endpoints, input handlers, uploads, outbound calls, secrets/config, dependencies/lockfile/CI, client rendering, LLM/agent code.
2. **Run mechanical checks** first: secret scan on diff, dependency audit (prod scope), lockfile diff, migration grep (`using (true)`, `grant`, `security definer`, `enable row level security`).
3. (order matters) **Work in blast-radius order:** authorization -> untrusted input at sinks -> unauthenticated endpoints/abuse -> secrets -> authn/session -> dependencies/CI -> LLM features (llm.md).
4. **For each new/changed handler** write: caller identity source, object ownership check, input schema, sinks touched, response fields, limits, error behaviour.
5. **Trace data** from each source (request, header, DB, third party, model) to each sink in the diff; read the whole call chain, not the diff hunk.
6. **Run the Detect tables** (all four reference files) against touched code via grep; confirm hits by reading.
7. **Check live state** where migrations/policies/config changed; if unavailable, mark "needs confirmation".
8. **Prove or demote:** each finding gets attacker input -> consequence; else `NOTE`.
9. **Report** in gate format + Scope + Not covered; clean result states what was reviewed.
**Common mistakes:** reviewing only hunks; trusting a passing UI test; counting dependency audit numbers without reachability; missing CI workflow changes; flagging style as vulnerabilities.
**Done when:** report lists scope, findings with `file:line`, and unchecked items.
**Sources:** OWASP Top 10 2025; ASVS; kit security-auditor method.

---
## P7. Respond to a leaked key
**Goal:** contain within minutes, measure damage, prevent recurrence.
1. **Identify** the secret, provider, privilege, and where exposed (public repo, log, paste, bundle, chat, screenshot). Assume harvested.
2. (order matters) **Revoke/rotate now,** before cleanup: create new credential, deploy it to all consumers (repo CI, host, functions, mobile config), revoke old. If only one key allowed: swap fast, accept brief outage. Public-readable keys (anon/publishable) need authz review, not rotation, unless the leak included a server key.
3. **Scope the damage:** provider audit/access logs and billing since first exposure time (earliest commit/push/publication time, not discovery time); look for new users/keys/roles, created resources, data reads/exports, webhook/OAuth app changes, mail forwarding, DB dumps, unexpected spend.
4. **Contain secondary keys:** anything stored in the same place or reachable with the leaked key (database passwords, tokens in its env) rotates too. Sessions/JWT signing key leak: rotate key and invalidate all sessions.
5. (order matters, after step 2) **Clean exposure:** remove from files, bundles, caches, logs, issues; rewrite history only after rotation and treat forks/clones/caches as still containing it; delete public artefacts (published packages, images).
6. **Notify** as obligations require (provider abuse team, affected users, regulator if personal data accessed: deadlines run from awareness). Write timeline.
7. **Prevent:** add the pattern to scanner/`git-guard`, push protection, move to server-side or OIDC, shorten key lifetime, add least privilege.
8. **Post-incident note:** DECISIONS/OPERATIONS entry: cause, detection gap, fix, test.
**Common mistakes:** cleaning history first; rotating only one of several copies; ignoring time between leak and discovery; forgetting build artefacts and source maps; no check of provider logs.
**Done when:** old key confirmed dead (test call fails), new key live everywhere, logs reviewed with findings written, scanner rule added.
**Sources:** OWASP Secrets Management cheat sheet; Wilson ch9 (exposed hub tokens).

---
## P8. Public-launch security pass
**Goal:** close the findings that real users and scanners hit in week one.
1. **Inventory exposure:** domains, routes (enumerate production routes; remove debug/admin/test), functions, buckets, third-party scripts, webhooks, mobile deep links.
2. **Data layer:** catalog audit (RLS, policies, definer functions, grants), advisor clean, storage buckets private by default, backups on and restore tested.
3. **Authn/authz:** P1 and P2 negative tests pass; signup config locked; admin accounts have MFA; no default/seed credentials.
4. **Secrets:** P4 done; prod keys distinct; client bundle and source maps scanned.
5. **Transport/headers:** HTTPS+HSTS, cookie flags, CSP (report-only first), nosniff, frame-ancestors, CORS allowlist, no verbose errors, `robots`/sitemap don't advertise admin.
6. **Abuse:** P5 limits on auth, send, upload, AI endpoints; spend caps; kill switch; challenge on signup.
7. **Dependencies/CI:** audit prod deps, lockfile frozen install, actions pinned, workflow permissions minimal, release signing.
8. **Logging/alerts:** audit events, redaction, alerts with owners, a tested way to revoke a user/key/session fast.
9. **Privacy:** data inventory current, retention jobs, deletion/export path, processors named (privacy-consent), cookie/consent as required.
10. **Incident readiness:** contact page (`SECURITY.md`/security.txt), runbook for key leak (P7), who to call at provider, backup restore procedure.
11. **External look:** run a scanner against staging; manual pass as anon and as user B over every endpoint; try the top-10 attacks from the Detect tables.
**Common mistakes:** testing only as the admin; staging differs from prod config; leaving test accounts; launching without spend caps; no way to disable a feature quickly.
**Done when:** checklist signed with date; open items have owners; THREAT_MODEL updated.
**Sources:** OWASP Top 10 2025; ASVS L1 (L2 for sensitive data); cheat sheets above.

---
## Detect (playbook-level failure signatures)
| Symptom | Check | Cause -> Fix |
|---|---|---|
| Security task closed without negative tests | grep tests for second-user/anon cases | untested controls -> add per P2/P3/P5 |
| Review report without scope or `file:line` | read report | unverifiable -> restate scope, prove findings |
| Rotation done, old key still works | call API with old key | revoke step skipped -> revoke |
| Limits documented but absent in code | grep limiter use on listed endpoints | paper control -> wire and test |
| Launch checklist items "n/a" with no reason | read checklist | silent skip -> justify or do |

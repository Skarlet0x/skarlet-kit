---
name: security-gate
description: 'Application security. Use for authentication, authorization, row-level access, input validation, injection, XSS, CSRF, file uploads, secrets, rate limiting, tenant isolation, threat models, LLM security, or "is this safe".'
---

# Security Gate

Report findings with an exploit path (input, then consequence); a finding without one is a `NOTE` or dropped. Work largest blast radius first: authorization, input at sinks, unauthenticated endpoints and abuse, secrets, authn/session, dependencies/CI, LLM features. For an independent pass over a whole branch or PR, the `security-auditor` agent is available. Each reference ends with a Detect table (symptom, check, cause, fix) to run against a repo.

## References
| Working on | Read |
|---|---|
| Authorization model, RLS, mass assignment, auth mechanism, passwords, reset, MFA, sessions vs JWT, CSRF, CORS, OAuth | `references/authn-authz.md` |
| Validation, injection sinks, XSS/CSP, SSRF, uploads, rate limiting, race-condition abuse, denial of wallet | `references/input-and-output.md` |
| Layered bot/abuse defence on exposed endpoints | `references/abuse-defense.md` |
| Secret classes and storage, rotation, crypto, dependencies, CI/release integrity | `references/secrets-and-supply-chain.md` |
| What to hash, encrypt or leave in plain text; classification, tenant isolation, encryption layers, retention/deletion, audit logging, threat modelling | `references/data-protection.md` |
| Any feature that calls a model, tools, retrieval or model files | `references/llm.md` (Detect section first) |
| Step-by-step: authentication, authorization/RLS, uploads, secrets, rate limits, PR review, leaked key, launch pass | `references/playbooks.md` |
| Step-by-step: LLM threat model, injection, tool lockdown, PII masking, spend caps, evals, MCP review, incident | `references/playbooks-llm-security.md` |

## Intake
1. What data and actions are at stake (money, PII, biometrics, admin, compute cost)?
2. Who can reach it (anonymous, users, tenants, admins, services, agents)? Does any client reach the data store directly (BaaS)?
3. Which values are client-controlled (body, headers, metadata, JWT claims; shipped binaries are public)?
4. Which endpoints cost money or send messages without auth?
5. Where do secrets live per environment, and can each rotate without downtime?
6. What untrusted content reaches sinks (HTML, SQL, shell, path, URL fetch, file store, prompts)?
7. Which dependencies, CI actions and third-party scripts run with privilege?
8. What is the blast radius and recovery path if one credential or tenant boundary fails?

## Defaults
- Managed auth; cookie sessions (`HttpOnly`, `Secure`, `SameSite`, `__Host-`); second factor for sensitive data.
- Passwords: length first, breach blocklist, Argon2id; no composition rules or forced rotation.
- Authorization: deny by default, ownership + tenant scope + few roles, enforced at the data layer with negative tests per verb.
- Schemas at every boundary; parameterised queries; framework escaping; CSP report-only first.
- Uploads: private bucket, server-generated keys, sniff and size cap, signed URLs.
- Limits keyed on identity in a shared store, `429` + `Retry-After`, hard budgets on paid operations.
- Fail closed; generic errors with a correlation id; audit log for auth and admin events.

## Gates

### 1. Authorization
- Every handler touching user data has a line tying the record to the caller; a missing line is the finding, because authn without ownership is IDOR.
- Enforce at the data layer; two routes reaching one query means one will skip the check. Hidden UI is not access control.
- Authorization and consent facts come from server-set claims, never body, headers or signup metadata, because the client controls them. Writes bind through allowlisted fields (mass assignment of role/owner).
- Database policies (e.g. Postgres/Supabase RLS):
  - `SECURITY DEFINER` functions get an explicit `REVOKE EXECUTE`, because the default `EXECUTE TO PUBLIC` exposes helper functions to anonymous callers through the API layer (live incident: an RLS-bypassing anonymous write path). Audit `prosecdef` functions with a null `proacl`.
  - RLS off allows everything; RLS on with no policy denies everything; a condition that never mentions the current user (`USING (true)`) reads as enabled and lets every signed-in user read all rows (CVE-2025-48757 class). Check live state, since migrations are a log: a policy dropped in migration 12 can return in migration 30.
  - Table-wide `UPDATE` with a row-scoped policy lets users rewrite every visible column; grant column-level `UPDATE` for narrow writes. Views use `security_invoker`.
  - Public buckets serve over CDN regardless of RLS.
  - Dashboard pass: tables with RLS disabled, each policy's condition, the platform's security advisor, and a grep for the service-role key in anything bundled (it bypasses RLS, so in a bundle it is full compromise).

### 2. Untrusted input
- Parameterise SQL; no `innerHTML`/`dangerouslySetInnerHTML`/`v-html` with user or API data; `execFile` with an argument array, not interpolated `exec`; normalise paths and confirm they stay inside the root.
- Upload limits (MIME allowlist, size) are enforced server-side, because browser checks are bypassable.
- Server-side fetches of user-influenced URLs get an allowlist and private-range blocking after DNS resolution (SSRF).

### 3. Unauthenticated endpoints and abuse
- An unauthenticated email sender takes no URL or domain from the request, since it becomes a DKIM-signed phishing relay; hardcode or allowlist.
- Unauthenticated endpoints that do privileged or paid work are rate limited, to avoid resource exhaustion and cost amplification. Per-IP is the first layer defeated: limit on identity and per expensive operation, see `references/abuse-defense.md`. Prefer the limiter of the proxy, platform or framework. One written into the app stays small: one kind of counter, counted before the slow work so parallel calls cannot slip past. Counts per account are stored with the account, where no flood of other keys can push them out; counts per address sit in a table with a maximum size where a full table never refuses everybody. Behind a proxy the connection's address is the proxy's, which puts every visitor in one counter: read the client's address from the proxy header, and only when the number of trusted proxies is configured. Count an IPv6 visitor by the first 64 bits, because one machine can use every address behind them. Leave distributed attacks to the edge.
- Money, quota, credit, coupon and single-use-token operations are one atomic conditional write (`update … where balance >= n`, check affected rows) or a unique constraint, not read-then-write, because parallel requests defeat check-then-act. Test with parallel requests.
- Enumerate production routes and remove debug, admin and test routes and config-leaking health endpoints. CORS is not `*` on authenticated or side-effecting endpoints.

### 4. Secrets
- `git-guard` blocks commits carrying known token patterns, private keys and staged `.env`; it covers mechanical cases only, so still read for the rest, including tests and fixtures.
- No secrets in client-exposed namespaces (`VITE_*`, `NEXT_PUBLIC_*`, bundles), logs, errors or crash reports.
- A committed secret is compromised: rotate first, then clean history. Rotate on a schedule (90 days is a common default) with two valid credentials during overlap, since a credential that cannot rotate without an outage will not rotate.
- Separate credentials per environment, so a staging key never reaches production data.

### 5. Authentication and session
- Tokens outside script reach (`httpOnly` cookies) when the architecture allows; rotate the session at login; reset and email-change links are single-use, expiring and bound to one account, built from configured base URLs rather than the Host header.
- Pin the JWT algorithm; letting the token choose is forgery.
- Offer TOTP or WebAuthn for money, personal data or admin rights; omitting it is a decision to record.
- Password rules: length and breach check, not composition.
- Throttle login so that failures from a stranger never lock the owner out: count per account and source address together, with a wider limit per address, and slow down or challenge instead of refusing the account.
- Uniform responses and timing for unknown user and wrong password, in login and reset, to avoid an enumeration oracle.

### 6. Dependencies
- Run the audit and report real numbers (e.g. `npm audit --omit=dev`); commit the lockfile and read its diff.
- A new dependency gets an age, maintenance and install-script check, because `postinstall` runs on every machine that builds the repo, CI included.
- Package hallucination: a package an assistant suggests is verified on the registry (exists, history, repo link, not a near-miss of a popular name) before install, since attackers register invented names. This applies to every coding session, not only LLM features; see also `dependency-management`.

### 7. AI and agent features
Prompt injection is contained, not prevented; work `references/llm.md` for any feature that calls a model.
- Content the model reads (page, document, row, tool result) is untrusted input; name a containment pattern for every agent that reads untrusted text and holds side-effect tools.
- Tools carry the permissions of the least-privileged user served, and where untrusted input or authorization is involved they are narrow and scoped; the credential behind a tool cannot exceed its operation.
- Model output reaching a shell, query, path or `innerHTML` is injection; encode per sink and render model-produced links and images only from an allowlist.
- An agent holding private reads and outbound reach together is a finding unless outbound is hard-allowlisted.
- Cap history, tokens and steps per request and keep a provider-side spend limit, so a public endpoint cannot become free compute.

## Top pitfalls
1. Authn without ownership or tenant check; RLS "on" with `USING (true)`.
2. Definer functions executable by PUBLIC; service-role key in a client bundle.
3. Authorization facts from client-controlled metadata; mass assignment of role/owner fields.
4. Unauthenticated endpoint with paid/email/privileged side effects and only a per-IP limit; spoofable `X-Forwarded-For`.
5. Check-then-act races on credits, coupons, quotas, single-use tokens.
6. User-influenced server fetch; uploads served inline from the app origin.
7. Secrets in logs or history; cleaning history before rotating.
8. Mutable CI action refs, untrusted text in shell steps, secrets on fork PRs.
9. Fail-open error handling; over-wide API responses; soft-deleted data still served.

## Review output
```
SECURITY REVIEW — <scope>
CRITICAL  <file:line>  <what an attacker does, and what they get>
HIGH | MEDIUM  <file:line>  ...
NOTE      <file:line>  <hardening, not a vulnerability>
Scope: <files and commits reviewed>   Not covered: <what could not be checked>
```
Severity is exploitability times blast radius. Finding nothing is a valid result; state the scope reviewed.

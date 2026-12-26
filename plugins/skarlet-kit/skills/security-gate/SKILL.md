---
name: security-gate
description: 'Application security. Use for authentication, authorization, row-level access, input validation, injection, XSS, CSRF, file uploads, secrets, rate limiting, tenant isolation, threat models, LLM security, or "is this safe".'
---

# Security Gate

A finding has an exploit path (input, then consequence), else it is a `NOTE` or dropped. Work the gates in order, largest blast radius first. For an independent pass: the `security-auditor` agent.

## References (most end with a Detect table)
| Working on | Read |
|---|---|
| Authorization, RLS, passwords, reset, MFA, sessions, JWT, CSRF, CORS, OAuth | `references/authn-authz.md` |
| Validation, injection, XSS/CSP, SSRF, uploads, rate limiter design, race abuse | `references/input-and-output.md` |
| Traps visible in a line of code | `references/code-traps.md` |
| Layered bot/abuse defence | `references/abuse-defense.md` |
| Secret storage and rotation, crypto, dependencies, CI/release integrity | `references/secrets-and-supply-chain.md` |
| What to hash or encrypt, tenant isolation, retention, audit logging, threat modelling | `references/data-protection.md` |
| Any feature that calls a model | `references/llm.md` (Detect section first) |
| Steps: authentication, RLS, uploads, PR review, leaked key, launch | `references/playbooks.md` |
| Steps for LLM features, MCP review, incident | `references/playbooks-llm-security.md` |

## Gates

### 1. Authorization
- Deny by default; ownership + tenant scope + few roles, enforced at the data layer, with a negative test per verb. A handler with no line tying the record to the caller is the finding.
- Authorization and consent facts come from server-set claims, never body, headers or signup metadata. Writes bind through an allowlist that excludes role and owner.
- Database policies (e.g. Postgres/Supabase RLS):
  - `SECURITY DEFINER` functions get an explicit `REVOKE EXECUTE`: the default `EXECUTE TO PUBLIC` opens them to anonymous callers through the API layer (live incident). Audit `prosecdef` functions with a null `proacl`.
  - `USING (true)`, or any condition without the current user, looks enabled but lets every signed-in user read all rows (CVE-2025-48757). Check live state, not migrations: a later one can bring a dropped policy back.
  - Table-wide `UPDATE` with a row-scoped policy lets users rewrite every visible column; grant column-level `UPDATE`. Views use `security_invoker`. Public buckets serve over CDN regardless of RLS.
  - Grep the bundle for the service-role key, which bypasses RLS; run the platform's security advisor.
- API responses carry only needed fields and no soft-deleted rows.

### 2. Untrusted input
- Schemas at every boundary; parameterised SQL; no raw-HTML sinks for user or API data; argument arrays, not shell strings; resolved paths checked against the root. CSP starts report-only.
- Uploads: private bucket, server-made keys, server-side type sniffing and size cap, signed URLs, never inline from the app origin.
- Server-side fetches of user-influenced URLs get an allowlist and private-range blocking after DNS resolution.

### 3. Unauthenticated endpoints and abuse
- An unauthenticated email sender takes no URL or domain from the request (DKIM-signed phishing relay).
- Privileged or paid endpoints are limited on identity and per expensive operation, because per-IP is the first layer defeated; paid ones also get a hard budget. Return `429` + `Retry-After`.
- Prefer the limiter of the proxy, platform or framework, with a store shared across instances. Before writing one, read `references/input-and-output.md` → Rate limiter design.
- Behind a proxy every visitor shares its address: read the client's from the proxy header, only with the number of trusted proxies configured, since `X-Forwarded-For` is spoofable.
- Money, quota, coupon and single-use-token changes are one conditional write (`update … where balance >= n`, check affected rows) or a unique constraint, tested with parallel requests.
- No debug or test routes or config-leaking health endpoints in production; no CORS `*` on authenticated or side-effecting endpoints.
- Fail closed; generic errors with a correlation id; auth and admin events audited.

### 4. Secrets
- `git-guard` blocks known tokens, private keys and staged `.env`; read for the rest, fixtures included.
- No secrets in client-exposed places (`VITE_*`, `NEXT_PUBLIC_*`, shipped binaries), logs or crash reports.
- A committed secret is compromised: rotate first, then clean history. Rotate on a schedule (default 90 days) with two valid credentials during overlap. Credentials differ per environment.

### 5. Authentication and session
- Managed auth; cookie sessions (`HttpOnly`, `Secure`, `SameSite`, `__Host-`), rotated at login; JWT algorithm pinned.
- Passwords: length, breach blocklist, Argon2id; no composition rules or forced rotation. TOTP or WebAuthn for money, personal data or admin rights; omitting it is a recorded decision.
- Reset and email-change links are single-use, expiring, bound to one account, and built from a configured base URL, not the Host header.
- Login throttling never lets a stranger lock the owner out: count per account and address together, with a wider limit per address, and slow down or challenge rather than refuse.
- No limit, queue or pool may be something a handful of clients can use up for everybody else: each client gets a small share.
- Uniform responses and timing for unknown user and wrong password.

### 6. Dependencies
- Run the audit, report its numbers, read the lockfile diff.
- Verify a suggested package on the registry before install (age, repo link, install scripts, near-miss name): attackers register names that assistants invent. See `dependency-management`.
- CI: actions pinned to SHAs, no untrusted text in shell steps, no secrets on fork PRs.

### 7. AI and agent features
Work `references/llm.md`.
- Prompt injection is contained, not prevented: everything the model reads is untrusted, so an agent with side-effect tools names its containment pattern.
- A tool carries the least-privileged user's permissions, and its credential cannot exceed its operation.
- Encode model output per sink; render model-produced links and images only from an allowlist.
- One agent with private reads and outbound reach is a finding unless outbound is allowlisted.
- Cap history, tokens and steps per request; set a provider-side spend limit.

## Review output
`CRITICAL|HIGH|MEDIUM|NOTE  <file:line>  <what an attacker does, and what they get>`. End with the scope covered and not covered; finding nothing is valid.

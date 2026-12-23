# Authentication, sessions, authorization, row-level access

Order of blast radius: authorization > session/token handling > credential flows > everything else. Gates live in SKILL.md; this file is the option space and the signatures.

## 1. Authorization model: choose first

| Model | Best for | Breaks when | Upgrade trigger |
|---|---|---|---|
| Ownership check (`row.owner = caller`) | single-user data, most apps | sharing, teams | first "share with X" feature |
| RBAC (roles) | admin vs member vs viewer | per-object rules, many tenants -> role explosion | roles multiplying per customer |
| Tenant scope + RBAC | B2B multi-tenant | cross-tenant admin/support access | support tooling |
| ABAC (attributes of subject/object/env) | state-dependent rules (draft vs published, plan tier) | policy sprawl, untestable | need audit of "why allowed" |
| ReBAC (relationship graph) | docs/folders/sharing, inheritance | operational complexity, extra service | permissions depend on graph traversal |

Defaults: ownership + tenant scope + 2–3 roles. Do not adopt a policy engine or ReBAC service for a solo app until sharing with inheritance exists *(derived)*.

Rules that decide designs:
- Deny by default. Every request ends in an explicit allow; "no rule matched" = 403/404.
- One enforcement point per resource, at the data layer (RLS / repository / query scope). Route-level checks are a second layer, never the only one. Two routes to one query = one will skip.
- Client-side hiding is UX. Authorization facts come from the server session/JWT claims set by trusted code, never from request body, headers the client sets, or signup metadata the user can edit.
- Return 404 not 403 for objects the caller must not know exist (enumeration), 403 where existence is public.
- Object ids: unguessable ids are not a control. Still check ownership. Sequential ids make enumeration cheap; use uuid/random for externally visible ids (see also the atomic-write rules in `input-and-output.md`, race conditions).
- Role/permission change must take effect without waiting for token expiry: short token TTL, or check a version/`updated_at` claim, or look up the role at the data layer rather than trusting a stale claim.
- Service accounts and background jobs act with least privilege too; when acting "for" a user, carry the user identity into the query (RLS `set local` / pass-through JWT) instead of a god key.

### Row-level security (RLS) design
**Use when:** database is reachable by clients directly (BaaS) or multiple services share one store. **Avoid relying on it alone** when queries run as a superuser/owner role (bypasses RLS silently).
**How:**
1. Enable RLS and `FORCE` where the table owner also connects; default no policies = deny.
2. One policy per command (SELECT/INSERT/UPDATE/DELETE) per role; avoid `FOR ALL` unless truly identical. UPDATE needs both `USING` (which rows) and `WITH CHECK` (what the new row may look like), else a user can reassign ownership of their row to someone else.
3. Predicates reference the caller (`auth.uid()` or equivalent), not just data. Wrap the identity function in a scalar subselect so the planner evaluates it once, and index every column a policy filters on.
4. Membership/ACL lookups inside policies go through a `SECURITY DEFINER` helper with pinned `search_path`, `REVOKE EXECUTE … FROM PUBLIC`, then explicit grants. Otherwise policies on A query B, whose own RLS recurses or leaks.
5. Column-level grants for narrow writes ("mark seen"). Views for narrow reads: create `security_invoker` views, otherwise view runs as owner and bypasses RLS.
6. Storage objects: policy on the object metadata table + private bucket; public bucket serves everyone regardless.
7. Test as each role with a seeded two-tenant fixture: A cannot read, insert-as, update, or delete B's rows; anon sees nothing; each denial asserted.
**Trade-offs:** policy cost per row (slow joins in predicates), debugging opacity, migrations as a log not a state.
**Pitfalls:** `USING (true)`; policy mentions only `auth.role() = 'authenticated'`; `INSERT` policy without `WITH CHECK` on tenant column; `UPDATE` allowed to change `user_id`/`tenant_id`; service-role key in a client bundle; function with `SECURITY DEFINER` callable by anon; view without invoker; RLS enabled in dev, forgotten in prod; policy dropped in one migration and reintroduced in another.
**Verify:** query the catalog for state (not migrations): tables with `relrowsecurity = false` in exposed schemas; policies whose `qual` lacks the identity function; `prosecdef` functions with null or public ACL; a negative test per table per command. Run the platform advisor.
**Sources:** OWASP Authorization CS; Postgres docs on policies; CVE-2025-48757 pattern.

### Mass assignment / property-level authorization
Bind input through an allowlist DTO per operation; never `update(row, req.body)`. Allowlist, not blocklist (new columns become writable). Server sets owner, tenant, role, price, status, `is_admin`, verified flags. Applies to nested objects and constructor binding. Distinct from object-level authz: the caller may own the row but not own *that field*.
**Verify:** test sends `role`, `user_id`, `tenant_id`, `price`, `verified` in create and update bodies; asserts stored values unchanged.

### Function-level and workflow authorization
Admin/internal endpoints need their own check, not obscurity of the URL. Multi-step flows (checkout, approval, onboarding) enforce state on the server: step 3 verifies step 2 completed; client-supplied `status`/`step` is ignored. Price, quantity limits, discounts recomputed server-side.

**Status changes between two parties** (booking, invitation, application, offer, approval): write the table of actor × who started it × current status × next status, allow only the listed rows, and run that table as the test. "The organiser owns the event" does not entitle them to answer for the person they invited.
- Consent belongs to the other party: only the invited side can accept, and nobody reopens what the other side declined or cancelled.
- Check what the new status unlocks. If "accepted" opens contact details or files, a wrongly allowed transition is a data leak, not a workflow bug.
- A hidden state (`draft`, `deleted`, `archived`, on hold) is hidden in the policy, view and API; a page that filters it leaves the row public. Test it with a direct request, and test that the owner cannot switch it back or move a date that starts a deletion deadline.

## 2. Authentication: choose the mechanism

| Option | Best for | Cost / risk | Upgrade trigger |
|---|---|---|---|
| Managed identity provider / BaaS auth | default for solo apps | vendor lock-in, config traps (open signups, email confirm off) | enterprise SSO, data residency |
| Passkeys/WebAuthn primary | consumer apps, phishing resistance | recovery design is the hard part | already supported by provider: enable |
| Password + TOTP/WebAuthn 2nd factor | money, PII, admin | enrolment/recovery support | regulated data |
| Magic link / email OTP | low-friction consumer | email account = your security; link scanners consume single-use links | prefetch breaks it: use POST confirm page |
| OAuth/OIDC social login | reduce password handling | account linking takeover by unverified email | multiple providers |
| Roll your own | almost never | every item in Detect below | — |

Rules:
- Don't build password storage, reset, session or MFA yourself if a vetted provider exists. If you must: 
  - Hash with Argon2id (OWASP floor: ~19 MiB memory, 2 iterations, parallelism 1; benchmark to ~<1 s), scrypt, or bcrypt (cost ≥10, 72-byte cap) only for legacy; PBKDF2-SHA256 (~600k) only when FIPS is required. Store algorithm+params with the hash (PHC string) and rehash on next login. A pepper in a separate secret store is defence in depth, rotation requires resets.
- Passwords (NIST 800-63B rev 4): ≥15 chars if sole factor (≥8 if only as part of MFA), accept ≥64, no composition rules, no forced periodic rotation, block breached/common/context-specific values, allow paste and managers, no security questions, no truncation. Passwords are not phishing-resistant; offer a phishing-resistant option.
- Throttle by account *and* IP/fingerprint. Per-IP alone loses to distributed attack; per-account alone enables lockout DoS, so prefer escalating delay / challenge over hard lock and keep reset as the escape.
- Identical response body, status and timing for unknown user vs wrong password vs locked, across login, signup ("check your email" for both), reset, and OTP resend. Run the hash against a dummy on unknown users.
- Sensitive actions (change email/password/MFA, delete account, payout) re-authenticate or step up. Email change confirms on old *and* new address.
- Account linking: link social login to an existing local account only when the provider asserts a verified email and the user proves control of the existing account. Unverified-email linking is pre-account-takeover.
- Signup: confirm email before granting anything trust-bearing; never derive roles/consent from client metadata.

### Password reset / account recovery
Token: CSPRNG, ≥128 bits, single use, short expiry (≈15–60 min), stored hashed, bound to one user. Same response whether account exists. Build the link from a configured base URL, never the Host/Origin header (host-header poisoning = token theft). `Referrer-Policy: no-referrer` on the reset page. No auto-login after reset. On reset: invalidate all sessions and outstanding tokens, notify by email, re-require MFA. Recovery flow must not be weaker than login (SMS/email-only recovery on a MFA account defeats MFA).
**Verify:** reuse a token twice; use an expired token; request two tokens and use the first; compare response bytes/time for existing vs missing email.

### MFA
Order: WebAuthn/passkey > TOTP > push-with-number-match > SMS/email codes. Recovery codes: hashed, single-use, shown once. OTP: 6 digits ok only with attempt limit (≈5 tries then new code) and ≤5-minute validity; rate limit per account not per code. Enrolment and disable require recent re-auth. MFA fatigue: limit push prompts.

## 3. Sessions and tokens

### Server session vs JWT
| | Opaque server session | Self-contained JWT access token |
|---|---|---|
| Revocation | immediate | not until expiry (short TTL + refresh, or denylist keyed by `jti`) |
| Scale | store lookup | stateless verify |
| Leak impact | one session | usable until `exp` |
Default: opaque session in `HttpOnly; Secure; SameSite=Lax|Strict` cookie (use `__Host-` prefix: no Domain, Path=/). JWT only where a third party/edge must verify without a lookup; then access TTL ≤15 min, rotating refresh token with reuse detection (reuse of an old refresh token revokes the family).

JWT verification checklist: pin accepted algorithms server-side (never trust `alg`; reject `none`; don't mix HMAC and asymmetric on one key), validate `iss`, `aud`, `exp`, `nbf`, `typ`; select keys by issuer, never fetch keys from token-supplied `jku`/`jwk`; HMAC secret CSPRNG ≥ hash size; don't put secrets in claims (readable); a denylist keyed on raw token string is bypassable by re-encoding, key on `jti`.

Session rules: new id on login and any privilege change (fixation); ≥128 bits random id; idle *and* absolute timeout set and documented (e.g. low-risk apps idle 15–30 min; sensitive shorter; NIST AAL2 caps 24 h absolute / 1 h idle); logout kills server-side state; "log out everywhere" and session list; never put tokens in URLs or localStorage when a cookie works. On mobile/Capacitor: tokens in platform secure storage (Keychain/Keystore), not WebView localStorage; deep-link/auth-callback uses PKCE and a verified app link; no custom-scheme-only callbacks for sensitive tokens.

### CSRF
Applies to cookie-authenticated, state-changing requests. Order: framework built-in; SameSite=Lax + no state change on GET; synchronizer token (stateful) or HMAC-signed double-submit (stateless); custom header on JSON APIs + strict CORS; Fetch-Metadata (`Sec-Fetch-Site`) rejection with fallback to Origin check (exact origin match; never allowlist `null`). Bearer-header APIs not using cookies are not CSRF-prone. Sibling subdomains weaken SameSite. XSS defeats every CSRF defence: fix XSS first.

### CORS
Reflecting `Origin` with `Access-Control-Allow-Credentials: true` = any site reads authenticated responses. Allowlist exact origins; `*` only for genuinely public, credentialless data. CORS is not authorization; it only governs browsers.

### OAuth/OIDC client
Authorization code + PKCE for all clients; validate `state` (CSRF) and `nonce`; exact-match redirect URIs (no wildcards/open redirect); verify ID token `iss/aud/exp/nonce`; request minimal scopes; don't use implicit flow.

## Pitfalls (failure stories)
- BaaS with email-signup open and "confirm email" off: anyone creates accounts with victims' emails; later linked to real accounts.
- RLS "enabled" everywhere, policies `using (true)`: every logged-in user reads everyone's rows.
- Helper function made `SECURITY DEFINER` for an RPC, left executable by public: anonymous RLS-bypassing write path.
- Admin check implemented in the UI router only; API accepts any user's token.
- Role stored in user-editable profile/metadata and trusted in policies.
- Reset token reusable, or generated from timestamp/user id; reset link built from Host header.
- JWT kept in localStorage + XSS in a rich-text field = full account takeover.
- Lockout by IP behind a shared NAT blocks a whole office; lockout by account lets attacker lock the CEO out.
- Magic-link email scanners auto-click and burn the one-time token.

## Detect (symptom -> check -> cause -> fix)
| Symptom | Check | Cause -> Fix |
|---|---|---|
| Handler reads/writes by id from request with no caller tie | grep handlers for `params.id`/`req.body.id` flowing into a query; look for `where owner = caller` or RLS | IDOR -> add ownership predicate in the query/policy; test with second user |
| `USING (true)`, `TO anon`, `GRANT … TO public` | grep migrations and catalog (`pg_policies`, `information_schema.role_table_grants`) | accidental public access -> scope to caller; justify in writing if intended |
| Table with user data and `relrowsecurity=false` | catalog query on exposed schemas | RLS off -> enable + policies + negative tests |
| `SECURITY DEFINER` with null/public ACL | `select proname from pg_proc where prosecdef and (proacl is null or proacl::text like '%=X/%')` | default PUBLIC execute -> `revoke execute … from public`, grant to specific roles, pin `search_path` |
| Status handler that checks who owns the record, not who may make this change | list actor × origin × current × next status; call the API for each | one side accepts for the other -> transition table on the server, tested row by row |
| Row hidden by the page but returned by the API | request it directly with the public key, once per status | filter only in the UI -> put the status in the policy and the view |
| UPDATE policy with only `USING` | read policy defs | caller can reassign rows -> add `WITH CHECK` |
| service-role/admin key referenced in client code | grep key name across repo and built bundle (`dist/`) | key in client -> move to server, rotate |
| role/tenant read from `user_metadata`, body, header | grep authz code for those sources | attacker-controlled fact -> read from server-side table or app-metadata set by trusted code |
| `update(…, req.body)` / spread of body into model | grep for ORM calls taking raw body | mass assignment -> allowlist DTO |
| Token verify without algorithm option; `jwt.decode` used for auth | grep `decode(` vs `verify(`; check options | forgeable -> pin alg, verify, check iss/aud/exp |
| Different message/status/time for missing user | curl both cases; diff body, status, latency | enumeration -> uniform response, dummy hash |
| Auth cookies without HttpOnly/Secure/SameSite | inspect Set-Cookie in response | XSS/CSRF exposure -> set flags, `__Host-` |
| Session id unchanged across login | compare cookie before/after login | fixation -> rotate on login |
| Reset link host from request header | grep reset code for `req.headers.host`/`origin` | poisoning -> configured base URL |
| Password policy requires symbols but allows 8 chars and no breach check | read validation | weak policy -> length-first + breach/blocklist |
| CORS reflects Origin + credentials | `curl -H 'Origin: https://evil.test'` check ACAO/ACAC | cross-site read -> exact allowlist |
| No test exercising a second user | grep tests for two-user fixtures | untested authz -> add negative tests per resource/verb |

## Further depth
OWASP Cheat Sheets: Authentication, Authorization, Session Management, Forgot Password, Password Storage, CSRF, JWT, Mass Assignment (cheatsheetseries.owasp.org). NIST SP 800-63B-4 (pages.nist.gov/800-63-4). ASVS V6–V8 (authn, sessions, authz) at asvs.owasp.org. OWASP Top 10 2025 A01, A07. Kleppmann ch8 for race conditions on authz-adjacent state.

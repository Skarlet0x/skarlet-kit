---
name: security-gate
description: Security review of code, focused on the vulnerability classes that actually get written. Use when reviewing code for vulnerabilities, implementing authentication or authorization, writing database policies or migrations, handling user input, working with secrets or tokens, exposing an endpoint or edge function, adding a dependency, or when the user asks for a security review, audit, or "is this safe".
---

# Security Gate

Report findings with a concrete exploit path — inputs, then consequence. A finding you cannot write a failure scenario for is a style opinion: label it `NOTE` or drop it.

Work in this order. It runs from largest blast radius to smallest, not alphabetically.

## 1. Authorization

Most real breaches are not clever. An endpoint checked *who you are* and forgot to check *what you own*.

- For every handler touching user data, find the line tying the record to the caller. Missing line is the finding.
- Change an id in a request to another user's id. Data returned is broken access control.
- Enforce at the data layer, not only the route — two routes reaching one query means one will eventually skip the check.
- Hidden UI is never access control.

### Database policies (Postgres / Supabase / any RLS engine)

These are the ones found repeatedly in real audits:

- **`SECURITY DEFINER` functions need an explicit `REVOKE EXECUTE`.** Postgres defaults to `EXECUTE TO PUBLIC`, so a helper written to be called only from an already-authorized RPC is directly callable by anonymous users through the REST layer. Audit: list `prosecdef` functions and flag any with a `NULL` proacl. This has produced a live anonymous RLS-bypassing write path.
- **RLS enabled with no policy denies everything; RLS off allows everything.** The two look identical when skimming a migration list. Check the live state.
- **Migrations are a log, not a state.** Reconcile to the net final state and verify against the live database — a policy dropped in migration 12 can be reintroduced by migration 30.
- **Table-wide `UPDATE` plus a row-scoped policy still lets a user rewrite every column they can see.** For "mark as seen" style writes, grant column-level `UPDATE`, not table-level.
- Grep every migration for `USING (true)`, `FOR SELECT TO anon`, `GRANT ... TO public`. Each needs written justification.
- **Public storage buckets serve over CDN regardless of RLS.** Dropping an object policy does not make a bucket private.

## 2. Untrusted input at every boundary

- SQL built by concatenation or template literal — parameterize.
- `dangerouslySetInnerHTML`, `innerHTML`, `v-html` fed anything user- or API-supplied.
- Shell commands built from input: `exec` with interpolation is the bug, `execFile` with an argument array is the fix.
- Path joins from input reaching the filesystem — normalize, then confirm the result is still inside the intended root.
- **File uploads validated server-side** (MIME allowlist and size limit at the bucket or handler), never browser-only.
- **Never derive authorization or consent facts from client-supplied auth metadata.** Signup metadata is attacker-controlled; pin those values server-side.

## 3. Unauthenticated endpoints

Every endpoint reachable without a session gets its own pass, because this is where the expensive mistakes live:

- **An unauthenticated function that sends email must not take a URL or domain from the request body.** It becomes a DKIM-signed phishing relay from your own domain. Hardcode it, or allowlist.
- **Anything unauthenticated doing privileged work** (holding a service-role client, writing data, calling a paid API) **needs a rate limit**, or it is a resource-exhaustion and cost-amplification vector.
- CORS is not `*` on anything authenticated or side-effecting.

## 4. Secrets

- Hardcoded keys, tokens, passwords — including in tests and fixtures, which commit just as permanently.
- Secrets in a client-exposed namespace (`VITE_*`, `NEXT_PUBLIC_*`, app bundles). These ship to every user.
- Secrets in logs, error messages, and crash reports. The error paths leak more often than the happy path.
- A committed secret is compromised: the fix is rotation. Removing the file does not remove it from history.

## 5. Authentication and session

- Tokens where XSS can read them — prefer `httpOnly` cookies when the architecture allows.
- Session rotated at login, not fixed.
- Password reset and email change: single-use, expiring, bound to one account.
- JWT verified with a pinned algorithm. Letting the token choose is forgery.

## 6. Dependencies

- Run the audit and report real numbers: `npm audit --omit=dev` or equivalent.
- New dependency: check age, maintenance, and install scripts. A `postinstall` runs code on every machine that builds this repo, CI included.
- Lockfile committed and its diff actually reviewed.

## 7. AI and agent features

Not covered by older checklists, and increasingly where the risk is:

- **Prompt injection**: anything the model reads — a page, a document, a database row, a tool result — is untrusted *input*, never instruction. Tool permissions must not widen based on model output.
- **Tool authority**: the model holds the permissions of the least-privileged user it acts for, not the service account.
- **Output handling**: model output reaching a shell, a query, a path, or `innerHTML` is injection with extra steps.
- **Exfiltration**: a model that can both read private data and make outbound requests can leak it. Allow one or the other, or use a hard allowlist.

## Report format

```
SECURITY REVIEW — <scope>

CRITICAL  <file:line>  <what an attacker does, and what they get>
HIGH      <file:line>  ...
MEDIUM    <file:line>  ...
NOTE      <file:line>  <hardening, not a vulnerability>
```

Severity is exploitability times blast radius, not novelty. Finding nothing is a valid result — say so plainly and name what you reviewed, because a clean report without stated scope is worthless.

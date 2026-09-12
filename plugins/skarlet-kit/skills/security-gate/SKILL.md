---
name: security-gate
description: Security review of code, focused on the vulnerability classes that actually get written. Use when reviewing code for vulnerabilities, implementing authentication or authorization, writing database policies or migrations, handling user input, working with secrets or tokens, exposing an endpoint or edge function, adding a dependency, or when the user asks for a security review, audit, or "is this safe".
---

# Security Gate

Report findings with a concrete exploit path — inputs, then consequence. A finding you cannot write a failure scenario for is a style opinion: label it `NOTE` or drop it.

Work in this order. It runs from largest blast radius to smallest, not alphabetically.

For a full pass over a branch or PR rather than a question about the code in front of you, hand it to the `security-auditor` agent — same checklist, isolated read-only context, and it does not consume this conversation's budget.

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

**The two-minute verification, done in the live dashboard rather than the code:**

1. **Tables list → the RLS column.** Anything holding user data showing RLS disabled is readable by anyone with the public key. That key ships inside the app; it is not a secret.
2. **Open each policy.** A condition of `true` — or any condition that never mentions the current user (`auth.uid()` or equivalent) — means RLS reads as "enabled" while letting every signed-in user read everyone's rows. This looks safe on the tables list, which is why it survives.
3. **Open the security advisor.** The platform flags a large share of this automatically, and almost nobody opens that tab.
4. **Grep the whole project for the service-role key name.** It may appear in server or edge code only — never in a component, never in anything bundled. That key bypasses RLS entirely, so in a browser bundle it is a full database compromise.

This exact pattern has a CVE (CVE-2025-48757) and is the most common serious finding in AI-assisted apps. None of it shows up in a demo; all of it shows up when real users arrive.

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
- **A per-IP limit is one layer, and the first one defeated.** A distributed attack walks straight through it. For anything genuinely exposed, read `references/abuse-defense.md` — identity-based limiting, fingerprinting, challenge-before-block, ASN blocking and progressive penalties.
- **Debug and diagnostic routes left open.** `/debug`, `/admin`, `/test`, a health endpoint leaking config, an API explorer. These get added during development and nobody removes them. Enumerate what is routable in production.
- CORS is not `*` on anything authenticated or side-effecting.

## 4. Secrets

The commit-time half of this section is enforced by the kit's `git-guard` hook rather than by remembering to look: it blocks a `git commit` whose diff carries an AWS key, a private key block, a GitHub/Slack/Stripe/Google/Anthropic/OpenAI token, a service-role JWT, or a staged `.env`. That covers the mechanical cases only — everything below still needs reading.

- Hardcoded keys, tokens, passwords — including in tests and fixtures, which commit just as permanently.
- Secrets in a client-exposed namespace (`VITE_*`, `NEXT_PUBLIC_*`, app bundles). These ship to every user.
- Secrets in logs, error messages, and crash reports. The error paths leak more often than the happy path.
- A committed secret is compromised: the fix is rotation. Removing the file does not remove it from history.
- **Rotate on a schedule, not only after a leak.** Pick an interval (90 days is a common default) and verify rotation can happen **without downtime** — support two valid credentials during the overlap. A credential that cannot be rotated without an outage will not be rotated.
- **Separate credentials per environment.** Development, staging and production never share keys or configuration. A staging key with production access makes every environment as sensitive as production.

## 5. Authentication and session

- Tokens where XSS can read them — prefer `httpOnly` cookies when the architecture allows.
- Session rotated at login, not fixed.
- Password reset and email change: single-use, expiring, bound to one account.
- JWT verified with a pinned algorithm. Letting the token choose is forgery.
- **Offer a second factor** (TOTP or WebAuthn) for anything holding money, personal data, or admin rights. Not having one is a decision; make it deliberately.
- **Password rules: length and a breach check, not composition.** Enforcing uppercase-number-symbol patterns pushes users toward `Password1!` and predictable variants. Modern guidance is a long minimum, a check against known-breached passwords, and no forced periodic rotation.
- Uniform responses and timing across "no such user" and "wrong password", in login *and* password reset, or the endpoint is a user-enumeration oracle.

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

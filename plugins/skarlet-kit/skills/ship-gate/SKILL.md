---
name: ship-gate
description: Pre-deployment gate that must pass before anything ships. Use when the user is about to deploy, release, publish, cut a version, merge to main, ship to production, open a beta, or submit to an app store — or asks "is this ready to ship / deploy / launch". Walks security, privacy, stability and maintainability checks scoped to the release phase and reports an explicit PASS or BLOCKED verdict per item.
---

# Ship Gate

A gate, not a document. Do not summarize this file back to the user, and never mark a check passed because it probably would. **Run each check, then report its real result.** A check you could not run is `SKIPPED` with a reason.

## Step 1 — Establish phase and platform

Both change which items are blocking. Ask only if you cannot infer them.

**Phase** — the bar rises with exposure:

| Phase | Who is exposed | Bar |
|---|---|---|
| `internal` | you and collaborators | Don't lose data. Don't leak keys. |
| `beta` | a known, invited group using real data | Everything legally required the moment real personal data is processed, plus anything risking those specific people's data. Volume-dependent items (rate limiting, CAPTCHA, full E2E, lawyer-reviewed legal) can wait. |
| `public` | anyone, including adversarial traffic | Everything. Plus the final pass on anything given a "good enough for now" treatment at beta. |

The phase model exists because a flat 90-item list gets skimmed and a tiered one gets used. Items below are marked `[internal]`, `[beta]`, `[public]` — blocking **at that phase and every phase after it**.

**Domain** — read only the matching file, then the universal checks below:

| Domain | File |
|---|---|
| Web app / SPA | `references/domains/web.md` |
| Backend / API / service | `references/domains/service.md` |
| Data pipeline / warehouse | `references/domains/data.md` |
| LLM / agent feature | `references/domains/llmops.md` |
| Desktop — Python / C++ / Qt | `references/domains/desktop-native.md` |
| Desktop — Electron / Tauri | `references/domains/desktop-electron.md` |
| Android — Kotlin native | `references/domains/android-kotlin.md` |
| Android — React + Capacitor | `references/domains/android-capacitor.md` **plus** `web.md` **plus** `android-kotlin.md` |

A release often spans several: a web app with an agent feature reads `web.md` and `llmops.md`. **A Capacitor app is always three files** — it inherits every web failure, every native store requirement, and the hybrid-specific traps on top. Read them all, not the nearest one.

Deep material lives in two more files, loaded only when relevant:
- `references/pre-deployment.md` — the full itemized list. Read it when the user wants the complete walk rather than a fast gate.
- `references/lessons-learned.md` — why specific items exist, with the real failure behind each. Read it when the user questions an item, or when you need to explain a finding.

## Step 2 — Universal checks

### Secrets and configuration — `[internal]`
- Scan the diff, not the filenames: `git diff origin/main...HEAD | grep -nEi '(api[_-]?key|secret|token|password|bearer|private[_-]?key|BEGIN RSA)'`
- Verify nothing sensitive is *tracked*: `git ls-files | grep -Ei 'env|\.pem$|\.key$|keystore|credentials'`. A `.gitignore` entry does nothing for a file already committed — and a committed secret is compromised, so the fix is rotation, not deletion.
- Client-exposed config is **public**. Anything in `VITE_*`, `NEXT_PUBLIC_*`, `REACT_APP_*`, or an app bundle ships to every user. A service-role or admin key there is `BLOCKED` at every phase.
- Every required variable is set in the production environment and documented in `.env.example` without real values.
- Rotate any key ever pasted into a chat, screenshot, or log.

### Authorization — `[internal]`
The single highest-value section. Most breaches are not clever: an endpoint checked *who you are* and forgot to check *what you own*.

- For every handler touching user data, find the line tying the record to the caller. If there isn't one, that is the finding.
- Change an id in a request to another user's id. Returning data is broken access control.
- Enforce server-side. Hidden UI is not access control.
- Where the client talks to the database directly, row-level policy **is** the authorization layer. Grep every migration for `USING (true)`, `FOR SELECT TO anon`, `GRANT ... TO public`.
- **Verify against the live database, not the migration folder.** Migrations are a log, not a state — a policy dropped in migration 12 can be silently reintroduced by migration 30, and only live state is authoritative.

### Build and test — `[internal]`
- Clean build from scratch, not an incremental rebuild that hides a missing file.
- Full suite passes. Report real numbers: passed, failed, skipped.
- **Confirm tests actually execute.** Green CI means "nothing failed," not "something was verified" — a configured E2E framework with an empty test directory passes forever while proving nothing. Check the executed count.
- Typecheck and lint clean, or every remaining warning named and deliberate.
- Lockfile committed and matching the manifest.
- A test skipped for more than one release is a broken test. List them.

### Failure behavior — `[beta]`
Stability is mostly about the unhappy paths:
- Every network call has a timeout and a defined failure behavior. An unbounded await is the most common production hang.
- No empty `catch {}` introduced in this diff.
- Loading, empty and error states exist for anything asynchronous the user can see.
- Errors shown to users leak no stack traces, SQL, or internal IDs — and are actionable.
- Destructive actions are confirmable or reversible.
- Migrations run cleanly against a **copy of production data**, not an empty dev database, and you can state the rollback. "Restore from backup" counts only if you have restored one at least once.
- Async races reviewed: state set after unmount, auth listeners firing twice, double-submit on payment or booking forms.

### Privacy and legal — `[beta]`
Obligations start the moment real personal data is processed, regardless of user count. See the `privacy-consent` skill for the full treatment; the blocking subset:
- Privacy Policy and Terms exist, are reachable, and contain **no placeholder text**. Grep for `placeholder`, `Lorem`, `[Company Name]`, `will define`, `insert`.
- **Named third parties match the actual stack.** Walk it: host, database, auth, email, payments, fonts, maps/geocoding, AI, error monitoring. Policies adapted from templates routinely name a payment processor you never integrated while omitting the database holding everything.
- Consent, if claimed, actually gates something. A banner that only hides itself is a documented false claim.
- Consent is *recorded* — which policy version, when — not just enforced.
- Sensitive categories (health, biometric, precise location, children's) get the handling their jurisdiction requires. A plain boolean is not Article 9 consent.

### Accessibility — `[beta]`
See the `a11y-contrast` skill for the full pass and the contrast script. Blocking subset:
- Every icon-only button has an accessible name. **Audit the call sites, not the primitive** — a design-system button accepts `aria-label` but does not supply one.
- Keyboard-operable throughout; focus always visible.
- Contrast **computed, not eyeballed**, including opacity-modified values which no token-level audit can see.

### Attack your own app — `[public]`
Before opening to anonymous traffic, spend thirty minutes trying to break it as an attacker would. This finds more than any checklist:
- Log in as user A, then request user B's records by changing an id.
- Call every authenticated endpoint with no session, and with the public/anon key.
- Query tables directly with the public key rather than trusting the policy list.
- Submit a form twice quickly; submit it with the client-side validation bypassed.
- Hammer login and signup — does anything rate limit?
- Read the deployed JS bundle for keys and internal endpoints.
- Enumerate routes: `/debug`, `/admin`, `/test`, `/api`. What answers?

### Commerce — `[beta]`, if money changes hands
- Refund and cancellation policy exists, is reachable, and matches what the payment provider enforces.
- Prices, currency and tax display correctly for the audiences you sell to.
- Nothing fabricated presented as genuine — reviews, testimonials, counts, or endorsements.

### Release mechanics — `[internal]`
- Working tree clean; deploy targets the intended commit.
- CI green, and CI actually gates merges.
- Version tagged, release notes written.
- You know how to roll back and roughly how long it takes.
- Not deploying into a Friday evening or the start of a holiday unless it can't wait.

### Maintainability — reported, never blocking
Keep debt visible without stopping a release:
- New dependencies: state why each earns its place over ~20 lines of your own code.
- Dead code removed rather than commented out.
- Anything you would need to re-explain to yourself in six months is renamed or commented.

## Step 3 — Report

```
SHIP GATE — <project> · phase: <internal|beta|public> · <platform>

BLOCKED  <check>  — <what is wrong, and the one thing that fixes it>
WARN     <check>  — <the risk being accepted by shipping anyway>
SKIPPED  <check>  — <why it could not be run>
PASS     <n> checks

VERDICT: BLOCKED / SHIP WITH RISK / CLEAR
```

`BLOCKED` — do not ship. `SHIP WITH RISK` — can ship, warnings knowingly accepted. `CLEAR` — zero blocks, zero unexplained skips.

Close with the exact next command, or the exact file and line to fix. If the user chooses to skip the gate, that is their call: name what is being skipped and proceed.

## Reading the reference lists

`references/pre-deployment.md` here and `post-deploy-verify` → `references/post-deployment.md` are the full itemized versions. Two conventions in them:

- **🔎 marks an item that exists because that exact failure was found in a real audit**, not because it sounds sensible. Those are the ones worth not skipping.
- Phase tags `[internal]` / `[beta]` / `[public]` block at that phase and every phase after. Untagged items are judgement calls.

## Keeping the gate honest

- **Don't run every item on every deploy.** That is how a checklist becomes theatre. The phase tags exist so a long list stays survivable — a tiered list gets used, a flat one gets skimmed.
- **Automate anything a machine can verify.** Typecheck, lint, `npm audit`, migration replay against a clean database, Lighthouse budgets — all of that belongs in the pipeline, not in a list a human walks. See the `ci-cd` skill. **This gate is for what CI cannot check.** Every item you automate is one fewer chance to skim past something that mattered.
- **Delete items that do not apply.** A static marketing site has no row-level-security section.
- **After any deploy that broke something this gate missed, add the item.** That is the most valuable line the list will ever get.
- When an item has sat unchecked for two quarters, either do it or delete it — a permanent backlog item trains you to skim.

---
name: ship-gate
description: 'Pre-release gate with a PASS or BLOCKED verdict per check. Use before deploying, releasing, publishing, opening a beta or submitting to an app store, or when asked "is this ready to ship".'
---

# Ship Gate

Run each check and report its real result; do not summarize this file or pass a check because it probably would. A check you could not run is `SKIPPED` with a reason. This gate is for what CI cannot check: move anything a machine can verify into the pipeline (`ci-cd`).

## Step 1: phase and domain
Infer both; ask only if you cannot. A tag blocks at that phase and every phase after it.

| Phase | Who is exposed | Bar |
|---|---|---|
| `internal` | you and collaborators | Don't lose data, don't leak keys. |
| `beta` | an invited group using real data | Everything legally required once real personal data is processed, plus anything risking those people's data. Volume-dependent items (rate limiting, CAPTCHA, full E2E, lawyer-reviewed legal) can wait. |
| `public` | anyone, including adversarial traffic | Everything, plus a final pass on anything left "good enough for now" at beta. |

Read every domain file the release spans, in `references/domains/`:

| Domain | File |
|---|---|
| Web app / SPA | `web.md` |
| Backend / API / service | `service.md` |
| Data pipeline / warehouse | `data.md` |
| LLM / agent feature | `llmops.md` |
| Desktop: Python / C++ / Qt | `desktop-native.md` |
| Desktop: Electron / Tauri | `desktop-electron.md` |
| Android: Kotlin native | `android-kotlin.md` |
| Android: React + Capacitor | `android-capacitor.md`, `web.md` and `android-kotlin.md`, all three |

- `references/pre-deployment.md`: the full itemized list, for a complete walk. 🔎 marks an item found failing in a real audit; don't skip those. Untagged items are judgement calls.
- `references/lessons-learned.md`: the real failure behind an item, if questioned.

## Step 2: universal checks

### Secrets and configuration `[internal]`
- Scan the diff: `git diff origin/main...HEAD | grep -nEi '(api[_-]?key|secret|token|password|bearer|private[_-]?key|BEGIN RSA)'`
- Check what is tracked: `git ls-files | grep -Ei 'env|\.pem$|\.key$|keystore|credentials'`. `.gitignore` does nothing for a committed file. Rotate any committed key, or one pasted into a chat, screenshot or log.
- `VITE_*`, `NEXT_PUBLIC_*`, `REACT_APP_*` and app bundles ship to every user. An admin or service-role key there is `BLOCKED` at every phase.
- Every required variable is set in production and listed in `.env.example` without real values.

### Authorization `[internal]`
- For every handler touching user data, find the line tying the record to the caller. If there is none, that is the finding. Hidden UI is not access control.
- Where the client talks to the database directly, row-level policy is the authorization layer: grep migrations for `USING (true)`, `FOR SELECT TO anon`, `GRANT ... TO public`, then **verify against the live database**, because a later migration can silently reintroduce a dropped policy.

### Build and test `[internal]`
- Clean build from scratch; typecheck and lint clean, or each warning named; lockfile matches the manifest.
- Full suite passes. Report passed, failed and skipped, and **confirm tests actually executed**: an E2E framework with an empty test directory stays green. List tests skipped for more than one release.

### Failure behavior `[beta]`
- Every network call has a timeout and a defined failure behavior; no empty `catch {}` in this diff.
- Visible async work has loading, empty and error states; errors are actionable and leak no stack traces, SQL or internal ids.
- Destructive actions are confirmable or reversible.
- Migrations run against a **copy of production data**, and you can state the rollback. "Restore from backup" counts only if you have restored one.
- Races: state set after unmount, auth listeners firing twice, double submit on payment or booking forms.

### Privacy and legal `[beta]` (`privacy-consent`)
- Privacy Policy and Terms are reachable and hold no placeholder text: grep `placeholder`, `Lorem`, `[Company Name]`, `will define`, `insert`.
- **Named third parties match the actual stack:** host, database, auth, email, payments, fonts, maps/geocoding, AI, error monitoring.
- Consent gates something, and the policy version and time are recorded. Health, biometric, location and children's data need more than a boolean (GDPR Article 9).

### Accessibility `[beta]` (`a11y-contrast`)
- Every icon-only button has an accessible name; audit the call sites, not the primitive.
- Keyboard-operable with visible focus. Contrast computed, including opacity-modified values.

### Commerce `[beta]`, if money changes hands
- A reachable refund and cancellation policy matches what the payment provider enforces; prices, currency and tax are right for the audience.
- No fabricated reviews, testimonials, counts or endorsements.

### Attack your own app `[public]`
For thirty minutes:
- As user A, request user B's records by id. Call authenticated endpoints with no session and with the public key; query tables directly with it.
- Submit a form twice quickly, and with client validation bypassed. Hammer login and signup: does anything rate limit?
- Read the deployed bundle for keys and internal endpoints; try `/debug`, `/admin`, `/test`, `/api`.

### Release mechanics `[internal]`
- Working tree clean, intended commit, CI green and actually gating merges, version tagged, release notes written.
- You know how to roll back and how long it takes. No deploy into a Friday evening or holiday unless it can't wait.

### Maintainability (reported, never blocking)
New dependencies justified against ~20 lines of own code; dead code removed.

## Step 3: report

```
SHIP GATE — <project> · phase: <internal|beta|public> · <platform>

BLOCKED  <check>  — <what is wrong, and the one thing that fixes it>
WARN     <check>  — <the risk being accepted by shipping anyway>
SKIPPED  <check>  — <why it could not be run>
PASS     <n> checks

VERDICT: BLOCKED / SHIP WITH RISK / CLEAR
```

`CLEAR` means zero blocks and zero unexplained skips. Close with the exact next command, or the file and line to fix. If the user skips the gate, name what is being skipped and proceed.

After a deploy that broke something this gate missed, add the item. Delete items that don't apply or sat unchecked for two quarters.

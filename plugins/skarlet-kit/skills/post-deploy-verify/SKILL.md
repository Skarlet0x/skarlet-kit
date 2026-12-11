---
name: post-deploy-verify
description: Verification pass immediately after a deploy or release goes out. Use when the user has just deployed, shipped, released, pushed to production, promoted a build, or asks "did that work" / "is it live" / "should I roll back". Confirms the release is genuinely healthy, verifies privacy and access control against production, and sets the rollback trigger before a problem becomes an incident.
---

# Post-Deploy Verify

A green pipeline means the artifact was delivered. It does not mean the release works. These are the failures that only appear in production: wrong environment variables, broken redirects, stale caches, trackers firing when they shouldn't.

| Working on | Read |
|---|---|
| Complete itemized pass rather than a fast check | `references/post-deployment.md` |
| Telemetry queries for the first hour (group by `release`, strata, LLM checks) | `monitoring-alerting` → `references/playbooks.md` (playbook 9) |
| Rollout mechanics, rollback command, halting a staged release | `ci-cd` → `references/release-strategies.md`, `references/playbooks.md` |
| Something is already broken | `incident-response` |

## First five minutes

In order, from "is it there" to "is it right":

1. **The new version is actually serving.** Compare a version string, build hash, or asset filename against what you just built. Hard refresh with cache disabled. Deploys silently no-op more often than anyone expects.
2. **HTTPS resolves with no certificate warning.**
3. **The primary journey works against production**, performed for real — signup, core action, confirmation. Not a health check.
4. **Console and network on the live site**: no red errors, no failed requests, no CSP violations.
5. **Deep-link a sub-route directly.** Catches a missing SPA rewrite — always found by a user, never by you.
6. **Error rate for the new `release` against the old one.** When events carry `release` (cron and job runs included), group by it and compare concurrently, so no pre-deploy baseline is needed. When they do not, capture the baseline before deploying or the number means nothing.

## Privacy verification — production, fresh incognito, DevTools open

The most-skipped section, and the one regulators actually look at. Not verifiable on localhost.

- **Before touching the consent banner**: no analytics, pixel, or marketing request has fired, and no non-essential cookie is set.
- **Reject** — trackers still don't fire, and the rejection survives a reload.
- **Accept** — trackers now *do* fire. If accept and reject produce identical network traffic, the consent flow is wired to nothing.
- Toggle one category on and one off; confirm the behavior differs.
- **Diff the real network requests against the privacy policy.** Anything requested but not named is a disclosure gap — font CDNs, geocoding, autocomplete APIs called straight from the browser.
- A user record created after the deploy stores the accepted policy version and timestamp.

## Access control verification — against production

- Hit an authenticated endpoint with the anonymous/public key. Confirm refusal.
- From account A, fetch account B's record by id. Must fail server-side.
- Query private tables directly with the public key rather than trusting the policy list.
- Confirm admin routes are closed to a normal logged-in user.

## First hour

Watch for 30-60 minutes, answering four questions: does it do what was expected, how does it compare with the previous release, are people using the changed path, is anything abnormal emerging. Compare within strata (same route, platform, cohort), because a shift in traffic mix can fake a regression.

- Watch for a *new* error signature, not just a higher count. A novel error outranks a slightly elevated familiar one.
- Confirm background jobs, cron, queue consumers and edge functions picked up the new version — they often deploy separately and keep running old code.
- Migrations completed rather than stalling behind a lock.
- Caches serving new assets. A stale CDN entry gives users a half-updated app that no test covers.
- Mobile: crash-free rate for this version specifically; hold the staged rollout until it holds.
- LLM features: the live prompt hash and model id match the release manifest, canary prompts (known-answer smoke prompts) pass, and the refusal and format-failure rates sit in their usual band.
- Cost sanity: API volume, token spend, email sends, storage growth against yesterday. Nothing caught in a retry loop.

## Rollback triggers

Decide these before you need them, because judgment degrades once something is wrong. Roll back early unless a flag can switch the path off; roll back rather than fix forward when any is true:

- Users cannot sign up or log in.
- Data is being written incorrectly or lost.
- Personal data is exposed to the wrong user, or trackers fire without consent.
- Payments fail or double-charge.
- Error rate is materially above baseline and the cause isn't obvious within a few minutes.

Fix forward only when the issue is cosmetic, narrowly scoped, and understood. Have the rollback command ready to paste. If the release included a migration, the plan must cover data — code reverts cleanly, schema does not.

## Close out

State plainly: what shipped, what was verified, what remains unverified, what to watch. An unverified item named is fine. An unverified item implied to be fine is how the next incident starts.

Then update the gate: if this deploy surfaced a failure mode the checklist missed, that item is the most valuable line the list will ever get.

---
name: post-deploy-verify
description: 'Checks right after a deploy. Use when the user has just deployed, released or promoted a build, or asks "did that work", "is it live" or "should I roll back".'
---

# Post-Deploy Verify

| Working on | Read |
|---|---|
| Complete itemized pass rather than a fast check | `references/post-deployment.md` |
| Telemetry queries for the first hour | `monitoring-alerting` → `references/playbooks.md` (playbook 9) |
| Rollout mechanics, rollback command, halting a staged release | `ci-cd` → `references/release-strategies.md`, `references/playbooks.md` |
| Something is already broken | `incident-response` |

## First five minutes, in order
1. **The new version is actually serving.** Compare a version string, build hash or asset filename with what you built, cache disabled; deploys silently no-op.
2. HTTPS resolves with no certificate warning.
3. **The primary journey works against production**, performed for real (signup, core action, confirmation), not a health check.
4. No console errors, failed requests or CSP violations on the live site.
5. Deep-link a sub-route directly, which catches a missing SPA rewrite.
6. Error rate of the new `release` against the old one, compared concurrently. If events carry no `release`, capture a baseline before deploying.

## Privacy, in production, fresh incognito, DevTools open
- Before touching the banner: no analytics, pixel or marketing request, no non-essential cookie.
- **Reject:** trackers still don't fire, also after a reload. **Accept:** they now do. Identical traffic means the consent flow is wired to nothing. Toggle one category and confirm the difference.
- **Diff the real network requests against the privacy policy**, including font CDNs, geocoding and autocomplete APIs called from the browser.
- A user record created after the deploy stores the accepted policy version and timestamp.

## Access control, against production
- An authenticated endpoint refuses the anonymous/public key, and private tables queried directly with that key return nothing.
- Account A fetching account B's record by id fails server-side.
- Admin routes are closed to a normal user.

## First hour (watch 30-60 minutes)
Does it do what was expected, and are people using it? Compare with the previous release within the same route, platform and cohort, because a traffic-mix shift can fake a regression.

- A *new* error signature outranks a slightly elevated familiar one.
- Background jobs, cron, queue consumers and edge functions run the new version; they often deploy separately and keep old code.
- Migrations completed rather than stalling behind a lock; caches serve the new assets.
- Mobile: crash-free rate for this version; hold the staged rollout until it holds.
- LLM features: live prompt hash and model id match the release manifest, canary prompts pass, refusal and format-failure rates are in their usual band.
- Cost against yesterday: API volume, token spend, email sends, storage. Nothing in a retry loop.

## Rollback triggers
Have the rollback command ready to paste. Roll back, unless a flag can switch the path off, when any is true:

- Users cannot sign up or log in.
- Data is being written incorrectly or lost.
- Personal data is exposed to the wrong user, or trackers fire without consent.
- Payments fail or double-charge.
- Error rate is materially above baseline and the cause isn't obvious within a few minutes.

Fix forward only when the issue is cosmetic, narrow and understood. If the release included a migration, plan for the data: code reverts cleanly, schema does not.

## Close out
State what shipped, what was verified, what remains unverified and what to watch. If this deploy surfaced a failure the `ship-gate` checklist missed, add it there.

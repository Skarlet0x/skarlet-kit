---
name: incident-response
description: 'What to do while production is broken, and afterwards. Use for outages, degraded service, fired alerts, bad deploys, corrupted or exposed data, rollback versus fix forward, postmortems and runbooks.'
---

# Incident Response

Stop the bleeding before you understand the wound. Detection is `monitoring-alerting`, rollback mechanics are `post-deploy-verify`, finding the cause is `debugging`.

| Working on | Read |
|---|---|
| Incident flow, decision aids, roles, runbook contents, postmortem template, measures | `references/incident-handbook.md` |
| Finding the mechanism from telemetry, after mitigation | `monitoring-alerting` → `references/debugging-in-production.md` |
| Disclosure duties when personal data is exposed | `privacy-consent` |

## Severity (impact, not technical interest)
- **Critical:** users cannot sign up, log in or complete the core action; data lost or corrupted; personal data exposed; payments failing. Drop everything.
- **Major:** a significant feature is broken or the site is materially degraded. Fix today.
- **Minor:** cosmetic, narrow, or has a workaround. Next release.

Exposure and corruption outrank availability.

## Gates
- **Contain data first.** If bad rows or leaked data are being produced, stop the writer or disable the path and rotate exposed credentials, even at the cost of an outage.
- **Then mitigate with the fastest reversible action:** flag off, roll back, scale or shed load, fail over, maintenance page. Roll back early unless a flag can switch the path off; fix forward only when the issue is cosmetic, narrow and understood. Check that the rollback does not re-run a destructive migration or leave caches and clients on mixed versions.
- **Say something within minutes:** what is broken, who is affected, next update time.
- **Keep a timestamped log from declaration.** One person decides, one change at a time, each written down.
- **Irreversible actions** (dropping data, truncating, force-pushing) wait for a second pair of eyes or a verified backup. Write adjacent finds down and fix them afterwards.
- **Timebox attempts:** if a fix has not worked in the predicted time, use the blunter mitigation.
- **Confirm on the symptom** (SLI, synthetic, user journey), not on deploy status, then wait one short burn window. It is not over while queues and retries are still draining.

## Afterwards
- **Postmortem** within about three working days for user-visible impact above the agreed threshold, any data loss, corruption or exposure, any rollback, or detection by a user instead of a monitor. A small incident gets a 10-line note: times, mechanism, actions.
- **Content:** the four times (started, detected, mitigated, resolved), impact, mechanism from cause to symptom ("unknown" where it is), actions with owner and date. Ask what made the mistake possible, not who was careless.
- **Rank actions by what they prevent:** (1) make the failure impossible, (2) fail loudly and early, (3) detect faster, naming the specific alert or event field, (4) recover faster, (5) document. At least one comes from 1-3; "improve monitoring" is not an action.
- **Add the line to `ship-gate`** when a deploy broke something the gate missed.
- **Every paging alert links to a one-page runbook** with saved queries: confirm it is real, mitigate, escalate, what not to do. Write it the first time the incident is handled and re-validate it when the alert next fires. Drill alerting and restore paths.

## Review output
Severity, the four times, the mitigation and how it was confirmed, the mechanism, and the ranked actions with owners.

---
name: incident-response
description: What to do while production is broken, and what to do afterwards. Use when something is down or degraded in production, users are reporting a problem, an alert has fired, a deploy has gone wrong, data may be corrupted or exposed, or when writing a postmortem, runbook or incident log, or deciding severity, rollback versus fix forward.
---

# Incident Response

Detection is `monitoring-alerting`; rollback mechanics are `post-deploy-verify`; finding the cause is `debugging` (and `monitoring-alerting` → `references/debugging-in-production.md` when the answer is in telemetry). This is the part in between. The governing rule: stop the bleeding before you understand the wound, because every minute spent diagnosing while users are affected is a minute not spent mitigating.

## Reference table
| Working on | Read |
|---|---|
| Incident flow, decision aids, roles, runbook contents, postmortem template, measures | `references/incident-handbook.md` |
| Finding the mechanism after mitigation | `monitoring-alerting` → `references/debugging-in-production.md` |
| Disclosure duties when personal data is exposed | `privacy-consent` |

## Severity (impact, not technical interest)
| | |
|---|---|
| Critical | Users cannot sign up, log in or complete the core action; data lost or corrupted; personal data exposed; payments failing. Drop everything. |
| Major | A significant feature is broken or the site is materially degraded. Fix today. |
| Minor | Cosmetic, narrow, or has a workaround. Next release. |

Exposure and corruption outrank availability: an app that is down is a bad afternoon, one leaking personal data is a legal event.

## Gates
- **Mitigate first** with the fastest reversible action: flag off, roll back, scale or shed load, fail over, maintenance page. Roll back early unless a flag can switch the path off, because rollback is the cheap option and diagnosis can happen at leisure. Fix forward only when the issue is cosmetic, narrow and understood.
- **Contain data before availability.** If bad rows or leaked data are being produced, stop the writer or disable the path, and rotate exposed credentials. A partial outage that writes bad rows is worse than a clean one that writes nothing.
- **Confirm on the symptom** (SLI, synthetic, user journey), not on deploy status, then wait one short burn-window to see it reset.
- **Say something within minutes:** what is broken, who is affected, next update time. Silence causes the second incident.
- **Keep a timestamped log from declaration**, because memory reconstructs a tidier story and the log is the only reliable postmortem input.
- **One person decides, one change at a time**, each written down with its timestamp, so nobody loses track of what is live. Even solo, name the role you are in.
- **Reversible actions only without a second pair of eyes or a verified backup**: dropping data, force-pushing, truncating happen under pressure, which is when irreversible mistakes get made. Write adjacent finds down; fix them afterwards.
- **Timebox attempts:** if a fix has not worked in the predicted time, fall back to the blunter mitigation.
- **Postmortem** within about three working days for user-visible impact above the agreed threshold, any data loss, corruption or exposure, any rollback, or detection by a user instead of a monitor. A small incident gets a 10-line note covering times, mechanism and actions.
- **Postmortem content:** the four times (started, detected, mitigated, resolved), impact, mechanism from cause to symptom (say "unknown" where it is), what went well, actions with owner and date. Start-to-detect is usually the most actionable number because it is a monitoring gap you can close.
- **Blameless means asking what made the mistake possible**, because "I was careless" produces no change while "no confirmation on a destructive action and no staging parity" produces two. Push past the first plausible cause.
- **The output is a change, ranked by how many future incidents it prevents:** (1) make the failure impossible, (2) fail loudly and early, (3) detect faster, naming the specific alert or the dimension to add to events (a generic "improve monitoring" never happens), (4) recover faster (runbook, scripted rollback, flag), (5) document. At least one action comes from 1-3.
- **Add the line to `ship-gate`** when a deploy broke something the gate missed; that is the loop this kit is built around.
- **Every paging alert links to a one-page runbook plus saved queries**: how to confirm it is real, how to mitigate, how to escalate, what not to do. Write it the first time the incident is handled; a runbook nobody has followed since it was written is fiction, so re-validate it when the alert next fires.

## Top pitfalls
1. Understanding the wound while users bleed.
2. Fixing forward a "small" bug while data is corrupt.
3. A rollback that re-runs a destructive migration or leaves caches and clients on mixed versions.
4. Declaring done when the dashboard is green but queues and retries are still draining.
5. Postmortem as ceremony, or actions without owner and date.
6. Alerting and restore paths never drilled.

## Review output
State severity, the four times, the mitigation and how it was confirmed, the mechanism (or "unknown"), and the ranked actions with owners. Name the reference sections applied.

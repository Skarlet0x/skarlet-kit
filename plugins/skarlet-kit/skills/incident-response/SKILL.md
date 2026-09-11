---
name: incident-response
description: What to do while production is broken, and what to do afterwards. Use when something is down or degraded in production, users are reporting a problem, an alert has fired, a deploy has gone wrong, or when writing a postmortem or runbook after the fact.
---

# Incident Response

Detection is `monitoring-alerting`; rollback mechanics are `post-deploy-verify`; finding the cause is `debugging`. This is the part in between — and the rule that governs all of it:

**Stop the bleeding before you understand the wound.** Diagnosis is a luxury you buy with mitigation. Every minute spent understanding a failure while users are affected is a minute you chose not to spend fixing it.

## First five minutes

1. **Mitigate.** Roll back, disable the feature flag, scale up, fail over, put up a maintenance page. Take the fastest action that stops user impact, even if you do not yet know why.
2. **Confirm the mitigation worked.** Check the symptom, not the deploy status.
3. **Say something.** A one-line status — what is broken, who is affected, that someone is on it — costs nothing and prevents the second incident, which is everyone asking whether anyone noticed.
4. **Start a log.** Timestamped, as you go. Memory reconstructs a tidier story than what happened, and the log is the only reliable input to the postmortem.

**Rolling back is not an admission of failure, it is the cheap option.** Roll back early and diagnose at leisure. Fix forward only when the issue is cosmetic, narrowly scoped, and understood — the rollback triggers in `post-deploy-verify` are the checklist.

## While it is ongoing

- **One person decides.** Even solo, be explicit about which thing you are trying, so you do not half-apply three fixes and lose track of what is live.
- **Change one thing at a time**, and write down each change with its timestamp. Incidents where nobody can say what is currently deployed are how a small outage becomes a long one.
- Prefer reversible actions. Never take a destructive action — dropping data, force-pushing, truncating a table — during an incident without a second pair of eyes or a verified backup. The pressure to act fast is precisely when irreversible mistakes get made.
- Resist the urge to fix adjacent things you notice. Write them down; do them after.
- Timebox: if a fix attempt has not worked in the time you predicted, fall back to the blunter mitigation.
- **Check whether data is being corrupted**, not just whether the service is up. A partial outage that writes bad rows is worse than a clean one that writes nothing — stopping writes is sometimes the right mitigation.

## Deciding severity

Severity is user impact, not technical interest:

| | |
|---|---|
| **Critical** | Users cannot sign up, log in, or complete the core action. Data is being lost or corrupted. Personal data is exposed. Payments failing. Drop everything. |
| **Major** | A significant feature is broken, or the site is materially degraded. Fix today. |
| **Minor** | Cosmetic, narrow, or with a workaround. Next release. |

Data exposure and data corruption outrank availability. An app that is down is a bad afternoon; an app leaking personal data is a legal event — see `privacy-consent` for what disclosure may require.

## After it is over

Write the postmortem while it is fresh, even solo, even for a small one. **The output is not a document, it is a change** — a new gate item, an alert, a test, or a removed sharp edge.

Cover:

- **Timeline** — when it started, when it was detected, when it was mitigated, when it was resolved. The gap between *started* and *detected* is usually the most actionable number in the whole document, because it is a monitoring gap you can close directly.
- **Impact** — who was affected, how many, for how long, and what they experienced.
- **The mechanism** — cause to symptom. If you cannot trace it, say so explicitly rather than implying closure.
- **What went well.** Not a morale exercise: the things that worked are the ones to invest in.
- **Actions**, each with an owner and a date. An action list with neither is a wish list.

### Blameless, and why it is not politeness

Blameless means asking *what made this mistake possible* rather than *who made it*. It is not kindness — it is the only version that produces fixes. "I was careless" generates no change; "there was no confirmation on a destructive action, and no staging parity to catch it" generates two. Human error is a starting point for investigation, never a root cause.

Push past the first plausible cause. "Bad config was deployed" is a symptom; "config is not validated at startup and differs silently between environments" is a cause you can fix.

## What to actually change

Rank by how many future incidents each prevents:

1. **Make the failure impossible** — a constraint, a type, a removed capability.
2. **Make it fail loudly and early** — validation at startup, a `NOT NULL`, a test.
3. **Detect it faster** — the alert that would have caught it. Add this *specifically*; a generic "improve monitoring" action never happens.
4. **Recover faster** — a runbook, a scripted rollback, a feature flag.
5. Document it. Weakest option, and the one teams default to.

**Add the item to `ship-gate`.** A deploy that broke something the gate did not catch produces the most valuable line that list will ever get — that is the loop this kit is built around.

## Runbooks

Every alert that pages should link to one. A runbook is short and operational: how to confirm it is real, how to mitigate, how to escalate, what *not* to do. Write it the first time you handle the incident, while you still remember what was non-obvious. A runbook nobody has followed since it was written is fiction — check it when the alert next fires.

# Incident handbook

Extends the `incident-response` SKILL.md gates. This file = decisions, flow, postmortem method, failure signatures. Detection and queries: `monitoring-alerting` → `references/debugging-in-production.md` (DP). Rollback mechanics: `post-deploy-verify`.

## Incident flow (solo-adapted)
1. **Declare + classify** (impact, not interest): Critical = signup/login/core action broken, data loss/corruption, personal-data exposure, payments failing. Major = significant feature broken/degraded. Minor = cosmetic/workaround. Exposure and corruption outrank availability.
2. **Contain data first:** if bad rows or leaked data are being produced, stop the writer/disable the path before anything else. Revoke/rotate exposed credentials. Exposure → notify decision (see `privacy-consent`; legal clocks run from awareness).
3. **Mitigate with the fastest reversible action.** Order of preference: kill-switch/flag off → rollback → scale/shed load/rate-limit → fail over/static fallback → fix forward (only if cosmetic, narrow, understood). Roll back early unless a flag can switch the path off. If a migration shipped, plan for data: code reverts, schema does not; prefer expand/contract so old code runs on new schema.
4. **Confirm on the symptom** (SLI/synthetic/user journey), not the deploy status. Wait one short-window length to confirm reset.
5. **Status line** within minutes: what, who affected, mitigation under way, next update time. Status page/banner for Major+. Update on the promised cadence even if "no change".
6. **Timestamped log** from the start (UTC): observations, hypotheses, actions with exact commands, who. One person decides; one change at a time; record what is live.
7. **Diagnose** after mitigation using the core analysis loop (DP). Timebox each attempt; if it fails to work in the predicted time, fall back to the blunter mitigation.
8. **Resolve:** symptom gone, dependents drained (queues, retries, caches, failed jobs reprocessed), data reconciled, alert reset. Decide who cleans up what.
9. **Postmortem** within ~3 working days while memory is fresh (criteria below).

## Decision aids
| Situation | Default |
|---|---|
| Bad deploy, no flag | roll back now, diagnose later |
| Bad deploy, flag covers path | flag off, then examine; rolling back is optional |
| Dependency down | degrade/fallback + status; do not retry-storm; check timeouts and pool saturation |
| DB under load | shed/queue writes, kill runaway queries, cap pool; no schema changes live |
| Suspected corruption | stop writes, snapshot/backup first, then repair on a copy; second pair of eyes before destructive SQL |
| Secret leaked | rotate first, then audit use; history rewriting is secondary |
| Cost runaway (LLM/loop/retry) | hard stop via spend cap or kill-switch; fix cause after |
| Unknown cause, impact ongoing | reduce blast radius (disable feature, block cohort) over speculating |
Never during an incident: destructive actions without verified backup and a second check; "while I'm here" fixes; three simultaneous fixes. Write adjacent finds down.
Reduce pressure errors: paste-ready rollback commands are prepared before deploys; irreversible commands get echoed back and confirmed with the target environment named.

## Roles when solo vs with help
Solo: be explicit which role you are in (commander: decides; operator: types; scribe: logs). Switch deliberately. With a second person: they scribe and challenge; commander never types. Escalate when 2 attempts fail or impact crosses a severity line.

## Runbooks
One page per paging alert, written the first time handled. Contents: what the alert means to the user; confirm-it's-real query link (pre-filtered); likely dependencies; mitigations in order (with exact commands); rollback command; what NOT to do; owner/escalation; saved queries. Exhaustive runbooks go stale and wrong docs are worse than none; instrumentation is the best documentation. Re-validate when the alert next fires; delete if unused after a year. (Majors ch8)

## Postmortem
**Trigger criteria (agree in advance):** user-visible impact above threshold, any data loss/corruption/exposure, any rollback or manual intervention, detection by a user not a monitor, resolution slower than threshold, near-miss with high potential. Any stakeholder may request. (https://sre.google/sre-book/postmortem-culture/)
**Blameless:** assume good faith with the information available; ask what made the error possible and what information was missing. "Human error" and "be more careful" are starting points, never causes. Push past the first plausible cause with repeated "what allowed that".
**Template (one page, plain language):**
1. Summary and severity; impact (who, how many, how long, what they saw; data affected).
2. Times: started, detected, mitigated, resolved; compute time-to-detect and time-to-mitigate. Start→detect is the most actionable number.
3. Timeline from the incident log and telemetry, not memory.
4. Mechanism: causal chain trigger → contributing conditions → symptom. State "unknown" explicitly where it is.
5. Detection: what noticed it; which alert should have; why not.
6. What went well / where we got lucky.
7. Actions on the ladder with owner and date: (1) make impossible, (2) fail loudly and early, (3) detect faster (the specific alert/field; "add the dimension"), (4) recover faster (flag, script, runbook), (5) document. At least one action from 1-3. Add the ship-gate line.
8. Link: PRs, queries, alert changes.
**Review:** completeness of data, impact, depth of cause, action priority; share; archive. Track share of incidents closed "cause unknown": it should fall as fields are added. Finding more incidents and near-misses is a good sign. (Majors ch19; SRE book)
**Small incidents:** a 10-line note is enough; skip nothing from items 2, 4, 7.

## Measures
MTTD, MTTR, change failure rate (Huyen ch10). If CFR unknown, the platform is not observable enough; rising CFR points to the eval/test gate before the monitor. Time from code written to in production is a health metric; batching changes inflates it and breaks debuggability. (Majors ch11, ch21)

## Detect (review of incident hygiene)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Postmortem lists "human error"/"careless" as cause | read mechanism | blame → ask what made it possible |
| Actions without owner/date, or only "improve monitoring" | action list | wish list → specific alert/field, owner, date |
| No ship-gate/test/alert change from a deploy-caused incident | diff after incident | loop open → add gate item |
| No incident log | files/notes | memory story → start log at declaration |
| Start→detect long, detection by user | timeline | missing symptom alert → add SLI/synthetic |
| Rollback command not documented pre-deploy | deploy notes | slow mitigation → paste-ready command |
| Paging alert lacks runbook link | alert annotations | add one-page runbook |
| Migration with no down path | migration files | irreversible → expand/contract, backup, rehearsed restore |
| Same incident class recurs | postmortem index | weak actions → move up the ladder |
| Status updates absent | comms record | silence → status line template |
| Backups never restored | restore drill record | unproven backup → restore test |
| Production access via shared admin creds/no audit | access config | uncontrolled actions → named roles, audit |

## Pitfalls (distilled)
- Understanding the wound while users bleed.
- Fixing forward a "small" bug while data is corrupt.
- A rollback that re-runs a destructive migration or leaves caches/clients on mixed versions.
- Declaring done when the dashboard turns green but queues and retries still drain.
- Postmortem as ceremony: the output is a change.
- Drills never run: untested alerting and restore paths fail in real events.
- Reflexive rollback is glass-castle behaviour only for teams with flags, canaries and fast queries; without them, roll back early. (Majors ch3, ch11, *derived*)

## Further depth
Google SRE book postmortem culture https://sre.google/sre-book/postmortem-culture/ and workbook postmortem chapter https://sre.google/workbook/postmortem-culture/ ; Majors ch3, ch8 (runbooks), ch11, ch19; Huyen ch10 (MTTD/MTTR/CFR); `post-deploy-verify`, `privacy-consent`, `ship-gate`.

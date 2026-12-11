# Debugging in production

Complements the `debugging` skill (reproduce/bisect/hypothesise), which stays. This file = the data-driven loop when the failure lives in production and the answer is in telemetry. Gates: see the `monitoring-alerting` SKILL.md Gates. Precondition: events carry `release`, `request_id`, tenant/user, flags (events-and-instrumentation.md).

## Core analysis loop (Majors ch8)
1. **Overall view:** plot the SLI/latency/error for the window; find when it changed (start time to the minute).
2. **Verify the change is real:** compare against same hour yesterday/last week, same release stratum; rule out regression to the mean, traffic-mix shift, one noisy tenant, synthetic traffic, deploy marker.
3. **Search dimensions, do not guess them:** take events inside the anomaly vs baseline; for each field compute share inside vs outside; sort by difference (automate this "diff all dimensions" query; do it by hand with group-by on release, route, tenant, platform, region, flag, error_class, dependency, model_id, app version). Look at raw sample rows too.
4. **Filter to the strongest dimension and repeat** until one more split explains nothing. Stop when the remaining set is homogeneous enough to read a handful of traces end to end.
5. **Name the mechanism** (cause → exact symptom) before touching code. If the dimension is correlated with another (e.g. release × platform), split once more to separate them.
Exit criteria: a falsifiable prediction ("if this is the new query plan, p95 on route X for release R only will fall after the index/rollback").

## Anti-patterns (the failure signatures of dashboard debugging)
- Flipping dashboards looking for a graph that wiggles at the same time (confirming a hunch; correlation-hunting over pre-chosen dimensions).
- Starting from "the last time this happened it was X" and checking only X. Runbooks written for yesterday's cause mislead on novel failures. (Majors ch2, ch8)
- Copy-pasting request ids between tools; instrument so one query yields the trace.
- Fix for the symptom while the cause remains = two problems (Majors ch2).
- Adding a custom metric now to see tomorrow: too late. Add the field to the event and ship it as the first step ("instrument first when paged"), then query. (Majors ch10, ch19)
- Debugging at line level through telemetry. Observability finds WHERE (service/route/dependency/cohort); then use debugger/profiler/repro test for code logic; copy context (inputs, flags) from the traced request into a local repro. (Majors ch11)

## First questions by symptom class
| Symptom | First group-by / check | Typical findings |
|---|---|---|
| Errors up | `release`, `error_class`, route | new release; one dependency; one tenant payload |
| Latency up, errors flat | route, `db_ms` vs `outbound_ms` vs own time; cold-start flag | slow query, pool wait, cold starts, one dependency |
| Only some users | tenant, plan, platform+app version, region, flag, locale | stale client, one shard, flag cohort, data-shape |
| Only at certain times | hour, concurrent-request count, batch/cron overlap | job collision, quota reset, pool exhaustion |
| Gradual degrade | release over weeks, payload size, table size, memory field | leak, unbounded growth, missing index at volume |
| Works locally, fails prod | env, config, data volume/shape, permissions/role, dependency version, build mode | see `debugging` skill list |
| Intermittent | retry_count, concurrency, ordering, clock/timezone, cache state | race, double submit, stale cache |
| Cost spike | tokens/cost by route, prompt hash, loop count, retry count | prompt grew, loop cap hit, retries amplify, one user |
| LLM output got worse | `model_id`, `prompt_hash`, index version, input length/lang, refusal/format-fail rate | silent provider update, prompt edit, retriever decay |
| Telemetry silent | heartbeat, per-function volume, ingestion errors | pipeline dead, sampler misconfigured, secret rotated |

Check first: is the version I think is running actually running (compare `release` on live events with the build you shipped); are workers/crons/edge functions on the old code. (debugging skill; Majors ch11)

## Techniques

### Release comparison
**Use when:** any regression after deploy. **How:** group the metric by `release` side by side, same time-of-day, same route set; compare within strata, not totals. Include old release instances still draining. **Verify:** after rollback/fix the new group-by line returns to old line. **Pitfall:** comparing against yesterday during a traffic-mix change.

### Tail drill-down
**Use when:** p99 bad, p50 fine. **How:** filter `duration_ms > p99 threshold`; diff all dimensions vs rest; read 3-5 raw events and their traces. **Pitfall:** averaging hides it; the "142nd slowest user" question needs per-user fields on events.

### Per-tenant isolation
Group by tenant/shard; a cohort at 100% failure hides under a good aggregate; shared-pool noisy neighbour: one tenant's slow backend fills a fixed worker/connection pool and slows everyone. Fix path: per-tenant throttle + timeouts + isolating pool; verify with per-tenant p95 under injected load. (Majors ch3)

### Pool-saturation cascade
Signature: all routes slow, db wait time or queue-wait field rising, concurrent in-flight == pool size. Cause: one slow dependency holds workers. Fix: timeout shorter than the pool-drain budget, bounded queue with shed-load, circuit breaker only where a pool can exhaust. Check by capturing in-flight count and wait ms in each event.

### Test in production safely
Feature flag + subset of traffic + flag value on the event; compare flagged vs unflagged within same release. Staging cannot replicate production's data and concurrency; do not delay diagnosis waiting for parity. (Majors ch3-4, ch11)

### Reproduce from a trace
Copy the failing event's inputs and flags into a local failing test (see `debugging`/`tdd-loop`). Redact before saving: production payloads are personal data.

### Hypothesis log
Write down each hypothesis, the query that would falsify it, and the result. Changes tried in order with timestamps (also see `incident-response` → `references/incident-handbook.md`). Fixes proved only when the mechanism explains the exact onset time and the exact affected cohort.

## Post-deploy watch (merger watches for 30-60 minutes)
Four questions: (1) does it do what was expected, (2) vs previous release, (3) are people using it, (4) anything abnormal emerging. Ship one coherent change at a time: batching is the largest cause of undebuggable breaks. Full verification pass: see `post-deploy-verify` and playbooks.md, playbook 9. (Majors ch11)

## Error-tracker triage (client and server)
Group by fingerprint; sort by users affected × recency; a NEW fingerprint outranks a bigger old one; tag with release; confirm source maps/symbols resolved (unreadable stacks = useless); attach `request_id`. Confirm the tracker itself receives a deliberate test error per environment.

## Detect (what a reviewer or investigator looks for)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Postmortem says "root cause unknown" or "likely" | read mechanism section | telemetry gap → add the field in the fix PR |
| Fix PR changes behaviour with no new observability | diff has no event field/alert | no "how will I know" → require line in PR |
| Investigation started from a dashboard screenshot with no query | thread/notes | confirmation bias → run diff-all-dimensions query |
| Same incident class twice | incident log | prior action was documentation → move up the action ladder |
| Release field constant/null across a deploy | group-by release | stamp missing → fix build injection |
| Debug logging added to prod and left | grep new `debug`/`print` in diff, log volume jump | temporary debug → remove, replace with a field |
| Heisenbug "fixed" by adding a retry | diff adds retry/sleep around call | masks race → find the hidden variable |
| Staging "all green" used to dismiss prod report | notes | non-replicable parity → query prod events |
| Flag state not on events during a flag-driven incident | query for `flags` field | untestable combinations → add flag snapshot to event |

## Pitfalls (distilled)
- Debugging by longest-tenured person's memory; heroics do not scale and leave no trail.
- Chasing the biggest bump rather than the first; the first error in the sequence is usually causal.
- Dimension sprawl without a hypothesis: with enough fields something differs by chance; confirm with a second window/holdout before acting.
- Treating observability as line-level tracing; costs 1-10x the system.

## Further depth
Majors ch2-3 (why dashboards fail; Parse), ch8 (analysis loop), ch10-11 (instrument first; observability-driven development), ch19 (telemetry gaps). Huyen ch10 (metrics → logs → correlate). Bruce ch2-3 (confirm effects).

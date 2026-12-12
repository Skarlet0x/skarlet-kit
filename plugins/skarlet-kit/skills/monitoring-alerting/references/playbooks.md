# Playbooks: monitoring, alerting, production investigation

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Details live in sibling files: events-and-instrumentation.md (EI), slo-and-alerting.md (SA), debugging-in-production.md (DP), telemetry-cost-and-privacy.md (TC), `incident-response` → `references/incident-handbook.md` (IH).

## 1. Instrument a new service or edge function
**Goal:** one wide event per invocation on every path, correlated, scrubbed, release-stamped.
**Inputs:** entrypoints list; existing logger/telemetry sink; build id source; PII fields handled; whether other services call it.
1. Locate or create the shared event wrapper (`withEvent(handler)`) and the field-name constants file. One wrapper for all entrypoints; default: create it. Check: every entrypoint imports it.
2. Wrapper: init map with `event_name, service, app, env, release, region, request_id (accept trusted inbound else mint), ts_server, start`. Check: id appears in response header and error body.
3. Append fields as work happens: user/tenant (pseudonymous), route, DB count/ms, outbound count/ms per dependency, cache hit, flags, payload sizes, resource/time-limit proximity. Check: ≥20 fields on a sample event.
4. (order matters) Emit in `finally`/error boundary with `status, error_class, duration_ms`. Telemetry send is async, buffered, exception-swallowing, with drop counter. Check: kill the sink; request still succeeds and latency unchanged.
5. Propagate id on all outbound calls and enqueued jobs. Check: follow one id across two hops in the store.
6. Scrub at emit: allowlist; truncate strings; no bodies/headers/tokens. Check: scan 100 events for secrets/emails.
7. Trigger each path (200, 4xx, thrown, timeout, auth fail); confirm one event each. Compare count vs platform access log.
8. Set `is_synthetic` support; add absence floor for the function's volume if traffic steady.
9. Add the tests: wrapper emits on throw; scrub test; field-constants test. Add the CI check "all entrypoints import wrapper" (allow-file for exceptions).
**Common mistakes:** emit only on success → move to finally. Per-function logging → boundaries only. Ids in metric labels → on events. Awaiting telemetry in request path → buffer.
**Done when:** each path produces one scrubbed event with release+request_id; sink-down test passes; one query answers "slowest 1% by route and release".
**Sources:** Majors ch5-7, ch11, ch16, ch18.

## 2. Minimum monitoring for a small app (order matters: each step is worth more than the next)
**Goal:** know within minutes when the primary journey breaks; know when monitoring itself breaks.
**Inputs:** the one journey that matters; where the owner reliably looks (phone push); hosting platform limits.
1. Error tracking on client and server, external to your backend; deliberate test error in each environment, confirm receipt, release tagged, source maps resolved.
2. Wide event (Playbook 1) on server entrypoints; client errors/actions with server receive time.
3. Synthetic check of the real journey (not a health ping), tagged `is_synthetic`, from outside your infrastructure, alert to a channel that reaches you. Test delivery.
4. Absence alerts: last-success on every cron/job; telemetry heartbeat.
5. Event-based SLI for the journey with min-event gate; burn alerts per Playbook 3.
6. Telemetry budget, retention per class written down (TC).
7. Sampling only when forced.
Managed platform: add alerts only for limits you control (DB connections, function quota, storage, certificate/domain expiry, spend ceiling). Skip host dashboards.
**Common mistakes:** uptime ping that returns 200 from a static page; alerts to email nobody reads; error tracker never verified; cron monitored by the same scheduler that dies.
**Done when:** each step has a recorded drill (break it on purpose → alert received); "what can fail silently today" list written.
**Sources:** Majors ch9, ch12, ch18, ch22; kit monitoring-alerting minimum setup.

## 3. Define an SLO and burn-rate alerts
**Goal:** a defensible target and alerts that page only on real user pain.
**Inputs:** journey; 30 days of events or traffic estimate; dependency limits; who acts and how fast.
1. Choose the SLI as good/valid events: valid = user-initiated requests of the journey, excluding synthetic/bot/health; good = success AND duration ≤ bound (bound from observed p90 plus what users tolerate). Check: query returns plausible ratio on last 30 days.
2. Choose target ≤ 99.9-99.95% for a solo app and ≤ the weakest hard dependency. Compute budget in minutes and in events. Write the budget policy (burning → reliability first).
3. Compute expected events per window at typical traffic by time-of-day; set minimum-event gate; decide traffic floor under which burn alerts become tickets.
4. Create alerts: page 14.4× (1 h long / 5 min short), page 6× (6 h / 30 min), ticket 1× (3 d / 6 h); fire on both windows. Alternative Majors baseline 1/4 pairs (1→4 h, 6→24 h). Burn computed proportionally. Check: replay last 30 days; list fires; each fire should map to something real.
5. Add per-tenant/platform SLI panel; add alert link pre-filtered on `route`+`release`.
6. (order matters) Run in low-priority beside existing cause alerts until one catches what causes missed; then delete the cause alerts.
7. Drill: inject errors in staging/canary traffic, confirm page within expected time and reset after stop.
8. Write the repeat rule: second fire in a day = incident.
**Common mistakes:** latency ignored in SLI; 99.99 for a one-person app; raw % over quiet windows; `for:` clause; "budget 30% left" alert.
**Done when:** replay shows ≤ ~1 false page/month, a seeded brownout (1-2% for 20 min) pages, an SLO doc records SLI query, target, windows, gate, policy.
**Sources:** https://sre.google/workbook/alerting-on-slos/ ; Majors ch12-13; Bruce ch2-3.

## 4. Investigate a production problem (core analysis loop)
**Goal:** a proven mechanism, not a plausible patch.
**Inputs:** symptom, first-noticed time, affected cohort if known, current release, event store access.
1. (order matters) Mitigate first if users are hurting (IH). Note `release` serving now; verify the version actually running.
2. Find onset to the minute on the SLI/error/latency; overlay deploys, flag changes, cron runs, provider incidents.
3. Verify real: same-hour baseline, same stratum, exclude synthetic; second window before concluding.
4. Run diff-all-dimensions: inside-anomaly vs outside; group-by release, route, tenant, platform, flag, error_class, dependency, model_id. Pick strongest; filter; repeat until homogeneous.
5. Read 3-5 raw events/traces in the filtered set; copy inputs to local repro (failing test, redacted).
6. State mechanism and a falsifiable prediction; test via flag/rollback/targeted fix on a slice; compare slice vs control.
7. Fix PR also adds the field/alert that would have shortened this; add regression test.
8. Confirm in production: the line on the release group-by returns to baseline; keep watching one more window.
**Common mistakes:** dashboard flipping; fix before mechanism; no field added; accepting a correlation without splitting.
**Done when:** mechanism explains onset time and cohort; prediction confirmed; telemetry gap closed.
**Sources:** Majors ch2, ch8, ch10-11; kit `debugging` skill.

## 5. Handle an incident end to end
See IH "Incident flow". Compressed: declare severity → mitigate fastest reversible action → confirm on the symptom → status line → timestamped log → one change at a time → resolve → postmortem within days (Playbook 6). Data corruption/exposure outranks availability; stop writes if needed. Done when symptom gone on the SLI, status posted, log saved, postmortem scheduled.

## 6. Write a postmortem
See IH "Postmortem" for the template. Steps: trigger check → collect events/timeline from log and telemetry (not memory) → compute the four times (start, detect, mitigate, resolve) → mechanism chain → contributing factors via "what made this possible" → what went well → actions ranked on the ladder with owner+date, including "add the dimension" and the gate/ship-gate line → review → store. Done when every action is a ticket/PR with owner and date and at least one action is rank 1-3.

## 7. Add LLM-feature telemetry
**Goal:** every model call is attributable by version, cost, quality and replayable on failure.
**Inputs:** call sites; provider alias vs pinned model; RAG stages; agent loops; privacy constraints.
1. Wrap all model calls in one client function emitting `llm.call` (EI fields): returned `model_id`, prompt id+hash, params, tokens in/out/cached, cost at emit, TTFT/total, stop reason, retries, format-valid, refusal flag. Check: no call site bypasses the wrapper (grep SDK imports).
2. Agent runs emit `agent.run` with iterations, cap-hit, tool calls with status/duration, total cost. Check: cap hit produces an alert-able field.
3. RAG: per-stage ms, k, top score, zero-result flag, returned ids, index/embedding version. Triage order when answers are wrong: ingestion/staleness → retrieval → generation.
4. Capture content (final prompt, retrieved ids, tool outputs, completion) to a restricted store: sampled + all failures, short retention, redaction, access role. Check: replay one failure from the capture.
5. Cost: exact counter for spend ceiling in call path; events for analysis; budget alert at e.g. 50/80/100% of monthly cap plus per-user daily ceiling; per-request cost p95 panel.
6. Quality in production: sample N real outputs/day, score with the offline rubric (async, own budget), slice by prompt version; human-read a handful weekly. Track user signals: regenerate, abort, thumbs, escalation.
7. Drift/guards: alert on prompt_hash != release manifest, new `model_id`, refusal/format-failure band shift, length distribution shift, retrieval top-score decay.
8. Canary prompts after each deploy and daily; tagged `is_synthetic`.
9. SLO: availability+latency as usual (TTFT bound for streamed UI); quality as a rate from the scored sample; do not page on quality, ticket it.
**Common mistakes:** logging only text; alias model silently updating; cost estimated from token count without rate table version; quality only in offline eval.
**Done when:** one trace shows prompt version→retrieval→tool→completion with tokens/cost; killing the provider sets an alert; a cost spike is attributable by route/prompt within one query.
**Sources:** Huyen ch10; Aryan ch7; Majors ch11; llmops-eval skill.

## 8. Control telemetry cost
**Goal:** cut volume/cost without losing tail visibility or privacy.
1. (order matters) Measure: volume and cost by source/`event_name`/service; top 3 explain most. Check: bill alert exists.
2. Remove: debug/hot-loop emits, duplicate narrative logs, body capture, high-cardinality metric labels.
3. Shrink: truncate fields, hash blobs, drop unused fields (check query usage), shorten raw retention, keep rollups.
4. (order matters) If still over: keyed sampling per TC (errors/slow 100%, outlier cap, `sample_rate`, trace-consistent). Reweight dashboards.
5. Verify: weighted counts vs platform request count; an injected error is kept; SLO denominators unchanged.
6. Set budget alert and revisit monthly.
**Mistakes:** sampling first; sampling before error known; billing from sampled data.
**Done when:** spend down, error/tail coverage 100%, retention table recorded.
**Sources:** Majors ch15-17, ch20.

## 9. Verify a deploy in its first hour
**Goal:** know the release works from telemetry, plus the privacy/access checks of `post-deploy-verify`.
**Inputs:** release id, previous release id, rollback command, rollback triggers (decided before deploy), flags.
1. (order matters) T+0: events show new `release`; all workers/cron/edge functions on it (group-by release by service); old release draining only.
2. T+5: primary journey performed for real on production; synthetic green.
3. T+5-15: group-by release for error rate, p95/p99, db_ms, memory, cost; compare within strata; novel `error_class`/fingerprint check (new signature outranks a slightly higher familiar one).
4. LLM: prompt hash and model id match manifest; canary prompts pass; refusal/format-failure band normal.
5. T+15-60: usage (are people using the changed path), abnormal conditions, migration finished (no lock stall), caches serving new assets, mobile crash-free for this version, cost/volume vs yesterday.
6. Decide: roll back early unless a flag can switch the path off; apply rollback triggers literally.
7. Close out: shipped / verified / unverified / watch list; add gate line if a miss surfaced.
**Mistakes:** judging by aggregate (hides cohort), no `release` field, no baseline, watching only errors.
**Done when:** four questions answered with queries saved; watch window ended with an explicit statement.
**Sources:** Majors ch11; `post-deploy-verify`; Aryan ch4.

## Detect (playbook-level review)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| New service shipped without event wrapper | grep entrypoints | Playbook 1 |
| Monitoring claims "done" with no drill record | ask for test-error/alert drill evidence | Playbook 2 steps 1,3 |
| SLO doc missing SLI query, window or policy | read doc | Playbook 3 |
| PR with behaviour change lacking observability line | diff/PR text | require "how will I know" |
| Incident closed with no postmortem or no gate update | incident log | Playbook 6 |

## Further depth
Majors ch5-8, ch11-13, ch16-18; Huyen ch10; Aryan ch7; SRE workbook https://sre.google/workbook/alerting-on-slos/ ; postmortems https://sre.google/sre-book/postmortem-culture/

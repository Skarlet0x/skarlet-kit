---
name: monitoring-alerting
description: 'Designing, choosing, brainstorming or reviewing observability: instrumentation, wide structured events, request ids, traces, metrics, logs, SLIs/SLOs, error budgets, burn-rate alerts, paging, runbooks, synthetic checks, heartbeats, sampling, telemetry cost and retention, production debugging, post-deploy watch, drift, LLM/agent telemetry. Use for "how do I know if this breaks", noisy pager, silent failures, uptime, error tracking, OpenTelemetry, Sentry, Grafana.'
---

# Monitoring & Alerting

Two failures dominate: alerting on causes instead of symptoms (pages for things no user noticed), and no alert on the thing that silently degrades (a stopped pipeline, a stale model, a queue filling faster than it drains). Both end with a customer finding the outage. The governing question for every alert: if this fires at 3am, is a human needed and do they know what to do? If either answer is no, it is a dashboard entry. Telemetry is events first: one wide structured event per unit of work, with metrics as exact counters and saturation gauges, and traces as linked events.

## Reference table
| Working on | Read |
|---|---|
| Event shape, fields, request-id propagation, metrics' role, what to measure per system type, LLM/ML fields, drift | `references/events-and-instrumentation.md` |
| SLI/SLO, burn-rate windows, low traffic, alert admission, routing, synthetic checks, dashboards | `references/slo-and-alerting.md` |
| Investigating a production problem from telemetry | `references/debugging-in-production.md` |
| Sampling, retention, cost, redaction, erasure, fate-sharing | `references/telemetry-cost-and-privacy.md` |
| Task recipes (instrument, minimum setup, SLO, investigate, LLM telemetry, cost, deploy watch) | `references/playbooks.md` |
| Incident flow, severity, postmortem | `incident-response` → `references/incident-handbook.md` |

## Intake
1. What is the primary user journey, and what does "broken" look like to the user (errors, slowness, wrong answers, stale data)?
2. Runtime shape: managed/serverless, long-running service, cron, client app, desktop, local model?
3. Multi-tenant or shared datastore (per-tenant SLI, `app` field)?
4. Where will a human reliably see a page, who acts, how fast?
5. Traffic level (small counts change alert math), existing telemetry sink and budget?
6. Personal data in play (prompts, audio, user ids), retention or consent limits?
7. LLM, agent or ML components (versions, cost ceiling, quality scoring)?
8. Deploy method; can a flag or rollback undo a bad release?

## Defaults
- One wide event per unit of work, emitted in `finally`, with `request_id`, `release`, tenant/user pseudonym, flags, `is_synthetic`.
- Metrics for exact counters and saturation gauges only; ids live on events.
- Event-based SLI where slow counts as bad, rolling 30 days, target 99.9% (cap 99.95% for a solo app), page 14.4x over 1h+5m and 6x over 6h+30m, ticket 1x over 3d+6h, with a minimum-event gate.
- Error tracker external to the backend, verified with a deliberate error.
- Synthetic journey probe, heartbeat, and an absence alert on every job. No sampling until forced.
- Hosted telemetry with vendor-neutral export (OpenTelemetry) rather than a self-hosted stack.
- Roll back early unless a flag can switch the path off.

## Gates
- **Events first.** One wide event per unit of work, emitted once on every path including throw, timeout and auth reject, because success-only emit hides the failures you most need. `request_id`, `release` and user/tenant on every event; the request id is returned to the client so a bug report carries it.
- **Metric labels stay low-cardinality** (route template, status class, release); identifiers go on events and spans, because per-id labels multiply cost and cannot be queried later. Variable data goes in values, never in field names.
- **Scrub at the emit site** with an allowlist, and keep field names in a constants file. Prompts, completions, audio and transcripts are personal data: restricted store, short retention, never the general event store. Erasure requests must reach telemetry.
- **Telemetry does not share fate with production.** A telemetry write never blocks a request (bounded buffer, drop and count). Client errors go to an endpoint that survives a backend outage. A scheduled `is_synthetic` heartbeat plus an absence alert catches a dead pipeline.
- **Client timestamps are untrusted:** stamp receive time and flag clock skew.
- **Alert on symptoms.** Page only for user pain with a systematic response; the cause goes on the dashboard you open next. At least one alert on the primary journey's user-visible symptom, because cause-only alerts miss what users feel. Small counts are noisy, so use count gates not raw percentages; baselines per time of day; no normal-distribution thresholds on latency; never average percentiles.
- **Every page** names what is broken for users, the blast radius, and links to a query pre-filtered on the alerting dimension plus a one-page runbook. Severity is routing: page, ticket, or dashboard.
- **Absence is a failure mode:** last-success alerts on every job, freshness on pipelines, oldest-message age on queues. Delete flapping alerts the day you see them.
- **SLO.** Event-based SLI counting slow as bad, rolling 30 days, multi-window burn alerts (short page, long ticket), a minimum-event gate (in quiet windows burn is computed against the events expected at typical traffic, so one 3am error is not a 50% burn), per-tenant breakdown, a budget policy (burning means reliability before features). An SLO alert that fires twice in a day is an incident. Migrate gradually from cause-based alerts, running both until the SLO alert catches what causes missed.
- **Sampling only when forced.** Keep errors and slow requests at 100%, store `sample_rate`, decide by trace id, cap outliers; tail decisions only for single-process events; quantiles from variable rates need rate-weighted expansion. Billing, quotas and spend caps read exact transactional counters, never sampled telemetry.
- **Retention per class** (raw events short, aggregates long) recorded before first ingest, plus a telemetry bill alert.
- **Test the alert path:** fire each alert deliberately and confirm receipt; an untested path is an assumption.
- **Post-deploy agenda:** does it do what was expected, how does it compare to the previous release (group by `release`), are people using it, is anything abnormal emerging; watch 30-60 minutes. Roll back early unless a flag can switch the path off. Canary prompts after every deploy for LLM features.
- **Dashboards** show skewed metrics (latency, tokens, cost) as percentile lines on shared axes with the threshold as a reference line, an ECDF or a log axis, never mean ± SD.
- **LLM and agent features** record prompt, model (as returned) and judge versions, tokens and cost per call, loop iterations and cap hits, format failures, length shifts, per-stage RAG latency; alert when the prompt hash differs from the release. Set a spend alert before launch, and keep full traces replayable for failures. See also `llmops-eval`.
- **ML systems** watch per-feature null and drift, prediction distribution, model staleness, sliced quality once labels land, and serving-vs-training skew. See also `ml-systems`.
- **Minimum viable setup, in order:** (1) error tracking verified with a deliberate error; (2) wide event with request id, release and scrubbing; (3) a tagged synthetic check of the primary journey, alerting somewhere a human sees; (4) absence alerts on cron and heartbeat; (5) event-based SLI with minimum-event gate and burn alerts, plus a dashboard of the golden signals; (6) telemetry budget and retention; (7) sampling only when forced. Anything beyond is earned by an incident that needed it.

## Top pitfalls
1. Alerts on causes (CPU, queue length) and none on the user-visible symptom.
2. Silent failures: stopped cron, dead telemetry pipeline, feature arriving null, provider swapping the model.
3. Emit only on success; no `release` field; ids in metric labels.
4. SLI that counts slow 200s as good; raw error % in quiet windows paging for one error.
5. Telemetry that shares fate with production (awaited in request, same pool).
6. Metering read from sampled telemetry; PII or full prompts in events.
7. Debugging by flipping dashboards; fixing before naming the mechanism; no field added afterwards.
8. Alert paths never drilled; postmortem actions like "improve monitoring" instead of a specific alert.

## Review output
State what is instrumented, what is alerted (symptom vs cause), what could fail silently today (that last list is the point), and the telemetry that proves each behaviour change works. Name the reference files applied.

---
name: monitoring-alerting
description: 'Observability design. Use for logs, metrics, traces, SLOs, alerts, paging, health checks, heartbeats, error tracking (Sentry, OpenTelemetry, Grafana), silent failures, or "how do I know if this breaks".'
---

# Monitoring & Alerting

Two failures dominate: paging on causes no user noticed, and no alert on what silently degrades. Test for every alert: if it fires at 3am, is a human needed and do they know what to do? Otherwise it is a ticket or a dashboard entry.

## Reference table
| Working on | Read |
|---|---|
| Event fields, request-id propagation, what to measure per system type, LLM/ML fields, drift | `references/events-and-instrumentation.md` |
| SLI/SLO, burn rates, low traffic, alert routing, synthetic checks, dashboards | `references/slo-and-alerting.md` |
| Investigating a production problem from telemetry | `references/debugging-in-production.md` |
| Sampling, retention, cost, redaction, erasure | `references/telemetry-cost-and-privacy.md` |
| Task recipes, step by step | `references/playbooks.md` |
| Incidents, postmortem | `incident-response` → `references/incident-handbook.md` |

## Intake
1. What is the primary user journey, and what does "broken" look like (errors, slowness, wrong answers, stale data)?
2. Where will a human reliably see a page, and who acts?
3. Runtime shape, traffic level (small counts change alert math), existing telemetry sink and budget?
4. Multi-tenant or shared store? Personal data, LLM or ML parts?

## Minimum setup, in order
1. Error tracker outside the backend, verified with a deliberate error.
2. Wide event per unit of work, with request id, release and scrubbing.
3. Synthetic check of the primary journey, tagged `is_synthetic`, alerting where a human sees it.
4. Absence alerts on every cron job and on a telemetry heartbeat.
5. Event-based SLI with burn alerts, plus a dashboard of the golden signals.
6. Telemetry budget, bill alert and retention per class (raw events short, aggregates long), recorded before first ingest.

Anything beyond is earned by an incident that needed it. Prefer hosted telemetry with vendor-neutral export (OpenTelemetry) over a self-hosted stack.

## Gates
- **Events first.** Emit one event per unit of work in `finally`, on throw, timeout and auth reject too, because success-only emit hides the failures. It carries `request_id` (also returned to the client), `release`, pseudonymous user/tenant and flags.
- **Metrics** are for exact counters and saturation gauges, with low-cardinality labels (route template, status class, release). Ids go on events; variable data goes in values, not field names.
- **Scrub at the emit site** with an allowlist. Prompts, completions, audio and transcripts are personal data: restricted store, short retention. Erasure requests reach telemetry.
- **Fate-sharing:** a telemetry write does not block a request (bounded buffer, drop and count), and client errors go to an endpoint that survives a backend outage. Stamp receive time, since client clocks lie.
- **Alert on symptoms:** at least one alert on the primary journey. Every page says what is broken for users and links a pre-filtered query and a one-page runbook. Delete flapping alerts the day you see them.
- **Absence:** last success on jobs, freshness on pipelines, oldest-message age on queues. Fire each alert deliberately and confirm receipt.
- **SLO:** slow counts as bad; rolling 30 days; target 99.9%, at most 99.95% for a solo app. Page at 14.4x burn over 1h+5m and 6x over 6h+30m, ticket at 1x over 3d+6h. Gate on minimum events, and in quiet windows compute burn against the events expected at typical traffic, so one 3am error does not page. Break down per tenant. Burning budget means reliability before features; an SLO alert twice in a day is an incident. Run beside old cause-based alerts before deleting them.
- **Statistics:** do not average percentiles or set normal-distribution thresholds on latency; compare with the same time of day. Dashboards show percentile lines with the threshold, not mean ± SD.
- **Sampling only when forced:** keep errors and slow requests at 100%, store `sample_rate`, decide by trace id. Billing, quotas and spend caps read exact transactional counters, not telemetry.
- **LLM and agents:** record model as returned, prompt hash, tokens, cost, iterations and cap hits, and format failures; alert when the prompt hash differs from the release; set a spend alert before launch; run canary prompts after every deploy (`llmops-eval`).
- **ML:** per-feature null rate and drift, prediction distribution, model staleness, serving-vs-training skew (`ml-systems`).
- **After a deploy:** compare by `release` for 30-60 minutes; roll back early unless a flag can switch the path off.

## Review output
State what is instrumented, what is alerted (symptom or cause), what could fail silently today, and the telemetry that proves each behaviour change works.

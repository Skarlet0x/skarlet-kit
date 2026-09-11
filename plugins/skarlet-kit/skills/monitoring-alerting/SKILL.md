---
name: monitoring-alerting
description: Instrumentation, dashboards, SLOs and alert design for apps, services, data pipelines, ML models and LLM features. Use when setting up monitoring or observability, adding metrics logs or traces, designing alerts, defining SLOs or error budgets, responding to a noisy pager, debugging a production incident, or when the user mentions Prometheus, Grafana, OpenTelemetry, Sentry, uptime, drift detection, or "how do I know if this breaks".
---

# Monitoring & Alerting

Two failures dominate. **Alerting on causes instead of symptoms**, which pages you for things no user noticed. And **no alert at all on the thing that silently degrades** — a stopped pipeline, a stale model, a queue draining slower than it fills. Both end the same way: an outage found by a customer.

The governing question for every alert: **if this fires at 3am, is a human needed, and do they know what to do?** If either answer is no, it is a dashboard entry, not an alert.

## What to measure

### Request-driven services — the four golden signals
Latency, traffic, errors, saturation. The minimum set for anything user-facing.

- **Latency** at p50/p95/p99, never the mean — an average hides the tail, and the tail is what users feel. Measure successful and failed requests separately, because fast failures flatter your numbers.
- **Traffic** — requests per second, so you can tell "errors went up" from "everything went up".
- **Errors** — explicit failures *and* the wrong-answer-with-a-200 case.
- **Saturation** — how full the constrained resource is. Usually the one thing that falls over first: connection pool, queue depth, memory, disk.

**RED** (Rate, Errors, Duration) is the golden signals minus saturation, and is the right per-endpoint shape for a service. **USE** (Utilization, Saturation, Errors) is for infrastructure. RED answers "is the user experience good?"; USE answers "are the machines healthy?" You want both, and you alert on RED.

### Everything else
- **Background jobs and cron**: last successful completion time. A job that stopped running emits no errors — it emits nothing, which is exactly why it goes unnoticed for weeks. Alert on *absence*.
- **Queues**: depth and oldest-message age. Depth alone is ambiguous; age tells you whether you are draining.
- **Data pipelines**: freshness against SLA, row counts against the previous run, and quarantined-row count.
- **Client apps**: crash-free session rate, per release. On mobile, gate a staged rollout on it.

## The three pillars, and what each is for

- **Metrics** — cheap, aggregate, alertable. What you page on.
- **Logs** — structured (JSON), with a request id. What you read once an alert fires. Never log secrets or personal data; the error paths leak more often than the happy path.
- **Traces** — where the time went across services. What you reach for when latency is up and nobody knows which hop.

**One request id propagated across every service and into the logs** is the highest-value instrumentation you will do. Without it, debugging anything multi-service is guesswork.

Prefer OpenTelemetry for instrumentation so the vendor stays replaceable. Instrument at boundaries — inbound handlers, outbound calls, database queries — not inside every function.

## SLOs and error budgets

An SLO turns "are we reliable enough?" from an argument into a number.

- Pick an SLI the user actually feels: successful requests over total, or requests under a latency threshold.
- Set a target you can defend. 99.9% is 43 minutes of budget a month; 99.99% is 4. Every extra nine costs real engineering — choose deliberately rather than aspirationally.
- The **error budget** is the remainder. Budget intact means ship. Budget burning means fix reliability before shipping features. That is the whole mechanism, and it only works if you honour it.
- **Alert on burn rate, not on instantaneous breach.** A fast burn (budget gone in hours) pages; a slow burn opens a ticket. This single change removes most alert noise.

## Alert design

- **Alert on symptoms, not causes.** High CPU is a cause; users waiting is a symptom. Page on the symptom, and put the cause on the dashboard you open next.
- Every alert names: what is broken from the user's perspective, the likely blast radius, and a link to the runbook or dashboard. An alert with no next action trains people to ignore alerts.
- Severity means routing. Page = a human must act now. Ticket = act this week. Anything else is a dashboard.
- **Delete flapping alerts the day you notice them.** A noisy alert is worse than none: it teaches the team that alerts are noise, and the one that mattered gets dismissed with the rest.
- Alert on absence as well as presence — no data is a failure mode, and a monitor that silently stopped reporting looks identical to healthy.
- Test alerts by triggering them deliberately. An untested alerting path is an assumption.

## ML systems — see also `ml-systems`

Models degrade silently. Nothing crashes; the numbers get worse.

- **Input drift per feature** — most production ML failures are an upstream data change, not a modeling problem.
- **Null and default rates per feature.** A feature that quietly starts arriving null degrades predictions with no error anywhere.
- **Prediction distribution** — a shift is an incident before labels arrive to prove it.
- **Model staleness** — how old is the deployed model, and the data feeding it.
- **Prediction quality once labels land**, sliced the way you evaluated, because aggregate quality hides a collapsed subgroup.
- **Training-serving skew** measured directly: compare serving-time feature distributions against training.
- Numerical stability: NaN or infinity fails loudly.

## LLM and agent features — see also `llmops-eval`

Three cost centres that each fail differently: **operational** (latency, availability), **economic** (tokens), **quality** (correctness, safety).

- **Token spend per request and per user action, traced at the span level.** This is the one that surprises teams — cost compounds invisibly until the bill arrives. Set a budget alert before launch.
- **Bounded loops instrumented**: iterations per run, and how often the cap is hit. Runaway agent loops are a billing incident.
- **p95 latency**, and stream anything a user waits on.
- **Full traces** — prompt, retrieved context, tool calls, output — for anything you may need to debug. An LLM failure you cannot replay is not diagnosable.
- **Quality scored in production**, not only in the eval set: sample real outputs and score them on the same rubric. Production inputs are stranger than your dataset.
- **New refusal or error patterns**, not just rate changes.
- **Retrieval quality separately from generation** — most "it hallucinated" reports are retrieval returning nothing useful.
- Prompt and completion logs are personal data. Retention and access controls apply.

## Minimum viable setup

For a small app, in this order — each step is worth more than the next:

1. Error monitoring wired up and **verified with a deliberate test error**.
2. Uptime check on the primary user journey, alerting somewhere a human sees.
3. Structured logs with a request id.
4. A dashboard with the four golden signals.
5. Freshness or last-success alerts on every background job.
6. An SLO on the one journey that matters, with burn-rate alerting.

Anything beyond that is earned by an incident that needed it.

## Review output

State what is instrumented, what is alerted, and — most importantly — **what could fail silently today**. That last list is the point of the exercise.

# Events and instrumentation

Stance: one wide structured event per unit of work is the primary telemetry artifact. Metrics and traces derive from or sit beside it. Gates: see the `monitoring-alerting` SKILL.md Gates. This file = how to build it and what to put in it.

## Decision: telemetry shape

| Option | Best for | Cost | Risk | Upgrade trigger |
|---|---|---|---|---|
| Wide event per request/job (default) | any service, edge fn, job, client action | one emit per unit; 20-400 fields | schema sprawl; PII in fields | n/a |
| Narrative logs (many lines/request) | nothing new | low | unjoinable, unqueryable by dimension | replace on touch: fold lines into event fields |
| Metrics only | exact unsampled counters, process-wide gauges (pool in use, queue depth) | cheapest | cannot ask a new question; label cardinality blows up | never sole source |
| Trace spans | multi-hop latency attribution | per-span | sampling complexity | latency up and hop unknown |
| Product analytics | product questions | separate consent | not operational truth | see telemetry-cost-and-privacy.md |

Rules of thumb:
- Metrics = system health + exact counters. Business measures (cart value, tokens, rows) = event fields, not new metrics. (Majors ch7, ch9)
- Trace = events linked by trace_id/span_id/parent_id + duration. A single-process unit of work needs no spans, just the event. First step to tracing = add trace fields to existing structured logs. (Majors ch6)
- Auto-instrument first (HTTP, DB, outbound), then add business attributes to those spans, then custom spans around expensive blocks. Export via the vendor-neutral protocol, not a vendor SDK. (Majors ch7)

## Event construction

### Build in a map, emit once, on every path
**How:** create empty map at handler entry; append fields as you learn them; emit in `finally`/error boundary/shutdown hook; never skip emit on throw, timeout, early return, or auth reject. Include a field for outcome (`status`, `error_class`, `error_msg_scrubbed`).
**Pitfalls:** emit only on success (errors vanish: survivorship); emit before the response awaits finish (duration wrong); two emits per request (double counts); handler killed by platform time limit before emit (record `deadline_ms_remaining` at start and emit a start-marker only for long jobs).
**Verify:** force each path (success, validation fail, thrown error, timeout, 401). Count of events == count of requests in platform access log within ~1%.
(Majors ch5, ch7)

### Required fields (every event)
- Identity of work: `event_name` (stable verb, e.g. `http.request`, `job.run`, `llm.call`), `request_id`/`trace_id`, `span_id`/`parent_id` when linked.
- Where/when: `service`, `app` (matters when several apps share a datastore), `env`, `release` (build/commit id; first group-by of every investigation), `region`, `ts` (server-stamped), `duration_ms`.
- Who (pseudonymous): `user_id`, `tenant_id`, `session_id`, `role`. Not email/name/IP unless justified.
- What: route/operation, method, `status`, `error_class`, `retry_count`, db query count + total db ms, outbound-call count + total ms, cache hit/miss.
- Config: active feature-flag values, experiment arm, client platform/app version, locale, `is_synthetic`, `sample_rate`.
- Resource: for managed/serverless, memory used and time-limit proximity as fields; they answer "did this release double memory".
Return `request_id` to the client (response header + error body) so a user report maps to one event. (Majors ch4, ch5, ch8, ch22; derived for resource fields)

### Field-name discipline
- Variable data in values, never in keys (no ids, dates, counters in a key name): a column per one-off key is the expensive pattern. (Majors ch16)
- Constants file for field names so spelling is single-sourced. It names fields; it must not reject unknown ones: unknown-unknowns need open fields. (Majors ch7 line ~3554; derived caution)
- Namespace by domain (`db.`, `llm.`, `http.`); keep units in the name (`_ms`, `_bytes`, `_usd`).
- Distinguish absent / null / 0 / false deliberately; a field that is sometimes missing hides in group-by.
- Fan-in rule: put business context (plan, cohort, tenant tier) on the event at emit; never rely on a later join.
- Depth: 300-400 dimensions on mature services. Under-instrumented events are the common failure, not over-wide ones. (Majors ch5)

### Unit-of-work scoping
- Request-driven: one event per request. Batch/cron: one event per run + one per chunk if chunks vary. Queue consumer: one per message. Streaming/long-lived (websocket, agent loop, voice session): one event per turn/step + one summary event at close.
- Mobile/desktop client: event per user action or screen load; batch-upload with server receive timestamp. Client clocks lie (altered, skewed): record `client_ts`, stamp `server_ts`, flag `abs(skew) > threshold`; analyse by server time. (Majors ch18)
- Instrument boundaries (inbound, outbound, DB, queue), not functions. Per-function emission costs 1-10x the system. (Majors ch11)

## Propagation
- One id minted at the edge (or accepted from a trusted caller after format check) and passed on every outbound call (header), queue message, job row and log line. Edge fn → edge fn → DB must keep it. Put it in DB session settings or a comment on slow-query logs if the DB logs separately. (Majors ch6)
- Client → server: send a client-generated `client_request_id` so retries correlate; server keeps its own `request_id` too.
- Async continuation (webhook, queue, cron): store trace_id in the row/message that triggers it; link, don't pretend parent-child.

## Metrics: where they still earn a place
- Exact, unsampled counters (billing-adjacent, SLO denominator if events are sampled), saturation gauges (pool in use/size, queue depth, oldest-message age), process-wide values (memory, event-loop lag).
- Labels low-cardinality only (route template, status class, release). Ids go on events.
- Never average percentiles across instances or windows; merge histograms/digests or compute from events. (Majors ch16, ch17)
- Report latency as p50/p95/p99 and separately for success vs failure; fast failures flatter. Count-based thresholds, not rates, when n is small (see slo-and-alerting.md).

## Golden signals, RED and USE
- Request-driven services: latency, traffic, errors, saturation. Latency at p50/p95/p99 (successes and failures separately, because fast failures flatter), traffic so "errors up" is told from "everything up", errors including wrong-answer-with-200, saturation of the constrained resource (pool, queue, memory, disk).
- RED (rate, errors, duration) is the per-endpoint shape and is what you alert on; USE (utilization, saturation, errors) answers "are the machines healthy" and lives on dashboards.
- Queues: depth and oldest-message age (depth alone is ambiguous). Client apps: crash-free session rate per release; gate a staged rollout on it.

## What to measure by system type
| Type | Always | Silent-failure signal |
|---|---|---|
| Request service | rate, errors (incl. 200-with-error-body), duration p50/p95/p99, saturation (pool, queue, memory) | slow 200 counted as good |
| Cron/background job | last-success timestamp, duration, rows processed, `release` | no event at all: alert on absence |
| Queue consumer | depth, oldest-message age, retry/dead-letter count | depth flat but age rising |
| Data pipeline | freshness vs SLA, row count vs previous run, quarantined rows | schema drift producing nulls |
| Client app | crash-free sessions per release, error events per session, cold-start time | crash before telemetry initialises |
| Edge function | event per invocation, cold-start flag, time-limit proximity, outbound dep latency | invocation volume floor drop |
| ML model | per-feature null/default rate, input drift, prediction distribution, model age, labelled quality sliced | feature arriving null with no error |
| Voice/on-device model | wake-word false-accept/false-reject proxies, speaker-verification score distribution, per-device model version | score distribution shifts after OS/mic change |

On managed platforms: skip host dashboards; alert on user-visible symptoms plus the limits you control (function time limit, DB connections, rate limits, storage). (Majors ch9)
For local/GPU inference: track goodput (useful tokens or completed requests per second) not utilization; high utilization with low goodput = stalls, retries, idle waits. Latency split: queue wait, time to first token, per-token time, total. (Fregly ch1, ch13)

## LLM and agent features: event fields
One `llm.call` event per model call + one `agent.run` event per run. Fields:
- Versions: `model_id` (as returned by the API, not as requested), `prompt_id` + `prompt_hash`, template version, judge version, tool-schema hash, index/embedding version for RAG. (Huyen ch10; Aryan ch7)
- Sampling params, stop reason, `max_tokens` hit flag.
- `input_tokens`, `output_tokens`, cached tokens, `cost_usd` computed at emit from a versioned rate table; TTFT, per-token time, total.
- Loop: `iteration_count`, cap-hit flag, tool-call count, tool name + status + duration per call, retry count, fallback used.
- Quality proxies: format-valid flag (and fixable-or-not), schema-validation failure, refusal flag, guardrail trigger, output length, input length, input language, user abort mid-stream, thumbs/regenerate/abandon/escalate signals.
- RAG per stage: rewrite ms, retrieval ms, k, top-score, zero-result flag, doc ids returned (ids, not text), rerank ms, generation ms.
- Content: full prompt/completion capture is personal data. Capture to a separate restricted store with short retention and sample rate; events hold ids and hashes. Keep a reproducible record (final prompt, retrieved chunk ids, tool outputs) for the failures you must replay.
- Slice every metric by release, prompt version, model, prompt type, user cohort. (Huyen ch10)
Canary: scheduled known-answer prompts after each deploy and daily, tagged `is_synthetic`; assert format and a keyword/judge check. (Aryan ch4)
Drift sources to watch: system prompt changed without a release, provider swaps model behind an alias, users shift length/phrasing, retriever relevance decays, embedding model change. Cheap detectors: prompt-hash != release manifest, `model_id` set changes, length-distribution shift, mean top-score decay, refusal/format-failure band. (Huyen ch10; Aryan ch7)
Spot-check vs exhaustive: exhaustive for cheap deterministic checks (format, length, tokens), sampled for judge-scored quality on its own budget. Read a handful of raw production traces daily/weekly; judgement of "good" shifts as you read. (Huyen ch10)

## ML (non-LLM) monitoring: minimum
Per-feature null/default rate and range; input distribution vs training snapshot; prediction distribution; model + data age; labelled quality sliced by the eval slices when labels land; skew check (serving features vs training features for same entity). Numerical NaN/inf fails loudly: assert. Drift test thresholds are derived from bootstrap or past variation, not eyeballed (see slo-and-alerting.md small-counts). See ml-systems skill.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Error rate looks near zero but users complain | compare event count vs platform request log; grep handler for emit only in success branch | emit not in finally → move emit to boundary |
| Cannot answer "which release" | `grep -rn "release" ` in event builder; query group-by release returns one value/null | release not stamped → inject from build env at startup |
| Metric labels contain user/request ids | grep metric registration for `user`, `id`, `email`, `url` labels | cardinality bomb → drop label, put id on event |
| Field keys with ids/dates (`count_2026_..`, `user_123_ms`) | query distinct field names; regex `\d{4,}` in key | variable in key → move to value |
| Multi-line logs per request, no request id | grep `console.log`/`print`/`logger.` count per handler; check for id in format | narrative logging → single wide event |
| Edge function without event wrapper | list function entrypoints vs files importing wrapper (`withEvent`-style) | missing wrapper → add; allow-file for exceptions |
| Telemetry write awaited in request path | grep for `await` on log/event insert inside handler | telemetry shares fate → fire-and-forget with bounded buffer, swallow errors |
| Telemetry written to the app's DB with same pool | check connection string/schema of event insert | shares fate and pool → separate schema/role/pool or external sink |
| Client timestamps trusted | query events with `ts` in future / >24h past | client clock → server stamp + skew flag |
| Percentile computed as mean of per-instance percentiles | grep dashboards/queries `avg(p95` | invalid math → compute from merged histogram/events |
| Business number from a metric with different filter than the event | compare dashboard total vs event query | two sources of truth → derive from events |
| LLM spans lack model/prompt version or tokens | query `llm.call` for null `prompt_hash`, `output_tokens` | add fields; compute cost at emit |
| Prompt hash in prod != hash in release manifest | compare the latest event's `prompt_hash` to build artifact | prompt edited out of band → block, treat as incident |
| `model_id` alias resolves to varying values | `select distinct model_id` over 30 days | silent provider update → pin id, add alert on new value |
| Agent loop count unbounded/no cap-hit field | grep agent loop for max iterations; query cap-hit rate | runaway-loop billing risk → cap + field + alert |
| Cron job emits nothing on failure | check job wrapper for emit on error and on skipped run | silent job → emit `job.run` always; absence alert |
| Secrets/PII in event values | scan sample of events with secret/email/phone patterns; review emit sites | no allowlist → scrub at emit site (see telemetry-cost-and-privacy.md) |

## Pitfalls (distilled)
- Instrumenting only the happy path; the tail and errors are the product of interest.
- Adding a custom metric after the incident: too late, cost scales per question. Add the field instead.
- Dashboards of pre-chosen dimensions cannot answer a new question; if the best debugger is the longest-tenured person, instrumentation is thin. (Majors ch2)
- Schema committee. Small teams manage names via a constants file and move on.
- Capturing prompts and completions "just in case" with no retention.
- Treating one global aggregate as truth: a shard or tenant at 100% failure hides inside 99.9%. (Majors ch3)

## Further depth
Majors ch5 (events), ch6 (traces), ch7 (OTel, constants), ch9 (monitoring vs observability on managed platforms), ch11 (instrumentation in PRs), ch16 (storage/cardinality), ch18 (client telemetry). Huyen ch10 (LLM metrics, logs, traces, drift). Aryan ch7 (per-stage LLM observability, drift types). Fregly ch1/ch13 (goodput, profiling). Debug usage: debugging-in-production.md.

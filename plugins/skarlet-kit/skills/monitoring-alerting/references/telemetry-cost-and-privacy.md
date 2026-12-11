# Telemetry cost, sampling, retention, privacy

Gates: see the `monitoring-alerting` SKILL.md Gates (fate-sharing, sampling, retention). Privacy law mechanics live in `privacy-consent`; this file = telemetry-specific rules.

## Decision: where telemetry lives and what to buy
| Option | Best for | Cost shape | Risk | Upgrade trigger |
|---|---|---|---|---|
| Platform logs + hosted free tier + vendor-neutral export (default for solo) | small apps | free/flat | retention short; query limited | need cross-service queries > retention |
| Events table in app DB (separate schema/role/pool) | very small, one DB | storage + write load | shares fate; connection pressure | write rate >~1-5% DB capacity, or DB incident blinds you |
| Hosted event store with per-event/flat pricing | growing | grows with volume | lock-in; per-query/seat pricing punishes curiosity | prefer export API + OTel |
| Self-hosted stack | teams with ops capacity | hidden ops labour exceeds quote | maintenance, opportunity cost | do not, solo (Majors ch15, vendor-authored: discount) |
Pick pricing that does not penalise extra fields or more queries; require data export and a standard ingest protocol. Buy and build the integration layer, not the store.

## Fate-sharing rules (Majors ch16, ch18)
- Telemetry write never blocks or fails a request: bounded in-memory buffer, async flush, drop-and-count on overflow, catch all exceptions in the emitter.
- Telemetry store is not in the failure domain it observes. A DB outage must not blind you. If events go to the same Postgres: separate schema, own role with low connection and `statement_timeout` limits, no foreign keys to app tables, own retention job.
- Client error reporting goes to an endpoint outside your backend (third-party tracker or separate receiver) so crashes during a full outage still arrive.
- Backend of observability can be down while service is up; that gap is not counted in the service SLO but is a blind spot: heartbeat + absence alert (slo-and-alerting.md).
- Ingest and query isolated where possible so an investigative query cannot stall ingest.

## Sampling
Default: no sampling. Sample only when cost/limits force it, and then:
### Keyed dynamic sampling (default when forced)
**How:** keep 100% of errors and slow requests; sample normal traffic at e.g. 1/N by route/tenant tier (paying > free); store `sample_rate` on every kept event; decide by hashing `trace_id` so a trace is kept whole; cap the outlier rate (events/sec budget) so an outage, when errors outnumber successes, cannot blow the budget. (Majors ch17)
**Tail decisions** (keep errors/slow after seeing the result) are free only for single-process events (one edge function = one event). Multi-hop traces need head-based consistent sampling or collector-side buffering; use library/collector support, do not hand-write.
**Math:** count = Σ sample_rate; sums scale likewise; quantiles from variable-rate events need rate-weighted expansion (naive median of kept events is wrong; rate-weighted). SLO counts come from unsampled counters or weighted events; billing/quota from neither.
**Pitfalls:** missing `sample_rate` → under-count; sampling before error known; sample rate changed without recording; constant-probability sampling hides rare cohorts.
**Verify:** weighted count ≈ platform request count within a few %; known error appears 100%.

## Never meter from telemetry
Billing, quotas, usage metering, hard spend caps and business records read transactional counters/tables. Observability trades exactness for speed/freshness; sampled data is approximate. LLM token ceilings: increment an exact counter in the call path; events are for analysis. (Majors ch20)

## Cost controls (order of effort)
1. Stop per-function / debug-level emission in hot paths; one event per unit.
2. Drop high-cardinality metric labels; ids on events.
3. Short retention on raw events, long on rollups (retention per class below).
4. Sample normal traffic keyed; keep tail.
5. Cap payload/field size (truncate strings at emit; hash large blobs; no request bodies).
6. Budget alert on the telemetry bill/volume with a per-source breakdown; investigate sudden volume change (a log storm during an incident multiplies volume: prioritise fresh data, cap).
7. Fold narrative logs into events.
Track telemetry volume per `service`/`event_name` weekly; top-3 sources explain most cost.
Cost of an LLM call log with full prompts can dominate; sample and expire it separately.

## Retention (record per class; decide before first ingest)
| Class | Typical | Why |
|---|---|---|
| Raw wide events | days to weeks | ephemeral; debugging window |
| Error-tracker events | 30-90 days | triage |
| Aggregates/rollups, SLI counters | 13 months+ | seasonality, trends |
| Prompt/completion captures | shortest workable; sampled | personal data, cost |
| Audit/security logs | per legal need, separate store | not observability data |
| Postmortems | indefinitely | learning |
Record the values in the architecture/decisions doc. Long-term latency trends come from aggregates, not raw events. (Majors ch20, ch18)

## Privacy in telemetry
- Allowlist at the emit site: only named fields leave the process; never "log the whole request/response/headers/body". Scrub query strings, tokens, auth headers, cookies, URL path ids that are secrets, error messages that embed inputs, stack-trace locals.
- Pseudonymous ids (user_id) over email/name/IP/device id; hash or truncate IPs if kept; geolocate at coarse level.
- Prompts/completions/transcripts/audio embeddings are personal data: restricted store, role-limited access, retention cap, redaction pass before storage; never in the general event store by default. Voice: never log raw audio or speaker embeddings to general telemetry.
- Erasure and export requests must reach telemetry stores (events keyed by user_id, error tracker, captured prompts, backups where feasible). Test: delete a test user, query all stores. (Majors ch18)
- A leaked secret in events is rotated, not merely deleted. Backfilling PII out of a pipeline is the hardest job: keep a purge path (buffer history, partitioned deletion).
- Analytics-from-events (product usage) raises a consent question distinct from operational telemetry; see `privacy-consent`. Operational error/performance telemetry usually has a legitimate-interest basis; marketing/behavioural analytics requires consent *(derived; confirm per jurisdiction)*.
- Client telemetry in consent-gated apps: strictly necessary error reporting still must not carry personal data beyond need; check against the privacy policy.
- Access: telemetry UI role-gated; support lookups by user id audited; saved queries do not embed personal data.

## Telemetry in code review
Every behaviour-changing PR states how it will be seen in production (field, metric, alert) and review checks it like tests and security. Unanswerable incident question → add the telemetry gap, do not guess. (Majors ch11, ch19)

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Request bodies/headers/tokens logged | grep `JSON.stringify(req`, `console.log(req`, `logger.*(body|headers|req)`; scan stored events for `Authorization`, `Bearer`, `sk_`, `eyJ` | no allowlist → emit-site allowlist, rotate leaked secrets |
| Email/phone/name in event keys or values | regex scan of last 24 h of events | PII fields → hash/pseudonymise, drop |
| Telemetry insert inside request transaction | grep event insert within same `tx`/`await` chain | fate-sharing → async, own pool |
| Events table in app schema, no retention job | `\dt`, cron list | unbounded growth → TTL job, partition by day |
| No `sample_rate` column on sampled data | schema of event store | miscounting → add, backfill 1 |
| Quota/billing computed from events query | grep metering code for event-store reads | approximate source of truth → transactional counter |
| Same field name different type across emitters | distinct types per key | schema drift → constants file, validate in tests |
| Telemetry volume doubled after release | volume by `event_name`/service by release | new debug/hot-loop emit → remove, sample |
| Erasure path omits telemetry/error tracker | read deletion routine and runbook | incomplete erasure → add stores, test with a fake user |
| Full prompt capture with no retention/access policy | config of capture store | personal-data hoard → sample, expire, restrict |
| Client crash reports sent to own API only | reporter endpoint | blind during outage → external endpoint |
| Retention not recorded | grep docs for "retention" in architecture/decisions | undocumented → record per class |
| Self-hosted observability stack on solo infra | infra inventory | maintenance burden → hosted + export |

## Pitfalls (distilled)
- Log-everything-forever: cost and liability together; a leak turns every captured prompt into an incident.
- Sampling to save money before measuring what is expensive (usually one verbose source).
- Sampling away the rare cohort you most need to debug.
- Anomaly of ownership: nobody owns telemetry cost, so the bill is found at month end; add the bill alert.

## Further depth
Majors ch15 (build vs buy), ch16 (storage, cardinality, fate), ch17 (sampling), ch18 (pipelines: redaction, quality, heartbeat), ch19-20 (business case, retention, not billing from telemetry). Huyen ch10 (log everything but keep reachable), `privacy-consent` skill.

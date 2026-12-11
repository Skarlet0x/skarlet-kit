# Pipelines: batch, stream, layering, idempotency, scheduling, late data, backfills, dead letters

Gates are in `SKILL.md`; this file is the option space around them.

## Batch vs stream: choose
| Need | Pick | Upgrade trigger |
|---|---|---|
| Freshness >= minutes, data fits one machine | Batch (cron/scheduler) over immutable raw input | Freshness SLA < batch interval AND cost of lateness is real |
| Reaction to events (notify, sync, webhook) | Change stream / outbox + idempotent consumer | Consumer lag alert fires repeatedly |
| Both | Batch as source of truth, stream as fast path; reconcile nightly | Only if the two paths can share one transform (derived) |
- Default solo/small scale: batch. Unix/SQL/in-memory Python handles GB; distributed tooling is premature (DDIA ch11, ch13 "unbundling").
- Batch input immutable, output derived and rebuildable -> "human fault tolerance": buggy deploy is fixed by rerun. Read/write DBs lack this; rolling back code does not repair bad data it wrote (DDIA ch11).
- Keep a raw/append-only landing copy before any transform. No raw copy = no backfill, no audit.

## ELT layering (analytics-engineering convention)
Source-conformed -> business-conformed along one arc; each transform lives in exactly one place (dbt best-practices guide, https://docs.getdbt.com/best-practices/how-we-structure/1-guide-overview).
- **raw/landing:** untouched, append-only, load metadata (source, loaded_at, batch id, file name/hash).
- **staging:** 1:1 with source table; rename, cast, unit-normalise, null-ify sentinels, trivial categorisation. NO joins, NO aggregation (changes grain, discards detail). Only layer that reads raw. Cheap (view) by default (dbt staging page).
- **intermediate:** single-purpose joins/reshapes/dedup toward business entities; not exposed to consumers.
- **marts:** wide business entities at a declared grain; the only layer consumers read. Name = business concept.
- Grain declared per model (name or `comment on table`); join keys at different grains = fan-out .
- Dedup belongs at the first layer with a business key (staging/intermediate), not in marts.
- Keep raw columns beside normalised ones; derived matching columns never overwrite originals (Barrasa ch9).

## Idempotency techniques
| Technique | Use when | Pitfall |
|---|---|---|
| Delete-then-insert of a partition in one txn | Time-partitioned rebuild | Not in one txn -> window of missing data |
| Upsert on business key, **replace** semantics | Entity snapshots | Merging upsert (coalesce/sum into existing) is not idempotent: replays double-count |
| Write to new table, validate, atomic swap/rename | Full rebuilds, re-embedding, backfills | Swap without validation publishes garbage atomically |
| Dedup record (message/offset id) written in same txn as effect | Stream/webhook consumers, jobs | Record in another store/txn -> crash between = dup or loss |
| Client-generated request id + UNIQUE constraint | User-initiated writes (pay, send, create) | App-level check-then-insert races; request id must originate at the client and pass every hop (DDIA ch13 end-to-end) |
- "Exactly-once" = at-least-once + idempotent effect. Requires deterministic transform, single concurrent writer per key, same-order replay or order-insensitive effect (DDIA ch12).
- Non-idempotent ops (balance +/-) are not made safe by a transaction alone; derive balance from a unique-keyed ledger.
- Never write a derived set to the live table row by row where readers see partial output: staging table -> bulk load -> swap or `ready` flag (DDIA ch11).
- Task retry duplicates the failed attempt's output unless output is all-or-nothing.

## Scheduling reruns and overlap
- Parameterise run by logical window `[start, end)` half-open, not wall clock "now". Window passed in, never inferred from "last success" state.
- Overlap guard: DB-enforced single runner (advisory lock, unique run-key row, `SKIP LOCKED` claim), not a flag row without fencing (DDIA ch10, derived). Lock must release on crash (session-scoped or lease with expiry).
- Cron fires twice / retries / manual rerun all must yield same output: run key = (job, window); insert-if-absent; skip or resume on conflict.
- Late/missed run: next run processes its own window only; a separate catch-up enumerates missing windows from a run ledger (not from clock arithmetic).
- Run ledger table: job, window, status, rows_in/out/rejected, started/finished, code version. It drives freshness alerts and backfill planning.
- Timezone: windows in UTC; DST-local windows bug twice a year (derived).
- Timeouts on every external call; retry transient only (backoff + jitter, bounded); never retry validation errors. Retry storms: jitter + cap (DDIA ch2).

## Late and out-of-order data
- Separate **event time** from **processing time**. Log three stamps for client-originated events: client event time, client send time, server receive time; corrected event time = event + (receive - send) (DDIA ch12). Always store server-received time.
- Watermark/grace period decision: wait N minutes then close window, or publish corrections. Default for batch: reprocess last K windows each run (lookback) and upsert; K from observed lateness p99.
- Count and alert on late drops; silent drop of stragglers skews metrics.
- Reference data joined at event time (price, tax rate, FX, model/prompt version): copy the value or a version id onto the fact row; joining to "current" rewrites history (DDIA ch12; derived to Postgres).
- Sync cursors: use a monotonic server-assigned sequence, not created_at or client time (in-flight commits get skipped); else overlap window + idempotent apply (derived).
- Acks + redelivery cause duplicates AND reordering; make apply order-insensitive (versioned last-write by sequence) or keep per-key ordering.

## Backfills
- Plan: additive (fill gaps) vs destructive (rewrite)? Destructive -> pre-image (snapshot / old table kept) first.
- Write to NEW table, validate, swap; keep old for switch-back (DDIA ch11/13 gradual migration, reversible each stage).
- Slice first (small representative window or copy), diff against production over an overlapping window, inspect changed rows only (Barrasa ch4).
- Bounded resumable batches; checkpoint = last completed window id in run ledger. Unresumable multi-hour script = fails at hour seven.
- Throttle: batch transaction size N so live DB/lock/IO not starved; run off-peak; pause switch.
- Max-rows-per-run cap on any bulk mutate/delete; exceeding needs an explicit override flag (Reilly ch8).
- Backfill and live pipeline must not write same keys concurrently: pause live writer for the window or use disjoint partitions + same idempotent key.
- Bad-code backfill: rerun is the fix because input is immutable; confirm with reconciliation (data-validation.md).
- Link duplicates, don't delete them (merged_into); bulk deletes need recoverable export.

## Dead letters and poison messages
- Every queue/job table: max_attempts, attempt count, last_error, `dead` status; ANY dead row alerts (DDIA ch12).
- Poison message otherwise loops forever, blocking per-key order.
- Dead rows keep payload + error + code version; add replay tool that re-enqueues idempotently.
- Row-level bad data -> quarantine table (reason code, raw payload, run id, count); stage-level bad data (schema change) -> fail the run.
- Policy decision per dataset, written in data dictionary: quarantine-and-miss (accuracy wins) vs load-and-flag (completeness wins) (Alexopoulos ch9).

## Webhooks, dual writes, CDC
- Dual write (DB + index/cache/Stripe/storage written separately) races and diverges permanently with no error (DDIA ch12 fig). Fix: one system of record; derive others from its change order, or outbox row in same txn relayed after commit.
- Webhook delivery is lossy: handler idempotent by event id + periodic reconcile poll against the provider.
- CDC/exports that mirror columns make schema a public API -> expose a view/outbox.
- Derived data is async; read-your-writes does not hold; either wait for the derived event or accept lag.
- Materialised view refresh reprocesses everything; incremental only if naturally additive (per-day sum).

## Archetypes
| Case | Default design | First upgrades |
|---|---|---|
| Nightly CSV/API ingest to Postgres | raw landing + staging view + upsert by business key, run ledger | schema-drift check, row-count tolerance from history |
| Offline-capable app events | 3-timestamp events, outbox, server sequence cursor | late-data lookback, reconcile job |
| Re-embedding / index rebuild | build new table, validate sample, swap | pre-image kept N days |
| Webhook intake | insert raw event unique(event_id) -> process async | dead status + alert, reconcile poll |

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Duplicates after a retry/rerun | `grep -n "INSERT INTO"` in retryable tasks without `ON CONFLICT`/delete-scope; `select key,count(*) group by having >1` | bare insert -> upsert on business key or partition delete+insert in one txn |
| Counts double after replay though upsert exists | grep `ON CONFLICT DO UPDATE SET x = t.x + excluded.x` / coalesce-sum | merging upsert -> replace semantics or ledger-derived total |
| Gap after a failed run | grep for `max(updated_at)`/`last_run` read as window start | implicit "since last" state -> pass explicit window; ledger |
| Two cron firings write simultaneously | grep scheduler for lock/run key; check job table for overlapping started/finished | no single-runner guard -> advisory lock / unique run key |
| Half-loaded table visible to readers | backfill script does per-row writes to live table | write-new-then-swap |
| Backfill cannot resume | script has no checkpoint or window arg | add ledger checkpoint + bounded batches |
| Job rows stuck "pending" retrying forever | `select status,count(*) ... attempts > N`; grep for `max_attempts` | no dead state -> add attempts cap, dead status, alert |
| Off-by-one at day boundary | grep `<= end` / `BETWEEN` on timestamps | closed upper bound -> half-open `[start,end)` |
| Metrics shift after reference data change | fact joins to current dimension (grep joins to price/rate tables without effective date) | snapshot value/version onto fact |
| Mart joins inflate totals | compare `count(*)` before/after join; uniqueness test on join keys | grain mismatch -> aggregate to grain first, assert key uniqueness |
| Dashboard and index disagree permanently | two write calls in one handler (grep `await db` then `await index/cache`) | dual write -> outbox/CDC |
| Late events missing from yesterday | compare event_time vs received_at distribution | no lookback -> reprocess last K windows; count drops |

## Pitfalls (stories)
- Pipeline "succeeds" while a renamed upstream column reads as null for weeks: no schema assertion.
- Retry after timeout re-sent a non-idempotent write; DB txn committed twice because request id was minted server-side.
- Failover/lock held by a zombie writer without fencing -> two writers (DDIA ch9/10, derived mapping).
- Recomputed component/cluster ids changed between runs; downstream references broke -> mint stable ids once (Barrasa ch9).

## Further depth
DDIA ch11 (batch, derived data), ch12 (streams, dual writes, time, fault tolerance), ch13 (end-to-end argument, integrity vs timeliness, trust-but-verify), ch10 (ID generators, linearizability). Barrasa ch4 (loading), ch9 (entity resolution). dbt structure guide (URL above).

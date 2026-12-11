# Side effects, workflows, background jobs, derived data

Gates for outbox, workflows and failure behaviour are in `SKILL.md`. Sources: DDIA ch5, 8, 11, 12, 13; Richards & Ford ch15, 20; Ford et al. ch9-12.

## Principles
- Label every datum **system of record** or **derived** (cache, index, embedding, aggregate, denormalised copy, matview, search doc). Derived must be rebuildable from the record; every copy has exactly one write path (DDIA ch1, ch13; Ford ch10).
- **Dual writes** (DB + Stripe/email/storage/index/cache from app code): diverge permanently with no error even when every write succeeds, because two stores see concurrent writes in different orders (DDIA ch12 fig 12-4); also partial failure. Never ship one.
- Integrity (no loss/duplicate/contradiction) over timeliness. Derived views are async: not read-your-writes unless you wait or read the record.
- Default synchronous; each async hop justified. Async buys responsiveness not throughput, and the user cannot be told of later failure without a status path (Richards ch15). A sync dependency on a failing service removes fault isolation (Ford ch3).
- Distributed transaction across DB + external API is not available: choose outbox, state machine, or accept compensation.

## Choosing a mechanism
| Need | Mechanism | Notes |
|---|---|---|
| Effect after DB write (email, webhook, index, push) | **Transactional outbox** | event row in same txn; relay after commit |
| Mirror DB changes to another store | CDC from log, or outbox | CDC exposes table schema as public API; prefer outbox/view for contract (DDIA ch12) |
| Multi-step flow with external calls/approvals | **State machine + one orchestrator** | table of states; each state has one retry/exit action |
| Retry an external call safely | idempotency key + stored result | provider key if supported; else own dedup row |
| Scheduled work | cron/job row with run key or lock | no overlapping runs |
| Fan-out to many consumers | events per business outcome | one event per outcome, not per column |
| Long durable multi-step (LLM agents) | checkpoint per step (durable execution) | replay skips logged steps; calls still need idempotency ids; deploy new workflow versions separately for in-flight runs (DDIA ch5) |

## Outbox
**Use when:** any write that must trigger an external effect or another store update.
**How:**
1. Same transaction: state change + outbox row (event id, type, aggregate key, payload, status, attempts, next_attempt_at, created_at).
2. Relay (worker/cron/edge function) claims rows with a skip-locked style claim or lock, sends, marks done. Delivery is **at-least-once**; consumers dedupe on event id.
3. Payload: key + changed fields + prior values; one event per business outcome (key-only events cannot say what changed; per-column events flood: Richards ch15).
4. Bounded attempts, exponential backoff + jitter, status `dead` after max; alert on any dead row; query for stuck work (pending older than N, attempts high).
5. Retention: delete or archive done rows on schedule; index on (status, next_attempt_at).
6. Ordering: per-aggregate order only if the relay serialises per key; otherwise consumers must tolerate reorder (redelivery reorders: DDIA ch12).
7. Check trigger -> function -> write chains for loops: a derived event that re-triggers its producer is a poison loop (Richards ch15).
**Pitfalls:** event published before commit (consumer reads missing row); relay marks done before send is confirmed; outbox row written outside the txn; relay single instance without claim (double send when scaled); payload leaking internal schema.
**Verify:** kill relay mid-send -> exactly one effect after restart (dedupe); fail txn -> no event; dead rows alert fires.

## Idempotent consumers and endpoints
- Exactly-once effect = atomic (effect + dedup record) or idempotent op. Dedup record in **same transaction** as effect (DDIA ch8, ch12).
- Non-idempotent ops: increments, merging upserts, appends. Convert to set-to-value or store request id.
- Client mints key at intent; server `unique` constraint; replay returns stored original response (status and body), same key with different payload = reject (DDIA ch13).
- Key retention >= max retry horizon; cleanup job.
- Concurrent duplicate arrives while first in flight: unique-insert wins, loser waits or returns "in progress".
- Webhook receivers: verify signature, dedupe on provider event id, respond fast and enqueue, treat order as unreliable, **reconcile by polling the provider** since delivery is not guaranteed (DDIA ch12 direct messaging). Sender side: webhooks come from the outbox with retry/backoff/dead-letter.
- Retry only 5xx/timeouts/429 with Retry-After; never validation errors; per-dependency timeout.

## Background jobs and queues
- Job table minimal columns: id, type, payload, status (pending, running, done, failed, dead), attempts, max_attempts, run_at, locked_by/locked_until, last_error, idempotency key.
- Claim atomically (skip-locked claim or conditional update). Lease expiry without a fencing/version check on the write is unsafe: a paused worker wakes and writes after another took over (DDIA ch9) -> guard writes with version or unique constraint.
- Visibility timeout > p99 job time; heartbeat extends.
- Retry: backoff+jitter, cap, classify transient vs permanent; permanent -> dead immediately.
- **Poison message**: loops forever or blocks the queue; need `dead` state and alert on any dead row; a DLQ entry is always an error, never a log line. Resubmitted messages arrive out of order (Richards ch15).
- Concurrency limit per job type; rate caps toward external APIs (LLM, email) need a circuit breaker plus priority lanes.
- Cron runs take a run key (period id) or lock; overlapping runs and missed runs both handled (catch-up on restart).
- Backpressure: bound queue length or age, alert on lag (oldest pending age), not only on depth.
- Dead-letter handling: inspect, fix, replay by re-pending with attempts reset; replay must be safe (idempotent).
- Job status visible to user when they initiated it (queued/running/failed + retry).

## Workflows
- Flow with external side effects = **state machine**: named states, transition table (from, event, to, action), one retry per state, queryable "where is it now" (Ford ch11-12).
- Prefer **stay and retry** over compensating undo. Compensation can fail and has visible side effects; design who repairs. Use compensation only where the apology is cheap (DDIA ch13; Ford ch12).
- Orchestration (one orchestrator per workflow, owns state) for >2 steps, error paths, approvals; choreography only when scale/extensibility matters and failures are rare. Avoid trigger chains.
| Saga shape | Verdict |
|---|---|
| sync + eventual + orchestrated | good default balance |
| async + eventual + orchestrated | attractive when throughput matters |
| async + eventual + choreographed | max scale/decoupling; hardest to debug |
| async + atomic + choreographed | worst; drop atomicity |
- Human-approval or long-wait flows persist workflow state; restart from last completed step (Richards ch15).
- A central router/integration function swallowing everything = accidental SOA smell (Richards ch17).
- Keep a registry of components per workflow so test scope is known (Ford ch12).
- Document temporal couplings (must run before) in ARCHITECTURE; tools cannot detect them.

## Derived data
### Choosing derived storage
| Option | Best for | Refresh | Risk |
|---|---|---|---|
| Compute on read (view/query) | cheap queries | always fresh | read cost |
| Matview / summary table | expensive aggregates | scheduled or incremental | stale; full refresh reprocesses all and may lock |
| Trigger-maintained counter | naturally incremental per-key | synchronous | contention, drift on missed paths |
| Event-fed projection | many readers, separate store | async | lag, rebuild needed |
| Cache (TTL) | hot reads | expiry/invalidate | stale reads; state TTL and cost of stale |
| Search/vector index | retrieval | event or batch | dual-write divergence if app writes both |
- Default: compute on read until measured otherwise. Prefer recomputing to storing; stored derived data goes stale silently.
- Every derived store documents: source, refresh trigger, max staleness, rebuild command, reconciliation check.
- Snapshot reference data needed historically (price, tax rate, plan, model/prompt version) into the record; do not join to "current" (time-dependent joins, DDIA ch12).

### Rebuild and backfill
1. Keep raw input immutable; derive deterministically (clock/random injected) so rerun is recovery ("human fault tolerance", DDIA ch11).
2. Build into a **new table/index**, validate counts/checksums/sample, **atomic swap** (rename or ready flag); keep old for switch-back. Never update a live derived table row by row from a long job.
3. Keep a pre-image or snapshot before bulk writes; link duplicates, don't delete.
4. Failed task attempts must not leave partial output: all-or-nothing or idempotent writes.
5. Risky model changes: run old and new views side by side, shift readers gradually, each stage reversible (expand/contract).
- **Reconciliation** job: recompute from record, diff against derived, report drift counts, alert over threshold; schedule it; also restore-test backups (DDIA ch13 trust but verify).
- Cache invalidation: expire plus invalidate on write path; cache stampede -> request coalescing/jittered TTL; cache key from stable ids, never reusable ids (DDIA ch6 id-reuse leak).
- Derived data and permissions: authorise at read against current state; cached/derived copies must not bypass access rules.
- Event sourcing: not recommended solo; useful slice = immutable ledger for money/audit with corrections as new entries.
- Deletion/GDPR: immutable logs and derived copies complicate deletion; list copies in the data map, plan crypto-shredding only with key-granularity decided up front.

## Failure behaviour per dependency
- Record: SLA or "none", timeout, retry policy, circuit breaker (pool exhaustion or rate cap), degraded behaviour, rollback switch built before risky refactor.
- Rate-capped dependencies (LLM APIs): queue + priority lanes + cache + breaker (Richards ch22).

## Archetypes
| Case | Default | First upgrade |
|---|---|---|
| Send email after signup | outbox row + relay + provider idempotency key | status table, bounce webhook |
| Payment/provider webhook in | verify, dedupe by event id, enqueue, reconcile poll | state machine on order |
| Thumbnail/embedding after upload | job table, status column on record | ready flag + swap on re-embed |
| Search index sync | outbox or CDC to indexer | rebuild-to-new-index + swap |
| Nightly aggregate | recompute table, run key | incremental by day |
| LLM multi-step run | checkpointed state machine, idempotent tool calls | approval states, resume |

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Email/webhook sent but row rolled back, or row saved but no email | grep handlers calling external APIs inside/after a txn without outbox | dual write -> outbox |
| Index/cache disagrees with DB, no errors | compare counts/ids; grep for two writers to one derived store | dual write or missed path -> single write path + reconcile |
| Duplicate side effects on retry | endpoint/consumer lacks key; dedup row outside txn | key + unique in same txn |
| Counter drifts | `x = x + 1` replayed, merging upsert | idempotent op or event ledger |
| Jobs stuck "running" | query running rows past lease; no lease/heartbeat | lease + reclaim + fencing |
| Queue loops one message | attempts unbounded; no `dead` status | max_attempts + dead + alert |
| Dead rows unnoticed | no alert on dead status | alert on any dead |
| Duplicate cron runs | no run key/lock; overlapping schedule | run key or advisory lock |
| Trigger fires itself | trigger -> function -> write graph has cycle | break cycle; guard on origin |
| Webhook handler slow/timeouts | business logic inline | ack then enqueue |
| Missing webhook never noticed | no reconcile poll | scheduled reconcile |
| Status of multi-step flow unknowable | no state column/table; chain of triggers | state machine + orchestrator |
| Compensation code untested | grep undo/rollback functions without tests | stay-and-retry or test failure path |
| Backfill half-applied | job updates live table in place | new table + swap |
| Derived data stale forever | no refresh trigger/rebuild command documented | add trigger, rebuild, reconciliation |
| Historical report changes when prices change | join to current reference table | snapshot value at write |
| Key-only event consumers re-query heavily | anemic payloads | changed fields + prior values |
| One event per column flood | per-field publishing | one event per outcome |
| Retry storm on outage | fixed-interval retries, no breaker | backoff+jitter, breaker |
| Shared DB column rename breaks consumer | external readers of raw tables | view/outbox contract |

## Further depth
DDIA ch12 (dual writes, CDC, DLQ, time), ch13 (end-to-end argument, derived data, reconciliation), ch11 (rebuild, swap), ch9 (leases, fencing), ch5 (durable execution). Richards & Ford ch15, ch17, ch20, ch22. Ford et al. ch9-12 (ownership, orchestration, saga table, state management).

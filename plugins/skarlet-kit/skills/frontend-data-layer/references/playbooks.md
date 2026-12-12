# Playbooks

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Each: Goal / Inputs / Steps / Mistakes / Done when / Sources. Option space in `client-data-strategies.md`, `offline-sync.md`, and `architecture-review` → `references/side-effects-and-derived-data.md`.

## 1. Fetch and cache data in a UI
**Goal:** correct, fast, bounded reads with all states designed.
**Inputs:** endpoint/query, inputs that vary the result, volatility, size, who may see it, existing cache library/conventions.
1. Classify state (server/URL/local/global). Linkable filters/page/tab -> URL. Check: no server data in component state.
2. Define key = every input incl. user id; hierarchical prefix. Check: test changing each input yields new entry.
3. Set freshness window by volatility (default minutes for lists; never leave 0 unless volatile). Decision inputs: fetch fresh.
4. Bound the response (cursor pagination, limit); no per-row fetches; batch/join server side.
5. Parallelise independent queries; prefetch on intent only.
6. Cancel superseded requests; debounce typed input.
7. Design loading (skeleton), refreshing (inline), empty (two kinds), error (classified, retry), offline.
8. Sign-out clears cache. Persisted cache versioned.
9. Polling? multiply interval x payload x clients; prefer focus/reconnect refetch or realtime.
**Mistakes:** form bound to query data (seed draft instead); missing key var; infinite list holding all pages (cap + virtualise).
**Done when:** network panel shows no duplicate/unneeded requests; forced error, slow and empty paths each render; second visit has no spinner; sign-out test passes.
**Sources:** DDIA ch6; RFC 5861; TanStack Query docs.

## 2. Optimistic update with rollback
**Goal:** instant UI that converges to server truth, reverts on failure.
**Inputs:** mutation, affected cache keys (detail + every list containing it), failure modes, can the client predict the result.
1. Confirm eligibility: predictable, reversible, mostly succeeds. Else pessimistic or pending-row.
2. Mint client request id at intent; send it.
3. Cancel in-flight reads for affected keys.
4. Snapshot affected entries (or compute inverse patch if overlapping mutations are possible).
5. Write optimistic value; keep stable client key for new items.
6. On error: restore, show actionable message, keep retry for input if useful.
7. On settle: invalidate affected keys.
8. Guard repeats: serialise per entity or last-intent-wins.
9. Realtime echo: dedupe by client id.
**Checks:** forced failure reverts all affected views (list AND detail AND counts); forced slow shows pending state.
**Mistakes:** no rollback; no cancel (stale response overwrites); snapshot restore erasing a concurrent edit; success toast before confirm; updating list but not count/detail.
**Done when:** three tests pass (failure, slow, rapid double mutation) and request id uniqueness enforced server-side.
**Sources:** TanStack optimistic updates guide; DDIA ch13.

## 3. Add realtime updates safely
**Goal:** live updates that converge, never duplicate, never leak.
**Inputs:** event rate, payload size, who may see which rows, existing cache, reconnect behaviour.
1. Pick transport by table in `client-data-strategies.md`; start with refetch-on-focus if change rate is low.
2. Server authorises per user/row (filtering/RLS); never rely on client filtering.
3. Event payload: entity id, row version, type; avoid full rows unless needed.
4. Handler: invalidate affected keys by default; patch only when version > cached.
5. Fetch after push: refetch until local version >= event version.
6. Catch-up on connect/reconnect: refetch or changes-since-cursor.
7. Dedupe own echoes by client id; reconcile with optimistic values after settle.
8. Lifecycle: subscribe in effect, unsubscribe on unmount, one channel per scope, backoff+jitter, re-auth on token refresh, heartbeat.
9. Coalesce bursts.
**Checks:** kill/restore network -> converges without refresh; two clients converge; 100 mount/unmount cycles leave baseline subscription count; user B never receives user A rows.
**Mistakes:** state outside the cache; no gap catch-up; leaked channels; trusting "connected" flag.
**Done when:** the four checks pass and message/connection metrics are logged (reconnect count).
**Sources:** DDIA ch6, ch10, ch12.

## 4. Offline-first sync with conflict resolution
**Goal:** local-first writes that sync without loss or duplication.
**Inputs:** which entities must work offline; data size per user; single vs multi-user records; constraints (unique, balances); app-version spread; attachment needs.
1. Choose level (0-4, `offline-sync.md`); justify any level >= 3 with a user need. Scope data to a bounded set.
2. Classify each entity's conflict policy (server-wins, field merge, ops, tombstoned set, surface). Write it down (ARCHITECTURE/DECISIONS).
3. Classify constraints hard vs compensatable; design rejection UI.
4. Schema: client uuid ids, `version` (server-assigned, increments on every write), soft-delete tombstone, server `received_at`; client event/send times if events.
5. (order matters) Server write endpoint: request id unique in same txn; version precondition (zero rows or serialization error = conflict); partial updates; response returns new version.
6. (order matters) Pull endpoint: server-assigned monotonic change sequence cursor; paginate to exhaustion; includes tombstones; idempotent apply by (id, version); cursor persisted in same local txn.
7. Client: durable queue in same local txn as the local write; per-entity ordered replay; backoff; pause on auth expiry/too-old app; attention state for rejections.
8. Full resync: triggered by expired cursor, unknown schema, corruption; preserves unsent queue.
9. Local schema versioning with migration -> resync fallback.
10. Attachments: separate resumable upload, ready flag.
11. Test: property tests on merge (commutative, idempotent); simulate offline mid-write, duplicates, reorder, clock skew, kill mid-replay, revoked access, old client, expired cursor; two-device convergence.
12. Metrics: queue age/depth, conflicts, resyncs, sync lag.
**Mistakes:** device-clock ordering; LWW unnamed; hard deletes; time-based cursor; whole-record upsert from old client; single FIFO halting on one failure; client-only constraint checks.
**Done when:** two-device convergence test passes; every entity has a documented policy; full-resync tested; rejection UI exists.
**Sources:** DDIA ch5, 6, 9, 10, 12, 13; Ink & Switch local-first essay.

## 5. Send email/webhook after a DB write (outbox)
**Goal:** effect happens at least once, deduplicated to once, never for a rolled-back write.
**Inputs:** triggering write, effect target (provider, URL), idempotency support at target, acceptable delay, who sees failure.
1. Confirm no dual write exists today (grep external calls near writes).
2. Create outbox table: id (event id), type, aggregate key, payload (key + changed fields + prior values), status, attempts, max_attempts, next_attempt_at, last_error, created_at; index (status, next_attempt_at). Access limited to the relay role.
3. In the business transaction, insert the outbox row with the write. One event per business outcome.
4. Relay: claim batch atomically (skip-locked claim or lease), send with idempotency key = event id, mark done only after confirmed success, else attempts+1 with backoff+jitter; permanent errors -> dead at once.
5. After max attempts -> `dead`; alert on any dead row; add stuck-work query (pending older than N).
6. Consumer/receiver dedupes by event id (own endpoints too).
7. User-visible status where delivery matters (sent/failed/retry).
8. Retention job for done rows.
9. Check trigger chains for loops.
**Checks:** crash relay after send before mark -> second send is deduped; rollback business txn -> no event; two relays -> no double effect; provider down 1h -> drains after recovery.
**Mistakes:** sending inside the txn; marking done before confirm; key-only payload; no dead state; unbounded retry.
**Done when:** four checks pass; stuck/dead queries and alert documented; DECISIONS entry for the async hop.
**Sources:** DDIA ch12 (fig 12-4, DLQ); Richards ch15; Ford ch12.

## 6. Make an API endpoint idempotent
**Goal:** repeated identical requests have one effect and the same response.
**Inputs:** operation, client(s), retry behaviour, effect side(s), key lifetime.
1. Decide key origin: client-generated at intent (header or field), required on non-idempotent methods; reject missing.
2. Table: key (unique, scoped by user/tenant), request fingerprint (hash of payload), status (in-progress/complete), response status+body, created_at.
3. In one transaction: insert key row (unique violation -> duplicate path), perform effect, store response, commit.
4. Duplicate path: same fingerprint + complete -> return stored response; in-progress -> 409/retry-after; different fingerprint -> 422 key-reuse error.
5. External calls inside: pass derived idempotency key to provider; if effect cannot join the txn, use outbox/state machine instead.
6. Convert non-idempotent ops (increment, merge-upsert, append) to set-to-value, or conditional update on version.
7. Retention >= client retry horizon plus margin; cleanup job.
8. Client: reuse key on every retry; timeout = unknown outcome.
**Checks:** fire same request 20x concurrently -> one effect; replay after commit -> identical response; kill after effect before response -> retry returns stored response.
**Mistakes:** check-then-insert instead of unique constraint; key minted per attempt; dedup record outside txn; caching only success paths; no fingerprint check.
**Done when:** concurrency test automated; key table documented; client reuse verified.
**Sources:** DDIA ch8, ch13 (end-to-end argument).

## 7. Background jobs, retries, dead-letter state
**Goal:** work runs at least once, safely repeatable, failures visible.
**Inputs:** job types, duration p99, external dependencies and rate caps, ordering needs, user-visible?
1. Job table (columns in `side-effects-and-derived-data.md`); unique business key to prevent duplicate enqueue.
2. Worker claims atomically with lease; heartbeat; lease > p99.
3. Handler idempotent (upsert by business key, dedup row in same txn, provider key). Writes guarded by version/unique so a stale worker cannot overwrite.
4. Classify errors: transient -> retry backoff+jitter; permanent/validation -> dead immediately.
5. Max attempts then `dead`; store last_error; alert on any dead row and on oldest-pending age.
6. Per-type concurrency and rate limits; circuit breaker for rate-capped APIs.
7. Cron: run key per period or lock; catch-up logic.
8. Replay tool: re-pend dead rows (attempts reset) after fix; safe because idempotent.
9. Expose status to user where applicable.
**Checks:** kill worker mid-job -> reclaimed, one effect; poison job -> dead after N, queue continues; duplicate enqueue -> one job.
**Mistakes:** flag row without lease/fencing; infinite retry; failure only logged; non-idempotent handler; no stuck query.
**Done when:** checks pass; alerts configured; runbook line for dead rows.
**Sources:** DDIA ch9, ch12; Richards ch15.

## 8. Keep a derived table/cache in sync and rebuild it
**Goal:** derived data matches the record within stated staleness and can be rebuilt safely.
**Inputs:** source of record, derivation logic, staleness tolerance, size, readers, permission model.
1. Prove it is needed (compute-on-read measured too slow).
2. Document: source, refresh trigger, max staleness, rebuild command, reconciliation check, owner/single writer.
3. Single write path: derive from the record via event/outbox/CDC/scheduled recompute; app code never writes both.
4. Derivation deterministic, idempotent; time-dependent values snapshotted into records.
5. Rebuild: build new table/index, validate counts and sampled values, swap atomically, keep old until verified; snapshot pre-image before bulk change.
6. Reconciliation job (scheduled): recompute, diff, report drift; alert over threshold.
7. Cache: define TTL, invalidation on write, stampede control, key from stable ids, authz on read.
8. Reads that need read-your-writes read the record or wait on a version.
9. Schema evolution: expand/contract, old and new derived side by side.
**Checks:** drop and rebuild yields identical data; drift injected is detected; reader never sees half-built output.
**Mistakes:** in-place updates by long job; matview full refresh on hot path; no reconciliation; two writers; derived data ignoring permissions.
**Done when:** rebuild rehearsed, reconciliation scheduled, staleness documented.
**Sources:** DDIA ch1, ch11, ch12, ch13.

## Detect (playbook skipped steps)
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Feature "done" with no failure-path test | grep tests for forced error/slow/offline cases | playbook checks skipped -> add them |
| Retry creates duplicates | request id minted per attempt; no unique constraint | playbook 5/6 step 1-3 |
| Job or event rows pile up | oldest-pending age, dead count | playbook 7 step 5 alerts missing |
| Derived data drifts | no reconciliation job | playbook 8 step 6 |

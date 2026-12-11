# Offline and sync design

Gates are in `SKILL.md`. This file is the option space and failure signatures.
Core frame: offline = replication with very high lag; device = leader with hours-to-days lag (DDIA ch6, ch10). Eventual consistency is inevitable once offline exists.

## Decide the level (cheapest that meets the need)
| Level | Behaviour | Cost | Pick when |
|---|---|---|---|
| 0 Online-only + good error states | none offline | lowest | default |
| 1 Cached reads | persisted cache, read-only offline | low | browse/reference apps |
| 2 Write queue (outbox on device) | queued mutations replay on reconnect | medium | few entity types, owner-only data |
| 3 Local DB + sync protocol | reads/writes local, background sync | high | offline is a core promise |
| 4 CRDT / collaborative merge | multi-writer merge | highest | collaborative text, same-record concurrent edits |
- Steps up only on a named user need. CRDT/OT almost never warranted for a single user's own devices (derived).
- Sync-engine model (download all user data) suits small per-user datasets only. Large data: partial sync by scope (project, date window), lazy attachments.
- Ink & Switch local-first ideals (instant, offline, multi-device, longevity, user control) are a target, not a requirement; its own caveats: CRDT history growth, networking unsolved (https://www.inkandswitch.com/essay/local-first/).
- Topology default: **server authority + client queue, not peer-to-peer**. Multi-leader retrofits interact badly with auto-increment, triggers, constraints (DDIA ch6).
- Conflict surface: per-user data under owner-only RLS means conflicts occur only between one user's devices; document it. Shared records raise surface sharply.

## Write path
1. Intent creates a client request id (once; reused on every retry/replay).
2. Apply locally + append to durable queue in one local transaction.
3. Replay in order per entity (parallel across entities ok); stop an entity's chain on a conflict, not the whole queue.
4. Server stores request id under unique constraint in same txn as effect; replay of same id returns original result.
5. Success removes entry; rejection moves entry to a visible "needs attention" state, never silent drop.
6. After queue drains, reconcile local rows with server (read-back by pull).
- Queue entries store intent (operation + args + base version), not final row snapshots, where merge matters.
- Retry only transient errors, backoff+jitter; auth expiry pauses queue and preserves it; app-version-too-old pauses with upgrade prompt.
- Timeouts mean unknown outcome; same id on retry resolves it.
- Mobile OS suspends app between any two steps (DDIA ch9); queue must be crash-safe, replay idempotent.

## Pull path
- Cursor = **server-assigned monotonic sequence/version written at commit**, never client time, `created_at` or `updated_at` alone: in-flight commits with earlier timestamps commit later and get skipped (DDIA ch10/ch13, derived).
- If only timestamps exist: overlap window (re-read last N minutes) + idempotent apply.
- Apply pulls idempotently by (id, version): ignore version <= local.
- Pagination until cursor exhausted; persist cursor in the same local txn as applied rows.
- Deletions travel as tombstones (soft delete rows with version), otherwise pulls never learn of them; keep tombstones longer than max offline duration, then offer full resync for clients older than that.
- **Full-resync path always exists**: client detects cursor too old/corrupt/unknown schema -> wipe local replica, keep unsent queue, redownload.
- Push/realtime payload carries row version; client refetches until local >= pushed (notification outruns read path, DDIA ch10).
- Reads: read-your-writes (keep local optimistic value until server confirms), monotonic reads (second device must not go backwards: never replace a newer local version with older).

## Conflicts
### Detect and policy
- Concurrent = neither write saw the other; not wall-clock (DDIA ch6). Detect with version precondition: edit carries base version; zero rows affected = conflict. Under repeatable-read isolation the server may raise a serialization error instead; treat both as conflict (derived).
- Never order by device clock (phones are wrong, DDIA ch9). LWW drops one concurrent write silently; acceptable only for insert-only or loss-tolerant fields, ordered by server version.
| Policy per entity/field | Use for | Risk |
|---|---|---|
| Server wins + notify | settings, low-value fields | user's offline edit lost; tell them |
| Client wins (force) | rarely; user-explicit overwrite | clobbers other device |
| Field-level merge | records with independent fields | invariants across fields break |
| Op-based (increment/append, deltas) | counters, balances, logs | needs commutative ops; store deltas not totals |
| Set with tombstones | tags, membership | union merge resurrects deletions without tombstones (cart example) |
| Surface to user (diff, pick) | long-form content, high value | UX cost; resolution can itself conflict |
| Text CRDT/OT | collaborative text | complexity, history size |
- Decide per entity AND document it; "last write wins" with no named clock is not a policy.
- No merge preserves cardinality limits ("max 5 items"): server drops or rejects the extra.
- Reorderable lists: fractional/lexicographic positions, not integer index (renumbering conflicts across devices); rebalance occasionally.
- Counters: sync operations, not values.

### Constraints offline
- Classify each constraint **hard** (unique, non-negative balance, capacity: server decides, client check advisory) or **compensatable** (allow, reconcile, apologise: overbooking, oversell). Cost of apology is a business call (DDIA ch10, ch13).
- UI for server rejection on sync is mandatory: reason, what was lost, next action. Validate before irreversible external actions regardless.
- Authorisation re-evaluated by server at sync time against current state, not stamped at write time; permission may have been revoked while offline (DDIA ch10 fig 10-10, derived).

## Time and ids
- Client events store three times: device event time, device send time, server receive time. Corrected event time ~= event time + (receive - send) (DDIA ch12). Keep server received time always.
- Duration measurement: monotonic clock; points in time: UTC.
- Client-generated ids (UUID/ULID) so offline creates need no round trip; server accepts them (unique) and validates ownership. Never expose reusable ids (serial ids after failover/restore) to external stores (DDIA ch6 id-reuse incident).
- Snapshot reference data used historically (price, tax rate, model version) into the record.

## Schema and versions
- Old app versions in the wild (offline devices, installed mobile apps): server accepts missing new fields with defaults; client ignores unknown fields; **old clients round-trip unknown fields** (DDIA ch5 fig 5-1): partial PATCH, not whole-record replace.
- Local DB has its own schema version + migrations; failed migration falls back to full resync, not crash loop.
- Sync API versioned; server can answer "client too old: resync/upgrade".
- Never persist/transport with language-native object serialisers (pickle-class) (DDIA ch5).

## Attachments
- Upload separately (resumable, idempotent key); row references pending attachment id; write ordering: object stored before row marked ready. Do not keep large blobs in the queue.

## Testing
- Merge functions: property tests for commutativity and idempotence (and associativity where claimed); random op orders converge to one state.
- Simulate: airplane-mode toggle mid-write, duplicate delivery, reordered replay, clock skew +/- 1 day, kill app mid-replay, revoked permission, old client version, expired cursor.
- Two-device convergence test is the acceptance test.
- Metrics: queue depth/age, replay failures by class, conflict count, resync count, sync lag per device.

## Archetypes
| Case | Default | First upgrade |
|---|---|---|
| Notes/todo owned by one user | level 3, server-wins or field merge, tombstones | per-field timestamps via server versions |
| Field-data collection | level 2 queue, client ids, hard constraints server-side | attachments pipeline, reconcile report |
| Counters/inventory | op-based deltas, server arbiter | compensatable policy + apology flow |
| Shared document | server-authoritative, surface conflicts | text CRDT |
| Telemetry from devices | append-only events with 3 timestamps | batching + dedup by event id |

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Duplicates after reconnect | replay path: request id minted per attempt? unique constraint? | id minted at send -> mint at intent; add unique |
| Edits silently lost | grep write path for plain upsert/overwrite with no version predicate; "last write wins" comments | add version check + policy |
| Deleted rows return | grep for hard delete, union merge, no tombstone | tombstones; keep past offline window |
| Items missing after sync | pull query filters `updated_at > cursor` / client time | monotonic sequence or overlap window |
| Timeline shows wrong order/dates | ordering by device timestamp | server version/receive time; 3 timestamps |
| Old app erases new fields | upsert of whole object from old model | partial update; round-trip unknown fields |
| Client stuck forever | no cursor-too-old/unknown-schema branch | full-resync path |
| Queue blocks on one failure | single FIFO halts on error | per-entity chains + attention state |
| Rejection invisible | catch block logs only | surface rejection UI |
| Balance/unique broken | constraint checked only on client | server enforces; mark offline check advisory |
| Second device shows older state | applied pull without version compare | ignore version <= local |
| Push shows stale data | fetch after push with no version check | refetch until version >= pushed |
| Reordered list jumps | integer positions | fractional positions |
| Merge diverges across devices | no property test; merge not commutative | add law tests |
| Queue lost on crash | queue in memory or separate txn from local write | durable queue, same txn |

## Further depth
DDIA ch6 (multi-leader, LWW, tombstones, sync engines), ch9 (clocks, pauses), ch10 (constraints, id generators, cross-channel timing), ch12 (three timestamps), ch13 (end-to-end ids, loose constraints, on-device state). Ink & Switch local-first essay.

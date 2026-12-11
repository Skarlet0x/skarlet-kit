# Transactions and concurrency

Sources: DDIA ch8 (core), ch9, ch10, ch12, ch13; Ford ch9; Barrasa ch3. Gates are in `SKILL.md`; this file is the decision knowledge.

## Anomaly → fix table (On Postgres)

| Anomaly | Read committed (default) | Repeatable read | Fix, preferred first |
|---|---|---|---|
| Lost update (read-modify-write) | allowed | loser aborted (40001) | atomic `update … set x = x - n where x >= n` → `for update` → version check → repeatable read + retry |
| Write skew (read premise, write elsewhere) | allowed | allowed | unique/exclusion constraint → `for update` on rows that **exist** → serializable + retry |
| Phantom (absence check, then insert) | allowed | plain reads prevented; phantom-driven write skew allowed | constraint → serializable → materialised lock row (**last resort**) |
| Read skew (two reads, different snapshots) | allowed | prevented | one statement, or repeatable read read-only txn |

- MySQL-style repeatable read does not detect lost updates; the table is Postgres behaviour, so state the engine before reasoning.
- Atomic ops and lost-update detection do not help write skew. `for update` cannot lock rows that do not exist.
- Under repeatable read a version-checked update raises an error rather than returning 0 rows. Handler treats both as conflict *(derived)*.
- Backups, analytics, integrity checks, exports: one snapshot transaction.
- ACID "C" is the app's: undeclared invariants are unenforced. Declare as FK/UNIQUE/CHECK/exclusion; trigger or matview for complex ones (DDIA ch8).
- Uniqueness and non-negative balance need a single decider: the primary. Offline clients and multi-leader setups cannot enforce them; their checks are advisory (DDIA ch6, ch10).

## Technique entries

### Atomic conditional update (default for counters, balances, quotas, stock)
**Use when:** any "decrement if enough" or "increment". **Avoid when:** the check spans several rows → constraint/serializable.
**How:** `update t set bal = bal - :n where id = :id and bal >= :n returning bal`; zero rows = rejected. Put CHECK (bal >= 0) as backstop. Write ledger row in the same statement/transaction.
**Pitfalls:** read in app, compute, write back; ORM `save()`; client-side check then update; increments are not idempotent on retry.
**Verify:** parallel-request test (N concurrent decrements against balance for N-1) ends with exactly one rejection and balance ≥ 0. Concurrency bugs are also an abuse vector: attackers burst requests (DDIA ch8).

### Optimistic version check
**Use when:** user edits a whole record, human think time between read and write, cross-device edits. **How:** `version int` (or `xmin`/etag); `update … set …, version = version+1 where id=:id and version=:v`; 0 rows → conflict UI/merge. Send version from the prior read. **Pitfalls:** partial-field PATCH still needs the version; whole-record upsert from an older model drops unknown columns (lost-field hazard, DDIA ch5).
**Verify:** two-session test: second write fails loudly.

### Pessimistic lock (`for update`, `skip locked`)
**Use when:** short read-decide-write on rows that exist; job claiming (`for update skip locked` = one consumer per row). **Avoid when:** lock held across a network call or human wait. **Pitfalls:** lock ordering deadlocks (always lock in id order); locking the parent but the invariant spans rows not locked. **Verify:** deadlock counters (40P01) in logs.

### Constraint as the arbiter (default for check-then-act)
Unique (username, one-active-subscription via partial unique), exclusion (booking overlap on `tstzrange`), FK. App checks race even at serializable if retry missing; the constraint holds at any isolation level (DDIA ch13). Catch the violation and map to a domain error; never retry it.

### Serializable + retry
**Use when:** invariant spans rows and no constraint expresses it. **How:** wrap whole business operation; retry only on 40001/40P01, cap 3-5 attempts, exponential backoff with jitter. **Pitfalls:** false-positive aborts (loop must tolerate); long transactions raise abort rate; ORMs and client libs do not retry by default; non-database side effects are not rolled back. **Verify:** forced-conflict test proves retry path executes and effect happens once.

### Idempotency (the end-to-end argument, DDIA ch13)
- Dedup cannot be done by TCP, transaction or broker alone. **Client generates the request id per user intent**, sends it on every retry; server inserts it into a `requests`/`processed` table with UNIQUE **in the same transaction as the effect**; ack after commit.
- A timeout means unknown outcome (DDIA ch5, ch9). Retry without the id duplicates; retry with id returns the stored result.
- Non-idempotent: increments, merging upserts (`do update set n = t.n + 1`), email/webhook sends. Make deltas carry an operation id; sends go through outbox.
- Webhook receivers: store provider event id UNIQUE; handler tolerant of duplicates and reordering; add a reconcile poll because delivery is not guaranteed (DDIA ch12).
- Dedup keys expire by policy, not on commit.

### One business operation = one transaction (RPC/stored function)
Multi-statement writes belong in one function: one round trip, atomic, testable. Never hold a transaction across HTTP calls to third parties or user input; one transaction per request (DDIA ch8). Cost: logic in DB is harder to version/test; keep rule definitions single-source and the function migration-managed.

### Side effects and dual writes
- Two systems written separately (DB + search index/vector store/cache/storage object/payment API) diverge permanently under concurrency even if every write succeeds (DDIA ch12 fig 12-4). Fix: single record system, outbox row in the same transaction, relay after commit, consumers idempotent.
- Compensation (saga) only where the apology is cheap; compensations can fail, so name who repairs (Ford ch9).
- Model in-flight state explicitly (`pending`) (Ford ch9).

### Leases and job runners
- Cron overlap / edge-function singletons: advisory lock or `skip locked` claim. A lease with an expiry is unsafe alone: a paused worker acts after expiry. Back the protected write with a version/fencing check (DDIA ch9).
- Queue/job tables: `attempts`, `max_attempts`, `status='dead'`, alert on any dead row; delivery is at-least-once and reordered (DDIA ch12). Consumers safe to run twice.

### Hard vs compensatable constraints (DDIA ch13)
Classify each rule: **hard** (never violated: balance ≥ 0, unique handle; enforced in DB, needs the server) vs **compensatable** (overbooking, oversell; allowed then reconciled with apology path). Integrity (no loss/dup/contradiction) outranks timeliness (stale view): spend design effort on integrity.

### Retry policy
Retry on: serialization failure, deadlock, connection loss before commit (with idempotency id), 429/503 with backoff. Never on: constraint violation, validation, auth. Cap attempts and total time; jitter; retrying on overload worsens it (DDIA ch2, ch8). Timeouts chosen from measured latency distribution.

### Read-after-write across replicas and channels
Reads routed to a replica after a write can miss it; route read-after-write to primary or carry min-version. A push/realtime payload carries the row version; client refetches until local version ≥ pushed (DDIA ch10). Devices must not see state go backwards (monotonic reads). Replication is not backup.

## Pitfalls (distilled failure stories)
- Coupon/credit double-redeem: select balance, then update. Burst of parallel requests spends twice.
- Username/slot/room booking "check then insert": write skew via phantom; only constraint or serializable fixes it.
- Retry loop around a constraint violation spins forever or masks a bug.
- Success ack lost, client retries, payment charged twice: no request id.
- "Locked" job via flag row with timeout; slow worker finishes after a second worker started; both write.
- Transaction held while calling an LLM/payment API: pool exhausted, locks held, migration blocked.
- Last-write-wins on device timestamps silently drops writes; fine only for insert-only rows with server-assigned order (DDIA ch6, ch9).
- Counter row plus detail row updated in separate transactions; counter drifts.

## Detect

| Symptom | Check | Likely cause → fix |
|---|---|---|
| Balance/stock negative or sum ≠ ledger | `select … where bal < 0`; reconcile `sum(ledger)` vs balance | read-modify-write in app → atomic conditional update + CHECK + reconciliation job |
| select-then-update in handler | grep `select` followed by `update`/`insert` on same table in one function; ORM `.save()` after `.get()` | lost update/write skew → table above |
| Duplicate side effects (double emails/charges) | count by business key; check for `requests`/`event_id` UNIQUE | no idempotency key → add client id + UNIQUE in effect transaction |
| Retry on every error | grep `retry`/`catch` around DB calls; look for SQLSTATE filter | blanket retry → 40001/40P01 only |
| Deadlock errors in logs | `40P01`, `deadlock detected` | inconsistent lock order, long txns → lock by id order, shorten |
| `idle in transaction` sessions, pool waits | `pg_stat_activity where state like 'idle in transaction%'` | txn spans network call → move call outside txn / outbox |
| Two stores disagree | compare record vs index/cache/storage object counts | dual write → outbox + idempotent relay + reconcile job |
| Cron job overlapping runs | job duration vs schedule; two rows `running` | no claim/lock → `skip locked` claim + fencing version |
| Queue grows with same message repeating | max attempts missing; `status` values | poison message → attempts cap, dead status, alert |
| Unique check implemented as `if not exists` | grep `exists`/`count(*) = 0` before insert | phantom → UNIQUE + catch violation |
| Test suite passes, prod races | no parallel test | add N-concurrent test using real DB, not mocks |

## Further depth
DDIA ch8 (isolation levels, write skew, serializability, idempotent consumer), ch9 (unknown outcome, clocks, fencing), ch10 (cross-channel timing, constraints), ch12-13 (dual writes, end-to-end argument, integrity vs timeliness); Ford ch9 (ownership, ACID vs BASE, sagas).

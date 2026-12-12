# Schema and data rollout

Premise: code rolls back, schema and data do not. Every schema change must be safe under (a) old code + new schema, (b) new code + old schema during the window where either can be live, (c) the **oldest client still in the field**. (Kleppmann ch5: backward compat = new reader reads old data; forward compat = old reader tolerates new data. Rolling deploys and installed clients need both.)

## Expand / migrate / contract
Three releases minimum for any breaking shape change; never in one PR.
1. **Expand:** add new column/table/field/endpoint/enum value alongside old. Nullable or with default; no rewrite of big tables. Old code unaffected.
2. **Migrate:** dual-write (or write-new, read-old-fallback) → backfill old rows → switch reads (flag-guarded) → verify parity → stop writing old.
3. **Contract:** drop old only after: no code reads it (grep + query log/stats show zero use), oldest-client window elapsed, backup/export of dropped data taken, a full release cycle passed since reads stopped. Contract is its own PR/release, always the last.
Applies equally to: API fields, event/queue message schemas, cache key formats, file formats, stored prompts/config, JSON blobs. Sources: Fowler ParallelChange (martinfowler.com/bliki/ParallelChange.html); Kleppmann ch5.

## Oldest-client window
Define it explicitly: *minimum supported client version* and how long old binaries live (web: hours until reload, PWA/service worker: days; mobile: months; desktop: indefinitely unless forced). Contract may not ship until telemetry shows the old version below an agreed share (e.g. <1% active for 2 weeks) or a forced update has been issued. Server tolerates: unknown fields (ignore, **preserve on round-trip** — a client that reads-modifies-writes drops fields it doesn't know = lost-field hazard, Kleppmann ch5), missing fields (defaults), unknown enum values (treat as "other", never crash). Never reuse a removed field name/tag/column meaning; reserve it. Tag requests with client version to measure the window. Test: replay a request fixture from the oldest supported client against the new server in CI (also a `ship-gate` data-domain line).

## Safe DDL patterns (engine-general; Postgres notes labelled)
| Change | Safe form | Unsafe form |
|---|---|---|
| Add column | nullable/with cheap default | NOT NULL w/o default on large table (rewrite or fail) |
| Make NOT NULL | add check constraint as unvalidated → backfill → validate → set NOT NULL | direct ALTER with full scan under lock |
| Add index | build concurrently / online; one at a time | plain build holding write lock |
| Add FK / unique | add unvalidated/concurrent then validate | immediate full-table validation under lock |
| Rename column/table | expand: add new, dual-write, migrate, contract | RENAME (breaks old code instantly) |
| Change type | new column + backfill + swap | in-place ALTER TYPE rewrite |
| Drop column | contract after reads stop; ignore-column deploy first | drop with live readers |
| Enum add value | add value (non-transactional on some engines) before code uses it | code first |
| Row-level security / policy change | apply in staging with real role matrix; add before removing old | drop-then-add (open window) |
On Postgres: set `lock_timeout` (short, e.g. a few seconds) and `statement_timeout` on migration sessions so DDL fails fast instead of queueing behind a long transaction and blocking all traffic (lock queue pile-up is the classic outage); retry the migration on timeout; prefer `CREATE INDEX CONCURRENTLY` (cannot run in a transaction; leaves INVALID index on failure — check and drop); `ADD CONSTRAINT ... NOT VALID` then `VALIDATE CONSTRAINT`. Each migration file = one concern; non-transactional steps isolated.

## Backfills
**Use when:** populating new column/table/index for existing rows. **How:** separate from schema migration, as an idempotent resumable job; batches by primary-key range (keyset, not OFFSET), size tuned so each batch commits in well under a second to a few seconds; sleep/throttle between batches; checkpoint last id; run off-peak; watch replication lag, lock waits, WAL/IO, p95 of normal traffic and auto-pause on threshold; dry-run with counts first; cap max rows per run (bulk-script cap, also a `ship-gate` data-domain line); write only rows needing change (`WHERE new IS NULL`) so reruns are no-ops; keep dual-write live so rows created during backfill are correct. **Verify:** count of unmigrated rows → 0; sampled row-level parity old vs new; row-count tolerance from history. **Pitfalls:** single huge UPDATE (long lock, bloat, replication lag, rollback storm); backfill as migration holds transaction open for hours; triggers/side effects firing per row (emails, webhooks); backfill overwrites newer writes (use conditional update / compare-and-set or version column); forgetting soft-deleted or tenant-scoped rows; running before dual-write is on, leaving a gap.

## Dual-write and read switch
Dual-write non-atomic across stores: use transaction in same DB, or outbox/CDC for cross-system (Kleppmann ch12 dual-write race). Read switch behind flag with shadow-read comparison (read both, serve old, log diffs) before flipping. Flip back is cheap only while dual-write continues — stop dual-write last.

## Irreversible changes
Drop column/table, destructive transform, type narrowing, merge/split of rows, deleting tenants, anonymisation, key rotation of encrypted data, re-embedding/reindex with replaced index. Rules: **pre-image first** (export of affected rows to restorable storage, tested by actually restoring a sample; replication is not backup — Kleppmann ch6); two-step deletion (soft/rename-to-`_deprecated_` → wait one full cycle → hard drop); dry run with counts, max-count cap, human confirmation of counts; run on a copy of prod data first (not empty dev DB); state the rollback in writing or declare "none, restore from pre-image takes N min". Defer contract by default; storage is cheaper than a restore incident.

## Migration ordering in the pipeline
- Migrations are an explicit pipeline step, before new code goes live (expand) or after old code is gone (contract); never implicit on app boot with N instances racing (take an advisory lock or run as a one-shot job).
- Forward-only migrations in prod; "down" scripts rarely tested — prefer a forward fix. If a down exists, it's tested.
- CI replays all migrations on empty DB **and** upgrades a snapshot of the prior release schema + representative data; compares resulting schema with the declared/generated schema (drift check).
- Verify **live DB state**, not migration folder (ship-gate rule on policies).
- Migration timing measured on prod-sized data in staging; if > a few seconds of lock → redesign.
- Separate schema migration PR from the code PR that uses it when risk is high.

## Non-relational and derived data
Search index, vector index, cache, materialised view, queue message format: build new alongside (index v2), dual-index or backfill, switch alias, keep old for rollback window, then delete. Changing embedding model or chunking = new index, never in-place mutation (vectors from different models are incomparable). Queue messages: consumers deployed first (accept both), producers second, old consumers drained before contract. Stage-then-swap for derived datasets (Kleppmann ch11): build whole output, atomically switch pointer, keep previous (human fault tolerance).

## Backend-as-a-service notes
On Supabase/hosted Postgres with client SDK talking to DB directly: the schema is the public API and policies are the authorization layer; PostgREST-style APIs expose column names, so rename = breaking for all installed clients. Edge/serverless functions deploy separately from migrations and may lag: sequence migration → functions → clients, and make functions tolerate the pre-migration schema for the deploy gap. Preview/branch databases: migration drift between branch and prod is common — rebase on prod migration history before merge.

## Detect (review signatures)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Rename/drop in the same PR as consuming code | diff migrations for `DROP COLUMN`, `RENAME`, `ALTER ... TYPE`, `SET NOT NULL`; compare app code in same diff | single-step breaking change → split expand/migrate/contract |
| Old mobile/desktop client errors after deploy | error rate grouped by `client_version` | contract before window ended → restore column/field; enforce min version |
| Lock pile-up / site hangs during migration | `pg_stat_activity` waiting locks; migration lacks `lock_timeout` | DDL queued behind long txn → set timeouts, retry |
| Migration holds transaction for minutes | duration in migration logs; single `UPDATE` without batches | backfill inside migration → job with keyset batches |
| `CREATE INDEX` without concurrently on big table | grep migrations | write lock → concurrent build |
| INVALID indexes | catalog query for `indisvalid = false` | failed concurrent build → drop and retry |
| Backfill not idempotent | rerun on staging; check for double increments/dup rows | no `WHERE` guard / no unique key → guard, upsert |
| Lost fields after client edit | round-trip test: old client reads new record, saves, compare | typed-struct decode drops unknown fields → preserve extras |
| Strict enum/JSON schema rejecting new values on old client | feed unknown enum to old build/fixture | closed enum → add "unknown" fallback |
| Migration on boot with N instances | grep app startup for migrate calls | race → single migrator job/advisory lock |
| Down migration never run | check CI for down-test | fake rollback → test or declare forward-only |
| Drop without backup | check migration PR for export step | none → pre-image + restore test |
| Dual-write to two stores without outbox | grep for two sequential writes to different systems | partial failure → outbox/CDC |
| Policy migration order leaves window | read migration: drop policy before create | open data access window → create new, then drop old |
| Staging migration instant, prod slow | staging data tiny | no prod-scale test → copy/anonymised snapshot |

## Pitfalls (stories, distilled)
- Migration 12 dropped a policy; migration 30 reintroduced a permissive one; folder looked fine, live DB was open. Check live state.
- Backfill ran as one UPDATE; replica lag blew past read-your-writes assumptions; app showed stale data for an hour.
- Column renamed "cleanly"; cached PWA service worker kept old JS for days → silent 400s for returning users.
- Contract shipped on schedule though 8% of mobile users were still on the old build.
- ID reuse after restore/replica promotion handed one user's id to another (Kleppmann ch6): never reuse identifiers.

## Further depth
Kleppmann ch5 (encoding/evolution, compat directions), ch6 (replication ≠ backup, id reuse), ch11 (stage-then-swap), ch12 (dual writes, outbox); Majors ch11 (per-release comparison); Reilly ch6 (half-finished migrations, decommission). Related skills: `database-design`, `offline-sync`.

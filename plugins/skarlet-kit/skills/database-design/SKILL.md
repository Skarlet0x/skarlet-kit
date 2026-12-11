---
name: database-design
description: Designing, choosing, brainstorming or reviewing transactional data stores (e.g. Postgres) - schema, data models, migrations, indexes, queries, concurrency and search. Use for tables, keys, normalization, soft delete, history, race conditions, idempotency, balances/credits, zero-downtime migrations, backfills, query plans, N+1, pagination, lists missing rows, connection limits and pools, row-level access cost, naming and documenting schema, duplicates, full-text search.
---

# Database design

Scope: transactional stores. Warehouse and pipeline modeling is `data-quality`; policy correctness is `security-gate`; shared-store and derived-data (outbox, dual writes) decisions are `architecture-review` → `references/side-effects-and-derived-data.md`. Many failures here look like performance problems but are correctness bugs, so review wrong data first.

## Reference table
| Working on | Read |
|---|---|
| Model choice, normalization, keys, hierarchies, history, soft delete | `references/data-modeling.md` |
| Races, isolation, locks, idempotency, jobs, dual writes | `references/transactions-and-concurrency.md` |
| Migrations, backfills, compatibility with old clients, jsonb versions | `references/schema-evolution.md` |
| Indexes, plans, pagination, truncation, N+1, RLS cost, pools | `references/indexing-and-queries.md` |
| Naming, definitions, enums, provenance, duplicates | `references/data-dictionary.md` |
| Full-text, fuzzy, multilingual search (On Postgres) | `references/search.md` |
| Step-by-step tasks | `references/playbooks.md` |

## Intake
1. System of record or derived? Who writes each table (jobs and backfills count)?
2. Which 5-10 queries and writes must it serve, with volumes and poll rates? Write them as real queries first and cut columns no question needs.
3. Which invariants must never break (balance, uniqueness, overlap)? Hard or compensatable?
4. Who consumes it: other apps, installed clients, replicas, exports? Oldest supported client?
5. Which engine, isolation level, pooler and connection limit?
6. History and time semantics: as-of, audit, undo, erasure, retention per table.
7. Is a named, measured pain driving any non-default choice?

## Decisions and defaults
- Normalized relational on the existing store; surrogate PK plus UNIQUE natural key; UUID when exposed or client-generated.
- Concurrency order: atomic statement, constraint, `for update`, version check, serializable plus retry.
- One business operation is one transaction or server-side function, with no network call inside.
- Money and credits: append-only ledger, derived balance, reconciliation.
- Migrations: expand, batched backfill, validate, contract in a later release.
- Reporting stays off the transactional hot path (view, materialized view, replica or export).
- Different engine (document, graph, search): only after a named query fails measured on the default.

## Gates
Unbounded reads and aggregates (wrong data without an error)
- Every list query has an explicit `limit`/`range`, because REST layers cap rows silently (PostgREST: 1,000) and the result is wrong with no error. "Small by nature" must be defensible per table (settings, pricing: yes; user-generated: no). Detect: `grep -rn "\.select(" src/ | grep -vE "\.limit\(|\.range\(|\.single\(|\.maybeSingle\("`.
- Aggregate, sort and filter in the database, never in JS over a fetched list, because a client-side total over a truncated read is a financial-correctness bug that appears when the table crosses the cap.
- Full reads, exports, syncs and migrations page to exhaustion and assert completion (count compare).
- Nested selects carry their own `order` and `limit`; multiply payload by poll interval and users before shipping.
- Pagination keys are unique (sort column plus id); sync cursors are a server-assigned monotonic sequence, never client time.

Concurrency and integrity
- Read-modify-write is one statement, `for update`, or a version-checked update; check-then-act is backed by a unique/exclusion constraint, a locked parent row, or serializable plus retry, because app-level checks race.
- Retry only on SQLSTATE 40001/40P01, capped with jitter, never on constraint violations or overload. A lease with an expiry is backed by a version or fencing check on the protected write.
- A non-repeatable user-initiated write carries a client request id under UNIQUE in the effect transaction, because a retry cannot dedupe a commit whose ack was lost.
- Find-or-create keys on the natural key only, backed by a unique constraint; parents first, in one transaction.
- Write a parallel-request test against a real database for every balance, quota or counter.
- Transactions never span a third-party, LLM or user-wait call: pool exhaustion and blocked DDL follow.
- Two stores written separately (database plus index, cache, object storage) diverge; use one record system plus outbox.

Schema and meaning
- Types carry meaning (money `numeric` or integer minor units, `timestamptz` UTC). NOT NULL, FKs with explicit `on delete`, UNIQUE and CHECK declared where the invariant lives.
- State what NULL means per nullable column; never default a boolean to false when "unknown" is possible.
- Snapshot historically needed reference data into the record (price, tax, FX rate, plan, model and prompt version).
- A retired value, column name or jsonb key is never reused with a new meaning. jsonb carries `schema_version`. Non-reusable ids only go to external systems (not serial ids after a restore); 64-bit ids go to JavaScript as strings.
- Units, currency, timezone and inclusivity live in the name or comment; FKs are named by role; no overloaded `parent_id`; "exactly one of" links get a CHECK.
- Subtype table only with its own columns or constraints; lookup table only if facts attach to the value, otherwise a CHECK column.
- Recursive queries carry a cycle guard and depth cap; symmetric edges are stored once (`a < b`).
- Every table has a `comment` stating one row per what; vague predicates are defined once with their threshold context in DECISIONS.
- Duplicates are linked, not merged in place: evidence and score per link, conflicting strong ids veto fuzzy matches, rejected pairs recorded, master id minted once.
- Retention is set per table for personal data and LLM logs.

Migrations
- Compatible with the running and oldest supported client: expand, migrate, contract across releases, because both versions are live during a deploy. Name the oldest supported client and test against it.
- Fast DDL is separate from slow backfill (nullable column, batched backfill, then constraints). Test on production-shaped data; keep a pre-image, because rolling back code does not repair data.
- Prompts and tool queries that depend on new schema ship after the migration.

Indexing, access cost, connections
- Index every foreign key and measured filter/sort; read the plan as the production role with row-level policies on, because fast-as-owner proves nothing. Create indexes `concurrently`; document each index's purpose; drop zero-scan ones.
- On Postgres: wrap session functions in policies as `(select auth.uid())` so they evaluate once, and index the policy's filter column.
- Connection budget: sum of pool × instances × apps (serverless included) stays under the store's limit; serverless uses a transaction-mode pooler.
- Every performance claim carries a number (p50/p95/p99, rows, multiplier).

## Top pitfalls
1. Unbounded read silently truncated; client-side totals wrong.
2. N+1 in every disguise: RPC per row, edge function per row, serial loop over a plural API, awaited side effects in a loop, `sleep` as rate-limit workaround. Fix order: join/embed (bounded), view, `in (ids)` batch, bounded parallelism. Detail: `references/indexing-and-queries.md`.
3. Read-modify-write in app code; check-then-insert without a constraint.
4. Retry without request id, or retry on constraint violations.
5. Single-step rename/NOT NULL/whole-table update while old clients run; contract shipped with expand.
6. `select *` unfiltered on a shared table; personal data dragged past retention.
7. Mutable reference data joined into history; vague boolean flags; reused enum values.

## Review output
Wrong data first (truncation, missing filter, client aggregate, races), then integrity (constraints, migrations), then N+1 and over-fetch with multipliers ("50 rows × 1 edge call"), then indexing. Each reference ends with a Detect table to use as the checklist.

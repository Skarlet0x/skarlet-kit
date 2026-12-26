---
name: database-design
description: 'Transactional database design and queries (e.g. Postgres). Use for schema, keys, migrations, indexes, query plans, N+1 queries, ORM loading, pagination, transactions, connection pools, row-level access, or full-text search.'
---

# Database design

Scope: transactional stores. Warehouse and pipeline modeling is `data-quality`; policy correctness is `security-gate`; outbox and dual writes are `architecture-review` → `references/side-effects-and-derived-data.md`. Review wrong data first: many failures here look like performance problems but are correctness bugs.

## Reference table
| Working on | Read |
|---|---|
| Model choice, normalization, keys, hierarchies, history, soft delete | `references/data-modeling.md` |
| Races, isolation, locks, idempotency, jobs, dual writes | `references/transactions-and-concurrency.md` |
| Migrations, backfills, compatibility with old clients, jsonb versions | `references/schema-evolution.md` |
| Indexes, plans, pagination, truncation, N+1, RLS cost, pools | `references/indexing-and-queries.md` |
| Naming, definitions, enums, provenance, duplicates | `references/data-dictionary.md` |
| Full-text, fuzzy, multilingual search (on Postgres) | `references/search.md` |
| Step-by-step tasks | `references/playbooks.md` |

Each reference ends with a Detect table to use as the review checklist.

Establish first: the 5-10 real queries and writes with volumes and poll rates (cut columns none of them needs), the invariants that must never break, and who else consumes the data.

## Defaults
- Normalized relational on the existing store; surrogate PK plus UNIQUE natural key; UUID when exposed or client-generated. Another engine only after a named query fails measured on the default.
- Money and credits: append-only ledger, derived balance, reconciliation.
- Reporting stays off the transactional hot path (view, materialized view, replica or export).

## Gates
Unbounded reads and aggregates (wrong data without an error)
- Every list query has an explicit `limit`/`range`: REST layers cap rows silently (PostgREST: 1,000). "Small by nature" must be defensible per table (settings: yes; user-generated: no). `grep -rn "\.select(" src/ | grep -vE "\.limit\(|\.range\(|\.single\(|\.maybeSingle\("`.
- Aggregate, sort and filter in the database, never in client code over a fetched list: totals go wrong once the table crosses the cap.
- Full reads, exports, syncs and migrations page to exhaustion and assert completion (count compare).
- Nested selects carry their own `order` and `limit`; multiply payload by poll interval and users before shipping. No unfiltered `select *` on a shared table.
- Pagination keys are unique (sort column plus id); sync cursors are a server-assigned monotonic sequence, never client time.
- N+1 also hides as an RPC or edge function per row, a serial loop over a plural API, or `sleep` as a rate-limit workaround. Fix order: bounded join/embed, view, `in (ids)` batch, bounded parallelism.

Concurrency and integrity
- Guard order: atomic statement, constraint, `for update`, version check, serializable plus retry.
- Retry only on SQLSTATE 40001/40P01, capped with jitter, never on constraint violations or overload. A lease with an expiry is backed by a version or fencing check on the protected write.
- A non-repeatable user-initiated write carries a client request id under UNIQUE in the effect transaction, because a retry cannot dedupe a commit whose ack was lost.
- Find-or-create keys on the natural key only, backed by a unique constraint; parents first, in one transaction.
- One business operation is one transaction or server-side function, and it never spans a third-party, LLM or user-wait call: pool exhaustion and blocked DDL follow.
- Two stores written separately (database plus index, cache, object storage) diverge; use one record system plus outbox.
- Balances, quotas and counters get a parallel-request test against a real database.

Schema and meaning
- Money is `numeric` or integer minor units, time is `timestamptz` UTC. NOT NULL, FKs with explicit `on delete`, UNIQUE and CHECK are declared, not assumed.
- State what NULL means per nullable column; never default a boolean to false when "unknown" is possible.
- Snapshot reference data needed later into the record (price, tax, FX rate, plan, model and prompt version).
- A retired value, column name or jsonb key is never reused with a new meaning; jsonb carries `schema_version`. External systems get only non-reusable ids (serial ids repeat after a restore); 64-bit ids go to JavaScript as strings.
- Units, currency, timezone and inclusivity live in the name or comment; FKs are named by role; "exactly one of" links get a CHECK. Every table has a `comment` saying what one row is.
- Subtype table only with its own columns or constraints; lookup table only if facts attach to the value, otherwise a CHECK column.
- Recursive queries carry a cycle guard and depth cap; symmetric edges are stored once (`a < b`).
- Vague predicates ("active") are defined once, threshold in DECISIONS.
- Duplicates are linked with evidence and score, not merged in place; conflicting strong ids veto fuzzy matches; rejected pairs are recorded.
- Retention is set per table for personal data and LLM logs.

Migrations
- Expand, batched backfill, validate, contract in a later release, because old and new code are both live during a deploy. Name the oldest supported client and test against it.
- Fast DDL is separate from slow backfill. Test on production-shaped data; keep a pre-image, because rolling back code does not repair data.
- Prompts and tool queries that depend on new schema ship after the migration.

Indexing, access cost, connections
- Index every foreign key and measured filter/sort; read the plan as the production role with row-level policies on, because fast-as-owner proves nothing. Create indexes `concurrently`; document each one's purpose; drop zero-scan ones.
- On Postgres, wrap session functions in policies as `(select auth.uid())` so they evaluate once, and index the policy's filter column.
- Connection budget: pool × instances × apps (serverless included) stays under the store's limit; serverless uses a transaction-mode pooler.
- Performance claims carry numbers (p50/p95/p99, rows).

## Review output
Order: wrong data, integrity, N+1 and over-fetch with multipliers ("50 rows × 1 edge call"), then indexing.

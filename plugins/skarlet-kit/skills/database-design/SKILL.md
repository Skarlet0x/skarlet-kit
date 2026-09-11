---
name: database-design
description: Transactional database schema, indexing and query design — Postgres, Supabase, and any SQL backend. Use when designing tables or migrations, writing or reviewing queries, adding an index, debugging a slow page or API, reviewing data-access code, or when the user mentions N+1, query performance, pagination, connection pooling, or a list that seems to be missing rows.
---

# Database Design

Covers the transactional side. Warehouse and analytics modeling is `data-quality`; row-level policy *correctness* is `security-gate`; this is schema, queries, and the failures that look like performance problems but are actually correctness bugs.

## Start here: unbounded reads silently truncate

**The highest-value check in this skill, because it produces wrong answers rather than errors.**

REST layers over Postgres impose a row cap — PostgREST defaults to **1,000**. A query that exceeds it returns the first 1,000 rows **with no error and no indication anything was dropped**. Everything downstream keeps working and is quietly wrong.

The consequences scale with what you do with the rows:

- A list silently loses entries. Users report "my thing disappeared"; logs show nothing.
- **An aggregate computed client-side over a truncated read is a financial-correctness bug.** A dashboard summing a ledger with `select("*")` and no limit reports a total that is simply wrong once the table crosses the cap — and it crosses silently, on an ordinary Tuesday, with no deploy.

Audit it directly:

```bash
# every list query should have one of these; find the ones that don't
grep -rn "\.select(" src/ | grep -vE "\.limit\(|\.range\(|\.single\(|\.maybeSingle\("
```

Rules:

- **Every list query gets an explicit `limit`/`range`.** Unbounded is never the default, even on a table that is small today — "small by nature" is a claim you should be able to defend per table (a settings or pricing table, yes; anything user-generated, no).
- **Aggregate in the database.** `count`, `sum`, `avg` belong in SQL or an RPC, never computed in JS over a fetched list. This is faster *and* it is the only version that stays correct past the cap.
- **Sort and filter in the database too.** Fetching everything and sorting client-side to pick the newest is the same bug wearing a different hat.
- Paginate with server-side ranges and an exact count, so the UI knows there is more.
- **Embedded/nested selects need their own `order` and `limit`.** Embedding a child collection to display one row of it pulls the entire collection per parent.

Multiply by poll interval before shipping: a 1,200-row payload refetched every 3 seconds is ~24,000 rows a minute, per user.

## N+1 — every shape it takes

The classic is a query inside a loop, but in practice it arrives disguised:

| Shape | What it looks like |
|---|---|
| Query per row | Rendering a list, fetching detail for each item |
| **RPC per row** | One `count` call per session on a page with 24 sessions |
| **Edge function per row** | A 50-row page firing 50 concurrent cold starts |
| **Serial loop over a plural API** | Generating signed URLs one at a time when `createSignedUrls` takes an array |
| Re-fetching what the caller holds | Re-querying a title inside a loop the caller already has the title for |
| Sequential side effects | Sending 30 emails in an awaited loop, UI frozen for 20 seconds |

Fixes, in order of preference:

1. **One query with a join or an embedded select**, bounded.
2. **A database view** that pre-joins what the screen needs — a listing page should hit one view, not assemble itself from parts.
3. **Batch the call**: `in (...)` over collected ids, or the plural API.
4. **Parallelize** only when it genuinely must be N calls, and bound the concurrency.

A deliberate `sleep` inside such a loop is worth grepping for specifically — it turns a slow path into an unusably slow one, and it is almost always a workaround for a rate limit that batching removes.

## Over-fetching

- `select("*")` with **no filter** on a shared table returns every row platform-wide to render one screen. Filter on the scoping column.
- Select the columns you need. `select("*")` also drags personal data into places your retention policy never mentioned — see `privacy-consent`.
- Do not fetch an entire directory to hydrate twenty rows; fetch the twenty ids.

## Indexing

- **Index every foreign key.** Postgres does not do this for you, and the missing index shows up as a sequential scan on every join.
- Index the columns you filter and sort by. A composite index is ordered — `(tenant_id, created_at)` serves a filter on `tenant_id` and a sort on `created_at`; the reverse order does not.
- A partial index for a common narrow filter (`WHERE status = 'active'`) is smaller and faster.
- **Read the query plan rather than guessing.** `EXPLAIN ANALYZE` — a sequential scan on a large table, or an estimate far from the actual row count, is where to look.
- Every index costs write throughput and storage. Unused indexes are pure overhead; check usage stats before adding more.
- Create indexes **concurrently** in production — a plain `CREATE INDEX` locks the table.

## Row-level security has a cost

Correctness is `security-gate`'s job; the performance shape belongs here:

- A policy is a predicate applied **per row**. A policy containing a subquery can run that subquery per row.
- Wrap the session function so it is evaluated once rather than per row — `(select auth.uid())` rather than a bare call, which is the single most common RLS performance fix.
- Index the column the policy filters on. An unindexed policy predicate turns every read into a scan.
- Check the plan **with policies enabled**, as the role that will run it. A query that is fast as the owner can be slow as an ordinary user.

## Schema

- **Types carry meaning.** Money is `numeric`, never a float. Timestamps are `timestamptz`, stored UTC. Enums or check constraints over free-text status columns.
- `NOT NULL` wherever null is not a legitimate value — so the write fails at the boundary rather than the dashboard failing at read time.
- Foreign keys with deliberate `ON DELETE` behavior. "It never happens" is not a constraint.
- Unique constraints on natural keys. "Should be unique" is how duplicate rows appear.
- Generated or view-derived columns to avoid exposing raw sensitive values — expose a derived `age`, keep `date_of_birth` server-side.

## Migrations

- Backward compatible with the running version: during a rolling deploy both versions are live. **Expand, migrate, contract** across releases.
- Run against a copy of production-shaped data, not an empty dev database.
- Every migration has a stated rollback; destructive ones are preceded by a verified snapshot.
- Migrations are a log, not a state — reconcile to the net result and verify against the live database.

## Connections

- Pool sized against the database's actual connection limit, not optimistically. Serverless multiplies this: every concurrent invocation may want a connection, so use a pooler.
- Long transactions hold connections and block migrations. Keep them short; never hold one across a network call to a third party.

## Writes deserve the same care as reads

A codebase with many read hooks and few mutation hooks usually has writes with no pending state, no retry, and no rollback. Worth checking explicitly: a write path should show progress, handle failure, and — where it updates a list the user is looking at — apply optimistically with a rollback on error.

## Review output

Lead with anything that produces **wrong data** (truncation, missing filter, client-side aggregate), then N+1 and over-fetching with the concrete multiplier ("50 rows × 1 edge call"), then indexing. Every performance finding carries a number; a claim that something is slow without a measurement is not actionable.

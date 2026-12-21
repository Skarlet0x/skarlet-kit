# Indexing, queries, pagination, connections

Sources: existing kit skill (production lessons, preserved); DDIA ch2, ch4, ch12; Ford ch6; Barrasa ch3. Full-text and vector search: see `search.md`.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## Truncation: the highest-value check (wrong answers, no error)
- REST layers over a database impose a default row cap (PostgREST: 1,000). Over-cap results return the first N rows with **no error and no signal**.
- Silent consequences: lists lose entries ("my thing disappeared"); a client-side aggregate over a truncated read is a financial-correctness bug that appears on an ordinary day when the table crosses the cap.
- Rules: every list query has explicit `limit`/`range`; aggregates (`count/sum/avg`) in SQL/RPC, never JS over a fetched list; sort and filter in the database; embedded/nested selects carry own `order` + `limit`; paginate with server ranges plus exact count.
- "Small by nature" must be defensible per table (settings, pricing: yes; anything user-generated: no).
- Multiply payload by poll interval and users: 1,200 rows every 3 s is 24,000 rows/min/user.
- Full reads, exports, syncs, backups, migrations fetch every page and assert completion (count compare, last page short). Never a default limit.

## Pagination
| Option | Best for | Risk |
|---|---|---|
| Keyset (`where (sort_col, id) < (:s, :id) order by sort_col desc, id desc limit n+1`) | feeds, infinite scroll, sync, large tables | no jump-to-page; cursor must encode every sort column |
| Offset/limit | small bounded admin lists | skips/duplicates under concurrent inserts; cost grows with offset |
| Server range + exact count | table UIs needing total | `count(*)` itself is a scan on large tables; use estimate or cap beyond threshold |
- Sort key must be unique: append `id` tie-breaker or pages repeat/drop rows at ties.
- Sync pull cursors: monotonic server-assigned sequence at commit, never client time or bare `created_at` (in-flight commits get skipped); apply idempotently with overlap window (DDIA ch10, ch13) *(derived)*.
- Fetch `n+1` to know there is a next page. Index must match the order-by (`(tenant_id, created_at desc, id desc)`).
- Pagination inside embedded children needs its own limit per parent.

## N+1 shapes
| Shape | Fix order |
|---|---|
| **IQ-01** Query per row | one join/embedded select (bounded) → view that pre-joins → `in (ids)` batch → bounded parallelism |
| RPC per row (count per session ×24) | aggregate view/RPC returning all rows |
| Edge/serverless function per row | batch endpoint; cold starts multiply tail latency (tail of N parallel calls = slowest, DDIA ch2) |
| Serial loop over a plural API (signed URLs one at a time) | the array variant |
| Re-fetch of data caller holds | pass it down |
| Sequential awaited side effects (30 emails) | queue/outbox + worker |
- ORMs hide N+1 behind lazy attributes; enable query logging in tests and assert query counts. Eager loading by ORM: Django `select_related` (a join, for foreign keys and one-to-one) and `prefetch_related` (a second query, for many-valued relations); SQLAlchemy `selectinload` for collections, `joinedload` for many-to-one, and `raiseload`/`lazy="raise"` so a lazy load fails in tests; Prisma `include`.
- A `sleep` inside a loop is a rate-limit workaround that batching removes.
- Writes need the same care as reads: a codebase with many read hooks and few mutation hooks usually has writes with no pending state, retry or rollback (see `frontend-data-layer` → `references/client-data-strategies.md`).
- Over-fetching: `select *` unfiltered on shared table; columns beyond need drag personal data past retention; fetch the twenty ids, not the directory.

## Index design
- Index every foreign key (Postgres does not). Index what you filter, join, order and enforce uniqueness on, nothing by guesswork.
- Composite index order: equality columns first, then range/sort; usable for leftmost prefix only. `(tenant_id, created_at)` serves filter on tenant + sort by created_at; reverse order does not. Index on (a,b) is useless for filtering on b alone (DDIA ch4).
- Partial index for narrow hot filter (`where status='active'`, `where deleted_at is null`). Expression index when the query uses the expression. Covering/`INCLUDE` only for a measured hot read: duplicates data, slows writes.
- Index types (generic): B-tree default; hash rare; GIN for jsonb containment, arrays, full-text, trigram; GiST/exclusion for ranges/geo; BRIN for huge append-ordered tables; vector indexes are approximate (measure recall vs exact scan).
- Every index costs write throughput, storage, and on Postgres can disable HOT updates; check `pg_stat_user_indexes` for zero-scan indexes before adding more, drop the unused.
- Document each index's purpose (which query/constraint) next to its migration.
- Create `concurrently` in production; verify valid.
- Bloat: after mass delete disk does not shrink; vacuum reclaims for reuse, not for the OS (DDIA ch4).
- Time-partition logs so retention is a partition drop *(derived)*.

## Reading a plan (On Postgres: `explain`)
1. `explain (analyze, buffers)` on production-shaped data **as the role the app uses**, RLS on.
2. Compare estimated vs actual rows per node; a >10× gap = stale statistics or correlated columns → `analyze`, extended statistics.
3. Seq scan on large table with selective filter → missing/unusable index. Seq scan on tiny table or low-selectivity filter is correct.
4. Nested loop with a high inner loop count = N+1 inside the planner; fix the join key index or rewrite.
5. Sort or hash spilling to disk (`external merge`) → index for order, or work_mem for that query.
6. Index present but unused: type mismatch/cast, function on column, leading wildcard, wrong column order, low selectivity, or OR across columns.
7. Measure before/after with p50/p95/p99 on realistic load; one fast run is not a result. Report the number with the change.

## Row-level access cost (On Postgres / Supabase RLS)
- A policy is a predicate per row; a subquery in a policy can run per row. Wrap session functions so they evaluate once: `(select auth.uid())`, not bare `auth.uid()`; this is the most common RLS performance fix.
- Index the policy's filter column; policy joins on membership tables get an index on the membership key.
- Check plan as ordinary user role with policies on. Fast-as-owner proves nothing. Correctness of policies is security-gate's job.
- Security-definer views/functions bypass policies; use deliberately.

## Connections and pools
- Budget: sum(pool size × instances × applications, serverless concurrency included) < database connection limit minus admin headroom. Per-app quota in config, adjust from metrics (Ford ch6).
- Serverless/edge: use the transaction-mode pooler; no session state (prepared statements, `set`, advisory session locks, temp tables) across statements through a transaction pooler.
- First symptom of exhaustion: connection waits and timeouts, not errors in queries. Alert on wait time and pool saturation.
- Short transactions; never across third-party/LLM calls. Statement timeout and idle-in-transaction timeout per role.
- Reporting/analytics on its own path (view, replica, export) so parallel report threads cannot starve transactions (Ford ch6).
- Replica reads are stale; route read-after-write to primary.

## Materialisation
Index, cache, matview move cost between write and read (DDIA ch13). Cache only after measurement; define key, owner, expiry, invalidation, cold behaviour. Derived data updates are deterministic and idempotent so recovery = rerun.

## Detect

| Symptom | Check | Likely cause → fix |
|---|---|---|
| List shows exactly 1,000 (or 100/50) rows; totals stop growing | `grep -rn "\.select(" src/ \| grep -vE "\.limit\(\|\.range\(\|\.single\(\|\.maybeSingle\("`; compare `count(*)` to returned length | row cap truncation → explicit range + exact count + SQL aggregation |
| `reduce`/`sum` in JS over fetched rows for money | grep `.reduce(` near query results | client aggregate → RPC/view |
| Page repeats or skips rows | order-by without unique tiebreaker; offset pagination under writes | non-unique sort → keyset with id |
| Requests per page = rows per page | network tab/query log count vs rows | N+1 → table above |
| Seq scan on table > ~10k rows with selective filter | explain | missing index |
| FK column without index | `select` from catalog: FK columns not leading any index | add index |
| Slow only for end users, fast as admin | explain as role with RLS | per-row policy function/subquery → `(select …)` wrap + index |
| Index with zero scans, large size | `pg_stat_user_indexes.idx_scan = 0` | unused → drop |
| `connection timeout` spikes after scaling or adding an app | pool config × instances sum | over-subscribed limit → pooler + quotas |
| Edge function p95 high only on list screens | per-row invocations | fan-out → batch |
| `select *` with no `where` on shared table | grep | unfiltered over-fetch + data exposure → scope + columns |
| Poll interval < 10 s on list endpoint | grep `refetchInterval`/`setInterval` | rows × rate → realtime/ETag/narrow query |

## Further depth
DDIA ch4 (index types, write cost, vector approximation), ch2 (percentiles, tail amplification, retry storms), ch12-13 (derived data costs); Ford ch6 (connection management, reporting separation); Barrasa ch3 (EXPLAIN habits).

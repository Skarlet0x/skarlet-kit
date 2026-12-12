# Playbooks: database-design

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Detail lives in the reference files; steps here name the decision and default. Format per playbook: Goal, Inputs, Steps, Mistakes, Done when.

## 1. Design a schema for a new feature
**Goal:** tables, constraints, access rules the feature needs, nothing more.
**Inputs:** feature description; existing schema (read it); expected row counts per table; which apps/clients touch it; oldest supported client.
1. Write 5-10 competency questions the data must answer, as real queries, vague terms resolved (Alexopoulos ch8). Cut any column no question or write path needs.
2. Label each entity: system of record vs derived. Default: normalized; derived only with a named update path.
3. Per entity: surrogate PK (UUID if exposed or client-generated), natural-key UNIQUE, owner column for access scoping. *Check:* every query's filter column exists.
4. Constraints before code: NOT NULL wherever null is not legitimate; FKs with explicit `on delete`; CHECKs for ranges/enums; exclusion for overlaps; "exactly one of" CHECKs. Write down what NULL means where nullable.
5. Types: money as integer minor units or `numeric`, never float; `timestamptz`; text keys for enums (CHECK, not lookup table unless facts attach).
6. Snapshot columns for anything historically needed (price, rate, plan, model/prompt version). Devices' times: add server `received_at`.
7. Hierarchy? one edge meaning per table; cycle guard + depth cap in queries.
8. Concurrency: list every read-modify-write and check-then-act; assign technique from transactions-and-concurrency.md. Idempotency key for non-repeatable user actions.
9. Access control: default-deny policies; index policy columns; wrap session function in `(select …)`.
10. Indexes: FK indexes + the indexes the competency queries need; verify with explain on generated production-sized data.
11. Comments on every table and non-obvious column (Playbook 10). Retention per table for personal data.
12. Migration as expand-only; seed data; generated types.
**Mistakes:** jsonb for relational data; status text without CHECK; boolean defaulting false for unknown; one `parent_id` for everything; floats for money; no UNIQUE on natural key.
**Done when:** competency queries run on seed data; constraints reject bad inserts in tests; explain shows indexes used; comments present; DECISIONS entry for non-obvious choices.
**Sources:** Alexopoulos ch8, ch12; DDIA ch3, ch8.

## 2. Write a zero-downtime migration
**Goal:** change schema while old and new code and clients run.
**Inputs:** the change; table sizes; oldest supported client; deploy order; a production-shaped copy; current long transactions.
1. Classify with the risk table (schema-evolution.md). Anything beyond "safe" = multi-release plan written first.
2. (order matters) Plan phases: expand → writers → backfill → switch reads → contract. Assign each to a release. Contract only after oldest supported client no longer uses old shape.
3. (order matters) Expand migration: additive only; `lock_timeout` set; indexes `concurrently`; constraints `not valid`.
4. Deploy code that writes new and reads with fallback. *Check:* old client build still works against new schema (run its test suite or smoke).
5. Backfill: batches by PK range, per-batch commit, throttle on replication lag, idempotent predicate, progress log, abort switch. *Check:* dry-run counts; sample 20 rows; run on prod-shaped copy and record duration and lock time.
6. (order matters) Pre-image: export affected columns before destructive backfill.
7. Validate constraints, then NOT NULL. Compare old vs new reads (shadow) before switching.
8. Switch reads behind flag; watch error rate by app version.
9. (order matters) Contract in a later release; snapshot first; drop.
10. Rollback statement for each phase: forward fix by default.
**Mistakes:** single `update` of whole table; rename in place; contract in the same release; migration queued behind a long transaction (blocks all traffic); forgetting generated-type regeneration.
**Done when:** zero null/invalid rows by count query; old and new clients verified; contract executed or scheduled with date; migration diff against live schema is empty.
**Sources:** DDIA ch3, ch5, ch11, ch13; Alexopoulos ch14.

## 3. Add or fix an index from a query plan
**Goal:** a measured speedup with controlled write cost.
**Inputs:** the slow query with real parameters; role used in prod; table sizes; current p50/p95/p99.
1. Reproduce on production-shaped data as the production role (RLS on). Record timing 5+ runs.
2. `explain (analyze, buffers)`. Apply "Reading a plan" in indexing-and-queries.md: est vs actual rows, seq scan, loop counts, spills.
3. Rule out non-index fixes first: missing `limit`, `select *`, N+1, function on column, type cast, stale stats (`analyze`).
4. Design: equality columns, then range/sort; partial if filter narrow; `INCLUDE` only if a measured hot read. Check existing indexes for a redundant prefix.
5. Create `concurrently`. *Check:* index valid; explain uses it; before/after numbers recorded.
6. Count write cost: indexes on the table, write rate. Drop any index the new one supersedes.
7. Comment the index with the query/constraint it serves.
**Mistakes:** indexing every column; wrong column order; testing on empty dev DB; ignoring RLS; adding the index when the fix was a missing page limit.
**Done when:** plan shows index scan, p95 improved with numbers, no regression to writes, unused indexes reviewed.
**Sources:** DDIA ch4; kit indexing lessons.

## 4. Fix a race condition
**Goal:** reproduce, classify, fix with the cheapest sufficient mechanism, prove with a concurrent test.
**Inputs:** symptom (duplicate rows, negative balance, lost edit, double effect); code path; engine and isolation level in use.
1. (order matters) Write the failing test first: N concurrent calls against a real database (not mocks). It must fail on current code.
2. Classify: lost update (read-modify-write), write skew (premise changed), phantom (absence check), duplicate request (retry), dual write, overlapping job.
3. Apply fix order from the anomaly table: atomic statement → constraint → `for update` → version check → serializable + retry. Duplicate request → client request id UNIQUE in the effect transaction.
4. Wrap the business operation in one transaction/RPC; no network call inside.
5. Handle failures: map constraint violation to domain error; retry only 40001/40P01, capped with jitter.
6. Data repair: find already-corrupted rows (reconcile query), fix with pre-image kept.
7. Add reconciliation query/job as alarm.
8. Test passes with the concurrent test repeated (e.g. 50 runs).
**Mistakes:** fixing with an in-memory lock or app-level mutex (fails across instances); relying on retry for constraint failures; `for update` on nonexistent rows; adding `serializable` without retry; mocking the DB.
**Done when:** concurrent test green repeatedly; invariant also declared in DB; reconcile query returns zero; DECISIONS note if technique non-obvious.
**Sources:** DDIA ch8, ch13.

## 5. Implement credits, balances, quotas safely
**Goal:** a balance that cannot go negative, double-spend or drift, with an audit trail.
**Inputs:** unit (integer minor units or tokens), sources/sinks, refund and expiry rules, hard vs compensatable decision, who can trigger.
1. Model: `ledger(id, account_id, delta, reason, request_id UNIQUE, created_at, snapshot columns like price/model)` append-only; `account.balance` derived but stored, CHECK (balance >= 0).
2. One function/RPC: insert ledger row and update balance in one transaction: `update account set balance = balance - :n where id=:id and balance >= :n returning balance`; zero rows → insufficient funds.
3. Client-generated request id per user action → UNIQUE on ledger; duplicate returns the original result.
4. Reserve/commit/release for slow operations (LLM call): hold in transaction 1, call outside any transaction, settle in transaction 2 by the same request id; expiry job releases stale holds.
5. Refunds and corrections are compensating rows, never edits.
6. Quota windows: counter row per (account, window) with atomic increment and cap in `where`; or sum ledger in window under constraint. Reset by new window key, not by update.
7. Parallel-request test: N+1 concurrent spends of a balance for N; exactly one rejected. Duplicate-request test: same id twice, one effect.
8. Reconciliation job: `sum(ledger.delta)` equals `balance`; alert on mismatch.
9. Abuse: rate limits are separate from correctness; free-trial farming needs entity resolution on signals beyond email.
**Mistakes:** balance as only column; float; spend check in app; refund by editing; holding transaction during the external call; resetting counters with a cron that can overlap.
**Done when:** both tests pass, reconciliation zero, ledger immutable (revoke update/delete), snapshot of price at spend.
**Sources:** DDIA ch8, ch12, ch13; Barrasa ch9 (abuse).

## 6. Design soft delete, audit and history
**Goal:** pick the least costly mechanism that meets the actual need.
**Inputs:** why history is needed (undo, audit, legal, analytics, as-of reports); erasure obligations; table size.
1. Classify the need: undelete in product / audit of who-changed-what / as-of queries / legal retention / erasure.
2. Default choices: hard delete + audit row for audit-only; archive table for undo with retention; `valid_from/valid_to` for as-of facts; snapshot on the fact row for historical reporting.
3. If soft delete is required: `deleted_at`, partial unique indexes (`where deleted_at is null`), view or default filter for live rows, RLS includes the filter, FKs reviewed, retention purge job.
4. Audit table: who, when (server time), operation, table, key, old/new values (changed columns), request id; written by trigger in the same transaction; append-only; no personal data beyond need; retention set.
5. Erasure: list every copy (derived tables, logs, search/vector index, backups, exports); purge procedure; backups age out on a stated schedule; immutable stores keep personal data outside the log.
6. Test: deleted row invisible via every access path; unique value reusable after delete; erasure removes from derived stores.
**Mistakes:** `deleted_at` with non-partial UNIQUE; forgetting filter in one query; audit by app code only (bypassed by other writers); claiming deletion complete while backups/index retain data.
**Done when:** tests above green; retention documented per table; DECISIONS entry for mechanism.
**Sources:** DDIA ch3, ch4, ch12, ch14; Alexopoulos ch14.

## 7. Choose a data model or store
**Goal:** a recorded choice with measured justification.
**Inputs:** access patterns (named queries with frequency), integrity requirements, data volume and growth, consumers, team skill, existing stack.
1. List the 5-10 queries and writes. Identify invariants that need transactions.
2. Default relational on the existing database. Challenge: is there a *named* pain (variable shape, traversal depth, write volume, time series, search)?
3. For each candidate store write: what it improves (measured or measurable), what integrity it loses, extra operational units, sync path from the record system.
4. If derived store (search, vector, cache): record system stays one; derived is rebuildable; sync via outbox/CDC; reconciliation.
5. Prototype the hardest query on realistic volume in the default option first. Only if it fails (named query, number) evaluate the alternative.
6. Record DECISIONS: options table, chosen, rejected with why, reversal trigger.
**Mistakes:** choosing by fashion; treating schemaless as no schema; adding a graph store without a failing recursive-CTE measurement; sharing one store across unrelated apps (see `architecture-review` → `references/side-effects-and-derived-data.md`).
**Done when:** decision recorded with measured evidence and split/upgrade triggers.
**Sources:** DDIA ch1, ch3, ch13; Ford ch6; Alexopoulos ch12.

## 8. Paginate correctly
**Goal:** complete, stable, bounded reads.
**Inputs:** endpoint, sort order, row counts, mutation rate, consumer type (UI, sync, export).
1. Choose: UI table with totals → range + capped count; feed/sync/export → keyset. Never unbounded.
2. Sort key unique via `id` tiebreaker; index matches the order.
3. Request `n+1`, return `next_cursor`; cursor encodes all sort columns (opaque).
4. For export/sync: read in one snapshot or monotonic server sequence; loop until short page; assert total count equals the `count(*)` at start (or reconcile after).
5. Aggregates in SQL.
6. Nested children: own order and limit.
7. Test: more rows than the platform cap (e.g. 1,001+); concurrent inserts during paging produce no duplicates/skips; ties across page boundary.
**Mistakes:** offset on a live feed; `created_at` alone as cursor; trusting default cap; summing client-side.
**Done when:** test with rows above the cap returns all; query plan uses the order index.
**Sources:** kit truncation lessons; DDIA ch10, ch13.

## 9. Deduplicate entities
**Goal:** link duplicates reversibly with a stable master id.
**Inputs:** tables and sources; strong ids available; volume; acceptable false-merge rate.
1. Profile: dup rate by candidate keys; sample 50 pairs to label truth.
2. Prepare: raw preserved; normalized match columns; real NULLs; blocking keys.
3. Rules in layers (data-dictionary.md): strong-id exact → link; fuzzy → scored candidates; strong-id conflict vetoes; threshold tuned on the labelled sample (precision before recall).
4. Persist `entity_link(a, b, match_type, rule, score, evidence, run_id)` with `a < b`; `not_duplicate` rejections.
5. Master + references; mint once; point readers to the master through a view.
6. Review queue for mid-scores, sets not pairs.
7. Idempotent re-run; handle source deletes (un-merge). *Check:* run twice, links identical.
8. Cardinality tests; report precision/recall on the labelled sample; keep thresholds and decisions in DECISIONS.
**Mistakes:** merging in place (destroys evidence); name similarity alone; id reshuffle each run; no negative memory.
**Done when:** twice-run idempotent, sampled precision documented, undo possible for any merge.
**Sources:** Barrasa ch9; Alexopoulos ch7, ch13.

## 10. Document a schema (data dictionary)
**Goal:** definitions in the database and a short, current doc.
**Inputs:** live schema (introspect, do not trust old docs); consumers; glossary.
1. List objects lacking comments (`pg_description` query). Prioritise tables read by other apps/agents.
2. Table comments: one row per what, key. Column comments: meaning, unit, NULL meaning, values, source, owner.
3. Apply naming tests; list renames for later expand/contract; do not rename silently.
4. Vague predicates: find and consolidate to one view/function; threshold, context, owner into DECISIONS.
5. Enums: define each value and the behaviour it triggers; flag dead values.
6. Simplifications and invariants recorded with accepted error rate.
7. Glossary of canonical terms; grep for aliases.
8. ARCHITECTURE.md: ER diagram (Mermaid), owner per table, system-of-record vs derived. Link, don't copy DDL.
9. CI guard: new object without comment fails.
**Mistakes:** prose docs divorced from schema; documenting from memory; describing columns by restating the name.
**Done when:** undocumented query returns zero; glossary and comments agree; guard in CI.
**Sources:** Alexopoulos ch6, ch7, ch14; Barrasa ch2.

## Detect (playbook execution)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Plan skipped competency questions | no queries in PR/seed | schema from imagination → Playbook 1 step 1 |
| Concurrency fix without test | search PR for concurrent test | unproven → Playbook 4 step 1 |
| Migration PR with contract and expand together | read files | Playbook 2 step 2 |
| Dedup PR deleting rows | grep `delete` in merge code | Playbook 9 step 4 |

## Further depth
DDIA ch3, ch8, ch12-13; Alexopoulos ch6-8, ch12-14; Barrasa ch9; Ford ch6.

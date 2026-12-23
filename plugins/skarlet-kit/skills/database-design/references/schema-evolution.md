# Schema evolution and migrations

Sources: DDIA ch3, ch5, ch11, ch12, ch13; Alexopoulos ch14; Ford ch6, ch9. Client-side compatibility with installed apps is the dominant constraint for the owner (Capacitor and desktop builds update at the user's pace).

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## Compatibility model
- Backward = new code reads old data. Forward = old code reads new data. DB schema vs rolling deploy and old clients needs both.
- Old client → new server: server accepts missing request fields (defaults) and clients ignore unknown response fields. Add optional things; never change meaning in place.
- **Skip-safe:** every release works for clients that skipped intermediate versions. Name the oldest supported client in DECISIONS/README and test the migration against it (Alexopoulos ch14; DDIA ch5).
- **Lost-field hazard:** old code decodes a record into its model, drops unknown fields, writes back. Use PATCH of changed columns only; jsonb merge, not replace; never whole-record upsert from an old model.
- Never reuse a retired column name, enum value or jsonb key with new meaning (protobuf-tag rule, DDIA ch5). Retire with `deprecated_at` + `replaced_by`.
- Stored data outlives code: DB rows live for years; read paths must handle every historic shape of jsonb until backfilled.
- Generated types from the schema are drift-proof documentation; regenerate in CI and fail on diff.
- Publish version when a consumer cannot redeploy (installed apps, third parties); store requested version server-side if clients cannot be forced.
- Never serialize stored or network data with language-native formats (pickle etc.); unversioned and code-executing (DDIA ch5).
- Prompts and tool queries that depend on new schema ship **after** the migration (Agentic GraphRAG ch8).

## Expand / migrate / contract
**SE-01** Every schema change that running code depends on goes through these steps, in separate releases:
1. **Expand:** add nullable column / new table / new function; old code unaffected. Fast DDL only.
2. **Dual-write or default:** new code writes both (or reads with fallback). Same-transaction writes or trigger, not two independent writes.
3. **Backfill** in batches (below), idempotent, resumable, throttled.
4. **Switch reads** behind a flag; compare old vs new outputs on production traffic (shadow read) before cutover.
5. **Contract** in a **later release** after the oldest supported client no longer needs the old shape: drop column/constraint. Contract is separate, last, and destructive: snapshot first.
- Each stage is independently reversible; keep the old representation until the new one is verified (DDIA ch13). Minimising irreversibility is what lets you move fast.
- Rename = add new, copy, switch, drop old. Never `alter … rename` while old code runs.
- Type change = new column + backfill + swap; in-place rewrite copies the table.
- **Code inside the database is running code too.** A function body stored as text keeps the old name and breaks when it is called, not when the migration runs; trigger functions included. (On Postgres, views, policies and `BEGIN ATOMIC` functions follow a rename, but they block a type change or a drop.) Before the change, search the function bodies for the name (`pg_proc.prosrc`); after it, replay all migrations from empty, run a static check over every function (`plpgsql_check` on Postgres), and call each write path once per role. Recreating a function can also reset who may execute it, so compare grants with a committed list.
- Split/merge tables: build the new table beside the old, atomic swap or view switch; keep the old for switch-back (DDIA ch11).

## Fast DDL vs slow backfill (DDIA ch3)
- Add nullable column with no/constant default: metadata-only on modern Postgres. Whole-table `update` rewrites every row, bloats, holds locks, floods replication.
- Order: add nullable column → deploy writers → batched backfill → add constraint (`not valid`, then `validate`) → set NOT NULL.
- Backfill rules: batch by PK range (1k–10k rows, tune on measured lock time and replication lag); commit per batch; short `lock_timeout`; sleep between batches; record progress checkpoint; idempotent predicate (`where new_col is null`); count rows to do vs done; stop switch.
- Alternative: fill at read time (compute fallback in code) when old data is rarely read.
- Derived datasets (embeddings, aggregates): build in staging table, bulk load, swap or flip a `ready` flag; consumers never see half-finished output (DDIA ch11).

## Online-safe operations (Postgres labels)
- On Postgres: `create index concurrently` (cannot run in a transaction block; failed run leaves an INVALID index to drop). `add constraint … not valid` then `validate constraint`. `add foreign key … not valid` first. Set `lock_timeout` so a blocked DDL fails instead of queueing all traffic behind it. `drop column` is cheap but breaks old code: contract phase only.
- Long-running transactions and `idle in transaction` sessions block DDL; check before migrating.
- Enum add-value is safe; remove/rename is not. A CHECK constraint is easier to evolve than a native enum.
- Rollback = forward fix by default; down-migrations that drop data are not rollbacks. State rollback per migration; destructive ones preceded by a verified restorable snapshot.
- Migrations are a log, not state: reconcile to net result and diff against the live schema (`db diff`). One migration source per namespace (Ford ch6).
- Test on production-shaped volume. An empty dev DB hides lock time and timing.

## Stored JSON
- `schema_version` int in every jsonb document; reader upgrades old shapes in one function; writer writes only current. Keep upgrade functions until backfill completes.
- Validate on write at the boundary (JSON Schema / CHECK on key presence). Open content model by default: decide per boundary: strict on input from untrusted, tolerant on reading newer shapes.
- Never repurpose a key. Add new key; deprecate old.
- Promote to column when queried or constrained; migrate with expand/contract.
- LLM-produced JSON stored raw plus parsed; keep model/prompt version with it.

## Decision table: how risky is this change?
| Change | Class | Approach |
|---|---|---|
| Add nullable column / table / index (concurrently) | safe | one release |
| Add NOT NULL / FK / CHECK to populated table | slow | not valid → backfill → validate |
| Rename or retype column/key/enum | breaking | expand/contract across ≥2 releases |
| Drop column/table/enum value | destructive | contract phase, snapshot, oldest-client check |
| Change meaning of existing value | breaking silently | never; new name |
| Split/merge tables | breaking | new beside old, swap |
| Data fix of many rows | destructive | dry run counts, export pre-image, batches, read-back |

## Pitfalls
- Deploy order wrong: code reading new column before migration ran, or migration dropping column old code still reads.
- Backfill as single `update` during peak: lock queue, replica lag, timeouts.
- `not null default` on huge table on older engines rewrites table.
- Contract phase scheduled with the expand phase; old installed client crashes.
- Rolling code back after bad writes; data stays bad. Pre-image needed (DDIA ch11).
- Replication/export mirrors columns; a renamed column breaks unknown consumers (DDIA ch12). Publish views/outbox as contracts.
- Migration passes on dev, locks on prod because of a long-lived transaction elsewhere.

## Detect

| Symptom | Check | Likely cause → fix |
|---|---|---|
| Migration file contains `alter … not null`, `drop column`, `rename`, un-concurrent `create index`, `update` over whole table | grep migrations dir for these tokens | unsafe single-step change → split into expand/backfill/contract; add `concurrently` |
| App errors after deploy, only for old installs | crash/error rate by app version | skip-unsafe or contract too early → restore column; define oldest supported client |
| A feature fails after a schema change that applied cleanly | call every database function and write path once; `plpgsql_check` | function body still uses the old name or type → fix all of them together, add the check to CI |
| Rows with `null` in new column after "backfill" | `select count(*) where new is null` | writers not deployed first, or backfill not idempotent → rerun, ensure writers dual-write |
| Replica lag / lock waits during migration | `pg_stat_activity`, `pg_locks`, lag metric | giant transaction or DDL queued behind a long txn → batches, `lock_timeout` |
| INVALID index in catalog | `select … from pg_index where not indisvalid` | failed concurrent build → drop and rebuild |
| Schema drift between envs | schema diff in CI, generated types diff | manual DB edits → all changes through migrations |
| jsonb without version | grep jsonb columns lacking `schema_version`; `distinct jsonb_object_keys` | unversioned stored shape → add version + reader upgrade |
| Enum/key reused | git log on enum/CHECK definitions showing value removed then added | semantic reuse → new value; map old rows |
| PUT/upsert of whole row from client model | grep `upsert(` with full objects | lost-field hazard → PATCH changed columns |
| Down migration drops data | read `down` section | not a rollback → forward fix + pre-image |

## Further depth
DDIA ch3 "Schema flexibility", ch5 (compatibility, lost field, RPC versioning), ch11 (human fault tolerance, swap), ch13 (gradual migration); Alexopoulos ch14 (pace, skip-safe); Ford ch6 (change control as data disintegrator, schema ownership).
